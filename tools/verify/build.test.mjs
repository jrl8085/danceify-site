// node --test tools/verify/build.test.mjs
// tools/build-site-meta.js, the three rules of Dec 14, 2026, run on a small site in a temporary git repository:
//   1. the date rule: a page's date changes only when the words a reader sees on it change, and never moves back;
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
function page({ rel, lang = 'en', title, words, faq = false, dateLine = '' }) {
  const url = SITE + '/' + rel.replace(/(^|\/)index\.html$/, '$1');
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
${faq ? FAQ_BLOCK : ''}</head>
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
  { rel: 'faq.html', title: 'FAQ', words: 'Questions and answers.', faq: true, dateLine: 'Updated January 20, 2026' },
  { rel: 'de/faq.html', lang: 'de', title: 'Fragen', words: 'Fragen und Antworten.', faq: true },
  { rel: 'viggle-alternative/index.html', title: 'Viggle alternative', words: 'Our pick is Danceify.', faq: true },
  { rel: 'fr/index.html', lang: 'fr', title: 'Accueil', words: 'Une photo devient une vidéo de danse.' },
  { rel: 'about/index.html', title: 'Facts', words: 'The facts about the app.' },
  { rel: 'ai-dance-video-app/index.html', title: 'The app', words: 'Dogs, cats, babies and people.' },
  { rel: 'de/ai-dance-video-app/index.html', lang: 'de', title: 'Die App', words: 'Hunde, Katzen, Babys und Menschen.' },
  { rel: 'ja/ai-dance-video-app/index.html', lang: 'ja', title: 'アプリ', words: '犬・猫・赤ちゃん・人。' },
  { rel: 'pt-br/ai-dance-video-app/index.html', lang: 'pt-BR', title: 'O app', words: 'Cachorros, gatos, bebês e pessoas.' },
  { rel: 'fr/ai-dance-video-app/index.html', lang: 'fr', title: "L'app", words: 'Chiens, chats, bébés et personnes.' },
  { rel: 'fr/ai-cat-dance/index.html', lang: 'fr', title: 'Chat qui danse', words: 'Faites danser votre chat.' },
  // the three guides that took an English-only page each (no translation has a guide), with the chapter a forward names
  { rel: 'blog/danceify-pricing-explained.html', title: 'Pricing', words: 'What it costs. <span id="no-subscription">Without a subscription.</span>' },
  { rel: 'blog/how-to-make-ai-dance-video.html', title: 'How to', words: 'The steps. <span id="baby">Babies and toddlers.</span>' },
  { rel: 'blog/ai-pet-dance-video.html', title: 'Pets', words: 'Dogs and cats. <span id="tips">Photo tips.</span>' },
];
// What Google is not shown: a comparison page, and every page in a hidden language (French here).
const HIDDEN = ['viggle-alternative/index.html', 'fr/index.html', 'fr/ai-dance-video-app/index.html', 'fr/ai-cat-dance/index.html'];

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
  const build = () => {
    const r = spawnSync(process.execPath, ['tools/build-site-meta.js', '--schema', '--hreflang', '--icons', '--googlebot', '--redirects', '--sitemap'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    return Number((r.stdout.match(/(\d+) file\(s\) written/) || [])[1]);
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
  return { root, git, write, read, edit, build, commit, lastmod, blocks, node, webPageDate, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('the date rule, FAQ markup and the pages hidden from Google, on a small site', async (t) => {
  const s = makeSite();
  t.after(s.cleanup);
  const everyPage = PAGES.map((p) => p.rel);
  const listed = everyPage.filter((rel) => !HIDDEN.includes(rel));

  // The pages as written by hand, committed on January 10; then the first build.
  s.commit('the pages', '2026-01-10T12:00:00+0000');
  assert.ok(s.build() > 0);

  await t.test('the first build dates each page by the commit that brought its words, or by a later date line', () => {
    for (const rel of listed) assert.equal(s.lastmod(rel), rel === 'faq.html' ? '2026-01-20' : '2026-01-10', rel);
    for (const rel of everyPage) assert.equal(s.webPageDate(rel), rel === 'faq.html' ? '2026-01-20' : '2026-01-10', rel);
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

  await t.test('a merged page: its old address forwards at once, in English and the kept languages; a hidden language keeps its page', () => {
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
    // 4 pages in 4 languages (English and the three Google is shown), and 4 English-only pages
    assert.equal(tool.redirectRels().length, 20);
    assert.equal(tool.redirectRels().filter((rel) => /^(de|ja|pt-br)\//.test(rel)).length, 12);
    // an old address is no page: not in the sitemap, no structured data written into it
    for (const rel of tool.redirectRels()) {
      assert.equal(s.lastmod(rel), null, `${rel} is not in the sitemap`);
      assert.equal(/application\/ld\+json/.test(s.read(rel)), false, `${rel} carries no structured data`);
    }
    // French is hidden from Google and keeps its own cat page; its footer row links the app page's chapter in the
    // languages that merged
    const fr = s.read('fr/ai-cat-dance/index.html');
    assert.ok(fr.includes('<h1>Chat qui danse</h1>'), 'the French cat page is still a page');
    assert.equal(tool.redirectOf('fr/ai-cat-dance/index.html'), null);
    assert.ok(fr.includes('<a href="/ai-dance-video-app/#cat" hreflang="en" lang="en">English</a>'));
    assert.ok(fr.includes('<a href="/de/ai-dance-video-app/#cat" hreflang="de" lang="de">Deutsch</a>'));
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

  await t.test('a change to the words dates the page today, and only that page', () => {
    s.edit('index.html', 'One photo becomes a dance video.', 'One photo becomes a 10-second dance video.');
    assert.ok(s.build() > 0);
    assert.equal(s.lastmod('index.html'), localToday());
    assert.equal(s.webPageDate('index.html'), localToday());
    assert.equal(s.lastmod('de/index.html'), '2026-01-10');
    assert.equal(s.lastmod('jingle-bells-dog-cat-dance/index.html'), '2026-01-10');
  });

  await t.test('a date never moves back: after a commit dated earlier, the page keeps the date it was published with', () => {
    s.commit('new words on the home page', '2026-02-03T12:00:00+0000');
    assert.equal(s.build(), 0);
    assert.equal(s.lastmod('index.html'), localToday());
  });

  await t.test('a later date line dates the page that shows it', () => {
    s.edit('faq.html', 'Updated January 20, 2026', 'Updated March 1, 2026');
    assert.ok(s.build() > 0);
    assert.equal(s.lastmod('faq.html'), '2026-03-01');
    assert.equal(s.webPageDate('faq.html'), '2026-03-01');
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
