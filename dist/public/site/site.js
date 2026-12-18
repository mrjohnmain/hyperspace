// HyperSpace site: the menu button, the starfield behind the hero, and gentle reveals on scroll.
// Loaded with `defer` on every page; no inline scripts anywhere (the CSP forbids them).
(function () {
  'use strict';

  var root = document.documentElement;
  root.classList.remove('no-js');
  root.classList.add('js');

  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Responsive navigation ---------- */
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('site-nav');
  if (nav) {
    var currentPath = window.location.pathname.replace(/\/$/, '') || '/';
    nav.querySelectorAll('a[href]').forEach(function (link) {
      try {
        var linkPath = new URL(link.href, window.location.href).pathname.replace(/\/$/, '') || '/';
        if (linkPath === currentPath) link.setAttribute('aria-current', 'page');
      } catch (_) { /* Ignore malformed navigation URLs. */ }
    });
  }
  if (toggle && nav) {
    var setOpen = function (open) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      nav.classList.toggle('is-open', open);
    };
    toggle.addEventListener('click', function () {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setOpen(false);
        toggle.focus();
      }
    });
    document.addEventListener('click', function (event) {
      if (toggle.getAttribute('aria-expanded') === 'true' && !nav.contains(event.target) && !toggle.contains(event.target)) setOpen(false);
    });
    // Following an in-page link closes the menu.
    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) setOpen(false);
    });
    var wide = window.matchMedia('(min-width: 860px)');
    var onWide = function () { if (wide.matches) setOpen(false); };
    if (wide.addEventListener) wide.addEventListener('change', onWide);
  }

  /* ---------- Starfield ---------- */
  var canvas = document.querySelector('canvas.starfield');
  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext('2d');
    var stars = [];
    var shooting = null;
    var width = 0;
    var height = 0;
    var frame = 0;
    var visible = true;
    var lastShot = 0;

    var resize = function () {
      var rect = canvas.getBoundingClientRect();
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var count = Math.round(Math.min(260, (width * height) / 5200));
      stars = [];
      for (var i = 0; i < count; i++) {
        var big = Math.random() < 0.08;
        stars.push({
          x: Math.random() * width,
          // Fewer stars low down, where the mountains are.
          y: Math.pow(Math.random(), 1.4) * height * 0.92,
          r: big ? 1.1 + Math.random() * 0.8 : 0.35 + Math.random() * 0.7,
          base: 0.35 + Math.random() * 0.6,
          speed: 0.4 + Math.random() * 1.6,
          phase: Math.random() * Math.PI * 2,
          warm: Math.random() < 0.12
        });
      }
      draw(performance.now());
    };

    var draw = function (now) {
      var t = now / 1000;
      var still = reducedMotion.matches;
      ctx.clearRect(0, 0, width, height);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        var alpha = still ? s.base : s.base * (0.65 + 0.35 * Math.sin(t * s.speed + s.phase));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = s.warm ? '#ffe7b0' : '#e8eeff';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!still) drawShootingStar(t);
    };

    var drawShootingStar = function (t) {
      if (!shooting && t - lastShot > 7 + Math.random() * 400) {
        lastShot = t;
        shooting = { x: width * (0.15 + Math.random() * 0.6), y: height * (0.05 + Math.random() * 0.25), start: t, angle: 0.35 + Math.random() * 0.3 };
      }
      if (!shooting) return;
      var age = (t - shooting.start) / 0.9;
      if (age >= 1) { shooting = null; return; }
      var len = 140;
      var dist = age * 380;
      var hx = shooting.x + Math.cos(shooting.angle) * dist;
      var hy = shooting.y + Math.sin(shooting.angle) * dist;
      var tx = hx - Math.cos(shooting.angle) * len;
      var ty = hy - Math.sin(shooting.angle) * len;
      var grad = ctx.createLinearGradient(tx, ty, hx, hy);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(1, 'rgba(255,255,255,' + (0.8 * (1 - age)).toFixed(3) + ')');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
    };

    var loop = function (now) {
      frame = 0;
      if (!visible || document.hidden || reducedMotion.matches) return;
      draw(now);
      frame = requestAnimationFrame(loop);
    };
    var start = function () {
      if (!frame && visible && !document.hidden && !reducedMotion.matches) frame = requestAnimationFrame(loop);
    };

    resize();
    window.addEventListener('resize', function () { resize(); start(); });
    document.addEventListener('visibilitychange', start);
    if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', function () { draw(performance.now()); start(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        start();
      }).observe(canvas);
    }
    start();
  }

  /* ---------- Reveal on scroll ---------- */
  var reveals = document.querySelectorAll('.reveal');
  if (reveals.length && 'IntersectionObserver' in window && !reducedMotion.matches) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { observer.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- Footer year ---------- */
  var year = document.querySelector('[data-year]');
  if (year) year.textContent = String(new Date().getFullYear());
})();
