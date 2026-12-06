// 고객·반려동물 화면의 "오늘 판매" 구역: 반려동물 자동 지정, 반려동물 없이 판매, 손님 이름·전화(선택) 연결.
// 실제 직원 로그인은 쓰지만 반려동물·보호자 목록은 시험용 값으로 바꾸고, 저장 요청은 서버로 보내지 않고 내용만 확인한다.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const port = 4303; const base = `http://127.0.0.1:${port}`;
const root = path.join(__dirname, '..');
const accountFile = [path.join(root, 'test-accounts.local.json'), path.join(root, '..', 'kumin-pharmacy', 'test-accounts.local.json'), 'E:/kumin-pharmacy/test-accounts.local.json'].find((file) => fs.existsSync(file));
const owners = [
  { id: 570, name: '장진경', phone: '95018235', pets: [{ id: 608, name: '페리', species: 'dog', last_visit_on: '2026-10-02' }] },
  { id: 39, name: '이소영', phone: '1095073934', pets: [{ id: 1, name: '콩이', species: 'dog' }] },
  { id: 68, name: '이소영', phone: '1045553214', pets: [] }
];
const petRows = [
  { id: 608, name: '페리', species: 'dog', breed: '', sex: 'male', neutered: false, birth_date: null, last_visit_on: '2026-10-02', owner: { name: '장진경' } },
  { id: 1, name: '콩이', species: 'dog', breed: '', sex: 'female', neutered: true, birth_date: null, last_visit_on: null, owner: { name: '이소영' } }
];
const detail = { pet_id: 608, pet_name: '페리', species: 'dog', breed: '', sex: 'male', neutered: false, birth_date: null, coat_color: null, weight_kg: null, notes: null, last_visit_on: '2026-10-02', owner_name: '장진경', owner_phone: '95018235' };
async function waitServer() {
  for (let i = 0; i < 50; i++) {
    if (await new Promise((resolve) => http.get(base, (r) => { r.resume(); resolve(true); }).on('error', () => resolve(false)))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('테스트 서버를 시작하지 못했습니다.');
}
(async () => {
  assert.ok(accountFile, '시험 계정 파일을 찾지 못했습니다(내용은 출력하지 않음).');
  const account = JSON.parse(fs.readFileSync(accountFile, 'utf8')).accounts.find((a) => a.role === 'staff');
  const server = spawn(process.execPath, [path.join(root, 'node_modules/http-server/bin/http-server'), '-a', '127.0.0.1', '-p', String(port), '-c-1', root], { stdio: 'ignore' });
  let browser;
  try {
    await waitServer(); browser = await chromium.launch();
    for (const width of [1440, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: 'Asia/Seoul' });
      const errors = []; const writes = []; let attachStatus = 200;
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/favicon|status of 500/.test(m.text())) errors.push(m.text()); });
      await page.route('**/rest/v1/**', (route) => {
        const request = route.request(); const url = new URL(request.url()); const name = url.pathname.split('/').pop(); const select = url.searchParams.get('select') || '';
        const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (request.method() === 'GET') {
          if (name === 'owners' && select.includes('pets(')) return json(owners);
          if (name === 'pets' && select.includes('species')) return json(petRows);
          if (name === 'pets' && select.startsWith('id,name,owner')) return json(petRows.map(({ id, name: n, owner }) => ({ id, name: n, owner })));
          if (name === 'pet_visits') return json([]);
          if (name === 'sale_items' && url.searchParams.get('pet_id')) return json([]);
          if (name === 'sale_customers') return json(url.searchParams.get('owner_id') === 'eq.570' ? [{ sales: { sold_at: '2026-12-01T10:00:00+09:00', sale_items: [{ quantity: 2, amount: 30000, products: { name: '시험사료' } }] } }] : []);
          return route.continue();
        }
        if (request.method() === 'POST' && name === 'rpc_get_pet_detail') return json([detail]);
        if (request.method() === 'POST' && name === 'rpc_add_pet_visit') { writes.push({ rpc: name, body: request.postDataJSON() }); return json(1); }
        if (request.method() === 'POST' && name === 'rpc_create_sale') { writes.push({ rpc: name, body: request.postDataJSON() }); return json(777); }
        if (request.method() === 'POST' && name === 'rpc_attach_sale_customer') { writes.push({ rpc: name, body: request.postDataJSON() }); return attachStatus === 200 ? json(55) : json({ message: 'fail' }, attachStatus); }
        if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(request.method())) { writes.push({ blocked: url.pathname }); return route.fulfill({ status: 451, body: '{}' }); }
        return route.continue();
      });
      await page.goto(base + '/index.html');
      await page.locator('#loginButton').click();
      await page.locator('#email').fill(account.email); await page.locator('#password').fill(account.password);
      await page.locator('#loginForm button[type=submit]').click();
      await page.waitForFunction(() => document.querySelector('#loginButton').textContent === '로그아웃', null, { timeout: 20000 });
      const noOverflow = async (when) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침 (${when})`);

      // 1) 판매 화면: 입력은 없고 안내와 이동 버튼, 기록 조회는 그대로
      await page.locator('.sidebar [data-view=sales]').click();
      assert.equal(await page.locator('#saleProductSearch').isVisible(), false, '판매 화면에는 판매 입력이 없어야 함');
      assert.equal(await page.locator('#saleMovedGuide').isVisible(), true);
      assert.equal(await page.locator('#salesHistorySection').isVisible(), true, '판매 기록 조회는 그대로');
      assert.match(await page.locator('#saleMovedGuide').innerText(), /고객·진료·판매 화면/);
      await noOverflow('판매 화면');
      await page.locator('#saleGoPetsButton').click();
      assert.equal(await page.locator('#pets.view.active').count(), 1, '이동 버튼이 고객·진료·판매 화면을 연다');

      // 2) 처음에는 판매 구역이 닫혀 있고, 반려동물 상세를 열면 그 아이가 자동 지정된다
      assert.equal(await page.locator('#petSalePanel').isHidden(), true);
      assert.equal(await page.locator('#petSaleNoPetButton').isEnabled(), true);
      await page.locator('#petSearchInput').fill('페리'); await page.locator('#petSearchButton').click();
      await page.locator('#petCandidateRows .pet-candidate-select').first().click();
      await page.waitForFunction(() => !document.querySelector('#petSalePanel').hidden && document.querySelector('#salePetId').value === '608', null, { timeout: 8000 });
      assert.match(await page.locator('#petSaleTarget').innerText(), /페리/);
      assert.equal(await page.locator('#saleCustomer').isHidden(), true, '반려동물을 고르면 손님 칸은 숨김');
      assert.equal(await page.locator('#saleProductSearch').isEnabled(), true);
      await page.locator('#petOwnerPurchaseSection').waitFor({ state: 'visible', timeout: 8000 });
      assert.match(await page.locator('#petOwnerPurchaseRows').innerText(), /시험사료/);
      await noOverflow('반려동물 상세 + 판매 구역');
      if (process.env.PET_SHOT_DIR) await page.screenshot({ path: path.join(process.env.PET_SHOT_DIR, `pet-sale-pet-${width}.png`), fullPage: true });

      const addProduct = async (price) => {
        const productName = await page.evaluate(() => products.find((p) => p.name)?.name);
        await page.locator('#saleProductSearch').fill(productName.slice(0, 2));
        await page.locator('#saleProductSuggestions .product-suggestion').first().click();
        await page.locator('#salePrice').fill(String(price));
        await page.locator('#addSaleItem').click();
      };
      const submitSale = async () => {
        await page.locator('#submitSale').click();
        await page.waitForFunction(() => document.querySelector('#petSalePanel').getAttribute('aria-busy') === null && /^(저장하기|판매 등록)$/.test(document.querySelector('#submitSale').textContent) && /등록되었습니다|저장되었습니다|못했/.test(document.querySelector('#saleMessage').textContent), null, { timeout: 15000 });
        await page.waitForTimeout(300);
      };
      const rpcs = () => writes.map((w) => w.rpc || w.blocked);

      // 3) 반려동물을 고른 판매: 그 아이로 한 번만 저장, 손님 연결 요청 없음
      await addProduct(3000); await submitSale();
      assert.deepEqual(rpcs(), ['rpc_create_sale', 'rpc_add_pet_visit'], '반려동물 화면에서는 진료기록(자동 채움)도 함께 저장');
      assert.equal(writes[0].body.p_items[0].pet_id, 608);
      assert.equal(typeof writes[0].body.p_idempotency_key, 'string');
      writes.length = 0;

      // 4) [반려동물 없이 판매]: 상세가 닫히고 반려동물이 비며 손님 칸이 보인다
      await page.locator('#petSaleNoPetButton').click();
      assert.equal(await page.locator('#petDetailPanel').isHidden(), true);
      assert.equal(await page.locator('#petSalePanel').isVisible(), true);
      assert.equal(await page.locator('#salePetId').inputValue(), '');
      assert.equal(await page.locator('#salePetSearch').inputValue(), '');
      assert.match(await page.locator('#petSaleTarget').innerText(), /반려동물 없이/);
      assert.equal(await page.locator('#saleCustomer').isVisible(), true);
      assert.equal(await page.locator('#saleCustomerName').isVisible(), false, '손님 칸은 접혀 있다');
      await noOverflow('반려동물 없이 판매');

      // 4-1) 이름 비움: 판매만 저장
      await addProduct(2000); await submitSale();
      assert.deepEqual(rpcs(), ['rpc_create_sale']);
      assert.equal(writes[0].body.p_items[0].pet_id, null);
      writes.length = 0;

      // 4-2) 이름 입력 → 기존 보호자 후보 카드 → 고르면 판매 뒤에 그 보호자로 연결
      await page.locator('#saleCustomer summary').click();
      await page.locator('#saleCustomerName').fill('이소영');
      await page.locator('#saleCustomerMatches .pet-owner-card').first().waitFor();
      assert.equal(await page.locator('#saleCustomerMatches .pet-owner-card').count(), 2);
      await noOverflow('손님 후보 카드');
      if (process.env.PET_SHOT_DIR) await page.screenshot({ path: path.join(process.env.PET_SHOT_DIR, `pet-sale-nopet-${width}.png`), fullPage: true });
      await page.locator('#saleCustomerMatches .pet-owner-card').first().click();
      assert.match(await page.locator('#saleCustomerPicked').innerText(), /이소영 손님으로 기록/);
      await addProduct(2500); await submitSale();
      assert.deepEqual(rpcs(), ['rpc_create_sale', 'rpc_attach_sale_customer']);
      assert.equal(writes[1].body.p_sale_id, 777);
      assert.equal(writes[1].body.p_owner_id, 39);
      assert.equal(writes[1].body.p_owner_name, null);
      writes.length = 0;
      assert.equal(await page.locator('#saleCustomerName').inputValue(), '', '판매 뒤 손님 칸은 비워진다');

      // 4-3) 후보를 안 고르면 이름·전화로 연결
      await page.locator('#saleCustomer summary').click();
      await page.locator('#saleCustomerName').fill('박새로');
      await page.locator('#saleCustomerPhone').fill('010-2222-3333');
      await addProduct(1000); await submitSale();
      assert.deepEqual(rpcs(), ['rpc_create_sale', 'rpc_attach_sale_customer']);
      assert.equal(writes[1].body.p_owner_name, '박새로');
      assert.equal(writes[1].body.p_phone, '010-2222-3333');
      assert.equal(writes[1].body.p_owner_id, null);
      writes.length = 0;

      // 4-4) 손님 연결이 실패해도 판매는 저장되고 안내 문구가 나온다(판매 저장은 한 번뿐)
      attachStatus = 500;
      await page.locator('#saleCustomer summary').click();
      await page.locator('#saleCustomerName').fill('김하나');
      await addProduct(1000); await submitSale();
      assert.deepEqual(rpcs(), ['rpc_create_sale', 'rpc_attach_sale_customer']);
      assert.match(await page.locator('#saleMessage').innerText(), /판매는 저장되었습니다\. 손님 연결만 하지 못했습니다/);
      attachStatus = 200; writes.length = 0;

      // 5) 다른 반려동물을 열면 이전 선택이 남지 않고 새 아이로 바뀐다 + 닫기
      await page.locator('#petSearchInput').fill('콩이'); await page.locator('#petSearchButton').click();
      await page.locator('#petCandidateRows .pet-candidate-select').first().click();
      await page.waitForFunction(() => document.querySelector('#salePetId').value === '1', null, { timeout: 8000 });
      assert.match(await page.locator('#salePetSearch').inputValue(), /콩이/);
      assert.equal(await page.locator('#saleCustomer').isHidden(), true);
      assert.equal(await page.locator('#petSalePanel').getAttribute('aria-busy'), null);
      await page.locator('#petSaleClose').click();
      assert.equal(await page.locator('#petSalePanel').isHidden(), true);
      assert.equal(await page.locator('#salePetId').inputValue(), '');

      await noOverflow('마지막');
      assert.deepEqual(errors, [], `${width}px 화면 오류`);
      await page.close();
    }
    console.log('고객·반려동물 화면 판매 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((error) => { console.error(process.env.PET_DEBUG ? error.stack : error.message); process.exitCode = 1; });
