// ทดสอบหน้าหลักจอเดียว กระดิ่งแจ้งเตือน กรอกย้อนหลัง ด้วย Playwright (Chromium) — เสิร์ฟไฟล์ผ่าน route interception ไม่ต้องเปิดเซิร์ฟเวอร์
// รัน: node tests/e2e-alerts.js <โฟลเดอร์เก็บภาพ>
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

const SAFE = ':root{--sat:59px!important;--sab:34px!important}'; // จำลอง safe area ของ iPhone 14 Pro Max
const full = { M03: 0, M05: 0, M06: 0, S07: 7, X01: 0, M15: 0, F03: 0, L05: 0 };
const kinds = (page) => page.evaluate(() => [...document.querySelectorAll('.al')].map(e => e.dataset.kind));
const openBell = async (page) => { await page.locator('#bell').click(); await page.locator('.alerts').waitFor(); };
const saved = (page) => page.waitForFunction(() => document.querySelector('#edMsg') && document.querySelector('#edMsg').textContent === 'บันทึกแล้ว', null, { polling: 100 });
const oneScreen = (page) => page.evaluate(() => {
  const t = document.querySelector('.tabbar').getBoundingClientRect().top;
  return document.documentElement.scrollHeight <= innerHeight && document.querySelector('.disclaimer').getBoundingClientRect().bottom <= t;
});

async function backfillFlow(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2026-12-02T09:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  await seed(page, [mkDaily('2026-11-26', 9, { extra: full }), mkDaily('2026-11-27', 9, { extra: full }), mkDaily('2026-11-28', 9, { extra: full }), mkDaily('2026-11-30', 9, { extra: full }), mkDaily('2026-12-01', 9, { extra: full })],
    [{ type: '9q', date: '2026-12-01', at: '2026-12-01T09:00:00Z', total: 3, level: 'none_or_minimal', label: 'x', helpCard: false, severe: false }], { onboarded: true, startDate: '2026-11-26' });
  await page.goto(ORIGIN + '/#/home'); await page.reload(); await wait(page, 500);
  const before = await page.evaluate(() => DB.get('reports', '2026-11'));
  ok(before.daysAnswered === 4, 'backfill: Nov report exists with 4 days');
  ok(await page.textContent('#bellN') === '1', 'bell: count = 1 (one missed day)');
  await openBell(page);
  ok(JSON.stringify(await kinds(page)) === '["missing"]', 'bell: only missed day listed');
  await page.screenshot({ path: OUT + '/a1-bell-missing.png' });
  await page.locator('.al-go').click(); await page.locator('.opt').first().waitFor();
  const q = await page.textContent('#qBody');
  ok(q.includes('กรอกย้อนหลัง · วันที่ 29 พฤศจิกายน 2569') && q.includes('วันที่ 29 พฤศจิกายน 2569 ท่านมีอาการเหล่านี้หรือไม่'), 'backfill: date replaces "วันนี้"');
  ok(!(await page.locator('#bell').isVisible()), 'bell hidden during quiz');
  await answer(page, [1, 1, 1, 1, 1, 1, 1, 1]);
  await page.locator('.opt[data-v="2"]').click(); await wait(page, 400);
  ok(await page.locator('.sheet a[href="tel:1323"]').count() === 1, 'backfill: item 9 > 1 still shows help card');
  await page.locator('.sheet [data-v="go"]').click(); await page.locator('#exNext').waitFor();
  const ex = (await page.locator('.ex-q').allTextContents()).join('|');
  ok(!ex.includes('วันนี้') && ex.includes('วันที่ 29 พฤศจิกายน 2569 มีอาการกังวล'), 'backfill: extra items use the date');
  await page.locator('#exNext').click(); await page.locator('#nSave').click(); await page.waitForURL('**/#/result'); await page.locator('#resCluster').waitFor();
  ok((await page.textContent('#view')).includes('29 พฤศจิกายน 2569 (กรอกย้อนหลัง)'), 'backfill: result labelled');
  const r = await page.evaluate(() => DB.get('daily', '2026-11-29'));
  ok(r && r.total === 10 && r.backfill === true && r.answeredOn === '2026-12-02', 'backfill: saved to the chosen day with flag');
  ok((await page.evaluate(() => DB.get('reports', '2026-11'))).daysAnswered === 5, 'backfill: closed month report rebuilt');
  ok((await page.evaluate(() => DB.get('daily', '2026-12-01'))).total === 9, 'backfill: yesterday untouched');
  await page.goto(ORIGIN + '/#/doctor'); await page.locator('.grp').first().waitFor();
  ok((await page.textContent('#view')).includes('* รายวันกรอกย้อนหลัง'), 'doctor report marks back-filled day');
  await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 300);
  await page.locator('a[href="#/quiz/daily"]').click(); await page.locator('.qtext').waitFor();
  ok((await page.textContent('#qBody')).includes('วันนี้ ท่านมีอาการเหล่านี้หรือไม่'), 'normal daily says "วันนี้"');
  for (const d of ['2026-11-20', '2026-12-03', 'bad']) { await page.goto(ORIGIN + '/#/quiz/daily/' + d); await page.waitForURL('**/#/home', { timeout: 5000 }).catch(() => {}); ok(page.url().endsWith('#/home'), 'backfill refused for ' + d); }
  ok(errs.length === 0, 'backfill: no console errors ' + JSON.stringify(errs));
  await ctx.close();
}

async function eightQ(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2026-12-23T09:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  await seed(page, [mkDaily('2026-12-23', 9, { extra: full })], [], { onboarded: true, startDate: '2026-12-23' });
  await page.goto(ORIGIN + '/#/quiz/8q'); await page.locator('#homeCluster').waitFor();
  ok(page.url().endsWith('#/home'), '8Q refused when nothing pending');
  await page.goto(ORIGIN + '/#/quiz/9q'); await page.locator('.opt').first().waitFor();
  await answer(page, [3, 3, 2, 0, 0, 0, 0, 0, 0]); await page.waitForURL('**/#/quiz/8q'); await page.locator('.qtext').waitFor();
  await answer(page, ['no']);
  await page.goto(ORIGIN + '/#/home'); await page.reload(); await page.locator('#bellN:not([hidden])').waitFor();
  await openBell(page);
  ok(JSON.stringify(await kinds(page)) === '["8q"]', 'bell: pending 8Q after leaving midway');
  ok(await page.locator('.al-off').count() === 0, 'bell: 8Q alert cannot be dismissed');
  await page.locator('.al-go').click(); await page.locator('.qtext').waitFor();
  ok((await page.textContent('.qcount')).includes('ข้อ 1 /'), '8Q restarts at item 1');
  while (await page.locator('.opt').count() && !page.url().endsWith('#/result')) await answer(page, ['no']).catch(() => {});
  await page.waitForURL('**/#/result');
  const as = await page.evaluate(() => DB.all('assessments'));
  ok(as.length === 2 && as[1].type === '8q' && as[1].linkedTo === as[0].id, '8Q linked to its 9Q');
  await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 300);
  ok(await page.locator('#bellN').isHidden(), 'bell: empty after 8Q done');
  await openBell(page);
  ok((await page.textContent('.alerts')).includes('ไม่มีเรื่องที่ต้องแจ้งเตือน'), 'bell: empty state');
  ok(errs.length === 0, '8Q: no console errors ' + JSON.stringify(errs));
  await ctx.close();
}

// ความละเอียดเท่า iPhone (3x): canvas ของเยลลี่ทุกตัวต้องเป็นสี่เหลี่ยมจัตุรัส ไม่ถูกตัดครึ่ง
async function retina(browser) {
  const { ctx, page } = await newApp(browser, { time: '2026-12-23T09:00:00', dpr: 3 });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  await seed(page, [], [], { onboarded: true, startDate: '2026-12-22' });
  for (const [h, sel] of [['home', '#homeCluster .j-canvas'], ['track', '.title-jelly .j-canvas'], ['quiz/daily', '#quizRoot .j-canvas']]) {
    await page.goto(ORIGIN + '/#/' + h); await page.locator(sel).first().waitFor({ state: 'attached' }); await wait(page, 1200);
    const c = await page.evaluate(() => [...document.querySelectorAll('.j-canvas')].map(x => x.width + 'x' + x.height));
    ok(c.length > 0 && c.every(x => x.split('x')[0] === x.split('x')[1]), '3x screen: jelly canvases square on ' + h + ' ' + [...new Set(c)]);
  }
  await ctx.close();
}

// ยาแบบช่วง เช้า/ก่อนนอน: ตั้งค่า → ติ๊กแยกช่วง → ทุกหน้าที่แสดงยา; ยาเดิมที่เป็นนาฬิกาไม่ถูกเดาช่วง
async function meds(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2027-01-02T09:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  const old = (taken) => [{ id: 'x', name: 'ยาเดิม', mg: 10, count: 1, time: '08:00', taken }];
  await seed(page, [mkDaily('2026-12-20', 9, { extra: full, meds: old(true) }), mkDaily('2026-12-30', 9, { extra: full, meds: [{ id: 'n', name: 'ยา ก', mg: 20, count: 1, slot: 'am', taken: true }, { id: 'n', name: 'ยา ก', mg: 20, count: 2, slot: 'bed', taken: false }] })],
    [], { onboarded: true, startDate: '2026-12-01', meds: [{ id: 'x', name: 'ยาเดิม', mg: 10, count: 1, time: '08:00' }], visits: ['2026-12-01', '2026-12-25'] });
  await page.goto(ORIGIN + '/#/settings'); await page.reload(); await page.locator('[data-slot]').waitFor();
  ok((await page.textContent('#medList')).includes('10 mg × 1 เม็ด · 08:00 น.'), 'meds: old clock time still shown');
  ok(await page.locator('#medSec input[type="time"]').count() === 0, 'meds: no clock input');
  const over = await page.evaluate(() => { const c = document.querySelector('#medSec').getBoundingClientRect(); return [...document.querySelectorAll('#medSec input')].every(i => i.getBoundingClientRect().right <= c.right - 10); });
  ok(over, 'meds: inputs stay inside the card');
  await page.fill('#mName', 'ยา ก'); await page.fill('#mMg', '20'); await page.locator('#mAdd').click();
  ok((await page.textContent('.sheet')).includes('อย่างน้อย 1 ช่วง'), 'meds: needs at least one slot');
  await page.locator('.sheet [data-v="ok"]').click(); await page.fill('#mAm', '1'); await page.fill('#mBed', '2');
  await page.screenshot({ path: OUT + '/m1-settings.png' });
  await page.locator('#mAdd').click(); await page.waitForFunction(() => document.querySelector('#medList').textContent.includes('2 เม็ด · ก่อนนอน'));
  await page.locator('[data-slot]').click();
  ok(await page.inputValue('#mName') === 'ยาเดิม' && await page.inputValue('#mAm') === '' && await page.inputValue('#mBed') === '', 'meds: old med → user picks slot, nothing guessed');
  await page.fill('#mBed', '1'); await page.locator('#mAdd').click(); await page.waitForFunction(() => !document.querySelector('[data-slot]'));
  const cfg = await page.evaluate(() => DB.getMeta('meds'));
  ok(cfg.length === 2 && cfg[0].id === 'x' && cfg[0].doses.bed === 1 && !cfg[0].time && cfg[1].doses.am === 1 && cfg[1].doses.bed === 2, 'meds: old med updated in place ' + JSON.stringify(cfg));
  await page.goto(ORIGIN + '/#/quiz/daily'); await page.locator('.opt').first().waitFor();
  await answer(page, [1, 1, 1, 1, 1, 1, 1, 1, 1]); await page.locator('#exNext').click(); await page.locator('#medSave').waitFor();
  ok(await page.locator('.med-card').count() === 2 && await page.locator('.med-row').count() === 3, 'meds: morning + bedtime cards, 3 doses');
  const am = page.locator('.med-card').nth(0), bed = page.locator('.med-card').nth(1), row = (n) => bed.locator('.med-row').nth(n);
  await am.locator('.med-all[data-t="1"]').click();
  ok(await page.locator('#medSave').isEnabled() && await bed.locator('.med-later').count() === 1, 'meds: tonight\'s bedtime doses may be left blank');
  await bed.locator('.med-all[data-t="1"]').click(); await bed.locator('.med-all[data-t="1"]').click();
  ok(await bed.locator('[aria-pressed="true"]').count() === 0, 'meds: tap again clears bedtime ticks');
  await bed.locator('.med-all[data-t="1"]').click(); await bed.locator('.med-at input').fill('22:30');
  ok((await bed.locator('.med-st').allTextContents()).join() === 'กินแล้ว 22:30 น.,กินแล้ว 22:30 น.', 'meds: one tick + one time fills every bedtime med');
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: OUT + '/m2-tick.png', fullPage: true });
  await row(1).locator('summary').click(); await row(1).locator('.med-at1 input').fill('23:00');
  ok(await bed.locator('.med-mix').isVisible() && await bed.locator('.med-at input').evaluate(e => e.blur() || true), 'meds: different time for one med is flagged');
  await row(1).locator('[data-t="0"]').click();
  ok((await bed.locator('.med-st').allTextContents()).join() === 'กินแล้ว 22:30 น.,ไม่ได้กิน' && await am.locator('.med-all[data-t="1"]').getAttribute('aria-pressed') === 'true', 'meds: one med can differ, slots independent');
  await row(1).locator('[data-k="count"]').fill('1'); await row(1).locator('[data-k="count"]').dispatchEvent('change');
  ok((await row(1).locator('.med-amt').textContent()).includes('× 1 เม็ด'), 'meds: edit one med for that day');
  await noOverflow(page, 'med step');
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: OUT + '/m2-tick.png' });
  await page.locator('#medSave').click(); await page.locator('#nSave').click(); await page.waitForURL('**/#/result'); await page.locator('#resCluster').waitFor();
  const r = await page.evaluate(() => DB.get('daily', '2027-01-02'));
  ok(JSON.stringify(r.meds.map(m => [m.name, m.slot, m.count, m.taken])) === '[["ยาเดิม","bed",1,true],["ยา ก","am",1,true],["ยา ก","bed",1,false]]', 'meds: saved per slot ' + JSON.stringify(r.meds));
  ok((await page.textContent('#view')).includes('20 mg × 1 เม็ด · เช้า'), 'meds: result page shows slot');
  const has = async (h, sel, list, name) => { await page.goto(ORIGIN + '/#/' + h); await page.locator(sel).first().waitFor(); await wait(page, 500); const x = await page.textContent('#view'); ok(list.every(k => x.includes(k)) && !x.includes('undefined'), 'meds shown: ' + name); };
  await has('track', '#modeSeg', ['เช้า', 'ก่อนนอน', '08:00 น.'], 'track range');
  await has('monthly/2026-12', '.grp', ['× 1 เม็ด · เช้า', '× 2 เม็ด · ก่อนนอน', '08:00 น.'], 'monthly');
  await has('doctor', '.grp', ['× 1 เม็ด · เช้า', '× 2 เม็ด · ก่อนนอน', '08:00 น.'], 'doctor');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#pdf').click()]);
  fs.copyFileSync(await dl.path(), OUT + '/m3.pdf'); ok(fs.statSync(OUT + '/m3.pdf').size > 50000, 'meds: PDF created');
  await has('doctor/compare', '#vAdd', ['× 1 เม็ด · เช้า', '× 2 เม็ด · ก่อนนอน', '08:00 น.'], 'compare rounds');
  ok(errs.length === 0, 'meds: no console errors ' + JSON.stringify(errs));
  await ctx.close();
}

// ถามถึงวันนี้ / เรื่องนอนถามเมื่อคืน / วันใหม่เริ่มตี 4 / ยาก่อนนอนเว้นไว้แล้วกลับมาติ๊กจากกระดิ่ง / วันที่ต้องตอบ 9Q เมื่อยังไม่เคยทำ
async function todayFlow(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2026-12-24T01:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  await seed(page, [], [], { onboarded: true, startDate: '2026-12-23', meds: [{ id: 'n', name: 'ยา ก', mg: 20, doses: { am: 1, bed: 1 } }] });
  await page.goto(ORIGIN + '/#/home'); await page.reload(); await page.addStyleTag({ content: SAFE }); await page.locator('#homeCluster').waitFor(); await wait(page, 400);
  const mint = () => page.textContent('.tint-mint');
  ok((await mint()).includes('ถามถึงวันนี้ (23 ธันวาคม 2569)') && (await mint()).includes('ก่อนตี 4'), 'today: 01:00 on 24 Dec counts as 23 Dec, explained');
  ok((await page.textContent('.tint-lav')).includes('วันที่ต้องตอบ วันนี้ 23 ธันวาคม 2569'), '9Q never done: due date shown');
  ok(await oneScreen(page), 'home fits one screen with 9Q date + 04:00 note');
  ok(await page.textContent('#bellN') === '1', 'today not counted as forgotten');
  await page.screenshot({ path: OUT + '/t0-home-night.png' });
  await page.clock.setFixedTime(new Date('2026-12-24T04:00:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelector('.tint-mint').textContent.includes('24 ธันวาคม 2569'), null, { timeout: 4000, polling: 100 }).catch(() => {});
  ok((await mint()).includes('24 ธันวาคม 2569') && !(await mint()).includes('ก่อนตี 4'), 'today: 04:00 → new day, home redrawn on return');
  await page.clock.setFixedTime(new Date('2026-12-23T20:00:00')); await page.reload(); await page.addStyleTag({ content: SAFE }); await page.locator('#homeCluster').waitFor(); await wait(page, 500);
  await page.screenshot({ path: OUT + '/t1-home.png' });
  await page.locator('a[href="#/quiz/daily"]').click(); await page.locator('.opt').first().waitFor();
  ok((await page.textContent('#qBody')).includes('วันนี้ ท่านมีอาการเหล่านี้หรือไม่') && (await page.locator('.opt small').count()) === 5, 'item 1: today + examples');
  await answer(page, [1, 1]);
  const q3 = await page.textContent('#qBody');
  ok(q3.includes('หลับยากหรือหลับๆตื่นๆหรือหลับมากไป') && q3.includes('เมื่อคืน (คืนวันที่ 22 ธ.ค. 69 ถึงเช้าวันที่ 23 ธ.ค. 69) ท่านมีอาการเหล่านี้หรือไม่') && !q3.includes('วันนี้ ท่าน'), 'item 3: last night with dates ');
  ok((await page.locator('.opt').allTextContents()).join('|') === '1ไม่มีเลย|2เป็นช่วงสั้นๆ|3เป็นบางช่วงของคืน|4เป็นหลายช่วงของคืน|5เป็นเกือบทั้งวัน', 'item 3: night labels, no examples');
  await page.screenshot({ path: OUT + '/t2-item3.png' });
  await answer(page, [3]);
  ok((await page.textContent('#qBody')).includes('วันนี้ ท่านมีอาการเหล่านี้หรือไม่') && (await page.locator('.opt small').count()) === 5, 'item 4: back to today');
  await page.clock.setFixedTime(new Date('2026-12-24T04:05:00')); // ตอบคร่อมตี 4 → ยังเป็นของวันที่เริ่มตอบ
  await answer(page, [1, 1, 1, 1, 1, 1]); await page.locator('#exNext').waitFor();
  ok((await page.locator('.ex-card[data-id="S07"]').textContent()).includes('เมื่อคืน (คืนวันที่ 22'), 'sleep hours: last night');
  await page.locator('#exNext').click(); await page.locator('#medSave').waitFor();
  ok(await page.locator('#medSave').isDisabled(), 'meds: morning dose still required');
  const t0 = page.locator('.med-card').nth(0), at0 = t0.locator('.med-at input');
  ok(!(await at0.isVisible()), 'med time: hidden until ticked "กินแล้ว"');
  await t0.locator('.med-all[data-t="1"]').click();
  ok(await t0.locator('.med-last').count() === 0, 'med time: no reuse button without an earlier time');
  ok(await at0.isVisible() && await at0.inputValue() === '' && await page.locator('#medSave').isEnabled(), 'med time: empty and optional');
  await at0.fill('08:15'); await t0.locator('.med-all[data-t="0"]').click(); ok(!(await at0.isVisible()), 'med time: hidden when not taken');
  await t0.locator('.med-all[data-t="1"]').click(); await at0.fill('08:15'); await noOverflow(page, 'med step (bedtime later)');
  await page.screenshot({ path: OUT + '/t3-meds.png' });
  await page.locator('#medSave').click(); await page.locator('#nSave').click(); await page.waitForURL('**/#/result', { timeout: 8000 }); await page.locator('#resCluster').waitFor();
  ok((await page.textContent('#view')).includes('ยังไม่ได้ติ๊ก'), 'result: bedtime dose pending');
  const r = await page.evaluate(() => DB.get('daily', '2026-12-23'));
  ok(r && r.total === 11 && !r.backfill && JSON.stringify(r.meds.map(m => m.taken)) === '[true,null]', 'saved to the day the quiz started ' + JSON.stringify(r && r.meds));
  ok(r.meds[0].at === '08:15' && !('at' in r.meds[1]) && (await page.textContent('#view')).includes('กินแล้ว 08:15 น.'), 'med time: saved and shown on result');
  await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 400); await openBell(page);
  ok(JSON.stringify(await kinds(page)) === '["9q","bed","part"]', 'bell: bedtime dose reminder ' + JSON.stringify(await kinds(page)));
  await page.screenshot({ path: OUT + '/t4-bell.png' });
  await page.locator('[data-kind="bed"] .al-go').click(); await page.locator('#medSave').waitFor();
  ok(await page.locator('#medSave').isDisabled() && await page.locator('.med-later').count() === 0, 'past day: bedtime dose must be ticked');
  ok(await page.locator('#gt0').inputValue() === '08:15', 'med time: pre-filled when reopened');
  await page.locator('.med-card').nth(1).locator('.med-all[data-t="1"]').click(); await page.locator('#gt1').fill('00:30'); await page.locator('#medSave').click(); await saved(page);
  const r2 = await page.evaluate(() => DB.get('daily', '2026-12-23'));
  ok(r2.total === 11 && !r2.backfill && JSON.stringify(r2.meds.map(m => m.taken)) === '[true,true]' && r2.meds.map(m => m.at).join() === '08:15,00:30', 'bell → tick + time saved, other answers kept');
  await page.evaluate(async () => {
    const r = await DB.get('daily', '2026-12-23');
    for (let i = 1; i <= 70; i++) { const c = JSON.parse(JSON.stringify(r)); c.date = Core.addDays(r.date, -i); await DB.put('daily', c); }
    await DB.setMeta('startDate', '2026-10-15');
  });
  await page.goto(ORIGIN + '/#/doctor'); await page.reload(); await page.locator('.grp').first().waitFor();
  await page.fill('#dFrom', '2026-10-15'); await page.locator('#dGo').click(); await wait(page, 600);
  const dt = await page.textContent('#dOut');
  ok(dt.includes('เวลากินยา (ต่อ)') && dt.includes('ยา ก 20 mg · ก่อนนอน 00:30 น.') && dt.includes('ก่อนตี 4 นับเป็นของวันก่อนหน้า') && !dt.includes('undefined'), 'med time: table in doctor report');
  await noOverflow(page, 'doctor with med times');
  await page.locator('h3:has-text("เวลากินยา")').first().scrollIntoViewIfNeeded(); await page.screenshot({ path: OUT + '/t5-times.png' });
  const [tp] = await Promise.all([page.waitForEvent('download'), page.locator('#pdf').click()]); await tp.saveAs(OUT + '/t5.pdf');
  await page.goto(ORIGIN + '/#/monthly/2026-11'); await page.locator('.grp').first().waitFor();
  ok((await page.textContent('#view')).includes('ยา ก 20 mg · เช้า 08:15 น.'), 'med time: table in monthly report');
  ok(errs.length === 0, 'today flow: no console errors ' + JSON.stringify(errs));
  await ctx.close();
}

async function others(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2026-12-23T09:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  const rows = []; for (let i = 0; i < 40; i++) rows.push(mkDaily(new Date(Date.UTC(2026, 11, 23 - i)).toISOString().slice(0, 10), 9, { extra: full }));
  rows[1].extra = { S07: 7 }; rows[20].total = 15;
  await seed(page, rows, [{ type: '9q', date: '2026-12-01', at: '2026-12-01T09:00:00Z', total: 20, level: 'severe', label: 'มีอาการของโรคซึมเศร้าระดับรุนแรง', helpCard: false, severe: true },
    { type: '8q', date: '2026-12-01', at: '2026-12-01T09:10:00Z', total: 18, level: 'severe', label: 'แนวโน้มที่จะฆ่าตัวตายระดับรุนแรง', helpCard: true, severe: true }], { onboarded: true, startDate: '2026-11-01', visits: ['2026-12-24'] });
  await page.addStyleTag({ content: SAFE });
  await page.evaluate(() => { location.hash = '#/home'; return __mdd.render(); }); await wait(page, 500);
  ok(await oneScreen(page), 'home fits one screen (430x932 + safe area): 9Q due + long labels');
  ok(await page.locator('#homeCluster .jelly').count() === 8, 'home: 8 jellies on card edges');
  const hit = await page.evaluate(() => { const bad = []; document.querySelectorAll('.home h2, .home .muted, .home .btn').forEach(e => { const g = document.createRange(); g.selectNodeContents(e); [...g.getClientRects()].forEach(a => document.querySelectorAll('.perch i').forEach(p => { const b = p.getBoundingClientRect(); if (a.left < b.right - 8 && a.right > b.left + 8 && a.top < b.bottom - 14 && a.bottom > b.top + 14) bad.push(e.textContent); })); }); return bad; });
  ok(hit.length === 0, 'home: jellies do not cover text ' + JSON.stringify(hit));
  await page.screenshot({ path: OUT + '/a2-home.png' });
  await openBell(page);
  ok(JSON.stringify(await kinds(page)) === '["wrong","9q","part","visit","backup"]', 'bell: wrong, 9q, part, visit, backup ' + JSON.stringify(await kinds(page)));
  await noOverflow(page, 'alerts sheet');
  await page.locator('[data-kind="visit"] .al-off').click();
  await page.waitForFunction(() => document.querySelector('.al') && !document.querySelector('[data-kind="visit"]'), null, { timeout: 5000 }).catch(() => {});
  ok(JSON.stringify(await kinds(page)) === '["wrong","9q","part","backup"]', 'bell: dismiss removes only that alert');
  await page.locator('[data-kind="part"] .al-go').click(); await page.locator('#exNext').waitFor();
  ok((await page.textContent('#qBody')).includes('22 ธันวาคม 2569') && await page.locator('.ex-card input').first().inputValue() === '7', 'part: jumps to extra step with saved answers');
  await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 300);
  await openBell(page); await page.locator('[data-kind="wrong"] .al-go').click(); await page.locator('.ed-row').first().waitFor();
  await page.locator('.ed-row').first().click(); await page.locator('.opt').first().waitFor();
  ok((await page.textContent('#qBody')).includes('แก้ไขข้อมูล · วันที่ 3 ธันวาคม 2569'), 'wrong: older day opens for fixing');
  await page.locator('.opt[data-v="1"]').first().click(); await saved(page);
  const fx = await page.evaluate(() => DB.get('daily', '2026-12-03'));
  ok(fx.total === 9 && !fx.backfill, 'wrong: fixed, not labelled as back-filled');
  await page.goto(ORIGIN + '/#/settings'); await page.locator('#bk').waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#bk').click()]);
  ok(JSON.parse(fs.readFileSync(await dl.path())).meta.some(m => m.key === 'lastBackup' && m.value === '2026-12-23'), 'backup date recorded');
  await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 300); await openBell(page);
  ok(JSON.stringify(await kinds(page)) === '["9q","part"]', 'bell: fixed/backed-up alerts gone');
  ok(errs.length === 0, 'others: no console errors ' + JSON.stringify(errs));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const run = (f) => f(browser).catch(e => ok(false, f.name + ' crashed: ' + String(e).slice(0, 1500)));
  await Promise.all([run(backfillFlow), run(eightQ), run(others), run(retina), run(meds), run(todayFlow)]);
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
