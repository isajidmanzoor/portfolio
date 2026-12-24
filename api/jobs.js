// Live jobs of every kind (QA, SEO, development, marketing, design …) from public job boards,
// company career pages (see /api/companies) and Hacker News "Who is hiring?".
// Each job gets a category from its title, a 0-100 score with the reasons, a few detected
// skills, and whether it is open to Pakistan. QA/testing jobs are scored for Sajid's profile;
// other jobs get a general fit score (open to Pakistan, remote, level, how recent) below 75,
// so the dashboard's "strong match" stays about QA roles.

// Usually done in 2–4 s; the first run after the company-pages reply expires waits for it (up to 20 s).
export const config = { maxDuration: 30 };

const UA = 'Mozilla/5.0 (compatible; SajidJobCenter/2.0; +https://sajidthebhatti.vercel.app/job-center/)';
const TIMEOUT_MS = 10000;

// ---------- relevance ----------
// A QA/testing title in English, German or French.
const QA_TITLE = [
  /\b(?:qa|sqa|sdet|q\/a)\b/i,
  /\bquality\s+(?:assurance|engineer(?:ing)?)\b/i,
  /\btest(?:ing)?\s+(?:automation|engineer|analyst|lead|manager|architect|specialist|consultant|developer)\b/i,
  /\b(?:automation|software|manual|mobile|api|performance|game|web|uat|functional|regression)\s+test(?:er|ing|s)?\b/i,
  /\btesters?\b/i,
  /softwaretest|testingenieur|testautomatis|testmanager|testentwickl/i,
  /\btesteur|\btesteuse|ing[ée]nieur\s+(?:en\s+)?(?:test|qa|validation)|test\s+logiciel/i,
];
// Titles that mention testing but are another job.
const NOT_QA = /\b(?:flight|clinical|lab(?:oratory)?|phlebotom\w*|driver|teach\w*|tutor|trainer|instructor|penetration|pen[-\s]?test\w*|red\s+team|jailbreak|security\s+(?:tester|engineer)|hardware|electrical|electronics|mechanical|manufactur\w*|assembly|smt|inspection|food|drug|medical\s+device|linguist\w*|languages?|translat\w*|locali[sz]ation|proofread\w*|annotat\w*|reviewer|usability|consumer|sales|marketing|recruit\w*|nurse|pharma\w*|chemist|construction|welding|automotive|vehicle)\b/i;

const SKILLS = [
  ['Playwright', /\bplaywright\b/i, 12],
  ['Selenium', /\bselenium\b/i, 6],
  ['Cypress', /\bcypress\b/i, 6],
  ['Postman', /\bpostman\b/i, 6],
  ['API testing', /\b(?:api|rest(?:ful)?)\b[^.]{0,30}\btest/i, 8],
  ['Automation', /\bautomat(?:ion|ed)\b/i, 6],
  ['Manual testing', /\bmanual\b/i, 5],
  ['Python', /\bpython\b|\bpytest\b/i, 4],
  ['JavaScript', /\b(?:javascript|typescript|node\.?js)\b/i, 4],
  ['Mobile', /\b(?:mobile|android|ios|appium)\b/i, 3],
  ['Performance', /\b(?:jmeter|performance|load\s+test|k6)\b/i, 3],
  ['JIRA', /\bjira\b/i, 2],
  ['AI/ML', /\b(?:ai|ml|llm|machine\s+learning)\b/i, 3],
  ['Banking/Fintech', /\b(?:bank\w*|fintech|payments?)\b/i, 3],
  ['Blockchain', /\b(?:blockchain|web3|crypto)\b/i, 3],
  // Not on Sajid's profile yet: tracked for the market view, no effect on the score.
  ['SQL', /\bsql\b/i, 0],
  ['CI/CD', /\b(?:ci\/cd|jenkins|github\s+actions|gitlab\s+ci|circleci)\b/i, 0],
  ['Java', /\bjava\b(?!\s*script)/i, 0],
  ['TypeScript', /\btypescript\b/i, 0],
  ['Appium', /\bappium\b/i, 0],
  ['Docker', /\bdocker\b/i, 0],
  ['AWS', /\baws\b/i, 0],
  ['BDD/Cucumber', /\b(?:cucumber|bdd|gherkin)\b/i, 0],
];

const OPEN_TO_PK = /\b(?:worldwide|anywhere|global(?:ly)?|pakistan|asia|apac|asia[\s-]*pacific|south\s+asia|emea|international)\b/i;

export function isQaTitle(title) {
  const t = String(title || '');
  return QA_TITLE.some((r) => r.test(t)) && !NOT_QA.test(t);
}

// ---------- categories ----------
// From the title, first match wins, so the order matters: "SEO Copywriter" is SEO, "Data
// Engineer" is Data & AI, "Sales Engineer" is Sales, "Product Designer" is Design. A few
// German words cover Arbeitnow's listings.
export const QA_CATEGORY = 'QA & Testing';
const CATEGORIES = [
  ['SEO', /\bseo\b|search\s+engine\s+(?:optimi[sz]|market)|\bsem\b|link\s+build/i],
  ['AI training & rating', /\brat(?:er|ing\s+specialist)\b|annotat|data\s+label|\bai\s+(?:trainer|tutor|evaluator)|search\s+quality|evaluator\b|evaluation|elicitation|project\s+contributor|data\s+contributor|native\s+[\w\s]{0,20}speakers?|language\s+expert|conversation\s+quality|audio\s+quality|\bsme\b|expert\s*\(phd\)/i],
  ['Data & AI', /\bdata\s+(?:scien|analy|engineer|architect|manager|lead|specialist|integration|governance|quality)|\banalytics\b|business\s+intelligence|\bbi\s+(?:developer|analyst|engineer)|machine\s+learning|\b(?:ml|ai|llm|nlp|mlops)\b|computer\s+vision|deep\s+learning|statistic|data\s*scientist/i],
  ['DevOps, Cloud & Security', /devops|\bsre\b|site\s+reliability|\bcloud\b|infrastructure|platform\s+engineer|sysadmin|system(?:s)?\s+(?:administrator|engineer)|network\s+(?:engineer|administrator)|\bsecurity\b|cyber|\bsoc\b|kubernetes|\baws\b|azure|\bit\s+(?:support|administrator|manager|specialist)/i],
  ['Design', /design(?:er)?\b|\bui\b|\bux\b|graphic|illustrat|animator|motion|creative\s+director|art\s+director|video\s+editor|figma|3d\s+artist|visual/i],
  ['Development', /develop(?:er|ment\s+engineer)|programmer|software\s+(?:engineer|architect)|front[\s-]?end|back[\s-]?end|full[\s-]?stack|\bweb\s+(?:engineer|developer)|\bmobile\s+engineer|\bios\b|android|react|angular|\bvue|node|python|\bjava\b|php|wordpress|\.net|c#|c\+\+|golang|\bruby\b|rails|\brust\b|swift|kotlin|flutter|laravel|django|shopify|salesforce|blockchain|smart\s+contract|game\s+(?:engineer|programmer)|embedded|firmware|engineering\s+manager|\bcto\b|tech(?:nical)?\s+lead|entwickler|softwareentwickl|informatiker/i],
  ['Marketing', /market|growth|\bppc\b|paid\s+(?:media|social|search)|social\s+media|community\s+manager|brand|\bpr\b|public\s+relations|communications?\s+(?:manager|specialist|lead)|demand\s+gen|email\s+specialist|influencer|affiliate|performance\s+specialist/i],
  ['Content & Writing', /writer|copywrit|content|editor|journalist|blogger|proofread|translat|transcri|technical\s+writ|redakt/i],
  ['Sales', /sales|account\s+(?:executive|manager|director)|business\s+development|\b(?:bdr|sdr|bdm)\b|partnership|lead\s+generation|appointment\s+setter|closer|pre-?sales|solutions?\s+consultant|vertrieb|verkauf|key\s+account/i],
  ['Customer Support', /customer|support\s+(?:specialist|agent|associate|representative|engineer|analyst|lead|manager|technician)|technical\s+support|it\s+support|help\s?desk|service\s+(?:desk|representative|agent)|call\s+cent|chat\s+(?:agent|specialist|support)|client\s+(?:success|service)|kundenservice|kundenbetreu|kundendienst/i],
  ['Product & Project', /product\s+(?:manager|owner|lead|director|analyst|operations)|project\s+(?:manager|coordinator|lead)|program(?:me)?\s+manager|scrum|agile\s+coach|delivery\s+(?:manager|lead)|business\s+analyst|projektmanag|produktmanag/i],
  ['HR & Recruiting', /recruit|talent|\bhr\b|human\s+resources|people\s+(?:partner|operations|ops)|hiring|personalreferent|personalsachbearb/i],
  ['Finance & Accounting', /account(?:ant|ing)|bookkeep|financ|payroll|\btax\b|audit|controller|\bcfo\b|billing|treasury|bank|investment|credit|\bloan|underwrit|insurance|relationship\s+officer|actuar|buchhalt|steuer|controlling/i],
  ['Healthcare', /nurse|\brn\b|physician|medical|clinical|health|pharma|therap|dental|dentist|doctor|psycholog|counsel(?:l)?or|care\s+(?:manager|coordinator)|paramedic|pflege|arzt/i],
  ['Admin & Operations', /assistant|admin|operations|coordinator|office|data\s+entry|clerk|receptionist|logistic|supply\s+chain|procurement|purchas|\bbuyer|order|dispatch|warehouse|quoting|secretary|executive\s+support/i],
  ['Education', /teach|tutor|instructor|curriculum|education|trainer|lecturer|professor|lehrer/i],
  ['Legal', /lawyer|attorney|legal|paralegal|counsel\b|compliance|contract\s+manager|jurist/i],
  ['Engineering (non-software)', /engineer|technician|mechanic|electric|civil|ingenieur|techniker/i],
];
export function categorize(title) {
  const t = String(title || '');
  if (isQaTitle(t)) return QA_CATEGORY;
  for (const [name, re] of CATEGORIES) if (re.test(t)) return name;
  return 'Other';
}

export function scoreJob(job) {
  const category = job.category || categorize(job.title);
  const isQa = category === QA_CATEGORY;
  const reasons = [isQa ? 'QA/testing role' : `${category} role`];
  let score = isQa ? 50 : 40;
  const text = `${job.title} ${(job.tags || []).join(' ')} ${job.text || ''}`;
  const skills = [], fits = [];
  let skillPts = 0;
  for (const [name, re, pts] of SKILLS) if (re.test(text)) { skills.push(name); skillPts += pts; if (pts) fits.push(name); }
  // Long descriptions list every tool; cap so the score still separates good fits from the rest.
  // The skills are Sajid's QA skills, so they only count for QA jobs.
  if (isQa) {
    score += Math.min(24, skillPts);
    if (fits.length) reasons.push(fits.slice(0, 3).join(', '));
  }
  // Sajid has about 2 years of experience: junior/mid roles fit best.
  if (/\b(?:senior|sr\.?|lead|principal|staff|head|director|manager|architect|vp)\b/i.test(job.title)) { score -= 15; reasons.push('Senior level'); }
  else if (/\b(?:junior|jr\.?|associate|mid|intermediate|entry)\b/i.test(job.title)) { score += 6; reasons.push('Junior/mid level'); }
  if (job.openToPK) { score += 12; reasons.push('Open to Pakistan'); }
  else if (job.remote) score += 3;
  // Sajid lives in Lahore: an on-site or hybrid job there is as good as a remote one.
  if (/\blahore\b/i.test(job.location || '')) { score += 4; reasons.push('In Lahore'); }
  const ageDays = job.posted ? (Date.now() - job.posted) / 864e5 : 99;
  if (ageDays <= 3) score += 4;
  else if (ageDays > 30) score -= 8;
  return { score: Math.max(0, Math.min(isQa ? 100 : 70, Math.round(score))), reasons, skills, category };
}

// ---------- helpers ----------
const strip = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim();
const toMs = (v) => {
  if (!v) return 0;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  if (/^\d+$/.test(String(v))) return toMs(Number(v));
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
};
const money = (min, max, currency, period) => {
  const lo = Number(min) || 0, hi = Number(max) || 0;
  if (!lo && !hi) return null;
  return { min: lo || hi, max: hi || lo, currency: currency || 'USD', period: period || 'year' };
};

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function getText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
// RSS items as {tag: [values]}, with CDATA unwrapped and entities decoded (repeated tags such
// as <category> keep every value).
const unxml = (s) => String(s || '').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&amp;/g, '&');
export function rssItems(xml) {
  return String(xml || '').split('<item>').slice(1).map((chunk) => {
    const tags = {};
    for (const m of chunk.split('</item>')[0].matchAll(/<([\w:]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) (tags[m[1]] ||= []).push(unxml(m[2]).trim());
    return tags;
  });
}
const DAY_MS = 864e5;

// ---------- contact emails ----------
// Only addresses printed in the official job post: never guessed (guesses bounce and look like spam).
const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi;
const NOT_CONTACT = /^(?:no-?reply|donotreply|do-not-reply|privacy|gdpr|dpo|abuse|security|legal|unsubscribe|press|media|example|test|user|name|email|you|your\.?name|first\.?last|firstname\.lastname)@|@(?:example|test|domain|email|sentry)\.|\.(?:png|jpe?g|gif|svg|webp)$/i;
const BOARD = /@(?:[a-z0-9-]+\.)?(?:himalayas\.app|remotive\.com|remoteok\.com|jobicy\.com|arbeitnow\.com|weworkremotely\.com)$/i;
const HIRING = /(?:^|[._-])(?:hr|careers?|jobs?|recruit\w*|talent|hiring|apply|applications?|cv|resumes?|people|join)(?:[._-]|$)/i;

export function findEmails(html) {
  const text = String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#0*64;|&#x0*40;|&commat;|%40|＠/gi, '@')
    .replace(/&#0*46;|&#x0*2e;|&period;/gi, '.')
    .replace(/\s*[[({<]\s*at\s*[\])}>]\s*/gi, '@')
    .replace(/\s*[[({<]\s*dot\s*[\])}>]\s*/gi, '.')
    .replace(/\b([a-z0-9][a-z0-9._-]{0,40})\s+at\s+([a-z0-9-]{2,63})((?:\s+dot\s+[a-z0-9-]{2,24}){1,3})\b/gi, (_, a, b, c) => `${a}@${b}${c.replace(/\s+dot\s+/gi, '.')}`);
  const found = [...new Set((text.match(EMAIL_RE) || []).map((e) => e.toLowerCase().replace(/\.+$/, '')))]
    .filter((e) => !NOT_CONTACT.test(e) && !BOARD.test(e));
  // Hiring inboxes (careers@, hr@, jobs@ …) first.
  return found.sort((a, b) => HIRING.test(b.split('@')[0]) - HIRING.test(a.split('@')[0])).slice(0, 3);
}

// ---------- sources ----------
// Himalayas: remote jobs; country=PK returns only jobs a candidate in Pakistan may apply to.
// Search returns 20 results a page, so the Pakistan searches read two pages of several terms
// (the first page alone missed about a third of the open-to-Pakistan QA jobs); the worldwide
// searches ask for the newest jobs first, so fresh listings are not crowded out by old ones.
// Jobs of every kind come from the newest open-to-Pakistan listings plus one search per common
// field, so SEO, marketing, design … are there even when the newest page is all one kind.
async function himalayas() {
  const pkTerms = ['qa', 'qa engineer', 'test automation', 'quality assurance', 'sdet', 'tester', 'software tester', 'automation engineer', 'test engineer'];
  const pk = pkTerms.flatMap((q) => [1, 2].map((page) => ({ q, page, isPk: true })));
  const world = ['qa engineer', 'qa automation', 'sdet', 'software tester', 'test automation'].map((q) => ({ q, page: 1, isPk: false, recent: true }));
  const newest = [1, 2, 3, 4, 5].map((page) => ({ q: '', page, isPk: true, recent: true }));
  const fields = ['seo', 'digital marketing', 'social media', 'developer', 'designer', 'data analyst', 'sales', 'customer support', 'content writer', 'product manager', 'devops', 'accountant', 'recruiter', 'virtual assistant']
    .map((q) => ({ q, page: 1, isPk: true }));
  const [pages, feed] = await Promise.all([
    Promise.allSettled([...pk, ...world, ...newest, ...fields].map(({ q, page, isPk, recent }) =>
      getJson(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}${isPk ? '&country=PK' : ''}${recent ? '&sort=recent' : ''}&page=${page}`)
        .then((j) => (j.jobs || []).map((x) => ({ x, isPk }))))),
    himalayasFeed().catch(() => []),
  ]);
  if (pages.every((p) => p.status === 'rejected') && !feed.length) throw pages[0].reason;
  return pages.filter((p) => p.status === 'fulfilled').flatMap((p) => p.value).map(({ x, isPk }) => {
    const regions = x.locationRestrictions || [];
    return {
      source: 'Himalayas', title: x.title, company: x.companyName,
      location: regions.length ? regions.join(', ') : 'Worldwide',
      remote: true, openToPK: isPk || !regions.length || regions.includes('Pakistan'),
      tags: [...(x.seniority || []), x.employmentType].filter(Boolean),
      url: x.applicationLink, pageUrl: x.guid, posted: toMs(x.pubDate),
      salary: money(x.minSalary, x.maxSalary, x.currency, x.salaryPeriod),
      text: `${x.excerpt || ''} ${(x.categories || []).join(' ')} ${strip(x.description).slice(0, 2500)}`,
      blurb: `${strip(x.excerpt)} ${strip(x.description).slice(0, 1500)}`,
      contacts: findEmails(x.description),
    };
  }).concat(feed);
}

// Himalayas' RSS feed: its newest 100 jobs worldwide, all from the last day or so, so jobs of
// any kind appear within minutes of being posted, not only those the searches above find.
async function himalayasFeed() {
  return rssItems(await getText('https://himalayas.app/jobs/rss')).filter((t) => t.link?.[0] && t.title?.[0]).map((t) => {
    const regions = t['himalayasJobs:locationRestriction'] || [];
    const html = t['content:encoded']?.[0] || t.description?.[0] || '';
    return {
      source: 'Himalayas', title: strip(t.title[0]), company: strip(t['himalayasJobs:companyName']?.[0]) || 'Company not listed',
      location: regions.length ? regions.join(', ') : 'Worldwide',
      remote: true, openToPK: !regions.length || regions.includes('Pakistan'),
      tags: (t.category || []).slice(0, 3).map((c) => c.replace(/-/g, ' ')),
      url: t.link[0], posted: toMs(t.pubDate?.[0]),
      text: `${t.description?.[0] || ''} ${strip(html).slice(0, 2500)}`, blurb: strip(html).slice(0, 1500), contacts: findEmails(html),
    };
  });
}

// We Work Remotely: its newest 100 remote jobs of every kind, from the public RSS feed.
// Titles read "Company: Job title". "Anywhere in the World" jobs often still list the countries
// they hire in, so Pakistan must be in that list when there is one.
const FLAG = /[\u{1F1E6}-\u{1F1FF}]/gu;
async function weworkremotely() {
  return rssItems(await getText('https://weworkremotely.com/remote-jobs.rss')).filter((t) => t.link?.[0] && t.title?.[0]).map((t) => {
    const full = t.title[0], cut = full.indexOf(': ');
    const region = t.region?.[0] || 'Remote';
    const countries = (t.country?.[0] || '').replace(FLAG, '').replace(/\s+/g, ' ').replace(/,?\s+and\s+(?=[^,]+$)/, ', ').trim();
    const desc = t.description?.[0] || '';
    return {
      source: 'We Work Remotely', title: strip(cut > 0 ? full.slice(cut + 2) : full), company: strip(cut > 0 ? full.slice(0, cut) : '') || 'Company not listed',
      location: countries || region, remote: true,
      openToPK: countries ? /\bpakistan\b/i.test(countries) : OPEN_TO_PK.test(region),
      tags: [t.category?.[0], t.type?.[0]].filter(Boolean),
      url: t.link[0], posted: toMs(t.pubDate?.[0]),
      text: `${t.skills?.[0] || ''} ${strip(desc).slice(0, 2500)}`, blurb: strip(desc).slice(0, 1500), contacts: findEmails(desc),
    };
  });
}

async function remotive() {
  // The public feed ignores category and search, and returns its newest 12 jobs of any kind.
  const j = await getJson('https://remotive.com/api/remote-jobs');
  return (j.jobs || []).map((x) => ({
    source: 'Remotive', title: x.title, company: x.company_name,
    location: x.candidate_required_location || 'Worldwide', remote: true,
    openToPK: OPEN_TO_PK.test(x.candidate_required_location || 'Worldwide'),
    tags: x.tags || [], url: x.url, posted: toMs(x.publication_date),
    salaryText: x.salary || '', text: strip(x.description).slice(0, 2500), contacts: findEmails(x.description),
  }));
}

async function remoteok() {
  const j = await getJson('https://remoteok.com/api');
  return (Array.isArray(j) ? j : []).filter((x) => x.id && x.position).map((x) => ({
    source: 'RemoteOK', title: x.position, company: x.company,
    location: x.location || 'Remote', remote: true,
    openToPK: !x.location || OPEN_TO_PK.test(x.location),
    tags: x.tags || [], url: x.url || `https://remoteok.com/remote-jobs/${x.id}`, posted: toMs(x.date || x.epoch),
    salary: money(x.salary_min, x.salary_max, 'USD', 'year'), text: strip(x.description).slice(0, 2500), contacts: findEmails(x.description),
  }));
}

// Jobicy matches tags loosely: "testing" returned no QA titles at all, while "qa" and
// "quality assurance" return QA jobs posted in the last few days. With no tag it returns the
// newest jobs of every kind; geo=apac those open to Asia-Pacific.
async function jobicy() {
  const tags = [['qa', 100], ['quality assurance', 50], ['tester', 50], ['sdet', 50], ['qa engineer', 50], ['automation', 50], ['', 100], ['seo', 50], ['apac', 50, 'geo']];
  const feedP = jobicyFeed().catch(() => []);
  const lists = await Promise.allSettled(tags.map(([t, n, k = 'tag']) => getJson(`https://jobicy.com/api/v2/remote-jobs?count=${n}${t ? `&${k}=${encodeURIComponent(t)}` : ''}`)));
  const feed = await feedP;
  if (lists.every((p) => p.status === 'rejected') && !feed.length) throw lists[0].reason;
  return lists.filter((p) => p.status === 'fulfilled').flatMap((p) => p.value.jobs || []).map((x) => ({
    source: 'Jobicy', title: strip(x.jobTitle), company: x.companyName,
    location: x.jobGeo || 'Anywhere', remote: true,
    openToPK: OPEN_TO_PK.test(x.jobGeo || 'Anywhere'),
    tags: [...(x.jobIndustry || []), x.jobLevel].filter(Boolean).map(strip), url: x.url, posted: toMs(x.pubDate),
    salary: money(x.salaryMin, x.salaryMax, x.salaryCurrency, x.salaryPeriod), text: strip(x.jobExcerpt), contacts: findEmails(x.jobDescription),
  })).concat(feed);
}
// Jobicy's RSS feed: its newest 200 jobs of every kind, about a day's worth.
async function jobicyFeed() {
  return rssItems(await getText('https://jobicy.com/feed/job_feed')).filter((t) => t.link?.[0] && t.title?.[0]).map((t) => {
    const loc = strip(t['job_listing:location']?.[0]) || 'Anywhere';
    const html = t['content:encoded']?.[0] || t.description?.[0] || '';
    return {
      source: 'Jobicy', title: strip(t.title[0]), company: strip(t['job_listing:company']?.[0]) || 'Company not listed',
      location: loc, remote: true, openToPK: OPEN_TO_PK.test(loc),
      tags: [t['job_listing:category']?.[0], t['job_listing:job_type']?.[0]].filter(Boolean).map(strip), url: t.link[0], posted: toMs(t.pubDate?.[0]),
      salary: money(t['job_listing:salary_min']?.[0], t['job_listing:salary_max']?.[0], t['job_listing:salary_currency']?.[0], t['job_listing:salary_period']?.[0]),
      text: strip(html).slice(0, 2500), blurb: strip(html).slice(0, 1500), contacts: findEmails(html),
    };
  });
}

async function arbeitnow() {
  const pages = await Promise.allSettled([1, 2].map((n) => getJson(`https://www.arbeitnow.com/api/job-board-api?page=${n}`)));
  if (pages.every((p) => p.status === 'rejected')) throw pages[0].reason;
  return pages.filter((p) => p.status === 'fulfilled').flatMap((p) => p.value.data || []).map((x) => ({
    source: 'Arbeitnow', title: x.title, company: x.company_name,
    location: x.location || (x.remote ? 'Remote' : ''), remote: !!x.remote, openToPK: false,
    tags: x.tags || [], url: x.url, posted: toMs(x.created_at), text: strip(x.description).slice(0, 2500), contacts: findEmails(x.description),
  }));
}

// Jooble: searches across job sites in Pakistan (local boards and company career pages), so
// it brings Lahore/Karachi/Islamabad and Pakistan-remote QA jobs the remote boards never list.
// Needs a free API key (https://jooble.org/api/about) in the JOOBLE_API_KEY environment
// variable; without it the source is skipped and the page shows that it needs setting up.
// The key allows only 100 requests a day, so the Jooble calls live in /api/jooble, which
// Vercel's CDN caches for 3 hours; this function only reads that cached reply.
const PK_PLACE = /\b(?:pakistan|lahore|karachi|islamabad|rawalpindi|faisalabad|multan|peshawar|quetta|sialkot|gujranwala|hyderabad|remote)\b/i;
let joobleCache = { at: 0, jobs: null };
async function jooble(ctx) {
  const key = (process.env.JOOBLE_API_KEY || '').trim();
  if (!key) { const e = new Error('needs a free API key (JOOBLE_API_KEY)'); e.setup = true; throw e; }
  if (joobleCache.jobs && Date.now() - joobleCache.at < 30 * 60e3) return joobleCache.jobs;
  if (!ctx?.origin) throw new Error('no site address to reach /api/jooble');
  const r = await fetch(`${ctx.origin}/api/jooble`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  const data = await r.json().catch(() => null);
  if (!data) throw new Error(`HTTP ${r.status}`);
  // No key, or a key from another country's Jooble site: shown as "needs key", not as broken.
  if (data.setup || /pk\.jooble\.org/.test(data.error || '')) { const e = new Error(data.error); e.setup = true; throw e; }
  if (data.error) throw new Error(data.error);
  const jobs = (data.jobs || []).map((x) => {
    const loc = strip(x.location) || 'Pakistan';
    return {
      source: 'Jooble', title: strip(x.title), company: strip(x.company) || 'Company not listed',
      location: loc, remote: /\b(?:remote|work\s+from\s+home|wfh)\b/i.test(`${x.title} ${x.type} ${x.location} ${x.snippet}`),
      // Searched in Pakistan: the job is in a Pakistani city or remote from Pakistan.
      openToPK: PK_PLACE.test(loc) || !x.location,
      tags: [x.type].filter(Boolean).map(strip), url: x.link, posted: toMs(x.updated),
      salaryText: strip(x.salary), text: strip(x.snippet), blurb: strip(x.snippet), contacts: findEmails(x.snippet),
    };
  });
  joobleCache = { at: Date.now(), jobs };
  return jobs;
}

// Real Work From Anywhere: only jobs open to people in any country, so all of them are open to
// Pakistan. Titles read "Job title at Company".
const splitAt = (full) => { const m = String(full).match(/^(.*\S)\s+at\s+(\S.*)$/); return m ? [m[1], m[2]] : [full, '']; };
async function realWorkFromAnywhere() {
  return rssItems(await getText('https://www.realworkfromanywhere.com/rss.xml')).filter((t) => t.link?.[0] && t.title?.[0]).map((t) => {
    const [title, company] = splitAt(strip(t.title[0]).replace(/\s*\(remote\)\s*/i, ' ').trim());
    const desc = t.description?.[0] || '';
    return {
      source: 'Real Work From Anywhere', title, company: company || 'Company not listed', location: 'Worldwide', remote: true, openToPK: true,
      tags: [], url: t.link[0], posted: toMs(t.pubDate?.[0]), text: strip(desc).slice(0, 2500), blurb: strip(desc).slice(0, 1500), contacts: findEmails(desc),
    };
  });
}

// Remote First Jobs and NoDesk: the newest remote jobs of every kind (the feeds don't say which
// countries may apply). Titles read "Job title at Company".
async function remoteTitleFeed(source, url) {
  return rssItems(await getText(url)).filter((t) => t.link?.[0] && t.title?.[0]).map((t) => {
    const [title, company] = splitAt(strip(t.title[0]));
    const desc = t.description?.[0] || '';
    const loc = desc.match(/\b(?:location|region)\s*:\s*([^.\n<]{3,60})/i)?.[1]?.trim() || 'Remote';
    return {
      source, title, company: company || 'Company not listed', location: loc, remote: true, openToPK: OPEN_TO_PK.test(loc),
      tags: [], url: t.link[0], posted: toMs(t.pubDate?.[0]), text: strip(desc).slice(0, 2500), blurb: strip(desc).slice(0, 1500), contacts: findEmails(desc),
    };
  });
}
const remoteFirstJobs = () => remoteTitleFeed('Remote First Jobs', 'https://remotefirstjobs.com/rss/jobs.rss');
const nodesk = () => remoteTitleFeed('NoDesk', 'https://nodesk.co/remote-jobs/index.xml');

// Working Nomads: remote jobs with the countries/regions that may apply.
async function workingNomads() {
  const j = await getJson('https://www.workingnomads.com/api/exposed_jobs/');
  return (Array.isArray(j) ? j : []).filter((x) => x.url && x.title).map((x) => ({
    source: 'Working Nomads', title: strip(x.title), company: strip(x.company_name) || 'Company not listed',
    location: strip(x.location) || 'Remote', remote: true, openToPK: OPEN_TO_PK.test(x.location || '') || /\bpakistan\b/i.test(x.location || ''),
    tags: [x.category_name, ...String(x.tags || '').split(',')].map(strip).filter(Boolean).slice(0, 4), url: x.url, posted: toMs(x.pub_date),
    text: strip(x.description).slice(0, 2500), blurb: strip(x.description).slice(0, 1500), contacts: findEmails(x.description),
  }));
}

// Dribbble: design jobs. Titles read "Company is hiring for a position of Job title in Place";
// the feed also holds a few very old posts, so only the last 60 days are kept.
async function dribbble() {
  return rssItems(await getText('https://dribbble.com/jobs.rss')).filter((t) => t.link?.[0] && t.title?.[0]).map((t) => {
    const full = strip(t.title[0]);
    const m = full.match(/^(.*?)\s+is hiring for a position of\s+(.*?)(?:\s+in\s+([^]*))?$/i);
    const loc = (m?.[3] || 'See the post').trim();
    return {
      source: 'Dribbble', title: m ? m[2] : full, company: m ? m[1] : strip(t['dc:creator']?.[0]) || 'Company not listed',
      location: loc, remote: /\bremote|anywhere\b/i.test(loc), openToPK: OPEN_TO_PK.test(loc) || /\bpakistan\b/i.test(loc),
      tags: ['Design'], url: t.link[0].replace(/\?source=feed$/, ''), posted: toMs(t.pubDate?.[0]), text: full,
    };
  }).filter((j) => j.posted && Date.now() - j.posted < 60 * DAY_MS);
}

// Company career pages and Hacker News "Who is hiring?", from /api/companies: that reply is
// kept by Vercel's CDN for an hour (company pages change slowly), and read once per run here.
let companiesCache = { at: 0, data: null };
function companiesReply(ctx) {
  if (companiesCache.data && Date.now() - companiesCache.at < 20 * 60e3) return Promise.resolve(companiesCache.data);
  if (!ctx?.origin) return Promise.reject(new Error('no site address to reach /api/companies'));
  return (ctx.companies ||= fetch(`${ctx.origin}/api/companies`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
    .then(async (r) => {
      const data = await r.json().catch(() => null);
      if (!data || !Array.isArray(data.jobs)) throw new Error(`HTTP ${r.status}`);
      companiesCache = { at: Date.now(), data };
      return data;
    }));
}
async function companySites(ctx) {
  const d = await companiesReply(ctx);
  const boards = d.boards || [], ok = boards.filter((b) => b.ok);
  if (!ok.length) throw new Error('no company page answered');
  const jobs = d.jobs.filter((j) => j.source === 'Company sites');
  jobs.detail = `${ok.length} of ${boards.length} company career pages read: ${ok.filter((b) => b.kept).map((b) => b.company).filter((c, i, a) => a.indexOf(c) === i).join(', ')}`;
  return jobs;
}
async function hackerNews(ctx) {
  const d = await companiesReply(ctx);
  if (d.hn && !d.hn.ok) throw new Error(d.hn.error || 'unavailable');
  const jobs = d.jobs.filter((j) => j.source === 'Hacker News');
  jobs.detail = `${d.hn?.posts || jobs.length} posts in this month's "Who is hiring?" thread`;
  return jobs;
}

const SOURCES = {
  Himalayas: himalayas, 'Company sites': companySites, 'We Work Remotely': weworkremotely, 'Real Work From Anywhere': realWorkFromAnywhere,
  Jobicy: jobicy, RemoteOK: remoteok, 'Working Nomads': workingNomads, 'Remote First Jobs': remoteFirstJobs, NoDesk: nodesk, Remotive: remotive,
  'Hacker News': hackerNews, Dribbble: dribbble, Arbeitnow: arbeitnow, Jooble: jooble,
};

// The newest jobs only, for /api/latest (read about once a minute): one request per board, to
// the feed that lists that board's newest jobs.
export const LATEST = {
  Himalayas: himalayasFeed, 'We Work Remotely': weworkremotely, Jobicy: jobicyFeed, RemoteOK: remoteok,
  'Real Work From Anywhere': realWorkFromAnywhere, 'Remote First Jobs': remoteFirstJobs, NoDesk: nodesk, 'Working Nomads': workingNomads, Remotive: remotive,
};

function hashId(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
}

// First words of the description, without a repeated "Job Title: ..." / "Location: ..." header.
export function summarize(text, title) {
  let s = String(text || '').trim();
  s = s.replace(/^(?:job\s*title|position|role)\s*:\s*/i, '');
  if (title && s.toLowerCase().startsWith(String(title).toLowerCase())) s = s.slice(String(title).length);
  const FIELD = '(?:location|employment\\s+type|job\\s+type|type|department|schedule|experience|work\\s+mode|salary)';
  const header = new RegExp(`^[\\s:|–-]*${FIELD}\\s*:\\s*.*?(?=\\s${FIELD}\\s*:|[.!]\\s|$)[.!]?`, 'i');
  for (let i = 0; i < 6 && header.test(s); i++) s = s.replace(header, '');
  s = s.replace(/^[\s:|.–-]+/, '');
  // A leading section heading, often glued to the next word ("Job OverviewWe are…").
  s = s.replace(/^(?:job\s+overview|role\s+overview|overview|about\s+us|about\s+the\s+(?:role|company|job|position)|job\s+description|position\s+summary|summary|who\s+we\s+are|the\s+role|the\s+opportunity)\s*:?\s*/i, '');
  // One real sentence about the role beats "Category: … Location: …" headers and company history.
  const sentences = s.split(/(?<=[.!?])\s+|\s+[•·]\s+/)
    .map((x) => x.replace(/^.{0,120}?\babout\s+the\s+(?:role|position|job)\b\s*:?\s*/i, '').replace(/^About\s+[A-Z][\w&.-]*?(?=[A-Z][a-z])/, '').trim());
  const prose = sentences.filter((x) => x.split(/\s+/).length >= 8 && !/^[^.]{0,30}:/.test(x) && /\b(?:we|we're|you|you'll|our|is|are|will|seeking|looking|join|hiring|responsible)\b/i.test(x));
  const pick = prose.find((x) => /\b(?:qa|test\w*|quality|automation|engineer\w*|tester)\b/i.test(x)) || prose[0];
  if (!pick) return (s.match(/\b\w+\s*:/g) || []).length >= 2 || s.split(/\s+/).length < 6 ? '' : clip(s);
  return clip(pick);
}
const clip = (s) => (s.length > 220 ? s.slice(0, 217).replace(/\s+\S*$/, '') + '…' : s);

// Most jobs a category keeps (best score first), so the reply stays small enough for phones.
// Jobs posted in the last 24 hours, and jobs open to Pakistan, are always kept and don't count.
const PER_CATEGORY = { [QA_CATEGORY]: 300 };
const PER_CATEGORY_DEFAULT = 150;
const isFresh = (j) => j.posted && Date.now() - j.posted <= DAY_MS;
const alwaysKept = (j) => isFresh(j) || j.openToPK;
// "Acme Inc." and "Acme" are the same company.
const coKey = (c) => String(c || '').toLowerCase().replace(/\b(?:inc|ltd|llc|gmbh|corp|corporation|limited|co|plc|pvt|private|s\.?a|ag|b\.?v|technologies|technology|labs?|group|holdings?)\b\.?/g, '').replace(/[^a-z0-9]+/g, '');
// Some boards list every eligible country (700+ characters): the first few are kept (Pakistan
// first when included) and the rest counted.
function shortPlaces(loc) {
  const parts = String(loc || '').split(/\s*,\s*/).filter(Boolean);
  if (parts.length <= 8) return { location: loc };
  const pk = parts.findIndex((x) => /^pakistan$/i.test(x));
  const lead = pk >= 0 ? [parts[pk], ...parts.filter((_, i) => i !== pk).slice(0, 5)] : parts.slice(0, 6);
  return { location: lead.join(', '), locMore: parts.length - lead.length };
}

export function rank(all) {
  const seen = new Map();
  for (let j of all) {
    // "Apply: mailto:hr@acme.com" — the address is the contact; the job's page is the link.
    if (/^mailto:/i.test(j.url || '')) { const addr = j.url.slice(7).split('?')[0].trim().toLowerCase(); j = { ...j, url: j.pageUrl || '', contacts: [...new Set([...(/^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/i.test(addr) && !NOT_CONTACT.test(addr) ? [addr] : []), ...(j.contacts || [])])] }; }
    if (!j.url || !/^https?:\/\//i.test(j.url) || !String(j.title || '').trim()) continue;
    const key = `${String(j.title).toLowerCase().replace(/[^a-z0-9]+/g, '')}|${coKey(j.company)}`;
    const prev = seen.get(key);
    // Keep one copy: the one known to be open to Pakistan, else the company's own page; an
    // email address in either copy is kept.
    if (prev) {
      const better = j.openToPK !== prev.openToPK ? j.openToPK : j.source === 'Company sites' && prev.source !== 'Company sites';
      const contacts = j.contacts?.length ? j.contacts : prev.contacts;
      if (!better) { if (!prev.contacts?.length && contacts?.length) prev.contacts = contacts; continue; }
      j = { ...j, contacts };
    }
    seen.set(key, j);
  }
  const scored = [...seen.values()].map((j) => {
    const { score, reasons, skills, category } = scoreJob(j);
    const { text, blurb, ...rest } = j;
    return { ...rest, ...shortPlaces(j.location), id: hashId(j.url), category, score, reasons, skills, summary: summarize(blurb ?? text, j.title) };
  }).sort((a, b) => b.score - a.score || b.posted - a.posted);
  const kept = {};
  return scored.filter((j) => alwaysKept(j) || (kept[j.category] = (kept[j.category] || 0) + 1) <= (PER_CATEGORY[j.category] ?? PER_CATEGORY_DEFAULT));
}

export default async function handler(req, res) {
  const names = Object.keys(SOURCES);
  const started = Date.now();
  // This deployment's own address, so /api/jooble is read through the CDN cache.
  const host = req.headers?.['x-forwarded-host'] || req.headers?.host;
  const proto = req.headers?.['x-forwarded-proto'] || (/^(?:localhost|127\.)/.test(host || '') ? 'http' : 'https');
  const ctx = { origin: host ? `${proto}://${host}` : '' };
  const results = await Promise.allSettled(names.map((n) => SOURCES[n](ctx)));
  const sources = names.map((name, i) => {
    const r = results[i];
    return r.status === 'fulfilled' ? { name, ok: true, count: r.value.length, ...(r.value.detail ? { detail: r.value.detail } : {}) } : { name, ok: false, ...(r.reason?.setup ? { setup: true } : {}), error: String(r.reason?.message || r.reason).slice(0, 80) };
  });
  const all = results.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
  const jobs = rank(all);
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800');
  res.status(sources.some((s) => s.ok) ? 200 : 502).json({
    updated: Date.now(), ms: Date.now() - started, totalScanned: all.length, sources, jobs,
  });
}
