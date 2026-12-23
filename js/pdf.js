/* สร้างไฟล์ PDF A4 ในเครื่อง (ไม่ใช้ window.print เพราะใช้ไม่ได้เมื่อเปิดจากหน้าจอโฮมของ iPhone)
   วิธี: คัดลอกหน้าไปจัดวางที่ความกว้าง A4 (.pdf-root) → วาดลง canvas ทีละหน้า → รวม JPEG เป็น PDF
   ทำงานแบบ synchronous ทั้งหมด เพื่อให้เรียก navigator.share ได้ทันทีหลังผู้ใช้กดปุ่ม */
(function (global) {
  'use strict';
  var PT_W = 595.28, PT_H = 841.89, PT_M = 22.68;         // A4, ขอบ 8 มม.
  var W = 760, H = Math.floor(W * (PT_H - 2 * PT_M) / (PT_W - 2 * PT_M)); // พื้นที่เนื้อหาต่อหน้า (px)
  var SCALE = 2.2;
  var CH_MIN = 135, CH_MAX = 300;                          // ความสูงกราฟ: ยืดให้เต็มหน้า

  function cloneForA4(root) {
    var box = root.cloneNode(true);
    box.removeAttribute('id'); box.className = 'pdf-root'; box.setAttribute('aria-hidden', 'true');
    box.querySelectorAll('.no-print, .title-jelly').forEach(function (e) { e.remove(); });
    box.querySelectorAll('[id]').forEach(function (e) { e.removeAttribute('id'); });
    box.style.width = W + 'px';
    document.body.appendChild(box);
    return box;
  }

  // จัดการ์ดลงหน้าทีละแถว (.subs) ต่อกันเท่าที่พอดี กลุ่มที่ข้ามหน้าขึ้นหัวกลุ่มซ้ำ "(ต่อ)" แล้วขยายกราฟให้เต็มหน้า
  // คืน [{el, from, to}] — แถวที่ยาวกว่าหนึ่งหน้าจะถูกแบ่งระหว่างแถวตาราง
  function layout(box) {
    var arr = function (l) { return Array.prototype.slice.call(l); };
    var head = arr(box.querySelectorAll('.title-row, .rep-meta')), groups = arr(box.querySelectorAll('.grp'));
    box.textContent = '';
    var pages = [], cur = null;
    var newPage = function () { cur = document.createElement('div'); cur.className = 'pdf-page'; box.appendChild(cur); pages.push(cur); setCh(cur, CH_MIN); };
    var setCh = function (pg, v) { pg.style.setProperty('--ch', v + 'px'); };
    var tall = function (pg) { return pg.getBoundingClientRect().height; };
    newPage();
    head.forEach(function (e) { cur.appendChild(e); });
    groups.forEach(function (g) {
      var title = g.querySelector('.grp-h'), rows = arr(g.querySelectorAll('.subs')), shell = null;
      var open = function (cont) {
        shell = document.createElement('section'); shell.className = g.className;
        var t = title.cloneNode(true); if (cont) t.querySelector('.grp-t').textContent += ' (ต่อ)';
        shell.appendChild(t); cur.appendChild(shell);
      };
      open(false);
      rows.forEach(function (r, i) {
        shell.appendChild(r);
        if (tall(cur) <= H || (cur.children.length === 1 && shell.children.length === 2)) return;
        shell.removeChild(r);
        if (shell.children.length === 1) shell.remove();   // ไม่ทิ้งหัวกลุ่มไว้ท้ายหน้าโดยไม่มีเนื้อหา
        newPage(); open(i > 0); shell.appendChild(r);
      });
    });
    var out = [];
    pages.forEach(function (pg) {
      if (tall(pg) > H) {
        setCh(pg, 190);
        pageBreaks(pg).forEach(function (b) { out.push({ el: pg, from: b[0], to: b[1] }); });
        return;
      }
      var lo = CH_MIN, hi = CH_MAX;
      while (hi - lo > 1) { var mid = Math.floor((lo + hi) / 2); setCh(pg, mid); if (tall(pg) <= H) lo = mid; else hi = mid; }
      setCh(pg, lo);
      out.push({ el: pg, from: 0, to: tall(pg) });
    });
    return out;
  }
  // แถบแนวนอนที่ห้ามตัดกลาง: กล่องที่อยู่ข้างกันนับเป็นแถบเดียว, แถบที่สูงกว่าหน้าจะแยกย่อยลงไป
  function bands(els, top) {
    var items = els.map(function (e) { var r = e.getBoundingClientRect(); return { e: e, t: r.top - top, b: r.bottom - top }; })
      .filter(function (x) { return x.b > x.t; }).sort(function (a, b) { return a.t - b.t; });
    var rows = [], out = [];
    items.forEach(function (x) {
      var l = rows[rows.length - 1];
      if (l && x.t < l.b - 1) { l.b = Math.max(l.b, x.b); l.els.push(x.e); } else rows.push({ t: x.t, b: x.b, els: [x.e] });
    });
    rows.forEach(function (r) {
      var kids = [];
      if (r.b - r.t > H) r.els.forEach(function (e) { kids = kids.concat(Array.prototype.slice.call(e.children)); });
      if (kids.length) out = out.concat(bands(kids, top)); else out.push(r);
    });
    return out;
  }
  function pageBreaks(pg) {
    var pages = [], start = 0, end = 0;
    bands(Array.prototype.slice.call(pg.children), pg.getBoundingClientRect().top).forEach(function (u) {
      if (u.b - start > H && end > start) { pages.push([start, end]); start = u.t; }
      end = Math.max(end, u.b);
    });
    pages.push([start, end + 1]);
    return pages;
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  var textOut = null;   // เก็บข้อความที่วาดในหน้า เพื่อทำชั้นข้อความที่มองไม่เห็น (ค้นหา/คัดลอก/ให้โปรแกรมอื่นอ่านได้)
  function drawText(ctx, node, cs, ox, oy, lo, hi) {
    var s = node.nodeValue; if (!s.trim()) return;
    var rg = document.createRange(), lines = [], cur = null;
    rg.selectNodeContents(node);
    var whole = rg.getBoundingClientRect(); if (whole.bottom - oy < lo || whole.top - oy > hi) return;
    for (var i = 0; i < s.length; i++) { // รวมตัวอักษรที่อยู่บรรทัดเดียวกัน แล้ววาดทั้งบรรทัด (สระ/วรรณยุกต์ไทยไม่แยกจากกัน)
      rg.setStart(node, i); rg.setEnd(node, i + 1);
      var r = rg.getClientRects()[0];
      if (r && r.width && (!cur || Math.abs(r.top - cur.top) > r.height / 2)) { cur = { top: r.top, left: r.left, h: r.height, t: '' }; lines.push(cur); }
      if (cur) { cur.t += s[i]; if (r && r.width && s[i].trim()) cur.right = r.right; }
    }
    ctx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    ctx.fillStyle = cs.color; ctx.textBaseline = 'alphabetic';
    lines.forEach(function (l) {
      var m = ctx.measureText(l.t), a = m.fontBoundingBoxAscent, d = m.fontBoundingBoxDescent;
      var base = a ? l.h * a / (a + d) : l.h * 0.8;
      var right = cs.textAlign === 'right' && l.right;    // ตัวเลขชิดขวาให้ตรงแนวกัน
      ctx.textAlign = right ? 'right' : 'left';
      var t = l.t.replace(/\s+/g, ' ').replace(/ $/, ''), y = l.top - oy + base;
      ctx.fillText(t, (right ? l.right : l.left) - ox, y);
      if (textOut && t.trim() && y > lo && y <= hi) {
        var w = ctx.measureText(t).width;
        textOut.push({ t: t, x: (right ? l.right - w : l.left) - ox, y: y - lo, w: w, size: parseFloat(cs.fontSize) });
      }
    });
  }
  function drawEl(ctx, el, ox, oy, lo, hi) {
    var r = el.getBoundingClientRect(), y = r.top - oy, x = r.left - ox;
    if (!r.height || y > hi || y + r.height < lo) return;
    var cs = getComputedStyle(el), bt = parseFloat(cs.borderTopWidth), bb = parseFloat(cs.borderBottomWidth), bl = parseFloat(cs.borderLeftWidth);
    var bg = cs.backgroundColor;
    if (bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') { roundRect(ctx, x, y, r.width, r.height, parseFloat(cs.borderTopLeftRadius) || 0); ctx.fillStyle = bg; ctx.fill(); }
    if (bl && bt) { roundRect(ctx, x + bl / 2, y + bl / 2, r.width - bl, r.height - bl, parseFloat(cs.borderTopLeftRadius) || 0); ctx.strokeStyle = cs.borderTopColor; ctx.lineWidth = bl; ctx.stroke(); }
    else {
      if (bt) { ctx.fillStyle = cs.borderTopColor; ctx.fillRect(x, y, r.width, bt); }
      if (bb) { ctx.fillStyle = cs.borderBottomColor; ctx.fillRect(x, y + r.height - bb, r.width, bb); }
    }
    if (el.tagName === 'CANVAS') { if (el.width && el.height) ctx.drawImage(el, x, y, r.width, r.height); return; }
    Array.prototype.forEach.call(el.childNodes, function (n) {
      if (n.nodeType === 3) drawText(ctx, n, cs, ox, oy, lo, hi);
      else if (n.nodeType === 1) drawEl(ctx, n, ox, oy, lo, hi);
    });
  }

  // ชั้นข้อความที่มองไม่เห็น (Tr 3) ซ้อนบนภาพ: รหัสตัวอักษร = UTF-16 แปลกลับด้วย ToUnicode จึงไม่ต้องฝังฟอนต์
  function hex4(n) { return ('000' + n.toString(16).toUpperCase()).slice(-4); }
  function textOps(list) {
    var k = (PT_W - 2 * PT_M) / W;
    return list.map(function (l) {
      var h = ''; for (var i = 0; i < l.t.length; i++) h += hex4(l.t.charCodeAt(i));
      var fs = l.size * k, tz = 100 * l.w * k / (l.t.length * fs * 0.5);   // DW 500 → ปรับความกว้างให้ตรงกับภาพ
      return 'BT 3 Tr /F ' + fs.toFixed(2) + ' Tf ' + tz.toFixed(1) + ' Tz 1 0 0 1 ' + (PT_M + l.x * k).toFixed(2) + ' ' + (PT_H - PT_M - l.y * k).toFixed(2) + ' Tm <' + h + '> Tj ET';
    }).join('\n');
  }
  function toUnicode(images) {
    var hi = {};
    images.forEach(function (im) { im.text.forEach(function (l) { for (var i = 0; i < l.t.length; i++) hi[l.t.charCodeAt(i) >> 8] = 1; }); });
    var r = Object.keys(hi).map(function (b) { b = +b * 256; return '<' + hex4(b) + '> <' + hex4(b + 255) + '> <' + hex4(b) + '>'; }), out = '';
    for (var i = 0; i < r.length; i += 100) { var p = r.slice(i, i + 100); out += p.length + ' beginbfrange\n' + p.join('\n') + '\nendbfrange\n'; }
    return '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
      '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' + out + 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
  }

  // รวมภาพ JPEG หน้าละภาพเป็นไฟล์ PDF
  function buildPdf(images) { // [{bin, w, h, text}] — text มีเฉพาะเมื่อขอชั้นข้อความ
    var parts = [], pos = 0, offs = [];
    var put = function (s) { parts.push(s); pos += s.length; };
    var obj = function (n, s) { offs[n] = pos; put(n + ' 0 obj\n' + s + '\nendobj\n'); };
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + images.length + ' /Kids [' + images.map(function (_, i) { return (3 + i * 3) + ' 0 R'; }).join(' ') + '] >>');
    var F = images[0].text ? 3 + images.length * 3 : 0;   // หมายเลขออบเจ็กต์ฟอนต์
    images.forEach(function (im, i) {
      var n = 3 + i * 3, w = PT_W - 2 * PT_M, h = w * im.h / im.w;
      var c = 'q ' + w.toFixed(2) + ' 0 0 ' + h.toFixed(2) + ' ' + PT_M + ' ' + (PT_H - PT_M - h).toFixed(2) + ' cm /I Do Q' + (F ? '\n' + textOps(im.text) : '');
      obj(n, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PT_W + ' ' + PT_H + '] /Resources << /XObject << /I ' + (n + 2) + ' 0 R >>' + (F ? ' /Font << /F ' + F + ' 0 R >>' : '') + ' >> /Contents ' + (n + 1) + ' 0 R >>');
      obj(n + 1, '<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream');
      obj(n + 2, '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bin.length + ' >>\nstream\n' + im.bin + '\nendstream');
    });
    if (F) {
      var cm = toUnicode(images);
      obj(F, '<< /Type /Font /Subtype /Type0 /BaseFont /MDDText /Encoding /Identity-H /DescendantFonts [' + (F + 1) + ' 0 R] /ToUnicode ' + (F + 3) + ' 0 R >>');
      obj(F + 1, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /MDDText /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ' + (F + 2) + ' 0 R /DW 500 >>');
      obj(F + 2, '<< /Type /FontDescriptor /FontName /MDDText /Flags 4 /FontBBox [0 -300 1000 1000] /ItalicAngle 0 /Ascent 900 /Descent -300 /CapHeight 700 /StemV 80 >>');
      obj(F + 3, '<< /Length ' + cm.length + ' >>\nstream\n' + cm + '\nendstream');
    }
    var xref = pos, total = offs.length;
    put('xref\n0 ' + total + '\n0000000000 65535 f \n');
    for (var k = 1; k < total; k++) put(('0000000000' + offs[k]).slice(-10) + ' 00000 n \n');
    put('trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(pos), p = 0;
    parts.forEach(function (s) { for (var i = 0; i < s.length; i++) out[p++] = s.charCodeAt(i); });
    return out;
  }

  // sets: [{id, draw(canvas, opts)}] — วาดกราฟใหม่ตามขนาดในหน้า A4 (ไม่ใช้ภาพจากจอ)
  // withText: ใส่ชั้นข้อความที่มองไม่เห็น
  function make(root, name, sets, withText) {
    var box = cloneForA4(root), made = [];
    try {
      var pages = layout(box), cv = document.createElement('canvas'), ctx = cv.getContext('2d');
      (sets || []).forEach(function (s) {
        var c = box.querySelector('canvas[data-chart="' + s.id + '"]'); if (!c) return;
        var r = c.parentNode.getBoundingClientRect(), n = document.createElement('canvas');
        n.width = Math.floor(r.width); n.height = Math.floor(r.height);
        c.parentNode.replaceChild(n, c);
        made.push(s.draw(n, { animation: false, fixed: SCALE }));
      });
      cv.width = Math.round(W * SCALE);
      var images = pages.map(function (pg) {
        var b = pg.el.getBoundingClientRect();
        cv.height = Math.ceil((pg.to - pg.from) * SCALE);   // ตั้งขนาดใหม่ = ล้างภาพเดิม
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.setTransform(SCALE, 0, 0, SCALE, 0, -pg.from * SCALE);
        textOut = withText ? [] : null;
        drawEl(ctx, pg.el, b.left, b.top, pg.from, pg.to);
        return { bin: atob(cv.toDataURL('image/jpeg', 0.9).split(',')[1]), w: cv.width, h: cv.height, text: textOut };
      });
      cv.width = cv.height = 0; // คืนหน่วยความจำ (Safari)
      return new File([buildPdf(images)], name, { type: 'application/pdf' });
    } finally { textOut = null; made.forEach(function (c) { c.destroy(); }); box.remove(); }
  }

  global.MddPdf = { make: make };
})(window);
