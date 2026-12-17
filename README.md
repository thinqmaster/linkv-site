# 링크 보이스 (Link-V) 홈페이지 · 웹 관리자

빌드 없는 정적 사이트(HTML/CSS/JS). npm·번들러 불필요.

| 파일 | 내용 |
|---|---|
| `index.html` | 랜딩 |
| `pricing.html` | 요금제 카드·좌석 계산기·기능 비교·신청 기록 |
| `guide.html` | 이용 가이드 |
| `login.html` | 카카오·구글 로그인(Supabase OAuth) |
| `admin.html` | 관리자(로그인 필요): 현장/권한 · 계약·출결·급여 · 육하원칙·종합보고서 · 플랜/좌석 · 단건 관리 |
| `privacy.html` | 개인정보처리방침 초안(운영사 항목은 자리표시) |
| `contract.html` | 근로계약 링크 안내(`?code=`) — 앱으로 열기 · 앱 없으면 설치 후 이어서 열기(로직 트리 F-W01, 계약 내용 없음) |
| `assets/plans.json` | 요금표 — `lib/services/plan_catalog.dart`와 **항상 같은 값**(바꿀 때 두 파일 함께 수정) |
| `assets/config.js` | Supabase URL·Publishable key·운영사 정보 |
| `assets/app.js` · `assets/style.css` | 스크립트·스타일 |

## 로컬 미리보기

프로젝트 루트에서:

```
python -m http.server 37812 --directory homepage
```

브라우저에서 http://127.0.0.1:37812/ 를 연다. (`file://`로 직접 열면 plans.json을 읽지 못한다.)

이 주소는 Supabase Redirect URLs에 `http://127.0.0.1:37812/**`로 등록되어 있어 로그인 후 `admin.html`로 돌아온다.
`localhost:37812`는 다른 출처로 취급되므로 반드시 `127.0.0.1`로 연다.

## 설정 (assets/config.js)

- `SUPABASE_PUBLISHABLE_KEY`: Supabase 대시보드 > Project Settings > API Keys의 **Publishable key(`sb_publishable_…`)**.
  비어 있으면 로그인·관리자 페이지가 '로그인 설정 필요'를 표시한다.
  **Secret key(`sb_secret_…`)·service_role 키는 절대 넣지 않는다** — 공개 파일이다(넣으면 페이지가 거부).
- `OPERATOR`: 상호·대표자·사업자등록번호 등. 비어 있는 항목은 하단에 '운영사 정보 등록 필요'로 표시된다. 확인된 실제 값만 넣는다.

## 공개 주소 (2026-12-18)

- https://thinqmaster.github.io/linkv-site/ — 공개 저장소 `thinqmaster/linkv-site`(GitHub Pages, main / root)에 이 폴더를 복사해 올린다.
- 이 폴더를 고치면 `D:\THINQMASTER-AX\project\linkv-site`에 복사 → 커밋 → push 해야 공개본이 바뀐다.

## 운영(상용) 호스팅

1. `homepage/` 폴더를 정적 호스팅(HTTPS)에 그대로 올린다(사이트 루트에 `index.html`이 오도록 — 로그인 복귀 주소가 `origin + /admin.html`).
2. Supabase 대시보드 > Authentication > URL Configuration > **Redirect URLs**에 운영 도메인을 추가한다. 예: `https://<운영 도메인>/**`
   (필요하면 Site URL도 운영 도메인으로).
3. Authentication > Providers에서 Kakao·Google이 켜져 있는지 확인한다.
   - 카카오: Supabase는 scopes와 무관하게 `account_email`을 항상 요청한다. 카카오 동의항목 account_email이 '권한 없음'이면 KOE205 →
     비즈 앱 전환 후 account_email을 '선택 동의'로 설정.
4. `config.js`의 Publishable key와 `OPERATOR` 정보를 채운다. `privacy.html`의 자리표시 항목을 법률 검토 후 확정한다.

## 서버 데이터

- 관리자 페이지는 `lv_sites`·`lv_companies`·`lv_members`·`lv_approvals`·`lv_contracts`·`lv_attendance`·`lv_plan_requests`
  (열: `id, site_id, company_id, payload jsonb, updated_at`)와 `tactical_logs`를 읽는다. 무엇이 보이는지는 서버 RLS가 결정한다.
- 테이블이 없으면 Postgres 오류 원문과 함께 '서버 스키마 적용 필요'를 표시한다. 승인/반려는 `lv_approvals.payload.status`를 갱신하며,
  0건 갱신(RLS 차단)도 실패로 표시한다.
- PG 결제는 미연동: 신청은 브라우저 localStorage에 기록하고, 로그인 상태면 `lv_plan_requests`에 insert를 시도한다(실패 시 사유 표시).
