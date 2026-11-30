#!/usr/bin/env node
/*
 * 네이버 검색광고 "관련 키워드 도구"로 지역별 키워드의 월간 검색량·경쟁도를 모은다(읽기 전용, 비용 없음).
 * 키는 .env.local(NAVER_ADS_API_KEY, NAVER_ADS_SECRET_KEY, NAVER_ADS_CUSTOMER_ID)에서만 읽고 출력하지 않는다.
 *
 * 실행: node tools/naver-keywords.js [저장할 csv 경로] [--seeds=동물약국,강동동물약국,...]
 * 검색량이 10 미만이면 네이버가 "< 10"으로 주므로 0으로 계산하고 표시한다.
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const BASE = 'https://api.searchad.naver.com';
const REGIONS = ['강동', '하남', '구리', '성남', '광주', '남양주', '양평'];
const REGION_SEEDS = ['동물병원', '24시동물병원', '강아지접종', '고양이중성화', '동물병원비용'];
const COMMON_SEEDS = ['동물병원', '강아지접종비용', '고양이중성화비용', '동물병원진료비', '동물병원추천'];

function loadEnvLocal() {
  const file = path.join(__dirname, '..', '.env.local');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const count = (v) => (typeof v === 'number' ? v : 0); // "< 10" 같은 문자열은 0

async function keywordTool(seeds, cred) {
  const uri = '/keywordstool';
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', cred.secret).update(`${timestamp}.GET.${uri}`).digest('base64');
  const qs = `?hintKeywords=${seeds.map(encodeURIComponent).join(',')}&showDetail=1`;
  const response = await fetch(BASE + uri + qs, { headers: { 'X-Timestamp': timestamp, 'X-API-KEY': cred.key, 'X-Customer': cred.customer, 'X-Signature': signature } });
  let body = null; try { body = await response.json(); } catch { /* 본문 없음 */ }
  return { status: response.status, body };
}

(async () => {
  loadEnvLocal();
  const cred = { key: process.env.NAVER_ADS_API_KEY, secret: process.env.NAVER_ADS_SECRET_KEY, customer: process.env.NAVER_ADS_CUSTOMER_ID };
  if (!cred.key || !cred.secret || !cred.customer) { console.log('.env.local 에 키 3개가 필요해요.'); process.exit(1); }

  // --seeds=a,b,c 로 씨앗 키워드를 직접 줄 수 있다(띄어쓰기 없이). 없으면 기본 지역 목록을 쓴다.
  const seedArg = process.argv.find((a) => a.startsWith('--seeds='));
  const given = seedArg ? seedArg.slice(8).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const chunk = (list) => Array.from({ length: Math.ceil(list.length / 5) }, (_, i) => list.slice(i * 5, i * 5 + 5)); // 호출 한 번에 키워드 5개까지
  const batches = given ? chunk(given) : [COMMON_SEEDS, ...REGIONS.map((r) => REGION_SEEDS.map((s) => r + s))];
  const all = new Map();
  for (const seeds of batches) {
    const result = await keywordTool(seeds, cred);
    if (result.status !== 200 || !Array.isArray(result.body?.keywordList)) {
      console.log(`실패: ${seeds[0]} … → 상태 ${result.status}${result.body?.title ? ' / ' + result.body.title : ''}${result.body?.code ? ' / 코드 ' + result.body.code : ''}`);
      continue;
    }
    for (const k of result.body.keywordList) {
      if (all.has(k.relKeyword)) continue;
      const pc = count(k.monthlyPcQcCnt), mo = count(k.monthlyMobileQcCnt);
      all.set(k.relKeyword, { keyword: k.relKeyword, pc, mobile: mo, total: pc + mo, low: typeof k.monthlyPcQcCnt !== 'number' || typeof k.monthlyMobileQcCnt !== 'number',
        pcClicks: k.monthlyAvePcClkCnt, mobileClicks: k.monthlyAveMobileClkCnt, competition: k.compIdx, adDepth: k.plAvgDepth });
    }
    await sleep(400);
  }

  const rows = [...all.values()].sort((a, b) => b.total - a.total);
  const out = process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(__dirname, '..', 'ad-keywords.local.csv');
  const lines = ['키워드,월 검색량(PC),월 검색량(모바일),월 검색량 합계,경쟁도,평균 광고 노출 깊이,검색량 10미만 포함'];
  rows.forEach((r) => lines.push([r.keyword, r.pc, r.mobile, r.total, r.competition, r.adDepth, r.low ? '예' : ''].join(',')));
  fs.writeFileSync(out, '﻿' + lines.join('\n') + '\n', 'utf8');
  console.log(`키워드 ${rows.length}개를 모아 ${out} 에 저장했어요.`);
})().catch((error) => { console.log('실행 중 오류: ' + (error?.message || error)); process.exit(3); });
