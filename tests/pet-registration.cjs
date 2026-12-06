// 반려동물 등록 창: 이미 등록된 보호자·같은 이름 알림과 기존 보호자에게 새 아이 붙이기.
// 실제 로그인은 쓰지만 보호자 목록은 시험용 값으로 바꾸고, 저장 요청은 서버로 보내지 않고 내용만 확인한다.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const port = 4302; const base = `http://127.0.0.1:${port}`;
const root = path.join(__dirname, '..');
const accountFile = [path.join(root, 'test-accounts.local.json'), path.join(root, '..', 'kumin-pharmacy', 'test-accounts.local.json'), 'E:/kumin-pharmacy/test-accounts.local.json'].find((file) => fs.existsSync(file));
const owners = [
  { id: 570, name: '장진경', phone: '95018235', pets: [{ id: 608, name: '페리', species: 'unknown', last_visit_on: '2026-10-02' }] },
  { id: 591, name: '장진경', phone: null, pets: [{ id: 630, name: '페리', species: 'dog' }] },
  { id: 39, name: '이소영', phone: '1095073934', pets: [{ id: 1, name: '콩이', species: 'dog' }, { id: 2, name: '보리', species: 'cat' }] },
  { id: 68, name: '이소영', phone: '1045553214', pets: [] }
];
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
      const errors = []; const writes = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/rest/v1/**', (route) => {
        const request = route.request(); const url = new URL(request.url());
        if (request.method() === 'GET' && url.pathname.endsWith('/owners') && url.searchParams.get('select')?.includes('pets(')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(owners) });
        if (request.method() === 'POST' && /\/rpc\/rpc_create_pet(_for_owner)?$/.test(url.pathname)) { writes.push({ rpc: url.pathname.split('/').pop(), body: request.postDataJSON() }); return route.fulfill({ status: 200, contentType: 'application/json', body: '631' }); }
        if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(request.method()) && !url.pathname.includes('/rpc/')) { writes.push({ blocked: url.pathname }); return route.fulfill({ status: 451, body: '{}' }); }
        return route.continue();
      });
      await page.goto(base + '/index.html');
      await page.locator('#loginButton').click();
      await page.locator('#email').fill(account.email); await page.locator('#password').fill(account.password);
      await page.locator('#loginForm button[type=submit]').click();
      await page.waitForFunction(() => document.querySelector('#loginButton').textContent === '로그아웃', null, { timeout: 20000 });
      await page.locator('.sidebar [data-view=pets]').click();
      const open = async () => { await page.locator('#newPetToggle').click(); await page.waitForFunction(() => document.querySelector('#newPetDialog').open); await page.waitForTimeout(400); };
      const submit = page.locator('#newPetDialog button[type=submit]');
      const closeDialog = async () => { await page.locator('#closeNewPetDialog').click(); };

      // 1) 같은 이름의 보호자가 목록으로 보인다
      await open();
      await page.locator('#newOwnerName').fill('장진경');
      await page.locator('#newOwnerMatches .pet-owner-card').first().waitFor();
      assert.equal(await page.locator('#newOwnerMatches .pet-owner-card').count(), 2);
      assert.match(await page.locator('#newOwnerMatches').innerText(), /같은 이름의 보호자가 이미 등록되어 있습니다/);
      assert.match(await page.locator('#newOwnerMatches').innerText(), /010-9501-8235/);
      assert.match(await page.locator('#newOwnerMatches').innerText(), /페리\(강아지\)/);

      // 2) 보호자를 고르고 같은 이름을 쓰면 "이미 등록되어 있습니다"이고 저장을 막는다
      await page.locator('#newOwnerMatches .pet-owner-card').first().click();
      assert.equal(await page.locator('#newOwnerPicked').isVisible(), true);
      assert.match(await page.locator('#newOwnerPicked').innerText(), /장진경 보호자에게 새 반려동물을 추가합니다/);
      assert.equal(await page.locator('#newOwnerPhone').isVisible(), false, '보호자를 고르면 전화 칸은 숨긴다');
      assert.equal(await page.locator('#newOwnerName').evaluate((el) => el.readOnly), true);
      await page.locator('#newPetName').fill('페리');
      assert.match(await page.locator('#newPetDupNotice').innerText(), /"페리" 이름은 이미 등록되어 있습니다. 새로 등록하지 말고/);
      assert.match(await page.locator('#newPetDupNotice').innerText(), /마지막 방문 2026-10-02/);
      assert.equal(await submit.isDisabled(), true);
      const dupOpen = await page.locator('#newPetDupNotice .pet-dup-open').count();
      assert.ok(dupOpen >= 1, '이미 있는 아이 보기 버튼');

      // 3) 다른 이름이면 저장되고, 고른 보호자 번호로 새 아이를 붙인다
      await page.locator('#newPetName').fill('새봄');
      assert.equal(await page.locator('#newPetDupNotice').isVisible(), false);
      assert.equal(await submit.isDisabled(), false);
      await submit.click();
      await page.waitForFunction(() => !document.querySelector('#newPetDialog').open, null, { timeout: 8000 });
      assert.deepEqual(writes.map((w) => w.rpc), ['rpc_create_pet_for_owner']);
      assert.equal(writes[0].body.p_owner_id, 570);
      assert.equal(writes[0].body.p_pet_name, '새봄');
      assert.equal('p_owner_name' in writes[0].body, false);
      writes.length = 0;

      // 4) 보호자를 안 골라도 같은 보호자 이름 + 같은 아이 이름이면 막는다
      await open();
      await page.locator('#newOwnerName').fill('장진경'); await page.locator('#newPetName').fill('페리');
      assert.equal(await submit.isDisabled(), true);
      assert.match(await page.locator('#newPetDupNotice').innerText(), /이미 등록되어 있습니다/);
      assert.ok((await page.locator('#newPetDupNotice .pet-dup-row').count()) >= 2);
      await closeDialog();

      // 5) 다른 보호자의 같은 이름은 알려 주기만 하고 막지 않는다
      await open();
      await page.locator('#newOwnerName').fill('박새로'); await page.locator('#newPetName').fill('콩이');
      assert.match(await page.locator('#newPetDupNotice').innerText(), /같은 이름이 이미 등록되어 있습니다/);
      assert.equal(await submit.isDisabled(), false);
      await submit.click();
      await page.waitForFunction(() => !document.querySelector('#newPetDialog').open, null, { timeout: 8000 });
      assert.deepEqual(writes.map((w) => w.rpc), ['rpc_create_pet']);
      assert.equal(writes[0].body.p_owner_name, '박새로');
      writes.length = 0;

      // 6) 보호자를 안 골라도 전화번호가 같으면(예전 번호 모양과 달라도) 그 보호자로 붙인다
      await open();
      await page.locator('#newOwnerName').fill('장진경'); await page.locator('#newPetName').fill('새봄2');
      await page.locator('.pet-optional-details summary').click();
      await page.locator('#newOwnerPhone').fill('010-9501-8235');
      await page.locator('#newOwnerMatches .pet-owner-card').first().waitFor();
      assert.match(await page.locator('#newOwnerMatches .pet-owner-card').first().innerText(), /전화번호가 같습니다/);
      await submit.click();
      await page.waitForFunction(() => !document.querySelector('#newPetDialog').open, null, { timeout: 8000 });
      assert.deepEqual(writes.map((w) => w.rpc), ['rpc_create_pet_for_owner']);
      assert.equal(writes[0].body.p_owner_id, 570);
      writes.length = 0;

      // 7) 같은 이름의 보호자가 있는데 고르지 않으면 한 번 더 확인하고, 다시 누르면 새 보호자로 등록한다
      await open();
      await page.locator('#newOwnerName').fill('이소영'); await page.locator('#newPetName').fill('하늘');
      await submit.click();
      await page.waitForTimeout(500);
      assert.equal(writes.length, 0, '처음 누를 때는 저장하지 않는다');
      assert.match(await page.locator('#newPetFormMessage').innerText(), /같은 이름의 보호자가 이미 2명 있습니다/);
      await submit.click();
      await page.waitForFunction(() => !document.querySelector('#newPetDialog').open, null, { timeout: 8000 });
      assert.deepEqual(writes.map((w) => w.rpc), ['rpc_create_pet']);
      writes.length = 0;

      // 8) 보호자 바꾸기, 창을 닫았다 열면 처음 상태
      await open();
      await page.locator('#newOwnerName').fill('이소영');
      await page.locator('#newOwnerMatches .pet-owner-card').first().click();
      await page.locator('#newOwnerPicked .pet-owner-change').click();
      assert.equal(await page.locator('#newOwnerName').evaluate((el) => el.readOnly), false);
      assert.equal(await page.locator('#newOwnerPicked').isVisible(), false);
      await page.locator('#newOwnerMatches .pet-owner-card').first().click();
      await closeDialog(); await open();
      assert.equal(await page.locator('#newOwnerPicked').isVisible(), false);
      assert.equal(await page.locator('#newOwnerName').evaluate((el) => el.readOnly), false);

      // 9) 화면 크기별 넘침·저장 버튼
      await page.locator('#newOwnerName').fill('장진경'); await page.locator('#newPetName').fill('페리');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침`);
      const reachable = await page.locator('#newPetDialog').evaluate((dialog) => { dialog.scrollTop = dialog.scrollHeight; const b = dialog.querySelector('button[type=submit]').getBoundingClientRect(); return b.bottom <= innerHeight + 1; });
      assert.equal(reachable, true, `${width}px 저장 버튼이 보여야 함`);
      if (process.env.PET_SHOT_DIR) await page.screenshot({ path: path.join(process.env.PET_SHOT_DIR, `pet-registration-${width}.png`) });
      assert.deepEqual(errors, [], `${width}px 화면 오류`);
      await page.close();
    }
    console.log('반려동물 등록 창 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((error) => { console.error(process.env.PET_DEBUG ? error.stack : error.message); process.exitCode = 1; });
