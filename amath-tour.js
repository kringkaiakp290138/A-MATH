/* A-MATH — ทัวร์นาเมนต์: จัดคู่ (สวิส / แพ้คัดออก / พบกันหมด) และตารางคะแนน
   ใช้ร่วมกันทั้งหน้าเกม หน้าผู้ดูแล และการทดสอบ
   ข้อมูล amath/tour/{tid}:
     name, fmt ('swiss' | 'ko' | 'rr'), lv ('primary' | 'secondary'), code, open, st ('reg' | 'run' | 'done'), cur (รอบปัจจุบัน 0 = ยังไม่เริ่ม),
     rounds (จำนวนรอบที่วางไว้ สำหรับสวิส), time ({mode, sec | min, over}), win (นาทีที่เปิดห้องได้หลังเวลาเริ่มรอบ), at,
     seed ([pid ...] ลำดับตอนเริ่ม), ent {pid: {n, at}},
     rd {r1: {at, m0: {a, b, c (รหัสนัดแข่ง), bye, res {a, b, w ('a' | 'b' | 'd')}}, ...}, ...}
   คะแนน: ชนะ 1 · เสมอ 0.5 · แพ้ 0 · บาย = ชนะ (ผลต่าง 0)
   ตัดสินอันดับที่เท่ากัน: ผลต่างคะแนนสะสม (จำกัดเกมละ ประถม 150 / มัธยม 250) แล้วคะแนนรวม */
(function (g) {
  'use strict';
  var CAP = { primary: 150, secondary: 250 };
  var FMT = { swiss: 'สวิส (แนะนำ)', ko: 'แพ้คัดออก', rr: 'พบกันหมด' };
  function keys(o) { return Object.keys(o || {}); }
  function rkeys(t) { return keys(t.rd).filter(function (k) { return /^r\d+$/.test(k); }).sort(function (a, b) { return +a.slice(1) - +b.slice(1); }); }
  function mkeys(r) { return keys(r).filter(function (k) { return /^m\d+$/.test(k); }).sort(function (a, b) { return +a.slice(1) - +b.slice(1); }); }
  function matches(t, r) { var R = (t.rd || {})['r' + r] || {}; return mkeys(R).map(function (k) { var m = R[k]; m.key = k; return m; }); }
  function capOf(t) { return CAP[t.lv === 'primary' ? 'primary' : 'secondary']; }
  function players(t) { return keys(t.ent); }
  /* ผู้ชนะของคู่ (pid) · null = เสมอ / ยังไม่มีผล */
  function winner(m) {
    if (m.bye) return m.a;
    if (!m.res) return null;
    return m.res.w === 'a' ? m.a : m.res.w === 'b' ? m.b : null;
  }
  function done(m) { return !!(m.bye || m.res); }
  function roundDone(t, r) { var ms = matches(t, r); return ms.length > 0 && ms.every(done); }

  function standings(t) {
    var cap = capOf(t), S = {};
    players(t).forEach(function (p) { S[p] = { pid: p, n: (t.ent[p] || {}).n || '?', p: 0, w: 0, d: 0, l: 0, diff: 0, sc: 0, gp: 0, byes: 0, opp: [], out: false }; });
    function row(p) { return S[p] || (S[p] = { pid: p, n: '?', p: 0, w: 0, d: 0, l: 0, diff: 0, sc: 0, gp: 0, byes: 0, opp: [], out: false, left: true }); }
    rkeys(t).forEach(function (rk) {
      mkeys(t.rd[rk]).forEach(function (mk) {
        var m = t.rd[rk][mk];
        if (m.bye) { var x = row(m.a); x.p += 1; x.w++; x.byes++; return; }
        if (!m.res) { row(m.a).opp.push(m.b); row(m.b).opp.push(m.a); return; }
        var A = row(m.a), B = row(m.b), sa = +m.res.a || 0, sb = +m.res.b || 0, d = Math.max(-cap, Math.min(cap, sa - sb));
        A.opp.push(m.b); B.opp.push(m.a); A.gp++; B.gp++;
        A.sc += sa; B.sc += sb; A.diff += d; B.diff -= d;
        if (m.res.w === 'a') { A.p += 1; A.w++; B.l++; if (t.fmt === 'ko') B.out = true; }
        else if (m.res.w === 'b') { B.p += 1; B.w++; A.l++; if (t.fmt === 'ko') A.out = true; }
        else { A.p += 0.5; B.p += 0.5; A.d++; B.d++; }
      });
    });
    return keys(S).map(function (k) { return S[k]; }).sort(function (a, b) {
      return b.p - a.p || b.diff - a.diff || b.sc - a.sc || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0);
    });
  }

  function shuffle(a, rnd) { rnd = rnd || Math.random; for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; } return a; }

  /* สวิส: รอบแรกสุ่ม · รอบต่อไปเรียงตามตาราง แล้วจับคู่บนลงล่างโดยไม่ให้เจอคนเดิม (ถอยกลับเมื่อจับไม่ได้) */
  function pairSwiss(t, rnd) {
    var st = standings(t).filter(function (x) { return !x.left && t.ent[x.pid]; });
    var list = (t.cur || 0) === 0 ? shuffle(st.map(function (x) { return x.pid; }), rnd) : st.map(function (x) { return x.pid; });
    var met = {}; st.forEach(function (x) { met[x.pid] = {}; x.opp.forEach(function (o) { met[x.pid][o] = 1; }); });
    var bye = null;
    if (list.length % 2) {
      /* บายให้คนอันดับต่ำสุดที่ยังไม่เคยได้บาย */
      var byes = {}; st.forEach(function (x) { byes[x.pid] = x.byes; });
      for (var i = list.length - 1; i >= 0; i--) if (!byes[list[i]]) { bye = list[i]; break; }
      if (bye === null) bye = list[list.length - 1];
      list = list.filter(function (p) { return p !== bye; });
    }
    var out = [];
    function solve(rest, strict) {
      if (!rest.length) return true;
      var a = rest[0];
      for (var j = 1; j < rest.length; j++) {
        var b = rest[j];
        if (strict && met[a] && met[a][b]) continue;
        out.push([a, b]);
        if (solve(rest.slice(1, j).concat(rest.slice(j + 1)), strict)) return true;
        out.pop();
      }
      return false;
    }
    if (!solve(list, true)) { out = []; solve(list, false); }
    if (bye !== null) out.push([bye, null]);
    return out;
  }

  /* พบกันหมด: วิธีหมุนวงกลม คำนวณจากลำดับตอนเริ่ม (seed) */
  function rrRounds(seed) {
    var p = seed.slice(); if (p.length % 2) p.push(null);
    var n = p.length, rounds = [];
    for (var r = 0; r < n - 1; r++) {
      var pairs = [];
      for (var i = 0; i < n / 2; i++) {
        var a = p[i], b = p[n - 1 - i];
        if (a === null) pairs.push([b, null]); else if (b === null) pairs.push([a, null]);
        else pairs.push(r % 2 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      p = [p[0]].concat([p[n - 1]], p.slice(1, n - 1));
    }
    return rounds;
  }

  /* แพ้คัดออก: รอบแรกเรียงตามลำดับ (seed) คนเก่งอันดับต้นได้บายเมื่อจำนวนไม่เท่ากับ 2, 4, 8, 16 ... · รอบต่อไปผู้ชนะคู่ติดกัน */
  function koSize(n) { var s = 1; while (s < n) s *= 2; return s; }
  function koOrder(size) {
    var o = [1];
    while (o.length < size) { var m = o.length * 2 + 1, nx = []; o.forEach(function (x) { nx.push(x, m - x); }); o = nx; }
    return o;
  }
  function pairKO(t) {
    var r = t.cur || 0;
    if (r === 0) {
      var seed = (t.seed || players(t)).filter(function (p) { return t.ent[p]; }), size = koSize(seed.length), ord = koOrder(size), out = [];
      for (var i = 0; i < size; i += 2) {
        var a = seed[ord[i] - 1] || null, b = seed[ord[i + 1] - 1] || null;
        if (a && b) out.push([a, b]); else if (a || b) out.push([a || b, null]);
      }
      return out;
    }
    var prev = matches(t, r), win = prev.map(winner);
    if (win.some(function (w) { return !w; })) return null; /* ยังมีคู่ที่เสมอหรือไม่มีผล */
    if (win.length < 2) return [];
    var nx = [];
    for (var k = 0; k < win.length; k += 2) nx.push(win[k + 1] ? [win[k], win[k + 1]] : [win[k], null]);
    return nx;
  }
  function plannedRounds(t) {
    var n = (t.seed || players(t)).length;
    if (t.fmt === 'rr') return n < 2 ? 0 : (n % 2 ? n : n - 1);
    if (t.fmt === 'ko') { var r = 0, s = 1; while (s < n) { s *= 2; r++; } return r; }
    return Math.max(1, +t.rounds || 0);
  }
  /* คู่ของรอบถัดไป: [[a, b | null], ...] · null = ยังจัดไม่ได้ */
  function nextPairs(t, rnd) {
    var r = (t.cur || 0) + 1;
    if (r > plannedRounds(t)) return null;
    if (t.cur && !roundDone(t, t.cur)) return null;
    if (t.fmt === 'rr') { var all = rrRounds(t.seed || players(t)); return all[r - 1] || null; }
    if (t.fmt === 'ko') return pairKO(t);
    return pairSwiss(t, rnd);
  }
  /* ผลจากคะแนนในเกม: ใครชนะ (คนที่ยอมแพ้/ออกจากเกม แพ้เสมอ) */
  function resultOf(sa, sb, goneA, goneB) {
    var w = goneA && !goneB ? 'b' : goneB && !goneA ? 'a' : sa > sb ? 'a' : sb > sa ? 'b' : 'd';
    return { a: Math.max(0, Math.round(sa || 0)), b: Math.max(0, Math.round(sb || 0)), w: w };
  }
  function champion(t) {
    if (t.st !== 'done') return null;
    if (t.fmt === 'ko') { var last = matches(t, t.cur || 0); return last.length === 1 ? winner(last[0]) : null; }
    var s = standings(t); return s.length ? s[0].pid : null;
  }

  var API = { CAP: CAP, FMT: FMT, standings: standings, nextPairs: nextPairs, pairSwiss: pairSwiss, rrRounds: rrRounds, pairKO: pairKO, koOrder: koOrder,
    plannedRounds: plannedRounds, matches: matches, roundDone: roundDone, winner: winner, done: done, resultOf: resultOf, champion: champion, rkeys: rkeys, mkeys: mkeys };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else g.AMATHTOUR = API;
})(typeof window !== 'undefined' ? window : this);
