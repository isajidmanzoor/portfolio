// GET /api/companies — jobs straight from company career pages, plus Hacker News "Who is hiring?".
//
// Many jobs are never posted on a job board: companies list them only on their own careers page.
// Most careers pages are served by a hiring system (Greenhouse, Lever, Ashby, SmartRecruiters,
// Breezy, BambooHR, Workable) that publishes the company's open jobs as a public feed, made for
// showing them on other sites. This reads those feeds for companies with offices in Pakistan and
// companies that hire remotely, often worldwide, and keeps the jobs someone in Pakistan could
// take: in Pakistan, open to Pakistan/worldwide, or remote without a country limit. On-site jobs
// abroad and "Remote – US only" style jobs are left out.
//
// Hacker News "Who is hiring?" is a monthly thread where companies post jobs themselves, often
// with an email address to write to; its posts are read through HN's public search API.
//
// Company pages change slowly, so Vercel's CDN keeps this reply for an hour; /api/jobs reads it.
import { findEmails } from './jobs.js';

export const config = { maxDuration: 30 };

const UA = 'Mozilla/5.0 (compatible; SajidJobCenter/2.0; +https://sajidthebhatti.vercel.app/job-center/privacy.html)';
const TIMEOUT_MS = 15000; // Lever is slow to answer for big boards

// [hiring system, the company's id there, name, extra query]
export const BOARDS = [
  // Offices in Pakistan
  ['breezy', 'zameen', 'Zameen.com'],
  ['breezy', 'dubizzlelabs', 'dubizzle Labs'],
  ['greenhouse', 'gomotive', 'Motive'],
  ['lever', 'educative', 'Educative'],
  ['bamboohr', 'educative', 'Educative'],
  ['smartrecruiters', 'devsinc', 'Devsinc'],
  ['greenhouse', 'careem', 'Careem'],
  ['smartrecruiters', 'DeliveryHero', 'Delivery Hero (foodpanda)', '&country=pk'],
  ['workable', 'remotebase', 'Remotebase'],
  ['greenhouse', 'digitalocean98', 'DigitalOcean'],
  ['greenhouse', 'binance', 'Binance'],
  ['greenhouse', 'bybit', 'Bybit'],
  // Remote, many of them worldwide (companies whose remote jobs were all limited to the US or
  // Europe are left out: none of their jobs would be kept)
  ['greenhouse', 'canonical', 'Canonical'],
  ['greenhouse', 'okx', 'OKX'],
  ['greenhouse', 'consensys', 'Consensys'],
  ['greenhouse', 'invisible', 'Invisible Technologies'],
  ['greenhouse', 'testlio', 'Testlio'],
  ['lever', 'toptal', 'Toptal'],
  ['lever', 'rws', 'RWS (TrainAI)'],
  ['ashby', 'supabase', 'Supabase'],
  ['ashby', 'oyster', 'Oyster'],
  ['ashby', 'testgorilla', 'TestGorilla'],
  ['ashby', 'posthog', 'PostHog'],
  ['ashby', 'linear', 'Linear'],
  ['ashby', 'redis', 'Redis'],
  ['ashby', 'synthesia', 'Synthesia'],
  ['ashby', 'helpscout', 'Help Scout'],
  ['ashby', 'deepl', 'DeepL'],
  ['ashby', 'zapier', 'Zapier'],
  ['ashby', 'buffer', 'Buffer'],
  ['greenhouse', 'gitlab', 'GitLab'],
  ['greenhouse', 'mozilla', 'Mozilla'],
  ['greenhouse', 'wikimedia', 'Wikimedia Foundation'],
  ['greenhouse', 'twilio', 'Twilio'],
  ['greenhouse', 'bitwarden', 'Bitwarden'],
  ['greenhouse', 'sourcegraph91', 'Sourcegraph'],
  ['greenhouse', 'appen', 'Appen'],
  ['greenhouse', 'coinbase', 'Coinbase'],
  ['greenhouse', 'saucelabs', 'Sauce Labs'],
  ['greenhouse', 'upwork', 'Upwork'],
];

const strip = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#x2F;/g, '/').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim();
const toMs = (v) => { const t = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v || ''); return Number.isFinite(t) ? t : 0; };

const PK_PLACE = /\b(?:pakistan|lahore|karachi|islamabad|rawalpindi|faisalabad|multan|peshawar|quetta|sialkot|gujranwala)\b/i;
const OPEN = /\b(?:worldwide|anywhere|global(?:ly)?|asia|apac|asia[\s-]*pacific|south\s+asia|emea|international)\b/i;
// What's left of a remote job's location once "Remote" and the like are taken out: a country,
// region or city list ("Ukraine (Remote)", "Remote in AMER", "Austin, TX") limits the job to it.
const placeLeft = (loc) => String(loc).replace(/\b(?:remote|fully|100%|home[\s-]?based|work\s+from\s+home|wfh|distributed|optional|first|friendly|in|or|and|the|\/)\b/gi, ' ').replace(/[()[\]\-–—,·|/:;.]+/g, ' ').trim();

// Keep jobs someone in Pakistan could take.
export function forPakistan(location, remote) {
  const loc = String(location || '');
  if (PK_PLACE.test(loc)) return { keep: true, openToPK: true };
  if (OPEN.test(loc)) return { keep: true, openToPK: true };
  if (remote && !placeLeft(loc)) return { keep: true, openToPK: false };
  return { keep: false };
}

async function getJson(url, ms = TIMEOUT_MS) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Each hiring system's feed, as [{title, location, remote, url, posted, tags, text}].
const SYSTEMS = {
  async greenhouse(id) {
    const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${id}/jobs`);
    return (j.jobs || []).map((x) => ({ title: x.title, location: x.location?.name || '', remote: /remote/i.test(x.location?.name || ''), url: x.absolute_url, posted: toMs(x.first_published || x.updated_at) }));
  },
  async lever(id) {
    const j = await getJson(`https://api.lever.co/v0/postings/${id}?mode=json`);
    return (Array.isArray(j) ? j : []).map((x) => {
      const all = x.categories?.allLocations || [];
      const location = [x.categories?.location, ...all.filter((l) => l !== x.categories?.location)].filter(Boolean).join(', ');
      return { title: x.text, location, remote: x.workplaceType === 'remote' || /remote/i.test(location), url: x.hostedUrl, posted: toMs(x.createdAt), tags: [x.categories?.team, x.categories?.commitment].filter(Boolean), text: String(x.descriptionPlain || '').slice(0, 1500) };
    });
  },
  async ashby(id) {
    const j = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${id}`);
    return (j.jobs || []).filter((x) => x.isListed !== false).map((x) => {
      const location = [x.location, ...(x.secondaryLocations || []).map((l) => l.location)].filter(Boolean).join(', ');
      return { title: x.title, location, remote: !!x.isRemote || x.workplaceType === 'Remote', url: x.jobUrl, posted: toMs(x.publishedAt), tags: [x.department, x.employmentType].filter(Boolean), text: String(x.descriptionPlain || '').slice(0, 1500) };
    });
  },
  async smartrecruiters(id, extra = '') {
    const j = await getJson(`https://api.smartrecruiters.com/v1/companies/${id}/postings?limit=100${extra}`);
    return (j.content || []).map((x) => {
      const l = x.location || {};
      const location = l.fullLocation || [l.city, l.region, l.country === 'pk' ? 'Pakistan' : String(l.country || '').toUpperCase()].filter(Boolean).join(', ');
      return { title: x.name, location, remote: !!l.remote, url: `https://jobs.smartrecruiters.com/${id}/${x.id}`, posted: toMs(x.releasedDate), tags: [x.department?.label, x.typeOfEmployment?.label].filter(Boolean) };
    });
  },
  async breezy(id) {
    const j = await getJson(`https://${id}.breezy.hr/json`);
    return (Array.isArray(j) ? j : []).map((x) => ({ title: x.name, location: x.location?.name || [x.location?.city, x.location?.country?.name].filter(Boolean).join(', '), remote: !!x.location?.is_remote, url: x.url, posted: toMs(x.published_date), tags: [x.department, x.type?.name].filter(Boolean) }));
  },
  async bamboohr(id) {
    const j = await getJson(`https://${id}.bamboohr.com/careers/list`);
    return (j.result || []).map((x) => {
      const l = x.atsLocation || {}, l2 = x.location || {};
      return { title: x.jobOpeningName, location: [l.city || l2.city, l.state || l2.state, l.country].filter(Boolean).join(', '), remote: !!x.isRemote || x.locationType === '1', url: `https://${id}.bamboohr.com/careers/${x.id}`, posted: 0, tags: [x.departmentLabel, x.employmentStatusLabel].filter(Boolean) };
    });
  },
  async workable(id) {
    const j = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${id}`);
    return (j.jobs || []).map((x) => ({ title: x.title, location: [x.city, x.state, x.country].filter(Boolean).join(', '), remote: !!x.telecommuting, url: x.url || x.shortlink, posted: toMs(x.published_on || x.created_at), tags: [x.department, x.employment_type].filter(Boolean) }));
  },
};

async function companyJobs() {
  const results = await Promise.allSettled(BOARDS.map(([sys, id, , extra]) => SYSTEMS[sys](id, extra)));
  const boards = [], jobs = [];
  results.forEach((r, i) => {
    const [sys, id, company] = BOARDS[i];
    if (r.status === 'rejected') { boards.push({ company, system: sys, ok: false, error: String(r.reason?.message || r.reason).slice(0, 60) }); return; }
    let kept = 0;
    for (const x of r.value) {
      if (!x.url || !x.title) continue;
      const fit = forPakistan(x.location, x.remote);
      if (!fit.keep) continue;
      kept++;
      jobs.push({
        source: 'Company sites', title: strip(x.title), company, location: x.location || (x.remote ? 'Remote' : ''),
        remote: !!x.remote, openToPK: fit.openToPK, tags: (x.tags || []).map(strip).filter(Boolean).slice(0, 3),
        url: x.url, posted: x.posted || 0, text: x.text || '', contacts: x.text ? findEmails(x.text) : [],
      });
    }
    boards.push({ company, system: sys, ok: true, count: r.value.length, kept });
  });
  return { boards, jobs };
}

// ---------- Hacker News "Who is hiring?" ----------
// Posts start with a line like "Company | Role | REMOTE (Worldwide) | Full-time | https://…".
const ROLE = /engineer|developer|designer|manager|scientist|analyst|lead|architect|marketer|writer|specialist|founding|head\s+of|director|\bsre\b|devops|\bqa\b|tester|support|sales|recruiter|intern|researcher|consultant|product|data|programmer|administrator|operations|success|cto|vp\b|technician|editor|accountant/i;
const PLACE = /remote|onsite|on-site|hybrid|in[-\s]office|worldwide|anywhere|global|\b(?:usa?|uk|eu|europe|canada|india|germany|berlin|london|new\s+york|nyc|sf|san\s+francisco|bay\s+area|seattle|austin|boston|toronto|amsterdam|paris|singapore|tokyo|sydney|munich|zurich|dubai|lahore|karachi|islamabad|pakistan)\b|\b[A-Z][a-z]+,\s*[A-Z]{2}\b/i;
const hnText = (h) => String(h || '').replace(/<p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&#x2F;/g, '/').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

export function parseHnPost(html) {
  const text = hnText(html).trim();
  const first = text.split('\n')[0].trim();
  if (!first.includes('|')) return null;
  const parts = first.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const company = parts[0].replace(/\s*\((?:YC|yc)[^)]*\)\s*$/, '').slice(0, 60);
  const rest = parts.slice(1);
  const isUrl = (s) => /^(?:https?:\/\/|www\.)\S+$/i.test(s);
  const isPay = (s) => /[$€£₹]|\b\d+k\b|\bequity\b|\bsalary\b/i.test(s);
  const isKind = (s) => /^(?:full[\s-]?time|part[\s-]?time|contract(?:or)?|intern(?:ship)?|visa|no\s+visa|freelance|ft|pt)(?:[\s,/&]+(?:full[\s-]?time|part[\s-]?time|contract(?:or)?|intern(?:ship)?|visa|freelance))*$/i.test(s);
  const places = rest.filter((s) => PLACE.test(s) && !isUrl(s) && !isPay(s) && !ROLE.test(s.replace(/remote|onsite|hybrid/ig, '')));
  const role = rest.find((s) => ROLE.test(s) && !isUrl(s) && !isPay(s) && !places.includes(s)) || rest.find((s) => !isUrl(s) && !isPay(s) && !isKind(s) && !places.includes(s));
  if (!role) return null;
  const location = places.join(' · ').slice(0, 160);
  const remote = /remote/i.test(location);
  const openToPK = /pakistan|lahore|karachi|islamabad/i.test(location) || (remote && OPEN.test(location));
  return { company, title: role.slice(0, 140), location: location || 'See the post', remote, openToPK, kinds: rest.filter(isKind).slice(0, 2), text };
}

async function hackerNews() {
  const s = await getJson('https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=10');
  const threads = (s.hits || []).filter((h) => /who is hiring/i.test(h.title || ''));
  if (!threads.length) throw new Error('no thread found');
  // This month's thread and last month's: these posts stay open for weeks, and a post with an
  // email is the kind Quick apply needs most (two in five give one), so both are read.
  const pick = threads.slice(0, 2);
  const lists = await Promise.all(pick.map((t) => getJson(`https://hn.algolia.com/api/v1/search?tags=comment,story_${t.objectID}&hitsPerPage=1000`, 20000).then((c) => (c.hits || []).filter((h) => String(h.parent_id) === String(t.objectID)))));
  const posts = lists.flat();
  const jobs = [];
  for (const h of posts) {
    const p = parseHnPost(h.comment_text);
    if (!p) continue;
    jobs.push({
      source: 'Hacker News', title: p.title, company: p.company, location: p.location, remote: p.remote, openToPK: p.openToPK,
      tags: p.kinds, url: `https://news.ycombinator.com/item?id=${h.objectID}`, posted: toMs(h.created_at_i),
      text: p.text.slice(0, 2500), contacts: findEmails(p.text),
    });
  }
  return { posts: posts.length, jobs };
}

export default async function handler(req, res) {
  const started = Date.now();
  const [co, hn] = await Promise.allSettled([companyJobs(), hackerNews()]);
  const companies = co.status === 'fulfilled' ? co.value : { boards: [], jobs: [], error: String(co.reason?.message || co.reason) };
  const news = hn.status === 'fulfilled' ? hn.value : { posts: 0, jobs: [], error: String(hn.reason?.message || hn.reason).slice(0, 80) };
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=10800');
  res.status(200).json({
    updated: Date.now(), ms: Date.now() - started,
    boards: companies.boards, hn: { ok: !news.error, posts: news.posts, error: news.error },
    jobs: [...companies.jobs, ...news.jobs],
  });
}
