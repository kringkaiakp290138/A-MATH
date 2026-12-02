/* A-MATH — เอนจินกติกา (มาตรฐานการแข่งขัน) ใช้ได้ทั้งในเบราว์เซอร์และ Node */
(function (g) {
  'use strict';
  var N = 15, CENTER = '7_7', RACK = 8, BINGO = 40, MIN_BAG_EXCHANGE = 5;

  /* ชุดเบี้ย 100 ตัว: [ชนิด, จำนวน, คะแนน] */
  var TILESET = [
    ['0', 5, 1], ['1', 6, 1], ['2', 6, 1], ['3', 5, 1], ['4', 5, 2], ['5', 4, 2], ['6', 4, 2], ['7', 4, 2], ['8', 4, 2], ['9', 4, 2],
    ['10', 2, 3], ['11', 1, 4], ['12', 2, 3], ['13', 1, 6], ['14', 1, 4], ['15', 1, 4], ['16', 1, 4], ['17', 1, 6], ['18', 1, 4], ['19', 1, 7], ['20', 1, 5],
    ['+', 4, 2], ['-', 4, 2], ['+/-', 5, 1], ['×', 4, 2], ['÷', 4, 2], ['×/÷', 4, 1], ['=', 11, 1], ['?', 4, 0]
  ];
  /* รุ่นประถมศึกษา 70 ตัว: ไม่มีเลข 17 18 19 และไม่มีเบี้ย × ÷ แยก (มีแต่ ×/÷) เบี้ยว่างแทนได้เฉพาะ 0–16, 20 และเครื่องหมาย
     (ตามกติกาการแข่งขันเอแม็ทรุ่นประถมศึกษา คะแนนของเบี้ยแต่ละชนิดเท่ากับรุ่นมัธยม) */
  var TILESET_PRIMARY = [
    ['0', 4, 1], ['1', 4, 1], ['2', 4, 1], ['3', 4, 1], ['4', 4, 2], ['5', 3, 2], ['6', 3, 2], ['7', 2, 2], ['8', 3, 2], ['9', 2, 2],
    ['10', 1, 3], ['11', 1, 4], ['12', 1, 3], ['13', 1, 6], ['14', 1, 4], ['15', 1, 4], ['16', 1, 4], ['20', 1, 5],
    ['+', 4, 2], ['-', 4, 2], ['+/-', 5, 1], ['×/÷', 4, 1], ['=', 8, 1], ['?', 4, 0]
  ];
  var TILESETS = { secondary: TILESET, primary: TILESET_PRIMARY };
  var LEVELS = { primary: 'ประถมศึกษา', secondary: 'มัธยมศึกษา' };
  function lv(level) { return level === 'primary' ? 'primary' : 'secondary'; }
  function tilesetOf(level) { return TILESETS[lv(level)]; }
  var PTS = {};
  TILESET.forEach(function (t) { PTS[t[0]] = t[2]; });

  /* ผังช่องพิเศษ: R=คูณ 3 ทั้งสมการ Y=คูณ 2 ทั้งสมการ B=คูณ 3 เฉพาะเบี้ย O=คูณ 2 เฉพาะเบี้ย S=ดาว (คูณ 3 เฉพาะเบี้ย) */
  var LAYOUT = [
    'R..O...R...O..R',
    '.Y...B...B...Y.',
    '..Y...O.O...Y..',
    'O..Y...O...Y..O',
    '....B.....B....',
    '.B...B...B...B.',
    '..O...O.O...O..',
    'R..O...S...O..R',
    '..O...O.O...O..',
    '.B...B...B...B.',
    '....B.....B....',
    'O..Y...O...Y..O',
    '..Y...O.O...Y..',
    '.Y...B...B...Y.',
    'R..O...R...O..R'
  ];
  function premium(r, c) { var ch = LAYOUT[r][c]; return ch === '.' ? '' : ch; }
  function pieceMult(ch) { return ch === 'B' || ch === 'S' ? 3 : ch === 'O' ? 2 : 1; }
  function eqMult(ch) { return ch === 'R' ? 3 : ch === 'Y' ? 2 : 1; }

  var OPS = ['+', '-', '×', '÷', '='];
  var BLANK_FACES = (function () { var a = []; for (var i = 0; i <= 20; i++) a.push(String(i)); return a.concat(OPS); })();
  var BLANK_FACES_PRIMARY = BLANK_FACES.filter(function (f) { return f !== '17' && f !== '18' && f !== '19'; });
  function facesFor(k, level) {
    if (k === '+/-') return ['+', '-'];
    if (k === '×/÷') return ['×', '÷'];
    if (k === '?') return (lv(level) === 'primary' ? BLANK_FACES_PRIMARY : BLANK_FACES).slice();
    return [k];
  }
  function needsChoice(k) { return k === '+/-' || k === '×/÷' || k === '?'; }
  function isNum(f) { return /^\d+$/.test(f); }
  function show(f) { return f === '-' ? '−' : f; }
  function label(k) { return k === '?' ? '' : k === '-' ? '−' : k === '+/-' ? '+/−' : k; }

  /* ---------- เศษส่วน (BigInt) ---------- */
  function gcd(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) { var t = a % b; a = b; b = t; } return a; }
  function fr(n, d) { if (d === undefined) d = 1n; if (d < 0n) { n = -n; d = -d; } var q = gcd(n, d) || 1n; return { n: n / q, d: d / q }; }
  function add(a, b) { return fr(a.n * b.d + b.n * a.d, a.d * b.d); }
  function sub(a, b) { return fr(a.n * b.d - b.n * a.d, a.d * b.d); }
  function mul(a, b) { return fr(a.n * b.n, a.d * b.d); }
  function div(a, b) { return b.n === 0n ? null : fr(a.n * b.d, a.d * b.n); }
  function eq(a, b) { return a.n === b.n && a.d === b.d; }

  /* แปลงหน้าเบี้ยเป็นตัวเลข/เครื่องหมาย พร้อมตรวจการต่อหลัก */
  function tokenize(faces) {
    var out = [], i = 0;
    while (i < faces.length) {
      var f = faces[i];
      if (isNum(f)) {
        var grp = [];
        while (i < faces.length && isNum(faces[i])) { grp.push(faces[i]); i++; }
        if (grp.length > 1) {
          for (var j = 0; j < grp.length; j++) if (grp[j].length > 1) return { err: 'เบี้ยเลข 10–20 ต่อกับตัวเลขอื่นไม่ได้' };
          if (grp.length > 3) return { err: 'ต่อตัวเลขได้ไม่เกิน 3 หลัก' };
          if (grp[0] === '0') return { err: 'ห้ามมี 0 นำหน้าตัวเลข' };
        }
        out.push({ t: 'n', s: grp.join(''), v: BigInt(grp.join('')) });
      } else if (OPS.indexOf(f) >= 0) {
        out.push({ t: 'o', s: f }); i++;
      } else return { err: 'เบี้ยไม่ถูกต้อง' };
    }
    return { tokens: out };
  }

  function evalSide(tk) {
    if (!tk.length) return { err: 'ต้องมีตัวเลขทั้งสองข้างของ =' };
    var vals = [], ops = [], i = 0, expectNum = true;
    while (i < tk.length) {
      var t = tk[i];
      if (expectNum) {
        var neg = false;
        if (t.t === 'o') {
          if (t.s === '-' && i === 0) {
            neg = true; i++; t = tk[i];
            if (!t || t.t !== 'n') return { err: 'หลังเครื่องหมาย − ต้องเป็นตัวเลข' };
            if (t.v === 0n) return { err: 'ห้ามใส่ − หน้า 0' };
          } else if (t.s === '+' && i === 0) return { err: 'ห้ามใส่ + นำหน้าตัวเลข' };
          else if (i === 0) return { err: 'ขึ้นต้นด้วยเครื่องหมาย ' + show(t.s) + ' ไม่ได้' };
          else return { err: 'ห้ามวางเครื่องหมายติดกัน' };
        }
        vals.push(fr(neg ? -t.v : t.v)); expectNum = false; i++;
      } else {
        if (t.t !== 'o') return { err: 'รูปแบบสมการไม่ถูกต้อง' };
        ops.push(t.s); expectNum = true; i++;
      }
    }
    if (expectNum) return { err: 'ลงท้ายด้วยเครื่องหมายไม่ได้' };
    /* คูณหารก่อน จากซ้ายไปขวา แล้วจึงบวกลบ */
    var v2 = [vals[0]], o2 = [];
    for (var k = 0; k < ops.length; k++) {
      var o = ops[k], b = vals[k + 1];
      if (o === '×') v2[v2.length - 1] = mul(v2[v2.length - 1], b);
      else if (o === '÷') { var d = div(v2[v2.length - 1], b); if (!d) return { err: 'หารด้วย 0 ไม่ได้' }; v2[v2.length - 1] = d; }
      else { o2.push(o); v2.push(b); }
    }
    var r = v2[0];
    for (var m = 0; m < o2.length; m++) r = o2[m] === '+' ? add(r, v2[m + 1]) : sub(r, v2[m + 1]);
    return { v: r };
  }

  /* ตรวจว่าลำดับหน้าเบี้ยเป็นสมการที่ถูกต้องหรือไม่ */
  function checkEquation(faces) {
    var t = tokenize(faces);
    if (t.err) return { ok: false, err: t.err };
    var sides = [[]], hasEq = false;
    t.tokens.forEach(function (x) { if (x.t === 'o' && x.s === '=') { hasEq = true; sides.push([]); } else sides[sides.length - 1].push(x); });
    if (!hasEq) return { ok: false, err: 'ต้องมีเครื่องหมาย =' };
    var first = null;
    for (var i = 0; i < sides.length; i++) {
      var r = evalSide(sides[i]);
      if (r.err) return { ok: false, err: r.err };
      if (first === null) first = r.v; else if (!eq(first, r.v)) return { ok: false, err: 'ค่าทั้งสองข้างของ = ไม่เท่ากัน' };
    }
    return { ok: true };
  }

  function eqText(faces) {
    var t = tokenize(faces);
    if (t.err) return faces.map(show).join(' ');
    return t.tokens.map(function (x) { return show(x.s); }).join(' ');
  }

  /* ---------- ตรวจการลงเบี้ย ----------
     board: { "r_c": {k, f} }  placements: [{r, c, k, f}] */
  function validateMove(board, placements, level) {
    function fail(m) { return { ok: false, err: m }; }
    if (!placements || !placements.length) return fail('ยังไม่ได้วางเบี้ยบนกระดาน');
    var pm = {}, rows = {}, cols = {};
    for (var i = 0; i < placements.length; i++) {
      var p = placements[i];
      if (p.r < 0 || p.r >= N || p.c < 0 || p.c >= N) return fail('วางนอกกระดาน');
      var key = p.r + '_' + p.c;
      if (board[key] || pm[key]) return fail('ช่องนี้มีเบี้ยอยู่แล้ว');
      if (facesFor(p.k, level).indexOf(p.f) < 0) return fail(p.k === '?' && p.f && lv(level) === 'primary' && /^1[789]$/.test(p.f) ? 'รุ่นประถมศึกษา เบี้ยว่างแทน 17 18 19 ไม่ได้' : 'ยังไม่ได้เลือกค่าของเบี้ย ' + (p.k === '?' ? 'ว่าง' : label(p.k)));
      pm[key] = { k: p.k, f: p.f, isNew: true };
      rows[p.r] = 1; cols[p.c] = 1;
    }
    function at(r, c) { if (r < 0 || r >= N || c < 0 || c >= N) return null; var k = r + '_' + c; return pm[k] || board[k] || null; }
    var nr = Object.keys(rows).length, nc = Object.keys(cols).length, dir = null;
    if (placements.length > 1) {
      if (nr === 1) dir = 'h'; else if (nc === 1) dir = 'v'; else return fail('ต้องวางเบี้ยเป็นแถวเดียวกัน (แนวนอนหรือแนวตั้ง)');
      var fixed = dir === 'h' ? placements[0].r : placements[0].c;
      var idx = placements.map(function (q) { return dir === 'h' ? q.c : q.r; });
      var lo = Math.min.apply(null, idx), hi = Math.max.apply(null, idx);
      for (var x = lo; x <= hi; x++) if (!(dir === 'h' ? at(fixed, x) : at(x, fixed))) return fail('เบี้ยที่วางต้องต่อเนื่องกัน ห้ามเว้นช่องว่าง');
    }
    var empty = Object.keys(board).length === 0;
    if (empty) { if (!pm[CENTER]) return fail('ตาแรกต้องวางเบี้ยทับช่องดาวตรงกลางกระดาน'); }
    else {
      var touch = placements.some(function (q) { return board[(q.r - 1) + '_' + q.c] || board[(q.r + 1) + '_' + q.c] || board[q.r + '_' + (q.c - 1)] || board[q.r + '_' + (q.c + 1)]; });
      if (!touch) return fail('ต้องวางต่อกับเบี้ยที่อยู่บนกระดานแล้ว');
    }
    function run(r, c, d) {
      var dr = d === 'v' ? 1 : 0, dc = d === 'h' ? 1 : 0;
      while (at(r - dr, c - dc)) { r -= dr; c -= dc; }
      var cells = [];
      while (at(r, c)) { var t = at(r, c); cells.push({ r: r, c: c, k: t.k, f: t.f, isNew: !!t.isNew }); r += dr; c += dc; }
      return cells;
    }
    var seqs = [];
    if (dir) {
      var mainSeq = run(placements[0].r, placements[0].c, dir);
      if (mainSeq.length > 1) seqs.push(mainSeq);
      var perp = dir === 'h' ? 'v' : 'h';
      placements.forEach(function (q) { var s = run(q.r, q.c, perp); if (s.length > 1) seqs.push(s); });
    } else {
      ['h', 'v'].forEach(function (d) { var s = run(placements[0].r, placements[0].c, d); if (s.length > 1) seqs.push(s); });
    }
    if (!seqs.length) return fail('ต้องเรียงเบี้ยให้เป็นสมการ');
    var total = 0, eqs = [];
    for (var s = 0; s < seqs.length; s++) {
      var faces = seqs[s].map(function (t) { return t.f; });
      var chk = checkEquation(faces);
      var txt = eqText(faces);
      if (!chk.ok) return fail('สมการ ' + txt + ' ไม่ถูกต้อง: ' + chk.err);
      var sum = 0, em = 1;
      seqs[s].forEach(function (t) {
        var pt = PTS[t.k] || 0, pr = t.isNew ? premium(t.r, t.c) : '';
        sum += pt * pieceMult(pr); em *= eqMult(pr);
      });
      total += sum * em; eqs.push({ text: txt, score: sum * em });
    }
    var bingo = placements.length === RACK;
    if (bingo) total += BINGO;
    return { ok: true, score: total, bingo: bingo, eqs: eqs };
  }

  /* ---------- สถานะเกม ---------- */
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function fullBag(level) { var b = []; tilesetOf(level).forEach(function (t) { for (var i = 0; i < t[1]; i++) b.push(t[0]); }); return shuffle(b); }
  function rank(k) { if (k === '?') return 100; if (isNum(k)) return +k; return -1; }
  function rackPts(rack) { return (rack || []).reduce(function (a, k) { return a + (PTS[k] || 0); }, 0); }
  function arr(x) { if (!x) return []; if (Array.isArray(x)) return x.filter(function (v) { return v !== undefined && v !== null; }); return Object.keys(x).sort(function (a, b) { return a - b; }).map(function (k) { return x[k]; }); }

  /* เริ่มเกม: จับเบี้ยคนละ 1 ตัวเพื่อหาคนเริ่ม (เลขมากไปน้อย, เบี้ยว่างสูงสุด, เครื่องหมายต่ำกว่า 0) เสมอกันจับใหม่ แล้วแจกคนละ 8 ตัว */
  function resolveOrder(pool, bag, draws, depth) {
    if (pool.length <= 1 || depth > 30) return pool.slice();
    var cur = {}, groups = {};
    pool.forEach(function (u) { cur[u] = bag[Math.floor(Math.random() * bag.length)]; if (depth === 0) draws[u] = cur[u]; });
    pool.forEach(function (u) { var r = rank(cur[u]); (groups[r] = groups[r] || []).push(u); });
    var out = [];
    Object.keys(groups).map(Number).sort(function (a, b) { return b - a; }).forEach(function (k) {
      out = out.concat(groups[k].length === 1 ? groups[k] : resolveOrder(groups[k], bag, draws, depth + 1));
    });
    return out;
  }
  function newGame(uids, now, level) {
    var bag = fullBag(level), draws = {};
    var order = resolveOrder(uids.slice(), bag, draws, 0);
    var racks = {}, scores = {};
    order.forEach(function (u) { racks[u] = bag.splice(bag.length - RACK, RACK); scores[u] = 0; });
    return {
      order: order, turn: 0, moveNo: 0, board: {}, bag: bag, racks: racks, scores: scores,
      idle: 0, turnStart: now || 0, draws: draws, last: null, log: [], hist: [], over: null, gone: {}, used: {}, level: lv(level)
    };
  }

  function norm(gm) {
    gm.order = arr(gm.order); gm.bag = arr(gm.bag); gm.board = gm.board || {}; gm.log = arr(gm.log); gm.hist = arr(gm.hist);
    gm.racks = gm.racks || {}; gm.order.forEach(function (u) { gm.racks[u] = arr(gm.racks[u]); });
    gm.scores = gm.scores || {}; gm.idle = gm.idle || 0; gm.moveNo = gm.moveNo || 0; gm.turn = gm.turn || 0;
    gm.gone = gm.gone || {}; gm.used = gm.used || {};
    return gm;
  }
  /* นาฬิกาเวลารวม: บวกเวลาที่ผู้เล่นตานี้ใช้ไป (มิลลิวินาที) */
  function chargeTime(gm, now) {
    var u = gm.order[gm.turn];
    if (u && now && gm.turnStart) { gm.used = gm.used || {}; gm.used[u] = (gm.used[u] || 0) + Math.max(0, now - gm.turnStart); }
  }
  /* โหมดเวลารวม: คะแนนที่ถูกหักเพราะใช้เวลาเกิน (นาทีละ 10 เศษวินาทีปัดเป็น 1 นาที) */
  function timePenalty(gm, u) {
    var t = gm.time;
    if (!t || t.mode !== 'total' || t.over !== 'penalty') return 0;
    var o = ((gm.used || {})[u] || 0) - (t.ms || 0);
    return o > 0 ? 10 * Math.ceil(o / 60000) : 0;
  }
  /* ผู้เล่นที่ยังอยู่ในเกม (ไม่นับคนที่ออกจากเกมเกินเวลาจนแพ้) */
  function active(gm) { var g = gm.gone || {}; return gm.order.filter(function (u) { return !g[u]; }); }
  function pushLog(gm, e) { gm.log.push(e); if (gm.log.length > 40) gm.log = gm.log.slice(-40); gm.last = e; }
  /* บันทึกทุกตาไว้ดูย้อนหลัง (ไม่ตัดทิ้ง): {u, t: play|pass|timeout|x|resign|forfeit, p: "r_c:k:f;…", s: คะแนน} */
  function pushHist(gm, e) { gm.hist = arr(gm.hist); gm.hist.push(e); }
  function histTiles(pl) { return pl.map(function (q) { return q.r + '_' + q.c + ':' + q.k + ':' + q.f; }).join(';'); }
  function parseTiles(p) { return String(p || '').split(';').filter(Boolean).map(function (x) { var a = x.split(':'), rc = a[0].split('_'); return { r: +rc[0], c: +rc[1], k: a[1], f: a.slice(2).join(':') }; }); }
  function nextTurn(gm, now) {
    var g = gm.gone || {}, n = gm.order.length;
    for (var k = 1; k <= n; k++) { var t = (gm.turn + k) % n; if (!g[gm.order[t]]) { gm.turn = t; break; } }
    gm.moveNo++; gm.turnStart = now || 0;
  }

  function finish(gm, reason, outUid) {
    var adj = {};
    gm.order.forEach(function (u) { adj[u] = 0; });
    var act = active(gm);
    if (reason === 'out') {
      var sum = 0;
      act.forEach(function (u) { if (u !== outUid) sum += rackPts(gm.racks[u]); });
      adj[outUid] = 2 * sum;
    } else if (reason === 'idle') {
      act.forEach(function (u) { adj[u] = -rackPts(gm.racks[u]); });
    }
    var pen = {};
    act.forEach(function (u) { var p = timePenalty(gm, u); if (p) { pen[u] = p; adj[u] -= p; } });
    gm.order.forEach(function (u) { gm.scores[u] = (gm.scores[u] || 0) + adj[u]; });
    gm.over = { reason: reason, by: outUid || '', adj: adj };
    if (Object.keys(pen).length) gm.over.pen = pen;
  }
  function afterIdle(gm, now) {
    gm.idle++;
    if (gm.idle >= 3 * active(gm).length) { finish(gm, 'idle'); return; }
    nextTurn(gm, now);
  }

  /* ลงเบี้ย: placements = [{i (ตำแหน่งในแป้น), r, c, f}] */
  function applyPlay(gm, uid, placements, now) {
    norm(gm);
    if (gm.over) return { err: 'เกมจบแล้ว' };
    if (gm.order[gm.turn] !== uid) return { err: 'ยังไม่ถึงตาของคุณ' };
    var rack = gm.racks[uid], seen = {};
    var pl = [];
    for (var i = 0; i < placements.length; i++) {
      var p = placements[i];
      if (seen[p.i] || p.i < 0 || p.i >= rack.length) return { err: 'เบี้ยในแป้นไม่ตรงกัน ลองเก็บคืนแล้ววางใหม่' };
      seen[p.i] = 1;
      pl.push({ r: p.r, c: p.c, k: rack[p.i], f: p.f });
    }
    var v = validateMove(gm.board, pl, gm.level);
    if (!v.ok) return { err: v.err };
    pl.forEach(function (q) { gm.board[q.r + '_' + q.c] = { k: q.k, f: q.f }; });
    gm.racks[uid] = rack.filter(function (_, j) { return !seen[j]; });
    var draw = Math.min(pl.length, gm.bag.length);
    gm.racks[uid] = gm.racks[uid].concat(gm.bag.splice(gm.bag.length - draw, draw));
    gm.scores[uid] = (gm.scores[uid] || 0) + v.score;
    gm.idle = 0;
    chargeTime(gm, now);
    pushHist(gm, { u: uid, t: 'play', p: histTiles(pl), s: v.score, n: gm.moveNo });
    pushLog(gm, { uid: uid, type: 'play', text: v.eqs.map(function (e) { return e.text; }).join('  |  '), score: v.score, bingo: v.bingo, cells: pl.map(function (q) { return q.r + '_' + q.c; }), ts: now || 0 });
    if (!gm.bag.length && !gm.racks[uid].length) finish(gm, 'out', uid);
    else nextTurn(gm, now);
    return { ok: true, result: v };
  }
  function applyPass(gm, uid, now, type) {
    norm(gm);
    if (gm.over) return { err: 'เกมจบแล้ว' };
    if (gm.order[gm.turn] !== uid) return { err: 'ยังไม่ถึงตาของคุณ' };
    chargeTime(gm, now);
    pushHist(gm, { u: uid, t: type || 'pass', n: gm.moveNo });
    pushLog(gm, { uid: uid, type: type || 'pass', ts: now || 0 });
    afterIdle(gm, now);
    return { ok: true };
  }
  /* เปลี่ยนเบี้ย: idxs = ตำแหน่งในแป้น 1–8 ตัว */
  function applyExchange(gm, uid, idxs, now) {
    norm(gm);
    if (gm.over) return { err: 'เกมจบแล้ว' };
    if (gm.order[gm.turn] !== uid) return { err: 'ยังไม่ถึงตาของคุณ' };
    if (gm.bag.length < MIN_BAG_EXCHANGE) return { err: 'เบี้ยในถุงเหลือไม่ถึง 5 ตัว เปลี่ยนเบี้ยไม่ได้' };
    var rack = gm.racks[uid], set = {};
    idxs.forEach(function (i) { if (i >= 0 && i < rack.length) set[i] = 1; });
    var n = Object.keys(set).length;
    if (n < 1) return { err: 'เลือกเบี้ยที่ต้องการเปลี่ยนอย่างน้อย 1 ตัว' };
    var out = rack.filter(function (_, j) { return set[j]; });
    var keep = rack.filter(function (_, j) { return !set[j]; });
    var fresh = gm.bag.splice(gm.bag.length - n, n);
    gm.bag = shuffle(gm.bag.concat(out));
    gm.racks[uid] = keep.concat(fresh);
    chargeTime(gm, now);
    pushHist(gm, { u: uid, t: 'x', c: n, n: gm.moveNo });
    pushLog(gm, { uid: uid, type: 'exchange', count: n, ts: now || 0 });
    afterIdle(gm, now);
    return { ok: true };
  }

  /* ผู้เล่นออกจากเกมเกินเวลา หรือกดยอมแพ้ (why = 'resign') → แพ้และถูกตัดออก คนที่เหลือเล่นต่อ
     isHuman(uid) บอกว่าเป็นคน (ไม่ใช่บอท) ถ้าเหลือผู้เล่นคนเดียว หรือไม่เหลือคนจริงเลย เกมจบ */
  function applyForfeit(gm, uid, now, isHuman, why) {
    norm(gm);
    if (gm.over) return { err: 'เกมจบแล้ว' };
    if (gm.order.indexOf(uid) < 0 || gm.gone[uid]) return { err: 'ผู้เล่นนี้ออกจากเกมแล้ว' };
    var resign = why === 'resign';
    gm.gone[uid] = now || 1;
    gm.goneWhy = gm.goneWhy || {}; gm.goneWhy[uid] = resign ? 'resign' : 'away';
    pushHist(gm, { u: uid, t: resign ? 'resign' : 'forfeit', n: gm.moveNo });
    pushLog(gm, { uid: uid, type: resign ? 'resign' : 'forfeit', ts: now || 0 });
    var act = active(gm), humans = act.filter(function (u) { return !isHuman || isHuman(u); });
    if (act.length <= 1 || !humans.length) { gm.moveNo++; finish(gm, resign ? 'resign' : 'forfeit', uid); return { ok: true, ended: true }; }
    if (gm.order[gm.turn] === uid) { chargeTime(gm, now); nextTurn(gm, now); }
    else gm.moveNo++;
    return { ok: true };
  }

  /* ---------- สมาชิก: XP และ Level 1–99 ----------
     Level L ต้องมี XP สะสม 25 × L × (L − 1)  (Lv2 = 50, Lv10 = 2,250, Lv99 = 242,550) */
  var LV_MAX = 99;
  function xpNeed(L) { return 25 * L * (L - 1); }
  function levelOf(xp) {
    xp = Math.max(0, +xp || 0);
    var L = Math.floor((1 + Math.sqrt(1 + xp / 6.25)) / 2);
    while (L < LV_MAX && xpNeed(L + 1) <= xp) L++;
    while (L > 1 && xpNeed(L) > xp) L--;
    return Math.min(LV_MAX, Math.max(1, L));
  }
  /* XP ที่ได้จาก 1 เกม: เล่นจบ 20 + ชนะ 30 + คะแนน/10 (ไม่เกิน 50) + บิงโกละ 10 (ไม่เกิน 3 ครั้ง)
     เกมกับบอทได้ครึ่งเดียว · ยอมแพ้/ออกเกิน 5 นาที หรือลงสมการไม่ถึง 2 ครั้ง ไม่ได้ XP */
  function xpFor(gm, uid, bot) {
    if (!gm || !gm.over || arr(gm.order).indexOf(uid) < 0) return 0;
    if (gm.gone && gm.gone[uid]) return 0;
    var log = arr(gm.log), score = (gm.scores || {})[uid] || 0;
    var plays = log.filter(function (e) { return e && e.uid === uid && e.type === 'play'; });
    if (plays.length < 2 && !(log.length >= 40 && score > 0)) return 0;
    var g = gm.gone || {}, act = arr(gm.order).filter(function (u) { return !g[u]; });
    var best = Math.max.apply(null, act.map(function (u) { return (gm.scores || {})[u] || 0; }));
    var bingo = plays.filter(function (e) { return e.bingo; }).length;
    var xp = 20 + (score >= best ? 30 : 0) + Math.min(50, Math.max(0, Math.floor(score / 10))) + 10 * Math.min(3, bingo);
    return bot ? Math.round(xp / 2) : xp;
  }

  var API = {
    LV_MAX: LV_MAX, xpNeed: xpNeed, levelOf: levelOf, xpFor: xpFor,
    N: N, RACK: RACK, BINGO: BINGO, TILESET: TILESET, TILESETS: TILESETS, LEVELS: LEVELS, tilesetOf: tilesetOf, PTS: PTS, LAYOUT: LAYOUT,
    premium: premium, facesFor: facesFor, needsChoice: needsChoice, show: show, label: label, isNum: isNum,
    checkEquation: checkEquation, eqText: eqText, validateMove: validateMove,
    newGame: newGame, norm: norm, applyPlay: applyPlay, applyPass: applyPass, applyExchange: applyExchange, applyForfeit: applyForfeit, active: active, timePenalty: timePenalty,
    rackPts: rackPts, arr: arr, parseTiles: parseTiles, histTiles: histTiles, rank: rank, MIN_BAG_EXCHANGE: MIN_BAG_EXCHANGE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else g.AMATH = API;
})(typeof window !== 'undefined' ? window : globalThis);
