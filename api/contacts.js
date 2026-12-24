// GET /api/contacts?company=Acme%20Inc&url=<job link>&location=<job location>
// The hiring email a company publishes, found the way a person would, anywhere in the world:
//   1. the company's website: from the job link itself when it is on the company's own site; from
//      the "company website" link on its hiring-system page (Greenhouse, Lever, Ashby, Workable …);
//      from Clearbit's and Wikidata's company lookups (only a result whose name is the company's
//      own, so a similar-sounding company is never used); or by trying name.com, name.pk, name.io …
//      and the job's country (name.de, name.ae …), keeping one only if its homepage names the company;
//   2. reads the homepage, the careers / jobs / join / contact / about / team pages it links to and
//      the usual addresses of those pages, plus the job post itself — where robots.txt allows it;
//   3. keeps addresses at the company's own domain that are hiring inboxes (careers@, hr@, jobs@ …),
//      a recruiter's address the post says to send the CV to, or else the general inbox (info@ …).
//      Hidden addresses are read too: mailto: links, "name [at] company [dot] com", HTML-encoded "@"
//      and Cloudflare's email protection.
// Addresses are never guessed: an address nobody published bounces and looks like spam.
// Vercel's CDN keeps each answer for a day, so a company is looked up at most once a day.
export const config = { maxDuration: 25 };

const UA = 'Mozilla/5.0 (compatible; SajidJobCenter/2.0; +https://sajidthebhatti.vercel.app/job-center/privacy.html)';
const BOT = 'sajidjobcenter';
const PAGE_MS = 4500;

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi;
// The whole local part is the inbox name, optionally followed by "-pk", ".team", "2" …
const HIRING = /^(?:hr|careers?|jobs?|recruit(?:ing|ment|ers?)?|talent|hiring|apply|applications?|cv|resumes?|people|join(?:us)?|vacanc(?:y|ies)|employment|hrd|humanresources|human\.resources)(?:[._-][a-z0-9._-]*|\d*)$/i;
const GENERAL = /^(?:info|contact|contactus|hello|hi|office|enquir\w*|inquir\w*|admin|team|mail|general)$/i;
const PAGE_HINT = /career|jobs?\b|join|work-with-us|workwithus|vacanc|hiring|recruit|contact|about/i;
const SUFFIX = new Set(['inc', 'llc', 'ltd', 'limited', 'pvt', 'private', 'gmbh', 'co', 'corp', 'corporation', 'company', 'sa', 'ag', 'bv', 'plc', 'pty', 'srl', 'group', 'holdings', 'the', 'and', 'llp', 'sas', 'ab', 'oy', 'as', 'kg', 'smc', 'spa']);
const NOT_A_COMPANY = /^(?:company not listed|confidential|anonymous|undisclosed|n\/?a|private|hiring company|stealth)/i;

const words = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !SUFFIX.has(w));
const squash = (s) => words(s).join('');

// Clearbit's suggestions for the name whose name or domain is the company's own. When several
// different companies share the name, none is used: emailing the wrong one is worse than none.
async function findDomain(company) {
  const want = squash(company);
  if (want.length < 3) return { domain: null };
  const r = await fetch(`https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(company)}`,
    { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(PAGE_MS) });
  if (!r.ok) throw new Error(`company lookup HTTP ${r.status}`);
  const list = await r.json();
  const hits = [];
  for (const c of Array.isArray(list) ? list : []) {
    const domain = String(c.domain || '').toLowerCase();
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(domain)) continue;
    const label = domain.split('.').slice(0, -1).join('').replace(/[^a-z0-9]/g, '');
    if (squash(c.name) === want || label === want) hits.push({ domain, name: domain.split('.')[0] });
  }
  // arbisoft.com and arbisoft.eu are one company; csquareonline.com and creativechaos.co are not.
  if (new Set(hits.map((h) => h.name)).size > 1) return { domain: null, ambiguous: hits.map((h) => h.domain).slice(0, 4) };
  const best = hits.find((h) => h.domain.endsWith('.com')) || hits.find((h) => /\.pk$/.test(h.domain)) || hits[0];
  return { domain: best?.domain || null };
}

// Not in Clearbit: try name.com, name.pk … and use one only if it answers, isn't a parked
// "domain for sale" page, and its title names the company.
const GENERIC = new Set(['careers', 'jobs', 'services', 'service', 'consulting', 'consultants', 'solutions', 'systems', 'technologies', 'technology', 'tech', 'digital', 'media', 'agency', 'global', 'international', 'pakistan', 'pk', 'hiring', 'recruitment']);
const PARKED = /domain (?:name )?(?:is |may be )?for sale|buy this domain|this domain (?:is|has been) (?:parked|registered)|parked (?:free|domain)|sedoparking|hugedomains|afternic|dan\.com\/|domain parking|is available for purchase/i;
const TLDS = ['com', 'pk', 'com.pk', 'io', 'ai', 'co', 'net', 'org', 'dev', 'tech', 'app'];
// A job in Germany is more likely at name.de: the job's country adds its own endings first.
const COUNTRY_TLD = [[/\b(?:germany|deutschland|berlin|munich|münchen|hamburg)\b/i, ['de']], [/\b(?:united kingdom|uk|england|london|manchester|scotland)\b/i, ['co.uk', 'uk']], [/\b(?:uae|united arab emirates|dubai|abu dhabi)\b/i, ['ae']],
  [/\b(?:saudi|riyadh|jeddah|ksa)\b/i, ['sa', 'com.sa']], [/\b(?:india|bangalore|bengaluru|mumbai|delhi|hyderabad|pune|chennai)\b/i, ['in', 'co.in']], [/\b(?:canada|toronto|vancouver|montreal)\b/i, ['ca']], [/\b(?:australia|sydney|melbourne)\b/i, ['com.au', 'au']],
  [/\b(?:netherlands|amsterdam)\b/i, ['nl']], [/\b(?:france|paris)\b/i, ['fr']], [/\b(?:spain|madrid|barcelona)\b/i, ['es']], [/\b(?:italy|milan|rome)\b/i, ['it']], [/\b(?:poland|warsaw|krakow)\b/i, ['pl']], [/\b(?:ukraine|kyiv|kiev)\b/i, ['ua', 'com.ua']],
  [/\b(?:sweden|stockholm)\b/i, ['se']], [/\b(?:singapore)\b/i, ['sg', 'com.sg']], [/\b(?:malaysia|kuala lumpur)\b/i, ['my', 'com.my']], [/\b(?:philippines|manila)\b/i, ['ph', 'com.ph']], [/\b(?:nigeria|lagos)\b/i, ['ng', 'com.ng']], [/\b(?:kenya|nairobi)\b/i, ['co.ke']],
  [/\b(?:egypt|cairo)\b/i, ['eg', 'com.eg']], [/\b(?:bangladesh|dhaka)\b/i, ['com.bd']], [/\b(?:sri lanka|colombo)\b/i, ['lk']], [/\b(?:turkey|türkiye|istanbul)\b/i, ['com.tr']], [/\b(?:ireland|dublin)\b/i, ['ie']], [/\b(?:brazil|brasil|são paulo|sao paulo)\b/i, ['com.br']], [/\b(?:south africa|cape town|johannesburg)\b/i, ['co.za']]];
const tldsFor = (location) => { const extra = COUNTRY_TLD.filter(([re]) => re.test(String(location || ''))).flatMap(([, t]) => t); return [...new Set([...TLDS.slice(0, 3), ...extra, ...TLDS.slice(3)])]; };
// Sites a job link can point to that are not the company's own.
const NOT_COMPANY_HOST = /(?:^|\.)(?:linkedin|indeed|glassdoor|rozee|mustakbil|bayt|naukri|monster|ziprecruiter|simplyhired|jooble|himalayas|remotive|remoteok|jobicy|arbeitnow|weworkremotely|workingnomads|nodesk|dribbble|realworkfromanywhere|remotefirstjobs|wellfound|angel|ycombinator|news\.ycombinator|greenhouse|lever|ashbyhq|workable|breezy|bamboohr|smartrecruiters|recruitee|teamtailor|jobvite|applytojob|icims|myworkdayjobs|workday|successfactors|taleo|oraclecloud|personio|rippling|gem|dover|pinpointhq|homerun|freshteam|zoho|google|facebook|twitter|x|instagram|youtube|github|notion|medium|bit|t|lnkd|wa|t\.me|telegram|whatsapp|apple|microsoft|amazon|aws)\.(?:[a-z.]+)$/i;
const ATS_HOST = /(?:^|\.)(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|breezy\.hr|bamboohr\.com|smartrecruiters\.com|recruitee\.com|teamtailor\.com|jobvite\.com|applytojob\.com|icims\.com|myworkdayjobs\.com|personio\.(?:de|com)|rippling\.com|pinpointhq\.com|homerun\.co|freshteam\.com|zohorecruit\.com|wellfound\.com)$/i;
const SOCIAL_HOST = /(?:^|\.)(?:linkedin|facebook|twitter|x|instagram|youtube|github|glassdoor|crunchbase|medium|tiktok|threads|t|bit|lnkd|google|apple|microsoft|wikipedia|notion|slack|discord|vimeo|behance|dribbble|producthunt|trustpilot|g2|capterra|angel|wellfound|ycombinator|indeed|greenhouse|lever|ashbyhq|workable|breezy|bamboohr|smartrecruiters|recruitee|teamtailor|jobvite|applytojob|icims|myworkdayjobs|personio|rippling|calendly|typeform|mailchimp|hubspot|cloudflare|googleapis|gstatic|w3|schema|creativecommons)\.(?:[a-z.]+)$/i;
// "careers.acme.com" and "acme.co.uk" → the site's own name.
const SECOND = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'ltd', 'plc', 'me']);
export function siteOf(host) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  const parts = h.split('.');
  if (parts.length <= 2) return h;
  const n = parts.at(-1).length === 2 && SECOND.has(parts.at(-2)) ? 3 : 2;
  return parts.slice(-n).join('.');
}
// "Zameen.com" or "Educative.io" as a company name is its web address.
const nameAsDomain = (company) => { const m = String(company || '').trim().toLowerCase().match(/^([a-z0-9][a-z0-9-]{1,62}(?:\.[a-z0-9-]+)*\.(?:com|io|ai|co|pk|net|org|dev|app|tech|me|so|xyz|co\.uk|com\.pk))$/); return m ? m[1] : null; };
// The company's own name in a hiring-system link: boards.greenhouse.io/acme, jobs.lever.co/acme, acme.breezy.hr …
function atsSlug(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const h = u.hostname.toLowerCase(), first = u.pathname.split('/').filter(Boolean)[0] || '';
  let slug = null;
  if (/(?:^|\.)(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|jobvite\.com|pinpointhq\.com|wellfound\.com)$/.test(h)) slug = first;
  else if (/\.(?:breezy\.hr|bamboohr\.com|recruitee\.com|teamtailor\.com|applytojob\.com|myworkdayjobs\.com|personio\.(?:de|com)|homerun\.co|freshteam\.com|zohorecruit\.com|icims\.com)$/.test(h)) slug = h.split('.')[0];
  slug = String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  return slug.length >= 3 && !/^(?:jobs?|careers?|apply|boards?|www|embed|api|job-boards)$/.test(slug) ? slug : null;
}
// The company's own website, when the job link is on it (not a job board, hiring system or social site).
function domainFromJobUrl(url) {
  try { const u = new URL(url); if (!/^https?:$/.test(u.protocol) || NOT_COMPANY_HOST.test(u.hostname) || ATS_HOST.test(u.hostname) || /^(?:\d+\.){3}\d+$/.test(u.hostname)) return null; return siteOf(u.hostname); } catch { return null; }
}
// A hiring-system page (Greenhouse, Lever …) usually links to the company's website.
async function domainFromAts(url, company) {
  let u; try { u = new URL(url); } catch { return null; }
  if (!ATS_HOST.test(u.hostname)) return null;
  const page = await getPage(url).catch(() => null);
  if (!page) return null;
  const want = squash(company), seen = new Map();
  for (const m of page.html.matchAll(/href\s*=\s*["'](https?:\/\/[^"'\s>]+)/gi)) {
    let l; try { l = new URL(m[1]); } catch { continue; }
    const site = siteOf(l.hostname);
    if (!site || ATS_HOST.test(l.hostname) || SOCIAL_HOST.test(l.hostname) || NOT_COMPANY_HOST.test(l.hostname) || /\.(?:png|jpe?g|gif|svg|webp|css|js|ico|pdf)$/i.test(l.pathname)) continue;
    seen.set(site, (seen.get(site) || 0) + (site.split('.')[0].replace(/[^a-z0-9]/g, '') === want || want.includes(site.split('.')[0]) ? 100 : 1));
  }
  const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}
// Wikidata knows the official website of most companies of any size, worldwide.
async function wikidataDomain(company) {
  const want = squash(company);
  if (want.length < 3) return null;
  const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(company)}&language=en&type=item&limit=5&format=json&origin=*`,
    { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(PAGE_MS) });
  if (!r.ok) return null;
  const hits = ((await r.json()).search || []).filter((e) => squash(e.label) === want || (e.aliases || []).some((a) => squash(a) === want));
  for (const e of hits.slice(0, 2)) {
    const c = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${e.id}&property=P856&format=json&origin=*`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(PAGE_MS) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    const site = c?.claims?.P856?.[0]?.mainsnak?.datavalue?.value;
    if (site) { try { return siteOf(new URL(site).hostname); } catch {} }
  }
  return null;
}
function namesCompany(html, company) {
  const h = String(html || '');
  const bits = [h.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i)?.[1], h.match(/property=["']og:site_name["'][^>]*content=["']([^"']{0,200})/i)?.[1],
    h.match(/<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, ' ')].filter(Boolean).join(' ');
  const hay = squash(bits), w = words(company);
  const core = w.filter((x) => !GENERIC.has(x)).join('');
  return !!hay && (hay.includes(w.join('')) || (core.length >= 4 && hay.includes(core)));
}
async function guessDomain(company, location, extra = []) {
  const w = words(String(company).replace(/\.(?:com|io|ai|co|pk|net|org|dev|app|tech)$/i, ''));
  const core = w.filter((x) => !GENERIC.has(x)).join('');
  const bases = [...new Set([w.join(''), core, w.join('-'), ...extra])].filter((b) => b.length >= 4 && b.length <= 40);
  if (!bases.length) return null;
  const { lookup: dnsLookup } = await import('node:dns/promises');
  const cands = bases.flatMap((b) => tldsFor(location).map((t) => `${b}.${t}`));
  const live = (await Promise.all(cands.map((d) => Promise.race([dnsLookup(d).then(() => d), new Promise((r) => setTimeout(() => r(null), 2500))]).catch(() => null))))
    .filter(Boolean).slice(0, 5);
  const sites = await Promise.all(live.map((d) => readSite(d).catch(() => null)));
  const ok = sites.find((s) => s?.home && !PARKED.test(s.home.html) && namesCompany(s.home.html, company));
  return ok || null;
}

// robots.txt and the homepage (when robots.txt allows it).
async function readSite(domain) {
  const origin = `https://${domain}`;
  const robots = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(3000) })
    .then((r) => (r.ok ? r.text() : '')).catch(() => '');
  const allowed = (u) => { try { return robotsAllows(robots, new URL(u).pathname); } catch { return false; } };
  const homeOk = allowed(`${origin}/`);
  const home = homeOk ? await getPage(`${origin}/`).catch(() => null) : null;
  return { domain, origin, allowed, homeOk, home };
}

// robots.txt rules for us (our own group if there is one, else "*"); longest match wins.
function robotsAllows(txt, path) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) groups.push(cur = { agents: [], rules: [] });
      cur.agents.push(val.toLowerCase()); lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push({ allow: key === 'allow', path: val });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && BOT.includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  let best = null;
  for (const r of rules) {
    if (!r.path) continue; // "Disallow:" with nothing allows everything
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return !best || best.allow;
}

async function getPage(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: AbortSignal.timeout(PAGE_MS) });
  if (!r.ok || !/html|text/i.test(r.headers.get('content-type') || '')) return null;
  const html = await r.text();
  return { url: r.url, html: html.slice(0, 600_000) };
}

// Emails printed in the page, in mailto: links, or hidden by Cloudflare's email protection.
export function pageEmails(html) {
  const text = decodeText(html);
  return [...new Set((text.match(EMAIL_RE) || []).map((e) => e.toLowerCase().replace(/\.+$/, '')))];
}
export function decodeText(html) {
  return String(html || '')
    .replace(/data-cfemail="([0-9a-f]+)"/gi, (_, hex) => ` ${cfDecode(hex)} `)
    .replace(/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/gi, (_, hex) => ` ${cfDecode(hex)} `)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#0*64;|&#x0*40;|&commat;|%40|＠/gi, '@')
    .replace(/&#0*46;|&#x0*2e;|&period;/gi, '.')
    .replace(/\s*[[({<]\s*at\s*[\])}>]\s*/gi, '@')
    .replace(/\s*[[({<]\s*dot\s*[\])}>]\s*/gi, '.')
    // "careers at acme dot com" written out in words
    .replace(/\b([a-z0-9][a-z0-9._-]{0,40})\s+at\s+([a-z0-9-]{2,63})((?:\s+dot\s+[a-z0-9-]{2,24}){1,3})\b/gi, (_, a, b, c) => `${a}@${b}${c.replace(/\s+dot\s+/gi, '.')}`)
    .replace(/\s+/g, ' ');
}
// An address the page says to send the CV to, even at Gmail or another domain.
const APPLY_NEAR = /\b(?:cv|cvs|resume|résumé|resumes|apply|applications?|applicants?|candidates?|hiring|careers?|jobs?|recruit\w*|vacanc\w*|talent|interested|join\s+(?:us|our))\b/i;
export function applyEmails(html) {
  const text = decodeText(html);
  const out = new Set();
  for (const m of text.matchAll(EMAIL_RE)) {
    const e = m[0].toLowerCase().replace(/\.+$/, '');
    const around = text.slice(Math.max(0, m.index - 160), m.index + e.length + 60);
    if (APPLY_NEAR.test(around) || HIRING.test(e.split('@')[0])) out.add(e);
  }
  return [...out].filter(usable);
}
function cfDecode(hex) {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

// The usual addresses of hiring and contact pages, tried as well as the links found.
const COMMON_PATHS = ['/careers', '/career', '/jobs', '/join-us', '/joinus', '/join', '/work-with-us', '/vacancies', '/hiring', '/contact', '/contact-us', '/contactus', '/about', '/about-us', '/team'];
// Same-site links that look like careers / contact / about pages, best first.
function pageLinks(html, base, domain) {
  const seen = new Set(), out = [];
  for (const m of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let u;
    try { u = new URL(m[1].trim(), base); } catch { continue; }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!/^https?:$/.test(u.protocol) || !(host === domain || host.endsWith('.' + domain))) continue;
    const label = `${u.pathname} ${m[2].replace(/<[^>]+>/g, ' ')}`;
    if (!PAGE_HINT.test(label)) continue;
    u.hash = ''; u.search = '';
    if (seen.has(u.href) || u.pathname === '/' ) continue;
    seen.add(u.href);
    out.push({ href: u.href, rank: /career|jobs?\b|join|vacanc|hiring|recruit|work-with-us/i.test(label) ? 0 : /contact/i.test(label) ? 1 : 2 });
  }
  return out.sort((a, b) => a.rank - b.rank).map((x) => x.href);
}

const NOT_FOR_APPLYING = /accommodat|disabilit|benefit|payroll|billing|invoice|privacy|legal|security|abuse|unsubscribe|no-?reply|noreply|support|sales|marketing|press|media|investor|webmaster|postmaster|hostmaster|admin@|dmca|complaint/i;
const BOARD_MAIL = /@(?:[a-z0-9-]+\.)?(?:himalayas\.app|remotive\.com|remoteok\.com|jobicy\.com|arbeitnow\.com|weworkremotely\.com|workingnomads\.com|nodesk\.co|jooble\.org|linkedin\.com|indeed\.com|glassdoor\.com|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|bamboohr\.com|breezy\.hr|sentry\.io|wixpress\.com|squarespace\.com|wordpress\.com|example\.com)$/i;
const NOT_CONTACT = /^(?:no-?reply|donotreply|do-not-reply|privacy|gdpr|dpo|abuse|security|legal|unsubscribe|press|media|example|test|user|name|email|you|your\.?name|first\.?last|firstname\.lastname|someone|john\.?doe|jane\.?doe)@|@(?:example|test|domain|email|sentry|yourcompany|company|mail)\.|\.(?:png|jpe?g|gif|svg|webp|js|css)$/i;
const EMAIL_ONE = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/i; // EMAIL_RE is global: .test() on it would keep state
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const usable = (e) => EMAIL_ONE.test(e) && !NOT_CONTACT.test(e) && !BOARD_MAIL.test(e) && !NOT_FOR_APPLYING.test(e.split('@')[0]) && e.length <= 80;

// Where the company's website is. Several ways, cheapest and surest first.
async function findSite(name, url, location) {
  const direct = domainFromJobUrl(url) || nameAsDomain(name);
  if (direct) { const site = await readSite(direct).catch(() => null); if (site?.home && !PARKED.test(site.home.html)) return { site, how: domainFromJobUrl(url) ? 'the job link' : 'its name' }; }
  const [ats, cb, wd] = await Promise.all([
    domainFromAts(url, name).catch(() => null),
    findDomain(name).catch(() => ({ domain: null })),
    wikidataDomain(name).catch(() => null),
  ]);
  const tried = new Set();
  for (const [d, how] of [[ats, 'its hiring-system page'], [cb.domain, 'company lookup'], [wd, 'Wikidata']]) {
    if (!d || tried.has(d)) continue;
    tried.add(d);
    const site = await readSite(d).catch(() => null);
    if (!site?.home || PARKED.test(site.home.html)) continue;
    // A website from the hiring-system page must name the company; the lookups already matched the name.
    if (how === 'its hiring-system page' && !namesCompany(site.home.html, name) && !squash(name).includes(d.split('.')[0].replace(/[^a-z0-9]/g, ''))) continue;
    return { site, how };
  }
  const slug = atsSlug(url);
  const guessed = await guessDomain(name, location, slug ? [slug] : []);
  if (guessed) return { site: guessed, how: 'its web address' };
  return cb.ambiguous ? { ambiguous: cb.ambiguous } : {};
}

export async function lookup(company, url = '', location = '') {
  const name = String(company || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name || NOT_A_COMPANY.test(name)) return { company: name, domain: null, emails: [], kind: null, reason: 'no company name' };
  const jobUrl = /^https?:\/\//i.test(String(url || '')) ? String(url).slice(0, 500) : '';
  // The job post itself may say where to send the CV (read in parallel with the website search).
  const postP = jobUrl && !/(?:^|\.)(?:linkedin|indeed|glassdoor|facebook|instagram|x|twitter)\.com$/i.test(hostOf(jobUrl)) ? getPage(jobUrl).catch(() => null) : Promise.resolve(null);
  const found = await findSite(name, jobUrl, location);
  const post = await postP;
  const fromPost = post ? applyEmails(post.html).filter(usable) : [];
  if (found.ambiguous && !fromPost.length) return { company: name, domain: null, emails: [], kind: null, reason: `several companies are called this (${found.ambiguous.join(', ')})` };
  const site = found.site;
  if (!site) return fromPost.length ? { company: name, domain: null, emails: fromPost.slice(0, 3), kind: 'post', checked: [post.url] } : { company: name, domain: null, emails: [], kind: null, reason: 'website not found' };
  const { domain, origin, allowed, home } = site;
  if (home && PARKED.test(home.html)) return { company: name, domain, emails: [], kind: null, reason: 'that website is a parked domain' };

  const pages = home ? [home] : [];
  const linked = home ? pageLinks(home.html, home.url, domain) : [];
  const next = [...new Set([...linked.slice(0, 6), ...COMMON_PATHS.map((x) => origin + x)])].filter((u) => allowed(u) && !pages.some((p) => p.url === u)).slice(0, 12);
  pages.push(...(await Promise.all(next.map((u) => getPage(u).catch(() => null)))).filter(Boolean));
  if (!pages.length && !fromPost.length) return { company: name, domain, emails: [], kind: null, reason: site.homeOk ? 'website did not answer' : 'site asks robots not to read it' };

  // The company's own addresses; one elsewhere (Gmail …) only when the page says to send the CV there.
  const want = squash(name), label = domain.split('.')[0].replace(/[^a-z0-9]/g, '');
  const own = (e) => { const h = e.split('@')[1], l = h.split('.')[0].replace(/[^a-z0-9]/g, ''); return h === domain || h.endsWith('.' + domain) || (l.length >= 5 && (want.includes(l) || label.includes(l))); };
  const all = [...new Set(pages.flatMap((p) => pageEmails(p.html)))].filter(usable);
  const ownAll = all.filter(own);
  const hiring = ownAll.filter((e) => HIRING.test(e.split('@')[0]));
  const general = ownAll.filter((e) => GENERAL.test(e.split('@')[0]));
  const said = [...new Set([...fromPost, ...pages.flatMap((p) => applyEmails(p.html))])].filter((e) => usable(e) && !hiring.includes(e) && !general.includes(e));
  const emails = [...new Set([...hiring, ...said, ...general])].slice(0, 3);
  return {
    company: name, domain, emails, kind: hiring.length ? 'hiring' : said.length ? 'post' : general.length ? 'general' : null,
    found: found.how, checked: [...(post ? [post.url] : []), ...pages.map((p) => p.url)].slice(0, 8),
    ...(emails.length ? {} : { reason: 'no hiring email on the website' }),
  };
}

export default async function handler(req, res) {
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  // Only for Job Center's own page, not as an open email finder for other sites.
  const site = req.headers?.['sec-fetch-site'];
  if (site && site !== 'same-origin') { res.setHeader('Cache-Control', 'no-store'); return res.status(403).json({ error: 'only for Job Center' }); }
  const company = String(q.company || '');
  if (!company.trim()) return res.status(400).json({ error: 'company is required' });
  try {
    const out = await lookup(company, String(q.url || ''), String(q.location || ''));
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json(out);
  } catch (err) {
    res.setHeader('Cache-Control', 'public, s-maxage=900');
    return res.status(200).json({ company, domain: null, emails: [], kind: null, reason: err.message || 'lookup failed' });
  }
}
