// 오늘 판매의 [+ 새 상품 등록]: 이름 미리 채움, 종류 필수, 등록 호출 내용, 바로 선택, 같은 이름(409), 비슷한 상품 카드.
// 실제 직원 로그인은 쓰되 상품 목록은 시험용 값으로 바꾸고, 쓰기 요청은 서버로 보내지 않고 내용만 확인한다.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const port = 4304; const base = `http://127.0.0.1:${port}`;
const root = path.join(__dirname, '..');
const accountFile = [path.join(root, 'test-accounts.local.json'), path.join(root, '..', 'kumin-pharmacy', 'test-accounts.local.json'), 'E:/kumin-pharmacy/test-accounts.local.json'].find((file) => fs.existsSync(file));
const row = (id, code, name, price) => ({ id, code, name, sale_price: price, track_stock: true, supplier_id: null, product_stock: [{ quantity: 5 }], product_costs: [], product_categories: { name: '사료' } });
const baseProducts = [row(1, 'T001', '로얄캐닌 독 어덜트', 30000), row(2, 'T002', '시험 간식 치킨', 4000), row(3, 'T003', '시험 간식 치킨 대용량', 9000)];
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
      const errors = []; const writes = []; let productList = baseProducts.slice(); let createStatus = 200; let createDelay = 0;
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/favicon|status of (409|403|500)|status of 451/.test(m.text())) errors.push(m.text()); });
      await page.route('**/rest/v1/**', async (route) => {
        const request = route.request(); const url = new URL(request.url()); const name = url.pathname.split('/').pop(); const select = url.searchParams.get('select') || '';
        const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (request.method() === 'GET') {
          if (name === 'products' && select.includes('product_stock')) return json(productList);
          return route.continue();
        }
        if (request.method() === 'POST' && name === 'rpc_create_product') {
          const body = request.postDataJSON(); writes.push({ rpc: name, body });
          if (createDelay) await new Promise((resolve) => setTimeout(resolve, createDelay));
          if (createStatus === 409) return json({ code: '23505', message: 'duplicate' }, 409);
          if (createStatus === 403) return json({ message: 'denied' }, 403);
          productList = [...productList, row(99, 'T099', body.p_name, body.p_price)];
          return json(99);
        }
        if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(request.method())) { writes.push({ blocked: url.pathname }); return route.fulfill({ status: 451, body: '{}' }); }
        return route.continue();
      });
      await page.goto(base + '/index.html');
      await page.locator('#loginButton').click();
      await page.locator('#email').fill(account.email); await page.locator('#password').fill(account.password);
      await page.locator('#loginForm button[type=submit]').click();
      await page.waitForFunction(() => document.querySelector('#loginButton').textContent === '로그아웃', null, { timeout: 20000 });
      await page.waitForFunction(() => products.length === 3, null, { timeout: 15000 });
      const noOverflow = async (when) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침 (${when})`);
      const shot = async (label) => { if (process.env.PET_SHOT_DIR) await page.screenshot({ path: path.join(process.env.PET_SHOT_DIR, `quick-add-${label}-${width}.png`), fullPage: true }); };

      await page.locator('.sidebar [data-view=pets]').click();
      await page.locator('#petSaleNoPetButton').click();
      await page.locator('#petSalePanel').waitFor({ state: 'visible' });

      // 1) 목록에 없는 이름 → 안내 + [+ 새 상품 등록]
      await page.locator('#saleProductSearch').fill('새사료 연어');
      assert.match(await page.locator('#saleProductSuggestions .suggestion-empty').innerText(), /일치하는 상품이 없습니다/);
      const openButton = page.locator('#saleProductSuggestions .quick-add-open');
      assert.equal(await openButton.innerText(), '+ 새 상품 등록');
      await noOverflow('없는 상품 검색');
      // 일치하는 상품이 있어도 목록 맨 아래에 버튼이 있다
      await page.locator('#saleProductSearch').fill('시험');
      assert.equal(await page.locator('#saleProductSuggestions .product-suggestion').count(), 2);
      assert.equal(await page.locator('#saleProductSuggestions > :last-child').getAttribute('class'), 'quick-add-open');
      await page.locator('#saleProductSearch').fill('새사료 연어');
      await openButton.click();

      // 2) 입력 영역: 이름 미리 채움, 종류 기본 선택 없음 → 등록 불가
      assert.equal(await page.locator('#productQuickAdd').isVisible(), true);
      assert.equal(await page.locator('#quickAddName').inputValue(), '새사료 연어');
      assert.equal(await page.locator('#quickAddCategories .msg-choice').count(), 3);
      assert.equal(await page.locator('#quickAddCategories [aria-pressed=true]').count(), 0);
      assert.deepEqual(await page.locator('#quickAddCategories .msg-choice').allInnerTexts(), ['사료', '용품', '간식']);
      await page.locator('#quickAddPrice').fill('12000');
      assert.equal(await page.locator('#quickAddSubmit').isDisabled(), true, '종류를 안 고르면 등록 불가');
      assert.match(await page.locator('#quickAddMessage').innerText(), /종류/);
      await noOverflow('새 상품 입력 영역');
      await shot('form');
      await page.locator('#quickAddCategories [data-value=사료]').click();
      assert.equal(await page.locator('#quickAddSubmit').isEnabled(), true);
      await page.locator('#quickAddPrice').fill('-5');
      assert.equal(await page.locator('#quickAddSubmit').isDisabled(), true, '음수 가격은 등록 불가');
      await page.locator('#quickAddPrice').fill('');
      assert.equal(await page.locator('#quickAddSubmit').isDisabled(), true, '가격이 없으면 등록 불가');
      await page.locator('#quickAddPrice').fill('12000');

      // 3) 등록하고 담기 (두 번 눌러도 한 번만 호출)
      createDelay = 600;
      await page.locator('#quickAddSubmit').dblclick();
      await page.waitForFunction(() => document.querySelector('#productQuickAdd').hidden, null, { timeout: 15000 });
      createDelay = 0;
      assert.equal(writes.length, 1, '새 상품 등록 호출은 한 번만');
      assert.deepEqual(writes[0], { rpc: 'rpc_create_product', body: { p_name: '새사료 연어', p_category: '사료', p_price: 12000 } });
      assert.equal(await page.locator('#saleProduct').inputValue(), 'T099', '새 상품이 선택 상태');
      assert.equal(await page.locator('#saleProductSearch').inputValue(), '새사료 연어');
      assert.equal(await page.locator('#salePrice').inputValue(), '12000');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'saleQuantity', '수량 칸으로 이동');
      assert.equal(await page.locator('#productQuickAdd').isHidden(), true);
      await noOverflow('등록 뒤');
      writes.length = 0;

      // 4) 같은 이름은 화면에서 먼저 막는다 (띄어쓰기·대소문자 무시)
      await page.locator('#saleProductSearch').fill('시험간식치킨');
      await page.locator('#saleProductSuggestions .quick-add-open').click();
      assert.equal(await page.locator('#quickAddSubmit').isDisabled(), true);
      await page.locator('#quickAddName').fill('시험 간식  치킨');
      await page.locator('#quickAddCategories [data-value=간식]').click();
      await page.locator('#quickAddPrice').fill('4000');
      assert.match(await page.locator('#quickAddSimilar').innerText(), /이미 등록된 상품입니다\. 아래에서 골라 주세요/);
      assert.equal(await page.locator('#quickAddSubmit').isDisabled(), true, '같은 이름은 등록 버튼 막힘');
      assert.equal(await page.locator('#quickAddSimilar .quick-add-similar-card').count(), 1);

      // 5) 비슷한 이름은 카드로 보여 주고 최대 3개, 눌러 고르면 그 상품 선택
      await page.locator('#quickAddName').fill('치킨');
      assert.equal(await page.locator('#quickAddSimilar .quick-add-similar-card').count(), 2);
      assert.match(await page.locator('#quickAddSimilar').innerText(), /비슷한 이름/);
      assert.equal(await page.locator('#quickAddSubmit').isEnabled(), true, '비슷하기만 하면 등록은 가능');
      await noOverflow('비슷한 상품 카드');
      await shot('similar');
      await page.locator('#quickAddSimilar .quick-add-similar-card').first().click();
      assert.equal(await page.locator('#saleProduct').inputValue(), 'T002');
      assert.equal(await page.locator('#productQuickAdd').isHidden(), true);
      assert.equal(writes.length, 0, '카드를 골라도 등록 호출 없음');

      // 6) 서버가 같은 이름(409)으로 거절하면 안내하고 등록 버튼 막기 (화면 목록에 아직 없던 이름)
      createStatus = 409;
      await page.locator('#saleProductSearch').fill('몰래등록된상품');
      await page.locator('#saleProductSuggestions .quick-add-open').click();
      await page.locator('#quickAddCategories [data-value=용품]').click();
      await page.locator('#quickAddPrice').fill('3000');
      await page.locator('#quickAddSubmit').click();
      await page.waitForFunction(() => /이미 등록된 상품입니다/.test(document.querySelector('#quickAddSimilar').textContent), null, { timeout: 8000 });
      assert.equal(writes.length, 1);
      assert.equal(await page.locator('#productQuickAdd').isVisible(), true);
      assert.equal(await page.locator('#quickAddSubmit').isDisabled(), true);
      assert.equal(await page.locator('#quickAddSubmit').innerText(), '등록하고 담기');
      assert.doesNotMatch(await page.locator('#productQuickAdd').innerText(), /23505|duplicate|rpc/i);
      await page.locator('#quickAddName').fill('몰래등록된상품2');
      assert.equal(await page.locator('#quickAddSubmit').isEnabled(), true, '이름을 바꾸면 다시 등록 가능');
      writes.length = 0;

      // 7) 권한 오류는 쉬운 말로, 입력은 그대로
      createStatus = 403;
      await page.locator('#quickAddSubmit').click();
      await page.waitForFunction(() => /권한/.test(document.querySelector('#quickAddMessage').textContent), null, { timeout: 8000 });
      assert.equal(await page.locator('#quickAddName').inputValue(), '몰래등록된상품2');
      assert.equal(await page.locator('#quickAddSubmit').isEnabled(), true);
      createStatus = 200; writes.length = 0;

      // 8) 취소하면 닫히고 판매 저장 요청은 없다
      await page.locator('#quickAddCancel').click();
      assert.equal(await page.locator('#productQuickAdd').isHidden(), true);
      assert.equal(writes.length, 0);
      await noOverflow('마지막');
      assert.deepEqual(errors, [], `${width}px 화면 오류`);
      await page.close();
    }
    console.log('새 상품 등록 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((error) => { console.error(process.env.PET_DEBUG ? error.stack : error.message); process.exitCode = 1; });
