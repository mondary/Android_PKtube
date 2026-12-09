(function () {
    var root = document.documentElement;

    // ── Language switch ─────────────────────────────────────
    var title = {
      fr: 'PKTube — YouTube, navigateur et lecteur universel sur Android',
      en: 'PKTube — YouTube, browser and universal player on Android'
    };
    var desc = {
      fr: 'PKTube réunit YouTube sans publicité, PK Vidéocaster et un lecteur universel. Une seule vidéo continue dans un coin, d’une app à l’autre, jusqu’en voiture.',
      en: 'PKTube brings together ad-free YouTube, PK Vidéocaster and a universal player. One video keeps playing in a corner, across apps, all the way to the car.'
    };
    function applyLang(lang, remember) {
      root.setAttribute('data-lang', lang);
      root.lang = lang;
      document.title = title[lang];
      var meta = document.querySelector('meta[name="description"]');
      if (meta) meta.setAttribute('content', desc[lang]);
      document.querySelectorAll('[data-lang-btn]').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-lang-btn') === lang));
      });
      document.querySelectorAll('img[data-alt-' + lang + ']').forEach(function (image) {
        image.alt = image.getAttribute('data-alt-' + lang);
      });
      if (remember) {
        try { localStorage.setItem('pktube-lang', lang); } catch (e) {}
      }
    }
    applyLang(root.getAttribute('data-lang') === 'en' ? 'en' : 'fr', false);
    document.querySelectorAll('[data-lang-btn]').forEach(function (button) {
      button.addEventListener('click', function () {
        applyLang(button.getAttribute('data-lang-btn'), true);
      });
    });
    document.getElementById('year').textContent = String(new Date().getFullYear());

    // ── Top bar ──────────────────────────────────────────────
    var bar = document.getElementById('topbar');
    var onScroll = function () {
      bar.classList.toggle('scrolled', window.scrollY > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    // ── Motion (only when GSAP is here) ──────────────────────
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!window.gsap || reduced || document.hidden) { root.classList.remove('anim'); return; }
    var gsap = window.gsap;
    var ScrollTrigger = window.ScrollTrigger;
    try {
    gsap.registerPlugin(ScrollTrigger);
    root.classList.add('anim');

    var intro = gsap.timeline({ defaults: { ease: 'power3.out' } });
    intro
      .from('.hero .kicker', { opacity: 0, y: 14, duration: .7 })
      .to('.hero h1 .line > span', { y: 0, duration: 1.05, stagger: .09, ease: 'power4.out' }, '-=.35')
      .fromTo('.hero .lead', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: .8 }, '-=.6')
      .fromTo('.hero-cta', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: .7 }, '-=.55')
      .to('.hero-meta', { opacity: 1, duration: .5 }, '-=.4')
      .to('.phone--a', { opacity: 1, y: 0, rotate: -7, duration: 1.1 }, '-=1.05')
      .to('.phone--b', { opacity: 1, y: 0, rotate: 0, duration: 1.1 }, '<.08')
      .to('.phone--c', { opacity: 1, y: 0, rotate: 7, duration: 1.1 }, '<.08');

    gsap.to('.phones', {
      yPercent: -8,
      ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true }
    });

    gsap.utils.toArray('[data-reveal]').forEach(function (element) {
      gsap.to(element, {
        opacity: 1, y: 0, duration: .9, ease: 'power3.out',
        scrollTrigger: { trigger: element, start: 'top 86%' }
      });
    });

    // The player story: highlight the step in view and lift the phone slightly.
    gsap.utils.toArray('.story-step').forEach(function (step) {
      ScrollTrigger.create({
        trigger: step,
        start: 'top 62%',
        end: 'bottom 40%',
        onToggle: function (self) { step.classList.toggle('is-active', self.isActive); }
      });
    });
    gsap.fromTo('.story-phone', { y: 40, rotate: -1.5 }, {
      y: -30, rotate: 0, ease: 'none',
      scrollTrigger: { trigger: '.story', start: 'top bottom', end: 'bottom top', scrub: true }
    });

    // Slow reveal of each screenshot as it enters.
    gsap.utils.toArray('.shot, .car-art').forEach(function (element) {
      gsap.fromTo(element, { opacity: 0, y: 40 }, {
        opacity: 1, y: 0, duration: 1, ease: 'power3.out',
        scrollTrigger: { trigger: element, start: 'top 85%' }
      });
    });
    } catch (error) {
      // A failed animation must never leave the page hidden.
      root.classList.remove('anim');
    }
  })();
