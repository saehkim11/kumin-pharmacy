// 약국 소개 페이지(intro.html) 검사: 로그인·스크립트 없이 열리고, 약속하면 안 되는 말이 없는지 확인한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'intro.html'), 'utf8');
const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
assert.match(html, /<html lang="ko">/);
assert.match(html, /<meta name="viewport"/);
assert.match(html, /<title>[^<]*구민동물약국[^<]*<\/title>/);
assert.match(html, /<meta name="description" content="[^"]+"/);
assert.equal((html.match(/<h1[ >]/g) || []).length, 1, 'h1은 하나');
const scripts = [...html.matchAll(/<script([^>]*)>/gi)].map((m) => m[1]);
assert.ok(scripts.every((attrs) => /type="application\/ld\+json"/.test(attrs)), '실행되는 스크립트 없음(구조화 정보만 허용)');
assert.equal(/config\.js|supabase|apikey|anon/i.test(html), false, '연결 정보 없음');
const links = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]); // 화면에 보이는 링크만
assert.ok(links.length >= 2);
links.forEach((href) => assert.match(href, /^(https:\/\/(m\.place|map)\.naver\.com\/|tel:\+8225431945$)/, `링크는 네이버 지도·플레이스와 전화만: ${href}`));
assert.ok(links.includes('tel:+8225431945'), '전화 걸기 링크');
['저렴', '할인', '최저가', '특가', '완치', '치료해', '낫게', '24시간', '배송', '택배'].forEach((word) => assert.equal(text.includes(word), false, `쓰면 안 되는 말: ${word}`));
assert.match(text, /굽은다리역/);
assert.match(text, /강동구민회관 주차장/);
// "무료"는 주차 안내에서만 쓴다(약이나 상담을 무료라고 하면 안 된다).
for (const m of text.matchAll(/무료/g)) assert.match(text.slice(Math.max(0, m.index - 60), m.index), /주차/, '무료는 주차 안내 옆에서만 쓴다');
assert.match(text, /진단이나 치료를 대신하지 않습니다/);
assert.match(text, /최초 30분 무료, 이후 30분 1,500원/);
assert.match(text, /02-543-1945/);
assert.match(text, /양재대로127길 31 1층 3호/);
assert.match(text, /매주 일요일/);
assert.equal(text.includes('천호동'), false, '주소는 네이버 플레이스 기준(천호동 표기 없음)');
assert.match(text, /자주 묻는 질문/);
assert.ok((text.match(/최초 30분 무료, 이후 30분 1,500원/g) || []).length >= 2, '주차 안내는 본문과 질문 모두에');
assert.match(text, /복용 방법/);
assert.equal(text.includes('먹이는'), false, '복용 방법으로 통일');
assert.equal(text.includes('쉬운 말'), false);
// 구글·AI 검색용 구조화 정보
const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
assert.equal(ld['@type'], 'Pharmacy');
assert.equal(ld.telephone, '+82-2-543-1945');
assert.equal(ld.address.addressCountry, 'KR');
assert.equal('openingHours' in ld || 'openingHoursSpecification' in ld, false, '확인되지 않은 영업시간은 넣지 않는다');
assert.equal('priceRange' in ld, false);
assert.match(ld.amenityFeature.find((f) => f.name === '주차').description, /최초 30분 무료, 이후 30분 1,500원/);
assert.ok(ld.areaServed.length === 13);
assert.equal(ld.address.streetAddress, '양재대로127길 31 1층 3호');
assert.equal(ld.alternateName, '구민동물병원');
assert.ok(ld.amenityFeature.some((f) => f.name === '반려동물 동반'));
assert.equal(JSON.stringify(ld).match(/저렴|할인|최저가|특가|완치/), null);
console.log('약국 소개 페이지 검사 통과');
