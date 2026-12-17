/*
 * 링크 보이스 (Link-V) 홈페이지 스크립트 — 빌드 없음(정적 파일).
 *
 * 1) 요금 계산(순수 함수): assets/plans.json(= lib/services/plan_catalog.dart 확정표)만 읽는다.
 *    teamMonthly / businessTierFor / recommend / passFor 는 PlanCatalog의 같은 이름 함수와 같은 규칙이다.
 * 2) 화면: body[data-page] 별 초기화 (home·pricing·guide·login·admin·privacy).
 * 3) 로그인·관리자: supabase-js v2(공식 CDN). config.js에 Publishable Key가 없으면 '로그인 설정 필요'.
 *    서버 권한은 RLS가 결정한다 — 이 페이지는 받은 행을 그대로 보여 주고, 오류는 원문 그대로 표시한다.
 *    결제(PG)는 미연동: 신청 버튼은 신청 내역 기록만 한다(성공을 꾸며 내지 않는다).
 */
(function (root) {
  'use strict';

  // ── 요금 계산 (plan_catalog.dart와 같은 규칙) ──────────────────────────
  function won(n) {
    var s = String(Math.abs(Math.round(n)));
    var out = '';
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 === 0) out += ',';
      out += s[i];
    }
    return (n < 0 ? '-' : '') + out + '원';
  }

  /** 일반 팀 구독 월 요금. 2명 이하 0, 3~4명 기본, 5~200명 기본 + (인원-4)×1인 요금, 200명 초과 null. */
  function teamMonthly(plans, members) {
    var t = plans.team;
    if (members <= 0) return 0;
    if (members <= plans.free.maxMembers) return 0;
    if (members > t.maxMembers) return null;
    var extra = members > t.baseMembers ? members - t.baseMembers : 0;
    return t.baseMonthly + extra * t.perExtraMember;
  }

  /** 인원을 담는 가장 작은 비즈니스 구간. 1,000명 초과 null(별도 견적). */
  function businessTierFor(plans, members) {
    var tiers = plans.business.tiers;
    for (var i = 0; i < tiers.length; i++) {
      if (members <= tiers[i].maxMembers) return tiers[i];
    }
    return null;
  }

  /** 인원을 담는 가장 짧은(싼) 단건 패스. atLeastHours 지정 시 그 이상 기간. */
  function passFor(plans, members, atLeastHours) {
    for (var i = 0; i < plans.passes.length; i++) {
      var p = plans.passes[i];
      if (members <= p.maxMembers && (!atLeastHours || p.hours >= atLeastHours)) return p;
    }
    return null;
  }

  /** PlanCatalog.recommend 와 같은 규칙. */
  function recommend(plans, members, needsBusiness) {
    if (needsBusiness || members > plans.team.maxMembers) {
      var tier = businessTierFor(plans, members);
      return {
        kind: 'business', members: members, monthly: tier ? tier.monthly : null,
        label: tier ? '비즈니스 ' + tier.maxMembers + '명' : '비즈니스 (1,000명 초과 · 별도 견적)',
        detail: tier ? '최대 ' + tier.maxMembers + '명 · 계약·출결·급여·보고서 포함' : '별도 견적 문의'
      };
    }
    if (members <= plans.free.maxMembers) {
      return { kind: 'free', members: members, monthly: 0, label: '일반 무료', detail: '최대 ' + plans.free.maxMembers + '명' };
    }
    var extra = members > plans.team.baseMembers ? members - plans.team.baseMembers : 0;
    return {
      kind: 'team', members: members, monthly: teamMonthly(plans, members), label: '일반 팀 ' + members + '명',
      detail: extra === 0
        ? '기본 ' + plans.team.baseMembers + '명 ' + won(plans.team.baseMonthly)
        : won(plans.team.baseMonthly) + ' + ' + extra + '명 × ' + won(plans.team.perExtraMember)
    };
  }

  /** 단건 패스를 한 달에 몇 번 쓰면 팀 구독이 같거나 더 싸지는가. 팀 범위 밖이면 null. */
  function passBreakEven(plans, members, pass) {
    var team = teamMonthly(plans, members);
    if (team === null || !pass) return null;
    if (team === 0) return 1;
    return Math.ceil(team / pass.price);
  }

  /** 계산기 결과 한 덩어리. */
  function quote(plans, members, opts) {
    opts = opts || {};
    var n = Math.max(0, Math.floor(Number(members) || 0));
    var team = teamMonthly(plans, n);
    var tier = businessTierFor(plans, n);
    var pass = passFor(plans, n);
    var rec = recommend(plans, n, !!opts.needsBusiness);
    var cheaper = null;
    if (n <= plans.free.maxMembers && !opts.needsBusiness) cheaper = 'free';
    else if (team !== null && tier) cheaper = team <= tier.monthly ? 'team' : 'business';
    else if (team === null && tier) cheaper = 'business';
    var nudges = [];
    if (n > plans.free.maxMembers && n <= plans.team.maxMembers) {
      nudges.push('무료는 최대 ' + plans.free.maxMembers + '명입니다 — ' + n + '명이면 일반 팀 구독 월 ' + won(team) + ' (VAT 별도).');
    }
    if (n > plans.team.maxMembers) {
      nudges.push('팀 구독은 최대 ' + plans.team.maxMembers + '명입니다 — 비즈니스 플랜으로 전환하세요.');
    }
    if (n > plans.business.maxMembers) nudges.push(plans.business.overNote + ' 문의가 필요합니다.');
    if (opts.needsBusiness) {
      nudges.push('계약·출결·급여·종합보고서는 비즈니스 플랜 기능입니다 — ' + rec.label + (rec.monthly !== null ? ' 월 ' + won(rec.monthly) : '') + '.');
    }
    if (pass && opts.passUsesPerMonth > 0) {
      var spend = pass.price * opts.passUsesPerMonth;
      if (team !== null && team > 0 && spend >= team) {
        nudges.push(pass.label + ' 월 ' + opts.passUsesPerMonth + '회 = ' + won(spend) + ' → 일반 팀 구독 월 ' + won(team) + '이 더 유리합니다.');
      }
    }
    return {
      members: n, team: team, tier: tier, pass: pass, recommended: rec, cheaper: cheaper, nudges: nudges,
      breakEven: pass ? passBreakEven(plans, n, pass) : null
    };
  }

  var pricing = { won: won, teamMonthly: teamMonthly, businessTierFor: businessTierFor, passFor: passFor,
    recommend: recommend, passBreakEven: passBreakEven, quote: quote };

  if (typeof module !== 'undefined' && module.exports) { module.exports = pricing; return; }
  root.LinkVPricing = pricing;

  // ── 브라우저 공통 ────────────────────────────────────────────────────
  var doc = root.document;
  var CFG = root.LINKV_CONFIG || {};
  var LOCAL_REQ_KEY = 'linkv.plan_requests';

  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $all(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtDate(v) {
    if (!v) return '';
    var d = new Date(v);
    if (isNaN(d)) return String(v);
    var p = function (x) { return String(x).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function uuid() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }
  function notice(kind, html) { return '<div class="notice ' + kind + '" role="' + (kind === 'err' ? 'alert' : 'status') + '">' + html + '</div>'; }

  /** Postgres/PostgREST 오류를 원문 그대로 + 흔한 원인 한 줄. */
  function dbErrorHtml(err, table) {
    if (!err) return '';
    var code = err.code || '';
    var msg = err.message || String(err);
    var hint = '';
    if (code === '42P01' || code === 'PGRST205' || /does not exist|Could not find the table/i.test(msg)) {
      hint = '<strong>서버 스키마 적용 필요</strong> — ' + esc(table || '테이블') + '이(가) 서버에 없습니다. supabase/schema.sql을 적용하세요.';
    } else if (code === '42501' || /permission denied|row-level security/i.test(msg)) {
      hint = '<strong>권한 없음</strong> — 서버 권한(RLS/GRANT)이 이 작업을 허용하지 않습니다.';
    } else if (code === 'PGRST204' || code === '42703') {
      hint = '<strong>서버 스키마 불일치</strong> — 열이 없습니다. 최신 supabase/schema.sql을 적용하세요.';
    } else {
      hint = '<strong>서버 오류</strong>';
    }
    return notice('err', hint + '<pre>' + esc((code ? '[' + code + '] ' : '') + msg + (err.details ? '\n' + err.details : '') + (err.hint ? '\n' + err.hint : '')) + '</pre>');
  }

  function loadPlans() {
    return fetch('assets/plans.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function plansError(e) {
    return notice('err', '요금표(assets/plans.json)를 불러오지 못했습니다. 파일을 직접 열지 말고 로컬 서버(README 참고)로 열어 주세요.<pre>' + esc(e && e.message) + '</pre>');
  }

  // ── 하단: 운영사 정보 (모르는 값은 자리표시) ──
  function renderFooter() {
    var host = $('#site-footer-info');
    if (!host) return;
    var op = CFG.OPERATOR || {};
    var need = '<span class="placeholder">운영사 정보 등록 필요</span>';
    var rows = [
      ['상호', op.companyName], ['대표자', op.representative], ['사업자등록번호', op.businessNumber],
      ['통신판매업 신고', op.mailOrderNumber], ['주소', op.address], ['문의', [op.email, op.phone].filter(Boolean).join(' · ')],
      ['개인정보 보호책임자', op.privacyOfficer]
    ];
    host.innerHTML = '<dl>' + rows.map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd>' + (r[1] ? esc(r[1]) : need) + '</dd>';
    }).join('') + '</dl>';
  }

  // ── Supabase ──
  var _client = null;
  function supabaseState() {
    var key = (CFG.SUPABASE_PUBLISHABLE_KEY || '').trim();
    if (!CFG.SUPABASE_URL || !key) return { ok: false, reason: 'missing' };
    if (/^sb_secret_/.test(key) || /service_role/.test(key)) return { ok: false, reason: 'secret' };
    if (!root.supabase || !root.supabase.createClient) return { ok: false, reason: 'sdk' };
    return { ok: true };
  }
  function getClient() {
    if (_client) return _client;
    if (!supabaseState().ok) return null;
    _client = root.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_PUBLISHABLE_KEY.trim(), {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
    });
    return _client;
  }
  function setupNeededHtml() {
    var st = supabaseState();
    if (st.reason === 'secret') {
      return notice('err', '<strong>로그인 설정 오류</strong> — assets/config.js에 Secret 키가 들어 있습니다. 공개 파일이므로 즉시 지우고 Publishable key(sb_publishable_…)만 넣으세요. 노출된 Secret 키는 Supabase에서 재발급하세요.');
    }
    if (st.reason === 'sdk') {
      return notice('err', '<strong>로그인 설정 필요</strong> — supabase-js(CDN)를 불러오지 못했습니다. 네트워크 연결을 확인하세요.');
    }
    return notice('', '<strong>로그인 설정 필요</strong> — assets/config.js의 <code>SUPABASE_PUBLISHABLE_KEY</code>에 Publishable key(sb_publishable_…)를 넣으면 카카오·구글 로그인이 켜집니다.');
  }
  function displayName(user) {
    if (!user) return '';
    var m = user.user_metadata || {};
    return m.name || m.full_name || m.nickname || m.preferred_username || m.user_name || user.email || user.id;
  }
  function providerLabel(user) {
    var p = (user && user.app_metadata && user.app_metadata.provider) || '';
    return p === 'kakao' ? '카카오' : p === 'google' ? '구글' : p || '알 수 없음';
  }

  /** 로그인 오류 설명. KOE205 = 카카오 동의항목 account_email 권한 없음. */
  function describeAuthError(raw) {
    var msg = String(raw || '');
    if (/KOE205/i.test(msg) || /account_email/i.test(msg)) {
      return '<strong>카카오 로그인 오류 (KOE205)</strong> — 카카오 개발자 콘솔의 동의항목 <code>account_email</code>(카카오계정 이메일) 권한이 없어 발생합니다. '
        + 'Supabase는 카카오 로그인 때 scopes를 지정해도 <code>account_email</code>을 항상 요청합니다. '
        + '해결: 카카오 앱을 비즈 앱으로 전환(개인 개발자 비즈 앱 포함)하고 account_email 동의항목을 \'선택 동의\'로 설정하세요. Link-V는 이메일 제공을 필수로 요구하지 않습니다.';
    }
    if (/provider is not enabled|Unsupported provider/i.test(msg)) {
      return '<strong>로그인 공급자 비활성</strong> — Supabase 대시보드 Authentication &gt; Providers에서 해당 공급자를 켜야 합니다.';
    }
    if (/redirect/i.test(msg)) {
      return '<strong>복귀 주소 오류</strong> — 현재 주소(' + esc(root.location.origin) + '/**)를 Supabase Authentication &gt; URL Configuration &gt; Redirect URLs에 등록하세요.';
    }
    return '<strong>로그인 실패</strong>';
  }
  /** OAuth 복귀 주소에 실려 온 오류(?error=…&error_description=… 또는 #error=…). */
  function urlAuthError() {
    var params = new URLSearchParams(root.location.search);
    var hash = new URLSearchParams(root.location.hash.replace(/^#/, ''));
    var e = params.get('error') || hash.get('error');
    if (!e) return null;
    return [e, params.get('error_code') || hash.get('error_code'), params.get('error_description') || hash.get('error_description')]
      .filter(Boolean).join(' · ');
  }
  function authErrorHtml(raw) {
    return notice('err', describeAuthError(raw) + '<pre>' + esc(raw) + '</pre>');
  }

  // ── 플랜 신청 기록 (기기 localStorage + 로그인 시 서버 lv_plan_requests) ──
  function readLocalRequests() {
    try { return JSON.parse(root.localStorage.getItem(LOCAL_REQ_KEY) || '[]'); } catch (e) { return []; }
  }
  function writeLocalRequests(list) {
    try { root.localStorage.setItem(LOCAL_REQ_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }
  function buildRequest(plans, planId, members, note) {
    var n = Math.max(1, Math.floor(Number(members) || 0));
    var req = { id: uuid(), plan_id: planId, members: n, note: note || '', status: 'pending', requested_at: new Date().toISOString() };
    if (planId === 'team') { req.kind = 'team'; req.label = '일반 팀 구독 ' + n + '명'; req.amount = teamMonthly(plans, n); req.period = 'month'; }
    else if (planId === 'business') {
      var t = businessTierFor(plans, n);
      req.kind = 'business'; req.label = t ? '비즈니스 ' + t.maxMembers + '명' : '비즈니스 별도 견적'; req.amount = t ? t.monthly : null; req.period = 'month';
    } else {
      var p = plans.passes.filter(function (x) { return x.id === planId; })[0];
      if (!p) throw new Error('알 수 없는 플랜: ' + planId);
      req.kind = 'pass'; req.label = p.label; req.amount = p.price; req.period = 'once'; req.hours = p.hours; req.max_members = p.maxMembers;
      if (n > p.maxMembers) throw new Error(p.label + '는 최대 ' + p.maxMembers + '명입니다.');
    }
    if (req.kind === 'team' && req.amount === null) throw new Error('팀 구독은 최대 ' + plans.team.maxMembers + '명입니다 — 비즈니스를 선택하세요.');
    return req;
  }
  /** 결과: { local: bool, server: 'ok' | 'skipped' | {error} } — 서버 실패를 성공으로 꾸미지 않는다. */
  function submitRequest(req) {
    var list = readLocalRequests();
    list.unshift(Object.assign({}, req, { server: 'pending' }));
    var localOk = writeLocalRequests(list);
    var client = getClient();
    var finish = function (server) {
      var l = readLocalRequests();
      l.forEach(function (r) { if (r.id === req.id) r.server = server === 'ok' ? 'saved' : server === 'skipped' ? 'local_only' : 'failed'; });
      writeLocalRequests(l);
      return { local: localOk, server: server };
    };
    if (!client) return Promise.resolve(finish('skipped'));
    return client.auth.getSession().then(function (res) {
      var session = res.data && res.data.session;
      if (!session) return finish('skipped');
      var payload = Object.assign({}, req, { requested_by: displayName(session.user), user_id: session.user.id });
      return client.from('lv_plan_requests')
        .insert({ id: req.id, status: 'payment_pending', payload: payload }) // lv_plan_requests 열: id·user_id(기본 auth.uid())·status·payload·created_at
        .select('id')
        .then(function (r) {
          if (r.error) return finish({ error: r.error });
          if (!r.data || !r.data.length) return finish({ error: { message: '저장 0건 — 서버가 행을 돌려주지 않았습니다(RLS로 차단되었을 수 있음).' } });
          return finish('ok');
        });
    }).catch(function (e) { return finish({ error: { message: e && e.message ? e.message : String(e) } }); });
  }
  function submitResultHtml(res) {
    var parts = [];
    parts.push(res.local ? '이 기기에 신청 내역을 기록했습니다(결제 대기 · 청구 없음).' : '이 기기에 기록하지 못했습니다(브라우저 저장소 사용 불가).');
    if (res.server === 'ok') return notice('ok', parts.join(' ') + ' 서버(lv_plan_requests)에도 저장했습니다.');
    if (res.server === 'skipped') {
      return notice('info', parts.join(' ') + ' 서버에는 저장하지 않았습니다 — ' + (getClient() ? '<a href="login.html">로그인</a>하면 서버에도 기록됩니다.' : '로그인 설정 전입니다.'));
    }
    return notice('', parts.join(' ')) + dbErrorHtml(res.server.error, 'lv_plan_requests');
  }

  // ── 좌석 계산기 위젯 (요금제·관리자 공용) ──
  function mountCalculator(host, plans) {
    var id = 'calc' + Math.random().toString(36).slice(2, 7);
    host.innerHTML =
      '<form class="card" novalidate onsubmit="return false">' +
      '<div class="row">' +
      '<div><label for="' + id + '-n">인원(명)</label><input id="' + id + '-n" type="number" inputmode="numeric" min="1" max="5000" value="50"></div>' +
      '<div><label for="' + id + '-p">단건 패스 월 이용 횟수</label><input id="' + id + '-p" type="number" inputmode="numeric" min="0" max="31" value="0"></div>' +
      '</div>' +
      '<label class="checkline" for="' + id + '-b"><input id="' + id + '-b" type="checkbox">계약·출결·급여·종합보고서가 필요합니다</label>' +
      '</form><div class="calc-out" aria-live="polite"></div><div class="verdict" aria-live="polite"></div>';
    var nIn = $('#' + id + '-n', host), pIn = $('#' + id + '-p', host), bIn = $('#' + id + '-b', host);
    var out = $('.calc-out', host), verdict = $('.verdict', host);
    function update() {
      var q = quote(plans, nIn.value, { needsBusiness: bIn.checked, passUsesPerMonth: Number(pIn.value) || 0 });
      var n = q.members;
      var teamCard, bizCard, passCard;
      if (n <= plans.free.maxMembers) teamCard = '<div class="price">0원<small> / 월</small></div><p class="dim small">' + n + '명 — 일반 무료(최대 ' + plans.free.maxMembers + '명)</p>';
      else if (q.team === null) teamCard = '<div class="price">—</div><p class="dim small">팀 구독은 최대 ' + plans.team.maxMembers + '명</p>';
      else teamCard = '<div class="price">' + won(q.team) + '<small> / 월</small></div><p class="dim small">' + esc(recommend(plans, n).detail) + '</p>';
      bizCard = q.tier
        ? '<div class="price">' + won(q.tier.monthly) + '<small> / 월</small></div><p class="dim small">비즈니스 ' + q.tier.maxMembers + '명 구간 · 계약·출결·급여·보고서 포함</p>'
        : '<div class="price">별도 견적</div><p class="dim small">' + esc(plans.business.overNote) + '</p>';
      passCard = q.pass
        ? '<div class="price">' + won(q.pass.price) + '</div><p class="dim small">' + esc(q.pass.label) + '(최대 ' + q.pass.maxMembers + '명)' +
          (q.breakEven ? ' · 한 달에 ' + q.breakEven + '회 이상이면 팀 구독이 같거나 저렴' : '') + '</p>'
        : '<div class="price">—</div><p class="dim small">단건 패스는 최대 ' + plans.passes[plans.passes.length - 1].maxMembers + '명</p>';
      out.innerHTML =
        '<div class="card' + (q.cheaper === 'team' || q.cheaper === 'free' ? ' hl' : '') + '"><h3>일반 팀 구독</h3>' + teamCard + '</div>' +
        '<div class="card' + (q.cheaper === 'business' ? ' hl' : '') + '"><h3>비즈니스 구독</h3>' + bizCard + '</div>' +
        '<div class="card"><h3>여행용 단건</h3>' + passCard + '</div>';
      var lines = [];
      if (q.cheaper === 'free') lines.push(n + '명은 <strong>일반 무료</strong>로 충분합니다.');
      else if (q.cheaper === 'team') lines.push('기본 기능(무전·STT 채팅·관제 지도·육하원칙 보고서)만 쓰면 <strong>일반 팀 구독이 ' + won(q.tier.monthly - q.team) + ' 저렴</strong>합니다. 비즈니스는 전자근로계약·GPS 출퇴근·급여/세무 정산·은행 이체 엑셀·시간별 종합보고서·3계층 권한이 추가됩니다.');
      else if (q.cheaper === 'business' && q.team !== null) lines.push('<strong>비즈니스 구독이 ' + won(q.team - q.tier.monthly) + ' 저렴</strong>하고 계약·출결·급여 기능까지 포함됩니다.');
      else if (q.cheaper === 'business') lines.push(n + '명은 <strong>비즈니스 구독</strong> 범위입니다(팀 구독 최대 ' + plans.team.maxMembers + '명).');
      lines.push('추천: <strong>' + esc(q.recommended.label) + '</strong>' + (q.recommended.monthly !== null ? ' — 월 ' + won(q.recommended.monthly) : ' — 별도 견적') + ' (' + esc(plans.vatNote) + ')');
      verdict.innerHTML = notice('info', lines.join('<br>')) + q.nudges.map(function (t) { return notice('', esc(t)); }).join('');
    }
    [nIn, pIn, bIn].forEach(function (el) { el.addEventListener('input', update); el.addEventListener('change', update); });
    update();
  }

  // ── 신청 폼 위젯 ──
  function mountRequestForm(host, plans, onDone) {
    var id = 'req' + Math.random().toString(36).slice(2, 7);
    var opts = '<option value="team">일반 팀 구독(월)</option>' +
      plans.passes.map(function (p) { return '<option value="' + esc(p.id) + '">여행용 ' + esc(p.label) + ' (최대 ' + p.maxMembers + '명 · ' + won(p.price) + ')</option>'; }).join('') +
      '<option value="business">비즈니스 구독(월)</option>';
    host.innerHTML =
      '<form class="card" id="' + id + '">' +
      notice('', '<strong>PG 결제는 준비 중입니다.</strong> 신청 버튼은 신청 내역만 기록하며 청구·결제가 일어나지 않습니다.') +
      '<div class="row">' +
      '<div><label for="' + id + '-plan">플랜</label><select id="' + id + '-plan">' + opts + '</select></div>' +
      '<div><label for="' + id + '-n">인원(명)</label><input id="' + id + '-n" type="number" min="1" max="5000" value="4" required></div>' +
      '</div>' +
      '<label for="' + id + '-note">메모(선택 · 현장/용도)</label><input id="' + id + '-note" type="text" maxlength="200" autocomplete="off">' +
      '<div class="actions"><button class="btn primary" type="submit">신청 기록하기</button></div>' +
      '<div class="out" aria-live="polite"></div></form>';
    var form = $('#' + id, host), out = $('.out', form), btn = $('button[type=submit]', form);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (btn.disabled) return; // 실행 중 중복 실행 금지
      var req;
      try { req = buildRequest(plans, $('#' + id + '-plan').value, $('#' + id + '-n').value, $('#' + id + '-note').value.trim()); }
      catch (e) { out.innerHTML = notice('err', esc(e.message)); return; }
      btn.disabled = true; btn.textContent = '기록 중…';
      submitRequest(req).then(function (res) {
        out.innerHTML = '<p class="small">' + esc(req.label) + ' · ' + req.members + '명 · ' + (req.amount === null ? '별도 견적' : won(req.amount)) + ' (' + esc(plans.vatNote) + ')</p>' + submitResultHtml(res);
        if (onDone) onDone();
      }).finally(function () { btn.disabled = false; btn.textContent = '신청 기록하기'; });
    });
  }

  // ── 요금 카드 · 비교표 ──
  function planCardsHtml(plans) {
    var t = plans.team;
    var passRows = plans.passes.map(function (p) {
      return '<li>' + esc(p.label) + ' · ' + (p.hours % 24 === 0 && p.hours <= 72 ? p.hours + '시간' : (p.hours / 24) + '일') + ' · 최대 ' + p.maxMembers + '명 — <strong>' + won(p.price) + '</strong></li>';
    }).join('');
    var bizRows = plans.business.tiers.map(function (b) { return '<tr><td>' + b.maxMembers.toLocaleString('ko-KR') + '명</td><td class="num">' + won(b.monthly) + '</td></tr>'; }).join('');
    return '<div class="grid">' +
      '<article class="card"><span class="badge">B2C</span><h3>' + esc(plans.free.label) + '</h3><div class="price">0원<small> / 월</small></div><ul class="check"><li>최대 ' + plans.free.maxMembers + '명</li><li>가족·소그룹 무전 체험</li></ul></article>' +
      '<article class="card hl"><span class="badge blue">B2C · 추천</span><h3>' + esc(t.label) + '</h3><div class="price">' + won(t.baseMonthly) + '<small> / 월 · 기본 ' + t.baseMembers + '명</small></div>' +
      '<ul class="check"><li>' + (t.baseMembers + 1) + '~' + t.maxMembers + '명: 1명당 월 ' + won(t.perExtraMember) + ' 추가</li><li>무전 · STT 채팅 · 관제 지도 · 육하원칙 보고서</li></ul></article>' +
      '<article class="card"><span class="badge">B2C · 여행</span><h3>여행용 단건 패스</h3><ul class="check">' + passRows + '</ul><p class="dim small">한 번 결제, 기간 동안만 사용</p></article>' +
      '<article class="card"><span class="badge blue">B2B</span><h3>' + esc(plans.business.label) + '</h3><div class="table-scroll" style="border:0"><table style="min-width:0"><tbody>' + bizRows +
      '<tr><td>' + plans.business.maxMembers.toLocaleString('ko-KR') + '명 초과</td><td class="num">별도 견적</td></tr></tbody></table></div>' +
      '<ul class="check"><li>계약·출결·급여·종합보고서 풀팩</li></ul></article>' +
      '</div><p class="dim small">모든 금액 ' + esc(plans.vatNote) + ' · ' + esc(plans.paymentNote) + '</p>';
  }
  function compareTableHtml(plans) {
    var mark = function (v) { return v === true ? '<span class="yes" aria-label="포함">●</span>' : v === false ? '<span class="no" aria-label="미포함">✕</span>' : '<span class="dim" aria-label="앱 안내 기준">—</span>'; };
    return '<div class="table-scroll"><table><caption class="skip">플랜별 기능 비교</caption><thead><tr><th scope="col">기능</th><th scope="col" class="c">무료</th><th scope="col" class="c">팀</th><th scope="col" class="c">단건</th><th scope="col" class="c">비즈니스</th></tr></thead><tbody>' +
      plans.features.map(function (f) {
        return '<tr><th scope="row">' + esc(f.name) + '</th><td class="c">' + mark(f.free) + '</td><td class="c">' + mark(f.team) + '</td><td class="c">' + mark(f.pass) + '</td><td class="c">' + mark(f.business) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="dim small">' + esc(plans.featuresNote || '') + '</p>';
  }
  function exampleTableHtml(plans) {
    var ns = [2, 4, 50, 100, 200];
    return '<div class="table-scroll"><table><thead><tr><th scope="col">인원</th><th scope="col" class="num">일반 팀 구독(월)</th><th scope="col" class="num">비즈니스 구간(월)</th></tr></thead><tbody>' +
      ns.map(function (n) {
        var t = businessTierFor(plans, n);
        return '<tr><td>' + n + '명</td><td class="num">' + won(teamMonthly(plans, n)) + (n <= plans.free.maxMembers ? ' (무료)' : '') + '</td><td class="num">' + (t ? won(t.monthly) + ' (' + t.maxMembers + '명)' : '별도 견적') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ── 페이지: 홈 ──
  function initHome() {
    var host = $('#home-pricing');
    if (!host) return;
    loadPlans().then(function (plans) { host.innerHTML = planCardsHtml(plans); }).catch(function (e) { host.innerHTML = plansError(e); });
  }

  // ── 페이지: 요금제 ──
  function initPricing() {
    loadPlans().then(function (plans) {
      $('#plan-cards').innerHTML = planCardsHtml(plans);
      $('#plan-examples').innerHTML = exampleTableHtml(plans);
      $('#plan-compare').innerHTML = compareTableHtml(plans);
      mountCalculator($('#plan-calc'), plans);
      mountRequestForm($('#plan-request'), plans);
      var cfg = $('#plan-login-state');
      if (cfg) cfg.innerHTML = getClient() ? '' : setupNeededHtml().replace('카카오·구글 로그인이 켜집니다.', '로그인한 신청을 서버에도 기록할 수 있습니다. 지금은 이 기기에만 기록됩니다.');
    }).catch(function (e) { $('#plan-cards').innerHTML = plansError(e); });
  }

  // ── 페이지: 로그인 ──
  function initLogin() {
    var status = $('#login-status');
    var urlErr = urlAuthError();
    if (urlErr) status.innerHTML = authErrorHtml(urlErr);
    var client = getClient();
    var buttons = $all('[data-provider]');
    if (!client) {
      status.innerHTML += setupNeededHtml();
      buttons.forEach(function (b) { b.disabled = true; });
      return;
    }
    client.auth.getSession().then(function (res) {
      var s = res.data && res.data.session;
      if (res.error) status.innerHTML += authErrorHtml(res.error.message);
      if (s) {
        status.innerHTML += notice('ok', esc(displayName(s.user)) + '님(' + esc(providerLabel(s.user)) + ')으로 로그인되어 있습니다. <a href="admin.html">관리자 페이지로 이동</a> · <button class="btn small" type="button" id="logout-btn">로그아웃</button>');
        var lo = $('#logout-btn');
        if (lo) lo.addEventListener('click', function () { client.auth.signOut().then(function () { root.location.reload(); }); });
      }
    });
    buttons.forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled) return;
        buttons.forEach(function (x) { x.disabled = true; });
        var label = b.textContent;
        b.textContent = '이동 중…';
        // 카카오: scopes를 따로 지정하지 않는다(이메일 필수 요구 없음). account_email은 Supabase가 자체 요청 — KOE205 참고.
        client.auth.signInWithOAuth({ provider: b.getAttribute('data-provider'), options: { redirectTo: root.location.origin + '/admin.html' } })
          .then(function (res) {
            if (res.error) {
              status.innerHTML = authErrorHtml(res.error.message);
              buttons.forEach(function (x) { x.disabled = false; });
              b.textContent = label;
            }
          });
      });
    });
  }

  // ── 페이지: 관리자 ──
  var ROLE = { platform_admin: '플랫폼 운영', site_manager: '총괄 관리자', internal_admin: '내부 관리자', external_admin: '외부 관리자', member: '구성원' };
  var COMPANY_KIND = { platform: '플랫폼 운영사', prime: '원청 관리팀', subcontractor: '하도급 협력사' };
  var APPROVAL = { pending: '대기', approved: '승인', rejected: '반려' };
  var APPROVAL_KIND = { join: '방 입장', admin_grant: '관리자 권한 부여', contract: '근로계약', attendance: '출결 이상' };
  var LV_COLS = '*'; // 테이블마다 키 열이 달라(lv_sites엔 site_id 없음) 전체 열 — 행 범위는 서버 RLS가 정함

  function pl(row) { return (row && row.payload && typeof row.payload === 'object') ? row.payload : {}; }
  function table(rows, cols, empty) {
    if (!rows.length) return '<p class="dim">' + esc(empty || '표시할 행이 없습니다(없거나 서버 권한상 보이지 않음).') + '</p>';
    return '<div class="table-scroll"><table><thead><tr>' + cols.map(function (c) { return '<th scope="col"' + (c.num ? ' class="num"' : '') + '>' + esc(c.label) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr>' + cols.map(function (c) { return '<td' + (c.num ? ' class="num"' : '') + '>' + (c.html ? c.html(r) : esc(c.get(r))) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function statusBadge(code, labels) {
    var cls = code === 'approved' ? 'ok' : code === 'rejected' ? 'red' : 'warn';
    return '<span class="badge ' + cls + '">' + esc((labels || APPROVAL)[code] || code || '대기') + '</span>';
  }

  function initAdmin() {
    var gate = $('#admin-gate'), app = $('#admin-app');
    var urlErr = urlAuthError();
    if (urlErr) gate.innerHTML = authErrorHtml(urlErr) + '<p><a class="btn" href="login.html">로그인 다시 하기</a></p>';
    var client = getClient();
    if (!client) { gate.innerHTML += setupNeededHtml(); return; }
    client.auth.getSession().then(function (res) {
      var session = res.data && res.data.session;
      if (res.error) gate.innerHTML += authErrorHtml(res.error.message);
      if (!session) {
        gate.innerHTML += notice('info', '관리자 페이지는 로그인이 필요합니다. <a href="login.html">로그인하기</a>');
        return;
      }
      // 주소창에 남은 OAuth 파라미터 정리
      if (root.location.search.indexOf('code=') >= 0) root.history.replaceState(null, '', root.location.pathname);
      gate.innerHTML = '';
      app.hidden = false;
      startAdmin(client, session);
    });
  }

  function startAdmin(client, session) {
    var who = displayName(session.user);
    $('#admin-user').innerHTML = '<span>' + esc(who) + ' <span class="badge">' + esc(providerLabel(session.user)) + '</span></span>' +
      '<span class="dim small">표시되는 데이터 범위는 서버 권한(RLS)이 정합니다.</span>' +
      '<button class="btn small" type="button" id="admin-logout">로그아웃</button>';
    $('#admin-logout').addEventListener('click', function () { client.auth.signOut().then(function () { root.location.href = 'login.html'; }); });

    var loaders = {
      org: function (el) { loadOrg(client, el, who); },
      labor: function (el) { loadLabor(client, el); },
      reports: function (el) { loadReports(client, el); },
      plans: function (el) { loadPlansPanel(client, el); },
      passes: function (el) { loadPasses(client, el); }
    };
    var loaded = {};
    var tabs = $all('.tabs [role=tab]');
    function select(tab) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        $('#' + t.getAttribute('aria-controls')).hidden = !on;
      });
      var key = tab.getAttribute('data-key');
      if (!loaded[key]) { loaded[key] = true; loaders[key]($('#' + tab.getAttribute('aria-controls'))); }
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(t); });
      t.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        var nx = tabs[(i + d + tabs.length) % tabs.length]; nx.focus(); select(nx);
      });
    });
    var initial = tabs.filter(function (t) { return '#' + t.getAttribute('data-key') === root.location.hash; })[0] || tabs[0];
    select(initial);
  }

  function reloadButton(label) { return '<button class="btn small" type="button" data-reload>' + esc(label || '새로고침') + '</button>'; }
  function bindReload(el, fn) { var b = $('[data-reload]', el); if (b) b.addEventListener('click', fn); }

  // 현장/권한
  function loadOrg(client, el, who) {
    el.innerHTML = '<p class="dim">불러오는 중…</p>';
    var q = function (t) { return client.from(t).select(LV_COLS).order('updated_at', { ascending: false }).limit(500); };
    Promise.all([q('lv_sites'), q('lv_companies'), q('lv_members'), q('lv_approvals')]).then(function (r) {
      var sites = r[0], comps = r[1], mems = r[2], apps = r[3];
      var html = '<div class="userbar"><h2>현장/권한</h2>' + reloadButton() + '</div>';
      html += '<h3>승인 요청</h3>' + (apps.error ? dbErrorHtml(apps.error, 'lv_approvals') : table(apps.data, [
        { label: '종류', get: function (x) { var k = pl(x).kind; return APPROVAL_KIND[k] || k || ''; } },
        { label: '내용', get: function (x) { return [pl(x).title, pl(x).detail].filter(Boolean).join(' — '); } },
        { label: '대상', get: function (x) { return pl(x).member_id || ''; } },
        { label: '요청 시각', get: function (x) { return fmtDate(pl(x).requested_at); } },
        { label: '상태', html: function (x) { return statusBadge(pl(x).status) + (pl(x).decided_by ? '<div class="dim small">' + esc(pl(x).decided_by) + ' · ' + esc(fmtDate(pl(x).decided_at)) + '</div>' : ''); } },
        { label: '처리', html: function (x) {
          if ((pl(x).status || 'pending') !== 'pending') return '';
          return '<button class="btn small primary" type="button" data-approve="' + esc(x.id) + '">승인</button> <button class="btn small danger" type="button" data-reject="' + esc(x.id) + '">반려</button>';
        } }
      ], '승인 요청이 없습니다.')) + '<div id="approval-out" aria-live="polite"></div>';
      html += '<h3>현장</h3>' + (sites.error ? dbErrorHtml(sites.error, 'lv_sites') : table(sites.data, [
        { label: '현장', get: function (x) { return pl(x).name || x.id; } },
        { label: '주소', get: function (x) { return pl(x).address || ''; } },
        { label: '출퇴근 반경', get: function (x) { return pl(x).radius_m ? pl(x).radius_m + 'm' : ''; } },
        { label: '갱신', get: function (x) { return fmtDate(x.updated_at); } }
      ]));
      html += '<h3>업체</h3>' + (comps.error ? dbErrorHtml(comps.error, 'lv_companies') : table(comps.data, [
        { label: '업체', get: function (x) { return pl(x).name || x.id; } },
        { label: '구분', get: function (x) { return COMPANY_KIND[pl(x).kind] || pl(x).kind || ''; } },
        { label: '현장', get: function (x) { return x.site_id || ''; } },
        { label: '갱신', get: function (x) { return fmtDate(x.updated_at); } }
      ]));
      html += '<h3>구성원</h3>' + (mems.error ? dbErrorHtml(mems.error, 'lv_members') : table(mems.data, [
        { label: '이름', get: function (x) { return pl(x).name || x.id; } },
        { label: '역할', get: function (x) { return ROLE[pl(x).role] || pl(x).role || ''; } },
        { label: '직종', get: function (x) { return pl(x).job_title || ''; } },
        { label: '업체', get: function (x) { return x.company_id || ''; } },
        { label: '승인', html: function (x) { return statusBadge(pl(x).approval); } }
      ]));
      el.innerHTML = html;
      bindReload(el, function () { loadOrg(client, el, who); });
      var rows = apps.data || [];
      $all('[data-approve],[data-reject]', el).forEach(function (b) {
        b.addEventListener('click', function () {
          var approve = b.hasAttribute('data-approve');
          var id = b.getAttribute(approve ? 'data-approve' : 'data-reject');
          var row = rows.filter(function (x) { return x.id === id; })[0];
          if (!row) return;
          var btns = $all('[data-approve="' + id + '"],[data-reject="' + id + '"]', el);
          btns.forEach(function (x) { x.disabled = true; });
          var now = new Date().toISOString();
          var payload = Object.assign({}, pl(row), { status: approve ? 'approved' : 'rejected', decided_by: who, decided_at: now });
          var status = approve ? 'approved' : 'rejected';
          // status 열(RLS·앱 판정 기준)과 payload를 함께 갱신한다
          client.from('lv_approvals').update({ status: status, payload: payload, updated_at: now }).eq('id', id).select('id').then(function (res) {
            var out = $('#approval-out', el);
            if (res.error) { out.innerHTML = dbErrorHtml(res.error, 'lv_approvals'); btns.forEach(function (x) { x.disabled = false; }); return; }
            if (!res.data || !res.data.length) {
              out.innerHTML = notice('err', '<strong>변경 0건</strong> — 서버 권한(RLS)이 이 요청의 처리를 허용하지 않았습니다.');
              btns.forEach(function (x) { x.disabled = false; }); return;
            }
            // 방 입장 요청이면 구성원 승인 상태도 반영 (앱의 WorkforceStore.decide와 같은 후속 처리)
            if (row.kind !== 'join') { loadOrg(client, el, who); return; }
            client.from('lv_members').select('id,payload').eq('id', row.member_id).then(function (m) {
              if (m.error || !m.data || !m.data.length) {
                out.innerHTML = dbErrorHtml(m.error || { message: '구성원 행을 읽을 수 없음' }, 'lv_members'); return;
              }
              var mp = Object.assign({}, pl(m.data[0]), { approval: status });
              client.from('lv_members').update({ approval: status, payload: mp, updated_at: now }).eq('id', row.member_id).select('id').then(function (u) {
                if (u.error) { out.innerHTML = dbErrorHtml(u.error, 'lv_members'); return; }
                loadOrg(client, el, who);
              });
            });
          });
        });
      });
    });
  }

  // 계약·출결·급여
  function loadLabor(client, el) {
    el.innerHTML = '<p class="dim">불러오는 중…</p>';
    Promise.all([
      client.from('lv_contracts').select(LV_COLS).limit(1000),
      client.from('lv_attendance').select(LV_COLS).order('updated_at', { ascending: false }).limit(500)
    ]).then(function (r) {
      var c = r[0], a = r[1];
      var html = '<div class="userbar"><h2>계약·출결·급여</h2>' + reloadButton() + '</div>';
      html += notice('info', '급여 계산·은행 이체 엑셀은 앱 관리자 화면에서 생성합니다. 이 페이지는 계약 현황과 출결 대기 목록만 보여 줍니다.');
      html += '<h3>전자근로계약 상태별 건수</h3>';
      if (c.error) html += dbErrorHtml(c.error, 'lv_contracts');
      else {
        var counts = {};
        c.data.forEach(function (x) { var s = pl(x).status || '(상태 없음)'; counts[s] = (counts[s] || 0) + 1; });
        var keys = Object.keys(counts);
        html += keys.length ? '<div class="grid">' + keys.map(function (k) { return '<div class="card"><div class="dim small">' + esc(k) + '</div><div class="stat">' + counts[k] + '건</div></div>'; }).join('') + '</div>'
          : '<p class="dim">계약이 없습니다(없거나 서버 권한상 보이지 않음).</p>';
      }
      html += '<h3>출결 확인 대기</h3>';
      if (a.error) html += dbErrorHtml(a.error, 'lv_attendance');
      else {
        var pending = a.data.filter(function (x) { var p = pl(x); return (p.status || p.approval) === 'pending'; });
        html += table(pending, [
          { label: '구성원', get: function (x) { return pl(x).member_name || pl(x).member_id || ''; } },
          { label: '날짜', get: function (x) { return pl(x).date || ''; } },
          { label: '근무(분)', num: true, get: function (x) { return pl(x).worked_minutes == null ? '' : pl(x).worked_minutes; } },
          { label: '사유', get: function (x) { return pl(x).note || pl(x).reason || ''; } },
          { label: '갱신', get: function (x) { return fmtDate(x.updated_at); } }
        ], '확인 대기 중인 출결이 없습니다.');
      }
      el.innerHTML = html;
      bindReload(el, function () { loadLabor(client, el); });
    });
  }

  // 육하원칙·종합보고서
  function loadReports(client, el) {
    el.innerHTML = '<div class="userbar"><h2>육하원칙·종합보고서</h2></div>' +
      '<form class="card" id="rep-form"><div class="row">' +
      '<div><label for="rep-k">키워드</label><input id="rep-k" type="search" placeholder="예: 부상, 3루, 화재"></div>' +
      '<div><label for="rep-from">시작일</label><input id="rep-from" type="date"></div>' +
      '<div><label for="rep-to">종료일</label><input id="rep-to" type="date"></div>' +
      '</div><div class="actions"><button class="btn primary" type="submit">검색</button><button class="btn" type="button" id="rep-md" disabled>마크다운 내려받기</button></div></form>' +
      '<div id="rep-out" aria-live="polite"></div>';
    var form = $('#rep-form', el), out = $('#rep-out', el), md = $('#rep-md', el);
    var last = null;
    function run() {
      var k = $('#rep-k', el).value.trim().replace(/[,()*%\\]/g, ' ').trim();
      var from = $('#rep-from', el).value, to = $('#rep-to', el).value;
      out.innerHTML = '<p class="dim">검색 중…</p>';
      var q = client.from('tactical_logs').select('*').order('created_at', { ascending: true }).limit(1000);
      if (k) q = q.or(['raw_transcript', 'who_summary', 'where_summary', 'what_summary', 'how_summary', 'why_summary', 'operator_name', 'sector', 'category_tag']
        .map(function (c) { return c + '.ilike.*' + k + '*'; }).join(','));
      if (from) q = q.gte('created_at', new Date(from + 'T00:00:00').toISOString());
      if (to) { var d = new Date(to + 'T00:00:00'); d.setDate(d.getDate() + 1); q = q.lt('created_at', d.toISOString()); }
      q.then(function (res) {
        if (res.error) { out.innerHTML = dbErrorHtml(res.error, 'tactical_logs'); md.disabled = true; return; }
        var threads = groupThreads(res.data);
        last = { threads: threads, keyword: k, from: from, to: to };
        md.disabled = !threads.length;
        out.innerHTML = '<p class="dim small">보고 ' + res.data.length + '건 · 상황 ' + threads.length + '건' + (res.data.length >= 1000 ? ' (최대 1,000건까지 표시 — 조건을 좁히세요)' : '') + '</p>' +
          (threads.length ? threads.slice().reverse().map(threadHtml).join('') : '<p class="dim">조건에 맞는 보고가 없습니다(없거나 서버 권한상 보이지 않음).</p>');
      });
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); run(); });
    md.addEventListener('click', function () {
      if (!last) return;
      var blob = new Blob([threadsMarkdown(last)], { type: 'text/markdown;charset=utf-8' });
      var a = doc.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'linkv_report_' + new Date().toISOString().slice(0, 10) + '.md';
      doc.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
    run();
  }
  /** parent_id로 상황 건 묶기: 최초 보고 + 시간순 추가 보고. 부모가 결과 밖이면 그 추가 보고로 건을 연다. */
  function groupThreads(rows) {
    var byId = {}, threads = [], map = {};
    rows.forEach(function (r) { byId[r.id] = r; });
    rows.forEach(function (r) {
      if (r.parent_id && byId[r.parent_id]) return;
      var t = { root: r, follows: [], orphan: !!r.parent_id };
      map[r.id] = t; threads.push(t);
    });
    rows.forEach(function (r) {
      if (r.parent_id && byId[r.parent_id]) {
        var p = r.parent_id;
        while (!map[p] && byId[p] && byId[p].parent_id && byId[byId[p].parent_id]) p = byId[p].parent_id;
        (map[p] || map[r.parent_id] || { follows: [] }).follows.push(r);
      }
    });
    return threads;
  }
  function field(label, v) { return v ? '<dt>' + esc(label) + '</dt><dd>' + esc(v) + '</dd>' : ''; }
  function threadHtml(t) {
    var r = t.root, open = (r.status || 'open') !== 'resolved';
    var emojis = Array.isArray(r.emojis) ? r.emojis.join(' ') : '';
    return '<article class="thread' + (open ? ' open' : '') + '"><div class="userbar"><strong>' + esc(emojis + ' ' + (r.what_summary || r.raw_transcript || '(내용 없음)')) + '</strong>' +
      (open ? '<span class="badge red">진행 중</span>' : '<span class="badge ok">조치 완료</span>') + '</div>' +
      (t.orphan ? '<p class="dim small">최초 보고는 검색 범위 밖입니다(추가 보고부터 표시).</p>' : '') +
      '<dl class="kv">' + field('누가', r.who_summary || r.operator_name) + field('언제', fmtDate(r.created_at)) + field('어디서', [r.where_summary, r.sector].filter(Boolean).join(' · ')) +
      field('무엇을', r.what_summary) + field('어떻게', r.how_summary) + field('왜', r.why_summary) + field('긴급도', r.urgency) + field('분류', r.category_tag) +
      field('조치 필요', r.action_required) + field('원문', r.raw_transcript) + (r.resolved_at ? field('조치 완료', fmtDate(r.resolved_at) + (r.resolved_by ? ' · ' + r.resolved_by : '')) : '') + '</dl>' +
      t.follows.map(function (f) { return '<div class="follow"><span class="dim small">' + esc(fmtDate(f.created_at)) + ' · ' + esc(f.operator_name || '') + '</span><br>' + esc(f.raw_transcript || f.what_summary || '') + '</div>'; }).join('') +
      '</article>';
  }
  function threadsMarkdown(s) {
    var L = ['# 링크 보이스 (Link-V) 육하원칙 종합보고서', '',
      '- 작성: ' + fmtDate(new Date()),
      '- 조건: 키워드 ' + (s.keyword || '없음') + ' · 기간 ' + (s.from || '처음') + ' ~ ' + (s.to || '현재'),
      '- 상황 ' + s.threads.length + '건', ''];
    s.threads.forEach(function (t, i) {
      var r = t.root;
      L.push('## ' + (i + 1) + '. [' + ((r.status || 'open') === 'resolved' ? '조치 완료' : '진행 중') + '] ' + fmtDate(r.created_at) + ' · ' + (r.what_summary || r.raw_transcript || '(내용 없음)'));
      [['누가', r.who_summary || r.operator_name], ['어디서', [r.where_summary, r.sector].filter(Boolean).join(' · ')], ['무엇을', r.what_summary],
        ['어떻게', r.how_summary], ['왜', r.why_summary], ['긴급도', r.urgency], ['조치 필요', r.action_required], ['원문', r.raw_transcript],
        ['조치 완료', r.resolved_at ? fmtDate(r.resolved_at) + (r.resolved_by ? ' · ' + r.resolved_by : '') : '']]
        .forEach(function (p) { if (p[1]) L.push('- ' + p[0] + ': ' + String(p[1]).replace(/\n/g, ' ')); });
      if (t.follows.length) {
        L.push('', '### 추가 보고');
        t.follows.forEach(function (f) { L.push('- ' + fmtDate(f.created_at) + ' · ' + (f.operator_name || '') + ': ' + String(f.raw_transcript || f.what_summary || '').replace(/\n/g, ' ')); });
      }
      L.push('');
    });
    return L.join('\n');
  }

  // 플랜/좌석
  function loadPlansPanel(client, el) {
    el.innerHTML = '<h2>플랜/좌석</h2><h3>좌석 계산기</h3><div id="adm-calc"></div><h3>신청 기록</h3><div id="adm-req"></div>' +
      '<div class="userbar"><h3>서버 신청 내역 (lv_plan_requests)</h3>' + reloadButton() + '</div><div id="adm-req-list"></div><h3>이 기기 신청 내역</h3><div id="adm-local-list"></div>';
    var listServer = function () {
      var host = $('#adm-req-list', el);
      host.innerHTML = '<p class="dim">불러오는 중…</p>';
      client.from('lv_plan_requests').select('id,status,payload,created_at').order('created_at', { ascending: false }).limit(300).then(function (res) {
        host.innerHTML = res.error ? dbErrorHtml(res.error, 'lv_plan_requests') : requestTable(res.data.map(function (x) { return Object.assign({ id: x.id }, pl(x)); }));
      });
      $('#adm-local-list', el).innerHTML = requestTable(readLocalRequests());
    };
    loadPlans().then(function (plans) {
      mountCalculator($('#adm-calc', el), plans);
      mountRequestForm($('#adm-req', el), plans, listServer);
    }).catch(function (e) { $('#adm-calc', el).innerHTML = plansError(e); });
    bindReload(el, listServer);
    listServer();
  }
  function requestTable(list) {
    return table(list, [
      { label: '신청 시각', get: function (r) { return fmtDate(r.requested_at); } },
      { label: '플랜', get: function (r) { return r.label || r.plan_id || ''; } },
      { label: '인원', num: true, get: function (r) { return r.members || ''; } },
      { label: '금액(VAT 별도)', num: true, get: function (r) { return r.amount == null ? '별도 견적' : won(r.amount); } },
      { label: '상태', get: function (r) { return r.status === 'pending' || !r.status ? '결제 대기' : r.status; } },
      { label: '신청자/저장', get: function (r) { return r.requested_by || (r.server === 'saved' ? '서버 저장됨' : r.server === 'failed' ? '서버 저장 실패' : r.server === 'local_only' ? '이 기기만' : ''); } },
      { label: '메모', get: function (r) { return r.note || ''; } }
    ], '신청 내역이 없습니다.');
  }

  // 단건 관리: 시작 시각 + 기간으로 상태 계산
  function passStatus(r, now) {
    var start = r.started_at || r.start_at;
    if (!start) return { code: 'waiting', label: '결제 대기' };
    var s = new Date(start).getTime(), end = s + (Number(r.hours) || 0) * 3600e3;
    if (isNaN(s)) return { code: 'waiting', label: '결제 대기' };
    if (now < s) return { code: 'waiting', label: '결제 대기(시작 전)', end: end };
    if (now < end) return { code: 'active', label: '사용 중', end: end };
    return { code: 'expired', label: '만료', end: end };
  }
  function loadPasses(client, el) {
    el.innerHTML = '<div class="userbar"><h2>단건 관리</h2>' + reloadButton() + '</div>' +
      notice('info', '상태는 사용 시작 시각 + 패스 기간으로 계산합니다. 결제(PG)가 연동되기 전에는 시작 시각이 없으므로 모두 \'결제 대기\'입니다.') + '<div id="pass-out"><p class="dim">불러오는 중…</p></div>';
    bindReload(el, function () { loadPasses(client, el); });
    var local = readLocalRequests().filter(function (r) { return r.kind === 'pass'; }).map(function (r) { return Object.assign({ source: '이 기기' }, r); });
    client.from('lv_plan_requests').select('id,status,payload,created_at').order('created_at', { ascending: false }).limit(300).then(function (res) {
      var html = '';
      var server = [];
      if (res.error) html += dbErrorHtml(res.error, 'lv_plan_requests');
      else server = res.data.map(function (x) { return Object.assign({ id: x.id, source: '서버' }, pl(x)); }).filter(function (r) { return r.kind === 'pass'; });
      var seen = {};
      var all = server.concat(local).filter(function (r) { if (seen[r.id]) return false; seen[r.id] = true; return true; });
      var now = Date.now();
      html += table(all, [
        { label: '패스', get: function (r) { return r.label || r.plan_id; } },
        { label: '인원', num: true, get: function (r) { return r.members; } },
        { label: '금액', num: true, get: function (r) { return r.amount == null ? '' : won(r.amount); } },
        { label: '신청', get: function (r) { return fmtDate(r.requested_at); } },
        { label: '시작', get: function (r) { return fmtDate(r.started_at || r.start_at) || '—'; } },
        { label: '상태', html: function (r) {
          var s = passStatus(r, now);
          var cls = s.code === 'active' ? 'ok' : s.code === 'expired' ? '' : 'warn';
          return '<span class="badge ' + cls + '">' + esc(s.label) + '</span>' + (s.end && s.code === 'active' ? '<div class="dim small">~' + esc(fmtDate(s.end)) + '</div>' : '');
        } },
        { label: '출처', get: function (r) { return r.source; } }
      ], '단건 패스 신청이 없습니다.');
      $('#pass-out', el).innerHTML = html;
    });
  }

  // ── 화면 모드 (앱과 같은 3단계: 시스템 기본 → 블랙 → 화이트, localStorage 'linkv.theme_mode') ──
  var THEME_LABEL = { system: '시스템 기본', dark: '블랙 모드', light: '화이트 모드' };
  var THEME_NEXT = { system: 'dark', dark: 'light', light: 'system' };
  function currentTheme() {
    var t = doc.documentElement.getAttribute('data-theme');
    return THEME_LABEL[t] ? t : 'dark';
  }
  function applyTheme(t) {
    doc.documentElement.setAttribute('data-theme', t);
    try { root.localStorage.setItem('linkv.theme_mode', t); } catch (e) { /* 저장 불가(사생활 모드) → 이번 방문만 */ }
  }
  function mountThemeToggle() {
    var nav = doc.querySelector('.nav');
    if (!nav || doc.getElementById('theme-toggle')) return;
    var b = doc.createElement('button');
    b.type = 'button';
    b.id = 'theme-toggle';
    b.className = 'btn theme-toggle';
    var sync = function () {
      var t = currentTheme();
      b.textContent = '화면: ' + THEME_LABEL[t];
      b.setAttribute('aria-label', '화면 모드 ' + THEME_LABEL[t] + ' (누르면 ' + THEME_LABEL[THEME_NEXT[t]] + ')');
    };
    b.addEventListener('click', function () { applyTheme(THEME_NEXT[currentTheme()]); sync(); });
    sync();
    nav.appendChild(b);
  }

  // ── 시작 ──
  function boot() {
    mountThemeToggle();
    renderFooter();
    var page = doc.body.getAttribute('data-page');
    var init = { home: initHome, pricing: initPricing, login: initLogin, admin: initAdmin }[page];
    if (init) init();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof window !== 'undefined' ? window : globalThis);
