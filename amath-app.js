/* A-MATH ออนไลน์ — หน้าจอและการเชื่อม Firebase Realtime Database */
(function () {
  'use strict';
  var A = window.AMATH;
  var COLORS = ['#e74c3c', '#2f86d6', '#16a085', '#9b59b6'];
  function $(id) { return document.getElementById(id); }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------------- ฐานข้อมูล ---------------- */
  var cfg = window.AKP_FIREBASE_CONFIG || {};
  var useFb = !!(cfg.apiKey && cfg.databaseURL && window.firebase && firebase.database && firebase.auth);
  var DB = useFb ? fbDB() : localDB();
  /* เล่นคนเดียวกับบอทใช้ฐานข้อมูลในเครื่องเสมอ (ไม่ต้องต่ออินเทอร์เน็ต) */
  var LDB = useFb ? localDB() : DB;
  function D() { return S.solo ? LDB : DB; }
  function rootP() { return S.solo ? 'amath/solo/' : 'amath/rooms/'; }

  function fbDB() {
    firebase.initializeApp(cfg);
    var db = firebase.database(), auth = firebase.auth(), offset = 0, online = false, sleepT = null;
    /* ประหยัดการเชื่อมต่อ (Firebase แบบฟรีรับพร้อมกันได้ 100): เริ่มแบบออฟไลน์
       เชื่อมต่อเมื่อต้องใช้ฐานข้อมูล และตัดเมื่อกลับหน้าแรก/ฝึกกับบอท */
    db.goOffline();
    db.ref('.info/serverTimeOffset').on('value', function (s) { offset = s.val() || 0; });
    function wake() { clearTimeout(sleepT); sleepT = null; if (!online) { online = true; db.goOnline(); } }
    return {
      local: false,
      wake: wake,
      sleepSoon: function (ok) {
        clearTimeout(sleepT);
        sleepT = setTimeout(function () { if (online && (!ok || ok())) { online = false; db.goOffline(); } }, 8000);
      },
      ready: function () {
        return new Promise(function (res, rej) {
          var un = auth.onAuthStateChanged(function (u) {
            if (u) { un(); res(u.uid); }
            else auth.signInAnonymously().catch(function (e) { un(); rej(e); });
          });
        });
      },
      on: function (path, cb, quiet) {
        wake();
        var r = db.ref(path), f = function (s) { cb(s.val()); };
        r.on('value', f, function (e) { if (quiet) { console.warn(e); cb(null); return; } console.error(e); toast('เชื่อมต่อฐานข้อมูลไม่ได้: ' + e.message, true); });
        return function () { r.off('value', f); };
      },
      /* สถานะออนไลน์: อยู่ในเกม = ไม่มีค่า, หลุด/ปิดแอป = เซิร์ฟเวอร์บันทึกเวลาที่ออกให้อัตโนมัติ */
      presence: function (path) {
        wake();
        var conn = db.ref('.info/connected'), r = db.ref(path), TS = firebase.database.ServerValue.TIMESTAMP;
        var f = function (s) { if (s.val() === true) r.onDisconnect().set(TS).then(function () { return r.set(null); }).catch(function () { }); };
        conn.on('value', f);
        return function (left) { conn.off('value', f); try { r.onDisconnect().cancel(); r.set(left ? TS : null).catch(function () { }); } catch (e) { } };
      },
      get: function (path) { wake(); return db.ref(path).once('value').then(function (s) { return s.val(); }); },
      tx: function (path, fn) {
        wake();
        return db.ref(path).transaction(fn, null, false).then(function (r) { return { committed: r.committed, val: r.snapshot.val() }; });
      },
      now: function () { return Date.now() + offset; },
      set: function (path, v) { wake(); return db.ref(path).set(v); },
      push: function (path, v) { wake(); return db.ref(path).push(v); },
      onLast: function (path, n, cb, quiet) {
        wake();
        var q = db.ref(path).limitToLast(n), f = function (s) { cb(s.val()); };
        q.on('value', f, function (e) { if (quiet) { console.warn(e); cb(null); return; } toast('เชื่อมต่อฐานข้อมูลไม่ได้: ' + e.message, true); });
        return function () { q.off('value', f); };
      },
      dropOnLeave: function (path) { try { wake(); db.ref(path).onDisconnect().remove(); } catch (e) { } },
      /* นับคนที่เชื่อมต่ออยู่ในห้องเกม: มีค่าเมื่อเชื่อมต่อ เซิร์ฟเวอร์ลบให้เองเมื่อหลุด */
      live: function (path) {
        wake();
        var conn = db.ref('.info/connected'), r = db.ref(path), TS = firebase.database.ServerValue.TIMESTAMP;
        var f = function (s) { if (s.val() === true) r.onDisconnect().remove().then(function () { return r.set(TS); }).catch(function () { }); };
        conn.on('value', f);
        return function () { conn.off('value', f); try { r.onDisconnect().cancel(); r.remove().catch(function () { }); } catch (e) { } };
      },
      /* บันทึกหลายตำแหน่งพร้อมกันแบบทั้งหมดหรือไม่เลย ({'path': ค่า, ...}) */
      update: function (o) { wake(); return db.ref().update(o); },
      ts: function () { return firebase.database.ServerValue.TIMESTAMP; },
      /* n รายการที่ค่า child มากที่สุด (เรียงมากไปน้อย) */
      top: function (path, child, n) {
        wake();
        return db.ref(path).orderByChild(child).limitToLast(n).once('value').then(function (s) {
          var a = []; s.forEach(function (c) { var v = c.val() || {}; v.id = c.key; a.push(v); }); return a.reverse();
        });
      },
      /* บัญชีสมาชิก (อีเมลภายในระบบ ผู้ใช้ไม่เห็น) */
      authUser: function () { var u = auth.currentUser; return u ? { uid: u.uid, anon: u.isAnonymous } : null; },
      authCreate: function (email, pw) { return auth.createUserWithEmailAndPassword(email, pw).then(function (c) { return c.user.uid; }); },
      /* remember === false: ไม่จดจำ (ออกจากระบบเองเมื่อปิดเบราว์เซอร์/แอป) · ค่าอื่น: จดจำไว้ในเครื่อง */
      authSignIn: function (email, pw, remember) {
        var P = firebase.auth.Auth.Persistence;
        return auth.setPersistence(remember === false ? P.SESSION : P.LOCAL)
          .then(function () { return auth.signInWithEmailAndPassword(email, pw); }).then(function (c) { return c.user.uid; });
      },
      authOut: function () {
        return auth.signOut().then(function () { return auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL); })
          .then(function () { return auth.signInAnonymously(); }).then(function (c) { return c.user.uid; });
      }
    };
  }

  /* โหมดทดลองในเครื่อง: ใช้เมื่อยังไม่ได้ใส่ค่าเชื่อมต่อ Firebase (เปิดหลายแท็บในเครื่องเดียวแทนหลายคน) */
  function localDB() {
    var KEY = 'amath_local_db', subs = [], ch = null, tree = load();
    function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(tree)); } catch (e) { } }
    function parts(p) { return String(p).split('/').filter(Boolean); }
    function getAt(path) { var o = tree; var ps = parts(path); for (var i = 0; i < ps.length; i++) { if (o == null) return null; o = o[ps[i]]; } return o === undefined ? null : clone(o); }
    function setAt(path, v) {
      var ps = parts(path), o = tree;
      for (var i = 0; i < ps.length - 1; i++) {
        if (o[ps[i]] == null || typeof o[ps[i]] !== 'object') { if (v === null || v === undefined) return; o[ps[i]] = {}; }
        o = o[ps[i]];
      }
      if (v === null || v === undefined) delete o[ps[ps.length - 1]]; else o[ps[ps.length - 1]] = clone(v);
    }
    /* บันทึกเส้นทางที่อ่าน (ใช้ตรวจสอบโหมดผู้ชมในการทดสอบเท่านั้น) */
    function trace(kind, path) { if (window.__amathTrace) window.__amathTrace.push(kind + ' ' + path); }
    function fire() { subs.slice().forEach(function (s) { s.cb(getAt(s.path)); }); }
    try { if ('BroadcastChannel' in window) { ch = new BroadcastChannel('amath_local'); ch.onmessage = function () { tree = load(); fire(); }; } } catch (e) { }
    window.addEventListener('storage', function (e) { if (e.key === KEY) { tree = load(); fire(); } });
    var uid = sessionStorage.getItem('amath_local_uid');
    if (!uid) { uid = 'L' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('amath_local_uid', uid); }
    function setUid(u) { uid = u; sessionStorage.setItem('amath_local_uid', u); }
    function accts() { try { return JSON.parse(localStorage.getItem('amath_local_auth')) || {}; } catch (e) { return {}; } }
    return {
      local: true,
      ready: function () { return Promise.resolve(uid); },
      on: function (path, cb) { trace('on', path); var s = { path: path, cb: cb }; subs.push(s); setTimeout(function () { cb(getAt(path)); }, 0); return function () { subs = subs.filter(function (x) { return x !== s; }); }; },
      presence: function (path) {
        var put = function (v) { tree = load(); setAt(path, v); save(); if (ch) ch.postMessage(1); fire(); };
        var f = function () { put(Date.now()); };
        put(null); window.addEventListener('pagehide', f);
        return function (left) { window.removeEventListener('pagehide', f); put(left ? Date.now() : null); };
      },
      get: function (path) { trace('get', path); tree = load(); return Promise.resolve(getAt(path)); },
      tx: function (path, fn) {
        trace('tx', path);
        tree = load();
        var cur = getAt(path), r = fn(cur);
        if (r === undefined) return Promise.resolve({ committed: false, val: cur });
        setAt(path, r); save(); if (ch) ch.postMessage(1); fire();
        return Promise.resolve({ committed: true, val: getAt(path) });
      },
      now: function () { return Date.now(); },
      set: function (path, v) { tree = load(); setAt(path, v); save(); if (ch) ch.postMessage(1); fire(); return Promise.resolve(); },
      push: function (path, v) { tree = load(); var k = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); setAt(path + '/' + k, v); save(); if (ch) ch.postMessage(1); fire(); return Promise.resolve(k); },
      onLast: function (path, n, cb) {
        return this.on(path, function (v) { if (!v) { cb(v); return; } var o = {}; Object.keys(v).sort().slice(-n).forEach(function (k) { o[k] = v[k]; }); cb(o); });
      },
      dropOnLeave: function () { },
      live: function (path) {
        var put = function (v) { tree = load(); setAt(path, v); save(); if (ch) ch.postMessage(1); fire(); };
        var f = function () { put(null); };
        put(Date.now()); window.addEventListener('pagehide', f);
        return function () { window.removeEventListener('pagehide', f); put(null); };
      },
      wake: function () { }, sleepSoon: function () { },
      update: function (o) { tree = load(); Object.keys(o).forEach(function (p) { setAt(p, o[p]); }); save(); if (ch) ch.postMessage(1); fire(); return Promise.resolve(); },
      ts: function () { return Date.now(); },
      top: function (path, child, n) {
        tree = load(); var v = getAt(path) || {};
        return Promise.resolve(Object.keys(v).map(function (k) { var o = v[k] || {}; o.id = k; return o; })
          .sort(function (a, b) { return (b[child] || 0) - (a[child] || 0); }).slice(0, n));
      },
      /* จำลองบัญชีสมาชิกในเครื่อง (ใช้ทดสอบเมื่อยังไม่ได้ต่อ Firebase) */
      authUser: function () { return { uid: uid, anon: uid.charAt(0) !== 'M' }; },
      authCreate: function (email, pw) {
        var ac = accts();
        if (ac[email]) return Promise.reject({ code: 'auth/email-already-in-use' });
        if (String(pw).length < 6) return Promise.reject({ code: 'auth/weak-password' });
        ac[email] = { pw: pw, uid: 'M' + Math.random().toString(36).slice(2, 11) }; localStorage.setItem('amath_local_auth', JSON.stringify(ac));
        setUid(ac[email].uid); return Promise.resolve(uid);
      },
      authSignIn: function (email, pw) {
        var a = accts()[email];
        if (!a || a.pw !== pw) return Promise.reject({ code: 'auth/invalid-credential' });
        setUid(a.uid); return Promise.resolve(uid);
      },
      authOut: function () { setUid('L' + Math.random().toString(36).slice(2, 10)); return Promise.resolve(uid); }
    };
  }

  /* ธุรกรรมที่ต้องมีข้อมูลอยู่แล้ว: fn คืนค่าใหม่ หรือ {__err} เพื่อยกเลิก */
  function txOn(path, fn, allowEmpty) {
    var err = null;
    return D().tx(path, function (cur) {
      err = null;
      if (cur === null && allowEmpty) cur = {};
      else if (cur === null) { err = 'ไม่พบข้อมูลห้อง'; return null; }
      var out = fn(cur);
      if (out && out.__err) { err = out.__err; return; }
      return out === null ? null : clone(out);
    }).then(function (r) { return { ok: r.committed && !err, err: err, val: r.val }; })
      .catch(function (e) { return { ok: false, err: 'บันทึกไม่สำเร็จ: ' + (e && e.message || e) }; });
  }

  /* ---------------- เสียงประกอบ (สังเคราะห์ด้วย WebAudio ไม่ต้องมีไฟล์เสียง) ---------------- */
  var SFX = (function () {
    var ctx = null, muted = localStorage.getItem('amath_mute') === '1';
    function ac() {
      if (!ctx) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ctx = new C(); } catch (e) { return null; } }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    function tone(f, at, dur, type, vol, to) {
      var c = ac(); if (!c) return;
      var t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
    }
    function knock(at, vol, freq) {
      var c = ac(); if (!c) return;
      var t = c.currentTime + at, len = Math.floor(c.sampleRate * 0.07), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      var src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();
      src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = freq || 1400; bp.Q.value = 1.2; g.gain.value = vol || 0.6;
      src.connect(bp); bp.connect(g); g.connect(c.destination); src.start(t);
      tone(160, at, 0.09, 'sine', (vol || 0.6) * 0.5);
    }
    var lib = {
      pick: function () { tone(880, 0, 0.06, 'triangle', 0.12); },
      place: function () { knock(0, 0.55, 1500); },
      lift: function () { tone(520, 0, 0.08, 'triangle', 0.1, 760); },
      good: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.08, 0.22, 'triangle', 0.2); }); },
      drop: function () { for (var i = 0; i < 4; i++) knock(i * 0.09, 0.4, 1200 + i * 100); },
      error: function () { tone(210, 0, 0.18, 'sawtooth', 0.12, 150); tone(160, 0.16, 0.24, 'sawtooth', 0.12, 110); },
      turn: function () { tone(988, 0, 0.14, 'sine', 0.22); tone(1319, 0.14, 0.26, 'sine', 0.22); },
      soft: function () { tone(440, 0, 0.12, 'sine', 0.12); },
      tick: function () { tone(1600, 0, 0.035, 'square', 0.05); },
      bingo: function () { [523, 659, 784, 1047, 784, 1047, 1319].forEach(function (f, i) { tone(f, i * 0.1, 0.3, 'square', 0.09); tone(f / 2, i * 0.1, 0.3, 'triangle', 0.12); }); for (var i = 0; i < 6; i++) knock(0.7 + i * 0.12, 0.3, 3000); },
      lose: function () { [523, 466, 415, 349].forEach(function (f, i) { tone(f, i * 0.32, 0.55, 'triangle', 0.16, f * 0.94); }); tone(262, 1.3, 0.9, 'sine', 0.12, 220); },
      win: function () { [392, 523, 659, 784, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.16, 0.45, 'triangle', 0.2); tone(f * 1.5, i * 0.16, 0.4, 'sine', 0.06); }); for (var i = 0; i < 10; i++) knock(1.2 + i * 0.15, 0.25, 2600 + Math.random() * 1500); }
    };
    return {
      play: function (n) { if (!muted && lib[n]) try { lib[n](); } catch (e) { } },
      unlock: function () { if (!muted) ac(); },
      toggle: function () { muted = !muted; localStorage.setItem('amath_mute', muted ? '1' : '0'); if (!muted) ac(); return muted; },
      muted: function () { return muted; }
    };
  })();

  /* ---------------- แยกข้อมูลเกม: ส่วนเปิดเผย (game) กับส่วนลับ (secret: ถุงและเบี้ยในมือ) ----------------
     ผู้ชมอ่านได้เฉพาะ meta / players / game / watchers ตามกฎ Firebase จึงไม่เห็นเบี้ยของผู้เล่น */
  function splitInto(room, gm) {
    var pub = clone(gm);
    delete pub.bag; delete pub.racks;
    pub.rackCount = {}; gm.order.forEach(function (u) { pub.rackCount[u] = (gm.racks[u] || []).length; });
    pub.bagCount = gm.bag.length;
    room.game = pub;
    room.secret = { bag: gm.bag, racks: gm.racks };
    return room;
  }
  function fullGame(room) {
    var g = clone(room.game || {}), sec = room.secret || {};
    if (sec.bag !== undefined) g.bag = sec.bag;
    if (sec.racks !== undefined) g.racks = sec.racks;
    return A.norm(g);
  }
  function txGame(code, fn) {
    return txOn(rootP() + code, function (cur) {
      if (!cur.game) return { __err: 'ไม่พบเกม' };
      var g = fullGame(cur), r = fn(g);
      if (r && r.__err) return r;
      return splitInto(cur, g);
    });
  }

  /* ---------------- สถานะในเครื่อง ---------------- */
  var S = {
    uid: null, code: null, room: null, unsub: null,
    pending: [], sel: null, view: [], rackSig: '', exMode: false, exSel: {},
    seenMove: null, timeoutTried: -1, zoom: false, endShown: false, busy: false, built: false, use3D: false, selFrom: null, lastTickSec: -1, solo: false, botBusy: -1, watch: false, unsubs: []
  };

  /* ---------------- หน้าจอ ---------------- */
  function show(id) {
    ['scrHome', 'scrLobby', 'scrGame'].forEach(function (s) {
      var el = $(s), was = !el.classList.contains('hidden');
      el.classList.toggle('hidden', s !== id);
      if (s === id && !was) { el.classList.remove('screen-in'); void el.offsetWidth; el.classList.add('screen-in'); }
    });
  }
  /* ตัวเลขวิ่งนับขึ้น/ลง */
  function countTo(el, to) {
    var from = +(el.dataset.v || el.textContent) || 0; to = +to || 0;
    el.dataset.v = to;
    if (from === to) { el.textContent = to; return; }
    var t0 = performance.now(), d = 700;
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
    (function step() {
      var p = Math.min(1, (performance.now() - t0) / d), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    })();
  }
  function initial(n) { var c = Array.from(String(n || '?').replace(/^🤖\s*/, '')); if (!c.length) return '?'; return ('เแโใไ'.indexOf(c[0]) >= 0 && c[1] ? c[0] + c[1] : c[0]).toUpperCase(); }
  /* รูปโปรไฟล์ + Level ของสมาชิกในห้อง (อ่านจากตารางอันดับซึ่งกฎตรวจแล้วว่าตรงกับบัญชีจริง) */
  var MEMC = {};
  function meEntry(name, at) { var o = { name: name, joinedAt: at }; if (ME) o.pid = ME.pid; return o; }
  function memOf(u) {
    var p = S.room && S.room.players && S.room.players[u];
    if (!p || p.bot || !p.pid) return null;
    var c = MEMC[p.pid];
    if (c === undefined) {
      MEMC[p.pid] = null;
      DB.get('amath/ranks/' + p.pid).then(function (r) {
        if (!r) return;
        var info = { lv: A.levelOf(r.xp || 0), av: r.av, img: null };
        MEMC[p.pid] = info; patchMem(p.pid);
        if (r.av === 'img') avImg(p.pid, r.avv, 's').then(function (img) { if (img) { info.img = img; patchMem(p.pid); } });
      }, function () { }).then(function () { if (S.solo) DB.sleepSoon(function () { return S.solo || !S.code; }); });
      return null;
    }
    return c;
  }
  function pAvatar(u, name, color, bot) {
    if (isTeamId(u)) return '<span class="avatar tav" style="--c:' + color + '">' + TEAM_L[u] + '</span>';
    var m = memOf(u); if (!m) return avatarHTML(name, color, bot);
    var p = preset(m.av), pid = S.room.players[u].pid;
    return '<span class="avatar pav' + topCls(pid) + '" data-tp="' + esc(pid) + '" style="--c:' + color + ';' + (m.av === 'img' && m.img ? '' : 'background:linear-gradient(140deg,' + p[1] + ',' + p[2] + ')') + '">' +
      (m.av === 'img' && m.img ? '<img src="' + esc(m.img) + '" alt="">' : p[0]) + '</span>';
  }
  function pLv(u) { var m = memOf(u); return m ? ' <span class="lvb ' + lvTier(m.lv) + '">Lv ' + m.lv + '</span>' : ''; }
  /* ข้อมูลสมาชิกมาถึงทีหลัง: แก้เฉพาะรูปและป้าย Level ในรายการที่แสดงอยู่ */
  function patchMem(pid) {
    var m = MEMC[pid]; if (!m || !S.room || !S.room.players) return;
    Object.keys(S.room.players).forEach(function (u) {
      if (S.room.players[u].pid !== pid) return;
      Array.prototype.forEach.call(document.querySelectorAll('#lbPlayers [data-u="' + u + '"], #gPlayers [data-u="' + u + '"], #gLive [data-u="' + u + '"]'), function (el) {
        var av = el.querySelector('.avatar');
        if (av) av.outerHTML = pAvatar(u, '', (av.style.getPropertyValue('--c') || '#475569').trim(), false);
        var nm = el.querySelector('.nm, .lname');
        if (nm) { var old = nm.querySelector('.lvb'); if (old) old.remove(); var small = nm.querySelector('small'); var t = document.createElement('span'); t.innerHTML = pLv(u); var b = t.querySelector('.lvb'); if (b) { if (small) nm.insertBefore(b, small); else nm.appendChild(b); } }
      });
    });
  }
  function avatarHTML(name, color, bot) { return '<span class="avatar" style="--c:' + color + '">' + (bot ? '🤖' : esc(initial(name))) + '</span>'; }
  function modal(id, on) { $(id).classList.toggle('hidden', !on); }
  var toastT = null;
  function toast(m, err) {
    var t = $('toast'); t.textContent = m; t.classList.toggle('err', !!err); t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.add('hidden'); }, err ? 4200 : 3200);
  }
  function homeMsg(m) {
    $('homeMsg').textContent = m || '';
    /* เข้าห้องจากลิงก์เชิญ/QR: แจ้งปัญหาเป็นแถบแจ้งเตือนให้เห็นทันที (เช่น ห้องเต็ม ไม่พบห้อง) */
    if (S.linkJoin && m && m !== 'กำลังเข้าห้อง…' && m !== 'กำลังเชื่อมต่อ…') { S.linkJoin = false; toast(m, true); }
  }
  var cfCb = null;
  function confirmBox(title, text, cb, labels) {
    $('cfTitle').textContent = title; $('cfText').textContent = text; cfCb = cb;
    $('cfOk').textContent = (labels && labels.ok) || 'ตกลง'; $('cfCancel').textContent = (labels && labels.cancel) || 'ยกเลิก';
    modal('mdConfirm', true);
  }
  /* ---------- จำกัดจำนวนคนในห้องเกมออนไลน์พร้อมกัน (กันเกินโควตา 100 การเชื่อมต่อของ Firebase แบบฟรี) ---------- */
  var LIVE_DEF = 85;
  function clampLive(v) { v = Math.round(+v || LIVE_DEF); return Math.max(10, Math.min(100, v)); }
  function liveStart() { liveStop(); if (S.solo || !S.uid) return; S.liveStop = DB.live('amath/live/' + S.uid); }
  function liveStop() { var f = S.liveStop; S.liveStop = null; if (f) f(); }
  /* ตรวจก่อนเข้าห้องใหม่: ถ้าเต็มแล้วแจ้งให้รอ หรือฝึกกับบอทไปก่อน (คนที่อยู่ในห้องเดิมกลับเข้าได้เสมอ) */
  function liveGate() {
    if (S.solo) return Promise.resolve(true);
    return Promise.all([DB.get('amath/live'), DB.get('amath/config/maxLive')]).then(function (r) {
      var n = Object.keys(r[0] || {}).filter(function (k) { return k !== S.uid; }).length, max = clampLive(r[1]);
      if (n < max) return true;
      homeMsg('');
      confirmBox('⏳ ผู้เล่นออนไลน์เต็มแล้ว', 'ตอนนี้มีผู้ใช้อยู่ในห้องเกม ' + n + ' คน (ระบบรับได้ครั้งละ ' + max + ' คน เพื่อไม่ให้กระทบคนที่กำลังเล่นอยู่) ลองใหม่อีกสักครู่ หรือฝึกกับบอทไปก่อน',
        function () { openSolo(); }, { ok: '🤖 ฝึกกับบอท', cancel: 'ตกลง' });
      DB.sleepSoon(function () { return !S.code; });
      return false;
    }, function () { return true; });
  }

  /* สิทธิ์สร้างห้อง: ผู้ดูแล (ครู) สร้างได้เสมอ นักเรียนสร้างได้เมื่อครูเปิดสวิตช์ในหน้าผู้ดูแล */
  function loadAccess() {
    return Promise.all([DB.get('amath/config'), DB.get('amath/admins/' + S.uid)]).then(function (r) {
      var cfg = r[0] || {};
      S.isAdmin = !!r[1]; applyOpts(cfg);
      /* โหมดทดลองในเครื่อง: ถ้ายังไม่ได้ตั้งค่า ให้สร้างห้องได้ (ไว้ทดลอง) */
      S.allowCreate = cfg.allowCreate === undefined || cfg.allowCreate === null ? !!DB.local : !!cfg.allowCreate;
      showAccess();
      return S.isAdmin || S.allowCreate;
    }, function () { S.isAdmin = false; S.allowCreate = !!DB.local; showAccess(); return S.allowCreate; });
  }
  function showAccess() {
    var can = !!(S.isAdmin || S.allowCreate);
    $('btnCreate').classList.toggle('hidden', !can);
    $('btnOrg').classList.toggle('hidden', !can);
    $('noCreate').classList.toggle('hidden', can);
    $('lnkAdmin').textContent = S.isAdmin ? '🔐 หน้าผู้ดูแล' : '🔐 สำหรับครู (ผู้ดูแล)';
  }
  function createDenied() { homeMsg('ตอนนี้ครูยังไม่เปิดให้สร้างห้อง เข้าห้องด้วยรหัสที่ได้รับ หรือฝึกกับบอทได้เลย'); }
  function onCreateError(e, retry) {
    if (/permission/i.test(String(e && e.message || e))) loadAccess().then(function (ok) { if (ok) retry(); else createDenied(); });
    else homeMsg('สร้างห้องไม่สำเร็จ: ' + (e.message || e));
  }
  function myName() { return ($('inName').value || '').trim().slice(0, 16); }

  /* ---------------- หน้าแรก ---------------- */
  function createRoom() {
    var name = myName();
    if (!name) { homeMsg('กรุณาพิมพ์ชื่อก่อน'); return; }
    if (!S.isAdmin && !S.allowCreate) { createDenied(); return; }
    localStorage.setItem('amath_name', name);
    S.solo = false;
    homeMsg('กำลังสร้างห้อง…');
    var tries = 0;
    liveGate().then(function (ok) { if (ok) attempt(); });
    function attempt() {
      if (tries++ >= 8) { homeMsg('สร้างห้องไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
      var code = String(1000 + Math.floor(Math.random() * 9000)), now = D().now();
      D().tx(rootP() + code, function (cur) {
        if (cur) return;
        var pl = {}; pl[S.uid] = meEntry(name, now);
        return { meta: { host: S.uid, status: 'lobby', createdAt: now, timeLimit: 180, assist: true }, players: pl };
      }).then(function (r) {
        if (r.committed && r.val && r.val.meta && r.val.meta.host === S.uid && r.val.meta.createdAt === now) enter(code);
        else attempt();
      }).catch(function (e) { onCreateError(e, attempt); });
    }
  }

  function joinRoom(code, silent) {
    var name = myName();
    code = String(code || '').trim();
    if (!/^\d{4}$/.test(code)) { if (!silent) homeMsg('กรุณากรอกรหัสห้อง 4 หลัก'); return; }
    if (!name && !silent) { homeMsg('กรุณาพิมพ์ชื่อก่อน'); return; }
    if (!silent) { localStorage.setItem('amath_name', name); homeMsg('กำลังเข้าห้อง…'); S.solo = false; }
    S.watch = false;
    /* อ่านเฉพาะส่วนที่ทุกคนอ่านได้ (meta, players) */
    Promise.all([D().get(rootP() + code + '/meta'), D().get(rootP() + code + '/players')]).then(function (res) {
      var meta = res[0], players = res[1] || {};
      if (!meta) { if (!silent) homeMsg('ไม่พบห้องรหัสนี้'); else localStorage.removeItem('amath_room'); return; }
      var mine = players[S.uid];
      if (silent && !mine) { localStorage.removeItem('amath_room'); return; }
      if (meta.chal && !mine && !(ME && (meta.chalA === ME.pid || meta.chalB === ME.pid))) { homeMsg('ห้องนี้เป็นห้องท้าแข่งเฉพาะ 2 คน กด 👁 เข้าชม เพื่อดูการแข่งขันได้'); return; }
      if (!mine && meta.status !== 'lobby') { homeMsg('ห้องนี้เริ่มเกมไปแล้ว กด 👁 เข้าชม เพื่อดูการแข่งขันได้'); return; }
      return (mine ? Promise.resolve(true) : liveGate()).then(function (ok) { if (ok) return joinTx(); });
      function joinTx() { return txOn(rootP() + code + '/players', function (cur) {
        if (cur[S.uid]) { if (name) cur[S.uid].name = name; if (ME) cur[S.uid].pid = ME.pid; else delete cur[S.uid].pid; return cur; }
        if (Object.keys(cur).length >= 4) return { __err: 'ห้องนี้เต็มแล้ว (4 ที่) กด 👁 เข้าชม เพื่อดูการแข่งขันได้' };
        cur[S.uid] = meEntry(name, D().now());
        return cur;
      }, true).then(function (r) {
        if (r.ok) enter(code); else if (!silent) homeMsg(r.err || 'เข้าห้องไม่สำเร็จ');
      }); }
    }).catch(function (e) { if (!silent) homeMsg('เข้าห้องไม่สำเร็จ: ' + (e.message || e)); });
  }

  /* ---------- โหมดผู้ชม: อ่านเฉพาะ meta / players / game / watchers ไม่อ่านส่วนลับ ---------- */
  function watchRoom(code, silent) {
    code = String(code || '').trim();
    if (!/^\d{4}$/.test(code)) { if (!silent) homeMsg('กรุณากรอกรหัสห้อง 4 หลัก'); return; }
    S.solo = false;
    D().get(rootP() + code + '/meta').then(function (meta) {
      if (!meta) { if (!silent) homeMsg('ไม่พบห้องรหัสนี้'); else localStorage.removeItem('amath_room'); return; }
      homeMsg('');
      if (meta.organizer && meta.host === S.uid) { enterOrg(code); return; }
      if (silent) { enterWatch(code); return; }
      return liveGate().then(function (ok) { if (ok) enterWatch(code); });
    }).catch(function (e) { if (!silent) homeMsg('เข้าชมไม่สำเร็จ: ' + (e.message || e)); });
  }
  function enterWatch(code) {
    leaveSub();
    resetLocal(code);
    S.watch = true; S.org = false;
    localStorage.setItem('amath_room', code); localStorage.setItem('amath_solo', '0'); localStorage.setItem('amath_watch', '1'); localStorage.removeItem('amath_org');
    var wpath = rootP() + code + '/watchers/' + S.uid;
    D().set(wpath, { name: myName() || 'ผู้ชม', ts: D().now() }); D().dropOnLeave(wpath);
    var parts = {}, got = {};
    ['meta', 'players', 'game', 'watchers', 'presence'].forEach(function (k) {
      S.unsubs.push(D().on(rootP() + code + '/' + k, function (v) {
        parts[k] = v; got[k] = 1;
        if (!got.meta || !got.players || !got.game || !got.watchers) return;
        onRoom(parts.meta ? { meta: parts.meta, players: parts.players || {}, game: parts.game, watchers: parts.watchers, presence: parts.presence || {} } : null);
      }, k === 'presence'));
    });
    S.leaveWatch = function () { D().set(wpath, null); };
    startChat(code); liveStart();
  }
  function resetLocal(code) {
    if (S.drag) cancelDrag(false);
    S.code = code; S.room = null; S.pending = []; S.sel = null; S.rackSig = ''; S.exMode = false; S.exSel = {}; S.turnKey = null;
    S.seenMove = null; S.endShown = false; S.timeoutTried = -1; S.botBusy = -1; S.prevRackLen = 0; S.fresh = {}; S.lastAnnounce = 0; S.fxUntil = 0;
    if (S.use3D) window.AMATH3D.reset();
  }

  function enter(code) {
    S.linkJoin = false;
    homeMsg('');
    leaveSub();
    resetLocal(code);
    S.watch = false; S.org = false;
    localStorage.setItem('amath_room', code);
    localStorage.setItem('amath_solo', S.solo ? '1' : '0');
    localStorage.setItem('amath_watch', '0'); localStorage.removeItem('amath_org');
    S.unsub = D().on(rootP() + code, onRoom);
    startPresence(code); liveStart();
    if (!S.solo) startChat(code);
  }
  /* ---------- สถานะผู้เล่น (เขียว = อยู่ในเกม, แดง = ออก) และการแพ้เมื่อออกเกิน 5 นาที ---------- */
  var AWAY_LIMIT = 5 * 60 * 1000;
  function startPresence(code) {
    stopPresence(false);
    if (S.solo) return;
    var path = rootP() + code + '/presence/' + S.uid, my = {};
    S.stopPres = my;
    /* จำเวลาที่ออกครั้งก่อนไว้ก่อน (ถ้ากลับมาช้าเกิน 5 นาที จะถูกตัดสินแพ้) */
    D().get(path).then(function (v) {
      if (S.stopPres !== my) return;
      S.selfOff = typeof v === 'number' ? v : null;
      my.stop = D().presence(path);
    }, function () { if (S.stopPres === my) my.stop = D().presence(path); });
  }
  function stopPresence(left) {
    var p = S.stopPres; S.stopPres = null;
    if (p && p.stop) p.stop(left);
  }
  function isHumanIn(room) { return function (u) { if (isTeamId(u)) return teamOn(room); var p = room.players && room.players[u]; return !!p && !p.bot; }; }
  function awayOf(room, u, now) {
    /* ทีม: ออกจากเกมเมื่อสมาชิกทุกคนออก (นับเวลาจากคนที่ออกทีหลังสุด) */
    if (isTeamId(u)) {
      var ms = teamMembers(u, room), last = 0;
      if (!ms.length) return null;
      for (var i = 0; i < ms.length; i++) { var o = awayOf(room, ms[i], now); if (!o) return null; last = Math.max(last, o); }
      return last;
    }
    if (u === S.uid && !S.watch) return S.selfOff && now - S.selfOff >= AWAY_LIMIT ? S.selfOff : null;
    var v = room.presence && room.presence[u];
    return typeof v === 'number' ? v : null;
  }
  /* คนที่ออกเกิน 5 นาที (ออกนานที่สุดก่อน) */
  function forfeitCandidate(room, now) {
    var gm = room.game; if (!gm || gm.over || !room.meta || room.meta.status !== 'playing') return null;
    var gone = gm.gone || {}, best = null, human = isHumanIn(room);
    A.arr(gm.order).forEach(function (u) {
      if (!human(u) || gone[u]) return;
      var off = awayOf(room, u, now);
      if (off && now - off >= AWAY_LIMIT && (!best || off < best.off)) best = { uid: u, off: off };
    });
    return best;
  }
  function checkForfeit() {
    if ((S.watch && !S.org) || S.solo || !S.room || !S.code) return;
    var now = D().now(), gm = S.room.game;
    if (S.selfOff && (now - S.selfOff < AWAY_LIMIT || (gm && gm.gone && gm.gone[me()]) || (gm && gm.over))) S.selfOff = null;
    var c = forfeitCandidate(S.room, now); if (!c) return;
    var key = c.uid + ':' + c.off; if (S.forfeitTry === key) return; S.forfeitTry = key;
    var code = S.code;
    txOn(rootP() + code, function (cur) {
      if (!cur.game) return { __err: 'skip' };
      var cc = forfeitCandidate(cur, D().now()); if (!cc || cc.uid !== c.uid) return { __err: 'skip' };
      var g = fullGame(cur), r = A.applyForfeit(g, cc.uid, D().now(), isHumanIn(cur));
      if (r.err) return { __err: r.err };
      return splitInto(cur, g);
    }).then(function (r) { if (r.ok && (c.uid === S.uid || c.uid === me())) S.selfOff = null; if (!r.ok) S.forfeitTry = null; });
  }
  function leaveSub() {
    liveStop();
    if (S.unsub) { S.unsub(); S.unsub = null; }
    S.unsubs.forEach(function (f) { f(); }); S.unsubs = [];
    if (S.leaveWatch) { S.leaveWatch(); S.leaveWatch = null; }
  }
  function goHome(clear) {
    var gm0 = S.room && S.room.game, playing = !!(S.room && S.room.meta && S.room.meta.status === 'playing' && gm0 && !gm0.over && !(gm0.gone && gm0.gone[me()]));
    stopPresence(playing && !S.watch && !S.solo);
    leaveSub(); S.code = null; S.room = null; S.watch = false; S.selfOff = null; S.forfeitTry = null;
    document.body.classList.remove('watching');
    if (clear) { localStorage.removeItem('amath_room'); localStorage.removeItem('amath_solo'); localStorage.removeItem('amath_watch'); localStorage.removeItem('amath_org'); }
    S.org = false; closeChat(); updateChatUI();
    DB.sleepSoon(function () { return !S.code; });
    if (S.uid) loadAccess().then(function () { DB.sleepSoon(function () { return !S.code; }); });
    ['mdEnd', 'mdMenu', 'mdLog', 'mdPick', 'mdConfirm', 'mdBot'].forEach(function (m) { modal(m, false); });
    show('scrHome');
    showStats();
    loadTop10(T10.dirty); T10.dirty = false;
  }

  function onRoom(room) {
    if (!S.code) return;
    if (!room) { S.room = null; goHome(true); homeMsg('ห้องนี้ถูกปิดแล้ว'); return; }
    if (!S.watch && (!room.players || !room.players[S.uid])) { goHome(true); homeMsg('คุณไม่ได้อยู่ในห้องนี้แล้ว'); return; }
    S.room = room;
    document.body.classList.toggle('watching', S.watch);
    document.body.classList.toggle('organizer', !!S.org);
    if (room.meta.status === 'lobby') { show('scrLobby'); renderLobby(); }
    else { show('scrGame'); renderGame(); }
    updateChatUI(); paintReacts(room);
  }

  /* ---------- ห้องผู้คุมเกม: คนสร้างไม่ลงเล่น แต่คุมการตั้งค่า เริ่มเกม และรับชม ---------- */
  function createOrgRoom() {
    var name = myName();
    if (!name) { homeMsg('กรุณาพิมพ์ชื่อก่อน'); return; }
    if (!S.isAdmin && !S.allowCreate) { createDenied(); return; }
    localStorage.setItem('amath_name', name);
    S.solo = false;
    homeMsg('กำลังสร้างห้อง…');
    var tries = 0;
    liveGate().then(function (ok) { if (ok) attempt(); });
    function attempt() {
      if (tries++ >= 8) { homeMsg('สร้างห้องไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
      var code = String(1000 + Math.floor(Math.random() * 9000)), now = D().now();
      D().tx(rootP() + code, function (cur) {
        if (cur) return;
        return { meta: { host: S.uid, organizer: true, hostName: name, status: 'lobby', createdAt: now, timeLimit: 180, assist: true, timeMode: 'turn', totalMin: 22, overMode: 'penalty' } };
      }).then(function (r) {
        if (r.committed && r.val && r.val.meta && r.val.meta.host === S.uid && r.val.meta.createdAt === now) enterOrg(code);
        else attempt();
      }).catch(function (e) { onCreateError(e, attempt); });
    }
  }
  function enterOrg(code) {
    homeMsg('');
    leaveSub();
    resetLocal(code);
    S.watch = true; S.org = true; S.orgShow = false; $('opShow').checked = false;
    localStorage.setItem('amath_room', code); localStorage.setItem('amath_solo', '0'); localStorage.setItem('amath_watch', '1'); localStorage.setItem('amath_org', '1');
    S.unsub = D().on(rootP() + code, onRoom);
    startChat(code); liveStart();
  }
  function closeOrgRoom() {
    confirmBox('ปิดห้องนี้?', 'ผู้เล่นที่อยู่ในห้องรอจะถูกนำออกทั้งหมด', function () {
      var code = S.code;
      txOn(rootP() + code, function (cur) {
        if (cur.meta.host !== S.uid) return { __err: 'เฉพาะผู้คุมเกมปิดห้องได้' };
        if (cur.meta.status !== 'lobby') return { __err: 'เกมเริ่มไปแล้ว' };
        return null;
      }).then(function (r) { if (r.ok) { goHome(true); homeMsg('ปิดห้องแล้ว'); } else $('lbMsg').textContent = r.err || ''; });
    });
  }

  /* ---------------- ห้องรอ ---------------- */
  function sortedPlayers(room) {
    var p = room.players || {};
    return Object.keys(p).sort(function (a, b) { return (p[a].joinedAt || 0) - (p[b].joinedAt || 0); });
  }
  function renderLobby() {
    var room = S.room, isHost = (!S.watch || S.org) && room.meta.host === S.uid, ids = sortedPlayers(room), team = teamOn(room);
    /* โหมดทีม: เรียงตามทีม A → B → ยังไม่เลือก · คนที่เข้ามาใหม่จะถูกจัดเข้าทีมที่คนน้อยกว่าให้อัตโนมัติ */
    if (team) {
      var tr = function (u) { var t = teamOf(u, room); return t === 'tA' ? 0 : t === 'tB' ? 1 : 2; };
      ids = ids.slice().sort(function (a, b) { return tr(a) - tr(b); });
      if (!S.watch && room.players[S.uid] && !teamOf(S.uid, room) && S.autoTeam !== S.code + ':' + room.meta.createdAt) {
        S.autoTeam = S.code + ':' + room.meta.createdAt;
        pickTeam(S.uid, teamMembers('tA', room).length <= teamMembers('tB', room).length ? 'tA' : 'tB', true);
      }
    }
    $('lbOrg').classList.toggle('hidden', !room.meta.organizer);
    if (room.meta.organizer) $('lbOrg').textContent = '🎖 ผู้คุมเกม: ' + (room.meta.hostName || '') + (S.org ? ' (ฉัน)' : '');
    if (room.meta.chal) { $('lbOrg').classList.remove('hidden'); $('lbOrg').textContent = room.meta.tour ? '🏅 ' + (room.meta.chalN || '') : '⚔️ ห้องท้าแข่ง: ' + (room.meta.chalN || ''); }
    $('lbCode').textContent = S.code;
    paintShare(room);
    var key = JSON.stringify([ids, room.players, room.meta.host, isHost, team, room.meta.teams || null]);
    if (S.lobbyKey !== key) {
      S.lobbyKey = key;
      $('lbPlayers').innerHTML = ids.map(function (u, i) {
        var pl = room.players[u];
        var cls = (pl.pid && u !== S.uid ? 'mem ' : '') + (team ? 'tm-' + (teamOf(u, room) || 'none') : '');
        return '<li style="--i:' + i + '" data-u="' + esc(u) + '"' + (cls.trim() ? ' class="' + cls.trim() + '"' : '') + '>' + pAvatar(u, pl.name, team && teamOf(u, room) ? pcolor(u) : COLORS[i % 4], pl.bot) + '<span class="nm">' + esc(pl.name) + pLv(u) + (u === S.uid ? ' <small class="lv">(ฉัน)</small>' : '') +
          (pl.bot ? ' <small class="lv">' + esc(levelLabel(pl.level)) + '</small>' : '') + '</span>' +
          (team ? teamCtl(u, pl, isHost) : '') +
          (u === room.meta.host ? '<span class="host">👑 เจ้าของห้อง</span>' : '') +
          (pl.bot && isHost ? '<button class="rm" data-rm="' + esc(u) + '" title="ลบบอท">✕</button>' : '') + '</li>';
      }).join('') + (ids.length < 4 ? '<li class="empty">ว่าง ' + (4 - ids.length) + ' ที่</li>' : '');
    }
    $('lbCount').textContent = ids.length + '/4';
    $('lbWatch').textContent = '👁 ผู้ชม ' + Object.keys(room.watchers || {}).length;
    $('lbBotWrap').classList.toggle('hidden', !isHost || ids.length >= 4 || !!room.meta.chal || team);
    $('lbTeamWrap').classList.toggle('hidden', !isHost || !!room.meta.chal);
    $('lbTeam').checked = team;
    var ta = teamMembers('tA', room).length, tb = teamMembers('tB', room).length, hasBot = ids.some(function (u) { return room.players[u].bot; });
    $('lbTeamView').classList.toggle('hidden', !team);
    $('lbTeamView').textContent = team ? '👥 เล่นเป็นทีม (ทีมละ 1–2 คน รวมอย่างน้อย 3 คน) · ทีม A ' + ta + '/2 คน · ทีม B ' + tb + '/2 คน · แตะ A หรือ B เพื่อเลือกทีม' : '';
    $('lbTimeWrap').classList.toggle('hidden', !isHost);
    $('lbLevelWrap').classList.toggle('hidden', !isHost);
    $('lbLevel').value = lvOf(room.meta.level);
    $('lbLevelView').textContent = '📘 ระดับ A-MATH: ' + lvText(room.meta.level, true);
    $('lbAssistWrap').classList.toggle('hidden', !isHost);
    $('lbAssist').checked = room.meta.assist !== false;
    $('lbAssistView').textContent = isHost ? '' : (room.meta.assist !== false ? '✓ เปิดตัวช่วยตรวจสมการขณะวาง' : '✗ ปิดตัวช่วยตรวจสมการขณะวาง');
    $('lbTime').value = String(room.meta.timeLimit || 180);
    var tmode = room.meta.timeMode === 'total' ? 'total' : 'turn';
    $('lbTimeMode').value = tmode;
    $('lbTurnWrap').classList.toggle('hidden', tmode !== 'turn');
    $('lbTotalWrap').classList.toggle('hidden', tmode !== 'total');
    if (document.activeElement !== $('lbTotal')) $('lbTotal').value = String(clampMin(room.meta.totalMin, room.meta.level));
    $('lbOver').value = room.meta.overMode === 'skip' ? 'skip' : 'penalty';
    $('lbTimeView').textContent = isHost ? '' : timeText(room.meta);
    $('btnStart').classList.toggle('hidden', !isHost);
    if (team) {
      /* 2 ต่อ 2 หรือ 2 ต่อ 1 (ทุกคนต้องเลือกทีมแล้ว) */
      var teamOk = !hasBot && ta >= 1 && tb >= 1 && ta + tb >= 3 && ta + tb === ids.length;
      $('btnStart').disabled = !teamOk;
      $('btnStart').textContent = teamOk ? '▶ เริ่มเกมแบบทีม (' + Math.max(ta, tb) + ' ต่อ ' + Math.min(ta, tb) + ')' : hasBot ? 'โหมดทีมเล่นกับบอทไม่ได้ ลบบอทออกก่อน' : ta + tb < ids.length ? 'ให้ทุกคนเลือกทีมก่อน' : 'ต้องมีผู้เล่นอย่างน้อย 3 คน และมีทั้งทีม A และ B';
    } else {
      $('btnStart').disabled = ids.length < 2;
      $('btnStart').textContent = ids.length < 2 ? 'รอผู้เล่นอย่างน้อย 2 คน' : '▶ เริ่มเกม (' + ids.length + ' คน)';
    }
    $('lbWait').classList.toggle('hidden', isHost);
    var who = room.meta.organizer ? 'ผู้คุมเกม' : 'เจ้าของห้อง';
    $('lbWait').lastChild.textContent = S.watch ? ' คุณกำลังเข้าชม · รอ' + who + 'กดเริ่มเกม' : ' รอ' + who + 'กดเริ่มเกม';
    $('btnLeave').textContent = S.org ? 'ปิดห้อง' : S.watch ? 'ออกจากการชม' : 'ออกจากห้อง';
    updateChatUI();
  }
  /* ---------- QR และลิงก์เชิญเพื่อนเข้าห้อง (index.html?join=รหัส) ---------- */
  function joinLink(code) { return location.origin + location.pathname.replace(/[^/]*$/, '') + 'index.html?join=' + code; }
  function paintShare(room) {
    /* ห้องท้าแข่ง/ทัวร์นาเมนต์เป็นห้องเฉพาะคู่ ไม่ต้องเชิญคนอื่น */
    var on = !room.meta.chal;
    $('lbShare').classList.toggle('hidden', !on);
    if (!on || S.qrFor === S.code) return;
    var box = $('lbQr'), url = joinLink(S.code);
    if (!window.qrcode) { box.innerHTML = ''; return; }
    try {
      var q = window.qrcode(0, 'M'); q.addData(url); q.make();
      box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      box.setAttribute('aria-label', 'QR สำหรับเข้าห้อง ' + S.code);
      S.qrFor = S.code;
    } catch (e) { box.innerHTML = ''; }
  }
  function copyLink(url, ok) {
    try { navigator.clipboard.writeText(url).then(function () { toast(ok); }, function () { toast(url); }); } catch (e) { toast(url); }
  }
  function shareRoom() {
    var url = joinLink(S.code), text = 'มาเล่น A-MATH ด้วยกัน! รหัสห้อง ' + S.code;
    if (navigator.share) {
      navigator.share({ title: 'A-MATH ออนไลน์', text: text, url: url }).catch(function (e) { if (!e || e.name !== 'AbortError') copyLink(url, 'คัดลอกลิงก์เชิญแล้ว ส่งให้เพื่อนได้เลย'); });
    } else copyLink(url, 'คัดลอกลิงก์เชิญแล้ว ส่งให้เพื่อนได้เลย');
  }
  /* เปิดจากลิงก์เชิญ: มีชื่อแล้วเข้าห้องเลย · ยังไม่มีชื่อให้พิมพ์ชื่อก่อน */
  function openJoinLink(code) {
    try { history.replaceState(null, '', location.pathname); } catch (e) { }
    $('inCode').value = code; S.linkJoin = true;
    if (myName()) { S.solo = false; joinRoom(code); return true; }
    toast('พิมพ์ชื่อของคุณ แล้วกด เข้าร่วมเล่น เพื่อเข้าห้อง ' + code);
    var inp = $('inName'); inp.classList.add('need');
    try { inp.scrollIntoView({ block: 'center' }); } catch (e) { }
    inp.focus({ preventScroll: true });
    return true;
  }
  /* ปุ่มเลือกทีมในห้องรอ: แก้ทีมของตัวเองได้ · เจ้าของห้อง/ผู้คุมเกมจัดทีมให้ทุกคนได้ */
  function teamCtl(u, pl, isHost) {
    var t = teamOf(u), edit = !pl.bot && ((u === S.uid && !S.watch) || isHost);
    if (!edit) return '<span class="tmtag ' + (t || 'none') + '">' + (t ? 'ทีม ' + TEAM_L[t] : 'ยังไม่เลือกทีม') + '</span>';
    return '<span class="tmpick">' + ['tA', 'tB'].map(function (k) {
      return '<button type="button" class="' + k + (t === k ? ' on' : '') + '" data-tmu="' + esc(u) + '" data-tm="' + k + '" title="ย้ายไปทีม ' + TEAM_L[k] + '">' + TEAM_L[k] + '</button>';
    }).join('') + '</span>';
  }
  function pickTeam(u, t, quiet) {
    txOn(rootP() + S.code, function (cur) {
      if (!cur.meta || cur.meta.status !== 'lobby' || !cur.meta.team) return { __err: 'skip' };
      if (!cur.players || !cur.players[u] || cur.players[u].bot) return { __err: 'skip' };
      var tm = cur.meta.teams || {};
      if (tm[u] === t) return { __err: 'skip' };
      var n = Object.keys(cur.players).filter(function (x) { return x !== u && tm[x] === t; }).length;
      if (n >= 2) return { __err: 'ทีม ' + TEAM_L[t] + ' ครบ 2 คนแล้ว' };
      tm[u] = t; cur.meta.teams = tm;
      return cur;
    }).then(function (r) { if (!r.ok && r.err !== 'skip' && !quiet) toast(r.err, true); });
  }
  /* เปิด/ปิดโหมดทีม (เปิดแล้วจัดคนที่ยังไม่มีทีมเข้าทีมที่คนน้อยกว่าตามลำดับการเข้าห้อง) */
  function setTeamMode(v) {
    txOn(rootP() + S.code, function (cur) {
      if (cur.meta.status !== 'lobby') return { __err: 'เกมเริ่มไปแล้ว' };
      if (cur.meta.chal) return { __err: 'ห้องท้าแข่งเล่นเป็นทีมไม่ได้' };
      var ids = cur.players ? sortedPlayers(cur) : [];
      if (v && ids.some(function (u) { return cur.players[u].bot; })) return { __err: 'โหมดทีมเล่นกับบอทไม่ได้ ลบบอทออกก่อน' };
      cur.meta.team = !!v;
      if (v) {
        var tm = {}, old = cur.meta.teams || {}, cnt = { tA: 0, tB: 0 };
        ids.forEach(function (u) { if (isTeamId(old[u]) && cnt[old[u]] < 2) { tm[u] = old[u]; cnt[old[u]]++; } });
        ids.forEach(function (u) { if (!tm[u]) { var k = cnt.tA <= cnt.tB ? 'tA' : 'tB'; if (cnt[k] < 2) { tm[u] = k; cnt[k]++; } } });
        cur.meta.teams = tm;
      }
      return cur;
    }).then(function (r) { if (!r.ok) { toast(r.err || 'เปลี่ยนไม่สำเร็จ', true); S.lobbyKey = null; renderLobby(); } });
  }
  function setTime() {
    var v = +$('lbTime').value;
    txOn(rootP() + S.code, function (cur) { cur.meta.timeLimit = v; return cur; });
  }
  /* ---------- รูปแบบการจับเวลา ---------- */
  /* เวลารวมเริ่มต้น: ประถม 20 นาที · มัธยม 22 นาที */
  function defMin(lv) { return lvOf(lv) === 'primary' ? 20 : 22; }
  function clampMin(v, lv) { v = Math.round(+v || defMin(lv)); return Math.max(1, Math.min(120, v)); }
  /* เปลี่ยนระดับแล้ว ถ้าเวลารวมยังเป็นค่าเริ่มต้นของระดับเดิม ให้เปลี่ยนเป็นค่าเริ่มต้นของระดับใหม่ */
  function swapDefMin(inp, oldLv, newLv) { if (!inp.value || +inp.value === defMin(oldLv)) inp.value = defMin(newLv); }
  function setTimeMeta(k, v) { txOn(rootP() + S.code, function (cur) { cur.meta[k] = v; return cur; }); }
  function timeText(meta) {
    if (meta.timeMode === 'total') return '⏱ เวลารวมทั้งเกม ' + (meta.team && !meta.chal ? 'ทีมละ ' : 'คนละ ') + clampMin(meta.totalMin, meta.level) + ' นาที · ' + (meta.overMode === 'skip' ? 'หมดเวลาแล้วข้ามตาอัตโนมัติ' : 'เกินเวลาหักนาทีละ 10 คะแนน');
    return '⏱ เวลาต่อตา ' + Math.round((meta.timeLimit || 180) / 60) + ' นาที';
  }
  function gameTime(meta) {
    return meta.timeMode === 'total' ? { mode: 'total', ms: clampMin(meta.totalMin, meta.level) * 60000, over: meta.overMode === 'skip' ? 'skip' : 'penalty' } : null;
  }
  function fmtClock(ms) {
    var neg = ms < 0, a = Math.abs(ms), s = neg ? Math.floor(a / 1000) : Math.ceil(a / 1000);
    return (neg ? '-' : '') + Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  /* เวลาที่เหลือของผู้เล่น (มิลลิวินาที ติดลบได้) */
  function clockLeft(gm, u, now) {
    var used = (gm.used && gm.used[u]) || 0;
    if (!gm.over && A.arr(gm.order)[gm.turn || 0] === u) used += Math.max(0, now - (gm.turnStart || now));
    return gm.time.ms - used;
  }
  function startGame() {
    $('btnStart').disabled = true;
    txOn(rootP() + S.code, function (cur) {
      if (cur.meta.host !== S.uid) return { __err: 'เฉพาะเจ้าของห้องเริ่มเกมได้' };
      if (cur.meta.status !== 'lobby') return { __err: 'เกมเริ่มไปแล้ว' };
      var ids = sortedPlayers(cur), actors = ids;
      if (ids.length < 2) return { __err: 'ต้องมีผู้เล่นอย่างน้อย 2 คน' };
      /* โหมดทีม: 2 ต่อ 2 หรือ 2 ต่อ 1 ไม่มีบอท · ผู้เล่นในกติกาเกมคือ tA / tB */
      if (teamOn(cur)) {
        var tmap = cur.meta.teams || {}, keep = {};
        if (ids.some(function (u) { return cur.players[u].bot; })) return { __err: 'โหมดทีมเล่นกับบอทไม่ได้ ลบบอทออกก่อน' };
        var na = ids.filter(function (u) { return tmap[u] === 'tA'; }), nb = ids.filter(function (u) { return tmap[u] === 'tB'; });
        if (na.length + nb.length !== ids.length) return { __err: 'ให้ทุกคนเลือกทีมก่อน' };
        if (!na.length || !nb.length || na.length > 2 || nb.length > 2 || ids.length < 3) return { __err: 'เล่นเป็นทีมได้แบบ 2 ต่อ 2 หรือ 2 ต่อ 1 เท่านั้น' };
        na.concat(nb).forEach(function (u) { keep[u] = tmap[u]; });
        cur.meta.teams = keep; actors = ['tA', 'tB'];
      }
      var ng = A.newGame(actors, D().now(), lvOf(cur.meta.level)), tm = gameTime(cur.meta);
      if (tm) ng.time = tm;
      splitInto(cur, ng);
      cur.meta.status = 'playing';
      return cur;
    }).then(function (r) { if (!r.ok) { $('lbMsg').textContent = r.err || ''; renderLobby(); } });
  }
  function leaveLobby() {
    var code = S.code;
    stopPresence(false);
    txOn(rootP() + code, function (cur) {
      if (cur.meta.status !== 'lobby') return cur;
      if (cur.players) delete cur.players[S.uid];
      if (cur.meta.teams) delete cur.meta.teams[S.uid];
      var ids = cur.players ? sortedPlayers(cur) : [];
      var humans = ids.filter(function (u) { return !cur.players[u].bot; });
      if (!humans.length && !cur.meta.organizer) return null;
      if (cur.meta.host === S.uid && humans.length) cur.meta.host = humans[0];
      return cur;
    }).then(function () { goHome(true); });
  }

  /* ---------------- บอท ---------------- */
  function levelLabel(lv) { var L = window.AMATHBOT && window.AMATHBOT.LEVELS[lv]; return L ? L.label : lv; }
  function botName(n) { return '🤖 บอท' + n; }
  function addBot() {
    var lv = $('lbBotLevel').value;
    txOn(rootP() + S.code, function (cur) {
      cur.players = cur.players || {};
      if (cur.meta.status !== 'lobby') return { __err: 'เกมเริ่มไปแล้ว' };
      if (Object.keys(cur.players).length >= 4) return { __err: 'ห้องเต็มแล้ว (4 ที่)' };
      if (cur.meta.team && !cur.meta.chal) return { __err: 'โหมดทีมเล่นกับบอทไม่ได้' };
      var n = 1; while (cur.players['bot' + n]) n++;
      cur.players['bot' + n] = { name: botName(n), joinedAt: D().now(), bot: true, level: lv };
      return cur;
    }).then(function (r) { $('lbMsg').textContent = r.ok ? '' : (r.err || ''); });
  }
  function removeBot(id) {
    txOn(rootP() + S.code, function (cur) {
      if (cur.meta.status !== 'lobby' || !cur.players || !cur.players[id] || !cur.players[id].bot) return { __err: 'ลบบอทไม่ได้' };
      delete cur.players[id];
      return cur;
    });
  }
  /* เล่นคนเดียวกับบอท: สร้างเกมในเครื่องแล้วเริ่มทันที */
  function openSolo() {
    var name = myName();
    /* ไม่ได้พิมพ์ชื่อ: แจ้งเตือนให้เห็นทันที แล้วพาไปที่ช่องชื่อ */
    if (!name) {
      toast('กรุณาระบุชื่อผู้เล่นก่อน', true);
      var inp = $('inName');
      inp.classList.remove('need'); void inp.offsetWidth; inp.classList.add('need');
      try { inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
      inp.focus({ preventScroll: true });
      return;
    }
    homeMsg(''); $('bsMsg').textContent = ''; $('bsGameLv').value = lvOf(localStorage.getItem('amath_glv')); swapDefMin($('bsTotal'), $('bsGameLv').value === 'primary' ? 'secondary' : 'primary', $('bsGameLv').value); S.bsLv = $('bsGameLv').value; modal('mdBot', true);
  }
  function startSolo() {
    var name = myName();
    localStorage.setItem('amath_name', name);
    var count = +$('bsCount').value, lv = $('bsLevel').value, tl = +$('bsTime').value;
    var tmeta = { timeMode: $('bsTimeMode').value, totalMin: clampMin($('bsTotal').value, $('bsGameLv').value), overMode: $('bsOver').value, level: lvOf($('bsGameLv').value) };
    S.solo = true;
    DB.sleepSoon(function () { return S.solo || !S.code; });
    var now = D().now(), code = String(1000 + Math.floor(Math.random() * 9000));
    var players = {}, ids = [S.uid];
    players[S.uid] = meEntry(name, now);
    for (var i = 1; i <= count; i++) { players['bot' + i] = { name: botName(i), joinedAt: now + i, bot: true, level: lv }; ids.push('bot' + i); }
    var glv = lvOf($('bsGameLv').value); localStorage.setItem('amath_glv', glv);
    var ng = A.newGame(ids, now, glv), tm = gameTime(tmeta); if (tm) ng.time = tm;
    var room = splitInto({ meta: { host: S.uid, status: 'playing', createdAt: now, timeLimit: tl, solo: true, level: glv, assist: $('bsAssist').checked, timeMode: tmeta.timeMode, totalMin: tmeta.totalMin, overMode: tmeta.overMode }, players: players }, ng);
    D().tx('amath/solo', function () { var o = {}; o[code] = room; return o; }).then(function () { modal('mdBot', false); enter(code); });
  }

  /* บอทคิดใน Web Worker (ถ้าใช้ไม่ได้จะคิดในหน้าเว็บแทน) */
  var botWorker = null, botSeq = 0, botJobs = {};
  function thinkLocal(job) { try { return window.AMATHBOT.think(job.game, job.uid, job.level); } catch (e) { return { type: 'pass' }; } }
  function botThink(gameData, uid, level) {
    return new Promise(function (resolve) {
      var job = { game: gameData, uid: uid, level: level, resolve: resolve };
      if (botWorker === null) {
        try {
          botWorker = new Worker('amath-bot-worker.js');
          botWorker.onmessage = function (e) { var j = botJobs[e.data.id]; if (!j) return; delete botJobs[e.data.id]; clearTimeout(j.timer); j.resolve(e.data.res); };
          botWorker.onerror = function () {
            botWorker = false;
            Object.keys(botJobs).forEach(function (id) { var j = botJobs[id]; delete botJobs[id]; clearTimeout(j.timer); j.resolve(thinkLocal(j)); });
          };
        } catch (e) { botWorker = false; }
      }
      if (!botWorker) { setTimeout(function () { resolve(thinkLocal(job)); }, 30); return; }
      var id = ++botSeq; botJobs[id] = job;
      job.timer = setTimeout(function () { if (botJobs[id]) { delete botJobs[id]; resolve(thinkLocal(job)); } }, 9000);
      botWorker.postMessage({ id: id, game: gameData, uid: uid, level: level });
    });
  }
  /* เจ้าของห้องเป็นผู้สั่งบอทเดิน */
  function driveBots(gm) {
    if (!gm || gm.over || !S.room || (S.watch && !S.org) || botDriver(gm) !== S.uid || isPaused()) return;
    var u = gm.order[gm.turn], p = S.room.players[u];
    if (!p || !p.bot || S.botBusy === gm.moveNo) return;
    S.botBusy = gm.moveNo;
    var moveNo = gm.moveNo, code = S.code, t0 = Date.now(), minWait = 1200 + Math.random() * 1300 + (moveNo === 0 && S.use3D ? 3000 : 0);
    botThink(fullGame(S.room), u, p.level).then(function (res) {
      setTimeout(function () {
        if (S.code !== code) return;
        /* พักเกมระหว่างบอทคิด: ยังไม่ลง รอเล่นต่อแล้วค่อยคิดใหม่ */
        if (isPaused()) { S.botBusy = null; return; }
        txGame(code, function (cur) {
          var g = A.norm(cur), now = D().now(), r;
          if (g.moveNo !== moveNo || g.over) return { __err: 'skip' };
          if (res.type === 'play') r = A.applyPlay(g, u, res.placements, now);
          else if (res.type === 'exchange') r = A.applyExchange(g, u, res.idxs, now);
          else r = A.applyPass(g, u, now);
          if (r.err) { r = A.applyPass(g, u, now); if (r.err) return { __err: r.err }; }
          return g;
        });
      }, Math.max(0, minWait - (Date.now() - t0), (S.fxUntil || 0) - Date.now() + 300));
    });
  }

  /* ---------- พักเกม (เฉพาะเล่นกับบอท) ----------
     meta.pausedAt = เวลาที่กดพัก · ระหว่างพัก: เวลาไม่เดิน บอทไม่คิด กระดานถูกบังไว้
     กดเล่นต่อ: เลื่อนเวลาเริ่มตาปัจจุบันออกไปเท่ากับช่วงที่พัก เวลาที่เหลือจึงเท่าเดิม */
  function isPaused() { return !!(S.solo && S.room && S.room.meta && S.room.meta.pausedAt); }
  function setPause(on) {
    if (!S.solo || !S.code) return;
    if (on && S.drag) cancelDrag(false);
    txOn(rootP() + S.code, function (cur) {
      if (!cur || !cur.meta || !cur.game || cur.game.over) return { __err: 'skip' };
      var now = D().now();
      if (on) { if (cur.meta.pausedAt) return { __err: 'skip' }; cur.meta.pausedAt = now; }
      else {
        if (!cur.meta.pausedAt) return { __err: 'skip' };
        if (cur.game.turnStart) cur.game.turnStart += Math.max(0, now - cur.meta.pausedAt);
        delete cur.meta.pausedAt;
      }
      return cur;
    });
  }
  function paintPause(gm) {
    var can = !!(S.solo && gm && !gm.over && S.room.meta.status === 'playing'), on = can && isPaused();
    $('btnPause').classList.toggle('hidden', !can);
    $('pauseOv').classList.toggle('hidden', !on);
    document.body.classList.toggle('paused', on);
  }

  /* คนขับบอท: เจ้าของห้อง ถ้าเจ้าของห้องออกไป ให้คนถัดไปที่ยังอยู่ในเกมทำแทน */
  function botDriver(gm) {
    var room = S.room, gone = gm.gone || {}, human = isHumanIn(room), now = D().now();
    var ok = function (u) { return u && human(u) && !gone[u] && !(room.presence && typeof room.presence[u] === 'number'); };
    if (ok(room.meta.host)) return room.meta.host;
    var list = A.arr(gm.order).filter(ok);
    return list.length ? list[0] : room.meta.organizer ? room.meta.host : null;
  }

  /* ---------------- หน้าเล่น ---------------- */
  function game() { return S.room && S.room.game ? fullGame(S.room) : null; }
  function rackCountOf(gm, u) { var g = S.room && S.room.game; return S.room && S.room.secret ? (gm.racks[u] || []).length : (g && g.rackCount ? g.rackCount[u] || 0 : 0); }
  function bagCountOf(gm) { var g = S.room && S.room.game; return S.room && S.room.secret ? gm.bag.length : (g && g.bagCount != null ? g.bagCount : 0); }
  function pname(u) {
    if (isTeamId(u)) { var ns = teamMembers(u).map(function (x) { return S.room.players[x].name; }); return 'ทีม ' + TEAM_L[u] + (ns.length ? ' (' + ns.join(', ') + ')' : ''); }
    var p = S.room && S.room.players && S.room.players[u]; return p ? p.name : '?';
  }
  function pcolor(u) {
    if (isTeamId(u)) return COLORS[u === 'tA' ? 0 : 1];
    if (teamOn() && teamOf(u)) return pcolor(teamOf(u));
    return COLORS[Math.max(0, sortedPlayers(S.room).indexOf(u)) % 4];
  }
  function isMyTurn(gm) { return gm && !gm.over && gm.order[gm.turn] === me(); }

  /* ---------- โหมดทีม 2 ต่อ 2 หรือ 2 ต่อ 1 (เพื่อนในทีมใช้เบี้ยในมือชุดเดียวกัน) ----------
     meta.team = true · meta.teams = {uid: 'tA' | 'tB'} · ในเกม ผู้เล่นของกติกา (gm.order, racks, scores) คือรหัสทีม tA / tB
     สมาชิกคนไหนในทีมก็ลงเบี้ย ผ่าน หรือเปลี่ยนเบี้ยในตาของทีมได้ · ทีมถือว่าออกจากเกมเมื่อสมาชิกทุกคนออก */
  var TEAM_L = { tA: 'A', tB: 'B' };
  function isTeamId(u) { return u === 'tA' || u === 'tB'; }
  function teamOn(room) { room = room || S.room; return !!(room && room.meta && room.meta.team && !room.meta.chal && !room.meta.solo); }
  function teamOf(u, room) { room = room || S.room; var t = room && room.meta && room.meta.teams && room.meta.teams[u]; return isTeamId(t) ? t : null; }
  function teamMembers(t, room) { room = room || S.room; return room && room.players ? sortedPlayers(room).filter(function (u) { return teamOf(u, room) === t; }) : []; }
  /* ผู้เล่นของเครื่องนี้ในกติกาเกม: โหมดทีม = รหัสทีมของฉัน · ปกติ = รหัสของฉัน */
  function me() { if (!S.watch && teamOn()) { var t = teamOf(S.uid); if (t) return t; } return S.uid; }
  function actorOf(u) { return teamOn() ? teamOf(u) || u : u; }
  function youT() { return isTeamId(me()) ? 'ทีมคุณ' : 'คุณ'; }

  /* ---------- มุมมองกระดาน 2 มิติ / 3 มิติ (เลือกเองได้ จำไว้ในเครื่อง) ---------- */
  function viewPref() { try { return localStorage.getItem('amath_view') === '2d' ? '2d' : '3d'; } catch (e) { return '3d'; } }
  function paintView() {
    var v = viewPref(), no3 = S.d3 === false || L3D.status === 'failed';
    var b = $('btnView');
    b.textContent = v === '3d' ? '▦ 2 มิติ' : '🎲 3 มิติ';
    b.title = v === '3d' ? 'สลับเป็นกระดาน 2 มิติ (ลื่นกว่า เหมาะกับเครื่องที่กระตุก)' : 'สลับเป็นกระดาน 3 มิติ';
    b.classList.toggle('hidden', no3);
    document.querySelectorAll('#mnView [data-view]').forEach(function (x) { x.classList.toggle('on', x.dataset.view === (no3 ? '2d' : v)); x.disabled = no3 && x.dataset.view === '3d'; });
    $('mnViewHint').textContent = no3 ? 'เครื่องนี้เปิดกระดาน 3 มิติไม่ได้ จึงใช้แบบ 2 มิติ' : v === '2d' ? 'แบบ 2 มิติใช้เครื่องน้อยกว่า เล่นได้ลื่นกว่า' : 'ถ้าเครื่องกระตุก ลองเปลี่ยนเป็น 2 มิติ';
  }
  function setView(v) {
    try { localStorage.setItem('amath_view', v); } catch (e) { }
    paintView();
    var inGame = !!(S.room && game() && !$('scrGame').classList.contains('hidden'));
    /* ยังไม่ได้สร้างกระดาน (เช่น อยู่หน้าแรก หรือกำลังโหลด 3 มิติ): ใช้ค่าใหม่ตอนสร้างกระดาน */
    if (!S.built) { if (inGame) renderGame(); return; }
    if (S.use3D === (v === '3d')) return;
    if (S.drag) cancelDrag(false);
    if (S.use3D) { window.AMATH3D.setHints([]); window.AMATH3D.reset(); }
    S.built = false; S.introFor = S.code;   /* สลับกลางเกม: ไม่ต้องเล่นภาพเปิดเกมซ้ำ */
    $('fx').innerHTML = '';
    if (inGame) renderGame(); else buildBoard();
    if (!$('stageLoad').classList.contains('hidden')) return;
    if (inGame) toast(S.use3D ? 'เปลี่ยนเป็นกระดาน 3 มิติแล้ว' : 'เปลี่ยนเป็นกระดาน 2 มิติแล้ว');
  }
  function buildBoard() {
    if (S.built) return true;
    var want3 = viewPref() === '3d' && S.d3 !== false;
    if (want3 && L3D.status === 'idle') load3D();
    if (want3 && L3D.status === 'loading') { $('stageLoad').classList.remove('hidden'); return false; }
    $('stageLoad').classList.add('hidden');
    S.built = true;
    /* กระดาน 3 มิติ ถ้าเครื่องไม่รองรับ WebGL หรือผู้เล่นเลือกแบบ 2 มิติ จะใช้กระดาน 2 มิติ */
    if (want3 && L3D.status === 'ready' && window.AMATH3D) {
      if (S.d3 !== true) S.d3 = !!window.AMATH3D.init($('stage3d'), localStorage.getItem('amath_quality') || 'auto');
      if (S.d3) {
        S.use3D = true;
        document.body.classList.add('is3d');
        $('stage3d').classList.remove('hidden');
        $('boardWrap').classList.add('hidden');
        window.AMATH3D.onTap(null);
        window.AMATH3D.onQuality(showQuality);
        showQuality(); paintView();
        setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 30);
        return true;
      }
    }
    S.use3D = false;
    document.body.classList.remove('is3d');
    $('stage3d').classList.add('hidden');
    $('boardWrap').classList.remove('hidden');
    var b = $('board');
    if (b.children.length !== 225) {
      var h = '';
      for (var r = 0; r < 15; r++) for (var c = 0; c < 15; c++) {
        var pr = A.premium(r, c);
        h += '<div class="cell ' + pr + '" data-r="' + r + '" data-c="' + c + '"></div>';
      }
      b.innerHTML = h;
    }
    showQuality(); paintView();
    sizeBoard();
    return true;
  }

  /* ---------- โหลดกระดาน 3 มิติพร้อมแถบความคืบหน้า ---------- */
  /* status: idle (ยังไม่โหลด เพราะเลือก 2 มิติไว้) · loading · ready · failed */
  var L3D = { status: 'idle', pct: 0 };
  function updLoad() {
    var t = L3D.status === 'loading' ? 'กำลังเตรียมกระดาน 3 มิติ… ' + L3D.pct + '%' : '';
    ['homeLoad', 'stageLoad'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.querySelector('.lt').textContent = t;
      el.querySelector('.lb i').style.width = L3D.pct + '%';
      if (L3D.status !== 'loading') el.classList.add('hidden');
      else if (id === 'homeLoad') el.classList.remove('hidden');
    });
  }
  function load3D() {
    if (L3D.status !== 'idle') return;
    L3D.status = 'loading'; L3D.pct = 0; updLoad();
    function done(ok) {
      L3D.status = ok && window.AMATH3D ? 'ready' : 'failed'; L3D.pct = 100; updLoad(); paintView();
      if (S.room && S.room.meta && S.room.meta.status !== 'lobby' && !$('scrGame').classList.contains('hidden')) renderGame();
    }
    function tag() { var sc = document.createElement('script'); sc.src = 'amath-3d.js'; sc.onload = function () { done(true); }; sc.onerror = function () { done(false); }; document.body.appendChild(sc); }
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'amath-3d.js'); x.responseType = 'text';
      x.onprogress = function (e) { L3D.pct = e.lengthComputable ? Math.round(e.loaded / e.total * 100) : Math.min(95, Math.round(e.loaded / 9000)); updLoad(); };
      x.onload = function () {
        if ((x.status >= 200 && x.status < 300) || (x.status === 0 && x.responseText)) {
          var url = URL.createObjectURL(new Blob([x.responseText], { type: 'text/javascript' }));
          var sc = document.createElement('script'); sc.src = url;
          sc.onload = function () { URL.revokeObjectURL(url); done(true); };
          sc.onerror = function () { tag(); };
          document.body.appendChild(sc);
        } else tag();
      };
      x.onerror = tag;
      x.send();
    } catch (e) { tag(); }
  }

  /* ---------- คุณภาพภาพ ---------- */
  var QNAME = { auto: 'อัตโนมัติ', high: 'สูง', medium: 'กลาง', low: 'ประหยัด' };
  function showQuality() {
    $('mnQWrap').classList.toggle('hidden', !S.use3D);
    if (!S.use3D) return;
    var q = window.AMATH3D.quality();
    $('mnQuality').value = q.mode;
    $('mnQHint').textContent = q.mode === 'auto' ? 'ตอนนี้ใช้ระดับ: ' + QNAME[q.level] + ' (ปรับลดเองถ้าเครื่องเล่นไม่ลื่น)' : '';
  }

  /* ---------- ลากเบี้ยไปวาง ---------- */
  /* ---------- ลากเบี้ย (วิธีเดียวในการลงเบี้ย) ----------
     ลากจากแป้นไปวางบนกระดาน / ลากเบี้ยบนกระดานไปช่องอื่น / ลากกลับแป้น / ลากสลับตำแหน่งในแป้น
     บนจอสัมผัส เบี้ยที่ลากจะลอยเหนือนิ้วเล็กน้อย เพื่อให้เห็นช่องที่จะวาง */
  function canPlace(gm) { return !!gm && !gm.over && isMyTurn(gm) && !S.exMode && !S.busy && !S.watch; }
  function dropPoint(d, e) { return { x: e.clientX, y: e.clientY - (d.touch ? d.lift : 0) }; }
  function cellAtPoint(x, y) {
    var el = document.elementFromPoint(x, y); if (!el) return null;
    /* กระดาน 3 มิติ: ถึงจุดที่ปล่อยมีป้ายสัญลักษณ์ ปุ่มขยาย หรือป้ายบอกตาบังอยู่ ก็ยังวางลงช่องใต้นิ้วได้ */
    if (S.use3D) {
      var st = $('stage3d').getBoundingClientRect();
      if (x < st.left || x > st.right || y < st.top || y > st.bottom || !el.closest('#stage')) return null;
      return window.AMATH3D.cellAt(x, y);
    }
    var c = el.closest('#board .cell'); return c ? { r: +c.dataset.r, c: +c.dataset.c } : null;
  }
  function rackSlotAt(x, y) {
    var el = document.elementFromPoint(x, y); if (!el || !el.closest('#rack')) return -1;
    var t = el.closest('#rack > *');
    return t ? Array.prototype.indexOf.call($('rack').children, t) : 7;
  }
  function showDrop(cell, ok) {
    var key = cell ? cell.r + '_' + cell.c : null;
    if (S.dropKey === key && S.dropOk === ok) return;
    S.dropKey = key; S.dropOk = ok;
    if (S.use3D) { window.AMATH3D.setDrop(key, ok); return; }
    Array.prototype.forEach.call(document.querySelectorAll('#board .cell.drop, #board .cell.nodrop'), function (c) { c.classList.remove('drop', 'nodrop'); });
    if (cell) { var el = $('board').children[cell.r * 15 + cell.c]; if (el) el.classList.add(ok ? 'drop' : 'nodrop'); }
  }
  function ghostFor(d, gm) {
    var g;
    if (d.src === 'rack') { g = d.el.cloneNode(true); g.className = d.el.className.replace(/\b(sel|fresh)\b/g, ''); }
    else {
      var k = (gm.racks[me()] || [])[d.i];
      g = document.createElement('div'); g.className = 'rtile' + (k === '?' ? ' blank' : '') + (A.show(d.f).length > 1 ? ' dual' : '');
      g.innerHTML = esc(A.show(d.f)) + (A.PTS[k] != null ? '<span class="p">' + A.PTS[k] + '</span>' : '');
    }
    var w = Math.max(44, (document.querySelector('#rack .rtile') || {}).offsetWidth || 52);
    g.className += ' ghost'; g.style.width = w + 'px'; g.style.height = w + 'px';
    document.body.appendChild(g);
    d.base = w;
    /* ขนาดช่องบนจอ: ตอนลากผ่านกระดาน เบี้ยจะย่อเท่าช่อง เพื่อให้เห็นกรอบช่องที่จะวาง */
    var cp = 0;
    if (S.use3D) { var p1 = window.AMATH3D.screenPos(['7_7']), p2 = window.AMATH3D.screenPos(['7_8']); if (p1 && p2) cp = Math.hypot(p2.x - p1.x, p2.y - p1.y); }
    else { var c0 = $('board').children[0]; if (c0) cp = c0.offsetWidth; }
    d.cellPx = cp ? Math.max(20, Math.min(w, Math.round(cp * 1.08))) : w;
    return g;
  }
  function cancelDrag(restore) {
    var d = S.drag; if (!d) return;
    S.drag = null; S.dragging = false;
    if (d.ghost) d.ghost.remove();
    showDrop(null);
    if (restore && d.src === 'board' && d.started) S.pending.push(d.pend);
  }
  function bindDrag() {
    function begin(e, info) {
      info.x = e.clientX; info.y = e.clientY; info.id = e.pointerId; info.touch = e.pointerType !== 'mouse'; info.started = false;
      S.drag = info;
    }
    $('rack').addEventListener('pointerdown', function (e) {
      if (e.button > 0 || S.drag) return;
      var t = e.target.closest('.rtile'); if (!t || t.classList.contains('used') || S.exMode || S.watch) return;
      var gm = game(); if (!gm || gm.over) return;
      begin(e, { src: 'rack', i: +t.dataset.i, el: t });
    });
    /* จับเบี้ยที่วางไว้บนกระดาน (ดักก่อนถึงกระดาน 3 มิติ เพื่อไม่ให้กลายเป็นการเลื่อนกระดาน) */
    $('stage').addEventListener('pointerdown', function (e) {
      if (e.button > 0 || S.drag) return;
      var gm = game(); if (!canPlace(gm) || !S.pending.length) return;
      var cell = cellAtPoint(e.clientX, e.clientY); if (!cell) return;
      var pi = S.pending.findIndex(function (p) { return p.r === cell.r && p.c === cell.c; });
      if (pi < 0) return;
      e.stopPropagation(); e.preventDefault();
      begin(e, { src: 'board', i: S.pending[pi].i, f: S.pending[pi].f, pend: S.pending[pi] });
    }, true);
    window.addEventListener('pointermove', function (e) {
      var d = S.drag; if (!d || e.pointerId !== d.id) return;
      var gm = game();
      if (!d.started) {
        if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 6) return;
        if (!gm || gm.over) { cancelDrag(false); return; }
        d.started = true; S.dragging = true;
        if (d.src === 'board') S.pending = S.pending.filter(function (p) { return p !== d.pend; });
        d.ghost = ghostFor(d, gm);
        d.lift = d.touch ? Math.round(d.ghost.offsetHeight * 0.95) : 0;
        SFX.play(d.src === 'board' ? 'lift' : 'pick'); renderGame();
      }
      e.preventDefault();
      var pt = dropPoint(d, e);
      d.ghost.style.left = pt.x + 'px'; d.ghost.style.top = pt.y + 'px';
      var cell = cellAtPoint(pt.x, pt.y), gs = (cell ? d.cellPx : d.base) + 'px';
      if (d.ghost.style.width !== gs) { d.ghost.style.width = gs; d.ghost.style.height = gs; d.ghost.classList.toggle('over', !!cell); }
      showDrop(cell, !!cell && canPlace(gm) && !gm.board[cell.r + '_' + cell.c]);
    }, { passive: false });
    function end(e) {
      var d = S.drag; if (!d || e.pointerId !== d.id) return;
      if (!d.started) {
        S.drag = null;
        if (d.src === 'rack' && !S.exMode) S.tapHint = true;
        if (d.src === 'board') repickFace(d.pend);
        return;
      }
      S.suppressClick = true; setTimeout(function () { S.suppressClick = false; }, 60);
      if (e.type === 'pointercancel') { cancelDrag(true); renderGame(); return; }
      var gm = game(), pt = dropPoint(d, e), cell = cellAtPoint(pt.x, pt.y), slot = rackSlotAt(pt.x, pt.y);
      cancelDrag(false);
      if (cell) {
        var key = cell.r + '_' + cell.c;
        if (!canPlace(gm)) { toast(isMyTurn(gm) ? 'ตอนนี้ยังวางเบี้ยไม่ได้' : 'ยังไม่ถึงตาคุณ วางเบี้ยได้เฉพาะตาของตัวเอง', true); renderGame(); return; }
        if (gm.board[key]) { if (d.src === 'board') S.pending.push(d.pend); renderGame(); return; }
        /* ถ้าช่องนั้นมีเบี้ยที่เพิ่งวางอยู่ เบี้ยเดิมกลับแป้น */
        S.pending = S.pending.filter(function (p) { return !(p.r === cell.r && p.c === cell.c); });
        var i = d.i, k = (gm.racks[me()] || [])[i];
        var put = function (f) {
          var g2 = game(); if (!canPlace(g2) || g2.board[key]) { renderGame(); return; }
          if (S.use3D) window.AMATH3D.flyFrom(pt.x, pt.y);
          S.pending = S.pending.filter(function (p) { return p.i !== i && !(p.r === cell.r && p.c === cell.c); });
          S.pending.push({ i: i, r: cell.r, c: cell.c, f: f });
          setTimeout(function () { SFX.play('place'); }, S.use3D ? 200 : 0);
          renderGame();
        };
        if (d.src === 'board') put(d.f);
        else if (A.needsChoice(k)) { renderGame(); pickFace(k, put); }
        else put(k);
        return;
      }
      /* วางลงแป้น: จัดตำแหน่งใหม่ (เบี้ยจากกระดานก็กลับแป้นตรงนั้น) */
      if (slot >= 0) {
        var from = S.view.indexOf(d.i);
        if (from >= 0) { S.view.splice(from, 1); S.view.splice(Math.min(slot, S.view.length), 0, d.i); }
        SFX.play('lift');
      } else if (d.src === 'board') SFX.play('lift');
      renderGame();
    }
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  /* ---------- อันดับตอนจบเกม ---------- */
  function rankList(gm) {
    /* คนที่ออกจากเกมจนแพ้อยู่ท้ายสุด (ออกทีหลังอยู่สูงกว่า) */
    var gone = gm.gone || {};
    var ids = gm.order.slice().sort(function (a, b) {
      if (!!gone[a] !== !!gone[b]) return gone[a] ? 1 : -1;
      if (gone[a]) return gone[b] - gone[a];
      return (gm.scores[b] || 0) - (gm.scores[a] || 0);
    });
    var place = 0, prev = null;
    return ids.map(function (u, i) {
      var key = gone[u] ? 'g' + i : gm.scores[u];
      if (key !== prev) { place = i + 1; prev = key; }
      return { uid: u, name: pname(u), score: gm.scores[u] || 0, color: pcolor(u), rank: place, gone: !!gone[u] };
    });
  }
  function sizeBoard() {
    if (S.use3D) { $('btnZoom').textContent = window.AMATH3D.isZoomed() ? 'ย่อกระดาน' : 'ขยายกระดาน'; return; }
    var wrap = $('boardWrap');
    /* จอกว้าง (แนวนอน ≥ 900px): กระดาน 2 มิติขยายเต็มพื้นที่ของเวที · คำอธิบายช่องอยู่มุมซ้ายบน ปุ่มอยู่มุมขวาบน */
    if (window.matchMedia && window.matchMedia('(min-width: 900px) and (orientation: landscape)').matches) {
      var st = $('stage'), lay = document.querySelector('.glayout'), cs = getComputedStyle(lay);
      var gap = parseFloat(cs.rowGap) || 0, below = 0;
      ['.gstatus-row', '#playArea', '#watchPanel', '#orgPanel'].forEach(function (q) { var el = document.querySelector(q); if (el && el.offsetHeight) below += el.offsetHeight + gap; });
      var hAvail = lay.getBoundingClientRect().bottom - (parseFloat(cs.paddingBottom) || 0) - st.getBoundingClientRect().top - below - 4;
      var side = Math.max(document.querySelector('.stage .legend').offsetWidth, document.querySelector('.stage .stagebtns').offsetWidth) + 14;
      var wAvail = st.clientWidth - side * 2;
      var av = Math.max(220, Math.min(wAvail, hAvail));
      var sz = Math.floor((av - 20) / 15);
      if (S.zoom) sz = Math.floor(sz * 1.75);
      document.documentElement.style.setProperty('--cellsize', sz + 'px');
      wrap.style.maxHeight = S.zoom ? Math.floor(av) + 'px' : '';
      $('btnZoom').textContent = S.zoom ? 'ย่อกระดาน' : 'ขยายกระดาน';
      return;
    }
    var w = Math.min(wrap.parentElement.clientWidth, 600) - 6;
    /* ความสูงที่เหลือให้กระดาน = ความสูงจอ − ส่วนอื่นของหน้าเล่น */
    var other = document.querySelector('.gbar').offsetHeight + 22;
    Array.prototype.forEach.call(document.querySelector('.gmain').children, function (ch) { if (ch.id !== 'stage') other += ch.offsetHeight + 6; });
    var maxH = window.innerHeight - other - 6;
    var avail = Math.max(220, Math.min(w, maxH));
    var size = Math.floor((avail - 14) / 15);
    if (S.zoom) size = Math.floor(size * 1.75);
    document.documentElement.style.setProperty('--cellsize', size + 'px');
    wrap.style.maxHeight = S.zoom ? (Math.floor((avail - 14) / 15) * 15 + 20) + 'px' : '';
    $('btnZoom').textContent = S.zoom ? 'ย่อกระดาน' : 'ขยายกระดาน';
  }

  function tileHTML(t, extra) {
    var f = A.show(t.f), cls = 'tile' + (extra || '');
    if (t.k === '?') cls += ' blank';
    else if (t.k === '+/-' || t.k === '×/÷') cls += ' dualset';
    var pts = A.PTS[t.k];
    return '<div class="' + cls + '"><span class="f' + (f.length > 1 ? ' two' : '') + '">' + esc(f) + '</span>' +
      (pts != null ? '<span class="p">' + pts + '</span>' : '') + '</div>';
  }
  function cellLabel(pr) { return pr === 'S' ? '★' : pr === 'R' || pr === 'B' ? '×3' : pr === 'Y' || pr === 'O' ? '×2' : ''; }

  function renderGame() {
    var gm = game(); if (!gm) return;
    recTurn(gm);
    var boardReady = buildBoard();
    var rack = gm.racks[me()] || [];
    /* แป้นเปลี่ยน → รีเซ็ตการวาง และทำแอนิเมชันเบี้ยใหม่จากถุง */
    if (rack.join('|') !== S.rackSig) {
      var fresh = 0;
      if (S.rackSig !== '' && gm.last && gm.last.uid === me()) {
        var removed = gm.last.type === 'play' ? A.arr(gm.last.cells).length : gm.last.type === 'exchange' ? gm.last.count : 0;
        fresh = Math.max(0, rack.length - (S.prevRackLen - removed));
      } else if (S.rackSig === '' && gm.moveNo === 0 && !gm.log.length) fresh = rack.length;
      S.rackSig = rack.join('|'); S.prevRackLen = rack.length;
      S.view = rack.map(function (_, i) { return i; }); S.pending = []; S.sel = null; S.exSel = {};
      S.fresh = {};
      for (var fi = rack.length - fresh; fi < rack.length; fi++) S.fresh[fi] = 1;
      var fdelay = gm.moveNo === 0 && S.use3D ? 2900 : 200;
      S.freshAt = Date.now() + fdelay + 450;
      if (fresh) setTimeout(function () { bagDraw(fresh); }, fdelay);
    }
    S.pending = S.pending.filter(function (p) { return !gm.board[p.r + '_' + p.c]; });
    /* เปลี่ยนตา (ลงแล้ว ผ่าน หมดเวลา หรือจบเกม) → เบี้ยที่วางค้างกลับแป้นทั้งหมด */
    var tk = gm.turn + ':' + (gm.turnStart || 0) + ':' + (gm.over ? 1 : 0);
    if (S.turnKey !== tk) {
      S.turnKey = tk;
      if (S.drag) cancelDrag(false);
      S.pending = [];
      if (pkCb) { pkCb = null; modal('mdPick', false); }
    }
    if (!canPlace(gm) && !S.busy && S.pending.length) S.pending = [];

    $('gCode').textContent = S.solo ? 'กับบอท' : S.code;
    $('gBag').textContent = bagCountOf(gm);

    /* ผู้เล่น */
    renderPlayers(gm);
    renderLive(gm);
    var wn = Object.keys(S.room.watchers || {}).length;
    $('gWatch').textContent = '👁 ' + wn; $('gWatch').classList.toggle('hidden', !wn);
    $('gMode').textContent = S.org ? '🎖 คุมเกม' : S.watch ? '👁 ชม' : S.solo ? 'เล่นกับบอท' : 'ห้อง';
    var glv = lvOf(gm.level); $('gLv').textContent = glv === 'primary' ? 'ประถม' : 'มัธยม'; $('gLv').classList.toggle('pri', glv === 'primary');
    $('playArea').classList.toggle('hidden', S.watch);
    $('watchPanel').classList.toggle('hidden', !S.watch || !!S.org);
    $('orgPanel').classList.toggle('hidden', !S.org);
    if (S.org) renderOrgRacks(gm);

    /* กระดาน */
    var lastCells = {};
    if (gm.last && gm.last.cells) A.arr(gm.last.cells).forEach(function (k) { lastCells[k] = 1; });
    var pend = {};
    S.pending.forEach(function (p) { pend[p.r + '_' + p.c] = p; });
    var check = pendingCheck(gm, rack);
    var hints = (S.dragging && canPlace(gm)) ? hintCells(gm) : [];
    if (boardReady && S.use3D) {
      var D3 = window.AMATH3D;
      D3.update(gm.board, S.pending.map(function (p) { return { r: p.r, c: p.c, k: rack[p.i], f: p.f }; }), lastCells);
      D3.setFocus(isMyTurn(gm) && !S.watch);
      D3.setPendingState(check && assistOn() ? (check.ok ? 'ok' : 'bad') : 'none');
      D3.setHints(hints);
      D3.setBag(bagCountOf(gm));
      var mi = gm.order.indexOf(me()), others = mi < 0 ? gm.order.slice() : gm.order.slice(mi + 1).concat(gm.order.slice(0, mi));
      D3.setSeats(others.map(function (u) { return { name: pname(u), count: gm.gone && gm.gone[u] ? 0 : rackCountOf(gm, u), color: pcolor(u), turn: !gm.over && gm.order[gm.turn] === u }; }), mi < 0);
      if (gm.moveNo === 0 && !gm.log.length && S.introFor !== S.code) { S.introFor = S.code; D3.intro(); }
    } else if (boardReady) {
      var hintSet = {}; hints.forEach(function (k) { hintSet[k] = 1; });
      var cells = $('board').children;
      for (var r = 0; r < 15; r++) for (var c = 0; c < 15; c++) {
        var key = r + '_' + c, el = cells[r * 15 + c], t = gm.board[key], h;
        if (t) h = tileHTML(t, lastCells[key] ? ' last' : '');
        else if (pend[key]) h = tileHTML({ k: rack[pend[key].i], f: pend[key].f }, ' pending' + (check && assistOn() && !check.ok ? ' bad' : ''));
        else h = cellLabel(A.premium(r, c));
        if (el.innerHTML !== h) el.innerHTML = h;
        el.classList.toggle('hint', !!hintSet[key]);
      }
    }

    renderRack(gm, rack);

    /* สถานะ */
    var st = $('gStatus'), mine = isMyTurn(gm);
    st.classList.toggle('mine', mine);
    st.classList.remove('ok', 'bad');
    if (gm.over) st.textContent = 'จบเกมแล้ว';
    else if (gm.gone && gm.gone[me()]) st.textContent = gm.goneWhy && gm.goneWhy[me()] === 'resign' ? youT() + 'ยอมแพ้แล้ว ดูการแข่งขันต่อได้' : youT() + 'ออกจากเกมนานเกิน 5 นาที จึงแพ้ในเกมนี้ ดูการแข่งขันต่อได้';
    else if (check && assistOn()) {
      st.classList.add(check.ok ? 'ok' : 'bad');
      st.textContent = check.ok ? '✓ สมการถูกต้อง ลงแล้วได้ ' + check.score + ' คะแนน' + (check.bingo ? ' (รวมบิงโก)' : '') : '✗ ' + check.err;
    }
    else if (mine && gm.time && gm.time.mode === 'total' && gm.time.over === 'skip' && clockLeft(gm, me(), D().now()) <= 0) st.textContent = 'เวลาของ' + youT() + 'หมดแล้ว ระบบจะข้ามตาให้อัตโนมัติ';
    else if (mine) st.textContent = S.exMode ? 'แตะเบี้ยที่ต้องการเปลี่ยน แล้วกด ยืนยันเปลี่ยน' : 'ถึงตา' + youT() + 'แล้ว ลากเบี้ยไปวางบนกระดาน แล้วกด ลงสมการ' + (isTeamId(me()) ? ' (ปรึกษาเพื่อนในแชททีมได้)' : '');
    else st.textContent = S.room.players[gm.order[gm.turn]] && S.room.players[gm.order[gm.turn]].bot ? pname(gm.order[gm.turn]) + ' กำลังคิด…' : (S.watch ? 'ตาของ ' : 'รอ ') + pname(gm.order[gm.turn]) + ' คิดสมการ…';

    $('btnSubmit').disabled = !mine || !S.pending.length || S.busy;
    $('btnRecall').disabled = !S.pending.length;
    $('btnPass').disabled = !mine || S.busy;
    $('btnExchange').disabled = !mine || S.busy || gm.bag.length < A.MIN_BAG_EXCHANGE;
    $('actPlay').classList.toggle('hidden', S.exMode);
    $('actExchange').classList.toggle('hidden', !S.exMode);
    if (S.exMode && !mine) { S.exMode = false; S.exSel = {}; }

    renderLog(gm);

    /* แจ้งการลงล่าสุด */
    var mk = gm.moveNo + (gm.over ? 'x' : '');
    if (S.seenMove !== null && S.seenMove !== mk && gm.last) {
      /* ลงสมการ: มีป้ายแจกแจงคะแนนบนกระดานอยู่แล้ว จึงไม่แสดงข้อความซ้ำด้านล่าง (เคยบังเบี้ยในมือ)
         เปลี่ยนเบี้ย/ผ่าน/หมดเวลา: แสดงป้ายสั้น ๆ ที่ขอบบนของกระดานแทน */
      if (gm.last.type !== 'play') stageNote(logText(gm.last, true));
      var wait = announce(gm);
      var mv = gm.moveNo;
      if (!gm.over) setTimeout(function () { var g2 = game(); if (g2 && g2.moveNo === mv) turnBanner(g2); }, wait);
      if (isMyTurn(gm)) {
        setTimeout(function () { SFX.play('turn'); }, wait);
        if (navigator.vibrate) { try { navigator.vibrate(120); } catch (e) { } }
      }
    } else if (S.seenMove === null && !gm.over && gm.moveNo === 0 && !gm.log.length) {
      setTimeout(function () { var g2 = game(); if (g2 && g2.moveNo === 0) turnBanner(g2); }, S.use3D ? 3000 : 400);
    }
    S.seenMove = mk;

    if (!S.sized && !$('scrGame').classList.contains('hidden')) { S.sized = true; sizeBoard(); }
    if (gm.over && !S.endShown) {
      S.endShown = true;
      creditXp(gm, rankList(gm)); chalDone(); tourResult(gm); saveReplay(gm);
      var delay = (S.lastAnnounce || 0) + 600, code0 = S.code;
      /* หน้าต่างผลการแข่งขัน: ชนะ = ฉลอง (พลุกระดาษ ถ้วยรางวัล) · แพ้ = ปลอบใจ (เมฆฝน) แทนแท่นอันดับบนกระดานแบบเดิม */
      setTimeout(function () { if (S.room && S.code === code0) showEnd(gm); }, delay + 300);
    }
    paintPause(gm);
    driveBots(gm);
    tick();
  }

  /* ---------------- อีโมจิระหว่างเกม (ข้อ 12) ----------------
     ผู้เล่นกดส่งอีโมจิ → amath/rooms/{code}/react/{uid} = {e, t} · ทุกเครื่องแสดงลอยขึ้นที่ชื่อผู้ส่ง (ส่งได้ทุก 2.5 วินาที) */
  var REACTS = ['👍', '👏', '😄', '😮', '🤔', '😅', '🔥', '🎉'], RX = { seen: {}, code: null, last: 0 };
  function reactOK() { return !!(S.room && S.code && !S.solo && !S.watch && S.room.players && S.room.players[S.uid]); }
  function paintReacts(room) {
    var on = reactOK() && room.meta.status !== 'lobby';
    $('btnReact').classList.toggle('hidden', !on);
    if (!on) $('reactPop').classList.add('hidden');
    var rx = room.react || {}, now = D().now(), first = RX.code !== S.code;
    if (first) { RX.code = S.code; RX.seen = {}; }
    Object.keys(rx).forEach(function (u) {
      var x = rx[u] || {}, t = +x.t || 0;
      if (t <= (RX.seen[u] || 0)) return;
      RX.seen[u] = t;
      if (first || now - t > 8000 || REACTS.indexOf(x.e) < 0) return;
      showReact(u, x.e);
    });
  }
  function showReact(u, e) {
    var cu = actorOf(u), chip = $('gPlayers').querySelector('[data-u="' + (window.CSS && CSS.escape ? CSS.escape(cu) : cu) + '"]');
    if (chip) {
      var b = document.createElement('span'); b.className = 'rx'; b.textContent = e; chip.appendChild(b);
      setTimeout(function () { b.remove(); }, 2600);
    }
    var fl = document.createElement('div'); fl.className = 'rx-fly'; fl.textContent = e;
    fl.style.left = (18 + Math.random() * 64) + '%'; $('stage').appendChild(fl);
    setTimeout(function () { fl.remove(); }, 2400);
  }
  function sendReact(e) {
    if (!reactOK() || REACTS.indexOf(e) < 0) return;
    var now = Date.now();
    if (now - RX.last < 2500) { toast('ส่งได้อีกครั้งในอีกสักครู่'); return; }
    RX.last = now; $('reactPop').classList.add('hidden');
    D().set(rootP() + S.code + '/react/' + S.uid, { e: e, t: DB.ts() }).catch(function (err) { console.warn(err); });
  }
  function bindReact() {
    $('reactPop').innerHTML = REACTS.map(function (e) { return '<button type="button" data-rx="' + e + '">' + e + '</button>'; }).join('');
    $('btnReact').onclick = function (ev) { ev.stopPropagation(); $('reactPop').classList.toggle('hidden'); };
    $('reactPop').addEventListener('click', function (ev) { var b = ev.target.closest('[data-rx]'); if (b) sendReact(b.dataset.rx); });
    document.addEventListener('pointerdown', function (ev) { if (!ev.target.closest('#reactPop, #btnReact')) $('reactPop').classList.add('hidden'); });
  }

  /* ---------------- ทัวร์นาเมนต์ฝั่งผู้เล่น (ข้อ 5) ----------------
     สมัครด้วยรหัส 6 ตัวจากครู (amath/tcode/{รหัส} → amath/tour/{tid}/ent/{pid}) · ดูตารางคะแนน คู่แข่งแต่ละรอบ
     คู่ของฉันในรอบปัจจุบัน → ปุ่ม "เข้าห้องแข่ง" (ใช้ระบบนัดแข่งเดิม: amath/chal/{tid_รอบ_คู่}) · จบเกมแล้วส่งผลเข้าทัวร์นาเมนต์ */
  var TOUR = window.AMATHTOUR, TV = { all: {}, id: null };
  function openTours() { modal('mdTour', true); TV.id = null; $('tvMsg').textContent = ''; loadMyTours(); }
  function loadMyTours() {
    $('tvList').innerHTML = '<p class="hint">กำลังโหลด…</p>'; $('tvView').classList.add('hidden'); $('tvHome').classList.remove('hidden');
    if (!ME) { $('tvList').innerHTML = '<p class="hint">สมัครสมาชิกหรือเข้าสู่ระบบก่อน จึงสมัครแข่งทัวร์นาเมนต์ได้</p>'; return; }
    DB.get('amath/tour').then(function (v) {
      TV.all = v || {};
      var mine = Object.keys(TV.all).filter(function (id) { return (TV.all[id].ent || {})[ME.pid]; }).sort(function (a, b) { return (TV.all[b].at || 0) - (TV.all[a].at || 0); });
      $('tvList').innerHTML = mine.length ? '<h4>ทัวร์นาเมนต์ของฉัน</h4>' + mine.map(function (id) {
        var t = TV.all[id], st = t.st === 'done' ? 'จบแล้ว' : t.st === 'run' ? 'กำลังแข่ง รอบที่ ' + t.cur : 'รอเริ่มแข่ง';
        return '<button class="to-item" data-tv="' + esc(id) + '"><b>' + esc(t.name) + '</b><span class="chip">' + esc(TOUR.FMT[t.fmt] || t.fmt) + '</span><small>' + Object.keys(t.ent || {}).length + ' คน · ' + st + '</small></button>';
      }).join('') : '<p class="hint">ยังไม่ได้สมัครทัวร์นาเมนต์ · ใส่รหัสจากครูด้านบน</p>';
      if (TV.id) showTour(TV.id);
    }, function (e) { $('tvList').innerHTML = '<p class="msg">โหลดไม่ได้: ' + esc(accErr(e)) + '</p>'; });
  }
  function joinTour() {
    if (!ME) { $('tvMsg').textContent = 'สมัครสมาชิกหรือเข้าสู่ระบบก่อน'; return; }
    var code = String($('tvCode').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) { $('tvMsg').textContent = 'รหัสทัวร์นาเมนต์มี 6 ตัว'; return; }
    $('tvMsg').textContent = 'กำลังสมัคร…';
    DB.get('amath/tcode/' + code).then(function (tid) {
      if (!tid) throw { msg: 'ไม่พบทัวร์นาเมนต์รหัสนี้' };
      return DB.get('amath/tour/' + tid).then(function (t) {
        if (!t) throw { msg: 'ไม่พบทัวร์นาเมนต์รหัสนี้' };
        if ((t.ent || {})[ME.pid]) { TV.id = tid; return 'already'; }
        if (t.st !== 'reg' || !t.open) throw { msg: 'ทัวร์นาเมนต์นี้ปิดรับสมัครแล้ว' };
        return DB.set('amath/tour/' + tid + '/ent/' + ME.pid, { n: ME.name, at: DB.ts(), by: 'self' }).then(function () { TV.id = tid; return 'ok'; });
      });
    }).then(function (r) {
      $('tvCode').value = ''; $('tvMsg').textContent = r === 'already' ? 'คุณอยู่ในทัวร์นาเมนต์นี้แล้ว' : 'สมัครเรียบร้อย รอครูเริ่มรอบแรก';
      loadMyTours();
    }).catch(function (e) { $('tvMsg').textContent = (e && e.msg) || accErr(e); });
  }
  function showTour(id) {
    var t = TV.all[id]; if (!t) return;
    TV.id = id; $('tvHome').classList.add('hidden'); $('tvView').classList.remove('hidden');
    var st = TOUR.standings(t), champ = TOUR.champion(t), cur = t.cur || 0, me = ME && ME.pid, h = '';
    h += '<div class="tv-head"><h4>' + esc(t.name) + '</h4><small>' + esc(TOUR.FMT[t.fmt] || t.fmt) + ' · ' + lvText(t.lv) + ' · ' + esc(timeTextOf(t.time, t.lv).replace(lvText(t.lv) + ' · ', '')) + '</small></div>';
    if (t.st === 'reg') h += '<p class="tv-note">รอครูเริ่มรอบแรก · ตอนนี้มีผู้สมัคร ' + Object.keys(t.ent || {}).length + ' คน' + ((t.ent || {})[me] && t.open ? ' · <button class="btn link danger" data-tva="leave">ถอนตัว</button>' : '') + '</p>';
    if (t.st === 'done') h += '<p class="tv-note champ">🏆 ผู้ชนะ: <b>' + esc(((t.ent || {})[champ] || {}).n || '-') + '</b></p>';
    if (t.st === 'done' && champ && champ === me && !bdHas(ME, 'tc')) giveBadge(['tc']);
    /* คู่ของฉันในรอบปัจจุบัน */
    if (t.st === 'run' && cur) {
      var my = TOUR.matches(t, cur).filter(function (m) { return m.a === me || m.b === me; })[0];
      if (my) {
        var opp = my.a === me ? my.b : my.a, on = ((t.ent || {})[opp] || {}).n || '?';
        if (my.bye) h += '<div class="tv-my"><b>รอบที่ ' + cur + ': คุณได้บาย (นับเป็นชนะ)</b><small>รอรอบถัดไป</small></div>';
        else if (my.res) h += '<div class="tv-my done"><b>รอบที่ ' + cur + ': แข่งกับ ' + esc(on) + ' แล้ว</b><small>' + (TOUR.winner(my) === me ? 'คุณชนะ' : TOUR.winner(my) ? 'คุณแพ้' : 'เสมอ') + ' · รอครูเริ่มรอบถัดไป</small></div>';
        else h += '<div class="tv-my"><b>รอบที่ ' + cur + ': แข่งกับ ' + esc(on) + '</b><small>เปิดห้องได้ภายใน ' + (t.win || 60) + ' นาทีหลังครูเริ่มรอบ</small><button class="btn primary" data-tventer="' + esc(my.c) + '">⚔️ เข้าห้องแข่ง</button></div>';
      }
    }
    h += '<h5>ตารางคะแนน</h5><div class="to-tablewrap"><table class="to-table"><thead><tr><th>#</th><th>ชื่อ</th><th>ชนะ</th><th>เสมอ</th><th>แพ้</th><th>คะแนน</th><th>ผลต่าง</th></tr></thead><tbody>' +
      st.map(function (x, i) { return '<tr class="' + (x.pid === me ? 'me ' : '') + (x.pid === champ ? 'champ' : x.out ? 'out' : '') + '"><td>' + (x.pid === champ ? '🏆' : i + 1) + '</td><td>' + esc(x.n) + '</td><td>' + x.w + '</td><td>' + x.d + '</td><td>' + x.l + '</td><td><b>' + x.p + '</b></td><td>' + (x.diff > 0 ? '+' : '') + x.diff + '</td></tr>'; }).join('') + '</tbody></table></div>';
    for (var r = cur; r >= 1; r--) {
      h += '<h5>รอบที่ ' + r + '</h5><ul class="tv-ms">' + TOUR.matches(t, r).map(function (m) {
        var na = esc(((t.ent || {})[m.a] || {}).n || '?'), nb = esc(((t.ent || {})[m.b] || {}).n || '?'), w = TOUR.winner(m), mine = m.a === me || m.b === me ? ' mine' : '';
        if (m.bye) return '<li class="' + mine + '"><b>' + na + '</b> ได้บาย</li>';
        return '<li class="' + mine + '"><span class="' + (w === m.a ? 'win' : '') + '">' + na + '</span><span class="sc">' + (m.res ? m.res.a + ' – ' + m.res.b : 'vs') + '</span><span class="' + (w === m.b ? 'win' : '') + '">' + nb + '</span></li>';
      }).join('') + '</ul>';
    }
    $('tvBody').innerHTML = h;
  }
  /* จบเกมในห้องทัวร์นาเมนต์: ส่งผลเข้าตาราง (คนแรกที่ส่งถูกบันทึก) */
  function tourResult(gm) {
    var m = S.room && S.room.meta; if (!m || !m.tour || !m.tm || S.watch || !ME) return;
    var pl = S.room.players || {}, ua = null, ub = null;
    Object.keys(pl).forEach(function (u) { if (pl[u] && pl[u].pid === m.chalA) ua = u; if (pl[u] && pl[u].pid === m.chalB) ub = u; });
    if (!ua || !ub) return;
    var gone = gm.gone || {}, res = TOUR.resultOf((gm.scores || {})[ua], (gm.scores || {})[ub], !!gone[ua], !!gone[ub]);
    DB.tx('amath/tour/' + m.tour + '/rd/r' + m.tr + '/' + m.tm + '/res', function (cur) { return cur ? undefined : res; }).catch(function () { });
  }
  function bindTour() {
    $('btnTour').onclick = openTours;
    $('tvClose').onclick = function () { modal('mdTour', false); };
    $('tvJoin').onclick = joinTour;
    $('tvCode').addEventListener('input', function () { this.value = this.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
    $('tvCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') joinTour(); });
    $('tvList').addEventListener('click', function (e) { var b = e.target.closest('[data-tv]'); if (b) showTour(b.dataset.tv); });
    $('tvBack').onclick = function () { TV.id = null; loadMyTours(); };
    $('tvRefresh').onclick = function () { loadMyTours(); };
    $('tvBody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tventer]');
      if (b) { modal('mdTour', false); enterChal(b.dataset.tventer); return; }
      var l = e.target.closest('[data-tva="leave"]');
      if (l && TV.id) confirmBox('ถอนตัวจากทัวร์นาเมนต์?', 'สมัครใหม่ได้ด้วยรหัสเดิมถ้ายังเปิดรับสมัคร', function () { DB.set('amath/tour/' + TV.id + '/ent/' + ME.pid, null).then(function () { TV.id = null; loadMyTours(); toast('ถอนตัวแล้ว'); }, function (e2) { toast(accErr(e2), true); }); });
    });
  }

  /* ---------------- เกมย้อนหลัง + ทบทวน (ข้อ 7) ----------------
     เกมบันทึกทุกตาไว้ใน game.hist · เครื่องของผู้เล่นจำเบี้ยในแป้นตอนเริ่มแต่ละตาไว้ (amath_rec)
     จบเกมแล้วเก็บเป็นเกมย้อนหลังในเครื่อง 15 เกมล่าสุด (amath_replays) แล้วให้บอทวิเคราะห์หาตาที่ได้คะแนนมากกว่า */
  var REC = null, RP = null, RP_MAX = 15;
  function recKey() { return (S.solo ? 's' : 'r') + S.code + ':' + ((S.room && S.room.meta && S.room.meta.createdAt) || ''); }
  function recLoad(k) {
    if (REC && REC.k === k) return REC;
    try { REC = JSON.parse(localStorage.getItem('amath_rec')); } catch (e) { REC = null; }
    if (!REC || REC.k !== k) REC = { k: k, r: {} };
    return REC;
  }
  /* จำเบี้ยในแป้นของคนที่ถึงตา (เฉพาะที่เครื่องนี้มองเห็น) */
  function recTurn(gm) {
    if (!gm || gm.over || !S.code) return;
    var u = gm.order[gm.turn], rack = (gm.racks || {})[u];
    if (!rack || !rack.length) return;
    var R = recLoad(recKey()), i = A.arr(gm.hist).length;
    if (R.r[i] && R.r[i].u === u) return;
    R.r[i] = { u: u, k: rack.slice() };
    try { localStorage.setItem('amath_rec', JSON.stringify(R)); } catch (e) { }
  }
  function loadReplays() { try { return JSON.parse(localStorage.getItem('amath_replays')) || []; } catch (e) { return []; } }
  function saveReplay(gm) {
    var hist = A.arr(gm.hist);
    if (!hist.length || !S.room) return null;
    var k = recKey(), R = recLoad(k), pl = S.room.players || {}, names = {}, bots = {};
    gm.order.forEach(function (u) { var p = pl[u] || {}; names[u] = isTeamId(u) ? pname(u) : p.name || '?'; if (p.bot) bots[u] = 1; });
    var x = { id: k, at: Date.now(), lv: lvOf(gm.level), solo: !!S.solo, org: !!S.org, me: me(), names: names, bots: bots, order: gm.order.slice(), hist: hist, racks: R.r, sc: gm.scores, over: gm.over };
    var list = loadReplays().filter(function (r) { return r.id !== k; });
    list.unshift(x);
    while (list.length > RP_MAX) list.pop();
    for (var t = 0; t < 4; t++) {
      try { localStorage.setItem('amath_replays', JSON.stringify(list)); break; } catch (e) { list.pop(); if (!list.length) break; }
    }
    try { localStorage.removeItem('amath_rec'); } catch (e) { } REC = null;
    return x;
  }
  /* กระดานหลังแต่ละตา: boards[k] = กระดานหลังจากเล่นไป k ตา */
  function rpBoards(x) {
    var b = {}, out = [{}];
    x.hist.forEach(function (h) {
      if (h.t === 'play') { b = Object.assign({}, b); A.parseTiles(h.p).forEach(function (q) { b[q.r + '_' + q.c] = { k: q.k, f: q.f }; }); }
      out.push(b);
    });
    return out;
  }
  function rpWhat(h, x) {
    var n = esc(x.names[h.u] || '?');
    if (h.t === 'play') {
      var tiles = A.parseTiles(h.p), v = A.validateMove(RP.boards[RP.hist.indexOf(h)] || {}, tiles, x.lv);
      return n + ' ลง <b>' + esc(v.ok ? v.eqs.map(function (e) { return e.text; }).join('  |  ') : tiles.map(function (q) { return A.show(q.f); }).join(' ')) + '</b> ได้ ' + (h.s || 0) + ' คะแนน';
    }
    if (h.t === 'x') return n + ' เปลี่ยนเบี้ย ' + (h.c || '') + ' ตัว';
    if (h.t === 'timeout') return n + ' หมดเวลา (ข้ามตา)';
    if (h.t === 'resign') return n + ' ยอมแพ้';
    if (h.t === 'forfeit') return n + ' ออกจากเกม';
    return n + ' ผ่าน';
  }
  function openReplays(x) {
    modal('mdReplay', true);
    if (x) { rpOpen(x); return; }
    RP = null; $('rpView').classList.add('hidden'); $('rpPick').classList.remove('hidden'); $('rpTitle').textContent = '🎬 เกมย้อนหลัง';
    var list = loadReplays();
    $('rpPick').innerHTML = list.length ? '<p class="hint">เก็บไว้ในเครื่องนี้ ' + list.length + ' เกมล่าสุด (สูงสุด ' + RP_MAX + ' เกม)</p><ul class="rp-games">' + list.map(function (r, i) {
      var who = r.order.map(function (u) { return esc(r.names[u]) + ' ' + ((r.sc || {})[u] || 0); }).join(' · ');
      return '<li><button class="rp-g" data-i="' + i + '"><b>' + esc(new Date(r.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '</b>' +
        '<span>' + who + '</span><small>' + lvText(r.lv) + ' · ' + r.hist.length + ' ตา' + (r.solo ? ' · เล่นกับบอท' : '') + '</small></button></li>';
    }).join('') + '</ul>' : '<p class="hint">ยังไม่มีเกมย้อนหลัง · เล่นจบ 1 เกมแล้วจะเก็บไว้ให้อัตโนมัติ</p>';
  }
  function rpOpen(x) {
    RP = { x: x, hist: x.hist, boards: rpBoards(x), k: x.hist.length, timer: null, sug: null, rv: {}, busy: false };
    $('rpPick').classList.add('hidden'); $('rpView').classList.remove('hidden');
    $('rpTitle').textContent = '🎬 ' + x.order.map(function (u) { return x.names[u]; }).join(' vs ');
    $('rpSlider').max = x.hist.length; $('rpSlider').value = x.hist.length;
    /* ผู้เล่นที่วิเคราะห์ได้: ต้องมีเบี้ยในแป้นที่จำไว้ · ปกติวิเคราะห์ของตัวเอง (เล่นกับบอทหรือผู้คุมเกมเลือกคนอื่นได้) */
    var can = x.order.filter(function (u) { return !x.bots[u] && rpRackOf(u, 0, true) && (u === x.me || x.solo || x.org); });
    $('rpWho').innerHTML = can.map(function (u) { return '<option value="' + esc(u) + '">' + esc(x.names[u]) + (u === x.me ? ' (ฉัน)' : '') + '</option>'; }).join('');
    $('rpWho').classList.toggle('hidden', can.length < 2);
    $('rpAnalyze').disabled = !can.length;
    $('rpRvMsg').textContent = can.length ? 'ให้บอทระดับยากหาว่าแต่ละตามีทางลงที่ได้คะแนนมากกว่าหรือไม่' : 'เกมนี้ไม่มีข้อมูลเบี้ยในแป้นของคุณ (เช่น เข้าชมอย่างเดียว) จึงดูย้อนหลังได้ แต่วิเคราะห์ไม่ได้';
    $('rpRvList').innerHTML = '';
    rpGo(x.hist.length);
  }
  /* เบี้ยในแป้นของ u ก่อนตาที่ j (any = มีอย่างน้อย 1 ตาหรือไม่) */
  function rpRackOf(u, j, any) {
    var x = RP.x, R = x.racks || {};
    if (any) return Object.keys(R).some(function (i) { return R[i] && R[i].u === u; });
    for (var i = j; i >= 0; i--) {
      if (i < j && x.hist[i] && x.hist[i].u === u) return null;
      if (R[i] && R[i].u === u) return R[i].k;
    }
    return null;
  }
  function rpGo(k) {
    if (!RP) return;
    k = Math.max(0, Math.min(RP.hist.length, k)); RP.k = k; $('rpSlider').value = k;
    var x = RP.x, b = RP.boards[k], last = k > 0 ? RP.hist[k - 1] : null, hot = {}, sug = {};
    if (last && last.t === 'play') A.parseTiles(last.p).forEach(function (q) { hot[q.r + '_' + q.c] = 1; });
    if (RP.sug && RP.sug.k === k) RP.sug.tiles.forEach(function (q) { sug[q.r + '_' + q.c] = q; });
    var h = '';
    for (var r = 0; r < 15; r++) for (var c = 0; c < 15; c++) {
      var key = r + '_' + c, t = b[key] || sug[key], pr = A.premium(r, c);
      h += '<div class="rp-c ' + pr + (t ? ' t' : '') + (hot[key] ? ' hot' : '') + (sug[key] ? ' sug' : '') + '">' + (t ? '<span>' + esc(A.show(t.f)) + '</span>' : '') + '</div>';
    }
    $('rpBoard').innerHTML = h;
    /* คะแนนสะสมถึงตานี้ */
    var sc = {};
    x.order.forEach(function (u) { sc[u] = 0; });
    RP.hist.slice(0, k).forEach(function (e) { if (e.t === 'play') sc[e.u] = (sc[e.u] || 0) + (e.s || 0); });
    var end = k === RP.hist.length && x.over;
    if (end) x.order.forEach(function (u) { sc[u] = (x.sc || {})[u] || 0; });
    var nxt = k < RP.hist.length ? RP.hist[k].u : null;
    $('rpScores').innerHTML = x.order.map(function (u) { return '<span class="rp-sc' + (u === nxt ? ' on' : '') + (u === x.me ? ' me' : '') + '"><b>' + esc(x.names[u]) + '</b>' + sc[u] + '</span>'; }).join('');
    $('rpStep').innerHTML = (k === 0 ? 'เริ่มเกม · กดถัดไปเพื่อดูทีละตา' : 'ตาที่ ' + k + '/' + RP.hist.length + ' · ' + rpWhat(last, x)) +
      (end ? '<br><small>จบเกม (คะแนนรวมหลังปรับเบี้ยที่เหลือและเวลา)</small>' : '') +
      (RP.sug && RP.sug.k === k ? '<br><span class="rp-sugtxt">💡 ตาที่ดีกว่า: ' + esc(RP.sug.text) + ' ได้ ' + RP.sug.score + ' คะแนน (เบี้ยสีเขียว)</span>' : '');
  }
  function rpPlay() {
    if (!RP) return;
    if (RP.timer) { clearInterval(RP.timer); RP.timer = null; $('rpPlayBtn').textContent = '▶'; return; }
    if (RP.k >= RP.hist.length) rpGo(0);
    RP.sug = null; $('rpPlayBtn').textContent = '⏸';
    RP.timer = setInterval(function () { if (!RP || RP.k >= RP.hist.length) { if (RP) { clearInterval(RP.timer); RP.timer = null; } $('rpPlayBtn').textContent = '▶'; return; } rpGo(RP.k + 1); }, 1100);
  }
  function rpStop() { if (RP && RP.timer) { clearInterval(RP.timer); RP.timer = null; $('rpPlayBtn').textContent = '▶'; } }
  function rpAnalyze() {
    if (!RP || RP.busy) return;
    rpStop();
    var x = RP.x, who = $('rpWho').value || x.me, jobs = [];
    RP.hist.forEach(function (h, j) { if (h.u === who && (h.t === 'play' || h.t === 'pass' || h.t === 'x' || h.t === 'timeout')) { var rk = rpRackOf(who, j); if (rk) jobs.push({ j: j, h: h, rack: rk }); } });
    if (!jobs.length) { $('rpRvMsg').textContent = 'ไม่พบตาที่วิเคราะห์ได้'; return; }
    RP.busy = true; $('rpAnalyze').disabled = true; $('rpRvList').innerHTML = '';
    var tot = { mine: 0, best: 0, better: 0 }, my = RP;
    (function next(i) {
      if (RP !== my) return;
      if (i >= jobs.length) {
        RP.busy = false; $('rpAnalyze').disabled = false;
        var pct = tot.best ? Math.round(tot.mine / tot.best * 100) : 100;
        $('rpRvMsg').innerHTML = '<b>สรุป:</b> ' + jobs.length + ' ตา · ทำได้ ' + tot.mine + ' คะแนน จากที่ดีที่สุดที่พบ ' + tot.best + ' (' + pct + '%) · มีตาที่ลงได้ดีกว่า ' + tot.better + ' ตา · แตะรายการเพื่อดูบนกระดาน';
        return;
      }
      var J = jobs[i], board = RP.boards[J.j];
      $('rpRvMsg').textContent = 'กำลังวิเคราะห์ตาที่ ' + (i + 1) + '/' + jobs.length + '…';
      botThink({ order: [who], turn: 0, board: board, racks: (function () { var o = {}; o[who] = J.rack; return o; })(), bag: [], scores: {}, level: x.lv, log: [], hist: [] }, who, 'review').then(function (res) {
        if (RP !== my) return;
        var mine = J.h.t === 'play' ? (J.h.s || 0) : 0, best = mine, txt = '', tiles = null;
        if (res && res.type === 'play' && res.score > mine) {
          tiles = res.placements.map(function (p) { return { r: p.r, c: p.c, k: J.rack[p.i], f: p.f }; });
          var v = A.validateMove(board, tiles, x.lv);
          if (v.ok) { best = v.score; txt = v.eqs.map(function (e) { return e.text; }).join('  |  '); } else tiles = null;
        }
        tot.mine += mine; tot.best += Math.max(best, mine); if (tiles) tot.better++;
        RP.rv[J.j] = tiles ? { k: J.j, tiles: tiles, text: txt, score: best } : null;
        var li = document.createElement('li');
        li.className = 'rp-rv' + (tiles ? ' up' : ' ok'); li.dataset.j = J.j;
        li.innerHTML = '<span class="rp-n">ตาที่ ' + (J.j + 1) + '</span><span class="rp-m">' + rpWhat(J.h, x).replace(esc(x.names[who]) + ' ', '') + '</span>' +
          (tiles ? '<span class="rp-b">💡 ดีกว่า: <b>' + esc(txt) + '</b> ได้ ' + best + ' (+' + (best - mine) + ')</span>' : '<span class="rp-b ok">✓ ดีที่สุดเท่าที่บอทหาได้</span>');
        $('rpRvList').appendChild(li);
        setTimeout(function () { next(i + 1); }, 30);
      });
    })(0);
  }
  function bindReplay() {
    $('btnReplays').onclick = function () { openReplays(null); };
    $('enReplay').onclick = function () { var x = loadReplays().filter(function (r) { return r.id === recKey(); })[0]; modal('mdEnd', false); openReplays(x || null); S.rpFromEnd = true; };
    $('rpClose').onclick = function () {
      rpStop(); RP = null; modal('mdReplay', false);
      /* เปิดจากหน้าต่างผลการแข่งขัน → ปิดแล้วกลับไปหน้าต่างผลเดิม */
      if (S.rpFromEnd && S.room && S.room.game && S.room.game.over && !$('scrGame').classList.contains('hidden')) modal('mdEnd', true);
      S.rpFromEnd = false;
    };
    $('btnReplays').addEventListener('click', function () { S.rpFromEnd = false; });
    $('rpBack').onclick = function () { rpStop(); openReplays(null); };
    $('rpPick').addEventListener('click', function (e) { var b = e.target.closest('[data-i]'); if (b) rpOpen(loadReplays()[+b.dataset.i]); });
    $('rpCtl').addEventListener('click', function (e) {
      var b = e.target.closest('[data-rp]'); if (!b || !RP) return;
      var a = b.dataset.rp;
      if (a === 'play') { rpPlay(); return; }
      rpStop(); RP.sug = null;
      rpGo(a === 'first' ? 0 : a === 'last' ? RP.hist.length : RP.k + (a === 'next' ? 1 : -1));
    });
    $('rpSlider').addEventListener('input', function () { rpStop(); if (RP) { RP.sug = null; rpGo(+this.value); } });
    $('rpAnalyze').onclick = rpAnalyze;
    $('rpRvList').addEventListener('click', function (e) {
      var li = e.target.closest('[data-j]'); if (!li || !RP) return;
      var j = +li.dataset.j; rpStop(); RP.sug = RP.rv[j] || null; rpGo(j);
      $('rpBoard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  /* ---------- ผู้คุมเกม: ดูเบี้ยในมือผู้เล่น (เปิด/ปิดได้ เช่น ปิดก่อนฉายจอ) ---------- */
  function renderOrgRacks(gm) {
    var box = $('opRacks'), on = !!S.orgShow;
    box.classList.toggle('hidden', !on);
    if (!on) { if (box.innerHTML) box.innerHTML = ''; return; }
    var racks = gm.racks || {}, gone = gm.gone || {};
    var h = A.arr(gm.order).map(function (u) {
      var r = A.arr(racks[u]);
      return '<div class="op-row"><span class="op-nm" style="color:' + pcolor(u) + '">' + esc(pname(u)) + '</span><span class="op-tiles">' +
        (gone[u] ? '<em>' + (gm.goneWhy && gm.goneWhy[u] === 'resign' ? 'ยอมแพ้แล้ว' : 'ออกจากเกมแล้ว') + '</em>' : r.map(function (k) { return '<i class="mt' + (k === '?' ? ' blank' : '') + '">' + esc(A.label(k)) + '</i>'; }).join('')) + '</span></div>';
    }).join('');
    if (box.innerHTML !== h) box.innerHTML = h;
  }

  /* ---------- การ์ดผู้เล่น (สร้างครั้งเดียว แล้วอัปเดตค่า ตัวเลขวิ่ง) ---------- */
  function renderPlayers(gm) {
    var box = $('gPlayers'), key = gm.order.join('|');
    if (box.dataset.k !== key) {
      box.dataset.k = key;
      box.innerHTML = gm.order.map(function (u) {
        var p = S.room.players[u] || {};
        return '<div class="pchip' + (u === me() ? ' me' : '') + (p.pid && u !== S.uid ? ' mem' : '') + (isTeamId(u) ? ' team' : '') + '" data-u="' + esc(u) + '" title="' + esc(pname(u)) + '">' + pAvatar(u, pname(u), pcolor(u), p.bot) +
          '<div class="meta"><div class="nm"><i class="dot"></i>' + esc(pname(u)) + pLv(u) + '</div><div class="sc" data-v="0">0</div><div class="rk"></div><div class="clk"></div><div class="ps"></div></div></div>';
      }).join('');
    }
    Array.prototype.forEach.call(box.children, function (el, i) {
      var u = gm.order[i];
      el.classList.toggle('turn', !gm.over && gm.turn === i);
      countTo(el.querySelector('.sc'), gm.scores[u] || 0);
      var n = gm.gone && gm.gone[u] ? 0 : rackCountOf(gm, u), rk = el.querySelector('.rk');
      if (rk.childElementCount !== n) rk.innerHTML = new Array(n + 1).join('<i></i>');
    });
    paintPresence(gm);
  }
  function paintPresence(gm) {
    var box = $('gPlayers'); if (!box || !S.room) return;
    var now = D().now();
    Array.prototype.forEach.call(box.children, function (el) {
      var u = el.dataset.u, p = S.room.players[u] || {}, ps = el.querySelector('.ps');
      var gone = !!(gm.gone && gm.gone[u]), off = !gone && !p.bot && !(u === me() && !S.watch) ? awayOf(S.room, u, now) : null;
      el.classList.toggle('gone', gone);
      el.classList.toggle('off', !!off);
      var txt = '';
      if (gone) txt = goneText(gm, u);
      else if (off && !gm.over) { var left = Math.max(0, Math.ceil((AWAY_LIMIT - (now - off)) / 1000)); txt = 'ออกจากเกม · กลับได้อีก ' + Math.floor(left / 60) + ':' + ('0' + left % 60).slice(-2); }
      else if (off) txt = 'ออกจากเกม';
      if (ps.textContent !== txt) ps.textContent = txt;
    });
  }
  /* แถบคะแนนสด (จอใหญ่) */
  function renderLive(gm) {
    var box = $('gLive'), ids = gm.order.slice().sort(function (a, b) { return (gm.scores[b] || 0) - (gm.scores[a] || 0); });
    var max = Math.max(1, Math.max.apply(null, ids.map(function (u) { return gm.scores[u] || 0; })));
    if (box.dataset.k !== gm.order.join('|')) {
      box.dataset.k = gm.order.join('|');
      box.innerHTML = gm.order.map(function (u) {
        var p = S.room.players[u] || {};
        return '<div class="lrow" data-u="' + esc(u) + '">' + pAvatar(u, pname(u), pcolor(u), p.bot) + '<span class="lname">' + esc(pname(u)) + pLv(u) + '</span><span class="lsc" data-v="0">0</span><span class="lbar"><i style="width:0;background:' + pcolor(u) + '"></i></span></div>';
      }).join('');
    }
    var rows = {}; Array.prototype.forEach.call(box.children, function (r) { rows[r.dataset.u] = r; });
    var h = (box.firstChild && box.firstChild.offsetHeight + 10) || 46;
    gm.order.forEach(function (u, i) {
      var r = rows[u]; if (!r) return;
      var rank = ids.indexOf(u);
      r.style.transform = 'translateY(' + ((rank - i) * h) + 'px)';
      countTo(r.querySelector('.lsc'), gm.scores[u] || 0);
      r.querySelector('.lbar i').style.width = Math.max(3, Math.round(Math.max(0, gm.scores[u] || 0) / max * 100)) + '%';
    });
  }

  /* ---------- ตัวช่วยระหว่างวาง ---------- */
  function assistOn() { return !S.room || !S.room.meta || S.room.meta.assist !== false; }
  function pendingCheck(gm, rack) {
    if (!S.pending.length || gm.over) return null;
    var v = A.validateMove(gm.board, S.pending.map(function (p) { return { r: p.r, c: p.c, k: rack[p.i], f: p.f }; }), gm.level);
    if (!v.ok && /ยังไม่ได้วาง/.test(v.err)) return null;
    return v;
  }
  /* ช่องว่างที่อยู่ติดเบี้ยบนกระดาน (หรือช่องดาวในตาแรก) */
  function hintCells(gm) {
    var occ = {}, out = [], k;
    Object.keys(gm.board).forEach(function (key) { occ[key] = 1; });
    S.pending.forEach(function (p) { occ[p.r + '_' + p.c] = 1; });
    if (!Object.keys(occ).length) return ['7_7'];
    for (var r = 0; r < 15; r++) for (var c = 0; c < 15; c++) {
      k = r + '_' + c;
      if (occ[k]) continue;
      if (occ[(r - 1) + '_' + c] || occ[(r + 1) + '_' + c] || occ[r + '_' + (c - 1)] || occ[r + '_' + (c + 1)]) out.push(k);
    }
    return out;
  }
  function bagDraw(n) {
    var rk = $('rack').getBoundingClientRect();
    if (S.use3D) window.AMATH3D.drawFromBag(n, { x: rk.left + rk.width / 2, y: rk.top + rk.height / 2 });
    setTimeout(function () { SFX.play('pick'); }, 500);
  }

  /* ---------- แจกแจงคะแนน ---------- */
  function breakdown(board, cells) {
    var isNew = {}; cells.forEach(function (k) { isNew[k] = 1; });
    var pls = cells.map(function (k) { return k.split('_').map(Number); });
    function at(r, c) { return (r < 0 || r > 14 || c < 0 || c > 14) ? null : board[r + '_' + c]; }
    function run(r, c, d) {
      var dr = d === 'v' ? 1 : 0, dc = d === 'h' ? 1 : 0;
      while (at(r - dr, c - dc)) { r -= dr; c -= dc; }
      var out = [];
      while (at(r, c)) { out.push({ r: r, c: c, key: r + '_' + c, t: at(r, c) }); r += dr; c += dc; }
      return out;
    }
    var seqs = [], dir = null;
    if (pls.length > 1) dir = pls.every(function (p) { return p[0] === pls[0][0]; }) ? 'h' : 'v';
    if (dir) {
      var m = run(pls[0][0], pls[0][1], dir); if (m.length > 1) seqs.push(m);
      var perp = dir === 'h' ? 'v' : 'h';
      pls.forEach(function (p) { var s2 = run(p[0], p[1], perp); if (s2.length > 1) seqs.push(s2); });
    } else ['h', 'v'].forEach(function (d) { var s2 = run(pls[0][0], pls[0][1], d); if (s2.length > 1) seqs.push(s2); });
    return seqs.map(function (seq) {
      var items = seq.map(function (x) {
        var pr = isNew[x.key] ? A.premium(x.r, x.c) : '';
        return { key: x.key, f: x.t.f, k: x.t.k, pt: A.PTS[x.t.k] || 0, pm: pr === 'B' || pr === 'S' ? 3 : pr === 'O' ? 2 : 1, em: pr === 'R' ? 3 : pr === 'Y' ? 2 : 1, isNew: !!isNew[x.key] };
      });
      var sum = items.reduce(function (a, i) { return a + i.pt * i.pm; }, 0), em = items.reduce(function (a, i) { return a * i.em; }, 1);
      return { items: items, sum: sum, em: em, score: sum * em };
    });
  }
  /* แสดงการคิดคะแนนทีละเบี้ย คืนค่าเวลาที่ใช้ (มิลลิวินาที) */
  function brkPlan(e, gm) {
    var eqs = breakdown(gm.board, A.arr(e.cells)), total = eqs.reduce(function (a, q) { return a + q.items.length; }, 0);
    var step = Math.max(70, Math.min(170, 2200 / Math.max(1, total)));
    return { eqs: eqs, step: step, t: 250 + total * step + 250 * eqs.length + (e.bingo ? 250 : 0) };
  }
  function showBreakdown(e, gm) {
    var pl = brkPlan(e, gm), eqs = pl.eqs, step = pl.step;
    var fx = $('fx'), box = document.createElement('div');
    Array.prototype.forEach.call(fx.querySelectorAll('.snote'), function (x) { x.remove(); });  /* ไม่ให้ซ้อนกับป้ายแจกแจงคะแนน */
    box.className = 'brk';
    var t = 250, html = '<div class="brk-h">' + esc(pname(e.uid)) + ' ลงสมการ</div>';
    eqs.forEach(function (q, qi) {
      html += '<div class="brk-eq">';
      q.items.forEach(function (it) {
        var badge = it.pm > 1 ? '<b class="pm">×' + it.pm + '</b>' : it.em > 1 ? '<b class="em">สมการ×' + it.em + '</b>' : '';
        html += '<span class="bt' + (it.isNew ? ' new' : '') + (it.k === '?' ? ' blank' : '') + '" style="animation-delay:' + Math.round(t) + 'ms"><i>' + esc(A.show(it.f)) + '</i><small>' + (it.pt * it.pm) + '</small>' + badge + '</span>';
        if (S.use3D) window.AMATH3D.pulse(it.key, t, 380);
        else { (function (key, d) { setTimeout(function () { var c = document.querySelector('.cell[data-r="' + key.split('_')[0] + '"][data-c="' + key.split('_')[1] + '"]'); if (c) { c.classList.add('pulse'); setTimeout(function () { c.classList.remove('pulse'); }, 400); } }, d); })(it.key, t); }
        t += step;
      });
      var parts = q.items.map(function (it) { return it.pm > 1 ? it.pt + '×' + it.pm : String(it.pt); }).join(' + ');
      html += '</div><div class="brk-f" style="animation-delay:' + Math.round(t) + 'ms">' + (q.em > 1 ? '(' + parts + ') × ' + q.em : parts) + ' = <b>' + q.score + '</b></div>';
      t += 250;
    });
    if (e.bingo) { html += '<div class="brk-f bingo" style="animation-delay:' + Math.round(t) + 'ms">ลงครบ 8 ตัว บิงโก +40</div>'; t += 250; }
    html += '<div class="brk-t" style="animation-delay:' + Math.round(t) + 'ms">รวม <b>' + e.score + '</b> คะแนน</div>';
    box.innerHTML = html;
    fx.appendChild(box);
    var life = t + 1800;
    setTimeout(function () { box.classList.add('out'); }, life - 400);
    setTimeout(function () { box.remove(); }, life);
    return t;
  }

  /* ---------- ป้ายบอกตา ---------- */
  function turnBanner(gm) {
    if (!gm || gm.over || $('scrGame').classList.contains('hidden')) return;
    var u = gm.order[gm.turn], fx = $('fx'), b = document.createElement('div');
    b.className = 'turnb' + (u === me() ? ' me' : '');
    b.innerHTML = u === me() ? 'ถึงตา' + youT() + 'แล้ว!' : 'ตาของ <span style="color:' + pcolor(u) + '">' + esc(pname(u)) + '</span>';
    fx.appendChild(b); setTimeout(function () { b.remove(); }, 1700);
  }

  /* เอฟเฟกต์เมื่อมีการลงเบี้ย: เสียง แจกแจงคะแนน ตัวเลขคะแนนเด้ง และพลุตอนบิงโก
     คืนค่าเวลาที่ควรรอก่อนแสดงป้ายบอกตาถัดไป */
  /* ถ้าป้ายแจกแจงคะแนนของตาก่อนยังแสดงอยู่ (เช่น บอทลงต่อทันที) จะรอให้ป้ายเดิมจบก่อนแล้วค่อยแสดง ไม่ซ้อนกัน */
  function announce(gm) {
    var e = gm.last, now = Date.now(), lag = Math.max(0, (S.fxUntil || 0) - now);
    if (e.type !== 'play') { SFX.play('soft'); S.lastAnnounce = Math.max(300, lag); return S.lastAnnounce; }
    SFX.play(e.uid === me() ? 'good' : 'drop');
    var g0 = game() || gm, cells = A.arr(e.cells), start = S.use3D ? 650 : 150, code0 = S.code, plan = brkPlan(e, g0);
    S.fxUntil = now + lag + start + plan.t + (e.bingo ? 2600 : 1700);
    setTimeout(function () {
      if (S.code !== code0 || $('scrGame').classList.contains('hidden')) return;
      var dur = showBreakdown(e, g0);
      setTimeout(function () {
        var pos = S.use3D ? window.AMATH3D.screenPos(cells) : null;
        var fx = $('fx'), el = document.createElement('div');
        el.className = 'pop'; el.textContent = '+' + e.score;
        el.style.left = (pos ? pos.x : fx.clientWidth / 2) + 'px'; el.style.top = (pos ? pos.y : fx.clientHeight / 2) + 'px';
        fx.appendChild(el); setTimeout(function () { el.remove(); }, 1600);
        SFX.play('good');
        if (e.bingo) {
          if (S.use3D) window.AMATH3D.burst('bingo', cells);
          SFX.play('bingo');
          var b = document.createElement('div'); b.className = 'banner'; b.innerHTML = 'บิงโก!<small>+40 คะแนน</small>';
          fx.appendChild(b); setTimeout(function () { b.remove(); }, 2600);
        }
      }, dur);
    }, lag + start);
    var est = lag + start + plan.t + 900 + (e.bingo ? 1400 : 0);
    S.lastAnnounce = est;
    return est;
  }

  function renderRack(gm, rack) {
    var used = {};
    S.pending.forEach(function (p) { used[p.i] = 1; });
    var h = '';
    for (var s = 0; s < 8; s++) {
      var i = S.view[s];
      if (i === undefined || i >= rack.length) { h += '<div class="rslot"></div>'; continue; }
      var k = rack[i], cls = 'rtile';
      if (k === '?') cls += ' blank';
      if (k === '+/-' || k === '×/÷') cls += ' dual';
      if (used[i]) cls += ' used';
      if (S.exMode && S.exSel[i]) cls += ' ex';
      var st = '';
      if (S.fresh && S.fresh[i] && S.freshAt) { var dl = S.freshAt - Date.now() + (i - Math.min.apply(null, Object.keys(S.fresh).map(Number))) * 140; if (dl > -600) { cls += ' fresh'; st = ' style="animation-delay:' + Math.max(0, dl) + 'ms"'; } }
      h += '<div class="' + cls + '" data-i="' + i + '"' + st + '>' + esc(A.label(k)) + (A.PTS[k] != null ? '<span class="p">' + A.PTS[k] + '</span>' : '') + '</div>';
    }
    $('rack').innerHTML = h;
  }

  function stageNote(m) {
    var fx = $('fx'); if (!fx) { toast(m); return; }
    Array.prototype.forEach.call(fx.querySelectorAll('.snote'), function (x) { x.remove(); });
    var el = document.createElement('div'); el.className = 'snote'; el.textContent = m;
    /* ถ้าป้ายแจกแจงคะแนนยังแสดงอยู่ ให้วางต่อใต้ป้ายนั้น ไม่ทับกัน */
    var brk = fx.querySelector('.brk:not(.out)'); if (brk) el.style.top = (brk.offsetTop + brk.offsetHeight + 8) + 'px';
    fx.appendChild(el); setTimeout(function () { el.classList.add('out'); }, 2600); setTimeout(function () { el.remove(); }, 3000);
  }
  function logText(e, forToast) {
    var who = e.uid === me() ? (isTeamId(me()) ? (forToast ? 'ทีมคุณ' : 'ทีมเรา') : (forToast ? 'คุณ' : 'ฉัน')) : pname(e.uid);
    if (e.type === 'play') return who + ' ลง ' + e.text + ' ได้ ' + e.score + ' คะแนน' + (e.bingo ? ' (บิงโก +40)' : '');
    if (e.type === 'exchange') return who + ' เปลี่ยนเบี้ย ' + e.count + ' ตัว';
    if (e.type === 'timeout') return who + ' หมดเวลา (ผ่าน)';
    if (e.type === 'forfeit') return who + ' ออกจากเกมเกิน 5 นาที (แพ้)';
    if (e.type === 'resign') return who + ' ขอยอมแพ้';
    return who + ' ผ่าน';
  }
  function renderLog(gm) {
    var key = gm.moveNo + ':' + gm.log.length + ':' + (gm.over ? 1 : 0);
    if (S.logKey === key) return;
    S.logKey = key;
    var items = gm.log.slice().reverse().map(function (e) {
      var who = '<span class="who" style="color:' + pcolor(e.uid) + '">' + esc(pname(e.uid)) + '</span>';
      if (e.type === 'play') return '<li>' + who + '<span class="eq">' + esc(e.text) + (e.bingo ? ' <span class="bingo">บิงโก</span>' : '') + '</span><span class="pt">+' + e.score + '</span></li>';
      if (e.type === 'exchange') return '<li>' + who + '<span class="eq">♻ เปลี่ยนเบี้ย ' + e.count + ' ตัว</span></li>';
      if (e.type === 'timeout') return '<li>' + who + '<span class="eq">⏱ หมดเวลา (ผ่าน)</span></li>';
      if (e.type === 'forfeit') return '<li>' + who + '<span class="eq">🚪 ออกจากเกมเกิน 5 นาที (แพ้)</span></li>';
      if (e.type === 'resign') return '<li>' + who + '<span class="eq">🏳 ขอยอมแพ้</span></li>';
      return '<li>' + who + '<span class="eq">⏭ ผ่าน</span></li>';
    }).join('') || '<li class="hint">ยังไม่มีการลงเบี้ย</li>';
    $('gLog').innerHTML = items; $('gLog2').innerHTML = items;
  }

  /* ---------------- การวางเบี้ย ---------------- */
  /* ---------- ขอยอมแพ้ ---------- */
  function canResign(gm) { return !!(gm && !gm.over && !S.watch && S.room && S.room.meta.status === 'playing' && A.arr(gm.order).indexOf(me()) >= 0 && !(gm.gone && gm.gone[me()])); }
  function askResign() {
    var gm = game(); if (!canResign(gm)) return;
    var mine = me(), others = A.arr(gm.order).filter(function (u) { return u !== mine && !(gm.gone && gm.gone[u]); }).length;
    var txt = others >= 2 ? 'คุณจะแพ้และออกจากการแข่งขันนี้ ผู้เล่นคนอื่นจะเล่นต่อจนจบเกม' : isTeamId(mine) ? 'เกมจะจบทันที และทีมของคุณเป็นฝ่ายแพ้ (ยอมแพ้แทนทั้งทีม)' : 'เกมจะจบทันที และคุณเป็นฝ่ายแพ้';
    confirmBox('ยืนยันขอยอมแพ้?', txt, function () {
      if (S.drag) cancelDrag(false);
      S.pending = [];
      txOn(rootP() + S.code, function (cur) {
        if (!cur.game) return { __err: 'ไม่พบเกม' };
        var g = fullGame(cur), r = A.applyForfeit(g, mine, D().now(), isHumanIn(cur), 'resign');
        if (r.err) return { __err: r.err };
        return splitInto(cur, g);
      }).then(function (r) { if (!r.ok) toast(r.err || 'ยอมแพ้ไม่สำเร็จ', true); });
    });
  }
  function goneText(gm, u) { return gm.goneWhy && gm.goneWhy[u] === 'resign' ? 'ยอมแพ้' : 'ออกเกิน 5 นาที · แพ้'; }

  /* แตะเบี้ยว่าง / เบี้ยคู่ ที่วางบนกระดานแล้ว เพื่อเลือกค่าใหม่ */
  function repickFace(p) {
    var gm = game(); if (!canPlace(gm)) return;
    var k = (gm.racks[me()] || [])[p.i];
    if (!A.needsChoice(k)) return;
    pickFace(k, function (f) {
      if (S.pending.indexOf(p) < 0 || !canPlace(game())) return;
      p.f = f; SFX.play('place'); renderGame();
    });
  }
  function onRackTap(i) {
    var gm = game(); if (!gm || gm.over) return;
    if (S.exMode) { if (S.exSel[i]) delete S.exSel[i]; else S.exSel[i] = 1; SFX.play('pick'); renderGame(); return; }
    if (S.tapHint) { S.tapHint = false; toast(canPlace(gm) ? 'ลากเบี้ยไปวางบนกระดาน' : 'ยังไม่ถึงตาคุณ'); }
  }
  var pkCb = null;
  function pickFace(k, cb) {
    $('pkTitle').textContent = k === '?' ? 'เบี้ยว่าง: เลือกตัวเลขหรือเครื่องหมาย' : 'เลือกเครื่องหมาย';
    $('pkOpts').innerHTML = A.facesFor(k, curLevel()).map(function (f) { return '<button data-f="' + esc(f) + '">' + esc(A.show(f)) + '</button>'; }).join('');
    pkCb = cb; modal('mdPick', true);
  }

  function submit() {
    var gm = game(); if (!isMyTurn(gm) || !S.pending.length || S.busy) return;
    var rack = gm.racks[me()];
    var v = A.validateMove(gm.board, S.pending.map(function (p) { return { r: p.r, c: p.c, k: rack[p.i], f: p.f }; }), gm.level);
    if (!v.ok) {
      toast(v.err + ' (เบี้ยกลับแป้นแล้ว)', true); SFX.play('error');
      if (S.use3D) window.AMATH3D.shake();
      setTimeout(function () { S.pending = []; renderGame(); }, S.use3D ? 450 : 0);
      return;
    }
    var moveNo = gm.moveNo, actor = me(), pl = S.pending.map(function (p) { return { i: p.i, r: p.r, c: p.c, f: p.f }; });
    S.busy = true; renderGame();
    txGame(S.code, function (cur) {
      var g = A.norm(cur);
      if (g.moveNo !== moveNo) return { __err: 'ตานี้เปลี่ยนไปแล้ว' };
      var r = A.applyPlay(g, actor, pl, D().now());
      if (r.err) return { __err: r.err };
      return g;
    }).then(function (r) { S.busy = false; if (!r.ok) { toast(r.err || 'ลงไม่สำเร็จ', true); SFX.play('error'); } renderGame(); });
  }
  function doPass() {
    var gm = game(); if (!isMyTurn(gm)) return;
    confirmBox('ผ่านตานี้?', 'คุณจะไม่ได้ลงเบี้ยในตานี้', function () {
      var moveNo = gm.moveNo, actor = me();
      txGame(S.code, function (cur) {
        var g = A.norm(cur);
        if (g.moveNo !== moveNo) return { __err: 'ตานี้เปลี่ยนไปแล้ว' };
        var r = A.applyPass(g, actor, D().now()); if (r.err) return { __err: r.err };
        return g;
      }).then(function (r) { if (!r.ok) toast(r.err, true); });
    });
  }
  function startExchange() {
    var gm = game(); if (!isMyTurn(gm)) return;
    if (gm.bag.length < A.MIN_BAG_EXCHANGE) { toast('เบี้ยในถุงเหลือไม่ถึง 5 ตัว เปลี่ยนเบี้ยไม่ได้', true); return; }
    if (S.drag) cancelDrag(false);
    S.pending = []; S.exMode = true; S.exSel = {}; renderGame();
  }
  function confirmExchange() {
    var gm = game(); var idx = Object.keys(S.exSel).map(Number);
    if (!idx.length) { toast('แตะเลือกเบี้ยที่ต้องการเปลี่ยนก่อน', true); return; }
    confirmBox('เปลี่ยนเบี้ย ' + idx.length + ' ตัว?', 'การเปลี่ยนเบี้ยจะเสีย 1 ตา', function () {
      var moveNo = gm.moveNo, actor = me();
      txGame(S.code, function (cur) {
        var g = A.norm(cur);
        if (g.moveNo !== moveNo) return { __err: 'ตานี้เปลี่ยนไปแล้ว' };
        var r = A.applyExchange(g, actor, idx, D().now()); if (r.err) return { __err: r.err };
        return g;
      }).then(function (r) { S.exMode = false; S.exSel = {}; if (!r.ok) toast(r.err, true); renderGame(); });
    });
  }

  /* ---------------- เวลา ---------------- */
  function tick() {
    if (S.room && S.room.game && S.room.meta && S.room.meta.status === 'playing' && !$('scrGame').classList.contains('hidden')) { paintPresence(S.room.game); checkForfeit(); }
    var el = $('gTimer'), gm = S.room && S.room.game && S.room.meta.status === 'playing' ? S.room.game : null;
    /* พักเกมอยู่: นาฬิกาค้างค่าเดิม ไม่นับเวลา ไม่ข้ามตา */
    if (gm && !gm.over && isPaused()) return;
    if (!gm || gm.over || $('scrGame').classList.contains('hidden')) { el.textContent = '--:--'; el.classList.remove('warn'); if (S.use3D && gm && gm.over) window.AMATH3D.setClock('--:--', false); return; }
    if (gm.time && gm.time.mode === 'total') { tickTotal(gm, el); return; }
    var lim = (S.room.meta.timeLimit || 180) * 1000;
    var left = Math.ceil((lim - (D().now() - (gm.turnStart || 0))) / 1000);
    var s = Math.max(0, left);
    el.textContent = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
    el.classList.toggle('warn', s <= 15);
    var chip = document.querySelector('.pchip.turn');
    if (chip) { chip.style.setProperty('--p', Math.max(0, Math.min(1, (lim / 1000 - Math.max(0, (D().now() - (gm.turnStart || 0)) / 1000)) / (lim / 1000))).toFixed(3)); chip.classList.toggle('warn', s <= 15); }
    if (S.use3D) window.AMATH3D.setClock(el.textContent, s <= 15);
    if (s <= 10 && s > 0 && S.lastTickSec !== s && S.room.game.order && A.arr(S.room.game.order)[S.room.game.turn || 0] === me()) { S.lastTickSec = s; SFX.play('tick'); }
    if (left <= -1 && S.timeoutTried !== gm.moveNo && (!S.watch || S.org)) {
      S.timeoutTried = gm.moveNo;
      var moveNo = gm.moveNo;
      txGame(S.code, function (cur) {
        var g = A.norm(cur);
        if (g.moveNo !== moveNo || g.over) return { __err: 'skip' };
        if (D().now() - (g.turnStart || 0) < lim) return { __err: 'skip' };
        var r = A.applyPass(g, g.order[g.turn], D().now(), 'timeout'); if (r.err) return { __err: r.err };
        return g;
      });
    }
  }

  /* นาฬิกาเวลารวมทั้งเกม (แบบนาฬิกาแข่งขัน) */
  function tickTotal(gm, el) {
    var now = D().now(), order = A.arr(gm.order), cu = order[gm.turn || 0], ms = gm.time.ms;
    var left = clockLeft(gm, cu, now);
    el.textContent = fmtClock(left);
    el.classList.toggle('warn', left <= 60000);
    Array.prototype.forEach.call($('gPlayers').children, function (c) {
      var u = c.dataset.u, l = clockLeft(gm, u, now), k = c.querySelector('.clk');
      var t = (gm.gone && gm.gone[u]) ? '' : '⏱ ' + fmtClock(l) + (l < 0 && gm.time.over === 'penalty' ? ' (−' + 10 * Math.ceil(-l / 60000) + ')' : '');
      if (k && k.textContent !== t) k.textContent = t;
      if (k) k.classList.toggle('neg', l <= 0);
      if (u === cu) { c.style.setProperty('--p', Math.max(0, Math.min(1, l / ms)).toFixed(3)); c.classList.toggle('warn', l <= 60000); }
    });
    if (S.use3D) window.AMATH3D.setClock(el.textContent, left <= 60000);
    var sec = Math.ceil(left / 1000);
    if (sec <= 10 && sec > 0 && S.lastTickSec !== sec && cu === me()) { S.lastTickSec = sec; SFX.play('tick'); }
    /* ข้ามตาอัตโนมัติเมื่อเวลาหมด (ถ้าตั้งค่าไว้แบบนี้) */
    if (gm.time.over === 'skip' && left <= 0 && S.timeoutTried !== gm.moveNo && (!S.watch || S.org)) {
      S.timeoutTried = gm.moveNo;
      var moveNo = gm.moveNo;
      txGame(S.code, function (cur) {
        var g = A.norm(cur), n2 = D().now();
        if (g.moveNo !== moveNo || g.over) return { __err: 'skip' };
        if (clockLeft(g, g.order[g.turn], n2) > 0) return { __err: 'skip' };
        var r = A.applyPass(g, g.order[g.turn], n2, 'timeout'); if (r.err) return { __err: r.err };
        return g;
      });
    }
  }

  /* ---------------- แชทในห้อง ---------------- */
  var EMO_QUICK = ['👍', '😂', '😮', '👏', '🔥', '🎉', '😅', '🤔'];
  var EMO_ALL = ['😀', '😁', '😂', '🤣', '😊', '😍', '🥰', '😎', '🤩', '😇', '🙂', '😉', '😜', '🤪', '😅', '😆', '🤔', '🤗', '😮', '😲', '😱', '😢', '😭', '😤', '😡', '🥳', '😴', '🙏', '👍', '👎', '👏', '🙌', '💪', '✌️', '👌', '🤝', '❤️', '💙', '💚', '💯', '🔥', '⭐', '✨', '🎉', '🏆', '🥇', '🎯', '🧠', '➕', '➖', '✖️', '➗', '🟰', '🔢'];
  function startChat(code) {
    S.chat = { msgs: [], seen: null, code: code };
    S.unsubs.push(D().onLast(rootP() + code + '/chat', 60, function (v) { renderChat(v || {}); }, true));
    updateChatUI();
  }
  function chatHost() { return !!(S.room && S.room.meta && S.room.meta.host === S.uid && (!S.watch || S.org)); }
  function chatAllowed() { return !(S.room && S.room.meta && S.room.meta.chatOff) || chatHost(); }
  function chatScreen() { return S.code && !S.solo && (!$('scrLobby').classList.contains('hidden') || !$('scrGame').classList.contains('hidden')); }
  function wideLayout() { return window.matchMedia('(min-width: 900px) and (orientation: landscape)').matches; }
  function updateChatUI() {
    var on = !!chatScreen(), inGame = on && !$('scrGame').classList.contains('hidden');
    document.body.classList.toggle('in-game', inGame);
    $('chatBtn').classList.toggle('hidden', !on || inGame);
    $('btnChatBar').classList.toggle('hidden', !inGame);
    if (!on && S.chatOpen) closeChat();
    var off = !!(S.room && S.room.meta && S.room.meta.chatOff), host = chatHost();
    $('chatOff').classList.toggle('hidden', !host);
    $('chatOff').textContent = off ? '🔈' : '🔇';
    $('chatOff').title = off ? 'เปิดแชท' : 'ปิดแชท';
    var who = S.room && S.room.meta && S.room.meta.organizer ? 'ผู้คุมเกม' : 'เจ้าของห้อง';
    $('chatNote').textContent = host ? 'แชทปิดอยู่ ผู้เล่นและผู้ชมส่งข้อความไม่ได้ (คุณยังส่งได้)' : who + 'ปิดแชทอยู่';
    $('chatNote').classList.toggle('hidden', !off);
    var can = chatAllowed(), myT = chatTeam();
    if (!myT) S.chatTeam = false;
    $('chatTm').classList.toggle('hidden', !myT);
    $('chatTm').classList.toggle('on', !!S.chatTeam);
    $('chatTm').title = S.chatTeam ? 'กำลังส่งเฉพาะในทีม (แตะเพื่อส่งถึงทุกคน)' : 'แตะเพื่อส่งเฉพาะในทีม';
    $('chatText').placeholder = S.chatTeam ? 'ข้อความถึงเพื่อนในทีม ' + TEAM_L[myT] + '…' : 'พิมพ์ข้อความ…';
    /* ทีมของฉันเปลี่ยน (ในห้องรอ) → วาดรายการแชทใหม่ เพื่อซ่อน/แสดงข้อความในทีม */
    if (S.chat && S.chat.raw && S.chat.tm !== myT) renderChat(S.chat.raw);
    $('chatText').disabled = !can; $('chatSend').disabled = !can; $('chatEmo').disabled = !can;
    $('chatQuick').classList.toggle('dim', !can);
    $('chatPin').classList.toggle('on', !!S.chatPin);
    layoutChat();
  }
  function openChat() {
    S.chatOpen = true; $('chat').classList.remove('hidden'); $('chat').classList.add('chat-pop');
    setUnread(0); if (S.chat) S.chat.seen = lastTs();
    updateChatUI();
    var l = $('chatList'); l.scrollTop = l.scrollHeight;
  }
  function closeChat() { S.chatOpen = false; $('chat').classList.add('hidden'); $('chatEmoji').classList.add('hidden'); layoutChat(); }
  /* ปักหมุด: ค้างเปิดไว้ บนจอกว้างจะเข้าไปอยู่ในแถบด้านขวา */
  function layoutChat() {
    var el = $('chat'), dock = !!(S.chatPin && S.chatOpen && !$('scrGame').classList.contains('hidden') && wideLayout());
    var host = dock ? document.querySelector('#scrGame .glayout') : document.body;
    if (el.parentNode !== host) host.appendChild(el);
    el.classList.toggle('docked', dock);
    document.body.classList.toggle('chat-docked', dock);
    if (dock !== S.wasDocked) { S.wasDocked = dock; setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 30); }
  }
  function lastTs() { var m = S.chat && S.chat.msgs; return m && m.length ? m[m.length - 1].ts || 0 : 0; }
  function setUnread(n) {
    S.unread = n;
    ['chatBadge', 'chatBadge2'].forEach(function (id) { var b = $(id); b.textContent = n > 9 ? '9+' : n; b.classList.toggle('hidden', !n); });
  }
  /* ทีมของฉันสำหรับแชทในทีม (เฉพาะผู้เล่นในโหมดทีม) */
  function chatTeam() { return S.room && !S.watch && teamOn() ? teamOf(S.uid) : null; }
  function renderChat(v) {
    if (!S.chat) return;
    var myT = chatTeam();
    S.chat.raw = v; S.chat.tm = myT;
    /* ข้อความในทีม (tm) แสดงเฉพาะสมาชิกทีมนั้น */
    var msgs = Object.keys(v).sort().map(function (k) { return v[k]; }).filter(function (m) { return m && typeof m.t === 'string' && (!m.tm || m.tm === myT); });
    var first = S.chat.seen === null;
    S.chat.msgs = msgs;
    if (first) S.chat.seen = lastTs();
    var room = S.room || { players: {} };
    $('chatList').innerHTML = msgs.length ? msgs.map(function (m) {
      var mine = m.u === S.uid, role = m.r === 'o' ? ' org' : m.r === 'w' ? ' watch' : '';
      var col = m.r === 'p' && room.players && room.players[m.u] ? pcolor(m.u) : '';
      var emo = /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u.test(m.t) && m.t.length <= 12;
      var tag = (m.tm ? '👥 ทีม · ' : '') + (m.r === 'o' ? '🎖 ' : m.r === 'w' ? '👁 ' : '');
      return '<li class="cm' + (mine ? ' me' : '') + role + (m.tm ? ' tm' : '') + (emo ? ' emo' : '') + '"><span class="cn"' + (col ? ' style="color:' + col + '"' : '') + '>' + tag + esc(m.n || '') + '</span><span class="ct">' + esc(m.t) + '</span></li>';
    }).join('') : '<li class="chat-empty">ยังไม่มีข้อความ ทักทายกันได้เลย 👋</li>';
    var l = $('chatList'); l.scrollTop = l.scrollHeight;
    if (S.chatOpen) { S.chat.seen = lastTs(); setUnread(0); return; }
    var n = msgs.filter(function (m) { return (m.ts || 0) > S.chat.seen && m.u !== S.uid; }).length;
    if (n > (S.unread || 0)) SFX.play('pick');
    setUnread(n);
  }
  function sendChat(text) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text || !S.code || !chatAllowed()) return;
    var role = S.org ? 'o' : S.watch ? 'w' : 'p';
    var name = myName() || (role === 'w' ? 'ผู้ชม' : 'ผู้เล่น');
    var msg = { u: S.uid, n: name.slice(0, 16), r: role, t: text, ts: D().now() }, myT = chatTeam();
    if (S.chatTeam && myT) msg.tm = myT;
    var p = D().push(rootP() + S.code + '/chat', msg);
    if (p && p.catch) p.catch(function () { toast('ส่งข้อความไม่ได้', true); });
  }
  function bindChat() {
    $('chatQuick').innerHTML = EMO_QUICK.map(function (e) { return '<button type="button" data-e="' + e + '">' + e + '</button>'; }).join('');
    $('chatEmoji').innerHTML = EMO_ALL.map(function (e) { return '<button type="button" data-e="' + e + '">' + e + '</button>'; }).join('');
    S.chatPin = localStorage.getItem('amath_chatpin') === '1';
    $('chatBtn').onclick = $('btnChatBar').onclick = function () { if (S.chatOpen) closeChat(); else openChat(); };
    $('chatClose').onclick = closeChat;
    $('chatTm').onclick = function () { S.chatTeam = !S.chatTeam && !!chatTeam(); updateChatUI(); $('chatText').focus(); };
    $('chatPin').onclick = function () { S.chatPin = !S.chatPin; localStorage.setItem('amath_chatpin', S.chatPin ? '1' : '0'); updateChatUI(); };
    $('chatOff').onclick = function () { if (!chatHost()) return; D().set(rootP() + S.code + '/meta/chatOff', !(S.room.meta && S.room.meta.chatOff)); };
    $('chatEmo').onclick = function () { $('chatEmoji').classList.toggle('hidden'); };
    $('chatQuick').onclick = function (e) { var b = e.target.closest('[data-e]'); if (b && chatAllowed()) sendChat(b.dataset.e); };
    $('chatEmoji').onclick = function (e) { var b = e.target.closest('[data-e]'); if (!b) return; var t = $('chatText'); t.value = (t.value + b.dataset.e).slice(0, 200); t.focus(); };
    $('chatForm').onsubmit = function (e) { e.preventDefault(); sendChat($('chatText').value); $('chatText').value = ''; $('chatEmoji').classList.add('hidden'); };
    /* แบบไม่ปักหมุด: แตะนอกหน้าต่างแชทแล้วหน้าต่างหายไป */
    document.addEventListener('pointerdown', function (e) {
      if (!S.chatOpen || S.chatPin) return;
      if ($('chat').contains(e.target) || $('chatBtn').contains(e.target) || $('btnChatBar').contains(e.target)) return;
      closeChat();
    });
    window.addEventListener('resize', function () { if (S.chatOpen) layoutChat(); });
  }

  /* ---------------- จบเกม ---------------- */
  /* ผลของฉัน: win / draw / lose (ผู้ชม/ผู้คุมเกม = watch) */
  function endOutcome(list) {
    var mine = me(), my = list.filter(function (x) { return x.uid === mine; })[0];
    var top = list.filter(function (x) { return x.rank === 1 && !x.gone; });
    if (S.watch || !my) return { kind: 'watch', top: top };
    if (my.rank === 1 && !my.gone) return { kind: top.length > 1 ? 'draw' : 'win', top: top };
    return { kind: 'lose', top: top };
  }
  function confetti(ms) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var layer = document.createElement('div'), colors = ['#ffd23f', '#ff7a45', '#7b3ff2', '#2bbfe0', '#22c55e', '#ff5f8f'];
    layer.className = 'confetti';
    for (var i = 0; i < 90; i++) {
      var p = document.createElement('i'), w = 6 + Math.random() * 7;
      p.style.left = (Math.random() * 100) + '%'; p.style.width = w + 'px'; p.style.height = (w * (0.4 + Math.random() * 0.8)) + 'px';
      p.style.background = colors[i % colors.length]; p.style.animationDelay = (Math.random() * 0.9) + 's';
      p.style.animationDuration = (2.2 + Math.random() * 1.8) + 's'; p.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px'); p.style.setProperty('--rot', (Math.random() * 900 - 450) + 'deg');
      if (i % 3 === 0) p.style.borderRadius = '50%';
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    setTimeout(function () { layer.remove(); }, ms || 5200);
  }
  function paintEndHero(list) {
    var o = endOutcome(list), names = o.top.map(function (x) { return x.name; }).join(' และ '), h = $('enHero');
    h.className = 'en-hero ' + o.kind;
    var html;
    if (o.kind === 'win') html = '<div class="en-burst"></div><div class="en-ic">🏆</div><div class="en-stars"><i>⭐</i><i>✨</i><i>⭐</i></div><h3>ยินดีด้วย! ' + youT() + 'ชนะ</h3><p>เก่งมาก ฝีมือการคิดเลขยอดเยี่ยม</p>';
    else if (o.kind === 'draw') html = '<div class="en-burst"></div><div class="en-ic">🤝</div><h3>เสมอกัน!</h3><p>คะแนนสูงสุดเท่ากับ ' + esc(o.top.filter(function (x) { return x.uid !== me(); }).map(function (x) { return x.name; }).join(' และ ')) + '</p>';
    else if (o.kind === 'lose') html = '<div class="en-cloud">☁️<span class="rain"><i></i><i></i><i></i><i></i><i></i></span></div><div class="en-ic sad">😢</div><h3>เสียใจด้วย ' + youT() + 'แพ้</h3><p>' + (names ? 'ผู้ชนะคือ ' + esc(names) + ' · ' : '') + 'ไม่เป็นไร สู้ใหม่ครั้งหน้า!</p>';
    else html = '<div class="en-burst"></div><div class="en-ic">🏆</div><h3>' + (o.top.length > 1 ? 'เสมอกัน: ' : 'ผู้ชนะ: ') + esc(names || '-') + '</h3><p>จบการแข่งขัน</p>';
    h.innerHTML = html;
    if (o.kind === 'lose') SFX.play('lose'); else { SFX.play('win'); confetti(); }
    return o;
  }
  function showEnd(gm) {
    var ov = gm.over, adj = ov.adj || {};
    $('enReason').textContent = ov.reason === 'out'
      ? pname(ov.by) + ' ลงเบี้ยหมดมือ ได้คะแนนเพิ่ม 2 เท่าของเบี้ยที่เหลือในมือทุกคน'
      : ov.reason === 'forfeit' ? pname(ov.by) + ' ออกจากเกมนานเกิน 5 นาที จึงแพ้ และเกมจบลง'
      : ov.reason === 'resign' ? (ov.by === me() ? youT() + 'ขอยอมแพ้ เกมจบลง' : pname(ov.by) + ' ขอยอมแพ้ เกมจบลง')
      : 'ทุกคนไม่ได้ลงเบี้ยติดกัน 3 รอบ หักคะแนนเท่ากับเบี้ยที่เหลือในมือ';
    var list = rankList(gm), max = Math.max(1, Math.max.apply(null, list.map(function (x) { return x.score; })));
    var medal = ['', '🥇', '🥈', '🥉', ''];
    $('enRank').innerHTML = list.map(function (x) {
      var a = adj[x.uid] || 0, pn = (ov.pen || {})[x.uid] || 0;
      return '<li><span class="no">' + (medal[x.rank] || x.rank) + '</span><span class="nm">' + esc(x.name) + (x.uid === me() ? (isTeamId(x.uid) ? ' (ทีมเรา)' : ' (ฉัน)') : '') +
        '<small>' + (x.gone ? (gm.goneWhy && gm.goneWhy[x.uid] === 'resign' ? 'ยอมแพ้' : 'ออกจากเกมเกิน 5 นาที (แพ้)') : endAdjText(a, pn)) + '</small>' +
        '<span class="bar"><i style="background:' + x.color + '" data-w="' + Math.max(2, Math.round(Math.max(0, x.score) / max * 100)) + '"></i></span></span>' +
        '<span class="sc" data-v="' + x.score + '">0</span></li>';
    }).join('');
    paintEndHero(list);
    modal('mdEnd', true);
    recordStats(gm, list);
    setTimeout(function () { Array.prototype.forEach.call($('enRank').querySelectorAll('.bar i'), function (b) { b.style.width = b.dataset.w + '%'; }); }, 60);
    var t0 = performance.now();
    (function count() {
      var p = Math.min(1, (performance.now() - t0) / 1400), e = 1 - Math.pow(1 - p, 3);
      Array.prototype.forEach.call($('enRank').querySelectorAll('.sc'), function (el) { el.textContent = Math.round(+el.dataset.v * e); });
      if (p < 1) requestAnimationFrame(count);
    })();
  }

  function endAdjText(a, pn) {
    var base = a + pn, parts = [];
    if (base > 0) parts.push('โบนัสจบเกม +' + base); else if (base < 0) parts.push('หักเบี้ยในมือ ' + base);
    if (pn) parts.push('ใช้เวลาเกิน −' + pn);
    return parts.join(' · ') || 'ไม่มีปรับคะแนน';
  }

  /* ---------------- สถิติในเครื่อง (หน้าแรก) ---------------- */
  function getStats() { try { return JSON.parse(localStorage.getItem('amath_stats')) || {}; } catch (e) { return {}; } }
  function showStats() {
    var st = ME ? { games: ME.g, wins: ME.w, best: ME.b, bingos: ME.bi } : getStats();
    countTo($('stGames'), st.games || 0); countTo($('stWins'), st.wins || 0); countTo($('stBest'), st.best || 0); countTo($('stBingo'), st.bingos || 0);
  }
  function recordStats(gm, list) {
    var mine = me();
    if (S.watch || gm.order.indexOf(mine) < 0) return;
    var key = S.code + ':' + ((S.room && S.room.meta && S.room.meta.createdAt) || '');
    var st = getStats();
    if (st.last === key) return;
    var mr = list.filter(function (x) { return x.uid === mine; })[0];
    st.last = key; st.games = (st.games || 0) + 1;
    if (mr && mr.rank === 1) st.wins = (st.wins || 0) + 1;
    if (mr) st.best = Math.max(st.best || 0, mr.score);
    st.bingos = (st.bingos || 0) + gm.log.filter(function (e) { return e.uid === mine && e.bingo; }).length;
    localStorage.setItem('amath_stats', JSON.stringify(st));
  }

  /* ---------------- สมาชิก (ไม่ใช้อีเมล) · Level · Ranking · โปรไฟล์ ----------------
     ใช้ Firebase Authentication แบบอีเมล/รหัสผ่าน โดยระบบสร้างอีเมลภายในให้เอง (ผู้ใช้ไม่เห็น)
     amath/names/{ชื่อ}   = {p: รหัสโปรไฟล์, e: รหัสเข้าระบบ, r: รหัสบัญชีกู้คืน}
     amath/mem/{pid}      = ข้อมูลส่วนตัว (เจ้าของอ่านได้คนเดียว)
     amath/ranks/{pid}    = ข้อมูลสาธารณะสำหรับตารางอันดับ
     amath/avatars/{pid}  = รูปโปรไฟล์ที่อัปโหลด (ย่อแล้ว) · amath/uidp/{uid} = pid */
  var MDOM = '@member.amath.example.com';
  /* ตัวเลือกตำแหน่ง / สถานภาพ: ผู้ดูแลเพิ่ม-ลดได้ (amath/config/roles, statuses) ถ้ายังไม่ตั้งใช้ค่าเริ่มต้นนี้ */
  var DEF_OPTS = {
    roles: { teacher: { label: 'ครู', o: 1 }, student: { label: 'นักเรียน/นักศึกษา', o: 2 }, general: { label: 'บุคคลทั่วไป', o: 3 } },
    statuses: { single: { label: 'โสด', o: 1 }, married: { label: 'แต่งงานแล้ว', o: 2 } }
  };
  var ROLES = {}, STATUS = {}, ROLE_KEYS = [], ST_KEYS = [], CLASSES = {}, CLS_KEYS = [];
  function optOrder(o) { return Object.keys(o || {}).filter(function (k) { return o[k] && o[k].label; }).sort(function (a, b) { return (o[a].o || 0) - (o[b].o || 0); }); }
  function applyOpts(cfg) {
    var r = (cfg && cfg.roles) || DEF_OPTS.roles, st = (cfg && cfg.statuses) || DEF_OPTS.statuses;
    ROLE_KEYS = optOrder(r); ST_KEYS = optOrder(st).filter(function (k) { return k !== 'na'; });
    ROLES = {}; ROLE_KEYS.forEach(function (k) { ROLES[k] = r[k].label; });
    STATUS = { na: 'ไม่ระบุ' }; ST_KEYS.forEach(function (k) { STATUS[k] = st[k].label; });
    var opt = function (k, t) { return '<option value="' + esc(k) + '">' + esc(t) + '</option>'; };
    var su = $('suRole').value;
    $('suRole').innerHTML = ROLE_KEYS.map(function (k) { return opt(k, ROLES[k]); }).join('');
    $('suRole').value = ROLES[su] ? su : ROLES.student ? 'student' : (ROLE_KEYS[0] || '');
    $('rkTabs').innerHTML = '<button data-r="" class="' + (!RK.role ? 'on' : '') + '">ทั้งหมด</button>' + ROLE_KEYS.map(function (k) { return '<button data-r="' + esc(k) + '" class="' + (RK.role === k ? 'on' : '') + '">' + esc(ROLES[k]) + '</button>'; }).join('');
    if (RK.role && !ROLES[RK.role]) RK.role = '';
    /* ห้องเรียน: ผู้ดูแลกำหนดรายการเอง (ไม่มี = ซ่อนช่องห้องเรียน) */
    var cl = (cfg && cfg.classes) || {};
    CLS_KEYS = optOrder(cl); CLASSES = {}; CLS_KEYS.forEach(function (k) { CLASSES[k] = cl[k].label; });
    $('rkCls').innerHTML = '<option value="">ทุกห้องเรียน</option>' + CLS_KEYS.map(function (k) { return opt(k, CLASSES[k]); }).join('');
    if (RK.cls && !CLASSES[RK.cls]) RK.cls = '';
    $('rkCls').value = RK.cls || ''; $('rkCls').classList.toggle('hidden', !CLS_KEYS.length);
    if (ME) paintMe();
  }
  /* ชื่อที่แสดง: ตัวเลือกที่ผู้ดูแลลบไปแล้วแสดงเป็น "ไม่ระบุ" */
  function roleLabel(k) { return !k ? '' : ROLES[k] || 'ไม่ระบุ'; }
  function clsLabel(k) { return !k ? '' : CLASSES[k] || ''; }
  function stLabel(k) { return !k || k === 'na' ? '' : STATUS[k] || 'ไม่ระบุ'; }
  var AVS = [['🦊', '#ffb27a', '#ff7a45'], ['🐼', '#b4bfd2', '#6f7d97'], ['🐯', '#ffd27a', '#f2a01f'], ['🐸', '#86e3a0', '#2fae5a'],
    ['🐙', '#ffa3c2', '#e8507f'], ['🦉', '#d3b08c', '#9a7552'], ['🐨', '#c1cddd', '#7f90a8'], ['🐵', '#e7bd92', '#b07a4a'],
    ['🦄', '#d6b8ff', '#9b6bff'], ['🐧', '#9cc8ff', '#3a7ee8'], ['🐢', '#8ee0bd', '#2fa57a'], ['🦁', '#ffdc85', '#e8a400'],
    ['🐰', '#ffd0e1', '#f28bb0'], ['🐶', '#ecc7a1', '#c08a55'], ['🐱', '#ffc59a', '#f0803c'], ['🐻', '#d3ad8e', '#8f6446']];
  var ME = null, avCache = {}, PF = null, RK = { list: [], role: '', cls: '', per: 'all', mlist: null };

  function cleanName(n) { return String(n || '').trim().replace(/\s+/g, ' ').slice(0, 16); }
  function nkey(n) { return cleanName(n).toLowerCase(); }
  function nameErr(n) {
    n = cleanName(n);
    if (n.length < 2) return 'ชื่อผู้ใช้ต้องยาว 2–16 ตัวอักษร';
    if (/[.#$\[\]\/\\\u0000-\u001f\u007f]/.test(n)) return 'ชื่อผู้ใช้ห้ามมีเครื่องหมาย . # $ [ ] / \\';
    return '';
  }
  function rnd(n, abc) {
    var a = new Uint32Array(n), s = ''; (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < n; i++) s += abc.charAt(a[i] % abc.length);
    return s;
  }
  function newLid() { return rnd(14, 'abcdefghijkmnpqrstuvwxyz23456789'); }
  function normCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function fmtCode(c) { return c.slice(0, 4) + '-' + c.slice(4); }
  function accErr(e) {
    var c = (e && e.code) || '', m = (e && e.message) || String(e || '');
    if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'รหัสผ่านไม่ถูกต้อง';
    if (/too-many-requests/.test(c)) return 'ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่';
    if (/weak-password/.test(c)) return 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร';
    if (/operation-not-allowed/.test(c)) return 'ยังไม่ได้เปิดการเข้าสู่ระบบแบบ Email/Password ใน Firebase';
    if (/network/.test(c)) return 'เชื่อมต่ออินเทอร์เน็ตไม่ได้';
    if (/PERMISSION_DENIED|permission/i.test(c + m)) return 'ไม่มีสิทธิ์บันทึกข้อมูล (ตรวจว่าอัปเดตกฎ Rules ใน Firebase แล้ว)';
    return m || 'เกิดข้อผิดพลาด';
  }
  function lvInfo(xp) {
    var L = A.levelOf(xp), a = A.xpNeed(L), b = A.xpNeed(Math.min(A.LV_MAX, L + 1));
    return { lv: L, pct: L >= A.LV_MAX ? 100 : Math.round((xp - a) / (b - a) * 100), text: L >= A.LV_MAX ? (xp || 0).toLocaleString() + ' XP · สูงสุดแล้ว' : (xp || 0).toLocaleString() + ' / ' + b.toLocaleString() + ' XP' };
  }
  function lvTier(L) { return L >= 99 ? 't5' : L >= 60 ? 't4' : L >= 30 ? 't3' : L >= 10 ? 't2' : 't1'; }
  function paintLv(el, bar, txt, xp) {
    var i = lvInfo(xp);
    el.textContent = 'Lv ' + i.lv; el.className = 'lvb ' + lvTier(i.lv);
    if (bar) bar.style.width = i.pct + '%';
    if (txt) txt.textContent = i.text;
  }
  function preset(av) { var n = +String(av || 'p:0').split(':')[1] || 0; return AVS[((n % AVS.length) + AVS.length) % AVS.length]; }
  /* วาดรูปโปรไฟล์ลงในกล่อง .avatar: รูปที่อัปโหลด หรือรูปที่เลือกจากชุด */
  function paintAv(el, av, img) {
    el.classList.add('pav'); el.style.removeProperty('--c');
    if (av === 'img' && img) { el.style.background = ''; el.innerHTML = '<img src="' + esc(img) + '" alt="">'; return; }
    var p = preset(av); el.style.background = 'linear-gradient(140deg,' + p[1] + ',' + p[2] + ')'; el.textContent = p[0];
  }
  function avImg(pid, avv, size) {
    var k = pid + ':' + (avv || 0) + ':' + size;
    if (avCache[k] !== undefined) return Promise.resolve(avCache[k]);
    return DB.get('amath/avatars/' + pid + '/' + size).then(function (v) { avCache[k] = v || null; return avCache[k]; }, function () { return null; });
  }
  function accIdle() { if (!S.code) DB.sleepSoon(function () { return !S.code; }); }

  /* หลังเปลี่ยนบัญชี: ใช้ uid ใหม่ และลืมห้องที่จำไว้ของบัญชีเดิม */
  function switched(uid) {
    S.uid = uid;
    ['amath_room', 'amath_solo', 'amath_watch'].forEach(function (k) { localStorage.removeItem(k); });
    loadAccess();
  }
  function setMe(pid, m) {
    var again = ME && ME.pid === pid;
    ME = clone(m); ME.pid = pid;
    if (!again) setTimeout(socialStart, 0);
    if (!localStorage.getItem('amath_guest_name') && localStorage.getItem('amath_name') !== m.name) localStorage.setItem('amath_guest_name', localStorage.getItem('amath_name') || '');
    localStorage.setItem('amath_name', m.name);
  }
  function paintMe() {
    var on = !!ME;
    $('meNameFld').classList.toggle('hidden', on); $('meCard').classList.toggle('hidden', !on);
    ['btnSignup', 'btnLogin'].forEach(function (id) { $(id).classList.toggle('hidden', on); });
    ['btnProfile', 'btnLogout'].forEach(function (id) { $(id).classList.toggle('hidden', !on); });
    var av = $('meAvatar');
    if (!on) {
      av.classList.remove('pav'); av.style.background = ''; av.textContent = initial(myName() || '?'); delete av.dataset.tp; applyTop();
      showStats(); if (T10.at) paintTop10(); paintSocial(); return;
    }
    $('inName').value = ME.name;
    $('meName').textContent = ME.name;
    paintLv($('meLv'), $('meXpBar'), $('meXp'), ME.xp || 0);
    $('meRole').textContent = roleLabel(ME.role); $('meRole').classList.toggle('hidden', !ME.role);
    paintAv(av, ME.av); av.dataset.tp = ME.pid; applyTop();
    if (ME.av === 'img') avImg(ME.pid, ME.avv, 'l').then(function (img) { if (ME && ME.av === 'img') paintAv(av, 'img', img); });
    showStats(); if (T10.at) paintTop10(); paintSocial();
  }
  function accBoot() {
    var u = DB.authUser && DB.authUser();
    if (!u || u.anon) { paintMe(); return Promise.resolve(); }
    return DB.get('amath/uidp/' + u.uid).then(function (pid) {
      if (!pid) return;
      return DB.get('amath/mem/' + pid).then(function (m) {
        if (m && m.own === u.uid && m.ban) return guestAgain().then(function () { toast('บัญชีนี้ถูกปิดใช้งาน โปรดติดต่อครู', true); });
        if (m && m.own === u.uid) setMe(pid, m);
      });
    }).catch(function (e) { console.warn(e); }).then(paintMe);
  }

  function signup(name, pw, role) {
    var key = nkey(name), lid = newLid(), rid = newLid(), code = rnd(8, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    name = cleanName(name);
    return DB.get('amath/names/' + key).then(function (n) {
      if (n) throw { msg: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว' };
      return DB.authCreate(rid + MDOM, code);
    }).then(function (recUid) {
      return DB.authCreate(lid + MDOM, pw).then(function (uid) {
        var av = 'p:' + Math.floor(Math.random() * AVS.length), o = {}, m = {
          own: uid, rec: recUid, name: name, xp: 0, g: 0, w: 0, b: 0, bi: 0, av: av, avv: 0,
          role: role, st: 'na', showRole: true, showSt: false, at: DB.ts()
        };
        o['amath/mem/' + uid] = m;
        o['amath/ranks/' + uid] = { n: name, xp: 0, g: 0, w: 0, b: 0, av: av, avv: 0, r: role };
        o['amath/names/' + key] = { p: uid, e: lid, r: rid };
        o['amath/uidp/' + uid] = uid;
        return DB.update(o).then(function () { m.at = Date.now(); switched(uid); setMe(uid, m); return code; });
      });
    }).catch(function (e) { return guestAgain().then(function () { throw e; }); });
  }
  function login(name, pw, remember) {
    var n;
    return DB.get('amath/names/' + nkey(name)).then(function (x) {
      n = x; if (!n) throw { msg: 'ไม่พบชื่อผู้ใช้นี้' };
      return DB.authSignIn(n.e + MDOM, pw, remember);
    }).then(function (uid) {
      return DB.get('amath/mem/' + n.p).then(function (m) {
        if (!m || m.own !== uid) throw { msg: 'บัญชีนี้ใช้งานไม่ได้' };
        if (m.ban) throw { msg: 'บัญชีนี้ถูกปิดใช้งาน โปรดติดต่อครู' };
        return DB.set('amath/uidp/' + uid, n.p).then(function () { switched(uid); setMe(n.p, m); });
      });
    }).catch(function (e) { var u = DB.authUser(); return (u && !u.anon && !ME ? guestAgain() : Promise.resolve()).then(function () { throw e; }); });
  }
  /* ลืมรหัสผ่าน: เข้าบัญชีกู้คืนด้วยรหัสกู้คืน → ขอย้าย → สร้างรหัสเข้าระบบใหม่ → รับโปรไฟล์เดิมมาเป็นของบัญชีใหม่ */
  function recover(name, code, pw) {
    var key = nkey(name), n, lid = newLid();
    return DB.get('amath/names/' + key).then(function (x) {
      n = x; if (!n) throw { msg: 'ไม่พบชื่อผู้ใช้นี้' };
      return DB.authSignIn(n.r + MDOM, normCode(code)).catch(function (e) { throw /too-many/.test(e && e.code) ? e : { msg: 'รหัสกู้คืนไม่ถูกต้อง' }; });
    }).then(function () {
      return DB.get('amath/mem/' + n.p + '/ban').catch(function () { return null; });
    }).then(function (ban) {
      if (ban) throw { msg: 'บัญชีนี้ถูกปิดใช้งาน โปรดติดต่อครู' };
      return DB.set('amath/mem/' + n.p + '/claim', lid).catch(function (e) { throw /permission/i.test((e && (e.code || e.message)) || '') ? { msg: 'บัญชีนี้ถูกปิดใช้งาน โปรดติดต่อครู' } : e; });
    }).then(function () {
      return DB.authCreate(lid + MDOM, pw);
    }).then(function (uid) {
      var o = {};
      o['amath/mem/' + n.p + '/own'] = uid; o['amath/mem/' + n.p + '/claim'] = null;
      o['amath/uidp/' + uid] = n.p; o['amath/names/' + key + '/e'] = lid;
      return DB.update(o).then(function () { return DB.get('amath/mem/' + n.p); }).then(function (m) { switched(uid); setMe(n.p, m); });
    }).catch(function (e) { return guestAgain().then(function () { throw e; }); });
  }
  function guestAgain() {
    return DB.authOut().then(function (uid) { ME = null; socialStop(); switched(uid); }, function () { });
  }
  function logout() {
    /* ล้างช่องรหัสผ่านเสมอ · ชื่อผู้ใช้เก็บไว้เฉพาะเมื่อเลือก "จดจำฉัน" */
    $('liPass').value = '';
    if (!localStorage.getItem('amath_last_user')) $('liName').value = '';
    return DB.authOut().then(function (uid) {
      ME = null; socialStop(); switched(uid);
      $('inName').value = localStorage.getItem('amath_guest_name') || '';
      localStorage.setItem('amath_name', $('inName').value); localStorage.removeItem('amath_guest_name');
      paintMe(); accIdle();
    });
  }

  /* ----- หน้าต่างเข้าสู่ระบบ / สมัคร / ลืมรหัสผ่าน ----- */
  function authTab(t) {
    Array.prototype.forEach.call($('auTabs').children, function (b) { b.classList.toggle('on', b.dataset.t === t); });
    $('auLogin').classList.toggle('hidden', t !== 'login'); $('auSignup').classList.toggle('hidden', t !== 'signup'); $('auRecover').classList.toggle('hidden', t !== 'recover');
    $('auMsg').textContent = '';
  }
  function openAuth(t) {
    authTab(t);
    /* หน้าเข้าสู่ระบบ: เติมชื่อผู้ใช้ล่าสุด (ถ้าเคยเลือก "จดจำฉัน") แล้วไปที่ช่องรหัสผ่าน */
    var last = t === 'login' && !$('liName').value ? localStorage.getItem('amath_last_user') || '' : '';
    if (last) $('liName').value = last;
    modal('mdAuth', true);
    setTimeout(function () { var f = $(t === 'signup' ? 'suName' : t === 'recover' ? 'rcName' : $('liName').value ? 'liPass' : 'liName'); if (f) f.focus(); }, 50);
  }
  function accRun(btn, p, done) {
    if (S.accBusy) return; S.accBusy = true; btn.disabled = true; $('auMsg').textContent = 'กำลังดำเนินการ…'; $('auMsg').classList.add('wait');
    p().then(function (r) {
      $('auMsg').textContent = ''; modal('mdAuth', false); paintMe(); done(r); loadTop10(true);
    }, function (e) { $('auMsg').textContent = (e && e.msg) || accErr(e); paintMe(); })
      .then(function () { S.accBusy = false; btn.disabled = false; $('auMsg').classList.remove('wait'); accIdle(); });
  }
  function bindAccount() {
    $('btnSignup').onclick = function () { openAuth('signup'); };
    $('btnLogin').onclick = function () { openAuth('login'); };
    $('btnLogout').onclick = function () { confirmBox('ออกจากระบบ?', 'XP และโปรไฟล์ยังอยู่ เข้าสู่ระบบใหม่ได้ด้วยชื่อผู้ใช้และรหัสผ่าน', function () { logout(); }); };
    $('btnProfile').onclick = openProfile;
    $('btnRank').onclick = openRank;
    $('t10More').onclick = openRank;
    $('t10List').onclick = function (e) { var li = e.target.closest('[data-p]'); if (li) openUser(li.dataset.p); };
    $('auClose').onclick = function () { modal('mdAuth', false); };
    /* ช่อง "จดจำฉัน": ใช้ค่าที่เลือกครั้งล่าสุดในเครื่องนี้ (เริ่มต้น = จดจำ) */
    $('liRemember').checked = localStorage.getItem('amath_remember') !== '0';
    Array.prototype.forEach.call($('auTabs').children, function (b) { b.onclick = function () { authTab(b.dataset.t); }; });
    /* ใช้ <form> + ปุ่ม submit เพื่อให้เบราว์เซอร์จำชื่อผู้ใช้คู่กับรหัสผ่านได้ถูกต้อง (กด Enter ในช่องก็ส่งได้) */
    function onSubmit(id, fn) { $(id).addEventListener('submit', function (e) { e.preventDefault(); fn(); }); }
    onSubmit('auLogin', function () {
      var n = $('liName').value, p = $('liPass').value, keep = $('liRemember').checked;
      if (!cleanName(n) || !p) { $('auMsg').textContent = 'กรอกชื่อผู้ใช้และรหัสผ่าน'; return; }
      try {
        localStorage.setItem('amath_remember', keep ? '1' : '0');
        /* จำชื่อผู้ใช้ล่าสุดไว้เติมให้ครั้งหน้า เฉพาะเมื่อเลือก "จดจำฉัน" (เครื่องใช้ร่วมกันจะไม่เก็บ) */
        if (keep) localStorage.setItem('amath_last_user', cleanName(n)); else localStorage.removeItem('amath_last_user');
      } catch (e) { }
      accRun($('liGo'), function () { return login(n, p, keep); }, function () { $('liPass').value = ''; toast('ยินดีต้อนรับ ' + ME.name); });
    });
    onSubmit('auSignup', function () {
      var n = $('suName').value, p = $('suPass').value, err = nameErr(n);
      if (err) { $('auMsg').textContent = err; return; }
      if (p.length < 6) { $('auMsg').textContent = 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร'; return; }
      if (p !== $('suPass2').value) { $('auMsg').textContent = 'ยืนยันรหัสผ่านไม่ตรงกัน'; return; }
      accRun($('suGo'), function () { return signup(n, p, $('suRole').value); }, function (code) {
        $('suPass').value = $('suPass2').value = '';
        $('cdCode').textContent = fmtCode(code); modal('mdCode', true);
      });
    });
    onSubmit('auRecover', function () {
      var n = $('rcName').value, c = normCode($('rcCode').value), p = $('rcPass').value;
      if (!cleanName(n)) { $('auMsg').textContent = 'กรอกชื่อผู้ใช้'; return; }
      if (c.length !== 8) { $('auMsg').textContent = 'รหัสกู้คืนมี 8 ตัว (เช่น ABCD-EF23)'; return; }
      if (p.length < 6) { $('auMsg').textContent = 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร'; return; }
      if (p !== $('rcPass2').value) { $('auMsg').textContent = 'ยืนยันรหัสผ่านไม่ตรงกัน'; return; }
      accRun($('rcGo'), function () { return recover(n, c, p); }, function () { $('rcPass').value = $('rcPass2').value = $('rcCode').value = ''; toast('ตั้งรหัสผ่านใหม่แล้ว เข้าสู่ระบบเรียบร้อย'); });
    });
    /* ช่องเลือกตำแหน่ง (select) กด Enter ไม่ส่งฟอร์มเอง */
    $('suRole').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('suGo').click(); } });
    $('cdCopy').onclick = function () { copyText($('cdCode').textContent); };
    $('cdOk').onclick = function () { modal('mdCode', false); toast('สมัครสมาชิกเรียบร้อย ยินดีต้อนรับ ' + (ME ? ME.name : '')); };
    /* โปรไฟล์ */
    $('pfPresets').innerHTML = AVS.map(function (p, i) { return '<button type="button" class="avatar pav" data-i="' + i + '" style="background:linear-gradient(140deg,' + p[1] + ',' + p[2] + ')">' + p[0] + '</button>'; }).join('');
    $('pfPresets').onclick = function (e) { var b = e.target.closest('[data-i]'); if (!b || !PF) return; PF.av = 'p:' + b.dataset.i; PF.img = null; paintPf(); };
    $('pfUpload').onclick = function () { $('pfFile').click(); };
    $('pfFile').onchange = function () {
      var f = $('pfFile').files[0]; $('pfFile').value = '';
      if (!f || !PF) return;
      if (!/^image\//.test(f.type)) { $('pfMsg').textContent = 'เลือกไฟล์รูปภาพเท่านั้น'; return; }
      $('pfMsg').textContent = 'กำลังย่อรูป…';
      shrinkImg(f).then(function (r) { PF.av = 'img'; PF.img = r; $('pfMsg').textContent = ''; paintPf(); }, function () { $('pfMsg').textContent = 'เปิดรูปนี้ไม่ได้ ลองรูปอื่น'; });
    };
    $('pfCancel').onclick = function () { modal('mdProfile', false); PF = null; accIdle(); };
    $('pfSave').onclick = saveProfile;
    /* อันดับ */
    $('rkTabs').onclick = function (e) {
      var b = e.target.closest('button[data-r]'); if (!b) return;
      RK.role = b.dataset.r; Array.prototype.forEach.call($('rkTabs').children, function (x) { x.classList.toggle('on', x === b); }); renderRank();
    };
    $('rkList').onclick = function (e) { var li = e.target.closest('[data-p]'); if (li) openUser(li.dataset.p); };
    $('rkPer').onclick = function (e) {
      var b = e.target.closest('[data-per]'); if (!b) return;
      RK.per = b.dataset.per; paintRkPer();
      if (RK.per === 'month' && !RK.mlist) loadMonth(); else renderRank();
    };
    $('rkCls').onchange = function () { RK.cls = $('rkCls').value; renderRank(); };
    $('rkClose').onclick = function () { modal('mdRank', false); accIdle(); };
    $('usClose').onclick = function () { modal('mdUser', false); };
  }
  function copyText(t) {
    try { navigator.clipboard.writeText(t).then(function () { toast('คัดลอกแล้ว'); }, function () { toast('คัดลอกไม่ได้ กรุณาจดเอง', true); }); }
    catch (e) { toast('คัดลอกไม่ได้ กรุณาจดเอง', true); }
  }

  /* ----- รูปโปรไฟล์: ตัดเป็นสี่เหลี่ยมจัตุรัส ย่อ 160 px (โปรไฟล์) และ 48 px (รายการอันดับ) ----- */
  function shrinkImg(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        try {
          var s = Math.min(im.naturalWidth, im.naturalHeight), sx = (im.naturalWidth - s) / 2, sy = (im.naturalHeight - s) / 2;
          var out = {};
          [['l', 160, 45000], ['s', 48, 9000]].forEach(function (z) {
            var c = document.createElement('canvas'); c.width = c.height = z[1];
            var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, z[1], z[1]);
            g.imageSmoothingQuality = 'high'; g.drawImage(im, sx, sy, s, s, 0, 0, z[1], z[1]);
            var q = 0.85, d = c.toDataURL('image/jpeg', q);
            while (d.length > z[2] && q > 0.3) { q -= 0.1; d = c.toDataURL('image/jpeg', q); }
            out[z[0]] = d;
          });
          URL.revokeObjectURL(url); res(out);
        } catch (e) { rej(e); }
      };
      im.onerror = function () { URL.revokeObjectURL(url); rej(); };
      im.src = url;
    });
  }

  /* ----- แก้ไขโปรไฟล์ ----- */
  function openProfile() {
    if (!ME) return;
    PF = { av: ME.av, img: null };
    $('pfName').value = ME.name;
    var opt = function (k, t) { return '<option value="' + esc(k) + '">' + esc(t) + '</option>'; };
    $('pfRole').innerHTML = (ME.role && !ROLES[ME.role] ? opt(ME.role, 'ไม่ระบุ (ตัวเลือกเดิมถูกยกเลิก โปรดเลือกใหม่)') : '') + ROLE_KEYS.map(function (k) { return opt(k, ROLES[k]); }).join('');
    $('pfSt').innerHTML = opt('na', 'ไม่ระบุ') + (ME.st && ME.st !== 'na' && !STATUS[ME.st] ? opt(ME.st, 'ไม่ระบุ (ตัวเลือกเดิมถูกยกเลิก)') : '') + ST_KEYS.map(function (k) { return opt(k, STATUS[k]); }).join('');
    $('pfRole').value = ME.role || ROLE_KEYS[0] || ''; $('pfSt').value = ME.st || 'na';
    $('pfCls').innerHTML = opt('', 'ไม่ระบุ') + (ME.cls && !CLASSES[ME.cls] ? opt(ME.cls, 'ไม่ระบุ (ห้องเดิมถูกยกเลิก)') : '') + CLS_KEYS.map(function (k) { return opt(k, CLASSES[k]); }).join('');
    $('pfCls').value = ME.cls || ''; $('pfClsWrap').classList.toggle('hidden', !CLS_KEYS.length && !ME.cls);
    $('pfBadges').innerHTML = badgeGrid(ME, true); $('pfBdN').textContent = BADGES.filter(function (b) { return bdHas(ME, b.id); }).length + '/' + BADGES.length;
    $('pfShowRole').checked = ME.showRole !== false; $('pfShowSt').checked = !!ME.showSt;
    paintLv($('pfLv'), $('pfXpBar'), $('pfXp'), ME.xp || 0);
    $('pfMsg').textContent = ''; $('pfAvatar').dataset.tp = ME.pid; paintPf(); applyTop(); modal('mdProfile', true);
    if (ME.av === 'img') avImg(ME.pid, ME.avv, 'l').then(function (img) { if (PF && PF.av === 'img' && !PF.img) { PF.cur = img; paintPf(); } });
  }
  function paintPf() {
    paintAv($('pfAvatar'), PF.av, PF.img ? PF.img.l : PF.cur);
    Array.prototype.forEach.call($('pfPresets').children, function (b) { b.classList.toggle('on', PF.av === 'p:' + b.dataset.i); });
  }
  function rankEntry(m) {
    var r = { n: m.name, xp: m.xp || 0, g: m.g || 0, w: m.w || 0, b: m.b || 0, av: m.av, avv: m.avv || 0 };
    if (m.showRole !== false && m.role) r.r = m.role;
    if (m.showSt && m.st && m.st !== 'na') r.s = m.st;
    if (m.cls) r.c = m.cls;
    if (m.mk) { r.mk = m.mk; r.mx = m.mx || 0; }
    if (m.bd) r.bd = m.bd;
    return r;
  }
  function saveProfile() {
    if (!ME || !PF || S.accBusy) return;
    var name = cleanName($('pfName').value), err = nameErr(name);
    if (err) { $('pfMsg').textContent = err; return; }
    var m = clone(ME), pid = ME.pid, o = {}, P = 'amath/mem/' + pid + '/', oldKey = nkey(ME.name), key = nkey(name);
    m.name = name; m.role = $('pfRole').value; m.st = $('pfSt').value; m.showRole = $('pfShowRole').checked; m.showSt = $('pfShowSt').checked;
    m.av = PF.av; if (PF.img) m.avv = Date.now();
    m.cls = $('pfCls').value || '';
    ['name', 'role', 'st', 'showRole', 'showSt', 'av', 'avv', 'cls'].forEach(function (k) { o[P + k] = m[k]; });
    o['amath/ranks/' + pid] = rankEntry(m);
    /* รีวิวที่แสดงชื่อ: อัปเดตชื่อและรูปให้ตรงโปรไฟล์ใหม่ */
    if (RV.mineRid && RV.mine && !RV.mine.an) { var RP2 = 'amath/reviews/' + RV.mineRid + '/'; o[RP2 + 'n'] = m.name; o[RP2 + 'av'] = m.av || 'p:0'; o[RP2 + 'avv'] = m.avv || 0; RV.at = 0; }
    if (PF.img) o['amath/avatars/' + pid] = { s: PF.img.s, l: PF.img.l };
    else if (m.av !== 'img') o['amath/avatars/' + pid] = null;
    S.accBusy = true; $('pfSave').disabled = true; $('pfMsg').textContent = 'กำลังบันทึก…';
    var chk = key === oldKey ? Promise.resolve(null) : DB.get('amath/names/' + key);
    chk.then(function (taken) {
      if (taken && taken.p !== pid) throw { msg: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว' };
      if (key !== oldKey) {
        return DB.get('amath/names/' + oldKey).then(function (n) {
          if (!n) throw { msg: 'ไม่พบข้อมูลชื่อเดิม' };
          o['amath/names/' + key] = n; o['amath/names/' + oldKey] = null;
        });
      }
    }).then(function () { return DB.update(o); }).then(function () {
      if (PF.img) avCache[pid + ':' + m.avv + ':l'] = PF.img.l, avCache[pid + ':' + m.avv + ':s'] = PF.img.s;
      ME = m; ME.pid = pid; localStorage.setItem('amath_name', name); delete MEMC[pid];
      modal('mdProfile', false); PF = null; paintMe(); toast('บันทึกโปรไฟล์แล้ว'); loadTop10(true);
    }, function (e) { $('pfMsg').textContent = (e && e.msg) || accErr(e); })
      .then(function () { S.accBusy = false; $('pfSave').disabled = false; accIdle(); });
  }

  /* ----- XP หลังจบเกม ----- */
  function creditXp(gm, list) {
    var el = $('enXp');
    el.classList.add('hidden');
    var mine = me();
    if (S.watch || A.arr(gm.order).indexOf(mine) < 0) return;
    if (!ME) { el.innerHTML = '⭐ <button type="button" class="btn link" id="enJoin">สมัครสมาชิก</button> เพื่อสะสม XP เลื่อน Level และขึ้นตารางอันดับ'; el.classList.remove('hidden'); $('enJoin').onclick = function () { modal('mdEnd', false); goHome(true); openAuth('signup'); }; return; }
    var key = (S.solo ? 's' : 'r') + S.code + ':' + ((S.room && S.room.meta && S.room.meta.createdAt) || '');
    if (ME.lastGame === key) return;
    /* โหมดทีม: สมาชิกทุกคนได้ XP ตามผลของทีม */
    var human = isHumanIn(S.room || {}), humans = A.arr(gm.order).filter(human).length;
    var xp = A.xpFor(gm, mine, S.solo || humans < 2);
    var mr = list.filter(function (x) { return x.uid === mine; })[0] || {};
    var bi = A.arr(gm.log).filter(function (e) { return e.uid === mine && e.bingo; }).length;
    var m = clone(ME), pid = ME.pid, P = 'amath/mem/' + pid + '/', R = 'amath/ranks/' + pid + '/', o = {}, before = A.levelOf(m.xp || 0);
    m.xp = (m.xp || 0) + xp; m.g = (m.g || 0) + 1; m.w = (m.w || 0) + (mr.rank === 1 && !mr.gone ? 1 : 0);
    m.b = Math.min(3000, Math.max(m.b || 0, mr.score || 0)); m.bi = (m.bi || 0) + Math.min(10, bi); m.lastGame = key;
    /* XP เดือนนี้ (ตารางอันดับรายเดือน) */
    var mk = monthKey(); m.mx = (m.mk === mk ? (m.mx || 0) : 0) + xp; m.mk = mk;
    var nb = bdNew(m); m.bd = nb[1];
    o[P + 'xp'] = m.xp; o[P + 'g'] = m.g; o[P + 'w'] = m.w; o[P + 'b'] = m.b; o[P + 'bi'] = m.bi; o[P + 'lastGame'] = key; o[P + 'lastXp'] = DB.ts();
    o[P + 'mk'] = m.mk; o[P + 'mx'] = m.mx;
    o[R + 'xp'] = m.xp; o[R + 'g'] = m.g; o[R + 'w'] = m.w; o[R + 'b'] = m.b; o[R + 'mk'] = m.mk; o[R + 'mx'] = m.mx;
    if (nb[0].length) { o[P + 'bd'] = m.bd; o[R + 'bd'] = m.bd; }
    ME.lastGame = key;
    DB.update(o).then(function () {
      var mid = ME.pid; ME = m; ME.pid = mid; var after = A.levelOf(m.xp);
      if (MEMC[mid]) { MEMC[mid].lv = after; patchMem(mid); }
      T10.dirty = true;
      el.innerHTML = xp ? '⭐ ได้ <b>+' + xp + ' XP</b>' + (after > before ? ' · 🎉 เลื่อนเป็น <b>Lv ' + after + '</b>' : ' · Lv ' + after) : 'เกมนี้ไม่ได้ XP (ยอมแพ้/ออกจากเกม หรือลงสมการไม่ถึง 2 ครั้ง)';
      el.classList.remove('hidden'); if (after > before) SFX.play('bingo');
      paintMe(); if (nb[0].length) setTimeout(function () { bdToast(nb[0]); }, 1200);
    }, function (e) { console.warn(e); el.textContent = 'บันทึก XP ไม่สำเร็จ: ' + accErr(e); el.classList.remove('hidden'); });
  }

  /* ---------------- เหรียญรางวัล (ข้อ 10) ----------------
     คำนวณจากสถิติของสมาชิก เก็บรายการที่ได้แล้วไว้ที่ mem.bd / ranks.bd (คั่นด้วย ,) เพื่อแสดงให้คนอื่นเห็น */
  var BADGES = [
    { id: 'g1', ic: '🎮', n: 'ก้าวแรก', d: 'เล่นจบ 1 เกม', ok: function (m) { return (m.g || 0) >= 1; } },
    { id: 'g10', ic: '🎯', n: 'นักสู้', d: 'เล่นจบ 10 เกม', ok: function (m) { return (m.g || 0) >= 10; } },
    { id: 'g50', ic: '🏃', n: 'ขาประจำ', d: 'เล่นจบ 50 เกม', ok: function (m) { return (m.g || 0) >= 50; } },
    { id: 'w1', ic: '🥇', n: 'ชัยชนะแรก', d: 'ชนะ 1 เกม', ok: function (m) { return (m.w || 0) >= 1; } },
    { id: 'w10', ic: '🏅', n: 'นักล่าชัยชนะ', d: 'ชนะ 10 เกม', ok: function (m) { return (m.w || 0) >= 10; } },
    { id: 'w50', ic: '👑', n: 'จอมทัพ', d: 'ชนะ 50 เกม', ok: function (m) { return (m.w || 0) >= 50; } },
    { id: 'bi1', ic: '💥', n: 'บิงโกแรก', d: 'ลงเบี้ยครบ 8 ตัวในตาเดียว 1 ครั้ง', ok: function (m) { return (m.bi || 0) >= 1; } },
    { id: 'bi10', ic: '🌟', n: 'ราชาบิงโก', d: 'บิงโกรวม 10 ครั้ง', ok: function (m) { return (m.bi || 0) >= 10; } },
    { id: 's200', ic: '🔥', n: 'สองร้อย', d: 'ได้ 200 คะแนนขึ้นไปในเกมเดียว', ok: function (m) { return (m.b || 0) >= 200; } },
    { id: 's400', ic: '☄️', n: 'สี่ร้อย', d: 'ได้ 400 คะแนนขึ้นไปในเกมเดียว', ok: function (m) { return (m.b || 0) >= 400; } },
    { id: 'lv10', ic: '📈', n: 'Lv 10', d: 'เลื่อนถึง Level 10', ok: function (m) { return A.levelOf(m.xp || 0) >= 10; } },
    { id: 'lv25', ic: '🚀', n: 'Lv 25', d: 'เลื่อนถึง Level 25', ok: function (m) { return A.levelOf(m.xp || 0) >= 25; } },
    { id: 'tc', ic: '🏆', n: 'แชมป์ทัวร์นาเมนต์', d: 'ชนะเลิศทัวร์นาเมนต์ 1 ครั้ง', ok: function (m) { return bdHas(m, 'tc'); } }
  ];
  function bdList(m) { return String((m && m.bd) || '').split(',').filter(Boolean); }
  function bdHas(m, id) { return bdList(m).indexOf(id) >= 0; }
  /* เหรียญใหม่ที่ได้จากสถิติล่าสุด → คืน [รายการใหม่, bd ใหม่] */
  function bdNew(m, extra) {
    var have = bdList(m), add = [];
    BADGES.forEach(function (b) { if (have.indexOf(b.id) < 0 && (b.ok(m) || (extra && extra.indexOf(b.id) >= 0))) add.push(b.id); });
    return [add, have.concat(add).join(',')];
  }
  function bdToast(ids) {
    if (!ids.length) return;
    var bs = BADGES.filter(function (b) { return ids.indexOf(b.id) >= 0; });
    toast('🎖️ ได้เหรียญใหม่: ' + bs.map(function (b) { return b.ic + ' ' + b.n; }).join(', '));
    SFX.play('bingo');
  }
  /* ให้เหรียญที่ไม่ได้มาจากการเล่นเกม (เช่น แชมป์ทัวร์นาเมนต์) */
  function giveBadge(extra) {
    if (!ME) return Promise.resolve();
    var nb = bdNew(ME, extra); if (!nb[0].length) return Promise.resolve();
    var o = {}; o['amath/mem/' + ME.pid + '/bd'] = nb[1]; o['amath/ranks/' + ME.pid + '/bd'] = nb[1];
    return DB.update(o).then(function () { ME.bd = nb[1]; bdToast(nb[0]); }, function (e) { console.warn(e); });
  }
  function badgeGrid(m, all) {
    var have = bdList(m);
    return BADGES.filter(function (b) { return all || have.indexOf(b.id) >= 0; }).map(function (b) {
      var on = have.indexOf(b.id) >= 0;
      return '<span class="bd' + (on ? ' on' : '') + '" title="' + esc(b.n + ': ' + b.d) + '"><i>' + b.ic + '</i><b>' + esc(b.n) + '</b>' + (all ? '<small>' + esc(b.d) + '</small>' : '') + '</span>';
    }).join('');
  }
  function monthKey(t) { var d = new Date(t || Date.now()); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }

  /* ----- ตารางอันดับ ----- */
  function openRank() {
    modal('mdRank', true); $('rkList').innerHTML = '<li class="rk-empty">กำลังโหลด…</li>'; $('rkMe').textContent = ''; RK.mlist = null;
    paintRkPer();
    DB.top('amath/ranks', 'xp', 200).then(function (a) { RK.list = a; setTop3(a); if (RK.per === 'all') renderRank(); }, function (e) { $('rkList').innerHTML = '<li class="rk-empty">โหลดอันดับไม่ได้: ' + esc(accErr(e)) + '</li>'; });
    if (RK.per === 'month') loadMonth();
  }
  /* อันดับเดือนนี้: XP ที่ได้ในเดือนปฏิทินนี้ (เริ่มนับใหม่ทุกวันที่ 1) */
  function loadMonth() {
    var mk = monthKey();
    $('rkList').innerHTML = '<li class="rk-empty">กำลังโหลด…</li>';
    DB.top('amath/ranks', 'mx', 500).then(function (a) {
      RK.mlist = a.filter(function (x) { return x.mk === mk && (x.mx || 0) > 0; }).sort(function (p, q) { return (q.mx || 0) - (p.mx || 0); });
      if (RK.per === 'month') renderRank();
    }, function (e) { $('rkList').innerHTML = '<li class="rk-empty">โหลดอันดับไม่ได้: ' + esc(accErr(e)) + '</li>'; });
  }
  function paintRkPer() {
    Array.prototype.forEach.call($('rkPer').children, function (b) { b.classList.toggle('on', b.dataset.per === RK.per); });
    $('rkMonth').textContent = RK.per === 'month' ? 'เดือน' + new Date().toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }) + ' · เริ่มนับใหม่ทุกวันที่ 1' : '';
  }
  function renderRank() {
    var month = RK.per === 'month', src = month ? (RK.mlist || []) : RK.list;
    var a = src.filter(function (x) { return (!RK.role || x.r === RK.role) && (!RK.cls || x.c === RK.cls); }).slice(0, 100);
    var mine = ME ? a.map(function (x) { return x.id; }).indexOf(ME.pid) : -1;
    $('rkList').innerHTML = a.length ? a.map(function (x, i) { return rankRowHTML(x, i, ME && x.id === ME.pid, month); }).join('')
      : '<li class="rk-empty">' + (month ? 'เดือนนี้ยังไม่มีใครได้ XP' + (RK.role || RK.cls ? 'ในกลุ่มนี้' : '') : (RK.role || RK.cls) ? 'ยังไม่มีผู้เล่นในกลุ่มนี้ (หรือผู้เล่นซ่อนตำแหน่งไว้)' : 'ยังไม่มีสมาชิก') + '</li>';
    paintRankAvatars($('rkList'), a);
    $('rkMe').textContent = !ME ? 'สมัครสมาชิกเพื่อสะสม XP และขึ้นตารางอันดับ' : mine >= 0 ? 'คุณอยู่อันดับที่ ' + (mine + 1) : ((RK.role && RK.role !== ME.role) || (RK.cls && RK.cls !== ME.cls)) ? '' : month ? 'เล่นจบเกมเพื่อเก็บ XP ของเดือนนี้' : 'คุณยังไม่ติด 100 อันดับแรก · เล่นต่อเพื่อสะสม XP';
  }
  /* สัญลักษณ์อันดับ 1–3 (มงกุฎ + กรอบรูป) แสดงทุกที่ที่มีรูปโปรไฟล์ (องค์ประกอบที่มี data-tp = pid) */
  var TOP3 = {};
  function setTop3(a) {
    var t = {}; (a || []).slice(0, 3).forEach(function (x, i) { if ((x.xp || 0) > 0) t[x.id] = i + 1; });
    TOP3 = t; applyTop();
  }
  function topCls(pid) { var r = pid && TOP3[pid]; return r ? ' top' + r : ''; }
  function applyTop() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-tp]'), function (el) {
      var r = TOP3[el.dataset.tp] || 0;
      [1, 2, 3].forEach(function (n) { el.classList.toggle('top' + n, r === n); });
      if (r) el.title = 'อันดับ ' + r + ' ของตารางอันดับ'; else el.removeAttribute('title');
    });
  }
  function loadTop3() { return DB.top('amath/ranks', 'xp', 3).then(setTop3, function () { }).then(netIdle); }

  /* การ์ด 10 อันดับแรกบนหน้าแรก (โหลดใหม่ได้ไม่บ่อยกว่า 1 นาที ยกเว้นสั่ง force) */
  var T10 = { list: [], at: 0 };
  function rankRowHTML(x, i, mine, month) {
    var L = A.levelOf(x.xp || 0), medal = ['🥇', '🥈', '🥉'], sub = [roleLabel(x.r), clsLabel(x.c)].filter(Boolean).join(' · ');
    return '<li data-p="' + esc(x.id) + '" class="' + (mine ? 'me' : '') + '" style="--i:' + Math.min(i, 12) + '">' +
      '<span class="rk-no">' + (medal[i] || (i + 1)) + '</span><span class="avatar pav' + topCls(x.id) + '" data-av="' + esc(x.id) + '" data-tp="' + esc(x.id) + '"></span>' +
      '<span class="rk-nm"><b>' + esc(x.n) + (mine ? ' <small>(ฉัน)</small>' : '') + '</b><small>' + esc(sub) + '</small></span>' +
      '<span class="lvb ' + lvTier(L) + '">Lv ' + L + '</span><span class="rk-xp">' + (month ? '+' + (x.mx || 0).toLocaleString() : (x.xp || 0).toLocaleString()) + '<small> XP</small></span></li>';
  }
  function paintRankAvatars(box, a) {
    a.forEach(function (x) {
      var el = box.querySelector('[data-av="' + (window.CSS && CSS.escape ? CSS.escape(x.id) : x.id) + '"]'); if (!el) return;
      paintAv(el, x.av === 'img' ? 'p:0' : x.av);
      if (x.av === 'img') avImg(x.id, x.avv, 's').then(function (img) { if (img) paintAv(el, 'img', img); });
    });
  }
  /* ---------------- กระดานรีวิว (หน้าแรก) ----------------
     สมาชิกให้ดาว 1–5 (บังคับ) พร้อมหัวข้อและข้อความ (ไม่บังคับ) ได้คนละ 1 รีวิว แก้ไขภายหลังได้ · เลือกไม่แสดงชื่อได้
     amath/reviews/{rid} = {s, t, tg, an, n, p, av, avv, at, ed, hide} · เจ้าของ: revown/{rid} = pid · myrev/{pid} = rid (ไม่เปิดเผย)
     กรองคำหยาบ และคำเกี่ยวกับสถาบันพระมหากษัตริย์ ศาสนา และการดูหมิ่นชาติ ก่อนส่ง (ครูซ่อน/ลบรีวิวได้ที่หน้าผู้ดูแล) */
  var RV = { list: [], at: 0, mine: null, mineRid: null, form: null };
  var RV_TAGS = ['ความสนุก', 'ความยาก', 'ใช้งานง่าย', 'แจ้งปัญหา', 'ข้อเสนอแนะ'];
  var RV_BAD = [
    /* คำหยาบ */
    'ควย', 'เหี้ย', 'เหี่ย', 'เฮี้ย', 'สัส', 'สัด', 'สัตว์นรก', 'ไอ้สัตว์', 'อีสัตว์', 'เย็ด', 'เยด', 'หี', 'แตด', 'จิ๋ม', 'ระยำ', 'จัญไร', 'ดอกทอง', 'อีดอก', 'กะหรี่', 'แรด', 'ร่าน',
    'ส้นตีน', 'ตีนตบ', 'พ่อมึง', 'แม่มึง', 'พ่อง', 'แม่ง', 'มึง', 'ไอ้เวร', 'อีเวร', 'ชาติหมา', 'ชาติชั่ว', 'หน้าหี', 'หน้าควย', 'ไอ้ควาย', 'อีควาย', 'เสือก', 'ฟาย', 'เวรตะไล', 'โคตรพ่อ', 'โคตรแม่', 'เงี่ยน', 'ขี้ข้า',
    'fuck', 'fck', 'shit', 'bitch', 'dick', 'pussy', 'asshole', 'bastard', 'motherfucker', 'wtf', 'stfu',
    /* สถาบันพระมหากษัตริย์ */
    'ในหลวง', 'กษัตริย์', 'พระมหากษัตริย์', 'ราชวงศ์', 'ราชินี', 'พระราชินี', 'เจ้าฟ้า', 'พระองค์', 'ราชวงศ์จักรี', 'สถาบันกษัตริย์', 'มาตรา112', 'ร.10', 'ร10', 'รัชกาล', 'ทรงพระ', 'พระบรม', 'เจ้าหน้าเหลี่ยม', 'ไอ้เหลี่ยม', 'ศักดินา', 'ล้มเจ้า', 'ปฏิรูปสถาบัน',
    /* ศาสนา */
    'ศาสนา', 'พุทธ', 'อิสลาม', 'มุสลิม', 'คริสต์', 'พระเยซู', 'อัลลอฮ์', 'พระพุทธเจ้า', 'พระสงฆ์', 'ภิกษุ', 'คัมภีร์', 'แขกขาว', 'แขกดำ', 'ไอ้แขก', 'ไอ้พระ', 'กาฝากศาสนา',
    /* ดูหมิ่นชาติ */
    'ชังชาติ', 'ขายชาติ', 'ประเทศเหี้ย', 'ประเทศห่วย', 'ประเทศกาก', 'ไทยแลนด์ห่วย', 'คนไทยโง่', 'ไทยโง่', 'ประเทศส้นตีน'
  ];
  /* คำปกติที่มีคำต้องห้ามซ่อนอยู่ (ไม่นับ) */
  var RV_OK = ['สัดส่วน', 'หีบ'];
  /* ทำข้อความให้เทียบง่าย: ตัวเล็ก ตัดช่องว่าง/เครื่องหมาย/ตัวซ้ำ เพื่อจับการเลี่ยงคำ เช่น "ค.ว.ย" "ควววย" */
  function rvNorm(t) {
    return String(t || '').toLowerCase().replace(/[\s.\-_*+,'"`~!@#$%^&()\[\]{}|\\/:;<>?=\u0E2F\u0E4F\u2026]+/g, '').replace(/(.)\1+/g, '$1');
  }
  function rvBad(t) {
    var raw = String(t || '').toLowerCase(), n = rvNorm(t);
    RV_OK.forEach(function (w) { n = n.split(rvNorm(w)).join('|'); });
    return RV_BAD.some(function (w) {
      var wn = rvNorm(w);
      if (/^[a-z]+$/.test(w)) return new RegExp('(^|[^a-z])' + w + '([^a-z]|$)').test(raw) || (w.length >= 5 && n.indexOf(wn) >= 0);
      return wn && n.indexOf(wn) >= 0;
    });
  }
  function rvStars(s, cls) { s = Math.round(s * 2) / 2; var h = ''; for (var i = 1; i <= 5; i++) h += '<i class="' + (s >= i ? 'on' : s >= i - 0.5 ? 'half' : '') + '">★</i>'; return '<span class="rv-stars ' + (cls || '') + '">' + h + '</span>'; }
  function rvWhen(t) { return t ? new Date(t).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' น.' : ''; }
  function loadReviews(force) {
    if (!force && RV.at && Date.now() - RV.at < 60000) { paintReviews(); return Promise.resolve(); }
    RV.at = Date.now();
    var mine = ME ? DB.get('amath/myrev/' + ME.pid).catch(function () { return null; }) : Promise.resolve(null);
    return Promise.all([DB.get('amath/reviews'), mine]).then(function (r) {
      var v = r[0] || {};
      RV.mineRid = r[1] || null;
      RV.mine = RV.mineRid && v[RV.mineRid] ? v[RV.mineRid] : null;
      RV.list = Object.keys(v).map(function (k) { var x = v[k] || {}; x.id = k; return x; })
        .filter(function (x) { return !x.hide && x.s >= 1 && x.s <= 5; })
        .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      paintReviews();
    }, function (e) { $('rvLatest').innerHTML = '<p class="hint">โหลดรีวิวไม่ได้: ' + esc(accErr(e)) + '</p>'; RV.at = 0; });
  }
  function rvSummary() {
    var n = RV.list.length, sum = 0, dist = [0, 0, 0, 0, 0, 0];
    RV.list.forEach(function (x) { sum += x.s; dist[x.s]++; });
    return { n: n, avg: n ? sum / n : 0, dist: dist };
  }
  function rvSumHTML() {
    var S2 = rvSummary();
    return '<div class="rv-sum"><div class="rv-avg"><b>' + (S2.n ? S2.avg.toFixed(1) : '–') + '</b>' + rvStars(S2.avg, 'big') + '<small>' + S2.n + ' รีวิว</small></div>' +
      '<div class="rv-dist">' + [5, 4, 3, 2, 1].map(function (k) {
        var p = S2.n ? Math.round(S2.dist[k] / S2.n * 100) : 0;
        return '<div class="rv-bar"><span>' + k + ' ★</span><i><b style="width:' + p + '%"></b></i><small>' + S2.dist[k] + '</small></div>';
      }).join('') + '</div></div>';
  }
  function rvItemHTML(x) {
    var mine = RV.mineRid === x.id;
    return '<li class="rv-item' + (mine ? ' mine' : '') + '">' +
      '<span class="avatar pav rv-av"' + (x.an ? '' : ' data-tp="' + esc(x.p || '') + '"') + ' data-rv="' + esc(x.id) + '"></span>' +
      '<div class="rv-body"><div class="rv-top"><b>' + (x.an ? 'ผู้เล่นไม่ระบุชื่อ' : esc(x.n || '?')) + (mine ? ' <small>(ของฉัน)</small>' : '') + '</b>' + rvStars(x.s) + '</div>' +
      (x.tg ? '<span class="rv-tag">' + esc(x.tg) + '</span>' : '') +
      (x.t ? '<p class="rv-text">' + esc(x.t) + '</p>' : '') +
      '<small class="rv-when">' + esc(rvWhen(x.at)) + (x.ed ? ' · แก้ไขแล้ว' : '') + '</small></div></li>';
  }
  function rvPaintAvatars(box, list) {
    Array.prototype.forEach.call(box.querySelectorAll('[data-rv]'), function (el) {
      var x = list.filter(function (q) { return q.id === el.dataset.rv; })[0]; if (!x) return;
      if (x.an || !x.p) { el.classList.add('anon'); el.textContent = '👤'; return; }
      if (x.av === 'img') avImg(x.p, x.avv, 's').then(function (img) { paintAv(el, x.av, img); }); else paintAv(el, x.av || 'p:0', null);
    });
    applyTop();
  }
  function paintReviews() {
    if (!ME) { RV.mine = null; RV.mineRid = null; }
    $('rvSum').innerHTML = rvSumHTML();
    var top3 = RV.list.slice(0, 3);
    $('rvLatest').innerHTML = top3.length ? '<ul class="rv-list">' + top3.map(rvItemHTML).join('') + '</ul>' : '<p class="rv-empty">ยังไม่มีรีวิว · มาเป็นคนแรกที่ให้ดาวกันเถอะ</p>';
    rvPaintAvatars($('rvLatest'), top3);
    $('rvAll').classList.toggle('hidden', RV.list.length <= 3);
    $('rvAll').textContent = 'ดูรีวิวทั้งหมด (' + RV.list.length + ')';
    $('rvWrite').textContent = RV.mine ? '✏️ แก้ไขรีวิวของฉัน' : '⭐ เขียนรีวิว';
  }
  function openAllReviews() {
    modal('mdReviews', true);
    $('rvsSum').innerHTML = rvSumHTML(); RV.shown = 20; paintAllReviews();
  }
  function paintAllReviews() {
    var a = RV.list.slice(0, RV.shown);
    $('rvsList').innerHTML = a.length ? a.map(rvItemHTML).join('') : '<li class="rv-empty">ยังไม่มีรีวิว</li>';
    rvPaintAvatars($('rvsList'), a);
    $('rvsMore').classList.toggle('hidden', RV.list.length <= RV.shown);
  }
  function openReviewForm() {
    if (!ME) { toast('สมัครสมาชิกหรือเข้าสู่ระบบก่อน จึงเขียนรีวิวได้'); return; }
    var m = RV.mine || {};
    RV.form = { s: m.s || 0, tg: m.tg || '' };
    $('rfText').value = m.t || ''; $('rfAnon').checked = !!m.an; $('rfMsg').textContent = '';
    var custom = RV.form.tg && RV_TAGS.indexOf(RV.form.tg) < 0;
    $('rfTagOwn').value = custom ? RV.form.tg : '';
    $('rfTitle').textContent = RV.mine ? '✏️ แก้ไขรีวิวของฉัน' : '⭐ เขียนรีวิว';
    rfPaint(); modal('mdReview', true);
  }
  function rfPaint() {
    var f = RV.form;
    Array.prototype.forEach.call($('rfStars').children, function (b, i) { b.classList.toggle('on', i < f.s); b.setAttribute('aria-pressed', i < f.s ? 'true' : 'false'); });
    $('rfStarTxt').textContent = f.s ? ['', 'ต้องปรับปรุง', 'พอใช้', 'ดี', 'ดีมาก', 'ยอดเยี่ยม'][f.s] : 'แตะดาวเพื่อให้คะแนน (จำเป็น)';
    $('rfTags').innerHTML = RV_TAGS.map(function (t) { return '<button type="button" class="rf-tag' + (f.tg === t ? ' on' : '') + '" data-tg="' + esc(t) + '">' + esc(t) + '</button>'; }).join('');
    $('rfCount').textContent = $('rfText').value.length + '/300';
    $('rfName').textContent = $('rfAnon').checked ? 'แสดงเป็น "ผู้เล่นไม่ระบุชื่อ" ไม่แสดงรูป' : 'แสดงชื่อ "' + ME.name + '" และรูปโปรไฟล์';
  }
  function saveReview() {
    var f = RV.form, t = $('rfText').value.trim().replace(/\s+/g, ' '), own = $('rfTagOwn').value.trim().replace(/\s+/g, ' '), tg = own || f.tg || '';
    if (!f.s) { $('rfMsg').textContent = 'กรุณาแตะดาวเพื่อให้คะแนนก่อน'; return; }
    if (t.length > 300) { $('rfMsg').textContent = 'ข้อความยาวได้ไม่เกิน 300 ตัวอักษร'; return; }
    if (tg.length > 30) { $('rfMsg').textContent = 'หัวข้อยาวได้ไม่เกิน 30 ตัวอักษร'; return; }
    if (rvBad(t) || rvBad(tg)) { $('rfMsg').textContent = 'ข้อความมีคำไม่สุภาพ หรือคำที่เกี่ยวกับสถาบันพระมหากษัตริย์ ศาสนา หรือการดูหมิ่นชาติ กรุณาแก้ไขก่อนส่ง'; return; }
    var an = $('rfAnon').checked, R = { s: f.s, an: an, n: an ? '' : ME.name, at: DB.ts() };
    if (t) R.t = t; if (tg) R.tg = tg;
    if (!an) { R.p = ME.pid; R.av = ME.av || 'p:0'; if (ME.avv) R.avv = ME.avv; }
    var o = {}, rid = RV.mineRid;
    if (rid) { R.ed = true; if (RV.mine && RV.mine.hide) R.hide = true; o['amath/reviews/' + rid] = R; }
    else { rid = 'r' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); o['amath/reviews/' + rid] = R; o['amath/revown/' + rid] = ME.pid; o['amath/myrev/' + ME.pid] = rid; }
    $('rfSave').disabled = true; $('rfMsg').textContent = 'กำลังบันทึก…';
    DB.update(o).then(function () {
      modal('mdReview', false); toast(RV.mineRid ? 'แก้ไขรีวิวแล้ว ขอบคุณครับ' : 'ขอบคุณสำหรับรีวิว'); return loadReviews(true);
    }, function (e) { $('rfMsg').textContent = 'บันทึกไม่สำเร็จ: ' + accErr(e); }).then(function () { $('rfSave').disabled = false; accIdle(); });
  }
  function bindReviews() {
    $('rvWrite').onclick = openReviewForm;
    $('rvAll').onclick = openAllReviews;
    $('rvsClose').onclick = function () { modal('mdReviews', false); };
    $('rvsMore').onclick = function () { RV.shown += 20; paintAllReviews(); };
    $('rfClose').onclick = function () { modal('mdReview', false); };
    $('rfSave').onclick = saveReview;
    $('rfStars').addEventListener('click', function (e) { var b = e.target.closest('[data-s]'); if (b) { RV.form.s = +b.dataset.s; rfPaint(); } });
    $('rfTags').addEventListener('click', function (e) { var b = e.target.closest('[data-tg]'); if (!b) return; RV.form.tg = RV.form.tg === b.dataset.tg ? '' : b.dataset.tg; $('rfTagOwn').value = ''; rfPaint(); });
    $('rfTagOwn').addEventListener('input', function () { if (this.value.trim()) { RV.form.tg = ''; rfPaint(); } });
    $('rfText').addEventListener('input', function () { $('rfCount').textContent = this.value.length + '/300'; });
    $('rfAnon').addEventListener('change', rfPaint);
  }

  function loadTop10(force) {
    loadReviews(force);
    if (!force && Date.now() - T10.at < 60000 && T10.at) { paintTop10(); return; }
    T10.at = Date.now();
    DB.top('amath/ranks', 'xp', 10).then(function (a) { T10.list = a; setTop3(a); paintTop10(); accIdle(); },
      function (e) { $('t10List').innerHTML = '<li class="rk-empty">โหลดอันดับไม่ได้: ' + esc(accErr(e)) + '</li>'; T10.at = 0; accIdle(); });
  }
  function paintTop10() {
    var a = T10.list, box = $('t10List');
    box.innerHTML = a.length ? a.map(function (x, i) { return rankRowHTML(x, i, ME && x.id === ME.pid); }).join('')
      : '<li class="rk-empty">ยังไม่มีสมาชิก · สมัครสมาชิกแล้วเล่นเพื่อขึ้นอันดับ</li>';
    paintRankAvatars(box, a);
  }
  function openUser(pid) {
    var x = RK.list.concat(T10.list).filter(function (r) { return r.id === pid; })[0];
    if (x) { showUser(x); return; }
    DB.get('amath/ranks/' + pid).then(function (r) { if (!r) { toast('ไม่พบข้อมูลผู้เล่น', true); return; } r.id = pid; showUser(r); }, function (e) { toast(accErr(e), true); }).then(netIdle);
  }
  function showUser(x) {
    var pid = x.id;
    $('usName').textContent = x.n;
    paintLv($('usLv'), $('usXpBar'), $('usXp'), x.xp || 0);
    var tags = []; if (x.r) tags.push(roleLabel(x.r)); if (x.c && clsLabel(x.c)) tags.push(clsLabel(x.c)); if (x.s && x.s !== 'na') tags.push(stLabel(x.s));
    $('usBadges').innerHTML = badgeGrid(x, false); $('usBadges').classList.toggle('hidden', !bdList(x).length);
    $('usTags').innerHTML = tags.map(function (t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('');
    $('usG').textContent = x.g || 0; $('usW').textContent = x.w || 0; $('usB').textContent = x.b || 0;
    paintAv($('usAvatar'), x.av === 'img' ? 'p:0' : x.av); $('usAvatar').dataset.tp = pid; applyTop();
    if (x.av === 'img') avImg(pid, x.avv, 'l').then(function (img) { if (img) paintAv($('usAvatar'), 'img', img); });
    paintUserActs(pid, x);
    modal('mdUser', true);
  }

  /* ---------------- เพื่อน · สถานะออนไลน์ · ท้าแข่ง ----------------
     ออนไลน์แบบประหยัด: เปิดเกมอยู่จะบันทึกเวลาทุก 2 นาที (เชื่อมต่อสั้น ๆ แล้วตัด) เห็นภายใน 3 นาที = ออนไลน์ เห็นได้เฉพาะเพื่อน
     amath/seen/{pid} · amath/freq/{ผู้รับ}/{ผู้ขอ} · amath/friends/{pid}/{pid}
     amath/chal/{id} = {from, to, fn, tn, at, st, time, room} · amath/mychal/{pid}/{id} */
  var ONLINE_MS = 3 * 60000, BEAT_MS = 2 * 60000, CH_OPEN = 10 * 60000, CH_LATE = 30 * 60000;
  var SO = { inReq: {}, chals: {}, friends: {}, seen: {}, info: {}, dueSeen: {}, known: false, beat: null, local: null, frT: null };
  function netIdle() { DB.sleepSoon(function () { return S.solo || !S.code; }); }
  function socialStop() {
    clearInterval(SO.beat); clearInterval(SO.local); clearInterval(SO.frT);
    SO = { inReq: {}, chals: {}, friends: {}, seen: {}, info: {}, dueSeen: {}, known: false, beat: null, local: null, frT: null };
    paintSocial();
  }
  function socialStart() {
    socialStop(); if (!ME) return;
    socialTick();
    SO.beat = setInterval(socialTick, BEAT_MS);
    SO.local = setInterval(checkDue, 20000);
  }
  function socialTick() {
    if (!ME || document.hidden) return Promise.resolve();
    var pid = ME.pid, o = {};
    o['amath/seen/' + pid] = DB.ts();
    return DB.update(o).catch(function (e) { console.warn(e); }).then(function () {
      return Promise.all([DB.get('amath/freq/' + pid), DB.get('amath/mychal/' + pid), DB.get('amath/friends/' + pid)]);
    }).then(function (r) {
      if (!ME || ME.pid !== pid) return;
      var req = r[0] || {}, ids = Object.keys(r[1] || {});
      if (SO.known) Object.keys(req).forEach(function (k) { if (!SO.inReq[k]) { toast('👥 ' + req[k].n + ' ขอเป็นเพื่อน'); SFX.play('soft'); } });
      SO.inReq = req; SO.friends = r[2] || {};
      return Promise.all(ids.map(function (id) { return DB.get('amath/chal/' + id).then(function (c) { return [id, c]; }, function () { return [id, null]; }); }))
        .then(function (list) {
          var ch = {};
          list.forEach(function (x) { if (x[1]) ch[x[0]] = x[1]; });
          if (SO.known) Object.keys(ch).forEach(function (id) {
            var c = ch[id], old = SO.chals[id];
            if (!old && c.to === pid && c.st === 'pending') { toast('⚔️ ' + c.fn + ' ท้าแข่งกับคุณ'); SFX.play('soft'); }
            if (old && old.st === 'pending' && c.st === 'accepted' && c.from === pid) toast('⚔️ ' + c.tn + ' ตอบรับคำท้าแล้ว');
            if (old && old.st === 'pending' && c.st === 'declined' && c.from === pid) toast(c.tn + ' ปฏิเสธคำท้า');
          });
          SO.chals = ch; SO.known = true;
          paintSocial(); checkDue();
        });
    }).catch(function (e) { console.warn(e); }).then(netIdle);
  }
  function chalOther(c) { var me = ME && ME.pid; return c.from === me ? { pid: c.to, n: c.tn } : { pid: c.from, n: c.fn }; }
  function chalState(c, now) {
    now = now || DB.now();
    var late = c.win ? c.win * 60000 : CH_LATE;  /* ทัวร์นาเมนต์: ครูกำหนดเวลาเปิดห้องเอง */
    if (c.st === 'accepted' && now >= c.at - CH_OPEN && now <= c.at + late) return 'due';
    if ((c.st === 'accepted' || c.st === 'pending') && now > c.at + late) return 'expired';
    return c.st;
  }
  function fmtWhen(at) {
    try { return new Date(at).toLocaleString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' น.'; }
    catch (e) { return new Date(at).toString(); }
  }
  function timeTextOf(t, lvl) {
    t = t || {};
    return (lvl ? lvText(lvl) + ' · ' : '') + (t.mode === 'total' ? 'เวลารวมคนละ ' + clampMin(t.min, lvl) + ' นาที' : 'เวลาต่อตา ' + Math.round((t.sec || 180) / 60) + ' นาที');
  }
  function badgeCount() {
    var n = Object.keys(SO.inReq).length;
    Object.keys(SO.chals).forEach(function (id) { var c = SO.chals[id], s = chalState(c); if ((s === 'pending' && c.to === (ME && ME.pid)) || s === 'due') n++; });
    return n;
  }
  function paintSocial() {
    var n = ME ? badgeCount() : 0;
    $('btnFriends').classList.toggle('hidden', !ME);
    $('frBadge').textContent = n; $('frBadge').classList.toggle('hidden', !n);
    /* ป้ายบนหน้าแรกเมื่อถึงเวลานัดแข่ง */
    var due = ME ? Object.keys(SO.chals).filter(function (id) { return chalState(SO.chals[id]) === 'due'; }) : [];
    var b = $('chalBanner');
    b.classList.toggle('hidden', !due.length);
    if (due.length) {
      b.innerHTML = due.map(function (id) {
        var c = SO.chals[id], o = chalOther(c), started = DB.now() >= c.at;
        return '<div class="cb-row"><span class="cb-ic">' + (c.tour ? '🏅' : '⚔️') + '</span><span class="cb-tx"><b>' + (c.tour ? 'ทัวร์นาเมนต์ รอบที่ ' + c.tr + ' · ' : '') + 'นัดแข่งกับ ' + esc(o.n) + '</b><small>' + esc(fmtWhen(c.at)) + ' · ' + esc(timeTextOf(c.time, c.lv)) + (started ? ' · ถึงเวลาแล้ว' : ' · เข้าห้องรอได้เลย') + '</small></span>' +
          '<button class="btn primary small" data-enter="' + esc(id) + '">เข้าห้องแข่ง</button></div>';
      }).join('');
    }
    if (!$('mdFriends').classList.contains('hidden')) renderFriends();
  }
  function checkDue() {
    if (!ME) return;
    var changed = false;
    Object.keys(SO.chals).forEach(function (id) {
      var c = SO.chals[id];
      if (chalState(c) === 'due' && !SO.dueSeen[id]) {
        SO.dueSeen[id] = true; changed = true;
        toast('⚔️ ถึงเวลานัดแข่งกับ ' + chalOther(c).n + ' แล้ว'); SFX.play('turn');
      }
    });
    paintSocial();
  }
  /* ข้อมูลเพื่อน (ชื่อ Level รูป) จากตารางอันดับ และเวลาออนไลน์ล่าสุด */
  function loadFriendInfo() {
    var ids = Object.keys(SO.friends);
    return Promise.all(ids.map(function (pid) {
      return Promise.all([DB.get('amath/ranks/' + pid), DB.get('amath/seen/' + pid)]).then(function (r) {
        if (r[0]) { r[0].id = pid; SO.info[pid] = r[0]; }
        SO.seen[pid] = r[1] || 0;
      }, function () { });
    }));
  }
  function onlineText(pid) {
    var t = SO.seen[pid], now = DB.now();
    if (t && now - t <= ONLINE_MS) return { on: true, text: 'ออนไลน์' };
    if (!t) return { on: false, text: 'ออฟไลน์' };
    var m = Math.round((now - t) / 60000);
    return { on: false, text: 'ออฟไลน์ · ' + (m < 60 ? m + ' นาทีที่แล้ว' : m < 1440 ? Math.round(m / 60) + ' ชั่วโมงที่แล้ว' : Math.round(m / 1440) + ' วันที่แล้ว') };
  }
  function miniAv(pid, info) {
    var av = info && info.av || 'p:0', p = preset(av);
    return '<span class="avatar pav' + topCls(pid) + '" data-fav="' + esc(pid) + '" data-tp="' + esc(pid) + '" style="background:linear-gradient(140deg,' + p[1] + ',' + p[2] + ')">' + p[0] + '</span>';
  }
  function paintFriendAvatars(box) {
    Array.prototype.forEach.call(box.querySelectorAll('[data-fav]'), function (el) {
      var x = SO.info[el.dataset.fav];
      if (x && x.av === 'img') avImg(el.dataset.fav, x.avv, 's').then(function (img) { if (img) paintAv(el, 'img', img); });
    });
  }
  function openFriends() {
    if (!ME) return;
    $('frMsg').textContent = ''; renderFriends(); modal('mdFriends', true);
    socialTick().then(loadFriendInfo).then(function () { renderFriends(); netIdle(); });
    clearInterval(SO.frT);
    SO.frT = setInterval(function () {
      if ($('mdFriends').classList.contains('hidden')) { clearInterval(SO.frT); return; }
      loadFriendInfo().then(function () { renderFriends(); netIdle(); });
    }, 30000);
  }
  function renderFriends() {
    if (!ME) return;
    var me = ME.pid, h = '', now = DB.now();
    var reqs = Object.keys(SO.inReq);
    if (reqs.length) {
      h += '<h4>คำขอเป็นเพื่อน (' + reqs.length + ')</h4><ul class="fr-list">' + reqs.map(function (pid) {
        return '<li>' + miniAv(pid, SO.info[pid]) + '<span class="fr-nm"><b>' + esc(SO.inReq[pid].n) + '</b><small>ขอเป็นเพื่อนกับคุณ</small></span>' +
          '<span class="fr-act"><button class="btn primary small" data-fa="accept" data-p="' + esc(pid) + '">ตอบรับ</button><button class="btn ghost small" data-fa="decline" data-p="' + esc(pid) + '">ปฏิเสธ</button></span></li>';
      }).join('') + '</ul>';
    }
    var ids = Object.keys(SO.chals).sort(function (a, b) { return SO.chals[a].at - SO.chals[b].at; });
    if (ids.length) {
      h += '<h4>คำท้าแข่ง</h4><ul class="fr-list">' + ids.map(function (id) {
        var c = SO.chals[id], o = chalOther(c), st = chalState(c, now), mine = c.from === me, sub = (c.tour ? '🏅 ทัวร์นาเมนต์ รอบที่ ' + c.tr + ' · ' : '') + esc(fmtWhen(c.at)) + ' · ' + esc(timeTextOf(c.time, c.lv)), act = '', head;
        if (st === 'pending' && !mine) { head = esc(o.n) + ' ท้าแข่งกับคุณ'; act = '<button class="btn primary small" data-fa="cAccept" data-c="' + id + '">ตอบรับ</button><button class="btn ghost small" data-fa="cDecline" data-c="' + id + '">ปฏิเสธ</button>'; }
        else if (st === 'pending') { head = 'รอ ' + esc(o.n) + ' ตอบรับคำท้า'; act = '<button class="btn ghost small" data-fa="cCancel" data-c="' + id + '">ยกเลิก</button>'; }
        else if (st === 'due') { head = 'นัดแข่งกับ ' + esc(o.n) + ' · ถึงเวลาแล้ว'; act = '<button class="btn primary small" data-enter="' + id + '">เข้าห้องแข่ง</button>'; }
        else if (st === 'accepted') { head = 'นัดแข่งกับ ' + esc(o.n); sub += ' · เข้าห้องได้ 10 นาทีก่อนเวลานัด'; act = c.tour ? '' : '<button class="btn ghost small" data-fa="cCancel" data-c="' + id + '">ยกเลิกนัด</button>'; }
        else {
          head = { declined: (mine ? esc(o.n) + ' ปฏิเสธคำท้า' : 'คุณปฏิเสธคำท้าของ ' + esc(o.n)), cancelled: 'ยกเลิกนัดกับ ' + esc(o.n) + ' แล้ว', done: 'แข่งกับ ' + esc(o.n) + ' แล้ว', expired: 'คำท้ากับ ' + esc(o.n) + ' หมดเวลา' }[st] || esc(o.n);
          act = '<button class="btn ghost small" data-fa="cHide" data-c="' + id + '">ซ่อน</button>';
        }
        return '<li class="st-' + st + '">' + miniAv(o.pid, SO.info[o.pid]) + '<span class="fr-nm"><b>' + head + '</b><small>' + sub + '</small></span><span class="fr-act">' + act + '</span></li>';
      }).join('') + '</ul>';
    }
    var fr = Object.keys(SO.friends).sort(function (a, b) {
      var oa = onlineText(a).on, ob = onlineText(b).on;
      if (oa !== ob) return oa ? -1 : 1;
      return ((SO.info[b] || {}).xp || 0) - ((SO.info[a] || {}).xp || 0);
    });
    h += '<h4>เพื่อน (' + fr.length + ')</h4>';
    h += fr.length ? '<ul class="fr-list">' + fr.map(function (pid) {
      var x = SO.info[pid] || {}, on = onlineText(pid), L = A.levelOf(x.xp || 0);
      return '<li data-p="' + esc(pid) + '">' + miniAv(pid, x) + '<span class="fr-nm"><b>' + esc(x.n || '…') + ' <span class="lvb ' + lvTier(L) + '">Lv ' + L + '</span></b>' +
        '<small class="' + (on.on ? 'on' : 'off') + '"><i class="odot"></i>' + esc(on.text) + '</small></span>' +
        '<span class="fr-act"><button class="btn primary small" data-fa="chal" data-p="' + esc(pid) + '">⚔️ ท้าแข่ง</button><button class="btn ghost small" data-fa="unfriend" data-p="' + esc(pid) + '" title="ลบเพื่อน">✕</button></span></li>';
    }).join('') + '</ul>' : '<p class="hint">ยังไม่มีเพื่อน · ค้นหาด้วยชื่อผู้ใช้ด้านบน หรือแตะชื่อในตารางอันดับแล้วกด ขอเป็นเพื่อน</p>';
    $('frBody').innerHTML = h;
    paintFriendAvatars($('frBody'));
  }

  /* ----- การกระทำ: เพื่อน ----- */
  function soRun(p, ok) {
    return p.then(function (r) { if (ok) toast(ok); return socialTick().then(function () { return r; }); })
      .catch(function (e) { toast((e && e.msg) || accErr(e), true); });
  }
  function sendReq(pid, name) {
    if (!ME || pid === ME.pid) return Promise.resolve();
    if (SO.inReq[pid]) return acceptReq(pid);
    return soRun(DB.set('amath/freq/' + pid + '/' + ME.pid, { n: ME.name, at: DB.ts() }), 'ส่งคำขอเป็นเพื่อนถึง ' + (name || '') + ' แล้ว');
  }
  function cancelReq(pid) { return soRun(DB.set('amath/freq/' + pid + '/' + ME.pid, null), 'ยกเลิกคำขอแล้ว'); }
  function acceptReq(pid) {
    var o = {}; o['amath/friends/' + ME.pid + '/' + pid] = true; o['amath/friends/' + pid + '/' + ME.pid] = true; o['amath/freq/' + ME.pid + '/' + pid] = null;
    var n = SO.inReq[pid] && SO.inReq[pid].n;
    return soRun(DB.update(o), 'เป็นเพื่อนกับ ' + (n || '') + ' แล้ว').then(function () { return loadFriendInfo(); }).then(paintSocial);
  }
  function declineReq(pid) { return soRun(DB.set('amath/freq/' + ME.pid + '/' + pid, null), 'ปฏิเสธคำขอแล้ว'); }
  function unfriend(pid) {
    var n = (SO.info[pid] || {}).n || 'เพื่อนคนนี้';
    confirmBox('ลบเพื่อน?', 'ลบ ' + n + ' ออกจากรายชื่อเพื่อน (ขอเป็นเพื่อนใหม่ได้ภายหลัง)', function () {
      var o = {}; o['amath/friends/' + ME.pid + '/' + pid] = null; o['amath/friends/' + pid + '/' + ME.pid] = null;
      soRun(DB.update(o), 'ลบเพื่อนแล้ว');
    });
  }

  /* ----- ท้าแข่ง ----- */
  function pad2(n) { return ('0' + n).slice(-2); }
  function openChal(pid) {
    var x = SO.info[pid] || {};
    if (!SO.friends[pid]) { toast('ท้าแข่งได้เฉพาะเพื่อน', true); return; }
    S.chalTo = { pid: pid, n: x.n || '' };
    var d = new Date(Date.now() + 30 * 60000); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    $('chName').textContent = x.n || '';
    $('chDate').value = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    $('chTime').value = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    $('chLevel').value = lvOf(localStorage.getItem('amath_glv')); $('chMode').value = 'turn'; $('chTurn').value = '180'; $('chTotal').value = defMin($('chLevel').value); S.chLv = $('chLevel').value; $('chOver').value = 'penalty';
    $('chTurnWrap').classList.remove('hidden'); $('chTotalWrap').classList.add('hidden');
    $('chMsg').textContent = '';
    modal('mdChal', true);
  }
  function sendChal() {
    var t = S.chalTo; if (!t || !ME) return;
    var dv = $('chDate').value, tv = $('chTime').value;
    if (!dv || !tv) { $('chMsg').textContent = 'กรุณาเลือกวันและเวลานัด'; return; }
    var p = dv.split('-'), q = tv.split(':'), at = new Date(+p[0], +p[1] - 1, +p[2], +q[0], +q[1]).getTime();
    if (!(at > 0)) { $('chMsg').textContent = 'วันหรือเวลาไม่ถูกต้อง'; return; }
    if (at < Date.now() - 5 * 60000) { $('chMsg').textContent = 'เวลานัดผ่านไปแล้ว เลือกเวลาใหม่'; return; }
    if (at > Date.now() + 30 * 86400000) { $('chMsg').textContent = 'นัดล่วงหน้าได้ไม่เกิน 30 วัน'; return; }
    var time = $('chMode').value === 'total' ? { mode: 'total', min: clampMin($('chTotal').value, $('chLevel').value), over: $('chOver').value === 'skip' ? 'skip' : 'penalty' } : { mode: 'turn', sec: +$('chTurn').value || 180 };
    var id = 'c' + Date.now().toString(36) + rnd(4, 'abcdefghijkmnpqrstuvwxyz23456789'), o = {};
    o['amath/chal/' + id] = { from: ME.pid, to: t.pid, fn: ME.name, tn: t.n, at: at, st: 'pending', time: time, lv: lvOf($('chLevel').value) };
    o['amath/mychal/' + ME.pid + '/' + id] = true; o['amath/mychal/' + t.pid + '/' + id] = true;
    $('chGo').disabled = true;
    soRun(DB.update(o), 'ส่งคำท้าถึง ' + t.n + ' แล้ว').then(function () { $('chGo').disabled = false; modal('mdChal', false); });
  }
  function setChal(id, st, msg) {
    var c = SO.chals[id]; if (!c) return;
    if (st === 'accepted' && chalState(c) === 'expired') { toast('คำท้านี้หมดเวลาแล้ว', true); return; }
    soRun(DB.set('amath/chal/' + id + '/st', st), msg);
  }
  function hideChal(id) { soRun(DB.set('amath/mychal/' + ME.pid + '/' + id, null)); }
  function pickCode(tries) {
    tries = tries || 0;
    if (tries > 10) return Promise.reject({ msg: 'หารหัสห้องว่างไม่ได้ ลองใหม่อีกครั้ง' });
    var code = String(1000 + Math.floor(Math.random() * 9000));
    return DB.get('amath/rooms/' + code + '/meta').then(function (m) { return m ? pickCode(tries + 1) : code; });
  }
  /* เข้าห้องแข่ง: ใครกดก่อนเป็นคนเปิดห้อง (จองรหัสห้องไว้ในคำท้า) อีกคนเข้าห้องเดิม */
  function enterChal(id) {
    if (!ME) return;
    if (S.code) { toast('ออกจากห้องปัจจุบันก่อน', true); return; }
    modal('mdFriends', false);
    S.solo = false; homeMsg('กำลังเปิดห้องแข่ง…');
    DB.get('amath/chal/' + id).then(function (c) {
      if (!c || (c.st !== 'accepted' && c.st !== 'done')) throw { msg: 'คำท้านี้ไม่ได้อยู่ในสถานะนัดแข่ง' };
      SO.chals[id] = c;
      if (c.room) { $('inCode').value = c.room; joinRoom(c.room); return; }
      if (chalState(c) !== 'due') throw { msg: 'ยังไม่ถึงเวลาเปิดห้อง (เปิดได้ 10 นาทีก่อนเวลานัด)' };
      return liveGate().then(function (ok) { if (ok) return openChalRoom(id, c); else homeMsg(''); });
    }).catch(function (e) { homeMsg(''); toast((e && e.msg) || accErr(e), true); });
  }
  function openChalRoom(id, c) {
      return pickCode().then(function (code) {
        return DB.tx('amath/chal/' + id + '/room', function (v) { return v || code; }).then(function (r) {
          var room = r.val;
          if (room !== code) { $('inCode').value = room; joinRoom(room); return; }
          var now = DB.now(), pl = {}, t = c.time || {};
          pl[S.uid] = meEntry(ME.name, now);
          var meta = { host: S.uid, status: 'lobby', createdAt: now, timeLimit: t.mode === 'turn' ? (t.sec || 180) : 180, assist: true, level: lvOf(c.lv), chal: id, chalA: c.from, chalB: c.to, chalN: c.fn + ' กับ ' + c.tn };
          if (c.tour) { meta.tour = c.tour; meta.tr = c.tr; meta.tm = c.tm; meta.chalN = 'ทัวร์นาเมนต์ รอบที่ ' + c.tr + ': ' + meta.chalN; }
          if (t.mode === 'total') { meta.timeMode = 'total'; meta.totalMin = clampMin(t.min, c.lv); meta.overMode = t.over === 'skip' ? 'skip' : 'penalty'; }
          return DB.tx('amath/rooms/' + code, function (cur) { if (cur) return; return { meta: meta, players: pl }; }).then(function (r2) {
            homeMsg('');
            if (r2.committed && r2.val && r2.val.meta && r2.val.meta.host === S.uid) { localStorage.setItem('amath_name', ME.name); enter(code); }
            else joinRoom(code);
          });
        });
      }).catch(function (e) { homeMsg(''); toast((e && e.msg) || accErr(e), true); });
  }
  /* จบเกมในห้องท้าแข่ง: บันทึกว่าแข่งแล้ว */
  function chalDone() {
    var m = S.room && S.room.meta; if (!m || !m.chal || S.watch || !ME) return;
    DB.set('amath/chal/' + m.chal + '/st', 'done').catch(function () { });
  }

  /* ----- ปุ่มบนการ์ดโปรไฟล์ผู้เล่น ----- */
  function paintUserActs(pid, x) {
    var box = $('usActs'), on = $('usOn');
    on.classList.add('hidden'); box.innerHTML = ''; S.usPid = pid; S.usName = x && x.n;
    if (!ME) { box.innerHTML = '<button class="btn ghost small" data-ua="join">สมัครสมาชิกเพื่อเพิ่มเพื่อน</button>'; return; }
    if (pid === ME.pid) return;
    box.innerHTML = '<span class="hint">กำลังโหลด…</span>';
    Promise.all([DB.get('amath/friends/' + ME.pid + '/' + pid), DB.get('amath/freq/' + ME.pid + '/' + pid), DB.get('amath/freq/' + pid + '/' + ME.pid)]).then(function (r) {
      if (S.usPid !== pid) return;
      if (r[0]) {
        SO.friends[pid] = true; if (x) SO.info[pid] = x;
        box.innerHTML = '<span class="chip ok">✓ เป็นเพื่อนกันแล้ว</span><button class="btn primary small" data-ua="chal">⚔️ ท้าแข่ง</button>';
        DB.get('amath/seen/' + pid).then(function (t) {
          SO.seen[pid] = t || 0; var o = onlineText(pid);
          on.innerHTML = '<span class="' + (o.on ? 'on' : 'off') + '"><i class="odot"></i>' + esc(o.text) + '</span>'; on.classList.remove('hidden');
        }, function () { }).then(netIdle);
      } else if (r[1]) {
        SO.inReq[pid] = r[1];
        box.innerHTML = '<button class="btn primary small" data-ua="accept">✓ ตอบรับเป็นเพื่อน</button><button class="btn ghost small" data-ua="decline">ปฏิเสธ</button>';
      } else if (r[2]) {
        box.innerHTML = '<span class="chip">ส่งคำขอแล้ว</span><button class="btn ghost small" data-ua="cancel">ยกเลิกคำขอ</button>';
      } else box.innerHTML = '<button class="btn primary small" data-ua="add">➕ ขอเป็นเพื่อน</button>';
      netIdle();
    }, function (e) { box.innerHTML = '<span class="msg">' + esc(accErr(e)) + '</span>'; });
  }
  function bindSocial() {
    $('btnFriends').onclick = openFriends;
    $('frClose').onclick = function () { modal('mdFriends', false); clearInterval(SO.frT); netIdle(); };
    $('frFind').onclick = function () {
      var n = cleanName($('frName').value);
      if (!n) { $('frMsg').textContent = 'พิมพ์ชื่อผู้ใช้ที่ต้องการค้นหา'; return; }
      $('frMsg').textContent = 'กำลังค้นหา…';
      DB.get('amath/names/' + nkey(n)).then(function (x) {
        if (!x) { $('frMsg').textContent = 'ไม่พบชื่อผู้ใช้ "' + n + '"'; return; }
        $('frMsg').textContent = ''; openUser(x.p);
      }, function (e) { $('frMsg').textContent = accErr(e); }).then(netIdle);
    };
    $('frName').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('frFind').click(); });
    $('frBody').onclick = function (e) {
      var b = e.target.closest('button'), li = e.target.closest('li[data-p]');
      if (!b) { if (li) openUser(li.dataset.p); return; }
      var en = b.dataset.enter; if (en) { enterChal(en); return; }
      var a = b.dataset.fa, p = b.dataset.p, c = b.dataset.c;
      if (a === 'accept') acceptReq(p);
      else if (a === 'decline') declineReq(p);
      else if (a === 'unfriend') unfriend(p);
      else if (a === 'chal') openChal(p);
      else if (a === 'cAccept') setChal(c, 'accepted', 'ตอบรับคำท้าแล้ว');
      else if (a === 'cDecline') setChal(c, 'declined', 'ปฏิเสธคำท้าแล้ว');
      else if (a === 'cCancel') confirmBox('ยกเลิกนัดแข่ง?', 'อีกฝ่ายจะเห็นว่าคำท้านี้ถูกยกเลิก', function () { setChal(c, 'cancelled', 'ยกเลิกแล้ว'); });
      else if (a === 'cHide') hideChal(c);
    };
    $('chalBanner').onclick = function (e) { var b = e.target.closest('[data-enter]'); if (b) enterChal(b.dataset.enter); };
    $('chLevel').onchange = function () { swapDefMin($('chTotal'), S.chLv, $('chLevel').value); S.chLv = $('chLevel').value; };
    $('chMode').onchange = function () { var t = $('chMode').value === 'total'; $('chTurnWrap').classList.toggle('hidden', t); $('chTotalWrap').classList.toggle('hidden', !t); };
    $('chGo').onclick = sendChal;
    $('chCancel').onclick = function () { modal('mdChal', false); };
    $('usActs').onclick = function (e) {
      var b = e.target.closest('[data-ua]'); if (!b) return;
      var a = b.dataset.ua, pid = S.usPid, done = function () { if (S.usPid === pid) paintUserActs(pid, SO.info[pid] || { n: S.usName }); };
      if (a === 'join') { modal('mdUser', false); modal('mdRank', false); if (!S.code) openAuth('signup'); else toast('กลับหน้าแรกแล้วกด สมัครสมาชิก', true); }
      else if (a === 'add') sendReq(pid, S.usName).then(done);
      else if (a === 'cancel') cancelReq(pid).then(done);
      else if (a === 'accept') acceptReq(pid).then(done);
      else if (a === 'decline') declineReq(pid).then(done);
      else if (a === 'chal') { modal('mdUser', false); if (!SO.info[pid]) SO.info[pid] = { n: S.usName }; openChal(pid); }
    };
    /* แตะชื่อสมาชิกในห้องรอ / ระหว่างเกม เพื่อดูโปรไฟล์และขอเป็นเพื่อน */
    ['lbPlayers', 'gPlayers'].forEach(function (id) {
      $(id).addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        var el = e.target.closest('[data-u]'); if (!el || !S.room || !S.room.players) return;
        var p = S.room.players[el.dataset.u]; if (p && p.pid) openUser(p.pid);
      });
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && ME) socialTick(); });
  }

  /* ---------------- กติกา ---------------- */
  /* ระดับ A-MATH ของห้อง/เกม: primary = ประถมศึกษา (70 ตัว) · secondary = มัธยมศึกษา (100 ตัว) */
  function lvOf(x) { return x === 'primary' ? 'primary' : 'secondary'; }
  function lvText(x, long) { var p = lvOf(x) === 'primary'; return (p ? 'ประถมศึกษา' : 'มัธยมศึกษา') + (long ? (p ? ' (เบี้ย 70 ตัว)' : ' (เบี้ย 100 ตัว)') : ''); }
  function curLevel() { var g = S.room && S.room.game; return lvOf((g && g.level) || (S.room && S.room.meta && S.room.meta.level)); }
  function buildRulesTable(level) {
    level = lvOf(level);
    Array.prototype.forEach.call($('rlTabs').children, function (b) { b.classList.toggle('on', b.dataset.lv === level); });
    $('rlNote').textContent = level === 'primary'
      ? 'รุ่นประถมศึกษา: ไม่มีเลข 17 18 19 และไม่มีเบี้ย × ÷ แยก (มีแต่ ×/÷) เบี้ยว่างแทนได้เฉพาะ 0–16, 20 และเครื่องหมาย'
      : 'รุ่นมัธยมศึกษา: เลข 0–20 ครบ เบี้ยว่างแทนได้ทุกตัว 0–20 และเครื่องหมาย';
    var t = A.tilesetOf(level), h = '<tr><td>เบี้ย</td><td>จำนวน</td><td>คะแนน</td><td>เบี้ย</td><td>จำนวน</td><td>คะแนน</td><td>เบี้ย</td><td>จำนวน</td><td>คะแนน</td></tr>';
    for (var i = 0; i < t.length; i += 3) {
      h += '<tr>';
      for (var j = i; j < i + 3; j++) {
        if (t[j]) h += '<td class="k">' + (t[j][0] === '?' ? 'ว่าง' : esc(A.label(t[j][0]))) + '</td><td>' + t[j][1] + '</td><td>' + t[j][2] + '</td>';
        else h += '<td></td><td></td><td></td>';
      }
      h += '</tr>';
    }
    $('rulesTiles').innerHTML = h;
  }
  function openRules() { buildRulesTable(S.room ? curLevel() : 'secondary'); modal('mdRules', true); }

  /* ---------------- ผูกปุ่ม ---------------- */
  function bind() {
    $('btnCreate').onclick = createRoom;
    $('btnJoin').onclick = function () { joinRoom($('inCode').value); };
    $('btnWatch').onclick = function () { localStorage.setItem('amath_name', myName()); watchRoom($('inCode').value); };
    $('btnShare').onclick = shareRoom;
    $('btnCopyLink').onclick = function () { copyLink(joinLink(S.code), 'คัดลอกลิงก์เชิญแล้ว ส่งให้เพื่อนได้เลย'); };
    $('btnCopy').onclick = function () {
      var c = S.code || '';
      try { navigator.clipboard.writeText(c).then(function () { toast('คัดลอกรหัสห้อง ' + c + ' แล้ว'); }, function () { toast('รหัสห้อง ' + c); }); } catch (e) { toast('รหัสห้อง ' + c); }
    };
    $('inName').addEventListener('input', function () { if (!ME) $('meAvatar').textContent = initial(myName() || '?'); });
    bindAccount(); bindSocial(); bindReplay(); bindTour(); bindReact(); bindReviews();
    /* ยกเลิกโจทย์ประจำวันแล้ว: ล้างข้อมูลโจทย์ที่เคยเก็บไว้ในเครื่อง */
    try { Object.keys(localStorage).forEach(function (k) { if (/^amath_(dpz|ddone|daily)_/.test(k)) localStorage.removeItem(k); }); } catch (e) { }
    $('inCode').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 4); });
    document.addEventListener('pointerdown', function (e) {
      var b = e.target.closest('.btn, .action-card'); if (!b || b.disabled) return;
      var r = b.getBoundingClientRect(), d = Math.max(r.width, r.height), sp = document.createElement('span');
      sp.className = 'rip'; sp.style.width = sp.style.height = d + 'px';
      sp.style.left = (e.clientX - r.left - d / 2) + 'px'; sp.style.top = (e.clientY - r.top - d / 2) + 'px';
      b.appendChild(sp); setTimeout(function () { sp.remove(); }, 600);
    });
    $('inCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') joinRoom($('inCode').value); });
    $('btnRulesHome').onclick = openRules;
    $('rlTabs').onclick = function (e) { var b = e.target.closest('[data-lv]'); if (b) buildRulesTable(b.dataset.lv); };
    $('lbLevel').onchange = function () {
      var v = lvOf($('lbLevel').value);
      txOn(rootP() + S.code, function (cur) {
        var old = lvOf(cur.meta.level);
        if (!cur.meta.totalMin || +cur.meta.totalMin === defMin(old)) cur.meta.totalMin = defMin(v);
        cur.meta.level = v; return cur;
      });
    };
    $('bsGameLv').onchange = function () { swapDefMin($('bsTotal'), S.bsLv, $('bsGameLv').value); S.bsLv = $('bsGameLv').value; };
    $('rlClose').onclick = function () { modal('mdRules', false); };
    $('lbTime').onchange = setTime;
    $('btnStart').onclick = startGame;
    /* ปีลิขสิทธิ์ (พ.ศ.) ที่ส่วนท้ายหน้าแรก */
    $('footYear').textContent = new Date().getFullYear() + 543;
    $('btnBot').onclick = openSolo;
    $('inName').addEventListener('input', function () { $('inName').classList.remove('need'); });
    $('bsStart').onclick = startSolo;
    $('bsCancel').onclick = function () { modal('mdBot', false); };
    var lvHint = { easy: 'ลงสมการสั้น ๆ เหมาะกับคนเพิ่งหัดเล่น', medium: 'เลือกสมการที่ได้คะแนนดีพอสมควร', hard: 'หาทางที่ได้คะแนนสูงสุด ใช้ช่องพิเศษและทำบิงโกเก่ง' };
    $('bsLevel').onchange = function () { $('bsHint').textContent = lvHint[$('bsLevel').value]; };
    $('bsLevel').onchange();
    $('btnAddBot').onclick = addBot;
    $('lbPlayers').addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (b) removeBot(b.dataset.rm); });
    $('btnLeave').onclick = function () { if (S.org) closeOrgRoom(); else if (S.watch) goHome(true); else leaveLobby(); };
    $('btnOrg').onclick = createOrgRoom;
    $('opShow').onchange = function () { S.orgShow = $('opShow').checked; var g = game(); if (g) renderOrgRacks(g); };
    $('lbTimeMode').onchange = function () { setTimeMeta('timeMode', $('lbTimeMode').value); };
    $('lbTotal').onchange = function () { var v = clampMin($('lbTotal').value, $('lbLevel').value); $('lbTotal').value = v; setTimeMeta('totalMin', v); };
    $('lbOver').onchange = function () { setTimeMeta('overMode', $('lbOver').value); };
    $('bsTimeMode').onchange = function () { var t = $('bsTimeMode').value === 'total'; $('bsTurnWrap').classList.toggle('hidden', t); $('bsTotalWrap').classList.toggle('hidden', !t); };
    $('bsTotal').onchange = function () { $('bsTotal').value = clampMin($('bsTotal').value, $('bsGameLv').value); };
    bindChat();
    bindDrag();
    $('rack').addEventListener('click', function (e) { if (S.suppressClick) return; var t = e.target.closest('.rtile'); if (t && !t.classList.contains('used')) onRackTap(+t.dataset.i); });
    $('btnPause').onclick = function () { setPause(true); };
    $('btnResume').onclick = function () { setPause(false); };
    $('btnSubmit').onclick = submit;
    $('btnRecall').onclick = function () { if (S.pending.length) SFX.play('lift'); S.pending = []; renderGame(); };
    $('btnShuffle').onclick = function () { for (var i = S.view.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = S.view[i]; S.view[i] = S.view[j]; S.view[j] = t; } renderGame(); };
    $('btnExchange').onclick = startExchange;
    $('btnExOk').onclick = confirmExchange;
    $('btnExCancel').onclick = function () { S.exMode = false; S.exSel = {}; renderGame(); };
    $('btnPass').onclick = doPass;
    $('btnView').onclick = function () { setView(viewPref() === '3d' ? '2d' : '3d'); };
    document.querySelectorAll('#mnView [data-view]').forEach(function (b) { b.onclick = function () { setView(b.dataset.view); }; });
    $('btnZoom').onclick = function () { if (S.use3D) window.AMATH3D.setZoom(!window.AMATH3D.isZoomed()); else S.zoom = !S.zoom; sizeBoard(); };
    $('btnSound').textContent = SFX.muted() ? '🔇' : '🔊';
    $('btnSound').onclick = function () { $('btnSound').textContent = SFX.toggle() ? '🔇' : '🔊'; SFX.play('pick'); };
    document.addEventListener('pointerdown', function () { SFX.unlock(); }, { once: true });
    $('pkOpts').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; modal('mdPick', false); var cb = pkCb; pkCb = null; if (cb) cb(b.dataset.f); });
    $('pkCancel').onclick = function () { pkCb = null; modal('mdPick', false); };
    $('cfOk').onclick = function () { modal('mdConfirm', false); var cb = cfCb; cfCb = null; if (cb) cb(); };
    $('cfCancel').onclick = function () { cfCb = null; modal('mdConfirm', false); };
    $('btnMenu').onclick = function () { var gR = game(); $('mnResign').classList.toggle('hidden', !canResign(gR)); $('mnHint').textContent = S.org ? 'ออกจากหน้านี้แล้วกลับมาคุมเกมต่อได้ โดยกรอกรหัสห้องเดิมแล้วกด 👁 เข้าชม (เกมยังดำเนินต่อ)' : S.watch ? 'ออกจากการชมแล้วกลับมาชมต่อได้ด้วยรหัสห้องเดิม' : S.solo ? 'ถ้ากลับหน้าแรก เกมกับบอทนี้จะจบลง' : 'ถ้าออกจากเกม ต้องกลับมาด้วยรหัสห้องเดิมภายใน 5 นาที ไม่อย่างนั้นจะถือว่าแพ้'; modal('mdMenu', true); };
    $('mnClose').onclick = function () { modal('mdMenu', false); };
    $('mnResign').onclick = function () { modal('mdMenu', false); askResign(); };
    $('mnRules').onclick = function () { modal('mdMenu', false); openRules(); };
    $('mnLog').onclick = function () { modal('mdMenu', false); modal('mdLog', true); };
    $('lgClose').onclick = function () { modal('mdLog', false); };
    $('mnHome').onclick = function () { if (S.solo) { goHome(true); return; } var c = S.code, w = S.watch; goHome(w); if (c) $('inCode').value = c; };
    $('enHome').onclick = function () { goHome(true); };
    $('enBoard').onclick = function () { modal('mdEnd', false); if (S.use3D) window.AMATH3D.clearPodium(); };
    $('mnQuality').onchange = function () { localStorage.setItem('amath_quality', $('mnQuality').value); if (S.use3D) window.AMATH3D.setQuality($('mnQuality').value); showQuality(); };
    $('lbTeam').onchange = function () { setTeamMode($('lbTeam').checked); };
    $('lbPlayers').addEventListener('click', function (e) { var b = e.target.closest('[data-tm]'); if (b && S.room && S.room.meta.status === 'lobby') pickTeam(b.dataset.tmu, b.dataset.tm); });
    $('lbAssist').onchange = function () { var v = $('lbAssist').checked; txOn(rootP() + S.code, function (cur) { cur.meta.assist = v; return cur; }); };
    window.addEventListener('resize', function () { if (S.built) sizeBoard(); });
    setInterval(tick, 500);
  }

  /* ---------------- ติดตั้งเป็นแอป (PWA) และใช้งานตอนไม่มีอินเทอร์เน็ต ---------------- */
  var installEvt = null;
  function isStandalone() { try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } }
  function paintInstall() { $('btnInstall').classList.toggle('hidden', isStandalone()); }
  function installSteps() {
    var ua = navigator.userAgent || '', ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1), android = /android/i.test(ua);
    var st = ios ? ['เปิดเว็บนี้ด้วย Safari', 'แตะปุ่ม แชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ที่แถบด้านล่างหรือด้านบน', 'เลื่อนลงแล้วแตะ "เพิ่มไปยังหน้าจอโฮม" (Add to Home Screen)', 'แตะ "เพิ่ม" แล้วเปิด A-MATH จากไอคอนบนหน้าจอ']
      : android ? ['เปิดเว็บนี้ด้วย Chrome', 'แตะเมนู ⋮ มุมขวาบน', 'แตะ "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"', 'แตะ "ติดตั้ง" แล้วเปิด A-MATH จากไอคอนบนหน้าจอ']
      : ['เปิดเว็บนี้ด้วย Chrome หรือ Microsoft Edge', 'คลิกไอคอนติดตั้ง (จอที่มีลูกศรชี้ลง) ท้ายช่องที่อยู่เว็บ หรือเมนู ⋮ → "ติดตั้ง A-MATH"', 'คลิก "ติดตั้ง" แล้วเปิดจากไอคอนบนเดสก์ท็อปหรือเมนู Start'];
    $('inSteps').innerHTML = st.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
  }
  function bindInstall() {
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; paintInstall(); });
    window.addEventListener('appinstalled', function () { installEvt = null; paintInstall(); toast('ติดตั้ง A-MATH ลงเครื่องแล้ว'); });
    $('btnInstall').onclick = function () {
      if (installEvt) {
        var ev = installEvt; installEvt = null;
        ev.prompt(); (ev.userChoice || Promise.resolve()).then(function () { paintInstall(); });
        return;
      }
      installSteps(); modal('mdInstall', true);
    };
    $('inClose').onclick = function () { modal('mdInstall', false); };
    paintInstall();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('sw', e); });
    }
    /* ไม่มีอินเทอร์เน็ต: บอกให้รู้ว่ายังเล่นกับบอทได้ */
    function net() {
      if (DB.local) return;
      var off = navigator.onLine === false;
      $('modeBadge').textContent = '📴 ไม่มีอินเทอร์เน็ต · เล่นกับบอทได้ (ห้องออนไลน์ ตารางอันดับ และเพื่อน ใช้ได้เมื่อมีเน็ต)';
      $('modeBadge').classList.toggle('hidden', !off);
      if (off) homeMsg('');
    }
    window.addEventListener('online', net); window.addEventListener('offline', net); net();
  }

  /* ---------------- เริ่มต้น ---------------- */
  function init() {
    bind(); buildRulesTable(); applyOpts(null); bindInstall();
    /* เลือกแบบ 2 มิติไว้: ไม่ต้องโหลดไฟล์ 3 มิติ (เครื่องเบาลง) · โหลดเมื่อสลับกลับเป็น 3 มิติ */
    updLoad(); if (viewPref() === '3d') load3D();
    paintView();
    $('inName').value = localStorage.getItem('amath_name') || '';
    $('meAvatar').textContent = initial(myName() || '?');
    showStats();
    if (DB.local) { $('modeBadge').textContent = 'โหมดทดลองในเครื่อง (ยังไม่ได้ใส่ค่าเชื่อมต่อ Firebase)'; $('modeBadge').classList.remove('hidden'); }
    show('scrHome');
    homeMsg(navigator.onLine === false && !DB.local ? '' : 'กำลังเชื่อมต่อ…');
    DB.ready().then(function (uid) {
      S.uid = uid; homeMsg('');
      return accBoot();
    }).then(function () {
      if (!localStorage.getItem('amath_room') && !/[?&](org|watch)=/.test(location.search)) loadTop10(true); else loadTop3();
      var qs = new URLSearchParams(location.search), qo = qs.get('org'), qw = qs.get('watch');
      loadAccess().then(function () { if (!S.code) DB.sleepSoon(function () { return !S.code; }); });
      /* ลิงก์จากหน้าผู้ดูแล: index.html?org=รหัส (คุมเกม) หรือ ?watch=รหัส (เข้าชม) — แต่ละแท็บจำห้องของตัวเอง */
      if (/^\d{4}$/.test(qo || qw || '')) { S.solo = false; watchRoom(qo || qw, false); return; }
      var qj = qs.get('join');
      if (/^\d{4}$/.test(qj || '') && qj !== localStorage.getItem('amath_room') && openJoinLink(qj)) return;
      if (qj) { try { history.replaceState(null, '', location.pathname); } catch (e) { } }
      var last = localStorage.getItem('amath_room');
      if (last) {
        S.solo = localStorage.getItem('amath_solo') === '1';
        if (!S.solo) $('inCode').value = last;
        if (localStorage.getItem('amath_watch') === '1') watchRoom(last, true); else joinRoom(last, true);
      }
    }).catch(function (e) {
      homeMsg('เชื่อมต่อ Firebase ไม่ได้: ' + (e && e.message || e) + ' (ตรวจว่าเปิดการเข้าสู่ระบบแบบ Anonymous แล้ว)');
    });
  }
  init();
})();
