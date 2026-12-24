// Site visit counter, shown on Job Center's dashboard.
// The counts are kept by the site-stats Cloudflare worker (workers/site-stats); this route passes
// requests on to it so pages only ever talk to their own site.
//   GET  /api/site                      -> { day, today: {visitors, views}, total: {visitors, views} }
//   POST /api/site {page, lastDay}      -> counts this page view, then answers like GET
// lastDay is the date (Pakistan time) this browser was last counted, so each browser is one
// visitor a day. Nothing else about the visitor is sent on or stored.

const UPSTREAM = process.env.SITE_STATS_URL || 'https://site-stats.vaxaura.workers.dev/visit';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// Crawlers, link previews and headless test browsers are not visitors.
const NOT_A_PERSON = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|node-fetch|axios/i;

async function upstream(init) {
  const r = await fetch(UPSTREAM, { ...init, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`site-stats ${r.status}`);
  return r.json();
}

export default async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      // Only the site's own pages count visits.
      const site = req.headers?.['sec-fetch-site'];
      if (site && site !== 'same-origin') return res.status(403).json({ error: 'only for this site' });
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const page = body?.page === 'home' || body?.page === 'job-center' ? body.page : 'other';
      const lastDay = DAY_RE.test(String(body?.lastDay || '')) ? body.lastDay : null;
      if (NOT_A_PERSON.test(req.headers?.['user-agent'] || '')) return res.status(200).json({ ...(await upstream({ method: 'GET' })), counted: false });
      const out = await upstream({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page, lastDay }) });
      return res.status(200).json({ ...out, counted: true });
    }
    if (req.method === 'GET') {
      // Everyone sees the same numbers, so the CDN can share one answer for half a minute.
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=120');
      return res.status(200).json(await upstream({ method: 'GET' }));
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'counter unavailable' });
  }
}
