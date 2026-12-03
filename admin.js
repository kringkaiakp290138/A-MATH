/* A-MATH หน้าผู้ดูแล (ครู)
   - เข้าสู่ระบบด้วยอีเมล/รหัสผ่าน (บัญชีที่สร้างใน Firebase › Authentication)
   - ผู้ดูแลคนแรก: กด "ตั้งบัญชีนี้เป็นผู้ดูแล" ได้ครั้งเดียว (กฎฐานข้อมูลล็อกไว้หลังจากนั้น)
   - เปิด/ปิดให้นักเรียนสร้างห้องเอง, สร้างห้องผู้คุมเกม, ดู/ลบห้อง, ดูการใช้งานโดยประมาณ */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.AKP_FIREBASE_CONFIG || {};
  var useFb = !!(cfg.apiKey && cfg.databaseURL && window.firebase && firebase.database && firebase.auth);
  var ROOMS = 'amath/rooms/', DAY = 24 * 3600 * 1000;
  var me = null, rooms = {}, toastT = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m, err) {
    var t = $('toast'); t.textContent = m; t.classList.toggle('err', !!err); t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.add('hidden'); }, err ? 4200 : 3000);
  }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }

  /* ---------------- ฐานข้อมูล ---------------- */
  function fbDB() {
    firebase.initializeApp(cfg);
    var db = firebase.database(), auth = firebase.auth();
    return {
      local: false,
      onUser: function (cb) { auth.onAuthStateChanged(function (u) { cb(u && !u.isAnonymous ? { uid: u.uid, email: u.email || '' } : null); }); },
      login: function (email, pw) { return auth.signInWithEmailAndPassword(email, pw); },
      logout: function () { return auth.signOut(); },
      get: function (p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); },
      set: function (p, v) { return db.ref(p).set(v); },
      update: function (o) { return db.ref().update(o); },
      tx: function (p, fn) { return db.ref(p).transaction(fn, null, false).then(function (r) { return { committed: r.committed, val: r.snapshot.val() }; }); },
      watch: function (p, cb) { var ref = db.ref(p), f = function (s) { cb(s.val()); }; ref.on('value', f); return function () { ref.off('value', f); }; },
      now: function () { return Date.now(); }
    };
  }
  /* โหมดทดลองในเครื่อง (ยังไม่ได้ใส่ค่าเชื่อมต่อ Firebase): ใช้ข้อมูลชุดเดียวกับหน้าเกม */
  function localDB() {
    var KEY = 'amath_local_db', ch = null, cb = null;
    try { if ('BroadcastChannel' in window) ch = new BroadcastChannel('amath_local'); } catch (e) { }
    function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
    function parts(p) { return String(p).split('/').filter(Boolean); }
    function getAt(t, p) { var o = t; parts(p).forEach(function (k) { o = o == null ? null : o[k]; }); return o === undefined ? null : o; }
    function setAt(t, p, v) {
      var ps = parts(p), o = t;
      for (var i = 0; i < ps.length - 1; i++) { if (o[ps[i]] == null || typeof o[ps[i]] !== 'object') { if (v === null || v === undefined) return; o[ps[i]] = {}; } o = o[ps[i]]; }
      if (v === null || v === undefined) delete o[ps[ps.length - 1]]; else o[ps[ps.length - 1]] = JSON.parse(JSON.stringify(v));
    }
    function save(t) { localStorage.setItem(KEY, JSON.stringify(t)); if (ch) ch.postMessage(1); }
    return {
      local: true,
      onUser: function (f) { cb = f; var u = null; try { u = JSON.parse(localStorage.getItem('amath_admin_local')); } catch (e) { } use(u); },
      login: function (email, pw) {
        if (!email || !pw) return Promise.reject(new Error('กรอกอีเมลและรหัสผ่าน'));
        var u = { uid: 'Ladmin' + email.replace(/[^a-z0-9]/gi, '').slice(0, 8), email: email };
        localStorage.setItem('amath_admin_local', JSON.stringify(u)); use(u); return Promise.resolve();
      },
      logout: function () { localStorage.removeItem('amath_admin_local'); use(null); return Promise.resolve(); },
      get: function (p) { return Promise.resolve(getAt(load(), p)); },
      set: function (p, v) { var t = load(); setAt(t, p, v); save(t); return Promise.resolve(); },
      update: function (o) { var t = load(); Object.keys(o).forEach(function (p) { setAt(t, p, o[p]); }); save(t); return Promise.resolve(); },
      tx: function (p, fn) { var t = load(), cur = getAt(t, p), r = fn(cur); if (r === undefined) return Promise.resolve({ committed: false, val: cur }); setAt(t, p, r); save(t); return Promise.resolve({ committed: true, val: getAt(t, p) }); },
      watch: function (p, cb) {
        var last = null, f = function () { var v = getAt(load(), p), j = JSON.stringify(v); if (j !== last) { last = j; cb(v); } };
        window.addEventListener('storage', f); var bc = null;
        try { if ('BroadcastChannel' in window) { bc = new BroadcastChannel('amath_local'); bc.onmessage = f; } } catch (e) { }
        f(); return function () { window.removeEventListener('storage', f); if (bc) bc.close(); };
      },
      now: function () { return Date.now(); }
    };
    /* หน้าเกมในโหมดนี้ใช้รหัสผู้ใช้ประจำแท็บ: ส่งต่อให้แท็บที่เปิดจากหน้านี้เป็นคนเดียวกัน */
    function use(u) { if (u) sessionStorage.setItem('amath_local_uid', u.uid); if (cb) cb(u); }
  }
  var DB = useFb ? fbDB() : localDB();

  /* ---------------- เข้าสู่ระบบ / สิทธิ์ ---------------- */
  function onUser(u) {
    me = u;
    show('admUser', !!u); show('admLogout', !!u);
    if (u) $('admUser').textContent = '👤 ' + (u.email || u.uid);
    if (!u) { show('admLogin', true); show('admClaim', false); show('admMain', false); return; }
    show('admLogin', false);
    Promise.all([DB.get('amath/admins/' + u.uid), DB.get('amath/admins')]).then(function (r) {
      if (r[0]) { show('admClaim', false); show('admMain', true); startMain(); return; }
      show('admMain', false); show('admClaim', true);
      var none = !r[1];
      $('clTitle').textContent = none ? 'ตั้งผู้ดูแลระบบ' : 'บัญชีนี้ยังไม่ใช่ผู้ดูแล';
      $('clText').textContent = none
        ? 'ยังไม่มีผู้ดูแลในระบบ กดปุ่มด้านล่างเพื่อตั้งบัญชีนี้ (' + (u.email || u.uid) + ') เป็นผู้ดูแล ทำได้ครั้งเดียว หลังจากนั้นระบบจะล็อกไว้'
        : 'มีผู้ดูแลอยู่แล้ว ถ้าต้องการเพิ่มครูอีกคน ให้ผู้ดูแลเดิมเพิ่มรหัสผู้ใช้นี้: ' + u.uid;
      show('clGo', none);
    }).catch(function (e) { $('clMsg').textContent = 'อ่านข้อมูลไม่ได้: ' + (e.message || e) + ' (ตรวจว่า Publish กฎฐานข้อมูลชุดใหม่แล้ว)'; show('admClaim', true); show('clGo', false); });
  }
  function claim() {
    $('clGo').disabled = true;
    DB.set('amath/admins/' + me.uid, { email: me.email || '', ts: DB.now() }).then(function () { toast('ตั้งเป็นผู้ดูแลแล้ว'); onUser(me); })
      .catch(function (e) { $('clMsg').textContent = 'ตั้งไม่สำเร็จ: ' + (e.message || e); })
      .then(function () { $('clGo').disabled = false; });
  }
  function login() {
    $('lgMsg').textContent = ''; $('lgGo').disabled = true;
    DB.login($('lgEmail').value.trim(), $('lgPass').value).catch(function (e) {
      var c = e && e.code || '';
      $('lgMsg').textContent = /wrong-password|invalid-credential|user-not-found|invalid-login/.test(c) ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
        : /operation-not-allowed/.test(c) ? 'ยังไม่ได้เปิดการเข้าสู่ระบบแบบ Email/Password ใน Firebase'
        : /too-many-requests/.test(c) ? 'ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่' : 'เข้าสู่ระบบไม่สำเร็จ: ' + (e.message || e);
    }).then(function () { $('lgGo').disabled = false; });
  }

  /* ---------------- แดชบอร์ด ---------------- */
  var started = false;
  function startMain() {
    $('mkName').value = $('mkName').value || localStorage.getItem('amath_name') || '';
    loadConfig(); refresh(); loadLive(); loadMembers().then(loadAdmReviews); loadTours(); setTimeout(function () { cleanOld(false); }, 1500);
    if (!started) { started = true; setInterval(function () { if (!$('admMain').classList.contains('hidden') && !document.hidden) { refresh(); loadLive(); } }, 20000); }
  }
  function loadConfig() {
    DB.get('amath/config').then(function (c) {
      var on = !!(c && c.allowCreate);
      if (!c && DB.local) on = true;
      $('cfAllow').checked = on; cfText(on);
      $('lmMax').value = clampLive(c && c.maxLive);
      OPTS.roles = (c && c.roles) || JSON.parse(JSON.stringify(DEF_OPTS.roles));
      OPTS.statuses = (c && c.statuses) || JSON.parse(JSON.stringify(DEF_OPTS.statuses));
      OPTS.classes = (c && c.classes) || {};
      renderOpts();
    });
  }
  /* ----- จำกัดผู้เล่นออนไลน์ ----- */
  function clampLive(v) { v = Math.round(+v || 85); return Math.max(10, Math.min(100, v)); }
  function loadLive() { return DB.get('amath/live').then(function (v) { $('lmNow').textContent = Object.keys(v || {}).length; }, function () { }); }
  function saveLive() {
    var v = Math.round(+$('lmMax').value);
    if (!(v >= 10 && v <= 100)) { toast('กรอกจำนวน 10–100 คน', true); return; }
    DB.set('amath/config/maxLive', v).then(function () { toast('ตั้งจำกัดผู้เล่นออนไลน์ ' + v + ' คนแล้ว'); }, function (e) { toast('บันทึกไม่สำเร็จ: ' + (e.message || e), true); });
  }
  /* ----- ตัวเลือกตำแหน่ง / สถานภาพ ในโปรไฟล์สมาชิก ----- */
  var DEF_OPTS = {
    roles: { teacher: { label: 'ครู', o: 1 }, student: { label: 'นักเรียน/นักศึกษา', o: 2 }, general: { label: 'บุคคลทั่วไป', o: 3 } },
    statuses: { single: { label: 'โสด', o: 1 }, married: { label: 'แต่งงานแล้ว', o: 2 } }
  };
  var OPTS = { roles: null, statuses: null, classes: null };
  function optKeys(o) { return Object.keys(o || {}).sort(function (a, b) { return (o[a].o || 0) - (o[b].o || 0); }); }
  function renderOpts() {
    [['roles', 'opRoles'], ['statuses', 'opSts'], ['classes', 'opCls']].forEach(function (x) {
      var o = OPTS[x[0]] || {};
      $(x[1]).innerHTML = optKeys(o).map(function (k) { return '<span class="op-chip">' + esc(o[k].label) + '<button type="button" data-kind="' + x[0] + '" data-k="' + esc(k) + '" title="ลบ">✕</button></span>'; }).join('') ||
        '<span class="hint">ยังไม่มีตัวเลือก</span>';
    });
  }
  function saveOpts(kind, next, msg) {
    return DB.set('amath/config/' + kind, next).then(function () { OPTS[kind] = next; renderOpts(); toast(msg); }, function (e) { toast('บันทึกไม่สำเร็จ: ' + (e.message || e), true); });
  }
  function addOpt(kind, input) {
    var label = $(input).value.trim().replace(/\s+/g, ' ');
    if (!label) { toast('พิมพ์ชื่อตัวเลือกก่อน', true); return; }
    if (label.length > 30) { toast('ยาวได้ไม่เกิน 30 ตัวอักษร', true); return; }
    var o = OPTS[kind] || {}, dup = Object.keys(o).some(function (k) { return o[k].label === label; });
    if (dup || (kind === 'statuses' && label === 'ไม่ระบุ')) { toast('มีตัวเลือกนี้อยู่แล้ว', true); return; }
    var next = JSON.parse(JSON.stringify(o)), max = 0;
    Object.keys(next).forEach(function (k) { max = Math.max(max, next[k].o || 0); });
    next['x' + Date.now().toString(36)] = { label: label, o: max + 1 };
    saveOpts(kind, next, 'เพิ่ม "' + label + '" แล้ว').then(function () { $(input).value = ''; });
  }
  function delOpt(kind, key, btn) {
    var o = OPTS[kind] || {};
    if (kind === 'roles' && Object.keys(o).length <= 1) { toast('ต้องมีตำแหน่งอย่างน้อย 1 ตัวเลือก', true); return; }
    armOrRun(btn, '✕', function () {
      var next = JSON.parse(JSON.stringify(o)), label = (o[key] || {}).label; delete next[key];
      saveOpts(kind, next, 'ลบ "' + label + '" แล้ว');
    });
  }
  function cfText(on) {
    $('cfText').textContent = on
      ? 'เปิดอยู่: นักเรียนสร้างห้องเล่นกับเพื่อนเองได้ (กินการเชื่อมต่อมากขึ้น)'
      : 'ปิดอยู่: นักเรียนเข้าห้องได้เฉพาะรหัสที่ครูให้ และฝึกกับบอทได้ (เหมาะช่วงแข่งขัน)';
  }
  function setAllow() {
    var on = $('cfAllow').checked;
    DB.set('amath/config/allowCreate', on).then(function () { cfText(on); toast(on ? 'เปิดให้นักเรียนสร้างห้องแล้ว' : 'ปิดการสร้างห้องของนักเรียนแล้ว'); })
      .catch(function (e) { $('cfAllow').checked = !on; toast('บันทึกไม่สำเร็จ: ' + (e.message || e), true); });
  }
  function createRoom() {
    var name = $('mkName').value.trim().slice(0, 16);
    if (!name) { $('mkMsg').textContent = 'กรุณาพิมพ์ชื่อผู้คุมเกม'; return; }
    localStorage.setItem('amath_name', name);
    $('mkMsg').textContent = 'กำลังสร้างห้อง…'; $('mkGo').disabled = true;
    var tries = 0;
    /* เปิดแท็บไว้ก่อน (เบราว์เซอร์บางตัวบล็อกหน้าต่างที่เปิดหลังรอข้อมูล) */
    var win = window.open('', '_blank');
    (function attempt() {
      if (tries++ >= 8) { $('mkMsg').textContent = 'สร้างห้องไม่สำเร็จ ลองใหม่อีกครั้ง'; $('mkGo').disabled = false; if (win) win.close(); return; }
      var code = String(1000 + Math.floor(Math.random() * 9000)), now = DB.now();
      DB.tx(ROOMS + code, function (cur) {
        if (cur) return;
        return { meta: { host: me.uid, organizer: true, hostName: name, status: 'lobby', createdAt: now, timeLimit: 180, assist: true, timeMode: 'turn', totalMin: 22, overMode: 'penalty' } };
      }).then(function (r) {
        if (!(r.committed && r.val && r.val.meta && r.val.meta.createdAt === now)) { attempt(); return; }
        var url = 'index.html?org=' + code;
        $('mkMsg').textContent = ''; $('mkGo').disabled = false;
        $('mkCode').textContent = code; $('mkOpen').href = url; show('mkDone', true);
        if (win) win.location.href = url; else window.open(url, '_blank');
        refresh();
      }).catch(function (e) { $('mkMsg').textContent = 'สร้างห้องไม่สำเร็จ: ' + (e.message || e); $('mkGo').disabled = false; if (win) win.close(); });
    })();
  }

  /* ---------- รายการห้อง ---------- */
  function info(code, r) {
    var m = r.meta || {}, g = r.game || {}, pl = r.players || {}, pres = r.presence || {}, gone = g.gone || {};
    var over = !!g.over, st = m.status === 'lobby' ? 'lobby' : over ? 'ended' : m.status === 'playing' ? 'playing' : 'other';
    var humans = Object.keys(pl).filter(function (u) { return pl[u] && !pl[u].bot; });
    var bots = Object.keys(pl).length - humans.length;
    var online = 0;
    if (st === 'lobby' || st === 'playing') {
      humans.forEach(function (u) { if (!gone[u] && typeof pres[u] !== 'number') online++; });
      online += Object.keys(r.watchers || {}).length + (m.organizer ? 1 : 0);
    }
    return { code: code, m: m, st: st, humans: humans.map(function (u) { return pl[u].name; }), bots: bots, online: online, created: m.createdAt || 0, size: JSON.stringify(r).length };
  }
  function ago(t) {
    if (!t) return '-';
    var s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return 'เมื่อสักครู่'; if (s < 3600) return Math.floor(s / 60) + ' นาทีที่แล้ว';
    if (s < 86400) return Math.floor(s / 3600) + ' ชม.ที่แล้ว'; return Math.floor(s / 86400) + ' วันที่แล้ว';
  }
  function fmtSize(b) { return b < 1024 * 1024 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB'; }
  function refresh() {
    return DB.get('amath/rooms').then(function (v) { rooms = v || {}; renderRooms(); })
      .catch(function (e) { $('rmList').innerHTML = '<p class="msg">อ่านรายการห้องไม่ได้: ' + esc(e.message || e) + '</p>'; });
  }
  var ST = { lobby: ['ห้องรอ', 'lobby'], playing: ['กำลังแข่ง', 'live'], ended: ['จบแล้ว', 'done'], other: ['-', 'done'] };
  function renderRooms() {
    var list = Object.keys(rooms).map(function (k) { return info(k, rooms[k] || {}); });
    var rank = { playing: 0, lobby: 1, ended: 2, other: 3 };
    list.sort(function (a, b) { return rank[a.st] - rank[b.st] || b.created - a.created; });
    var live = list.filter(function (x) { return x.st === 'lobby' || x.st === 'playing'; }).length;
    var online = list.reduce(function (s, x) { return s + x.online; }, 0), size = JSON.stringify(rooms).length;
    $('stRooms').textContent = list.length; $('stLive').textContent = live; $('stEnded').textContent = list.length - live;
    $('stOnline').textContent = online + ' / 100'; $('stOnlineBar').style.width = Math.min(100, online) + '%';
    $('stOnlineBar').classList.toggle('hot', online >= 80);
    $('stSize').textContent = fmtSize(size) + ' / 1 GB'; $('stSizeBar').style.width = Math.max(0.5, Math.min(100, size / 1073741824 * 100)) + '%';
    $('rmList').innerHTML = list.length ? list.map(function (x) {
      var s = ST[x.st], mine = x.m.host === (me && me.uid) && x.m.organizer;
      var who = x.humans.length ? x.humans.map(esc).join(', ') : '<span class="dim">ยังไม่มีผู้เล่น</span>';
      return '<div class="rm" data-code="' + x.code + '">' +
        '<div class="rm-code">' + x.code + '</div>' +
        '<div class="rm-body"><div class="rm-top"><span class="chip st-' + s[1] + '">' + s[0] + '</span>' +
        (x.m.organizer ? '<span class="chip org">🎖 ' + esc(x.m.hostName || 'ผู้คุมเกม') + '</span>' : '<span class="chip">ผู้เล่นสร้าง</span>') +
        '<small>' + ago(x.created) + '</small>' + (x.online ? '<small>· 🟢 ' + x.online + ' คน</small>' : '') + '</div>' +
        '<div class="rm-pl">👥 ' + who + (x.bots ? ' <span class="dim">+ บอท ' + x.bots + '</span>' : '') + '</div></div>' +
        '<div class="rm-act">' +
        (x.st !== 'ended' ? '<a class="btn ghost small" target="_blank" href="index.html?' + (mine ? 'org=' : 'watch=') + x.code + '">' + (mine ? '🎖 คุมเกม' : '👁 เข้าชม') + '</a>' : '') +
        '<button class="btn ghost small danger" data-del="' + x.code + '">ลบ</button></div></div>';
    }).join('') : '<p class="hint">ยังไม่มีห้อง</p>';
  }
  /* ลบแบบกดยืนยันซ้ำ (กันกดพลาด) */
  function armOrRun(btn, label, run) {
    if (btn.dataset.armed === '1') { btn.dataset.armed = ''; btn.textContent = label; run(); return; }
    btn.dataset.armed = '1'; var old = btn.textContent; btn.textContent = 'กดอีกครั้งเพื่อยืนยัน';
    setTimeout(function () { if (btn.dataset.armed === '1') { btn.dataset.armed = ''; btn.textContent = old; } }, 3500);
  }
  function delRooms(codes) {
    if (!codes.length) { toast('ไม่มีห้องที่ต้องลบ'); return; }
    Promise.all(codes.map(function (c) { return DB.set(ROOMS + c, null); })).then(function () { toast('ลบแล้ว ' + codes.length + ' ห้อง'); refresh(); })
      .catch(function (e) { toast('ลบไม่สำเร็จ: ' + (e.message || e), true); refresh(); });
  }

  /* ---------------- สมาชิก: ค้นหา เปลี่ยนชื่อ ลบรูป รีเซ็ต XP ปิด/เปิดใช้งาน ลบบัญชี ---------------- */
  var MB = { all: [], shown: 50, edit: null }, AVS = ['🦊', '🐼', '🐯', '🐸', '🐙', '🦉', '🐨', '🐵', '🦄', '🐧', '🐢', '🦁', '🐰', '🐶', '🐱', '🐻'];
  function lvOf(xp) { xp = Math.max(0, +xp || 0); var L = 1; while (L < 99 && 25 * (L + 1) * L <= xp) L++; return L; }
  function roleText(k) { var o = OPTS.roles || DEF_OPTS.roles; return !k ? '' : (o[k] && o[k].label) || 'ไม่ระบุ'; }
  function nkey(n) { return String(n || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  function loadMembers() {
    $('mbList').innerHTML = '<p class="hint">กำลังโหลด…</p>';
    return DB.get('amath/mem').then(function (v) {
      v = v || {};
      MB.all = Object.keys(v).map(function (pid) { var m = v[pid] || {}; m.pid = pid; return m; })
        .sort(function (a, b) { return (b.xp || 0) - (a.xp || 0); });
      $('mbCount').textContent = MB.all.length; renderMembers();
    }, function (e) { $('mbList').innerHTML = '<p class="msg">อ่านรายชื่อสมาชิกไม่ได้: ' + esc(e.message || e) + '</p>'; });
  }
  function renderMembers() {
    var q = nkey($('mbFind').value), list = MB.all.filter(function (m) { return !q || nkey(m.name).indexOf(q) >= 0; });
    var show = list.slice(0, MB.shown);
    $('mbList').innerHTML = show.length ? show.map(function (m) {
      var av = String(m.av || 'p:0'), em = AVS[(+av.split(':')[1] || 0) % 16], editing = MB.edit === m.pid;
      return '<div class="rm mb' + (m.ban ? ' banned' : '') + '" data-p="' + esc(m.pid) + '">' +
        '<span class="avatar pav mb-av" data-mav="' + (av === 'img' ? esc(m.pid) + '|' + (m.avv || 0) : '') + '">' + (av === 'img' ? '🖼' : em) + '</span>' +
        '<div class="rm-body">' +
          (editing ? '<div class="mb-edit"><input class="mb-name" maxlength="16" value="' + esc(m.name) + '"><button class="btn primary small" data-a="saveName">บันทึก</button><button class="btn ghost small" data-a="cancelName">ยกเลิก</button></div>'
            : '<div class="rm-top"><b>' + esc(m.name) + '</b><span class="chip">Lv ' + lvOf(m.xp) + ' · ' + (m.xp || 0).toLocaleString() + ' XP</span>' + (m.role ? '<small>' + esc(roleText(m.role)) + '</small>' : '') + (m.ban ? '<span class="chip st-ban">ปิดใช้งาน</span>' : '') + '</div>') +
          '<div class="rm-pl dim">เล่น ' + (m.g || 0) + ' เกม · ชนะ ' + (m.w || 0) + ' · สมัคร ' + (m.at ? new Date(m.at).toLocaleDateString('th-TH') : '-') + '</div>' +
        '</div>' +
        '<div class="rm-act">' +
          '<button class="btn ghost small" data-a="rename">✏️ ชื่อ</button>' +
          (av === 'img' ? '<button class="btn ghost small" data-a="delPhoto">🖼 ลบรูป</button>' : '') +
          '<button class="btn ghost small" data-a="resetXp">↺ รีเซ็ต XP</button>' +
          (m.ban ? '<button class="btn ghost small" data-a="unban">✅ เปิดใช้งาน</button>' : '<button class="btn ghost small danger" data-a="ban">⛔ ปิดใช้งาน</button>') +
          '<button class="btn ghost small danger" data-a="del">🗑 ลบบัญชี</button>' +
        '</div></div>';
    }).join('') : '<p class="hint">' + (q ? 'ไม่พบสมาชิกชื่อนี้' : 'ยังไม่มีสมาชิก') + '</p>';
    $('mbMore').classList.toggle('hidden', list.length <= MB.shown);
    /* รูปที่อัปโหลด (โหลดเฉพาะที่แสดงอยู่) */
    Array.prototype.forEach.call($('mbList').querySelectorAll('[data-mav]'), function (el) {
      var v = el.dataset.mav; if (!v) return;
      var pid = v.split('|')[0];
      DB.get('amath/avatars/' + pid + '/s').then(function (img) { if (img) el.innerHTML = '<img src="' + esc(img) + '" alt="">'; }, function () { });
    });
  }
  function memById(pid) { return MB.all.filter(function (m) { return m.pid === pid; })[0]; }
  function rankOf(m) {
    var r = { n: m.name, xp: m.xp || 0, g: m.g || 0, w: m.w || 0, b: m.b || 0, av: m.av || 'p:0', avv: m.avv || 0 };
    if (m.showRole !== false && m.role) r.r = m.role;
    if (m.showSt && m.st && m.st !== 'na') r.s = m.st;
    return r;
  }
  function mbSave(o, msg) {
    return DB.update(o).then(function () { toast(msg); return loadMembers(); }, function (e) { toast('บันทึกไม่สำเร็จ: ' + (e.message || e), true); });
  }
  function mbAction(pid, a, btn) {
    var m = memById(pid); if (!m) return;
    var P = 'amath/mem/' + pid + '/', o = {};
    if (a === 'rename') { MB.edit = pid; renderMembers(); var inp = $('mbList').querySelector('.mb-name'); if (inp) { inp.focus(); inp.select(); } return; }
    if (a === 'cancelName') { MB.edit = null; renderMembers(); return; }
    if (a === 'saveName') {
      var name = String($('mbList').querySelector('.mb-name').value || '').trim().replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > 16) { toast('ชื่อต้องยาว 2–16 ตัวอักษร', true); return; }
      if (/[.#$\[\]\/\\]/.test(name)) { toast('ชื่อห้ามมีเครื่องหมาย . # $ [ ] / \\', true); return; }
      var oldKey = nkey(m.name), key = nkey(name);
      (key === oldKey ? Promise.resolve(null) : DB.get('amath/names/' + key)).then(function (taken) {
        if (taken && taken.p !== pid) { toast('ชื่อนี้มีคนใช้แล้ว', true); return; }
        return DB.get('amath/names/' + oldKey).then(function (n) {
          o[P + 'name'] = name; m.name = name;
          if (!m.ban) o['amath/ranks/' + pid] = rankOf(m);
          if (key !== oldKey && n) { o['amath/names/' + key] = n; o['amath/names/' + oldKey] = null; }
          MB.edit = null;
          return mbSave(o, 'เปลี่ยนชื่อเป็น "' + name + '" แล้ว');
        });
      });
      return;
    }
    if (a === 'delPhoto') {
      armOrRun(btn, '🖼 ลบรูป', function () {
        m.av = 'p:' + Math.floor(Math.random() * 16); m.avv = 0;
        o[P + 'av'] = m.av; o[P + 'avv'] = 0; o['amath/avatars/' + pid] = null;
        if (!m.ban) o['amath/ranks/' + pid] = rankOf(m);
        mbSave(o, 'ลบรูปของ ' + m.name + ' แล้ว (เปลี่ยนเป็นรูปการ์ตูน)');
      });
      return;
    }
    if (a === 'resetXp') {
      armOrRun(btn, '↺ รีเซ็ต XP', function () {
        ['xp', 'g', 'w', 'b', 'bi'].forEach(function (k) { o[P + k] = 0; m[k] = 0; });
        if (!m.ban) o['amath/ranks/' + pid] = rankOf(m);
        mbSave(o, 'รีเซ็ต XP ของ ' + m.name + ' แล้ว');
      });
      return;
    }
    if (a === 'ban') {
      armOrRun(btn, '⛔ ปิดใช้งาน', function () {
        o[P + 'ban'] = true; o['amath/ranks/' + pid] = null;
        mbSave(o, 'ปิดใช้งานบัญชี ' + m.name + ' แล้ว (เข้าสู่ระบบไม่ได้ และไม่แสดงในตารางอันดับ)');
      });
      return;
    }
    if (a === 'unban') {
      o[P + 'ban'] = false; m.ban = false; o['amath/ranks/' + pid] = rankOf(m);
      mbSave(o, 'เปิดใช้งานบัญชี ' + m.name + ' แล้ว');
      return;
    }
    if (a === 'del') {
      armOrRun(btn, '🗑 ลบบัญชี', function () {
        Promise.all([DB.get('amath/friends/' + pid), DB.get('amath/myrev/' + pid).catch(function () { return null; })]).then(function (rr) {
          var fr = rr[0], rid = rr[1];
          if (rid) { o['amath/reviews/' + rid] = null; o['amath/revown/' + rid] = null; o['amath/myrev/' + pid] = null; }
          o['amath/mem/' + pid] = null; o['amath/ranks/' + pid] = null; o['amath/avatars/' + pid] = null;
          o['amath/names/' + nkey(m.name)] = null; o['amath/friends/' + pid] = null; o['amath/seen/' + pid] = null;
          if (m.own) o['amath/uidp/' + m.own] = null;
          Object.keys(fr || {}).forEach(function (f) { o['amath/friends/' + f + '/' + pid] = null; });
          mbSave(o, 'ลบบัญชี ' + m.name + ' แล้ว');
        });
      });
    }
  }

  /* ---------------- ล้างข้อมูลเก่า (วันละครั้งเมื่อเปิดหน้านี้ หรือกดเอง) ---------------- */
  var CLEAN_DAY = 24 * 3600 * 1000;
  function cleanOld(force) {
    var last = +localStorage.getItem('amath_clean_at') || 0, now = Date.now();
    if (!force && now - last < CLEAN_DAY) { paintClean(); return Promise.resolve(null); }
    $('cnRun').disabled = true; $('cnLast').textContent = 'กำลังล้างข้อมูลเก่า…';
    return Promise.all([DB.get('amath/rooms'), DB.get('amath/chal'), DB.get('amath/freq'), DB.get('amath/live'), DB.get('amath/daily')].map(function (p) { return p.catch(function () { return null; }); }))
      .then(function (r) {
        var rm = r[0] || {}, ch = r[1] || {}, fq = r[2] || {}, lv = r[3] || {}, dy = r[4] || {}, o = {}, n = { rooms: 0, chal: 0, freq: 0, live: 0, daily: 0 };
        /* ยกเลิกโจทย์ประจำวันแล้ว: ลบข้อมูลโจทย์และคะแนนที่ค้างอยู่ทั้งหมด */
        if (Object.keys(dy).length) { n.daily = Object.keys(dy).length; o['amath/daily'] = null; }
        Object.keys(rm).forEach(function (k) {
          var x = info(k, rm[k] || {}), age = now - (x.created || 0);
          if ((x.st === 'ended' && age > 7 * CLEAN_DAY) || (x.st !== 'ended' && x.created && age > 2 * CLEAN_DAY)) { o[ROOMS + k] = null; n.rooms++; }
        });
        Object.keys(ch).forEach(function (id) {
          var c = ch[id] || {}, finished = ['done', 'declined', 'cancelled'].indexOf(c.st) >= 0 || now > (c.at || 0) + 30 * 60000;
          if (finished && now - (c.at || 0) > 7 * CLEAN_DAY) {
            o['amath/chal/' + id] = null; n.chal++;
            if (c.from) o['amath/mychal/' + c.from + '/' + id] = null;
            if (c.to) o['amath/mychal/' + c.to + '/' + id] = null;
          }
        });
        Object.keys(fq).forEach(function (to) {
          Object.keys(fq[to] || {}).forEach(function (from) { if (now - ((fq[to][from] || {}).at || 0) > 30 * CLEAN_DAY) { o['amath/freq/' + to + '/' + from] = null; n.freq++; } });
        });
        Object.keys(lv).forEach(function (u) { if (now - (+lv[u] || 0) > CLEAN_DAY) { o['amath/live/' + u] = null; n.live++; } });
        return (Object.keys(o).length ? DB.update(o) : Promise.resolve()).then(function () {
          localStorage.setItem('amath_clean_at', String(now));
          localStorage.setItem('amath_clean_n', JSON.stringify(n));
          paintClean(); if (n.rooms) refresh(); loadLive();
          if (force) toast('ล้างแล้ว: ห้อง ' + n.rooms + ' · คำท้า ' + n.chal + ' · คำขอเพื่อน ' + n.freq + ' · รายการออนไลน์ค้าง ' + n.live + (n.daily ? ' · ข้อมูลโจทย์ประจำวัน ' + n.daily + ' วัน' : ''));
          return n;
        });
      }).catch(function (e) { toast('ล้างข้อมูลไม่สำเร็จ: ' + (e.message || e), true); paintClean(); })
      .then(function (x) { $('cnRun').disabled = false; return x; });
  }
  function paintClean() {
    var last = +localStorage.getItem('amath_clean_at') || 0, n = {};
    try { n = JSON.parse(localStorage.getItem('amath_clean_n')) || {}; } catch (e) { }
    $('cnLast').textContent = last ? 'ล้างล่าสุด ' + new Date(last).toLocaleString('th-TH') + ' · ห้อง ' + (n.rooms || 0) + ' · คำท้า ' + (n.chal || 0) + ' · คำขอเพื่อน ' + (n.freq || 0) + ' · ออนไลน์ค้าง ' + (n.live || 0) + ((n.daily || 0) ? ' · ข้อมูลโจทย์ประจำวัน ' + n.daily + ' วัน' : '') : 'ยังไม่เคยล้าง';
  }

  /* ---------------- ทัวร์นาเมนต์ (ข้อ 5) ----------------
     ครูสร้างทัวร์นาเมนต์ → เลือกสมาชิกเข้าร่วม และ/หรือให้นักเรียนสมัครเองด้วยรหัส 6 ตัว
     กด "เริ่มรอบ" → ระบบจับคู่ แล้วสร้างนัดแข่ง (amath/chal) ให้แต่ละคู่ ผู้เล่นกดเข้าห้องแข่งจากหน้าเกม
     จบเกมแล้วผลบันทึกเข้าทัวร์นาเมนต์เอง ครูแก้ผลเองได้ (เช่น อีกฝ่ายไม่มาแข่ง) */
  var T = window.AMATHTOUR, TO = { all: {}, id: null, add: false, q: '' };
  var TIME_OPTS = { t180: { mode: 'turn', sec: 180 }, t120: { mode: 'turn', sec: 120 }, t300: { mode: 'turn', sec: 300 }, total: { mode: 'total', over: 'penalty' } };
  function toCode() { var a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = ''; for (var i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
  function toTimeText(t) { t = t || {}; return t.mode === 'total' ? 'เวลารวมคนละ ' + (t.min || 22) + ' นาที' : 'เวลาต่อตา ' + Math.round((t.sec || 180) / 60) + ' นาที'; }
  function toStText(t) { return t.st === 'done' ? 'จบแล้ว' : t.st === 'run' ? 'กำลังแข่ง รอบที่ ' + t.cur + '/' + T.plannedRounds(t) : (t.open ? 'เปิดรับสมัคร' : 'ปิดรับสมัคร'); }
  function loadTours() {
    return DB.get('amath/tour').then(function (v) { TO.all = v || {}; renderTours(); }, function (e) { $('toList').innerHTML = '<p class="msg">อ่านทัวร์นาเมนต์ไม่ได้: ' + esc(e.message || e) + '</p>'; });
  }
  function renderTours() {
    if (TO.id && TO.all[TO.id]) { $('toList').classList.add('hidden'); $('toView').classList.remove('hidden'); renderTour(); return; }
    TO.id = null; $('toView').classList.add('hidden'); $('toList').classList.remove('hidden');
    var ids = Object.keys(TO.all).sort(function (a, b) { return (TO.all[b].at || 0) - (TO.all[a].at || 0); });
    $('toList').innerHTML = ids.length ? ids.map(function (id) {
      var t = TO.all[id];
      return '<button class="to-item" data-t="' + esc(id) + '"><b>' + esc(t.name) + '</b><span class="chip">' + esc(T.FMT[t.fmt] || t.fmt) + '</span><span class="chip">' + (t.lv === 'primary' ? 'ประถม' : 'มัธยม') + '</span>' +
        '<small>' + Object.keys(t.ent || {}).length + ' คน · ' + toStText(t) + ' · รหัส ' + esc(t.code) + '</small></button>';
    }).join('') : '<p class="hint">ยังไม่มีทัวร์นาเมนต์ · กด "＋ สร้างทัวร์นาเมนต์"</p>';
  }
  function showToForm(on) {
    $('toForm').classList.toggle('hidden', !on);
    if (on) { $('toName').value = ''; $('toFmt').value = 'swiss'; $('toLv').value = 'secondary'; $('toRounds').value = 4; $('toTime').value = 't180'; $('toTotal').value = 22; $('toWin').value = 60; toFormSync(); $('toName').focus(); }
  }
  function toFormSync() {
    $('toRoundsWrap').classList.toggle('hidden', $('toFmt').value !== 'swiss');
    $('toTotalWrap').classList.toggle('hidden', $('toTime').value !== 'total');
  }
  function createTour() {
    var name = $('toName').value.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 40) { toast('ตั้งชื่อทัวร์นาเมนต์ 2–40 ตัวอักษร', true); return; }
    var id = 't' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), code = toCode(), time = JSON.parse(JSON.stringify(TIME_OPTS[$('toTime').value] || TIME_OPTS.t180));
    if (time.mode === 'total') time.min = Math.max(5, Math.min(120, Math.round(+$('toTotal').value || 22)));
    var t = { name: name, fmt: $('toFmt').value, lv: $('toLv').value, code: code, open: true, st: 'reg', cur: 0, rounds: Math.max(1, Math.min(15, Math.round(+$('toRounds').value || 4))), time: time, win: Math.max(10, Math.min(1440, Math.round(+$('toWin').value || 60))), at: Date.now() };
    var o = {}; o['amath/tour/' + id] = t; o['amath/tcode/' + code] = id;
    DB.update(o).then(function () { toast('สร้างทัวร์นาเมนต์ "' + name + '" แล้ว · รหัสสมัคร ' + code); showToForm(false); TO.id = id; return loadTours(); }, function (e) { toast('สร้างไม่สำเร็จ: ' + (e.message || e), true); });
  }
  function tourSave(o, msg) { return DB.update(o).then(function () { if (msg) toast(msg); return loadTours(); }, function (e) { toast('บันทึกไม่สำเร็จ: ' + (e.message || e), true); }); }
  function renderTour() {
    var t = TO.all[TO.id], id = TO.id, P = 'amath/tour/' + id + '/', ents = Object.keys(t.ent || {});
    var next = t.st === 'done' ? null : T.nextPairs(t), planned = T.plannedRounds(t), cur = t.cur || 0;
    var curDone = !cur || T.roundDone(t, cur);
    var h = '<div class="to-head"><button class="btn link" data-a="back">← รายการ</button><h4>' + esc(t.name) + '</h4>' +
      '<span class="chip">' + esc(T.FMT[t.fmt] || t.fmt) + '</span><span class="chip">' + (t.lv === 'primary' ? 'ประถมศึกษา' : 'มัธยมศึกษา') + '</span><span class="chip">' + toTimeText(t.time) + '</span></div>' +
      '<div class="to-bar"><div class="to-code"><small>รหัสสมัคร</small><b>' + esc(t.code) + '</b></div><div class="to-st"><b>' + toStText(t) + '</b><small>' + ents.length + ' คน' + (t.fmt === 'swiss' ? ' · วางไว้ ' + planned + ' รอบ' : planned ? ' · ' + planned + ' รอบ' : '') + ' · ห้องเปิดได้ ' + (t.win || 60) + ' นาทีหลังเริ่มรอบ</small></div>' +
      '<div class="to-acts">' +
      (t.st === 'reg' ? '<button class="btn ghost small" data-a="open">' + (t.open ? '⏸ ปิดรับสมัคร' : '▶ เปิดรับสมัคร') + '</button><button class="btn ghost small" data-a="add">＋ เพิ่มสมาชิก</button>' : '') +
      (t.st !== 'done' && next && next.length && curDone ? '<button class="btn primary small" data-a="round">🚩 เริ่มรอบที่ ' + (cur + 1) + '</button>' : '') +
      (t.st === 'run' && curDone && (!next || !next.length) && !(t.fmt === 'ko' && next === null && cur && !T.matches(t, cur).every(T.winner)) ? '<button class="btn primary small" data-a="finish">🏁 จบทัวร์นาเมนต์</button>' : '') +
      '<button class="btn ghost small danger" data-a="del">🗑 ลบ</button></div></div>';
    if (t.st === 'run' && !curDone) h += '<p class="hint left">รอบที่ ' + cur + ' ยังแข่งไม่ครบ · ผลจะเข้ามาเองเมื่อผู้เล่นแข่งจบ หรือกรอกผลเองได้ที่ตารางคู่ด้านล่าง</p>';
    if (t.fmt === 'ko' && cur && curDone && next === null && !T.matches(t, cur).every(T.winner)) h += '<p class="msg">มีคู่ที่เสมอ ให้เลือกผู้ชนะก่อนเริ่มรอบถัดไป</p>';
    if (t.st === 'reg' && ents.length < 2) h += '<p class="hint left">ต้องมีผู้เข้าร่วมอย่างน้อย 2 คนจึงเริ่มรอบแรกได้</p>';
    /* เพิ่มสมาชิก */
    if (TO.add && t.st === 'reg') {
      var q = (TO.q || '').toLowerCase(), cand = (MB.all || []).filter(function (m) { return !m.ban && !(t.ent || {})[m.pid] && (!q || String(m.name).toLowerCase().indexOf(q) >= 0); });
      h += '<div class="to-add"><div class="to-addh"><input id="toFind" class="mb-find" placeholder="ค้นหาชื่อ" value="' + esc(TO.q || '') + '"><button class="btn ghost small" data-a="pickAll">เลือกทั้งหมด</button><button class="btn primary small" data-a="addSel">เพิ่มที่เลือก</button><button class="btn link" data-a="addClose">ปิด</button></div>' +
        '<div class="to-cands">' + (cand.length ? cand.slice(0, 200).map(function (m) { return '<label class="to-cand"><input type="checkbox" value="' + esc(m.pid) + '"><span>' + esc(m.name) + '</span><small>Lv ' + lvOf(m.xp) + (m.role ? ' · ' + esc(roleText(m.role)) : '') + '</small></label>'; }).join('') : '<p class="hint">ไม่มีสมาชิกที่เพิ่มได้</p>') + '</div></div>';
    }
    /* ผู้เข้าร่วม + ตารางคะแนน */
    var st = T.standings(t), champ = T.champion(t);
    h += '<h5>ตารางคะแนน</h5><div class="to-tablewrap"><table class="to-table"><thead><tr><th>#</th><th>ชื่อ</th><th>แข่ง</th><th>ชนะ</th><th>เสมอ</th><th>แพ้</th><th>คะแนน</th><th>ผลต่าง</th><th>รวม</th>' + (t.st === 'reg' ? '<th></th>' : '') + '</tr></thead><tbody>' +
      (st.length ? st.map(function (x, i) {
        return '<tr' + (x.pid === champ ? ' class="champ"' : x.out ? ' class="out"' : '') + '><td>' + (x.pid === champ ? '🏆' : i + 1) + '</td><td>' + esc(x.n) + (x.byes ? ' <small>(บาย ' + x.byes + ')</small>' : '') + (x.left ? ' <small>(ออกแล้ว)</small>' : '') + '</td><td>' + (x.gp + x.byes) + '</td><td>' + x.w + '</td><td>' + x.d + '</td><td>' + x.l + '</td><td><b>' + x.p + '</b></td><td>' + (x.diff > 0 ? '+' : '') + x.diff + '</td><td>' + x.sc + '</td>' +
          (t.st === 'reg' ? '<td><button class="btn link danger" data-a="rm" data-p="' + esc(x.pid) + '">นำออก</button></td>' : '') + '</tr>';
      }).join('') : '<tr><td colspan="10" class="hint">ยังไม่มีผู้เข้าร่วม</td></tr>') + '</tbody></table></div>' +
      '<p class="hint left">เรียงตาม คะแนน (ชนะ 1 เสมอ 0.5) → ผลต่างคะแนน (จำกัดเกมละ ' + T.CAP[t.lv === 'primary' ? 'primary' : 'secondary'] + ') → คะแนนรวม · บาย = ชนะ ผลต่าง 0</p>';
    /* คู่แข่งแต่ละรอบ */
    for (var r = cur; r >= 1; r--) {
      var ms = T.matches(t, r);
      h += '<h5>รอบที่ ' + r + '</h5><div class="to-ms">' + ms.map(function (m) {
        var na = esc(((t.ent || {})[m.a] || {}).n || '?'), nb = esc(((t.ent || {})[m.b] || {}).n || '?');
        if (m.bye) return '<div class="to-m bye"><b>' + na + '</b><span>ได้บาย (ชนะ)</span></div>';
        var res = m.res, w = res ? res.w : '';
        return '<div class="to-m' + (res ? ' done' : '') + '" data-r="' + r + '" data-m="' + m.key + '"><span class="' + (w === 'a' ? 'win' : '') + '">' + na + '</span>' +
          '<input class="to-sc" data-s="a" type="number" min="0" max="3000" value="' + (res ? res.a : '') + '" placeholder="-">' +
          '<span class="to-vs">–</span><input class="to-sc" data-s="b" type="number" min="0" max="3000" value="' + (res ? res.b : '') + '" placeholder="-">' +
          '<span class="' + (w === 'b' ? 'win' : '') + '">' + nb + '</span>' +
          '<select class="to-w"><option value="">ผู้ชนะตามคะแนน</option><option value="a"' + (w === 'a' && res && res.a <= res.b ? ' selected' : '') + '>' + na + ' ชนะ</option><option value="b"' + (w === 'b' && res && res.b <= res.a ? ' selected' : '') + '>' + nb + ' ชนะ</option></select>' +
          '<button class="btn ghost small" data-a="res">บันทึกผล</button>' + (res ? '<small class="ok">✓ มีผลแล้ว</small>' : '<small>รอผล</small>') + '</div>';
      }).join('') + '</div>';
    }
    $('toView').innerHTML = h;
  }
  function startRound() {
    var t = TO.all[TO.id], id = TO.id, ents = Object.keys(t.ent || {});
    if (ents.length < 2) { toast('ต้องมีผู้เข้าร่วมอย่างน้อย 2 คน', true); return; }
    var o = {}, P = 'amath/tour/' + id + '/';
    if (!t.cur) {
      /* ลำดับตอนเริ่ม: แพ้คัดออกเรียงตาม XP (คนเก่งได้บายก่อน) · อื่น ๆ สุ่ม */
      var xp = {}; (MB.all || []).forEach(function (m) { xp[m.pid] = m.xp || 0; });
      t.seed = t.fmt === 'ko' ? ents.sort(function (a, b) { return (xp[b] || 0) - (xp[a] || 0); }) : ents.sort(function () { return Math.random() - 0.5; });
      o[P + 'seed'] = t.seed; o[P + 'st'] = 'run'; o[P + 'open'] = false;
    }
    var pairs = T.nextPairs(t);
    if (!pairs || !pairs.length) { toast('จัดคู่รอบถัดไปไม่ได้', true); return; }
    var r = (t.cur || 0) + 1, now = Date.now(), R = { at: now };
    pairs.forEach(function (pr, i) {
      var mk = 'm' + i;
      if (!pr[1]) { R[mk] = { a: pr[0], b: '', bye: true }; return; }
      var cid = id + '_' + r + '_' + i, a = pr[0], b = pr[1];
      R[mk] = { a: a, b: b, c: cid };
      o['amath/chal/' + cid] = { from: a, to: b, fn: String(t.ent[a].n).slice(0, 16), tn: String(t.ent[b].n).slice(0, 16), at: now, st: 'accepted', time: t.time, lv: t.lv, tour: id, tr: r, tm: mk, win: t.win || 60 };
      o['amath/mychal/' + a + '/' + cid] = true; o['amath/mychal/' + b + '/' + cid] = true;
    });
    o[P + 'rd/r' + r] = R; o[P + 'cur'] = r;
    tourSave(o, 'เริ่มรอบที่ ' + r + ' แล้ว · ' + pairs.filter(function (x) { return x[1]; }).length + ' คู่ ผู้เล่นกด "เข้าห้องแข่ง" ได้ทันที');
  }
  function tourAction(a, el) {
    var t = TO.all[TO.id], id = TO.id, P = 'amath/tour/' + id + '/', o = {};
    if (a === 'back') { TO.id = null; TO.add = false; renderTours(); return; }
    if (a === 'open') { o[P + 'open'] = !t.open; tourSave(o, t.open ? 'ปิดรับสมัครแล้ว' : 'เปิดรับสมัครแล้ว'); return; }
    if (a === 'add') { TO.add = true; TO.q = ''; (MB.all && MB.all.length ? Promise.resolve() : loadMembers()).then(renderTour); return; }
    if (a === 'addClose') { TO.add = false; renderTour(); return; }
    if (a === 'pickAll') { Array.prototype.forEach.call($('toView').querySelectorAll('.to-cand input'), function (c) { c.checked = true; }); return; }
    if (a === 'addSel') {
      var sel = Array.prototype.map.call($('toView').querySelectorAll('.to-cand input:checked'), function (c) { return c.value; });
      if (!sel.length) { toast('เลือกสมาชิกก่อน', true); return; }
      sel.forEach(function (pid) { var m = memById(pid); if (m) o[P + 'ent/' + pid] = { n: m.name, at: Date.now(), by: 'teacher' }; });
      TO.add = false; tourSave(o, 'เพิ่ม ' + sel.length + ' คนแล้ว'); return;
    }
    if (a === 'rm') { var pid = el.dataset.p; armOrRun(el, 'นำออก', function () { o[P + 'ent/' + pid] = null; tourSave(o, 'นำออกแล้ว'); }); return; }
    if (a === 'round') { armOrRun(el, '🚩 เริ่มรอบที่ ' + ((t.cur || 0) + 1), startRound); return; }
    if (a === 'finish') { armOrRun(el, '🏁 จบทัวร์นาเมนต์', function () { o[P + 'st'] = 'done'; o[P + 'open'] = false; tourSave(o, 'จบทัวร์นาเมนต์แล้ว'); }); return; }
    if (a === 'del') {
      armOrRun(el, '🗑 ลบ', function () {
        o['amath/tour/' + id] = null; o['amath/tcode/' + t.code] = null;
        T.rkeys(t).forEach(function (rk) { T.mkeys(t.rd[rk]).forEach(function (mk) { var m = t.rd[rk][mk]; if (m.c) { o['amath/chal/' + m.c] = null; o['amath/mychal/' + m.a + '/' + m.c] = null; o['amath/mychal/' + m.b + '/' + m.c] = null; } }); });
        TO.id = null; tourSave(o, 'ลบทัวร์นาเมนต์แล้ว');
      });
      return;
    }
    if (a === 'res') {
      var box = el.closest('[data-r]'), r = box.dataset.r, mk = box.dataset.m;
      var sa = box.querySelector('[data-s="a"]').value, sb = box.querySelector('[data-s="b"]').value, w = box.querySelector('.to-w').value;
      sa = Math.max(0, Math.min(3000, Math.round(+sa || 0))); sb = Math.max(0, Math.min(3000, Math.round(+sb || 0)));
      if (!w) w = sa > sb ? 'a' : sb > sa ? 'b' : 'd';
      if (t.fmt === 'ko' && w === 'd') { toast('แพ้คัดออกต้องมีผู้ชนะ เลือกผู้ชนะในช่องเลือก', true); return; }
      o[P + 'rd/' + 'r' + r + '/' + mk + '/res'] = { a: sa, b: sb, w: w };
      var m = t.rd['r' + r][mk]; if (m.c) o['amath/chal/' + m.c + '/st'] = 'done';
      tourSave(o, 'บันทึกผลแล้ว');
    }
  }

  /* ---------------- จอฉายหลายห้อง (ข้อ 13) ----------------
     ครูเลือกห้องที่กำลังแข่งได้สูงสุด 4 ห้อง แสดงกระดาน คะแนน ตาที่กำลังเล่น และตาล่าสุดของทุกห้องพร้อมกันแบบสด
     ใช้ฉายขึ้นจอโปรเจกเตอร์ (กดเต็มจอได้) · อ่านอย่างเดียว ไม่แตะต้องเกม */
  var PJ = { sel: [], off: {}, rooms: {}, timer: null }, AM = window.AMATH;
  function openProjector() {
    $('pjWrap').classList.remove('hidden'); document.body.classList.add('pj-on');
    DB.get(ROOMS.replace(/\/$/, '')).then(function (v) {
      var all = v || {}, live = Object.keys(all).filter(function (k) { var x = info(k, all[k] || {}); return x.st === 'playing' || x.st === 'lobby'; });
      PJ.sel = PJ.sel.filter(function (k) { return live.indexOf(k) >= 0; });
      if (!PJ.sel.length) PJ.sel = live.filter(function (k) { return info(k, all[k]).st === 'playing'; }).slice(0, 4);
      pjPicker(all, live); pjListen();
    });
    clearInterval(PJ.timer); PJ.timer = setInterval(pjTick, 1000);
  }
  function closeProjector() {
    $('pjWrap').classList.add('hidden'); document.body.classList.remove('pj-on');
    Object.keys(PJ.off).forEach(function (k) { PJ.off[k](); }); PJ.off = {}; clearInterval(PJ.timer);
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () { });
  }
  function pjPicker(all, live) {
    $('pjPick').innerHTML = live.length ? live.map(function (k) {
      var x = info(k, all[k] || {}), on = PJ.sel.indexOf(k) >= 0;
      return '<button class="pj-chip' + (on ? ' on' : '') + '" data-pj="' + esc(k) + '"><b>' + esc(k) + '</b> ' + esc(x.humans.join(', ') || '-') + (x.st === 'lobby' ? ' <small>(รอเริ่ม)</small>' : '') + '</button>';
    }).join('') : '<span class="hint">ยังไม่มีห้องที่กำลังแข่ง</span>';
  }
  function pjListen() {
    Object.keys(PJ.off).forEach(function (k) { if (PJ.sel.indexOf(k) < 0) { PJ.off[k](); delete PJ.off[k]; delete PJ.rooms[k]; } });
    PJ.sel.forEach(function (k) { if (!PJ.off[k]) PJ.off[k] = DB.watch(ROOMS + k, function (r) { PJ.rooms[k] = r; pjPaint(); }); });
    pjPaint();
  }
  function pjPaint() {
    var n = PJ.sel.length;
    $('pjGrid').className = 'pj-grid n' + n;
    $('pjGrid').innerHTML = n ? PJ.sel.map(function (k) { return '<section class="pj-room" data-room="' + esc(k) + '">' + pjRoom(k, PJ.rooms[k]) + '</section>'; }).join('') : '<p class="pj-empty">เลือกห้องที่ต้องการฉายจากด้านบน (สูงสุด 4 ห้อง)</p>';
  }
  function pjName(r, u) {
    /* โหมดทีม: ผู้เล่นในเกมคือ tA / tB → แสดงชื่อทีมและสมาชิก */
    if ((u === 'tA' || u === 'tB') && r.meta && r.meta.team) {
      var tm = r.meta.teams || {}, pl = r.players || {};
      var ns = Object.keys(tm).filter(function (x) { return tm[x] === u && pl[x]; }).map(function (x) { return pl[x].name; });
      return 'ทีม ' + (u === 'tA' ? 'A' : 'B') + (ns.length ? ' (' + ns.join(', ') + ')' : '');
    }
    var p = (r.players || {})[u] || {}; return p.name || (p.bot ? 'บอท' : '?');
  }
  function pjRoom(k, r) {
    if (!r) return '<div class="pj-h"><b>ห้อง ' + esc(k) + '</b></div><p class="pj-empty">กำลังโหลด…</p>';
    var m = r.meta || {}, g = r.game, title = '<div class="pj-h"><b>ห้อง ' + esc(k) + '</b><span>' + esc(m.chalN || (m.organizer ? 'ผู้คุมเกม: ' + (m.hostName || '') : '')) + '</span><span class="pj-lv">' + (m.level === 'primary' ? 'ประถม' : 'มัธยม') + '</span></div>';
    if (!g || m.status === 'lobby') return title + '<p class="pj-empty">รอเริ่มเกม · ' + Object.keys(r.players || {}).map(function (u) { return esc(pjName(r, u)); }).join(', ') + '</p>';
    var order = AM.arr(g.order), board = g.board || {}, hot = {}, last = g.last || null;
    if (last && last.type === 'play') AM.arr(last.cells).forEach(function (c) { hot[c] = 1; });
    var cells = '';
    for (var rr = 0; rr < 15; rr++) for (var c = 0; c < 15; c++) {
      var key = rr + '_' + c, t = board[key];
      cells += '<i class="' + AM.premium(rr, c) + (t ? ' t' : '') + (hot[key] ? ' hot' : '') + '">' + (t ? esc(AM.show(t.f)) : '') + '</i>';
    }
    var lead = Math.max.apply(null, order.map(function (u) { return (g.scores || {})[u] || 0; }));
    var pls = order.map(function (u, i) {
      var sc = (g.scores || {})[u] || 0, turn = !g.over && g.turn === i, gone = g.gone && g.gone[u];
      return '<div class="pj-p' + (turn ? ' turn' : '') + (gone ? ' gone' : '') + (g.over && sc === lead ? ' win' : '') + '"><span class="nm">' + (g.over && sc === lead ? '🏆 ' : turn ? '▶ ' : '') + esc(pjName(r, u)) + '</span><b>' + sc + '</b>' + (turn ? '<small class="pj-clk" data-ts="' + (+g.turnStart || 0) + '" data-lim="' + ((m.timeMode === 'total' ? 0 : (m.timeLimit || 180)) * 1000) + '"></small>' : '') + '</div>';
    }).join('');
    var lastTxt = '';
    if (last) {
      var who = esc(pjName(r, last.uid));
      lastTxt = last.type === 'play' ? who + ' ลง <b>' + esc(last.text || '') + '</b> +' + (last.score || 0) + (last.bingo ? ' 🎉 บิงโก' : '') : last.type === 'exchange' ? who + ' เปลี่ยนเบี้ย' : last.type === 'resign' ? who + ' ยอมแพ้' : who + ' ผ่าน';
    }
    return title + '<div class="pj-body"><div class="pj-board">' + cells + '</div><div class="pj-side">' + pls +
      '<p class="pj-last">' + (g.over ? '<b>จบเกมแล้ว</b><br>' : '') + (lastTxt || 'เริ่มเกม') + '</p><p class="pj-bag">เบี้ยในถุง ' + (g.bagCount != null ? g.bagCount : '-') + ' ตัว · ตาที่ ' + ((g.moveNo || 0) + 1) + '</p></div></div>';
  }
  function pjTick() {
    Array.prototype.forEach.call(document.querySelectorAll('#pjGrid .pj-clk'), function (el) {
      var ts = +el.dataset.ts, lim = +el.dataset.lim; if (!ts) return;
      var s = Math.max(0, Math.round(((lim ? ts + lim : Date.now() + 0) - Date.now()) / 1000));
      if (!lim) s = Math.round((Date.now() - ts) / 1000);
      el.textContent = (lim ? '⏱ ' : '⏳ ') + Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
      el.classList.toggle('low', !!lim && s <= 30);
    });
  }
  function bindProjector() {
    $('pjOpen').onclick = openProjector;
    $('pjClose').onclick = closeProjector;
    $('pjFull').onclick = function () { var el = $('pjWrap'); if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen().catch(function () { toast('เบราว์เซอร์นี้เปิดเต็มจอไม่ได้ กด F11 แทน', true); }); };
    $('pjPick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pj]'); if (!b) return;
      var k = b.dataset.pj, i = PJ.sel.indexOf(k);
      if (i >= 0) PJ.sel.splice(i, 1);
      else { if (PJ.sel.length >= 4) { toast('ฉายได้สูงสุด 4 ห้อง เอาห้องอื่นออกก่อน', true); return; } PJ.sel.push(k); }
      b.classList.toggle('on', i < 0); pjListen();
    });
    $('pjReload').onclick = openProjector;
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('pjWrap').classList.contains('hidden') && !document.fullscreenElement) closeProjector(); });
  }

  /* ---------------- รีวิว: ครูซ่อน/แสดง หรือลบรีวิวที่ไม่เหมาะสม ---------------- */
  function loadAdmReviews() {
    return Promise.all([DB.get('amath/reviews'), DB.get('amath/revown')].map(function (p) { return p.catch(function () { return null; }); })).then(function (r) {
      var v = r[0] || {}, own = r[1] || {}, names = {};
      (MB.all || []).forEach(function (m) { names[m.pid] = m.name; });
      var list = Object.keys(v).map(function (k) { var x = v[k] || {}; x.id = k; x.owner = own[k] || ''; return x; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      var shown = list.filter(function (x) { return !x.hide; }), avg = shown.length ? shown.reduce(function (a, x) { return a + (x.s || 0); }, 0) / shown.length : 0;
      $('rvaSum').textContent = list.length ? 'เฉลี่ย ' + avg.toFixed(1) + ' ดาว จาก ' + shown.length + ' รีวิวที่แสดง' + (list.length > shown.length ? ' · ซ่อนอยู่ ' + (list.length - shown.length) : '') : '';
      $('rvaList').innerHTML = list.length ? list.map(function (x) {
        var who = x.an ? 'ไม่ระบุชื่อ (' + esc(names[x.owner] || 'ไม่พบสมาชิก') + ')' : esc(x.n || '?');
        return '<div class="rm rva' + (x.hide ? ' banned' : '') + '" data-r="' + esc(x.id) + '"><div class="rm-body"><div class="rm-top"><b>' + who + '</b><span class="chip">' + '★'.repeat(x.s || 0) + '</span>' + (x.tg ? '<small>' + esc(x.tg) + '</small>' : '') + (x.hide ? '<span class="chip st-ban">ซ่อนอยู่</span>' : '') + '</div>' +
          (x.t ? '<div class="rva-t">' + esc(x.t) + '</div>' : '') + '<div class="rm-pl dim">' + (x.at ? new Date(x.at).toLocaleString('th-TH') : '') + (x.ed ? ' · แก้ไขแล้ว' : '') + '</div></div>' +
          '<div class="rm-act">' + (x.hide ? '<button class="btn ghost small" data-a="show">👁 แสดง</button>' : '<button class="btn ghost small" data-a="hide">🙈 ซ่อน</button>') + '<button class="btn ghost small danger" data-a="del">🗑 ลบ</button></div></div>';
      }).join('') : '<p class="hint">ยังไม่มีรีวิว</p>';
    });
  }
  function rvaAction(id, a, btn) {
    var o = {};
    if (a === 'hide' || a === 'show') { o['amath/reviews/' + id + '/hide'] = a === 'hide'; DB.update(o).then(function () { toast(a === 'hide' ? 'ซ่อนรีวิวแล้ว' : 'แสดงรีวิวแล้ว'); loadAdmReviews(); }, function (e) { toast('ไม่สำเร็จ: ' + (e.message || e), true); }); return; }
    if (a === 'del') armOrRun(btn, '🗑 ลบ', function () {
      DB.get('amath/revown/' + id).then(function (pid) {
        o['amath/reviews/' + id] = null; o['amath/revown/' + id] = null; if (pid) o['amath/myrev/' + pid] = null;
        return DB.update(o);
      }).then(function () { toast('ลบรีวิวแล้ว (เจ้าของเขียนรีวิวใหม่ได้)'); loadAdmReviews(); }, function (e) { toast('ไม่สำเร็จ: ' + (e.message || e), true); });
    });
  }

  /* ---------------- เริ่มต้น ---------------- */
  if (DB.local) { $('admMode').textContent = 'โหมดทดลองในเครื่อง: เข้าสู่ระบบด้วยอีเมลและรหัสผ่านอะไรก็ได้'; show('admMode', true); $('lgHint').textContent = 'ยังไม่ได้ใส่ค่าเชื่อมต่อ Firebase จึงทดลองได้เฉพาะในเครื่องนี้'; }
  $('lgGo').onclick = login;
  $('lgPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') login(); });
  $('admLogout').onclick = function () { DB.logout(); };
  $('clGo').onclick = claim;
  $('cfAllow').onchange = setAllow;
  $('mkGo').onclick = createRoom;
  $('stRefresh').onclick = function () { refresh(); loadLive(); };
  $('lmSave').onclick = saveLive;
  $('cnRun').onclick = function () { cleanOld(true); };
  bindProjector();
  $('mbRefresh').onclick = loadMembers;
  $('rvaRefresh').onclick = loadAdmReviews;
  $('rvaList').addEventListener('click', function (e) { var b = e.target.closest('[data-a]'), row = e.target.closest('[data-r]'); if (b && row) rvaAction(row.dataset.r, b.dataset.a, b); });
  $('toNew').onclick = function () { showToForm($('toForm').classList.contains('hidden')); };
  $('toCancel').onclick = function () { showToForm(false); };
  $('toCreate').onclick = createTour;
  $('toFmt').onchange = toFormSync; $('toTime').onchange = toFormSync;
  $('toLv').onchange = function () { if (+$('toTotal').value === ($('toLv').value === 'primary' ? 22 : 20)) $('toTotal').value = $('toLv').value === 'primary' ? 20 : 22; };
  $('toRefresh').onclick = loadTours;
  $('toList').addEventListener('click', function (e) { var b = e.target.closest('[data-t]'); if (b) { TO.id = b.dataset.t; TO.add = false; renderTours(); } });
  $('toView').addEventListener('click', function (e) { var b = e.target.closest('[data-a]'); if (b && TO.id) tourAction(b.dataset.a, b); });
  $('toView').addEventListener('input', function (e) { if (e.target.id === 'toFind') { TO.q = e.target.value; var pos = e.target.selectionStart; renderTour(); var f = $('toFind'); if (f) { f.focus(); f.setSelectionRange(pos, pos); } } });
  $('mbFind').addEventListener('input', function () { MB.shown = 50; renderMembers(); });
  $('mbMore').onclick = function () { MB.shown += 50; renderMembers(); };
  $('mbList').addEventListener('click', function (e) { var b = e.target.closest('[data-a]'), row = e.target.closest('[data-p]'); if (b && row) mbAction(row.dataset.p, b.dataset.a, b); });
  $('mbList').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('mb-name')) { var row = e.target.closest('[data-p]'); mbAction(row.dataset.p, 'saveName'); } });
  $('opRoleAdd').onclick = function () { addOpt('roles', 'opRoleNew'); };
  $('opStAdd').onclick = function () { addOpt('statuses', 'opStNew'); };
  $('opClsAdd').onclick = function () { addOpt('classes', 'opClsNew'); };
  $('opClsNew').addEventListener('keydown', function (e) { if (e.key === 'Enter') addOpt('classes', 'opClsNew'); });
  $('opRoleNew').addEventListener('keydown', function (e) { if (e.key === 'Enter') addOpt('roles', 'opRoleNew'); });
  $('opStNew').addEventListener('keydown', function (e) { if (e.key === 'Enter') addOpt('statuses', 'opStNew'); });
  [$('opRoles'), $('opSts'), $('opCls')].forEach(function (box) {
    box.addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) delOpt(b.dataset.kind, b.dataset.k, b); });
  });
  $('rmList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-del]'); if (!b) return;
    armOrRun(b, 'ลบ', function () { delRooms([b.dataset.del]); });
  });
  $('clEnded').onclick = function () {
    var b = this; armOrRun(b, '🧹 ลบห้องที่จบแล้ว', function () { delRooms(Object.keys(rooms).filter(function (k) { return info(k, rooms[k] || {}).st === 'ended'; })); });
  };
  $('clOld').onclick = function () {
    var b = this; armOrRun(b, '🧹 ลบห้องเก่าเกิน 24 ชม.', function () { delRooms(Object.keys(rooms).filter(function (k) { var x = info(k, rooms[k] || {}); return x.created && Date.now() - x.created > DAY; })); });
  };
  DB.onUser(onUser);
})();
