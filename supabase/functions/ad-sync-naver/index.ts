// 네이버 검색광고 성과 가져오기(Supabase Edge Function). 읽기 전용: 네이버에서 읽어 정리된 결과만 돌려주고 DB에는 쓰지 않는다.
// 비밀값은 함수의 Secrets에만 둔다: NAVER_ADS_API_KEY, NAVER_ADS_SECRET_KEY, NAVER_ADS_CUSTOMER_ID
// 호출: POST { action: 'status' } 또는 { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } (관리자 로그인 토큰 필요)
import { MAX_CAMPAIGNS, NAVER_BASE, checkRange, rawRowsFromStats, signNaver, statsQuery } from './mapping.mjs';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// 호출한 사람이 로그인한 관리자인지 확인한다(권한은 DB의 profiles 역할로 판단).
async function isAdmin(req: Request): Promise<boolean> {
  const url = Deno.env.get('SUPABASE_URL');
  const token = req.headers.get('Authorization');
  const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !token || !apikey) return false;
  const headers = { Authorization: token, apikey };
  const user = await fetch(`${url}/auth/v1/user`, { headers });
  if (!user.ok) return false;
  const { id } = await user.json();
  if (!id) return false;
  const profile = await fetch(`${url}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(id)}&active=eq.true`, { headers });
  if (!profile.ok) return false;
  const rows = await profile.json();
  return rows?.[0]?.role === 'admin';
}

async function naver(method: string, uri: string, query: Record<string, string> | null, cred: { key: string; secret: string; customer: string }) {
  const timestamp = String(Date.now());
  const qs = query ? '?' + Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') : '';
  const response = await fetch(NAVER_BASE + uri + qs, {
    method,
    headers: { 'X-Timestamp': timestamp, 'X-API-KEY': cred.key, 'X-Customer': cred.customer, 'X-Signature': await signNaver(timestamp, method, uri, cred.secret) },
  });
  let body: any = null;
  try { body = await response.json(); } catch { /* 본문 없음 */ }
  return { status: response.status, body };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await isAdmin(req))) return json({ error: 'forbidden', message: '관리자만 쓸 수 있어요.' }, 403);

  const cred = { key: Deno.env.get('NAVER_ADS_API_KEY') || '', secret: Deno.env.get('NAVER_ADS_SECRET_KEY') || '', customer: Deno.env.get('NAVER_ADS_CUSTOMER_ID') || '' };
  const configured = Boolean(cred.key && cred.secret && cred.customer);
  let input: any = {};
  try { input = await req.json(); } catch { /* 빈 본문 */ }

  if (input.action === 'status') {
    return json({ connected: configured, message: configured ? '' : '네이버 키가 아직 등록되지 않았어요.' });
  }
  if (!configured) return json({ connected: false, rows: [], message: '네이버 키가 아직 등록되지 않았어요.' });

  const problem = checkRange(input.from, input.to);
  if (problem) return json({ connected: true, rows: [], error: 'range', message: problem }, 400);

  try {
    const campaigns = await naver('GET', '/ncc/campaigns', null, cred);
    if (campaigns.status !== 200 || !Array.isArray(campaigns.body)) {
      return json({ connected: true, rows: [], error: `naver_${campaigns.status}`, message: campaigns.status === 401 || campaigns.status === 403 ? '네이버가 키를 받아들이지 않았어요. 키와 고객 ID를 확인해 주세요.' : '네이버에서 캠페인을 가져오지 못했어요.' });
    }
    const list = campaigns.body.filter((c: any) => c?.nccCampaignId).slice(0, MAX_CAMPAIGNS);
    const rows: unknown[] = []; let skipped = 0; let failed = 0;
    for (let i = 0; i < list.length; i += 4) {
      const results = await Promise.all(list.slice(i, i + 4).map(async (c: any) => ({ c, r: await naver('GET', '/stats', statsQuery(c.nccCampaignId, input.from, input.to), cred) })));
      for (const { c, r } of results) {
        if (r.status !== 200) { failed += 1; continue; }
        const mapped = rawRowsFromStats(r.body, c.name);
        rows.push(...mapped.rows); skipped += mapped.skipped;
      }
    }
    return json({ connected: true, rows, skipped, failed, campaigns: list.length, truncated: campaigns.body.length > list.length });
  } catch {
    return json({ connected: true, rows: [], error: 'network', message: '네이버에 연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
  }
});
