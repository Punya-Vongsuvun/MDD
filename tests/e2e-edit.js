// ทดสอบการแก้ไขคำตอบรายข้อ และบันทึกยาแบบรวมช่วง ด้วย Playwright (Chromium) — เสิร์ฟไฟล์ผ่าน route interception ไม่ต้องเปิดเซิร์ฟเวอร์
// รัน: node tests/e2e-edit.js <โฟลเดอร์เก็บภาพ>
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


const saved = (page) => page.waitForFunction(() => document.querySelector('#edMsg') && document.querySelector('#edMsg').textContent === 'บันทึกแล้ว', null, { polling: 100 });
const day = (page, k) => page.evaluate((k) => DB.get('daily', k), k);
const MEDS = ['ก', 'ข', 'ค'].map((n, i) => ({ id: 'm' + i, name: 'ยา ' + n, mg: 5, doses: { bed: 1 } }));
const rec = (at) => MEDS.map(m => ({ id: m.id, name: m.name, mg: 5, count: 1, slot: 'bed', taken: true, at }));

async function flow(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2026-12-23T22:40:00', dpr: 2 });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  await seed(page, [mkDaily('2026-12-22', 12, { meds: rec('22:30'), backfill: true }), mkDaily('2026-12-23', 15), mkDaily('2026-11-30', 10)], [], { onboarded: true, startDate: '2026-11-30', meds: MEDS });
  await page.goto(ORIGIN + '/#/home'); await page.reload(); await page.locator('#homeCluster').waitFor(); await wait(page, 300);
  await page.locator('a[href="#/quiz/daily"]').click(); await page.locator('.ed-row').first().waitFor();
  await noOverflow(page, 'edit list');
  // แก้ข้อเดียว: ข้ออื่นไม่เปลี่ยน คะแนนรวมใหม่
  const before = await day(page, '2026-12-23');
  await page.locator('.ed-row').nth(6).click(); await page.locator('.opt[data-v="4"]').click(); await page.locator('.ed-row').first().waitFor(); await saved(page);
  let r = await day(page, '2026-12-23');
  ok(r.d7 === 4 && r.total === before.total - before.d7 + 4 && [1, 2, 3, 4, 5, 6, 8, 9].every(k => r['d' + k] === before['d' + k]) && !r.meds, 'edit one item: only it changes, total recomputed, meds untouched');
  ok((await page.textContent('.big-num')).startsWith(String(r.total)), 'edit list shows the new total');
  // เปิดหน้ายาแล้วกลับโดยไม่แตะ = ไม่บันทึกยา
  await page.locator('.ed-row').nth(10).click(); await page.locator('#medSave').waitFor(); await page.locator('#qBack').click(); await page.locator('.ed-row').first().waitFor();
  ok(!(await day(page, '2026-12-23')).meds, 'open meds and go back: nothing written');
  // ยาก่อนนอน 3 ตัว: ติ๊กครั้งเดียว + ใช้เวลาครั้งก่อน
  await page.locator('.ed-row').nth(10).click(); await page.locator('.med-all[data-t="1"]').click();
  ok(await page.inputValue('#gt0') === '' && (await page.textContent('.med-last')) === 'ใช้ 22:30 น. เหมือนครั้งก่อน', 'time empty, reuse button offers last time');
  await page.screenshot({ path: OUT + '/e1-meds.png', fullPage: true });
  await page.locator('.med-last').click(); ok(!(await page.locator('.med-last').isVisible()), 'reuse button hides once used');
  await page.locator('#medSave').click(); await saved(page);
  r = await day(page, '2026-12-23');
  ok(r.meds.length === 3 && r.meds.every(m => m.taken === true && m.at === '22:30'), 'bedtime meds: 3 taps save 3 meds with the time');
  await page.screenshot({ path: OUT + '/e2-list.png', fullPage: true });
  // กดย้อนกลับ / ออกจากหน้า = เก็บที่แก้; บันทึกหลายรอบไม่เกิดคำถามซ้ำ
  await page.locator('.ed-row').nth(11).click(); await page.fill('#nText', 'โน้ต'); await page.locator('#nAsks textarea').fill('ถาม 1'); await page.locator('#qBack').click(); await saved(page);
  await page.locator('.ed-row').nth(11).click(); await page.locator('#nAsks textarea').fill('ถาม 1 แก้'); await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor();
  let qs = await page.evaluate(() => DB.getMeta('questions'));
  ok((await day(page, '2026-12-23')).note.text === 'โน้ต' && qs.length === 1 && qs[0].text === 'ถาม 1 แก้', 'back / leaving the page keeps edits, no duplicate question ' + JSON.stringify(qs));
  // ลบแล้วพิมพ์ใหม่ในรอบเดียวกัน
  await page.goto(ORIGIN + '/#/quiz/daily/2026-12-23/note'); await page.locator('#nText').waitFor(); await page.locator('#nAsks textarea').fill(''); await page.locator('#nSave').click(); await saved(page);
  await page.locator('.ed-row').nth(11).click(); await page.locator('#nAsks textarea').first().fill('ถามใหม่'); await page.locator('#nSave').click(); await saved(page);
  qs = await page.evaluate(() => DB.getMeta('questions')); ok(qs.length === 1 && qs[0].text === 'ถามใหม่', 'cleared then retyped question is saved');
  await page.locator('#edDone').click(); await page.locator('#homeCluster').waitFor();
  // วันย้อนหลังจากหน้าติดตาม
  await page.goto(ORIGIN + '/#/track'); await page.locator('#modeSeg button').first().click(); await page.locator('#dayEdit').waitFor();
  await page.locator('#stPrev').click(); await page.locator('#dayEdit[href$="2026-12-22"]').click(); await page.locator('.ed-row').first().waitFor();
  await page.locator('.ed-row').nth(0).click(); await page.locator('.opt[data-v="2"]').click(); await page.locator('.ed-row').first().waitFor(); await saved(page);
  r = await day(page, '2026-12-22'); ok(r.d1 === 2 && r.backfill === true && r.meds[0].at === '22:30', 'past day: edited from Track, back-fill label and meds kept');
  await page.goto(ORIGIN + '/#/track'); await page.locator('#stDate').fill('2026-11-30'); await wait(page, 500);
  ok(await page.locator('#dayEdit').count() === 0, 'older than 7 days: no edit button');
  // คะแนนรวมผิดอย่างเดียว / คะแนนนอกช่วง
  await page.evaluate(async () => { const a = await DB.get('daily', '2026-12-21') || await DB.get('daily', '2026-12-22'); const b = Object.assign({}, a, { date: '2026-12-20', total: 40 }), c = Object.assign({}, a, { date: '2026-12-19', d2: 9 }); await DB.put('daily', b); await DB.put('daily', c); });
  await page.goto(ORIGIN + '/#/quiz/daily/2026-12-20'); await page.locator('#edSum').click(); await saved(page);
  r = await day(page, '2026-12-20'); ok(r.total === [1, 2, 3, 4, 5, 6, 7, 8, 9].reduce((n, k) => n + r['d' + k], 0) && !(await page.locator('.notice:has-text("คะแนนรวมไม่ตรง")').count()), 'wrong total can be recomputed');
  await page.goto(ORIGIN + '/#/quiz/daily/2026-12-19'); await page.locator('.ed-row:has-text("ต้องแก้")').waitFor();
  await page.locator('.ed-row').nth(0).click(); await page.locator('.opt[data-v="1"]').click(); await page.locator('.ed-row').first().waitFor();
  ok((await page.textContent('#edMsg')).includes('ยังไม่ได้บันทึก'), 'bad score left: told it is not saved yet');
  await page.locator('.ed-row').nth(1).click(); await page.locator('.opt[data-v="1"]').click(); await page.locator('.ed-row').first().waitFor(); await saved(page);
  r = await day(page, '2026-12-19'); ok(r.d1 === 1 && r.d2 === 1, 'bad score fixed: both edits saved');
  ok(errs.length === 0, 'no console errors ' + JSON.stringify(errs));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  await flow(browser).catch(e => ok(false, 'crashed: ' + String(e.stack).slice(0, 1500)));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
