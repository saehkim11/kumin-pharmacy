// 광고 효율 화면(관리자 전용). 계산은 ad-core.js, 연동 인터페이스는 ad-api.js, 서버 요청은 app.js의 api()/apiAll()을 쓴다.
// 고객 이름·전화번호는 읽지도 저장하지도 않는다. 광고 API 키는 이 파일에 없다(docs/ad-efficiency.md 참고).
(function () {
  'use strict';
  const Ad = window.AdCore;
  const $ = (selector) => document.querySelector(selector);

  const state = {
    loaded: false, loading: false, loadError: false,
    real: { ads: [], sales: [], experiments: [], daangn: [], changes: [] },
    filters: { period: '30d', from: '', to: '', platform: '' },
    regionSort: 'clicks', regionTrend: 'impressions', abStart: '', daangn: { period: '30d', sort: 'impressions', all: false }, naver: { connected: false, period: '7d', loading: false, result: null, request: 0 }, google: { key: '', request: 0, loading: false, result: null }, started: false
  };
  const data = () => state.real;
  // 지금 하고 있는 문구 비교. ads는 [기존 광고, 새 광고] 순서이고 id는 당근 광고 번호다. 테스트가 바뀌면 여기만 고친다.
  const AB_TEST = {
    target: 300,
    ads: [
      { id: '1765506157525343000', label: 'A', title: '강동구 굽은다리역 반려동물 약국' },
      { id: '1796124748222141000', label: 'B', title: '동물약국, 건강 부담 덜어드려요' }
    ]
  };
  const AB_START_KEY = `ad-ab-start-${AB_TEST.ads[1].id}`;
  const savedAbStart = () => { try { return localStorage.getItem(AB_START_KEY) || ''; } catch { return ''; } };
  function saveAbStart(value) {
    state.abStart = value;
    try { if (value) localStorage.setItem(AB_START_KEY, value); else localStorage.removeItem(AB_START_KEY); } catch { /* 저장이 막혀도 화면은 동작한다 */ }
    renderAll();
  }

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
      const [ads, attributions, experiments, daangn, changes] = await Promise.all([
        apiAll('ad_performance?select=*&order=perf_date.asc,id.asc'),
        apiAll('sale_ad_attribution?select=sale_id,source_platform,region,confidence,ad_code,sales(sold_at,total_amount,status)&order=sale_id.asc'),
        apiAll('ad_experiments?select=*&order=start_date.desc,id.desc'),
        // 당근 검색어·시간대는 없어도 나머지 화면은 보여야 한다.
        apiAll('daangn_ad_detail?select=perf_date,kind,label,impressions,clicks,spend&order=perf_date.asc,id.asc').catch(() => []),
        // 분석 기록을 못 읽으면 그 칸에서만 알려 준다(null).
        apiAll('ad_change_log?select=id,change_date,kind,memo&order=change_date.asc,id.asc').catch(() => null)
      ]);
      const sales = attributions
        .filter((row) => row.sales && row.sales.status !== 'cancelled')
        .map((row) => ({
          sale_date: MessagingCore.toKstDate(row.sales.sold_at), sale_time: MessagingCore.toKstTime(row.sales.sold_at), amount: Number(row.sales.total_amount) || 0,
          platform: row.source_platform, region: row.region || '', confidence: row.confidence, ad_code: row.ad_code || ''
        }));
      state.real = { ads, sales, experiments, daangn, changes };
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
    makeChips($('#adFilterPlatform'), [{ value: '', label: '둘 다' }, { value: 'naver', label: '네이버 검색광고' }, { value: 'daangn', label: '당근' }, { value: 'google', label: '구글' }], (v) => f.platform === v, (v) => { f.platform = v; renderAll(); });
    $('#adCustom').hidden = f.period !== 'custom';
  }

  // ---------- 상단 상태 ----------
  function renderMode() {
    const box = $('#adMode');
    const children = [];
    if (state.loadError) {
      children.push(el('p', 'ad-mode-text is-warn', '광고 데이터를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'));
      const retry = el('button', 'msg-choice', '다시 불러오기'); retry.type = 'button'; retry.addEventListener('click', reload); children.push(retry);
    } else if (!state.loaded) {
      children.push(el('p', 'ad-mode-text', '광고 데이터를 불러오는 중이에요…'));
    } else if (!state.real.ads.length) {
      children.push(el('p', 'ad-mode-text', '아직 입력된 광고 데이터가 없어요. 아래 "광고 데이터 가져오기"에서 가져오거나 담당자에게 요청해 주세요.'));
    }
    box.hidden = !children.length;
    box.replaceChildren(...children);
  }

  // ---------- KPI ----------
  // 비교할 수 없으면 아무것도 붙이지 않는다.
  function deltaNode(result) {
    if (result.state === 'zero') return el('span', 'ad-delta', `전 기간과 차이 ${result.value.toLocaleString('ko-KR')}`);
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
    const adCompare = (now, before) => (ctx.comparable ? (before === 0 ? { state: 'zero', value: now } : Ad.compare(now, before)) : { state: 'insufficient' });
    const curDirect = Ad.directMetrics(salesIn(ctx.range), cur.spend);
    const prvDirect = Ad.directMetrics(salesIn(ctx.prevRange), prv.spend);
    const inc = Ad.kpiIncremental(experimentsFor('', state.filters.platform), data().sales, data().ads, getLocalDate());
    const cards = [
      kpiCard('광고비', fmtWon(cur.spend), '', deltaNode(adCompare(cur.spend, prv.spend))),
      kpiCard('노출', fmtInt(cur.impressions), '', deltaNode(adCompare(cur.impressions, prv.impressions))),
      kpiCard('클릭', `${fmtInt(cur.clicks)}회`, cur.clicks ? `한 번에 ${fmtWon(cur.cpc)} · 클릭률 ${fmtPct(cur.ctr)}` : '', deltaNode(adCompare(cur.clicks, prv.clicks)))
    ];
    if (cur.actions) cards.push(kpiCard('문의·전화·길찾기·쿠폰', `${fmtInt(cur.actions)}건`, `문의 ${fmtInt(cur.inquiries)} · 전화 ${fmtInt(cur.calls)} · 길찾기 ${fmtInt(cur.directions)} · 쿠폰 ${fmtInt(cur.coupon_uses)}`, deltaNode(adCompare(cur.actions, prv.actions))));
    if (curDirect.directCount || curDirect.estimatedCount) cards.push(kpiCard('광고로 온 매출', fmtWon(curDirect.directRevenue), `광고비의 ${fmtRoas(curDirect.roas)}${curDirect.estimatedCount ? ` · 직원 추정 ${fmtWon(curDirect.estimatedRevenue)}(참고)` : ''}`, deltaNode(adCompare(curDirect.directRevenue, prvDirect.directRevenue))));
    if (inc.state === 'ok') cards.push(kpiCard('광고로 늘어난 매출(추정)', fmtWon(inc.incremental), `광고비의 ${fmtRoas(inc.roas)} · 지역 실험 ${inc.count}개 기준`, null));
    kpi.replaceChildren(...cards, ...(!ctx.comparable ? [el('p', 'ad-note ad-kpi-coverage', '같은 마감 시각의 자료를 확인할 수 없어 기간별 증감률은 표시하지 않아요.')] : []));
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
    renderLog();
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

  // ---------- 분석 기록(문구 비교 중에 바꾼 것) ----------
  const CHANGE_KINDS = [['bid', '입찰가'], ['photo', '사진'], ['title', '제목'], ['budget', '예산'], ['region', '지역'], ['other', '기타']];
  const kindLabel = (kind) => CHANGE_KINDS.find(([value]) => value === kind)?.[1] || kind;
  const changeText = (item) => `${kindLabel(item.kind)}${item.memo ? `: ${item.memo}` : ''}`;
  function periodCard(period) {
    const card = el('article', 'ad-log-period');
    const title = period.days ? `${fmtDate(period.from)} ~ ${fmtDate(period.to)} · ${period.days}일` : `${fmtDate(period.from)}부터 · 아직 저장된 기록이 없어요`;
    card.append(el('p', 'ad-log-title', title));
    if (period.changes.length) {
      const list = el('ul', 'ad-log-changes');
      list.append(...period.changes.map((item) => el('li', '', `${period.initial ? '시작할 때' : `${fmtDate(item.change_date)} 변경`} · ${changeText(item)}`)));
      card.append(list);
    }
    if (period.days) {
      period.ads.forEach((ad) => {
        const row = el('div', 'ad-log-ad');
        const numbers = el('dl', 'ad-log-numbers');
        [['하루 노출', ad.perDay === null ? '—' : `${Math.round(ad.perDay * 10) / 10}회`], ['노출', `${fmtInt(ad.impressions)}회`], ['클릭', `${fmtInt(ad.clicks)}회`], ['클릭률', fmtPct(ad.ctr)], ['클릭당 비용', fmtWon(ad.cpc)], ['광고비', fmtWon(ad.spend)]].forEach(([name, value]) => {
          const box = el('div'); box.append(el('dt', '', name), el('dd', '', value)); numbers.append(box);
        });
        row.append(el('span', 'ad-ab-label', `${ad.label}안`), numbers);
        card.append(row);
      });
    }
    return card;
  }
  // 지우기는 한 번 더 확인한다. 고치기는 없고 지운 뒤 다시 넣는다.
  function changeRow(item) {
    const row = el('div', 'ad-log-row'); row.dataset.id = String(item.id);
    const text = el('p', '', `${fmtDate(item.change_date)} · ${changeText(item)}`);
    const del = el('button', 'msg-choice ad-danger', '지우기'); del.type = 'button';
    const confirmBox = el('div', 'ad-confirm'); confirmBox.hidden = true;
    const yes = el('button', 'msg-choice ad-danger', '지울게요'); yes.type = 'button';
    const no = el('button', 'msg-choice', '그대로 둘게요'); no.type = 'button';
    del.addEventListener('click', () => { confirmBox.hidden = false; });
    no.addEventListener('click', () => { confirmBox.hidden = true; });
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      try {
        const response = await api(`ad_change_log?id=eq.${item.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        if (!response.ok) throw new Error('delete');
        await reload();
      } catch { yes.disabled = false; text.textContent = '지우지 못했어요. 다시 눌러 주세요.'; }
    });
    const actions = el('div', 'msg-choices'); actions.append(yes, no);
    confirmBox.append(el('p', '', '이 기록을 지울까요? 광고 성과는 지워지지 않아요.'), actions);
    row.append(text, del, confirmBox);
    return row;
  }
  function renderLog() {
    const changes = data().changes;
    const status = $('#adLogStatus');
    $('#adLogOpen').disabled = !changes;
    $('#adLogListWrap').hidden = !changes;
    if (!changes) {
      status.hidden = false; status.textContent = '기록을 불러오지 못했어요. 광고 효율 메뉴를 다시 눌러 주세요.';
      $('#adLogForm').hidden = true; $('#adLogPeriods').replaceChildren(); return;
    }
    const periods = Ad.abPeriods(data().ads, AB_TEST, changes, state.abStart, getLocalDate());
    status.hidden = periods.length > 0;
    status.textContent = '비교할 날이 저장되면 구간별 결과가 보여요. 기록은 지금도 넣을 수 있어요.';
    $('#adLogPeriods').replaceChildren(...periods.map(periodCard));
    $('#adLogList').replaceChildren(...(changes.length ? [...changes].reverse().map(changeRow) : [el('p', 'empty-message', '아직 기록이 없어요.')]));
  }
  function initLogForm() {
    const form = { kind: '' };
    const drawKinds = () => makeChips($('#adLogKind'), CHANGE_KINDS.map(([value, label]) => ({ value, label })), (v) => form.kind === v, (v) => { form.kind = v; });
    const toggle = (open) => {
      $('#adLogForm').hidden = !open; $('#adLogOpen').setAttribute('aria-expanded', String(open));
      $('#adLogOpen').textContent = open ? '닫기' : '＋ 변경 기록 추가';
      if (open) { form.kind = ''; $('#adLogForm').reset(); $('#adLogDate').value = getLocalDate(); $('#adLogWarn').hidden = true; drawKinds(); }
    };
    $('#adLogOpen').addEventListener('click', () => toggle($('#adLogForm').hidden));
    $('#adLogForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const warn = $('#adLogWarn'); warn.hidden = true;
      const fail = (text) => { warn.textContent = text; warn.hidden = false; };
      const date = $('#adLogDate').value;
      if (!form.kind) return fail('무엇을 바꿨는지 골라 주세요.');
      if (!date) return fail('바꾼 날짜를 골라 주세요.');
      const button = $('#adLogSave'); button.disabled = true;
      try {
        const response = await api('ad_change_log', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ change_date: date, kind: form.kind, memo: $('#adLogMemo').value.trim() }) });
        if (!response.ok) return fail('저장하지 못했어요. 다시 눌러 주세요.');
        toggle(false);
        await reload();
      } catch { fail('연결이 끊겼어요. 다시 눌러 주세요.'); } finally { button.disabled = false; }
    });
  }

  // ---------- 네이버 자세히 보기(저장하지 않고 바로 조회) ----------
  async function loadNaverDetail() {
    const n = state.naver;
    if (!n.connected) return;
    const request = (n.request += 1);
    const days = { today: 1, '7d': 7, '30d': 30 }[n.period];
    n.loading = true; renderNaverDetail();
    let result;
    try { result = await window.AdApi.fetchNaverDetail(Ad.naverRange(days, getLocalDate()), invokeFunction); }
    catch { result = { detail: null, message: '네이버에서 불러오지 못했어요. 기간 버튼을 다시 눌러 주세요.' }; }
    if (request !== n.request) return; // 그 사이에 다른 기간을 눌렀다
    n.loading = false; n.result = result; renderNaverDetail();
  }
  // 기기·지역은 막대 없이 숫자만 보여 준다.
  function shareStats(title, items) {
    const box = el('div', 'ad-stat'); box.append(el('h4', '', title));
    const list = el('dl');
    items.forEach((item) => {
      const row = el('div');
      row.append(el('dt', '', item.name), el('dd', '', `${fmtInt(item.impressions)}회 (${Math.round(item.share * 100)}%)${item.clicks ? ` · 클릭 ${fmtInt(item.clicks)}` : ''}`));
      list.append(row);
    });
    box.append(list);
    return box;
  }
  // 위 줄은 노출, 아래 줄은 클릭(눈금이 서로 다르다). items: [{ label, impressions, clicks }]
  function pairChart(id, name, days, clickText = (n) => `${fmtInt(n)}회`) {
    const maxViews = Math.max(...days.map((d) => d.impressions), 1); const maxClicks = Math.max(...days.map((d) => d.clicks), 1);
    const line = (kind, what, cells) => { const list = el('ul', `ad-bar-line is-${kind}`); list.setAttribute('aria-label', `${name} ${what}`); list.append(...cells); return list; };
    const axis = el('ul', 'ad-bar-axis');
    axis.append(...days.map((d) => { const item = el('li', 'ad-bar-col'); item.append(el('p', 'ad-bar-label', d.label)); return item; }));
    const inner = el('div', 'ad-bars-inner');
    inner.append(
      el('p', 'ad-key is-view', '노출'),
      line('view', '노출', days.map((d) => barCell('view', d.impressions, maxViews, fmtShortCount(d.impressions)))),
      el('p', 'ad-key is-click', '클릭'),
      line('click', '클릭', days.map((d) => barCell('click', d.clicks, maxClicks, clickText(d.clicks)))),
      axis
    );
    const chart = el('div', 'ad-bars ad-pair'); chart.id = id; chart.append(inner);
    return chart;
  }
  function renderNaverDetail() {
    const n = state.naver;
    const section = $('#adNaverDetail');
    section.hidden = !n.connected || state.filters.platform === 'daangn';
    if (section.hidden) return;
    const options = [{ value: 'today', label: '오늘' }, { value: '7d', label: '최근 7일' }, { value: '30d', label: '최근 30일' }];
    makeChips($('#adNaverPeriod'), options, (v) => n.period === v, (v) => { n.period = v; loadNaverDetail(); });
    const summary = $('#adNaverSummary'); const body = $('#adNaverBody');
    if (n.loading || !n.result) { summary.textContent = '네이버에서 불러오는 중이에요…'; body.replaceChildren(); return; }
    if (!n.result.detail) { summary.textContent = n.result.message; body.replaceChildren(); return; }
    const view = Ad.naverDetailView(n.result.detail);
    if (!view.totals.impressions) { summary.textContent = '이 기간에는 네이버 광고가 보인 기록이 없어요.'; body.replaceChildren(); return; }
    summary.textContent = `${view.summary}${n.result.failed ? ' (일부 값은 받지 못했어요.)' : ''}`;
    const rank = (value) => (value ? `${value.toFixed(1)}번째` : '—');
    const cards = el('div', 'ad-kpi ad-naver-kpi');
    cards.append(
      kpiCard('노출', `${fmtInt(view.totals.impressions)}회`),
      kpiCard('클릭', `${fmtInt(view.totals.clicks)}회`),
      kpiCard('광고비', fmtWon(view.totals.spend)),
      kpiCard('평균 노출 순위', rank(view.ranks.all), `모바일 ${rank(view.ranks.mobile)} · PC ${rank(view.ranks.pc)}`)
    );
    const children = [cards];
    let chart = null;
    if (view.hours.length) {
      const max = Math.max(...view.hours.map((h) => h.impressions), 1);
      const bars = el('ul', 'ad-bar-line is-view'); bars.setAttribute('aria-label', '시간대별 노출');
      bars.append(...view.hours.map((h) => barCell('view', h.impressions, max, fmtShortCount(h.impressions), h.clicks ? `클릭 ${fmtInt(h.clicks)}` : '')));
      const axis = el('ul', 'ad-bar-axis');
      axis.append(...view.hours.map((h) => { const item = el('li', 'ad-bar-col'); item.append(el('p', 'ad-bar-label', h.label)); return item; }));
      const inner = el('div', 'ad-bars-inner'); inner.append(bars, axis);
      chart = el('div', 'ad-bars'); chart.id = 'adNaverHours'; chart.append(inner);
      children.push(el('h4', 'ad-naver-title', '시간대별 노출'), chart);
    }
    const pair = el('div', 'ad-stat-pair'); pair.append(shareStats('기기', view.devices), shareStats('지역(시·도)', view.regions));
    children.push(pair);
    if (view.weekdays.length) children.push(el('h4', 'ad-naver-title', '요일별 노출·클릭'), pairChart('adNaverWeek', '요일별', view.weekdays));
    body.replaceChildren(...children);
    if (chart) chart.scrollLeft = chart.scrollWidth;
  }

  // ---------- 추이 막대그래프(라이브러리 없음) ----------
  // 좁은 칸에 들어가도록 큰 금액은 "만" 단위로 줄인다.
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
    box.append(el('h4', '', '지역별'), chips, wrap, el('p', 'ad-note', clicksView ? '진할수록 클릭이 많아요 · %는 클릭률이에요.' : '진할수록 노출이 많아요.'));
    return { box, wrap };
  }
  // ---------- 당근 자세히 보기(검색어·시간대) ----------
  const DAANGN_SORTS = [{ value: 'impressions', label: '노출 많은 순' }, { value: 'clicks', label: '클릭 많은 순' }, { value: 'noclick', label: '보였는데 클릭 없음' }];
  const KEYWORD_ROWS = 15;
  function renderDaangnDetail() {
    const d = state.daangn;
    const section = $('#adDaangnDetail');
    const rows = data().daangn;
    section.hidden = !rows.length || state.filters.platform === 'naver';
    if (section.hidden) return;
    makeChips($('#adDaangnPeriod'), [{ value: '7d', label: '최근 7일' }, { value: '30d', label: '최근 30일' }], (v) => d.period === v, (v) => { d.period = v; d.all = false; renderDaangnDetail(); });
    makeChips($('#adDaangnSort'), DAANGN_SORTS, (v) => d.sort === v, (v) => { d.sort = v; d.all = false; renderDaangnDetail(); });
    const to = Ad.addDays(getLocalDate(), -1);
    const view = Ad.daangnDetailView(rows, { from: Ad.addDays(to, d.period === '7d' ? -6 : -29), to }, d.sort);
    $('#adDaangnSummary').textContent = view.through ? `${fmtDate(view.through)}까지 저장된 값이에요.` : '이 기간에는 저장된 값이 없어요.';
    const shown = d.all ? view.keywords : view.keywords.slice(0, KEYWORD_ROWS);
    renderTable($('#adKeywordTable'), ['검색어', '노출', '클릭', '클릭률', '광고비'],
      shown.map((k) => ({ cells: [k.label, fmtInt(k.impressions), fmtInt(k.clicks), fmtPct(k.ctr), fmtWon(k.spend)] })), '해당하는 검색어가 없어요.');
    const more = $('#adKeywordMore');
    more.hidden = view.keywords.length <= KEYWORD_ROWS;
    more.textContent = d.all ? '접기' : `검색어 모두 보기 (${fmtInt(view.keywords.length)}개)`;
    const box = $('#adDaangnHourBox');
    if (!view.hours.length) { box.replaceChildren(); return; }
    box.replaceChildren(el('h4', 'ad-naver-title', '시간대별 노출·클릭 (0~23시)'), pairChart('adDaangnHours', '시간대별', view.hours.map((h) => ({ ...h, label: String(h.hour) })), fmtInt));
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs = {}, text) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // 눈금의 맨 위 값: 최댓값보다 크고 반으로 나눠도 정수인 보기 좋은 수.
  function axisTop(max) {
    const unit = 10 ** Math.max(0, String(Math.ceil(max)).length - 1);
    return [1, 2, 4, 6, 8, 10].map((step) => step * unit).find((top) => top >= max && top >= 2);
  }
  // 한 그래프에 선 두 개. 노출은 왼쪽 눈금, 클릭은 오른쪽 눈금(크기가 많이 달라 눈금을 따로 둔다). 날짜를 누르면 아래에 그날 값이 나온다.
  function lineChart(days, width) {
    // 한 달치는 휴대폰에서도 양쪽 눈금이 보이게 화면 폭에 맞춘다. 그보다 길면 옆으로 밀어 본다.
    const narrow = width < 500;
    const H = 260; const left = narrow ? 34 : 44; const right = narrow ? 24 : 34; const top = 22; const bottom = 30;
    const W = Math.max(width, days.length * 7 + left + right);
    const plotW = W - left - right; const plotH = H - top - bottom;
    const x = (i) => left + (days.length === 1 ? plotW / 2 : (plotW - 16) * (i / (days.length - 1)) + 8);
    const tops = { impressions: axisTop(Math.max(...days.map((d) => d.impressions), 1)), clicks: axisTop(Math.max(...days.map((d) => d.clicks), 1)) };
    const y = (key, value) => top + plotH * (1 - value / tops[key]);
    const root = svg('svg', { class: 'ad-line', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '날짜별 노출과 클릭 선그래프' });
    [0, 0.5, 1].forEach((part) => {
      const gy = top + plotH * (1 - part);
      root.append(svg('line', { class: 'ad-line-grid', x1: left, x2: W - right, y1: gy, y2: gy }),
        svg('text', { class: 'ad-line-axis', x: left - 6, y: gy + 4, 'text-anchor': 'end' }, fmtShortCount(tops.impressions * part)),
        svg('text', { class: 'ad-line-axis', x: W - right + 6, y: gy + 4, 'text-anchor': 'start' }, fmtShortCount(tops.clicks * part)));
    });
    const cursor = svg('line', { class: 'ad-line-cursor', y1: top, y2: top + plotH });
    root.append(cursor);
    const step = Math.max(1, Math.ceil(days.length / Math.floor(plotW / 46)));
    days.forEach((d, i) => { if ((days.length - 1 - i) % step === 0) root.append(svg('text', { class: 'ad-line-axis', x: x(i), y: H - 8, 'text-anchor': 'middle' }, fmtDate(d.date))); });
    ['impressions', 'clicks'].forEach((key) => {
      const kind = key === 'impressions' ? 'view' : 'click';
      root.append(svg('polyline', { class: `ad-line-path is-${kind}`, points: days.map((d, i) => `${x(i)},${y(key, d[key])}`).join(' ') }));
      const peak = Math.max(...days.map((d) => d[key]));
      days.forEach((d, i) => {
        const cx = x(i); const cy = y(key, d[key]);
        const size = plotW / days.length < 14 ? 3 : 4.5;
        root.append(kind === 'view' ? svg('circle', { class: 'ad-line-dot is-view', cx, cy, r: size }) : svg('rect', { class: 'ad-line-dot is-click', x: cx - size + 0.5, y: cy - size + 0.5, width: size * 2 - 1, height: size * 2 - 1 }));
        // 숫자는 날이 적으면 모두, 많으면 가장 큰 날과 마지막 날에만 쓴다(클릭 0은 생략).
        const labelled = days.length <= 10 || (d[key] === peak && days.findIndex((o) => o[key] === peak) === i) || i === days.length - 1;
        if (!labelled || (kind === 'click' && !d[key])) return;
        const near = kind === 'click' && Math.abs(y('impressions', d.impressions) - cy) < 22 && cy + 20 < top + plotH;
        root.append(svg('text', { class: `ad-line-value is-${kind}`, x: cx, y: near ? cy + 18 : cy - 9, 'text-anchor': 'middle' }, fmtInt(d[key])));
      });
    });
    const readout = el('p', 'ad-line-readout'); readout.setAttribute('role', 'status');
    const pick = (i) => {
      const d = days[i];
      cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i));
      readout.textContent = `${fmtDate(d.date)} · 노출 ${fmtInt(d.impressions)}회 · 클릭 ${fmtInt(d.clicks)}회 · 광고비 ${fmtWon(d.spend)}`;
    };
    const band = days.length === 1 ? plotW : (plotW - 16) / (days.length - 1);
    days.forEach((d, i) => {
      const hit = svg('rect', { class: 'ad-line-hit', x: x(i) - band / 2, y: top, width: band, height: plotH + bottom });
      hit.addEventListener('click', () => pick(i)); hit.addEventListener('pointerenter', () => pick(i));
      root.append(hit);
    });
    pick(days.length - 1);
    return { root, readout };
  }
  function renderTrend(ctx) {
    const box = $('#adTrend');
    if (!ctx.range) { box.replaceChildren(); return; }
    const days = Ad.dailySeries(ctx.cur, ctx.range, getLocalDate());
    if (!days.length) { box.replaceChildren(el('p', 'ad-trend-empty', '이 기간에 어제까지의 광고 데이터가 없어요.')); return; }
    const end = days[days.length - 1].date;
    const keys = el('div', 'ad-line-keys');
    keys.append(el('p', 'ad-key is-view', '노출 (왼쪽 눈금)'), el('p', 'ad-key is-click', '클릭 (오른쪽 눈금)'));
    const wrap = el('div', 'ad-line-wrap');
    const chart = lineChart(days, (box.clientWidth || 640) - 2); // 소수점 폭에서 가로 스크롤 막대가 생기지 않게 조금 좁게
    wrap.append(chart.root);
    const byRegion = regionTrend(ctx.cur, Ad.periodBuckets(ctx.cur, { from: ctx.range.from, to: end }));
    box.replaceChildren(keys, wrap, chart.readout, el('p', 'ad-note', `${fmtDate(end)}까지예요(오늘은 빼요) · 두 선은 눈금이 달라요 · 날짜를 누르면 그날 값이 보여요.`), byRegion.box);
    wrap.scrollLeft = wrap.scrollWidth;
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
    // 서울 지역과 "기타"는 기록이 있을 때만 줄을 만든다(없는 지역이 "광고 기록이 없는 지역"에 길게 나열되지 않게).
    for (const extra of [...Ad.EXTRA_REGIONS, '기타']) if (data().ads.some((r) => r.target_region === extra)) names.push(extra);
    return names.map((region) => {
      const s = Ad.summarize(Ad.filterRows(data().ads, { ...base, region }));
      const direct = Ad.directMetrics(salesIn(ctx.range, { region }), s.spend);
      const inc = Ad.kpiIncremental(experimentsFor(region, f.platform), data().sales, data().ads, getLocalDate());
      return { key: region, ...s, directRevenue: direct.directRevenue, directCount: direct.directCount, inc };
    });
  }
  function regionNameCell(group) {
    const box = el('span', 'ad-region-name', group.key);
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
      {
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
    // 이 컴퓨터의 로컬 서버(tools/local-erp-server.js)로 열었으면 그 서버의 함수를 부른다. 이때는 로그인 토큰도 보내지 않는다.
    const local = name === 'ad-sync-google' ? '' : window.LOCAL_FUNCTIONS_URL;
    const response = await fetch(`${local || config.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers: local ? { 'Content-Type': 'application/json' } : { apikey: config.supabasePublishableKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    let parsed = null;
    try { parsed = await response.json(); } catch { /* 본문 없음 */ }
    return { status: response.status, body: parsed };
  }

  const SYNC_DAYS = 30;
  // 네이버에서 가져온 줄을 저장한다. 직접 입력·CSV로 넣은 줄은 덮어쓰지 않고 그대로 둔다(API로 가져온 줄만 새로 고침).
  async function syncNaver(resultBox) {
    const { from, to } = Ad.naverRange(SYNC_DAYS, getLocalDate());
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
    state.syncApiButton = () => { button.disabled = !naver.connected; };
    state.syncApiButton();
    state.naver.connected = naver.connected;
    renderNaverDetail(); loadNaverDetail();
    button.addEventListener('click', async () => {
      button.disabled = true; result.textContent = '네이버에서 가져오는 중이에요. 잠시만 기다려 주세요…';
      try { await syncNaver(result); } catch { result.textContent = '가져오지 못했어요. 잠시 뒤 다시 눌러 주세요.'; } finally { state.syncApiButton(); }
    });
    box.replaceChildren(row('네이버 검색광고', naver), ...(naver.connected || !naver.message ? [] : [el('p', 'msg-hint', naver.message)]), button, result);
  }

  // ---------- 공통 광고 검토 ----------
  const review = { journal: null, digest: '', dirty: false, busy: false, generation: 0, selected: '', hypothesis: '', experiment: '', replacement: null };
  const reviewLists = { observations: '근거를 기록했어요.', hypotheses: '가설을 기록했어요.', experiments: '실험을 기록했어요.', decisions: '검토 결과를 기록했어요.' };
  const reviewMoney = (value, currency) => value == null || !currency ? '미확인' : currency === 'KRW' ? fmtWon(value) : `${value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} ${currency}`;
  const reviewCount = (value, unit) => value == null ? '미확인' : `${value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}${unit}`;
  const reviewButton = (label, action, className = 'msg-choice') => {
    const button = el('button', className, label);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  };
  const reviewMessage = (message) => { $('#adJournalStatus').textContent = message; };

  function reviewExperiments() {
    const experiments = review.journal?.experiments || [];
    const replaced = new Set(experiments.map((e) => e.replacesId).filter(Boolean));
    return experiments.filter((e) => !replaced.has(e.id));
  }

  function renderReviewNext() {
    const experiments = reviewExperiments();
    const upcoming = experiments.map((e) => ({ e, due: Ad.nextJournalReview(e, review.journal.decisions) }))
      .filter(({ due }) => due).sort((a, b) => a.due.localeCompare(b.due));
    const next = upcoming[0];
    const candidate = experiments.find((e) => e.status === 'candidate');
    const when = next && (next.due < getLocalDate() ? '검토일이 지났어요' : next.due === getLocalDate() ? '오늘 검토' : '다음 검토');
    $('#adReviewNext').textContent = next ? `${next.due} · ${when} · ${next.e.challenger}` : candidate ? `게재 시작 확인을 기다려요 · ${candidate.challenger}` : '기록 파일을 열거나 광고 실적에서 검토할 근거를 골라 주세요.';
    $('#adJournalSave').disabled = !review.journal || review.busy;
    $('#adJournalOpen').disabled = review.busy;
  }

  function addReviewItem(list, fields) {
    if (review.busy || currentProfile?.role !== 'admin') return null;
    const journal = review.journal || Ad.newJournal();
    if (list === 'observations') {
      const identity = ({ id, createdAt, ...details }) => JSON.stringify(details);
      const same = journal.observations.find((item) => identity(item) === JSON.stringify(fields));
      if (same) { reviewMessage('이미 기록한 근거를 열었어요.'); return same; }
    }
    const item = { id: Ad.journalId(), createdAt: new Date().toISOString(), ...fields };
    const draft = { ...journal, [list]: [...journal[list], item] };
    try { Ad.validateJournal(draft, { draft: true }); }
    catch {
      reviewMessage('날짜와 빠진 칸을 확인해 주세요. 연락처, 이메일, 주소 링크나 로그인 정보는 기록할 수 없어요.');
      return null;
    }
    review.journal = draft;
    review.dirty = true;
    $('#adJournalSwitch').hidden = true;
    review.replacement = null;
    reviewMessage(`${reviewLists[list]} 보관하려면 기록 파일을 내려받으세요.`);
    renderReviewNext();
    return item;
  }

  function selectReviewEvidence(evidence) {
    const item = addReviewItem('observations', evidence);
    if (!item) return;
    review.selected = item.id; review.hypothesis = ''; review.experiment = '';
    renderReviewWorkflow(true);
  }

  function evidenceNumbers(evidence) {
    const { metrics, currency, source } = evidence;
    const numbers = el('dl');
    const items = source.endsWith('_manual') ? [['PC 월 검색량', evidence.pc], ['모바일 월 검색량', evidence.mobile]] : [
      ['노출', reviewCount(metrics.impressions, '회')], ['클릭', reviewCount(metrics.clicks, '회')],
      ['클릭률', metrics.clicks == null || !metrics.impressions ? '계산할 수 없음' : fmtPct(metrics.clicks / metrics.impressions)],
      ['광고비', reviewMoney(metrics.spend, currency)],
      [source === 'google' ? '계정 전환' : '유효 문의·내원', source === 'google' ? reviewCount(metrics.conversions, '건') : '수집 확인 안 됨']
    ];
    for (const [label, value] of items) numbers.append(el('dt', '', label), el('dd', '', value == null ? '미제공' : typeof value === 'number' ? reviewCount(value, '회') : value));
    return numbers;
  }

  function reviewReportCard(platform, ctx) {
    const isGoogle = platform === 'google';
    const g = state.google;
    const current = ctx.range && g.key === `${ctx.range.from}:${ctx.range.to}`;
    const result = current ? g.result : null;
    const status = isGoogle ? (result?.detail ? 'ready' : result ? 'error' : 'loading') : (state.loadError ? 'error' : state.loaded ? 'ready' : 'loading');
    const found = window.AdApi.readObservations({ platform, range: ctx.range, rows: ctx.cur, status, detail: result?.detail, fetchedAt: isGoogle && current ? g.fetchedAt : null, today: getLocalDate() });
    const { evidence } = found;
    const card = el('article', 'ad-review-card');
    card.append(el('h4', '', Ad.EVIDENCE_SOURCES[platform]));
    if (ctx.range) card.append(el('p', 'ad-note', `${ctx.range.from} ~ ${ctx.range.to}${evidence.timeZone ? ` · ${evidence.timeZone}` : ''}`));
    if (found.state === 'observed') {
      card.append(evidenceNumbers(evidence));
      if (evidence.fetchedAt) card.append(el('p', 'ad-note', `마지막 수집 ${new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date(evidence.fetchedAt))} (한국 시각)`));
      if (Object.values(evidence.metrics).some((value) => value !== null)) card.append(reviewButton('이 실적을 근거로 쓰기', () => selectReviewEvidence(evidence)));
    } else {
      card.append(el('p', 'ad-note', !ctx.range ? '기간을 확인해 주세요.' : found.state === 'error' ? '실적을 확인하지 못했어요.' : '아직 확인된 실적이 없어요.'));
    }
    for (const issue of found.issues) card.append(el('p', 'ad-note', issue));
    if (isGoogle) {
      if (ctx.range && state.filters.platform !== 'google' && (!current || result && !result.detail)) {
        card.append(reviewButton(result ? '구글 실적 다시 불러오기' : '구글 실적 불러오기', () => { if (result) g.key = ''; loadGoogle(ctx.range); }));
      }
      card.append(el('p', 'ad-note', '전환 중 ‘길찾기’는 소개 페이지의 지도 보기 클릭이에요. 실제로 연결된 전화와 확인된 내원은 따로 확인해요.'));
    }
    return card;
  }

  function googleReviewCard() {
    const card = el('article', 'ad-review-card');
    card.append(el('h4', '', '구글 캠페인 게재 확인'));
    const detail = state.google.result?.detail;
    const states = (Array.isArray(detail?.campaignStatus) ? detail.campaignStatus : []).filter((c) => c.status !== 'REMOVED');
    const settings = { ENABLED: '사용 중', PAUSED: '일시중지' };
    const serving = { PENDING: '게재 대기', ELIGIBLE: '게재 가능', LEARNING: '학습 중', LIMITED: '일부 제한', NOT_ELIGIBLE: '게재 불가', MISCONFIGURED: '설정 확인 필요', PAUSED: '일시중지', ENDED: '종료' };
    const labels = { PERFORMANCE_MAX: 'PMax', SEARCH: '표준 검색' };
    for (const campaign of states) {
      const budget = reviewMoney(campaign.budgetMicros == null ? null : campaign.budgetMicros / 1000000, detail.currencyCode);
      card.append(el('p', '', `${labels[campaign.channel] || '캠페인'} · ${campaign.name || '이름 미확인'} · ${settings[campaign.status] || '설정 미확인'} · ${serving[campaign.primaryStatus] || '게재 상태 미확인'} · 일평균 ${budget}`));
    }
    if (!states.length) card.append(el('p', 'ad-note', '현재 상태를 확인하지 못했어요.'));
    card.append(el('p', 'ad-note', 'PMax는 넓은 지역, 표준 검색은 강동구를 대상으로 시작했어요. 두 캠페인의 강동구 실적을 같은 기준으로 확인할 자료가 아직 없어요.'));
    if (detail) {
      const terms = el('a', '', '구글 검색어 보고서 보기');
      terms.href = '#gsec-terms';
      terms.addEventListener('click', () => { const section = $('#gsec-terms'); if (section) section.open = true; });
      card.append(terms, el('p', 'ad-note', '검색어 보고서는 검색 반응의 일부예요. 가설에는 실제 검색어 대신 관심 주제를 적어 주세요.'));
    }
    return card;
  }

  function renderReviewEvidence(ctx) {
    if ($('#adReviewBody').hidden) return;
    const choice = state.filters.platform;
    const platforms = choice ? [choice] : ['naver', 'daangn', 'google'];
    const cards = platforms.map((platform) => reviewReportCard(platform, ctx));
    if (choice === 'google') cards.push(googleReviewCard());
    $('#adReviewEvidence').replaceChildren(...cards);
  }

  function reviewField(name, label, options = {}) {
    const wrapper = el('label', '', label);
    const input = el(options.type === 'textarea' ? 'textarea' : options.choices ? 'select' : 'input');
    if (input.tagName === 'INPUT') input.type = options.type || 'text';
    if (input.tagName === 'TEXTAREA') input.rows = 2;
    input.name = name;
    input.required = options.required !== false;
    if (options.choices) for (const [value, text] of Object.entries(options.choices)) {
      const option = el('option', '', text); option.value = value; input.append(option);
    }
    if (['text', 'textarea'].includes(options.type || 'text') && !options.choices) input.maxLength = options.maxLength || 320;
    if (options.value !== undefined) input.value = options.value;
    if (options.min !== undefined) input.min = options.min;
    if (options.max !== undefined) input.max = options.max;
    if (options.type === 'number') input.step = '1';
    if (options.placeholder) input.placeholder = options.placeholder;
    wrapper.append(input);
    return wrapper;
  }

  function reviewFields(...fields) {
    const group = el('div', 'ad-review-fields');
    group.append(...fields);
    return group;
  }

  function reviewForm(id, label, fields, submit) {
    const form = el('form', 'ad-review-form'); form.id = id; form.autocomplete = 'off';
    const button = el('button', 'login-button', label); button.type = 'submit';
    form.append(...fields, button);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (review.busy) return;
      const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
      submit(values);
    });
    return form;
  }

  function manualReviewForm() {
    const details = el('details', 'ad-review-section');
    const count = (value) => /^<\s*10$/.test(value) ? '< 10' : /^\d+$/.test(value) ? Number(value) : null;
    details.append(el('summary', '', '공식 도구의 월 검색량 기록'),
      reviewForm('adReviewManualForm', '검색량을 근거로 쓰기', [
        reviewFields(reviewField('source', '출처', { choices: { naver_manual: '네이버 키워드 도구', google_manual: '구글 키워드 플래너' } }), reviewField('date', '조회일', { type: 'date', value: getLocalDate(), max: getLocalDate() })),
        reviewField('conditions', '조회 지역·언어·기간·관심 주제', { maxLength: 160 }),
        reviewFields(reviewField('pc', 'PC 월 검색량', { required: false, placeholder: '숫자 또는 < 10' }), reviewField('mobile', '모바일 월 검색량', { required: false, placeholder: '숫자 또는 < 10' }))
      ], (values) => {
        const pc = count(values.pc); const mobile = count(values.mobile);
        if ((values.pc && pc === null) || (values.mobile && mobile === null) || (pc === null && mobile === null)) { reviewMessage('검색량은 숫자나 < 10으로 적어 주세요. 받지 못한 값은 비워 두세요.'); return; }
        selectReviewEvidence({ source: values.source, from: values.date, to: values.date, timeZone: '', fetchedAt: null, coverage: 'manual', currency: '', metrics: { impressions: null, clicks: null, spend: null, conversions: null }, conditions: values.conditions, pc, mobile });
        details.open = false;
      }));
    return details;
  }

  function reviewExperimentForm(hypothesis, candidate) {
    const planned = candidate || {};
    const today = getLocalDate();
    const start = candidate?.start || today;
    const confirmed = el('label', 'ad-review-check', '실제로 함께 게재를 시작했어요');
    const checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.name = 'confirmed';
    if (candidate) checkbox.required = true;
    confirmed.prepend(checkbox);
    const form = reviewForm('adReviewExperimentForm', candidate ? '실제 시작일 기록' : '실험 후보 기록', [
      reviewField('variable', '바꿔 볼 한 가지', { choices: { title: '제목', region: '지역', placement: '광고가 나가는 곳' }, value: planned.variable }),
      reviewFields(reviewField('control', '기존 안', { value: planned.control }), reviewField('challenger', '새 안', { value: planned.challenger })),
      reviewField('fixedSettings', '그대로 둘 설정', { value: planned.fixedSettings, placeholder: '예: 사진, 본문, 지역, 일평균 예산' }),
      reviewField('metricPlan', '검토할 지표와 판단 기준', { type: 'textarea', value: planned.metricPlan, placeholder: '예: 클릭수 ÷ 노출수, 4%에서 6%로 개선되는지 확인' }),
      reviewFields(reviewField('budgetCap', '총 광고비 한도 (원)', { type: 'number', min: 0, required: false, value: planned.budgetCap ?? '' }), reviewField('rollback', '문제가 생기면 할 일', { value: planned.rollback })),
      reviewFields(reviewField('start', '게재 시작일', { type: 'date', value: start }), reviewField('nextReview', '첫 검토일', { type: 'date', value: planned.nextReview || Ad.addDays(start, 14) }), reviewField('hardEnd', '마지막 검토일', { type: 'date', value: planned.hardEnd || Ad.addDays(start, 28) })), confirmed,
      el('p', 'ad-note', '비무작위 비교로 기록해요. 두 광고의 실제 게재 시작일을 확인한 뒤 검토 일정이 표시돼요.')
    ], (values) => {
      if (values.confirmed && values.start > getLocalDate()) { reviewMessage('실제로 시작한 날짜를 오늘 또는 이전으로 골라 주세요.'); return; }
      const { confirmed: active, budgetCap, ...settings } = values;
      const item = addReviewItem('experiments', { hypothesisId: hypothesis.id, ...settings, budgetCap: budgetCap ? Number(budgetCap) : null, allocation: 'observational', status: active ? 'observing' : 'candidate', replacesId: candidate?.id || null });
      if (item) { review.experiment = item.id; renderReviewWorkflow(true); }
    });
    form.elements.start.addEventListener('input', () => {
      const base = form.elements.start.value;
      if (!base) return;
      form.elements.nextReview.value = Ad.addDays(base, 14);
      form.elements.hardEnd.value = Ad.addDays(base, 28);
    });
    return form;
  }

  function reviewDecisionForm(experiment, due) {
    const final = due === experiment.hardEnd || getLocalDate() >= experiment.hardEnd;
    const options = final ? { hold: '보류 (미결 종료)', close: '종료', propose: '교체 제안' } : Ad.REVIEW_DECISIONS;
    return reviewForm('adReviewDecisionForm', '검토 결과 저장', [
      reviewField('decision', '결정', { choices: options, value: 'hold' }),
      reviewField('reason', '비교한 수치와 결정 이유', { type: 'textarea', placeholder: '예: A는 50회 중 2번, B는 198회 중 10번 클릭했어요. 노출 차이가 커서 보류해요.' }),
      reviewField('nextCandidate', '다음에 확인할 후보 (선택)', { required: false }),
      el('p', 'ad-note', '이 기록은 광고의 상태와 지출에 영향을 주지 않아요.')
    ], (values) => {
      if (getLocalDate() < due) { reviewMessage('예정된 검토일에 결과를 기록할 수 있어요.'); return; }
      const item = addReviewItem('decisions', { ...values, experimentId: experiment.id, reviewedRevision: review.journal.revision, reviewedByRef: 'admin', at: getLocalDate(), scheduledFor: due, before: experiment.control, after: experiment.challenger, rollback: experiment.rollback, nextHypothesisId: null });
      if (item) renderReviewWorkflow(true);
    });
  }

  function renderReviewWorkflow(focus = false) {
    const box = $('#adReviewWorkflow');
    const journal = review.journal;
    const experiments = reviewExperiments();
    const active = experiments.find((e) => e.id === review.experiment);
    const hypothesis = journal?.hypotheses.find((h) => h.id === (active?.hypothesisId || review.hypothesis));
    const observation = journal?.observations.find((o) => o.id === (hypothesis?.observationId || review.selected));
    const section = el('section', 'ad-review-section');
    const choices = el('div', 'ad-review-grid');
    for (const e of experiments) {
      const due = Ad.nextJournalReview(e, journal.decisions);
      const card = el('article', `ad-review-card${e === active ? ' is-selected' : ''}`);
      card.append(el('h4', '', e.challenger), el('p', '', e.status === 'candidate' ? '게재 시작 확인 대기' : due ? `다음 검토 ${due}` : '검토 종료'),
        reviewButton('이 실험 보기', () => { review.experiment = e.id; renderReviewWorkflow(true); }));
      choices.append(card);
    }
    if (experiments.length) section.append(choices);
    const available = el('details', 'ad-review-section');
    available.append(el('summary', '', '기록한 근거와 가설 열기'));
    const evidenceGrid = el('div', 'ad-review-grid');
    for (const o of journal?.observations || []) {
      const card = el('article', 'ad-review-card');
      card.append(el('h4', '', Ad.EVIDENCE_SOURCES[o.source]), el('p', '', `${o.from} ~ ${o.to}${o.conditions ? ` · ${o.conditions}` : ''}`),
        reviewButton('이 근거 보기', () => { review.selected = o.id; review.hypothesis = ''; review.experiment = ''; renderReviewWorkflow(true); }));
      for (const h of journal.hypotheses.filter((h) => h.observationId === o.id)) {
        card.append(reviewButton(h.question.length > 24 ? `${h.question.slice(0, 24)}…` : h.question, () => { review.selected = o.id; review.hypothesis = h.id; review.experiment = ''; renderReviewWorkflow(true); }));
      }
      evidenceGrid.append(card);
    }
    if (evidenceGrid.childElementCount) section.append(available);
    available.append(evidenceGrid);
    if (!observation) { box.replaceChildren(section); return; }
    const step = el('article', 'ad-review-card ad-review-section');
    const head = el('h4', '', '관측'); head.tabIndex = -1;
    step.append(head, el('p', '', `${Ad.EVIDENCE_SOURCES[observation.source]} · ${observation.from} ~ ${observation.to}${observation.conditions ? ` · ${observation.conditions}` : ''}`), evidenceNumbers(observation));
    if (!hypothesis) {
      step.append(el('h4', '', '가설'), reviewForm('adReviewHypothesisForm', '가설 기록', [
        reviewField('question', '어떤 반응을 예상하나요?', { type: 'textarea' }), reviewField('falsifier', '어떤 결과가 나오면 가설을 다시 볼까요?', { type: 'textarea' })
      ], (values) => {
        const h = addReviewItem('hypotheses', { observationId: observation.id, ...values });
        if (h) { review.hypothesis = h.id; renderReviewWorkflow(true); }
      }));
    } else {
      step.append(el('h4', '', '가설'), el('p', '', hypothesis.question), el('p', 'ad-note', `다시 확인할 조건 · ${hypothesis.falsifier}`), el('h4', '', '실험 후보'));
      if (!active || active.status === 'candidate') step.append(reviewExperimentForm(hypothesis, active));
    }
    if (active?.status === 'observing') {
      const due = Ad.nextJournalReview(active, journal.decisions);
      step.append(el('p', '', `기존 안 · ${active.control}`), el('p', '', `새 안 · ${active.challenger}`),
        el('p', 'ad-note', `검토 기준 · ${active.metricPlan}`), el('p', 'ad-note', `유지할 설정 · ${active.fixedSettings}`),
        el('p', 'ad-note', `총 광고비 한도 · ${active.budgetCap === null ? '미정' : fmtWon(active.budgetCap)} · 복구 · ${active.rollback}`),
        el('p', 'ad-note', `시작 ${active.start} · 마지막 검토 ${active.hardEnd} · 비무작위 비교`));
      step.append(el('h4', '', '검토 결과'));
      for (const decision of journal.decisions.filter((d) => d.experimentId === active.id)) {
        step.append(el('p', '', `${decision.at} · ${Ad.REVIEW_DECISIONS[decision.decision]} · ${decision.reason}`));
        if (decision.nextCandidate) step.append(el('p', 'ad-note', `다음 후보 · ${decision.nextCandidate}`));
      }
      if (due) {
        step.append(el('p', '', `검토 예정일 ${due}`));
        if (getLocalDate() >= due) step.append(reviewDecisionForm(active, due));
      }
    }
    section.append(step); box.replaceChildren(section);
    if (focus) (step.querySelector('form input, form textarea, form select') || head).focus();
  }

  function useReviewFile(journal, digest) {
    review.journal = journal; review.digest = digest; review.dirty = false; review.replacement = null;
    review.selected = journal.observations.at(-1)?.id || '';
    review.hypothesis = journal.hypotheses.at(-1)?.id || '';
    const experiments = reviewExperiments();
    const ordered = experiments.map((e) => ({ e, due: Ad.nextJournalReview(e, journal.decisions) })).filter(({ due }) => due).sort((a, b) => a.due.localeCompare(b.due));
    review.experiment = ordered[0]?.e.id || experiments.at(-1)?.id || '';
    $('#adJournalSwitch').hidden = true;
    reviewMessage(`${journal.revision}번째 기록 파일을 열었어요.`);
    renderReviewWorkflow();
  }

  async function openReviewFile(file) {
    if (!file || review.busy || currentProfile?.role !== 'admin') return;
    const generation = review.generation;
    review.busy = true; review.replacement = null; $('#adJournalSwitch').hidden = true; renderReviewNext();
    try {
      if (file.size > Ad.JOURNAL_MAX_BYTES) throw new Error('파일이 너무 커요.');
      const journal = Ad.validateJournal(JSON.parse(await file.text()));
      const digest = await Ad.journalDigest(journal);
      if (generation !== review.generation) return;
      const outcome = Ad.importJournal(review.journal, journal, review.digest, digest, review.dirty);
      if (outcome === 'loaded') { useReviewFile(journal, digest); return; }
      const messages = { same: '이미 열어 둔 기록 파일이에요.', other: '다른 광고 검토 기록이에요.', conflict: '같은 기록이 파일마다 다르게 적혀 있어요. 현재 기록을 유지했어요.', older: '현재 기록보다 이전 파일이에요. 현재 기록을 유지했어요.', unsaved: '내려받지 않은 변경이 있어요. 먼저 현재 기록을 내려받아 주세요.', branch: '현재 파일에서 바로 이어지는 기록을 확인할 수 없어요. 현재 기록을 유지했어요.' };
      reviewMessage(outcome === 'other' && review.dirty ? messages.unsaved : messages[outcome]);
      if (outcome === 'other' && !review.dirty) { review.replacement = { journal, digest }; $('#adJournalSwitch').hidden = false; }
    } catch { if (generation === review.generation) reviewMessage('기록 파일을 열지 못했어요. 이 화면에서 내려받은 광고 검토 파일인지 확인해 주세요.'); }
    finally { if (generation === review.generation) { review.busy = false; renderReviewNext(); } }
  }

  async function downloadReviewFile() {
    if (!review.journal || review.busy || currentProfile?.role !== 'admin') return;
    const generation = review.generation;
    review.busy = true; renderReviewNext();
    try {
      const journal = review.dirty ? { ...review.journal, revision: review.journal.revision + 1, parentDigest: review.digest || null } : review.journal;
      Ad.validateJournal(journal);
      const blob = new Blob([JSON.stringify(journal, null, 2)], { type: 'application/json' });
      if (blob.size > Ad.JOURNAL_MAX_BYTES) throw new Error('파일이 너무 커요.');
      const digest = await Ad.journalDigest(journal);
      if (generation !== review.generation) return;
      const url = URL.createObjectURL(blob);
      const link = el('a'); link.href = url; link.download = `광고-검토_${getLocalDate()}_v${journal.revision}.json`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      review.journal = journal; review.digest = digest; review.dirty = false;
      reviewMessage(`${journal.revision}번째 기록 파일을 내려받았어요.`);
    } catch { if (generation === review.generation) reviewMessage('파일을 내려받지 못했어요. 현재 화면에 기록이 남아 있어요.'); }
    finally { if (generation === review.generation) { review.busy = false; renderReviewNext(); } }
  }

  function initReview() {
    $('#adReview').hidden = false;
    const open = $('#adReviewOpen');
    open.addEventListener('click', () => {
      const body = $('#adReviewBody'); body.hidden = !body.hidden;
      open.setAttribute('aria-expanded', String(!body.hidden));
      open.textContent = body.hidden ? '검토하기' : '검토 접기';
      if (body.hidden) return;
      const experiments = reviewExperiments();
      const next = experiments.map((e) => ({ e, due: Ad.nextJournalReview(e, review.journal.decisions) })).filter(({ due }) => due).sort((a, b) => a.due.localeCompare(b.due))[0];
      if (!review.experiment && next) { review.experiment = next.e.id; renderReviewWorkflow(); }
      renderReviewEvidence(buildContext());
    });
    const file = $('#adJournalFile');
    $('#adJournalOpen').addEventListener('click', () => file.click());
    file.addEventListener('change', () => { const selected = file.files[0]; file.value = ''; openReviewFile(selected); });
    $('#adJournalSave').addEventListener('click', downloadReviewFile);
    $('#adJournalSwitch').addEventListener('click', () => { if (review.replacement && !review.dirty) useReviewFile(review.replacement.journal, review.replacement.digest); renderReviewNext(); });
    $('#adReviewEvidence').after(manualReviewForm());
    renderReviewNext();
  }

  function clearReview() {
    Object.assign(review, { journal: null, digest: '', dirty: false, busy: false, generation: review.generation + 1, selected: '', hypothesis: '', experiment: '', replacement: null });
    $('#adReview').hidden = true;
    $('#adReviewBody').hidden = true;
    $('#adReviewBody').replaceChildren();
    $('#adReviewNext').textContent = '';
  }

  // ---------- 전체 그리기 ----------
  function buildContext() {
    const f = state.filters;
    const range = Ad.resolveRange(f.period, getLocalDate(), { from: f.from, to: f.to });
    $('#adCustomWarn').hidden = !(f.period === 'custom' && f.from && f.to && f.from > f.to);
    if (!range) return { range: null };
    const prevRange = Ad.previousRange(range);
    const cur = Ad.filterRows(data().ads, adFilterFor(range));
    const prev = Ad.filterRows(data().ads, adFilterFor(prevRange));
    // The stored daily report exposes no provider-confirmed cutoff or completeness.
    return { range, prevRange, cur, prev, comparable: Ad.compareCutoffs(state.real.reportCoverage?.current, state.real.reportCoverage?.previous) };
  }

  // 구글 값은 서버에서만 받아 보며, 연결 전에는 0원이 아닌 미확인으로 표시한다.
  function renderGoogle() {
    const g = state.google;
    const detail = g.result?.detail;
    const rows = Array.isArray(detail?.rows) ? detail.rows : [];
    const status = $('#adGoogleStatus');
    const acct = detail?.accountName ? `연결된 구글 계정: ${detail.accountName}. ` : '';
    status.textContent = g.loading ? '구글 광고 실적을 불러오는 중이에요…' : g.result?.message || (g.result?.connected ? (rows.length ? `${acct}선택한 기간의 구글 광고 실적이에요.${detail.truncated ? ' 조회 한도에 도달하여 아래 숫자는 일부 실적의 합계예요.' : ''}${detail.timeZone ? ` 기준 시간대: ${detail.timeZone}` : ''}` : `${acct}선택한 기간에 광고 실적이 없어요.`) : '아직 연결되지 않았어요. 구글 계정과 연결 서비스 준비가 필요해요.');
    $('#adGoogleRetry').disabled = g.loading;
    const kpi = $('#adGoogleKpi');
    const table = $('#adGoogleTable');
    const body = $('#adGoogleBody');
    const now = $('#adGoogleNow');
    if (!detail) { kpi.replaceChildren(); table.replaceChildren(); body.replaceChildren(); now.replaceChildren(); now.hidden = true; return; }
    // 실적이 0이어도 지도·소재·상태는 보여 준다. 그리기는 ad-google-view.js가 맡는다.
    const parts = window.AdGoogleView.render({ el, fmtInt, fmtPct, renderTable, makeChips, kpiCard, pairChart, shareStats }, detail, rows, { rerender: renderGoogle });
    now.replaceChildren(...parts.now.childNodes); now.hidden = parts.now.hidden;
    kpi.replaceChildren(...parts.kpi);
    body.replaceChildren(...parts.body);
    const statusLabel = { ENABLED: '사용 중', PAUSED: '일시중지', REMOVED: '삭제됨' };
    renderTable(table, ['날짜', '캠페인', '현재 상태', '노출', '클릭', '광고비', '전환'], rows.map((row) => ({ cells: [row.date || '—', row.campaign || '—', statusLabel[row.status] || '확인 필요', fmtInt(Number(row.impressions)), fmtInt(Number(row.clicks)), parts.money(Number(row.costMicros) / 1000000), Number(row.conversions || 0).toLocaleString('ko-KR')] })), '실적이 없어요.');
  }

  async function loadGoogle(range) {
    const g = state.google; const key = `${range.from}:${range.to}`;
    if (g.key === key) return;
    g.key = key; const request = ++g.request; g.loading = true; g.result = null; g.fetchedAt = null;
    if (state.filters.platform === 'google') renderGoogle();
    renderReviewEvidence(buildContext());
    let result;
    try { result = await window.AdApi.fetchGoogleDetail({ from: range.from, to: range.to }, invokeFunction); }
    catch { result = { connected: false, detail: null, message: '구글 광고를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.' }; }
    if (request !== g.request) return;
    g.result = result; g.loading = false; g.fetchedAt = result.detail ? new Date().toISOString() : null;
    if (state.filters.platform === 'google') renderGoogle();
    renderReviewEvidence(buildContext());
  }
  function renderAll() {
    if (!$('#adEfficiency')) return;
    const googleSelected = state.filters.platform === 'google';
    $('#adEfficiency').classList.toggle('show-google-only', googleSelected);
    $('#adGoogleDetail').hidden = !googleSelected;
    $('#adGoogleBreakdown').hidden = !googleSelected;
    renderMode();
    const ctx = buildContext();
    renderReviewNext(); renderReviewEvidence(ctx);
    if (googleSelected) {
      if (!ctx.range) { state.google.request += 1; state.google.key = ''; state.google.loading = false; state.google.result = { message: '기간을 확인해 주세요.' }; renderGoogle(); return; }
      if (state.google.key === `${ctx.range.from}:${ctx.range.to}`) renderGoogle();
      loadGoogle(ctx.range); return;
    }
    renderKpi(ctx); renderAb(); renderNaverDetail(); renderDaangnDetail(); renderTrend(ctx); renderRegionTable(ctx); renderInsights(ctx);
    renderExperiments();
    if (state.syncApiButton) state.syncApiButton();
  }

  function start() {
    if (state.started || currentProfile?.role !== 'admin' || !$('#adEfficiency')) return;
    state.started = true;
    state.abStart = savedAbStart();
    renderFilters(); initExperimentForm(); initLogForm(); initReview();
    // 네이버 연결 확인은 광고 효율 메뉴를 처음 열 때만 한다(다른 화면에서 서버 함수를 부르지 않는다).
    // 두 번째부터는 메뉴를 열 때 자세한 값만 새로 불러온다.
    $('#adNav').addEventListener('click', () => { if (!state.naver.checked) { state.naver.checked = true; renderApiStatus(); } else loadNaverDetail(); });
    $('#adAbStart').addEventListener('change', () => saveAbStart($('#adAbStart').value));
    $('#adAbAuto').addEventListener('click', () => saveAbStart(''));
    $('#adKeywordMore').addEventListener('click', () => { state.daangn.all = !state.daangn.all; renderDaangnDetail(); });
    $('#adGoogleRetry').addEventListener('click', () => { state.google.key = ''; renderAll(); });
    ['#adFrom', '#adTo'].forEach((selector) => $(selector).addEventListener('input', () => { state.filters.from = $('#adFrom').value; state.filters.to = $('#adTo').value; renderAll(); }));
    $('#adNav').addEventListener('click', reload);
    // 접혀 있을 때는 폭을 알 수 없으니 펼치면 그 폭에 맞춰 다시 그린다.
    $('#adTrendWrap').addEventListener('toggle', () => { if ($('#adTrendWrap').open) renderTrend(buildContext()); });
    // 화면 폭이 바뀌면 펼쳐 둔 그래프를 다시 그린다.
    let resizeTimer = null;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if ($('#adTrendWrap').open) renderTrend(buildContext()); }, 200); });
    renderAll();
    reload();
  }

  window.AdView = { start, clearReview };
  if (typeof currentProfile !== 'undefined' && currentProfile?.role === 'admin') start();
})();
