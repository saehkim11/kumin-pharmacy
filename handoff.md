# 구글 광고 연동 인수인계

## 작업 위치와 범위

- 작업 폴더: `E:\kumin-pharmacy-worktrees\erp-sales`, 브랜치: `feature/erp-sales`.
- 기존 광고 효율 화면의 매체 선택에 구글을 추가했다. 연결 전에는 숫자 대신 상태를 표시하며, 연결 후 캠페인·일자별 노출, 클릭, 광고비, 클릭률, 전환과 계정 통화·시간대를 표시한다.
- `supabase/functions/ad-sync-google/`는 관리자 인증 후 Google Ads API v26을 조회한다. 광고 생성·수정 및 DB 쓰기는 구현하지 않았다. OAuth 권한 범위 자체는 광고 관리 권한을 포함하므로 비밀값 관리에 유의한다.
- Google OAuth 데스크톱 인증 도구와 설정 안내는 `tools/google-ads-authorize.js`, `docs/google-ads-setup.md`에 있다.

## 현재까지 확인

- Google Cloud 프로젝트 `smartstoredomae`는 Explorer 접근이 승인되었다.
- 데스크톱 OAuth 클라이언트 생성 및 광고 계정 소유자의 권한 동의가 완료되었다.
- 이 컴퓨터의 Git 제외 파일 `.env.google-ads-input.local`, `.env.google-ads-secrets.local`에 인증 설정이 있다. 내용은 출력·커밋·채팅 전송하지 않는다. 고객 ID도 비밀 파일에서 확인할 수 있다.
- Google Ads 실제 계정에 대한 OAuth 토큰 갱신 및 계정 조회가 성공했고 통화는 KRW였다. 2026-11-07~2026-12-06 캠페인 실적 읽기 요청도 성공했으나 결과는 0행이었다. 실적 집계 지연 또는 해당 기간 기록 부재일 수 있다.
- 서버 함수는 아직 Supabase에 배포하지 않았으며 ERP에서 실제 실적을 볼 수 있는 상태가 아니다. 이 컴퓨터에서 Supabase CLI 및 연결된 프로젝트 설정은 확인되지 않았다.

## 이어서 할 일

1. 사용자가 접근 가능한 Supabase 프로젝트와 ERP에서 사용하는 프로젝트가 일치하는지 확인한다. `config.js` 등 연결 값과 자격증명은 로그·답변에 출력하지 않는다.
2. Supabase CLI와 로그인·프로젝트 연결을 준비하고, `docs/google-ads-setup.md`에 따라 로컬 비밀 파일을 Supabase Secrets로 등록한 뒤 `ad-sync-google` 함수를 배포한다. 사용자 인증을 직접 처리하지 않으며 필요한 로그인·동의는 사용자에게 맡긴다.
3. 관리자 로그인으로 구글 탭의 실제 데이터 조회를 확인하고 staff·미로그인 호출이 거부되는지 검증한다. 기간·통화·비용 단위 및 오류·빈 결과를 확인한다. 실제 광고 수정이나 데이터 삭제는 하지 않는다.
4. OAuth 동의 화면이 테스트 상태면 갱신 토큰의 유효기간 제한이 있을 수 있으므로 게시 상태와 권한을 확인한다. 서버 배포 후 로컬 비밀 파일의 보관은 사용자와 조직 정책에 따른다.
5. main 반영이나 push는 별도 요청이 없는 한 하지 않는다.

## 검증과 주의사항

- `npm run qa:ci`, `node tests/google-ads-authorize.test.cjs`, `node tests/ad-google-ui.test.cjs` 통과. 모의 화면은 1440·768·390px에서 확인했다. Google Ads 실계정 서버 함수·관리자 로그인 화면은 아직 실검증하지 않았다.
- `tests/run-ad-efficiency.js`는 실제 DB의 시험 데이터를 삭제하므로 사용자 요청 없이 실행하지 않는다.
- `docs/superpowers/specs/2026-12-01-ad-change-log-design.md`는 기존의 별도 미추적 작업이며 이번 커밋에 포함하지 않는다.
- 로컬 미리보기는 `node tools/local-erp-server.js 4191`로 실행할 수 있다. 4190은 일부 브라우저에서 차단될 수 있다.
