#!/usr/bin/env node
/*
 * page-dates.mjs — keeps tools/page-dates.json, the registry every page date of danceifyapp.com comes from, true to
 * the site's history (see "Dates" in tools/build-site-meta.js).
 *
 *   node tools/page-dates.mjs --report [page …]          each page's registry dates beside the dates its history gives;
 *                                                        writes nothing
 *   node tools/page-dates.mjs --manage <page …> [--write] give the named pages (repo paths, e.g. blog/faq.html, or a
 *                                                        folder prefix such as dance-styles/) the dates their history
 *                                                        gives and mark them managed; without --write it only prints.
 *                                                        A page whose words the build has dated and that waits for
 *                                                        --settle (pending) keeps that date and takes its first-publish
 *                                                        date from the build log.
 *   node tools/page-dates.mjs --settle [--write]         after a push is live: each pending entry takes the moment its
 *                                                        words went live (as --report finds it), or stays pending
 *   node tools/page-dates.mjs --refingerprint [--write]  after contentFingerprint itself changed (tools/build-site-meta.js):
 *                                                        record each page's new fingerprint, moving no date. Only for a
 *                                                        page whose file is as committed and whose stored fingerprint is
 *                                                        what the previous fingerprint code gives that committed file
 *                                                        (so a words change committed without a build is never hidden)
 *   --builds=<file>   a saved copy of the build log (gh api repos/jrl8085/danceify-site/pages/builds) instead of gh
 *   --words-commit=<commit> --why="<reason>"   with --manage, one page: every commit after this one that changed its
 *                     words changed only shared template words on it (a legal page's "at a glance" panel, ported word
 *                     for word around unchanged legal text), so its words are dated by this commit. The entry keeps
 *                     the commits passed over ("pin": {commit, over, why}); --report and every later --manage pass over
 *                     those commits and no other, so a later change to the page's words dates it as any change does.
 *                     --unpin drops the pin.
 *
 * A page's history, from GitHub Pages' own build log and git (each successful build's copy of the page):
 *   published  the finish of the first build that held the page's file: the moment it first went live, so it can
 *              never backdate the page;
 *   modified   the finish of the first build of the newest run of builds that served the page's current words
 *              (contentFingerprint): the moment those words went live. A commit that changed only markup, chrome,
 *              date lines or typography changes no words; an edit undone before it was pushed never went live; words
 *              pushed before a build dated them count from the moment they went live.
 * Days are the site's day, US Central (America/Chicago). Run from the repo root after `git fetch`, so git has every
 * build's commit. Needs git and, for --report, --manage and --settle without --builds, the GitHub CLI signed in.
 * Node 18+. Tests: node --test tools/verify/page-dates.test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tool = require('./build-site-meta.js');
const FILE = path.join(ROOT, tool.DATES_FILE);
const REPO = 'jrl8085/danceify-site';

const args = process.argv.slice(2);
const mode = ['--report', '--manage', '--settle', '--refingerprint'].find((m) => args.includes(m));
const WRITE = args.includes('--write');
const buildsArg = (args.find((a) => a.startsWith('--builds=')) || '').slice('--builds='.length);
const named = args.filter((a) => !a.startsWith('--'));
const wordsCommit = (args.find((a) => a.startsWith('--words-commit=')) || '').slice('--words-commit='.length);
const why = (args.find((a) => a.startsWith('--why=')) || '').slice('--why='.length);
const UNPIN = args.includes('--unpin');
const fail = (msg) => {
  console.error(`page-dates: ${msg}`);
  process.exit(1);
};
if (!mode) {
  console.error('usage: node tools/page-dates.mjs --report [page …] | --manage <page …> [--write] [--words-commit=<c> --why="…"] [--unpin] | --settle [--write] | --refingerprint [--write]  [--builds=<file>]');
  process.exit(2);
}
if (wordsCommit && (mode !== '--manage' || named.length !== 1 || !why)) fail('--words-commit needs --manage, exactly one page and --why="<reason>"');

const git = (a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const show = (ref, rel) => {
  const r = git(['show', `${ref}:${rel}`]);
  return r.status === 0 ? r.stdout : null;
};
const fpOf = (ref, rel) => {
  const t = show(ref, rel);
  return t === null ? null : tool.fingerprintHash(t);
};
const fullHash = (ref) => {
  const r = git(['rev-parse', '--verify', '-q', `${ref}^{commit}`]);
  return r.status === 0 ? r.stdout.trim() : null;
};
const short = (h) => h.slice(0, 7);

// The registry first: one that does not parse stops here, before anything is written (build-site-meta.js throws).
let reg;
try {
  reg = tool.dateRegistry();
} catch (e) {
  fail(e.message);
}
const pages = tool.listHtml().filter((rel) => rel !== '404.html');
const pick = (list) => (list.length ? pages.filter((rel) => list.some((n) => rel === n || (n.endsWith('/') && rel.startsWith(n)))) : pages);
const save = () => {
  if (WRITE) {
    fs.writeFileSync(FILE, tool.serializeRegistry(reg));
    console.log(`wrote ${tool.DATES_FILE}; now run node tools/build-site-meta.js (it writes the pages' dates) and --check`);
  } else console.log('dry run: nothing written (add --write)');
};

// --refingerprint needs no build log.
if (mode === '--refingerprint') {
  // The fingerprint code that wrote the stored fingerprints: build-site-meta.js as of the commit that last changed the
  // registry file. A stored fingerprint is replaced only when that code, run on the committed page, gives it.
  const last = git(['log', '-1', '--format=%H', '--', tool.DATES_FILE]).stdout.trim();
  if (!last) fail(`${tool.DATES_FILE} has never been committed, so there is no earlier fingerprint code to check against`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-dates-old-'));
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.writeFileSync(path.join(dir, 'tools', 'build-site-meta.js'), show(last, 'tools/build-site-meta.js') || '');
  const old = require(path.join(dir, 'tools', 'build-site-meta.js'));
  let n = 0;
  const refused = [];
  for (const rel of pages) {
    const e = reg.pages[rel];
    if (!e) continue;
    const now = tool.fingerprintHash(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    if (e.fp === now) continue;
    const head = show('HEAD', rel);
    if (git(['diff', '--quiet', 'HEAD', '--', rel]).status !== 0 || head === null) refused.push(`${rel}: the file differs from HEAD; build (which dates a words change) or commit first`);
    else if (old.fingerprintHash(head) !== e.fp) refused.push(`${rel}: its committed words were never dated (the stored fingerprint is not what ${short(last)}'s code gives it); build with that code first`);
    else {
      e.fp = now;
      n++;
      console.log(`${rel}: fingerprint recorded again (no date moved)`);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  for (const r of refused) console.error(`refused: ${r}`);
  console.log(`${n} page(s) re-fingerprinted${refused.length ? `, ${refused.length} refused` : ''}`);
  if (refused.length) process.exit(1);
  save();
  process.exit(0);
}

function readBuilds() {
  let raw;
  if (buildsArg) raw = fs.readFileSync(buildsArg, 'utf8');
  else {
    const r = spawnSync('gh', ['api', `repos/${REPO}/pages/builds?per_page=100`, '--paginate'], { encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) fail(`gh api failed: ${(r.stderr || '').trim()}`);
    raw = r.stdout.replace(/\]\s*\[/g, ','); // --paginate puts the pages' arrays one after another
  }
  return JSON.parse(raw)
    .filter((b) => b.status === 'built' && b.commit)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}
const builds = readBuilds();
if (!builds.length) fail('the build log has no successful build');
const finish = (b) => b.updated_at || b.created_at;

// Each build's files (path -> blob), and each blob's words, read once.
const filesOf = new Map();
for (const b of builds) {
  const ls = git(['ls-tree', '-r', '-z', b.commit]);
  if (ls.status !== 0) fail(`git does not have build commit ${short(b.commit)}: run git fetch`);
  const files = new Map();
  for (const entry of ls.stdout.split('\0')) {
    const tab = entry.indexOf('\t');
    if (tab < 0) continue;
    const [, type, sha] = entry.slice(0, tab).split(' ');
    if (type === 'blob') files.set(entry.slice(tab + 1), sha);
  }
  filesOf.set(b.commit, files);
}
const blobWords = new Map();
function wordsOfBlob(sha) {
  if (!blobWords.has(sha)) {
    const r = git(['cat-file', 'blob', sha]);
    blobWords.set(sha, r.status === 0 ? tool.fingerprintHash(r.stdout) : null);
  }
  return blobWords.get(sha);
}
// The page's words in each build, oldest build first: a fingerprint, or null where the build did not hold the file.
const wordsByBuild = (rel) =>
  builds.map((b) => {
    const sha = filesOf.get(b.commit).get(rel);
    return sha ? wordsOfBlob(sha) : null;
  });
// The first build of the newest run of builds that served `fp` (the last build must serve it), or -1.
function liveSince(fps, fp) {
  let s = fps.length - 1;
  if (fps[s] !== fp) return -1;
  while (s > 0 && fps[s - 1] === fp) s--;
  return s;
}

// The commits after `from` up to `to` that changed the page's words (each against its parent), newest first.
function wordsCommits(from, to, rel) {
  return git(['log', '--format=%H %s', from ? `${from}..${to}` : to, '--', rel])
    .stdout.split('\n')
    .filter(Boolean)
    .map((l) => ({ hash: l.slice(0, 40), subject: l.slice(41) }))
    .filter((c) => {
      const now = fpOf(c.hash, rel);
      return now === null || now !== fpOf(`${c.hash}^`, rel);
    });
}

// A pinned entry's commits to pass over, as full hashes; an Error when one is not a commit here.
function pinOf(rel, e) {
  if (!e || !e.pin) return null;
  const over = (e.pin.over || []).map((h) => [h, fullHash(h)]);
  const bad = over.find(([, full]) => !full);
  if (!over.length || bad) throw new Error(`${rel}: its pin ${bad ? `names ${bad[0]}, which is not a commit here` : 'passes over no commit'}; mend it or --manage it with --unpin`);
  return { over: over.map(([, full]) => full) };
}

// What the page's history gives: published and modified moments, and the builds and commits behind them. `pin`
// ({ over: [full hashes] }): a change into the current words made only by those commits is passed over.
function history(rel, pin) {
  const out = { published: null, publishedAt: null, publishedBuild: null, modified: null, modifiedAt: null, modifiedBuild: null, modifiedCommit: null, passedOver: [], note: '' };
  const fps = wordsByBuild(rel);
  const first = fps.findIndex((f) => f !== null);
  if (first < 0) {
    out.note = 'never in a Pages build';
    return out;
  }
  Object.assign(out, { publishedAt: finish(builds[first]), published: tool.siteDay(finish(builds[first])), publishedBuild: short(builds[first].commit) });
  const head = fpOf('HEAD', rel);
  let s = head === null ? -1 : liveSince(fps, head);
  if (s < 0) {
    const c = head === null ? null : wordsCommits(builds[builds.length - 1].commit, 'HEAD', rel)[0];
    out.note = head === null ? 'not in HEAD' : `its words in HEAD${c ? ` (${short(c.hash)} ${c.subject.slice(0, 60)})` : ''} are not live yet`;
    return out;
  }
  for (;;) {
    const appeared = s === 0 || fps[s - 1] === null;
    const changes = wordsCommits(s > 0 ? builds[s - 1].commit : null, builds[s].commit, rel);
    if (!appeared && pin && changes.length && changes.every((c) => pin.over.includes(c.hash))) {
      out.passedOver.push(...changes.map((c) => short(c.hash)));
      s--;
      while (s > 0 && fps[s - 1] === fps[s]) s--;
      continue;
    }
    out.modifiedCommit = changes.length ? `${short(changes[0].hash)} ${changes[0].subject.slice(0, 80)}` : `the words of build ${short(builds[s].commit)}`;
    break;
  }
  Object.assign(out, { modifiedAt: finish(builds[s]), modified: tool.siteDay(finish(builds[s])), modifiedBuild: short(builds[s].commit) });
  return out;
}

if (mode === '--report') {
  for (const rel of pick(named)) {
    const e = reg.pages[rel] || {};
    let h;
    try {
      h = history(rel, pinOf(rel, e));
    } catch (err) {
      console.log(`!! ${rel}: ${err.message}`);
      continue;
    }
    const flag = (a, b) => (a === b ? ' ' : '*');
    const pinned = e.pin ? ` pinned to ${short(e.pin.commit || '')}, passing over ${(e.pin.over || []).map(short).join(', ')}` : '';
    console.log(`${flag(e.published, h.published)}${flag(e.modified, h.modified)} ${rel}  registry ${e.published || '-'} / ${e.modified || '-'}${e.managed ? ' managed' : ''}${e.pending ? ' pending' : ''}${pinned}  history ${h.published || '-'} / ${h.modified || '-'}  (${h.modifiedCommit || h.note || 'no words change'})`);
  }
  console.log('* = the registry differs from the history (first column published, second modified); a pending page differs until it is settled');
}

if (mode === '--manage') {
  const list = pick(named);
  if (!named.length || !list.length) fail('--manage needs the pages (repo paths or folder prefixes ending in /)');
  let newPin = null;
  if (wordsCommit) {
    const rel = list[0];
    const c = fullHash(wordsCommit);
    if (!c) fail(`--words-commit=${wordsCommit} is not a commit`);
    if (git(['merge-base', '--is-ancestor', c, 'HEAD']).status !== 0) fail(`--words-commit=${wordsCommit} is not in HEAD's history`);
    const now = fpOf(c, rel);
    if (now === null) fail(`${rel}: ${short(c)} does not hold it`);
    if (now === fpOf(`${c}^`, rel)) fail(`${rel}: ${short(c)} did not change its words`);
    const over = wordsCommits(c, 'HEAD', rel).map((x) => x.hash);
    if (!over.length) fail(`${rel}: ${short(c)} is the newest change to its words already; there is nothing to pass over`);
    newPin = { commit: c, over, why };
  }
  for (const rel of list) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const fp = tool.fingerprintHash(html);
    const e = reg.pages[rel] || {};
    const was = `${e.published || '-'} / ${e.modified || '-'}${e.managed ? ' managed' : ''}${e.pending ? ' pending' : ''}`;
    if (e.pending && e.fp === fp) {
      // words the build has dated and that wait for --settle: that date stands; the first-publish date comes from the
      // log when the page has been live
      const fps = wordsByBuild(rel);
      const first = fps.findIndex((f) => f !== null);
      if (first >= 0) Object.assign(e, { published: tool.siteDay(finish(builds[first])), publishedAt: finish(builds[first]), evidence: { ...(e.evidence || {}), published: `first live in Pages build ${short(builds[first].commit)} (finished ${finish(builds[first])})` } });
      e.managed = true;
      reg.pages[rel] = e;
      console.log(`${rel}: ${was}  ->  ${e.published} / ${e.modified} managed pending  (its words change waits for --settle)`);
      continue;
    }
    if (fpOf('HEAD', rel) !== fp) fail(`${rel}: its words differ from HEAD's and the build has not dated them; run node tools/build-site-meta.js first`);
    let pin = null;
    let pinData = null;
    try {
      if (newPin) [pin, pinData] = [{ over: newPin.over }, newPin];
      else if (!UNPIN && e.pin) [pin, pinData] = [pinOf(rel, e), e.pin];
    } catch (err) {
      fail(err.message);
    }
    const h = history(rel, pin);
    if (!h.published || !h.modified) fail(`${rel}: no live history (${h.note || 'never in a Pages build'}); a page not yet live keeps the date its build gave it`);
    reg.pages[rel] = {
      published: h.published,
      modified: h.modified,
      managed: true,
      fp,
      publishedAt: h.publishedAt,
      modifiedAt: h.modifiedAt,
      ...(pinData ? { pin: pinData } : {}),
      evidence: {
        published: `first live in Pages build ${h.publishedBuild} (finished ${h.publishedAt})`,
        modified: `${h.modifiedCommit}; live in Pages build ${h.modifiedBuild} (finished ${h.modifiedAt})${h.passedOver.length ? `; passed over ${h.passedOver.join(', ')}: ${pinData.why}` : ''}`,
      },
    };
    console.log(`${rel}: ${was}  ->  ${h.published} / ${h.modified} managed${h.passedOver.length ? ` (passing over ${h.passedOver.join(', ')})` : ''}  (${h.modifiedCommit})`);
  }
  save();
}

if (mode === '--settle') {
  for (const [rel, e] of Object.entries(reg.pages)) {
    if (!e.pending) continue;
    const fps = wordsByBuild(rel);
    // its words went live with the first build of the newest run of builds that served them; until the latest build
    // serves them, they are not live
    const s = liveSince(fps, e.fp);
    if (s < 0) {
      console.log(`${rel}: still pending (no Pages build has taken these words live yet)`);
      continue;
    }
    const was = `${e.published} / ${e.modified}`;
    // a page never live before (its entry has no build-log evidence of publication): its first-publish moment is the
    // first build that held the file, never the day a build first dated it
    if (!(e.evidence && e.evidence.published)) {
      const first = fps.findIndex((f) => f !== null);
      e.publishedAt = finish(builds[first]);
      e.published = tool.siteDay(e.publishedAt);
      e.evidence = { ...(e.evidence || {}), published: `first live in Pages build ${short(builds[first].commit)} (finished ${e.publishedAt})` };
    }
    const b = builds[s];
    e.modifiedAt = finish(b);
    e.modified = tool.siteDay(e.modifiedAt);
    e.evidence = { ...(e.evidence || {}), modified: `words live in Pages build ${short(b.commit)} (finished ${e.modifiedAt})` };
    delete e.pending;
    delete e.prev;
    console.log(`${rel}: settled ${was} -> ${e.published} / ${e.modified} (build ${short(b.commit)} finished ${e.modifiedAt})`);
  }
  save();
}
