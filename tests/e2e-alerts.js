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
  ok(q.includes('กรอกย้อนหลัง · วันที่ 29 พฤศจิกายน 2569') && q.includes('วันที่ 29 พฤศจิกายน 2569 ท่านมีอาการเหล่านี้หรือไม่'), 'backfill: date replaces "เมื่อวาน"');
  ok(!(await page.locator('#bell').isVisible()), 'bell hidden during quiz');
  await answer(page, [1, 1, 1, 1, 1, 1, 1, 1]);
  await page.locator('.opt[data-v="2"]').click(); await wait(page, 400);
  ok(await page.locator('.sheet a[href="tel:1323"]').count() === 1, 'backfill: item 9 > 1 still shows help card');
  await page.locator('.sheet [data-v="go"]').click(); await page.locator('#exNext').waitFor();
  const ex = (await page.locator('.ex-q').allTextContents()).join('|');
  ok(!ex.includes('เมื่อวาน') && ex.includes('วันที่ 29 พฤศจิกายน 2569 มีอาการกังวล'), 'backfill: extra items use the date');
  await page.locator('#exNext').click(); await page.waitForURL('**/#/result'); await page.locator('#resCluster').waitFor();
  ok((await page.textContent('#view')).includes('29 พฤศจิกายน 2569 (กรอกย้อนหลัง)'), 'backfill: result labelled');
  const r = await page.evaluate(() => DB.get('daily', '2026-11-29'));
  ok(r && r.total === 10 && r.backfill === true && r.answeredOn === '2026-12-02', 'backfill: saved to the chosen day with flag');
  ok((await page.evaluate(() => DB.get('reports', '2026-11'))).daysAnswered === 5, 'backfill: closed month report rebuilt');
  ok((await page.evaluate(() => DB.get('daily', '2026-12-01'))).total === 9, 'backfill: yesterday untouched');
  await page.goto(ORIGIN + '/#/doctor'); await page.locator('.grp').first().waitFor();
  ok((await page.textContent('#view')).includes('* รายวันกรอกย้อนหลัง'), 'doctor report marks back-filled day');
  await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 300);
  await page.locator('a[href="#/quiz/daily"]').click(); await page.locator('.qtext').waitFor();
  ok((await page.textContent('#qBody')).includes('เมื่อวาน ท่านมีอาการเหล่านี้หรือไม่'), 'normal daily still says "เมื่อวาน"');
  for (const d of ['2026-11-20', '2026-12-02', 'bad']) { await page.goto(ORIGIN + '/#/quiz/daily/' + d); await page.waitForURL('**/#/home', { timeout: 5000 }).catch(() => {}); ok(page.url().endsWith('#/home'), 'backfill refused for ' + d); }
  ok(errs.length === 0, 'backfill: no console errors ' + JSON.stringify(errs));
  await ctx.close();
}

async function eightQ(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2026-12-23T09:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  await seed(page, [mkDaily('2026-12-22', 9, { extra: full })], [], { onboarded: true, startDate: '2026-12-22' });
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
  for (const h of ['home', 'track', 'quiz/daily']) {
    await page.goto(ORIGIN + '/#/' + h); await wait(page, 1200);
    const c = await page.evaluate(() => [...document.querySelectorAll('.j-canvas')].map(x => x.width + 'x' + x.height));
    ok(c.length > 0 && c.every(x => x.split('x')[0] === x.split('x')[1]), '3x screen: jelly canvases square on ' + h + ' ' + [...new Set(c)]);
  }
  await ctx.close();
}

async function others(browser) {
  const { ctx, page, errs } = await newApp(browser, { time: '2026-12-23T09:00:00' });
  await page.goto(ORIGIN + '/'); await wait(page, 400);
  const rows = []; for (let i = 0; i < 40; i++) rows.push(mkDaily(new Date(Date.UTC(2026, 11, 22 - i)).toISOString().slice(0, 10), 9, { extra: full }));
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
  ok((await page.textContent('#qBody')).includes('21 ธันวาคม 2569') && await page.locator('.ex-card input').first().inputValue() === '7', 'part: jumps to extra step with saved answers');
  await page.goto(ORIGIN + '/#/home'); await page.locator('#homeCluster').waitFor(); await wait(page, 300);
  await openBell(page); await page.locator('[data-kind="wrong"] .al-go').click(); await page.locator('.opt').first().waitFor();
  ok((await page.textContent('#qBody')).includes('แก้ไขข้อมูล · วันที่ 2 ธันวาคม 2569'), 'wrong: older day opens for fixing');
  await answer(page, [1, 1, 1, 1, 1, 1, 1, 1, 1]); await page.locator('#exNext').click(); await page.waitForURL('**/#/result');
  const fx = await page.evaluate(() => DB.get('daily', '2026-12-02'));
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
  await Promise.all([run(backfillFlow), run(eightQ), run(others), run(retina)]);
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
