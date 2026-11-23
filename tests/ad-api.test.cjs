// ad-api.js 단위 시험. 실행: node tests/ad-api.test.cjs
const assert = require('node:assert/strict');
const Api = require('../ad-api.js');
const Ad = require('../ad-core.js');

let count = 0;
function check(name, fn) {
  Promise.resolve().then(fn).then(() => { count += 1; }).catch((error) => { console.error(`FAIL: ${name}\n${error.message}`); process.exitCode = 1; });
}

check('normalizeAdPerformance(네이버): 원본 이름을 공통 형식으로 바꾼다', () => {
  const r = Api.normalizeAdPerformance({ statDt: '20261120', campaign: 'A', adgroup: 'G', keyword: '접종', regionName: '하남시', impCnt: '1000', clkCnt: 50, salesAmt: 25000.4, ccnt: 2 }, 'naver', '2026-11-21T00:00:00Z');
  assert.equal(r.date, '2026-11-20'); assert.equal(r.platform, 'naver'); assert.equal(r.creative_or_keyword, '접종');
  assert.equal(r.impressions, 1000); assert.equal(r.spend, 25000); assert.equal(r.conversions, 2);
  assert.equal(r.source_type, 'api'); assert.equal(r.time_slot, 'all'); assert.equal(r.synced_at, '2026-11-21T00:00:00Z');
});

check('normalizeAdPerformance(당근): 길찾기·채팅·쿠폰을 공통 형식으로 바꾼다', () => {
  const r = Api.normalizeAdPerformance({ date: '2026-11-20', campaignName: 'B', adSetName: 'S', creativeName: '소개', region: '강동구', views: 3000, clicks: 40, cost: 8000, chats: 3, directionClicks: 6, couponUses: 1 }, 'daangn');
  assert.equal(r.campaign_name, 'B'); assert.equal(r.inquiries, 3); assert.equal(r.directions, 6); assert.equal(r.coupon_uses, 1);
});

check('normalizeAdPerformance: 없는 값·음수·문자는 0으로 두고 개인정보 필드는 만들지 않는다', () => {
  const r = Api.normalizeAdPerformance({ statDt: '20261120', campaign: 'A', impCnt: -5, clkCnt: 'abc' }, 'naver');
  assert.equal(r.impressions, 0); assert.equal(r.clicks, 0); assert.equal(r.spend, 0);
  assert.ok(!Object.keys(r).some((key) => /phone|name$|customer|owner/.test(key) && key !== 'campaign_name' && key !== 'ad_group_name'));
});

check('toDbRow: date를 perf_date로 바꿔 DB 열 이름에 맞춘다', () => {
  const r = Api.toDbRow(Api.normalizeAdPerformance({ statDt: '20261120', campaign: 'A', regionName: '하남시' }, 'naver'));
  assert.equal(r.perf_date, '2026-11-20'); assert.equal('date' in r, false);
});

check('fetch*: API가 연결되지 않았음을 알려 주고 데이터를 만들어 내지 않는다', async () => {
  for (const fn of [Api.fetchNaverAdsPerformance, Api.fetchDaangnAdsPerformance]) {
    const r = await fn({ from: '2026-11-01', to: '2026-11-07' });
    assert.equal(r.connected, false); assert.deepEqual(r.rows, []); assert.match(r.message, /CSV/);
  }
});

check('소스 코드에 API 키·Secret 값이 들어 있지 않다', () => {
  const src = require('node:fs').readFileSync(require.resolve('../ad-api.js'), 'utf8');
  assert.doesNotMatch(src, /(secret|api[_-]?key)\s*[:=]\s*['"][A-Za-z0-9+/=_-]{12,}/i);
  assert.ok(Ad.REGIONS.length === 7);
});

setTimeout(() => console.log(`ad-api: ${count}개 통과`), 50);
