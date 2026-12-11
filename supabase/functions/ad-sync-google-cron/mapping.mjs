// 구글 광고 일별 자동 저장용 순수 함수(서버 함수와 Node 시험이 같이 쓴다). 네트워크·비밀값을 다루지 않는다. 구글에는 읽기 조회만 한다.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s) => typeof s === 'string' && DATE.test(s) && !Number.isNaN(Date.parse(s)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

export const SLOTS = ['0830', '1230', '2030'];
export const SYNC_DAYS = 2; // 오늘과 어제

export function kstNow(now = Date.now()) {
  const k = new Date(now + 9 * 3600000);
  return { date: k.toISOString().slice(0, 10), hour: k.getUTCHours() };
}
// 정해진 세 시각 중 가장 가까운 칸. 수동 실행도 이 칸에 들어간다(같은 칸이면 그 줄만 새로 고친다).
export function slotOf(hour) { return hour < 10 ? '0830' : hour < 16 ? '1230' : '2030'; }
export function addDays(iso, n) {
  if (!isDate(iso)) throw new Error('invalid date');
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}
export function dateRange(from, to) {
  if (!isDate(from) || !isDate(to) || from > to) throw new Error('invalid range');
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  if (out.length > 7) throw new Error('range too long');
  return out;
}

// 모두 읽기 전용 조회. 날짜는 검사를 거친 값만 넣는다.
export function makeCronQueries(from, to) {
  dateRange(from, to);
  const when = `segments.date BETWEEN '${from}' AND '${to}'`;
  return {
    campaigns: "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type FROM campaign WHERE campaign.status != 'REMOVED'",
    metrics: `SELECT customer.currency_code, customer.time_zone, campaign.id, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE ${when}`,
    conversions: `SELECT campaign.id, segments.date, segments.conversion_action_name, metrics.conversions, metrics.all_conversions FROM campaign WHERE ${when}`
  };
}

const results = (batches) => {
  if (!Array.isArray(batches)) throw new Error('invalid response');
  return batches.flatMap((batch) => (Array.isArray(batch.results) ? batch.results : []));
};
// 숫자가 아니거나 음수면 저장하지 않고 멈춘다(잘못된 값을 남기지 않기 위해). 값이 없으면 0.
const amount = (value) => {
  if (value === undefined || value === null || value === '') return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error('invalid number');
  return n;
};
const round2 = (n) => Math.round(n * 100) / 100;
const idOf = (value) => { const id = String(value ?? ''); if (!/^\d{1,20}$/.test(id)) throw new Error('invalid campaign id'); return id; };

// 캠페인마다 날짜마다 한 줄. 실적이 없는 날도 0으로 남겨서 새로 켠 캠페인이 "있지만 아직 노출 없음"으로 보이게 한다.
export function buildDailyRows({ campaignBatches, metricBatches, from, to, snapshot }) {
  const dates = dateRange(from, to);
  const campaigns = results(campaignBatches).map((r) => ({ id: idOf(r.campaign?.id), name: String(r.campaign?.name || '').trim(), status: r.campaign?.status || '', channel: r.campaign?.advertisingChannelType || '' })).filter((c) => c.name);
  const sums = new Map();
  let currency = '', timeZone = '';
  for (const r of results(metricBatches)) {
    const date = r.segments?.date, id = idOf(r.campaign?.id);
    if (!dates.includes(date)) continue;
    currency = currency || r.customer?.currencyCode || ''; timeZone = timeZone || r.customer?.timeZone || '';
    const key = `${id}|${date}`;
    const sum = sums.get(key) || { impressions: 0, clicks: 0, cost_micros: 0, conversions: 0 };
    sum.impressions += amount(r.metrics?.impressions); sum.clicks += amount(r.metrics?.clicks);
    sum.cost_micros += amount(r.metrics?.costMicros); sum.conversions += amount(r.metrics?.conversions);
    sums.set(key, sum);
  }
  const rows = [];
  for (const c of campaigns) for (const date of dates) {
    const s = sums.get(`${c.id}|${date}`) || { impressions: 0, clicks: 0, cost_micros: 0, conversions: 0 };
    rows.push({ snapshot_date: snapshot.date, snapshot_slot: snapshot.slot, snapshot_at: snapshot.at, perf_date: date, campaign_id: c.id, campaign_name: c.name, channel: c.channel, status: c.status,
      impressions: Math.round(s.impressions), clicks: Math.round(s.clicks), cost_micros: Math.round(s.cost_micros), conversions: round2(s.conversions), currency_code: currency, time_zone: timeZone });
  }
  return rows;
}

// 전환 종류별(전화·길찾기 등). 0건인 종류는 저장하지 않는다.
export function buildConversionRows({ conversionBatches, from, to, snapshot }) {
  const dates = dateRange(from, to);
  const sums = new Map();
  for (const r of results(conversionBatches)) {
    const date = r.segments?.date, name = String(r.segments?.conversionActionName || '').trim();
    if (!dates.includes(date) || !name) continue;
    const id = idOf(r.campaign?.id);
    const key = `${id}|${date}|${name}`;
    const sum = sums.get(key) || { id, date, name, conversions: 0, all: 0 };
    sum.conversions += amount(r.metrics?.conversions); sum.all += amount(r.metrics?.allConversions);
    sums.set(key, sum);
  }
  return [...sums.values()].filter((s) => s.conversions || s.all).map((s) => ({ snapshot_date: snapshot.date, snapshot_slot: snapshot.slot, snapshot_at: snapshot.at, perf_date: s.date, campaign_id: s.id, action_name: s.name, conversions: round2(s.conversions), all_conversions: round2(s.all) }));
}

// ---------- 검색어·문구(소재) 일별 성과 ----------
// 구글 광고 개선(어떤 말·문구가 반응이 있나)의 근거라 날짜별로 남긴다. 같은 날짜·키는 최신 값으로 덮어쓴다(저장 시각별 이력은 두지 않는다).
export const TEXT_SYNC_DAYS = 7;
export function makeTextQueries(from, to) {
  dateRange(from, to);
  const when = `segments.date BETWEEN '${from}' AND '${to}'`;
  const m = 'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions';
  return {
    campaignTerms: `SELECT campaign.id, segments.date, campaign_search_term_view.search_term, ${m} FROM campaign_search_term_view WHERE ${when}`,
    searchTerms: `SELECT campaign.id, segments.date, search_term_view.search_term, ${m} FROM search_term_view WHERE ${when}`,
    assets: `SELECT campaign.id, asset_group.id, segments.date, asset_group_asset.field_type, asset.text_asset.text, ${m} FROM asset_group_asset WHERE ${when}`
  };
}
const TERM_MAX = 80, ASSET_MAX = 200;
const metricsOf = (r) => ({ impressions: amount(r.metrics?.impressions), clicks: amount(r.metrics?.clicks), cost_micros: amount(r.metrics?.costMicros), conversions: amount(r.metrics?.conversions) });
const toRow = (m) => ({ impressions: Math.round(m.impressions), clicks: Math.round(m.clicks), cost_micros: Math.round(m.cost_micros), conversions: round2(m.conversions) });

// 검색어: 두 보고서(PMax용·검색용)에 같은 줄이 있을 수 있어 더하지 않고 노출이 큰 쪽 한 줄만 쓴다. 비어 있거나 80자를 넘는 말은 저장하지 않는다.
export function buildTermRows({ campaignTermBatches, searchTermBatches, from, to, syncedAt }) {
  const dates = dateRange(from, to);
  const best = new Map();
  const take = (r, term) => {
    const date = r.segments?.date, text = String(term || '').trim();
    if (!dates.includes(date) || !text || text.length > TERM_MAX) return;
    const id = idOf(r.campaign?.id), m = metricsOf(r), key = `${id}|${date}|${text}`;
    const prev = best.get(key);
    if (!prev || m.impressions > prev.m.impressions) best.set(key, { id, date, text, m });
  };
  for (const r of results(campaignTermBatches)) take(r, r.campaignSearchTermView?.searchTerm);
  for (const r of results(searchTermBatches)) take(r, r.searchTermView?.searchTerm);
  return [...best.values()].map(({ id, date, text, m }) => ({ perf_date: date, campaign_id: id, term: text, ...toRow(m), synced_at: syncedAt }));
}

// 문구(글자 소재): 같은 소재가 여러 조합에 쓰이므로 소재끼리 합산하면 캠페인 합계를 넘는다. 합계는 캠페인 표를 쓰고 여기서는 소재끼리 비교만 한다.
// 글자가 없는 소재(이미지 등)는 저장하지 않는다.
export function buildAssetRows({ assetBatches, from, to, syncedAt }) {
  const dates = dateRange(from, to);
  const sums = new Map();
  for (const r of results(assetBatches)) {
    const date = r.segments?.date, text = String(r.asset?.textAsset?.text || '').trim(), field = String(r.assetGroupAsset?.fieldType || '');
    if (!dates.includes(date) || !text || text.length > ASSET_MAX || !field) continue;
    const campaign = idOf(r.campaign?.id), group = idOf(r.assetGroup?.id), m = metricsOf(r), key = `${date}|${group}|${field}|${text}`;
    const s = sums.get(key) || { date, campaign, group, field, text, m: { impressions: 0, clicks: 0, cost_micros: 0, conversions: 0 } };
    for (const k of Object.keys(s.m)) s.m[k] += m[k];
    sums.set(key, s);
  }
  return [...sums.values()].map((s) => ({ perf_date: s.date, campaign_id: s.campaign, asset_group_id: s.group, field_type: s.field, asset_text: s.text, ...toRow(s.m), synced_at: syncedAt }));
}

// ---------- 광고가 나간 곳(유튜브·검색·지도 등)·기기별 성과 ----------
// 클릭이 어디서 오고 어디서 전화·길찾기로 이어지는지가 광고 개선의 가장 큰 근거라 날짜별로 남긴다. 같은 날짜·키는 최신 값으로 덮어쓴다.
export function makeSurfaceQueries(from, to) {
  dateRange(from, to);
  const when = `segments.date BETWEEN '${from}' AND '${to}'`;
  return {
    surface: `SELECT campaign.id, segments.date, segments.ad_network_type, segments.device, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE ${when}`,
    surfaceConversions: `SELECT campaign.id, segments.date, segments.ad_network_type, segments.conversion_action_name, metrics.conversions, metrics.all_conversions FROM campaign WHERE ${when}`
  };
}
const label = (value, max = 40) => { const text = String(value || '').trim(); return text && text.length <= max ? text : ''; };

export function buildSurfaceRows({ surfaceBatches, from, to, syncedAt }) {
  const dates = dateRange(from, to);
  const sums = new Map();
  for (const r of results(surfaceBatches)) {
    const date = r.segments?.date, network = label(r.segments?.adNetworkType), device = label(r.segments?.device);
    if (!dates.includes(date) || !network || !device) continue;
    const id = idOf(r.campaign?.id), m = metricsOf(r), key = `${date}|${id}|${network}|${device}`;
    const s = sums.get(key) || { date, id, network, device, m: { impressions: 0, clicks: 0, cost_micros: 0, conversions: 0 } };
    for (const k of Object.keys(s.m)) s.m[k] += m[k];
    sums.set(key, s);
  }
  return [...sums.values()].filter((s) => s.m.impressions || s.m.clicks || s.m.cost_micros || s.m.conversions)
    .map((s) => ({ perf_date: s.date, campaign_id: s.id, network: s.network, device: s.device, ...toRow(s.m), synced_at: syncedAt }));
}

// 어디서 어떤 전환(전화·길찾기)이 났는지. 0건인 줄은 저장하지 않는다.
export function buildSurfaceConversionRows({ conversionBatches, from, to, syncedAt }) {
  const dates = dateRange(from, to);
  const sums = new Map();
  for (const r of results(conversionBatches)) {
    const date = r.segments?.date, network = label(r.segments?.adNetworkType), name = label(r.segments?.conversionActionName, 100);
    if (!dates.includes(date) || !network || !name) continue;
    const id = idOf(r.campaign?.id), key = `${date}|${id}|${network}|${name}`;
    const s = sums.get(key) || { date, id, network, name, conversions: 0, all: 0 };
    s.conversions += amount(r.metrics?.conversions); s.all += amount(r.metrics?.allConversions);
    sums.set(key, s);
  }
  return [...sums.values()].filter((s) => s.conversions || s.all)
    .map((s) => ({ perf_date: s.date, campaign_id: s.id, network: s.network, action_name: s.name, conversions: round2(s.conversions), all_conversions: round2(s.all), synced_at: syncedAt }));
}
