/*!
 * 新年烟花 · New Year Fireworks  v1.0.0
 * 纯 Canvas 实现，零依赖，可直接嵌入任意网页
 *
 * ── 最简用法 ──
 *   <script src="new-year-fireworks.js"></script>
 *
 * ── 带配置 ──
 *   <script src="new-year-fireworks.js"
 *           data-texts="2026,新年快乐"
 *           data-interval="400,1100"
 *           data-max-particles="900"
 *           data-click="false"
 *           data-z-index="99999"></script>
 *
 * ── 手动控制 ──
 *   <script src="new-year-fireworks.js" data-auto="false"></script>
 *   <script>
 *     NewYearFireworks.start({ texts: ['2026'] });
 *     NewYearFireworks.burst(innerWidth / 2, innerHeight / 3);
 *     NewYearFireworks.stop();
 *   </script>
 */
(function (window, document) {
  'use strict';

  if (window.NewYearFireworks) return;

  var VERSION = '1.0.0';
  var TAU = Math.PI * 2;
  var raf = window.requestAnimationFrame || function (fn) { return window.setTimeout(function () { fn(Date.now()); }, 16); };
  var caf = window.cancelAnimationFrame || window.clearTimeout;

  var FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Helvetica Neue",Arial,sans-serif';

  /* 调色板：香槟金 / 中国红 / 玫粉 / 冰蓝 / 罗兰紫 / 薄荷绿 / 暖橙 / 皓白 */
  var PALETTE = [
    [255, 206, 100],
    [255, 74, 86],
    [255, 130, 188],
    [104, 226, 255],
    [188, 148, 255],
    [130, 255, 186],
    [255, 152, 76],
    [255, 255, 255]
  ];

  var TYPES = ['sphere', 'sphere', 'sphere', 'ring', 'ring', 'willow', 'heart', 'double', 'crackle'];

  var DEFAULTS = {
    zIndex: 99999,          // 图层层级
    auto: true,             // 是否自动连发
    interval: [380, 1100],  // 两发之间的随机间隔(ms)
    maxParticles: 1000,     // 粒子上限，性能较弱可调小
    texts: ['2026', '新年快乐', 'HAPPY NEW YEAR'],
    textChance: 0.22,       // 文字烟花的出现概率
    clickBurst: true,       // 点击/触摸处放一朵
    gravity: 0.032,         // 粒子重力
    trailFade: 0.2,        // 拖尾长度（越小越长）
    duration: 0,            // 自动停止时长(ms)，0 为常驻
    container: null         // 挂载容器，默认 document.body
  };

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function rint(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function rgb(c) { return c[0] + ',' + c[1] + ',' + c[2]; }
  function extend(t, s) {
    for (var k in s) { if (Object.prototype.hasOwnProperty.call(s, k)) t[k] = s[k]; }
    return t;
  }

  /* 按位置在色带上取色，用来做文字烟花的渐变色 */
  var TEXT_GRAD = [[255, 214, 118], [255, 112, 92], [255, 146, 208], [140, 226, 255]];
  function gradColor(t) {
    var n = TEXT_GRAD.length - 1;
    var x = clamp(t, 0, 1) * n;
    var i0 = Math.min(n - 1, Math.floor(x));
    var f = x - i0;
    var a = TEXT_GRAD[i0], b = TEXT_GRAD[i0 + 1];
    return Math.round(a[0] + (b[0] - a[0]) * f) + ','
      + Math.round(a[1] + (b[1] - a[1]) * f) + ','
      + Math.round(a[2] + (b[2] - a[2]) * f);
  }

  /* ---------- 文字取点：把文字栅格化成粒子坐标 ---------- */
  var _tc = document.createElement('canvas');
  function sampleText(text, maxPts) {
    var ctx = _tc.getContext('2d');
    var fs = 96;
    var font = '900 ' + fs + 'px ' + FONT;
    ctx.font = font;
    var mw = Math.ceil(ctx.measureText(text).width) || fs * text.length;
    var cw = mw + 28;
    var ch = Math.ceil(fs * 1.45);
    _tc.width = cw;
    _tc.height = ch;

    ctx = _tc.getContext('2d');
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(text, cw / 2, ch / 2);

    var data;
    try { data = ctx.getImageData(0, 0, cw, ch).data; }
    catch (e) { return { points: [], width: cw, height: ch }; }

    var pts = [];
    var step = 2;
    for (var y = 0; y < ch; y += step) {
      for (var x = 0; x < cw; x += step) {
        if (data[(y * cw + x) * 4 + 3] > 120) pts.push([x - cw / 2, y - ch / 2]);
      }
    }
    for (var i = pts.length - 1; i > 0; i--) {
      var j = (Math.random() * (i + 1)) | 0;
      var tmp = pts[i]; pts[i] = pts[j]; pts[j] = tmp;
    }
    if (pts.length > maxPts) pts.length = maxPts;
    return { points: pts, width: cw, height: ch };
  }

  /* ---------- 主控制器 ---------- */
  function FX(options) {
    var self = this;
    this.o = extend(extend({}, DEFAULTS), options || {});

    if (typeof this.o.texts === 'string') this.o.texts = this.o.texts.split(',');
    if (!this.o.texts) this.o.texts = [];
    if (typeof this.o.interval === 'number') this.o.interval = [this.o.interval, this.o.interval];

    var cv = this.canvas = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;'
      + 'pointer-events:none;display:block;opacity:0;'
      + 'transition:opacity .6s ease;-webkit-transition:opacity .6s ease;'
      + 'z-index:' + this.o.zIndex + ';';
    (this.o.container || document.body || document.documentElement).appendChild(cv);
    this.ctx = cv.getContext('2d');

    this.parts = [];
    this.rockets = [];
    this.flashes = [];
    this.w = 0;
    this.h = 0;
    this.running = false;
    this._sinceText = 9;

    this._loop = function (t) { self.frame(t); };
    this._resize = function () { self.resize(); };
    this._click = function (e) {
      if (e.button && e.button !== 0) return;
      var t = e.target;
      if (t && t.closest && t.closest('[data-no-firework]')) return;
      self.burst(e.clientX, e.clientY);
    };

    this.resize();
  }

  FX.prototype.resize = function () {
    var w = window.innerWidth || document.documentElement.clientWidth || 360;
    var h = window.innerHeight || document.documentElement.clientHeight || 640;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
  };

  /* ---------- 发射 ---------- */
  FX.prototype.launch = function (x, y, forcedType) {
    var o = this.o;
    var type = forcedType;
    var text = null;

    if (!type) {
      if (o.texts.length && Math.random() < o.textChance && this._sinceText >= 2) {
        type = 'text';
        text = pick(o.texts);
        this._sinceText = 0;
      } else {
        type = pick(TYPES);
        this._sinceText++;
      }
    } else if (type === 'text') {
      text = pick(o.texts) || '2026';
    }

    var base = Math.random() < 0.32 ? [255, 206, 100] : pick(PALETTE);
    var col = rgb(base);

    if (x == null || y == null) {
      var ty = (type === 'text')
        ? rnd(this.h * 0.20, this.h * 0.32)
        : rnd(this.h * 0.10, this.h * 0.40);
      var startY = this.h + 6;
      var gap = Math.max(80, startY - ty);
      this.rockets.push({
        x: rnd(this.w * 0.15, this.w * 0.85),
        y: startY,
        vx: rnd(-0.55, 0.55),
        vy: -Math.sqrt(2 * 0.2 * gap),
        ty: ty,
        col: col,
        type: type,
        text: text
      });
    } else {
      this.explode({
        x: clamp(x, 12, this.w - 12),
        y: clamp(y, this.h * 0.08, this.h * 0.92),
        col: col,
        type: (type === 'text' || !type) ? 'sphere' : type,
        flash: 64
      });
    }
  };

  FX.prototype.burst = function (x, y, type) {
    if (!this.running) this.start();
    this.launch(x, y, type);
    return this;
  };

  /* ---------- 粒子工厂 ---------- */
  FX.prototype.add = function (p) {
    if (this.parts.length >= this.o.maxParticles) return;
    if (p.age == null) p.age = 0;
    this.parts.push(p);
  };

  FX.prototype.particle = function (x, y, vx, vy, col, extra) {
    var o = this.o;
    var p = {
      x: x, y: y, vx: vx, vy: vy,
      age: 0, life: 1, decay: rnd(0.010, 0.021),
      g: o.gravity, f: 0.982,
      size: rnd(1.3, 2.6),
      col: col,
      tw: Math.random() < 0.28,
      ph: rnd(0, TAU)
    };
    if (extra) extend(p, extra);
    this.add(p);
  };

  /* ---------- 绽放 ---------- */
  FX.prototype.explode = function (r) {
    var o = this.o, w = this.w, h = this.h;
    var cx = clamp(r.x, 10, w - 10);
    var cy = clamp(r.y, 26, h - 26);
    var type = r.type || 'sphere';
    var col = r.col || '255,206,100';
    var i, n, ang, sp, m;
    var base = clamp(Math.min(w, h) * 0.0105, 4.8, 9.2);

    this.flashes.push({ x: cx, y: cy, r: r.flash || rnd(66, 94), life: 1, decay: 0.042, col: col });

    /* 文字烟花 */
    if (type === 'text') {
      var txt = r.text || (o.texts[0] || '2026');
      var info = sampleText(txt, Math.floor(Math.min(820, o.maxParticles * 0.8)));
      var targetW = Math.min(w * 0.68, 680);
      var scale = info.width ? targetW / info.width : 0;
      if (info.points.length > 4 && scale >= 0.5) {
        var halfH = info.height * scale / 2;
        var top = h * 0.06 + halfH;
        var bottom = h * 0.94 - halfH;
        var cyTxt = (top < bottom) ? clamp(cy, top, bottom) : cy;
        for (i = 0; i < info.points.length; i++) {
          var pt = info.points[i];
          this.add({
            shape: true,
            sx: cx, sy: cy, x: cx, y: cy, vx: 0, vy: 0,
            tx: cx + pt[0] * scale,
            ty: cyTxt + pt[1] * scale,
            dur: rnd(0.82, 1.05),
            hold: rint(40, 62),
            age: 0, life: 1, decay: 0.02,
            g: 0.028, f: 0.98,
            size: rnd(2.0, 2.8),
            col: Math.random() < 0.14 ? '255,252,228' : gradColor((pt[0] / info.width) + 0.5),
            tw: Math.random() < 0.16,
            ph: rnd(0, TAU)
          });
        }
        for (i = 0; i < 44; i++) {
          ang = Math.random() * TAU;
          sp = rnd(2.0, 5.4);
          this.particle(cx, cy, Math.cos(ang) * sp, Math.sin(ang) * sp, '255,232,170', {
            tw: true, size: rnd(1.1, 2.0), decay: rnd(0.013, 0.024)
          });
        }
        return;
      }
      type = 'sphere';
    }

    /* 球形散射 */
    if (type === 'sphere') {
      n = rint(88, 124);
      sp = base * rnd(0.95, 1.25);
      for (i = 0; i < n; i++) {
        ang = Math.random() * TAU;
        m = sp * (0.42 + 0.58 * Math.sqrt(Math.random()));
        this.particle(cx, cy, Math.cos(ang) * m, Math.sin(ang) * m,
          Math.random() < 0.16 ? '255,255,240' : col,
          { size: rnd(1.3, 2.9), decay: rnd(0.009, 0.019) });
      }
    }

    /* 环形 */
    else if (type === 'ring') {
      n = rint(64, 88);
      sp = base * rnd(0.92, 1.18);
      for (i = 0; i < n; i++) {
        ang = (i / n) * TAU + rnd(-0.035, 0.035);
        m = sp * rnd(0.94, 1.05);
        this.particle(cx, cy, Math.cos(ang) * m, Math.sin(ang) * m,
          Math.random() < 0.12 ? '255,255,245' : col,
          { size: rnd(1.4, 2.8), decay: rnd(0.010, 0.018), f: 0.968 });
      }
    }

    /* 垂柳 */
    else if (type === 'willow') {
      n = rint(52, 76);
      sp = rnd(1.4, 3.8);
      for (i = 0; i < n; i++) {
        ang = Math.random() * TAU;
        m = sp * rnd(0.5, 1.1);
        this.particle(cx, cy, Math.cos(ang) * m, Math.sin(ang) * m - 0.4,
          Math.random() < 0.55 ? '255,206,110' : col,
          { size: rnd(1.5, 2.8), decay: rnd(0.0040, 0.0062), g: 0.048, f: 0.995 });
      }
    }

    /* 心形 */
    else if (type === 'heart') {
      n = rint(58, 78);
      sp = base * rnd(0.96, 1.12);
      for (i = 0; i < n; i++) {
        var t = (i / n) * TAU;
        var hx = 16 * Math.pow(Math.sin(t), 3);
        var hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        var len = Math.sqrt(hx * hx + hy * hy) || 1;
        m = sp * rnd(0.96, 1.04);
        this.particle(cx, cy, hx / len * m, hy / len * m,
          Math.random() < 0.3 ? '255,130,188' : col,
          { size: rnd(1.4, 2.7), decay: rnd(0.010, 0.018) });
      }
    }

    /* 双层光环 */
    else if (type === 'double') {
      n = rint(46, 62);
      for (i = 0; i < n; i++) {
        ang = (i / n) * TAU + rnd(-0.03, 0.03);
        m = base * 1.18 * rnd(0.95, 1.04);
        this.particle(cx, cy, Math.cos(ang) * m, Math.sin(ang) * m, col,
          { size: rnd(1.3, 2.6), decay: rnd(0.011, 0.018) });
      }
      var n2 = rint(26, 38);
      for (i = 0; i < n2; i++) {
        ang = (i / n2) * TAU + rnd(-0.06, 0.06) + 0.1;
        m = base * 0.64 * rnd(0.92, 1.06);
        this.particle(cx, cy, Math.cos(ang) * m, Math.sin(ang) * m, '255,246,205',
          { size: rnd(1.2, 2.2), decay: rnd(0.012, 0.020) });
      }
    }

    /* 银冠爆裂 */
    else {
      n = rint(62, 86);
      for (i = 0; i < n; i++) {
        ang = Math.random() * TAU;
        m = base * rnd(0.42, 1.0);
        this.particle(cx, cy, Math.cos(ang) * m, Math.sin(ang) * m,
          Math.random() < 0.4 ? '255,255,230' : col,
          { size: rnd(1.0, 2.2), decay: rnd(0.013, 0.023), tw: true });
      }
    }

    /* 几颗高亮核心，增加层次 */
    var core = rint(8, 14);
    for (i = 0; i < core; i++) {
      ang = Math.random() * TAU;
      m = rnd(0.6, 2.4);
      this.particle(cx, cy, Math.cos(ang) * m, Math.sin(ang) * m, '255,255,255', {
        size: rnd(2.6, 4.2), decay: rnd(0.018, 0.030), tw: false
      });
    }
  };

  /* ---------- 更新 ---------- */
  FX.prototype.stepRockets = function (k) {
    var rk = this.rockets;
    for (var i = rk.length - 1; i >= 0; i--) {
      var q = rk[i];
      var px = q.x;
      var py = q.y;
      q.vy += 0.2 * k;
      q.x += q.vx * k;
      q.y += q.vy * k;

      /* 沿本帧轨迹均匀补点，尾焰才连成一条火线 */
      var spd = Math.sqrt((q.x - px) * (q.x - px) + (q.y - py) * (q.y - py));
      var trail = Math.max(2, Math.min(8, Math.round(spd / 3)));
      for (var t = 0; t < trail; t++) {
        var f2 = trail > 1 ? t / (trail - 1) : 1;
        this.add({
          x: px + (q.x - px) * f2 + rnd(-2.2, 2.2),
          y: py + (q.y - py) * f2 + rnd(-1.6, 1.6),
          vx: rnd(-0.8, 0.8) - q.vx * 0.25,
          vy: rnd(0.5, 2.6),
          age: 0, life: 0.92, decay: rnd(0.085, 0.135),
          g: 0.014, f: 0.93,
          size: rnd(0.7, 1.7),
          col: Math.random() < 0.55 ? '255,188,98' : '255,230,176',
          tw: false, ph: 0
        });
      }

      if (q.y <= q.ty || q.vy >= -0.4) {
        this.explode(q);
        rk.splice(i, 1);
      }
    }
  };

  FX.prototype.stepParticles = function (k) {
    var p = this.parts, h = this.h;
    for (var i = p.length - 1; i >= 0; i--) {
      var q = p[i];
      q.age += k;

      if (q.shape) {
        var pr = q.age / q.dur;
        if (pr >= 1) {
          q.x = q.tx;
          q.y = q.ty;
          q.hold -= k;
          if (q.hold <= 0) {
            q.shape = false;
            q.vx = rnd(-0.34, 0.34);
            q.vy = rnd(0.04, 0.42);
            q.g = 0.022;
            q.f = 0.985;
            q.life = 1;
            q.decay = rnd(0.0085, 0.017);
          }
        } else {
          var e = 1 - Math.pow(1 - pr, 3);
          q.x = q.sx + (q.tx - q.sx) * e;
          q.y = q.sy + (q.ty - q.sy) * e;
        }
      } else {
        q.vy += q.g * k;
        var fr = 1 - (1 - q.f) * k;
        q.vx *= fr;
        q.vy *= fr;
        q.x += q.vx * k;
        q.y += q.vy * k;
        q.life -= q.decay * k;
        if (q.life <= 0 || q.y > h + 90) p.splice(i, 1);
      }
    }
  };

  /* ---------- 绘制 ---------- */
  FX.prototype.render = function () {
    var ctx = this.ctx, w = this.w, h = this.h, i;
    var o = this.o;

    /* 半透明擦除 -> 形成拖尾，同时保持画布透明可叠加 */
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,' + o.trailFade + ')';
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'lighter';

    /* 爆炸瞬间的光晕 */
    for (i = this.flashes.length - 1; i >= 0; i--) {
      var f = this.flashes[i];
      f.life -= f.decay;
      f.r *= 1.008;
      if (f.life <= 0) { this.flashes.splice(i, 1); continue; }
      var gd = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      gd.addColorStop(0, 'rgba(255,255,255,' + (f.life * 0.6).toFixed(3) + ')');
      gd.addColorStop(0.28, 'rgba(' + f.col + ',' + (f.life * 0.3).toFixed(3) + ')');
      gd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gd;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, TAU);
      ctx.fill();
    }

    /* 火箭弹头 */
    for (i = 0; i < this.rockets.length; i++) {
      var rk = this.rockets[i];
      ctx.fillStyle = 'rgba(255,252,236,0.95)';
      ctx.beginPath();
      ctx.arc(rk.x, rk.y, 2.1, 0, TAU);
      ctx.fill();
    }

    /* 粒子 */
    var p = this.parts;
    for (i = 0; i < p.length; i++) {
      var q = p[i];
      var a = q.life;
      if (a <= 0.03) continue;
      if (q.tw) {
        a *= 0.55 + 0.45 * Math.sin(q.ph + q.age * 0.55);
        if (a <= 0.03) continue;
      }

      if (q.shape) {
        var sq = q.size;
        if (a > 0.3) {
          ctx.fillStyle = 'rgba(' + q.col + ',' + (a * 0.14).toFixed(3) + ')';
          ctx.fillRect(q.x - sq * 1.3, q.y - sq * 1.3, sq * 2.6, sq * 2.6);
        }
        ctx.fillStyle = 'rgba(' + q.col + ',' + a.toFixed(3) + ')';
        ctx.fillRect(q.x - sq * 0.5, q.y - sq * 0.5, sq, sq);
      } else {
        var tx1 = q.x - q.vx * 1.32;
        var ty1 = q.y - q.vy * 1.32;
        if (a > 0.34) {
          ctx.strokeStyle = 'rgba(' + q.col + ',' + (a * 0.15).toFixed(3) + ')';
          ctx.lineWidth = q.size * 3.4;
          ctx.beginPath();
          ctx.moveTo(tx1, ty1);
          ctx.lineTo(q.x, q.y);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(' + q.col + ',' + a.toFixed(3) + ')';
        ctx.lineWidth = q.size;
        ctx.beginPath();
        ctx.moveTo(tx1, ty1);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
    }
  };

  /* ---------- 主循环 ---------- */
  FX.prototype.frame = function (t) {
    if (!this.running) return;
    this._id = raf(this._loop);

    var now = (typeof t === 'number') ? t : Date.now();
    var dt = this._last ? now - this._last : 16;
    this._last = now;
    if (dt < 0) dt = 16;
    if (dt > 64) dt = 64;
    var k = dt / 16.667;

    this.stepRockets(k);
    this.stepParticles(k);
    this.render();

    /* 排片 */
    if (this.o.auto) {
      this._acc += dt;
      if (this._acc >= this._next) {
        this._acc = 0;
        this._next = rnd(this.o.interval[0], this.o.interval[1]);
        this.launch();
        if (Math.random() < 0.2) this.launch();
      }
    }
    if (this.o.duration > 0) {
      this._elapsed += dt;
      if (this._elapsed >= this.o.duration) this.stop();
    }
  };

  /* ---------- 开关 ---------- */
  FX.prototype.start = function () {
    if (this.running) return this;
    this.running = true;
    this._last = 0;
    this._acc = 0;
    this._elapsed = 0;
    this._next = 180;
    this.resize();
    this.canvas.style.opacity = '1';
    window.addEventListener('resize', this._resize);
    if (this.o.clickBurst) document.addEventListener('pointerdown', this._click, true);
    this._id = raf(this._loop);
    return this;
  };

  FX.prototype.stop = function () {
    if (!this.running) return this;
    var self = this;
    this.running = false;
    if (this._id) { caf(this._id); this._id = null; }
    window.removeEventListener('resize', this._resize);
    document.removeEventListener('pointerdown', this._click, true);
    this.canvas.style.opacity = '0';
    window.setTimeout(function () {
      if (self.running) return;
      self.parts.length = 0;
      self.rockets.length = 0;
      self.flashes.length = 0;
      self.ctx.clearRect(0, 0, self.w, self.h);
    }, 640);
    return this;
  };

  FX.prototype.toggle = function () {
    if (this.running) { this.stop(); return false; }
    this.start();
    return true;
  };

  FX.prototype.destroy = function () {
    this.stop();
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
  };

  /* ---------- 对外 API ---------- */
  var inst = null;
  function instance(opts) {
    if (!inst) inst = new FX(opts);
    return inst;
  }

  var API = {
    version: VERSION,
    start: function (opts) { return instance(opts).start(); },
    stop: function () { if (inst) inst.stop(); return API; },
    toggle: function (opts) { return instance(opts).toggle(); },
    burst: function (x, y, type) { if (inst) inst.burst(x, y, type); return API; },
    launch: function () { if (inst) inst.launch(); return API; },
    instance: function () { return inst; }
  };
  try {
    Object.defineProperty(API, 'running', { get: function () { return !!inst && inst.running; } });
  } catch (e) { /* ignore */ }

  window.NewYearFireworks = API;

  /* ---------- 自动初始化 ---------- */
  /* 脚本执行时立刻记住自己，避免 DOMContentLoaded 时 currentScript 为空 */
  var SELF = (function () {
    if (document.currentScript) return document.currentScript;
    var all = document.getElementsByTagName('script');
    var i, el;
    for (i = all.length - 1; i >= 0; i--) {
      el = all[i];
      if (el.src && /new-year-fireworks(\.min)?\.js/.test(el.src)) return el;
    }
    for (i = all.length - 1; i >= 0; i--) {
      el = all[i];
      if (el.getAttribute && el.getAttribute('data-auto') !== null) return el;
    }
    return null;
  })();

  function autoBoot() {
    var s = SELF;
    if (s && s.getAttribute('data-auto') === 'false') return;

    var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (mq && mq.matches && !(s && s.getAttribute('data-reduced-motion') === 'allow')) return;

    var opts = { auto: true };
    if (s) {
      var z = s.getAttribute('data-z-index');
      if (z) opts.zIndex = parseInt(z, 10) || DEFAULTS.zIndex;

      var tx = s.getAttribute('data-texts');
      if (tx) opts.texts = tx.split(',');

      if (s.getAttribute('data-click') === 'false') opts.clickBurst = false;

      var mp = s.getAttribute('data-max-particles');
      if (mp) opts.maxParticles = parseInt(mp, 10) || DEFAULTS.maxParticles;

      var iv = s.getAttribute('data-interval');
      if (iv) {
        var seg = iv.split(',');
        if (seg.length === 2) opts.interval = [parseFloat(seg[0]) || 400, parseFloat(seg[1]) || 1100];
      }

      var tc = s.getAttribute('data-text-chance');
      if (tc) opts.textChance = parseFloat(tc) || 0;

      var dur = s.getAttribute('data-duration');
      if (dur) opts.duration = parseInt(dur, 10) || 0;
    }

    if (!opts.maxParticles && window.innerWidth < 640) opts.maxParticles = 620;

    API.start(opts);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoBoot, { once: true });
  } else {
    autoBoot();
  }
})(window, document);
//（注：内容由AI生成）
