// 광고 실험 기록 파일(JSON) 규칙 시험. 실행: node tests/ad-journal.test.cjs
const assert = require('node:assert/strict');
const Ad = require('../ad-core.js');

let count = 0;
const queue = [];
function check(name, fn) { queue.push([name, fn]); }

const hex = (n) => n.toString(16).padStart(32, '0');
const STAMP = '2026-12-10T11:00:00.000Z';
const observation = (o = {}) => ({ id: hex(1), createdAt: STAMP, source: 'daangn', from: '2026-12-03', to: '2026-12-08', timeZone: 'Asia/Seoul', fetchedAt: STAMP, coverage: 'partial', currency: 'KRW', metrics: { impressions: 248, clicks: 12, spend: 1080, conversions: null }, conditions: '', pc: null, mobile: null, ...o });
const hypothesis = (o = {}) => ({ id: hex(2), createdAt: STAMP, observationId: hex(1), question: '약 상담 제목이 클릭을 늘릴까요?', falsifier: '클릭률이 오르지 않으면 보류해요', ...o });
const experiment = (o = {}) => ({ id: hex(3), createdAt: STAMP, hypothesisId: hex(2), control: '기존 제목', challenger: '새 제목', variable: 'title', fixedSettings: '지역·예산 그대로', allocation: 'observational', metricPlan: '클릭률', budgetCap: 70000, start: '2026-12-11', nextReview: '2026-12-25', hardEnd: '2027-01-08', status: 'observing', rollback: '새 제목을 끄고 기존 제목 유지', replacesId: null, ...o });
const decision = (o = {}) => ({ id: hex(4), createdAt: STAMP, experimentId: hex(3), reviewedRevision: 1, reviewedByRef: 'admin', at: '2026-12-25', scheduledFor: '2026-12-25', decision: 'extend', reason: 'A 2/50, B 10/198로 표본이 부족해요', before: '기존 제목', after: '새 제목', rollback: '새 제목을 끄고 기존 제목 유지', nextHypothesisId: null, nextCandidate: '', ...o });
const journal = (o = {}) => ({ ...Ad.newJournal(), journalId: hex(100), revision: 1, observations: [observation()], hypotheses: [hypothesis()], experiments: [experiment()], ...o });
const clone = (value) => JSON.parse(JSON.stringify(value));

check('새 기록은 초안으로만 통과하고, 저장본은 revision 1부터', () => {
  const fresh = Ad.newJournal();
  assert.equal(fresh.revision, 0);
  assert.doesNotThrow(() => Ad.validateJournal(fresh, { draft: true }));
  assert.throws(() => Ad.validateJournal(fresh));
  assert.doesNotThrow(() => Ad.validateJournal(journal()));
});

check('모양이 다르거나 열쇠가 더 있으면 거부한다', () => {
  assert.throws(() => Ad.validateJournal({ ...journal(), extra: 1 }));
  assert.throws(() => Ad.validateJournal(journal({ observations: [{ ...observation(), extra: 1 }] })));
  assert.throws(() => Ad.validateJournal({ ...journal(), schemaVersion: 2 }));
  assert.throws(() => Ad.validateJournal(journal({ runs: [{ id: hex(9) }] })));
});

check('메모에 주소·전화번호·비밀값이 있으면 거부한다', () => {
  for (const text of ['https://example.com 참고', '문의 010-1234-5678', '02-543-1945로 확인', 'api_key=abc123', 'a@b.co 연락']) {
    assert.throws(() => Ad.validateJournal(journal({ hypotheses: [hypothesis({ question: text })] })), text);
  }
});

check('같은 id가 두 번 나오면 거부한다', () => {
  assert.throws(() => Ad.validateJournal(journal({ hypotheses: [hypothesis({ id: hex(1) })] })));
});

check('실험은 근거가 있는 가설·한 가지 변경·기존과 다른 새 안이어야 한다', () => {
  assert.throws(() => Ad.validateJournal(journal({ experiments: [experiment({ hypothesisId: hex(99) })] })));
  assert.throws(() => Ad.validateJournal(journal({ experiments: [experiment({ challenger: '기존 제목' })] })));
  assert.throws(() => Ad.validateJournal(journal({ experiments: [experiment({ variable: 'budget' })] })));
  assert.throws(() => Ad.validateJournal(journal({ experiments: [experiment({ nextReview: '2026-12-11' })] })));
  assert.throws(() => Ad.validateJournal(journal({ experiments: [experiment({ hardEnd: '2026-12-24' })] })));
  assert.throws(() => Ad.validateJournal(journal({ experiments: [experiment({ allocation: 'random' })] })));
});

check('조기 점검(첫 검토일 전) 결과는 저장본으로 인정하지 않는다', () => {
  assert.throws(() => Ad.validateJournal(journal({ decisions: [decision({ at: '2026-12-13', scheduledFor: '2026-12-13' })] })));
  assert.doesNotThrow(() => Ad.validateJournal(journal({ decisions: [decision()] })));
});

check('검토 결과는 예정일 이후에만, 같은 예정일에는 한 번만', () => {
  assert.throws(() => Ad.validateJournal(journal({ decisions: [decision({ at: '2026-12-24' })] })));
  assert.throws(() => Ad.validateJournal(journal({ decisions: [decision(), decision({ id: hex(5) })] })));
  assert.throws(() => Ad.validateJournal(journal({ decisions: [decision({ before: '다른 제목' })] })));
  assert.throws(() => Ad.validateJournal(journal({ decisions: [decision({ reviewedByRef: 'staff' })] })));
});

check('다음 검토일: 후보는 없음, 첫 검토일, 검토 후 14일 간격, 마지막 검토 뒤 없음', () => {
  const e = experiment();
  assert.equal(Ad.nextJournalReview(experiment({ status: 'candidate' }), []), null);
  assert.equal(Ad.nextJournalReview(e, []), '2026-12-25');
  assert.equal(Ad.nextJournalReview(e, [decision()]), '2027-01-08');
  assert.equal(Ad.nextJournalReview(e, [decision(), decision({ id: hex(5), at: '2027-01-08', scheduledFor: '2027-01-08', decision: 'hold' })]), null);
});

check('종료·교체 제안을 기록하면 더 이상 검토일이 없다', () => {
  const e = experiment();
  assert.equal(Ad.nextJournalReview(e, [decision({ decision: 'close' })]), null);
  assert.equal(Ad.nextJournalReview(e, [decision({ decision: 'propose' })]), null);
});

check('늦게 검토해도 다음 검토일은 14일 칸으로 이어진다', () => {
  const late = decision({ at: '2026-12-30' });
  assert.equal(Ad.nextJournalReview(experiment(), [late]), '2027-01-08');
});

check('digest는 열쇠 순서가 달라도 같고, 내용이 바뀌면 달라진다', async () => {
  const a = journal();
  const reordered = Object.fromEntries(Object.entries(a).reverse());
  assert.equal(await Ad.journalDigest(a), await Ad.journalDigest(reordered));
  assert.notEqual(await Ad.journalDigest(a), await Ad.journalDigest({ ...a, revision: 2 }));
  assert.match(await Ad.journalDigest(a), /^[a-f0-9]{64}$/);
});

check('파일 가져오기: 처음·같은 파일·다른 기록·옛 버전·충돌·미저장 구분', async () => {
  const base = journal();
  const baseDigest = await Ad.journalDigest(base);
  assert.equal(Ad.importJournal(null, base, null, baseDigest, false), 'loaded');
  assert.equal(Ad.importJournal(base, base, baseDigest, baseDigest, false), 'same');
  assert.equal(Ad.importJournal(base, journal({ journalId: hex(77) }), baseDigest, 'x', false), 'other');
  const next = journal({ revision: 2, parentDigest: baseDigest, decisions: [decision()] });
  assert.equal(Ad.importJournal(base, next, baseDigest, await Ad.journalDigest(next), false), 'loaded');
  assert.equal(Ad.importJournal(base, next, baseDigest, await Ad.journalDigest(next), true), 'unsaved');
  const edited = clone(base); edited.hypotheses[0].question = '다른 질문이에요';
  assert.equal(Ad.importJournal(base, edited, baseDigest, await Ad.journalDigest(edited), false), 'conflict');
  const newer = journal({ revision: 3, parentDigest: baseDigest });
  const older = journal({ revision: 1 });
  assert.equal(Ad.importJournal(newer, older, baseDigest, 'x', false), 'older');
});

check('같은 시각·범위·완결 상태일 때만 두 기간을 비교한다', () => {
  const p = { source: 'google', scope: 'account', timeZone: 'Asia/Seoul', from: '2026-12-03', to: '2026-12-09', complete: true, cutoff: '12:30' };
  assert.equal(Ad.compareCutoffs(p, { ...p, from: '2026-11-26', to: '2026-12-02' }), true);
  assert.equal(Ad.compareCutoffs(p, { ...p, cutoff: '20:30' }), false);
  assert.equal(Ad.compareCutoffs(p, { ...p, complete: false }), false);
  assert.equal(Ad.compareCutoffs(p, { ...p, source: 'naver' }), false);
  assert.equal(Ad.compareCutoffs(p, { ...p, to: '2026-12-10' }), false);
  assert.equal(Ad.compareCutoffs(p, null), false);
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); count += 1; } catch (error) { console.error(`FAIL: ${name}\n${error.message}`); process.exitCode = 1; }
  }
  console.log(`ad-journal: ${count}/${queue.length}개 통과`);
})();
