// Jooble QA jobs in Pakistan, kept on Vercel's CDN for 3 hours.
// The free Jooble key allows 100 requests a day. /api/jobs runs on every page load and every
// 5-minute notification check, and a fresh server instance forgets its memory, so Jooble is
// asked from this separate endpoint instead: the CDN answers repeat calls for 3 hours, which
// keeps it to about 4 requests every 3 hours (~32 a day) however often the page is opened.

const UA = 'Mozilla/5.0 (compatible; SajidJobCenter/2.0; +https://sajidthebhatti.vercel.app/job-center/)';
const SEARCHES = ['QA Engineer', 'SQA Engineer', 'Software Tester', 'QA Automation'];
const CACHE_OK = 's-maxage=10800, stale-while-revalidate=86400';
// A failed or quota-exhausted reply is cached too, so errors don't burn more requests.
const CACHE_ERR = 's-maxage=1800';

let memo = { at: 0, body: null };   // second guard, per server instance

async function search(key, keywords) {
  const r = await fetch(`https://jooble.org/api/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords, location: 'Pakistan', page: '1', ResultOnPage: '50' }),
    signal: AbortSignal.timeout(6000),
  });
  if (r.status === 401 || r.status === 403) throw new Error('API key rejected');
  if (r.status === 429) throw new Error('daily request limit reached');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).jobs || [];
}

export default async function handler(req, res) {
  // Only the plain URL is answered, so changing the query string cannot bypass the CDN cache.
  if (String(req.url || '').includes('?')) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ error: 'no query parameters' });
  }
  const key = (process.env.JOOBLE_API_KEY || '').trim();
  if (!key) {
    res.setHeader('Cache-Control', 's-maxage=300');
    return res.status(200).json({ setup: true, error: 'needs a free API key (JOOBLE_API_KEY)' });
  }
  if (memo.body && Date.now() - memo.at < 3 * 3600e3) {
    res.setHeader('Cache-Control', CACHE_OK);
    return res.status(200).json(memo.body);
  }
  const results = await Promise.allSettled(SEARCHES.map((q) => search(key, q)));
  const ok = results.filter((r) => r.status === 'fulfilled');
  if (!ok.length) {
    res.setHeader('Cache-Control', CACHE_ERR);
    return res.status(200).json({ error: String(results[0].reason?.message || results[0].reason).slice(0, 80), jobs: [] });
  }
  const pick = (x) => ({ title: x.title, company: x.company, location: x.location, snippet: x.snippet, salary: x.salary, type: x.type, link: x.link, updated: x.updated });
  const body = { updated: Date.now(), requests: SEARCHES.length, jobs: ok.flatMap((r) => r.value).map(pick) };
  memo = { at: Date.now(), body };
  res.setHeader('Cache-Control', CACHE_OK);
  return res.status(200).json(body);
}
