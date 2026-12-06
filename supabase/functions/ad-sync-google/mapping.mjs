// Google Ads 응답을 읽기 전용 화면 형식으로 변환한다.
export function validRange(from, to) {
  const valid = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  return valid(from) && valid(to) && from <= to && (Date.parse(to) - Date.parse(from)) / 86400000 <= 365;
}
export function makeQuery(from, to) {
  if (!validRange(from, to)) throw new Error('invalid range');
  return `SELECT customer.currency_code, customer.time_zone, campaign.name, campaign.status, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}' ORDER BY segments.date DESC LIMIT 10000`;
}
export function mapResponse(batches) {
  if (!Array.isArray(batches)) throw new Error('invalid response');
  const source = batches.flatMap((batch) => Array.isArray(batch.results) ? batch.results : []);
  const rows = source.map((row) => ({ date: row.segments?.date || '', campaign: row.campaign?.name || '', status: row.campaign?.status || '', impressions: Number(row.metrics?.impressions || 0), clicks: Number(row.metrics?.clicks || 0), costMicros: Number(row.metrics?.costMicros || 0), conversions: Number(row.metrics?.conversions || 0) }));
  return { rows, currencyCode: source[0]?.customer?.currencyCode || null, timeZone: source[0]?.customer?.timeZone || null, truncated: rows.length >= 10000 };
}

// 시간대·요일·기기·키워드·검색어 보고서. 모두 읽기 전용 조회이며 기간 검사를 거친 날짜만 넣는다.
const METRICS = 'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions';
export const BREAKDOWNS = ['hours', 'weekdays', 'devices', 'keywords', 'searchTerms'];
export function makeBreakdownQueries(from, to) {
  if (!validRange(from, to)) throw new Error('invalid range');
  const when = `segments.date BETWEEN '${from}' AND '${to}'`;
  return {
    hours: `SELECT segments.hour, ${METRICS} FROM campaign WHERE ${when}`,
    weekdays: `SELECT segments.day_of_week, ${METRICS} FROM campaign WHERE ${when}`,
    devices: `SELECT segments.device, ${METRICS} FROM campaign WHERE ${when}`,
    keywords: `SELECT ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ${METRICS} FROM keyword_view WHERE ${when} ORDER BY metrics.impressions DESC LIMIT 200`,
    searchTerms: `SELECT search_term_view.search_term, ${METRICS} FROM search_term_view WHERE ${when} ORDER BY metrics.impressions DESC LIMIT 200`
  };
}
// 같은 이름끼리 합쳐 [{ name, match?, impressions, clicks, costMicros, conversions }]로 만든다. 키워드·검색어는 노출 많은 순 100개까지.
export function mapBreakdown(kind, batches) {
  if (!Array.isArray(batches)) throw new Error('invalid response');
  const key = {
    hours: (r) => ({ name: String(Number(r.segments?.hour ?? -1)) }),
    weekdays: (r) => ({ name: r.segments?.dayOfWeek || '' }),
    devices: (r) => ({ name: r.segments?.device || '' }),
    keywords: (r) => ({ name: r.adGroupCriterion?.keyword?.text || '', match: r.adGroupCriterion?.keyword?.matchType || '' }),
    searchTerms: (r) => ({ name: r.searchTermView?.searchTerm || '' })
  }[kind];
  if (!key) throw new Error('invalid kind');
  const map = new Map();
  batches.flatMap((batch) => Array.isArray(batch.results) ? batch.results : []).forEach((row) => {
    const id = key(row);
    if (!id.name || id.name === '-1') return;
    const slot = `${id.name}\u0000${id.match || ''}`;
    const item = map.get(slot) || { ...id, impressions: 0, clicks: 0, costMicros: 0, conversions: 0 };
    item.impressions += Number(row.metrics?.impressions || 0); item.clicks += Number(row.metrics?.clicks || 0);
    item.costMicros += Number(row.metrics?.costMicros || 0); item.conversions += Number(row.metrics?.conversions || 0);
    map.set(slot, item);
  });
  const list = [...map.values()];
  return kind === 'keywords' || kind === 'searchTerms' ? list.sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks).slice(0, 100) : list;
}

// 연결된 광고 계정의 이름·통화·시간대. 실적이 없어도 한 줄이 나오므로 엉뚱한 계정이 연결됐는지 바로 알 수 있다.
export const ACCOUNT_QUERY = 'SELECT customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer LIMIT 1';
export function mapAccount(batches) {
  if (!Array.isArray(batches)) throw new Error('invalid response');
  const customer = batches.flatMap((batch) => Array.isArray(batch.results) ? batch.results : [])[0]?.customer;
  return { accountName: customer?.descriptiveName || null, currencyCode: customer?.currencyCode || null, timeZone: customer?.timeZone || null };
}
