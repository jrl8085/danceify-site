#!/usr/bin/env node
/*
 * build-site-meta.js — derives the site's cross-page metadata from the HTML on disk.
 *
 * Run from the repo root:
 *
 *   node tools/build-site-meta.js            build everything (see steps below)
 *   node tools/build-site-meta.js --check    validate, print a summary, exit 1 on a problem
 *
 * Optional flags:
 *   --exclude=blog,de,fr   leave the pages under these top-level dirs untouched and, with
 *                          --check, do not report their problems (they are still READ for
 *                          the sitemap, llms.txt, feed.xml and the hreflang groups of other
 *                          pages). Use it while someone else is editing those directories;
 *                          the final run should go without it.
 *   --schema | --hreflang | --icons | --rating | --sitemap | --llms | --feed
 *                          run only the named step(s) instead of all of them.
 *   --check --strict       hold every page to the new templates' rules (below), not only the
 *                          pages already built on them: the run before launch.
 *   --check --base=<ref>   also compare each page's JSON-LD @types with the same file at a git
 *                          ref (origin/main): a type the ref has and the page lacks is a
 *                          problem (HowTo aside); added types and every difference in the
 *                          #org and #app nodes are listed.
 *
 * The pages are every .html file outside tools/, videos/, assets/ (the design kit), media/,
 * shots/, node_modules/ and any folder whose name starts with "." (.git, .taste-skill, .work).
 * A page "on the new system" links /assets/site.css; the 93 pages move to it one template at
 * a time.
 *
 * Steps (all idempotent: running twice changes nothing the second time):
 *   hreflang  For every page group (an English page and its translations at the same path
 *             under de/ fr/ it/ es/ pt-br/ ko/ ja/) with 2+ members, writes the full set of
 *             <link rel="alternate" hreflang> tags (+ x-default = the English page, + the
 *             og:locale:alternate tags) between <!-- hreflang:start --> / <!-- hreflang:end -->
 *             right after the canonical link, and fills the footer language row between
 *             <!-- footer-langs:start --> (or "footer-langs:start home", the home page's group,
 *             on a page with no translation) and <!-- footer-langs:end -->. A page not yet on
 *             the new system also gets a <nav class="lang-switch"> between
 *             <!-- lang-switch:start --> / <!-- lang-switch:end --> right after </header>; on
 *             the new system the footer row is the only language list. Older hreflang links
 *             and hand-written lang-switch navs are removed. Pages with no translation get no
 *             hreflang block.
 *   icons     The favicon set's block between <!-- icons:start --> / <!-- icons:end --> on every
 *             page (404.html too): right after the hreflang block, else the canonical link, else
 *             the robots meta, else the <title>.
 *   rating    The App Store rating line in every element marked data-rating (the hero's and the
 *             shared close's <p class="t-label" data-rating>), written from tools/rating.json
 *             (tools/rating.mjs) in the page's language: "5.0 ★ App Store (US) · 12 ratings · as of
 *             Nov 27, 2026", with &nbsp; inside each phrase and before each '·', so it breaks only
 *             after a '·'. Text only, never AggregateRating.
 *   schema    Rewrites the Organization (#org) and MobileApplication (#app) nodes of each
 *             page's JSON-LD @graph from the single definition below (marked with
 *             <!-- schema:org --> above the script), sets inLanguage/dateModified and, from the
 *             picture marked <img data-primary>, primaryImageOfPage on the page's WebPage node,
 *             and on dance-style pages adds the @graph, BreadcrumbList, og:image and a
 *             VideoObject: from the hero film marked <video data-vo data-vo-duration
 *             data-vo-upload> (its last <source> and its poster), else from the page's
 *             ../videos/<id>.mp4. Pages that have og:title but no og:image get the site's card
 *             (media/og/default.jpg once it exists, else og-image.png).
 *             index.html and blog/index.html get the RSS <link>.
 *   sitemap   sitemap.xml: every HTML page except 404.html, with xhtml:link hreflang entries
 *             and <lastmod> from the page's "Updated <Month D, YYYY>" line, its
 *             "Facts current as of" line, its JSON-LD dateModified, else its git date (read
 *             where a branch left origin/main). No <priority>.
 *   llms      llms.txt: regenerates the "Pages in other languages" and "Guides" sections
 *             (between [//]: # (generated:start ...) / (generated:end) lines) and writes
 *             llms-full.txt with the plain text of the English pages (an element marked
 *             data-llms="skip", the page's chrome, is left out).
 *   feed      feed.xml: RSS 2.0 of blog/*.html, newest first.
 *
 * --check, on every page: JSON-LD parses, one block per @type, canonical, lang, title, the icon
 * block, the Smart App Banner meta, every href/src/poster/srcset/imagesrcset, inline url() and
 * site URL is a file GitHub Pages will serve: it resolves letter for letter (Pages is
 * case-sensitive), git tracks it (git ls-files: a git-ignored or never-added file is on this disk
 * only), and no segment of its path starts with "." or is shots or node_modules (.work/,
 * .taste-skill/, .git/: never part of the site); every App Store link of the dog, cat and baby
 * page groups carries the group's ppid first, no unknown ppid, a sound <video data-vo> and
 * <img data-primary>, no VideoObject URL with a #fragment, every data-rating line as tools/rating.json says it; a
 * site URL is the site's in any spelling a browser takes for it (//danceifyapp.com/x as https, http://, the host in
 * any letter case, www.), and the App Store's host likewise; the same file rules for the generated
 * files' URLs, site.css's url()s, the web manifest's icons, logo.png and the icon files, and the
 * sitemap's coverage. On a page on the new system (every page with --strict) also: robots
 * max-image-preview:large (noindex on 404.html), no HowTo, every FAQPage question visible in
 * <main>, a data-event naming "appstore" on every App Store link, og:image width, height and alt,
 * nothing between </header> and <main>, no lang-switch, a footer language row, no rating line written by hand and
 * one in the close (footer.closing); the media rules (no
 * watermarked dancer clip of the 9, no catalog adult or dog preview, no v1 retouch file: dogfix,
 * fixed_, superseded); and every film whose poster is a later frame than its first (the honest
 * pairs; tools/media/manifest.json's posterFrame) carries data-start inside that frame, so
 * site.js starts it on the poster's frame.
 *
 * No dependencies. Node 18+. Required as a module it runs nothing and lends its generators.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://danceifyapp.com';
const APP_STORE_URL = 'https://apps.apple.com/app/id6760788471';
// The default share card (og:image of a page that names none, and the app node's image): the 1200x630 JPEG that
// tools/media renders (plan 4.5), else the older og-image.png. OG_CARD_ALT says what the card shows (the wordmark,
// "iPhone app" and the four subjects, each dancing whole); og-image.png stays in the repo in case anything links to it.
const OG_CARD = 'media/og/default.jpg';
const OG_CARD_ALT = 'Danceify, iPhone app: a dog and a cat in Santa hats dancing on their hind legs in the snow, a toddler and a woman dancing';
const OG_CARD_READY = fs.existsSync(path.join(ROOT, OG_CARD));
const OG_IMAGE = OG_CARD_READY ? `${SITE}/${OG_CARD}` : `${SITE}/og-image.png`;
const OG_IMAGE_ALT = OG_CARD_READY ? OG_CARD_ALT : 'Danceify: a person, a baby, a dog and a cat dancing';

const LOCALE_DIRS = ['de', 'fr', 'it', 'es', 'pt-br', 'ko', 'ja'];
const LOCALES = {
  en: { hreflang: 'en', name: 'English', og: 'en_US', label: 'Language' },
  de: { hreflang: 'de', name: 'Deutsch', og: 'de_DE', label: 'Sprache' },
  es: { hreflang: 'es', name: 'Español', og: 'es_ES', label: 'Idioma' },
  fr: { hreflang: 'fr', name: 'Français', og: 'fr_FR', label: 'Langue' },
  it: { hreflang: 'it', name: 'Italiano', og: 'it_IT', label: 'Lingua' },
  ja: { hreflang: 'ja', name: '日本語', og: 'ja_JP', label: '言語' },
  ko: { hreflang: 'ko', name: '한국어', og: 'ko_KR', label: '언어' },
  'pt-br': { hreflang: 'pt-BR', name: 'Português (Brasil)', og: 'pt_BR', label: 'Idioma' },
};
// Order of the language switcher and of the hreflang links.
const LOCALE_ORDER = ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt-br'];

// ---------------------------------------------------------------------------
// The one definition of the Organization and the app. Price changes go here.
// ---------------------------------------------------------------------------
const ORG = {
  '@type': 'Organization',
  '@id': `${SITE}/#org`,
  name: 'Danceify',
  url: `${SITE}/`,
  logo: {
    '@type': 'ImageObject',
    url: `${SITE}/logo.png`,
    width: 1024,
    height: 1024,
  },
  sameAs: [APP_STORE_URL],
};

const WEBSITE = {
  '@type': 'WebSite',
  '@id': `${SITE}/#website`,
  name: 'Danceify',
  url: `${SITE}/`,
  publisher: { '@id': `${SITE}/#org` },
};

function appNode(dateModified) {
  return {
    '@type': 'MobileApplication',
    '@id': `${SITE}/#app`,
    // The US (en-US) App Store name since 5.47 (Nov 24, 2026); every English-language store shows it.
    name: 'Danceify: AI Dog & Cat Dance',
    alternateName: [
      'Danceify',
      'Danceify - AI Dance Videos', // the US name until Nov 24, 2026
      'Danceify - KI-Tanzvideos',
      'Danceify - Vidéos Danse IA',
      'Danceify - Video Danza con IA',
      'Danceify - AIダンス動画',
      'Danceify - Videos de Baile IA',
      'Danceify - Vídeos de Dança IA',
      'Danceify - AI 댄스 영상 메이커',
    ],
    operatingSystem: 'iOS',
    applicationCategory: 'EntertainmentApplication',
    url: `${SITE}/`,
    downloadUrl: APP_STORE_URL,
    installUrl: APP_STORE_URL,
    sameAs: [APP_STORE_URL],
    image: OG_IMAGE,
    publisher: { '@id': `${SITE}/#org` },
    description:
      'An iPhone app (it also runs on iPad) that makes your dog, cat, baby or you dance: one photo becomes a 10-second dance video in 17 dance styles, plus Premium themed templates and, for the 2026 holidays, a Jingle Bells dance with a Santa hat added. Free to download; no account, sign-up or email.',
    inLanguage: ['en', 'ja', 'es', 'pt-BR', 'ko', 'de', 'fr', 'it'],
    offers: [
      {
        '@type': 'Offer',
        name: 'Download',
        price: '0',
        priceCurrency: 'USD',
      },
      {
        '@type': 'Offer',
        name: 'Coin packs (one-time)',
        price: '3.99',
        priceCurrency: 'USD',
        description: 'One-time coin packs start at $3.99 (US).',
      },
      {
        '@type': 'Offer',
        name: 'Creation Weekly',
        price: '11.99',
        priceCurrency: 'USD',
        description:
          '$11.99 a week in the US with 4,000 coins a week. No free trial; eligible new subscribers may get the first week for $2.99 (US) with 1,200 coins, then $11.99 a week.',
      },
    ],
    dateModified,
  };
}

// ---------------------------------------------------------------------------
// Files and paths
// ---------------------------------------------------------------------------
// Folders that hold no pages: the site's tools and media, the design kit (assets/, whose skill folder holds demo
// pages that must never become pages of this site) and the checkers' screenshots. Any folder whose name starts
// with "." is skipped too (.git, and the working folders .taste-skill and .work, which hold drafts and copies).
const SKIP_DIRS = new Set(['node_modules', 'tools', 'videos', 'assets', 'media', 'shots']);
const skipDir = (name) => name.startsWith('.') || SKIP_DIRS.has(name);

function listHtml() {
  const out = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        if (!skipDir(ent.name)) walk(path.join(dir, ent.name));
      } else if (ent.name.endsWith('.html')) {
        out.push(path.relative(ROOT, path.join(dir, ent.name)).split(path.sep).join('/'));
      }
    }
  })(ROOT);
  return out.sort();
}

function urlPathOf(rel) {
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}

function localeOf(rel) {
  const first = rel.split('/')[0];
  if (LOCALE_DIRS.includes(first)) return { locale: first, key: rel.slice(first.length + 1) };
  return { locale: 'en', key: rel };
}

function topDir(rel) {
  return rel.includes('/') ? rel.split('/')[0] : '';
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// A page built on the Headliner system (the one stylesheet /assets/site.css). The rebuild moves the 93 pages to it
// one template at a time; until a page is on it, the older rules (the switcher after </header>) still apply to it,
// and --check holds it to the new rules only with --strict.
function isSystemPage(html) {
  return /<link rel="stylesheet" href="\/assets\/site\.css(?:\?[^"]*)?">/.test(html);
}

// GitHub Pages serves paths case-sensitively and the Mac's disk does not, so fs.existsSync("Media/X.jpg") is true
// here for media/x.jpg and the page would 404 live. A file exists only when every segment of its path is a
// directory entry, letter for letter.
const dirNames = new Map();
function existsExact(rel) {
  let parts;
  try {
    parts = decodeURI(String(rel)).replace(/^\/+/, '').split('/').filter(Boolean);
  } catch {
    return false;
  }
  let dir = ROOT;
  for (const part of parts) {
    if (!dirNames.has(dir)) {
      try {
        dirNames.set(dir, new Set(fs.readdirSync(dir)));
      } catch {
        dirNames.set(dir, new Set());
      }
    }
    if (!dirNames.get(dir).has(part)) return false;
    dir = path.join(dir, part);
  }
  return parts.length > 0;
}

// GitHub Pages publishes what git tracks, not what this disk holds: a file under a git-ignored folder (.work/,
// .taste-skill/, shots/, node_modules/) or one never added resolves here and 404s live. The index (git ls-files, what
// the next commit holds) is read once.
let trackedMemo = null;
function trackedFiles() {
  if (trackedMemo === null) {
    const r = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    trackedMemo = r.status === 0 ? new Set(r.stdout.split('\0').filter(Boolean)) : false;
  }
  return trackedMemo;
}

const ignoredMemo = new Map();
function gitIgnored(rel) {
  if (!ignoredMemo.has(rel)) ignoredMemo.set(rel, spawnSync('git', ['check-ignore', '-q', '--', rel], { cwd: ROOT }).status === 0);
  return ignoredMemo.get(rel);
}

// Why a local reference (a resolved site path, /media/x.jpg) would not be served live, or null when it would be. Never
// part of the site: a path with a segment that starts with "." (.work/, .taste-skill/, .git/, .nojekyll) or is shots or
// node_modules (the patterns .gitignore keeps out, at any depth). Then the file: there letter for letter, and tracked
// by git (a folder counts as its index.html, which GitHub Pages serves for it).
const NEVER_SERVED = new Set(['shots', 'node_modules']);
function refProblem(target) {
  let file;
  try {
    file = decodeURI(String(target)).replace(/^\/+/, '');
  } catch {
    return 'is not a valid URL path';
  }
  const parts = file.split('/');
  if (parts.some((s) => s.startsWith('.'))) return 'points into a dot-folder or at a dot-file (.work/, .taste-skill/, .git/ …), which is never part of the site';
  const skip = parts.find((s) => NEVER_SERVED.has(s));
  if (skip) return `points into ${skip}/, which is never part of the site`;
  if (!existsExact(target)) return `does not resolve to a file${fs.existsSync(path.join(ROOT, file)) ? ' (it exists in another letter case: GitHub Pages is case-sensitive)' : ''}`;
  const tracked = trackedFiles();
  if (tracked === false) return 'cannot be checked against git (git ls-files failed here), so it may not be published';
  if (tracked.has(file) || tracked.has(file.replace(/\/*$/, '/index.html'))) return null;
  return gitIgnored(file) ? 'is a git-ignored file: it is never committed, so it is never published' : 'is not committed (git does not track it): add it in the commit that adds the page';
}

// The media rules in force (DOGFIX.md and the plan's addendum, "The newest media"): whole-body dogs from /media only,
// the v2 retouches. A page on the new system (every page with --strict) names none of these anywhere in its file.
const BANNED_MEDIA = [
  { re: /videos\/(?:ballet|bellydance|countryline|flamenco|hiphop|hula|reggaeton|swing|tango)(?:-480)?\.mp4/g, why: 'one of the 9 watermarked dancer clips, used nowhere on the new site' },
  { re: /\/regular\/previews\/adult\//g, why: "the catalog's adult previews (the woman in blue, shown nowhere)" },
  { re: /\/regular\/previews\/dog\//g, why: "the catalog's dog previews, never retouched (every dog on the site comes from /media)" },
  // a name counts only as a file or a path (a word in a sentence is no picture)
  { re: /[^\s"'()<>,=]*(?:dogfix|fixed_|superseded)[^\s"'()<>,]*/gi, why: 'a v1 retouch file (dogfix, fixed_, superseded: its merge faded the whole picture)', pathOnly: true },
];
function bannedMedia(html) {
  const hits = [];
  for (const { re, why, pathOnly } of BANNED_MEDIA) {
    for (const m of html.matchAll(re)) if (!pathOnly || /[/.]/.test(m[0])) hits.push(`${m[0]}: ${why}`);
  }
  return [...new Set(hits)];
}

// The frame each clip's poster shows, from the media agent's record (tools/media/manifest.json: posterFrame, fps): a
// film whose poster is a later frame than its first starts there (site.js reads data-start), or the picture jumps to
// the clip's first frame when it starts (the honest pairs open on the photo's pose). Site path -> { frame, fps,
// duration }; empty when the record is missing.
let posterFrameMemo = null;
function posterFrames() {
  if (posterFrameMemo) return posterFrameMemo;
  posterFrameMemo = new Map();
  let m;
  try {
    m = JSON.parse(read('tools/media/manifest.json'));
  } catch {
    return posterFrameMemo;
  }
  const add = (clip, frame) => {
    if (clip && typeof clip.src === 'string' && Number.isInteger(frame) && frame >= 0 && clip.fps > 0) posterFrameMemo.set(clip.src, { frame, fps: clip.fps, duration: clip.duration });
  };
  for (const p of Object.values(m.pairs || {})) for (const k of ['dance540', 'dance360']) add(p[k], p.posterFrame);
  for (const d of Object.values(m.dancers || {})) for (const k of ['video720', 'video480']) add(d[k], d.posterFrame);
  for (const s of Object.values(m.styles || {})) {
    for (const k of ['dog540', 'dog360']) add(s[k], s.dogPosterFrame);
    for (const k of ['cat540', 'cat360']) add(s[k], s.catPosterFrame);
  }
  return posterFrameMemo;
}

function writeIfChanged(rel, content) {
  const abs = path.join(ROOT, rel);
  if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === content) return false;
  fs.writeFileSync(abs, content);
  return true;
}

// ---------------------------------------------------------------------------
// Page parsing
// ---------------------------------------------------------------------------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function isoFromLongDate(month, day, year) {
  const m = MONTHS.indexOf(month);
  if (m < 0) return null;
  return `${year}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// A page with no date line of its own (support.html, 404.html) is dated by its last commit. On a branch that is not
// yet part of origin/main (the rebuild), that is read where the branch left main: the rebuild's commits change every
// page's chrome (the icon block, the new templates), and none of them may move a page's lastmod or the app's
// dateModified. On main itself the merge base is HEAD, so the date is the file's last commit, as before.
let dateRefMemo = null;
function dateRef() {
  if (dateRefMemo === null) {
    const r = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd: ROOT, encoding: 'utf8' });
    dateRefMemo = (r.status === 0 && (r.stdout || '').trim()) || 'HEAD';
  }
  return dateRefMemo;
}

function gitDate(rel) {
  for (const ref of [dateRef(), 'HEAD']) {
    const r = spawnSync('git', ['log', '-1', '--format=%cs', ref, '--', rel], { cwd: ROOT, encoding: 'utf8' });
    const d = (r.stdout || '').trim();
    if (d) return d;
  }
  return fs.statSync(path.join(ROOT, rel)).mtime.toISOString().slice(0, 10);
}

function gitAddedDate(rel) {
  const r = spawnSync('git', ['log', '--diff-filter=A', '--format=%cs', '--', rel], { cwd: ROOT, encoding: 'utf8' });
  const lines = (r.stdout || '').trim().split('\n').filter(Boolean);
  return lines.length ? lines[lines.length - 1] : gitDate(rel);
}

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&rarr;/g, '→')
    .replace(/&larr;/g, '←')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&copy;/g, '©')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function attr(html, re) {
  const m = html.match(re);
  return m ? decodeEntities(m[1]).trim() : '';
}

function ldBlocks(html) {
  const out = [];
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const block = { start: m.index, end: m.index + m[0].length, raw: m[1], json: null, error: null };
    try {
      block.json = JSON.parse(m[1]);
    } catch (e) {
      block.error = e.message;
    }
    out.push(block);
  }
  return out;
}

function pageDate(rel, html) {
  let m = html.match(/Updated (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})/);
  if (m) return isoFromLongDate(m[1], m[2], m[3]);
  m = html.match(/Facts current as of (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})/);
  if (m) return isoFromLongDate(m[1], m[2], m[3]);
  // JSON-LD: the page's own node first, then any other node except the shared #app node.
  let other = null;
  for (const b of ldBlocks(html)) {
    if (!b.json) continue;
    const nodes = Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json];
    for (const n of nodes) {
      const d = typeof n.dateModified === 'string' ? n.dateModified.slice(0, 10) : null;
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      if (typeof n['@id'] === 'string' && n['@id'].endsWith('#webpage')) return d;
      if (n['@id'] !== `${SITE}/#app` && !other) other = d;
    }
  }
  if (other) return other;
  return gitDate(rel);
}

function datePublished(rel, html) {
  const m = html.match(/"datePublished":\s*"(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : gitAddedDate(rel);
}

function loadPage(rel) {
  const html = read(rel);
  const { locale, key } = localeOf(rel);
  return {
    rel,
    html,
    locale,
    key,
    urlPath: urlPathOf(rel),
    url: SITE + urlPathOf(rel),
    title: attr(html, /<title>([\s\S]*?)<\/title>/),
    description: attr(html, /<meta name="description" content="([^"]*)"/),
    lang: attr(html, /<html lang="([^"]*)"/),
    canonical: attr(html, /<link rel="canonical" href="([^"]*)"/),
    date: pageDate(rel, html),
  };
}

function buildGroups(pages) {
  const groups = new Map();
  for (const p of pages) {
    if (p.rel === '404.html') continue;
    if (!groups.has(p.key)) groups.set(p.key, {});
    groups.get(p.key)[p.locale] = p;
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Step: hreflang + language switcher
// ---------------------------------------------------------------------------
function hreflangBlock(group, page) {
  const lines = ['<!-- hreflang:start -->'];
  for (const loc of LOCALE_ORDER) {
    if (group[loc]) lines.push(`<link rel="alternate" hreflang="${LOCALES[loc].hreflang}" href="${group[loc].url}">`);
  }
  if (group.en) lines.push(`<link rel="alternate" hreflang="x-default" href="${group.en.url}">`);
  for (const loc of LOCALE_ORDER) {
    if (group[loc] && loc !== page.locale) lines.push(`<meta property="og:locale:alternate" content="${LOCALES[loc].og}">`);
  }
  lines.push('<!-- hreflang:end -->');
  return lines.join('\n');
}

function langSwitch(group, page) {
  const parts = [];
  for (const loc of LOCALE_ORDER) {
    if (!group[loc]) continue;
    const L = LOCALES[loc];
    if (loc === page.locale) parts.push(`<span aria-current="page" lang="${L.hreflang}">${L.name}</span>`);
    else parts.push(`<a href="${group[loc].urlPath}" hreflang="${L.hreflang}" lang="${L.hreflang}">${L.name}</a>`);
  }
  return [
    '  <!-- lang-switch:start -->',
    `  <nav class="lang-switch" aria-label="${LOCALES[page.locale].label}">${parts.join(' &middot; ')}</nav>`,
    '  <!-- lang-switch:end -->',
  ].join('\n');
}

// <!-- footer-langs:start -->…<!-- footer-langs:end --> lists the page group's members (own-language
// names, current one marked); "footer-langs:start home" lists the home page's group instead, for
// "In other languages" sections on pages that have no translation of their own. A group with
// no translations gives an empty block. Legacy hand-written <div class="links footer-langs"> is replaced.
function footerLangs(group, page, indent) {
  if (Object.keys(group).length < 2) return `${indent}<!-- footer-langs:start -->\n${indent}<!-- footer-langs:end -->`;
  const lines = [`${indent}<!-- footer-langs:start -->`, `${indent}<div class="links footer-langs">`];
  for (const loc of LOCALE_ORDER) {
    if (!group[loc]) continue;
    const L = LOCALES[loc];
    if (group[loc].rel === page.rel) lines.push(`${indent}  <span aria-current="page" lang="${L.hreflang}">${L.name}</span>`);
    else lines.push(`${indent}  <a href="${group[loc].urlPath}" hreflang="${L.hreflang}" lang="${L.hreflang}">${L.name}</a>`);
  }
  lines.push(`${indent}</div>`, `${indent}<!-- footer-langs:end -->`);
  return lines.join('\n');
}

function applyFooterLangs(html, page, group, homeGroup) {
  html = html.replace(/^([ \t]*)<!-- footer-langs:start( home)? -->[\s\S]*?<!-- footer-langs:end -->/gm, (m, indent, home) => {
    const g = home ? homeGroup : group;
    const block = footerLangs(g, page, indent);
    return home ? block.replace('footer-langs:start -->', 'footer-langs:start home -->') : block;
  });
  // Legacy hand-written list (only when it is not already inside markers).
  html = html.replace(/^(?<!<!-- footer-langs:start(?: home)? -->\n)([ \t]*)<div class="links footer-langs">[\s\S]*?<\/div>/m, (m, indent) => footerLangs(group, page, indent));
  return html;
}

function applyHreflang(page, group, homeGroup) {
  let html = applyFooterLangs(page.html, page, group, homeGroup || {});
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return html;
  let head = html.slice(0, headEnd);
  let rest = html.slice(headEnd);

  // Strip the old block, stray hreflang links and og:locale:alternate tags from <head>.
  head = head.replace(/^[ \t]*<!-- hreflang:start -->[\s\S]*?<!-- hreflang:end -->[ \t]*\r?\n/m, '');
  head = head.replace(/^[ \t]*<link rel="alternate" hreflang="[^"]*" href="[^"]*">[ \t]*\r?\n/gm, '');
  head = head.replace(/^[ \t]*<meta property="og:locale:alternate" content="[^"]*">[ \t]*\r?\n/gm, '');
  head = head.replace(/\n{3,}/g, '\n\n');

  // Strip the old switcher (generated or hand-written) from <body>.
  rest = rest.replace(/\n[ \t]*<!-- lang-switch:start -->[\s\S]*?<!-- lang-switch:end -->/, '');
  rest = rest.replace(/\n[ \t]*<nav class="lang-switch"[\s\S]*?<\/nav>/, '');

  const members = Object.keys(group).length;
  if (members >= 2) {
    head = head.replace(/^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m, (m) => m + hreflangBlock(group, page) + '\n');
    // A page on the new system lists its languages only in the footer row (footer-langs): nothing goes between
    // </header> and <main>. An older page keeps its switcher until it is rebuilt.
    if (!isSystemPage(html)) rest = rest.replace('</header>', '</header>\n' + langSwitch(group, page));
  }
  return head + rest;
}

// ---------------------------------------------------------------------------
// Step: icons
// ---------------------------------------------------------------------------
// The favicon set at the site root (the Icons board), the same block on every page, 404.html included. It goes
// between <!-- icons:start --> / <!-- icons:end --> right after the hreflang block, else after the canonical link,
// else (404.html has neither) after the robots meta, else after the <title>.
const ICON_LINES = [
  '<link rel="icon" href="/favicon.ico" sizes="32x32">',
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
  '<link rel="icon" href="/favicon-96x96.png" type="image/png" sizes="96x96">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<link rel="manifest" href="/site.webmanifest">',
  '<meta name="theme-color" content="#0A0A0C">',
  '<meta name="color-scheme" content="dark">',
];
const ICON_FILES = ['favicon.ico', 'favicon.svg', 'favicon-96x96.png', 'apple-touch-icon.png', 'site.webmanifest', 'icon-192.png', 'icon-512.png'];

function iconBlock() {
  return ['<!-- icons:start -->', ...ICON_LINES, '<!-- icons:end -->'].join('\n');
}

function applyIcons(html) {
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return html;
  let head = html.slice(0, headEnd).replace(/^[ \t]*<!-- icons:start -->[\s\S]*?<!-- icons:end -->[ \t]*\r?\n/m, '');
  const rest = html.slice(headEnd);
  const anchors = [
    /^[ \t]*<!-- hreflang:end -->[ \t]*\r?\n/m,
    /^[ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n/m,
    /^[ \t]*<meta name="robots" content="[^"]*">[ \t]*\r?\n/m,
    /^[ \t]*<title>[\s\S]*?<\/title>[ \t]*\r?\n/m,
  ];
  for (const re of anchors) {
    if (re.test(head)) return head.replace(re, (m) => m + iconBlock() + '\n') + rest;
  }
  return head + iconBlock() + '\n' + rest;
}

// ---------------------------------------------------------------------------
// Step: rating
// ---------------------------------------------------------------------------
// The App Store rating line (the hero's and the close's) is written from tools/rating.json, which tools/rating.mjs
// reads from Apple's iTunes Lookup API, into every element marked data-rating: <p class="t-label" data-rating>…</p>.
// So every page, and every template still to come that copies the shared close, says the same figures and the day
// they were read, and a refresh of rating.json (launch day) moves them all at once. English: the line rating.mjs
// prints, "5.0 ★ App Store (US) · 12 ratings · as of Nov 27, 2026". A language without its own wording here keeps
// what it says and --check names it (the seven languages come with the string table, plan 6). Text only: never an
// AggregateRating.
// A language's wording is the line's phrases (the rating and its store, the count, the day it was read), joined here by
// ' · '. The step writes a no-break space (&nbsp;) inside each phrase and before each '·', so a narrow column breaks
// the line only after a '·' (a phone had broken it as "… 12 RATINGS · AS / OF NOV 27, 2026"). A phrase never wraps,
// so each stays short enough for a 320px phone's column: 30 characters at most in the label face.
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RATING_LINES = {
  en: (r) => {
    const [y, mo, d] = r.asOf.split('-').map(Number);
    const n = r.userRatingCount;
    return [`${r.rating} ★ App Store (${r.country.toUpperCase()})`, `${n} rating${n === 1 ? '' : 's'}`, `as of ${MON_SHORT[mo - 1]} ${d}, ${y}`];
  },
};
let ratingMemo;
function ratingData() {
  if (ratingMemo === undefined) {
    ratingMemo = null;
    try {
      const r = JSON.parse(read('tools/rating.json'));
      if (r && /^\d\.\d$/.test(r.rating) && Number.isInteger(r.userRatingCount) && /^[a-z]{2}$/.test(r.country) && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(r.asOf)) ratingMemo = r;
    } catch {
      /* no file, or not JSON: no line */
    }
  }
  return ratingMemo;
}
// The line's phrases for a page's language, or null (no rating.json, or no wording for that language yet).
function ratingPhrases(locale) {
  const r = ratingData();
  return r && RATING_LINES[locale] ? RATING_LINES[locale](r) : null;
}
// The line as it reads, with plain spaces (what --check compares the words with), or null.
function ratingLine(locale) {
  const phrases = ratingPhrases(locale);
  return phrases ? phrases.join(' · ') : null;
}
// The line as the step writes it into a page, or null: &nbsp; inside each phrase and before each '·', a plain space
// after each '·' (the only places the line can break).
function ratingHtml(locale) {
  const phrases = ratingPhrases(locale);
  return phrases ? phrases.map((s) => escapeXml(s).replace(/ /g, '&nbsp;')).join('&nbsp;· ') : null;
}
// A marked element: its opening tag, its name and its content (written by the step; text only).
const RATING_EL = /(<(p|span|div|dd|li)\b[^>]*\sdata-rating(?=[\s=>/])[^>]*>)([\s\S]*?)(<\/\2>)/g;
function applyRating(html, locale) {
  const line = ratingHtml(locale);
  if (!line) return html;
  return html.replace(RATING_EL, (m, open, tag, inner, close) => open + line + close);
}

// ---------------------------------------------------------------------------
// Step: schema and metadata
// ---------------------------------------------------------------------------
const STYLE_DIR = 'dance-styles/';

function isStylePage(rel) {
  return rel.startsWith(STYLE_DIR) && rel !== STYLE_DIR + 'index.html';
}

function styleNames() {
  // url → name, from the ItemList on dance-styles/index.html
  const map = new Map();
  const rel = STYLE_DIR + 'index.html';
  if (!fs.existsSync(path.join(ROOT, rel))) return map;
  for (const b of ldBlocks(read(rel))) {
    if (!b.json) continue;
    const nodes = b.json['@graph'] || [b.json];
    for (const n of nodes) {
      if (n['@type'] !== 'ItemList') continue;
      for (const item of n.itemListElement || []) {
        if (item.url && item.name) map.set(item.url, item.name);
      }
    }
  }
  return map;
}

function normalizeLang(lang) {
  if (!lang) return 'en';
  const l = lang.toLowerCase();
  if (l === 'pt-br') return 'pt-BR';
  return l.split('-')[0];
}

function pageNodeOf(graph) {
  return graph.find((n) => typeof n['@id'] === 'string' && n['@id'].endsWith('#webpage'));
}

// A file a page names (a site path /media/x.mp4, a relative ../videos/x.mp4, or a full URL) as its public URL, with
// the file under the repo when it is a local one (rel), or null for an outside file (the catalog on GCS).
function refOf(page, raw) {
  const h = decodeEntities(String(raw || '').trim());
  if (!h) return null;
  // the file's own URL, never a #fragment (a media fragment such as #t=3.8 is no part of the file's address; site.js
  // reads data-start instead)
  // (the site's own address in any spelling, //danceifyapp.com/x or https://DanceifyApp.com/x, is a local file)
  if (OTHER_ORIGIN.test(h) && !SITE_ORIGIN.test(h)) return { url: h.replace(/^\/\//, 'https://').replace(/#.*$/, ''), rel: null };
  const p = resolveInternal(page.rel, h);
  if (!p) return null;
  return { url: SITE + p.replace(/(^|\/)index\.html$/, '$1'), rel: p.slice(1) };
}

function attrOf(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decodeEntities(m[1]).trim() : '';
}

// The film a style page's VideoObject describes.
// New templates mark the hero film: <video data-vo data-vo-duration="PT4S" data-vo-upload="2026-12-01" poster="...">
// with its <source> files, the last one the largest (desktop): contentUrl is that file, thumbnailUrl the poster,
// duration and uploadDate from the two attributes. A local file must exist; an outside URL (the catalog) is taken as
// it is. An older page: its first ../videos/<id>.mp4, with the site's card, PT10S and the page's date, as before.
function videoFor(page) {
  const vo = page.html.match(/<video\b[^>]*\sdata-vo(?=[\s=>])[^>]*>[\s\S]*?<\/video>/);
  if (vo) {
    const tag = vo[0].match(/^<video\b[^>]*>/)[0];
    const sources = [...vo[0].matchAll(/<source\b[^>]*\ssrc="([^"]*)"/g)].map((s) => s[1]);
    const content = refOf(page, sources.length ? sources[sources.length - 1] : attrOf(tag, 'src'));
    const poster = refOf(page, attrOf(tag, 'poster'));
    const here = (r) => !!r && (r.rel === null || existsExact(r.rel));
    if (!here(content)) return null;
    return {
      contentUrl: content.url,
      thumbnailUrl: here(poster) ? poster.url : OG_IMAGE,
      duration: attrOf(tag, 'data-vo-duration') || 'PT10S',
      uploadDate: attrOf(tag, 'data-vo-upload') || null,
      marked: true,
    };
  }
  const m = page.html.match(/<source src="\.\.\/videos\/([^"]+\.mp4)"/);
  if (!m) return null;
  if (!fs.existsSync(path.join(ROOT, 'videos', m[1]))) return null;
  return { contentUrl: `${SITE}/videos/${m[1]}`, thumbnailUrl: OG_IMAGE, duration: 'PT10S', uploadDate: null, marked: false };
}

// WebPage.primaryImageOfPage: the picture marked <img data-primary> (the hero poster), with its width and height.
function primaryImageOf(page) {
  const m = page.html.match(/<img\b[^>]*\sdata-primary(?=[\s=>/])[^>]*>/);
  if (!m) return null;
  const ref = refOf(page, attrOf(m[0], 'src'));
  if (!ref) return null;
  const node = { '@type': 'ImageObject', url: ref.url };
  const w = parseInt(attrOf(m[0], 'width'), 10);
  const h = parseInt(attrOf(m[0], 'height'), 10);
  if (w > 0 && h > 0) Object.assign(node, { width: w, height: h });
  return node;
}

function serializeLd(obj) {
  return `<script type="application/ld+json">\n${JSON.stringify(obj, null, 2)}\n</script>`;
}

function applySchema(page, ctx) {
  let html = page.html;
  const lang = normalizeLang(page.lang);
  const styleName = ctx.styleNames.get(page.url);
  const stylePage = isStylePage(page.rel);

  // 1. Rewrite the @graph that carries #org / #app.
  const blocks = ldBlocks(html);
  let graphBlock = blocks.find((b) => b.json && Array.isArray(b.json['@graph']) && b.json['@graph'].some((n) => n['@id'] === `${SITE}/#org`));

  const upsertVideo = (graph) => {
    const video = stylePage ? videoFor(page) : null;
    const idx = graph.findIndex((n) => n['@type'] === 'VideoObject' && n['@id'] === `${page.url}#video`);
    if (!video) {
      if (idx >= 0) graph.splice(idx, 1);
      return;
    }
    const node = {
      '@type': 'VideoObject',
      '@id': `${page.url}#video`,
      name: `${styleName || page.title} AI dance video made with Danceify`,
      description: page.description,
      thumbnailUrl: [video.thumbnailUrl],
      contentUrl: video.contentUrl,
      uploadDate: video.uploadDate || page.date,
      duration: video.duration,
      inLanguage: lang,
      ...(video.marked ? { creator: { '@id': `${SITE}/#org` } } : {}),
      publisher: { '@id': `${SITE}/#org` },
    };
    if (idx >= 0) graph[idx] = node;
    else graph.push(node);
    const wp = pageNodeOf(graph);
    if (wp) wp.video = { '@id': node['@id'] };
  };

  if (graphBlock) {
    const graph = graphBlock.json['@graph'];
    const orgIdx = graph.findIndex((n) => n['@id'] === `${SITE}/#org`);
    graph[orgIdx] = ORG;
    const siteIdx = graph.findIndex((n) => n['@id'] === `${SITE}/#website`);
    if (siteIdx >= 0) graph[siteIdx] = WEBSITE;
    const appIdx = graph.findIndex((n) => n['@id'] === `${SITE}/#app`);
    if (appIdx >= 0) graph[appIdx] = appNode(ctx.appDate);
    else graph.splice(orgIdx + 1, 0, appNode(ctx.appDate));
    const wp = pageNodeOf(graph);
    if (wp) {
      wp.inLanguage = lang;
      wp.dateModified = page.date;
      const primary = primaryImageOf(page);
      if (primary) wp.primaryImageOfPage = primary;
      else delete wp.primaryImageOfPage;
    }
    upsertVideo(graph);
    const before = html.slice(0, graphBlock.start).replace(/[ \t]*<!-- schema:org -->[ \t]*\r?\n?$/, '');
    html = before + '<!-- schema:org -->\n' + serializeLd(graphBlock.json) + html.slice(graphBlock.end);
  } else if (stylePage) {
    const graph = [
      ORG,
      WEBSITE,
      appNode(ctx.appDate),
      {
        '@type': 'WebPage',
        '@id': `${page.url}#webpage`,
        url: page.url,
        name: page.title,
        description: page.description,
        inLanguage: lang,
        isPartOf: { '@id': `${SITE}/#website` },
        about: { '@id': `${SITE}/#app` },
        dateModified: page.date,
        ...(primaryImageOf(page) ? { primaryImageOfPage: primaryImageOf(page) } : {}),
      },
    ];
    upsertVideo(graph);
    const breadcrumb = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Danceify', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Dance styles', item: `${SITE}/dance-styles/` },
        { '@type': 'ListItem', position: 3, name: styleName || page.title, item: page.url },
      ],
    };
    const hasBreadcrumb = blocks.some((b) => b.json && b.json['@type'] === 'BreadcrumbList');
    const insert =
      (hasBreadcrumb ? '' : serializeLd(breadcrumb) + '\n') +
      '<!-- schema:org -->\n' +
      serializeLd({ '@context': 'https://schema.org', '@graph': graph }) +
      '\n';
    html = html.replace('</head>', insert + '</head>');
  }

  // 2. og:image / twitter:image on pages that have cards but no image.
  if (/<meta property="og:title"/.test(html) && !/<meta property="og:image"/.test(html)) {
    const imgLines =
      `<meta property="og:image" content="${OG_IMAGE}">\n` +
      `<meta property="og:image:width" content="1200">\n` +
      `<meta property="og:image:height" content="630">\n` +
      `<meta property="og:image:alt" content="${OG_IMAGE_ALT}">\n`;
    html = html.replace(/^([ \t]*<meta property="og:type" content="[^"]*">[ \t]*\r?\n)/m, (m) => m + imgLines);
  }
  if (/<meta property="og:title"/.test(html) && !/<meta property="og:site_name"/.test(html)) {
    html = html.replace(/^([ \t]*<meta property="og:type" content="[^"]*">[ \t]*\r?\n)/m, (m) => m + '<meta property="og:site_name" content="Danceify">\n');
  }
  if (/<meta name="twitter:card"/.test(html) && !/<meta name="twitter:image"/.test(html)) {
    html = html.replace(/^([ \t]*<meta name="twitter:description" content="[^"]*">[ \t]*\r?\n)/m, (m) => m + `<meta name="twitter:image" content="${OG_IMAGE}">\n`);
  }

  // 3. RSS discovery link on the home page and the blog index.
  if ((page.rel === 'index.html' || page.rel === 'blog/index.html') && !/type="application\/rss\+xml"/.test(html)) {
    html = html.replace(
      /^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m,
      (m) => m + `<link rel="alternate" type="application/rss+xml" title="Danceify guides" href="${SITE}/feed.xml">\n`
    );
  }
  return html;
}

// ---------------------------------------------------------------------------
// Step: sitemap.xml
// ---------------------------------------------------------------------------
// No <priority>: Google ignores it (seo.md); each <url> has its loc, lastmod and hreflang alternates.
function sortForSitemap(a, b) {
  const rank = (p) => (p.rel === 'index.html' ? 0 : p.locale === 'en' ? 1 : 2 + LOCALE_ORDER.indexOf(p.locale));
  return rank(a) - rank(b) || a.rel.localeCompare(b.rel);
}

function buildSitemap(pages, groups) {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"', '        xmlns:xhtml="http://www.w3.org/1999/xhtml">'];
  for (const p of [...pages].filter((p) => p.rel !== '404.html').sort(sortForSitemap)) {
    out.push('  <url>');
    out.push(`    <loc>${p.url}</loc>`);
    out.push(`    <lastmod>${p.date}</lastmod>`);
    const group = groups.get(p.key) || {};
    if (Object.keys(group).length >= 2) {
      for (const loc of LOCALE_ORDER) {
        if (group[loc]) out.push(`    <xhtml:link rel="alternate" hreflang="${LOCALES[loc].hreflang}" href="${group[loc].url}"/>`);
      }
      if (group.en) out.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${group.en.url}"/>`);
    }
    out.push('  </url>');
  }
  out.push('</urlset>', '');
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Step: llms.txt and llms-full.txt
// ---------------------------------------------------------------------------
function blogPosts(pages) {
  return pages
    .filter((p) => p.rel.startsWith('blog/') && p.rel !== 'blog/index.html')
    .map((p) => ({ ...p, published: datePublished(p.rel, p.html) }))
    .sort((a, b) => b.published.localeCompare(a.published) || a.rel.localeCompare(b.rel));
}

function replaceSection(text, heading, bodyLines, tag) {
  const start = `[//]: # (generated:start ${tag})`;
  const end = `[//]: # (generated:end ${tag})`;
  const generated = [start, ...bodyLines, end].join('\n');
  const marked = new RegExp(`\\[//\\]: # \\(generated:start ${tag}\\)[\\s\\S]*?\\[//\\]: # \\(generated:end ${tag}\\)`);
  if (marked.test(text)) return text.replace(marked, () => generated);
  const re = new RegExp(`(^## ${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*\\n\\n?)([\\s\\S]*?)(?=\\n## |$(?![\\r\\n]))`, 'm');
  if (!re.test(text)) throw new Error(`llms.txt: section "## ${heading}" not found`);
  return text.replace(re, (m, head) => head + generated + '\n');
}

function buildLlms(pages) {
  let text = read('llms.txt');
  const localePages = pages.filter((p) => p.locale !== 'en').sort((a, b) => LOCALE_ORDER.indexOf(a.locale) - LOCALE_ORDER.indexOf(b.locale) || a.rel.localeCompare(b.rel));
  const langLines = localePages.map((p) => `- [${LOCALES[p.locale].name}: ${p.title}](${p.url})`);
  if (!langLines.length) langLines.push('- (none yet)');
  text = replaceSection(text, 'Pages in other languages', langLines, 'locale-pages');

  const guideLines = blogPosts(pages).map((p) => `- [${p.title}](${p.url}): ${p.description}`);
  guideLines.push(`- [All guides](${SITE}/blog/)`);
  text = replaceSection(text, 'Guides', guideLines, 'guides');
  return text;
}

function inlineText(s) {
  return decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

// Drops every element marked data-llms="skip" (the page's chrome: eyebrows such as "Who dances 01 / 04", the film's
// "Now playing" line) with all it holds, counting nested tags of its own name so the cut ends at its own close.
function dropSkipped(html) {
  const re = /<([a-z][a-z0-9-]*)\b[^>]*\sdata-llms="skip"[^>]*>/gi;
  let out = '';
  let i = 0;
  let m;
  while ((m = re.exec(html))) {
    if (m.index < i) continue;
    out += html.slice(i, m.index);
    const tag = m[1].toLowerCase();
    let pos = m.index + m[0].length;
    if (!/^(img|br|hr|input|meta|link|source|wbr|track)$/.test(tag) && !m[0].endsWith('/>')) {
      const open = new RegExp(`<${tag}\\b`, 'gi');
      const close = new RegExp(`</${tag}\\s*>`, 'gi');
      for (let depth = 1; depth > 0; ) {
        open.lastIndex = pos;
        close.lastIndex = pos;
        const o = open.exec(html);
        const c = close.exec(html);
        if (!c) {
          pos = html.length;
          break;
        }
        if (o && o.index < c.index) {
          depth++;
          pos = o.index + 1;
        } else {
          depth--;
          pos = c.index + c[0].length;
        }
      }
    }
    i = pos;
    re.lastIndex = pos;
  }
  return out + html.slice(i);
}

function htmlToText(html) {
  let b = (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [null, html])[1];
  b = b.replace(/<!--[\s\S]*?-->/g, '');
  b = dropSkipped(b);
  b = b.replace(/<(script|style|svg|video|noscript|iframe|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  b = b.replace(/<(nav|header|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  // h1 → ##, h2 → ###, …: the page title is the only level-1 heading in llms-full.txt.
  b = b.replace(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, c) => `\n\n${'#'.repeat(Math.min(6, +t[1] + 1))} ${inlineText(c)}\n\n`);
  b = b.replace(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi, (m, dt, dd) => `\n- ${inlineText(dt)}: ${inlineText(dd)}\n`);
  b = b.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (m, row) => {
    const cells = [];
    row.replace(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi, (mm, c) => cells.push(inlineText(c)));
    return `\n${cells.join(' | ')}\n`;
  });
  b = b.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (m, c) => `\n- ${inlineText(c)}\n`);
  b = b.replace(/<br\s*\/?>/gi, '\n');
  b = b.replace(/<\/(p|div|section|article|ul|ol|dl|table|blockquote|figure|figcaption|details|summary|aside|main)>/gi, '\n\n');
  b = b.replace(/<[^>]+>/g, '');
  b = decodeEntities(b);
  return b
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^(- .*)\n\n(?=- )/gm, '$1\n')
    .trim();
}

function fullTextOrder(pages) {
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const en = pages.filter((p) => p.locale === 'en');
  const pick = (rel) => (byRel.has(rel) ? [byRel.get(rel)] : []);
  const fixed = new Set(['index.html', 'about/index.html', 'faq.html', 'support.html', 'privacy.html', 'terms.html', '404.html']);
  const answers = en.filter((p) => /^[^/]+\/index\.html$/.test(p.rel) && !fixed.has(p.rel) && !p.rel.startsWith(STYLE_DIR) && !p.rel.startsWith('blog/'));
  const styles = en.filter((p) => isStylePage(p.rel)).sort((a, b) => a.rel.localeCompare(b.rel));
  return [
    ...pick('index.html'),
    ...pick('about/index.html'),
    ...pick('faq.html'),
    ...pick('support.html'),
    ...answers.sort((a, b) => a.rel.localeCompare(b.rel)),
    ...pick(STYLE_DIR + 'index.html'),
    ...styles,
    ...blogPosts(pages),
  ];
}

function buildLlmsFull(pages, llmsText) {
  const header = llmsText.split(/\n## /)[0].trimEnd();
  const out = [header, '', 'This file holds the full text of the English pages on danceifyapp.com. The short index is https://danceifyapp.com/llms.txt.', ''];
  for (const p of fullTextOrder(pages)) {
    out.push('---', '', `# ${p.title}`, '', `URL: ${p.url}`, `Updated: ${p.date}`);
    if (p.description) out.push('', p.description);
    out.push('', htmlToText(p.html), '');
  }
  const localePages = pages.filter((p) => p.locale !== 'en').sort((a, b) => LOCALE_ORDER.indexOf(a.locale) - LOCALE_ORDER.indexOf(b.locale) || a.rel.localeCompare(b.rel));
  if (localePages.length) {
    out.push('---', '', '# Pages in other languages', '');
    for (const p of localePages) out.push(`- ${LOCALES[p.locale].name}: ${p.title} — ${p.url}`);
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Step: feed.xml
// ---------------------------------------------------------------------------
function rfc822(iso) {
  return new Date(`${iso}T12:00:00Z`).toUTCString();
}

function buildFeed(pages) {
  const posts = blogPosts(pages);
  const latest = posts.reduce((d, p) => (p.date > d ? p.date : d), posts.length ? posts[0].date : '2026-01-01');
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>Danceify guides</title>',
    `    <link>${SITE}/blog/</link>`,
    '    <description>Guides from Danceify, the iPhone app that turns one photo of a person, a baby, a dog or a cat into a 10-second dance video.</description>',
    '    <language>en</language>',
    `    <lastBuildDate>${rfc822(latest)}</lastBuildDate>`,
    `    <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>`,
  ];
  for (const p of posts) {
    out.push('    <item>');
    out.push(`      <title>${escapeXml(p.title)}</title>`);
    out.push(`      <link>${p.url}</link>`);
    out.push(`      <guid isPermaLink="true">${p.url}</guid>`);
    out.push(`      <pubDate>${rfc822(p.published)}</pubDate>`);
    out.push(`      <description>${escapeXml(p.description)}</description>`);
    out.push('    </item>');
  }
  out.push('  </channel>', '</rss>', '');
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// --check
// ---------------------------------------------------------------------------
// The site's own address as a browser reads it in a link, before the path: https or http (GitHub Pages sends http to
// https), or protocol-relative (//host/ takes the page's https), the host in any letter case (a host is
// case-insensitive: DanceifyApp.com is danceifyapp.com), with or without www. (redirected to the bare host), a
// fully qualified trailing dot or the scheme's own port. A link that reads as the site is a site path and is checked
// like /media/x.jpg; any other //host/ or scheme:// address is outside.
const SITE_ORIGIN = /^(?:https?:)?\/\/(?:www\.)?danceifyapp\.com\.?(?::(?:443|80))?(?=[/?#]|$)/i;
const OTHER_ORIGIN = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
function resolveInternal(pageRel, href) {
  let h = href.trim();
  if (!h || /^(#|mailto:|tel:|javascript:|data:)/i.test(h)) return null;
  const site = h.match(SITE_ORIGIN);
  if (site) h = h.slice(site[0].length).replace(/^(?=[?#]|$)/, '/');
  else if (OTHER_ORIGIN.test(h)) return null;
  h = h.replace(/[?#].*$/, '');
  if (!h) return null;
  const base = '/' + path.posix.dirname(pageRel) + '/';
  // dot segments resolved as a browser resolves them (/media/../.work/x.jpg asks for /.work/x.jpg); a final slash stays
  let p = path.posix.resolve(base, h);
  if (h.endsWith('/') && !p.endsWith('/')) p += '/';
  if (p.endsWith('/')) p += 'index.html';
  return p;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// The custom product page whose ppid every App Store link of a page group carries (/check-app counts the site's
// App Store links by ppid): the dog pages (the English one has its own), the cat pages and the baby pages.
const PPID = {
  dogEn: '005b44d8-6aa0-43fa-9033-7176d005b4b1',
  dogIntl: 'e469aafb-fad4-4900-8a77-be2cad3612e7',
  cat: '66df02bb-1e19-46f8-94c3-ccd75db0a0ba',
  baby: '62c33d7c-42c2-4469-a736-dd0a20d62853',
};
const KNOWN_PPIDS = new Set(Object.values(PPID));

function ppidFor(page) {
  if (page.key === 'make-my-dog-dance-video/index.html') return page.locale === 'en' ? PPID.dogEn : PPID.dogIntl;
  if (page.key === 'ai-cat-dance/index.html') return PPID.cat;
  if (page.key === 'dancing-baby-video/index.html') return PPID.baby;
  return null;
}

// Every JSON-LD @type a page states (the blocks' own and their @graph nodes', not the nested ones).
function ldTypes(html) {
  const types = new Set();
  for (const b of ldBlocks(html)) {
    if (!b.json) continue;
    for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) {
      for (const t of [].concat(n['@type'] || [])) types.add(String(t));
    }
  }
  return types;
}

function ldNode(html, id) {
  for (const b of ldBlocks(html)) {
    if (!b.json) continue;
    for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) if (n['@id'] === id) return n;
  }
  return null;
}

// The words a visitor can read in <main>, for "is this FAQPage question on the page": tags, scripts and comments
// out, entities decoded, quotes and spaces made plain, lower case.
function plainText(s) {
  return decodeEntities(s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[\s  ]+/g, ' ')
    .trim()
    .toLowerCase();
}

function faqQuestions(html) {
  const out = [];
  for (const b of ldBlocks(html)) {
    if (!b.json) continue;
    for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) {
      if ([].concat(n['@type'] || []).includes('FAQPage')) for (const q of [].concat(n.mainEntity || [])) if (q && q.name) out.push(String(q.name));
    }
  }
  return out;
}

// The URLs of one srcset or imagesrcset attribute ("a.jpg 360w, b.jpg 540w").
function srcsetUrls(v) {
  return v.split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
}

// The @types of every page against a git ref (--base=origin/main): a type the ref's page has and this page lacks is
// a problem (HowTo aside, which the rebuild drops everywhere); the types a page adds, and every difference in the
// generated #org and #app nodes (dateModified aside), are listed for a read.
function compareBase(pages, ref) {
  const problems = [];
  const notes = [];
  for (const p of pages) {
    const r = spawnSync('git', ['show', `${ref}:${p.rel}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) {
      notes.push(`${p.rel}: not on ${ref}`);
      continue;
    }
    const before = ldTypes(r.stdout);
    const after = ldTypes(p.html);
    const missing = [...before].filter((t) => t !== 'HowTo' && !after.has(t));
    const added = [...after].filter((t) => !before.has(t));
    if (missing.length) problems.push(`${p.rel}: JSON-LD @type ${missing.join(', ')} is on ${ref} but not on this page`);
    if (added.length) notes.push(`${p.rel}: adds @type ${added.join(', ')}`);
    for (const id of [`${SITE}/#org`, `${SITE}/#app`]) {
      const a = ldNode(r.stdout, id);
      const b = ldNode(p.html, id);
      if (!a && !b) continue;
      if (!a || !b) {
        problems.push(`${p.rel}: the ${id.slice(SITE.length + 1)} node is ${a ? 'missing here' : `not on ${ref}`}`);
        continue;
      }
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== 'dateModified' && !deepEqual(a[k], b[k]));
      if (keys.length) notes.push(`${p.rel}: the ${id.slice(SITE.length + 1)} node differs from ${ref} in ${keys.join(', ')}`);
    }
  }
  return { problems, notes };
}

function check(pages, groups, exclude, opts = {}) {
  const problems = [];
  const drift = [];
  // a file exists only as written, letter case included (GitHub Pages is case-sensitive, this disk is not)
  const exists = (p) => existsExact(p);
  // a file the site names is served only when it is there letter for letter, git tracks it and no segment of its path
  // is a dot-folder, shots or node_modules (refProblem): the reason it is not, or null
  const served = (p) => refProblem(p);
  if (trackedFiles() === false) problems.push('git ls-files failed: --check cannot tell which files GitHub Pages will publish (run it inside the repo)');
  let ldCount = 0;
  let linkCount = 0;
  let skipped = 0;
  let systemPages = 0;

  for (const p of pages) {
    if (exclude.has(topDir(p.rel))) {
      skipped++;
      continue;
    }
    const system = isSystemPage(p.html);
    if (system) systemPages++;
    // the rules of the new templates: on every page built on them, and on every page with --strict
    const strict = system || !!opts.strict;
    const blocks = ldBlocks(p.html);
    const typesSeen = new Map();
    for (const b of blocks) {
      ldCount++;
      if (b.error) problems.push(`${p.rel}: JSON-LD does not parse (${b.error})`);
      if (!b.json) continue;
      const t = Array.isArray(b.json['@graph']) ? '@graph' : String(b.json['@type']);
      typesSeen.set(t, (typesSeen.get(t) || 0) + 1);
    }
    for (const [t, n] of typesSeen) if (n > 1) problems.push(`${p.rel}: ${n} JSON-LD blocks of type ${t}`);
    // the icon block, on every page (404.html too)
    const ib = p.html.match(/<!-- icons:start -->[\s\S]*?<!-- icons:end -->/);
    if (!ib) problems.push(`${p.rel}: no icon block (<!-- icons:start --> … <!-- icons:end -->); run the build`);
    else if (ib[0] !== iconBlock()) problems.push(`${p.rel}: the icon block differs from the tool's; run the build`);
    // the Smart App Banner, on every page
    if (!/<meta name="apple-itunes-app" content="app-id=6760788471">/.test(p.html)) problems.push(`${p.rel}: no <meta name="apple-itunes-app" content="app-id=6760788471"> (the Smart App Banner)`);
    if (p.rel !== '404.html') {
      if (!p.canonical) problems.push(`${p.rel}: no canonical link`);
      else if (p.canonical !== p.url) problems.push(`${p.rel}: canonical is ${p.canonical}, expected ${p.url}`);
      const want = LOCALES[p.locale].hreflang.toLowerCase();
      if (normalizeLang(p.lang).toLowerCase() !== want) problems.push(`${p.rel}: <html lang="${p.lang}"> but the directory says ${want}`);
      if (!p.title) problems.push(`${p.rel}: no <title>`);
    }
    // hreflang targets
    const hre = /<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g;
    let m;
    while ((m = hre.exec(p.html))) {
      const target = resolveInternal(p.rel, m[2]);
      const no = target ? served(target) : 'does not resolve to a page';
      if (no) problems.push(`${p.rel}: hreflang ${m[1]} points to ${m[2]}, which ${no}`);
    }
    // internal links, sources, posters, srcset and imagesrcset entries (data-src and the like too), url() in a style
    // attribute or block, and site URLs anywhere in the file (JSON-LD included), the site's address in any spelling
    // a browser takes for it (SITE_ORIGIN: //danceifyapp.com/x, http://, any letter case, www.)
    const seen = new Set();
    const re = /\b(href|src|poster|srcset|imagesrcset)="([^"]*)"|"((?:https?:)?\/\/(?:www\.)?danceifyapp\.com\.?(?::(?:443|80))?\/[^"\s<)]*)"|\burl\(\s*(?:&quot;|["'])?([^"'()\s]+?)(?:&quot;|["'])?\s*\)/gi;
    while ((m = re.exec(p.html))) {
      const raws = m[4] !== undefined ? [m[4]] : m[3] !== undefined ? [m[3]] : /srcset$/i.test(m[1]) ? srcsetUrls(m[2]) : [m[2]];
      for (const raw of raws) {
        if (seen.has(raw)) continue;
        seen.add(raw);
        const target = resolveInternal(p.rel, decodeEntities(raw));
        if (!target) continue;
        linkCount++;
        const no = served(target);
        if (no) problems.push(`${p.rel}: link to ${raw} ${no}`);
      }
    }
    // a VideoObject names its file's own URL: no #fragment (a film starts on its poster's frame by data-start, never
    // by a media fragment)
    for (const b of blocks) {
      if (!b.json) continue;
      for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) {
        if (![].concat(n['@type'] || []).includes('VideoObject')) continue;
        for (const k of ['contentUrl', 'thumbnailUrl', 'embedUrl']) {
          if (typeof n[k] === 'string' && n[k].includes('#')) problems.push(`${p.rel}: VideoObject ${k} ${n[k]} carries a #fragment`);
        }
      }
    }
    // App Store links: a page group's ppid on every one, first in the query (/check-app reads [?&]ppid=), and no ppid
    // the site does not know; the store's host in any spelling a browser takes for it (//apps.apple.com/, http://, any
    // letter case), so a link written another way still meets the rules (and fails the ppid rule's exact shape)
    const wantPpid = ppidFor(p);
    for (const a of p.html.matchAll(/<a\b[^>]*\shref="((?:https?:)?\/\/apps\.apple\.com\.?(?::(?:443|80))?\/[^"]*)"[^>]*>/gi)) {
      const href = decodeEntities(a[1]);
      const got = (href.match(/[?&]ppid=([0-9a-f-]{36})/) || [])[1];
      if (got && !KNOWN_PPIDS.has(got)) problems.push(`${p.rel}: App Store link with an unknown ppid ${got}`);
      if (wantPpid && !href.startsWith(`${APP_STORE_URL}?ppid=${wantPpid}`)) problems.push(`${p.rel}: App Store link ${href} lacks this page group's ppid=${wantPpid} as its first parameter`);
      if (strict && !/\sdata-event="[^"]*appstore[^"]*"/.test(a[0])) problems.push(`${p.rel}: App Store link ${href} has no data-event naming "appstore" (GA4 counts it as app_store_click)`);
    }
    // the rating line: every element marked data-rating says what tools/rating.json says, in the page's language (the
    // build writes it); on a page on the new system no rating line is written by hand, and the shared close carries one
    const ratingWant = ratingLine(p.locale);
    const ratingWantHtml = ratingHtml(p.locale);
    let unmarked = p.html.replace(/<!--[\s\S]*?-->/g, '');
    for (const r of p.html.matchAll(RATING_EL)) {
      unmarked = unmarked.replace(r[0], '');
      const got = decodeEntities(r[3].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
      if (!ratingWant) problems.push(`${p.rel}: a data-rating line, but ${ratingData() ? `the tool has no ${p.locale} wording for it yet (RATING_LINES)` : 'tools/rating.json is missing or unreadable'}`);
      else if (/</.test(r[3])) problems.push(`${p.rel}: the rating line "${got}" holds markup; the build writes it as plain text from tools/rating.json: run the build`);
      else if (got !== ratingWant) problems.push(`${p.rel}: the rating line says "${got}" where tools/rating.json says "${ratingWant}"; run the build`);
      else if (r[3] !== ratingWantHtml) problems.push(`${p.rel}: the rating line "${got}" is not spaced as the build writes it (&nbsp; inside each phrase and before each '·', so it breaks only after a '·'); run the build`);
    }
    if (strict) {
      if (/★\s*App Store/i.test(decodeEntities(unmarked))) problems.push(`${p.rel}: a rating line written by hand (★ App Store …): mark its element data-rating, so the build writes it from tools/rating.json with its date`);
      const close = p.html.match(/<footer\b[^>]*\bclass="[^"]*\bclosing\b[^"]*"[^>]*>[\s\S]*?<\/footer>/);
      if (close && !new RegExp(RATING_EL.source).test(close[0])) problems.push(`${p.rel}: the close (footer.closing) has no rating line (<p class="t-label" data-rating>, written from tools/rating.json)`);
    }
    // the hero film a style page's VideoObject reads, and the hero poster WebPage.primaryImageOfPage reads
    for (const v of p.html.matchAll(/<video\b[^>]*\sdata-vo(?=[\s=>])[^>]*>/g)) {
      if (!isStylePage(p.rel)) problems.push(`${p.rel}: <video data-vo> is read only on a style page (its VideoObject); this page writes its own`);
      const dur = attrOf(v[0], 'data-vo-duration');
      const up = attrOf(v[0], 'data-vo-upload');
      if (!/^PT\d+(\.\d+)?S$/.test(dur)) problems.push(`${p.rel}: <video data-vo> needs data-vo-duration as PT<seconds>S, not "${dur}"`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(up)) problems.push(`${p.rel}: <video data-vo> needs data-vo-upload as YYYY-MM-DD, not "${up}"`);
      if (isStylePage(p.rel) && !videoFor(p)) problems.push(`${p.rel}: the data-vo film's last <source> is not a file in the repo or a full URL`);
    }
    const primaries = [...p.html.matchAll(/<img\b[^>]*\sdata-primary(?=[\s=>/])[^>]*>/g)];
    if (primaries.length > 1) problems.push(`${p.rel}: ${primaries.length} pictures marked data-primary (one: the hero poster)`);
    for (const im of primaries) {
      if (!(parseInt(attrOf(im[0], 'width'), 10) > 0 && parseInt(attrOf(im[0], 'height'), 10) > 0)) problems.push(`${p.rel}: the data-primary picture needs its width and height`);
    }
    if (strict) {
      // robots: every indexable page lets search show large pictures and video previews; 404.html is not indexed
      const robots = attr(p.html, /<meta name="robots" content="([^"]*)"/);
      if (p.rel === '404.html') {
        if (!/\bnoindex\b/.test(robots)) problems.push(`${p.rel}: <meta name="robots"> must say noindex`);
      } else if (!/max-image-preview:large/.test(robots)) problems.push(`${p.rel}: <meta name="robots" content="max-image-preview:large, max-video-preview:-1"> is missing`);
      // no HowTo (Google shows none since 2023); a FAQPage only where its questions are on the page
      if (ldTypes(p.html).has('HowTo')) problems.push(`${p.rel}: a HowTo block (the rebuild drops HowTo everywhere)`);
      const qs = faqQuestions(p.html);
      if (qs.length) {
        const main = p.html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
        const text = main ? plainText(main[1]) : '';
        for (const q of qs) if (!text.includes(plainText(q))) problems.push(`${p.rel}: the FAQPage question "${q.slice(0, 60)}" is not visible in <main>`);
      }
      // the share card names its size and says what it shows
      if (/<meta property="og:image" /.test(p.html)) {
        for (const k of ['og:image:width', 'og:image:height', 'og:image:alt']) {
          if (!attr(p.html, new RegExp(`<meta property="${k}" content="([^"]*)"`))) problems.push(`${p.rel}: <meta property="${k}"> is missing`);
        }
      }
      // the shell: nothing between the header and <main>; the languages in the footer row, never a switcher
      const h = p.html.indexOf('</header>');
      const mn = p.html.search(/<main\b/);
      if (h < 0 || mn < 0) problems.push(`${p.rel}: no </header> or no <main>`);
      else if (mn < h || p.html.slice(h + '</header>'.length, mn).replace(/<!--[\s\S]*?-->/g, '').trim()) problems.push(`${p.rel}: something sits between </header> and <main>`);
      if (/<nav class="lang-switch"/.test(p.html)) problems.push(`${p.rel}: a lang-switch nav (the languages go in the footer row only)`);
      if (!/^[ \t]*<!-- footer-langs:start(?: home)? -->/m.test(p.html)) problems.push(`${p.rel}: no footer language row (<!-- footer-langs:start --> or <!-- footer-langs:start home -->)`);
      // the media rules: none of the banned files anywhere in the page
      for (const hit of bannedMedia(p.html)) problems.push(`${p.rel}: banned media ${hit}`);
      // a film whose poster is a later frame than its first starts on that frame: data-start (seconds) inside the poster
      // frame, its middle written ((frame + 0.5) / fps), so rounding never lands on a neighbour. A <video> with no poster
      // (the older pages' loops) shows no frame before it plays and is left alone.
      const frames = posterFrames();
      for (const v of p.html.matchAll(/<video\b[^>]*>[\s\S]*?<\/video>/g)) {
        const tag = v[0].match(/^<video\b[^>]*>/)[0];
        if (!/\s(?:poster|data-start)=/.test(tag)) continue;
        const raw = attrOf(tag, 'data-start');
        const start = raw === '' ? 0 : Number(raw);
        if (raw !== '' && !(Number.isFinite(start) && start >= 0)) {
          problems.push(`${p.rel}: <video data-start="${raw}"> is not a number of seconds`);
          continue;
        }
        const srcs = [attrOf(tag, 'src'), ...[...v[0].matchAll(/<source\b[^>]*\ssrc="([^"]*)"/g)].map((s) => decodeEntities(s[1]))].filter(Boolean);
        // one finding a film: its first source the record knows that the start misses (the phone and desktop files
        // share their frames)
        for (const src of srcs) {
          const target = resolveInternal(p.rel, src);
          const f = target && frames.get(target);
          if (!f) continue;
          const lo = f.frame / f.fps;
          const hi = (f.frame + 1) / f.fps;
          if (start >= lo && start < hi) continue;
          const mid = ((f.frame + 0.5) / f.fps).toFixed(3);
          problems.push(
            raw === ''
              ? `${p.rel}: the <video> playing ${src} needs data-start="${mid}": its poster is frame ${f.frame}, so the film must start there (site.js), not on its first frame`
              : `${p.rel}: <video data-start="${raw}"> playing ${src} is not on its poster's frame ${f.frame} (${lo.toFixed(3)} to ${hi.toFixed(3)} s): write data-start="${mid}"`
          );
          break;
        }
      }
    }
    // schema drift (warn only: the build step fixes it)
    for (const b of blocks) {
      if (!b.json || !Array.isArray(b.json['@graph'])) continue;
      for (const n of b.json['@graph']) {
        if (n['@id'] === `${SITE}/#org` && !deepEqual(n, ORG)) drift.push(p.rel);
        if (n['@id'] === `${SITE}/#app`) {
          const { dateModified, ...rest } = n;
          const { dateModified: d2, ...want } = appNode('');
          if (!deepEqual(rest, want)) drift.push(p.rel);
        }
      }
    }
  }

  // Generated files: every site URL in them is a file the site serves (and the generated files are committed).
  for (const f of ['sitemap.xml', 'llms.txt', 'llms-full.txt', 'feed.xml', 'robots.txt']) {
    if (!exists(f)) {
      problems.push(`${f} is missing`);
      continue;
    }
    const own = served('/' + f);
    if (own) problems.push(`${f} ${own}`);
    const text = read(f);
    const re = /(?:https?:)?\/\/(?:www\.)?danceifyapp\.com\.?(?::(?:443|80))?\/[^"'\s<)]*/gi;
    let m;
    const seen = new Set();
    while ((m = re.exec(text))) {
      const raw = m[0].replace(/[.,;:]+$/, '');
      if (seen.has(raw)) continue;
      seen.add(raw);
      const target = resolveInternal('index.html', raw);
      const no = target && served(target);
      if (no) problems.push(`${f}: ${raw} ${no}`);
    }
  }
  // The one stylesheet's own files (the fonts): each url() is a file the site serves, letter case included.
  if (exists('assets/site.css')) {
    for (const u of read('assets/site.css').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      // (a full URL is checked when it is the site's own, in any spelling: resolveInternal leaves other hosts alone)
      if (/^(data:|#)/i.test(u[1])) continue;
      const target = resolveInternal('assets/site.css', u[1]);
      const no = target && served(target);
      if (no) problems.push(`assets/site.css: url(${u[1]}) ${no}`);
    }
  }
  // The web manifest's icons (the home-screen pictures), the same rule.
  if (exists('site.webmanifest')) {
    let icons = [];
    try {
      icons = [].concat(JSON.parse(read('site.webmanifest')).icons || []);
    } catch (e) {
      problems.push(`site.webmanifest does not parse (${e.message})`);
    }
    for (const i of icons) {
      const target = i && typeof i.src === 'string' ? resolveInternal('site.webmanifest', i.src) : null;
      const no = target && served(target);
      if (no) problems.push(`site.webmanifest: icon ${i.src} ${no}`);
    }
  }
  // Sitemap covers every page.
  if (exists('sitemap.xml')) {
    const sm = read('sitemap.xml');
    for (const p of pages) {
      if (p.rel !== '404.html' && !sm.includes(`<loc>${p.url}</loc>`)) problems.push(`sitemap.xml: ${p.url} is missing`);
    }
    if (/<priority>/.test(sm)) problems.push('sitemap.xml: a <priority> line (the build no longer writes them)');
  }
  for (const [f, what] of [['logo.png', 'the Organization schema points to it'], ...ICON_FILES.map((f) => [f, 'the icon block or the manifest points to it'])]) {
    const no = served('/' + f);
    if (no) problems.push(`${f} ${no} (${what})`);
  }

  let base = null;
  if (opts.base) {
    base = compareBase(pages.filter((p) => !exclude.has(topDir(p.rel))), opts.base);
    problems.push(...base.problems);
  }

  const groupsWithTranslations = [...groups.values()].filter((g) => Object.keys(g).length >= 2).length;
  console.log(`check: ${pages.length} pages (${skipped} skipped by --exclude), ${ldCount} JSON-LD blocks, ${linkCount} internal links, ${groups.size} page groups (${groupsWithTranslations} with translations)`);
  console.log(`  ${systemPages} page(s) on the new system${opts.strict ? '; --strict: the new rules on every page' : `; the new rules (robots, HowTo, FAQ, data-event, og:image size and alt, the shell, the footer language row, the media rules, data-start) on those only, --strict for all`}`);
  const tracked = trackedFiles();
  if (tracked) console.log(`  every file a page names is checked against git's ${tracked.size} tracked files (a git-ignored or uncommitted file is never published)`);
  if (base) {
    console.log(`  JSON-LD @types against ${opts.base}: ${base.problems.length} problem(s), ${base.notes.length} note(s)`);
    for (const n of base.notes) console.log(`  note: ${n}`);
  }
  const drifted = [...new Set(drift)];
  if (drifted.length) console.log(`  warning: Organization/MobileApplication schema differs from the tool's definition on ${drifted.length} page(s); run the build to rewrite it: ${drifted.join(', ')}`);
  for (const e of problems) console.log(`  PROBLEM: ${e}`);
  console.log(problems.length ? `check: ${problems.length} problem(s)` : 'check: OK');
  return problems.length === 0;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')).map((a) => a.split('=')[0]));
  const excludeArg = argv.find((a) => a.startsWith('--exclude='));
  const exclude = new Set(excludeArg ? excludeArg.slice('--exclude='.length).split(',').filter(Boolean) : []);
  const stepFlags = ['--schema', '--hreflang', '--icons', '--rating', '--sitemap', '--llms', '--feed'];
  const only = stepFlags.filter((f) => flags.has(f));
  const run = (f) => only.length === 0 || only.includes(f);

  let pages = listHtml().map(loadPage);
  let groups = buildGroups(pages);

  if (flags.has('--check')) {
    const baseArg = argv.find((a) => a.startsWith('--base='));
    process.exit(check(pages, groups, exclude, { strict: flags.has('--strict'), base: baseArg ? baseArg.slice('--base='.length) : null }) ? 0 : 1);
  }

  const ctx = {
    styleNames: styleNames(),
    // The app node's dateModified: the newest English page. 404.html carries no date line, so its date is its last
    // commit, which moves with every change to the site's chrome: it never dates the app.
    appDate: pages.filter((p) => p.locale === 'en' && p.rel !== '404.html').reduce((d, p) => (p.date > d ? p.date : d), '2026-01-01'),
  };

  const changed = [];
  if (run('--schema') || run('--hreflang') || run('--icons') || run('--rating')) {
    for (const p of pages) {
      const editable = !exclude.has(topDir(p.rel));
      let html = p.html;
      if (p.rel === '404.html') {
        // 404.html has no canonical, schema or hreflang group: it takes the icon block and, in its footer, the
        // home page's language row (<!-- footer-langs:start home -->)
        if (!editable) continue;
        if (run('--hreflang')) html = applyFooterLangs(html, p, {}, groups.get('index.html') || {});
        if (run('--icons')) html = applyIcons(html);
        if (run('--rating')) html = applyRating(html, p.locale);
        if (writeIfChanged(p.rel, html)) changed.push(p.rel);
        continue;
      }
      const rssOnly = p.rel === 'blog/index.html'; // the RSS link is wanted even when blog/ is excluded
      if (!editable && !rssOnly) continue;
      if (editable && run('--schema')) html = applySchema({ ...p, html }, ctx);
      if (editable && run('--hreflang')) html = applyHreflang({ ...p, html }, groups.get(p.key) || { [p.locale]: p }, groups.get('index.html'));
      if (editable && run('--icons')) html = applyIcons(html);
      if (editable && run('--rating')) html = applyRating(html, p.locale);
      if (!editable && rssOnly && run('--schema') && !/type="application\/rss\+xml"/.test(html)) {
        html = html.replace(/^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m, (m) => m + `<link rel="alternate" type="application/rss+xml" title="Danceify guides" href="${SITE}/feed.xml">\n`);
      }
      if (writeIfChanged(p.rel, html)) changed.push(p.rel);
    }
    // Re-read so the generated files see the edited pages.
    pages = listHtml().map(loadPage);
    groups = buildGroups(pages);
  }
  if (run('--sitemap') && writeIfChanged('sitemap.xml', buildSitemap(pages, groups))) changed.push('sitemap.xml');
  if (run('--llms')) {
    const llms = buildLlms(pages);
    if (writeIfChanged('llms.txt', llms)) changed.push('llms.txt');
    if (writeIfChanged('llms-full.txt', buildLlmsFull(pages, llms))) changed.push('llms-full.txt');
  }
  if (run('--feed') && writeIfChanged('feed.xml', buildFeed(pages))) changed.push('feed.xml');

  console.log(`build: ${pages.length} pages read, ${changed.length} file(s) written${exclude.size ? ` (excluded: ${[...exclude].join(', ')})` : ''}`);
  for (const f of changed) console.log(`  wrote ${f}`);
}

// Run as a command; required as a module (the rebuild's port scripts), it only lends its generators.
if (require.main === module) main(process.argv.slice(2));
module.exports = { listHtml, loadPage, buildGroups, applyFooterLangs, footerLangs, applyIcons, iconBlock, isSystemPage, htmlToText };
