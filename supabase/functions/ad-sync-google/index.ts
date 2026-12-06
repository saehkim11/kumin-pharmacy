// 관리자 전용 Google Ads 읽기 전용 보고서. 비밀값은 서버 환경변수에만 보관한다.
import { validRange, makeQuery, mapResponse, makeBreakdownQueries, mapBreakdown, BREAKDOWNS, ACCOUNT_QUERY, mapAccount, EXTRA_KINDS, makeExtraQueries, mapExtra, resolveCombos } from './mapping.mjs';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function isAdmin(req: Request) {
  const url = Deno.env.get('SUPABASE_URL'), authorization = req.headers.get('Authorization'), apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !authorization || !apikey) return false;
  const headers = { Authorization: authorization, apikey };
  const user = await fetch(`${url}/auth/v1/user`, { headers });
  if (!user.ok) return false;
  const { id } = await user.json();
  if (!id) return false;
  const profile = await fetch(`${url}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(id)}&active=eq.true`, { headers });
  return profile.ok && (await profile.json())?.[0]?.role === 'admin';
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try { if (!(await isAdmin(req))) return json({ connected: false, message: '관리자만 볼 수 있어요.' }, 403); }
  catch { return json({ connected: false, message: '관리자 확인을 완료하지 못했어요.' }, 503); }
  const clientId = Deno.env.get('GOOGLE_ADS_CLIENT_ID') || '', clientSecret = Deno.env.get('GOOGLE_ADS_CLIENT_SECRET') || '', refreshToken = Deno.env.get('GOOGLE_ADS_REFRESH_TOKEN') || '', customerId = (Deno.env.get('GOOGLE_ADS_CUSTOMER_ID') || '').replaceAll('-', ''), managerId = (Deno.env.get('GOOGLE_ADS_LOGIN_CUSTOMER_ID') || '').replaceAll('-', '');
  if (!clientId || !clientSecret || !refreshToken || !/^\d{10}$/.test(customerId) || (managerId && !/^\d{10}$/.test(managerId))) return json({ connected: false, detail: null, message: '구글 광고 연결을 아직 준비하고 있어요.' });
  let input: any;
  try { input = await req.json(); } catch { return json({ connected: true, detail: null, message: '조회 기간을 확인해 주세요.' }, 400); }
  if (!validRange(input?.from, input?.to)) return json({ connected: true, detail: null, message: '조회 기간을 확인해 주세요.' }, 400);
  try {
    const token = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }) });
    if (!token.ok) return json({ connected: true, detail: null, message: '구글 계정 권한을 확인해 주세요.' }, 502);
    const { access_token: accessToken } = await token.json();
    if (!accessToken) return json({ connected: true, detail: null, message: '구글 계정 권한을 확인해 주세요.' }, 502);
    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
    if (managerId) headers['login-customer-id'] = managerId;
    const response = await fetch(`https://googleads.googleapis.com/v26/customers/${customerId}/googleAds:searchStream`, { method: 'POST', headers, body: JSON.stringify({ query: makeQuery(input.from, input.to) }) });
    if (!response.ok) return json({ connected: true, detail: null, message: '구글 광고를 불러오지 못했어요. 계정 권한과 연결 승인을 확인해 주세요.' }, 502);
    const detail: any = mapResponse(await response.json());
    // 시간대·요일·기기·키워드·검색어는 보조 정보라 하나가 실패해도 나머지는 보여 준다(실패한 이름은 failed에 담는다).
    const queries: Record<string, string> = makeBreakdownQueries(input.from, input.to);
    const extraQueries: Record<string, string> = makeExtraQueries(input.from, input.to);
    const run = async (kind: string, query: string, map: (kind: string, body: any) => unknown) => {
      const res = await fetch(`https://googleads.googleapis.com/v26/customers/${customerId}/googleAds:searchStream`, { method: 'POST', headers, body: JSON.stringify({ query }) });
      if (!res.ok) throw new Error(kind);
      return map(kind, await res.json());
    };
    // 읽기 전용 조회를 한꺼번에 병렬로 보낸다. 하나가 실패해도 나머지는 그대로 돌려준다.
    const [extras, more] = await Promise.all([
      Promise.allSettled(BREAKDOWNS.map((kind: string) => run(kind, queries[kind], mapBreakdown))),
      Promise.allSettled(EXTRA_KINDS.map((kind: string) => run(kind, extraQueries[kind], mapExtra)))
    ]);
    // 계정 이름은 실적이 없어도 알려 준다. 실패해도 나머지 화면은 그대로 보여 준다.
    try {
      const acc = await fetch(`https://googleads.googleapis.com/v26/customers/${customerId}/googleAds:searchStream`, { method: 'POST', headers, body: JSON.stringify({ query: ACCOUNT_QUERY }) });
      if (acc.ok) { const info = mapAccount(await acc.json()); detail.accountName = info.accountName; detail.currencyCode = detail.currencyCode || info.currencyCode; detail.timeZone = detail.timeZone || info.timeZone; }
    } catch { /* 이름 없이 보여 준다 */ }
    detail.failed = [];
    BREAKDOWNS.forEach((kind: string, index: number) => { const r = extras[index]; if (r.status === 'fulfilled') detail[kind] = r.value; else { detail[kind] = []; detail.failed.push(kind); } });
    EXTRA_KINDS.forEach((kind: string, index: number) => { const r = more[index]; if (r.status === 'fulfilled') detail[kind] = r.value; else { detail[kind] = kind === 'extraMetrics' ? null : []; detail.failed.push(kind); } });
    // 소재 번호를 글자로 바꾼 뒤 번호표는 화면으로 보내지 않는다.
    detail.topCombinations = resolveCombos(detail.topCombinations, detail.assetLookup);
    delete detail.assetLookup;
    detail.failed = detail.failed.filter((k: string) => k !== 'assetLookup');
    return json({ connected: true, detail, message: '' });
  } catch { return json({ connected: true, detail: null, message: '구글 광고에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.' }, 502); }
});
