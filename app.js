/* The Film Cabinet — Stages 1 to 5
   Part of The Field Station.
   Everything is stored on this device (IndexedDB). No accounts, no cloud.

   Stage 1  Roll inventory, frame logging, cameras, backup basics
   Stage 2  Contact sheet, search, sorting & filters, camera choice, finish early
   Stage 3  Developer handoff: lab tracking, lab sheet & canister label PDFs, costs
   Stage 4  Scans: attach the lab's photos and match them to frames
   Stage 5  Backups with scans, backup reminders, undo restore, storage tidy-up */
(function () {
  'use strict';

  /* =========================================================
     1. FIXED LISTS
     ========================================================= */
  var STATUSES = ['In inventory', 'Loaded in camera', 'Currently shooting', 'Finished', 'Sent for development', 'Developed and returned', 'Archived'];
  var STATUS_CLASS = {
    'In inventory': 'st-inv', 'Loaded in camera': 'st-loaded', 'Currently shooting': 'st-shooting',
    'Finished': 'st-finished', 'Sent for development': 'st-sent', 'Developed and returned': 'st-returned', 'Archived': 'st-archived'
  };
  var GROUPS = {
    all: { label: 'All', title: 'All rolls', match: null },
    inv: { label: 'Unused', title: 'Unused rolls', match: ['In inventory'] },
    loaded: { label: 'Loaded', title: 'Loaded rolls', match: ['Loaded in camera', 'Currently shooting'] },
    todev: { label: 'To develop', title: 'Waiting to develop', match: ['Finished'] },
    lab: { label: 'At lab', title: 'At the lab', match: ['Sent for development'] },
    back: { label: 'Returned', title: 'Returned', match: ['Developed and returned'] },
    arch: { label: 'Archived', title: 'Archived', match: ['Archived'] }
  };
  var GROUP_ORDER = ['all', 'inv', 'loaded', 'todev', 'lab', 'back', 'arch'];
  var SORTS = { newest: 'Newest first', oldest: 'Oldest first', recent: 'Recently used', stock: 'Film stock A–Z' };
  var APERTURES = ['f/1.4', 'f/1.7', 'f/2', 'f/2.8', 'f/4', 'f/5.6', 'f/8', 'f/11', 'f/16', 'f/22'];
  var SHUTTERS = ['B', '1s', '1/2', '1/4', '1/8', '1/15', '1/30', '1/60', '1/125', '1/250', '1/500', '1/1000'];
  var TAGS = ['landscape', 'portrait', 'wildlife', 'architecture', 'macro', 'street', 'botanical', 'night'];
  var CONDITIONS = ['sunny', 'overcast', 'golden hour', 'shade', 'indoors', 'night', 'rain', 'fog', 'snow'];
  var BRANDS = ['Kodak', 'Ilford', 'Fujifilm', 'CineStill', 'Lomography', 'Harman', 'Foma'];
  var FORMATS = ['35mm', '120', '110', '4x5'];
  var EXPOSURES = ['12', '24', '36'];
  var PROCESSES = ['C-41', 'B&W', 'E-6', 'ECN-2'];
  var PUSHES = ['Pull 1', 'Box speed', 'Push 1', 'Push 2', 'Push 3'];
  var SCAN_ORDERS = ['No scans', 'Standard scans', 'High-res scans', 'Prints + scans'];
  var STOCK_SUGGESTIONS = ['Portra 160', 'Portra 400', 'Portra 800', 'Gold 200', 'Ultramax 400', 'ColorPlus 200', 'Ektar 100', 'Tri-X 400', 'T-Max 100', 'T-Max 400', 'Ektachrome E100', 'HP5 Plus 400', 'FP4 Plus 125', 'Delta 100', 'Delta 400', 'Delta 3200', 'Pan F Plus 50', 'XP2 Super 400', 'Kentmere 400', 'Fujicolor 200', 'Superia X-TRA 400', 'Velvia 50', 'Provia 100F', '800T', '400D', '50D', 'Color Negative 400', 'Phoenix 200', 'Fomapan 100'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var BACKUP_DAYS = 14;

  var ICON_BACK = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 L6.5 10 L12.5 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_SEARCH = '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12.6 12.6 L17 17" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  function starIcon(size, fill, stroke) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" fill="' + fill + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="1.6" stroke-linejoin="round"' : '') + '/></svg>';
  }

  /* =========================================================
     2. SAVING ON THE DEVICE
     kv      the whole cabinet (rolls, frames, cameras) as one record
     scans   full-size scans, one record per photo
     thumbs  small previews of the scans, loaded when the app opens
     ========================================================= */
  var DB_NAME = 'film-cabinet';
  var useLocal = false;
  var dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = function () {
        var db = req.result;
        ['kv', 'scans', 'thumbs'].forEach(function (n) { if (!db.objectStoreNames.contains(n)) db.createObjectStore(n); });
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { db.close(); dbPromise = null; };
        db.onclose = function () { dbPromise = null; };
        resolve(db);
      };
      req.onerror = function () { dbPromise = null; reject(req.error); };
      req.onblocked = function () { toast('Close other Film Cabinet tabs, then reopen.'); };
    });
    return dbPromise;
  }
  function idb(store, mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode), out;
        var r = fn(tx.objectStore(store));
        if (r) r.onsuccess = function () { out = r.result; };
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }
  function idbGet(store, key) { return idb(store, 'readonly', function (s) { return s.get(key); }); }
  function idbPut(store, key, val) { return idb(store, 'readwrite', function (s) { s.put(val, key); }); }
  function idbDel(store, key) { return idb(store, 'readwrite', function (s) { s.delete(key); }); }
  function idbKeys(store) { return idb(store, 'readonly', function (s) { return s.getAllKeys(); }); }
  function idbEntries(store) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var out = {}, tx = db.transaction(store), req = tx.objectStore(store).openCursor();
        req.onsuccess = function () { var c = req.result; if (c) { out[c.key] = c.value; c.continue(); } };
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function loadData() {
    return idbGet('kv', 'data').then(function (d) { return d || null; }).catch(function () {
      useLocal = true;
      try { return JSON.parse(localStorage.getItem('film-cabinet-data') || 'null'); } catch (e) { return null; }
    });
  }
  var saving = Promise.resolve();
  function saveData(quiet) {
    data.updatedAt = new Date().toISOString();
    if (!quiet) data.changes = (data.changes || 0) + 1;
    var snapshot = JSON.parse(JSON.stringify(data));
    saving = saving.then(function () {
      if (useLocal) { localStorage.setItem('film-cabinet-data', JSON.stringify(snapshot)); return; }
      return idbPut('kv', 'data', snapshot);
    }).catch(function () { toast('Could not save. Make a backup soon.'); });
    askPersistent();
    return saving;
  }
  var askedPersist = false;
  function askPersistent() {
    if (askedPersist || !navigator.storage || !navigator.storage.persist) return;
    askedPersist = true;
    navigator.storage.persist().catch(function () {});
  }

  function freshData() {
    return {
      app: 'the-film-cabinet', version: 2, nextRollNum: 1,
      defaultCameraId: 'cam-1', nextCameraNum: 2,
      cameras: [{ id: 'cam-1', name: 'Pentax K1000', format: '35mm' }],
      rolls: [], lastBackup: null, changes: 0,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
  }
  function migrate(d) {
    d.version = 2;
    d.cameras = d.cameras || [];
    d.rolls = d.rolls || [];
    d.changes = d.changes || 0;
    d.rolls.forEach(function (r) {
      r.frames = r.frames || {};
      r.scans = r.scans || {};
      if (r.lab === undefined) r.lab = null;
    });
    if (!d.cameras.length) d.cameras = freshData().cameras;
    if (!getCameraIn(d, d.defaultCameraId)) d.defaultCameraId = d.cameras[0].id;
    return d;
  }

  /* ---------- Scan previews kept in memory ---------- */
  var thumbs = {};
  function loadThumbs() {
    if (useLocal) return Promise.resolve();
    return idbEntries('thumbs').then(function (all) { thumbs = all || {}; }).catch(function () {});
  }

  /* =========================================================
     3. SMALL HELPERS
     ========================================================= */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function rollIdFor(num) { return 'FC-' + pad(num, 3); }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
  function fmtDate(iso) {
    if (!iso) return '—';
    var p = String(iso).slice(0, 10).split('-');
    if (p.length < 3) return iso;
    return MONTHS[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0];
  }
  function fmtStamp(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var h = d.getHours(), ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    return MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() + ' · ' + h + ':' + pad(d.getMinutes(), 2) + ' ' + ap;
  }
  function toLocalInput(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d)) d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2) + 'T' + pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2);
  }
  function daysSince(iso) {
    if (!iso) return null;
    var p = String(iso).slice(0, 10).split('-');
    var then = new Date(+p[0], +p[1] - 1, +p[2]), now = new Date();
    now = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((now - then) / 86400000);
  }
  function money(n) { n = +n || 0; return '$' + n.toFixed(2).replace(/\.00$/, ''); }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, '')); return isNaN(n) ? 0 : n; }
  function getRoll(id) { for (var i = 0; i < data.rolls.length; i++) if (data.rolls[i].id === id) return data.rolls[i]; return null; }
  function getCameraIn(d, id) { for (var i = 0; i < d.cameras.length; i++) if (d.cameras[i].id === id) return d.cameras[i]; return null; }
  function getCamera(id) { return getCameraIn(data, id); }
  function defaultCamera() { return getCamera(data.defaultCameraId) || data.cameras[0] || { id: '', name: 'Camera', format: '' }; }
  function frameCount(roll) { return Object.keys(roll.frames || {}).length; }
  function nextFree(roll, after) {
    var start = after || 0, i;
    for (i = start + 1; i <= roll.exp; i++) if (!roll.frames[i]) return i;
    for (i = 1; i <= roll.exp; i++) if (!roll.frames[i]) return i;
    return null;
  }
  function inGroup(roll, g) { var m = GROUPS[g].match; return !m || m.indexOf(roll.status) >= 0; }
  function isLoaded(roll) { return roll.status === 'Loaded in camera' || roll.status === 'Currently shooting'; }
  function rollName(roll) { return (roll.brand ? roll.brand + ' ' : '') + roll.stock; }
  function shortName(roll) { return String(roll.stock || '').toUpperCase(); }
  function statusTag(st) { return '<span class="tag ' + (STATUS_CLASS[st] || '') + '">' + esc(st) + '</span>'; }
  function guessIso(stock) {
    var m = String(stock || '').match(/(\d{2,4})(?!.*\d)/);
    if (!m) return '';
    var n = +m[1];
    return (n >= 3 && n <= 6400) ? String(n) : '';
  }
  function guessProcess(r) {
    var s = ((r.brand || '') + ' ' + (r.stock || '')).toLowerCase();
    if (/xp2|bw400cn|phoenix/.test(s)) return 'C-41';
    if (/vision3|5207|5219|5203|5213|250d|500t|ecn/.test(s)) return 'ECN-2';
    if (/ektachrome|e100|velvia|provia|slide|chrome/.test(s)) return 'E-6';
    if (/tri-x|t-max|tmax|hp5|fp4|delta|pan f|kentmere|fomapan|acros|rpx|ortho|double-x|b&w|bw |ilford|foma|silberra|lomography (earl grey|lady grey|potsdam|berlin)/.test(s)) return 'B&W';
    return 'C-41';
  }
  function byTimeDesc(a, b) { return (b.time || '').localeCompare(a.time || ''); }
  function scanId(r, n) { var id = r.scans && r.scans[n]; return id && thumbs[id] ? id : null; }
  function scanCount(r) { var c = 0; for (var k in (r.scans || {})) if (scanId(r, k)) c++; return c; }
  function uid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function labsUsed() {
    var seen = [];
    data.rolls.slice().sort(function (a, b) { return ((b.lab && b.lab.sent) || '').localeCompare((a.lab && a.lab.sent) || ''); }).forEach(function (r) {
      if (r.lab && r.lab.name && seen.indexOf(r.lab.name) < 0) seen.push(r.lab.name);
    });
    return seen;
  }
  function lastLab() {
    var best = null;
    data.rolls.forEach(function (r) { if (r.lab && r.lab.sent && (!best || r.lab.sent > best.sent)) best = r.lab; });
    return best;
  }
  function frameMatches(r, n, f, q) {
    if (!q) return true;
    var hay = [r.id, rollName(r), 'frame ' + n, f.subject, f.location, f.notes, f.lens, f.filters, f.conditions, (f.tags || []).join(' ')].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return !w || hay.indexOf(w) >= 0; });
  }
  function rollMatches(r, q) {
    if (!q) return true;
    var bits = [r.id, rollName(r), r.format, r.iso && 'iso ' + r.iso, r.notes, r.store, r.cameraName, r.lab && r.lab.name, r.lab && r.lab.order];
    Object.keys(r.frames).forEach(function (k) { var f = r.frames[k]; bits.push(f.subject, f.location, f.notes); });
    var hay = bits.join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return !w || hay.indexOf(w) >= 0; });
  }

  /* =========================================================
     4. APP STATE
     ========================================================= */
  var data = null;
  var ui = {
    screen: 'dash', stack: [], rollId: null,
    group: 'all', fmt: 'all', stock: 'all', cam: 'all', sort: 'newest', q: '',
    rollView: 'strip', noteFilter: 'all',
    findQ: '', findFav: false, findTag: '', findScans: false,
    sheet: null,       // quick log card: { rollId, n, draft, isNew, locFrom }
    picker: null,      // small pop-up cards
    form: null,        // add/edit roll form draft
    labForm: null,     // send-to-lab / returned form draft
    match: null,       // scan matching: { rollId, items, start, reverse }
    viewer: null,      // full-size scan: { rollId, n }
    busy: '',
    canUndoRestore: false,
    toast: ''
  };
  var scrollMem = {};
  var appEl = document.getElementById('app');

  function go(screen, opts) {
    rememberScroll();
    ui.stack.push({ screen: ui.screen, rollId: ui.rollId });
    ui.screen = screen;
    if (opts) for (var k in opts) ui[k] = opts[k];
    scrollMem[screenKey()] = 0;
    render();
  }
  function goBack() {
    rememberScroll();
    var prev = ui.stack.pop() || { screen: 'dash' };
    ui.screen = prev.screen; ui.rollId = prev.rollId;
    render();
  }
  function screenKey() { return ui.screen + ':' + (ui.rollId || '') + ':' + ui.group; }
  function rememberScroll() { var s = appEl.querySelector('.screen'); if (s) scrollMem[screenKey()] = s.scrollTop; }

  var toastTimer = null;
  function toast(msg) {
    ui.toast = msg;
    var el = appEl.querySelector('.toast');
    if (el) { el.textContent = msg; } else { appEl.insertAdjacentHTML('beforeend', '<div class="toast" role="status">' + esc(msg) + '</div>'); }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast = ''; var t = appEl.querySelector('.toast'); if (t) t.remove(); }, 2800);
  }
  function setBusy(msg) {
    ui.busy = msg;
    var el = appEl.querySelector('.busy');
    if (!msg) { if (el) el.remove(); return; }
    if (el) el.querySelector('.busytext').textContent = msg;
    else appEl.insertAdjacentHTML('beforeend', busyHtml());
  }
  function busyHtml() { return '<div class="busy" role="status"><div class="busybox"><div class="spinner"></div><div class="busytext">' + esc(ui.busy) + '</div></div></div>'; }

  /* =========================================================
     5. SCREENS
     ========================================================= */
  function render() {
    var html = '';
    if (ui.screen === 'dash') html = viewDash();
    else if (ui.screen === 'inv') html = viewInventory();
    else if (ui.screen === 'roll') html = viewRoll();
    else if (ui.screen === 'form') html = viewForm();
    else if (ui.screen === 'lab') html = viewLabForm();
    else if (ui.screen === 'match') html = viewMatch();
    else if (ui.screen === 'find') html = viewFind();
    else if (ui.screen === 'cams') html = viewCameras();
    else if (ui.screen === 'data') html = viewData();
    if (ui.sheet) html += viewSheet();
    if (ui.viewer) html += viewViewer();
    if (ui.picker) html += viewPicker();
    if (ui.busy) html += busyHtml();
    if (ui.toast) html += '<div class="toast" role="status">' + esc(ui.toast) + '</div>';
    appEl.innerHTML = html;
    var s = appEl.querySelector('.screen');
    if (s && scrollMem[screenKey()]) s.scrollTop = scrollMem[screenKey()];
    afterRender();
  }

  function backButton(label) {
    return '<button class="back" data-a="back">' + ICON_BACK + esc(label || 'Back') + '</button>';
  }
  function prevLabel() {
    var prev = ui.stack[ui.stack.length - 1];
    if (!prev || prev.screen === 'dash') return 'Cabinet';
    if (prev.screen === 'inv') return GROUPS[ui.group].title;
    if (prev.screen === 'roll') return prev.rollId || 'Roll';
    if (prev.screen === 'find') return 'Search';
    return 'Back';
  }
  function thumbImg(id, cls) { return '<img class="' + (cls || 'thumb') + '" src="' + thumbs[id] + '" alt="">'; }

  /* ---------- Dashboard ---------- */
  function backupNudge() {
    if (!data.rolls.length || !data.changes) return '';
    var days = daysSince(data.lastBackup);
    var due = data.lastBackup ? days >= BACKUP_DAYS : data.changes >= 8;
    if (!due) return '';
    var line = data.lastBackup ? 'Last backup ' + days + ' days ago' : 'You have never made a backup';
    return '<button class="nudge" data-a="go" data-s="data"><span class="kicker" style="color:var(--bg)">Backup reminder</span><span class="nt">' + esc(line) + ', with ' + data.changes + ' change' + (data.changes === 1 ? '' : 's') + ' since. Tap to save one.</span></button>';
  }
  function viewDash() {
    var rolls = data.rolls;
    function count(g) { return rolls.filter(function (r) { return inGroup(r, g); }).length; }
    var tiles = [
      ['all', 'Owned', 'var(--text)'], ['loaded', 'Loaded', 'var(--safelight)'], ['todev', 'To develop', 'var(--gold)'],
      ['lab', 'At lab', 'var(--rose)'], ['back', 'Returned', 'var(--text)']
    ].map(function (t) {
      var c = count(t[0]);
      return '<button class="tile" data-a="openGroup" data-g="' + t[0] + '" aria-label="' + c + ' ' + t[1] + '. Show these rolls"><div class="n" style="color:' + t[2] + '">' + c + '</div><div class="l">' + t[1].toUpperCase() + ' ›</div></button>';
    }).join('');
    tiles += '<button class="tile" data-a="go" data-s="cams"><div class="n" style="color:var(--sage)">' + data.cameras.length + '</div><div class="l">CAMERAS ›</div></button>';

    var loaded = rolls.filter(isLoaded).sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });
    var cams = loaded.map(function (r) {
      var n = frameCount(r), nx = nextFree(r);
      var start = Math.max(1, Math.min((nx || r.exp) - 9, r.exp - 11));
      var strip = '';
      for (var i = start; i < start + 12 && i <= r.exp; i++) strip += '<div class="' + (r.frames[i] ? 'done' : '') + (i === nx ? ' next' : '') + '"></div>';
      return '<div class="incam">' +
        '<div class="kicker" style="color:var(--safelight);font-size:10px">● In the camera · ' + esc(r.cameraName || '') + '</div>' +
        '<div class="topline" style="align-items:baseline;margin-top:6px"><span class="id">' + esc(r.id) + '</span><span class="serif" style="font-size:18px;text-align:right">' + esc(rollName(r)) + '</span></div>' +
        '<div class="strip">' + strip + '</div>' +
        '<div class="small muted" style="margin-top:6px;font-size:11px">' + n + ' / ' + r.exp + ' LOGGED · ' + (r.exp - n) + ' TO GO</div>' +
        '<div class="grid2" style="margin-top:12px"><button class="btn" data-a="openRoll" data-id="' + esc(r.id) + '">Open roll</button>' +
        '<button class="btn primary" data-a="logNext" data-id="' + esc(r.id) + '">' + (nx ? 'Log frame ' + nx : 'Roll full') + '</button></div></div>';
    }).join('');

    var atLab = rolls.filter(function (r) { return r.status === 'Sent for development'; }).sort(function (a, b) { return ((a.lab && a.lab.sent) || '').localeCompare((b.lab && b.lab.sent) || ''); });
    var labHtml = atLab.map(function (r) {
      var d = r.lab && r.lab.sent ? daysSince(r.lab.sent) : null;
      return '<button class="row" data-a="openRoll" data-id="' + esc(r.id) + '"><span class="num" style="width:auto;min-width:58px">' + esc(r.id) + '</span><span class="main"><span class="t">' + esc(rollName(r)) + '</span>' +
        '<span class="m">' + esc([(r.lab && r.lab.name) || 'Lab', d != null ? (d === 0 ? 'sent today' : d + (d === 1 ? ' day' : ' days') + ' out') : ''].filter(Boolean).join(' · ').toUpperCase()) + '</span></span></button>';
    }).join('');

    var recent = [];
    rolls.forEach(function (r) { Object.keys(r.frames).forEach(function (k) { var f = r.frames[k]; recent.push({ r: r, n: +k, f: f, time: f.time }); }); });
    recent.sort(byTimeDesc);
    var recentHtml = recent.slice(0, 5).map(function (x) {
      var sid = scanId(x.r, x.n);
      return '<button class="row" data-a="editFrame" data-id="' + esc(x.r.id) + '" data-n="' + x.n + '">' +
        (sid ? thumbImg(sid, 'rowthumb') : '<span class="num">' + pad(x.n, 2) + '</span>') + '<span class="main"><span class="t">' + esc(x.f.subject) + '</span>' +
        '<span class="m">' + esc([x.r.id + (sid ? ' #' + x.n : ''), x.f.location].filter(Boolean).join(' · ').toUpperCase()) + '</span></span></button>';
    }).join('');

    var body = '';
    if (ui.canUndoRestore) {
      body += '<div class="nudge" style="cursor:default"><span class="kicker" style="color:var(--bg)">Backup restored</span><span class="nt">Not what you expected? You can put back what was here before.</span>' +
        '<span class="grid2" style="margin-top:10px"><button class="btn" style="height:44px;border-color:var(--bg);color:var(--bg)" data-a="keepRestore">Keep it</button><button class="btn" style="height:44px;background:var(--bg);color:var(--gold);border-color:var(--bg)" data-a="undoRestore">Undo restore</button></span></div>';
    }
    body += backupNudge();
    if (!rolls.length) {
      body += '<div class="empty"><p>The cabinet is empty. Add your first roll and it becomes FC-001.</p><button class="btn primary" data-a="newRoll">+ Add a roll</button></div>';
    } else {
      body += cams;
      if (!loaded.length) body += '<div class="empty"><p>Nothing in the camera. Open an unused roll to load it.</p><button class="btn gold" data-a="openGroup" data-g="inv">See unused rolls</button></div>';
      if (labHtml) body += '<div class="section kicker" style="color:var(--rose)">At the lab</div><div class="list">' + labHtml + '</div>';
      if (recentHtml) body += '<div class="section kicker">Recent frames</div><div class="list">' + recentHtml + '</div>';
      body += '<div class="grid2" style="margin-top:16px"><button class="btn dashed" data-a="openGroup" data-g="all">All ' + rolls.length + ' rolls ›</button><button class="btn dashed" data-a="openFind">' + ICON_SEARCH + ' Search frames</button></div>';
    }
    var backupLine = data.lastBackup ? 'Last backup ' + fmtDate(data.lastBackup) : (rolls.length ? 'No backup yet' : 'Backup & data');
    return '<div class="screen">' +
      '<div class="edgemarks"><span>▸ 14A</span><span>SAFELIGHT ON</span><span>15 ▸</span></div>' +
      '<h1 class="title">The Film <em>Cabinet</em></h1>' +
      '<div class="sub">DARKROOM LEDGER · THE FIELD STATION</div>' +
      '<div class="tiles">' + tiles + '</div>' + body +
      '<button class="btn dashed" style="margin-top:10px;color:var(--muted)" data-a="go" data-s="data">' + esc(backupLine) + ' ›</button>' +
      '</div>' +
      '<div class="bar two"><button class="btn" data-a="newRoll">+ Roll</button><button class="btn primary" data-a="quickFrame">+ Frame</button></div>';
  }

  /* ---------- Inventory ---------- */
  function invFiltered() {
    var list = data.rolls.filter(function (r) {
      return inGroup(r, ui.group) && (ui.fmt === 'all' || r.format === ui.fmt) && (ui.stock === 'all' || rollName(r) === ui.stock) &&
        (ui.cam === 'all' || r.cameraName === ui.cam) && rollMatches(r, ui.q);
    });
    var sorters = {
      newest: function (a, b) { return b.num - a.num; },
      oldest: function (a, b) { return a.num - b.num; },
      recent: function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); },
      stock: function (a, b) { return rollName(a).localeCompare(rollName(b)) || a.num - b.num; }
    };
    return list.sort(sorters[ui.sort] || sorters.newest);
  }
  function invRowsHtml(list) {
    var rows = list.map(function (r) {
      var bits = [r.format, r.exp + ' exp'];
      var n = frameCount(r);
      if (n) bits.push(n + ' logged');
      if (r.cameraName && r.status !== 'In inventory') bits.push(r.cameraName);
      if (r.status === 'In inventory' && r.expiry) bits.push('exp. ' + fmtDate(r.expiry));
      if (r.status === 'Sent for development' && r.lab) {
        if (r.lab.name) bits.push(r.lab.name);
        var d = daysSince(r.lab.sent); if (d != null) bits.push(d + 'd out');
      }
      var sc = scanCount(r); if (sc) bits.push(sc + ' scans');
      return '<button class="row solid" data-a="openRoll" data-id="' + esc(r.id) + '"><span class="main"><span class="rid">' + esc(r.id) + '</span>' +
        '<span class="t" style="font-size:18px">' + esc(rollName(r)) + '</span><span class="m">' + esc(bits.join(' · ')) + '</span></span>' + statusTag(r.status) + '</button>';
    }).join('');
    return rows || '<div class="serif muted" style="padding:22px 0;font-style:italic;font-size:18px">' + (ui.q ? 'No rolls match “' + esc(ui.q) + '”.' : 'Nothing in this drawer.') + '</div>';
  }
  function viewInventory() {
    var rolls = data.rolls;
    var formats = [], stocks = [], cams = [];
    rolls.forEach(function (r) {
      if (formats.indexOf(r.format) < 0) formats.push(r.format);
      var nm = rollName(r); if (stocks.indexOf(nm) < 0) stocks.push(nm);
      if (r.cameraName && cams.indexOf(r.cameraName) < 0) cams.push(r.cameraName);
    });
    stocks.sort(); cams.sort();
    if (ui.fmt !== 'all' && formats.indexOf(ui.fmt) < 0) ui.fmt = 'all';
    if (ui.stock !== 'all' && stocks.indexOf(ui.stock) < 0) ui.stock = 'all';
    if (ui.cam !== 'all' && cams.indexOf(ui.cam) < 0) ui.cam = 'all';
    var list = invFiltered();

    var groupChips = GROUP_ORDER.map(function (g) {
      var c = rolls.filter(function (r) { return inGroup(r, g); }).length;
      return '<button class="chip' + (ui.group === g ? ' on' : '') + '" aria-pressed="' + (ui.group === g) + '" data-a="setGroup" data-g="' + g + '">' + GROUPS[g].label.toUpperCase() + ' ' + c + '</button>';
    }).join('');
    var fmtChips = formats.length > 1 ? '<div class="chips" style="margin-top:8px">' + ['all'].concat(formats).map(function (f) {
      return '<button class="chip' + (ui.fmt === f ? ' on' : '') + '" data-a="setFmt" data-f="' + esc(f) + '" style="height:36px;font-weight:400">' + (f === 'all' ? 'ALL FORMATS' : esc(f)) + '</button>';
    }).join('') + '</div>' : '';
    var selects = '';
    if (stocks.length > 1) selects += '<label class="field" style="margin-top:10px"><span class="lab">Film stock</span><select class="input" data-change="setStock"><option value="all">All stocks</option>' +
      stocks.map(function (s) { return '<option' + (ui.stock === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>';
    if (cams.length > 1) selects += '<label class="field" style="margin-top:10px"><span class="lab">Camera</span><select class="input" data-change="setCam"><option value="all">All cameras</option>' +
      cams.map(function (s) { return '<option' + (ui.cam === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>';
    selects += '<label class="field" style="margin-top:10px"><span class="lab">Sort</span><select class="input" data-change="setSort">' +
      Object.keys(SORTS).map(function (k) { return '<option value="' + k + '"' + (ui.sort === k ? ' selected' : '') + '>' + SORTS[k] + '</option>'; }).join('') + '</select></label>';

    var labelBtn = list.length ? '<button class="btn" style="margin-top:10px" data-a="labelsPdf">Canister labels for these ' + list.length + ' (PDF)</button>' : '';
    return '<div class="screen nobar">' + backButton('Cabinet') +
      '<div class="kicker" style="font-size:10px;margin-top:6px">Roll inventory</div>' +
      '<h1 class="page">' + esc(GROUPS[ui.group].title) + '</h1>' +
      '<div class="small muted" style="margin-top:4px" id="inv-count">' + list.length + (list.length === 1 ? ' roll' : ' rolls') + '</div>' +
      '<div class="chips scroll" style="margin-top:12px">' + groupChips + '</div>' + fmtChips +
      '<div class="searchbox">' + ICON_SEARCH + '<input class="input" id="inv-q" type="search" value="' + esc(ui.q) + '" placeholder="Search rolls, stocks, places" autocomplete="off" enterkeyhint="search"></div>' +
      '<details class="filters"' + (ui.stock !== 'all' || ui.cam !== 'all' || ui.sort !== 'newest' ? ' open' : '') + '><summary>Filter &amp; sort</summary>' + selects + '</details>' +
      '<div style="margin-top:14px;border-top:1px solid var(--line)" id="inv-list">' + invRowsHtml(list) + '</div>' +
      '<button class="btn dashed" style="margin-top:16px" data-a="newRoll">+ Add a roll</button>' + labelBtn +
      '</div>';
  }

  /* ---------- Search frames (Stage 2) ---------- */
  function findResults() {
    var out = [];
    data.rolls.forEach(function (r) {
      Object.keys(r.frames).forEach(function (k) {
        var f = r.frames[k];
        if (ui.findFav && !f.fav) return;
        if (ui.findTag && (f.tags || []).indexOf(ui.findTag) < 0) return;
        if (ui.findScans && !scanId(r, k)) return;
        if (!frameMatches(r, k, f, ui.findQ)) return;
        out.push({ r: r, n: +k, f: f, time: f.time });
      });
    });
    return out.sort(byTimeDesc);
  }
  function findRowsHtml(list) {
    if (!list.length) return '<div class="serif muted" style="padding:22px 0;font-style:italic;font-size:18px">' + (frameTotal() ? 'No frames match.' : 'No frames logged yet.') + '</div>';
    return list.slice(0, 200).map(function (x) {
      var sid = scanId(x.r, x.n), f = x.f;
      var meta = [x.r.id + ' #' + x.n, f.location, f.ap, f.sh].filter(Boolean).join(' · ');
      return '<button class="row" data-a="editFrame" data-id="' + esc(x.r.id) + '" data-n="' + x.n + '">' +
        (sid ? thumbImg(sid, 'rowthumb') : '<span class="num">' + pad(x.n, 2) + '</span>') +
        '<span class="main"><span class="t">' + esc(f.subject) + (f.fav ? '<span style="color:var(--gold)"> ★</span>' : '') + '</span><span class="m">' + esc(meta.toUpperCase()) + '</span>' +
        (f.notes ? '<span class="note">“' + esc(f.notes) + '”</span>' : '') + '<span class="time">' + esc(fmtStamp(f.time)) + '</span></span></button>';
    }).join('') + (list.length > 200 ? '<div class="hint">Showing the newest 200. Type more to narrow it down.</div>' : '');
  }
  function frameTotal() { var n = 0; data.rolls.forEach(function (r) { n += frameCount(r); }); return n; }
  function viewFind() {
    var list = findResults();
    var chips = '<button class="chip' + (ui.findFav ? ' on' : '') + '" data-a="findFav">★ FAVORITES</button>' +
      '<button class="chip' + (ui.findScans ? ' on' : '') + '" data-a="findScans">HAS SCAN</button>' +
      TAGS.map(function (t) { return '<button class="chip' + (ui.findTag === t ? ' on' : '') + '" data-a="findTag" data-v="' + t + '">' + t.toUpperCase() + '</button>'; }).join('');
    return '<div class="screen nobar">' + backButton('Cabinet') +
      '<div class="kicker" style="font-size:10px;margin-top:6px">Every roll</div><h1 class="page">Search frames</h1>' +
      '<div class="searchbox">' + ICON_SEARCH + '<input class="input" id="find-q" type="search" value="' + esc(ui.findQ) + '" placeholder="heron, Castlewood, f/8…" autocomplete="off" enterkeyhint="search"></div>' +
      '<div class="chips scroll" style="margin-top:10px">' + chips + '</div>' +
      '<div class="small muted" style="margin-top:10px" id="find-count">' + list.length + (list.length === 1 ? ' frame' : ' frames') + '</div>' +
      '<div class="list" id="find-list">' + findRowsHtml(list) + '</div></div>';
  }

  /* ---------- Roll page ---------- */
  function labCardHtml(r) {
    var L = r.lab;
    var sc = scanCount(r);
    var id = esc(r.id);
    var tools = '<div class="grid2" style="margin-top:10px"><button class="btn" data-a="labSheet" data-id="' + id + '">Lab sheet PDF</button><button class="btn" data-a="csvRoll" data-id="' + id + '">Roll CSV</button></div>';
    if (r.status === 'In inventory' || isLoaded(r)) {
      return '<div class="box">Not sent yet. When the roll is finished, tap <b style="color:var(--gold)">Send to lab</b> to log the lab, process and order number, and print a lab sheet.</div>' + (frameCount(r) ? tools : '');
    }
    if (!L) {
      return '<div class="box" style="color:var(--text)">' + (r.status === 'Finished' ? 'Finished and waiting to go out.' : 'No lab details saved for this roll.') + '</div>' +
        '<button class="btn gold" style="margin-top:10px" data-a="openLab" data-id="' + id + '" data-mode="' + (r.status === 'Finished' ? 'send' : 'edit') + '">' + (r.status === 'Finished' ? 'Send to lab ›' : 'Add lab details') + '</button>' + tools;
    }
    var facts = [
      ['Lab', L.name || '—'], ['Process', [L.process, L.push && L.push !== 'Box speed' ? L.push : ''].filter(Boolean).join(' · ') || '—'], ['Ordered', L.scansOrder || '—'],
      ['Sent', fmtDate(L.sent)], ['Order #', L.order || '—'], ['Cost', L.cost ? money(L.cost) : '—']
    ];
    if (r.status === 'Developed and returned' || r.status === 'Archived' || L.returned) facts.push(['Returned', fmtDate(L.returned)], ['Turnaround', L.sent && L.returned ? (daysSince(L.sent) - daysSince(L.returned)) + ' days' : '—'], ['Scans', sc + ' / ' + r.exp]);
    var out = r.status === 'Sent for development' && L.sent ? daysSince(L.sent) : null;
    return '<div class="label" style="margin-top:8px">' +
      (out != null ? '<div class="kicker" style="color:var(--rose)">● At the lab · ' + (out === 0 ? 'sent today' : out + (out === 1 ? ' day' : ' days')) + '</div>' : '') +
      '<div class="facts" style="border-top:0;margin-top:0;padding-top:' + (out != null ? '8px' : '0') + '">' + facts.map(function (e) { return '<div><div class="k">' + e[0].toUpperCase() + '</div><div class="v">' + esc(e[1]) + '</div></div>'; }).join('') + '</div>' +
      (L.notes ? '<div class="small muted" style="margin-top:10px;line-height:1.5">' + esc(L.notes) + '</div>' : '') +
      '<button class="btn dashed" style="margin-top:12px;height:42px" data-a="openLab" data-id="' + id + '" data-mode="edit">Edit lab details</button></div>' + tools;
  }
  function viewRoll() {
    var r = getRoll(ui.rollId);
    if (!r) { ui.screen = 'dash'; return viewDash(); }
    var keys = Object.keys(r.frames).map(Number).sort(function (a, b) { return a - b; });
    var nx = nextFree(r);
    var shooting = isLoaded(r) || r.status === 'In inventory';
    var favs = keys.filter(function (k) { return r.frames[k].fav; }).length;
    var sc = scanCount(r);
    var id = esc(r.id);

    var tracker;
    if (ui.rollView === 'sheet') {
      var cards = '';
      for (var j = 1; j <= r.exp; j++) {
        var fj = r.frames[j], sid = scanId(r, j);
        cards += '<button class="cs' + (fj ? ' done' : '') + (sid ? ' has' : '') + (isLoaded(r) && j === nx ? ' next' : '') + '" data-a="editFrame" data-id="' + id + '" data-n="' + j + '" aria-label="Frame ' + j + (fj ? ': ' + esc(fj.subject) : ', empty') + '">' +
          (sid ? thumbImg(sid, 'csimg') : '') + '<span class="csn">' + j + (fj && fj.fav ? ' ★' : '') + '</span>' +
          (!sid && fj ? '<span class="cst">' + esc(fj.subject) + '</span>' : '') + '</button>';
      }
      tracker = '<div class="contact">' + cards + '</div>';
    } else {
      var cells = '';
      for (var i = 1; i <= r.exp; i++) {
        var f = r.frames[i];
        var cls = 'frame' + (f ? ' done' : '') + (isLoaded(r) && i === nx ? ' next' : '') + (scanId(r, i) ? ' scanned' : '');
        cells += '<button class="' + cls + '" data-a="editFrame" data-id="' + id + '" data-n="' + i + '" aria-label="Frame ' + i + (f ? ': ' + esc(f.subject) : ', empty') + '">' + i +
          (f && f.fav ? starIcon(10, 'var(--terra)') : '') + '</button>';
      }
      var edge = [shortName(r), r.id, String(r.format).toUpperCase(), r.exp + ' EXP', shortName(r), r.id, String(r.format).toUpperCase()].join('  ▸ ');
      tracker = '<div class="film"><div class="sprockets"></div><div class="edge">' + esc(edge) + '</div><div class="frames">' + cells + '</div><div class="sprockets" style="background-position:0 3px"></div></div>' +
        '<div class="legend"><span><i class="d"></i>logged</span><span><i></i>empty</span>' + (isLoaded(r) ? '<span><i class="x"></i>up next</span>' : '') + (sc ? '<span><i class="s"></i>scan</span>' : '') + '</div>';
    }
    var seg = '<div class="seg" role="group" aria-label="Frame view"><button class="' + (ui.rollView !== 'sheet' ? 'on' : '') + '" data-a="rollView" data-v="strip">STRIP</button><button class="' + (ui.rollView === 'sheet' ? 'on' : '') + '" data-a="rollView" data-v="sheet">CONTACT SHEET</button></div>';

    var shown = ui.noteFilter === 'fav' ? keys.filter(function (k) { return r.frames[k].fav; }) : keys;
    var notes = shown.map(function (k) {
      var f = r.frames[k], sid = scanId(r, k);
      var meta = [f.location, f.lens, f.ap, f.sh, f.ec, f.filters, f.conditions, (f.tags || []).join(', ')].filter(Boolean).join(' · ');
      return '<button class="row" data-a="editFrame" data-id="' + id + '" data-n="' + k + '">' + (sid ? '<span class="rowthumbwrap">' + thumbImg(sid, 'rowthumb') + '<span class="num">' + pad(k, 2) + '</span></span>' : '<span class="num">' + pad(k, 2) + '</span>') + '<span class="main">' +
        '<span class="t">' + esc(f.subject) + (f.fav ? '<span style="color:var(--safelight)"> ★</span>' : '') + '</span>' +
        (meta ? '<span class="m">' + esc(meta.toUpperCase()) + '</span>' : '') +
        (f.notes ? '<span class="note">“' + esc(f.notes) + '”</span>' : '') +
        '<span class="time">' + esc(fmtStamp(f.time)) + '</span></span></button>';
    }).join('');
    var noteChips = favs ? '<div class="chips" style="margin-top:8px"><button class="chip' + (ui.noteFilter !== 'fav' ? ' on' : '') + '" data-a="noteFilter" data-v="all" style="height:34px">ALL ' + keys.length + '</button><button class="chip' + (ui.noteFilter === 'fav' ? ' on' : '') + '" data-a="noteFilter" data-v="fav" style="height:34px">★ FAVORITES ' + favs + '</button></div>' : '';

    var extra = [];
    if (r.purchaseDate) extra.push(['Bought', fmtDate(r.purchaseDate)]);
    if (r.price) extra.push(['Price', '$' + r.price]);
    if (r.store) extra.push(['From', r.store]);
    if (r.expiry) extra.push(['Expires', fmtDate(r.expiry)]);
    var extraHtml = extra.length ? '<div class="facts">' + extra.map(function (e) { return '<div><div class="k">' + e[0].toUpperCase() + '</div><div class="v">' + esc(e[1]) + '</div></div>'; }).join('') + '</div>' : '';

    var bar;
    if (r.status === 'In inventory') bar = '<button class="btn gold tall" data-a="loadRoll" data-id="' + id + '">Load into ' + esc(data.cameras.length > 1 ? 'a camera ›' : defaultCamera().name) + '</button>';
    else if (isLoaded(r) && nx) bar = '<button class="btn primary tall" data-a="logNext" data-id="' + id + '">Log frame ' + nx + '</button>';
    else if (r.status === 'Finished') bar = '<button class="btn primary tall" data-a="openLab" data-id="' + id + '" data-mode="send">Send to lab ›</button>';
    else if (r.status === 'Sent for development') bar = '<button class="btn primary tall" data-a="openLab" data-id="' + id + '" data-mode="return">Back from the lab ›</button>';
    else if (r.status === 'Developed and returned' && sc < r.exp) bar = '<label class="btn primary tall filebtn">' + (sc ? 'Add more scans' : 'Add scans from the lab') + '<input type="file" accept="image/*" multiple data-change="scanFiles" data-id="' + id + '" hidden></label>';
    else bar = '<button class="btn tall" data-a="pickStatus" data-id="' + id + '">Update status ›</button>';

    var scansSection = '';
    if (!useLocal && (sc || r.status === 'Developed and returned' || r.status === 'Archived' || r.status === 'Sent for development')) {
      scansSection = '<div class="section kicker">Scans</div><div class="box">' +
        (sc ? sc + ' of ' + r.exp + ' frames have a scan. Tap a frame to see it full size.' : 'When the lab sends your scans, save them to Photos or Files, then add them here. They are matched to frames in order, and you can shift them before saving.') + '</div>' +
        '<div class="grid2" style="margin-top:10px"><label class="btn filebtn">' + (sc ? 'Add more' : 'Add scans') + '<input type="file" accept="image/*" multiple data-change="scanFiles" data-id="' + id + '" hidden></label>' +
        (sc ? '<button class="btn" data-a="viewFirstScan" data-id="' + id + '">View scans</button>' : '<button class="btn" data-a="rollView" data-v="sheet">Contact sheet</button>') + '</div>';
    }

    var more = '';
    if (isLoaded(r) && nx) more += '<button class="btn" style="margin-top:22px" data-a="askFinishEarly" data-id="' + id + '">Rewound early · mark finished</button>';
    if (r.status === 'Developed and returned') more += '<button class="btn" style="margin-top:' + (more ? '10' : '22') + 'px" data-a="archiveRoll" data-id="' + id + '">Archive this roll</button>';

    return '<div class="screen">' +
      '<div class="topline">' + backButton(prevLabel()) + '<button class="tag ' + STATUS_CLASS[r.status] + '" style="padding:8px 9px;font-family:inherit" data-a="pickStatus" data-id="' + id + '">' + esc(r.status) + ' ▾</button></div>' +
      '<div class="label">' +
      '<div class="topline" style="align-items:flex-start"><div><div class="small muted" style="font-size:10px;letter-spacing:2px">ROLL NO.</div><div class="bigid">' + id + '</div></div>' +
      '<div class="muted" style="text-align:right;font-size:11px;line-height:1.6">' + esc(r.format) + (r.iso ? ' · ISO ' + esc(r.iso) : '') + '<br>' + r.exp + ' EXPOSURES</div></div>' +
      '<div class="serif" style="font-size:26px;margin-top:4px">' + esc(rollName(r)) + '</div>' +
      '<div class="facts"><div><div class="k">CAMERA</div><div class="v">' + esc(r.cameraName || '—') + '</div></div>' +
      '<div><div class="k">LOADED</div><div class="v">' + fmtDate(r.loadedAt) + '</div></div>' +
      '<div><div class="k">FINISHED</div><div class="v">' + fmtDate(r.finishedAt) + '</div></div></div>' + extraHtml +
      (r.notes ? '<div class="serif" style="font-style:italic;color:var(--safelight);margin-top:10px;font-size:15px">“' + esc(r.notes) + '”</div>' : '') +
      '</div>' +
      '<div class="stats3"><div><div class="n">' + keys.length + '</div><div class="l">LOGGED</div></div>' +
      (sc ? '<div><div class="n" style="color:var(--sage)">' + sc + '</div><div class="l">SCANS</div></div>' : '<div><div class="n" style="color:var(--safelight)">' + (r.exp - keys.length) + '</div><div class="l">REMAINING</div></div>') +
      '<div><div class="n" style="color:var(--gold)">' + favs + '</div><div class="l">FAVORITES</div></div></div>' +
      '<div class="topline" style="align-items:center;margin-top:18px"><div class="kicker">Frames</div>' + seg + '</div>' +
      '<div class="serif muted" style="font-style:italic;font-size:14px;margin-top:6px">' + (shooting ? 'Tap a frame to log it.' : 'Tap a frame to see or edit it.') + '</div>' +
      tracker +
      '<div class="section kicker">Frame notes</div>' + noteChips + '<div class="list">' + (notes || '<div class="serif muted" style="padding:16px 0;font-style:italic;font-size:17px">No frames logged yet.</div>') + '</div>' +
      '<div class="section kicker">Development</div>' + labCardHtml(r) +
      scansSection + more +
      '<div class="grid2" style="margin-top:22px"><button class="btn" data-a="editRoll" data-id="' + id + '">Edit details</button><button class="btn danger" data-a="askDeleteRoll" data-id="' + id + '">Delete roll</button></div>' +
      '</div><div class="bar">' + bar + '</div>';
  }

  /* ---------- Add / edit roll ---------- */
  function newForm() {
    return { editing: null, brand: 'Kodak', stock: '', format: '35mm', iso: '', isoTouched: false, exp: '36', purchaseDate: todayISO(), price: '', store: '', expiry: '', notes: '', copies: 1 };
  }
  function chipRow(list, current, action) {
    return '<div class="chips" style="margin-top:8px">' + list.map(function (v) {
      return '<button type="button" class="chip' + (String(current) === String(v) ? ' on' : '') + '" data-a="' + action + '" data-v="' + esc(v) + '">' + esc(v) + '</button>';
    }).join('') + '</div>';
  }
  function viewForm() {
    var f = ui.form;
    var heading = f.editing ? 'Edit ' + f.editing : 'New roll';
    var copies = f.copies || 1;
    var idLine = f.editing ? 'Roll ID stays ' + f.editing + '.' :
      (copies > 1 ? 'These rolls will be ' + rollIdFor(data.nextRollNum) + ' to ' + rollIdFor(data.nextRollNum + copies - 1) + '.' : 'This roll will be ' + rollIdFor(data.nextRollNum) + '.') + ' IDs are never reused.';
    var copiesHtml = f.editing ? '' : '<div class="field"><span class="lab">How many of these?</span><div class="stepper"><button type="button" class="iconbtn" data-a="formCopies" data-v="-1" aria-label="One fewer">–</button><span class="sv">' + copies + '</span><button type="button" class="iconbtn" data-a="formCopies" data-v="1" aria-label="One more">+</button></div><div class="hint">Bought a pack? Each roll gets its own ID.</div></div>';
    var saveLabel = f.editing ? 'Save changes' : (copies > 1 ? 'Add ' + copies + ' rolls to the cabinet' : 'Add ' + rollIdFor(data.nextRollNum) + ' to the cabinet');
    return '<div class="screen">' + backButton(f.editing ? f.editing : 'Cancel') +
      '<div class="kicker" style="font-size:10px;margin-top:6px">Roll inventory</div><h1 class="page">' + esc(heading) + '</h1>' +
      '<div class="small" style="color:var(--gold);margin-top:6px">' + esc(idLine) + '</div>' +
      '<label class="field"><span class="lab">Brand</span><input class="input" id="f-brand" value="' + esc(f.brand) + '" autocomplete="off"></label>' +
      chipRow(BRANDS, f.brand, 'formBrand') +
      '<label class="field"><span class="lab">Film stock <em>required</em></span><input class="input" id="f-stock" list="stocklist" value="' + esc(f.stock) + '" placeholder="Portra 400" autocomplete="off"></label>' +
      '<datalist id="stocklist">' + STOCK_SUGGESTIONS.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') + '</datalist>' +
      '<div class="field"><span class="lab">Format</span>' + chipRow(FORMATS, f.format, 'formFormat') + '</div>' +
      '<div class="grid2"><label class="field"><span class="lab">ISO</span><input class="input" id="f-iso" inputmode="numeric" value="' + esc(f.iso) + '" placeholder="400"></label>' +
      '<label class="field"><span class="lab">Exposures <em>required</em></span><input class="input" id="f-exp" inputmode="numeric" value="' + esc(f.exp) + '"></label></div>' +
      chipRow(EXPOSURES, f.exp, 'formExp') +
      '<div class="hint">' + (f.editing ? 'Lowering exposures below a logged frame number is blocked so no notes get lost.' : 'Frame slots are created from this number.') + '</div>' +
      copiesHtml +
      '<div class="grid2"><label class="field"><span class="lab">Purchased</span><input class="input" id="f-pdate" type="date" value="' + esc(f.purchaseDate) + '"></label>' +
      '<label class="field"><span class="lab">Price $' + (copies > 1 ? ' each' : '') + '</span><input class="input" id="f-price" inputmode="decimal" value="' + esc(f.price) + '" placeholder="optional"></label></div>' +
      '<div class="grid2"><label class="field"><span class="lab">Bought from</span><input class="input" id="f-store" value="' + esc(f.store) + '" placeholder="optional"></label>' +
      '<label class="field"><span class="lab">Expires</span><input class="input" id="f-expiry" type="date" value="' + esc(f.expiry) + '"></label></div>' +
      '<label class="field"><span class="lab">Notes</span><textarea class="input" id="f-notes" rows="3" placeholder="optional">' + esc(f.notes) + '</textarea></label>' +
      '</div><div class="bar"><button class="btn primary tall" data-a="saveRoll">' + esc(saveLabel) + '</button></div>';
  }
  function readForm() {
    var f = ui.form;
    function v(id) { var el = document.getElementById(id); return el ? el.value : ''; }
    f.brand = v('f-brand').trim(); f.stock = v('f-stock').trim(); f.iso = v('f-iso').trim(); f.exp = v('f-exp').trim();
    f.purchaseDate = v('f-pdate'); f.price = v('f-price').trim(); f.store = v('f-store').trim(); f.expiry = v('f-expiry'); f.notes = v('f-notes').trim();
  }

  /* ---------- Lab form (Stage 3) ---------- */
  function openLabForm(rollId, mode) {
    var r = getRoll(rollId), L = r.lab || {}, prev = lastLab() || {};
    ui.labForm = {
      rollId: rollId, mode: mode,
      name: L.name || (r.lab ? '' : prev.name || ''),
      process: L.process || guessProcess(r),
      push: L.push || 'Box speed',
      scansOrder: L.scansOrder || (r.lab ? '' : prev.scansOrder || 'Standard scans'),
      order: L.order || '', sent: L.sent || todayISO(), cost: L.cost || '',
      returned: L.returned || (mode === 'return' ? todayISO() : ''), notes: L.notes || ''
    };
    go('lab');
  }
  function viewLabForm() {
    var f = ui.labForm, r = getRoll(f.rollId);
    if (!r) { ui.screen = 'dash'; return viewDash(); }
    var labs = labsUsed();
    var title = f.mode === 'send' ? 'Send to lab' : f.mode === 'return' ? 'Back from the lab' : 'Lab details';
    var showReturned = f.mode === 'return' || r.status === 'Developed and returned' || r.status === 'Archived' || f.returned;
    var save = f.mode === 'send' ? 'Mark ' + r.id + ' sent' : f.mode === 'return' ? 'Mark ' + r.id + ' returned' : 'Save lab details';
    return '<div class="screen">' + backButton(r.id) +
      '<div class="kicker" style="font-size:10px;margin-top:6px">' + esc(r.id) + ' · ' + esc(rollName(r)) + '</div><h1 class="page">' + esc(title) + '</h1>' +
      '<label class="field"><span class="lab">Lab</span><input class="input" id="l-name" value="' + esc(f.name) + '" placeholder="The Darkroom, home dev…" autocomplete="off"></label>' +
      (labs.length ? chipRow(labs.slice(0, 6), f.name, 'labName') : '') +
      '<div class="field"><span class="lab">Process</span>' + chipRow(PROCESSES, f.process, 'labProcess') + '</div>' +
      '<div class="field"><span class="lab">Push / pull</span>' + chipRow(PUSHES, f.push, 'labPush') + '</div>' +
      '<div class="field"><span class="lab">Ordering</span>' + chipRow(SCAN_ORDERS, f.scansOrder, 'labScans') + '</div>' +
      '<div class="grid2"><label class="field"><span class="lab">Date sent</span><input class="input" id="l-sent" type="date" value="' + esc(f.sent) + '"></label>' +
      '<label class="field"><span class="lab">Order #</span><input class="input" id="l-order" value="' + esc(f.order) + '" placeholder="optional" autocomplete="off"></label></div>' +
      '<div class="grid2"><label class="field"><span class="lab">Cost $</span><input class="input" id="l-cost" inputmode="decimal" value="' + esc(f.cost) + '" placeholder="optional"></label>' +
      (showReturned ? '<label class="field"><span class="lab">Date returned</span><input class="input" id="l-returned" type="date" value="' + esc(f.returned) + '"></label>' : '<div></div>') + '</div>' +
      '<label class="field"><span class="lab">Notes for the lab</span><textarea class="input" id="l-notes" rows="3" placeholder="e.g. please don\'t cut, scan as TIFF">' + esc(f.notes) + '</textarea></label>' +
      '<div class="hint">The lab sheet PDF prints these details with a cut-out label for the canister.</div>' +
      '</div><div class="bar two"><button class="btn" data-a="saveLab" data-pdf="1">Save + lab sheet</button><button class="btn primary" data-a="saveLab">' + esc(save) + '</button></div>';
  }
  function readLabForm() {
    var f = ui.labForm;
    function v(id) { var el = document.getElementById(id); return el ? el.value : ''; }
    f.name = v('l-name').trim(); f.sent = v('l-sent'); f.order = v('l-order').trim(); f.cost = v('l-cost').trim(); f.notes = v('l-notes').trim();
    if (document.getElementById('l-returned')) f.returned = v('l-returned');
  }

  /* ---------- Scan matching (Stage 4) ---------- */
  function matchPlan() {
    var m = ui.match, r = getRoll(m.rollId);
    var items = m.items.slice();
    if (m.reverse) items.reverse();
    var n = m.start, plan = [];
    items.forEach(function (it) {
      if (it.skip) { plan.push({ it: it, n: null }); return; }
      plan.push({ it: it, n: n <= r.exp ? n : null });
      n++;
    });
    return plan;
  }
  function viewMatch() {
    var m = ui.match, r = getRoll(m.rollId);
    if (!r || !m) { ui.screen = 'dash'; return viewDash(); }
    var plan = matchPlan();
    var used = plan.filter(function (p) { return p.n; }).length;
    var over = plan.filter(function (p) { return !p.n && !p.it.skip; }).length;
    var replace = plan.filter(function (p) { return p.n && scanId(r, p.n); }).length;
    var grid = plan.map(function (p, i) {
      var f = p.n ? r.frames[p.n] : null;
      return '<button class="mcell' + (p.it.skip ? ' skip' : '') + (!p.n && !p.it.skip ? ' over' : '') + '" data-a="matchSkip" data-i="' + i + '">' +
        '<img src="' + p.it.thumb + '" alt=""><span class="mn">' + (p.it.skip ? 'SKIP' : p.n ? '#' + p.n : 'NO FRAME') + '</span>' +
        (f ? '<span class="ms">' + esc(f.subject) + '</span>' : '') + (p.n && scanId(r, p.n) ? '<span class="mr">replaces</span>' : '') + '</button>';
    }).join('');
    return '<div class="screen">' + backButton('Cancel') +
      '<div class="kicker" style="font-size:10px;margin-top:6px">' + esc(r.id) + ' · ' + esc(rollName(r)) + '</div><h1 class="page">Match scans</h1>' +
      '<p class="small muted" style="line-height:1.5;margin:6px 0 0">' + m.items.length + ' photo' + (m.items.length === 1 ? '' : 's') + ', sorted by file name. Check that each scan sits on the right frame number. Tap a photo to skip it (like a blank or the film leader).</p>' +
      '<div class="matchctl"><div><div class="k">FIRST SCAN IS FRAME</div><div class="stepper"><button class="iconbtn" data-a="matchStart" data-v="-1" aria-label="Earlier frame">–</button><span class="sv">' + m.start + '</span><button class="iconbtn" data-a="matchStart" data-v="1" aria-label="Later frame">+</button></div></div>' +
      '<button class="chip' + (m.reverse ? ' on' : '') + '" data-a="matchReverse" style="align-self:flex-end">REVERSE ORDER</button></div>' +
      '<div class="matchgrid">' + grid + '</div>' +
      (over ? '<div class="hint" style="color:var(--rose)">' + over + ' photo' + (over === 1 ? ' runs' : 's run') + ' past frame ' + r.exp + ' and won\'t be saved.</div>' : '') +
      (replace ? '<div class="hint">' + replace + ' frame' + (replace === 1 ? ' already has a scan; it' : 's already have scans; they') + ' will be replaced.</div>' : '') +
      '</div><div class="bar"><button class="btn primary tall" data-a="saveMatch"' + (used ? '' : ' disabled') + '>Save ' + used + ' scan' + (used === 1 ? '' : 's') + ' to ' + esc(r.id) + '</button></div>';
  }

  /* ---------- Cameras ---------- */
  function viewCameras() {
    var rows = data.cameras.map(function (c) {
      var isDef = c.id === data.defaultCameraId;
      var used = data.rolls.filter(function (r) { return r.cameraId === c.id; }).length;
      return '<div class="row solid" style="justify-content:space-between"><button class="main linkish" data-a="askRenameCamera" data-id="' + c.id + '" aria-label="Rename ' + esc(c.name) + '"><span class="t" style="font-size:20px">' + esc(c.name) + ' <span class="muted" style="font-size:13px">✎</span></span><span class="m">' + esc(c.format) + ' FILM · ' + used + ' ROLL' + (used === 1 ? '' : 'S') + '</span></button>' +
        (isDef ? '<span class="tag st-finished" style="letter-spacing:2px">Default</span>' :
          '<span style="display:flex;gap:6px"><button class="chip" data-a="makeDefault" data-id="' + c.id + '">MAKE DEFAULT</button><button class="iconbtn" aria-label="Remove ' + esc(c.name) + '" data-a="askRemoveCamera" data-id="' + c.id + '">✕</button></span>') + '</div>';
    }).join('');
    return '<div class="screen nobar">' + backButton('Cabinet') +
      '<h1 class="page" style="margin-top:10px">Cameras</h1>' +
      '<p class="small muted" style="line-height:1.5;margin:6px 0 14px">New rolls load into your default camera. When you have more than one, you choose each time you load. Tap a name to rename it.</p>' +
      '<div style="border-top:1px solid var(--line)">' + rows + '</div>' +
      '<div class="section"><label class="field"><span class="lab">Add a camera</span><input class="input" id="c-name" placeholder="Mamiya RB67" autocomplete="off"></label>' +
      '<div class="chips" style="margin-top:10px" id="c-fmt">' + FORMATS.map(function (f, i) { return '<button type="button" class="chip' + (i === 0 ? ' on' : '') + '" data-a="camFmt" data-v="' + f + '">' + f + '</button>'; }).join('') + '</div>' +
      '<button class="btn primary" style="margin-top:12px" data-a="addCamera">Add camera</button></div></div>';
  }

  /* ---------- Backup & data ---------- */
  function viewData() {
    var frames = frameTotal(), scans = 0, film = 0, dev = 0, devCount = 0;
    data.rolls.forEach(function (r) {
      scans += scanCount(r); film += num(r.price);
      if (r.lab && r.lab.cost) { dev += num(r.lab.cost); devCount++; }
    });
    var since = data.lastBackup ? (data.changes ? data.changes + ' change' + (data.changes === 1 ? '' : 's') + ' since then.' : 'Nothing has changed since.') : '';
    var money3 = '<div class="stats3" style="margin-top:8px"><div><div class="n">' + money(film) + '</div><div class="l">FILM</div></div><div><div class="n">' + money(dev) + '</div><div class="l">DEVELOPING</div></div><div><div class="n" style="color:var(--gold)">' + money(film + dev) + '</div><div class="l">TOTAL</div></div></div>' +
      (devCount ? '<div class="hint">' + devCount + ' roll' + (devCount === 1 ? '' : 's') + ' with a lab cost, about ' + money(dev / devCount) + ' each to develop.</div>' : '<div class="hint">Add a price when you buy film and a cost when you send it to the lab.</div>');
    return '<div class="screen nobar">' + backButton('Cabinet') +
      '<h1 class="page" style="margin-top:10px">Backup &amp; data</h1>' +
      '<p class="small muted" style="line-height:1.6;margin:8px 0 0">Everything lives on this phone only: ' + data.rolls.length + ' rolls, ' + frames + ' frames, ' + scans + ' scans. A backup is one file you keep somewhere safe, like iCloud Drive or your computer.</p>' +
      '<div class="box" style="color:var(--text)">Last backup: <b style="color:var(--gold)">' + (data.lastBackup ? fmtStamp(data.lastBackup) : 'never') + '</b>' + (since ? '<br><span class="muted">' + esc(since) + '</span>' : '') + '</div>' +
      '<button class="btn primary" style="margin-top:14px" data-a="backup" data-scans="0">Save a backup file</button>' +
      '<div class="hint">Rolls, frames, cameras and lab details. Small and quick. On iPhone, choose “Save to Files”.</div>' +
      (scans ? '<button class="btn" style="margin-top:12px" data-a="backup" data-scans="1">Backup with scans <span id="scan-size"></span></button><div class="hint">Includes every scan, so the file is much bigger. Do this now and then, or after adding a roll of scans.</div>' : '') +
      '<div class="section kicker">Restore</div>' +
      '<label class="btn filebtn" style="margin-top:8px">Restore from a backup<input type="file" accept=".json,application/json" data-change="restoreFile" hidden></label>' +
      '<div class="hint">Restoring replaces what is on this phone with the backup. You will be asked to confirm, and you can undo it afterwards.</div>' +
      '<div class="section kicker">Spreadsheets (CSV)</div>' +
      '<div class="grid2" style="margin-top:8px"><button class="btn" data-a="csvRolls">Roll inventory</button><button class="btn" data-a="csvFrames">Frame logs</button></div>' +
      '<div class="hint">Opens in Numbers, Excel or Google Sheets.</div>' +
      '<div class="section kicker">Spending</div>' + money3 +
      '<div class="section kicker">Storage</div><div class="box" id="storage-info">Checking…</div><div id="tidy"></div>' +
      '<div class="hint" style="margin-top:18px">The Film Cabinet · all five stages · data version ' + data.version + '</div>' +
      '</div>';
  }

  /* ---------- Quick log sheet ---------- */
  function viewSheet() {
    var s = ui.sheet, r = getRoll(s.rollId), d = s.draft;
    function chips(list, key) {
      return list.map(function (v) {
        var on = key === 'tags' ? d.tags.indexOf(v) >= 0 : d[key] === v;
        return '<button type="button" class="chip' + (key === 'tags' ? '' : ' big') + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-a="draftChip" data-k="' + key + '" data-v="' + esc(v) + '">' + esc(v) + '</button>';
      }).join('');
    }
    // A lens carried over from the last frame doesn't count, so the card stays short while shooting.
    var more = !!(d.ap || d.sh || d.ec || d.filters || d.conditions || (!s.isNew && d.lens));
    var sid = scanId(r, s.n);
    var prevN = null;
    for (var i = s.n - 1; i >= 1; i--) { if (r.frames[i] && (r.frames[i].ap || r.frames[i].sh)) { prevN = i; break; } }
    var prevF = prevN ? r.frames[prevN] : null;
    var sameAs = s.isNew && prevF && !d.ap && !d.sh ? '<button type="button" class="chip" style="margin-top:12px;width:100%;height:42px" data-a="sameSettings" data-n="' + prevN + '">SAME AS FRAME ' + prevN + ': ' + esc([prevF.ap, prevF.sh].filter(Boolean).join(' · ')) + '</button>' : '';
    var scanBlock = '';
    if (sid) {
      scanBlock = '<button class="scanpeek" data-a="openViewer" data-id="' + esc(r.id) + '" data-n="' + s.n + '" aria-label="See scan full size">' + thumbImg(sid, 'peekimg') + '<span>VIEW FULL SIZE ›</span></button>';
    }
    var scanTools = useLocal ? '' : '<div class="grid2" style="margin-top:10px"><label class="btn filebtn" style="height:46px;font-size:12px">' + (sid ? 'Replace scan' : 'Add a scan') + '<input type="file" accept="image/*" data-change="frameScan" hidden></label>' +
      (sid ? '<button class="btn danger" style="height:46px;font-size:12px" data-a="askRemoveScan">Remove scan</button>' : '<span></span>') + '</div>';
    return '<div class="overlay"><button class="scrim" aria-label="Close without saving" data-a="closeSheet"></button>' +
      '<div class="sheet" role="dialog" aria-label="Frame ' + s.n + '"><div class="grab"></div>' +
      '<div class="topline" style="align-items:flex-start"><div><div class="kicker" style="color:var(--safelight)">● ' + esc(r.id) + ' · ' + (s.isNew ? 'Log frame' : 'Edit frame') + '</div>' +
      '<div style="display:flex;align-items:baseline;gap:8px;margin-top:2px"><span class="fn">' + s.n + '</span><span class="small muted">OF ' + r.exp + '</span></div></div>' +
      '<span style="display:flex;gap:8px"><button class="star" data-a="toggleFav" aria-label="Favorite frame" aria-pressed="' + d.fav + '">' + starIcon(26, d.fav ? 'var(--gold)' : 'transparent', 'var(--gold)') + '</button>' +
      '<button class="star" style="font-size:20px;color:var(--muted)" data-a="closeSheet" aria-label="Close without saving">✕</button></span></div>' +
      scanBlock +
      '<label class="field" style="margin-top:12px"><span class="lab">What did you shoot?</span><input class="input" data-draft="subject" value="' + esc(d.subject) + '" placeholder="heron on the creek" autocomplete="off" enterkeyhint="next"></label>' +
      '<label class="field"><span class="lab">Where? ' + (s.locFrom ? '<em>(from frame ' + s.locFrom + ')</em>' : '') + '</span><input class="input" data-draft="location" value="' + esc(d.location) + '" placeholder="Castlewood State Park" autocomplete="off" enterkeyhint="next"></label>' +
      '<label class="field"><span class="lab">Notes</span><textarea class="input" data-draft="notes" rows="2" placeholder="light, mood, anything to remember">' + esc(d.notes) + '</textarea></label>' +
      '<div class="chips" style="margin-top:12px">' + chips(TAGS, 'tags') + '</div>' +
      '<button class="disclose" data-a="toggleMore" aria-expanded="' + (more || ui.moreOpen ? 'true' : 'false') + '"><span>CAMERA SETTINGS <span class="muted" style="font-weight:400">(OPTIONAL)</span></span><span class="s">' + (more || ui.moreOpen ? '–' : '+') + '</span></button>' +
      '<div id="more"' + (more || ui.moreOpen ? '' : ' hidden') + '>' + sameAs +
      '<div class="kicker muted" style="margin-top:12px;color:var(--muted)">Aperture</div><div class="chips scroll">' + chips(APERTURES, 'ap') + '</div>' +
      '<div class="kicker" style="margin-top:8px;color:var(--muted)">Shutter speed</div><div class="chips scroll">' + chips(SHUTTERS, 'sh') + '</div>' +
      '<div class="kicker" style="margin-top:8px;color:var(--muted)">Light &amp; weather</div><div class="chips scroll">' + chips(CONDITIONS, 'conditions') + '</div>' +
      '<div class="grid2"><label class="field"><span class="lab">Lens</span><input class="input" data-draft="lens" value="' + esc(d.lens) + '" placeholder="50mm f/2" autocomplete="off"></label>' +
      '<label class="field"><span class="lab">Exp. comp.</span><input class="input" data-draft="ec" value="' + esc(d.ec) + '" placeholder="+1" autocomplete="off"></label></div>' +
      '<label class="field"><span class="lab">Filters</span><input class="input" data-draft="filters" value="' + esc(d.filters) + '" placeholder="yellow, polarizer" autocomplete="off"></label>' +
      '<label class="field"><span class="lab">Date &amp; time</span><input class="input" type="datetime-local" data-draft="timeLocal" value="' + esc(d.timeLocal) + '"></label>' +
      '<div class="hint">Camera: ' + esc(r.cameraName || defaultCamera().name) + '</div>' +
      scanTools +
      (s.isNew ? '' : '<button class="btn danger" style="margin-top:14px;height:48px" data-a="askClearFrame">Clear this frame\'s notes</button>') +
      '</div>' +
      '<div class="sheetbar"><button class="btn" data-a="saveFrame" data-next="0">Save</button><button class="btn primary" data-a="saveFrame" data-next="1">Save &amp; next ›</button></div>' +
      '</div></div>';
  }

  /* ---------- Full-size scan viewer (Stage 4) ---------- */
  function scannedFrames(r) {
    return Object.keys(r.scans || {}).map(Number).filter(function (n) { return scanId(r, n); }).sort(function (a, b) { return a - b; });
  }
  function viewViewer() {
    var v = ui.viewer, r = getRoll(v.rollId);
    var sid = r && scanId(r, v.n);
    if (!sid) { ui.viewer = null; return ''; }
    var list = scannedFrames(r), idx = list.indexOf(v.n);
    var f = r.frames[v.n];
    return '<div class="viewer" role="dialog" aria-label="Scan of frame ' + v.n + '">' +
      '<div class="vtop"><button class="back" style="color:#fff" data-a="closeViewer">' + ICON_BACK + 'Close</button><span class="small" style="color:#ccc">' + (idx + 1) + ' / ' + list.length + '</span><button class="back" style="color:#fff;justify-content:flex-end" data-a="shareScan">Share</button></div>' +
      '<div class="vimg" id="vimg"><img id="vfull" src="' + thumbs[sid] + '" alt="Scan of frame ' + v.n + '"></div>' +
      '<div class="vcap"><div class="kicker">' + esc(r.id) + ' · frame ' + v.n + (f && f.fav ? ' · ★' : '') + '</div>' +
      '<div class="serif" style="font-size:20px;margin-top:4px">' + esc(f ? f.subject : 'Not logged') + '</div>' +
      (f ? '<div class="small muted" style="margin-top:4px">' + esc([f.location, f.ap, f.sh, fmtStamp(f.time)].filter(Boolean).join(' · ')) + '</div>' : '') +
      '<div class="grid2" style="margin-top:12px"><button class="btn" style="border-color:#666;color:#fff" data-a="viewStep" data-v="-1"' + (idx > 0 ? '' : ' disabled') + '>‹ Prev</button><button class="btn" style="border-color:#666;color:#fff" data-a="viewStep" data-v="1"' + (idx < list.length - 1 ? '' : ' disabled') + '>Next ›</button></div></div></div>';
  }
  function loadViewerFull() {
    var v = ui.viewer; if (!v) return;
    var r = getRoll(v.rollId), sid = r && scanId(r, v.n);
    if (!sid) return;
    idbGet('scans', sid).then(function (url) {
      var img = document.getElementById('vfull');
      if (img && url && ui.viewer && ui.viewer.n === v.n && ui.viewer.rollId === v.rollId) img.src = url;
    }).catch(function () {});
  }

  /* ---------- Small pickers & confirmations ---------- */
  function confirmCard(color, title, text, cancel, action, label) {
    return '<div class="kicker" style="color:' + color + '">' + title + '</div><p class="serif" style="font-size:19px;line-height:1.35">' + text + '</p>' +
      '<div class="grid2"><button class="btn" data-a="closePicker">' + cancel + '</button><button class="btn ' + (color === 'var(--rose)' ? 'danger' : 'primary') + '" data-a="' + action + '">' + label + '</button></div>';
  }
  function viewPicker() {
    var p = ui.picker, inner = '', r;
    if (p.type === 'status') {
      r = getRoll(p.rollId);
      inner = '<div class="kicker">' + esc(r.id) + ' · Change status</div>' +
        STATUSES.map(function (st) {
          return '<button class="row solid" style="min-height:52px" data-a="setStatus" data-st="' + esc(st) + '"><span class="main"><span class="t">' + esc(st) + '</span></span>' + (r.status === st ? '<span class="tag st-finished">Current</span>' : '') + '</button>';
        }).join('');
    } else if (p.type === 'deleteRoll') {
      inner = confirmCard('var(--rose)', 'Delete ' + esc(p.rollId) + '?', 'This removes the roll, its frame notes and its scans from this phone. ' + esc(p.rollId) + ' will never be given to another roll.', 'Keep it', 'deleteRoll', 'Delete');
    } else if (p.type === 'clearFrame') {
      inner = confirmCard('var(--rose)', 'Clear frame ' + ui.sheet.n + '?', 'The notes for this frame will be erased. Its scan, if it has one, stays.', 'Keep it', 'clearFrame', 'Clear');
    } else if (p.type === 'removeScan') {
      inner = confirmCard('var(--rose)', 'Remove this scan?', 'The photo is deleted from this phone. Frame ' + ui.sheet.n + '\'s notes stay.', 'Keep it', 'removeScan', 'Remove');
    } else if (p.type === 'removeCamera') {
      var c = getCamera(p.camId);
      inner = confirmCard('var(--rose)', 'Remove ' + esc(c ? c.name : 'camera') + '?', 'Rolls shot on it keep its name.', 'Keep it', 'removeCamera', 'Remove');
    } else if (p.type === 'renameCamera') {
      var cam = getCamera(p.camId);
      inner = '<div class="kicker">Rename camera</div><label class="field"><span class="lab">Name</span><input class="input" id="rename-cam" value="' + esc(cam ? cam.name : '') + '" autocomplete="off"></label>' +
        '<div class="hint">Rolls already loaded in it will show the new name.</div>' +
        '<div class="grid2" style="margin-top:14px"><button class="btn" data-a="closePicker">Cancel</button><button class="btn primary" data-a="renameCamera">Save</button></div>';
    } else if (p.type === 'finishEarly') {
      r = getRoll(p.rollId);
      inner = confirmCard('var(--gold)', 'Finish ' + esc(r.id) + ' early?', frameCount(r) + ' of ' + r.exp + ' frames are logged. The roll moves to “To develop” and comes out of the camera.', 'Not yet', 'finishEarly', 'Mark finished');
    } else if (p.type === 'restore') {
      var b = p.backup, bf = 0, bs = b.scanData ? Object.keys(b.scanData).length : 0;
      b.rolls.forEach(function (x) { bf += Object.keys(x.frames || {}).length; });
      inner = confirmCard('var(--rose)', 'Replace everything?', 'Restore the backup from ' + esc(fmtStamp(b.exportedAt || b.updatedAt) || 'an unknown date') + ' with ' + b.rolls.length + ' rolls, ' + bf + ' frames' + (bs ? ' and ' + bs + ' scans' : '') + '? What is on this phone now (' + data.rolls.length + ' rolls) will be replaced. You can undo this afterwards.', 'Cancel', 'doRestore', 'Restore');
    } else if (p.type === 'chooseRoll') {
      inner = '<div class="kicker">Log a frame on…</div>' + p.ids.map(function (id) {
        var x = getRoll(id);
        return '<button class="row solid" data-a="logNext" data-id="' + esc(id) + '"><span class="main"><span class="rid">' + esc(id) + '</span><span class="t">' + esc(rollName(x)) + '</span><span class="m">' + esc(x.cameraName || '') + '</span></span></button>';
      }).join('');
    } else if (p.type === 'chooseCamera') {
      r = getRoll(p.rollId);
      var cams = data.cameras.slice().sort(function (a, b) { return (b.id === data.defaultCameraId) - (a.id === data.defaultCameraId); });
      inner = '<div class="kicker">Load ' + esc(r.id) + ' into…</div>' + cams.map(function (c) {
        var busy = data.rolls.filter(function (x) { return isLoaded(x) && x.cameraId === c.id; })[0];
        return '<button class="row solid" data-a="loadInto" data-cam="' + c.id + '"><span class="main"><span class="t" style="font-size:20px">' + esc(c.name) + '</span><span class="m">' + esc(c.format) + (busy ? ' · ' + esc(busy.id) + ' IS IN IT NOW' : '') + (c.format && r.format && c.format !== r.format ? ' · DIFFERENT FORMAT' : '') + '</span></span>' + (c.id === data.defaultCameraId ? '<span class="tag st-finished">Default</span>' : '') + '</button>';
      }).join('');
    }
    return '<div class="overlay" style="z-index:30"><button class="scrim" aria-label="Close" data-a="closePicker"></button><div class="sheet" style="padding-bottom:calc(20px + var(--safe-bottom))"><div class="grab"></div>' + inner + '</div></div>';
  }

  function afterRender() {
    if (ui.viewer) loadViewerFull();
    if (ui.screen === 'data') {
      var el = document.getElementById('storage-info');
      if (!el) return;
      var parts = [];
      var p1 = navigator.storage && navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(null);
      var p2 = navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().catch(function () { return null; }) : Promise.resolve(null);
      Promise.all([p1, p2]).then(function (res) {
        if (res[0] === true) parts.push('Protected: this phone has agreed to keep the cabinet\'s data.');
        else if (res[0] === false) parts.push('Not yet protected. Open The Film Cabinet from its Home Screen icon, and keep making backups.');
        else parts.push('Keep making backups now and then.');
        if (res[1] && res[1].usage != null) parts.push('Using about ' + mb(res[1].usage) + ' on this phone.');
        var e = document.getElementById('storage-info'); if (e) e.textContent = parts.join(' ');
      });
      var size = document.getElementById('scan-size');
      if (size) scanBytes().then(function (b) { var s2 = document.getElementById('scan-size'); if (s2) s2.textContent = '(about ' + mb(b) + ')'; });
      orphanScans().then(function (ids) {
        var t = document.getElementById('tidy');
        if (t && ids.length) t.innerHTML = '<button class="btn dashed" style="margin-top:10px" data-a="tidy">Tidy up ' + ids.length + ' unused scan' + (ids.length === 1 ? '' : 's') + '</button><div class="hint">These belong to rolls that were deleted or replaced by a restore.</div>';
      });
    }
  }
  function mb(bytes) { var m = bytes / 1048576; return m < 1 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (m < 10 ? m.toFixed(1) : Math.round(m)) + ' MB'; }

  /* =========================================================
     6. ACTIONS
     ========================================================= */
  function openSheet(rollId, n) {
    var r = getRoll(rollId);
    if (!n) { toast('Every frame on ' + rollId + ' is logged.'); return; }
    var ex = r.frames[n], from = null, draft;
    if (ex) {
      draft = JSON.parse(JSON.stringify(ex));
      draft.tags = draft.tags || [];
      draft.timeLocal = toLocalInput(ex.time);
    } else {
      var loc = '';
      for (var i = n - 1; i >= 1; i--) { if (r.frames[i] && r.frames[i].location) { loc = r.frames[i].location; from = i; break; } }
      var prev = r.frames[n - 1] || {};
      draft = { subject: '', location: loc, notes: '', tags: [], fav: false, ap: '', sh: '', lens: prev.lens || '', ec: '', filters: '', conditions: '', timeLocal: toLocalInput() };
    }
    rememberScroll();
    ui.moreOpen = false;
    ui.sheet = { rollId: rollId, n: n, draft: draft, isNew: !ex, locFrom: from };
    render();
  }
  function closeSheet() { rememberScroll(); ui.sheet = null; render(); }

  function saveFrame(goNext) {
    var s = ui.sheet, r = getRoll(s.rollId), d = s.draft;
    var existing = r.frames[s.n];
    var t = d.timeLocal ? new Date(d.timeLocal) : new Date();
    var frame = {
      subject: (d.subject || '').trim() || 'Frame ' + s.n, location: (d.location || '').trim(), notes: (d.notes || '').trim(),
      tags: d.tags.slice(), fav: !!d.fav, ap: d.ap || '', sh: d.sh || '', lens: (d.lens || '').trim(), ec: (d.ec || '').trim(),
      filters: (d.filters || '').trim(), conditions: d.conditions || '',
      time: isNaN(t) ? new Date().toISOString() : t.toISOString(),
      camera: (existing && existing.camera) || r.cameraName || defaultCamera().name,
      createdAt: existing && existing.createdAt ? existing.createdAt : new Date().toISOString()
    };
    var msg = 'Frame ' + s.n + ' saved to ' + r.id + '.';
    if (r.status === 'In inventory') {
      var cam = defaultCamera();
      r.cameraId = cam.id; r.cameraName = cam.name; r.loadedAt = todayISO();
      frame.camera = cam.name;
    }
    if (r.status === 'In inventory' || r.status === 'Loaded in camera') r.status = 'Currently shooting';
    r.frames[s.n] = frame;
    r.updatedAt = new Date().toISOString();
    var full = frameCount(r) >= r.exp;
    if (full && r.status === 'Currently shooting') { r.status = 'Finished'; r.finishedAt = todayISO(); msg = r.id + ' is full. Marked Finished.'; }
    saveData();
    var nx = full ? null : nextFree(r, s.n);
    if (goNext && nx && s.isNew) { openSheet(r.id, nx); }
    else if (goNext && !s.isNew && s.n < r.exp) { openSheet(r.id, s.n + 1); }
    else { rememberScroll(); ui.sheet = null; render(); }
    toast(msg);
  }

  function saveRoll() {
    readForm();
    var f = ui.form;
    if (!f.stock) { toast('Add the film stock name.'); return; }
    var exp = parseInt(f.exp, 10);
    if (!exp || exp < 1 || exp > 200) { toast('Exposures should be a number, like 24 or 36.'); return; }
    var fields = {
      brand: f.brand, stock: f.stock, format: f.format, iso: f.iso, exp: exp,
      purchaseDate: f.purchaseDate, price: f.price, store: f.store, expiry: f.expiry, notes: f.notes
    };
    if (f.editing) {
      var r = getRoll(f.editing);
      var highest = Object.keys(r.frames).concat(Object.keys(r.scans || {})).map(Number).reduce(function (a, b) { return Math.max(a, b); }, 0);
      if (exp < highest) { toast('Frame ' + highest + ' has notes or a scan, so exposures must be at least ' + highest + '.'); return; }
      for (var k in fields) r[k] = fields[k];
      r.updatedAt = new Date().toISOString();
      saveData();
      ui.form = null;
      goBack();
      toast(r.id + ' updated.');
    } else {
      var copies = Math.max(1, Math.min(20, f.copies || 1)), first = null;
      for (var c = 0; c < copies; c++) {
        var n = data.nextRollNum;
        var roll = {
          id: rollIdFor(n), num: n, status: 'In inventory', cameraId: '', cameraName: '',
          loadedAt: '', finishedAt: '', frames: {}, scans: {}, lab: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        for (var k2 in fields) roll[k2] = fields[k2];
        data.rolls.push(roll);
        data.nextRollNum = n + 1;
        if (!first) first = roll;
      }
      saveData();
      ui.form = null;
      ui.stack.pop();
      if (copies > 1) {
        ui.group = 'inv'; ui.fmt = 'all'; ui.stock = 'all'; ui.cam = 'all'; ui.q = '';
        ui.screen = 'inv';
        scrollMem[screenKey()] = 0;
        render();
        toast(first.id + ' to ' + rollIdFor(data.nextRollNum - 1) + ' added. Write the IDs on the boxes.');
      } else {
        ui.screen = 'roll'; ui.rollId = first.id;
        scrollMem[screenKey()] = 0;
        render();
        toast(first.id + ' added. Write it on the canister.');
      }
    }
  }

  function saveLab(withPdf) {
    readLabForm();
    var f = ui.labForm, r = getRoll(f.rollId);
    var L = r.lab || {};
    L.name = f.name; L.process = f.process; L.push = f.push; L.scansOrder = f.scansOrder;
    L.order = f.order; L.sent = f.sent; L.cost = f.cost; L.notes = f.notes;
    if (f.returned !== undefined) L.returned = f.returned;
    r.lab = L;
    var msg = r.id + ' lab details saved.';
    if (f.mode === 'send') {
      if (!r.finishedAt) r.finishedAt = todayISO();
      r.status = 'Sent for development'; msg = r.id + ' is at the lab.';
    } else if (f.mode === 'return') {
      if (!L.returned) L.returned = todayISO();
      r.status = 'Developed and returned'; msg = r.id + ' is back. Add the scans when you have them.';
    }
    r.updatedAt = new Date().toISOString();
    saveData();
    ui.labForm = null;
    goBack();
    toast(msg);
    if (withPdf) labSheetPdf(r);
  }

  function setStatus(st) {
    var r = getRoll(ui.picker.rollId);
    if (isLoaded({ status: st }) && !r.cameraName) { var c = defaultCamera(); r.cameraId = c.id; r.cameraName = c.name; }
    if (isLoaded({ status: st }) && !r.loadedAt) r.loadedAt = todayISO();
    if (['Finished', 'Sent for development', 'Developed and returned'].indexOf(st) >= 0 && !r.finishedAt) r.finishedAt = todayISO();
    if (st === 'Sent for development') { r.lab = r.lab || {}; if (!r.lab.sent) r.lab.sent = todayISO(); }
    if (st === 'Developed and returned' && r.lab && !r.lab.returned) r.lab.returned = todayISO();
    r.status = st; r.updatedAt = new Date().toISOString();
    saveData();
    ui.picker = null; render();
    toast(r.id + ' is now ' + st.toLowerCase() + '.');
  }
  function loadInto(rollId, camId) {
    var r = getRoll(rollId), c = getCamera(camId) || defaultCamera();
    r.status = 'Loaded in camera'; r.cameraId = c.id; r.cameraName = c.name; r.loadedAt = todayISO(); r.updatedAt = new Date().toISOString();
    saveData(); ui.picker = null; render(); toast(r.id + ' loaded into the ' + c.name + '.');
  }

  function quickFrame() {
    var loaded = data.rolls.filter(isLoaded).sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });
    if (!loaded.length) {
      if (!data.rolls.length) { toast('Add a roll first.'); return; }
      toast('Nothing is loaded. Pick a roll to load.');
      ui.group = 'inv'; ui.q = ''; go('inv'); return;
    }
    if (loaded.length === 1) { openSheet(loaded[0].id, nextFree(loaded[0])); return; }
    ui.picker = { type: 'chooseRoll', ids: loaded.map(function (r) { return r.id; }) };
    render();
  }

  /* ---------- Scans: read, shrink, store (Stage 4) ---------- */
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }
  function shrink(img, max, q) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var s = Math.min(1, max / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    var out = c.toDataURL('image/jpeg', q);
    c.width = c.height = 0;
    return out;
  }
  function processFiles(files) {
    var list = Array.prototype.slice.call(files);
    var names = list.map(function (f) { return f.name; });
    var distinct = names.filter(function (n, i) { return names.indexOf(n) === i; }).length === names.length;
    if (distinct) list.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }); });
    var out = [], bad = 0, i = 0;
    function next() {
      if (i >= list.length) return Promise.resolve({ items: out, bad: bad });
      var file = list[i++];
      setBusy('Reading scan ' + i + ' of ' + list.length + '…');
      return loadImage(file).then(function (x) {
        out.push({ name: file.name, full: shrink(x.img, 2400, 0.86), thumb: shrink(x.img, 360, 0.72), skip: false });
        URL.revokeObjectURL(x.url);
      }).catch(function () { bad++; }).then(function () {
        return new Promise(function (res) { setTimeout(res, 0); });
      }).then(next);
    }
    return next();
  }
  function storeScan(r, n, item) {
    var id = uid(), old = r.scans[n];
    return idbPut('scans', id, item.full).then(function () { return idbPut('thumbs', id, item.thumb); }).then(function () {
      thumbs[id] = item.thumb;
      r.scans[n] = id;
      if (old && old !== id) return deleteScanData(old);
    });
  }
  function deleteScanData(id) {
    delete thumbs[id];
    return idbDel('scans', id).then(function () { return idbDel('thumbs', id); }).catch(function () {});
  }
  function onScanFiles(input) {
    var files = input.files, rollId = input.dataset.id;
    if (!files || !files.length) return;
    processFiles(files).then(function (res) {
      input.value = '';
      setBusy('');
      if (!res.items.length) { toast('Those files could not be read as photos.'); render(); return; }
      var r = getRoll(rollId), start = 1;
      var taken = scannedFrames(r);
      if (taken.length && taken.length < r.exp) start = Math.min(r.exp, taken[taken.length - 1] + 1);
      ui.match = { rollId: rollId, items: res.items, start: start, reverse: false };
      go('match', { rollId: rollId });
      if (res.bad) toast(res.bad + ' file' + (res.bad === 1 ? '' : 's') + ' could not be read and were left out.');
    });
  }
  function saveMatch() {
    var m = ui.match, r = getRoll(m.rollId);
    var plan = matchPlan().filter(function (p) { return p.n; });
    var i = 0;
    function next() {
      if (i >= plan.length) return Promise.resolve();
      var p = plan[i++];
      setBusy('Saving scan ' + i + ' of ' + plan.length + '…');
      return storeScan(r, p.n, p.it).then(next);
    }
    next().then(function () {
      r.updatedAt = new Date().toISOString();
      if (r.lab) r.lab.scansIn = todayISO();
      return saveData();
    }).then(function () {
      setBusy(''); ui.match = null; ui.rollView = 'sheet'; goBack();
      toast(plan.length + ' scan' + (plan.length === 1 ? '' : 's') + ' saved to ' + r.id + '.');
    }).catch(function () {
      setBusy(''); render(); toast('Could not save the scans. The phone may be out of space.');
    });
  }
  function onFrameScan(input) {
    var file = input.files && input.files[0];
    if (!file || !ui.sheet) return;
    var s = ui.sheet, r = getRoll(s.rollId);
    processFiles([file]).then(function (res) {
      input.value = '';
      if (!res.items.length) { setBusy(''); toast('That file could not be read as a photo.'); return; }
      return storeScan(r, s.n, res.items[0]).then(function () { return saveData(); }).then(function () {
        setBusy(''); ui.moreOpen = true; render(); toast('Scan added to frame ' + s.n + '.');
      });
    }).catch(function () { setBusy(''); toast('Could not save that scan.'); });
  }
  function orphanScans() {
    if (useLocal) return Promise.resolve([]);
    return idbKeys('thumbs').then(function (keys) {
      var used = {};
      data.rolls.forEach(function (r) { for (var k in (r.scans || {})) used[r.scans[k]] = 1; });
      if (ui.canUndoRestore && ui.preRestore) ui.preRestore.rolls.forEach(function (r) { for (var k in (r.scans || {})) used[r.scans[k]] = 1; });
      return (keys || []).filter(function (k) { return !used[k]; });
    }).catch(function () { return []; });
  }
  function scanBytes() {
    var ids = [];
    data.rolls.forEach(function (r) { scannedFrames(r).forEach(function (n) { ids.push(r.scans[n]); }); });
    var total = 0;
    return ids.reduce(function (p, id) {
      return p.then(function () { return idbGet('scans', id).then(function (u) { total += u ? u.length * 0.75 : 0; }); });
    }, Promise.resolve()).then(function () { return total * 1.36; });
  }

  /* ---------- Files: backup, restore, CSV ---------- */
  function shareOrDownload(filename, content, mime) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    var file;
    try { file = new File([blob], filename, { type: mime }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: filename }).then(function () { return true; }).catch(function (err) {
        return err && err.name === 'AbortError' ? false : download(blob, filename);
      });
    }
    return Promise.resolve(download(blob, filename));
  }
  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
    return true;
  }
  function backup(withScans) {
    var stamp = todayISO();
    var copy = JSON.parse(JSON.stringify(data));
    copy.exportedAt = new Date().toISOString();
    delete copy.changes;
    var ready = Promise.resolve();
    if (withScans) {
      copy.scanData = {};
      var ids = [];
      data.rolls.forEach(function (r) { scannedFrames(r).forEach(function (n) { ids.push(r.scans[n]); }); });
      var i = 0;
      ready = ids.reduce(function (p, id) {
        return p.then(function () {
          setBusy('Packing scan ' + (++i) + ' of ' + ids.length + '…');
          return idbGet('scans', id).then(function (full) { if (full) copy.scanData[id] = { full: full, thumb: thumbs[id] }; });
        });
      }, Promise.resolve());
    }
    ready.then(function () {
      setBusy(withScans ? 'Making the file…' : '');
      var text = JSON.stringify(copy, null, withScans ? 0 : 2);
      setBusy('');
      return shareOrDownload('film-cabinet-backup-' + stamp + (withScans ? '-with-scans' : '') + '.json', text, 'application/json');
    }).then(function (ok) {
      if (!ok) return;
      data.lastBackup = new Date().toISOString();
      data.changes = 0;
      saveData(true); render(); toast('Backup saved. Keep that file somewhere safe.');
    }).catch(function () { setBusy(''); toast('Could not make the backup file. Try the smaller one without scans.'); });
  }
  function readRestoreFile(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    setBusy('Reading backup…');
    var reader = new FileReader();
    reader.onload = function () {
      setBusy('');
      var b;
      try { b = JSON.parse(reader.result); } catch (e) { toast('That file is not a Film Cabinet backup.'); return; }
      if (!b || b.app !== 'the-film-cabinet' || !Array.isArray(b.rolls) || !Array.isArray(b.cameras)) { toast('That file is not a Film Cabinet backup.'); return; }
      ui.picker = { type: 'restore', backup: b }; render();
    };
    reader.onerror = function () { setBusy(''); toast('Could not read that file.'); };
    reader.readAsText(file);
    input.value = '';
  }
  function doRestore() {
    var b = ui.picker.backup;
    var scanData = b.scanData || {};
    delete b.scanData;
    var maxNum = b.rolls.reduce(function (m, r) { return Math.max(m, r.num || 0); }, 0);
    b.nextRollNum = Math.max(b.nextRollNum || 1, maxNum + 1, data.nextRollNum || 1);
    delete b.exportedAt;
    var before = JSON.parse(JSON.stringify(data));
    ui.picker = null;
    var ids = Object.keys(scanData), i = 0;
    var p = useLocal ? Promise.resolve() : idbPut('kv', 'preRestore', before);
    ids.forEach(function (id) {
      p = p.then(function () {
        setBusy('Restoring scan ' + (++i) + ' of ' + ids.length + '…');
        var s = scanData[id];
        return idbPut('scans', id, s.full).then(function () { return idbPut('thumbs', id, s.thumb); }).then(function () { thumbs[id] = s.thumb; });
      });
    });
    p.then(function () {
      setBusy('');
      data = migrate(b);
      data.changes = 0;
      ui.preRestore = before; ui.canUndoRestore = !useLocal;
      saveData(true);
      ui.stack = []; ui.screen = 'dash'; render();
      toast('Restored ' + data.rolls.length + ' rolls' + (ids.length ? ' and ' + ids.length + ' scans' : '') + '.');
    }).catch(function () { setBusy(''); render(); toast('Restore stopped partway. Nothing on this phone was replaced.'); });
  }
  function undoRestore() {
    var prev = ui.preRestore;
    var p = prev ? Promise.resolve(prev) : idbGet('kv', 'preRestore');
    p.then(function (d) {
      if (!d) { toast('Nothing to undo.'); return; }
      data = migrate(d);
      ui.canUndoRestore = false; ui.preRestore = null;
      return saveData(true).then(function () { return idbDel('kv', 'preRestore'); }).then(function () { render(); toast('Put back what was here before the restore.'); });
    });
  }
  function keepRestore() {
    ui.canUndoRestore = false; ui.preRestore = null;
    idbDel('kv', 'preRestore').catch(function () {});
    render();
  }
  function csvCell(v) { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function csv(rows) { return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }
  function csvRolls() {
    var rows = [['Roll ID', 'Brand', 'Stock', 'Format', 'ISO', 'Exposures', 'Status', 'Camera', 'Purchased', 'Price', 'Bought from', 'Expires', 'Loaded', 'Finished', 'Frames logged', 'Lab', 'Process', 'Push/pull', 'Ordered', 'Sent', 'Order #', 'Lab cost', 'Returned', 'Scans', 'Notes']];
    data.rolls.slice().sort(function (a, b) { return a.num - b.num; }).forEach(function (r) {
      var L = r.lab || {};
      rows.push([r.id, r.brand, r.stock, r.format, r.iso, r.exp, r.status, r.cameraName, r.purchaseDate, r.price, r.store, r.expiry, r.loadedAt, r.finishedAt, frameCount(r), L.name, L.process, L.push, L.scansOrder, L.sent, L.order, L.cost, L.returned, scanCount(r), r.notes]);
    });
    shareOrDownload('film-cabinet-rolls-' + todayISO() + '.csv', csv(rows), 'text/csv');
  }
  function frameRows(rolls) {
    var rows = [['Roll ID', 'Stock', 'Frame', 'Subject', 'Location', 'Date & time', 'Camera', 'Lens', 'Aperture', 'Shutter', 'Exp. comp.', 'Filters', 'Light & weather', 'Tags', 'Favorite', 'Scan', 'Notes']];
    rolls.slice().sort(function (a, b) { return a.num - b.num; }).forEach(function (r) {
      Object.keys(r.frames).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
        var f = r.frames[n];
        rows.push([r.id, rollName(r), n, f.subject, f.location, fmtStamp(f.time), f.camera, f.lens, f.ap, f.sh, f.ec, f.filters, f.conditions, (f.tags || []).join('; '), f.fav ? 'yes' : '', scanId(r, n) ? 'yes' : '', f.notes]);
      });
    });
    return rows;
  }
  function csvFrames() { shareOrDownload('film-cabinet-frames-' + todayISO() + '.csv', csv(frameRows(data.rolls)), 'text/csv'); }
  function csvRoll(r) { shareOrDownload(r.id + '-frames.csv', csv(frameRows([r])), 'text/csv'); }

  /* =========================================================
     7. PDF MAKER (Stage 3) — a tiny, self-contained PDF writer
     US Letter pages, measured in points from the top-left corner.
     ========================================================= */
  var WIN = { '’': '\x92', '‘': '\x91', '“': '\x93', '”': '\x94', '–': '\x96', '—': '\x97', '…': '\x85', '•': '\x95', '›': '\x9B', '‹': '\x8B', '★': '*', '▸': '>', '●': '\x95', '✎': '' };
  function pdfText(s) {
    s = String(s == null ? '' : s);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (WIN[ch] !== undefined) ch = WIN[ch];
      else if (s.charCodeAt(i) > 255) ch = '?';
      if (ch === '\\' || ch === '(' || ch === ')') ch = '\\' + ch;
      out += ch;
    }
    return out.replace(/[\r\n\t]+/g, ' ');
  }
  function Pdf() { this.pages = []; this.cur = null; this.W = 612; this.H = 792; }
  Pdf.prototype.page = function () { this.cur = []; this.pages.push(this.cur); return this; };
  Pdf.prototype.text = function (x, y, s, size, font, gray) {
    this.cur.push('BT /' + (font || 'C') + ' ' + size + ' Tf ' + (gray == null ? 0 : gray) + ' g ' + x.toFixed(1) + ' ' + (this.H - y).toFixed(1) + ' Td (' + pdfText(s) + ') Tj ET');
  };
  Pdf.prototype.rect = function (x, y, w, h, o) {
    o = o || {};
    var s = (o.dash ? '[4 3] 0 d ' : '[] 0 d ') + (o.lw || 0.8) + ' w ' + (o.fill != null ? o.fill + ' g ' : '') + (o.stroke != null ? o.stroke + ' G ' : '0 G ');
    s += x.toFixed(1) + ' ' + (this.H - y - h).toFixed(1) + ' ' + w.toFixed(1) + ' ' + h.toFixed(1) + ' re ' + (o.fill != null ? (o.noStroke ? 'f' : 'B') : 'S');
    this.cur.push(s);
  };
  Pdf.prototype.line = function (x1, y1, x2, y2, o) {
    o = o || {};
    this.cur.push((o.dash ? '[2 2] 0 d ' : '[] 0 d ') + (o.lw || 0.6) + ' w ' + (o.gray != null ? o.gray : 0) + ' G ' + x1.toFixed(1) + ' ' + (this.H - y1).toFixed(1) + ' m ' + x2.toFixed(1) + ' ' + (this.H - y2).toFixed(1) + ' l S');
  };
  Pdf.prototype.blob = function () {
    var objs = [];
    var fonts = { H: 'Helvetica', HB: 'Helvetica-Bold', C: 'Courier', CB: 'Courier-Bold' };
    var fontNames = Object.keys(fonts);
    var firstPage = 3 + fontNames.length;
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    var kids = this.pages.map(function (p, i) { return (firstPage + i * 2) + ' 0 R'; });
    objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + this.pages.length + ' >>';
    var fontRes = fontNames.map(function (k, i) {
      objs[3 + i] = '<< /Type /Font /Subtype /Type1 /BaseFont /' + fonts[k] + ' /Encoding /WinAnsiEncoding >>';
      return '/' + k + ' ' + (3 + i) + ' 0 R';
    }).join(' ');
    var self = this;
    this.pages.forEach(function (ops, i) {
      var pn = firstPage + i * 2, cn = pn + 1, stream = ops.join('\n');
      objs[pn] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + self.W + ' ' + self.H + '] /Resources << /Font << ' + fontRes + ' >> >> /Contents ' + cn + ' 0 R >>';
      objs[cn] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
    });
    var out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offsets = [];
    for (var n = 1; n < objs.length; n++) { offsets[n] = out.length; out += n + ' 0 obj\n' + objs[n] + '\nendobj\n'; }
    var xref = out.length;
    out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
    for (var m = 1; m < objs.length; m++) out += pad(offsets[m], 10) + ' 00000 n \n';
    out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
    var bytes = new Uint8Array(out.length);
    for (var b = 0; b < out.length; b++) bytes[b] = out.charCodeAt(b) & 255;
    return new Blob([bytes], { type: 'application/pdf' });
  };
  function fit(s, width, size) { s = String(s || ''); var max = Math.floor(width / (size * 0.6)); return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s; }
  function wrap(s, width, size) {
    var max = Math.max(4, Math.floor(width / (size * 0.6))), words = String(s || '').split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      while (w.length > max) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, max)); w = w.slice(max); }
      if (!cur) cur = w; else if ((cur + ' ' + w).length <= max) cur += ' ' + w; else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  function pushText(r) { var p = r.lab && r.lab.push; return p && p !== 'Box speed' ? p.toUpperCase() : ''; }
  function drawCanisterLabel(doc, x, y, w, h, r) {
    doc.rect(x, y, w, h, { dash: true, lw: 0.7 });
    doc.text(x + 8, y + 24, r.id, 20, 'HB');
    var proc = [(r.lab && r.lab.process) || guessProcess(r), pushText(r)].filter(Boolean).join(' ');
    doc.text(x + w - 8 - proc.length * 9 * 0.6, y + 22, proc, 9, 'CB');
    doc.text(x + 8, y + 39, fit(rollName(r), w - 16, 8.5), 8.5, 'C');
    doc.text(x + 8, y + 51, fit([r.format, r.iso ? 'ISO ' + r.iso : '', r.exp + ' exp'].filter(Boolean).join(' · '), w - 16, 7.5), 7.5, 'C', 0.35);
  }
  function labSheetPdf(r) {
    var doc = new Pdf().page(), L = r.lab || {}, M = 48, W = 612 - M * 2, y;
    doc.text(M, 54, 'THE FILM CABINET  ·  LAB SHEET', 9, 'CB', 0.35);
    doc.text(M + W - 90, 54, fmtDate(todayISO()), 9, 'C', 0.35);
    doc.line(M, 62, M + W, 62, { lw: 1.2 });
    doc.text(M, 118, r.id, 54, 'HB');
    doc.text(M, 146, fit(rollName(r), W, 16), 16, 'CB');
    doc.text(M, 166, [r.format, r.iso ? 'ISO ' + r.iso : '', r.exp + ' exposures', frameCount(r) + ' logged'].filter(Boolean).join('  ·  '), 10, 'C', 0.25);
    var proc = [L.process || guessProcess(r), L.push && L.push !== 'Box speed' ? L.push : 'box speed'].join(', ');
    var rows = [['Process', proc], ['Ordering', L.scansOrder || '—'], ['Lab', L.name || '—'], ['Order #', L.order || '—'], ['Date sent', L.sent ? fmtDate(L.sent) : '—'], ['Camera', r.cameraName || '—'], ['Loaded', fmtDate(r.loadedAt)], ['Finished', fmtDate(r.finishedAt)]];
    y = 192;
    var colW = W / 2;
    rows.forEach(function (row, i) {
      var cx = M + (i % 2) * colW, cy = y + Math.floor(i / 2) * 40;
      doc.rect(cx, cy, colW - 6, 34, { lw: 0.6, stroke: 0.6 });
      doc.text(cx + 8, cy + 12, row[0].toUpperCase(), 7, 'CB', 0.45);
      doc.text(cx + 8, cy + 27, fit(row[1], colW - 22, 11), 11, 'C');
    });
    y += Math.ceil(rows.length / 2) * 40 + 10;
    doc.text(M, y + 4, 'NOTES FOR THE LAB', 8, 'CB', 0.45);
    var nl = wrap(L.notes || 'None.', W, 11);
    nl.slice(0, 6).forEach(function (l, i) { doc.text(M, y + 22 + i * 15, l, 11, 'C'); });
    y += 22 + Math.min(nl.length, 6) * 15 + 12;
    doc.line(M, y, M + W, y, { dash: true, gray: 0.5 });
    doc.text(M, y + 18, 'CUT OUT AND TAPE TO THE CANISTER OR BAG', 8, 'CB', 0.45);
    var lw = (W - 12) / 2;
    drawCanisterLabel(doc, M, y + 28, lw, 62, r);
    drawCanisterLabel(doc, M + lw + 12, y + 28, lw, 62, r);
    // Frame log
    var keys = Object.keys(r.frames).map(Number).sort(function (a, b) { return a - b; });
    y += 120;
    function header() {
      doc.text(M, y, 'FRAME LOG  ·  ' + r.id, 8, 'CB', 0.45); y += 8;
      doc.line(M, y, M + W, y, { lw: 0.8 }); y += 14;
    }
    if (!keys.length) { doc.text(M, y, 'No frames logged on this roll.', 10, 'C', 0.4); }
    else {
      if (y > 680) { doc.page(); y = 60; }
      header();
      keys.forEach(function (k) {
        var f = r.frames[k];
        var meta = [f.location, f.ap, f.sh, f.lens, f.filters].filter(Boolean).join(' · ');
        var noteLines = f.notes ? wrap('"' + f.notes + '"', W - 34, 8) : [];
        var need = 14 + (meta ? 11 : 0) + noteLines.length * 10 + 6;
        if (y + need > 750) { doc.page(); y = 60; header(); }
        doc.text(M, y, pad(k, 2), 10, 'CB');
        doc.text(M + 26, y, fit(f.subject + (f.fav ? ' *' : ''), W - 34, 10), 10, 'C');
        y += 12;
        if (meta) { doc.text(M + 26, y, fit(meta, W - 34, 8), 8, 'C', 0.4); y += 11; }
        noteLines.forEach(function (l) { doc.text(M + 26, y, l, 8, 'C', 0.25); y += 10; });
        y += 6;
      });
    }
    doc.pages.forEach(function (p, i) {
      doc.cur = p;
      doc.text(M, 770, 'The Film Cabinet · ' + r.id + ' · page ' + (i + 1) + ' of ' + doc.pages.length, 7, 'C', 0.5);
    });
    shareOrDownload(r.id + '-lab-sheet.pdf', doc.blob(), 'application/pdf');
  }
  function labelsPdf(rolls) {
    var doc = new Pdf().page(), M = 36, cols = 3, gap = 10, w = (612 - M * 2 - gap * (cols - 1)) / cols, h = 62, y = 70;
    doc.text(M, 50, 'THE FILM CABINET  ·  CANISTER LABELS  ·  ' + rolls.length + ' ROLL' + (rolls.length === 1 ? '' : 'S'), 9, 'CB', 0.35);
    rolls.slice().sort(function (a, b) { return a.num - b.num; }).forEach(function (r, i) {
      var col = i % cols;
      if (i && col === 0) y += h + gap;
      if (y + h > 760) { doc.page(); y = 50; }
      drawCanisterLabel(doc, M + col * (w + gap), y, w, h, r);
    });
    shareOrDownload('film-cabinet-labels-' + todayISO() + '.pdf', doc.blob(), 'application/pdf');
  }

  /* =========================================================
     8. TAPS & TYPING
     ========================================================= */
  var actions = {
    back: function () { if (ui.screen === 'form') ui.form = null; if (ui.screen === 'lab') ui.labForm = null; if (ui.screen === 'match') ui.match = null; goBack(); },
    go: function (el) { go(el.dataset.s); },
    openGroup: function (el) { ui.group = el.dataset.g; ui.fmt = 'all'; ui.stock = 'all'; ui.cam = 'all'; ui.q = ''; go('inv'); },
    setGroup: function (el) { ui.group = el.dataset.g; render(); },
    setFmt: function (el) { ui.fmt = el.dataset.f; render(); },
    openRoll: function (el) { ui.picker = null; ui.noteFilter = 'all'; go('roll', { rollId: el.dataset.id }); },
    openFind: function () { go('find'); },
    findFav: function () { ui.findFav = !ui.findFav; render(); },
    findScans: function () { ui.findScans = !ui.findScans; render(); },
    findTag: function (el) { ui.findTag = ui.findTag === el.dataset.v ? '' : el.dataset.v; render(); },
    rollView: function (el) { ui.rollView = el.dataset.v; rememberScroll(); render(); },
    noteFilter: function (el) { ui.noteFilter = el.dataset.v; rememberScroll(); render(); },
    logNext: function (el) { var r = getRoll(el.dataset.id); ui.picker = null; openSheet(r.id, nextFree(r)); },
    editFrame: function (el) { openSheet(el.dataset.id, +el.dataset.n); },
    quickFrame: quickFrame,
    newRoll: function () { ui.form = newForm(); go('form'); },
    editRoll: function (el) {
      var r = getRoll(el.dataset.id);
      ui.form = { editing: r.id, brand: r.brand || '', stock: r.stock || '', format: r.format, iso: r.iso || '', isoTouched: true, exp: String(r.exp), purchaseDate: r.purchaseDate || '', price: r.price || '', store: r.store || '', expiry: r.expiry || '', notes: r.notes || '' };
      go('form');
    },
    formBrand: function (el) { readForm(); ui.form.brand = el.dataset.v; rememberScroll(); render(); },
    formFormat: function (el) { readForm(); ui.form.format = el.dataset.v; if (el.dataset.v === '120' && ui.form.exp === '36') ui.form.exp = '12'; rememberScroll(); render(); },
    formExp: function (el) { readForm(); ui.form.exp = el.dataset.v; rememberScroll(); render(); },
    formCopies: function (el) { readForm(); ui.form.copies = Math.max(1, Math.min(20, (ui.form.copies || 1) + (+el.dataset.v))); rememberScroll(); render(); },
    saveRoll: saveRoll,
    loadRoll: function (el) {
      if (data.cameras.length > 1) { ui.picker = { type: 'chooseCamera', rollId: el.dataset.id }; render(); }
      else loadInto(el.dataset.id, defaultCamera().id);
    },
    loadInto: function (el) { loadInto(ui.picker.rollId, el.dataset.cam); },
    askFinishEarly: function (el) { ui.picker = { type: 'finishEarly', rollId: el.dataset.id }; render(); },
    finishEarly: function () {
      var r = getRoll(ui.picker.rollId);
      r.status = 'Finished'; r.finishedAt = todayISO(); r.updatedAt = new Date().toISOString();
      saveData(); ui.picker = null; render(); toast(r.id + ' marked finished with ' + frameCount(r) + ' frames.');
    },
    archiveRoll: function (el) { ui.picker = { rollId: el.dataset.id }; setStatus('Archived'); },
    pickStatus: function (el) { ui.picker = { type: 'status', rollId: el.dataset.id }; render(); },
    setStatus: function (el) { setStatus(el.dataset.st); },
    askDeleteRoll: function (el) { ui.picker = { type: 'deleteRoll', rollId: el.dataset.id }; render(); },
    deleteRoll: function () {
      var id = ui.picker.rollId, r = getRoll(id);
      var ids = Object.keys(r.scans || {}).map(function (k) { return r.scans[k]; });
      data.rolls = data.rolls.filter(function (x) { return x.id !== id; });
      saveData();
      if (!ui.canUndoRestore) ids.forEach(deleteScanData);
      ui.picker = null; goBack(); toast(id + ' deleted. Its ID stays retired.');
    },
    closePicker: function () { ui.picker = null; render(); },
    closeSheet: closeSheet,
    toggleFav: function (el) {
      var d = ui.sheet.draft; d.fav = !d.fav;
      el.setAttribute('aria-pressed', d.fav);
      el.innerHTML = starIcon(26, d.fav ? 'var(--gold)' : 'transparent', 'var(--gold)');
    },
    draftChip: function (el) {
      var d = ui.sheet.draft, k = el.dataset.k, v = el.dataset.v;
      if (k === 'tags') {
        var i = d.tags.indexOf(v);
        if (i >= 0) d.tags.splice(i, 1); else d.tags.push(v);
        el.classList.toggle('on', i < 0); el.setAttribute('aria-pressed', i < 0);
      } else {
        var on = d[k] !== v;
        d[k] = on ? v : '';
        var sibs = el.parentNode.querySelectorAll('.chip');
        for (var j = 0; j < sibs.length; j++) { sibs[j].classList.remove('on'); sibs[j].setAttribute('aria-pressed', 'false'); }
        if (on) { el.classList.add('on'); el.setAttribute('aria-pressed', 'true'); }
      }
    },
    sameSettings: function (el) {
      var s = ui.sheet, r = getRoll(s.rollId), f = r.frames[+el.dataset.n];
      s.draft.ap = f.ap || ''; s.draft.sh = f.sh || '';
      if (f.conditions && !s.draft.conditions) s.draft.conditions = f.conditions;
      if (f.filters && !s.draft.filters) s.draft.filters = f.filters;
      ui.moreOpen = true; keepSheetScroll(render);
    },
    toggleMore: function (el) {
      var box = document.getElementById('more');
      var open = box.hasAttribute('hidden');
      if (open) box.removeAttribute('hidden'); else box.setAttribute('hidden', '');
      ui.moreOpen = open;
      el.setAttribute('aria-expanded', open);
      el.querySelector('.s').textContent = open ? '–' : '+';
    },
    saveFrame: function (el) { saveFrame(el.dataset.next === '1'); },
    askClearFrame: function () { ui.picker = { type: 'clearFrame' }; render(); },
    clearFrame: function () {
      var s = ui.sheet, r = getRoll(s.rollId);
      delete r.frames[s.n]; r.updatedAt = new Date().toISOString();
      saveData(); ui.picker = null; ui.sheet = null; render(); toast('Frame ' + s.n + ' cleared.');
    },
    askRemoveScan: function () { ui.picker = { type: 'removeScan' }; render(); },
    removeScan: function () {
      var s = ui.sheet, r = getRoll(s.rollId), id = r.scans[s.n];
      delete r.scans[s.n];
      saveData();
      if (id && !ui.canUndoRestore) deleteScanData(id);
      ui.picker = null; render(); toast('Scan removed from frame ' + s.n + '.');
    },
    openViewer: function (el) { ui.viewer = { rollId: el.dataset.id, n: +el.dataset.n }; render(); },
    viewFirstScan: function (el) { var r = getRoll(el.dataset.id), l = scannedFrames(r); if (l.length) { ui.viewer = { rollId: r.id, n: l[0] }; render(); } },
    closeViewer: function () { ui.viewer = null; render(); },
    viewStep: function (el) { stepViewer(+el.dataset.v); },
    shareScan: function () {
      var v = ui.viewer, r = getRoll(v.rollId), sid = scanId(r, v.n);
      idbGet('scans', sid).then(function (url) {
        if (!url) return;
        var bin = atob(url.split(',')[1]), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        shareOrDownload(r.id + '-' + pad(v.n, 2) + '.jpg', new Blob([bytes], { type: 'image/jpeg' }), 'image/jpeg');
      });
    },
    matchStart: function (el) { var r = getRoll(ui.match.rollId); ui.match.start = Math.max(1, Math.min(r.exp, ui.match.start + (+el.dataset.v))); rememberScroll(); render(); },
    matchReverse: function () { ui.match.reverse = !ui.match.reverse; rememberScroll(); render(); },
    matchSkip: function (el) {
      var items = ui.match.items.slice(); if (ui.match.reverse) items.reverse();
      var it = items[+el.dataset.i]; it.skip = !it.skip; rememberScroll(); render();
    },
    saveMatch: saveMatch,
    openLab: function (el) { openLabForm(el.dataset.id, el.dataset.mode || 'edit'); },
    labName: function (el) { readLabForm(); ui.labForm.name = el.dataset.v; rememberScroll(); render(); },
    labProcess: function (el) { readLabForm(); ui.labForm.process = el.dataset.v; rememberScroll(); render(); },
    labPush: function (el) { readLabForm(); ui.labForm.push = el.dataset.v; rememberScroll(); render(); },
    labScans: function (el) { readLabForm(); ui.labForm.scansOrder = el.dataset.v; rememberScroll(); render(); },
    saveLab: function (el) { saveLab(el.dataset.pdf === '1'); },
    labSheet: function (el) { labSheetPdf(getRoll(el.dataset.id)); },
    labelsPdf: function () { labelsPdf(invFiltered()); },
    csvRoll: function (el) { csvRoll(getRoll(el.dataset.id)); },
    makeDefault: function (el) { data.defaultCameraId = el.dataset.id; saveData(); render(); toast(getCamera(el.dataset.id).name + ' is now the default camera.'); },
    camFmt: function (el) {
      var sibs = document.querySelectorAll('#c-fmt .chip');
      for (var i = 0; i < sibs.length; i++) sibs[i].classList.remove('on');
      el.classList.add('on');
    },
    addCamera: function () {
      var name = (document.getElementById('c-name').value || '').trim();
      var fmtEl = document.querySelector('#c-fmt .chip.on');
      if (!name) { toast('Type a camera name first.'); return; }
      data.cameras.push({ id: 'cam-' + (data.nextCameraNum || data.cameras.length + 1), name: name, format: fmtEl ? fmtEl.dataset.v : '35mm' });
      data.nextCameraNum = (data.nextCameraNum || data.cameras.length) + 1;
      saveData(); render(); toast(name + ' added.');
    },
    askRenameCamera: function (el) { ui.picker = { type: 'renameCamera', camId: el.dataset.id }; render(); var i = document.getElementById('rename-cam'); if (i) i.focus(); },
    renameCamera: function () {
      var c = getCamera(ui.picker.camId), name = (document.getElementById('rename-cam').value || '').trim();
      if (!name) { toast('Type a name.'); return; }
      data.rolls.forEach(function (r) { if (r.cameraId === c.id) r.cameraName = name; });
      c.name = name; saveData(); ui.picker = null; render(); toast('Renamed to ' + name + '.');
    },
    askRemoveCamera: function (el) { ui.picker = { type: 'removeCamera', camId: el.dataset.id }; render(); },
    removeCamera: function () {
      var id = ui.picker.camId;
      data.cameras = data.cameras.filter(function (c) { return c.id !== id; });
      saveData(); ui.picker = null; render(); toast('Camera removed.');
    },
    backup: function (el) { backup(el.dataset.scans === '1'); },
    doRestore: doRestore,
    undoRestore: undoRestore,
    keepRestore: keepRestore,
    tidy: function () {
      orphanScans().then(function (ids) {
        return Promise.all(ids.map(deleteScanData)).then(function () { render(); toast('Removed ' + ids.length + ' unused scan' + (ids.length === 1 ? '' : 's') + '.'); });
      });
    },
    csvRolls: csvRolls,
    csvFrames: csvFrames
  };
  function keepSheetScroll(fn) {
    var sh = appEl.querySelector('.sheet'), top = sh ? sh.scrollTop : 0;
    fn();
    var sh2 = appEl.querySelector('.sheet'); if (sh2) sh2.scrollTop = top;
  }
  function stepViewer(dir) {
    var v = ui.viewer; if (!v) return;
    var r = getRoll(v.rollId), list = scannedFrames(r), i = list.indexOf(v.n) + dir;
    if (i < 0 || i >= list.length) return;
    v.n = list[i]; render();
  }

  appEl.addEventListener('click', function (e) {
    var el = e.target.closest('[data-a]');
    if (!el || !appEl.contains(el) || el.disabled) return;
    var fn = actions[el.dataset.a];
    if (fn) { e.preventDefault(); fn(el); }
  });
  appEl.addEventListener('input', function (e) {
    var el = e.target;
    if (el.dataset.draft && ui.sheet) ui.sheet.draft[el.dataset.draft] = el.value;
    if (el.id === 'f-iso' && ui.form) ui.form.isoTouched = true;
    if (el.id === 'f-stock' && ui.form && !ui.form.isoTouched) {
      var iso = document.getElementById('f-iso');
      if (iso) iso.value = guessIso(el.value);
    }
    if (el.id === 'inv-q') {
      ui.q = el.value;
      var list = invFiltered();
      document.getElementById('inv-list').innerHTML = invRowsHtml(list);
      document.getElementById('inv-count').textContent = list.length + (list.length === 1 ? ' roll' : ' rolls');
    }
    if (el.id === 'find-q') {
      ui.findQ = el.value;
      var res = findResults();
      document.getElementById('find-list').innerHTML = findRowsHtml(res);
      document.getElementById('find-count').textContent = res.length + (res.length === 1 ? ' frame' : ' frames');
    }
  });
  appEl.addEventListener('change', function (e) {
    var el = e.target;
    var c = el.dataset.change;
    if (c === 'setStock') { ui.stock = el.value; render(); }
    if (c === 'setCam') { ui.cam = el.value; render(); }
    if (c === 'setSort') { ui.sort = el.value; render(); }
    if (c === 'restoreFile') readRestoreFile(el);
    if (c === 'scanFiles') onScanFiles(el);
    if (c === 'frameScan') onFrameScan(el);
  });
  appEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.draft && e.target.tagName === 'INPUT') {
      e.preventDefault();
      var inputs = Array.prototype.slice.call(appEl.querySelectorAll('.sheet [data-draft]'));
      var i = inputs.indexOf(e.target);
      if (inputs[i + 1]) inputs[i + 1].focus(); else e.target.blur();
    }
    if (e.key === 'Enter' && (e.target.id === 'inv-q' || e.target.id === 'find-q')) e.target.blur();
    if (ui.viewer && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) stepViewer(e.key === 'ArrowLeft' ? -1 : 1);
    if (ui.viewer && e.key === 'Escape') { ui.viewer = null; render(); }
  });
  var touchX = null;
  appEl.addEventListener('touchstart', function (e) { touchX = ui.viewer && e.target.closest('.vimg') ? e.touches[0].clientX : null; }, { passive: true });
  appEl.addEventListener('touchend', function (e) {
    if (touchX == null || !ui.viewer) return;
    var dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (Math.abs(dx) > 50) stepViewer(dx < 0 ? 1 : -1);
  }, { passive: true });

  /* =========================================================
     9. START
     ========================================================= */
  loadData().then(function (saved) {
    data = saved && saved.app === 'the-film-cabinet' ? migrate(saved) : freshData();
    if (!saved) saveData(true);
    return loadThumbs().then(function () {
      if (useLocal) return null;
      return idbGet('kv', 'preRestore').catch(function () { return null; });
    });
  }).then(function (pre) {
    if (pre) { ui.preRestore = pre; ui.canUndoRestore = true; }
    render();
  });
  window.__filmCabinet = { get data() { return data; }, get thumbs() { return thumbs; }, ui: ui, Pdf: Pdf };
})();
