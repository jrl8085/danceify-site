// verify6/lib.mjs: shared helpers for the phase-6 structure checks (read-only; parse5 from verify6/deps).
// Every script here takes its folders as arguments and writes only under the --out folder it is given.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(new URL(import.meta.url).pathname);
export const DEPS = process.env.VERIFY6_DEPS || path.join(HERE, 'deps');
const parse5 = await import(pathToFileURL(path.join(DEPS, 'node_modules/parse5/dist/index.js')).href);

export const SITE = 'https://danceifyapp.com';
export const LOCALE_DIRS = ['de', 'fr', 'it', 'es', 'pt-br', 'ko', 'ja'];
// The custom product pages App Store Connect has (scripts/check-app-data.js ADS_PAGE_PLAN + CPP_ID), by role.
export const CPP_PAGES = {
  '62c33d7c-42c2-4469-a736-dd0a20d62853': 'Baby Dance',
  '66df02bb-1e19-46f8-94c3-ccd75db0a0ba': 'Cat Dance',
  'e469aafb-fad4-4900-8a77-be2cad3612e7': 'Danceify - AI Dance Videos (pet; the locale dog pages)',
  '005b44d8-6aa0-43fa-9033-7176d005b4b1': 'Dog Dance (the English dog page)',
  '257caca0-7bf6-4673-abdb-e957be3b86bb': 'People Dance',
};
// The ppid each page group must carry on every App Store link (plan 5.2 #8, Appendix B).
export function ppidFor(rel) {
  const { locale, key } = localeOf(rel);
  if (key === 'make-my-dog-dance-video/index.html') return locale === 'en' ? '005b44d8-6aa0-43fa-9033-7176d005b4b1' : 'e469aafb-fad4-4900-8a77-be2cad3612e7';
  if (key === 'ai-cat-dance/index.html') return '66df02bb-1e19-46f8-94c3-ccd75db0a0ba';
  if (key === 'dancing-baby-video/index.html') return '62c33d7c-42c2-4469-a736-dd0a20d62853';
  return null;
}

export function arg(name, dflt) {
  const i = process.argv.indexOf(name);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}
export function need(name) {
  const v = arg(name);
  if (!v) {
    console.error(`missing ${name}`);
    process.exit(2);
  }
  return path.resolve(v);
}

// The pages: every .html outside node_modules, tools, videos, assets, media, shots and dot-folders
// (the same rule as tools/build-site-meta.js listHtml, written again here).
const SKIP = new Set(['node_modules', 'tools', 'videos', 'assets', 'media', 'shots']);
export function listPages(root) {
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !SKIP.has(e.name)) walk(path.join(dir, e.name));
      } else if (e.isFile() && e.name.endsWith('.html')) out.push(path.relative(root, path.join(dir, e.name)).split(path.sep).join('/'));
    }
  })(root);
  return out.sort();
}

export function urlPathOf(rel) {
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}
export function localeOf(rel) {
  const first = rel.split('/')[0];
  if (LOCALE_DIRS.includes(first)) return { locale: first, key: rel.slice(first.length + 1) };
  return { locale: 'en', key: rel };
}

export function parseHtml(html) {
  return parse5.parse(html, { sourceCodeLocationInfo: true });
}

export function attr(el, name) {
  if (!el || !el.attrs) return null;
  const a = el.attrs.find((x) => x.name === name);
  return a ? a.value : null;
}

// Depth-first over elements (template content included when asked).
export function walk(node, fn, opts = {}) {
  const stack = [node];
  while (stack.length) {
    const n = stack.pop();
    if (n.tagName) fn(n);
    let kids = n.childNodes || [];
    if (opts.templates && n.tagName === 'template' && n.content) kids = n.content.childNodes || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
}
export function findAll(node, pred, opts) {
  const out = [];
  walk(node, (n) => {
    if (pred(n)) out.push(n);
  }, opts);
  return out;
}
export function first(node, pred) {
  return findAll(node, pred)[0] || null;
}

const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul', 'option', 'caption', 'picture', 'video', 'label', 'button']);
const NO_TEXT = new Set(['script', 'style', 'template', 'noscript', 'svg', 'head']);

// Text of a node, block boundaries as newlines. opts.visibleOnly: skip [hidden], [aria-hidden=true] subtrees and
// elements with an inline display:none / visibility:hidden (the static half of "visible"; the browser half is separate).
export function textOf(node, opts = {}) {
  let out = '';
  (function rec(n) {
    if (n.nodeName === '#text') {
      out += n.value;
      return;
    }
    if (n.nodeName === '#comment') return;
    if (n.tagName === 'template') {
      if (opts.templates && n.content) for (const c of n.content.childNodes || []) rec(c);
      return;
    }
    if (n.tagName && NO_TEXT.has(n.tagName)) return;
    if (n.tagName && opts.visibleOnly) {
      if (attr(n, 'hidden') !== null || attr(n, 'aria-hidden') === 'true') return;
      const st = (attr(n, 'style') || '').replace(/\s+/g, '');
      if (/display:none|visibility:hidden/i.test(st)) return;
    }
    if (n.tagName && opts.skip && opts.skip(n)) return;
    const block = n.tagName && BLOCK.has(n.tagName);
    if (block) out += '\n';
    for (const c of n.childNodes || []) rec(c);
    if (block) out += '\n';
  })(node);
  return out;
}

export function norm(s) {
  return String(s)
    .normalize('NFKC')
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[‐-―]/g, '-')
    .replace(/[\s  ​]+/g, ' ')
    .trim();
}

export function sentences(text) {
  const out = [];
  for (const line of String(text).split(/\n+/)) {
    const l = norm(line);
    if (!l) continue;
    // split after . ! ? (followed by space) and after the CJK stops
    for (const s of l.split(/(?<=[.!?])\s+(?=[^a-z0-9])|(?<=[。！？])/u)) {
      const t = s.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

export function ldBlocks(doc) {
  const out = [];
  for (const s of findAll(doc, (n) => n.tagName === 'script' && (attr(n, 'type') || '').toLowerCase() === 'application/ld+json')) {
    const raw = (s.childNodes || []).map((c) => c.value || '').join('');
    let json = null;
    let error = null;
    try {
      json = JSON.parse(raw);
    } catch (e) {
      error = e.message;
    }
    out.push({ raw, json, error, line: s.sourceCodeLocation ? s.sourceCodeLocation.startLine : null });
  }
  return out;
}
export function ldNodes(json) {
  if (!json) return [];
  if (Array.isArray(json)) return json.flatMap(ldNodes);
  return Array.isArray(json['@graph']) ? json['@graph'] : [json];
}
export function typesOf(node) {
  return [].concat(node['@type'] || []).map(String);
}

export function readText(root, rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

// A file exists only when every segment of its path is a directory entry letter for letter (GitHub Pages is
// case-sensitive, APFS is not).
const dirCache = new Map();
export function existsExact(root, rel) {
  let parts;
  try {
    parts = decodeURI(rel).replace(/^\/+/, '').split('/').filter(Boolean);
  } catch {
    return false;
  }
  let dir = root;
  for (const part of parts) {
    if (!dirCache.has(dir)) {
      try {
        dirCache.set(dir, new Set(fs.readdirSync(dir)));
      } catch {
        dirCache.set(dir, new Set());
      }
    }
    if (!dirCache.get(dir).has(part)) return false;
    dir = path.join(dir, part);
  }
  return parts.length > 0;
}

export function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

export function writeOut(dir, name, content) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content, null, 1));
}
