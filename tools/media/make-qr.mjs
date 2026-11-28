// tools/media/make-qr.mjs: one static QR code SVG per App Store target, made at build time.
//
//   node tools/media/make-qr.mjs --lib <folder of the qrcode npm package, 1.5.4> [--root .] [--out media/qr]
//
// The qrcode package is a dev tool (npm install --prefix <scratch> qrcode@1.5.4, or npx); nothing loads at run time.
// No App Store address is written here: each target is read from the page that carries it, so a QR always encodes
// exactly that page's link (the link with the page's ppid where the page has one, else the plain link), and every page
// of a group must carry the same one. Error correction M, a 4-module quiet zone, one path of whole modules,
// shape-rendering crispEdges, #0A0A0C on #FAFAFA, 128x128 intrinsic (the size the pages show it). Prints each target's
// page group; writes nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const LIB = arg('--lib'); const ROOT = path.resolve(arg('--root', '.')); const OUT = path.resolve(ROOT, arg('--out', 'media/qr'));
if (!LIB) { console.error('make-qr: --lib <qrcode package folder> is required'); process.exit(2); }
const QRCode = createRequire(import.meta.url)(path.resolve(LIB));
if (JSON.parse(fs.readFileSync(path.join(LIB, 'package.json'), 'utf8')).version !== '1.5.4') console.warn('make-qr: qrcode is not 1.5.4');

const SHOWN = 128;   // the px size every page shows a code at (<img class="qr" width="128" height="128">)
const LOCALES = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt-br'];
const loc = (p) => LOCALES.map((l) => `${l}/${p}`);
// target: the pages whose own App Store link it encodes (all must agree)
const TARGETS = {
  home: ['index.html', ...loc('index.html')],
  'dog-en': ['make-my-dog-dance-video/index.html'],
  'dog-intl': loc('make-my-dog-dance-video/index.html'),
  cat: ['ai-cat-dance/index.html', ...loc('ai-cat-dance/index.html')],
  baby: ['dancing-baby-video/index.html', ...loc('dancing-baby-video/index.html')],
};

function pageLink(file) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const links = [...new Set([...html.matchAll(/href="(https:\/\/apps\.apple\.com\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')))];
  const withPpid = links.filter((u) => /[?&]ppid=/.test(u));
  const pick = withPpid.length ? withPpid : links;
  if (pick.length !== 1) throw new Error(`${file}: expected one App Store link ${withPpid.length ? 'with a ppid' : ''}, found ${pick.length}`);
  return pick[0];
}

function svgFor(text) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size, q = 4, d = qr.modules.data;
  let p = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; ) {
      if (!d[y * n + x]) { x++; continue; }
      let r = x; while (r < n && d[y * n + r]) r++;
      p += `M${x + q} ${y + q}h${r - x}v1h${x - r}z`;
      x = r;
    }
  }
  const s = n + 2 * q;
  // drawn at 128 px on the pages (img width/height 128): the file's own size says so too, so a browser never reads the
  // code as a 37 px picture upscaled 3.5 times (perf.mjs "upscaled"); the viewBox keeps one unit a module
  return { version: qr.version, size: n, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${SHOWN}" height="${SHOWN}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#FAFAFA"/><path fill="#0A0A0C" d="${p}"/></svg>\n` };
}

fs.mkdirSync(OUT, { recursive: true });
for (const [name, pages] of Object.entries(TARGETS)) {
  const urls = [...new Set(pages.map(pageLink))];
  if (urls.length !== 1) throw new Error(`${name}: its pages disagree on the App Store link (${urls.length} different)`);
  const q = svgFor(urls[0]);
  fs.writeFileSync(path.join(OUT, `${name}.svg`), q.svg);
  console.log(`${name}.svg  version ${q.version}, ${q.size} modules + quiet zone, from ${pages.length} page(s): ${pages[0]}${pages.length > 1 ? ' ...' : ''}`);
}
