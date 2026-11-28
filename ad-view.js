// 광고 효율 화면(관리자 전용). 계산은 ad-core.js, 연동 인터페이스는 ad-api.js, 서버 요청은 app.js의 api()/apiAll()을 쓴다.
// 고객 이름·전화번호는 읽지도 저장하지도 않는다. 광고 API 키는 이 파일에 없다(docs/ad-efficiency.md 참고).
(function () {
  'use strict';
  const Ad = window.AdCore;
  const $ = (selector) => document.querySelector(selector);

  const state = {
    mode: 'real', loaded: false, loading: false, loadError: false,
    real: { ads: [], sales: [], experiments: [] }, mock: null,
    filters: { period: '30d', from: '', to: '', platform: '', region: '', campaign: '', slot: '' },
    campaignView: 'campaign', regionSort: 'clicks', started: false
  };
  const data = () => (state.mode === 'mock' ? state.mock : state.real);
  const isMock = () => state.mode === 'mock';

  // ---------- 작은 도구 ----------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const fmtWon = (n) => (n === null || n === undefined || Number.isNaN(n) ? '—' : `${Math.round(n).toLocaleString('ko-KR')}원`);
  const fmtInt = (n) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('ko-KR'));
  const fmtPct = (n) => (n === null || n === undefined ? '—' : `${(n * 100).toFixed(1)}%`);
  const fmtRoas = (n) => (n === null || n === undefined ? '—' : `${n.toFixed(2)}배`);
  const fmtDate = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

  function makeChips(container, options, isOn, onPick) {
    container.replaceChildren(...options.map((option) => {
      const button = el('button', 'msg-choice', option.label);
      button.type = 'button';
      button.dataset.value = option.value;
      button.setAttribute('aria-pressed', String(isOn(option.value)));
      button.addEventListener('click', () => { onPick(option.value); container.querySelectorAll('.msg-choice').forEach((b) => b.setAttribute('aria-pressed', String(isOn(b.dataset.value)))); });
      return button;
    }));
  }

  // ---------- 데이터 불러오기 ----------
  async function loadReal() {
    state.loading = true; state.loadError = false;
    try {
      const [ads, attributions, experiments] = await Promise.all([
        apiAll('ad_performance?select=*&order=perf_date.asc,id.asc'),
        apiAll('sale_ad_attribution?select=sale_id,source_platform,region,confidence,ad_code,sales(sold_at,total_amount,status)&order=sale_id.asc'),
        apiAll('ad_experiments?select=*&order=start_date.desc,id.desc')
      ]);
      const sales = attributions
        .filter((row) => row.sales && row.sales.status !== 'cancelled')
        .map((row) => ({
          sale_date: MessagingCore.toKstDate(row.sales.sold_at), sale_time: MessagingCore.toKstTime(row.sales.sold_at), amount: Number(row.sales.total_amount) || 0,
          platform: row.source_platform, region: row.region || '', confidence: row.confidence, ad_code: row.ad_code || ''
        }));
      state.real = { ads, sales, experiments };
      state.loaded = true;
    } catch { state.loadError = true; }
    state.loading = false;
  }

  async function reload() { await loadReal(); renderCampaignSelect(); renderAll(); }

  // ---------- 계산 ----------
  function adFilterFor(range) {
    const f = state.filters;
    return { from: range.from, to: range.to, platform: f.platform, region: f.region, campaign: f.campaign, slot: f.slot };
  }
  const salesFilterable = () => !state.filters.campaign && !state.filters.slot;
  function salesIn(range, extra = {}) {
    const f = { platform: state.filters.platform, region: state.filters.region, ...extra };
    return data().sales.filter((sale) => sale.sale_date >= range.from && sale.sale_date <= range.to && (!f.platform || sale.platform === f.platform) && (!f.region || sale.region === f.region));
  }
  function experimentsFor(region, platform) {
    return data().experiments.filter((e) => (!region || e.test_region === region) && (!platform || !e.platform || e.platform === platform));
  }

  // ---------- 필터 ----------
  const PERIODS = [['today', '오늘'], ['7d', '최근 7일'], ['30d', '최근 30일'], ['month', '이번 달'], ['custom', '사용자 지정']];
  function renderFilters() {
    const f = state.filters;
    makeChips($('#adFilterPeriod'), PERIODS.map(([value, label]) => ({ value, label })), (v) => f.period === v, (v) => { f.period = v; $('#adCustom').hidden = v !== 'custom'; renderAll(); });
    makeChips($('#adFilterPlatform'), [{ value: '', label: '전체' }, { value: 'naver', label: '네이버 검색광고' }, { value: 'daangn', label: '당근' }], (v) => f.platform === v, (v) => { f.platform = v; renderAll(); });
    makeChips($('#adFilterRegion'), [{ value: '', label: '전체' }, ...Ad.DB_REGIONS.map((r) => ({ value: r, label: r }))], (v) => f.region === v, (v) => { f.region = v; renderAll(); });
    makeChips($('#adFilterSlot'), [{ value: '', label: '전체' }, ...['morning', 'lunch', 'afternoon', 'evening', 'weekend'].map((s) => ({ value: s, label: Ad.slotLabel(s) }))], (v) => f.slot === v, (v) => { f.slot = v; renderAll(); });
    $('#adCustom').hidden = f.period !== 'custom';
  }
  function renderCampaignSelect() {
    const select = $('#adFilterCampaign');
    const names = [...new Set(data().ads.map((r) => r.campaign_name))].sort((a, b) => a.localeCompare(b, 'ko'));
    if (state.filters.campaign && !names.includes(state.filters.campaign)) state.filters.campaign = '';
    select.replaceChildren(new Option('전체', ''), ...names.map((name) => new Option(name, name)));
    select.value = state.filters.campaign;
  }

  // ---------- 상단 상태 ----------
  function renderMode() {
    const box = $('#adMode');
    const children = [];
    if (state.loadError && !isMock()) {
      children.push(el('p', 'ad-mode-text is-warn', '광고 데이터를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'));
      const retry = el('button', 'msg-choice', '다시 불러오기'); retry.type = 'button'; retry.addEventListener('click', reload); children.push(retry);
    } else if (isMock()) {
      children.push(el('p', 'ad-mode-text is-mock', '예시 데이터예요 — 실제 광고 기록이 아니라 화면을 보여 주기 위해 만든 가상의 숫자입니다.'));
      const back = el('button', 'msg-choice', '실제 데이터 보기'); back.type = 'button'; back.id = 'adMockOff'; back.addEventListener('click', () => setMode('real')); children.push(back);
    } else if (!state.loaded) {
      children.push(el('p', 'ad-mode-text', '광고 데이터를 불러오는 중이에요…'));
    } else if (!state.real.ads.length) {
      children.push(el('p', 'ad-mode-text', '아직 입력된 광고 데이터가 없어요. 아래 "광고 데이터 넣기"에서 직접 입력하거나 CSV로 올려 주세요.'));
      const demo = el('button', 'msg-choice', '예시 데이터로 화면 보기'); demo.type = 'button'; demo.id = 'adMockOn'; demo.addEventListener('click', () => setMode('mock')); children.push(demo);
    } else {
      children.push(el('p', 'ad-mode-text', '실제로 입력한 데이터를 보고 있어요.'));
      const demo = el('button', 'msg-choice', '예시 데이터로 보기'); demo.type = 'button'; demo.id = 'adMockOn'; demo.addEventListener('click', () => setMode('mock')); children.push(demo);
    }
    box.className = `ad-mode${isMock() ? ' is-mock' : ''}`;
    box.replaceChildren(...children);
  }
  function setMode(mode) {
    state.mode = mode;
    if (mode === 'mock' && !state.mock) state.mock = Ad.buildMockData(getLocalDate());
    renderCampaignSelect(); renderAll();
  }

  // ---------- KPI ----------
  function deltaNode(result) {
    if (result.state !== 'ok') return el('span', 'ad-delta is-na', '비교 데이터 부족');
    const pct = result.pct;
    const node = el('span', `ad-delta ${pct > 0 ? 'is-up' : pct < 0 ? 'is-down' : ''}`, `전 기간 대비 ${pct > 0 ? '▲' : pct < 0 ? '▼' : ''} ${Math.abs(pct * 100).toFixed(1)}%`);
    return node;
  }
  function kpiCard(label, value, sub, delta, tip) {
    const card = el('article', 'ad-kpi-card');
    card.title = tip;
    card.append(el('p', 'ad-kpi-label', label), el('p', 'ad-kpi-value', value), el('p', 'ad-kpi-sub', sub), delta);
    return card;
  }

  function renderKpi(ctx) {
    const kpi = $('#adKpi');
    if (!ctx.range) { kpi.replaceChildren(el('p', 'msg-warning', '기간을 확인해 주세요.')); return; }
    const cur = Ad.summarize(ctx.cur); const prv = Ad.summarize(ctx.prev);
    const adCompare = (now, before) => (ctx.comparable ? Ad.compare(now, before) : { state: 'insufficient' });
    const canSales = salesFilterable();
    const curDirect = Ad.directMetrics(salesIn(ctx.range), cur.spend);
    const prvDirect = Ad.directMetrics(salesIn(ctx.prevRange), prv.spend);
    const inc = Ad.kpiIncremental(experimentsFor(state.filters.region, state.filters.platform), data().sales, data().ads, getLocalDate());
    const cards = [
      kpiCard('광고비', fmtWon(cur.spend), '선택한 기간에 쓴 돈', deltaNode(adCompare(cur.spend, prv.spend)), '광고비 합계'),
      kpiCard('노출수', fmtInt(cur.impressions), '광고가 보여진 횟수', deltaNode(adCompare(cur.impressions, prv.impressions)), '노출수 합계'),
      kpiCard('클릭수 · CTR', `${fmtInt(cur.clicks)}회`, `CTR ${fmtPct(cur.ctr)} · CPC ${fmtWon(cur.cpc)}`, deltaNode(adCompare(cur.clicks, prv.clicks)), 'CTR = 클릭수 ÷ 노출수, CPC = 광고비 ÷ 클릭수'),
      kpiCard('광고 유입 행동', `${fmtInt(cur.actions)}건`, `문의 ${fmtInt(cur.inquiries)} · 전화 ${fmtInt(cur.calls)} · 길찾기 ${fmtInt(cur.directions)} · 쿠폰 ${fmtInt(cur.coupon_uses)}`, deltaNode(adCompare(cur.actions, prv.actions)), '문의 + 전화 + 길찾기 + 쿠폰 사용'),
      canSales
        ? kpiCard('직접 확인 매출', fmtWon(curDirect.directRevenue), `직접 ROAS ${fmtRoas(curDirect.roas)} · 직접 CPA ${fmtWon(curDirect.cpa)}${curDirect.estimatedCount ? ` · 직원 추정 ${fmtWon(curDirect.estimatedRevenue)}(참고)` : ''}`, deltaNode(Ad.compare(curDirect.directRevenue, prvDirect.directRevenue)), '광고코드로 직접 확인된 매출만. 직원 추정은 따로 표시')
        : kpiCard('직접 확인 매출', '—', '캠페인·시간대로는 나눌 수 없어요', el('span', 'ad-delta is-na', '비교 데이터 부족'), '매출은 캠페인·시간대 단위로 기록되지 않아요'),
      inc.state === 'ok'
        ? kpiCard('추정 증분 매출 · 증분 ROAS', fmtWon(inc.incremental), `증분 ROAS ${fmtRoas(inc.roas)} · 실험 ${inc.count}개 기준(추정)`, el('span', 'ad-delta is-na', '비교 데이터 부족'), '(광고 지역 전후 매출 변화) − (비교 지역 같은 기간 매출 변화)')
        : kpiCard('추정 증분 매출 · 증분 ROAS', '측정 준비 중', '지역 실험과 지역별 매출 기록이 쌓이면 계산해요', el('span', 'ad-delta is-na', '비교 데이터 부족'), '비교 지역·충분한 매출 기록이 있어야 계산해요')
    ];
    kpi.replaceChildren(...cards);
    kpi.dataset.state = inc.state;
  }

  // ---------- 추이 그래프(SVG, 라이브러리 없음) ----------
  function spark(values, color) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 300 90'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'ad-spark');
    const max = Math.max(...values.map((v) => Math.abs(v)), 1);
    const hasNegative = values.some((v) => v < 0);
    const base = hasNegative ? 45 : 82;
    const scale = hasNegative ? 38 : 72;
    const step = values.length > 1 ? 296 / (values.length - 1) : 0;
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '0'); line.setAttribute('x2', '300'); line.setAttribute('y1', String(base)); line.setAttribute('y2', String(base)); line.setAttribute('class', 'ad-spark-base');
    const path = document.createElementNS(ns, 'polyline');
    path.setAttribute('fill', 'none'); path.setAttribute('stroke', color); path.setAttribute('stroke-width', '2.5'); path.setAttribute('stroke-linejoin', 'round'); path.setAttribute('vector-effect', 'non-scaling-stroke');
    path.setAttribute('points', values.map((v, i) => `${2 + i * step},${(base - (v / max) * scale).toFixed(1)}`).join(' '));
    svg.append(line, path);
    return svg;
  }
  function trendCard(title, values, dates, color, total, note) {
    const card = el('article', 'ad-trend-card');
    card.append(el('p', 'ad-trend-title', title), el('p', 'ad-trend-total', total));
    if (values) {
      const svg = spark(values, color);
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${title} ${dates[0]}부터 ${dates[dates.length - 1]}까지 추이, ${total}`);
      card.append(svg, el('p', 'ad-trend-axis', `${fmtDate(dates[0])} ~ ${fmtDate(dates[dates.length - 1])}`));
    } else card.append(el('p', 'ad-trend-empty', note));
    return card;
  }

  function renderTrend(ctx) {
    const box = $('#adTrend');
    if (!ctx.range) { box.replaceChildren(); return; }
    const dates = [];
    for (let d = ctx.range.from; d <= ctx.range.to; d = Ad.addDays(d, 1)) dates.push(d);
    const perDay = (rows, field) => dates.map((d) => rows.filter((r) => r.perf_date === d).reduce((a, r) => a + (Number(r[field]) || 0), 0));
    const hasAds = ctx.cur.length > 0;
    const spendValues = perDay(ctx.cur, 'spend'); const clickValues = perDay(ctx.cur, 'clicks');
    const canSales = salesFilterable();
    const directDay = dates.map((d) => salesIn({ from: d, to: d }).filter((s) => ['naver', 'daangn'].includes(s.platform) && s.confidence === 'direct').reduce((a, s) => a + s.amount, 0));
    let incValues = null;
    const incByDate = new Map();
    experimentsFor(state.filters.region, state.filters.platform).forEach((e) => {
      const daily = Ad.experimentDailyIncremental(e, data().sales, getLocalDate());
      if (daily) daily.forEach(({ date, value }) => incByDate.set(date, (incByDate.get(date) || 0) + value));
    });
    if (incByDate.size) incValues = dates.map((d) => Math.round(incByDate.get(d) || 0));
    box.replaceChildren(
      trendCard('광고비', hasAds ? spendValues : null, dates, '#2f6fed', hasAds ? `합계 ${fmtWon(spendValues.reduce((a, b) => a + b, 0))}` : '', '이 기간에 광고 데이터가 없어요.'),
      trendCard('클릭수', hasAds ? clickValues : null, dates, '#0f9d7a', hasAds ? `합계 ${fmtInt(clickValues.reduce((a, b) => a + b, 0))}회` : '', '이 기간에 광고 데이터가 없어요.'),
      trendCard('직접 확인 매출', canSales ? directDay : null, dates, '#c2680a', canSales ? `합계 ${fmtWon(directDay.reduce((a, b) => a + b, 0))}` : '—', '캠페인·시간대로는 나눌 수 없어요.'),
      trendCard('증분 매출(추정)', incValues, dates, '#7a4ed6', incValues ? `합계 ${fmtWon(incValues.reduce((a, b) => a + b, 0))}` : '측정 준비 중', '지역 실험이 계산 가능해지면 보여요.')
    );
  }

  // ---------- 표 ----------
  function renderTable(table, headers, rows, emptyText) {
    const thead = el('thead'); const headRow = el('tr');
    headers.forEach((header) => headRow.append(el('th', '', header)));
    thead.append(headRow);
    const tbody = el('tbody');
    if (!rows.length) {
      const tr = el('tr'); const td = el('td', 'ad-empty-cell', emptyText); td.colSpan = headers.length; tr.append(td); tbody.append(tr);
    } else rows.forEach((row) => {
      const tr = el('tr', row.className || '');
      row.cells.forEach((cell, index) => {
        const td = el('td', index === 0 ? 'ad-first' : '');
        if (cell && typeof cell === 'object' && cell.node) td.append(cell.node); else td.textContent = cell;
        if (cell && typeof cell === 'object' && cell.heat !== undefined) td.style.setProperty('--heat', String(cell.heat));
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.replaceChildren(thead, tbody);
  }
  const badge = (status) => ({ node: el('span', `ad-badge is-${status.id}`, status.label) });

  function statusFor(group, canSales) {
    const status = Ad.judgeStatus(group);
    if (!canSales && ['good', 'low', 'normal'].includes(status.id)) return { id: 'sample', label: '매출 판단 불가' };
    return status;
  }

  function renderPlatformTable(ctx) {
    if (!ctx.range) return;
    const f = state.filters; const canSales = salesFilterable();
    const rows = ['naver', 'daangn'].map((platform) => {
      const list = Ad.filterRows(data().ads, { ...adFilterFor(ctx.range), platform });
      const s = Ad.summarize(list);
      const direct = Ad.directMetrics(salesIn(ctx.range, { platform }), s.spend);
      return { className: f.platform && f.platform !== platform ? 'is-dim' : '', cells: [Ad.platformLabel(platform), fmtWon(s.spend), fmtPct(s.ctr), fmtWon(s.cpc), `${fmtInt(s.actions)}건`, `${fmtInt(s.conversions)}건`, canSales ? fmtRoas(direct.roas) : '—'] };
    });
    renderTable($('#adPlatformTable'), ['매체', '광고비', 'CTR', 'CPC', '유입 행동', '전환', '직접 ROAS'], rows, '');
  }

  function regionGroups(ctx) {
    const f = state.filters; const canSales = salesFilterable();
    const base = { ...adFilterFor(ctx.range), region: '' };
    const names = [...Ad.REGIONS];
    if (data().ads.some((r) => r.target_region === '기타')) names.push('기타');
    return names.map((region) => {
      const s = Ad.summarize(Ad.filterRows(data().ads, { ...base, region }));
      const direct = Ad.directMetrics(salesIn(ctx.range, { region }), s.spend);
      const inc = Ad.kpiIncremental(experimentsFor(region, f.platform), data().sales, data().ads, getLocalDate());
      return { key: region, ...s, directRevenue: canSales ? direct.directRevenue : null, directCount: direct.directCount, inc };
    });
  }
  function regionNameCell(group) {
    const box = el('span', 'ad-region-name', group.key);
    if (group.lowSample) box.append(el('span', 'ad-badge is-sample', '참고만'));
    return { node: box };
  }
  function ctrCell(group) {
    const box = el('span', 'ad-ctr');
    const bar = el('span', 'ad-ctr-bar'); bar.setAttribute('aria-hidden', 'true');
    const fill = el('span'); fill.style.width = `${Math.round(group.share * 100)}%`; bar.append(fill);
    box.append(bar, el('strong', '', fmtPct(group.ctr)));
    return { node: box };
  }
  const REGION_SORT_OPTIONS = [{ value: 'clicks', label: '클릭 많은 순' }, { value: 'ctr', label: '클릭률 순' }, { value: 'revenue', label: '매출 순' }];
  // 광고로 온 매출 기록이 없으면 매출 순은 누를 수 없다.
  function renderRegionSort(hasRevenue) {
    if (state.regionSort === 'revenue' && !hasRevenue) state.regionSort = 'clicks';
    const box = $('#adRegionSort');
    makeChips(box, REGION_SORT_OPTIONS, (v) => state.regionSort === v, (v) => { state.regionSort = v; renderAll(); });
    box.querySelector('[data-value="revenue"]').disabled = !hasRevenue;
    $('#adRegionSortNote').hidden = hasRevenue;
  }
  // 문의·매출·증분 칸은 값이 생긴 뒤에만 보여 준다.
  function renderRegionTable(ctx) {
    if (!ctx.range) return;
    const f = state.filters; const canSales = salesFilterable();
    const groups = regionGroups(ctx);
    const hasRevenue = canSales && groups.some((g) => g.directRevenue && (g.impressions || g.clicks || g.spend));
    renderRegionSort(hasRevenue);
    const { active, idle } = Ad.rankRegions(groups, state.regionSort);
    const hasActions = active.some((g) => g.inquiries || g.directions);
    const hasInc = active.some((g) => g.inc.state === 'ok');
    const columns = [
      ['지역', regionNameCell],
      ['노출', (g) => fmtInt(g.impressions)],
      ['클릭', (g) => fmtInt(g.clicks)],
      ['클릭률', ctrCell],
      ['클릭당 비용', (g) => fmtWon(g.cpc)],
      ['광고비', (g) => fmtWon(g.spend)],
      ...(hasActions ? [['문의 / 길찾기', (g) => `${fmtInt(g.inquiries)} / ${fmtInt(g.directions)}`]] : []),
      ...(hasRevenue ? [['직접 매출', (g) => fmtWon(g.directRevenue)]] : []),
      ...(hasInc ? [
        ['증분 매출', (g) => (g.inc.state === 'ok' ? fmtWon(g.inc.incremental) : '측정 준비 중')],
        ['증분 ROAS', (g) => (g.inc.state === 'ok' ? fmtRoas(g.inc.roas) : '측정 준비 중')],
        ['판단 상태', (g) => badge(statusFor({ spend: g.spend, conversions: g.conversions, directRevenue: g.directRevenue || 0 }, canSales))]
      ] : [])
    ];
    const rows = active.map((g) => ({ className: f.region && f.region !== g.key ? 'is-dim' : '', cells: columns.map(([, cell]) => cell(g)) }));
    renderTable($('#adRegionTable'), columns.map(([header]) => header), rows, '이 기간에 광고가 나간 지역이 없어요.');
    const idleNote = $('#adRegionIdle');
    idleNote.hidden = !idle.length;
    idleNote.textContent = idle.length ? `광고 기록이 없는 지역: ${idle.join(' · ')}` : '';
    state.regionGroups = groups;
  }

  function codeRevenue(range, key) {
    const lowered = key.trim().toLowerCase();
    return salesIn(range).filter((s) => ['naver', 'daangn'].includes(s.platform) && s.confidence === 'direct' && s.ad_code && s.ad_code.trim().toLowerCase() === lowered).reduce((a, s) => a + s.amount, 0);
  }
  function campaignGroups(ctx) {
    const keyFn = state.campaignView === 'campaign' ? (r) => r.campaign_name : (r) => r.creative_or_keyword || r.ad_group_name || '(이름 없음)';
    return Ad.groupSummaries(ctx.cur, keyFn).map((g) => {
      const revenue = codeRevenue(ctx.range, g.key);
      return { ...g, directRevenue: revenue };
    });
  }
  function renderCampaignTable(ctx) {
    if (!ctx.range) return;
    makeChips($('#adCampaignView'), [{ value: 'campaign', label: '캠페인별' }, { value: 'creative', label: '키워드·소재별' }], (v) => state.campaignView === v, (v) => { state.campaignView = v; renderAll(); });
    const groups = campaignGroups(ctx);
    const anyCode = salesIn(ctx.range).some((s) => s.ad_code);
    const rows = groups.map((g) => ({ cells: [g.key, fmtWon(g.spend), fmtInt(g.clicks), fmtPct(g.ctr), `${fmtInt(g.conversions)}건`, anyCode ? fmtWon(g.directRevenue) : '—', anyCode ? fmtRoas(Ad.ratio(g.directRevenue, g.spend)) : '—'] }));
    renderTable($('#adCampaignTable'), [state.campaignView === 'campaign' ? '캠페인' : '키워드·소재', '광고비', '클릭', 'CTR', '전환', '직접 매출', 'ROAS'], rows, '선택한 조건에 광고 데이터가 없어요.');
    $('#adCampaignNote').textContent = anyCode ? '직접 매출은 판매 화면에 입력한 광고코드가 캠페인(또는 키워드·소재) 이름과 같은 매출만 더해요.' : '광고코드를 입력한 매출이 아직 없어서 직접 매출·ROAS는 —로 보여요.';
    state.campaignGroups = groups;
    state.creativeGroups = state.campaignView === 'creative' ? groups : Ad.groupSummaries(ctx.cur, (r) => r.creative_or_keyword || r.ad_group_name || '(이름 없음)').map((g) => ({ ...g, directRevenue: codeRevenue(ctx.range, g.key) }));
  }

  function renderSlotTable(ctx) {
    if (!ctx.range) return;
    const base = { ...adFilterFor(ctx.range), slot: '' };
    const slots = ['morning', 'lunch', 'afternoon', 'evening', 'weekend'];
    const data2 = slots.map((slot) => {
      const s = Ad.summarize(Ad.filterRows(data().ads, { ...base, slot }));
      const revenue = state.filters.campaign ? null : salesIn(ctx.range).filter((sale) => ['naver', 'daangn'].includes(sale.platform) && sale.confidence === 'direct' && (slot === 'weekend' ? Ad.isWeekend(sale.sale_date) : Ad.slotOfTime(sale.sale_time) === slot)).reduce((a, sale) => a + sale.amount, 0);
      return { slot, s, revenue };
    });
    const info = Ad.slotInfo(Ad.filterRows(data().ads, base));
    const slotNote = $('#adSlotUnknown');
    slotNote.hidden = !info.unknownSpend;
    slotNote.textContent = !info.unknownSpend ? '' : info.known
      ? `시간대 구분 없이 들어온 광고비 ${fmtWon(info.unknownSpend)}은 시간대 칸에 나누지 못했어요(주말 칸은 날짜로 계산해요).`
      : '이 기간 광고 기록은 시간대 구분 없이 들어왔어요. —는 0원이 아니라 알 수 없다는 뜻이에요(주말 칸은 날짜로 계산해요).';
    const maxSpend = Math.max(...data2.map((d) => d.s.spend), 1); const maxRevenue = Math.max(...data2.map((d) => d.revenue || 0), 1);
    const rows = data2.map(({ slot, s, revenue }) => {
      const known = slot === 'weekend' || info.known;
      return {
      className: state.filters.slot && state.filters.slot !== slot ? 'is-dim' : '',
      cells: [Ad.slotLabel(slot), known ? { node: document.createTextNode(fmtWon(s.spend)), heat: (s.spend / maxSpend).toFixed(2) } : '—', known ? fmtInt(s.clicks) : '—', known ? `${fmtInt(s.conversions)}건` : '—',
        revenue === null ? '—' : { node: document.createTextNode(fmtWon(revenue)), heat: ((revenue || 0) / maxRevenue).toFixed(2) }]
      };
    });
    renderTable($('#adSlotTable'), ['시간대', '광고비', '클릭', '전환', '직접 확인 매출'], rows, '');
  }

  function renderInsights(ctx) {
    const list = $('#adInsights'); const empty = $('#adInsightsEmpty');
    if (!ctx.range) { list.replaceChildren(); return; }
    const canSales = salesFilterable();
    const regions = (state.regionGroups || []).filter((g) => g.spend > 0).map((g) => ({ ...g, directRevenue: g.directRevenue || 0 }));
    const lines = [
      ...Ad.buildInsights(regions, { label: '지역' }),
      ...Ad.buildInsights((state.campaignGroups || []).map((g) => ({ ...g, key: `캠페인 ${g.key}` })), { label: '캠페인' }),
      ...Ad.buildInsights((state.creativeGroups || []).map((g) => ({ ...g, key: `소재·키워드 ${g.key}` })), { label: '소재' })
    ].filter((line) => canSales || line.type === 'nocv' || line.type === 'sample');
    const unique = []; lines.forEach((line) => { if (!unique.some((u) => u.text === line.text)) unique.push(line); });
    list.replaceChildren(...unique.slice(0, 12).map((line) => el('li', `ad-insight is-${line.type}`, line.text)));
    empty.hidden = unique.length > 0;
  }

  function renderSource(ctx) {
    const note = $('#adSource');
    if (isMock()) { note.textContent = '데이터 출처: 예시(가상) 데이터'; return; }
    if (!ctx.range) { note.textContent = ''; return; }
    const counts = { api: 0, csv: 0, manual: 0 };
    ctx.cur.forEach((row) => { counts[row.source_type] = (counts[row.source_type] || 0) + 1; });
    note.textContent = `데이터 출처(선택 기간): API 연동 ${counts.api}건 · CSV ${counts.csv}건 · 직접 입력 ${counts.manual}건`;
  }

  // ---------- 지역 실험 ----------
  const METRICS = [['sales', '매출'], ['visits', '방문건수'], ['avg_ticket', '객단가'], ['ad_code_sales', '광고코드 매출']];
  const STATUSES = [['planned', '계획'], ['running', '진행'], ['done', '종료']];
  const unitOf = (metric) => (metric === 'visits' ? '건' : '원');
  const fmtMetric = (metric, value) => (metric === 'visits' ? `${fmtInt(value)}건` : fmtWon(value));

  async function patchExperiment(id, body) {
    const response = await api(`ad_experiments?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error('save');
  }
  function renderExperiments() {
    const box = $('#adExperimentList');
    const list = data().experiments;
    if (!list.length) { box.replaceChildren(el('p', 'empty-message', '아직 만든 실험이 없어요. 아래에서 새 실험을 만들어 주세요.')); return; }
    const today = getLocalDate();
    box.replaceChildren(...list.map((e) => {
      const card = el('article', 'ad-exp');
      card.dataset.id = String(e.id);
      const head = el('div', 'ad-exp-head');
      head.append(el('strong', '', e.name), el('span', 'ad-badge is-normal', STATUSES.find(([v]) => v === e.status)?.[1] || e.status));
      const meta = el('p', 'msg-hint', `${e.start_date} ~ ${e.end_date} · 광고 ${e.test_region} · 비교 ${e.control_region || '정하지 않음'} · ${e.platform ? Ad.platformLabel(e.platform) : '매체 전체'}${e.campaign_name ? ` · ${e.campaign_name}` : ''}${e.daily_budget ? ` · 하루 ${fmtWon(Number(e.daily_budget))}` : ''} · 비교 지표 ${Ad.METRIC_LABELS[e.metric]}`);
      const result = Ad.experimentResult(e, data().sales, today);
      const resultBox = el('div', `ad-exp-result${result.ok ? ' is-ok' : ' is-blocked'}`);
      if (result.ok) {
        resultBox.append(
          el('p', '', `${e.test_region}: ${fmtMetric(e.metric, result.testBefore)} → ${fmtMetric(e.metric, result.testAfter)} · ${e.control_region}: ${fmtMetric(e.metric, result.controlBefore)} → ${fmtMetric(e.metric, result.controlAfter)} (시작 전 ${result.days}일 → 시작 후 ${result.days}일)`),
          el('p', 'ad-exp-big', `추정 증분 ${fmtMetric(e.metric, result.incremental)}`)
        );
        if (['sales', 'ad_code_sales'].includes(e.metric)) {
          const k = Ad.kpiIncremental([e], data().sales, data().ads, today);
          resultBox.append(el('p', 'msg-hint', `실험 구간 광고비 ${fmtWon(k.spend)} · 증분 ROAS ${fmtRoas(k.roas)} (추정값이며 정확한 효과를 보장하지 않아요)`));
        }
      } else resultBox.append(el('p', '', `계산하지 않았어요: ${result.reason}`));
      card.append(head, meta, resultBox);
      if (!isMock()) {
        const actions = el('div', 'msg-choices');
        STATUSES.forEach(([value, label]) => {
          const button = el('button', 'msg-choice', label); button.type = 'button'; button.setAttribute('aria-pressed', String(e.status === value));
          button.addEventListener('click', async () => { try { await patchExperiment(e.id, { status: value }); await reload(); } catch { meta.textContent = '상태를 바꾸지 못했어요. 다시 눌러 주세요.'; } });
          actions.append(button);
        });
        const memo = el('textarea', 'ad-exp-memo'); memo.rows = 2; memo.maxLength = 500; memo.value = e.result_memo || ''; memo.placeholder = '결과 메모'; memo.setAttribute('aria-label', '결과 메모');
        const saveMemo = el('button', 'msg-choice', '메모 저장'); saveMemo.type = 'button';
        saveMemo.addEventListener('click', async () => { try { await patchExperiment(e.id, { result_memo: memo.value.trim() || null }); saveMemo.textContent = '저장했어요'; } catch { saveMemo.textContent = '저장 못 했어요'; } });
        const del = el('button', 'msg-choice ad-danger', '실험 지우기'); del.type = 'button';
        const confirmBox = el('div', 'ad-confirm'); confirmBox.hidden = true;
        confirmBox.append(el('p', '', '이 실험 기록을 지울까요? 광고 데이터와 매출은 지워지지 않아요.'));
        const yes = el('button', 'msg-choice ad-danger', '지울게요'); yes.type = 'button';
        const no = el('button', 'msg-choice', '그대로 둘게요'); no.type = 'button';
        del.addEventListener('click', () => { confirmBox.hidden = false; });
        no.addEventListener('click', () => { confirmBox.hidden = true; });
        yes.addEventListener('click', async () => { const r = await api(`ad_experiments?id=eq.${e.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); if (r.ok) await reload(); else meta.textContent = '지우지 못했어요.'; });
        const confirmActions = el('div', 'msg-choices'); confirmActions.append(yes, no); confirmBox.append(confirmActions);
        const memoRow = el('div', 'msg-choices'); memoRow.append(saveMemo);
        card.append(actions, memo, memoRow, del, confirmBox);
      }
      return card;
    }));
  }

  function initExperimentForm() {
    const form = { test: '', control: '', platform: '', metric: 'sales', status: 'planned' };
    const regionOptions = (withNone) => [...(withNone ? [{ value: '', label: '정하지 않음' }] : []), ...Ad.REGIONS.map((r) => ({ value: r, label: r }))];
    makeChips($('#adExpTest'), regionOptions(false), (v) => form.test === v, (v) => { form.test = v; });
    makeChips($('#adExpControl'), regionOptions(true), (v) => form.control === v, (v) => { form.control = v; });
    makeChips($('#adExpPlatform'), [{ value: '', label: '전체' }, { value: 'naver', label: '네이버 검색광고' }, { value: 'daangn', label: '당근' }], (v) => form.platform === v, (v) => { form.platform = v; });
    makeChips($('#adExpMetric'), METRICS.map(([value, label]) => ({ value, label })), (v) => form.metric === v, (v) => { form.metric = v; });
    makeChips($('#adExpStatus'), STATUSES.map(([value, label]) => ({ value, label })), (v) => form.status === v, (v) => { form.status = v; });
    $('#adExperimentForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const warn = $('#adExpWarn'); warn.hidden = true;
      const fail = (text) => { warn.textContent = text; warn.hidden = false; };
      if (isMock()) return fail('예시 데이터를 보는 중에는 저장할 수 없어요.');
      const name = $('#adExpName').value.trim(); const start = $('#adExpStart').value; const end = $('#adExpEnd').value;
      if (!name) return fail('실험 이름을 써 주세요.');
      if (!start || !end) return fail('시작일과 종료일을 골라 주세요.');
      if (end < start) return fail('종료일이 시작일보다 빨라요.');
      if (!form.test) return fail('광고하는 지역을 골라 주세요.');
      if (form.control && form.control === form.test) return fail('광고하는 지역과 비교 지역이 같아요.');
      const budgetText = $('#adExpBudget').value.replace(/,/g, '').trim();
      if (budgetText && !/^\d+$/.test(budgetText)) return fail('하루 예산은 숫자로 써 주세요.');
      const body = {
        name, start_date: start, end_date: end, test_region: form.test, control_region: form.control || null, platform: form.platform || null,
        campaign_name: $('#adExpCampaign').value.trim() || null, daily_budget: budgetText ? Number(budgetText) : null, metric: form.metric, status: form.status,
        result_memo: $('#adExpMemo').value.trim() || null, created_by: currentUser?.id || null
      };
      const button = $('#adExpSave'); button.disabled = true;
      try {
        const response = await api('ad_experiments', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) });
        if (!response.ok) return fail('저장하지 못했어요. 입력한 내용을 확인해 주세요.');
        $('#adExperimentForm').reset(); form.test = ''; form.control = ''; form.platform = ''; form.metric = 'sales'; form.status = 'planned';
        initExperimentChipsRefresh();
        await reload();
      } catch { fail('연결이 끊겼어요. 다시 눌러 주세요.'); } finally { button.disabled = false; }
    });
    function initExperimentChipsRefresh() {
      ['#adExpTest', '#adExpControl', '#adExpPlatform', '#adExpMetric', '#adExpStatus'].forEach((selector) => {
        const key = { '#adExpTest': 'test', '#adExpControl': 'control', '#adExpPlatform': 'platform', '#adExpMetric': 'metric', '#adExpStatus': 'status' }[selector];
        $(selector).querySelectorAll('.msg-choice').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === form[key])));
      });
    }
  }

  // ---------- 직접 입력 ----------
  const NUMBER_FIELDS = [['impressions', '노출수'], ['clicks', '클릭수'], ['spend', '광고비(원)'], ['inquiries', '문의수'], ['calls', '전화 클릭수'], ['directions', '길찾기 클릭수'], ['coupon_uses', '쿠폰 사용 수'], ['conversions', '전환수']];
  const UPSERT = 'on_conflict=perf_date,platform,campaign_name,ad_group_name,creative_or_keyword,target_region,time_slot';

  async function upsertAds(rows) {
    const body = rows.map((row) => ({ ...row, created_by: currentUser?.id || null }));
    const response = await api(`ad_performance?${UPSERT}`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error('upsert');
  }

  function initManualForm() {
    const form = { platform: 'naver', region: '', slot: 'all' };
    makeChips($('#adManPlatform'), [{ value: 'naver', label: '네이버 검색광고' }, { value: 'daangn', label: '당근' }], (v) => form.platform === v, (v) => { form.platform = v; });
    makeChips($('#adManRegion'), Ad.DB_REGIONS.map((r) => ({ value: r, label: r })), (v) => form.region === v, (v) => { form.region = v; });
    makeChips($('#adManSlot'), ['all', 'morning', 'lunch', 'afternoon', 'evening', 'weekend'].map((s) => ({ value: s, label: Ad.slotLabel(s) })), (v) => form.slot === v, (v) => { form.slot = v; });
    const grid = $('#adManNumbers');
    grid.replaceChildren(...NUMBER_FIELDS.map(([field, label]) => {
      const wrap = el('div'); const lab = el('label', '', label); lab.htmlFor = `adMan_${field}`;
      const input = el('input'); input.id = `adMan_${field}`; input.type = 'text'; input.inputMode = 'numeric'; input.placeholder = '0'; input.autocomplete = 'off';
      wrap.append(lab, input); return wrap;
    }));
    $('#adManDate').value = getLocalDate();
    let pending = null;
    const warn = $('#adManWarn'); const msg = $('#adManMsg'); const confirmBox = $('#adManConfirm');
    const fail = (text) => { warn.textContent = text; warn.hidden = false; };

    function collect() {
      const numbers = {};
      for (const [field, label] of NUMBER_FIELDS) {
        const raw = $(`#adMan_${field}`).value.replace(/,/g, '').trim();
        if (raw === '') { numbers[field] = 0; continue; }
        if (!/^\d+$/.test(raw)) return { error: `${label}은 0 이상의 숫자로 써 주세요.` };
        numbers[field] = Number(raw);
      }
      if (numbers.impressions > 0 && numbers.clicks > numbers.impressions) return { error: '클릭수가 노출수보다 많아요.' };
      const date = $('#adManDate').value; const campaign = $('#adManCampaign').value.trim();
      if (!date) return { error: '날짜를 골라 주세요.' };
      if (date > getLocalDate()) return { error: '오늘 이후 날짜는 입력할 수 없어요.' };
      if (!campaign) return { error: '캠페인명을 써 주세요.' };
      if (!form.region) return { error: '타겟 지역을 골라 주세요.' };
      return { row: { perf_date: date, platform: form.platform, campaign_name: campaign, ad_group_name: '', creative_or_keyword: $('#adManGroup').value.trim(), target_region: form.region, time_slot: form.slot, ...numbers, source_type: 'manual', memo: $('#adManMemo').value.trim() || null } };
    }
    async function save(row) {
      const button = $('#adManSave'); button.disabled = true;
      try {
        await upsertAds([row]);
        ['#adManGroup', '#adManMemo'].forEach((s) => { $(s).value = ''; });
        NUMBER_FIELDS.forEach(([field]) => { $(`#adMan_${field}`).value = ''; });
        pending = null; confirmBox.hidden = true;
        await reload(); // 숫자·표를 먼저 새로 그린 뒤 안내한다
        msg.textContent = '저장했어요. 위의 숫자와 표가 바로 바뀌었어요.';
      } catch { fail('저장하지 못했어요. 인터넷 연결과 입력 내용을 확인해 주세요.'); } finally { button.disabled = false; }
    }
    $('#adManualForm').addEventListener('submit', async (event) => {
      event.preventDefault(); warn.hidden = true; msg.textContent = ''; confirmBox.hidden = true;
      if (isMock()) return fail('예시 데이터를 보는 중에는 저장할 수 없어요.');
      const result = collect();
      if (result.error) return fail(result.error);
      const exists = state.real.ads.some((r) => Ad.rowKey(r) === Ad.rowKey(result.row));
      if (exists) { pending = result.row; confirmBox.hidden = false; return; }
      await save(result.row);
    });
    $('#adManConfirmYes').addEventListener('click', () => { if (pending) save(pending); });
    $('#adManConfirmNo').addEventListener('click', () => { pending = null; confirmBox.hidden = true; msg.textContent = '그대로 두었어요.'; });
    state.refreshCampaignChips = () => {
      const names = [...new Set(state.real.ads.map((r) => r.campaign_name))].slice(-6).reverse();
      $('#adManCampaignChips').replaceChildren(...names.map((name) => { const b = el('button', 'msg-choice', name); b.type = 'button'; b.addEventListener('click', () => { $('#adManCampaign').value = name; }); return b; }));
    };
  }

  // ---------- CSV ----------
  function initCsv() {
    $('#adCsvTemplate').addEventListener('click', () => {
      const blob = new Blob([`﻿${Ad.CSV_TEMPLATE}`], { type: 'text/csv;charset=utf-8' });
      const link = el('a'); link.href = URL.createObjectURL(blob); link.download = '광고성과_템플릿.csv';
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
    const result = $('#adCsvResult');
    $('#adCsvFile').addEventListener('change', async (event) => {
      const file = event.target.files[0]; event.target.value = '';
      result.hidden = false; result.replaceChildren();
      if (!file) { result.hidden = true; return; }
      if (isMock()) { result.append(el('p', 'msg-warning', '예시 데이터를 보는 중에는 올릴 수 없어요.')); return; }
      if (file.size > 2 * 1024 * 1024) { result.append(el('p', 'msg-warning', '파일이 너무 커요(2MB 이하). 기간을 나눠서 올려 주세요.')); return; }
      let parsed;
      try { parsed = Ad.parseAdCsv(await file.text()); } catch { result.append(el('p', 'msg-warning', '파일을 읽지 못했어요.')); return; }
      if (parsed.fatal) { result.append(el('p', 'msg-warning', parsed.fatal)); return; }
      let existing;
      try {
        const dates = parsed.rows.map((r) => r.perf_date).sort();
        existing = dates.length ? await apiAll(`ad_performance?select=perf_date,platform,campaign_name,ad_group_name,creative_or_keyword,target_region,time_slot&perf_date=gte.${dates[0]}&perf_date=lte.${dates[dates.length - 1]}`) : [];
      } catch { result.append(el('p', 'msg-warning', '기존 데이터를 확인하지 못해서 올리지 않았어요. 다시 시도해 주세요.')); return; }
      const { created, updated } = Ad.classifyRows(parsed.rows, new Set(existing.map(Ad.rowKey)));
      result.append(el('p', 'ad-csv-summary', `신규 ${created.length}건 · 갱신 ${updated.length}건 · 오류 ${parsed.errors.length}건`));
      if (parsed.errors.length) {
        const list = el('ul', 'ad-csv-errors');
        parsed.errors.slice(0, 20).forEach((e) => list.append(el('li', '', `${e.line}번째 줄: ${e.reason}`)));
        if (parsed.errors.length > 20) list.append(el('li', '', `… 외 ${parsed.errors.length - 20}건`));
        result.append(list, el('p', 'msg-hint', '오류 줄은 반영하지 않아요.'));
      }
      if (!parsed.rows.length) { result.append(el('p', 'msg-hint', '반영할 줄이 없어요.')); return; }
      const actions = el('div', 'msg-choices');
      const apply = el('button', 'msg-choice ad-apply', `${parsed.rows.length}건 반영하기`); apply.type = 'button';
      const cancel = el('button', 'msg-choice', '취소'); cancel.type = 'button';
      const confirmBox = el('div', 'ad-confirm'); confirmBox.hidden = true;
      confirmBox.append(el('p', '', `갱신 ${updated.length}건은 이미 있는 기록의 값을 바꿔요. 계속할까요?`));
      const yes = el('button', 'msg-choice ad-apply', '바꿔서 반영할게요'); yes.type = 'button';
      const no = el('button', 'msg-choice', '취소'); no.type = 'button';
      const confirmActions = el('div', 'msg-choices'); confirmActions.append(yes, no); confirmBox.append(confirmActions);
      async function run() {
        [apply, cancel, yes, no].forEach((b) => { b.disabled = true; });
        let done = 0;
        try {
          for (let i = 0; i < parsed.rows.length; i += 200) { const chunk = parsed.rows.slice(i, i + 200); await upsertAds(chunk); done += chunk.length; }
          await api('ad_import_batches', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ file_name: file.name.slice(0, 120), new_rows: created.length, updated_rows: updated.length, error_rows: parsed.errors.length, created_by: currentUser?.id || null }) }).catch(() => {});
          result.replaceChildren(el('p', 'ad-csv-summary', `반영했어요: 신규 ${created.length}건 · 갱신 ${updated.length}건${parsed.errors.length ? ` · 오류 ${parsed.errors.length}건은 제외` : ''}`));
          await reload();
        } catch {
          result.replaceChildren(el('p', 'msg-warning', `${done}건까지 반영하고 멈췄어요. 같은 파일을 다시 올리면 이어서 반영돼요(이미 들어간 줄은 "갱신"으로 보여요).`));
          await reload();
        }
      }
      apply.addEventListener('click', () => { if (updated.length) { confirmBox.hidden = false; apply.disabled = true; } else run(); });
      yes.addEventListener('click', run);
      const dismiss = () => { result.hidden = true; result.replaceChildren(); };
      cancel.addEventListener('click', dismiss); no.addEventListener('click', dismiss);
      actions.append(apply, cancel);
      result.append(actions, confirmBox);
    });
  }

  // 서버 함수 호출(키는 서버에만 있고, 여기서는 로그인 토큰만 보낸다).
  async function invokeFunction(name, body) {
    const response = await fetch(`${config.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers: { apikey: config.supabasePublishableKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    let parsed = null;
    try { parsed = await response.json(); } catch { /* 본문 없음 */ }
    return { status: response.status, body: parsed };
  }

  const SYNC_DAYS = 30;
  // 네이버에서 가져온 줄을 저장한다. 직접 입력·CSV로 넣은 줄은 덮어쓰지 않고 그대로 둔다(API로 가져온 줄만 새로 고침).
  async function syncNaver(resultBox) {
    const today = getLocalDate();
    const to = Ad.addDays(today, -1), from = Ad.addDays(today, -SYNC_DAYS);
    const fetched = await window.AdApi.fetchNaverAdsPerformance({ from, to }, invokeFunction);
    if (!fetched.connected || fetched.message) { resultBox.textContent = fetched.message || '네이버가 아직 연결되지 않았어요.'; return; }
    if (!fetched.rows.length) { resultBox.textContent = `${from} ~ ${to}에 가져올 성과가 없었어요.${fetched.skipped ? ` (날짜를 알 수 없는 ${fetched.skipped}줄은 제외했어요.)` : ''}`; return; }
    const rows = fetched.rows.map(window.AdApi.toDbRow);
    let existing;
    try { existing = await apiAll(`ad_performance?select=perf_date,platform,campaign_name,ad_group_name,creative_or_keyword,target_region,time_slot,source_type&platform=eq.naver&perf_date=gte.${from}&perf_date=lte.${to}`); }
    catch { resultBox.textContent = '기존 데이터를 확인하지 못해서 저장하지 않았어요. 다시 눌러 주세요.'; return; }
    const kinds = new Map(existing.map((row) => [Ad.rowKey(row), row.source_type]));
    const keep = rows.filter((row) => kinds.get(Ad.rowKey(row)) !== 'api' && kinds.has(Ad.rowKey(row)));
    const write = rows.filter((row) => !keep.includes(row));
    const refreshed = write.filter((row) => kinds.has(Ad.rowKey(row))).length;
    try { for (let i = 0; i < write.length; i += 200) await upsertAds(write.slice(i, i + 200)); }
    catch { resultBox.textContent = '저장하지 못했어요. 같은 버튼을 다시 누르면 이어서 저장돼요.'; return; }
    await reload();
    const parts = [`네이버에서 ${rows.length}줄을 가져와 ${write.length}줄을 저장했어요(새로 ${write.length - refreshed}줄 · 새로 고침 ${refreshed}줄).`];
    if (keep.length) parts.push(`직접 입력·CSV로 넣은 ${keep.length}줄은 그대로 두었어요.`);
    if (fetched.skipped) parts.push(`날짜를 알 수 없는 ${fetched.skipped}줄은 제외했어요.`);
    if (fetched.failed) parts.push(`캠페인 ${fetched.failed}개는 가져오지 못했어요. 다시 눌러 보세요.`);
    if (fetched.truncated) parts.push('캠페인이 많아 앞의 50개만 가져왔어요.');
    resultBox.textContent = parts.join(' ');
  }

  async function renderApiStatus() {
    const box = $('#adApiStatus');
    const naver = await window.AdApi.checkNaverStatus(invokeFunction);
    const daangn = await window.AdApi.fetchDaangnAdsPerformance({});
    const row = (name, status) => el('p', 'ad-api-row', `${name}: ${status.connected ? '연결됨' : '아직 연결 안 됨'}`);
    const button = el('button', 'login-button', `네이버에서 지금 가져오기 (최근 ${SYNC_DAYS}일)`);
    button.type = 'button'; button.id = 'adNaverSync';
    const result = el('p', 'msg-hint', ''); result.id = 'adNaverResult'; result.setAttribute('role', 'status');
    state.syncApiButton = () => { button.disabled = !naver.connected || isMock(); button.title = isMock() ? '예시 데이터를 끄면 쓸 수 있어요.' : ''; };
    state.syncApiButton();
    button.addEventListener('click', async () => {
      button.disabled = true; result.textContent = '네이버에서 가져오는 중이에요. 잠시만 기다려 주세요…';
      try { await syncNaver(result); } catch { result.textContent = '가져오지 못했어요. 잠시 뒤 다시 눌러 주세요.'; } finally { state.syncApiButton(); }
    });
    box.replaceChildren(
      row('네이버 검색광고', naver), ...(naver.connected || !naver.message ? [] : [el('p', 'msg-hint', naver.message)]),
      button, result,
      row('당근', daangn), el('p', 'msg-hint', '당근은 광고 관리자에서 받은 성과 보고서를 CSV로 올려 주세요.'),
      el('p', 'msg-hint', 'API 키는 이 화면이나 브라우저에 넣지 않아요. 서버(Supabase Edge Function의 비밀 설정)에만 보관하고, 이 화면은 정리된 결과만 받아요.'),
      el('p', 'msg-hint', '네이버 연결에 필요한 것: 검색광고 API 라이선스·Secret Key·고객 ID. 자세한 방법은 docs/ad-efficiency.md에 있어요.')
    );
  }

  // ---------- 전체 그리기 ----------
  function buildContext() {
    const f = state.filters;
    const range = Ad.resolveRange(f.period, getLocalDate(), { from: f.from, to: f.to });
    $('#adCustomWarn').hidden = !(f.period === 'custom' && f.from && f.to && f.from > f.to);
    if (!range) return { range: null };
    const prevRange = Ad.previousRange(range);
    const cur = Ad.filterRows(data().ads, adFilterFor(range));
    const history = Ad.filterRows(data().ads, { platform: f.platform, campaign: f.campaign });
    return { range, prevRange, cur, prev: Ad.filterRows(data().ads, adFilterFor(prevRange)), comparable: Ad.previousCovered(history, cur, prevRange) };
  }
  function renderAll() {
    if (!$('#adEfficiency')) return;
    renderMode();
    $('#adFilterNote').hidden = salesFilterable();
    const ctx = buildContext();
    renderKpi(ctx); renderTrend(ctx); renderPlatformTable(ctx); renderRegionTable(ctx); renderCampaignTable(ctx); renderSlotTable(ctx); renderInsights(ctx); renderSource(ctx);
    renderExperiments();
    const locked = isMock();
    $('#adEntryLocked').hidden = !locked;
    document.querySelectorAll('#adEntry form button, #adEntry form input, #adCsvTemplate').forEach((node) => { if (node.id !== 'adCsvTemplate') node.disabled = locked; });
    if (state.refreshCampaignChips) state.refreshCampaignChips();
    if (state.syncApiButton) state.syncApiButton();
  }

  function start() {
    if (state.started || currentProfile?.role !== 'admin' || !$('#adEfficiency')) return;
    state.started = true;
    renderFilters(); initExperimentForm(); initManualForm(); initCsv(); renderApiStatus();
    $('#adFilterCampaign').addEventListener('change', (event) => { state.filters.campaign = event.target.value; renderAll(); });
    ['#adFrom', '#adTo'].forEach((selector) => $(selector).addEventListener('input', () => { state.filters.from = $('#adFrom').value; state.filters.to = $('#adTo').value; renderAll(); }));
    $('#adNav').addEventListener('click', () => { if (!isMock()) reload(); });
    renderAll();
    reload();
  }

  window.AdView = { start };
  if (typeof currentProfile !== 'undefined' && currentProfile?.role === 'admin') start();
})();
