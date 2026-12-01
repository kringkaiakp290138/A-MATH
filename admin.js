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
      tx: function (p, fn) { return db.ref(p).transaction(fn, null, false).then(function (r) { return { committed: r.committed, val: r.snapshot.val() }; }); },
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
      tx: function (p, fn) { var t = load(), cur = getAt(t, p), r = fn(cur); if (r === undefined) return Promise.resolve({ committed: false, val: cur }); setAt(t, p, r); save(t); return Promise.resolve({ committed: true, val: getAt(t, p) }); },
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
    loadConfig(); refresh(); loadLive();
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
  var OPTS = { roles: null, statuses: null };
  function optKeys(o) { return Object.keys(o || {}).sort(function (a, b) { return (o[a].o || 0) - (o[b].o || 0); }); }
  function renderOpts() {
    [['roles', 'opRoles'], ['statuses', 'opSts']].forEach(function (x) {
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
  $('opRoleAdd').onclick = function () { addOpt('roles', 'opRoleNew'); };
  $('opStAdd').onclick = function () { addOpt('statuses', 'opStNew'); };
  $('opRoleNew').addEventListener('keydown', function (e) { if (e.key === 'Enter') addOpt('roles', 'opRoleNew'); });
  $('opStNew').addEventListener('keydown', function (e) { if (e.key === 'Enter') addOpt('statuses', 'opStNew'); });
  [$('opRoles'), $('opSts')].forEach(function (box) {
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
