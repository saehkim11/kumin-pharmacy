// Google Ads 응답을 읽기 전용 화면 형식으로 변환한다.
export function validRange(from, to) {
  const valid = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  return valid(from) && valid(to) && from <= to && (Date.parse(to) - Date.parse(from)) / 86400000 <= 365;
}
export function makeQuery(from, to) {
  if (!validRange(from, to)) throw new Error('invalid range');
  return `SELECT customer.currency_code, customer.time_zone, campaign.id, campaign.name, campaign.status, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}' ORDER BY segments.date DESC LIMIT 10000`;
}
export function mapResponse(batches) {
  if (!Array.isArray(batches)) throw new Error('invalid response');
  const source = batches.flatMap((batch) => Array.isArray(batch.results) ? batch.results : []);
  const metric = (value) => value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
  const rows = source.map((row) => ({ date: row.segments?.date || '', campaignId: String(row.campaign?.id || ''), campaign: row.campaign?.name || '', status: row.campaign?.status || '', impressions: metric(row.metrics?.impressions), clicks: metric(row.metrics?.clicks), costMicros: metric(row.metrics?.costMicros), conversions: metric(row.metrics?.conversions) }));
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

// ---------- 자세히 보기용 추가 조회(모두 읽기 전용) ----------
// 날짜가 필요한 조회는 기간 검사를 거친 날짜만 넣고, 나머지는 설정·상태를 읽는 조회다. 하나가 실패해도 나머지는 화면에 보인다.
export const EXTRA_KINDS = ['regions', 'campaignSearchTerms', 'networks', 'networkConversions', 'assetGroups', 'assets', 'assetTexts', 'assetPolicy', 'topCombinations', 'assetLookup', 'campaignStatus', 'assetGroupStatus', 'locationSettings', 'searchThemes', 'conversionActions', 'conversionsByAction', 'extraMetrics', 'ageRanges', 'genders'];
export function makeExtraQueries(from, to) {
  if (!validRange(from, to)) throw new Error('invalid range');
  const when = `segments.date BETWEEN '${from}' AND '${to}'`;
  return {
    regions: `SELECT campaign_criterion.criterion_id, campaign_criterion.location.geo_target_constant, ${METRICS} FROM location_view WHERE ${when}`,
    campaignSearchTerms: `SELECT campaign_search_term_view.search_term, ${METRICS} FROM campaign_search_term_view WHERE ${when}`,
    networks: `SELECT segments.ad_network_type, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE ${when}`,
    networkConversions: `SELECT segments.ad_network_type, segments.conversion_action_name, metrics.conversions, metrics.all_conversions FROM campaign WHERE ${when}`,
    assetGroups: `SELECT asset_group.id, asset_group.name, asset_group.ad_strength, ${METRICS} FROM asset_group WHERE ${when}`,
    assets: `SELECT asset_group.name, asset_group_asset.field_type, asset_group_asset.status, asset.text_asset.text, metrics.impressions, metrics.clicks, metrics.cost_micros FROM asset_group_asset WHERE ${when}`,
    assetTexts: 'SELECT asset_group.name, asset_group_asset.field_type, asset_group_asset.status, asset.text_asset.text FROM asset_group_asset',
    assetPolicy: 'SELECT asset_group_asset.field_type, asset_group_asset.policy_summary.approval_status, asset_group_asset.policy_summary.review_status FROM asset_group_asset',
    topCombinations: `SELECT asset_group.name, asset_group_top_combination_view.asset_group_top_combinations FROM asset_group_top_combination_view WHERE ${when}`,
    assetLookup: 'SELECT asset.resource_name, asset.text_asset.text FROM asset WHERE asset.type = TEXT',
    campaignStatus: 'SELECT campaign.name, campaign.status, campaign.primary_status, campaign.primary_status_reasons, campaign.serving_status, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign_budget.amount_micros FROM campaign',
    assetGroupStatus: 'SELECT asset_group.name, asset_group.primary_status, asset_group.primary_status_reasons, asset_group.ad_strength FROM asset_group',
    locationSettings: 'SELECT campaign_criterion.location.geo_target_constant, campaign_criterion.negative FROM campaign_criterion WHERE campaign_criterion.type = LOCATION',
    searchThemes: 'SELECT asset_group_signal.search_theme.text FROM asset_group_signal',
    conversionActions: 'SELECT conversion_action.name, conversion_action.type, conversion_action.status FROM conversion_action',
    conversionsByAction: `SELECT segments.conversion_action_name, metrics.all_conversions, metrics.conversions FROM campaign WHERE ${when}`,
    extraMetrics: `SELECT metrics.interactions, metrics.average_cpc, metrics.cost_per_conversion, metrics.all_conversions, metrics.phone_calls, metrics.view_through_conversions, metrics.interaction_rate FROM campaign WHERE ${when}`,
    ageRanges: `SELECT ad_group_criterion.age_range.type, ${METRICS} FROM age_range_view WHERE ${when}`,
    genders: `SELECT ad_group_criterion.gender.type, ${METRICS} FROM gender_view WHERE ${when}`
  };
}
const resultsOf = (batches) => batches.flatMap((batch) => (Array.isArray(batch.results) ? batch.results : []));
const n = (v) => Number(v) || 0;
const idOf = (resource) => String(resource || '').split('/').pop();
// 이름이 같은 줄끼리 합친다. 실적이 0이어도 줄은 남긴다(예: 노출 지역 13곳).
function groupSum(rows, keyOf, makeId, fields = ['impressions', 'clicks', 'costMicros', 'conversions'], sourceOf = (r) => r.metrics) {
  const map = new Map();
  rows.forEach((row) => {
    const id = makeId(row);
    const key = keyOf(row);
    if (!key) return;
    const item = map.get(key) || { ...id, ...Object.fromEntries(fields.map((f) => [f, 0])) };
    fields.forEach((f) => { item[f] += n(sourceOf(row)?.[f]); });
    map.set(key, item);
  });
  return [...map.values()];
}
const byViews = (a, b) => b.impressions - a.impressions || b.clicks - a.clicks;
export function mapExtra(kind, batches) {
  if (!Array.isArray(batches)) throw new Error('invalid response');
  const rows = resultsOf(batches);
  const text = (v) => (typeof v === 'string' ? v : '');
  switch (kind) {
    case 'regions': return groupSum(rows, (r) => idOf(r.campaignCriterion?.location?.geoTargetConstant), (r) => ({ id: idOf(r.campaignCriterion?.location?.geoTargetConstant) }));
    case 'campaignSearchTerms': return groupSum(rows, (r) => r.campaignSearchTermView?.searchTerm, (r) => ({ name: r.campaignSearchTermView?.searchTerm })).sort(byViews).slice(0, 100);
    case 'networks': return groupSum(rows, (r) => r.segments?.adNetworkType, (r) => ({ name: r.segments?.adNetworkType }), ['impressions', 'clicks', 'costMicros', 'conversions']);
    // 광고가 나간 곳 × 전환 종류(전화·길찾기). 0건인 줄은 뺀다.
    case 'networkConversions': return groupSum(rows, (r) => (r.segments?.adNetworkType && r.segments?.conversionActionName ? `${r.segments.adNetworkType}\u0000${r.segments.conversionActionName}` : ''), (r) => ({ network: r.segments?.adNetworkType, name: r.segments?.conversionActionName }), ['conversions', 'allConversions']).filter((x) => x.conversions || x.allConversions);
    case 'assetGroups': return groupSum(rows, (r) => r.assetGroup?.id || r.assetGroup?.name, (r) => ({ id: String(r.assetGroup?.id || ''), name: r.assetGroup?.name || '', adStrength: r.assetGroup?.adStrength || '' }));
    case 'assets': return groupSum(rows, (r) => `${r.assetGroup?.name}\u0000${r.assetGroupAsset?.fieldType}\u0000${r.asset?.textAsset?.text || ''}\u0000${r.assetGroupAsset?.status}`, (r) => ({ group: r.assetGroup?.name || '', field: r.assetGroupAsset?.fieldType || '', status: r.assetGroupAsset?.status || '', text: text(r.asset?.textAsset?.text) }), ['impressions', 'clicks', 'costMicros']).sort(byViews).slice(0, 200);
    case 'assetTexts': return rows.map((r) => ({ group: r.assetGroup?.name || '', field: r.assetGroupAsset?.fieldType || '', status: r.assetGroupAsset?.status || '', text: text(r.asset?.textAsset?.text) })).filter((r) => r.field).slice(0, 300);
    case 'assetPolicy': return groupSum(rows, (r) => `${r.assetGroupAsset?.fieldType}\u0000${r.assetGroupAsset?.policySummary?.approvalStatus}\u0000${r.assetGroupAsset?.policySummary?.reviewStatus}`, (r) => ({ field: r.assetGroupAsset?.fieldType || '', approval: r.assetGroupAsset?.policySummary?.approvalStatus || '', review: r.assetGroupAsset?.policySummary?.reviewStatus || '' }), ['count'], () => ({ count: 1 }));
    case 'topCombinations': return rows.map((r) => ({ group: r.assetGroup?.name || '', combos: (r.assetGroupTopCombinationView?.assetGroupTopCombinations || []).slice(0, 5).map((c) => (c.assetCombinationServedAssets || []).map((a) => ({ asset: a.asset || '', field: a.servedAssetFieldType || '' }))) })).filter((r) => r.combos.length);
    case 'assetLookup': return rows.map((r) => ({ resource: r.asset?.resourceName || '', text: text(r.asset?.textAsset?.text) })).filter((r) => r.resource && r.text);
    case 'campaignStatus': return rows.map((r) => ({ name: r.campaign?.name || '', status: r.campaign?.status || '', primaryStatus: r.campaign?.primaryStatus || '', reasons: r.campaign?.primaryStatusReasons || [], servingStatus: r.campaign?.servingStatus || '', channel: r.campaign?.advertisingChannelType || '', bidding: r.campaign?.biddingStrategyType || '', budgetMicros: n(r.campaignBudget?.amountMicros) }));
    case 'assetGroupStatus': return rows.map((r) => ({ name: r.assetGroup?.name || '', primaryStatus: r.assetGroup?.primaryStatus || '', reasons: r.assetGroup?.primaryStatusReasons || [], adStrength: r.assetGroup?.adStrength || '' }));
    case 'locationSettings': return rows.map((r) => ({ id: idOf(r.campaignCriterion?.location?.geoTargetConstant), negative: Boolean(r.campaignCriterion?.negative) })).filter((r) => r.id);
    case 'searchThemes': return rows.map((r) => r.assetGroupSignal?.searchTheme?.text).filter((t) => typeof t === 'string' && t);
    case 'conversionActions': return rows.map((r) => ({ name: r.conversionAction?.name || '', type: r.conversionAction?.type || '', status: r.conversionAction?.status || '' })).filter((r) => r.name);
    case 'conversionsByAction': return groupSum(rows, (r) => r.segments?.conversionActionName, (r) => ({ name: r.segments?.conversionActionName }), ['allConversions', 'conversions']);
    case 'extraMetrics': return rows.reduce((sum, r) => ({ interactions: sum.interactions + n(r.metrics?.interactions), allConversions: sum.allConversions + n(r.metrics?.allConversions), phoneCalls: sum.phoneCalls + n(r.metrics?.phoneCalls), viewThroughConversions: sum.viewThroughConversions + n(r.metrics?.viewThroughConversions) }), { interactions: 0, allConversions: 0, phoneCalls: 0, viewThroughConversions: 0 });
    case 'ageRanges': return groupSum(rows, (r) => r.adGroupCriterion?.ageRange?.type, (r) => ({ name: r.adGroupCriterion?.ageRange?.type }));
    case 'genders': return groupSum(rows, (r) => r.adGroupCriterion?.gender?.type, (r) => ({ name: r.adGroupCriterion?.gender?.type }));
    default: throw new Error('invalid kind');
  }
}
// 가장 잘 보인 조합의 소재 번호를 글자로 바꾼다. 글자를 못 찾은 소재(이미지 등)는 text가 빈 칸이다.
export function resolveCombos(combos, lookup) {
  const names = new Map((Array.isArray(lookup) ? lookup : []).map((l) => [l.resource, l.text]));
  return (Array.isArray(combos) ? combos : []).map((c) => ({ group: c.group, combos: c.combos.map((list) => list.map((a) => ({ field: a.field, text: names.get(a.asset) || '' }))) }));
}
