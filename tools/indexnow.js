#!/usr/bin/env node
/*
 * indexnow.js — tells IndexNow which danceifyapp.com URLs were added, changed or removed.
 * One POST to api.indexnow.org; IndexNow shares it with every participating engine
 * (Bing, Naver, Seznam, Yandex, Yep and others), so do not also post to bing.com/indexnow.
 *
 * Run from the repo root after the push is live on GitHub Pages:
 *
 *   node tools/indexnow.js --dry-run --since=2026-11-29   print the request, send nothing
 *   node tools/indexnow.js --since=2026-11-29             sitemap.xml URLs whose <lastmod> is on or after the date
 *   node tools/indexnow.js /ja/ /ko/ faq.html             only these (full URLs, site paths or repo file paths)
 *   node tools/indexnow.js --all                          every sitemap.xml URL (only after a site-wide change)
 *
 * URL arguments and --since/--all can be combined; the list is de-duplicated. Pass a deleted
 * page's URL too, so the engines learn that it is gone.
 *
 * IndexNow's rules (https://www.indexnow.org/documentation and /faq): send only URLs that were
 * added, updated or deleted, not the whole site each time; do not resend an unchanged URL the
 * same day; at most 10,000 URLs per request; every URL must be on the key's host.
 *
 * Before it sends, it checks that the repo's key file holds the key, that the live key file does
 * too, and that the live sitemap.xml is the same as the local one (so the deploy is really live;
 * --force skips that last check). The two GETs and the POST are 1.1 s apart.
 * --dry-run makes no network request at all.
 *
 * Exit codes: 0 = sent (HTTP 200 or 202) or dry run; 1 = refused or failed; 2 = bad usage.
 * No dependencies. Node 18+.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const HOST = 'danceifyapp.com';
const SITE = `https://${HOST}`;
const KEY = '0e14afd6a7651e383def92c9e524bc28';
const KEY_FILE = `${KEY}.txt`;
const KEY_LOCATION = `${SITE}/${KEY_FILE}`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const USER_AGENT = 'Mozilla/5.0 (site-check)';
const MAX_URLS = 10000;
const TIMEOUT_MS = 30000;
const GAP_MS = 1100; // never more than one request a second

const MEANING = {
  200: 'OK: the URLs were submitted.',
  202: 'Accepted: the URLs were received; IndexNow is still validating the key.',
  400: 'Bad request: the request body is not valid.',
  403: 'Forbidden: the key is not valid (the key file was not found, or it does not hold the key).',
  422: 'Unprocessable: a URL is not on the host, or the key does not match the protocol.',
  429: 'Too many requests: wait, and send only URLs that changed.',
};

function usage(message) {
  if (message) console.error(`indexnow: ${message}\n`);
  console.error(
    [
      'usage: node tools/indexnow.js [--dry-run] [--force] [--since=YYYY-MM-DD | --all] [URL or path ...]',
      '',
      '  --since=YYYY-MM-DD  sitemap.xml URLs whose <lastmod> is on or after that date',
      '  --all               every URL in sitemap.xml (only after a site-wide change)',
      '  URL or path         https://danceifyapp.com/ja/, /ja/, ja/index.html, faq.html ...',
      '  --dry-run           print the request body and send nothing',
      '  --force             send even if the live sitemap.xml differs from the local one',
    ].join('\n')
  );
  process.exit(2);
}

function fail(message) {
  console.error(`indexnow: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { dryRun: false, force: false, all: false, since: null, items: [] };
  for (const a of argv) {
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--all') opts.all = true;
    else if (a.startsWith('--since=')) {
      opts.since = a.slice('--since='.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.since)) usage(`--since needs a date like 2026-11-29, not "${opts.since}"`);
    } else if (a === '--help' || a === '-h') usage();
    else if (a.startsWith('-')) usage(`unknown option ${a}`);
    else opts.items.push(a);
  }
  if (!opts.all && !opts.since && opts.items.length === 0) {
    usage('choose what to send: URLs or paths, --since=YYYY-MM-DD, or --all');
  }
  return opts;
}

function readSitemap() {
  const file = path.join(ROOT, 'sitemap.xml');
  if (!fs.existsSync(file)) fail('sitemap.xml not found next to tools/; run this from the danceify-site repo');
  const xml = fs.readFileSync(file, 'utf8');
  const entries = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = (m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/) || [])[1];
    const lastmod = (m[1].match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/) || [])[1] || '';
    if (loc) entries.push({ loc, lastmod });
  }
  if (!entries.length) fail('sitemap.xml has no <loc> entries');
  return { xml, entries };
}

// "/ja", "ja/index.html", "/faq.html" -> the path the sitemap uses ("/ja/", "/ja/", "/faq.html").
function normalizePath(p) {
  if (!p.startsWith('/')) p = '/' + p;
  if (p === '/index.html') return '/';
  if (p.endsWith('/index.html')) return p.slice(0, -'index.html'.length);
  if (!p.endsWith('/') && !path.posix.extname(p)) {
    const abs = path.join(ROOT, p);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) return p + '/';
  }
  return p;
}

// A full URL, a site path (/ja/) or a repo file path (ja/index.html) -> the page's URL.
function toUrl(arg) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(arg)) {
    let u;
    try {
      u = new URL(arg);
    } catch (e) {
      fail(`not a valid URL: ${arg}`);
    }
    if (u.protocol !== 'https:' || u.hostname !== HOST || u.port) {
      fail(`not a ${SITE} URL: ${arg} (IndexNow refuses URLs on any other host, www included)`);
    }
    return SITE + normalizePath(u.pathname) + u.search;
  }
  let p = arg;
  if (path.isAbsolute(p) && p.startsWith(ROOT + path.sep)) p = path.relative(ROOT, p);
  p = p.replace(/^\.\//, '').split(path.sep).join('/');
  return SITE + normalizePath(p);
}

function request(method, url, body) {
  return new Promise((resolve, reject) => {
    const headers = { 'User-Agent': USER_AGENT };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = https.request(url, { method, headers, timeout: TIMEOUT_MS }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('timeout', () => req.destroy(new Error(`no answer from ${url} in ${TIMEOUT_MS / 1000} s`)));
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  try {
    return await request('GET', url);
  } catch (e) {
    fail(`could not read ${url}: ${e.message}. Nothing sent.`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { xml: localSitemap, entries } = readSitemap();
  const inSitemap = new Set(entries.map((e) => e.loc));

  const urls = [];
  const add = (u) => {
    if (!urls.includes(u)) urls.push(u);
  };
  if (opts.all) entries.forEach((e) => add(e.loc));
  else if (opts.since) entries.filter((e) => e.lastmod && e.lastmod >= opts.since).forEach((e) => add(e.loc));
  for (const item of opts.items) {
    const u = toUrl(item);
    if (u === `${SITE}/404.html`) {
      console.error(`indexnow: skipped ${u} (the error page is not a page to index)`);
      continue;
    }
    if (!inSitemap.has(u)) console.error(`indexnow: note: ${u} is not in sitemap.xml (fine for a deleted page; check the spelling otherwise)`);
    add(u);
  }

  if (!urls.length) fail(opts.since ? `no sitemap.xml URL has a <lastmod> on or after ${opts.since}; nothing to send` : 'no URLs to send');
  if (urls.length > MAX_URLS) fail(`${urls.length} URLs; IndexNow takes at most ${MAX_URLS} in one request`);
  if (opts.all) console.error('indexnow: note: --all sends every sitemap URL; IndexNow asks for changed URLs only, so use it only after a site-wide change.');

  const keyPath = path.join(ROOT, KEY_FILE);
  if (!fs.existsSync(keyPath)) fail(`${KEY_FILE} is missing from the repo root`);
  if (fs.readFileSync(keyPath, 'utf8').trim() !== KEY) fail(`${KEY_FILE} does not hold the key ${KEY}`);

  const payload = { host: HOST, key: KEY, keyLocation: KEY_LOCATION, urlList: urls };
  const body = JSON.stringify(payload);

  if (opts.dryRun) {
    console.log(`DRY RUN: nothing sent. This is the POST that would go to ${ENDPOINT} (${urls.length} URL${urls.length === 1 ? '' : 's'}):`);
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  const live = await get(KEY_LOCATION);
  if (live.status !== 200 || live.body.trim() !== KEY) {
    fail(`the live key file ${KEY_LOCATION} answered HTTP ${live.status}${live.status === 200 ? ' without the key' : ''}. Nothing sent.`);
  }
  if (!opts.force) {
    await pause(GAP_MS);
    const sm = await get(`${SITE}/sitemap.xml`);
    if (sm.status !== 200 || sm.body !== localSitemap) {
      fail(
        `the live sitemap.xml (HTTP ${sm.status}) is not the same as the local one, so this deploy may not be live yet. ` +
          'Wait a few minutes after the push (GitHub Pages and its cache can take about 10) and run again, or pass --force. Nothing sent.'
      );
    }
  }
  await pause(GAP_MS);

  console.log(`Sending ${urls.length} URL${urls.length === 1 ? '' : 's'} to ${ENDPOINT} ...`);
  let res;
  try {
    res = await request('POST', ENDPOINT, body);
  } catch (e) {
    fail(`the POST failed: ${e.message}`);
  }
  console.log(`HTTP ${res.status}: ${MEANING[res.status] || 'unexpected answer.'}`);
  if (res.body.trim()) console.log(res.body.trim().slice(0, 500));
  if (res.status !== 200 && res.status !== 202) process.exit(1);
}

main().catch((e) => fail(e.stack || String(e)));
