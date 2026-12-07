/* ══════════ access.js v1.0 — 접속 권한 공용 (2026-12-07, 교사 요청) ══════════
 * index 18.0 · teacher 8.0 · edit 11.0 · scoring 4.0 · ai 4.0 · qna 3.0 · report 2.0 이 함께 쓴다.
 * Firebase 를 직접 부르지 않는 순수 함수만 둔다 — 화면마다 Firestore 를 읽고 그 결과를 여기에 넘긴다.
 * (firestore.rules.txt 의 isMaster·isBaseTeacher·isTeacher·isEnrolled 와 같은 기준이어야 한다)
 *
 * ■ 교사 계정 — config/teachers
 *     emails : 교사 페이지에 들어올 수 있는 계정 전부(마스터 제외)   ← 「👥 계정 관리 › 👩‍🏫 교사 계정」
 *     full   : 그중 「전체 권한」(예전 기본 교사처럼 모든 학급) 계정
 *     byClass: 학급키 → 담당 교사 (참고용)
 *   마스터(MASTER_EMAIL)는 코드·규칙에 고정이고 항상 전체 권한이다. 예전 두 번째 고정 교사 계정은 v1.0 에서 뺐다.
 *
 * ■ 학년도 — 3월 1일 0시(한국 시간)에 바뀐다. 2월 마지막 날까지는 지난 학년도.
 *   학급(teacher_data/{uid}.classes[*].year)은 지금 학년도(current)·다음 학년도(next, 2월에 미리 등록)·
 *   지난 학년도(past, 보관만)로 나뉜다. 화면의 학급 목록·담당 범위는 current 만 쓴다 → 3월 1일에 저절로 「초기화」.
 *   학습 기록(records/{이메일})은 학년도와 무관하게 그대로 — 같은 아이디를 다시 등록하면 예전 기록이 그대로 이어진다.
 *
 * ■ 학생 접속 명단 — roster/{이메일} = { years:['2026','2027'], updatedAt }
 *   teacher 「🏫 학급 관리」에서 학생을 넣고 빼면 그 학생의 문서를 다시 계산해 쓴다(모든 교사 문서의 학급을 합쳐서).
 *   지금 학년도가 years 에 없으면 index·qna 에 못 들어온다(교사 계정은 예외).
 *   config/access = { builtAt, builtBy, enforce } — 처음 「접속 명단 다시 맞추기」가 끝까지 성공해야 생긴다.
 *   이 문서가 없거나 enforce:false 면 학생을 막지 않는다(배포 직후·비상시 안전장치).
 */
(function(){
  var MASTER_EMAIL = 'rapidwing@snu-g.ms.kr';
  var DOMAIN = '@snu-g.ms.kr';

  function lc(e){ return String(e == null ? '' : e).trim().toLowerCase(); }
  function uniq(a){ var s = {}, out = []; (a || []).forEach(function(x){ x = lc(x); if(x && !s[x]){ s[x] = 1; out.push(x); } }); return out; }

  /* 한국 시간 기준 학년도 (3월 1일 0시에 바뀐다) */
  function schoolYear(d){
    var k = new Date((d ? d.getTime() : Date.now()) + 9 * 3600 * 1000);   // UTC+9 를 UTC 게터로 읽는다
    var y = k.getUTCFullYear(), m = k.getUTCMonth() + 1;
    return m >= 3 ? y : y - 1;
  }
  function yearOf(cls){ return parseInt(String((cls && cls.year) || '').trim(), 10) || 0; }
  /* 'current' 지금 학년도 · 'next' 다음 학년도(미리 등록) · 'past' 지난 학년도(보관) */
  function classPhase(cls, d){
    var y = yearOf(cls), s = schoolYear(d);
    return y === s ? 'current' : (y > s ? 'next' : 'past');
  }
  function isCurrentClass(cls, d){ return classPhase(cls, d) === 'current'; }

  /* config/teachers 문서 → 교사 목록 { all:[마스터+계정], full:[마스터+전체 권한], accounts:[마스터 제외], fullAccounts:[마스터 제외] } */
  function teacherLists(cfg){
    cfg = cfg || {};
    var fullAccounts = uniq(cfg.full).filter(function(e){ return e !== MASTER_EMAIL; });
    var accounts = uniq((cfg.emails || []).concat(fullAccounts)).filter(function(e){ return e !== MASTER_EMAIL; });
    return {
      master: MASTER_EMAIL,
      all: [MASTER_EMAIL].concat(accounts),
      full: [MASTER_EMAIL].concat(fullAccounts),
      accounts: accounts,
      fullAccounts: fullAccounts
    };
  }
  /* 화면의 TEACHER_EMAILS·BASE_TEACHER_EMAILS 배열을 제자리에서 채운다 (const 배열이라 splice) */
  function applyTeacherLists(cfg, teacherArr, baseArr){
    var t = teacherLists(cfg);
    if(teacherArr) teacherArr.splice.apply(teacherArr, [0, teacherArr.length].concat(t.all));
    if(baseArr) baseArr.splice.apply(baseArr, [0, baseArr.length].concat(t.full));
    return t;
  }

  /* teacher_data 문서들의 data() 배열 → { 이메일: ['2026', ...] } (모든 학년도, 학생 명단만) */
  function rosterYearsFrom(docsData){
    var map = {};
    (docsData || []).forEach(function(data){
      var cl = (data && data.classes) || {};
      Object.keys(cl).forEach(function(k){
        var c = cl[k]; if(!c) return;
        var y = yearOf(c); if(!y) return;
        (c.students || []).forEach(function(e){
          e = lc(e); if(!e) return;
          var a = map[e] || (map[e] = []);
          if(a.indexOf(String(y)) < 0) a.push(String(y));
        });
      });
    });
    Object.keys(map).forEach(function(e){ map[e].sort(); });
    return map;
  }
  function sameYears(a, b){
    a = (a || []).map(String).sort(); b = (b || []).map(String).sort();
    return a.length === b.length && a.every(function(x, i){ return x === b[i]; });
  }
  /* roster/{이메일} 문서 data() → 지금 학년도에 등록돼 있나 */
  function enrolled(rosterData, d){
    var ys = (rosterData && rosterData.years) || [];
    return ys.map(String).indexOf(String(schoolYear(d))) >= 0;
  }
  /* config/access 문서 data() (없으면 null) → 학생 접속 제한이 켜져 있나 */
  function enforceOn(accessCfg){ return !!accessCfg && accessCfg.enforce !== false; }

  /* 명단에 없는 학생에게 보여 주는 전체 화면 안내 */
  function showBlocked(opts){
    opts = opts || {};
    hideBlocked();
    var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
    var y = schoolYear();
    var el = document.createElement('div');
    el.id = 'access-blocked';
    el.setAttribute('style', 'position:fixed;inset:0;z-index:2147483000;background:#f8fafc;display:flex;align-items:center;justify-content:center;padding:20px;font-family:inherit');
    el.innerHTML =
      '<div style="max-width:440px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:28px 24px;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.08)">' +
        '<div style="font-size:40px;margin-bottom:8px">🔒</div>' +
        '<div style="font-size:19px;font-weight:800;margin-bottom:10px;color:#0f172a">접속할 수 없는 계정입니다</div>' +
        '<div style="font-size:14px;line-height:1.7;color:#475569;margin-bottom:6px"><b>' + esc(opts.email || '') + '</b></div>' +
        '<div style="font-size:14px;line-height:1.7;color:#475569;margin-bottom:18px">이 계정은 <b>' + y + '학년도 학생 명단</b>에 등록되어 있지 않습니다.<br>학교 계정이 맞는지 확인하고, 맞다면 수학 선생님께 등록을 요청하세요.</div>' +
        '<button type="button" id="access-blocked-out" style="padding:10px 22px;border:none;border-radius:9px;background:#2563eb;color:#fff;font-size:15px;font-weight:700;cursor:pointer;font-family:inherit">다른 계정으로 로그인</button>' +
      '</div>';
    document.body.appendChild(el);
    var b = document.getElementById('access-blocked-out');
    if(b) b.onclick = function(){ try{ if(opts.onLogout) opts.onLogout(); }catch(e){} };
  }
  function hideBlocked(){ var el = document.getElementById('access-blocked'); if(el) el.remove(); }

  window.Access = {
    VERSION: '1.0',
    MASTER_EMAIL: MASTER_EMAIL,
    DOMAIN: DOMAIN,
    schoolYear: schoolYear,
    yearOf: yearOf,
    classPhase: classPhase,
    isCurrentClass: isCurrentClass,
    teacherLists: teacherLists,
    applyTeacherLists: applyTeacherLists,
    rosterYearsFrom: rosterYearsFrom,
    sameYears: sameYears,
    enrolled: enrolled,
    enforceOn: enforceOn,
    showBlocked: showBlocked,
    hideBlocked: hideBlocked
  };
})();
