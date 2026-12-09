/* The Film Cabinet — Stage 1
   Part of The Field Station.
   Everything is stored on this device (IndexedDB). No accounts, no cloud. */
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
  var APERTURES = ['f/1.4', 'f/1.7', 'f/2', 'f/2.8', 'f/4', 'f/5.6', 'f/8', 'f/11', 'f/16', 'f/22'];
  var SHUTTERS = ['B', '1s', '1/2', '1/4', '1/8', '1/15', '1/30', '1/60', '1/125', '1/250', '1/500', '1/1000'];
  var TAGS = ['landscape', 'portrait', 'wildlife', 'architecture', 'macro', 'street', 'botanical', 'night'];
  var CONDITIONS = ['sunny', 'overcast', 'golden hour', 'shade', 'indoors', 'night', 'rain', 'fog', 'snow'];
  var BRANDS = ['Kodak', 'Ilford', 'Fujifilm', 'CineStill', 'Lomography', 'Harman', 'Foma'];
  var FORMATS = ['35mm', '120', '110', '4x5'];
  var EXPOSURES = ['12', '24', '36'];
  var STOCK_SUGGESTIONS = ['Portra 160', 'Portra 400', 'Portra 800', 'Gold 200', 'Ultramax 400', 'ColorPlus 200', 'Ektar 100', 'Tri-X 400', 'T-Max 100', 'T-Max 400', 'Ektachrome E100', 'HP5 Plus 400', 'FP4 Plus 125', 'Delta 100', 'Delta 400', 'Delta 3200', 'Pan F Plus 50', 'XP2 Super 400', 'Kentmere 400', 'Fujicolor 200', 'Superia X-TRA 400', 'Velvia 50', 'Provia 100F', '800T', '400D', '50D', 'Color Negative 400', 'Phoenix 200', 'Fomapan 100'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var ICON_BACK = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 L6.5 10 L12.5 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function starIcon(size, fill, stroke) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" fill="' + fill + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="1.6" stroke-linejoin="round"' : '') + '/></svg>';
  }

  /* =========================================================
     2. SAVING ON THE DEVICE
     ========================================================= */
  var DB_NAME = 'film-cabinet';
  var STORE = 'kv';
  var useLocal = false;

  function openDB() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function loadData() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var r = db.transaction(STORE).objectStore(STORE).get('data');
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { reject(r.error); };
      });
    }).catch(function () {
      useLocal = true;
      try { return JSON.parse(localStorage.getItem('film-cabinet-data') || 'null'); } catch (e) { return null; }
    });
  }
  var saving = Promise.resolve();
  function saveData() {
    data.updatedAt = new Date().toISOString();
    var snapshot = JSON.parse(JSON.stringify(data));
    saving = saving.then(function () {
      if (useLocal) { localStorage.setItem('film-cabinet-data', JSON.stringify(snapshot)); return; }
      return openDB().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(snapshot, 'data');
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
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
      app: 'the-film-cabinet', version: 1, nextRollNum: 1,
      defaultCameraId: 'cam-1', nextCameraNum: 2,
      cameras: [{ id: 'cam-1', name: 'Pentax K1000', format: '35mm' }],
      rolls: [], lastBackup: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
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
  function getRoll(id) { for (var i = 0; i < data.rolls.length; i++) if (data.rolls[i].id === id) return data.rolls[i]; return null; }
  function getCamera(id) { for (var i = 0; i < data.cameras.length; i++) if (data.cameras[i].id === id) return data.cameras[i]; return null; }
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
  function byTimeDesc(a, b) { return (b.time || '').localeCompare(a.time || ''); }

  /* =========================================================
     4. APP STATE
     ========================================================= */
  var data = null;
  var ui = {
    screen: 'dash', stack: [], rollId: null,
    group: 'all', fmt: 'all', stock: 'all',
    sheet: null,       // { rollId, n, draft, isNew, locFrom }
    picker: null,      // { type: 'status' | 'deleteRoll' | 'restore' | 'removeCamera' | 'clearFrame' | 'chooseRoll', ... }
    form: null,        // add/edit roll form draft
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
  function goHome() { rememberScroll(); ui.stack = []; ui.screen = 'dash'; render(); }
  function screenKey() { return ui.screen + ':' + (ui.rollId || '') + ':' + ui.group; }
  function rememberScroll() { var s = appEl.querySelector('.screen'); if (s) scrollMem[screenKey()] = s.scrollTop; }

  var toastTimer = null;
  function toast(msg) {
    ui.toast = msg;
    var el = appEl.querySelector('.toast');
    if (el) { el.textContent = msg; } else { appEl.insertAdjacentHTML('beforeend', '<div class="toast" role="status">' + esc(msg) + '</div>'); }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast = ''; var t = appEl.querySelector('.toast'); if (t) t.remove(); }, 2600);
  }

  /* =========================================================
     5. SCREENS
     ========================================================= */
  function render() {
    var html = '';
    if (ui.screen === 'dash') html = viewDash();
    else if (ui.screen === 'inv') html = viewInventory();
    else if (ui.screen === 'roll') html = viewRoll();
    else if (ui.screen === 'form') html = viewForm();
    else if (ui.screen === 'cams') html = viewCameras();
    else if (ui.screen === 'data') html = viewData();
    if (ui.sheet) html += viewSheet();
    if (ui.picker) html += viewPicker();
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
    return 'Back';
  }

  /* ---------- Dashboard ---------- */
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

    var recent = [];
    rolls.forEach(function (r) { Object.keys(r.frames).forEach(function (k) { var f = r.frames[k]; recent.push({ r: r, n: +k, f: f, time: f.time }); }); });
    recent.sort(byTimeDesc);
    var recentHtml = recent.slice(0, 5).map(function (x) {
      return '<button class="row" data-a="editFrame" data-id="' + esc(x.r.id) + '" data-n="' + x.n + '">' +
        '<span class="num">' + pad(x.n, 2) + '</span><span class="main"><span class="t">' + esc(x.f.subject) + '</span>' +
        '<span class="m">' + esc([x.r.id, x.f.location].filter(Boolean).join(' · ').toUpperCase()) + '</span></span></button>';
    }).join('');

    var body = '';
    if (!rolls.length) {
      body = '<div class="empty"><p>The cabinet is empty. Add your first roll and it becomes FC-001.</p><button class="btn primary" data-a="newRoll">+ Add a roll</button></div>';
    } else {
      body = cams;
      if (!loaded.length) body += '<div class="empty"><p>Nothing in the camera. Open an unused roll to load it.</p><button class="btn gold" data-a="openGroup" data-g="inv">See unused rolls</button></div>';
      if (recentHtml) body += '<div class="section kicker">Recent frames</div><div class="list">' + recentHtml + '</div>';
      body += '<button class="btn dashed" style="margin-top:16px" data-a="openGroup" data-g="all">Browse all ' + rolls.length + ' rolls ›</button>';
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
  function viewInventory() {
    var rolls = data.rolls;
    var formats = [], stocks = [];
    rolls.forEach(function (r) {
      if (formats.indexOf(r.format) < 0) formats.push(r.format);
      var nm = rollName(r); if (stocks.indexOf(nm) < 0) stocks.push(nm);
    });
    stocks.sort();
    if (ui.fmt !== 'all' && formats.indexOf(ui.fmt) < 0) ui.fmt = 'all';
    if (ui.stock !== 'all' && stocks.indexOf(ui.stock) < 0) ui.stock = 'all';
    var list = rolls.filter(function (r) {
      return inGroup(r, ui.group) && (ui.fmt === 'all' || r.format === ui.fmt) && (ui.stock === 'all' || rollName(r) === ui.stock);
    }).sort(function (a, b) { return b.num - a.num; });

    var groupChips = GROUP_ORDER.map(function (g) {
      var c = rolls.filter(function (r) { return inGroup(r, g); }).length;
      return '<button class="chip' + (ui.group === g ? ' on' : '') + '" aria-pressed="' + (ui.group === g) + '" data-a="setGroup" data-g="' + g + '">' + GROUPS[g].label.toUpperCase() + ' ' + c + '</button>';
    }).join('');
    var fmtChips = formats.length > 1 ? '<div class="chips" style="margin-top:8px">' + ['all'].concat(formats).map(function (f) {
      return '<button class="chip' + (ui.fmt === f ? ' on' : '') + '" data-a="setFmt" data-f="' + esc(f) + '" style="height:36px;font-weight:400">' + (f === 'all' ? 'ALL FORMATS' : esc(f)) + '</button>';
    }).join('') + '</div>' : '';
    var stockSel = stocks.length > 1 ? '<label class="field" style="margin-top:10px"><span class="lab">Film stock</span><select class="input" data-change="setStock"><option value="all">All stocks</option>' +
      stocks.map(function (s) { return '<option' + (ui.stock === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' : '';

    var rows = list.map(function (r) {
      var bits = [r.format, r.exp + ' exp'];
      var n = frameCount(r);
      if (n) bits.push(n + ' logged');
      if (r.cameraName && r.status !== 'In inventory') bits.push(r.cameraName);
      if (r.status === 'In inventory' && r.expiry) bits.push('exp. ' + fmtDate(r.expiry));
      return '<button class="row solid" data-a="openRoll" data-id="' + esc(r.id) + '"><span class="main"><span class="rid">' + esc(r.id) + '</span>' +
        '<span class="t" style="font-size:18px">' + esc(rollName(r)) + '</span><span class="m">' + esc(bits.join(' · ')) + '</span></span>' + statusTag(r.status) + '</button>';
    }).join('');
    var countLine = list.length + (list.length === 1 ? ' roll' : ' rolls');
    return '<div class="screen nobar">' + backButton('Cabinet') +
      '<div class="kicker" style="font-size:10px;margin-top:6px">Roll inventory</div>' +
      '<h1 class="page">' + esc(GROUPS[ui.group].title) + '</h1>' +
      '<div class="small muted" style="margin-top:4px">' + countLine + '</div>' +
      '<div class="chips scroll" style="margin-top:12px">' + groupChips + '</div>' + fmtChips + stockSel +
      '<div style="margin-top:14px;border-top:1px solid var(--line)">' +
      (rows || '<div class="serif muted" style="padding:22px 0;font-style:italic;font-size:18px">Nothing in this drawer.</div>') + '</div>' +
      '<button class="btn dashed" style="margin-top:16px" data-a="newRoll">+ Add a roll</button>' +
      '</div>';
  }

  /* ---------- Roll page ---------- */
  function viewRoll() {
    var r = getRoll(ui.rollId);
    if (!r) { ui.screen = 'dash'; return viewDash(); }
    var keys = Object.keys(r.frames).map(Number).sort(function (a, b) { return a - b; });
    var nx = nextFree(r);
    var shooting = isLoaded(r) || r.status === 'In inventory';
    var favs = keys.filter(function (k) { return r.frames[k].fav; }).length;
    var cells = '';
    for (var i = 1; i <= r.exp; i++) {
      var f = r.frames[i];
      var cls = 'frame' + (f ? ' done' : '') + (isLoaded(r) && i === nx ? ' next' : '');
      cells += '<button class="' + cls + '" data-a="editFrame" data-id="' + esc(r.id) + '" data-n="' + i + '" aria-label="Frame ' + i + (f ? ': ' + esc(f.subject) : ', empty') + '">' + i +
        (f && f.fav ? starIcon(10, 'var(--terra)') : '') + '</button>';
    }
    var notes = keys.map(function (k) {
      var f = r.frames[k];
      var meta = [f.location, f.lens, f.ap, f.sh, f.ec, f.filters, f.conditions, (f.tags || []).join(', ')].filter(Boolean).join(' · ');
      return '<button class="row" data-a="editFrame" data-id="' + esc(r.id) + '" data-n="' + k + '"><span class="num">' + pad(k, 2) + '</span><span class="main">' +
        '<span class="t">' + esc(f.subject) + (f.fav ? '<span style="color:var(--safelight)"> ★</span>' : '') + '</span>' +
        (meta ? '<span class="m">' + esc(meta.toUpperCase()) + '</span>' : '') +
        (f.notes ? '<span class="note">“' + esc(f.notes) + '”</span>' : '') +
        '<span class="time">' + esc(fmtStamp(f.time)) + '</span></span></button>';
    }).join('');
    var edge = [shortName(r), r.id, String(r.format).toUpperCase(), r.exp + ' EXP', shortName(r), r.id, String(r.format).toUpperCase()].join('  ▸ ');
    var extra = [];
    if (r.purchaseDate) extra.push(['Bought', fmtDate(r.purchaseDate)]);
    if (r.price) extra.push(['Price', '$' + r.price]);
    if (r.store) extra.push(['From', r.store]);
    if (r.expiry) extra.push(['Expires', fmtDate(r.expiry)]);
    var extraHtml = extra.length ? '<div class="facts">' + extra.map(function (e) { return '<div><div class="k">' + e[0].toUpperCase() + '</div><div class="v">' + esc(e[1]) + '</div></div>'; }).join('') + '</div>' : '';

    var bar;
    if (r.status === 'In inventory') bar = '<button class="btn gold tall" data-a="loadRoll" data-id="' + esc(r.id) + '">Load into ' + esc(defaultCamera().name) + '</button>';
    else if (isLoaded(r) && nx) bar = '<button class="btn primary tall" data-a="logNext" data-id="' + esc(r.id) + '">Log frame ' + nx + '</button>';
    else bar = '<button class="btn tall" data-a="pickStatus" data-id="' + esc(r.id) + '">Update status ›</button>';

    var devText = {
      'Finished': 'Ready to send. Developer handoff (roll label, PDF, CSV) arrives in Stage 3.',
      'Sent for development': 'At the lab. Lab name, date sent, order number, cost and scan status arrive in Stage 3.',
      'Developed and returned': 'Back from the lab. Lab details arrive in Stage 3, scans in Stage 4.'
    }[r.status] || 'Not sent yet. Developer handoff and lab tracking arrive in Stage 3.';

    return '<div class="screen">' +
      '<div class="topline">' + backButton(prevLabel()) + '<button class="tag ' + STATUS_CLASS[r.status] + '" style="padding:8px 9px;font-family:inherit" data-a="pickStatus" data-id="' + esc(r.id) + '">' + esc(r.status) + ' ▾</button></div>' +
      '<div class="label">' +
      '<div class="topline" style="align-items:flex-start"><div><div class="small muted" style="font-size:10px;letter-spacing:2px">ROLL NO.</div><div class="bigid">' + esc(r.id) + '</div></div>' +
      '<div class="muted" style="text-align:right;font-size:11px;line-height:1.6">' + esc(r.format) + (r.iso ? ' · ISO ' + esc(r.iso) : '') + '<br>' + r.exp + ' EXPOSURES</div></div>' +
      '<div class="serif" style="font-size:26px;margin-top:4px">' + esc(rollName(r)) + '</div>' +
      '<div class="facts"><div><div class="k">CAMERA</div><div class="v">' + esc(r.cameraName || '—') + '</div></div>' +
      '<div><div class="k">LOADED</div><div class="v">' + fmtDate(r.loadedAt) + '</div></div>' +
      '<div><div class="k">FINISHED</div><div class="v">' + fmtDate(r.finishedAt) + '</div></div></div>' + extraHtml +
      (r.notes ? '<div class="serif" style="font-style:italic;color:var(--safelight);margin-top:10px;font-size:15px">“' + esc(r.notes) + '”</div>' : '') +
      '</div>' +
      '<div class="stats3"><div><div class="n">' + keys.length + '</div><div class="l">LOGGED</div></div>' +
      '<div><div class="n" style="color:var(--safelight)">' + (r.exp - keys.length) + '</div><div class="l">REMAINING</div></div>' +
      '<div><div class="n" style="color:var(--gold)">' + favs + '</div><div class="l">FAVORITES</div></div></div>' +
      '<div class="topline" style="align-items:baseline;margin-top:18px"><div class="kicker">Frame tracker</div><div class="serif muted" style="font-style:italic;font-size:15px">' + (shooting ? 'tap a frame to log it' : 'tap a frame to edit') + '</div></div>' +
      '<div class="film"><div class="sprockets"></div><div class="edge">' + esc(edge) + '</div><div class="frames">' + cells + '</div><div class="sprockets" style="background-position:0 3px"></div></div>' +
      '<div class="legend"><span><i class="d"></i>logged</span><span><i></i>empty</span><span><i class="x"></i>up next</span></div>' +
      '<div class="section kicker">Frame notes</div><div class="list">' + (notes || '<div class="serif muted" style="padding:16px 0;font-style:italic;font-size:17px">No frames logged yet.</div>') + '</div>' +
      '<div class="section kicker">Development</div><div class="box">' + esc(devText) + '</div>' +
      '<div class="grid2" style="margin-top:22px"><button class="btn" data-a="editRoll" data-id="' + esc(r.id) + '">Edit details</button><button class="btn danger" data-a="askDeleteRoll" data-id="' + esc(r.id) + '">Delete roll</button></div>' +
      '</div><div class="bar">' + bar + '</div>';
  }

  /* ---------- Add / edit roll ---------- */
  function newForm() {
    return { editing: null, brand: 'Kodak', stock: '', format: '35mm', iso: '', isoTouched: false, exp: '36', purchaseDate: todayISO(), price: '', store: '', expiry: '', notes: '' };
  }
  function chipRow(list, current, action) {
    return '<div class="chips" style="margin-top:8px">' + list.map(function (v) {
      return '<button type="button" class="chip' + (String(current) === String(v) ? ' on' : '') + '" data-a="' + action + '" data-v="' + esc(v) + '">' + esc(v) + '</button>';
    }).join('') + '</div>';
  }
  function viewForm() {
    var f = ui.form;
    var heading = f.editing ? 'Edit ' + f.editing : 'New roll';
    var idLine = f.editing ? 'Roll ID stays ' + f.editing + '.' : 'This roll will be ' + rollIdFor(data.nextRollNum) + '. IDs are never reused.';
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
      '<div class="grid2"><label class="field"><span class="lab">Purchased</span><input class="input" id="f-pdate" type="date" value="' + esc(f.purchaseDate) + '"></label>' +
      '<label class="field"><span class="lab">Price $</span><input class="input" id="f-price" inputmode="decimal" value="' + esc(f.price) + '" placeholder="optional"></label></div>' +
      '<div class="grid2"><label class="field"><span class="lab">Bought from</span><input class="input" id="f-store" value="' + esc(f.store) + '" placeholder="optional"></label>' +
      '<label class="field"><span class="lab">Expires</span><input class="input" id="f-expiry" type="date" value="' + esc(f.expiry) + '"></label></div>' +
      '<label class="field"><span class="lab">Notes</span><textarea class="input" id="f-notes" rows="3" placeholder="optional">' + esc(f.notes) + '</textarea></label>' +
      '</div><div class="bar"><button class="btn primary tall" data-a="saveRoll">' + (f.editing ? 'Save changes' : 'Add ' + rollIdFor(data.nextRollNum) + ' to the cabinet') + '</button></div>';
  }
  function readForm() {
    var f = ui.form;
    function v(id) { var el = document.getElementById(id); return el ? el.value : ''; }
    f.brand = v('f-brand').trim(); f.stock = v('f-stock').trim(); f.iso = v('f-iso').trim(); f.exp = v('f-exp').trim();
    f.purchaseDate = v('f-pdate'); f.price = v('f-price').trim(); f.store = v('f-store').trim(); f.expiry = v('f-expiry'); f.notes = v('f-notes').trim();
  }

  /* ---------- Cameras ---------- */
  function viewCameras() {
    var rows = data.cameras.map(function (c) {
      var isDef = c.id === data.defaultCameraId;
      return '<div class="row solid" style="justify-content:space-between"><span class="main"><span class="t" style="font-size:20px">' + esc(c.name) + '</span><span class="m">' + esc(c.format) + ' FILM</span></span>' +
        (isDef ? '<span class="tag st-finished" style="letter-spacing:2px">Default</span>' :
          '<span style="display:flex;gap:6px"><button class="chip" data-a="makeDefault" data-id="' + c.id + '">MAKE DEFAULT</button><button class="iconbtn" aria-label="Remove ' + esc(c.name) + '" data-a="askRemoveCamera" data-id="' + c.id + '">✕</button></span>') + '</div>';
    }).join('');
    return '<div class="screen nobar">' + backButton('Cabinet') +
      '<h1 class="page" style="margin-top:10px">Cameras</h1>' +
      '<p class="small muted" style="line-height:1.5;margin:6px 0 14px">New rolls load into your default camera. Each roll remembers the camera it was shot on, even if you remove that camera later.</p>' +
      '<div style="border-top:1px solid var(--line)">' + rows + '</div>' +
      '<div class="section"><label class="field"><span class="lab">Add a camera</span><input class="input" id="c-name" placeholder="Mamiya RB67" autocomplete="off"></label>' +
      '<div class="chips" style="margin-top:10px" id="c-fmt">' + FORMATS.map(function (f, i) { return '<button type="button" class="chip' + (i === 0 ? ' on' : '') + '" data-a="camFmt" data-v="' + f + '">' + f + '</button>'; }).join('') + '</div>' +
      '<button class="btn primary" style="margin-top:12px" data-a="addCamera">Add camera</button></div></div>';
  }

  /* ---------- Backup & data ---------- */
  function viewData() {
    var frames = 0; data.rolls.forEach(function (r) { frames += frameCount(r); });
    return '<div class="screen nobar">' + backButton('Cabinet') +
      '<h1 class="page" style="margin-top:10px">Backup &amp; data</h1>' +
      '<p class="small muted" style="line-height:1.6;margin:8px 0 0">Everything lives on this phone only: ' + data.rolls.length + ' rolls, ' + frames + ' frames. A backup is one file you keep somewhere safe, like iCloud Drive or your computer.</p>' +
      '<div class="box" style="color:var(--text)">Last backup: <b style="color:var(--gold)">' + (data.lastBackup ? fmtStamp(data.lastBackup) : 'never') + '</b></div>' +
      '<button class="btn primary" style="margin-top:14px" data-a="backup">Save a backup file</button>' +
      '<div class="hint">On iPhone, choose “Save to Files” in the share sheet.</div>' +
      '<div class="section kicker">Restore</div>' +
      '<label class="btn" style="display:flex;align-items:center;justify-content:center;margin-top:8px">Restore from a backup<input type="file" accept=".json,application/json" data-change="restoreFile" style="display:none"></label>' +
      '<div class="hint">Restoring replaces what is on this phone with the backup. You will be asked to confirm.</div>' +
      '<div class="section kicker">Spreadsheets (CSV)</div>' +
      '<div class="grid2" style="margin-top:8px"><button class="btn" data-a="csvRolls">Roll inventory</button><button class="btn" data-a="csvFrames">Frame logs</button></div>' +
      '<div class="hint">Opens in Numbers, Excel or Google Sheets.</div>' +
      '<div class="section kicker">Storage</div><div class="box" id="storage-info">Checking…</div>' +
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
    var more = !!(d.ap || d.sh || d.lens || d.ec || d.filters || d.conditions);
    return '<div class="overlay"><button class="scrim" aria-label="Close without saving" data-a="closeSheet"></button>' +
      '<div class="sheet" role="dialog" aria-label="Frame ' + s.n + '"><div class="grab"></div>' +
      '<div class="topline" style="align-items:flex-start"><div><div class="kicker" style="color:var(--safelight)">● ' + esc(r.id) + ' · ' + (s.isNew ? 'Log frame' : 'Edit frame') + '</div>' +
      '<div style="display:flex;align-items:baseline;gap:8px;margin-top:2px"><span class="fn">' + s.n + '</span><span class="small muted">OF ' + r.exp + '</span></div></div>' +
      '<button class="star" data-a="toggleFav" aria-label="Favorite frame" aria-pressed="' + d.fav + '">' + starIcon(26, d.fav ? 'var(--gold)' : 'transparent', 'var(--gold)') + '</button></div>' +
      '<label class="field" style="margin-top:12px"><span class="lab">What did you shoot?</span><input class="input" data-draft="subject" value="' + esc(d.subject) + '" placeholder="heron on the creek" autocomplete="off" enterkeyhint="next"></label>' +
      '<label class="field"><span class="lab">Where? ' + (s.locFrom ? '<em>(from frame ' + s.locFrom + ')</em>' : '') + '</span><input class="input" data-draft="location" value="' + esc(d.location) + '" placeholder="Castlewood State Park" autocomplete="off" enterkeyhint="next"></label>' +
      '<label class="field"><span class="lab">Notes</span><textarea class="input" data-draft="notes" rows="2" placeholder="light, mood, anything to remember">' + esc(d.notes) + '</textarea></label>' +
      '<div class="chips" style="margin-top:12px">' + chips(TAGS, 'tags') + '</div>' +
      '<button class="disclose" data-a="toggleMore" aria-expanded="' + more + '"><span>CAMERA SETTINGS <span class="muted" style="font-weight:400">(OPTIONAL)</span></span><span class="s">' + (more ? '–' : '+') + '</span></button>' +
      '<div id="more"' + (more ? '' : ' hidden') + '>' +
      '<div class="kicker muted" style="margin-top:12px;color:var(--muted)">Aperture</div><div class="chips scroll">' + chips(APERTURES, 'ap') + '</div>' +
      '<div class="kicker" style="margin-top:8px;color:var(--muted)">Shutter speed</div><div class="chips scroll">' + chips(SHUTTERS, 'sh') + '</div>' +
      '<div class="kicker" style="margin-top:8px;color:var(--muted)">Light &amp; weather</div><div class="chips scroll">' + chips(CONDITIONS, 'conditions') + '</div>' +
      '<div class="grid2"><label class="field"><span class="lab">Lens</span><input class="input" data-draft="lens" value="' + esc(d.lens) + '" placeholder="50mm f/2" autocomplete="off"></label>' +
      '<label class="field"><span class="lab">Exp. comp.</span><input class="input" data-draft="ec" value="' + esc(d.ec) + '" placeholder="+1" autocomplete="off"></label></div>' +
      '<label class="field"><span class="lab">Filters</span><input class="input" data-draft="filters" value="' + esc(d.filters) + '" placeholder="yellow, polarizer" autocomplete="off"></label>' +
      '<label class="field"><span class="lab">Date &amp; time</span><input class="input" type="datetime-local" data-draft="timeLocal" value="' + esc(d.timeLocal) + '"></label>' +
      '<div class="hint">Camera: ' + esc(r.cameraName || defaultCamera().name) + '</div>' +
      (s.isNew ? '' : '<button class="btn danger" style="margin-top:14px;height:48px" data-a="askClearFrame">Clear this frame</button>') +
      '</div>' +
      '<div class="sheetbar"><button class="btn" data-a="saveFrame" data-next="0">Save</button><button class="btn primary" data-a="saveFrame" data-next="1">Save &amp; next ›</button></div>' +
      '</div></div>';
  }

  /* ---------- Small pickers & confirmations ---------- */
  function viewPicker() {
    var p = ui.picker, inner = '';
    if (p.type === 'status') {
      var r = getRoll(p.rollId);
      inner = '<div class="kicker">' + esc(r.id) + ' · Change status</div>' +
        STATUSES.map(function (st) {
          return '<button class="row solid" style="min-height:52px" data-a="setStatus" data-st="' + esc(st) + '"><span class="main"><span class="t">' + esc(st) + '</span></span>' + (r.status === st ? '<span class="tag st-finished">Current</span>' : '') + '</button>';
        }).join('');
    } else if (p.type === 'deleteRoll') {
      inner = '<div class="kicker" style="color:var(--rose)">Delete ' + esc(p.rollId) + '?</div><p class="serif" style="font-size:19px;line-height:1.35">This removes the roll and all its frame notes from this phone. ' + esc(p.rollId) + ' will never be given to another roll.</p>' +
        '<div class="grid2"><button class="btn" data-a="closePicker">Keep it</button><button class="btn danger" data-a="deleteRoll">Delete</button></div>';
    } else if (p.type === 'clearFrame') {
      inner = '<div class="kicker" style="color:var(--rose)">Clear frame ' + ui.sheet.n + '?</div><p class="serif" style="font-size:19px;line-height:1.35">The notes for this frame will be erased.</p>' +
        '<div class="grid2"><button class="btn" data-a="closePicker">Keep it</button><button class="btn danger" data-a="clearFrame">Clear</button></div>';
    } else if (p.type === 'removeCamera') {
      var c = getCamera(p.camId);
      inner = '<div class="kicker" style="color:var(--rose)">Remove ' + esc(c ? c.name : 'camera') + '?</div><p class="serif" style="font-size:19px;line-height:1.35">Rolls shot on it keep its name.</p>' +
        '<div class="grid2"><button class="btn" data-a="closePicker">Keep it</button><button class="btn danger" data-a="removeCamera">Remove</button></div>';
    } else if (p.type === 'restore') {
      inner = '<div class="kicker" style="color:var(--rose)">Replace everything?</div><p class="serif" style="font-size:19px;line-height:1.35">Restore the backup from ' + esc(fmtStamp(p.backup.updatedAt) || 'an unknown date') + ' with ' + p.backup.rolls.length + ' rolls? What is on this phone now (' + data.rolls.length + ' rolls) will be replaced.</p>' +
        '<div class="grid2"><button class="btn" data-a="closePicker">Cancel</button><button class="btn danger" data-a="doRestore">Restore</button></div>';
    } else if (p.type === 'chooseRoll') {
      inner = '<div class="kicker">Log a frame on…</div>' + p.ids.map(function (id) {
        var r = getRoll(id);
        return '<button class="row solid" data-a="logNext" data-id="' + esc(id) + '"><span class="main"><span class="rid">' + esc(id) + '</span><span class="t">' + esc(rollName(r)) + '</span><span class="m">' + esc(r.cameraName || '') + '</span></span></button>';
      }).join('');
    }
    return '<div class="overlay" style="z-index:30"><button class="scrim" aria-label="Close" data-a="closePicker"></button><div class="sheet" style="padding-bottom:calc(20px + var(--safe-bottom))"><div class="grab"></div>' + inner + '</div></div>';
  }

  function afterRender() {
    if (ui.screen === 'data') {
      var el = document.getElementById('storage-info');
      if (!el) return;
      if (navigator.storage && navigator.storage.persisted) {
        navigator.storage.persisted().then(function (p) {
          el.innerHTML = p ? 'Protected: this phone has agreed to keep the cabinet\'s data.' : 'Not yet protected. Add The Film Cabinet to your Home Screen and open it from there, then keep making backups.';
        });
      } else { el.textContent = 'Keep making backups now and then.'; }
    }
  }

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
      camera: r.cameraName || defaultCamera().name,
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
    if (goNext && nx) { openSheet(r.id, nx); }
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
      var highest = Object.keys(r.frames).map(Number).reduce(function (a, b) { return Math.max(a, b); }, 0);
      if (exp < highest) { toast('Frame ' + highest + ' has notes, so exposures must be at least ' + highest + '.'); return; }
      for (var k in fields) r[k] = fields[k];
      r.updatedAt = new Date().toISOString();
      saveData();
      ui.form = null;
      goBack();
      toast(r.id + ' updated.');
    } else {
      var num = data.nextRollNum;
      var roll = {
        id: rollIdFor(num), num: num, status: 'In inventory', cameraId: '', cameraName: '',
        loadedAt: '', finishedAt: '', frames: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      };
      for (var k2 in fields) roll[k2] = fields[k2];
      data.rolls.push(roll);
      data.nextRollNum = num + 1;
      saveData();
      ui.form = null;
      ui.stack.pop();
      ui.screen = 'roll'; ui.rollId = roll.id;
      scrollMem[screenKey()] = 0;
      render();
      toast(roll.id + ' added. Write it on the canister.');
    }
  }

  function setStatus(st) {
    var r = getRoll(ui.picker.rollId);
    if (isLoaded({ status: st }) && !r.cameraName) { var c = defaultCamera(); r.cameraId = c.id; r.cameraName = c.name; }
    if (isLoaded({ status: st }) && !r.loadedAt) r.loadedAt = todayISO();
    if (['Finished', 'Sent for development', 'Developed and returned'].indexOf(st) >= 0 && !r.finishedAt) r.finishedAt = todayISO();
    r.status = st; r.updatedAt = new Date().toISOString();
    saveData();
    ui.picker = null; render();
    toast(r.id + ' is now ' + st.toLowerCase() + '.');
  }

  function quickFrame() {
    var loaded = data.rolls.filter(isLoaded).sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });
    if (!loaded.length) {
      if (!data.rolls.length) { toast('Add a roll first.'); return; }
      toast('Nothing is loaded. Pick a roll to load.');
      ui.group = 'inv'; go('inv'); return;
    }
    if (loaded.length === 1) { openSheet(loaded[0].id, nextFree(loaded[0])); return; }
    ui.picker = { type: 'chooseRoll', ids: loaded.map(function (r) { return r.id; }) };
    render();
  }

  /* ---------- Files: backup, restore, CSV ---------- */
  function shareOrDownload(filename, text, mime) {
    var blob = new Blob([text], { type: mime });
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
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    return true;
  }
  function backup() {
    var stamp = todayISO();
    var copy = JSON.parse(JSON.stringify(data));
    copy.exportedAt = new Date().toISOString();
    shareOrDownload('film-cabinet-backup-' + stamp + '.json', JSON.stringify(copy, null, 2), 'application/json').then(function (ok) {
      if (!ok) return;
      data.lastBackup = new Date().toISOString();
      saveData(); render(); toast('Backup saved. Keep that file somewhere safe.');
    });
  }
  function readRestoreFile(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var b;
      try { b = JSON.parse(reader.result); } catch (e) { toast('That file is not a Film Cabinet backup.'); return; }
      if (!b || b.app !== 'the-film-cabinet' || !Array.isArray(b.rolls) || !Array.isArray(b.cameras)) { toast('That file is not a Film Cabinet backup.'); return; }
      ui.picker = { type: 'restore', backup: b }; render();
    };
    reader.readAsText(file);
    input.value = '';
  }
  function doRestore() {
    var b = ui.picker.backup;
    var maxNum = b.rolls.reduce(function (m, r) { return Math.max(m, r.num || 0); }, 0);
    b.nextRollNum = Math.max(b.nextRollNum || 1, maxNum + 1, data.nextRollNum || 1);
    delete b.exportedAt;
    data = b;
    if (!data.cameras.length) data.cameras = freshData().cameras;
    if (!getCamera(data.defaultCameraId)) data.defaultCameraId = data.cameras[0].id;
    saveData();
    ui.picker = null; ui.stack = []; ui.screen = 'dash'; render();
    toast('Restored ' + data.rolls.length + ' rolls.');
  }
  function csvCell(v) { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function csv(rows) { return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }
  function csvRolls() {
    var rows = [['Roll ID', 'Brand', 'Stock', 'Format', 'ISO', 'Exposures', 'Status', 'Camera', 'Purchased', 'Price', 'Bought from', 'Expires', 'Loaded', 'Finished', 'Frames logged', 'Notes']];
    data.rolls.slice().sort(function (a, b) { return a.num - b.num; }).forEach(function (r) {
      rows.push([r.id, r.brand, r.stock, r.format, r.iso, r.exp, r.status, r.cameraName, r.purchaseDate, r.price, r.store, r.expiry, r.loadedAt, r.finishedAt, frameCount(r), r.notes]);
    });
    shareOrDownload('film-cabinet-rolls-' + todayISO() + '.csv', csv(rows), 'text/csv');
  }
  function csvFrames() {
    var rows = [['Roll ID', 'Stock', 'Frame', 'Subject', 'Location', 'Date & time', 'Camera', 'Lens', 'Aperture', 'Shutter', 'Exp. comp.', 'Filters', 'Light & weather', 'Tags', 'Favorite', 'Notes']];
    data.rolls.slice().sort(function (a, b) { return a.num - b.num; }).forEach(function (r) {
      Object.keys(r.frames).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
        var f = r.frames[n];
        rows.push([r.id, rollName(r), n, f.subject, f.location, fmtStamp(f.time), f.camera, f.lens, f.ap, f.sh, f.ec, f.filters, f.conditions, (f.tags || []).join('; '), f.fav ? 'yes' : '', f.notes]);
      });
    });
    shareOrDownload('film-cabinet-frames-' + todayISO() + '.csv', csv(rows), 'text/csv');
  }

  /* ---------- Click handling ---------- */
  var actions = {
    back: function () { if (ui.screen === 'form') ui.form = null; goBack(); },
    go: function (el) { go(el.dataset.s); },
    openGroup: function (el) { ui.group = el.dataset.g; ui.fmt = 'all'; ui.stock = 'all'; go('inv'); },
    setGroup: function (el) { ui.group = el.dataset.g; render(); },
    setFmt: function (el) { ui.fmt = el.dataset.f; render(); },
    openRoll: function (el) { ui.picker = null; go('roll', { rollId: el.dataset.id }); },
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
    saveRoll: saveRoll,
    loadRoll: function (el) {
      var r = getRoll(el.dataset.id), c = defaultCamera();
      r.status = 'Loaded in camera'; r.cameraId = c.id; r.cameraName = c.name; r.loadedAt = todayISO(); r.updatedAt = new Date().toISOString();
      saveData(); render(); toast(r.id + ' loaded into the ' + c.name + '.');
    },
    pickStatus: function (el) { ui.picker = { type: 'status', rollId: el.dataset.id }; render(); },
    setStatus: function (el) { setStatus(el.dataset.st); },
    askDeleteRoll: function (el) { ui.picker = { type: 'deleteRoll', rollId: el.dataset.id }; render(); },
    deleteRoll: function () {
      var id = ui.picker.rollId;
      data.rolls = data.rolls.filter(function (r) { return r.id !== id; });
      saveData(); ui.picker = null; goBack(); toast(id + ' deleted. Its ID stays retired.');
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
    toggleMore: function (el) {
      var box = document.getElementById('more');
      var open = box.hasAttribute('hidden');
      if (open) box.removeAttribute('hidden'); else box.setAttribute('hidden', '');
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
    askRemoveCamera: function (el) { ui.picker = { type: 'removeCamera', camId: el.dataset.id }; render(); },
    removeCamera: function () {
      var id = ui.picker.camId;
      data.cameras = data.cameras.filter(function (c) { return c.id !== id; });
      saveData(); ui.picker = null; render(); toast('Camera removed.');
    },
    backup: backup,
    doRestore: doRestore,
    csvRolls: csvRolls,
    csvFrames: csvFrames
  };

  appEl.addEventListener('click', function (e) {
    var el = e.target.closest('[data-a]');
    if (!el || !appEl.contains(el)) return;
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
  });
  appEl.addEventListener('change', function (e) {
    var el = e.target;
    if (el.dataset.change === 'setStock') { ui.stock = el.value; render(); }
    if (el.dataset.change === 'restoreFile') readRestoreFile(el);
  });
  appEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.draft && e.target.tagName === 'INPUT') {
      e.preventDefault();
      var inputs = Array.prototype.slice.call(appEl.querySelectorAll('.sheet [data-draft]'));
      var i = inputs.indexOf(e.target);
      if (inputs[i + 1]) inputs[i + 1].focus(); else e.target.blur();
    }
  });

  /* =========================================================
     7. START
     ========================================================= */
  loadData().then(function (saved) {
    data = saved && saved.app === 'the-film-cabinet' ? saved : freshData();
    if (!saved) saveData();
    render();
  });
  window.__filmCabinet = { get data() { return data; }, ui: ui };
})();
