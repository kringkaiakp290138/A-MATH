/* A-MATH — สมองบอท 3 ระดับ (ง่าย / ปานกลาง / ยาก)
   ค้นหาสมการที่ลงได้จริงบนกระดาน โดยใช้ตัวตรวจกติกาเดียวกับผู้เล่น (amath-rules.js) */
(function (g) {
  'use strict';
  var A = g.AMATH || (typeof require !== 'undefined' ? require('./amath-rules.js') : null);
  var N = 15;
  var ALL_FACES = (function () { var a = []; for (var i = 0; i <= 20; i++) a.push(String(i)); return a.concat(['+', '-', '×', '÷', '=']); })();
  var LEVELS = {
    easy: { ms: 300, maxTiles: 5, blanks: false, label: 'ง่าย' },
    medium: { ms: 1000, maxTiles: 7, blanks: true, label: 'ปานกลาง' },
    hard: { ms: 2800, maxTiles: 8, blanks: true, label: 'ยาก' },
    review: { ms: 1600, maxTiles: 8, blanks: true, label: 'วิเคราะห์' }
  };
  function now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function isNum(f) { return /^\d+$/.test(f); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  /* ตรวจส่วนต้นของสมการว่ายังเป็นไปได้ตามกติกา (ตัดทางค้นหาที่ผิดตั้งแต่เนิ่น ๆ) */
  function prefixOK(f) {
    var prev = 'start', grp = 0, grpTwo = false, grpZero = false, unary = false;
    for (var i = 0; i < f.length; i++) {
      var x = f[i];
      if (isNum(x)) {
        var two = x.length > 1;
        if (prev === 'num') {
          if (two || grpTwo || grpZero) return false;
          grp++; if (grp > 3) return false;
        } else {
          if (unary && x === '0') return false;
          grp = 1; grpTwo = two; grpZero = x === '0';
        }
        prev = 'num'; unary = false;
      } else if (x === '=') {
        if (prev !== 'num') return false;
        prev = 'eq';
      } else {
        if (prev === 'num') prev = 'op';
        else if ((prev === 'start' || prev === 'eq') && x === '-') { prev = 'op'; unary = true; }
        else return false;
      }
    }
    return true;
  }

  /* คิดหนึ่งตา: คืน {type:'play', placements, score} | {type:'exchange', idxs} | {type:'pass'} */
  function think(game, uid, level) {
    var L = LEVELS[level] || LEVELS.medium;
    var gm = A.norm(JSON.parse(JSON.stringify(game)));
    var board = gm.board, rack = gm.racks[uid] || [];
    var deadline = now() + L.ms;
    var empty = Object.keys(board).length === 0;
    function at(r, c) { return r < 0 || r >= N || c < 0 || c >= N ? null : board[r + '_' + c] || null; }

    /* หน้าเบี้ยที่วางได้ในแต่ละช่อง โดยไม่ทำให้แถวตั้งฉากผิด */
    var allowCache = {};
    function allowed(r, c, dir) {
      var key = r + '_' + c + dir;
      if (allowCache[key] !== undefined) return allowCache[key];
      var dr = dir === 'h' ? 1 : 0, dc = dir === 'h' ? 0 : 1; /* แนวตั้งฉาก */
      var before = [], after = [], rr = r - dr, cc = c - dc;
      while (at(rr, cc)) { before.unshift(at(rr, cc).f); rr -= dr; cc -= dc; }
      rr = r + dr; cc = c + dc;
      while (at(rr, cc)) { after.push(at(rr, cc).f); rr += dr; cc += dc; }
      var res = null;
      if (before.length || after.length) {
        res = {};
        ALL_FACES.forEach(function (f) { if (A.checkEquation(before.concat([f], after)).ok) res[f] = 1; });
      }
      allowCache[key] = res;
      return res;
    }

    /* ช่วงแถวที่เป็นไปได้ */
    var spans = [];
    ['h', 'v'].forEach(function (dir) {
      for (var line = 0; line < N; line++) {
        for (var s = 0; s < N; s++) {
          var pr = dir === 'h' ? [line, s - 1] : [s - 1, line];
          if (at(pr[0], pr[1])) continue;
          var cells = [], k = 0, fixed = 0, center = false;
          for (var e = s; e < N; e++) {
            var r = dir === 'h' ? line : e, c = dir === 'h' ? e : line, t = at(r, c);
            if (t) { cells.push({ r: r, c: c, f: t.f }); fixed++; }
            else { cells.push({ r: r, c: c, f: null }); k++; }
            if (r === 7 && c === 7) center = true;
            if (k > Math.min(rack.length, L.maxTiles)) break;
            var nx = dir === 'h' ? [line, e + 1] : [e + 1, line];
            if (at(nx[0], nx[1])) continue;            /* ต้องจบตรงช่องว่าง */
            if (cells.length < 3 || k < 1) continue;
            if (empty ? !center : (fixed < 1 && !touches(cells))) continue;
            spans.push({ dir: dir, cells: cells.slice(), k: k });
          }
        }
      }
    });
    function touches(cells) {
      return cells.some(function (q) { return !q.f && (at(q.r - 1, q.c) || at(q.r + 1, q.c) || at(q.r, q.c - 1) || at(q.r, q.c + 1)); });
    }
    shuffle(spans);
    if (level === 'easy') spans.sort(function (a, b) { return a.k - b.k; });

    var moves = [], seen = {}, nodes = 0, stop = false;
    var kinds = rack.map(function (k) { return k; });
    for (var si = 0; si < spans.length && !stop; si++) {
      var sp = spans[si];
      var slots = sp.cells.map(function (q) { return q.f ? null : allowed(q.r, q.c, sp.dir); });
      if (sp.cells.some(function (q, i) { return !q.f && slots[i] && !Object.keys(slots[i]).length; })) continue;
      var faces = [], used = [], pl = [];
      (function dfs(pos) {
        if (stop) return;
        if (++nodes % 400 === 0 && now() > deadline) { stop = true; return; }
        if (pos === sp.cells.length) {
          if (faces.indexOf('=') < 0 || !A.checkEquation(faces).ok) return;
          var v = A.validateMove(board, pl.map(function (p) { return { r: p.r, c: p.c, k: rack[p.i], f: p.f }; }), game.level);
          if (!v.ok) return;
          var key = pl.map(function (p) { return p.r + '_' + p.c + ':' + rack[p.i] + p.f; }).sort().join('|');
          if (seen[key]) return; seen[key] = 1;
          moves.push({ placements: pl.map(function (p) { return { i: p.i, r: p.r, c: p.c, f: p.f }; }), score: v.score, n: pl.length });
          return;
        }
        var q = sp.cells[pos];
        if (q.f) { faces.push(q.f); if (prefixOK(faces)) dfs(pos + 1); faces.pop(); return; }
        var tried = {};
        for (var i = 0; i < kinds.length; i++) {
          if (used[i] || tried[kinds[i]]) continue;
          var k = kinds[i]; tried[k] = 1;
          if (k === '?' && !L.blanks) continue;
          var fs = A.facesFor(k, game.level), al = slots[pos];
          for (var j = 0; j < fs.length; j++) {
            var f = fs[j];
            if (al && !al[f]) continue;
            faces.push(f);
            if (prefixOK(faces)) {
              used[i] = true; pl.push({ i: i, r: q.r, c: q.c, f: f });
              dfs(pos + 1);
              pl.pop(); used[i] = false;
            }
            faces.pop();
            if (stop) return;
          }
        }
      })(0);
    }

    if (moves.length) {
      moves.sort(function (a, b) { return b.score - a.score; });
      var pick;
      if (level === 'review') {
        return { type: 'play', placements: moves[0].placements, score: moves[0].score, found: moves.length, nodes: nodes };
      } else if (level === 'hard') {
        var best = moves[0].score, top = moves.filter(function (m) { return m.score === best; });
        pick = top[Math.floor(Math.random() * top.length)];
      } else if (level === 'easy') {
        var small = moves.filter(function (m) { return m.n <= 3; });
        var pool = (small.length ? small : moves);
        pool = pool.slice(Math.floor(pool.length / 2));
        pick = pool[Math.floor(Math.random() * pool.length)];
      } else {
        var cut = Math.max(1, Math.ceil(moves.length * 0.3));
        pick = moves[Math.floor(Math.random() * cut)];
      }
      return { type: 'play', placements: pick.placements, score: pick.score, found: moves.length, nodes: nodes };
    }
    if (gm.bag.length >= A.MIN_BAG_EXCHANGE && rack.length) return { type: 'exchange', idxs: chooseExchange(rack, level), nodes: nodes };
    return { type: 'pass', nodes: nodes };
  }

  /* เลือกเบี้ยที่จะเปลี่ยน: เก็บ = ไว้ 1 ตัว เก็บเลขหลักเดียวไว้ เปลี่ยนเครื่องหมายที่เกิน */
  function chooseExchange(rack, level) {
    if (level === 'easy') {
      var n = Math.min(rack.length, 3 + Math.floor(Math.random() * 3));
      return shuffle(rack.map(function (_, i) { return i; })).slice(0, n);
    }
    var out = [], keptEq = 0, keptOp = 0, keptNum = 0;
    rack.forEach(function (k, i) {
      if (k === '?') return;
      if (k === '=') { if (keptEq++ >= 1) out.push(i); return; }
      if (isNum(k)) { if (k.length > 1 || keptNum >= 4) out.push(i); else keptNum++; return; }
      if (keptOp++ >= 2) out.push(i);
    });
    if (!out.length) out = [rack.findIndex(function (k) { return k !== '?'; })].filter(function (i) { return i >= 0; });
    if (!out.length) out = [0];
    return out;
  }

  var API = { think: think, LEVELS: LEVELS, prefixOK: prefixOK };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else g.AMATHBOT = API;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
