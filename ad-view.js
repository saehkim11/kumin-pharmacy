// 광고 효율 화면(관리자 전용). 계산은 ad-core.js, 연동 인터페이스는 ad-api.js, 서버 요청은 app.js의 api()/apiAll()을 쓴다.
// 고객 이름·전화번호는 읽지도 저장하지도 않는다. 광고 API 키는 이 파일에 없다(docs/ad-efficiency.md 참고).
(function () {
  'use strict';
  const Ad = window.AdCore;
  const $ = (selector) => document.querySelector(selector);

  const state = {
    mode: 'real', loaded: false, loading: false, loadError: false,
    real: { ads: [], sales: [], experiments: [] }, mock: null,
    filters: { period: '30d', from: '', to: '', platform: '' },
    regionSort: 'clicks', regionTrend: 'impressions', abStart: '', started: false
  };
  const data = () => (state.mode === 'mock' ? state.mock : state.real);
  // 지금 하고 있는 문구 비교. ads는 [기존 광고, 새 광고] 순서이고 id는 당근 광고 번호다. 테스트가 바뀌면 여기만 고친다.
  const AB_TEST = {
    target: 300,
    ads: [
      { id: '1765506157525343000', label: 'A', title: '강동구 굽은다리역 반려동물 약국' },
      { id: '1796038311098262000', label: 'B', title: '동물약국, 건강 부담 덜어드려요' }
    ]
  };
  const AB_START_KEY = `ad-ab-start-${AB_TEST.ads[1].id}`;
  const savedAbStart = () => { try { return localStorage.getItem(AB_START_KEY) || ''; } catch { return ''; } };
  function saveAbStart(value) {
    state.abStart = value;
    try { if (value) localStorage.setItem(AB_START_KEY, value); else localStorage.removeItem(AB_START_KEY); } catch { /* 저장이 막혀도 화면은 동작한다 */ }
    renderAll();
  }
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

  async function reload() { await loadReal(); renderAll(); }

  // ---------- 계산 ----------
  const adFilterFor = (range) => ({ from: range.from, to: range.to, platform: state.filters.platform });
  function salesIn(range, extra = {}) {
    const f = { platform: state.filters.platform, ...extra };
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
    makeChips($('#adFilterPlatform'), [{ value: '', label: '둘 다' }, { value: 'naver', label: '네이버 검색광고' }, { value: 'daangn', label: '당근' }], (v) => f.platform === v, (v) => { f.platform = v; renderAll(); });
    $('#adCustom').hidden = f.period !== 'custom';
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
      children.push(el('p', 'ad-mode-text', '아직 입력된 광고 데이터가 없어요. 아래 "광고 데이터 가져오기"에서 가져오거나 담당자에게 요청해 주세요.'));
      const demo = el('button', 'msg-choice', '예시 데이터로 화면 보기'); demo.type = 'button'; demo.id = 'adMockOn'; demo.addEventListener('click', () => setMode('mock')); children.push(demo);
    }
    // 실제 데이터를 잘 보고 있을 때는 위 안내를 숨기고, 예시 보기 버튼은 맨 아래에 둔다.
    const slot = [];
    if (!children.length) {
      const demo = el('button', 'msg-choice', '예시 데이터로 보기'); demo.type = 'button'; demo.id = 'adMockOn'; demo.addEventListener('click', () => setMode('mock')); slot.push(demo);
    }
    $('#adDemoSlot').replaceChildren(...slot);
    box.hidden = !children.length;
    box.className = `ad-mode${isMock() ? ' is-mock' : ''}`;
    box.replaceChildren(...children);
  }
  function setMode(mode) {
    state.mode = mode;
    if (mode === 'mock' && !state.mock) state.mock = Ad.buildMockData(getLocalDate());
    renderAll();
  }

  // ---------- KPI ----------
  // 비교할 수 없으면 아무것도 붙이지 않는다.
  function deltaNode(result) {
    if (result.state !== 'ok') return null;
    const pct = result.pct;
    return el('span', `ad-delta ${pct > 0 ? 'is-up' : pct < 0 ? 'is-down' : ''}`, `전 기간 대비 ${pct > 0 ? '▲' : pct < 0 ? '▼' : ''} ${Math.abs(pct * 100).toFixed(1)}%`);
  }
  function kpiCard(label, value, sub, delta) {
    const card = el('article', 'ad-kpi-card');
    card.append(el('p', 'ad-kpi-label', label), el('p', 'ad-kpi-value', value));
    if (sub) card.append(el('p', 'ad-kpi-sub', sub));
    if (delta) card.append(delta);
    return card;
  }

  // 광고비·노출·클릭은 항상, 문의·매출·증분은 값이 생겼을 때만 보여 준다.
  function renderKpi(ctx) {
    const kpi = $('#adKpi');
    if (!ctx.range) { kpi.replaceChildren(el('p', 'msg-warning', '기간을 확인해 주세요.')); return; }
    const cur = Ad.summarize(ctx.cur); const prv = Ad.summarize(ctx.prev);
    const adCompare = (now, before) => (ctx.comparable ? Ad.compare(now, before) : { state: 'insufficient' });
    const curDirect = Ad.directMetrics(salesIn(ctx.range), cur.spend);
    const prvDirect = Ad.directMetrics(salesIn(ctx.prevRange), prv.spend);
    const inc = Ad.kpiIncremental(experimentsFor('', state.filters.platform), data().sales, data().ads, getLocalDate());
    const cards = [
      kpiCard('광고비', fmtWon(cur.spend), '', deltaNode(adCompare(cur.spend, prv.spend))),
      kpiCard('노출', fmtInt(cur.impressions), '', deltaNode(adCompare(cur.impressions, prv.impressions))),
      kpiCard('클릭', `${fmtInt(cur.clicks)}회`, cur.clicks ? `한 번에 ${fmtWon(cur.cpc)} · 클릭률 ${fmtPct(cur.ctr)}` : '', deltaNode(adCompare(cur.clicks, prv.clicks)))
    ];
    if (cur.actions) cards.push(kpiCard('문의·전화·길찾기·쿠폰', `${fmtInt(cur.actions)}건`, `문의 ${fmtInt(cur.inquiries)} · 전화 ${fmtInt(cur.calls)} · 길찾기 ${fmtInt(cur.directions)} · 쿠폰 ${fmtInt(cur.coupon_uses)}`, deltaNode(adCompare(cur.actions, prv.actions))));
    if (curDirect.directCount || curDirect.estimatedCount) cards.push(kpiCard('광고로 온 매출', fmtWon(curDirect.directRevenue), `광고비의 ${fmtRoas(curDirect.roas)}${curDirect.estimatedCount ? ` · 직원 추정 ${fmtWon(curDirect.estimatedRevenue)}(참고)` : ''}`, deltaNode(Ad.compare(curDirect.directRevenue, prvDirect.directRevenue))));
    if (inc.state === 'ok') cards.push(kpiCard('광고로 늘어난 매출(추정)', fmtWon(inc.incremental), `광고비의 ${fmtRoas(inc.roas)} · 지역 실험 ${inc.count}개 기준`, null));
    kpi.replaceChildren(...cards);
    kpi.dataset.state = inc.state;
  }

  // ---------- 문구 비교 ----------
  // 숫자만 보여 주고 어느 쪽이 나은지는 사용자가 판단한다.
  function abCard(ad) {
    const card = el('article', 'ad-ab-card');
    const head = el('p', 'ad-ab-title'); head.append(el('span', 'ad-ab-label', `${ad.label}안`), el('span', '', ad.title));
    const numbers = el('dl', 'ad-ab-numbers');
    [['노출', `${fmtInt(ad.impressions)}회`], ['클릭', `${fmtInt(ad.clicks)}회`], ['클릭률', fmtPct(ad.ctr)], ['광고비', fmtWon(ad.spend)]].forEach(([name, value]) => {
      const box = el('div'); box.append(el('dt', '', name), el('dd', '', value)); numbers.append(box);
    });
    const done = ad.impressions >= AB_TEST.target;
    const bar = el('span', 'ad-ab-bar'); bar.setAttribute('aria-hidden', 'true');
    const fill = el('span'); fill.style.width = `${Math.min(100, Math.round((ad.impressions / AB_TEST.target) * 100))}%`; bar.append(fill);
    card.classList.toggle('is-done', done);
    card.append(head, numbers, bar, el('p', 'ad-ab-progress', done ? `노출 ${AB_TEST.target}회를 넘었어요` : `노출 ${fmtInt(ad.impressions)} / ${AB_TEST.target}회`));
    return card;
  }
  function renderAb() {
    const section = $('#adAbSection');
    const result = state.filters.platform === 'naver' ? null : Ad.abCompare(data().ads, AB_TEST, state.abStart, getLocalDate());
    section.hidden = !result;
    if (!result) return;
    $('#adAbPeriod').textContent = !result.start
      ? '새 광고(B안)가 처음 노출된 다음 날부터 세요. 아직 노출 기록이 없어요.'
      : result.days ? `${fmtDate(result.start)} ~ ${fmtDate(result.through)} · ${result.days}일째` : `${fmtDate(result.start)}부터 세요. 아직 저장된 기록이 없어요.`;
    $('#adAb').replaceChildren(...result.ads.map(abCard));
    $('#adAbStart').value = result.start || '';
    $('#adAbAuto').hidden = !state.abStart;
    $('#adAbWeeksWrap').hidden = !result.weeks.length;
    renderTable($('#adAbWeeks'), ['기간', ...result.ads.flatMap((ad) => [`${ad.label} 노출`, `${ad.label} 클릭`])],
      result.weeks.map((week) => ({ cells: [`${fmtDate(week.from)}~${fmtDate(week.to)}`, ...week.ads.flatMap((ad) => [fmtInt(ad.impressions), fmtInt(ad.clicks)])] })), '');
  }

  // ---------- 추이 막대그래프(라이브러리 없음) ----------
  // 좁은 칸에 들어가도록 큰 금액은 "만" 단위로 줄인다.
  const fmtShortWon = (n) => (n >= 10000 ? `${Math.round(n / 10000).toLocaleString('ko-KR')}만원` : fmtWon(n));
  const fmtShortCount = (n) => (n >= 10000 ? `${Math.round(n / 10000).toLocaleString('ko-KR')}만` : fmtInt(n));
  // 막대 한 칸: 값(필요하면 둘째 줄)과 막대. 높이는 같은 줄의 가장 큰 값을 기준으로 한다.
  // 높이를 %로 주면 값 글자와 합쳐 칸을 넘을 때 줄어들어 값이 달라도 같아 보이므로, 막대가 쓸 수 있는 px 안에서 계산한다.
  const BAR_MAX_PX = { view: 120, click: 88 };
  function barCell(kind, value, max, text, sub) {
    const cell = el('li', 'ad-bar-col');
    const bar = el('span', `ad-bar is-${kind}`); bar.style.height = `${value ? Math.max(Math.round((value / max) * BAR_MAX_PX[kind]), 4) : 0}px`; bar.setAttribute('aria-hidden', 'true');
    const label = el('span', 'ad-bar-value', text);
    if (sub) label.append(el('span', 'ad-bar-rate', sub));
    cell.append(label, bar);
    return cell;
  }
  // 지역 × 기간 표: 칸의 숫자와 색의 진하기로 어느 지역이 언제 변했는지 보여 준다.
  function regionTrend(rows, buckets) {
    const data2 = Ad.regionPeriods(rows, buckets);
    const clicksView = state.regionTrend === 'clicks';
    const max = clicksView ? data2.maxClicks : data2.maxImpressions;
    const box = el('div', 'ad-region-trend');
    const chips = el('div', 'msg-choices'); chips.id = 'adRegionTrendView'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', '지역별 표에서 볼 값');
    makeChips(chips, [{ value: 'impressions', label: '노출' }, { value: 'clicks', label: '클릭' }], (v) => state.regionTrend === v, (v) => { state.regionTrend = v; renderAll(); });
    const table = el('table', `ad-table ad-heat${clicksView ? ' is-click' : ''}`); table.id = 'adRegionTrend';
    const head = el('tr'); head.append(el('th', '', '지역'));
    buckets.forEach((b) => {
      const th = el('th'); th.append(el('span', '', fmtDate(b.from)));
      if (b.from !== b.to) th.append(el('span', '', `~${fmtDate(b.to)}`));
      head.append(th);
    });
    const thead = el('thead'); thead.append(head);
    const tbody = el('tbody');
    tbody.append(...data2.rows.map((item) => {
      const tr = el('tr'); tr.append(el('td', 'ad-first', item.region));
      item.cells.forEach((cell) => {
        const value = clicksView ? cell.clicks : cell.impressions;
        const td = el('td');
        td.append(el('span', 'ad-heat-value', clicksView ? `${fmtInt(value)}회` : fmtInt(value)));
        if (clicksView) td.append(el('span', 'ad-bar-rate', cell.ctr === null ? '—' : fmtPct(cell.ctr)));
        if (value) td.style.setProperty('--heat', (value / max).toFixed(2));
        tr.append(td);
      });
      return tr;
    }));
    table.append(thead, tbody);
    const wrap = el('div', 'table-wrap'); wrap.append(table);
    box.append(el('h4', '', '지역별'), chips, wrap, el('p', 'ad-note', clicksView ? '진할수록 클릭이 많아요 · %는 클릭률이에요 · 클릭이 몇 회 안 되면 차이는 우연일 수 있어요.' : '진할수록 노출이 많아요.'));
    return { box, wrap };
  }
  // 노출과 클릭은 크기가 많이 달라 위아래 두 줄로 나눠 그리고, 날짜와 광고비는 맨 아래에 한 번만 적는다.
  function renderTrend(ctx) {
    const box = $('#adTrend');
    if (!ctx.range) { box.replaceChildren(); return; }
    const end = Ad.chartEnd(ctx.cur, ctx.range.to, getLocalDate());
    const buckets = end ? Ad.periodBuckets(ctx.cur, { from: ctx.range.from, to: end }) : [];
    if (!buckets.length) { box.replaceChildren(el('p', 'ad-trend-empty', '이 기간에 어제까지의 광고 데이터가 없어요.')); return; }
    const daily = buckets.every((b) => b.days === 1) && buckets.length <= 7;
    const maxViews = Math.max(...buckets.map((b) => b.impressions), 1); const maxClicks = Math.max(...buckets.map((b) => b.clicks), 1);
    const line = (kind, name, cells) => { const list = el('ul', `ad-bar-line is-${kind}`); list.setAttribute('aria-label', `${daily ? '하루별' : '7일씩 묶은'} ${name}`); list.append(...cells); return list; };
    const axis = el('ul', 'ad-bar-axis');
    axis.append(...buckets.map((b) => {
      const item = el('li', 'ad-bar-col');
      const label = el('p', 'ad-bar-label'); label.append(el('span', '', fmtDate(b.from)));
      if (b.from !== b.to) label.append(el('span', '', `~${fmtDate(b.to)}`));
      item.append(label, el('p', 'ad-bar-spend', fmtShortWon(b.spend)));
      if (!daily && b.days < 7) item.append(el('p', 'ad-bar-days', `${b.days}일치`));
      return item;
    }));
    const inner = el('div', 'ad-bars-inner');
    inner.append(
      el('p', 'ad-key is-view', '노출'),
      line('view', '노출', buckets.map((b) => barCell('view', b.impressions, maxViews, fmtShortCount(b.impressions)))),
      el('p', 'ad-key is-click', '클릭 (아래 %는 클릭률)'),
      line('click', '클릭과 클릭률', buckets.map((b) => barCell('click', b.clicks, maxClicks, `${fmtInt(b.clicks)}회`, b.impressions ? fmtPct(b.clicks / b.impressions) : '—'))),
      axis
    );
    const chart = el('div', 'ad-bars');
    // 숫자가 길면 좁은 화면에서 겹치지 않게 칸을 넓히고, 상자 안에서 옆으로 밀어 본다(처음에는 최근 쪽).
    chart.classList.toggle('is-wide', buckets.some((b) => `${fmtInt(b.clicks)}회`.length > 5 || fmtShortWon(b.spend).length > 5));
    chart.append(inner);
    const byRegion = regionTrend(ctx.cur, buckets);
    box.replaceChildren(chart, el('p', 'ad-note', `${fmtDate(end)}까지예요(오늘은 빼요) · 날짜 아래 금액은 광고비예요 · 위(노출)와 아래(클릭)는 눈금이 달라요.`), byRegion.box);
    chart.scrollLeft = chart.scrollWidth;
    byRegion.wrap.scrollLeft = byRegion.wrap.scrollWidth;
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
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.replaceChildren(thead, tbody);
  }
  const badge = (status) => ({ node: el('span', `ad-badge is-${status.id}`, status.label) });

  function regionGroups(ctx) {
    const f = state.filters;
    const base = adFilterFor(ctx.range);
    const names = [...Ad.REGIONS];
    if (data().ads.some((r) => r.target_region === '기타')) names.push('기타');
    return names.map((region) => {
      const s = Ad.summarize(Ad.filterRows(data().ads, { ...base, region }));
      const direct = Ad.directMetrics(salesIn(ctx.range, { region }), s.spend);
      const inc = Ad.kpiIncremental(experimentsFor(region, f.platform), data().sales, data().ads, getLocalDate());
      return { key: region, ...s, directRevenue: direct.directRevenue, directCount: direct.directCount, inc };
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
    const groups = regionGroups(ctx);
    const hasRevenue = groups.some((g) => g.directRevenue && (g.impressions || g.clicks || g.spend));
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
        ['판단 상태', (g) => badge(Ad.judgeStatus({ spend: g.spend, conversions: g.conversions, directRevenue: g.directRevenue || 0 }))]
      ] : [])
    ];
    const rows = active.map((g) => ({ cells: columns.map(([, cell]) => cell(g)) }));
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
  // 주의 필요 문장에 쓰는 캠페인·소재별 합계(직접 매출은 광고코드가 이름과 같은 매출만).
  function namedGroups(ctx, keyFn, label) {
    return Ad.groupSummaries(ctx.cur, keyFn).map((g) => ({ ...g, key: `${label} ${g.key}`, directRevenue: codeRevenue(ctx.range, g.key) }));
  }

  // 눈에 띄는 점이 없으면 칸 전체를 숨긴다.
  function renderInsights(ctx) {
    const list = $('#adInsights');
    const regions = ctx.range ? (state.regionGroups || []).filter((g) => g.spend > 0) : [];
    const lines = ctx.range ? [
      ...Ad.buildInsights(regions, { label: '지역' }),
      ...Ad.buildInsights(namedGroups(ctx, (r) => r.campaign_name, '캠페인'), { label: '캠페인' }),
      ...Ad.buildInsights(namedGroups(ctx, (r) => Ad.creativeName(r) || r.ad_group_name || '(이름 없음)', '소재·키워드'), { label: '소재' })
    ] : [];
    const unique = []; lines.forEach((line) => { if (!unique.some((u) => u.text === line.text)) unique.push(line); });
    list.replaceChildren(...unique.slice(0, 12).map((line) => el('li', `ad-insight is-${line.type}`, line.text)));
    $('#adInsightsSection').hidden = !unique.length;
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

  // ---------- 네이버 가져오기 저장 ----------
  const UPSERT = 'on_conflict=perf_date,platform,campaign_name,ad_group_name,creative_or_keyword,target_region,time_slot';

  async function upsertAds(rows) {
    const body = rows.map((row) => ({ ...row, created_by: currentUser?.id || null }));
    const response = await api(`ad_performance?${UPSERT}`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error('upsert');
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
    box.replaceChildren(row('네이버 검색광고', naver), ...(naver.connected || !naver.message ? [] : [el('p', 'msg-hint', naver.message)]), button, result);
  }

  // ---------- 전체 그리기 ----------
  function buildContext() {
    const f = state.filters;
    const range = Ad.resolveRange(f.period, getLocalDate(), { from: f.from, to: f.to });
    $('#adCustomWarn').hidden = !(f.period === 'custom' && f.from && f.to && f.from > f.to);
    if (!range) return { range: null };
    const prevRange = Ad.previousRange(range);
    const cur = Ad.filterRows(data().ads, adFilterFor(range));
    const history = Ad.filterRows(data().ads, { platform: f.platform });
    return { range, prevRange, cur, prev: Ad.filterRows(data().ads, adFilterFor(prevRange)), comparable: Ad.previousCovered(history, cur, prevRange) };
  }
  function renderAll() {
    if (!$('#adEfficiency')) return;
    renderMode();
    const ctx = buildContext();
    renderKpi(ctx); renderAb(); renderTrend(ctx); renderRegionTable(ctx); renderInsights(ctx);
    renderExperiments();
    if (state.syncApiButton) state.syncApiButton();
  }

  function start() {
    if (state.started || currentProfile?.role !== 'admin' || !$('#adEfficiency')) return;
    state.started = true;
    state.abStart = savedAbStart();
    renderFilters(); initExperimentForm();
    // 네이버 연결 확인은 광고 효율 메뉴를 처음 열 때만 한다(다른 화면에서 서버 함수를 부르지 않는다).
    $('#adNav').addEventListener('click', renderApiStatus, { once: true });
    $('#adAbStart').addEventListener('change', () => saveAbStart($('#adAbStart').value));
    $('#adAbAuto').addEventListener('click', () => saveAbStart(''));
    ['#adFrom', '#adTo'].forEach((selector) => $(selector).addEventListener('input', () => { state.filters.from = $('#adFrom').value; state.filters.to = $('#adTo').value; renderAll(); }));
    $('#adNav').addEventListener('click', () => { if (!isMock()) reload(); });
    // 접혀 있을 때는 폭을 알 수 없으니 펼친 뒤에 최근 쪽으로 맞춘다.
    $('#adTrendWrap').addEventListener('toggle', () => { document.querySelectorAll('#adTrend .ad-bars, #adTrend .table-wrap').forEach((node) => { node.scrollLeft = node.scrollWidth; }); });
    renderAll();
    reload();
  }

  window.AdView = { start };
  if (typeof currentProfile !== 'undefined' && currentProfile?.role === 'admin') start();
})();
