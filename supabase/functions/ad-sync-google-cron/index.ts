// 구글 광고 성과를 정해진 시각에 읽어 ad_google_daily·ad_google_conversion_daily에 저장한다(Supabase Edge Function).
// 구글에는 읽기 조회만 한다(광고 생성·수정 없음). 로그인 대신 비밀 문구(x-cron-secret)로 확인한다(네이버 자동 저장과 같은 방식).
// 비밀 문구 확인은 DB 함수 public.ad_cron_secret_ok, 저장은 DB 함수 public.ad_cron_upsert_google(둘 다 서비스 역할 전용)만 쓴다.
// 구글 키는 ad-sync-google 과 같은 Secrets를 쓴다: GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET, GOOGLE_ADS_REFRESH_TOKEN, GOOGLE_ADS_CUSTOMER_ID(선택: GOOGLE_ADS_LOGIN_CUSTOMER_ID)
import { SYNC_DAYS, TEXT_SYNC_DAYS, addDays, buildAssetRows, buildConversionRows, buildDailyRows, buildSurfaceConversionRows, buildSurfaceRows, buildTermRows, kstNow, makeCronQueries, makeSurfaceQueries, makeTextQueries, slotOf } from './mapping.mjs';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json({ error: 'config' }, 500);
  const db = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };

  // 1) 비밀 문구 확인
  const candidate = req.headers.get('x-cron-secret') || '';
  if (!candidate) return json({ error: 'forbidden' }, 403);
  const check = await fetch(`${url}/rest/v1/rpc/ad_cron_secret_ok`, { method: 'POST', headers: db, body: JSON.stringify({ candidate }) });
  if (!check.ok || (await check.json()) !== true) return json({ error: 'forbidden' }, 403);

  // 2) 구글에서 읽기
  const clientId = Deno.env.get('GOOGLE_ADS_CLIENT_ID') || '', clientSecret = Deno.env.get('GOOGLE_ADS_CLIENT_SECRET') || '', refreshToken = Deno.env.get('GOOGLE_ADS_REFRESH_TOKEN') || '';
  const customerId = (Deno.env.get('GOOGLE_ADS_CUSTOMER_ID') || '').replaceAll('-', ''), managerId = (Deno.env.get('GOOGLE_ADS_LOGIN_CUSTOMER_ID') || '').replaceAll('-', '');
  if (!clientId || !clientSecret || !refreshToken || !/^\d{10}$/.test(customerId) || (managerId && !/^\d{10}$/.test(managerId))) return json({ saved: 0, message: '구글 광고 연결이 아직 준비되지 않았어요.' });

  const now = kstNow();
  const to = now.date, from = addDays(to, -(SYNC_DAYS - 1));
  const snapshot = { date: now.date, slot: slotOf(now.hour), at: new Date().toISOString() };
  let queries: Record<string, string>;
  try { queries = makeCronQueries(from, to); } catch { return json({ saved: 0, message: '기간을 만들지 못했어요.' }, 500); }

  let batches: Record<string, any>;
  let run: (query: string) => Promise<any> = async () => { throw new Error('not ready'); };
  try {
    const token = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }) });
    if (!token.ok) return json({ saved: 0, message: '구글 계정 권한을 확인해 주세요.' }, 502);
    const { access_token: accessToken } = await token.json();
    if (!accessToken) return json({ saved: 0, message: '구글 계정 권한을 확인해 주세요.' }, 502);
    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
    if (managerId) headers['login-customer-id'] = managerId;
    run = async (query: string) => {
      const res = await fetch(`https://googleads.googleapis.com/v26/customers/${customerId}/googleAds:searchStream`, { method: 'POST', headers, body: JSON.stringify({ query }) });
      if (!res.ok) throw new Error('google');
      return await res.json();
    };
    const [campaigns, metrics, conversions] = await Promise.all([run(queries.campaigns), run(queries.metrics), run(queries.conversions)]);
    batches = { campaigns, metrics, conversions };
  } catch { return json({ saved: 0, message: '구글 광고를 읽지 못해 저장하지 않았어요.' }, 502); }

  // 3) 줄로 바꾸기. 하나라도 이상하면 저장하지 않는다(빠지거나 잘못된 채로 남기지 않기 위해).
  let daily, conversions;
  try {
    daily = buildDailyRows({ campaignBatches: batches.campaigns, metricBatches: batches.metrics, from, to, snapshot });
    conversions = buildConversionRows({ conversionBatches: batches.conversions, from, to, snapshot });
  } catch { return json({ saved: 0, from, to, message: '구글 응답을 확인하지 못해 저장하지 않았어요.' }, 502); }
  if (!daily.length) return json({ saved: 0, from, to, message: '저장할 캠페인이 없었어요.' });

  // 4) DB 함수로 저장
  const saved = await fetch(`${url}/rest/v1/rpc/ad_cron_upsert_google`, { method: 'POST', headers: db, body: JSON.stringify({ p_daily: daily, p_conversions: conversions }) });
  if (!saved.ok) return json({ saved: 0, from, to, message: '저장하지 못했어요.' }, 502);
  const savedCount = Number(await saved.json()) || 0;

  // 5) 검색어·문구 일별 성과(최근 7일, 같은 날짜·키는 최신 값으로 덮어씀). 여기서 실패해도 위의 저장은 그대로 두고 알린다.
  let textSaved = 0, textMessage = '';
  try {
    const textFrom = addDays(to, -(TEXT_SYNC_DAYS - 1));
    const tq = makeTextQueries(textFrom, to);
    const [campaignTerms, searchTerms, assets] = await Promise.all([run(tq.campaignTerms), run(tq.searchTerms), run(tq.assets)]);
    const terms = buildTermRows({ campaignTermBatches: campaignTerms, searchTermBatches: searchTerms, from: textFrom, to, syncedAt: snapshot.at });
    const assetRows = buildAssetRows({ assetBatches: assets, from: textFrom, to, syncedAt: snapshot.at });
    const savedText = await fetch(`${url}/rest/v1/rpc/ad_cron_upsert_google_text`, { method: 'POST', headers: db, body: JSON.stringify({ p_terms: terms, p_assets: assetRows }) });
    if (!savedText.ok) textMessage = '검색어·문구를 저장하지 못했어요.'; else textSaved = Number(await savedText.json()) || 0;
  } catch { textMessage = '검색어·문구를 읽지 못해 저장하지 않았어요.'; }

  // 6) 광고가 나간 곳(유튜브·검색·지도)·기기별 성과(최근 7일, 최신 값으로 덮어씀). 여기서 실패해도 위의 저장은 그대로 두고 알린다.
  let surfaceSaved = 0, surfaceMessage = '';
  try {
    const sFrom = addDays(to, -(TEXT_SYNC_DAYS - 1));
    const sq = makeSurfaceQueries(sFrom, to);
    const [surfaceBatches, surfaceConversionBatches] = await Promise.all([run(sq.surface), run(sq.surfaceConversions)]);
    const surface = buildSurfaceRows({ surfaceBatches, from: sFrom, to, syncedAt: snapshot.at });
    const surfaceConversions = buildSurfaceConversionRows({ conversionBatches: surfaceConversionBatches, from: sFrom, to, syncedAt: snapshot.at });
    const savedSurface = await fetch(`${url}/rest/v1/rpc/ad_cron_upsert_google_surface`, { method: 'POST', headers: db, body: JSON.stringify({ p_surface: surface, p_conversions: surfaceConversions }) });
    if (!savedSurface.ok) surfaceMessage = '나간 곳별 성과를 저장하지 못했어요.'; else surfaceSaved = Number(await savedSurface.json()) || 0;
  } catch { surfaceMessage = '나간 곳별 성과를 읽지 못해 저장하지 않았어요.'; }
  return json({ saved: savedCount, daily: daily.length, conversions: conversions.length, textSaved, textMessage, surfaceSaved, surfaceMessage, slot: snapshot.slot, from, to });
});
