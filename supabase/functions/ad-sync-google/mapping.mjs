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
