#!/usr/bin/env node
/*
 * rating.mjs: reads the app's App Store rating from Apple's iTunes Lookup API and writes tools/rating.json,
 * the one source of the pages' rating line ("5.0 ★ App Store (US) · 12 ratings · as of Nov 27, 2026").
 *
 *   node tools/rating.mjs                 fetch, then write tools/rating.json
 *   node tools/rating.mjs --print         fetch and print, write nothing
 *   node tools/rating.mjs --country us    the store to read (default us)
 *   node tools/rating.mjs --id <app id>   default: the app-id in index.html's <meta name="apple-itunes-app">
 *
 * Kept: the rating, the number of ratings, the minimum iOS version the listing states, and the date (US Central)
 * it was read. Nothing else from the answer is kept, and no store URL: /check-app counts App Store links in every
 * file of the site. The rating is shown as text only, never as AggregateRating. No dependencies; Node 18+.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tools', 'rating.json');

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (msg) => {
  console.error(`rating: ${msg}; tools/rating.json is unchanged`);
  process.exit(1);
};

const printOnly = args.includes('--print');
const country = (opt('--country') || 'us').toLowerCase();
let id = opt('--id');
if (!id) {
  const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  id = (home.match(/<meta name="apple-itunes-app" content="app-id=(\d+)/) || [])[1];
}
if (!/^\d+$/.test(id || '')) fail('no app id (pass --id, or keep <meta name="apple-itunes-app" content="app-id=..."> in index.html)');
if (!/^[a-z]{2}$/.test(country)) fail(`"${country}" is not a two-letter store code`);

let data;
try {
  const res = await fetch(`https://itunes.apple.com/lookup?id=${id}&country=${country}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) fail(`the lookup answered HTTP ${res.status}`);
  data = await res.json();
} catch (e) {
  fail(`the lookup failed (${e.message})`);
}
const app = (data.results || []).find((r) => String(r.trackId) === id);
if (!app) fail(`the ${country.toUpperCase()} store has no app ${id}`);
const average = app.averageUserRating;
const count = app.userRatingCount;
if (typeof average !== 'number' || typeof count !== 'number') fail('the answer holds no rating figures');

const now = new Date();
const asOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const rating = {
  source: 'iTunes Lookup API',
  appId: id,
  country,
  rating: average.toFixed(1),
  averageUserRating: average,
  userRatingCount: count,
  minimumOsVersion: typeof app.minimumOsVersion === 'string' ? app.minimumOsVersion : null,
  asOf,
  readAt: now.toISOString(),
};

const longDate = new Date(`${asOf}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const line = `${rating.rating} ★ App Store (${country.toUpperCase()}) · ${count} rating${count === 1 ? '' : 's'} · as of ${longDate}`;

if (printOnly) {
  console.log(JSON.stringify(rating, null, 2));
  console.log(line);
} else {
  const before = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  fs.writeFileSync(OUT, JSON.stringify(rating, null, 2) + '\n');
  const was = before ? JSON.parse(before) : null;
  const moved = was && (was.rating !== rating.rating || was.userRatingCount !== rating.userRatingCount);
  console.log(`rating: wrote tools/rating.json: ${line}${moved ? ` (was ${was.rating}, ${was.userRatingCount} ratings)` : ''}`);
}
