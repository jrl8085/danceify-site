// node --test tools/verify/page-dates.test.mjs
// tools/page-dates.mjs on a small site in a temporary git repository, with a made-up GitHub Pages build log: the dates
// a page's history gives, a pinned words commit, settling a pending date only against builds after it, a new page's
// first-publish day, a registry that does not parse, and re-fingerprinting only words that were dated.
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
const TOOLS = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);
const tool = require(path.join(TOOLS, 'build-site-meta.js'));

// a page: its <title> is markup (outside <main>), its <h1> and paragraph are words
const page = (title, words, h1 = 'Guide') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
</head>
<body>
<header><nav>Menu</nav></header>
<main>
<h1>${h1}</h1>
<p id="words">${words}</p>
</main>
<footer>© 2026</footer>
</body>
</html>
`;

function makeSite() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'danceify-dates-test-'));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull };
  const git = (args, when) => {
    const e = when ? { ...env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : env;
    const r = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', env: e });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const commit = (message, when) => {
    git(['add', '-A']);
    git(['commit', '-q', '-m', message], when);
    return git(['rev-parse', 'HEAD']);
  };
  const builds = [];
  const build = (sha, finished) => builds.push({ commit: sha, status: 'built', created_at: finished, updated_at: finished });
  const run = (...args) => {
    fs.writeFileSync(path.join(root, 'builds.json'), JSON.stringify(builds));
    const r = spawnSync(process.execPath, ['tools/page-dates.mjs', ...args, `--builds=${path.join(root, 'builds.json')}`], { cwd: root, encoding: 'utf8' });
    return { ok: r.status === 0, out: r.stdout + r.stderr };
  };
  const registry = () => JSON.parse(read('tools/page-dates.json'));
  const hashOf = (rel) => tool.fingerprintHash(read(rel));
  const setEntry = (rel, entry) => {
    const reg = fs.existsSync(path.join(root, 'tools/page-dates.json')) ? registry() : { pages: {} };
    reg.pages[rel] = entry;
    write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
  };
  git(['init', '-q']);
  write('tools/build-site-meta.js', fs.readFileSync(path.join(TOOLS, 'build-site-meta.js'), 'utf8'));
  write('tools/page-dates.mjs', fs.readFileSync(path.join(TOOLS, 'page-dates.mjs'), 'utf8'));
  return { root, git, write, read, commit, build, run, registry, hashOf, setEntry, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('tools/page-dates.mjs on a small site with a build log', async (t) => {
  const s = makeSite();
  t.after(s.cleanup);

  // A guide: published Jan 10; a markup-only commit Jan 12; its words changed in a commit dated Jan 15 that went live
  // with the build of Jan 16; another markup-only commit Jan 20.
  s.write('guide.html', page('Guide', 'Words one.'));
  const c1 = s.commit('the guide', '2026-01-10T10:00:00-0600');
  s.build(c1, '2026-01-10T17:00:00Z');
  s.write('guide.html', page('Guide, a new title', 'Words one.'));
  const c2 = s.commit('a new title only', '2026-01-12T10:00:00-0600');
  s.build(c2, '2026-01-12T17:00:00Z');
  s.write('guide.html', page('Guide, a new title', 'Words two.'));
  const c3 = s.commit('new words', '2026-01-15T22:00:00-0600');
  s.build(c3, '2026-01-16T17:00:00Z');
  s.write('guide.html', page('Guide, a newer title', 'Words two.'));
  const c4 = s.commit('another title', '2026-01-20T10:00:00-0600');
  s.build(c4, '2026-01-20T17:00:00Z');
  // the registry as a build before Dec 21 would have left it: a markup-only date
  s.setEntry('guide.html', { published: '2026-01-10', modified: '2026-01-20', managed: false, fp: s.hashOf('guide.html'), evidence: { published: 'seed' } });
  s.commit('the registry', '2026-01-20T11:00:00-0600');

  await t.test('--manage: published is the first build that held the page; modified the build that took its last words live', () => {
    const r = s.run('--manage', 'guide.html', '--write');
    assert.ok(r.ok, r.out);
    const e = s.registry().pages['guide.html'];
    assert.deepEqual([e.published, e.modified, e.managed], ['2026-01-10', '2026-01-16', true]);
    assert.match(e.evidence.modified, new RegExp(`^${c3.slice(0, 7)} new words`));
    assert.equal(e.publishedAt, '2026-01-10T17:00:00Z');
  });

  await t.test('a pin: kept in the entry, honored by --report and every later --manage, dropped only with --unpin', () => {
    let r = s.run('--manage', 'guide.html', `--words-commit=${c1.slice(0, 7)}`, '--why=the words that count are the first ones', '--write');
    assert.ok(r.ok, r.out);
    let e = s.registry().pages['guide.html'];
    assert.equal(e.modified, '2026-01-10');
    // the pin names the commit and the newer words changes it passes over (c3), never "everything after"
    assert.deepEqual(e.pin, { commit: c1, over: [c3], why: 'the words that count are the first ones' });
    r = s.run('--report', 'guide.html');
    assert.match(r.out, /^\s+guide\.html .*pinned/m);
    r = s.run('--manage', 'guide.html', '--write');
    assert.equal(s.registry().pages['guide.html'].modified, '2026-01-10', 'the pin holds without the flag');
    r = s.run('--manage', 'guide.html', '--unpin', '--write');
    e = s.registry().pages['guide.html'];
    assert.equal(e.modified, '2026-01-16');
    assert.equal(e.pin, undefined);
  });

  await t.test('a pin that is no commit, or a commit that changed no words, is refused', () => {
    let r = s.run('--manage', 'guide.html', '--words-commit=0000000', '--why=x', '--write');
    assert.equal(r.ok, false);
    assert.match(r.out, /is not a commit/);
    r = s.run('--manage', 'guide.html', `--words-commit=${c2}`, '--why=x', '--write');
    assert.equal(r.ok, false);
    assert.match(r.out, /did not change its words/);
    assert.equal(s.registry().pages['guide.html'].modified, '2026-01-16', 'nothing written');
  });

  await t.test('--settle: a pending date settles on the first build after it that holds its words, never an older one', () => {
    // the build dates new words on Jan 25 (pending); they go live with the build of Jan 26
    s.write('guide.html', page('Guide, a newer title', 'Words three.'));
    const reg = s.registry();
    Object.assign(reg.pages['guide.html'], { modified: '2026-01-25', modifiedAt: '2026-01-25T18:00:00Z', fp: s.hashOf('guide.html'), pending: true, prev: { modified: '2026-01-16', modifiedAt: '2026-01-16T17:00:00Z', fp: 'x', evidence: null } });
    s.write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
    const c5 = s.commit('words three', '2026-01-25T12:00:00-0600');
    let r = s.run('--settle', '--write');
    assert.match(r.out, /guide\.html: still pending/);
    s.build(c5, '2026-01-26T17:00:00Z');
    r = s.run('--settle', '--write');
    assert.ok(r.ok, r.out);
    let e = s.registry().pages['guide.html'];
    assert.deepEqual([e.modified, e.modifiedAt, e.pending, e.prev], ['2026-01-26', '2026-01-26T17:00:00Z', undefined, undefined]);
    // the words go back to "Words two." (A -> B -> A): the old builds that held them do not settle the new date
    s.write('guide.html', page('Guide, a newer title', 'Words two.'));
    const reg2 = s.registry();
    Object.assign(reg2.pages['guide.html'], { modified: '2026-01-27', modifiedAt: '2026-01-27T18:00:00Z', fp: s.hashOf('guide.html'), pending: true });
    s.write('tools/page-dates.json', JSON.stringify(reg2, null, 2) + '\n');
    r = s.run('--settle', '--write');
    assert.match(r.out, /guide\.html: still pending/);
    e = s.registry().pages['guide.html'];
    assert.deepEqual([e.modified, e.pending], ['2026-01-27', true]);
  });

  await t.test('--settle: a new page edited before its first push is published the day it first went live, not the day it was built', () => {
    s.write('new.html', page('New', 'Brand new words.', 'New'));
    // the build gave it a provisional entry on Jan 27, then dated an edit the same day; the push waited until Jan 29
    s.setEntry('new.html', { published: '2026-01-27', modified: '2026-01-27', managed: true, pending: true, publishedAt: '2026-01-27T15:00:00Z', modifiedAt: '2026-01-27T16:00:00Z', fp: s.hashOf('new.html') });
    const c6 = s.commit('a new page', '2026-01-27T10:00:00-0600');
    s.build(c6, '2026-01-29T17:00:00Z');
    const r = s.run('--settle', '--write');
    assert.ok(r.ok, r.out);
    const e = s.registry().pages['new.html'];
    assert.deepEqual([e.published, e.modified, e.pending], ['2026-01-29', '2026-01-29', undefined]);
    assert.match(e.evidence.published, /first live in Pages build/);
  });

  await t.test('a registry that does not parse is refused before anything is written', () => {
    const good = s.read('tools/page-dates.json');
    const broken = good.replace('"pages": {', '"pages": {\n<<<<<<< HEAD');
    s.write('tools/page-dates.json', broken);
    for (const args of [['--report'], ['--manage', 'guide.html', '--write'], ['--settle', '--write'], ['--refingerprint', '--write']]) {
      const r = s.run(...args);
      assert.equal(r.ok, false, args.join(' '));
      assert.match(r.out, /does not parse/, args.join(' '));
      assert.equal(s.read('tools/page-dates.json'), broken, `${args.join(' ')} wrote nothing`);
    }
    s.write('tools/page-dates.json', good);
  });

  await t.test('--refingerprint: new fingerprints only for words the registry had dated', () => {
    // a clean state: the registry committed with every page's fingerprint
    const reg = s.registry();
    for (const rel of ['guide.html', 'new.html']) {
      reg.pages[rel].fp = s.hashOf(rel);
      delete reg.pages[rel].pending;
    }
    s.write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
    s.commit('the registry, settled', '2026-01-30T10:00:00-0600');
    // the fingerprint code changes (here: a suffix), so every stored fingerprint differs
    const code = s.read('tools/build-site-meta.js');
    s.write('tools/build-site-meta.js', code.replace(".update(contentFingerprint(html).replace(/\\s+/g, ''))", ".update(contentFingerprint(html).replace(/\\s+/g, '') + 'v4')"));
    // a words change committed without a build: its stored fingerprint is not the old code's hash of the committed file
    s.write('new.html', page('New', 'Words nobody dated.', 'New'));
    s.commit('words without a build', '2026-01-30T11:00:00-0600');
    let r = s.run('--refingerprint', '--write');
    assert.equal(r.ok, false);
    assert.match(r.out, /new\.html: its committed words were never dated/);
    // put the page back as dated: then every page is re-fingerprinted and no date moves
    s.write('new.html', page('New', 'Brand new words.', 'New'));
    s.commit('the dated words again', '2026-01-30T12:00:00-0600');
    const before = s.registry();
    r = s.run('--refingerprint', '--write');
    assert.ok(r.ok, r.out);
    const after = s.registry();
    for (const rel of ['guide.html', 'new.html']) {
      assert.notEqual(after.pages[rel].fp, before.pages[rel].fp, rel);
      assert.deepEqual([after.pages[rel].published, after.pages[rel].modified], [before.pages[rel].published, before.pages[rel].modified], rel);
    }
  });
});

test('build-log dates: a pin passes over only the commits it names; an edit undone inside one push; words live before the build dated them', async (t) => {
  const s = makeSite();
  t.after(s.cleanup);
  const flags = (rel) => (s.run('--report', rel).out.split('\n').find((l) => l.includes(` ${rel} `)) || '').slice(0, 2);

  // A legal page: its legal words change on Jan 11; on Jan 12 a shared template adds its own words around them.
  s.write('legal.html', page('Legal', 'Legal words.', 'Terms'));
  const a = s.commit('the legal page', '2026-01-10T10:00:00-0600');
  s.build(a, '2026-01-10T17:00:00Z');
  s.write('legal.html', page('Legal', 'Legal words, revised.', 'Terms'));
  const b = s.commit('the legal words change', '2026-01-11T10:00:00-0600');
  s.build(b, '2026-01-11T17:00:00Z');
  s.write('legal.html', page('Legal', 'Legal words, revised. At a glance: the short version.', 'Terms'));
  const c = s.commit('the shared template, with its at-a-glance panel', '2026-01-12T10:00:00-0600');
  s.build(c, '2026-01-12T17:00:00Z');
  s.setEntry('legal.html', { published: '2026-01-10', modified: '2026-01-12', managed: false, fp: s.hashOf('legal.html'), evidence: { published: 'seed' } });
  s.commit('the registry', '2026-01-12T11:00:00-0600');

  await t.test('a pin dates the words by its commit, passing over the template commit only', () => {
    const r = s.run('--manage', 'legal.html', `--words-commit=${b.slice(0, 7)}`, '--why=the template commit changed no legal words', '--write');
    assert.ok(r.ok, r.out);
    const e = s.registry().pages['legal.html'];
    assert.deepEqual([e.published, e.modified, e.pin.commit, e.pin.over], ['2026-01-10', '2026-01-11', b, [c]]);
    assert.match(e.evidence.modified, /passed over/);
    assert.equal(flags('legal.html'), '  ');
  });

  await t.test('a later change to the words dates the page as any change does: the pin never backdates it', () => {
    s.write('legal.html', page('Legal', 'Legal words, revised again. At a glance: the short version.', 'Terms'));
    const d = s.commit('a real change to the legal words', '2026-01-13T10:00:00-0600');
    s.build(d, '2026-01-13T17:00:00Z');
    const r = s.run('--manage', 'legal.html', '--write');
    assert.ok(r.ok, r.out);
    const e = s.registry().pages['legal.html'];
    assert.equal(e.modified, '2026-01-13');
    assert.deepEqual(e.pin.over, [c], 'the pin is kept, and still names only the template commit');
    assert.equal(flags('legal.html'), '  ');
  });

  await t.test('an edit undone before the push never went live: the date stays', () => {
    s.write('page.html', page('Page', 'Page words.', 'Page'));
    const e1 = s.commit('a page', '2026-01-14T10:00:00-0600');
    s.build(e1, '2026-01-14T17:00:00Z');
    s.write('page.html', page('Page', 'Page words, edited.', 'Page'));
    s.commit('an edit', '2026-01-15T09:00:00-0600');
    s.write('page.html', page('Page', 'Page words.', 'Page'));
    const e3 = s.commit('the edit undone', '2026-01-15T10:00:00-0600');
    s.build(e3, '2026-01-15T17:00:00Z'); // one push, both commits
    s.setEntry('page.html', { published: '2026-01-14', modified: '2026-01-14', managed: false, fp: s.hashOf('page.html'), evidence: { published: 'seed' } });
    s.commit('the registry', '2026-01-15T11:00:00-0600');
    const r = s.run('--manage', 'page.html', '--write');
    assert.ok(r.ok, r.out);
    assert.equal(s.registry().pages['page.html'].modified, '2026-01-14');
    assert.equal(flags('page.html'), '  ');
  });

  await t.test('words pushed before the build dated them settle on the build that took them live, not a later one', () => {
    s.write('page.html', page('Page', 'Page words, new.', 'Page'));
    const f = s.commit('new words, pushed without the build', '2026-01-16T10:00:00-0600');
    s.build(f, '2026-01-16T17:00:00Z');
    // the build dates them a day later (pending); its commit goes live on Jan 20
    const reg = s.registry();
    Object.assign(reg.pages['page.html'], { modified: '2026-01-17', modifiedAt: '2026-01-17T18:00:00Z', fp: s.hashOf('page.html'), pending: true });
    s.write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
    const g = s.commit("the build's stamp", '2026-01-17T12:00:00-0600');
    s.build(g, '2026-01-20T17:00:00Z');
    const r = s.run('--settle', '--write');
    assert.ok(r.ok, r.out);
    const e = s.registry().pages['page.html'];
    assert.deepEqual([e.modified, e.modifiedAt, e.pending], ['2026-01-16', '2026-01-16T17:00:00Z', undefined]);
    assert.equal(flags('page.html'), '  ', '--settle and --report agree');
  });

  await t.test('A -> B (live) -> A: the words that come back settle on the build that served them again', () => {
    s.write('page.html', page('Page', 'Page words.', 'Page'));
    const reg = s.registry();
    Object.assign(reg.pages['page.html'], { modified: '2026-01-21', modifiedAt: '2026-01-21T18:00:00Z', fp: s.hashOf('page.html'), pending: true });
    s.write('tools/page-dates.json', JSON.stringify(reg, null, 2) + '\n');
    const h = s.commit('back to the first words', '2026-01-21T12:00:00-0600');
    let r = s.run('--settle', '--write');
    assert.match(r.out, /page\.html: still pending/, 'the Jan 14-15 builds served these words, but B was live after them');
    s.build(h, '2026-01-22T17:00:00Z');
    r = s.run('--settle', '--write');
    assert.ok(r.ok, r.out);
    const e = s.registry().pages['page.html'];
    assert.deepEqual([e.modified, e.pending], ['2026-01-22', undefined]);
  });
});
