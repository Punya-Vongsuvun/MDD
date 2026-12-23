// ทดสอบโน้ตของวันและคำถามถึงหมอ ด้วย Playwright (Chromium) — เสิร์ฟไฟล์ผ่าน route interception ไม่ต้องเปิดเซิร์ฟเวอร์
// รัน: node tests/e2e-notes.js <โฟลเดอร์เก็บภาพ>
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

const full = { M03: 0, M05: 0, M06: 0, S07: 7, X01: 0, M15: 0, F03: 0, L05: 0 };
const txt = (page, s) => page.textContent(s || '#view');
const at = async (page, hash, sel) => { await page.goto(ORIGIN + '/#/' + hash); await page.locator(sel).first().waitFor(); await wait(page, 300); };
const EVIL = '<img src=x onerror="window.__x=1">';

async function flow(browser) {
  const { ctx, page, errs, external } = await newApp(browser, { time: '2026-12-23T09:00:00', dpr: 2 });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  await seed(page, [mkDaily('2026-11-20', 12, { extra: full, note: { text: 'โน้ตเดือนก่อนแชร์', share: true } }), mkDaily('2026-11-21', 12, { extra: full, note: { text: 'โน้ตเดือนก่อนลับ', share: false } }), mkDaily('2026-12-22', 9, { extra: full })],
    [], { onboarded: true, startDate: '2026-11-20', visits: ['2026-12-24'] });
  await page.reload(); await at(page, 'quiz/daily', '.opt');
  await answer(page, [1, 1, 1, 1, 1, 1, 1, 1, 1]); await page.locator('#exNext').click(); await page.locator('#nText').waitFor();
  ok(!(await page.locator('#nShare').isChecked()) && await page.locator('#nSave').isEnabled(), 'note step: optional, sharing off by default');
  ok(await page.locator('#helpFab').isVisible(), 'note step: help button visible');
  await page.fill('#nText', 'ทะเลาะกับที่บ้าน\n' + EVIL); await page.locator('#nAsks textarea').fill('ลดยาได้ไหม');
  await page.locator('#nAdd').click(); await page.locator('#nAsks textarea').nth(1).fill('นอนไม่หลับทำอย่างไร');
  await page.locator('#qBack').click(); await page.locator('#exNext').click();
  ok((await page.inputValue('#nText')).startsWith('ทะเลาะ') && await page.locator('#nAsks textarea').count() === 2, 'note step: going back keeps the text');
  await noOverflow(page, 'note step'); await page.screenshot({ path: OUT + '/n1-note.png', fullPage: true });
  await page.locator('#nSave').click(); await page.locator('#resCluster').waitFor();
  ok((await txt(page)).includes('ทะเลาะกับที่บ้าน') && (await txt(page)).includes('ลดยาได้ไหม'), 'result shows note and questions');
  let d = await page.evaluate(() => DB.get('daily', '2026-12-23')), qs = await page.evaluate(() => DB.getMeta('questions'));
  ok(d.note.share === false && d.total === 9 && qs.length === 2 && qs.every(q => q.date === '2026-12-23' && q.asked === null), 'saved: private note, 2 open questions');

  await at(page, 'doctor', '.grp'); let v = await txt(page);
  ok(!v.includes('ทะเลาะ') && v.includes('ลดยาได้ไหม') && v.includes('ยังไม่ได้ถาม 2 ข้อ'), 'doctor: private note hidden, open questions shown');
  await at(page, 'track', '#modeSeg'); await page.locator('#modeSeg button').first().click(); await page.locator('#noteEdit').waitFor(); ok((await txt(page)).includes('เห็นเฉพาะในแอป'), 'track day: note shown');
  await page.screenshot({ path: OUT + '/n2-track.png', fullPage: true });
  await page.locator('#noteEdit').click(); await page.locator('#nText').waitFor();
  ok(await page.locator('#nAsks textarea').count() === 2, 'edit: opens at note step with saved questions');
  await page.locator('#nShare').check(); await page.locator('#nAsks textarea').nth(1).fill(''); await page.locator('#nSave').click(); await page.waitForFunction(() => document.querySelector('#edMsg') && document.querySelector('#edMsg').textContent === 'บันทึกแล้ว', null, { polling: 100 });
  qs = await page.evaluate(() => DB.getMeta('questions'));
  ok(qs.length === 1 && (await page.evaluate(() => DB.get('daily', '2026-12-23'))).extra === undefined, 'edit: cleared question removed, no duplicate');
  await at(page, 'doctor', '.grp'); v = await txt(page);
  ok(v.includes('ทะเลาะ') && v.includes(EVIL) && !(await page.evaluate(() => window.__x)), 'doctor: shared note shown, HTML escaped');
  ok(!v.includes('โน้ตเดือนก่อนลับ'), 'doctor: other private note hidden');
  await noOverflow(page, 'doctor'); await page.screenshot({ path: OUT + '/n3-doctor.png' });
  await at(page, 'monthly/2026-11', '.grp'); v = await txt(page);
  ok(v.includes('โน้ตเดือนก่อนแชร์') && !v.includes('โน้ตเดือนก่อนลับ') && !v.includes('ลดยาได้ไหม'), 'monthly: only shared note, no questions');

  await at(page, 'home', '#homeCluster'); await page.locator('#bell').click(); await page.locator('.alerts').waitFor();
  ok((await txt(page, '[data-kind="visit"]')).includes('มีคำถามที่ยังไม่ได้ถาม 1 ข้อ'), 'bell: visit alert counts questions');
  await page.locator('[data-go="#/doctor/questions"]').click(); await page.locator('#askAdd').waitFor();
  await page.fill('#askNew', 'คำถามจากหน้ารายการ'); await page.locator('#askAdd').click(); await page.locator('.ask').nth(1).waitFor();
  await page.locator('.ask').nth(1).locator('[data-edit]').click(); await page.fill('#askEdit', 'แก้แล้ว'); await page.locator('.sheet [data-v="ok"]').click(); await page.locator('text=แก้แล้ว').waitFor();
  await page.locator('#askOpen .ask').first().locator('input').check(); await page.locator('#askDone').waitFor();
  await page.locator('.ask-a').fill('หมอให้ลดครึ่งเม็ด'); await wait(page, 200); await page.reload(); await page.locator('.ask-a').waitFor(); await wait(page, 300);
  ok(await page.inputValue('.ask-a') === 'หมอให้ลดครึ่งเม็ด' && (await txt(page, '#askDone')).includes('ถามแล้ว 23 ธันวาคม 2569'), 'questions: asked + answer kept after reload');
  await noOverflow(page, 'questions'); await page.screenshot({ path: OUT + '/n4-questions.png', fullPage: true });
  await at(page, 'doctor', '.grp'); v = await txt(page);
  ok(!v.includes('ลดยาได้ไหม') && !v.includes('ลดครึ่งเม็ด') && v.includes('แก้แล้ว'), 'doctor: asked question leaves the report');
  // ไฟล์สำรอง → นำเข้าคืน
  const back = await page.evaluate(async () => { const x = JSON.parse(JSON.stringify(await DB.exportAll())); Core.validateBackup(x); await DB.clearAll(); await DB.replaceAll(x); return [(await DB.getMeta('questions')).length, (await DB.get('daily', '2026-12-23')).note.share]; });
  ok(back[0] === 2 && back[1] === true, 'backup keeps notes and questions');
  // PDF ข้อความยาว
  await page.evaluate(async () => {
    const r = await DB.get('daily', '2026-12-22'); r.note = { share: true, text: Array.from({ length: 120 }, (_, i) => 'บรรทัดที่ ' + (i + 1)).join('\n') }; await DB.put('daily', r);
    const r2 = await DB.get('daily', '2026-12-23'); r2.note.text = 'วันนี้รู้สึกเหนื่อย '.repeat(260); await DB.put('daily', r2);
  });
  await page.reload(); await page.locator('.grp').first().waitFor(); await wait(page, 500);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#pdf').click()]); await dl.saveAs(OUT + '/n5.pdf');
  ok(fs.statSync(OUT + '/n5.pdf').size > 10000, 'PDF created');
  await at(page, 'track', '#modeSeg'); 
  for (const [i, n] of [[1, 'week'], [2, 'range']]) { await page.locator('#modeSeg button').nth(i).click(); await wait(page, 600); ok((await txt(page)).includes('บรรทัดที่ 1'), 'track ' + n + ': notes listed'); }
  await page.locator('#modeSeg button').nth(0).click(); await wait(page, 400);
  ok(external.length === 0 && errs.length === 0, 'no external requests / console errors ' + JSON.stringify(errs));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  await flow(browser).catch(e => ok(false, 'crashed: ' + String(e.stack).slice(0, 1500)));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
