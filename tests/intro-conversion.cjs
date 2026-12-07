// 소개 페이지(intro.html): 전화·네이버 지도 링크를 누르면 구글 광고 전환 요청이 나가고, 이동은 막지 않는다.
// 구글 서버로는 아무것도 보내지 않고 요청만 가로채서 확인한다.
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const port = 4306; const base = `http://127.0.0.1:${port}`;
const root = path.join(__dirname, '..');
async function waitServer() {
  for (let i = 0; i < 50; i++) {
    if (await new Promise((resolve) => http.get(base, (r) => { r.resume(); resolve(true); }).on('error', () => resolve(false)))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('테스트 서버를 시작하지 못했습니다.');
}
(async () => {
  const server = spawn(process.execPath, [path.join(root, 'node_modules/http-server/bin/http-server'), '-a', '127.0.0.1', '-p', String(port), '-c-1', root], { stdio: 'ignore' });
  let browser;
  try {
    await waitServer(); browser = await chromium.launch();
    for (const width of [1440, 768, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = []; const sent = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // 태그 파일은 가짜로 대신하고, 전환 요청은 보내지 않고 기록만 한다.
      await page.route('https://www.googletagmanager.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await page.route('https://map.naver.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>map</title>' }));
      await page.goto(`${base}/intro.html`);
      await page.evaluate(() => { window.__events = []; const original = window.gtag; window.gtag = function () { window.__events.push(Array.from(arguments)); return original.apply(this, arguments); }; });

      // 1) 전화 링크 두 개: 누르면 전화 문의 전환 (페이지 이동 없이 tel 링크는 기록만 확인)
      await page.evaluate(() => document.querySelectorAll('a[href^="tel:"]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault())));
      const telCount = await page.locator('a[href^="tel:"]').count();
      assert.ok(telCount >= 2, '전화 링크가 2개 이상 있어야 함');
      for (let i = 0; i < telCount; i++) await page.locator('a[href^="tel:"]').nth(i).click();
      let events = await page.evaluate(() => window.__events.filter((e) => e[0] === 'event'));
      assert.equal(events.length, telCount, '전화 링크 클릭마다 전환 1건');
      assert.ok(events.every((e) => e[1] === 'conversion' && e[2].send_to === 'AW-18616843772/qRrjCM7Z68YdEPz7ma1F'), '전화 문의 전환 번호');

      // 2) 네이버 지도 링크: 누르면 길찾기 전환을 기록하고 지도로 이동한다
      await page.evaluate(() => { window.__events = []; });
      await Promise.all([page.waitForURL(/map\.naver\.com/), page.locator('a[href*="map.naver.com"]').first().click()]);
      // 이동한 뒤에는 기록이 사라지므로 돌아와서 한 번 더, 이동 전에 기록되는지 직접 확인
      await page.goto(`${base}/intro.html`);
      await page.evaluate(() => { window.__events = []; const original = window.gtag; window.gtag = function () { window.__events.push(Array.from(arguments)); return original.apply(this, arguments); }; document.querySelectorAll('a[href*="map.naver.com"]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault())); });
      await page.locator('a[href*="map.naver.com"]').last().click();
      events = await page.evaluate(() => window.__events.filter((e) => e[0] === 'event'));
      assert.equal(events.length, 1);
      assert.equal(events[0][2].send_to, 'AW-18616843772/bR1RCOTtksYdEPz7ma1F');

      // 3) 다른 링크·글자를 눌러도 전환이 기록되지 않는다
      await page.evaluate(() => { window.__events = []; });
      await page.locator('h1').click();
      assert.equal((await page.evaluate(() => window.__events.filter((e) => e[0] === 'event'))).length, 0);

      // 4) 화면 크기별 가로 넘침 없음
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침`);
      assert.deepEqual(errors, [], `${width}px 화면 오류`);
      await page.close();
    }

    // 5) 구글 태그가 막혀 있어도(광고 차단) 페이지와 링크가 정상 동작한다
    const blocked = await browser.newPage({ viewport: { width: 390, height: 900 } });
    const blockedErrors = [];
    blocked.on('pageerror', (e) => blockedErrors.push(e.message));
    await blocked.route('https://www.googletagmanager.com/**', (route) => route.abort());
    await blocked.route('https://map.naver.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>map</title>' }));
    await blocked.goto(`${base}/intro.html`);
    await Promise.all([blocked.waitForURL(/map\.naver\.com/), blocked.locator('a[href*="map.naver.com"]').first().click()]);
    assert.deepEqual(blockedErrors, [], '태그가 막혀도 오류 없음');
    await blocked.close();
    console.log('소개 페이지 전환 기록 검증 통과: 1440·768·390px, 태그 차단 시 정상 이동');
  } finally { if (browser) await browser.close(); server.kill(); }
})().catch((error) => { console.error(process.env.PET_DEBUG ? error.stack : error.message); process.exitCode = 1; });
