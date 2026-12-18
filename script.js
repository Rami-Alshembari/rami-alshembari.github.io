const year = document.querySelector('[data-year]');

if (year) {
  year.textContent = new Date().getFullYear();
}

const sectionLinks = [...document.querySelectorAll('.nav-links a[href^="#"]')];
const sectionTargets = sectionLinks
  .map((link) => document.querySelector(link.getAttribute('href')))
  .filter(Boolean);

if (sectionTargets.length) {
  const setCurrentLink = (sectionId) => {
    sectionLinks.forEach((link) => {
      if (link.getAttribute('href') === `#${sectionId}`) {
        link.setAttribute('aria-current', 'true');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  };

  // Must stay in step with html { scroll-padding-top } so a section is marked
  // current the moment it lands, not 11px later.
  const ANCHOR_GAP = 20;

  const updateCurrentSection = () => {
    const navHeight = document.querySelector('.site-nav')?.offsetHeight ?? 0;
    const marker = window.scrollY + navHeight + ANCHOR_GAP + 4;
    const positionedTargets = sectionTargets
      .map((section) => ({
        section,
        top: section.getBoundingClientRect().top + window.scrollY,
      }))
      .sort((a, b) => a.top - b.top);
    // Nothing is current while the reader is still on the cover.
    let current = null;

    positionedTargets.forEach(({ section, top }) => {
      if (top <= marker) {
        current = section;
      }
    });

    const atPageEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (atPageEnd) {
      current = positionedTargets[positionedTargets.length - 1].section;
    }

    setCurrentLink(current ? current.id : null);
  };

  let updateQueued = false;
  const queueSectionUpdate = () => {
    if (updateQueued) return;
    updateQueued = true;
    window.requestAnimationFrame(() => {
      updateCurrentSection();
      updateQueued = false;
    });
  };

  updateCurrentSection();
  window.addEventListener('scroll', queueSectionUpdate, { passive: true });
  window.addEventListener('resize', queueSectionUpdate);
}

/* ---------------------------------------------------------------------------
   Motion
   The CSS holds every element's start and end state; this only decides when
   an element has arrived. Under prefers-reduced-motion nothing is observed at
   all — the stylesheet already resolves each element to its finished state.
   --------------------------------------------------------------------------- */
(() => {
  const root = document.documentElement;
  if (!root.classList.contains('js')) return;

  const stillPreferred = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Sticky nav gains elevation only once content is passing beneath it.
  const nav = document.querySelector('.site-nav');
  if (nav) {
    const sentinel = document.createElement('div');
    sentinel.setAttribute('aria-hidden', 'true');
    sentinel.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:1px;pointer-events:none';
    document.body.prepend(sentinel);
    new IntersectionObserver(
      ([entry]) => nav.classList.toggle('is-stuck', !entry.isIntersecting),
      { rootMargin: '0px' },
    ).observe(sentinel);
  }
})();

/* ---------------------------------------------------------------------------
   Top bar menu (small screens)
   --------------------------------------------------------------------------- */
(() => {
  const bar = document.querySelector('.site-nav');
  const toggle = bar?.querySelector('.menu-toggle');
  if (!toggle) return;

  const setOpen = (open) => {
    bar.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };

  toggle.addEventListener('click', () => setOpen(!bar.classList.contains('is-open')));
  bar.querySelectorAll('.nav-links a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && bar.classList.contains('is-open')) {
      setOpen(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (!bar.contains(e.target)) setOpen(false);
  });
})();

/* ---------------------------------------------------------------------------
   Home-page carousel
   The stylesheet owns every transition; this only moves .is-active between
   slides and keeps the "next" tag in step.
   --------------------------------------------------------------------------- */
(() => {
  const hero = document.querySelector('[data-hero]');
  if (!hero) return;

  const slides = [...hero.querySelectorAll('.slide')];
  if (slides.length < 2) return;

  const tagLabel = hero.querySelector('[data-hero-tag-label]');
  const tagNum = hero.querySelector('[data-hero-tag-num]');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const INTERVAL = 7000;
  const two = (n) => String(n + 1).padStart(2, '0');

  let index = Math.max(0, slides.findIndex((s) => s.classList.contains('is-active')));
  let timer = null;
  let leaveTimer = null;
  let held = false;

  const pauseBtn = hero.querySelector('[data-hero-pause]');
  const pauseText = pauseBtn?.querySelector('.hero-pause-text');
  const indexBtns = [...hero.querySelectorAll('[data-hero-go]')];
  const status = hero.querySelector('[data-hero-status]');
  let stopped = false; // true once the reader takes control

  const stopAutoplay = () => {
    stopped = true;
    hero.classList.add('is-stopped');
    window.clearTimeout(timer);
    pauseBtn?.setAttribute('aria-pressed', 'true');
    if (pauseText) pauseText.textContent = 'Play';
  };

  const announce = () => {
    if (status) status.textContent = `Slide ${index + 1} of ${slides.length}: ${slides[index].dataset.label || ''}`;
  };

  const syncTag = () => {
    indexBtns.forEach((b, i) => (i === index ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    const next = (index + 1) % slides.length;
    if (tagLabel) tagLabel.textContent = slides[next].dataset.label || '';
    if (tagNum) tagNum.textContent = two(next);
  };

  // The tag's fill line is the timer: when its animation ends, the next slide
  // comes in, and pausing the animation pauses the carousel.
  const fill = hero.querySelector('.hero-tag-fill');
  const restart = () => {
    window.clearTimeout(timer);
    if (still.matches || stopped) return;
    if (fill && window.getComputedStyle(fill).display !== 'none') {
      fill.classList.remove('is-running');
      void fill.offsetWidth;
      fill.classList.add('is-running');
    } else {
      timer = window.setTimeout(() => go(index + 1), INTERVAL);
    }
  };
  const schedule = () => {
    hero.classList.toggle('is-held', held || document.hidden);
    if (fill) return;
    window.clearTimeout(timer);
    if (held || still.matches || document.hidden) return;
    timer = window.setTimeout(() => go(index + 1), INTERVAL);
  };
  fill?.addEventListener('animationend', () => go(index + 1));

  function go(target) {
    const next = (target + slides.length) % slides.length;
    if (next === index) return;

    const leaving = slides[index];
    // Freeze a reveal that is still running, so an interrupted slide holds
    // where it was instead of snapping to fully visible.
    const media = leaving.querySelector('.slide-media');
    if (media) media.style.clipPath = getComputedStyle(media).clipPath;
    slides.forEach((s) => {
      s.classList.remove('is-leaving');
      if (s !== leaving) s.querySelector('.slide-media')?.style.removeProperty('clip-path');
    });
    leaving.classList.remove('is-active');
    leaving.classList.add('is-leaving');
    leaving.setAttribute('aria-hidden', 'true');

    slides[next].classList.add('is-active');
    slides[next].removeAttribute('aria-hidden');
    index = next;
    syncTag();

    restart();
    window.clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(() => {
      leaving.classList.remove('is-leaving');
      leaving.querySelector('.slide-media')?.style.removeProperty('clip-path');
    }, 500);
    schedule();
  }

  slides.forEach((s, i) => i !== index && s.setAttribute('aria-hidden', 'true'));

  // Where the title crosses the picture it is drawn again in white, clipped to
  // the picture, so the name stays readable over sky and sea.
  const lightTitles = slides.map((s) => {
    const title = s.querySelector('.slide-title');
    const media = s.querySelector('.slide-media');
    const text = title?.querySelector('span');
    if (!title || !media || !text) return null;
    const light = document.createElement('span');
    light.className = 'slide-title-light';
    light.setAttribute('aria-hidden', 'true');
    light.textContent = text.textContent;
    title.append(light);
    return { title, media, light };
  }).filter(Boolean);
  const clipTitles = () => {
    lightTitles.forEach(({ media, light }) => {
      const m = media.getBoundingClientRect();
      const box = light.offsetParent?.getBoundingClientRect();
      if (!box) return;
      const top = box.top + light.offsetTop;
      const left = box.left + light.offsetLeft;
      const right = left + light.offsetWidth;
      const bottom = top + light.offsetHeight;
      const inset = [
        Math.max(0, m.top - top), Math.max(0, right - m.right),
        Math.max(0, bottom - m.bottom), Math.max(0, m.left - left),
      ];
      const none = m.left >= right || m.right <= left || m.top >= bottom || m.bottom <= top;
      light.style.clipPath = none ? 'inset(100%)' : `inset(${inset.map((v) => `${v}px`).join(' ')})`;
    });
  };
  clipTitles();
  if ('ResizeObserver' in window) new ResizeObserver(clipTitles).observe(hero);
  document.fonts?.ready.then(clipTitles);
  // Later slides load lazily; fetch them once the first has had its moment.
  window.addEventListener('load', () => {
    slides.forEach((s) => s.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = 'eager'; }));
  });

  // Pointer navigation animates; keyboard navigation does not.
  const animated = () => hero.classList.remove('is-instant');
  // Any choice the reader makes stops the cover from moving on by itself.
  const userGo = (target) => { stopAutoplay(); go(target); announce(); };
  hero.querySelector('[data-hero-next]')?.addEventListener('click', (e) => { if (e.detail) animated(); userGo(index + 1); });
  hero.querySelector('[data-hero-prev]')?.addEventListener('click', (e) => { if (e.detail) animated(); userGo(index - 1); });
  hero.querySelector('[data-hero-tag]')?.addEventListener('click', (e) => { if (e.detail) animated(); userGo(index + 1); });
  indexBtns.forEach((b) => b.addEventListener('click', (e) => {
    if (e.detail) animated(); else hero.classList.add('is-instant');
    userGo(Number(b.dataset.heroGo));
  }));
  pauseBtn?.addEventListener('click', () => {
    if (stopped) {
      stopped = false;
      hero.classList.remove('is-stopped');
      pauseBtn.setAttribute('aria-pressed', 'false');
      if (pauseText) pauseText.textContent = 'Pause';
      restart();
    } else {
      stopAutoplay();
      const fillEl = hero.querySelector('.hero-tag-fill');
      fillEl?.classList.remove('is-running');
    }
  });
  hero.addEventListener('pointerdown', animated);

  // Arrow keys work anywhere in the cover, the buttons included. If focus sat
  // in the slide that leaves, it moves to the new slide's link so it is not lost.
  hero.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    hero.classList.add('is-instant');
    const hadFocus = slides[index].contains(document.activeElement);
    userGo(index + (e.key === 'ArrowRight' ? 1 : -1));
    if (hadFocus) slides[index].querySelector('.slide-cta')?.focus({ preventScroll: true });
  });

  const hold = (state) => () => { held = state; schedule(); };
  hero.addEventListener('pointerenter', hold(true));
  hero.addEventListener('pointerleave', hold(false));
  hero.addEventListener('focusin', hold(true));
  hero.addEventListener('focusout', hold(false));
  document.addEventListener('visibilitychange', schedule);

  // Swipe on touch screens.
  let startX = null;
  let startY = null;
  hero.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; startY = e.touches[0].clientY; }, { passive: true });
  hero.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    startX = null;
    // A swipe is mostly sideways; a scroll with some drift is not.
    if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) userGo(index + (dx < 0 ? 1 : -1));
  }, { passive: true });

  syncTag();
  schedule();
  restart();
})();

/* ---------------------------------------------------------------------------
   Looping animations
   <video data-loop-video autoplay muted loop playsinline> plays on its own, so
   it works even if this script never runs. This only pauses it while it is off
   screen, and lets a click on the frame pause or resume it.
   --------------------------------------------------------------------------- */
(() => {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  document.querySelectorAll('video[data-loop-video]').forEach((video) => {
    // Readers who asked for less motion get the poster and a play button.
    if (still.matches) {
      video.removeAttribute('autoplay');
      video.pause();
      video.controls = true;
      return;
    }

    let stopped = false; // true once the reader has clicked to pause
    const play = () => { const p = video.play(); if (p) p.catch(() => { video.controls = true; }); };

    video.addEventListener('click', () => {
      if (video.controls) return;
      stopped = !video.paused;
      if (stopped) video.pause(); else play();
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting && !stopped) play();
        else if (!entry.isIntersecting) video.pause();
      }, { threshold: 0.2 }).observe(video);
    } else {
      play();
    }
  });
})();

/* ---------------------------------------------------------------------------
   Light / dark theme switch
   With no choice stored the site follows the device. A click pins the other
   theme on <html data-theme> and remembers it; an inline script in <head>
   re-applies it before first paint on the next page.
   --------------------------------------------------------------------------- */
(() => {
  const root = document.documentElement;
  const buttons = document.querySelectorAll('[data-theme-toggle]');
  if (!buttons.length) return;

  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const current = () => root.getAttribute('data-theme') || (system.matches ? 'dark' : 'light');
  const sync = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(current() === 'dark')));

  // The phone's status bar follows the chosen theme, not only the device's.
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  const COLORS = { light: '#f7f6f2', dark: '#111110' };
  const paintBar = () => {
    const pinned = root.getAttribute('data-theme');
    metas.forEach((m) => {
      const scheme = (m.getAttribute('media') || '').includes('dark') ? 'dark' : 'light';
      m.setAttribute('content', COLORS[pinned || scheme]);
    });
  };

  const apply = (next) => {
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) { /* private mode: lasts for this page only */ }
    sync();
    paintBar();
  };

  buttons.forEach((button) => button.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    // A short crossfade where the browser supports it; an instant swap otherwise.
    if (document.startViewTransition) document.startViewTransition(() => apply(next));
    else apply(next);
  }));

  sync();
  paintBar();
})();

/* ---------------------------------------------------------------------------
   Copy-link buttons on article share bars
   --------------------------------------------------------------------------- */
(() => {
  document.querySelectorAll('[data-copy-link]').forEach((button) => {
    const done = button.querySelector('.copy-done');
    let reset = null;
    button.addEventListener('click', async () => {
      const url = button.getAttribute('data-copy-link') || window.location.href;
      try {
        await navigator.clipboard.writeText(url);
      } catch (e) {
        window.prompt('Copy this link:', url);
        return;
      }
      button.classList.add('is-copied');
      done?.setAttribute('aria-live', 'polite');
      done?.removeAttribute('aria-hidden');
      window.clearTimeout(reset);
      reset = window.setTimeout(() => {
        button.classList.remove('is-copied');
        done?.setAttribute('aria-hidden', 'true');
      }, 2000);
    });
  });
})();

/* ---------------------------------------------------------------------------
   Field covers
   As on the home cover, the masthead title is drawn again in white and clipped
   to the photograph, so it stays readable where it crosses the picture.
   Positions come from layout offsets, so entrance transforms do not skew them.
   --------------------------------------------------------------------------- */
(() => {
  const cover = document.querySelector('.field-cover');
  const title = cover?.querySelector('h1');
  const media = cover?.querySelector('.field-cover-media');
  if (!title || !media) return;

  const light = document.createElement('span');
  light.className = 'title-light';
  light.setAttribute('aria-hidden', 'true');
  light.textContent = title.textContent;
  title.append(light);

  const at = (el) => {
    let x = 0;
    let y = 0;
    for (let n = el; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight };
  };
  const clip = () => {
    const t = at(light);
    const m = at(media);
    const top = Math.max(0, m.y - t.y);
    const right = Math.max(0, t.x + t.w - (m.x + m.w));
    const bottom = Math.max(0, t.y + t.h - (m.y + m.h));
    const left = Math.max(0, m.x - t.x);
    const none = left >= t.w || right >= t.w || top >= t.h || bottom >= t.h;
    light.style.clipPath = none ? 'inset(100%)' : `inset(${top}px ${right}px ${bottom}px ${left}px)`;
  };
  clip();
  if ('ResizeObserver' in window) new ResizeObserver(clip).observe(cover);
  document.fonts?.ready.then(clip);
})();
