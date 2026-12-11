# 동물병원 ERP 광고 효율 인수인계 (2026-12-11 갱신)

작업 폴더 `E:\kumin-pharmacy-worktrees\erp-sales` · 브랜치 `feature/erp-sales` · 저장소 `saehkim11/kumin-pharmacy`(**공개 저장소**, 비밀값·고객정보 커밋 금지).
이 파일은 윈도우가 대소문자를 구분하지 않아 `handoff.md`와 같은 파일이다. 2026-12-10 이전 내용(구글 연동 인수인계, "다음 광고 검토" 기능 설명)은 폐기됐다.

## 0. 먼저 읽을 것 (사용자와 규칙)
- 사용자는 **구민동물병원 사장님**(비전문가, 장년층 직원이 ERP를 씀). 답변은 **쉬운 한국어, 짧게**. 보고 4부분: ①바꾼 것 ②확인한 흐름·화면 크기 ③테스트 결과·발견·수정 ④남은 확인. 못 한 검사·위험을 숨기지 않는다. "배포 확인"과 "로컬 확인"을 구분해서 말한다.
- `AGENTS.md` 필독. 요약: 기존 DB 스키마·RLS·인증 변경 금지(새 표를 **추가**하는 것은 사용자 승인 후), `config.js`·`.env*`·`test-accounts.local.json` 값 출력·커밋 금지, **삭제·대량 변경·SQL 실행·Git push는 사용자가 명시적으로 요청할 때만**, 새 라이브러리 금지, 390/768/1440px에서 가로 넘침 없음.
- 광고 설정을 바꾸면 ERP **분석 기록**(`ad_change_log`)에 남긴다(`id = max(id)+1`, `kind`는 bid/photo/title/budget/region/other, 메모 100자 이내). 마지막 id는 13(12/10).
- **루비의원 구글 계정에는 절대 광고 금지.** 광고 설정 변경(구글 API 쓰기 포함)은 사용자 승인 후에만. 사업 성격: 동물병원이고 수의사가 간단한 진료도 하며 **처방약 조제가 초점**(문구에서 "약국"만으로 단정 금지, 가격·"합리적/저렴/최고/전문" 직접 표현 금지, 숨은 글자 금지).
- 이 PC에서 git이 "dubious ownership" 오류를 낸다. 영구 설정을 바꾸지 말고 `git -c safe.directory=E:/kumin-pharmacy-worktrees/erp-sales ...`, `gh`는 `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=E:/kumin-pharmacy-worktrees/erp-sales gh ...`로 쓴다.
- **커밋하지 않는 파일(의도적으로 제외)**: `docs/ads-experiment-design-prompt.md`, `docs/kakao-map-setup.md`, `tools/check-kakao-*.cjs`, `docs/superpowers/specs/2026-12-01-ad-change-log-design.md`.
- 쉘 주의: 따옴표·백슬래시가 많은 코드는 `node -e`/heredoc 대신 **파일로 쓰고 실행**한다(이번 세션에 여러 번 깨짐). `ad-google-view.js`는 CRLF, `ad-core.js`는 LF라 문자열 치환 시 줄바꿈을 맞춘다.

## 1. 지금 배포된 상태 (main `37986a1`, PR #17, 2026-12-11)
GitHub Pages(`https://saehkim11.github.io/kumin-pharmacy/`)에 배포 완료(두 단계 성공, 새 코드 포함·삭제 항목 제거 확인). **관리자 로그인으로 화면을 직접 눌러 본 확인은 못 했다** → 사용자가 광고 효율 > 구글 화면에서 "곳별 목표 달성"과 "A/B 테스트"가 실제 데이터로 나오는지 보고 알려 주기로 함. 로컬 브랜치는 PR 병합 전 커밋 `bd030a4`까지(main에는 병합 커밋 포함, 필요하면 `git fetch && git merge origin/main`).

## 2. 광고 데이터가 흐르는 구조
| 매체 | 저장 | 화면 |
|---|---|---|
| 네이버 | Supabase pg_cron 3개(`ad-naver-sync-0830/1230/2030`, KST 08:30·12:30·20:30) → 서버 함수 `ad-sync-naver-cron` → `ad_performance`. **저장 지역은 전부 '기타'**(네이버 일별 값에 지역 없음). 확정 값이 늦게 반영돼 밤→아침에 크게 바뀐다(12/10 1,469→2,562) | DB 요약 + 자세히 보기는 서버 함수 `ad-sync-naver`로 **실시간** 조회 |
| 당근 | **클라우드 예약 작업**(`trig_01PvbNrpHxqm3VTraqWHW6rH`, 같은 시각) → `ad_performance`(+`daangn_ad_detail`). 당근 MCP(`mcp__daangn-ads__*`, 광고주 2781420)는 **읽기 전용** → 당근 광고 수정은 사장님이 직접 | DB |
| 구글 | Supabase pg_cron 3개(`ad-google-sync-0830/1230/2030`, KST 08:35·12:35·20:35) → 서버 함수 `ad-sync-google-cron`(v4, verify_jwt false, `x-cron-secret`=vault `ad_cron_secret`) → DB 함수로 6개 표 저장(아래). **저장은 2026-12-10 밤부터**(12/7·12/8은 원본으로 1회 보충, 그 이전 기록은 구글에도 없음) | 화면은 **구글에서 실시간**: 서버 함수 `ad-sync-google`(v22, verify_jwt true, **관리자 전용**, 읽기 전용) |
- 12/11 08:30~08:35 자동 저장 세 채널 모두 성공 확인.
- 구글 저장 표(모두 관리자만 읽기, 쓰기는 서비스 역할 전용 DB 함수만, RLS 켜짐, anon·일반 로그인 쓰기 불가 시험 완료): `ad_google_daily`(캠페인×날짜×저장 시각, 오늘·어제 저장), `ad_google_conversion_daily`(전환 종류별), `ad_google_term_daily`(검색어), `ad_google_asset_daily`(제목·설명 등 글자 소재; 문구별 숫자는 합치면 캠페인 합계를 넘음), `ad_google_surface_daily`(유튜브·검색·지도 × 기기), `ad_google_surface_conversion_daily`(곳별 전화·길찾기). 저장 함수: `ad_cron_upsert_google(p_daily,p_conversions)`, `…_text(p_terms,p_assets)`, `…_surface(p_surface,p_conversions)` — 입력 이름에 `p_`를 붙인 이유: 표 칸 이름(`conversions`)과 겹치면 "ambiguous" 오류가 났다. 마이그레이션 문서 `db/42~44`. 검색어 원문은 80자 이하만 저장.
- 수동 실행(비밀 문구를 출력하지 않는 방법): SQL로 `select net.http_post(url := 'https://nqqpquflghztbqaefofa.supabase.co/functions/v1/ad-sync-google-cron', headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='ad_cron_secret')), body := '{}'::jsonb, timeout_milliseconds := 60000)` 후 `net._http_response`에서 응답 확인.
- 서버 함수 배포는 Supabase MCP `deploy_edge_function`(이 PC에 CLI 없음)으로 하며 **전체 파일을 다시 보내야** 한다. 구글 API는 v26, 인증은 `.env.google-ads-secrets.local`(값 출력 금지)의 OAuth 갱신 토큰. 작업용 읽기 스크립트는 세션 임시 폴더에만 있었으니 필요하면 같은 방식(토큰 갱신 → `googleAds:search`)으로 다시 만든다. 구글 날짜 조회는 `LAST_7_DAYS`가 오늘을 빼므로 **날짜를 직접 지정**한다.

## 3. 광고 효율 화면(ERP > 광고 효율) 현재 구조
- 맨 위 **공통 기간 하나**(오늘/최근 7일/30일/이번 달/사용자 지정)와 매체 칩(네이버·당근·구글, 기본 네이버). 네이버·당근·구글 모두 이 기간을 따른다(네이버 자세히 보기는 62일 초과면 조회 대신 안내). 당근 **문구 A/B 비교**만 자체 시작일(누적).
- 네이버: 요약 → 주의 필요 → 네이버 자세히 보기(시간대·기기·시·도·요일, 실시간) → 날짜별 추이(접힘) → 광고 데이터 가져오기(네이버 전용). 지역이 '기타'뿐이면 지역별 효율 표 숨김.
- 당근: 요약 → 주의 필요 → 문구 비교(A/B 카드, 하루 노출·클릭당 비용) → 당근 자세히 보기(검색어·시간대) → 지역별 효율 → 추이.
- 구글: 상태 줄·캠페인 상태 목록 → 요약 카드 → **핵심 발견**(규칙 기반 카드 최대 5개, `Ad.googleInsights`; 표본 경고 맨 위) → **A/B 테스트**(`#gsec-abtest`, `Ad.googleAbTestView`: A=PMax Campaign #1, B=검색 "구민동물병원 | 강동구 검색 테스트"; B 첫 노출일부터 같은 날짜 범위; 14일 + 두 안 모두 클릭 30회 이상 전에는 판단 안 함; 승패 단정 안 함) → 지역 지도 → 광고 설정 보기(접힘) → 자세히 보기 3~4묶음(접힘: 어디서·언제 / 어떤 말·문구 / 목표 달성과 비용 / 캠페인별(2개 이상일 때)) → 날짜별 캠페인 실적. 곳별 목표 달성은 "광고가 나간 곳" 안과 핵심 발견 카드(`netconv`).
- 계산은 `ad-core.js`(순수 함수, 단위 시험), 구글 그리기는 `ad-google-view.js`, 나머지 그리기·필터는 `ad-view.js`, 스타일 `styles.css`(전역 `table{min-width:600px}` 규칙이 있어 새 표는 `min-width:0` 필요).
- **삭제한 것(되살리지 말 것, 사용자 결정)**: "다음 광고 검토" 박스와 기록 파일(JSON) 기능 전체, 지역 실험 화면, 매체 "둘 다" 버튼, 상단 "최근 5일 표"(되돌림 커밋 `f360d63`, 원본 `e1c1b39`). 지역 실험 DB 표(`ad_experiments`, 0건)와 계산 함수는 남아 있음.

## 4. 진행 중인 광고 운영 사실 (2026-12-11 아침 기준)
- **구글 PMax(Campaign #1)** 일예산 1,000원, 13개 지역("해당 위치에 있는 사람"). **새 검색 캠페인**(id 24623707651)은 12/10 켜짐, 지역을 PMax와 동일 13곳으로 확대(ad_change_log 13), **12/11 아침까지 노출 0** → A/B 시작일 미정.
- 12/7~12/10 PMax: 클릭의 87%·광고비의 86%가 **유튜브**, 전환 2건 모두 **유튜브+휴대폰의 "길찾기"**, 전화 전환 0. 검색어로 확인되는 노출은 2%뿐(검색어는 클릭 이유를 거의 못 설명). 구글 광고 링크: 소개 페이지 `https://kumin-vet.github.io/intro.html`(별도 저장소 `kumin-vet/kumin-vet.github.io`; 디자인 인계서 `E:\kumin-intro-design\handoff.md`, 결과물 `output\intro.html`은 미수령).
- 5일 노출·클릭 예(12/7~12/11): 네이버 8,230/14/2,247원, 당근 218/10/900원, 구글 1,600/68/6,644원. "광고노출현황"을 요청받으면 **네이버·당근·구글 3개를 한꺼번에, 오늘 포함 5일, 일별 표**로 보고한다(당근=MCP, 네이버=`ad_performance`, 구글=API 또는 `ad_google_daily`).
- 구글 캘린더 일정: **12/14** "광고 1차 결과 검토(당근 A/B·구글)", **12/24** "광고 2주 비교·개선 카피 제안(PMax vs 검색)". 검색 캠페인 게재 시작일이 정해지면 12/24 일정을 그 날짜+13일로 옮긴다(캘린더 id 12/14: `8oiji458outpmlicpsid2j39h4`, 12/24: `2gduujsegia5uhslejpgg9t9tk`).
- 개선 카피 제안 절차(요청 시): DB에서 문구·검색어·곳별 성과를 읽어 가설+새 카피 후보+검증 기준을 제안 → 승인 후 구글은 API로 적용(당근·네이버는 사장님이 직접 입력) → `ad_change_log` 기록. 광고 전문 서브에이전트에 교정을 맡기고 오케스트레이터가 금지어(가격·합리·저렴·약국·약사·최고·전문 등)를 검수한다.

## 4-1. 카카오 "우리매장 알리기" (2026-12-11 추가, 로컬 커밋만 — push·배포 전)
- **광고 상태**: 12/11 시작, 하루 1,000원, 노출 1회 0.5원(부가세 별도), 지면 카카오톡(더보기 탭 하단)·카카오맵, 6개 동, 소재 4개, 종료일 없음. 공식 보고서 API 없음(모먼트 광고계정 0개). 관리는 `ezad.kakao.com`(모바일 웹 전용).
- **화면 읽는 법**: ego-lite에 카카오 로그인 → `ego-browser`(경로 `C:Program FilesCitro Labsego liteApplication<실행 중 버전>ego-browser.exe`, 샌드박스 밖 실행 필요, PATH에 없음)로 탭에 모바일 에뮬레이션(`Emulation.setUserAgentOverride`·`setDeviceMetricsOverride mobile`) 설정 후 `https://ezad.kakao.com/dsp-home` → "내 광고" → "광고 성과 자세히보기"(`/ad-target/52578/campaign/46821/store/performance`). 성과는 **어제까지만**, 광고 시작 하루 뒤부터 조회 가능. 읽기만 하고 `광고 시작하기`·수정·캐시 충전은 누르지 않는다. 스크립트는 `.mjs` 파일로 써서 `-e "await import('file:///...')"`로 실행(PowerShell 인용 문제).
- **저장**: 표 5개(`ad_kakao_daily/place_daily/area_daily/age_daily/reaction_daily`, `db/45_ad_kakao_daily.sql`, 적용 완료) + 저장 함수 `ad_cron_upsert_kakao(p_daily,p_place,p_area,p_age,p_reaction)`(service_role 전용). 값은 "어제 하루" 기준, 성연령·반응 종류는 카카오가 비율만 줌(비율+환산 건수). 광고비는 노출×0.5 예상(`cost_source=estimated`), 화면 값이면 `screen`. **수집은 자동이 아니다** — 사람이(또는 모델이) 화면을 읽어 Supabase MCP `execute_sql`로 함수를 부른다.
- **화면**: 광고 효율 > 매체 칩 "카카오"(`ad-kakao-core.js` 계산, `ad-kakao-view.js` 그리기, `ad-view.js`의 `renderKakao`). 표 5개를 관리자 권한으로 직접 읽는다. A/B·지도는 없음. 시험: `node tests/ad-kakao-core.test.cjs`(13), `node tests/ad-kakao-ui.test.cjs`(1440/768/390).
- **아직 못 한 일**: ① 실제 성과 화면을 한 번도 읽지 못함(12/12부터 조회 가능) → 읽는 스크립트·저장 호출 확정, 칸 이름·광고비(부가세 포함 여부)·소재별 수치 유무 확인 ② 확인 뒤 필요하면 소재별/업종 평균 클릭률 표 추가 ③ 자동 수집 여부 결정(ego-lite가 켜져 있어야 함) ④ ERP 광고 변경 기록(`ad_change_log`)에 12/11 카카오 광고 시작 기록 여부(사장님이 직접 켰음, 미기록).
- **사용자 계획**: 카카오까지 데이터가 모이면 네 채널 정보를 취합해, A/B가 가능한 채널에서 개선을 반복(RSI 방식)해 간다. 카카오는 A/B 비교 대상이 없어 지금은 관찰용.

## 5. 남은 일
1. **관리자 화면 확인 요청 결과 대기**(구글 곳별 목표 달성·A/B 구역이 실제 데이터로 나오는지).
2. 검색 캠페인 첫 노출일 확인 → A/B 시작일·12/24 일정 조정.
3. 12/14: 당근 A/B 1차(광고당 클릭 20회 이상이면 클릭률 1.5배 차이 판단). **어느 광고가 A/B인지 아직 미확인**(추정: A="구민동물병원 #3", B="B 테스트 1202").
4. 사용자 몫: 구글 제목 3개("약국" 포함) 직접 수정, 구글 지도 프로필 주소("천호동 43-3" vs 네이버 양재대로127길 31 1층 3호)와 웹사이트 칸, 서치 콘솔 확인 파일(받으면 `kumin-vet` 저장소에 추가), 구글 영상 장면은 실제 사진만.
5. 정해지지 않음: 손님에게 "어디서 보고 오셨어요?"를 묻는 기록 방법(네이버·당근은 전환이 0으로만 잡힘), 약 중심 검색어 시험(광고 설정 변경이라 승인 필요, 검색량 확인이 먼저), 수의 광고 규정 확인(미확인).
6. 사용자 확인 필요: 이 저장소가 **공개**인데 광고 운영 문서(이 파일, `docs/ads-experiment-design.md`)가 올라가 있다. 불편하면 비공개 위치로 옮긴다.
7. 다음 후보(이번에 미룸): 세 매체 한눈에 비교 요약, 노출·클릭 색 통일(노출 파랑·클릭 주황), 히트맵·표 통합, 구글 4묶음 재편, 네이버·당근 문장 "전환"→"목표 달성" 통일, 구글 문구 성능 등급(`asset_group_asset.performance_label`) 가져오기(서버 함수 질의 추가·재배포 필요).
8. 알려진 한계: 구글 12/7 이전 기록 없음, 당근 오늘 값은 DB(하루 3번)가 실시간보다 늦다, 모의 데이터로는 네이버·당근의 매출·증분 열(`sale_ad_attribution` 0건)을 못 봤다.

## 6. 검증 방법
- 전체: `npm run qa:static` → `npm run qa:unit`(ad-core 74·ad-google-cron 14 등) → `node tests/ad-google-ui.test.cjs`, `node tests/ad-view-ui.test.cjs`(Playwright 저수준, 1440·768·390px; `AD_SHOT_DIR=<폴더>`로 스크린샷) → `npm run qa:smoke`. 그 밖에 `tests/ad-naver-detail.test.cjs`, `ad-sync.test.cjs`, `ad-local-server.test.cjs`.
- **실행 금지**: `tests/run-ad-efficiency.js`(실제 DB 시험 데이터를 지움).
- 화면 변경은 모의 데이터가 아니라 **실제 구글 값**(읽기)으로도 한 번 돌려 본다(핵심 발견 문구가 직접 분석과 맞는지). 서버 함수 배포 뒤에는 anon 키로 호출해 "관리자만 볼 수 있어요" 403이 오는지로 부팅 확인(키 값은 출력하지 않음).
- 배포 절차(이번에 한 방식): 브랜치 push → `origin/main` 병합 → PR → CI(`Static and public-screen smoke test`) 통과 → 병합(`--merge`) → `Deploy GitHub Pages`·`pages build and deployment` 성공 확인 → 사이트 파일 200과 새 코드 내용 확인. `.github/workflows/deploy-pages.yml`의 `cp` 목록에 없는 새 파일은 배포되지 않는다.

## 7. 변경 이력(요약, 2026-12-10~11)
구글 일별·검색어/문구·곳별 저장 3단계 + 예약 / 서버 함수 `ad-sync-google` 질의 추가(곳별 전환) / 구글 화면 핵심 발견·4묶음·곳별 목표 달성·A/B 테스트 구역 / 3개 매체 화면 정리(공통 기간, 지역 실험·검토 박스·둘 다 삭제) / PR #17로 배포. 상세 근거와 시험은 커밋 메시지(`git log feature/erp-sales`) 참고.
