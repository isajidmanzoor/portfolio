// site-stats: the visit counter behind sajidthebhatti.vercel.app/api/site.
// Counts live in one small D1 table (key -> number). Days are Pakistan time.
//   GET  /visit                                 -> today's and all-time counts
//   POST /visit {page, lastDay}                 -> counts one page view, and one visitor when
//                                                  this browser wasn't counted today yet
// It stores no IP address, browser or anything else about the visitor: only the counts.

const PAGES = new Set(['home', 'job-center']);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pkDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d);

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

async function counts(env, day) {
  const keys = ['visitors:all', `visitors:${day}`, 'views:all', `views:${day}`];
  const { results } = await env.DB.prepare(`SELECT k, n FROM counts WHERE k IN (?, ?, ?, ?)`).bind(...keys).all();
  const n = Object.fromEntries(results.map((r) => [r.k, r.n]));
  return {
    day,
    today: { visitors: n[keys[1]] || 0, views: n[keys[3]] || 0 },
    total: { visitors: n[keys[0]] || 0, views: n[keys[2]] || 0 },
  };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname !== '/visit') return json({ error: 'not found' }, 404);
    const day = pkDay();

    if (req.method === 'POST') {
      // JSON only: from another website a browser would have to ask first (CORS), and this
      // worker never says yes, so other sites can't run up the count from their visitors' browsers.
      if (!(req.headers.get('content-type') || '').includes('application/json')) return json({ error: 'json only' }, 415);
      let body = {};
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
      const page = PAGES.has(body.page) ? body.page : 'other';
      const lastDay = typeof body.lastDay === 'string' && DAY_RE.test(body.lastDay) ? body.lastDay : null;

      const add = (k) => env.DB.prepare(`INSERT INTO counts (k, n) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1`).bind(k);
      const writes = [add('views:all'), add(`views:${day}`), add(`views:${page}:${day}`)];
      if (lastDay !== day) writes.push(add(`visitors:${day}`));
      if (!lastDay) writes.push(add('visitors:all'));
      await env.DB.batch(writes);
      return json(await counts(env, day));
    }
    if (req.method === 'GET') return json(await counts(env, day));
    return json({ error: 'method not allowed' }, 405);
  },
};
