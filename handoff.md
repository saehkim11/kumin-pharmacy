# 동물병원 ERP sales 인수인계 (Codex → Claude)

작성: 2026-12-10 · 작업 폴더 `E:\kumin-pharmacy-worktrees\erp-sales` · 브랜치 `feature/erp-sales` (HEAD `6b8d275`, main 반영분까지 커밋됨)
이 파일은 옛 구글 광고 인수인계(`handoff.md`, 내용은 이미 배포됨)를 사용자 승인으로 **덮어쓴** 것이다(윈도우는 대소문자를 구분하지 않아 같은 파일).

## 1. 지금 하던 일
ERP **광고 효율** 화면에 **"다음 광고 검토"** 기능을 추가하는 중이었다.
네이버·당근·구글 세 채널의 근거 조회 → 가설 → A/B 실험안 작성 → 결과 기록 → 다음 후보를 한 흐름에서 보는 관리자 화면.
- 설계서(승인됨): `docs/ads-experiment-design.md`, 설계 프롬프트: `docs/ads-experiment-design-prompt.md`
- 첫 버전 저장 방식: DB 변경 없이 **관리자가 JSON 기록 파일**을 열고 → 추가 → 새 파일로 내려받기. 기록·내보내기는 광고 상태를 바꾸지 않는다.
- 사용자 결정(2026-12-10): PMax(Campaign #1)는 넓은 지역 유지, 새 구글 검색 캠페인은 강동구만, **비교는 강동구끼리**(PMax 강동구 분리 불가 항목은 "비교 불가"), 구글 전체 비용·문의 전후 비교는 별도. 구현은 "Sol Medium" 단계로 넘어간 상태였다.
- Codex 마지막 상태(20:45): 관리자 화면에서 근거 선택 → 실험안 작성 → 기록 파일 저장·재열기까지 확인함. 검수에서 **"조기 점검을 저장하면 14일 검토가 건너뛰어질 수 있는 문제"** 를 찾아 **수정 중이었다**(수정 완료 여부 미확인).

## 2. 작업 트리 상태 (커밋 안 됨)
수정 8개(+675/-42): `ad-api.js`(+52) `ad-core.js`(+140) `ad-view.js`(+413) `app.js` `index.html` `styles.css` `supabase/functions/ad-sync-google/mapping.mjs` `tools/naver-keywords.js`
미추적: `docs/ads-experiment-design*.md`, `docs/kakao-map-setup.md`, `tools/check-kakao-{moment,place}.cjs`, `docs/superpowers/specs/2026-12-01-ad-change-log-design.md`
- **`docs/superpowers/specs/2026-12-01-ad-change-log-design.md`는 기존의 별도 미추적 작업이라 커밋에 넣지 않는다.**
- `git stash@{0}`("codex-preserve-main-before-profit-analysis")은 다른 작업 것. 건드리지 않는다.
- 이 PC에서 git이 "dubious ownership"을 낸다. 영구 설정을 바꾸지 말고 `git -c safe.directory=E:/kumin-pharmacy-worktrees/erp-sales ...` 로 쓴다.

## 3. 검증 상태 (2026-12-10 20:50 확인)
| 검사 | 결과 |
|---|---|
| `node --check app.js` / `ad-view.js` | 통과 |
| `tests/ad-api.test.cjs` | 6개 통과 |
| `tests/ad-google.test.cjs` | 통과 |
| `tests/ad-core.test.cjs` | **55 통과, 2 실패** (`googleNetworkView…conversion…` 기대 "길찾기" 0 vs 실제 "구글 자체 경로 요청" null / `googleDetailView 검색 캠페인 검색어와 자동 최적화 검색어를 합친다` 합계 값 불일치) |
| `tests/ad-google-ui.test.cjs` | **실패** (`richChecks`, 문구 `길찾기"만 전환으로 세고` 없음. 화면 문구가 바뀐 것으로 보임) |
| 새 기능(실험 기록·조회)용 테스트 | **없음** (tests에 신규 파일 없음) |
| 전체 `npm run qa:ci`, Playwright 화면 시험 | 이번 인수 시점에는 미실행 |
→ 실패 2건이 "테스트가 옛 동작 기준"인지 "코드 회귀"인지 아직 구분하지 못했다. 원인 확인이 첫 작업.

## 4. 이번 세션에서 일어난 실제 광고 변경 (ERP 기록 누락)
- 2026-12-10 20:34 구글 `Campaign #1`(PMax) 일예산 → 1,000원(사용자가 직접 변경), `구민동물병원 | 강동구 검색 테스트`(표준 검색) 활성화(일예산 1,000원, 심사 중). 합계 일예산 설정 2,000원.
- `ad_change_log` 마지막 행은 id 10(12/8). **위 두 건이 기록되어 있지 않다.** 규칙상 광고 설정 변경은 ERP `ad_change_log`에 남긴다(insert `id = max(id)+1`, `kind`, `memo` 약 60자). 사용자 확인 후 기록할 것.
- 같은 날 구글 광고 노출 현황: 12/6~12/10 클릭 62회, 광고비 6,268원, 전환 2건(전화/길찾기 구분 안 함).

## 5. 지킬 규칙 (AGENTS.md·사용자)
- 사용자는 장년층 직원. 보고는 쉬운 한국어, 4부분(변경 / 확인한 흐름·화면 크기 / 테스트·발견·수정 / 남은 확인).
- DB 스키마·RLS·인증 변경 금지, 새 라이브러리 금지, `config.js`·`.env*`·`test-accounts.local.json` 값 출력·커밋 금지.
- 삭제·대량 데이터 변경·SQL 실행·**Git push는 사용자가 명시적으로 요청할 때만**. `tests/run-ad-efficiency.js`는 실DB 시험데이터를 삭제하므로 실행 금지.
- 루비의원 구글 계정에는 광고 금지. 광고 실제 설정 변경은 사용자 승인 후에만(이 기능은 광고 상태를 바꾸지 않아야 한다).
- 로컬 미리보기: `node tools/local-erp-server.js 4191` (4190은 일부 브라우저에서 막힘). 화면 확인은 390/768/1440px.

## 6. 작업 계획 (1~5·6·7 완료, 아래 진행 기록 참고)
1. **현황 고정**: 작업 트리 diff를 읽고 Codex의 수정 중이던 "조기 점검 → 14일 검토 건너뜀" 버그가 고쳐졌는지 확인. 실패 테스트 3건 원인 분류.
2. **실패 테스트 정리**: 코드 회귀면 코드를, 옛 기대값이면 테스트를 갱신. `qa:unit` 전체 통과 확인.
3. **새 기능 테스트 추가(TDD)**: 실험 기록 JSON 읽기·검증·추가·내보내기(revision/parentDigest), 14일 검토 일정 계산(조기 점검이 첫 검토를 건너뛰지 않음), 합계 중복 방지(네이버 "기타"+세부 지역), 시각이 다른 데이터의 증감률 숨김.
4. **화면 시험**: Playwright 저수준 API로 관리자 로그인 → 광고 효율 → 다음 광고 검토 → 근거 선택·실험안·저장·재열기. staff 계정에는 안 보이는지. 390/768/1440px 가로 넘침 확인.
5. **전체 점검**: `npm run qa:static` + `qa:unit` + 가능하면 `qa:smoke`. 실패는 숨기지 않고 보고.
6. **ERP 변경 기록 보완**(사용자 확인 후): 12/10 구글 예산 변경·검색 캠페인 활성화를 `ad_change_log`에 기록.
7. **커밋**: 위 기능만 골라서 커밋(위 미추적 spec 파일 제외). push·PR·배포는 사용자 요청 시에만.
8. 각 단계 후 이 파일의 "진행 기록"을 갱신.

## 7. 진행 기록
- 2026-12-10 인수: 코드·git·Codex 세션 로그를 확인하고 이 문서를 작성. 사용자 승인 후 진행.
- 2026-12-10 1~2단계 완료: "14일 검토 건너뜀" 문제는 `validateJournal`의 `scheduledFor < nextReview` 거부로 이미 막혀 있음을 확인(결과 입력은 예정일 이후에만 가능). 실패 테스트 3건은 Codex가 의도적으로 바꾼 동작(전환 이름 "길찾기 (소개 페이지 지도 보기 클릭)"/"구글 자체 경로 요청", 검색어는 한 보고서만 사용, 안내 문구)에 대한 옛 기대값이라 테스트를 갱신함(코드 회귀 아님).
- 3단계 완료: `tests/ad-journal.test.cjs` 13개 신설(기록 검증·digest·가져오기 판정·검토일 계산·조기 점검 거부·비교 가능 조건). 조기 점검 거부 규칙을 일부러 끄면 실패함을 확인. `qa:unit`에 ad-core·ad-journal 추가.
- 4단계 완료: `tests/ad-review-ui.test.cjs` 신설(1440·768·390px): 카드 열기 → 파일 열기 → 후보 → 실제 시작일 → 내려받기(revision 2, parentDigest) → 다시 열기 → 잘못된 파일 거부 → 로그아웃 시 지움. 직원 계정 메뉴 숨김은 기존 관리자 전용 로그인 분기를 신뢰했고 실제 직원 로그인으로는 시험하지 않음.
- 5단계 완료: qa:static 통과, qa:unit 전체 통과, ad-naver-detail 6·ad-sync 10·ad-local-server 8 통과, ad-google-ui 통과, qa:smoke 2개 통과.

- 2026-12-10 커밋 e179028(기능·테스트). 사용자 승인 후 추가 처리: ① 옛 handoff 덮어쓰기(이 파일 커밋) ② `ad_change_log` id 11(구글 PMax 일예산 1,000원), id 12(구글 강동구 검색 캠페인 켬) 기록 ③ Supabase 함수 `ad-sync-google` **v21 배포**(verify_jwt true 유지, campaign.id 추가·지표 null 처리). 배포 후 로그인 없이 호출하면 401(차단) 확인. 관리자 로그인으로 실제 데이터 조회는 아직 확인 못함. ④ 직원 계정 확인은 사용자 결정으로 보류(필요할 때 시험).
- 2026-12-10 추가(사용자 승인): ① 구글 검색 테스트 캠페인 노출 지역을 Campaign #1과 같은 13곳으로 확대(API로 12곳 추가, 읽기로 두 캠페인 지역 일치 확인, ad_change_log id 13). 비교 기준은 "강동구끼리"에서 "같은 13곳 캠페인 전체 숫자끼리"로 바뀜(설계서 반영, 지역 분리 조회 불필요). ② 구글 화면에 "캠페인 나란히 보기"(PMax·검색, 노출 0이어도 "아직 광고가 나가지 않았어요" 표시)와 두 캠페인 상태 줄 추가: ad-core `googleCampaignView`·`googleStatusView.campaigns`, ad-google-view, 시험(ad-core 58, ad-google-ui 두 캠페인 사례, 1440·768·390px). qa:static·unit·review-ui·smoke 통과.
- 2026-12-10 밤(사용자 승인) **구글 일별 저장 적용**: Supabase에 표 `ad_google_daily`·`ad_google_conversion_daily`(관리자만 읽기, 쓰기는 서비스 역할 전용 DB 함수 `ad_cron_upsert_google(p_daily, p_conversions)`만), 서버 함수 `ad-sync-google-cron`(v2, verify_jwt false, 비밀 문구 방식, 구글은 읽기만) 배포, 예약 3개(`ad-google-sync-0830/1230/2030`, 한국 08:35·12:35·20:35). 파일: db/42_ad_google_daily.sql, supabase/functions/ad-sync-google-cron/, tests/ad-google-cron.test.cjs(8개). 첫 수동 실행에서 함수 입력 이름 `conversions`가 표 칸과 겹쳐 오류 → `p_` 접두로 고쳐 재적용(마이그레이션 2개: ad_google_daily, ad_google_daily_fix_param_names). 확인: 저장값이 구글 직접 조회와 일치(12/9 PMax 373·18·1,871원·전환1=길찾기), 같은 칸 재실행 시 줄 수 불변(4·1), anon/일반 로그인의 읽기·쓰기·함수 호출 거부, 비밀 문구 없이 호출 403, 관리자 아닌 로그인은 0줄 조회. **아직 안 한 것**: ERP 화면에서 이 표를 읽어 보여 주기(이력·전후 비교·검토일 알림), 검토 기록 보관 표(③ ad_review_journal)는 보류(파일 방식 유지). 예약의 첫 자동 실행은 한국 12/11 08:35 → 그날 줄 수 확인 필요. 기존 광고 표·규칙은 건드리지 않음. 광고 설정 변경이 아니라 ad_change_log에는 넣지 않음.
- 2026-12-10 밤(사용자 승인) **구글 검색어·문구 일별 저장 추가**(앞 저장에서 빠져 있던 핵심): 표 `ad_google_term_daily`(검색어), `ad_google_asset_daily`(글자 소재=제목·긴 제목·설명)와 DB 함수 `ad_cron_upsert_google_text(p_terms, p_assets)`(서비스 역할 전용, 접근 규칙은 42와 동일), `ad-sync-google-cron` v3가 같은 하루 3번 실행에서 최근 7일을 최신 값으로 덮어쓰며 저장(검색어·문구 저장이 실패해도 캠페인 저장은 유지). 파일: db/43_ad_google_text_daily.sql, mapping.mjs(buildTermRows·buildAssetRows·makeTextQueries), tests/ad-google-cron.test.cjs 11개. 확인: 수동 실행으로 검색어 21·문구 64줄 저장, 12/9 문구 값이 구글 직접 조회와 일치(예: 제목 "굽은다리역 동물병원" 244회·14클릭), 재실행해도 줄 수 불변, anon/일반 로그인 읽기·삭제·함수 호출 거부. **주의**: 문구별 숫자는 같은 소재가 여러 조합에 쓰여 합치면 캠페인 합계를 넘으므로 문구끼리 비교용으로만 쓴다. 검색 캠페인(search_term_view)은 아직 노출이 없어 0줄이라 노출이 생긴 뒤 저장되는지 한 번 더 확인 필요. 이전 설계에서 "검색어는 저장 안 함"으로 한 판단은 개선 근거를 깎는 실수여서 정정함.
- 2026-12-10 밤 구글 화면 "문구 비교" 개선: 사용자가 "문구별 클릭을 더하면 총 클릭(62)보다 훨씬 커서 뭐가 좋은지 구분이 안 된다"고 지적. 같은 광고에 제목·설명·업체 이름이 함께 나가 클릭이 겹쳐 잡히는 것이 원인. ad-core `googleAssetCompareView`(종류별 묶기, 종류 평균 클릭률 대비 높음/비슷/낮음, 노출 50회 미만은 "아직 몰라요", 업체 이름·글자 없는 소재는 비교 안 함)와 ad-google-view 카드 목록(390px에서 표가 잘려 카드로 변경). 안내 문구에 전체 클릭 수를 함께 표시. 시험: ad-core 59개, ad-google-ui(문구 사례 추가, 1440·768·390px). 구글 자체 성능 등급(BEST/GOOD/LOW, asset_group_asset.performance_label)은 아직 안 가져옴(서버 함수 ad-sync-google 질의 추가·재배포 필요, 사용자 확인 대기). "좋은 키워드"는 문구가 아니라 검색어 표(ad_google_term_daily, 화면의 "클릭을 만든 말")로 본다.
- 2026-12-10 밤(사용자 승인) **구글 "광고가 나간 곳·기기별" 일별 저장 추가**: 표 `ad_google_surface_daily`(나간 곳×기기별 노출·클릭·광고비·전환), `ad_google_surface_conversion_daily`(나간 곳별 전환 종류), DB 함수 `ad_cron_upsert_google_surface(p_surface, p_conversions)`(서비스 역할 전용, 접근 규칙은 42·43과 동일), `ad-sync-google-cron` v4가 하루 3번 실행 때 최근 7일을 최신 값으로 덮어써 저장(실패해도 앞 저장 유지). 파일: db/44_ad_google_surface_daily.sql, mapping.mjs(makeSurfaceQueries·buildSurfaceRows·buildSurfaceConversionRows), tests/ad-google-cron.test.cjs 14개. 확인: 수동 실행으로 22+2줄 저장, 12/7~12/10 합계가 구글 직접 조회와 일치(유튜브 1,336회·54클릭·5,376원·전환 2), 재실행해도 줄 수 불변, anon/일반 로그인 읽기·삭제·함수 호출 거부(일반 로그인은 0줄). **핵심 발견(12/7~12/10 PMax)**: 클릭의 87%·광고비의 86%가 유튜브, 전환 2건은 모두 유튜브+휴대폰의 "길찾기"(전화 전환 0), 검색·지도는 각 1클릭, 검색어 표는 노출 32회·클릭 0이라 클릭 원인을 설명하지 못함. 따라서 "구글 좋은 문구를 당근 A/B로" 전략의 근거는 약함(유튜브 화면 문구라 당근 피드로 이전 보장 없음). 다음: 유튜브 클릭 품질(방문 의사) 확인 필요, 약 중심 검색어 시험은 광고 설정 변경이라 사용자 승인 후, 직원 "어디서 보고 오셨어요?" 기록 방법은 미정.
- 2026-12-10 밤 **구글 화면 인사이트 재구성**(사용자 요청: "나열 형식이라 뭐가 중요한지 안 보인다"): UI 전문 서브에이전트가 구현, 오케스트레이터(나)가 검수·수정. 맨 위 "핵심 발견"(ad-core `googleInsights`: 표본 경고 + 최대 5개 카드, 임계값 상수·주석, 규칙 기반) → 지역 지도(유지) → "자세히 보기" 4묶음(기본 접힘, 한 줄 요약 `googleSectionSummaries`: 클릭은 어디서·언제 / 어떤 말·문구 / 목표 달성과 비용 / 캠페인별). **검수에서 고친 것**: 받침에 따라 틀리는 조사(은/는)를 "에는"·"의 클릭률은"로 교체, 전환이 5건 미만이면 "좋은 소식" 대신 "참고", 새 캠페인 노출 전 안내 우선순위를 낮춤, 문구 항목 "(3%)"를 "(클릭률 3%)"로. **실제 구글 데이터로 검증**(읽기 전용, 12/4~12/10): 발견 5개가 직접 분석과 일치(클릭 87% 유튜브, 전화 0·길찾기 2, 검색어 설명력 2%, 새 검색 캠페인 노출 전, 문구 하나 평균 이하). 한계: 이 화면은 서버 함수가 주는 detail만 써서 "유튜브에서 길찾기 몇 건" 같은 곳별 전환은 화면에서 못 만듦(DB 표 ad_google_surface_* 에는 있음, 화면 연결은 미구현). 시험: ad-core 69개, ad-google-ui(1440·768·390px).
- 2026-12-10 밤(사용자 요청) **곳별 전환 연결**: 서버 함수 `ad-sync-google`(읽기 전용·관리자 전용, verify_jwt true) **v22 배포** — 질의 추가만(networks에 metrics.conversions, 새 `networkConversions`=곳×전환 종류, mapping.mjs). 화면: 핵심 발견 "목표 달성이 나온 곳"(netconv, 우선순위 7.5) + "광고가 나간 곳" 안에 "곳별 클릭과 목표 달성" 카드(ad-core `googleNetworkConversionView`, ad-google-view). 서버가 전환 칸을 안 주거나 해당 조회가 실패하면 known=false로 "0건"으로 오해하지 않게 목록을 만들지 않음. 확인: 비로그인 키 호출 시 "관리자만 볼 수 있어요" 403(함수 정상 부팅), 같은 변환 코드를 실제 구글 값(12/4~12/10)에 돌려 "목표 달성 2건은 모두 유튜브에서 나왔어요(유튜브 클릭 54회 중 2건, 길찾기, 클릭 대비 3.7%, 건당 2,688원)" 확인. 한계: 배포된 서버 함수를 **관리자 로그인으로 호출한 end-to-end 확인은 못 함**(관리자 로그인 불가) → ERP 배포 후 사용자 화면에서 확인 필요. 시험: ad-google 서버 변환 시험 추가, ad-core 72개, ad-google-ui(곳별 카드·옛 응답 처리, 1440·768·390px).
- 2026-12-10 밤(사용자 결정) **"다음 광고 검토" 박스 삭제**: 광고 효율 화면의 박스(기록 파일 열기·내려받기, 근거·가설·실험·검토 입력)를 "가독성만 해친다"는 이유로 화면·코드에서 전부 삭제. 지운 것: index.html 섹션, ad-view.js 공통 광고 검토 블록(약 380줄), app.js 로그아웃 시 clearReview 호출, styles.css .ad-review* 규칙(구글 전용 표시 규칙 2줄은 항목만 제거), ad-api.js readObservations, ad-core.js 기록 파일 계산 전부(compareCutoffs·validateJournal·journalDigest·importJournal·nextJournalReview 등), tests/ad-journal.test.cjs·ad-review-ui.test.cjs, package.json qa:unit 항목. 이 기능을 설명하던 위쪽 인수인계(1~3, 6, 7번 항목)는 더 이상 유효하지 않음. 현재 방식: 숫자 DB 자동 저장, 분석·제안은 Claude 요청 시, 광고 변경은 ad_change_log, 검토일은 구글 캘린더(12/14, 12/24). 확인: qa:static·unit·smoke 통과, 구글 화면 시험, 세 매체 전환 시 흔적 0·오류 0·가로 넘침 없음(1440·390px).
- 2026-12-10 밤(사용자 요청) **광고 효율 3개 매체 UI 정리**: (1) 5일 표는 사장님 판단으로 화면에서 제외(되돌리기 커밋 f360d63, 필요하면 e1c1b39를 다시 적용). (2) UI 전문 서브에이전트가 네이버·당근·구글을 390/768/1440px로 진단 → 오케스트레이터(나)가 사실과 대조해 결정 → 전문가가 구현 → 내가 코드 읽기·시험·화면 확인으로 검수. **사실 정정(채택하지 않은 지적)**: "오늘이 0으로 나온다"는 모의 데이터 착시(실제 DB에 오늘 줄 있음, 하루 3번 저장) → '오늘' 유지; 네이버 "지역(시·도)" 삭제 제안은 반대로 유지(네이버 저장 지역이 전부 '기타'라 이것이 유일한 실제 지역 정보). **반영한 것**: 네이버·당근 자세히 보기의 자체 기간 칩 삭제→맨 위 공통 기간 연동(네이버는 62일 초과 시 조회 대신 안내, 같은 기간 캐시), 당근 문구 비교는 "기간과 상관없이 비교 시작일부터 어제까지" 명시·카드 중복 정리, 지역 실험 블록·폼·전용 코드 삭제(만든 실험 0건; DB·계산함수는 유지), 광고 데이터 가져오기는 네이버 화면에서만, 네이버 지역별 효율 표는 지역이 '기타'뿐이면 숨김, 네이버·당근 "주의 필요"를 요약 바로 아래로, 구글 설정 카드·노출 지역 이름 나열을 "광고 설정 보기"(접힘)로 이동·중복 카드 삭제·캠페인별 묶음은 2개 이상일 때만, 390px 숫자+단위 줄바꿈 방지·매체 칩 "네이버"·시간대 막대 시작 위치, "전환"→"목표 달성"(구글 표 머리·카드), 어려운 문구 쉬운 말로. 내가 추가로 고친 것: 구글 "캠페인별" 요약이 노출 전 캠페인을 빼고 세던 문제. **이번에 안 한 것(다음 후보)**: 매체 3줄 비교 요약, 노출·클릭 색 통일, 히트맵·표 통합, 구글 4묶음 구조 재편, 네이버·당근 문장의 "전환" 표기 통일. 시험: ad-core 73개, 새 tests/ad-view-ui.test.cjs(공통 기간 연동·62일 안내·네이버 전용 가져오기·지역 기타 숨김·지역 실험 삭제·1440/768/390px)와 ad-google-ui 갱신, qa:static·unit·smoke 통과. tests/run-ad-efficiency.js는 지역 실험 단계만 제거했고 실DB용이라 실행하지 않음.
- 2026-12-10 밤(사용자 지적: 구글 A/B 비교 공간이 안 보임) **구글 A/B 테스트 구역을 눈에 띄는 자리로 복원**: 정리 때 "자세히 보기" 접힘 안으로 들어갔던 캠페인 비교를 핵심 발견 바로 아래·지도 위에 항상 펼쳐 둔 "A/B 테스트 · 어느 광고 방식이 더 잘 되나요"(#gsec-abtest)로 이동. ad-core `googleAbTestView`: A=PMax(기존), B=검색(새), B안 첫 노출일부터 두 안을 같은 날짜 범위로 비교, 상태 대기/진행/판단 가능(14일 이상 + 두 안 모두 클릭 30회 이상, 상수·주석), 승패 단정 없음, 가장 빠른 판단일 표시. 지금 실제 값은 "대기"(B안 노출 0). 구글 "문구·소재 비교"는 여전히 자세히 보기 > 어떤 말·문구 안(소재 묶음이 1개라 비교 불가). 시험 ad-core 74개, ad-google-ui(위치·순서·문구). 설명문에서 "13곳" 하드코딩 제거.
- 남은 일: 관리자 화면 구글 탭에서 실제 조회 확인(사용자 로그인 필요), 기능 push/PR/배포는 요청 시에만. 미커밋: docs/ads-experiment-design-prompt.md, docs/kakao-map-setup.md, tools/check-kakao-*.cjs, docs/superpowers/specs/2026-12-01-ad-change-log-design.md(의도적으로 제외).

## 8. 참고: Codex 로그 위치
- 메인 스레드: `C:\Users\USER\.codex\sessions\2026\11\15\rollout-2026-11-15T22-09-47-01a1df54-0447-7120-9bdd-37d7cb82e68f.jsonl` (26MB, 12/10 20:46까지 이어짐)
- 오늘 같은 날 다른 폴더(content-dashboard) 세션들이 있으나 erp-sales 코드 수정과는 무관해 보임(확인: 수정 파일 시각이 메인 스레드 종료 시각과 일치).
