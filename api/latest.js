// GET /api/latest — jobs posted in the last few hours, for Live Jobs' live updates.
//
// Reads only the feeds that list each board's newest jobs (one request per board, about a second
// in all). Vercel's CDN keeps the reply for a minute, so however many people have Job Center open,
// each board is asked about once a minute. The page checks this every 30 seconds and slides new
// jobs into the list without a reload; the full list (/api/jobs) still refreshes every 15 minutes.
// Boards themselves publish new jobs a few times a minute at most, and asking them every second
// would only get this site blocked, so a minute is as fast as it usefully gets.
import { LATEST, rank } from './jobs.js';

export const config = { maxDuration: 20 };

const WINDOW_MS = 3 * 3600e3;

export default async function handler(req, res) {
  const started = Date.now();
  const names = Object.keys(LATEST);
  const results = await Promise.allSettled(names.map((n) => LATEST[n]()));
  const sources = names.map((name, i) => {
    const r = results[i];
    return r.status === 'fulfilled' ? { name, ok: true, count: r.value.length } : { name, ok: false, error: String(r.reason?.message || r.reason).slice(0, 80) };
  });
  // Posted in the window (a few minutes into the "future" allowed for clocks that are off).
  const all = results.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value)
    .filter((j) => j.posted && started - j.posted <= WINDOW_MS && j.posted - started <= 10 * 60e3);
  const jobs = rank(all);
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=60');
  res.status(sources.some((s) => s.ok) ? 200 : 502).json({
    updated: Date.now(), ms: Date.now() - started, windowHours: WINDOW_MS / 3600e3,
    newest: jobs.reduce((m, j) => Math.max(m, j.posted), 0), sources, jobs,
  });
}
