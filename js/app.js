/* MDD — แอปติดตามอาการ (ข้อมูลอยู่ในเครื่องเท่านั้น) */
(function () {
  'use strict';
  var C = window.Core, DB = window.DB, J = window.Jelly, CH = window.Charts;
  var Q = null;
  var view = document.getElementById('view');
  var charts = [];
  var calmReasons = {};
  var session = null;      // แบบประเมินที่กำลังตอบ
  var lastResult = null;   // ผลที่เพิ่งบันทึก (ไว้แสดงหน้าผล)

  var DISCLAIMER = 'แอปนี้ใช้ติดตามอาการ ไม่ใช่การวินิจฉัย และไม่ใช้แทนการพบแพทย์';
  var CMP = { better: 'ดีขึ้น', same: 'คงที่', worse: 'แย่ลง' };

  // ---------- ตัวช่วย ----------
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { return C.appDay(new Date()); }  // วันใหม่เริ่มตี 4
  function thaiDate(k) { return C.parseKey(k).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }); }
  function thaiShort(k) { return C.parseKey(k).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }); }
  function thaiMonth(mk) { return C.parseKey(mk + '-01').toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }); }
  function fmt(v) { return v === null || v === undefined ? '–' : (Math.round(v * 10) / 10).toLocaleString('th-TH', { maximumFractionDigits: 1 }); }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }
  function setCalm(key, on) { if (on) calmReasons[key] = 1; else delete calmReasons[key]; J.setCalm(Object.keys(calmReasons).length > 0); }
  function sortByAt(a, b) { return a.at < b.at ? -1 : 1; }

  function cleanup() {
    charts.forEach(function (c) { c.destroy(); }); charts = [];
    view.querySelectorAll('.jelly').forEach(function (el) { J.destroy(el); });
    document.querySelectorAll('.quiz-deco').forEach(function (el) { J.destroy(el); });
    setCalm('page', false);
  }
  function mountJelly(sel, type, opts) {
    var host = view.querySelector(sel); if (!host) return null;
    var el = J.create(type, opts); host.appendChild(el); return el;
  }
  function cluster(sel) {
    // กองเยลลี่เบียดกันเป็นก้อนเดียว ตัวหลังโผล่พ้นหัวตัวหน้า (ไม่เอียง): [ชนิด, left %, top px, ขนาด, เอียง°, ชั้น]
    var layout = [
      ['moon', 17, 22, 82, 0, 1], ['cloud', 37, 4, 98, 0, 1], ['peach', 59, 24, 88, 0, 1],
      ['pebble', 3, 78, 94, 0, 2], ['sprout', 71, 70, 92, 0, 2],
      ['mochi', 17, 96, 106, 0, 3], ['yolk', 56, 98, 104, 0, 3], ['drop', 35, 66, 122, 0, 4]
    ];
    var host = view.querySelector(sel);
    layout.forEach(function (p) {
      var el = J.create(p[0], { size: p[3] });
      el.style.left = p[1] + '%'; el.style.top = p[2] + 'px'; el.style.zIndex = p[5];
      if (p[4]) el.style.transform = 'rotate(' + p[4] + 'deg)';
      host.appendChild(el);
    });
  }

  // ---------- ข้อความกำกับ ----------
  function sourceBlock(type) {
    var ins = Q.instruments[type], s = Q.sources;
    if (type === 'extra') {
      var dc = s.daily_checklist;
      return '<div class="source"><b>' + esc(ins.name) + '</b><br>' +
        'ที่มา: ' + esc(dc.title) + ' (' + esc(dc.version) + ', ' + esc(dc.dated) + ') — ' + esc(dc.provider) + '<br>' +
        'ช่วงเวลาที่ถาม: ' + esc(ins.recallPeriod) + '</div>' +
        '<div class="notice">' + esc(ins.officialStatusNotice) + '</div>';
    }
    if (type === 'daily') {
      return '<div class="source"><b>' + esc(ins.name) + '</b><br>' +
        'คำถาม: 9Q — ' + esc(s.dmh_manual.publisher) + '<br>' +
        'ถามรายวันตาม: Torous J et al., JMIR Ment Health 2015;2(1):e8<br>' +
        'สเกล 1–5 ตาม: Bauer AM et al., J Med Internet Res 2018;20(6):e10001 (งานวิจัยถามถึง "เมื่อวาน")<br>' +
        'ช่วงเวลาที่ถาม: ' + esc(ins.recallPeriod) + '</div>' +
        '<div class="notice">' + esc(ins.officialStatusNotice) + '<br>' + esc(ins.helperNotice) + '</div>';
    }
    return '<div class="source"><b>' + esc(ins.name) + '</b><br>' +
      'หน่วยงาน: ' + esc(ins.publisher) + (ins.developer ? '<br>ผู้พัฒนา: ' + esc(ins.developer) : '') + '<br>' +
      'ช่วงเวลาที่ถามย้อนหลัง: ' + esc(ins.recallPeriod) + '<br>' +
      'ที่มา: ' + esc(s.dmh_manual.title) + ' (' + esc(s.dmh_manual.publisher) + ')</div>' +
      (ins.helperNotice ? '<div class="notice">' + esc(ins.helperNotice) + '</div>' : '');
  }
  function helpCardHtml() {
    return Q.helplines.map(function (h) {
      return '<a class="btn call" href="tel:' + esc(h.number) + '"><span class="call-in">โทร ' + esc(h.number) +
        '<small>' + esc(h.name) + (h.hours ? ' (' + esc(h.hours) + ')' : '') + '</small></span></a>';
    }).join('');
  }
  function helpCard() {
    return '<section class="card help-card"><h2>ขอความช่วยเหลือได้ทันที</h2>' +
      '<p class="muted">กดปุ่มเพื่อโทรออก</p>' + helpCardHtml() + '</section>';
  }
  // หัวข้อหน้า + เยลลี่ 1 ตัวข้างหัวข้อ (ไม่ออกใน PDF)
  function pageTitle(title, jelly) {
    return '<div class="title-row"><h1>' + esc(title) + '</h1><div class="title-jelly no-print" data-j="' + jelly + '" aria-hidden="true"></div></div>';
  }
  function mountTitles() {
    view.querySelectorAll('.title-jelly[data-j]').forEach(function (h) {
      if (!h.firstChild) h.appendChild(J.create(h.getAttribute('data-j')));
    });
  }
  function disclaimer() { return '<p class="disclaimer">' + esc(DISCLAIMER) + '</p>'; }

  // ---------- กระดิ่งแจ้งเตือน ----------
  var ERR_TEXT = { range: 'มีข้อที่คะแนนอยู่นอกช่วงที่กำหนด', total: 'คะแนนรวมไม่ตรงกับผลบวกของแต่ละข้อ', future: 'วันที่ของข้อมูลยังมาไม่ถึง ตรวจวันที่ของเครื่อง', hours: 'ชั่วโมงหลับอยู่นอก 0–24' };
  function loadAlerts() {
    return Promise.all([DB.all('daily'), DB.all('assessments'), DB.getMeta('meds', []), DB.getMeta('visits', []), DB.getMeta('startDate', null), DB.getMeta('lastBackup', null), DB.getMeta('alertsOff', []), DB.getMeta('questions', [])]).then(function (r) {
      return C.alerts(Q, { daily: r[0], assessments: r[1], meds: r[2], visits: r[3], startDate: r[4], lastBackup: r[5], off: r[6], questions: r[7] }, today());
    });
  }
  function alertView(a) {
    var t = today(), yest = C.addDays(t, -1);
    var dayName = function (d) { return d === t ? 'วันนี้ (' + thaiShort(d) + ')' : d === yest ? 'เมื่อวาน (' + thaiShort(d) + ')' : thaiShort(d); };
    switch (a.kind) {
      case '8q': return { tag: 'ต้องตัดสินใจ', c: 'red', title: '8Q ยังไม่ได้ทำ', text: 'ผล 9Q วันที่ ' + thaiDate(a.q9.date) + ' มากกว่า 7 จึงต่อด้วยแบบประเมิน 8Q', links: [['ทำ 8Q', '#/quiz/8q']] };
      case 'wrong':
        var fut = a.errors.indexOf('future') >= 0;
        return { tag: 'ข้อมูลผิด', c: 'red', title: 'รายวันของ ' + thaiDate(a.date), text: a.errors.map(function (e) { return ERR_TEXT[e]; }).join(' · '), links: fut ? [] : [['แก้ไข', '#/quiz/daily/' + a.date]] };
      case 'missing': return { tag: 'ลืมกรอก', c: 'amber', title: 'แบบรายวันยังไม่ได้กรอก ' + a.dates.length + ' วัน', text: 'กดวันที่เพื่อกรอก', links: a.dates.map(function (d) { return [dayName(d), '#/quiz/daily/' + d]; }) };
      case '9q': return { tag: 'ถึงกำหนด', c: 'amber', title: 'แบบประเมิน 9Q', text: a.dueDate ? 'วันที่ต้องตอบ ' + thaiDate(a.dueDate) : 'ยังไม่เคยทำ · วันที่ต้องตอบ วันนี้ (' + thaiDate(t) + ')', links: [['ทำ 9Q', '#/quiz/9q']] };
      case 'bed': return { tag: 'ยาก่อนนอน', c: 'amber', title: 'ยังไม่ได้ติ๊กยาก่อนนอน ' + a.dates.length + ' วัน', text: 'กินแล้วหรือไม่ได้กิน กดวันที่เพื่อติ๊ก', links: a.dates.map(function (d) { return [dayName(d), '#/quiz/daily/' + d + '/meds']; }) };
      case 'part':
        var ex = a.days.some(function (x) { return x.extra; }), md = a.days.some(function (x) { return x.meds; });
        return { tag: 'กรอกไม่ครบ', c: 'blue', title: 'แบบรายวัน ' + a.days.length + ' วัน', text: [ex ? 'บันทึกเพิ่มเติมตอบไม่ครบทุกข้อ (ไม่บังคับ)' : '', md ? 'ยังไม่ได้บันทึกยาของวันนี้' : ''].filter(Boolean).join(' · ') + ' · กดวันที่เพื่อกรอกต่อ', links: a.days.map(function (x) { return [dayName(x.date), '#/quiz/daily/' + x.date + '/more']; }) };
      case 'visit': return { tag: 'นัดหมาย', c: 'blue', title: a.days ? 'พรุ่งนี้พบหมอ' : 'วันนี้พบหมอ', text: thaiDate(a.date) + (a.asks ? ' · มีคำถามที่ยังไม่ได้ถาม ' + a.asks + ' ข้อ' : ''), links: [['เปิดสรุปให้แพทย์', '#/doctor']].concat(a.asks ? [['ดูคำถามถึงหมอ', '#/doctor/questions']] : []) };
      default: return { tag: 'สำรองข้อมูล', c: 'blue', title: a.last ? 'ไม่ได้สำรองข้อมูลเกิน 30 วัน' : 'ยังไม่เคยสำรองข้อมูล', text: (a.last ? 'ครั้งล่าสุด ' + thaiDate(a.last) + ' · ' : '') + 'ข้อมูลอยู่ในเครื่องนี้เท่านั้น', links: [['ไปหน้าตั้งค่า', '#/settings']] };
    }
  }
  function refreshBell() {
    return loadAlerts().then(function (list) {
      var n = C.alertCount(list), el = document.getElementById('bellN');
      el.hidden = !n; el.textContent = n > 99 ? '99+' : n;
      document.getElementById('bell').setAttribute('aria-label', 'การแจ้งเตือน ' + n + ' รายการ');
      return list;
    });
  }
  function openAlerts() {
    refreshBell().then(function (list) {
      var close = sheet('<h2>การแจ้งเตือน</h2><div class="alerts">' + (list.length ? list.map(function (a) {
        var v = alertView(a);
        return '<section class="al al-' + v.c + '" data-kind="' + a.kind + '"><span class="al-tag">' + esc(v.tag) + '</span><h3>' + esc(v.title) + '</h3><p class="muted">' + esc(v.text) + '</p>' +
          '<div class="al-act">' + v.links.map(function (l) { return '<button class="al-go" data-go="' + esc(l[1]) + '">' + esc(l[0]) + '</button>'; }).join('') +
          (a.off ? '<button class="al-off" data-off="' + esc(a.off.join(',')) + '">ไม่ต้องเตือนอีก</button>' : '') + '</div></section>';
      }).join('') : '<p class="muted">ไม่มีเรื่องที่ต้องแจ้งเตือน</p>') + '</div><button class="btn-text" data-v="close">ปิด</button>');
      var box = document.querySelector('.alerts');
      box.addEventListener('click', function (e) {
        var g = e.target.closest('[data-go]'), o = e.target.closest('[data-off]');
        if (g) {
          var h = g.getAttribute('data-go');
          if (h === '#/quiz/8q') session = null;   // เริ่ม 8Q ใหม่ตั้งแต่ข้อแรก
          close(); go(h);
        } else if (o) {
          DB.getMeta('alertsOff', []).then(function (off) { return DB.setMeta('alertsOff', off.concat(o.getAttribute('data-off').split(','))); }).then(function () { close(); openAlerts(); });
        }
      });
    });
  }
  document.getElementById('bell').addEventListener('click', openAlerts);
  document.addEventListener('visibilitychange', function () { if (document.hidden || !Q) return; if (homeDay && location.hash === '#/home' && homeDay !== today()) render(); else refreshBell(); });

  // ---------- แผ่นล่าง (sheet) ----------
  function sheet(html, onClose) {
    var bd = document.createElement('div');
    bd.className = 'sheet-backdrop';
    bd.innerHTML = '<div class="sheet" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(bd);
    function close(v) { bd.remove(); if (onClose) onClose(v); }
    bd.addEventListener('click', function (e) {
      if (e.target === bd) close(null);
      var b = e.target.closest('[data-v]'); if (b) close(b.getAttribute('data-v'));
    });
    return close;
  }
  function confirmSheet(title, text, okLabel, danger) {
    return new Promise(function (res) {
      sheet('<h2>' + esc(title) + '</h2><p class="muted">' + esc(text) + '</p>' +
        '<button class="btn ' + (danger ? 'danger' : '') + '" data-v="ok">' + esc(okLabel) + '</button>' +
        '<button class="btn-text" data-v="cancel">ยกเลิก</button>', function (v) { res(v === 'ok'); });
    });
  }
  function openHelp() {
    setCalm('sheet', true);
    sheet('<h2>ต้องการความช่วยเหลือตอนนี้</h2><p class="muted">กดปุ่มเพื่อโทรออก</p>' + helpCardHtml() +
      '<button class="btn-text" data-v="close">ปิด</button>', function () { setCalm('sheet', false); });
  }
  document.getElementById('helpFab').addEventListener('click', openHelp);

  // ---------- Onboarding ----------
  var OB = [
    { jelly: 'drop', badge: 'ยินดีต้อนรับ', title: 'MDD', text: 'บันทึกอาการสั้นๆ ทุกวัน ทำแบบประเมิน 9Q ทุก 2 สัปดาห์ แล้วดูกราฟและสรุปรายเดือนเพื่อนำไปคุยกับแพทย์' },
    { jelly: 'mochi', badge: 'ความเป็นส่วนตัว', title: 'ข้อมูลอยู่ในเครื่องนี้เท่านั้น', text: 'แอปไม่ส่งข้อมูลออกนอกเครื่อง Safari อาจลบข้อมูลของเว็บที่ไม่ได้เปิดใช้นาน จึงควรสำรองข้อมูลเป็นไฟล์ไว้เป็นระยะ (เมนูตั้งค่า)' },
    { jelly: 'yolk', badge: 'ข้อจำกัด', title: 'ไม่ใช่การวินิจฉัย', text: DISCLAIMER + ' หากต้องการความช่วยเหลือ กดปุ่ม "ต้องการความช่วยเหลือตอนนี้" ด้านบนได้ทุกหน้า' }
  ];
  function vOnboarding() {
    view.innerHTML = '<div class="ob"><div class="ob-stage" id="obStage"></div>' +
      '<div class="ob-track" id="obTrack">' + OB.map(function (p) {
        return '<section class="ob-page"><span class="badge">' + esc(p.badge) + '</span><h1>' + esc(p.title) + '</h1><p class="muted" style="font-size:16px">' + esc(p.text) + '</p></section>';
      }).join('') + '</div>' +
      '<div class="dots" id="obDots">' + OB.map(function () { return '<span></span>'; }).join('') + '</div>' +
      '<button class="btn" id="obNext">ถัดไป</button><button class="btn-text" id="obSkip">ข้าม</button></div>';
    var track = view.querySelector('#obTrack'), stage = view.querySelector('#obStage');
    var idx = -1, cur = null;
    function show(i) {
      if (i === idx) return;
      idx = i;
      var el = J.create(OB[i].jelly);
      if (cur) {
        var old = cur; old.classList.add('leave'); setTimeout(function () { J.destroy(old); }, 300);
        el.classList.add('enter');
        requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.remove('enter'); }); });
      }
      stage.appendChild(el); cur = el;
      view.querySelectorAll('#obDots span').forEach(function (d, k) { d.classList.toggle('on', k === i); });
      view.querySelector('#obNext').textContent = i === OB.length - 1 ? 'เริ่มใช้งาน' : 'ถัดไป';
      view.querySelector('#obSkip').style.visibility = i === OB.length - 1 ? 'hidden' : 'visible';
    }
    show(0);
    track.addEventListener('scroll', function () {
      var i = Math.round(track.scrollLeft / track.clientWidth);
      show(Math.max(0, Math.min(OB.length - 1, i)));
    }, { passive: true });
    function finish() {
      Promise.all([DB.setMeta('onboarded', true), DB.getMeta('startDate', null)]).then(function (r) {
        return r[1] ? null : DB.setMeta('startDate', today());
      }).then(function () { go('#/home'); });
    }
    view.querySelector('#obNext').addEventListener('click', function () {
      if (idx >= OB.length - 1) return finish();
      track.scrollTo({ left: (idx + 1) * track.clientWidth, behavior: 'smooth' });
      show(idx + 1);
    });
    view.querySelector('#obSkip').addEventListener('click', finish);
  }

  // ---------- หน้าหลัก ----------
  var homeDay = null;  // เปิดแอปค้างข้ามวัน → วาดหน้าหลักใหม่เป็นวันปัจจุบัน
  function vHome() {
    homeDay = today();
    return Promise.all([DB.all('daily'), DB.all('assessments')]).then(function (r) {
      var daily = r[0].sort(function (a, b) { return a.date < b.date ? -1 : 1; }), as = r[1].sort(sortByAt);
      var t = today(), rec = C.dailyRecordDate(Q, t);
      var todayRec = daily.filter(function (d) { return d.date === rec; })[0];
      var n9 = C.next9q(Q, as, t);
      var last9 = as.filter(function (a) { return a.type === '9q'; }).pop();
      var last8 = as.filter(function (a) { return a.type === '8q'; }).pop();
      var lastD = daily[daily.length - 1];
      var severe = (last9 && last9.severe) || (last8 && last8.severe);
      setCalm('page', !!severe);

      var D = Q.instruments, mx = function (k) { return D[k].totalScoreRange[1]; };
      var h = '<h1>MDD</h1><p class="muted">' + esc(thaiDate(t)) + '</p>';
      h += '<div class="hslot"><section class="card tint-mint"><h2>วันนี้</h2><p class="muted">แบบประเมินรายวัน · ถามถึงวันนี้ (' + esc(thaiDate(rec)) + ')' + (C.dateKey(new Date()) !== t ? '<br>ก่อนตี 4 ยังนับเป็นวันนี้' : '') + '</p>';
      if (todayRec) {
        h += '<div class="hrow"><span>ตอบแล้ว</span><span class="big-num">' + todayRec.total + '<small> / ' + mx('daily') + '</small></span>' +
          '<a class="btn light" href="#/quiz/daily">แก้ไขคำตอบ</a></div>';
      } else {
        h += '<a class="btn" href="#/quiz/daily">เริ่มตอบ (' + D.daily.items.length + ' ข้อ)</a>';
      }
      h += '</section>' + perch(['moon', 'cloud', 'peach']) + '</div>';

      h += '<div class="hslot"><section class="card tint-lav' + (n9.last && n9.due ? ' due-banner' : '') + '">';
      if (!n9.last) h += '<h2>แบบประเมิน 9Q</h2><p class="muted">วันที่ต้องตอบ <b>วันนี้ ' + esc(thaiDate(t)) + '</b><br>ยังไม่เคยทำ · ทำทุก ' + n9.every + ' วัน</p><a class="btn" href="#/quiz/9q">ทำแบบประเมิน 9Q</a>';
      else if (n9.due) h += '<h2>ถึงเวลาทำแบบประเมิน 9Q</h2><p class="muted">ครบ ' + n9.every + ' วันแล้ว · วันที่ต้องตอบ <b>' + esc(thaiDate(n9.dueDate)) + '</b><br>ครั้งล่าสุด ' + esc(thaiDate(n9.last.date)) + '</p><a class="btn" href="#/quiz/9q">ทำแบบประเมิน 9Q</a>';
      else h += '<h2>แบบประเมิน 9Q</h2><div class="hrow"><span class="muted">ครั้งถัดไปในอีก</span><span class="big-num">' + n9.remaining + '<small> วัน</small></span></div>' +
        '<p class="hdue">วันที่ต้องตอบ <b>' + esc(thaiDate(n9.dueDate)) + '</b></p>' +
        '<p class="muted small">ครั้งล่าสุด ' + esc(thaiDate(n9.last.date)) + '</p>';
      h += '</section>' + perch(['pebble', 'mochi']) + '</div>';

      var cell = function (k, x) {
        return '<div><span class="muted small">' + (k === 'daily' ? 'รายวัน' : k.toUpperCase()) + '</span><span class="sc">' + (x ? x.total + '<small> / ' + mx(k) + '</small>' : '–') + '</span>' +
          '<span class="muted sub">' + (x ? (x.label ? esc(x.label) + '<br>' : '') + esc(thaiShort(x.date)) : 'ยังไม่มีข้อมูล') + '</span></div>';
      };
      h += '<div class="hslot"><section class="card tint-peach"><h2>คะแนนล่าสุด</h2><div class="score3">' +
        cell('daily', lastD) + cell('9q', last9) + cell('8q', last8) + '</div></section>' + perch(['sprout', 'drop', 'yolk']) + '</div>';
      h = '<div class="home" id="homeCluster">' + h + '</div>' + disclaimer();
      view.innerHTML = h;
      view.querySelectorAll('.perch i').forEach(function (el) { el.appendChild(J.create(el.getAttribute('data-j'), { size: 80 })); });
    });
  }
  // เยลลี่เกาะขอบบนของการ์ด (หน้าหลัก)
  function perch(list) {
    return '<div class="perch" aria-hidden="true">' + list.map(function (j) { return '<i data-j="' + j + '"></i>'; }).join('') + '</div>';
  }
  function kv(k, v, sub) {
    return '<div class="kv"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + '<span class="muted small">' + esc(sub) + '</span></span></div>';
  }

  // ---------- หน้าตอบคำถาม ----------
  var MED_STEP = { id: '__meds', meds: true };  // ขั้นบันทึกยา ต่อท้ายแบบรายวัน (มีเมื่อตั้งรายการยาไว้)
  var EXTRA_STEP = { id: '__extra', extra: true };  // บันทึกเพิ่มเติม (แบบบันทึกส่วนตัว) ทุกข้อในหน้าเดียว ต่อจากข้อ 9
  var NOTE_STEP = { id: '__note' };  // โน้ตของวัน + คำถามถึงหมอ (ไม่บังคับ) หน้าสุดท้ายของแบบรายวัน
  // แบบรายวันของวันไหน: ปกติ = วันนี้, กรอกย้อนหลัง/แก้ไข = วันที่เลือก
  function recDate() { return (session && session.rec) || C.dailyRecordDate(Q, today()); }
  // กรอกย้อนหลัง: ระบุวันที่แทนคำว่า "วันนี้" (ผู้ใช้ยืนยัน)
  function dayText(txt) {
    return session && session.forDate ? String(txt).replace(/วันนี้\s*/g, 'วันที่ ' + thaiDate(session.forDate) + ' ').trim() : txt;
  }
  // เรื่องการนอน: ระบุคืนให้ชัด เช่น เมื่อคืน (คืนวันที่ 22 ธ.ค. 69 ถึงเช้าวันที่ 23 ธ.ค. 69)
  function nightText(txt) {
    var rec = recDate(), n = 'คืนวันที่ ' + thaiShort(C.addDays(rec, -1)) + ' ถึงเช้าวันที่ ' + thaiShort(rec);
    return String(txt).replace('เมื่อคืน', session && session.forDate ? n : 'เมื่อคืน (' + n + ')');
  }
  function dailyLabel(it, o) { return (it.helperLabels && it.helperLabels[o.score]) || o.label || o.helperLabel || ''; }
  function startSession(type, extra) {
    session = { type: type, idx: 0, answers: {}, helpShown: false, sid: Date.now() + Math.random() };
    if (extra) for (var k in extra) session[k] = extra[k];
  }
  function sessionItems() {
    var ins = Q.instruments[session.type];
    if (session.type === 'daily') {
      var list = Q.instruments.extra ? ins.items.concat([EXTRA_STEP]) : ins.items.slice();
      return (session.meds && session.meds.length ? list.concat([MED_STEP]) : list).concat([NOTE_STEP]);
    }
    return session.type === '8q' ? C.items8q(Q, session.answers) : ins.items;
  }
  function optionsFor(item) {
    var ins = Q.instruments[session.type];
    if (session.type === 'daily') return ins.options.map(function (o) { return { v: o.score, n: o.score, label: dailyLabel(item, o), eg: item.hideExamples ? null : o.example }; });
    if (session.type === '9q') return ins.options.map(function (o) { return { v: o.score, n: o.score, label: o.label, eg: o.example }; });
    var opts = item.options || ins.options;
    return opts.map(function (o) { return { v: o.key, n: item.scores[o.key], label: o.label }; });
  }
  // ---------- แก้ไขคำตอบของวันที่ตอบแล้ว: เลือกข้อ → แก้ → บันทึกทันที → กลับมาที่รายการ ----------
  var editQ = Promise.resolve();   // บันทึกเรียงตามลำดับ
  function medState(s) { return JSON.stringify(s.meds.map(function (m) { return medCopy(m, m.taken); })); }
  function editState(s) {
    return JSON.stringify([s.answers, s.extra, medState(s), s.note, s.asks.filter(function (q) { return q.id || q.text.trim(); })]);
  }
  function dailyRow(s) {
    var r = C.scoreDaily(Q, s.answers), now = new Date().toISOString();
    var row = { date: s.rec, total: r.total, helpCard: r.helpCard, answeredOn: today(),
                createdAt: s.existing ? s.existing.createdAt : now, updatedAt: now };
    Q.instruments.daily.items.forEach(function (it) { row[it.id] = s.answers[it.id]; });
    if (s.existing ? s.existing.backfill : s.forDate) row.backfill = true;
    if (s.extra && Object.keys(s.extra).length) row.extra = JSON.parse(JSON.stringify(s.extra));
    if (s.meds.length && (!s.edit || s.medsOn)) row.meds = s.meds.map(function (m) { return medCopy(m, m.taken); });
    if (s.note.text.trim()) row.note = { text: s.note.text.trim(), share: s.note.share };
    return row;
  }
  function writeDaily(row, asks, newId) {
    return DB.put('daily', row).then(function () { return DB.getMeta('questions', []); })
      .then(function (list) { return asks.length ? DB.setMeta('questions', C.mergeQuestions(list, asks, row.date, newId)) : null; })
      .then(function () { return refreshReports(row.date); });
  }
  function badScore(v) { return Q.instruments.daily.options.every(function (o) { return o.score !== v; }); }
  function saveEdit(force) {
    var s = session;
    if (!s || !s.edit || (!force && editState(s) === s.saved)) return;
    if (Q.instruments.daily.items.some(function (it) { return badScore(s.answers[it.id]); })) { s.msg = 'ยังไม่ได้บันทึก แก้ข้อที่ขึ้นว่า "ต้องแก้" ให้ครบก่อน'; return; }
    if (medState(s) !== s.meds0) s.medsOn = true;
    var row = dailyRow(s), newId = 'q' + Date.now(), asks = s.asks.map(function (q) { return { id: q.id, text: q.text }; });
    s.asks.forEach(function (q, i) { if (!q.text.trim()) delete q.id; else if (!q.id) q.id = newId + '-' + i; });  // บันทึกซ้ำแล้วไม่เกิดคำถามซ้ำ
    s.existing = row; s.saved = editState(s); s.msg = 'กำลังบันทึก';
    var show = function (t) { s.msg = t; var el = session === s && view.querySelector('#edMsg'); if (el) el.textContent = t; };
    editQ = editQ.then(function () { return writeDaily(row, asks, newId); })
      .then(function () { show('บันทึกแล้ว'); }, function (e) { s.saved = ''; show('บันทึกไม่สำเร็จ ' + (e && e.message || '')); });
  }
  function toEditList(force) { saveEdit(force); session.list = true; renderQuiz(); }
  function medCount(s) {
    if (!s.medsOn) return 'ยังไม่ได้บันทึก';
    var n = function (v) { return s.meds.filter(function (m) { return m.taken === v; }).length; };
    return [[true, 'กินแล้ว'], [false, 'ไม่ได้กิน'], [null, 'ยังไม่ติ๊ก']].filter(function (x) { return n(x[0]); }).map(function (x) { return x[1] + ' ' + n(x[0]); }).join(' · ');
  }
  function renderEditList() {
    var s = session, ins = Q.instruments.daily, errs = C.dailyErrors(Q, s.existing, today());
    var rows = sessionItems().map(function (it, i) {
      var name, val, sub = '';
      if (it === EXTRA_STEP) { name = 'บันทึกเพิ่มเติม'; sub = 'ตอบ ' + Object.keys(s.extra).length + ' / ' + Q.instruments.extra.items.length + ' ข้อ'; }
      else if (it === MED_STEP) { name = 'บันทึกยา'; sub = medCount(s); }
      else if (it === NOTE_STEP) {
        var n = s.asks.filter(function (q) { return q.text.trim(); }).length;
        name = 'โน้ตและคำถามถึงหมอ'; sub = (s.note.text.trim() ? 'มีโน้ต' : 'ไม่มีโน้ต') + ' · คำถาม ' + n + ' ข้อ';
      } else {
        var o = ins.options.filter(function (x) { return x.score === s.answers[it.id]; })[0];
        name = (i + 1) + '. ' + it.text; val = s.answers[it.id]; sub = o ? dailyLabel(it, o) : 'ต้องแก้';
      }
      return '<button class="ed-row" data-i="' + i + '"><span class="ed-t"><b>' + esc(name) + '</b><span class="muted small">' + esc(sub) + '</span></span>' +
        (val === undefined ? '' : '<span class="ed-v">' + esc(val) + '</span>') + '<span class="chev">›</span></button>';
    }).join('');
    view.querySelector('#qBody').innerHTML = '<p class="qcount q-side">' + esc(ins.name) + '</p><div class="qtext q-side" style="margin-bottom:4px">แก้ไขคำตอบ</div>' +
      '<p class="muted q-side">ข้อมูลของ ' + esc(thaiDate(s.rec)) + ' · แตะข้อที่ต้องการแก้ บันทึกให้ทันที</p><p class="muted small" id="edMsg" role="status">' + esc(s.msg || '') + '</p>' +
      (errs.length ? '<div class="notice">' + errs.map(function (e) { return esc(ERR_TEXT[e]); }).join(' · ') + '</div>' : '') +
      (errs.indexOf('total') >= 0 && errs.indexOf('range') < 0 ? '<button class="btn light" id="edSum">คำนวณคะแนนรวมใหม่</button>' : '') +
      '<section class="card tight"><div class="row"><span>คะแนนรวม</span><span class="big-num">' + esc(s.existing.total) + '<small> / ' + ins.totalScoreRange[1] + '</small></span></div></section>' +
      '<section class="card tight ed-list">' + rows + '</section>' + (s.existing.helpCard ? helpCard() : '') +
      '<button class="btn" id="edDone">เสร็จ</button>' + sourceBlock('daily') + disclaimer() + '<div class="quiz-pad"></div>';
    view.querySelectorAll('.ed-row').forEach(function (b) {
      b.addEventListener('click', function () { s.idx = +b.getAttribute('data-i'); s.list = false; s.helpShown = false; s.msg = ''; renderQuiz(); });
    });
    var sum = view.querySelector('#edSum'); if (sum) sum.addEventListener('click', function () { toEditList(true); });
    view.querySelector('#edDone').addEventListener('click', function () { go('#/home'); });
  }
  window.addEventListener('pagehide', function () { saveEdit(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveEdit(); });

  // date: กรอกย้อนหลัง/แก้ไขของวันนั้น, part: 'more' = ไปที่บันทึกเพิ่มเติมเลย, 'meds' = ไปที่บันทึกยาเลย, 'note' = ไปที่โน้ตเลย
  function vQuiz(type, date, part) {
    var cur = C.dailyRecordDate(Q, today()), forDate = type === 'daily' && date && date !== cur ? date : null;
    if (type === 'daily' && session && session.type === 'daily' && (session.rec !== (forDate || cur) || part)) session = null;
    if (!session || session.type !== type) {
      if (type === '8q') {   // เปิดจากผล 9Q หรือจากกระดิ่งเมื่อ 8Q ยังค้างอยู่
        return DB.all('assessments').then(function (as) {
          var p = C.pending8q(Q, as);
          if (!p) { go('#/home'); return; }
          lastResult = { q9: p };
          startSession('8q', { linkedTo: p.id });
          renderQuiz();
        });
      }
      startSession(type, type === 'daily' ? { forDate: forDate, rec: forDate || cur } : null);  // ล็อกวันไว้ตั้งแต่เริ่มตอบ
      if (type === 'daily') {
        session.extra = {};
        var rec = recDate();
        return Promise.all([DB.get('daily', rec), DB.getMeta('meds', []), DB.getMeta('questions', []), DB.all('daily')]).then(function (x) {
          var r = x[0];
          // ย้อนหลังได้ 7 วัน; เก่ากว่านั้นเปิดได้เฉพาะรายการที่ข้อมูลผิด
          if (forDate && !C.canFillDaily(Q, forDate, today()) && !(r && forDate < today() && C.dailyErrors(Q, r, today()).length)) { session = null; go('#/home'); return; }
          if (r && C.isCurrentDaily(Q, r)) {
            Q.instruments.daily.items.forEach(function (it) { session.answers[it.id] = r[it.id]; });
            session.existing = r;
            if (r.extra) for (var ek in r.extra) session.extra[ek] = r.extra[ek];
          }
          session.note = { text: (r && r.note && r.note.text) || '', share: !!(r && r.note && r.note.share) };
          session.asks = C.openQuestions(x[2]).filter(function (q) { return q.date === rec; }).map(function (q) { return { id: q.id, text: q.text }; });
          var saved = r && r.meds && r.meds.length;
          session.meds = (saved ? r.meds : C.medRows(x[1])).map(function (m) {
            return medCopy(m, saved ? m.taken : null);
          });
          session.lastAt = {}; C.MED_SLOTS.forEach(function (k) { session.lastAt[k] = C.lastMedTime(x[3], k, rec); });
          if (session.existing) {   // ตอบแล้ว = โหมดแก้ไข: เลือกข้อที่จะแก้ บันทึกทันทีทีละข้อ
            session.edit = true; session.list = !part; session.medsOn = !!saved;
            session.saved = editState(session); session.meds0 = medState(session);
          }
          if (part === 'more' && session.existing) session.idx = Q.instruments.daily.items.length;
          if (part === 'meds' && session.existing && session.meds.length) session.idx = sessionItems().indexOf(MED_STEP);
          if (part === 'note' && session.existing) session.idx = sessionItems().indexOf(NOTE_STEP);
          renderQuiz();
        });
      }
    }
    renderQuiz();
  }
  // เยลลี่ในหน้าคำถาม: [ตัวเดินตามแถบ, ตัวโผล่ข้างคำถาม, มุมล่างซ้าย, มุมล่างขวา] — 8Q ใช้น้อยตัวกว่าและอยู่ในโหมดสงบ
  var QUIZ_JELLIES = {
    daily: { walker: 'drop', peek: 'sprout', corners: ['peach', 'pebble'], tint: '#e3f8f1' },
    '9q': { walker: 'mochi', peek: 'moon', corners: ['yolk', 'cloud'], tint: '#efe8ff' },
    '8q': { walker: 'cloud', peek: null, corners: [null, 'pebble'], tint: '#eaf3fd' }
  };
  function quizSkeleton() {
    var cfg = QUIZ_JELLIES[session.type];
    view.innerHTML = '<div id="quizRoot" data-sid="' + session.sid + '" style="--opt-tint:' + cfg.tint + '">' +
      '<div class="quiz-top"><button class="back-btn" id="qBack">‹ ย้อนกลับ</button>' +
      '<div class="progress-wrap" aria-hidden="true"><div class="progress"><i></i></div><div class="walker" id="qWalker"></div></div></div>' +
      '<div class="q-head">' + (cfg.peek ? '<div class="peek" id="qPeek" aria-hidden="true"></div>' : '') + '<div id="qBody"></div></div></div>';
    setCalm('page', session.type === '8q');
    var w = J.create(cfg.walker, { tappable: false }); view.querySelector('#qWalker').appendChild(w);
    if (cfg.peek) view.querySelector('#qPeek').appendChild(J.create(cfg.peek));
    cfg.corners.forEach(function (t, i) {
      if (!t) return;
      var el = J.create(t);
      el.classList.add('quiz-deco', i === 0 ? 'corner-left' : 'corner-right');
      document.body.appendChild(el);
    });
    view.querySelector('#qBack').addEventListener('click', function () {
      if (session.edit) { if (session.list) go('#/home'); else toEditList(); return; }
      if (session.idx > 0) { session.idx--; renderQuiz(); }
      else { var t = session.type; session = null; go(t === '8q' ? '#/result' : '#/home'); }
    });
  }
  function quizJellies() {
    return Array.prototype.slice.call(document.querySelectorAll('#quizRoot .jelly, .quiz-deco'));
  }
  function renderQuiz() {
    var ins = Q.instruments[session.type];
    var items = sessionItems();
    if (session.idx >= items.length) session.idx = items.length - 1;
    var item = items[session.idx];
    var root = view.querySelector('#quizRoot');
    var fresh = !root || root.getAttribute('data-sid') !== String(session.sid);
    if (fresh) quizSkeleton();
    view.querySelector('.progress-wrap').style.visibility = session.edit ? 'hidden' : '';
    if (session.list) { renderEditList(); window.scrollTo(0, 0); return; }
    var pct = Math.round((session.idx + 1) / items.length * 100);
    view.querySelector('.progress i').style.width = pct + '%';
    var walker = view.querySelector('#qWalker');
    walker.style.left = pct + '%';
    if (!fresh) J.nudge(walker.querySelector('.jelly'));
    if (item === NOTE_STEP) { renderNoteStep(items.length); window.scrollTo(0, 0); return; }
    if (item.meds) { renderMedStep(session.idx + 1, items.length); window.scrollTo(0, 0); return; }
    if (item.extra) { renderExtraStep(session.idx + 1, items.length); window.scrollTo(0, 0); return; }
    var stem = ins.stem ? '<p class="muted q-side">' + esc(item.recall === 'night' ? nightText(ins.nightStem) : dayText(ins.stem)) + '</p>' : '';
    if (session.type === 'daily' && !session.forDate) stem = '<p class="muted small q-side">ข้อมูลของ ' + esc(thaiDate(recDate())) + '</p>' + stem;
    if (session.forDate) stem = '<p class="notice">' + (C.canFillDaily(Q, session.forDate, today()) ? 'กรอกย้อนหลัง' : 'แก้ไขข้อมูล') + ' · วันที่ ' + esc(thaiDate(session.forDate)) + '</p>' + stem;
    var pre = session.type === '8q' && session.idx === 0 ? '<p class="notice">ผล 9Q มากกว่า 7 จึงต่อด้วยแบบประเมิน 8Q</p>' : '';
    view.querySelector('#qBody').innerHTML =
      '<p class="qcount q-side">' + esc(ins.name) + ' · ข้อ ' + (session.idx + 1) + ' / ' + items.length + '</p>' + pre + stem +
      '<div class="qtext q-side">' + esc(item.text) + '</div>' +
      '<div class="opts" role="group">' + optionsFor(item).map(function (o) {
        var sel = session.answers[item.id] === o.v;
        return '<button class="opt" data-v="' + esc(o.v) + '" aria-pressed="' + sel + '"><span class="n">' + esc(o.n) + '</span><span>' + esc(o.label) + (o.eg ? '<small>เช่น ' + esc(o.eg) + '</small>' : '') + '</span></button>';
      }).join('') + '</div>' +
      sourceBlock(session.type) + disclaimer() + '<div class="quiz-pad"></div>';
    view.querySelectorAll('.opt').forEach(function (b) {
      b.addEventListener('click', function () { choose(item, b.getAttribute('data-v')); });
    });
    window.scrollTo(0, 0);
  }
  function choose(item, raw) {
    var v = session.type === '8q' ? raw : +raw;
    session.answers[item.id] = v;
    if (session.type === '8q' && item.id === 's3' && v !== 'yes') delete session.answers.s3a;
    view.querySelectorAll('.opt').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === String(raw))); });
    quizJellies().forEach(function (el) { J.nudge(el); });
    saveEdit(true);   // โหมดแก้ไข: บันทึกทันทีที่เลือก (แตะคำตอบเดิม = คำนวณคะแนนรวมใหม่)
    // การ์ดช่วยเหลือแสดงทันทีเมื่อเข้าเงื่อนไข
    var trigger = false;
    if (session.type === '9q' && item.id === 'q9' && v > 0) trigger = true;
    if (session.type === 'daily') {
      var dm = /^(\w+)\s*>\s*(\d+)$/.exec(Q.instruments.daily.safety.showHelpCardWhen);
      if (dm && item.id === dm[1] && v > +dm[2]) trigger = true;
    }
    if (session.type === '8q') {
      var part = 0; C.items8q(Q, session.answers).forEach(function (it) { if (session.answers[it.id] in it.scores) part += it.scores[session.answers[it.id]]; });
      if (part >= 1) trigger = true;
    }
    var sid = session.sid;
    var next = function () {
      // ออกจากหน้าคำถามไปแล้ว (เช่น กดแท็บอื่นเร็วๆ) → ไม่แสดงข้อถัดไปทับหน้าใหม่
      if (!session || session.sid !== sid || !view.querySelector('#quizRoot[data-sid="' + sid + '"]')) return;
      if (session.edit) { toEditList(); return; }
      var items = sessionItems();
      if (session.idx < items.length - 1) { session.idx++; renderQuiz(); } else finishQuiz();
    };
    if (trigger && !session.helpShown) {
      session.helpShown = true;
      setCalm('sheet', true);
      setTimeout(function () {
        sheet('<h2>ขอความช่วยเหลือได้ทันที</h2><p class="muted">กดปุ่มเพื่อโทรออก หรือทำแบบประเมินต่อ</p>' + helpCardHtml() +
          '<button class="btn light" data-v="go">ทำแบบประเมินต่อ</button>', function () { setCalm('sheet', false); next(); });
      }, 200);
      return;
    }
    setTimeout(next, 220);
  }
  function finishQuiz() {
    var s = session, t = today(), now = new Date().toISOString();
    var p;
    if (s.type === 'daily') {
      var row = dailyRow(s);
      p = writeDaily(row, s.asks, 'q' + Date.now()).then(function () {
        lastResult = { daily: row, asks: s.asks.filter(function (q) { return q.text.trim(); }) }; return '#/result';
      });
    } else if (s.type === '9q') {
      var r9 = C.score9q(Q, s.answers);
      var a9 = { type: '9q', date: t, at: now, answers: s.answers, total: r9.total, level: r9.level, label: r9.label, helpCard: r9.helpCard, severe: r9.severe };
      p = DB.put('assessments', a9).then(function (id) {
        a9.id = id; lastResult = { q9: a9 };
        if (r9.needs8q) { startSession('8q', { linkedTo: id }); return '#/quiz/8q'; }
        return '#/result';
      });
    } else {
      var r8 = C.score8q(Q, s.answers);
      var a8 = { type: '8q', date: t, at: now, answers: s.answers, total: r8.total, level: r8.level, label: r8.label, helpCard: r8.helpCard, severe: r8.severe, linkedTo: s.linkedTo };
      p = DB.put('assessments', a8).then(function (id) { a8.id = id; lastResult = lastResult || {}; lastResult.q8 = a8; return '#/result'; });
    }
    if (s.type !== '9q' || !C.score9q(Q, s.answers).needs8q) session = null;
    saving(p);
  }

  // ---------- หน้าบันทึก ----------
  function saving(promise, title, text) {
    cleanup();
    document.body.classList.remove('has-tabs');
    view.innerHTML = '<div class="saving"><div id="savJ"></div><h1>' + esc(title || 'กำลังบันทึก') + '</h1><p class="muted">' + esc(text || 'ข้อมูลเก็บไว้ในเครื่องนี้เท่านั้น') + '</p></div>';
    var el = mountJelly('#savJ', 'drop', { tappable: false });
    el.classList.add('is-hop');
    var wait = new Promise(function (r) { setTimeout(r, 1200); });
    Promise.all([promise, wait]).then(function (r) { go(r[0]); }).catch(function (e) {
      view.innerHTML = '<h1>บันทึกไม่สำเร็จ</h1><p class="muted">' + esc(e && e.message) + '</p><a class="btn" href="#/home">กลับหน้าหลัก</a>';
    });
  }

  // ---------- หน้าผล ----------
  function vResult() {
    if (!lastResult) { go('#/home'); return; }
    var r = lastResult, h = '', help = false, severe = false;
    if (r.daily) {
      h += '<span class="badge">บันทึกแล้ว</span><h1>แบบประเมินรายวัน</h1><p class="muted">ข้อมูลของ ' + esc(thaiDate(r.daily.date)) + backTag(r.daily) + '</p>' +
        '<section class="card"><div class="row"><span>คะแนนรวม</span><span class="big-num">' + r.daily.total + '<small> / ' + Q.instruments.daily.totalScoreRange[1] + '</small></span></div>' +
        '<p class="muted small">' + esc(Q.instruments.daily.interpretationNote) + '</p></section>' +
        (r.daily.extra ? '<section class="card"><h3>' + esc(Q.instruments.extra.name) + '</h3>' + extraDayRows(r.daily.extra) + '</section>' : '') +
        (r.daily.meds ? '<section class="card"><h3>บันทึกยา</h3>' + medDayRows(r.daily.meds) + '</section>' : '') + noteCard(C.notesOf([r.daily])) +
        (r.asks && r.asks.length ? '<section class="card"><h3>คำถามถึงหมอ</h3>' + r.asks.map(function (q) { return '<div class="note-row">' + textLines(q.text) + '</div>'; }).join('') + '</section>' : '') + sourceBlock('daily') +
        (r.daily.extra ? sourceBlock('extra') : '');
      help = help || r.daily.helpCard;
    }
    [['q9', '9q'], ['q8', '8q']].forEach(function (p) {
      var a = r[p[0]]; if (!a) return;
      help = help || a.helpCard; severe = severe || a.severe;
    });
    if (help) h += helpCard();
    [['q9', '9q'], ['q8', '8q']].forEach(function (p) {
      var a = r[p[0]]; if (!a) return;
      var ins = Q.instruments[p[1]];
      h += '<section class="card"><h2>' + esc(ins.name) + '</h2>' +
        '<div class="row"><span>คะแนนรวม</span><span class="big-num">' + a.total + '<small> / ' + ins.totalScoreRange[1] + '</small></span></div>' +
        (a.label ? '<p style="font-weight:700;margin:6px 0 0">' + esc(a.label) + '</p>' : '') + '</section>' + sourceBlock(p[1]);
    });
    if (r.q9 || r.q8) h = '<span class="badge">บันทึกแล้ว</span><h1>ผลแบบประเมิน</h1>' + h;
    var calm = help || severe;
    view.innerHTML = '<div class="cluster" id="resCluster" aria-hidden="true"></div>' + h +
      '<a class="btn" href="#/home">กลับหน้าหลัก</a>' + disclaimer();
    setCalm('page', calm);
    cluster('#resCluster');
    if (!calm) setTimeout(function () { J.jumpAll(); }, 350);  // ทุกตัวกระโดดดีใจพร้อมกันครั้งเดียว
  }

  // ---------- บันทึกยา ----------
  function backTag(r) { return r.backfill ? ' (กรอกย้อนหลัง)' : ''; }
  function medLine(m) {
    return esc(m.mg) + ' mg × ' + esc(m.count) + ' เม็ด · ' + medWhen(m);
  }
  var SLOT = { am: 'เช้า', bed: 'ก่อนนอน' };
  function medWhen(m) { return m.slot ? SLOT[m.slot] : esc(m.time) + ' น.'; }  // time = ข้อมูลเดิมที่ใส่เป็นนาฬิกา
  function medCopy(m, taken) {
    var o = { id: m.id, name: m.name, mg: m.mg, count: m.count };
    if (m.slot) o.slot = m.slot; else o.time = m.time;
    o.taken = taken;
    if (taken === true && m.at) o.at = m.at;  // เวลาที่กินจริง 'HH:MM' (ไม่บังคับ)
    return o;
  }
  function medDayRows(meds) {
    return '<table class="t">' + meds.map(function (m) {
      return '<tr><td><b>' + esc(m.name) + '</b><br><span class="muted small">' + medLine(m) + '</span></td><td>' + (m.taken === null ? 'ยังไม่ได้ติ๊ก' : m.taken ? 'กินแล้ว' + (m.at ? ' ' + esc(m.at) + ' น.' : '') : 'ไม่ได้กิน') + '</td></tr>';
    }).join('') + '</table>';
  }
  // สรุปจำนวนวัน (ตัวเลขเท่านั้น ไม่ตีความ)
  function medCard(list) {
    if (!list || !list.length) return '';
    return '<section class="card"><h3>การกินยา</h3><p class="muted small">นับจากวันที่บันทึกยาในแบบรายวัน</p>' +
      medTable(list) + '</section>';
  }
  function medTable(list) {
    return '<table class="t"><tr><th>ยา</th><th class="num">กินแล้ว</th><th class="num">ไม่ได้กิน</th></tr>' + list.map(function (m) {
        return '<tr><td><b>' + esc(m.name) + '</b><br><span class="muted small">' + medLine(m) + '</span></td><td class="num">' + m.taken + ' วัน</td><td class="num">' + m.notTaken + ' วัน</td></tr>';
      }).join('') + '</table>';
  }
  // ตารางวันที่ + เวลาที่กินจริง (รายงานและ PDF)
  function medTimeTable(list) {
    return '<table class="t notes"><tr><th>วันที่</th><th>เวลาที่กิน</th></tr>' + list.map(function (x) {
      return '<tr><td class="nw">' + esc(thaiShort(x.date)) + '</td><td>' + x.items.map(function (m) {
        return '<div>' + esc(m.name) + ' ' + esc(m.mg) + ' mg' + (m.slot ? ' · ' + SLOT[m.slot] : '') + ' <b>' + esc(m.at) + ' น.</b></div>';
      }).join('') + '</td></tr>';
    }).join('') + '</table>';
  }
  function medAmount(m) { return esc(m.mg) + ' mg × ' + esc(m.count) + ' เม็ด'; }
  // จัดตามช่วง (เช้า/ก่อนนอน): ยาช่วงเดียวกันอยู่การ์ดเดียวกัน ติ๊กและใส่เวลาครั้งเดียว
  function medGroups(rows) {
    var by = {}, out = [];
    rows.forEach(function (m, i) {
      var k = m.slot || 'time:' + m.time;
      if (!by[k]) out.push(by[k] = { slot: m.slot, when: medWhen(m), rows: [] });
      by[k].rows.push({ m: m, i: i });
    });
    return out.sort(function (a, b) { return C.MED_SLOTS.indexOf(a.slot) - C.MED_SLOTS.indexOf(b.slot); });
  }
  // ตอบของวันนี้: ยาก่อนนอนเว้นไว้ก่อนได้ (กระดิ่งเตือนให้กลับมาติ๊ก); วันที่ผ่านแล้วต้องติ๊กครบ
  function canSkip(m) { return m.slot === 'bed' && !session.forDate; }
  function renderMedStep(n, total) {
    var body = view.querySelector('#qBody'), groups = medGroups(session.meds);
    var seg = function (cls, all) {
      return '<div class="med-seg"><button class="opt ' + cls + '" data-t="1">กินแล้ว' + all + '</button><button class="opt ' + cls + '" data-t="0">ไม่ได้กิน' + all + '</button></div>';
    };
    body.innerHTML = '<p class="qcount q-side">บันทึกยา · ข้อ ' + n + ' / ' + total + '</p>' +
      '<div class="qtext q-side">' + esc(dayText('ยาที่กินวันนี้')) + '</div><p class="muted q-side">' + esc(thaiDate(recDate())) + '</p>' +
      groups.map(function (g, gi) {
        var last = g.slot && session.lastAt[g.slot];
        return '<div class="card med-card" data-g="' + gi + '"><div class="med-head"><span class="med-name">' + g.when + '</span><span class="muted">' + g.rows.length + ' ตัว</span></div>' +
          seg('med-all', g.rows.length > 1 ? 'ทั้งหมด' : '') +
          '<div class="field med-at" hidden><label for="gt' + gi + '">เวลาที่กิน (ไม่บังคับ)' + (g.rows.length > 1 ? ' ใช้กับทุกตัวที่กิน' : '') + '</label><input type="time" id="gt' + gi + '">' +
          '<p class="muted small med-mix" hidden>เวลาของแต่ละตัวไม่ตรงกัน ใส่ช่องนี้ = เปลี่ยนทุกตัว</p>' +
          (last ? '<button class="btn light med-last" data-at="' + esc(last) + '">ใช้ ' + esc(last) + ' น. เหมือนครั้งก่อน</button>' : '') + '</div>' +
          (canSkip(g.rows[0].m) ? '<p class="muted small med-later">ยังไม่ถึงเวลากินคืนนี้ เว้นไว้ก่อนได้ กระดิ่งจะเตือนให้กลับมาติ๊ก</p>' : '') +
          '<div class="med-rows">' + g.rows.map(function (x) {
            var m = x.m;
            return '<details class="med-row" data-i="' + x.i + '"><summary><span class="ed-t"><b>' + esc(m.name) + '</b><span class="muted small med-amt">' + medAmount(m) + '</span></span><span class="med-st"></span><span class="chev">›</span></summary>' +
              '<p class="muted small">แก้เฉพาะยาตัวนี้ ของวันนี้เท่านั้น</p>'.replace('ของวันนี้', session.forDate ? 'ของวันที่เลือก' : 'ของวันนี้') + seg('med-one', '') +
              '<div class="fields"><div class="field"><label for="mg' + x.i + '">ขนาด (mg)</label><input type="number" id="mg' + x.i + '" inputmode="decimal" min="0" step="any" data-k="mg" value="' + esc(m.mg) + '"></div>' +
              '<div class="field"><label for="mc' + x.i + '">จำนวน (เม็ด)</label><input type="number" id="mc' + x.i + '" inputmode="decimal" min="0" step="any" data-k="count" value="' + esc(m.count) + '"></div></div>' +
              '<div class="field med-at1" hidden><label for="mt' + x.i + '">เวลาที่กิน (เฉพาะตัวนี้)</label><input type="time" id="mt' + x.i + '"></div></details>';
          }).join('') + '</div></div>';
      }).join('') +
      '<button class="btn" id="medSave">' + (session.edit ? 'บันทึก' : 'ถัดไป') + '</button><p class="muted small" id="medHint" style="text-align:center"></p>' + disclaimer() + '<div class="quiz-pad"></div>';
    var save = body.querySelector('#medSave'), hint = body.querySelector('#medHint');
    function put(inp, v) { if (inp !== document.activeElement && inp.value !== v) inp.value = v; }
    function press(box, cls, v) { box.querySelectorAll('.' + cls).forEach(function (b) { b.setAttribute('aria-pressed', String(v !== null && (b.getAttribute('data-t') === '1') === v)); }); }
    groups.forEach(function (g, gi) {
      var card = body.querySelector('.med-card[data-g="' + gi + '"]'), meds = g.rows.map(function (x) { return x.m; });
      var gAt = card.querySelector('.med-at'), gIn = gAt.querySelector('input'), lastBtn = card.querySelector('.med-last'), mix = card.querySelector('.med-mix');
      var taken = function () { return meds.filter(function (m) { return m.taken === true; }); };
      var same = function () { return meds.every(function (m) { return m.taken === meds[0].taken; }) ? meds[0].taken : null; };
      // เวลาร่วมของตัวที่กิน: null = ไม่ตรงกัน
      var common = function () { var t = taken(); return !t.length ? '' : t.every(function (m) { return (m.at || '') === (t[0].at || ''); }) ? t[0].at || '' : null; };
      function draw() {
        var at = common();
        press(card, 'med-all', same());
        gAt.hidden = !taken().length; mix.hidden = at !== null; put(gIn, at || '');
        if (lastBtn) lastBtn.hidden = at !== '';
        g.rows.forEach(function (x) {
          var el = card.querySelector('.med-row[data-i="' + x.i + '"]'), m = x.m;
          press(el, 'med-one', m.taken);
          el.querySelector('.med-amt').innerHTML = medAmount(m);
          el.querySelector('.med-st').textContent = m.taken === null ? 'ยังไม่ติ๊ก' : m.taken ? 'กินแล้ว' + (m.at ? ' ' + m.at + ' น.' : '') : 'ไม่ได้กิน';
          el.querySelector('.med-at1').hidden = m.taken !== true; put(el.querySelector('.med-at1 input'), m.at || '');
        });
        var left = session.meds.filter(function (m) { return m.taken === null && !canSkip(m); }).length;
        save.disabled = left > 0;
        hint.textContent = left ? 'เลือก "กินแล้ว" หรือ "ไม่ได้กิน" ให้ครบ (เหลือ ' + left + ' ตัว)' : '';
      }
      function tick(list, v, cur) {
        var at = common();
        if (cur === v && canSkip(list[0])) v = null;   // กดซ้ำ = ยกเลิก (เฉพาะช่วงที่เว้นได้)
        list.forEach(function (m) { if (v === true && m.taken !== true) m.at = at || ''; m.taken = v; });  // เพิ่งติ๊กกิน = ใช้เวลาร่วมของช่วง
        quizJellies().forEach(function (el) { J.nudge(el); });
        draw();
      }
      card.querySelectorAll('.med-all').forEach(function (b) { b.addEventListener('click', function () { tick(meds, b.getAttribute('data-t') === '1', same()); }); });
      var setAll = function (v) { taken().forEach(function (m) { m.at = v; }); draw(); };
      ['input', 'change'].forEach(function (ev) { gIn.addEventListener(ev, function () { if (gIn.value !== common() && !(common() === null && !gIn.value)) setAll(gIn.value); }); });
      if (lastBtn) lastBtn.addEventListener('click', function () { setAll(lastBtn.getAttribute('data-at')); });
      g.rows.forEach(function (x) {
        var el = card.querySelector('.med-row[data-i="' + x.i + '"]'), m = x.m, t1 = el.querySelector('.med-at1 input');
        el.querySelectorAll('.med-one').forEach(function (b) { b.addEventListener('click', function () { tick([m], b.getAttribute('data-t') === '1', m.taken); }); });
        ['input', 'change'].forEach(function (ev) { t1.addEventListener(ev, function () { m.at = t1.value; draw(); }); });
        el.querySelectorAll('[data-k]').forEach(function (inp) {
          inp.addEventListener('change', function () {
            var k = inp.getAttribute('data-k'), v = inp.value.trim();
            if (!v) { inp.value = m[k]; return; }
            m[k] = +v; draw();
          });
        });
      });
      draw();
    });
    save.addEventListener('click', function () {
      if (save.disabled) return;
      if (session.edit) { session.medsOn = true; toEditList(true); return; }
      session.idx++; renderQuiz();
    });
  }

  // ---------- โน้ตของวัน + คำถามถึงหมอ (ข้อความที่ผู้ใช้พิมพ์เอง แสดงตามที่พิมพ์ ไม่ตีความ) ----------
  function textLines(t) {  // 1 บรรทัด = 1 กล่อง เพื่อให้ PDF แบ่งหน้าระหว่างบรรทัดได้
    return '<div class="note-text">' + String(t).split('\n').map(function (l) { return '<div>' + (l.trim() ? esc(l) : '&nbsp;') + '</div>'; }).join('') + '</div>';
  }
  function noteCard(notes, edit) {
    if (!notes.length && !edit) return '';
    return '<section class="card note-card"><h3>โน้ตของวัน</h3>' + notes.map(function (x) {
      return '<div class="note-row"><p class="muted small">' + esc(thaiDate(x.date)) + ' · ' + (x.share ? 'ให้หมอเห็น' : 'เห็นเฉพาะในแอป') + '</p>' + textLines(x.text) + '</div>';
    }).join('') + (edit ? '<a class="btn light" id="noteEdit" href="' + edit + '">' + (notes.length ? 'แก้โน้ต' : 'เขียนโน้ต') + '</a>' : '') + '</section>';
  }
  function area(attrs, val) { return '<textarea rows="3" maxlength="5000" ' + attrs + '>\n' + esc(val) + '</textarea>'; }
  function renderNoteStep(n) {
    var body = view.querySelector('#qBody'), s = session;
    if (!s.asks.length) s.asks.push({ text: '' });
    body.innerHTML = '<p class="qcount q-side">โน้ต (ไม่บังคับ) · ข้อ ' + n + ' / ' + n + '</p>' +
      '<div class="qtext q-side">' + (s.forDate ? 'โน้ตของวันที่เลือก' : 'โน้ตของวันนี้') + '</div><p class="muted q-side">ข้อมูลของ ' + esc(thaiDate(recDate())) + ' · เว้นว่างแล้วกดบันทึกได้เลย</p>' +
      '<div class="card field"><label for="nText">เหตุการณ์หรืออาการที่อยากบันทึก</label>' + area('id="nText"', s.note.text) +
      '<label class="pick"><input type="checkbox" id="nShare"' + (s.note.share ? ' checked' : '') + '><span><b>ให้หมอเห็น</b><br><span class="muted small">ติ๊ก = แสดงในสรุปให้แพทย์และสรุปรายเดือน รวมทั้งไฟล์ PDF</span></span></label></div>' +
      '<div class="card field"><label>อยากถามหมอ</label><div id="nAsks" class="stack"></div><button class="btn light" id="nAdd">+ เพิ่มอีกคำถาม</button>' +
      '<p class="muted small">คำถามที่ยังไม่ได้ถามจะแสดงในสรุปให้แพทย์และไฟล์ PDF จนกว่าจะติ๊กว่าถามแล้ว</p></div>' +
      '<button class="btn" id="nSave">บันทึก</button>' + disclaimer() + '<div class="quiz-pad"></div>';
    var box = body.querySelector('#nAsks');
    function addArea(q, i) {
      var d = document.createElement('div');
      d.innerHTML = area('aria-label="คำถามที่ ' + (i + 1) + '"', q.text);
      var t = d.firstChild; box.appendChild(t);
      t.addEventListener('input', function () { q.text = t.value; });
      return t;
    }
    s.asks.forEach(addArea);
    body.querySelector('#nText').addEventListener('input', function (e) { s.note.text = e.target.value; });
    body.querySelector('#nShare').addEventListener('change', function (e) { s.note.share = e.target.checked; });
    body.querySelector('#nAdd').addEventListener('click', function () { var q = { text: '' }; s.asks.push(q); addArea(q, s.asks.length - 1).focus(); });
    body.querySelector('#nSave').addEventListener('click', function () { if (s.edit) toEditList(true); else finishQuiz(); });
  }

  // ---------- บันทึกเพิ่มเติม (แบบบันทึกส่วนตัว จากไฟล์ Daily Checklist ของผู้ใช้) ----------
  function hoursText(h) {
    var hh = Math.floor(h), mm = Math.round((h - hh) * 60);
    if (mm === 60) { hh++; mm = 0; }
    return hh + ' ชม.' + (mm ? ' ' + mm + ' นาที' : '');
  }
  function extraValueText(it, v) {
    var X = Q.instruments.extra;
    if (v === undefined || v === null) return 'ไม่มีข้อมูล';
    if (typeof v === 'string') return X.statusOptions[v] || v;
    if (it.kind === 'hours') return hoursText(v);
    if (it.kind === 'yesno') return it.options.filter(function (o) { return o.value === v; })[0].label;
    var sc = X.scales[it.kind].filter(function (o) { return o.score === v; })[0];
    return v + ' — ' + sc.label;
  }
  function extraDayRows(ex) {
    return '<table class="t">' + Q.instruments.extra.items.map(function (it) {
      return '<tr><td>' + esc(it.short) + '</td><td>' + esc(extraValueText(it, ex[it.id])) + '</td></tr>';
    }).join('') + '</table>';
  }
  function renderExtraStep(n, total) {
    var X = Q.instruments.extra, rec = recDate(), ex = session.extra;
    var last = n === total;
    var body = view.querySelector('#qBody');
    body.innerHTML = '<p class="qcount q-side">' + esc(X.name) + ' · ข้อ ' + n + ' / ' + total + '</p>' +
      '<div class="qtext q-side">บันทึกเพิ่มเติม</div><p class="muted q-side">ข้อมูลของ ' + esc(thaiDate(rec)) + ' · ตอบเฉพาะข้อที่ต้องการ ข้อที่ไม่ตอบจะเป็น "ไม่มีข้อมูล" (กดซ้ำเพื่อยกเลิกที่เลือก)</p>' +
      X.items.map(function (it) {
        var v = ex[it.id], h = '';
        if (it.kind === 'hours') {
          var hh = typeof v === 'number' ? Math.floor(v) : '', mm = typeof v === 'number' ? Math.round((v - Math.floor(v)) * 60) : '';
          h = '<div class="fields ex-hours"><div class="field"><label>ชั่วโมง</label><input type="number" inputmode="numeric" min="0" max="24" step="1" data-k="h" value="' + hh + '"></div>' +
            '<div class="field"><label>นาที</label><input type="number" inputmode="numeric" min="0" max="59" step="1" data-k="m" value="' + mm + '"></div></div>';
        } else if (it.kind === 'yesno') {
          h = '<div class="med-seg">' + it.options.map(function (o) {
            return '<button class="opt ex-opt" data-v="' + o.value + '" aria-pressed="' + (v === o.value) + '">' + esc(o.label) + '</button>';
          }).join('') + '</div>';
        } else {
          h = '<div class="opts ex-scale">' + X.scales[it.kind].map(function (o) {
            return '<button class="opt ex-opt" data-v="' + o.score + '" aria-pressed="' + (v === o.score) + '"><span class="n">' + o.score + '</span><span>' + esc(o.label) + '</span></button>';
          }).join('') + '</div>';
        }
        return '<div class="card ex-card" data-id="' + esc(it.id) + '"><div class="muted small">' + esc(it.id) + (it.context ? ' · ' + esc(it.recall === 'night' ? nightText(it.context) : it.context) : '') + '</div>' +
          '<div class="ex-q">' + esc(dayText(it.text)) + '</div>' + h +
          '<div class="ex-status">' + it.status.map(function (st) {
            return '<button class="ex-st" data-s="' + st + '" aria-pressed="' + (v === st) + '">' + esc(X.statusOptions[st]) + '</button>';
          }).join('') + '</div><p class="muted small ex-err" hidden></p></div>';
      }).join('') +
      '<button class="btn" id="exNext">' + (last || session.edit ? 'บันทึก' : 'ถัดไป') + '</button>' +
      sourceBlock('extra') + disclaimer() + '<div class="quiz-pad"></div>';
    var btn = body.querySelector('#exNext');
    function refresh(card) {
      var id = card.getAttribute('data-id'), v = ex[id];
      card.querySelectorAll('.ex-opt').forEach(function (b) { b.setAttribute('aria-pressed', String(v === +b.getAttribute('data-v'))); });
      card.querySelectorAll('.ex-st').forEach(function (b) { b.setAttribute('aria-pressed', String(v === b.getAttribute('data-s'))); });
    }
    function set(card, v) {
      var id = card.getAttribute('data-id');
      if (v === undefined || ex[id] === v) delete ex[id]; else ex[id] = v;
      refresh(card);
      quizJellies().forEach(function (el) { J.nudge(el); });
    }
    function checkAll() {
      var bad = body.querySelectorAll('.ex-err:not([hidden])').length;
      btn.disabled = bad > 0;
    }
    body.querySelectorAll('.ex-card').forEach(function (card) {
      card.querySelectorAll('.ex-opt').forEach(function (b) { b.addEventListener('click', function () { set(card, +b.getAttribute('data-v')); }); });
      card.querySelectorAll('.ex-st').forEach(function (b) {
        b.addEventListener('click', function () {
          set(card, b.getAttribute('data-s'));
          card.querySelectorAll('input').forEach(function (i) { if (typeof ex[card.getAttribute('data-id')] === 'string') i.value = ''; });
          card.querySelector('.ex-err').hidden = true; checkAll();
        });
      });
      var ins = card.querySelectorAll('input');
      if (ins.length) {
        var onIn = function () {
          var id = card.getAttribute('data-id'), err = card.querySelector('.ex-err');
          var hv = ins[0].value.trim(), mv = ins[1].value.trim();
          err.hidden = true;
          if (hv === '' && mv === '') { if (typeof ex[id] === 'number') delete ex[id]; refresh(card); checkAll(); return; }
          var h = hv === '' ? 0 : +hv, m = mv === '' ? 0 : +mv;
          if (!(h >= 0 && h <= 24 && m >= 0 && m < 60 && Math.floor(h) === h && Math.floor(m) === m) || h * 60 + m > 24 * 60) {
            err.textContent = 'กรอกชั่วโมง 0–24 และนาที 0–59'; err.hidden = false; checkAll(); return;
          }
          ex[id] = Math.round((h + m / 60) * 100) / 100;
          refresh(card); checkAll();
        };
        ins.forEach(function (i) { i.addEventListener('input', onIn); });
      }
    });
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      if (session.edit) { toEditList(true); return; }
      if (last) finishQuiz(); else { session.idx++; renderQuiz(); }
    });
  }
  // สรุปบันทึกเพิ่มเติม (ตัวเลขเท่านั้น ไม่แปลผล) + กราฟ
  function extraCards(sum, range, prefix) {
    if (!sum) return { html: '', sets: [] };
    var X = Q.instruments.extra, sets = [];
    var html = '';
    X.charts.forEach(function (c) {
      c.items.forEach(function (iid) {
        var has = sum[iid] && sum[iid].n, id = prefix + iid;
        if (has) sets.push(itemSet(id, iid, sum[iid].points, range));
        html += '<section class="card half"><h3>' + esc(itemTitle(iid)) + '</h3><p class="muted small">' + esc(X.name) + '</p>' +
          (has ? chartBox(id) + avgNote(range) + '<p class="muted small">' + esc(itemDir(iid)) + '</p>' : '<p class="muted" style="margin-top:8px">ยังไม่มีข้อมูลในช่วงนี้</p>') + '</section>';
      });
    });
    var num = X.items.filter(function (it) { return it.kind !== 'yesno'; });
    var yn = X.items.filter(function (it) { return it.kind === 'yesno'; });
    var stCount = function (o) { var t = 0; for (var k in o.status) t += o.status[k]; return t; };
    html += '<section class="card"><h3>' + esc(X.name) + '</h3><p class="muted small">ตัวเลขเท่านั้น ไม่รวมคะแนนข้ามข้อ และไม่มีเกณฑ์แปลผล · "อื่นๆ" = ไม่ทราบ/ไม่สะดวกตอบ/ไม่เกี่ยวข้อง/ประเมินไม่ได้</p>' +
      '<table class="t"><tr><th>ข้อ</th><th class="num">วัน</th><th class="num">เฉลี่ย</th><th class="num">ต่ำสุด</th><th class="num">สูงสุด</th><th class="num">อื่นๆ</th></tr>' +
      num.map(function (it) {
        var o = sum[it.id];
        return '<tr><td>' + esc(it.short) + (it.kind === 'hours' ? ' (ชม.)' : ' (0–4)') + '</td><td class="num">' + o.n + '</td><td class="num">' + fmt(o.mean) + '</td><td class="num">' + fmt(o.min) + '</td><td class="num">' + fmt(o.max) + '</td><td class="num">' + stCount(o) + '</td></tr>';
      }).join('') + '</table>' +
      '<table class="t" style="margin-top:14px"><tr><th>ข้อ</th><th class="num">' + 'มี/ดื่ม' + '</th><th class="num">ไม่มี/ไม่ดื่ม</th><th class="num">อื่นๆ</th></tr>' +
      yn.map(function (it) {
        var o = sum[it.id];
        return '<tr><td>' + esc(it.short) + '</td><td class="num">' + o.counts[1] + ' วัน</td><td class="num">' + o.counts[0] + ' วัน</td><td class="num">' + stCount(o) + '</td></tr>';
      }).join('') + '</table></section>';
    return { html: html, sets: sets };
  }
  function extraItem(id) { return Q.instruments.extra.items.filter(function (it) { return it.id === id; })[0]; }
  function itemTitle(id) { var it = extraItem(id); return it.short + (it.kind === 'hours' ? ' (ชม.)' : ' (0–4)'); }
  // ทิศทางคะแนน (ผู้ใช้ยืนยันข้อความ); ชั่วโมงหลับไม่มีเกณฑ์ในต้นฉบับ จึงไม่บอกว่ามากหรือน้อยดีกว่า
  var DIR = 'คะแนนน้อย = อาการน้อย (ดีกว่า) · คะแนนมาก = อาการมาก';
  function itemDir(id) {
    var k = extraItem(id).kind;
    return k === 'hours' ? 'ต้นฉบับไม่มีเกณฑ์ว่ามากหรือน้อยดีกว่า' : k === 'impact' ? 'คะแนนน้อย = ผลกระทบน้อย (ดีกว่า) · คะแนนมาก = ผลกระทบมาก' : DIR;
  }
  function itemSet(id, iid, points, range) {
    var c = Q.instruments.extra.charts.filter(function (x) { return x.items.indexOf(iid) >= 0; })[0];
    return { id: id, draw: function (cv, o) { return CH.item(cv, iid, points, range, c.y, c.unit, o); } };
  }
  function chartBox(id) { return '<div class="chart-box"><canvas id="' + id + '" data-chart="' + id + '"></canvas></div>'; }
  function avgNote(range) {
    return CH.isLong(range) ? '<p class="keys"><span><i class="k-line"></i>เส้น = ค่าเฉลี่ย 7 วันย้อนหลัง</span><span><i class="k-dot"></i>จุด = ค่าของแต่ละวัน</span></p>' : '';
  }
  function drawExtra(ec, opts) { drawSets(ec.sets, opts); }
  function drawSets(sets, opts) {
    sets.forEach(function (s) { var cv = view.querySelector('#' + s.id); if (cv) charts.push(s.draw(cv, opts)); });
  }

  // ---------- หน้าติดตาม ----------
  var trackMode = 'range';                       // 'day' | 'week' | 'range'
  var trackRange = '14', trackCustom = null;     // trackCustom = [จาก, ถึง] เมื่อเลือกช่วงเอง
  var trackDay = null, trackWeek = null;         // วันที่ / วันจันทร์ของสัปดาห์ที่กำลังดู
  function legend(type) {
    var b = Q.instruments[type].interpretation;
    if (!b) return '<p class="muted small" style="margin-top:8px">' + esc(Q.instruments[type].interpretationNote) + '</p>';
    return '<div class="legend">' + b.map(function (x) {
      var txt = (x.sourceRange || String(x.min)) + (x.label ? ' ' + x.label : '');
      return '<span><i style="background:' + CH.BAND_COLORS[x.level] + '"></i>' + esc(txt) + '</span>';
    }).join('') + '</div>';
  }
  function chartCard(type, points, range, id) {
    var ins = Q.instruments[type];
    return '<section class="card"><h3>' + esc(ins.name) + '</h3>' +
      (points.length ? chartBox(id) + (type === 'daily' ? avgNote(range) : '') + '<p class="muted small">' + DIR + '</p>' : '<p class="muted" style="margin-top:8px">ยังไม่มีข้อมูลในช่วงนี้</p>') +
      legend(type) + '</section>';
  }
  function drawCharts(sets, opts) {
    sets.forEach(function (s) {
      var cv = view.querySelector('#' + s.id);
      if (cv) charts.push(CH.line(cv, Q, s.type, s.points, s.range, opts));
    });
  }
  function segHtml(id, opts, cur) {
    return '<div class="seg" id="' + id + '" style="margin-top:16px">' + opts.map(function (o) {
      return '<button data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  function onSeg(id, fn) {
    view.querySelector('#' + id).addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (b) fn(b.getAttribute('data-v'));
    });
  }
  function trackHead() {
    return pageTitle('ติดตาม', 'sprout') + segHtml('modeSeg', [['day', 'รายวัน'], ['week', 'รายสัปดาห์'], ['range', 'ช่วงเวลา']], trackMode);
  }
  function bindMode() { onSeg('modeSeg', function (m) { trackMode = m; render(); }); }
  function stepper(label, input, canNext) {
    return '<div class="stepper"><button class="back-btn" id="stPrev" aria-label="ก่อนหน้า">‹</button>' +
      '<div class="st-mid"><b>' + esc(label) + '</b>' + input + '</div>' +
      '<button class="back-btn" id="stNext" aria-label="ถัดไป"' + (canNext ? '' : ' disabled') + '>›</button></div>';
  }
  function dateInput(id, val, max) { return '<input type="date" id="' + id + '" value="' + val + '" max="' + max + '" aria-label="เลือกวันที่">'; }
  function hasData(S) { return S.daily.length + S.q9.length + S.q8.length > 0; }
  function usedSources(S) { return ['daily'].concat(S.extra ? ['extra'] : [], S.q9.length ? ['9q'] : [], S.q8.length ? ['8q'] : []); }
  // ตารางคะแนนรายข้อของแต่ละวัน (เฉพาะ PDF แบบช่วงเวลา): คำถามข้อ 1–9 ครั้งเดียวด้านบน แล้ว 1 แถวต่อวัน
  function itemTables(daily) {
    var items = Q.instruments.daily.items;
    var head = '<tr><th>วันที่</th>' + items.map(function (_, i) { return '<th class="num">' + (i + 1) + '</th>'; }).join('') + '<th class="num">รวม</th></tr>';
    return chunks(daily, 40).map(function (part, k) {
      return (k ? '' : '<p class="muted small">คะแนน 1–5 ต่อข้อ</p><div class="cols2 items-key">' + chunks(items, 5).map(function (l, c) {
        return '<div>' + l.map(function (it, i) { return '<div>' + (c * 5 + i + 1) + '. ' + esc(it.text) + '</div>'; }).join('') + '</div>';
      }).join('') + '</div>') +
        '<div class="cols2">' + chunks(part, Math.max(5, Math.ceil(part.length / 2))).map(function (col) {
          return '<table class="t items">' + head + col.map(function (d) {
            return '<tr><td class="nw">' + esc(thaiShort(d.date)) + (d.backfill ? '*' : '') + '</td>' + items.map(function (it) { return '<td class="num">' + esc(d[it.id]) + '</td>'; }).join('') + '<td class="num"><b>' + esc(d.total) + '</b></td></tr>';
          }).join('') + '</table>';
        }).join('') + '</div>' + (part.some(function (d) { return d.backfill; }) ? '<p class="muted small">* รายวันกรอกย้อนหลัง</p>' : '');
    });
  }
  // ปุ่ม PDF ของหน้าติดตาม: ใช้การ์ดชุดเดียวกับบนจอ จัดลง A4 พร้อมที่มา; โน้ตที่ไม่ได้ติ๊ก "ให้หมอเห็น" ไม่ออกใน PDF
  function pdfButton(notes) {
    return '<button class="btn" id="pdf">บันทึกเป็น PDF</button>' +
      (notes.some(function (x) { return !x.share; }) ? '<p class="muted small" style="margin-top:8px;text-align:center">โน้ตที่ไม่ได้ติ๊ก "ให้หมอเห็น" จะไม่อยู่ใน PDF</p>' : '');
  }
  // o: { title, period, file, sets, notes, sources: [ชนิด], tables: [html], items: [html] }
  function bindTrackPdf(o) {
    var btn = view.querySelector('#pdf'); if (!btn) return;
    btn.addEventListener('click', function () {
      var root = document.createElement('div'), pair = null;
      root.innerHTML = '<div class="title-row"><h1>' + esc(o.title) + '</h1></div><p class="muted rep-meta">' + esc(o.period) + ' · สร้างเมื่อ ' + esc(thaiDate(today())) + ' · แอป MDD</p>' +
        '<section class="grp grp-1"><div class="grp-h"><span class="grp-t">' + esc(o.title) + '</span></div></section>';
      var grp = root.querySelector('.grp');
      var row = function () { var d = document.createElement('div'); d.className = 'subs'; grp.appendChild(d); return d; };
      var full = function (html) { row().innerHTML = html; };
      view.querySelectorAll('section.card:not(.no-print):not(.note-card)').forEach(function (c) {
        var k = c.cloneNode(true);
        k.querySelectorAll('.btn').forEach(function (b) { b.remove(); });
        if (k.classList.contains('half')) {   // กราฟบันทึกเพิ่มเติม: 2 กราฟต่อแถว
          if (pair) { pair.appendChild(k); pair = null; } else { pair = row(); pair.appendChild(k); }
          return;
        }
        pair = null; k.classList.add('full'); row().appendChild(k);
      });
      (o.tables || []).forEach(function (h, i) { full('<section class="card full"><h3>ตารางคะแนนทั้งหมด' + (i ? ' (ต่อ)' : '') + '</h3>' + h + '</section>'); });
      (o.items || []).forEach(function (h, i) { full('<section class="card full"><h3>คะแนนรายข้อ แบบรายวัน' + (i ? ' (ต่อ)' : '') + '</h3>' + h + '</section>'); });
      chunks(o.notes.filter(function (x) { return x.share; }), 8).forEach(function (l) { full(noteCard(l).replace('note-card', 'full')); });
      full('<section class="card full"><h3>แหล่งที่มา</h3><div class="srcs">' + o.sources.map(function (t) { return '<div>' + sourceBlock(t) + '</div>'; }).join('') + '</div></section><div class="full">' + disclaimer() + '</div>');
      savePdf(o.file, o.sets.map(function (s) {
        return s.draw ? s : { id: s.id, draw: function (cv, op) { return CH.line(cv, Q, s.type, s.points, s.range, op); } };
      }), root, true);
    });
  }
  function vTrack() {
    return trackMode === 'day' ? vTrackDay() : trackMode === 'week' ? vTrackWeek() : vTrackRange();
  }

  // รายวัน: คำตอบของวันเดียว (แบบรายวัน + บันทึกเพิ่มเติม + ยา) แยกจาก 9Q
  function vTrackDay() {
    var max = C.dailyRecordDate(Q, today()), ins = Q.instruments.daily;
    if (!trackDay) trackDay = max;
    return DB.get('daily', trackDay).then(function (r) {
      var h = trackHead() + stepper(thaiDate(trackDay), dateInput('stDate', trackDay, max), trackDay < max);
      if (!r) h += '<section class="card"><p class="muted">ไม่มีบันทึกของวันที่เลือก</p></section>';
      else {
        h += '<section class="card tint-mint"><h3>' + esc(ins.name) + '</h3>' + (r.backfill ? '<p class="muted small">กรอกย้อนหลัง</p>' : '') + '<div class="row"><span>คะแนนรวม</span><span class="big-num">' + r.total + '<small> / ' + ins.totalScoreRange[1] + '</small></span></div>' +
          '<table class="t"><tr><th>ข้อ</th><th class="num">คะแนน (1–5)</th></tr>' + ins.items.map(function (it, i) {
            var o = ins.options.filter(function (x) { return x.score === r[it.id]; })[0];
            return '<tr><td>' + (i + 1) + '. ' + esc(it.text) + '</td><td class="num"><b>' + r[it.id] + '</b>' + (o && dailyLabel(it, o) ? '<br><span class="muted small">' + esc(dailyLabel(it, o)) + '</span>' : '') + '</td></tr>';
          }).join('') + '</table>' + (C.canFillDaily(Q, r.date, today()) ? '<a class="btn light" id="dayEdit" href="#/quiz/daily/' + r.date + '">แก้ไขคำตอบ</a>' : '') + '</section>';
        if (r.extra && Object.keys(r.extra).length) h += '<section class="card"><h3>' + esc(Q.instruments.extra.name) + '</h3>' + extraDayRows(r.extra) + '</section>';
        if (r.meds && r.meds.length) {
          h += '<section class="card"><h3>บันทึกยา</h3>' + medDayRows(r.meds) + '</section>';
        }
        h += noteCard(C.notesOf([r]), C.canFillDaily(Q, r.date, today()) ? '#/quiz/daily/' + r.date + '/note' : '');
      }
      view.innerHTML = h + sourceBlock('daily') + (r && r.extra && Object.keys(r.extra).length ? sourceBlock('extra') : '') + disclaimer() + (r ? pdfButton(C.notesOf([r])) : '');
      bindMode();
      if (r) bindTrackPdf({ title: 'ติดตามรายวัน', period: thaiDate(r.date), file: 'MDD-day-' + r.date + '.pdf', sets: [], notes: C.notesOf([r]),
        sources: ['daily'].concat(r.extra && Object.keys(r.extra).length ? ['extra'] : []) });
      var set = function (k) { if (k && k <= max) { trackDay = k; render(); } };
      view.querySelector('#stPrev').addEventListener('click', function () { set(C.addDays(trackDay, -1)); });
      view.querySelector('#stNext').addEventListener('click', function () { set(C.addDays(trackDay, 1)); });
      view.querySelector('#stDate').addEventListener('change', function (e) { set(e.target.value); });
    });
  }

  // รายสัปดาห์ (จันทร์–อาทิตย์): บันทึกรายวันของ 7 วัน; มี 9Q/8Q เฉพาะสัปดาห์ที่ทำ
  var WD = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'];
  function vTrackWeek() {
    var t = today(), maxWeek = C.weekStart(t), ins = Q.instruments.daily;
    if (!trackWeek) trackWeek = C.weekStart(C.dailyRecordDate(Q, t));
    var from = trackWeek, to = C.addDays(from, 6), range = [from, to];
    return Promise.all([DB.all('daily'), DB.all('assessments')]).then(function (r) {
      var S = C.summarize(Q, r[0], r[1], from, to), st = S.dailyStats;
      var byDate = {}; S.daily.forEach(function (d) { byDate[d.date] = d; });
      var days = WD.map(function (_, i) { return C.addDays(from, i); });
      var cells = function (id) { return days.map(function (d) { return '<td class="num">' + (byDate[d] ? byDate[d][id] : '–') + '</td>'; }).join(''); };
      var h = trackHead() + stepper(thaiShort(from) + ' – ' + thaiShort(to), dateInput('stDate', from, t), from < maxWeek);
      h += '<section class="card tint-mint"><h3>' + esc(ins.name) + '</h3>' +
        kv('จำนวนวันที่ตอบ', S.daily.length + ' / 7 วัน', '') + kv('ค่าเฉลี่ย', fmt(st && st.mean), '') + kv('ต่ำสุด', fmt(st && st.min), '') + kv('สูงสุด', fmt(st && st.max), '') + '</section>';
      if (S.daily.length) {
        h += '<section class="card"><h3>คะแนนรายข้อ</h3><table class="t week"><tr><th>ข้อ</th>' + days.map(function (d, i) {
          return '<th class="num">' + WD[i] + '<br>' + C.parseKey(d).getDate() + '</th>';
        }).join('') + '</tr>' + ins.items.map(function (it, i) {
          return '<tr><td>' + (i + 1) + '. ' + esc(it.text) + '</td>' + cells(it.id) + '</tr>';
        }).join('') + '<tr class="sum"><td>รวม</td>' + cells('total') + '</tr></table></section>';
      }
      ['9q', '8q'].forEach(function (k) {
        var list = k === '9q' ? S.q9 : S.q8;
        if (list.length) h += '<section class="card tint-lav"><h3>' + esc(Q.instruments[k].name) + '</h3>' + assessRows(list, k) + legend(k) + '</section>';
      });
      var ec = extraCards(S.extra, range, 'wX');
      var sets = [{ type: 'daily', id: 'wD', points: S.daily, range: range }];
      view.innerHTML = h + (S.daily.length ? chartCard('daily', S.daily, range, 'wD') : '') + medCard(S.meds) + ec.html + noteCard(S.notes) +
        sourceBlock('daily') + (ec.html ? sourceBlock('extra') : '') + (S.q9.length ? sourceBlock('9q') : '') + (S.q8.length ? sourceBlock('8q') : '') + disclaimer() + (hasData(S) ? pdfButton(S.notes) : '');
      drawCharts(sets); drawExtra(ec);
      bindMode();
      bindTrackPdf({ title: 'ติดตามรายสัปดาห์', period: thaiDate(from) + ' – ' + thaiDate(to), file: 'MDD-week-' + from + '.pdf', sets: sets.concat(ec.sets), notes: S.notes, sources: usedSources(S) });
      var set = function (k) { if (k && k <= t) { trackWeek = C.weekStart(k); render(); } };
      view.querySelector('#stPrev').addEventListener('click', function () { set(C.addDays(from, -7)); });
      view.querySelector('#stNext').addEventListener('click', function () { set(C.addDays(from, 7)); });
      view.querySelector('#stDate').addEventListener('change', function (e) { set(e.target.value); });
    });
  }

  function vTrackRange() {
    return Promise.all([DB.all('daily'), DB.all('assessments')]).then(function (r) {
      var daily = r[0], as = r[1], t = today();
      var from, to = t;
      if (trackRange === 'custom') {
        if (!trackCustom) trackCustom = [C.addDays(t, -13), t];
        from = trackCustom[0]; to = trackCustom[1];
      } else if (trackRange === 'all') {
        var dates = daily.map(function (d) { return d.date; }).concat(as.map(function (a) { return a.date; })).sort();
        from = dates.length ? dates[0] : C.addDays(t, -13);
      } else from = C.addDays(t, -(+trackRange) + 1);
      var range = [from, to];
      var S = C.summarize(Q, daily, as, from, to);
      var ecT = extraCards(S.extra, range, 'cX');
      var sets = [
        { type: 'daily', id: 'cD', points: S.daily, range: range },
        { type: '9q', id: 'c9', points: S.q9, range: range },
        { type: '8q', id: 'c8', points: S.q8, range: range }
      ];
      view.innerHTML = trackHead() + '<p class="muted" style="margin-top:12px">กราฟแยกตามแบบประเมิน แถบสีพื้นหลังคือระดับตามเกณฑ์ต้นฉบับ</p>' +
        segHtml('rangeSeg', [['14', '2 สัปดาห์'], ['30', '1 เดือน'], ['90', '3 เดือน'], ['all', 'ทั้งหมด'], ['custom', 'เลือกเอง']], trackRange) +
        (trackRange === 'custom' ? '<section class="card no-print"><div class="fields"><div class="field"><label for="tFrom">ตั้งแต่</label><input type="date" id="tFrom" value="' + from + '" max="' + t + '"></div>' +
          '<div class="field"><label for="tTo">ถึง</label><input type="date" id="tTo" value="' + to + '" max="' + t + '"></div></div><button class="btn" id="tGo">แสดง</button></section>' : '') +
        '<p class="muted small" style="margin-top:8px;text-align:center">' + esc(thaiDate(from)) + ' – ' + esc(thaiDate(to)) + '</p>' +
        sets.map(function (s) { return chartCard(s.type, s.points, s.range, s.id); }).join('') + medCard(S.meds) + ecT.html + noteCard(S.notes) + disclaimer() + (hasData(S) ? pdfButton(S.notes) : '');
      drawCharts(sets);
      drawExtra(ecT);
      bindMode();
      bindTrackPdf({ title: 'ติดตามช่วงเวลา', period: thaiDate(from) + ' – ' + thaiDate(to), file: 'MDD-track-' + from + '_' + to + '.pdf', sets: sets.concat(ecT.sets), notes: S.notes, sources: usedSources(S), tables: scoreTables(S), items: itemTables(S.daily) });
      onSeg('rangeSeg', function (k) { trackRange = k; render(); });
      var go1 = view.querySelector('#tGo');
      if (go1) go1.addEventListener('click', function () {
        var f = view.querySelector('#tFrom').value, e = view.querySelector('#tTo').value;
        if (!f || !e || f > e || e > t) { confirmSheet('ช่วงวันที่ไม่ถูกต้อง', 'วันเริ่มต้นต้องไม่อยู่หลังวันสิ้นสุด และวันสิ้นสุดต้องไม่เกินวันนี้', 'ตกลง'); return; }
        trackCustom = [f, e]; render();
      });
    });
  }

  // ---------- รายงานรายเดือน ----------
  function generateReports() {
    return Promise.all([DB.getMeta('startDate', null), DB.all('reports')]).then(function (r) {
      if (!r[0]) return;
      var pending = C.pendingMonths(r[0], today(), r[1].map(function (x) { return x.month; }));
      if (!pending.length) return;
      return Promise.all([DB.all('daily'), DB.all('assessments')]).then(function (d) {
        return pending.reduce(function (p, mk) {
          return p.then(function () { return DB.put('reports', C.monthlyReport(Q, d[0], d[1], mk, new Date().toISOString())); });
        }, Promise.resolve());
      });
    });
  }
  // บันทึก/แก้ไขวันของเดือนก่อน: สร้างรายงานตั้งแต่เดือนนั้นใหม่ให้ตัวเลขตรงกัน
  function refreshReports(key) {
    var mk = C.monthKey(key);
    if (mk >= C.monthKey(today())) return;
    return Promise.all([DB.getMeta('startDate', null), DB.all('reports')]).then(function (r) {
      if (!r[0]) return;
      var old = r[1].filter(function (x) { return x.month >= mk && x.month >= C.monthKey(r[0]); });
      return Promise.all(old.map(function (x) { return DB.del('reports', x.month); })).then(generateReports);
    });
  }
  function vMonthly() {
    return DB.all('reports').then(function (reps) {
      reps.sort(function (a, b) { return a.month < b.month ? 1 : -1; });
      view.innerHTML = pageTitle('สรุปรายเดือน', 'moon') + '<p class="muted">สร้างให้อัตโนมัติเมื่อเปิดแอปครั้งแรกหลังสิ้นเดือน</p>' +
        '<section class="card">' + (reps.length ? reps.map(function (r) {
          return '<a class="list-link" href="#/monthly/' + r.month + '"><span><b>' + esc(thaiMonth(r.month)) + '</b><br><span class="muted small">ตอบรายวัน ' + r.daysAnswered + '/' + r.daysInMonth + ' วัน · 9Q ' + r.q9.length + ' ครั้ง' + (r.q8.length ? ' · 8Q ' + r.q8.length + ' ครั้ง' : '') + '</span></span><span class="chev">›</span></a>';
        }).join('') : '<p class="muted">ยังไม่มีรายงาน รายงานแรกจะถูกสร้างหลังสิ้นเดือนแรกที่ใช้แอป</p>') + '</section>' + disclaimer();
    });
  }
  function cmpText(c) {
    if (!c || c.result === null) return '<span class="muted">ไม่มีข้อมูลเทียบ</span>';
    return '<span class="cmp-' + c.result + '">' + CMP[c.result] + '</span> <span class="muted small">(' + fmt(c.prev) + ' → ' + fmt(c.cur) + ')</span>';
  }
  function assessRows(list, type) {
    if (!list.length) return '<p class="muted">ไม่มี</p>';
    var max = Q.instruments[type].totalScoreRange[1];
    return '<table class="t"><tr><th>วันที่</th><th class="num">คะแนน</th><th>ระดับ</th></tr>' + list.map(function (a) {
      return '<tr><td class="nw">' + esc(thaiShort(a.date)) + '</td><td class="num">' + a.total + '/' + max + '</td><td>' + esc(a.label || '–') + '</td></tr>';
    }).join('') + '</table>';
  }
  function riskList(risk) {
    if (!risk.length) return '<p class="muted">ไม่มี</p>';
    var nm = { daily: 'รายวัน ข้อ 9 มากกว่า "ไม่มีเลย"', '9q': '9Q ข้อ 9 มีคำตอบ', '8q': '8Q ตั้งแต่ 1 คะแนน' };
    return '<table class="t">' + risk.map(function (r) {
      return '<tr><td>' + esc(thaiDate(r.date)) + '</td><td>' + r.types.map(function (x) { return esc(nm[x]); }).join(', ') + '</td></tr>';
    }).join('') + '</table>';
  }
  function vMonthDetail(mk) {
    return Promise.all([DB.get('reports', mk), DB.all('daily')]).then(function (x) {
      var r = x[0];
      if (!r) { go('#/monthly'); return; }
      var pt = function (l) { return C.stats(l.map(function (x) { return { x: C.diffDays(mk + '-01', x.date), y: x.total }; })); };
      var rep = report({
        range: C.monthRange(mk), days: r.daysInMonth, daily: r.daily, q9: r.q9, q8: r.q8, meds: r.meds || [], extra: r.extra, risk: r.risk,
        medTimes: C.medTimes(x[1].filter(function (d) { return C.monthKey(d.date) === mk; })),
        notes: C.notesOf(x[1].filter(function (d) { return C.monthKey(d.date) === mk; }), true),  // อ่านจากข้อมูลจริง ให้ตรงกับที่ติ๊ก "ให้หมอเห็น" ล่าสุด
        dailyStats: r.dailyStats, q9Stats: pt(r.q9), q8Stats: pt(r.q8)
      }, 'm', {
        title: 'เทียบกับ ' + thaiMonth(r.compare.prevMonth),
        html: '<div class="kv"><span class="k">ค่าเฉลี่ยรายวัน</span><span class="v">' + cmpText(r.compare.dailyMean) + '</span></div>' +
          '<div class="kv"><span class="k">9Q ครั้งล่าสุดของเดือน</span><span class="v">' + cmpText(r.compare.q9Last) + '</span></div>' +
          '<p class="muted small">คำนวณจากตัวเลขเท่านั้น: คะแนนต่ำลง = ดีขึ้น, เท่าเดิม = คงที่, สูงขึ้น = แย่ลง</p>'
      });
      view.innerHTML = '<a class="back-btn no-print" href="#/monthly" style="display:inline-flex;align-items:center;text-decoration:none">‹ รายงานทั้งหมด</a>' +
        pageTitle('สรุป ' + thaiMonth(mk), 'moon') + '<p class="muted rep-meta">สร้างเมื่อ ' + esc(thaiDate(C.dateKey(new Date(r.generatedAt)))) + ' · แอป MDD</p>' +
        rep.html + '<button class="btn no-print" id="pdf">บันทึกเป็น PDF</button>';
      drawSets(rep.sets, { animation: false });
      view.querySelector('#pdf').addEventListener('click', function () { savePdf('MDD-' + mk + '.pdf', rep.sets); });
    });
  }
  // สร้าง PDF ในเครื่อง แล้วเปิดหน้าต่างแชร์ (บันทึกไปยังไฟล์/ส่งต่อ) ถ้าอุปกรณ์แชร์ไฟล์ไม่ได้ ให้ดาวน์โหลด
  // root/withText: หน้าติดตามส่งเอกสารที่จัดไว้เอง และขอชั้นข้อความให้โปรแกรมอื่นอ่านได้
  function savePdf(name, sets, root, withText) {
    var file;
    try { file = window.MddPdf.make(root || view, name, sets, withText); }
    catch (e) { confirmSheet('สร้าง PDF ไม่สำเร็จ', String(e && e.message || e), 'ตกลง'); return; }
    sharePdf(file, true);
  }
  function sharePdf(file, first) {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(function (e) {
        if (e && e.name === 'AbortError') return;                       // ผู้ใช้ปิดหน้าต่างแชร์เอง
        if (first) confirmSheet('ไฟล์ PDF พร้อมแล้ว', file.name, 'แชร์ / บันทึกไฟล์').then(function (y) { if (y) sharePdf(file, false); }); // สร้างนานจนระบบต้องให้กดอีกครั้ง
        else confirmSheet('แชร์ไฟล์ไม่สำเร็จ', String(e && e.message || e), 'ตกลง');
      });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }

  // ---------- รายงาน 4 กลุ่ม (ใช้ร่วมกันทั้งให้แพทย์และรายเดือน บนจอและ PDF) ----------
  // D: {range, days, daily, q9, q8, dailyStats, q9Stats, q8Stats, meds, extra, risk, medTimes, notes (เฉพาะที่ให้หมอเห็น), questions (ที่ยังไม่ได้ถาม)}; second: การ์ด 1.2 {title, html}
  function report(D, prefix, second) {
    var I = Q.instruments, X = I.extra, sets = [];
    var none = '<p class="muted">ไม่มีข้อมูลในช่วงนี้</p>';
    var group = function (n, title, note, body) {
      return '<section class="grp grp-' + n + '"><div class="grp-h"><span class="grp-n">' + n + '</span><span class="grp-t">' + esc(title) + '</span>' + (note ? '<span class="grp-s">' + esc(note) + '</span>' : '') + '</div>' + body + '</section>';
    };
    var row = function (html) { return '<div class="subs">' + html + '</div>'; };  // 1 แถว = หน่วยที่ไม่ถูกตัดกลางเมื่อจัดหน้า A4
    var card = function (no, title, body, cls) { return '<div class="card sub ' + (cls || '') + '"><h3>' + (no ? no + ' ' : '') + esc(title) + '</h3>' + body + '</div>'; };
    var formSet = function (type, points) {
      var id = prefix + type;
      sets.push({ id: id, draw: function (cv, o) { return CH.line(cv, Q, type, points, D.range, o); } });
      return chartBox(id);
    };
    var dir = function (t) { return '<p class="dir">' + esc(t) + '</p>'; };

    // ข้อความที่ผู้ใช้พิมพ์เอง: แสดงตามที่พิมพ์
    var texts = function (list) {
      return '<table class="t notes">' + list.map(function (x) { return '<tr><td class="nw">' + esc(thaiShort(x.date)) + '</td><td>' + textLines(x.text) + '</td></tr>'; }).join('') + '</table>';
    };
    var textRows = function (no, title, list) {
      return chunks(list, 8).map(function (l, i) { return row(card(no, title + (i ? ' (ต่อ)' : ''), texts(l), 'full')); }).join('');
    };

    // 1 ภาพรวม
    var g1 = textRows('', 'คำถามถึงหมอ (ยังไม่ได้ถาม)', D.questions || []) + row(card('1.1', 'สรุปคะแนน', '<p class="muted small">ตอบแบบรายวัน ' + D.daily.length + ' / ' + D.days + ' วัน</p>' +
      '<table class="t"><tr><th>แบบประเมิน</th><th class="num">ครั้ง</th><th class="num">เฉลี่ย</th><th class="num">ต่ำสุด</th><th class="num">สูงสุด</th><th class="num">เต็ม</th></tr>' +
      statRows('รายวัน', D.dailyStats, I.daily.totalScoreRange[1]) + statRows('9Q', D.q9Stats, I['9q'].totalScoreRange[1]) + statRows('8Q', D.q8Stats, I['8q'].totalScoreRange[1]) +
      '<tr class="how"><td colspan="6"><b>วิธีอ่าน:</b> ' + DIR + '</td></tr></table>', 'full')) +
      (D.risk.length <= 8 ? row(card('1.2', second.title, second.html) + card('1.3', 'วันที่มีสัญญาณเสี่ยง', riskList(D.risk))) :
        row(card('1.2', second.title, second.html, 'full')) + chunks(D.risk, 40).map(function (l, i) {
          return row(card('1.3', 'วันที่มีสัญญาณเสี่ยง' + (i ? ' (ต่อ)' : ' (' + D.risk.length + ' วัน)'), '<div class="cols2">' + chunks(l, Math.ceil(l.length / 2)).map(riskList).join('') + '</div>', 'full'));
        }).join(''));

    // 2 แบบประเมิน
    var form = function (no, type, title, list, wide) {
      var cls = 'full' + (wide ? ' wide' : '');
      var body = '<p class="muted small">' + esc(I[type].name) + '</p>';
      if (!list.length) return row(card(no, title, body + none, cls));
      if (type !== 'daily' && list.length > 12) { // รายการยาว: กราฟเต็มความกว้าง ตาราง 2 คอลัมน์อยู่ด้านล่าง
        return row(card(no, title, body + formSet(type, list) + dir(DIR) + '<div class="cols2">' +
          chunks(list, Math.ceil(list.length / 2)).map(function (l) { return '<div>' + assessRows(l, type) + '</div>'; }).join('') + '</div>' + legend(type), 'full'));
      }
      return row(card(no, title, body + '<div class="split"><div>' + formSet(type, list) + (type === 'daily' ? avgNote(D.range) : '') + dir(DIR) + '</div><div>' +
        (type === 'daily' ? '' : assessRows(list, type)) + legend(type) + '</div></div>', cls));
    };
    var g2 = form('2.1', 'daily', 'รายวัน', D.daily) + form('2.2', '9q', '9Q', D.q9, true) + form('2.3', '8q', '8Q', D.q8, true);

    // 3 บันทึกประจำวัน
    var E = D.extra;
    var others = function (o) { var t = 0; for (var k in o.status) t += o.status[k]; return t ? ' · อื่นๆ* ' + t + ' วัน' : ''; };
    var itemBody = function (iid) {
      var o = E && E[iid]; if (!o || (!o.n && !others(o))) return none;
      if (!o.n) return '<p class="muted small">ตอบ 0 วัน' + others(o) + '</p>';
      sets.push(itemSet(prefix + iid, iid, o.points, D.range));
      return '<p class="stat">เฉลี่ย <b>' + fmt(o.mean) + '</b> · ต่ำสุด <b>' + fmt(o.min) + '</b> · สูงสุด <b>' + fmt(o.max) + '</b> · ' + o.n + ' วัน' + others(o) + '</p>' +
        chartBox(prefix + iid) + avgNote(D.range) + dir(itemDir(iid));
    };
    var ynRows = function (ids) {
      if (!E || !ids.some(function (id) { return E[id] && (E[id].n || others(E[id])); })) return none;
      return '<table class="t">' + ids.map(function (id) {
        var it = extraItem(id), o = E[id];
        return '<tr><td>' + esc(it.short) + '</td>' + it.options.slice().sort(function (p, q) { return q.value - p.value; }).map(function (op) {
          return '<td class="num">' + esc(op.label) + ' <b>' + o.counts[op.value] + '</b> วัน</td>';
        }).join('') + (others(o) ? '<td class="num">' + others(o).replace(' · ', '') + '</td>' : '') + '</tr>';
      }).join('') + '</table>';
    };
    var sym = X.charts.filter(function (c) { return c.items.length > 1; })[0].items;
    var hasE = !!E;
    var symCards = sym.map(function (id) { return card('3.2', 'อาการ — ' + itemTitle(id), itemBody(id)); })
      .concat([card('3.2', 'อาการ — บันทึกเป็น มี/ไม่มี', ynRows(['X01', 'M15']))]);
    var g3 = row(card('3.1', 'การนอน — ' + extraItem('S07').short + ' (ชม.)', itemBody('S07'), 'full')) +
      (hasE ? chunks(symCards, 2).map(function (l) { return row(l.join('')); }).join('') : row(card('3.2', 'อาการ', none, 'full'))) +
      row(card('3.3', extraItem('F03').short + ' (0–4)', itemBody('F03'), 'tall') + card('3.4', 'แอลกอฮอล์', ynRows(['L05'])) +
        card('3.5', 'การกินยา', D.meds.length ? medTable(D.meds) : none) +
        (hasE ? '<p class="muted small full">* อื่นๆ = ไม่ทราบ/ไม่สะดวกตอบ/ไม่เกี่ยวข้อง/ประเมินไม่ได้ · ตัวเลขเท่านั้น ไม่รวมคะแนนข้ามข้อ และไม่มีเกณฑ์แปลผล</p>' : '')) +
      chunks(D.medTimes || [], 20).map(function (l, i) {
        return row(card('3.5', 'เวลากินยา' + (i ? ' (ต่อ)' : ''), '<p class="muted small">เฉพาะวันที่ใส่เวลาไว้' +
          (l.some(function (x) { return x.items.some(function (m) { return m.at < '04:00'; }); }) ? ' · เวลาหลังเที่ยงคืนถึงก่อนตี 4 นับเป็นของวันก่อนหน้า' : '') + '</p>' +
          '<div class="cols2">' + chunks(l, Math.ceil(l.length / 2)).map(medTimeTable).join('') + '</div>', 'full'));
      }).join('') +
      textRows('3.6', 'โน้ตของวัน', D.notes || []);

    // 4 ภาคผนวก
    var g4 = scoreTables(D).map(function (h, i) { return row(card('4.1', 'ตารางคะแนนทั้งหมด' + (i ? ' (ต่อ)' : ''), h, 'full')); }).join('') +
      row(card('4.2', 'แหล่งที่มา', '<div class="srcs">' + ['daily'].concat(hasE ? ['extra'] : [], ['9q', '8q']).map(function (t) { return '<div>' + sourceBlock(t) + '</div>'; }).join('') + '</div>', 'full') +
      '<div class="full">' + disclaimer() + '</div>');

    return { sets: sets, html: group(1, 'ภาพรวม', '', g1) + group(2, 'แบบประเมิน', '', g2) + group(3, 'บันทึกประจำวัน', X.name, g3) + group(4, 'ภาคผนวก', '', g4) };
  }
  function chunks(list, n) { var out = []; for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; }
  // ตารางคะแนน 1 แถวต่อ 1 วัน; แบ่งเป็นการ์ดละไม่เกิน 45 วัน ใน PDF เรียง 3 คอลัมน์ (บนจอต่อกันเป็นตารางเดียว)
  function scoreTables(D) {
    var back = {}; D.daily.forEach(function (x) { if (x.backfill) back[x.date] = 1; });
    var by = {}, add = function (k) { return function (x) { var o = by[x.date] = by[x.date] || { daily: [], q9: [], q8: [] }; o[k].push(x.total); }; };
    D.daily.forEach(add('daily')); D.q9.forEach(add('q9')); D.q8.forEach(add('q8'));
    var days = Object.keys(by).sort(), I = Q.instruments;
    if (!days.length) return ['<p class="muted">ไม่มีข้อมูลในช่วงนี้</p>'];
    var v = function (l) { return l.length ? l.join(', ') : '–'; };
    var head = '<tr><th>วันที่</th><th class="num">รายวัน /' + I.daily.totalScoreRange[1] + '</th><th class="num">9Q /' + I['9q'].totalScoreRange[1] + '</th><th class="num">8Q /' + I['8q'].totalScoreRange[1] + '</th></tr>';
    return chunks(days, 45).map(function (part) {
      return '<div class="cols3">' + chunks(part, Math.max(5, Math.ceil(part.length / 3))).map(function (col, k) {
        return '<table class="t score' + (k ? ' cont' : '') + '">' + head + col.map(function (d) {
          return '<tr><td>' + esc(thaiShort(d)) + (back[d] ? '*' : '') + '</td><td class="num">' + v(by[d].daily) + '</td><td class="num">' + v(by[d].q9) + '</td><td class="num">' + v(by[d].q8) + '</td></tr>';
        }).join('') + '</table>';
      }).join('') + '</div>' + (part.some(function (d) { return back[d]; }) ? '<p class="muted small">* รายวันกรอกย้อนหลัง</p>' : '');
    });
  }

  // ---------- สรุปให้แพทย์ ----------
  var docRange = null;
  function trendText(s) {
    if (!s || s.slope === null) return '–';
    var v = Math.round(s.slope * 100) / 100;
    return (v > 0 ? '+' : '') + v.toLocaleString('th-TH') + ' คะแนน/วัน (' + (v > 0 ? 'เพิ่มขึ้น' : v < 0 ? 'ลดลง' : 'คงที่') + ')';
  }
  function statRows(label, s, max) {
    return '<tr><td>' + esc(label) + '</td><td class="num">' + (s ? s.n : 0) + '</td><td class="num">' + fmt(s && s.mean) + '</td><td class="num">' + fmt(s && s.min) + '</td><td class="num">' + fmt(s && s.max) + '</td><td class="num">' + max + '</td></tr>';
  }
  function docTabs(cur) { return '<div class="no-print">' + segHtml('docSeg', [['range', 'สรุปตามช่วงวันที่'], ['compare', 'เปรียบเทียบรอบพบหมอ']], cur) + '</div>'; }
  function bindDocTabs() { onSeg('docSeg', function (k) { go(k === 'compare' ? '#/doctor/compare' : '#/doctor'); }); }
  function vDoctor() {
    var t = today();
    if (!docRange) docRange = [C.addDays(t, -29), t];
    view.innerHTML = pageTitle('สรุปให้แพทย์', 'pebble') + docTabs('range') + '<section class="card tight no-print"><a class="list-link" href="#/doctor/questions"><span><b>คำถามถึงหมอ</b><br><span class="muted small" id="askN"></span></span><span class="chev">›</span></a></section><p class="muted no-print" style="margin-top:12px">เลือกช่วงวันที่ แล้วบันทึกเป็น PDF ขนาด A4</p>' +
      '<section class="card no-print"><div class="fields"><div class="field"><label for="dFrom">ตั้งแต่</label><input type="date" id="dFrom" value="' + docRange[0] + '" max="' + t + '"></div>' +
      '<div class="field"><label for="dTo">ถึง</label><input type="date" id="dTo" value="' + docRange[1] + '" max="' + t + '"></div></div>' +
      '<button class="btn" id="dGo">สร้างสรุป</button></section><div id="dOut"></div>';
    bindDocTabs();
    view.querySelector('#dGo').addEventListener('click', function () {
      var f = view.querySelector('#dFrom').value, to = view.querySelector('#dTo').value;
      if (!f || !to || f > to) { confirmSheet('ช่วงวันที่ไม่ถูกต้อง', 'วันเริ่มต้นต้องไม่อยู่หลังวันสิ้นสุด', 'ตกลง'); return; }
      docRange = [f, to]; buildDoctor();
    });
    return buildDoctor();
  }
  function buildDoctor() {
    return Promise.all([DB.all('daily'), DB.all('assessments'), DB.getMeta('questions', [])]).then(function (r) {
      charts.forEach(function (c) { c.destroy(); }); charts = [];
      var S = C.summarize(Q, r[0], r[1], docRange[0], docRange[1]);
      var range = [docRange[0], docRange[1]];
      S.range = range;
      S.medTimes = C.medTimes(S.daily); S.notes = C.notesOf(S.daily, true); S.questions = C.openQuestions(r[2]);
      view.querySelector('#askN').textContent = 'ยังไม่ได้ถาม ' + S.questions.length + ' ข้อ';
      var rep = report(S, 'd', {
        title: 'แนวโน้ม (ความชันเชิงเส้น)',
        html: kv('รายวัน', trendText(S.dailyStats), '') + kv('9Q', trendText(S.q9Stats), '') + kv('8Q', trendText(S.q8Stats), '') +
          '<p class="muted small">เพิ่มขึ้น = คะแนนสูงขึ้น (อาการมากขึ้น) · ลดลง = คะแนนต่ำลง (ดีกว่า)</p>'
      });
      var out = view.querySelector('#dOut');
      out.innerHTML = '<p class="muted rep-meta" style="margin-top:16px">ช่วง ' + esc(thaiDate(range[0])) + ' – ' + esc(thaiDate(range[1])) + ' (' + S.days + ' วัน) · สร้างเมื่อ ' + esc(thaiDate(today())) + ' · แอป MDD</p>' +
        rep.html + '<button class="btn no-print" id="pdf">บันทึกเป็น PDF</button>';
      drawSets(rep.sets, { animation: false });
      out.querySelector('#pdf').addEventListener('click', function () { savePdf('MDD-' + range[0] + '_' + range[1] + '.pdf', rep.sets); });
    });
  }

  // ---------- คำถามถึงหมอ (meta 'questions') ----------
  function vQuestions() {
    return DB.getMeta('questions', []).then(function (list) {
      var open = C.openQuestions(list);
      var done = list.filter(function (q) { return q.asked; }).sort(function (a, b) { return a.asked < b.asked ? 1 : a.asked > b.asked ? -1 : 0; });
      var save = function (l) { return DB.setMeta('questions', l).then(render); };
      var item = function (q) {
        return '<div class="ask" data-id="' + esc(q.id) + '"><label class="pick"><input type="checkbox"' + (q.asked ? ' checked' : '') + ' aria-label="ถามแล้ว"><span class="ask-t">' + textLines(q.text) +
          '<span class="muted small">เขียนเมื่อ ' + esc(thaiDate(q.date)) + (q.asked ? ' · ถามแล้ว ' + esc(thaiDate(q.asked)) : '') + '</span></span></label>' +
          (q.asked ? '<div class="field"><label for="a' + esc(q.id) + '">คำตอบของหมอ (บันทึกให้อัตโนมัติ)</label>' + area('class="ask-a" id="a' + esc(q.id) + '"', q.answer || '') + '<p class="muted small ask-err" hidden>บันทึกไม่สำเร็จ</p></div>' : '') +
          '<div class="ask-act"><button class="btn light sm" data-edit>แก้ไข</button><button class="btn light sm" data-rm>ลบ</button></div></div>';
      };
      view.innerHTML = '<a class="back-btn" href="#/doctor" style="display:inline-flex;align-items:center;text-decoration:none">‹ สรุปให้แพทย์</a>' + pageTitle('คำถามถึงหมอ', 'pebble') +
        '<section class="card field"><label for="askNew">เพิ่มคำถาม</label>' + area('id="askNew"', '') + '<button class="btn" id="askAdd">เพิ่ม</button></section>' +
        '<section class="card" id="askOpen"><h2>ยังไม่ได้ถาม ' + open.length + ' ข้อ</h2><p class="muted small">ติ๊กเมื่อถามแล้ว</p>' + open.map(item).join('') + '</section>' +
        (done.length ? '<section class="card" id="askDone"><h2>ถามแล้ว ' + done.length + ' ข้อ</h2>' + done.map(item).join('') + '</section>' : '') + disclaimer();
      view.querySelector('#askAdd').addEventListener('click', function () {
        var t = view.querySelector('#askNew').value;
        if (t.trim()) save(C.mergeQuestions(list, [{ text: t }], today(), 'q' + Date.now()));
      });
      view.querySelectorAll('.ask').forEach(function (el) {
        var q = list.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
        el.querySelector('input').addEventListener('change', function (e) { q.asked = e.target.checked ? today() : null; save(list); });
        var a = el.querySelector('.ask-a');
        if (a) a.addEventListener('input', function () {
          var err = el.querySelector('.ask-err');
          q.answer = a.value;
          DB.setMeta('questions', list).then(function () { err.hidden = true; }, function () { err.hidden = false; });
        });
        el.querySelector('[data-rm]').addEventListener('click', function () {
          confirmSheet('ลบคำถามนี้?', q.answer ? 'คำตอบของหมอที่จดไว้จะถูกลบด้วย' : 'ลบแล้วกู้คืนไม่ได้', 'ลบ', true).then(function (y) { if (y) save(list.filter(function (x) { return x !== q; })); });
        });
        el.querySelector('[data-edit]').addEventListener('click', function () {
          var box;
          sheet('<h2>แก้ไขคำถาม</h2><div class="field">' + area('id="askEdit" aria-label="คำถาม"', q.text) + '</div><button class="btn" data-v="ok">บันทึก</button><button class="btn-text" data-v="cancel">ยกเลิก</button>', function (v) {
            if (v === 'ok' && box.value.trim()) { q.text = box.value.trim(); save(list); }
          });
          box = document.getElementById('askEdit');
        });
      });
    });
  }

  // ---------- เปรียบเทียบรอบพบหมอ ----------
  // วันที่พบหมอเก็บใน meta 'visits' (อยู่ในไฟล์สำรองด้วย)
  function roundName(r) { return r.n ? 'หลังพบครั้งที่ ' + r.n : 'ก่อนพบครั้งที่ 1'; }
  function diffText(d) {
    if (d === null) return '';
    return '<br><span class="muted small">' + (d > 0 ? '+' : d < 0 ? '−' : '') + fmt(Math.abs(d)) + ' (' + (d > 0 ? 'เพิ่มขึ้น' : d < 0 ? 'ลดลง' : 'คงที่') + ')</span>';
  }
  function vCompare() {
    return Promise.all([DB.all('daily'), DB.all('assessments'), DB.getMeta('visits', [])]).then(function (r) {
      var daily = r[0], as = r[1], visits = r[2].slice().sort(), t = today();
      var first = daily.concat(as).map(function (x) { return x.date; }).sort()[0] || null;
      var rounds = C.visitRounds(visits, first, t);
      var cmpSel = rounds.slice(-2).map(function (x) { return x.from; });  // เริ่มต้นติ๊ก 2 รอบล่าสุด
      var isSel = function (x) { return cmpSel.indexOf(x.from) >= 0; };
      var save = function (list) { return DB.setMeta('visits', list).then(render); };
      view.innerHTML = pageTitle('สรุปให้แพทย์', 'pebble') + docTabs('compare') +
        '<section class="card"><h2>วันที่พบหมอ</h2><p class="muted">แต่ละรอบเริ่มจากวันที่พบหมอ ถึงวันก่อนพบหมอครั้งถัดไป รอบสุดท้ายนับถึงวันนี้</p>' +
        (visits.length ? '<table class="t" id="vList">' + visits.map(function (d, i) {
          return '<tr><td><b>ครั้งที่ ' + (i + 1) + '</b> · ' + esc(thaiDate(d)) + '</td><td class="num"><button class="btn light sm" data-del="' + esc(d) + '">ลบ</button></td></tr>';
        }).join('') + '</table>' : '') +
        '<div class="field" style="margin-top:12px"><label for="vDate">เพิ่มวันที่พบหมอ</label><input type="date" id="vDate"></div><button class="btn" id="vAdd">เพิ่ม</button></section>' +
        (rounds.length ? '<section class="card"><h2>เลือกรอบที่จะเทียบ</h2>' + rounds.map(function (x) {
          return '<label class="pick"><input type="checkbox" value="' + x.from + '"' + (isSel(x) ? ' checked' : '') + '><span><b>' + roundName(x) + '</b><br><span class="muted small">' + esc(thaiDate(x.from)) + ' – ' + esc(thaiDate(x.to)) + '</span></span></label>';
        }).join('') + '</section>' : '') + '<div id="cOut"></div>';
      bindDocTabs();
      view.querySelector('#vAdd').addEventListener('click', function () {
        var d = view.querySelector('#vDate').value;
        if (!d) { confirmSheet('ยังไม่ได้เลือกวันที่', 'กรุณาเลือกวันที่พบหมอ', 'ตกลง'); return; }
        if (visits.indexOf(d) >= 0) { confirmSheet('มีวันที่นี้แล้ว', thaiDate(d), 'ตกลง'); return; }
        save(visits.concat([d]).sort());
      });
      view.querySelectorAll('[data-del]').forEach(function (b) {
        b.addEventListener('click', function () { save(visits.filter(function (d) { return d !== b.getAttribute('data-del'); })); });
      });
      function draw() { view.querySelector('#cOut').innerHTML = compareHtml(rounds.filter(isSel), daily, as); }
      view.querySelectorAll('.pick input').forEach(function (c) {
        c.addEventListener('change', function () {
          cmpSel = Array.prototype.map.call(view.querySelectorAll('.pick input:checked'), function (x) { return x.value; });
          draw();
        });
      });
      draw();
    });
  }
  function compareHtml(sel, daily, as) {
    if (sel.length < 2) return '<section class="card"><p class="muted">เลือกอย่างน้อย 2 รอบเพื่อเปรียบเทียบ</p></section>' + disclaimer();
    var S = sel.map(function (x) { return C.summarize(Q, daily, as, x.from, x.to); });
    var line = function (label, cell) { return '<tr><td>' + esc(label) + '</td>' + S.map(function (s, i) { return '<td class="num">' + cell(s, i) + '</td>'; }).join('') + '</tr>'; };
    var head = function (label) { return '<tr class="grp"><td>' + esc(label) + '</td><td colspan="' + S.length + '"></td></tr>'; };
    // ตัวเลข + ผลต่างจากรอบก่อนหน้าที่เลือกไว้
    var withDiff = function (get, sub) {
      return function (s, i) {
        var v = get(s); if (v === null || v === undefined) return '–';
        return '<b>' + fmt(v) + '</b>' + (sub ? sub(s) : '') + (i ? diffText(C.diff1(get(S[i - 1]), v)) : '');
      };
    };
    var scoreRows = function (type, statKey, listKey) {
      var st = function (k) { return function (s) { return s[statKey] && s[statKey][k]; }; };
      var h = head(type === 'daily' ? 'รายวัน (' + Q.instruments.daily.totalScoreRange.join('–') + ')' : type.toUpperCase() + ' (' + Q.instruments[type].totalScoreRange.join('–') + ')') +
        line(type === 'daily' ? 'วันที่ตอบ' : 'จำนวนครั้ง', function (s) { return type === 'daily' ? s.daily.length + '/' + s.days + ' วัน' : s[listKey].length; }) +
        line('เฉลี่ย', withDiff(st('mean'))) +
        line('ต่ำสุด', function (s) { return fmt(st('min')(s)); }) + line('สูงสุด', function (s) { return fmt(st('max')(s)); });
      if (type !== 'daily') {
        var last = function (s) { return s[listKey][s[listKey].length - 1]; };
        h += line('ครั้งล่าสุดของรอบ', withDiff(function (s) { return last(s) ? last(s).total : null; }, function (s) {
          return last(s).label ? '<br><span class="small">' + esc(last(s).label) + '</span>' : '';
        }));
      }
      return h;
    };
    var h = scoreRows('daily', 'dailyStats', 'daily') + scoreRows('9q', 'q9Stats', 'q9') + scoreRows('8q', 'q8Stats', 'q8') +
      head('วันที่มีสัญญาณเสี่ยง') + line('จำนวนวัน', function (s) { return s.risk.length + ' วัน'; });
    var mk = C.medKey, meds = [], seen = {};
    S.forEach(function (s) { s.meds.forEach(function (m) { if (!seen[mk(m)]) { seen[mk(m)] = 1; meds.push(m); } }); });
    if (meds.length) {
      h += head('การกินยา') + meds.map(function (m) {
        return '<tr><td>' + esc(m.name) + '<br><span class="muted small">' + medLine(m) + '</span></td>' + S.map(function (s) {
          var x = s.meds.filter(function (y) { return mk(y) === mk(m); })[0];
          return '<td class="num">' + (x ? 'กินแล้ว ' + x.taken + ' วัน<br>ไม่ได้กิน ' + x.notTaken + ' วัน' : '–') + '</td>';
        }).join('') + '</tr>';
      }).join('');
    }
    var hasEx = S.some(function (s) { return s.extra; });
    if (hasEx) {
      h += head(Q.instruments.extra.name) + Q.instruments.extra.items.map(function (it) {
        var ex = function (s) { return s.extra && s.extra[it.id]; };
        if (it.kind === 'yesno') {
          var yes = it.options.filter(function (o) { return o.value === 1; })[0].label;
          return line(it.short, function (s) { var o = ex(s); return o && o.n ? esc(yes) + ' ' + o.counts[1] + '/' + o.n + ' วัน' : '–'; });
        }
        return line(it.short + (it.kind === 'hours' ? ' เฉลี่ย (ชม.)' : ' เฉลี่ย (0–4)'), withDiff(function (s) { return ex(s) ? ex(s).mean : null; }, function (s) {
          return '<br><span class="muted small">จาก ' + ex(s).n + ' วัน</span>';
        }));
      }).join('');
    }
    return '<section class="card"><h2>เปรียบเทียบ</h2><p class="muted small">ผลต่างเทียบกับรอบที่เลือกก่อนหน้า (คอลัมน์ซ้าย) คำนวณจากตัวเลขเท่านั้น ไม่ใช่การแปลผล</p>' +
      '<div class="cmp-wrap"><table class="t cmp"><tr><th></th>' + sel.map(function (x, i) {
        return '<th class="num"><b>' + roundName(x) + '</b><br>' + esc(thaiShort(x.from)) + ' –<br>' + esc(thaiShort(x.to)) + '<br>' + S[i].days + ' วัน</th>';
      }).join('') + '</tr>' + h + '</table></div></section>' +
      sourceBlock('daily') + (hasEx ? sourceBlock('extra') : '') + sourceBlock('9q') + sourceBlock('8q') + disclaimer();
  }

  // ---------- ตั้งค่า ----------
  function bindMeds() {
    var list = view.querySelector('#medList'), editId = null;
    function draw() {
      return DB.getMeta('meds', []).then(function (meds) {
        list.innerHTML = meds.length ? '<table class="t">' + meds.map(function (m) {
          return '<tr><td><b>' + esc(m.name) + '</b><br><span class="muted small">' + C.medRows([m]).map(medLine).join('<br>') + '</span>' +
            (m.doses ? '' : '<br><button class="btn light sm" data-slot="' + esc(m.id) + '">เลือกช่วง</button>') + '</td>' +
            '<td class="num"><button class="btn light sm" data-del="' + esc(m.id) + '">ลบ</button></td></tr>';
        }).join('') + '</table>' : '<p class="muted small" style="margin:8px 0">ยังไม่มีรายการยา</p>';
        list.querySelectorAll('[data-del]').forEach(function (b) {
          b.addEventListener('click', function () {
            var id = b.getAttribute('data-del');
            if (editId === id) editId = null;
            DB.setMeta('meds', meds.filter(function (m) { return m.id !== id; })).then(draw);
          });
        });
        // ยาเดิมที่ใส่เป็นนาฬิกา: เติมชื่อ/ขนาดลงฟอร์ม ให้ผู้ใช้ใส่ช่วงเอง (ไม่เดาให้)
        list.querySelectorAll('[data-slot]').forEach(function (b) {
          b.addEventListener('click', function () {
            var m = meds.filter(function (x) { return x.id === b.getAttribute('data-slot'); })[0];
            editId = m.id;
            view.querySelector('#mName').value = m.name; view.querySelector('#mMg').value = m.mg;
            view.querySelector('#mAdd').textContent = 'บันทึกช่วงของ ' + m.name;
            view.querySelector('#mAm').focus();
          });
        });
        if (!editId) view.querySelector('#mAdd').textContent = 'เพิ่มยา';
      });
    }
    view.querySelector('#mAdd').addEventListener('click', function () {
      var g = function (id) { return view.querySelector(id).value.trim(); };
      var m = { id: editId || 'm' + Date.now().toString(36), name: g('#mName'), mg: g('#mMg'), doses: {} };
      if (+g('#mAm') > 0) m.doses.am = +g('#mAm');
      if (+g('#mBed') > 0) m.doses.bed = +g('#mBed');
      if (!m.name || m.mg === '' || !Object.keys(m.doses).length) { confirmSheet('กรอกไม่ครบ', 'กรุณากรอกชื่อยา ขนาดยา (mg) และจำนวนเม็ดอย่างน้อย 1 ช่วง', 'ตกลง'); return; }
      m.mg = +m.mg;
      DB.getMeta('meds', []).then(function (meds) {
        return DB.setMeta('meds', editId ? meds.map(function (x) { return x.id === editId ? m : x; }) : meds.concat([m]));
      }).then(function () {
        editId = null;
        ['#mName', '#mMg', '#mAm', '#mBed'].forEach(function (id) { view.querySelector(id).value = ''; });
        draw();
      });
    });
    draw();
  }
  function vSettings() {
    var s = Q.sources;
    view.innerHTML = pageTitle('ตั้งค่า', 'cloud') +
      '<section class="card" id="medSec"><h2>รายการยา</h2><p class="muted">ยาที่กินประจำ จะขึ้นให้ติ๊ก "กินแล้ว/ไม่ได้กิน" ท้ายแบบประเมินรายวันทุกวัน</p>' +
      '<div id="medList"></div>' +
      '<div class="fields med-form"><div class="field"><label for="mName">ชื่อยา</label><input type="text" id="mName" autocomplete="off"></div>' +
      '<div class="field"><label for="mMg">ขนาดยา (mg)</label><input type="number" id="mMg" inputmode="decimal" min="0" step="any"></div>' +
      '<div class="field"><label for="mAm">เช้า (เม็ด)</label><input type="number" id="mAm" inputmode="decimal" min="0" step="any"></div>' +
      '<div class="field"><label for="mBed">ก่อนนอน (เม็ด)</label><input type="number" id="mBed" inputmode="decimal" min="0" step="any"></div></div>' +
      '<p class="muted small">ช่วงที่ไม่ได้กิน ให้เว้นว่าง</p>' +
      '<button class="btn light" id="mAdd">เพิ่มยา</button></section>' +
      '<section class="card"><h2>สำรองข้อมูล</h2><p class="muted">Safari อาจลบข้อมูลของเว็บที่ไม่ได้เปิดใช้นาน ควรบันทึกไฟล์สำรองไว้เป็นระยะ</p>' +
      '<button class="btn" id="bk">บันทึกไฟล์สำรอง (JSON)</button>' +
      '<label class="btn light" for="imp" style="cursor:pointer">นำเข้าไฟล์สำรอง</label><input type="file" id="imp" accept=".json,application/json" hidden></section>' +
      '<section class="card"><h2>ลบข้อมูลทั้งหมด</h2><p class="muted">ลบทุกอย่างในเครื่องนี้ ย้อนกลับไม่ได้</p><button class="btn danger" id="del">ลบข้อมูลทั้งหมด</button></section>' +
      '<section class="card"><h2>แหล่งอ้างอิง</h2>' +
      '<p class="muted" style="margin-top:8px"><b>' + esc(s.dmh_manual.title) + '</b><br>' + esc(s.dmh_manual.subtitle) + '<br>' + esc(s.dmh_manual.publisher) + '<br>' +
      'ใช้สำหรับ: 9Q (ข้อความคำถามรายวันและทุก 14 วัน), 8Q<br><a href="' + esc(s.dmh_manual.url) + '" target="_blank" rel="noopener">เปิดเอกสาร</a></p>' +
      '<p class="muted" style="margin-top:12px"><b>' + esc(s.torous2015.citation) + '</b><br>ใช้สำหรับ: การถามคำถาม 9 ข้อทุกวัน<br><a href="' + esc(s.torous2015.url) + '" target="_blank" rel="noopener">เปิดบทความ</a></p>' +
      '<p class="muted" style="margin-top:12px"><b>' + esc(s.bauer2018.citation) + '</b><br>ใช้สำหรับ: การปรับแบบรายวัน (สเกล 1–5; งานวิจัยถามถึง "เมื่อวาน" แอปนี้ปรับเป็น "วันนี้")<br><a href="' + esc(s.bauer2018.url) + '" target="_blank" rel="noopener">เปิดบทความ</a></p>' +
      '<p class="muted" style="margin-top:12px">กราฟ: Chart.js (MIT License)</p></section>' + disclaimer();
    bindMeds();
    view.querySelector('#bk').addEventListener('click', function () {
      DB.setMeta('lastBackup', today()).then(DB.exportAll).then(function (data) {
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'mdd-backup-' + today() + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        refreshBell();
      });
    });
    view.querySelector('#imp').addEventListener('change', function (e) {
      var f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      f.text().then(function (txt) {
        var data;
        try { data = C.validateBackup(JSON.parse(txt)); } catch (err) { return confirmSheet('นำเข้าไม่ได้', err.message || 'ไฟล์ไม่ถูกต้อง', 'ตกลง'); }
        // ข้อมูลรายวันแบบเก่า (2 ข้อ) ไม่นำเข้า และสร้างรายงานรายเดือนใหม่
        var kept = data.daily.filter(function (r) { return C.isCurrentDaily(Q, r); });
        if (kept.length !== data.daily.length) { data.daily = kept; data.reports = []; }
        return confirmSheet('นำเข้าไฟล์สำรอง?', 'ข้อมูลทั้งหมดในเครื่องจะถูกแทนที่ด้วยไฟล์นี้ (รายวัน ' + data.daily.length + ' วัน, 9Q/8Q ' + data.assessments.length + ' ครั้ง, รายงาน ' + data.reports.length + ' เดือน)', 'นำเข้า', false)
          .then(function (ok) {
            if (!ok) return;
            return DB.replaceAll(data).then(generateReports).then(function () {
              return confirmSheet('นำเข้าเรียบร้อย', 'ข้อมูลจากไฟล์สำรองพร้อมใช้งานแล้ว', 'ตกลง');
            }).then(function () { go('#/home'); });
          });
      });
    });
    view.querySelector('#del').addEventListener('click', function () {
      confirmSheet('ลบข้อมูลทั้งหมด?', 'ข้อมูลรายวัน 9Q 8Q และรายงานทั้งหมดในเครื่องนี้จะถูกลบ', 'ลบ', true).then(function (ok1) {
        if (!ok1) return;
        return confirmSheet('ยืนยันอีกครั้ง', 'ลบแล้วกู้คืนไม่ได้ ถ้ายังไม่ได้สำรองข้อมูล ให้กดยกเลิก', 'ยืนยันลบทั้งหมด', true).then(function (ok2) {
          if (!ok2) return;
          return DB.clearAll().then(function () { session = null; lastResult = null; go('#/onboarding'); });
        });
      });
    });
  }

  // ---------- เราเตอร์ ----------
  var TABS = ['home', 'track', 'monthly', 'doctor', 'settings'];
  function render() {
    var h = location.hash.replace(/^#\//, '') || 'home';
    var parts = h.split('/');
    var page = parts[0];
    if (session && session.edit) { saveEdit(); session = null; }   // ออกจากโหมดแก้ไข: เก็บที่แก้ค้างไว้ก่อน
    cleanup();
    document.body.classList.toggle('has-tabs', TABS.indexOf(page) >= 0);
    document.body.classList.toggle('at-home', TABS.indexOf(page) === 0);
    document.querySelectorAll('.tabbar a').forEach(function (a) {
      if (a.getAttribute('data-tab') === page) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    return editQ.then(function () { return DB.getMeta('onboarded', false); }).then(function (ob) {
      if (!ob && page !== 'onboarding') { go('#/onboarding'); return; }
      switch (page) {
        case 'onboarding': return vOnboarding();
        case 'quiz': return vQuiz(parts[1], parts[2], parts[3]);
        case 'result': return vResult();
        case 'track': return vTrack();
        case 'monthly': return parts[1] ? vMonthDetail(parts[1]) : vMonthly();
        case 'doctor': return parts[1] === 'compare' ? vCompare() : parts[1] === 'questions' ? vQuestions() : vDoctor();
        case 'settings': return vSettings();
        default: return vHome();
      }
    }).then(mountTitles).then(refreshBell);
  }
  // decor: จุดสีเล็ก + ฟองสีพาสเทลลอยช้าๆ
  (function () {
    var layer = document.querySelector('.deco-layer');
    var cols = ['#b9f27c', '#ffc6d9', '#bfe3ff', '#ffe08a', '#d9c8ff'];
    [[6, 16, 10], [90, 10, 14], [93, 48, 8], [3, 64, 12], [82, 86, 10], [18, 94, 8]].forEach(function (d, i) {
      var el = document.createElement('div'); el.className = 'deco';
      el.style.cssText = 'left:' + d[0] + 'vw;top:' + d[1] + 'vh;width:' + d[2] + 'px;height:' + d[2] + 'px;background:' + cols[i % 5];
      layer.appendChild(el);
    });
    var bub = ['#c9f7e4', '#e4dbff', '#ffe0ea', '#d8ecff', '#fff1c2', '#ffe3d3'];
    [[-6, 8, 120, 26, 0], [78, 22, 90, 31, -8], [-4, 44, 70, 23, -4], [84, 58, 130, 35, -15], [10, 80, 96, 29, -20], [60, 90, 64, 21, -6], [40, 2, 56, 27, -12]].forEach(function (d, i) {
      var el = document.createElement('div'); el.className = 'bubble';
      el.style.cssText = 'left:' + d[0] + 'vw;top:' + d[1] + 'vh;width:' + d[2] + 'px;height:' + d[2] + 'px;--c:' + bub[i % bub.length] +
        ';animation-duration:' + d[3] + 's;animation-delay:' + d[4] + 's';
      layer.appendChild(el);
    });
  })();

  // แบบรายวันเปลี่ยนเป็น 9 ข้อ: ลบข้อมูลรายวันแบบเก่า (2 ข้อ) และสร้างรายงานรายเดือนใหม่ (ผู้ใช้เลือก "ลบทิ้งเริ่มใหม่")
  function migrateDaily() {
    return DB.all('daily').then(function (rows) {
      var old = rows.filter(function (r) { return !C.isCurrentDaily(Q, r); });
      if (!old.length) return;
      return Promise.all(old.map(function (r) { return DB.del('daily', r.date); })).then(function () { return DB.clear('reports'); });
    });
  }

  fetch('questions.json').then(function (r) { return r.json(); }).then(function (q) {
    Q = q;
    return migrateDaily().then(generateReports);
  }).then(function () {
    window.addEventListener('hashchange', render);
    return render();
  }).catch(function (e) {
    view.innerHTML = '<h1>เปิดแอปไม่สำเร็จ</h1><p class="muted">' + esc(e && e.message) + '</p>';
  });

  window.__mdd = { generateReports: generateReports, render: render };
})();
