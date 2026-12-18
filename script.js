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
    let current = positionedTargets[0].section;

    positionedTargets.forEach(({ section, top }) => {
      if (top <= marker) {
        current = section;
      }
    });

    const atPageEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (atPageEnd) {
      current = positionedTargets[positionedTargets.length - 1].section;
    }

    setCurrentLink(current.id);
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

  // The polish pass dropped per-element scroll reveals: content is simply there.
  document.querySelectorAll('[data-reveal], [data-reveal-group], .section-body, .timeline, .section-heading, .sidebar-heading, .gallery-grid figure, .campaign-card').forEach((el) => el.classList.add('is-visible'));
  return;

  // eslint-disable-next-line no-unreachable
  const targets = [
    ...document.querySelectorAll(
      '[data-reveal], [data-reveal-group], .section-body, .timeline, .section-heading, .sidebar-heading, .gallery-grid figure, .campaign-card',
    ),
  ];
  if (!targets.length) return;

  if (!('IntersectionObserver' in window)) {
    targets.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const reveal = (el) => {
    el.classList.add('is-visible');
    observer.unobserve(el);
  };

  // threshold 0 with no negative rootMargin: an element reveals the instant any
  // part of it touches the viewport. A shrunken root would leave a band at the
  // bottom of the screen where an element is on screen but not yet triggered.
  const observer = new IntersectionObserver(
    (entries) => entries.forEach((e) => e.isIntersecting && reveal(e.target)),
    { rootMargin: '0px', threshold: 0 },
  );

  targets.forEach((el) => observer.observe(el));

  // Anything already on screen at load reveals without waiting for a scroll
  // that may never come.
  const revealVisible = () => {
    targets.forEach((el) => {
      if (el.classList.contains('is-visible')) return;
      const box = el.getBoundingClientRect();
      if (box.top < window.innerHeight && box.bottom > 0) reveal(el);
    });
  };
  requestAnimationFrame(revealVisible);
  window.addEventListener('load', revealVisible);

  // Belt and braces. If the observer is ever stalled or unsupported in some
  // way we did not anticipate, scrolling still reveals whatever it reaches, so
  // no content can end up permanently invisible.
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      revealVisible();
      queued = false;
      if (!targets.some((el) => !el.classList.contains('is-visible'))) {
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onScroll);
      }
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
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

  const syncTag = () => {
    const next = (index + 1) % slides.length;
    if (tagLabel) tagLabel.textContent = slides[next].dataset.label || '';
    if (tagNum) tagNum.textContent = two(next);
  };

  const schedule = () => {
    window.clearTimeout(timer);
    if (held || still.matches || document.hidden) return;
    timer = window.setTimeout(() => go(index + 1), INTERVAL);
  };

  function go(target) {
    const next = (target + slides.length) % slides.length;
    if (next === index) return;

    const leaving = slides[index];
    slides.forEach((s) => s.classList.remove('is-leaving'));
    leaving.classList.remove('is-active');
    leaving.classList.add('is-leaving');
    leaving.setAttribute('aria-hidden', 'true');

    slides[next].classList.add('is-active');
    slides[next].removeAttribute('aria-hidden');
    index = next;
    syncTag();

    window.clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(() => leaving.classList.remove('is-leaving'), 1000);
    schedule();
  }

  slides.forEach((s, i) => i !== index && s.setAttribute('aria-hidden', 'true'));
  // Later slides load lazily; fetch them once the first has had its moment.
  window.addEventListener('load', () => {
    slides.forEach((s) => s.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = 'eager'; }));
  });

  hero.querySelector('[data-hero-next]')?.addEventListener('click', () => go(index + 1));
  hero.querySelector('[data-hero-prev]')?.addEventListener('click', () => go(index - 1));
  hero.querySelector('[data-hero-tag]')?.addEventListener('click', () => go(index + 1));

  hero.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') go(index + 1);
    if (e.key === 'ArrowLeft') go(index - 1);
  });

  const hold = (state) => () => { held = state; schedule(); };
  hero.addEventListener('pointerenter', hold(true));
  hero.addEventListener('pointerleave', hold(false));
  hero.addEventListener('focusin', hold(true));
  hero.addEventListener('focusout', hold(false));
  document.addEventListener('visibilitychange', schedule);

  // Swipe on touch screens.
  let startX = null;
  hero.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
  hero.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    startX = null;
    if (Math.abs(dx) > 48) go(index + (dx < 0 ? 1 : -1));
  }, { passive: true });

  syncTag();
  schedule();
})();

/* ---------------------------------------------------------------------------
   Looping animations
   <video data-loop-video autoplay muted loop playsinline> plays on its own, so
   it works even if this script never runs. This only pauses it while it is off
   screen, and lets a click on the frame pause or resume it.
   --------------------------------------------------------------------------- */
(() => {
  document.querySelectorAll('video[data-loop-video]').forEach((video) => {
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

  buttons.forEach((button) => button.addEventListener('click', () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) { /* private mode: lasts for this page only */ }
    sync();
  }));

  sync();
})();

/* ---------------------------------------------------------------------------
   Copy-link buttons on article share bars
   --------------------------------------------------------------------------- */
(() => {
  document.querySelectorAll('[data-copy-link]').forEach((button) => {
    const label = button.textContent;
    button.addEventListener('click', async () => {
      const url = button.getAttribute('data-copy-link') || window.location.href;
      try {
        await navigator.clipboard.writeText(url);
        button.textContent = 'Link copied';
      } catch (e) {
        window.prompt('Copy this link:', url);
        return;
      }
      window.setTimeout(() => { button.textContent = label; }, 2000);
    });
  });
})();
