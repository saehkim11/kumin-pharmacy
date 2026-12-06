// 판매·진료기록 한 번에 저장 + 메뉴 이름. 실제 직원 로그인을 쓰고 저장 요청은 서버로 보내지 않고 가로채서 내용만 확인한다.
// 실제 직원 로그인은 쓰지만 반려동물·보호자 목록은 시험용 값으로 바꾸고, 저장 요청은 서버로 보내지 않고 내용만 확인한다.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const port = 4305; const base = `http://127.0.0.1:${port}`;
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
      const errors = []; const writes = []; let saleStatus = 200; let visitStatus = 200; let visitGets = 0;
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/favicon|status of (500|451)|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.route('**/rest/v1/**', (route) => {
        const request = route.request(); const url = new URL(request.url()); const name = url.pathname.split('/').pop(); const select = url.searchParams.get('select') || '';
        const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (request.method() === 'GET') {
          if (name === 'owners' && select.includes('pets(')) return json(owners);
          if (name === 'pets' && select.includes('species')) return json(petRows);
          if (name === 'pets' && select.startsWith('id,name,owner')) return json(petRows.map(({ id, name: n, owner }) => ({ id, name: n, owner })));
          if (name === 'pet_visits') { if (url.searchParams.get('pet_id')) visitGets += 1; return json([]); }
          if (name === 'sale_items' && url.searchParams.get('pet_id')) return json([]);
          if (name === 'sale_customers') return json([]);
          return route.continue();
        }
        if (request.method() === 'POST' && name === 'rpc_get_pet_detail') return json([detail]);
        if (request.method() === 'POST' && name === 'rpc_create_sale') { writes.push({ rpc: name, body: request.postDataJSON() }); return saleStatus === 200 ? json(777) : json({ message: 'fail' }, saleStatus); }
        if (request.method() === 'POST' && name === 'rpc_add_pet_visit') { writes.push({ rpc: name, body: request.postDataJSON() }); return visitStatus === 200 ? json(1) : json({ message: 'fail' }, visitStatus); }
        if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(request.method())) { writes.push({ blocked: url.pathname }); return route.fulfill({ status: 451, body: '{}' }); }
        return route.continue();
      });
      await page.goto(base + '/index.html');
      await page.locator('#loginButton').click();
      await page.locator('#email').fill(account.email); await page.locator('#password').fill(account.password);
      await page.locator('#loginForm button[type=submit]').click();
      await page.waitForFunction(() => document.querySelector('#loginButton').textContent === '로그아웃', null, { timeout: 20000 });
      const noOverflow = async (when) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침 (${when})`);
      const shot = async (name) => { if (process.env.PET_SHOT_DIR) await page.screenshot({ path: path.join(process.env.PET_SHOT_DIR, `pet-sale-visit-${name}-${width}.png`), fullPage: true }); };
      const rpcs = () => writes.map((w) => w.rpc || w.blocked);

      // 1) 메뉴·제목 이름
      const navText = await page.locator('.sidebar .nav-button').allInnerTexts();
      assert.ok(navText.includes('판매 기록') && navText.includes('고객·진료·판매'), '사이드바 새 이름');
      assert.ok(!navText.includes('판매 관리') && !navText.includes('고객·반려동물 관리'), '옛 이름은 없어야 함');
      await page.locator('.sidebar [data-view=sales]').click();
      assert.equal((await page.locator('#sales h2').first().innerText()).trim(), '판매 기록');
      assert.match(await page.locator('#saleMovedGuide').innerText(), /판매 입력은 고객·진료·판매 화면에서 합니다\./);
      assert.equal(await page.locator('#saleGoPetsButton').isVisible(), true);
      await noOverflow('판매 기록 화면');
      await page.locator('.sidebar [data-view=pets]').click();
      assert.equal((await page.locator('#pets h2').first().innerText()).trim(), '고객·진료·판매');

      // 2) 반려동물을 열면 진료기록 칸과 '저장하기' 버튼
      assert.equal(await page.locator('#saleVisitBox').isHidden(), true, '열기 전에는 보이지 않음');
      await page.locator('#petSearchInput').fill('페리'); await page.locator('#petSearchButton').click();
      await page.locator('#petCandidateRows .pet-candidate-select').first().click();
      await page.waitForFunction(() => !document.querySelector('#petSalePanel').hidden && document.querySelector('#salePetId').value === '608', null, { timeout: 8000 });
      assert.equal(await page.locator('#saleVisitBox').isVisible(), true);
      assert.equal(await page.locator('#submitSale').innerText(), '저장하기');
      assert.match(await page.locator('#petPurchaseRows').evaluate((el) => el.closest('section').querySelector('h4').textContent), /^구매 이력 \(오늘부터\)$/);
      assert.equal(await page.locator('#saleFooter').isVisible(), true, '상품이 없어도 저장 버튼이 보임(진료기록만 저장 가능)');

      const names = await page.evaluate(() => [...new Set(products.filter((p) => p.name).map((p) => p.name))].slice(0, 3));
      const addProduct = async (name, price) => {
        await page.locator('#saleProductSearch').fill(name.slice(0, 3));
        await page.locator('#saleProductSuggestions .product-suggestion', { hasText: name }).first().click();
        await page.locator('#salePrice').fill(String(price));
        await page.locator('#addSaleItem').click();
      };
      const settle = async () => {
        await page.waitForFunction(() => document.querySelector('#petSalePanel').getAttribute('aria-busy') === null && /^(저장하기|판매 등록)$/.test(document.querySelector('#submitSale').textContent), null, { timeout: 15000 });
        await page.waitForTimeout(500);
      };
      const save = async () => { await page.locator('#submitSale').click(); await settle(); };
      const visitValue = () => page.locator('#saleVisitRecord').inputValue();
      const msg = () => page.locator('#saleMessage').innerText();

      // 3) 자동 채움 → 수동 수정 뒤 중단
      await addProduct(names[0], 3000);
      assert.equal(await visitValue(), names[0]);
      await addProduct(names[1], 2000);
      const itemNames = await page.evaluate(() => [...new Set(saleItems.map((i) => i.name))]);
      assert.equal(await visitValue(), itemNames.join(', '), '상품 이름을 ", "로 이어 붙임');
      assert.ok(!/ x|×|\d+개/.test(await visitValue()), '수량 표시 없음');
      await shot('autofill');
      await page.locator('#saleVisitRecord').fill('종합백신 3차접종');
      await addProduct(names[2] || names[0], 1000);
      assert.equal(await visitValue(), '종합백신 3차접종', '직접 고친 뒤에는 자동 채우기 중단');
      await page.locator('#saleVisitDetail').fill('다음 접종 2주 후');
      await noOverflow('진료기록 입력');
      await shot('filled');

      // 4) 판매 + 진료기록: 판매 먼저, 그다음 진료기록
      const saleDay = await page.locator('#saleDate').inputValue();
      await save();
      assert.deepEqual(rpcs(), ['rpc_create_sale', 'rpc_add_pet_visit']);
      assert.equal(writes[0].body.p_sold_at, saleDay);
      assert.deepEqual(writes[1].body, { p_pet_id: 608, p_visit_date: saleDay, p_record: '종합백신 3차접종', p_detail: '다음 접종 2주 후' });
      assert.equal(await visitValue(), ''); assert.equal(await page.locator('#saleVisitDetail').inputValue(), '');
      assert.match(await msg(), /진료기록도 저장/);
      assert.ok(visitGets >= 2, '진료·접종 기록을 다시 불러옴');
      assert.equal(await page.locator('#saleVisitBox').isVisible(), true);
      writes.length = 0;

      // 5) 판매만(진료기록을 지움)
      await addProduct(names[0], 3000);
      await page.locator('#saleVisitRecord').fill('');
      await save();
      assert.deepEqual(rpcs(), ['rpc_create_sale']);
      assert.equal(await visitValue(), '');
      writes.length = 0;

      // 6) 기록만(장바구니 비움)
      await page.locator('#saleVisitRecord').fill('발톱 정리');
      await save();
      assert.deepEqual(rpcs(), ['rpc_add_pet_visit']);
      assert.equal(writes[0].body.p_record, '발톱 정리'); assert.equal(writes[0].body.p_detail, null); assert.equal(writes[0].body.p_visit_date, saleDay);
      assert.match(await msg(), /진료기록이 저장되었습니다/);
      writes.length = 0;

      // 7) 둘 다 비면 막힘
      await page.locator('#submitSale').click(); await page.waitForTimeout(300);
      assert.deepEqual(rpcs(), []);
      assert.match(await msg(), /상품을 담거나 진료기록을 적어 주세요/);

      // 8) 판매 실패: 아무것도 저장하지 않고 입력값 유지
      saleStatus = 500;
      await addProduct(names[0], 3000);
      await page.locator('#saleVisitRecord').fill('피부 치료');
      await save();
      assert.deepEqual(rpcs(), ['rpc_create_sale']);
      assert.equal(await visitValue(), '피부 치료');
      assert.equal(await page.locator('#saleRows tr').count(), 1, '장바구니 유지');
      assert.equal(await page.locator('#saleVisitRetry').isHidden(), true);
      writes.length = 0; saleStatus = 200;

      // 9) 판매 성공 + 진료기록 실패: 안내와 재시도(판매는 다시 보내지 않음)
      visitStatus = 500;
      await save();
      assert.deepEqual(rpcs(), ['rpc_create_sale', 'rpc_add_pet_visit']);
      assert.equal(await msg(), '판매는 저장되었습니다. 진료기록은 저장하지 못했습니다. [진료기록 다시 저장]을 눌러 주세요.');
      assert.equal(await visitValue(), '피부 치료', '진료기록 값 유지');
      assert.equal(await page.locator('#saleVisitRetry').isVisible(), true);
      await noOverflow('재시도 안내'); await shot('retry');
      writes.length = 0; visitStatus = 200;
      await page.locator('#saleVisitRetry').click(); await page.waitForTimeout(600);
      assert.deepEqual(rpcs(), ['rpc_add_pet_visit'], '재시도는 진료기록만 보냄');
      assert.equal(writes[0].body.p_record, '피부 치료'); assert.equal(writes[0].body.p_visit_date, saleDay);
      assert.equal(await visitValue(), ''); assert.equal(await page.locator('#saleVisitRetry').isHidden(), true);
      writes.length = 0;

      // 10) 반려동물 없이 판매: 진료기록 칸 없음, 기존 라벨
      await page.locator('#petSaleNoPetButton').click();
      assert.equal(await page.locator('#saleVisitBox').isHidden(), true);
      assert.equal(await page.locator('#submitSale').innerText(), '판매 등록');
      await addProduct(names[0], 2000);
      assert.equal(await visitValue(), '', 'nopet에서는 자동 채움 없음');
      await save();
      assert.deepEqual(rpcs(), ['rpc_create_sale']);
      await noOverflow('반려동물 없이 판매'); await shot('nopet');

      assert.deepEqual(writes.filter((w) => w.blocked), []);
      assert.deepEqual(errors, [], `${width}px 화면 오류`);
      await page.close();
    }
    console.log('판매·진료기록 한 번에 저장 + 메뉴 이름 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((error) => { console.error(process.env.PET_DEBUG ? error.stack : error.message); process.exitCode = 1; });
