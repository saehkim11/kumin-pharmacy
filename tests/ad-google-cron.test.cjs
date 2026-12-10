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

  for (const [name, fn] of queue) {
    try { await fn(); count += 1; } catch (error) { console.error(`FAIL: ${name}\n${error.message}`); process.exitCode = 1; }
  }
  console.log(`ad-google-cron: ${count}/${queue.length}개 통과`);
})();
