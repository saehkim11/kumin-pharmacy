#!/usr/bin/env node
/*
 * 네이버 검색광고 API 연결 확인 (읽기 전용)
 *
 * 무엇을 하나: 캠페인 목록과 성과(노출·클릭·광고비·전환)를 읽어서
 *   "어떤 항목이 오는지"만 보여 줍니다. 아무것도 만들거나 바꾸거나 지우지 않습니다.
 * 비밀값(키·비밀키·고객 ID)은 화면에 출력하지 않습니다.
 *
 * 준비: 프로젝트 폴더에 .env.local 파일을 만들고(git에 올라가지 않음) 아래 3줄을 넣습니다.
 *   NAVER_ADS_API_KEY=액세스 라이선스
 *   NAVER_ADS_SECRET_KEY=비밀키
 *   NAVER_ADS_CUSTOMER_ID=고객 ID
 *
 * 실행: node tools/check-naver-ads.js            (최근 7일)
 *       node tools/check-naver-ads.js 2026-11-01 2026-11-07
 *
 * 주의: 호출 방식은 공개 문서 기준으로 작성했고 실제 응답으로는 아직 확인하지 못했습니다.
 *   오류가 나면 "상태 번호와 오류 이름"만 알려 주세요(키는 제외).
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const BASE = 'https://api.searchad.naver.com';

function loadEnvLocal() {
  const file = path.join(__dirname, '..', '.env.local');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

function sign(timestamp, method, uri, secret) {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${method}.${uri}`).digest('base64');
}

async function call(method, uri, query, cred) {
  const qs = query ? '?' + Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') : '';
  const timestamp = String(Date.now());
  const response = await fetch(BASE + uri + qs, {
    method,
    headers: {
      'X-Timestamp': timestamp,
      'X-API-KEY': cred.key,
      'X-Customer': cred.customer,
      'X-Signature': sign(timestamp, method, uri, cred.secret), // 서명에는 쿼리를 넣지 않음
    },
  });
  let body = null;
  try { body = await response.json(); } catch { /* 본문 없음 */ }
  return { status: response.status, body };
}

function ymd(date) { return date.toISOString().slice(0, 10); }
function describeError(result) {
  const b = result.body || {};
  return `상태 ${result.status}${b.title ? ` / ${b.title}` : ''}${b.code ? ` / 코드 ${b.code}` : ''}`;
}

(async () => {
  loadEnvLocal();
  const cred = { key: process.env.NAVER_ADS_API_KEY, secret: process.env.NAVER_ADS_SECRET_KEY, customer: process.env.NAVER_ADS_CUSTOMER_ID };
  const missing = [['NAVER_ADS_API_KEY', cred.key], ['NAVER_ADS_SECRET_KEY', cred.secret], ['NAVER_ADS_CUSTOMER_ID', cred.customer]].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.log('아직 키가 없어요. .env.local 에 다음 항목을 넣어 주세요: ' + missing.join(', '));
    process.exit(1);
  }

  const until = process.argv[3] || ymd(new Date(Date.now() - 86400000));
  const since = process.argv[2] || ymd(new Date(Date.now() - 7 * 86400000));
  console.log(`조회 기간: ${since} ~ ${until}`);

  // 1) 연결 확인: 캠페인 목록
  const campaigns = await call('GET', '/ncc/campaigns', null, cred);
  if (campaigns.status !== 200 || !Array.isArray(campaigns.body)) {
    console.log('1) 캠페인 목록: 실패 → ' + describeError(campaigns));
    console.log('   (401/403이면 키·비밀키·고객 ID 또는 권한을 확인하세요)');
    process.exit(2);
  }
  console.log(`1) 캠페인 목록: 성공 (${campaigns.body.length}개)`);
  const kinds = {}; campaigns.body.forEach((c) => { kinds[c.campaignTp] = (kinds[c.campaignTp] || 0) + 1; });
  console.log('   캠페인 종류: ' + Object.entries(kinds).map(([k, n]) => `${k} ${n}개`).join(', ') + '  (WEB_SITE=파워링크, PLACE=플레이스, SHOPPING=쇼핑)');
  if (campaigns.body[0]) console.log('   캠페인 항목 이름: ' + Object.keys(campaigns.body[0]).join(', '));
  const ids = campaigns.body.slice(0, 20).map((c) => c.nccCampaignId).filter(Boolean);
  if (!ids.length) { console.log('   캠페인이 없어서 성과 확인은 건너뜁니다. 소액 광고를 먼저 만들어 주세요.'); return; }

  // 2) 성과 항목: 노출·클릭·광고비·전환
  const fields = ['impCnt', 'clkCnt', 'salesAmt', 'ctr', 'cpc', 'ccnt', 'crto', 'convAmt', 'ror', 'cpConv'];
  const stats = await call('GET', '/stats', { ids: ids.join(','), fields: JSON.stringify(fields), timeRange: JSON.stringify({ since, until }) }, cred);
  if (stats.status !== 200) {
    console.log('2) 성과 조회: 실패 → ' + describeError(stats));
  } else {
    const rows = (stats.body && stats.body.data) || [];
    const keys = new Set();
    rows.forEach((r) => Object.keys(r).forEach((k) => keys.add(k)));
    console.log(`2) 성과 조회: 성공 (${rows.length}행). 오는 항목: ${[...keys].join(', ') || '(없음)'}`);
  }

  // 3) 구분 기준: 시간대·요일·지역 등으로 나눠서 올 수 있는지(되는 것만 표시)
  for (const breakdown of ['hh24', 'dayw', 'pcMblTp', 'regnNo']) {
    const result = await call('GET', '/stats', { ids: ids[0], fields: JSON.stringify(['impCnt', 'clkCnt', 'salesAmt']), timeRange: JSON.stringify({ since, until }), breakdown }, cred);
    console.log(`3) 나눠 보기 "${breakdown}": ${result.status === 200 ? '됨' : '안 됨 → ' + describeError(result)}`);
  }

  console.log('\n문의·전화·길찾기·쿠폰 같은 행동 항목은 위 목록에 없으면 API로는 안 오는 것입니다. 그 항목은 CSV나 직접 입력으로 채웁니다.');
})().catch((error) => {
  console.log('실행 중 오류: ' + (error && error.message ? error.message : error));
  process.exit(3);
});
