/* ตัวเยลลี่ 8 ตัว: วาดด้วย SVG (radialGradient + filter) เคลื่อนไหวด้วย CSS animation + requestAnimationFrame
 * ใช้: const el = Jelly.create('drop', { size: 96 });  container.appendChild(el);
 *      Jelly.jumpAll();  Jelly.setCalm(true|false);  Jelly.setReducedMotion(true|false|null)
 */
(function (global) {
  'use strict';

  var uid = 0;
  var INK = '#2a2438';

  // ---------- รูปทรง ----------
  function crescentPath(c1, r1, c2, r2) {
    // วงกลมใหญ่ (c1,r1) ลบด้วยวงกลม (c2,r2) → รูปพระจันทร์เสี้ยว
    var dx = c2[0] - c1[0], dy = c2[1] - c1[1];
    var d = Math.sqrt(dx * dx + dy * dy);
    var a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    var h = Math.sqrt(r1 * r1 - a * a);
    var mx = c1[0] + a * dx / d, my = c1[1] + a * dy / d;
    var p1 = [mx + h * dy / d, my - h * dx / d];
    var p2 = [mx - h * dy / d, my + h * dx / d];
    var f = function (n) { return n.toFixed(2); };
    // วิ่งตามวงนอกด้านที่ไม่ถูกตัด (large arc) แล้วย้อนกลับตามวงใน
    return 'M' + f(p1[0]) + ' ' + f(p1[1]) +
      ' A' + r1 + ' ' + r1 + ' 0 1 0 ' + f(p2[0]) + ' ' + f(p2[1]) +
      ' A' + r2 + ' ' + r2 + ' 0 0 1 ' + f(p1[0]) + ' ' + f(p1[1]) + 'Z';
  }

  var TYPES = {
    drop: {
      name: 'หยดน้ำ',
      colors: ['#e9fff6', '#8fe6cf', '#6cc3ec'],
      grad: [50, 62, 58],
      body: '<path d="M60 16 C62 26 94 54 94 78 A34 34 0 0 1 26 78 C26 54 58 26 60 16Z"/>',
      hl: [46, 58, 9, 13, -25], spec: [43, 52, 3],
      eyes: [[49, 78], [71, 78]], eyeStyle: 'dot',
      mouth: [60, 89, 'small'], shadow: [60, 30]
    },
    mochi: {
      name: 'โมจิ',
      colors: ['#f7f1ff', '#cdb8f6', '#a48ae6'],
      grad: [48, 52, 66],
      body: '<rect x="18" y="34" width="84" height="74" rx="30"/>',
      hl: [38, 50, 14, 7, -15], spec: [32, 48, 3],
      eyes: [[47, 68], [73, 68]], eyeStyle: 'dot',
      cheeks: [[37, 80], [83, 80]], cheekColor: '#ff8fb1',
      mouth: [60, 79, 'small'], shadow: [60, 40]
    },
    yolk: {
      name: 'ไข่แดง',
      colors: ['#fffbd6', '#ffd85a', '#ff9f3a'],
      grad: [50, 56, 62],
      body: '<path d="M16 80 C16 52 36 36 60 36 C84 36 104 52 104 80 C104 98 86 107 60 107 C34 107 16 98 16 80Z"/>',
      hl: [42, 52, 14, 7, -18], spec: [34, 52, 3],
      eyes: [[47, 74], [73, 74]], eyeStyle: 'closed',
      mouth: [60, 86, 'wide'], shadow: [60, 40]
    },
    cloud: {
      name: 'ก้อนเมฆ',
      colors: ['#ffffff', '#d6ecff', '#9dccf5'],
      grad: [52, 58, 64],
      body: '<circle cx="38" cy="80" r="22"/><circle cx="60" cy="64" r="28"/><circle cx="84" cy="78" r="22"/>' +
            '<rect x="30" y="72" width="62" height="34" rx="17"/>',
      hl: [50, 50, 12, 7, -15], spec: [44, 48, 3],
      eyes: [[50, 78], [72, 78]], eyeStyle: 'dot',
      mouth: [61, 88, 'small'], shadow: [61, 36]
    },
    sprout: {
      name: 'ต้นอ่อน',
      colors: ['#fbffd9', '#c8f08f', '#8fd46a'],
      grad: [50, 64, 52],
      back: '<path d="M60 48 L60 38" stroke="#7cc25a" stroke-width="3.5" stroke-linecap="round" fill="none"/>' +
            '<path d="M60 40 C52 26 38 24 31 30 C35 41 50 46 60 40Z" fill="url(#leaf{id})"/>' +
            '<path d="M60 40 C68 24 84 22 91 28 C87 40 70 46 60 40Z" fill="url(#leaf{id})"/>',
      defs: '<linearGradient id="leaf{id}" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0" stop-color="#c9f59a"/><stop offset="1" stop-color="#6fbf4f"/></linearGradient>',
      body: '<circle cx="60" cy="76" r="32"/>',
      hl: [47, 62, 10, 7, -25], spec: [42, 60, 3],
      eyes: [[49, 78], [71, 78]], eyeStyle: 'dot',
      mouth: [60, 89, 'small'], shadow: [60, 30]
    },
    peach: {
      name: 'ลูกพีช',
      colors: ['#fff1ea', '#ffb7a3', '#ff7f6e'],
      grad: [48, 56, 64],
      body: '<path d="M60 106 C30 90 14 70 18 50 C22 33 43 29 53 40 C56 43 58 47 60 51 C62 47 64 43 67 40 C77 29 98 33 102 50 C106 70 90 90 60 106Z"/>',
      hl: [34, 50, 8, 6, -30], spec: [30, 47, 2.6],
      eyes: [[49, 66], [71, 66]], eyeStyle: 'dot',
      mouth: [60, 77, 'small'], shadow: [60, 26]
    },
    pebble: {
      name: 'ก้อนกรวด',
      colors: ['#fbf2ff', '#dcc0f5', '#f2a6cf'],
      grad: [46, 60, 62],
      body: '<path d="M18 80 C16 58 38 44 62 44 C88 44 106 58 104 80 C102 100 84 108 60 108 C34 108 20 98 18 80Z"/>',
      hl: [40, 58, 13, 6, -12], spec: [32, 57, 2.8],
      eyes: [[49, 76], [73, 76]], eyeStyle: 'dot',
      mouth: [61, 87, 'small'], shadow: [61, 40]
    },
    moon: {
      name: 'พระจันทร์เสี้ยว',
      colors: ['#fff6dc', '#ffc99a', '#ffd84d'],
      grad: [40, 64, 64],
      body: '<path d="' + crescentPath([54, 70], 40, [88, 56], 28) + '"/>',
      hl: [32, 54, 7, 11, 25], spec: [28, 52, 2.6],
      eyes: [[30, 76], [46, 76]], eyeStyle: 'dot',
      mouth: [38, 86, 'small'], shadow: [52, 32]
    }
  };
  var ORDER = ['drop', 'mochi', 'yolk', 'cloud', 'sprout', 'peach', 'pebble', 'moon'];

  // จังหวะลอย/หายใจของแต่ละตัวไม่ตรงกัน
  var RHYTHM = {
    drop: [3.6, 0.0, 3.1], mochi: [4.2, 1.3, 3.5], yolk: [3.9, 2.1, 2.9], cloud: [4.6, 0.7, 3.8],
    sprout: [3.4, 2.6, 3.3], peach: [4.0, 1.8, 3.0], pebble: [4.4, 3.0, 3.6], moon: [3.8, 0.4, 3.2]
  };

  function mouthPath(kind, calm) {
    if (calm) return 'M-4 0.6 Q0 1.6 4 0.6';
    if (kind === 'wide') return 'M-6 -0.5 Q0 5.5 6 -0.5';
    return 'M-4.2 -0.3 Q0 4 4.2 -0.3';
  }

  function eyeMarkup(t) {
    if (t.eyeStyle === 'closed') {
      return '<path class="j-eye-happy" d="M-4.6 1.6 Q0 -4.2 4.6 1.6" stroke="' + INK + '" stroke-width="2.4" stroke-linecap="round" fill="none"/>' +
             '<path class="j-eye-calm" d="M-4.4 0 Q0 1.6 4.4 0" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round" fill="none"/>';
    }
    return '<g class="j-lid"><ellipse rx="4.2" ry="5.1" fill="' + INK + '"/>' +
           '<circle cx="-1.4" cy="-2" r="1.6" fill="#fff"/><circle cx="1.4" cy="1.8" r="0.7" fill="#fff" opacity=".85"/></g>';
  }

  function build(type) {
    var t = TYPES[type];
    var id = 'j' + (++uid);
    var c = t.colors, g = t.grad;
    var sub = function (s) { return (s || '').replace(/\{id\}/g, id); };
    var eyes = t.eyes.map(function (e) {
      return '<g class="j-eye" transform="translate(' + e[0] + ' ' + e[1] + ')">' + eyeMarkup(t) + '</g>';
    }).join('');
    var cheeks = (t.cheeks || []).map(function (p) {
      return '<ellipse class="j-cheek" cx="' + p[0] + '" cy="' + p[1] + '" rx="5.5" ry="3.2" fill="' + t.cheekColor + '" filter="url(#soft' + id + ')"/>';
    }).join('');
    var m = t.mouth;
    var hl = t.hl, sp = t.spec;
    return '' +
      '<svg class="j-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
      '<defs>' +
      '<radialGradient id="g' + id + '" gradientUnits="userSpaceOnUse" cx="' + g[0] + '" cy="' + g[1] + '" r="' + g[2] + '" fx="' + (g[0] - 8) + '" fy="' + (g[1] - 12) + '">' +
      '<stop offset="0" stop-color="' + c[0] + '"/><stop offset=".5" stop-color="' + c[1] + '"/><stop offset="1" stop-color="' + c[2] + '"/></radialGradient>' +
      '<radialGradient id="s' + id + '" gradientUnits="userSpaceOnUse" cx="' + (g[0] - 4) + '" cy="' + (g[1] - 10) + '" r="' + (g[2] * 0.95) + '">' +
      '<stop offset=".55" stop-color="' + c[2] + '" stop-opacity="0"/><stop offset="1" stop-color="#4b3a66" stop-opacity=".28"/></radialGradient>' +
      '<filter id="blur' + id + '" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter>' +
      '<filter id="soft' + id + '" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter>' +
      '<filter id="shd' + id + '" x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="3.2"/></filter>' +
      '<clipPath id="c' + id + '">' + t.body + '</clipPath>' +
      sub(t.defs) +
      '</defs>' +
      '<ellipse class="j-shadow" cx="' + t.shadow[0] + '" cy="112" rx="' + t.shadow[1] + '" ry="5" fill="#3c3250" opacity=".2" filter="url(#shd' + id + ')"/>' +
      '<g class="j-float"><g class="j-breathe"><g class="j-bounce">' +
      sub(t.back) +
      '<g fill="url(#g' + id + ')">' + t.body + '</g>' +
      '<g clip-path="url(#c' + id + ')">' +
      '<rect width="120" height="120" fill="url(#s' + id + ')"/>' +
      '<ellipse cx="' + hl[0] + '" cy="' + hl[1] + '" rx="' + hl[2] + '" ry="' + hl[3] + '" transform="rotate(' + hl[4] + ' ' + hl[0] + ' ' + hl[1] + ')" fill="#fff" opacity=".75" filter="url(#blur' + id + ')"/>' +
      '<circle cx="' + sp[0] + '" cy="' + sp[1] + '" r="' + sp[2] + '" fill="#fff" opacity=".95" filter="url(#soft' + id + ')"/>' +
      '</g>' +
      '<g class="j-face">' + cheeks +
      '<g class="j-eyes">' + eyes + '</g>' +
      '<g transform="translate(' + m[0] + ' ' + m[1] + ')">' +
      '<path class="j-mouth-happy" d="' + mouthPath(m[2], false) + '" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round" fill="none"/>' +
      '<path class="j-mouth-calm" d="' + mouthPath(m[2], true) + '" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round" fill="none"/>' +
      '</g></g>' +
      '</g></g></g></svg>';
  }

  // ---------- สถานะรวม ----------
  var all = [];
  var mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var rmOverride = null;
  var calm = false;
  var pointer = { x: 0, y: 0, active: false, releaseAt: 0 };
  var running = false;
  var last = 0;

  function reduced() { return rmOverride !== null ? rmOverride : !!(mq && mq.matches); }
  function motionAllowed() { return !reduced() && !calm; }

  function applyRootClasses() {
    var r = document.documentElement;
    r.classList.toggle('jelly-rm', reduced());
    r.classList.toggle('jelly-calm', calm);
  }

  function Instance(type, el) {
    this.type = type;
    this.el = el;
    this.svg = el.querySelector('svg');
    this.bounce = el.querySelector('.j-bounce');
    this.face = el.querySelector('.j-face');
    this.eyes = el.querySelector('.j-eyes');
    var t = TYPES[type];
    this.cx = t.shadow[0];
    this.faceX = (t.eyes[0][0] + t.eyes[1][0]) / 2;
    this.faceY = t.eyes[0][1];
    this.s = 0; this.vs = 0;      // squash (+ = แบน, - = ยืด)
    this.y = 0; this.vy = 0;      // กระโดด (หน่วย viewBox)
    this.air = false;
    this.ex = 0; this.ey = 0;     // ตำแหน่งลูกตาปัจจุบัน
    this.pending = null;          // การกระโดดที่รอหลังย่อตัว
    this.blinkTimer = 0;
    this.blinkable = t.eyeStyle === 'dot';
  }

  Instance.prototype.busy = function () {
    return this.air || this.pending || Math.abs(this.s) > 0.001 || Math.abs(this.vs) > 0.01 ||
      Math.abs(this.ex) > 0.02 || Math.abs(this.ey) > 0.02;
  };

  Instance.prototype.tap = function () {
    if (!motionAllowed()) return;
    this.vs += 2.6;
    if (!this.air) { this.vy = -105; this.air = true; }
    wake();
  };

  Instance.prototype.jump = function (now) {
    if (!motionAllowed()) return;
    this.s = 0.12; this.vs = 0;           // ย่อตัวก่อนกระโดด
    this.pending = now + 130;
    wake();
  };

  Instance.prototype.update = function (dt, now) {
    if (this.pending && now >= this.pending) {
      this.pending = null; this.air = true; this.vy = -250; this.vs = -2.2;
    }
    // สปริงยืดหด
    var a = -260 * this.s - 9 * this.vs;
    this.vs += a * dt; this.s += this.vs * dt;
    // แรงโน้มถ่วง
    if (this.air) {
      this.vy += 900 * dt; this.y += this.vy * dt;
      if (this.y >= 0 && this.vy > 0) {
        this.vs += Math.min(3, this.vy * 0.011); // ลงพื้นแล้วแบน
        this.y = 0; this.vy = 0; this.air = false;
      }
    }
    var stretch = this.air ? -Math.min(0.07, Math.abs(this.vy) * 0.00028) : 0;
    var sq = Math.max(-0.2, Math.min(0.22, this.s + stretch));
    var sx = 1 + sq, sy = 1 - sq;
    var gy = 110;
    this.bounce.setAttribute('transform',
      'translate(' + this.cx + ' ' + (gy + this.y).toFixed(2) + ') scale(' + sx.toFixed(4) + ' ' + sy.toFixed(4) + ') translate(' + (-this.cx) + ' ' + (-gy) + ')');

    // ลูกตามองตามนิ้ว
    var tx = 0, ty = 0;
    if (motionAllowed() && (pointer.active || now < pointer.releaseAt)) {
      var r = this.svg.getBoundingClientRect();
      if (r.width) {
        var fx = r.left + this.faceX / 120 * r.width;
        var fy = r.top + this.faceY / 120 * r.height;
        var dx = pointer.x - fx, dy = pointer.y - fy;
        var dist = Math.sqrt(dx * dx + dy * dy) || 1;
        var k = Math.min(1, dist / 160);
        tx = dx / dist * 3.2 * k; ty = dy / dist * 2.6 * k;
      }
    }
    var lerp = 1 - Math.exp(-dt * 12);
    this.ex += (tx - this.ex) * lerp; this.ey += (ty - this.ey) * lerp;
    if (Math.abs(this.ex) < 0.03 && tx === 0) this.ex = 0;
    if (Math.abs(this.ey) < 0.03 && ty === 0) this.ey = 0;
    this.face.setAttribute('transform', 'translate(' + (this.ex * 0.35).toFixed(3) + ' ' + (this.ey * 0.35).toFixed(3) + ')');
    this.eyes.setAttribute('transform', 'translate(' + (this.ex * 0.65).toFixed(3) + ' ' + (this.ey * 0.65).toFixed(3) + ')');
  };

  Instance.prototype.reset = function () {
    this.s = this.vs = this.y = this.vy = this.ex = this.ey = 0;
    this.air = false; this.pending = null;
    this.bounce.removeAttribute('transform');
    this.face.removeAttribute('transform');
    this.eyes.removeAttribute('transform');
  };

  // กะพริบตาแบบสุ่มเวลา (ทำงานเสมอ รวมถึงโหมดลดการเคลื่อนไหว)
  Instance.prototype.scheduleBlink = function () {
    var self = this;
    if (!this.blinkable) return;
    clearTimeout(this.blinkTimer);
    var wait = (calm ? 3500 : 2000) + Math.random() * (calm ? 4500 : 4500);
    this.blinkTimer = setTimeout(function () {
      if (!self.el.isConnected) return;
      self.el.classList.add('is-blink');
      setTimeout(function () {
        self.el.classList.remove('is-blink');
        // บางครั้งกะพริบสองที
        if (Math.random() < 0.2) {
          setTimeout(function () {
            self.el.classList.add('is-blink');
            setTimeout(function () { self.el.classList.remove('is-blink'); }, 110);
          }, 170);
        }
        self.scheduleBlink();
      }, 120);
    }, wait);
  };

  // ---------- ลูป rAF (ทำงานเฉพาะตอนมีการเคลื่อนไหว) ----------
  function wake() {
    if (running) return;
    running = true; last = 0;
    requestAnimationFrame(loop);
  }
  function loop(now) {
    var dt = last ? Math.min(1 / 30, (now - last) / 1000) : 1 / 60;
    last = now;
    var any = pointer.active || now < pointer.releaseAt;
    for (var i = 0; i < all.length; i++) {
      var j = all[i];
      if (!j.el.isConnected) continue;
      j.update(dt, now);
      if (j.busy()) any = true;
    }
    if (any) requestAnimationFrame(loop); else running = false;
  }

  function onPointer(e) {
    // นิ้ว: ติดตามตั้งแต่แตะจนยกนิ้ว / เมาส์: ติดตามตอนเลื่อน (ไว้ทดสอบบนคอม)
    if (e.type === 'pointermove' && !pointer.active && e.pointerType !== 'mouse') return;
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (e.pointerType === 'mouse' && e.type === 'pointermove') {
      pointer.releaseAt = performance.now() + 1200; // เมาส์ไม่ค้างสถานะ active ลูปจึงหยุดเองได้
    } else {
      pointer.active = true;
    }
    if (motionAllowed()) wake();
  }
  function onPointerEnd() {
    pointer.active = false;
    pointer.releaseAt = performance.now() + 1200; // ค้างสายตาไว้ครู่หนึ่งแล้วกลับกลาง
    wake();
  }
  document.addEventListener('pointerdown', onPointer, { passive: true });
  document.addEventListener('pointermove', onPointer, { passive: true });
  document.addEventListener('pointerup', onPointerEnd, { passive: true });
  document.addEventListener('pointercancel', onPointerEnd, { passive: true });
  document.addEventListener('mouseleave', onPointerEnd, { passive: true });
  if (mq) {
    var onMq = function () { applyRootClasses(); if (!motionAllowed()) all.forEach(function (j) { j.reset(); }); };
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
  }

  // ---------- API ----------
  var Jelly = {
    types: ORDER.slice(),
    name: function (type) { return TYPES[type].name; },
    create: function (type, opts) {
      opts = opts || {};
      if (!TYPES[type]) throw new Error('unknown jelly: ' + type);
      var el = document.createElement('div');
      el.className = 'jelly jelly--' + type;
      var rh = RHYTHM[type];
      el.style.setProperty('--fd', rh[0] + 's');
      el.style.setProperty('--fdl', (-rh[1]) + 's');
      el.style.setProperty('--bd', rh[2] + 's');
      el.style.setProperty('--bdl', (-rh[1] * 0.7) + 's');
      if (opts.size) { el.style.width = opts.size + 'px'; el.style.height = opts.size + 'px'; }
      el.innerHTML = build(type);
      var inst = new Instance(type, el);
      el._jelly = inst;
      if (opts.tappable !== false) {
        el.addEventListener('pointerdown', function () { inst.tap(); });
      }
      all.push(inst);
      inst.scheduleBlink();
      applyRootClasses();
      return el;
    },
    jumpAll: function () {
      var now = performance.now();
      all.forEach(function (j) { if (j.el.isConnected) j.jump(now); });
    },
    setCalm: function (on) {
      calm = !!on;
      applyRootClasses();
      if (calm) all.forEach(function (j) { j.reset(); });
    },
    isCalm: function () { return calm; },
    setReducedMotion: function (v) { // true/false = บังคับ, null = ตามการตั้งค่าเครื่อง
      rmOverride = (v === null || v === undefined) ? null : !!v;
      applyRootClasses();
      if (!motionAllowed()) all.forEach(function (j) { j.reset(); });
    },
    isReducedMotion: reduced,
    // เด้งเบาๆ ไม่กระโดด (เช่น ตอนเลือกคำตอบ)
    nudge: function (el) {
      var inst = el && el._jelly;
      if (!inst || !motionAllowed()) return;
      inst.vs += 1.5;
      wake();
    },
    destroy: function (el) {
      var inst = el && el._jelly;
      if (!inst) return;
      clearTimeout(inst.blinkTimer);
      all = all.filter(function (j) { return j !== inst; });
      if (el.parentNode) el.parentNode.removeChild(el);
    }
  };

  global.Jelly = Jelly;
})(window);
