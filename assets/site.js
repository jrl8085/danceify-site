/*
  site.js: Danceify's one script, loaded after the design kit's modules (system.js runs the nav sheet, the open
  FAQ, the tabs, the phone action bar, lazy pictures and the moments; motion.js the hero's entrance and the hover
  layer; layout.js the hero). None of them plays a <video>; this does, and nothing else (plan 3.7).

  A film is <div class="film" data-film> holding:
    <img> the poster: the picture people see first, with the alt text (the LCP picture in the hero)
    <video muted loop playsinline preload="none" poster aria-hidden="true" width height [data-start]> with a phone
      source (<source media="(max-width: 699px)">) and a desktop source, no autoplay attribute
    <button class="film__toggle" type="button" aria-label="Play the video" data-label-pause data-label-play>
  - The hero's film (inside .hero) starts once the page has loaded. Every other film's turn comes one screen ahead and
    it plays from then on: the observer only mounts, nothing starts or stops because the page scrolled. On a phone only
    the hero's film plays by itself; the others show their poster and play on a tap of their button. A film loads
    nothing until it is to play (preload="none" until then).
  - data-start="<seconds>": the frame its poster shows, when that is not the clip's first (the honest pairs: the
    dancing frame, while the clip opens on the photo's pose; tools/media/manifest.json's posterFrame, written as the
    frame's middle, (frame + 0.5) / fps, so rounding never lands on its neighbour). Before its first play() the film
    loads its metadata and moves there once ('loadedmetadata', then currentTime, then 'seeked'), so the first frame
    on screen is the poster's and the picture does not jump; it plays on from there and loops from the clip's start,
    as the app made it. A browser that loads no metadata before play() gets play() after 3 s, and the move to the
    poster's frame still comes with the metadata.
  - Under prefers-reduced-motion nothing plays by itself and nothing loads: the poster stands. The button stays, for
    anyone who wants the film; a film the visitor did not start that is playing when Reduce Motion comes on stops on
    its poster's frame.
  - A hidden tab pauses every film; on return, what the visitor had not paused plays again.
  - A refused play() (iOS Low Power Mode) leaves the poster and turns the button to Play.
  - [data-film-status] (the hero band's "Now playing" line: data-label-playing, data-label-paused) and .live-dot
    follow the film in the same .frame, else the hero's.

  And one thing more, for the styles index's tabs (the addendum's critic fix: "T5 renders only the visible tab's
  images"): system.js shows and hides each [role=tabpanel] and, once the page has loaded, turns every lazy picture eager,
  so a hidden panel's posters would load with the rest. A panel that waits holds them in a <template data-mount>; the
  first time system.js shows it, this puts the template's content in its place. Nothing else changes: the tabs, their
  keys and the panel's fade are system.js's, and a panel shown at load is plain markup.
*/
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const phone = window.matchMedia('(max-width: 639px)');

function setup() {
  const films = [...document.querySelectorAll('.film[data-film]')].map((el) => {
    const video = el.querySelector('video');
    const start = video ? parseFloat(video.dataset.start) : NaN;
    return {
      el,
      video,
      btn: el.querySelector('.film__toggle'),
      hero: !!el.closest('.hero'),
      near: false, // its turn has come: the hero's after load, another's one screen ahead
      mounted: false, // loading
      start: start > 0 ? start : 0, // the poster's frame, in seconds
      sought: !(start > 0), // the move to that frame has been made (or there is none to make)
      ready: !(start > 0), // play() may come: the film stands on the poster's frame (or the wait is over)
      wait: 0,
      choice: null, // 'play' or 'pause': what the visitor asked for with the button
      playing: false,
    };
  }).filter((f) => f.video);
  if (!films.length) return;

  const statusOf = (f) => {
    const box = f.el.closest('.frame') || f.el.parentElement;
    return box ? [...box.querySelectorAll('[data-film-status]')] : [];
  };
  const heroFilm = films.find((f) => f.hero);
  const orphanStatus = [...document.querySelectorAll('[data-film-status]')].filter((s) => !films.some((f) => statusOf(f).includes(s)));

  const show = (f) => {
    f.el.classList.toggle('is-playing', f.playing);
    f.el.classList.toggle('is-paused', !f.playing);
    if (f.btn) f.btn.setAttribute('aria-label', f.playing ? f.btn.dataset.labelPause || 'Pause the video' : f.btn.dataset.labelPlay || 'Play the video');
    for (const s of [...statusOf(f), ...(f === heroFilm ? orphanStatus : [])]) {
      const text = s.querySelector('[data-film-status-text]') || s;
      const want = f.playing ? s.dataset.labelPlaying : s.dataset.labelPaused;
      if (want && text.textContent !== want) text.textContent = want;
      s.querySelectorAll('.live-dot').forEach((d) => d.classList.toggle('is-live', f.playing));
    }
  };

  // load the film; one whose poster is a later frame than its first moves there once, before its first play()
  const mount = (f) => {
    if (f.mounted) return;
    f.mounted = true;
    const v = f.video;
    v.muted = true;
    v.playsInline = true;
    if (!f.sought) {
      const there = () => {
        if (f.ready) return;
        f.ready = true;
        clearTimeout(f.wait);
        sync(f);
      };
      const seek = () => {
        if (f.sought) return;
        f.sought = true;
        if (!(v.duration > f.start)) return there(); // no duration, or a clip shorter than the start: as it is
        if (!f.ready) v.addEventListener('seeked', there, { once: true });
        try {
          v.currentTime = f.start;
        } catch {
          there();
        }
      };
      if (v.readyState >= 1) seek();
      else v.addEventListener('loadedmetadata', seek, { once: true });
    }
    v.preload = 'auto';
  };

  // does this film play now: the visitor's own choice first, then the page's rules
  const wanted = (f) => {
    if (document.hidden) return false;
    if (f.choice) return f.choice === 'play';
    if (!f.near || reduced.matches) return false;
    return f.hero || !phone.matches;
  };

  const sync = (f) => {
    if (wanted(f)) {
      mount(f);
      f.playing = true;
      show(f);
      if (!f.ready) {
        // on its way to the poster's frame: 'seeked' calls sync again (a browser that loads nothing before play()
        // gets it after 3 s)
        if (!f.wait) f.wait = setTimeout(() => { if (!f.ready) { f.ready = true; sync(f); } }, 3000);
        return;
      }
      if (!f.video.paused) return;
      const p = f.video.play();
      if (p && p.catch) {
        p.catch(() => {
          // refused (Low Power Mode, a data saver): the poster stays and the button offers Play
          f.playing = false;
          if (!f.choice) f.choice = 'pause';
          show(f);
        });
      }
    } else {
      const v = f.video;
      if (!v.paused) v.pause();
      // under Reduce Motion a film the visitor did not start rests on its poster's frame
      if (reduced.matches && !f.choice && f.mounted && v.readyState >= 1 && Math.abs(v.currentTime - f.start) > 0.02) {
        try {
          v.currentTime = f.start;
        } catch {
          /* it stays where it stopped */
        }
      }
      f.playing = false;
      show(f);
    }
  };

  for (const f of films) {
    show(f);
    f.video.addEventListener('pause', () => { if (f.playing && !document.hidden) { f.playing = false; show(f); } });
    f.video.addEventListener('playing', () => { if (!f.playing) { f.playing = true; show(f); } });
    f.btn?.addEventListener('click', () => {
      f.choice = f.playing ? 'pause' : 'play';
      sync(f);
    });
  }

  // the hero's film once the page has loaded; the rest one screen ahead
  const start = () => { if (heroFilm) { heroFilm.near = true; sync(heroFilm); } };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  const rest = films.filter((f) => !f.hero);
  if (rest.length) {
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const f = rest.find((x) => x.el === e.target);
          io.unobserve(e.target);
          if (f) { f.near = true; sync(f); }
        }
      }, { rootMargin: '100% 0px' });
      rest.forEach((f) => io.observe(f.el));
    } else rest.forEach((f) => { f.near = true; sync(f); });
  }

  document.addEventListener('visibilitychange', () => films.forEach(sync));
  const again = () => films.forEach(sync);
  reduced.addEventListener?.('change', again);
  phone.addEventListener?.('change', again);
}

// a tab's panel mounts its pictures the first time it is shown (it is shown by system.js taking its hidden attribute off)
function panels() {
  document.querySelectorAll('[role="tabpanel"] > template[data-mount]').forEach((tpl) => {
    const panel = tpl.parentElement;
    const mount = () => {
      if (panel.hidden || !tpl.parentNode) return false;
      tpl.replaceWith(tpl.content.cloneNode(true));
      return true;
    };
    if (mount()) return;
    const watch = new MutationObserver(() => { if (mount()) watch.disconnect(); });
    watch.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  });
}

try {
  setup();
} catch (e) {
  console.warn('site.js: films', e);
}
try {
  panels();
} catch (e) {
  console.warn('site.js: panels', e);
}
