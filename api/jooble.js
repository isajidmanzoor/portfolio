// Jooble QA jobs in Pakistan, kept on Vercel's CDN for 3 hours.
// The free Jooble key allows 100 requests a day. /api/jobs runs on every page load and every
// 5-minute notification check, and a fresh server instance forgets its memory, so Jooble is
// asked from this separate endpoint instead: the CDN answers repeat calls for 3 hours, which
// keeps it to 2–8 requests every 3 hours (under 70 a day) however often the page is opened.

const UA = 'Mozilla/5.0 (compatible; SajidJobCenter/2.0; +https://sajidthebhatti.vercel.app/job-center/)';
// The first (broadest) term is also the one used to find which index/location has jobs.
const SEARCHES = ['QA', 'SQA', 'Software Tester', 'Quality Assurance', 'SEO', 'Digital Marketing', 'Developer'];
const CACHE_OK = 's-maxage=10800, stale-while-revalidate=86400';
// A failed or quota-exhausted reply is cached too, so errors don't burn more requests.
const CACHE_ERR = 's-maxage=1800';

let memo = { at: 0, body: null, variant: null };   // second guard, per server instance

// Jooble API keys belong to one country's site. Seen live: a key from jooble.org (the US
// site) is rejected by pk.jooble.org, and jooble.org has no Pakistani jobs — its "Lahore" is
// Lahore, Virginia. So Pakistani jobs need a key from pk.jooble.org/api/about. The Pakistan
// index is tried first; jooble.org is a fallback in case a key works there with Pakistani
// results. Only jobs whose location is in Pakistan (or remote) are kept, whatever the index.
const VARIANTS = [
  { host: 'pk.jooble.org', location: 'Pakistan' },
  { host: 'jooble.org', location: 'Pakistan' },
];
const IN_PK = /\b(?:pakistan|lahore|karachi|islamabad|rawalpindi|faisalabad|multan|peshawar|quetta|sialkot|gujranwala|hyderabad|punjab|sindh|khyber|balochistan|remote)\b/i;
// "Lahore, VA", "Hyderabad, India": a Pakistani city name followed by another state or country.
const NOT_PK_STATE = /,\s*(?!PK\b)[A-Z]{2}\b/;   // US-style state code, case-sensitive
const NOT_PK = /,\s*(?:india|telangana|virginia|usa|united states)\b/i;
const inPakistan = (j) => { const l = j.location || ''; return IN_PK.test(l) && !NOT_PK_STATE.test(l) && !NOT_PK.test(l); };

async function search(key, keywords, v) {
  const body = { keywords, page: '1' };
  if (v.location) body.location = v.location;
  const r = await fetch(`https://${v.host}/api/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(6000),
  });
  if (r.status === 401 || r.status === 403) throw new Error('API key rejected');
  if (r.status === 429) throw new Error('daily request limit reached');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return ((await r.json()).jobs || []).filter(inPakistan);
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
  let requests = 0, variant = memo.variant, first = [], failed = 0;
  const tried = [];
  // Find the index/location that has jobs (remembered per instance once found). A failing
  // option (key rejected by that index, timeout) is noted and the next one is tried.
  for (const v of variant ? [variant] : VARIANTS) {
    const label = `${v.host}${v.location ? ' ' + v.location : ''}`;
    requests++;
    try {
      first = await search(key, SEARCHES[0], v);
      tried.push(`${label}: ${first.length}`);
      if (first.length) { variant = v; break; }
    } catch (e) {
      failed++;
      tried.push(`${label}: ${String(e.message || e).slice(0, 40)}`);
      if (/limit/.test(String(e.message))) break;   // out of requests for today: stop probing
    }
  }
  if (!first.length && failed === requests) {
    res.setHeader('Cache-Control', CACHE_ERR);
    return res.status(200).json({ error: tried[tried.length - 1]?.split(': ').pop() || 'Jooble unavailable', tried, jobs: [] });
  }
  if (!first.length) {
    // No index had Pakistani jobs: keep this for the full 3 hours too, or probing would use the quota.
    // When the Pakistan site rejects the key, say what to do about it.
    const pkRejected = tried.some((t) => t.startsWith('pk.jooble.org') && /rejected/.test(t));
    const body = { updated: Date.now(), requests, tried, jobs: [], ...(pkRejected ? { error: 'key is not for Pakistan: get one at pk.jooble.org/api/about' } : {}) };
    memo = { at: Date.now(), body, variant: null };
    res.setHeader('Cache-Control', CACHE_OK);
    return res.status(200).json(body);
  }
  const rest = await Promise.allSettled(SEARCHES.slice(1).map((q) => search(key, q, variant)));
  requests += rest.length;
  const pick = (x) => ({ title: x.title, company: x.company, location: x.location, snippet: x.snippet, salary: x.salary, type: x.type, link: x.link, updated: x.updated });
  const jobs = [first, ...rest.filter((r) => r.status === 'fulfilled').map((r) => r.value)].flat().map(pick);
  const body = { updated: Date.now(), requests, index: `${variant.host}${variant.location ? ' ' + variant.location : ''}`, tried, jobs };
  memo = { at: Date.now(), body, variant };
  res.setHeader('Cache-Control', CACHE_OK);
  return res.status(200).json(body);
}
