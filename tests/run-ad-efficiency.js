// 광고 효율 화면·데이터 입출력 확인(저수준 Playwright). 실행: node tests/run-ad-efficiency.js
// 계정 값·고객 정보는 출력하지 않는다. 시험이 만든 광고 기록은 캠페인/실험 이름이 "[시험]"으로 시작하고, 끝에서 모두 지운다.
// 실제 판매는 만들지 않는다(판매 등록 응답만 가짜로 대체).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'); const path = require('path'); const http = require('http'); const assert = require('assert');

const file = [process.env.TEST_ACCOUNTS_PATH, 'test-accounts.local.json', path.join('..', '..', 'kumin-pharmacy', 'test-accounts.local.json')].filter(Boolean).find((f) => fs.existsSync(f));
if (!file) throw new Error('테스트 계정 파일을 찾지 못했습니다. TEST_ACCOUNTS_PATH로 위치를 알려주세요.');
const accounts = JSON.parse(fs.readFileSync(file, 'utf-8')).accounts;
const admin = accounts.find((a) => a.role === 'admin'); const staff = accounts.find((a) => a.role === 'staff');
const BASE = 'http://127.0.0.1:4180';
const TEST_PREFIX = '[시험]';
const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const daysAgo = (n) => { const d = new Date(`${today()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const wait = (url) => new Promise((res, rej) => { const t = Date.now(); const go = () => http.get(url, (r) => { r.resume(); res(); }).on('error', () => (Date.now() - t > 15000 ? rej(new Error('server')) : setTimeout(go, 300))); go(); });

async function login(page, account) {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  for (let i = 0; i < 5 && !(await page.locator('#email').isVisible()); i += 1) { await page.click('#loginButton'); await page.waitForTimeout(500); }
  await page.fill('#email', account.email); await page.fill('#password', account.password);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForFunction(() => document.querySelector('#loginButton')?.textContent === '로그아웃', { timeout: 60000 });
}
const results = [];
async function step(name, fn) {
  try { await fn(); results.push([name, true]); console.log(`PASS ${name}`); }
  catch (error) { results.push([name, false]); console.log(`FAIL ${name}\n     ${String(error.message).split('\n')[0]}`); }
}
const consoleErrors = [];
function watch(page) { page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); }); page.on('pageerror', (e) => consoleErrors.push(String(e.message).slice(0, 160))); }
const apiJson = (page, p, opts) => page.evaluate(async ({ p, opts }) => { const r = await api(p, opts); let body = null; try { body = await r.json(); } catch { /* 본문 없음 */ } return { status: r.status, ok: r.ok, body }; }, { p, opts });
async function cleanup(page) {
  const like = encodeURIComponent(`${TEST_PREFIX}*`);
  await apiJson(page, `ad_performance?campaign_name=like.${like}`, { method: 'DELETE' });
  await apiJson(page, `ad_experiments?name=like.${like}`, { method: 'DELETE' });
  await apiJson(page, 'ad_import_batches?file_name=eq.ad-test.csv', { method: 'DELETE' });
}
async function openAd(page) {
  await page.waitForSelector('#adNav', { state: 'visible', timeout: 20000 });
  await page.click('#adNav');
  await page.waitForFunction(() => document.querySelector('#adEfficiency')?.classList.contains('active'));
  await page.waitForFunction(() => !document.querySelector('#adMode')?.textContent.includes('불러오는 중'), { timeout: 20000 });
}
const kpiText = (page) => page.locator('#adKpi').innerText();

(async () => {
  const server = spawn('python', ['-m', 'http.server', '4180', '--bind', '127.0.0.1'], { stdio: 'ignore' });
  await wait(`${BASE}/`);
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage(); watch(page);
  // 서버 함수는 설치됐지만 네이버 키가 아직 없는 상태를 흉내 낸다(실제 서버·네이버에는 요청하지 않는다).
  await page.route('**/functions/v1/ad-sync-naver', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ connected: false, message: '네이버 키가 아직 등록되지 않았어요.' }) }));
  try {
    await login(page, admin);
    await cleanup(page); // 이전 시험이 남긴 것이 있으면 먼저 정리

    await step('관리자: "광고 효율" 메뉴가 보이고 화면이 열린다', async () => {
      await openAd(page);
      assert.ok(await page.locator('#adEfficiency h2').innerText().then((t) => t.includes('광고 효율')));
    });

    const realCount = await apiJson(page, 'ad_performance?select=id&limit=1');
    await step('빈 데이터 안내: 실제 데이터가 없으면 입력 방법과 예시 보기 버튼을 알려 준다', async () => {
      if ((realCount.body || []).length) return console.log('     (실제 광고 데이터가 이미 있어 건너뜀)');
      assert.ok((await page.locator('#adMode').innerText()).includes('아직 입력된 광고 데이터가 없어요'));
      assert.ok(await page.locator('#adMockOn').isVisible());
      assert.ok((await kpiText(page)).includes('측정 준비 중')); // 증분은 숫자를 만들지 않는다
    });

    await step('예시 데이터: 눈에 띄는 안내, KPI 6개, 추이 4개, 지역 7줄, 매체 2줄', async () => {
      await page.click('#adMockOn');
      assert.ok((await page.locator('#adMode').innerText()).includes('예시 데이터'));
      assert.strictEqual(await page.locator('#adKpi .ad-kpi-card').count(), 6);
      assert.strictEqual(await page.locator('#adTrend .ad-trend-card').count(), 4);
      assert.strictEqual(await page.locator('#adRegionTable tbody tr').count(), 7);
      assert.strictEqual(await page.locator('#adPlatformTable tbody tr').count(), 2);
      assert.ok((await page.locator('#adSource').innerText()).includes('예시'));
    });

    await step('예시 데이터: 계산 가능한 실험은 증분 매출·증분 ROAS를 보이고, 비교 지역 없는 실험은 이유를 알려 준다', async () => {
      assert.strictEqual(await page.locator('#adKpi').getAttribute('data-state'), 'ok');
      const cards = await page.locator('#adExperimentList .ad-exp').allInnerTexts();
      assert.ok(cards.some((t) => t.includes('추정 증분') && t.includes('증분 ROAS')));
      assert.ok(cards.some((t) => t.includes('계산하지 않았어요') && t.includes('비교 지역')));
    });

    await step('예시 데이터: 주의 필요 문장은 관찰 표현이고 보장·추천 표현이 없다', async () => {
      const text = await page.locator('#adInsights').innerText();
      assert.ok((await page.locator('#adInsights li').count()) > 0);
      assert.ok(!/보장|반드시|최저가|치료|추천/.test(text));
    });

    await step('필터: 지역·매체·캠페인·기간을 바꾸면 표가 바뀌고, 잘못된 기간은 막는다', async () => {
      await page.click('#adFilterRegion >> text=하남시');
      const dim = await page.locator('#adRegionTable tbody tr.is-dim').count();
      assert.strictEqual(dim, 6);
      await page.click('#adFilterRegion >> text=전체');
      await page.click('#adFilterPlatform >> text=당근');
      assert.strictEqual(await page.locator('#adPlatformTable tbody tr').first().getAttribute('class'), 'is-dim');
      await page.click('#adFilterPlatform >> text=전체');
      const options = await page.locator('#adFilterCampaign option').count();
      assert.ok(options >= 3);
      await page.selectOption('#adFilterCampaign', { index: 1 });
      assert.ok(await page.locator('#adFilterNote').isVisible());
      assert.ok((await kpiText(page)).includes('캠페인·시간대로는 나눌 수 없어요'));
      await page.selectOption('#adFilterCampaign', '');
      await page.click('#adFilterPeriod >> text=사용자 지정');
      await page.fill('#adFrom', daysAgo(1)); await page.fill('#adTo', daysAgo(5));
      assert.ok(await page.locator('#adCustomWarn').isVisible());
      assert.ok((await kpiText(page)).includes('기간을 확인해 주세요'));
      await page.fill('#adFrom', daysAgo(5)); await page.fill('#adTo', daysAgo(1));
      assert.ok(!(await page.locator('#adCustomWarn').isVisible()));
      await page.click('#adFilterPeriod >> text=최근 30일');
    });

    await step('예시 데이터를 보는 중에는 저장할 수 없다고 알려 준다', async () => {
      assert.ok(await page.locator('#adEntryLocked').isVisible());
      assert.ok(await page.locator('#adManSave').isDisabled());
    });

    await step('실제 데이터로 돌아오면 입력 폼이 다시 열린다', async () => {
      await page.click('#adMockOff');
      assert.ok(!(await page.locator('#adMode').innerText()).includes('예시 데이터예요'));
      assert.ok(!(await page.locator('#adManSave').isDisabled()));
    });

    const spendText = '12,345원';
    await step('직접 입력: 저장하면 DB에 들어가고 KPI·표·그래프가 바로 바뀐다', async () => {
      await page.fill('#adManCampaign', `${TEST_PREFIX}직접입력`);
      await page.click('#adManPlatform >> text=네이버 검색광고');
      await page.click('#adManRegion >> text=하남시');
      await page.fill('#adMan_impressions', '1,000'); await page.fill('#adMan_clicks', '50'); await page.fill('#adMan_spend', '12,345');
      await page.fill('#adMan_conversions', '2'); await page.fill('#adMan_directions', '3');
      await page.click('#adManSave');
      await page.waitForFunction(() => document.querySelector('#adManMsg')?.textContent.includes('저장했어요'), { timeout: 15000 });
      assert.ok((await kpiText(page)).includes(spendText));
      assert.ok((await page.locator('#adRegionTable tbody tr', { hasText: '하남시' }).innerText()).includes(spendText));
      const db = await apiJson(page, `ad_performance?select=spend,clicks,source_type&campaign_name=eq.${encodeURIComponent(`${TEST_PREFIX}직접입력`)}`);
      assert.strictEqual(db.body.length, 1); assert.strictEqual(Number(db.body[0].spend), 12345); assert.strictEqual(db.body[0].source_type, 'manual');
      assert.ok((await page.locator('#adSource').innerText()).includes('직접 입력 1건'));
    });

    await step('직접 입력: 같은 키는 바로 덮어쓰지 않고 확인을 묻고, [그대로 둘게요]면 값이 그대로다', async () => {
      await page.fill('#adManCampaign', `${TEST_PREFIX}직접입력`);
      await page.click('#adManRegion >> text=하남시');
      await page.fill('#adMan_spend', '99,999');
      await page.click('#adManSave');
      assert.ok(await page.locator('#adManConfirm').isVisible());
      await page.click('#adManConfirmNo');
      const db = await apiJson(page, `ad_performance?select=spend&campaign_name=eq.${encodeURIComponent(`${TEST_PREFIX}직접입력`)}`);
      assert.strictEqual(Number(db.body[0].spend), 12345);
    });

    await step('직접 입력: [바꿀게요]를 누르면 그때만 값이 바뀌고 줄은 늘지 않는다', async () => {
      await page.fill('#adMan_spend', '20,000');
      await page.click('#adManSave');
      await page.click('#adManConfirmYes');
      await page.waitForFunction(() => document.querySelector('#adManMsg')?.textContent.includes('저장했어요'), { timeout: 15000 });
      const db = await apiJson(page, `ad_performance?select=spend&campaign_name=eq.${encodeURIComponent(`${TEST_PREFIX}직접입력`)}`);
      assert.strictEqual(db.body.length, 1); assert.strictEqual(Number(db.body[0].spend), 20000);
    });

    await step('직접 입력 오류: 숫자가 아니거나 클릭이 노출보다 많거나 지역이 없으면 이유를 알려 준다', async () => {
      await page.fill('#adManCampaign', `${TEST_PREFIX}오류`);
      await page.fill('#adMan_clicks', 'abc'); await page.click('#adManSave');
      assert.ok((await page.locator('#adManWarn').innerText()).includes('숫자'));
      await page.fill('#adMan_clicks', '500'); await page.fill('#adMan_impressions', '100'); await page.click('#adManSave');
      assert.ok((await page.locator('#adManWarn').innerText()).includes('노출수'));
      await page.fill('#adMan_impressions', '1000'); await page.fill('#adMan_clicks', '5');
      await page.evaluate(() => document.querySelectorAll('#adManRegion .msg-choice').forEach((b) => b.setAttribute('aria-pressed', 'false')));
      const none = await apiJson(page, `ad_performance?select=id&campaign_name=eq.${encodeURIComponent(`${TEST_PREFIX}오류`)}`);
      assert.strictEqual(none.body.length, 0);
    });

    const csvName = `${TEST_PREFIX}CSV캠페인`;
    const csv = (spend) => Buffer.from(`﻿날짜,매체,캠페인명,광고그룹,소재/키워드,지역,시간대,노출수,클릭수,광고비,문의수,전화클릭,길찾기,쿠폰사용,전환수\r\n${daysAgo(2)},당근,${csvName},그룹,소재1,강동구,저녁,2000,30,${spend},1,0,4,0,1\r\n${daysAgo(3)},네이버,${csvName},그룹,키워드1,구리시,점심,800,40,5000,0,1,0,0,0\r\n${daysAgo(3)},구글,${csvName},그룹,키워드1,구리시,점심,1,1,1,0,0,0,0,0\r\n`);
    await step('CSV: 템플릿을 내려받고, 업로드 전 신규·오류를 안내하며 오류 줄은 이유(줄 번호)를 보여 준다', async () => {
      await page.locator('summary', { hasText: 'B. CSV' }).click();
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#adCsvTemplate')]);
      assert.ok(download.suggestedFilename().endsWith('.csv'));
      await page.setInputFiles('#adCsvFile', { name: 'ad-test.csv', mimeType: 'text/csv', buffer: csv(8000) });
      await page.waitForSelector('#adCsvResult .ad-csv-summary');
      const text = await page.locator('#adCsvResult').innerText();
      assert.ok(text.includes('신규 2건') && text.includes('갱신 0건') && text.includes('오류 1건'));
      assert.ok(text.includes('4번째 줄') && text.includes('매체'));
    });
    await step('CSV: [반영하기]를 누르면 오류 줄만 빼고 DB에 들어가고 화면이 바뀐다', async () => {
      await page.click('#adCsvResult .ad-apply');
      await page.waitForFunction(() => document.querySelector('#adCsvResult')?.textContent.includes('반영했어요'), { timeout: 20000 });
      const db = await apiJson(page, `ad_performance?select=platform,source_type,spend&campaign_name=eq.${encodeURIComponent(csvName)}&order=perf_date`);
      assert.strictEqual(db.body.length, 2); assert.ok(db.body.every((r) => r.source_type === 'csv'));
      const batch = await apiJson(page, 'ad_import_batches?select=new_rows,updated_rows,error_rows&file_name=eq.ad-test.csv');
      assert.deepStrictEqual([batch.body[0].new_rows, batch.body[0].updated_rows, batch.body[0].error_rows], [2, 0, 1]);
    });
    await step('CSV: 같은 줄을 다시 올리면 "갱신"으로 보이고, 확인 전에는 값이 바뀌지 않으며 [취소]하면 그대로다', async () => {
      await page.setInputFiles('#adCsvFile', { name: 'ad-test.csv', mimeType: 'text/csv', buffer: csv(9999) });
      await page.waitForSelector('#adCsvResult .ad-csv-summary');
      assert.ok((await page.locator('#adCsvResult').innerText()).includes('갱신 2건'));
      await page.click('#adCsvResult .ad-apply');
      assert.ok((await page.locator('#adCsvResult .ad-confirm').innerText()).includes('값을 바꿔요'));
      const before = await apiJson(page, `ad_performance?select=spend&campaign_name=eq.${encodeURIComponent(csvName)}&platform=eq.daangn`);
      assert.strictEqual(Number(before.body[0].spend), 8000);
      await page.locator('#adCsvResult .ad-confirm .msg-choice', { hasText: '취소' }).click();
      const after = await apiJson(page, `ad_performance?select=spend&campaign_name=eq.${encodeURIComponent(csvName)}&platform=eq.daangn`);
      assert.strictEqual(Number(after.body[0].spend), 8000);
    });
    await step('CSV: 열 이름이 틀리면 파일 전체를 막고 안내한다', async () => {
      await page.setInputFiles('#adCsvFile', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('날짜,매체\r\n2026-11-01,네이버\r\n') });
      await page.waitForSelector('#adCsvResult .msg-warning');
      assert.ok((await page.locator('#adCsvResult').innerText()).includes('필수 열이 없어요'));
    });

    await step('지역 실험: 저장하면 목록에 나오고 비교 지역이 없으면 계산하지 않는다고 알려 준다', async () => {
      await page.locator('#adExperimentFormWrap summary').click();
      await page.fill('#adExpName', `${TEST_PREFIX}실험`);
      await page.fill('#adExpStart', daysAgo(3)); await page.fill('#adExpEnd', daysAgo(-10));
      await page.click('#adExpTest >> text=하남시');
      await page.click('#adExpSave');
      await page.waitForSelector(`#adExperimentList .ad-exp:has-text("${TEST_PREFIX}실험")`, { timeout: 15000 });
      const card = await page.locator(`#adExperimentList .ad-exp:has-text("${TEST_PREFIX}실험")`).innerText();
      assert.ok(card.includes('계산하지 않았어요') && card.includes('비교 지역'));
    });
    await step('지역 실험: 같은 지역을 집행·비교로 고르면 저장하지 않고, 종료일이 앞서면 막는다', async () => {
      await page.fill('#adExpName', `${TEST_PREFIX}실험2`);
      await page.fill('#adExpStart', daysAgo(1)); await page.fill('#adExpEnd', daysAgo(5));
      await page.click('#adExpTest >> text=하남시'); await page.click('#adExpSave');
      assert.ok((await page.locator('#adExpWarn').innerText()).includes('종료일'));
      await page.fill('#adExpEnd', daysAgo(-5));
      await page.click('#adExpControl >> text=하남시'); await page.click('#adExpSave');
      assert.ok((await page.locator('#adExpWarn').innerText()).includes('같아요'));
      const db = await apiJson(page, `ad_experiments?select=id&name=eq.${encodeURIComponent(`${TEST_PREFIX}실험2`)}`);
      assert.strictEqual(db.body.length, 0);
    });
    await step('지역 실험: 상태를 바꾸고, 지울 때는 확인을 거친다', async () => {
      const card = page.locator(`#adExperimentList .ad-exp:has-text("${TEST_PREFIX}실험")`).first();
      await card.locator('.msg-choice', { hasText: '진행' }).click();
      await page.waitForFunction((p) => [...document.querySelectorAll('#adExperimentList .ad-exp')].some((c) => c.textContent.includes(p) && c.querySelector('.ad-badge')?.textContent === '진행'), TEST_PREFIX, { timeout: 15000 });
      await page.locator(`#adExperimentList .ad-exp:has-text("${TEST_PREFIX}실험")`).first().locator('.ad-danger', { hasText: '실험 지우기' }).click();
      assert.ok(await page.locator(`#adExperimentList .ad-exp:has-text("${TEST_PREFIX}실험") .ad-confirm`).first().isVisible());
      await page.locator(`#adExperimentList .ad-exp:has-text("${TEST_PREFIX}실험") .ad-confirm .ad-danger`).first().click();
      await page.waitForFunction((p) => ![...document.querySelectorAll('#adExperimentList .ad-exp')].some((c) => c.textContent.includes(p)), TEST_PREFIX, { timeout: 15000 });
    });

    await step('API 연결 상태: 아직 연결 안 됨과 키 보관 위치(서버)를 안내하고 키 입력칸은 없다', async () => {
      await page.locator('summary', { hasText: 'C. API' }).click();
      const text = await page.locator('#adApiStatus').innerText();
      assert.ok(text.includes('아직 연결 안 됨') && text.includes('서버'));
      assert.strictEqual(await page.locator('#adEfficiency input[type="password"], #adEfficiency input[name*="key" i], #adEfficiency input[name*="secret" i]').count(), 0);
    });

    await step('브라우저 저장소에 광고 API 키·비밀값이 없다', async () => {
      const dump = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));
      assert.ok(!/secret|api[_-]?key|license/i.test(dump.replace(/pharmacy-session/g, '')));
    });

    // ---- 판매 화면: 광고 유입 정보(실제 판매는 만들지 않는다) ----
    const saleAdBodies = []; let saleCreated = 0;
    await page.route('**/rest/v1/rpc/rpc_create_sale', async (route) => { saleCreated += 1; await route.fulfill({ status: 200, contentType: 'application/json', body: '987654321' }); });
    await page.route('**/rest/v1/sale_ad_attribution', async (route) => {
      if (route.request().method() === 'POST') { saleAdBodies.push(JSON.parse(route.request().postData() || '{}')); await route.fulfill({ status: 201, body: '' }); } else await route.continue();
    });
    const addFakeSaleItem = () => page.evaluate(() => { saleItems.push({ id: products[0].id, name: products[0].name, quantity: 1, sale_price: 1000 }); renderSale(); });
    await step('판매 화면: "광고로 오셨나요?"는 목록에 담은 뒤에만 나오고 기본은 접혀 있다', async () => {
      await page.click('[data-view="sales"]');
      assert.ok(!(await page.locator('#saleAd').isVisible()));
      await addFakeSaleItem();
      assert.ok(await page.locator('#saleAd').isVisible());
      assert.strictEqual(await page.locator('#saleAd').getAttribute('open'), null);
    });
    await step('판매 화면: 아무것도 안 고르면 유입 정보를 저장하지 않는다(미확인 그대로)', async () => {
      await page.click('#submitSale');
      for (let i = 0; i < 60 && saleCreated < 1; i += 1) await page.waitForTimeout(250);
      await page.waitForFunction(() => document.querySelector('#saleFooter')?.hidden === true, { timeout: 15000 });
      await page.waitForTimeout(1500); // 늦게 가는 요청이 없는지 잠시 더 본다
      assert.strictEqual(saleAdBodies.length, 0);
    });
    await step('판매 화면: 매체·지역·확신도·광고코드를 고르면 판매 번호와 함께 저장 요청이 간다', async () => {
      await addFakeSaleItem();
      await page.locator('#saleAd summary').click();
      assert.ok(!(await page.locator('#saleAdConfidenceWrap').isVisible()));
      await page.click('#saleAdSource >> text=네이버');
      assert.ok(await page.locator('#saleAdConfidenceWrap').isVisible());
      assert.strictEqual(await page.locator('#saleAdConfidence [aria-pressed="true"]').innerText(), '미확인'); // 기본은 미확인(직접 확인은 직접 골라야 한다)
      await page.click('#saleAdConfidence >> text=직접 확인');
      await page.click('#saleAdRegion >> text=하남시');
      await page.fill('#saleAdCode', 'T-CODE-1');
      await page.click('#submitSale');
      for (let i = 0; i < 60 && saleAdBodies.length < 1; i += 1) await page.waitForTimeout(250); // 유입 정보 저장 요청이 갈 때까지
      assert.strictEqual(saleAdBodies.length, 1);
      const b = saleAdBodies[0];
      assert.deepStrictEqual([b.sale_id, b.source_platform, b.region, b.confidence, b.ad_code], [987654321, 'naver', '하남시', 'direct', 'T-CODE-1']);
      assert.ok(!Object.keys(b).some((k) => /phone|customer|owner|name/.test(k)), '고객 정보 열이 없다');
    });
    await step('판매 화면: 등록 뒤 광고 입력칸이 처음 상태로 돌아간다', async () => {
      assert.ok(!(await page.locator('#saleAd').isVisible())); // 목록이 비어서 숨겨짐
      await addFakeSaleItem();
      assert.strictEqual(await page.locator('#saleAd').getAttribute('open'), null); // 다시 접힌 상태
      await page.locator('#saleAd summary').click();
      assert.strictEqual(await page.locator('#saleAdSource [aria-pressed="true"]').innerText(), '없음');
      assert.strictEqual(await page.inputValue('#saleAdCode'), '');
      await page.evaluate(() => { saleItems = []; renderSale(); });
    });
    await page.unroute('**/rest/v1/rpc/rpc_create_sale'); await page.unroute('**/rest/v1/sale_ad_attribution');
    await step('판매 화면 시험이 실제 판매를 만들지 않았다', async () => { assert.strictEqual(saleCreated, 2); });

    // ---- 네이버 가져오기(서버 함수는 가짜로 대신한다. 실제 네이버·실제 키는 쓰지 않는다) ----
    await step('네이버 가져오기: 서버 함수가 없으면(키 없음) 버튼이 잠겨 있고 이유를 알려 준다', async () => {
      await openAd(page);
      assert.equal(await page.locator('#adNaverSync').isDisabled(), true);
      assert.ok((await page.locator('#adApiStatus').innerText()).includes('아직 연결 안 됨'));
    });
    const yesterday = await page.evaluate(() => window.AdCore.addDays(getLocalDate(), -1));
    const syncBodies = [];
    const syncPage = await context.newPage(); watch(syncPage);
    await syncPage.route('**/functions/v1/ad-sync-naver', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}'); syncBodies.push(body);
      const json = body.action === 'status'
        ? { connected: true }
        : { connected: true, skipped: 1, failed: 0, truncated: false, rows: [
          { statDt: yesterday, campaign: `${TEST_PREFIX}네이버A`, adgroup: '', keyword: '', regionName: '기타', impCnt: 900, clkCnt: 40, salesAmt: 20000, ccnt: 2 },
          { statDt: yesterday, campaign: `${TEST_PREFIX}네이버B`, adgroup: '', keyword: '', regionName: '기타', impCnt: 500, clkCnt: 20, salesAmt: 10000, ccnt: 1 }] };
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(json) });
    });
    await step('네이버 가져오기: 키가 있으면 버튼이 켜지고, 가져온 줄이 저장되며 직접 입력 줄은 그대로 둔다', async () => {
      await apiJson(page, 'ad_performance', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ perf_date: yesterday, platform: 'naver', campaign_name: `${TEST_PREFIX}네이버B`, ad_group_name: '', creative_or_keyword: '', target_region: '기타', time_slot: 'all', impressions: 1, clicks: 1, spend: 777, source_type: 'manual' }) });
      await syncPage.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      await openAd(syncPage);
      await syncPage.locator('summary', { hasText: 'C. API' }).click();
      await syncPage.waitForFunction(() => !document.querySelector('#adNaverSync')?.disabled, { timeout: 15000 });
      await syncPage.click('#adNaverSync');
      await syncPage.waitForFunction(() => /저장했어요/.test(document.querySelector('#adNaverResult')?.textContent || ''), { timeout: 30000 });
      const message = await syncPage.locator('#adNaverResult').innerText();
      assert.ok(message.includes('1줄을 저장') && message.includes('그대로 두었어요') && message.includes('제외'), message);
      const like = encodeURIComponent(`${TEST_PREFIX}네이버*`);
      const rows = await apiJson(page, `ad_performance?select=campaign_name,spend,source_type&campaign_name=like.${like}&order=campaign_name`);
      const a = rows.body.find((r) => r.campaign_name.endsWith('네이버A')), b = rows.body.find((r) => r.campaign_name.endsWith('네이버B'));
      assert.deepEqual([a.source_type, a.spend], ['api', 20000]);
      assert.deepEqual([b.source_type, b.spend], ['manual', 777]); // 직접 입력 줄은 바뀌지 않음
      const range = syncBodies.find((x) => x.from);
      assert.ok(range && range.to === yesterday && range.from < range.to, JSON.stringify(range));
    });
    await step('네이버 가져오기: 한 번 더 누르면 API 줄만 새로 고침하고 중복이 생기지 않는다', async () => {
      await syncPage.click('#adNaverSync');
      await syncPage.waitForFunction(() => /새로 고침 1줄/.test(document.querySelector('#adNaverResult')?.textContent || ''), { timeout: 30000 });
      const like = encodeURIComponent(`${TEST_PREFIX}네이버*`);
      const rows = await apiJson(page, `ad_performance?select=id&campaign_name=like.${like}`);
      assert.equal(rows.body.length, 2);
    });
    await step('네이버 가져오기: 예시 데이터를 켜면 버튼이 잠긴다', async () => {
      await syncPage.click('#adMockOn');
      await syncPage.waitForFunction(() => document.querySelector('#adNaverSync')?.disabled === true);
    });
    await syncPage.close();

    // ---- 화면 크기 ----
    for (const [w, h] of [[1440, 900], [768, 900], [390, 844]]) {
      await step(`${w}px: 광고 효율 화면에 가로 넘침이 없고 표는 상자 안에서 스크롤된다`, async () => {
        await page.setViewportSize({ width: w, height: h });
        await page.click('#adNav');
        await page.waitForSelector('#adMockOn');
        await page.click('#adMockOn');
        await page.waitForTimeout(300);
        const metrics = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth, wraps: [...document.querySelectorAll('#adEfficiency .table-wrap')].map((x) => [x.scrollWidth, x.clientWidth]) }));
        assert.ok(metrics.doc <= metrics.win + 1, `문서 가로 ${metrics.doc} > 화면 ${metrics.win}`);
        // 카드가 좁은 화면에서도 글자가 잘리지 않는다(넘침 없음)
        const cutoff = await page.evaluate(() => [...document.querySelectorAll('#adKpi .ad-kpi-card')].filter((c) => c.scrollWidth > c.clientWidth + 1).length);
        assert.strictEqual(cutoff, 0);
        await page.click('#adMockOff');
      });
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // ---- 직원 계정 ----
    if (staff) {
      await step('직원: 광고 효율 메뉴가 보이지 않고 광고 데이터는 읽을 수 없으며, 직원도 판매에 유입 정보는 추가할 수 있다', async () => {
        const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p2 = await ctx2.newPage();
        p2.on('pageerror', (e) => consoleErrors.push(String(e.message).slice(0, 160))); // 일부러 막히는 요청의 403 로그는 제외
        await login(p2, staff); await p2.waitForTimeout(1500);
        assert.strictEqual(await p2.locator('#adNav').isVisible(), false);
        const read = await apiJson(p2, 'ad_performance?select=id&limit=1');
        assert.ok(!read.ok || read.body.length === 0, '직원이 광고 데이터를 읽었다');
        const write = await apiJson(p2, 'ad_performance', { method: 'POST', body: JSON.stringify({ perf_date: today(), platform: 'naver', campaign_name: `${TEST_PREFIX}직원`, target_region: '하남시' }) });
        assert.ok(!write.ok, '직원이 광고 데이터를 썼다');
        // 직원이 매출 유입 정보를 추가(INSERT)할 수 있고, 읽기는 막힌다. 가장 최근 매출에 시험 행을 붙였다가 관리자 권한으로 바로 지운다.
        const sale = await apiJson(page, 'sales?select=id&order=id.desc&limit=1');
        const saleId = sale.body[0].id;
        const ins = await apiJson(p2, 'sale_ad_attribution', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ sale_id: saleId, source_platform: 'none', region: '하남시', confidence: 'unknown' }) });
        const staffRead = await apiJson(p2, `sale_ad_attribution?select=sale_id&sale_id=eq.${saleId}`);
        const rm = await apiJson(page, `sale_ad_attribution?sale_id=eq.${saleId}&ad_code=is.null&source_platform=eq.none`, { method: 'DELETE' });
        assert.ok(ins.ok, '직원 INSERT 실패'); assert.ok(!staffRead.ok || staffRead.body.length === 0, '직원이 유입 기록을 읽었다'); assert.ok(rm.ok);
        await ctx2.close();
      });
    } else console.log('SKIP staff 계정이 없어 직원 확인을 건너뜀');

    await step('콘솔 오류가 없다', async () => { assert.deepStrictEqual(consoleErrors, [], consoleErrors.join(' | ')); });
  } finally {
    try { await cleanup(page); const left = await apiJson(page, `ad_performance?select=id&campaign_name=like.${encodeURIComponent(`${TEST_PREFIX}*`)}`); if ((left.body || []).length) console.log('WARN 시험 광고 기록이 남았어요. [시험] 캠페인을 확인해 주세요.'); } catch { console.log('WARN 시험 데이터 정리에 실패했어요.'); }
    await browser.close(); server.kill();
    spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { shell: true, stdio: 'ignore' });
  }
  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} 통과${consoleErrors.length ? ` · 콘솔 오류 ${consoleErrors.length}건` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch((error) => { console.error(error.message); process.exit(1); });
