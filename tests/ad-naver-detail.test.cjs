// 네이버 자세히 보기(시간대·기기·지역·요일·평균 순위) 단위 시험. 실행: node tests/ad-naver-detail.test.cjs
// 네트워크·실제 키는 쓰지 않는다. 응답 모양은 2026-11-30 실제 조회에서 확인한 것을 따른다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const Ad = require('../ad-core.js');
const Api = require('../ad-api.js');
const Server = require('../tools/local-erp-server.js');

let count = 0;
const pending = [];
function check(name, fn) {
  pending.push(Promise.resolve().then(fn).then(() => { count += 1; }).catch((error) => { console.error(`FAIL: ${name}\n${error.message}`); process.exitCode = 1; }));
}

const part = (name, impCnt, clkCnt = 0, salesAmt = 0) => ({ name, impCnt, clkCnt, salesAmt });
// get(경로, 쿼리) 가짜: 캠페인 두 개
const fakeGet = (seen = []) => async (uri, query) => {
  seen.push([uri, query]);
  if (uri === '/ncc/campaigns') return { status: 200, body: [{ nccCampaignId: 'a', name: 'A' }, { nccCampaignId: 'b', name: 'B' }] };
  // 실제 네이버는 ids로 물어야 구분(breakdowns)과 기간 합계를 준다. id로 물으면 날짜별 줄만 온다.
  if (!query.ids) return { status: 200, body: { data: [] } };
  const first = query.ids === 'a';
  if (!query.breakdown) return { status: 200, body: { data: [first ? { impCnt: 30, clkCnt: 2, salesAmt: 140, avgRnk: 2, pcNxAvgRnk: 3, mblNxAvgRnk: 1 } : { impCnt: 10, clkCnt: 0, salesAmt: 0, avgRnk: 6, pcNxAvgRnk: 0, mblNxAvgRnk: 6 }] } };
  const parts = {
    hh24: first ? [part('15시~16시', 10), part('17시~18시', 20, 2, 140)] : [part('15시~16시', 10)],
    pcMblTp: [part(first ? '모바일' : 'PC', first ? 30 : 10)],
    regnNo: [part('서울특별시', first ? 30 : 10)],
    dayw: [part('월요일', first ? 30 : 10)]
  }[query.breakdown];
  return { status: 200, body: { data: [{ breakdowns: parts }] } };
};

(async () => {
  const M = await import(pathToFileURL(path.join(__dirname, '..', 'supabase', 'functions', 'ad-sync-naver', 'mapping.mjs')).href);

  check('collectNaverDetail: 캠페인들을 합치고 순위는 노출 수로 가중 평균한다', async () => {
    const seen = [];
    const out = await M.collectNaverDetail(fakeGet(seen), '2026-11-24', '2026-11-30');
    assert.deepEqual(out.detail.totals, { impressions: 40, clicks: 2, spend: 140 });
    assert.deepEqual(out.detail.ranks, { all: 3, pc: 3, mobile: 2.25 });
    assert.deepEqual(out.detail.hours.map((h) => [h.name, h.impressions, h.clicks]), [['15시~16시', 20, 0], ['17시~18시', 20, 2]]);
    assert.deepEqual(out.detail.devices.map((d) => [d.name, d.impressions]), [['모바일', 30], ['PC', 10]]);
    assert.deepEqual([out.detail.regions[0].impressions, out.detail.weekdays[0].impressions, out.failed], [40, 40, 0]);
    // 시간대·지역 구분은 날짜별 나눔(timeIncrement)과 함께 요청할 수 없다.
    assert.ok(seen.every(([, q]) => !q || !q.timeIncrement));
  });

  check('collectNaverDetail: 일부 요청이 실패하면 개수를 알리고, 키 거절은 쉬운 말로', async () => {
    const base = fakeGet();
    const out = await M.collectNaverDetail(async (uri, q) => (q && q.breakdown === 'regnNo' ? { status: 500, body: null } : base(uri, q)), '2026-11-30', '2026-11-30');
    assert.deepEqual([out.failed, out.detail.regions.length, out.detail.totals.impressions], [2, 0, 40]);
    const denied = await M.collectNaverDetail(async () => ({ status: 401, body: null }), '2026-11-30', '2026-11-30');
    assert.match(denied.message, /키/);
  });

  check('naverSync(detail): 로컬 서버가 자세한 값을 돌려준다', async () => {
    const reply = (body) => ({ status: 200, json: async () => body });
    const out = await Server.naverSync({ action: 'detail', from: '2026-11-30', to: '2026-11-30' }, { key: 'k', secret: 's', customer: 'c' },
      async (url) => (url.includes('/ncc/campaigns') ? reply([{ nccCampaignId: 'a' }]) : reply({ data: [] })));
    assert.deepEqual([out.status, out.body.detail.totals.impressions, out.body.detail.hours], [200, 0, []]);
  });

  check('fetchNaverDetail: 자세한 값을 받고, 없으면 이유를 알려 준다', async () => {
    const calls = [];
    const ok = await Api.fetchNaverDetail({ from: '2026-11-24', to: '2026-11-30' }, async (name, body) => { calls.push([name, body]); return { status: 200, body: { connected: true, detail: { totals: {} } } }; });
    assert.deepEqual([ok.connected, Boolean(ok.detail), calls[0]], [true, true, ['ad-sync-naver', { action: 'detail', from: '2026-11-24', to: '2026-11-30' }]]);
    const old = await Api.fetchNaverDetail({ from: 'a', to: 'b' }, async () => ({ status: 200, body: { connected: true, rows: [] } }));
    assert.equal(old.detail, null); assert.ok(old.message);
    const gone = await Api.fetchNaverDetail({ from: 'a', to: 'b' }, async () => ({ status: 404, body: null }));
    assert.deepEqual([gone.connected, gone.detail], [false, null]);
  });

  const detail = {
    totals: { impressions: 157, clicks: 0, spend: 0 }, ranks: { all: 3.1, pc: 3.3, mobile: 2.8 },
    hours: [{ name: '19시~20시', impressions: 49, clicks: 0 }, { name: '15시~16시', impressions: 1, clicks: 0 }, { name: '17시~18시', impressions: 31, clicks: 0 }],
    devices: [{ name: 'PC', impressions: 41, clicks: 0 }, { name: '모바일', impressions: 116, clicks: 0 }],
    regions: [{ name: '경기도', impressions: 2, clicks: 0 }, { name: '서울특별시', impressions: 155, clicks: 0 }],
    weekdays: [{ name: '일요일', impressions: 1, clicks: 0 }, { name: '월요일', impressions: 157, clicks: 0 }]
  };

  check('naverDetailView: 시간은 순서대로(빈 시간은 0), 비중은 많은 순, 요일은 월~일', () => {
    const v = Ad.naverDetailView(detail);
    assert.deepEqual(v.hours.map((h) => [h.label, h.impressions]), [['15시', 1], ['16시', 0], ['17시', 31], ['18시', 0], ['19시', 49]]);
    assert.deepEqual(v.devices.map((d) => [d.name, Math.round(d.share * 100)]), [['모바일', 74], ['PC', 26]]);
    assert.deepEqual(v.regions.map((d) => d.name), ['서울특별시', '경기도']);
    // 요일 그래프는 월~일 일곱 칸을 모두 보여 준다(기록 없는 날은 0).
    assert.deepEqual(v.weekdays.map((d) => [d.label, d.impressions]), [['월', 157], ['화', 0], ['수', 0], ['목', 0], ['금', 0], ['토', 0], ['일', 1]]);
    assert.equal(v.summary, '저녁 7시대에 가장 많이 보였어요.');
  });

  check('naverDetailView: 시간 말하기와 기록이 없을 때', () => {
    const at = (name) => Ad.naverDetailView({ ...detail, hours: [{ name, impressions: 5, clicks: 0 }] }).summary.split('시대')[0];
    assert.deepEqual(['00시~01시', '09시~10시', '12시~13시', '14시~15시', '22시~23시'].map(at), ['새벽 12', '오전 9', '낮 12', '오후 2', '밤 10']);
    const empty = Ad.naverDetailView({ totals: { impressions: 0, clicks: 0, spend: 0 }, ranks: {}, hours: [], devices: [], regions: [], weekdays: [] });
    assert.deepEqual([empty.hours, empty.weekdays, empty.summary], [[], [], '']);
  });

  await Promise.all(pending);
  console.log(`ad-naver-detail: ${count}개 통과`);
})();
