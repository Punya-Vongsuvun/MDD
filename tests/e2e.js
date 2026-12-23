// ทดสอบทั้งแอปด้วย Playwright (Chromium) — เสิร์ฟไฟล์ผ่าน route interception ไม่ต้องเปิดเซิร์ฟเวอร์
// รัน: node tests/e2e.js <โฟลเดอร์เก็บภาพ> [ส่วนที่ 1,2,3,3.1,4]
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'https://mdd.test';
const OUT = process.argv[2] || '/tmp';
const want = (id) => !process.argv[3] || process.argv[3].split(',').includes(id); // เลือกเฉพาะบางส่วนเพื่อรันพร้อมกัน เช่น 1 หรือ 2,3
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };

async function newApp(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true, acceptDownloads: true });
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

(async () => {
  const browser = await chromium.launch();

  // ===== 1) Onboarding → หน้าหลัก → รายวัน → 9Q → 8Q =====
  if (want('1')) {
    const { ctx, page, errs, external } = await newApp(browser, { time: '2026-12-07T09:00:00' });
    await page.goto(ORIGIN + '/');
    await wait(page, 600);
    ok(page.url().endsWith('#/onboarding'), 'first open → onboarding');
    ok(await page.locator('.ob-page').count() === 3, 'onboarding has 3 pages');
    ok(await page.locator('#obDots span').count() === 3, 'onboarding has 3 dots');
    ok(await page.locator('#obStage .jelly--drop').count() === 1, 'page 1 featured jelly = drop');
    await page.screenshot({ path: OUT + '/01-onboarding.png' });
    await noOverflow(page, 'onboarding');
    await page.locator('#obNext').click(); await wait(page, 700);
    ok(await page.locator('#obStage .jelly--mochi').count() === 1, 'page 2 featured jelly = mochi');
    // ปัดด้วยการเลื่อน track
    await page.evaluate(() => { const t = document.getElementById('obTrack'); t.scrollTo({ left: t.clientWidth * 2 }); });
    await wait(page, 700);
    ok(await page.locator('#obStage .jelly--yolk').count() === 1, 'swipe to page 3 → featured jelly = yolk');
    ok((await page.locator('#obNext').textContent()) === 'เริ่มใช้งาน', 'last page button = เริ่มใช้งาน');
    ok((await page.locator('.ob-page').nth(2).textContent()).includes('แอปนี้ใช้ติดตามอาการ ไม่ใช่การวินิจฉัย และไม่ใช้แทนการพบแพทย์'), 'onboarding page 3 shows disclaimer');
    await page.locator('#obNext').click(); await wait(page, 600);
    ok(page.url().endsWith('#/home'), 'finish onboarding → home');
    ok(await page.locator('#homeCluster .jelly').count() === 8, 'home shows all 8 jellies');
    ok(await page.locator('#helpFab').isVisible(), 'help button visible on home');
    await page.screenshot({ path: OUT + '/02-home-empty.png', fullPage: true });
    await noOverflow(page, 'home');

    // รายวัน
    await page.locator('a[href="#/quiz/daily"]').click(); await wait(page, 400);
    ok(await page.locator('.opt').count() === 5, 'daily: 5 options (1–5)');
    ok((await page.locator('.opt').allTextContents()).join('|') === '1ไม่มีเลยเช่น ทั้งวันไม่มีอาการนี้|2เป็นช่วงสั้นๆเช่น เป็นแวบเดียวแล้วหาย|3เป็นบางช่วงของวันเช่น เป็นช่วงเช้า พอบ่ายก็ดีขึ้น|4เป็นหลายช่วงของวันเช่น เป็นทั้งช่วงเช้าและช่วงเย็น|5เป็นเกือบทั้งวันเช่น เป็นตั้งแต่ตื่นจนเข้านอน', 'daily: every score has label + example');
    ok((await page.textContent('#view')).includes('ไม่ได้มาจากงานวิจัยต้นฉบับ'), 'daily: notice that helper text is not from the source');
    ok((await page.locator('.opt').first().textContent()).includes('ไม่มีเลย') && (await page.locator('.opt').last().textContent()).includes('เป็นเกือบทั้งวัน'), 'daily: anchor labels on 1 and 5');
    ok((await page.locator('.qtext').textContent()) === 'เบื่อ ไม่สนใจอยากทำอะไร', 'daily item 1 text verbatim (9Q ข้อ 1)');
    ok((await page.textContent('.qcount')).includes('ข้อ 1 / 11'), 'daily: 9 items + extra + note step');
    ok((await page.textContent('#view')).includes('Torous J et al.'), 'daily: source shows Torous 2015');
    ok((await page.textContent('#view')).includes('ตามที่ผู้ใช้กำหนด ไม่ใช่ฉบับทางการของกรมสุขภาพจิต'), 'daily: official-status notice shown');
    ok(await page.locator('#qWalker .jelly').count() === 1 && await page.locator('#qPeek .jelly').count() === 1 && await page.locator('.quiz-deco').count() === 2, 'quiz (daily): 4 jellies — progress walker, peek, 2 corners');
    const w0 = await page.evaluate(() => document.getElementById('qWalker').style.left);
    ok(await page.locator('#helpFab').isVisible(), 'help button visible on quiz');
    await page.screenshot({ path: OUT + '/03-quiz-daily.png', fullPage: true });
    await noOverflow(page, 'quiz');
    await page.locator('.opt[data-v="3"]').click(); await wait(page, 60);
    const nudged = await page.evaluate(() => [...document.querySelectorAll('#quizRoot .jelly, .quiz-deco')].filter(j => { const d = Jelly.debug(j); return d && (Math.abs(d.s) > 0.001 || Math.abs(d.vs) > 0.01); }).length);
    ok(nudged === 4, 'choosing an answer → all 4 quiz jellies bounce gently (' + nudged + ')');
    await wait(page, 400);
    const w1 = await page.evaluate(() => document.getElementById('qWalker').style.left);
    ok(w0 === '9%' && w1 === '18%', 'walker follows progress bar (' + w0 + ' → ' + w1 + ')');
    ok(await page.locator('#qWalker .jelly').count() === 1 && await page.locator('.quiz-deco').count() === 2, 'quiz jellies persist across questions');
    // ย้อนกลับ
    await page.locator('#qBack').click(); await wait(page, 200);
    ok((await page.locator('.opt[aria-pressed="true"]').getAttribute('data-v')) === '3', 'back keeps previous answer');
    await answer(page, [3, 1, 1, 1, 1, 1, 1, 1, 1]);
    // บันทึกเพิ่มเติม (แบบบันทึกส่วนตัว): ทุกข้อในหน้าเดียว ข้อความตรงกับ questions.json
    const QX = await page.evaluate(() => fetch('questions.json').then(r => r.json()).then(q => q.instruments.extra));
    ok(await page.locator('.ex-card').count() === 8 && (await page.textContent('.qcount')).includes('ข้อ 10 / 11'), 'extra step: 8 items on one page');
    const exTexts = await page.locator('.ex-card .ex-q').allTextContents();
    ok(JSON.stringify(exTexts) === JSON.stringify(QX.items.map(i => i.text)), 'extra step: item texts from questions.json');
    ok(QX.items.every(i => i.text === i.sourceText), 'extra: texts = Daily Checklist verbatim');
    ok(await page.locator('.ex-opt[aria-pressed="true"], .ex-st[aria-pressed="true"]').count() === 0, 'extra step: nothing pre-selected');
    ok((await page.textContent('#view')).includes(QX.officialStatusNotice) && (await page.textContent('#view')).includes('Daily Checklist'), 'extra step: source + not-standard notice');
    await page.fill('.ex-card[data-id="S07"] input[data-k="h"]', '25'); await wait(page, 100);
    ok(await page.locator('#exNext').isDisabled(), 'extra: invalid sleep hours blocks save');
    await page.fill('.ex-card[data-id="S07"] input[data-k="h"]', '6'); await page.fill('.ex-card[data-id="S07"] input[data-k="m"]', '30');
    await page.locator('.ex-card[data-id="M06"] .ex-opt[data-v="4"]').click();
    await page.locator('.ex-card[data-id="F03"] .ex-st[data-s="na"]').click();
    await page.locator('.ex-card[data-id="L05"] .ex-opt[data-v="1"]').click(); await page.locator('.ex-card[data-id="L05"] .ex-opt[data-v="1"]').click();
    ok(!(await page.locator('.sheet').count()), 'extra: M06 = 4 does not open help sheet (no extra trigger)');
    await page.locator('#exNext').click(); await page.locator('#nSave').click(); await wait(page, 100);
    ok(await page.locator('.saving .jelly.is-hop').count() === 1, 'saving page: jelly hopping in center');
    await page.screenshot({ path: OUT + '/04-saving.png' });
    await wait(page, 1500);
    ok(page.url().endsWith('#/result'), 'daily → result');
    ok((await page.textContent('#view')).includes('7 ธันวาคม 2569'), 'daily record dated today (7 ธ.ค. 2569)');
    await page.goto(ORIGIN + '/#/home'); await wait(page, 400);
    ok((await page.textContent('#view')).includes('แก้ไขคำตอบ'), 'home: daily answered → edit button');
    ok(!(await page.evaluate(() => DB.all('daily')))[0].helpCard, 'daily item 9 = 1 → no help card');
    const ex0 = (await page.evaluate(() => DB.all('daily')))[0];
    ok(JSON.stringify(ex0.extra) === '{"S07":6.5,"M06":4,"F03":"na"}' && ex0.total === 11, 'extra saved separately, not in total ' + JSON.stringify(ex0.extra));
    // ตั้งรายการยาในหน้าตั้งค่า
    await page.goto(ORIGIN + '/#/settings'); await wait(page, 500);
    await page.locator('#mAdd').click(); await wait(page, 200);
    ok((await page.textContent('.sheet')).includes('กรอกไม่ครบ'), 'meds: incomplete form rejected');
    await page.locator('.sheet [data-v="ok"]').click(); await wait(page, 300);
    for (const m of [['Sertraline', '50', '1', ''], ['Clonazepam', '0.5', '', '1']]) {
      await page.fill('#mName', m[0]); await page.fill('#mMg', m[1]); await page.fill('#mAm', m[2]); await page.fill('#mBed', m[3]);
      await page.locator('#mAdd').click(); await wait(page, 300);
    }
    ok((await page.textContent('#medList')).includes('Sertraline') && (await page.textContent('#medList')).includes('0.5 mg × 1 เม็ด · ก่อนนอน'), 'meds: 2 meds listed');
    await page.screenshot({ path: OUT + '/15a-settings-meds.png', fullPage: true });
    // ตอบซ้ำวันเดียวกัน = แก้ของเดิม + ข้อ 9 > 1 → การ์ดช่วยเหลือ + ขั้นบันทึกยา
    await page.goto(ORIGIN + '/#/home'); await wait(page, 400);
    await page.locator('a[href="#/quiz/daily"]').click(); await wait(page, 400);
    ok(await page.locator('.ed-row').count() === 12 && (await page.textContent('#qBody')).includes('แก้ไขคำตอบ'), 'edit: list of 9 questions + extra + med + note');
    await page.screenshot({ path: OUT + '/03c-edit-list.png', fullPage: true });
    const pick = async (n) => { await page.locator('.ed-row').nth(n).click(); await wait(page, 150); };
    await pick(0); ok((await page.locator('.opt[aria-pressed="true"]').getAttribute('data-v')) === '3', 'edit: previous answer pre-selected');
    await page.locator('.opt[data-v="5"]').click(); await page.locator('.ed-row').first().waitFor();
    for (let n = 1; n < 8; n++) { await pick(n); await page.locator('.opt[data-v="5"]').click(); await page.locator('.ed-row').first().waitFor(); }
    await pick(8); await page.locator('.opt[data-v="2"]').click(); await page.locator('.sheet').waitFor();
    ok(await page.locator('.sheet a[href="tel:1323"]').count() === 1 && await page.locator('.sheet a[href="tel:1669"]').count() === 1, 'daily item 9 = 2 → help sheet with 1323/1669 appears immediately');
    ok((await page.evaluate(() => DB.all('daily')))[0].d9 === 2, 'edit: item 9 saved before the help sheet is closed');
    await page.locator('.sheet [data-v="go"]').click(); await page.locator('.ed-row').first().waitFor();
    ok(await page.locator('.help-card a[href="tel:1323"]').count() === 1, 'edit list: help card repeated');
    await pick(9);
    ok(await page.locator('.ex-card[data-id="M06"] .ex-opt[data-v="4"][aria-pressed="true"]').count() === 1 && (await page.inputValue('.ex-card[data-id="S07"] input[data-k="h"]')) === '6', 'edit: extra answers pre-filled');
    await page.locator('#exNext').click(); await page.locator('.ed-row').first().waitFor();
    ok((await page.locator('.ed-row').nth(10).textContent()).includes('ยังไม่ได้บันทึก') && !(await page.evaluate(() => DB.all('daily')))[0].meds, 'edit: meds not touched → not written');
    await pick(10);
    ok((await page.textContent('.qtext')) === 'ยาที่กินวันนี้' && await page.locator('.med-card').count() === 2, 'med step: morning + bedtime cards');
    ok(await page.locator('#medSave').isDisabled(), 'med step: save disabled until every med ticked');
    await page.locator('.med-card').nth(0).locator('.med-all[data-t="1"]').click();
    await page.locator('.med-card').nth(1).locator('.med-all[data-t="0"]').click();
    await page.locator('.med-card').nth(0).locator('summary').click();
    await page.locator('.med-card').nth(0).locator('input[data-k="mg"]').fill('100');
    await page.locator('.med-card').nth(0).locator('input[data-k="mg"]').dispatchEvent('change');
    ok((await page.locator('.med-card').nth(0).locator('.med-amt').textContent()).includes('100 mg'), 'med step: dose for that day can be changed');
    await page.screenshot({ path: OUT + '/03b-med-step.png', fullPage: true });
    await page.locator('#medSave').click(); await page.waitForFunction(() => document.querySelector('#edMsg') && document.querySelector('#edMsg').textContent === 'บันทึกแล้ว');
    ok((await page.locator('.ed-row').nth(10).textContent()).includes('กินแล้ว 1 · ไม่ได้กิน 1'), 'edit list: med summary');
    const dailyRows = await page.evaluate(() => DB.all('daily'));
    ok(dailyRows.length === 1 && dailyRows[0].total === 42 && dailyRows[0].date === '2026-12-07' && dailyRows[0].helpCard === true, 'same-day re-answer edits existing record (1 row, total 42, help card)');
    ok(JSON.stringify(dailyRows[0].meds.map(m => [m.name, m.mg, m.taken])) === '[["Sertraline",100,true],["Clonazepam",0.5,false]]', 'daily record stores meds ' + JSON.stringify(dailyRows[0].meds));
    ok((await page.evaluate(() => DB.getMeta('meds')))[0].mg === 50, 'changing a day\'s dose does not change the med list');

    // 9Q = 7 → ไม่เปิด 8Q
    await page.goto(ORIGIN + '/#/quiz/9q'); await page.waitForSelector('#quizRoot .opt'); await wait(page, 400);
    ok(await page.locator('.opt').count() === 4, '9Q: 4 options');
    ok((await page.locator('.opt').allTextContents()).join('|') === '0ไม่มีเลยเช่น ตลอด 2 สัปดาห์ไม่มีอาการนี้|1เป็นบางวัน 1-7 วันเช่น ใน 2 สัปดาห์ มีอาการ 3 วัน|2เป็นบ่อย> 7 วันเช่น ใน 2 สัปดาห์ มีอาการ 10 วัน|3เป็นทุกวันเช่น มีอาการครบทั้ง 14 วัน', '9Q: official labels unchanged + example under each');
    ok((await page.textContent('#view')).includes('ไม่ได้มาจากเอกสารต้นฉบับ'), '9Q: notice that examples are not from the source');
    await page.screenshot({ path: OUT + '/05-quiz-9q.png', fullPage: true });
    await answer(page, [3, 3, 1, 0, 0, 0, 0, 0, 0]);
    // นับจำนวนตัวที่ลอยอยู่กลางอากาศพร้อมกันมากที่สุด ระหว่าง 4 วินาทีถัดไป
    await page.evaluate(() => { window.__maxAir = 0; const end = performance.now() + 4000;
      (function f() { let c = 0; document.querySelectorAll('#resCluster .jelly').forEach(j => { const d = Jelly.debug(j); if (d && d.y > 0.01) c++; });
        window.__maxAir = Math.max(window.__maxAir, c); if (performance.now() < end) requestAnimationFrame(f); })(); });
    await wait(page, 1500);
    ok(page.url().endsWith('#/result'), '9Q total 7 → result (no 8Q)');
    ok((await page.textContent('#view')).includes('มีอาการของโรคซึมเศร้าระดับน้อย'), '9Q 7 → ระดับน้อย');
    ok(!(await page.locator('.help-card').count()), '9Q 7 with item9=0 → no help card');
    ok(!(await page.evaluate(() => Jelly.isCalm())), 'result not calm → jellies play');
    await wait(page, 2600);
    const airborne = await page.evaluate(() => window.__maxAir);
    ok(airborne === 8, 'result: all 8 jellies jump together (' + airborne + ' airborne)');
    const fps = await page.evaluate(() => new Promise(res => { Jelly.jumpAll(); let n = 0, t0 = performance.now(), worst = 0, prev = t0;
      (function f(t) { n++; worst = Math.max(worst, t - prev); prev = t; if (t - t0 < 1500) requestAnimationFrame(f); else res([n * 1000 / (t - t0), worst]); })(t0); }));
    // เยลลี่เป็น WebGL: ถ้าเครื่องทดสอบไม่มี GPU (วาดด้วย CPU เช่น SwiftShader) ค่า fps ไม่แทนเครื่องจริง จึงข้ามและแสดงค่าไว้
    const gl = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl'); const e = g && g.getExtension('WEBGL_debug_renderer_info'); return g ? String(e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) : 'none'; });
    const fpsMsg = 'result page animation fps ' + fps[0].toFixed(1) + ' (worst frame ' + fps[1].toFixed(1) + 'ms)';
    if (/SwiftShader|llvmpipe|software/i.test(gl)) console.log('SKIP ' + fpsMsg + ' — software WebGL (' + gl + '), ต้องวัดบนเครื่องจริง');
    else ok(fps[0] > 55, fpsMsg);
    await page.screenshot({ path: OUT + '/06-result-9q.png', fullPage: true });

    // 9Q = 8 และข้อ 9 = 1 → การ์ดช่วยเหลือทันที + เปิด 8Q อัตโนมัติ
    await page.goto(ORIGIN + '/#/quiz/9q'); await wait(page, 400);
    for (const v of [3, 3, 1, 0, 0, 0, 0, 0]) { await page.locator(`.opt[data-v="${v}"]`).click(); await wait(page, 320); }
    await page.locator('.opt[data-v="1"]').click(); await wait(page, 400);
    ok(await page.locator('.sheet').count() === 1, '9Q item 9 > 0 → help sheet immediately');
    ok(await page.locator('.sheet a[href="tel:1323"]').count() === 1 && await page.locator('.sheet a[href="tel:1669"]').count() === 1, 'help sheet has tel:1323 and tel:1669');
    ok(await page.evaluate(() => Jelly.isCalm()), 'jellies calm while help card shown');
    await page.screenshot({ path: OUT + '/07-help-sheet.png' });
    await page.locator('.sheet [data-v="go"]').click(); await wait(page, 1700);
    ok(page.url().endsWith('#/quiz/8q'), '9Q total 8 → 8Q opens automatically');
    ok((await page.textContent('#view')).includes('ผล 9Q มากกว่า 7'), '8Q shows why it opened');
    await page.screenshot({ path: OUT + '/08-quiz-8q.png', fullPage: true });
    ok(await page.locator('#qPeek').count() === 0 && await page.locator('.quiz-deco').count() === 1 && await page.locator('#qWalker .jelly').count() === 1, '8Q: fewer jellies (walker + 1 corner)');
    ok(await page.evaluate(() => Jelly.isCalm()), '8Q quiz: jellies calm');
    // 8Q: ข้อ1 ไม่ใช่, ข้อ2 ไม่ใช่, ข้อ3 ใช่ → 3a ไม่ได้ → ...
    await answer(page, ['no', 'no', 'yes']);
    ok((await page.locator('.qtext').textContent()).startsWith('ท่านสามารถควบคุมความอยากฆ่าตัวตาย'), '8Q item 3 yes → 3a asked');
    ok(await page.locator('.opt').count() === 2 && (await page.locator('.opt').first().textContent()).includes('ได้'), '3a options ได้/ไม่ได้');
    await answer(page, ['cannot', 'no', 'no', 'no', 'yes', 'no']); await wait(page, 1500);
    ok(page.url().endsWith('#/result'), '8Q → result');
    const resTxt = await page.textContent('#view');
    const last8 = (await page.evaluate(() => DB.all('assessments'))).filter(a => a.type === '8q').pop();
    ok(last8.total === 24 && resTxt.includes('24') && resTxt.includes('แนวโน้มที่จะฆ่าตัวตายระดับรุนแรง'), '8Q 3(6)+3a ไม่ได้(8)+7(10)=24 → ระดับรุนแรง');
    ok(await page.locator('.help-card a[href="tel:1323"]').count() === 1, 'result shows help card with call buttons');
    ok(await page.evaluate(() => Jelly.isCalm()), 'result with help card/severe → jellies calm');
    ok(resTxt.includes('ช่วงเวลาที่ถามย้อนหลัง') && resTxt.includes('กรมสุขภาพจิต'), 'result shows source info');
    await page.screenshot({ path: OUT + '/09-result-8q.png', fullPage: true });
    await noOverflow(page, 'result');
    const as = await page.evaluate(() => DB.all('assessments'));
    ok(as.length === 3 && as[2].type === '8q' && as[2].linkedTo === as[1].id, '8Q saved and linked to its 9Q');

    // 8Q ข้อ 3 ไม่ใช่ → ไม่ถาม 3a (ผ่าน core test แล้ว) / หน้าหลักแสดงคะแนนล่าสุด
    await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 500);
    const homeTxt = await page.textContent('#view');
    ok(homeTxt.includes('ครั้งถัดไปในอีก') && homeTxt.includes('14'), 'home: 9Q card shows days remaining (14)');
    ok(await page.evaluate(() => Jelly.isCalm()), 'home calm when latest result severe');
    await page.screenshot({ path: OUT + '/10-home.png', fullPage: true });

    // หน้าติดตาม
    await page.goto(ORIGIN + '/#/track'); await page.locator('#modeSeg').waitFor(); await wait(page, 800);
    ok(await page.locator('canvas:not(.j-canvas)').count() === 5, 'track: 3 charts (daily/9Q/8Q) + extra sleep & 0–4 symptoms (F03 only "ไม่เกี่ยวข้อง" → no chart)');
    const trx = await page.textContent('#view');
    ok(trx.includes('ชั่วโมงหลับจริง') && trx.includes('ไม่รวมคะแนนข้ามข้อ'), 'track: extra summary card');
    for (const r of ['30', '90', 'all', '14']) { await page.locator(`#rangeSeg button[data-v="${r}"]`).click(); await wait(page, 300); }
    ok(await page.locator('#rangeSeg button[aria-pressed="true"]').getAttribute('data-v') === '14', 'track: range buttons work');
    const trk = await page.textContent('#view');
    ok(trk.includes('การกินยา') && trk.includes('Sertraline') && trk.includes('Clonazepam'), 'track: medication summary card');
    ok(trk.includes('รายวัน ข้อ 9') === false, 'track page has no risk list (unchanged)');
    await wait(page, 600);
    await page.screenshot({ path: OUT + '/11-track.png', fullPage: true });
    await noOverflow(page, 'track');

    ok(await page.locator('.title-jelly .jelly').count() === 1, 'track: 1 jelly beside title');
    // หน้าอื่นๆ มีปุ่มช่วยเหลือ + เยลลี่ข้างหัวข้อ
    for (const h of ['#/monthly', '#/doctor', '#/settings']) {
      await page.goto(ORIGIN + '/' + h); await wait(page, 600);
      ok(await page.locator('.title-jelly .jelly').count() === 1, '1 jelly beside title on ' + h);
      await page.screenshot({ path: OUT + '/title-' + h.slice(2) + '.png' });
      ok(await page.locator('#helpFab').isVisible(), 'help button visible on ' + h);
      await noOverflow(page, h);
    }
    ok(errs.length === 0, 'flow 1: no console errors ' + JSON.stringify(errs));
    ok(external.length === 0, 'flow 1: no requests outside the app ' + JSON.stringify(external));
    await ctx.close();
  }

  // ===== 2) รายงานรายเดือน: ข้ามปี + เดือนไม่มีข้อมูล + PDF =====
  if (want('2')) {
    const { ctx, page, errs } = await newApp(browser, { time: '2026-12-20T09:00:00' });
    await page.goto(ORIGIN + '/'); await wait(page, 500);
    await seed(page,
      [mkDaily('2026-11-10', 18), mkDaily('2026-11-11', 14),
       mkDaily('2026-12-30', 14, { meds: [{ id: 'a', name: 'Sertraline', mg: 50, count: 1, time: '08:00', taken: true }], extra: { S07: 7, M03: 2, X01: 1 } }),
       mkDaily('2026-12-31', 10, { meds: [{ id: 'a', name: 'Sertraline', mg: 50, count: 1, time: '08:00', taken: false }], extra: { S07: 5, M03: 0, X01: 0, F03: 1, L05: 'declined' } })],
      [{ type: '9q', date: '2026-11-12', at: '2026-11-12T09:00:00Z', total: 14, level: 'moderate', label: 'มีอาการของโรคซึมเศร้าระดับปานกลาง', helpCard: false, severe: false },
       { type: '9q', date: '2026-12-26', at: '2026-12-26T09:00:00Z', total: 9, level: 'mild', label: 'มีอาการของโรคซึมเศร้าระดับน้อย', helpCard: true, severe: false },
       { type: '8q', date: '2026-12-26', at: '2026-12-26T09:05:00Z', total: 1, level: 'mild', label: 'แนวโน้มที่จะฆ่าตัวตายระดับน้อย', helpCard: true, severe: false }],
      { onboarded: true, startDate: '2026-10-15' });
    // เปิดแอปอีกครั้งหลังขึ้นปีใหม่
    await page.clock.setFixedTime(new Date('2027-01-03T08:00:00'));
    await page.goto(ORIGIN + '/#/monthly'); await page.reload(); await wait(page, 800); // เปิดแอปใหม่
    const reps = await page.evaluate(() => DB.all('reports'));
    ok(JSON.stringify(reps.map(r => r.month)) === JSON.stringify(['2026-10', '2026-11', '2026-12']), 'reports auto-generated after month end incl. cross-year: ' + reps.map(r => r.month));
    const oct = reps[0], dec = reps[2];
    ok(oct.daysAnswered === 0 && oct.dailyStats === null && oct.q9.length === 0, 'empty month (Oct) report: 0 days, no stats');
    ok(dec.daysAnswered === 2 && dec.daysInMonth === 31 && dec.dailyStats.mean === 12, 'Dec report: 2/31 days, mean 12');
    ok(dec.compare.dailyMean.result === 'better' && dec.compare.q9Last.result === 'better', 'Dec vs Nov: better (16→12, 14→9)');
    ok(JSON.stringify(dec.meds) === JSON.stringify([{ name: 'Sertraline', mg: 50, count: 1, time: '08:00', taken: 1, notTaken: 1 }]), 'Dec report: med summary (taken 1, not taken 1)');
    ok(dec.risk.length === 1 && dec.risk[0].date === '2026-12-26', 'Dec risk day 26 Dec');
    ok(dec.extra.S07.mean === 6 && dec.extra.S07.min === 5 && dec.extra.M03.n === 2 && dec.extra.X01.counts[1] === 1 && dec.extra.X01.counts[0] === 1 && dec.extra.L05.status.declined === 1 && dec.extra.F03.n === 1,
       'Dec report: extra summary (sleep mean 6, X01 1/1, L05 declined 1)');
    ok(reps[1].extra === null, 'Nov report: no extra data → no extra section');
    await page.screenshot({ path: OUT + '/12-monthly-list.png', fullPage: true });
    // เปิดซ้ำไม่สร้างซ้ำ
    await page.reload(); await wait(page, 600);
    ok((await page.evaluate(() => DB.all('reports'))).length === 3, 'reopen: no duplicate reports');
    await page.goto(ORIGIN + '/#/monthly/2026-12'); await wait(page, 900);
    const mt = await page.textContent('#view');
    ok(mt.includes('2 / 31 วัน') && mt.includes('ดีขึ้น') && mt.includes('วันที่มีสัญญาณเสี่ยง'), 'monthly detail content');
    ok(mt.includes('การกินยา') && mt.includes('Sertraline'), 'monthly detail: medication summary');
    ok(await page.locator('canvas:not(.j-canvas)').count() === 6, 'monthly detail: charts (3 + 3 extra)');
    ok(mt.includes('บันทึกเพิ่มเติม (แบบบันทึกส่วนตัว)') && mt.includes('Daily Checklist'), 'monthly detail: extra summary + source');
    await page.screenshot({ path: OUT + '/13-monthly-detail.png', fullPage: true });
    await noOverflow(page, 'monthly detail');
    await page.goto(ORIGIN + '/#/monthly/2026-10'); await wait(page, 700);
    ok((await page.textContent('#view')).includes('0 / 31 วัน'), 'empty month detail renders');
    await page.goto(ORIGIN + '/#/monthly/2026-12'); await wait(page, 900);

    // สรุปให้แพทย์
    await page.goto(ORIGIN + '/#/doctor'); await wait(page, 600);
    await page.fill('#dFrom', '2026-11-01'); await page.fill('#dTo', '2026-12-31');
    await page.locator('#dGo').click(); await wait(page, 900);
    const dt = await page.textContent('#dOut');
    ok(dt.includes('61 วัน') && dt.includes('ตารางคะแนน') && dt.includes('แนวโน้ม') && dt.includes('วันที่มีสัญญาณเสี่ยง'), 'doctor summary content');
    ok(dt.includes('การกินยา') && dt.includes('Sertraline') && dt.includes('1 วัน'), 'doctor summary: medication summary');
    ok(await page.locator('#dOut canvas').count() === 6, 'doctor summary charts (3 + 3 extra)');
    ok(dt.includes('บันทึกเพิ่มเติม (แบบบันทึกส่วนตัว)') && dt.includes('คึกคัก/มั่นใจมากผิดปกติ'), 'doctor summary: extra summary');
    ok(await page.locator('#dOut table.t tr').count() >= 8, 'doctor score table rows');
    await page.screenshot({ path: OUT + '/14-doctor.png', fullPage: true });
    await noOverflow(page, 'doctor');

    ok(JSON.stringify(await page.locator('#dOut .grp-t').allTextContents()) === JSON.stringify(['ภาพรวม', 'แบบประเมิน', 'บันทึกประจำวัน', 'ภาคผนวก']), 'report: 4 main groups');
    const subs = (await page.locator('#dOut .sub h3').allTextContents()).map((x) => x.split(' ')[0]);
    ok(['1.1', '1.2', '1.3', '2.1', '2.2', '2.3', '3.1', '3.2', '3.3', '3.4', '3.5', '4.1', '4.2'].every((n) => subs.includes(n)), 'report: all sub-groups numbered');
    ok((await page.textContent('#dOut .how')).includes('คะแนนน้อย = อาการน้อย (ดีกว่า)'), 'report: how to read scores in summary table');
    ok(dt.includes('Torous J et al.') && dt.includes('ไม่ใช่แบบประเมินมาตรฐาน') && dt.includes('แอปนี้ใช้ติดตามอาการ'), 'report: sources, notice and disclaimer kept');
    // ปุ่มบันทึกเป็น PDF: แอปสร้างไฟล์เอง (ไม่ใช้ window.print)
    const isPdf = (b) => b.slice(0, 5).toString('latin1') === '%PDF-' && b.slice(-6).toString('latin1') === '%%EOF\n';
    await page.evaluate(() => { window.__print = 0; window.print = () => { window.__print++; }; Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); });
    const [dlp] = await Promise.all([page.waitForEvent('download'), page.locator('#pdf').click()]);
    ok(dlp.suggestedFilename() === 'MDD-2026-11-01_2026-12-31.pdf' && isPdf(fs.readFileSync(await dlp.path())), 'pdf button: no file share → downloads PDF');
    await page.evaluate(() => {
      window.__shared = []; window.__err = null;
      Object.defineProperty(navigator, 'canShare', { value: (d) => !!(d.files && d.files.length), configurable: true });
      Object.defineProperty(navigator, 'share', { value: (d) => { const e = window.__err; window.__err = null; if (e) return Promise.reject(new DOMException('x', e)); window.__shared.push(d.files[0]); return Promise.resolve(); }, configurable: true });
    });
    await page.locator('#pdf').click(); await wait(page, 200);
    const sh = await page.evaluate(async () => { const f = window.__shared[0]; return f && { name: f.name, type: f.type, head: (await f.text()).slice(0, 5) }; });
    ok(sh && sh.type === 'application/pdf' && sh.head === '%PDF-', 'pdf button: opens share sheet with PDF file');
    await page.evaluate(() => { window.__err = 'AbortError'; }); await page.locator('#pdf').click(); await wait(page, 200);
    ok(await page.locator('.sheet').count() === 0, 'pdf button: user cancels share → no error');
    await page.evaluate(() => { window.__err = 'NotAllowedError'; }); await page.locator('#pdf').click(); await wait(page, 200);
    await page.locator('.sheet [data-v="ok"]').click(); await wait(page, 200);
    ok(await page.evaluate(() => window.__shared.length) === 2, 'pdf button: share refused → second tap shares');
    ok(await page.evaluate(() => window.__print) === 0 && await page.locator('.pdf-root').count() === 0, 'pdf button: no window.print, temp page removed');

    // สำรอง → ลบ (2 ชั้น) → นำเข้า
    await page.goto(ORIGIN + '/#/settings'); await wait(page, 500);
    await page.screenshot({ path: OUT + '/15-settings.png', fullPage: true });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#bk').click()]);
    const bkPath = OUT + '/backup.json';
    await dl.saveAs(bkPath);
    const bk = JSON.parse(fs.readFileSync(bkPath, 'utf8'));
    ok(bk.format === 'mdd-backup' && bk.daily.length === 4 && bk.assessments.length === 3 && bk.reports.length === 3, 'backup file has all data');
    await page.locator('#del').click(); await wait(page, 200);
    ok(await page.locator('.sheet').count() === 1, 'delete: first confirmation');
    await page.locator('.sheet [data-v="ok"]').click(); await wait(page, 200);
    ok((await page.textContent('.sheet')).includes('ยืนยันอีกครั้ง'), 'delete: second confirmation');
    await page.locator('.sheet [data-v="ok"]').click(); await wait(page, 700);
    ok((await page.evaluate(() => DB.all('daily'))).length === 0 && page.url().endsWith('#/onboarding'), 'delete all → empty → onboarding');
    // ยกเลิกชั้นที่ 2 ไม่ลบ (ทดสอบแยก)
    await page.evaluate(async (r) => { await DB.setMeta('onboarded', true); await DB.put('daily', r); }, mkDaily('2026-12-01', 12));
    await page.goto(ORIGIN + '/#/settings'); await wait(page, 500);
    await page.locator('#del').click(); await wait(page, 200);
    await page.locator('.sheet [data-v="ok"]').click(); await wait(page, 200);
    await page.locator('.sheet [data-v="cancel"]').click(); await wait(page, 300);
    ok((await page.evaluate(() => DB.all('daily'))).length === 1, 'cancel at 2nd confirmation keeps data');
    // นำเข้า
    await page.setInputFiles('#imp', bkPath); await wait(page, 400);
    ok((await page.textContent('.sheet')).includes('รายวัน 4 วัน'), 'import: confirmation shows counts');
    await page.locator('.sheet [data-v="ok"]').click(); await wait(page, 600);
    await page.locator('.sheet [data-v="ok"]').click(); await wait(page, 600);
    const after = await page.evaluate(async () => [(await DB.all('daily')).length, (await DB.all('assessments')).length, (await DB.all('reports')).length]);
    ok(JSON.stringify(after) === '[4,3,3]', 'import restores data ' + JSON.stringify(after));
    // ไฟล์ผิดรูปแบบ
    const badPath = OUT + '/bad.json'; fs.writeFileSync(badPath, '{"hello":1}');
    await page.goto(ORIGIN + '/#/settings'); await wait(page, 400);
    await page.setInputFiles('#imp', badPath); await wait(page, 400);
    ok((await page.textContent('.sheet')).includes('นำเข้าไม่ได้'), 'invalid backup rejected');
    // ข้อมูลรายวันแบบเก่า (2 ข้อ) ถูกลบเมื่อเปิดแอป และรายงานสร้างใหม่
    await page.evaluate(async () => { await DB.put('daily', { date: '2026-12-15', d1: 3, d2: 3, total: 6 }); });
    await page.reload(); await wait(page, 900);
    const dd = await page.evaluate(() => DB.all('daily'));
    ok(dd.length === 4 && !dd.some(r => r.date === '2026-12-15'), 'old 2-item daily rows deleted on start (' + dd.length + ' left)');
    ok((await page.evaluate(() => DB.all('reports'))).length === 3, 'reports regenerated after cleanup');
    ok(errs.length === 0, 'flow 2: no console errors ' + JSON.stringify(errs));
    await ctx.close();
  }

  // ===== 3) 9Q ครบ 14 วัน → แจ้งเตือนในแอป =====
  if (want('3')) {
    const { ctx, page } = await newApp(browser, { time: '2026-12-20T09:00:00' });
    await page.goto(ORIGIN + '/'); await wait(page, 400);
    await seed(page, [], [{ type: '9q', date: '2026-12-06', at: '2026-12-06T09:00:00Z', total: 3, level: 'none_or_minimal', label: 'x', helpCard: false, severe: false }], { onboarded: true, startDate: '2026-12-01' });
    await page.goto(ORIGIN + '/#/home'); await wait(page, 500);
    ok((await page.textContent('#view')).includes('ถึงเวลาทำแบบประเมิน 9Q'), '9Q due banner after 14 days');
    await page.clock.setFixedTime(new Date('2026-12-19T09:00:00'));
    await page.reload(); await wait(page, 500);
    ok(!(await page.textContent('#view')).includes('ถึงเวลาทำแบบประเมิน 9Q') && (await page.textContent('#view')).includes('ครั้งถัดไปในอีก'), 'day 13: not due, 1 day remaining');
    await ctx.close();
  }

  // ===== 3.1) วันที่ต้องตอบ 9Q, ติดตามรายวัน/รายสัปดาห์/เลือกช่วงเอง, เปรียบเทียบรอบพบหมอ =====
  if (want('3.1')) {
    const { ctx, page, errs } = await newApp(browser, { time: '2026-12-23T09:00:00' });
    await page.goto(ORIGIN + '/'); await wait(page, 400);
    const q9 = (date, total, label) => ({ type: '9q', date, at: date + 'T09:00:00Z', total, level: 'mild', label, helpCard: false, severe: false });
    const med = (taken) => [{ id: 'm1', name: 'ยา ก', mg: 20, count: 1, time: '08:00', taken }];
    await seed(page, [
      mkDaily('2026-10-20', 30), mkDaily('2026-11-12', 25, { meds: med(true), extra: { S07: 5, X01: 1 } }), mkDaily('2026-11-13', 21, { meds: med(false), helpCard: true }),
      mkDaily('2026-12-15', 15), mkDaily('2026-12-22', 12, { meds: med(true), extra: { S07: 7.5, X01: 0 } }), mkDaily('2026-12-23', 14)
    ], [q9('2026-11-14', 12, 'น้อย'), q9('2026-12-16', 8, 'น้อย')], { onboarded: true, startDate: '2026-10-01' });
    const txt = () => page.textContent('#view');
    await page.goto(ORIGIN + '/#/home'); await page.reload(); await wait(page, 500);
    ok((await page.textContent('.tint-lav')).includes('วันที่ต้องตอบ 30 ธันวาคม 2569'), 'home: 9Q due date = last + 14 days');
    await page.screenshot({ path: OUT + '/20-home-9q-date.png', fullPage: true });

    await page.goto(ORIGIN + '/#/track'); await wait(page, 600);
    await page.locator('#modeSeg [data-v="day"]').click(); await wait(page, 400);
    ok(await page.inputValue('#stDate') === '2026-12-23' && (await txt()).includes('14 / 45'), 'track day: opens on today');
    ok(await page.locator('#stNext').isDisabled(), 'track day: cannot go past today');
    await page.locator('#stPrev').click(); await wait(page, 400);
    ok((await txt()).includes('12 / 45') && (await txt()).includes('7 ชม. 30 นาที') && (await txt()).includes('ยา ก'), 'track day: previous day shows score, extra, meds');
    ok(!(await txt()).includes('9Q ข้อ 9') && await page.locator('canvas:not(.jelly canvas)').count() === 0, 'track day: no 9Q result/chart');
    await page.screenshot({ path: OUT + '/21-track-day.png', fullPage: true }); await noOverflow(page, 'track day');
    await page.fill('#stDate', '2026-12-01'); await wait(page, 400);
    ok((await txt()).includes('ไม่มีบันทึกของวันที่เลือก'), 'track day: empty day');

    await page.locator('#modeSeg [data-v="week"]').click(); await wait(page, 500);
    ok((await txt()).includes('2 / 7 วัน') && await page.locator('table.week tr').count() === 11, 'track week: current week, 9 items + total');
    ok(JSON.stringify(await page.locator('table.week .sum td').allTextContents()) === JSON.stringify(['รวม', '–', '12', '14', '–', '–', '–', '–']), 'track week: totals under correct weekday');
    ok(await page.locator('#view .tint-lav').count() === 0, 'track week: no 9Q card when not done that week');
    await page.locator('#stPrev').click(); await wait(page, 500);
    ok((await page.textContent('#view .tint-lav')).includes('8/27'), 'track week: 9Q shown in the week it was done');
    await page.screenshot({ path: OUT + '/22-track-week.png', fullPage: true }); await noOverflow(page, 'track week');

    await page.locator('#modeSeg [data-v="range"]').click(); await wait(page, 400);
    await page.locator('#rangeSeg [data-v="custom"]').click(); await wait(page, 400);
    await page.fill('#tFrom', '2026-11-01'); await page.fill('#tTo', '2026-11-30'); await page.locator('#tGo').click(); await wait(page, 500);
    ok((await txt()).includes('1 พฤศจิกายน 2569 – 30 พฤศจิกายน 2569'), 'track custom range applied');
    await page.screenshot({ path: OUT + '/23-track-custom.png', fullPage: true }); await noOverflow(page, 'track custom');
    await page.fill('#tFrom', '2026-12-10'); await page.locator('#tGo').click(); await wait(page, 300);
    ok((await page.textContent('.sheet')).includes('ช่วงวันที่ไม่ถูกต้อง'), 'track custom: from > to rejected');
    await page.locator('.sheet [data-v="ok"]').click();

    await page.goto(ORIGIN + '/#/doctor'); await wait(page, 500);
    await page.locator('#docSeg [data-v="compare"]').click(); await wait(page, 500);
    ok(page.url().endsWith('#/doctor/compare') && await page.locator('.tabbar a[aria-current]').getAttribute('data-tab') === 'doctor', 'compare: submenu under doctor tab');
    for (const d of ['2026-12-10', '2026-11-10']) { await page.fill('#vDate', d); await page.locator('#vAdd').click(); await wait(page, 500); }
    ok(await page.locator('.pick').count() === 3 && await page.locator('.pick input:checked').count() === 2, 'compare: 2 visits → 3 rounds, latest 2 selected');
    const row = (label, k) => page.evaluate(([label, k]) => { const r = [...document.querySelectorAll('table.cmp tr')].filter(x => x.cells[0].innerText.startsWith(label))[k || 0]; return r && [...r.cells].slice(1).map(c => c.innerText.replace(/\s+/g, ' ')); }, [label, k]);
    ok(JSON.stringify(await row('เฉลี่ย')) === '["23","13.7 −9.3 (ลดลง)"]', 'compare: daily mean + diff ' + JSON.stringify(await row('เฉลี่ย')));
    ok(JSON.stringify(await row('ครั้งล่าสุด')) === '["12 น้อย","8 น้อย −4 (ลดลง)"]', 'compare: last 9Q ' + JSON.stringify(await row('ครั้งล่าสุด')));
    ok(JSON.stringify(await row('จำนวนวัน')) === '["1 วัน","0 วัน"]', 'compare: risk days');
    ok(JSON.stringify(await row('ยา ก')) === '["กินแล้ว 1 วัน ไม่ได้กิน 1 วัน","กินแล้ว 1 วัน ไม่ได้กิน 0 วัน"]', 'compare: meds');
    ok((await txt()).includes('+2.5 (เพิ่มขึ้น)'), 'compare: extra S07 mean diff');
    await page.screenshot({ path: OUT + '/24-compare.png', fullPage: true }); await noOverflow(page, 'compare 2');
    await page.locator('.pick input').first().check(); await wait(page, 200);
    ok(await page.locator('table.cmp tr').first().locator('th').count() === 4, 'compare: 3 rounds selectable');
    await noOverflow(page, 'compare 3');
    await page.locator('.pick input').nth(0).uncheck(); await page.locator('.pick input').nth(1).uncheck(); await wait(page, 200);
    ok((await page.textContent('#cOut')).includes('เลือกอย่างน้อย 2 รอบ'), 'compare: needs 2 rounds');
    await page.reload(); await wait(page, 600);
    ok(await page.locator('#vList tr').count() === 2, 'compare: visits persist after reload');
    ok((await page.evaluate(() => DB.exportAll())).meta.some(m => m.key === 'visits'), 'compare: visits included in backup');
    await page.locator('#vList [data-del]').first().click(); await wait(page, 500);
    ok(await page.locator('#vList tr').count() === 1, 'compare: delete visit');
    ok(errs.length === 0, 'flow 3.1: no console errors ' + JSON.stringify(errs));
    await ctx.close();
  }

  // ===== 4) ลดการเคลื่อนไหว =====
  if (want('4')) {
    const { ctx, page } = await newApp(browser);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(ORIGIN + '/'); await wait(page, 400);
    await seed(page, [], [], { onboarded: true, startDate: '2026-12-01' });
    await page.goto(ORIGIN + '/#/home'); await wait(page, 400);
    const fl = await page.evaluate(() => [...document.querySelectorAll('#homeCluster .jelly')].map(j => Jelly.debug(j).floatY));
    ok(fl.length === 8 && fl.every(v => Math.abs(v) < 1e-6), 'reduced motion on home: floating off');
    await page.evaluate(() => Jelly.jumpAll()); await wait(page, 250);
    ok(!(await page.evaluate(() => [...document.querySelectorAll('.jelly')].some(j => { const d = Jelly.debug(j); return d && (d.air || d.y > 0); }))), 'reduced motion: no jump');
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
