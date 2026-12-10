// 광고 효율의 "다음 광고 검토" 화면을 실제 계정 없이 확인한다. 실행: node tests/ad-review-ui.test.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const Ad = require('../ad-core.js');

const base = 'http://127.0.0.1:4204';
const hex = (n) => n.toString(16).padStart(32, '0');
const STAMP = '2026-12-10T11:00:00.000Z';
const startJournal = () => ({
  schemaVersion: 1, journalId: hex(100), revision: 1, parentDigest: null,
  observations: [{ id: hex(1), createdAt: STAMP, source: 'daangn', from: '2026-12-03', to: '2026-12-08', timeZone: 'Asia/Seoul', fetchedAt: STAMP, coverage: 'partial', currency: 'KRW', metrics: { impressions: 248, clicks: 12, spend: 1080, conversions: null }, conditions: '', pc: null, mobile: null }],
  hypotheses: [{ id: hex(2), createdAt: STAMP, observationId: hex(1), question: '약 상담 제목이 클릭을 늘릴까요?', falsifier: '클릭률이 오르지 않으면 보류해요' }],
  experiments: [], decisions: [], runs: []
});

async function waitServer() {
  for (let i = 0; i < 50; i++) {
    if (await new Promise((resolve) => http.get(base, (r) => { r.resume(); resolve(true); }).on('error', () => resolve(false)))) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('테스트 서버를 시작하지 못했습니다.');
}
async function noOverflow(page, width, label) { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 가로 넘침: ${label}`); }

(async () => {
  const server = spawn(process.execPath, ['node_modules/http-server/bin/http-server', '-a', '127.0.0.1', '-p', '4204', '-c-1', '.'], { stdio: 'ignore' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-review-'));
  let browser;
  try {
    await waitServer(); browser = await chromium.launch();
    for (const width of [1440, 768, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base);
      await page.evaluate(() => {
        currentProfile = { role: 'admin' }; currentUser = { id: 'test' };
        apiAll = async () => [];
        window.AdApi.checkNaverStatus = async () => ({ connected: false });
        window.AdApi.fetchGoogleDetail = async () => ({ connected: false, detail: null, message: '아직 연결되지 않았어요.' });
        document.querySelector('#adNav').hidden = false;
        window.AdView.start();
        document.querySelector('#adNav').click();
      });

      // 관리자에게는 카드가 보이고, 처음에는 접혀 있다
      await page.locator('#adReview').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#adReviewBody').isVisible(), false);
      await page.locator('#adReviewOpen').click();
      assert.equal(await page.locator('#adReviewBody').isVisible(), true);
      assert.equal(await page.locator('#adJournalSave').isDisabled(), true, '기록이 없으면 내려받기 불가');

      // 기록 파일 열기 → 가설이 보이고, 실험 후보 입력 칸이 나온다
      await page.locator('#adJournalFile').setInputFiles({ name: 'journal.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(startJournal())) });
      await page.waitForTimeout(500);
      await page.getByText('기록한 근거와 가설 열기').click();
      await page.getByRole('button', { name: '약 상담 제목이 클릭을 늘릴까요?' }).click();
      const form = page.locator('#adReviewExperimentForm');
      await form.waitFor();
      await form.locator('[name=control]').fill('반려동물 처방약, 어디에 문의할까요?');
      await form.locator('[name=challenger]').fill('매달 챙기는 반려동물 약, 편하게 물어보세요');
      await form.locator('[name=fixedSettings]').fill('사진·본문·지역·예산 그대로');
      await form.locator('[name=metricPlan]').fill('클릭수 ÷ 노출수');
      await form.locator('[name=rollback]').fill('새 제목을 끄고 기존 제목을 유지해요');
      await form.locator('[name=start]').fill('2026-12-11');
      await form.locator('[name=nextReview]').fill('2026-12-25');
      await form.locator('[name=hardEnd]').fill('2027-01-08');
      await form.locator('button[type=submit]').click();
      // 후보로 먼저 기록되고, 실제 게재를 확인한 뒤 시작일을 다시 기록해야 검토 일정이 잡힌다
      await page.getByRole('button', { name: '실제 시작일 기록' }).waitFor();
      assert.equal(await page.getByText('검토 예정일').count(), 0, '후보 단계에서는 검토 일정이 없다');
      const today = await page.evaluate(() => getLocalDate());
      const review1 = Ad.addDays(today, 14); const end = Ad.addDays(today, 28);
      const second = page.locator('#adReviewExperimentForm');
      await second.locator('[name=start]').fill(today);
      await second.locator('[name=nextReview]').fill(review1);
      await second.locator('[name=hardEnd]').fill(end);
      await second.locator('[name=confirmed]').check();
      await page.getByRole('button', { name: '실제 시작일 기록' }).click();
      await page.getByText(`검토 예정일 ${review1}`).waitFor();
      assert.match(await page.locator('#adReviewNext').innerText(), new RegExp(review1));
      // 예정일 전에는 결과 입력 칸이 없다(조기 점검이 첫 검토를 건너뛰지 않는다)
      assert.equal(await page.locator('#adReviewDecisionForm').count(), 0);
      await noOverflow(page, width, '실험 기록 후');

      // 내려받기: revision 2, 이전 기록의 digest를 이어 받는다
      assert.equal(await page.locator('#adJournalSave').isDisabled(), false);
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#adJournalSave').click()]);
      const saved = path.join(tmp, `saved-${width}.json`);
      await download.saveAs(saved);
      const data = JSON.parse(fs.readFileSync(saved, 'utf8'));
      assert.equal(data.revision, 2);
      assert.match(data.parentDigest, /^[a-f0-9]{64}$/);
      assert.deepEqual(data.experiments.map((e) => e.status), ['candidate', 'observing']);
      assert.equal(data.experiments[1].replacesId, data.experiments[0].id);
      assert.deepEqual(data.runs, []);
      assert.equal(JSON.stringify(data).includes('"role"'), false);

      // 같은 파일을 다시 열어도 문제없이 같은 기록으로 인식한다
      await page.locator('#adJournalFile').setInputFiles(saved);
      await page.waitForTimeout(300);
      assert.equal(await page.locator('#adReviewExperimentForm').count(), 0);
      assert.match(await page.locator('#adReviewNext').innerText(), new RegExp(review1));

      // 형식이 틀린 파일은 거부하고 기존 기록을 지키지 않는다(상태 문구만 바뀜)
      await page.locator('#adJournalFile').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') });
      await page.getByText(/기록 파일을 열지 못했어요/).first().waitFor();
      assert.match(await page.locator('#adReviewNext').innerText(), new RegExp(review1));

      // 로그아웃하면 화면에 남은 기록이 지워지고 카드가 숨겨진다
      await page.evaluate(() => window.AdView.clearReview());
      assert.equal(await page.locator('#adReview').isVisible(), false);
      assert.equal(await page.locator('#adReviewBody').innerText(), '');

      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('다음 광고 검토 화면 모의 검증 통과: 1440·768·390px');
  } finally { if (browser) await browser.close(); server.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
