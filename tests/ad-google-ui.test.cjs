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
// 표본이 충분한 모의 값: 클릭 180회, 목표 달성 8건, 나흘치 예산 비교, 새 캠페인(노출 전).
const bigDetail = () => richDetail({
  rows: [1, 2, 3, 4].map((d) => ({ date: `2026-12-0${d}`, campaign: 'Campaign #1', status: 'ENABLED', ...m(300, 45, 150000000, 2) })),
  hours: [{ name: '9', ...m(100, 20) }, { name: '20', ...m(900, 120, 500000000) }, { name: '21', ...m(200, 40) }],
  devices: [{ name: 'MOBILE', ...m(1000, 150) }, { name: 'DESKTOP', ...m(200, 30) }],
  networks: [{ name: 'YOUTUBE', ...m(700, 110, 400000000) }, { name: 'SEARCH', ...m(400, 50) }, { name: 'MAPS', ...m(100, 20) }],
  conversionsByAction: [{ name: '길찾기', allConversions: 8, conversions: 8 }],
  extraMetrics: { interactions: 300, phoneCalls: 0, allConversions: 8, viewThroughConversions: 0 },
  campaignStatus: [{ name: 'Campaign #1', status: 'ENABLED', primaryStatus: 'ELIGIBLE', bidding: 'MAXIMIZE_CONVERSIONS', budgetMicros: 1000000000, channel: 'PERFORMANCE_MAX' }, { name: '새 검색 캠페인', status: 'ENABLED', primaryStatus: 'PENDING', bidding: 'MAXIMIZE_CONVERSIONS', budgetMicros: 1000000000, channel: 'SEARCH' }],
  assetTexts: [], assets: [], assetPolicy: [], topCombinations: []
});
async function shot(page, width, name, selector) {
  if (!process.env.AD_SHOT_DIR) return;
  if (selector) await page.evaluate((q) => document.querySelector(q).scrollIntoView(), selector);
  await page.screenshot({ path: `${process.env.AD_SHOT_DIR}/${name}-${width}.png`, fullPage: false });
}
async function noOverflow(page, width, label) { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침: ${label}`); }
// 자세히 보기 묶음은 기본이 접혀 있으므로, 안쪽 내용을 확인할 때는 모두 연다.
async function openGroups(page) {
  await page.evaluate(() => document.querySelectorAll('#adGoogleMore details.ad-ggroup').forEach((d) => { d.open = true; }));
}
async function loadRich(page, detail, keepClosed) {
  await page.evaluate((d) => { window.AdApi.fetchGoogleDetail = async () => ({ connected: true, detail: d }); }, detail);
  await page.locator('#adGoogleRetry').click();
  await page.locator('#adGoogleNow').waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#adGoogleKpi .ad-kpi-card'));
  if (!keepClosed) await openGroups(page);
}
async function richChecks(page, width) {
  // 앞선 확인에서 열어 둔 묶음을 모두 접은 상태로 시작한다(그려 놓고 접은 뒤 다시 그린다).
  await loadRich(page, richDetail());
  await page.evaluate(() => document.querySelectorAll('#adGoogleMore details.ad-ggroup').forEach((d) => { d.open = false; }));
  await page.waitForTimeout(100);
  await loadRich(page, richDetail(), true);
  // 핵심 발견 구역: 요약 카드 아래, 지도 위. 자세히 보기는 접힌 채 한 줄 요약만 보인다.
  const order = await page.evaluate(() => { const y = (q) => document.querySelector(q).getBoundingClientRect().top; return [y('#adGoogleKpi'), y('#adGoogleInsights'), y('#gsec-map'), y('#gsec-settings'), y('#adGoogleMore')]; });
  assert.ok(order[0] < order[1] && order[1] < order[2] && order[2] < order[3] && order[3] < order[4], '화면 순서: 요약 카드 → 핵심 발견 → 지도 → 광고 설정 → 자세히 보기');
  assert.equal(await page.locator('#gsec-settings').evaluate((n) => n.open), false, '광고 설정은 기본이 접힘');
  assert.ok(await page.locator('#adGoogleNow').evaluate((n, kpi) => n.compareDocumentPosition(document.querySelector(kpi)) & Node.DOCUMENT_POSITION_FOLLOWING, '#adGoogleKpi'), '캠페인 상태 줄은 요약 카드 위에 남는다');
  const insText = await page.locator('#adGoogleInsights').innerText();
  assert.match(insText, /핵심 발견/);
  assert.match(await page.locator('#adGoogleCaution').innerText(), /표본이 적어요.*클릭 6회/);
  const cards = await page.locator('#adGoogleInsights .ad-gin').count();
  assert.ok(cards >= 2 && cards <= 5, `표본이 적어도 근거 있는 발견만 2~5개: ${cards}`);
  for (let i = 0; i < cards; i++) {
    const card = page.locator('#adGoogleInsights .ad-gin').nth(i);
    assert.match(await card.locator('.ad-gin-badge').innerText(), /좋은 소식|확인 필요|참고/);
    assert.match(await card.locator('.ad-gin-action').innerText(), /^해 볼 것/);
    assert.ok((await card.locator('.ad-gin-evidence').innerText()).length > 3);
  }
  assert.match(insText, /목표 달성|전화 통화/);
  assert.match(insText, /검색어/);
  assert.equal(await page.locator('#adGoogleMore details.ad-ggroup').count(), 3, '캠페인이 하나면 캠페인별 묶음은 만들지 않는다');
  assert.equal(await page.locator('#adGoogleMore details.ad-ggroup[open]').count(), 0, '묶음은 기본이 접힘');
  const more = await page.locator('#adGoogleMore').innerText();
  for (const word of ['클릭은 어디서·언제 오나요', '어떤 말·문구에 반응했나요', '목표 달성(전화·길찾기)과 비용은요']) assert.ok(more.includes(word), `묶음 제목: ${word}`);
  assert.equal(more.includes('캠페인별로는 어떤가요'), false);
  assert.equal((more.match(/목표 달성\(전환\)과 비용/g) || []).length, 0, '묶음 안에 같은 제목의 소제목을 또 두지 않는다');
  assert.match(await page.locator('#ggrp-where > summary').innerText(), /클릭 \d+회 중 \d+%가/);
  assert.match(await page.locator('#ggrp-conv > summary').innerText(), /목표 달성 2건/);
  assert.equal(await page.locator('#adGoogleSearchTerms').isVisible(), false, '접힌 묶음 안의 표는 보이지 않는다');
  await noOverflow(page, width, '핵심 발견·접힌 묶음');
  await shot(page, width, 'google-insights', '#adGoogleInsights');
  await shot(page, width, 'google-groups-closed', '#adGoogleMore');
  // 묶음을 키보드로 열고, 다시 그려도 연 상태가 유지된다
  await page.locator('#ggrp-words > summary').focus(); await page.keyboard.press('Enter');
  assert.equal(await page.locator('#ggrp-words').evaluate((n) => n.open), true);
  await shot(page, width, 'google-groups-open', '#ggrp-words');
  await loadRich(page, richDetail(), true);
  assert.equal(await page.locator('#ggrp-words').evaluate((n) => n.open), true, '연 묶음은 다시 그려도 유지');
  assert.equal(await page.locator('#ggrp-where').evaluate((n) => n.open), false);
  await page.locator('#ggrp-words > summary').click();
  assert.equal(await page.locator('#ggrp-words').evaluate((n) => n.open), false);
  // 표본이 충분한 경우: 경고 없이 발견이 4~5개 나오고, 단정하지 않는 문장으로 쓰인다.
  await loadRich(page, bigDetail(), true);
  assert.equal(await page.locator('#adGoogleCaution').count(), 0, '표본이 충분하면 경고가 없다');
  const big = page.locator('#adGoogleInsights .ad-gin');
  const bigCount = await big.count();
  assert.ok(bigCount >= 4 && bigCount <= 5, `충분한 표본: 발견 4~5개 (${bigCount})`);
  const bigText = await page.locator('#adGoogleInsights').innerText();
  assert.match(bigText, /클릭의 \d+%가 .*에서 나왔어요/);
  assert.match(bigText, /좋은 소식|확인 필요/);
  assert.doesNotMatch(bigText, /더 좋|이겼|승리|확실히/, '승패를 단정하지 않는다');
  await noOverflow(page, width, '핵심 발견 5개');
  await shot(page, width, 'google-insights-big', '#adGoogleInsights');
  await loadRich(page, richDetail());
  const now = await page.locator('#adGoogleNow').innerText();
  for (const word of ['심사 중', '1,000원']) assert.match(now, new RegExp(word), `상태 줄: ${word}`);
  for (const word of ['광고 강도', '입찰 방식', '13곳', '노출 지역: ']) assert.doesNotMatch(now, new RegExp(word), `설정은 맨 위에 두지 않는다: ${word}`);
  await page.locator('#gsec-settings > summary').click();
  const settings = await page.locator('#gsec-settings').innerText();
  for (const word of ['좋음', '전환수 최대화', '13곳', '길찾기']) assert.match(settings, new RegExp(word), `광고 설정: ${word}`);
  assert.doesNotMatch(await page.locator('#adGoogleDetail').innerText(), /노출 지역: 강남구/, '노출 지역 이름 나열은 지도와 표가 대신한다');
  await page.locator('#gsec-settings > summary').click();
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
  assert.match(await page.locator('#adGoogleBody').innerText(), /길찾기 \(소개 페이지 지도 보기 클릭\)"만 목표 달성으로 세고/);
  assert.match(await page.locator('#adGoogleExtra').innerText(), /반응한 비율[\s\S]*1\.9%|반응한 비율/);
  assert.doesNotMatch(await page.locator('#adGoogleExtra').innerText(), /평균 클릭당 비용/, '요약 카드와 같은 값은 반복하지 않는다');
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
  // 곳별 클릭과 목표 달성: 유튜브에서 길찾기 2건, 검색·지도는 0건
  await loadRich(page, richDetail({ networks: [{ name: 'YOUTUBE', ...m(1336, 54, 5376000000, 2) }, { name: 'SEARCH', ...m(40, 1, 63000000, 0) }, { name: 'MAPS', ...m(64, 1, 52000000, 0) }], networkConversions: [{ network: 'YOUTUBE', name: '길찾기', conversions: 2, allConversions: 2 }] }));
  assert.match(await page.locator('#adGoogleInsights').innerText(), /목표 달성 \d+건은 모두 유튜브에서 나왔어요/);
  await openGroups(page);
  const netText = await page.locator('#adGoogleNetworkConversions').innerText();
  assert.match(netText, /유튜브[\s\S]*클릭 54회[\s\S]*목표 달성 2건 \(길찾기 2건\)[\s\S]*클릭 대비 3\.7%/);
  assert.match(netText, /구글 검색[\s\S]*목표 달성 0건/);
  assert.equal(await page.locator('#adGoogleNetworkConversions li').count(), 3);
  assert.match(await page.locator('#gsec-net').innerText(), /"목표 달성"은 전화·길찾기 같은 행동이에요/);
  await noOverflow(page, width, '곳별 목표 달성');
  await shot(page, width, 'google-net-conv', '#gsec-net');
  // 서버가 곳별 전환 수를 주지 않는 옛 응답이면 목록을 만들지 않는다(0건으로 오해하지 않게)
  await loadRich(page, richDetail({ networks: [{ name: 'YOUTUBE', impressions: 100, clicks: 10, costMicros: 1000000 }] }));
  await openGroups(page);
  assert.equal(await page.locator('#adGoogleNetworkConversions').count(), 0);
  // 캠페인이 두 개(자동 최적화 + 새로 켠 검색, 아직 노출 없음): 상태 줄과 나란히 보기에 둘 다 보인다
  const twoCampaigns = [{ name: 'Campaign #1', status: 'ENABLED', primaryStatus: 'LEARNING', bidding: 'MAXIMIZE_CONVERSIONS', budgetMicros: 1000000000, channel: 'PERFORMANCE_MAX' }, { name: '구민동물병원 | 강동구 검색 테스트', status: 'ENABLED', primaryStatus: 'PENDING', bidding: 'MAXIMIZE_CONVERSIONS', budgetMicros: 1000000000, channel: 'SEARCH' }];
  await loadRich(page, richDetail({ campaignStatus: twoCampaigns }));
  const states = await page.locator('#adGoogleCampaignStates').innerText();
  assert.match(states, /Campaign #1[\s\S]*자동 최적화\(PMax\)[\s\S]*광고 중\(맞추는 중\)/);
  assert.match(states, /강동구 검색 테스트[\s\S]*검색 광고[\s\S]*심사 중/);
  assert.equal(await page.locator('#adGoogleNow').getByText('광고 상태', { exact: true }).count(), 0, '캠페인이 여러 개면 첫 캠페인 상태만 크게 보이지 않는다');
  assert.equal(await page.locator('#adGoogleCampaignCompare .ad-ab-card').count(), 2);
  // A/B 테스트 구역은 접힌 묶음이 아니라 핵심 발견 바로 아래에 펼쳐진 채 있고, 지도보다 위에 있다
  assert.equal(await page.locator('#gsec-abtest').evaluate((n) => n.open), true);
  assert.equal(await page.evaluate(() => !document.querySelector('#adGoogleMore').contains(document.querySelector('#gsec-abtest'))), true, '자세히 보기 묶음 밖');
  assert.equal(await page.evaluate(() => { const a = document.querySelector('#gsec-abtest'), ins = document.querySelector('#adGoogleInsights'), map = document.querySelector('#gsec-map'); return Boolean(ins.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(a.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING); }), true, '핵심 발견 → A/B 테스트 → 지도 순서');
  assert.match(await page.locator('#adGoogleAbStatus').innerText(), /B안\(검색 광고\)은 아직 광고가 나가지 않았어요[\s\S]*14일/);
  assert.match(await page.locator('#adGoogleCampaignCompare').innerText(), /A안[\s\S]*Campaign #1[\s\S]*B안[\s\S]*강동구 검색 테스트/);
  const compare = await page.locator('#adGoogleCampaignCompare').innerText();
  assert.match(compare, /강동구 검색 테스트/);
  assert.match(compare, /아직 광고가 나가지 않았어요/);
  assert.equal((compare.match(/아직 광고가 나가지 않았어요/g) || []).length, 1, '실적이 있는 캠페인에는 안내가 없다');
  await noOverflow(page, width, '캠페인 두 개');
  await shot(page, width, 'google-two-campaigns', '#gsec-abtest');
  // 캠페인이 둘 이상 실적을 냈으면 캠페인별 표가 생긴다
  await loadRich(page, richDetail({ campaignStatus: twoCampaigns, rows: [{ date: '2026-12-01', campaign: 'Campaign #1', status: 'ENABLED', ...m(100, 2, 1000000) }, { date: '2026-12-01', campaign: '구민동물병원 | 강동구 검색 테스트', status: 'ENABLED', ...m(10, 1, 1000000) }] }));
  assert.equal(await page.locator('#adGoogleCampaigns tbody tr').count(), 2);
  assert.equal(await page.locator('#ggrp-camp').count(), 1);
  // 조합 목록의 필드 이름(HEADLINE_1 등)은 쉬운 말로: "기타"로 뭉뚱그리지 않는다
  await loadRich(page, richDetail({ topCombinations: [{ group: '봄 소재', combos: [[{ field: 'HEADLINE_1', text: '문구1' }, { field: 'DESCRIPTION_1', text: '문구2' }, { field: 'CALL_TO_ACTION', text: '' }, { field: 'TALL_PORTRAIT_MARKETING_IMAGE', text: '' }]] }] }));
  const comboText = await page.locator('#adGoogleBody').innerText();
  assert.match(comboText, /제목: 문구1/); assert.match(comboText, /설명: 문구2/); assert.match(comboText, /행동 버튼/); assert.doesNotMatch(comboText, /기타: /);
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
      await openGroups(page);
      assert.match(await page.locator('#adGoogleKpi').innerText(), /140회/);
      assert.match(await page.locator('#adGoogleKpi').innerText(), /클릭당 광고비/);
      assert.match(await page.locator('#adGoogleBody').innerText(), /밤 9시대에 가장 많이 보였어요/);
      assert.equal(await page.locator('#adGoogleDays').count(), 1);
      assert.equal(await page.locator('#adGoogleHours').count(), 1);
      assert.equal(await page.locator('#adGoogleWeek').count(), 1);
      assert.match(await page.locator('#adGoogleBody').innerText(), /휴대폰[\s\S]*86%/);
      assert.match(await page.locator('#adGoogleKeywords').innerText(), /동물약국[\s\S]*일치/);
      assert.match(await page.locator('#adGoogleSearchTerms').innerText(), /강아지 약/);
      assert.equal(await page.locator('#adGoogleCampaigns').count(), 0, '캠페인이 하나면 캠페인별 표는 만들지 않는다(날짜별 표가 대신한다)');
      assert.match(await page.locator('#adGoogleKpi').innerText(), /3\.6%/);
      assert.match(await page.locator('#adGoogleStatus').innerText(), /Asia\/Seoul/);
      assert.match(await page.locator('#adGoogleStatus').innerText(), /연결된 구글 계정: 구민동물약국/);
      assert.equal(await page.locator('#adGoogleTable tbody tr').count(), 2);
      assert.match(await page.locator('#adGoogleTable thead').innerText(), /현재 상태/);
      assert.match(await page.locator('#adGoogleTable thead').innerText(), /목표 달성/);
      assert.doesNotMatch(await page.locator('#adGoogleTable thead').innerText(), /전환/);
      assert.match(await page.locator('#adGoogleTable tbody').innerText(), /사용 중/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침`);
      await page.evaluate((data) => { window.AdApi.fetchGoogleDetail = async () => ({ ...data, detail: { ...data.detail, truncated: true } }); }, reply);
      await page.locator('#adFilterPeriod button[data-value="7d"]').click();
      await page.getByText(/일부 실적의 합계/).waitFor();
      await page.evaluate((data) => { window.AdApi.fetchGoogleDetail = async () => ({ ...data, detail: { ...data.detail, hours: [], weekdays: [], devices: [], keywords: [], searchTerms: [], failed: ['hours', 'keywords'] } }); }, reply);
      await page.locator('#adFilterPeriod button[data-value="30d"]').click();
      await page.getByText('일부 값은 받지 못했어요: 시간대, 키워드').waitFor();
      await openGroups(page);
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
