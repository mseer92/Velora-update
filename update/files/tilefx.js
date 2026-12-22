'use strict';

/*
 * Анимация ярлыков на стартовой странице.
 * При наведении: объёмный наклон за курсором на пружинах, блик и цветное свечение под курсором,
 * бегущая по кромке радужная линия, два «жидких» пятна, пузырьки, волна по буквам названия,
 * две орбиты с искрами вокруг значка, круг от точки входа курсора, сверкающая полоса.
 * Соседние ярлыки мягко расходятся в стороны. Цикл кадров работает только пока что-то движется.
 */
const TileFX = (() => {
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const items = new Set();
  let box = null;
  let hot = null;
  let raf = 0;
  let last = 0;

  const K = 0.15;  // жёсткость пружины
  const D = 0.76;  // затухание: меньше — сильнее «желе»
  const sp = (v = 0) => ({ x: v, v: 0, t: v });
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const KEYS = ['rx', 'ry', 'rz', 'ox', 'oy', 'sc', 'ix', 'iy', 'iz'];

  function step(s, n) {
    for (let i = 0; i < n; i++) { s.v += (s.t - s.x) * K; s.v *= D; s.x += s.v; }
  }
  const settled = (s) => Math.abs(s.t - s.x) < 0.02 && Math.abs(s.v) < 0.02;
  const baseline = (k, s) => s.t === (k === 'sc' ? 1 : 0);

  function apply(st, rest) {
    if (rest) { st.tile.style.transform = ''; st.ic.style.transform = ''; return; }
    const f = (k) => st[k].x.toFixed(2);
    st.tile.style.transform =
      'translate3d(' + f('ox') + 'px,' + f('oy') + 'px,0) rotateX(' + f('rx') + 'deg) rotateY(' + f('ry') +
      'deg) rotateZ(' + f('rz') + 'deg) scale(' + st.sc.x.toFixed(3) + ')';
    st.ic.style.transform = 'translate3d(' + f('ix') + 'px,' + f('iy') + 'px,' + f('iz') + 'px)';
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(80, now - last);
    last = now;
    const n = clamp(Math.round(dt / 16.7), 1, 4);
    let busy = false;
    for (const st of items) {
      let moving = false;
      let atRest = true;
      for (const k of KEYS) {
        step(st[k], n);
        if (!settled(st[k])) moving = true;
        if (!baseline(k, st[k])) atRest = false;
      }
      if (moving) { busy = true; apply(st, false); }
      else if (atRest) apply(st, true);
      else apply(st, false);
    }
    if (busy) raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  function measure() {
    for (const st of items) {
      const r = st.tw.getBoundingClientRect();
      st.cx = r.left + r.width / 2;
      st.cy = r.top + r.height / 2;
    }
  }

  // Куда должен прийти каждый ярлык: наведённый приподнимается, соседи расходятся
  function retarget() {
    for (const st of items) {
      if (st === hot) {
        st.sc.t = 1.07; st.iz.t = 58; st.oy.t = -5;
      } else if (hot) {
        const dx = st.cx - hot.cx;
        const dy = st.cy - hot.cy;
        const d = Math.hypot(dx, dy) || 1;
        const f = d < 280 ? Math.pow(1 - d / 280, 1.2) : 0;
        const nx = dx / d;
        const ny = dy / d;
        st.ox.t = nx * f * 20;
        st.oy.t = ny * f * 20;
        st.rz.t = nx * f * 4;
        st.ry.t = -nx * f * 12;
        st.rx.t = ny * f * 10;
        st.sc.t = 1 - 0.05 * f;
        st.iz.t = 0; st.ix.t = 0; st.iy.t = 0;
      } else {
        for (const k of KEYS) st[k].t = k === 'sc' ? 1 : 0;
      }
    }
    kick();
  }

  function ripple(st, x, y) {
    if (reduce) return;
    const i = document.createElement('i');
    i.className = 'rip';
    i.style.setProperty('--rx', x + 'px');
    i.style.setProperty('--ry', y + 'px');
    st.clip.appendChild(i);
    i.addEventListener('animationend', () => i.remove());
  }

  function fillBubbles(st) {
    clearTimeout(st.bubTimer);
    if (reduce || st.bub.childElementCount) return;
    for (let i = 0; i < 9; i++) {
      const b = document.createElement('b');
      b.style.setProperty('--x', rnd(6, 90).toFixed(0) + '%');
      b.style.setProperty('--s', rnd(6, 16).toFixed(0) + 'px');
      b.style.setProperty('--d', rnd(2.4, 4.2).toFixed(2) + 's');
      b.style.setProperty('--dl', '-' + rnd(0, 3.5).toFixed(2) + 's');
      b.style.setProperty('--dx', rnd(-16, 16).toFixed(0) + 'px');
      st.bub.appendChild(b);
    }
  }

  function bind(tw) {
    const st = {
      tw,
      tile: tw.querySelector('.tile'),
      ic: tw.querySelector('.ic'),
      clip: tw.querySelector('.t-clip'),
      bub: tw.querySelector('.t-bubbles'),
      cx: 0, cy: 0, bubTimer: 0
    };
    for (const k of KEYS) st[k] = sp(k === 'sc' ? 1 : 0);
    items.add(st);

    tw.addEventListener('pointerenter', (e) => {
      hot = st;
      tw.classList.add('hot');
      if (box) box.classList.add('has-hot');
      if (reduce) return;
      measure();
      const r = tw.getBoundingClientRect();
      ripple(st, e.clientX - r.left, e.clientY - r.top);
      fillBubbles(st);
      retarget();
    });

    tw.addEventListener('pointermove', (e) => {
      if (hot !== st) return;
      const r = tw.getBoundingClientRect();
      const x = clamp(e.clientX - r.left, 0, r.width);
      const y = clamp(e.clientY - r.top, 0, r.height);
      tw.style.setProperty('--mx', x.toFixed(0) + 'px');
      tw.style.setProperty('--my', y.toFixed(0) + 'px');
      if (reduce) return;
      const px = x / r.width - 0.5;
      const py = y / r.height - 0.5;
      st.ry.t = px * 28;
      st.rx.t = -py * 24;
      st.rz.t = -px * py * 8;
      st.ox.t = px * 7;
      st.ix.t = px * 18;
      st.iy.t = py * 14;
      kick();
    });

    tw.addEventListener('pointerleave', () => {
      tw.classList.remove('hot');
      if (hot === st) {
        hot = null;
        if (box) box.classList.remove('has-hot');
      }
      st.bubTimer = setTimeout(() => { if (hot !== st) st.bub.textContent = ''; }, 450);
      if (!reduce) retarget();
    });

    tw.addEventListener('pointerdown', (e) => {
      if (reduce) return;
      const r = tw.getBoundingClientRect();
      ripple(st, e.clientX - r.left, e.clientY - r.top);
      st.sc.t = 0.93;
      kick();
    });
    tw.addEventListener('pointerup', () => {
      if (reduce || hot !== st) return;
      st.sc.t = 1.07;
      kick();
    });
  }

  function reset(container) {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    items.clear();
    hot = null;
    box = container;
    if (box) box.classList.remove('has-hot');
  }

  return { bind, reset };
})();
