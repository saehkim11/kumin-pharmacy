// 광고 효율 화면용 순수 함수 모음: 기간·비교, 광고 지표 계산, 직접/증분 매출, 지역 실험 계산, 관찰 문장, CSV 읽기, 샘플 데이터.
// 화면(app.js)과 Node 시험(tests/ad-core.test.cjs)이 함께 쓴다. 고객 이름·전화번호는 다루지 않는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const REGIONS = ['강동구', '하남시', '구리시', '성남시', '광주시', '남양주시', '양평군'];
  const DB_REGIONS = [...REGIONS, '기타'];
  const PLATFORM_LABELS = { naver: '네이버 검색광고', daangn: '당근' };
  const SLOT_LABELS = { all: '전체', morning: '오전(09~12시)', lunch: '점심(12~14시)', afternoon: '오후(14~17시)', evening: '저녁(17~20:30)', weekend: '주말' };
  const MIN_SALES_PER_WINDOW = 5; // 지역 실험: 지역·구간마다 이만큼의 매출 기록이 있어야 계산한다
  const MIN_SAMPLE = 5; // 직접 전환이 이보다 적으면 "표본이 적다"고 안내한다
  const NO_CONVERSION_SPEND = 20000; // 전환 없이 이만큼 쓰면 알려 준다
  const MIN_CLICKS = 10; // 클릭이 이보다 적은 지역의 순위는 참고만

  const platformLabel = (value) => PLATFORM_LABELS[value] || value || '';
  const slotLabel = (value) => SLOT_LABELS[value] || value || '';

  // ---------- 날짜(UTC 기준 계산이라 시간대에 흔들리지 않는다) ----------
  function toMs(iso) { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); }
  function fromMs(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(iso, days) { return fromMs(toMs(iso) + days * 86400000); }
  function daysBetween(fromIso, toIso) { return Math.round((toMs(toIso) - toMs(fromIso)) / 86400000); }
  function isWeekend(iso) { const day = new Date(toMs(iso)).getUTCDay(); return day === 0 || day === 6; }
  function isRealDate(iso) { return /^\d{4}-\d{2}-\d{2}$/.test(iso) && fromMs(toMs(iso)) === iso; }

  function ratio(numerator, denominator) {
    if (numerator === null || numerator === undefined || !denominator) return null;
    return numerator / denominator;
  }

  function resolveRange(preset, todayIso, custom) {
    if (preset === 'today') return { from: todayIso, to: todayIso };
    if (preset === '7d') return { from: addDays(todayIso, -6), to: todayIso };
    if (preset === '30d') return { from: addDays(todayIso, -29), to: todayIso };
    if (preset === 'month') return { from: `${todayIso.slice(0, 8)}01`, to: todayIso };
    if (preset === 'custom') {
      if (!custom || !isRealDate(custom.from || '') || !isRealDate(custom.to || '') || custom.from > custom.to) return null;
      return { from: custom.from, to: custom.to };
    }
    return null;
  }

  function previousRange(range) {
    const length = daysBetween(range.from, range.to) + 1;
    const to = addDays(range.from, -1);
    return { from: addDays(to, -(length - 1)), to };
  }

  function filterRows(rows, filter = {}) {
    return rows.filter((row) => {
      if (filter.from && row.perf_date < filter.from) return false;
      if (filter.to && row.perf_date > filter.to) return false;
      if (filter.platform && row.platform !== filter.platform) return false;
      if (filter.region && row.target_region !== filter.region) return false;
      if (filter.campaign && row.campaign_name !== filter.campaign) return false;
      if (filter.slot === 'weekend') return isWeekend(row.perf_date);
      if (filter.slot && row.time_slot !== filter.slot) return false;
      return true;
    });
  }

  const SUM_FIELDS = ['impressions', 'clicks', 'spend', 'inquiries', 'calls', 'directions', 'coupon_uses', 'conversions'];
  function summarize(rows) {
    const total = Object.fromEntries(SUM_FIELDS.map((field) => [field, 0]));
    rows.forEach((row) => SUM_FIELDS.forEach((field) => { total[field] += Number(row[field]) || 0; }));
    total.ctr = ratio(total.clicks, total.impressions);
    total.cpc = ratio(total.spend, total.clicks);
    total.actions = total.inquiries + total.calls + total.directions + total.coupon_uses;
    return total;
  }

  // 이전 기간 값이 없거나 0이면 증감률을 만들지 않는다(임의 숫자를 보이지 않는다).
  function compare(current, previous) {
    if (current === null || current === undefined || previous === null || previous === undefined || previous === 0) return { state: 'insufficient' };
    return { state: 'ok', pct: (current - previous) / previous };
  }

  const AD_PLATFORMS = ['naver', 'daangn'];
  // 직접 확인된 광고 매출만 직접 ROAS·CPA에 넣고, 직원 추정은 따로 센다. 광고가 아닌 매출(none)·기타는 넣지 않는다.
  function directMetrics(sales, spend) {
    let directCount = 0; let directRevenue = 0; let estimatedCount = 0; let estimatedRevenue = 0;
    sales.forEach((sale) => {
      if (!AD_PLATFORMS.includes(sale.platform)) return;
      if (sale.confidence === 'direct') { directCount += 1; directRevenue += Number(sale.amount) || 0; }
      else if (sale.confidence === 'estimated') { estimatedCount += 1; estimatedRevenue += Number(sale.amount) || 0; }
    });
    return { directCount, directRevenue, estimatedCount, estimatedRevenue, roas: ratio(directRevenue, spend), cpa: directCount && spend ? ratio(spend, directCount) : null };
  }

  function groupSummaries(rows, keyFn) {
    const groups = new Map();
    rows.forEach((row) => { const key = keyFn(row); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); });
    return [...groups.entries()].map(([key, list]) => ({ key, ...summarize(list) })).sort((a, b) => b.spend - a.spend || String(a.key).localeCompare(String(b.key), 'ko'));
  }

  // 지역별 표: 기본은 클릭 많은 순. 노출·클릭·광고비가 모두 0인 지역은 따로 알려 준다.
  const REGION_SORTS = {
    clicks: (a, b) => b.clicks - a.clicks || (b.ctr ?? -1) - (a.ctr ?? -1),
    ctr: (a, b) => (b.ctr ?? -1) - (a.ctr ?? -1) || b.clicks - a.clicks,
    revenue: (a, b) => (b.directRevenue || 0) - (a.directRevenue || 0) || REGION_SORTS.clicks(a, b)
  };
  function rankRegions(groups, sortKey = 'clicks') {
    const isIdle = (g) => !g.impressions && !g.clicks && !g.spend;
    const list = groups.filter((g) => !isIdle(g)).sort(REGION_SORTS[sortKey] || REGION_SORTS.clicks);
    const top = Math.max(...list.map((g) => g.ctr || 0), 0);
    return {
      active: list.map((g) => ({ ...g, lowSample: g.clicks < MIN_CLICKS, share: top ? (g.ctr || 0) / top : 0 })),
      idle: groups.filter(isIdle).map((g) => g.key)
    };
  }

  // 증감률은 이번 기간에 나온 매체가 모두 이전 기간 첫날부터 기록돼 있을 때만 믿을 수 있다.
  function previousCovered(allRows, currentRows, prevRange) {
    const platforms = [...new Set(currentRows.map((row) => row.platform))];
    return platforms.length > 0 && platforms.every((platform) => allRows.some((row) => row.platform === platform && row.perf_date <= prevRange.from));
  }

  // 추이 막대그래프: 7일 이하면 하루씩, 그보다 길면 끝 날짜부터 7일씩 묶는다. 왼쪽이 과거.
  function periodBuckets(rows, range) {
    if (!range || range.from > range.to) return [];
    const size = daysBetween(range.from, range.to) + 1 <= 7 ? 1 : 7;
    const buckets = [];
    for (let to = range.to; to >= range.from; to = addDays(to, -size)) {
      const start = addDays(to, -(size - 1));
      const from = start < range.from ? range.from : start;
      const total = summarize(rows.filter((row) => row.perf_date >= from && row.perf_date <= to));
      buckets.unshift({ from, to, days: daysBetween(from, to) + 1, impressions: total.impressions, clicks: total.clicks, spend: total.spend });
    }
    return buckets;
  }

  // 그래프의 마지막 날: 오늘(아직 안 끝난 날)과 아직 자료가 들어오지 않은 날은 0으로 보이지 않게 뺀다.
  function chartEnd(rows, rangeTo, todayIso) {
    if (!rows.length) return null;
    const lastData = rows.reduce((last, row) => (row.perf_date > last ? row.perf_date : last), '');
    return [rangeTo, addDays(todayIso, -1), lastData].sort()[0];
  }

  // 지역 × 기간 표: 기간 묶음(periodBuckets)마다 지역별 노출·클릭·클릭률. 노출 많은 지역부터, 기록 없는 지역은 뺀다.
  function regionPeriods(rows, buckets) {
    const regions = [...new Set(rows.map((row) => row.target_region))].map((region) => {
      const own = rows.filter((row) => row.target_region === region);
      const cells = buckets.map((bucket) => {
        const total = summarize(own.filter((row) => row.perf_date >= bucket.from && row.perf_date <= bucket.to));
        return { impressions: total.impressions, clicks: total.clicks, ctr: total.ctr };
      });
      return { region, cells, impressions: cells.reduce((sum, cell) => sum + cell.impressions, 0), clicks: cells.reduce((sum, cell) => sum + cell.clicks, 0) };
    }).filter((item) => item.impressions || item.clicks).sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks);
    const max = (key) => Math.max(0, ...regions.flatMap((item) => item.cells.map((cell) => cell[key])));
    return { rows: regions, maxImpressions: max('impressions'), maxClicks: max('clicks') };
  }

  // ---------- 문구 비교(A/B 테스트) ----------
  // 당근 자동 저장은 소재 칸에 광고 번호를, 메모 칸에 광고 이름을 넣는다. 화면에는 번호 대신 이름을 보여 준다.
  function creativeName(row) {
    const value = row.creative_or_keyword || '';
    return /^\d{10,}$/.test(value) ? row.memo || `광고 ${value.slice(-4)}` : value;
  }

  // 두 광고(test.ads = [기존, 새 광고])를 시작일부터 어제까지 비교한다. 시작일을 고르지 않으면 새 광고가 처음 노출된 다음 날부터.
  function abCompare(rows, test, chosenStart, todayIso) {
    const own = test.ads.map((ad) => rows.filter((row) => row.platform === 'daangn' && row.creative_or_keyword === ad.id));
    const all = own.flat();
    if (!all.length) return null;
    const shown = own[own.length - 1].filter((row) => Number(row.impressions) > 0).map((row) => row.perf_date).sort();
    const autoStart = shown.length ? addDays(shown[0], 1) : null;
    const start = chosenStart || autoStart;
    const end = chartEnd(all, addDays(todayIso, -1), todayIso);
    const days = start && end >= start ? daysBetween(start, end) + 1 : 0;
    const totals = (list, from, to) => summarize(list.filter((row) => row.perf_date >= from && row.perf_date <= to));
    const pick = (total) => ({ impressions: total.impressions, clicks: total.clicks, spend: total.spend, ctr: total.ctr });
    const weeks = [];
    for (let from = start; days && from <= end; from = addDays(from, 7)) {
      const last = addDays(from, 6); const to = last > end ? end : last;
      weeks.push({ from, to, ads: own.map((list) => pick(totals(list, from, to))) });
    }
    return {
      autoStart, start, through: end, days, weeks,
      ads: test.ads.map((ad, index) => ({ ...ad, ...pick(totals(days ? own[index] : [], start, end)) }))
    };
  }

  // ---------- 지역 실험: (집행 지역 전후 변화) - (비교 지역 전후 변화) ----------
  function metricSales(sales, region, from, to, metric) {
    return sales.filter((sale) => {
      if (sale.region !== region || sale.sale_date < from || sale.sale_date > to) return false;
      if (metric === 'ad_code_sales') return AD_PLATFORMS.includes(sale.platform) && sale.confidence === 'direct';
      return true;
    });
  }
  function metricValue(list, metric) {
    const sum = list.reduce((acc, sale) => acc + (Number(sale.amount) || 0), 0);
    if (metric === 'visits') return list.length;
    if (metric === 'avg_ticket') return list.length ? sum / list.length : 0;
    return sum;
  }
  const METRIC_LABELS = { sales: '매출', visits: '방문건수', avg_ticket: '객단가', ad_code_sales: '광고코드 매출' };

  function experimentResult(experiment, sales, todayIso) {
    const metric = experiment.metric || 'sales';
    if (!experiment.control_region) return { ok: false, reason: '비교 지역을 정해야 계산할 수 있어요.' };
    if (experiment.control_region === experiment.test_region) return { ok: false, reason: '집행 지역과 비교 지역이 같아요.' };
    if (experiment.start_date > todayIso) return { ok: false, reason: '아직 시작 전이라 계산할 수 없어요.' };
    const end = experiment.end_date < todayIso ? experiment.end_date : todayIso;
    const days = daysBetween(experiment.start_date, end) + 1;
    const beforeTo = addDays(experiment.start_date, -1);
    const beforeFrom = addDays(experiment.start_date, -days);
    const cells = {
      testBefore: metricSales(sales, experiment.test_region, beforeFrom, beforeTo, metric),
      testAfter: metricSales(sales, experiment.test_region, experiment.start_date, end, metric),
      controlBefore: metricSales(sales, experiment.control_region, beforeFrom, beforeTo, metric),
      controlAfter: metricSales(sales, experiment.control_region, experiment.start_date, end, metric)
    };
    const names = { testBefore: `${experiment.test_region} 시작 전`, testAfter: `${experiment.test_region} 시작 후`, controlBefore: `${experiment.control_region} 시작 전`, controlAfter: `${experiment.control_region} 시작 후` };
    const lacking = Object.keys(cells).filter((key) => cells[key].length < MIN_SALES_PER_WINDOW);
    if (lacking.length) {
      return { ok: false, reason: `${METRIC_LABELS[metric]} 기록이 부족해요: ${lacking.map((key) => `${names[key]} ${cells[key].length}건`).join(', ')} (구간마다 ${MIN_SALES_PER_WINDOW}건 이상 필요). 판매 화면에서 유입지역을 입력하면 쌓여요.` };
    }
    const value = Object.fromEntries(Object.keys(cells).map((key) => [key, metricValue(cells[key], metric)]));
    return {
      ok: true, metric, days, window: { from: experiment.start_date, to: end }, beforeWindow: { from: beforeFrom, to: beforeTo },
      ...value, incremental: (value.testAfter - value.testBefore) - (value.controlAfter - value.controlBefore)
    };
  }

  // 상단 "추정 증분 매출·증분 ROAS": 금액 지표(매출·광고코드 매출) 실험 중 계산 가능한 것만 합친다.
  function kpiIncremental(experiments, sales, adRows, todayIso) {
    let incremental = 0; let spend = 0; let count = 0;
    experiments.forEach((experiment) => {
      if (!['sales', 'ad_code_sales'].includes(experiment.metric || 'sales')) return;
      const result = experimentResult(experiment, sales, todayIso);
      if (!result.ok) return;
      count += 1; incremental += result.incremental;
      spend += summarize(filterRows(adRows, { from: result.window.from, to: result.window.to, region: experiment.test_region, platform: experiment.platform || '', campaign: experiment.campaign_name || '' })).spend;
    });
    if (!count) return { state: 'not_ready' };
    return { state: 'ok', incremental, spend, roas: ratio(incremental, spend), count };
  }


  // 매출 시각(KST "HH:MM")이 어느 시간대인지. 광고 시간대 밖(영업 외)은 null.
  function slotOfTime(hhmm) {
    const match = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
    if (!match) return null;
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (minutes >= 540 && minutes < 720) return 'morning';
    if (minutes >= 720 && minutes < 840) return 'lunch';
    if (minutes >= 840 && minutes < 1020) return 'afternoon';
    if (minutes >= 1020 && minutes <= 1230) return 'evening';
    return null;
  }

  // 표의 "판단 상태": 단정하지 않고 관찰 상태만 알려 준다.
  function judgeStatus(group) {
    if (!group.spend) return { id: 'none', label: '광고 없음' };
    if (group.conversions === 0 && group.spend >= NO_CONVERSION_SPEND) return { id: 'nocv', label: '전환 확인 필요' };
    if (group.conversions < MIN_SAMPLE) return { id: 'sample', label: '표본 적음 · 관찰 중' };
    const roas = ratio(group.directRevenue || 0, group.spend);
    if (roas !== null && roas >= 3) return { id: 'good', label: '효율 좋아 보임' };
    if (roas !== null && roas < 1) return { id: 'low', label: '효율 낮아 보임' };
    return { id: 'normal', label: '보통' };
  }

  // 실험 구간의 하루별 증분 매출 추정: (집행 지역 그날 값 - 전 구간 하루 평균) - (비교 지역 그날 값 - 전 구간 하루 평균). 합하면 전체 증분 매출과 같다.
  function experimentDailyIncremental(experiment, sales, todayIso) {
    const metric = experiment.metric || 'sales';
    if (!['sales', 'ad_code_sales'].includes(metric)) return null;
    const result = experimentResult(experiment, sales, todayIso);
    if (!result.ok) return null;
    const baseTest = result.testBefore / result.days;
    const baseControl = result.controlBefore / result.days;
    const out = [];
    for (let i = 0; i < result.days; i += 1) {
      const date = addDays(result.window.from, i);
      const test = metricValue(metricSales(sales, experiment.test_region, date, date, metric), metric);
      const control = metricValue(metricSales(sales, experiment.control_region, date, date, metric), metric);
      out.push({ date, value: (test - baseTest) - (control - baseControl) });
    }
    return out;
  }

  // ---------- 관찰 문장(단정·추천·보장 표현을 쓰지 않는다) ----------
  const won = (value) => `${Math.round(value).toLocaleString('ko-KR')}원`;
  function buildInsights(groups, { label = '항목' } = {}) {
    if (!groups.length) return [];
    const total = groups.reduce((acc, g) => ({ clicks: acc.clicks + g.clicks, impressions: acc.impressions + g.impressions, conversions: acc.conversions + g.conversions }), { clicks: 0, impressions: 0, conversions: 0 });
    const overallCtr = ratio(total.clicks, total.impressions);
    const overallConv = ratio(total.conversions, total.clicks);
    const out = [];
    groups.forEach((g) => {
      if (g.spend >= NO_CONVERSION_SPEND && g.conversions === 0 && g.clicks >= 20) {
        out.push({ type: 'nocv', key: g.key, text: `${g.key}: 광고비 ${won(g.spend)}을 썼지만 확인된 전환이 없습니다. 전환 입력이 빠졌는지 먼저 확인해 보세요.` });
      }
      const conv = ratio(g.conversions, g.clicks);
      if (overallCtr && overallConv && g.clicks >= 50 && g.ctr >= overallCtr * 1.5 && conv !== null && conv < overallConv * 0.5) {
        out.push({ type: 'ctr', key: g.key, text: `${g.key}: 클릭률은 높지만 클릭 대비 전환은 전체 평균보다 낮게 나타납니다. ${label}의 내용과 연결되는 안내를 함께 살펴볼 만합니다.` });
      }
      const direct = ratio(g.directRevenue, g.spend);
      const small = g.conversions > 0 && g.conversions < MIN_SAMPLE;
      if (direct !== null && direct >= 3) {
        out.push(small
          ? { type: 'sample', key: g.key, text: `${g.key}: 광고비 대비 직접 매출이 높지만 표본이 ${g.conversions}건이므로 2주 추가 관찰이 필요합니다.` }
          : { type: 'good', key: g.key, text: `${g.key}: 광고비 대비 직접 매출이 높게 나타납니다(직접 ROAS ${direct.toFixed(1)}배).` });
      } else if (small) {
        out.push({ type: 'sample', key: g.key, text: `${g.key}: 확인된 전환이 ${g.conversions}건뿐이라 표본이 ${g.conversions}건이므로 2주 추가 관찰이 필요합니다.` });
      }
    });
    return out;
  }

  // ---------- CSV ----------
  const COLUMN_ALIASES = {
    perf_date: ['date', '날짜', '일자', 'perf_date'],
    platform: ['platform', '매체'],
    campaign_name: ['campaign_name', '캠페인명', '캠페인'],
    ad_group_name: ['ad_group_name', '광고그룹', '광고그룹명'],
    creative_or_keyword: ['creative_or_keyword', '소재/키워드', '소재', '키워드', '소재키워드'],
    target_region: ['target_region', '지역', '타겟지역'],
    time_slot: ['time_slot', '시간대'],
    impressions: ['impressions', '노출수', '노출'],
    clicks: ['clicks', '클릭수', '클릭'],
    spend: ['spend', '광고비'],
    inquiries: ['inquiries', '문의수', '문의'],
    calls: ['calls', '전화클릭', '전화클릭수', '전화'],
    directions: ['directions', '길찾기', '길찾기클릭', '길찾기클릭수'],
    coupon_uses: ['coupon_uses', '쿠폰사용', '쿠폰사용수'],
    conversions: ['conversions', '전환수', '전환'],
    memo: ['memo', '메모']
  };
  const REQUIRED_COLUMNS = [['perf_date', '날짜'], ['platform', '매체'], ['campaign_name', '캠페인명'], ['target_region', '지역']];
  const NUMBER_COLUMNS = [['impressions', '노출수'], ['clicks', '클릭수'], ['spend', '광고비'], ['inquiries', '문의수'], ['calls', '전화클릭'], ['directions', '길찾기'], ['coupon_uses', '쿠폰사용'], ['conversions', '전환수']];
  const PLATFORM_INPUT = { 네이버: 'naver', '네이버 검색광고': 'naver', 네이버검색광고: 'naver', naver: 'naver', 당근: 'daangn', 당근마켓: 'daangn', daangn: 'daangn' };
  const SLOT_INPUT = { '': 'all', 전체: 'all', all: 'all', 오전: 'morning', morning: 'morning', 점심: 'lunch', lunch: 'lunch', 오후: 'afternoon', afternoon: 'afternoon', 저녁: 'evening', evening: 'evening', 주말: 'weekend', weekend: 'weekend' };

  function parseCsvRecords(text) {
    const source = String(text).replace(/^﻿/, '');
    const records = []; let cells = []; let cell = ''; let quoted = false; let line = 1; let startLine = 1; let hasContent = false;
    const endCell = () => { cells.push(cell); cell = ''; };
    const endRecord = () => { endCell(); if (hasContent || cells.some((value) => value.trim() !== '')) records.push({ line: startLine, cells }); cells = []; hasContent = false; };
    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i];
      if (quoted) {
        if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
        else if (ch === '"') quoted = false;
        else { cell += ch; if (ch === '\n') line += 1; }
      } else if (ch === '"') { quoted = true; hasContent = true; }
      else if (ch === ',') { endCell(); hasContent = true; }
      else if (ch === '\r') { /* \n에서 처리 */ }
      else if (ch === '\n') { endRecord(); line += 1; startLine = line; }
      else { cell += ch; hasContent = true; }
    }
    if (cell !== '' || cells.length) endRecord();
    return records;
  }

  function normalizeDate(value) {
    const match = String(value).trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
    if (!match) return null;
    const iso = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    return isRealDate(iso) ? iso : null;
  }

  function rowKey(row) {
    return [row.perf_date, row.platform, row.campaign_name, row.ad_group_name || '', row.creative_or_keyword || '', row.target_region, row.time_slot || 'all'].join('|');
  }

  function parseAdCsv(text) {
    const records = parseCsvRecords(text);
    if (!records.length) return { rows: [], errors: [], fatal: '파일이 비어 있어요. 머리글이 있는 CSV 파일을 올려 주세요.' };
    const normalizeHeader = (value) => String(value).trim().toLowerCase().replace(/\s+/g, '');
    const lookup = new Map();
    Object.entries(COLUMN_ALIASES).forEach(([field, names]) => names.forEach((name) => lookup.set(normalizeHeader(name), field)));
    const index = {};
    records[0].cells.forEach((header, position) => { const field = lookup.get(normalizeHeader(header)); if (field && index[field] === undefined) index[field] = position; });
    const missing = REQUIRED_COLUMNS.filter(([field]) => index[field] === undefined).map(([, name]) => name);
    if (missing.length) return { rows: [], errors: [], fatal: `필수 열이 없어요: ${missing.join(', ')}. 템플릿을 내려받아 같은 열 이름을 써 주세요.` };
    const rows = []; const errors = []; const seen = new Set();
    records.slice(1).forEach(({ line, cells }) => {
      const get = (field) => (index[field] === undefined ? '' : String(cells[index[field]] ?? '').trim());
      const fail = (reason) => errors.push({ line, reason });
      const perf_date = normalizeDate(get('perf_date'));
      if (!perf_date) return fail('날짜를 읽을 수 없어요(예: 2026-11-20)');
      const platform = PLATFORM_INPUT[get('platform').toLowerCase()] || PLATFORM_INPUT[get('platform')];
      if (!platform) return fail('매체는 네이버 또는 당근만 쓸 수 있어요');
      const campaign_name = get('campaign_name');
      if (!campaign_name) return fail('캠페인명이 비어 있어요');
      const target_region = get('target_region');
      if (!DB_REGIONS.includes(target_region)) return fail(`지역을 확인해 주세요(${DB_REGIONS.join('·')})`);
      const slotText = get('time_slot').toLowerCase();
      const time_slot = SLOT_INPUT[slotText] || SLOT_INPUT[get('time_slot')];
      if (!time_slot) return fail('시간대는 전체·오전·점심·오후·저녁·주말 중에서 써 주세요');
      const numbers = {};
      for (const [field, name] of NUMBER_COLUMNS) {
        const raw = get(field).replace(/,/g, '');
        if (raw === '') { numbers[field] = 0; continue; }
        if (!/^\d+$/.test(raw)) return fail(`${name}은 0 이상의 숫자(정수)로 써 주세요`);
        numbers[field] = Number(raw);
      }
      if (numbers.impressions > 0 && numbers.clicks > numbers.impressions) return fail('클릭수가 노출수보다 많아요');
      const row = {
        perf_date, platform, campaign_name, ad_group_name: get('ad_group_name'), creative_or_keyword: get('creative_or_keyword'),
        target_region, time_slot, ...numbers, source_type: 'csv', memo: get('memo') || null
      };
      const key = rowKey(row);
      if (seen.has(key)) return fail('파일 안에서 중복된 줄이에요(날짜·매체·캠페인·그룹·소재·지역·시간대가 같아요)');
      seen.add(key);
      rows.push(row);
    });
    return { rows, errors, fatal: null };
  }

  const CSV_TEMPLATE = '날짜,매체,캠페인명,광고그룹,소재/키워드,지역,시간대,노출수,클릭수,광고비,문의수,전화클릭,길찾기,쿠폰사용,전환수,메모\r\n' +
    '2026-11-20,네이버,겨울 접종 안내,기본 그룹,강아지 접종,하남시,점심,1000,50,25000,2,1,3,0,2,예시 줄(지우고 쓰세요)\r\n';

  function classifyRows(rows, existingKeys) {
    const created = []; const updated = [];
    rows.forEach((row) => (existingKeys.has(rowKey(row)) ? updated : created).push(row));
    return { created, updated };
  }

  // ---------- 샘플 데이터(화면 시험용. DB에는 넣지 않는다) ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const MOCK_QUALITY = { 강동구: 1.2, 하남시: 1.15, 구리시: 0.8, 성남시: 0.6, 광주시: 0.5, 남양주시: 0.7, 양평군: 0.3 };
  const MOCK_KEYWORDS = ['동물병원', '강아지 접종', '고양이 중성화', '반려견 건강검진'];
  const MOCK_CREATIVES = ['동네 병원 소개', '접종 안내', '진료 시간 안내'];
  const MOCK_SLOTS = ['morning', 'lunch', 'afternoon', 'evening'];

  function buildMockData(todayIso) {
    const random = mulberry32(Number(todayIso.replace(/-/g, '')));
    const between = (low, high) => low + random() * (high - low);
    const ads = []; const sales = [];
    const experimentStart = addDays(todayIso, -13);
    const mockTime = () => `${String(9 + Math.floor(random() * 11)).padStart(2, '0')}:${String(Math.floor(random() * 6) * 10).padStart(2, '0')}`; // 09:00~19:50
    for (let offset = 29; offset >= 0; offset -= 1) {
      const date = addDays(todayIso, -offset);
      REGIONS.forEach((region) => {
        const quality = MOCK_QUALITY[region];
        // 광고 없이 들어오는 기본 매출(지역별 비교에 쓰는 기록). 하남시는 실험 시작 뒤 조금 늘어난다.
        const base = 2 + Math.floor(random() * 3) + (region === '하남시' && date >= experimentStart ? 2 : 0);
        for (let i = 0; i < base; i += 1) sales.push({ sale_date: date, sale_time: mockTime(), amount: Math.round(between(20000, 50000) / 100) * 100, platform: 'none', region, confidence: 'direct', ad_code: '' });
        AD_PLATFORMS.forEach((platform) => {
          const isNaver = platform === 'naver';
          if (isNaver && region === '양평군' && offset % 6 !== 0) return; // 양평 네이버는 가끔만 집행 → 표본이 적다
          const impressions = Math.round(between(isNaver ? 500 : 1800, isNaver ? 1100 : 3200) * (0.7 + quality * 0.3));
          const clicks = Math.round(impressions * between(isNaver ? 0.035 : 0.012, isNaver ? 0.05 : 0.02));
          const spend = Math.round((clicks * between(isNaver ? 380 : 140, isNaver ? 650 : 260)) / 10) * 10;
          const noConversion = platform === 'daangn' && region === '광주시'; // 일부 캠페인은 효율이 낮다
          const conversions = noConversion ? 0 : Math.round(clicks * (isNaver ? 0.075 : 0.015) * quality * between(0.7, 1.3));
          ads.push({
            perf_date: date, platform, campaign_name: isNaver ? '검색-접종·진료' : '동네광고-병원 소개', ad_group_name: '기본',
            creative_or_keyword: isNaver ? MOCK_KEYWORDS[(offset + REGIONS.indexOf(region)) % MOCK_KEYWORDS.length] : MOCK_CREATIVES[(offset + REGIONS.indexOf(region)) % MOCK_CREATIVES.length],
            target_region: region, time_slot: MOCK_SLOTS[Math.floor(random() * MOCK_SLOTS.length)],
            impressions, clicks, spend,
            inquiries: Math.round(clicks * (isNaver ? 0.04 : 0.025) * quality), calls: Math.round(clicks * (isNaver ? 0.05 : 0.02) * quality),
            directions: Math.round(clicks * (isNaver ? 0.08 : 0.13) * quality), coupon_uses: Math.round(clicks * 0.01 * quality),
            conversions, source_type: 'manual', memo: null, synced_at: null
          });
          for (let i = 0; i < conversions; i += 1) {
            const direct = random() < 0.75;
            sales.push({ sale_date: date, sale_time: mockTime(), amount: Math.round(between(25000, 70000) / 100) * 100, platform, region, confidence: direct ? 'direct' : 'estimated', ad_code: direct ? (isNaver ? '검색-접종·진료' : '동네광고-병원 소개') : '' });
          }
        });
      });
    }
    const experiments = [
      { id: -1, name: '하남시 네이버 검색 2주 시험', start_date: experimentStart, end_date: todayIso, test_region: '하남시', control_region: '구리시', platform: 'naver', campaign_name: '검색-접종·진료', daily_budget: 10000, metric: 'sales', status: 'running', result_memo: '' },
      { id: -2, name: '성남시 당근 홍보 시험', start_date: addDays(todayIso, 7), end_date: addDays(todayIso, 20), test_region: '성남시', control_region: null, platform: 'daangn', campaign_name: '동네광고-병원 소개', daily_budget: 5000, metric: 'visits', status: 'planned', result_memo: '' }
    ];
    return { ads, sales, experiments };
  }

  return {
    REGIONS, DB_REGIONS, PLATFORM_LABELS, SLOT_LABELS, METRIC_LABELS, MIN_SALES_PER_WINDOW, MIN_SAMPLE, MIN_CLICKS, CSV_TEMPLATE, rankRegions, previousCovered, periodBuckets, chartEnd, regionPeriods, creativeName, abCompare,
    platformLabel, slotLabel, addDays, daysBetween, isWeekend, ratio, resolveRange, previousRange, filterRows, summarize, compare,
    directMetrics, groupSummaries, experimentResult, kpiIncremental, slotOfTime, judgeStatus, experimentDailyIncremental, buildInsights, parseAdCsv, rowKey, classifyRows, buildMockData
  };
});
