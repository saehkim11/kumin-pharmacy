// 구글 일별 자동 저장 변환 규칙 시험. 실행: node tests/ad-google-cron.test.cjs
const assert = require('node:assert/strict');
let count = 0;
const queue = [];
const check = (name, fn) => queue.push([name, fn]);

const snapshot = { date: '2026-12-10', slot: '2030', at: '2026-12-10T11:35:00.000Z' };
const campaigns = [{ results: [
  { campaign: { id: '111', name: 'Campaign #1', status: 'ENABLED', advertisingChannelType: 'PERFORMANCE_MAX' } },
  { campaign: { id: '222', name: '구민동물병원 | 강동구 검색 테스트', status: 'ENABLED', advertisingChannelType: 'SEARCH' } }
] }];
const metrics = [{ results: [
  { customer: { currencyCode: 'KRW', timeZone: 'Asia/Seoul' }, campaign: { id: '111' }, segments: { date: '2026-12-09' }, metrics: { impressions: '373', clicks: '18', costMicros: '1871000000', conversions: 1 } },
  { customer: { currencyCode: 'KRW', timeZone: 'Asia/Seoul' }, campaign: { id: '111' }, segments: { date: '2026-12-10' }, metrics: { impressions: '450', clicks: '18', costMicros: '1401000000', conversions: 0.5 } }
] }];
const conversions = [{ results: [
  { campaign: { id: '111' }, segments: { date: '2026-12-09', conversionActionName: '길찾기' }, metrics: { conversions: 1, allConversions: 1 } },
  { campaign: { id: '111' }, segments: { date: '2026-12-10', conversionActionName: '전화 문의' }, metrics: { conversions: 0.5, allConversions: 0.5 } },
  { campaign: { id: '111' }, segments: { date: '2026-12-10', conversionActionName: '메뉴 보기' }, metrics: { conversions: 0, allConversions: 0 } }
] }];

(async () => {
  const m = await import('../supabase/functions/ad-sync-google-cron/mapping.mjs');

  check('저장 칸: 한국 시각으로 세 칸 중 하나', () => {
    assert.deepEqual([m.slotOf(8), m.slotOf(12), m.slotOf(20), m.slotOf(0), m.slotOf(15), m.slotOf(23)], ['0830', '1230', '2030', '0830', '1230', '2030']);
    assert.deepEqual(m.kstNow(Date.parse('2026-12-09T23:35:00Z')), { date: '2026-12-10', hour: 8 });
    assert.deepEqual(m.kstNow(Date.parse('2026-12-10T11:35:00Z')), { date: '2026-12-10', hour: 20 });
  });

  check('조회문은 읽기 전용이고 날짜가 틀리면 만들지 않는다', () => {
    const q = m.makeCronQueries('2026-12-09', '2026-12-10');
    for (const text of Object.values(q)) assert.match(text, /^SELECT /);
    assert.match(q.metrics, /BETWEEN '2026-12-09' AND '2026-12-10'/);
    assert.throws(() => m.makeCronQueries("2026-12-09' OR 1=1", '2026-12-10'));
    assert.throws(() => m.makeCronQueries('2026-12-10', '2026-12-09'));
    assert.throws(() => m.makeCronQueries('2026-12-01', '2026-12-30'));
  });

  check('실적 줄: 캠페인×날짜, 실적 없는 새 캠페인도 0으로 남는다', () => {
    const rows = m.buildDailyRows({ campaignBatches: campaigns, metricBatches: metrics, from: '2026-12-09', to: '2026-12-10', snapshot });
    assert.equal(rows.length, 4);
    const pmax = rows.filter((r) => r.campaign_id === '111');
    assert.deepEqual(pmax.map((r) => [r.perf_date, r.impressions, r.clicks, r.cost_micros, r.conversions]), [['2026-12-09', 373, 18, 1871000000, 1], ['2026-12-10', 450, 18, 1401000000, 0.5]]);
    const search = rows.filter((r) => r.campaign_id === '222');
    assert.deepEqual(search.map((r) => [r.impressions, r.clicks, r.cost_micros, r.channel, r.status]), [[0, 0, 0, 'SEARCH', 'ENABLED'], [0, 0, 0, 'SEARCH', 'ENABLED']]);
    assert.deepEqual([rows[0].snapshot_date, rows[0].snapshot_slot, rows[0].currency_code, rows[0].time_zone], ['2026-12-10', '2030', 'KRW', 'Asia/Seoul']);
  });

  check('같은 캠페인·날짜의 여러 줄은 더한다', () => {
    const twice = [{ results: [...metrics[0].results, { customer: {}, campaign: { id: '111' }, segments: { date: '2026-12-10' }, metrics: { impressions: '50', clicks: '2', costMicros: '100000000', conversions: 0.25 } }] }];
    const rows = m.buildDailyRows({ campaignBatches: campaigns, metricBatches: twice, from: '2026-12-09', to: '2026-12-10', snapshot });
    const row = rows.find((r) => r.campaign_id === '111' && r.perf_date === '2026-12-10');
    assert.deepEqual([row.impressions, row.clicks, row.cost_micros, row.conversions], [500, 20, 1501000000, 0.75]);
  });

  check('범위 밖 날짜는 버리고, 삭제된 캠페인 이름 없는 캠페인은 만들지 않는다', () => {
    const extra = [{ results: [...metrics[0].results, { customer: {}, campaign: { id: '111' }, segments: { date: '2026-12-01' }, metrics: { impressions: '999' } }] }];
    const rows = m.buildDailyRows({ campaignBatches: [{ results: [...campaigns[0].results, { campaign: { id: '333', name: '', status: 'ENABLED' } }] }], metricBatches: extra, from: '2026-12-09', to: '2026-12-10', snapshot });
    assert.equal(rows.length, 4);
    assert.equal(rows.some((r) => r.impressions === 999), false);
  });

  check('이상한 값은 저장하지 않고 멈춘다', () => {
    const bad = (metric) => [{ results: [{ customer: {}, campaign: { id: '111' }, segments: { date: '2026-12-10' }, metrics: metric }] }];
    assert.throws(() => m.buildDailyRows({ campaignBatches: campaigns, metricBatches: bad({ impressions: 'abc' }), from: '2026-12-09', to: '2026-12-10', snapshot }));
    assert.throws(() => m.buildDailyRows({ campaignBatches: campaigns, metricBatches: bad({ clicks: -1 }), from: '2026-12-09', to: '2026-12-10', snapshot }));
    assert.throws(() => m.buildDailyRows({ campaignBatches: [{ results: [{ campaign: { id: 'x1', name: 'A' } }] }], metricBatches: [], from: '2026-12-09', to: '2026-12-10', snapshot }));
    assert.throws(() => m.buildDailyRows({ campaignBatches: { not: 'array' }, metricBatches: [], from: '2026-12-09', to: '2026-12-10', snapshot }));
  });

  check('전환 줄: 종류별로 남기고 0건 종류는 뺀다', () => {
    const rows = m.buildConversionRows({ conversionBatches: conversions, from: '2026-12-09', to: '2026-12-10', snapshot });
    assert.deepEqual(rows.map((r) => [r.perf_date, r.campaign_id, r.action_name, r.conversions, r.all_conversions]), [['2026-12-09', '111', '길찾기', 1, 1], ['2026-12-10', '111', '전화 문의', 0.5, 0.5]]);
    assert.deepEqual(m.buildConversionRows({ conversionBatches: [{ results: [] }], from: '2026-12-09', to: '2026-12-10', snapshot }), []);
  });

  check('개인정보가 될 수 있는 값은 줄에 담지 않는다(검색어 칸이 없다)', () => {
    const rows = m.buildDailyRows({ campaignBatches: campaigns, metricBatches: metrics, from: '2026-12-09', to: '2026-12-10', snapshot });
    for (const key of Object.keys(rows[0])) assert.equal(/search|term|keyword|phone|name$/.test(key) && key !== 'campaign_name', false, key);
  });


  check('검색어: 두 보고서가 겹치면 더하지 않고 큰 쪽 한 줄, 빈 말·긴 말은 뺀다', () => {
    const at = '2026-12-10T11:35:00.000Z';
    const term = (id, date, text, imp, clk) => ({ campaign: { id }, segments: { date }, campaignSearchTermView: { searchTerm: text }, metrics: { impressions: String(imp), clicks: String(clk), costMicros: '0', conversions: 0 } });
    const sTerm = (id, date, text, imp, clk) => ({ campaign: { id }, segments: { date }, searchTermView: { searchTerm: text }, metrics: { impressions: String(imp), clicks: String(clk), costMicros: '0', conversions: 0 } });
    const rows = m.buildTermRows({
      campaignTermBatches: [{ results: [term('111', '2026-12-09', '동물 약국', 3, 1), term('111', '2026-12-09', '', 5, 0), term('111', '2026-12-09', 'x'.repeat(81), 5, 0), term('111', '2026-11-01', '옛날', 9, 9)] }],
      searchTermBatches: [{ results: [sTerm('111', '2026-12-09', '동물 약국', 5, 2), sTerm('222', '2026-12-10', '강동구 동물병원', 7, 1)] }],
      from: '2026-12-04', to: '2026-12-10', syncedAt: at });
    assert.deepEqual(rows.map((r) => [r.perf_date, r.campaign_id, r.term, r.impressions, r.clicks]).sort(), [['2026-12-09', '111', '동물 약국', 5, 2], ['2026-12-10', '222', '강동구 동물병원', 7, 1]]);
    assert.equal(rows[0].synced_at, at);
    assert.deepEqual(m.buildTermRows({ campaignTermBatches: [], searchTermBatches: [], from: '2026-12-04', to: '2026-12-10', syncedAt: at }), []);
  });

  check('문구: 같은 날 같은 소재는 합치고, 글자 없는 소재·범위 밖은 뺀다', () => {
    const at = '2026-12-10T11:35:00.000Z';
    const a = (date, text, field, imp, clk, cost) => ({ campaign: { id: '111' }, assetGroup: { id: '9' }, segments: { date }, asset: text === null ? {} : { textAsset: { text } }, assetGroupAsset: { fieldType: field }, metrics: { impressions: String(imp), clicks: String(clk), costMicros: String(cost), conversions: 0 } });
    const rows = m.buildAssetRows({ assetBatches: [{ results: [a('2026-12-09', '예방약 차이 쉽게 설명', 'HEADLINE', 24, 3, 311628618), a('2026-12-09', '예방약 차이 쉽게 설명', 'HEADLINE', 6, 1, 100000000), a('2026-12-09', null, 'MARKETING_IMAGE', 50, 4, 0), a('2026-11-01', '옛 문구', 'HEADLINE', 9, 9, 0)] }], from: '2026-12-04', to: '2026-12-10', syncedAt: at });
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].asset_text, rows[0].field_type, rows[0].asset_group_id, rows[0].impressions, rows[0].clicks, rows[0].cost_micros], ['예방약 차이 쉽게 설명', 'HEADLINE', '9', 30, 4, 411628618]);
    assert.throws(() => m.buildAssetRows({ assetBatches: [{ results: [a('2026-12-09', '문구', 'HEADLINE', -1, 0, 0)] }], from: '2026-12-04', to: '2026-12-10', syncedAt: at }));
  });

  check('검색어·문구 조회문도 읽기 전용이고 날짜가 틀리면 만들지 않는다', () => {
    const q = m.makeTextQueries('2026-12-04', '2026-12-10');
    for (const text of Object.values(q)) { assert.match(text, /^SELECT /); assert.match(text, /BETWEEN '2026-12-04' AND '2026-12-10'/); }
    assert.throws(() => m.makeTextQueries("2026-12-04' OR 1=1", '2026-12-10'));
    assert.equal(m.TEXT_SYNC_DAYS, 7);
  });

  check('나간 곳·기기별: 같은 줄은 합치고 값이 없는 줄은 뺀다', () => {
    const at = '2026-12-10T11:35:00.000Z';
    const r = (date, network, device, imp, clk, cost, conv) => ({ campaign: { id: '111' }, segments: { date, adNetworkType: network, device }, metrics: { impressions: String(imp), clicks: String(clk), costMicros: String(cost), conversions: conv } });
    const rows = m.buildSurfaceRows({ surfaceBatches: [{ results: [r('2026-12-09', 'YOUTUBE', 'MOBILE', 300, 17, 1800000000, 1), r('2026-12-09', 'YOUTUBE', 'MOBILE', 13, 1, 71000000, 0), r('2026-12-09', 'MAPS', 'MOBILE', 5, 0, 0, 0), r('2026-12-09', 'SEARCH', 'TABLET', 0, 0, 0, 0), r('2026-11-01', 'YOUTUBE', 'MOBILE', 99, 9, 9, 0)] }], from: '2026-12-04', to: '2026-12-10', syncedAt: at });
    assert.deepEqual(rows.map((x) => [x.perf_date, x.network, x.device, x.impressions, x.clicks, x.cost_micros, x.conversions]), [['2026-12-09', 'YOUTUBE', 'MOBILE', 313, 18, 1871000000, 1], ['2026-12-09', 'MAPS', 'MOBILE', 5, 0, 0, 0]]);
    assert.equal(rows[0].synced_at, at);
    assert.throws(() => m.buildSurfaceRows({ surfaceBatches: [{ results: [r('2026-12-09', 'YOUTUBE', 'MOBILE', -1, 0, 0, 0)] }], from: '2026-12-04', to: '2026-12-10', syncedAt: at }));
  });

  check('나간 곳별 전환 종류: 길찾기·전화를 곳마다 남기고 0건은 뺀다', () => {
    const at = '2026-12-10T11:35:00.000Z';
    const c = (date, network, action, conv) => ({ campaign: { id: '111' }, segments: { date, adNetworkType: network, conversionActionName: action }, metrics: { conversions: conv, allConversions: conv } });
    const rows = m.buildSurfaceConversionRows({ conversionBatches: [{ results: [c('2026-12-09', 'YOUTUBE', '길찾기', 1), c('2026-12-07', 'YOUTUBE', '길찾기', 1), c('2026-12-09', 'SEARCH', '전화 문의', 0), c('2026-12-09', 'YOUTUBE', '', 1)] }], from: '2026-12-04', to: '2026-12-10', syncedAt: at });
    assert.deepEqual(rows.map((x) => [x.perf_date, x.network, x.action_name, x.conversions]).sort(), [['2026-12-07', 'YOUTUBE', '길찾기', 1], ['2026-12-09', 'YOUTUBE', '길찾기', 1]]);
  });

  check('나간 곳 조회문도 읽기 전용이고 날짜가 틀리면 만들지 않는다', () => {
    const q = m.makeSurfaceQueries('2026-12-04', '2026-12-10');
    for (const text of Object.values(q)) { assert.match(text, /^SELECT /); assert.match(text, /BETWEEN '2026-12-04' AND '2026-12-10'/); }
    assert.throws(() => m.makeSurfaceQueries("2026-12-04' OR 1=1", '2026-12-10'));
  });

  for (const [name, fn] of queue) {
    try { await fn(); count += 1; } catch (error) { console.error(`FAIL: ${name}\n${error.message}`); process.exitCode = 1; }
  }
  console.log(`ad-google-cron: ${count}/${queue.length}개 통과`);
})();
