'use strict';

/*
 * Фоновая музыка «Сад в Киото».
 * Создаётся прямо в браузере (Web Audio), готовых записей нет, поэтому лицензии не нужны:
 * ладу хирадзёси (D E F A B♭) — кото (щипок струны), сякухати (дыхание флейты),
 * редкий храмовый колокол и тихий дрон под ними. Мелодия каждый раз новая.
 * Либо играет ваш собственный трек.
 */
const Music = (() => {
  const SEMI = [0, 2, 3, 7, 8]; // хирадзёси
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const scale = (from, count) => {
    const a = [];
    for (let o = 0; a.length < count; o++) for (const s of SEMI) { if (a.length < count) a.push(from + o * 12 + s); }
    return a;
  };
  const KOTO = scale(50, 15);  // от D3, три октавы
  const FLUTE = scale(62, 11); // от D4
  const level = (v) => Math.pow(v, 1.3) * 2.54; // 35% даёт тихий фон, 100% — громко, но без перегруза

  /* ---------- Звуки ---------- */
  const KS = new Map();
  function pluck(ctx, freq) {
    const key = ctx.sampleRate + ':' + freq.toFixed(1);
    let b = KS.get(key);
    if (b) return b;
    const sr = ctx.sampleRate, n = Math.floor(sr * 3), p = Math.max(2, Math.round(sr / freq));
    const line = new Float32Array(p);
    let prev = 0;
    for (let i = 0; i < p; i++) { prev = prev * 0.5 + (Math.random() * 2 - 1) * 0.5; line[i] = prev; }
    b = ctx.createBuffer(1, n, sr);
    const d = b.getChannelData(0);
    let idx = 0, max = 0;
    for (let i = 0; i < n; i++) {
      const a = line[idx], nx = line[(idx + 1) % p];
      d[i] = a;
      line[idx] = (a + nx) * 0.5 * 0.9965; // Карплус — Стронг: усреднение даёт затухание струны
      idx = (idx + 1) % p;
      if (Math.abs(a) > max) max = Math.abs(a);
    }
    const g = 0.9 / (max || 1), fade = Math.floor(sr * 0.4);
    for (let i = 0; i < n; i++) d[i] *= g * (i > n - fade ? (n - i) / fade : 1);
    KS.set(key, b);
    return b;
  }

  const NOISE = new Map();
  function noise(ctx) {
    let b = NOISE.get(ctx.sampleRate);
    if (b) return b;
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    NOISE.set(ctx.sampleRate, b);
    return b;
  }

  function koto(ctx, dest, freq, when, vel) {
    const src = ctx.createBufferSource();
    src.buffer = pluck(ctx, freq);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(6000, freq * 8);
    const g = ctx.createGain();
    g.gain.value = 0.42 * vel;
    const pan = ctx.createStereoPanner();
    pan.pan.value = rnd(-0.45, 0.45);
    src.connect(lp); lp.connect(g); g.connect(pan); pan.connect(dest);
    src.start(when + rnd(0, 0.03));
  }

  function flute(ctx, dest, freq, when, dur) {
    const end = when + dur;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 0.965, when);          // «вздох» снизу вверх, как у сякухати
    o.frequency.exponentialRampToValueAtTime(freq, when + 0.3);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = freq;
    const g2 = ctx.createGain();
    g2.gain.value = 0.25;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.1;
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0, when);
    lg.gain.linearRampToValueAtTime(14, when + dur * 0.6);   // вибрато разгоняется к середине
    lfo.connect(lg); lg.connect(o.detune); lg.connect(o2.detune);
    const n = ctx.createBufferSource();
    n.buffer = noise(ctx);
    n.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq * 2;
    bp.Q.value = 7;
    const gn = ctx.createGain();
    gn.gain.value = 0.35;                                    // дыхание
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(0.1, when + 0.5);
    env.gain.setValueAtTime(0.1, end - 0.2);
    env.gain.setTargetAtTime(0, end, 0.5);
    const pan = ctx.createStereoPanner();
    pan.pan.value = rnd(-0.3, 0.3);
    o.connect(env); o2.connect(g2); g2.connect(env); n.connect(bp); bp.connect(gn); gn.connect(env);
    env.connect(pan); pan.connect(dest);
    const stopAt = end + 3;
    for (const x of [o, o2, lfo, n]) { x.start(when); x.stop(stopAt); }
  }

  function bell(ctx, dest, freq, when) {
    const parts = [[1, 0.5, 7], [2.76, 0.25, 4.5], [5.4, 0.12, 2.5], [8.93, 0.06, 1.2]];
    const pan = ctx.createStereoPanner();
    pan.pan.value = rnd(-0.5, 0.5);
    pan.connect(dest);
    for (const [r, a, dec] of parts) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * r;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(a * 0.22, when + 0.006);
      g.gain.setTargetAtTime(0, when + 0.01, dec / 4);
      o.connect(g); g.connect(pan);
      o.start(when);
      o.stop(when + dec + 1);
    }
  }

  function drone(ctx, dest, when) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.045, when + 5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    lp.connect(g); g.connect(dest);
    const oscs = [[mtof(38), 'sine', 1], [mtof(38) * 1.003, 'triangle', 0.5], [mtof(45), 'sine', 0.55], [mtof(50), 'sine', 0.25]].map(([f, type, a]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = a;
      o.connect(og); og.connect(lp);
      o.start(when);
      return o;
    });
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = ctx.createGain();
    lg.gain.value = 0.015;
    lfo.connect(lg); lg.connect(g.gain);
    lfo.start(when);
    return { stop(at) { for (const o of oscs.concat([lfo])) { try { o.stop(at); } catch { /* уже остановлен */ } } } };
  }

  /* ---------- Композитор: сам придумывает мелодию ---------- */
  function newState(t0) { return { koto: t0 + 0.5, flute: t0 + 6, bell: t0 + 13, idx: 5, fi: 3 }; }

  function pump(ctx, dest, st, upTo) {
    while (st.koto < upTo) {
      const t = st.koto, r = Math.random();
      if (r < 0.14) { // быстрый пассаж вверх или вниз
        const dir = Math.random() < 0.5 ? 1 : -1, len = 4 + Math.floor(Math.random() * 3);
        let i = st.idx;
        for (let k = 0; k < len; k++) {
          i = clamp(i + dir, 0, KOTO.length - 1);
          koto(ctx, dest, mtof(KOTO[i]), t + k * 0.17, 0.75 - k * 0.04);
        }
        st.idx = i;
        st.koto += len * 0.17 + pick([1.5, 2.4, 3.2]);
      } else {
        st.idx = Math.random() < 0.1 ? Math.floor(Math.random() * KOTO.length) : clamp(st.idx + pick([-2, -1, -1, 1, 1, 2]), 0, KOTO.length - 1);
        let at = t;
        if (r > 0.86) { // шаг-«украшение» перед нотой
          koto(ctx, dest, mtof(KOTO[clamp(st.idx - 1, 0, KOTO.length - 1)]), t, 0.45);
          at = t + 0.13;
        }
        koto(ctx, dest, mtof(KOTO[st.idx]), at, 0.7 + Math.random() * 0.3);
        st.koto += pick([1.1, 1.6, 2.2, 2.8]) + (Math.random() < 0.18 ? rnd(3, 6) : 0); // иногда долгая пауза
      }
    }
    while (st.flute < upTo) {
      const notes = 2 + Math.floor(Math.random() * 2);
      let t = st.flute, i = st.fi;
      for (let k = 0; k < notes; k++) {
        i = clamp(i + pick([-2, -1, 1, 2, 3]), 0, FLUTE.length - 1);
        const dur = rnd(2.6, 4.6);
        flute(ctx, dest, mtof(FLUTE[i]), t, dur);
        t += dur * 0.8 + 0.2;
      }
      st.fi = i;
      st.flute = t + rnd(8, 18);
    }
    while (st.bell < upTo) {
      bell(ctx, dest, mtof(pick([62, 65, 69, 74])), st.bell);
      st.bell += rnd(38, 68);
    }
  }

  /* ---------- Тракт: реверберация храма и мягкий лимитер ---------- */
  function impulse(ctx, sec) {
    const sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr); // моно-отклик вдвое легче для процессора
    for (let ch = 0; ch < 1; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        lp = lp * 0.6 + (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2) * 0.4;
        d[i] = lp;
      }
    }
    return b;
  }

  function buildBus(ctx) {
    const input = ctx.createGain();
    const dry = ctx.createGain(); dry.gain.value = 0.8;
    const send = ctx.createGain(); send.gain.value = 0.55;
    const conv = ctx.createConvolver(); conv.buffer = impulse(ctx, 2.8);
    const wet = ctx.createGain(); wet.gain.value = 0.7;
    const master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 6;
    input.connect(dry); dry.connect(master);
    input.connect(send); send.connect(conv); conv.connect(wet); wet.connect(master);
    master.connect(comp); comp.connect(ctx.destination);
    return { input, master };
  }

  /* ---------- Воспроизведение ---------- */
  let ctx = null, bus = null, st = null, dr = null, timer = 0, stopTimer = 0;
  let on = false, vol = 0.35, duck = 1, mode = 'ambient', fileBlob = null, audio = null, fileUrl = '', hooked = false;
  const api = { onChange: null };
  const emit = () => { if (api.onChange) api.onChange(on); };

  function hookResume() {
    if (hooked) return;
    hooked = true;
    const go = () => {
      hooked = false;
      document.removeEventListener('pointerdown', go, true);
      document.removeEventListener('keydown', go, true);
      if (ctx && ctx.state !== 'running') ctx.resume();
      if (audio && on) audio.play().catch(() => {});
    };
    document.addEventListener('pointerdown', go, true);
    document.addEventListener('keydown', go, true);
  }

  function tick() { if (ctx && bus && on) pump(ctx, bus.input, st, ctx.currentTime + 4); }

  function startAmbient() {
    // latencyHint 'playback': крупный аудиобуфер, звук не трещит, когда страница занята
    clearTimeout(stopTimer);
    if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' }); bus = buildBus(ctx); dr = null; }
    ctx.resume().catch(() => {});
    setTimeout(() => { if (ctx && on && ctx.state !== 'running') hookResume(); }, 1000);
    const t = ctx.currentTime;
    bus.master.gain.cancelScheduledValues(t);
    bus.master.gain.setValueAtTime(bus.master.gain.value, t);
    bus.master.gain.linearRampToValueAtTime(level(vol) * duck, t + 2.5);
    if (!dr) dr = drone(ctx, bus.input, t + 0.1);
    st = newState(t);
    tick();
    clearInterval(timer);
    timer = setInterval(tick, 500);
  }

  function stopAmbient() {
    clearInterval(timer);
    if (!ctx) return;
    const c = ctx, d = dr, t = c.currentTime;
    bus.master.gain.cancelScheduledValues(t);
    bus.master.gain.setValueAtTime(bus.master.gain.value, t);
    bus.master.gain.linearRampToValueAtTime(0, t + 1.2);
    ctx = null; bus = null; dr = null;
    stopTimer = setTimeout(() => { try { if (d) d.stop(c.currentTime); c.close(); } catch { /* ignore */ } }, 1400);
  }

  function startFile() {
    if (!audio) { audio = new Audio(); audio.loop = true; }
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    fileUrl = URL.createObjectURL(fileBlob);
    audio.src = fileUrl;
    audio.volume = clamp(vol * vol * 1.2 * duck, 0, 1);
    audio.play().catch(() => hookResume());
  }

  function stopFile() { if (audio) audio.pause(); }

  function begin() { if (mode === 'file' && fileBlob) startFile(); else startAmbient(); }
  function end() { stopAmbient(); stopFile(); }

  api.start = () => { if (on) return; on = true; begin(); emit(); };
  api.stop = () => { if (!on) return; on = false; end(); emit(); };
  api.isOn = () => on;
  api.getMode = () => mode;

  function applyVol(tc) {
    if (ctx && bus) bus.master.gain.setTargetAtTime(level(vol) * duck, ctx.currentTime, tc);
    if (audio) audio.volume = clamp(vol * vol * 1.2 * duck, 0, 1);
  }
  api.setVolume = (v) => { vol = clamp(v, 0, 1); applyVol(0.1); };
  // На сайте заиграло видео или звук — музыка стихает, потом возвращается
  api.setDuck = (b) => { duck = b ? 0.15 : 1; applyVol(0.5); };

  // false — свой трек выбран, но файла ещё нет
  api.setMode = async (m) => {
    if (m === 'file' && !fileBlob) { try { fileBlob = await IDB.get('music', 'track'); } catch { fileBlob = null; } if (!fileBlob) return false; }
    if (m === mode) return true;
    if (on) end();
    mode = m;
    if (on) begin();
    return true;
  };

  api.setFile = async (blob) => {
    fileBlob = blob;
    await IDB.put('music', 'track', blob);
    if (on) end();
    mode = 'file';
    if (on) begin();
  };

  /* Проверка без колонок: рисуем 40 секунд музыки в памяти и смотрим громкость */
  api.selfTest = async (sec = 40) => {
    const sr = 22050;
    const oc = new OfflineAudioContext(2, sr * sec, sr);
    const b = buildBus(oc);
    b.master.gain.value = level(0.35);
    const d = drone(oc, b.input, 0);
    pump(oc, b.input, newState(0), sec - 3);
    d.stop(sec);
    const buf = await oc.startRendering();
    const ch = buf.getChannelData(0);
    let peak = 0, sum = 0;
    const win = Math.floor(sr * 5), rms = [];
    for (let w = 0; w < ch.length; w += win) {
      let s = 0, n = 0;
      for (let i = w; i < Math.min(ch.length, w + win); i++) { const v = ch[i]; s += v * v; n++; if (Math.abs(v) > peak) peak = Math.abs(v); }
      rms.push(Number(Math.sqrt(s / n).toFixed(4)));
      sum += s;
    }
    return { peak: Number(peak.toFixed(3)), rms: Number(Math.sqrt(sum / ch.length).toFixed(4)), rms5s: rms };
  };

  return api;
})();
