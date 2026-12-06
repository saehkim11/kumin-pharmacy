-- 당근 광고 설정에 들어 있는 서울 6곳을 "기타"로 묶지 않고 지역명 그대로 저장한다. 2026-12-03 적용(마이그레이션 ad_performance_region_seoul).
-- 기존 값은 바뀌지 않고 허용 목록만 넓어진다. ad_experiments의 지역 검사는 그대로 둔다(실험 지역 선택에는 넣지 않는다).
alter table public.ad_performance drop constraint ad_performance_target_region_check;
alter table public.ad_performance add constraint ad_performance_target_region_check
  check (target_region = any (array['강동구','하남시','구리시','성남시','광주시','남양주시','양평군','송파구','강남구','성동구','중랑구','광진구','서초구','기타']));
