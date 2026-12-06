// 구글 광고 화면의 매체 전환과 표시 상태를 실제 계정 없이 확인한다.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const base = 'http://127.0.0.1:4203';
const reply = { connected: true, detail: { accountName: '구민동물약국', currencyCode: 'USD', timeZone: 'Asia/Seoul', rows: [{ date: '2026-12-01', campaign: '검색 광고', status: 'ENABLED', impressions: 100, clicks: 5, costMicros: 12500000, conversions: 1.5 }, { date: '2026-12-02', campaign: '검색 광고', status: 'ENABLED', impressions: 40, clicks: 0, costMicros: 0, conversions: 0 }], hours: [{ name: '9', impressions: 30, clicks: 2, costMicros: 5000000 }, { name: '21', impressions: 110, clicks: 3, costMicros: 7500000 }], weekdays: [{ name: 'MONDAY', impressions: 70, clicks: 3 }, { name: 'SUNDAY', impressions: 70, clicks: 2 }], devices: [{ name: 'MOBILE', impressions: 120, clicks: 5 }, { name: 'DESKTOP', impressions: 20, clicks: 0 }], keywords: [{ name: '동물약국', match: 'EXACT', impressions: 60, clicks: 4, costMicros: 9000000 }], searchTerms: [{ name: '강아지 약', impressions: 25, clicks: 1, costMicros: 2000000 }], failed: [] } };
async function waitServer() {
  for (let i = 0; i < 50; i++) {
    if (await new Promise((resolve) => http.get(base, (r) => { r.resume(); resolve(true); }).on('error', () => resolve(false)))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('테스트 서버를 시작하지 못했습니다.');
}
(async () => {
  const server = spawn(process.execPath, ['node_modules/http-server/bin/http-server', '-a', '127.0.0.1', '-p', '4203', '-c-1', '.'], { stdio: 'ignore' });
  let browser;
  try {
    await waitServer(); browser = await chromium.launch();
    for (const width of [1440, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = []; page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base);
      await page.evaluate(() => {
        currentProfile = { role: 'admin' }; currentUser = { id: 'test' };
        apiAll = async () => [];
        window.AdApi.checkNaverStatus = async () => ({ connected: false });
        window.AdApi.fetchGoogleDetail = async () => ({ connected: false, detail: null, message: '아직 연결되지 않았어요.' });
        document.querySelector('#adNav').hidden = false;
        window.AdView.start();
        document.querySelector('#adNav').click();
      });
      await page.locator('#adFilterPlatform button[data-value="google"]').click();
      await page.getByText('아직 연결되지 않았어요.').waitFor();
      assert.equal(await page.locator('#adGoogleKpi .ad-kpi-card').count(), 0);
      assert.equal(await page.locator('#adKpi').isVisible(), false);
      await page.evaluate((data) => { window.AdApi.fetchGoogleDetail = async () => data; }, reply);
      await page.locator('#adGoogleRetry').click();
      await page.getByText('12.5 USD', { exact: true }).first().waitFor();
      assert.match(await page.locator('#adGoogleKpi').innerText(), /140회/);
      assert.match(await page.locator('#adGoogleKpi').innerText(), /클릭당 광고비/);
      assert.match(await page.locator('#adGoogleBody').innerText(), /밤 9시대에 가장 많이 보였어요/);
      assert.equal(await page.locator('#adGoogleDays').count(), 1);
      assert.equal(await page.locator('#adGoogleHours').count(), 1);
      assert.equal(await page.locator('#adGoogleWeek').count(), 1);
      assert.match(await page.locator('#adGoogleBody').innerText(), /휴대폰[\s\S]*86%/);
      assert.match(await page.locator('#adGoogleKeywords').innerText(), /동물약국[\s\S]*일치/);
      assert.match(await page.locator('#adGoogleSearchTerms').innerText(), /강아지 약/);
      assert.equal(await page.locator('#adGoogleCampaigns tbody tr').count(), 1);
      assert.match(await page.locator('#adGoogleKpi').innerText(), /3\.6%/);
      assert.match(await page.locator('#adGoogleStatus').innerText(), /Asia\/Seoul/);
      assert.match(await page.locator('#adGoogleStatus').innerText(), /연결된 구글 계정: 구민동물약국/);
      assert.equal(await page.locator('#adGoogleTable tbody tr').count(), 2);
      assert.match(await page.locator('#adGoogleTable thead').innerText(), /현재 상태/);
      assert.match(await page.locator('#adGoogleTable tbody').innerText(), /사용 중/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침`);
      await page.evaluate((data) => { window.AdApi.fetchGoogleDetail = async () => ({ ...data, detail: { ...data.detail, truncated: true } }); }, reply);
      await page.locator('#adFilterPeriod button[data-value="7d"]').click();
      await page.getByText(/일부 실적의 합계/).waitFor();
      await page.evaluate((data) => { window.AdApi.fetchGoogleDetail = async () => ({ ...data, detail: { ...data.detail, hours: [], weekdays: [], devices: [], keywords: [], searchTerms: [], failed: ['hours', 'keywords'] } }); }, reply);
      await page.locator('#adFilterPeriod button[data-value="30d"]').click();
      await page.getByText('일부 값은 받지 못했어요: 시간대, 키워드').waitFor();
      assert.equal(await page.locator('#adGoogleHours').count(), 0);
      assert.equal(await page.locator('#adGoogleWeek').count(), 0);
      assert.match(await page.locator('#adGoogleKeywords').innerText(), /아직 기록이 없어요/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침(일부 없음)`);
      await page.evaluate(() => { window.AdApi.fetchGoogleDetail = async () => ({ connected: true, detail: { rows: [], accountName: '구민동물약국' } }); });
      await page.locator('#adGoogleRetry').click();
      await page.getByText('연결된 구글 계정: 구민동물약국. 선택한 기간에 광고 실적이 없어요.').waitFor();
      await page.evaluate(() => { window.AdApi.fetchGoogleDetail = async () => ({ connected: true, detail: null, message: '구글 광고를 불러오지 못했어요.' }); });
      await page.locator('#adGoogleRetry').click();
      await page.getByText('구글 광고를 불러오지 못했어요.').waitFor();
      await page.locator('#adFilterPlatform button[data-value="naver"]').click();
      assert.equal(await page.locator('#adGoogleDetail').isVisible(), false);
      assert.equal(await page.locator('#adKpi').isVisible(), true);
      await page.locator('#adFilterPlatform button[data-value="daangn"]').click();
      assert.equal(await page.locator('#adGoogleDetail').isVisible(), false);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('구글 광고 화면 모의 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
