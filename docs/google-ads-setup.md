# 구글 광고 연결 준비

이 기능은 실적 조회만 하며 광고를 생성·수정하지 않습니다. Google Ads 권한 범위 자체는 광고 관리 권한을 포함하므로, 소유자가 동의 내용을 확인해야 합니다. 입력값은 채팅, Git, 브라우저 코드에 넣지 않습니다.

1. 사장님이 약국 Google Ads 계정을 만들고 광고 고객 ID 및 해당 계정에 접근할 구글 계정을 확인합니다. Google Cloud 프로젝트에서 Google Ads API를 사용 설정하고 실계정 조회에 필요한 Explorer 이상의 접근을 신청합니다. 접근 승인과 사용자 동의가 완료되기 전에는 실계정을 조회할 수 없습니다.
2. 같은 Google Cloud 프로젝트에서 OAuth 동의 화면을 설정하고 데스크톱 앱 유형의 OAuth 클라이언트를 생성합니다. 동의 화면이 테스트 상태인 경우 사장님 계정을 테스트 사용자에 추가해야 할 수 있으며 갱신 토큰 유효기간 제한이 있을 수 있습니다. 이용자가 승인해야 하므로 비밀번호나 인증번호를 받지 않습니다.
3. 이 프로젝트 폴더에 `.env.google-ads-input.local`을 직접 만들고 아래 네 줄을 채웁니다. 각 줄은 `이름=값` 형식이며 따옴표나 공백을 넣지 않습니다. 마지막 줄은 관리자 계정(MCC)을 통한 접근일 때만 입력합니다. 이 파일은 Git에 포함하지 않습니다.

```text
GOOGLE_ADS_CLIENT_ID=여기에_클라이언트_ID
GOOGLE_ADS_CLIENT_SECRET=여기에_클라이언트_비밀키
GOOGLE_ADS_CUSTOMER_ID=10자리_광고_고객_ID
GOOGLE_ADS_LOGIN_CUSTOMER_ID=필요한_경우_10자리_관리자_ID
```

4. `node tools/google-ads-authorize.js`를 실행합니다. 본인 컴퓨터에서 표시된 주소를 열고 사장님 계정으로 동의하면 `.env.google-ads-secrets.local`이 만들어집니다. 이 파일에는 갱신 토큰과 클라이언트 비밀키가 포함됩니다. 이미 파일이 있으면 덮어쓰지 않습니다. 링크는 본인 컴퓨터에서만 열고 공유하지 않습니다.
5. Supabase 대상 프로젝트를 확인한 뒤, 안전한 컴퓨터에서 `supabase secrets set --env-file .env.google-ads-secrets.local`로 서버에 등록하고 `supabase functions deploy ad-sync-google`로 함수를 배포합니다. 이 명령은 실제 원격 설정을 변경하므로 대상 프로젝트를 먼저 확인합니다. 서버 함수는 관리자 여부를 확인하며 DB와 광고에 쓰지 않습니다. 배포 후 관리자로 구글 탭에서 조회하고, staff·미로그인 요청이 차단되는지 확인합니다.
6. 입력 파일과 비밀 설정 파일은 민감하므로 접근을 제한하고, 서버 등록이 끝난 후 조직의 보관 정책에 따라 안전하게 처리합니다. Windows에서는 파일 모드가 계정별 접근을 완전히 제한한다고 가정하지 말고 해당 폴더와 파일의 접근 권한을 확인합니다.

조회는 캠페인과 날짜별로 노출·클릭·비용·구글 전환을 반환합니다. 광고비는 계정 통화 기준이고 전환은 약국 방문이나 매출과 같지 않습니다. OAuth 동의 및 실계정 응답은 계정과 승인이 준비된 뒤 검증해야 합니다. 별도의 API 키나 비밀번호만으로는 연결되지 않습니다.

공식 안내: [Google OAuth 데스크톱 인증](https://developers.google.com/identity/protocols/oauth2/native-app), [Google Ads API 접근](https://developers.google.com/google-ads/api/docs/api-policy/access-levels).
