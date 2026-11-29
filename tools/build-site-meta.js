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
 *   --schema | --hreflang | --sitemap | --llms | --feed
 *                          run only the named step(s) instead of all of them.
 *
 * Steps (all idempotent: running twice changes nothing the second time):
 *   hreflang  For every page group (an English page and its translations at the same path
 *             under de/ fr/ it/ es/ pt-br/ ko/ ja/) with 2+ members, writes the full set of
 *             <link rel="alternate" hreflang> tags (+ x-default = the English page, + the
 *             og:locale:alternate tags) between <!-- hreflang:start --> / <!-- hreflang:end -->
 *             right after the canonical link (the block starts with a content-language meta,
 *             which Bing reads as a language signal), and a <nav class="lang-switch"> between
 *             <!-- lang-switch:start --> / <!-- lang-switch:end --> right after </header>.
 *             Older hreflang links and hand-written lang-switch navs are removed.
 *             Pages with no translation get neither block.
 *             Every English page also gets <!-- footer-langs:start home --> in its footer
 *             (before <div class="meta">), which lists the home page of each language.
 *   schema    Rewrites the Organization (#org) and MobileApplication (#app) nodes of each
 *             page's JSON-LD @graph from the single definition below (marked with
 *             <!-- schema:org --> above the script), sets name/description (from <title> and
 *             the meta description), inLanguage and dateModified on the page's WebPage node,
 *             and on dance-style pages adds the @graph, BreadcrumbList, og:image and a
 *             VideoObject "#video" for the hero clip (a file in videos/ or an https URL):
 *             thumbnail = the <video> poster, duration read from the MP4 (REMOTE_CLIP_SECONDS
 *             for clips on other hosts), uploadDate = when the clip was first published here.
 *             A hero clip under 9.5 s is a preview: "<Style> dance preview made with Danceify"
 *             with its own description, which gives its length; a 10-second clip is
 *             "<Style> AI dance video made with Danceify" with the page's meta description.
 *             Labelled preview clips (<video aria-label poster>) get "#video-1", "#video-2" ...
 *             on every page except the home pages and the style index.
 *             Pages that have og:title but no og:image get the site's og-image.
 *             index.html and blog/index.html get the RSS <link>.
 *   sitemap   sitemap.xml: every HTML page except 404.html, with xhtml:link hreflang entries
 *             and <lastmod> = the page's date: the latest of its "Updated <Month D, YYYY>" and
 *             "Facts current as of <Month D, YYYY>" lines (any case) and the date of the last
 *             commit that changed what the page says (today while the working copy differs
 *             from HEAD that way). What this tool generates (hreflang, language lists, dates)
 *             and site-wide <head> plumbing (icons, preconnects, robots) do not count, so a
 *             rebuild never moves a date. A page that shows such a date line is dated by
 *             the text a reader sees (the --check fingerprint), so a new <title>, meta
 *             description, link target or JSON-LD alone never dates it past its line: the
 *             line, the WebPage dateModified, the sitemap and llms-full.txt keep one date.
 *             Without git history: the page's JSON-LD date.
 *             Commit on the day you build, or build again after the commit: the dates of
 *             pages edited before the commit become the commit's date.
 *             --check warns when a page's text changed after its visible date line.
 *   llms      llms.txt: regenerates the "Pages in other languages" and "Guides" sections
 *             (between [//]: # (generated:start ...) / (generated:end) lines) and writes
 *             llms-full.txt with the plain text of the English pages.
 *   feed      feed.xml: RSS 2.0 of blog/*.html, newest first.
 *
 * No dependencies. Node 18+.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://danceifyapp.com';
const APP_STORE_URL = 'https://apps.apple.com/app/id6760788471';
const OG_IMAGE = `${SITE}/og-image.png`;
const OG_IMAGE_ALT = 'Danceify: a person, a baby, a dog and a cat dancing';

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
  // The support address printed on support.html, faq.html, privacy.html and terms.html.
  email: 'danceify.app@gmail.com',
  contactPoint: [
    {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: 'danceify.app@gmail.com',
      url: `${SITE}/support.html`,
    },
  ],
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
        eligibleRegion: 'US', // the USD prices are the US store's; other stores show their own
        description: 'One-time coin packs start at $3.99 (US).',
      },
      {
        '@type': 'Offer',
        name: 'Creation Weekly',
        price: '11.99',
        priceCurrency: 'USD',
        eligibleRegion: 'US',
        // A price per week, not a one-time price.
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: '11.99',
          priceCurrency: 'USD',
          referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'WEE' },
        },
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
const SKIP_DIRS = new Set(['.git', 'node_modules', 'tools', 'videos']);

function listHtml() {
  const out = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) walk(path.join(dir, ent.name));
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

function gitDate(rel) {
  const r = spawnSync('git', ['log', '-1', '--format=%cs', '--', rel], { cwd: ROOT, encoding: 'utf8' });
  const d = (r.stdout || '').trim();
  if (d) return d;
  return fs.statSync(path.join(ROOT, rel)).mtime.toISOString().slice(0, 10);
}

function gitAddedDate(rel) {
  const r = spawnSync('git', ['log', '--diff-filter=A', '--format=%cs', '--', rel], { cwd: ROOT, encoding: 'utf8' });
  const lines = (r.stdout || '').trim().split('\n').filter(Boolean);
  return lines.length ? lines[lines.length - 1] : gitDate(rel);
}

// Named entities beyond the fixed list below (accented letters and quotes in the style essays).
const NAMED_ENTITIES = {
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ',
  amacr: 'ā', emacr: 'ē', imacr: 'ī', omacr: 'ō', umacr: 'ū',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', times: '×', deg: '°', trade: '™', reg: '®',
};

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
    .replace(/&([a-z]+);/gi, (m, n) => NAMED_ENTITIES[n] || m)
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

// What a page says, for dating it: its HTML without what this tool generates or re-dates on
// every build (the hreflang block, the language lists, the auto-added og/twitter image tags,
// the RSS link), without the JSON-LD date fields and without the "Updated …" / "Facts current
// as of …" dates themselves, so a rebuild or a date-line edit alone never counts as an edit
// while a real change to the text, the title, the description or the structured data does.
// readerOnly: only the <body> text a reader sees (no JSON-LD), which dates a page that shows a
// date line and drives the visible-date warning.
function contentFingerprint(html, readerOnly) {
  let h = html;
  if (readerOnly) {
    h = (h.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [null, h])[1];
    h = h.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
  }
  h = h
    .replace(/\b(?:[Uu]pdated|[Ff]acts current as of) (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/g, '')
    .replace(/"(?:dateModified|uploadDate)":\s*"[^"]*",?/g, '')
    .replace(/<!-- schema:org -->/g, '')
    .replace(/<!-- hreflang:start -->[\s\S]*?<!-- hreflang:end -->/g, '')
    .replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">/g, '')
    .replace(/<meta property="og:locale:alternate" content="[^"]*">/g, '')
    .replace(/<meta http-equiv="content-language" content="[^"]*">/g, '')
    .replace(/<!-- lang-switch:start -->[\s\S]*?<!-- lang-switch:end -->/g, '')
    .replace(/<nav class="lang-switch"[\s\S]*?<\/nav>/g, '')
    .replace(/<!-- footer-langs:start(?: home)? -->[\s\S]*?<!-- footer-langs:end -->/g, '')
    .replace(/<div class="links footer-langs">[\s\S]*?<\/div>/g, '')
    .replace(/<link rel="alternate" type="application\/rss\+xml"[^>]*>/g, '')
    .replace(/<meta (?:property="og:(?:image(?::width|:height|:alt)?|site_name)"|name="twitter:image") content="[^"]*">/g, '')
    // Site-wide <head> plumbing that says nothing about the page: icons, preconnects, robots.
    .replace(/<link rel="(?:icon|apple-touch-icon|preconnect)"[^>]*>/g, '')
    .replace(/<meta name="robots" content="[^"]*">/g, '');
  // For the reader: the words only, not the markup (a changed link target or poster is not new text).
  if (readerOnly) h = h.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  return h.replace(/\s+/g, ' ').trim();
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// The date of the last commit that changed the page's fingerprint; today when the working copy
// differs from HEAD that way (or the page is new); null when there is no git history.
const contentDateCache = new Map();
function contentDate(rel, html, readerOnly) {
  const fingerprint = (h) => contentFingerprint(h, readerOnly);
  const fp = fingerprint(html);
  const cacheKey = `${readerOnly ? 'reader' : 'page'}\0${rel}\0${fp}`;
  if (contentDateCache.has(cacheKey)) return contentDateCache.get(cacheKey);
  const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  let date = null;
  const head = git(['show', `HEAD:${rel}`]);
  if (head.status !== 0) {
    if (git(['rev-parse', '--is-inside-work-tree']).status === 0) date = localToday();
  } else if (fingerprint(head.stdout) !== fp) {
    date = localToday();
  } else {
    const log = git(['log', '--format=%H %cs', '--', rel]).stdout.trim().split('\n').filter(Boolean);
    for (const line of log) {
      const [hash, d] = line.split(' ');
      const prev = git(['show', `${hash}^:${rel}`]);
      if (prev.status !== 0 || fingerprint(git(['show', `${hash}:${rel}`]).stdout) !== fingerprint(prev.stdout)) {
        date = d; // the commit that added the page, or the last one that changed what it says
        break;
      }
    }
  }
  contentDateCache.set(cacheKey, date);
  return date;
}

// Every "Updated <Month D, YYYY>" and "Facts current as of <Month D, YYYY>" date on the page.
function visibleDates(html) {
  const out = [];
  const re = /\b(?:Updated|[Ff]acts current as of) (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})/g;
  for (const m of html.matchAll(re)) {
    const d = isoFromLongDate(m[1], m[2], m[3]);
    if (d) out.push(d);
  }
  return out.sort();
}

function pageDate(rel, html) {
  // The later of the page's visible date lines and the last commit that changed what it says.
  // Not the page's JSON-LD dateModified: this tool writes that field from this very date, so
  // reading it back first froze lastmod at the date of the first build.
  // A page with a visible date line counts only what a reader sees (the fingerprint --check
  // uses), so a new title, meta description, link target or JSON-LD alone does not date it
  // past the line it shows (the legal pages and guides keep their "Updated" date).
  const dates = visibleDates(html);
  const c = contentDate(rel, html, dates.length > 0);
  if (c) dates.push(c);
  if (dates.length) return dates.sort().pop();
  // No git history (a copy of the files): the page's own JSON-LD date, else the file's time.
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
  // Bing reads the content-language meta as a language signal (it calls hreflang a weak one).
  const lines = ['<!-- hreflang:start -->', `<meta http-equiv="content-language" content="${LOCALES[page.locale].hreflang}">`];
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
  // Every English page links the home page of each language from its footer (pages with
  // translations keep the switcher under the header too), so a crawler that reaches any English
  // page reaches /de/, /es/, /fr/, /it/, /ja/, /ko/ and /pt-br/ in one step.
  if (page.locale === 'en' && !html.includes('<!-- footer-langs:start') && !/<div class="links footer-langs">/.test(html)) {
    html = html.replace(/(<footer class="footer">[\s\S]*?)(\n([ \t]*)<div class="meta">)/, (m, before, meta, indent) => `${before}\n${indent}<!-- footer-langs:start home -->\n${indent}<!-- footer-langs:end -->${meta}`);
  }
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
  head = head.replace(/^[ \t]*<meta http-equiv="content-language" content="[^"]*">[ \t]*\r?\n/gm, '');
  head = head.replace(/\n{3,}/g, '\n\n');

  // Strip the old switcher (generated or hand-written) from <body>.
  rest = rest.replace(/\n[ \t]*<!-- lang-switch:start -->[\s\S]*?<!-- lang-switch:end -->/, '');
  rest = rest.replace(/\n[ \t]*<nav class="lang-switch"[\s\S]*?<\/nav>/, '');

  const members = Object.keys(group).length;
  if (members >= 2) {
    head = head.replace(/^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m, (m) => m + hreflangBlock(group, page) + '\n');
    rest = rest.replace('</header>', '</header>\n' + langSwitch(group, page));
  }
  return head + rest;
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

// ---------------------------------------------------------------------------
// Videos: one VideoObject per clip a page shows
// ---------------------------------------------------------------------------

// Length of an MP4 file in seconds, from its moov/mvhd box; null when it cannot be read.
function mp4Seconds(abs) {
  let buf;
  try {
    buf = fs.readFileSync(abs);
  } catch (e) {
    return null;
  }
  const walk = (start, end) => {
    for (let i = start; i + 8 <= end; ) {
      let size = buf.readUInt32BE(i);
      const type = buf.toString('latin1', i + 4, i + 8);
      let hdr = 8;
      if (size === 1) {
        size = Number(buf.readBigUInt64BE(i + 8));
        hdr = 16;
      } else if (size === 0) size = end - i;
      if (size < hdr) return null;
      if (type === 'moov') return walk(i + hdr, i + size);
      if (type === 'mvhd') {
        const v = buf[i + hdr];
        const timescale = buf.readUInt32BE(i + hdr + (v === 1 ? 20 : 12));
        const duration = v === 1 ? Number(buf.readBigUInt64BE(i + hdr + 24)) : buf.readUInt32BE(i + hdr + 16);
        return timescale ? duration / timescale : null;
      }
      i += size;
    }
    return null;
  };
  return walk(0, buf.length);
}

// Clips that are not in this repo (storage.googleapis.com): their length, measured with ffprobe.
const REMOTE_CLIP_SECONDS = {
  'https://storage.googleapis.com/danceify-assets/regular/previews/adult/edmshuffle/hero-5b7541dc.mp4': 4, // 4.000 s (2026-11-29)
};

function isoDuration(seconds) {
  return `PT${Math.max(1, Math.round(seconds))}S`;
}

// The commit time (ISO 8601 with its UTC offset) of the commit that added rel; null without history.
function gitAddedTime(rel) {
  const r = spawnSync('git', ['log', '--diff-filter=A', '--format=%cI', '--', rel], { cwd: ROOT, encoding: 'utf8' });
  const lines = (r.stdout || '').trim().split('\n').filter(Boolean);
  return lines.length ? lines[lines.length - 1] : null;
}

// A clip on another host: the commit time when a page of this site first showed it (one pass
// over the history of the HTML files, cached); null when no commit has it yet.
let firstShownCache = null;
function firstShownTime(url) {
  if (!firstShownCache) {
    firstShownCache = new Map();
    const r = spawnSync('git', ['log', '--reverse', '--format=%x00%cI', '-p', '--unified=0', '--no-color', '--', '*.html'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    let when = null;
    for (const line of (r.stdout || '').split('\n')) {
      if (line.startsWith('\0')) {
        when = line.slice(1).trim(); // the commit's time (a NUL marks the format line)
        continue;
      }
      if (!when || !line.startsWith('+') || line.startsWith('+++')) continue;
      for (const m of line.matchAll(/https:\/\/storage\.googleapis\.com\/[^"'\s<>)]+\.mp4/g)) {
        if (!firstShownCache.has(m[0])) firstShownCache.set(m[0], when);
      }
    }
  }
  return firstShownCache.get(url) || null;
}

function absoluteUrl(page, href) {
  return new URL(href, page.url).href;
}

// A local /videos/ URL or path → its file; null for other URLs.
function localVideoFile(url) {
  const prefix = `${SITE}/videos/`;
  return url.startsWith(prefix) ? path.join(ROOT, 'videos', decodeURIComponent(url.slice(prefix.length))) : null;
}

// The hero clip of a dance-style page: the first <video> after <div class="style-hero-video">.
// Its poster is the thumbnail (the site's share image when it has none).
function videoFor(page) {
  const at = page.html.indexOf('<div class="style-hero-video">');
  if (at < 0) return null;
  const m = page.html.slice(at).match(/<video\b([^>]*)>([\s\S]*?)<\/video>/);
  if (!m) return null;
  const src = (m[2].match(/<source src="([^"]+\.mp4)"/) || [])[1];
  if (!src) return null;
  const contentUrl = absoluteUrl(page, src);
  const file = localVideoFile(contentUrl);
  if (file && !fs.existsSync(file)) return null;
  if (!file && !contentUrl.startsWith('https://')) return null;
  const poster = (m[1].match(/\bposter="([^"]+)"/) || [])[1];
  const seconds = file ? mp4Seconds(file) : REMOTE_CLIP_SECONDS[contentUrl] || null;
  return {
    contentUrl,
    thumbnailUrl: poster ? absoluteUrl(page, poster) : OG_IMAGE,
    uploadDate: (file ? gitAddedTime(path.relative(ROOT, file).split(path.sep).join('/')) : firstShownTime(contentUrl)) || page.date,
    seconds: seconds || null,
    duration: seconds ? isoDuration(seconds) : null,
  };
}

// A hero clip shorter than this is a cut of a dance video, not a whole one (the app makes
// 10-second videos; the full clips here are 10.04 s, the cuts 4 to 6 s).
const PREVIEW_UNDER_SECONDS = 9.5;

// "Ballet dance", "EDM Shuffle dance", but "Belly Dance" (not "Belly Dance dance").
function danceOf(style) {
  return /\bdance$/i.test(style) ? style : `${style} dance`;
}

// "a Ballet dance", "an EDM Shuffle dance".
function withArticle(name) {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

// The labelled preview clips (<video aria-label poster> with a <source>) of every page except the
// home pages and the style index, in page order.
function previewClipsOf(page) {
  if (page.key === 'index.html' || page.rel === STYLE_DIR + 'index.html') return [];
  const out = [];
  for (const m of page.html.matchAll(/<video\b([^>]*)>([\s\S]*?)<\/video>/g)) {
    const label = (m[1].match(/\baria-label="([^"]+)"/) || [])[1];
    const poster = (m[1].match(/\bposter="([^"]+)"/) || [])[1];
    const src = (m[2].match(/<source src="([^"]+)"/) || [])[1];
    if (!label || !poster || !src) continue;
    const description = decodeEntities(label).trim();
    // "Preview: a dog dancing Hip-Hop in Danceify" → "A dog dancing Hip-Hop in Danceify" (any language's prefix).
    const bare = description.replace(/^[^:：]{1,20}[:：]\s*/, '');
    out.push({
      name: bare.charAt(0).toUpperCase() + bare.slice(1),
      description,
      thumbnailUrl: absoluteUrl(page, poster),
      contentUrl: absoluteUrl(page, src),
    });
  }
  return out;
}

function blogItemList(page, ctx) {
  const urls = [];
  for (const m of page.html.matchAll(/<a href="([^"#?]+)"[^>]*\bclass="blog-card"/g)) {
    const url = absoluteUrl(page, m[1]);
    if (ctx.titles.has(url) && !urls.includes(url)) urls.push(url);
  }
  return {
    '@type': 'ItemList',
    itemListElement: urls.map((url, i) => ({ '@type': 'ListItem', position: i + 1, url, name: ctx.titles.get(url) })),
  };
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

  // VideoObjects: "#video" for a style page's hero clip, "#video-1", "#video-2" ... for the
  // labelled preview clips, all listed on the WebPage node's "video". uploadDate is when the clip
  // was first published here (not the page's last edit); a clip already described by a
  // hand-written VideoObject elsewhere on the page is linked by that node's @id, not repeated.
  const upsertVideo = (graph) => {
    const ids = [];
    const hero = stylePage ? videoFor(page) : null;
    const heroIdx = graph.findIndex((n) => n['@type'] === 'VideoObject' && n['@id'] === `${page.url}#video`);
    if (hero) {
      // A clip under PREVIEW_UNDER_SECONDS is named and described as a preview with its own
      // length, not with the page's meta description, which speaks of the app's 10-second videos.
      const style = styleName || page.title;
      const preview = hero.seconds !== null && hero.seconds < PREVIEW_UNDER_SECONDS;
      const node = {
        '@type': 'VideoObject',
        '@id': `${page.url}#video`,
        name: preview ? `${danceOf(style)} preview made with Danceify` : `${style} AI dance video made with Danceify`,
        description: preview
          ? `A ${Math.max(1, Math.round(hero.seconds))}-second preview of ${withArticle(danceOf(style))} made with Danceify, an iPhone app that turns one photo into a 10-second dance video.`
          : page.description,
        thumbnailUrl: [hero.thumbnailUrl],
        contentUrl: hero.contentUrl,
        uploadDate: hero.uploadDate,
        ...(hero.duration ? { duration: hero.duration } : {}),
        inLanguage: lang,
        publisher: { '@id': `${SITE}/#org` },
      };
      if (heroIdx >= 0) graph[heroIdx] = node;
      else graph.push(node);
      ids.push(node['@id']);
    } else if (heroIdx >= 0) graph.splice(heroIdx, 1);

    const elsewhere = new Map(); // contentUrl → @id of a VideoObject in another JSON-LD block
    for (const b of ldBlocks(html)) {
      if (!b.json || Array.isArray(b.json['@graph'])) continue;
      if (b.json['@type'] === 'VideoObject' && b.json.contentUrl) elsewhere.set(b.json.contentUrl, b.json['@id'] || null);
    }
    const clipId = (n) => `${page.url}#video-${n}`;
    const wanted = new Set();
    previewClipsOf(page).forEach((clip, i) => {
      if (elsewhere.has(clip.contentUrl)) {
        if (elsewhere.get(clip.contentUrl)) ids.push(elsewhere.get(clip.contentUrl));
        return;
      }
      const node = {
        '@type': 'VideoObject',
        '@id': clipId(i + 1),
        name: clip.name,
        description: clip.description,
        thumbnailUrl: [clip.thumbnailUrl],
        contentUrl: clip.contentUrl,
        uploadDate: firstShownTime(clip.contentUrl) || page.date,
        publisher: { '@id': `${SITE}/#org` },
      };
      wanted.add(node['@id']);
      const idx = graph.findIndex((n) => n['@id'] === node['@id']);
      if (idx >= 0) graph[idx] = node;
      else graph.push(node);
      ids.push(node['@id']);
    });
    // Drop preview-clip nodes whose clip is gone.
    for (let i = graph.length - 1; i >= 0; i--) {
      const id = graph[i]['@id'];
      if (typeof id === 'string' && id.startsWith(`${page.url}#video-`) && !wanted.has(id)) graph.splice(i, 1);
    }

    const wp = pageNodeOf(graph);
    if (wp) {
      if (ids.length === 1) wp.video = { '@id': ids[0] };
      else if (ids.length > 1) wp.video = ids.map((id) => ({ '@id': id }));
      else delete wp.video;
    }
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
      // The page's own <title> and meta description, so they cannot drift from the page.
      wp.name = page.title;
      if (page.description) wp.description = page.description;
      wp.inLanguage = lang;
      wp.dateModified = page.date;
      // The blog index: its guides, in the order of its cards, under their own titles.
      if (page.rel === 'blog/index.html') wp.mainEntity = blogItemList(page, ctx);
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
function priorityOf(page) {
  if (page.rel === 'index.html') return '1.0';
  if (page.locale !== 'en') return page.key === 'index.html' ? '0.8' : '0.7';
  if (['privacy.html', 'terms.html'].includes(page.rel)) return '0.4';
  if (page.rel === 'support.html') return '0.6';
  if (page.rel.startsWith('blog/')) return '0.7';
  if (page.rel.startsWith(STYLE_DIR)) return '0.8';
  if (page.rel === 'faq.html') return '0.7';
  return '0.9';
}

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
    out.push(`    <priority>${priorityOf(p)}</priority>`);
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

function htmlToText(html) {
  let b = (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [null, html])[1];
  b = b.replace(/<!--[\s\S]*?-->/g, '');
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
  // The facts, the answer pages and the guides (pricing, Android ...) come before the long
  // dance-style essays, so a reader that cuts the file short still gets them. Terms stay out:
  // they list legacy plan prices.
  return [
    ...pick('index.html'),
    ...pick('about/index.html'),
    ...pick('faq.html'),
    ...pick('support.html'),
    ...answers.sort((a, b) => a.rel.localeCompare(b.rel)),
    ...blogPosts(pages),
    ...pick('privacy.html'),
    ...pick(STYLE_DIR + 'index.html'),
    ...styles,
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
function resolveInternal(pageRel, href) {
  let h = href.trim();
  if (!h || /^(#|mailto:|tel:|javascript:|data:)/i.test(h)) return null;
  if (h.startsWith(SITE + '/')) h = h.slice(SITE.length);
  else if (h === SITE) h = '/';
  else if (/^([a-z]+:)?\/\//i.test(h)) return null;
  h = h.replace(/[?#].*$/, '');
  if (!h) return null;
  const base = '/' + path.posix.dirname(pageRel) + '/';
  let p = h.startsWith('/') ? h : path.posix.resolve(base, h);
  if (p.endsWith('/')) p += 'index.html';
  return p;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function check(pages, groups, exclude) {
  const problems = [];
  const drift = [];
  const staleDates = [];
  const exists = (p) => fs.existsSync(path.join(ROOT, p));
  let ldCount = 0;
  let linkCount = 0;
  let skipped = 0;

  for (const p of pages) {
    if (exclude.has(topDir(p.rel))) {
      skipped++;
      continue;
    }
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
    const shown = visibleDates(p.html).pop();
    const edited = shown ? contentDate(p.rel, p.html, true) : null;
    if (edited && edited > shown) staleDates.push(`${p.rel} (text changed ${edited}, page says ${shown})`);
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
      if (!target || !exists(target)) problems.push(`${p.rel}: hreflang ${m[1]} points to ${m[2]}, which does not exist`);
    }
    // internal links, sources, posters and site URLs anywhere in the file (JSON-LD included)
    const seen = new Set();
    const re = /\b(?:href|src|poster)="([^"]*)"|"(https:\/\/danceifyapp\.com\/[^"\s<)]*)"/g;
    while ((m = re.exec(p.html))) {
      const raw = m[1] !== undefined ? m[1] : m[2];
      if (seen.has(raw)) continue;
      seen.add(raw);
      const target = resolveInternal(p.rel, raw);
      if (!target) continue;
      linkCount++;
      if (!exists(target)) problems.push(`${p.rel}: link to ${raw} does not resolve to a file`);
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

  // Generated files: every site URL in them must exist.
  for (const f of ['sitemap.xml', 'llms.txt', 'llms-full.txt', 'feed.xml', 'robots.txt']) {
    if (!exists(f)) {
      problems.push(`${f} is missing`);
      continue;
    }
    const text = read(f);
    const re = /https:\/\/danceifyapp\.com\/[^"'\s<)]*/g;
    let m;
    const seen = new Set();
    while ((m = re.exec(text))) {
      const raw = m[0].replace(/[.,;:]+$/, '');
      if (seen.has(raw)) continue;
      seen.add(raw);
      const target = resolveInternal('index.html', raw);
      if (target && !exists(target)) problems.push(`${f}: ${raw} does not resolve to a file`);
    }
  }
  // Sitemap covers every page.
  if (exists('sitemap.xml')) {
    const sm = read('sitemap.xml');
    for (const p of pages) {
      if (p.rel !== '404.html' && !sm.includes(`<loc>${p.url}</loc>`)) problems.push(`sitemap.xml: ${p.url} is missing`);
    }
  }
  if (!exists('logo.png')) problems.push('logo.png is missing (the Organization schema points to it)');

  const groupsWithTranslations = [...groups.values()].filter((g) => Object.keys(g).length >= 2).length;
  console.log(`check: ${pages.length} pages (${skipped} skipped by --exclude), ${ldCount} JSON-LD blocks, ${linkCount} internal links, ${groups.size} page groups (${groupsWithTranslations} with translations)`);
  const drifted = [...new Set(drift)];
  if (drifted.length) console.log(`  warning: Organization/MobileApplication schema differs from the tool's definition on ${drifted.length} page(s); run the build to rewrite it: ${drifted.join(', ')}`);
  if (staleDates.length) console.log(`  warning: ${staleDates.length} page(s) changed after their visible "Updated"/"Facts current as of" date; update that line if the change matters to readers: ${staleDates.join(', ')}`);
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
  const stepFlags = ['--schema', '--hreflang', '--sitemap', '--llms', '--feed'];
  const only = stepFlags.filter((f) => flags.has(f));
  const run = (f) => only.length === 0 || only.includes(f);

  let pages = listHtml().map(loadPage);
  let groups = buildGroups(pages);

  if (flags.has('--check')) {
    process.exit(check(pages, groups, exclude) ? 0 : 1);
  }

  const changed = [];
  if (run('--schema') || run('--hreflang')) {
    // A pass can change what a page says (new schema from the one definition), which moves the
    // page's date, which the next pass writes into its dateModified: repeat until nothing changes.
    for (let pass = 1; pass <= 3; pass++) {
      const ctx = {
        styleNames: styleNames(),
        titles: new Map(pages.map((p) => [p.url, p.title])),
        appDate: pages.filter((p) => p.locale === 'en').reduce((d, p) => (p.date > d ? p.date : d), '2026-01-01'),
      };
      let wrote = false;
      for (const p of pages) {
        if (p.rel === '404.html') continue;
        const editable = !exclude.has(topDir(p.rel));
        const rssOnly = p.rel === 'blog/index.html'; // the RSS link is wanted even when blog/ is excluded
        if (!editable && !rssOnly) continue;
        let html = p.html;
        if (editable && run('--schema')) html = applySchema({ ...p, html }, ctx);
        if (editable && run('--hreflang')) html = applyHreflang({ ...p, html }, groups.get(p.key) || { [p.locale]: p }, groups.get('index.html'));
        if (!editable && rssOnly && run('--schema') && !/type="application\/rss\+xml"/.test(html)) {
          html = html.replace(/^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m, (m) => m + `<link rel="alternate" type="application/rss+xml" title="Danceify guides" href="${SITE}/feed.xml">\n`);
        }
        if (writeIfChanged(p.rel, html)) {
          wrote = true;
          if (!changed.includes(p.rel)) changed.push(p.rel);
        }
      }
      // Re-read so the next pass and the generated files see the edited pages.
      pages = listHtml().map(loadPage);
      groups = buildGroups(pages);
      if (!wrote) break;
    }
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

main(process.argv.slice(2));
