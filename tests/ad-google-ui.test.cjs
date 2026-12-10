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

const GEO = ['9196331', '9195713', '9197620', '9197309', '9195692', '9196883', '9214291', '1030732', '1030721', '1030760', '1030723', '1009875', '1030781'];
const m = (impressions, clicks = 0, costMicros = 0, conversions = 0) => ({ impressions, clicks, costMicros, conversions });
const richDetail = (overrides = {}) => ({
  accountName: '구민동물병원', currencyCode: 'KRW', timeZone: 'Asia/Seoul',
  rows: [{ date: '2026-12-01', campaign: 'Campaign #1', status: 'ENABLED', impressions: 400, clicks: 6, costMicros: 900000000, conversions: 2 }, { date: '2026-12-02', campaign: 'Campaign #1', status: 'ENABLED', impressions: 120, clicks: 0, costMicros: 0, conversions: 0 }],
  hours: [{ name: '9', ...m(100, 2, 100000) }, { name: '20', ...m(420, 4, 800000) }], weekdays: [{ name: 'MONDAY', ...m(300, 3) }], devices: [{ name: 'MOBILE', ...m(500, 6) }, { name: 'DESKTOP', ...m(20, 0) }], keywords: [], searchTerms: [], failed: [],
  locationSettings: GEO.map((id) => ({ id, negative: false })),
  regions: GEO.map((id, i) => ({ id, ...(i === 0 ? m(300, 4, 600000000, 1) : i === 1 ? m(100, 1, 200000000) : i === 2 ? m(120, 1) : m(0)) })),
  campaignSearchTerms: [{ name: '강아지 약', ...m(50, 3, 300000) }, { name: '고양이 구충제', ...m(30, 0) }, { name: '<img src=x onerror="window.__xss=1">', ...m(20, 0) }, ...Array.from({ length: 20 }, (_, i) => ({ name: `말${i}`, ...m(10 + i) }))],
  networks: [{ name: 'MAPS', ...m(200, 2) }, { name: 'SEARCH', ...m(300, 4) }, { name: 'MIXED', ...m(20, 0) }],
  assetGroups: [{ id: '1', name: '봄 소재', adStrength: 'GOOD', ...m(300, 4, 600000000, 1) }, { id: '2', name: '여름 소재', adStrength: 'AVERAGE', ...m(120, 2, 300000000) }],
  assets: [{ group: '봄 소재', field: 'HEADLINE', status: 'ENABLED', text: '강동구 동물약국', ...m(200, 3) }],
  assetTexts: [{ group: '봄 소재', field: 'HEADLINE', status: 'ENABLED', text: '강동구 동물약국' }, { group: '봄 소재', field: 'DESCRIPTION', status: 'ENABLED', text: '가까운 약국에서 상담하세요' }, { group: '봄 소재', field: 'MARKETING_IMAGE', status: 'ENABLED', text: '' }],
  assetPolicy: [{ field: 'HEADLINE', approval: 'APPROVED', review: 'REVIEWED', count: 4 }, { field: 'DESCRIPTION', approval: 'UNKNOWN', review: 'REVIEW_IN_PROGRESS', count: 2 }],
  topCombinations: [{ group: '봄 소재', combos: [[{ field: 'HEADLINE', text: '강동구 동물약국' }, { field: 'MARKETING_IMAGE', text: '' }]] }],
  campaignStatus: [{ name: 'Campaign #1', status: 'ENABLED', primaryStatus: 'PENDING', bidding: 'MAXIMIZE_CONVERSIONS', budgetMicros: 1000000000, channel: 'PERFORMANCE_MAX' }],
  assetGroupStatus: [{ name: '봄 소재', adStrength: 'GOOD' }],
  searchThemes: ['동물약국', '강아지 구충제'],
  conversionActions: [{ name: '길찾기', type: 'X', status: 'ENABLED' }], conversionsByAction: [{ name: '길찾기', allConversions: 2, conversions: 2 }],
  extraMetrics: { interactions: 10, phoneCalls: 1, allConversions: 2, viewThroughConversions: 0 },
  ageRanges: [], genders: [],
  ...overrides
});
async function shot(page, width, name, selector) {
  if (!process.env.AD_SHOT_DIR) return;
  if (selector) await page.evaluate((q) => document.querySelector(q).scrollIntoView(), selector);
  await page.screenshot({ path: `${process.env.AD_SHOT_DIR}/${name}-${width}.png`, fullPage: false });
}
async function noOverflow(page, width, label) { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침: ${label}`); }
async function loadRich(page, detail) {
  await page.evaluate((d) => { window.AdApi.fetchGoogleDetail = async () => ({ connected: true, detail: d }); }, detail);
  await page.locator('#adGoogleRetry').click();
  await page.locator('#adGoogleNow').waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#adGoogleKpi .ad-kpi-card'));
}
async function richChecks(page, width) {
  await loadRich(page, richDetail());
  const now = await page.locator('#adGoogleNow').innerText();
  for (const word of ['심사 중', '좋음', '1,000원', '전환수 최대화', '13곳', '길찾기']) assert.match(now, new RegExp(word), `상태 줄: ${word}`);
  assert.equal(await page.locator('#adGoogleNow .ad-gwarn').count(), 0);
  // 지도: 칸 13개, 호버 → 말풍선, 나가면 닫힘
  assert.equal(await page.locator('#adGoogleMap .ad-geo-tile').count(), 13);
  const tile = page.locator('#adGoogleMap .ad-geo-tile[data-id="9196331"]');
  await tile.scrollIntoViewIfNeeded();
  await tile.hover();
  await page.locator('#adGoogleMapPop').waitFor({ state: 'visible' });
  const hover = await page.locator('#adGoogleMapPop').innerText();
  assert.match(hover, /강동구/); assert.match(hover, /노출\s*300회/); assert.match(hover, /클릭률\s*1\.3%/); assert.match(hover, /600원/);
  const box = await page.locator('#adGoogleMapPop').boundingBox(); const mapBox = await page.locator('#adGoogleMap').boundingBox();
  assert.ok(box.x >= mapBox.x - 1 && box.x + box.width <= mapBox.x + mapBox.width + 1, '말풍선이 지도 밖으로 나감');
  await shot(page, width, 'google-map-hover');
  await page.mouse.move(2, 2);
  assert.equal(await page.locator('#adGoogleMapPop').isHidden(), true);
  // 누르면 고정, 다른 곳으로 가도 유지, Esc로 닫힘
  await tile.click(); await page.mouse.move(2, 2);
  assert.equal(await page.locator('#adGoogleMapPop').isVisible(), true);
  assert.equal(await tile.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#adGoogleMapPop').isHidden(), true);
  // 노출 없는 동네
  const quiet = page.locator('#adGoogleMap .ad-geo-tile[data-id="1030781"]');
  await quiet.click();
  assert.match(await page.locator('#adGoogleMapPop').innerText(), /아직 노출 없음/);
  await page.locator('#adGoogleMapPop .ad-geo-close').click();
  assert.equal(await page.locator('#adGoogleMapPop').isHidden(), true);
  // 키보드: 포커스만으로 열리고 Enter로 고정, Esc로 닫힘
  await page.locator('#adGoogleMap .ad-geo-tile[data-id="9195713"]').focus();
  assert.match(await page.locator('#adGoogleMapPop').innerText(), /송파구/);
  await page.keyboard.press('Enter');
  await page.locator('#adGoogleMap .ad-geo-tile[data-id="9197620"]').focus();
  assert.match(await page.locator('#adGoogleMapPop').innerText(), /송파구/, '고정한 말풍선은 포커스가 옮겨도 유지');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#adGoogleMapPop').isHidden(), true);
  // 바깥을 누르면 닫힘
  await tile.click(); await page.locator('#adGoogleTitle').click();
  assert.equal(await page.locator('#adGoogleMapPop').isHidden(), true);
  assert.equal(await page.locator('#adGoogleRegions tbody tr').count(), 13);
  assert.match(await page.locator('#adGoogleRegions').innerText(), /아직 노출 없음/);
  assert.equal(await page.locator('#adGoogleMap .ad-geo-tile.is-lv0').count(), 10);
  // 검색어: 정렬 칩, 강조, XSS
  assert.match(await page.locator('#adGoogleSearchTerms tbody tr').first().innerText(), /강아지 약[\s\S]*클릭 있음/);
  assert.equal(await page.locator('#adGoogleSearchTerms tbody tr.is-hit').count(), 1);
  assert.equal(await page.locator('#adGoogleSearchTerms tbody tr').count(), 15);
  await page.locator('#adGoogleTermSort button[data-value="noclick"]').click();
  assert.equal(await page.locator('#adGoogleSearchTerms tbody tr.is-hit').count(), 0);
  assert.equal(await page.locator('#adGoogleTermSort button[data-value="noclick"]').getAttribute('aria-pressed'), 'true');
  await page.locator('#adGoogleTermSort button[data-value="impressions"]').click();
  assert.match(await page.locator('#adGoogleSearchTerms tbody tr').first().innerText(), /강아지 약/);
  await page.locator('#adGoogleTermMore').click();
  assert.equal(await page.locator('#adGoogleSearchTerms tbody tr').count(), 23);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.equal(await page.locator('#adGoogleSearchTerms img').count(), 0);
  assert.match(await page.locator('#adGoogleSearchTerms').innerText(), /<img src=x/);
  assert.equal(await page.locator('#adGoogleKeywords').count(), 0);
  assert.match(await page.locator('#adGoogleBody').innerText(), /검색 힌트 2개/);
  // A/B: 묶음 2개
  assert.equal(await page.locator('#adGoogleAb .ad-ab-card').count(), 2);
  const abText = await page.locator('#adGoogleAb').innerText();
  assert.match(abText, /A안[\s\S]*봄 소재/); assert.match(abText, /B안[\s\S]*여름 소재/); assert.match(abText, /노출 300 \/ 300회|노출 300회를 넘었어요/); assert.match(abText, /노출 120 \/ 300회/);
  assert.match(await page.locator('#adGoogleBody').innerText(), /판정하지 않아요/);
  assert.match(await page.locator('#adGoogleAssets').innerText(), /제목[\s\S]*강동구 동물약국/);
  assert.match(await page.locator('#adGoogleReview').innerText(), /심사 중 2/);
  assert.match(await page.locator('#adGoogleBody').innerText(), /1번 조합/);
  assert.match(await page.locator('#adGoogleBody').innerText(), /구글 지도[\s\S]*구글 검색|구글 검색[\s\S]*구글 지도/);
  assert.match(await page.locator('#adGoogleConversions').innerText(), /길찾기/);
  assert.match(await page.locator('#adGoogleBody').innerText(), /길찾기 \(소개 페이지 지도 보기 클릭\)"만 전환으로 세고/);
  assert.match(await page.locator('#adGoogleExtra').innerText(), /상호작용률[\s\S]*1\.9%|상호작용률/);
  assert.match(await page.locator('#adGoogleBody').innerText(), /1건/);
  assert.equal(await page.locator('#adGoogleBody').getByText('연령', { exact: true }).count(), 0);
  await noOverflow(page, width, '풍부한 데이터');
  await shot(page, width, 'google-rich-top', '#adGoogleNow');
  await shot(page, width, 'google-rich-terms', '#gsec-terms');
  await shot(page, width, 'google-rich-ab', '#gsec-ab'); await shot(page, width, 'google-rich-more', '#gsec-net');
  // 묶음 1개 + 연령·성별 + 나라 전체 경고 + 접기
  await loadRich(page, richDetail({ assetGroups: [{ id: '1', name: '1번째 애셋 그룹', ...m(10) }], ageRanges: [{ name: 'AGE_RANGE_55_64', ...m(30, 1) }], genders: [{ name: 'FEMALE', ...m(20, 1) }], locationSettings: [{ id: '2410', negative: false }], regions: [] }));
  assert.match(await page.locator('#adGoogleBody').innerText(), /비교할 묶음이 하나뿐이에요\. 새 소재 묶음을 만들면 여기서 나란히 비교해요/);
  assert.equal(await page.locator('#adGoogleAb .ad-ab-card').count(), 1);
  assert.match(await page.locator('#adGoogleBody').innerText(), /55~64세/); assert.match(await page.locator('#adGoogleBody').innerText(), /여성/);
  assert.match(await page.locator('#adGoogleNow .ad-gwarn').innerText(), /대한민국 전체/);
  assert.equal(await page.locator('#adGoogleMap').count(), 0);
  await noOverflow(page, width, '나라 전체');
  await page.locator('#gsec-terms > summary').click();
  await loadRich(page, richDetail());
  assert.equal(await page.locator('#gsec-terms').evaluate((n) => n.open), false, '접은 상태는 다시 그려도 유지');
  await page.locator('#gsec-terms > summary').click();
  // 실적 0, 일부 실패, 거의 빈 값
  await loadRich(page, richDetail({ rows: [], hours: [], weekdays: [], devices: [], campaignSearchTerms: [], regions: GEO.map((id) => ({ id, ...m(0) })), networks: [], assetGroups: [{ id: '1', name: '1번째 애셋 그룹', ...m(0) }], failed: ['assets', 'regions', 'ageRanges'] }));
  assert.equal(await page.locator('#adGoogleMap .ad-geo-tile.is-lv0').count(), 13);
  assert.match(await page.locator('#adGoogleBody').innerText(), /일부 값은 받지 못했어요: 소재 실적, 지역, 연령/);
  assert.match(await page.locator('#adGoogleKpi').innerText(), /0회/);
  assert.equal(await page.locator('#adGoogleTable tbody tr').count(), 1);
  await noOverflow(page, width, '실적 0');
  await shot(page, width, 'google-zero', '#adGoogleNow');
  await loadRich(page, { rows: [], accountName: '구민동물병원' });
  assert.equal(await page.locator('#adGoogleMap').count(), 0);
  await noOverflow(page, width, '거의 빈 값');
  // 문구 표: 종류별로 나뉘고, 합계를 넘는 클릭에 대한 안내와 평균 대비 평가가 보인다
  const tx = (field, text) => ({ group: '봄 소재', field, text, status: 'ENABLED' });
  const st = (field, text, impressions, clicks) => ({ group: '봄 소재', field, text, status: 'ENABLED', ...m(impressions, clicks) });
  await loadRich(page, richDetail({ assetTexts: [tx('HEADLINE', '굽은다리역 동물병원'), tx('HEADLINE', '구민동물병원'), tx('HEADLINE', '새 제목'), tx('BUSINESS_NAME', '구민동물병원'), tx('MARKETING_IMAGE', '')], assets: [st('HEADLINE', '굽은다리역 동물병원', 244, 14), st('HEADLINE', '구민동물병원', 100, 2), st('HEADLINE', '새 제목', 10, 0), st('BUSINESS_NAME', '구민동물병원', 313, 18), st('MARKETING_IMAGE', '', 50, 4)] }));
  const assetText = await page.locator('#adGoogleAssets').innerText();
  assert.match(assetText, /문구별 클릭을 모두 더하면 전체 클릭\(\d+회\)보다 커지는 게 정상/);
  assert.match(assetText, /제목 · 평균 클릭률/);
  assert.match(assetText, /굽은다리역 동물병원[\s\S]*평균보다 높아요/);
  assert.match(assetText, /구민동물병원[\s\S]*평균보다 낮아요/);
  assert.match(assetText, /새 제목[\s\S]*노출이 적어 아직 몰라요/);
  assert.match(assetText, /업체 이름[\s\S]*항상 함께 나가는 값이라 비교하지 않아요/);
  assert.doesNotMatch(assetText, /이미지·영상|가로 이미지/);
  await noOverflow(page, width, '문구 표');
  await shot(page, width, 'google-assets', '#adGoogleAssets');
  // 캠페인이 두 개(자동 최적화 + 새로 켠 검색, 아직 노출 없음): 상태 줄과 나란히 보기에 둘 다 보인다
  const twoCampaigns = [{ name: 'Campaign #1', status: 'ENABLED', primaryStatus: 'LEARNING', bidding: 'MAXIMIZE_CONVERSIONS', budgetMicros: 1000000000, channel: 'PERFORMANCE_MAX' }, { name: '구민동물병원 | 강동구 검색 테스트', status: 'ENABLED', primaryStatus: 'PENDING', bidding: 'MAXIMIZE_CONVERSIONS', budgetMicros: 1000000000, channel: 'SEARCH' }];
  await loadRich(page, richDetail({ campaignStatus: twoCampaigns }));
  const states = await page.locator('#adGoogleCampaignStates').innerText();
  assert.match(states, /Campaign #1[\s\S]*자동 최적화\(PMax\)[\s\S]*광고 중\(맞추는 중\)/);
  assert.match(states, /강동구 검색 테스트[\s\S]*검색 광고[\s\S]*심사 중/);
  assert.equal(await page.locator('#adGoogleNow').getByText('광고 상태', { exact: true }).count(), 0, '캠페인이 여러 개면 첫 캠페인 상태만 크게 보이지 않는다');
  assert.equal(await page.locator('#adGoogleCampaignCompare .ad-ab-card').count(), 2);
  const compare = await page.locator('#adGoogleCampaignCompare').innerText();
  assert.match(compare, /강동구 검색 테스트/);
  assert.match(compare, /아직 광고가 나가지 않았어요/);
  assert.equal((compare.match(/아직 광고가 나가지 않았어요/g) || []).length, 1, '실적이 있는 캠페인에는 안내가 없다');
  await noOverflow(page, width, '캠페인 두 개');
  await shot(page, width, 'google-two-campaigns', '#gsec-campaigns');
  // 캠페인이 하나뿐이면 나란히 보기를 만들지 않는다
  await loadRich(page, richDetail());
  assert.equal(await page.locator('#adGoogleCampaignCompare').count(), 0);
  assert.equal(await page.locator('#adGoogleCampaignStates').count(), 0);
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
      assert.equal(await page.locator('#adGoogleKeywords').count(), 0);
      assert.match(await page.locator('#adGoogleBody').innerText(), /키워드 대신 검색어/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침(일부 없음)`);
      await page.evaluate(() => { window.AdApi.fetchGoogleDetail = async () => ({ connected: true, detail: { rows: [], accountName: '구민동물약국' } }); });
      await page.locator('#adGoogleRetry').click();
      await page.getByText('연결된 구글 계정: 구민동물약국. 선택한 기간에 광고 실적이 없어요.').waitFor();
      await page.evaluate(() => { window.AdApi.fetchGoogleDetail = async () => ({ connected: true, detail: null, message: '구글 광고를 불러오지 못했어요.' }); });
      await page.locator('#adGoogleRetry').click();
      await page.getByText('구글 광고를 불러오지 못했어요.').waitFor();
      await richChecks(page, width);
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
})().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
