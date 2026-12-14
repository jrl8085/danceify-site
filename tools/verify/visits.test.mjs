// node --test tools/verify/visits.test.mjs
// assets/visits.js: the campaign (Apple's ct) of every page on disk, the campaign parameters on an App Store link,
// and where on the page a link sits. Run from the repo root.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ID, PROVIDER_ID, pageKey, campaignFor, withCampaign, locationOf } from '../../assets/visits.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = new Set(['tools', 'videos', 'assets', 'media', 'shots', 'node_modules']);
const LANGS = ['de', 'fr', 'it', 'es', 'pt-br', 'ko', 'ja'];

function pages(dir = ROOT, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) {
      if (!rel && SKIP.has(e.name)) continue;
      out.push(...pages(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name));
    } else if (e.name.endsWith('.html')) out.push(rel ? `${rel}/${e.name}` : e.name);
  }
  return out;
}
// the address a visitor has for a file: /de/faq.html, /dance-styles/tango/ (index.html left off, as the site links it)
const urlOf = (file) => '/' + file.replace(/(^|\/)index\.html$/, '$1');

test('a page and its translations are one group', () => {
  assert.equal(pageKey('/'), '');
  assert.equal(pageKey('/index.html'), '');
  assert.equal(pageKey('/fr/'), '');
  assert.equal(pageKey('/pt-br/index.html'), '');
  assert.equal(pageKey('/faq.html'), 'faq');
  assert.equal(pageKey('/de/faq.html'), 'faq');
  assert.equal(pageKey('/dance-styles/tango/'), 'dance-styles/tango');
  assert.equal(pageKey('/dance-styles/tango/index.html?x=1#how'), 'dance-styles/tango');
  assert.equal(pageKey('/JA/AI-Cat-Dance/'), 'ai-cat-dance');
});

test('the campaigns the founder will read in App Store Connect', () => {
  assert.equal(campaignFor('/'), 'site-home');
  assert.equal(campaignFor('/ko/'), 'site-home');
  assert.equal(campaignFor('/faq.html'), 'site-faq');
  assert.equal(campaignFor('/dance-styles/'), 'site-styles');
  assert.equal(campaignFor('/dance-styles/tango/'), 'site-style-tango');
  assert.equal(campaignFor('/dance-styles/belly-dance/'), 'site-style-belly-dance');
  assert.equal(campaignFor('/blog/'), 'site-blog');
  assert.equal(campaignFor('/blog/danceify-pricing-explained.html'), 'site-blog-pricing');
  assert.equal(campaignFor('/ai-dance-app-without-subscription/'), 'site-no-subscription');
  assert.equal(campaignFor('/es/make-my-dog-dance-video/'), 'site-make-my-dog-dance');
  assert.equal(campaignFor('/privacy.html'), 'site-privacy');
  // the 404 page answers for any address
  assert.equal(campaignFor('/no/such/page', true), 'site-404');
  assert.equal(campaignFor('/404.html'), 'site-404');
});

test('every page on disk: a campaign Apple takes, one per page group', () => {
  const files = pages();
  assert.ok(files.length >= 96, `found ${files.length} pages`);
  const byCampaign = new Map();
  for (const f of files) {
    const ct = campaignFor(urlOf(f));
    assert.match(ct, /^site-[a-z0-9]+(?:-[a-z0-9]+)*$/, `${f}: ${ct}`);
    assert.ok(ct.length <= 30, `${f}: ${ct} is ${ct.length} characters (Apple's limit is 30)`);
    // the same campaign whether the address ends in index.html or not
    assert.equal(campaignFor('/' + f), ct, f);
    const key = pageKey(urlOf(f));
    if (!byCampaign.has(ct)) byCampaign.set(ct, new Set());
    byCampaign.get(ct).add(key);
  }
  for (const [ct, keys] of byCampaign) assert.equal(keys.size, 1, `${ct} is shared by different pages: ${[...keys].join(', ')}`);
  // a translation shares its English page's campaign
  for (const f of files) {
    const first = f.split('/')[0];
    if (!LANGS.includes(first)) continue;
    const english = f.slice(first.length + 1);
    if (fs.existsSync(path.join(ROOT, english))) assert.equal(campaignFor(urlOf(f)), campaignFor(urlOf(english)), f);
  }
});

test('a page nobody listed still gets a campaign that fits', () => {
  const ct = campaignFor('/a-brand-new-page-with-a-very-long-name-indeed/');
  assert.ok(ct.length <= 30);
  assert.match(ct, /^site-[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(campaignFor('/blog/some_new Post!.html'), 'site-blog-some-new-post');
});

test('Apple campaign parameters on an App Store link', () => {
  const plain = `https://apps.apple.com/app/id${APP_ID}`;
  assert.equal(withCampaign(plain, 'site-home'), `${plain}?pt=${PROVIDER_ID}&ct=site-home&mt=8`);
  // a custom product page keeps ?ppid= first: tools/build-site-meta.js and /check-app read it there
  const ppid = '66df02bb-1e19-46f8-94c3-ccd75db0a0ba';
  assert.equal(withCampaign(`${plain}?ppid=${ppid}`, 'site-ai-cat-dance'), `${plain}?ppid=${ppid}&pt=${PROVIDER_ID}&ct=site-ai-cat-dance&mt=8`);
  // doing it twice changes nothing, and an old campaign is replaced
  const once = withCampaign(`${plain}?ppid=${ppid}`, 'site-faq');
  assert.equal(withCampaign(once, 'site-faq'), once);
  assert.equal(withCampaign(`${plain}?pt=1&ct=old&mt=8`, 'site-faq'), `${plain}?pt=${PROVIDER_ID}&ct=site-faq&mt=8`);
  // another parameter is kept, after ppid
  assert.equal(withCampaign(`${plain}?l=de`, 'site-home'), `${plain}?l=de&pt=${PROVIDER_ID}&ct=site-home&mt=8`);
  // Apple's own long form of the address
  assert.equal(withCampaign(`https://apps.apple.com/us/app/danceify/id${APP_ID}`, 'site-home'), `https://apps.apple.com/us/app/danceify/id${APP_ID}?pt=${PROVIDER_ID}&ct=site-home&mt=8`);
  // not ours, not the App Store, not an address: left alone
  assert.equal(withCampaign('https://apps.apple.com/app/id123456789', 'site-home'), 'https://apps.apple.com/app/id123456789');
  assert.equal(withCampaign('https://example.com/app/id6760788471', 'site-home'), 'https://example.com/app/id6760788471');
  assert.equal(withCampaign('/faq.html', 'site-home'), '/faq.html');
});

test('where a link sits', () => {
  // an element that answers closest() from a list of its ancestors' selectors
  const el = (selectors, sectionId) => ({
    closest: (sel) => (sel === 'section[id]' ? (sectionId ? { id: sectionId } : null) : selectors.includes(sel) ? {} : null),
  });
  assert.equal(locationOf(el(['header'])), 'nav');
  assert.equal(locationOf(el(['nav.actionbar'])), 'sticky-bar');
  assert.equal(locationOf(el(['.hero'], 'top')), 'hero');
  assert.equal(locationOf(el(['footer', '.closing__cta'])), 'closing');
  assert.equal(locationOf(el(['footer'])), 'footer');
  assert.equal(locationOf(el([], 'how')), 'section:how');
  assert.equal(locationOf(el([])), 'body');
  assert.equal(locationOf(null), 'body');
});
