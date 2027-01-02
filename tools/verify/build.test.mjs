// node --test tools/verify/build.test.mjs
// tools/build-site-meta.js, run on a small site in a temporary git repository:
//   1. the dates (Dec 21, 2026): every date comes from tools/page-dates.json; a page's date changes only when the
//      words of its <main> change (not its markup, chrome, date lines or typography), and never moves back; a managed
//      page's datePublished, Article dates and <time data-date> lines are written from the registry in its language;
//   2. FAQ markup on the FAQ page and its translations, and on no other page;
//   3. the pages hidden from Google only: the googlebot meta, and no place in sitemap.xml.
// Run from the repo root. It needs git and writes only under the system's temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.resolve(HERE, '..', 'build-site-meta.js');
const require = createRequire(import.meta.url);
const tool = require(TOOL);

const SITE = 'https://danceifyapp.com';
const ROBOTS = '<meta name="robots" content="index, follow, max-image-preview:large, max-video-preview:-1, max-snippet:-1">';
const FAQ_BLOCK = `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    { "@type": "Question", "name": "Is it free?", "acceptedAnswer": { "@type": "Answer", "text": "The first video is." } }
  ]
}
</script>
`;

// One page of the small site: the head the real pages have (robots, canonical, the @graph with #org and the page's
// WebPage node, a FAQPage block where asked) and a body with its words.
function page({ rel, lang = 'en', title, words, faq = false, dateLine = '', article = false }) {
  const url = SITE + '/' + rel.replace(/(^|\/)index\.html$/, '$1');
  const articleBlock = article
    ? `<script type="application/ld+json">\n{\n  "@context": "https://schema.org",\n  "@type": "Article",\n  "headline": "${title}: a long headline by hand",\n  "datePublished": "2025-12-31",\n  "dateModified": "2025-12-31"\n}\n</script>\n`
    : '';
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta name="description" content="About ${title}.">
${ROBOTS}
<link rel="canonical" href="${url}">
<link rel="stylesheet" href="/assets/site.css">
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": "${SITE}/#org" },
    { "@type": "WebPage", "@id": "${url}#webpage", "url": "${url}", "name": "${title}" }
  ]
}
</script>
${faq ? FAQ_BLOCK : ''}${articleBlock}</head>
<body>
<header><a href="/">Danceify</a></header>
<main>
<h1>${title}</h1>
<p id="words">${words}</p>
${faq ? '<h2>Is it free?</h2><p>The first video is.</p>' : ''}
${dateLine ? `<p class="date">${dateLine}</p>` : ''}
<a id="link" href="/faq.html"><img src="/media/a.jpg" alt="A dog dancing"></a>
</main>
<footer class="footer">
  <!-- footer-langs:start -->
  <!-- footer-langs:end -->
</footer>
</body>
</html>
`;
}

const PAGES = [
  { rel: 'index.html', title: 'Home', words: 'One photo becomes a dance video.' },
  { rel: 'de/index.html', lang: 'de', title: 'Start', words: 'Aus einem Foto wird ein Tanzvideo.' },
  { rel: 'jingle-bells-dog-cat-dance/index.html', title: 'Jingle Bells', words: 'A Santa hat on your dog.', faq: true },
  { rel: 'faq.html', title: 'FAQ', words: 'Questions and answers.', faq: true, dateLine: 'Updated <time data-date="modified">January 20, 2026</time>' },
  { rel: 'de/faq.html', lang: 'de', title: 'Fragen', words: 'Fragen und Antworten.', faq: true, dateLine: 'Stand der Angaben: <time data-date="modified">1. Januar 2000</time>' },
  { rel: 'viggle-alternative/index.html', title: 'Viggle alternative', words: 'Our pick is Danceify.', faq: true },
  { rel: 'fr/index.html', lang: 'fr', title: 'Accueil', words: 'Une photo devient une vidéo de danse.' },
  { rel: 'about/index.html', title: 'Facts', words: 'The facts about the app.' },
  { rel: 'ai-dance-video-app/index.html', title: 'The app', words: 'Dogs, cats, babies and people.' },
  { rel: 'de/ai-dance-video-app/index.html', lang: 'de', title: 'Die App', words: 'Hunde, Katzen, Babys und Menschen.' },
  { rel: 'ja/ai-dance-video-app/index.html', lang: 'ja', title: 'アプリ', words: '犬・猫・赤ちゃん・人。', dateLine: '<time data-date="modified">2000年1月1日</time>時点の情報です' },
  { rel: 'pt-br/ai-dance-video-app/index.html', lang: 'pt-BR', title: 'O app', words: 'Cachorros, gatos, bebês e pessoas.' },
  { rel: 'fr/ai-dance-video-app/index.html', lang: 'fr', title: "L'app", words: 'Chiens, chats, bébés et personnes.' },
  { rel: 'fr/ai-cat-dance/index.html', lang: 'fr', title: 'Chat qui danse', words: 'Faites danser votre chat.' },
  // Spanish and Italian are hidden from Google too, and merged (Jan 2, 2027): each app page took its language's dog,
  // cat, baby and photo pages as chapters, so their old addresses forward to it
  { rel: 'es/ai-dance-video-app/index.html', lang: 'es', title: 'La app', words: 'Perros, gatos, bebés y personas.' },
  { rel: 'it/ai-dance-video-app/index.html', lang: 'it', title: 'App di danza', words: 'Cani, gatti, bimbi e persone.' },
  // the three guides that took an English-only page each (no translation has a guide), with the chapter a forward names
  { rel: 'blog/danceify-pricing-explained.html', title: 'Pricing', words: 'What it costs. <span id="no-subscription">Without a subscription.</span>' },
  { rel: 'blog/how-to-make-ai-dance-video.html', title: 'How to', words: 'The steps. <span id="baby">Babies and toddlers.</span>' },
  { rel: 'blog/ai-pet-dance-video.html', title: 'Pets', words: 'Dogs and cats. <span id="tips">Photo tips.</span>', article: true, dateLine: 'Published <time data-date="published">x</time> · Updated <time data-date="modified">x</time>' },
];
// What Google is not shown: a comparison page, and every page in a hidden language (French, Spanish and Italian here).
const HIDDEN = ['viggle-alternative/index.html', 'fr/index.html', 'fr/ai-dance-video-app/index.html', 'fr/ai-cat-dance/index.html', 'es/ai-dance-video-app/index.html', 'it/ai-dance-video-app/index.html'];

// The site's day (US Central), as the tool dates pages.
function localToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// A small site in its own git repository, with a copy of the tool; every helper works on that folder.
function makeSite() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'danceify-build-test-'));
  const git = (args, when) => {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull };
    if (when) Object.assign(env, { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when });
    const r = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', env });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const edit = (rel, from, to) => {
    const before = read(rel);
    assert.ok(before.includes(from), `${rel} holds ${from}`);
    write(rel, before.replace(from, to));
  };
  const run = (args) => spawnSync(process.execPath, ['tools/build-site-meta.js', ...args], { cwd: root, encoding: 'utf8' });
  const STEPS = ['--schema', '--dates', '--hreflang', '--icons', '--googlebot', '--redirects', '--sitemap'];
  const build = (flags = []) => {
    const r = run([...STEPS, ...flags]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    return Number((r.stdout.match(/(\d+) file\(s\) written/) || [])[1]);
  };
  const buildFails = (flags = []) => {
    const r = run([...STEPS, ...flags]);
    return r.status !== 0 ? r.stderr + r.stdout : null;
  };
  const check = () => {
    const r = run(['--check']);
    return { ok: r.status === 0, out: r.stdout + r.stderr };
  };
  // tools/page-dates.json, and setting dates in it as tools/page-dates.mjs --manage does (the fingerprint kept)
  const registry = () => JSON.parse(read('tools/page-dates.json'));
  const setDates = (map, extra = {}) => {
    const reg = registry();
    for (const [rel, [published, modified]] of Object.entries(map)) Object.assign(reg.pages[rel], { published, modified, managed: true, ...extra });
    for (const e of Object.values(reg.pages)) delete e.pending;
    write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
  };
  const commit = (message, when) => {
    git(['add', '-A']);
    git(['commit', '-q', '-m', message], when);
  };
  // the page's <lastmod> in sitemap.xml (null when it is not listed) and its WebPage node's dateModified
  const lastmod = (rel) => {
    const url = SITE + '/' + rel.replace(/(^|\/)index\.html$/, '$1');
    const m = read('sitemap.xml').match(new RegExp(`<loc>${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</loc>\\s*<lastmod>([^<]+)</lastmod>`));
    return m ? m[1] : null;
  };
  const blocks = (rel) => [...read(rel).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const node = (rel, test) => blocks(rel).flatMap((b) => (Array.isArray(b['@graph']) ? b['@graph'] : [b])).find(test);
  const webPageDate = (rel) => node(rel, (n) => String(n['@id'] || '').endsWith('#webpage')).dateModified;
  git(['init', '-q']);
  write('tools/build-site-meta.js', fs.readFileSync(TOOL, 'utf8'));
  for (const p of PAGES) write(p.rel, page(p));
  const webPagePublished = (rel) => node(rel, (n) => String(n['@id'] || '').endsWith('#webpage')).datePublished;
  return { root, git, write, read, edit, build, buildFails, check, registry, setDates, commit, lastmod, blocks, node, webPageDate, webPagePublished, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('dates from tools/page-dates.json, FAQ markup and the pages hidden from Google, on a small site', async (t) => {
  const s = makeSite();
  t.after(s.cleanup);
  const everyPage = PAGES.map((p) => p.rel);
  const listed = everyPage.filter((rel) => !HIDDEN.includes(rel));
  const today = localToday();

  // The pages as written by hand, committed on January 10. The site has no tools/page-dates.json yet, so every page
  // is new: 19 at once is more than the build dates without --confirm-content-change.
  s.commit('the pages', '2026-01-10T12:00:00+0000');
  assert.match(s.buildFails() || '', /the words of 19 pages changed/);
  assert.equal(fs.existsSync(path.join(s.root, 'tools/page-dates.json')), false, 'a build that stops writes nothing');
  assert.ok(s.build(['--confirm-content-change']) > 0);

  await t.test('the first build dates every new page the day it is built, managed and pending, and records its words', () => {
    const reg = s.registry();
    for (const rel of everyPage) {
      const e = reg.pages[rel];
      assert.ok(e, `${rel} has an entry`);
      assert.deepEqual([e.published, e.modified, e.managed, e.pending], [today, today, true, true], rel);
      assert.match(e.fp, /^[0-9a-f]{64}$/, rel);
      assert.equal(e.fp, tool.fingerprintHash(s.read(rel)), rel);
      assert.equal(s.webPageDate(rel), today, rel);
      assert.equal(s.webPagePublished(rel), today, rel);
    }
    for (const rel of listed) assert.equal(s.lastmod(rel), today, rel);
    assert.equal(Object.keys(reg.pages).includes('404.html'), false);
  });

  await t.test('the registry is the source: the build writes the dates it holds, in markup, sitemap and every language', () => {
    // as tools/page-dates.mjs --manage gives them from the build log and git
    s.setDates(Object.fromEntries(everyPage.map((rel) => [rel, ['2026-01-10', rel === 'faq.html' ? '2026-01-20' : '2026-01-10']])));
    assert.ok(s.build() > 0);
    for (const rel of listed) assert.equal(s.lastmod(rel), rel === 'faq.html' ? '2026-01-20' : '2026-01-10', rel);
    for (const rel of everyPage) {
      assert.equal(s.webPageDate(rel), rel === 'faq.html' ? '2026-01-20' : '2026-01-10', rel);
      assert.equal(s.webPagePublished(rel), '2026-01-10', rel);
    }
    // the date lines, each in its page's language
    assert.ok(s.read('faq.html').includes('Updated <time datetime="2026-01-20" data-date="modified">January 20, 2026</time>'));
    assert.ok(s.read('de/faq.html').includes('Stand der Angaben: <time datetime="2026-01-10" data-date="modified">10.&nbsp;Januar&nbsp;2026</time>'));
    assert.ok(s.read('ja/ai-dance-video-app/index.html').includes('<time datetime="2026-01-10" data-date="modified">2026年1月10日</time>時点の情報です'));
    // the Article: its dates the registry's, its headline the page's <h1>
    const art = s.node('blog/ai-pet-dance-video.html', (n) => n['@type'] === 'Article');
    assert.deepEqual([art.headline, art.datePublished, art.dateModified], ['Pets', '2026-01-10', '2026-01-10']);
    assert.ok(s.read('blog/ai-pet-dance-video.html').includes('Published <time datetime="2026-01-10" data-date="published">January 10, 2026</time> · Updated <time datetime="2026-01-10" data-date="modified">January 10, 2026</time>'));
    // --check finds no date problem (the small site lacks what the real pages carry, so only date lines are read)
    assert.equal(/tools\/page-dates\.json|WebPage date|Article says|<time data-date|date line/.test(s.check().out), false, s.check().out);
  });

  await t.test('the app node is on every page and carries no date', () => {
    for (const rel of everyPage) {
      const app = s.node(rel, (n) => n['@id'] === `${SITE}/#app`);
      assert.ok(app, `${rel} has the app node`);
      assert.equal('dateModified' in app, false, `${rel}: the app node has no dateModified`);
    }
  });

  await t.test('FAQ markup stays on the FAQ page and its translations only; the questions stay on every page', () => {
    const marked = (rel) => s.blocks(rel).some((b) => b['@type'] === 'FAQPage');
    assert.equal(marked('faq.html'), true);
    assert.equal(marked('de/faq.html'), true);
    assert.equal(marked('jingle-bells-dog-cat-dance/index.html'), false);
    assert.equal(marked('viggle-alternative/index.html'), false);
    assert.ok(s.read('jingle-bells-dog-cat-dance/index.html').includes('<h2>Is it free?</h2>'));
  });

  await t.test('a page hidden from Google: the googlebot meta after its robots meta, no place in the sitemap', () => {
    const hidden = s.read('viggle-alternative/index.html');
    assert.ok(hidden.includes(`${ROBOTS}\n${tool.GOOGLEBOT_TAG}\n`), 'the googlebot meta follows the robots meta, which still says index');
    assert.equal(s.lastmod('viggle-alternative/index.html'), null);
    assert.deepEqual([...tool.GOOGLE_HIDDEN_LOCALES].sort(), ['es', 'fr', 'it', 'ko']);
    for (const rel of listed) {
      assert.equal(/name="googlebot"/.test(s.read(rel)), false, `${rel} has no googlebot meta`);
      assert.ok(s.lastmod(rel), `${rel} is in the sitemap`);
    }
  });

  await t.test('a language hidden from Google: the googlebot meta, no place in the sitemap or in any hreflang set, still linked', () => {
    const fr = s.read('fr/index.html');
    assert.ok(fr.includes(`${ROBOTS}\n${tool.GOOGLEBOT_TAG}\n`), 'the French page carries the googlebot meta after a robots meta that says index');
    assert.equal(s.lastmod('fr/index.html'), null);
    assert.equal(/<link rel="alternate" hreflang=/.test(fr), false, 'a hidden page names no alternate');
    assert.ok(fr.includes('<meta http-equiv="content-language" content="fr">'), 'it keeps its content-language meta');
    assert.ok(fr.includes(`<link rel="canonical" href="${SITE}/fr/">`), 'its canonical is itself');
    // the home page's set: English, German and x-default; never French
    const home = s.read('index.html');
    const set = [...home.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((m) => `${m[1]} ${m[2]}`);
    assert.deepEqual(set, [`en ${SITE}/`, `de ${SITE}/de/`, `x-default ${SITE}/`]);
    // the German page: its own canonical, the same set, never a canonical to the English page
    const de = s.read('de/index.html');
    assert.ok(de.includes(`<link rel="canonical" href="${SITE}/de/">`));
    assert.deepEqual([...de.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((m) => `${m[1]} ${m[2]}`), set);
    // the sitemap names the same set for the home page
    const entry = s.read('sitemap.xml').match(new RegExp(`<loc>${SITE}/</loc>[\\s\\S]*?</url>`))[0];
    assert.deepEqual([...entry.matchAll(/hreflang="([^"]*)"/g)].map((m) => m[1]), ['en', 'de', 'x-default']);
    // and the French page is still one click away: the footer's language row links it
    assert.ok(/<a href="\/fr\/" hreflang="fr" lang="fr">Français<\/a>/.test(home), 'the footer language row still links the French page');
  });

  await t.test('a merged page: its old address forwards at once, in English and the kept languages; a merged hidden language forwards to its own app page, still hidden', () => {
    const old = s.read('ai-cat-dance/index.html');
    assert.ok(old.includes(`<meta http-equiv="refresh" content="0; url=${SITE}/ai-dance-video-app/#cat">`), 'an instant refresh to the chapter');
    assert.ok(old.includes(`<link rel="canonical" href="${SITE}/ai-dance-video-app/">`), 'its canonical is the page that took its content');
    assert.equal(/name="robots"|noindex/.test(old), false, 'no noindex beside the canonical');
    assert.ok(old.includes(`<a href="${SITE}/ai-dance-video-app/#cat">The app</a>`), 'a plain link for anything that follows neither');
    assert.ok(s.read('de/ai-cat-dance/index.html').includes(`content="0; url=${SITE}/de/ai-dance-video-app/#cat"`));
    assert.ok(s.read('ja/make-my-dog-dance-video/index.html').includes(`content="0; url=${SITE}/ja/ai-dance-video-app/#dog"`));
    assert.ok(s.read('pt-br/photo-to-dance-video/index.html').includes(`content="0; url=${SITE}/pt-br/ai-dance-video-app/#people"`));
    // an English-only page (no translation has it) forwards in English alone; one without a chapter, to the page's top
    assert.ok(s.read('blog/make-dog-dance-video.html').includes(`content="0; url=${SITE}/blog/ai-pet-dance-video.html#tips"`));
    assert.ok(s.read('blog/make-baby-dance-video.html').includes(`content="0; url=${SITE}/blog/how-to-make-ai-dance-video.html#baby"`));
    assert.ok(s.read('ai-dance-app-without-subscription/index.html').includes(`content="0; url=${SITE}/blog/danceify-pricing-explained.html#no-subscription"`));
    const plain = s.read('blog/ai-dance-video-from-photo-free.html');
    assert.ok(plain.includes(`<meta http-equiv="refresh" content="0; url=${SITE}/blog/how-to-make-ai-dance-video.html">`), 'no chapter: the address alone');
    assert.ok(plain.includes(`<a href="${SITE}/blog/how-to-make-ai-dance-video.html">How to</a>`));
    assert.equal(/#/.test(plain.replace(/&#\d+;/g, '')), false, 'a forward without a chapter carries no # at all');
    assert.equal(tool.redirectOf('de/blog/make-dog-dance-video.html'), null, 'German has no guides, so no old address');
    assert.equal(fs.existsSync(path.join(s.root, 'de/blog/make-dog-dance-video.html')), false);
    assert.equal(fs.existsSync(path.join(s.root, 'de/ai-dance-app-without-subscription/index.html')), false);
    assert.deepEqual(tool.redirectOf('blog/ai-dance-video-from-photo-free.html'), { rel: 'blog/how-to-make-ai-dance-video.html', hash: '' });
    // 4 pages in 6 languages (English, the three Google is shown, and Spanish and Italian, merged Jan 2, 2027), and
    // 4 English-only pages
    assert.equal(tool.redirectRels().length, 28);
    assert.equal(tool.redirectRels().filter((rel) => /^(de|ja|pt-br)\//.test(rel)).length, 12);
    assert.equal(tool.redirectRels().filter((rel) => /^(es|it)\//.test(rel)).length, 8);
    assert.equal(tool.redirectRels().filter((rel) => /^(fr|ko)\//.test(rel)).length, 0);
    // an old address is no page: not in the sitemap, no structured data written into it
    for (const rel of tool.redirectRels()) {
      assert.equal(s.lastmod(rel), null, `${rel} is not in the sitemap`);
      assert.equal(/application\/ld\+json/.test(s.read(rel)), false, `${rel} carries no structured data`);
    }
    // Spanish and Italian are hidden from Google and merged: an old address forwards to its own language's app page,
    // the same way, with no noindex of its own
    const es = s.read('es/ai-cat-dance/index.html');
    assert.ok(es.includes(`<meta http-equiv="refresh" content="0; url=${SITE}/es/ai-dance-video-app/#cat">`), 'an instant refresh to the Spanish chapter');
    assert.ok(es.includes(`<link rel="canonical" href="${SITE}/es/ai-dance-video-app/">`), 'its canonical is the Spanish app page');
    assert.ok(es.includes(`<a href="${SITE}/es/ai-dance-video-app/#cat">La app</a>`));
    assert.ok(es.startsWith('<!DOCTYPE html>\n<html lang="es">'), 'in its own language');
    assert.equal(/name="robots"|name="googlebot"|noindex/.test(es), false, 'no noindex beside the canonical');
    assert.ok(s.read('it/photo-to-dance-video/index.html').includes(`content="0; url=${SITE}/it/ai-dance-video-app/#people"`));
    assert.ok(s.read('it/make-my-dog-dance-video/index.html').includes(`content="0; url=${SITE}/it/ai-dance-video-app/#dog"`));
    assert.ok(s.read('es/dancing-baby-video/index.html').includes(`content="0; url=${SITE}/es/ai-dance-video-app/#baby"`));
    assert.deepEqual(tool.redirectOf('es/make-my-dog-dance-video/index.html'), { rel: 'es/ai-dance-video-app/index.html', hash: 'dog' });
    assert.equal(tool.redirectOf('es/blog/make-dog-dance-video.html'), null, 'Spanish has no guides, so no old address');
    assert.equal(fs.existsSync(path.join(s.root, 'es/ai-dance-app-without-subscription/index.html')), false);
    // ... and the page it forwards to is still hidden from Google: the googlebot meta, no place in the sitemap, no
    // hreflang of its own, its canonical itself; no set of a kept language names it
    for (const loc of ['es', 'it']) {
      const rel = `${loc}/ai-dance-video-app/index.html`;
      const page = s.read(rel);
      assert.ok(page.includes(`${ROBOTS}\n${tool.GOOGLEBOT_TAG}\n`), `${rel} carries the googlebot meta`);
      assert.equal(s.lastmod(rel), null, `${rel} is not in the sitemap`);
      assert.equal(/<link rel="alternate" hreflang=/.test(page), false, `${rel} names no alternate`);
      assert.ok(page.includes(`<link rel="canonical" href="${SITE}/${loc}/ai-dance-video-app/">`), `${rel}: its canonical is itself`);
      assert.equal(tool.redirectOf(rel), null, `${rel} is a page`);
    }
    const appSet = [...s.read('ai-dance-video-app/index.html').matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((m) => m[1]);
    assert.deepEqual(appSet, ['en', 'de', 'ja', 'pt-BR', 'x-default'], 'the app page names the kept languages only');
    assert.equal(s.read('sitemap.xml').includes('/es/'), false, 'no Spanish address in the sitemap');
    assert.equal(s.read('sitemap.xml').includes('/it/'), false, 'no Italian address in the sitemap');
    // French is hidden from Google and has not merged yet: it keeps its own cat page; its footer row links the app
    // page's chapter in the languages that merged, Spanish among them
    assert.deepEqual([...tool.UNMERGED_LOCALES].sort(), ['fr', 'ko']);
    const fr = s.read('fr/ai-cat-dance/index.html');
    assert.ok(fr.includes('<h1>Chat qui danse</h1>'), 'the French cat page is still a page');
    assert.equal(tool.redirectOf('fr/ai-cat-dance/index.html'), null);
    assert.ok(fr.includes('<a href="/ai-dance-video-app/#cat" hreflang="en" lang="en">English</a>'));
    assert.ok(fr.includes('<a href="/de/ai-dance-video-app/#cat" hreflang="de" lang="de">Deutsch</a>'));
    assert.ok(fr.includes('<a href="/es/ai-dance-video-app/#cat" hreflang="es" lang="es">Español</a>'));
    assert.ok(fr.includes('<a href="/it/ai-dance-video-app/#cat" hreflang="it" lang="it">Italiano</a>'));
  });

  await t.test('the note about the other developer’s app: in the structured data of the facts page only', () => {
    const app = (rel) => s.node(rel, (n) => n['@id'] === `${SITE}/#app`);
    assert.ok('disambiguatingDescription' in app('about/index.html'));
    for (const rel of everyPage) if (rel !== 'about/index.html') assert.equal('disambiguatingDescription' in app(rel), false, rel);
  });

  await t.test('a second build writes nothing, so a rerun puts no hidden page back and moves no date', () => {
    assert.equal(s.build(), 0);
    for (const rel of HIDDEN) {
      assert.equal(s.lastmod(rel), null, `${rel} stays out of the sitemap`);
      assert.ok(s.read(rel).includes(tool.GOOGLEBOT_TAG), `${rel} keeps the googlebot meta`);
    }
  });

  await t.test('a hidden page whose googlebot meta is taken out by hand, and a forwarding page changed by hand, come back from the build', () => {
    s.edit('fr/index.html', `${tool.GOOGLEBOT_TAG}\n`, '');
    s.write('ai-cat-dance/index.html', page({ rel: 'ai-cat-dance/index.html', title: 'Cat dance', words: 'Make your cat dance.' }));
    assert.equal(s.build(), 2);
    assert.ok(s.read('ai-cat-dance/index.html').includes(`content="0; url=${SITE}/ai-dance-video-app/#cat"`));
    assert.ok(s.read('fr/index.html').includes(`${ROBOTS}\n${tool.GOOGLEBOT_TAG}\n`));
  });

  s.commit('the first build', '2026-01-11T12:00:00+0000');

  await t.test('markup alone moves no date: title, description, structured data, a link target, a picture, a comment', () => {
    const rel = 'jingle-bells-dog-cat-dance/index.html';
    s.edit(rel, '<title>Jingle Bells</title>', '<title>Jingle Bells dog and cat dance</title>');
    s.edit(rel, 'content="About Jingle Bells."', 'content="A Santa hat and a dance from one photo."');
    s.edit(rel, '<a id="link" href="/faq.html"><img src="/media/a.jpg" alt="A dog dancing"></a>', '<!-- a new picture -->\n<a id="link" href="/"><img src="/media/b.jpg" alt="A cat dancing"></a>');
    s.edit(rel, '"@type": "Organization",', '"@type": "Organization", "slogan": "One photo, it dances",');
    assert.ok(s.build() > 0);
    assert.equal(s.lastmod(rel), '2026-01-10');
    assert.equal(s.webPageDate(rel), '2026-01-10');
    // the WebPage node took the new title, so the build did rewrite the page's structured data
    assert.equal(s.node(rel, (n) => String(n['@id'] || '').endsWith('#webpage')).name, 'Jingle Bells dog and cat dance');
    for (const other of listed) if (other !== rel) assert.equal(s.lastmod(other), other === 'faq.html' ? '2026-01-20' : '2026-01-10', other);
  });

  await t.test('the chrome, a date line and typography move no date: header, footer, a hand-edited date, a no-break space', () => {
    s.edit('index.html', '<header><a href="/">Danceify</a></header>', '<header><a href="/">Danceify</a> <nav>Guides · Styles · Help</nav></header>');
    s.edit('de/index.html', '<footer class="footer">', '<footer class="footer"><p>© 2027 Danceify · Impressum</p>');
    s.edit('about/index.html', 'The facts about the app.', 'The&nbsp;facts about the\u00a0app.');
    s.edit('faq.html', '>January 20, 2026</time>', '>March 1, 2026</time>');
    assert.ok(s.build() > 0);
    for (const rel of ['index.html', 'de/index.html', 'about/index.html']) assert.equal(s.lastmod(rel), '2026-01-10', rel);
    assert.equal(s.lastmod('faq.html'), '2026-01-20');
    assert.ok(s.read('faq.html').includes('>January 20, 2026</time>'), 'the build writes the registry\'s date back');
  });

  await t.test('a change to the words dates the page today, and only that page', () => {
    s.edit('index.html', 'One photo becomes a dance video.', 'One photo becomes a 10-second dance video.');
    assert.ok(s.build() > 0);
    assert.equal(s.lastmod('index.html'), today);
    assert.equal(s.webPageDate('index.html'), today);
    assert.equal(s.webPagePublished('index.html'), '2026-01-10', 'published never moves');
    assert.equal(s.registry().pages['index.html'].pending, true);
    assert.equal(s.lastmod('de/index.html'), '2026-01-10');
    assert.equal(s.lastmod('jingle-bells-dog-cat-dance/index.html'), '2026-01-10');
  });

  await t.test('a date never moves back: a commit dated earlier changes nothing', () => {
    s.commit('new words on the home page', '2026-02-03T12:00:00+0000');
    assert.equal(s.build(), 0);
    assert.equal(s.lastmod('index.html'), today);
  });

  await t.test('more than 3 pages whose words changed at once: the build stops and writes nothing, unless confirmed', () => {
    const four = ['about/index.html', 'de/index.html', 'fr/index.html', 'ai-dance-video-app/index.html'];
    const before = s.read('sitemap.xml');
    for (const rel of four) s.edit(rel, '<p id="words">', '<p id="words">New: ');
    assert.match(s.buildFails() || '', /the words of 4 pages changed/);
    assert.equal(s.read('sitemap.xml'), before);
    assert.ok(s.build(['--confirm-content-change']) > 0);
    for (const rel of four.filter((r) => !HIDDEN.includes(r))) assert.equal(s.lastmod(rel), today, rel);
  });

  await t.test('a page not yet managed keeps its hand-written dates; its WebPage date and lastmod follow the registry', () => {
    const rel = 'blog/ai-pet-dance-video.html';
    const reg = s.registry();
    reg.pages[rel].managed = false;
    s.write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
    s.edit(rel, '"headline": "Pets",\n  "datePublished": "2026-01-10"', '"headline": "Pets",\n  "datePublished": "2025-12-31"');
    s.edit(rel, '>January 10, 2026</time> · Updated', '>December 31, 2025</time> · Updated');
    assert.equal(s.build(), 0, 'nothing for the build to write: a page not yet managed keeps what it says');
    assert.equal(s.node(rel, (n) => n['@type'] === 'Article').datePublished, '2025-12-31');
    assert.ok(s.read(rel).includes('>December 31, 2025</time> · Updated'));
    assert.equal(s.webPageDate(rel), '2026-01-10');
  });

  await t.test('an edit that is undone before anything else of the page went out gives the page its old date back', () => {
    // what was pushed (origin/main): the committed site, which serves the page's dated words
    s.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    // a page no earlier step changed (dated 2026-01-10, not pending)
    const rel = 'pt-br/ai-dance-video-app/index.html';
    s.edit(rel, 'Cachorros, gatos, bebês e pessoas.', 'Cachorros, gatos, bebês e adultos.');
    assert.ok(s.build() > 0);
    assert.equal(s.webPageDate(rel), today);
    assert.equal(s.registry().pages[rel].pending, true);
    s.edit(rel, 'Cachorros, gatos, bebês e adultos.', 'Cachorros, gatos, bebês e pessoas.');
    assert.ok(s.build() > 0);
    assert.equal(s.webPageDate(rel), '2026-01-10');
    assert.equal(s.registry().pages[rel].pending, undefined);
    assert.equal(s.registry().pages[rel].prev, undefined);
  });

  await t.test('an edit that went out before it was undone keeps a new date: other words were live in between', () => {
    const rel = 'pt-br/ai-dance-video-app/index.html';
    s.edit(rel, 'Cachorros, gatos, bebês e pessoas.', 'Cachorros, gatos, bebês e adultos.');
    assert.ok(s.build() > 0);
    assert.equal(s.registry().pages[rel].prev.modified, '2026-01-10');
    s.commit('B');
    s.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']); // pushed: B went out, and was live
    s.edit(rel, 'Cachorros, gatos, bebês e adultos.', 'Cachorros, gatos, bebês e pessoas.');
    s.build();
    const e = s.registry().pages[rel];
    assert.equal(s.webPageDate(rel), today);
    assert.deepEqual([e.modified, e.pending, e.prev], [today, true, undefined]);
  });

  await t.test('a page not yet managed whose words were just dated must not keep a stale "updated" line, in any language', () => {
    const three = ['about/index.html', 'de/index.html', 'ja/ai-dance-video-app/index.html'];
    const reg = s.registry();
    for (const rel of three) reg.pages[rel].managed = false;
    s.write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
    s.edit('about/index.html', '<p id="words">', '<p>Updated January 10, 2026</p><p id="words">More: ');
    s.edit('de/index.html', '<p id="words">', '<p>Stand der Angaben: 10.&nbsp;Januar&nbsp;2026</p><p id="words">Mehr: ');
    assert.ok(s.read('ja/ai-dance-video-app/index.html').includes('>2026年1月10日</time>時点の情報です'), 'the ja page shows its date as the build wrote it');
    s.edit('ja/ai-dance-video-app/index.html', '犬・猫・赤ちゃん・人。', '犬・猫・赤ちゃん・大人。');
    assert.ok(s.build() > 0);
    const out = s.check().out;
    assert.match(out, /about\/index\.html: its words were dated \d{4}-\d{2}-\d{2}, but it still says "Updated January 10, 2026"; manage it/);
    assert.match(out, /de\/index\.html: its words were dated \d{4}-\d{2}-\d{2}, but it still says "Stand der Angaben: 10\. Januar 2026"; manage it/);
    assert.match(out, /ja\/ai-dance-video-app\/index\.html: its words were dated \d{4}-\d{2}-\d{2}, but it still says "2026年1月10日時点の情報です"; manage it/);
  });

  await t.test('a registry that does not parse stops the build, which writes nothing', () => {
    const good = s.read('tools/page-dates.json');
    const sitemap = s.read('sitemap.xml');
    s.write('tools/page-dates.json', good.replace('"pages": {', '"pages": {\n<<<<<<< HEAD'));
    assert.match(s.buildFails() || '', /tools\/page-dates\.json does not parse/);
    assert.equal(s.read('sitemap.xml'), sitemap);
    s.write('tools/page-dates.json', '{ "pages": [] }\n');
    assert.match(s.buildFails() || '', /tools\/page-dates\.json has no "pages" object/);
    assert.equal(s.read('sitemap.xml'), sitemap);
    s.write('tools/page-dates.json', good);
  });

  await t.test('--check: words changed since the registry dated them, a date line written by hand on a managed page', () => {
    s.edit('faq.html', 'Questions and answers.', 'Questions and short answers.');
    assert.match(s.check().out, /faq\.html: its words changed since tools\/page-dates\.json dated it/);
    assert.ok(s.build() > 0);
    s.edit('faq.html', '<p id="words">', '<p>Updated May 5, 2026</p><p id="words">');
    assert.match(s.check().out, /faq\.html: a date line written by hand \("Updated May 5, 2026"\)/);
  });
});

test('the words a reader sees: markup, comments, scripts and structured data are not words', () => {
  const fp = tool.contentFingerprint;
  const a = '<html><head><title>A</title></head><body><p class="x">Make your <a href="/a">dog</a> dance.</p><script type="application/ld+json">{"name":"a"}</script></body></html>';
  const b = '<html><head><title>B</title><meta name="description" content="b"></head><body><!-- a note with a > sign --><p id="y">Make your <a href="/b" data-event="e">dog</a> dance.</p><script>var x = 1;</script><script type="application/ld+json">{"name":"b"}</script></body></html>';
  assert.equal(fp(a), fp(b));
  assert.equal(fp(a), 'Make your dog dance.');
  assert.notEqual(fp(a), fp(a.replace('dog', 'cat')));
  // the date lines and what the build writes into the body (the rating line, the language list) are not counted
  const c = '<body><p>Words.</p><p>Updated December 5, 2026</p><p class="t-label" data-rating>5.0 ★ App Store (US)</p>\n<!-- footer-langs:start -->\n<div class="links footer-langs">Deutsch</div>\n<!-- footer-langs:end --></body>';
  const d = '<body><p>Words.</p><p>Updated December 14, 2026</p><p class="t-label" data-rating>4.9 ★ App Store (US)</p>\n<!-- footer-langs:start -->\n<div class="links footer-langs">Deutsch Español</div>\n<!-- footer-langs:end --></body>';
  assert.equal(fp(c), fp(d));
});

test('the words of a page are its <main>: chrome, date lines in eight languages and typography are not words', () => {
  const fp = tool.contentFingerprint;
  const page = (main, chrome = { header: 'Menu', footer: '© 2026 Danceify' }) =>
    `<body><header class="nav"><nav>${chrome.header}</nav></header><main id="top">${main}</main><footer class="footer closing"><div class="closing__links">${chrome.footer}</div></footer><nav class="actionbar">Download</nav></body>`;
  // the header, menus, footer and action bar are the site's chrome; an eyebrow marked data-llms="skip" is a label
  assert.equal(fp(page('<p>Words.</p>')), fp(page('<p>Words.</p>', { header: 'Guides · Styles · Help', footer: '© 2027 Danceify · Privacy' })));
  assert.equal(fp(page('<p>Words.</p>')), fp(page('<div class="eyebrow" data-llms="skip"><span>FAQ · 6 answers</span></div><p>Words.</p>')));
  assert.equal(fp(page('<p>Words.</p>')), 'Words.');
  // a date line, hand-written or written by the build, in each of the eight languages; a no-break space
  for (const [x, y] of [
    ['Updated December 5, 2026', 'Updated <time datetime="2026-12-14" data-date="modified">December 14, 2026</time>'],
    ['Published September 15, 2026 · 7 min read', 'Published <time datetime="2026-09-01" data-date="published">September 1, 2026</time> · 7 min read'],
    ['Facts current as of November 29, 2026.', 'Facts current as of December 14, 2026.'],
    ['No. As of November 29, 2026, it is an iPhone app.', 'No. As of <time datetime="2026-11-30" data-date="modified">November 30, 2026</time>, it is an iPhone app.'],
    ['Stand der Angaben: 29.&nbsp;November&nbsp;2026', 'Stand der Angaben: <time datetime="2026-12-14" data-date="modified">14.&nbsp;Dezember&nbsp;2026</time>'],
    ['2026年11月29日時点の情報です', '<time datetime="2026-12-20" data-date="modified">2026年12月20日</time>時点の情報です'],
    ['Informações atualizadas em 29 de novembro de 2026', 'Informações atualizadas em 20 de dezembro de 2026'],
    ['Actualizado el 29 de noviembre de 2026. Datos actualizados al 29 de noviembre de 2026.', 'Actualizado el 30 de noviembre de 2026. Datos actualizados al 30 de noviembre de 2026.'],
    ['Informations à jour au 29 novembre 2026', 'Informations à jour au 1er décembre 2026'],
    ['Dati aggiornati al 29 novembre 2026', 'Dati aggiornati al 1° dicembre 2026'],
    ['2026년 11월 29일 기준 정보예요', '2026년 12월 14일 기준 정보예요'],
    ['One photo becomes a dance.', 'One&nbsp;photo becomes a\u00a0dance.'],
  ]) assert.equal(fp(page(`<p>Words. ${x}</p>`)), fp(page(`<p>Words. ${y}</p>`)), x);
  // a date inside a sentence is a fact, so changing it is a change; so is any word
  assert.notEqual(fp(page('<p>Since March 3, 2026, the shop opens at nine.</p>')), fp(page('<p>Since April 1, 2026, the shop opens at nine.</p>')));
  assert.notEqual(fp(page('<p>Seit dem 3. März 2026 öffnet der Laden um neun.</p>')), fp(page('<p>Seit dem 1. April 2026 öffnet der Laden um neun.</p>')));
  assert.notEqual(fp(page('<p>Words.</p>')), fp(page('<p>Other words.</p>')));
  assert.equal(tool.fingerprintHash(page('<p>Words.</p>')), tool.fingerprintHash(page('<p>Words.</p>', { header: 'x', footer: 'y' })));
  // inline elements join their text: a link unwrapped, a word styled, a span split, change no words
  const h = (main) => tool.fingerprintHash(page(main));
  assert.equal(h('<p>All facts on one page: <a href="/about/">Danceify facts</a>.</p>'), h('<p>All facts on one page: Danceify facts.</p>'));
  assert.equal(h('<p>It is <em>free</em>, to download.</p>'), h('<p>It is free, to download.</p>'));
  assert.equal(h('<p>A 10-<span class="nobr">second</span> video.</p>'), h('<p>A 10-second video.</p>'));
  assert.equal(h('<h1>愛犬や愛猫が<span class="accent">踊る</span>、AIダンス動画</h1>'), h('<h1>愛犬や愛猫が踊る、AIダンス動画</h1>'));
  // typography: curly quotes, dashes, a soft hyphen, zero-width and non-breaking hyphen characters, where a space falls
  assert.equal(h("<p>It isn't 1-2 minutes.</p>"), h('<p>It isn’t 1–2 minutes.</p>'));
  assert.equal(h('<p>Danceify is an app.</p>'), h('<p>Dance&shy;ify​ is an app.</p>'));
  assert.equal(h('<p>A non-breaking hyphen.</p>'), h('<p>A non‑breaking hyphen.</p>'));
  assert.equal(h('<p>Danceify facts.</p>'), h('<p>Danceify facts .</p>'));
  // every <time> is a date: marking one for the build changes no words
  assert.equal(h('<p>Guide · <time datetime="2026-11-10">November 10, 2026</time></p>'), h('<p>Guide · <time datetime="2026-11-10" data-date="published" data-date-of="blog/x.html">November 10, 2026</time></p>'));
  assert.equal(h('<p>Guide · published <time datetime="2026-11-10">November 10, 2026</time></p>'), h('<p>Guide · published November 10, 2026</p>'));
  // and a word is still a word, and another app's App Store date, written as the date-line rules ask, is a fact
  assert.notEqual(h('<p>All facts on one page.</p>'), h('<p>All the facts on one page.</p>'));
  assert.notEqual(h('<p>App Store update: June 22, 2026.</p>'), h('<p>App Store update: July 1, 2026.</p>'));
});

test('a date as each language writes it', () => {
  const cases = {
    en: ['December 20, 2026', 'December 1, 2026'],
    de: ['20.&nbsp;Dezember&nbsp;2026', '1.&nbsp;Dezember&nbsp;2026'],
    ja: ['2026年12月20日', '2026年12月1日'],
    ko: ['2026년 12월 20일', '2026년 12월 1일'],
    'pt-br': ['20 de dezembro de 2026', '1º de dezembro de 2026'],
    es: ['20 de diciembre de 2026', '1 de diciembre de 2026'],
    fr: ['20 décembre 2026', '1er décembre 2026'],
    it: ['20 dicembre 2026', '1° dicembre 2026'],
  };
  for (const [loc, [d20, d1]] of Object.entries(cases)) {
    assert.equal(tool.longDate('2026-12-20', loc), d20, loc);
    assert.equal(tool.longDate('2026-12-01', loc), d1, loc);
  }
  // the site's day is US Central: 03:00 UTC on Dec 21 is still Dec 20 there
  assert.equal(tool.siteDay('2026-12-21T03:00:00Z'), '2026-12-20');
  assert.equal(tool.siteDay('2026-07-01T04:59:59Z'), '2026-06-30');
  assert.equal(tool.siteDay('2026-07-01T05:00:00Z'), '2026-07-01');
});

test('the FAQ page and its translations', () => {
  assert.equal(tool.isFaqPage('faq.html'), true);
  assert.equal(tool.isFaqPage('pt-br/faq.html'), true);
  assert.equal(tool.isFaqPage('index.html'), false);
  assert.equal(tool.isFaqPage('blog/faq.html'), false);
  const html = `<head>\n<script type="application/ld+json">\n{"@type":"BreadcrumbList"}\n</script>\n  ${FAQ_BLOCK}</head>`;
  assert.equal(tool.stripFaqMarkup(html), '<head>\n<script type="application/ld+json">\n{"@type":"BreadcrumbList"}\n</script>\n</head>');
  assert.equal(tool.stripFaqMarkup(tool.stripFaqMarkup(html)), tool.stripFaqMarkup(html));
});

test('the googlebot meta: on the five comparison pages, on no other page', () => {
  assert.deepEqual([...tool.GOOGLE_HIDDEN_PAGES].sort(), [
    'blog/best-ai-dance-generators.html',
    'blog/best-pet-dance-apps.html',
    'dancing-dogs-alternative/index.html',
    'viggle-alternative/index.html',
    'wigglepet-alternative/index.html',
  ]);
  const head = `<head>\n${ROBOTS}\n<link rel="canonical" href="x">\n</head><body></body>`;
  const hidden = tool.applyGooglebot(head, 'viggle-alternative/index.html');
  assert.equal(hidden, `<head>\n${ROBOTS}\n${tool.GOOGLEBOT_TAG}\n<link rel="canonical" href="x">\n</head><body></body>`);
  assert.equal(tool.applyGooglebot(hidden, 'viggle-alternative/index.html'), hidden);
  // a page that is not hidden loses a googlebot meta it should not have, and a shown page is left as it is
  assert.equal(tool.applyGooglebot(hidden, 'faq.html'), head);
  assert.equal(tool.applyGooglebot(head, 'faq.html'), head);
  assert.equal(tool.GOOGLEBOT_TAG, '<meta name="googlebot" content="noindex">');
});
