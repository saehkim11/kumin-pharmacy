#!/usr/bin/env node
'use strict';
// Run locally only. Never print OAuth codes, secrets or tokens. No Google Ads writes.
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const root = path.resolve(__dirname, '..');
const inputFile = path.join(root, '.env.google-ads-input.local');
const outputFile = path.join(root, '.env.google-ads-secrets.local');
const names = ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_CUSTOMER_ID', 'GOOGLE_ADS_LOGIN_CUSTOMER_ID'];
function parseInput(content) {
  const values = {};
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const match = line.match(/^([A-Z_]+)=(.*)$/);
    if (!match || !names.includes(match[1]) || values[match[1]] !== undefined) throw new Error('입력 파일의 형식을 확인해 주세요.');
    values[match[1]] = match[2].trim();
  }
  const customer = (values.GOOGLE_ADS_CUSTOMER_ID || '').replaceAll('-', '');
  const manager = (values.GOOGLE_ADS_LOGIN_CUSTOMER_ID || '').replaceAll('-', '');
  if (!values.GOOGLE_ADS_CLIENT_ID || !values.GOOGLE_ADS_CLIENT_SECRET || !/^\d{10}$/.test(customer) || (manager && !/^\d{10}$/.test(manager)) || Object.values(values).some(v => /[\r\n"'\s]/.test(v))) throw new Error('입력 파일의 고객 ID와 OAuth 정보를 확인해 주세요.');
  return { ...values, GOOGLE_ADS_CUSTOMER_ID: customer, GOOGLE_ADS_LOGIN_CUSTOMER_ID: manager };
}
function buildAuthorizationUrl(clientId, redirectUri, state, challenge) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'https://www.googleapis.com/auth/adwords', access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
  return url.toString();
}
async function exchangeCode({ code, redirectUri, verifier, clientId, clientSecret }, fetchImpl = fetch) {
  const response = await fetchImpl('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier }) });
  if (!response.ok) throw new Error('구글 인증을 완료하지 못했습니다. 계정과 동의 화면을 확인해 주세요.');
  const result = await response.json();
  if (typeof result.refresh_token !== 'string' || !result.refresh_token || /[\s"']/.test(result.refresh_token)) throw new Error('갱신 토큰을 받지 못했습니다. 권한 동의를 확인해 주세요.');
  return result.refresh_token;
}
function writeSecrets(values, refreshToken, filename = outputFile) {
  const lines = names.filter(name => values[name]).map(name => `${name}=${values[name]}`);
  lines.push(`GOOGLE_ADS_REFRESH_TOKEN=${refreshToken}`);
  fs.writeFileSync(filename, `${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
}
async function main() {
  if (fs.existsSync(outputFile)) throw new Error('기존 비밀 설정 파일이 있어 덮어쓰지 않았습니다.');
  if (!fs.existsSync(inputFile)) throw new Error('먼저 .env.google-ads-input.local 파일을 준비해 주세요.');
  const values = parseInput(fs.readFileSync(inputFile, 'utf8'));
  const state = crypto.randomBytes(32).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  let claimed = false;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method !== 'GET' || url.pathname !== '/callback') { res.writeHead(404).end(); return; }
    if (claimed || url.searchParams.get('state') !== state) { res.writeHead(400).end('Invalid request'); return; }
    claimed = true;
    if (url.searchParams.has('error') || !url.searchParams.get('code')) { res.writeHead(400).end('Authorization cancelled.'); console.error('구글 권한 동의가 완료되지 않았습니다.'); server.close(); process.exitCode = 1; return; }
    try {
      const refresh = await exchangeCode({ code: url.searchParams.get('code'), redirectUri, verifier, clientId: values.GOOGLE_ADS_CLIENT_ID, clientSecret: values.GOOGLE_ADS_CLIENT_SECRET });
      writeSecrets(values, refresh);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end('인증 완료. 이 창을 닫고 진행하던 화면으로 돌아가세요.');
      console.log('인증 완료. 비밀 설정 파일이 이 컴퓨터에 생성되었습니다.');
    } catch { res.writeHead(500).end('Authorization failed. Return to the application.'); console.error('인증에 실패했거나 비밀 설정 파일을 만들지 못했습니다.'); process.exitCode = 1; }
    server.close();
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
  console.log('아래 주소를 이 컴퓨터의 브라우저에서 열고 사장님 계정으로 권한을 확인하세요. 주소를 다른 사람에게 보내지 마세요.');
  console.log(buildAuthorizationUrl(values.GOOGLE_ADS_CLIENT_ID, redirectUri, state, challenge));
  const timer = setTimeout(() => { console.error('인증 시간이 끝났습니다. 다시 실행해 주세요.'); server.close(); process.exitCode = 1; }, 300000);
  server.on('close', () => clearTimeout(timer));
}
module.exports = { parseInput, buildAuthorizationUrl, exchangeCode, writeSecrets };
if (require.main === module) main().catch(() => { console.error('연결 준비에 실패했습니다. 입력 파일과 권한을 확인해 주세요.'); process.exitCode = 1; });
