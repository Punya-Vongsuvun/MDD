// ทดสอบปุ่ม PDF ในหน้าติดตาม (ต้องมี pdftotext) ด้วย Playwright (Chromium) — เสิร์ฟไฟล์ผ่าน route interception ไม่ต้องเปิดเซิร์ฟเวอร์
// รัน: node tests/e2e-track-pdf.js <โฟลเดอร์เก็บภาพ>
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'https://mdd.test';
const OUT = process.argv[2] || '/tmp';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };

async function newApp(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: opts.dpr || 1, hasTouch: true, acceptDownloads: true });
  const external = [];
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== ORIGIN) { external.push(u.href); return route.abort(); }
    let f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' } });
  });
  const page = await ctx.newPage();
  if (opts.time) await page.clock.install({ time: new Date(opts.time) });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  return { ctx, page, errs, external };
}
const wait = (p, ms) => p.waitForTimeout(ms);
async function noOverflow(page, name) {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(sw <= 430, `430px no horizontal overflow: ${name} (scrollWidth ${sw})`);
}
async function answer(page, values) { // กดตัวเลือกตามค่า data-v ทีละข้อ
  for (const v of values) {
    await page.locator(`.opt[data-v="${v}"]`).first().click();
    await wait(page, 300);
    if (await page.locator('.sheet').count()) { // การ์ดช่วยเหลือระหว่างทำ
      await page.locator('.sheet [data-v="go"]').click();
    }
    await wait(page, 320);
  }
}
// แถวรายวันแบบ 9 ข้อ (1–5 ต่อข้อ) รวมเท่ากับ total, ข้อ 9 = 1 (ไม่เข้าเงื่อนไขการ์ดช่วยเหลือ)
function mkDaily(date, total, extra) {
  const r = { date, total }; let left = total - 9;
  for (let k = 1; k <= 9; k++) { const add = k < 9 ? Math.min(4, left) : 0; r['d' + k] = 1 + add; left -= add; }
  return Object.assign(r, extra || {});
}
async function seed(page, daily, assessments, meta) {
  await page.evaluate(async ([daily, as, meta]) => {
    for (const d of daily) await DB.put('daily', d);
    for (const a of as) await DB.put('assessments', a);
    for (const [k, v] of Object.entries(meta || {})) await DB.setMeta(k, v);
  }, [daily, assessments, meta]);
}


const { execFileSync } = require('child_process');
const read = (f) => execFileSync('pdftotext', ['-layout', f, '-']).toString().normalize('NFC');
const full = { M03: 2, M05: 1, M06: 0, S07: 7, X01: 0, M15: 0, F03: 0, L05: 0 };

async function flow(browser) {
  const { ctx, page, errs, external } = await newApp(browser, { time: '2026-12-23T12:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  const days = Array.from({ length: 60 }, (_, i) => { const d = new Date(Date.UTC(2026, 11, 23 - i)).toISOString().slice(0, 10); return mkDaily(d, 9 + i % 30, { extra: full, meds: [{ id: 'a', name: 'ยาทดสอบ', mg: 20, count: 1, slot: 'bed', taken: true, at: '22:30' }] }); });
  days[0].note = { text: 'โน้ตส่วนตัว', share: false }; days[1].note = { text: 'โน้ตแชร์', share: true };
  await seed(page, days, [{ type: '9q', date: '2026-12-22', at: '2026-12-22T09:00:00Z', total: 8, level: 'mild', label: 'ระดับน้อย', helpCard: false, severe: false }], { onboarded: true, startDate: '2026-10-25' });
  await page.goto(ORIGIN + '/#/track'); await page.reload(); await page.locator('#pdf').waitFor();
  const save = async (n) => { const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#pdf').click()]); const f = OUT + '/' + n + '.pdf'; await d.saveAs(f); return [d.suggestedFilename(), read(f)]; };
  const mode = async (i, sel) => { await page.locator('#modeSeg button').nth(i).click(); await page.locator(sel).waitFor(); await page.locator('#pdf').waitFor(); await wait(page, 400); };
  await mode(0, '#stDate'); let [n, x] = await save('p-day');
  ok(n === 'MDD-day-2026-12-23.pdf' && ['ติดตามรายวัน', 'เบื่อ ไม่สนใจอยากทำอะไร', 'ยาทดสอบ', '22:30', 'แหล่งที่มา', 'Torous'].every(k => x.includes(k)), 'day PDF: readable Thai text, answers, meds, source');
  ok(!x.includes('โน้ตส่วนตัว') && !x.includes('แก้ไขคำตอบ') && (await page.textContent('#view')).includes('จะไม่อยู่ใน PDF'), 'day PDF: private note and buttons left out, page says so');
  await noOverflow(page, 'track day');
  await page.locator('#stPrev').click(); await wait(page, 500); [n, x] = await save('p-day2'); ok(n.includes('2026-12-22') && x.includes('โน้ตแชร์'), 'day PDF: shared note included');
  await mode(1, 'table.week'); [n, x] = await save('p-week');
  ok(n === 'MDD-week-2026-12-21.pdf' && ['ติดตามรายสัปดาห์', 'คะแนนรายข้อ', 'ระดับน้อย', 'โน้ตแชร์'].every(k => x.includes(k)) && !x.includes('โน้ตส่วนตัว'), 'week PDF');
  await mode(2, '#rangeSeg'); await page.locator('#rangeSeg button[data-v="90"]').click(); await wait(page, 600); [n, x] = await save('p-range');
  ok(n === 'MDD-track-2026-09-25_2026-12-23.pdf' && ['ตารางคะแนนทั้งหมด', '25 ต.ค. 69', '23 ธ.ค. 69', 'กังวล'].every(k => x.includes(k)) && !x.includes('โน้ตส่วนตัว'), 'range PDF: all daily scores as text');
  const want = await page.evaluate(async () => { const o = []; for (const r of await DB.all('daily')) o.push([new Date(r.date + 'T00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => r['d' + k]), r.total].join(' ')); return o; });
  const flat = x.replace(/[ \t]+/g, ' ');
  ok(want.length === 60 && want.every(w => flat.includes(w)) && x.includes('9. คิดทำร้ายตนเอง'), 'range PDF: items 1–9 + total of all 60 days match the data');
  await page.locator('#rangeSeg button[data-v="custom"]').click(); await page.locator('#tGo').waitFor(); await page.locator('#pdf').waitFor(); [n, x] = await save('p-custom');
  ok(!x.includes('ตั้งแต่') && x.includes('10 ธันวาคม 2569'), 'custom range PDF: date form left out');
  await page.goto(ORIGIN + '/#/track'); await mode(0, '#stDate'); await page.fill('#stDate', '2026-10-01'); await wait(page, 500);
  ok(await page.locator('#pdf').count() === 0, 'no record: no PDF button');
  await page.goto(ORIGIN + '/#/doctor'); await page.locator('#pdf').waitFor(); await save('p-doc'); ok(read(OUT + '/p-doc.pdf').trim() === '', 'doctor PDF unchanged (no text layer)');
  ok(errs.length === 0 && external.length === 0, 'no errors / external requests ' + JSON.stringify(errs));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  await flow(browser).catch(e => ok(false, 'crashed: ' + String(e.stack).slice(0, 1500)));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
