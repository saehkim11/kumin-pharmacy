const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseInput, buildAuthorizationUrl, exchangeCode, writeSecrets } = require('../tools/google-ads-authorize.js');
(async () => {
  const values = parseInput('GOOGLE_ADS_CLIENT_ID=client\nGOOGLE_ADS_CLIENT_SECRET=secret\nGOOGLE_ADS_CUSTOMER_ID=123-456-7890\n');
  assert.equal(values.GOOGLE_ADS_CUSTOMER_ID, '1234567890');
  assert.throws(() => parseInput('GOOGLE_ADS_CLIENT_ID=client\nGOOGLE_ADS_CLIENT_SECRET=secret\nGOOGLE_ADS_CUSTOMER_ID=wrong'));
  const url = new URL(buildAuthorizationUrl('client', 'http://127.0.0.1:2000/callback', 'state', 'challenge'));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/adwords');
  assert.equal(url.searchParams.get('client_secret'), null);
  const refresh = await exchangeCode({ code: 'code', redirectUri: 'http://127.0.0.1:2000/callback', verifier: 'verifier', clientId: 'client', clientSecret: 'secret' }, async (target, options) => {
    assert.equal(target, 'https://oauth2.googleapis.com/token');
    assert.equal(options.body.get('code_verifier'), 'verifier');
    return { ok: true, json: async () => ({ refresh_token: 'refresh' }) };
  });
  assert.equal(refresh, 'refresh');
  await assert.rejects(() => exchangeCode({}, async () => ({ ok: false })));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'google-ads-test-'));
  const file = path.join(folder, 'secrets');
  try {
    writeSecrets(values, refresh, file);
    assert.ok(fs.readFileSync(file, 'utf8').includes('GOOGLE_ADS_REFRESH_TOKEN=refresh'));
    assert.throws(() => writeSecrets(values, refresh, file), { code: 'EEXIST' });
  } finally { fs.unlinkSync(file); fs.rmdirSync(folder); }
  console.log('구글 광고 인증 준비 검사 통과');
})().catch(() => { console.error('구글 광고 인증 준비 검사 실패'); process.exitCode = 1; });
