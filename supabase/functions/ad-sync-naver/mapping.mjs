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

const campaignError = (status) => ({ connected: true, rows: [], error: `naver_${status}`, message: status === 401 || status === 403 ? '네이버가 키를 받아들이지 않았어요. 키와 고객 ID를 확인해 주세요.' : '네이버에서 캠페인을 가져오지 못했어요.' });

// 자세히 보기: 구분 이름(네이버) → 화면에 넘기는 이름
const DETAIL_BREAKDOWNS = { hh24: 'hours', pcMblTp: 'devices', regnNo: 'regions', dayw: 'weekdays' };
const RANK_FIELDS = { avgRnk: 'all', pcNxAvgRnk: 'pc', mblNxAvgRnk: 'mobile' };

// 기간 전체의 합계·평균 노출 순위와 시간대·기기·지역(시·도)·요일별 합계. 캠페인이 여러 개면 합치고, 순위는 노출 수로 가중 평균한다.
// 네이버는 이 구분을 날짜별 나눔(timeIncrement)과 함께 주지 않는다.
export async function collectNaverDetail(get, from, to) {
  const campaigns = await get('/ncc/campaigns', null);
  if (campaigns.status !== 200 || !Array.isArray(campaigns.body)) return campaignError(campaigns.status);
  const list = campaigns.body.filter((c) => c?.nccCampaignId).slice(0, MAX_CAMPAIGNS);
  const totals = { impressions: 0, clicks: 0, spend: 0 };
  const ranks = Object.fromEntries(Object.values(RANK_FIELDS).map((key) => [key, { sum: 0, weight: 0 }]));
  const groups = Object.fromEntries(Object.values(DETAIL_BREAKDOWNS).map((key) => [key, new Map()]));
  let failed = 0;
  const add = (target, item) => { target.impressions += num(item.impCnt); target.clicks += num(item.clkCnt); target.spend += num(item.salesAmt); };
  const timeRange = JSON.stringify({ since: from, until: to });
  for (const campaign of list) {
    // id가 아니라 ids로 물어야 기간 합계와 구분(breakdowns)이 온다(2026-11-30 실제 응답으로 확인).
    const base = { ids: campaign.nccCampaignId, timeRange };
    const [sum, ...parts] = await Promise.all([
      get('/stats', { ...base, fields: JSON.stringify(['impCnt', 'clkCnt', 'salesAmt', ...Object.keys(RANK_FIELDS)]) }),
      ...Object.keys(DETAIL_BREAKDOWNS).map((breakdown) => get('/stats', { ...base, fields: JSON.stringify(['impCnt', 'clkCnt', 'salesAmt']), breakdown }))
    ]);
    if (sum.status !== 200) failed += 1;
    else for (const item of sum.body?.data || []) {
      add(totals, item);
      for (const [field, key] of Object.entries(RANK_FIELDS)) {
        if (num(item[field]) && num(item.impCnt)) { ranks[key].sum += num(item[field]) * num(item.impCnt); ranks[key].weight += num(item.impCnt); }
      }
    }
    Object.values(DETAIL_BREAKDOWNS).forEach((key, index) => {
      const response = parts[index];
      if (response.status !== 200) { failed += 1; return; }
      for (const part of (response.body?.data || []).flatMap((item) => item.breakdowns || [])) {
        const name = String(part.name || '').trim();
        if (!name) continue;
        if (!groups[key].has(name)) groups[key].set(name, { name, impressions: 0, clicks: 0, spend: 0 });
        add(groups[key].get(name), part);
      }
    });
  }
  const detail = {
    totals,
    ranks: Object.fromEntries(Object.entries(ranks).map(([key, r]) => [key, r.weight ? r.sum / r.weight : null])),
    ...Object.fromEntries(Object.entries(groups).map(([key, map]) => [key, [...map.values()]]))
  };
  return { connected: true, detail, failed };
}

// 캠페인 목록을 읽고 캠페인별 일별 성과를 모은다. get(경로, 쿼리) → { status, body }는 부르는 쪽(서명·네트워크)이 넣어 준다.
export async function collectNaverStats(get, from, to) {
  const campaigns = await get('/ncc/campaigns', null);
  if (campaigns.status !== 200 || !Array.isArray(campaigns.body)) return campaignError(campaigns.status);
  const list = campaigns.body.filter((c) => c?.nccCampaignId).slice(0, MAX_CAMPAIGNS);
  const rows = []; let skipped = 0; let failed = 0;
  for (let i = 0; i < list.length; i += 4) {
    const results = await Promise.all(list.slice(i, i + 4).map(async (c) => ({ c, r: await get('/stats', statsQuery(c.nccCampaignId, from, to)) })));
    for (const { c, r } of results) {
      if (r.status !== 200) { failed += 1; continue; }
      const mapped = rawRowsFromStats(r.body, c.name);
      // 노출·클릭·광고비가 모두 0인 날(광고가 없던 날)은 저장하지 않는다.
      rows.push(...mapped.rows.filter((row) => row.impCnt || row.clkCnt || row.salesAmt || row.ccnt)); skipped += mapped.skipped;
    }
  }
  return { connected: true, rows, skipped, failed, campaigns: list.length, truncated: campaigns.body.length > list.length };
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
