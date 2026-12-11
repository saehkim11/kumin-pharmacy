// 광고 효율 화면의 공통 기간·매체별 블록 구성을 모의 데이터로 확인한다(실제 DB·서버 함수는 쓰지 않는다).
// 실행: node tests/ad-view-ui.test.cjs   (화면 캡처가 필요하면 AD_SHOT_DIR=폴더)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const PORT = 4204;
const base = `http://127.0.0.1:${PORT}`;
async function waitServer() {
  for (let i = 0; i < 50; i++) {
    if (await new Promise((resolve) => http.get(base, (r) => { r.resume(); resolve(true); }).on('error', () => resolve(false)))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('테스트 서버를 시작하지 못했습니다.');
}

async function main() {
  const server = spawn(process.execPath, ['node_modules/http-server/bin/http-server', '-a', '127.0.0.1', '-p', String(PORT), '-c-1', '.'], { stdio: 'ignore' });
  let browser;
  try {
    await waitServer(); browser = await chromium.launch();
    for (const width of [1440, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = []; page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base);
      await page.evaluate(() => {
        const addDays = window.AdCore.addDays;
        const today = getLocalDate();
        const ads = []; const daangn = [];
        for (let i = 0; i <= 40; i++) {
          const d = addDays(today, -i);
          ads.push({ perf_date: d, platform: 'naver', campaign_name: '검색', ad_group_name: 'g', creative_or_keyword: '동물약국', target_region: '기타', time_slot: 'all', impressions: 1400, clicks: 2, spend: 300, inquiries: 0, calls: 0, directions: 0, coupon_uses: 0, conversions: 0, source_type: 'api' });
          for (const region of ['강동구', '하남시', '성남시']) ads.push({ perf_date: d, platform: 'daangn', campaign_name: '당근', ad_group_name: 'g', creative_or_keyword: '1765506157525343000', memo: 'A안', target_region: region, time_slot: 'all', impressions: 20, clicks: 1, spend: 100, inquiries: 0, calls: 0, directions: 0, coupon_uses: 0, conversions: 0, source_type: 'api' });
          ads.push({ perf_date: d, platform: 'daangn', campaign_name: '당근', ad_group_name: 'g', creative_or_keyword: '1796124748222141000', memo: 'B안', target_region: '강동구', time_slot: 'all', impressions: 20, clicks: 1, spend: 100, inquiries: 0, calls: 0, directions: 0, coupon_uses: 0, conversions: 0, source_type: 'api' });
          daangn.push({ perf_date: d, kind: 'keyword', label: i < 7 ? '새싹' : '오래된말', impressions: 10, clicks: 1, spend: 0 });
          for (let h = 9; h <= 20; h++) daangn.push({ perf_date: d, kind: 'hour', label: String(h), impressions: 3, clicks: 0, spend: 0 });
        }
        window.__naverCalls = [];
        currentProfile = { role: 'admin' }; currentUser = { id: 'test' };
        apiAll = async (path) => (path.startsWith('ad_performance') ? ads : path.startsWith('daangn_ad_detail') ? daangn : []);
        window.AdApi.checkNaverStatus = async () => ({ connected: true });
        window.AdApi.fetchNaverDetail = async (range) => {
          window.__naverCalls.push(`${range.from}~${range.to}`);
          return { connected: true, detail: { totals: { impressions: 1000, clicks: 3, spend: 400 }, ranks: { all: 3, pc: 3, mobile: 3 }, hours: [{ name: '9시~10시', impressions: 400, clicks: 1 }, { name: '10시~11시', impressions: 600, clicks: 2 }], devices: [{ name: '모바일', impressions: 700, clicks: 2 }, { name: 'PC', impressions: 300, clicks: 1 }], regions: [{ name: '서울특별시', impressions: 1000, clicks: 3 }], weekdays: [{ name: '월요일', impressions: 1000, clicks: 3 }] } };
        };
        window.AdApi.fetchGoogleDetail = async () => ({ connected: false, detail: null, message: '아직 연결되지 않았어요.' });
        document.querySelector('#adNav').hidden = false;
        window.AdView.start(); document.querySelector('#adNav').click();
      });
      const text = (sel) => page.locator(sel).innerText();
      const visible = (sel) => page.locator(sel).isVisible();
      const calls = () => page.evaluate(() => window.__naverCalls.slice());
      const noOverflow = async (label) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침: ${label}`);
      await page.locator('#adNaverBody .ad-kpi-card').first().waitFor();
      const todayIso = await page.evaluate(() => getLocalDate());
      const dayAgo = (n) => page.evaluate(([t, k]) => window.AdCore.addDays(t, k), [todayIso, -n]);

      // ---- 삭제된 것들이 화면에 없다 ----
      for (const id of ['#adNaverPeriod', '#adDaangnPeriod', '#adExperiments', '#adExperimentForm', '#adExpName']) assert.equal(await page.locator(id).count(), 0, `${id} 삭제`);
      assert.equal(await page.locator('#adFilterPlatform button[data-value="naver"]').innerText(), '네이버', '매체 칩 이름');
      assert.equal(await page.evaluate(() => document.body.innerText.includes('따로예요')), false, '"따로예요" 안내는 없다');

      // ---- 네이버: 공통 기간(기본 30일)을 그대로 따른다 ----
      assert.deepEqual(await calls(), [`${await dayAgo(29)}~${todayIso}`], '네이버 자세히 보기는 공통 기간(30일)으로 조회');
      assert.match(await text('#adKpi'), /광고비[\s\S]*클릭/);
      // 오늘 줄이 들어 있으니 "오늘"에도 숫자가 나온다
      await page.locator('#adFilterPeriod button[data-value="today"]').click();
      await page.waitForFunction(() => window.__naverCalls.length === 2);
      assert.equal((await calls())[1], `${todayIso}~${todayIso}`);
      assert.match(await text('#adKpi'), /1,400/, '오늘 노출이 보인다');
      await page.locator('#adFilterPeriod button[data-value="7d"]').click();
      await page.waitForFunction(() => window.__naverCalls.length === 3);
      assert.equal((await calls())[2], `${await dayAgo(6)}~${todayIso}`);
      // 같은 기간으로 되돌아와도(매체를 바꿨다 돌아와도) 다시 조회하지 않는다
      await page.locator('#adFilterPlatform button[data-value="daangn"]').click();
      await page.locator('#adFilterPlatform button[data-value="naver"]').click();
      await page.waitForTimeout(150);
      assert.equal((await calls()).length, 3, '같은 기간은 다시 조회하지 않는다');
      assert.equal(await visible('#adNaverDetail'), true);
      // 62일을 넘는 사용자 지정 기간은 조회하지 않고 쉬운 말로 알린다
      await page.locator('#adFilterPeriod button[data-value="custom"]').click();
      await page.locator('#adFrom').fill(await dayAgo(100)); await page.locator('#adTo').fill(todayIso);
      await page.waitForFunction(() => /62일까지만 볼 수 있어요/.test(document.querySelector('#adNaverSummary').textContent));
      assert.equal((await calls()).length, 3, '62일 초과는 서버를 부르지 않는다');
      assert.match(await text('#adNaverSummary'), /기간을 줄여 주세요/);
      assert.equal(await page.locator('#adNaverBody').innerText(), '');
      await page.locator('#adFrom').fill(await dayAgo(61));
      await page.waitForFunction(() => window.__naverCalls.length === 4);
      assert.equal((await calls())[3], `${await dayAgo(61)}~${todayIso}`, '62일 이내 사용자 지정은 그대로 조회');
      await page.locator('#adFilterPeriod button[data-value="30d"]').click();
      await page.waitForFunction(() => window.__naverCalls.length === 5);

      // ---- 네이버: 지역이 '기타'뿐이면 지역별 효율·추이의 지역 표가 없다. 가져오기 블록은 네이버에만. ----
      assert.equal(await visible('#adRegionBlock'), false, '네이버 기타만: 지역별 효율 숨김');
      assert.equal(await visible('#adEntry'), true, '가져오기는 네이버 화면에 보임');
      assert.match(await text('#adEntry'), /하루 3번 자동으로 저장/);
      await page.evaluate(() => { document.querySelector('#adTrendWrap').open = true; });
      await page.waitForTimeout(150);
      assert.equal(await page.locator('#adRegionTrend').count(), 0, '네이버 기타만: 지역 변화 표 없음');
      // 주의 필요는 요약 카드 바로 아래(구글 블록·지역 표보다 위)
      const order = await page.evaluate(() => [...document.querySelectorAll('#adEfficiency > *')].map((n) => n.id || n.className));
      assert.ok(order.indexOf('adInsightsSection') === order.indexOf('adLocalTotals') + 1, '주의 필요는 요약 카드 바로 아래');
      await noOverflow('네이버');
      if (process.env.AD_SHOT_DIR) await page.screenshot({ path: `${process.env.AD_SHOT_DIR}/view-naver-${width}.png`, fullPage: true });

      // ---- 당근 ----
      await page.locator('#adFilterPlatform button[data-value="daangn"]').click();
      assert.equal(await visible('#adEntry'), false, '당근에서는 가져오기 숨김');
      assert.equal(await visible('#adNaverDetail'), false);
      assert.equal(await visible('#adRegionBlock'), true, '당근 지역별 효율 유지');
      assert.equal(await page.locator('#adRegionTable tbody tr').count(), 3, '당근 지역 3개');
      assert.equal(await visible('#adMode'), false);
      // 당근 자세히 보기도 공통 기간을 따른다: 7일에는 "새싹"만, 30일에는 "오래된말"도 나온다
      await page.locator('#adFilterPeriod button[data-value="7d"]').click();
      let kw = await text('#adKeywordTable');
      assert.match(kw, /새싹/); assert.doesNotMatch(kw, /오래된말/);
      await page.locator('#adFilterPeriod button[data-value="30d"]').click();
      kw = await text('#adKeywordTable');
      assert.match(kw, /새싹/); assert.match(kw, /오래된말/);
      // 시간대 막대: 값이 있는 9~20시만(0인 앞·뒤 칸은 없다), 처음부터 보인다
      const hourLabels = await page.locator('#adDaangnHours .ad-bar-axis .ad-bar-label').allInnerTexts();
      assert.deepEqual([hourLabels[0], hourLabels[hourLabels.length - 1], hourLabels.length], ['9', '20', 12]);
      assert.equal(await page.locator('#adDaangnHours').evaluate((n) => n.scrollLeft), 0);
      // 문구 비교: 안내 한 줄, 같은 숫자를 구간 카드가 반복하지 않는다
      assert.match(await text('#adAbSection'), /기간과 상관없이 비교 시작일부터 어제까지예요/);
      assert.equal(await page.locator('#adLogPeriods .ad-log-period').count(), 0, '구간이 하나면 구간 카드는 없다');
      const abText = await text('#adAb');
      assert.match(abText, /하루 노출/); assert.match(abText, /클릭당 비용/);
      assert.doesNotMatch(await text('#adAbSection'), /비무작위/);
      await noOverflow('당근');
      if (process.env.AD_SHOT_DIR) await page.screenshot({ path: `${process.env.AD_SHOT_DIR}/view-daangn-${width}.png`, fullPage: true });
      // 390px: 숫자와 단위가 갈라지지 않는다
      const splits = await page.evaluate(() => [...document.querySelectorAll('.ad-ab-numbers dd, .ad-log-numbers dd')].filter((n) => n.getClientRects().length && n.getClientRects()[0].height > parseFloat(getComputedStyle(n).lineHeight || 40) * 1.6).length);
      assert.equal(splits, 0, '숫자+단위 줄바꿈 없음');

      // ---- 구글: 공통 기간을 그대로 쓰고, 가져오기·실험은 보이지 않는다 ----
      await page.locator('#adFilterPlatform button[data-value="google"]').click();
      await page.getByText('아직 연결되지 않았어요.').waitFor();
      assert.equal(await visible('#adEntry'), false);
      assert.equal(await visible('#adInsightsSection'), false);
      await noOverflow('구글');
      assert.deepEqual(errors, []);
      await page.close();
    }

    // ---- 지역이 기타뿐이어도 데이터가 없는 상태/네이버 미연결 문구 ----
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    await page.goto(base);
    await page.evaluate(() => {
      currentProfile = { role: 'admin' }; currentUser = { id: 'test' };
      apiAll = async () => [];
      window.AdApi.checkNaverStatus = async () => ({ connected: false });
      window.AdApi.fetchGoogleDetail = async () => ({ connected: false, detail: null, message: 'x' });
      document.querySelector('#adNav').hidden = false;
      window.AdView.start(); document.querySelector('#adNav').click();
    });
    await page.locator('#adMode').waitFor();
    assert.match(await page.locator('#adMode').innerText(), /네이버 광고 숫자가 아직 저장되어 있지 않아요[\s\S]*광고 데이터 가져오기/);
    await page.locator('#adFilterPlatform button[data-value="daangn"]').click();
    const mode = await page.locator('#adMode').innerText();
    assert.match(mode, /당근 광고 숫자는 매일 아침 자동으로 저장돼요/);
    assert.doesNotMatch(mode, /가져오기/, '당근에서는 가져오기 안내를 하지 않는다');
    await page.close();
    console.log('광고 효율 화면 공통 기간·매체별 구성 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); }
}
main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
