// รัน: node tests/core.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const C = require('../js/core.js');
const Q = require('../questions.json');

let pass = 0;
function t(name, fn) { fn(); pass++; console.log('PASS', name); }

const ans9 = (total, q9 = 0) => { // สร้างคำตอบ 9Q ให้ได้คะแนนรวมตามต้องการ
  const a = { q9 };
  let left = total - q9;
  for (let i = 1; i <= 8; i++) { const v = Math.min(3, left); a['q' + i] = v; left -= v; }
  assert.strictEqual(left, 0);
  return a;
};

t('9Q boundaries 0/6/7/12/13/18/19/27', () => {
  const cases = { 0: 'none_or_minimal', 6: 'none_or_minimal', 7: 'mild', 12: 'mild', 13: 'moderate', 18: 'moderate', 19: 'severe', 27: 'severe' };
  for (const [total, level] of Object.entries(cases)) {
    const r = C.score9q(Q, ans9(+total, +total === 27 ? 3 : 0));
    assert.strictEqual(r.total, +total); assert.strictEqual(r.level, level, 'total ' + total);
  }
});
t('9Q labels verbatim from questions.json', () => {
  assert.strictEqual(C.score9q(Q, ans9(19)).label, 'มีอาการของโรคซึมเศร้าระดับรุนแรง');
  assert.strictEqual(C.score9q(Q, ans9(6)).label, 'ไม่มีอาการของโรคซึมเศร้าหรือมีอาการของโรคซึมเศร้าระดับน้อยมาก');
});
t('8Q opens only when 9Q > 7 (7 → no, 8 → yes)', () => {
  assert.strictEqual(C.score9q(Q, ans9(7)).needs8q, false);
  assert.strictEqual(C.score9q(Q, ans9(8)).needs8q, true);
  assert.strictEqual(C.score9q(Q, ans9(6)).needs8q, false);
});
t('help card when 9Q item 9 > 0, even with low total', () => {
  assert.strictEqual(C.score9q(Q, ans9(1, 1)).helpCard, true);
  assert.strictEqual(C.score9q(Q, ans9(1, 1)).needs8q, false);
  assert.strictEqual(C.score9q(Q, ans9(20, 0)).helpCard, false);
});
t('9Q rejects missing answers', () => {
  assert.throws(() => C.score9q(Q, { q1: 1 }));
});

const all8 = (v) => Object.fromEntries(['s1','s2','s3','s4','s5','s6','s7','s8'].map(k => [k, v]));
t('8Q scores, 3a only when item 3 = yes', () => {
  assert.strictEqual(C.score8q(Q, all8('no')).total, 0);
  assert.deepStrictEqual(C.items8q(Q, all8('no')).map(i => i.id), ['s1','s2','s3','s4','s5','s6','s7','s8']);
  assert.deepStrictEqual(C.items8q(Q, all8('yes')).map(i => i.id), ['s1','s2','s3','s3a','s4','s5','s6','s7','s8']);
  assert.strictEqual(C.score8q(Q, { ...all8('yes'), s3a: 'cannot' }).total, 52);
  assert.strictEqual(C.score8q(Q, { ...all8('yes'), s3a: 'can' }).total, 44);
  assert.throws(() => C.score8q(Q, all8('yes'))); // ขาด 3a
});
t('8Q boundaries 0/1/8/9/16/17 + help card ≥1', () => {
  const mk = (o) => ({ ...all8('no'), ...o });
  const r0 = C.score8q(Q, mk({}));          assert.strictEqual(r0.level, 'none'); assert.strictEqual(r0.helpCard, false); assert.strictEqual(r0.label, null);
  const r1 = C.score8q(Q, mk({ s1: 'yes' })); assert.strictEqual(r1.total, 1); assert.strictEqual(r1.level, 'mild'); assert.strictEqual(r1.helpCard, true);
  const r8 = C.score8q(Q, mk({ s4: 'yes' })); assert.strictEqual(r8.total, 8); assert.strictEqual(r8.level, 'mild');
  const r9 = C.score8q(Q, mk({ s5: 'yes' })); assert.strictEqual(r9.total, 9); assert.strictEqual(r9.level, 'moderate');
  const r16b = C.score8q(Q, mk({ s3: 'yes', s3a: 'can', s2: 'yes', s4: 'yes' })); assert.strictEqual(r16b.total, 16); assert.strictEqual(r16b.level, 'moderate');
  const r17 = C.score8q(Q, mk({ s4: 'yes', s5: 'yes' })); assert.strictEqual(r17.total, 17); assert.strictEqual(r17.level, 'severe'); assert.strictEqual(r17.severe, true);
});
t('daily score 9..45 (9 items), help card when item 9 > 1, invalid rejected', () => {
  const all = v => { const a = {}; for (let k = 1; k <= 9; k++) a['d' + k] = v; return a; };
  assert.strictEqual(Q.instruments.daily.items.length, 9);
  assert.deepStrictEqual(Q.instruments.daily.items.map(i => i.text), Q.instruments['9q'].items.map(i => i.text));
  assert.strictEqual(C.scoreDaily(Q, all(1)).total, 9);
  assert.strictEqual(C.scoreDaily(Q, all(5)).total, 45);
  assert.strictEqual(C.scoreDaily(Q, all(1)).helpCard, false);
  assert.strictEqual(C.scoreDaily(Q, Object.assign(all(1), { d9: 2 })).helpCard, true);
  assert.strictEqual(C.scoreDaily(Q, Object.assign(all(5), { d9: 1 })).helpCard, false);
  assert.throws(() => C.scoreDaily(Q, { d1: 3, d2: 3 }));
  assert.throws(() => C.scoreDaily(Q, Object.assign(all(1), { d4: 0 })));
  assert.strictEqual(C.isCurrentDaily(Q, Object.assign({ date: 'x' }, all(2))), true);
  assert.strictEqual(C.isCurrentDaily(Q, { date: 'x', d1: 3, d2: 3, total: 6 }), false);
});
t('med summary counts taken / not taken per dose; daily risk days', () => {
  const m = (taken, mg) => ({ name: 'A', mg: mg || 50, count: 1, time: '08:00', taken });
  const rows = [{ date: '2026-12-01', meds: [m(true)] }, { date: '2026-12-02', meds: [m(false)] }, { date: '2026-12-03', meds: [m(true, 100)] }, { date: '2026-12-04' }];
  assert.deepStrictEqual(C.medSummary(rows), [
    { name: 'A', mg: 50, count: 1, time: '08:00', taken: 1, notTaken: 1 },
    { name: 'A', mg: 100, count: 1, time: '08:00', taken: 1, notTaken: 0 }]);
  const risk = C.riskDays([{ type: '9q', date: '2026-12-02', helpCard: true }], '2026-12-01', '2026-12-31', [{ date: '2026-12-02', helpCard: true }, { date: '2026-12-05', helpCard: true }, { date: '2026-12-06', helpCard: false }]);
  assert.deepStrictEqual(risk, [{ date: '2026-12-02', types: ['daily', '9q'] }, { date: '2026-12-05', types: ['daily'] }]);
});
t('daily record date = day answered; app day starts 04:00', () => {
  assert.strictEqual(C.dailyRecordDate(Q, '2026-12-07'), '2026-12-07');
  const d = (...a) => C.appDay(new Date(...a));
  assert.strictEqual(d(2026, 11, 24, 0, 0), '2026-12-23');
  assert.strictEqual(d(2026, 11, 24, 3, 59, 59), '2026-12-23');
  assert.strictEqual(d(2026, 11, 24, 4, 0), '2026-12-24');
  assert.strictEqual(d(2026, 11, 24, 23, 59), '2026-12-24');
  assert.strictEqual(d(2027, 0, 1, 1, 0), '2026-12-31');
  assert.strictEqual(d(2028, 2, 1, 1, 0), '2028-02-29');
});
t('9Q due after 14 days', () => {
  assert.strictEqual(C.next9q(Q, [], '2026-12-07').due, true);
  const a = [{ type: '9q', date: '2026-12-01', at: '2026-12-01T10:00' }];
  assert.strictEqual(C.next9q(Q, a, '2026-12-07').remaining, 8);
  assert.strictEqual(C.next9q(Q, a, '2026-12-14').due, false);
  assert.strictEqual(C.next9q(Q, a, '2026-12-15').due, true);
});
t('pending months: none in first month, cross-year list', () => {
  assert.deepStrictEqual(C.pendingMonths('2026-12-07', '2026-12-31', []), []);
  assert.deepStrictEqual(C.pendingMonths('2026-11-20', '2027-02-03', []), ['2026-11', '2026-12', '2027-01']);
  assert.deepStrictEqual(C.pendingMonths('2026-11-20', '2027-02-03', ['2026-12']), ['2026-11', '2027-01']);
});
t('monthly report: month with no data', () => {
  const r = C.monthlyReport(Q, [], [], '2027-01', 'now');
  assert.strictEqual(r.daysAnswered, 0); assert.strictEqual(r.daysInMonth, 31);
  assert.strictEqual(r.dailyStats, null); assert.deepStrictEqual(r.q9, []); assert.deepStrictEqual(r.risk, []);
  assert.strictEqual(r.compare.dailyMean.result, null); assert.strictEqual(r.compare.prevMonth, '2026-12');
});
t('monthly report: January compares with previous December (cross-year)', () => {
  const daily = [
    { date: '2026-12-30', total: 8 }, { date: '2026-12-31', total: 6 },
    { date: '2027-01-01', total: 4 }, { date: '2027-01-02', total: 4 }, { date: '2027-02-01', total: 10 }
  ];
  const as = [
    { type: '9q', date: '2026-12-20', at: '2026-12-20T09:00', total: 14, level: 'moderate', helpCard: false },
    { type: '9q', date: '2027-01-10', at: '2027-01-10T09:00', total: 8, level: 'mild', helpCard: true },
    { type: '8q', date: '2027-01-10', at: '2027-01-10T09:05', total: 1, level: 'mild', helpCard: true }
  ];
  const r = C.monthlyReport(Q, daily, as, '2027-01', 'now');
  assert.strictEqual(r.daysAnswered, 2);
  assert.strictEqual(r.dailyStats.mean, 4); assert.strictEqual(r.dailyStats.min, 4); assert.strictEqual(r.dailyStats.max, 4);
  assert.deepStrictEqual(r.compare.dailyMean, { prev: 7, cur: 4, result: 'better' });
  assert.deepStrictEqual(r.compare.q9Last, { prev: 14, cur: 8, result: 'better' });
  assert.strictEqual(r.q9.length, 1); assert.strictEqual(r.q8.length, 1);
  assert.deepStrictEqual(r.risk, [{ date: '2027-01-10', types: ['9q', '8q'] }]);
  const feb = C.monthlyReport(Q, daily, as, '2027-02', 'now');
  assert.deepStrictEqual(feb.compare.dailyMean, { prev: 4, cur: 10, result: 'worse' });
  assert.strictEqual(feb.daysInMonth, 28);
});
t('compare same', () => { assert.strictEqual(C.compare(5.04, 4.96), 'same'); });
t('stats: mean/sd/min/max/slope', () => {
  const s = C.stats([{ x: 0, y: 2 }, { x: 1, y: 4 }, { x: 2, y: 6 }]);
  assert.strictEqual(s.mean, 4); assert.strictEqual(s.min, 2); assert.strictEqual(s.max, 6); assert.strictEqual(s.slope, 2); assert.strictEqual(s.sd, 2);
});
t('backup validation', () => {
  assert.throws(() => C.validateBackup({}));
  assert.ok(C.validateBackup({ format: 'mdd-backup', version: 1, daily: [], assessments: [], reports: [], meta: [] }));
  assert.ok(C.validateBackup({ format: 'mdd-backup', version: 2, daily: [], assessments: [], reports: [], meta: [] }));
  assert.throws(() => C.validateBackup({ format: 'mdd-backup', version: 3, daily: [], assessments: [], reports: [], meta: [] }));
  assert.throws(() => C.validateBackup({ format: 'mdd-backup', version: 1, daily: [{ date: 'x', total: 1 }], assessments: [], reports: [], meta: [] }));
});
t('extra (Daily Checklist): 8 items, verbatim labels, numbers only, statuses counted separately', () => {
  const X = Q.instruments.extra;
  assert.deepStrictEqual(X.items.map(i => i.id), ['S07', 'M03', 'M05', 'M06', 'X01', 'M15', 'F03', 'L05']);
  assert.strictEqual(X.scales.symptom[4].label, 'มากที่สุดหรือรุนแรงมากตามการรับรู้ของตน');
  assert.strictEqual(X.scales.impact[0].label, 'ทำได้ตามปกติ ไม่มีผลกระทบ');
  assert.strictEqual(X.safety, null); // ไม่เพิ่มเงื่อนไขการ์ดช่วยเหลือ
  const rows = [
    { date: '2026-12-01', total: 9, extra: { S07: 7.5, M03: 2, X01: 1, F03: 'na' } },
    { date: '2026-12-02', total: 9, extra: { S07: 5, M03: 'unknown', X01: 0 } },
    { date: '2026-12-03', total: 9 }];
  const e = C.extraSummary(Q, rows);
  assert.strictEqual(e.S07.mean, 6.25); assert.strictEqual(e.S07.min, 5); assert.strictEqual(e.S07.max, 7.5);
  assert.strictEqual(e.M03.n, 1); assert.strictEqual(e.M03.status.unknown, 1);
  assert.deepStrictEqual(e.X01.counts, { 0: 1, 1: 1 });
  assert.strictEqual(e.F03.n, 0); assert.strictEqual(e.F03.mean, null); assert.strictEqual(e.F03.status.na, 1);
  assert.strictEqual(e.L05.n, 0);
  assert.strictEqual(C.summarize(Q, rows.slice(2), [], '2026-12-01', '2026-12-31').extra, null);
  assert.strictEqual(C.summarize(Q, rows, [], '2026-12-01', '2026-12-31').dailyStats.mean, 9); // ไม่รวมกับคะแนนรายวัน
});
t('next9q dueDate, weekStart, visitRounds, diff1', () => {
  const as = [{ type: '9q', date: '2026-12-20', at: '2026-12-20T09:00:00Z', total: 3 }];
  assert.strictEqual(C.next9q(Q, as, '2026-12-23').dueDate, '2027-01-03');
  assert.strictEqual(C.next9q(Q, [], '2026-12-23').dueDate, null);
  assert.strictEqual(C.weekStart('2026-12-23'), '2026-12-21'); // พุธ → จันทร์
  assert.strictEqual(C.weekStart('2026-12-21'), '2026-12-21');
  assert.strictEqual(C.weekStart('2027-01-03'), '2026-12-28'); // อาทิตย์ ข้ามปี
  assert.deepStrictEqual(C.visitRounds([], '2026-10-01', '2026-12-23'), []);
  assert.deepStrictEqual(C.visitRounds(['2026-12-10', '2026-11-10', '2026-11-10'], '2026-10-01', '2026-12-23'), [
    { n: 0, from: '2026-10-01', to: '2026-11-09' }, { n: 1, from: '2026-11-10', to: '2026-12-09' }, { n: 2, from: '2026-12-10', to: '2026-12-23' }]);
  // นัดในอนาคต: รอบปัจจุบันนับถึงวันนี้ และยังไม่มีรอบของนัดนั้น
  assert.deepStrictEqual(C.visitRounds(['2026-12-10', '2027-01-15'], null, '2026-12-23'), [{ n: 1, from: '2026-12-10', to: '2026-12-23' }]);
  assert.strictEqual(C.diff1(10, 7.25), -2.7); // 7.3 − 10
  assert.strictEqual(C.diff1(5, 5.04), 0);
  assert.strictEqual(C.diff1(null, 5), null);
});
t('avg7: trailing 7 calendar days, only days with data', () => {
  const r = C.avg7([{ date: '2026-12-01', v: 4 }, { date: '2026-12-02', v: 2 }, { date: '2026-12-07', v: 0 }, { date: '2026-12-08', v: 1 }, { date: '2026-12-20', v: 3 }]);
  assert.deepStrictEqual(r.map(p => p.v), [4, 3, 2, 1, 3]); // 8 ธ.ค. = เฉลี่ยของวันที่ 2, 7, 8 (ไม่รวมวันที่ 1)
});
const dayRow = (date, extra) => { const r = { date, total: 9 }; for (let k = 1; k <= 9; k++) r['d' + k] = 1; return Object.assign(r, extra || {}); };
const allExtra = Object.fromEntries(Q.instruments.extra.items.map(i => [i.id, 'unknown']));
t('missingDaily: last 7 days, never before first use', () => {
  assert.deepStrictEqual(C.missingDaily(Q, [], '2026-12-23', '2026-12-23'), []); // วันนี้ยังไม่ถือว่าลืม
  assert.deepStrictEqual(C.missingDaily(Q, [dayRow('2026-12-21')], '2026-12-20', '2026-12-23'), ['2026-12-22', '2026-12-20']);
  assert.strictEqual(C.missingDaily(Q, [], '2026-01-01', '2026-12-23').length, 7);
  assert.deepStrictEqual(C.missingDaily(Q, [dayRow('2026-12-31')], '2026-12-30', '2027-01-02'), ['2027-01-01', '2026-12-30']); // ข้ามปี
  assert.deepStrictEqual(['2026-12-24', '2026-12-23', '2026-12-22', '2026-12-16', '2026-12-15', 'x'].map(k => C.canFillDaily(Q, k, '2026-12-23')), [false, true, true, true, false, false]);
});
t('dailyErrors: range / total / future / hours', () => {
  const e = (r) => C.dailyErrors(Q, r, '2026-12-23');
  assert.deepStrictEqual(e(dayRow('2026-12-22')), []);
  assert.deepStrictEqual(e(dayRow('2026-12-22', { d1: 6, total: 14 })), ['range']);
  assert.deepStrictEqual(e(dayRow('2026-12-22', { total: 12 })), ['total']);
  assert.deepStrictEqual(e(dayRow('2026-12-24')), ['future']);
  assert.deepStrictEqual(e(dayRow('2026-12-22', { extra: { S07: 25 } })), ['hours']);
});
t('pending8q: only latest 9Q > 7 without a following 8Q', () => {
  const n = (id, total, at) => ({ id, type: '9q', total, at, date: at.slice(0, 10) });
  assert.strictEqual(C.pending8q(Q, []), null);
  assert.strictEqual(C.pending8q(Q, [n(1, 7, '2026-12-01T01:00Z')]), null);
  assert.strictEqual(C.pending8q(Q, [n(1, 8, '2026-12-01T01:00Z')]).id, 1);
  assert.strictEqual(C.pending8q(Q, [n(1, 8, '2026-12-01T01:00Z'), { type: '8q', linkedTo: 1, total: 0, at: '2026-12-01T01:05Z', date: '2026-12-01' }]), null);
  assert.strictEqual(C.pending8q(Q, [n(1, 8, '2026-12-01T01:00Z'), n(2, 3, '2026-12-15T01:00Z')]), null);
});
t('alerts: kinds, count, dismissed, visit, backup', () => {
  const run = (d) => C.alerts(Q, Object.assign({ daily: [], assessments: [] }, d), '2026-12-23');
  const q9 = { id: 1, type: '9q', total: 3, date: '2026-12-20', at: '2026-12-20T01:00Z' };
  const ok = { daily: [dayRow('2026-12-23', { extra: allExtra })], assessments: [q9], startDate: '2026-12-23' };
  assert.deepStrictEqual(run(ok), []);
  assert.deepStrictEqual(run(Object.assign({}, ok, { meds: [{ id: 'm' }] })).map(a => a.kind), ['part']);
  const part = run(Object.assign({}, ok, { daily: [dayRow('2026-12-23')] }));
  assert.strictEqual(part[0].kind, 'part');
  assert.deepStrictEqual(run(Object.assign({}, ok, { daily: [dayRow('2026-12-23')], off: part[0].off })), []);
  assert.deepStrictEqual(run(Object.assign({}, ok, { visits: ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'] })).map(a => a.days), [0, 1]);
  const old = [dayRow('2026-11-23', { extra: allExtra })].concat(ok.daily);
  assert.deepStrictEqual(run(Object.assign({}, ok, { daily: old, lastBackup: '2026-11-24' })).map(a => a.kind), ['missing']);
  assert.deepStrictEqual(run(Object.assign({}, ok, { daily: old, lastBackup: '2026-11-23' })).map(a => a.kind), ['missing', 'backup']);
  assert.strictEqual(C.alertCount(run({ startDate: '2026-12-01' })), 8); // ลืมกรอก 7 วัน + 9Q
});
t('bedtime dose left blank: alert, not counted', () => {
  const m = (slot, taken) => ({ id: 'a', name: 'A', mg: 1, count: 1, slot, taken });
  const r = dayRow('2026-12-22', { extra: allExtra, meds: [m('am', true), m('bed', null)] });
  const q9 = { id: 1, type: '9q', total: 3, date: '2026-12-20', at: '2026-12-20T01:00Z' };
  assert.deepStrictEqual(C.alerts(Q, { daily: [r], assessments: [q9] }, '2026-12-23'), [{ kind: 'bed', dates: ['2026-12-22'] }]);
  assert.deepStrictEqual(C.medSummary([r]), [{ name: 'A', mg: 1, count: 1, slot: 'am', taken: 1, notTaken: 0 }]);
});
t('daily texts: today / last night', () => {
  const D = Q.instruments.daily, X = Q.instruments.extra;
  assert.ok(D.stem.startsWith('วันนี้') && D.nightStem.startsWith('เมื่อคืน'));
  assert.deepStrictEqual(D.items.concat(X.items).filter(i => i.recall === 'night').map(i => i.id), ['d3', 'S07']);
  assert.ok(X.items.every(i => i.text === i.sourceText));
});
t('meds: slots expand to one row per dose, old clock times kept', () => {
  const cfg = [{ id: 'a', name: 'A', mg: 20, doses: { am: 1, bed: 0.5 } }, { id: 'b', name: 'B', mg: 5, doses: { bed: 2 } }, { id: 'c', name: 'C', mg: 1, count: 1, time: '08:00' }];
  const rows = C.medRows(cfg);
  assert.deepStrictEqual(rows, [{ id: 'a', name: 'A', mg: 20, count: 1, slot: 'am' }, { id: 'a', name: 'A', mg: 20, count: 0.5, slot: 'bed' },
    { id: 'b', name: 'B', mg: 5, count: 2, slot: 'bed' }, { id: 'c', name: 'C', mg: 1, count: 1, time: '08:00' }]);
  assert.deepStrictEqual(C.medRows([]), []);
  const day = (a, b) => ({ meds: [{ id: 'a', name: 'A', mg: 20, count: 1, slot: 'am', taken: a }, { id: 'a', name: 'A', mg: 20, count: 1, slot: 'bed', taken: b }] });
  assert.deepStrictEqual(C.medSummary([day(true, false), day(true, true)]), [
    { name: 'A', mg: 20, count: 1, slot: 'am', taken: 2, notTaken: 0 }, { name: 'A', mg: 20, count: 1, slot: 'bed', taken: 1, notTaken: 1 }]);
});
t('notes and questions: share flag, merge edits, open list, visit alert count', () => {
  const rows = [{ date: '2026-12-02', note: { text: 'b', share: true } }, { date: '2026-12-01', note: { text: 'a', share: false } }, { date: '2026-12-03' }];
  assert.deepStrictEqual(C.notesOf(rows).map(x => x.text), ['a', 'b']);
  assert.deepStrictEqual(C.notesOf(rows, true), [{ date: '2026-12-02', text: 'b', share: true }]);
  const list = [{ id: '1', date: '2026-12-01', text: 'x', asked: null, answer: '' }, { id: '2', date: '2026-12-01', text: 'y', asked: null, answer: '' }, { id: '3', date: '2026-11-01', text: 'z', asked: '2026-11-05', answer: 'ok' }];
  const m = C.mergeQuestions(list, [{ id: '1', text: ' x2 ' }, { id: '2', text: ' ' }, { text: 'new' }, { text: '' }], '2026-12-02', 'q');
  assert.deepStrictEqual(m, [{ id: '1', date: '2026-12-01', text: 'x2', asked: null, answer: '' }, list[2], { id: 'q-2', date: '2026-12-02', text: 'new', asked: null, answer: '' }]);
  assert.strictEqual(list[0].text, 'x');
  assert.deepStrictEqual(C.openQuestions(m).map(q => q.id), ['1', 'q-2']);
  const v = C.alerts(Q, { daily: [], assessments: [], visits: ['2026-12-03'], questions: m }, '2026-12-02').filter(a => a.kind === 'visit')[0];
  assert.strictEqual(v.asks, 2);
});
t('meds: actual time is optional, never splits the day counts', () => {
  const m = (taken, at) => Object.assign({ id: 'a', name: 'A', mg: 20, count: 1, slot: 'am', taken }, at ? { at } : {});
  const rows = [{ date: '2026-12-03', meds: [m(true, '08:15')] }, { date: '2026-12-01', meds: [m(true, '09:00')] }, { date: '2026-12-02', meds: [m(true)] }, { date: '2026-12-04', meds: [m(false)] }, { date: '2026-12-05' }];
  assert.deepStrictEqual(C.medSummary(rows), [{ name: 'A', mg: 20, count: 1, slot: 'am', taken: 3, notTaken: 1 }]);
  assert.deepStrictEqual(C.medTimes(rows).map(x => [x.date, x.items[0].at]), [['2026-12-01', '09:00'], ['2026-12-03', '08:15']]);
});
t('meds: last time of the same slot, before the day only', () => {
  const r = (date, slot, at, taken = true) => ({ date, meds: [{ slot, taken, at }] });
  const rows = [r('2026-12-03', 'bed', '23:00'), r('2026-12-01', 'bed', '22:00'), r('2026-12-02', 'bed', '22:30'), r('2026-12-02', 'am', '08:00')];
  assert.strictEqual(C.lastMedTime(rows, 'bed', '2026-12-03'), '22:30');
  assert.strictEqual(C.lastMedTime(rows, 'am', '2026-12-03'), '08:00');
  assert.strictEqual(C.lastMedTime(rows, 'am', '2026-12-02'), null);
});
console.log(pass + ' tests passed');
