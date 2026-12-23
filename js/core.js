/* ตรรกะล้วน (ไม่แตะ DOM/IndexedDB): วันที่, คิดคะแนน, แปลผล, สถิติ, รายงาน
 * ทุกเกณฑ์อ่านจาก questions.json (ส่งเข้ามาเป็น Q) — ห้ามเขียนเกณฑ์ซ้ำในโค้ด */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(this, function () {
  'use strict';

  // ---------- วันที่ (เวลาท้องถิ่น, รูปแบบ YYYY-MM-DD) ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(k, n) { var d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
  function diffDays(a, b) { // b - a เป็นจำนวนวัน
    return Math.round((parseKey(b) - parseKey(a)) / 86400000);
  }
  function monthKey(k) { return k.slice(0, 7); }
  function addMonths(mk, n) {
    var y = +mk.slice(0, 4), m = +mk.slice(5, 7) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + pad(m + 1);
  }
  function daysInMonth(mk) { var y = +mk.slice(0, 4), m = +mk.slice(5, 7); return new Date(y, m, 0).getDate(); }
  function monthRange(mk) { return [mk + '-01', mk + '-' + pad(daysInMonth(mk))]; }
  function inRange(k, from, to) { return k >= from && k <= to; }

  // วันของแอปเริ่มตี 4: ก่อนตี 4 ยังนับเป็นวันก่อนหน้า (ผู้ใช้ยืนยัน)
  var DAY_START = 4;
  function appDay(now) { var d = new Date(now); d.setHours(d.getHours() - DAY_START); return dateKey(d); }

  // วันที่บันทึกของแบบรายวัน = วันที่ตอบ (questions.json: recordDate = same_day)
  function dailyRecordDate(Q, answeredKey) {
    var rd = Q.instruments.daily.recordDate;
    if (rd === 'same_day') return answeredKey;
    throw new Error('unknown recordDate rule: ' + rd);
  }

  // ---------- คะแนน ----------
  function band(bands, total) {
    for (var i = 0; i < bands.length; i++) if (total >= bands[i].min && total <= bands[i].max) return bands[i];
    return null;
  }

  function scoreDaily(Q, ans) {
    var ins = Q.instruments.daily, valid = ins.options.map(function (o) { return o.score; });
    var total = 0;
    ins.items.forEach(function (it) {
      if (valid.indexOf(ans[it.id]) < 0) throw new Error('missing/invalid answer ' + it.id);
      total += ans[it.id];
    });
    // safety.showHelpCardWhen เช่น "d9 > 1"
    var m = /^(\w+)\s*>\s*(\d+)$/.exec((ins.safety && ins.safety.showHelpCardWhen) || '');
    return { total: total, helpCard: !!m && ans[m[1]] > +m[2] };
  }

  // แถวรายวันที่ตอบครบทุกข้อของแบบปัจจุบัน (ข้อมูลแบบเก่า 2 ข้อไม่ผ่าน → ลบทิ้งตามที่ผู้ใช้เลือก)
  function isCurrentDaily(Q, r) {
    return Q.instruments.daily.items.every(function (it) { return typeof r[it.id] === 'number'; });
  }

  // สรุปการกินยา: นับวันที่ติ๊ก "กินแล้ว"/"ไม่ได้กิน" แยกตามชื่อยา ขนาด จำนวน เวลา (แสดงเฉพาะตัวเลข)
  // ช่วงกินยา (ผู้ใช้กำหนด): am = เช้า, bed = ก่อนนอน; ข้อมูลเดิมที่ใส่เป็นนาฬิกาเก็บใน time ตามเดิม
  var MED_SLOTS = ['am', 'bed'];
  // รายการยาในตั้งค่า → 1 แถวต่อ 1 ช่วง สำหรับติ๊กในแบบรายวัน
  function medRows(meds) {
    var out = [];
    (meds || []).forEach(function (m) {
      if (!m.doses) { out.push({ id: m.id, name: m.name, mg: m.mg, count: m.count, time: m.time }); return; }
      MED_SLOTS.forEach(function (k) { if (m.doses[k] > 0) out.push({ id: m.id, name: m.name, mg: m.mg, count: m.doses[k], slot: k }); });
    });
    return out;
  }
  function medKey(m) { return [m.name, m.mg, m.count, m.slot || '', m.time || ''].join('|'); }
  function medSummary(dailyRows) {
    var map = {}, order = [];
    dailyRows.forEach(function (r) {
      (r.meds || []).forEach(function (m) {
        if (m.taken === null) return;  // ยาก่อนนอนที่ยังไม่ได้ติ๊ก ไม่นับ
        var k = medKey(m);
        if (!map[k]) {
          map[k] = { name: m.name, mg: m.mg, count: m.count };
          if (m.slot) map[k].slot = m.slot; else map[k].time = m.time;
          map[k].taken = 0; map[k].notTaken = 0; order.push(k);
        }
        if (m.taken) map[k].taken++; else map[k].notTaken++;
      });
    });
    return order.map(function (k) { return map[k]; });
  }

  // เวลาที่กินจริง (meds[].at = 'HH:MM' ไม่บังคับ): เฉพาะวันที่ติ๊กกินแล้วและใส่เวลาไว้ เรียงตามวันที่
  function medTimes(dailyRows) {
    return dailyRows.map(function (r) {
      return { date: r.date, items: (r.meds || []).filter(function (m) { return m.taken === true && m.at; }) };
    }).filter(function (x) { return x.items.length; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }

  // เวลาที่กินครั้งล่าสุดของช่วงเดียวกัน ก่อนวันที่กำหนด (ไว้ให้กดใช้ซ้ำ ไม่ใส่ให้เอง)
  function lastMedTime(dailyRows, slot, beforeKey) {
    var last = medTimes(dailyRows).filter(function (x) {
      return x.date < beforeKey && x.items.some(function (m) { return m.slot === slot; });
    }).pop();
    return last ? last.items.filter(function (m) { return m.slot === slot; })[0].at : null;
  }

  function score9q(Q, ans) {
    var ins = Q.instruments['9q'], valid = ins.options.map(function (o) { return o.score; });
    var total = 0;
    ins.items.forEach(function (it) {
      if (valid.indexOf(ans[it.id]) < 0) throw new Error('missing/invalid answer ' + it.id);
      total += ans[it.id];
    });
    var b = band(ins.interpretation, total);
    return {
      total: total,
      level: b.level, label: b.label,
      needs8q: needs8q(Q, total),
      helpCard: ans.q9 > 0,                       // safety.showHelpCardWhen: "q9 > 0"
      severe: b.level === 'severe'
    };
  }
  function needs8q(Q, total) {
    var rule = Q.instruments['9q'].next.rule;     // "total > 7"
    var m = /^total\s*>\s*(\d+)$/.exec(rule);
    if (!m) throw new Error('unsupported rule ' + rule);
    return total > +m[1];
  }

  // ลำดับข้อ 8Q ที่ต้องถาม (ข้อ 3a ถามเมื่อข้อ 3 = ใช่)
  function items8q(Q, ans) {
    return Q.instruments['8q'].items.filter(function (it) {
      if (!it.showIf) return true;
      var m = /^(\w+)\s*==\s*(\w+)$/.exec(it.showIf);
      return ans[m[1]] === m[2];
    });
  }
  function score8q(Q, ans) {
    var ins = Q.instruments['8q'];
    var total = 0;
    items8q(Q, ans).forEach(function (it) {
      var v = ans[it.id];
      if (!(v in it.scores)) throw new Error('missing/invalid answer ' + it.id);
      total += it.scores[v];
    });
    var b = band(ins.interpretation, total);
    var hm = /^total\s*>=\s*(\d+)$/.exec(ins.safety.showHelpCardWhen);
    return {
      total: total, level: b.level, label: b.label,
      helpCard: total >= +hm[1],
      severe: b.level === 'severe'
    };
  }

  // ---------- สถิติ (ตาม Bauer 2018: mean, SD, min, max, linear slope) ----------
  function stats(points) { // points: [{x: วันเป็นตัวเลข, y}]
    var n = points.length;
    if (!n) return null;
    var ys = points.map(function (p) { return p.y; });
    var mean = ys.reduce(function (a, b) { return a + b; }, 0) / n;
    var sd = n > 1 ? Math.sqrt(ys.reduce(function (a, y) { return a + (y - mean) * (y - mean); }, 0) / (n - 1)) : null;
    var slope = null;
    if (n > 1) {
      var mx = points.reduce(function (a, p) { return a + p.x; }, 0) / n;
      var sxx = 0, sxy = 0;
      points.forEach(function (p) { sxx += (p.x - mx) * (p.x - mx); sxy += (p.x - mx) * (p.y - mean); });
      slope = sxx ? sxy / sxx : null;
    }
    return { n: n, mean: mean, sd: sd, min: Math.min.apply(null, ys), max: Math.max.apply(null, ys), slope: slope };
  }
  // ค่าเฉลี่ย 7 วันย้อนหลัง (วันนั้น + 6 วันก่อนหน้า) เฉพาะวันที่มีข้อมูล; points: [{date, v}] เรียงตามวันที่
  function avg7(points) {
    return points.map(function (p) {
      var from = addDays(p.date, -6), s = 0, n = 0;
      points.forEach(function (q) { if (q.date >= from && q.date <= p.date) { s += q.v; n++; } });
      return { date: p.date, v: s / n };
    });
  }
  function round1(v) { return v === null || v === undefined ? null : Math.round(v * 10) / 10; }

  // เทียบตัวเลข: คะแนนต่ำกว่า = ดีขึ้น (ทุกแบบในแอปนี้ คะแนนสูง = อาการมาก)
  function compare(prev, cur) {
    if (prev === null || prev === undefined || cur === null || cur === undefined) return null;
    var a = round1(prev), b = round1(cur);
    if (b < a) return 'better';
    if (b > a) return 'worse';
    return 'same';
  }

  // ---------- บันทึกเพิ่มเติม (แบบบันทึกส่วนตัว) ----------
  // ค่าในแถวรายวัน: row.extra = { S07: 7.5, M03: 2, X01: 1, F03: 'na', ... } — ตัวเลข = คำตอบ, ข้อความ = สถานะ (ไม่ทราบ ฯลฯ), ไม่มี key = ไม่มีข้อมูล
  // สรุปเป็นตัวเลขเท่านั้น ไม่รวมคะแนนข้ามข้อ ไม่แปลผล
  function extraSummary(Q, dailyRows) {
    var ins = Q.instruments.extra;
    if (!ins) return null;
    var out = {};
    ins.items.forEach(function (it) {
      var vals = [], status = {}, points = [];
      dailyRows.forEach(function (r) {
        var v = r.extra ? r.extra[it.id] : undefined;
        if (typeof v === 'number') { vals.push(v); points.push({ date: r.date, v: v }); }
        else if (typeof v === 'string') status[v] = (status[v] || 0) + 1;
      });
      var o = { id: it.id, kind: it.kind, n: vals.length, status: status };
      if (it.kind === 'yesno') {
        o.counts = {};
        it.options.forEach(function (op) { o.counts[op.value] = vals.filter(function (v) { return v === op.value; }).length; });
      } else {
        o.points = points;
        o.mean = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
        o.min = vals.length ? Math.min.apply(null, vals) : null;
        o.max = vals.length ? Math.max.apply(null, vals) : null;
      }
      out[it.id] = o;
    });
    return out;
  }
  function hasExtra(rows) { return rows.some(function (r) { return r.extra && Object.keys(r.extra).length; }); }

  // ---------- โน้ตของวัน และคำถามถึงหมอ ----------
  // โน้ต: daily.note = { text, share } (share = ให้หมอเห็นในรายงาน); คำถาม: meta 'questions' = [{ id, date, text, asked: วันที่ถาม|null, answer }]
  function notesOf(rows, sharedOnly) {
    return rows.filter(function (r) { return r.note && r.note.text && (!sharedOnly || r.note.share === true); })
      .map(function (r) { return { date: r.date, text: r.note.text, share: r.note.share === true }; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  function openQuestions(list) {
    return (list || []).filter(function (q) { return !q.asked; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  // รวมคำถามที่แก้ในแบบรายวัน: มี id = แก้ข้อเดิม (ลบข้อความหมด = ลบข้อ), ไม่มี id = ข้อใหม่ของวันนั้น; ข้ออื่นไม่เปลี่ยน
  function mergeQuestions(list, edits, date, newId) {
    var by = {}; edits.forEach(function (e) { if (e.id) by[e.id] = e.text.trim(); });
    var out = [];
    (list || []).forEach(function (q) {
      if (by[q.id] === undefined) { out.push(q); return; }
      if (!by[q.id]) return;
      var c = {}; for (var k in q) c[k] = q[k];
      c.text = by[q.id]; out.push(c);
    });
    edits.forEach(function (e, i) {
      if (!e.id && e.text.trim()) out.push({ id: newId + '-' + i, date: date, text: e.text.trim(), asked: null, answer: '' });
    });
    return out;
  }

  // ---------- ข้อมูลช่วงเวลา ----------
  function riskDays(assessments, from, to, daily) {
    var out = {};
    (daily || []).forEach(function (r) {
      if (inRange(r.date, from, to) && r.helpCard) (out[r.date] = out[r.date] || []).push('daily');
    });
    assessments.forEach(function (a) {
      if (!inRange(a.date, from, to) || !a.helpCard) return;
      (out[a.date] = out[a.date] || []).push(a.type);
    });
    return Object.keys(out).sort().map(function (d) { return { date: d, types: out[d] }; });
  }

  function summarize(Q, daily, assessments, from, to) {
    var d = daily.filter(function (r) { return inRange(r.date, from, to); })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var base = from;
    var dStats = stats(d.map(function (r) { return { x: diffDays(base, r.date), y: r.total }; }));
    var pick = function (type) {
      return assessments.filter(function (a) { return a.type === type && inRange(a.date, from, to); })
        .sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    };
    var q9 = pick('9q'), q8 = pick('8q');
    var st = function (arr) { return stats(arr.map(function (a) { return { x: diffDays(base, a.date), y: a.total }; })); };
    return {
      from: from, to: to,
      days: diffDays(from, to) + 1,
      daily: d, dailyStats: dStats,
      q9: q9, q9Stats: st(q9),
      q8: q8, q8Stats: st(q8),
      meds: medSummary(d),
      extra: hasExtra(d) ? extraSummary(Q, d) : null,
      notes: notesOf(d),
      risk: riskDays(assessments, from, to, d)
    };
  }

  // รายงานรายเดือน (snapshot ตัวเลข ณ เวลาสร้าง)
  function monthlyReport(Q, daily, assessments, mk, now) {
    var r = monthRange(mk), p = monthRange(addMonths(mk, -1));
    var cur = summarize(Q, daily, assessments, r[0], r[1]);
    var prev = summarize(Q, daily, assessments, p[0], p[1]);
    var last = function (arr) { return arr.length ? arr[arr.length - 1].total : null; };
    return {
      month: mk,
      generatedAt: now,
      daysInMonth: daysInMonth(mk),
      daysAnswered: cur.daily.length,
      daily: cur.daily.map(function (x) { return { date: x.date, total: x.total }; }),
      meds: cur.meds,
      extra: cur.extra,
      dailyStats: cur.dailyStats,
      q9: cur.q9.map(slim), q8: cur.q8.map(slim),
      risk: cur.risk,
      compare: {
        prevMonth: addMonths(mk, -1),
        dailyMean: { prev: prev.dailyStats ? round1(prev.dailyStats.mean) : null, cur: cur.dailyStats ? round1(cur.dailyStats.mean) : null,
                     result: compare(prev.dailyStats && prev.dailyStats.mean, cur.dailyStats && cur.dailyStats.mean) },
        q9Last: { prev: last(prev.q9), cur: last(cur.q9), result: compare(last(prev.q9), last(cur.q9)) }
      }
    };
  }
  function slim(a) { return { date: a.date, at: a.at, total: a.total, level: a.level, label: a.label, helpCard: a.helpCard }; }

  // เดือนที่ต้องสร้างรายงาน: ทุกเดือนที่จบแล้ว ตั้งแต่เดือนที่เริ่มใช้แอป จนถึงเดือนก่อนหน้า ที่ยังไม่มีรายงาน
  function pendingMonths(startKey, todayKey, existing) {
    var out = [], mk = monthKey(startKey), end = addMonths(monthKey(todayKey), -1);
    var have = {}; existing.forEach(function (m) { have[m] = true; });
    while (mk <= end) { if (!have[mk]) out.push(mk); mk = addMonths(mk, 1); }
    return out;
  }

  // 9Q: จำนวนวันที่เหลือจนครบ 14 วัน
  function next9q(Q, assessments, todayKey) {
    var last = assessments.filter(function (a) { return a.type === '9q'; })
      .sort(function (a, b) { return a.at < b.at ? -1 : 1; }).pop();
    var m = /(\d+)/.exec(Q.instruments['9q'].frequency); // "ทุก 14 วัน"
    var every = +m[1];
    if (!last) return { last: null, due: true, remaining: 0, every: every, dueDate: null };
    var remaining = every - diffDays(last.date, todayKey);
    return { last: last, due: remaining <= 0, remaining: Math.max(0, remaining), every: every, dueDate: addDays(last.date, every) };
  }

  // ---------- รายการแจ้งเตือน (กระดิ่ง) ----------
  var BACKFILL_DAYS = 7;   // กรอกย้อนหลังได้ 7 วัน (ผู้ใช้ยืนยัน)
  var BACKUP_EVERY = 30;   // เตือนสำรองข้อมูลทุก 30 วัน
  // วันที่ยังไม่ได้กรอกแบบรายวัน ใน 7 วันล่าสุด ก่อนวันนี้ นับจากวันแรกที่ใช้แอป เรียงใหม่ไปเก่า (วันนี้ยังไม่ถือว่าลืม)
  function missingDaily(Q, daily, startKey, todayKey) {
    var have = {}, first = startKey || todayKey, last = dailyRecordDate(Q, todayKey), out = [];
    daily.forEach(function (r) { have[r.date] = true; if (r.date < first) first = r.date; });
    for (var i = 1; i <= BACKFILL_DAYS; i++) {
      var k = addDays(last, -i);
      if (!have[k] && k >= first) out.push(k);
    }
    return out;
  }
  function canFillDaily(Q, key, todayKey) {
    var last = dailyRecordDate(Q, todayKey);
    return /^\d{4}-\d{2}-\d{2}$/.test(key) && key <= last && key >= addDays(last, -BACKFILL_DAYS);
  }
  // ข้อมูลรายวันที่ผิดรูปแบบ: คะแนนอยู่นอกช่วง, คะแนนรวมไม่ตรงกับผลบวก, วันที่อยู่ในอนาคต, ชั่วโมงหลับนอก 0–24
  function dailyErrors(Q, r, todayKey) {
    var ins = Q.instruments.daily, lo = ins.itemScoreRange[0], hi = ins.itemScoreRange[1], sum = 0, bad = false, out = [];
    ins.items.forEach(function (it) { var v = r[it.id]; sum += v; if (!(v >= lo && v <= hi && Math.floor(v) === v)) bad = true; });
    if (bad) out.push('range');
    if (sum !== r.total) out.push('total');
    if (r.date > dailyRecordDate(Q, todayKey)) out.push('future');
    (Q.instruments.extra ? Q.instruments.extra.items : []).forEach(function (it) {
      var v = r.extra && r.extra[it.id];
      if (it.kind === 'hours' && typeof v === 'number' && !(v >= 0 && v <= 24)) out.push('hours');
    });
    return out;
  }
  // 9Q ล่าสุดที่เข้าเงื่อนไขต้องทำ 8Q แต่ยังไม่มี 8Q ตามมา
  function pending8q(Q, assessments) {
    var as = assessments.slice().sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    var last = as.filter(function (a) { return a.type === '9q'; }).pop();
    if (!last || !needs8q(Q, last.total)) return null;
    var done = as.some(function (a) { return a.type === '8q' && (a.linkedTo === last.id || a.at > last.at); });
    return done ? null : last;
  }
  // d: { daily, assessments, meds, visits, questions, startDate, lastBackup, off } → ข้อมูลล้วน ข้อความอยู่ใน app.js
  function alerts(Q, d, todayKey) {
    var out = [], last = dailyRecordDate(Q, todayKey), off = d.off || [];
    var p8 = pending8q(Q, d.assessments);
    if (p8) out.push({ kind: '8q', q9: p8 });
    d.daily.forEach(function (r) {
      var e = dailyErrors(Q, r, todayKey);
      if (e.length) out.push({ kind: 'wrong', date: r.date, errors: e });
    });
    var miss = missingDaily(Q, d.daily, d.startDate, todayKey);
    if (miss.length) out.push({ kind: 'missing', dates: miss });
    var n9 = next9q(Q, d.assessments, todayKey);
    if (n9.due) out.push({ kind: '9q', dueDate: n9.dueDate });
    // ยาก่อนนอนที่เว้นไว้ตอนตอบ (ยังไม่ถึงเวลากิน)
    var bed = d.daily.filter(function (r) { return canFillDaily(Q, r.date, todayKey) && (r.meds || []).some(function (m) { return m.taken === null; }); })
      .map(function (r) { return r.date; }).sort().reverse();
    if (bed.length) out.push({ kind: 'bed', dates: bed });
    var X = Q.instruments.extra, part = [];
    d.daily.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (r) {
      if (!canFillDaily(Q, r.date, todayKey) || off.indexOf('part:' + r.date) >= 0) return;
      var left = X ? X.items.filter(function (it) { return !r.extra || r.extra[it.id] === undefined; }).length : 0;
      var meds = r.date === last && (d.meds || []).length > 0 && !(r.meds && r.meds.length);
      if (left || meds) part.push({ date: r.date, extra: left, meds: meds });
    });
    if (part.length) out.push({ kind: 'part', days: part, off: part.map(function (x) { return 'part:' + x.date; }) });
    (d.visits || []).forEach(function (v) {
      var n = diffDays(todayKey, v), key = 'visit:' + v;
      if ((n === 0 || n === 1) && off.indexOf(key) < 0) out.push({ kind: 'visit', date: v, days: n, asks: openQuestions(d.questions).length, off: [key] });
    });
    var first = d.daily.map(function (r) { return r.date; }).concat(d.assessments.map(function (a) { return a.date; })).sort()[0];
    var from = d.lastBackup || first;
    if (first && diffDays(from, todayKey) >= BACKUP_EVERY) out.push({ kind: 'backup', last: d.lastBackup || null });
    return out;
  }
  function alertCount(list) { return list.reduce(function (n, a) { return n + (a.dates ? a.dates.length : 1); }, 0); }

  // วันจันทร์ของสัปดาห์ที่มีวันนั้น (สัปดาห์ = จันทร์–อาทิตย์)
  function weekStart(k) { return addDays(k, -((parseKey(k).getDay() + 6) % 7)); }

  // รอบพบหมอ: ตั้งแต่วันพบหมอครั้งที่ i ถึงวันก่อนพบหมอครั้งถัดไป (รอบสุดท้ายถึงวันนี้)
  // n = 0 คือช่วงก่อนพบหมอครั้งแรก เริ่มจากวันแรกที่มีข้อมูล (firstKey)
  function visitRounds(visits, firstKey, todayKey) {
    var v = visits.filter(function (d, i) { return visits.indexOf(d) === i; }).sort();
    if (!v.length) return [];
    var out = [];
    var add = function (n, from, next) {
      var to = next ? addDays(next, -1) : todayKey;
      if (to > todayKey) to = todayKey;
      if (from <= to) out.push({ n: n, from: from, to: to });
    };
    if (firstKey && firstKey < v[0]) add(0, firstKey, v[0]);
    v.forEach(function (d, i) { add(i + 1, d, v[i + 1]); });
    return out;
  }
  // ผลต่างของค่าที่ปัดทศนิยม 1 ตำแหน่งแล้ว (ให้ตรงกับตัวเลขที่แสดง) ไม่ตีความดีหรือแย่
  function diff1(prev, cur) {
    if (prev === null || prev === undefined || cur === null || cur === undefined) return null;
    return round1(round1(cur) - round1(prev));
  }

  // ---------- สำรองข้อมูล ----------
  var BACKUP_FORMAT = 'mdd-backup';
  var BACKUP_VERSION = 2; // 2 = รายวัน 9 ข้อ + บันทึกยา
  function validateBackup(o) {
    if (!o || o.format !== BACKUP_FORMAT || (o.version !== 1 && o.version !== BACKUP_VERSION)) throw new Error('ไฟล์ไม่ใช่ไฟล์สำรองของแอปนี้');
    ['daily', 'assessments', 'reports', 'meta'].forEach(function (k) {
      if (!Array.isArray(o[k])) throw new Error('ไฟล์สำรองไม่ครบ (' + k + ')');
    });
    o.daily.forEach(function (r) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || typeof r.total !== 'number') throw new Error('ข้อมูลรายวันไม่ถูกต้อง');
    });
    o.assessments.forEach(function (a) {
      if ((a.type !== '9q' && a.type !== '8q') || typeof a.total !== 'number' || !/^\d{4}-\d{2}-\d{2}$/.test(a.date)) throw new Error('ข้อมูลแบบประเมินไม่ถูกต้อง');
    });
    return o;
  }

  return {
    pad: pad, dateKey: dateKey, parseKey: parseKey, addDays: addDays, diffDays: diffDays,
    monthKey: monthKey, addMonths: addMonths, daysInMonth: daysInMonth, monthRange: monthRange,
    appDay: appDay, dailyRecordDate: dailyRecordDate, band: band, isCurrentDaily: isCurrentDaily, medSummary: medSummary, medTimes: medTimes, lastMedTime: lastMedTime, medRows: medRows, medKey: medKey, MED_SLOTS: MED_SLOTS, extraSummary: extraSummary, BACKUP_VERSION: BACKUP_VERSION,
    scoreDaily: scoreDaily, score9q: score9q, needs8q: needs8q, items8q: items8q, score8q: score8q,
    stats: stats, round1: round1, compare: compare, summarize: summarize, riskDays: riskDays,
    monthlyReport: monthlyReport, pendingMonths: pendingMonths, next9q: next9q,
    notesOf: notesOf, openQuestions: openQuestions, mergeQuestions: mergeQuestions,
    weekStart: weekStart, visitRounds: visitRounds, diff1: diff1, avg7: avg7,
    missingDaily: missingDaily, canFillDaily: canFillDaily, dailyErrors: dailyErrors, pending8q: pending8q, alerts: alerts, alertCount: alertCount,
    BACKUP_FORMAT: BACKUP_FORMAT, validateBackup: validateBackup
  };
});
