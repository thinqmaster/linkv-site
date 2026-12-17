/*
 * 링크 보이스 (Link-V) 홈페이지 설정 — 이 파일만 고치면 된다.
 *
 * SUPABASE_PUBLISHABLE_KEY: Supabase 대시보드 > Project Settings > API Keys 의
 *   Publishable key(sb_publishable_… 로 시작)를 붙여 넣는다.
 *   절대 Secret key(sb_secret_…)나 service_role 키를 넣지 않는다 — 이 파일은 누구나 내려받는 공개 파일이다.
 *   비어 있으면 로그인·관리자 페이지는 '로그인 설정 필요'를 표시하고 동작하지 않는다.
 */
window.LINKV_CONFIG = {
  SUPABASE_URL: 'https://rojintzjilhevnxgdcbh.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_4LdbWmpe3OrTMjAEp9O9DA_1ISivOAO', // 공개 키(publishable) — 앱 .env와 같은 값

  // 운영사(법적 사업자) 정보 — 확인된 실제 값으로만 채운다. 비어 있는 동안 화면에 '운영사 정보 등록 필요'가 표시된다.
  OPERATOR: {
    companyName: '',        // 상호(법인명)
    representative: '',     // 대표자
    businessNumber: '',     // 사업자등록번호
    mailOrderNumber: '',    // 통신판매업 신고번호
    address: '',            // 사업장 주소
    email: '',              // 고객 문의 이메일
    phone: '',              // 고객센터 전화
    privacyOfficer: ''      // 개인정보 보호책임자(성명·연락처)
  }
};
