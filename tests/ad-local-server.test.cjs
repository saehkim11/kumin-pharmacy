// 로컬 ERP 서버(tools/local-erp-server.js) 단위 시험. 실행: node tests/ad-local-server.test.cjs
// 네트워크·실제 키는 쓰지 않는다.
const assert = require('node:assert/strict');
const path = require('node:path');
const Server = require('../tools/local-erp-server.js');

let count = 0;
const pending = [];
function check(name, fn) {
  pending.push(Promise.resolve().then(fn).then(() => { count += 1; }).catch((error) => { console.error(`FAIL: ${name}\n${error.message}`); process.exitCode = 1; }));
}
const ROOT = path.resolve(__dirname, '..');
const CRED = { key: 'k', secret: 's', customer: 'c' };
const reply = (status, body) => ({ status, json: async () => body });

check('staticPath: 화면 파일은 내주고, 비밀 파일·숨김 파일·폴더 밖은 막는다', () => {
  assert.equal(Server.staticPath(ROOT, '/'), path.join(ROOT, 'index.html'));
  assert.equal(Server.staticPath(ROOT, '/ad-view.js?v=1'), path.join(ROOT, 'ad-view.js'));
  for (const bad of ['/.env.local', '/.env', '/.git/config', '/test-accounts.local.json', '/ad-keywords.local.csv', '/%2e%env.local', '/%2eenv.local', '/../secret.txt', '/..%2f..%2fsecret.txt', '/tools/%00', '/docs\\..\\.env', '/CONFIG.JS::$DATA', '/.ENV.LOCAL', '/Test-Accounts.Local.JSON', '/env~1.loc']) {
    assert.equal(Server.staticPath(ROOT, bad), null, bad);
  }
});

check('allowedRequest: 이 컴퓨터 주소로 온 요청만 받는다', () => {
  assert.equal(Server.allowedRequest({ host: '127.0.0.1:4190' }, 4190), true);
  assert.equal(Server.allowedRequest({ host: 'localhost:4190', origin: 'http://localhost:4190' }, 4190), true);
  assert.equal(Server.allowedRequest({ host: 'evil.example:4190' }, 4190), false);
  assert.equal(Server.allowedRequest({ host: '127.0.0.1:4190', origin: 'https://evil.example' }, 4190), false);
});

check('configScript: 원래 설정 뒤에 로컬 함수 주소 한 줄만 붙인다', () => {
  const out = Server.configScript('window.PHARMACY_CONFIG = {};');
  assert.ok(out.startsWith('window.PHARMACY_CONFIG = {};'));
  assert.ok(out.includes('window.LOCAL_FUNCTIONS_URL = location.origin;'));
});

check('naverSync: 키가 없으면 네이버에 요청하지 않고 연결 안 됨', async () => {
  let called = 0;
  const out = await Server.naverSync({ action: 'status' }, { key: '', secret: '', customer: '' }, async () => { called += 1; });
  assert.deepEqual([out.status, out.body.connected, called], [200, false, 0]);
});

check('naverSync: 잘못된 기간은 막는다', async () => {
  const out = await Server.naverSync({ from: '2026-11-30', to: '2026-11-01' }, CRED, async () => { throw new Error('called'); });
  assert.deepEqual([out.status, out.body.error], [400, 'range']);
});

check('naverSync: 캠페인별 일별 성과를 읽어 줄로 돌려주고, 요청은 읽기(GET)뿐이다', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push([options.method, new URL(url).pathname]);
    if (url.includes('/ncc/campaigns')) return reply(200, [{ nccCampaignId: 'cmp-1', name: 'A' }]);
    return reply(200, { data: [{ dateStart: '2026-11-30', impCnt: 157, clkCnt: 0, salesAmt: 0, ccnt: 0 }] });
  };
  const out = await Server.naverSync({ from: '2026-11-01', to: '2026-11-30' }, CRED, fetchImpl);
  assert.equal(out.status, 200);
  assert.deepEqual(out.body.rows.map((r) => [r.statDt, r.campaign, r.impCnt, r.regionName]), [['2026-11-30', 'A', 157, '기타']]);
  assert.deepEqual(seen, [['GET', '/ncc/campaigns'], ['GET', '/stats']]);
});

check('naverSync: 네이버가 키를 거절하면 쉬운 말로 알린다', async () => {
  const out = await Server.naverSync({ from: '2026-11-01', to: '2026-11-30' }, CRED, async () => reply(401, null));
  assert.equal(out.body.error, 'naver_401');
  assert.match(out.body.message, /키/);
});

check('naverSync: days with nothing shown, clicked or spent are not returned', async () => {
  const fetchImpl = async (url) => (url.includes('/ncc/campaigns')
    ? reply(200, [{ nccCampaignId: 'cmp-1', name: 'A' }])
    : reply(200, { data: [{ dateStart: '2026-11-29', impCnt: 0, clkCnt: 0, salesAmt: 0, ccnt: 0 }, { dateStart: '2026-11-30', impCnt: 3, clkCnt: 0, salesAmt: 0, ccnt: 0 }] }));
  const out = await Server.naverSync({ from: '2026-11-01', to: '2026-11-30' }, CRED, fetchImpl);
  assert.deepEqual([out.body.rows.map((r) => r.statDt), out.body.skipped], [['2026-11-30'], 0]);
});

Promise.all(pending).then(() => console.log(`ad-local-server: ${count}개 통과`));
