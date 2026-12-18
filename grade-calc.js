/* grade-calc.js v1.0 (2026-12-18) — 📒 성적의 순수 계산(Firebase·화면과 무관)
   grades.html(성적 화면)과 ai.html(세특 작성칸 옆의 성적·관찰기록)이 같이 읽는다 — 계산 규칙은 여기 한 곳에만 둔다.
   검증: 점검/검증_성적.js · 점검/검증_관찰기록.js */
window.GradeCalc = (function(){
  var EPS = 1e-9;
  var DEF_CUT = { A:90, B:80, C:70, D:60 };
  var MIN_AVG_N = 5;   // 평균을 낸 학생이 이보다 적으면 평균을 알리지 않는다(몇 명뿐이면 남의 점수를 짐작할 수 있다)

  function num(v){ return typeof v === 'number' && isFinite(v); }
  function r2(x){ return Math.round((x + (x >= 0 ? EPS : -EPS)) * 100) / 100; }
  function r1(x){ return Math.round((x + (x >= 0 ? EPS : -EPS)) * 10) / 10; }
  /* 화면 표시용 숫자: 소수 d 자리까지(기본 2), 끝의 0 은 뺀다. 숫자가 아니면 '' */
  function fmt(x, d){
    if(!num(x)) return '';
    var p = Math.pow(10, d == null ? 2 : d);
    return String(Math.round((x + (x >= 0 ? EPS : -EPS)) * p) / p);
  }
  function bookId(y, g, s){ return y + '-' + g + '-' + s; }
  function bookLabel(y, g, s){ return y + '학년도 ' + g + '학년 ' + s + '학기'; }
  /* 지금 학기 — 한국 시간 3~8월 1학기, 9~2월 2학기 */
  function defaultSem(d){
    var k = new Date((d ? d.getTime() : Date.now()) + 9 * 3600 * 1000);
    var m = k.getUTCMonth() + 1;
    return (m >= 3 && m <= 8) ? 1 : 2;
  }
  function sid(email){ return String(email || '').split('@')[0]; }
  function sortEmails(list){
    return (list || []).slice().sort(function(a, b){ return sid(a).localeCompare(sid(b), 'ko', { numeric:true }); });
  }
  function uid(p){ return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function kindLabel(k){ return k === 'exam' ? '지필평가' : '수행평가'; }

  /* 점수 칸 글 → { kind:'empty'|'num'|'abs'|'bad', value, msg } (전각 숫자 허용, '결시'·'결' 은 결시) */
  function parseCell(s, max){
    s = String(s == null ? '' : s).replace(/[０-９．]/g, function(c){ return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).trim();
    if(s === '') return { kind:'empty' };
    if(/^(결시|결|absent|abs)$/i.test(s)) return { kind:'abs' };
    s = s.replace(/\s*점$/, '');
    if(!/^\d+(\.\d+)?$/.test(s) && !/^\.\d+$/.test(s)){
      return { kind:'bad', msg: /^-/.test(s) ? '0점보다 작을 수 없습니다' : '숫자가 아닙니다' };
    }
    var v = parseFloat(s);
    if(Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) return { kind:'bad', msg:'소수 둘째 자리까지만 쓸 수 있습니다' };
    if(max != null && num(Number(max)) && v > Number(max) + EPS) return { kind:'bad', msg:'만점(' + fmt(Number(max)) + '점)보다 큽니다' };
    return { kind:'num', value: r2(v) };
  }

  function itemsMax(a){ return r2((a.items || []).reduce(function(s, it){ return s + (Number(it.max) || 0); }, 0)); }
  /* 한 학생의 한 평가 기록 rec = { 문항ID: 점수, _abs: true } → 상태
     complete: 모든 문항에 점수 · absent: 결시 표시(점수가 다 있으면 = 인정점)
     forAvg: 평균에 넣는 학생(다 입력했고 결시 아님) · publishable: 공개할 수 있음(다 입력 또는 결시) */
  function rowState(a, rec){
    rec = rec || {};
    var items = a.items || [], filled = 0, total = 0;
    items.forEach(function(it){ var v = rec[it.id]; if(num(v)){ filled++; total += v; } });
    var absent = !!rec._abs;
    var complete = items.length > 0 && filled === items.length;
    return {
      absent: absent, filled: filled, complete: complete, total: r2(total), max: itemsMax(a),
      empty: filled === 0 && !absent,
      forAvg: complete && !absent,
      publishable: complete || absent
    };
  }
  function mean(xs){ return xs.length ? xs.reduce(function(s, x){ return s + x; }, 0) / xs.length : null; }
  function avgOf(a, recs){
    var xs = [];
    (recs || []).forEach(function(rec){ var st = rowState(a, rec); if(st.forAvg) xs.push(st.total); });
    return { avg: mean(xs), n: xs.length };
  }
  /* 평균을 알려도 되는 값 (학생 수가 적으면 null) */
  function shownAvg(r){ return (r && r.n >= MIN_AVG_N && num(r.avg)) ? r1(r.avg) : null; }

  function weightSum(book){ return r2(((book && book.assessments) || []).reduce(function(s, a){ return s + (Number(a.weight) || 0); }, 0)); }
  /* 환산 총점 — get(평가) 가 { complete, total, max } 를 돌려준다(교사: rowState, 학생: 공개된 점수)
     score: 반영비율 × 점수/만점 의 합 · used: 그중 점수가 있는 평가의 반영비율 합
     done: 반영비율 합이 100 이고 반영하는 평가가 모두 있음 → 이때만 성취도를 낸다 */
  function weighted(book, get){
    var score = 0, used = 0, missing = [];
    ((book && book.assessments) || []).forEach(function(a){
      var w = Number(a.weight) || 0; if(w <= 0) return;
      var st = get(a) || {};
      if(st.complete && num(st.total) && st.max > 0){ score += w * st.total / st.max; used += w; }
      else missing.push(a);
    });
    var ws = weightSum(book);
    return { score: score, used: r2(used), weightSum: ws, missing: missing,
             done: missing.length === 0 && Math.abs(ws - 100) < 1e-6 && used > 0 };
  }
  /* 총점 반올림: digits 0 = 소수 첫째 자리에서 반올림해 정수, 1 = 소수 첫째 자리까지 */
  function roundTotal(x, digits){ var p = Math.pow(10, digits || 0); return Math.round((x + EPS) * p) / p; }
  function achievement(x, cut){
    var c = { A:DEF_CUT.A, B:DEF_CUT.B, C:DEF_CUT.C, D:DEF_CUT.D };
    if(cut) ['A','B','C','D'].forEach(function(k){ if(num(Number(cut[k]))) c[k] = Number(cut[k]); });
    return x >= c.A - EPS ? 'A' : x >= c.B - EPS ? 'B' : x >= c.C - EPS ? 'C' : x >= c.D - EPS ? 'D' : 'E';
  }

  /* 공개 뒤 바뀌었는지 알아보는 서명 — 평가 정의(이름·문항·만점) + 점수 */
  function hash(str){ var h = 5381; for(var i = 0; i < str.length; i++){ h = ((h << 5) + h + str.charCodeAt(i)) | 0; } return (h >>> 0).toString(36); }
  function defSig(a){ return JSON.stringify([a.name, a.kind, (a.items || []).map(function(it){ return [it.id, it.name, Number(it.max)]; })]); }
  function recSig(a, rec){ rec = rec || {}; return JSON.stringify([(a.items || []).map(function(it){ return num(rec[it.id]) ? rec[it.id] : null; }), !!rec._abs]); }
  function studentSig(a, rec){ return hash(defSig(a) + '|' + recSig(a, rec)); }
  /* 학생 순서와 무관하게 아이디 순으로 정렬해 계산한다(v1.1 — v1.0 은 아이디 순으로 넘겨받았으므로 값이 같다) */
  function classSig(a, emails, recOf){
    return hash(defSig(a) + '|' + sortEmails(emails || []).map(function(e){ return e + ':' + recSig(a, recOf(e)); }).join(';'));
  }


  /* ── 🔢 학급 번호 (v1.1) — teacher_data 학급의 nums = { 이메일: 번호 } ── */
  function numOf(nums, e){
    var v = nums ? nums[e] : null;
    return (typeof v === 'number' && isFinite(v) && v >= 1 && v === Math.floor(v)) ? v : null;
  }
  /* 번호가 있는 학생을 번호 순으로 먼저(같은 번호면 아이디 순), 번호가 없는 학생은 뒤에 아이디 순 */
  function orderEmails(list, nums){
    return (list || []).slice().sort(function(a, b){
      var na = numOf(nums, a), nb = numOf(nums, b);
      if(na != null && nb != null){ if(na !== nb) return na - nb; }
      else if(na != null) return -1;
      else if(nb != null) return 1;
      return sid(a).localeCompare(sid(b), 'ko', { numeric:true });
    });
  }
  function toHalf(s){ return String(s).replace(/[０-９]/g, function(c){ return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); }
  /* 번호 칸 글 → { kind:'empty'|'num'|'bad', value, msg } — 1~999 정수(전각 숫자·끝의 「번」 허용) */
  function parseNum(s){
    s = toHalf(s == null ? '' : s).trim().replace(/\s*번$/, '');
    if(s === '') return { kind:'empty' };
    if(!/^\d{1,3}$/.test(s)) return { kind:'bad', msg:'번호는 1~999 사이의 정수로 적어 주세요' };
    var v = parseInt(s, 10);
    if(v < 1) return { kind:'bad', msg:'번호는 1부터 씁니다' };
    return { kind:'num', value: v };
  }
  /* 자동 번호 — mode 'id'(아이디 순) | 'name'(이름 가나다 순 — 이름을 모르는 학생은 뒤에 아이디 순) → { 이메일: 번호 } */
  function autoNums(emails, mode, names){
    var list = sortEmails(emails);
    if(mode === 'name'){
      names = names || {};
      var named = list.filter(function(e){ return names[e]; }), rest = list.filter(function(e){ return !names[e]; });
      named.sort(function(a, b){ return String(names[a]).localeCompare(String(names[b]), 'ko') || sid(a).localeCompare(sid(b), 'ko', { numeric:true }); });
      list = named.concat(rest);
    }
    var out = {};
    list.forEach(function(e, i){ out[e] = i + 1; });
    return out;
  }
  /* 명렬표 붙여넣기 → 번호. 줄마다 번호 하나와 아이디(또는 이메일)나 이름 — 칸 순서는 상관없다.
     → { nums:{이메일:번호}, matched, unmatched:[줄], ambiguous:[이름(동명이인)] }. 숫자가 없는 첫 줄은 머리글로 보고 넘긴다. */
  function matchNumPaste(text, emails, names){
    names = names || {};
    var byId = {}, byName = {};
    (emails || []).forEach(function(e){
      byId[sid(e).toLowerCase()] = e; byId[String(e).toLowerCase()] = e;
      var nm = String(names[e] || '').replace(/\s+/g, '');
      if(nm) (byName[nm] = byName[nm] || []).push(e);
    });
    var out = { nums: {}, matched: 0, unmatched: [], ambiguous: [] }, seen = 0;
    String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n').forEach(function(line){
      var raw = line.trim(); if(!raw) return;
      seen++;
      var cells = (line.indexOf('\t') >= 0 ? line.split('\t') : raw.split(/\s*,\s*|\s+/))
        .map(function(c){ c = c.trim(); if(c.length >= 2 && c[0] === '"' && c[c.length - 1] === '"') c = c.slice(1, -1).trim(); return c; })
        .filter(function(c){ return c !== ''; });
      var n = null, who = null, amb = null;
      cells.forEach(function(c){
        if(n == null){ var p = parseNum(c); if(p.kind === 'num'){ n = p.value; return; } }
        if(who) return;
        var k = toHalf(c).toLowerCase();
        if(byId[k]){ who = byId[k]; return; }
        var nk = c.replace(/\s+/g, '');
        if(byName[nk]){ if(byName[nk].length === 1) who = byName[nk][0]; else amb = c; }
      });
      if(n != null && who){ out.nums[who] = n; out.matched++; }
      else if(n != null && amb) out.ambiguous.push(amb);
      else if(n != null || seen > 1) out.unmatched.push(raw);
    });
    return out;
  }
  /* 같은 번호를 둘 이상이 가진 경우 → [[번호, [이메일…]], …] (번호 순) */
  function dupNums(nums, emails){
    var by = {};
    (emails || []).forEach(function(e){ var n = numOf(nums, e); if(n != null) (by[n] = by[n] || []).push(e); });
    return Object.keys(by).filter(function(k){ return by[k].length > 1; })
      .map(function(k){ return [Number(k), by[k]]; }).sort(function(a, b){ return a[0] - b[0]; });
  }

  /* 엑셀·구글 시트에서 복사한 글 → 2차원 배열 (줄 = 학생, 칸 = 문항) */
  function parsePaste(text){
    text = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    while(text.length && text[text.length - 1] === '\n') text = text.slice(0, -1);
    if(!text.length) return [];
    return text.split('\n').map(function(line){
      return line.split('\t').map(function(c){
        c = c.trim();
        if(c.length >= 2 && c[0] === '"' && c[c.length - 1] === '"') c = c.slice(1, -1).trim();
        return c;
      });
    });
  }
  function csv(rows){
    return rows.map(function(r){
      return r.map(function(c){
        c = c == null ? '' : String(c);
        return /[",\r\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(',');
    }).join('\r\n');
  }

  /* 구글 챗 1:1 안내 글 — 학생마다 자기 점수만
     o = { name, email, year, sem, a(평가 정의), rec(기록), classAvg, gradeAvg, url } */
  function chatText(o){
    var a = o.a, rec = o.rec || {}, st = rowState(a, rec), items = a.items || [];
    var who = o.name ? o.name : sid(o.email);
    var L = [];
    L.push(who + ' 학생, ' + o.year + '학년도 ' + o.sem + '학기 수학 ' + kindLabel(a.kind) + ' 「' + a.name + '」 점수를 알려 드립니다.');
    L.push('');
    if(items.length > 1){
      items.forEach(function(it){ L.push('· ' + it.name + ': ' + fmt(rec[it.id]) + ' / ' + fmt(Number(it.max)) + '점'); });
    }
    L.push('*' + (items.length > 1 ? '합계' : '점수') + ': ' + fmt(st.total) + ' / ' + fmt(st.max) + '점*' + (st.absent ? ' (결시 — 인정점)' : ''));
    var av = [];
    if(num(o.classAvg)) av.push('학급 평균 ' + fmt(o.classAvg, 1) + '점');
    if(num(o.gradeAvg)) av.push('학년 평균 ' + fmt(o.gradeAvg, 1) + '점');
    if(av.length) L.push(av.join(' · '));
    L.push('');
    L.push('성적 페이지에서 다시 볼 수 있어요: ' + o.url);
    L.push('궁금한 점은 이 채팅으로 편하게 질문해 주세요.');
    return L.join('\n');
  }

  /* ── 👀 관찰기록 (grades v2.0) ──────────────────────────────────────
     grade_drafts/{학년도-학년-학기_반} 문서(교사만 읽고 씀)에 점수와 같이 둔다:
       obs  = { 이메일: { 평가ID 또는 활동ID: '관찰 글' } }
       acts = { 활동ID: { name, date:'YYYY-MM-DD', at } }   — 수행평가 밖의 활동. 'misc'(수시 관찰)는 늘 있고 여기 적지 않는다.
     drafts 는 그 학기의 { 반: 문서 } 묶음. 반을 옮긴 학생의 기록은 다른 반 문서에 남아 있으므로 함께 찾는다. */
  var MISC_ID = 'misc';
  var MISC_NAME = '수시 관찰';
  var OBS_MAX = 1000;   // 칸 하나에 적을 수 있는 글자 수

  function docOrder(drafts, cn){
    var own = String(cn == null ? '' : cn);
    var rest = Object.keys(drafts || {}).filter(function(k){ return k !== own; }).sort(function(a, b){
      return String((drafts[b] && drafts[b].updatedAt) || '').localeCompare(String((drafts[a] && drafts[a].updatedAt) || ''));
    });
    return (drafts && drafts[own]) ? [own].concat(rest) : rest;
  }
  /* 점수 기록 — 이 반 문서 것, 없으면(반을 옮긴 학생) 같은 학기 다른 반 문서에서 */
  function scoreRec(drafts, email, aid, cn){
    var order = docOrder(drafts, cn);
    for(var i = 0; i < order.length; i++){
      var d = drafts[order[i]], r = d && d.scores && d.scores[email] && d.scores[email][aid];
      if(r && (order[i] === String(cn) || Object.keys(r).length)) return r;
    }
    return {};
  }
  /* 관찰 글 — 이 반 문서에 그 칸이 있으면(지운 빈 글 포함) 그것, 없으면 다른 반 문서의 빈 글이 아닌 것 */
  function obsText(drafts, email, key, cn){
    var order = docOrder(drafts, cn);
    for(var i = 0; i < order.length; i++){
      var d = drafts[order[i]], se = d && d.obs && d.obs[email];
      if(!se || typeof se[key] !== 'string') continue;
      if(order[i] === String(cn) || se[key].trim()) return se[key];
    }
    return '';
  }
  function actSort(a, b){
    return String(a.date || '').localeCompare(String(b.date || '')) || String(a.at || '').localeCompare(String(b.at || '')) || String(a.name).localeCompare(String(b.name), 'ko');
  }
  /* 이 화면(반)에 보일 활동 — 이 반 문서의 활동 + 이 반 학생의 글이 다른 반 문서의 활동에 남아 있으면 그것도 */
  function actList(drafts, cn, emails){
    var found = {}, own = drafts && drafts[String(cn)];
    var put = function(id, x){ if(id !== MISC_ID && x && !found[id]) found[id] = { id: id, name: String(x.name || '활동'), date: String(x.date || ''), at: String(x.at || '') }; };
    Object.keys((own && own.acts) || {}).forEach(function(id){ put(id, own.acts[id]); });
    docOrder(drafts, cn).forEach(function(k){
      var d = drafts[k];
      Object.keys((d && d.acts) || {}).forEach(function(id){
        if((emails || []).some(function(e){ return obsText(drafts, e, id, cn).trim(); })) put(id, d.acts[id]);
      });
    });
    return Object.keys(found).map(function(id){ return found[id]; }).sort(actSort);
  }
  /* 한 학생의 한 학기 성적·관찰기록 모음 (ai.html 의 세특 작성칸 옆) */
  function studentReport(book, drafts, email, cn){
    var rows = ((book && book.assessments) || []).map(function(a){
      var rec = scoreRec(drafts, email, a.id, cn), st = rowState(a, rec);
      return {
        id: a.id, kind: a.kind, name: a.name, weight: Number(a.weight) || 0,
        items: (a.items || []).map(function(it){ return { name: it.name, max: Number(it.max) || 0, score: num(rec[it.id]) ? rec[it.id] : null }; }),
        filled: st.filled, complete: st.complete, absent: st.absent, total: st.total, max: st.max,
        obs: a.kind === 'perf' ? obsText(drafts, email, a.id, cn).trim() : ''
      };
    });
    var acts = actList(drafts, cn, [email]).concat([{ id: MISC_ID, name: MISC_NAME, date: '' }]).map(function(x){
      return { id: x.id, name: x.name, date: x.date, text: obsText(drafts, email, x.id, cn).trim() };
    }).filter(function(x){ return x.text; });
    var w = weighted(book || {}, function(a){ return rowState(a, scoreRec(drafts, email, a.id, cn)); });
    var rounded = roundTotal(w.score, book && book.round);
    // est = 지금까지 입력된 평가만으로 본 성취도(반영비율로 나눠 100점 환산) — 학기 중간의 세특 분량 조절에 쓴다
    var est = w.used > 0 ? achievement(roundTotal(w.score / w.used * 100, book && book.round), book && book.cutoffs) : '';
    return { rows: rows, acts: acts, total: w, rounded: rounded, ach: w.done ? achievement(rounded, book && book.cutoffs) : '', est: est };
  }
  /* 세특 초안에 반영할 관찰기록 — 글이 있는 것만 [{ kind:'perf'|'act', title, date, text }] */
  function obsRecords(report){
    var out = [];
    ((report && report.rows) || []).forEach(function(r){ if(r.obs) out.push({ kind: 'perf', title: r.name, date: '', text: r.obs }); });
    ((report && report.acts) || []).forEach(function(x){ out.push({ kind: 'act', title: x.name, date: x.date, text: x.text }); });
    return out;
  }
  /* 초안을 만든 뒤 관찰기록이 바뀌었는지 알아보는 서명 */
  function obsSig(records){ return hash(JSON.stringify((records || []).map(function(r){ return [r.title, r.text]; }))); }
  /* gradebooks 문서 → 계산에 쓰는 꼴 */
  function normBook(d){
    d = d || {};
    return {
      assessments: (d.assessments || []).map(function(a){ return {
        id: a.id || uid('a'), kind: a.kind === 'exam' ? 'exam' : 'perf', name: String(a.name || ''),
        weight: Number(a.weight) || 0,
        items: (a.items || []).map(function(it){ return { id: it.id || uid('i'), name: String(it.name || ''), max: Number(it.max) || 0 }; })
      }; }),
      cutoffs: Object.assign({}, DEF_CUT, d.cutoffs || {}),
      round: d.round === 1 ? 1 : 0,
      showTotal: !!d.showTotal
    };
  }

  return {
    EPS: EPS, DEF_CUT: DEF_CUT, MIN_AVG_N: MIN_AVG_N,
    num: num, r1: r1, r2: r2, fmt: fmt, bookId: bookId, bookLabel: bookLabel, defaultSem: defaultSem,
    sid: sid, sortEmails: sortEmails, uid: uid, kindLabel: kindLabel,
    parseCell: parseCell, itemsMax: itemsMax, rowState: rowState, mean: mean, avgOf: avgOf, shownAvg: shownAvg,
    weightSum: weightSum, weighted: weighted, roundTotal: roundTotal, achievement: achievement,
    hash: hash, studentSig: studentSig, classSig: classSig, parsePaste: parsePaste, csv: csv, chatText: chatText,
    numOf: numOf, orderEmails: orderEmails, parseNum: parseNum, autoNums: autoNums, matchNumPaste: matchNumPaste, dupNums: dupNums,
    MISC_ID: MISC_ID, MISC_NAME: MISC_NAME, OBS_MAX: OBS_MAX, scoreRec: scoreRec, obsText: obsText, actList: actList,
    studentReport: studentReport, obsRecords: obsRecords, obsSig: obsSig, normBook: normBook
  };
})();
