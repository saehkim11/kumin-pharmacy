// 광고 API 연동. 네이버는 서버 함수를 통해 가져오고, 당근은 아직 연결하지 않았다.
//
// 보안 원칙(중요):
//  - 네이버 검색광고·당근의 API 키/Secret은 이 파일, app.js, GitHub Pages, 브라우저 저장소(localStorage)에 절대 넣지 않는다.
//  - 실제 호출은 Supabase Edge Function(또는 별도 서버)에서 환경변수(Secret)로 인증해 수행하고,
//    브라우저는 그 함수가 돌려주는 "정규화된 결과"만 받는다. 자세한 연결 위치는 docs/ad-efficiency.md 참고.
//  - 네이버는 서버 함수 ad-sync-naver(supabase/functions)를 불러 결과를 받는다. 키가 없으면 "연결 안 됨"으로 알린다. 당근은 아직 CSV만 쓴다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdApi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NOT_CONNECTED = { connected: false, rows: [], message: 'API가 아직 연결되지 않았어요. CSV 올리기나 직접 입력으로 넣어 주세요.' };

  const toInt = (value) => { const n = Math.round(Number(value)); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const text = (value) => (value === null || value === undefined ? '' : String(value).trim());
  const toDate = (value) => {
    const digits = text(value).replace(/[^\d]/g, '');
    return digits.length >= 8 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}` : '';
  };

  // 매체마다 다른 원본 이름을 공통 형식으로 바꾼다. 알 수 없는 값은 0/빈 문자열로 두고 임의로 만들어 내지 않는다.
  // raw 예시(네이버): { statDt, campaign, adgroup, keyword, regionName, impCnt, clkCnt, salesAmt, ... }
  //     raw 예시(당근): { date, campaignName, adSetName, creativeName, region, views, clicks, cost, chats, directionClicks, couponUses, ... }
  function normalizeAdPerformance(raw, platform, syncedAt) {
    const isNaver = platform === 'naver';
    return {
      date: toDate(isNaver ? raw.statDt : raw.date),
      platform,
      campaign_name: text(isNaver ? raw.campaign : raw.campaignName),
      ad_group_name: text(isNaver ? raw.adgroup : raw.adSetName),
      creative_or_keyword: text(isNaver ? raw.keyword : raw.creativeName),
      target_region: text(isNaver ? raw.regionName : raw.region) || '기타', // 지역 구분이 없으면 기타(DB는 빈 값을 받지 않는다)
      time_slot: text(raw.timeSlot) || 'all',
      impressions: toInt(isNaver ? raw.impCnt : raw.views),
      clicks: toInt(isNaver ? raw.clkCnt : raw.clicks),
      spend: toInt(isNaver ? raw.salesAmt : raw.cost),
      inquiries: toInt(isNaver ? raw.inquiryCnt : raw.chats),
      calls: toInt(isNaver ? raw.callCnt : raw.callClicks),
      directions: toInt(isNaver ? raw.directionCnt : raw.directionClicks),
      coupon_uses: toInt(isNaver ? raw.couponCnt : raw.couponUses),
      conversions: toInt(isNaver ? raw.ccnt : raw.conversions),
      source_type: 'api',
      synced_at: syncedAt || new Date().toISOString()
    };
  }

  // 화면 저장용(ad_performance 테이블 열 이름)으로 바꾼다.
  function toDbRow(normalized) {
    const { date, ...rest } = normalized;
    return { perf_date: date, ...rest };
  }

  // 서버 함수(Supabase Edge Function ad-sync-naver)를 부르는 쪽. invoke(name, body) → { status, body } 는 화면(ad-view.js)이 넣어 준다.
  // API 키는 서버 함수의 Secrets에만 있고, 여기서는 정리된 결과만 받는다.
  async function callSync(invoke, payload) {
    if (typeof invoke !== 'function') return { ...NOT_CONNECTED };
    let result;
    try { result = await invoke('ad-sync-naver', payload); }
    catch { return { connected: false, rows: [], message: '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.' }; }
    const { status, body } = result || {};
    if (status === 404) return { connected: false, rows: [], message: '서버 연결 도구가 아직 설치되지 않았어요. CSV 올리기나 직접 입력을 쓰세요.' };
    if (status === 401 || status === 403) return { connected: false, rows: [], message: '관리자로 로그인한 상태에서만 쓸 수 있어요.' };
    if (!body || typeof body !== 'object') return { connected: false, rows: [], message: '서버 응답을 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
    if (body.connected === false) return { connected: false, rows: [], message: body.message || NOT_CONNECTED.message };
    if (body.error) return { connected: true, rows: [], message: body.message || '가져오지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
    return { connected: true, body };
  }

  // 키가 등록됐는지만 확인한다(네이버에는 요청하지 않는다).
  async function checkNaverStatus(invoke) {
    const result = await callSync(invoke, { action: 'status' });
    return { connected: result.connected === true, message: result.message || '' };
  }

  // 기간 안의 네이버 성과를 받아 공통 형식 줄로 바꿔 돌려준다. 날짜를 알 수 없어 제외된 줄 수는 skipped로 알린다.
  async function fetchNaverAdsPerformance({ from, to } = {}, invoke) {
    const result = await callSync(invoke, { from, to });
    if (!result.body) return { connected: result.connected, rows: [], message: result.message };
    const syncedAt = new Date().toISOString();
    const rows = (Array.isArray(result.body.rows) ? result.body.rows : []).map((raw) => normalizeAdPerformance(raw, 'naver', syncedAt)).filter((row) => row.date && row.campaign_name);
    return { connected: true, rows, skipped: toInt(result.body.skipped), failed: toInt(result.body.failed), truncated: result.body.truncated === true, message: '' };
  }
  // 시간대·기기·지역·요일·평균 순위(저장하지 않고 화면에서 바로 본다). 값이 없으면 detail은 null.
  async function fetchNaverDetail({ from, to } = {}, invoke) {
    const result = await callSync(invoke, { action: 'detail', from, to });
    const detail = result.body?.detail || null;
    return { connected: result.connected, detail, failed: toInt(result.body?.failed), message: detail ? '' : result.message || '자세한 값을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.' };
  }
  async function fetchDaangnAdsPerformance(/* { from, to } */) { return { ...NOT_CONNECTED }; }

  // 관리자 인증은 서버 함수에서 확인하며 비밀값은 브라우저로 전달하지 않는다.
  async function fetchGoogleDetail({ from, to } = {}, invoke) {
    if (typeof invoke !== 'function') return { connected: false, detail: null, message: '구글 광고가 아직 연결되지 않았어요.' };
    try {
      const { status, body } = await invoke('ad-sync-google', { from, to }) || {};
      if (status === 404) return { connected: false, detail: null, message: '구글 광고 연결을 아직 준비하고 있어요.' };
      if (status === 401 || status === 403) return { connected: false, detail: null, message: '관리자로 로그인한 상태에서 확인해 주세요.' };
      if (!body || typeof body !== 'object') return { connected: false, detail: null, message: '구글 광고 연결 상태를 확인하지 못했어요.' };
      if (body.connected === false) return { connected: false, detail: null, message: body.message || '구글 광고가 아직 연결되지 않았어요.' };
      if (!body.detail) return { connected: true, detail: null, message: body.message || '구글 광고를 불러오지 못했어요.' };
      return { connected: true, detail: body.detail, message: body.message || '' };
    } catch { return { connected: false, detail: null, message: '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.' }; }
  }

  function readObservations({ platform, range, rows = [], status = 'ready', detail, fetchedAt = null, today }) {
    const evidence = { source: platform, from: range?.from || '', to: range?.to || '', timeZone: '', fetchedAt, coverage: 'unverified', currency: '', metrics: { impressions: null, clicks: null, spend: null, conversions: null }, conditions: '', pc: null, mobile: null };
    const result = (state, issues = []) => ({ state, issues, evidence });
    if (!range || status !== 'ready') return result(status === 'error' ? 'error' : 'pending');
    const known = (v) => (typeof v === 'number' || typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v)) && Number.isFinite(Number(v)) && Number(v) >= 0;
    const sum = (items, key, scale = 1) => items.length && items.every((row) => known(row[key])) ? items.reduce((total, row) => total + Number(row[key]), 0) / scale : null;
    if (platform === 'google') {
      if (!Array.isArray(detail?.rows) || !detail.rows.length) return result('pending');
      const source = detail.rows.filter((row) => row.date >= range.from && row.date <= range.to);
      if (!source.length) return result('pending');
      evidence.timeZone = detail.timeZone || '';
      evidence.currency = /^[A-Z]{3}$/.test(detail.currencyCode || '') ? detail.currencyCode : '';
      evidence.coverage = detail.truncated === true || source.length !== detail.rows.length ? 'partial' : 'reported';
      // Use only campaign/day rows. Network, location and conversion-detail totals overlap them.
      const keys = source.map((row) => `${row.date}|${row.campaignId || row.campaign || ''}`);
      if (source.some((row) => !row.campaignId && !row.campaign) || new Set(keys).size !== keys.length) return result('error', ['캠페인 일별 행을 구분할 수 없어 합계를 보류했어요.']);
      evidence.metrics = { impressions: sum(source, 'impressions'), clicks: sum(source, 'clicks'), spend: evidence.currency ? sum(source, 'costMicros', 1000000) : null, conversions: sum(source, 'conversions') };
      return result('observed', evidence.coverage === 'partial' ? ['일부 실적만 받았어요.'] : []);
    }
    // Existing detailed reports and hour/keyword totals overlap the saved daily rows.
    const active = rows.filter((row) => row.platform === platform && row.perf_date >= range.from && row.perf_date <= range.to);
    if (!active.length) return result('pending');
    const groups = new Map();
    for (const row of active) {
      const key = `${row.perf_date}|${row.campaign_name}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const scope = (row) => row.creative_or_keyword ? 'creative' : row.ad_group_name ? 'group' : 'campaign';
    const chosen = [];
    let partial = false;
    for (const group of groups.values()) {
      const daily = group.filter((row) => !row.time_slot || row.time_slot === 'all');
      const preferred = ['campaign', 'group', 'creative'].find((level) => daily.some((row) => scope(row) === level));
      const items = daily.filter((row) => scope(row) === preferred);
      const sources = new Set(items.map((row) => row.source_type || ''));
      const regions = new Set(items.map((row) => row.target_region || ''));
      if (!items.length || sources.size > 1 || (regions.size > 1 && (regions.has('기타') || regions.has('')))) { partial = true; continue; }
      chosen.push(...items);
    }
    if (!chosen.length) return result('pending', ['일별 합계로 묶을 수 있는 자료를 기다리고 있어요.']);
    const syncTimes = chosen.map((row) => Date.parse(row.synced_at || '')).filter(Number.isFinite);
    evidence.timeZone = 'Asia/Seoul';
    evidence.currency = 'KRW';
    evidence.fetchedAt = syncTimes.length ? new Date(Math.max(...syncTimes)).toISOString() : null;
    evidence.coverage = partial || range.to >= today ? 'partial' : 'unverified';
    evidence.metrics = { impressions: sum(chosen, 'impressions'), clicks: sum(chosen, 'clicks'), spend: sum(chosen, 'spend'), conversions: null };
    return result('observed', [partial ? '겹칠 수 있는 행을 제외한 일부 실적이에요.' : '저장된 행의 합계예요. 전체 기간의 마감 시각은 확인되지 않았어요.']);
  }

  return { normalizeAdPerformance, toDbRow, checkNaverStatus, fetchNaverAdsPerformance, fetchNaverDetail, fetchDaangnAdsPerformance, fetchGoogleDetail, readObservations, NOT_CONNECTED };
});
