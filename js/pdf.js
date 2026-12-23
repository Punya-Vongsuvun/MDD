/* สร้างไฟล์ PDF A4 ในเครื่อง (ไม่ใช้ window.print เพราะใช้ไม่ได้เมื่อเปิดจากหน้าจอโฮมของ iPhone)
   วิธี: คัดลอกหน้าไปจัดวางที่ความกว้าง A4 (.pdf-root) → วาดลง canvas ทีละหน้า → รวม JPEG เป็น PDF
   ทำงานแบบ synchronous ทั้งหมด เพื่อให้เรียก navigator.share ได้ทันทีหลังผู้ใช้กดปุ่ม */
(function (global) {
  'use strict';
  var PT_W = 595.28, PT_H = 841.89, PT_M = 39.69;         // A4, ขอบ 14 มม.
  var W = 718, H = Math.floor(W * (PT_H - 2 * PT_M) / (PT_W - 2 * PT_M)); // พื้นที่เนื้อหาต่อหน้า (px)
  var SCALE = 2.2;

  function cloneForA4(root) {
    var src = root.querySelectorAll('canvas'), box = root.cloneNode(true);
    var pics = Array.prototype.slice.call(box.querySelectorAll('canvas'));
    pics.forEach(function (c, i) { c.__src = src[i]; });
    box.removeAttribute('id'); box.className = 'pdf-root'; box.setAttribute('aria-hidden', 'true');
    box.querySelectorAll('.no-print, .title-jelly, .print-img').forEach(function (e) { e.remove(); });
    box.querySelectorAll('[id]').forEach(function (e) { e.removeAttribute('id'); });
    box.style.width = W + 'px';
    document.body.appendChild(box);
    return box;
  }

  // ตำแหน่งที่แบ่งหน้าได้: ไม่ตัดกลางการ์ด ยกเว้นการ์ดที่ยาวกว่าหนึ่งหน้า ให้แบ่งระหว่างแถวตาราง
  function pageBreaks(box, top) {
    var units = [];
    (function walk(el) {
      Array.prototype.forEach.call(el.children, function (c) {
        var r = c.getBoundingClientRect(); if (!r.height) return;
        if (r.height > H && c.children.length) { walk(c); return; }
        units.push({ top: r.top - top, bottom: r.bottom - top });
      });
    })(box);
    var pages = [], start = 0, end = 0;
    units.forEach(function (u) {
      if (u.bottom - start > H && end > start) { pages.push([start, end]); start = u.top; }
      end = Math.max(end, u.bottom);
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
      ctx.fillText(l.t.replace(/\s+/g, ' ').replace(/ $/, ''), (right ? l.right : l.left) - ox, l.top - oy + base);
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
    if (el.__src) { // กราฟ: คงสัดส่วนเดิม อยู่กลางกรอบ
      var c = el.__src, b = el.parentNode.getBoundingClientRect(), k = Math.min(b.width / c.width, b.height / c.height);
      if (c.width && c.height) ctx.drawImage(c, b.left - ox + (b.width - c.width * k) / 2, b.top - oy, c.width * k, c.height * k);
      return;
    }
    Array.prototype.forEach.call(el.childNodes, function (n) {
      if (n.nodeType === 3) drawText(ctx, n, cs, ox, oy, lo, hi);
      else if (n.nodeType === 1) drawEl(ctx, n, ox, oy, lo, hi);
    });
  }

  // รวมภาพ JPEG หน้าละภาพเป็นไฟล์ PDF
  function buildPdf(images) { // [{bin, w, h}]
    var parts = [], pos = 0, offs = [];
    var put = function (s) { parts.push(s); pos += s.length; };
    var obj = function (n, s) { offs[n] = pos; put(n + ' 0 obj\n' + s + '\nendobj\n'); };
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + images.length + ' /Kids [' + images.map(function (_, i) { return (3 + i * 3) + ' 0 R'; }).join(' ') + '] >>');
    images.forEach(function (im, i) {
      var n = 3 + i * 3, w = PT_W - 2 * PT_M, h = w * im.h / im.w;
      var c = 'q ' + w.toFixed(2) + ' 0 0 ' + h.toFixed(2) + ' ' + PT_M + ' ' + (PT_H - PT_M - h).toFixed(2) + ' cm /I Do Q';
      obj(n, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PT_W + ' ' + PT_H + '] /Resources << /XObject << /I ' + (n + 2) + ' 0 R >> >> /Contents ' + (n + 1) + ' 0 R >>');
      obj(n + 1, '<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream');
      obj(n + 2, '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bin.length + ' >>\nstream\n' + im.bin + '\nendstream');
    });
    var xref = pos, total = offs.length;
    put('xref\n0 ' + total + '\n0000000000 65535 f \n');
    for (var k = 1; k < total; k++) put(('0000000000' + offs[k]).slice(-10) + ' 00000 n \n');
    put('trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(pos), p = 0;
    parts.forEach(function (s) { for (var i = 0; i < s.length; i++) out[p++] = s.charCodeAt(i); });
    return out;
  }

  function make(root, name) {
    var box = cloneForA4(root);
    try {
      var b = box.getBoundingClientRect(), cv = document.createElement('canvas'), ctx = cv.getContext('2d');
      cv.width = Math.round(W * SCALE);
      var images = pageBreaks(box, b.top).map(function (pg) {
        cv.height = Math.ceil((pg[1] - pg[0]) * SCALE);   // ตั้งขนาดใหม่ = ล้างภาพเดิม
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.setTransform(SCALE, 0, 0, SCALE, 0, -pg[0] * SCALE);
        drawEl(ctx, box, b.left, b.top, pg[0], pg[1]);
        return { bin: atob(cv.toDataURL('image/jpeg', 0.9).split(',')[1]), w: cv.width, h: cv.height };
      });
      cv.width = cv.height = 0; // คืนหน่วยความจำ (Safari)
      return new File([buildPdf(images)], name, { type: 'application/pdf' });
    } finally { box.remove(); }
  }

  global.MddPdf = { make: make };
})(window);
