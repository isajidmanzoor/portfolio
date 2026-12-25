// site-stats: the visit counter behind sajidthebhatti.vercel.app/api/site, and Job Center's
// sent-log sync behind /api/sent.
// Counts live in one small D1 table (key -> number). Days are Pakistan time.
//   GET  /visit[?site=prompt-studio]            -> today's and all-time counts
//   POST /visit {site, page, lastDay}           -> counts one page view, and one visitor when
//                                                  this browser wasn't counted today yet
// Sites: the portfolio (default; sajidthebhatti.vercel.app/api/site) and Prompt Studio (its worker's
// /visit route, through a service binding), each with its own counts.
// It stores no IP address, browser or anything else about the visitor: only the counts.
//
// Sent-log sync (Job Center → /api/sent → here): so the same job is never emailed twice from a
// person's other phone or laptop. Each row is a salted hash of something already applied to (an
// address, a job link, a role at a company, a company) and the day it was sent, under a hash of
// the person's email. No address, name, company or email is ever stored here — only hashes.
//   GET  /sent?u=<user hash>                    -> { h: [[hash, day], ...] }
//   POST /sent {u, add: [[hash, day], ...]}     -> keeps them (first day wins); { ok, n }

const PAGES = new Set(['home', 'job-center', 'app']);
const SITES = { portfolio: '', 'prompt-studio': 'ps:' }; // key prefix per site
const prefix = (site) => (typeof site === 'string' && Object.hasOwn(SITES, site) ? SITES[site] : '');
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pkDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d);

const USER_RE = /^[a-f0-9]{64}$/, HASH_RE = /^[a-z0-9]{8,32}$/;
const SENT_MAX = 20000, ADD_MAX = 500;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

async function counts(env, day, pre = '') {
  const keys = [pre + 'visitors:all', `${pre}visitors:${day}`, pre + 'views:all', `${pre}views:${day}`];
  const { results } = await env.DB.prepare(`SELECT k, n FROM counts WHERE k IN (?, ?, ?, ?)`).bind(...keys).all();
  const n = Object.fromEntries(results.map((r) => [r.k, r.n]));
  return {
    day,
    today: { visitors: n[keys[1]] || 0, views: n[keys[3]] || 0 },
    total: { visitors: n[keys[0]] || 0, views: n[keys[2]] || 0 },
  };
}

async function sent(req, env, url) {
  if (req.method === 'GET') {
    const u = url.searchParams.get('u') || '';
    if (!USER_RE.test(u)) return json({ error: 'bad user' }, 400);
    const { results } = await env.DB.prepare(`SELECT h, d FROM sent WHERE u = ? ORDER BY d DESC LIMIT ?`).bind(u, SENT_MAX).all();
    return json({ h: results.map((r) => [r.h, r.d]) });
  }
  if (req.method === 'POST') {
    if (!(req.headers.get('content-type') || '').includes('application/json')) return json({ error: 'json only' }, 415);
    let body = {};
    try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
    const u = String(body.u || '');
    if (!USER_RE.test(u)) return json({ error: 'bad user' }, 400);
    const add = (Array.isArray(body.add) ? body.add : []).slice(0, ADD_MAX)
      .filter((x) => Array.isArray(x) && HASH_RE.test(String(x[0])) && DAY_RE.test(String(x[1])));
    if (add.length) {
      const have = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sent WHERE u = ?`).bind(u).first();
      if ((have?.n || 0) + add.length > SENT_MAX) return json({ error: 'sent log is full' }, 507);
      const ins = env.DB.prepare(`INSERT INTO sent (u, h, d) VALUES (?, ?, ?) ON CONFLICT(u, h) DO NOTHING`);
      for (let i = 0; i < add.length; i += 100) await env.DB.batch(add.slice(i, i + 100).map(([h, d]) => ins.bind(u, String(h), String(d))));
    }
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sent WHERE u = ?`).bind(u).first();
    return json({ ok: true, n: n?.n || 0 });
  }
  return json({ error: 'method not allowed' }, 405);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/sent') return sent(req, env, url);
    if (url.pathname !== '/visit') return json({ error: 'not found' }, 404);
    const day = pkDay();

    if (req.method === 'POST') {
      // JSON only: from another website a browser would have to ask first (CORS), and this
      // worker never says yes, so other sites can't run up the count from their visitors' browsers.
      if (!(req.headers.get('content-type') || '').includes('application/json')) return json({ error: 'json only' }, 415);
      let body = {};
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
      const page = PAGES.has(body.page) ? body.page : 'other';
      const pre = prefix(body.site);
      const lastDay = typeof body.lastDay === 'string' && DAY_RE.test(body.lastDay) ? body.lastDay : null;

      const add = (k) => env.DB.prepare(`INSERT INTO counts (k, n) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1`).bind(pre + k);
      const writes = [add('views:all'), add(`views:${day}`), add(`views:${page}:${day}`)];
      if (lastDay !== day) writes.push(add(`visitors:${day}`));
      if (!lastDay) writes.push(add('visitors:all'));
      await env.DB.batch(writes);
      return json(await counts(env, day, pre));
    }
    if (req.method === 'GET') return json(await counts(env, day, prefix(url.searchParams.get('site'))));
    return json({ error: 'method not allowed' }, 405);
  },
};
