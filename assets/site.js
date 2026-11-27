/*
  site.js: Danceify's one script, loaded after the design kit's modules (system.js runs the nav sheet, the open
  FAQ, the tabs, the phone action bar, lazy pictures and the moments; motion.js the hero's entrance and the hover
  layer; layout.js the hero). None of them plays a <video>; this does, and nothing else (plan 3.7).

  A film is <div class="film" data-film> holding:
    <img> the poster: the picture people see first, with the alt text (the LCP picture in the hero)
    <video muted loop playsinline preload="none" poster aria-hidden="true" width height> with a phone source
      (<source media="(max-width: 699px)">) and a desktop source, no autoplay attribute
    <button class="film__toggle" type="button" aria-label="Play the video" data-label-pause data-label-play>
  - The hero's film (inside .hero) starts once the page has loaded. Every other film is mounted one screen ahead and
    plays from then on: the observer only mounts, nothing starts or stops because the page scrolled. On a phone only
    the hero's film plays by itself; the others show their poster and play on a tap of their button.
  - Under prefers-reduced-motion nothing plays by itself; the button stays, for anyone who wants it.
  - A hidden tab pauses every film; on return, what the visitor had not paused plays again.
  - A refused play() (iOS Low Power Mode) leaves the poster and turns the button to Play.
  - [data-film-status] (the hero band's "Now playing" line: data-label-playing, data-label-paused) and .live-dot
    follow the film in the same .frame, else the hero's.
*/
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const phone = window.matchMedia('(max-width: 639px)');

function setup() {
  const films = [...document.querySelectorAll('.film[data-film]')].map((el) => ({
    el,
    video: el.querySelector('video'),
    btn: el.querySelector('.film__toggle'),
    hero: !!el.closest('.hero'),
    mounted: false,
    choice: null, // 'play' or 'pause': what the visitor asked for with the button
    playing: false,
  })).filter((f) => f.video);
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

  const mount = (f) => {
    if (f.mounted) return;
    f.mounted = true;
    f.video.muted = true;
    f.video.playsInline = true;
    f.video.preload = 'auto';
  };

  // does this film play now: the visitor's own choice first, then the page's rules
  const wanted = (f) => {
    if (document.hidden || !f.mounted) return false;
    if (f.choice) return f.choice === 'play';
    if (reduced.matches) return false;
    return f.hero || !phone.matches;
  };

  const sync = (f) => {
    if (wanted(f)) {
      if (!f.video.paused) { f.playing = true; show(f); return; }
      const p = f.video.play();
      f.playing = true;
      show(f);
      if (p && p.catch) {
        p.catch(() => {
          // refused (Low Power Mode, a data saver): the poster stays and the button offers Play
          f.playing = false;
          if (!f.choice) f.choice = 'pause';
          show(f);
        });
      }
    } else {
      if (!f.video.paused) f.video.pause();
      f.playing = false;
      show(f);
    }
  };

  for (const f of films) {
    show(f);
    f.video.addEventListener('pause', () => { if (f.playing && !document.hidden) { f.playing = false; show(f); } });
    f.video.addEventListener('playing', () => { if (!f.playing) { f.playing = true; show(f); } });
    f.btn?.addEventListener('click', () => {
      mount(f);
      f.choice = f.playing ? 'pause' : 'play';
      sync(f);
    });
  }

  // the hero's film once the page has loaded; the rest one screen ahead
  const start = () => { if (heroFilm) { mount(heroFilm); sync(heroFilm); } };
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
          if (f) { mount(f); sync(f); }
        }
      }, { rootMargin: '100% 0px' });
      rest.forEach((f) => io.observe(f.el));
    } else rest.forEach((f) => { mount(f); sync(f); });
  }

  document.addEventListener('visibilitychange', () => films.forEach(sync));
  const again = () => films.forEach(sync);
  reduced.addEventListener?.('change', again);
  phone.addEventListener?.('change', again);
}

try {
  setup();
} catch (e) {
  console.warn('site.js: films', e);
}
