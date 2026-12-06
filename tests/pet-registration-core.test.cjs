// 반려동물 등록 창의 "이미 등록되어 있나요?" 계산 검사.
const assert = require('node:assert/strict');
const Reg = require('../pet-registration-core.js');
let count = 0;
const check = (name, fn) => { fn(); count += 1; };

const owners = [
  { id: 570, name: '장진경', phone: '95018235', pets: [{ id: 608, name: '페리', species: 'unknown' }] },
  { id: 591, name: '장진경', phone: null, pets: [{ id: 630, name: '페리', species: 'dog' }] },
  { id: 39, name: '이소영', phone: '1095073934', pets: [{ id: 1, name: '콩이', species: 'dog' }, { id: 2, name: '보리', species: 'cat' }] },
  { id: 68, name: '이소영', phone: '1045553214', pets: [] },
  { id: 7, name: '김장진', phone: '01011112222', pets: [{ id: 9, name: 'Ruby', species: 'dog' }] }
];

check('phoneKey: 옛 번호(0 없이 저장)와 새로 입력한 번호가 같은 키가 된다', () => {
  assert.equal(Reg.phoneKey('95018235'), Reg.phoneKey('010-9501-8235'));
  assert.equal(Reg.phoneKey('1095073934'), Reg.phoneKey('01095073934'));
  assert.equal(Reg.phoneKey('+82 10-9507-3934'), Reg.phoneKey('01095073934'));
  assert.equal(Reg.phoneKey(''), '');
  assert.equal(Reg.phoneKey(null), '');
  assert.equal(Reg.phoneKey('02-543-1945'), '025431945');
});

check('formatPhone: 보기 좋게 010-0000-0000 모양', () => {
  assert.equal(Reg.formatPhone('95018235'), '010-9501-8235');
  assert.equal(Reg.formatPhone('1095073934'), '010-9507-3934');
  assert.equal(Reg.formatPhone('01095073934'), '010-9507-3934');
  assert.equal(Reg.formatPhone(null), '');
  assert.equal(Reg.formatPhone('abc'), 'abc');
});

check('findOwners: 같은 이름이 먼저, 이름 일부도 찾는다, 전화가 같으면 표시', () => {
  const same = Reg.findOwners(owners, '장진경', '');
  assert.deepEqual(same.map((o) => o.id), [570, 591]);
  assert.equal(same[0].exactName, true);
  const part = Reg.findOwners(owners, '장진', '');
  assert.deepEqual(part.map((o) => o.id).sort((a, b) => a - b), [7, 570, 591].sort((a, b) => a - b));
  assert.equal(part.find((o) => o.id === 7).exactName, false);
  assert.ok(part.findIndex((o) => o.exactName) < part.findIndex((o) => !o.exactName));
  const byPhone = Reg.findOwners(owners, '장진경', '010-9501-8235');
  assert.equal(byPhone[0].id, 570);
  assert.equal(byPhone[0].samePhone, true);
  assert.equal(byPhone[1].samePhone, false);
  assert.deepEqual(Reg.findOwners(owners, '', ''), []);
  assert.deepEqual(Reg.findOwners(owners, '   ', ''), []);
  assert.deepEqual(Reg.findOwners(owners, '없는사람', ''), []);
  assert.equal(Reg.findOwners(owners, '이소영', '').length, 2);
});

check('findOwners: 최대 8명', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ id: i + 100, name: `김철수${i}`, phone: null, pets: [] }));
  assert.equal(Reg.findOwners(many, '김철수', '').length, 8);
});

check('sameNameKey: 띄어쓰기·대소문자를 무시한다', () => {
  assert.equal(Reg.sameNameKey(' 페 리 '), '페리');
  assert.equal(Reg.sameNameKey('Ruby'), Reg.sameNameKey('RUBY '));
  assert.equal(Reg.sameNameKey(null), '');
});

check('duplicateCheck: 고른 보호자에게 같은 이름이 있으면 막는다', () => {
  const r = Reg.duplicateCheck(owners, { petName: '페리', pickedOwnerId: 570, ownerName: '장진경' });
  assert.equal(r.blocked, true);
  assert.equal(r.samePets[0].pet.id, 608);
  assert.equal(r.samePets[0].owner.id, 570);
  assert.match(r.message, /이미 등록되어 있습니다/);
});

check('duplicateCheck: 보호자를 안 골랐어도, 입력한 보호자 이름과 같은 보호자가 같은 이름의 아이를 가지고 있으면 막는다', () => {
  const r = Reg.duplicateCheck(owners, { petName: '페리', pickedOwnerId: null, ownerName: '장진경' });
  assert.equal(r.blocked, true);
  assert.deepEqual(r.samePets.map((x) => x.pet.id).sort(), [608, 630]);
});

check('duplicateCheck: 다른 보호자의 같은 이름은 알려 주기만 하고 막지 않는다', () => {
  const r = Reg.duplicateCheck(owners, { petName: '콩이', pickedOwnerId: null, ownerName: '박새로' });
  assert.equal(r.blocked, false);
  assert.equal(r.samePets.length, 1);
  assert.equal(r.samePets[0].owner.name, '이소영');
  assert.match(r.message, /같은 이름이 이미 등록되어 있습니다/);
});

check('duplicateCheck: 같은 보호자에게 다른 이름은 통과', () => {
  const r = Reg.duplicateCheck(owners, { petName: '새봄', pickedOwnerId: 39, ownerName: '이소영' });
  assert.equal(r.blocked, false);
  assert.deepEqual(r.samePets, []);
  assert.equal(r.message, '');
});

check('duplicateCheck: 이름이 비었으면 아무것도 보여 주지 않는다', () => {
  const r = Reg.duplicateCheck(owners, { petName: '  ', pickedOwnerId: 39, ownerName: '이소영' });
  assert.equal(r.blocked, false);
  assert.equal(r.message, '');
});

check('duplicateCheck: 대소문자·띄어쓰기가 달라도 같은 이름으로 본다', () => {
  const r = Reg.duplicateCheck(owners, { petName: 'ruby ', pickedOwnerId: 7, ownerName: '김장진' });
  assert.equal(r.blocked, true);
});

check('duplicateCheck: 모르는 보호자 번호·빈 목록도 안전', () => {
  assert.equal(Reg.duplicateCheck([], { petName: '페리', pickedOwnerId: 570, ownerName: '' }).blocked, false);
  assert.equal(Reg.duplicateCheck(null, { petName: '페리', pickedOwnerId: 570, ownerName: '' }).blocked, false);
  assert.equal(Reg.duplicateCheck(owners, { petName: '페리', pickedOwnerId: 99999, ownerName: '' }).samePets.length, 2);
});

check('ownerSummary: 보호자 카드에 쓸 한 줄', () => {
  assert.equal(Reg.ownerSummary(owners[2]), '010-9507-3934 · 콩이(강아지), 보리(고양이)');
  assert.equal(Reg.ownerSummary(owners[3]), '010-4555-3214 · 등록된 반려동물 없음');
  assert.equal(Reg.ownerSummary({ name: 'x', phone: null, pets: [{ name: '미미', species: 'unknown' }] }), '미미');
});

console.log(`pet-registration-core: ${count}개 통과`);
