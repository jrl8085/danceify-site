#!/usr/bin/env node
/*
 * build-site-meta.js — derives the site's cross-page metadata from the HTML on disk.
 *
 * Run from the repo root:
 *
 *   node tools/build-site-meta.js            build everything (see steps below)
 *   node tools/build-site-meta.js --check    validate, print a summary, exit 1 on a problem
 *
 * Optional flags:
 *   --exclude=blog,de,fr   leave the pages under these top-level dirs untouched and, with
 *                          --check, do not report their problems (they are still READ for
 *                          the sitemap, llms.txt, feed.xml and the hreflang groups of other
 *                          pages). Use it while someone else is editing those directories;
 *                          the final run should go without it.
 *   --schema | --dates | --hreflang | --icons | --rating | --googlebot | --redirects | --sitemap | --llms | --feed
 *                          run only the named step(s) instead of all of them.
 *   --check --strict       hold every page to the new templates' rules (below), not only the
 *                          pages already built on them: the run before launch (it also fails a
 *                          VideoObject with no uploadDate, so LAUNCH_DATE must be set).
 *
 * Launch day (plan 9.4, before the final build): set LAUNCH_DATE (the launch day, or the push
 * time with its UTC offset) and LAUNCH_BASE (git rev-parse origin/main: the main the launch
 * replaces) below, then node tools/build-site-meta.js, --check --strict, and commit them with
 * the build. Every clip the launch brings (a file or clip URL origin/main never had) then
 * carries LAUNCH_DATE as its VideoObject uploadDate, before and after the push; leave both
 * set for good.
 *   --check --base=<ref>   also compare each page's JSON-LD @types with the same file at a git
 *                          ref (origin/main): a type the ref has and the page lacks is a
 *                          problem (HowTo aside); added types and every difference in the
 *                          #org and #app nodes are listed.
 *
 * The pages are every .html file outside tools/, videos/, assets/ (the design kit), media/,
 * shots/, node_modules/ and any folder whose name starts with "." (.git, .taste-skill, .work).
 * A page "on the new system" links /assets/site.css; the 93 pages move to it one template at
 * a time.
 *
 * Steps (all idempotent: running twice changes nothing the second time):
 *   hreflang  For every page group (an English page and its translations at the same path
 *             under de/ fr/ it/ es/ pt-br/ ko/ ja/) with 2+ members, writes the set of
 *             <link rel="alternate" hreflang> tags (+ x-default = the English page, + the
 *             og:locale:alternate tags) of the members Google is shown (English, German,
 *             Japanese and Portuguese; a page hidden from Google names no alternate and is
 *             named by none, and keeps only its content-language meta) between
 *             <!-- hreflang:start --> / <!-- hreflang:end -->
 *             right after the canonical link (the block starts with a content-language meta,
 *             which Bing reads as a language signal), and fills the footer language row between
 *             <!-- footer-langs:start --> (or "footer-langs:start home", the home page's group,
 *             on a page with no translation) and <!-- footer-langs:end -->. A page not yet on
 *             the new system also gets a <nav class="lang-switch"> between
 *             <!-- lang-switch:start --> / <!-- lang-switch:end --> right after </header>; on
 *             the new system the footer row is the only language list. Older hreflang links
 *             and hand-written lang-switch navs are removed. Pages with no translation get no
 *             hreflang block. Every English page not yet on the new system also gets
 *             <!-- footer-langs:start home --> in its footer (before <div class="meta">), which
 *             lists the home page of each language.
 *   icons     The favicon set's block between <!-- icons:start --> / <!-- icons:end --> on every
 *             page (404.html too): right after the hreflang block, else the canonical link, else
 *             the robots meta, else the <title>.
 *   rating    The App Store rating line in every element marked data-rating (the hero's and the
 *             shared close's <p class="t-label" data-rating>), written from tools/rating.json
 *             (tools/rating.mjs) in the page's language: "5.0 ★ App Store (US) · 12 ratings · as of
 *             Nov 27, 2026", with &nbsp; inside each phrase and before each '·', so it breaks only
 *             after a '·'. Text only, never AggregateRating.
 *   googlebot The pages hidden from Google only (GOOGLE_HIDDEN_PAGES: the five comparison pages;
 *             GOOGLE_HIDDEN_LOCALES: every page in Spanish, French, Italian and Korean; Dec 14,
 *             2026) carry <meta name="googlebot" content="noindex"> right after their robots
 *             meta, which still says index, follow: Bing, the AI assistants' crawlers and
 *             visitors read the page as before. No other page carries a googlebot meta, and a
 *             hidden page is left out of sitemap.xml and of every hreflang set.
 *   redirects The pages merged into another (REDIRECTS: the dog, cat, baby and photo pages, merged
 *             into the app page on Dec 14, 2026, in English and the translations Google is
 *             shown; and four English-only pages merged the same day, the no-subscription page
 *             into the pricing guide and three how-to guides into the two that stay). GitHub
 *             Pages cannot answer with an HTTP 301, so the build writes at each old
 *             address a page that forwards at once: an instant meta refresh (Google reads it as a
 *             permanent redirect), a canonical link to the target and a plain link. Such a file is
 *             not a page of the site: no other step reads it, the sitemap does not list it, and
 *             --check fails a link to it. The languages hidden from Google merge the same way, each
 *             into its own app page, which stays hidden (Spanish and Italian on Jan 2, 2027); one
 *             that has not merged yet (UNMERGED_LOCALES: French, Korean) keeps its own pages, and
 *             its footer language rows link the merged page's chapter in the other languages.
 *   schema    Rewrites the Organization (#org) and MobileApplication (#app) nodes of each
 *             page's JSON-LD @graph from the single definition below (marked with
 *             <!-- schema:org --> above the script; the app node carries no date: a date on
 *             every page that moved with every publish was removed Dec 14, 2026), removes a
 *             FAQPage block from every page that is not the FAQ page (faq.html and its
 *             translations: FAQ markup belongs to the FAQ page alone), sets name/description (from <title> and the
 *             meta description), inLanguage, dateModified and, from the picture marked
 *             <img data-primary>, primaryImageOfPage on the page's WebPage node, and on
 *             dance-style pages adds the @graph, BreadcrumbList, og:image and a VideoObject
 *             "#video" for the hero clip: the film marked <video data-vo data-vo-duration>
 *             (its last <source> and its poster), else the first <video> after
 *             <div class="style-hero-video"> (a page not yet on the new system). Its duration is
 *             read from the MP4 (REMOTE_CLIP_SECONDS for clips on other hosts). Every
 *             VideoObject's uploadDate is when its clip was first published here: on the site
 *             before the launch, the commit that added the file or first showed the URL (or
 *             data-vo-upload, a hero clip published before under another file name); a clip the
 *             launch brings, LAUNCH_DATE, and none at all while that is unset (never the page's
 *             date; a hand-written VideoObject of such a clip is held to it too). A hero clip under 9.5 s is a preview:
 *             "<Style> dance preview made with Danceify" with its own description, which gives
 *             its length; a 10-second clip is "<Style> AI dance video made with Danceify" with
 *             the page's meta description. Every other clip a page shows gets "#video-1",
 *             "#video-2" ... (not on the home pages or the style index): a labelled clip
 *             (<video aria-label poster>) and a film of the new system (a [data-film] holding
 *             its <img alt> and its <video poster>), named from that label or alt text; a clip a
 *             hand-written VideoObject already describes is linked by that node's @id. The
 *             WebPage node's "video" lists them all. The blog index's WebPage gets its guides
 *             as an ItemList (mainEntity), in the order of its cards.
 *             Pages that have og:title but no og:image get the site's card
 *             (media/og/default.jpg once it exists, else og-image.png).
 *             index.html and blog/index.html get the RSS <link>.
 *   sitemap   sitemap.xml: every HTML page except 404.html and the pages hidden from Google, with
 *             xhtml:link hreflang entries and <lastmod> = the page's date.
 *             THE DATES (Dec 21, 2026; they replace the date rule of Dec 14): every date comes from
 *             tools/page-dates.json, one entry per page: "published" (the day the page first went live, from
 *             GitHub Pages' build log: tools/page-dates.mjs; written once, never changed), "modified" (the day
 *             its words last changed) and the fingerprint of those words. Each build compares every page's
 *             words (contentFingerprint: the text of its <main>, without chrome, generated text, date lines in
 *             any of the eight languages or typography) with its entry and dates the pages whose words changed
 *             today (pending, until tools/page-dates.mjs --settle gives it the moment its words went live); it
 *             stops when that is more than 3 pages, unless --confirm-content-change. Markup, a title or
 *             description, structured data, the header, menus and footer never move a date; the build never
 *             moves one back, except to give an edit undone before anything else of the page was pushed
 *             (origin/main) its old date again. A page "managed" in the registry also gets its datePublished on its WebPage node
 *             and Article, its Article's dateModified and headline (its <h1>), and every
 *             <time data-date="published|modified"> filled in its language (the dates step). No <priority>.
 *             --check fails a page whose words changed since its entry, a markup date that is not the
 *             registry's, on a managed page a date line written by hand, and a page not yet managed whose words
 *             the build has just dated while it still shows an older "updated" day in any of the eight languages.
 *   llms      llms.txt: regenerates the "Pages in other languages" and "Guides" sections
 *             (between [//]: # (generated:start ...) / (generated:end) lines) and writes
 *             llms-full.txt with the plain text of the English pages (an element marked
 *             data-llms="skip", the page's chrome, is left out).
 *   feed      feed.xml: RSS 2.0 of blog/*.html, newest first.
 *
 * --check, on every page: JSON-LD parses, one block per @type, canonical, lang, title, the icon
 * block, the Smart App Banner meta, every href/src/poster/srcset/imagesrcset, inline url() and
 * site URL is a file GitHub Pages will serve: it resolves letter for letter (Pages is
 * case-sensitive), git tracks it (git ls-files: a git-ignored or never-added file is on this disk
 * only), and no segment of its path starts with "." or is shots or node_modules (.work/,
 * .taste-skill/, .git/: never part of the site); every App Store link of the dog, cat and baby
 * page groups carries the group's ppid first, no unknown ppid, a sound <video data-vo> and
 * <img data-primary>, no VideoObject URL with a #fragment, every data-rating line as tools/rating.json says it; a
 * site URL is the site's in any spelling a browser takes for it (//danceifyapp.com/x as https, http://, the host in
 * any letter case, www.), and the App Store's host likewise; the same file rules for the generated
 * files' URLs, site.css's url()s, the web manifest's icons, logo.png and the icon files, and the
 * sitemap's coverage (every page but 404.html and the pages hidden from Google, and none of
 * those); a FAQPage block on the FAQ page and its translations and on no other page; the googlebot
 * meta on the pages hidden from Google and on no other; exactly one canonical link, to the page
 * itself (none on 404.html); the hreflang sets (none on a hidden page; elsewhere the page itself,
 * only pages Google is shown, x-default the English one, and every page named naming it back). On a page on the new system (every page
 * with --strict) also: robots
 * max-image-preview:large (noindex on 404.html), no HowTo, every FAQPage question visible in
 * <main>, a data-event naming "appstore" on every App Store link, og:image width, height and alt,
 * nothing between </header> and <main>, no lang-switch, a footer language row, no rating line written by hand and
 * one in the close (footer.closing), robots max-snippet:-1; the media rules (no
 * watermarked dancer clip of the 9, no catalog adult or dog preview, no v1 retouch file: dogfix,
 * fixed_, superseded); and every film whose poster is a later frame than its first (the honest
 * pairs; tools/media/manifest.json's posterFrame) carries data-start inside that frame, so
 * site.js starts it on the poster's frame.
 *
 * No dependencies. Node 18+. Required as a module it runs nothing and lends its generators.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://danceifyapp.com';
const APP_STORE_URL = 'https://apps.apple.com/app/id6760788471';
// The launch (plan 5.2 #4 and 9.4). Both stay null until launch day. The launch step sets both, builds, runs
// --check --strict and commits them with the launch build; they never change after that.
//   LAUNCH_DATE  the day the rebuild goes live: "2026-12-08", or the push time with its UTC offset,
//                "2026-12-08T10:30:00-06:00". It is the first publication (VideoObject uploadDate) of every clip the
//                launch brings: a file of this site, or a clip URL on another host, that the main it replaces never had.
//   LAUNCH_BASE  that main: the commit origin/main points at before the launch push (git rev-parse origin/main), so
//                the tool still tells the launch's clips from older ones once they are on main.
// While they are null, a clip not yet on origin/main gets no uploadDate (none is guessed from a page's date);
// --check counts those clips, and --check --strict (the run before launch) fails on them.
const LAUNCH_DATE = "2026-11-30";
const LAUNCH_BASE = "82466c6b76aa15d36100bdef50ef7ae620c17e3d";
// A date, or a time with its UTC offset, as Google asks for VideoObject.uploadDate.
const ISO_WHEN = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2}))?$/;
// The default share card (og:image of a page that names none, and the app node's image): the 1200x630 JPEG that
// tools/media renders (plan 4.5), else the older og-image.png. OG_CARD_ALT says what the card shows (the wordmark,
// "iPhone app" and the four subjects, each dancing whole); og-image.png stays in the repo in case anything links to it.
const OG_CARD = 'media/og/default.jpg';
const OG_CARD_ALT = 'Danceify, iPhone app: a dog and a cat in Santa hats dancing on their hind legs in the snow, a toddler and a woman dancing';
const OG_CARD_READY = fs.existsSync(path.join(ROOT, OG_CARD));
const OG_IMAGE = OG_CARD_READY ? `${SITE}/${OG_CARD}` : `${SITE}/og-image.png`;
const OG_IMAGE_ALT = OG_CARD_READY ? OG_CARD_ALT : 'Danceify: a person, a baby, a dog and a cat dancing';

const LOCALE_DIRS = ['de', 'fr', 'it', 'es', 'pt-br', 'ko', 'ja'];
const LOCALES = {
  en: { hreflang: 'en', name: 'English', og: 'en_US', label: 'Language' },
  de: { hreflang: 'de', name: 'Deutsch', og: 'de_DE', label: 'Sprache' },
  es: { hreflang: 'es', name: 'Español', og: 'es_ES', label: 'Idioma' },
  fr: { hreflang: 'fr', name: 'Français', og: 'fr_FR', label: 'Langue' },
  it: { hreflang: 'it', name: 'Italiano', og: 'it_IT', label: 'Lingua' },
  ja: { hreflang: 'ja', name: '日本語', og: 'ja_JP', label: '言語' },
  ko: { hreflang: 'ko', name: '한국어', og: 'ko_KR', label: '언어' },
  'pt-br': { hreflang: 'pt-BR', name: 'Português (Brasil)', og: 'pt_BR', label: 'Idioma' },
};
// Order of the language switcher and of the hreflang links.
const LOCALE_ORDER = ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt-br'];

// ---------------------------------------------------------------------------
// The one definition of the Organization and the app. Price changes go here.
// ---------------------------------------------------------------------------
// The developer of the app (the App Store's seller), its author and the founder of Danceify (Dec 5, 2026).
const DEVELOPER = {
  '@type': 'Person',
  '@id': `${SITE}/about/#jason-loomis`,
  name: 'Jason Loomis',
  jobTitle: 'Developer of Danceify',
  url: `${SITE}/about/`,
};

const ORG = {
  '@type': 'Organization',
  '@id': `${SITE}/#org`,
  name: 'Danceify',
  url: `${SITE}/`,
  logo: {
    '@type': 'ImageObject',
    url: `${SITE}/logo.png`,
    width: 1024,
    height: 1024,
  },
  sameAs: [APP_STORE_URL],
  founder: DEVELOPER,
  // The support address printed on support.html, faq.html, privacy.html and terms.html.
  email: 'danceify.app@gmail.com',
  contactPoint: [
    {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: 'danceify.app@gmail.com',
      url: `${SITE}/support.html`,
    },
  ],
};

const WEBSITE = {
  '@type': 'WebSite',
  '@id': `${SITE}/#website`,
  name: 'Danceify',
  url: `${SITE}/`,
  publisher: { '@id': `${SITE}/#org` },
};

// The node carries no dateModified. Until Dec 14, 2026 it carried the newest English page's date, so an edit to one
// page re-dated the structured data of every page (95 pages on Dec 5, 13 and 14). A page has one date, its own: the
// WebPage node's, which follows the page's words (pageDate).
function appNode(rel) {
  return {
    '@type': 'MobileApplication',
    '@id': `${SITE}/#app`,
    // The US (en-US) App Store name since 5.47 (Nov 24, 2026); every English-language store shows it.
    name: 'Danceify: AI Dog & Cat Dance',
    alternateName: [
      'Danceify',
      'Danceify - AI Dance Videos', // the US name until Nov 24, 2026
      'Danceify - KI-Tanzvideos',
      'Danceify - Vidéos Danse IA',
      'Danceify - Video Danza con IA',
      'Danceify - AIダンス動画',
      'Danceify - Videos de Baile IA',
      'Danceify - Vídeos de Dança IA',
      'Danceify - AI 댄스 영상 메이커',
    ],
    operatingSystem: 'iOS',
    applicationCategory: 'EntertainmentApplication',
    url: `${SITE}/`,
    downloadUrl: APP_STORE_URL,
    installUrl: APP_STORE_URL,
    sameAs: [APP_STORE_URL],
    image: OG_IMAGE,
    publisher: { '@id': `${SITE}/#org` },
    author: DEVELOPER,
    creator: DEVELOPER,
    // danceify.app is another developer's site and app, not this one (Dec 5, 2026). The note is in the structured data
    // of the facts page alone, where the page says the same to its readers (it was on every page until Dec 14, 2026).
    ...(rel === 'about/index.html'
      ? {
          disambiguatingDescription:
            'Danceify: AI Dog & Cat Dance, App Store ID 6760788471, made by developer Jason Loomis, with the website danceifyapp.com. It is not the app promoted at danceify.app, which is a different developer\'s app.',
        }
      : {}),
    description:
      'An AI dance video maker and generator app for iPhone (it also runs on iPad) that makes your dog, cat, pet, baby or any photo of you dance: one photo becomes a 10-second dance video in 17 dance styles, plus Premium themed templates and, for the 2026 holidays, a Jingle Bells dance with a Santa hat added and a custom holiday dance where you pick the hat or costume, the scene, the song and the dance. Free to download; no account, sign-up or email.',
    inLanguage: ['en', 'ja', 'es', 'pt-BR', 'ko', 'de', 'fr', 'it'],
    offers: [
      {
        '@type': 'Offer',
        name: 'Download',
        price: '0',
        priceCurrency: 'USD',
      },
      {
        '@type': 'Offer',
        name: 'Coin packs (one-time)',
        price: '3.99',
        priceCurrency: 'USD',
        eligibleRegion: 'US', // the USD prices are the US store's; other stores show their own
        description: 'One-time coin packs start at $3.99 (US).',
      },
      {
        '@type': 'Offer',
        name: 'Creation Weekly',
        // The sale (founder, Dec 22 2026): $9.99 a week from Dec 24 2026 through Feb 28 2027, was $11.99. When the
        // price changes again, change it here (and priceValidUntil) with the pages' own words.
        price: '9.99',
        priceCurrency: 'USD',
        priceValidUntil: '2027-02-28',
        eligibleRegion: 'US',
        // A price per week, not a one-time price.
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: '9.99',
          priceCurrency: 'USD',
          referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'WEE' },
        },
        description:
          '$9.99 a week in the US through February 28, 2027 (was $11.99), with 4,000 coins a week. No free trial; eligible new subscribers may get the first week for $2.99 (US) with 2,000 coins, then $9.99 a week.',
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Pages hidden from Google only (the googlebot step)
// ---------------------------------------------------------------------------
// The five comparison pages (the two "best apps" guides and the three "alternative" pages, each of which picks
// Danceify): hidden from Google from Dec 14, 2026, after Google's December 2026 spam update. Each carries
// <meta name="googlebot" content="noindex"> right after its robots meta, which still says index, follow, so Bing, the
// AI assistants' crawlers and visitors read it as before; it is left out of sitemap.xml, and stays in llms.txt,
// llms-full.txt, the feed and every link. To show a page to Google again, take it off this list and build.
const GOOGLE_HIDDEN_PAGES = new Set([
  'blog/best-ai-dance-generators.html',
  'blog/best-pet-dance-apps.html',
  'dancing-dogs-alternative/index.html',
  'viggle-alternative/index.html',
  'wigglepet-alternative/index.html',
]);
// The translations Google is shown (fix 3, Dec 14, 2026). The site has seven pages in seven more languages, and
// Google's spam policy names translated pages made at scale. So Google sees the languages of the three countries that
// bring the app the most installs after the United States (Apple's daily sales reports, first-time downloads, Oct 14
// to Dec 12, 2026: Brazil 254, Japan 167, Germany 110; the next single country is France with 61): Portuguese
// (Brazil), Japanese and German. Every page in a language listed here is hidden from Google exactly as the comparison
// pages are (the googlebot meta, no place in sitemap.xml) and takes no part in any hreflang set. It stays on the site,
// in the footer language rows and in llms.txt, for visitors, Bing and the AI assistants. To show a language to Google
// again, take it off this list and build.
const GOOGLE_HIDDEN_LOCALES = new Set(['es', 'fr', 'it', 'ko']);
const GOOGLEBOT_TAG = '<meta name="googlebot" content="noindex">';
function hiddenFromGoogle(rel) {
  return GOOGLE_HIDDEN_PAGES.has(rel) || GOOGLE_HIDDEN_LOCALES.has(localeOf(rel).locale);
}

// ---------------------------------------------------------------------------
// Merged pages: the old address forwards to the page that took its content (the redirects step)
// ---------------------------------------------------------------------------
// The dog, cat, baby and photo pages said nearly the same thing (48 to 67% of one's text was on another), so on
// Dec 14, 2026 they were merged into the app page, each as a chapter of it (#dog, #cat, #baby, #people), in English and
// in the translations Google is shown. GitHub Pages serves files only and cannot answer with an HTTP 301, so the build
// writes at each old address a page that forwards at once: an instant meta refresh, which Google reads as a permanent
// redirect, a canonical link to the target, and a plain link for anything that follows neither. A language hidden from
// Google (GOOGLE_HIDDEN_LOCALES) kept its own four pages that day.
//
// The hidden languages follow in two steps, the same way (the founder's yes of Dec 22, 2026): Spanish and Italian on
// Jan 2, 2027, French and Korean after them. A merged hidden language's four pages are chapters of its own app page,
// which stays hidden from Google (the googlebot meta, no place in sitemap.xml or in any hreflang set), and its four
// old addresses forward to that page. UNMERGED_LOCALES lists the languages that still keep their own four pages.
//
// Later the same day four English pages followed, each into a page that already said most of it: the page about using
// the app without a subscription into the pricing guide (41% of its text was on the facts page), and three of the five
// how-to guides into the two that stay, one general and one for pets. No translation has these pages, so each entry
// is marked englishOnly: its old address exists in English alone. An entry without a hash forwards to the page's top.
const REDIRECTS = {
  'make-my-dog-dance-video/index.html': { to: 'ai-dance-video-app/index.html', hash: 'dog' },
  'ai-cat-dance/index.html': { to: 'ai-dance-video-app/index.html', hash: 'cat' },
  'dancing-baby-video/index.html': { to: 'ai-dance-video-app/index.html', hash: 'baby' },
  'photo-to-dance-video/index.html': { to: 'ai-dance-video-app/index.html', hash: 'people' },
  'ai-dance-app-without-subscription/index.html': { to: 'blog/danceify-pricing-explained.html', hash: 'no-subscription', englishOnly: true },
  'blog/ai-dance-video-from-photo-free.html': { to: 'blog/how-to-make-ai-dance-video.html', englishOnly: true },
  'blog/make-baby-dance-video.html': { to: 'blog/how-to-make-ai-dance-video.html', hash: 'baby', englishOnly: true },
  'blog/make-dog-dance-video.html': { to: 'blog/ai-pet-dance-video.html', hash: 'tips', englishOnly: true },
};
// The languages hidden from Google whose dog, cat, baby and photo pages are not merged into their app page yet: each
// keeps its own four pages until its merge (take a language off this list on the day its app page gets the chapters).
const UNMERGED_LOCALES = new Set(['fr', 'ko']);
// Whether a REDIRECTS entry has an old address in a language: not in one that has not merged yet (it keeps its
// pages), and an English-only entry in English alone.
const redirectIn = (r, locale) => !UNMERGED_LOCALES.has(locale) && (!r.englishOnly || locale === 'en');
// An address with its chapter, where the entry names one.
const withHash = (address, hash) => (hash ? `${address}#${hash}` : address);
// Where a file forwards to, { rel: the target page's file, hash (or none) }, or null for a file that is a page.
function redirectOf(rel) {
  const { locale, key } = localeOf(rel);
  const r = Object.prototype.hasOwnProperty.call(REDIRECTS, key) ? REDIRECTS[key] : null;
  if (!r || !redirectIn(r, locale)) return null;
  return { rel: (locale === 'en' ? '' : `${locale}/`) + r.to, hash: r.hash || '' };
}
// Every old address: each REDIRECTS path in English and, unless it is English-only, in each translation that has merged.
function redirectRels() {
  const out = [];
  for (const loc of ['en', ...LOCALE_DIRS]) {
    for (const key of Object.keys(REDIRECTS)) if (redirectIn(REDIRECTS[key], loc)) out.push((loc === 'en' ? '' : `${loc}/`) + key);
  }
  return out;
}
// The forwarding page of an old address; target is the loaded page it forwards to (its title names the link).
function redirectHtml(rel, target) {
  const to = withHash(target.url, redirectOf(rel).hash);
  return [
    '<!DOCTYPE html>',
    `<html lang="${target.lang}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeXml(target.title)}</title>`,
    `<link rel="canonical" href="${target.url}">`,
    `<meta http-equiv="refresh" content="0; url=${to}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '</head>',
    '<body>',
    `<p><a href="${to}">${escapeXml(target.title)}</a></p>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
// A page group for a footer language row. Where the page of a language was merged into another page, the row links
// that page's chapter (/ai-dance-video-app/#cat beside the French cat page), so no language is missing from the row.
function withMerged(groups, key) {
  const group = { ...(groups.get(key) || {}) };
  const r = Object.prototype.hasOwnProperty.call(REDIRECTS, key) ? REDIRECTS[key] : null;
  if (!r) return group;
  for (const loc of LOCALE_ORDER) {
    const t = (groups.get(r.to) || {})[loc];
    if (!group[loc] && t && redirectIn(r, loc)) group[loc] = { ...t, urlPath: withHash(t.urlPath, r.hash) };
  }
  return group;
}

// The googlebot meta of a page: ours right after the robots meta on a hidden page, none on any other.
function applyGooglebot(html, rel) {
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return html;
  let head = html.slice(0, headEnd).replace(/^[ \t]*<meta name="googlebot" content="[^"]*">[ \t]*\r?\n/gm, '');
  if (hiddenFromGoogle(rel)) head = head.replace(/^([ \t]*)(<meta name="robots" content="[^"]*">[ \t]*\r?\n)/m, (m, indent, line) => `${indent}${line}${indent}${GOOGLEBOT_TAG}\n`);
  return head + html.slice(headEnd);
}

// FAQ markup belongs to the FAQ page alone: faq.html and its translations (Dec 14, 2026; it was on 88 of 95 pages).
// Every other page keeps the questions a reader sees and loses the FAQPage block (the schema step removes it).
function isFaqPage(rel) {
  return localeOf(rel).key === 'faq.html';
}
function stripFaqMarkup(html) {
  for (const b of ldBlocks(html).reverse()) {
    if (!b.json || Array.isArray(b.json['@graph']) || ![].concat(b.json['@type'] || []).includes('FAQPage')) continue;
    // the block with the indentation before it and the line break after it
    let start = b.start;
    while (start > 0 && (html[start - 1] === ' ' || html[start - 1] === '\t')) start--;
    let end = b.end;
    if (html[end] === '\r') end++;
    if (html[end] === '\n') end++;
    html = html.slice(0, start) + html.slice(end);
  }
  return html;
}

// ---------------------------------------------------------------------------
// Files and paths
// ---------------------------------------------------------------------------
// Folders that hold no pages: the site's tools and media, the design kit (assets/, whose skill folder holds demo
// pages that must never become pages of this site) and the checkers' screenshots. Any folder whose name starts
// with "." is skipped too (.git, and the working folders .taste-skill and .work, which hold drafts and copies).
const SKIP_DIRS = new Set(['node_modules', 'tools', 'videos', 'assets', 'media', 'shots']);
const skipDir = (name) => name.startsWith('.') || SKIP_DIRS.has(name);

function listHtml() {
  const out = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        if (!skipDir(ent.name)) walk(path.join(dir, ent.name));
      } else if (ent.name.endsWith('.html')) {
        const rel = path.relative(ROOT, path.join(dir, ent.name)).split(path.sep).join('/');
        if (!redirectOf(rel)) out.push(rel); // a merged page's old address is a forwarding file, not a page
      }
    }
  })(ROOT);
  return out.sort();
}

function urlPathOf(rel) {
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}

function localeOf(rel) {
  const first = rel.split('/')[0];
  if (LOCALE_DIRS.includes(first)) return { locale: first, key: rel.slice(first.length + 1) };
  return { locale: 'en', key: rel };
}

function topDir(rel) {
  return rel.includes('/') ? rel.split('/')[0] : '';
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// A page built on the Headliner system (the one stylesheet /assets/site.css). The rebuild moves the 93 pages to it
// one template at a time; until a page is on it, the older rules (the switcher after </header>) still apply to it,
// and --check holds it to the new rules only with --strict.
function isSystemPage(html) {
  return /<link rel="stylesheet" href="\/assets\/site\.css(?:\?[^"]*)?">/.test(html);
}

// GitHub Pages serves paths case-sensitively and the Mac's disk does not, so fs.existsSync("Media/X.jpg") is true
// here for media/x.jpg and the page would 404 live. A file exists only when every segment of its path is a
// directory entry, letter for letter.
const dirNames = new Map();
function existsExact(rel) {
  let parts;
  try {
    parts = decodeURI(String(rel)).replace(/^\/+/, '').split('/').filter(Boolean);
  } catch {
    return false;
  }
  let dir = ROOT;
  for (const part of parts) {
    if (!dirNames.has(dir)) {
      try {
        dirNames.set(dir, new Set(fs.readdirSync(dir)));
      } catch {
        dirNames.set(dir, new Set());
      }
    }
    if (!dirNames.get(dir).has(part)) return false;
    dir = path.join(dir, part);
  }
  return parts.length > 0;
}

// GitHub Pages publishes what git tracks, not what this disk holds: a file under a git-ignored folder (.work/,
// .taste-skill/, shots/, node_modules/) or one never added resolves here and 404s live. The index (git ls-files, what
// the next commit holds) is read once.
let trackedMemo = null;
function trackedFiles() {
  if (trackedMemo === null) {
    const r = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    trackedMemo = r.status === 0 ? new Set(r.stdout.split('\0').filter(Boolean)) : false;
  }
  return trackedMemo;
}

const ignoredMemo = new Map();
function gitIgnored(rel) {
  if (!ignoredMemo.has(rel)) ignoredMemo.set(rel, spawnSync('git', ['check-ignore', '-q', '--', rel], { cwd: ROOT }).status === 0);
  return ignoredMemo.get(rel);
}

// Why a local reference (a resolved site path, /media/x.jpg) would not be served live, or null when it would be. Never
// part of the site: a path with a segment that starts with "." (.work/, .taste-skill/, .git/, .nojekyll) or is shots or
// node_modules (the patterns .gitignore keeps out, at any depth). Then the file: there letter for letter, and tracked
// by git (a folder counts as its index.html, which GitHub Pages serves for it).
const NEVER_SERVED = new Set(['shots', 'node_modules']);
function refProblem(target) {
  let file;
  try {
    file = decodeURI(String(target)).replace(/^\/+/, '');
  } catch {
    return 'is not a valid URL path';
  }
  const parts = file.split('/');
  if (parts.some((s) => s.startsWith('.'))) return 'points into a dot-folder or at a dot-file (.work/, .taste-skill/, .git/ …), which is never part of the site';
  const skip = parts.find((s) => NEVER_SERVED.has(s));
  if (skip) return `points into ${skip}/, which is never part of the site`;
  if (!existsExact(target)) return `does not resolve to a file${fs.existsSync(path.join(ROOT, file)) ? ' (it exists in another letter case: GitHub Pages is case-sensitive)' : ''}`;
  const tracked = trackedFiles();
  if (tracked === false) return 'cannot be checked against git (git ls-files failed here), so it may not be published';
  if (tracked.has(file) || tracked.has(file.replace(/\/*$/, '/index.html'))) return null;
  return gitIgnored(file) ? 'is a git-ignored file: it is never committed, so it is never published' : 'is not committed (git does not track it): add it in the commit that adds the page';
}

// The media rules in force (DOGFIX.md and the plan's addendum, "The newest media"): whole-body dogs from /media only,
// the v2 retouches. A page on the new system (every page with --strict) names none of these anywhere in its file.
const BANNED_MEDIA = [
  { re: /videos\/(?:ballet|bellydance|countryline|flamenco|hiphop|hula|reggaeton|swing|tango)(?:-480)?\.mp4/g, why: 'one of the 9 watermarked dancer clips, used nowhere on the new site' },
  { re: /\/regular\/previews\/adult\//g, why: "the catalog's adult previews (the woman in blue, shown nowhere)" },
  { re: /\/regular\/previews\/dog\//g, why: "the catalog's dog previews, never retouched (every dog on the site comes from /media)" },
  // a name counts only as a file or a path (a word in a sentence is no picture)
  { re: /[^\s"'()<>,=]*(?:dogfix|fixed_|superseded)[^\s"'()<>,]*/gi, why: 'a v1 retouch file (dogfix, fixed_, superseded: its merge faded the whole picture)', pathOnly: true },
];
function bannedMedia(html) {
  const hits = [];
  for (const { re, why, pathOnly } of BANNED_MEDIA) {
    for (const m of html.matchAll(re)) if (!pathOnly || /[/.]/.test(m[0])) hits.push(`${m[0]}: ${why}`);
  }
  return [...new Set(hits)];
}

// The frame each clip's poster shows, from the media agent's record (tools/media/manifest.json: posterFrame, fps): a
// film whose poster is a later frame than its first starts there (site.js reads data-start), or the picture jumps to
// the clip's first frame when it starts (the honest pairs open on the photo's pose). Site path -> { frame, fps,
// duration }; empty when the record is missing.
let posterFrameMemo = null;
function posterFrames() {
  if (posterFrameMemo) return posterFrameMemo;
  posterFrameMemo = new Map();
  let m;
  try {
    m = JSON.parse(read('tools/media/manifest.json'));
  } catch {
    return posterFrameMemo;
  }
  const add = (clip, frame) => {
    if (clip && typeof clip.src === 'string' && Number.isInteger(frame) && frame >= 0 && clip.fps > 0) posterFrameMemo.set(clip.src, { frame, fps: clip.fps, duration: clip.duration });
  };
  for (const p of Object.values(m.pairs || {})) for (const k of ['dance540', 'dance360']) add(p[k], p.posterFrame);
  for (const d of Object.values(m.dancers || {})) for (const k of ['video720', 'video480']) add(d[k], d.posterFrame);
  for (const s of Object.values(m.styles || {})) {
    for (const k of ['dog540', 'dog360']) add(s[k], s.dogPosterFrame);
    for (const k of ['cat540', 'cat360']) add(s[k], s.catPosterFrame);
  }
  return posterFrameMemo;
}

function writeIfChanged(rel, content) {
  const abs = path.join(ROOT, rel);
  if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === content) return false;
  fs.writeFileSync(abs, content);
  return true;
}

// ---------------------------------------------------------------------------
// Page parsing
// ---------------------------------------------------------------------------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function isoFromLongDate(month, day, year) {
  const m = MONTHS.indexOf(month);
  if (m < 0) return null;
  return `${year}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// The history that dates the pages (and the clips' first publication). On main (HEAD is origin/main, or behind it)
// that is HEAD's own history, and an edit not yet committed dates its page today, as on the live repo. On a branch that
// is not yet part of origin/main (the rebuild), it is origin/main's: the branch's commits change every page's chrome (the
// icon block, the new templates) and carry main's text over, and none of them may move a page's lastmod, its WebPage
// dateModified or the app's dateModified, so a page is dated as the live site dates the same file (unless it shows a
// later "Updated" or "Facts current as of" line itself). null = main's own rule (HEAD).
let dateBaseMemo;
function dateBase() {
  if (dateBaseMemo === undefined) {
    dateBaseMemo = null;
    const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    const known = (ref) => git(['rev-parse', '--verify', '-q', `${ref}^{commit}`]).status === 0;
    if (known('HEAD') && known('origin/main') && git(['merge-base', '--is-ancestor', 'HEAD', 'origin/main']).status !== 0) dateBaseMemo = 'origin/main';
  }
  return dateBaseMemo;
}

// Named entities beyond the fixed list below (accented letters and quotes in the style essays).
const NAMED_ENTITIES = {
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ',
  amacr: 'ā', emacr: 'ē', imacr: 'ī', omacr: 'ō', umacr: 'ū',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', times: '×', deg: '°', trade: '™', reg: '®',
};

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&rarr;/g, '→')
    .replace(/&larr;/g, '←')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&copy;/g, '©')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&([a-z]+);/gi, (m, n) => NAMED_ENTITIES[n] || m)
    .replace(/&amp;/g, '&');
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function attr(html, re) {
  const m = html.match(re);
  return m ? decodeEntities(m[1]).trim() : '';
}

function ldBlocks(html) {
  const out = [];
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const block = { start: m.index, end: m.index + m[0].length, raw: m[1], json: null, error: null };
    try {
      block.json = JSON.parse(m[1]);
    } catch (e) {
      block.error = e.message;
    }
    out.push(block);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dates (Dec 21, 2026): one registry, tools/page-dates.json
// ---------------------------------------------------------------------------
// Every date the site shows or marks up for a page comes from tools/page-dates.json, one entry per page:
//   "published"  the day (US Central, the site's day) the page first went live: the first successful GitHub Pages
//                build that held its file (tools/page-dates.mjs reads the build log). Written once; it never changes
//                and is never earlier than the page could be fetched. A page rewritten later keeps it.
//   "modified"   the day its words last changed. Each build compares the page's fingerprint (contentFingerprint,
//                below) with "fp"; when the words changed it dates the page today, marked "pending" until
//                tools/page-dates.mjs --settle reads the build that took it live. Markup, structured data, the title
//                and meta description, the site's chrome (header, menus, footer, action bar), what this tool writes,
//                date lines and typography never change the fingerprint, so they never move a date. The build never
//                moves a date back; correcting a wrong date is tools/page-dates.mjs's job, from the build log and git.
//   "managed"    true once the page's two dates were checked against its history (tools/page-dates.mjs --manage).
//                The build then writes its datePublished as well (on its WebPage node and its Article), the
//                Article's dateModified and headline, and every <time data-date="published|modified"> on it, in the
//                page's language; --check fails a date line written by hand. A page not yet managed keeps its
//                hand-written date lines and Article dates; its WebPage dateModified and sitemap lastmod come from
//                "modified" all the same.
//   "fp"         the fingerprint's SHA-256; "publishedAt" / "modifiedAt" the moments behind the two days (the build
//                log's, or the build's own clock while pending); "evidence" the builds and commits behind them.
// A page with no entry is new: its first build gives it published = modified = that day, managed and pending.
// A build that would date more than DATE_BUDGET pages at once stops unless --confirm-content-change is given: a
// change to many pages' words at once is either a template edit that should not date them or a sweep to confirm.
// (Until Dec 21, 2026 dates came from git commit dates, from the previous build's output, so a date never moved
// back and the Dec 5 build's markup-only date stayed on 38 pages, and from hand-written lines in English only.)
const DATES_FILE = 'tools/page-dates.json';
const DATE_BUDGET = 3;
const SITE_TZ = 'America/Chicago';

// The site's day for a moment (default now): YYYY-MM-DD in US Central time.
function siteDay(when = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: SITE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(when));
}
function localToday() {
  return siteDay();
}

function gitRun(args) {
  return spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
}

let datesMemo;
// The registry; a missing file is an empty one (a new site). A file that does not parse (a merge conflict) or has no
// "pages" stops everything: read as empty, it would date every page today.
function dateRegistry() {
  if (datesMemo === undefined) {
    let text = null;
    try {
      text = read(DATES_FILE);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (text === null) datesMemo = { pages: {} };
    else {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        throw new Error(`${DATES_FILE} does not parse (${e.message}); mend it (a merge conflict?) before building. Nothing was written.`);
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.pages || typeof parsed.pages !== 'object' || Array.isArray(parsed.pages)) throw new Error(`${DATES_FILE} has no "pages" object; mend it before building. Nothing was written.`);
      datesMemo = parsed;
    }
  }
  return datesMemo;
}
function serializeRegistry(reg) {
  const pages = Object.fromEntries(Object.keys(reg.pages).sort().map((k) => [k, reg.pages[k]]));
  return JSON.stringify({ ...reg, pages }, null, 2) + '\n';
}
function dateEntry(rel) {
  return dateRegistry().pages[rel] || null;
}

// Remove every element whose start tag `test(tag, name)` accepts, with all it holds (nested elements of the same
// name counted). The names are elements that never close themselves.
function removeElements(html, names, test) {
  const start = new RegExp(`<(${names.join('|')})\\b[^>]*>`, 'gi');
  let out = '';
  let from = 0;
  let m;
  while ((m = start.exec(html))) {
    const name = m[1].toLowerCase();
    if (!test(m[0], name)) continue;
    const tags = new RegExp(`<(/?)${name}\\b[^>]*>`, 'gi');
    tags.lastIndex = m.index + m[0].length;
    let depth = 1;
    let end = html.length;
    let t;
    while ((t = tags.exec(html))) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        end = t.index + t[0].length;
        break;
      }
    }
    out += html.slice(from, m.index) + ' ';
    from = end;
    start.lastIndex = end;
  }
  return out + html.slice(from);
}

// A date the build writes (<time data-date>) reads as DATE_MARK in the fingerprint, so a hand-written date line and
// the same line once marked for the build ("Updated December 20, 2026" and "Updated <time data-date="modified">…")
// leave the same words.
const DATE_MARK = '⟦date⟧';
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LONG_MONTHS = {
  en: MONTHS_EN,
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  it: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  'pt-br': ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
};
const alt = (words) => words.join('|');
// The date lines of the eight languages (a label and its date, or the build's mark): what the fingerprint leaves out
// and what --check calls a hand-written date line on a managed page. Dates inside sentences ("Since March 3,
// 2026, …", "Seit dem 3. März 2026 …") are facts and stay words. (So is another app's App Store date in a
// comparison: write it "App Store update: June 22, 2026", never "Last updated June 22, 2026", which reads as a date
// line; this page's own "last updated <date>" is one.)
const DATE_LINE_LOCALES = ['en', 'de', 'ja', 'pt-br', 'es', 'fr', 'it', 'ko'];
const DATE_LINE_RES = [
  new RegExp(`\\b(?:[Pp]ublished|[Uu]pdated|[Ff]acts current as of|[Aa]s of)\\s+(?:(?:${alt(MONTHS_EN)})\\s+\\d{1,2},\\s+\\d{4}|${DATE_MARK})`, 'g'),
  new RegExp(`Stand der Angaben:?\\s*(?:\\d{1,2}\\.\\s*(?:${alt(LONG_MONTHS.de)})\\s*\\d{4}|${DATE_MARK})`, 'g'),
  new RegExp(`(?:\\d{4}年\\d{1,2}月\\d{1,2}日|${DATE_MARK})\\s*時点(?:の情報です)?`, 'g'),
  new RegExp(`(?:Informações atualizadas em|[Aa]tualizad[oa]s? em)\\s+(?:\\d{1,2}º?\\s+de\\s+(?:${alt(LONG_MONTHS['pt-br'])})\\s+de\\s+\\d{4}|${DATE_MARK})`, 'g'),
  new RegExp(`(?:[Aa]ctualizado el|[Dd]atos actualizados al)\\s+(?:\\d{1,2}\\s+de\\s+(?:${alt(LONG_MONTHS.es)})\\s+de\\s+\\d{4}|${DATE_MARK})`, 'g'),
  new RegExp(`(?:[Ii]nformations à jour au|[Mm]is à jour le)\\s+(?:\\d{1,2}(?:er)?\\s+(?:${alt(LONG_MONTHS.fr)})\\s+\\d{4}|${DATE_MARK})`, 'g'),
  new RegExp(`(?:[Dd]ati aggiornati al|[Aa]ggiornato al|[Aa]ggiornato il)\\s+(?:\\d{1,2}°?\\s+(?:${alt(LONG_MONTHS.it)})\\s+\\d{4}|${DATE_MARK})`, 'g'),
  new RegExp(`(?:\\d{4}년\\s*\\d{1,2}월\\s*\\d{1,2}일|${DATE_MARK})\\s*기준(?:\\s*정보(?:예요)?)?`, 'g'),
];
// A <time> the build writes: data-date="published" or "modified", and data-date-of="<page file>" for another page's.
const TIME_EL = /<time\b([^>]*?\sdata-date="(published|modified)"[^>]*)>([\s\S]*?)<\/time>/g;
// Any <time>: a date, never words (so marking an existing <time> for the build changes no words).
const TIME_ANY = /<time\b[^>]*>[\s\S]*?<\/time>/gi;
// Inline elements join their text (unwrapping a link or a styled span changes no words); every other tag parts it.
const INLINE_TAGS = /<\/?(?:a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|font|i|ins|kbd|mark|nobr|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr)\b[^>]*>/gi;
// Text as a reader reads it: inline tags joined, other tags parted, entities decoded, every kind of space one space.
function readerText(html) {
  return decodeEntities(html.replace(/&shy;/gi, '').replace(INLINE_TAGS, '').replace(/<[^>]+>/g, ' ')).replace(/[\s   ]+/g, ' ').trim();
}
// Typography that is not words: soft hyphens and zero-width characters go, curly quotes and primes are straight,
// every dash and the non-breaking hyphen is "-", the ellipsis three dots.
function plainTypography(s) {
  return s
    .replace(/[­​-‍⁠﻿]/g, '')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/…/g, '...');
}

// The words a reader sees on a page, for dating it: the text of its <main> (the page's own content; the header,
// menus, footer and action bar are the site's chrome and sit outside it), without what this tool writes there (the
// rating lines, the language lists, the dates it writes), without the labels the page marks data-llms="skip"
// (eyebrows, the QR code), without its date lines in any of the eight languages, with entities decoded and every kind
// of space one plain space. So a rebuild, a footer or menu edit, a date-line edit, a no-break space, a new <title> or
// meta description, a changed link target or picture or new structured data never counts as a change to the page,
// and a change to its words always does. (Until Dec 21, 2026 the whole <body> counted, so the footer edit of Nov 30
// re-dated 25 pages, and only English date lines were left out.) A page with no <main> counts its whole <body>.
function contentFingerprint(html) {
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  let s = main ? main[1] : (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [null, html])[1];
  s = s
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace(/<!-- lang-switch:start -->[\s\S]*?<!-- lang-switch:end -->/g, '')
    .replace(/<!-- footer-langs:start(?: home)? -->[\s\S]*?<!-- footer-langs:end -->/g, '')
    .replace(RATING_EL, (m, open, tag, inner, close) => open + close)
    .replace(TIME_ANY, ` ${DATE_MARK} `)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
  s = removeElements(s, ['header', 'nav', 'footer'], () => true);
  s = removeElements(s, ['div', 'p', 'span', 'section', 'aside', 'figure', 'ul', 'ol', 'li', 'a', 'small'], (tag) => /\sdata-llms="skip"/.test(tag));
  let text = plainTypography(readerText(s));
  for (const re of DATE_LINE_RES) text = text.replace(re, ' ');
  return text.split(DATE_MARK).join(' ').replace(/\s+/g, ' ').trim();
}
// The fingerprint's hash, spaces left out: where a space falls is typography, not words.
function fingerprintHash(html) {
  return require('crypto').createHash('sha256').update(contentFingerprint(html).replace(/\s+/g, '')).digest('hex');
}

// What was pushed, as git knows it here (the last push or fetch): origin/main's commit, or null.
function pushedHead() {
  const r = gitRun(['rev-parse', '--verify', '-q', 'origin/main^{commit}']);
  return r.status === 0 ? r.stdout.trim() : null;
}
function wordsAt(commit, rel) {
  const r = gitRun(['show', `${commit}:${rel}`]);
  return r.status === 0 ? fingerprintHash(r.stdout) : null;
}
// Did words other than `fp` go out (to origin/main) after `base`? Every commit base..origin/main that touched the page
// is checked; what cannot be told (no origin/main, no base, a commit git lacks) counts as yes.
function otherWordsPushed(rel, base, fp) {
  const head = pushedHead();
  if (!head || !base) return true;
  const r = gitRun(['log', '--format=%H', `${base}..${head}`, '--', rel]);
  if (r.status !== 0) return true;
  return r.stdout.split('\n').filter(Boolean).some((c) => wordsAt(c, rel) !== fp);
}

// The build's dating (main, before the pages are read): a page whose words changed since its entry is dated today, a
// page with no entry is new and published and modified today. Changes the registry in memory and returns what it
// dated: [{ rel, was }] (was: the date it had, null for a new page). A date never moves back, with one exception: an
// edit undone before anything else went out. The first change after a settled date keeps that date ("prev", with
// origin/main's commit then), but only while origin/main still serves the dated words; when the words come back to
// them and no other words of the page were pushed since, the old date stands again. Once other words went out, they
// were live, so coming back is a change like any other.
function stampDates(rels, now = new Date()) {
  const reg = dateRegistry();
  const today = siteDay(now);
  const at = now.toISOString();
  const stamped = [];
  for (const rel of rels) {
    const fp = fingerprintHash(read(rel));
    const e = reg.pages[rel];
    if (!e) {
      reg.pages[rel] = { published: today, modified: today, managed: true, pending: true, publishedAt: at, modifiedAt: at, fp };
      stamped.push({ rel, was: null });
    } else if (e.fp !== fp) {
      if (e.prev && e.prev.fp === fp) {
        if (!otherWordsPushed(rel, e.prev.base, fp)) {
          // the words are back to the ones the registry dated before this pending change, and no other words of the
          // page went out in between: that date stands again
          Object.assign(e, { modified: e.prev.modified, modifiedAt: e.prev.modifiedAt, fp, evidence: e.prev.evidence });
          if (e.modifiedAt === null) delete e.modifiedAt;
          if (e.evidence === null) delete e.evidence;
          delete e.prev;
          delete e.pending;
          stamped.push({ rel, was: today, restored: true });
          continue;
        }
        delete e.prev; // other words were live in between: coming back is a change, dated below
      }
      if (!e.pending) {
        const base = pushedHead();
        if (base && wordsAt(base, rel) === e.fp) e.prev = { modified: e.modified, modifiedAt: e.modifiedAt || null, fp: e.fp, evidence: e.evidence || null, base };
        else delete e.prev; // origin/main already serves other words (pushed without the build): no way back
      }
      stamped.push({ rel, was: e.modified });
      if (!(e.modified && e.modified > today)) {
        e.modified = today;
        e.modifiedAt = at;
      }
      e.fp = fp;
      e.pending = true;
      e.evidence = { ...(e.evidence || {}), modified: `its words changed; dated by the build at ${at}, pending until tools/page-dates.mjs --settle` };
    }
  }
  return stamped;
}

// A page's dates for the outputs: modified always (the sitemap, the WebPage node, llms-full); published only on a
// managed page (the build writes it there; a page not yet managed keeps what it says).
function pageDate(rel) {
  const e = dateEntry(rel);
  return e && e.modified ? e.modified : localToday();
}
function pagePublished(rel) {
  const e = dateEntry(rel);
  return e && e.managed && e.published ? e.published : null;
}
function pageManaged(rel) {
  const e = dateEntry(rel);
  return !!(e && e.managed);
}

// When a guide was first published, for the feed and the guide lists: its registry date on a managed page, else its
// hand-written Article datePublished, else its registry date.
function datePublished(rel, html) {
  const own = pagePublished(rel);
  if (own) return own;
  const m = html.match(/"datePublished":\s*"(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const e = dateEntry(rel);
  return (e && (e.published || e.modified)) || localToday();
}

// A day as a reader of the page's language reads it, as the pages write it by hand ("December 20, 2026",
// "20. Dezember 2026", "2026年12月20日", "20 de dezembro de 2026", "1er décembre 2026"…). HTML: German keeps its
// no-break spaces.
function longDate(iso, locale) {
  const [y, m, d] = iso.split('-').map(Number);
  switch (locale) {
    case 'de':
      return `${d}.&nbsp;${LONG_MONTHS.de[m - 1]}&nbsp;${y}`;
    case 'ja':
      return `${y}年${m}月${d}日`;
    case 'ko':
      return `${y}년 ${m}월 ${d}일`;
    case 'pt-br':
      return `${d === 1 ? '1º' : d} de ${LONG_MONTHS['pt-br'][m - 1]} de ${y}`;
    case 'es':
      return `${d} de ${LONG_MONTHS.es[m - 1]} de ${y}`;
    case 'fr':
      return `${d === 1 ? '1er' : d} ${LONG_MONTHS.fr[m - 1]} ${y}`;
    case 'it':
      return `${d === 1 ? '1°' : d} ${LONG_MONTHS.it[m - 1]} ${y}`;
    default:
      return `${MONTHS_EN[m - 1]} ${d}, ${y}`;
  }
}

// Step: dates. On a managed page, every <time data-date="published|modified" [data-date-of="<page file>"]> takes the
// registry's day (its datetime and its text, in the page's language). A page not yet managed is left as it is.
function applyDates(html, page) {
  if (!pageManaged(page.rel)) return html;
  return html.replace(TIME_EL, (all, attrs, kind) => {
    const of = (attrs.match(/\sdata-date-of="([^"]+)"/) || [])[1] || page.rel;
    const e = dateEntry(of);
    const iso = e && (kind === 'published' ? e.published : e.modified);
    if (!iso) return all; // --check names it
    const rest = attrs.replace(/\sdatetime="[^"]*"/, '');
    return `<time datetime="${iso}"${rest}>${longDate(iso, page.locale)}</time>`;
  });
}

function loadPage(rel) {
  const html = read(rel);
  const { locale, key } = localeOf(rel);
  return {
    rel,
    html,
    locale,
    key,
    urlPath: urlPathOf(rel),
    url: SITE + urlPathOf(rel),
    title: attr(html, /<title>([\s\S]*?)<\/title>/),
    description: attr(html, /<meta name="description" content="([^"]*)"/),
    lang: attr(html, /<html lang="([^"]*)"/),
    canonical: attr(html, /<link rel="canonical" href="([^"]*)"/),
    date: pageDate(rel),
    published: pagePublished(rel),
    managed: pageManaged(rel),
  };
}

function buildGroups(pages) {
  const groups = new Map();
  for (const p of pages) {
    if (p.rel === '404.html') continue;
    if (!groups.has(p.key)) groups.set(p.key, {});
    groups.get(p.key)[p.locale] = p;
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Step: hreflang + language switcher
// ---------------------------------------------------------------------------
// The members of a page group that Google is shown, in LOCALE_ORDER.
function shownLocales(group) {
  return LOCALE_ORDER.filter((loc) => group[loc] && !hiddenFromGoogle(group[loc].rel));
}

function hreflangBlock(group, page) {
  // Bing reads the content-language meta as a language signal (it calls hreflang a weak one).
  const lines = ['<!-- hreflang:start -->', `<meta http-equiv="content-language" content="${LOCALES[page.locale].hreflang}">`];
  // The set holds only the pages Google is shown. A page hidden from Google names no alternate and is named by none
  // (an hreflang link to a page Google may not index is a broken set); it keeps its content-language meta.
  const shown = hiddenFromGoogle(page.rel) ? [] : shownLocales(group);
  if (shown.length >= 2) {
    for (const loc of shown) lines.push(`<link rel="alternate" hreflang="${LOCALES[loc].hreflang}" href="${group[loc].url}">`);
    if (shown.includes('en')) lines.push(`<link rel="alternate" hreflang="x-default" href="${group.en.url}">`);
    for (const loc of shown) {
      if (loc !== page.locale) lines.push(`<meta property="og:locale:alternate" content="${LOCALES[loc].og}">`);
    }
  }
  lines.push('<!-- hreflang:end -->');
  return lines.join('\n');
}

function langSwitch(group, page) {
  const parts = [];
  for (const loc of LOCALE_ORDER) {
    if (!group[loc]) continue;
    const L = LOCALES[loc];
    if (loc === page.locale) parts.push(`<span aria-current="page" lang="${L.hreflang}">${L.name}</span>`);
    else parts.push(`<a href="${group[loc].urlPath}" hreflang="${L.hreflang}" lang="${L.hreflang}">${L.name}</a>`);
  }
  return [
    '  <!-- lang-switch:start -->',
    `  <nav class="lang-switch" aria-label="${LOCALES[page.locale].label}">${parts.join(' &middot; ')}</nav>`,
    '  <!-- lang-switch:end -->',
  ].join('\n');
}

// <!-- footer-langs:start -->…<!-- footer-langs:end --> lists the page group's members (own-language
// names, current one marked); "footer-langs:start home" lists the home page's group instead, for
// "In other languages" sections on pages that have no translation of their own. A group with
// no translations gives an empty block. Legacy hand-written <div class="links footer-langs"> is replaced.
function footerLangs(group, page, indent) {
  if (Object.keys(group).length < 2) return `${indent}<!-- footer-langs:start -->\n${indent}<!-- footer-langs:end -->`;
  const lines = [`${indent}<!-- footer-langs:start -->`, `${indent}<div class="links footer-langs">`];
  for (const loc of LOCALE_ORDER) {
    if (!group[loc]) continue;
    const L = LOCALES[loc];
    if (group[loc].rel === page.rel) lines.push(`${indent}  <span aria-current="page" lang="${L.hreflang}">${L.name}</span>`);
    else lines.push(`${indent}  <a href="${group[loc].urlPath}" hreflang="${L.hreflang}" lang="${L.hreflang}">${L.name}</a>`);
  }
  lines.push(`${indent}</div>`, `${indent}<!-- footer-langs:end -->`);
  return lines.join('\n');
}

function applyFooterLangs(html, page, group, homeGroup) {
  // Every English page links the home page of each language from its footer, so a crawler that reaches any English
  // page reaches /de/, /es/, /fr/, /it/, /ja/, /ko/ and /pt-br/ in one step. A page on the new system carries its row
  // in the shared footer already; a page not yet on it gets the row before its <div class="meta">.
  if (page.locale === 'en' && !html.includes('<!-- footer-langs:start') && !/<div class="links footer-langs">/.test(html)) {
    html = html.replace(/(<footer class="footer">[\s\S]*?)(\n([ \t]*)<div class="meta">)/, (m, before, meta, indent) => `${before}\n${indent}<!-- footer-langs:start home -->\n${indent}<!-- footer-langs:end -->${meta}`);
  }
  html = html.replace(/^([ \t]*)<!-- footer-langs:start( home)? -->[\s\S]*?<!-- footer-langs:end -->/gm, (m, indent, home) => {
    const g = home ? homeGroup : group;
    const block = footerLangs(g, page, indent);
    return home ? block.replace('footer-langs:start -->', 'footer-langs:start home -->') : block;
  });
  // Legacy hand-written list (only when it is not already inside markers).
  html = html.replace(/^(?<!<!-- footer-langs:start(?: home)? -->\n)([ \t]*)<div class="links footer-langs">[\s\S]*?<\/div>/m, (m, indent) => footerLangs(group, page, indent));
  return html;
}

function applyHreflang(page, group, homeGroup) {
  let html = applyFooterLangs(page.html, page, group, homeGroup || {});
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return html;
  let head = html.slice(0, headEnd);
  let rest = html.slice(headEnd);

  // Strip the old block, stray hreflang links and og:locale:alternate tags from <head>.
  head = head.replace(/^[ \t]*<!-- hreflang:start -->[\s\S]*?<!-- hreflang:end -->[ \t]*\r?\n/m, '');
  head = head.replace(/^[ \t]*<link rel="alternate" hreflang="[^"]*" href="[^"]*">[ \t]*\r?\n/gm, '');
  head = head.replace(/^[ \t]*<meta property="og:locale:alternate" content="[^"]*">[ \t]*\r?\n/gm, '');
  head = head.replace(/^[ \t]*<meta http-equiv="content-language" content="[^"]*">[ \t]*\r?\n/gm, '');
  head = head.replace(/\n{3,}/g, '\n\n');

  // Strip the old switcher (generated or hand-written) from <body>.
  rest = rest.replace(/\n[ \t]*<!-- lang-switch:start -->[\s\S]*?<!-- lang-switch:end -->/, '');
  rest = rest.replace(/\n[ \t]*<nav class="lang-switch"[\s\S]*?<\/nav>/, '');

  const members = Object.keys(group).length;
  if (members >= 2) {
    head = head.replace(/^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m, (m) => m + hreflangBlock(group, page) + '\n');
    // A page on the new system lists its languages only in the footer row (footer-langs): nothing goes between
    // </header> and <main>. An older page keeps its switcher until it is rebuilt.
    if (!isSystemPage(html)) rest = rest.replace('</header>', '</header>\n' + langSwitch(group, page));
  }
  return head + rest;
}

// ---------------------------------------------------------------------------
// Step: icons
// ---------------------------------------------------------------------------
// The favicon set at the site root (the Icons board), the same block on every page, 404.html included. It goes
// between <!-- icons:start --> / <!-- icons:end --> right after the hreflang block, else after the canonical link,
// else (404.html has neither) after the robots meta, else after the <title>.
const ICON_LINES = [
  '<link rel="icon" href="/favicon.ico" sizes="32x32">',
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
  '<link rel="icon" href="/favicon-16x16.png" type="image/png" sizes="16x16">',
  '<link rel="icon" href="/favicon-32x32.png" type="image/png" sizes="32x32">',
  '<link rel="icon" href="/favicon-48x48.png" type="image/png" sizes="48x48">',
  '<link rel="icon" href="/favicon-96x96.png" type="image/png" sizes="96x96">',
  '<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">',
  '<link rel="icon" href="/icon-512.png" type="image/png" sizes="512x512">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<link rel="manifest" href="/site.webmanifest">',
  '<meta name="theme-color" content="#0A0A0C">',
  '<meta name="color-scheme" content="dark">',
];
const ICON_FILES = ['favicon.ico', 'favicon.svg', 'favicon-16x16.png', 'favicon-32x32.png', 'favicon-48x48.png', 'favicon-96x96.png', 'apple-touch-icon.png', 'site.webmanifest', 'icon-192.png', 'icon-512.png'];

function iconBlock() {
  return ['<!-- icons:start -->', ...ICON_LINES, '<!-- icons:end -->'].join('\n');
}

function applyIcons(html) {
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return html;
  let head = html.slice(0, headEnd).replace(/^[ \t]*<!-- icons:start -->[\s\S]*?<!-- icons:end -->[ \t]*\r?\n/m, '');
  const rest = html.slice(headEnd);
  const anchors = [
    /^[ \t]*<!-- hreflang:end -->[ \t]*\r?\n/m,
    /^[ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n/m,
    /^[ \t]*<meta name="robots" content="[^"]*">[ \t]*\r?\n/m,
    /^[ \t]*<title>[\s\S]*?<\/title>[ \t]*\r?\n/m,
  ];
  for (const re of anchors) {
    if (re.test(head)) return head.replace(re, (m) => m + iconBlock() + '\n') + rest;
  }
  return head + iconBlock() + '\n' + rest;
}

// ---------------------------------------------------------------------------
// Step: rating
// ---------------------------------------------------------------------------
// The App Store rating line (the hero's and the close's) is written from tools/rating.json, which tools/rating.mjs
// reads from Apple's iTunes Lookup API, into every element marked data-rating: <p class="t-label" data-rating>…</p>.
// So every page, and every template still to come that copies the shared close, says the same figures and the day
// they were read, and a refresh of rating.json (launch day) moves them all at once. English: the line rating.mjs
// prints, "5.0 ★ App Store (US) · 12 ratings · as of Nov 27, 2026". A language without its own wording here keeps
// what it says and --check names it (the seven languages come with the string table, plan 6). Text only: never an
// AggregateRating.
// A language's wording is the line's phrases (the rating and its store, the count, the day it was read), joined here by
// ' · '. The step writes a no-break space (&nbsp;) inside each phrase and before each '·', so a narrow column breaks
// the line only after a '·' (a phone had broken it as "… 12 RATINGS · AS / OF NOV 27, 2026"). A phrase never wraps,
// so each stays short enough for a 320px phone's column: 30 characters at most in the label face.
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The seven languages (phase 5C): tools/i18n/ui.json's rating.store, rating.count_one / rating.count_other and
// rating.as_of in each, with the glossary's short date (the language's medium date, CLDR; French, Italian and
// Brazilian Portuguese write the first of a month as an ordinal), the rating with the language's decimal sign as the
// locale pages write it. The store is the US one (tools/rating.mjs reads country us), named each language's way; a
// rating.json of another store names it by its code. Plain spaces only: the step writes them as &nbsp;.
const RATING_MON = {
  de: ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'],
  fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
  it: ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'],
  'pt-br': ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'],
};
const RATING_COUNTRY = { us: { de: 'US', es: 'EE. UU.', fr: 'US', it: 'USA', ja: '米国', ko: '미국', 'pt-br': 'EUA' } };
const ratingCountry = (r, lang) => (RATING_COUNTRY[r.country] || {})[lang] || r.country.toUpperCase();
const ratingDay = (r) => r.asOf.split('-').map(Number); // [year, month, day]
const decimalComma = (s) => s.replace('.', ',');
const RATING_LINES = {
  en: (r) => {
    const [y, mo, d] = r.asOf.split('-').map(Number);
    const n = r.userRatingCount;
    return [`${r.rating} ★ App Store (${r.country.toUpperCase()})`, `${n} rating${n === 1 ? '' : 's'}`, `as of ${MON_SHORT[mo - 1]} ${d}, ${y}`];
  },
  // 5,0 ★ App Store (US) · 12 Bewertungen · Stand: 27. Nov. 2026
  de: (r) => {
    const [y, mo, d] = ratingDay(r);
    const n = r.userRatingCount;
    return [`${decimalComma(r.rating)} ★ App Store (${ratingCountry(r, 'de')})`, `${n} Bewertung${n === 1 ? '' : 'en'}`, `Stand: ${d}. ${RATING_MON.de[mo - 1]} ${y}`];
  },
  // 5.0 ★ App Store (EE. UU.) · 12 calificaciones · al 27 nov 2026 (one text for Spain and Mexico: the point, as live)
  es: (r) => {
    const [y, mo, d] = ratingDay(r);
    const n = r.userRatingCount;
    return [`${r.rating} ★ App Store (${ratingCountry(r, 'es')})`, `${n} ${n === 1 ? 'calificación' : 'calificaciones'}`, `al ${d} ${RATING_MON.es[mo - 1]} ${y}`];
  },
  // 5,0 ★ App Store (US) · 12 notes · au 27 nov. 2026
  fr: (r) => {
    const [y, mo, d] = ratingDay(r);
    const n = r.userRatingCount;
    return [`${decimalComma(r.rating)} ★ App Store (${ratingCountry(r, 'fr')})`, `${n} note${n === 1 ? '' : 's'}`, `au ${d === 1 ? '1er' : d} ${RATING_MON.fr[mo - 1]} ${y}`];
  },
  // 5,0 ★ App Store (USA) · 12 valutazioni · aggiornato al 27 nov 2026
  it: (r) => {
    const [y, mo, d] = ratingDay(r);
    const n = r.userRatingCount;
    return [`${decimalComma(r.rating)} ★ App Store (${ratingCountry(r, 'it')})`, `${n} ${n === 1 ? 'valutazione' : 'valutazioni'}`, `aggiornato al ${d === 1 ? '1°' : d} ${RATING_MON.it[mo - 1]} ${y}`];
  },
  // 5.0 ★ App Store（米国） · 12件の評価 · 2026年11月27日時点
  ja: (r) => {
    const [y, mo, d] = ratingDay(r);
    return [`${r.rating} ★ App Store（${ratingCountry(r, 'ja')}）`, `${r.userRatingCount}件の評価`, `${y}年${mo}月${d}日時点`];
  },
  // 5.0 ★ App Store (미국) · 평가 12개 · 2026년 11월 27일 기준
  ko: (r) => {
    const [y, mo, d] = ratingDay(r);
    return [`${r.rating} ★ App Store (${ratingCountry(r, 'ko')})`, `평가 ${r.userRatingCount}개`, `${y}년 ${mo}월 ${d}일 기준`];
  },
  // 5,0 ★ App Store (EUA) · 12 avaliações · em 27 de nov. de 2026
  'pt-br': (r) => {
    const [y, mo, d] = ratingDay(r);
    const n = r.userRatingCount;
    return [`${decimalComma(r.rating)} ★ App Store (${ratingCountry(r, 'pt-br')})`, `${n} ${n === 1 ? 'avaliação' : 'avaliações'}`, `em ${d === 1 ? '1º' : d} de ${RATING_MON['pt-br'][mo - 1]} de ${y}`];
  },
};
let ratingMemo;
function ratingData() {
  if (ratingMemo === undefined) {
    ratingMemo = null;
    try {
      const r = JSON.parse(read('tools/rating.json'));
      if (r && /^\d\.\d$/.test(r.rating) && Number.isInteger(r.userRatingCount) && /^[a-z]{2}$/.test(r.country) && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(r.asOf)) ratingMemo = r;
    } catch {
      /* no file, or not JSON: no line */
    }
  }
  return ratingMemo;
}
// The line's phrases for a page's language, or null (no rating.json, or no wording for that language yet).
function ratingPhrases(locale) {
  const r = ratingData();
  return r && RATING_LINES[locale] ? RATING_LINES[locale](r) : null;
}
// The line as it reads, with plain spaces (what --check compares the words with), or null.
function ratingLine(locale) {
  const phrases = ratingPhrases(locale);
  return phrases ? phrases.join(' · ') : null;
}
// The line as the step writes it into a page, or null: &nbsp; inside each phrase and before each '·', a plain space
// after each '·' (the only places the line can break).
function ratingHtml(locale) {
  const phrases = ratingPhrases(locale);
  return phrases ? phrases.map((s) => escapeXml(s).replace(/ /g, '&nbsp;')).join('&nbsp;· ') : null;
}
// A marked element: its opening tag, its name and its content (written by the step; text only).
const RATING_EL = /(<(p|span|div|dd|li)\b[^>]*\sdata-rating(?=[\s=>/])[^>]*>)([\s\S]*?)(<\/\2>)/g;
function applyRating(html, locale) {
  const line = ratingHtml(locale);
  if (!line) return html;
  return html.replace(RATING_EL, (m, open, tag, inner, close) => open + line + close);
}

// ---------------------------------------------------------------------------
// Step: schema and metadata
// ---------------------------------------------------------------------------
const STYLE_DIR = 'dance-styles/';

function isStylePage(rel) {
  return rel.startsWith(STYLE_DIR) && rel !== STYLE_DIR + 'index.html';
}

function styleNames() {
  // url → name, from the ItemList on dance-styles/index.html
  const map = new Map();
  const rel = STYLE_DIR + 'index.html';
  if (!fs.existsSync(path.join(ROOT, rel))) return map;
  for (const b of ldBlocks(read(rel))) {
    if (!b.json) continue;
    const nodes = b.json['@graph'] || [b.json];
    for (const n of nodes) {
      if (n['@type'] !== 'ItemList') continue;
      for (const item of n.itemListElement || []) {
        if (item.url && item.name) map.set(item.url, item.name);
      }
    }
  }
  return map;
}

function normalizeLang(lang) {
  if (!lang) return 'en';
  const l = lang.toLowerCase();
  if (l === 'pt-br') return 'pt-BR';
  return l.split('-')[0];
}

function pageNodeOf(graph) {
  return graph.find((n) => typeof n['@id'] === 'string' && n['@id'].endsWith('#webpage'));
}

// A file a page names (a site path /media/x.mp4, a relative ../videos/x.mp4, or a full URL) as its public URL, with
// the file under the repo when it is a local one (rel), or null for an outside file (the catalog on GCS).
function refOf(page, raw) {
  const h = decodeEntities(String(raw || '').trim());
  if (!h) return null;
  // the file's own URL, never a #fragment (a media fragment such as #t=3.8 is no part of the file's address; site.js
  // reads data-start instead)
  // (the site's own address in any spelling, //danceifyapp.com/x or https://DanceifyApp.com/x, is a local file)
  if (OTHER_ORIGIN.test(h) && !SITE_ORIGIN.test(h)) return { url: h.replace(/^\/\//, 'https://').replace(/#.*$/, ''), rel: null };
  const p = resolveInternal(page.rel, h);
  if (!p) return null;
  return { url: SITE + p.replace(/(^|\/)index\.html$/, '$1'), rel: p.slice(1) };
}

function attrOf(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decodeEntities(m[1]).trim() : '';
}

// ---------------------------------------------------------------------------
// Videos: one VideoObject per clip a page shows
// ---------------------------------------------------------------------------

// Length of an MP4 file in seconds, from its moov/mvhd box; null when it cannot be read.
function mp4Seconds(abs) {
  let buf;
  try {
    buf = fs.readFileSync(abs);
  } catch (e) {
    return null;
  }
  const walk = (start, end) => {
    for (let i = start; i + 8 <= end; ) {
      let size = buf.readUInt32BE(i);
      const type = buf.toString('latin1', i + 4, i + 8);
      let hdr = 8;
      if (size === 1) {
        size = Number(buf.readBigUInt64BE(i + 8));
        hdr = 16;
      } else if (size === 0) size = end - i;
      if (size < hdr) return null;
      if (type === 'moov') return walk(i + hdr, i + size);
      if (type === 'mvhd') {
        const v = buf[i + hdr];
        const timescale = buf.readUInt32BE(i + hdr + (v === 1 ? 20 : 12));
        const duration = v === 1 ? Number(buf.readBigUInt64BE(i + hdr + 24)) : buf.readUInt32BE(i + hdr + 16);
        return timescale ? duration / timescale : null;
      }
      i += size;
    }
    return null;
  };
  return walk(0, buf.length);
}

// Clips that are not in this repo (storage.googleapis.com): their length, measured with ffprobe.
const REMOTE_CLIP_SECONDS = {
  'https://storage.googleapis.com/danceify-assets/regular/previews/adult/edmshuffle/hero-5b7541dc.mp4': 4, // 4.000 s (2026-11-29)
};

function isoDuration(seconds) {
  return `PT${Math.max(1, Math.round(seconds))}S`;
}

// "PT4S", "PT4.625S" → 4, 4.625; null for anything else.
function secondsOfIso(v) {
  const m = String(v || '').match(/^PT(\d+(?:\.\d+)?)S$/);
  return m ? Number(m[1]) : null;
}

// A file's first commit on a history (ref): the commit time (ISO 8601 with its UTC offset) of the commit that added it;
// null when that history never had it (on the branch, a file only the branch has is not published yet).
const addedTimeCache = new Map();
function gitAddedTime(rel, ref) {
  const key = `${ref}\0${rel}`;
  if (!addedTimeCache.has(key)) {
    const r = gitRun(['log', '--diff-filter=A', '--format=%cI', ref, '--', rel]);
    const lines = (r.stdout || '').trim().split('\n').filter(Boolean);
    addedTimeCache.set(key, lines.length ? lines[lines.length - 1] : null);
  }
  return addedTimeCache.get(key);
}

// A clip on another host: the commit time when a page of this site first showed it on a history (ref; one pass over
// that history's HTML files, cached); null when no commit there has it.
const firstShownCache = new Map();
function firstShownTime(url, ref) {
  if (!firstShownCache.has(ref)) {
    const shown = new Map();
    const r = spawnSync('git', ['log', '--reverse', '--format=%x00%cI', '-p', '--unified=0', '--no-color', ref, '--', '*.html'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    let when = null;
    for (const line of (r.stdout || '').split('\n')) {
      if (line.startsWith('\0')) {
        when = line.slice(1).trim(); // the commit's time (a NUL marks the format line)
        continue;
      }
      if (!when || !line.startsWith('+') || line.startsWith('+++')) continue;
      for (const m of line.matchAll(/https:\/\/storage\.googleapis\.com\/[^"'\s<>)]+\.mp4/g)) {
        if (!shown.has(m[0])) shown.set(m[0], when);
      }
    }
    firstShownCache.set(ref, shown);
  }
  return firstShownCache.get(ref).get(url) || null;
}

// A clip's first publication on a history: a file in the repo by the commit that added it, a clip on another host by
// the commit that first showed its URL; null when that history never had it.
function publishedOn(clip, ref) {
  return clip.rel ? gitAddedTime(clip.rel, ref) : firstShownTime(clip.url, ref);
}

// The site's history before the launch: LAUNCH_BASE once the launch step sets it; until then, on the branch,
// origin/main (dateBase()); on main with no launch set, HEAD.
function preLaunchRef() {
  return LAUNCH_BASE || dateBase() || 'HEAD';
}

// A clip the launch brings: a file of this site, or a clip URL on another host, that the site before the launch never
// had.
function launchBrings(clip) {
  return !publishedOn(clip, preLaunchRef());
}

// When a clip (refOf's { url, rel }) was first published here, its VideoObject uploadDate: a clip the site had before
// the launch, its first commit there; a clip the launch brings, LAUNCH_DATE (null while that is unset: no date is
// guessed from a page's date, plan 5.2 #4); after the launch, a clip added later, its own first commit (null until it
// is committed: the build after the commit dates it).
function clipPublished(clip) {
  const before = publishedOn(clip, preLaunchRef());
  if (before) return before;
  if (!LAUNCH_DATE) return null;
  // After the launch a clip added later is dated by its own first commit on HEAD, on main or on a branch alike. (Until
  // Dec 21, 2026 a branch build gave every newer clip LAUNCH_DATE, which dated the Dec 14 clips Nov 30.)
  const own = publishedOn(clip, 'HEAD');
  if (!own) return null;
  return own.slice(0, 10) > LAUNCH_DATE.slice(0, 10) ? own : LAUNCH_DATE;
}

// A VideoObject node with its uploadDate set to `when` (its place kept, else right after contentUrl), or without one
// when `when` is null.
function withUploadDate(node, when) {
  const out = {};
  let placed = false;
  for (const [k, v] of Object.entries(node)) {
    if (k === 'uploadDate') {
      if (when) out.uploadDate = when;
      placed = true;
      continue;
    }
    out[k] = v;
    if (k === 'contentUrl' && when && !placed && !('uploadDate' in node)) {
      out.uploadDate = when;
      placed = true;
    }
  }
  if (when && !('uploadDate' in out)) out.uploadDate = when;
  return out;
}

// A clip's length in seconds: a file in the repo read from the file, a clip on another host from REMOTE_CLIP_SECONDS.
function clipSeconds(ref) {
  return ref.rel ? mp4Seconds(path.join(ROOT, ref.rel)) : REMOTE_CLIP_SECONDS[ref.url] || null;
}

// The hero clip a style page's VideoObject describes.
// New templates mark the hero film: <video data-vo data-vo-duration="PT4S" poster="..."> with its <source> files, the
// last one the largest (desktop): contentUrl is that file, thumbnailUrl the poster. Its length is read from the file
// (data-vo-duration when the file is on another host, and --check holds the attribute to the file); its first
// publication is clipPublished()'s (the commit that added the file on the site before the launch, else LAUNCH_DATE),
// or data-vo-upload="<date, or a time with its UTC offset>" for a clip the site published before under another file
// name (never on a clip the launch brings: --check). A page not yet on the new system: the first <video> after
// <div class="style-hero-video">, its first <source> and its poster (the site's card when it has none). A local file
// must exist; an outside URL (the catalog) is taken as it is.
function videoFor(page) {
  let tag;
  let src;
  const vo = page.html.match(/<video\b[^>]*\sdata-vo(?=[\s=>])[^>]*>[\s\S]*?<\/video>/);
  if (vo) {
    tag = vo[0].match(/^<video\b[^>]*>/)[0];
    const sources = [...vo[0].matchAll(/<source\b[^>]*\ssrc="([^"]*)"/g)].map((s) => s[1]);
    src = sources.length ? sources[sources.length - 1] : attrOf(tag, 'src');
  } else {
    const at = page.html.indexOf('<div class="style-hero-video">');
    if (at < 0) return null;
    const m = page.html.slice(at).match(/<video\b[^>]*>([\s\S]*?)<\/video>/);
    if (!m) return null;
    tag = m[0].match(/^<video\b[^>]*>/)[0];
    src = (m[1].match(/<source src="([^"]+\.mp4)"/) || [])[1];
    if (!src) return null;
  }
  const content = refOf(page, src);
  const poster = refOf(page, attrOf(tag, 'poster'));
  const here = (r) => !!r && (r.rel === null || existsExact(r.rel));
  if (!here(content)) return null;
  const seconds = clipSeconds(content) || (vo ? secondsOfIso(attrOf(tag, 'data-vo-duration')) : null);
  return {
    contentUrl: content.url,
    thumbnailUrl: here(poster) ? poster.url : OG_IMAGE,
    seconds: seconds || null,
    duration: seconds ? isoDuration(seconds) : null,
    uploadDate: (vo && attrOf(tag, 'data-vo-upload')) || clipPublished(content) || null,
    marked: !!vo,
    content,
  };
}

// A hero clip shorter than this is a cut of a dance video, not a whole one (the app makes 10-second videos; the full
// clips here are 10.04 s, the cuts 4 to 6 s).
const PREVIEW_UNDER_SECONDS = 9.5;

// "Ballet dance", "EDM Shuffle dance", but "Belly Dance" (not "Belly Dance dance").
function danceOf(style) {
  return /\bdance$/i.test(style) ? style : `${style} dance`;
}

// "a Ballet dance", "an EDM Shuffle dance".
function withArticle(name) {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

// The other clips a page shows, in page order (not on the home pages or the style index): a labelled clip of a page
// not yet on the new system (<video aria-label poster> with a <source>), named from its label; a film of the new system
// (a [data-film] holding its <img alt> and then its <video poster> with its <source>s, the last the desktop file),
// named from that picture's alt text, which says what the film shows. The hero film marked data-vo is "#video".
const FILM_ATTR = /\sdata-film(?=[\s=>])/g;
// A film's name and description in its page's language (the locale pages' alt texts are ui.json's alt.*, plan 6): the
// alt's lead goes ("The dance Danceify made from that photo:", "A Danceify style preview:"; up to 80 characters in a
// locale, whose leads run longer, and a Japanese lead ends on a full-width colon), the subject the photo showed is named
// as a new one ("the same golden retriever" → "a golden retriever"), and the description names the photo it refers to
// as one photo (in ja and ko ui.json's own words for it, 写真1枚 and 사진 한 장). Japanese and Korean put "the same"
// (同じ, 같은) before the subject's noun, not first: there it goes only from a film made from a photo, the subject's
// one (the first 同じ, the last 같은), so "in the same bright room" stays, as it does in English. English is as before.
const FILM_LEAD = /^[^:：]{1,80}[:：]\s*/;
const FILM_WORDS = {
  en: { lead: /^[^:]{1,60}:\s*/, same: [[/^the same\s+/i, 'a ']], photo: [[/^(The dance Danceify made from )(?:that photo|the photo in step \d+)/i, '$1one photo']] },
  de: { same: [[/^derselbe\s+/i, 'ein '], [/^dieselbe\s+/i, 'eine '], [/^dasselbe\s+/i, 'ein ']], photo: [[/^(Der Tanz, den Danceify )aus (?:diesem Foto|dem Foto in Schritt \d+)/, '$1aus einem Foto']] },
  es: { same: [[/^el mismo\s+/i, 'un '], [/^la misma\s+/i, 'una ']], photo: [[/^(El baile que Danceify creó )a partir de (?:esa foto|la foto del paso \d+)/, '$1a partir de una foto']] },
  fr: { same: [[/^le même\s+/i, 'un '], [/^la même\s+/i, 'une ']], photo: [[/^(La danse que Danceify a créée )à partir de (?:cette photo|la photo de l[’']étape \d+)/, '$1à partir d’une photo']] },
  it: { same: [[/^lo stesso\s+/i, 'un '], [/^la stessa\s+/i, 'una ']], photo: [[/^(La danza che Danceify ha creato )(?:da quella foto|dalla foto del passaggio \d+)/, '$1da una foto']] },
  ja: { inside: true, same: [[/同じ/, '']], photo: [[/^(?:その写真|ステップ\d+の写真)から(Danceifyが作ったダンス)/, '写真1枚から$1']] },
  ko: { inside: true, same: [[/같은 (?!.*같은 )/, '']], photo: [[/^(?:그 사진|\d+단계의 사진)으로( Danceify가 만든 댄스)/, '사진 한 장으로$1']] },
  'pt-br': { same: [[/^o mesmo\s+/i, 'um '], [/^a mesma\s+/i, 'uma ']], photo: [[/^(A dança que o Danceify fez )a partir (?:dessa foto|da foto do passo \d+)/, '$1a partir de uma foto']] },
};
function filmWords(alt, locale) {
  const L = FILM_WORDS[locale] || { same: [], photo: [] };
  const fromPhoto = L.photo.some(([re]) => re.test(alt));
  let name = alt.replace(L.lead || FILM_LEAD, '');
  if (!L.inside || fromPhoto) for (const [re, to] of L.same) name = name.replace(re, to);
  let description = alt;
  for (const [re, to] of L.photo) description = description.replace(re, to);
  return { name: name.charAt(0).toUpperCase() + name.slice(1), description };
}
function previewClipsOf(page) {
  if (page.key === 'index.html' || page.rel === STYLE_DIR + 'index.html') return [];
  const out = [];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  for (const m of page.html.matchAll(/<video\b([^>]*)>([\s\S]*?)<\/video>/g)) {
    const attrs = m[1];
    if (/\sdata-vo(?=[\s=>])/.test(attrs)) continue;
    const poster = (attrs.match(/\bposter="([^"]+)"/) || [])[1];
    const sources = [...m[2].matchAll(/<source\b[^>]*\ssrc="([^"]+)"/g)].map((s) => s[1]);
    if (!poster || !sources.length) continue;
    const label = (attrs.match(/\baria-label="([^"]+)"/) || [])[1];
    let name;
    let description;
    let src;
    if (label) {
      description = decodeEntities(label).trim();
      // "Preview: a dog dancing Hip-Hop in Danceify" → "A dog dancing Hip-Hop in Danceify" (any language's prefix).
      name = cap(description.replace(/^[^:：]{1,20}[:：]\s*/, ''));
      src = sources[0];
    } else {
      // The film's own picture: the last <img alt> between its [data-film] and the <video>.
      const before = page.html.slice(0, m.index);
      const films = [...before.matchAll(FILM_ATTR)];
      if (!films.length) continue;
      const seg = before.slice(films[films.length - 1].index);
      if (/<\/video>/.test(seg)) continue;
      const imgs = [...seg.matchAll(/<img\b[^>]*\salt="([^"]+)"[^>]*>/g)];
      if (!imgs.length) continue;
      const alt = decodeEntities(imgs[imgs.length - 1][1]).trim();
      // "The dance Danceify made from that photo: the same golden retriever …" → "A golden retriever …";
      // "A Danceify style preview: a golden retriever …" → "A golden retriever …". The description keeps the whole
      // text, with the photo it refers to named as one photo (each language its own way: filmWords).
      ({ name, description } = filmWords(alt, page.locale));
      src = sources[sources.length - 1];
    }
    const content = refOf(page, src);
    const thumb = refOf(page, poster);
    if (!content || !thumb) continue;
    out.push({ name, description, thumbnailUrl: thumb.url, contentUrl: content.url, content, labelled: !!label });
  }
  return out;
}

// The blog index's guides, in the order of its cards (a page not yet on the new system: <a … class="blog-card">; the
// new system: <a class="card guide" …>), under their own titles.
function blogItemList(page, ctx) {
  const urls = [];
  for (const m of page.html.matchAll(/<a\b([^>]*)>/g)) {
    const cls = (m[1].match(/\bclass="([^"]*)"/) || [])[1] || '';
    if (!/(?:^|\s)(?:blog-card|guide)(?:\s|$)/.test(cls)) continue;
    const href = (m[1].match(/\bhref="([^"#?]+)"/) || [])[1];
    const ref = href ? refOf(page, href) : null;
    if (!ref) continue;
    if (ctx.titles.has(ref.url) && !urls.includes(ref.url)) urls.push(ref.url);
  }
  return {
    '@type': 'ItemList',
    itemListElement: urls.map((url, i) => ({ '@type': 'ListItem', position: i + 1, url, name: ctx.titles.get(url) })),
  };
}

// WebPage.primaryImageOfPage: the picture marked <img data-primary> (the hero poster), with its width and height.
function primaryImageOf(page) {
  const m = page.html.match(/<img\b[^>]*\sdata-primary(?=[\s=>/])[^>]*>/);
  if (!m) return null;
  const ref = refOf(page, attrOf(m[0], 'src'));
  if (!ref) return null;
  const node = { '@type': 'ImageObject', url: ref.url };
  const w = parseInt(attrOf(m[0], 'width'), 10);
  const h = parseInt(attrOf(m[0], 'height'), 10);
  if (w > 0 && h > 0) Object.assign(node, { width: w, height: h });
  return node;
}

function serializeLd(obj) {
  return `<script type="application/ld+json">\n${JSON.stringify(obj, null, 2)}\n</script>`;
}

function applySchema(page, ctx) {
  let html = page.html;
  // FAQ markup stays on the FAQ page alone: every other page loses its FAQPage block (its questions stay on the page).
  if (!isFaqPage(page.rel)) html = stripFaqMarkup(html);
  const lang = normalizeLang(page.lang);
  const styleName = ctx.styleNames.get(page.url);
  const stylePage = isStylePage(page.rel);

  // 0. A hand-written VideoObject (a JSON-LD block of its own) of a clip the launch brings: its uploadDate is
  // clipPublished()'s (LAUNCH_DATE; none while that is unset), never a date written before the clip was published.
  // Every other hand-written VideoObject keeps its own.
  for (const b of ldBlocks(html).reverse()) {
    const n = b.json;
    if (!n || Array.isArray(n['@graph']) || n['@type'] !== 'VideoObject' || typeof n.contentUrl !== 'string') continue;
    const clip = refOf(page, n.contentUrl);
    if (!clip || !launchBrings(clip)) continue;
    const when = clipPublished(clip);
    if ((n.uploadDate || null) === when) continue;
    html = html.slice(0, b.start) + serializeLd(withUploadDate(n, when)) + html.slice(b.end);
  }

  // 0b. A managed page's Article (a JSON-LD block of its own): its datePublished and dateModified are the registry's
  // (tools/page-dates.json), its headline the page's visible title, the <h1>. A page not yet managed keeps its own.
  if (page.managed) {
    const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    const headline = h1 ? readerText(h1[1]) : null;
    for (const b of ldBlocks(html).reverse()) {
      const n = b.json;
      if (!n || Array.isArray(n['@graph']) || !['Article', 'BlogPosting', 'NewsArticle'].includes(n['@type'])) continue;
      const want = { ...n };
      if (headline) want.headline = headline;
      if (page.published) want.datePublished = page.published;
      want.dateModified = page.date;
      if (deepEqual(want, n)) continue;
      html = html.slice(0, b.start) + serializeLd(want) + html.slice(b.end);
    }
  }

  // 1. Rewrite the @graph that carries #org / #app.
  const blocks = ldBlocks(html);
  let graphBlock = blocks.find((b) => b.json && Array.isArray(b.json['@graph']) && b.json['@graph'].some((n) => n['@id'] === `${SITE}/#org`));

  // VideoObjects: "#video" for a style page's hero clip, "#video-1", "#video-2" ... for the other clips the page shows,
  // all listed on the WebPage node's "video". uploadDate is when the clip was first published here (not the page's last
  // edit); a clip already described by a hand-written VideoObject elsewhere on the page is linked by that node's @id,
  // not repeated.
  const upsertVideo = (graph) => {
    const ids = [];
    const hero = stylePage ? videoFor(page) : null;
    const heroIdx = graph.findIndex((n) => n['@type'] === 'VideoObject' && n['@id'] === `${page.url}#video`);
    if (hero) {
      // A clip under PREVIEW_UNDER_SECONDS is named and described as a preview with its own length, not with the
      // page's meta description, which speaks of the app's 10-second videos.
      const style = styleName || page.title;
      const preview = hero.seconds !== null && hero.seconds < PREVIEW_UNDER_SECONDS;
      const node = {
        '@type': 'VideoObject',
        '@id': `${page.url}#video`,
        name: preview ? `${danceOf(style)} preview made with Danceify` : `${style} AI dance video made with Danceify`,
        description: preview
          ? `A ${Math.max(1, Math.round(hero.seconds))}-second preview of ${withArticle(danceOf(style))} made with Danceify, an iPhone app that turns one photo into a 10-second dance video.`
          : page.description,
        thumbnailUrl: [hero.thumbnailUrl],
        contentUrl: hero.contentUrl,
        ...(hero.uploadDate ? { uploadDate: hero.uploadDate } : {}),
        ...(hero.duration ? { duration: hero.duration } : {}),
        inLanguage: lang,
        ...(hero.marked ? { creator: { '@id': `${SITE}/#org` } } : {}),
        publisher: { '@id': `${SITE}/#org` },
      };
      if (heroIdx >= 0) graph[heroIdx] = node;
      else graph.push(node);
      ids.push(node['@id']);
    } else if (heroIdx >= 0) graph.splice(heroIdx, 1);

    const elsewhere = new Map(); // contentUrl → @id of a VideoObject in another JSON-LD block
    for (const b of ldBlocks(html)) {
      if (!b.json || Array.isArray(b.json['@graph'])) continue;
      if (b.json['@type'] === 'VideoObject' && b.json.contentUrl) elsewhere.set(b.json.contentUrl, b.json['@id'] || null);
    }
    const clipId = (n) => `${page.url}#video-${n}`;
    const wanted = new Set();
    previewClipsOf(page).forEach((clip, i) => {
      if (elsewhere.has(clip.contentUrl)) {
        if (elsewhere.get(clip.contentUrl)) ids.push(elsewhere.get(clip.contentUrl));
        return;
      }
      // a film of the new system plays a file of this site: its length is the file's
      const seconds = clip.labelled ? null : clipSeconds(clip.content);
      const when = clipPublished(clip.content);
      const node = {
        '@type': 'VideoObject',
        '@id': clipId(i + 1),
        name: clip.name,
        description: clip.description,
        thumbnailUrl: [clip.thumbnailUrl],
        contentUrl: clip.contentUrl,
        ...(when ? { uploadDate: when } : {}),
        ...(seconds ? { duration: isoDuration(seconds) } : {}),
        publisher: { '@id': `${SITE}/#org` },
      };
      wanted.add(node['@id']);
      const idx = graph.findIndex((n) => n['@id'] === node['@id']);
      if (idx >= 0) graph[idx] = node;
      else graph.push(node);
      ids.push(node['@id']);
    });
    // Drop preview-clip nodes whose clip is gone.
    for (let i = graph.length - 1; i >= 0; i--) {
      const id = graph[i]['@id'];
      if (typeof id === 'string' && id.startsWith(`${page.url}#video-`) && !wanted.has(id)) graph.splice(i, 1);
    }

    const wp = pageNodeOf(graph);
    if (wp) {
      if (ids.length === 1) wp.video = { '@id': ids[0] };
      else if (ids.length > 1) wp.video = ids.map((id) => ({ '@id': id }));
      else delete wp.video;
    }
  };

  if (graphBlock) {
    const graph = graphBlock.json['@graph'];
    const orgIdx = graph.findIndex((n) => n['@id'] === `${SITE}/#org`);
    graph[orgIdx] = ORG;
    const siteIdx = graph.findIndex((n) => n['@id'] === `${SITE}/#website`);
    if (siteIdx >= 0) graph[siteIdx] = WEBSITE;
    const appIdx = graph.findIndex((n) => n['@id'] === `${SITE}/#app`);
    if (appIdx >= 0) graph[appIdx] = appNode(page.rel);
    else graph.splice(orgIdx + 1, 0, appNode(page.rel));
    const wp = pageNodeOf(graph);
    if (wp) {
      // The page's own <title> and meta description, so they cannot drift from the page.
      wp.name = page.title;
      if (page.description) wp.description = page.description;
      wp.inLanguage = lang;
      // the registry's dates (tools/page-dates.json); datePublished only once the page is managed
      if (page.managed && page.published) wp.datePublished = page.published;
      wp.dateModified = page.date;
      // The blog index: its guides, in the order of its cards, under their own titles.
      if (page.rel === 'blog/index.html') wp.mainEntity = blogItemList(page, ctx);
      const primary = primaryImageOf(page);
      if (primary) wp.primaryImageOfPage = primary;
      else delete wp.primaryImageOfPage;
    }
    upsertVideo(graph);
    const before = html.slice(0, graphBlock.start).replace(/[ \t]*<!-- schema:org -->[ \t]*\r?\n?$/, '');
    html = before + '<!-- schema:org -->\n' + serializeLd(graphBlock.json) + html.slice(graphBlock.end);
  } else if (stylePage) {
    const graph = [
      ORG,
      WEBSITE,
      appNode(page.rel),
      {
        '@type': 'WebPage',
        '@id': `${page.url}#webpage`,
        url: page.url,
        name: page.title,
        description: page.description,
        inLanguage: lang,
        isPartOf: { '@id': `${SITE}/#website` },
        about: { '@id': `${SITE}/#app` },
        ...(page.managed && page.published ? { datePublished: page.published } : {}),
        dateModified: page.date,
        ...(primaryImageOf(page) ? { primaryImageOfPage: primaryImageOf(page) } : {}),
      },
    ];
    upsertVideo(graph);
    const breadcrumb = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Danceify', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Dance styles', item: `${SITE}/dance-styles/` },
        { '@type': 'ListItem', position: 3, name: styleName || page.title, item: page.url },
      ],
    };
    const hasBreadcrumb = blocks.some((b) => b.json && b.json['@type'] === 'BreadcrumbList');
    const insert =
      (hasBreadcrumb ? '' : serializeLd(breadcrumb) + '\n') +
      '<!-- schema:org -->\n' +
      serializeLd({ '@context': 'https://schema.org', '@graph': graph }) +
      '\n';
    html = html.replace('</head>', insert + '</head>');
  }

  // 2. og:image / twitter:image on pages that have cards but no image.
  if (/<meta property="og:title"/.test(html) && !/<meta property="og:image"/.test(html)) {
    const imgLines =
      `<meta property="og:image" content="${OG_IMAGE}">\n` +
      `<meta property="og:image:width" content="1200">\n` +
      `<meta property="og:image:height" content="630">\n` +
      `<meta property="og:image:alt" content="${OG_IMAGE_ALT}">\n`;
    html = html.replace(/^([ \t]*<meta property="og:type" content="[^"]*">[ \t]*\r?\n)/m, (m) => m + imgLines);
  }
  if (/<meta property="og:title"/.test(html) && !/<meta property="og:site_name"/.test(html)) {
    html = html.replace(/^([ \t]*<meta property="og:type" content="[^"]*">[ \t]*\r?\n)/m, (m) => m + '<meta property="og:site_name" content="Danceify">\n');
  }
  if (/<meta name="twitter:card"/.test(html) && !/<meta name="twitter:image"/.test(html)) {
    html = html.replace(/^([ \t]*<meta name="twitter:description" content="[^"]*">[ \t]*\r?\n)/m, (m) => m + `<meta name="twitter:image" content="${OG_IMAGE}">\n`);
  }

  // 3. RSS discovery link on the home page and the blog index.
  if ((page.rel === 'index.html' || page.rel === 'blog/index.html') && !/type="application\/rss\+xml"/.test(html)) {
    html = html.replace(
      /^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m,
      (m) => m + `<link rel="alternate" type="application/rss+xml" title="Danceify guides" href="${SITE}/feed.xml">\n`
    );
  }
  return html;
}

// ---------------------------------------------------------------------------
// Step: sitemap.xml
// ---------------------------------------------------------------------------
// No <priority>: Google ignores it (seo.md); each <url> has its loc, lastmod and hreflang alternates.
function sortForSitemap(a, b) {
  const rank = (p) => (p.rel === 'index.html' ? 0 : p.locale === 'en' ? 1 : 2 + LOCALE_ORDER.indexOf(p.locale));
  return rank(a) - rank(b) || a.rel.localeCompare(b.rel);
}

function buildSitemap(pages, groups) {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"', '        xmlns:xhtml="http://www.w3.org/1999/xhtml">'];
  for (const p of [...pages].filter((p) => p.rel !== '404.html' && !hiddenFromGoogle(p.rel)).sort(sortForSitemap)) {
    out.push('  <url>');
    out.push(`    <loc>${p.url}</loc>`);
    out.push(`    <lastmod>${p.date}</lastmod>`);
    const group = groups.get(p.key) || {};
    const shown = shownLocales(group);
    if (shown.length >= 2) {
      for (const loc of shown) out.push(`    <xhtml:link rel="alternate" hreflang="${LOCALES[loc].hreflang}" href="${group[loc].url}"/>`);
      if (shown.includes('en')) out.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${group.en.url}"/>`);
    }
    out.push('  </url>');
  }
  out.push('</urlset>', '');
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Step: llms.txt and llms-full.txt
// ---------------------------------------------------------------------------
function blogPosts(pages) {
  return pages
    .filter((p) => p.rel.startsWith('blog/') && p.rel !== 'blog/index.html')
    .map((p) => ({ ...p, published: datePublished(p.rel, p.html) }))
    .sort((a, b) => b.published.localeCompare(a.published) || a.rel.localeCompare(b.rel));
}

function replaceSection(text, heading, bodyLines, tag) {
  const start = `[//]: # (generated:start ${tag})`;
  const end = `[//]: # (generated:end ${tag})`;
  const generated = [start, ...bodyLines, end].join('\n');
  const marked = new RegExp(`\\[//\\]: # \\(generated:start ${tag}\\)[\\s\\S]*?\\[//\\]: # \\(generated:end ${tag}\\)`);
  if (marked.test(text)) return text.replace(marked, () => generated);
  const re = new RegExp(`(^## ${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*\\n\\n?)([\\s\\S]*?)(?=\\n## |$(?![\\r\\n]))`, 'm');
  if (!re.test(text)) throw new Error(`llms.txt: section "## ${heading}" not found`);
  return text.replace(re, (m, head) => head + generated + '\n');
}

function buildLlms(pages) {
  let text = read('llms.txt');
  const localePages = pages.filter((p) => p.locale !== 'en').sort((a, b) => LOCALE_ORDER.indexOf(a.locale) - LOCALE_ORDER.indexOf(b.locale) || a.rel.localeCompare(b.rel));
  const langLines = localePages.map((p) => `- [${LOCALES[p.locale].name}: ${p.title}](${p.url})`);
  if (!langLines.length) langLines.push('- (none yet)');
  text = replaceSection(text, 'Pages in other languages', langLines, 'locale-pages');

  const guideLines = blogPosts(pages).map((p) => `- [${p.title}](${p.url}): ${p.description}`);
  guideLines.push(`- [All guides](${SITE}/blog/)`);
  text = replaceSection(text, 'Guides', guideLines, 'guides');
  return text;
}

function inlineText(s) {
  return decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

// The top-level pieces of an HTML fragment: each element at depth 0 with all it holds, and each run of text between
// them.
function topLevelParts(html) {
  const parts = [];
  const re = /<(\/?)([a-z][a-z0-9-]*)\b[^>]*?(\/?)>/gi;
  let depth = 0;
  let start = 0;
  let m;
  while ((m = re.exec(html))) {
    const voidTag = !!m[3] || /^(img|br|hr|input|meta|link|source|wbr|track)$/i.test(m[2]);
    if (m[1]) {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        parts.push(html.slice(start, re.lastIndex));
        start = re.lastIndex;
      }
    } else if (!voidTag) {
      if (depth === 0) {
        if (html.slice(start, m.index).trim()) parts.push(html.slice(start, m.index));
        start = m.index;
      }
      depth++;
    }
  }
  if (html.slice(start).trim()) parts.push(html.slice(start));
  return parts;
}

// A list item as llms-full.txt writes it. A row of the new system's .rows lists (<li><span class="rows__name">App
// Store ID</span><p>6760788471</p></li>, or a name, a .rows__value and a note) reads "App Store ID: 6760788471", its
// other parts apart ("One-time coin packs: from $3.99 (US); no subscription"), as live's <dt>/<dd> lists read; any
// other item, its text.
function listItemText(c) {
  const name = c.match(/^\s*<(span|strong|b|dt)\b[^>]*\bclass="(?:[^"]*\s)?rows__name(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/\1>/i);
  if (!name) return inlineText(c);
  const parts = topLevelParts(c.slice(name[0].length)).map(inlineText).filter(Boolean);
  return parts.length ? `${inlineText(name[2])}: ${parts.join('; ')}` : inlineText(name[2]);
}

// Drops every element marked data-llms="skip" (the page's chrome: eyebrows such as "Who dances 01 / 04", the film's
// "Now playing" line) with all it holds, counting nested tags of its own name so the cut ends at its own close.
function dropSkipped(html) {
  const re = /<([a-z][a-z0-9-]*)\b[^>]*\sdata-llms="skip"[^>]*>/gi;
  let out = '';
  let i = 0;
  let m;
  while ((m = re.exec(html))) {
    if (m.index < i) continue;
    out += html.slice(i, m.index);
    const tag = m[1].toLowerCase();
    let pos = m.index + m[0].length;
    if (!/^(img|br|hr|input|meta|link|source|wbr|track)$/.test(tag) && !m[0].endsWith('/>')) {
      const open = new RegExp(`<${tag}\\b`, 'gi');
      const close = new RegExp(`</${tag}\\s*>`, 'gi');
      for (let depth = 1; depth > 0; ) {
        open.lastIndex = pos;
        close.lastIndex = pos;
        const o = open.exec(html);
        const c = close.exec(html);
        if (!c) {
          pos = html.length;
          break;
        }
        if (o && o.index < c.index) {
          depth++;
          pos = o.index + 1;
        } else {
          depth--;
          pos = c.index + c[0].length;
        }
      }
    }
    i = pos;
    re.lastIndex = pos;
  }
  return out + html.slice(i);
}

function htmlToText(html) {
  let b = (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [null, html])[1];
  b = b.replace(/<!--[\s\S]*?-->/g, '');
  b = dropSkipped(b);
  b = b.replace(/<(script|style|svg|video|noscript|iframe|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  b = b.replace(/<(nav|header|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  // h1 → ##, h2 → ###, …: the page title is the only level-1 heading in llms-full.txt.
  b = b.replace(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, c) => `\n\n${'#'.repeat(Math.min(6, +t[1] + 1))} ${inlineText(c)}\n\n`);
  b = b.replace(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi, (m, dt, dd) => `\n- ${inlineText(dt)}: ${inlineText(dd)}\n`);
  b = b.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (m, row) => {
    const cells = [];
    row.replace(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi, (mm, c) => cells.push(inlineText(c)));
    return `\n${cells.join(' | ')}\n`;
  });
  b = b.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (m, c) => `\n- ${listItemText(c)}\n`);
  b = b.replace(/<br\s*\/?>/gi, '\n');
  b = b.replace(/<\/(p|div|section|article|ul|ol|dl|table|blockquote|figure|figcaption|details|summary|aside|main)>/gi, '\n\n');
  b = b.replace(/<[^>]+>/g, '');
  b = decodeEntities(b);
  return b
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^(- .*)\n\n(?=- )/gm, '$1\n')
    .trim();
}

function fullTextOrder(pages) {
  const byRel = new Map(pages.map((p) => [p.rel, p]));
  const en = pages.filter((p) => p.locale === 'en');
  const pick = (rel) => (byRel.has(rel) ? [byRel.get(rel)] : []);
  const fixed = new Set(['index.html', 'about/index.html', 'faq.html', 'support.html', 'privacy.html', 'terms.html', '404.html']);
  const answers = en.filter((p) => /^[^/]+\/index\.html$/.test(p.rel) && !fixed.has(p.rel) && !p.rel.startsWith(STYLE_DIR) && !p.rel.startsWith('blog/'));
  const styles = en.filter((p) => isStylePage(p.rel)).sort((a, b) => a.rel.localeCompare(b.rel));
  // The facts, the answer pages and the guides (pricing, Android ...) come before the long dance-style essays, so a
  // reader that cuts the file short still gets them. Terms stay out: they list legacy plan prices.
  return [
    ...pick('index.html'),
    ...pick('about/index.html'),
    ...pick('faq.html'),
    ...pick('support.html'),
    ...answers.sort((a, b) => a.rel.localeCompare(b.rel)),
    ...blogPosts(pages),
    ...pick('privacy.html'),
    ...pick(STYLE_DIR + 'index.html'),
    ...styles,
  ];
}

function buildLlmsFull(pages, llmsText) {
  const header = llmsText.split(/\n## /)[0].trimEnd();
  const out = [header, '', 'This file holds the full text of the English pages on danceifyapp.com. The short index is https://danceifyapp.com/llms.txt.', ''];
  for (const p of fullTextOrder(pages)) {
    out.push('---', '', `# ${p.title}`, '', `URL: ${p.url}`, `Updated: ${p.date}`);
    if (p.description) out.push('', p.description);
    out.push('', htmlToText(p.html), '');
  }
  const localePages = pages.filter((p) => p.locale !== 'en').sort((a, b) => LOCALE_ORDER.indexOf(a.locale) - LOCALE_ORDER.indexOf(b.locale) || a.rel.localeCompare(b.rel));
  if (localePages.length) {
    out.push('---', '', '# Pages in other languages', '');
    for (const p of localePages) out.push(`- ${LOCALES[p.locale].name}: ${p.title} — ${p.url}`);
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Step: feed.xml
// ---------------------------------------------------------------------------
function rfc822(iso) {
  return new Date(`${iso}T12:00:00Z`).toUTCString();
}
// A feed time for a day: the moment behind the registry's date (the build log's time, or the build's clock while
// pending), when that moment falls on that day; else the day at noon UTC (no such moment recorded).
function feedTime(day, at) {
  return at && siteDay(at) === day ? new Date(at).toUTCString() : rfc822(day);
}

function buildFeed(pages) {
  const posts = blogPosts(pages);
  const latest = posts.reduce((d, p) => (p.date > d ? p.date : d), posts.length ? posts[0].date : '2026-01-01');
  // the newest real moment behind that day (the registry's modifiedAt of a guide dated that day), if any
  const latestAt = posts.map((p) => (dateEntry(p.rel) || {}).modifiedAt).filter((at) => at && siteDay(at) === latest).sort().pop() || null;
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>Danceify guides</title>',
    `    <link>${SITE}/blog/</link>`,
    '    <description>Guides from Danceify, the iPhone app that turns one photo of a person, a baby, a dog or a cat into a 10-second dance video.</description>',
    '    <language>en</language>',
    `    <lastBuildDate>${feedTime(latest, latestAt)}</lastBuildDate>`,
    `    <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>`,
  ];
  for (const p of posts) {
    out.push('    <item>');
    out.push(`      <title>${escapeXml(p.title)}</title>`);
    out.push(`      <link>${p.url}</link>`);
    out.push(`      <guid isPermaLink="true">${p.url}</guid>`);
    // every guide's real first-live moment from the registry (the build log's), when it falls on its published day
    out.push(`      <pubDate>${feedTime(p.published, (dateEntry(p.rel) || {}).publishedAt)}</pubDate>`);
    out.push(`      <description>${escapeXml(p.description)}</description>`);
    out.push('    </item>');
  }
  out.push('  </channel>', '</rss>', '');
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// --check
// ---------------------------------------------------------------------------
// The site's own address as a browser reads it in a link, before the path: https or http (GitHub Pages sends http to
// https), or protocol-relative (//host/ takes the page's https), the host in any letter case (a host is
// case-insensitive: DanceifyApp.com is danceifyapp.com), with or without www. (redirected to the bare host), a
// fully qualified trailing dot or the scheme's own port. A link that reads as the site is a site path and is checked
// like /media/x.jpg; any other //host/ or scheme:// address is outside.
const SITE_ORIGIN = /^(?:https?:)?\/\/(?:www\.)?danceifyapp\.com\.?(?::(?:443|80))?(?=[/?#]|$)/i;
const OTHER_ORIGIN = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
function resolveInternal(pageRel, href) {
  let h = href.trim();
  if (!h || /^(#|mailto:|tel:|javascript:|data:)/i.test(h)) return null;
  const site = h.match(SITE_ORIGIN);
  if (site) h = h.slice(site[0].length).replace(/^(?=[?#]|$)/, '/');
  else if (OTHER_ORIGIN.test(h)) return null;
  h = h.replace(/[?#].*$/, '');
  if (!h) return null;
  const base = '/' + path.posix.dirname(pageRel) + '/';
  // dot segments resolved as a browser resolves them (/media/../.work/x.jpg asks for /.work/x.jpg); a final slash stays
  let p = path.posix.resolve(base, h);
  if (h.endsWith('/') && !p.endsWith('/')) p += '/';
  if (p.endsWith('/')) p += 'index.html';
  return p;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// The custom product page whose ppid every App Store link of a page group carries (/check-app counts the site's
// App Store links by ppid): the dog pages (the English one has its own), the cat pages and the baby pages.
const PPID = {
  dogEn: '005b44d8-6aa0-43fa-9033-7176d005b4b1',
  dogIntl: 'e469aafb-fad4-4900-8a77-be2cad3612e7',
  cat: '66df02bb-1e19-46f8-94c3-ccd75db0a0ba',
  baby: '62c33d7c-42c2-4469-a736-dd0a20d62853',
};
const KNOWN_PPIDS = new Set(Object.values(PPID));

function ppidFor(page) {
  if (page.key === 'make-my-dog-dance-video/index.html') return page.locale === 'en' ? PPID.dogEn : PPID.dogIntl;
  if (page.key === 'ai-cat-dance/index.html') return PPID.cat;
  if (page.key === 'dancing-baby-video/index.html') return PPID.baby;
  return null;
}

// Every JSON-LD @type a page states (the blocks' own and their @graph nodes', not the nested ones).
function ldTypes(html) {
  const types = new Set();
  for (const b of ldBlocks(html)) {
    if (!b.json) continue;
    for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) {
      for (const t of [].concat(n['@type'] || [])) types.add(String(t));
    }
  }
  return types;
}

function ldNode(html, id) {
  for (const b of ldBlocks(html)) {
    if (!b.json) continue;
    for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) if (n['@id'] === id) return n;
  }
  return null;
}

// The words a visitor can read in <main>, for "is this FAQPage question on the page": tags, scripts and comments
// out, entities decoded, quotes and spaces made plain, lower case.
function plainText(s) {
  return decodeEntities(s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[\s  ]+/g, ' ')
    .trim()
    .toLowerCase();
}

function faqQuestions(html) {
  const out = [];
  for (const b of ldBlocks(html)) {
    if (!b.json) continue;
    for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) {
      if ([].concat(n['@type'] || []).includes('FAQPage')) for (const q of [].concat(n.mainEntity || [])) if (q && q.name) out.push(String(q.name));
    }
  }
  return out;
}

// The URLs of one srcset or imagesrcset attribute ("a.jpg 360w, b.jpg 540w").
function srcsetUrls(v) {
  return v.split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
}

// The @types of every page against a git ref (--base=origin/main): a type the ref's page has and this page lacks is
// a problem (HowTo aside, which the rebuild drops everywhere); the types a page adds, and every difference in the
// generated #org and #app nodes (dateModified aside), are listed for a read.
function compareBase(pages, ref) {
  const problems = [];
  const notes = [];
  for (const p of pages) {
    const r = spawnSync('git', ['show', `${ref}:${p.rel}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) {
      notes.push(`${p.rel}: not on ${ref}`);
      continue;
    }
    const before = ldTypes(r.stdout);
    const after = ldTypes(p.html);
    // (HowTo went with the rebuild; a FAQPage block stays on the FAQ page and its translations alone)
    const missing = [...before].filter((t) => t !== 'HowTo' && !(t === 'FAQPage' && !isFaqPage(p.rel)) && !after.has(t));
    const added = [...after].filter((t) => !before.has(t));
    if (missing.length) problems.push(`${p.rel}: JSON-LD @type ${missing.join(', ')} is on ${ref} but not on this page`);
    if (added.length) notes.push(`${p.rel}: adds @type ${added.join(', ')}`);
    for (const id of [`${SITE}/#org`, `${SITE}/#app`]) {
      const a = ldNode(r.stdout, id);
      const b = ldNode(p.html, id);
      if (!a && !b) continue;
      if (!a || !b) {
        problems.push(`${p.rel}: the ${id.slice(SITE.length + 1)} node is ${a ? 'missing here' : `not on ${ref}`}`);
        continue;
      }
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== 'dateModified' && !deepEqual(a[k], b[k]));
      if (keys.length) notes.push(`${p.rel}: the ${id.slice(SITE.length + 1)} node differs from ${ref} in ${keys.join(', ')}`);
    }
  }
  return { problems, notes };
}

// --check's date rules for one page (tools/page-dates.json; see "Dates" above).
function dateProblems(p) {
  const out = [];
  const e = dateEntry(p.rel);
  if (!e) return [`${p.rel}: no entry in ${DATES_FILE}; run the build (a new page is dated the day it is first built)`];
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!day.test(e.modified || '')) out.push(`${p.rel}: ${DATES_FILE} gives modified "${e.modified}", not YYYY-MM-DD`);
  if (e.published != null && !day.test(e.published)) out.push(`${p.rel}: ${DATES_FILE} gives published "${e.published}", not YYYY-MM-DD`);
  if (e.managed && !e.published) out.push(`${p.rel}: managed in ${DATES_FILE} but has no published date`);
  if (e.published && e.modified && e.published > e.modified) out.push(`${p.rel}: ${DATES_FILE} has it published ${e.published}, after its last change ${e.modified}`);
  if (e.modified && e.modified > localToday()) out.push(`${p.rel}: ${DATES_FILE} dates it ${e.modified}, a day still to come`);
  if (e.fp !== fingerprintHash(p.html)) out.push(`${p.rel}: its words changed since ${DATES_FILE} dated it; run the build (it dates the page today)`);
  const nodes = ldBlocks(p.html).flatMap((b) => (b.json ? (Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) : []));
  const wp = nodes.find((n) => typeof n['@id'] === 'string' && n['@id'].endsWith('#webpage'));
  if (wp && wp.dateModified !== e.modified) out.push(`${p.rel}: its WebPage dateModified ${wp.dateModified} is not ${DATES_FILE}'s ${e.modified}; run the build`);
  if (!e.managed) {
    // a page not yet managed whose words the build has just dated: its own "Updated" lines and Article must say that
    // day too, or the page contradicts itself; manage it (tools/page-dates.mjs --manage) in the same batch
    if (e.pending) {
      // every "updated" line in the eight languages ("Published" lines carry the first-publish day)
      const squash = (s) => decodeEntities(s).replace(/[\s   ]+/g, '');
      const text = decodeEntities(p.html.replace(RATING_EL, (m, open, tag, inner, close) => open + close).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(INLINE_TAGS, '').replace(/<[^>]+>/g, ' ')).replace(/[\s   ]+/g, ' ');
      const stale = new Set();
      DATE_LINE_RES.forEach((re, i) => {
        for (const m of text.matchAll(re)) {
          if (m[0].includes(DATE_MARK) || /^(?:[Aa]s of|[Pp]ublished)/.test(m[0])) continue;
          if (!squash(m[0]).includes(squash(longDate(e.modified, DATE_LINE_LOCALES[i])))) stale.add(m[0].trim());
        }
      });
      for (const line of stale) out.push(`${p.rel}: its words were dated ${e.modified}, but it still says "${line}"; manage it in this batch (tools/page-dates.mjs --manage) so its date lines are written`);
      for (const n of nodes.filter((x) => ['Article', 'BlogPosting', 'NewsArticle'].includes(x['@type']))) {
        if (n.dateModified && n.dateModified !== e.modified) out.push(`${p.rel}: its words were dated ${e.modified}, but its Article says ${n.dateModified}; manage it in this batch`);
      }
    }
    return out;
  }
  if (wp && wp.datePublished !== e.published) out.push(`${p.rel}: its WebPage datePublished ${wp.datePublished} is not ${DATES_FILE}'s ${e.published}; run the build`);
  for (const n of nodes.filter((x) => ['Article', 'BlogPosting', 'NewsArticle'].includes(x['@type']))) {
    if (n.datePublished !== e.published || n.dateModified !== e.modified) out.push(`${p.rel}: its Article says ${n.datePublished} / ${n.dateModified}, ${DATES_FILE} ${e.published} / ${e.modified}; run the build`);
  }
  for (const m of p.html.matchAll(TIME_EL)) {
    const of = (m[1].match(/\sdata-date-of="([^"]+)"/) || [])[1] || p.rel;
    const o = dateEntry(of);
    const want = o && (m[2] === 'published' ? o.published : o.modified);
    if (!want) out.push(`${p.rel}: <time data-date="${m[2]}"${of === p.rel ? '' : ` data-date-of="${of}"`}> names no date in ${DATES_FILE}`);
    else if (m[0] !== `<time datetime="${want}"${m[1].replace(/\sdatetime="[^"]*"/, '')}>${longDate(want, p.locale)}</time>`) out.push(`${p.rel}: a <time data-date="${m[2]}"> does not say ${want}; run the build`);
  }
  // every "Published …", "Updated …" or "Facts current as of …" line (and the seven languages' lines) is a <time
  // data-date> the build writes, so no date a reader sees can drift from the markup ("as of <date>" inside a sentence
  // is a fact's date, not the page's, and may stay as written)
  const text = decodeEntities(
    p.html
      .replace(RATING_EL, (m, open, tag, inner, close) => open + close) // the rating lines are the build's, with their own day
      .replace(TIME_EL, ` ${DATE_MARK} `)
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/[\s\u00a0\u2007\u202f]+/g, ' ');
  for (const re of DATE_LINE_RES) {
    for (const m of text.matchAll(re)) {
      if (m[0].includes(DATE_MARK) || /^[Aa]s of/.test(m[0])) continue;
      out.push(`${p.rel}: a date line written by hand ("${m[0]}"); put its date in <time data-date="modified"> (or "published") so the build writes it`);
    }
  }
  return out;
}
// A page not yet managed: its newest English "Updated"/"Facts current as of" day, when it differs from its date.
function legacyDateLine(p) {
  if (pageManaged(p.rel)) return null;
  const days = [...p.html.matchAll(new RegExp(`\\b(?:Updated|[Ff]acts current as of) (${MONTHS_EN.join('|')}) (\\d{1,2}), (\\d{4})`, 'g'))].map((m) => isoFromLongDate(m[1], m[2], m[3])).filter(Boolean).sort();
  const shown = days.pop();
  return shown && shown !== p.date ? `${p.rel} (dated ${p.date}, page says ${shown})` : null;
}

function check(pages, groups, exclude, opts = {}) {
  const problems = [];
  const drift = [];
  const staleDates = [];
  const undatedClips = []; // VideoObjects with no uploadDate: clips the launch brings, while LAUNCH_DATE is unset
  // a file exists only as written, letter case included (GitHub Pages is case-sensitive, this disk is not)
  const exists = (p) => existsExact(p);
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  // a file the site names is served only when it is there letter for letter, git tracks it and no segment of its path
  // is a dot-folder, shots or node_modules (refProblem): the reason it is not, or null
  const served = (p) => refProblem(p);
  if (trackedFiles() === false) problems.push('git ls-files failed: --check cannot tell which files GitHub Pages will publish (run it inside the repo)');
  let ldCount = 0;
  let linkCount = 0;
  let skipped = 0;
  let systemPages = 0;

  for (const p of pages) {
    if (exclude.has(topDir(p.rel))) {
      skipped++;
      continue;
    }
    const system = isSystemPage(p.html);
    if (system) systemPages++;
    // the rules of the new templates: on every page built on them, and on every page with --strict
    const strict = system || !!opts.strict;
    const blocks = ldBlocks(p.html);
    const typesSeen = new Map();
    for (const b of blocks) {
      ldCount++;
      if (b.error) problems.push(`${p.rel}: JSON-LD does not parse (${b.error})`);
      if (!b.json) continue;
      const t = Array.isArray(b.json['@graph']) ? '@graph' : String(b.json['@type']);
      typesSeen.set(t, (typesSeen.get(t) || 0) + 1);
    }
    for (const [t, n] of typesSeen) if (n > 1) problems.push(`${p.rel}: ${n} JSON-LD blocks of type ${t}`);
    // dates (tools/page-dates.json): an entry for every page, its words as the registry dated them, its markup dates
    // the registry's; on a managed page every date it shows too, and no date line written by hand. A page not yet
    // managed whose English "Updated"/"Facts current as of" line differs from its date is a warning.
    if (p.rel !== '404.html') {
      problems.push(...dateProblems(p));
      const stale = legacyDateLine(p);
      if (stale) staleDates.push(stale);
    }
    // FAQ markup: on the FAQ page and its translations, and on no other page (the schema step removes it there)
    const faqMarked = ldTypes(p.html).has('FAQPage');
    if (isFaqPage(p.rel) && !faqMarked) problems.push(`${p.rel}: the FAQ page has no FAQPage block`);
    if (!isFaqPage(p.rel) && faqMarked) problems.push(`${p.rel}: a FAQPage block on a page that is not the FAQ page (FAQ markup belongs to faq.html and its translations); run the build`);
    // hidden from Google only: the googlebot meta right after the robots meta on the pages of GOOGLE_HIDDEN_PAGES, a
    // robots meta that still lets every other engine index them, and no googlebot meta on any other page
    const gb = [...p.html.matchAll(/<meta\b[^>]*\bname\s*=\s*["']?googlebot\b[^>]*>/gi)].map((x) => x[0]);
    if (hiddenFromGoogle(p.rel)) {
      if (gb.length !== 1 || gb[0] !== GOOGLEBOT_TAG) problems.push(`${p.rel}: a page hidden from Google carries ${GOOGLEBOT_TAG} once (it has ${gb.length ? gb.join(' ') : 'none'}); run the build`);
      else if (!new RegExp(`<meta name="robots" content="[^"]*">[ \\t]*\\r?\\n[ \\t]*${GOOGLEBOT_TAG}`).test(p.html)) problems.push(`${p.rel}: ${GOOGLEBOT_TAG} is not right after the robots meta; run the build`);
      if (/\bnoindex\b/i.test(attr(p.html, /<meta name="robots" content="([^"]*)"/))) problems.push(`${p.rel}: hidden from Google only, yet its robots meta says noindex, which hides it from every search engine`);
    } else if (gb.length) problems.push(`${p.rel}: a googlebot meta (${gb.join(' ')}) on a page that is not hidden from Google (GOOGLE_HIDDEN_PAGES); run the build`);
    // the icon block, on every page (404.html too)
    const ib = p.html.match(/<!-- icons:start -->[\s\S]*?<!-- icons:end -->/);
    if (!ib) problems.push(`${p.rel}: no icon block (<!-- icons:start --> … <!-- icons:end -->); run the build`);
    else if (ib[0] !== iconBlock()) problems.push(`${p.rel}: the icon block differs from the tool's; run the build`);
    // the Smart App Banner, on every page
    if (!/<meta name="apple-itunes-app" content="app-id=6760788471">/.test(p.html)) problems.push(`${p.rel}: no <meta name="apple-itunes-app" content="app-id=6760788471"> (the Smart App Banner)`);
    // exactly one canonical link, to the page itself (in any spelling of the tag); none on the error page
    const canonicals = [...p.html.matchAll(/<link\b[^>]*\brel\s*=\s*["']?canonical\b[^>]*>/gi)];
    if (p.rel === '404.html' ? canonicals.length : canonicals.length !== 1) problems.push(`${p.rel}: ${canonicals.length} canonical link(s); ${p.rel === '404.html' ? 'the error page has none' : 'a page has exactly one, to itself'}`);
    if (p.rel !== '404.html') {
      if (!p.canonical) problems.push(`${p.rel}: no canonical link`);
      else if (p.canonical !== p.url) problems.push(`${p.rel}: canonical is ${p.canonical}, expected ${p.url}`);
      const want = LOCALES[p.locale].hreflang.toLowerCase();
      if (normalizeLang(p.lang).toLowerCase() !== want) problems.push(`${p.rel}: <html lang="${p.lang}"> but the directory says ${want}`);
      if (!p.title) problems.push(`${p.rel}: no <title>`);
    }
    // hreflang targets
    const hre = /<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g;
    let m;
    while ((m = hre.exec(p.html))) {
      const target = resolveInternal(p.rel, m[2]);
      const no = target ? served(target) : 'does not resolve to a page';
      if (no) problems.push(`${p.rel}: hreflang ${m[1]} points to ${m[2]}, which ${no}`);
    }
    // the hreflang set: none on a page hidden from Google; on any other page of a group Google is shown in 2+
    // languages, the page itself, only pages Google is shown, x-default the English one, each naming this page back
    const alts = [...p.html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map((x) => ({ lang: x[1], href: x[2] }));
    const shownSet = p.rel === '404.html' ? [] : shownLocales(groups.get(p.key) || {});
    if (hiddenFromGoogle(p.rel)) {
      if (alts.length) problems.push(`${p.rel}: hidden from Google, yet it carries ${alts.length} hreflang link(s); run the build`);
    } else if (shownSet.length >= 2 && !alts.length) problems.push(`${p.rel}: no hreflang set, though Google is shown this page in ${shownSet.length} languages; run the build`);
    else if (alts.length) {
      if (!alts.some((a) => a.href === p.url && a.lang === LOCALES[p.locale].hreflang)) problems.push(`${p.rel}: its hreflang set does not name the page itself as ${LOCALES[p.locale].hreflang}`);
      for (const a of alts) {
        const t = byUrl.get(a.href);
        if (!t) continue; // (a link to no page is named above)
        if (hiddenFromGoogle(t.rel)) problems.push(`${p.rel}: hreflang ${a.lang} points to ${a.href}, a page hidden from Google; run the build`);
        else if (a.lang === 'x-default' ? t.locale !== 'en' : LOCALES[t.locale].hreflang !== a.lang) problems.push(`${p.rel}: hreflang ${a.lang} points to ${a.href}, a page in ${LOCALES[t.locale].hreflang}`);
        else if (!t.html.includes(`<link rel="alternate" hreflang="${LOCALES[p.locale].hreflang}" href="${p.url}">`)) problems.push(`${p.rel}: ${a.href} does not name this page back in its hreflang set`);
      }
    }
    // internal links, sources, posters, srcset and imagesrcset entries (data-src and the like too), url() in a style
    // attribute or block, and site URLs anywhere in the file (JSON-LD included), the site's address in any spelling
    // a browser takes for it (SITE_ORIGIN: //danceifyapp.com/x, http://, any letter case, www.)
    const seen = new Set();
    const re = /\b(href|src|poster|srcset|imagesrcset)="([^"]*)"|"((?:https?:)?\/\/(?:www\.)?danceifyapp\.com\.?(?::(?:443|80))?\/[^"\s<)]*)"|\burl\(\s*(?:&quot;|["'])?([^"'()\s]+?)(?:&quot;|["'])?\s*\)/gi;
    while ((m = re.exec(p.html))) {
      const raws = m[4] !== undefined ? [m[4]] : m[3] !== undefined ? [m[3]] : /srcset$/i.test(m[1]) ? srcsetUrls(m[2]) : [m[2]];
      for (const raw of raws) {
        if (seen.has(raw)) continue;
        seen.add(raw);
        const target = resolveInternal(p.rel, decodeEntities(raw));
        if (!target) continue;
        linkCount++;
        const no = served(target);
        if (no) problems.push(`${p.rel}: link to ${raw} ${no}`);
        const moved = redirectOf(target.slice(1));
        if (moved) problems.push(`${p.rel}: link to ${raw}, a page merged into ${withHash('/' + moved.rel.replace(/(^|\/)index\.html$/, '$1'), moved.hash)}: link that address`);
      }
    }
    // a VideoObject names its file's own URL: no #fragment (a film starts on its poster's frame by data-start, never
    // by a media fragment). Its uploadDate is the clip's first publication (plan 5.2 #4): a clip the launch brings
    // carries LAUNCH_DATE, or none while that is unset (counted below; --strict fails it), never a page's date or a
    // date written by hand before the clip went live.
    for (const b of blocks) {
      if (!b.json) continue;
      for (const n of Array.isArray(b.json['@graph']) ? b.json['@graph'] : [b.json]) {
        if (![].concat(n['@type'] || []).includes('VideoObject')) continue;
        for (const k of ['contentUrl', 'thumbnailUrl', 'embedUrl']) {
          if (typeof n[k] === 'string' && n[k].includes('#')) problems.push(`${p.rel}: VideoObject ${k} ${n[k]} carries a #fragment`);
        }
        const clip = typeof n.contentUrl === 'string' ? refOf(p, n.contentUrl) : null;
        const id = n['@id'] || n.contentUrl;
        if (clip && launchBrings(clip)) {
          const want = clipPublished(clip);
          if ((n.uploadDate || null) !== want) problems.push(`${p.rel}: VideoObject ${id} is a clip the launch brings (not on ${preLaunchRef()}); its uploadDate is ${want ? `LAUNCH_DATE, ${want}` : 'left out until LAUNCH_DATE is set'}, not "${n.uploadDate}": run the build`);
        }
        if (!n.uploadDate) undatedClips.push(`${p.rel} ${id}`);
      }
    }
    // App Store links: a page group's ppid on every one, first in the query (/check-app reads [?&]ppid=), and no ppid
    // the site does not know; the store's host in any spelling a browser takes for it (//apps.apple.com/, http://, any
    // letter case), so a link written another way still meets the rules (and fails the ppid rule's exact shape)
    const wantPpid = ppidFor(p);
    for (const a of p.html.matchAll(/<a\b[^>]*\shref="((?:https?:)?\/\/apps\.apple\.com\.?(?::(?:443|80))?\/[^"]*)"[^>]*>/gi)) {
      const href = decodeEntities(a[1]);
      const got = (href.match(/[?&]ppid=([0-9a-f-]{36})/) || [])[1];
      if (got && !KNOWN_PPIDS.has(got)) problems.push(`${p.rel}: App Store link with an unknown ppid ${got}`);
      if (wantPpid && !href.startsWith(`${APP_STORE_URL}?ppid=${wantPpid}`)) problems.push(`${p.rel}: App Store link ${href} lacks this page group's ppid=${wantPpid} as its first parameter`);
      if (strict && !/\sdata-event="[^"]*appstore[^"]*"/.test(a[0])) problems.push(`${p.rel}: App Store link ${href} has no data-event naming "appstore" (GA4 counts it as app_store_click)`);
    }
    // the rating line: every element marked data-rating says what tools/rating.json says, in the page's language (the
    // build writes it); on a page on the new system no rating line is written by hand, and the shared close carries one
    const ratingWant = ratingLine(p.locale);
    const ratingWantHtml = ratingHtml(p.locale);
    let unmarked = p.html.replace(/<!--[\s\S]*?-->/g, '');
    for (const r of p.html.matchAll(RATING_EL)) {
      unmarked = unmarked.replace(r[0], '');
      const got = decodeEntities(r[3].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
      if (!ratingWant) problems.push(`${p.rel}: a data-rating line, but ${ratingData() ? `the tool has no ${p.locale} wording for it yet (RATING_LINES)` : 'tools/rating.json is missing or unreadable'}`);
      else if (/</.test(r[3])) problems.push(`${p.rel}: the rating line "${got}" holds markup; the build writes it as plain text from tools/rating.json: run the build`);
      else if (got !== ratingWant) problems.push(`${p.rel}: the rating line says "${got}" where tools/rating.json says "${ratingWant}"; run the build`);
      else if (r[3] !== ratingWantHtml) problems.push(`${p.rel}: the rating line "${got}" is not spaced as the build writes it (&nbsp; inside each phrase and before each '·', so it breaks only after a '·'); run the build`);
    }
    if (strict) {
      if (/★\s*App Store/i.test(decodeEntities(unmarked))) problems.push(`${p.rel}: a rating line written by hand (★ App Store …): mark its element data-rating, so the build writes it from tools/rating.json with its date`);
      const close = p.html.match(/<footer\b[^>]*\bclass="[^"]*\bclosing\b[^"]*"[^>]*>[\s\S]*?<\/footer>/);
      if (close && !new RegExp(RATING_EL.source).test(close[0])) problems.push(`${p.rel}: the close (footer.closing) has no rating line (<p class="t-label" data-rating>, written from tools/rating.json)`);
    }
    // the hero film a style page's VideoObject reads, and the hero poster WebPage.primaryImageOfPage reads
    for (const v of p.html.matchAll(/<video\b[^>]*\sdata-vo(?=[\s=>])[^>]*>/g)) {
      if (!isStylePage(p.rel)) problems.push(`${p.rel}: <video data-vo> is read only on a style page (its VideoObject); this page writes its own`);
      const dur = attrOf(v[0], 'data-vo-duration');
      const up = attrOf(v[0], 'data-vo-upload');
      if (!/^PT\d+(\.\d+)?S$/.test(dur)) problems.push(`${p.rel}: <video data-vo> needs data-vo-duration as PT<seconds>S, not "${dur}"`);
      // data-vo-upload (optional): the clip's first publication under another file name, a date or a time with its UTC
      // offset (as Google asks for VideoObject.uploadDate)
      if (/\sdata-vo-upload=/.test(v[0]) && !ISO_WHEN.test(up)) problems.push(`${p.rel}: <video data-vo> needs data-vo-upload as YYYY-MM-DD or YYYY-MM-DDThh:mm:ss±hh:mm, not "${up}"`);
      const hero = isStylePage(p.rel) ? videoFor(p) : null;
      if (isStylePage(p.rel) && !hero) problems.push(`${p.rel}: the data-vo film's last <source> is not a file in the repo or a full URL`);
      // a clip the launch brings is first published on the launch day: no date by hand (LAUNCH_DATE dates it)
      if (up && hero && launchBrings(hero.content)) problems.push(`${p.rel}: <video data-vo-upload="${up}"> on a clip the launch brings (not on ${preLaunchRef()}): remove it; the build dates the clip from LAUNCH_DATE`);
      // the VideoObject's duration is the file's own; the attribute must say the same (rounded to the second)
      const fileSeconds = hero && hero.contentUrl.startsWith(SITE + '/') ? hero.seconds : null;
      if (fileSeconds && secondsOfIso(dur) !== null && Math.round(secondsOfIso(dur)) !== Math.round(fileSeconds)) problems.push(`${p.rel}: <video data-vo> says data-vo-duration="${dur}" but its file is ${fileSeconds.toFixed(3)} s long (${isoDuration(fileSeconds)})`);
    }
    const primaries = [...p.html.matchAll(/<img\b[^>]*\sdata-primary(?=[\s=>/])[^>]*>/g)];
    if (primaries.length > 1) problems.push(`${p.rel}: ${primaries.length} pictures marked data-primary (one: the hero poster)`);
    for (const im of primaries) {
      if (!(parseInt(attrOf(im[0], 'width'), 10) > 0 && parseInt(attrOf(im[0], 'height'), 10) > 0)) problems.push(`${p.rel}: the data-primary picture needs its width and height`);
    }
    if (strict) {
      // robots: every indexable page lets search show large pictures and video previews; 404.html is not indexed
      const robots = attr(p.html, /<meta name="robots" content="([^"]*)"/);
      if (p.rel === '404.html') {
        if (!/\bnoindex\b/.test(robots)) problems.push(`${p.rel}: <meta name="robots"> must say noindex`);
      } else if (!/max-image-preview:large/.test(robots) || !/max-snippet:-1/.test(robots)) problems.push(`${p.rel}: <meta name="robots" content="index, follow, max-image-preview:large, max-video-preview:-1, max-snippet:-1"> is missing (it says "${robots}")`);
      // no HowTo (Google shows none since 2023); a FAQPage only where its questions are on the page
      if (ldTypes(p.html).has('HowTo')) problems.push(`${p.rel}: a HowTo block (the rebuild drops HowTo everywhere)`);
      const qs = faqQuestions(p.html);
      if (qs.length) {
        const main = p.html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
        const text = main ? plainText(main[1]) : '';
        for (const q of qs) if (!text.includes(plainText(q))) problems.push(`${p.rel}: the FAQPage question "${q.slice(0, 60)}" is not visible in <main>`);
      }
      // the share card names its size and says what it shows
      if (/<meta property="og:image" /.test(p.html)) {
        for (const k of ['og:image:width', 'og:image:height', 'og:image:alt']) {
          if (!attr(p.html, new RegExp(`<meta property="${k}" content="([^"]*)"`))) problems.push(`${p.rel}: <meta property="${k}"> is missing`);
        }
      }
      // the shell: nothing between the header and <main>; the languages in the footer row, never a switcher
      const h = p.html.indexOf('</header>');
      const mn = p.html.search(/<main\b/);
      if (h < 0 || mn < 0) problems.push(`${p.rel}: no </header> or no <main>`);
      else if (mn < h || p.html.slice(h + '</header>'.length, mn).replace(/<!--[\s\S]*?-->/g, '').trim()) problems.push(`${p.rel}: something sits between </header> and <main>`);
      if (/<nav class="lang-switch"/.test(p.html)) problems.push(`${p.rel}: a lang-switch nav (the languages go in the footer row only)`);
      if (!/^[ \t]*<!-- footer-langs:start(?: home)? -->/m.test(p.html)) problems.push(`${p.rel}: no footer language row (<!-- footer-langs:start --> or <!-- footer-langs:start home -->)`);
      // the media rules: none of the banned files anywhere in the page
      for (const hit of bannedMedia(p.html)) problems.push(`${p.rel}: banned media ${hit}`);
      // a film whose poster is a later frame than its first starts on that frame: data-start (seconds) inside the poster
      // frame, its middle written ((frame + 0.5) / fps), so rounding never lands on a neighbour. A <video> with no poster
      // (the older pages' loops) shows no frame before it plays and is left alone.
      const frames = posterFrames();
      for (const v of p.html.matchAll(/<video\b[^>]*>[\s\S]*?<\/video>/g)) {
        const tag = v[0].match(/^<video\b[^>]*>/)[0];
        if (!/\s(?:poster|data-start)=/.test(tag)) continue;
        const raw = attrOf(tag, 'data-start');
        const start = raw === '' ? 0 : Number(raw);
        if (raw !== '' && !(Number.isFinite(start) && start >= 0)) {
          problems.push(`${p.rel}: <video data-start="${raw}"> is not a number of seconds`);
          continue;
        }
        const srcs = [attrOf(tag, 'src'), ...[...v[0].matchAll(/<source\b[^>]*\ssrc="([^"]*)"/g)].map((s) => decodeEntities(s[1]))].filter(Boolean);
        // one finding a film: its first source the record knows that the start misses (the phone and desktop files
        // share their frames)
        for (const src of srcs) {
          const target = resolveInternal(p.rel, src);
          const f = target && frames.get(target);
          if (!f) continue;
          const lo = f.frame / f.fps;
          const hi = (f.frame + 1) / f.fps;
          if (start >= lo && start < hi) continue;
          const mid = ((f.frame + 0.5) / f.fps).toFixed(3);
          problems.push(
            raw === ''
              ? `${p.rel}: the <video> playing ${src} needs data-start="${mid}": its poster is frame ${f.frame}, so the film must start there (site.js), not on its first frame`
              : `${p.rel}: <video data-start="${raw}"> playing ${src} is not on its poster's frame ${f.frame} (${lo.toFixed(3)} to ${hi.toFixed(3)} s): write data-start="${mid}"`
          );
          break;
        }
      }
    }
    // schema drift (warn only: the build step fixes it)
    for (const b of blocks) {
      if (!b.json || !Array.isArray(b.json['@graph'])) continue;
      for (const n of b.json['@graph']) {
        if (n['@id'] === `${SITE}/#org` && !deepEqual(n, ORG)) drift.push(p.rel);
        if (n['@id'] === `${SITE}/#app` && !deepEqual(n, appNode(p.rel))) drift.push(p.rel);
      }
    }
  }

  // Generated files: every site URL in them is a file the site serves (and the generated files are committed).
  for (const f of ['sitemap.xml', 'llms.txt', 'llms-full.txt', 'feed.xml', 'robots.txt']) {
    if (!exists(f)) {
      problems.push(`${f} is missing`);
      continue;
    }
    const own = served('/' + f);
    if (own) problems.push(`${f} ${own}`);
    const text = read(f);
    const re = /(?:https?:)?\/\/(?:www\.)?danceifyapp\.com\.?(?::(?:443|80))?\/[^"'\s<)]*/gi;
    let m;
    const seen = new Set();
    while ((m = re.exec(text))) {
      const raw = m[0].replace(/[.,;:]+$/, '');
      if (seen.has(raw)) continue;
      seen.add(raw);
      const target = resolveInternal('index.html', raw);
      const no = target && served(target);
      if (no) problems.push(`${f}: ${raw} ${no}`);
      const moved = target && redirectOf(target.slice(1));
      if (moved) problems.push(`${f}: ${raw} is a page merged into ${withHash('/' + moved.rel.replace(/(^|\/)index\.html$/, '$1'), moved.hash)}: name that address`);
    }
  }
  // The one stylesheet's own files (the fonts): each url() is a file the site serves, letter case included.
  if (exists('assets/site.css')) {
    for (const u of read('assets/site.css').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      // (a full URL is checked when it is the site's own, in any spelling: resolveInternal leaves other hosts alone)
      if (/^(data:|#)/i.test(u[1])) continue;
      const target = resolveInternal('assets/site.css', u[1]);
      const no = target && served(target);
      if (no) problems.push(`assets/site.css: url(${u[1]}) ${no}`);
    }
  }
  // The web manifest's icons (the home-screen pictures), the same rule.
  if (exists('site.webmanifest')) {
    let icons = [];
    try {
      icons = [].concat(JSON.parse(read('site.webmanifest')).icons || []);
    } catch (e) {
      problems.push(`site.webmanifest does not parse (${e.message})`);
    }
    for (const i of icons) {
      const target = i && typeof i.src === 'string' ? resolveInternal('site.webmanifest', i.src) : null;
      const no = target && served(target);
      if (no) problems.push(`site.webmanifest: icon ${i.src} ${no}`);
    }
  }
  // Merged pages: at each old address the forwarding page as the build writes it, to a page Google is shown. An old
  // address in a language hidden from Google forwards to that language's own page, which is hidden as the address was.
  for (const rel of redirectRels()) {
    const target = pages.find((p) => p.rel === redirectOf(rel).rel);
    if (!target) problems.push(`${rel} forwards to ${redirectOf(rel).rel}, which is not a page`);
    else if (hiddenFromGoogle(target.rel) && !hiddenFromGoogle(rel)) problems.push(`${rel} forwards to ${target.rel}, a page hidden from Google`);
    else if (!exists(rel) || read(rel) !== redirectHtml(rel, target)) problems.push(`${rel}: not the forwarding page the build writes (to ${withHash(target.url, redirectOf(rel).hash)}); run the build`);
    // the chapter it names is on the target page (without it the visitor would land at the page's top, unannounced)
    const chapter = redirectOf(rel).hash;
    if (target && chapter && !new RegExp(`\\sid="${chapter}"`).test(target.html)) problems.push(`${rel} forwards to ${target.rel}#${chapter}, and that page has no id="${chapter}"`);
  }
  // Sitemap covers every page.
  if (exists('sitemap.xml')) {
    const sm = read('sitemap.xml');
    for (const p of pages) {
      if (p.rel === '404.html') continue;
      const listed = sm.includes(`<loc>${p.url}</loc>`);
      if (hiddenFromGoogle(p.rel)) {
        if (listed) problems.push(`sitemap.xml: ${p.url} is hidden from Google and is not listed; run the build`);
      } else if (!listed) problems.push(`sitemap.xml: ${p.url} is missing`);
      else {
        // its <lastmod> is the page's date (tools/page-dates.json)
        const lm = (sm.slice(sm.indexOf(`<loc>${p.url}</loc>`)).match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1];
        if (lm !== p.date) problems.push(`sitemap.xml: ${p.url} has lastmod ${lm}, its date is ${p.date}; run the build`);
      }
    }
    // a stamp still pending from an earlier day: the push it waited for should be live by now
    for (const [rel, e] of Object.entries(dateRegistry().pages)) {
      if (e.pending && (e.modifiedAt ? siteDay(e.modifiedAt) : e.modified) < localToday()) staleDates.push(`${rel} (dated ${e.modified}, still pending: once the push is live, node tools/page-dates.mjs --settle --write)`);
    }
    // the registry holds pages only: an entry for a file that is no page any more is left from a removed page
    const pageRels = new Set(pages.map((p) => p.rel));
    for (const rel of Object.keys(dateRegistry().pages)) if (!pageRels.has(rel)) problems.push(`${DATES_FILE}: ${rel} is not a page (a removed or merged page's entry); take it out`);
    if (/<priority>/.test(sm)) problems.push('sitemap.xml: a <priority> line (the build no longer writes them)');
  }
  for (const [f, what] of [['logo.png', 'the Organization schema points to it'], ...ICON_FILES.map((f) => [f, 'the icon block or the manifest points to it'])]) {
    const no = served('/' + f);
    if (no) problems.push(`${f} ${no} (${what})`);
  }
  // The launch setting: both or neither; a date or a time with its offset; the base a commit HEAD descends from.
  if (!!LAUNCH_DATE !== !!LAUNCH_BASE) problems.push(`LAUNCH_DATE and LAUNCH_BASE (tools/build-site-meta.js) are set together on launch day, or neither (LAUNCH_DATE ${LAUNCH_DATE}, LAUNCH_BASE ${LAUNCH_BASE})`);
  if (LAUNCH_DATE && !ISO_WHEN.test(LAUNCH_DATE)) problems.push(`LAUNCH_DATE "${LAUNCH_DATE}" is not YYYY-MM-DD or YYYY-MM-DDThh:mm:ss±hh:mm`);
  if (LAUNCH_BASE && gitRun(['merge-base', '--is-ancestor', `${LAUNCH_BASE}^{commit}`, 'HEAD']).status !== 0) problems.push(`LAUNCH_BASE ${LAUNCH_BASE} is not a commit HEAD descends from (it is the main the launch replaces)`);
  // Clips with no uploadDate (the launch brings them; LAUNCH_DATE unset): a note, a problem in the run before launch.
  if (undatedClips.length && opts.strict) problems.push(`${undatedClips.length} VideoObject(s) of clips the launch brings have no uploadDate: set LAUNCH_DATE and LAUNCH_BASE (plan 9.4), build again: ${undatedClips.join(', ')}`);

  let base = null;
  if (opts.base) {
    base = compareBase(pages.filter((p) => !exclude.has(topDir(p.rel))), opts.base);
    problems.push(...base.problems);
  }

  const groupsWithTranslations = [...groups.values()].filter((g) => Object.keys(g).length >= 2).length;
  console.log(`check: ${pages.length} pages (${skipped} skipped by --exclude), ${ldCount} JSON-LD blocks, ${linkCount} internal links, ${groups.size} page groups (${groupsWithTranslations} with translations)`);
  console.log(`  ${systemPages} page(s) on the new system${opts.strict ? '; --strict: the new rules on every page' : `; the new rules (robots, HowTo, FAQ, data-event, og:image size and alt, the shell, the footer language row, the media rules, data-start) on those only, --strict for all`}`);
  const tracked = trackedFiles();
  if (tracked) console.log(`  every file a page names is checked against git's ${tracked.size} tracked files (a git-ignored or uncommitted file is never published)`);
  if (base) {
    console.log(`  JSON-LD @types against ${opts.base}: ${base.problems.length} problem(s), ${base.notes.length} note(s)`);
    for (const n of base.notes) console.log(`  note: ${n}`);
  }
  if (undatedClips.length && !opts.strict) console.log(`  note: ${undatedClips.length} VideoObject(s) of clips the launch brings have no uploadDate until the launch step sets LAUNCH_DATE and LAUNCH_BASE (plan 9.4; --strict fails them)`);
  const drifted = [...new Set(drift)];
  if (drifted.length) console.log(`  warning: Organization/MobileApplication schema differs from the tool's definition on ${drifted.length} page(s); run the build to rewrite it: ${drifted.join(', ')}`);
  if (staleDates.length) console.log(`  warning: ${staleDates.length} date note(s) (a page not yet managed in ${DATES_FILE} whose "Updated"/"Facts current as of" day is not its date: tools/page-dates.mjs --manage settles it; or a stamp still pending): ${staleDates.join(', ')}`);
  for (const e of problems) console.log(`  PROBLEM: ${e}`);
  console.log(problems.length ? `check: ${problems.length} problem(s)` : 'check: OK');
  return problems.length === 0;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')).map((a) => a.split('=')[0]));
  const excludeArg = argv.find((a) => a.startsWith('--exclude='));
  const exclude = new Set(excludeArg ? excludeArg.slice('--exclude='.length).split(',').filter(Boolean) : []);
  const stepFlags = ['--schema', '--dates', '--hreflang', '--icons', '--rating', '--googlebot', '--redirects', '--sitemap', '--llms', '--feed'];
  const only = stepFlags.filter((f) => flags.has(f));
  const run = (f) => only.length === 0 || only.includes(f);

  // Dating, before the pages are read (tools/page-dates.json): a page whose words changed is dated today, a new page
  // is published today. --check dates nothing (it names a page whose words changed since its entry).
  const changed = [];
  if (!flags.has('--check')) {
    const all = stampDates(listHtml().filter((rel) => rel !== '404.html' && !exclude.has(topDir(rel))));
    const stamped = all.filter((s) => !s.restored);
    for (const s of all.filter((x) => x.restored)) console.log(`  ${s.rel}: its words are back to the dated ones; its date is ${pageDate(s.rel)} again`);
    if (stamped.length > DATE_BUDGET && !flags.has('--confirm-content-change')) {
      console.error(
        `build: the words of ${stamped.length} pages changed, so each would be dated today (${stamped.map((s) => s.rel).join(', ')}). ` +
          `More than ${DATE_BUDGET} at once is either a shared template or chrome edit that should not date pages (contentFingerprint leaves chrome out; ` +
          'check what changed; after a change to contentFingerprint itself, node tools/page-dates.mjs --refingerprint --write records the new fingerprints without dating anything) or a real change to all of them: then run again with --confirm-content-change. Nothing written.'
      );
      process.exit(1);
    }
    for (const s of stamped) console.log(`  dated ${s.rel}: ${s.was ? `words changed (was ${s.was})` : 'new page'}, now ${pageDate(s.rel)}`);
    if (writeIfChanged(DATES_FILE, serializeRegistry(dateRegistry()))) changed.push(DATES_FILE);
  }

  let pages = listHtml().map(loadPage);
  let groups = buildGroups(pages);

  if (flags.has('--check')) {
    const baseArg = argv.find((a) => a.startsWith('--base='));
    process.exit(check(pages, groups, exclude, { strict: flags.has('--strict'), base: baseArg ? baseArg.slice('--base='.length) : null }) ? 0 : 1);
  }

  if (run('--schema') || run('--dates') || run('--hreflang') || run('--icons') || run('--rating') || run('--googlebot')) {
    // A pass rewrites markup only, which moves no page's date (the date rule); the passes repeat until nothing changes
    // all the same, so a step that reads what another wrote settles.
    for (let pass = 1; pass <= 3; pass++) {
      const ctx = {
        styleNames: styleNames(),
        titles: new Map(pages.map((p) => [p.url, p.title])),
      };
      let wrote = false;
      for (const p of pages) {
        const editable = !exclude.has(topDir(p.rel));
        let html = p.html;
        if (p.rel === '404.html') {
          // 404.html has no canonical, schema or hreflang group: it takes the icon block and, in its footer, the
          // home page's language row (<!-- footer-langs:start home -->)
          if (!editable) continue;
          if (run('--hreflang')) html = applyFooterLangs(html, p, {}, groups.get('index.html') || {});
          if (run('--icons')) html = applyIcons(html);
          if (run('--rating')) html = applyRating(html, p.locale);
        } else {
          const rssOnly = p.rel === 'blog/index.html'; // the RSS link is wanted even when blog/ is excluded
          if (!editable && !rssOnly) continue;
          if (editable && run('--schema')) html = applySchema({ ...p, html }, ctx);
          if (editable && run('--dates')) html = applyDates(html, p);
          if (editable && run('--hreflang')) html = applyHreflang({ ...p, html }, groups.has(p.key) ? withMerged(groups, p.key) : { [p.locale]: p }, groups.get('index.html'));
          if (editable && run('--icons')) html = applyIcons(html);
          if (editable && run('--rating')) html = applyRating(html, p.locale);
          if (editable && run('--googlebot')) html = applyGooglebot(html, p.rel);
          if (!editable && rssOnly && run('--schema') && !/type="application\/rss\+xml"/.test(html)) {
            html = html.replace(/^([ \t]*<link rel="canonical" href="[^"]*">[ \t]*\r?\n)/m, (m) => m + `<link rel="alternate" type="application/rss+xml" title="Danceify guides" href="${SITE}/feed.xml">\n`);
          }
        }
        if (writeIfChanged(p.rel, html)) {
          wrote = true;
          if (!changed.includes(p.rel)) changed.push(p.rel);
        }
      }
      // Re-read so the next pass and the generated files see the edited pages.
      pages = listHtml().map(loadPage);
      groups = buildGroups(pages);
      if (!wrote) break;
    }
  }
  if (run('--redirects')) {
    // The forwarding page at each merged page's old address, written from its target as it now stands.
    const byRel = new Map(pages.map((p) => [p.rel, p]));
    for (const rel of redirectRels()) {
      const target = byRel.get(redirectOf(rel).rel);
      if (!target) throw new Error(`redirects: ${rel} forwards to ${redirectOf(rel).rel}, which is not a page`);
      fs.mkdirSync(path.dirname(path.join(ROOT, rel)), { recursive: true });
      if (writeIfChanged(rel, redirectHtml(rel, target))) changed.push(rel);
    }
  }
  if (run('--sitemap') && writeIfChanged('sitemap.xml', buildSitemap(pages, groups))) changed.push('sitemap.xml');
  if (run('--llms')) {
    const llms = buildLlms(pages);
    if (writeIfChanged('llms.txt', llms)) changed.push('llms.txt');
    if (writeIfChanged('llms-full.txt', buildLlmsFull(pages, llms))) changed.push('llms-full.txt');
  }
  if (run('--feed') && writeIfChanged('feed.xml', buildFeed(pages))) changed.push('feed.xml');

  console.log(`build: ${pages.length} pages read, ${changed.length} file(s) written${exclude.size ? ` (excluded: ${[...exclude].join(', ')})` : ''}`);
  for (const f of changed) console.log(`  wrote ${f}`);
}

// Run as a command; required as a module (the rebuild's port scripts), it only lends its generators.
if (require.main === module) main(process.argv.slice(2));
module.exports = { listHtml, loadPage, buildGroups, applyFooterLangs, footerLangs, applyIcons, iconBlock, isSystemPage, htmlToText, contentFingerprint, fingerprintHash, stripFaqMarkup, isFaqPage, applyGooglebot, hiddenFromGoogle, appNode, GOOGLE_HIDDEN_PAGES, GOOGLE_HIDDEN_LOCALES, UNMERGED_LOCALES, GOOGLEBOT_TAG, REDIRECTS, redirectOf, redirectRels, DATES_FILE, DATE_BUDGET, dateRegistry, serializeRegistry, siteDay, longDate, applyDates, DATE_LINE_RES };
