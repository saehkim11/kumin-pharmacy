// 반려동물 등록 창용 순수 함수 모음: 기존 보호자 찾기, 같은 이름 확인, 전화번호 비교.
// 화면(app.js)과 Node 시험(tests/pet-registration-core.test.cjs)이 함께 쓴다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PetRegistrationCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_OWNER_MATCHES = 8;
  const SPECIES_LABEL = { dog: '강아지', cat: '고양이' };

  // 번호 비교용: 예전 자료는 010을 뺀 채 저장돼 있어서(예: 95018235) 새로 입력한 번호와 같은 키로 맞춘다.
  function phoneKey(phone) {
    let digits = String(phone ?? '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('82') && digits.length >= 11) {
      const rest = digits.slice(2);
      digits = rest.startsWith('0') ? rest : `0${rest}`;
    } else if (digits.length === 8) {
      digits = `010${digits}`;
    } else if (digits.startsWith('10') && digits.length >= 9 && digits.length <= 10) {
      digits = `0${digits}`;
    }
    return digits;
  }

  function formatPhone(phone) {
    const raw = String(phone ?? '').trim();
    if (!raw) return '';
    const key = phoneKey(raw);
    if (!/^01[016789]\d{7,8}$/.test(key)) return raw;
    return key.length === 11 ? `${key.slice(0, 3)}-${key.slice(3, 7)}-${key.slice(7)}` : `${key.slice(0, 3)}-${key.slice(3, 6)}-${key.slice(6)}`;
  }

  // 이름 비교용: 띄어쓰기와 대소문자는 무시한다.
  function sameNameKey(name) {
    return String(name ?? '').replace(/\s+/g, '').toLowerCase();
  }

  // 입력한 보호자 이름과 같거나 비슷한 보호자. 같은 이름 → 이름이 그 글자로 시작 → 그 글자가 들어감 순서이고, 전화번호가 같으면 먼저 보인다.
  function findOwners(owners, ownerName, phoneInput) {
    const query = sameNameKey(ownerName);
    if (!query || !Array.isArray(owners)) return [];
    const wanted = phoneKey(phoneInput);
    return owners
      .map((owner) => {
        const nameKey = sameNameKey(owner.name);
        if (!nameKey.includes(query)) return null;
        return {
          ...owner,
          exactName: nameKey === query,
          startsWith: nameKey.startsWith(query),
          samePhone: Boolean(wanted) && phoneKey(owner.phone) === wanted
        };
      })
      .filter(Boolean)
      .sort((a, b) => Number(b.exactName) - Number(a.exactName) || Number(b.samePhone) - Number(a.samePhone) || Number(b.startsWith) - Number(a.startsWith) || a.id - b.id)
      .slice(0, MAX_OWNER_MATCHES);
  }

  // 같은 이름의 반려동물이 이미 있는지. 같은 보호자에게 있으면 막고(blocked), 다른 보호자에게만 있으면 알려 주기만 한다.
  function duplicateCheck(owners, { petName, pickedOwnerId, ownerName } = {}) {
    const key = sameNameKey(petName);
    const none = { blocked: false, samePets: [], message: '' };
    if (!key || !Array.isArray(owners)) return none;
    const found = [];
    owners.forEach((owner) => (owner.pets || []).forEach((pet) => { if (sameNameKey(pet.name) === key) found.push({ owner, pet }); }));
    if (!found.length) return none;
    const typedOwner = sameNameKey(ownerName);
    const rank = (item) => (pickedOwnerId != null && item.owner.id === pickedOwnerId ? 0 : typedOwner && sameNameKey(item.owner.name) === typedOwner ? 1 : 2);
    const samePets = found.sort((a, b) => rank(a) - rank(b) || a.pet.id - b.pet.id);
    const blocked = pickedOwnerId != null ? samePets.some((item) => item.owner.id === pickedOwnerId) : Boolean(typedOwner) && samePets.some((item) => sameNameKey(item.owner.name) === typedOwner);
    const shown = String(petName).trim();
    return {
      blocked,
      samePets,
      message: blocked ? `"${shown}" 이름은 이미 등록되어 있습니다. 새로 등록하지 말고 아래 [이 아이 보기]에서 진료를 기록하세요.` : `같은 이름이 이미 등록되어 있습니다. 같은 아이인지 확인해 주세요.`
    };
  }

  // 보호자 카드에 쓸 한 줄: 전화번호 · 반려동물 목록.
  function ownerSummary(owner) {
    const pets = (owner.pets || []).map((pet) => (SPECIES_LABEL[pet.species] ? `${pet.name}(${SPECIES_LABEL[pet.species]})` : pet.name)).join(', ');
    const phone = formatPhone(owner.phone);
    return [phone, pets || '등록된 반려동물 없음'].filter(Boolean).join(' · ');
  }

  return { MAX_OWNER_MATCHES, phoneKey, formatPhone, sameNameKey, findOwners, duplicateCheck, ownerSummary };
});
