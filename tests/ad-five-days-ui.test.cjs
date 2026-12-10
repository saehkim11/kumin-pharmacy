// 광고 효율 상단 "최근 5일 광고 노출(오늘 포함)" 표를 실제 계정 없이 확인한다. 실행: node tests/ad-five-days-ui.test.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const base = 'http://127.0.0.1:4208';
async function waitServer() {
  for (let i = 0; i < 50; i++) {
    if (await new Promise((resolve) => http.get(base, (r) => { r.resume(); resolve(true); }).on('error', () => resolve(false)))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('테스트 서버를 시작하지 못했습니다.');
}

(async () => {
  const server = spawn(process.execPath, ['node_modules/http-server/bin/http-server', '-a', '127.0.0.1', '-p', '4208', '-c-1', '.'], { stdio: 'ignore' });
  let browser;
  try {
    await waitServer(); browser = await chromium.launch();
    for (const width of [1440, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = []; page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base);
      await page.evaluate(() => {
        const today = getLocalDate(); const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
        const ads = [
          { platform: 'naver', perf_date: today, impressions: 1469, clicks: 1, spend: '143', campaign_name: 'N', ad_group_name: '', creative_or_keyword: '', target_region: '기타', time_slot: 'all', source_type: 'api' },
          { platform: 'daangn', perf_date: today, impressions: 52, clicks: 0, spend: '0', campaign_name: 'D', ad_group_name: '', creative_or_keyword: '1', target_region: '강동구', time_slot: 'all', source_type: 'api' },
          { platform: 'naver', perf_date: add(today, -1), impressions: 1419, clicks: 2, spend: '269', campaign_name: 'N', ad_group_name: '', creative_or_keyword: '', target_region: '기타', time_slot: 'all', source_type: 'api' }
        ];
        const google = [{ perf_date: today, campaign_id: '1', impressions: 450, clicks: 18, cost_micros: 1401000000, snapshot_at: today + 'T05:00:00Z' }, { perf_date: today, campaign_id: '1', impressions: 460, clicks: 19, cost_micros: 1500000000, snapshot_at: today + 'T13:00:00Z' }];
        window.__google = google;
        currentProfile = { role: 'admin' }; currentUser = { id: 'test' };
        apiAll = async (path) => (path.startsWith('ad_performance') ? ads : path.startsWith('ad_google_daily') ? google : []);
        window.AdApi.checkNaverStatus = async () => ({ connected: false });
        window.AdApi.fetchGoogleDetail = async () => ({ connected: false, detail: null, message: '아직 연결되지 않았어요.' });
        document.querySelector('#adNav').hidden = false; window.AdView.start(); document.querySelector('#adNav').click();
      });
      const box = page.locator('#adFiveDays');
      await box.locator('table').waitFor();
      // 기간과 매체 사이에 있다
      const order = await page.evaluate(() => { const kids = [...document.querySelector('.ad-filters').children].map((n) => n.className); return kids; });
      assert.deepEqual(order.slice(0, 3).map((c) => (c.includes('ad-five') ? 'five' : c.includes('ad-filter') ? 'filter' : c)), ['filter', 'five', 'filter']);
      assert.equal(await box.locator('tbody tr').count(), 5);
      assert.deepEqual(await box.locator('thead th').allInnerTexts(), ['날짜', '네이버', '당근', '구글']);
      const todayRow = await box.locator('tbody tr.is-today').innerText();
      assert.match(todayRow, /오늘/); assert.match(todayRow, /1,469회/); assert.match(todayRow, /1,469회[\s\S]*클릭 1회[\s\S]*143원/);
      assert.match(todayRow, /52회/); assert.match(todayRow, /460회[\s\S]*클릭 19회[\s\S]*1,500원/, '구글은 가장 최근 저장본');
      assert.doesNotMatch(todayRow, /450회/);
      const text = await box.innerText();
      assert.doesNotMatch(text, /합계/);
      assert.ok((text.match(/—/g) || []).length >= 6, '값이 없는 칸은 0이 아니라 —');
      // 매체·기간을 바꿔도 같은 표가 유지된다
      for (const name of ['당근', '구글', '네이버 검색광고']) { await page.locator('#adFilterPlatform button', { hasText: name }).click(); assert.equal(await box.locator('tbody tr').count(), 5); }
      const wide = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((n) => n.getBoundingClientRect().right > innerWidth + 1 && n.offsetParent).slice(0, 6).map((n) => n.tagName + '.' + n.className + '#' + n.id + ' ' + Math.round(n.getBoundingClientRect().right)));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, width + 'px 가로 넘침: ' + JSON.stringify(wide));
      if (process.env.AD_SHOT_DIR) await page.screenshot({ path: process.env.AD_SHOT_DIR + '/five-days-' + width + '.png' });
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('최근 5일 광고 노출 표 모의 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
