// Shared company-email cache for Job Center: job-center/data/company-emails.json.
// Most job posts give no email. This runs on a schedule (.github/workflows/find-emails.yml),
// takes every company on the live job list whose post has no email, and looks up the hiring
// address the company publishes on its own website — with the same finder the page uses
// (api/contacts.js: never guessed, only what the company published). The answers are committed
// to the repo, so every visitor's Quick apply has them the moment the page loads, instead of
// each browser looking the same companies up again.
//   node scripts/find-emails.mjs            (env: JOBS_URL, BUDGET_MS, CONCURRENCY, MAX_LOOKUPS)
// An entry with an email is kept for 30 days, one without for 3, then looked up again; a company
// that has not been on the job list for 45 days is dropped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookup } from '../api/contacts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'job-center', 'data', 'company-emails.json');
const JOBS_URL = process.env.JOBS_URL || 'https://sajidthebhatti.vercel.app/api/jobs';
const BUDGET_MS = +process.env.BUDGET_MS || 18 * 60e3;
const CONCURRENCY = +process.env.CONCURRENCY || 4;
const MAX_LOOKUPS = +process.env.MAX_LOOKUPS || 600;
const LOOKUP_MS = 40e3;
const DAY = 864e5, KEEP_HIT = 30 * DAY, KEEP_MISS = 3 * DAY, KEEP_GONE = 45 * DAY;

// Same normalisation as the page's companyKey(): "Acme Inc." and "ACME, Inc" are one company.
const SUFFIX = /\b(?:inc|llc|ltd|limited|pvt|private|gmbh|co|corp|corporation|company|plc|sa|ag|bv|pty|srl|sarl|llp|lp|oy|ab|as|kg|smc|spa|s\.a|s\.l)\b\.?/g;
export const companyKey = (c) => String(c || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(SUFFIX, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const NOT_A_CO = /^(?:company not listed|confidential|anonymous|undisclosed|n\/?a|private|hiring company|stealth|unknown)/i;
const EMAIL_OK = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/i;
const NOT_CONTACT = /^(?:no-?reply|donotreply|do-not-reply|privacy|gdpr|dpo|abuse|security|legal|unsubscribe|press|media|example|test|user|name|email)@/i;
const usable = (e) => EMAIL_OK.test(e) && !NOT_CONTACT.test(e);

export function load() {
  try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return { updated: 0, companies: {} }; }
}

// Companies worth looking up now, newest job first; one job per company (the newest).
export function candidates(jobs, cache, now = Date.now()) {
  const byKey = new Map();
  for (const j of [...jobs].sort((a, b) => (b.posted || 0) - (a.posted || 0))) {
    if (!j.company || NOT_A_CO.test(j.company)) continue;
    if ((j.contacts || []).some(usable)) continue;             // the post already says where to apply
    const k = companyKey(j.company);
    if (!k || byKey.has(k)) continue;
    const c = cache.companies[k];
    if (c && now - (c.at || 0) < (c.emails?.length ? KEEP_HIT : KEEP_MISS)) continue;
    byKey.set(k, j);
  }
  return [...byKey.entries()];
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('lookup timed out')), ms))]);

export async function run({ jobs, cache, now = Date.now(), budgetMs = BUDGET_MS, concurrency = CONCURRENCY, max = MAX_LOOKUPS, find = lookup, log = console.log } = {}) {
  const started = Date.now();
  const seenKeys = new Set();
  for (const j of jobs) { const k = companyKey(j.company); if (k) seenKeys.add(k); }
  // Remember when each company was last on the list; drop ones gone for 45 days.
  for (const k of seenKeys) if (cache.companies[k]) cache.companies[k].seen = now;
  for (const [k, c] of Object.entries(cache.companies)) if (!seenKeys.has(k) && now - (c.seen || c.at || 0) > KEEP_GONE) delete cache.companies[k];

  const all = candidates(jobs, cache, now), todo = all.slice(0, max);
  let done = 0, hits = 0, next = 0;
  const worker = async () => {
    while (next < todo.length && Date.now() - started < budgetMs) {
      const [k, j] = todo[next++];
      let r;
      try { r = await withTimeout(find(j.company, j.url || '', j.location || ''), LOOKUP_MS); }
      catch (e) { r = { emails: [], domain: null, kind: null, reason: (e && e.message) || 'lookup failed' }; }
      const emails = (r.emails || []).map((e) => String(e).toLowerCase()).filter(usable).slice(0, 3);
      cache.companies[k] = { name: String(j.company).slice(0, 120), emails, domain: r.domain || null, kind: emails.length ? r.kind || null : null, at: now, seen: now, ...(emails.length ? {} : { reason: String(r.reason || '').slice(0, 80) }) };
      done++;
      if (emails.length) { hits++; log(`  ✓ ${j.company} → ${emails.join(', ')} (${r.kind})`); }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  cache.updated = now;
  const withMail = Object.values(cache.companies).filter((c) => c.emails?.length).length;
  return { looked: done, hits, left: all.length - done, companies: Object.keys(cache.companies).length, withMail, ms: Date.now() - started };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await fetch(JOBS_URL, { headers: { accept: 'application/json', 'user-agent': 'SajidJobCenter-finder/1.0' }, signal: AbortSignal.timeout(90e3) });
  if (!res.ok) { console.error(`jobs feed ${res.status}`); process.exit(1); }
  const { jobs = [] } = await res.json();
  const cache = load();
  console.log(`${jobs.length} jobs on the list, ${Object.keys(cache.companies).length} companies in the cache`);
  const s = await run({ jobs, cache });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(cache));
  console.log(`looked up ${s.looked} companies (${s.hits} with an email) in ${Math.round(s.ms / 1000)}s, ${s.left} left for next time; cache: ${s.companies} companies, ${s.withMail} with an email`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `summary=${s.companies} companies, ${s.withMail} with an email (+${s.hits} new)\n`);
}
