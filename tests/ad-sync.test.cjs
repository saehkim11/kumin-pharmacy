// 네이버 가져오기(서버 함수 변환부 + 화면 쪽 호출부) 단위 시험. 실행: node tests/ad-sync.test.cjs
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const Api = require('../ad-api.js');
const Ad = require('../ad-core.js');

let count = 0;
const pending = [];
function check(name, fn) {
  pending.push(Promise.resolve().then(fn).then(() => { count += 1; }).catch((error) => { console.error(`FAIL: ${name}\n${error.message}`); process.exitCode = 1; }));
}

(async () => {
  const M = await import(pathToFileURL(path.join(__dirname, '..', 'supabase', 'functions', 'ad-sync-naver', 'mapping.mjs')).href);

  check('signNaver: 표준 HMAC-SHA256(base64)과 같다', async () => {
    const expected = crypto.createHmac('sha256', 'secret-x').update('1700000000000.GET./ncc/campaigns').digest('base64');
    assert.equal(await M.signNaver('1700000000000', 'GET', '/ncc/campaigns', 'secret-x'), expected);
  });

  check('checkRange: 잘못된 날짜·뒤집힌 기간·너무 긴 기간을 막는다', () => {
    assert.equal(M.checkRange('2026-11-01', '2026-11-07'), null);
    assert.match(M.checkRange('2026-13-01', '2026-11-07'), /정확히/);
    assert.match(M.checkRange('2026-11-08', '2026-11-07'), /늦어요/);
    assert.match(M.checkRange('2026-01-01', '2026-11-07'), /62일/);
    assert.match(M.checkRange('', ''), /정확히/);
  });

  check('statsQuery: 일별(timeIncrement=1)로 요청하고 기간·항목을 JSON으로 담는다', () => {
    const q = M.statsQuery('cmp-1', '2026-11-01', '2026-11-07');
    assert.equal(q.id, 'cmp-1'); assert.equal(q.timeIncrement, '1');
    assert.deepEqual(JSON.parse(q.timeRange), { since: '2026-11-01', until: '2026-11-07' });
    assert.ok(JSON.parse(q.fields).includes('salesAmt'));
  });

  check('rawRowsFromStats: 일별 응답을 원본 모양으로 바꾸고 날짜 없는 행은 제외한다', () => {
    const out = M.rawRowsFromStats({ data: [
      { dateStart: '20261120', impCnt: 1000, clkCnt: 50, salesAmt: 25000, ccnt: 2 },
      { dateStart: '2026-11-21', impCnt: '10', clkCnt: -3 },
      { impCnt: 5 }, // 날짜 없음
      { dateStart: 'abc', impCnt: 5 }
    ] }, ' 겨울 접종 ');
    assert.equal(out.rows.length, 2); assert.equal(out.skipped, 2);
    assert.deepEqual(out.rows[0], { statDt: '2026-11-20', campaign: '겨울 접종', adgroup: '', keyword: '', regionName: '기타', impCnt: 1000, clkCnt: 50, salesAmt: 25000, ccnt: 2 });
    assert.equal(out.rows[1].clkCnt, 0); // 음수는 0
    assert.deepEqual(M.rawRowsFromStats(null, 'x'), { rows: [], skipped: 0 });
  });

  // ---- 화면 쪽 호출부(invoke는 가짜) ----
  const okBody = { connected: true, rows: [{ statDt: '2026-11-20', campaign: 'A', adgroup: '', keyword: '', regionName: '기타', impCnt: 100, clkCnt: 5, salesAmt: 3000, ccnt: 1 }], skipped: 1, failed: 0, truncated: false };

  check('fetchNaverAdsPerformance: 서버 결과를 DB 형식 줄(source=api)로 바꾼다', async () => {
    const r = await Api.fetchNaverAdsPerformance({ from: '2026-11-20', to: '2026-11-20' }, async () => ({ status: 200, body: okBody }));
    assert.equal(r.connected, true); assert.equal(r.rows.length, 1); assert.equal(r.skipped, 1);
    const db = Api.toDbRow(r.rows[0]);
    assert.equal(db.perf_date, '2026-11-20'); assert.equal(db.target_region, '기타'); assert.equal(db.source_type, 'api'); assert.equal(db.spend, 3000);
  });

  check('fetchNaverAdsPerformance: 요청에 기간을 담아 보내고 키 이름은 담지 않는다', async () => {
    let seen;
    await Api.fetchNaverAdsPerformance({ from: '2026-11-01', to: '2026-11-07' }, async (name, body) => { seen = { name, body }; return { status: 200, body: okBody }; });
    assert.equal(seen.name, 'ad-sync-naver'); assert.deepEqual(seen.body, { from: '2026-11-01', to: '2026-11-07' });
  });

  check('fetchNaverAdsPerformance: 키 미등록·함수 없음·권한 없음·네트워크 오류를 쉬운 말로 알린다', async () => {
    const cases = [
      [{ status: 200, body: { connected: false, rows: [], message: '네이버 키가 아직 등록되지 않았어요.' } }, /키가 아직/],
      [{ status: 404, body: null }, /설치되지 않았어요/],
      [{ status: 403, body: { error: 'forbidden' } }, /관리자/],
      [{ status: 200, body: { connected: true, rows: [], error: 'naver_401', message: '네이버가 키를 받아들이지 않았어요.' } }, /받아들이지/],
      [{ status: 500, body: null }, /읽지 못했어요/]
    ];
    for (const [result, pattern] of cases) {
      const r = await Api.fetchNaverAdsPerformance({ from: '2026-11-01', to: '2026-11-07' }, async () => result);
      assert.deepEqual(r.rows, []); assert.match(r.message, pattern);
    }
    const thrown = await Api.fetchNaverAdsPerformance({}, async () => { throw new Error('offline'); });
    assert.equal(thrown.connected, false); assert.match(thrown.message, /인터넷/);
  });

  check('fetchNaverAdsPerformance: 날짜나 캠페인 이름이 없는 줄은 걸러 낸다', async () => {
    const body = { connected: true, rows: [{ statDt: '', campaign: 'A' }, { statDt: '2026-11-20', campaign: '' }, okBody.rows[0]] };
    const r = await Api.fetchNaverAdsPerformance({}, async () => ({ status: 200, body }));
    assert.equal(r.rows.length, 1);
  });

  check('checkNaverStatus: 키 등록 여부만 보고 invoke가 없으면 연결 안 됨', async () => {
    assert.deepEqual(await Api.checkNaverStatus(async () => ({ status: 200, body: { connected: true } })), { connected: true, message: '' });
    const off = await Api.checkNaverStatus(async () => ({ status: 200, body: { connected: false, message: '키 없음' } }));
    assert.equal(off.connected, false); assert.equal(off.message, '키 없음');
    assert.equal((await Api.checkNaverStatus()).connected, false);
  });

  check('API 줄 키가 화면의 중복 판단(rowKey)과 같은 형식으로 만들어진다', async () => {
    const r = await Api.fetchNaverAdsPerformance({}, async () => ({ status: 200, body: okBody }));
    assert.equal(Ad.rowKey(Api.toDbRow(r.rows[0])), '2026-11-20|naver|A|||기타|all');
  });

  await Promise.all(pending);
  console.log(`ad-sync: ${count}개 통과`);
})();
