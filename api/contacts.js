// GET /api/contacts?company=Acme%20Inc — the hiring email a company publishes on its own website.
//
// Most job posts send you to a form instead of giving an email. This looks the company up the
// way a person would:
//   1. company name → website, through Clearbit's free company lookup; only a result whose name
//      (or domain) is the same as the company's counts, so a similar-sounding company is never used;
//   2. reads the homepage and the careers / jobs / contact / about pages it links to, only where
//      the site's robots.txt allows it;
//   3. keeps addresses at the company's own domain that are hiring inboxes (careers@, hr@, jobs@…)
//      or, when there are none, the general inbox (info@, contact@, hello@…).
// Addresses are never guessed: an address nobody published bounces and looks like spam.
// Vercel's CDN keeps each answer for a day, so a company is looked up at most once a day.
export const config = { maxDuration: 20 };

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
const TLDS = ['com', 'pk', 'com.pk', 'io', 'ai', 'co', 'net'];
function namesCompany(html, company) {
  const h = String(html || '');
  const bits = [h.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i)?.[1], h.match(/property=["']og:site_name["'][^>]*content=["']([^"']{0,200})/i)?.[1],
    h.match(/<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, ' ')].filter(Boolean).join(' ');
  const hay = squash(bits), w = words(company);
  const core = w.filter((x) => !GENERIC.has(x)).join('');
  return !!hay && (hay.includes(w.join('')) || (core.length >= 4 && hay.includes(core)));
}
async function guessDomain(company) {
  const w = words(company);
  const core = w.filter((x) => !GENERIC.has(x)).join('');
  const bases = [...new Set([w.join(''), core])].filter((b) => b.length >= 4 && b.length <= 40);
  if (!bases.length) return null;
  const { lookup: dnsLookup } = await import('node:dns/promises');
  const cands = bases.flatMap((b) => TLDS.map((t) => `${b}.${t}`));
  const live = (await Promise.all(cands.map((d) => Promise.race([dnsLookup(d).then(() => d), new Promise((r) => setTimeout(() => r(null), 2500))]).catch(() => null))))
    .filter(Boolean).slice(0, 4);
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
  const text = String(html || '')
    .replace(/data-cfemail="([0-9a-f]+)"/gi, (_, hex) => ` ${cfDecode(hex)} `)
    .replace(/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/gi, (_, hex) => ` ${cfDecode(hex)} `)
    .replace(/&#0*64;|&commat;|%40/gi, '@')
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
  return [...new Set((text.match(EMAIL_RE) || []).map((e) => e.toLowerCase().replace(/\.+$/, '')))];
}
function cfDecode(hex) {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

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

export async function lookup(company) {
  const name = String(company || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name || NOT_A_COMPANY.test(name)) return { company: name, domain: null, emails: [], kind: null, reason: 'no company name' };
  const found = await findDomain(name).catch(() => ({ domain: null }));
  if (found.ambiguous) return { company: name, domain: null, emails: [], kind: null, reason: `several companies are called this (${found.ambiguous.join(', ')})` };
  const site = found.domain ? await readSite(found.domain) : await guessDomain(name);
  if (!site) return { company: name, domain: null, emails: [], kind: null, reason: 'website not found' };
  const { domain, origin, allowed, home } = site;
  if (home && PARKED.test(home.html)) return { company: name, domain, emails: [], kind: null, reason: 'that website is a parked domain' };

  const pages = home ? [home] : [];
  let next = home ? pageLinks(home.html, home.url, domain) : [];
  if (next.length < 2) next.push(`${origin}/careers`, `${origin}/contact`);
  next = [...new Set(next)].filter(allowed).slice(0, 4);
  pages.push(...(await Promise.all(next.map((u) => getPage(u).catch(() => null)))).filter(Boolean));
  if (!pages.length) return { company: name, domain, emails: [], kind: null, reason: site.homeOk ? 'website did not answer' : 'site asks robots not to read it' };

  // The company's own addresses; a free-mail address (Gmail …) only when it is clearly a hiring inbox.
  const FREE = /@(?:gmail|googlemail|yahoo|outlook|hotmail|live|icloud|proton(?:mail)?)\.[a-z.]+$/;
  const own = (e) => { const h = e.split('@')[1]; return h === domain || h.endsWith('.' + domain) || (FREE.test(e) && HIRING.test(e.split('@')[0])); };
  const all = [...new Set(pages.flatMap((p) => pageEmails(p.html)))].filter(own);
  const hiring = all.filter((e) => HIRING.test(e.split('@')[0]));
  const general = all.filter((e) => GENERAL.test(e.split('@')[0]));
  const emails = (hiring.length ? hiring : general).slice(0, 3);
  return {
    company: name, domain, emails, kind: hiring.length ? 'hiring' : general.length ? 'general' : null,
    checked: pages.map((p) => p.url).slice(0, 5),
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
    const out = await lookup(company);
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json(out);
  } catch (err) {
    res.setHeader('Cache-Control', 'public, s-maxage=900');
    return res.status(200).json({ company, domain: null, emails: [], kind: null, reason: err.message || 'lookup failed' });
  }
}
