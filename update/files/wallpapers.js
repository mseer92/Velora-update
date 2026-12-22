'use strict';

/* Живые обои стартовой страницы: анимации на canvas + свой видеофайл или GIF/картинка */
const WP = (() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('wp');
  const ctx = canvas.getContext('2d');
  const video = $('wpvideo');
  const img = $('wpimg');
  const home = $('homepage');

  const mouse = { x: -9999, y: -9999, on: false };
  let cur = null;
  let kind = 'none'; // 'canvas' | 'media' | 'none'
  let raf = 0, running = false, last = 0, t = 0;
  let visible = false, fpsCap = 0;
  let W = 0, H = 0;
  let scaleMul = 1, fAcc = 0, fCnt = 0, drawMs = 0;
  let objUrl = '';
  let customBlob = null;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  const hsl = (h, sat, l, a = 1) => 'hsla(' + (((h % 360) + 360) % 360).toFixed(1) + ',' + sat + '%,' + l.toFixed(1) + '%,' + a + ')';

  /* ---------- Пресеты ---------- */
  const PRESETS = {
    papercut() {
      const K = [6, 8, 5, 7, 9, 6, 8, 10]; // число лепестков в каждом слое
      let L = [], u = 1;
      const hole = (p, x, y, rx, ry, rot) => {
        p.moveTo(x + Math.cos(rot) * rx, y + Math.sin(rot) * rx);
        p.ellipse(x, y, rx, ry, rot, 0, 6.2832);
        p.closePath();
      };
      return {
        res: 0.45,
        init(w, h) {
          u = Math.min(w, h) / 700;
          const maxR = Math.hypot(w, h) * 0.54;
          L = K.map((k, i) => ({
            k, base: maxR * (1 - i * 0.115),
            spin: (i % 2 ? 1 : -1) * rnd(0.012, 0.03),
            rot: rnd(0, 6.28), ph1: rnd(0, 6.28), ph2: rnd(0, 6.28), ph3: rnd(0, 6.28),
            dx: rnd(0.02, 0.05), dy: rnd(0.02, 0.05), pd: rnd(0, 6.28)
          }));
        },
        draw(c, w, h, tt) {
          const hue0 = 335 + tt * 4; // старт с киновари и сакуры, полный круг цвета примерно за 90 секунд
          const bg = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) * 0.6);
          bg.addColorStop(0, hsl(hue0 + 200, 40, 14));
          bg.addColorStop(1, hsl(hue0 + 240, 45, 6));
          c.fillStyle = bg;
          c.fillRect(0, 0, w, h);
          for (let i = 0; i < L.length; i++) {
            const a = L[i], t01 = i / (L.length - 1), k = a.k;
            const cx = w / 2 + Math.sin(tt * 0.11 + a.pd) * w * a.dx;
            const cy = h / 2 + Math.cos(tt * 0.09 + a.pd) * h * a.dy;
            const R = a.base * (1 + 0.035 * Math.sin(tt * 0.23 + a.ph3)); // «дыхание» слоя
            const ang = a.rot + tt * a.spin;
            const p = new Path2D();
            const N = 110;
            for (let s = 0; s <= N; s++) {
              const th = (s / N) * 6.2832;
              // |cos| даёт острые «надрезы» между округлыми лепестками, как у вырезанной бумаги
              const petal = 0.8 + 0.2 * Math.pow(Math.abs(Math.cos((k * th) / 2)), 0.7);
              const morph = 1 + 0.05 * Math.sin(3 * th + a.ph1 + tt * 0.17) + 0.035 * Math.sin(5 * th + a.ph2 - tt * 0.13);
              const r = R * petal * morph;
              if (s === 0) p.moveTo(Math.cos(th) * r, Math.sin(th) * r); else p.lineTo(Math.cos(th) * r, Math.sin(th) * r);
            }
            p.closePath();
            for (let j = 0; j < k; j++) { // вырезы: длинные прорези на лепестках и круглые «глазки» между ними
              const an = (6.2832 * j) / k, mid = an + 3.1416 / k;
              hole(p, Math.cos(an) * R * 0.62, Math.sin(an) * R * 0.62, R * 0.1, R * 0.034, an);
              hole(p, Math.cos(an) * R * 0.45, Math.sin(an) * R * 0.45, R * 0.045, R * 0.02, an);
              hole(p, Math.cos(mid) * R * 0.72, Math.sin(mid) * R * 0.72, R * 0.024, R * 0.024, 0);
            }
            const hue = hue0 + i * 11;
            const l = 20 + t01 * 38 + 3 * Math.sin(tt * 0.2 + i);
            const g = c.createLinearGradient(-R, -R, R, R); // в системе координат слоя
            g.addColorStop(0, hsl(hue, 62, l + 7));
            g.addColorStop(1, hsl(hue + 32, 66, l - 6));
            c.save();
            c.translate(cx, cy);
            c.rotate(ang);
            // Тень ступенями: две смещённые тёмные копии формы вместо shadowBlur и толстых обводок (они очень медленные).
            // Тень всегда падает вниз по экрану, поэтому сдвиг пересчитан в повёрнутую систему координат.
            const sn = Math.sin(ang), cs = Math.cos(ang);
            c.fillStyle = 'rgba(0,0,0,0.13)';
            c.translate(sn * 11 * u, cs * 11 * u); c.fill(p, 'evenodd');
            c.fillStyle = 'rgba(0,0,0,0.2)';
            c.translate(sn * -6 * u, cs * -6 * u); c.fill(p, 'evenodd');
            c.translate(sn * -5 * u, cs * -5 * u);
            c.fillStyle = g;
            c.fill(p, 'evenodd');
            c.restore();
          }
        }
      };
    },

    seigaiha() {
      let u = 1, R = 70, cols = 0, rows = 0;
      return {
        res: 0.5,
        init(w, h) {
          u = Math.min(w, h) / 700;
          R = 78 * u;
          cols = Math.ceil(w / (2 * R)) + 2;
          rows = Math.ceil(h / (R / 2)) + 3;
        },
        draw(c, w, h, tt) {
          const hue0 = 205 + tt * 4;
          c.fillStyle = hsl(hue0 + 10, 45, 8);
          c.fillRect(0, 0, w, h);
          c.lineWidth = Math.max(1, 1.3 * u);
          c.strokeStyle = 'rgba(255,235,200,0.22)';
          for (let r = 0; r < rows; r++) { // ряды сверху вниз: нижние перекрывают верхние, получается чешуя волн
            const y0 = (r * R) / 2 - R * 0.5, shift = r % 2 ? R : 0;
            for (let q = -1; q < cols; q++) {
              const x = q * 2 * R + shift;
              const y = y0 + Math.sin(tt * 0.6 + q * 0.55 + r * 0.35) * R * 0.05;
              const hue = hue0 + r * 4 + q * 4 + Math.sin(tt * 0.2 + r * 0.2) * 18;
              const vl = 24 + (r / rows) * 14 + 6 * Math.sin(tt * 0.4 + q * 0.9 + r * 0.5);
              const ca = hsl(hue, 58, vl), cb = hsl(hue + 18, 55, vl + 14); // два цвета на круг, а не по одному на кольцо
              for (let ring = 0; ring < 4; ring++) {
                c.fillStyle = ring % 2 ? cb : ca;
                c.beginPath();
                c.arc(x, y, R * (1 - ring * 0.24), 0, 6.2832);
                c.fill();
                c.stroke();
              }
            }
          }
        }
      };
    },

    sakura() {
      let p = [], u = 1;
      const make = (w, h, any) => ({
        x: rnd(-0.1 * w, 1.1 * w), y: any ? rnd(0, h) : rnd(-0.1 * h, 0),
        s: rnd(7, 15) * u, v: rnd(24, 52) * u, sw: rnd(0.4, 1.1), ph: rnd(0, 6.28),
        rot: rnd(0, 6.28), rs: rnd(-1, 1), fl: rnd(0, 6.28), fs: rnd(0.8, 2), tone: rnd(0, 1)
      });
      return {
        res: 1,
        init(w, h) {
          u = Math.min(w, h) / 700;
          p = Array.from({ length: Math.round(w / 16) }, () => make(w, h, true));
        },
        draw(c, w, h, tt, dt) {
          const g = c.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, hsl(230 + Math.sin(tt * 0.05) * 25, 45, 14));
          g.addColorStop(0.6, hsl(300 + Math.sin(tt * 0.04 + 1) * 40, 40, 24));
          g.addColorStop(1, hsl(350 + Math.sin(tt * 0.03 + 2) * 30, 55, 34));
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
          const mx = w * 0.78, my = h * 0.24, mr = h * 0.1;
          const glow = c.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 4);
          glow.addColorStop(0, 'rgba(255,240,200,0.35)');
          glow.addColorStop(1, 'rgba(255,240,200,0)');
          c.fillStyle = glow;
          c.fillRect(0, 0, w, h);
          c.fillStyle = 'rgba(255,246,222,0.95)';
          c.beginPath(); c.arc(mx, my, mr, 0, 6.2832); c.fill();
          for (let i = 0; i < p.length; i++) {
            const f = p[i];
            f.y += f.v * dt;
            f.x += (Math.sin(tt * f.sw + f.ph) * 20 + 14) * u * dt;
            f.rot += f.rs * dt;
            if (f.y > h + 20 || f.x > w + 30) { p[i] = make(w, h, false); continue; }
            const s = f.s, sx = 0.3 + 0.7 * Math.abs(Math.cos(tt * f.fs + f.fl));
            c.save();
            c.translate(f.x, f.y);
            c.rotate(f.rot);
            c.scale(sx, 1);
            c.fillStyle = hsl(340 + f.tone * 18, 72, 76 + f.tone * 14, 0.92);
            c.beginPath();
            c.moveTo(0, -s);
            c.bezierCurveTo(s * 0.95, -s * 0.7, s * 0.8, s * 0.55, s * 0.12, s);
            c.lineTo(0, s * 0.78);
            c.lineTo(-s * 0.12, s);
            c.bezierCurveTo(-s * 0.8, s * 0.55, -s * 0.95, -s * 0.7, 0, -s);
            c.fill();
            c.restore();
          }
        }
      };
    },

    aurora() {
      const cols = ['#00ffa3', '#4d7cff', '#b15cff', '#00d4ff', '#ff5ccf', '#38f2c0'].map(rgb);
      let blobs = [];
      return {
        res: 0.4,
        init(w, h) {
          blobs = cols.map((c, i) => ({
            c, x: rnd(0.2, 0.8) * w, y: rnd(0.2, 0.8) * h,
            r: rnd(0.28, 0.5) * Math.max(w, h), s: rnd(0.06, 0.14), ph: i * 1.7 + rnd(0, 2)
          }));
        },
        draw(c, w, h, tt) {
          c.globalCompositeOperation = 'source-over';
          c.fillStyle = '#060a18';
          c.fillRect(0, 0, w, h);
          c.globalCompositeOperation = 'lighter';
          for (const b of blobs) {
            const x = b.x + Math.cos(tt * b.s + b.ph) * w * 0.28;
            const y = b.y + Math.sin(tt * b.s * 1.3 + b.ph) * h * 0.28;
            const g = c.createRadialGradient(x, y, 0, x, y, b.r);
            g.addColorStop(0, rgba(b.c, 0.5));
            g.addColorStop(1, rgba(b.c, 0));
            c.fillStyle = g;
            c.fillRect(0, 0, w, h);
          }
          c.globalCompositeOperation = 'source-over';
        }
      };
    },

    stars() {
      let s = [], u = 1;
      return {
        res: 1,
        init(w, h) {
          u = Math.min(w, h) / 700;
          s = Array.from({ length: 420 }, () => ({ x: rnd(-1, 1), y: rnd(-1, 1), z: rnd(0.05, 1) }));
        },
        draw(c, w, h, tt, dt) {
          const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
          g.addColorStop(0, '#0b1233');
          g.addColorStop(1, '#02030a');
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
          const k = Math.max(w, h) * 0.18;
          const speed = dt * 0.2;
          c.lineCap = 'round';
          for (const p of s) {
            const oz = p.z;
            p.z -= speed;
            if (p.z <= 0.03) { p.x = rnd(-1, 1); p.y = rnd(-1, 1); p.z = 1; continue; }
            const sx = w / 2 + (p.x / p.z) * k, sy = h / 2 + (p.y / p.z) * k;
            if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) { p.x = rnd(-1, 1); p.y = rnd(-1, 1); p.z = 1; continue; }
            const ox = w / 2 + (p.x / oz) * k, oy = h / 2 + (p.y / oz) * k;
            const a = Math.min(1, (1 - p.z) * 1.1 + 0.1);
            c.strokeStyle = 'rgba(200,220,255,' + a.toFixed(3) + ')';
            c.lineWidth = (1 - p.z) * 2.4 * u + 0.5;
            c.beginPath();
            c.moveTo(ox, oy);
            c.lineTo(sx, sy);
            c.stroke();
          }
        }
      };
    },

    network() {
      let p = [], u = 1;
      return {
        res: 1,
        init(w, h) {
          u = Math.min(w, h) / 700;
          const n = Math.min(140, Math.round((w * h) / (16000 * u * u)));
          p = Array.from({ length: n }, () => ({
            x: rnd(0, w), y: rnd(0, h),
            vx: rnd(-1, 1) * 28 * u, vy: rnd(-1, 1) * 28 * u, r: rnd(1, 2.4) * u
          }));
        },
        draw(c, w, h, tt, dt, m) {
          const g = c.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, '#0f1b3d');
          g.addColorStop(1, '#07060f');
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
          const D = 150 * u, D2 = D * D;
          for (const a of p) {
            a.x += a.vx * dt; a.y += a.vy * dt;
            if (a.x < 0 || a.x > w) a.vx *= -1;
            if (a.y < 0 || a.y > h) a.vy *= -1;
          }
          c.lineWidth = Math.max(1, u);
          for (let i = 0; i < p.length; i++) {
            const a = p[i];
            for (let j = i + 1; j < p.length; j++) {
              const b = p[j];
              const dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
              if (d2 < D2) {
                c.strokeStyle = 'rgba(120,170,255,' + ((1 - Math.sqrt(d2) / D) * 0.55).toFixed(3) + ')';
                c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
              }
            }
            if (m.on) {
              const dx = a.x - m.x, dy = a.y - m.y, d2 = dx * dx + dy * dy, R = D * 1.4;
              if (d2 < R * R) {
                c.strokeStyle = 'rgba(190,150,255,' + ((1 - Math.sqrt(d2) / R) * 0.8).toFixed(3) + ')';
                c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(m.x, m.y); c.stroke();
              }
            }
            c.fillStyle = 'rgba(190,215,255,0.9)';
            c.beginPath(); c.arc(a.x, a.y, a.r, 0, 6.2832); c.fill();
          }
        }
      };
    },

    rain() {
      let d = [], u = 1, flash = 0;
      const make = (w, h, any) => ({
        x: rnd(-0.25 * w, w), y: any ? rnd(0, h) : rnd(-0.2 * h, 0),
        l: rnd(12, 28) * u, v: rnd(700, 1100) * u, a: rnd(0.15, 0.5)
      });
      return {
        res: 1,
        init(w, h) {
          u = Math.min(w, h) / 700;
          d = Array.from({ length: Math.round(w / 5) }, () => make(w, h, true));
        },
        draw(c, w, h, tt, dt) {
          const g = c.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, '#0e131b');
          g.addColorStop(1, '#1d2a38');
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
          const slant = 0.25;
          c.lineWidth = Math.max(1, 1.2 * u);
          c.lineCap = 'round';
          for (let i = 0; i < d.length; i++) {
            const r = d[i];
            r.y += r.v * dt; r.x += r.v * dt * slant;
            if (r.y > h || r.x > w + 40) { d[i] = make(w, h, false); continue; }
            c.strokeStyle = 'rgba(170,200,230,' + r.a.toFixed(2) + ')';
            c.beginPath(); c.moveTo(r.x, r.y); c.lineTo(r.x - r.l * slant, r.y - r.l); c.stroke();
          }
          if (Math.random() < dt * 0.1) flash = 1;
          if (flash > 0.01) {
            c.fillStyle = 'rgba(210,225,255,' + (flash * 0.16).toFixed(3) + ')';
            c.fillRect(0, 0, w, h);
            flash *= Math.pow(0.9, dt * 60);
          }
        }
      };
    },

    matrix() {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789<>{}[]/\\|+=*#$%&';
      let cols = [], fs = 16, acc = 0, fresh = true;
      return {
        res: 1,
        init(w, h) {
          fs = Math.max(12, Math.round((16 * Math.min(w, h)) / 700));
          cols = Array.from({ length: Math.ceil(w / fs) }, () => Math.floor(rnd(-h / fs, 0)));
          fresh = true;
        },
        draw(c, w, h, tt, dt) {
          if (fresh) { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); fresh = false; }
          acc += dt;
          if (acc < 0.055) return; // холст сохраняет прошлый кадр, перерисовываем шагами
          acc = 0;
          c.fillStyle = 'rgba(0,8,0,0.13)';
          c.fillRect(0, 0, w, h);
          c.font = fs + 'px monospace';
          for (let i = 0; i < cols.length; i++) {
            const y = cols[i] * fs;
            const ch = chars[Math.floor(Math.random() * chars.length)];
            if (y > 0) {
              c.fillStyle = 'rgba(0,255,100,0.9)';
              c.fillText(ch, i * fs, y);
              c.fillStyle = 'rgba(215,255,225,0.95)';
              c.fillText(chars[Math.floor(Math.random() * chars.length)], i * fs, y + fs);
            }
            cols[i]++;
            if (cols[i] * fs > h && Math.random() > 0.975) cols[i] = 0;
          }
        }
      };
    },

    waves() {
      const layers = ['#5a2a7a', '#3d2169', '#2a1a55', '#1b1242', '#0e0a2b'];
      let u = 1;
      return {
        res: 0.6,
        init(w, h) { u = Math.min(w, h) / 700; },
        draw(c, w, h, tt) {
          const sky = c.createLinearGradient(0, 0, 0, h * 0.65);
          sky.addColorStop(0, '#1a1245');
          sky.addColorStop(0.55, '#7a2f8f');
          sky.addColorStop(1, '#ff7a6b');
          c.fillStyle = sky;
          c.fillRect(0, 0, w, h);
          const sx = w * 0.5, sy = h * 0.55, sr = h * 0.13;
          const sun = c.createRadialGradient(sx, sy, 0, sx, sy, sr * 2.2);
          sun.addColorStop(0, 'rgba(255,240,170,1)');
          sun.addColorStop(0.45, 'rgba(255,150,130,0.9)');
          sun.addColorStop(1, 'rgba(255,120,120,0)');
          c.fillStyle = sun;
          c.fillRect(0, 0, w, h);
          for (let l = 0; l < layers.length; l++) {
            const base = h * (0.62 + l * 0.085);
            const amp = (12 + l * 9) * u;
            c.fillStyle = layers[l];
            c.beginPath();
            c.moveTo(0, h);
            for (let x = 0; x <= w + 6; x += 6) {
              const y = base + Math.sin(x * 0.006 * (1 + l * 0.15) + tt * (0.5 + l * 0.22) + l) * amp
                + Math.sin(x * 0.013 - tt * (0.35 + l * 0.1)) * amp * 0.45;
              c.lineTo(x, y);
            }
            c.lineTo(w, h);
            c.closePath();
            c.fill();
          }
        }
      };
    },

    fireflies() {
      let f = [], u = 1;
      return {
        res: 1,
        init(w, h) {
          u = Math.min(w, h) / 700;
          f = Array.from({ length: 70 }, () => ({
            x: rnd(0, w), y: rnd(0, h), ax: rnd(20, 90) * u, ay: rnd(15, 60) * u,
            sp: rnd(0.2, 0.7), ph: rnd(0, 6.28), r: rnd(2.5, 6) * u
          }));
        },
        draw(c, w, h, tt) {
          const g = c.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, '#03100c');
          g.addColorStop(1, '#0b2219');
          c.globalCompositeOperation = 'source-over';
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
          c.globalCompositeOperation = 'lighter';
          for (const p of f) {
            const x = p.x + Math.sin(tt * p.sp + p.ph) * p.ax;
            const y = p.y + Math.cos(tt * p.sp * 0.8 + p.ph * 2) * p.ay;
            const a = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(tt * 1.6 + p.ph * 3));
            const R = p.r * 6;
            const gr = c.createRadialGradient(x, y, 0, x, y, R);
            gr.addColorStop(0, 'rgba(210,255,140,' + a.toFixed(3) + ')');
            gr.addColorStop(0.25, 'rgba(160,255,100,' + (a * 0.35).toFixed(3) + ')');
            gr.addColorStop(1, 'rgba(120,255,80,0)');
            c.fillStyle = gr;
            c.fillRect(x - R, y - R, R * 2, R * 2);
          }
          c.globalCompositeOperation = 'source-over';
        }
      };
    },

    snow() {
      let f = [], u = 1;
      return {
        res: 1,
        init(w, h) {
          u = Math.min(w, h) / 700;
          f = Array.from({ length: Math.round(w / 5) }, () => {
            const r = rnd(0.8, 3.2);
            return { x: rnd(0, w), y: rnd(0, h), r: r * u, v: (25 + r * 14) * u, sw: rnd(0.5, 1.5), ph: rnd(0, 6.28), a: 0.4 + r / 6 };
          });
        },
        draw(c, w, h, tt, dt) {
          const g = c.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, '#080d2a');
          g.addColorStop(1, '#1b2a55');
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
          for (const s of f) {
            s.y += s.v * dt;
            s.x += Math.sin(tt * s.sw + s.ph) * 18 * u * dt;
            if (s.y > h + 6) { s.y = -6; s.x = rnd(0, w); }
            if (s.x > w + 6) s.x = -6; else if (s.x < -6) s.x = w + 6;
            c.fillStyle = 'rgba(255,255,255,' + s.a.toFixed(2) + ')';
            c.beginPath(); c.arc(s.x, s.y, s.r, 0, 6.2832); c.fill();
          }
        }
      };
    }
  };

  const LIST = [
    { id: 'papercut',  name: 'Резная бумага',      grad: 'conic-gradient(from 0deg,#c93a2b,#6a3fa0,#2a5fa8,#c93a2b)' },
    { id: 'seigaiha',  name: 'Чешуя волн',   grad: 'radial-gradient(circle at 50% 120%,#c9a45c 0 20%,#2a5fa8 21% 40%,#1b2f6b 41% 60%,#0d1630 61%)' },
    { id: 'sakura',    name: 'Сакура и луна',      grad: 'radial-gradient(circle at 75% 25%,#fff6de 0 9%,transparent 10%),linear-gradient(#1d1a45,#8a3a70 60%,#c4506a)' },
    { id: 'none',      name: 'Без обоев',          grad: '#202124' },
    { id: 'aurora',    name: 'Северное сияние',    grad: 'linear-gradient(135deg,#00ffa3,#4d7cff 50%,#b15cff)' },
    { id: 'stars',     name: 'Полёт сквозь звёзды',grad: 'radial-gradient(circle,#27348a,#02030a 70%)' },
    { id: 'network',   name: 'Сеть частиц',        grad: 'linear-gradient(135deg,#1b2f6b,#07060f)' },
    { id: 'rain',      name: 'Дождь',              grad: 'linear-gradient(#0e131b,#2a3d52)' },
    { id: 'matrix',    name: 'Матрица',            grad: 'linear-gradient(#000,#043b1c)' },
    { id: 'waves',     name: 'Закат и волны',      grad: 'linear-gradient(#1a1245,#ff7a6b 60%,#2a1a55 61%)' },
    { id: 'fireflies', name: 'Светлячки',          grad: 'radial-gradient(circle at 60% 40%,#8aff5e 0,#0b2219 35%)' },
    { id: 'snow',      name: 'Снегопад',           grad: 'linear-gradient(#080d2a,#2c4a8a)' },
    { id: 'custom',    name: 'Свой файл…',         grad: 'repeating-linear-gradient(45deg,#3c4043,#3c4043 8px,#2f3134 8px,#2f3134 16px)' }
  ];

  /* ---------- Хранение своего файла: общее хранилище IDB (idb.js) ---------- */
  const idbPut = (blob) => IDB.put('wp', 'custom', blob);
  const idbGet = () => IDB.get('wp', 'custom');

  /* ---------- Цикл отрисовки ---------- */
  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    const minGap = fpsCap ? 1000 / fpsCap : 0;
    if (now - last < minGap - 1) return;
    const iv = now - last;
    const dt = Math.min(iv / 1000, 0.1);
    last = now;
    t += dt;
    if (cur) {
      const t0 = performance.now();
      cur.draw(ctx, W, H, t, dt, mouse);
      drawMs = drawMs * 0.9 + (performance.now() - t0) * 0.1;
    }
    // Автоподстройка: если кадры идут заметно реже нужного, понижаем разрешение обоев (до 35% от исходного)
    fAcc += iv; fCnt++;
    if (fCnt >= 40) {
      const target = 1000 / (fpsCap || 60);
      if (fAcc / fCnt > target * 1.5 && scaleMul > 0.4) { scaleMul *= 0.75; W = H = 0; resize(); }
      fAcc = 0; fCnt = 0;
    }
  }

  function update() {
    const active = visible && !document.hidden;
    if (kind === 'canvas' && active) {
      if (!running) { running = true; fAcc = 0; fCnt = 0; last = performance.now(); raf = requestAnimationFrame(loop); }
    } else {
      running = false;
      cancelAnimationFrame(raf);
    }
    if (kind === 'media' && !video.hidden) {
      if (active) video.play().catch(() => {}); else video.pause();
    }
  }

  function resize() {
    const r = home.getBoundingClientRect();
    if (!r.width || !r.height || !cur) return;
    // Плотность пикселей экрана не учитываем: обои мягкие, а на 4K-мониторах иначе рисовалось бы в разы больше точек
    const k = (cur.res || 1) * scaleMul;
    const w = Math.max(2, Math.round(r.width * k));
    const h = Math.max(2, Math.round(r.height * k));
    if (w === W && h === H) return;
    W = w; H = h;
    canvas.width = w; canvas.height = h;
    cur.init(W, H);
  }

  function stopMedia() {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.hidden = true;
    img.removeAttribute('src');
    img.hidden = true;
    if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = ''; }
  }

  function showMedia(blob) {
    stopMedia();
    cur = null;
    kind = 'media';
    canvas.hidden = true;
    objUrl = URL.createObjectURL(blob);
    if ((blob.type || '').startsWith('video/')) {
      video.src = objUrl;
      video.hidden = false;
    } else {
      img.src = objUrl;
      img.hidden = false;
    }
    update();
  }

  /* ---------- Публичное API ---------- */
  // Возвращает применённый id; null — если просили свой файл, а его ещё нет
  async function apply(id) {
    if (id === 'custom') {
      let blob = customBlob;
      if (!blob) { try { blob = await idbGet(); } catch { blob = null; } }
      if (!blob) return null;
      customBlob = blob;
      showMedia(blob);
      return 'custom';
    }
    stopMedia();
    if (PRESETS[id]) {
      kind = 'canvas';
      scaleMul = 1;
      cur = PRESETS[id]();
      canvas.hidden = false;
      W = H = 0;
      t = 0;
      resize();
      update();
      return id;
    }
    kind = 'none';
    cur = null;
    canvas.hidden = true;
    update();
    return 'none';
  }

  async function setCustom(file) {
    customBlob = file;
    await idbPut(file);
    return apply('custom');
  }

  function setVisible(v) { visible = !!v; if (visible) resize(); update(); }
  function setFps(n) { fpsCap = n || 0; }

  home.addEventListener('mousemove', (e) => {
    const r = home.getBoundingClientRect();
    if (!r.width || !W) return;
    mouse.x = ((e.clientX - r.left) * W) / r.width;
    mouse.y = ((e.clientY - r.top) * H) / r.height;
    mouse.on = true;
  });
  home.addEventListener('mouseleave', () => { mouse.on = false; });
  document.addEventListener('visibilitychange', update);
  if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(home);
  else window.addEventListener('resize', resize);
  video.addEventListener('error', () => { if (WP.onMediaError) WP.onMediaError(); });

  return { list: LIST, apply, setCustom, setVisible, setFps, stats: () => ({ scale: Number(scaleMul.toFixed(2)), W, H, drawMs: Number(drawMs.toFixed(1)) }), onMediaError: null };
})();
