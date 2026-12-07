/* ตัวเยลลี่ 8 ตัว: วาดด้วย SVG (ไล่สีหลายเฉด + ผิวฟู feTurbulence + ตาโปน + แขนขา) เคลื่อนไหวด้วย CSS animation + requestAnimationFrame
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

  // colors: [ไฮไลต์, ไล่สี 1, 2, 3] สีสดหลายเฉด · limbs: แขนขา (เส้นโค้งปลายมน), wave = จุดหัวไหล่ของแขนที่โบก
  var TYPES = {
    drop: {
      name: 'หยดน้ำ',
      colors: ['#e8feff', '#4df2ff', '#2f7dff', '#9b4dff'],
      grad: [50, 62, 58],
      body: '<path d="M60 16 C62 26 94 54 94 78 A34 34 0 0 1 26 78 C26 54 58 26 60 16Z"/>',
      limbs: [{ d: 'M29 84 Q18 80 15 70', w: 6 }, { d: 'M91 84 Q102 80 105 70', w: 6, wave: [91, 84] }],
      hl: [46, 58, 9, 13, -25],
      eyes: [[49.8, 78], [70.2, 78]], eyeStyle: 'googly',
      mouth: [60, 94, 'small'], shadow: [60, 30]
    },
    mochi: {
      name: 'โมจิ',
      colors: ['#fff0fb', '#ff8fd6', '#b66bff', '#5c6bff'],
      grad: [48, 52, 66],
      body: '<rect x="18" y="34" width="84" height="74" rx="30"/>',
      limbs: [{ d: 'M44 104 L44 114', w: 9 }, { d: 'M76 104 L76 114', w: 9 }, { d: 'M20 80 Q11 84 9 93', w: 6 }, { d: 'M100 80 Q109 84 111 93', w: 6 }],
      hl: [38, 50, 14, 7, -15],
      eyes: [[49.8, 68], [70.2, 68]], eyeStyle: 'googly',
      cheeks: [[38, 82], [82, 82]], cheekColor: '#ff6fa8',
      mouth: [60, 84, 'small'], shadow: [60, 40], ground: 118
    },
    yolk: {
      name: 'ไข่แดง',
      colors: ['#fffbd6', '#ffee3a', '#ffa400', '#ff4d2e'],
      grad: [50, 56, 62],
      body: '<path d="M16 80 C16 52 36 36 60 36 C84 36 104 52 104 80 C104 98 86 107 60 107 C34 107 16 98 16 80Z"/>',
      limbs: [{ d: 'M19 80 Q8 74 7 63', w: 6, wave: [19, 80] }, { d: 'M101 84 Q110 88 112 96', w: 6 }],
      hl: [42, 52, 14, 7, -18],
      eyes: [[49.8, 74], [70.2, 74]], eyeStyle: 'googly',
      mouth: [60, 89, 'wide'], shadow: [60, 40]
    },
    cloud: {
      name: 'ก้อนเมฆ',
      colors: ['#ffffff', '#ffffff', '#86ccff', '#7a7dff'],
      grad: [52, 58, 64],
      body: '<circle cx="38" cy="80" r="22"/><circle cx="60" cy="64" r="28"/><circle cx="84" cy="78" r="22"/>' +
            '<rect x="30" y="72" width="62" height="34" rx="17"/>',
      hl: [50, 50, 12, 7, -15],
      eyes: [[50.8, 78], [71.2, 78]], eyeStyle: 'googly',
      mouth: [61, 93, 'small'], shadow: [61, 36]
    },
    sprout: {
      name: 'ต้นอ่อน',
      colors: ['#fbffd9', '#e6ff3d', '#5fdc3c', '#00b97a'],
      grad: [50, 64, 52],
      back: '<path d="M60 48 L60 38" stroke="#4fae4a" stroke-width="3.5" stroke-linecap="round" fill="none"/>' +
            '<path d="M60 40 C52 26 38 24 31 30 C35 41 50 46 60 40Z" fill="url(#leaf{id})"/>' +
            '<path d="M60 40 C68 24 84 22 91 28 C87 40 70 46 60 40Z" fill="url(#leaf{id})"/>',
      defs: '<linearGradient id="leaf{id}" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0" stop-color="#dcff7a"/><stop offset="1" stop-color="#3fbf5f"/></linearGradient>',
      body: '<circle cx="60" cy="76" r="32"/>',
      limbs: [{ d: 'M51 104 L49 116', w: 4.5 }, { d: 'M69 104 L71 116', w: 4.5 },
              { d: 'M30 82 Q21 80 18 72', w: 5 }, { d: 'M90 82 Q99 80 102 72', w: 5, wave: [90, 82] }],
      hl: [47, 62, 10, 7, -25],
      eyes: [[49.8, 78], [70.2, 78]], eyeStyle: 'googly',
      mouth: [60, 94, 'small'], shadow: [60, 30], ground: 119
    },
    peach: {
      name: 'ลูกพีช',
      colors: ['#fff1ea', '#ffc93d', '#ff6f5e', '#ff3d9a'],
      grad: [48, 56, 64],
      body: '<path d="M60 106 C30 90 14 70 18 50 C22 33 43 29 53 40 C56 43 58 47 60 51 C62 47 64 43 67 40 C77 29 98 33 102 50 C106 70 90 90 60 106Z"/>',
      limbs: [{ d: 'M22 68 Q12 72 10 81', w: 6 }, { d: 'M98 68 Q108 62 110 52', w: 6, wave: [98, 68] }],
      hl: [34, 50, 8, 6, -30],
      eyes: [[49.8, 66], [70.2, 66]], eyeStyle: 'googly',
      mouth: [60, 82, 'small'], shadow: [60, 26]
    },
    pebble: {
      name: 'ก้อนกรวด',
      colors: ['#f0fffb', '#6dffd0', '#4ea0ff', '#b46bff'],
      grad: [46, 60, 62],
      body: '<path d="M18 80 C16 58 38 44 62 44 C88 44 106 58 104 80 C102 100 84 108 60 108 C34 108 20 98 18 80Z"/>',
      limbs: [{ d: 'M44 104 L43 114', w: 9 }, { d: 'M78 104 L79 114', w: 9 }],
      hl: [40, 58, 13, 6, -12],
      eyes: [[50.8, 75], [71.2, 75]], eyeStyle: 'googly',
      mouth: [61, 91, 'small'], shadow: [61, 40], ground: 118
    },
    moon: {
      name: 'พระจันทร์เสี้ยว',
      colors: ['#fff6dc', '#ffee3a', '#ff9f1c', '#ff5c45'],
      grad: [40, 64, 64],
      body: '<path d="' + crescentPath([54, 70], 40, [88, 56], 28) + '"/>',
      limbs: [{ d: 'M17 80 Q7 75 6 65', w: 5.5, wave: [17, 80] }],
      hl: [32, 54, 7, 11, 25],
      eyes: [[30, 76], [47, 76]], eyeStyle: 'googly', eyeR: 8.4,
      mouth: [38, 91, 'small'], shadow: [52, 32]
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

  function eyeMarkup(t, id) {
    if (t.eyeStyle === 'closed') {
      return '<path class="j-eye-happy" d="M-4.6 1.6 Q0 -4.2 4.6 1.6" stroke="' + INK + '" stroke-width="2.4" stroke-linecap="round" fill="none"/>' +
             '<path class="j-eye-calm" d="M-4.4 0 Q0 1.6 4.4 0" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round" fill="none"/>';
    }
    // ตาโปนกลม: ตาขาว + ลูกตาดำที่เลื่อนมองตามนิ้ว
    var r = t.eyeR || 10, pr = r * 0.54;
    return '<g class="j-lid">' +
      '<ellipse cy="' + (r * 0.28).toFixed(2) + '" rx="' + r + '" ry="' + r + '" fill="#2a2438" opacity=".22" filter="url(#soft' + id + ')"/>' +
      '<circle r="' + r + '" fill="#fff"/>' +
      '<circle r="' + (r - 0.5) + '" fill="none" stroke="' + INK + '" stroke-opacity=".16" stroke-width="1"/>' +
      '<g class="j-pupil"><circle cx="' + (r * 0.12).toFixed(2) + '" cy="' + (r * 0.14).toFixed(2) + '" r="' + pr.toFixed(2) + '" fill="' + INK + '"/>' +
      '<circle cx="' + (-r * 0.12).toFixed(2) + '" cy="' + (-r * 0.12).toFixed(2) + '" r="' + (pr * 0.32).toFixed(2) + '" fill="#fff"/></g></g>';
  }

  function build(type) {
    var t = TYPES[type];
    var id = 'j' + (++uid);
    var c = t.colors, g = t.grad;
    var sub = function (s) { return (s || '').replace(/\{id\}/g, id); };
    var eyes = t.eyes.map(function (e) {
      return '<g class="j-eye" transform="translate(' + e[0] + ' ' + e[1] + ')">' + eyeMarkup(t, id) + '</g>';
    }).join('');
    var cheeks = (t.cheeks || []).map(function (p) {
      return '<ellipse class="j-cheek" cx="' + p[0] + '" cy="' + p[1] + '" rx="5.5" ry="3.2" fill="' + t.cheekColor + '" opacity=".7" filter="url(#soft' + id + ')"/>';
    }).join('');
    var limbs = (t.limbs || []).map(function (l) {
      var path = '<path d="' + l.d + '" stroke="url(#l' + id + ')" stroke-width="' + l.w + '" stroke-linecap="round" fill="none"/>';
      return l.wave ? '<g class="j-wave" style="transform-origin:' + l.wave[0] + 'px ' + l.wave[1] + 'px">' + path + '</g>' : path;
    }).join('');
    var m = t.mouth;
    var hl = t.hl;
    var ground = t.ground || 112;
    var seed = (uid % 7) + 1;
    return '' +
      '<svg class="j-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
      '<defs>' +
      // สีสดไล่เฉดหลายสี (แนวทแยง) + ไฮไลต์นุ่มตรงกลาง
      '<linearGradient id="l' + id + '" gradientUnits="userSpaceOnUse" x1="24" y1="26" x2="100" y2="112">' +
      '<stop offset="0" stop-color="' + c[1] + '"/><stop offset=".55" stop-color="' + c[2] + '"/><stop offset="1" stop-color="' + c[3] + '"/></linearGradient>' +
      '<radialGradient id="g' + id + '" gradientUnits="userSpaceOnUse" cx="' + (g[0] - 6) + '" cy="' + (g[1] - 10) + '" r="' + (g[2] * 0.75) + '">' +
      '<stop offset="0" stop-color="' + c[0] + '" stop-opacity=".75"/><stop offset="1" stop-color="' + c[0] + '" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="s' + id + '" gradientUnits="userSpaceOnUse" cx="' + (g[0] - 4) + '" cy="' + (g[1] - 10) + '" r="' + (g[2] * 0.95) + '">' +
      '<stop offset=".55" stop-color="' + c[3] + '" stop-opacity="0"/><stop offset="1" stop-color="#3a2a66" stop-opacity=".26"/></radialGradient>' +
      // ผิวนุ่มฟู: ขอบตัวสั่นเล็กน้อยด้วย noise แล้วเบลอบางๆ
      '<filter id="fur' + id + '" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB">' +
      '<feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="3" seed="' + seed + '" result="n"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="n" scale="7.5" xChannelSelector="R" yChannelSelector="G" result="d"/>' +
      '<feGaussianBlur in="d" stdDeviation=".9"/></filter>' +
      '<filter id="blur' + id + '" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter>' +
      '<filter id="soft' + id + '" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter>' +
      '<filter id="shd' + id + '" x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="3.2"/></filter>' +
      '<clipPath id="c' + id + '">' + t.body + '</clipPath>' +
      sub(t.defs) +
      '</defs>' +
      '<ellipse class="j-shadow" cx="' + t.shadow[0] + '" cy="' + ground + '" rx="' + t.shadow[1] + '" ry="5" fill="#3c3250" opacity=".2" filter="url(#shd' + id + ')"/>' +
      '<g class="j-float"><g class="j-breathe"><g class="j-bounce">' +
      '<g filter="url(#fur' + id + ')">' +
      sub(t.back) + limbs +
      '<g fill="url(#l' + id + ')">' + t.body + '</g>' +
      '<g clip-path="url(#c' + id + ')">' +
      '<rect width="120" height="120" fill="url(#g' + id + ')"/>' +
      '<rect width="120" height="120" fill="url(#s' + id + ')"/>' +
      '<ellipse cx="' + hl[0] + '" cy="' + hl[1] + '" rx="' + hl[2] + '" ry="' + hl[3] + '" transform="rotate(' + hl[4] + ' ' + hl[0] + ' ' + hl[1] + ')" fill="#fff" opacity=".5" filter="url(#blur' + id + ')"/>' +
      '</g></g>' +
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
    this.pupils = Array.prototype.slice.call(el.querySelectorAll('.j-pupil'));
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
    this.blinkable = t.eyeStyle !== 'closed';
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
    this.eyes.setAttribute('transform', 'translate(' + (this.ex * 0.25).toFixed(3) + ' ' + (this.ey * 0.25).toFixed(3) + ')');
    var pt = 'translate(' + (this.ex * 0.75).toFixed(3) + ' ' + (this.ey * 0.75).toFixed(3) + ')';
    this.pupils.forEach(function (p) { p.setAttribute('transform', pt); });
  };

  Instance.prototype.reset = function () {
    this.s = this.vs = this.y = this.vy = this.ex = this.ey = 0;
    this.air = false; this.pending = null;
    this.bounce.removeAttribute('transform');
    this.face.removeAttribute('transform');
    this.eyes.removeAttribute('transform');
    this.pupils.forEach(function (p) { p.removeAttribute('transform'); });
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
