// 네이버 검색광고 성과를 정해진 시각에 자동으로 읽어 ad_performance에 저장한다(Supabase Edge Function).
// 사람이 누르는 버튼용 함수(ad-sync-naver)와 따로 둔다. 이 함수는 로그인 대신 비밀 문구(x-cron-secret)로 확인한다.
// 비밀 문구는 DB의 vault('ad_cron_secret')에만 있고, 확인은 DB 함수 public.ad_cron_secret_ok 가 한다(서비스 역할만 부를 수 있다).
// 네이버 키는 ad-sync-naver 와 같은 Secrets를 쓴다: NAVER_ADS_API_KEY, NAVER_ADS_SECRET_KEY, NAVER_ADS_CUSTOMER_ID
// 저장 규칙은 화면의 "네이버에서 지금 가져오기"와 같다: API로 가져온 줄만 새로 고치고, 직접 입력·CSV 줄은 덮어쓰지 않는다.
// 표에는 직접 쓰지 않고 DB 함수 public.ad_cron_upsert_naver(서비스 역할 전용)를 통해서만 저장한다.
import { NAVER_BASE, collectNaverStats, signNaver } from './mapping.mjs';

const SYNC_DAYS = 7; // 오늘 포함 최근 7일(늦게 반영되는 숫자도 같이 바로잡는다)
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const toInt = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? n : 0; };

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

  // 2) 네이버에서 읽기
  const cred = { key: Deno.env.get('NAVER_ADS_API_KEY') || '', secret: Deno.env.get('NAVER_ADS_SECRET_KEY') || '', customer: Deno.env.get('NAVER_ADS_CUSTOMER_ID') || '' };
  if (!cred.key || !cred.secret || !cred.customer) return json({ saved: 0, message: '네이버 키가 아직 등록되지 않았어요.' });
  const to = kstToday();
  const from = addDays(to, -(SYNC_DAYS - 1));
  let fetched: any;
  try { fetched = await collectNaverStats((uri: string, query: Record<string, string> | null) => naver('GET', uri, query, cred), from, to); }
  catch { return json({ saved: 0, message: '네이버에 연결하지 못했어요.' }, 502); }
  // 일부라도 못 읽었으면 저장하지 않는다(빠진 채로 덮어쓰지 않기 위해).
  if (!fetched.connected || fetched.error || fetched.failed) return json({ saved: 0, from, to, failed: fetched.failed || 0, message: fetched.message || '일부를 읽지 못해 저장하지 않았어요.' }, 502);
  if (!fetched.rows.length) return json({ saved: 0, from, to, message: '가져올 성과가 없었어요.' });

  // 3) DB 함수로 저장한다. API로 가져온 줄만 새로 고치고, 직접 입력·CSV 줄은 DB 함수가 건드리지 않는다.
  const syncedAt = new Date().toISOString();
  const rows = fetched.rows.map((raw: any) => ({
    perf_date: String(raw.statDt || '').slice(0, 10), campaign_name: String(raw.campaign || '').trim(), target_region: String(raw.regionName || '').trim() || '기타',
    impressions: toInt(raw.impCnt), clicks: toInt(raw.clkCnt), spend: toInt(raw.salesAmt), conversions: toInt(raw.ccnt), synced_at: syncedAt,
  }));
  const saved = await fetch(`${url}/rest/v1/rpc/ad_cron_upsert_naver`, { method: 'POST', headers: db, body: JSON.stringify({ rows }) });
  if (!saved.ok) return json({ saved: 0, from, to, message: '저장하지 못했어요.' }, 502);
  const count = Number(await saved.json()) || 0;
  return json({ saved: count, kept: rows.length - count, from, to });
});
