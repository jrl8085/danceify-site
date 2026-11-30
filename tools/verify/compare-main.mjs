#!/usr/bin/env node
// compare-main.mjs: the plan's regression check against main (REBUILD_PLAN 8.2, with the addendum's additions); lib.mjs
// beside it holds its helpers. Read-only: it reads two site trees and writes only under --out.
//
//   node compare-main.mjs --main <tree of main 82466c6> --branch <tree of the branch> --out <dir>
//        [--site-disk <the live repo folder>] [--wt-disk <the worktree folder>] [--main-label 82466c6] [--branch-label <sha>]
//
// --main / --branch are trees of tracked files (git archive), so what is compared is what GitHub Pages would publish.
// --site-disk / --wt-disk are walked as check-app-data.js's readSiteCppLinks walks a folder (every file but .git and
// node_modules), to show what /check-app would count before and after the launch.
//
// Problems (exit 1): page set, canonicals, hreflang sets, sitemap <loc> set, App Store links (data-event naming
// "appstore", the group's ppid first, the same ppids per page as main), the ppid walk (same ids, none unknown), main's
// data-event names per page, JSON-LD @types main has (HowTo aside), files main serves that the branch lost,
// exact-case resolution of every href/src/poster/srcset/imagesrcset.
// For a read: titles.txt (title, description, h1 old -> new), App Store link counts, added @types, #org/#app
// differences, og:locale, sitemap lastmod, the text diff of all pages (text-diff/), numbers gone from a page.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as L from './lib.mjs';

const MAIN = L.need('--main');
const BR = L.need('--branch');
const OUT = L.need('--out');
const SITE_DISK = L.arg('--site-disk') ? path.resolve(L.arg('--site-disk')) : null;
const WT_DISK = L.arg('--wt-disk') ? path.resolve(L.arg('--wt-disk')) : null;
const ML = L.arg('--main-label', 'main');
const BL = L.arg('--branch-label', 'branch');

const problems = [];
const warnings = []; // live URLs that leave with the launch and are not on the plan's regression list (a call for main)
const notes = [];
const P = (area, msg) => problems.push(`[${area}] ${msg}`);
const W = (area, msg) => warnings.push(`[${area}] ${msg}`);
const N = (area, msg) => notes.push(`[${area}] ${msg}`);

// ---------- pages ----------
const mainPages = L.listPages(MAIN);
const brPages = L.listPages(BR);
const onlyMain = mainPages.filter((p) => !brPages.includes(p));
const onlyBr = brPages.filter((p) => !mainPages.includes(p));
if (mainPages.length !== 93) P('pages', `${ML} has ${mainPages.length} pages, the plan says 93`);
if (brPages.length !== 93) P('pages', `${BL} has ${brPages.length} pages, the plan says 93`);
for (const p of onlyMain) P('pages', `${p} is on ${ML} but not on ${BL}`);
for (const p of onlyBr) P('pages', `${p} is on ${BL} but not on ${ML}`);
const common = mainPages.filter((p) => brPages.includes(p));

function load(root, rel) {
  const html = L.readText(root, rel);
  const doc = L.parseHtml(html);
  const els = L.findAll(doc, () => true, { templates: true });
  const head = els.find((n) => n.tagName === 'head');
  const body = els.find((n) => n.tagName === 'body');
  const linkRel = (n, r) => n.tagName === 'link' && (L.attr(n, 'rel') || '').toLowerCase().split(/\s+/).includes(r);
  const canonical = els.filter((n) => linkRel(n, 'canonical')).map((n) => L.attr(n, 'href'));
  const hreflang = els.filter((n) => linkRel(n, 'alternate') && L.attr(n, 'hreflang') !== null).map((n) => `${L.attr(n, 'hreflang')} ${L.attr(n, 'href')}`);
  const meta = (k, v) => els.filter((n) => n.tagName === 'meta' && (L.attr(n, k) || '').toLowerCase() === v).map((n) => L.attr(n, 'content'));
  const title = els.filter((n) => n.tagName === 'title').map((n) => L.norm(L.textOf(n)));
  const h1 = els.filter((n) => n.tagName === 'h1').map((n) => L.norm(L.textOf(n, { templates: true }).replace(/\n/g, ' ')));
  const events = new Map(); // name -> count
  for (const n of els) {
    const e = L.attr(n, 'data-event');
    if (e !== null) events.set(e, (events.get(e) || 0) + 1);
  }
  const appStoreAnchors = els
    .filter((n) => (n.tagName === 'a' || n.tagName === 'area') && /^(?:https?:)?\/\/apps\.apple\.com\.?(?::\d+)?\//i.test((L.attr(n, 'href') || '').trim()))
    .map((n) => ({ href: L.attr(n, 'href'), event: L.attr(n, 'data-event'), line: n.sourceCodeLocation ? n.sourceCodeLocation.startLine : null }));
  // every App Store URL anywhere in the file, as readSiteCppLinks reads it
  const rawStore = [...html.matchAll(/apps\.apple\.com\/[^"'\s<>)]*/gi)].map((m) => m[0]);
  const ppids = new Set(rawStore.map((u) => (/[?&]ppid=([0-9a-f-]{36})/i.exec(u) || [])[1]).filter(Boolean).map((s) => s.toLowerCase()));
  const ld = L.ldBlocks(doc);
  const types = new Set();
  const nodes = new Map();
  for (const b of ld) for (const n of L.ldNodes(b.json)) {
    for (const t of L.typesOf(n)) types.add(t);
    if (n['@id']) nodes.set(n['@id'], n);
  }
  const bodyText = body ? L.textOf(body, { templates: true }) : '';
  // every local reference a browser fetches or follows
  const refs = [];
  for (const n of els) {
    for (const a of ['href', 'src', 'poster', 'srcset', 'imagesrcset', 'data-src', 'data-srcset']) {
      const v = L.attr(n, a);
      if (v === null) continue;
      const urls = /srcset$/i.test(a) ? v.split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean) : [v];
      for (const u of urls) refs.push({ tag: n.tagName, attr: a, url: u, line: n.sourceCodeLocation ? n.sourceCodeLocation.startLine : null });
    }
  }
  return {
    rel, html, doc, head, body, canonical, hreflang, title, h1, events, appStoreAnchors, rawStore, ppids, ld, types, nodes, bodyText, refs,
    description: meta('name', 'description'),
    ogLocale: meta('property', 'og:locale'),
    ogAlt: meta('property', 'og:locale:alternate').sort(),
    robots: meta('name', 'robots'),
  };
}

const M = new Map(mainPages.map((r) => [r, load(MAIN, r)]));
const B = new Map(brPages.map((r) => [r, load(BR, r)]));

// ---------- URLs and canonicals ----------
let canonSame = 0;
for (const r of common) {
  const m = M.get(r), b = B.get(r);
  const url = L.SITE + L.urlPathOf(r);
  if (b.canonical.length > 1) P('canonical', `${r}: ${b.canonical.length} canonical links on ${BL}`);
  if (JSON.stringify(m.canonical) !== JSON.stringify(b.canonical)) P('canonical', `${r}: canonical ${JSON.stringify(m.canonical)} on ${ML}, ${JSON.stringify(b.canonical)} on ${BL}`);
  else canonSame++;
  if (r !== '404.html' && b.canonical[0] !== url) P('canonical', `${r}: canonical ${b.canonical[0]} is not the page's own URL ${url}`);
}

// ---------- hreflang ----------
let hrefSame = 0;
const groupsOf = (pages) => {
  const g = new Set();
  for (const [r, p] of pages) if (p.hreflang.length) g.add(p.hreflang.slice().sort().join(' | '));
  return g;
};
for (const r of common) {
  const a = M.get(r).hreflang.slice().sort(), b = B.get(r).hreflang.slice().sort();
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    const lost = a.filter((x) => !b.includes(x)), gained = b.filter((x) => !a.includes(x));
    P('hreflang', `${r}: hreflang differs; lost ${JSON.stringify(lost)}, gained ${JSON.stringify(gained)}`);
  } else hrefSame++;
  if (JSON.stringify(M.get(r).ogAlt) !== JSON.stringify(B.get(r).ogAlt) || JSON.stringify(M.get(r).ogLocale) !== JSON.stringify(B.get(r).ogLocale)) N('og:locale', `${r}: og:locale ${JSON.stringify(M.get(r).ogLocale)} +${M.get(r).ogAlt.length} alternates -> ${JSON.stringify(B.get(r).ogLocale)} +${B.get(r).ogAlt.length}`);
}
// reciprocity on the branch: every alternate a page names names it back
const byUrl = new Map(brPages.map((r) => [L.SITE + L.urlPathOf(r), B.get(r)]));
let recipBad = 0;
for (const [r, p] of B) {
  const self = L.SITE + L.urlPathOf(r);
  for (const h of p.hreflang) {
    const href = h.split(' ')[1];
    const t = byUrl.get(href);
    if (!t) {
      P('hreflang', `${r}: hreflang target ${href} is not a page of ${BL}`);
      recipBad++;
    } else if (!t.hreflang.some((x) => x.split(' ')[1] === self)) {
      P('hreflang', `${r}: ${href} does not link back to ${self}`);
      recipBad++;
    }
  }
}
const mGroups = groupsOf(M), bGroups = groupsOf(B);
const groupSame = mGroups.size === bGroups.size && [...mGroups].every((g) => bGroups.has(g));
if (!groupSame) P('hreflang', `hreflang groups differ: ${ML} ${mGroups.size}, ${BL} ${bGroups.size}`);

// ---------- sitemap ----------
function sitemap(root) {
  const xml = L.readText(root, 'sitemap.xml');
  const urls = new Map();
  for (const u of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = (u[1].match(/<loc>([^<]*)<\/loc>/) || [])[1];
    const lastmod = (u[1].match(/<lastmod>([^<]*)<\/lastmod>/) || [])[1] || null;
    const alts = [...u[1].matchAll(/<xhtml:link\s+rel="alternate"\s+hreflang="([^"]*)"\s+href="([^"]*)"\s*\/?>/g)].map((x) => `${x[1]} ${x[2]}`).sort();
    urls.set(loc, { lastmod, alts });
  }
  return urls;
}
const smM = sitemap(MAIN), smB = sitemap(BR);
const locOnlyM = [...smM.keys()].filter((k) => !smB.has(k));
const locOnlyB = [...smB.keys()].filter((k) => !smM.has(k));
if (smM.size !== 92) P('sitemap', `${ML} sitemap has ${smM.size} <loc>, the plan says 92`);
if (smB.size !== 92) P('sitemap', `${BL} sitemap has ${smB.size} <loc>, the plan says 92`);
for (const k of locOnlyM) P('sitemap', `${k} is in ${ML}'s sitemap but not in ${BL}'s`);
for (const k of locOnlyB) P('sitemap', `${k} is in ${BL}'s sitemap but not in ${ML}'s`);
const lastmodChanges = [];
for (const [k, v] of smM) {
  const b = smB.get(k);
  if (!b) continue;
  if (JSON.stringify(v.alts) !== JSON.stringify(b.alts)) P('sitemap', `${k}: xhtml:link alternates differ (${v.alts.length} -> ${b.alts.length})`);
  if (v.lastmod !== b.lastmod) lastmodChanges.push(`${k}: ${v.lastmod} -> ${b.lastmod}`);
}
// every page but 404 is in the branch sitemap
for (const r of brPages) if (r !== '404.html' && !smB.has(L.SITE + L.urlPathOf(r))) P('sitemap', `${r} is not in ${BL}'s sitemap`);

// ---------- App Store links ----------
let anchorsM = 0, anchorsB = 0, anchorsNoEvent = 0, anchorsBadPpid = 0;
const storeCounts = [];
for (const r of brPages) {
  const b = B.get(r);
  const want = L.ppidFor(r);
  for (const a of b.appStoreAnchors) {
    anchorsB++;
    const href = L.decodeEntities(a.href.trim());
    if (!a.event || !/appstore/.test(a.event)) {
      anchorsNoEvent++;
      P('appstore', `${r}:${a.line}: App Store link ${href} has data-event ${JSON.stringify(a.event)} (no "appstore")`);
    }
    const got = (/[?&]ppid=([0-9a-f-]{36})/i.exec(href) || [])[1];
    if (want && !href.startsWith(`https://apps.apple.com/app/id6760788471?ppid=${want}`)) {
      anchorsBadPpid++;
      P('appstore', `${r}:${a.line}: App Store link ${href} lacks ppid=${want} as its first parameter`);
    }
    if (!want && got) {
      anchorsBadPpid++;
      P('appstore', `${r}:${a.line}: App Store link ${href} carries ppid ${got} on a page outside the dog, cat and baby groups`);
    }
    if (!/^https:\/\/apps\.apple\.com\/app\/id6760788471(?:\?ppid=[0-9a-f-]{36})?$/.test(href)) N('appstore', `${r}:${a.line}: App Store link of another shape: ${href}`);
  }
  const m = M.get(r);
  if (m) {
    anchorsM += m.appStoreAnchors.length;
    storeCounts.push(`${r}: ${m.appStoreAnchors.length} -> ${b.appStoreAnchors.length}`);
    const pm = [...m.ppids].sort().join(','), pb = [...b.ppids].sort().join(',');
    if (pm !== pb) P('appstore', `${r}: ppids ${pm || '(none)'} on ${ML}, ${pb || '(none)'} on ${BL}`);
    if (b.appStoreAnchors.length < m.appStoreAnchors.length) N('appstore', `${r}: fewer App Store links (${m.appStoreAnchors.length} -> ${b.appStoreAnchors.length})`);
  }
}

// ---------- data-event names ----------
const allM = new Map(), allB = new Map();
for (const [r, p] of M) for (const [e] of p.events) allM.set(e, (allM.get(e) || new Set()).add(r));
for (const [r, p] of B) for (const [e] of p.events) allB.set(e, (allB.get(e) || new Set()).add(r));
const mainNonStore = [...allM.keys()].filter((e) => !/appstore/.test(e));
const mainStore = [...allM.keys()].filter((e) => /appstore/.test(e));
const lostSite = [...allM.keys()].filter((e) => !allB.has(e));
for (const e of lostSite) P('data-event', `${e} (on ${ML}: ${[...allM.get(e)].join(', ')}) is on no ${BL} page`);
const movedPerPage = [];
for (const r of common) {
  const m = M.get(r), b = B.get(r);
  for (const [e] of m.events) {
    if (b.events.has(e)) continue;
    if (allB.has(e)) movedPerPage.push(`${r}: ${e} -> now on ${[...allB.get(e)].join(', ')}`);
    else P('data-event', `${r}: ${e} is gone from this page (and from the site)`);
  }
}
for (const x of movedPerPage) P('data-event', `${x} (gone from this page)`);
const prefixes = (set) => [...new Set([...set].map((e) => (e.match(/^(de|es|fr|it|ja|ko|ptbr|pt_br|pt-br)_/) || [, 'en'])[1]))].sort();

// ---------- the ppid walk (check-app-data.js readSiteCppLinks, written again) ----------
function cppWalk(root) {
  const out = { root, files: 0, appStoreLinks: 0, withPpid: 0, byPpid: {} };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && /\.(html?|xml|txt|md|js|json|css)$/i.test(e.name) && fs.statSync(p).size < 5e6) {
        out.files++;
        const rel = path.relative(root, p);
        const text = fs.readFileSync(p, 'utf8');
        for (const m of text.matchAll(/apps\.apple\.com\/[^"'\s<>)]*/gi)) {
          out.appStoreLinks++;
          const pp = /[?&]ppid=([0-9a-f-]{36})/i.exec(m[0]);
          if (!pp) continue;
          out.withPpid++;
          const id = pp[1].toLowerCase();
          const b = (out.byPpid[id] = out.byPpid[id] || { links: 0, files: [] });
          b.links++;
          if (!b.files.includes(rel)) b.files.push(rel);
        }
      }
    }
  };
  walk(root);
  return out;
}
const walks = { mainTree: cppWalk(MAIN), branchTree: cppWalk(BR) };
if (SITE_DISK) walks.siteDisk = cppWalk(SITE_DISK);
if (WT_DISK) walks.wtDisk = cppWalk(WT_DISK);
const idsOf = (w) => Object.keys(w.byPpid).sort();
const idsMain = idsOf(walks.mainTree);
for (const [k, w] of Object.entries(walks)) {
  const ids = idsOf(w);
  const unknown = ids.filter((i) => !L.CPP_PAGES[i]);
  for (const i of unknown) P('ppid-walk', `${k} (${w.root}): unknown ppid ${i} in ${w.byPpid[i].files.slice(0, 5).join(', ')}`);
  if (k !== 'mainTree' && k !== 'siteDisk' && ids.join() !== idsMain.join()) P('ppid-walk', `${k}: ids ${ids.join(', ')} differ from ${ML}'s ${idsMain.join(', ')}`);
}
// the files outside the 93 pages that carry a ppid on the branch tree (would /check-app count them?)
const ppidFilesNotPages = {};
for (const [id, b] of Object.entries(walks.branchTree.byPpid)) ppidFilesNotPages[id] = b.files.filter((f) => !f.endsWith('.html') || !brPages.includes(f));

// ---------- JSON-LD @types and the generated nodes ----------
let typesMissing = 0;
const typeNotes = [];
const nodeDiffs = [];
for (const r of common) {
  const m = M.get(r), b = B.get(r);
  for (const blk of b.ld) if (blk.error) P('json-ld', `${r}:${blk.line}: JSON-LD does not parse (${blk.error})`);
  const missing = [...m.types].filter((t) => t !== 'HowTo' && !b.types.has(t));
  const added = [...b.types].filter((t) => !m.types.has(t));
  if (missing.length) {
    typesMissing++;
    P('json-ld', `${r}: @type ${missing.join(', ')} on ${ML}, not on ${BL}`);
  }
  if (added.length || m.types.has('HowTo')) typeNotes.push(`${r}: ${added.length ? `adds ${added.join(', ')}` : ''}${m.types.has('HowTo') ? `${added.length ? '; ' : ''}drops HowTo` : ''}`);
  for (const id of [`${L.SITE}/#org`, `${L.SITE}/#app`]) {
    const a = m.nodes.get(id), c = b.nodes.get(id);
    if (!a && !c) continue;
    if (!a || !c) {
      nodeDiffs.push(`${r}: ${id} ${a ? 'missing on ' + BL : 'new on ' + BL}`);
      continue;
    }
    const keys = [...new Set([...Object.keys(a), ...Object.keys(c)])].filter((k) => k !== 'dateModified' && JSON.stringify(a[k]) !== JSON.stringify(c[k]));
    if (keys.length) nodeDiffs.push(`${r}: ${id.slice(L.SITE.length + 1)} differs in ${keys.join(', ')}`);
  }
}
// the Jingle Bells page's VideoObject (addendum: carry it)
{
  const jb = B.get('jingle-bells-dog-cat-dance/index.html');
  if (!jb || !jb.types.has('VideoObject')) P('json-ld', 'jingle-bells-dog-cat-dance/index.html: no VideoObject on the branch (the addendum: carry it)');
}
// one example of each kind of #org/#app difference, with the values
const nodeExample = {};
for (const r of common) {
  for (const id of [`${L.SITE}/#org`, `${L.SITE}/#app`]) {
    const a = M.get(r).nodes.get(id), c = B.get(r).nodes.get(id);
    if (!a || !c) continue;
    for (const k of new Set([...Object.keys(a), ...Object.keys(c)])) {
      if (k === 'dateModified' || JSON.stringify(a[k]) === JSON.stringify(c[k])) continue;
      const key = `${id.slice(L.SITE.length + 1)}.${k}`;
      if (!nodeExample[key]) nodeExample[key] = { page: r, main: a[k], branch: c[k], pages: 0 };
      nodeExample[key].pages++;
    }
  }
}

// ---------- files main serves that the branch lost ----------
function treeFiles(root) {
  const out = [];
  (function w(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) w(p);
      else out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  })(root);
  return out;
}
const filesM = treeFiles(MAIN), filesB = new Set(treeFiles(BR));
const lostFiles = filesM.filter((f) => !filesB.has(f));
for (const f of lostFiles) W('files', `${f} is served by ${ML} and is not on ${BL}: its URL answers 404 after the launch`);

// ---------- exact-case resolution of every local reference ----------
const SITE_ORIGIN = /^(?:https?:)?\/\/(?:www\.)?danceifyapp\.com\.?(?::(?:443|80))?(?=[/?#]|$)/i;
let refCount = 0, refBad = 0;
for (const [r, p] of B) {
  for (const x of p.refs) {
    let h = L.decodeEntities(x.url.trim());
    if (!h || /^(#|mailto:|tel:|javascript:|data:|sms:)/i.test(h)) continue;
    const s = h.match(SITE_ORIGIN);
    if (s) h = h.slice(s[0].length) || '/';
    else if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(h)) continue; // another host
    h = h.replace(/[?#].*$/, '');
    if (!h) continue;
    let t = path.posix.resolve('/' + path.posix.dirname(r) + '/', h);
    if (h.endsWith('/') && !t.endsWith('/')) t += '/';
    if (t.endsWith('/')) t += 'index.html';
    refCount++;
    if (t.split('/').some((seg) => seg.startsWith('.') || seg === 'shots' || seg === 'node_modules') || !L.existsExact(BR, t)) {
      // a folder link resolves to its index.html
      if (L.existsExact(BR, t.replace(/\/?$/, '/index.html'))) continue;
      refBad++;
      P('refs', `${r}:${x.line}: <${x.tag} ${x.attr}="${x.url}"> does not resolve letter for letter to a tracked file`);
    }
  }
}

// ---------- titles, descriptions, h1s ----------
const T = [];
let tChanged = 0, dChanged = 0, hChanged = 0;
for (const r of common) {
  const m = M.get(r), b = B.get(r);
  const line = (k, a, c) => {
    const same = JSON.stringify(a) === JSON.stringify(c);
    const fmt = (v) => (v.length === 0 ? '(none)' : v.length === 1 ? v[0] : v.map((x, i) => `[${i + 1}] ${x}`).join('  '));
    return same ? `  ${k.padEnd(5)} same: ${fmt(a)}` : `  ${k.padEnd(5)} old:  ${fmt(a)}\n  ${''.padEnd(5)} new:  ${fmt(c)}`;
  };
  const tc = JSON.stringify(m.title) !== JSON.stringify(b.title);
  const dc = JSON.stringify(m.description) !== JSON.stringify(b.description);
  const hc = JSON.stringify(m.h1) !== JSON.stringify(b.h1);
  tChanged += tc;
  dChanged += dc;
  hChanged += hc;
  T.push(`== ${L.urlPathOf(r)}  (${r})${tc || dc || hc ? '' : '  [unchanged]'}`);
  T.push(line('title', m.title, b.title));
  T.push(line('desc', m.description, b.description));
  T.push(line('h1', m.h1, b.h1));
  if (b.title[0] && b.title[0].length > 65) T.push(`  note: the new title is ${b.title[0].length} characters`);
  if (b.h1.length !== 1) T.push(`  note: ${b.h1.length} h1 elements on ${BL}`);
  T.push('');
}
const titlesHead = [
  `titles.txt: title, meta description and h1 of every page, ${ML} (old) -> ${BL} (new). Written by compare-main.mjs.`,
  `${common.length} pages; titles changed on ${tChanged}, descriptions on ${dChanged}, h1s on ${hChanged}.`,
  '',
];
L.writeOut(OUT, 'titles.txt', titlesHead.concat(T).join('\n'));

// ---------- the text of every page, main -> branch ----------
const siteSentB = new Map(); // normalized sentence -> pages
for (const [r, p] of B) for (const s of L.sentences(p.bodyText)) {
  const k = s.toLowerCase();
  if (!siteSentB.has(k)) siteSentB.set(k, new Set());
  siteSentB.get(k).add(r);
}
const brAllText = L.norm([...B.values()].map((p) => p.bodyText).join('\n')).toLowerCase();
const textRows = [];
const numberGaps = [];
fs.mkdirSync(path.join(OUT, 'text-diff'), { recursive: true });
for (const r of common) {
  const ms = [...new Set(L.sentences(M.get(r).bodyText))];
  const bs = new Set(L.sentences(B.get(r).bodyText).map((s) => s.toLowerCase()));
  const bText = L.norm(B.get(r).bodyText).toLowerCase();
  const dropped = ms.filter((s) => !bs.has(s.toLowerCase()) && !bText.includes(s.toLowerCase()));
  const elsewhere = dropped.filter((s) => siteSentB.has(s.toLowerCase()) || brAllText.includes(s.toLowerCase()));
  const gone = dropped.filter((s) => !elsewhere.includes(s));
  const added = [...new Set(L.sentences(B.get(r).bodyText))].filter((s) => !L.norm(M.get(r).bodyText).toLowerCase().includes(s.toLowerCase()));
  textRows.push({ page: r, main: ms.length, kept: ms.length - dropped.length, droppedHere: dropped.length, goneFromSite: gone.length, added: added.length });
  // numbers on main's page that the branch page no longer has anywhere
  const numsM = new Map();
  for (const s of ms) for (const n of s.match(/\d[\d.,]*\d|\d/g) || []) if (!numsM.has(n)) numsM.set(n, s);
  const bDigits = ` ${bText} `;
  const missingNums = [...numsM].filter(([n]) => !new RegExp(`(^|[^\\d.,])${n.replace(/[.,]/g, (c) => '\\' + c)}([^\\d]|$)`).test(bDigits));
  if (missingNums.length) numberGaps.push({ page: r, missing: missingNums.map(([n, s]) => ({ n, in: s.slice(0, 200) })) });
  const f = [`${r}: ${ML} ${ms.length} sentences, ${ms.length - dropped.length} kept word for word on this page, ${dropped.length} not on this page (${elsewhere.length} of them elsewhere on ${BL}, ${gone.length} on no ${BL} page), ${added.length} new.`, ''];
  f.push(`-- on no ${BL} page (${gone.length}):`, ...gone.map((s) => `  - ${s}`), '');
  f.push(`-- moved to another ${BL} page (${elsewhere.length}):`, ...elsewhere.map((s) => `  ~ ${s}  [${[...(siteSentB.get(s.toLowerCase()) || [])].slice(0, 3).join(', ')}]`), '');
  f.push(`-- new on ${BL} (${added.length}):`, ...added.map((s) => `  + ${s}`), '');
  L.writeOut(path.join(OUT, 'text-diff'), r.replace(/\//g, '__') + '.txt', f.join('\n'));
}

// ---------- date lines on the locale pages (main's dates a reader sees, not on the branch page any more) ----------
{
  const MON = '(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|June|July|October|December|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|gennaio|febbraio|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|dicembre|janeiro|fevereiro|março|junho|julho|setembro|outubro|novembro|dezembro)';
  const tokRe = new RegExp(`\\d{1,2}\\.?\\s${MON}\\s\\d{4}|${MON}\\s\\d{1,2},\\s\\d{4}|\\d{1,2}\\sde\\s${MON}\\sde\\s\\d{4}|\\d{4}年\\d{1,2}月\\d{1,2}日|\\d{4}년\\s?\\d{1,2}월\\s?\\d{1,2}일`, 'g');
  const toks = (t) => new Set((L.norm(t).match(tokRe) || []).map((x) => x.replace(/\s+/g, ' ')));
  for (const r of common) {
    if (L.localeOf(r).locale === 'en') continue;
    const a = toks(M.get(r).bodyText), b = toks(B.get(r).bodyText);
    const miss = [...a].filter((x) => !b.has(x));
    if (miss.length) W('dates', `${r}: ${ML} says ${[...a].join(' | ')}; ${BL} has ${[...b].join(' | ') || 'no date'} (gone: ${miss.join(' | ')})`);
  }
}

// ---------- report ----------
const result = {
  main: { label: ML, root: MAIN, pages: mainPages.length },
  branch: { label: BL, root: BR, pages: brPages.length },
  pages: { common: common.length, onlyMain, onlyBranch: onlyBr },
  canonicals: { same: canonSame, of: common.length },
  hreflang: { samePages: hrefSame, of: common.length, groupsMain: mGroups.size, groupsBranch: bGroups.size, groupsSame: groupSame, reciprocityProblems: recipBad, pagesWithHreflangBranch: [...B.values()].filter((p) => p.hreflang.length).length },
  sitemap: { locMain: smM.size, locBranch: smB.size, onlyMain: locOnlyM, onlyBranch: locOnlyB, lastmodChanges },
  appStore: { anchorsMain: anchorsM, anchorsBranch: anchorsB, noAppstoreEvent: anchorsNoEvent, badPpid: anchorsBadPpid, perPage: storeCounts },
  dataEvents: { mainDistinct: allM.size, mainNonAppstore: mainNonStore.length, mainAppstore: mainStore.length, branchDistinct: allB.size, lostFromSite: lostSite, movedOffPage: movedPerPage, prefixesMain: prefixes(allM.keys()), prefixesBranch: prefixes(allB.keys()), jinglebellsStyleClick: allB.has('style_click_jinglebells'), jaNames: [...allB.keys()].filter((e) => e.startsWith('ja_')).length, ptbrNames: [...allB.keys()].filter((e) => e.startsWith('ptbr_')).length },
  ppidWalk: Object.fromEntries(Object.entries(walks).map(([k, w]) => [k, { root: w.root, files: w.files, appStoreLinks: w.appStoreLinks, withPpid: w.withPpid, byPpid: Object.fromEntries(Object.entries(w.byPpid).map(([id, b]) => [id, { page: L.CPP_PAGES[id] || 'UNKNOWN', links: b.links, files: b.files.length, someFiles: b.files.slice(0, 6) }])) }])),
  ppidFilesNotPagesOnBranch: ppidFilesNotPages,
  jsonLd: { pagesMissingTypes: typesMissing, typeNotes, nodeDiffs: nodeDiffs.length, nodeExample },
  files: { mainFiles: filesM.length, branchFiles: filesB.size, lostFiles },
  refs: { checked: refCount, unresolved: refBad },
  titles: { changedTitles: tChanged, changedDescriptions: dChanged, changedH1: hChanged },
  text: { rows: textRows, pagesWithSentencesGoneFromSite: textRows.filter((x) => x.goneFromSite).length, numberGaps },
  problems,
  warnings,
  notes,
};
L.writeOut(OUT, 'compare-main.json', result);
const S = [];
S.push(`compare-main: ${ML} (${MAIN}) vs ${BL} (${BR})`);
S.push(`pages ${mainPages.length} / ${brPages.length}, common ${common.length}; canonicals same ${canonSame}/${common.length}; hreflang same ${hrefSame}/${common.length}, groups ${mGroups.size}/${bGroups.size} (${groupSame ? 'same' : 'DIFFERENT'}), reciprocity problems ${recipBad}`);
S.push(`sitemap <loc> ${smM.size} / ${smB.size}, only on ${ML}: ${locOnlyM.length}, only on ${BL}: ${locOnlyB.length}; lastmod changed on ${lastmodChanges.length}`);
S.push(`App Store <a>: ${anchorsM} -> ${anchorsB}; without an "appstore" data-event: ${anchorsNoEvent}; wrong/missing ppid: ${anchorsBadPpid}`);
S.push(`data-event names: ${ML} ${allM.size} distinct (${mainNonStore.length} non-appstore + ${mainStore.length} appstore), ${BL} ${allB.size}; lost from the site: ${lostSite.length}; moved off their page: ${movedPerPage.length}; style_click_jinglebells ${allB.has('style_click_jinglebells') ? 'present' : 'MISSING'}; ja_ names ${result.dataEvents.jaNames}; ptbr_ names ${result.dataEvents.ptbrNames}`);
for (const [k, w] of Object.entries(walks)) S.push(`ppid walk ${k}: ${w.files} files, ${w.appStoreLinks} App Store URLs, ${w.withPpid} with a ppid; ids ${Object.entries(w.byPpid).map(([id, b]) => `${id.slice(0, 8)} (${L.CPP_PAGES[id] ? L.CPP_PAGES[id].split(' (')[0] : 'UNKNOWN'}) ${b.links}`).join(', ')}`);
S.push(`JSON-LD: pages missing a ${ML} @type (HowTo aside): ${typesMissing}; pages adding types or dropping HowTo: ${typeNotes.length}; #org/#app differences on ${nodeDiffs.length} page-nodes, keys: ${Object.entries(nodeExample).map(([k, v]) => `${k} (${v.pages})`).join(', ') || 'none'}`);
S.push(`files ${ML} serves that ${BL} lost: ${lostFiles.length}`);
S.push(`local references (href/src/poster/srcset/imagesrcset/data-src) checked letter for letter against ${BL}'s tracked files: ${refCount}, unresolved ${refBad}`);
S.push(`titles changed ${tChanged}, descriptions ${dChanged}, h1s ${hChanged} (titles.txt)`);
S.push(`text: ${textRows.reduce((a, x) => a + x.main, 0)} ${ML} sentences; not on their own page any more: ${textRows.reduce((a, x) => a + x.droppedHere, 0)}; on no ${BL} page: ${textRows.reduce((a, x) => a + x.goneFromSite, 0)} (on ${result.text.pagesWithSentencesGoneFromSite} pages); pages where a number of ${ML}'s page is gone: ${numberGaps.length}`);
S.push('');
S.push(`PROBLEMS (${problems.length}):`);
for (const p of problems) S.push(`  ${p}`);
S.push('');
S.push(`WARNINGS (${warnings.length}): outside the plan's list, for main to decide`);
for (const w of warnings) S.push(`  ${w}`);
S.push('');
S.push(`NOTES (${notes.length}):`);
for (const n of notes) S.push(`  ${n}`);
L.writeOut(OUT, 'compare-main.txt', S.join('\n'));
console.log(S.slice(0, 13).join('\n'));
console.log(problems.length ? `compare-main: ${problems.length} problem(s)` : `compare-main: OK (no problem; ${warnings.length} warning(s))`);
process.exit(problems.length ? 1 : 0);
