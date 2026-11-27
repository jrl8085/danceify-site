// tools/media/probe.mjs: every video and poster the pages use, and (with --media) every file under media/ and videos/.
//
//   node tools/media/probe.mjs [--root .] [--media] [--json <file>]
//
// Pages: each <video> on every page (the working folders, tools, assets, media and videos left out): its poster and each
// <source src> (or src) must exist letter for letter (GitHub Pages is case-sensitive), be H.264 with yuv420p, and the
// poster's ratio must match the video's (1% tolerance). --media: every .mp4 under media/ and videos/ is probed the same
// way (a clip no page uses is listed, not failed: the 9 watermarked /videos are kept until a later deploy), every still
// under media/ has its .jpg, .webp and .avif of one size, and every path in tools/media/manifest.json exists.
// Needs ffprobe. Exit 1 on any FAIL.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(arg('--root', '.'));
const MEDIA = process.argv.includes('--media');
const SKIP = new Set(['.git', 'node_modules', 'tools', 'assets', 'media', 'videos', 'shots', '.taste-skill', '.work']);
const fails = [], notes = [];
const fail = (m) => fails.push(m), note = (m) => notes.push(m);

function walk(dir, pick, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') && e.name !== '.') { if (dir === ROOT) continue; }
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!(dir === ROOT && SKIP.has(e.name)) && !e.name.startsWith('.')) walk(p, pick, out); }
    else if (pick(e.name)) out.push(p);
  }
  return out;
}

// exact-case existence: each segment against its folder's listing
function existsExact(abs) {
  const rel = path.relative(ROOT, abs);
  if (rel.startsWith('..')) return false;
  let cur = ROOT;
  for (const seg of rel.split(path.sep)) {
    if (!fs.existsSync(cur) || !fs.statSync(cur).isDirectory() || !fs.readdirSync(cur).includes(seg)) return false;
    cur = path.join(cur, seg);
  }
  return true;
}

const cache = new Map();
function probe(abs) {
  if (cache.has(abs)) return cache.get(abs);
  let r;
  try {
    const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=codec_name,pix_fmt,width,height:format=duration', '-of', 'json', abs], { encoding: 'utf8' }));
    const s = j.streams[0] || {};
    r = { codec: s.codec_name, pix: s.pix_fmt, w: s.width, h: s.height, dur: Number(j.format?.duration || 0) };
  } catch (e) { r = { error: String(e.message || e).split('\n')[0] }; }
  cache.set(abs, r);
  return r;
}

function resolveRef(page, ref) {
  if (!ref || /^(https?:)?\/\//.test(ref) || ref.startsWith('data:')) return null;   // remote media: not probed here
  const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
  return clean.startsWith('/') ? path.join(ROOT, clean) : path.resolve(path.dirname(page), clean);
}

function checkClip(label, abs) {
  if (!existsExact(abs)) return fail(`${label}: missing (or wrong letter case): ${path.relative(ROOT, abs)}`), null;
  const p = probe(abs);
  if (p.error) return fail(`${label}: ffprobe: ${p.error}`), null;
  if (p.codec !== 'h264' || p.pix !== 'yuv420p') fail(`${label}: ${path.relative(ROOT, abs)} is ${p.codec}/${p.pix}, not h264/yuv420p`);
  return p;
}

function checkPoster(label, abs, clip) {
  if (!existsExact(abs)) return fail(`${label}: poster missing (or wrong letter case): ${path.relative(ROOT, abs)}`);
  const p = probe(abs);
  if (p.error || !p.w) return fail(`${label}: poster unreadable: ${path.relative(ROOT, abs)}`);
  if (clip && clip.w && Math.abs(p.w / p.h - clip.w / clip.h) > 0.01 * (clip.w / clip.h))
    fail(`${label}: poster ${p.w}x${p.h} does not match the clip's ${clip.w}x${clip.h}`);
}

// 1. pages
const pages = walk(ROOT, (n) => n.endsWith('.html'));
const used = new Set(), remote = new Set();
let videos = 0;
for (const page of pages) {
  const html = fs.readFileSync(page, 'utf8');
  const rel = path.relative(ROOT, page);
  for (const m of html.matchAll(/<video\b([^>]*)>([\s\S]*?)<\/video>/gi)) {
    videos++;
    const attrs = m[1], inner = m[2];
    const srcs = [...inner.matchAll(/<source\b[^>]*\bsrc="([^"]+)"/gi)].map((x) => x[1]);
    const own = attrs.match(/\bsrc="([^"]+)"/i); if (own) srcs.push(own[1]);
    if (!srcs.length) fail(`${rel}: a <video> with no source`);
    let clip = null;
    for (const s of srcs) {
      const abs = resolveRef(page, s); if (!abs) { remote.add(s); continue; }
      used.add(abs);
      const p = checkClip(`${rel}`, abs); if (p && !clip) clip = p;
    }
    const poster = attrs.match(/\bposter="([^"]+)"/i);
    if (poster) { const abs = resolveRef(page, poster[1]); if (abs) { used.add(abs); checkPoster(rel, abs, clip); } }
    else note(`${rel}: a <video> without a poster`);
  }
}

if (remote.size) note(`${remote.size} remote clips (GCS catalog) on today's pages, not probed here`);

// 2. media and videos
if (MEDIA) {
  const clips = [...walk(path.join(ROOT, 'media'), (n) => n.endsWith('.mp4')), ...walk(path.join(ROOT, 'videos'), (n) => n.endsWith('.mp4'))];
  for (const c of clips) {
    const rel = path.relative(ROOT, c), p = probe(c);
    if (p.error) { fail(`${rel}: ffprobe: ${p.error}`); continue; }
    const ok = p.codec === 'h264' && p.pix === 'yuv420p';
    if (!ok && rel.startsWith('videos/')) note(`${rel}: ${p.codec}/${p.pix} (kept, not used by a new page)`);
    else if (!ok) fail(`${rel}: ${p.codec}/${p.pix}, not h264/yuv420p`);
  }
  const stills = walk(path.join(ROOT, 'media'), (n) => /\.(jpg|webp|avif)$/.test(n));
  const groups = new Map();
  for (const s of stills) { const b = s.replace(/\.(jpg|webp|avif)$/, ''); if (!groups.has(b)) groups.set(b, []); groups.get(b).push(s); }
  for (const [b, list] of groups) {
    const rel = path.relative(ROOT, b);
    if (rel.startsWith(`media${path.sep}og${path.sep}`)) continue;            // share cards: JPEG only
    if (list.length !== 3) { fail(`${rel}: has ${list.map((x) => path.extname(x)).join(' ')}, wants .jpg .webp .avif`); continue; }
    const dims = new Set(list.map((x) => { const p = probe(x); return `${p.w}x${p.h}`; }));
    if (dims.size !== 1) fail(`${rel}: its formats differ in size: ${[...dims].join(', ')}`);
  }
  const man = path.join(ROOT, 'tools', 'media', 'manifest.json');
  if (fs.existsSync(man)) {
    const refs = new Set();
    (function visit(x) { if (Array.isArray(x)) x.forEach(visit); else if (x && typeof x === 'object') Object.values(x).forEach(visit);
      else if (typeof x === 'string' && /^\/(media|videos)\//.test(x)) refs.add(x); })(JSON.parse(fs.readFileSync(man, 'utf8')));
    for (const r of refs) if (!existsExact(path.join(ROOT, r))) fail(`manifest names a missing file: ${r}`);
    note(`manifest: ${refs.size} paths, all checked`);
  }
  note(`media: ${clips.length} clips, ${groups.size} stills (each .jpg/.webp/.avif)`);
  const unused = clips.filter((c) => !used.has(c)).length;
  note(`${unused} of ${clips.length} clips are not on a page yet`);
}

const out = { pages: pages.length, videos, fails, notes };
if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(out, null, 1));
for (const n of notes.filter((x) => !x.includes('without a poster') && !x.includes('not used by a new page'))) console.log('note:', n);
const np = notes.filter((x) => x.includes('without a poster')).length, nk = notes.filter((x) => x.includes('not used by a new page')).length;
if (np) console.log(`note: ${np} <video> element(s) without a poster (today's pages)`);
if (nk) console.log(`note: ${nk} kept /videos clip(s) are not H.264 (the watermarked ones, kept until a later deploy)`);
for (const f of fails) console.log('FAIL:', f);
console.log(`probe: ${pages.length} pages, ${videos} <video>, ${fails.length} FAIL`);
process.exit(fails.length ? 1 : 0);
