/*
  visits.js: anonymous visit counts and App Store attribution. site.js loads it on every page.

  1. Visit counts without cookies. PostHog (project 413995, the app's project) gets a $pageview for each page and
     a $pageleave when it is left. persistence is 'memory': nothing is written to cookies, localStorage or
     sessionStorage, and a visitor is not recognised on the next page or the next visit, so "visitors" in PostHog
     counts page loads, not people. Off: autocapture, session recording, heatmaps, surveys, feature flags,
     performance and exception capture. Every event carries site_env ('live', or 'test' below), ct (the page's
     campaign, below) and page_lang.
  2. app_store_click for a click on any App Store link, with page_path, button_location (nav, hero, sticky-bar,
     closing, footer, section:<id> or body), ppid (the custom product page, when the link names one) and
     data_event (the link's Google Analytics label). Google Analytics' own app_store_click, sent by the pages'
     inline snippet, is separate and unchanged.
  3. Apple's campaign parameters on every App Store link, added when the page loads: pt (the developer account's
     provider ID), ct (the page's campaign: site-home, site-style-tango, ...; 30 characters at most, Apple's limit)
     and mt=8, after the page's ?ppid= when it has one. App Store Connect then shows the downloads each page
     brought (Analytics > Acquisition > Campaigns; a campaign appears once 5 different Apple Accounts have
     installed through it). A page and its translations share one campaign. The HTML keeps the plain link on
     purpose: crawlers and answer engines read the canonical App Store address, tools/build-site-meta.js and
     /check-app read ?ppid= as before, and no page's fingerprint changes.

  PostHog runs on danceifyapp.com only, so previews and local checks never reach the live project. On localhost,
  ?visits=test turns it on with site_env 'test': that is how a change here is checked before it is published.
  The campaign parameters are added everywhere.

  The pure functions are exported for tools/verify/visits.test.mjs (node --test tools/verify/visits.test.mjs).
*/

export const APP_ID = '6760788471';
// App Store Connect > Analytics > Acquisition > Campaigns > "+" (Generate a Campaign Link) shows it as pt=.
export const PROVIDER_ID = '128663970';
// The project's public key, the one the iOS app ships with: it can only send events.
const POSTHOG_KEY = 'phc_tjaPixytuXJV5fyxuoEmpC3uaSVzFmVoBBBgvbLnW3Ab';
const POSTHOG_HOST = 'https://us.i.posthog.com';
const LANGS = ['de', 'fr', 'it', 'es', 'pt-br', 'ko', 'ja'];
// Pages whose own path would pass Apple's 30 characters, or reads better short.
const SHORT = {
  'ai-dance-app-without-subscription': 'no-subscription',
  'dancing-dogs-alternative': 'dancing-dogs-alt',
  'viggle-alternative': 'viggle-alt',
  'wigglepet-alternative': 'wigglepet-alt',
  'jingle-bells-dog-cat-dance': 'jingle-bells',
  'make-my-dog-dance-video': 'make-my-dog-dance',
  'dance-styles': 'styles',
  'blog/ai-dance-video-from-photo-free': 'blog-free-dance-video',
  'blog/best-ai-dance-generators': 'blog-best-ai-generators',
  'blog/christmas-dance-video-from-a-photo': 'blog-christmas',
  'blog/danceify-pricing-explained': 'blog-pricing',
  'blog/how-to-make-ai-dance-video': 'blog-how-to',
  'blog/is-danceify-on-android': 'blog-android',
  'blog/make-baby-dance-video': 'blog-baby-dance-video',
  'blog/make-dog-dance-video': 'blog-dog-dance-video',
  'blog/tiktok-dance-video-from-a-photo': 'blog-tiktok',
};

// "/de/dance-styles/tango/index.html" -> "dance-styles/tango"; "/" and "/fr/" -> "" (a page and its translations
// are one group)
export function pageKey(pathname) {
  const parts = String(pathname || '/').toLowerCase().split(/[?#]/)[0].split('/').filter(Boolean);
  if (parts.length && LANGS.includes(parts[0])) parts.shift();
  if (parts.length && parts[parts.length - 1] === 'index.html') parts.pop();
  if (parts.length) parts[parts.length - 1] = parts[parts.length - 1].replace(/\.html$/, '');
  return parts.join('/');
}

// The page's campaign (Apple's ct): "site-" and a name of lowercase letters, digits and hyphens, 30 characters at
// most. A page this list has never heard of gets its own path, cut to fit.
export function campaignFor(pathname, is404 = false) {
  if (is404) return 'site-404';
  const key = pageKey(pathname);
  let name;
  if (!key) name = 'home';
  else if (SHORT[key]) name = SHORT[key];
  else if (key.startsWith('dance-styles/')) name = 'style-' + key.slice('dance-styles/'.length);
  else name = key;
  name = name.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return ('site-' + (name || 'home')).slice(0, 30).replace(/-+$/, '');
}

// An App Store link to Danceify with Apple's campaign parameters: ?ppid= stays first, then pt, ct and mt. Any
// other address comes back as it was.
export function withCampaign(href, ct) {
  let u;
  try {
    u = new URL(href, 'https://danceifyapp.com/');
  } catch {
    return href;
  }
  if (u.hostname !== 'apps.apple.com' || !u.pathname.includes('/id' + APP_ID)) return href;
  const q = new URLSearchParams();
  const ppid = u.searchParams.get('ppid');
  if (ppid) q.set('ppid', ppid);
  for (const [k, v] of u.searchParams) if (!['ppid', 'pt', 'ct', 'mt'].includes(k)) q.append(k, v);
  q.set('pt', PROVIDER_ID);
  q.set('ct', ct);
  q.set('mt', '8');
  u.search = q.toString();
  return u.toString();
}

// Where on the page a link sits.
export function locationOf(el) {
  if (!el || typeof el.closest !== 'function') return 'body';
  if (el.closest('nav.actionbar')) return 'sticky-bar';
  if (el.closest('header')) return 'nav';
  if (el.closest('.hero')) return 'hero';
  if (el.closest('footer')) return el.closest('.closing__cta') ? 'closing' : 'footer';
  const section = el.closest('section[id]');
  return section ? 'section:' + section.id : 'body';
}

const STORE_LINK = 'a[href*="apps.apple.com"]';
const STUBBED = 'capture register register_once unregister identify alias reset opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing get_distinct_id onFeatureFlags people.set'.split(' ');

// PostHog's loader: window.posthog is a queue until the library arrives, so a call made before then is kept.
function loadPostHog(key, config) {
  const ph = (window.posthog = window.posthog || []);
  if (ph.__SV) return ph;
  ph._i = [];
  ph.init = function (token, options, name) {
    const stub = (target, path) => {
      const parts = path.split('.');
      const owner = parts.length === 2 ? target[parts[0]] : target;
      const method = parts[parts.length - 1];
      owner[method] = function () {
        owner.push([method].concat(Array.prototype.slice.call(arguments, 0)));
      };
    };
    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.src = options.api_host.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
    document.head.appendChild(script);
    let target = ph;
    if (name !== undefined) target = ph[name] = [];
    else name = 'posthog';
    target.people = target.people || [];
    target.toString = (full) => (name === 'posthog' ? 'posthog' : 'posthog.' + name) + (full ? '' : ' (stub)');
    target.people.toString = () => target.toString(1) + '.people (stub)';
    STUBBED.forEach((path) => stub(target, path));
    ph._i.push([token, options, name]);
  };
  ph.__SV = 1;
  ph.init(key, config);
  return ph;
}

function start() {
  const links = [...document.querySelectorAll(STORE_LINK)];
  // The 404 page answers for any address, so its path says nothing; its links' labels do (404_nav_appstore_click).
  const is404 = links.some((a) => /^404_/.test(a.getAttribute('data-event') || ''));
  const ct = campaignFor(location.pathname, is404);
  const storeLink = (target) => (target && typeof target.closest === 'function' ? target.closest(STORE_LINK) : null);
  const addCampaign = (a) => {
    const href = a.getAttribute('href');
    const tagged = withCampaign(href, ct);
    if (tagged !== href) a.setAttribute('href', tagged);
  };
  links.forEach(addCampaign);
  // A link the page adds or copies later gets its parameters as it is pressed, before it is followed.
  const pressed = (e) => {
    const a = storeLink(e.target);
    if (a) addCampaign(a);
  };
  for (const type of ['pointerdown', 'click', 'auxclick']) document.addEventListener(type, pressed, true);

  const host = location.hostname;
  const live = host === 'danceifyapp.com' || host === 'www.danceifyapp.com';
  const test = (host === 'localhost' || host === '127.0.0.1') && new URLSearchParams(location.search).get('visits') === 'test';
  if (!live && !test) return;

  const ph = loadPostHog(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    ui_host: 'https://us.posthog.com',
    persistence: 'memory',
    person_profiles: 'identified_only',
    // the page view is sent below, after the properties every event carries are set
    capture_pageview: false,
    capture_pageleave: true,
    autocapture: false,
    rageclick: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    enable_heatmaps: false,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_performance: false,
    capture_exceptions: false,
    advanced_disable_flags: true,
    advanced_disable_feature_flags: true,
    advanced_disable_feature_flags_on_first_load: true,
    advanced_disable_toolbar_metrics: true,
  });
  ph.register({ site: 'danceifyapp.com', site_env: live ? 'live' : 'test', ct, page_lang: document.documentElement.lang || 'en' });
  ph.capture('$pageview');

  const clicked = (e) => {
    if (e.type === 'auxclick' && e.button !== 1) return;
    const a = storeLink(e.target);
    if (!a) return;
    let ppid = null;
    try {
      ppid = new URL(a.href).searchParams.get('ppid');
    } catch {}
    window.posthog.capture(
      'app_store_click',
      { page_path: location.pathname, button_location: locationOf(a), ppid, data_event: a.getAttribute('data-event') || null },
      { transport: 'sendBeacon', send_instantly: true },
    );
  };
  document.addEventListener('click', clicked, true);
  document.addEventListener('auxclick', clicked, true);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  try {
    start();
  } catch (e) {
    console.warn('visits.js', e);
  }
}
