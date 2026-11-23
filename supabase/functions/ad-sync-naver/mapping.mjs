// 네이버 검색광고 API 호출에 쓰는 순수 함수 모음(서버 함수와 Node 시험이 같이 쓴다).
// 네트워크·비밀값을 직접 다루지 않는다. 호출 방식은 공개 문서 기준이며 실제 응답으로는 아직 확인하지 못했다.
// 응답 모양이 다르면 이 파일의 rawRowsFromStats만 고치면 된다.

export const NAVER_BASE = 'https://api.searchad.naver.com';
export const STAT_FIELDS = ['impCnt', 'clkCnt', 'salesAmt', 'ccnt'];
export const MAX_CAMPAIGNS = 50;
export const MAX_RANGE_DAYS = 62;

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

// 서명 = HMAC-SHA256("{타임스탬프}.{METHOD}.{경로}", 비밀키)를 base64로. 경로에는 쿼리를 넣지 않는다.
export async function signNaver(timestamp, method, uri, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toBase64(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${method}.${uri}`)));
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// 기간 검사. 문제가 있으면 쉬운 말로 된 이유를 돌려주고, 없으면 null.
export function checkRange(from, to) {
  if (!isIsoDate(from) || !isIsoDate(to)) return '시작일과 끝나는 날을 정확히 넣어 주세요.';
  if (from > to) return '시작일이 끝나는 날보다 늦어요.';
  const days = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_RANGE_DAYS) return `한 번에 ${MAX_RANGE_DAYS}일까지만 가져올 수 있어요.`;
  return null;
}

export function statsQuery(campaignId, from, to) {
  return { id: campaignId, fields: JSON.stringify(STAT_FIELDS), timeRange: JSON.stringify({ since: from, until: to }), timeIncrement: '1' };
}

const num = (value) => { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0; };
function dateOf(row) {
  for (const key of ['dateStart', 'statDt', 'date', 'day']) {
    const text = String(row?.[key] ?? '').trim();
    const digits = text.replace(/[^\d]/g, '').slice(0, 8);
    if (digits.length === 8) {
      const iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
      if (isIsoDate(iso)) return iso;
    }
  }
  return '';
}

// 캠페인 하나의 일별 성과 응답을 화면 쪽 공통 변환(normalizeAdPerformance)이 읽는 원본 모양으로 바꾼다.
// 날짜를 알 수 없는 행은 날짜를 짐작하지 않고 제외하고 개수만 센다. 지역·시간대 구분 응답이 없으면 지역은 "기타"로 둔다.
export function rawRowsFromStats(statsBody, campaignName) {
  const data = Array.isArray(statsBody?.data) ? statsBody.data : [];
  const rows = []; let skipped = 0;
  for (const item of data) {
    const statDt = dateOf(item);
    if (!statDt) { skipped += 1; continue; }
    rows.push({ statDt, campaign: String(campaignName || '').trim(), adgroup: '', keyword: '', regionName: '기타',
      impCnt: num(item.impCnt), clkCnt: num(item.clkCnt), salesAmt: num(item.salesAmt), ccnt: num(item.ccnt) });
  }
  return { rows, skipped };
}
