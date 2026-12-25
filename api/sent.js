// Job Center's sent-log sync, so the same job is never emailed twice from another device.
// The page keeps every email it sent in this browser; this route copies that log to the
// site-stats worker (workers/site-stats, table "sent") as salted hashes and reads it back on the
// person's other devices. Nothing readable is stored: no address, company, name or email — only
// hashes of them under a hash of the person's own email.
//   GET  /api/sent?u=<64 hex>                    -> { h: [[hash, day], ...] }
//   POST /api/sent {u, add: [[hash, day], ...]}  -> { ok, n }

const BASE = (process.env.SITE_STATS_URL || 'https://site-stats.vaxaura.workers.dev/visit').replace(/\/visit\/?$/, '');
const USER_RE = /^[a-f0-9]{64}$/;

async function upstream(path, init) {
  const r = await fetch(BASE + path, { ...init, signal: AbortSignal.timeout(6000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `sync ${r.status}`), { status: r.status });
  return data;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // Only Job Center's own page, not other sites.
  const site = req.headers?.['sec-fetch-site'];
  if (site && site !== 'same-origin') return res.status(403).json({ error: 'only for Job Center' });
  try {
    if (req.method === 'GET') {
      const u = String((req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams)).u || '');
      if (!USER_RE.test(u)) return res.status(400).json({ error: 'bad user' });
      return res.status(200).json(await upstream(`/sent?u=${u}`, { method: 'GET' }));
    }
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const u = String(body?.u || '');
      if (!USER_RE.test(u)) return res.status(400).json({ error: 'bad user' });
      const add = (Array.isArray(body?.add) ? body.add : []).slice(0, 500);
      return res.status(200).json(await upstream('/sent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ u, add }) }));
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    return res.status(e.status === 507 ? 507 : 502).json({ error: e.status === 507 ? e.message : 'sync unavailable' });
  }
}
