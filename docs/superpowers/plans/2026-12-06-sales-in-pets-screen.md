# 고객·반려동물 화면에서 판매하기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** 고객·반려동물 관리 화면에서 판매 입력까지 끝내고, 반려동물 없는 손님·사료만 사는 손님(이름·전화 선택)도 같은 곳에서 입력·집계되게 한다.

**Architecture:** 판매 입력 DOM(상품 선택~결제~메시지)을 판매 화면에서 고객 화면의 새 구역 `#petSalePanel`로 **그대로 옮긴다**(id·동작·`rpc_create_sale` 호출 유지). 반려동물을 고르면 판매 대상 반려동물을 자동 지정하고, `[반려동물 없이 판매]` 버튼으로도 같은 구역을 연다. 손님 이름·전화는 접힌 선택 칸이며, 판매 저장 성공 뒤에 새 함수 `rpc_attach_sale_customer`로 보호자와 연결한다(실패해도 판매는 유지).

**Tech Stack:** 순수 HTML/CSS/JS, Supabase REST·RPC, Node 시험(.cjs), Playwright 저수준 API.

**Spec:** `docs/superpowers/specs/2026-12-06-sales-in-pets-screen-design.md`

## Global Constraints
- 새 라이브러리 금지. 기존 `sales`, `sale_items`, `rpc_create_sale` 수정 금지(DB는 추가만).
- 화면 문구는 쉬운 말(개발자 용어 금지). 큰 버튼, 타이핑 최소. 장년층 사용자.
- `config.js`, `.env*`, `test-accounts.local.json` 내용 출력·커밋 금지.
- 판매 저장이 손님 연결 실패로 막히거나 중복 저장되면 안 된다(멱등키 기존 방식 유지).
- 1440/768/390px에서 가로 넘침·겹침 없음.
- 커밋·푸시·DB 적용은 하지 않는다(오케스트레이터가 승인 후 진행).

## Review Focus
- 판매 DOM 이동 후 로그인 전/후 비활성·활성 전환, 상품 검색, 마이크, 장바구니 표시가 그대로 동작.
- 반려동물 선택 → 판매 → 구매 이력 반영, 다른 반려동물로 바꿀 때 이전 선택이 남지 않음.
- 손님 이름·전화 비움/입력/기존 보호자 선택/새 보호자 4경우 모두 판매 저장 요청은 1번만.
- 손님 연결 실패 시 "판매는 저장됐고 손님 연결만 못 했다" 안내.
- 판매 관리 화면에는 기록 조회가 그대로 있고, 입력은 고객 화면으로 안내.

---

### Task 1: DB 추가 (오케스트레이터 담당, 적용은 사용자 확인 후)
**Files:** Create `db/38_sale_customer.sql`, `db/39_sale_customer_verify.sql`
**Interfaces — Produces:** table `public.sale_customers(sale_id bigint pk → sales on delete cascade, owner_id bigint not null → owners on delete cascade, created_at, created_by)`; staff select RLS; `rpc_attach_sale_customer(p_sale_id bigint, p_owner_id bigint default null, p_owner_name text default null, p_phone text default null) returns bigint` (보호자 id; 이미 연결돼 있으면 기존 값 반환; 직원 전용; anon 실행 금지).
- [ ] 작성 → 롤백되는 DO 블록으로 시험(권한, 이름 없음 오류, 같은 이름·전화 재사용, 중복 호출 멱등) → 사용자 확인 후 적용.

### Task 2: 판매 입력 구역 옮기기 + 반려동물 없이 판매
**Files:** Modify `index.html` (판매 입력 블록 이동, `#petSalePanel`, `#petSaleNoPetButton`), `app.js`, `styles.css`; Test `tests/pet-sale.cjs`
**Interfaces — Consumes:** 기존 판매 DOM id 전부(`saleProductSearch`…`saleMessage`), `salePetId`/`salePetSearch`.
- [ ] 테스트 작성: 로그인 후 고객 화면에 판매 입력이 보이고(1440/768/390), 반려동물 상세를 열면 `salePetId`가 그 아이로 설정되며, `[반려동물 없이 판매]`를 누르면 `salePetId`가 비고 입력 구역이 열린다. 판매 화면에는 입력이 없고 안내와 `[고객·반려동물 화면으로 가기]` 버튼, 기록 조회는 그대로.
- [ ] 실패 확인 → `index.html`에서 판매 화면의 입력 블록(상품 선택 툴바·`#saleTableWrap`·`#saleNextDue`·`#saleAd`·`#saleFooter`·`#saleMessage`)을 id 그대로 `#petSalePanel`(제목 "오늘 판매")로 이동. `#petSalePanel`은 처음에 숨김.
- [ ] `app.js`: 반려동물 상세가 열릴 때 `#petSalePanel` 표시 + 판매 대상 반려동물 지정(기존 선택 함수 재사용), `[반려동물 없이 판매]` 클릭 시 상세를 닫고 `salePetId` 비움 + 구역 표시. 지정/해제 시 `updateSalePetHistory`와 동의 체크 영역(`#saleConsent`) 갱신이 기존대로 호출되게 한다.
- [ ] 판매 저장 성공 후 고객 화면의 구매 이력(`petPurchaseRows`)도 새로고침.
- [ ] 통과 확인.

### Task 3: 손님 이름·전화 (선택) + 연결
**Files:** Modify `index.html`, `app.js`, `styles.css`; Test `tests/pet-sale.cjs`
**Interfaces — Consumes:** `PetRegistrationCore.findOwners(owners, name, phone)`, `loadOwnerDirectory()`, Task 1 `rpc_attach_sale_customer`.
- [ ] 테스트 추가(저장 요청 가로채기): ①이름 비움 → `rpc_create_sale`만 호출 ②이름 입력 → 기존 보호자 후보 카드 표시, 선택 → `rpc_create_sale` 뒤 `rpc_attach_sale_customer`(`p_owner_id`) ③후보 안 고르면 `p_owner_name`/`p_phone` ④attach 응답 실패 → 안내 문구 "판매는 저장되었습니다. 손님 연결만 하지 못했습니다" ⑤반려동물을 고른 경우 손님 칸은 숨김.
- [ ] 구현: `<details id="saleCustomer">`(요약 "손님 이름·전화 (선택)") — 반려동물 없이 판매일 때만 보임. 입력 시 후보 카드(등록 창과 같은 모양·재사용 클래스). 판매 성공 후에만 attach 호출, 실패해도 판매 성공 처리 유지. 판매 후 입력칸 초기화.
- [ ] 보호자 구매 이력: 반려동물 상세에 "보호자 구매 이력(반려동물 없이 산 것)" 표시 — `sale_customers?select=sales(sold_at,sale_items(quantity,amount,products(name)))&owner_id=eq.<id>`; 없으면 구역 숨김.
- [ ] 통과 확인.

### Task 4: 전체 검증
- [ ] `npm run qa:unit` 및 기존 `tests/pet-registration.cjs`, 판매 관련 기존 시험 통과, `package.json` qa 스크립트에 새 시험 추가.
- [ ] 1440/768/390px 화면 캡처와 가로 넘침 확인, 콘솔 오류 0.
- [ ] 보고: 변경 화면, 확인 흐름, 시험 결과, 남은 확인(실제 DB 적용·실기기 미확인).
