#!/usr/bin/env node
/*
 * 네이버 검색광고 "관련 키워드 도구"로 지역별 키워드의 월간 검색량·경쟁도를 모은다(읽기 전용, 비용 없음).
 * 키는 .env.local(NAVER_ADS_API_KEY, NAVER_ADS_SECRET_KEY, NAVER_ADS_CUSTOMER_ID)에서만 읽고 출력하지 않는다.
 *
 * 실행: node tools/naver-keywords.js [저장할 csv 경로] [--seeds=동물약국,강동동물약국,...]
 * 정확한 수, 10 미만 범위, 미제공을 각각 보존한다.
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
function count(value) {
  if (Number.isSafeInteger(value) && value >= 0) return { display: value, low: value, high: value };
  if (typeof value === 'string' && /^<\s*10$/.test(value.trim())) return { display: '< 10', low: 0, high: 9 };
  return { display: '미제공', low: null, high: null };
}

function combinedCount(pc, mobile) {
  if (pc.low === null || mobile.low === null) return '미확인';
  const low = pc.low + mobile.low;
  const high = pc.high + mobile.high;
  return low === high ? low : `${low}~${high}`;
}

const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;

async function keywordTool(seeds, cred) {
  const uri = '/keywordstool';
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', cred.secret).update(`${timestamp}.GET.${uri}`).digest('base64');
  const qs = `?hintKeywords=${seeds.map(encodeURIComponent).join(',')}&showDetail=1`;
  const response = await fetch(BASE + uri + qs, { headers: { 'X-Timestamp': timestamp, 'X-API-KEY': cred.key, 'X-Customer': cred.customer, 'X-Signature': signature } });
  let body = null; try { body = await response.json(); } catch { /* 본문 없음 */ }
  return { status: response.status, body };
}

async function main() {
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
      all.set(k.relKeyword, { keyword: k.relKeyword, pc: pc.display, mobile: mo.display, total: combinedCount(pc, mo), competition: k.compIdx, adDepth: k.plAvgDepth, seeds: seeds.join(' / ') });
    }
    await sleep(400);
  }

  const rows = [...all.values()].sort((a, b) => {
    const aExact = typeof a.total === 'number';
    const bExact = typeof b.total === 'number';
    return aExact && bExact ? b.total - a.total : Number(bExact) - Number(aExact);
  });
  const out = process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(__dirname, '..', 'ad-keywords.local.csv');
  const fetchedAt = new Date().toISOString();
  const lines = ['키워드,월 검색량(PC),월 검색량(모바일),월 검색량 합계,경쟁도,평균 광고 노출 깊이,출처,조회 조건,조회 시각'];
  rows.forEach((r) => lines.push([r.keyword, r.pc, r.mobile, r.total, r.competition, r.adDepth, '네이버 검색광고 키워드 도구', r.seeds, fetchedAt].map(csvCell).join(',')));
  fs.writeFileSync(out, '﻿' + lines.join('\n') + '\n', 'utf8');
  console.log(`키워드 ${rows.length}개를 모아 ${out} 에 저장했어요.`);
}

if (require.main === module) main().catch(() => { console.log('키워드 도구 조회 또는 파일 저장 중 오류가 발생했어요.'); process.exit(3); });
module.exports = { count, combinedCount };
