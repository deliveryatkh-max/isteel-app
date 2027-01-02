// Stock Count menu screens. Live app: dashboard, stock list, movements (Stock Ledger) and SAP check, on the real stock.
// Demo mode (no API_URL, sample data only) adds count review, roles and the role switcher, which have no backend yet.
// SAP figures are only compared with the digital balance. They never overwrite it.
(function () {
  'use strict';
  const SC = window.SC;
  if (!SC) return;
  const DEMO = SC.DEMO;
  const { S, T, esc, $, view, route, toast, fmtQty, typeLabel, rowType, round3, sameLine, openBin, dAgo } = SC;
  // Live data: stock and bins come with the app start; the ledger is read when a screen needs it.
  const D = DEMO ? SC.demo : { get whSloc() { return S.whSloc || {}; }, get stock() { return S.stock || []; }, get bins() { return S.bins || []; }, ledger: [], counts: [], at: 0, old: false, busy: false };
  // Stock as of a date (Kim, 1 Dec 2026): today's balance minus every movement after that date.
  // The movements after the date come from the server (ledger with from); an old Code.gs sends the last 1,000 only.
  const AS = { d: '', rows: null, busy: false, short: false };
  function asOfRows(d, again) {
    if (DEMO) return D.ledger;
    if (AS.d === d && AS.rows) return AS.rows;
    if (AS.busy && AS.d === d) return null;
    AS.d = d; AS.rows = null; AS.busy = true;
    const seen = SC.cget('ledger', { from: d }); if (seen) AS.rows = seen.rows || [];   // last copy at once, fresh one follows
    SC.api('ledger', { from: d }).then(r => { AS.rows = r.rows || []; AS.short = !r.from && AS.rows.length >= 1000 && String(AS.rows[0].date) > d; },
      () => { if (!seen) { AS.rows = []; AS.short = true; } }).then(() => { AS.busy = false; if (S.view === again) route(); });
    return AS.rows;
  }
  const lineKeyOf = l => [l.bin, l.material, l.batch, l.sloc].map(v => String(v == null ? '' : v).trim().toUpperCase()).join('|');
  function stockAt(d, again) {
    if (!d) return D.stock;
    const led = asOfRows(d, again);
    if (!led) return null;
    const m = {}, out = [];
    D.stock.forEach(l => { const c = Object.assign({}, l); m[lineKeyOf(l)] = c; out.push(c); });
    led.forEach(r => {
      if (!(String(r.date) > d)) return;
      const k = lineKeyOf(r), dq = (Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0);
      if (!dq) return;
      let c = m[k];
      if (!c) { c = m[k] = { bin: r.bin, material: r.material, desc: r.desc, batch: r.batch, sloc: r.sloc, uom: r.uom, book: 0, gone: true }; out.push(c); }
      c.book = round3((Number(c.book) || 0) - dq);
    });
    return out.filter(c => !c.gone || c.book);
  }
  const asOfNote = (d, st) => (d ? `<span class="mbchip on asofchip">📅 ${T('ស្តុកនៅថ្ងៃ', 'Stock as of')} ${esc(d)}${st === null ? ' · ' + T('កំពុងផ្ទុក…', 'loading…') : ''}${AS.short && !DEMO ? ' · ⚠️ ' + T('ចលនាចាស់ៗមិនទាន់ផ្ទុក (paste Stock.gs ថ្មី)', 'older movements not loaded (re-paste Stock.gs)') : ''}</span>` : '');
  const asOfField = (id, v) => `<label class="fb-field">📅 ${T('ស្តុកនៅថ្ងៃ (ចុងថ្ងៃ)', 'Stock as of (end of day)')}<input type="date" id="${id}" value="${esc(v || '')}" max="${dAgo(0)}"></label>`;
  const LED_ALL = { from: '2000-01-01' };
  // Movements (25 Dec prototype): the Movements screens open on the last 120 days only, so they don't download every movement
  // since 2000. Stock Date, Dashboard and Bin summary keep the full history (D.win = 'all'). Switching between the two reloads.
  const LED_WIN_DAYS = 120;
  function loadLedger(again, win) {
    const want = win ? 'win' : 'all';
    if (DEMO || D.busy || (Date.now() - D.at < 30000 && D.win === want)) return;
    // Kim, 17 Dec: the plain load was the last 1,000 movements (about 12 days), so older days went missing in Movements, MB51,
    // Bin summary, Dashboard, Doc check and Stock Date. Every movement is loaded now (the "from" ask works on the live Stock.gs).
    if (!D.at && !D.ledger.length && !win) { const c = SC.cget('ledger', LED_ALL); if (c) D.ledger = c.rows || []; }   // last copy at once
    D.busy = true;
    SC.api('ledger', win ? { from: dAgo(LED_WIN_DAYS) } : LED_ALL).then(r => { D.ledger = r.rows || []; D.old = false; D.win = want; D.full = !!r.from && !win; }, e => {
      // Old Code.gs (not re-pasted yet): show the last movements that came with the app start.
      D.old = true; D.ledger = ((S.dash && S.dash.recent) || []).slice().reverse();
    }).then(() => { D.busy = false; D.at = Date.now(); if (S.view === again) route(); });
  }
  window.SC_LIVE = () => { D.at = 0; AS.d = ''; AS.rows = null; if (S.view === 'moves' || S.view === 'stock' || S.view === 'dash') loadLedger(S.view, S.view === 'moves'); };
  const oldNote = () => (!DEMO && D.old ? `<p class="muted">⚠️ ${T('បង្ហាញតែចលនា ១០ ចុងក្រោយ។ សូម paste Code.gs ថ្មី ដើម្បីមើលទាំងអស់។', 'Showing the last 10 movements only. Re-paste Code.gs to see them all.')}</p>` : '');
  const $$ = s => Array.from(document.querySelectorAll(s));
  const SNAP = !DEMO ? [] : D.stock.map(l => Object.assign({}, l));   // stock at page load = base of the SAP sample files

  // ------------------------------------------------------------------ roles
  const PAGES = [
    ['home', '📷', 'ស្កេន', 'Scan'], ['dash', '📊', 'ផ្ទាំងគ្រប់គ្រង', 'Dashboard'], ['stock', '📦', 'បញ្ជីស្តុក', 'Stock list'],
    ['moves', '🔁', 'ចលនាស្តុក', 'Movements'], ['binsum', '🗂️', 'សង្ខេបទីតាំង', 'Bin summary'], ['review', '✅', 'ពិនិត្យការរាប់', 'Count review'], ['countrep', '📋', 'របាយការណ៍រាប់', 'Count report'], ['psalog', '🚚', 'ផ្ទេរទៅ PSA', 'Transfers to PSA'], ['sap', '🧮', 'ផ្ទៀងផ្ទាត់ SAP', 'Count vs SAP'], ['varhist', '📉', 'ប្រវត្តិខុសគ្នា', 'Variance history'], ['roles', '👥', 'តួនាទី', 'Roles'],
  ];
  const ROLES = [
    { id: 'operator', km: 'បុគ្គលិកឃ្លាំង', en: 'Warehouse Operator', pages: ['home', 'stock', 'psalog'], can: [] },
    { id: 'supervisor', km: 'ប្រធានក្រុមឃ្លាំង', en: 'Warehouse Supervisor', pages: ['home', 'dash', 'stock', 'countrep', 'moves', 'binsum', 'review', 'psalog'], can: ['approve', 'export'] },
    { id: 'controller', km: 'អ្នកត្រួតពិនិត្យស្តុក', en: 'Inventory Controller', pages: ['home', 'dash', 'stock', 'countrep', 'moves', 'binsum', 'review', 'sap', 'varhist', 'psalog'], can: ['approve', 'export', 'adjust', 'sap'] },
    { id: 'admin', km: 'អ្នកគ្រប់គ្រងប្រព័ន្ធ', en: 'Administrator', pages: ['home', 'dash', 'stock', 'countrep', 'moves', 'binsum', 'review', 'sap', 'varhist', 'roles', 'psalog'], can: ['approve', 'export', 'adjust', 'sap', 'users'] },
  ];
  const RIGHTS = [
    ['scan', 'ស្កេន៖ ចូល / ចេញ / ផ្ទេរ / រាប់', 'Scan: IN / OUT / Transfer / Count'], ['stockv', 'មើលបញ្ជីស្តុក', 'See the stock list'],
    ['dashv', 'មើលផ្ទាំងគ្រប់គ្រង និងចលនាស្តុក', 'See dashboard and movements'], ['approve', 'អនុម័ត ឬបដិសេធការរាប់', 'Approve or reject counts'],
    ['export', 'ទាញយក CSV', 'Export CSV'], ['adjust', 'កែតម្រូវស្តុកតាមការរាប់', 'Post count adjustments'],
    ['sap', 'នាំចូល SAP និងផ្ទៀងផ្ទាត់', 'SAP import and reconciliation'], ['users', 'កំណត់តួនាទីអ្នកប្រើ', 'Set user roles'],
  ];
  let roleId = 'admin';
  try { roleId = localStorage.getItem('sc_demo_role') || 'admin'; } catch (e) { /* private mode */ }
  const LIVE_ROLE = { id: 'live', pages: ['home', 'dash', 'stock', 'countrep', 'moves', 'binsum', 'sap', 'varhist', 'psalog'], can: ['export', 'sap'] };
  const role = () => (!DEMO ? LIVE_ROLE : ROLES.find(r => r.id === roleId) || ROLES[3]);
  const can = what => role().can.indexOf(what) >= 0;
  const has = (r, right) => (right === 'scan' || right === 'stockv' ? true : right === 'dashv' ? r.pages.indexOf('dash') >= 0 : r.can.indexOf(right) >= 0);


  // ------------------------------------------------------------------ tabs (Kim, 7 Dec: option A, like Chrome)
  // The side menu changes the tab you are on; + or Ctrl/middle-click a menu opens a new tab. Each tab keeps its own
  // screen, filters and scroll. Open tabs are remembered in this browser.
  const TB = (() => { try { const o = JSON.parse(localStorage.getItem('sc_tabs') || 'null'); if (o && Array.isArray(o.list) && o.list.length) { o.at = Math.min(Math.max(0, o.at | 0), o.list.length - 1); return o; } } catch (e) { /* private */ } return { list: [{ v: 'home' }], at: 0 }; })();
  const TB_MAX = 8;
  const tbSave = () => { try { localStorage.setItem('sc_tabs', JSON.stringify(TB)); } catch (e) { /* private */ } };
  // Each tab keeps its own screen as it was (Kim, 10 Dec 2026): filters, SAP check picks, the open bin, scroll.
  const tbSnap = () => { try { return JSON.stringify({ F: F, BF: BF, VF: VF, SFV: SFV, sq: sq, SR: SR, SBIN: SBIN, SMAT: SMAT, DZ: DZ,
    AC: { sl: AC.sl, q: AC.q, showMatch: AC.showMatch, fv: AC.fv }, MA: { q: MA.q, sl: MA.sl, ty: MA.ty, rsn: MA.rsn, fv: MA.fv, mat: MA.mat }, bin: S.bin ? S.bin.bin : '' }); } catch (e) { return ''; } };
  const tbLoad = f => { if (!f) return; try { const o = JSON.parse(f); if (o.F) Object.assign(F, o.F); if (o.BF) Object.assign(BF, o.BF); if (o.VF) Object.assign(VF, o.VF); if (o.DZ) Object.assign(DZ, o.DZ);
    if (o.SFV) { Object.keys(SFV).forEach(k => delete SFV[k]); Object.assign(SFV, o.SFV); } if ('sq' in o) { sq = o.sq || ''; SR = o.SR || ''; SBIN = o.SBIN || []; SMAT = o.SMAT || []; }
    if (o.AC) Object.assign(AC, o.AC); if (o.MA) Object.assign(MA, o.MA); S.bin = o.bin ? ((S.bins || []).find(x => x.bin === o.bin) || null) : null; } catch (e) { /* old */ } };
  const tbName = v => { const p = PAGES.find(x => x[0] === v); return v === 'docscan' ? ['📑', T('ពិនិត្យឯកសារ', 'Doc check')] : p ? [p[1], T(p[2], p[3])] : ['📷', T('ស្កេន', 'Scan')]; };
  const tbKeep = () => { const t = TB.list[TB.at]; if (t) { t.v = S.view; t.y = window.scrollY; t.f = tbSnap(); } };
  function tbGo(i) {
    if (i === TB.at || !TB.list[i]) return;
    tbKeep(); TB.at = i; const t = TB.list[i];
    tbLoad(t.f); S.view = t.v || 'home'; if (!/^(home|docscan)$/.test(S.view) && !PAGES.some(p => p[0] === S.view)) S.view = 'home';
    if (S.view === 'home') S.bin = null;
    tbSave(); route(); const y = t.y || 0; requestAnimationFrame(() => window.scrollTo(0, y));
  }
  function tbNew(v) {
    if (TB.list.length >= TB_MAX) { toast(T('បើកបានច្រើនបំផុត ' + TB_MAX + ' ផ្ទាំង', 'Up to ' + TB_MAX + ' tabs')); return; }
    tbKeep(); TB.list.push({ v: v || 'home', f: tbSnap() }); TB.at = TB.list.length - 1;
    S.view = v || 'home'; if (S.view === 'home') S.bin = null; tbSave(); route(); window.scrollTo(0, 0);
  }
  function tbClose(i) {
    if (TB.list.length < 2) return;
    if (i !== TB.at) { TB.list.splice(i, 1); if (i < TB.at) TB.at--; tbSave(); tbBar(); return; }
    TB.list.splice(i, 1); const n = Math.min(i, TB.list.length - 1); TB.at = -1; tbGo(n);
  }
  function tbBar() {
    const bar = $('#scTabBar'); if (!bar) return;
    const t = TB.list[TB.at]; if (t) t.v = S.view;
    bar.innerHTML = TB.list.map((x, i) => { const nm = tbName(i === TB.at ? S.view : x.v);
      return `<button type="button" class="sctab${i === TB.at ? ' on' : ''}" data-tbi="${i}" title="${esc(nm[1])}"><span>${nm[0]}</span><b>${esc(nm[1])}</b>${TB.list.length > 1 ? `<i data-tbx="${i}" title="${T('បិទ', 'Close')}">×</i>` : ''}</button>`; }).join('') +
      `<button type="button" class="sctab-new" id="tbNew" title="${T('ផ្ទាំងថ្មី', 'New tab')}">+</button>`;
    bar.querySelectorAll('[data-tbi]').forEach(b => { b.onclick = e => { const x = e.target.closest('[data-tbx]'); if (x) { e.stopPropagation(); tbClose(Number(x.dataset.tbx)); } else tbGo(Number(b.dataset.tbi)); };
      b.onauxclick = e => { if (e.button === 1) { e.preventDefault(); tbClose(Number(b.dataset.tbi)); } }; });
    $('#tbNew').onclick = () => tbNew('home');
    const on = bar.querySelector('.sctab.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    tbSave();
  }
  if (!/^(home|docscan)$/.test(TB.list[TB.at].v || '') && !PAGES.some(p => p[0] === TB.list[TB.at].v)) TB.list[TB.at].v = 'home';

  window.SC_PAGES_OK = pg => role().pages.indexOf(pg) >= 0 && !(window.MENUS && MENUS.isOff('stockcount', pg));   // Scan-screen tiles open these pages
  // Kim, 2 Jan 2027: shorter menu. Bin summary sits inside Stock list, Variance history inside Count vs SAP.
  const SUB = { binsum: 'stock', varhist: 'sap' };
  window.SC_SUB = box => {   // the switch on top of a page that holds a second one
    const main = SUB[S.view] || S.view, ids = [main].concat(Object.keys(SUB).filter(k => SUB[k] === main));
    if (ids.length < 2 || !ids.every(window.SC_PAGES_OK)) return;
    const bar = document.createElement('div');
    bar.className = 'subsw';
    bar.innerHTML = ids.map(id => { const p = PAGES.find(x => x[0] === id); return `<button type="button" data-sub="${id}"${id === S.view ? ' class="on" aria-current="page"' : ''}>${p[1]} ${esc(T(p[2], p[3]))}</button>`; }).join('');
    const back = box.querySelector(':scope > .scbackbar');
    if (back) back.after(bar); else box.prepend(bar);
    bar.querySelectorAll('[data-sub]').forEach(b => { b.onclick = () => { if (b.dataset.sub === S.view) return; S.view = b.dataset.sub; route(); window.scrollTo(0, 0); }; });
  };
  window.SC_NAV = function () {
    const r = role(), nav = $('#scTabs');
    if (!nav) return;
    const isPage = PAGES.some(p => p[0] === S.view && p[0] !== 'home');
    if (isPage && r.pages.indexOf(S.view) < 0) S.view = 'home';
    if (isPage && window.MENUS && MENUS.isOff('stockcount', S.view)) S.view = 'home';   // menu hidden for this person (👥 Users › Menus)
    const inside = v => !!SUB[v] && window.SC_PAGES_OK(SUB[v]);   // reached through its parent page; in the menu only if that one is hidden
    const cur = isPage && r.pages.indexOf(S.view) >= 0 ? S.view : 'home', on = inside(cur) ? SUB[cur] : cur;
    nav.hidden = false;
    nav.innerHTML = `<a href="../" class="tab home-tab"><span>🏠</span><b>${T('ទំព័រដើម', 'Home')}</b></a>` + PAGES.filter(p => r.pages.indexOf(p[0]) >= 0 && !inside(p[0])).map(p => `<button type="button" class="tab${p[0] === on ? ' on' : ''}" data-tab="${p[0]}"><span>${p[1]}</span><b>${T(p[2], p[3])}</b>${
      p[0] === 'review' && pending() ? `<i class="count">${pending()}</i>` : ''}</button>`).join('') +
      // Bin & Batch label studio (Kim, 24 Dec 2026); hidden per person in 👥 Users › Menus (stockcount.labels)
      (window.MENUS && MENUS.isOff('stockcount', 'labels') ? '' : `<a href="labels.html" class="tab" data-tab="labels"><span>🏷</span><b>${T('ស្ទីគ័រ Bin / Batch', 'Labels')}</b></a>`);
    nav.querySelectorAll('button.tab[data-tab]').forEach(b => { b.onclick = e => { if (e.ctrlKey || e.metaKey) { tbNew(b.dataset.tab); return; } S.view = b.dataset.tab; route(); window.scrollTo(0, 0); };
      b.onauxclick = e => { if (e.button === 1) { e.preventDefault(); tbNew(b.dataset.tab); } }; });
    tbBar();
    if (!DEMO) return;
    const d = $('#demo');
    d.innerHTML = `${T('សាកល្បង៖ ទិន្នន័យគំរូ មិនមែនស្តុកពិត', 'Demo: sample data, not real stock')} · <label class="role-pick">${T('តួនាទី', 'Role')}
      <select id="rolePick">${ROLES.map(x => `<option value="${x.id}"${x.id === r.id ? ' selected' : ''}>${T(x.km, x.en)}</option>`).join('')}</select></label>`;
    $('#rolePick').onchange = e => { roleId = e.target.value; try { localStorage.setItem('sc_demo_role', roleId); } catch (err) { /* private mode */ } route(); };
  };

  // ------------------------------------------------------------------ helpers
  const newest = () => D.ledger.map((r, i) => [r, i]).sort((a, b) => (b[0].date + b[0].time).localeCompare(a[0].date + a[0].time) || b[1] - a[1]).map(x => x[0]);
  const pending = () => D.counts.filter(c => c.status === 'Submitted').length;
  const whOf = bin => { const b = D.bins.find(x => x.bin === bin); return b ? b.warehouse : ''; };
  const isIn = t => t === 'IN' || t === 'TRANSFER IN';
  // Stock access (Kim, 27 Nov 2026): a person with Stock Categories gets only those lines from the server; SAP / MB51 file
  // rows of other materials are left out too. The allowed materials = the Product Master list the server sent for them.
  // Since 6 Dec 2026 also by WH Group + Material Group L2 / L3: file rows of SLocs outside the person's WH Group are left out.
  const myCats = () => { const u = S.user || {}; return [].concat(u.cats || [], u.l2 || [], u.l3 || []); };
  const myWh = () => (S.user && S.user.wh) || [];
  let catSet = null, catSrc = null;
  const catOk = (mat, sloc) => {
    if (myWh().length && sloc != null && String(sloc).trim() && S.user.slocs && S.user.slocs.indexOf(String(sloc).trim()) < 0) return false;
    if (!myCats().length && !myWh().length) return true; if (catSrc !== S.products) { catSrc = S.products; catSet = new Set((S.products || []).map(p => String(p.material).trim().toUpperCase())); }
    return catSet.has(String(mat || '').trim().toUpperCase()); };
  const catNote = () => (myCats().length || myWh().length ? `<p class="catnote">🔒 ${T('អ្នកឃើញតែ', 'You see only')}: ${esc([myWh().length ? '🏭 ' + myWh().join(', ') : '', myCats().length ? '📦 ' + myCats().join(', ') : ''].filter(Boolean).join(' · '))}</p>` : '');
  const tLabel = t => (t === 'ADJUST' ? T('កែតម្រូវ', 'Adjustment') : typeLabel(t));
  const qtyCell = r => `<td class="num ${r.qtyIn ? 'in' : 'out'}">${r.qtyIn ? '+' + fmtQty(r.qtyIn) : '-' + fmtQty(r.qtyOut)}</td>`;
  const wide = () => document.body.classList.add('wide');
  const now = () => { const d = new Date(); return dAgo(0) + ' ' + d.toTimeString().slice(0, 5); };
  function download(name, rows) {
    const csv = rows.map(r => r.map(v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
    const plain = () => { const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); toast(T('បានទាញយក ', 'Downloaded ') + name); };
    // Inside a Claude preview page a file can only be saved through its own save box.
    if (window.claude && window.claude.use) window.claude.use('downloads').then(d => (d ? d.save({ filename: name, data: '\ufeff' + csv }).then(() => toast(T('បានទាញយក ', 'Downloaded ') + name), () => {}) : plain()), plain);
    else plain();
  }
  const stBadge = s => `<span class="st st-${s.replace(/\s+/g, '').toLowerCase()}">${esc({ Submitted: T('រង់ចាំអនុម័ត', 'Submitted'), Approved: T('បានអនុម័ត', 'Approved'), Rejected: T('បដិសេធ', 'Rejected'),
    'Adjustment Posted': T('បានកែតម្រូវ', 'Adjustment posted') }[s] || s)}</span>`;

  // ------------------------------------------------------------------ dashboard
  let lastSap = null;
  // Dashboard option A "command center" (Kim, 27 Nov: "more insight, more interactive, modern"): KPI cards with a trend line,
  // switchable movement chart (tap a bar → Movements of that day), "Needs attention" list, warehouse donut, top movers, recent moves.
  const DZ = { wh: '', days: 7, metric: 'tx', wu: 'kg' };
  function dash() {
    wide(); loadLedger('dash');
    const today = dAgo(0), inWh = bin => !DZ.wh || whOf(bin) === DZ.wh;
    const revd = new Set(D.ledger.filter(r => r.reverses).map(r => r.reverses));
    const led = D.ledger.filter(r => r.type !== 'REVERSAL' && !revd.has(r.id) && inWh(r.bin));
    const stock = D.stock.filter(l => inWh(l.bin)), bins = D.bins.filter(b => !DZ.wh || b.warehouse === DZ.wh);
    const kgOf = r => SC.isKg(r.uom), qIn = r => Number(r.qtyIn) || 0, qOut = r => Number(r.qtyOut) || 0;
    const kg = stock.filter(kgOf).reduce((a, l) => a + l.book, 0), pc = stock.filter(l => !kgOf(l)).reduce((a, l) => a + l.book, 0);
    const N = DZ.days, dayList = Array.from({ length: N }, (_, i) => dAgo(N - 1 - i)), from = dayList[0];
    const per = led.filter(r => String(r.date) >= from);
    const outT = r => r.type === 'OUT' || r.type === 'TRANSFER OUT';
    const val = (rows, dir) => rows.reduce((a, r) => { const ok = dir === 'in' ? isIn(r.type) || (r.type === 'ADJUST' && qIn(r)) : outT(r) || (r.type === 'ADJUST' && qOut(r)); if (!ok) return a;
      if (DZ.metric === 'tx') return a + 1; if ((DZ.metric === 'kg') !== kgOf(r)) return a; return a + (dir === 'in' ? qIn(r) : qOut(r)); }, 0);
    const days = dayList.map(d => { const rows = per.filter(r => r.date === d); return { d, i: val(rows, 'in'), o: val(rows, 'out') }; });
    const max = Math.max(1, ...days.map(x => Math.max(x.i, x.o))), avg = days.reduce((a, x) => a + x.o, 0) / N;
    // trend: balance at the end of each day, worked back from today's stock with the net moves after that day
    const trend = isKg => { const net = d => led.filter(r => r.date > d && kgOf(r) === isKg).reduce((a, r) => a + qIn(r) - qOut(r), 0), tot = isKg ? kg : pc;
      return dayList.map(d => tot - net(d)); };
    const spark = pts => { const lo = Math.min(...pts), hi = Math.max(...pts), w = 80, h = 26, sx = w / Math.max(1, pts.length - 1);
      return `<svg class="dz-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts.map((v, i) => (i * sx).toFixed(1) + ',' + (hi === lo ? h / 2 : h - 3 - (v - lo) / (hi - lo) * (h - 6)).toFixed(1)).join(' ')}"/></svg>`; };
    const chg = pts => { const a = pts[0], b = pts[pts.length - 1]; if (!a) return ''; const p = Math.round((b - a) / Math.abs(a) * 1000) / 10;
      return `<span class="dz-chg ${p < 0 ? 'dn' : ''}" title="${T('ប្រៀបធៀបនឹង', 'vs')} ${from.slice(5)}">${p > 0 ? '+' : ''}${p}%</span>`; };
    const tk = trend(true), tp = trend(false);
    const short = v => (Math.abs(v) >= 10000 ? (Math.round(v / 100) / 10).toLocaleString('en-US') + ' t' : fmtQty(SC.round3(v)) + ' kg');
    const td = led.filter(r => r.date === today), users = new Set(td.map(r => String(r.user || '').toLowerCase()).filter(Boolean)).size;
    const binsUsed = new Set(stock.filter(l => l.book > 0).map(l => l.bin)).size, fill = bins.length ? Math.round(binsUsed / bins.length * 100) : 0;
    // needs attention
    const dt = lineDates(), old = dAgo(30), stale = new Set();
    stock.forEach(l => { if (l.book > 0) { const cd = String(l.countDate || dt.cd[lineKey(l)] || '').slice(0, 10); if (!cd || cd < old) stale.add(l.bin); } });
    const zero = stock.filter(l => !(l.book > 0)).length, empty = bins.filter(b => !stock.some(l => l.bin === b.bin && l.book > 0)).length;
    const att = [[lastSap ? lastSap.variances : 0, 'o', T('ខុសគ្នាជាមួយ SAP (ឯកសារចុងក្រោយ)', 'SAP variances (last file)'), lastSap ? esc(lastSap.name) + ' · ' + esc(lastSap.at.slice(5)) : '', 'sap'],
      [pending(), 'o', T('ការរាប់រង់ចាំអនុម័ត', 'Counts waiting for approval'), '', 'review'],
      [stale.size, 'r', T('ទីតាំងមិនទាន់រាប់ ឬលើស ៣០ ថ្ងៃ', 'Bins never counted or over 30 days'), '', 'stock'],
      [zero, 'r', T('ជួរស្តុកសូន្យ ឬអវិជ្ជមាន', 'Stock lines at zero or below'), '', 'zero'],
      [empty, '', T('ទីតាំងទំនេរ សម្រាប់ដាក់ទំនិញ', 'Empty bins ready for putaway'), '', 'binsum']].filter(a => a[0] > 0 && role().pages.indexOf(a[4] === 'zero' ? 'stock' : a[4]) >= 0);
    // warehouses
    const whs = Array.from(new Set(D.bins.map(b => b.warehouse))).filter(Boolean).sort().map(w => { const ls = D.stock.filter(l => whOf(l.bin) === w);
      return { w, bins: D.bins.filter(b => b.warehouse === w).length, lines: ls.length, kg: ls.filter(kgOf).reduce((a, l) => a + l.book, 0), pc: ls.filter(l => !kgOf(l)).reduce((a, l) => a + l.book, 0) }; });
    const wTot = whs.reduce((a, w) => a + w[DZ.wu], 0) || 1, COL = ['#0b76a0', '#61cbf4', '#084f6a', '#d4e1f5', '#011e41', '#94a3b8'];
    let off = 0; const donut = whs.map((w, i) => { const p = w[DZ.wu] / wTot * 100, s = `<circle cx="21" cy="21" r="15.9" fill="none" stroke="${COL[i % COL.length]}" stroke-width="6" stroke-dasharray="${p.toFixed(2)} ${(100 - p).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 21 21)"/>`; off += p; return s; }).join('');
    // top movers (OUT in the period)
    const mv = {}; per.filter(outT).forEach(r => { const k = r.material + '|' + String(r.uom || '').toUpperCase(); (mv[k] = mv[k] || { m: r.material, d: r.desc || '', u: r.uom || '', q: 0, n: 0 }); mv[k].q += qOut(r); mv[k].n++; });
    const top = Object.values(mv).sort((a, b) => b.n - a.n || b.q - a.q).slice(0, 5), topMax = Math.max(1, ...top.map(x => x.n));
    const ini = u => { const s = String(u || '').split('@')[0].trim(); const p = s.split(/[\s._-]+/).filter(Boolean); return esc(((p[0] || '')[0] || '') + ((p[1] || '')[0] || '')).toUpperCase() || '?'; };
    const tcls = t => (isIn(t) ? 'in' : outT(t) ? 'out' : t === 'ADJUST' ? 'adj' : 'tr');
    const card = (ic, cls, big, small, extra, go) => `<div class="dz-k ${cls}"${go ? ` data-go="${go}"` : ''}><div class="dz-ic">${ic}</div><b>${big}</b><small>${small}</small>${extra || ''}</div>`;
    const seg = (key, items) => `<span class="dz-seg">${items.map(x => `<button type="button" class="${String(DZ[key]) === String(x[0]) ? 'on' : ''}" data-dz="${key}" data-v="${x[0]}">${x[1]}</button>`).join('')}</span>`;
    const mLab = { tx: T('ប្រតិបត្តិការ', 'Transactions'), kg: 'Kg', pc: 'Pcs' };
    view(`
      <div class="dz-top"><h2>📊 ${T('ផ្ទាំងគ្រប់គ្រងស្តុក', 'Stock dashboard')}</h2><span class="muted">${now()}</span><span class="dz-sp"></span>
        <span class="dz-pills"><button type="button" class="${DZ.wh ? '' : 'on'}" data-dz="wh" data-v="">${T('ឃ្លាំងទាំងអស់', 'All warehouses')}</button>${whs.map(w => `<button type="button" class="${DZ.wh === w.w ? 'on' : ''}" data-dz="wh" data-v="${esc(w.w)}">${esc(w.w)}</button>`).join('')}</span>
        ${seg('days', [[7, T('៧ ថ្ងៃ', '7 days')], [14, T('១៤ ថ្ងៃ', '14 days')], [30, T('៣០ ថ្ងៃ', '30 days')]])}</div>
      ${oldNote()}${catNote()}
      <div class="dz-kpis">
        ${card('📦', '', new Set(stock.map(l => l.material)).size, T('សម្ភារៈ (SKU)', 'Active SKUs') + ' · ' + stock.length + ' ' + T('ជួរ', 'lines'), '', 'stock')}
        ${card('🗄️', '', binsUsed + ' / ' + bins.length, T('ទីតាំងមានស្តុក', 'Bins in use') + ' · ' + fill + '%', `<div class="dz-bar"><i style="width:${fill}%"></i></div>`, 'binsum')}
        ${card('⚖️', '', short(kg), T('ស្តុកសរុប Kg', 'Total Kg'), chg(tk) + spark(tk))}
        ${card('🔩', '', fmtQty(SC.round3(pc)), T('ស្តុកសរុប Pcs', 'Total Pcs'), chg(tp) + spark(tp))}
        ${card('⇅', 'io', `<span class="in">${td.filter(r => isIn(r.type)).length} ${T('ចូល', 'IN')}</span> · <span class="out">${td.filter(outT).length} ${T('ចេញ', 'OUT')}</span>`, T('ថ្ងៃនេះ', 'Today') + ' · ' + users + ' ' + T('អ្នកប្រើសកម្ម', 'users active'), '', 'moves')}
        ${card('⚠', lastSap && lastSap.variances ? 'warn' : '', lastSap ? lastSap.variances : '—', lastSap ? T('ខុសគ្នាជាមួយ SAP', 'SAP variances') + ' · ' + esc(lastSap.at.slice(5)) : T('មិនទាន់នាំចូល SAP', 'No SAP import yet'), '', role().pages.indexOf('sap') >= 0 ? 'sap' : '')}
      </div>
      <div class="dz-row r1">
        <section class="dz-card"><h3>${T('ចលនាស្តុក', 'Movements')} <span class="muted">${N} ${T('ថ្ងៃ', 'days')}</span><span class="dz-sp"></span>${seg('metric', [['tx', mLab.tx], ['kg', 'Kg'], ['pc', 'Pcs']])}</h3>
          <div class="dz-chart">${avg ? `<div class="dz-avg" style="bottom:${(20 + avg / max * 160).toFixed(1)}px" title="${T('មធ្យមចេញក្នុងមួយថ្ងៃ', 'Average OUT per day')}: ${fmtQty(SC.round3(avg))}"></div>` : ''}${days.map(x => `<div class="dz-day"><div class="dz-bars">
            <i class="bi" style="height:${x.i / max * 100}%" data-day="${x.d}" data-dir="in">${x.i ? `<em>${fmtQty(SC.round3(x.i))}</em>` : ''}</i><i class="bo" style="height:${x.o / max * 100}%" data-day="${x.d}" data-dir="out">${x.o ? `<em>${fmtQty(SC.round3(x.o))}</em>` : ''}</i>
            <span class="dz-tip"><b>${x.d.slice(5)}</b><br>${T('ចូល', 'IN')} ${fmtQty(SC.round3(x.i))} · ${T('ចេញ', 'OUT')} ${fmtQty(SC.round3(x.o))}<br><small>${T('ចុចដើម្បីបើកចលនា', 'Tap to open movements')}</small></span></div><span>${N > 14 ? x.d.slice(8) : x.d.slice(5)}</span></div>`).join('')}</div>
          <p class="legend"><i class="bi"></i> ${T('ចូល', 'IN')} <i class="bo"></i> ${T('ចេញ', 'OUT')} <span class="dz-avgk"></span> ${T('មធ្យមចេញក្នុងមួយថ្ងៃ', 'average OUT per day')}</p></section>
        <section class="dz-card"><h3>🔔 ${T('ត្រូវយកចិត្តទុកដាក់', 'Needs attention')}<span class="dz-sp"></span><span class="muted">${T('ចុចដើម្បីបើក', 'tap to open')}</span></h3>
          ${att.map(a => `<button type="button" class="dz-al" data-att="${a[4]}"><b class="${a[1]}">${fmtQty(a[0])}</b><span>${a[2]}${a[3] ? `<small>${a[3]}</small>` : ''}</span><i>›</i></button>`).join('') || `<p class="dz-good">✅ ${T('គ្មានអ្វីត្រូវធ្វើទេ', 'All good, nothing to do')}</p>`}</section>
      </div>
      <div class="dz-row r2">
        <section class="dz-card"><h3>${T('ស្តុកតាមឃ្លាំង', 'Stock by warehouse')}<span class="dz-sp"></span>${seg('wu', [['kg', 'Kg'], ['pc', 'Pcs']])}</h3>
          <div class="dz-wh"><svg width="120" height="120" viewBox="0 0 42 42"><circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--line)" stroke-width="6"/>${donut}<text x="21" y="22.5" text-anchor="middle" font-size="5" font-weight="800" fill="currentColor">${DZ.wu === 'kg' ? short(wTot) : fmtQty(wTot)}</text></svg>
          <div>${whs.map((w, i) => `<button type="button" class="dz-w${DZ.wh === w.w ? ' on' : ''}" data-dz="wh" data-v="${DZ.wh === w.w ? '' : esc(w.w)}"><span><i style="background:${COL[i % COL.length]}"></i><b>${esc(w.w)}</b> <small class="muted">${w.bins} ${T('ទីតាំង', 'bins')} · ${w.lines} ${T('ជួរ', 'lines')}</small></span>
            <span><b>${DZ.wu === 'kg' ? short(w.kg) : fmtQty(SC.round3(w.pc))}</b> <small class="muted">${DZ.wu === 'kg' ? fmtQty(SC.round3(w.pc)) + ' pcs' : short(w.kg)}</small></span><span class="dz-bar"><i style="width:${(w[DZ.wu] / wTot * 100).toFixed(1)}%;background:${COL[i % COL.length]}"></i></span></button>`).join('')}</div></div></section>
        <section class="dz-card"><h3>🔥 ${T('សម្ភារៈចេញច្រើនជាងគេ', 'Top movers')} <span class="muted">${N} ${T('ថ្ងៃ', 'days')}</span></h3>
          ${top.length ? `<table class="dz-tbl" data-nosort data-nocols><tr><th>${T('សម្ភារៈ', 'Material')}</th><th class="num">${T('ដង', 'Moves')}</th><th class="num">${T('ចេញ', 'OUT')}</th><th></th></tr>
          ${top.map(x => `<tr class="go" data-mat="${esc(x.m)}"><td><b class="mono">${esc(x.m)}</b><br><small class="muted">${esc(x.d)}</small></td><td class="num">${x.n}</td><td class="num out">−${fmtQty(SC.round3(x.q))} <small>${esc(x.u)}</small></td><td style="width:70px"><span class="dz-bar"><i class="o" style="width:${x.n / topMax * 100}%"></i></span></td></tr>`).join('')}</table>`
          : `<p class="muted">${T('គ្មានការចេញក្នុងរយៈពេលនេះ', 'No stock out in this period')}</p>`}</section>
        <section class="dz-card"><h3>${T('ប្រតិបត្តិការថ្មីៗ', 'Recent transactions')}<span class="dz-sp"></span><button type="button" class="dz-link" data-go="moves">${T('មើលទាំងអស់', 'View all')} ›</button></h3>
          <table class="dz-tbl" data-nosort data-nocols><tr><th>${T('ពេល', 'Time')}</th><th>${T('ប្រភេទ', 'Type')}</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th class="num">${T('ចំនួន', 'Qty')}</th><th>${T('អ្នកប្រើ', 'User')}</th></tr>
          ${newest().filter(r => inWh(r.bin)).slice(0, 8).map(r => `<tr><td>${r.date === today ? '' : esc(String(r.date).slice(5)) + ' '}<small class="muted">${esc(r.time)}</small></td><td><span class="dz-tp ${tcls(r.type)}">${esc(tLabel(rowType(r)))}</span></td><td class="mono">${esc(r.bin)}</td><td class="mono" title="${esc(r.desc || '')}">${esc(r.material)}</td>${qtyCell(r)}<td><span class="dz-av">${ini(r.user)}</span>${esc(String(r.user || '').split('@')[0])}</td></tr>`).join('')}</table></section>
      </div>`);
    $$('[data-go]').forEach(el => { el.onclick = () => { if (el.dataset.go) { S.view = el.dataset.go; route(); } }; });
    $$('[data-dz]').forEach(b => { b.onclick = () => { const k = b.dataset.dz; DZ[k] = k === 'days' ? Number(b.dataset.v) : b.dataset.v; dash(); }; });
    const toMoves = o => { Object.assign(F, { mfrom: from, mto: today, mt: [], mdir: [], mq: '', mwh: DZ.wh ? [DZ.wh] : [] }, o); S.view = 'moves'; route(); };
    $$('.dz-bars i[data-day]').forEach(b => { b.onclick = () => toMoves({ mfrom: b.dataset.day, mto: b.dataset.day, mdir: [b.dataset.dir] }); });
    $$('[data-mat]').forEach(r => { r.onclick = () => toMoves({ mq: r.dataset.mat, mdir: ['out'] }); });
    $$('[data-att]').forEach(b => { b.onclick = () => { const a = b.dataset.att; if (a === 'zero') { F.qty = 'zero'; S.view = 'stock'; } else S.view = a; route(); }; });
  }

  // ------------------------------------------------------------------ stock list
  const F = { q: '', wh: '', mq: '', mt: '', mfrom: dAgo(0).slice(0, 8) + '01', mto: dAgo(0), mwh: '', mzone: '', mgrp: '', msloc: '', mdir: '', onlyVar: true, zone: '', grp: '', sloc: '', uom: '', qty: 'pos', sd: '', cd: '', bin: [], mat: [], size: [], g1: [], g2: [], mtype: [] };
  const hit = (q, vals) => !q || vals.join(' ').toLowerCase().indexOf(q.toLowerCase()) >= 0;
  // Stock list filters (Kim picked list mockup 1, 20 Nov): Warehouse, Bin Zone, Material Group, SLoc, UoM, Stock,
  // Stock Date (last IN of the line, from the ledger) and Count Date (last count, Stock On Hand). Chips show what is on.
  const zoneOf = bin => String(bin || '').split('-')[1] || '';
  // Size from the Product Master "Size" column, else read from the description (e.g. 12mm, 350x175).
  const sizeOf = l => { const p = (S.products || []).find(x => String(x.material).toUpperCase() === String(l.material).toUpperCase());
    return (p && p.size) || (String(l.desc || '').match(/\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)*\s?mm|\d+x\d+(?:x\d+(?:\.\d+)?)*/i) || [''])[0]; };
  const groupOf = l => {
    if (l.group) return l.group;
    const p = (S.products || []).find(x => String(x.material).toUpperCase() === String(l.material).toUpperCase());
    if (p && p.group) return p.group;
    const d = String(l.desc || '').toUpperCase();   // demo, or no group in the Product Master yet
    return /DEBAR|DEFORMED/.test(d) ? 'Deformed Bar' : /PIPE/.test(d) ? 'Pipe' : /PURLIN/.test(d) ? 'Purlin' : /COIL/.test(d) ? 'Coil' : /ROOF/.test(d) ? 'Roofing' : '';
  };
  const grp2Of = m => { const p = (S.products || []).find(x => String(x.material).toUpperCase() === String(m).toUpperCase()); return (p && p.group2) || ''; };
  const lineKey = l => [l.bin, l.material, l.batch, l.sloc].join('|').toUpperCase();
  function lineDates() {
    const sd = {}, cd = {};
    D.ledger.forEach(r => { if (r.type === 'IN' || r.type === 'TRANSFER IN') { const k = lineKey(r), v = ((r.date || '') + ' ' + (r.time || '')).trim(); if (!sd[k] || v > sd[k]) sd[k] = v; } });
    const cr = {};
    (D.counts || []).forEach(c => { const k = lineKey(c), v = ((c.date || '') + ' ' + (c.time || '')).trim(); if (!cd[k] || v > cd[k]) { cd[k] = v; cr[k] = c; } });
    return { sd: sd, cd: cd, cr: cr };
  }
  const daysAgo = v => (v ? Math.floor((Date.now() - new Date(String(v).slice(0, 10) + 'T00:00:00').getTime()) / 86400000) : null);
  const SD_OPT = [['', T('ទាំងអស់', 'All')], ['0', T('ថ្ងៃនេះ', 'Today')], ['7', T('៧ ថ្ងៃចុងក្រោយ', 'Last 7 days')], ['30', T('៣០ ថ្ងៃចុងក្រោយ', 'Last 30 days')], ['old', T('ចាស់ជាង ៣០ ថ្ងៃ', 'Older than 30 days')]];
  const CD_OPT = [['', T('ទាំងអស់', 'All')], ['7', T('រាប់ ៧ ថ្ងៃចុងក្រោយ', 'Counted last 7 days')], ['30', T('រាប់ ៣០ ថ្ងៃចុងក្រោយ', 'Counted last 30 days')], ['old', T('មិនបានរាប់ ៣០ ថ្ងៃ+', 'Not counted 30 days+')], ['never', T('មិនទាន់រាប់', 'Never counted')]];
  const QTY_OPT = [['', T('ទាំងអស់', 'All')], ['pos', T('មានស្តុក', 'Has stock')], ['zero', T('ទទេ (0)', 'Empty (0)')]];
  const dateOk = (v, f, isCount) => {
    if (!f) return true;
    if (/^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(f)) { const x = String(v || '').slice(0, 10), r = f.split('..'); return !!x && x >= r[0] && x <= r[1]; }   // calendar range (Kim, 3 Dec)
    const d = daysAgo(v);
    if (f === 'never') return d == null;
    if (f === 'old') return d == null ? isCount : d > 30;
    return d != null && d <= Number(f);
  };
  // Count calendar (Kim picked mockup A, 3 Dec 2026): the Count Date filter opens a month calendar. Green = a line was last counted
  // that day (with the number of bins), grey = no count. Tap a day, or two days for a range; quick chips for the old choices.
  const CAL = { m: '', a: '' };
  const ymd = d => `${d.getFullYear()}-${('0' + (d.getMonth() + 1)).slice(-2)}-${('0' + d.getDate()).slice(-2)}`;
  const dm = v => (v ? String(v).slice(8, 10) + '/' + String(v).slice(5, 7) : '');
  const cdLabel = f => { if (!f) return T('ទាំងអស់', 'All'); const r = String(f).split('..');
    if (r.length === 2) return '📅 ' + (r[0] === r[1] ? dm(r[0]) : dm(r[0]) + ' → ' + dm(r[1])); const o = CD_OPT.find(x => x[0] === f); return o ? o[1] : f; };
  function calPop(btn, counted, onPick) {
    const old = document.querySelector('.calpop'); if (old) { old.remove(); if (old.dataset.for === btn.id) return; }
    const pop = document.createElement('div'); pop.className = 'calpop'; pop.dataset.for = btn.id; document.body.appendChild(pop);
    const r = btn.getBoundingClientRect(); pop.style.top = (r.bottom + window.scrollY + 6) + 'px'; pop.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.innerWidth - 360)) + 'px';
    if (!CAL.m) CAL.m = dAgo(0).slice(0, 7);
    const cur = String(F.cd || '').split('..'), lo = cur.length === 2 ? cur[0] : '', hi = cur.length === 2 ? cur[1] : '';
    const draw = () => {
      const y = Number(CAL.m.slice(0, 4)), mo = Number(CAL.m.slice(5, 7)) - 1, first = new Date(y, mo, 1), start = new Date(y, mo, 1 - ((first.getDay() + 6) % 7));
      const cells = []; for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); cells.push(d); }
      const today = dAgo(0), wk = [T('ច', 'Mon'), T('អ', 'Tue'), T('ព', 'Wed'), T('ព្រ', 'Thu'), T('សុ', 'Fri'), T('ស', 'Sat'), T('អា', 'Sun')];
      pop.innerHTML = `<div class="calhd"><button type="button" data-cm="-1" aria-label="${T('ខែមុន', 'Previous month')}">‹</button><b>${first.toLocaleString(T('km-KH', 'en-GB'), { month: 'long', year: 'numeric' })}</b><button type="button" data-cm="1" aria-label="${T('ខែក្រោយ', 'Next month')}">›</button></div>
        <div class="calgrid">${wk.map(w => `<span class="calw">${w}</span>`).join('')}${cells.map(d => { const k = ymd(d), n = counted[k] || 0, inM = d.getMonth() === mo, fut = k > today;
          const cls = ['cald', n ? 'cnt' : '', inM ? '' : 'out', fut ? 'fut' : '', k === today ? 'tod' : '', (CAL.a ? k === CAL.a : lo && k >= lo && k <= hi) ? 'sel' : ''].filter(Boolean).join(' ');
          return `<button type="button" class="${cls}" data-cd="${k}"${fut ? ' disabled' : ''} title="${n ? n + ' ' + T('ទីតាំង', 'bins') : T('មិនបានរាប់', 'Not counted')}">${d.getDate()}${n ? `<small>${n}</small>` : ''}</button>`; }).join('')}</div>
        <div class="callg"><span><i class="g"></i>${T('បានរាប់', 'Counted')}</span><span><i></i>${T('មិនបានរាប់', 'Not counted')}</span><span class="muted">${CAL.a ? T('ចុចថ្ងៃទីពីរ សម្រាប់ចន្លោះ', 'Tap a second day for a range') : T('ចុចមួយថ្ងៃ ឬពីរថ្ងៃ', 'Tap one day, or two for a range')}</span></div>
        <div class="calq">${[['', T('ទាំងអស់', 'All')], ['0', T('ថ្ងៃនេះ', 'Today')]].concat(CD_OPT.slice(1)).map(o => `<button type="button" data-cq="${o[0]}" class="${String(F.cd || '') === o[0] ? 'on' : ''}">${esc(o[1])}</button>`).join('')}</div>`;
      pop.querySelectorAll('[data-cm]').forEach(b => { b.onclick = e => { e.stopPropagation(); const d = new Date(y, mo + Number(b.dataset.cm), 1); CAL.m = ymd(d).slice(0, 7); draw(); }; });
      pop.querySelectorAll('[data-cd]').forEach(b => { b.onclick = e => { e.stopPropagation(); const k = b.dataset.cd;
        if (!CAL.a) { CAL.a = k; draw(); onPick(k + '..' + k, true); return; }
        const a = CAL.a < k ? CAL.a : k, z = CAL.a < k ? k : CAL.a; CAL.a = ''; pop.remove(); onPick(a + '..' + z); }; });
      pop.querySelectorAll('[data-cq]').forEach(b => { b.onclick = e => { e.stopPropagation(); CAL.a = ''; pop.remove(); onPick(b.dataset.cq === '0' ? dAgo(0) + '..' + dAgo(0) : b.dataset.cq); }; });
    };
    pop.onclick = e => e.stopPropagation();
    setTimeout(() => { const off = e => { if (!pop.contains(e.target) && e.target !== btn) { pop.remove(); const a = CAL.a; CAL.a = ''; if (a) onPick(a + '..' + a); document.removeEventListener('click', off, true); } }; document.addEventListener('click', off, true); }, 0);
    draw();
  }
  // Kim, 3 Dec: Back after tapping a material row (it fills the Bin + Material filters).
  const stkGet = () => { const v = SV.v, mat = asArr(F.mat).slice(), bin = asArr(F.bin).slice();
    return () => { SV.v = v; F.mat = mat; F.bin = bin; try { localStorage.setItem('sc_stk_sv', v); } catch (e) { /* private mode */ } }; };
  // Table / Pivot / MB51 / Doc check of one screen.
  const pvGet = id => () => { const k = 'sc_view_' + id; let m = null; try { m = localStorage.getItem(k); } catch (e) { /* private mode */ }
    return () => { try { if (m == null) localStorage.removeItem(k); else localStorage.setItem(k, m); } catch (e) { /* private mode */ } }; };
  // Kim, 14 Dec 2026 (mockup TkecSaCze5J3LV1rw5UwzA): Stock list by material = App stock on the picked date vs Last counted
  // vs SAP stock (MB52 / MB5B / EWM file of that same date from the SAP Inbox). Loaded once per date, kept here.
  // Kim, 14 Dec: SAP compare and comments stay in 🧮 SAP check only; the Stock list keeps App stock / Last counted / Count − App.
  const STK_SAP = false;
  const SKS = { date: '', map: null, busy: false, miss: false, err: '', file: '', hasSloc: false };
  // Variance comments (Kim, 14 Dec 2026, mockup https://claude.ai/artifact/56XzwHfQZD5ixEsRRrnkht): Supervisor / Reviewer / admin
  // write a reason + note per material and stock date; kept in the Stock Comments tab. Old Stock.gs = column shows nothing.
  // Kim, 14 Dec: same reasons as the movement reason box (RSN), plus Stock lost / Stock over first.
  const CMR = () => [['Stock lost', 'ស្តុកបាត់'], ['Stock over', 'ស្តុកលើស']].concat(RSN);
  const CMS = { d: '', map: null, busy: false, off: false };
  const cmKey = (m, u) => (String(m || '') + '|' + String(u || '')).toUpperCase();
  const cmCan = () => DEMO || !!(S.user && (S.user.admin || S.user.supervisor || S.user.cmtOk || S.user.lateOk));
  function cmLoad(d) {
    if (CMS.busy || (CMS.d === d && CMS.map)) return;
    CMS.d = d; CMS.map = null;
    if (DEMO) { CMS.map = {}; return; }
    CMS.busy = true;
    SC.api('stkCmtList', { date: d }).then(r => { const m = {}; ((r && r.rows) || []).forEach(x => { m[cmKey(x.Material, x.UoM)] = x; }); CMS.map = m; CMS.off = false; },
      () => { CMS.map = {}; CMS.off = true; }).then(() => { CMS.busy = false; if (S.view === 'stock') stock(); });
  }
  function skLoad(d) {
    if (SKS.busy) return;
    SKS.busy = true; SKS.date = d; SKS.map = null; SKS.miss = false; SKS.err = ''; SKS.file = '';
    const redraw = () => { if (!OD.busy && SKS.busy) { SKS.busy = false; SKS.err = OD.err || ''; } if (S.view === 'stock') stock(); };
    if (DEMO) { const m = {}; D.stock.forEach((l, i) => { const k = l.material.toUpperCase(), x = m[k] || (m[k] = {}); x[l.sloc || ''] = SC.round3((x[l.sloc || ''] || 0) + l.book + (i % 4 === 1 ? 10 : 0)); });
      Object.assign(SKS, { busy: false, map: m, file: 'Demo MB52 ' + d, hasSloc: true }); return; }
    if (OD.busy) { SKS.busy = false; SKS.date = ''; setTimeout(() => { if (S.view === 'stock') stock(); }, 1500); return; }
    odInfo().catch(() => OD.info).then(() => {
      const k = ['mb52', 'ewm'].find(x => odDays(x).some(f => f.date === d));
      if (!k) { SKS.busy = false; SKS.miss = true; if (S.view === 'stock') stock(); return; }
      odLoad(k, x => {
        const g = mb52Norm(parseCsv(x.text)), h = (g[0] || []).map(c => String(c == null ? '' : c).trim());
        const col = re => h.findIndex(c => re.test(c) && !/desc/i.test(c));
        const im = col(FIELDS[0][2]), is = col(FIELDS[3][2]), iq = col(FIELDS[4][2]);
        const nameSloc = (String(x.name).match(/\b(1\d{3}|2\d{3})\b/) || [])[1] || '';
        const m = {};
        g.slice(1).forEach(r => { const mt = String(r[im] == null ? '' : r[im]).trim().replace(/^0+(?=\d)/, '').toUpperCase(), q = numSap(r[iq]);
          if (!mt || isNaN(q)) return; const sl = is >= 0 ? String(r[is] == null ? '' : r[is]).trim() : nameSloc;
          if (!catOk(mt, sl)) return; const o = m[mt] || (m[mt] = {}); o[sl] = SC.round3((o[sl] || 0) + q); });
        Object.assign(SKS, { busy: false, map: im >= 0 && iq >= 0 ? m : null, err: im >= 0 && iq >= 0 ? '' : T('ឯកសារ SAP គ្មានជួរ Material / Qty', 'SAP file has no Material / Qty column'), file: x.name, hasSloc: is >= 0 || !!nameSloc });
        if (S.view === 'stock') stock(); }, redraw, d);
    });
  }

  // Kim, 14 Dec (mockup https://claude.ai/artifact/KfiCVvBBHh3kG8TgihJ5cv, "build"): five extra Stock list views made from data the app
  // already has (stock, counts, Stock Ledger, Product Master). Material view only; the filters above still apply.
  const SVS = [['', '📦', 'ស្តុក', 'Stock'], ['cover', '📆', 'ថ្ងៃគ្រប់គ្រាន់', 'Days of cover'], ['slow', '🐌', 'ស្តុកយឺត / ជាប់', 'Slow / dead'],
    ['due', '⏰', 'ដល់ពេលរាប់', 'Count due'], ['roll', '🔄', 'ចលនាសរុប', 'Stock roll'], ['ton', '⚖️', 'តោន', 'Tonnage']];
  const SV = { v: '', b: {}, rf: '' };
  try { SV.v = localStorage.getItem('sc_stk_sv') || ''; } catch (e) { /* private mode */ }
  const IX = { from: '', rows: null, busy: false };
  function ixRows(from) {
    if (DEMO) return D.ledger;
    if (IX.rows && IX.from <= from) return IX.rows;
    if (IX.busy) return null;
    IX.busy = true;
    SC.api('ledger', { from: from }).then(r => { IX.rows = r.rows || []; IX.from = from; }, () => { IX.rows = D.ledger || []; IX.from = from; })
      .then(() => { IX.busy = false; if (S.view === 'stock') stock(); });
    return null;
  }
  const addDay = (d, n) => { const t = new Date(String(d).slice(0, 10) + 'T12:00:00'); t.setDate(t.getDate() + n); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); };
  const dDiff = (a, b) => Math.round((Date.parse(String(b).slice(0, 10) + 'T12:00:00') - Date.parse(String(a).slice(0, 10) + 'T12:00:00')) / 864e5);
  const APP_START = '2026-11-13';
  function stkIns(sv, mrows, rows) {
    const ref = F.asof || dAgo(0), d90 = addDay(ref, -91), rf = SV.rf || ref.slice(0, 8) + '01', d30 = addDay(ref, -30), d7 = addDay(ref, -7);
    const led = ixRows(rf <= d90 ? addDay(rf, -1) : d90);
    if (!led) return { html: `<p class="muted">⏳ ${T('កំពុងផ្ទុកចលនាស្តុក…', 'Loading movements…')}</p>`, head: [], rows: [] };
    const U = v => String(v == null ? '' : v).trim().toUpperCase(), K = (m, u) => U(m) + '|' + U(u);
    const keep = {};
    mrows.forEach((g, i) => { g.i = i; g.x = { out30: 0, lin: '', lout: '', inn: 0, outn: 0, adj: 0, n7: 0, mv: 0 }; keep[K(g.material, g.uom)] = g; });
    const wOk = r => inSel(F.wh, whOf(r.bin)) && inSel(F.sloc, r.sloc) && inSel(F.zone, zoneOf(r.bin));
    led.forEach(r => {
      const dt = String(r.date).slice(0, 10); if (!dt || dt > ref) return;
      const g = keep[K(r.material, r.uom)]; if (!g || !wOk(r)) return;
      const qi = Number(r.qtyIn) || 0, qo = Number(r.qtyOut) || 0, x = g.x;
      if (r.type === 'OUT' && qo) { if (dt > d30) x.out30 += qo; if (dt > x.lout) x.lout = dt; }
      if (r.type === 'IN' && qi && dt > x.lin) x.lin = dt;
      if (dt >= rf) { if (r.type === 'IN') x.inn += qi; else if (r.type === 'OUT') x.outn += qo; else x.adj += qi - qo; }
      if (dt > d7) x.n7 += qi - qo;
      if (dt > String(g.cd || '').slice(0, 10)) x.mv++;
    });
    const q = v => (v == null || v === '' ? '' : fmtQty(SC.round3(v)));
    const pill = (c, t) => `<span class="svp ${c}">${t}</span>`;
    const sumBy = (L, f) => { const o = { PC: 0, KG: 0 }; L.forEach(g => { o[SC.isKg(g.uom) ? 'KG' : 'PC'] += Number(f(g)) || 0; });
      return ['PC', 'KG'].filter(u => o[u]).map(u => fmtQty(SC.round3(o[u])) + ' ' + u).join('<br>') || '0'; };
    const chips = (list, cur) => `<div class="svchips">${list.map(c => `<button type="button" class="svchip${c[0] === cur ? ' on' : ''}" data-svb="${esc(c[0])}">${c[1]} <b>${c[2]}</b>${c[3] ? `<small>${c[3]}</small>` : ''}</button>`).join('')}</div>`;
    const tr = (g, cells) => `<tr class="go" data-mi="${g.i}"><td class="mono">${esc(g.material)}</td><td>${esc(g.desc)}</td>${cells}</tr>`;
    const none = n => `<tr><td class="muted" colspan="${n}">${T('រកមិនឃើញ', 'Nothing found')}</td></tr>`;
    const nh = (km, en, sub) => `<th class="num">${T(km, en)}${sub ? `<small class="thd">${sub}</small>` : ''}</th>`;
    const hh = (km, en, sub) => `<th>${T(km, en)}${sub ? `<small class="thd">${sub}</small>` : ''}</th>`;
    const today = dm(ref);
    if (sv === 'cover') {
      const L = mrows.filter(g => g.book > 0);
      L.forEach(g => { g.x.avg = g.x.out30 / 30; g.x.days = g.x.avg > 0 ? Math.floor(g.book / g.x.avg) : null;
        g.x.bk = g.x.days == null ? 'none' : g.x.days < 7 ? 'b7' : g.x.days < 30 ? 'b30' : g.x.days <= 90 ? 'b90' : 'bx'; });
      const B = [['', T('ទាំងអស់', 'All')], ['b7', '🔴 ' + T('តិចជាង ៧ ថ្ងៃ', 'Under 7 days')], ['b30', '🟠 ' + T('៧–៣០ ថ្ងៃ', '7–30 days')], ['b90', '🟢 ' + T('៣០–៩០ ថ្ងៃ', '30–90 days')], ['bx', '🔵 ' + T('លើស ៩០ ថ្ងៃ', 'Over 90 days')], ['none', '⚪ ' + T('គ្មានចេញ', 'No OUT')]];
      const cur = SV.b.cover || '', S2 = L.filter(g => !cur || g.x.bk === cur).sort((a, b) => (a.x.days == null) - (b.x.days == null) || (a.x.days || 0) - (b.x.days || 0));
      const cls = { b7: 'bad', b30: 'warn', b90: 'ok', bx: 'blue', none: 'mut' };
      const html = chips(B.map(b => [b[0], b[1], b[0] ? L.filter(g => g.x.bk === b[0]).length : L.length]), cur) +
        `<table class="rep stockmat svtbl"><thead><tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>${T('ទំហំ', 'Size')}</th><th>${T('ក្រុម L2', 'Group L2')}</th>${nh('ស្តុកកម្មវិធី', 'App stock', today)}<th>UoM</th>${nh('ចេញជាមធ្យម / ថ្ងៃ', 'Avg OUT / day', T('៣០ ថ្ងៃចុងក្រោយ', 'last 30 days'))}${nh('ថ្ងៃគ្រប់គ្រាន់', 'Days of cover', T('ស្តុក ÷ ចេញ/ថ្ងៃ', 'stock ÷ avg OUT'))}${hh('អស់នៅថ្ងៃ', 'Runs out', T('បើលក់ដូចមុន', 'if OUT stays the same'))}</tr></thead><tbody>
        ${S2.map(g => tr(g, `<td>${esc(g.size)}</td><td>${esc(g.g2)}</td><td class="num mono">${q(g.book)}</td><td>${esc(g.uom)}</td><td class="num mono">${g.x.out30 ? q(g.x.avg) : '0'}</td><td class="num">${pill(cls[g.x.bk], g.x.days == null ? T('គ្មានចេញ', 'no OUT') : g.x.days + ' ' + T('ថ្ងៃ', 'days'))}</td><td>${g.x.days == null ? '—' : g.x.days > 365 ? T('លើស ១ ឆ្នាំ', 'over 1 year') : esc(dmy(addDay(ref, g.x.days)))}</td>`)).join('') || none(9)}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th>${'<th></th>'.repeat(3)}<th class="num mono">${sumBy(S2, g => g.book)}</th><th></th><th class="num mono">${sumBy(S2, g => g.x.avg)}</th><th></th><th></th></tr></tfoot></table>
        <p class="muted stk-legend"><b>${T('ចេញជាមធ្យម / ថ្ងៃ', 'Avg OUT / day')}</b> = ${T('Stock OUT ក្នុង ៣០ ថ្ងៃចុងក្រោយ ÷ ៣០', 'Stock OUT in the last 30 days ÷ 30')} · <b>${T('ថ្ងៃគ្រប់គ្រាន់', 'Days of cover')}</b> = ${T('ស្តុកកម្មវិធី ÷ ចេញជាមធ្យម / ថ្ងៃ', 'App stock ÷ Avg OUT / day')}. ${T('ក្រហម = ត្រូវបញ្ជាទិញ ឬផ្ទេរឥឡូវ។', 'Red = order or transfer now.')}</p>`;
      return { html, head: ['Material', 'Description', 'Size', 'Group L2', 'App stock', 'UoM', 'Avg OUT / day (30 days)', 'Days of cover', 'Runs out'],
        rows: S2.map(g => [g.material, g.desc, g.size, g.g2, g.book, g.uom, SC.round3(g.x.avg), g.x.days == null ? 'no OUT' : g.x.days, g.x.days == null ? '' : addDay(ref, g.x.days)]) };
    }
    if (sv === 'slow') {
      const L = mrows.filter(g => g.book > 0);
      L.forEach(g => { const last = g.x.lout || g.x.lin || APP_START; g.x.idle = Math.max(0, dDiff(last, ref)); g.x.st = !g.x.lout && !g.x.lin ? (g.x.idle > 90 ? 'dead' : g.x.idle > 30 ? 'slow' : 'new') : g.x.idle <= 30 ? 'move' : g.x.idle <= 90 ? 'slow' : 'dead'; if (g.x.st === 'new') g.x.st = 'move'; });
      const B = [['', T('ទាំងអស់', 'All')], ['move', '🟢 ' + T('កំពុងចេញ (≤៣០ ថ្ងៃ)', 'Moving (≤30 days)')], ['slow', '🟠 ' + T('យឺត (៣១–៩០ ថ្ងៃ)', 'Slow (31–90 days)')], ['dead', '🔴 ' + T('ជាប់ (លើស ៩០ ថ្ងៃ)', 'Dead (over 90 days)')]];
      const cur = SV.b.slow || '', S2 = L.filter(g => !cur || g.x.st === cur).sort((a, b) => b.x.idle - a.x.idle);
      const lab = { move: pill('ok', T('កំពុងចេញ', 'Moving')), slow: pill('warn', T('យឺត', 'Slow')), dead: pill('bad', T('ជាប់', 'Dead')) };
      const html = chips(B.map(b => { const M = b[0] ? L.filter(g => g.x.st === b[0]) : L; return [b[0], b[1], M.length, sumBy(M, g => g.book).replace('<br>', ' · ')]; }), cur) +
        `<table class="rep stockmat svtbl"><thead><tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>${T('ក្រុម L2', 'Group L2')}</th><th class="num">${T('ទីតាំង', 'Bins')}</th>${nh('ស្តុកកម្មវិធី', 'App stock', today)}<th>UoM</th>${hh('ចូលចុងក្រោយ', 'Last IN')}${hh('ចេញចុងក្រោយ', 'Last OUT')}${nh('ថ្ងៃមិនកម្រើក', 'Days idle', T('តាំងពីចេញចុងក្រោយ', 'since last OUT'))}${hh('ស្ថានភាព', 'Status')}</tr></thead><tbody>
        ${S2.map(g => tr(g, `<td>${esc(g.g2)}</td><td class="num"><u>${g.bins.size}</u></td><td class="num mono">${q(g.book)}</td><td>${esc(g.uom)}</td><td>${g.x.lin ? esc(dmy(g.x.lin)) : '<span class="muted">—</span>'}</td><td>${g.x.lout ? esc(dmy(g.x.lout)) : `<span class="muted">${T('មិនទាន់ចេញ', 'none yet')}</span>`}</td><td class="num mono">${g.x.idle}</td><td>${lab[g.x.st]}</td>`)).join('') || none(10)}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th>${'<th></th>'.repeat(3)}<th class="num mono">${sumBy(S2, g => g.book)}</th>${'<th></th>'.repeat(5)}</tr></tfoot></table>
        <p class="muted stk-legend"><b>${T('ថ្ងៃមិនកម្រើក', 'Days idle')}</b> = ${T('ថ្ងៃតាំងពី Stock OUT ចុងក្រោយ (ឬ IN បើមិនទាន់ចេញ)', 'days since the last Stock OUT (or IN if never out)')}. ${T('កម្មវិធីចាប់ផ្តើម ១៣-១១-២០២៦ ដូច្នេះ "ជាប់" នឹងចេញបន្ទាប់ពីមានទិន្នន័យ ៩០ ថ្ងៃ។', 'The app started 13-11-2026, so "Dead" shows once there are 90 days of data.')}</p>`;
      return { html, head: ['Material', 'Description', 'Group L2', 'Bins', 'App stock', 'UoM', 'Last IN', 'Last OUT', 'Days idle', 'Status'],
        rows: S2.map(g => [g.material, g.desc, g.g2, g.bins.size, g.book, g.uom, g.x.lin, g.x.lout, g.x.idle, { move: 'Moving', slow: 'Slow', dead: 'Dead' }[g.x.st]]) };
    }
    if (sv === 'due') {
      const L = mrows.filter(g => g.book > 0);
      L.forEach(g => { const cd = String(g.cd || '').slice(0, 10); g.x.cdd = cd; g.x.dsc = cd ? dDiff(cd, ref) : null; g.x.due = !cd || g.x.dsc >= 30;
        g.x.by = (rows.filter(l => l.material === g.material && l.uom === g.uom && String(l.cd || '').slice(0, 10) === cd).map(l => l.by).filter(Boolean)[0]) || '';
        g.x.pr = !g.x.due ? 0 : g.x.mv >= 10 ? 3 : g.x.mv > 0 ? 2 : 1; });
      const B = [['', T('ទាំងអស់', 'All')], ['due', '⏰ ' + T('មិនបានរាប់ ៣០+ ថ្ងៃ', 'Not counted 30+ days')], ['never', '🚫 ' + T('មិនទាន់រាប់', 'Never counted')], ['week', '✅ ' + T('រាប់ក្នុង ៧ ថ្ងៃ', 'Counted this week')]];
      const tst = { '': () => true, due: g => g.x.due, never: g => !g.x.cdd, week: g => g.x.dsc != null && g.x.dsc <= 7 };
      const cur = SV.b.due == null ? 'due' : SV.b.due, S2 = L.filter(tst[cur] || tst['']).sort((a, b) => b.x.pr - a.x.pr || b.x.mv - a.x.mv || (b.x.dsc == null ? 1e9 : b.x.dsc) - (a.x.dsc == null ? 1e9 : a.x.dsc));
      const prl = [pill('ok', T('រាប់រួច', 'OK')), pill('mut', T('ទាប (គ្មានចលនា)', 'Low (no moves)')), pill('warn', T('មធ្យម', 'Medium')), pill('bad', T('ខ្ពស់', 'High'))];
      const binTxt = g => { const b = Array.from(g.bins).sort(); return esc(b[0] || '') + (b.length > 1 ? ` <span class="muted">+${b.length - 1}</span>` : ''); };
      const html = chips(B.map(b => [b[0], b[1], L.filter(tst[b[0]]).length]), cur) +
        `<table class="rep stockmat svtbl"><thead><tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>${T('ទីតាំង', 'Bins')}</th>${nh('ស្តុកកម្មវិធី', 'App stock', today)}<th>UoM</th>${hh('រាប់ចុងក្រោយ', 'Last counted', T('ថ្ងៃ · ដោយ', 'date · by'))}${nh('ថ្ងៃតាំងពីរាប់', 'Days since count')}${nh('ចលនាតាំងពីរាប់', 'Moves since count', T('ជួរ IN / OUT', 'IN / OUT lines'))}${hh('អាទិភាព', 'Priority')}</tr></thead><tbody>
        ${S2.map(g => tr(g, `<td class="mono">${binTxt(g)}</td><td class="num mono">${q(g.book)}</td><td>${esc(g.uom)}</td><td>${g.x.cdd ? esc(dmy(g.x.cdd)) + (g.x.by ? ' · ' + esc(g.x.by) : '') : `<span class="pill never">${T('មិនទាន់រាប់', 'Never')}</span>`}</td><td class="num mono">${g.x.dsc == null ? '—' : g.x.dsc}</td><td class="num mono">${g.x.mv}</td><td>${prl[g.x.pr]}</td>`)).join('') || none(9)}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th><th>${S2.length} ${T('សម្ភារៈ', 'materials')}</th><th class="num">${new Set([].concat(...S2.map(g => Array.from(g.bins)))).size} ${T('ទីតាំង', 'bins')}</th><th class="num mono">${sumBy(S2, g => g.book)}</th>${'<th></th>'.repeat(5)}</tr></tfoot></table>
        <p class="muted stk-legend">${T('ចលនាច្រើនតាំងពីរាប់ = ឱកាសខុសច្រើន ដូច្នេះរាប់មុន។ ចុចជួរ ដើម្បីមើលទីតាំង។ Excel = បញ្ជីរាប់សម្រាប់ក្រុម។', 'More moves since the last count = more chance of a mistake, so count those first. Tap a row to see its bins. Excel = the count list for the team.')}</p>`;
      return { html, head: ['Priority', 'Material', 'Description', 'Bins', 'App stock', 'UoM', 'Last counted', 'Counted by', 'Days since count', 'Moves since count'],
        rows: S2.map(g => [['OK', 'Low', 'Medium', 'High'][g.x.pr], g.material, g.desc, Array.from(g.bins).sort().join(', '), g.book, g.uom, g.x.cdd || 'Never', g.x.by, g.x.dsc == null ? '' : g.x.dsc, g.x.mv]) };
    }
    if (sv === 'roll') {
      const L = mrows.slice();
      L.forEach(g => { g.x.op = SC.round3(g.book - g.x.inn + g.x.outn - g.x.adj); });
      const mv = g => g.x.inn || g.x.outn || g.x.adj;
      const cur = SV.b.roll == null ? 'mv' : SV.b.roll, S2 = L.filter(g => !cur || mv(g));
      const sg = v => (Number(v) ? `<span class="${v > 0 ? 'in' : 'out'}">${v > 0 ? '+' : '−'}${fmtQty(SC.round3(Math.abs(v)))}</span>` : '<span class="muted">0</span>');
      const html = `<div class="svroll"><label>${T('ពីថ្ងៃ', 'From')} <input type="date" id="svrf" value="${esc(rf)}" max="${esc(ref)}"></label> <span>${T('ដល់', 'to')} <b>${esc(dmy(ref))}</b> (${T('ស្តុកនៅថ្ងៃ', 'Stock as of')})</span></div>` +
        chips([['mv', T('មានចលនា', 'Moved'), L.filter(mv).length], ['', T('ទាំងអស់', 'All'), L.length]], cur) +
        `<table class="rep stockmat svtbl"><thead><tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>UoM</th>${nh('ដើមគ្រា', 'Opening', dm(rf))}${nh('+ ចូល', '+ IN')}${nh('− ចេញ', '− OUT')}${nh('± កែតម្រូវ', '± Adjust', T('រាប់ / ផ្ទេរ', 'count / transfer'))}${nh('= ចុងគ្រា', '= Closing', today)}</tr></thead><tbody>
        ${S2.map(g => tr(g, `<td>${esc(g.uom)}</td><td class="num mono">${q(g.x.op)}</td><td class="num mono">${sg(g.x.inn)}</td><td class="num mono">${sg(-g.x.outn)}</td><td class="num mono">${sg(g.x.adj)}</td><td class="num mono"><b>${q(g.book)}</b></td>`)).join('') || none(8)}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th><th></th><th></th><th class="num mono">${sumBy(S2, g => g.x.op)}</th><th class="num mono">${sumBy(S2, g => g.x.inn)}</th><th class="num mono">${sumBy(S2, g => g.x.outn)}</th><th class="num mono">${sumBy(S2, g => g.x.adj)}</th><th class="num mono">${sumBy(S2, g => g.book)}</th></tr></tfoot></table>
        <p class="muted stk-legend">${T('ដើមគ្រា + ចូល − ចេញ ± កែតម្រូវ = ចុងគ្រា (ស្តុកកម្មវិធី)។ ដូច SAP MB5B ប៉ុន្តែពីកម្មវិធី។', 'Opening + IN − OUT ± Adjust = Closing (App stock). Like SAP MB5B, but from the app, so you can put them side by side.')}</p>`;
      return { html, head: ['Material', 'Description', 'UoM', 'Opening ' + rf, 'IN', 'OUT', 'Adjust', 'Closing ' + ref], rows: S2.map(g => [g.material, g.desc, g.uom, g.x.op, SC.round3(g.x.inn), SC.round3(g.x.outn), SC.round3(g.x.adj), g.book]) };
    }
    if (sv === 'ton') {
      const PM = {}; (S.products || []).forEach(p => { PM[U(p.material)] = p; });
      const kgU = g => (SC.isKg(g.uom) ? 1 : Number((PM[U(g.material)] || {}).kg) || Number((rows.find(l => l.material === g.material && Number(l.kgPerPc)) || {}).kgPerPc) || 0);
      const G = {}, noKg = [];
      mrows.forEach(g => { const k = kgU(g); if (!k && g.book) noKg.push(g); const key = (g.g1 || '—') + '|' + (g.g2 || '—'), o = G[key] || (G[key] = { g1: g.g1 || '—', g2: g.g2 || '—', n: 0, ms: [], t: 0, t7: 0 });
        o.n++; o.ms.push(g); o.t += g.book * k / 1000; o.t7 += (g.book - g.x.n7) * k / 1000; });
      const L = Object.values(G).sort((a, b) => b.t - a.t), tt = L.reduce((a, o) => a + o.t, 0), t7 = L.reduce((a, o) => a + o.t7, 0), mx = Math.max(0.001, ...L.map(o => o.t));
      const f1 = v => (Math.round(v * 10) / 10).toFixed(1), ch = v => { const r = Math.round(v * 10) / 10; return r ? `<span class="${r > 0 ? 'in' : 'out'}">${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}</span>` : '0.0'; };
      const nb = new Set(rows.map(l => l.bin)).size;
      const html = `<div class="svcards"><div><small>${T('ស្តុកសរុប', 'Total on hand')}</small><b>${f1(tt)} t</b><span>${today}</span></div><div><small>${T('ប្រៀបនឹង ៧ ថ្ងៃមុន', 'Change vs 7 days ago')}</small><b>${ch(tt - t7)} t</b><span>${f1(t7)} t ${T('នៅ', 'on')} ${dm(d7)}</span></div><div><small>${T('ទីតាំងប្រើ', 'Bins used')}</small><b>${nb}</b><span>${nb ? f1(tt / nb) : '0'} t / ${T('ទីតាំង', 'bin')}</span></div></div>` +
        `<table class="rep svtbl"><thead><tr><th>${T('ក្រុម L1', 'Group L1')}</th><th>${T('ក្រុម L2', 'Group L2')}</th><th class="num">${T('សម្ភារៈ', 'Materials')}</th><th class="num">${T('ចំនួន', 'Qty')}</th>${nh('តោន', 'Tonnes', T('ចំនួន × គ.ក្រ/ឯកតា ÷ ១០០០', 'qty × kg per unit ÷ 1000'))}<th style="min-width:180px">${T('ចំណែក', 'Share of tonnes')}</th>${nh('៧ ថ្ងៃមុន', '7 days ago', dm(d7))}${nh('ប្រែប្រួល', 'Change')}</tr></thead><tbody>
        ${L.map(o => `<tr class="go" data-svg2="${esc(o.g2 === '—' ? '' : o.g2)}"><td>${esc(o.g1)}</td><td>${esc(o.g2)}</td><td class="num">${o.n}</td><td class="num mono">${sumBy(o.ms, g => g.book).replace('<br>', ' · ')}</td><td class="num mono"><b>${f1(o.t)}</b></td><td><span class="svbar" style="width:${Math.round(o.t / mx * 120)}px"></span>${tt ? Math.round(o.t / tt * 100) : 0}%</td><td class="num mono">${f1(o.t7)}</td><td class="num mono">${ch(o.t - o.t7)}</td></tr>`).join('') || none(8)}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th><th></th><th class="num">${mrows.length}</th><th class="num mono">${sumBy(mrows, g => g.book).replace('<br>', ' · ')}</th><th class="num mono">${f1(tt)}</th><th>100%</th><th class="num mono">${f1(t7)}</th><th class="num mono">${ch(tt - t7)}</th></tr></tfoot></table>
        <p class="muted stk-legend">${T('PC ប្តូរជាតោន តាម គ.ក្រ/ឯកតា ក្នុង Product Master។ ចុចក្រុម ដើម្បីមើលសម្ភារៈ។', 'PC is turned into tonnes with the kg per unit in Product Master. Tap a group to see its materials.')}${noKg.length ? ` <span class="bad">⚠️ ${noKg.length} ${T('សម្ភារៈគ្មាន គ.ក្រ/ឯកតា (មិនរាប់ក្នុងតោន)', 'materials have no kg per unit (not in tonnes)')}: ${esc(noKg.slice(0, 5).map(g => g.material).join(', '))}${noKg.length > 5 ? '…' : ''}</span>` : ''}</p>`;
      return { html, head: ['Group L1', 'Group L2', 'Materials', 'Tonnes', 'Share %', 'Tonnes 7 days ago', 'Change'],
        rows: L.map(o => [o.g1, o.g2, o.n, SC.round3(o.t), tt ? Math.round(o.t / tt * 1000) / 10 : 0, SC.round3(o.t7), SC.round3(o.t - o.t7)]) };
    }
    return null;
  }
  function stock() {
    wide(); loadLedger('stock');
    const dt = lineDates();
    const base = stockAt(F.asof, 'stock') || [];
    // Kim, 13 Dec: filters Material Group L1 / L2 + Material Type (from the Product Master).
    const PMX = {}; (S.products || []).forEach(p => { PMX[String(p.material).toUpperCase()] = p; });
    const pOf = l => PMX[String(l.material).toUpperCase()] || {};
    const all = base.map(l => Object.assign({}, l, { wh: whOf(l.bin), zone: zoneOf(l.bin), grp: groupOf(l), size: sizeOf(l), g1: pOf(l).group1 || '', g2: pOf(l).group2 || '', mtype: pOf(l).mtype || '', mdetail: pOf(l).mdetail || '', sd: dt.sd[lineKey(l)] || '', cd: l.countDate || dt.cd[lineKey(l)] || '',
      counted: l.counted != null && l.counted !== '' ? l.counted : (dt.cr[lineKey(l)] || {}).counted, diff: l.diff != null && l.diff !== '' ? l.diff : (dt.cr[lineKey(l)] || {}).variance,
      by: l.countedBy || String((dt.cr[lineKey(l)] || {}).by || '').split('@')[0] }));
    // On hand (dd/mm) (Kim, 3 Dec): the app stock when the line was counted = Counted Qty - Difference (Difference is saved at count time).
    all.forEach(l => { l.ohc = l.counted != null && l.counted !== '' && l.diff != null && l.diff !== '' ? SC.round3(Number(l.counted) - Number(l.diff)) : ''; });
    if (pvMode('stock')) {
      const data = all.map(l => ({ bin: l.bin, wh: l.wh, zone: l.zone, grp: l.grp, material: l.material, desc: l.desc, batch: l.batch, sloc: l.sloc, uom: l.uom,
        sd: String(l.sd).slice(0, 10), cd: String(l.cd).slice(0, 10), book: Number(l.book) || 0, by: l.by || '',
        counted: l.counted == null || l.counted === '' ? '' : Number(l.counted), diff: l.diff == null || l.diff === '' ? '' : Number(l.diff),
        kg: SC.isKg(l.uom) ? Number(l.book) || 0 : SC.round3((Number(l.book) || 0) * (Number(l.kgPerPc) || 0)) }));
      return pivotScreen('stock', '📦 ' + T('បញ្ជីស្តុក', 'Stock list'), data, [
        ['wh', 'ឃ្លាំង', 'Warehouse'], ['zone', 'តំបន់', 'Bin Zone'], ['bin', 'ទីតាំង', 'Bin'], ['grp', 'ក្រុមសម្ភារៈ', 'Material Group'], ['material', 'សម្ភារៈ', 'Material'],
        ['desc', 'បរិយាយ', 'Description'], ['batch', 'Batch', 'Batch'], ['sloc', 'SLoc', 'SLoc'], ['uom', 'UoM', 'UoM'], ['sd', 'ថ្ងៃចូលស្តុក', 'Stock Date'], ['cd', 'ថ្ងៃរាប់', 'Count Date'],
        ['by', 'រាប់ដោយ', 'Counted by'], ['book', 'ស្តុក', 'On hand', 1], ['kg', 'ទម្ងន់ Kg', 'Weight Kg', 1], ['counted', 'ចំនួនរាប់បាន', 'Counted Qty', 1], ['diff', 'ខុសគ្នា', 'Difference', 1]],
        { rows: ['grp', 'material'], cols: ['uom'], vals: [{ k: 'book', agg: 'sum' }], filters: {} }, stock);
    }
    // Kim, 27 Nov (points 8-9): Bin filter; no bin picked = one row per material (all bins added up). Filters Material + Size; UoM and Stock Date filters removed.
    const uniq = f => Array.from(new Set(all.map(l => l[f]).filter(Boolean))).sort();
    const SP = { wh: l => inSel(F.wh, l.wh), bin: l => inSel(F.bin, l.bin), zone: l => inSel(F.zone, l.zone), grp: l => inSel(F.grp, l.grp), mat: l => inSel(F.mat, l.material),
      g1: l => inSel(F.g1, l.g1), g2: l => inSel(F.g2, l.g2), mtype: l => inSel(F.mtype, l.mtype),
      size: l => inSel(F.size, l.size), sloc: l => inSel(F.sloc, l.sloc), qty: l => !F.qty || (F.qty === 'pos' ? l.book > 0 : l.book === 0), cd: l => dateOk(l.cd, F.cd, true),
      q: l => hit(F.q, [l.bin, l.material, l.desc, l.batch, l.sloc, l.grp, l.size, l.g1, l.g2, l.mtype]) };
    const rows = all.filter(l => Object.keys(SP).every(k => SP[k](l)));
    const byBin = asArr(F.bin).length > 0;
    const opt = linked(all, SP);
    const list = f => withSel(opt(f, l => l[f]), F[f]).map(v => [v, v]);
    // Kim's canvas, 13 Dec: search next to the title; filters As of, Count Date, Warehouse, SLoc, Group L1, Group L2, Material Type, Bin Zone, Size;
    // Bin left out of the panel (row taps still set it); the Stock box sits at the end of the summary line.
    const FILTERS = [['fcd', T('ថ្ងៃរាប់', 'Count Date'), 'cd', CD_OPT], ['fwh', T('ឃ្លាំង', 'Warehouse'), 'wh', list('wh'), 1], ['fsloc', 'SLoc', 'sloc', list('sloc'), 1],
      ['fg1', T('ក្រុម L1', 'Group L1'), 'g1', list('g1'), 1], ['fg2', T('ក្រុម L2', 'Group L2'), 'g2', list('g2'), 1], ['fmtype', T('ប្រភេទសម្ភារៈ', 'Material Type'), 'mtype', list('mtype'), 1],
      ['fzone', T('តំបន់', 'Bin Zone'), 'zone', list('zone'), 1], ['fsize', T('ទំហំ', 'Size'), 'size', list('size'), 1]];
    const tot = kg => rows.filter(l => kg === SC.isKg(l.uom)).reduce((a, l) => a + l.book, 0);
    const sumOf = (L, f) => { const pc = L.filter(l => !SC.isKg(l.uom)).reduce((a, l) => a + (Number(l[f]) || 0), 0), kg = L.filter(l => SC.isKg(l.uom)).reduce((a, l) => a + (Number(l[f]) || 0), 0);
      return [pc ? fmtQty(SC.round3(pc)) + ' PC' : '', kg ? fmtQty(SC.round3(kg)) + ' KG' : ''].filter(Boolean).join('<br>') || '0'; };
    // Kim, 14 Dec: Count − App = Last counted − App stock shown (simple subtraction, as on screen).
    rows.forEach(l => { l.cva = l.counted != null && l.counted !== '' ? SC.round3(Number(l.counted) - (Number(l.book) || 0)) : null; });
    const sumU = f => sumOf(rows, f);
    const nCounted = rows.filter(l => l.cd).length;
    // Totals by material (and unit) when no bin is picked.
    const grp = {};
    rows.forEach(l => { const k = l.material + '|' + l.uom; const g = grp[k] || (grp[k] = { material: l.material, desc: l.desc, size: l.size, grp: l.grp, g1: l.g1 || '', g2: l.g2 || '', mtype: l.mtype || '', mdetail: l.mdetail || '', uom: l.uom, bins: new Set(), batches: new Set(), book: 0, counted: null, diff: null, cva: null, ohc: null, cd: '' });
      g.bins.add(l.bin); if (l.batch) g.batches.add(String(l.batch)); g.book = SC.round3(g.book + (Number(l.book) || 0));
      if (l.counted != null && l.counted !== '') g.counted = SC.round3((g.counted || 0) + Number(l.counted));
      if (l.diff != null && l.diff !== '') g.diff = SC.round3((g.diff || 0) + Number(l.diff));
      if (l.cva != null) g.cva = SC.round3((g.cva || 0) + l.cva);
      if (l.ohc !== '') { g.ohc = SC.round3((g.ohc || 0) + Number(l.ohc)); g.cds = g.cds || new Set(); g.cds.add(String(l.cd).slice(0, 10)); }
      if (l.cd && l.cd > g.cd) g.cd = l.cd; });
    const skD = F.asof || dAgo(0);
    if (STK_SAP && !byBin && SKS.date !== skD) skLoad(skD);
    if (STK_SAP && !byBin) cmLoad(skD);
    const mrows0 = Object.values(grp);
    mrows0.forEach(g => { g.sap = null; g.asap = null;
      if (!SKS.map || SKS.date !== skD) return;
      const o = SKS.map[String(g.material).toUpperCase()] || {}, sl = new Set(rows.filter(l => l.material === g.material && l.uom === g.uom).map(l => String(l.sloc || '')).filter(Boolean));
      const keys = Object.keys(o), use = !SKS.hasSloc || !sl.size ? keys : keys.filter(k => sl.has(k) || k === '');
      g.sap = SC.round3(use.reduce((a, k) => a + o[k], 0)); g.asap = SC.round3((Number(g.book) || 0) - g.sap); });
    const mrows = mrows0.sort((x, y) => String(x.g1).localeCompare(String(y.g1)) || String(x.g2).localeCompare(String(y.g2)) || x.material.localeCompare(y.material));
    const svOn = !byBin && SV.v ? SV.v : '', ins = svOn ? stkIns(svOn, mrows, rows) : null;
    // One count date for every shown line -> "On hand (30/11)"; mixed dates -> "On hand (count date)" and each cell shows its own dd/mm.
    const cdSet = new Set(rows.filter(l => l.ohc !== '').map(l => String(l.cd).slice(0, 10)));
    const oneCd = cdSet.size === 1 ? Array.from(cdSet)[0] : '';
    // Kim, 3 Dec: header always shows the Last count date: "On hand (30/11)", or "On hand (26/11–30/11)" when the lines were counted on different days.
    const cdList = Array.from(cdSet).sort(), cdTxt = !cdList.length ? '' : oneCd ? dm(oneCd) : dm(cdList[0]) + '–' + dm(cdList[cdList.length - 1]);
    // Kim, 4 Dec: small dd/mm under On hand (today, or the As-of date) and under Counted Qty (the count date(s)).
    const nowTxt = dm(F.asof || dAgo(0));
    const ohNowHead = `<th>${T('ស្តុក', 'On hand')}<small class="thd">${esc(nowTxt)}</small></th>`;
    const cntHead = `<th>${T('រាប់ចុងក្រោយ', 'Last counted')}</th>`;   // Kim, 14 Dec: same names as the material view; the date is in Count Date
    const difHead = `<th title="${esc(T('ចំនួនរាប់បាន − ស្តុកកម្មវិធីនៅពេលរាប់', 'Last counted − App stock'))}">${T('រាប់ − កម្មវិធី', 'Count − App')}</th>`;
    const numCell = v => `<td class="num mono">${v == null || v === '' ? '' : fmtQty(v)}</td>`;
    const diffCell = v => `<td class="num mono ${Number(v) < 0 ? 'out' : Number(v) > 0 ? 'in' : ''}">${v == null || v === '' ? '' : (Number(v) > 0 ? '+' : '') + fmtQty(v)}</td>`;
    const cmOf = g => (CMS.map && CMS.map[cmKey(g.material, g.uom)]) || null;
    const cmGap = g => !!(Number(g.asap) || Number(g.cva));
    // Kim, 14 Dec: variance % = gap ÷ SAP stock (App − SAP) or ÷ App stock (Count − App), per row and in the total (per unit).
    const pctTxt = r => (r > 0 ? '+' : '') + (r * 100).toFixed(Math.abs(r) < 0.001 && r ? 3 : 2) + '%';
    const pctOf = (L, nf, df) => [false, true].map(kg => { const M = L.filter(l => !!SC.isKg(l.uom) === kg), a = M.reduce((t, l) => t + (Number(l[nf]) || 0), 0), b = M.reduce((t, l) => t + (Number(l[df]) || 0), 0);
      return M.length && b ? pctTxt(a / b) + ' ' + (kg ? 'KG' : 'PC') : ''; }).filter(Boolean).join('<br>');
    const gapCell = (v, i, den) => (Number(v) ? `<td class="num mono ${Number(v) < 0 ? 'out' : 'in'}"><button type="button" class="gapbtn" data-gap="${i}" title="${esc(T('មើលចលនា MB51 នៃថ្ងៃនេះ', 'See the MB51 movements of this day'))}">${(Number(v) > 0 ? '+' : '') + fmtQty(v)}</button></td>` : diffCell(v));
    const cmCell = (g, i) => {
      const c = cmOf(g), gap = cmGap(g);
      if (!c && !gap) return '<td></td>';
      if (CMS.busy && !CMS.map) return '<td class="muted">…</td>';
      const ed = cmCan() && !CMS.off;
      if (!c) return `<td class="cmcell">${ed ? `<button type="button" class="cmadd need" data-cmadd="${i}">＋ ${T('បញ្ចូលមតិ', 'Add comment')}</button>` : ''}</td>`;
      const r = CMR().find(x => x[0] === c.Reason);
      return `<td class="cmcell"><b>${esc(r ? T(r[1], r[0]) : c.Reason)}</b>${c.Note ? ' · ' + esc(c.Note) : ''}<small class="cmby">${esc(c.By || '')}${c.At ? ' · ' + esc(dm(String(c.At).slice(0, 10)) + String(c.At).slice(10, 16)) : ''}${ed ? ` <button type="button" class="cmadd" data-cmadd="${i}">✏️ ${T('កែ', 'Edit')}</button>` : ''}</small></td>`;
    };
    const table = byBin
      ? `<table class="rep stocktbl"><thead><tr><th>${T('ទីតាំង', 'Bin')}</th><th>${T('ឃ្លាំង', 'Warehouse')}</th><th>${T('តំបន់', 'Zone')}</th><th>${T('ក្រុមសម្ភារៈ L1', 'Material Group L1')}</th><th>${T('ក្រុមសម្ភារៈ L2', 'Material Group L2')}</th><th>${T('ប្រភេទសម្ភារៈ', 'Material Type')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>${T('ទំហំ', 'Size')}</th><th>Batch</th><th>SLoc</th>${ohNowHead.replace(T('ស្តុក', 'On hand'), T('ស្តុកកម្មវិធី', 'App stock'))}<th>UoM</th><th>${T('ថ្ងៃចូលស្តុក', 'Stock Date')}</th><th>${T('ថ្ងៃរាប់', 'Count Date')}</th>${cntHead}${difHead}<th>${T('រាប់ដោយ', 'Counted by')}</th></tr></thead><tbody>
        ${rows.map(l => `<tr class="go" data-bin="${esc(l.bin)}"><td class="mono">${esc(l.bin)}</td><td>${esc(l.wh)}</td><td>${esc(l.zone)}</td><td>${esc(l.g1 || '')}</td><td>${esc(l.g2 || '')}</td><td>${esc(l.mtype || '')}</td><td class="mono">${esc(l.material)}</td><td>${esc(l.desc)}</td><td>${esc(l.size)}</td><td class="mono">${esc(l.batch)}</td><td>${esc(l.sloc)}</td><td class="num mono">${fmtQty(l.book)}</td><td>${esc(l.uom)}</td><td>${esc(l.sd || '—')}</td><td>${l.cd ? esc(l.cd) : `<span class="pill never">${T('មិនទាន់រាប់', 'Never')}</span>`}</td>${numCell(l.counted)}${diffCell(l.cva)}<td>${esc(l.by || '')}</td></tr>`).join('')
          || `<tr><td class="muted" colspan="18">${T('រកមិនឃើញ', 'Nothing found')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th>${'<th></th>'.repeat(10)}<th class="num mono">${sumU('book')}</th>${'<th></th>'.repeat(3)}<th class="num mono">${sumU('counted')}</th><th class="num mono">${sumU('cva')}</th><th></th></tr></tfoot></table>`
      : `<table class="rep stockmat"><thead><tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>${T('ទំហំ', 'Size')}</th><th>${T('ក្រុមសម្ភារៈ L1', 'Material Group L1')}</th><th>${T('ក្រុមសម្ភារៈ L2', 'Material Group L2')}</th><th>${T('ប្រភេទសម្ភារៈ', 'Material Type')}</th><th class="num">${T('ទីតាំង', 'Bins')}</th><th>Batch</th>${ohNowHead.replace(T('ស្តុក', 'On hand'), T('ស្តុកកម្មវិធី', 'App stock'))}<th>UoM</th><th>${T('រាប់ចុងក្រោយ', 'Last counted')}<small class="thd">${T('ចំនួន · ថ្ងៃ', 'qty · date')}</small></th>${STK_SAP ? `<th>${T('ស្តុក SAP', 'SAP stock')}<small class="thd">${esc(dm(skD))}</small></th><th title="${esc(T('ស្តុកកម្មវិធី − ស្តុក SAP', 'App stock − SAP stock'))}">${T('កម្មវិធី − SAP', 'App − SAP')}</th>` : ''}<th title="${esc(T('ចំនួនរាប់បាន − ស្តុកកម្មវិធីនៅថ្ងៃរាប់', 'Last counted − App stock'))}">${T('រាប់ − កម្មវិធី', 'Count − App')}</th>${STK_SAP ? `<th>${T('មតិយោបល់', 'Comment')}<small class="thd">${T('មូលហេតុ · កំណត់សម្គាល់', 'reason · note')}</small></th>` : ''}</tr></thead><tbody>
        ${mrows.map((g, i) => `<tr class="go" data-mi="${i}"><td class="mono">${esc(g.material)}</td><td>${esc(g.desc)}</td><td>${esc(g.size)}</td><td>${esc(g.g1)}</td><td>${esc(g.g2)}</td><td>${esc(g.mtype)}</td><td class="num"><u>${g.bins.size}</u></td><td class="mono" title="${esc([...g.batches].join(', '))}">${g.batches.size > 1 ? g.batches.size + ' ' + T('បាច់', 'batches') : esc([...g.batches][0] || '')}</td><td class="num mono">${fmtQty(g.book)}</td><td>${esc(g.uom)}</td><td class="num mono">${g.counted == null || g.counted === '' ? '' : fmtQty(g.counted) + (g.cd ? `<small>${esc(dm(String(g.cd).slice(0, 10)))}</small>` : '')}</td>${STK_SAP ? `<td class="num mono">${g.sap == null ? (SKS.busy ? '…' : '') : fmtQty(g.sap)}</td>${gapCell(g.asap, i, g.sap)}` : ''}${STK_SAP ? gapCell(g.cva, i, g.book) : diffCell(g.cva)}${STK_SAP ? cmCell(g, i) : ''}</tr>`).join('')
          || `<tr><td class="muted" colspan="${STK_SAP ? 15 : 12}">${T('រកមិនឃើញ', 'Nothing found')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th>${'<th></th>'.repeat(5)}<th class="num">${new Set(rows.map(l => l.bin)).size}</th><th></th><th class="num mono">${sumU('book')}</th><th></th><th class="num mono">${sumU('counted')}</th>${STK_SAP ? `<th class="num mono">${sumOf(mrows.filter(g => g.sap != null), 'sap')}</th><th class="num mono">${sumOf(mrows.filter(g => g.asap != null), 'asap')}<small class="pctl">${pctOf(mrows.filter(g => g.asap != null), 'asap', 'sap')}</small></th>` : ''}<th class="num mono">${sumU('cva')}<small class="pctl">${pctOf(rows.filter(l => l.cva != null), 'cva', 'book')}</small></th>${STK_SAP ? '' : '<!--'}<th>${(() => { const n = mrows.filter(g => cmGap(g) && !cmOf(g)).length; return n ? `<span class="bad">${n} ${T('មិនទាន់មានមតិ', 'need a comment')}</span>` : ''; })()}</th>${STK_SAP ? '' : '-->'}</tr></tfoot></table>
        <p class="muted stk-sapnote"${STK_SAP ? '' : ' hidden'}>${SKS.busy ? '⏳ ' + T('កំពុងផ្ទុកស្តុក SAP…', 'Loading SAP stock…') : SKS.miss ? '⚠️ ' + T('គ្មានឯកសារ SAP (MB52 / MB5B) សម្រាប់ថ្ងៃ ', 'No SAP stock file (MB52 / MB5B) for ') + esc(dmy(skD)) : SKS.err ? '⚠️ ' + esc(SKS.err) : SKS.file ? 'SAP: ' + esc(SKS.file) + (SKS.hasSloc ? '' : ' · ' + T('គ្មាន SLoc', 'no SLoc')) : ''}</p>`;
    view(`${catNote()}
      <div class="fb-wrap">${repHead('stock', '📦 ' + T('បញ្ជីស្តុក', 'Stock list') + `<span class="stk-hsearch">${FB.search('fq', T('ស្វែងរក ទីតាំង សម្ភារៈ ឬ Batch', 'Search bin, material or batch'), F.q)}</span>`, can('export') ? `<button type="button" class="fb-btn" id="exp">${FB.xl} Excel</button><button type="button" class="fb-btn" id="stkMail">📧 ${T('ផ្ញើអ៊ីមែល', 'Send Email')}</button>` : '',
        () => { FILTERS.forEach(f => { F[f[2]] = f[4] ? [] : ''; }); F.mat = []; F.bin = []; F.qty = 'pos'; F.grp = ''; F.q = ''; F.asof = ''; stock(); })}
      ${FB.panel('stock', asOfField('fasof', F.asof) + FILTERS.map(f => (f[0] === 'fcd' ? `<div class="fb-field">${f[1]}<button type="button" class="msel-btn calbtn${F.cd ? ' on' : ''}" id="fcd">${esc(cdLabel(F.cd))}</button></div>` : f[4] ? msel(f[0], f[1], f[3], F[f[2]]) : FB.field(f[1], `<select id="${f[0]}">${f[3].map(o => `<option value="${esc(o[0])}"${o[0] === F[f[2]] ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`))).join('')
        )}</div>
      <div class="sumline">${asOfNote(F.asof, F.asof ? stockAt(F.asof, 'stock') : 1)} ${byBin ? '' : `<b>${mrows.length}</b> ${T('សម្ភារៈ', 'materials')} · `}<b>${rows.length}</b> ${T('ជួរ', 'lines')} · <b>${new Set(rows.map(l => l.bin)).size}</b> ${T('ទីតាំង', 'bins')} · ${T('ស្តុក', 'On hand')} <b>${fmtQty(tot(false))}</b> PC · <b>${fmtQty(tot(true))}</b> KG · ${T('បានរាប់', 'Counted')} <b>${nCounted}</b> · ${T('មិនទាន់រាប់', 'Never')} <b>${rows.length - nCounted}</b>
        · <span class="muted">${byBin ? T('តាមទីតាំង', 'By bin') : T('សរុបតាមសម្ភារៈ (ចុចជួរ ដើម្បីមើលតាមទីតាំង)', 'Totals by material (tap a row to see each bin)')}</span>
        <select id="fqty" class="stk-qty" title="${esc(T('ស្តុក', 'Stock'))}" aria-label="${esc(T('ស្តុក', 'Stock'))}">${QTY_OPT.map(o => `<option value="${esc(o[0])}"${o[0] === F.qty ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></div>
      ${byBin ? '' : `<div class="svtabs" role="tablist">${SVS.map(v => `<button type="button" role="tab" class="svtab${v[0] === svOn ? ' on' : ''}" data-sv="${v[0]}">${v[1]} ${T(v[2], v[3])}</button>`).join('')}</div>`}
      <section class="screp">${ins ? ins.html : table}</section>
      <p class="muted stk-legend"${ins ? ' hidden' : ''}>${byBin || !STK_SAP ? T('<b>ស្តុកកម្មវិធី</b> = ស្តុកក្នុងកម្មវិធីនៅថ្ងៃដែលបានជ្រើស · <b>រាប់ចុងក្រោយ</b> = ចំនួនរាប់បានចុងក្រោយ (ថ្ងៃនៅក្នុង ថ្ងៃរាប់) · <b>រាប់ − កម្មវិធី</b> = រាប់ចុងក្រោយ − ស្តុកកម្មវិធី',
        '<b>App stock</b> = app stock on the date you picked · <b>Last counted</b> = latest counted qty (its date is in Count Date) · <b>Count − App</b> = Last counted − App stock') : T('<b>ស្តុកកម្មវិធី</b> = ស្តុកក្នុងកម្មវិធីនៅថ្ងៃដែលបានជ្រើស · <b>រាប់ចុងក្រោយ</b> = ចំនួនរាប់បានចុងក្រោយ និងថ្ងៃ · <b>ស្តុក SAP</b> = ឯកសារ MB52 / MB5B នៃថ្ងៃដដែល · <b>រាប់ − កម្មវិធី</b> = រាប់ចុងក្រោយ − ស្តុកកម្មវិធី',
        '<b>App stock</b> = app stock on the date you picked · <b>Last counted</b> = latest counted qty and its date · <b>SAP stock</b> = MB52 / MB5B file of the same date · <b>Count − App</b> = Last counted − App stock')}</p>
      ${oldNote()}<p class="muted">${byBin ? T('ចុចលើជួរ ដើម្បីបើកទីតាំង។', 'Tap a row to open the bin.') : T('ចុចលើជួរ ដើម្បីមើលទីតាំងដែលមានសម្ភារៈនេះ។', 'Tap a row to see the bins that hold this material.')}</p>`);
    pvWire('stock', stock);
    setTimeout(fitRep, 0);
    keep('#fq', v => { F.q = v; stock(); });
    $('#fqty').onchange = e => { F.qty = e.target.value; stock(); };
    $('#fasof').onchange = e => { F.asof = e.target.value > dAgo(0) ? '' : e.target.value; stock(); };
    FILTERS.forEach(f => { if (f[0] === 'fcd') return; if (f[4]) mselWire(f[0], v => { F[f[2]] = v; stock(); }); else $('#' + f[0]).onchange = e => { F[f[2]] = e.target.value; stock(); }; });
    const cdays = {}; all.forEach(l => { const k = String(l.cd || '').slice(0, 10); if (k) (cdays[k] = cdays[k] || new Set()).add(l.bin); });
    const ccount = {}; Object.keys(cdays).forEach(k => { ccount[k] = cdays[k].size; });
    $('#fcd').onclick = e => { e.stopPropagation(); calPop($('#fcd'), ccount, (v, keepOpen) => { F.cd = v; if (keepOpen) { const b = $('#fcd'); b.textContent = cdLabel(v); return; } stock(); }); };
    $$('tr.go[data-bin]').forEach(tr => { tr.onclick = () => openBin(tr.dataset.bin); });
    $$('[data-sv]').forEach(b => { b.onclick = () => { if (SV.v === b.dataset.sv) return; SC.step(stkGet); SV.v = b.dataset.sv; try { localStorage.setItem('sc_stk_sv', SV.v); } catch (e) { /* private mode */ } stock(); }; });
    $$('[data-svb]').forEach(b => { b.onclick = () => { SV.b[svOn] = b.dataset.svb; stock(); }; });
    if ($('#svrf')) $('#svrf').onchange = e => { SV.rf = e.target.value; stock(); };
    $$('tr.go[data-svg2]').forEach(tr => { tr.onclick = () => { F.g2 = tr.dataset.svg2 ? [tr.dataset.svg2] : []; SV.v = ''; try { localStorage.setItem('sc_stk_sv', ''); } catch (e) { /* private mode */ } stock(); }; });
    $$('[data-cmadd],.gapbtn').forEach(el => { el.addEventListener('click', e => e.stopPropagation()); });
    // Kim, 14 Dec: "Add comment" opens a box with the reason list (same as the movement reason box) + remark.
    const cmPop = i => {
      const g = mrows[i], k = cmKey(g.material, g.uom), c = cmOf(g), bg = document.createElement('div');
      const q = v => (v == null || v === '' ? '—' : fmtQty(v)), sg = v => (Number(v) ? `<b class="${Number(v) < 0 ? 'out' : 'in'}">${Number(v) > 0 ? '+' : ''}${fmtQty(v)}</b>` : '0');
      bg.className = 'sheet-bg mbsheet-bg';
      bg.innerHTML = `<div class="sheet mbsheet cmsheet" role="dialog" aria-modal="true" data-nocols><div class="sheet-top"><b>${esc(g.material)} · ${esc(g.desc)}</b><button type="button" class="icon-btn dark" data-close aria-label="Close">✕</button></div>
        <p class="muted">${esc(dmy(CMS.d))} · ${T('ស្តុកកម្មវិធី', 'App stock')} <b>${q(g.book)}</b> · ${T('រាប់ចុងក្រោយ', 'Last counted')} <b>${q(g.counted)}</b> · SAP <b>${q(g.sap)}</b> ${esc(g.uom)}<br>
          ${T('កម្មវិធី − SAP', 'App − SAP')} ${sg(g.asap)} · ${T('រាប់ − កម្មវិធី', 'Count − App')} ${sg(g.cva)}</p>
        <div class="mbwhy"><b>${T('មូលហេតុខុសគ្នា', 'Reason for variance')}</b>
          <div class="mbwhy-row"><label>${T('មូលហេតុ', 'Reason')}<select id="cmRsn"><option value="">—</option>${CMR().map(r => `<option value="${esc(r[0])}"${c && c.Reason === r[0] ? ' selected' : ''}>${esc(T(r[1], r[0]))}</option>`).join('')}</select></label>
          <label class="grow">${T('កំណត់សម្គាល់', 'Remark')}<input id="cmRmk" type="text" maxlength="300" value="${esc(c ? c.Note || '' : '')}"></label></div>
          <button type="button" class="btn sm" id="cmSave">💾 ${T('រក្សាទុក', 'Save')}</button>${c ? ` <button type="button" class="btn sm ghost" id="cmDel">🗑 ${T('លុបមតិ', 'Remove comment')}</button>` : ''}</div></div>`;
      const onKey = e => { if (e.key === 'Escape') shut(); };
      const shut = () => { bg.parentNode && bg.parentNode.removeChild(bg); document.removeEventListener('keydown', onKey); };
      bg.onclick = e => { if (e.target === bg || e.target.closest('[data-close]')) shut(); };
      document.addEventListener('keydown', onKey);
      document.body.appendChild(bg);
      const save = async reason => {
        const note = reason ? bg.querySelector('#cmRmk').value.trim() : '';
        if (reason === null) { bg.querySelector('#cmRsn').classList.add('need'); return; }
        const me = (S.user && (S.user.fullName || S.user.name)) || '';
        try {
          const r = DEMO ? null : await SC.api('stkCmtSave', { date: CMS.d, material: g.material, uom: g.uom, desc: g.desc, reason: reason, note: note, app: g.book, counted: g.counted == null ? '' : g.counted, sap: g.sap == null ? '' : g.sap });
          CMS.map[k] = reason ? ((r && r.row) || { Date: CMS.d, Material: g.material, UoM: g.uom, Reason: reason, Note: note, By: me, At: new Date().toISOString().slice(0, 16).replace('T', ' ') }) : null;
          toast(T('បានរក្សាទុក', 'Saved')); shut(); if (S.view === 'stock') stock();
        } catch (e) { toast('⚠️ ' + ((e && e.message) || e)); }
      };
      bg.querySelector('#cmSave').onclick = () => save(bg.querySelector('#cmRsn').value || null);
      const del = bg.querySelector('#cmDel'); if (del) del.onclick = () => save('');
    };
    $$('[data-cmadd]').forEach(b => { b.onclick = e => { e.stopPropagation(); cmPop(Number(b.dataset.cmadd)); }; });
    // Tap a gap: Movements › MB51 for that material and stock date (app vs MB51 lines).
    $$('.gapbtn').forEach(b => { b.onclick = e => { e.stopPropagation(); const g = mrows[Number(b.dataset.gap)];
      try { localStorage.setItem('sc_view_moves', 'mb51'); } catch (err) { /* private mode */ }
      OD.mbl = 1; MB.F.q = g.material; S.view = 'moves'; route(); window.scrollTo(0, 0); mbRange(skD, skD); }; });
    $$('tr.go[data-mi]').forEach(tr => { tr.onclick = () => { const g = mrows[Number(tr.dataset.mi)]; SC.step(stkGet); F.mat = [g.material]; F.bin = Array.from(g.bins).sort(); stock(); }; });
    // Kim, 13 Dec: file name = [Warehouse] Stock Report [Stock as of date], e.g. "GCS Stock Report 2026-12-12".
    const whs = Array.from(new Set(rows.map(l => l.wh).filter(Boolean))).sort();
    const xname = ((whs.length && whs.length <= 3 ? whs.join('+') : 'All') + ' Stock Report ' + (F.asof || dAgo(0))).replace(/[\\/:*?"<>|]/g, '-') + '.xlsx';
    // Kim, 13 Dec: Excel only (not the table): Stock as of, Count Date, Warehouse, SLoc, Bin Zone at the end.
    const asOfX = F.asof || dAgo(0);
    const mExtra = g => { const ls = rows.filter(l => l.material === g.material && l.uom === g.uom); const j = k => Array.from(new Set(ls.map(l => l[k]).filter(Boolean))).sort().join(', '); return [j('wh'), j('sloc'), j('zone')]; };
    // Kim, 13 Dec: the button gives a real Excel file with Summary, Charts, Stock Count Report and Data sheets (web/stock-count/stock-xlsx.js), ready to print.
    const xData = () => (byBin ? { head: ['Bin', 'Warehouse', 'Zone', 'Material Group L1', 'Material Group L2', 'Material Type', 'Material', 'Description', 'Size', 'Batch', 'SLoc', 'App stock', 'UoM', 'Stock Date', 'Count Date', 'Last counted', 'Count − App', 'Counted By', 'Stock as of'], rows: rows.map(l => [l.bin, l.wh, l.zone, l.g1 || '', l.g2 || '', l.mtype || '', l.material, l.desc, l.size, l.batch, l.sloc, l.book, l.uom, l.sd, l.cd, l.counted == null ? '' : l.counted, l.cva == null ? '' : l.cva, l.by, asOfX]) }
      : { head: ['Material', 'Description', 'Size', 'Material Group L1', 'Material Group L2', 'Material Type', 'Bins', 'App stock', 'UoM', 'Last counted', 'Count − App', ...(STK_SAP ? ['SAP stock', 'App − SAP', 'Comment'] : []), 'Last count date', 'Stock as of', 'Count Date', 'Warehouse', 'SLoc', 'Bin Zone'], rows: mrows.map(g => { const c = (CMS.map && CMS.map[cmKey(g.material, g.uom)]) || null; return [g.material, g.desc, g.size, g.g1, g.g2, g.mtype, g.bins.size, g.book, g.uom, g.counted == null ? '' : g.counted, g.cva == null ? '' : g.cva, ...(STK_SAP ? [g.sap == null ? '' : g.sap, g.asap == null ? '' : g.asap, c ? c.Reason + (c.Note ? ' - ' + c.Note : '') + (c.By ? ' (' + c.By + ')' : '') : ''] : []), g.cd, asOfX, g.cds ? Array.from(g.cds).sort().join(', ') : (g.cd || ''), ...mExtra(g)]; }) });
    if ($('#exp')) $('#exp').onclick = () => {
      if (ins && ins.head.length) { const v = SVS.find(x => x[0] === svOn); download(xname.replace(/\.xlsx$/, ' - ' + v[3].replace(/ \/ /g, '-') + '.csv'), [ins.head].concat(ins.rows)); return; }
      const b = $('#exp'), d = xData(), oneOf = k => { const v = Array.from(new Set(rows.map(l => l[k]).filter(Boolean))).sort(); return v.length && v.length <= 3 ? v.join(', ') : 'All'; };
      if (!window.stockXlsx) { download(xname.replace(/\.xlsx$/, '.csv'), [d.head].concat(d.rows)); return; }
      b.disabled = true; const was = b.innerHTML; b.innerHTML = '⏳ Excel…';
      window.stockXlsx({ name: xname, asOf: asOfX, wh: oneOf('wh'), sloc: oneOf('sloc'), lines: rows, mats: mrows, byBin, dataHead: d.head, dataRows: d.rows, user: (S.user && (S.user.fullName || S.user.name)) || '' })
        .then(blob => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = xname; document.body.appendChild(a); a.click(); a.remove(); toast(T('បានទាញយក ', 'Downloaded ') + xname); },
          () => { toast(T('បើក Excel មិនបាន · ទាញយក CSV ជំនួស', 'Excel not ready · CSV downloaded instead')); download(xname.replace(/\.xlsx$/, '.csv'), [d.head].concat(d.rows)); })
        .then(() => { b.disabled = false; b.innerHTML = was; });
    };
    // 📧 Send Email (Kim, 13 Dec): an Outlook draft (.eml) with the Excel attached, To/CC from the Users list, subject and summary filled in.
    if ($('#stkMail')) $('#stkMail').onclick = () => {
      const oneOf = k => { const v = Array.from(new Set(rows.map(l => l[k]).filter(Boolean))).sort(); return v.length && v.length <= 3 ? v.join(', ') : 'All'; };
      const d = xData(), ctx = { name: xname, asOf: asOfX, wh: oneOf('wh'), sloc: oneOf('sloc'), lines: rows, mats: mrows, byBin, dataHead: d.head, dataRows: d.rows, user: (S.user && (S.user.fullName || S.user.name)) || '' };
      stockMail(ctx, rows, mrows);
    };
  }
  // Summary e-mail of the Stock list (Kim, 13 Dec). Lines "- Label: value" become a table in Outlook (rptMailHtml).
  function stockMailText(ctx, rows, mrows) {
    const n = v => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
    const byU = (arr, f) => { const o = {}; arr.forEach(l => { const v = n(l[f]); if (v == null) return; const u = String(l.uom || '').toUpperCase() || '-'; o[u] = Math.round(((o[u] || 0) + v) * 1000) / 1000; });
      return Object.keys(o).sort().map(u => o[u].toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' ' + u).join(' · ') || '0'; };
    const cnt = rows.filter(l => l.cd), match = cnt.filter(l => n(l.diff) === 0 || (n(l.diff) == null && n(l.counted) != null && n(l.counted) === n(l.ohc))).length;
    const short = cnt.filter(l => n(l.diff) < 0).length, over = cnt.filter(l => n(l.diff) > 0).length;
    const dm = v => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '-' + 'JanFebMarAprMayJunJulAugSepOctNovDec'.substr((Number(m[2]) - 1) * 3, 3) + '-' + m[1] : v; };
    return ['Dear all,', '', 'Please find attached the ' + ctx.name.replace(/\.xlsx$/, '') + ' (stock as of ' + dm(ctx.asOf) + ', end of day).', '',
      'Summary', '- Warehouse: ' + ctx.wh, '- SLoc: ' + ctx.sloc, '- Materials: ' + mrows.length.toLocaleString('en-US'), '- Lines (bin × material): ' + rows.length.toLocaleString('en-US'),
      '- On hand: ' + byU(rows, 'book'), '- Lines counted: ' + cnt.length + (rows.length ? ' (' + Math.round(cnt.length / rows.length * 100) + '%)' : ''), '- Not counted: ' + (rows.length - cnt.length),
      '- Match / Short / Over: ' + match + ' / ' + short + ' / ' + over, '- Net difference: ' + byU(cnt.filter(l => n(l.diff)), 'diff'), '',
      'Best regards,', ctx.user || ''].join('\n');
  }
  function stockMail(ctx, rows, mrows) {
    let last = {}; try { last = JSON.parse(localStorage.getItem('sc_stk_mail') || '{}'); } catch (e) { last = {}; }
    const subj = ctx.name.replace(/\.xlsx$/, '');
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet stkmail" role="dialog" aria-modal="true"><div class="sheet-top"><b>📧 ${T('ផ្ញើអ៊ីមែល', 'Send Email')} · ${esc(subj)}</b><button type="button" class="icon-btn dark" data-close aria-label="Close">✕</button></div>
      <datalist id="stkPpl"></datalist>
      <label>${T('ទៅកាន់', 'To')}<input id="smTo" type="email" multiple list="stkPpl" autocomplete="off" value="${esc(last.to || '')}" placeholder="${esc(T('វាយឈ្មោះ ឬអ៊ីមែល · ច្រើននាក់ ដាក់ ,', 'Type a name or email · several: use ,'))}"></label>
      <label>CC<input id="smCc" type="email" multiple list="stkPpl" autocomplete="off" value="${esc(last.cc || '')}"></label>
      <label>${T('ប្រធានបទ', 'Subject')}<input id="smSub" type="text" value="${esc(subj)}"></label>
      <label>${T('សារ (កែបាន)', 'Message (you can edit)')}<textarea id="smBody" rows="14">${esc(stockMailText(ctx, rows, mrows))}</textarea></label>
      <p class="muted">📎 ${esc(ctx.name)}</p>
      <div class="stkmail-act"><button type="button" class="btn ghost" data-close>${T('បោះបង់', 'Cancel')}</button><button type="button" class="btn" id="smGo">📧 ${T('បើកក្នុង Outlook', 'Open in Outlook')}</button></div>
      <p class="muted" id="smMsg"></p></div>`;
    const onKey = e => { if (e.key === 'Escape') shut(); };
    const shut = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-close]')) shut(); };
    document.addEventListener('keydown', onKey); document.body.appendChild(bg);
    (DEMO ? Promise.resolve([{ name: 'Demo Manager', email: 'manager@example.com' }, { name: 'Inventory', email: 'inventory@example.com' }]) : SC.api('mailPeople', {}))
      .then(pp => { const dl = bg.querySelector('#stkPpl'); if (dl) dl.innerHTML = (pp || []).map(p => `<option value="${esc(p.email)}">${esc(p.name)}</option>`).join(''); }, () => {});
    const list = v => String(v || '').split(/[,;]/).map(x => x.trim()).filter(Boolean);
    bg.querySelector('#smGo').onclick = () => {
      const to = list(bg.querySelector('#smTo').value), cc = list(bg.querySelector('#smCc').value), msg = bg.querySelector('#smMsg'), b = bg.querySelector('#smGo');
      if (!to.length) { bg.querySelector('#smTo').classList.add('need'); msg.textContent = T('សូមបញ្ចូលអ៊ីមែលយ៉ាងហោចណាស់មួយ', 'Add at least one email in To'); return; }
      try { localStorage.setItem('sc_stk_mail', JSON.stringify({ to: to.join(', '), cc: cc.join(', ') })); } catch (e) { /* private window */ }
      if (!window.stockXlsx) { msg.textContent = T('Excel មិនទាន់រួចរាល់', 'Excel is not ready, try again'); return; }
      b.disabled = true; msg.textContent = '⏳ ' + T('កំពុងរៀបចំ Excel…', 'Preparing the Excel…');
      const sub = bg.querySelector('#smSub').value.trim() || subj, body = bg.querySelector('#smBody').value;
      window.stockXlsx(Object.assign({}, ctx))
        .then(blob => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(blob); }))
        .then(b64 => {
          const eml = rptEml(to, cc, sub, body.replace(/\*\*/g, ''), { name: ctx.name, b64: b64, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, rptMailHtml(sub, body));
          const url = URL.createObjectURL(new Blob([eml], { type: 'message/rfc822' })), a = document.createElement('a');
          a.href = url; a.download = subj.replace(/[\\/:*?"<>|]/g, '-') + '.eml'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 600000);
          msg.textContent = '✓ ' + T('បើ Outlook មិនបើកខ្លួនឯង៖ ចុចលើឯកសារ .eml នៅផ្នែកទាញយក រួចជ្រើស "Always open files of this type" (ធ្វើតែម្តង)', 'If Outlook does not open by itself: click the .eml file in the downloads, then pick "Always open files of this type" (one time only)');
          b.disabled = false; }, () => { msg.textContent = '⚠️ ' + T('បង្កើត Excel មិនបាន', 'Could not make the Excel'); b.disabled = false; });
    };
  }
  // Table | Pivot switch on Stock list and Movements (Kim, 20 Nov: drag and drop like an Excel pivot table).
  const pvMode = id => { try { return localStorage.getItem('sc_view_' + id) === 'pivot'; } catch (e) { return false; } };
  const vMode = id => { try { return localStorage.getItem('sc_view_' + id) || 'table'; } catch (e) { return 'table'; } };
  // Table box ends at the window bottom on a computer, so the frozen filter + table header stay in view (Kim, 20 Nov).
  const fitRep = () => { const el = document.querySelector('#view .screp'); if (!el) return;
    el.style.maxHeight = innerWidth >= 900 ? Math.max(260, innerHeight - (el.getBoundingClientRect().top + window.scrollY) - 40) + 'px' : ''; };
  window.addEventListener('resize', fitRep);
  // Report header in the Truck Scale "Trip report" style (Kim, 20 Nov): title, Clear all, Table|Pivot, actions, Columns, Filter.
  const repHead = (id, title, acts, onClear, noCols) => FB.head(id, title, `<span class="fb-seg pvsw"><button type="button" data-pv="${id}" data-m="table" class="${vMode(id) === 'pivot' || (id === 'moves' && (vMode(id) === 'mb51' || vMode(id) === 'doc')) ? '' : 'on'}">▤ ${T('តារាង', 'Table')}</button><button type="button" data-pv="${id}" data-m="pivot" class="${pvMode(id) ? 'on' : ''}">⊞ Pivot</button>${id === 'moves' ? `<button type="button" data-pv="moves" data-m="mb51" class="${vMode(id) === 'mb51' ? 'on' : ''}">⇄ MB51</button><button type="button" data-pv="moves" data-m="doc" class="${vMode(id) === 'doc' ? 'on' : ''}">📑 ${T('ពិនិត្យឯកសារ', 'Doc check')}</button>` : ''}</span>`
    + (acts || '') + (noCols ? '' : `<button type="button" class="fb-btn" data-tcopen>⚙️ ${T('ជួរឈរ', 'Columns')}</button>`), onClear);
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-tcopen]'); if (!b) return; const sr = document.querySelector('.screp'); let c = sr && sr.previousElementSibling; c = c && c.classList.contains('tc-bar') ? c.querySelector('.tc-btn') : sr && sr.querySelector(':scope > .tc-bar .tc-btn'); if (c) c.click(); });
  const pvToggle = id => `<span class="seg pvseg"><button type="button" data-pv="${id}" data-m="table" class="${pvMode(id) ? '' : 'on'}">▤ ${T('តារាង', 'Table')}</button><button type="button" data-pv="${id}" data-m="pivot" class="${pvMode(id) ? 'on' : ''}">⊞ Pivot</button></span>`;
  function pvWire(id, redraw) {
    $$(`[data-pv="${id}"]`).forEach(b => { b.onclick = () => { if (b.classList.contains('on')) return; SC.step(pvGet(id)); try { localStorage.setItem('sc_view_' + id, b.dataset.m); } catch (e) { /* private mode */ } redraw(); }; });
  }
  function pivotScreen(id, title, data, fields, def, redraw) {
    view(`<div class="fb-wrap">${repHead(id, title, '', null, true)}</div><div class="sumline"><b>${data.length}</b> ${T('ជួរ', 'rows')}</div>${oldNote()}<div id="pvBox"></div>`);
    pvWire(id, redraw);
    window.SCPivot.mount($('#pvBox'), { id: id, data: data, T: T, def: def, fields: fields.map(f => ({ k: f[0], km: f[1], en: f[2], num: !!f[3] })),
      onExport: grid => download(id + '-pivot.csv', grid) });
  }
  // Linked filters (Kim, 27 Nov: "each filters should be dependently connected"), like Excel: a list shows only the values
  // that fit every OTHER filter; values already ticked stay in the list. preds = { key: row => bool }; val = row => value(s).
  const linked = (list, preds) => (key, val) => {
    const ks = Object.keys(preds).filter(k => k !== key), seen = new Set();
    list.forEach(r => { if (ks.every(k => preds[k](r))) { const v = val(r); (Array.isArray(v) ? v : String(v == null ? '' : v).split(', ')).forEach(x => { if (x !== '') seen.add(String(x)); }); } });
    return seen;
  };
  const withSel = (set, sel) => { asArr(sel).forEach(x => set.add(String(x))); return Array.from(set).sort(); };
  // Multi-select filter (Kim, 27 Nov: "allow multiple selection"). State is an array; empty = All.
  const inSel = (sel, v) => !sel || !sel.length || (Array.isArray(sel) ? sel.indexOf(String(v)) >= 0 : sel === String(v));
  const asArr = v => (Array.isArray(v) ? v : v ? [v] : []);
  function msel(id, label, opts, sel, typeable) {
    const a = asArr(sel), lab = v => { const o = opts.find(x => x[0] === v); return o ? o[1] : v; };
    const txt = !a.length ? T('ទាំងអស់', 'All') : a.length <= 2 ? a.map(lab).join(', ') : a.length + ' ' + T('បានជ្រើស', 'selected');
    return `<div class="fb-field">${label}<div class="msel" id="${id}"><button type="button" class="msel-btn${a.length ? ' on' : ''}">${esc(txt)}</button><div class="msel-pop" hidden>
      ${opts.length > 8 || typeable ? `<input type="search" class="msel-q" placeholder="${T('ស្វែងរក', 'Search')}">` : ''}<div class="msel-acts"><button type="button" data-ms="all">${T('ជ្រើសទាំងអស់', 'Select all')}</button><button type="button" data-ms="none">${T('សម្អាត', 'Clear')}</button></div>
      <div class="msel-list">${opts.map(o => `<label><input type="checkbox" value="${esc(o[0])}"${a.indexOf(o[0]) >= 0 ? ' checked' : ''}> ${esc(o[1])}</label>`).join('') || `<span class="muted">—</span>`}</div>
      <button type="button" class="msel-ok">OK</button></div></div></div>`;
  }
  let mselOpen = null;
  function mselWire(id, done) {
    const box = $('#' + id); if (!box) return;
    const pop = box.querySelector('.msel-pop'), get = () => Array.from(pop.querySelectorAll('input[type=checkbox]:checked')).map(c => c.value);
    const start = get().join('|');
    const close = () => { pop.hidden = true; mselOpen = null; const v = get(); if (v.join('|') !== start) done(v); };
    box.querySelector('.msel-btn').onclick = e => { e.stopPropagation(); if (mselOpen && mselOpen !== close) mselOpen(); if (pop.hidden) { pop.hidden = false; mselOpen = close; const q = pop.querySelector('.msel-q'); if (q) q.focus(); } else close(); };
    pop.onclick = e => e.stopPropagation();
    pop.querySelector('.msel-ok').onclick = close;
    pop.querySelectorAll('[data-ms]').forEach(b => { b.onclick = () => pop.querySelectorAll('.msel-list label').forEach(l => { if (!l.hidden) l.querySelector('input').checked = b.dataset.ms === 'all'; }); });
    const q = pop.querySelector('.msel-q');
    if (q) q.oninput = () => { const t = q.value.toLowerCase(); pop.querySelectorAll('.msel-list label').forEach(l => { l.hidden = t && l.textContent.toLowerCase().indexOf(t) < 0; }); };
  }
  document.addEventListener('click', () => { if (mselOpen) mselOpen(); });
  // Search box that keeps the cursor when the table is drawn again.
  function keep(sel, fn) {
    const el = $(sel);
    el.oninput = () => { const pos = el.selectionStart; fn(el.value); const n = $(sel); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* number box */ } };
  }

  // ------------------------------------------------------------------ movements (the ledger)
  function moves() {
    wide(); if (vMode('moves') !== 'mb51') loadLedger('moves', true);   // MB51 view loads its own range on Compare (25 Dec)
    if (vMode('moves') === 'doc') return docView();
    if (DC.cam.on) stopDocCam();
    if (vMode('moves') === 'mb51') return mb51View();
    const types = ['IN', 'OUT', 'PSA OUT', 'PSA IN', 'TRANSFER OUT', 'TRANSFER IN', 'ADJUST'];
    if (pvMode('moves')) {
      const data = newest().map(r => ({ date: r.date, month: String(r.date || '').slice(0, 7), type: tLabel(rowType(r)), bin: r.bin, wh: whOf(r.bin), zone: zoneOf(r.bin), grp: groupOf(r),
        material: r.material, desc: r.desc, batch: r.batch, sloc: r.sloc, uom: r.uom, reference: r.reference, user: String(r.user || '').split('@')[0],
        qin: Number(r.qtyIn) || 0, qout: Number(r.qtyOut) || 0, net: (Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0) }));
      return pivotScreen('moves', '🔄 ' + T('ចលនាស្តុក', 'Movements'), data, [
        ['date', 'ថ្ងៃ', 'Date'], ['month', 'ខែ', 'Month'], ['type', 'ប្រភេទ', 'Type'], ['wh', 'ឃ្លាំង', 'Warehouse'], ['zone', 'តំបន់', 'Bin Zone'], ['bin', 'ទីតាំង', 'Bin'],
        ['grp', 'ក្រុមសម្ភារៈ', 'Material Group'], ['material', 'សម្ភារៈ', 'Material'], ['desc', 'បរិយាយ', 'Description'], ['batch', 'Batch', 'Batch'], ['sloc', 'SLoc', 'SLoc'],
        ['uom', 'UoM', 'UoM'], ['reference', 'ឯកសារយោង', 'Reference'], ['user', 'អ្នកប្រើ', 'User'],
        ['qin', 'ចូល', 'In', 1], ['qout', 'ចេញ', 'Out', 1], ['net', 'សុទ្ធ', 'Net', 1]],
        { rows: ['date'], cols: ['type'], vals: [{ k: 'net', agg: 'sum' }], filters: {} }, moves);
    }
    // Movements filters + all columns (Kim, 20 Nov: "put all the columns, I will hide it later"; no User filter).
    const mon = dAgo(0).slice(0, 8) + '01';
    const QD = [['today', T('ថ្ងៃនេះ', 'Today'), dAgo(0), dAgo(0)], ['7', T('៧ ថ្ងៃ', '7 days'), dAgo(6), dAgo(0)], ['month', T('ខែនេះ', 'This month'), mon, dAgo(0)], ['all', T('ទាំងអស់', 'All'), '', '']];
    const ppbOf = r => { const p = (S.products || []).find(x => String(x.material).toUpperCase() === String(r.material).toUpperCase()); const l = (D.stock || []).find(x => String(x.material).toUpperCase() === String(r.material).toUpperCase());
      return { ppb: Number((p && p.ppb) || (l && l.pcsPerBundle)) || 1, kg: Number((p && p.kg) || (l && l.kgPerPc)) || 0 }; };
    const bdOf = (q, r) => { const u = ppbOf(r); if (!(u.ppb > 1)) return ''; const pcs = SC.isKg(r.uom) ? (u.kg ? q / u.kg : null) : q; if (pcs == null) return '';
      const bd = Math.floor(pcs / u.ppb), rem = Math.round(pcs - bd * u.ppb); return `${fmtQty(bd)} ${T('បាច់', 'bd')}${rem ? ' + ' + fmtQty(rem) : ''}`; };
    const all = newest().map(r => Object.assign({}, r, { wh: whOf(r.bin), zone: zoneOf(r.bin), grp: groupOf(r) }));
    const dirOk = r => !asArr(F.mdir).length || asArr(F.mdir).some(d => (d === 'in' ? Number(r.qtyIn) > 0 : Number(r.qtyOut) > 0));
    const MP = { mt: r => inSel(F.mt, rowType(r)), mwh: r => inSel(F.mwh, r.wh), mzone: r => inSel(F.mzone, r.zone), mgrp: r => inSel(F.mgrp, r.grp), msloc: r => inSel(F.msloc, r.sloc), mdir: dirOk,
      x: r => (!F.mfrom || String(r.date) >= F.mfrom) && (!F.mto || String(r.date) <= F.mto) && hit(F.mq, [r.id, r.bin, r.material, r.desc, r.batch, r.reference, r.user, r.otherBin, r.remark]) };
    const mopt = linked(all, MP), mk = { mwh: 'wh', mzone: 'zone', mgrp: 'grp', msloc: 'sloc' };
    const uq = f => { const key = Object.keys(mk).find(k => mk[k] === f); return withSel(mopt(key, r => r[f]), F[key]); };
    const tSet = mopt('mt', r => rowType(r));
    const MF = [['mt', T('ប្រភេទ', 'Type'), types.concat(['REVERSAL']).filter(t => tSet.has(t) || asArr(F.mt).indexOf(t) >= 0).map(t => [t, tLabel(t)])], ['mwh', T('ឃ្លាំង', 'Warehouse'), uq('wh').map(v => [v, v])], ['mzone', T('តំបន់', 'Bin Zone'), uq('zone').map(v => [v, v])],
      ['mgrp', T('ក្រុមសម្ភារៈ', 'Material Group'), uq('grp').map(v => [v, v])], ['msloc', 'SLoc', uq('sloc').map(v => [v, v])], ['mdir', T('ចូល / ចេញ', 'Direction (In / Out)'), [['in', T('ចូល', 'In')], ['out', T('ចេញ', 'Out')]]]];
    const rows = all.filter(r => Object.keys(MP).every(k => MP[k](r)));
    const sumUom = f => { const pc = rows.filter(r => !SC.isKg(r.uom)).reduce((a, r) => a + (Number(r[f]) || 0), 0), kg = rows.filter(r => SC.isKg(r.uom)).reduce((a, r) => a + (Number(r[f]) || 0), 0);
      return [pc ? fmtQty(round3(pc)) + ' PC' : '', kg ? fmtQty(round3(kg)) + ' KG' : ''].filter(Boolean).join('<br>'); };
    const nIn = rows.filter(r => Number(r.qtyIn) > 0).length, nOut = rows.filter(r => Number(r.qtyOut) > 0).length;
    const H = [T('ថ្ងៃ', 'Date'), T('ម៉ោង', 'Time'), T('លេខ', 'Txn ID'), T('ប្រភេទ', 'Type'), T('ឃ្លាំង', 'Warehouse'), T('ទីតាំង', 'Bin'), T('តំបន់', 'Bin Zone'), T('ពី / ទៅទីតាំង', 'From / To bin'),
      T('សម្ភារៈ', 'Material'), T('បរិយាយ', 'Description'), T('ក្រុមសម្ភារៈ', 'Material Group'), 'Batch', 'SLoc', T('ចូល', 'In'), T('ចេញ', 'Out'), 'UoM', T('សមតុល្យ', 'Balance'), T('សមតុល្យ (បាច់)', 'Balance (bundles)'),
      T('ឯកសារយោង', 'Reference'), T('កំណត់សម្គាល់', 'Remark'), T('អ្នកប្រើ', 'User')];
    const qOn = (QD.find(q => q[2] === F.mfrom && q[3] === F.mto) || [''])[0];
    view(`
      <div class="fb-wrap">${repHead('moves', '🔄 ' + T('ចលនាស្តុក (សៀវភៅប្រតិបត្តិការ)', 'Movements (stock ledger)'), can('export') ? `<button type="button" class="fb-btn" id="exp">${FB.xl} Excel</button>` : '',
        () => { MF.forEach(f => { F[f[0]] = ''; }); F.mq = ''; F.mfrom = F.mto = ''; moves(); })}
      ${FB.panel('moves', FB.seg(QD.map(q => [q[0], q[1]]), qOn, 'mqd') + FB.range('mFrom', 'mTo', F.mfrom, F.mto) + FB.show('mGo')
        + MF.map(f => msel(f[0], f[1], f[2], F[f[0]])).join('')
        + FB.search('mq', T('ស្វែងរក ទីតាំង សម្ភារៈ Batch ឯកសារយោង', 'Search bin, material, batch, reference, Txn ID'), F.mq))}</div>
      <div class="sumline"><b>${rows.length}</b> ${T('ជួរ', 'rows')} · ${T('ចូល', 'In')} <b>${nIn}</b> · ${T('ចេញ', 'Out')} <b>${nOut}</b> · <b>${new Set(rows.map(r => r.user).filter(Boolean)).size}</b> ${T('អ្នកប្រើ', 'users')}</div>
      <section class="screp"><table class="rep"><thead><tr>${H.map((h, i) => `<th${i === 13 || i === 14 || i === 16 ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(r => `<tr><td>${esc(r.date)}</td><td>${esc(r.time)}${r.entered ? ` <span class="latemk" title="${esc(T('បញ្ចូលយឺត', 'Late entry') + ' · ' + r.entered + ' · ' + (r.user || ''))}">🕘</span>` : ''}</td><td class="mono">${esc(r.id)}</td><td><span class="pill ${isIn(r.type) ? 'in' : 'out'}">${esc(tLabel(rowType(r)))}</span></td><td>${esc(r.wh)}</td>
          <td class="mono">${esc(r.bin)}</td><td>${esc(r.zone)}</td><td class="mono muted">${r.otherBin ? (isIn(r.type) ? '← ' : '→ ') + esc(r.otherBin) : ''}</td><td class="mono">${esc(r.material)}</td><td>${esc(r.desc)}</td><td>${esc(r.grp)}</td>
          <td class="mono">${esc(r.batch)}</td><td>${esc(r.sloc)}</td><td class="num in">${Number(r.qtyIn) ? '+' + fmtQty(r.qtyIn) : ''}</td><td class="num out">${Number(r.qtyOut) ? '-' + fmtQty(r.qtyOut) : ''}</td><td>${esc(r.uom)}</td>
          <td class="num mono">${fmtQty(r.balance)}</td><td>${bdOf(Number(r.balance) || 0, r)}</td><td>${esc(r.reference)}</td><td>${esc(r.remark || '')}</td><td>${esc(String(r.user || '').split('@')[0])}</td></tr>`).join('')
          || `<tr><td class="muted" colspan="21">${T('រកមិនឃើញ', 'Nothing found')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')}</th>${'<th></th>'.repeat(12)}<th class="num mono">${sumUom('qtyIn')}</th><th class="num mono">${sumUom('qtyOut')}</th>${'<th></th>'.repeat(6)}</tr></tfoot></table></section>
      ${oldNote()}
      <p class="muted">${T('ជួរនីមួយៗមិនអាចកែ ឬលុបបានទេ។ កំហុសត្រូវកែដោយប្រតិបត្តិការថ្មី។', 'Rows are never edited or deleted. A mistake is corrected with a new transaction.')}</p>`);
    pvWire('moves', moves);
    setTimeout(fitRep, 0);
    keep('#mq', v => { F.mq = v; moves(); });
    MF.forEach(f => mselWire(f[0], v => { F[f[0]] = v; moves(); }));
    $$('[data-mqd]').forEach(bn => { bn.onclick = () => { const q = QD.find(x => x[0] === bn.dataset.mqd); F.mfrom = q[2]; F.mto = q[3]; moves(); }; });
    $('#mGo').onclick = () => { F.mfrom = $('#mFrom').value; F.mto = $('#mTo').value; moves(); };
    $('#mFrom').onchange = $('#mTo').onchange = () => { F.mfrom = $('#mFrom').value; F.mto = $('#mTo').value; moves(); };
    if ($('#exp')) $('#exp').onclick = () => download('stock-ledger.csv', [['Date', 'Time', 'Txn ID', 'Type', 'Warehouse', 'Bin', 'Bin Zone', 'From / To bin', 'Material', 'Description', 'Material Group', 'Batch', 'SLoc', 'In', 'Out', 'UoM', 'Balance', 'Balance (bundles)', 'Reference', 'Remark', 'User']]
      .concat(rows.map(r => [r.date, r.time, r.id, rowType(r) === r.type ? r.type : rowType(r) === 'PSA OUT' ? 'ISSUE TO PSA' : 'PSA RECEIVED', r.wh, r.bin, r.zone, r.otherBin, r.material, r.desc, r.grp, r.batch, r.sloc, r.qtyIn, r.qtyOut, r.uom, r.balance, bdOf(Number(r.balance) || 0, r), r.reference, r.remark, r.user])));
  }

  // ------------------------------------------------------------------ count review (supervisor approves, controller posts the adjustment)
  function review() {
    wide();
    const who = T(role().km, role().en);
    const act = c => {
      if (c.status === 'Submitted' && can('approve')) return `<button type="button" class="btn ok sm" data-act="approve" data-id="${esc(c.id)}">${T('អនុម័ត', 'Approve')}</button> <button type="button" class="btn ghost sm" data-act="reject" data-id="${esc(c.id)}">${T('បដិសេធ', 'Reject')}</button>`;
      if (c.status === 'Approved' && c.variance !== 0) return can('adjust') ? `<button type="button" class="btn blue sm" data-act="post" data-id="${esc(c.id)}">${T('កែតម្រូវស្តុក', 'Post adjustment')}</button>` : `<small class="muted">${T('រង់ចាំអ្នកត្រួតពិនិត្យស្តុក', 'Waiting for Inventory Controller')}</small>`;
      return c.doneBy ? `<small class="muted">${esc(c.doneBy)}</small>` : '';
    };
    view(`
      <h2 class="ptitle">${T('ពិនិត្យការរាប់ស្តុក', 'Count review')} <small class="muted">${pending()} ${T('រង់ចាំអនុម័ត', 'to review')}</small></h2>
      <div class="steps"><span>1 · ${T('បុគ្គលិករាប់', 'Operator counts')}</span><span>2 · ${T('ប្រធានក្រុមអនុម័ត ឬបដិសេធ', 'Supervisor approves or rejects')}</span><span>3 · ${T('អ្នកត្រួតពិនិត្យស្តុកកែតម្រូវស្តុក', 'Inventory Controller posts the adjustment')}</span></div>
      <section class="card scroll tall"><table class="lines hist"><tr><th>${T('ថ្ងៃ', 'Date')}</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th>Batch</th><th>${T('ក្នុងប្រព័ន្ធ', 'Book')}</th><th>${T('រាប់បាន', 'Counted')}</th><th>${T('ខុសគ្នា', 'Variance')}</th><th>${T('រាប់ដោយ', 'Counted by')}</th><th>${T('ស្ថានភាព', 'Status')}</th><th data-nosort>${T('សកម្មភាព', 'Action')}</th></tr>
        ${D.counts.map(c => `<tr><td>${esc(c.date.slice(5))} <small class="muted">${esc(c.time)}</small></td><td>${esc(c.bin)}</td><td>${esc(c.material)}<br><small class="muted">${esc(c.desc)}${c.remark ? ' · ' + esc(c.remark) : ''}</small></td><td>${esc(c.batch)}</td>
          <td class="num">${fmtQty(c.book)}</td><td class="num"><b>${fmtQty(c.counted)}</b> ${esc(c.uom)}</td><td class="num ${c.variance < 0 ? 'out' : c.variance > 0 ? 'in' : ''}">${c.variance > 0 ? '+' : ''}${fmtQty(c.variance)}</td><td>${esc(String(c.by || '').split('@')[0])}</td><td>${stBadge(c.status)}</td><td class="acts">${act(c)}</td></tr>`).join('')}</table></section>
      <p class="muted">${T('អ្នកកំពុងមើលជា', 'You are viewing as')} <b>${esc(who)}</b>. ${T('ស្តុកក្នុងប្រព័ន្ធមិនប្តូរទេ រហូតដល់ការកែតម្រូវត្រូវបានបញ្ចូល។', 'The book balance does not change until the adjustment is posted.')}</p>`);
    $$('[data-act]').forEach(b => { b.onclick = () => {
      const c = D.counts.find(x => x.id === b.dataset.id), me = roleId + '@isi';
      if (b.dataset.act === 'approve') { c.status = 'Approved'; c.doneBy = me; toast(T('បានអនុម័ត', 'Approved')); }
      if (b.dataset.act === 'reject') { c.status = 'Rejected'; c.doneBy = me; toast(T('បានបដិសេធ៖ ត្រូវរាប់ម្តងទៀត', 'Rejected: count again')); }
      if (b.dataset.act === 'post') {
        const l = D.stock.find(x => x.bin === c.bin && sameLine(x, c));
        if (!l) { toast(T('រកមិនឃើញស្តុក', 'Stock line not found')); return; }
        // The adjustment is the counted variance, applied to the balance of today (stock may have moved since the count).
        const bal = round3(l.book + c.variance);
        if (bal < 0) { toast(T('ស្តុកមិនអាចអវិជ្ជមាន', 'Stock cannot go below zero')); return; }
        D.log('ADJUST', c.bin, l, c.variance > 0 ? c.variance : 0, c.variance < 0 ? -c.variance : 0, bal, { reference: c.id, remark: 'Count adjustment', requestId: 'adj-' + c.id }, '', 'ADJ');
        l.book = bal; c.status = 'Adjustment Posted'; c.doneBy = me; S.bins = D.binList();
        toast(T('បានកែតម្រូវស្តុក ', 'Adjustment posted: ') + (c.variance > 0 ? '+' : '') + fmtQty(c.variance) + ' ' + c.uom);
      }
      route();
    }; });
  }

  // ------------------------------------------------------------------ SAP import and reconciliation
  const FIELDS = [['material', 'Material', /material$|^material|product$|^sku|item code/i, true], ['bin', 'Bin', /\bbin\b/i], ['batch', 'Batch', /batch/i], ['sloc', 'SLoc', /sloc|storage loc|^s\.?loc/i],
    ['qty', 'Quantity', /unrestricted|closing stock|quantity|qty|on hand/i, true], ['uom', 'UoM', /uom|unit/i]];
  const R = { name: '', at: '', headers: [], rows: [], map: {}, error: '', by: (() => { try { return localStorage.getItem('sc_sap_by') || 'all'; } catch (e) { return 'all'; } })() };
  const SBY = { all: null, mat: ['material'], matb: ['material', 'batch'], binm: ['bin', 'material'] };
  function parseCsv(text) {
    const first = text.split(/\r?\n/)[0] || '';
    const sep = (first.match(/\t/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const out = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); out.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); out.push(row); }
    return out.filter(r => r.some(c => String(c).trim() !== ''));
  }
  // Kim, 10 Dec 2026: new SAP MB52 template ("Material Number", "Batch Number", "Base Unit", "Unrestricted Stock", title rows
  // above the header, all plants). Turned into the old layout so every reader works the same; an old-layout file comes back unchanged.
  const MB52NEW = { 'material number': 'Material', 'batch number': 'Batch', 'base unit': 'Base Unit of Measure', 'unrestricted stock': 'Unrestricted' };
  function mb52Norm(grid) {
    const hi = grid.findIndex(r => r.some(c => /^material number$/i.test(String(c == null ? '' : c).trim())));
    if (hi < 0) return grid;
    const lc = grid[hi].map(c => String(c == null ? '' : c).trim().toLowerCase());
    if (lc.indexOf('material') >= 0) return grid;
    const im = lc.indexOf('material number');
    const head = grid[hi].map((h, i) => MB52NEW[lc[i]] || String(h == null ? '' : h).trim());
    return [head].concat(grid.slice(hi + 1).map(r => { const o = r.slice(); o[im] = String(o[im] == null ? '' : o[im]).trim().replace(/^0+(?=\d)/, ''); return o; }));
  }
  function loadSap(name, text, fdate) {
    // Kim, 3 Dec: R.fdate = the SAP file's date, shown as "SAP dd/mm" in the header; R.od = it came from OneDrive.
    const rows = mb52Norm(parseCsv(text.replace(/^﻿/, '')));
    R.error = '';
    if (rows.length < 2) { R.error = T('ឯកសារគ្មានទិន្នន័យ', 'The file has no data rows'); R.rows = []; return sap(); }
    R.name = name; R.at = now(); R.od = !!fdate; R.fdate = fdate || odDate({ file: name, modified: '' }); R.headers = rows[0].map(h => String(h).trim()); R.rows = rows.slice(1); R.map = {};
    FIELDS.forEach(f => { const i = R.headers.findIndex((h, k) => f[2].test(h) && !/desc/i.test(h) && Object.values(R.map).indexOf(k) < 0); R.map[f[0]] = i; });
    R.dcol = R.headers.findIndex(h => /desc/i.test(h));
    sap();
  }
  const numSap = v => { const s = String(v == null ? '' : v).trim().replace(/,/g, ''); return s === '' || !isFinite(Number(s)) ? NaN : Number(s); };
  function reconcile() {
    // Compare by (Kim, 28 Nov): every column found (default), or Material only / Material + Batch / Bin + Material.
    const m = R.map, pick = SBY[R.by] || null, level = ['bin', 'material', 'batch', 'sloc'].filter(k => m[k] >= 0 && (!pick || pick.indexOf(k) >= 0));
    const keyOf = o => level.map(k => String(o[k] == null ? '' : o[k]).trim().toUpperCase()).join('|');
    const all = {}; let bad = 0;
    const slot = (k, o) => all[k] || (all[k] = { key: k, o: o, digital: null, sap: null, desc: '', uom: '' });
    (stockAt(R.asof, 'sap') || []).forEach(l => { const x = slot(keyOf(l), l); x.digital = round3((x.digital || 0) + l.book); x.desc = l.desc; x.uom = l.uom; });
    R.rows.forEach(r => {
      const o = {}; level.forEach(k => { o[k] = r[m[k]]; });
      const q = numSap(r[m.qty]);
      if (!String(o.material || '').trim() || isNaN(q)) { bad++; return; }
      if (!catOk(o.material, o.sloc)) return;
      const x = slot(keyOf(o), o); x.sap = round3((x.sap || 0) + q);
      if (!x.uom && m.uom >= 0) x.uom = r[m.uom];
      // Description (Kim, 27 Nov: blank for lines only in SAP): the SAP file's own column, then the stock, then the Product Master.
      if (!x.desc && R.dcol >= 0) x.desc = String(r[R.dcol] == null ? '' : r[R.dcol]).trim();
      if (!x.desc) { const mk = String(o.material).trim().toUpperCase(); const known = D.stock.find(l => l.material.toUpperCase() === mk) || (S.products || []).find(q => String(q.material).toUpperCase() === mk); x.desc = known ? known.desc : ''; }
    });
    // Kim, 2 Dec: a line that is 0 on both sides (SAP file rows with 0 qty, empty app lines) is not a difference: left out.
    const list = Object.keys(all).filter(k => (all[k].digital || 0) !== 0 || (all[k].sap || 0) !== 0).map(k => { const x = all[k]; const v = round3((x.digital || 0) - (x.sap || 0));
      return Object.assign(x, { variance: v, status: x.sap == null ? 'digital' : x.digital == null ? 'sap' : v === 0 ? 'match' : 'var' }); })
      .sort((a, b) => (a.status === 'match') - (b.status === 'match') || Math.abs(b.variance) - Math.abs(a.variance));
    return { level: level, list: list, bad: bad };
  }
  const SAMPLE = {
    mb52: () => { const rows = [['Material', 'Material Description', 'Plant', 'Storage Location', 'Batch', 'Unrestricted', 'Base Unit of Measure']];
      SNAP.forEach((l, i) => { if (i === 11) return; rows.push([l.material, l.desc, l.sloc.slice(0, 2) + '00', l.sloc, l.batch, (l.book + (i === 1 ? 120 : i === 6 ? -10 : 0)).toLocaleString('en-US', { minimumFractionDigits: 3 }), l.uom]); });
      rows.push(['PIPE-50X50', 'Square Steel Pipe 50 x 50 x 1.8', '2000', '2010', '26100200', '60.000', 'PC']);
      return rows; },
    ewm: () => { const rows = [['Storage Bin', 'Product', 'Product Description', 'Batch', 'Quantity', 'Base Unit']];
      SNAP.forEach((l, i) => rows.push([l.bin, l.material, l.desc, l.batch, String(l.book + (i === 3 ? -55 : i === 9 ? 20 : 0)), l.uom]));
      return rows; },
  };
  const toCsv = rows => rows.map(r => r.map(v => (/[",]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(',')).join('\n');
  const SL = { match: ['ត្រូវគ្នា', 'Match'], var: ['ខុសគ្នា', 'Variance'], sap: ['មានតែក្នុង SAP', 'Only in SAP'], digital: ['មានតែក្នុងកាតស្តុក', 'Only in digital'] };

  // SheetJS (already in the repo for Scale and Data Entry), loaded only when an Excel file is chosen.
  let xlsxP = null;
  const xlsxLib = () => (window.XLSX ? Promise.resolve(window.XLSX) : (xlsxP = xlsxP || new Promise((ok, no) => {
    const sc = document.createElement('script'); sc.src = '../vendor/xlsx.mini.min.js'; sc.onload = () => (window.XLSX ? ok(window.XLSX) : no()); sc.onerror = () => { xlsxP = null; no(); }; document.head.appendChild(sc); })));
  // SAP files from OneDrive (Kim, 3 Dec 2026): a task on Kim's PC sends the newest MB51 / MB52 / EWM file from
  // ...\00. Data Warehouse\SAP Report Raw Data every hour (tools/product-master-sync/sync-sap-files.ps1). The SAP check and
  // Movements > MB51 load it by themselves; the upload button stays as a backup.
  const OD = { info: null, busy: '', tried: {}, err: '' };
  const OD_L = { mb51: 'MB51', mb52: 'MB52', ewm: 'EWM' };
  const odInfo = () => (DEMO ? Promise.resolve({}) : (OD.info = OD.info || SC.cget('sapFiles', {}), SC.api('sapFiles', {})).then(r => { OD.info = r || {}; return OD.info; }));
  // Kim, 3 Dec ("loading time is too long"): each file is kept in this browser (IndexedDB, last 12), so opening it again is instant.
  const ODB = fn => new Promise((ok, no) => { try { const rq = indexedDB.open('sc_od', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('f', { keyPath: 'k' });
    rq.onsuccess = () => { const tx = rq.result.transaction('f', 'readwrite'); const r = fn(tx.objectStore('f')); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); }; rq.onerror = () => no(rq.error); } catch (e) { no(e); } });
  const odKey = (kind, m) => [kind, m.date || '', m.file, m.modified, m.size].join('|');
  const odMeta = (kind, date) => (date ? odDays(kind).find(x => x.date === date) : OD.info && OD.info[kind]) || null;
  function odLoad(kind, use, redraw, date) {
    if (DEMO || OD.busy) return;
    OD.busy = kind; OD.err = ''; redraw();
    const m0 = odMeta(kind, date);
    (m0 ? ODB(st => st.get(odKey(kind, m0))).catch(() => null) : Promise.resolve(null))
      .then(hit => (hit ? Object.assign({}, m0, { gz: hit.gz }) : SC.api('sapFiles', date ? { kind: kind, date: date } : { kind: kind }).then(r => { OD.info = r || {}; const f = OD.info.file || OD.info[kind];
        if (f && f.gz) ODB(st => { st.put({ k: odKey(kind, f), gz: f.gz, at: Date.now() }); }).then(() => ODB(st => st.getAllKeys())).then(keys => (keys && keys.length > 12 ? ODB(st => st.getAll()).then(all => ODB(st => { all.sort((a, b) => a.at - b.at).slice(0, all.length - 12).forEach(x => st.delete(x.k)); })) : null)).catch(() => {});
        return f; })))
      .then(f => {
      if (!f || !f.gz) throw new Error(T('មិនទាន់មានឯកសារ ' + OD_L[kind] + ' ពី OneDrive', 'No ' + OD_L[kind] + ' file from OneDrive yet'));
      const bin = Uint8Array.from(atob(f.gz), c => c.charCodeAt(0));
      return new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text().then(t => ({ name: '📂 ' + f.file + ' · Google Drive ' + (f.modified || f.at || f.date || ''), text: t.replace(/^\uFEFF/, ''), date: f.date || odDate(f), kind: kind })); })
      .then(x => { OD.busy = ''; use(x); }).catch(e => { OD.busy = ''; OD.err = errText(e); redraw(); });
  }
  // Stock date of a file (Kim, 3 Dec): the date in its name (YYYY-MM-DD or DD-MM-YYYY), else the day it was saved.
  const odDate = f => { const n = String(f.file || ''); let m = n.match(/(20\d\d)[-_.](\d\d)[-_.](\d\d)/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = n.match(/(\d\d)[-_.](\d\d)[-_.](20\d\d)/); if (m) return m[3] + '-' + m[2] + '-' + m[1]; return String(f.modified || f.at || '').slice(0, 10); };
  // Open the screen with nothing loaded: take the newest file by itself (SAP check: EWM when it is newer than MB52).
  function odAuto(id, kinds, use, redraw, maxSize) {
    if (DEMO || OD.tried[id]) return; OD.tried[id] = 1;
    odInfo().then(i => { const have = kinds.filter(k => i[k]); if (!have.length) return redraw();
      const k = have.sort((a, b) => String(i[b].date || i[b].modified || i[b].at).localeCompare(String(i[a].date || i[a].modified || i[a].at)))[0]; if (maxSize && Number(i[k].size) > maxSize) return redraw(); odLoad(k, use, redraw); }, () => {});
  }
  // Compare date (Kim, 3 Dec, mockup A): the stock dates kept for a kind, and the nearest one to a day.
  const odDays = k => (OD.info && OD.info.days && OD.info.days[k]) || [];
  // Files still in the SAP Inbox (Kim, 10 Dec): waiting, or why Google could not read them.
  const inboxNote0 = kinds => { const L = ((OD.info && OD.info.inbox) || []).filter(f => kinds.some(k => new RegExp(k === 'mb52' ? 'MB52|MB5B' : k, 'i').test(f.name)));
    return L.length ? `<section class="card odmiss">${L.map(f => f.err ? `<div>⚠️ <b>${esc(f.name)}</b>: ${esc(f.err)}</div>` : `<div>📥 <b>${esc(f.name)}</b> · ${T('កំពុងរង់ចាំក្នុង SAP Inbox (អានក្នុង ១ នាទី)', 'waiting in the SAP Inbox (read within a minute)')}</div>`).join('')}</section>` : ''; };
  const upBtn = () => (DEMO ? '' : `<label class="fb-btn sapupb" title="${esc(T('ឈ្មោះឯកសារត្រូវមាន MB51 / MB52 / MB5B / EWM និងថ្ងៃ (YYYY-MM-DD)', 'File name must have MB51 / MB52 / MB5B / EWM and the date (YYYY-MM-DD)'))}">${SUP.busy ? '⏳ ' + esc(SUP.busy) : '⬆ ' + T('ផ្ទុកឯកសារ SAP', 'Upload SAP file')}<input type="file" data-sapup accept=".xlsx,.xlsm,.xls,.csv" hidden${SUP.busy ? ' disabled' : ''}></label>`);
  const inboxNote = (kinds, inHead) => (DEMO ? '' : inHead ? (SUP.msg ? `<div class="sapup"><span class="${SUP.bad ? 'bad' : 'in'}">${esc(SUP.msg)}</span></div>` : '') : `<div class="sapup"><label class="fb-btn sapupb">${SUP.busy ? '⏳ ' + esc(SUP.busy) : '⬆ ' + T('ផ្ទុកឯកសារ SAP', 'Upload SAP file')}<input type="file" data-sapup accept=".xlsx,.xlsm,.xls,.csv" hidden${SUP.busy ? ' disabled' : ''}></label><span class="muted">${T('ឈ្មោះឯកសារត្រូវមាន ' + kinds.map(k => OD_L[k]).join(' / ') + ' និងថ្ងៃ (YYYY-MM-DD)។ កម្មវិធីអាន និងរក្សាទុកភ្លាមៗ។', 'File name must have ' + kinds.map(k => OD_L[k]).join(' / ') + ' and the date (YYYY-MM-DD). It is read and saved right away.')}</span>${SUP.msg ? `<span class="${SUP.bad ? 'bad' : 'in'}">${esc(SUP.msg)}</span>` : ''}</div>`) + inboxNote0(kinds);
  // Kim, 15 Dec 2026: upload straight from the app. The browser reads the Excel, keeps only the columns the app uses, zips it and
  // sends it; the server stores it like an SAP Inbox file (same file for everyone). A 14-day MB51 (40K rows) takes seconds.
  const SUP = { busy: '', msg: '', bad: false };
  const SUP_KEEP = {
    mb51: /^(material|batch|reference|material document|purchase order|order|movement type|mvt.*|posting date|storage location|sloc|quantity|qty in unit of entry|base unit of measure|unit of entry|material description|time of entry|user name|movement type text|name 1|plant|material number|material document number|batch number|base unit|reference document|purchasing document|order number|entry time|entered by|debit credit indicator)$/i,
    mb52: /^(material|material description|plant|storage location|batch|unrestricted|base unit of measure|storage bin|material group.*|closing stock|opening stock|total receipt.*|total issue.*|from date|to date|special stock|material number|batch number|base unit|unrestricted stock)$/i
  };
  const supRedraw = () => { if (S.view === 'sap') sap(); else route(); };
  function sapUpload(f) {
    const nm = f.name, kind = /MB51/i.test(nm) ? 'mb51' : /MB52|MB5B/i.test(nm) ? 'mb52' : /EWM/i.test(nm) ? 'ewm' : '';
    if (!kind) { SUP.msg = T('ឈ្មោះឯកសារត្រូវមាន MB51, MB52, MB5B ឬ EWM', 'The file name must have MB51, MB52, MB5B or EWM'); SUP.bad = true; supRedraw(); return; }
    SUP.busy = T('កំពុងអាន ', 'Reading ') + nm + '…'; SUP.msg = ''; supRedraw();
    const two = x => (x < 10 ? '0' : '') + x;
    f.arrayBuffer().then(buf => xlsxLib().then(X => {
      const wb = X.read(new Uint8Array(buf), { type: 'array', cellDates: true });
      const sh = wb.SheetNames.map(n => wb.Sheets[n]).reduce((a, b) => { const r = x => (x && x['!ref'] ? X.utils.decode_range(x['!ref']).e.r : -1); return r(b) > r(a) ? b : a; });
      const rows = X.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '', blankrows: false });
      // EWM stock exports say "Product" / "Quantity" instead of "Material" (Kim, 27 Dec 2026).
      if (kind === 'ewm') {
        const EWM = { product: 'Material', 'product short description': 'Material Description', quantity: 'Unrestricted' };
        const h = rows.slice(0, 30).findIndex(r => r.some(c => /^product$/i.test(String(c).trim())));
        if (h >= 0 && !rows[h].some(c => /^material( number)?$/i.test(String(c).trim()))) rows[h] = rows[h].map(c => EWM[String(c).trim().toLowerCase()] || c);
      }
      const hi = rows.slice(0, 30).findIndex(r => r.some(c => /^material( number)?$/i.test(String(c).trim())));
      if (hi < 0) throw new Error(T('រកមិនឃើញជួរឈរ Material', 'No "Material" column found'));
      const head = rows[hi].map(c => String(c).trim()), re = SUP_KEEP[kind];
      const cols = head.map((h, i) => i).filter(i => head[i] && (!re || re.test(head[i])));
      const cell = (v, h) => {
        if (v instanceof Date) return /time/i.test(h) ? two(v.getHours()) + ':' + two(v.getMinutes()) + ':' + two(v.getSeconds()) : v.getFullYear() + '-' + two(v.getMonth() + 1) + '-' + two(v.getDate());
        const s = String(v == null ? '' : v);
        if (/date/i.test(h)) { const m = s.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](20\d\d)$/); if (m) return m[3] + '-' + two(+m[2]) + '-' + two(+m[1]); }
        return s;
      };
      const q = v => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
      const body = rows.slice(hi + 1).filter(r => r.some(c => String(c).trim() !== ''));
      const csv = [cols.map(i => q(head[i])).join(',')].concat(body.map(r => cols.map(i => q(cell(r[i], head[i]))).join(','))).join('\r\n');
      SUP.busy = T('កំពុងផ្ញើ ', 'Sending ') + body.length.toLocaleString() + T(' ជួរ…', ' rows…'); supRedraw();
      return new Response(new Blob([csv]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer().then(ab => {
        const u = new Uint8Array(ab); let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        return SC.api('sapUpload', { name: nm, gz: btoa(bin) });
      });
    })).then(r => { SUP.busy = ''; SUP.bad = false; SUP.msg = '✓ ' + nm + ' · ' + (r && r.rows != null ? r.rows.toLocaleString() + T(' ជួរ', ' rows') + ' · ' : '') + T('ថ្ងៃ ', 'date ') + ((r && r.date) || ''); OD.info = null; MB_RESET(); supRedraw(); toast(SUP.msg); },
      e => { SUP.busy = ''; SUP.bad = true; SUP.msg = '⚠️ ' + ((e && e.message) || T('ផ្ទុកមិនបាន', 'Upload failed')); supRedraw(); toast(SUP.msg); });
  }
  // Real-time MB52 (Kim, 18 Dec 2026): any MB52 export straight from SAP, any template or name. Only batch → material, UoM and
  // unrestricted qty are sent, so Stock IN finds today's batches and stock. The SAP check files are not changed.
  const BL = { busy: '', msg: '', bad: false };
  const blBtn = () => (DEMO ? '' : `<label class="fb-btn sapupb sapmv" title="${esc(T('MB52 ពី SAP ឥឡូវនេះ (គំរូណាក៏បាន)។ ធ្វើបច្ចុប្បន្នភាព Batch និងស្តុកសម្រាប់ចូលស្តុក។ មិនប្តូរការពិនិត្យ SAP ទេ។', 'MB52 from SAP now (any template). Updates batches and stock for Stock IN. Does not change Count vs SAP.'))}">${BL.busy ? '⏳ ' + esc(BL.busy) : '🔄 ' + T('Batch ឥឡូវ (MB52)', 'Batches now (MB52)')}<input type="file" data-batlive accept=".xlsx,.xlsm,.xls,.csv,.txt" hidden${BL.busy ? ' disabled' : ''}></label>`);
  function batchLive(f) {
    BL.busy = T('កំពុងអាន…', 'Reading…'); BL.msg = ''; supRedraw();
    f.arrayBuffer().then(buf => xlsxLib().then(X => {
      const wb = X.read(new Uint8Array(buf), { type: 'array', cellDates: true });
      const find = (head, re) => head.findIndex(h => re.test(h));
      let rows = null, cM = -1, cB = -1, hi = -1;
      wb.SheetNames.some(n => { const r = X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: false });
        const i = r.slice(0, 30).findIndex(x => { const h = x.map(c => String(c).trim()); return find(h, /^(material|material number|product|matnr)$/i) >= 0 && find(h, /^(batch|batch number|charg)$/i) >= 0; });
        if (i < 0) return false; rows = r; hi = i; return true; });
      if (!rows) throw new Error(T('រកមិនឃើញជួរឈរ Material និង Batch', 'No "Material" and "Batch" columns found'));
      const head = rows[hi].map(c => String(c).trim());
      cM = find(head, /^(material|material number|product|matnr)$/i); cB = find(head, /^(batch|batch number|charg)$/i);
      const cU = find(head, /^(base unit of measure|base unit|bun|uom|unit|meins)$/i), cS = find(head, /^(storage location|sloc|s\.?loc|lgort)$/i), cQ = find(head, /^(unrestricted|unrestricted stock|unrestricted use|unrestr\.? use|labst)$/i);
      const out = rows.slice(hi + 1).map(r => [String(r[cB]).trim(), String(r[cM]).trim(), cU >= 0 ? String(r[cU]).trim() : '', cS >= 0 ? String(r[cS]).trim() : '', cQ >= 0 ? r[cQ] : '']).filter(r => r[0] && r[1]);
      if (!out.length) throw new Error(T('គ្មានជួរ Batch', 'No batch rows'));
      BL.busy = T('កំពុងផ្ញើ ', 'Sending ') + out.length.toLocaleString() + T(' ជួរ…', ' rows…'); supRedraw();
      return SC.api('batchLive', { name: f.name, rows: out });
    })).then(r => { BL.busy = ''; BL.bad = false; if (SC.S) SC.S.batchP = null;
      BL.msg = '✓ ' + T('Batch ', 'Batches ') + Number(r.rows || 0).toLocaleString() + ' · ' + T('ថ្មី ', 'new ') + Number(r.added || 0).toLocaleString() + (r.qty ? ' · ' + T('ស្តុក ', 'stock ') + Number(r.qty).toLocaleString() : '') + ' · ' + (r.at || '');
      supRedraw(); toast(BL.msg); },
      e => { BL.busy = ''; BL.bad = true; BL.msg = '⚠️ ' + ((e && e.message) || T('ផ្ទុកមិនបាន', 'Upload failed')); supRedraw(); toast(BL.msg); });
  }
  document.addEventListener('change', e => { const t = e.target; if (t && t.matches && t.matches('[data-batlive]') && t.files && t.files[0]) { const f = t.files[0]; t.value = ''; batchLive(f); } });
  const MB_RESET = () => { try { if (typeof MB === 'object' && MB) { MB.R = null; MB.used = []; } } catch (e) { /* MB not ready */ } };
  document.addEventListener('change', e => { const t = e.target; if (t && t.matches && t.matches('[data-sapup]') && t.files && t.files[0]) { const f = t.files[0]; t.value = ''; sapUpload(f); } });
  const odNear = (k, d) => odDays(k).map(x => x.date).sort((a, b) => Math.abs(new Date(a) - new Date(d)) - Math.abs(new Date(b) - new Date(d)))[0] || '';
  const dmy = d => (d ? d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4) : '');
  const odBtns = (kinds, cls) => (DEMO ? '' : kinds.filter(k => OD.info && OD.info[k]).map(k => `<button type="button" class="${cls}" data-od="${k}" title="${esc(OD.info[k].file)}">📂 ${OD_L[k]} · OneDrive ${esc(String(OD.info[k].modified || OD.info[k].at).slice(5))}</button>`).join('')
    + (OD.busy ? `<span class="muted">⏳ ${T('កំពុងបើក ' + OD_L[OD.busy] + ' ពី OneDrive…', 'Loading ' + OD_L[OD.busy] + ' from OneDrive…')}</span>` : '') + (OD.err ? `<span class="bad">⚠️ ${esc(OD.err)}</span>` : ''));
  // ------------------------------------------------------------------ Daily SAP auto-check (Kim, 3 Dec 2026)
  // Mockup https://claude.ai/artifact/JhSX5qgVn4WwB9RuVfiTAX. The SAP check opens on the server's daily check (app stock at the end of
  // yesterday vs yesterday's MB52, by Material + SLoc, only the SLocs kept). Only the result is loaded, never the SAP file, so it is fast.
  // "Check another file" is the old screen. Setup (admin): SLocs kept (the PC also sends only those) and the check hour.
  const AC = { mode: 'file', data: null, busy: false, err: '', sl: '', q: '', showMatch: false, setup: false, run: false, pick: null, hour: null, cmp: null, fv: {}, mat: [], rsn: '' };
  // Speed (Kim, 4 Dec: "selecting each date, the data appear slow"): every day's result is kept in the browser, so a tap
  // shows it at once; it is refreshed quietly behind. After the first load the other days are fetched one by one.
  const ckCache = { mb52: {}, mb51: {} };
  function ckPrefetch(kind, d) {
    const c = ckCache[kind], todo = (d.days || []).map(x => x.date).filter(x => !c[x]).slice(0, 7);
    const next = () => { const x = todo.shift(); if (!x) return; SC.api('sapCheck', Object.assign(kind === 'mb51' ? { kind: 'mb51' } : {}, { date: x })).then(r => { if (r && r.day) c[x] = r; }, () => {}).then(next); };
    next();
  }
  // Any day (Kim picked mockup A, 4 Dec): a date box + ‹ › next to Last 7 days. Opens that day's check from the browser
  // copy or the server; a day with a file but no check yet is checked first (admins), else it says so.
  const pickBox = (id, d) => `<span class="acpick"><b>📅 ${T('ថ្ងៃណាមួយ', 'Any day')}</b><button type="button" class="fb-btn" id="${id}Prev" aria-label="${esc(T('ថ្ងៃមុន', 'Day before'))}">‹</button><input type="date" id="${id}Date" value="${esc(d || '')}" max="${dAgo(0)}"><button type="button" class="fb-btn" id="${id}Next" aria-label="${esc(T('ថ្ងៃបន្ទាប់', 'Day after'))}">›</button></span>`;
  const shiftDay = (d, n) => { const t = new Date((d || dAgo(1)) + 'T12:00:00'); t.setDate(t.getDate() + n); const x = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); return x > dAgo(0) ? dAgo(0) : x; };
  function ckPick(kind, d) {
    const st = kind === 'mb51' ? MA : AC, c = ckCache[kind], again = () => (kind === 'mb51' ? (S.view === 'moves' && moves()) : (S.view === 'sap' && sap()));
    if (!d) return;
    const pl = Object.assign(kind === 'mb51' ? { kind: 'mb51' } : {}, { date: d });
    const hit = c[d] || SC.cget('sapCheck', pl);
    if (hit && hit.day) st.data = hit;
    st.picking = d; again();
    SC.api('sapCheck', pl).then(r => {
      if (st.picking !== d) return;
      st.picking = '';
      if (r && r.day) { c[d] = r; st.data = r; return again(); }
      again();
      if (r && r.admin) (kind === 'mb51' ? maRun : acRun)(d);
      else toast(T('ថ្ងៃនេះមិនទាន់បានពិនិត្យ', 'This day is not checked yet.') + ' ' + dmy(d));
    }, e => { st.picking = ''; toast(errText(e)); again(); });
  }
  function pickWire(id, kind, cur) {
    if ($('#' + id + 'Date')) $('#' + id + 'Date').onchange = e => ckPick(kind, e.target.value);
    if ($('#' + id + 'Prev')) $('#' + id + 'Prev').onclick = () => ckPick(kind, shiftDay(cur, -1));
    if ($('#' + id + 'Next')) $('#' + id + 'Next').onclick = () => ckPick(kind, shiftDay(cur, 1));
  }
  function acLoad(date) {
    const c = ckCache.mb52, hit = date ? c[date] || SC.cget('sapCheck', { date: date }) : !AC.data && SC.cget('sapCheck', {});
    if (hit) { AC.data = hit; AC.err = ''; sap(); }
    if (AC.busy) return; AC.busy = !hit; AC.err = '';
    const first = !Object.keys(c).length;
    SC.api('sapCheck', date ? { date: date } : {}).then(r => {
      r = r || {}; if (r.date) c[r.date] = r;
      if (!date || !AC.data || !AC.data.day || AC.data.day.date === r.date || AC.data === hit) AC.data = r;
      if (first) ckPrefetch('mb52', r);
    }, e => { if (!hit) AC.err = errText(e); }).then(() => { AC.busy = false; if (S.view === 'sap') sap(); });
  }
  function acRun(date) {
    if (AC.run) return; AC.run = true; sap();
    SC.api('sapCheckRun', date ? { date: date } : {}).then(r => { AC.data = r || {}; if (AC.data.date) ckCache.mb52[AC.data.date] = AC.data; toast(T('បានពិនិត្យរួច', 'Check done')); }, e => toast(errText(e))).then(() => { AC.run = false; if (S.view === 'sap') sap(); });
  }
  // Auto-check tabs stay hidden; admins reach Setup (SLocs kept, hour, compare by) from a button (Kim, 8 Dec).
  const sapTabs = () => (1 ? (AC.mode === 'auto' ? `<div class="mbchips sapmode"><button type="button" class="mbchip" data-sapmode="file">← ${T('ពិនិត្យ SAP', 'Count vs SAP')}</button></div>`
    : '') : `<div class="mbchips sapmode"><button type="button" class="mbchip${AC.mode === 'auto' ? ' on' : ''}" data-sapmode="auto">🕗 ${T('ពិនិត្យស្វ័យប្រវត្តិប្រចាំថ្ងៃ', 'Daily auto-check')}</button><button type="button" class="mbchip${AC.mode === 'file' ? ' on' : ''}" data-sapmode="file">📄 ${T('ពិនិត្យឯកសារផ្សេង', 'Check another file')}</button></div>`);
  const sapGet = () => { const mode = AC.mode, setup = AC.setup; return () => { AC.mode = mode; AC.setup = setup; }; };
  const sapTabsBind = () => { $$('[data-sapmode]').forEach(b => { b.onclick = () => { if (AC.mode === b.dataset.sapmode) return; SC.step(sapGet); AC.mode = b.dataset.sapmode; sap(); }; });
    $$('[data-sapset]').forEach(b => { b.onclick = () => { SC.step(sapGet); AC.mode = 'auto'; AC.setup = true; sap(); }; }); };
  const dm2 = d => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '');
  function sapAuto() {
    wide();
    if (!AC.data && !AC.busy && !AC.err) acLoad('');
    const d = AC.data || {}, day = d.day, adm = !!d.admin, st = d.setup || { slocs: [], appSlocs: [], hour: 8, trigger: true };
    const sum = (d.days || []).reduce((m, x) => { m[x.date] = x; return m; }, {}), files = d.files || [];
    const chips = []; for (let i = files.indexOf(dAgo(0)) >= 0 ? 0 : 1; i <= 7; i++) chips.push(dAgo(i));   // today too once today's MB52 is in
    const rows = day ? day.rows || [] : [];
    const slocs = Array.from(new Set(rows.map(r => r.s))).sort();
    const q = AC.q.toLowerCase();
    // Filters of the file screen (Kim, 3 Dec: "put back the filters"): product groups L1–L4, Size, Grade, Brand, Class, Material, Reason, search.
    if (rows.length) loadProducts();
    const PI = {}, PH = PT.head || [];
    if (PT.head) { const mi = PH.indexOf('Material'); PT.rows.forEach(x => { PI[String(x[mi]).toUpperCase()] = x; }); }
    const pAt = (r, name) => { const x = PI[String(r.m || '').trim().toUpperCase()], i = PH.indexOf(name); return x && i >= 0 ? x[i] : ''; };
    const pfOk = (r, skip) => PF.every(f => f === skip || !AC.fv[f[0]] || pAt(r, f[0]) === AC.fv[f[0]]);
    const base = rows.filter(r => (AC.showMatch === 'all' || (AC.showMatch ? r.st === 'match' : r.st !== 'match')));
    const fil = r => (!AC.sl || r.s === AC.sl) && pfOk(r) && (!AC.mat.length || AC.mat.indexOf(r.m) >= 0)
      && (!AC.rsn || (AC.rsn === '-' ? !r.reason : r.reason === AC.rsn)) && (!q || [r.m, r.d, r.s].join(' ').toLowerCase().indexOf(q) >= 0);
    const shown = base.filter(fil)
      .sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    // Grand total + variance % (Kim, 3 Dec): % = variance ÷ SAP; totals per UoM of the lines shown.
    const acPct = (v, p, a) => (!v ? '' : p ? (Math.round(v / Math.abs(p) * 1000) / 10) + '%' : a ? '+100%' : '');
    const acTot = f => { const u = {}; shown.forEach(r => { const k = String(r.u || '').toUpperCase(); u[k] = round3((u[k] || 0) + (Number(r[f]) || 0)); }); return u; };
    const acSum = f => { const u = acTot(f); return Object.keys(u).sort().map(k => `${f === 'v' && u[k] > 0 ? '+' : ''}${fmtQty(u[k])} ${esc(k)}`).join('<br>') || '0'; };
    // Variance % per UoM of the filtered materials, matches included (Kim, 4 Dec: replaces the match rate by line).
    const fAll = rows.filter(fil), totU = f => { const u = {}; fAll.forEach(r => { const k = String(r.u || '').toUpperCase(); u[k] = round3((u[k] || 0) + (Number(r[f]) || 0)); }); return u; };
    const varChip = () => { const v = totU('v'), p = totU('p'); return Object.keys(p).sort().map(k => `<button type="button" class="mbchip" disabled title="${esc(T('ខុសគ្នាសរុប ÷ SAP សរុប (តាមតម្រង)', 'Total variance ÷ total SAP (follows the filters)'))}"><b class="${v[k] < 0 ? 'out' : v[k] > 0 ? 'in' : ''}">${p[k] ? (v[k] > 0 ? '+' : '') + (Math.round(v[k] / Math.abs(p[k]) * 1000) / 10) + '%' : '–'}</b> ${T('ខុសគ្នា', 'variance')} ${esc(k || '—')}</button>`).join(''); };
    const acSumPct = () => { const v = acTot('v'), p = acTot('p'); return Object.keys(v).sort().map(k => (p[k] ? (Math.round(v[k] / Math.abs(p[k]) * 1000) / 10) + '%' : '–')).join('<br>'); };
    const vars = rows.filter(r => r.st !== 'match'), nNew = vars.filter(r => r.n).length, nMatch = rows.length - vars.length;
    const seen = r => (r.st === 'match' ? '' : r.n || !r.times ? `<span class="st st-sap">${T('ថ្មី', 'New')}</span>` : `<span class="st st-var">${esc(r.times)}× · ${T('ចាប់ពី', 'since')} ${esc(dm2(String(r.first || '').slice(0, 10)))}</span>`);
    const keep = AC.pick || (st.slocs.length ? st.slocs.slice() : st.appSlocs.slice());
    const allS = Array.from(new Set(st.appSlocs.concat(st.slocs, keep))).sort();
    const hour = AC.hour == null ? st.hour : AC.hour, cmp = AC.cmp || st.cmp || 'matsloc';
    view(sapTabs() + `
      <h2 class="ptitle">${T('ពិនិត្យ SAP ស្វ័យប្រវត្តិ', 'SAP auto-check')}</h2>
      ${AC.err ? `<section class="card"><p class="bad">⚠️ ${esc(AC.err)}</p><p class="muted">${T('បើទើបតែដាក់កូដថ្មី សូម paste Stock.gs ហើយ Deploy New version។', 'If this is new, re-paste Stock.gs and deploy a New version.')}</p></section>` : ''}
      ${!AC.data && !AC.err ? `<section class="card"><p class="muted">⏳ ${T('កំពុងផ្ទុក…', 'Loading…')}</p></section>` : ''}
      ${AC.data && !st.trigger && adm ? `<section class="card odmiss"><b>⚠️ ${T('ការពិនិត្យម៉ោង ' + st.hour + ':00 មិនទាន់ចាប់ផ្តើម។', 'The ' + st.hour + ':00 check is not started yet.')}</b><br><span class="muted">${T('ក្នុង Apps Script ជ្រើស authorize ហើយចុច Run ម្តង។', 'In Apps Script, pick authorize and press Run once.')}</span></section>` : ''}
      ${AC.data ? `<section class="card acsum">
        <div class="achead"><b>${day ? `✅ ${T('ពិនិត្យ', 'Auto-check')} ${esc(dmy(day.date))} · ${esc(String(day.at || '').slice(11))}` : T('មិនទាន់មានលទ្ធផល', 'No auto-check yet')}</b>
          <span class="muted">${day ? `${T('ស្តុកកម្មវិធីចុងថ្ងៃ', 'App stock end of')} ${esc(dm2(day.date))} ${T('ធៀបនឹង', 'vs')} MB52 ${esc(dm2(day.date))} · SLoc ${esc(day.slocs || T('ទាំងអស់', 'all'))} · ${day.cmp === 'mat' ? T('តាមសម្ភារៈ', 'by Material') : T('តាម Material + SLoc', 'by Material + SLoc')} · ${rows.length} ${T('ជួរ', 'lines')} · ${esc(day.by || '')}`
            : files.length ? T('មានឯកសារ MB52 ហើយ។ ការពិនិត្យដំណើរការម៉ោង ', 'MB52 files are in. The check runs at ') + st.hour + ':00.' : T('កំពុងរង់ចាំឯកសារ MB52 ពី OneDrive។', 'Waiting for MB52 files from OneDrive.')}</span></div>
        ${day ? `<div class="mbchips">
          <button type="button" class="mbchip${AC.showMatch === 'all' ? ' on' : ''}" id="acAll"><b>${rows.length}</b> ${T('ទាំងអស់', 'All')}</button>
          <button type="button" class="mbchip in${AC.showMatch === true ? ' on' : ''}" id="acMatch"><b>${nMatch}</b> ${T('ត្រូវគ្នា', 'match')}</button>
          <button type="button" class="mbchip out${AC.showMatch === false ? ' on' : ''}" id="acVar"><b>${nNew}</b> ${T('ខុសគ្នាថ្មី', 'new variances')}</button>
          <button type="button" class="mbchip warn" id="acOpen"><b>${vars.length - nNew}</b> ${T('នៅបើក', 'still open')}</button>
          ${varChip()}</div>` : ''}
        ${adm ? `<div class="acact"><button type="button" class="fb-btn${AC.setup ? ' on' : ''}" id="acSet">⚙ ${T('កំណត់', 'Setup')}</button>${files.length ? `<button type="button" class="fb-btn" id="acRun"${AC.run ? ' disabled' : ''}>${AC.run ? '⏳ ' + T('កំពុងពិនិត្យ…', 'Checking…') : '▶ ' + T('ពិនិត្យឥឡូវ', 'Run now')} (${esc(dm2(day ? day.date : files[0]))})</button>` : ''}</div>` : ''}
      </section>
      ${AC.setup && adm ? `<section class="card acsetup">
        <div><b>1 · ${T('SLoc ដែលរក្សាទុក', 'Storage locations kept')}</b><p class="muted">${T('កុំព្យូទ័រផ្ញើតែ SLoc ទាំងនេះ (MB51 និង MB52) ហើយការពិនិត្យប្រៀបធៀបតែ SLoc ទាំងនេះ។ មិនជ្រើស = SLoc ទាំងអស់ក្នុងស្តុកកម្មវិធី។', 'The PC sends only these SLocs (MB51 and MB52) and the check compares only these. None ticked = every SLoc in the app stock.')}</p>
          <div class="mbchips">${allS.map(x => `<button type="button" class="mbchip${keep.indexOf(x) >= 0 ? ' on' : ''}" data-acsl="${esc(x)}">${keep.indexOf(x) >= 0 ? '✓ ' : ''}${esc(x)}</button>`).join('')}
          <input id="acAdd" class="cell" placeholder="+ SLoc" size="6"></div></div>
        <div><b>2 · ${T('ម៉ោងពិនិត្យ', 'Check time')}</b><p class="muted">${T('ប្រៀបធៀបស្តុកកម្មវិធីចុងថ្ងៃម្សិលមិញ ជាមួយ MB52 ម្សិលមិញ។ បើគ្មាន MB52 ព្យាយាមម្តងទៀតរៀងរាល់ម៉ោង។', "Compares app stock at the end of yesterday with yesterday's MB52. If MB52 is not in yet, it tries again every hour.")}</p>
          <select id="acHour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === hour ? ' selected' : ''}>${('0' + h).slice(-2)}:00</option>`).join('')}</select> ${T('រៀងរាល់ថ្ងៃ', 'every day')}</div>
        <div><b>3 · ${T('ប្រៀបធៀបតាម', 'Compare by')}</b><p class="muted">${T('សម្ភារៈតែប៉ុណ្ណោះ = បូកគ្រប់ SLoc (រួមទាំង SLoc ទទេក្នុងកម្មវិធី)។', 'Material only = all kept SLocs added up (app lines with a blank SLoc included).')}</p>
          <select id="acCmp"><option value="matsloc"${cmp === 'matsloc' ? ' selected' : ''}>Material + SLoc</option><option value="mat"${cmp === 'mat' ? ' selected' : ''}>${T('សម្ភារៈតែប៉ុណ្ណោះ', 'Material only')}</option></select></div>
        <div><button type="button" class="btn sm" id="acSave">💾 ${T('រក្សាទុក', 'Save')}</button></div>
      </section>` : ''}
      <div class="mbchips acdays"><b>${T('៧ ថ្ងៃចុងក្រោយ', 'Last 7 days')}</b>${chips.map(x => { const sm = sum[x], hasF = files.indexOf(x) >= 0, on = day && day.date === x;
        return sm ? `<button type="button" class="mbchip${on ? ' on' : sm.vars ? ' out' : ' in'}" data-acday="${x}">${esc(dm2(x))} · ${sm.vars}</button>`
          : hasF ? `<button type="button" class="mbchip warn" data-acrun="${x}"${adm ? '' : ' disabled'}>${esc(dm2(x))} · ${T('មិនទាន់ពិនិត្យ', 'not checked')}</button>`
          : `<button type="button" class="mbchip" disabled>${esc(dm2(x))} · ${T('គ្មាន MB52', 'no MB52')}</button>`; }).join('')}
        ${pickBox('ac', day ? day.date : '')}${AC.picking ? `<span class="muted">⏳ ${esc(dmy(AC.picking))}…</span>` : ''}</div>
      ${day ? `<div class="fb-wrap sapf">${FB.head('acf', `<span class="muted"><b>${shown.length}</b> ${AC.showMatch === 'all' ? T('ជួរ', 'lines') : AC.showMatch ? T('ត្រូវគ្នា', 'match') : T('ខុសគ្នា', 'variances')}</span>`,
          can('export') ? `<button type="button" class="fb-btn" id="acExp">${FB.xl} Excel</button>` : '', () => { AC.fv = {}; AC.mat = []; AC.rsn = ''; AC.q = ''; AC.sl = ''; sap(); })}
        ${FB.panel('acf', (slocs.length > 1 ? FB.field('SLoc', `<select id="acSl"><option value="">${T('ទាំងអស់', 'All')}</option>${slocs.map(x => `<option${x === AC.sl ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`) : '')
          + msel('acMat', T('សម្ភារៈ', 'Material'), (() => { const m = {}; base.forEach(r => { if (r.m && !m[r.m]) m[r.m] = r.d || ''; }); return Object.keys(m).sort().map(k => [k, k + (m[k] ? ' · ' + m[k] : '')]); })(), AC.mat)
          + (PT.head ? PF.map((f, k) => FB.field(T(f[1], f[2]), `<select id="acf${k}"><option value="">${T('ទាំងអស់', 'All')}</option>${Array.from(new Set(base.filter(r => pfOk(r, f)).map(r => pAt(r, f[0])).filter(Boolean))).sort().map(v => `<option value="${esc(v)}"${v === AC.fv[f[0]] ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`)).join('')
            : `<p class="muted">${PT.err ? T('តម្រងផលិតផល សម្រាប់អ្នកគ្រប់គ្រង និងប្រធានក្រុម', 'Product filters are for admins and supervisors') : T('កំពុងផ្ទុក…', 'Loading…')}</p>`)
          + (AC.showMatch === true ? '' : FB.field(T('មូលហេតុ', 'Reason'), `<select id="acRsn"><option value="">${T('ទាំងអស់', 'All')}</option><option value="-"${AC.rsn === '-' ? ' selected' : ''}>${T('មិនទាន់មានមូលហេតុ', 'No reason yet')}</option>${rsnOpts(AC.rsn)}</select>`))
          + FB.search('acQ', T('ស្វែងរក សម្ភារៈ', 'Search material'), AC.q))}</div>
      ${moreNote(shown.length)}<section class="screp"><table class="rep"><thead><tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>SLoc</th><th class="num">${T('កម្មវិធី', 'App')}<small class="thd">${esc(dm2(day.date))}</small></th><th class="num">SAP<small class="thd">${esc(dm2(day.date))}</small></th><th class="num">${T('ខុសគ្នា', 'Variance')}</th><th class="num">%</th><th>UoM</th><th>${T('ធ្លាប់ឃើញ', 'Seen')}</th><th>${T('មូលហេតុ', 'Reason')}</th></tr></thead><tbody>
        ${shown.slice(0, SHOW_MAX).map(r => `<tr><td>${esc(r.m)}</td><td>${esc(r.d)}</td><td>${esc(r.s)}</td><td class="num">${r.a == null ? '—' : fmtQty(r.a)}</td><td class="num">${r.p == null ? '—' : fmtQty(r.p)}</td>
          <td class="num ${r.v < 0 ? 'out' : r.v > 0 ? 'in' : ''}"><b>${r.v > 0 ? '+' : ''}${fmtQty(r.v)}</b></td><td class="num">${acPct(r.v, r.p, r.a)}</td><td>${esc(r.u)}</td><td>${seen(r)}</td>
          <td>${r.st === 'match' ? '' : r.id ? `<select class="cell${r.reason ? '' : ' need'}" data-acr="${esc(r.id)}"><option value="">${T('ជ្រើសមូលហេតុ', 'Choose reason')}</option>${rsnOpts(r.reason)}</select>` : ''}</td></tr>`).join('')
          || `<tr><td class="muted" colspan="10">${AC.showMatch ? '—' : T('គ្មានជួរខុសគ្នា 🎉', 'No variances 🎉')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th colspan="3">${T('សរុប', 'Grand total')} (${shown.length})</th><th class="num mono">${acSum('a')}</th><th class="num mono">${acSum('p')}</th><th class="num mono">${acSum('v')}</th><th class="num mono" title="${esc(T('ខុសគ្នាសរុប ÷ SAP សរុប', 'Total variance ÷ total SAP'))}">${acSumPct()}</th><th colspan="3"></th></tr></tfoot></table></section>
      <p class="muted">${T('ខុសគ្នា = កម្មវិធី − SAP។ ជួរខុសគ្នាត្រូវបានរក្សាទុកក្នុង ប្រវត្តិខុសគ្នា ដោយស្វ័យប្រវត្តិ។', 'Variance = App − SAP. Variances are saved to Variance history by themselves.')}</p>` : ''}` : ''}`);
    sapTabsBind();
    const on = (id, fn) => { const el = $('#' + id); if (el) el.onclick = fn; };
    on('acAll', () => { AC.showMatch = 'all'; sap(); });
    on('acMatch', () => { AC.showMatch = true; sap(); });
    on('acVar', () => { AC.showMatch = false; sap(); });
    on('acOpen', () => { AC.showMatch = false; sap(); });
    on('acSet', () => { AC.setup = !AC.setup; AC.pick = null; AC.hour = null; sap(); });
    on('acRun', () => acRun(day ? day.date : files[0]));
    $$('[data-acday]').forEach(b => { b.onclick = () => acLoad(b.dataset.acday); });
    $$('[data-acrun]').forEach(b => { b.onclick = () => acRun(b.dataset.acrun); });
    pickWire('ac', 'mb52', day ? day.date : '');
    $$('[data-acsl]').forEach(b => { b.onclick = () => { const k = b.dataset.acsl, i = keep.indexOf(k); if (i >= 0) keep.splice(i, 1); else keep.push(k); AC.pick = keep; sap(); }; });
    if ($('#acAdd')) $('#acAdd').onchange = e => { const v = e.target.value.trim().toUpperCase(); if (/^[A-Z0-9]{1,10}$/.test(v) && keep.indexOf(v) < 0) { keep.push(v); AC.pick = keep; } sap(); };
    if ($('#acHour')) $('#acHour').onchange = e => { AC.hour = Number(e.target.value); };
    if ($('#acCmp')) $('#acCmp').onchange = e => { AC.cmp = e.target.value; };
    on('acSave', () => { const b = $('#acSave'); b.disabled = true;
      SC.api('sapSetup', { slocs: keep, hour: AC.hour == null ? hour : AC.hour, cmp: AC.cmp || cmp }).then(r => { d.setup = r; AC.pick = null; AC.hour = null; AC.cmp = null; AC.setup = false; toast(T('បានរក្សាទុក។ កុំព្យូទ័រនឹងផ្ញើឯកសារឡើងវិញក្នុងម៉ោងបន្ទាប់។', 'Saved. The PC sends the files again within the hour.')); }, e => toast(errText(e))).then(() => sap()); });
    if ($('#acSl')) $('#acSl').onchange = e => { AC.sl = e.target.value; sap(); };
    if ($('#acQ')) $('#acQ').onchange = e => { AC.q = e.target.value.trim(); sap(); };
    if ($('#acMat')) mselWire('acMat', v => { AC.mat = v; sap(); });
    PF.forEach((f, k) => { if ($('#acf' + k)) $('#acf' + k).onchange = e => { AC.fv[f[0]] = e.target.value; sap(); }; });
    if ($('#acRsn')) $('#acRsn').onchange = e => { AC.rsn = e.target.value; sap(); };
    $$('[data-acr]').forEach(el => { el.onchange = () => { const id = el.dataset.acr, v = el.value;
      SC.api('varUpdate', { id: id, reason: v }).then(() => { rows.forEach(r => { if (r.id === id) r.reason = v; }); el.classList.toggle('need', !v); toast(T('បានរក្សាទុក', 'Saved')); VR.at = 0; }, e => toast(errText(e))); }; });
    on('acExp', () => download('sap-auto-check-' + day.date + '.csv', [['Material', 'Description', 'SLoc', 'App ' + day.date, 'SAP ' + day.date, 'Variance', 'Variance %', 'UoM', 'Seen', 'First Seen', 'Reason']]
      .concat(shown.map(r => [r.m, r.d, r.s, r.a == null ? '' : r.a, r.p == null ? '' : r.p, r.v, acPct(r.v, r.p, r.a), r.u, r.st === 'match' ? '' : r.n ? 'New' : (r.times || '') + 'x', r.first || '', r.reason || '']))));
  }
  // SAP check popup (Kim, 27 Dec 2026, "Simple form" card): choose first, press Compare, then the table loads.
  const POP = { open: true, date: '', by: '', wh: '', sl: '', g1: '', g2: '', mat: '', show: 'var' };
  function popHtml() {
    const H = PT.head || [], col = name => { const i = H.indexOf(name); return i < 0 ? [] : Array.from(new Set(PT.rows.map(r => r[i]).filter(Boolean))).sort(); };
    const all = T('ទាំងអស់', 'All'), ws = Array.from(new Set(Object.values(D.whSloc || {}).filter(Boolean))).sort(), sls = Object.keys(D.whSloc || {}).sort();
    const sel = (k, label, opts) => `<label>${label}<select data-pop="${k}">${opts.map(o => `<option value="${esc(o[0])}"${o[0] === POP[k] ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
    const plain = (k, label, vals) => sel(k, label, [['', all]].concat(vals.map(v => [v, v])));
    const mi = H.indexOf('Material'), di = H.indexOf('Description');
    const mats = mi >= 0 ? PT.rows.map(r => [r[mi], r[di] || '']) : (S.products || []).map(x => [x.material, x.desc || '']);
    return `<div class="sheet-bg sappop-bg"><div class="sheet sappop"><div class="sheet-top"><b>${T('ផ្ទៀងផ្ទាត់ SAP', 'Count vs SAP')}</b><button type="button" class="btn ghost sm" id="popX" aria-label="Close">✕</button></div>
      <div class="popg"><label>${T('ថ្ងៃស្តុក', 'Stock date')}<input type="date" data-pop="date" value="${esc(POP.date || dAgo(1))}" max="${dAgo(0)}"></label>
      ${sel('by', T('ប្រៀបធៀបតាម', 'Compare by'), [['all', all], ['mat', T('សម្ភារៈ', 'Material')], ['matb', T('សម្ភារៈ + Batch', 'Material + Batch')], ['binm', T('ទីតាំង + សម្ភារៈ', 'Bin + Material')]])}
      ${plain('wh', T('ឃ្លាំង', 'Warehouse'), ws)}${plain('sl', 'SLoc', sls)}${plain('g1', T('ក្រុម L1', 'Material group L1'), col('Material Group L1'))}${plain('g2', T('ក្រុម L2', 'Material group L2'), col('Material Group L2'))}
      <label>${T('សម្ភារៈ', 'Material')}<input data-pop="mat" list="popMats" value="${esc(POP.mat)}" placeholder="${T('វាយដើម្បីស្វែងរក…', 'Type to search…')}" autocomplete="off"><datalist id="popMats">${mats.map(m => `<option value="${esc(m[0])}">${esc(m[1])}</option>`).join('')}</datalist></label>
      ${sel('show', T('បង្ហាញ', 'Show'), [['var', T('ខុសគ្នាតែប៉ុណ្ណោះ', 'Variances only')], ['all', all], ['match', T('ត្រូវគ្នា', 'Match only')]])}</div>
      <div class="popft"><button type="button" class="btn ghost" id="popClear">${T('សម្អាត', 'Clear')}</button><button type="button" class="btn" id="popGo">⇄ ${T('ប្រៀបធៀប', 'Compare')}</button></div></div></div>`;
  }
  function popWire(go) {
    $$('[data-pop]').forEach(el => { el.oninput = el.onchange = () => { POP[el.dataset.pop] = el.value.trim(); }; });
    if ($('#popX')) $('#popX').onclick = () => { POP.open = false; sap(); };
    if ($('#popClear')) $('#popClear').onclick = () => { Object.assign(POP, { date: '', by: 'all', wh: '', sl: '', g1: '', g2: '', mat: '', show: 'var' }); sap(); };
    if ($('#popGo')) $('#popGo').onclick = () => {
      POP.open = false; R.by = POP.by || 'all'; try { localStorage.setItem('sc_sap_by', R.by); } catch (x) { /* private window */ }
      SWH = POP.wh; SSL = POP.sl; SFV['Material Group L1'] = POP.g1; SFV['Material Group L2'] = POP.g2; SMAT = POP.mat ? [POP.mat] : []; SBIN = []; sq = ''; SR = '';
      F.sapSt = POP.show; F.onlyVar = POP.show === 'var';
      sap(); go(POP.date || dAgo(1));
    };
  }
  function sap() {
    AC.mode = 'file';   // the daily auto-check page is removed (Kim, 24 Dec 2026)
    wide();
    // Filters start closed here (Option A); after that the Filter button remembers open/closed as everywhere else.
    // Closed by default only the first time (a re-render must not fold the panel again while filtering).
    try { const fk = 'fb_open_' + location.pathname.replace(/[^a-z0-9]+/gi, '_') + 'sapf'; if (localStorage.getItem(fk + '_A') === null) { localStorage.setItem(fk + '_A', '1'); localStorage.setItem(fk, '0'); } if (localStorage.getItem(fk + '_set') === null) { localStorage.setItem(fk + '_set', '1'); if (localStorage.getItem(fk) === null) localStorage.setItem(fk, '0'); } } catch (e) { /* private window */ }
    const ok = R.rows.length && R.map.material >= 0 && R.map.qty >= 0;
    const res = ok ? reconcile() : null;
    // OneDrive file loaded: one Compare date for both sides; a day with no file compares nothing (Kim, 3 Dec, mockup A).
    const odK = R.od && odDays(R.kind).length ? R.kind : '', cmpDay = R.asof || dAgo(0), odMiss = !!(odK && R.fdate && R.fdate !== cmpDay);
    // Product filters like the Product menu (Kim, 20 Nov): L1–L4, Size, Grade, Brand, Class + search; the numbers follow the filters.
    const pop = !DEMO && !R.rows.length && POP.open && !OD.busy && !R.miss;
    if (pop && !POP.by) POP.by = R.by;
    if (res || pop) loadProducts();
    const PI = {}, H = PT.head || [];
    if (res && PT.head) { const mi = H.indexOf('Material'); PT.rows.forEach(r => { PI[String(r[mi]).toUpperCase()] = r; }); }
    const pAt = (x, name) => { const r = PI[String(x.o.material || '').trim().toUpperCase()], i = H.indexOf(name); return r && i >= 0 ? r[i] : ''; };
    const pfOk = (x, skip) => PF.every(f => f === skip || !SFV[f[0]] || pAt(x, f[0]) === SFV[f[0]]);
    const lv = res ? res.level.join('+') : '';
    if (res) loadVar('sap');
    // Kim, 14 Dec: Variance = Counted − SAP. A line not counted on the stock date uses the Digital qty instead.
    if (res) { const cd0 = R.asof || dAgo(0), cl0 = {}, cm0 = {};
      (D.counts || []).forEach(c => { if (String(c.date || '').slice(0, 10) !== cd0 || c.counted == null || c.counted === '') return; const k = lineKey(c), v = String(c.time || ''); if (!cl0[k] || v >= cl0[k].t) cl0[k] = { t: v, c: c }; });
      (D.stock || []).forEach(l => { if (String(l.countDate || '').slice(0, 10) !== cd0 || l.counted == null || l.counted === '') return; const k = lineKey(l); if (!cl0[k]) cl0[k] = { t: '', c: l }; });
      Object.keys(cl0).forEach(k => { const c = cl0[k].c, kk = res.level.map(f => String(c[f] == null ? '' : c[f]).trim().toUpperCase()).join('|'); cm0[kk] = round3((cm0[kk] || 0) + Number(c.counted)); });
      const un0 = {}; (stockAt(R.asof, 'sap') || []).forEach(l => { if (cl0[lineKey(l)] || !Number(l.book)) return; const kk = res.level.map(f => String(l[f] == null ? '' : l[f]).trim().toUpperCase()).join('|'); un0[kk] = round3((un0[kk] || 0) + Number(l.book)); });
      res.list.forEach(x => { const kk = res.level.map(f => String(x.o[f] == null ? '' : x.o[f]).trim().toUpperCase()).join('|'); x.cnt = cm0[kk] == null ? null : cm0[kk];
        x.unc = x.cnt != null && un0[kk] ? un0[kk] : 0;   // Kim, 14 Dec: bins not counted that day keep their app qty
        const base = x.cnt != null ? round3(x.cnt + x.unc) : x.digital, v = round3((base || 0) - (x.sap || 0));
        x.variance = v; x.status = x.sap == null ? 'digital' : base == null ? 'sap' : v === 0 ? 'match' : 'var'; });
      res.list.sort((a, b) => (a.status === 'match') - (b.status === 'match') || Math.abs(b.variance) - Math.abs(a.variance));
      // Kim, 14 Dec: extra column Digital dd/mm = app stock today (the day the report is run), when the compare date is earlier.
      const nw0 = {}; (D.stock || []).forEach(l => { const kk = res.level.map(f => String(l[f] == null ? '' : l[f]).trim().toUpperCase()).join('|'); nw0[kk] = round3((nw0[kk] || 0) + (Number(l.book) || 0)); });
      res.list.forEach(x => { const kk = res.level.map(f => String(x.o[f] == null ? '' : x.o[f]).trim().toUpperCase()).join('|'); x.now = nw0[kk] == null ? null : nw0[kk]; }); }
    const nowCol = !!(res && R.asof && R.asof < dAgo(0));
    // Kim, 14 Dec: Bin Qty = how many bins hold the line on the compare date.
    if (res) { const bq = {}; (stockAt(R.asof, 'sap') || []).forEach(l => { if (!Number(l.book)) return; const kk = res.level.map(f => String(l[f] == null ? '' : l[f]).trim().toUpperCase()).join('|'); (bq[kk] = bq[kk] || new Set()).add(String(l.bin)); });
      res.list.forEach(x => { const kk = res.level.map(f => String(x.o[f] == null ? '' : x.o[f]).trim().toUpperCase()).join('|'); x.nb = bq[kk] ? bq[kk].size : 0; x.nbs = bq[kk] ? Array.from(bq[kk]).sort() : []; }); }
    // Kim, 16 Dec 2026: Variance Q = Difference (col M) of the quarterly physical count, sheet "Variance Q", by material.
    if (res) { const seenM = {}; res.list.forEach(x => { const m = String(x.o.material || '').trim().toUpperCase().replace(/^0+/, ''); const v = VQ.m[m];
      x.vq = v == null ? null : v; x.vqs = v == null || seenM[m] ? null : v; if (v != null) seenM[m] = 1; }); }
    let cmM = null;
    const cmOf = x => { if (!cmM) { cmM = new Map(); VR.cases.forEach(c => { if (c.Action === 'Confirmed match' && String(c['Last Seen']).slice(0, 10) === cDay && !cmM.has(c.Key)) cmM.set(c.Key, c); }); } return cmM.get(lv + ':' + String(x.key).toUpperCase()); };
    const opM = new Map(); VR.cases.forEach(c => { if (!/^resolved/i.test(c.Status) && !opM.has(c.Key)) opM.set(c.Key, c); });
    const openOf = key => opM.get(lv + ':' + key);
    const stOf = x => { const cm = cmOf(x); if (cm) return `<span class="st st-cm">✓ ${T('បានបញ្ជាក់ថាត្រូវគ្នា', 'Confirmed Match')}</span>`; if (x.status === 'match') return ''; const c = openOf(x.key); return esc(c ? lbl(VST, c.Status) : T('បើក', 'Open')); };
    const rsnOf = x => { const r = RS[x.key]; if (r && r.reason != null) return r.reason; const c = openOf(x.key); return c ? c.Reason || '' : ''; };
    const rmkOf = x => { const r = RS[x.key]; if (r && r.remark != null) return r.remark; const c = openOf(x.key); return c ? c.Remark || '' : ''; };
    const bmOk = x => (!SBIN.length || SBIN.indexOf(String(x.o.bin || '')) >= 0) && (!SMAT.length || SMAT.indexOf(String(x.o.material || '')) >= 0);
    const whOfX = x => (x.o && x.o.sloc ? (D.whSloc || {})[String(x.o.sloc).trim()] || '' : '');
    const list = res ? res.list.filter(x => pfOk(x) && bmOk(x) && (!SWH || whOfX(x) === SWH) && (!SSL || (x.o && String(x.o.sloc || '').trim() === SSL)) && (!SR || (SR === '-' ? !rsnOf(x) && x.status !== 'match' : rsnOf(x) === SR)) && (!sq || [x.o.bin, x.o.material, x.o.batch, x.o.sloc, x.desc].join(' ').toLowerCase().indexOf(sq.toLowerCase()) >= 0)) : [];
    const sopts = f => Array.from(new Set(res.list.filter(x => pfOk(x, f)).map(x => pAt(x, f[0])).filter(Boolean))).sort();
    const vars = list.filter(x => x.status !== 'match');
    if (res) lastSap = { at: R.at, variances: res.list.filter(x => x.status !== 'match').length, name: R.name };
    // Kim, 7 Dec: each chip filters the table: All / match / variances.
    const sst = F.sapSt || (F.onlyVar ? 'var' : 'all');
    const shown = res ? (sst === 'var' ? vars : sst === 'match' ? list.filter(x => x.status === 'match') : list) : [];
    const lvName = res ? res.level.map(k => FIELDS.find(f => f[0] === k)[1]).join(' + ') : '';
    const pct = x => (x.status === 'match' ? '' : x.sap ? (Math.round(x.variance / Math.abs(x.sap) * 1000) / 10) + '%' : x.digital ? '+100%' : '−100%');
    // Average variance % of the lines shown (Kim, 2 Dec), per unit: total variance ÷ total SAP.
    const pctU = () => { const v = {}, q = {}; shown.forEach(x => { const k = String(x.uom || '').toUpperCase(); v[k] = (v[k] || 0) + (Number(x.variance) || 0); q[k] = (q[k] || 0) + (Number(x.sap) || 0); });
      return Object.keys(v).sort().map(k => (q[k] ? (Math.round(v[k] / Math.abs(q[k]) * 1000) / 10) + '%' : '–')).join('<br>') || ''; };
    // Counted dd/mm (Kim, 7 Dec): what was counted on the stock date, latest count per line, summed like the row (bin / material / batch / SLoc).
    const cDay = R.asof || dAgo(0), cLast = {};
    (D.counts || []).forEach(c => { if (String(c.date || '').slice(0, 10) !== cDay || c.counted == null || c.counted === '') return; const k = lineKey(c), v = String(c.time || ''); if (!cLast[k] || v >= cLast[k].t) cLast[k] = { t: v, c: c }; });
    // Live: Stock On Hand keeps the latest count of each line (Count Date + Counted Qty).
    (D.stock || []).forEach(l => { if (String(l.countDate || '').slice(0, 10) !== cDay || l.counted == null || l.counted === '') return; const k = lineKey(l); if (!cLast[k]) cLast[k] = { t: '', c: l }; });
    const cMap = {};
    if (res) Object.keys(cLast).forEach(k => { const c = cLast[k].c, kk = res.level.map(f => String(c[f] == null ? '' : c[f]).trim().toUpperCase()).join('|'); cMap[kk] = SC.round3((cMap[kk] || 0) + Number(c.counted)); });
    shown.forEach(x => { const kk = res.level.map(f => String(x.o[f] == null ? '' : x.o[f]).trim().toUpperCase()).join('|'); x.cnt = cMap[kk] == null ? null : cMap[kk]; });
    const sumU = f => { const u = {}; shown.forEach(x => { if (x[f] == null) return; const k = String(x.uom || '').toUpperCase(); u[k] = (u[k] || 0) + Number(x[f]); });
      return Object.keys(u).sort().map(k => `${f === 'variance' && u[k] > 0 ? '+' : ''}${fmtQty(round3(u[k]))} ${esc(k)}`).join('<br>') || '0'; };
    const seen = x => { const c = openOf(x.key); return !c ? (x.status === 'match' ? '' : T('ថ្មី', 'New')) : `<span class="st ${Number(c.Times) >= 3 ? 'st-sap' : 'st-var'}">${esc(c.Times)}× · ${esc(String(c['First Seen']).slice(5, 10))}</span>`; };
    // Option A (Kim, 27 Nov: "this consumes a lot of space"): once a file is read, file + mapping + actions sit in ONE bar and the
    // numbers become chips; the column mapping hides behind ⚙ and opens by itself only when a needed column is missing.
    const mapTxt = FIELDS.filter(f => R.map[f[0]] >= 0).map(f => esc(R.headers[R.map[f[0]]])).join(' · ');
    const mapGrid = () => `<div class="mapgrid">${FIELDS.map(f => `<label>${f[1]}${f[3] ? ' *' : ''}<select data-map="${f[0]}"${f[3] && R.map[f[0]] < 0 ? ' class="need"' : ''}><option value="-1">—</option>${R.headers.map((h, i) => `<option value="${i}"${R.map[f[0]] === i ? ' selected' : ''}>${esc(h)}</option>`).join('')}</select></label>`).join('')}</div>`;
    const actChips = res ? PF.map((f, k) => (SFV[f[0]] ? `<button type="button" class="mbchip on" data-sfx="${k}">${T(f[1], f[2])}: ${esc(SFV[f[0]])} ✕</button>` : '')).join('')
      + (SBIN.length ? `<button type="button" class="mbchip on" data-sfx="b">${T('ទីតាំង', 'Bin')}: ${esc(SBIN.length > 2 ? SBIN.length + ' ' + T('ទីតាំង', 'bins') : SBIN.join(', '))} ✕</button>` : '')
      + (SMAT.length ? `<button type="button" class="mbchip on" data-sfx="m">${T('សម្ភារៈ', 'Material')}: ${esc(SMAT.length > 2 ? SMAT.length + ' ' + T('សម្ភារៈ', 'materials') : SMAT.join(', '))} ✕</button>` : '')
      + (SR && SR !== '-' ? `<button type="button" class="mbchip on" data-sfx="r">${T('មូលហេតុ', 'Reason')}: ${esc(SR)} ✕</button>` : '')
      + (sq ? `<button type="button" class="mbchip on" data-sfx="q">🔍 ${esc(sq)} ✕</button>` : '') : '';
    // Kim, 14 Dec: with a result on screen, no Setup chip, file line or columns chip; the date bar sits in the head row next to Clear all.
    view((res && AC.mode !== 'auto' ? '' : sapTabs()) + (!res ? `
      <h2 class="ptitle">${T('នាំចូល SAP និងផ្ទៀងផ្ទាត់', 'Count vs SAP')}</h2>
      <section class="card">
        <div class="fbar">${DEMO ? `<label class="btn sm file">⬆ ${T('ជ្រើសឯកសារ Excel ឬ CSV ពី SAP', 'Choose SAP Excel or CSV file')}<input type="file" id="sapFile" accept=".csv,.txt,.xlsx,.xlsm,.xls,text/csv" hidden></label>` : ''}
          ${DEMO ? `<button type="button" class="btn ghost sm" data-sample="mb52">${T('គំរូ MB52', 'Sample MB52')}</button>
          <button type="button" class="btn ghost sm" data-sample="ewm">${T('គំរូ EWM (មានទីតាំង)', 'Sample EWM (with bins)')}</button>` : ''}</div>${DEMO ? '' : `<div class="sapuprow">${upBtn()}</div>${inboxNote(['mb52', 'ewm'], 1)}`}${sapPick()}
        ${DEMO ? `<details class="paste"><summary>${T('ឬបិទភ្ជាប់ពី Excel', 'or paste from Excel')}</summary><textarea id="sapPaste" rows="4" placeholder="Material&#9;Batch&#9;Storage Location&#9;Unrestricted"></textarea>
          <button type="button" class="btn ghost sm" id="usePaste">${T('ប្រើទិន្នន័យនេះ', 'Use this data')}</button></details>` : ''}
        ${R.error ? `<p class="bad">⚠️ ${esc(R.error)}</p>` : ''}
        ${R.rows.length ? `<p class="muted">📄 <b>${esc(R.name)}</b> · ${R.rows.length} ${T('ជួរ', 'rows')} · ${T('នាំចូលនៅ', 'snapshot')} ${esc(R.at)}${res && res.bad ? ` · <span class="bad">${res.bad} ${T('ជួរមិនអាចអាន', 'rows skipped (no material or quantity)')}</span>` : ''}</p>
          <div class="mapgrid">${FIELDS.map(f => `<label>${f[1]}${f[3] ? ' *' : ''}<select data-map="${f[0]}"${f[3] && R.map[f[0]] < 0 ? ' class="need"' : ''}><option value="-1">—</option>${R.headers.map((h, i) => `<option value="${i}"${R.map[f[0]] === i ? ' selected' : ''}>${esc(h)}</option>`).join('')}</select></label>`).join('')}</div>`
        : DEMO ? `<p class="muted">${T('នាំចេញ MB52 ឬ EWM ពី SAP ជា Excel ឬ CSV រួចជ្រើសឯកសារនៅទីនេះ (Excel អានសន្លឹកទីមួយ)។ ', 'Export MB52 or EWM stock from SAP to Excel or CSV, then choose the file here (Excel: the first sheet is read) or paste the rows.')}</p>`
        : `<p class="muted">${T('ជ្រើសថ្ងៃស្តុក រួចចុច ប្រៀបធៀប។ អ្នកគ្រប់គ្នាប្រើឯកសារដូចគ្នាពី SAP Inbox។', 'Pick a stock date and press Compare. Everyone uses the same files from the SAP Inbox.')}</p>`}
      </section>
      ${!R.rows.length && !DEMO ? `<button type="button" class="btn ghost" id="popOpen">🔎 ${T('ជ្រើសរើស', 'Choose filters')}</button>` : ''}${pop ? popHtml() : ''}
` : `
      <div class="fb-wrap sapf sapA">${FB.head('sapf', `<span class="sapbar">${DEMO ? `<label class="fb-btn fb-pri file">⬆ ${T('ជ្រើសឯកសារ SAP', 'Choose SAP file')}<input type="file" id="sapFile" accept=".csv,.txt,.xlsx,.xlsm,.xls,text/csv" hidden></label>` : ''}
          ${DEMO ? `<button type="button" class="fb-btn" data-sample="mb52">MB52</button><button type="button" class="fb-btn" data-sample="ewm">EWM</button>` : ''}
          ${DEMO ? '' : `<button type="button" class="fb-btn" id="popAgain">🔎 ${T('ជ្រើសរើស', 'Selection')}</button>`}${sapPick(1)}${upBtn().replace('fb-btn sapupb', 'fb-btn sapupb sapmv')}${blBtn()}<button type="button" class="sapaddf" data-fbtog="sapf">＋ ${T('តម្រង', 'Filter')}</button></span>`,
        // Kim, 14 Dec (mockup https://claude.ai/artifact/Mny9Lf6Vw7f5P3JPtQMrN3, A + style 3 soft glass): one row of controls, status switch, numbers in a thin line.
        `<button type="button" class="fb-btn cmbtn" id="cmBtn"${CMT.size ? '' : ' disabled'}>✓ ${T('បញ្ជាក់ថាត្រូវគ្នា', 'Confirm match')} (<span id="cmN">${CMT.size}</span>)</button><button type="button" class="fb-btn" id="varSave">💾 ${T('រក្សាទុកខុសគ្នា', 'Save variance')}</button>`
        + (can('export') ? `<button type="button" class="fb-btn" id="exp">${FB.xl} Excel</button>` : '') + `<button type="button" class="fb-btn" id="sapPdf">📄 ${T('PDF ប្រចាំថ្ងៃ', 'Daily PDF')}</button><button type="button" class="fb-btn sapico" data-tcopen title="${esc(T('ជួរឈរ', 'Columns'))}" aria-label="${esc(T('ជួរឈរ', 'Columns'))}">⚙️</button>`,
        () => { PF.forEach(f => { SFV[f[0]] = ''; }); sq = ''; SR = ''; SBIN = []; SMAT = []; SWH = ''; SSL = ''; sap(); })}
      ${R.showMap || R.error ? `<section class="card sapmap">${R.error ? `<p class="bad">⚠️ ${esc(R.error)}</p>` : ''}${mapGrid()}
        ${DEMO ? `<details class="paste"><summary>${T('ឬបិទភ្ជាប់ពី Excel', 'or paste from Excel')}</summary><textarea id="sapPaste" rows="4" placeholder="Material&#9;Batch&#9;Storage Location&#9;Unrestricted"></textarea>
          <button type="button" class="btn ghost sm" id="usePaste">${T('ប្រើទិន្នន័យនេះ', 'Use this data')}</button></details>` : ''}</section>` : ''}
      <div class="saprow2">${actChips}</div>
      <div class="mbchips sapchips sapkpi"><button type="button" class="sapk${sst === 'all' ? ' on' : ''}" data-sst="all"><b>${list.length}</b> ${T('ប្រៀបធៀប', 'compared')}</button><button type="button" class="sapk${sst === 'match' ? ' on' : ''}" data-sst="match"><b class="in">${list.length - vars.length}</b> ${T('ត្រូវគ្នា', 'match')}</button><button type="button" class="sapk${sst === 'var' ? ' on' : ''}" data-sst="var"><b class="out">${vars.length}</b> ${T('ខុសគ្នា', 'variances')}</button>
        <button type="button" class="mbchip warn${SR === '-' ? ' on' : ''}" data-sc="rsn"><b>${vars.filter(x => rsnOf(x)).length} / ${vars.length}</b> ${T('មានមូលហេតុ', 'reason')}</button>
        <button type="button" class="mbchip" disabled><b>${list.length ? Math.round((list.length - vars.length) / list.length * 100) : 0}%</b> ${T('អត្រាត្រូវគ្នា', 'match rate')}</button>
        ${(() => { const q = list.reduce((a, x) => a + Math.abs(Number(x.sap) || 0), 0), v = list.reduce((a, x) => a + (Number(x.variance) || 0), 0), d = q ? Math.round(v / q * 1000) / 10 : 0;
          return `<button type="button" class="mbchip${d ? ' out' : ''}" disabled title="${esc(T('ខុសគ្នាសរុប ÷ SAP សរុប', 'Total variance ÷ total SAP'))}"><b>${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}%</b> ${T('ខុសគ្នា %', 'Different %')}</button>`; })()}
        <label class="muted sapby">${T('ប្រៀបធៀបតាម', 'Compare by')} <select id="sapBy">${[['all', T('ទាំងអស់', 'All') + ' (' + ['bin', 'material', 'batch', 'sloc'].filter(k => R.map[k] >= 0).map(k => FIELDS.find(f => f[0] === k)[1]).join(' + ') + ')'], ['mat', 'Material'], ['matb', 'Material + Batch'], ['binm', 'Bin + Material']]
          .filter(o => o[0] === 'all' || SBY[o[0]].every(k => R.map[k] >= 0)).map(o => `<option value="${o[0]}"${o[0] === R.by ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
        <label class="muted sapby"${odK ? ' hidden' : ''}>📅 ${odK ? T('ថ្ងៃប្រៀបធៀប', 'Compare date') : T('ស្តុកកម្មវិធីនៅថ្ងៃ', 'App stock as of')} ${odK
          // Kim, 3 Dec ("why two dates?"): with OneDrive files there is ONE box, the list of MB52 / EWM dates; it sets both sides.
          ? `<select id="sapDay" class="mbpast" title="${esc(T('ស្តុកកម្មវិធី និងឯកសារ SAP នៃថ្ងៃដូចគ្នា', 'App stock and the SAP file of the same day'))}">${odDays(odK).map(x => `<option value="${esc(x.date)}"${x.date === R.fdate ? ' selected' : ''}>${esc(dmy(x.date))}${x.date === dAgo(0) ? ' · ' + T('ថ្ងៃនេះ', 'today') : ''}</option>`).join('')}</select>`
          : `<input type="date" id="sapAsOf" value="${esc(R.asof || '')}" max="${dAgo(0)}" title="${esc(T('ប្រៀបធៀបជាមួយ MB5B នៃថ្ងៃនោះ', 'Compare with MB5B of that date'))}">`}</label>${R.asof && stockAt(R.asof, 'sap') === null ? `<span class="muted">${T('កំពុងផ្ទុក…', 'loading…')}</span>` : ''}${R.asof && AS.short && !DEMO ? `<span class="bad">⚠️ ${T('ចលនាចាស់ៗមិនទាន់ផ្ទុក', 'older movements not loaded (re-paste Stock.gs)')}</span>` : ''}${''}<span class="sapsp"></span>${FB.search('sq', T('ស្វែងរក ទីតាំង សម្ភារៈ Batch', 'Search bin, material, batch'), sq)}</div>
      ${FB.panel('sapf', (res && res.level.indexOf('bin') >= 0 ? msel('sfBin', T('ទីតាំង', 'Bin'), Array.from(new Set(res.list.map(x => String(x.o.bin || '')).filter(Boolean))).sort().map(v => [v, v]), SBIN)
          : '') + (res ? msel('sfMat', T('សម្ភារៈ', 'Material'), (() => { const m = {}; res.list.forEach(x => { const k = String(x.o.material || ''); if (k && !m[k]) m[k] = x.desc || ''; }); return Object.keys(m).sort().map(k => [k, k + (m[k] ? ' · ' + m[k] : '')]); })(), SMAT) : '')
        + (PT.head ? PF.map((f, k) => (f[0] === 'Grade' || f[0] === 'ABC Class') ? '' : FB.field(T(f[1], f[2]), `<select id="sf${k}"><option value="">${T('ទាំងអស់', 'All')}</option>${sopts(f).map(v => `<option value="${esc(v)}"${v === SFV[f[0]] ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`)).join('')
        : `<p class="muted">${PT.err ? T('តម្រងផលិតផល សម្រាប់អ្នកគ្រប់គ្រង និងប្រធានក្រុម', 'Product filters are for admins and supervisors') : T('កំពុងផ្ទុក…', 'Loading…')}</p>`)
        + (res ? FB.field(T('ឃ្លាំង', 'Warehouse'), `<select id="sfWh"><option value="">${T('ទាំងអស់', 'All')}</option>${Array.from(new Set(Object.values(D.whSloc || {}).filter(Boolean))).sort().map(v => `<option value="${esc(v)}"${v === SWH ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`) : '')
        + (res ? FB.field('SLoc', `<select id="sfSl"><option value="">${T('ទាំងអស់', 'All')}</option>${Array.from(new Set(res.list.map(x => String((x.o && x.o.sloc) || '').trim()).filter(Boolean))).sort().map(v => `<option value="${esc(v)}"${v === SSL ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`) : '')
        + FB.field(T('មូលហេតុ', 'Reason'), `<select id="sfr"><option value="">${T('ទាំងអស់', 'All')}</option><option value="-"${SR === '-' ? ' selected' : ''}>${T('មិនទាន់មានមូលហេតុ', 'No reason yet')}</option>${rsnOpts(SR)}</select>`))}</div>
      ${inboxNote(['mb52', 'ewm'], 1)}${odMiss ? `<section class="card odmiss"><b>📂 ${T('គ្មានឯកសារ ' + OD_L[odK] + ' សម្រាប់ថ្ងៃ ', 'There is no ' + OD_L[odK] + ' file for ')}${esc(dmy(cmpDay))} ${T('ក្នុង OneDrive។', 'in OneDrive.')}</b><br><span class="muted">${T('មិនបានប្រៀបធៀបទេ ដើម្បីកុំឲ្យស្តុកកម្មវិធីថ្ងៃមួយ ប្រៀបនឹង SAP ថ្ងៃផ្សេង។', 'Nothing is compared, so app stock of one day is never set against SAP of another day.')}${cmpDay < '2026-11-13' ? ' ' + T('មុនថ្ងៃ 13-11-2026 កម្មវិធីមិនទាន់មានស្តុក។', 'Before 13-11-2026 the app had no stock yet.') : ''}</span>
        ${odNear(odK, cmpDay) ? `<button type="button" class="btn sm" id="odNear">${T('ប្រើ', 'Use')} ${esc(dmy(odNear(odK, cmpDay)))} (${T('ជិតបំផុត', 'nearest')})</button>` : ''}</section>` : ''}
      ${moreNote(shown.length)}<section class="screp"${odMiss ? ' hidden' : ''}><table class="rep" data-tcv="14dec"><thead><tr><th data-nosort><input type="checkbox" id="cmAll" title="${esc(T('ជ្រើសជួរត្រូវគ្នាទាំងអស់', 'Tick all Match lines'))}"></th>${res.level.map(k => `<th>${FIELDS.find(f => f[0] === k)[1]}</th>`).join('')}<th>${T('បរិយាយ', 'Description')}</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('កាតស្តុក', 'Digital')}<small class="thd">${(R.asof || dAgo(0)).slice(8, 10) + '/' + (R.asof || dAgo(0)).slice(5, 7)}</small></th>${nowCol ? `<th>${T('កាតស្តុក', 'Digital')}<small class="thd">${dAgo(0).slice(8, 10) + '/' + dAgo(0).slice(5, 7)} (${T('ថ្ងៃនេះ', 'today')})</small></th>` : ''}<th>SAP<small class="thd">${R.fdate ? R.fdate.slice(8, 10) + '/' + R.fdate.slice(5, 7) : ''}</small></th><th title="${esc(T('រាប់បាន − SAP (មិនបានរាប់ = កាតស្តុក − SAP)', 'Counted − SAP (not counted = Digital − SAP)'))}">${T('ខុសគ្នា', 'Variance')}<small class="thd">${T('រាប់ − SAP', 'Counted − SAP')}</small></th><th>${T('រាប់បាន', 'Counted')}<small class="thd">${cDay.slice(8, 10) + '/' + cDay.slice(5, 7)}</small></th><th class="num">%</th><th class="num" title="${esc(T('ខុសគ្នា ពីការរាប់ស្តុកប្រចាំត្រីមាស (Variance Q ជួរឈរ M)', 'Difference from the quarterly physical count (sheet Variance Q, column M)'))}">Variance Q<small class="thd">${esc(VQ.q || '')}</small></th><th>UoM</th><th>${T('លទ្ធផល', 'Result')}</th><th>${T('ស្ថានភាព', 'Status')}</th><th>${T('មូលហេតុ', 'Reason')}</th><th>${T('កំណត់សម្គាល់', 'Remark')}</th><th>${T('ធ្លាប់ឃើញ', 'Seen before')}</th></tr></thead><tbody>
        ${shown.slice(0, SHOW_MAX).map((x, xi) => `<tr class="go${CMT.has(x.key) ? ' cmsel' : ''}" data-sx="${xi}"><td class="cmtd">${x.status !== 'match' ? '<input type="checkbox" disabled>' : cmOf(x) ? (isAdm() ? `<button type="button" class="cmundo" data-cmu="${esc(cmOf(x)['Case ID'])}" title="${esc(T('ដកការបញ្ជាក់', 'Undo confirm'))}">✓</button>` : '✓') : `<input type="checkbox" data-cmk="${esc(x.key)}"${CMT.has(x.key) ? ' checked' : ''}>`}</td>${res.level.map(k => `<td>${esc(String(x.o[k] == null ? '' : x.o[k]))}</td>`).join('')}<td>${esc(x.desc)}</td><td title="${esc((x.nbs || []).join(', '))}">${x.nbs && x.nbs.length ? esc(x.nbs[0]) + (x.nbs.length > 1 ? ` <span class="muted">+${x.nbs.length - 1}</span>` : '') : ''}</td><td class="num">${x.digital == null ? '—' : fmtQty(x.digital)}</td>${nowCol ? `<td class="num">${x.now == null ? '—' : fmtQty(x.now)}</td>` : ''}<td class="num">${x.sap == null ? '—' : fmtQty(x.sap)}</td>
          <td class="num ${x.variance < 0 ? 'out' : x.variance > 0 ? 'in' : ''}"><b>${x.variance > 0 ? '+' : ''}${fmtQty(x.variance)}</b></td><td class="num">${x.cnt == null ? '' : fmtQty(x.cnt)}${x.unc ? `<small class="thd" title="${esc(T('ទីតាំងមិនបានរាប់ ប្រើស្តុកកម្មវិធី', 'bins not counted use app stock'))}">+${fmtQty(x.unc)} ${T('មិនបានរាប់', 'not counted')}</small>` : ''}</td><td class="num">${pct(x)}</td><td class="num ${x.vq < 0 ? 'out' : x.vq > 0 ? 'in' : ''}">${x.vq == null ? '' : (x.vq > 0 ? '+' : '') + fmtQty(x.vq)}</td><td>${esc(x.uom)}</td><td><span class="st st-${x.status}">${T(SL[x.status][0], SL[x.status][1])}</span></td>
          <td>${stOf(x)}</td>${x.status === 'match' ? `<td></td><td class="cmrmk">${cmOf(x) ? esc(cmOf(x).Remark || '') : ''}</td><td></td>` : `<td><select class="cell${rsnOf(x) ? '' : ' need'}" data-rsn="${esc(x.key)}"><option value="">${T('ជ្រើសមូលហេតុ', 'Choose reason')}</option>${rsnOpts(rsnOf(x))}</select></td>
          <td><input class="cell" data-rmk="${esc(x.key)}" value="${esc(rmkOf(x))}" placeholder="${T('កំណត់សម្គាល់…', 'Remark…')}"></td><td>${seen(x)}</td>`}</tr>`).join('')
          || `<tr><td class="muted" colspan="${res.level.length + 14}">${T('គ្មានជួរខុសគ្នា 🎉', 'No variances 🎉')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th></th><th>${T('សរុប', 'Subtotal')} (${shown.length})</th>${'<th></th>'.repeat(res.level.length)}<th></th><th class="num mono">${sumU('digital')}</th>${nowCol ? `<th class="num mono">${sumU('now')}</th>` : ''}<th class="num mono">${sumU('sap')}</th><th class="num mono">${sumU('variance')}</th><th class="num mono">${shown.some(x => x.cnt != null) ? sumU('cnt') : ''}</th><th class="num mono" title="${esc(T('ខុសគ្នាសរុប ÷ SAP សរុប នៃជួរដែលបង្ហាញ', 'Total variance ÷ total SAP of the lines shown'))}">${pctU()}</th><th class="num mono">${shown.some(x => x.vq != null) ? sumU('vqs') : ''}</th>${'<th></th>'.repeat(6)}</tr></tfoot></table></section>
      <p class="muted">${T('ខុសគ្នា = រាប់បាន − SAP។ ទីតាំងមិនបានរាប់ ប្រើស្តុកកម្មវិធី។ ទិន្នន័យ SAP មិនដែលសរសេរជាន់លើស្តុកក្នុងកាតស្តុកទេ។ ជួរខុសគ្នាត្រូវពិនិត្យដោយការរាប់។', 'Variance = Counted − SAP. Bins not counted that day use their app stock. SAP figures never overwrite the digital balance. A variance is checked with a count.')}</p>`));
    sapTabsBind();
    // Excel files too (Kim, 20 Nov): .xlsx / .xls read from the FIRST sheet, turned into CSV for the same import.
    if ($('#sapFile')) $('#sapFile').onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
      if (/\.(xlsx|xlsm|xls)$/i.test(f.name)) {
        rd.onload = () => xlsxLib().then(X => { const wb = X.read(new Uint8Array(rd.result), { type: 'array' }); const sh = wb.Sheets[wb.SheetNames[0]];
          loadSap(f.name + ' · ' + wb.SheetNames[0], X.utils.sheet_to_csv(sh, { blankrows: false })); }, () => toast(T('មិនអាចអាន Excel បានទេ', 'Could not read the Excel file')));
        rd.readAsArrayBuffer(f);
      } else { rd.onload = () => loadSap(f.name, String(rd.result)); rd.readAsText(f); } };
    const sapUse = x => { R.asof = x.date && x.date < dAgo(0) ? x.date : ''; R.kind = x.kind; R.od = true; loadSap(x.name + (x.date ? ' · ' + T('ស្តុកថ្ងៃ', 'stock of') + ' ' + x.date : ''), x.text, x.date); }, sapRedraw = () => { if (S.view === 'sap') sap(); };
    $$('[data-od]').forEach(b => { b.onclick = () => odLoad(b.dataset.od, sapUse, sapRedraw); });
    // Stock date (Kim, 5 Dec mockup): pick a day or a Quick button, Compare takes that day's MB52 / EWM from Report Source Data.
    const sapGoTo = d => { if (!d || DEMO) return; R.want = d; R.miss = '';
      // Always the server's current list (Kim, 7 Dec): a file put in the SAP Inbox after the page opened, or a newer file
      // for the same day, must be used, never the list or file this browser kept from before.
      const kOf = () => ['mb52', 'ewm'].find(x => odDays(x).some(f => f.date === d));
      odInfo().catch(() => OD.info).then(() => { const k = kOf();
        if (k) return odLoad(k, sapUse, sapRedraw, d);
        R.miss = d; sapRedraw(); }, e => { OD.err = errText(e); sapRedraw(); }); };
    popWire(sapGoTo);
    if ($('#popOpen')) $('#popOpen').onclick = () => { POP.open = true; R.miss = ''; sap(); };
    if ($('#popAgain')) $('#popAgain').onclick = () => { POP.open = true; POP.date = R.asof || R.fdate || POP.date; R.rows = []; R.want = ''; R.miss = ''; sap(); };
    if ($('#sapGo')) $('#sapGo').onclick = () => sapGoTo($('#sapD').value);
    if ($('#sapD')) $('#sapD').onchange = e => { R.want = e.target.value; };
    $$('[data-sapq]').forEach(b => { b.onclick = () => { const q = b.dataset.sapq, cur = $('#sapD').value || dAgo(1); sapGoTo(q === 'today' ? dAgo(0) : q === 'yest' ? dAgo(1) : shiftDay(cur, q === 'prev' ? -1 : 1)); }; });
    if ($('#sapQ')) $('#sapQ').onchange = e => { const q = e.target.value; if (q) sapGoTo(q === 'today' ? dAgo(0) : dAgo(1)); };
    if ($('#sapNear')) $('#sapNear').onclick = () => sapGoTo($('#sapNear').dataset.d);
    if ($('#sapPdf')) $('#sapPdf').onclick = () => sapPdf(res, shown, { lv: lv, rsnOf: rsnOf, rmkOf: rmkOf, lvName: lvName });
    $$('[data-sample]').forEach(b => { b.onclick = () => loadSap(b.dataset.sample === 'mb52' ? 'MB52_sample.csv' : 'EWM_stock_sample.csv', toCsv(SAMPLE[b.dataset.sample]())); });
    if ($('#mapTog')) $('#mapTog').onclick = () => { R.showMap = !R.showMap; sap(); };
    $$('[data-sst]').forEach(b => { b.onclick = () => { F.sapSt = b.dataset.sst; F.onlyVar = F.sapSt === 'var'; sap(); }; });
    $$('[data-sc]').forEach(b => { b.onclick = () => { SR = SR === '-' ? '' : '-'; sap(); }; });
    $$('[data-sfx]').forEach(b => { b.onclick = () => { const k = b.dataset.sfx; if (k === 'r') SR = ''; else if (k === 'q') sq = ''; else if (k === 'b') SBIN = []; else if (k === 'm') SMAT = []; else SFV[PF[k][0]] = ''; sap(); }; });
    if ($('#usePaste')) $('#usePaste').onclick = () => { const t = $('#sapPaste').value; if (t.trim()) loadSap(T('ទិន្នន័យបិទភ្ជាប់', 'Pasted data'), t); };
    $$('[data-map]').forEach(s => { s.onchange = () => { R.map[s.dataset.map] = Number(s.value); sap(); }; });
    if ($('#onlyVar')) $('#onlyVar').onchange = e => { F.onlyVar = e.target.checked; F.sapSt = F.onlyVar ? 'var' : 'all'; sap(); };
    PF.forEach((f, k) => { if ($('#sf' + k)) $('#sf' + k).onchange = e => { SFV[f[0]] = e.target.value; sap(); }; });
    if ($('#sfWh')) $('#sfWh').onchange = e => { SWH = e.target.value; sap(); };
    if ($('#sfSl')) $('#sfSl').onchange = e => { SSL = e.target.value; sap(); };
    if ($('#sq')) keep('#sq', v => { sq = v; sap(); });
    if (res) setTimeout(fitRep, 0);
    if ($('#sfr')) $('#sfr').onchange = e => { SR = e.target.value; sap(); };
    if ($('#sfBin')) mselWire('sfBin', v => { SBIN = v; sap(); });
    if ($('#sapAsOf')) $('#sapAsOf').onchange = e => { R.asof = e.target.value >= dAgo(0) ? '' : e.target.value;
      const d = R.asof || dAgo(0); if (odK && odDays(odK).some(x => x.date === d)) return odLoad(odK, sapUse, sapRedraw, d); sap(); };
    if ($('#sapDay')) $('#sapDay').onchange = e => { if (e.target.value) odLoad(odK, sapUse, sapRedraw, e.target.value); };
    if ($('#odNear')) $('#odNear').onclick = () => odLoad(odK, sapUse, sapRedraw, odNear(odK, cmpDay));
    if ($('#sapBy')) $('#sapBy').onchange = e => { R.by = e.target.value; try { localStorage.setItem('sc_sap_by', R.by); } catch (x) { /* private window */ } SBIN = []; sap(); };
    if ($('#sfMat')) mselWire('sfMat', v => { SMAT = v; sap(); });
    // Kim, 14 Dec: tap a row = the bins behind it on the compare date (same columns as the Stock list by-bin view).
    $$('tr.go[data-sx]').forEach(tr => { tr.onclick = e => { if (e.target.closest('select,input,button,textarea,a')) return; sapBins(shown[Number(tr.dataset.sx)], cmpDay); }; });
    $$('[data-rsn]').forEach(el => { el.onchange = () => { (RS[el.dataset.rsn] = RS[el.dataset.rsn] || {}).reason = el.value; el.classList.toggle('need', !el.value); }; });
    $$('[data-rmk]').forEach(el => { el.onchange = () => { (RS[el.dataset.rmk] = RS[el.dataset.rmk] || {}).remark = el.value; }; });
    if ($('#varSave')) $('#varSave').onclick = () => saveVariance(res, lv);
    // Confirm match: tick Match lines → Variance Log row (Resolved, Action "Confirmed match", Last Seen = compare date, remark with the numbers).
    const cmSync = () => { const b = $('#cmBtn'), n = $('#cmN'); if (n) n.textContent = CMT.size; if (b) b.disabled = !CMT.size; };
    $$('[data-cmk]').forEach(el => { el.onclick = e => e.stopPropagation(); el.onchange = () => { if (el.checked) CMT.add(el.dataset.cmk); else CMT.delete(el.dataset.cmk); el.closest('tr').classList.toggle('cmsel', el.checked); cmSync(); }; });
    if ($('#cmAll')) $('#cmAll').onchange = e => { $$('[data-cmk]').forEach(el => { el.checked = e.target.checked; if (el.checked) CMT.add(el.dataset.cmk); else CMT.delete(el.dataset.cmk); el.closest('tr').classList.toggle('cmsel', el.checked); }); cmSync(); };
    $$('[data-cmu]').forEach(el => { el.onclick = async e => { e.stopPropagation(); if (!window.confirm(T('ដកការបញ្ជាក់ថាត្រូវគ្នា?', 'Undo this confirmed match?'))) return;
      const id = el.dataset.cmu; try { if (!DEMO) await SC.api('matchUndo', { id: id }); VR.cases = VR.cases.filter(c => c['Case ID'] !== id); if (DEMO) D.vlog.cases = D.vlog.cases.filter(c => c['Case ID'] !== id); VR.at = 0; } catch (er) { toast(errText(er)); } if (S.view === 'sap') sap(); }; });
    if ($('#cmBtn')) $('#cmBtn').onclick = async () => {
      const pick = shown.filter(x => CMT.has(x.key) && x.status === 'match' && !cmOf(x)); if (!pick.length) return;
      const p = { level: lv, day: cDay, file: R.name || '', rows: pick.map(x => ({ key: x.key, bin: x.o.bin || '', material: x.o.material, batch: x.o.batch || '', sloc: x.o.sloc || '', desc: x.desc, uom: x.uom,
        digital: x.digital, sap: x.sap, counted: x.cnt == null ? null : x.cnt, unc: x.unc || 0 })) };
      const b = $('#cmBtn'); b.disabled = true; b.textContent = T('កំពុងរក្សាទុក…', 'Saving…');
      try { const r = DEMO ? demoMatchConfirm(p) : await SC.api('matchConfirm', p); (r.cases || []).forEach(c => { if (!VR.cases.some(z => z['Case ID'] === c['Case ID'])) VR.cases.push(c); });
        CMT.clear(); toast(T('បានបញ្ជាក់ ' + (r.cases || []).length + ' ជួរ', 'Confirmed ' + (r.cases || []).length + ' line(s)')); VR.at = 0; }
      catch (e) { toast(errText(e)); }
      if (S.view === 'sap') sap(); };
    if ($('#exp')) $('#exp').onclick = () => download('sap-reconciliation.csv', [res.level.map(k => FIELDS.find(f => f[0] === k)[1]).concat(['Description', 'Bins', 'Digital ' + (R.asof || dAgo(0)), ...(nowCol ? ['Digital ' + dAgo(0)] : []), 'SAP' + (R.fdate ? ' ' + R.fdate : ''), 'Variance', 'UoM', 'Result', 'Reason', 'Remark', 'SAP file', 'Snapshot'])]
      .concat(shown.map(x => res.level.map(k => x.o[k]).concat([x.desc, (x.nbs || []).join(', '), x.digital, ...(nowCol ? [x.now] : []), x.sap, x.variance, x.uom, SL[x.status][1], rsnOf(x), rmkOf(x), R.name, R.at]))));
  }

  // ------------------------------------------------------------------ roles
  function roles() {
    wide();
    view(`
      <h2 class="ptitle">${T('តួនាទី និងសិទ្ធិ', 'Roles and rights')}</h2>
      <section class="card scroll"><table class="lines hist" data-nosort><tr><th>${T('សិទ្ធិ', 'Right')}</th>${ROLES.map(r => `<th class="ctr${r.id === roleId ? ' me' : ''}">${T(r.km, r.en)}</th>`).join('')}</tr>
        ${RIGHTS.map(x => `<tr><td>${T(x[1], x[2])}</td>${ROLES.map(r => `<td class="ctr${r.id === roleId ? ' me' : ''}">${has(r, x[0]) ? '✅' : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('')}</table></section>
      <p class="muted">${T('ក្នុងកម្មវិធីពិត តួនាទីរបស់អ្នកប្រើនីមួយៗ កំណត់ក្នុង 👥 អ្នកប្រើ › 🔐 ម៉ឺនុយ (បញ្ជីអ្នកប្រើតែមួយ) ហើយម៉ាស៊ីនមេពិនិត្យសិទ្ធិគ្រប់ប្រតិបត្តិការ។ ប្តូរតួនាទីនៅខាងលើ ដើម្បីមើលអ្វីដែលតួនាទីនីមួយៗឃើញ។',
        'In the live app each user gets a role in 👥 Users › 🔐 Menus (the one user list), and the server checks the right on every posting. Change the role at the top to see what each role sees.')}</p>`);
  }

  // ------------------------------------------------------------------ product (Kim, 20 Nov): the Product Master, all columns, 8 filters
  const PT = { head: null, rows: [], at: 0, busy: false, err: '' };
  const PF = [['Material Group L1', 'ក្រុម L1', 'Material Group L1'], ['Material Group L2', 'ក្រុម L2', 'Material Group L2'], ['Material Group L3', 'ក្រុម L3', 'Material Group L3'],
    ['Material Group L4', 'ក្រុម L4', 'Material Group L4'], ['Size', 'ទំហំ', 'Size'], ['Grade', 'Grade', 'Grade'], ['Brand', 'ម៉ាក', 'Brand'], ['ABC Class', 'ថ្នាក់', 'Class']];
  const SFV = {}; let sq = '', SR = '', SBIN = [], SMAT = [], SWH = '', SSL = '';   // SWH = warehouse of the SAP check (Kim, 24 Dec: from the SLoc → WH Group map)   // Bin + Material multi-pick (Kim, 28 Nov)
  function loadProducts() {
    if (PT.busy || (PT.head && Date.now() - PT.at < 600000)) return;
    if (DEMO) {
      const g = p => (/Debar/i.test(p.desc) ? ['FG Trading', 'Trading', 'TR-Debar', 'Deformed Bar'] : ['Finished Goods', 'Structural', 'FG-PIPE', 'Pipe']);
      PT.head = ['Material', 'Description', 'Material Group L1', 'Material Group L2', 'Material Group L3', 'Material Group L4', 'ABC Class', 'Size', 'Grade', 'Brand', 'UoM', 'PC/Bundle', 'Kg/PC', 'Source'];
      PT.rows = (S.products || []).map(p => [p.material, p.desc].concat(g(p), ['A', (String(p.desc).match(/\d+mm/) || [''])[0], (String(p.desc).match(/SD\d+/) || [''])[0], /HOA PHAT/.test(p.desc) ? 'HOA PHAT' : 'ISI', p.uom, String(p.ppb), String(p.kg), 'Demo']));
      PT.at = Date.now(); return;
    }
    if (!PT.head) { const c = SC.cget('products', {}); if (c) { PT.head = c.head || []; PT.rows = c.rows || []; } }
    PT.busy = true; PT.err = '';
    SC.api('products', {}).then(r => { PT.head = r.head || []; PT.rows = r.rows || []; PT.at = Date.now(); }, e => { PT.err = String(e && e.message || e); })
      .then(() => { PT.busy = false; if (S.view === 'sap') sap(); });
  }

  // ------------------------------------------------------------------ bin movement summary (Kim picked mockup A, 26 Nov 2026)
  // One row per bin + UoM: Opening (before From) + In - Out = Balance, from the Stock Ledger.
  const BF = { from: dAgo(0).slice(0, 8) + '01', to: dAgo(0), wh: '', zone: '', grp: '', uom: '', q: '' };
  function binsum() {
    wide(); loadLedger('binsum');
    const mon = dAgo(0).slice(0, 8) + '01';
    const QD = [['today', T('ថ្ងៃនេះ', 'Today'), dAgo(0), dAgo(0)], ['7', T('៧ ថ្ងៃ', '7 days'), dAgo(6), dAgo(0)], ['month', T('ខែនេះ', 'This month'), mon, dAgo(0)], ['all', T('ទាំងអស់', 'All'), '', '']];
    const led = D.ledger.map(r => Object.assign({}, r, { wh: whOf(r.bin), zone: zoneOf(r.bin), grp: groupOf(r), uom: String(r.uom || 'PC').toUpperCase() }));
    const BP = { wh: r => inSel(BF.wh, r.wh), zone: r => inSel(BF.zone, r.zone), grp: r => inSel(BF.grp, r.grp), uom: r => inSel(BF.uom, r.uom),
      x: r => hit(BF.q, [r.bin, r.material, r.desc, r.batch]) && (!BF.to || String(r.date) <= BF.to) && (!BF.from || String(r.date) >= BF.from) };
    const bopt = linked(led, BP), uq = f => withSel(bopt(f, r => r[f]), BF[f]);
    const keepR = r => inSel(BF.wh, r.wh) && inSel(BF.zone, r.zone) && inSel(BF.grp, r.grp) && inSel(BF.uom, r.uom)
      && hit(BF.q, [r.bin, r.material, r.desc, r.batch]) && (!BF.to || String(r.date) <= BF.to);
    const by = {};
    led.filter(keepR).forEach(r => {
      const k = r.bin + '|' + r.uom, x = by[k] || (by[k] = { bin: r.bin, wh: r.wh, zone: r.zone, uom: r.uom, open: 0, qin: 0, qout: 0, moves: 0, last: '', mats: {} });
      const qi = Number(r.qtyIn) || 0, qo = Number(r.qtyOut) || 0;
      if (BF.from && String(r.date) < BF.from) { x.open += qi - qo; return; }
      x.qin += qi; x.qout += qo; x.moves++; x.mats[r.material] = 1;
      const w = (r.date || '') + ' ' + (r.time || ''); if (w > x.last) x.last = w;
    });
    const rows = Object.keys(by).map(k => by[k]).map(x => Object.assign(x, { open: round3(x.open), qin: round3(x.qin), qout: round3(x.qout), net: round3(x.qin - x.qout), bal: round3(x.open + x.qin - x.qout), nm: Object.keys(x.mats).length }))
      .filter(x => x.moves)   // only bins that moved in the dates (Kim, 26 Nov).sort((a, b) => b.moves - a.moves || a.bin.localeCompare(b.bin));
    const sumU = f => { const u = {}; rows.forEach(x => { u[x.uom] = (u[x.uom] || 0) + x[f]; });
      return Object.keys(u).sort().filter(k => u[k] || (f !== 'qin' && f !== 'qout')).map(k => `${f === 'qin' ? '+' : f === 'qout' ? '−' : ''}${fmtQty(round3(u[k]))} ${esc(k)}`).join('<br>') || '0'; };
    const tIn = rows.reduce((a, x) => a + x.qin, 0), tOut = rows.reduce((a, x) => a + x.qout, 0), tMv = rows.reduce((a, x) => a + x.moves, 0);
    const BFL = [['bwh', T('ឃ្លាំង', 'Warehouse'), 'wh', uq('wh')], ['bzone', T('តំបន់', 'Bin Zone'), 'zone', uq('zone')], ['bgrp', T('ក្រុមសម្ភារៈ', 'Material Group'), 'grp', uq('grp')], ['buom', 'UoM', 'uom', uq('uom')]];
    const qOn = (QD.find(q => q[2] === BF.from && q[3] === BF.to) || [''])[0];
    const H = [T('ទីតាំង', 'Bin'), T('ឃ្លាំង', 'Warehouse'), T('តំបន់', 'Bin Zone'), T('សម្ភារៈ', 'Materials'), T('ចលនា', 'Moves'), T('ដើមគ្រា', 'Opening'), T('ចូល', 'In'), T('ចេញ', 'Out'), T('សុទ្ធ', 'Net'), T('សមតុល្យ', 'Balance'), 'UoM', T('ចលនាចុងក្រោយ', 'Last move')];
    view(`
      <div class="fb-wrap">${FB.head('binsum', '🗂️ ' + T('សង្ខេបចលនាតាមទីតាំង', 'Bin movement summary'), (TK.canAssign ? `<button type="button" class="fb-btn fb-pri" id="bsAsg"${TK.sel.size ? '' : ' disabled'}>📋 ${T('ចាត់តាំងការរាប់ស្តុក', 'Assign Stock Count')} (<span id="bsN">${TK.sel.size}</span>)</button>` : '') + (can('export') ? `<button type="button" class="fb-btn" id="exp">${FB.xl} Excel</button>` : '')
        + `<button type="button" class="fb-btn" data-tcopen>⚙️ ${T('ជួរឈរ', 'Columns')}</button>`, () => { Object.assign(BF, { from: mon, to: dAgo(0), wh: '', zone: '', grp: '', uom: '', q: '' }); binsum(); })}
      ${FB.panel('binsum', FB.seg(QD.map(q => [q[0], q[1]]), qOn, 'bqd') + FB.range('bFrom', 'bTo', BF.from, BF.to) + FB.show('bGo')
        + BFL.map(f => msel(f[0], f[1], f[3].map(v => [v, v]), BF[f[2]])).join('')
        + FB.search('bq', T('ស្វែងរក ទីតាំង ឬសម្ភារៈ', 'Search bin or material'), BF.q))}</div>
      <div class="sumline"><b>${new Set(rows.map(x => x.bin)).size}</b> ${T('ទីតាំង', 'bins')} · <b>${tMv}</b> ${T('ចលនា', 'moves')} · ${T('ចូល', 'In')} <b class="in">+${fmtQty(round3(tIn))}</b> · ${T('ចេញ', 'Out')} <b class="out">−${fmtQty(round3(tOut))}</b></div>
      <section class="screp"><table class="rep bstbl"><thead><tr><th class="tk"><input type="checkbox" id="bsAll" title="${T('ជ្រើសទាំងអស់', 'Select all')}"${rows.length && rows.every(x => TK.sel.has(x.bin)) ? ' checked' : ''}></th>${H.map((h, i) => `<th${i >= 3 && i <= 9 ? ' class="num"' : ''}>${h}</th>`).join('')}<th>${T('ការរាប់ដែលបានចាត់តាំង', 'Count task')}</th></tr></thead><tbody>
        ${rows.map(x => `<tr class="go${TK.sel.has(x.bin) ? ' tksel' : ''}" data-bin="${esc(x.bin)}"><td class="tk"><input type="checkbox" data-bsk="${esc(x.bin)}"${TK.sel.has(x.bin) ? ' checked' : ''}></td><td class="mono">${esc(x.bin)}</td><td>${esc(x.wh)}</td><td>${esc(x.zone)}</td><td class="num">${x.nm}</td><td class="num">${x.moves}</td>
          <td class="num mono">${fmtQty(x.open)}</td><td class="num mono in">${x.qin ? '+' + fmtQty(x.qin) : ''}</td><td class="num mono out">${x.qout ? '−' + fmtQty(x.qout) : ''}</td>
          <td class="num mono ${x.net < 0 ? 'out' : x.net > 0 ? 'in' : ''}">${x.net > 0 ? '+' : ''}${fmtQty(x.net)}</td><td class="num mono"><b>${fmtQty(x.bal)}</b></td><td>${esc(x.uom)}</td><td>${esc(x.last.trim())}</td><td>${tkCell(x.bin)}</td></tr>`).join('')
          || `<tr><td class="muted" colspan="14">${T('រកមិនឃើញ', 'Nothing found')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th></th><th>${T('សរុបរួម', 'Grand total')}</th><th></th><th></th><th></th><th class="num">${tMv}</th><th class="num mono">${sumU('open')}</th><th class="num mono">${sumU('qin')}</th><th class="num mono">${sumU('qout')}</th><th class="num mono">${sumU('net')}</th><th class="num mono">${sumU('bal')}</th><th></th><th></th><th></th></tr></tfoot></table></section>
      ${oldNote()}<p class="muted">${T('សមតុល្យ = ដើមគ្រា (មុនថ្ងៃចាប់ផ្តើម) + ចូល − ចេញ។ ចុចលើជួរ ដើម្បីបើកទីតាំង។', 'Balance = Opening (before the From date) + In − Out. Tap a row to open the bin.')}</p>`);
    setTimeout(fitRep, 0);
    keep('#bq', v => { BF.q = v; binsum(); });
    BFL.forEach(f => mselWire(f[0], v => { BF[f[2]] = v; binsum(); }));
    $$('[data-bqd]').forEach(bn => { bn.onclick = () => { const q = QD.find(x => x[0] === bn.dataset.bqd); BF.from = q[2]; BF.to = q[3]; binsum(); }; });
    $('#bGo').onclick = () => { BF.from = $('#bFrom').value; BF.to = $('#bTo').value; binsum(); };
    $('#bFrom').onchange = $('#bTo').onchange = () => { BF.from = $('#bFrom').value; BF.to = $('#bTo').value; binsum(); };
    $$('tr.go').forEach(tr => { tr.onclick = e => { if (e.target.closest('td.tk')) return; openBin(tr.dataset.bin); }; });
    // Ticking never redraws the table: only the button count changes (Kim, 7 Dec).
    const bsUpd = () => { const n = TK.sel.size; if ($('#bsN')) $('#bsN').textContent = n; if ($('#bsAsg')) $('#bsAsg').disabled = !n; };
    $$('[data-bsk]').forEach(cb => { cb.onchange = () => { (cb.checked ? TK.sel.add(cb.dataset.bsk) : TK.sel.delete(cb.dataset.bsk)); cb.closest('tr').classList.toggle('tksel', cb.checked); bsUpd(); }; });
    if ($('#bsAll')) $('#bsAll').onchange = e => { rows.forEach(x => (e.target.checked ? TK.sel.add(x.bin) : TK.sel.delete(x.bin))); $$('[data-bsk]').forEach(cb => { cb.checked = e.target.checked; cb.closest('tr').classList.toggle('tksel', cb.checked); }); bsUpd(); };
    if ($('#bsAsg')) $('#bsAsg').onclick = () => tkAssignForm();
    tkLoad();
    if ($('#exp')) $('#exp').onclick = () => download('bin-movement-summary.csv', [['Bin', 'Warehouse', 'Bin Zone', 'Materials', 'Moves', 'Opening', 'In', 'Out', 'Net', 'Balance', 'UoM', 'Last move', 'From', 'To']]
      .concat(rows.map(x => [x.bin, x.wh, x.zone, x.nm, x.moves, x.open, x.qin, x.qout, x.net, x.bal, x.uom, x.last.trim(), BF.from, BF.to])));
  }

  // ------------------------------------------------------------------ SAP variance log (Kim, 27 Nov 2026: Reason + Save variance + Variance history)
  // One case per variance line (Variance Log tab). Saving the same SAP file again updates it; a case closes when the next saved file matches.
  const RSN = [['Delivery not posted in SAP', 'ការដឹកចេញមិនទាន់ post ក្នុង SAP'], ['GR not posted in SAP', 'ការទទួលមិនទាន់ post ក្នុង SAP'],
    ['Not received in app', 'មិនទាន់ទទួលក្នុងកម្មវិធី'], ['Not issued in app', 'មិនទាន់ចេញក្នុងកម្មវិធី'], ['Wrong batch', 'Batch ខុស'], ['Wrong bin / SLoc', 'ទីតាំង / SLoc ខុស'],
    ['UoM / conversion', 'ខ្នាតខុស (UoM)'], ['Count error', 'រាប់ខុស'], ['Damage / scrap', 'ខូចខាត / សំណល់'], ['Transfer in transit', 'កំពុងផ្ទេរ'], ['Other', 'ផ្សេងៗ']];
  // Kim, 16 Dec 2026: the list is kept in the master file, tab "Variance Reasons" (varList sends it); this one is the fallback.
  const rsnSet = L => { if (L && L.length) RSN.splice(0, RSN.length, ...L.map(x => [String(x[0]), String(x[1] || x[0])])); };
  try { rsnSet(JSON.parse(localStorage.getItem('sc_rsn') || 'null')); } catch (e) { /* none yet */ }
  const rsnOpts = cur => RSN.concat(cur && !RSN.some(x => x[0] === cur) ? [[cur, cur]] : []).map(x => `<option value="${esc(x[0])}"${x[0] === cur ? ' selected' : ''}>${esc(T(x[1], x[0]))}</option>`).join('');
  const ACTS = [['SAP adjustment', 'កែតម្រូវក្នុង SAP'], ['Digital adjustment', 'កែតម្រូវកាតស្តុក'], ['Recount', 'រាប់ឡើងវិញ'], ['Post missing document', 'Post ឯកសារដែលខ្វះ'], ['No action', 'មិនចាំបាច់'], ['Matched in SAP', 'ត្រូវគ្នាក្នុង SAP']];
  const VST = [['Open', 'បើក'], ['Investigating', 'កំពុងពិនិត្យ'], ['Resolved', 'បានដោះស្រាយ']];
  const lbl = (L, v) => { const x = L.find(a => a[0] === v); return x ? T(x[1], x[0]) : v; };
  const VR = { cases: [], snaps: [], at: 0, busy: false, err: '' };
  if (DEMO) D.vlog = D.vlog || { cases: [], snaps: [] };
  function loadVar(again, force) {
    if (DEMO) { VR.cases = D.vlog.cases; VR.snaps = D.vlog.snaps; VR.at = Date.now(); return; }
    if (VR.busy || (!force && Date.now() - VR.at < 60000)) return;
    if (!VR.at && !VR.cases.length) { const c = SC.cget('varList', {}); if (c) { VR.cases = c.cases || []; VR.snaps = c.snaps || []; rsnSet(c.reasons); if (c.varQ) { VQ.q = c.varQ.q || ''; VQ.m = c.varQ.m || {}; } } }
    VR.busy = true;
    let ok = false;
    SC.api('varList', {}).then(r => { VR.cases = r.cases || []; VR.snaps = r.snaps || []; VR.err = ''; ok = true; if (r.varQ) { VQ.q = r.varQ.q || ''; VQ.m = r.varQ.m || {}; } if (r.reasons && r.reasons.length) { rsnSet(r.reasons); try { localStorage.setItem('sc_rsn', JSON.stringify(r.reasons)); } catch (e) { /* private */ } } }, e => { VR.err = String(e && e.message || e); })
      .then(() => { VR.busy = false; VR.at = ok ? Date.now() : Date.now() - 50000; if (S.view === again) route(); });   // failed: try again in 10 s
  }
  const CMT = new Set();   // Confirm match ticks (Kim, 16 Dec 2026, mockup https://claude.ai/artifact/XXogHUojbkCcrKYg2iGpxW)
  const VQ = { q: '', m: {} };   // quarterly physical count differences (varList → varQ)
  const RS = {};   // reason / remark typed on the SAP check, by line key, until saved
  const SHOW_MAX = 300;
  const moreNote = n => (n > SHOW_MAX ? `<p class="muted">⚠️ ${T('បង្ហាញ ' + SHOW_MAX + ' ជួរដំបូងក្នុងចំណោម ' + n + '។ ប្រើតម្រង ឬ Excel ដើម្បីមើលទាំងអស់។', 'Showing the first ' + SHOW_MAX + ' of ' + n.toLocaleString() + ' lines. Use a filter, or Excel for all.')}</p>` : '');
  const openCase = (lv, key) => VR.cases.find(c => c.Key === lv + ':' + key && !/^resolved/i.test(c.Status));
  const nowStamp = () => { const d = new Date(), p = n => ('0' + n).slice(-2); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  // Demo only: the same rules as varSave_ / varUpdate_ in Code.gs, on the in-memory log.
  function demoVarSave(p) {
    const st = D.vlog, by = 'Demo', now = nowStamp(), sid = 'VS-' + p.file + '|' + p.at;
    const s0 = st.snaps.find(s => s['Snapshot ID'] === sid), srow = { 'Snapshot ID': sid, 'Saved At': now, File: p.file, Snapshot: p.at, 'Compared By': p.level, Lines: String(p.lines), Match: String(p.match), Variances: String(p.rows.length), 'Saved By': by };
    if (s0) Object.assign(s0, srow); else st.snaps.push(srow);
    const out = { added: 0, updated: 0, closed: 0 };
    p.rows.forEach(r => {
      const key = p.level + ':' + r.key, vals = { Bin: r.bin || '', Material: r.material, Batch: r.batch || '', SLOC: r.sloc || '', Description: r.desc, UoM: r.uom, Digital: r.digital == null ? '' : String(r.digital), SAP: r.sap == null ? '' : String(r.sap), Variance: String(r.variance), Result: r.status, 'Last Seen': p.at };
      if (r.reason) vals.Reason = r.reason; if (r.remark) vals.Remark = r.remark;
      let c = st.cases.find(x => x.Key === key && !/^resolved/i.test(x.Status));
      if (c) { if (c['Last Snapshot'] !== sid) c.Times = String(Number(c.Times || 1) + 1); Object.assign(c, vals, { 'Last Snapshot': sid }); out.updated++; }
      else { st.cases.push(Object.assign({ 'Case ID': 'VC-' + (st.cases.length + 1), 'First Seen': p.at, Times: '1', Key: key, Reason: '', Remark: '', Owner: '', Status: 'Open', Action: '', 'Resolved At': '' }, vals, { 'Last Snapshot': sid })); out.added++; }
    });
    st.cases.forEach(c => { if (!/^resolved/i.test(c.Status) && p.matched.indexOf(c.Key.slice(p.level.length + 1)) >= 0 && c.Key.indexOf(p.level + ':') === 0) { c.Status = 'Resolved'; c.Action = c.Action || 'Matched in SAP'; c['Resolved At'] = now; out.closed++; } });
    return out;
  }
  function demoMatchConfirm(p) {
    const out = []; p.rows.forEach(x => { const c = cmText(p, x); D.vlog.cases.push(c); out.push(c); }); return { cases: out };
  }
  // Same text as matchConfirm_ in Stock.gs.
  function cmText(p, x) {
    const dd = String(p.day).slice(8, 10) + '/' + String(p.day).slice(5, 7), u = x.uom || '', q = v => fmtQty(Number(v) || 0);
    const tot = x.counted == null ? x.digital : Number(x.counted) + Number(x.unc || 0);
    const rmk = 'Confirmed ' + dd + ': Counted ' + q(tot) + ' ' + u + (x.counted != null && x.unc ? ' (' + q(x.counted) + ' counted + ' + q(x.unc) + ' app)' : '') + ' = SAP ' + q(x.sap) + ' ' + u + ' · Demo ' + nowStamp().slice(8, 10) + '/' + nowStamp().slice(5, 7) + ' ' + nowStamp().slice(11);
    return { 'Case ID': 'VC-' + (D.vlog.cases.length + 1), 'First Seen': p.day, 'Last Seen': p.day, Times: '1', Key: p.level + ':' + String(x.key).toUpperCase(), Material: x.material, Bin: x.bin, UoM: u,
      Digital: String(x.digital), SAP: String(x.sap), Variance: '0', Result: 'match', Status: 'Resolved', Action: 'Confirmed match', Remark: rmk, 'Resolved At': nowStamp() };
  }
  function demoVarUpdate(p) {
    const c = D.vlog.cases.find(x => x['Case ID'] === p.id);
    ['reason', 'remark', 'owner', 'action'].forEach(k => { if (p[k] != null) c[k[0].toUpperCase() + k.slice(1)] = p[k]; });
    if (p.status) { if (p.status === 'Resolved' && !c.Action) throw new Error('BAD: Choose the action before you resolve it. || សូមជ្រើសសកម្មភាព មុនបិទ។'); c['Resolved At'] = p.status === 'Resolved' ? (c['Resolved At'] || nowStamp()) : ''; c.Status = p.status; }
    return { case: c };
  }
  const errText = e => { const m = String(e && e.message || e).replace(/^[A-Z_]+:\s*/, '').split(' || '); return T(m[1] || m[0], m[0]); };
  async function saveVariance(res, lv) {
    const vars = res.list.filter(x => x.status !== 'match');
    const p = { file: R.name, at: R.at, level: lv, lines: res.list.length, match: res.list.length - vars.length, matched: res.list.filter(x => x.status === 'match').map(x => x.key),
      rows: vars.map(x => { const c = openCase(lv, x.key) || {}, rs = RS[x.key] || {};
        return { key: x.key, bin: x.o.bin || '', material: x.o.material, batch: x.o.batch || '', sloc: x.o.sloc || '', desc: x.desc, uom: x.uom, digital: x.digital, sap: x.sap, variance: x.variance, status: x.status,
          reason: rs.reason != null ? rs.reason : c.Reason || '', remark: rs.remark != null ? rs.remark : c.Remark || '' }; }) };
    const b = $('#varSave'); if (b) { b.disabled = true; b.textContent = T('កំពុងរក្សាទុក…', 'Saving…'); }
    try {
      const r = DEMO ? demoVarSave(p) : await SC.api('varSave', p);
      // Kim, 16 Dec: what was just saved stays on this screen even if the list refresh below is slow or fails.
      if (!DEMO) p.rows.forEach(x => { const key = lv + ':' + x.key; let c = VR.cases.find(z => z.Key === key && !/^resolved/i.test(z.Status));
        if (!c) { c = { Key: key, Status: 'Open', Material: x.material, Bin: x.bin, SLOC: x.sloc }; VR.cases.push(c); }
        c.Reason = x.reason; c.Remark = x.remark; });
      Object.keys(RS).forEach(k => { delete RS[k]; });
      toast(T(`បានរក្សាទុក៖ ថ្មី ${r.added} · កែ ${r.updated} · បិទ ${r.closed}`, `Saved: ${r.added} new · ${r.updated} updated · ${r.closed} closed`));
      VR.at = 0; loadVar('sap', true);
    } catch (e) { toast(errText(e)); }
    if (S.view === 'sap') sap();
  }

  // Variance history menu (Kim picked mockup 2, 27 Nov): open cases, owner, age, times seen, status and action; match rate per saved file.
  const VF = { st: 'open', rsn: '', own: '', q: '' };
  function varhist() {
    wide(); loadVar('varhist');
    const all = VR.cases.slice().reverse();
    const ageOf = c => (/^resolved/i.test(c.Status) ? null : daysAgo(c['First Seen']));
    const rows = all.filter(c => (VF.st === 'all' || (VF.st === 'open' ? !/^resolved/i.test(c.Status) : /^resolved/i.test(c.Status))) && (!VF.rsn || (VF.rsn === '-' ? !c.Reason : c.Reason === VF.rsn))
      && (!VF.own || c.Owner === VF.own) && hit(VF.q, [c.Material, c.Batch, c.Bin, c.Description, c.Remark, c['Case ID']]));
    const open = all.filter(c => !/^resolved/i.test(c.Status));
    const mon = dAgo(0).slice(0, 7);
    const snaps = VR.snaps.slice(-8), rate = s => (Number(s.Lines) ? Math.round(Number(s.Match) / Number(s.Lines) * 1000) / 10 : 0);
    const last = snaps[snaps.length - 1];
    const rc = {}; all.forEach(c => { if (c.Reason) rc[c.Reason] = (rc[c.Reason] || 0) + 1; });
    const rTot = Object.keys(rc).reduce((a, k) => a + rc[k], 0), rTop = Object.keys(rc).sort((a, b) => rc[b] - rc[a]).slice(0, 6);
    const owners = Array.from(new Set(all.map(c => c.Owner).filter(Boolean))).sort();
    const opt = (L, v) => L.map(o => `<option value="${esc(o[0])}"${o[0] === v ? ' selected' : ''}>${esc(o[1])}</option>`).join('');
    view(`
      <div class="fb-wrap">${FB.head('varhist', '📉 ' + T('ប្រវត្តិខុសគ្នា SAP', 'Variance history'), (can('export') ? `<button type="button" class="fb-btn" id="exp">${FB.xl} Excel</button>` : '') + `<button type="button" class="fb-btn" data-tcopen>⚙️ ${T('ជួរឈរ', 'Columns')}</button>`,
        () => { Object.assign(VF, { st: 'open', rsn: '', own: '', q: '' }); varhist(); })}
      ${FB.panel('varhist', FB.field(T('ស្ថានភាព', 'Status'), `<select id="vst">${opt([['open', T('មិនទាន់បិទ', 'Open')], ['done', T('បានដោះស្រាយ', 'Resolved')], ['all', T('ទាំងអស់', 'All')]], VF.st)}</select>`)
        + FB.field(T('មូលហេតុ', 'Reason'), `<select id="vrsn">${opt([['', T('ទាំងអស់', 'All')], ['-', T('មិនទាន់មានមូលហេតុ', 'No reason yet')]].concat(RSN.map(r => [r[0], T(r[1], r[0])])), VF.rsn)}</select>`)
        + FB.field(T('អ្នកទទួលខុសត្រូវ', 'Owner'), `<select id="vown">${opt([['', T('ទាំងអស់', 'All')]].concat(owners.map(o => [o, o])), VF.own)}</select>`)
        + FB.search('vq', T('ស្វែងរក សម្ភារៈ Batch', 'Search material, batch'), VF.q))}</div>
      ${VR.err ? `<p class="bad">⚠️ ${esc(errText(VR.err))} · ${T('សូម paste Code.gs ថ្មី', 'Re-paste Code.gs')}</p>` : ''}
      <div class="dash-kpis">
        <div class="stat"><b>${last ? rate(last) + '%' : '—'}</b><span>${T('អត្រាត្រូវគ្នា ឯកសារចុងក្រោយ', 'Match rate, last SAP file')}</span></div>
        <div class="stat ${open.length ? 'out' : ''}"><b>${open.length}</b><span>${T('មិនទាន់បិទ', 'Open variances')}</span></div>
        <div class="stat warn"><b>${open.filter(c => daysAgo(c['First Seen']) > 7).length}</b><span>${T('បើកលើស ៧ ថ្ងៃ', 'Open more than 7 days')}</span></div>
        <div class="stat"><b>${open.filter(c => Number(c.Times) >= 3).length}</b><span>${T('កើតឡើងដដែល (៣ ដង+)', 'Repeat items (3+ files)')}</span></div>
        <div class="stat in"><b>${all.filter(c => /^resolved/i.test(c.Status) && String(c['Resolved At']).slice(0, 7) === mon).length}</b><span>${T('បានដោះស្រាយខែនេះ', 'Resolved this month')}</span></div>
      </div>
      <div class="vgrid"><section class="card"><h3>${T('អត្រាត្រូវគ្នា តាមឯកសារ SAP', 'Match rate per saved SAP file')}</h3>
        ${snaps.length ? `<div class="chart">${snaps.map(s => `<div class="cday"><div class="cbars"><i class="bi" style="height:${rate(s)}%;width:60%;max-width:40px;background:#2563eb"><em>${rate(s)}%</em></i></div><span>${esc(String(s.Snapshot).slice(5, 10))}</span></div>`).join('')}</div>` : `<p class="muted">${T('មិនទាន់មានការរក្សាទុក', 'Nothing saved yet. Use 💾 Save variance on Count vs SAP.')}</p>`}</section>
        <section class="card"><h3>${T('មូលហេតុច្រើនបំផុត', 'Top reasons')}</h3>${rTop.map(k => `<div class="hbar"><span>${esc(lbl(RSN, k))}</span><i style="width:${Math.round(rc[k] / rTot * 100)}%"></i><b>${Math.round(rc[k] / rTot * 100)}%</b></div>`).join('') || `<p class="muted">—</p>`}</section></div>
      <section class="screp"><table class="rep vtbl"><thead><tr><th>${T('លើកដំបូង', 'First seen')}</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th>Batch</th><th>${T('បរិយាយ', 'Description')}</th><th class="num">${T('ខុសគ្នា', 'Variance')}</th><th>UoM</th><th>${T('មូលហេតុ', 'Reason')}</th><th>${T('កំណត់សម្គាល់', 'Remark')}</th><th>${T('អ្នកទទួលខុសត្រូវ', 'Owner')}</th><th class="num">${T('រយៈពេល', 'Age')}</th><th class="num">${T('ចំនួនដង', 'Times')}</th><th>${T('ស្ថានភាព', 'Status')}</th><th>${T('សកម្មភាព', 'Action')}</th></tr></thead><tbody>
        ${rows.map(c => { const v = Number(c.Variance) || 0, age = ageOf(c), id = esc(c['Case ID']);
          return `<tr><td>${esc(String(c['First Seen']).slice(0, 10))}</td><td class="mono">${esc(c.Bin)}</td><td class="mono">${esc(c.Material)}</td><td class="mono">${esc(c.Batch)}</td><td>${esc(c.Description)}</td>
          <td class="num mono ${v < 0 ? 'out' : v > 0 ? 'in' : ''}"><b>${v > 0 ? '+' : ''}${fmtQty(v)}</b></td><td>${esc(c.UoM)}</td>
          <td><select class="cell${c.Reason ? '' : ' need'}" data-vid="${id}" data-f="reason"><option value="">${T('ជ្រើសមូលហេតុ', 'Choose reason')}</option>${rsnOpts(c.Reason)}</select></td>
          <td><input class="cell" data-vid="${id}" data-f="remark" value="${esc(c.Remark)}" placeholder="${T('កំណត់សម្គាល់…', 'Remark…')}"></td>
          <td><input class="cell sm" data-vid="${id}" data-f="owner" value="${esc(c.Owner)}" placeholder="${T('ឈ្មោះ', 'Name')}">${c["Due Date"] ? `<br>${invTag(c)}` : ''}</td>
          <td class="num ${age > 7 ? 'out' : ''}">${age == null ? '—' : age + ' ' + T('ថ្ងៃ', 'd')}</td><td class="num">${esc(c.Times)}</td>
          <td><select class="cell st-${String(c.Status).toLowerCase()}" data-vid="${id}" data-f="status">${VST.map(s => `<option value="${s[0]}"${s[0] === c.Status ? ' selected' : ''}>${esc(T(s[1], s[0]))}</option>`).join('')}</select></td>
          <td><select class="cell" data-vid="${id}" data-f="action"><option value="">—</option>${ACTS.map(a => `<option value="${esc(a[0])}"${a[0] === c.Action ? ' selected' : ''}>${esc(T(a[1], a[0]))}</option>`).join('')}</select></td></tr>`; }).join('')
          || `<tr><td class="muted" colspan="14">${VR.busy ? T('កំពុងផ្ទុក…', 'Loading…') : T('រកមិនឃើញ', 'Nothing found')}</td></tr>`}</tbody>
        ${rows.length ? `<tfoot><tr class="gtot"><th>${T('សរុប', 'Total')} · ${rows.length}</th>${'<th></th>'.repeat(4)}<th class="num mono">${(() => { const u = {}; rows.forEach(c => { const k = String(c.UoM || '').toUpperCase(); u[k] = (u[k] || 0) + (Number(c.Variance) || 0); });
          return Object.keys(u).sort().map(k => { const v = round3(u[k]); return `${v > 0 ? '+' : ''}${fmtQty(v)} ${esc(k)}`; }).join('<br>'); })()}</th>${'<th></th>'.repeat(8)}</tr></tfoot>` : ''}</table></section>
      <p class="muted">${T('ខុសគ្នានីមួយៗ នៅបើករហូតដល់ជ្រើសសកម្មភាព ហើយដាក់ "បានដោះស្រាយ"។ វាបិទដោយខ្លួនឯង ពេលឯកសារ SAP បន្ទាប់ត្រូវគ្នា។',
        'A variance stays open until you pick the action and set it to Resolved. It closes by itself when the next saved SAP file matches.')}</p>`);
    setTimeout(fitRep, 0);
    keep('#vq', v => { VF.q = v; varhist(); });
    [['vst', 'st'], ['vrsn', 'rsn'], ['vown', 'own']].forEach(f => { $('#' + f[0]).onchange = e => { VF[f[1]] = e.target.value; varhist(); }; });
    $$('[data-vid]').forEach(el => { el.onchange = async () => {
      const p = { id: el.dataset.vid }; p[el.dataset.f] = el.value;
      try { const r = DEMO ? demoVarUpdate(p) : await SC.api('varUpdate', p); const i = VR.cases.findIndex(c => c['Case ID'] === p.id); if (i >= 0) VR.cases[i] = Object.assign(VR.cases[i], r.case); toast(T('បានរក្សាទុក', 'Saved')); }
      catch (e) { toast(errText(e)); }
      varhist(); }; });
    if ($('#exp')) $('#exp').onclick = () => download('variance-history.csv', [['Case ID', 'First Seen', 'Last Seen', 'Bin', 'Material', 'Batch', 'Description', 'Digital', 'SAP', 'Variance', 'UoM', 'Reason', 'Remark', 'Owner', 'Times', 'Status', 'Action', 'Resolved At', 'Fix by', 'Assigned by']]
      .concat(rows.map(c => [c['Case ID'], c['First Seen'], c['Last Seen'], c.Bin, c.Material, c.Batch, c.Description, c.Digital, c.SAP, c.Variance, c.UoM, c.Reason, c.Remark, c.Owner, c.Times, c.Status, c.Action, c['Resolved At'], c['Due Date'] || '', c['Assigned By'] || ''])));
  }

  // ------------------------------------------------------------------ MB51 compare (Kim picked the mockup, 27 Nov 2026)
  // Movements › ⇄ MB51: upload the SAP MB51 export; app IN/OUT lines are matched on Reference (= MB51 Reference, Material Document,
  // Purchase order or Order) + Material + Batch. Only the MB51 date range and the SLocs the app knows are compared. Browser only.
  const MB = { det: (() => { try { return localStorage.getItem('sc_mbdet') === '1'; } catch (e) { return false; } })(), name: '', rows: null, err: '', tick: new Set(), R: null, used: [], miss: [], busy: '', by: (() => { try { return localStorage.getItem('sc_mbby') || 'line'; } catch (e) { return 'line'; } })(), F: { grp2: [], res: [], note: [], gi: [], doc: [], ref: [], user: [], mvt: [], wh: [], grp: [], sloc: [], atype: [], dfrom: '', dto: '', q: '' } };
  // Confirm GI (Kim, 27 Nov, points 12-13): ticked lines saved to GI Reconciliation; GI Status read back by key.
  const GI = { map: {}, at: 0, busy: false, err: '' };
  if (DEMO) D.gi = D.gi || {};
  function loadGi(again, force) {
    if (DEMO) { GI.map = D.gi; GI.at = Date.now(); return; }
    if (GI.busy || (!force && Date.now() - GI.at < 60000)) return;
    if (!GI.at) { const c = SC.cget('giList', {}); if (c) { const m = {}; (c.rows || []).forEach(x => { m[String(x.key).toUpperCase()] = x; }); GI.map = m; } }
    GI.busy = true;
    SC.api('giList', {}).then(r => { const m = {}; (r.rows || []).forEach(x => { m[String(x.key).toUpperCase()] = x; }); GI.map = m; GI.err = ''; }, e => { GI.err = errText(e); })
      .then(() => { GI.busy = false; GI.at = Date.now(); if (S.view === again) route(); });
  }
  // Past MB51 files (point 14): the last 5 uploads kept in this browser (IndexedDB), to open again without the file.
  const IDB = fn => new Promise((ok, no) => { try { const rq = indexedDB.open('sc_mb51', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('files', { keyPath: 'name' });
    rq.onsuccess = () => { const tx = rq.result.transaction('files', 'readwrite'); const r = fn(tx.objectStore('files')); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); }; rq.onerror = () => no(rq.error); } catch (e) { no(e); } });
  let MB_PAST = [];
  const mbPastLoad = () => IDB(st => st.getAll()).then(list => { MB_PAST = (list || []).map(f => ({ name: f.name, at: f.at, n: (f.rows || []).length })).sort((a, b) => b.at.localeCompare(a.at)); }).catch(() => {});
  const mbPastSave = () => IDB(st => { st.put({ name: MB.name, at: nowStamp(), rows: MB.rows }); }).then(() => IDB(st => st.getAll())).then(list => {
    const old = (list || []).sort((a, b) => b.at.localeCompare(a.at)).slice(5);
    return old.length ? IDB(st => { old.forEach(f => st.delete(f.name)); }) : null; }).then(mbPastLoad).catch(() => {});
  mbPastLoad();
  const nref = v => String(v == null ? '' : v).trim().toUpperCase().replace(/^0+(?=\d)/, '');
  const ndate = v => {
    if (v instanceof Date && !isNaN(v)) { const d = new Date(v.getTime() + 12 * 3600000); return `${d.getFullYear()}-${('0' + (d.getMonth() + 1)).slice(-2)}-${('0' + d.getDate()).slice(-2)}`; }
    const s = String(v == null ? '' : v).trim(); let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${('0' + m[2]).slice(-2)}-${('0' + m[3]).slice(-2)}`;
    if ((m = s.match(/^(\d{1,2})([./-])(\d{1,2})[./-](\d{2,4})/))) { const y = m[4].length === 2 ? '20' + m[4] : m[4], us = m[2] === '/' && Number(m[3]) > 12 || (m[2] === '/' && Number(m[1]) <= 12);
      const dd = us ? m[3] : m[1], mm = us ? m[1] : m[3]; return `${y}-${('0' + mm).slice(-2)}-${('0' + dd).slice(-2)}`; }   // SAP dd.mm.yyyy; Excel m/d/yyyy
    return s.slice(0, 10);
  };
  // Kim, 8 Dec 2026: new SAP MB51 template ("Material Number", "Debit Credit Indicator", title rows above the header, all plants).
  // It is turned into the old layout, so every reader works the same: Material without the leading zeros, issue (H) = minus and
  // receipt (S) = plus (the new file shows issues as plus), Entry Time 094011 = 09:40:11. An old-layout file comes back unchanged.
  const MBNEW = { 'material number': 'Material', 'material document number': 'Material Document', 'batch number': 'Batch', 'base unit': 'Base Unit of Measure',
    'reference document': 'Reference', 'purchasing document': 'Purchase order', 'order number': 'Order', 'entry time': 'Time of entry', 'entered by': 'User name' };
  function mbNorm(grid) {
    const hi = grid.findIndex(r => r.some(c => /^material number$/i.test(String(c == null ? '' : c).trim())));
    if (hi < 0) return grid;
    const lc = grid[hi].map(c => String(c == null ? '' : c).trim().toLowerCase());
    if (lc.indexOf('material') >= 0) return grid;
    const im = lc.indexOf('material number'), iq = lc.indexOf('quantity'), idc = lc.indexOf('debit credit indicator'), it = lc.indexOf('entry time');
    const head = grid[hi].map((h, i) => MBNEW[lc[i]] || String(h == null ? '' : h).trim());
    return [head].concat(grid.slice(hi + 1).map(r => {
      const o = r.slice();
      if (im >= 0) o[im] = String(o[im] == null ? '' : o[im]).trim().replace(/^0+(?=\d)/, '');
      if (iq >= 0 && idc >= 0) { const q = Number(String(o[iq] == null ? '' : o[iq]).replace(/[,\s-]/g, '')), dc = String(o[idc] || '').trim().toUpperCase();
        if (isFinite(q) && (dc === 'H' || dc === 'S')) o[iq] = String(dc === 'H' ? -q : q); }
      if (it >= 0) { const s = String(o[it] == null ? '' : o[it]).trim(); if (/^\d{5,6}$/.test(s)) { const p = ('0' + s).slice(-6); o[it] = p.slice(0, 2) + ':' + p.slice(2, 4) + ':' + p.slice(4); } }
      return o;
    }));
  }
  function mbParse(grid) {
    grid = mbNorm(grid);
    let hr = grid.findIndex(r => r.some(c => /^material$/i.test(String(c).trim())) && r.some(c => /quantity|qty/i.test(String(c))));
    if (hr < 0) return null;
    const H = grid[hr].map(h => String(h).trim()), col = (...res) => { for (const re of res) { const i = H.findIndex(h => re.test(h)); if (i >= 0) return i; } return -1; };
    const c = { mat: col(/^material$/i), batch: col(/^batch$/i), ref: col(/^reference$/i), doc: col(/^material document$/i), po: col(/^purchase order$/i), ord: col(/^order$/i),
      mvt: col(/^movement type$/i, /^mvt/i), date: col(/^posting date$/i), sloc: col(/^storage location$/i, /^sloc$/i), qty: col(/^quantity$/i, /^qty in unit of entry$/i, /quantity|qty/i),
      uom: col(/^base unit of measure$/i, /^unit of entry$/i, /uom|unit/i), desc: col(/^material description$/i, /desc/i), time: col(/^time of entry$/i), user: col(/^user name$/i), text: col(/^movement type text$/i), cust: col(/^name 1$/i), plant: col(/^plant$/i) };
    return grid.slice(hr + 1).map((r, i) => {
      const g = k => (c[k] < 0 || r[c[k]] == null ? '' : r[c[k]] instanceof Date ? (k === 'date' ? ndate(r[c[k]]) : r[c[k]].toTimeString().slice(0, 8)) : String(r[c[k]]).trim());
      const q = Number(g('qty').replace(/,/g, '').replace(/^(.*)-$/, '-$1'));   // SAP shows 120- for negative
      return { i: i, mat: g('mat'), batch: g('batch'), ref: g('ref'), doc: g('doc'), po: g('po'), ord: g('ord'), mvt: g('mvt'), date: ndate(g('date')), sloc: g('sloc'), qty: isFinite(q) ? q : 0, uom: g('uom').toUpperCase(), desc: g('desc'), time: g('time'), user: g('user'), text: g('text'), cust: g('cust'), plant: g('plant') };
    }).filter(r => r.mat);
  }
  function loadMb51(name, grid) {
    Object.assign(MB, { err: '', rows: null, name: name, lim: 300, R: null, used: [], miss: [], pf: '', pt: '' });
    const rows = mbParse(grid);
    if (!rows) { MB.err = T('រកមិនឃើញជួរឈរ Material និង Quantity', 'Columns Material and Quantity not found. Is this an MB51 export?'); return moves(); }
    MB.rows = rows; MB.tick = new Set();
    mbPastSave();
    moves();
  }
  // MB51 by date range (Kim, 5 Dec 2026, mockup https://claude.ai/artifact/JygaAJg6ye7b17GKELbc8j): pick From – To and the app
  // takes by itself every MB51 file kept in Google Drive (Report Source Data) that covers those days and joins them. Each day comes
  // from the newest file that has it, so overlapping files never count a line twice. Files stay in this browser (fast next time),
  // and the days each file covers are remembered, so only the files needed are opened.
  const MBSPAN = (() => { try { return JSON.parse(localStorage.getItem('sc_mbspan') || '{}'); } catch (e) { return {}; } })();
  const odText = m => ODB(st => st.get(odKey('mb51', m))).catch(() => null)
    .then(hit => (hit ? hit.gz : SC.api('sapFiles', { kind: 'mb51', date: m.date }).then(r => { const f = r && r.file;
      if (!f || !f.gz) throw new Error(T('មិនអាចបើក ', 'Could not open ') + m.file);
      ODB(st => { st.put({ k: odKey('mb51', m), gz: f.gz, at: Date.now() }); }).then(() => ODB(st => st.getAll())).then(all => (all && all.length > 12 ? ODB(st => { all.sort((a, b) => a.at - b.at).slice(0, all.length - 12).forEach(x => st.delete(x.k)); }) : null)).catch(() => {});
      return f.gz; })))
    .then(gz => new Response(new Blob([Uint8Array.from(atob(gz), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text()).then(t => t.replace(/^\uFEFF/, ''));
  const dayList = (a, b) => { const out = []; let d = a; while (d && d <= b && out.length < 400) { out.push(d); const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + 1); d = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); } return out; };
  function mbRange(from, to) {
    if (!from || !to || MB.busy) return;
    if (from > to) { const x = from; from = to; to = x; }
    MB.pf = from; MB.pt = to;
    if (DEMO) { MB.F.dfrom = from; MB.F.dto = to; return moves(); }   // demo: the sample file is filtered instead
    Object.assign(MB, { busy: '…', err: '' }); moves();
    odInfo().then(() => {
      const newest = (a, b) => String(b.modified || b.at || b.date).localeCompare(String(a.modified || a.at || a.date));
      const files = odDays('mb51').slice().sort(newest), span = m => MBSPAN[odKey('mb51', m)];
      // A file whose days are known is used when they overlap the range; a new one when its date is in the range (or up to a week after).
      const pick = files.filter(m => { const sp = span(m); return sp ? sp[0] <= to && sp[1] >= from : m.date >= from && m.date <= dayList(to, '9999').slice(0, 8).pop(); });
      if (!pick.length) throw new Error(T('គ្មានឯកសារ MB51 សម្រាប់ថ្ងៃទាំងនេះក្នុង Report Source Data', 'No MB51 file in Report Source Data for these days.'));
      const got = [];
      let n = 0;
      const next = () => { const m = pick[n]; if (!m) return Promise.resolve();
        MB.busy = (n + 1) + '/' + pick.length; if (S.view === 'moves') moves();
        return odText(m).then(t => { const rows = mbParse(parseCsv(t)) || [], ds = rows.map(r => r.date).filter(Boolean).sort();
          if (ds.length) { MBSPAN[odKey('mb51', m)] = [ds[0], ds[ds.length - 1]]; try { localStorage.setItem('sc_mbspan', JSON.stringify(MBSPAN)); } catch (e) { /* full */ } }
          got.push({ m: m, rows: rows, span: ds.length ? [ds[0], ds[ds.length - 1]] : null }); n++; return next(); }); };
      return next().then(() => {
        const owner = {}, used = [];
        got.forEach(g => { const days = {}; g.rows.forEach(r => { if (r.date >= from && r.date <= to && !(r.date in owner)) days[r.date] = 1; });
          Object.keys(days).forEach(d => { owner[d] = g; }); if (Object.keys(days).length) used.push(g); });
        const rows = [];
        used.forEach(g => g.rows.forEach(r => { if (owner[r.date] === g) rows.push(r); }));
        rows.forEach((r, i) => { r.i = i; });
        const covered = d => got.some(g => g.span && g.span[0] <= d && g.span[1] >= d);
        Object.assign(MB, { busy: '', err: '', rows: rows, name: 'MB51 ' + dmy(from) + ' – ' + dmy(to), lim: 300, R: { from: from, to: to }, tick: new Set(),
          used: used.map(g => g.m.file), miss: dayList(from, to).filter(d => d <= dAgo(0) && !covered(d)) });
        if (S.view === 'moves') moves();
      });
    }).catch(e => { MB.busy = ''; MB.err = errText(e); if (S.view === 'moves') moves(); });
  }
  // Compare by (Kim, 4 Dec: "user can select to compare by product or by product and bin"): lines are added up per material;
  // Product + Bin also lists the app's bins under each material (MB51 has no Bin, so SAP is checked per product).
  function mbGroup(L) {
    const G = {}, out = [], add = (set, v) => String(v || '').split(', ').forEach(x => { if (x) set.add(x); });
    L.forEach(x => {
      const k = nref(x.material) + '|' + x.uom + '|' + x.atype;   // one row per type (Kim, 7 Dec)
      let g = G[k];
      if (!g) { g = G[k] = { key: 'P|' + k, agg: 1, lines: [], material: x.material, desc: x.desc, uom: x.uom, batch: '', ref: '', appQty: null, sapQty: null, diff: 0, bins: {}, ar: [], sl: [], grp: x.grp, grp2: x.grp2,
        S: { post: new Set(), doc: new Set(), mvt: new Set(), sloc: new Set(), wh: new Set(), users: new Set(), atype: new Set(), batch: new Set() }, when: '', day: '' }; out.push(g); }
      g.lines.push(x); if (!g.desc) g.desc = x.desc;
      x.ar.forEach(r => { g.ar.push(r); const b = r.bin || '—'; g.bins[b] = round3((g.bins[b] || 0) + (Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0)); });
      x.sl.forEach(r => g.sl.push(r));
      if (x.res !== 'cor') {
        if (x.appQty != null && x.res !== 'bin') g.appQty = round3((g.appQty || 0) + x.appQty);
        if (x.sapQty != null) g.sapQty = round3((g.sapQty || 0) + x.sapQty);
        g.diff = round3(g.diff + (Number(x.diff) || 0));
      }
      ['post', 'doc', 'mvt', 'sloc', 'wh', 'users', 'atype', 'batch'].forEach(f => add(g.S[f], x[f]));
      if (x.when && (!g.when || x.when < g.when)) g.when = x.when;
      if (x.day && (!g.day || x.day < g.day)) g.day = x.day;
    });
    out.forEach(g => { ['post', 'doc', 'mvt', 'sloc', 'wh', 'users', 'atype'].forEach(f => { g[f] = Array.from(g.S[f]).sort().join(', '); });
      g.batch = g.S.batch.size > 1 ? g.S.batch.size + ' batches' : Array.from(g.S.batch).join('');
      g.bin = Object.keys(g.bins).filter(b => b !== '—').sort().join(', ');
      g.atSap = !g.ar.length;
      g.res = g.lines.every(x => x.res === 'cor') ? 'cor' : g.appQty == null && g.sapQty == null ? 'bin' : !g.diff ? 'ok' : g.sapQty == null ? 'app' : g.appQty == null ? 'sap' : 'qty'; });
    const ord = { qty: 0, sap: 1, app: 2, ok: 3, bin: 4, cor: 5 };
    return out.sort((a, b) => ord[a.res] - ord[b.res] || Math.abs(b.diff || 0) - Math.abs(a.diff || 0));
  }
  // Kim, 17 Dec ("no app transactions now" on 1 Dec): the plain ledger load is the last 1,000 movements, which no longer reach
  // back to early December. The MB51 compare asks the server for every movement from its From date instead.
  const ML = { from: '', rows: null, busy: false, at: 0 };
  function mbLed(from) {
    if (DEMO || !from || D.full) return D.ledger;
    if (D.ledger.length && (D.ledger.length < 1000 || String(D.ledger[0].date) < from)) return D.ledger;
    const fresh = ML.rows && ML.from <= from;
    if ((!fresh || Date.now() - ML.at > 30000) && !ML.busy) {
      ML.busy = true;
      SC.api('ledger', { from: from }).then(r => { if (r.from) { ML.rows = r.rows || []; ML.from = from; } }, () => {})
        .then(() => { ML.busy = false; ML.at = Date.now(); if (S.view === 'moves' && ML.rows) route(); });
    }
    return fresh ? ML.rows : D.ledger;
  }
  const mbFrom = () => (MB.R && MB.R.from) || (MB.rows || []).map(r => r.date).filter(Boolean).sort()[0] || '';
  function mbCompare() {
    const LED = mbLed(mbFrom());
    const known = new Set(D.stock.map(l => String(l.sloc)).concat(LED.map(r => String(r.sloc))).filter(Boolean));
    const fileSloc = new Set(MB.rows.map(r => r.sloc).filter(Boolean));
    const keepSloc = s => !known.size || !s || known.has(String(s));
    // Kim, 30 Nov ("previous file had qty, now 0"): a 641 / 643 issue also writes a + line with no SLoc (stock in transit at the
    // receiving plant). Summed with the - line it gave 0, so lines without SLoc are left out when the file has SLocs.
    const transit = r => fileSloc.size > 0 && !String(r.sloc || '').trim();
    const sap = MB.rows.filter(r => !transit(r) && keepSloc(r.sloc) && catOk(r.mat, r.sloc));
    const dates = sap.map(r => r.date).filter(Boolean).sort(), from = MB.R ? MB.R.from : dates[0] || '', to = MB.R ? MB.R.to : dates[dates.length - 1] || '';
    const revd = new Set(LED.map(r => r.reverses).filter(Boolean));   // a reversed movement (question 2) is not compared
    // Transfers compared too (Kim, 30 Nov, option A): the OUT side of each transfer; a bin move with no MB51 line is fine (green).
    // Kim, 14 Dec: app lines saved without SLOC take it from the same bin + material + batch in Stock On Hand (else same bin + material).
    const SKU = {}; D.stock.forEach(l => { if (!l.sloc) return; const b = String(l.bin).toUpperCase(), m = String(l.material).toUpperCase(); SKU[b + '|' + m + '|' + String(l.batch || '').toUpperCase()] = l.sloc; if (!SKU[b + '|' + m]) SKU[b + '|' + m] = l.sloc; });
    const stkSloc = r => { const b = String(r.bin || '').toUpperCase(), m = String(r.material || '').toUpperCase(); return SKU[b + '|' + m + '|' + String(r.batch || '').toUpperCase()] || SKU[b + '|' + m] || ''; };
    const app = LED.filter(r => (r.type === 'IN' || r.type === 'OUT' || r.type === 'TRANSFER OUT' || r.type === 'TRANSFER IN') && !revd.has(r.id) && (!from || String(r.date) >= from) && (!to || String(r.date) <= to) && (!fileSloc.size || !r.sloc || fileSloc.has(String(r.sloc))));
    // App side: one group per Reference + Material + Batch.
    const ag = {};
    // Transfers (Kim, 30 Nov): one row for the OUT bin and one for the IN bin of each transfer (by Transfer ID), so both qtys show.
    app.forEach(r => { const tr = /^TRANSFER/.test(r.type), tin = r.type === 'TRANSFER IN';
      const k = tr ? (tin ? 'TRI|' : 'TR|') + [nref(r.tid || r.id), nref(r.material), nref(r.batch)].join('|') : [nref(r.reference), nref(r.material), nref(r.batch), r.type].join('|');   // one row per type (Kim, 7 Dec: "split movement type by row")
      const g = ag[k] || (ag[k] = { tr: tr, tin: tin, ob: r.otherBin || '', ref: String((tr ? '' : r.reference) || ''), material: r.material, batch: r.batch, desc: r.desc, uom: String(r.uom || '').toUpperCase(), dir: r.type, bins: new Set(), sloc: r.sloc || stkSloc(r), when: '', qty: 0, n: 0, ar: [] });
      g.ar.push(r);
      g.qty = round3(g.qty + (Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0)); g.n++; if (r.bin) g.bins.add(r.bin);
      const w = (r.date || '') + ' ' + (r.time || ''); if (!g.when || w < g.when) g.when = w; });
    // SAP side index: every reference-like value of a line + material (+ batch).
    const ix = {}, ixm = {}, add = (o, k, i) => { (o[k] = o[k] || []).push(i); };
    sap.forEach((r, i) => { new Set([r.ref, r.doc, r.po, r.ord].map(nref).filter(Boolean)).forEach(v => { add(ix, [v, nref(r.mat), nref(r.batch)].join('|'), i); add(ixm, v + '|' + nref(r.mat), i); }); });
    const used = new Set(), out = [];
    const sapInfo = ids => { const L = ids.map(i => sap[i]); return { sapQty: round3(L.reduce((a, r) => a + r.qty, 0)), post: Array.from(new Set(L.map(r => r.date))).sort().join(', '), doc: Array.from(new Set(L.map(r => r.doc).filter(Boolean))).join(', '),
      mvt: Array.from(new Set(L.map(r => r.mvt).filter(Boolean))).sort().join(', '), sbatch: Array.from(new Set(L.map(r => r.batch))).join(', '), ssloc: Array.from(new Set(L.map(r => r.sloc).filter(Boolean))).join(', ') }; };
    Object.keys(ag).forEach(k => {
      const g = ag[k], r0 = nref(g.ref), m0 = nref(g.material);
      let ids = r0 ? (ix[[r0, m0, nref(g.batch)].join('|')] || []).filter(i => !used.has(i)) : [], batchOk = true;
      if (!ids.length && r0) { ids = (ixm[r0 + '|' + m0] || []).filter(i => !used.has(i)); batchOk = false; }
      if (!g.tr && ids.length) { const sg = ids.filter(i => g.dir === 'IN' ? sap[i].qty > 0 : sap[i].qty < 0); if (sg.length) ids = sg; }   // IN takes + lines, OUT takes - lines
      const base = { key: k, when: g.when, ref: g.tr ? String(g.ar[0].reference || g.ar[0].tid || '') : g.ref, material: g.material, batch: g.batch, desc: g.desc, uom: g.uom, bin: Array.from(g.bins).join(', ') + (g.tr && g.ob ? (g.tin ? ' ← ' : ' → ') + g.ob : ''), sloc: g.sloc, appQty: g.qty, ar: g.ar, sl: [] };
      if (!ids.length) { out.push(Object.assign(base, { sapQty: null, post: '', doc: '', mvt: '', diff: g.tr ? 0 : g.qty, res: g.tr ? 'bin' : 'app' })); return; }
      ids.forEach(i => used.add(i));
      const s = sapInfo(ids), diff = round3(g.qty - s.sapQty);
      // SLoc (Kim, 30 Nov: "why there is no sloc"): app lines often have no SLOC, so the matched MB51 line gives it.
      out.push(Object.assign(base, s, { sloc: g.sloc || s.ssloc, sl: ids.map(i => sap[i]), uom: g.uom || sap[ids[0]].uom, diff: diff, res: diff ? 'qty' : 'ok', note: batchOk ? '' : 'batch', sbatch: batchOk ? '' : s.sbatch }));
    });
    // App type (Kim, 30 Nov): Stock IN / Stock OUT / Transfer from the app; for lines only in SAP, read from the movement type.
    const sapType = r => (/^3[0-2]\d$/.test(String(r.mvt)) ? 'TRANSFER' : r.qty >= 0 ? 'IN' : 'OUT');
    const rest = {};
    sap.forEach((r, i) => { if (used.has(i)) return; const k = [nref(r.ref || r.doc), nref(r.mat), nref(r.batch), sapType(r)].join('|'); (rest[k] = rest[k] || []).push(i); });
    Object.keys(rest).forEach(k => { const L = rest[k].map(i => sap[i]), s = sapInfo(rest[k]);
      const st = D.stock.find(l => nref(l.material) === nref(L[0].mat) && nref(l.batch) === nref(L[0].batch)) || D.stock.find(l => nref(l.material) === nref(L[0].mat));
      out.push(Object.assign(s, { key: k, ar: [], sl: L, when: '', ref: L[0].ref || L[0].doc, material: L[0].mat, batch: L[0].batch, desc: L[0].desc || (st && st.desc) || '', uom: L[0].uom, bin: '', sloc: L[0].sloc, appQty: null, diff: round3(-s.sapQty), res: 'sap' })); });
    out.forEach(x => { x.atype = x.ar.length ? Array.from(new Set(x.ar.map(r => (/^TRANSFER/.test(r.type) ? 'TRANSFER' : r.type)))).join(', ') : Array.from(new Set(x.sl.map(sapType))).join(', ');
      x.atSap = !x.ar.length; x.day = String(x.post || '').split(', ')[0] || String(x.when || '').slice(0, 10);
      // Warehouse = the SLoc's WH Group (Warehouse tab). The bin list carries the Bin tab's "Warehouse" code (A111…), shown only if it is a WH group itself.
      const bw = x.bin ? whOf(x.bin.split(/, | [→←] /)[0]) : '';
      x.wh = (D.whSloc || {})[String(x.sloc || '').split(', ')[0].trim()] || (/^WH /.test(bw) ? bw : ''); x.grp = groupOf({ material: x.material, desc: x.desc }); x.grp2 = grp2Of(x.material);
      x.users = Array.from(new Set(x.ar.map(r => String(r.user || '').split('@')[0]).concat(x.sl.map(r => r.user)).filter(Boolean))).join(', '); });
    const ord = { qty: 0, sap: 1, app: 2, ok: 3, bin: 4 };
    out.sort((a, b) => ord[a.res] - ord[b.res] || Math.abs(b.diff || 0) - Math.abs(a.diff || 0));
    return { list: out, from: from, to: to, nApp: app.length, nSap: sap.length, slocs: Array.from(fileSloc).filter(keepSloc).sort(), skipped: MB.rows.filter(r => !transit(r)).length - sap.length, transit: MB.rows.filter(transit).length };
  }
  const MBR = { cor: ['កែការបញ្ចូលខុស មិនត្រូវការ SAP', 'Correction · not in SAP', 'st-cor'], bin: ['ផ្លាស់ទីតាំង មិនត្រូវការ SAP', 'Bin move · no SAP needed', 'st-match'], ok: ['ត្រូវគ្នា', 'Matched', 'st-match'], qty: ['ចំនួនខុស', 'Qty different', 'st-var'], sap: ['មានតែក្នុង SAP', 'Only in SAP', 'st-sap'], app: ['មានតែក្នុងកម្មវិធី', 'Only in app', 'st-digital'] };
  // Row detail (Kim, 27 Nov: "click row to see the detail of transaction"): every app movement and every MB51 line behind the row.
  // Edit an app line from the MB51 pop-up (Kim, 7 Dec): the old line is reversed (kept) and the corrected one posted; qty 0 = reverse only.
  const revdSet = () => new Set(D.ledger.map(r => r.reverses).filter(Boolean));
  const fixable = r => /^(IN|OUT)$/.test(r.type) && !r.reverses && !revdSet().has(r.id);
  // GI confirmed (Kim, 7 Dec): its app lines are locked; only an admin can still edit them.
  const giKeyOf = x => [x.key].concat((x.lines || []).map(l => l.key)).find(k => { const g = k && GI.map[String(k).toUpperCase()]; return g && String(g.file || '').indexOf('CORRECTION | ') !== 0; }) || '';
  const isAdm = () => DEMO || !!(S.user && S.user.admin);
  function fixForm(bg, x, r, tr) {
    const old = bg.querySelector('.fixrow'); if (old) old.remove();
    const q0 = (Number(r.qtyIn) || 0) + (Number(r.qtyOut) || 0), row = document.createElement('tr'); row.className = 'fixrow';
    row.innerHTML = `<td colspan="14"><form class="fixf"><b>✎ ${esc(r.id)} · ${esc(tLabel(rowType(r)))} · ${esc(r.bin)}</b>
      <label>${T('ប្រភេទ', 'Type')}<select name="type">${['IN', 'OUT'].map(t => `<option value="${t}"${r.type === t ? ' selected' : ''}>${esc(tLabel(t))}</option>`).join('')}</select></label>
      <label>${T('សម្ភារៈ', 'Material')}<input name="mat" list="fixMats" value="${esc(r.material || x.material || '')}" maxlength="40" autocomplete="off"><datalist id="fixMats">${(S.products || []).slice(0, 5000).map(p => `<option value="${esc(p.material)}">${esc(p.desc || '')}</option>`).join('')}</datalist></label>
      <label>${T('ឯកសារយោង', 'Reference')}<input name="ref" value="${esc(r.reference || '')}" maxlength="60"></label>
      <label>${T('ចំនួន', 'Qty')}<input name="qty" type="number" step="any" min="0" inputmode="decimal" value="${esc(q0)}"></label>
      <label>UoM<select name="uom">${Array.from(new Set([String(r.uom || 'PC').toUpperCase(), 'KG', 'PC', 'M', 'TON', 'BAG', 'ROL', 'SET', 'BOX'])).map(u => `<option${u === String(r.uom || 'PC').toUpperCase() ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
      <label class="grow">${T('មូលហេតុ', 'Reason')} *<input name="why" maxlength="200" placeholder="${esc(T('ឧ. វាយចំនួនខុស', 'e.g. wrong qty typed'))}"></label>
      <button class="btn sm" type="submit">💾 ${T('រក្សាទុក', 'Save')}</button><button class="btn sm ghost" type="button" data-cx>${T('បោះបង់', 'Cancel')}</button>
      <span class="muted">${T('ចំនួន 0 = លុបចលនា (Reverse)', 'Qty 0 = remove the movement (reverse)')}</span></form></td>`;
    tr.after(row);
    const f = row.querySelector('form'); f.why.focus();
    row.querySelector('[data-cx]').onclick = () => row.remove();
    f.onsubmit = async e => {
      e.preventDefault();
      // Kim, 17 Dec: Type, Material and UoM can be corrected too (the old line is reversed, the corrected one posted).
      const why = f.why.value.trim(), qty = Number(f.qty.value), ref = SC.refFix(f.ref.value), typ = f.type.value, mat = f.mat.value.trim().split(/\s/)[0], uom = f.uom.value;
      if (!mat) { f.mat.classList.add('need'); return; }
      if (!why) { f.why.classList.add('need'); return; }
      if (!(qty >= 0)) { f.qty.classList.add('need'); return; }
      if (qty > 0 && !SC.refOk(ref)) { f.ref.classList.add('need'); f.ref.title = T('១០ ខ្ទង់ ចាប់ផ្តើម 0081, 501 ឬ 510', '10 digits starting with 0081, 501 or 510'); return; }
      const mat0 = String(r.material || x.material || ''), uom0 = String(r.uom || 'PC').toUpperCase();
      if (qty === q0 && ref === String(r.reference || '') && typ === r.type && mat.toUpperCase() === mat0.toUpperCase() && uom === uom0) { row.remove(); return; }
      const pm = (S.products || []).find(p => String(p.material).toUpperCase() === mat.toUpperCase());
      const b = f.querySelector('button[type=submit]'); b.disabled = true; b.textContent = T('កំពុងរក្សាទុក…', 'Saving…');
      try {
        if (DEMO) throw new Error(T('សាកល្បង: មិនរក្សាទុក', 'Demo: not saved'));
        await SC.api('fixMove', { giKey: giKeyOf(x), requestId: 'fx' + Date.now() + Math.random().toString(36).slice(2, 8), id: r.id, reason: why, type: typ, bin: r.bin, material: mat,
          batch: mat.toUpperCase() !== mat0.toUpperCase() && String(r.batch || '').toUpperCase() === mat0.toUpperCase() ? mat : r.batch, sloc: r.sloc, uom: uom, desc: mat.toUpperCase() !== mat0.toUpperCase() ? (pm && pm.desc) || '' : r.desc, qty: qty, reference: ref, postDate: r.date });
        toast('✓ ' + T('បានកែ', 'Fixed') + ' ' + r.id); D.at = 0; loadLedger(true);
        bg.remove(); setTimeout(() => { if (S.view === 'moves') moves(); }, 50);
      } catch (er) { toast('⚠️ ' + (/Unknown action/i.test(er.message || er) ? T('សូម Admin បិទភ្ជាប់ Stock.gs ថ្មី', 'Ask the admin to re-paste the new Stock.gs') : errText(er))); b.disabled = false; b.textContent = '💾 ' + T('រក្សាទុក', 'Save'); }
    };
  }
  function mbDetail(x) {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg mbsheet-bg';
    const q = v => `<span class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtQty(Math.abs(v))}</span>`;
    const appQ = r => (Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0);
    bg.innerHTML = `<div class="sheet mbsheet" role="dialog" aria-modal="true" data-nocols><div class="sheet-top"><b>${esc(x.material)} · ${esc(x.desc)}</b><button type="button" class="icon-btn dark" data-close aria-label="Close">✕</button></div>
      <p class="muted">${T('ឯកសារយោង', 'Reference')} <b>${esc(x.ref || '—')}</b> · Batch <b>${esc(x.batch)}</b> · <span class="st ${MBR[x.res][2]}">${T(MBR[x.res][0], MBR[x.res][1])}</span>${x.note ? ` <span class="st st-var">${T('Batch ខុស', 'Batch different')} (MB51 ${esc(x.sbatch)})</span>` : ''}
        · ${T('កម្មវិធី', 'App')} <b>${x.appQty == null ? '—' : q(x.appQty)}</b> · MB51 <b>${x.sapQty == null ? '—' : q(x.sapQty)}</b> · ${T('ខុសគ្នា', 'Diff')} <b>${x.diff ? q(x.diff) : '0'}</b> ${esc(x.uom)}</p>
      <h4>📱 ${T('ចលនាក្នុងកម្មវិធី', 'App movements')} (${x.ar.length})</h4>
      ${x.ar.length ? `<div class="scroll"><table class="rep"><thead><tr><th>${T('ថ្ងៃ', 'Date')}</th><th>${T('ម៉ោង', 'Time')}</th><th>${T('លេខ', 'Txn ID')}</th><th>${T('ប្រភេទ', 'Type')}</th><th>${T('ទីតាំង', 'Bin')}</th><th>Batch</th><th>SLoc</th><th class="num">${T('ចំនួន', 'Qty')}</th><th>UoM</th><th>${T('ឯកសារយោង', 'Reference')}</th><th>${T('អ្នកប្រើ', 'User')}</th><th>${T('កំណត់សម្គាល់', 'Remark')}</th><th data-nosort></th></tr></thead><tbody>
        ${x.ar.map((r, ri) => `<tr data-ari="${ri}"><td>${esc(r.date)}</td><td>${esc(r.time)}${r.entered ? ` <span class="latemk" title="${esc(T('បញ្ចូលយឺត', 'Late entry') + ' · ' + r.entered + ' · ' + (r.user || ''))}">🕘</span>` : ''}</td><td class="mono">${esc(r.id)}</td><td>${esc(tLabel(rowType(r)))}</td><td class="mono">${esc(r.bin)}</td><td class="mono">${esc(r.batch)}</td><td>${esc(r.sloc)}</td><td class="num mono">${q(appQ(r))}</td><td>${esc(r.uom)}</td><td class="mono">${esc(r.reference)}</td><td>${esc(String(r.user || '').split('@')[0])}</td><td>${esc(r.remark || '')}</td><td>${fixable(r) && giKeyOf(x) && !isAdm() ? `<span class="muted" title="${esc(T('បានបញ្ជាក់ GI · មានតែអ្នកគ្រប់គ្រងអាចកែ', 'GI confirmed · only admins can edit'))}">🔒 GI</span>` : fixable(r) ? `<button type="button" class="btn sm" data-fix="${ri}">✎ ${T('កែ', 'Edit')}</button>` : revdSet().has(r.id) ? `<span class="muted">↶ ${T('បានកែ', 'fixed')}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="bad">${T('មិនមានក្នុងកម្មវិធី៖ គ្មាននរណាស្កេនចលនានេះទេ។', 'Not in the app: nobody scanned this movement.')}</p>`}
      <h4>🧾 MB51 (${x.sl.length})</h4>
      ${x.sl.length ? `<div class="scroll"><table class="rep"><thead><tr><th>${T('ថ្ងៃ Post', 'Posting date')}</th><th>${T('ម៉ោង', 'Time')}</th><th>Mat. doc</th><th>Mvt</th><th>${T('ប្រភេទ', 'Text')}</th><th>Batch</th><th>Plant</th><th>SLoc</th><th class="num">${T('ចំនួន', 'Qty')}</th><th>UoM</th><th>Reference</th><th>PO / Order</th><th>${T('អតិថិជន / អ្នកផ្គត់ផ្គង់', 'Customer / supplier')}</th><th>${T('អ្នកប្រើ SAP', 'SAP user')}</th></tr></thead><tbody>
        ${x.sl.map(r => `<tr><td>${esc(r.date)}</td><td>${esc(r.time)}</td><td class="mono">${esc(r.doc)}</td><td>${esc(r.mvt)}</td><td>${esc(r.text)}</td><td class="mono">${esc(r.batch)}</td><td>${esc(r.plant)}</td><td>${esc(r.sloc)}</td><td class="num mono">${q(r.qty)}</td><td>${esc(r.uom)}</td><td class="mono">${esc(r.ref)}</td><td class="mono">${esc(r.po || r.ord)}</td><td>${esc(r.cust)}</td><td>${esc(r.user)}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="bad">${T('មិនមានក្នុង MB51៖ មិនទាន់ post ក្នុង SAP (ឬឯកសារយោងខុស)។', 'Not in MB51: not posted in SAP yet (or the reference is different).')}</p>`}
      ${x.res !== 'ok' || x.note ? (c => `<div class="mbwhy"><b>${T('មូលហេតុខុសគ្នា', 'Reason for variance')}</b>${c ? ` <span class="muted">· ${esc(c['Case ID'])} · ${esc(lbl(VST, c.Status))}</span>` : ''}
        <div class="mbwhy-row"><label>${T('មូលហេតុ', 'Reason')}<select id="mbRsn"><option value="">—</option>${RSN.map(r => `<option value="${esc(r[0])}"${c && c.Reason === r[0] ? ' selected' : ''}>${esc(T(r[1], r[0]))}</option>`).join('')}</select></label>
        <label class="grow">${T('កំណត់សម្គាល់', 'Remark')}<input id="mbRmk" type="text" maxlength="300" value="${esc(c ? c.Remark : '')}"></label></div>
        <button type="button" class="btn sm" id="mbWhySave">💾 ${T('រក្សាទុកការខុសគ្នា', 'Save variance')}</button> <span class="muted">${T('ទៅ 📉 ប្រវត្តិខុសគ្នា', 'Goes to 📉 Variance history')}</span></div>`)(openCase('mb51', x.key)) : ''}</div>`;
    const onKey = e => { if (e.key === 'Escape') shut(); };
    const shut = () => { bg.parentNode && bg.parentNode.removeChild(bg); document.removeEventListener('keydown', onKey); };
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-close]')) shut(); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    bg.querySelectorAll('[data-fix]').forEach(b => { b.onclick = () => fixForm(bg, x, x.ar[Number(b.dataset.fix)], b.closest('tr')); });
    const sv = bg.querySelector('#mbWhySave');
    if (sv) sv.onclick = async () => {
      const reason = bg.querySelector('#mbRsn').value, remark = bg.querySelector('#mbRmk').value.trim();
      if (!reason) { bg.querySelector('#mbRsn').classList.add('need'); return; }
      const res = mbCompare(), at = res.from + ' → ' + res.to;
      const p = { file: MB.name, at: at, level: 'mb51', lines: res.list.length, match: res.list.filter(y => y.res === 'ok').length, matched: [],
        rows: [{ key: x.key, bin: x.bin, material: x.material, batch: x.batch, sloc: x.sloc, desc: x.desc, uom: x.uom, digital: x.appQty, sap: x.sapQty, variance: x.diff, status: MBR[x.res][1], reason: reason, remark: remark }] };
      sv.disabled = true; sv.textContent = T('កំពុងរក្សាទុក…', 'Saving…');
      try { DEMO ? demoVarSave(p) : await SC.api('varSave', p); toast(T('បានរក្សាទុក', 'Saved')); VR.at = 0; loadVar('moves', true); shut(); if (S.view === 'moves') moves(); }
      catch (e) { toast(errText(e)); sv.disabled = false; sv.textContent = '💾 ' + T('រក្សាទុកការខុសគ្នា', 'Save variance'); }
    };
  }
  // Point 14: last GI confirmation, app lines still not in SAP and the oldest of them.
  function mbInfo(L, giOf) {
    const g = Object.values(GI.map).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    const n = g ? Object.values(GI.map).filter(x => x.at === g.at).length : 0;
    const app = L.filter(x => x.res === 'app' && !giOf(x)), old = app.map(x => x.when).filter(Boolean).sort()[0];
    return `<span class="mbinfo">${g ? `🕘 ${T('GI ចុងក្រោយ', 'Last GI confirmed')} <b>${esc(String(g.at).slice(5))}</b> ${T('ដោយ', 'by')} ${esc(g.by || '')} (${n})` : `🕘 ${T('មិនទាន់មាន GI', 'No GI confirmed yet')}`}
      · ${T('មិនទាន់ក្នុង SAP', 'App not in SAP yet')} <b class="${app.length ? 'out' : ''}">${app.length}</b>${old ? ` · ${T('ចាស់បំផុត', 'oldest')} <b>${esc(String(old).slice(5, 16))}</b>` : ''}</span>`;
  }
  // Wrong-input corrections (Kim, 30 Nov): an OUT + IN made in the app only to fix a wrong material / batch never reach SAP.
  // Ticked lines can be marked "Correction"; saved in the same GI Reconciliation tab (MB51 File starts with CORRECTION |).
  const COR = 'CORRECTION | ';
  async function giConfirm(list, cor) {
    const p = { file: (cor ? COR : '') + MB.name, lines: list.map(x => ({ key: x.key, post: x.post, ref: x.ref, doc: x.doc, mvt: x.mvt, material: x.material, desc: x.desc, batch: x.batch, bin: x.bin, sloc: x.sloc,
      appQty: x.appQty, sapQty: x.sapQty, diff: x.diff, uom: x.uom, result: cor ? 'Correction (not in SAP)' : MBR[x.res][1], remark: cor ? 'Wrong input correction' : x.note ? 'Batch different' : '' })) };
    const b = $(cor ? '#corBtn' : '#giBtn'); if (b) { b.disabled = true; b.textContent = T('កំពុងរក្សាទុក…', 'Saving…'); }
    try {
      const r = DEMO ? (() => { const at = nowStamp(); let n = 0; p.lines.forEach(l => { const k = l.key.toUpperCase(); if (!D.gi[k]) { D.gi[k] = { key: k, at: at, by: 'Demo', file: p.file }; n++; } }); return { added: n }; })()
        : await SC.api('giConfirm', p);
      if (!DEMO) { const at = r.at || nowStamp(); p.lines.forEach(l => { const k = l.key.toUpperCase(); if (!GI.map[k]) GI.map[k] = { key: k, at: at, by: r.by || '', file: p.file }; }); }
      MB.tick = new Set();
      toast(cor ? T(`បានសម្គាល់ថាកែកំហុស ${r.added} ជួរ`, `Marked as correction: ${r.added} lines`) : T(`បានបញ្ជាក់ GI ${r.added} ជួរ`, `GI confirmed: ${r.added} lines`));
    } catch (e) { toast(errText(e)); }
    moves();
  }
  // SAP check day picker (Kim, 5 Dec mockup https://claude.ai/artifact/JygaAJg6ye7b17GKELbc8j, "the same as Movement").
  function sapBins(x, day) {
    if (!x) return;
    const U = v => String(v == null ? '' : v).trim().toUpperCase(), dt = lineDates();
    const base = stockAt(day === dAgo(0) ? '' : day, 'sap') || D.stock;
    const L = base.filter(l => U(l.material) === U(x.o.material) && ['bin', 'batch', 'sloc'].every(f => x.o[f] == null || x.o[f] === '' || U(l[f]) === U(x.o[f])) && Number(l.book))
      .map(l => { const k = lineKey(l), c = dt.cr[k] || {}, cnt = l.counted != null && l.counted !== '' ? l.counted : c.counted;
        return Object.assign({}, l, { wh: whOf(l.bin), zone: zoneOf(l.bin), sd: dt.sd[k] || '', cd: l.countDate || dt.cd[k] || '', cnt: cnt == null || cnt === '' ? null : Number(cnt), by: l.countedBy || String(c.by || '').split('@')[0] }); })
      .sort((a, b) => String(a.bin).localeCompare(String(b.bin)));
    L.forEach(l => { l.cva = l.cnt == null ? null : SC.round3(l.cnt - (Number(l.book) || 0)); });
    const sum = f => SC.round3(L.reduce((a, l) => a + (Number(l[f]) || 0), 0));
    const sg = v => (v == null ? '' : `<span class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${v > 0 ? '+' : ''}${fmtQty(v)}</span>`);
    const bg = document.createElement('div');
    bg.className = 'sheet-bg mbsheet-bg';
    bg.innerHTML = `<div class="sheet mbsheet" role="dialog" aria-modal="true" data-nocols><div class="sheet-top"><b>${esc(x.o.material)} · ${esc(x.desc || '')}</b><button type="button" class="icon-btn dark" data-close aria-label="Close">✕</button></div>
      <p class="muted">${esc(dmy(day))} · ${T('កាតស្តុក', 'Digital')} <b>${x.digital == null ? '—' : fmtQty(x.digital)}</b> · ${T('រាប់បាន', 'Counted')} <b>${x.cnt == null ? '—' : fmtQty(x.cnt)}</b> · SAP <b>${x.sap == null ? '—' : fmtQty(x.sap)}</b> · ${T('ខុសគ្នា', 'Variance')} <b>${sg(x.variance)}</b> ${esc(x.uom || '')}</p>
      <div class="scroll"><table class="rep mbtbl"><thead><tr><th>${T('ទីតាំង', 'Bin')}</th><th>${T('ឃ្លាំង', 'Warehouse')}</th><th>${T('តំបន់', 'Zone')}</th><th>Batch</th><th>SLoc</th><th class="num">${T('ស្តុកកម្មវិធី', 'App stock')}<small class="thd">${esc(dm(day))}</small></th><th>UoM</th><th>${T('ថ្ងៃចូលស្តុក', 'Stock Date')}</th><th>${T('ថ្ងៃរាប់', 'Count Date')}</th><th class="num">${T('រាប់ចុងក្រោយ', 'Last counted')}</th><th class="num">${T('រាប់ − កម្មវិធី', 'Count − App')}</th><th>${T('រាប់ដោយ', 'Counted by')}</th></tr></thead><tbody>
      ${L.map(l => `<tr class="go" data-b="${esc(l.bin)}"><td class="mono">${esc(l.bin)}</td><td>${esc(l.wh)}</td><td>${esc(l.zone)}</td><td class="mono">${esc(l.batch || '')}</td><td>${esc(l.sloc || '')}</td><td class="num mono">${fmtQty(l.book)}</td><td>${esc(l.uom)}</td><td>${esc(l.sd || '—')}</td><td>${l.cd ? esc(l.cd) : `<span class="pill never">${T('មិនទាន់រាប់', 'Never')}</span>`}</td><td class="num mono">${l.cnt == null ? '' : fmtQty(l.cnt)}</td><td class="num mono">${sg(l.cva)}</td><td>${esc(l.by || '')}</td></tr>`).join('') || `<tr><td colspan="12" class="muted">${T('គ្មានស្តុកក្នុងកម្មវិធីនៅថ្ងៃនេះ', 'No app stock on this date')}</td></tr>`}</tbody>
      <tfoot><tr class="gtot"><th>${T('សរុបរួម', 'Grand total')} (${L.length})</th>${'<th></th>'.repeat(4)}<th class="num mono">${fmtQty(sum('book'))}</th><th></th><th></th><th></th><th class="num mono">${L.some(l => l.cnt != null) ? fmtQty(sum('cnt')) : ''}</th><th class="num mono">${L.some(l => l.cnt != null) ? sg(sum('cva')) : ''}</th><th></th></tr></tfoot></table></div>
      <p class="muted">${T('ចុចលើជួរ ដើម្បីបើកទីតាំង។', 'Tap a row to open the bin.')}</p></div>`;
    const onKey = e => { if (e.key === 'Escape') shut(); };
    const shut = () => { bg.parentNode && bg.parentNode.removeChild(bg); document.removeEventListener('keydown', onKey); };
    bg.onclick = e => { const r = e.target.closest('tr.go[data-b]'); if (r) { shut(); openBin(r.dataset.b); return; } if (e.target === bg || e.target.closest('[data-close]')) shut(); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
  }
  function sapPick(inHead) {
    if (DEMO) return '';
    const d = R.want || R.fdate || dAgo(1), near = R.miss ? ['mb52', 'ewm'].map(k => odNear(k, R.miss)).filter(Boolean).sort((a, b) => Math.abs(new Date(a) - new Date(R.miss)) - Math.abs(new Date(b) - new Date(R.miss)))[0] : '';
    const q = [['today', T('ថ្ងៃនេះ', 'Today'), d === dAgo(0)], ['yest', T('ម្សិលមិញ', 'Yesterday'), d === dAgo(1)], ['prev', '‹ ' + T('ថ្ងៃមុន', 'Day before'), false], ['next', T('ថ្ងៃបន្ទាប់', 'Next day') + ' ›', false]];
    // Kim, 14 Dec (mockup https://claude.ai/artifact/LsiJUzn3DEddUnzsvuv8g1, option C): ‹ date › + a small Quick dropdown + Compare, all one height.
    return `<div class="sappick sapbar${inHead ? ' sapin' : ''}"><span class="sapseg"><button type="button" data-sapq="prev" title="${esc(T('ថ្ងៃមុន', 'Day before'))}" aria-label="${esc(T('ថ្ងៃមុន', 'Day before'))}">‹</button><input type="date" id="sapD" value="${esc(d)}" max="${dAgo(0)}" title="${esc(T('ថ្ងៃស្តុក', 'Stock date'))}"><button type="button" data-sapq="next" title="${esc(T('ថ្ងៃបន្ទាប់', 'Next day'))}" aria-label="${esc(T('ថ្ងៃបន្ទាប់', 'Next day'))}">›</button></span>
      <select id="sapQ" class="sapsel" aria-label="${esc(T('រហ័ស', 'Quick'))}">${q[0][2] || q[1][2] ? '' : `<option value="" selected>${T('រហ័ស…', 'Quick…')}</option>`}${q.slice(0, 2).map(o => `<option value="${o[0]}"${o[2] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>
      <button type="button" class="fb-show" id="sapGo"${OD.busy ? ' disabled' : ''}>⇄ ${T('ប្រៀបធៀប', 'Compare')}</button>
      ${OD.busy ? `<span class="muted">⏳ ${T('កំពុងបើកឯកសារ ' + OD_L[OD.busy], 'Opening the ' + OD_L[OD.busy] + ' file')}…</span>` : ''}${OD.err ? `<span class="bad">⚠️ ${esc(OD.err)}</span>` : ''}
      ${R.miss ? `<div class="mbmiss">⚠️ ${T('គ្មានឯកសារ MB52 សម្រាប់ថ្ងៃ ', 'No MB52 file for ')}${esc(dmy(R.miss))} ${T('ក្នុង Report Source Data។', 'in Report Source Data.')}${near ? ` <button type="button" class="fb-btn" id="sapNear" data-d="${esc(near)}">${T('ប្រើ', 'Use')} ${esc(dmy(near))} (${T('ជិតបំផុត', 'nearest')})</button>` : ''}</div>` : ''}</div>`;
  }
  // SAP check Daily Report PDF (Kim, 5 Dec mockup "STOCK COUNT REPORT"): the lines shown (filters + Variances only), grouped by
  // Material Group L3 with a subtotal per UoM, Needs attention, signatures. Same print page as the Movement report (⬇ PDF, ✉ email).
  function sapPdf(res, shown, o) {
    const w = window.open('', '_blank');
    if (!w) { toast(T('សូមអនុញ្ញាត pop-up', 'Please allow pop-ups')); return; }
    const U = v => String(v == null ? '' : v).trim().toUpperCase();
    const grpOf = x => { const p = (S.products || []).find(q => U(q.material) === U(x.o.material)); return (p && (p.group3 || p.group2 || p.group)) || groupOf({ material: x.o.material, desc: x.desc }) || T('ផ្សេងៗ', 'Other'); };
    const n = v => (v == null ? '—' : (v < 0 ? '−' : '') + fmtQty(Math.abs(round3(v)))), sg = v => (v > 0 ? '+' : '') + n(v);
    const pc = (v, q) => (q ? (Math.round(v / Math.abs(q) * 1000) / 10) + '%' : v ? (v > 0 ? '+100%' : '−100%') : '');
    const extra = res.level.filter(k => k !== 'material'), lab = k => (FIELDS.find(f => f[0] === k) || [k, k])[1];
    const day = R.fdate || R.asof || dAgo(0), dd = x => { const t = new Date(x + 'T12:00:00'); return `${('0' + t.getDate()).slice(-2)}-${t.toLocaleString('en-US', { month: 'short' })}-${t.getFullYear()}`; };
    const nowS = (t => `${('0' + t.getDate()).slice(-2)}-${t.toLocaleString('en-US', { month: 'short' })}-${t.getFullYear()} ${('0' + t.getHours()).slice(-2)}:${('0' + t.getMinutes()).slice(-2)}`)(new Date());
    const slocs = Array.from(new Set(shown.map(x => x.o.sloc).filter(Boolean))).sort().join(', ') || '—';
    const rows = shown.map(x => Object.assign({ g: grpOf(x) }, x)).sort((a, b) => a.g.localeCompare(b.g) || String(a.uom).localeCompare(String(b.uom)) || String(a.o.material).localeCompare(String(b.o.material)));
    const ncol = 10 + extra.length, SLc = { match: 'ok', var: 'bad', sap: 'bad', digital: 'bad' };
    const sum = L => { const t = {}; L.forEach(x => { const u = U(x.uom), z = t[u] || (t[u] = { a: 0, s: 0, v: 0, ok: 0, bad: 0, n: 0 }); z.a += Number(x.digital) || 0; z.s += Number(x.sap) || 0; z.v += Number(x.variance) || 0; z.n++; if (x.status === 'match') z.ok++; else z.bad++; }); return t; };
    const tot = (t, lbl, cls) => Object.keys(t).sort().map(u => { const z = t[u]; return `<tr class="${cls}"><td colspan="${2 + extra.length}">${lbl} ${esc(u)} (${z.n})</td><td>${esc(u)}</td><td class="r">${n(z.a)}</td><td class="r">${n(z.s)}</td><td class="r">${sg(round3(z.v))}</td><td class="r">${pc(z.v, z.s)}</td><td>${z.bad ? `<span class="bad">⚠ ${z.bad}</span> · ` : ''}<span class="ok">✓ ${z.ok}</span></td><td></td><td></td></tr>`; }).join('');
    const th = `<tr>${extra.map(k => `<th>${esc(lab(k))}</th>`).join('')}<th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>UoM</th><th class="r">${T('ស្តុកជាក់ស្តែង', 'Phy. Stock')}</th><th class="r">SAP<br>${esc(day.slice(8, 10) + '/' + day.slice(5, 7))}</th><th class="r">${T('ខុសគ្នា', 'Variance')}</th><th class="r">%</th><th>${T('លទ្ធផល', 'Result')}</th><th>${T('មូលហេតុ', 'Reason')}</th><th>${T('កំណត់សម្គាល់', 'Remark')}</th></tr>`;
    const line = x => `<tr>${extra.map(k => `<td class="m">${esc(x.o[k] == null ? '' : x.o[k])}</td>`).join('')}<td class="m">${esc(x.o.material)}</td><td>${esc(x.desc)}</td><td>${esc(x.uom)}</td><td class="r">${n(x.digital)}</td><td class="r">${n(x.sap)}</td><td class="r b ${x.variance < 0 ? 'out' : x.variance > 0 ? 'in' : ''}">${sg(x.variance)}</td><td class="r">${x.status === 'match' ? '' : pc(x.variance, x.sap)}</td><td class="${SLc[x.status]}">${esc(T(SL[x.status][0], SL[x.status][1]))}</td><td>${esc(o.rsnOf(x) ? lbl(RSN, o.rsnOf(x)) : '')}</td><td>${esc(o.rmkOf(x))}</td></tr>`;
    const gs = Array.from(new Set(rows.map(x => x.g)));
    const body = gs.map(g => { const L = rows.filter(x => x.g === g); return `<tr class="gh"><td colspan="${ncol}">${esc(g)}</td></tr>` + L.map(line).join('') + tot(sum(L), T('សរុប', 'Subtotal') + ' ' + esc(g), 'st'); }).join('') || `<tr><td colspan="${ncol}" class="mu">${T('គ្មានទិន្នន័យ', 'No data')}</td></tr>`;
    const vars = rows.filter(x => x.status !== 'match'), noR = vars.filter(x => !o.rsnOf(x)), often = vars.filter(x => { const c = openCase(o.lv, x.key); return c && Number(c.Times) >= 3; });
    const big = vars.slice().sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance))[0];
    const att = [vars.length ? `<li><b>${vars.length}</b> ${T('ជួរខុសគ្នា', 'lines with a variance')}, <b>${noR.length}</b> ${T('មិនទាន់មានមូលហេតុ', 'without a reason yet')}</li>` : '',
      often.length ? `<li><b>${often.length}</b> ${T('ឃើញ ៣ ដង ឬច្រើនជាងនេះ', 'seen 3 times or more')}</li>` : '',
      big ? `<li>${T('ធំបំផុត', 'Biggest')}: ${esc(big.o.material)} ${esc(big.desc)} (${sg(big.variance)} ${esc(big.uom)})</li>` : ''].join('');
    const src = R.od ? 'SAP-' + (R.kind || 'mb52') + '-' + R.fdate : R.name;
    const title = 'Stock Count Report ' + day;
    const report = rptHead('STOCK COUNT REPORT', `<b>${T('ថ្ងៃស្តុក', 'Stock Date')}:</b> ${esc(dd(day))} | <b>SLoc:</b> ${esc(slocs)} · ${T('តាម', 'By')} ${esc(o.lvName)}`, '__LOGO__')
      + `<table class="rp"><thead>${th}</thead><tfoot class="sgsp"><tr><td colspan="20"></td></tr></tfoot><tbody>${body}${tot(sum(rows), T('សរុបរួម', 'Grand total'), 'gt')}</tbody></table>
<h2>⚠ ${T('ត្រូវពិនិត្យ', 'Needs attention')}</h2>${att ? `<ul class="att">${att}</ul>` : `<p class="ok">✓ ${T('គ្មានបញ្ហា — ទាំងអស់ត្រូវគ្នានឹង SAP', 'Nothing to check: everything matches SAP')}</p>`}
<table class="sg"><tr>${rptSign(T('រៀបចំដោយ', 'Prepared by'))}${rptSign(T('ពិនិត្យដោយ', 'Checked by'))}${rptSign(T('អនុម័តដោយ', 'Approved by'))}</tr></table>
${rptFoot('Physical Stock Count › Count vs SAP · ' + src, nowS)}`;
    const t = sum(rows), me = (S.user && S.user.name) || '';
    const subj = `Stock Count Report · ${dd(day)} · SLoc ${slocs}`;
    const bodyTxt = ['Dear Colleagues,', '', `Please find attached the **Stock Count Report** for **${dd(day)}** (SLoc ${slocs}, by ${o.lvName}).`, '', 'Summary',
      `- Lines: ${rows.length} (${rows.length - vars.length} match, ${vars.length} variance)`].concat(Object.keys(t).sort().map(u => `- ${u}: app ${n(t[u].a)} vs SAP ${n(t[u].s)}, variance ${sg(round3(t[u].v))} (${pc(t[u].v, t[u].s)})`))
      .concat(['', `Without a reason yet: ${noR.length}`, '', 'Best regards,', 'Inventory Controller']).join('\n');
    const logo = new URL('../icons/isi-steel-logo.png', location.href).href;
    fetch(logo).then(r => r.blob()).then(b => new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(logo); fr.readAsDataURL(b); }), () => logo)
      .then(src2 => rptWrite(w, { title: title, css: RPT_CSS, report: report.replace('__LOGO__', src2), subj: subj, body: bodyTxt, bar: 'Stock Count Report · ' + dd(day), foot: ['Physical Stock Count › Count vs SAP · ' + src, T('បោះពុម្ព', 'Printed') + ': ' + nowS] }));
  }
  // Shared by the A4 reports (Movements › MB51 and SAP check, Kim 5 Dec mockups): header, signatures, footer and the print page with ⬇ PDF + ✉ Send email.
  const RPT_CSS = `@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{margin:0;font-family:"Noto Sans Khmer",Arial,sans-serif;color:#14213d;font-size:10.5px}
.hd{border-bottom:3px solid #011e41;margin-bottom:10px}.hd td{border:0;padding:0 0 8px;vertical-align:middle}.hd img{height:42px;margin-right:12px}.hd h1{font-size:18px;margin:0}.hd .i{text-align:right;line-height:1.5}
table{width:100%;border-collapse:collapse;font-size:10.5px}td,th{font-size:inherit}th{background:#011e41;color:#fff;text-align:left;padding:5px 6px;-webkit-print-color-adjust:exact;print-color-adjust:exact}td{padding:4px 6px;border-bottom:1px solid #e5e9ef}.rp td{padding:1px 6px;line-height:1.25}
.rp tbody tr:nth-child(even){background:#f7f9fc}.r{text-align:right;white-space:nowrap}.m{font-family:monospace}.b{font-weight:700}.in{color:#15803d}.out{color:#dc2626}.ok{color:#15803d;font-weight:700}.bad{color:#c2410c;font-weight:700}.mu{color:#6b7280}
tr.gh td{background:#dbe4ef;font-weight:800;color:#011e41;font-size:11.5px;padding-top:4px;-webkit-print-color-adjust:exact;print-color-adjust:exact}tr.st td{background:#f1f5f9;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact}tr.gt td{background:#e8f1fb;font-weight:800;border-top:2px solid #011e41;-webkit-print-color-adjust:exact;print-color-adjust:exact}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}
h2{font-size:13px;color:#011e41;margin:14px 0 6px}.att{border:1px solid #fde2c8;background:#fff7ed;border-radius:6px;padding:6px 10px 6px 24px;margin:0;line-height:1.7;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sg{margin-top:40px;page-break-inside:avoid}.sg td{border:0;width:33%;padding:0 20px;vertical-align:top}.ln{border-top:1px solid #14213d;margin-bottom:4px}.sg .mu{line-height:1.7}.sgsp{display:none}.ft td{border:0;font-size:9px;color:#6b7280;padding:10px 0 0}.ft b,.ft .pr{color:#14213d;font-size:10.5px}`;
  const rptHead = (title, sub, logo) => `<table class="hd"><tr><td><h1>${title}</h1><div>${sub}</div></td><td style="text-align:right;width:1%"><img src="${logo}" alt="ISI STEEL" style="margin:0"></td></tr></table>`;
  const rptSign = (r, nm, dt) => `<td><b>${r}</b><div class="mu">${T('ឈ្មោះ', 'Name')}:${nm ? ' <span style="color:#14213d">' + esc(nm) + '</span>' : ''}<br>${T('ថ្ងៃ', 'Date')}:${dt ? ' <span style="color:#14213d">' + esc(dt) + '</span>' : ''}</div></td>`;
  const rptFoot = (src, printed) => `<table class="ft"><tr><td>${esc(src)}</td><td style="text-align:right"><b>${T('បោះពុម្ព', 'Printed')}:</b> <span class="pr">${esc(printed)}</span></td></tr></table>`;
  // Kim, 5 Dec: the browser's own print line ("about:blank", empty date) is replaced by the report's footer on every page:
  // source bottom-left, Printed + page n/N bottom-right (CSS page margin boxes, Chrome / Edge).
  const cssStr = v => '"' + String(v || '').replace(/["\\]/g, '').replace(/[\r\n]+/g, ' ') + '"';
  const pageFoot = o => (o.foot ? `@page{@top-left{content:""}@top-center{content:""}@top-right{content:${cssStr(o.title)};font:9px Arial,sans-serif;color:#6b7280}@bottom-left{content:${cssStr(o.foot[0])};font:9px Arial,sans-serif;color:#6b7280}@bottom-center{content:""}@bottom-right{content:${cssStr(o.foot[1] + '   ')} counter(page) "/" counter(pages);font:9px Arial,sans-serif;color:#14213d}}` : '');
  // Email message helpers (Kim, 7 Dec): headings ("Summary", "Needs attention") in bold; Outlook body like Inbound (banner, "- Label: value" table).
  const mailHead = (L, i) => { const l = String(L[i] || '').trim(); if (!l || l.length > 40 || /^[-•]/.test(l) || /,$/.test(l)) return false;
    for (let j = i + 1; j < L.length; j++) { const n = String(L[j]).trim(); if (n) return /^[-•]\s/.test(n); } return false; };
  // **text** in the e-mail = bold (Kim, 9 Dec): shown bold in the editor, the Outlook draft and the sent e-mail.
  const mailB = h => String(h).replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>');
  const mailEdHtml = text => { const L = String(text || '').split(/\r?\n/); return L.map((l, i) => (mailHead(L, i) ? '<b>' + esc(l) + '</b>' : mailB(esc(l)))).join('<br>'); };
  function rptMailHtml(title, text) {
    const font = 'font-family:Arial,sans-serif;', cell = 'padding:5px 10px;border:1px solid #d6dee8;font-size:13px;' + font, out = [];
    let rows = [], para = [];
    const flushRows = () => { if (rows.length) out.push('<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 12px;min-width:420px">' + rows.join('') + '</table>'); rows = []; };
    const flushPara = () => { if (para.length) out.push('<p style="margin:0 0 12px">' + para.join('<br>') + '</p>'); para = []; };
    const L = String(text || '').split(/\r?\n/);
    L.forEach((line, i) => { const m = line.match(/^\s*[-*•]\s+(.*)$/);
      if (m) { flushPara(); const kv = m[1].match(/^([^:]{1,60}):\s*(.*)$/);
        rows.push(kv ? `<tr><td bgcolor="#f2f5f9" style="${cell}background:#f2f5f9;font-weight:bold;white-space:nowrap">${esc(kv[1])}</td><td style="${cell}">${mailB(esc(kv[2]))}</td></tr>` : `<tr><td colspan="2" style="${cell}">${mailB(esc(m[1]))}</td></tr>`); }
      else if (!line.trim()) { flushRows(); flushPara(); }
      else if (mailHead(L, i)) { flushRows(); flushPara(); out.push(`<p style="margin:0 0 4px;font-weight:bold">${esc(line.trim().replace(/\*\*/g, '').replace(/:$/, ''))}</p>`); }
      else { flushRows(); para.push(mailB(esc(line))); } });
    flushRows(); flushPara();
    const banner = `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:14px"><tr><td bgcolor="#011e41" style="background:#011e41;padding:12px 16px;${font}color:#ffffff"><div style="font-size:12px;color:#c9d3e0">ISI STEEL · Stock Count</div><div style="font-size:18px;font-weight:bold;color:#ffffff">${esc(title)}</div></td></tr></table>`;
    return `<div style="${font}font-size:14px;line-height:1.5;color:#011e41;max-width:680px">${banner}${out.join('')}</div><br>`;
  }
  // An unsent e-mail file (same as Inbound): Outlook opens it as a draft with the PDF attached.
  function rptEml(to, cc, subject, body, pdf, html) {
    const b64 = str => btoa(unescape(encodeURIComponent(str))), wrap = x => x.replace(/.{1,76}/g, '$&\r\n');
    const k = 'isteel-' + Date.now().toString(36), a = k + '-alt';
    return ['To: ' + to.join(', '), cc.length ? 'Cc: ' + cc.join(', ') : '', 'Subject: =?UTF-8?B?' + b64(subject) + '?=', 'X-Unsent: 1', 'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="' + k + '"', '', '--' + k, 'Content-Type: multipart/alternative; boundary="' + a + '"', '', '--' + a,
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(body)), '--' + a,
      'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' + html + '</body></html>')), '--' + a + '--', '--' + k,
      'Content-Type: ' + (pdf.type || 'application/pdf') + '; name="' + pdf.name + '"', 'Content-Disposition: attachment; filename="' + pdf.name + '"', 'Content-Transfer-Encoding: base64', '', wrap(pdf.b64), '--' + k + '--', '']
      .filter((x, i) => x !== '' || i > 2).join('\r\n');
  }
  // The PDF made on the server (email / Outlook) can't use the browser's page footer, so (Kim, 7 Dec) the report is cut into
  // A4 pages here: the table header on every page, Source bottom-left and Printed + page n/N bottom-right of each page.
  function srvHtml(o, por) {   // por: portrait (Kim, 7 Dec)
    const head = `<!doctype html><html><head><meta charset="utf-8"><style>${por ? o.css.replace('size:A4 landscape', 'size:A4 portrait') : o.css}
.pg{width:100%;height:${por ? 273 : 186}mm;border-collapse:collapse}.pg>tbody>tr>td{padding:0;border:0}.pg .rp td{white-space:nowrap}
.pf td{border:0;padding:6px 0 0;font-size:9px;color:#6b7280}.pf .pr{color:#14213d}</style></head><body>`;
    let root;
    try { root = new DOMParser().parseFromString('<div id="r">' + o.report + '</div>', 'text/html').getElementById('r'); } catch (e) { root = null; }
    const rp = root && root.querySelector('table.rp');
    if (!rp || !o.foot) return head + o.report + '</body></html>';
    const hd = root.querySelector('table.hd'), th = rp.querySelector('thead') ? rp.querySelector('thead').outerHTML : '';
    const rows = Array.prototype.slice.call(rp.querySelectorAll('tbody > tr')).map(r => r.outerHTML);
    let rest = '', restN = 0, after = false;
    Array.prototype.slice.call(root.children).forEach(el => { if (el === rp) { after = true; return; } if (!after || el.classList.contains('ft')) return;
      rest += el.outerHTML; restN += el.tagName === 'UL' ? el.children.length + 1 : el.classList.contains('sg') ? 6 : 2; });
    const cap1 = por ? 44 : 30, cap = por ? 52 : 36, pages = [[]];
    rows.forEach(r => { const pg = pages[pages.length - 1]; if (pg.length >= (pages.length === 1 ? cap1 : cap)) pages.push([r]); else pg.push(r); });
    const lastCap = pages.length === 1 ? cap1 : cap, needNew = pages[pages.length - 1].length + restN > lastCap;
    const N = pages.length + (needNew ? 1 : 0);
    const foot = i => `<table class="pf"><tr><td>${esc(o.foot[0])}</td><td style="text-align:right"><span class="pr">${esc(o.foot[1])}</span> &nbsp; ${i}/${N}</td></tr></table>`;
    const page = (i, inner) => `<table class="pg"${i < N ? ' style="page-break-after:always"' : ''}><tr><td style="vertical-align:top">${inner}</td></tr><tr><td style="vertical-align:bottom;height:24px">${foot(i)}</td></tr></table>`;
    const out = pages.map((L, k) => page(k + 1, (k === 0 && hd ? hd.outerHTML : '') + `<table class="rp">${th}<tbody>${L.join('')}</tbody></table>` + (!needNew && k === pages.length - 1 ? rest : '')));
    if (needNew) out.push(page(N, rest));
    return head + out.join('') + '</body></html>';
  }
  function rptWrite(w, o) {
    let last = {}; try { last = JSON.parse(localStorage.getItem('sc_dsmr_mail') || '{}'); } catch (e) { last = {}; }
    window.SC_DSMR = {
      people: () => (DEMO ? Promise.resolve([{ name: 'Demo Manager', email: 'manager@example.com' }, { name: 'Inventory', email: 'inventory@example.com' }]) : SC.api('mailPeople', {})),
      send: p => { try { localStorage.setItem('sc_dsmr_mail', JSON.stringify({ to: p.to, cc: p.cc })); } catch (e) { /* private window */ }
        return DEMO ? new Promise(ok => setTimeout(() => ok({ sent: p.to.length + p.cc.length, demo: true }), 600))
          : SC.api('mailReport', Object.assign({}, p, { filename: o.title, html: srvHtml(o, p.orient === 'p') })); },
      // 📧 Open in Outlook (Kim, 7 Dec, same as Inbound): the server only makes the PDF; the draft opens in Outlook with it attached.
      draft: p => { try { localStorage.setItem('sc_dsmr_mail', JSON.stringify({ to: p.to, cc: p.cc })); } catch (e) { /* private window */ }
        return (DEMO ? Promise.resolve({ file: o.title + '.pdf', pdf: btoa('%PDF-1.4 demo') })
          : SC.api('mailDraft', { filename: o.title, html: srvHtml(o, p.orient === 'p') }).catch(e => {
            throw /Unknown action/i.test(e.message || e) ? new Error(T('សូម Admin បិទភ្ជាប់ Stock.gs ថ្មី', 'Ask the admin to re-paste the new Stock.gs')) : e; }))
          .then(r => { const pdf = { name: r.file || o.title + '.pdf', b64: r.pdf }, html = rptMailHtml(o.bar, p.body), S = '\n#ISTEEL#\n';
            let helper = false; try { helper = localStorage.getItem('ib_olhelper') === '1'; } catch (e) { /* private window */ }
            return { helper: helper, name: pdf.name.replace(/\.pdf$/i, ''), clip: ['ISTEEL-DRAFT-1', p.to.join('; '), p.subject, pdf.name, pdf.b64, html, p.cc.join('; ')].join(S),
              eml: rptEml(p.to, p.cc, p.subject, p.body, pdf, html) }; }); } };
    let olHelper = false; try { olHelper = localStorage.getItem('ib_olhelper') === '1'; } catch (e) { /* private window */ }
    const K = { to: T('ទៅកាន់', 'To'), cc: 'CC', subj: T('ប្រធានបទ', 'Subject'), msg: T('សារ (កែបាន)', 'Message (you can edit)'), send: T('ផ្ញើ', 'Send'), cancel: T('បោះបង់', 'Cancel'),
      add: T('វាយឈ្មោះ ឬអ៊ីមែល រួចចុច Enter', 'Type a name or email, then Enter'), need: T('សូមបញ្ចូលអ៊ីមែលយ៉ាងហោចណាស់មួយ', 'Add at least one email in To'), sending: T('កំពុងផ្ញើ…', 'Sending…'),
      sent: T('បានផ្ញើរួច', 'Sent'), bad: T('មិនស្គាល់', 'Not found'), ol: T('បើកក្នុង Outlook', 'Open in Outlook'), prep: T('កំពុងរៀបចំ PDF… (10–20 វិនាទី)', 'Preparing the PDF… (10–20 s)'),
      opening: T('កំពុងបើក Outlook…', 'Opening Outlook…'), notOpen: T('មិនបើកទេ?', 'Did not open?'), dlEml: T('ទាញយក .eml', 'Download the .eml'),
      emlHint: T('បើ Outlook មិនបើកខ្លួនឯង៖ ចុចលើឯកសារ .eml នៅផ្នែកទាញយក រួចជ្រើស "Always open files of this type" (ធ្វើតែម្តង)', 'If Outlook does not open by itself: click the .eml file in the downloads, then pick "Always open files of this type" (one time only)') };
    w.document.open();
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(o.title)}</title>
<style>${o.css}
body{background:#e9edf2}.page{background:#fff;max-width:1123px;margin:14px auto;padding:24px 28px;box-shadow:0 6px 24px rgba(0,0,0,.15)}
.bar{position:sticky;top:0;z-index:5;background:#011e41;color:#fff;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 16px}.bar b{font-size:14px}
.seg{display:inline-flex;border-radius:10px;overflow:hidden}.seg button{border-radius:0!important;opacity:.75}.seg button.on{background:#61cbf4!important;opacity:1}
.bar button,.md button{font:inherit;font-size:14px;font-weight:700;padding:9px 14px;border:0;border-radius:10px;cursor:pointer;background:#e5e9ef;color:#011e41}.bar .pri{background:#61cbf4}
.md{position:fixed;inset:0;background:rgba(1,30,65,.45);display:none;align-items:flex-start;justify-content:center;padding:30px 12px;z-index:9;overflow:auto}.md.on{display:flex}
.bx{background:#fff;border-radius:16px;width:100%;max-width:620px;padding:18px;display:flex;flex-direction:column;gap:10px;font-size:13px;box-shadow:0 16px 40px rgba(0,0,0,.3)}
.bx label{color:#6b7280;display:block;margin-bottom:3px}.fld{border:1px solid #dde3ea;border-radius:8px;padding:6px 8px;display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.fld input{border:0;outline:0;font:inherit;flex:1;min-width:160px;padding:3px}.chip{background:#e8f1fb;color:#011e41;border-radius:99px;padding:3px 10px;cursor:pointer}
.bx input.t,.bx .ed{width:100%;box-sizing:border-box;font:inherit;border:1px solid #dde3ea;border-radius:8px;padding:8px 10px}.bx .ed{min-height:240px;max-height:340px;overflow:auto;line-height:1.5;outline:0;white-space:pre-wrap}.bx .ed:focus{border-color:#011e41}
.olh{color:#6b7280;font-size:12px}.olh a{color:#1d4ed8}.olm{font-size:12px;color:#15803d}.olm a{color:#1d4ed8}
.att2{border:1px dashed #b6c2d1;border-radius:8px;padding:8px 10px}.act{display:flex;justify-content:flex-end;gap:8px}.go{background:#16a34a!important;color:#fff!important}.er{color:#dc2626}
${pageFoot(o)}
@media print{.sg{position:fixed;left:0;right:0;bottom:0;margin:0;background:#fff}.sgsp{display:table-footer-group}.sgsp td{height:56px;border:0;padding:0}.ft{display:none!important}.bar,.md{display:none!important}body{background:#fff}.page{box-shadow:none;margin:0;padding:0;max-width:none}}</style></head><body>
<style id="oriS"></style>
<div class="bar"><b>📄 ${esc(o.bar)}</b><span style="display:flex;gap:8px;flex-wrap:wrap"><span class="seg"><button type="button" id="oL">▭ ${T('ផ្តេក', 'Landscape')}</button><button type="button" id="oP">▯ ${T('បញ្ឈរ', 'Portrait')}</button></span><button type="button" id="pdf">⬇ PDF / 🖨</button><button type="button" class="pri" id="mail">✉ ${T('ផ្ញើអ៊ីមែល', 'Send email')}</button></span></div>
<div class="page">${o.report}</div>
<div class="md" id="md"><div class="bx"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:16px">✉ ${T('ផ្ញើរបាយការណ៍តាមអ៊ីមែល', 'Send report by email')}</b><button type="button" id="x">✕</button></div>
<div><label>${K.to} <span class="er">*</span></label><div class="fld" id="fTo"><input list="ppl" placeholder="${esc(K.add)}"></div></div>
<div><label>${K.cc}</label><div class="fld" id="fCc"><input list="ppl" placeholder="${esc(K.add)}"></div></div>
<datalist id="ppl"></datalist>
<div><label>${K.subj}</label><input class="t" id="subj" value="${esc(o.subj)}"></div>
<div><label>${K.msg}</label><div class="ed" id="msg" contenteditable="true">${mailEdHtml(o.body)}</div></div>
<div class="att2">📎 <b>${esc(o.title)}.pdf</b></div>
${olHelper ? '' : `<div class="olh">⚡ <a href="../inbound/outlook-helper/" target="_blank" rel="noopener">${T('ដំឡើង Outlook helper ម្តង', 'Install the Outlook helper once')}</a> ${T('ដើម្បីបើក Outlook ភ្លាម ជាមួយ PDF (កុំព្យូទ័រ)', 'so Outlook opens straight away with the PDF (computer)')}</div>`}
<div class="er" id="err"></div><div class="olm" id="olm"></div>
<div class="act"><button type="button" id="ol">📧 ${K.ol}</button><button type="button" id="cn">${K.cancel}</button><button type="button" class="go" id="sd">📤 ${K.send}</button></div></div></div>
<script>(function(){var O=window.opener&&window.opener.SC_DSMR,K=${JSON.stringify(K)},L=${JSON.stringify({ to: last.to || [], cc: last.cc || [] })},P=[],$=function(s){return document.querySelector(s)};
function em(v){v=String(v).trim();var m=v.match(/<([^>]+)>/);if(m)return m[1].toLowerCase();if(v.indexOf('@')>0)return v.toLowerCase();var f=P.filter(function(p){return p.name&&p.name.toLowerCase()===v.toLowerCase()})[0]||P.filter(function(p){return p.name&&p.name.toLowerCase().indexOf(v.toLowerCase())>=0})[0];return f?f.email:''}
function nm(e){var f=P.filter(function(p){return p.email===e})[0];return f&&f.name?f.name:e}
function box(id,list){var f=$(id),inp=f.querySelector('input'),v=list.slice();function draw(){Array.prototype.slice.call(f.querySelectorAll('.chip')).forEach(function(c){c.remove()});v.forEach(function(e,i){var c=document.createElement('span');c.className='chip';c.title=e;c.textContent=nm(e)+' ✕';c.onclick=function(){v.splice(i,1);draw()};f.insertBefore(c,inp)})}
function add(){var s=inp.value.split(/[,;]/);inp.value='';s.forEach(function(x){if(!x.trim())return;var e=em(x);if(!e){$('#err').textContent=K.bad+': '+x;return}if(v.indexOf(e)<0)v.push(e)});draw()}
inp.onkeydown=function(e){if(e.key==='Enter'||e.key===','||e.key===';'){e.preventDefault();add()}};inp.onchange=add;inp.onblur=add;f.onclick=function(){inp.focus()};draw();return{get:function(){add();return v},draw:draw}}
var to=box('#fTo',L.to),cc=box('#fCc',L.cc);
// Portrait or landscape (Kim, 7 Dec): the page view, the print / PDF and the emailed PDF follow it; remembered in this browser.
var OR='l';try{OR=localStorage.getItem('sc_rpt_orient')||'l'}catch(e){}
function setOr(v){OR=v;try{localStorage.setItem('sc_rpt_orient',v)}catch(e){}$('#oriS').textContent=v==='p'?'@page{size:A4 portrait}.page{max-width:794px}':'';$('#oL').className=v==='p'?'':'on';$('#oP').className=v==='p'?'on':''}
$('#oL').onclick=function(){setOr('l')};$('#oP').onclick=function(){setOr('p')};setOr(OR);
function txt(){var m=$('#msg'),h=m.innerHTML;m.querySelectorAll('b,strong').forEach(function(b){var t=b.textContent,ln=(b.parentNode===m&&(!b.previousSibling||b.previousSibling.nodeName==='BR')&&(!b.nextSibling||b.nextSibling.nodeName==='BR'));if(t.trim()&&!ln)b.textContent='**'+t+'**'});var r=m.innerText;m.innerHTML=h;return r.replace(/\\u00a0/g,' ').replace(/\\n{3,}/g,'\\n\\n').trim()}
$('#msg').onpaste=function(e){e.preventDefault();document.execCommand('insertText',false,(e.clipboardData||window.clipboardData).getData('text'))};
$('#ol').onclick=function(){if(!O){alert('Please open the report again from the app.');return}var b=$('#ol');b.disabled=true;b.textContent=K.prep;$('#err').textContent='';$('#olm').innerHTML='';
 function done(){b.disabled=false;b.textContent='📧 '+K.ol}
 O.draft({to:to.get(),cc:cc.get(),subject:$('#subj').value,body:txt(),orient:OR}).then(function(r){var url=URL.createObjectURL(new Blob([r.eml],{type:'message/rfc822'}));setTimeout(function(){URL.revokeObjectURL(url)},600000);
  var link='<a href="'+url+'" download="'+r.name.replace(/"/g,'')+'.eml">'+K.dlEml+'</a>';
  function viaEml(){var a=document.createElement('a');a.href=url;a.download=r.name+'.eml';document.body.appendChild(a);a.click();a.remove();$('#olm').innerHTML=K.opening+' '+K.emlHint;done()}
  if(!navigator.clipboard){viaEml();return}
  // Kim, 7 Dec ("installed already"): the helper flag may be missing in this browser, so the helper is always tried first;
  // when the page loses focus (Chrome's "Open helper?" prompt or Outlook) it worked, else the .eml is downloaded.
  navigator.clipboard.writeText(r.clip).then(function(){var hit=false,f=function(){hit=true};window.addEventListener('blur',f);location.href='isteel-outlook:draft';$('#olm').innerHTML=K.opening+' '+K.notOpen+' '+link;
   if(r.helper){done();return}
   setTimeout(function(){window.removeEventListener('blur',f);if(hit){try{localStorage.setItem('ib_olhelper','1')}catch(e){}var h=document.querySelector('.olh');if(h)h.remove();done()}else viaEml()},2500)},viaEml)},
 function(e){done();$('#err').textContent='⚠️ '+String(e&&e.message||e)})};
$('#pdf').onclick=function(){print()};
$('#mail').onclick=function(){if(!O){alert('Please open the report again from the app.');return}$('#md').classList.add('on');$('#err').textContent='';
 if(!P.length)O.people().then(function(r){P=r||[];$('#ppl').innerHTML=P.map(function(p){return '<option value="'+(p.name?p.name.replace(/"/g,'')+' <'+p.email+'>':p.email)+'">'}).join('');to.draw();cc.draw()},function(){})};
$('#x').onclick=$('#cn').onclick=function(){$('#md').classList.remove('on')};
$('#sd').onclick=function(){var t=to.get(),c=cc.get();if(!t.length){$('#err').textContent=K.need;return}var b=$('#sd');b.disabled=true;b.textContent=K.sending;$('#err').textContent='';
 O.send({to:t,cc:c,subject:$('#subj').value,body:txt(),orient:OR}).then(function(r){b.textContent='✓ '+K.sent+(r&&r.sent?' ('+r.sent+')':'');setTimeout(function(){$('#md').classList.remove('on');b.disabled=false;b.textContent='📤 ${K.send}'},1500)},
 function(e){b.disabled=false;b.textContent='📤 ${K.send}';$('#err').textContent='⚠️ '+String(e&&e.message||e)})};
})();<\/script>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Khmer:wght@400;700&display=swap" rel="stylesheet"></body></html>`);
    w.document.close();
  }
  // Daily Stock Movement Report PDF (Kim, 2 Dec 2026, mockup B): stock card per material (Opening, IN, OUT, Transfer, Closing,
  // bundles, MB51 check) with grand totals per UoM, then "Needs attention" from the MB51 compare. Opens a print page (Save as PDF) with ✉ Send email.
  function dsmrPdf(res, rows, giOf) {
    const F = MB.F, from = F.dfrom || res.from, to = F.dto || res.to;
    if (!from || !to) { toast(T('មិនមានថ្ងៃ', 'No posting date')); return; }
    const w = window.open('', '_blank');
    if (!w) { toast(T('សូមអនុញ្ញាត pop-up', 'Please allow pop-ups')); return; }
    w.document.write('<p style="font-family:sans-serif;padding:20px">⏳ ' + T('កំពុងរៀបចំរបាយការណ៍…', 'Preparing the report…') + '</p>');
    const pd = new Date(from + 'T12:00:00'); pd.setDate(pd.getDate() - 1);
    const prev = `${pd.getFullYear()}-${('0' + (pd.getMonth() + 1)).slice(-2)}-${('0' + pd.getDate()).slice(-2)}`;
    let tries = 0;
    const go = () => { const led = asOfRows(prev, '__dsmr'); if (!led) { if (++tries < 150) setTimeout(go, 400); else w.document.body.innerHTML = '⚠️ ' + T('ផ្ទុកមិនបាន', 'Could not load the movements'); return; } build(led); };
    const build = led => {
      const U = s => String(s == null ? '' : s).trim().toUpperCase();
      const mats = new Set(rows.map(x => U(x.material)));
      // Kim, 9 Dec: the header shows only the SLocs picked in the filter (else the SLocs of the lines in the report), not every SLoc in the file.
      const slSel = asArr(F.sloc).filter(Boolean), sls = (slSel.length ? slSel : Array.from(new Set(rows.map(x => String(x.sloc || '').trim()).filter(Boolean)))).sort();
      const whs = asArr(F.wh), binOk = b => !whs.length || whs.indexOf(whOf(b)) >= 0;
      const M = {}, get = (mat, uom, desc) => { const k = U(mat) + '|' + U(uom); return M[k] || (M[k] = { mat: mat, uom: U(uom), desc: desc || '', open: 0, inq: 0, out: 0, tr: 0, adj: 0, close: 0, res: {}, diff: 0, ref: null }); };
      // Opening = stock at end of the day before; Closing = stock at end of the last day (current stock minus later movements).
      const at = (d, f) => { const m = {}; D.stock.forEach(l => { if (!mats.has(U(l.material)) || !binOk(l.bin)) return; const k = U(l.material) + '|' + U(l.uom); m[k] = (m[k] || 0) + (Number(l.book) || 0); get(l.material, l.uom, l.desc).ref = l; });
        led.forEach(r => { if (!(String(r.date) > d) || !mats.has(U(r.material)) || !binOk(r.bin)) return; const k = U(r.material) + '|' + U(r.uom); m[k] = (m[k] || 0) - ((Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0)); get(r.material, r.uom, r.desc); });
        Object.keys(m).forEach(k => { M[k][f] = round3(m[k]); }); };
      at(prev, 'open'); at(to, 'close');
      led.forEach(r => { const d = String(r.date); if (d < from || d > to || !mats.has(U(r.material)) || !binOk(r.bin)) return;
        const g = get(r.material, r.uom, r.desc), q = (Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0);
        if (/^TRANSFER/.test(r.type)) g.tr += q; else if (r.type === 'IN' || (r.type !== 'OUT' && q > 0)) g.inq += q; else g.out += q; });   // Kim, 7 Dec: no Adjust column, adjustments go into IN (+) / OUT (−)
      rows.forEach(x => { const g = get(x.material, x.uom, x.desc); g.res[x.res] = (g.res[x.res] || 0) + 1; if (x.res === 'qty' || x.res === 'app' || x.res === 'sap') g.diff = round3(g.diff + (Number(x.diff) || 0)); });
      const list = Object.keys(M).map(k => M[k]).filter(g => g.open || g.close || g.inq || g.out || g.tr || g.adj || Object.keys(g.res).length);
      // Grouped by Material Group L3 (Kim, 2 Dec; L2 / L4 until Stock.gs sends group3), with a subtotal per UoM under each group.
      const g2Of = g => { const p = (S.products || []).find(x => U(x.material) === U(g.mat)); return (p && (p.group3 || p.group2 || p.group)) || groupOf({ material: g.mat, desc: g.desc }) || T('ផ្សេងៗ', 'Other'); };
      list.forEach(g => { g.g2 = g2Of(g); });
      list.sort((a, b) => a.g2.localeCompare(b.g2) || a.uom.localeCompare(b.uom) || String(a.mat).localeCompare(String(b.mat)));
      const P = (S.products || []), unit = g => { const p = P.find(x => U(x.material) === U(g.mat)), l = g.ref || {}; return { ppb: Number((p && p.ppb) || l.pcsPerBundle) || 1, kg: Number((p && p.kg) || l.kgPerPc) || 0 }; };
      const bd = g => { const u = unit(g); if (!(u.ppb > 1) || g.close <= 0) return null; const pcs = SC.isKg(g.uom) ? (u.kg ? g.close / u.kg : null) : g.close; if (pcs == null) return null; const b = Math.floor(pcs / u.ppb); return { b: b, r: Math.round(pcs - b * u.ppb) }; };
      const n = v => (v ? (v < 0 ? '−' : '') + fmtQty(Math.abs(round3(v))) : '0'), sg = v => (v > 0 ? '+' : '') + n(v);
      const chk = g => { const r = g.res, bad = [['qty', T('ចំនួនខុស', 'Qty diff')], ['app', T('តែកម្មវិធី', 'Only app')], ['sap', T('តែ SAP', 'Only SAP')]].filter(o => r[o[0]]);
        if (!Object.keys(r).length) return '<span class="mu">–</span>';
        return bad.length ? `<span class="bad">⚠ ${bad.map(o => `${o[1]} ${r[o[0]]}`).join(', ')}${g.diff ? ` (${sg(g.diff)})` : ''}</span>` : `<span class="ok">✓ ${T('ត្រូវគ្នា', 'Matched')}</span>`; };
      const hasAdj = false, hasTr = list.some(g => round3(g.tr));   // Kim, 5 Dec: no Transfer column (shown only when a material really moved between SLocs)
      const cnt = k => rows.filter(x => x.res === k), refs = L => L.slice(0, 5).map(x => esc(x.ref || x.doc)).join(', ') + (L.length > 5 ? ' …' : '');
      const noGi = rows.filter(x => /OUT/.test(x.atype) && x.res !== 'cor' && x.res !== 'bin' && !giOf(x));
      const att = [[cnt('app'), T('ចលនាក្នុងកម្មវិធី មិនទាន់មានក្នុង MB51', 'app movements not yet in MB51')], [cnt('qty'), T('ចលនា ចំនួនខុសពី MB51', 'movements with qty different from MB51')],
        [cnt('sap'), T('ជួរក្នុង MB51 មិនមានក្នុងកម្មវិធី', 'MB51 lines not in the app')], [noGi, T('ចលនាចេញ មិនទាន់ GI confirm ក្នុងកម្មវិធី', 'OUT movements without GI confirmation in the app')]]
        .filter(a => a[0].length).map(a => `<li><b>${a[0].length}</b> ${a[1]} <span class="mu">(${refs(a[0])})</span></li>`).join('');
      const nowS = (d => `${('0' + d.getDate()).slice(-2)}-${d.toLocaleString('en-US', { month: 'short' })}-${d.getFullYear()} ${('0' + d.getHours()).slice(-2)}:${('0' + d.getMinutes()).slice(-2)}`)(new Date());
      const dd = s => { const d = new Date(s + 'T12:00:00'); return `${('0' + d.getDate()).slice(-2)}-${d.toLocaleString('en-US', { month: 'short' })}-${d.getFullYear()}`; };
      const day = from === to ? dd(from) : dd(from) + ' → ' + dd(to);
      const th = `<tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>UoM</th><th class="r">${T('ដើមគ្រា', 'Opening')}</th><th class="r">${T('ចូល', 'IN')}</th><th class="r">${T('ចេញ', 'OUT')}</th>${hasTr ? `<th class="r">${T('ផ្ទេរ', 'Transfer')}</th>` : ''}${hasAdj ? `<th class="r">${T('កែតម្រូវ', 'Adjust')}</th>` : ''}<th class="r">${T('ចុងគ្រា', 'Closing')}</th><th>vs. MB51</th></tr>`;
      const sumOf = L => { const o = {}; L.forEach(g => { const t = o[g.uom] || (o[g.uom] = { open: 0, inq: 0, out: 0, tr: 0, adj: 0, close: 0, bd: 0, ok: 0, bad: 0, n: 0 }); ['open', 'inq', 'out', 'tr', 'adj', 'close'].forEach(f => { t[f] += g[f]; });
        const b = bd(g); if (b) t.bd += b.b; const r = g.res; t.n++; t.bad += (r.qty || 0) + (r.app || 0) + (r.sap || 0); t.ok += (r.ok || 0) + (r.bin || 0) + (r.cor || 0); }); return o; };
      const totRows = (o, lbl, cls, plain) => Object.keys(o).sort().map(u => { const t = o[u]; return `<tr class="${cls}"><td colspan="2">${plain ? lbl : `${lbl} ${esc(u)}`} (${t.n})</td><td>${esc(u)}</td><td class="r">${n(t.open)}</td><td class="r">${sg(t.inq)}</td><td class="r">${n(t.out)}</td>${hasTr ? `<td class="r">${sg(t.tr)}</td>` : ''}${hasAdj ? `<td class="r">${sg(t.adj)}</td>` : ''}<td class="r">${n(t.close)}</td><td>${t.bad ? `<span class="bad">⚠ ${t.bad}</span> · ` : ''}<span class="ok">✓ ${t.ok}</span></td></tr>`; }).join('');
      const g2s = Array.from(new Set(list.map(g => g.g2))), ncol = 7 + (hasTr ? 1 : 0) + (hasAdj ? 1 : 0);
      const lineRow = g => { return `<tr><td class="m">${esc(g.mat)}</td><td>${esc(g.desc)}</td><td>${esc(g.uom)}</td><td class="r">${n(g.open)}</td><td class="r in">${g.inq ? sg(g.inq) : ''}</td><td class="r out">${g.out ? n(g.out) : ''}</td>${hasTr ? `<td class="r">${g.tr ? sg(g.tr) : ''}</td>` : ''}${hasAdj ? `<td class="r">${g.adj ? sg(g.adj) : ''}</td>` : ''}<td class="r b">${n(g.close)}</td><td>${chk(g)}</td></tr>`; };
      // Kim, 7 Dec: the subtotal sits in the group row itself (one row per UoM when a group has several), no separate Subtotal row.
      const tr = g2s.map(k => { const L = list.filter(g => g.g2 === k); return totRows(sumOf(L), esc(k), 'gh', 1) + L.map(lineRow).join(''); }).join('')
        || `<tr><td colspan="11" class="mu">${T('គ្មានទិន្នន័យ', 'No data')}</td></tr>`;
      const tf = totRows(sumOf(list), T('សរុបរួម', 'Grand total'), 'gt');
      const sign = rptSign;
      // Kim, 7 Dec: Material Group L2 of the report's materials in front of the subject and the file name, e.g. "Trading - Daily Stock Movement Report …".
      const l2s = Array.from(new Set(list.map(g => grp2Of(g.mat)).filter(Boolean))).sort();
      const title = (l2s.length ? l2s.join(', ') + ' - ' : '') + 'Daily Stock Movement Report ' + (from === to ? from : from + '_' + to);
      // Tables (not flex) for header and signatures, so the PDF made on the server for the email looks the same.
      const css = RPT_CSS;
      // Header (Kim, 5 Dec mockup): title + "Posting date | SLoc" on the left, logo on the right; Printed goes to the footer.
      const report = rptHead('STOCK MOVEMENT REPORT', `<b>${T('ថ្ងៃ Post', 'Posting date')}:</b> ${esc(day)} | <b>SLoc:</b> ${esc(sls.join(', ') || '—')}${whs.length ? ' · ' + esc(whs.join(', ')) : ''}`, logoSrc) + `
<table class="rp"><thead>${th}</thead><tfoot class="sgsp"><tr><td colspan="20"></td></tr></tfoot><tbody>${tr}${tf}</tbody></table>
<h2>⚠ ${T('ត្រូវពិនិត្យ', 'Needs attention')}</h2>${att ? `<ul class="att">${att}</ul>` : `<p class="ok">✓ ${T('គ្មានបញ្ហា — ទាំងអស់ត្រូវគ្នានឹង MB51', 'Nothing to check: everything matches MB51')}</p>`}
<table class="sg"><tr>${sign(T('រៀបចំដោយ', 'Prepared by'), (S.user && (S.user.fullName || S.user.name)) || '', nowS.slice(0, 11))}${sign(T('ពិនិត្យដោយ', 'Checked by'))}${sign(T('អនុម័តដោយ', 'Approved by'))}</tr></table>
${rptFoot(T('ប្រភព', 'Source') + ': MB51 ' + dmy(from) + ' – ' + dmy(to), nowS)}`;
      // Email (Kim, 2 Dec, mockup row 2): summary message in English, the person can edit it before sending.
      const all = sumOf(list), uq = (f, sgn) => Object.keys(all).sort().map(u => (sgn ? sg(all[u][f]) : n(all[u][f])) + ' ' + u).join(' / ') || '0';
      const okN = rows.filter(x => x.res === 'ok' || x.res === 'bin' || x.res === 'cor').length;
      const attTxt = [[cnt('app'), 'app movements not yet in MB51'], [cnt('qty'), 'movements with qty different from MB51'], [cnt('sap'), 'MB51 lines not in the app'], [noGi, 'OUT movements without GI confirmation']]
        .filter(a => a[0].length).map(a => `- ${a[0].length} ${a[1]}`);
      const me = (S.user && (S.user.fullName || S.user.name)) || '';
      const subj = `${l2s.length ? l2s.join(', ') + ' - ' : ''}Daily Stock Movement Report · ${day} · SLoc ${sls.join(', ') || '—'}`;
      const bodyTxt = ['Dear Colleagues,', '', `Please find attached the **Daily Stock Movement Report** for **${day}** (SLoc ${sls.join(', ') || '—'}).`, '', 'Summary',
        `- Stock IN: ${uq('inq', 1)}`, `- Stock OUT: ${uq('out')}`, `- Closing: ${uq('close')}`, `- MB51 match: ${okN} of ${rows.length} (${rows.length ? Math.round(okN / rows.length * 100) : 0}%)`, '',
        'Needs attention'].concat(attTxt.length ? attTxt : ['- Nothing: everything matches MB51']).concat(['', 'Best regards,', 'Inventory Controller']).join('\n');
      rptWrite(w, { title: title, css: css, report: report, subj: subj, body: bodyTxt, bar: 'Daily Stock Movement Report · ' + day, foot: [T('ប្រភព', 'Source') + ': MB51 ' + dmy(from) + ' – ' + dmy(to), T('បោះពុម្ព', 'Printed') + ': ' + nowS] });
    };
    // Logo as a data URL so it is there before the print dialog opens.
    const logo = new URL('../icons/isi-steel-logo.png', location.href).href;
    let logoSrc = logo;
    fetch(logo).then(r => r.blob()).then(b => new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(logo); fr.readAsDataURL(b); }))
      .then(d => { logoSrc = d; }, () => {}).then(go);
  }
  // MB51 daily auto-check (Kim, 3 Dec 2026, mockup https://claude.ai/artifact/HxLrZFzitJRxSPmMeD8VCw): Movements › ⇄ MB51 opens on the
  // server's 08:00 check of yesterday's app IN / OUT vs MB51 (Stock.gs mbCheckRun_, the same rules as mbCompare). Only the result loads.
  const MA = { mode: DEMO ? 'file' : 'cmp', data: null, busy: false, err: '', res: '', q: '', run: false, fv: {}, mat: [], sl: '', ty: '', rsn: '', setup: false, cmp: null };
  function maLoad(date) {
    const c = ckCache.mb51, hit = date ? c[date] || SC.cget('sapCheck', { kind: 'mb51', date: date }) : !MA.data && SC.cget('sapCheck', { kind: 'mb51' });
    if (hit) { MA.data = hit; MA.err = ''; moves(); }
    if (MA.busy) return; MA.busy = !hit; MA.err = '';
    const first = !Object.keys(c).length;
    SC.api('sapCheck', Object.assign({ kind: 'mb51' }, date ? { date: date } : {})).then(r => {
      r = r || {}; if (r.date) c[r.date] = r;
      if (!date || !MA.data || !MA.data.day || MA.data.day.date === r.date || MA.data === hit) MA.data = r;
      if (first) ckPrefetch('mb51', r);
    }, e => { if (!hit) MA.err = errText(e); }).then(() => { MA.busy = false; if (S.view === 'moves') moves(); });
  }
  function maRun(date) {
    if (MA.run) return; MA.run = true; moves();
    SC.api('sapCheckRun', { kind: 'mb51', date: date }).then(r => { MA.data = r || {}; if (MA.data.date) ckCache.mb51[MA.data.date] = MA.data; toast(T('បានពិនិត្យរួច', 'Check done')); }, e => toast(errText(e))).then(() => { MA.run = false; if (S.view === 'moves') moves(); });
  }
  // Kim (4 Dec): "I don't need auto check yet" - the MB51 screen opens on Compare; the upload screen stays as a backup.
  const mbTabs = () => (DEMO ? '' : `<div class="mbchips sapmode"><button type="button" class="mbchip${MA.mode === 'cmp' ? ' on' : ''}" data-mbmode="cmp">⇄ ${T('ប្រៀបធៀបជាមួយ MB51', 'Compare with MB51')}</button><button type="button" class="mbchip${MA.mode === 'file' ? ' on' : ''}" data-mbmode="file">📄 ${T('នាំចូលឯកសារ', 'Upload a file')}</button></div>`);
  const mbTabsBind = () => { $$('[data-mbmode]').forEach(b => { b.onclick = () => { MA.mode = b.dataset.mbmode; moves(); }; }); };
  const MAR = { ok: ['ត្រូវគ្នា', 'Match', 'st-match'], bin: ['ផ្លាស់ទីតាំង (OK)', 'Bin move (OK)', 'st-match'], qty: ['ចំនួនខុស', 'Qty differs', 'st-var'], app: ['មិនមានក្នុង SAP', 'Not in SAP', 'st-sap'], sap: ['មិនមានក្នុងកម្មវិធី', 'Not in app', 'st-digital'] };
  function mbAuto() {
    if (!MA.data && !MA.busy && !MA.err) maLoad('');
    const d = MA.data || {}, day = d.day, adm = !!d.admin;
    const sum = (d.days || []).reduce((m, x) => { m[x.date] = x; return m; }, {}), files = d.files || [];
    const chips = []; for (let i = files.indexOf(dAgo(0)) >= 0 ? 0 : 1; i <= 7; i++) chips.push(dAgo(i));
    const rows = day ? day.rows || [] : [], q = MA.q.toLowerCase(), st = d.setup || {}, mbc = MA.cmp || st.mbcmp || 'ref';
    const cnt = r => rows.filter(x => x.r === r).length, bad = rows.filter(x => /^(qty|app|sap)$/.test(x.r));
    // Filters (Kim, 4 Dec: "the filter doesn't work"): the Filter button opens SLoc, Type, Material, product groups, Reason, search.
    if (rows.length) loadProducts();
    const PI = {}, PH = PT.head || [];
    if (PT.head) { const mi = PH.indexOf('Material'); PT.rows.forEach(x => { PI[String(x[mi]).toUpperCase()] = x; }); }
    const pAt = (r, name) => { const x = PI[String(r.m || '').trim().toUpperCase()], i = PH.indexOf(name); return x && i >= 0 ? x[i] : ''; };
    const pfOk = (r, skip) => PF.every(f => f === skip || !MA.fv[f[0]] || pAt(r, f[0]) === MA.fv[f[0]]);
    const fil = x => (!MA.sl || x.s === MA.sl) && (!MA.ty || String(x.t || '').split(', ').indexOf(MA.ty) >= 0) && pfOk(x) && (!MA.mat.length || MA.mat.indexOf(x.m) >= 0)
      && (!MA.rsn || (MA.rsn === '-' ? !x.reason : x.reason === MA.rsn)) && (!q || [x.ref, x.m, x.d, x.b, x.bin].join(' ').toLowerCase().indexOf(q) >= 0);
    const shown = rows.filter(x => (MA.res === 'all' || (MA.res ? (MA.res === 'ok' ? x.r === 'ok' || x.r === 'bin' : x.r === MA.res) : /^(qty|app|sap)$/.test(x.r))) && fil(x))
      .sort((a, b) => Math.abs(b.v || 0) - Math.abs(a.v || 0));
    const sq = v => (v == null ? '—' : `<span class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtQty(Math.abs(v))}</span>`);
    const seen = x => (!/^(qty|app|sap)$/.test(x.r) ? '' : x.n || !x.times ? `<span class="st st-sap">${T('ថ្មី', 'New')}</span>` : `<span class="st st-var">${esc(x.times)}× · ${T('ចាប់ពី', 'since')} ${esc(dm2(String(x.first || '').slice(0, 10)))}</span>`);
    const chip = (k, n, cls, lbl) => `<button type="button" class="mbchip ${cls}${MA.res === k ? ' on' : ''}" data-mares="${k}"><b>${n}</b> ${lbl}</button>`;
    // Grand total per UoM of the lines shown + variance % chip of the filtered lines (Kim, 4 Dec: same as Stock check).
    const totOf = (L, f) => { const u = {}; L.forEach(x => { const k = String(x.u || '').toUpperCase(); u[k] = round3((u[k] || 0) + (Number(x[f]) || 0)); }); return u; };
    const gSum = f => { const u = totOf(shown, f); return Object.keys(u).sort().map(k => `${f === 'v' && u[k] > 0 ? '+' : ''}${fmtQty(u[k])} ${esc(k)}`).join('<br>') || '0'; };
    const gPct = L => { const v = totOf(L, 'v'), p = totOf(L, 'p'); return Object.keys(Object.assign({}, v, p)).sort().map(k => [k, p[k] ? (v[k] > 0 ? '+' : '') + (Math.round((v[k] || 0) / Math.abs(p[k]) * 1000) / 10) + '%' : '–', v[k] || 0]); };
    const fAll = rows.filter(fil);
    const uniq = f => Array.from(new Set(rows.map(f).filter(Boolean))).sort();
    const mbPanel = FB.panel('moves', FB.field('SLoc', `<select id="maSl"><option value="">${T('ទាំងអស់', 'All')}</option>${uniq(x => x.s).map(x => `<option${x === MA.sl ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`)
      + FB.field(T('ប្រភេទ', 'Type'), `<select id="maTy"><option value="">${T('ទាំងអស់', 'All')}</option>${Array.from(new Set([].concat.apply([], rows.map(x => String(x.t || '').split(', '))).filter(Boolean))).sort().map(x => `<option${x === MA.ty ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`)
      + msel('maMat', T('សម្ភារៈ', 'Material'), (() => { const m = {}; rows.forEach(r => { if (r.m && !m[r.m]) m[r.m] = r.d || ''; }); return Object.keys(m).sort().map(k => [k, k + (m[k] ? ' · ' + m[k] : '')]); })(), MA.mat)
      + (PT.head ? PF.map((f, k) => FB.field(T(f[1], f[2]), `<select id="maf${k}"><option value="">${T('ទាំងអស់', 'All')}</option>${Array.from(new Set(rows.filter(r => pfOk(r, f)).map(r => pAt(r, f[0])).filter(Boolean))).sort().map(v => `<option value="${esc(v)}"${v === MA.fv[f[0]] ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`)).join('') : '')
      + FB.field(T('មូលហេតុ', 'Reason'), `<select id="maRsn"><option value="">${T('ទាំងអស់', 'All')}</option><option value="-"${MA.rsn === '-' ? ' selected' : ''}>${T('មិនទាន់មានមូលហេតុ', 'No reason yet')}</option>${rsnOpts(MA.rsn)}</select>`)
      + FB.search('maQ', T('ស្វែងរក ឯកសារយោង សម្ភារៈ', 'Search reference, material'), MA.q));
    const CMPL = { ref: T('ឯកសារយោង + សម្ភារៈ + Batch', 'Reference + Material + Batch'), mat: T('ផលិតផល (សរុបប្រចាំថ្ងៃនៃសម្ភារៈនីមួយៗ)', 'Product (each material\'s day total)') };
    view(`<div class="fb-wrap">${repHead('moves', '🔄 ' + T('ចលនាស្តុក (សៀវភៅប្រតិបត្តិការ)', 'Movements (stock ledger)'), '', () => { MA.fv = {}; MA.mat = []; MA.sl = ''; MA.ty = ''; MA.rsn = ''; MA.q = ''; moves(); }, true)}${day ? mbPanel : ''}</div>` + mbTabs() + `
      ${MA.err ? `<section class="card"><p class="bad">⚠️ ${esc(MA.err)}</p><p class="muted">${T('បើទើបតែដាក់កូដថ្មី សូម paste Stock.gs ហើយ Deploy New version។', 'If this is new, re-paste Stock.gs and deploy a New version.')}</p></section>` : ''}
      ${!MA.data && !MA.err ? `<section class="card"><p class="muted">⏳ ${T('កំពុងផ្ទុក…', 'Loading…')}</p></section>` : ''}
      ${MA.data ? `<section class="card acsum">
        <div class="achead"><b>${day ? `✅ ${T('ពិនិត្យ', 'Auto-check')} ${esc(dmy(day.date))} · ${esc(String(day.at || '').slice(11))}` : T('មិនទាន់មានលទ្ធផល', 'No auto-check yet')}</b>
          <span class="muted">${day ? `${T('ចលនាកម្មវិធីថ្ងៃ', 'App IN / OUT of')} ${esc(dm2(day.date))} ${T('ធៀបនឹង', 'vs')} MB51 ${esc(dm2(day.date))} · SLoc ${esc(day.slocs || T('ទាំងអស់', 'all'))} · ${T('ផ្គូផ្គងតាម', 'matched on')} ${CMPL[day.cmp === 'mat' ? 'mat' : 'ref']}`
            : files.length ? T('មានឯកសារ MB51 ហើយ។ ការពិនិត្យដំណើរការម៉ោង ', 'MB51 files are in. The check runs at ') + ((d.setup || {}).hour == null ? 8 : d.setup.hour) + ':00.' : T('កំពុងរង់ចាំឯកសារ MB51 ពី OneDrive។', 'Waiting for MB51 files from OneDrive.')}</span></div>
        ${day ? `<div class="mbchips">${chip('all', rows.length, '', T('ទាំងអស់', 'All'))}${chip('ok', cnt('ok') + cnt('bin'), 'in', T('ត្រូវគ្នា', 'match'))}${chip('app', cnt('app'), 'out', T('មិនមានក្នុង SAP', 'not in SAP'))}${chip('sap', cnt('sap'), 'warn', T('មិនមានក្នុងកម្មវិធី', 'not in app'))}${chip('qty', cnt('qty'), 'warn', T('ចំនួនខុស', 'qty differs'))}
          ${gPct(fAll).map(([k, pc, v]) => `<button type="button" class="mbchip" disabled title="${esc(T('ខុសគ្នាសរុប ÷ MB51 សរុប (តាមតម្រង)', 'Total difference ÷ total MB51 (follows the filters)'))}"><b class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${pc}</b> ${T('ខុសគ្នា', 'variance')} ${esc(k || '—')}</button>`).join('')}</div>` : ''}
        ${adm ? `<div class="acact"><button type="button" class="fb-btn${MA.setup ? ' on' : ''}" id="maSet">⚙ ${T('កំណត់', 'Setup')}</button>${files.length ? `<button type="button" class="fb-btn" id="maRun"${MA.run ? ' disabled' : ''}>${MA.run ? '⏳ ' + T('កំពុងពិនិត្យ…', 'Checking…') : '▶ ' + T('ពិនិត្យឥឡូវ', 'Run now')} (${esc(dm2(day ? day.date : dAgo(1)))})</button>` : ''}</div>` : ''}
      </section>
      ${MA.setup && adm ? `<section class="card acsetup"><div><b>${T('ប្រៀបធៀបតាម', 'Compare by')}</b>
        <p class="muted">${T('ផលិតផល = បូកចលនាទាំងអស់នៃសម្ភារៈនីមួយៗក្នុងថ្ងៃ (មិនត្រូវការឯកសារយោង)។ MB51 គ្មានទីតាំង (Bin) ទេ ដូច្នេះមិនអាចប្រៀបធៀបតាមទីតាំងបាន។', 'Product = all of a material\'s movements of the day added up, no reference needed. MB51 has no Bin column, so it cannot be compared by bin.')}</p>
        <select id="maCmp">${['ref', 'mat'].map(k => `<option value="${k}"${k === mbc ? ' selected' : ''}>${esc(CMPL[k])}</option>`).join('')}</select>
        <button type="button" class="fb-btn fb-pri" id="maSave">${T('រក្សាទុក ហើយពិនិត្យឡើងវិញ', 'Save and check again')}</button></div></section>` : ''}
      <div class="mbchips acdays"><b>${T('៧ ថ្ងៃចុងក្រោយ', 'Last 7 days')}</b>${chips.map(x => { const sm = sum[x], on = day && day.date === x, hasF = files.some(f => f >= x);
        return sm ? `<button type="button" class="mbchip${on ? ' on' : sm.vars ? ' out' : ' in'}" data-maday="${x}">${esc(dm2(x))} · ${sm.vars}</button>`
          : hasF ? `<button type="button" class="mbchip warn" data-marun="${x}"${adm ? '' : ' disabled'}>${esc(dm2(x))} · ${T('មិនទាន់ពិនិត្យ', 'not checked')}</button>`
          : `<button type="button" class="mbchip" disabled>${esc(dm2(x))} · ${T('គ្មាន MB51', 'no MB51')}</button>`; }).join('')}
        ${pickBox('ma', day ? day.date : '')}${MA.picking ? `<span class="muted">⏳ ${esc(dmy(MA.picking))}…</span>` : ''}</div>
      ${day ? `<div class="fbar acfil"><span class="muted"><b>${shown.length}</b> ${T('ជួរ', 'lines')}${MA.sl || MA.ty || MA.mat.length || MA.rsn || MA.q || Object.keys(MA.fv).some(k => MA.fv[k]) ? ' · ' + T('មានតម្រង', 'filtered') : ''}</span>${can('export') ? ` <button type="button" class="fb-btn" id="maExp">${FB.xl} Excel</button>` : ''}</div>
      <section class="screp"><table class="rep"><thead><tr><th>${T('ឯកសារយោង', 'Reference')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>Batch</th><th>SLoc</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('ប្រភេទ', 'Type')}</th><th class="num">${T('កម្មវិធី', 'App')}</th><th class="num">MB51</th><th class="num">${T('ខុសគ្នា', 'Diff')}</th><th>UoM</th><th>${T('លទ្ធផល', 'Result')}</th><th>${T('ធ្លាប់ឃើញ', 'Seen')}</th><th>${T('មូលហេតុ', 'Reason')}</th></tr></thead><tbody>
        ${shown.map(x => `<tr><td>${esc(x.ref)}</td><td>${esc(x.m)}</td><td>${esc(x.d)}</td><td>${esc(x.b)}</td><td>${esc(x.s)}</td><td>${esc(x.bin)}</td><td>${esc(x.t)}</td><td class="num mono">${sq(x.a)}</td><td class="num mono">${sq(x.p)}</td><td class="num mono"><b>${x.v ? sq(x.v) : ''}</b></td><td>${esc(x.u)}</td>
          <td><span class="st ${MAR[x.r][2]}">${T(MAR[x.r][0], MAR[x.r][1])}</span></td><td>${seen(x)}</td>
          <td>${x.id ? `<select class="cell${x.reason ? '' : ' need'}" data-mar="${esc(x.id)}"><option value="">${T('ជ្រើសមូលហេតុ', 'Choose reason')}</option>${rsnOpts(x.reason)}</select>` : ''}</td></tr>`).join('')
          || `<tr><td class="muted" colspan="14">${MA.res ? '—' : T('គ្មានជួរខុសគ្នា 🎉', 'No differences 🎉')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th colspan="7">${T('សរុប', 'Grand total')} (${shown.length})</th><th class="num mono">${gSum('a')}</th><th class="num mono">${gSum('p')}</th><th class="num mono">${gSum('v')}</th><th class="num mono" title="${esc(T('ខុសគ្នាសរុប ÷ MB51 សរុប', 'Total difference ÷ total MB51'))}">${gPct(shown).map(x => x[1]).join('<br>')}</th><th colspan="3"></th></tr></tfoot></table></section>
      <p class="muted">${T('ជួរខុសគ្នាត្រូវបានរក្សាទុកក្នុង ប្រវត្តិខុសគ្នា ដោយស្វ័យប្រវត្តិ។ ការផ្លាស់ទីតាំងដែលគ្មាន MB51 គឺត្រឹមត្រូវ។', 'Differences are saved to Variance history by themselves. A bin move with no MB51 line is fine.')}</p>` : ''}` : ''}`);
    pvWire('moves', moves); mbTabsBind();
    $$('[data-mares]').forEach(b => { b.onclick = () => { MA.res = MA.res === b.dataset.mares ? '' : b.dataset.mares; moves(); }; });
    $$('[data-maday]').forEach(b => { b.onclick = () => maLoad(b.dataset.maday); });
    $$('[data-marun]').forEach(b => { b.onclick = () => maRun(b.dataset.marun); });
    pickWire('ma', 'mb51', day ? day.date : '');
    if ($('#maRun')) $('#maRun').onclick = () => maRun(day ? day.date : dAgo(1));
    if ($('#maQ')) $('#maQ').onchange = e => { MA.q = e.target.value.trim(); moves(); };
    [['maSl', 'sl'], ['maTy', 'ty'], ['maRsn', 'rsn']].forEach(([id, k]) => { if ($('#' + id)) $('#' + id).onchange = e => { MA[k] = e.target.value; moves(); }; });
    PF.forEach((f, k) => { if ($('#maf' + k)) $('#maf' + k).onchange = e => { MA.fv[f[0]] = e.target.value; moves(); }; });
    if ($('#maMat')) mselWire('maMat', v => { MA.mat = v; moves(); });
    if ($('#maSet')) $('#maSet').onclick = () => { MA.setup = !MA.setup; moves(); };
    if ($('#maCmp')) $('#maCmp').onchange = e => { MA.cmp = e.target.value; };
    if ($('#maSave')) $('#maSave').onclick = () => { const v = MA.cmp || mbc; $('#maSave').disabled = true;
      SC.api('sapSetup', { mbcmp: v }).then(() => { MA.setup = false; MA.cmp = null; Object.keys(ckCache.mb51).forEach(k => { delete ckCache.mb51[k]; }); maRun(day ? day.date : dAgo(1)); }, e => { toast(errText(e)); moves(); }); };
    $$('[data-mar]').forEach(el => { el.onchange = () => { const id = el.dataset.mar, v = el.value;
      SC.api('varUpdate', { id: id, reason: v }).then(() => { rows.forEach(r => { if (r.id === id) r.reason = v; }); el.classList.toggle('need', !v); toast(T('បានរក្សាទុក', 'Saved')); VR.at = 0; }, e => toast(errText(e))); }; });
    if ($('#maExp')) $('#maExp').onclick = () => download('mb51-auto-check-' + day.date + '.csv', [['Reference', 'Material', 'Description', 'Batch', 'SLoc', 'Bin', 'Type', 'App', 'MB51', 'Diff', 'UoM', 'Result', 'Seen', 'Reason']]
      .concat(shown.map(x => [x.ref, x.m, x.d, x.b, x.s, x.bin, x.t, x.a == null ? '' : x.a, x.p == null ? '' : x.p, x.v || '', x.u, MAR[x.r][1], /^(qty|app|sap)$/.test(x.r) ? (x.n ? 'New' : (x.times || '') + 'x') : '', x.reason || ''])));
  }
  // ---------------------------------------------------------------- MB51 compare (Kim, 4 Dec, mockup https://claude.ai/artifact/4tdQ3KmHoYEc26tm5AbCRE)
  // 1 Raw data (a stored MB51 file) · 2 Day · 3 Compare by (Product / Product + Bin) → Compare. Google works it out (action
  // mbCompare) and sends one small line per material, so the screen never downloads the MB51 file. Compare by is switched here
  // without a new call. The last answer per file + day is kept in the browser (SC.cget), so it opens again at once.
  const MC = (() => { let l = {}; try { l = JSON.parse(localStorage.getItem('sc_mbc') || '{}') || {}; } catch (e) { /* private */ } return { file: l.file || '', date: l.date || '', cmp: l.cmp === 'bin' ? 'bin' : 'mat', data: null, files: null, busy: false, err: '', res: '', q: '', sl: '', mat: [], fv: {}, open: {}, all: false }; })();
  const mcSave = () => { try { localStorage.setItem('sc_mbc', JSON.stringify({ file: MC.file, date: MC.date, cmp: MC.cmp })); } catch (e) { /* private */ } };
  const mcPay = () => ({ file: MC.file, date: MC.date });
  function mcList() {
    if (MC.files || MC.lb) return; MC.lb = true;
    const c = SC.cget('mbCompare', { list: 1 }); if (c && c.files) MC.files = c.files;
    SC.api('mbCompare', { list: 1 }).then(r => { MC.files = (r && r.files) || []; if (!MC.file && MC.files[0]) MC.file = MC.files[0].date; }, e => { if (!MC.files) MC.err = errText(e); })
      .then(() => { MC.lb = false; if (S.view === 'moves') moves(); });
  }
  function mcRun(fresh) {
    if (MC.busy) return; const pay = mcPay(), hit = !fresh && SC.cget('mbCompare', pay);
    if (hit && hit.rows) { MC.data = hit; MC.err = ''; }
    MC.busy = true; MC.err = ''; moves();
    const t0 = Date.now();
    SC.api('mbCompare', Object.assign({}, pay, fresh ? { fresh: 1 } : {})).then(r => {
      if (pay.file !== MC.file || pay.date !== MC.date) return;
      MC.data = r || {}; MC.data.took = Date.now() - t0; if (r.files) MC.files = r.files;
      if (r.file) MC.file = r.file.date; if (r.date) MC.date = r.date; mcSave();
    }, e => { MC.err = errText(e); }).then(() => { MC.busy = false; if (S.view === 'moves') moves(); });
  }
  function mbCmp() {
    mcList();
    if (!MC.data && MC.file && MC.date) { const c = SC.cget('mbCompare', mcPay()); if (c && c.rows) MC.data = c; }
    const D = MC.data || {}, rows = D.rows || [], files = MC.files || [], fsel = files.find(f => f.date === MC.file) || files[0] || null;
    const same = D.file && fsel && D.file.date === fsel.date, days = same ? D.days || [] : [];
    const q = MC.q.toLowerCase(), bin = MC.cmp === 'bin';
    if (rows.length) loadProducts();
    const PI = {}, PH = PT.head || [];
    if (PT.head) { const mi = PH.indexOf('Material'); PT.rows.forEach(x => { PI[String(x[mi]).toUpperCase()] = x; }); }
    const pAt = (r, name) => { const x = PI[String(r.m || '').trim().toUpperCase()], i = PH.indexOf(name); return x && i >= 0 ? x[i] : ''; };
    const pfOk = (r, skip) => PF.every(f => f === skip || !MC.fv[f[0]] || pAt(r, f[0]) === MC.fv[f[0]]);
    const fil = x => (!MC.sl || x.s === MC.sl) && pfOk(x) && (!MC.mat.length || MC.mat.indexOf(x.m) >= 0)
      && (!q || [x.m, x.d, x.s].concat(x.bins.map(b => b[0])).join(' ').toLowerCase().indexOf(q) >= 0);
    const ok = x => x.r === 'ok' || x.r === 'bin', fAll = rows.filter(fil);
    const shown = fAll.filter(x => (!MC.res ? true : MC.res === 'ok' ? ok(x) : MC.res === 'one' ? x.r === 'app' || x.r === 'sap' : x.r === MC.res))
      .sort((a, b) => Math.abs(b.v || 0) - Math.abs(a.v || 0) || String(a.m).localeCompare(String(b.m)));
    const cnt = f => fAll.filter(f).length;
    const sq = v => (v == null ? '—' : !v ? '0' : `<span class="${v < 0 ? 'out' : 'in'}">${v > 0 ? '+' : '−'}${fmtQty(Math.abs(v))}</span>`);
    const nq = v => (!v ? '—' : fmtQty(v));
    const totOf = (L, f) => { const u = {}; L.forEach(x => { const k = String(x.u || '').toUpperCase(); u[k] = round3((u[k] || 0) + (typeof f === 'function' ? f(x) : Number(x[f]) || 0)); }); return u; };
    const gSum = (L, f, sign) => { const u = totOf(L, f); return Object.keys(u).sort().map(k => `${sign && u[k] > 0 ? '+' : ''}${fmtQty(u[k])} ${esc(k)}`).join('<br>') || '0'; };
    const base = x => Math.abs(x.pi) + Math.abs(x.po);
    const pct = (v, b) => (b ? (v > 0 ? '+' : '') + (Math.round(v / b * 1000) / 10) + '%' : '–');
    const gPct = L => { const v = totOf(L, 'v'), b = totOf(L, base); return Object.keys(Object.assign({}, v, b)).sort().map(k => [k, pct(v[k] || 0, b[k] || 0), v[k] || 0]); };
    const uniq = f => Array.from(new Set(rows.map(f).filter(Boolean))).sort();
    const panel = FB.panel('moves', FB.field('SLoc', `<select id="mcSl"><option value="">${T('ទាំងអស់', 'All')}</option>${uniq(x => x.s).map(x => `<option${x === MC.sl ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`)
      + msel('mcMat', T('សម្ភារៈ', 'Material'), (() => { const m = {}; rows.forEach(r => { if (r.m && !m[r.m]) m[r.m] = r.d || ''; }); return Object.keys(m).sort().map(k => [k, k + (m[k] ? ' · ' + m[k] : '')]); })(), MC.mat)
      + (PT.head ? PF.map((f, k) => FB.field(T(f[1], f[2]), `<select id="mcf${k}"><option value="">${T('ទាំងអស់', 'All')}</option>${Array.from(new Set(rows.filter(r => pfOk(r, f)).map(r => pAt(r, f[0])).filter(Boolean))).sort().map(v => `<option value="${esc(v)}"${v === MC.fv[f[0]] ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`)).join('') : '')
      + FB.search('mcQ', T('ស្វែងរក សម្ភារៈ ទីតាំង', 'Search material, bin'), MC.q));
    const cover = f => (f.from ? (f.from === f.to ? dm2(f.from) : dm2(f.from) + ' – ' + dm2(f.to)) : '');
    const chip = (k, n, cls, lbl) => `<button type="button" class="mbchip ${cls}${MC.res === k ? ' on' : ''}" data-mcres="${k}"><b>${n}</b> ${lbl}</button>`;
    const RL = { ok: ['ត្រូវគ្នា', 'Match', 'st-match'], bin: ['ផ្លាស់ទីតាំង (OK)', 'Bin move (OK)', 'st-match'], qty: ['ចំនួនខុស', 'Qty differs', 'st-var'], app: ['មានតែក្នុងកម្មវិធី', 'Only in app', 'st-sap'], sap: ['មានតែក្នុង SAP', 'Only in SAP', 'st-digital'] };
    const res = x => `<span class="st ${RL[x.r][2]}">${T(RL[x.r][0], RL[x.r][1])}</span>`;
    const head = `<tr><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th>${bin ? `<th>${T('ទីតាំង (កម្មវិធី)', 'Bin (app)')}</th>` : ''}<th>SLoc</th><th>UoM</th><th class="num">${T('កម្មវិធី ចូល', 'App IN')}</th><th class="num">${T('កម្មវិធី ចេញ', 'App OUT')}</th><th class="num">MB51 ${T('ចូល', 'IN')}</th><th class="num">MB51 ${T('ចេញ', 'OUT')}</th><th class="num">${T('ខុសគ្នា', 'Variance')}</th><th class="num">%</th><th>${T('លទ្ធផល', 'Result')}</th></tr>`;
    const line = x => { const op = MC.all || MC.open[x.m];
      const main = `<tr class="${bin ? 'mcgrp' : ''}"${bin ? ` data-mcopen="${esc(x.m)}"` : ''}><td>${bin ? (op ? '▾ ' : '▸ ') : ''}${esc(x.m)}</td><td>${esc(x.d)}</td>${bin ? `<td class="muted">${x.bins.length} ${T('ទីតាំង', x.bins.length === 1 ? 'bin' : 'bins')}</td>` : ''}<td>${esc(x.s)}</td><td>${esc(x.u)}</td>`
        + `<td class="num mono">${nq(x.ai)}</td><td class="num mono">${x.ao ? sq(x.ao) : '—'}</td><td class="num mono">${nq(x.pi)}</td><td class="num mono">${x.po ? sq(x.po) : '—'}</td><td class="num mono"><b>${sq(x.v)}</b></td><td class="num mono">${pct(x.v, base(x))}</td><td>${res(x)}</td></tr>`;
      return main + (bin && op ? x.bins.map(b => `<tr class="mcbin"><td></td><td class="muted">${b[3] ? '⇄ ' + T('ផ្ទេរ', 'transfer') : ''}</td><td>${esc(b[0])}</td><td></td><td>${esc(x.u)}</td><td class="num mono">${nq(b[1])}</td><td class="num mono">${b[2] ? sq(b[2]) : '—'}</td><td colspan="5"></td></tr>`).join('') : ''); };
    const busyNote = MC.busy ? `<span class="muted">⏳ ${T('Google កំពុងប្រៀបធៀប…', 'Google is comparing…')}</span>` : '';
    view(`<div class="fb-wrap">${repHead('moves', '🔄 ' + T('ចលនាស្តុក (សៀវភៅប្រតិបត្តិការ)', 'Movements (stock ledger)'), '', () => { MC.fv = {}; MC.mat = []; MC.sl = ''; MC.q = ''; MC.res = ''; moves(); }, true)}${rows.length ? panel : ''}</div>` + mbTabs() + `
      <section class="card mcbar">
        <label class="mcf"><span>1 · ${T('ទិន្នន័យដើម (ឯកសារ MB51)', 'Raw data (MB51 file)')}</span><select id="mcFile">${files.length ? files.map(f => `<option value="${esc(f.date)}"${fsel && f.date === fsel.date ? ' selected' : ''}>SAP-mb51-${esc(f.date)}${cover(f) ? ' · ' + esc(cover(f)) : ''}</option>`).join('') : `<option value="">${MC.files ? T('មិនទាន់មានឯកសារ', 'No MB51 file yet') : '⏳ ' + T('កំពុងផ្ទុក…', 'Loading…')}</option>`}</select></label>
        <label class="mcf"><span>2 · ${T('ថ្ងៃ', 'Day')}</span><span class="mcday"><button type="button" class="fb-btn" id="mcPrev" aria-label="${esc(T('ថ្ងៃមុន', 'Day before'))}">‹</button><input type="date" id="mcDate" value="${esc(MC.date)}"${fsel && fsel.from ? ` min="${esc(fsel.from)}" max="${esc(fsel.to)}"` : ''}><button type="button" class="fb-btn" id="mcNext" aria-label="${esc(T('ថ្ងៃបន្ទាប់', 'Day after'))}">›</button></span></label>
        <label class="mcf"><span>3 · ${T('ប្រៀបធៀបតាម', 'Compare by')}</span><select id="mcCmp"><option value="mat"${bin ? '' : ' selected'}>${T('ផលិតផល', 'Product')}</option><option value="bin"${bin ? ' selected' : ''}>${T('ផលិតផល + ទីតាំង', 'Product + Bin')}</option></select></label>
        <button type="button" class="fb-btn pri" id="mcGo"${MC.busy || !files.length ? ' disabled' : ''}>⇄ ${T('ប្រៀបធៀប', 'Compare')}</button>${busyNote}
      </section>
      ${MC.err ? `<section class="card"><p class="bad">⚠️ ${esc(MC.err)}</p><p class="muted">${T('បើទើបតែដាក់កូដថ្មី សូម paste Stock.gs ហើយ Deploy New version។', 'If this is new, re-paste Stock.gs and deploy a New version.')}</p></section>` : ''}
      ${D.rows ? `<section class="card acsum"><div class="achead"><b>MB51 ${T('ធៀបនឹង កម្មវិធី', 'vs App')} · ${esc(dmy(D.date))} · ${bin ? T('ផលិតផល + ទីតាំង', 'by Product + Bin') : T('តាមផលិតផល', 'by Product')}</b>
          <span class="muted">${T('ឯកសារ', 'File')} SAP-mb51-${esc(D.file ? D.file.date : '')}${D.file && cover(D.file) ? ' (' + esc(cover(D.file)) + ')' : ''} · SLoc ${esc(D.slocs || T('ទាំងអស់', 'all'))}${D.took ? ' · ' + T('រួចក្នុង', 'ready in') + ' ' + (Math.round(D.took / 100) / 10) + ' s' : ''}</span></div>
        <div class="mbchips">${chip('', fAll.length, '', T('ទាំងអស់', 'All'))}${chip('ok', cnt(ok), 'in', T('ត្រូវគ្នា', 'match'))}${chip('qty', cnt(x => x.r === 'qty'), 'warn', T('ចំនួនខុស', 'qty differs'))}${chip('one', cnt(x => x.r === 'app' || x.r === 'sap'), 'out', T('មានតែម្ខាង', 'only one side'))}
          ${gPct(fAll).map(([k, pc, v]) => `<button type="button" class="mbchip" disabled title="${esc(T('ខុសគ្នាសរុប ÷ ចលនា MB51 (តាមតម្រង)', 'Total difference ÷ MB51 movement (follows the filters)'))}"><b class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${pc}</b> ${T('ខុសគ្នា', 'variance')} ${esc(k || '—')}</button>`).join('')}</div></section>
      <div class="fbar acfil"><span class="muted"><b>${shown.length}</b> ${T('សម្ភារៈ', 'materials')}</span>${bin ? ` <button type="button" class="fb-btn" id="mcAll">${MC.all ? '▴ ' + T('បិទទាំងអស់', 'Close all') : '▾ ' + T('បើកទាំងអស់', 'Open all')}</button>` : ''}${can('export') ? ` <button type="button" class="fb-btn" id="mcExp">${FB.xl} Excel</button>` : ''}</div>
      <section class="screp"><table class="rep"${bin ? ' data-nosort' : ''}><thead>${head}</thead><tbody>
        ${shown.map(line).join('') || `<tr><td class="muted" colspan="12">${rows.length ? '—' : T('គ្មានចលនានៅថ្ងៃនេះ', 'No movements on this day')}</td></tr>`}</tbody>
        <tfoot><tr class="gtot"><th colspan="${bin ? 5 : 4}">${T('សរុប', 'Grand total')} (${shown.length})</th><th class="num mono">${gSum(shown, 'ai')}</th><th class="num mono">${gSum(shown, 'ao')}</th><th class="num mono">${gSum(shown, 'pi')}</th><th class="num mono">${gSum(shown, 'po')}</th><th class="num mono">${gSum(shown, 'v', 1)}</th><th class="num mono">${gPct(shown).map(x => x[1]).join('<br>')}</th><th></th></tr></tfoot></table></section>
      <p class="muted">${bin ? T('MB51 គ្មានទីតាំង (Bin) ទេ៖ SAP ពិនិត្យបានតែតាមផលិតផល។ ជួរទីតាំងបង្ហាញកន្លែងដែលកម្មវិធីថាស្តុកបានផ្លាស់ទី ដើម្បីរកទីតាំងដែលបណ្តាលឲ្យខុស។', 'MB51 has no Bin column, so SAP is checked per product. The bin lines show where the app says the stock moved, to find the bin that caused a difference.') : T('ចលនាសរុបនៃសម្ភារៈនីមួយៗក្នុងថ្ងៃ។ ការផ្ទេរក្នុង SLoc តែមួយ (ផ្លាស់ទីតាំង) មិនគិតទេ។', 'Each material\'s movements of the day added up. A transfer inside one SLoc (bin move) is not counted.')}</p>`
        : !MC.err ? `<section class="card"><p class="muted">${MC.busy ? '⏳ ' + T('Google កំពុងប្រៀបធៀប…', 'Google is comparing…') : T('ជ្រើសឯកសារ ថ្ងៃ និងរបៀបប្រៀបធៀប រួចចុច ប្រៀបធៀប។', 'Pick the file, the day and Compare by, then press Compare.')}</p></section>` : ''}`);
    pvWire('moves', moves); mbTabsBind();
    $('#mcFile').onchange = e => { MC.file = e.target.value; const f = files.find(x => x.date === MC.file); if (f && f.from && (MC.date < f.from || MC.date > f.to)) MC.date = f.to; mcSave(); moves(); };
    $('#mcDate').onchange = e => { MC.date = e.target.value; mcSave(); };
    const step = n => { let d = MC.date || (fsel && fsel.to) || dAgo(1);
      if (days.length) { const i = days.indexOf(d); d = i < 0 ? (n > 0 ? days.find(x => x > d) : days.filter(x => x < d).pop()) || d : days[Math.max(0, Math.min(days.length - 1, i + n))]; }
      else { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); d = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); }
      MC.date = d; mcSave(); mcRun(); };
    $('#mcPrev').onclick = () => step(-1); $('#mcNext').onclick = () => step(1);
    $('#mcCmp').onchange = e => { MC.cmp = e.target.value; mcSave(); moves(); };
    $('#mcGo').onclick = () => { if (!MC.file && fsel) MC.file = fsel.date; mcRun(D.rows && D.date === MC.date && same); };
    $$('[data-mcres]').forEach(b => { b.onclick = () => { MC.res = MC.res === b.dataset.mcres ? '' : b.dataset.mcres; moves(); }; });
    $$('[data-mcopen]').forEach(tr => { tr.onclick = () => { const m = tr.dataset.mcopen; MC.open[m] = !(MC.all || MC.open[m]); if (MC.all && !MC.open[m]) { MC.all = false; rows.forEach(x => { if (x.m !== m) MC.open[x.m] = true; }); } moves(); }; });
    if ($('#mcAll')) $('#mcAll').onclick = () => { MC.all = !MC.all; MC.open = {}; moves(); };
    if ($('#mcQ')) $('#mcQ').onchange = e => { MC.q = e.target.value.trim(); moves(); };
    if ($('#mcSl')) $('#mcSl').onchange = e => { MC.sl = e.target.value; moves(); };
    PF.forEach((f, k) => { if ($('#mcf' + k)) $('#mcf' + k).onchange = e => { MC.fv[f[0]] = e.target.value; moves(); }; });
    if ($('#mcMat')) mselWire('mcMat', v => { MC.mat = v; moves(); });
    if ($('#mcExp')) $('#mcExp').onclick = () => { const H = ['Material', 'Description'].concat(bin ? ['Bin'] : []).concat(['SLoc', 'UoM', 'App IN', 'App OUT', 'MB51 IN', 'MB51 OUT', 'Variance', 'Var %', 'Result']), out = [H];
      shown.forEach(x => { out.push([x.m, x.d].concat(bin ? [''] : []).concat([x.s, x.u, x.ai, x.ao, x.pi, x.po, x.v, pct(x.v, base(x)), RL[x.r][1]]));
        if (bin) x.bins.forEach(b => out.push([x.m, x.d, b[0], x.s, x.u, b[1], b[2], '', '', '', '', b[3] ? 'transfer' : ''])); });
      download('mb51-compare-' + D.date + (bin ? '-bins' : '') + '.csv', out); };
  }
  function mb51View() {
    // Like SAP check (Kim, 25 Dec): the Filter panel starts closed the first time; the Filter button opens and closes it after that.
    try { const fk = 'fb_open_' + location.pathname.replace(/[^a-z0-9]+/gi, '_') + 'moves'; if (localStorage.getItem(fk + '_A') === null) { localStorage.setItem(fk + '_A', '1'); localStorage.setItem(fk, '0'); } } catch (e) { /* private window */ }
    // Kim, 5 Dec: opens on the last 7 days, joined from the MB51 files in Google Drive by themselves.
    // 25 Dec (Kim: "still load auto"): no automatic MB51 load on open; press Compare to load the range.
    if (!DEMO && !OD.mbl) OD.mbl = 1;
    // Kim, 4 Dec: Movements back to the 2 Dec version (upload MB51 only). Compare / auto-check / OneDrive code is kept but not shown.
    loadGi('moves'); loadVar('moves');
    // Speed (Kim, 4 Dec "super slow" with the July MB51, 41k lines): the compare is worked out once per file + ledger, and the table
    // draws 300 lines at a time ("Show more"); totals and chips still count every line.
    const F = MB.F, ck = MB.ck || {}, res = !MB.rows ? null : ck.rows === MB.rows && ck.led === mbLed(mbFrom()) && ck.stock === D.stock ? ck.res : (MB.ck = { rows: MB.rows, led: mbLed(mbFrom()), stock: D.stock, res: mbCompare() }).res;
    const LL = res ? res.list : [];
    // Variance lines ticked for an investigation (Kim, 8 Dec): not matched, not a correction.
    const invPick = () => LL.filter(x => MB.tick.has(x.key) && x.res !== 'ok' && x.res !== 'cor');
    const corOf = x => { const g = GI.map[String(x.key).toUpperCase()]; return !!(g && String(g.file || '').indexOf(COR) === 0); };
    LL.forEach(x => { if (x.res === 'cor' || corOf(x)) x.res = 'cor'; });
    const giLine = x => (corOf(x) ? null : GI.map[String(x.key).toUpperCase()] || null);
    // Warehouse and SLoc are applied to the lines before they are added up per product (Kim, 25 Dec: "nothing show"), so totals and chips count only those.
    const LW = asArr(F.wh).length || asArr(F.sloc).length ? LL.filter(x => inSel(F.wh, x.wh) && (!asArr(F.sloc).length || String(x.sloc || '-').split(', ').some(v => asArr(F.sloc).indexOf(v) >= 0))) : LL;
    const byP = MB.by === 'mat' || MB.by === 'matbin', L = byP ? mbGroup(LW) : LW;
    // A product row is GI confirmed when all its lines are; ticking it ticks its lines.
    const giOf = x => (x.agg ? (L0 => (L0.length && L0.every(giLine) ? giLine(L0[0]) : null))(x.lines.filter(l => l.res !== 'cor')) : giLine(x));   // corrections don't count (Kim, 17 Dec)
    const keysOf = x => (x.agg ? x.lines.filter(l => !giLine(l) && l.res !== 'cor').map(l => l.key) : [x.key]);
    // Undo a GI confirm / correction (Kim, 17 Dec): admin, or the person who confirmed it.
    const giKeys = x => (x.agg ? x.lines : [x]).map(l => String(l.key).toUpperCase()).filter(k => GI.map[k]);
    const meN = String((S.user && (S.user.fullName || S.user.name)) || '').trim().toUpperCase();
    const giMay = x => !!(S.user && S.user.admin) || (meN && giKeys(x).every(k => String(GI.map[k].by || '').trim().toUpperCase() === meN));
    const giUb = (x, i, ic) => (giMay(x) && giKeys(x).length ? `<button type="button" class="cmundo" data-giu="${i}" title="${esc(T('ចុចដើម្បីធ្វើអោយដូចដើម', 'Click to undo'))}">${ic}</button>` : `<span class="muted">${ic}</span>`);
    const ticked = x => { const k = keysOf(x); return k.length > 0 && k.every(v => MB.tick.has(v)); };
    const split = (v, sel) => !sel.length || String(v || '').split(', ').some(m => sel.indexOf(m) >= 0);
    const XP = { res: x => inSel(F.res, x.res), note: x => inSel(F.note, x.note || '-'), gi: x => inSel(F.gi, giOf(x) ? 'gi' : '-'), doc: x => split(x.doc, F.doc), ref: x => inSel(F.ref, x.ref),
      user: x => split(x.users, F.user), mvt: x => split(x.mvt, F.mvt), wh: x => inSel(F.wh, x.wh), grp: x => inSel(F.grp, x.grp), grp2: x => inSel(F.grp2, x.grp2 || '-'), sloc: x => inSel(F.sloc, x.sloc || '-'), atype: x => split(x.atype, F.atype), day: x => (!F.dfrom || x.day >= F.dfrom) && (!F.dto || (x.day && x.day <= F.dto)),
      q: x => hit(F.q, [x.ref, x.doc, x.material, x.desc, x.batch, x.bin]) };
    const xopt = linked(L, XP), fkey = { users: 'user' };
    const uq = f => withSel(xopt(fkey[f] || f, x => x[f]), F[fkey[f] || f]);
    const st = (key, val, opts) => { const set = xopt(key, val); return opts.filter(o => !res || set.has(o[0]) || asArr(F[key]).indexOf(o[0]) >= 0); };
    const rows = L.filter(x => (!MB.only || MB.only.has(String(x.key).toUpperCase())) && inSel(F.res, x.res) && inSel(F.note, x.note || '-') && inSel(F.gi, giOf(x) ? 'gi' : '-') && split(x.doc, F.doc) && inSel(F.ref, x.ref) && split(x.users, F.user) && (!F.mvt.length || String(x.mvt).split(', ').some(m => F.mvt.indexOf(m) >= 0)) && inSel(F.grp, x.grp) && inSel(F.grp2, x.grp2 || '-') && split(x.atype, F.atype) && (!F.dfrom || x.day >= F.dfrom) && (!F.dto || (x.day && x.day <= F.dto))
      && hit(F.q, [x.ref, x.doc, x.material, x.desc, x.batch, x.bin]));
    const cnt = k => L.filter(x => x.res === k).length;
    const sumU = f => { const u = {}; rows.forEach(x => { if (x[f] == null) return; u[x.uom] = (u[x.uom] || 0) + Number(x[f]); }); return Object.keys(u).sort().map(k => `${fmtQty(round3(u[k]))} ${esc(k)}`).join('<br>') || '0'; };
    const sq = v => (v == null ? '—' : `<span class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtQty(Math.abs(v))}</span>`);
    const ATL = { IN: typeLabel('IN'), OUT: typeLabel('OUT'), TRANSFER: typeLabel('TRANSFER') };
    const atPill = x => String(x.atype || '').split(', ').filter(Boolean).map(a => `<span class="atp at-${a.toLowerCase()}${x.atSap ? ' sap' : ''}" title="${x.atSap ? esc(T('ពី Movement type ក្នុង SAP', 'From the SAP movement type')) : ''}">${a === 'IN' ? '⬇' : a === 'OUT' ? '⬆' : '⇄'} ${esc(ATL[a] || a)}</span>`).join(' ');
    const prodGrp = k => Array.from(new Set((S.products || []).map(p => p[k]).filter(Boolean))).sort();
    // Before Compare: Material Group and L2 come from the product master, Warehouse comes from the Warehouse tab; App type, Result and GI Status show their fixed choices.
    const FL = [['mbwh', T('ឃ្លាំង', 'Warehouse'), 'wh', Array.from(new Set(Object.values(D.whSloc || {}).concat(LL.map(x => x.wh)).filter(Boolean))).sort().map(v => [v, v])], ['mbsloc', 'SLoc', 'sloc', Array.from(new Set(Object.keys(D.whSloc || {}).concat(...LL.map(x => String(x.sloc || '').split(', ')), asArr(F.sloc)).filter(Boolean))).sort().map(v => [v, v])], ['mbuser', T('អ្នកប្រើ', 'User'), 'user', uq('users').map(v => [v, v])], ['mbgrp', T('ក្រុមសម្ភារៈ', 'Material Group'), 'grp', (res ? uq('grp') : prodGrp('group')).map(v => [v, v])],
      ['mbgrp2', T('ក្រុមសម្ភារៈ L2', 'Material Group L2'), 'grp2', (res ? withSel(xopt('grp2', x => x.grp2 || '-'), F.grp2) : prodGrp('group2')).map(v => [v, v === '-' ? '—' : v])],
      ['mbatype', T('ប្រភេទក្នុងកម្មវិធី', 'App type'), 'atype', st('atype', x => x.atype, ['IN', 'OUT', 'TRANSFER'].map(a => [a, ATL[a]]))], ['mbres', T('លទ្ធផល', 'Result'), 'res', st('res', x => x.res, Object.keys(MBR).map(k => [k, T(MBR[k][0], MBR[k][1])]))],
      ['mbgi', 'GI Status', 'gi', st('gi', x => (giOf(x) ? 'gi' : '-'), [['gi', T('បាន GI', 'GI confirmed')], ['-', T('មិនទាន់ GI', 'Not yet GI')]])], ['mbdoc', 'Mat. doc', 'doc', uq('doc').map(v => [v, v])]];
    // Different % (Kim, 5 Dec) = total difference ÷ total MB51, follows the filters.
    const sapAbs = rows.reduce((a, x) => a + Math.abs(Number(x.sapQty) || 0), 0), difSum = rows.reduce((a, x) => a + (x.res === 'cor' || x.res === 'bin' ? 0 : Number(x.diff) || 0), 0);
    const difPct = sapAbs ? Math.round(difSum / sapAbs * 1000) / 10 : 0;
    const pf = MB.pf || (MB.R ? MB.R.from : res ? res.from : dAgo(6)), pt = MB.pt || (MB.R ? MB.R.to : res ? res.to : dAgo(0));
    const QK = [['today', T('ថ្ងៃនេះ', 'Today'), dAgo(0), dAgo(0)], ['yest', T('ម្សិលមិញ', 'Yesterday'), dAgo(1), dAgo(1)], ['7', T('៧ ថ្ងៃចុងក្រោយ', 'Last 7 days'), dAgo(6), dAgo(0)], ['month', T('ខែនេះ', 'This month'), dAgo(0).slice(0, 8) + '01', dAgo(0)]];
    // Ref. App = reference typed in the app; Ref. MB51 = Reference column of the MB51 lines (Kim, 7 Dec).
    const dmy2 = v => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '-' + m[2] + '-' + m[1].slice(2) : String(v || ''); };   // dd-mm-yy (Kim, 14 Dec)
    const refApp = x => ((x.ar || []).length ? x.ref || '' : '');
    // Kim, 14 Dec: Stock IN is checked against MB51 PO / Order (GR lines carry the truck plate in Reference). Show the MB51 value
    // that equals the app reference (Reference, PO or Order); for an IN line without a match show PO / Order, else Reference.
    const refSap = x => { const a = rn(refApp(x)), isIn = /IN/.test(String(x.atype || x.dir || ''));
      return Array.from(new Set((x.sl || []).map(r => { const c = [r.ref, r.po, r.ord].map(v => String(v || '')).filter(Boolean), m = a && c.find(v => rn(v) === a);
        return m || (isIn ? String(r.po || r.ord || r.ref || '') : String(r.ref || r.po || r.ord || '')); }).filter(Boolean))).join(', '); };
    // Same number in Ref. App and Ref. MB51 (leading 00 ignored): both cells green.
    const rn = v => String(v || '').trim().toUpperCase().replace(/^0+(?=\w)/, '');
    const refEq = x => { const a = rn(refApp(x)); return !!a && refSap(x).split(', ').some(b => rn(b) === a); };
    // Product view: Summary (one row per product) or By reference (its lines under it), Kim 7 Dec.
    const detRows = x => (byP && MB.det && x.agg ? (x.lines || []).map(l => `<tr class="mbsub mbdet"><td class="tk"></td><td>${esc(dmy(String(l.when || '').slice(0, 10)))}</td><td>${esc(l.post || '')}</td><td>${atPill(l)}</td><td class="mono${refEq(l) ? ' refeq' : ''}">${esc(refApp(l))}</td><td class="mono${refEq(l) ? ' refeq' : ''}">${esc(refSap(l))}</td><td class="mono">${esc(l.doc || '')}</td><td>${esc(l.mvt || '')}</td><td></td><td></td><td class="mono">${esc(l.batch || '')}</td><td class="mono">${esc(l.bin || '')}</td><td>${esc(l.sloc || '')}</td><td class="num mono">${sq(l.appQty)}</td><td class="num mono">${sq(l.sapQty)}</td><td class="num mono">${l.diff ? sq(l.diff) : ''}</td><td>${esc(l.uom || '')}</td><td>${MBR[l.res] ? `<span class="st ${MBR[l.res][2]}">${T(MBR[l.res][0], MBR[l.res][1])}</span>` : ''}</td><td></td><td></td></tr>`).join('') : '');
    const subRows = x => (MB.by === 'matbin' && x.agg ? Object.keys(x.bins).sort().map(b => `<tr class="mbsub"><td class="tk"></td>${'<td></td>'.repeat(10)}<td class="mono">↳ ${esc(b)}</td><td></td><td class="num mono">${sq(x.bins[b])}</td>${'<td></td>'.repeat(6)}</tr>`).join('') : '');
    view(`
      <div class="fb-wrap">${repHead('moves', '🔄 ' + T('ចលនាស្តុក (សៀវភៅប្រតិបត្តិការ)', 'Movements (stock ledger)'), (res && can('export') ? `<button type="button" class="fb-btn" id="exp">${FB.xl} Excel</button>` : '') + (res ? `<button type="button" class="fb-btn" id="dsmr">📄 ${T('របាយការណ៍ប្រចាំថ្ងៃ PDF', 'Daily report PDF')}</button>` : '')
        // Kim, 7 Dec 2026: everyone uses the same files from the SAP Inbox, so no upload by hand (demo keeps it).
        + (DEMO ? `<label class="fb-btn file" title="${esc(T('បម្រុង: នាំចូលឯកសារដោយដៃ', 'Backup: choose a file by hand'))}">⬆ ${T('នាំចូល MB51', 'Upload MB51')}<input type="file" id="mbFile" accept=".csv,.txt,.xlsx,.xlsm,.xls" hidden></label>` : '') + (DEMO ? `<button type="button" class="fb-btn" id="mbSample">${T('គំរូ MB51', 'Sample MB51')}</button>` : ''),
        () => { Object.assign(F, { res: [], note: [], gi: [], doc: [], ref: [], user: [], mvt: [], wh: [], grp: [], grp2: [], sloc: [], atype: [], dfrom: '', dto: '', q: '' }); moves(); }, true)}
      ${FB.panel('moves', `<label class="fb-field fb-range">📅 ${T('ថ្ងៃ Post', 'Posting date')}<span><input type="date" id="mbdf" value="${esc(pf)}" max="${dAgo(0)}"><i>–</i><input type="date" id="mbdt" value="${esc(pt)}" max="${dAgo(0)}"></span></label>`
        + `<div class="fb-field">${T('រហ័ស', 'Quick')}<div class="fb-seg">${QK.map(o => `<button type="button" data-mbd="${o[0]}" class="${pf === o[2] && pt === o[3] ? 'on' : ''}">${o[1]}</button>`).join('')}</div></div>`
        + FB.field(T('ប្រៀបធៀបតាម', 'Compare by'), `<select id="mbBy">${[['line', T('ជួរ (ឯកសារយោង)', 'Line (reference)')], ['mat', T('ផលិតផល', 'Product')], ['matbin', T('ផលិតផល + ទីតាំង', 'Product + Bin')]].map(o => `<option value="${o[0]}"${MB.by === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>`)
        + `<button type="button" class="fb-show" id="mbGo"${MB.busy ? ' disabled' : ''}>⇄ ${T('ប្រៀបធៀប', 'Compare')}</button>`
        + (res ? FB.search('mbq', T('ស្វែងរក ឯកសារយោង សម្ភារៈ Batch', 'Search reference, material, batch'), F.q) : '')
        + `<span class="mbused muted">${MB.busy ? `⏳ ${T('កំពុងបើកឯកសារ MB51', 'Opening MB51 files')} ${esc(MB.busy)}` : res && !MB.R ? `📄 ${esc(MB.name)}` : ''}</span>`
        + (MB.err ? `<span class="bad">⚠️ ${esc(MB.err)}</span>` : '') + (OD.err ? `<span class="bad">⚠️ ${esc(OD.err)}</span>` : '')
        + (MB.R && MB.miss.length && !MB.busy ? `<div class="mbmiss">⚠️ ${T('គ្មានឯកសារ MB51 សម្រាប់ថ្ងៃ', 'No MB51 file for')} ${MB.miss.map(d => esc(dmy(d).slice(0, 5).replace('-', '/'))).join(', ')}</div>` : '')
        + `<div class="mbfl">${FL.map(f => msel(f[0], f[1], f[3], F[f[2]], true)).join('')}</div>`)}</div>
      ${res ? `<div class="mbchips">${[['', T('កម្មវិធី', 'App'), LW === LL ? res.nApp : LW.reduce((a, x) => a + x.ar.length, 0), ''], ['', 'MB51', LW === LL ? res.nSap : LW.reduce((a, x) => a + x.sl.length, 0), ''], ['ok', T('ត្រូវគ្នា', 'Matched'), cnt('ok'), 'in'], ['qty', T('ចំនួនខុស', 'Qty different'), cnt('qty'), 'warn'],
        ['sap', T('មានតែក្នុង SAP', 'Only in SAP'), cnt('sap'), cnt('sap') ? 'out' : ''], ['app', T('មានតែក្នុងកម្មវិធី', 'Only in app'), cnt('app'), cnt('app') ? 'out' : ''], ['', T('ត្រូវគ្នា', 'match'), (L.length ? Math.round(cnt('ok') / L.length * 100) : 0) + '%', ''],
        ['', T('ខុសគ្នា %', 'Different %'), (difPct > 0 ? '+' : difPct < 0 ? '−' : '') + Math.abs(difPct) + '%', difPct ? 'out' : ''],
        ['gi', T('បាន GI', 'GI confirmed'), L.filter(giOf).length, 'in']].map(c => `<button type="button" class="mbchip ${c[3]}${c[0] && (c[0] === 'gi' ? F.gi.length === 1 && F.gi[0] === 'gi' : F.res.length === 1 && F.res[0] === c[0]) ? ' on' : ''}"${c[0] ? ` data-chip="${c[0]}"` : ' disabled'}><b>${c[2]}</b> ${c[1]}</button>`).join('')}
        ${MB.only ? `<span class="invonly">🔎 ${T('បង្ហាញតែជួរដែលបានចាត់តាំង', 'Showing only the assigned lines')} (${rows.length}) <button type="button" class="fb-btn" id="invAll">${T('បង្ហាញទាំងអស់', 'Show all')}</button></span>` : ''}
        <span class="mbacts">${byP ? `<span class="fb-seg mbdetseg"><button type="button" data-mbdet="0" class="${MB.det ? '' : 'on'}">${T('សង្ខេប', 'Summary')}</button><button type="button" data-mbdet="1" class="${MB.det ? 'on' : ''}">${T('តាមឯកសារយោង', 'By reference')}</button></span>` : ''}${canInv() ? `<button type="button" class="fb-btn inv" id="invBtn"${invPick().length ? '' : ' disabled'}>🔎 ${T('ចាត់តាំងស៊ើបអង្កេត', 'Assign Investigation')} (<span id="invN">${invPick().length}</span>)</button>` : ''}<button type="button" class="fb-btn pri" id="giBtn"${MB.tick.size ? '' : ' disabled'}>✔ Confirm GI (${MB.tick.size})</button><button type="button" class="fb-btn" id="corBtn"${MB.tick.size ? '' : ' disabled'} title="${esc(T('ចលនាក្នុងកម្មវិធីសម្រាប់កែការបញ្ចូលខុស (មិនមានក្នុង SAP)', 'App movements made only to fix a wrong input (not in SAP)'))}">✎ ${T('កែការបញ្ចូលខុស', 'Mark as correction')}</button><button type="button" class="fb-btn" data-tcopen>⚙️ ${T('ជួរឈរ', 'Columns')}</button></span></div>
      <section class="screp"><table class="rep mbtbl"><thead><tr><th class="tk"><input type="checkbox" id="mbAll" aria-label="${T('ធីកទាំងអស់', 'Tick all')}"${rows.some(x => keysOf(x).length) && rows.filter(x => keysOf(x).length).every(ticked) ? ' checked' : ''}></th><th>${T('ថ្ងៃក្នុងកម្មវិធី', 'Date app')}</th><th>${T('ថ្ងៃ Post', 'Posting date')}</th><th>${T('ប្រភេទក្នុងកម្មវិធី', 'App type')}</th><th>Ref. App</th><th>Ref. MB51</th><th>Mat. doc</th><th>Mvt</th><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>Batch</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('ឃ្លាំង', 'Warehouse')}</th><th>SLoc</th><th class="num">${T('ចំនួនកម្មវិធី', 'App qty')}</th><th class="num">${T('ចំនួន MB51', 'MB51 qty')}</th><th class="num">${T('ខុសគ្នា', 'Diff')}</th><th>UoM</th><th>${T('លទ្ធផល', 'Result')}</th><th>GI Status</th><th>${T('បញ្ជាក់ GI ដោយ', 'Confirmed GI By')}</th><th>${T('កំណត់សម្គាល់', 'Remark')}</th></tr></thead><tbody>
        ${rows.slice(0, MB.lim || 300).map((x, i) => `<tr class="go" data-mbi="${i}"><td class="tk">${x.res === 'cor' ? giUb(x, i, '✎') : giOf(x) ? giUb(x, i, '✓') : keysOf(x).length ? `<input type="checkbox" data-tk="${i}"${ticked(x) ? ' checked' : ''}>` : ''}</td><td>${esc(dmy2(String(x.when).slice(0, 10)))}</td><td>${esc((ps => (x.agg && ps.length > 2 ? dmy2(ps[0]) + ' … ' + dmy2(ps[ps.length - 1]) : ps.map(dmy2).join(', ')))(String(x.post || '').split(', ').filter(Boolean)))}</td><td>${atPill(x)}</td><td class="mono${!x.agg && refEq(x) ? ' refeq' : ''}">${esc(x.agg ? x.lines.length + ' ' + T('ជួរ', 'lines') : refApp(x))}</td><td class="mono${!x.agg && refEq(x) ? ' refeq' : ''}">${esc(x.agg ? (n => n ? n + ' refs' : '')(refSap(x) ? refSap(x).split(', ').length : 0) : refSap(x))}</td><td class="mono">${esc(x.agg ? (x.doc ? x.doc.split(', ').length + ' docs' : '') : x.doc)}</td><td>${esc(x.mvt)}</td><td class="mono">${esc(x.material)}</td><td>${esc(x.desc)}</td><td class="mono">${esc(x.batch)}</td><td class="mono">${esc(x.bin)}</td><td>${esc(x.wh || '')}</td><td>${esc(x.sloc)}</td>
          <td class="num mono">${sq(x.appQty)}</td><td class="num mono">${sq(x.sapQty)}</td><td class="num mono"><b>${x.diff ? sq(x.diff) : ''}</b></td><td>${esc(x.uom)}</td><td><span class="st ${MBR[x.res][2]}">${T(MBR[x.res][0], MBR[x.res][1])}</span></td><td>${giOf(x) ? `<span class="st st-match" title="${esc(giOf(x).at + ' · ' + giOf(x).by)}">GI ✓ ${esc(String(giOf(x).at).slice(5, 10))}</span>` : ''}</td><td>${giOf(x) ? esc(giOf(x).by || '') : ''}</td><td>${(c => (c && c.Reason ? `<span class="st st-sap" title="${esc(c.Remark || '')}">${esc(lbl(RSN, c.Reason))}</span> ` : '') + invTag(c))(openCase('mb51', x.key))}${x.note ? `<span class="st st-var" title="MB51: ${esc(x.sbatch)}">${T('Batch ខុស', 'Batch different')}</span> <span class="muted mono">MB51 ${esc(x.sbatch)}</span>` : ''}</td></tr>${subRows(x)}${detRows(x)}`).join('')
          || `<tr><td class="muted" colspan="22">${T('រកមិនឃើញ', 'Nothing found')}</td></tr>`}${rows.length > (MB.lim || 300) ? `<tr><td colspan="22"><button type="button" class="fb-btn" id="mbMore">▾ ${T('បង្ហាញបន្ថែម', 'Show more')} (${rows.length - (MB.lim || 300)} ${T('ជួរទៀត', 'more lines')})</button> <button type="button" class="fb-btn" id="mbAllRows">${T('បង្ហាញទាំងអស់', 'Show all')}</button></td></tr>` : ''}</tbody>
        <tfoot><tr class="gtot"><th></th><th>${T('សរុប', 'Subtotal')} (${rows.length})<span id="mbTk">${MB.tick.size ? ` · ☑ ${MB.tick.size}` : ''}</span></th>${'<th></th>'.repeat(12)}<th class="num mono">${sumU('appQty')}</th><th class="num mono">${sumU('sapQty')}</th><th class="num mono">${sumU('diff')}</th><th></th><th></th><th></th><th></th><th></th></tr></tfoot></table></section>
      ${inboxNote(['mb51'])}${MB.R && MB.used.length && !MB.busy ? `<p class="mbused-b muted">${T('ឯកសារ MB51 ដែលបានប្រើ', 'MB51 files used')}: ${esc(dmy(MB.R.from).slice(0, 5).replace('-', '/'))} – ${esc(dmy(MB.R.to).slice(0, 5).replace('-', '/'))} (${MB.used.length} ${T('ឯកសារ', MB.used.length > 1 ? 'files' : 'file')})</p>` : ''}
      <p class="muted">${T('ជ្រើសថ្ងៃចាប់ពី និងដល់ (ឬប៊ូតុងរហ័ស) រួចចុច ប្រៀបធៀប។ កម្មវិធីរកឯកសារ MB51 ទាំងអស់ក្នុង Report Source Data ដែលមានថ្ងៃទាំងនោះ ហើយភ្ជាប់ជាមួយគ្នាដោយខ្លួនឯង។ ផលិតផល = បូក IN / OUT របស់សម្ភារៈនីមួយៗ; ផលិតផល + ទីតាំង = ដូចគ្នា បើកតាមទីតាំងក្នុងកម្មវិធី (MB51 គ្មានទីតាំង)។',
        'Pick From and To (or a Quick button), then press Compare. The app finds every MB51 file in Report Source Data that covers those days and joins them by itself. Line = App Reference matched with MB51 Reference / Material Document / PO / Order + Material + Batch. Product = each material added up for the range; Product + Bin = the same, opened by the app\'s bins (MB51 has no Bin, so SAP is checked per product). Different % = total difference ÷ total MB51.')}</p>` : MB.busy ? '' : `<p class="muted">${T('ជ្រើសថ្ងៃ រួចចុច ប្រៀបធៀប។', 'Pick the days, then press Compare.')}</p>`}`);
    pvWire('moves', moves);
    if (res) setTimeout(fitRep, 0);
    if ($('#mbMore')) $('#mbMore').onclick = () => { MB.lim = (MB.lim || 300) + 1000; moves(); };
    if ($('#mbAllRows')) $('#mbAllRows').onclick = () => { MB.lim = 1e9; moves(); };
    if ($('#mbFile')) $('#mbFile').onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
      if (/\.(xlsx|xlsm|xls)$/i.test(f.name)) {
        rd.onload = () => xlsxLib().then(X => { const wb = X.read(new Uint8Array(rd.result), { type: 'array', cellDates: true }); const sh = wb.Sheets[wb.SheetNames[0]];
          loadMb51(f.name, X.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '' })); }, () => toast(T('មិនអាចអាន Excel បានទេ', 'Could not read the Excel file')));
        rd.readAsArrayBuffer(f);
      } else { rd.onload = () => loadMb51(f.name, parseCsv(String(rd.result).replace(/^﻿/, ''))); rd.readAsText(f); } };
    // Posting date range (Kim, 5 Dec): Compare joins the MB51 files for those days; a Quick button runs at once.
    $('#mbdf').onchange = e => { MB.pf = e.target.value; };
    $('#mbdt').onchange = e => { MB.pt = e.target.value; };
    $('#mbGo').onclick = () => mbRange($('#mbdf').value, $('#mbdt').value);
    $$('[data-mbd]').forEach(b => { b.onclick = () => { const o = QK.find(q => q[0] === b.dataset.mbd); mbRange(o[2], o[3]); }; });
    $$('[data-mbdet]').forEach(b => { b.onclick = () => { MB.det = b.dataset.mbdet === '1'; try { localStorage.setItem('sc_mbdet', MB.det ? '1' : ''); } catch (er) { /* private */ } moves(); }; });
    $('#mbBy').onchange = e => { MB.by = e.target.value; MB.lim = 300; try { localStorage.setItem('sc_mbby', MB.by); } catch (er) { /* private */ } moves(); };
    if ($('#mbSample')) $('#mbSample').onclick = () => {
      const g = [['Material Document', 'Material', 'Batch', 'Posting Date', 'Storage location', 'Movement type', 'Quantity', 'Base Unit of Measure', 'Material Description', 'Reference', 'Purchase order']];
      D.ledger.filter(r => r.type === 'IN' || r.type === 'OUT').forEach((r, i) => { if (i % 7 === 3) return; const q = (Number(r.qtyIn) || 0) - (Number(r.qtyOut) || 0) + (i % 9 === 4 ? -5 : 0);
        g.push(['49008' + ('0000' + i).slice(-5), r.material, i % 11 === 6 ? 'X' + r.batch : r.batch, r.date, r.sloc, r.type === 'IN' ? '101' : '601', String(q), r.uom, r.desc, r.type === 'IN' ? '' : r.reference, r.type === 'IN' ? r.reference : '']); });
      const l0 = D.ledger[0] || {}; g.push(['4900899999', l0.material || 'PIPE-25X25', l0.batch || '', l0.date || dAgo(1), l0.sloc || '2010', '601', '-12', l0.uom || 'PC', l0.desc || '', '81039999', '']);
      loadMb51('MB51_sample.xlsx', g); };
    FL.forEach(f => mselWire(f[0], v => { F[f[2]] = v; moves(); }));   // wired before the no-compare return, so the boxes open before Compare (25 Dec)
    if (!res) return;
    $('#dsmr').onclick = () => (byP ? dsmrPdf(res, [].concat.apply([], rows.map(x => x.lines)), giLine) : dsmrPdf(res, rows, giOf));
    keep('#mbq', v => { F.q = v; moves(); });
    $$('tr[data-mbi]').forEach(tr => { tr.onclick = e => { if (e.target.closest('.tk')) return; mbDetail(rows[Number(tr.dataset.mbi)]); }; });
    // Ticking never redraws the table (Kim, 7 Dec: the table jumped): only the buttons and the count change.
    const tkUpd = () => { const n = MB.tick.size, g = $('#giBtn'), c = $('#corBtn'), t = $('#mbTk'), iv = $('#invBtn'), ni = invPick().length; if (iv) { iv.disabled = !ni; $('#invN').textContent = ni; }
      if (g) { g.disabled = !n; g.textContent = '✔ Confirm GI (' + n + ')'; } if (c) c.disabled = !n; if (t) t.textContent = n ? ' · ☑ ' + n : ''; };
    $$('[data-giu]').forEach(el => { el.onclick = async e => { e.stopPropagation(); const x = rows[Number(el.dataset.giu)], keys = giKeys(x); if (!keys.length) return;
      if (!window.confirm(T('ធ្វើអោយដូចដើម? (ដក GI / កែតម្រូវ ' + keys.length + ' បន្ទាត់)', 'Undo? (removes GI / correction on ' + keys.length + ' line' + (keys.length > 1 ? 's' : '') + ')'))) return;
      try { if (!DEMO) await SC.api('giUndo', { keys: keys }); keys.forEach(k => { delete GI.map[k]; }); MB.ck = null; toast(T('បានធ្វើអោយដូចដើម', 'Undone')); }
      catch (er) { toast(/Unknown action/i.test(er.message || er) ? T('សូម Admin បិទភ្ជាប់ Stock.gs ថ្មី', 'Ask the admin to re-paste the new Stock.gs') : errText(er)); }
      route(); }; });
    $$('[data-tk]').forEach(cb => { cb.onchange = () => { keysOf(rows[Number(cb.dataset.tk)]).forEach(k => (cb.checked ? MB.tick.add(k) : MB.tick.delete(k))); tkUpd(); }; });
    $('#mbAll').onchange = e => { rows.forEach(x => keysOf(x).forEach(k => (e.target.checked ? MB.tick.add(k) : MB.tick.delete(k)))); $$('[data-tk]').forEach(cb => { cb.checked = e.target.checked; }); tkUpd(); };
    $('#giBtn').onclick = () => giConfirm(LL.filter(x => MB.tick.has(x.key) && !giLine(x) && x.res !== 'cor'));
    if ($('#invBtn')) $('#invBtn').onclick = () => invForm(invPick(), res);
    if ($('#invAll')) $('#invAll').onclick = () => { MB.only = null; moves(); };
    if ($('#corBtn')) $('#corBtn').onclick = () => giConfirm(LL.filter(x => MB.tick.has(x.key) && !giLine(x) && x.res !== 'cor'), true);
    $$('[data-chip]').forEach(b => { b.onclick = () => { const c = b.dataset.chip, on = b.classList.contains('on');
      if (c === 'gi') F.gi = on ? [] : ['gi']; else F.res = on ? [] : [c]; moves(); }; });
    if ($('#exp')) $('#exp').onclick = () => download('mb51-compare.csv', [['Date app', 'Posting date', 'App type', 'Ref. App', 'Ref. MB51', 'Material Document', 'Movement type', 'Material', 'Description', 'Batch', 'Bin', 'SLoc', 'App qty', 'MB51 qty', 'Diff', 'UoM', 'Result', 'GI Status', 'GI confirmed at', 'Confirmed GI By', 'Remark', 'MB51 batch', 'MB51 file']]
      .concat(rows.map(x => [x.when, x.post, x.atype, refApp(x), refSap(x), x.doc, x.mvt, x.material, x.desc, x.batch, x.bin, x.sloc, x.appQty == null ? '' : x.appQty, x.sapQty == null ? '' : x.sapQty, x.diff, x.uom, MBR[x.res][1], giOf(x) ? 'GI' : '', giOf(x) ? giOf(x).at : '', giOf(x) ? giOf(x).by || '' : '', x.note ? 'Batch different' : '', x.sbatch || '', MB.name])));
  }

  // ------------------------------------------------------------------ 📑 Document check (Kim, 7 Dec 2026, mockup B)
  // Scan the barcode of every SAP paper (DN, GR no.) with a USB scanner (types the number + Enter) or the phone camera, then
  // Compare: each scan vs the Reference of that day's Stock IN / OUT. Matched / Paper only / App only / Typo? / Other day / Repeat.
  // A number scanned before (any day) gives an alert: skip it, or keep both (saved with Flag Repeat). Scans live in the Doc Scans tab.
  const DC = { rows: null, at: 0, busy: false, err: '', day: dAgo(0), cmp: '', by: 'all', st: [], cam: { on: false, stream: null, timer: 0, last: '', lastAt: 0 }, dup: null, q: [], mode: 'scan', chain: null };
  if (DEMO) DC.rows = [];
  function loadDocs(force) {
    if (DEMO || DC.busy || (!force && Date.now() - DC.at < 30000)) return;
    if (!DC.rows) { const c = SC.cget('docList', {}); if (c) DC.rows = c.rows || []; }
    DC.busy = true;
    SC.api('docList', {}).then(r => { DC.rows = (r && r.rows) || []; DC.err = ''; }, e => { DC.err = /Unknown action/i.test(e.message || e) ? T('សូម Admin បិទភ្ជាប់ Stock.gs ថ្មី', 'Ask the admin to re-paste the new Stock.gs') : errText(e); })
      .then(() => { DC.busy = false; DC.at = Date.now(); docRedraw(); });
  }
  const docNum = v => String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, '').replace(/^0+(?=\d)/, '');
  const docTime = () => new Date().toTimeString().slice(0, 8);
  const lev1 = (a, b) => { if (a === b) return false; if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 6) return false;
    let i = 0, j = 0, e = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++e > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return e + (a.length - i) + (b.length - j) <= 1; };
  function beep(ok) { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = ok ? 1200 : 300; g.gain.value = 0.08;
    o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + (ok ? 0.08 : 0.35)); } catch (e) { /* no audio */ } if (!ok && navigator.vibrate) navigator.vibrate([120, 60, 120]); }
  // One scan: a repeat (in the list already) asks first; else it shows at once and is saved in the background.
  function docAdd(raw, keepIt, quiet) {
    const num = docNum(raw); if (!num) return;
    if (num.length < 4) { toast(T('លេខខ្លីពេក', 'Number too short')); beep(false); return; }
    const rows = DC.rows || [], old = rows.filter(r => r.flag !== 'Note' && docNum(r.number) === num);
    if (old.length && !keepIt) { if (S.view === 'docscan') keepIt = true; else { DC.dup = { num: num, old: old[old.length - 1] }; beep(false); docRedraw(); return; } }
    const tmp = { id: 'tmp' + Date.now() + Math.random(), date: dAgo(0), time: docTime(), number: num, by: (S.user && S.user.name) || '', email: (S.user && S.user.email) || '', flag: old.length ? 'Repeat' : '', note: '', pending: !DEMO };
    rows.push(tmp); DC.rows = rows; DC.dup = null; if (!quiet) beep(!old.length);
    if (DC.day !== dAgo(0)) DC.day = dAgo(0);
    docRedraw();
    if (DEMO) { tmp.pending = false; return; }
    // Saved one after another in the background (a pasted list = many scans).
    const send = keep => SC.api('docScan', { number: num, keep: !!keep, device: DC.cam.on ? 'camera' : 'scanner' });
    DC.chain = (DC.chain || Promise.resolve()).catch(() => {}).then(() => send(keepIt).then(r => (r && r.repeat && S.view === 'docscan') ? (tmp.flag = 'Repeat', beep(false), send(true)) : r)).then(r => {
      const i = DC.rows.indexOf(tmp);
      if (r && r.repeat) { if (i >= 0) DC.rows.splice(i, 1); DC.dup = { num: num, old: r.repeat }; beep(false); }
      else if (r && r.row && i >= 0) DC.rows[i] = r.row;
    }, e => { const i = DC.rows.indexOf(tmp); if (i >= 0) DC.rows.splice(i, 1);
      toast('⚠️ ' + num + ': ' + (/Unknown action/i.test(e.message || e) ? T('សូម Admin បិទភ្ជាប់ Stock.gs ថ្មី', 'Ask the admin to re-paste the new Stock.gs') : errText(e))); })
      .then(() => { docRedraw(); });
  }
  function docCompare(day) {
    const scans = (DC.rows || []).filter(r => r.date === day && r.flag !== 'Note' && (DC.by === 'all' || String(r.email).toLowerCase() === String((S.user && S.user.email) || '').toLowerCase()));
    const notes = {}; (DC.rows || []).filter(r => r.flag === 'Note').forEach(r => { notes[docNum(r.number)] = r; });
    const revd = new Set(D.ledger.map(r => r.reverses).filter(Boolean));
    const mv = D.ledger.filter(r => (r.type === 'IN' || r.type === 'OUT') && !revd.has(r.id) && !r.reverses);
    const app = {}, any = {};
    mv.forEach(r => { const k = docNum(r.reference); if (k) (any[k] = any[k] || []).push(r); if (String(r.date) !== day) return; const kk = k || '—' + r.id; (app[kk] = app[kk] || []).push(r); });
    const out = [], seen = {}, sumOf = L => { const o = {}; L.forEach(r => { const u = String(r.uom || '').toUpperCase(); o[u] = round3((o[u] || 0) + (Number(r.qtyIn) || 0) + (Number(r.qtyOut) || 0)); }); return Object.keys(o).map(u => fmtQty(o[u]) + ' ' + u).join(' + '); };
    const row = (st, paper, ref, L, s) => ({ st: st, paper: paper, ref: ref, L: L || [], s: s || null, type: Array.from(new Set((L || []).map(r => r.type))).join(', '), bin: Array.from(new Set((L || []).map(r => r.bin))).join(', '),
      qty: L && L.length ? sumOf(L) : '', who: [s ? s.by + ' ' + String(s.time).slice(0, 5) : '', Array.from(new Set((L || []).map(r => String(r.user || '').split('@')[0]))).join(', ')].filter(Boolean).join(' · '), date: L && L[0] ? L[0].date : '' });
    scans.forEach(s => { const k = docNum(s.number);
      if (s.flag === 'Repeat') { out.push(row('rep', s.number, app[k] ? s.number : '', app[k], s)); return; }
      if (seen[k]) return; seen[k] = 1;
      if (app[k]) out.push(row('ok', s.number, s.number, app[k], s));
      else if (any[k]) out.push(row('day', s.number, s.number, any[k], s));
      else out.push(row('paper', s.number, '', null, s)); });
    const appOnly = Object.keys(app).filter(k => !seen[k]);
    out.filter(x => x.st === 'paper').forEach(x => { const k = docNum(x.paper), t = appOnly.find(a => a.charAt(0) !== '—' && lev1(k, a));
      if (t) { x.st = 'typo'; x.ref = app[t][0].reference; x.L = app[t]; Object.assign(x, row('typo', x.paper, app[t][0].reference, app[t], x.s)); appOnly.splice(appOnly.indexOf(t), 1); } });
    appOnly.forEach(k => { const L = app[k], n = notes[k.charAt(0) === '—' ? '' : k]; out.push(Object.assign(row('app', '', L[0].reference || '', L, null), { note: n ? n.note + ' (' + n.by + ')' : '' })); });
    const ord = { typo: 0, paper: 1, app: 2, day: 3, rep: 4, ok: 5 };
    return out.sort((a, b) => ord[a.st] - ord[b.st] || String(a.paper || a.ref).localeCompare(String(b.paper || b.ref)));
  }
  const DST = { ok: ['ត្រូវគ្នា', 'Matched', 'st-match'], paper: ['មានតែក្រដាស', 'Paper only', 'st-var'], app: ['មានតែក្នុងកម្មវិធី', 'App only', 'st-var'], typo: ['វាយខុស?', 'Typo?', 'st-var'],
    day: ['ថ្ងៃខុសគ្នា', 'Other day', 'st-var'], rep: ['ស្កេនម្តងទៀត', 'Repeat scan', 'st-rep'] };
  function docOpenMove(ref) { Object.assign(F, { mq: ref, mfrom: '', mto: '' }); SC.step(pvGet('moves')); try { localStorage.setItem('sc_view_moves', 'table'); } catch (e) { /* private */ } stopDocCam(); moves(); }
  function stopDocCam() { const c = DC.cam; c.on = false; clearTimeout(c.timer); if (c.stream) c.stream.getTracks().forEach(t => t.stop()); c.stream = null; }
  async function startDocCam() {
    const c = DC.cam; c.on = true; docRedraw();
    if (DEMO) { c.timer = setTimeout(() => { if (c.on) { stopDocCam(); docAdd('50119' + Math.floor(10000 + Math.random() * 89999)); } }, 1200); return; }
    try {
      c.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (!c.on) { stopDocCam(); return; }
      const v = $('#dcVideo'); if (!v) { stopDocCam(); return; }
      v.srcObject = c.stream; await v.play();
      const ok2 = SC.twice();
      const tick = async () => { if (!c.on) return; const vv = $('#dcVideo'); if (!vv) { stopDocCam(); return; }
        const t = ok2(await SC.decodeQr(vv).catch(() => ''));
        // The same paper stays under the camera: the same number is taken once, then the camera waits for a new one.
        if (t && !(docNum(t) === c.last && Date.now() - c.lastAt < 4000)) { c.last = docNum(t); c.lastAt = Date.now(); docAdd(t); }
        else if (t) c.lastAt = Date.now();
        c.timer = setTimeout(tick, 200); };
      tick();
    } catch (e) { stopDocCam(); toast(T('បើកកាមេរ៉ាមិនបាន', 'Could not open the camera')); docRedraw(); }
  }
  // The scan screen is its own page (view 'docscan', from the home button); Movements › Doc check shows the report.
  function docRedraw() { if (S.view === 'docscan') docScanView(); else if (S.view === 'moves' && vMode('moves') === 'doc') docView(); }
  // Simple scan screen (Kim's mockup A, 7 Dec): count, one box (scan / type / paste a column), newest first, Finish = compare.
  function docSplit(t) { return String(t || '').split(/[\r\n\t,;]+/).map(x => x.trim()).filter(Boolean); }
  function docScanView() {
    loadLedger('moves', true); loadDocs();
    const td = dAgo(0), me = String((S.user && S.user.email) || '').toLowerCase(), admin = !!(S.user && S.user.admin);
    const list = (DC.rows || []).filter(r => r.date === td && r.flag !== 'Note').slice().reverse();
    const revd = new Set(D.ledger.map(r => r.reverses).filter(Boolean)), inApp = new Set();
    D.ledger.forEach(r => { if ((r.type === 'IN' || r.type === 'OUT') && !r.reverses && !revd.has(r.id) && String(r.date) === td) { const k = docNum(r.reference); if (k) inApp.add(k); } });
    const chip = r => r.flag === 'Repeat' ? `<span class="dcs-c bad">⛔ ${T('ស្កេនម្តងហើយ', 'Scanned before')}</span>`
      : inApp.has(docNum(r.number)) ? `<span class="dcs-c ok">✓ ${T('មានក្នុងកម្មវិធី', 'In app')}</span>` : `<span class="dcs-c warn">${T('មិនទាន់មានក្នុងកម្មវិធី', 'Not in app yet')}</span>`;
    view(`<div class="dcs">
      <div class="dcs-top"><b>📑 ${T('ស្កេនឯកសារ', 'Scan documents')}</b><button type="button" class="btn ghost sm" id="dcsClose">✕ ${T('បិទ', 'Close')}</button></div>
      <div class="dcs-cnt"><div><div class="dcs-big">${list.length}</div><div class="muted">${T('បានស្កេនថ្ងៃនេះ', 'scanned today')}</div></div>
        <button type="button" class="btn ghost" id="dcCam">${DC.cam.on ? '✖ ' + T('បិទកាមេរ៉ា', 'Close camera') : '📷 ' + T('កាមេរ៉ា', 'Camera')}</button></div>
      ${DC.cam.on ? `<div class="dc-cam"><video id="dcVideo" playsinline muted></video><i></i></div>` : ''}
      <form id="dcForm" class="dcs-in" autocomplete="off"><input id="dcNum" inputmode="numeric" enterkeyhint="done" placeholder="${esc(T('ស្កេន វាយ ឬបិទភ្ជាប់ពី Excel', 'Scan, type or paste from Excel'))}"><button type="submit" class="btn">＋</button></form>
      <div class="dcs-list">${list.map(r => `<div class="dcs-li${r.flag === 'Repeat' ? ' rep' : ''}"><b class="mono">${esc(r.number)}</b>${chip(r)}<span class="muted">${esc(String(r.time).slice(0, 5))}${r.pending ? ' ⏳' : ''}</span>${!r.pending && (admin || String(r.email).toLowerCase() === me) ? `<button type="button" class="dc-x" data-ddel="${esc(r.id)}" aria-label="${esc(T('លុប', 'Delete'))}">✕</button>` : ''}</div>`).join('') || `<p class="muted center">${T('មិនទាន់មានការស្កេនថ្ងៃនេះ', 'No scans yet today')}</p>`}</div>
      ${DC.err ? `<p class="bad">⚠️ ${esc(DC.err)}</p>` : ''}
      <button type="button" class="btn big dcs-go" id="dcsGo">⇄ ${T('មើលរបាយការណ៍ប្រៀបធៀប', 'View compare report')}</button>
    </div>`);
    const inp = $('#dcNum'), refocus = () => setTimeout(() => { const n = $('#dcNum'); if (n) n.focus(); }, 0);
    $('#dcForm').onsubmit = e => { e.preventDefault(); const L = docSplit(inp.value); inp.value = ''; L.forEach((v, i) => docAdd(v, false, i < L.length - 1)); refocus(); };
    inp.onpaste = e => { const t = (e.clipboardData || window.clipboardData) ? (e.clipboardData || window.clipboardData).getData('text') : ''; const L = docSplit(t); if (L.length < 2) return;
      e.preventDefault(); const n0 = (DC.rows || []).length; L.forEach((v, i) => docAdd(v, false, i < L.length - 1)); toast('✓ ' + ((DC.rows || []).length - n0) + ' ' + T('បានបន្ថែម', 'added')); refocus(); };
    if (!DC.cam.on && matchMedia('(pointer: fine)').matches) inp.focus();
    $('#dcCam').onclick = () => (DC.cam.on ? (stopDocCam(), docView()) : startDocCam());
    if (DC.cam.on && DC.cam.stream && $('#dcVideo')) { $('#dcVideo').srcObject = DC.cam.stream; $('#dcVideo').play().catch(() => {}); }
    $('#dcsClose').onclick = () => { stopDocCam(); S.view = 'home'; S.bin = null; route(); };
    $('#dcsGo').onclick = () => { stopDocCam(); DC.day = DC.cmp = td; DC.st = []; try { localStorage.setItem('sc_view_moves', 'doc'); } catch (e) { /* private */ } S.view = 'moves'; route(); };
    $$('[data-ddel]').forEach(b => { b.onclick = () => { const id = b.dataset.ddel, i = DC.rows.findIndex(r => r.id === id); if (i < 0) return; const r = DC.rows.splice(i, 1)[0]; docView();
      if (!DEMO) SC.api('docDel', { id: id }).then(() => toast(T('បានលុប ', 'Deleted ') + r.number), e => { DC.rows.push(r); toast('⚠️ ' + errText(e)); docRedraw(); }); }; });
  }
  // Write each scan's result to the sheet (Result column), only when it changed; background, no waiting.
  function docMark(res) {
    if (DEMO || !D.ledger.length) return;
    const lbl = x => x.st === 'ok' ? 'Matched' : x.st === 'paper' ? 'Paper only' : x.st === 'typo' ? 'Typo? app ref ' + x.ref : x.st === 'day' ? 'Other day ' + x.date : x.st === 'rep' ? 'Repeat' : '';
    const marks = res.filter(x => x.s && x.s.id && !/^tmp/.test(x.s.id)).map(x => ({ id: x.s.id, result: lbl(x) }));
    const key = JSON.stringify(marks); if (!marks.length || key === DC.marked) return;
    DC.marked = key; SC.api('docMark', { marks: marks }).catch(() => { DC.marked = ''; });
  }
  function docView() {
    loadLedger('moves', true); loadDocs();
    const me = String((S.user && S.user.email) || '').toLowerCase(), admin = !!(S.user && S.user.admin);
    const today = (DC.rows || []).filter(r => r.date === DC.day && r.flag !== 'Note').slice().reverse();
    const res = DC.cmp ? docCompare(DC.cmp) : null;
    if (res) docMark(res);
    const cnt = k => (res || []).filter(x => x.st === k).length;
    const shown = res ? res.filter(x => !DC.st.length || DC.st.indexOf(x.st) >= 0) : [];
    const kpi = (k, lbl, cls) => `<button type="button" class="dc-kpi ${cls}${DC.st.indexOf(k) >= 0 ? ' on' : ''}" data-dst="${k}"><b>${k === 'bad' ? cnt('paper') + cnt('typo') : cnt(k)}</b><span>${lbl}</span></button>`;
    const act = x => x.st === 'paper' ? `<button type="button" class="btn sm" data-dgo="home">＋ ${T('កត់ត្រា IN / OUT', 'Record IN / OUT')}</button>`
      : x.st === 'typo' || x.st === 'day' ? `<button type="button" class="btn sm" data-dref="${esc(x.ref)}">✎ ${T('បើកចលនា', 'Open movement')}</button>`
      : x.st === 'app' ? (x.note ? `<span class="muted">📝 ${esc(x.note)}</span>` : `<button type="button" class="btn sm" data-dnote="${esc(x.ref)}">📝 ${T('មូលហេតុ', 'Reason')}</button> <button type="button" class="btn sm ghost" data-dref="${esc(x.ref)}">${T('បើក', 'Open')}</button>`)
      : x.st === 'rep' ? `<span class="muted">${T('ក្រដាសដដែល?', 'Same paper?')}</span>` : '';
    view(`<div class="fb-wrap">${repHead('moves', '🔄 ' + T('ចលនាស្តុក (សៀវភៅប្រតិបត្តិការ)', 'Movements (stock ledger)'), res && can('export') ? `<button type="button" class="fb-btn" id="dcExp">${FB.xl} Excel</button>` : '', () => { DC.st = []; DC.by = 'all'; docView(); }, true)}</div>
      <div class="dc-grid">
        <section class="card dc-scan">
          <h3>📑 ${T('ស្កេនឯកសារ (DN / GR)', 'Scan documents (DN / GR)')}<span class="dc-sp"></span><button type="button" class="btn sm" id="dcScanMode">📑 ${T('អេក្រង់ស្កេន', 'Scan screen')}</button></h3>
          <form id="dcForm" class="dc-in" autocomplete="off"><input id="dcNum" inputmode="numeric" placeholder="${esc(T('ស្កេន ឬវាយលេខ រួចចុច Enter', 'Scan or type a number, then Enter'))}" autofocus><button type="submit" class="btn">＋</button>
            <button type="button" class="btn ghost" id="dcCam">${DC.cam.on ? '✖ ' + T('បិទកាមេរ៉ា', 'Close camera') : '📷 ' + T('កាមេរ៉ា', 'Camera')}</button></form>
          <p class="muted dc-hint">⌨ ${T('USB scanner: ចុចក្នុងប្រអប់ រួចស្កេនម្តងមួយៗ', 'USB scanner: click in the box, then scan one paper after another')}</p>
          ${DC.cam.on ? `<div class="dc-cam"><video id="dcVideo" playsinline muted></video><i></i></div>` : ''}
          ${DC.dup ? `<div class="dc-dup" role="alert"><b>⛔ ${T('បានស្កេនរួចហើយ', 'Already scanned')}: ${esc(DC.dup.num)}</b>${T('ស្កេនពេល', 'Scanned')} ${esc(dmy(DC.dup.old.date))} ${esc(String(DC.dup.old.time).slice(0, 5))} ${T('ដោយ', 'by')} ${esc(DC.dup.old.by)}.<div class="dc-dupb"><button type="button" class="btn ghost" id="dcSkip">${T('រំលង ក្រដាសដដែល', 'Skip, same paper')}</button><button type="button" class="btn" id="dcKeep">${T('រក្សាទុកទាំងពីរ ហើយសម្គាល់', 'Keep both and flag')}</button></div></div>` : ''}
          <div class="dc-day"><label>${T('ថ្ងៃ', 'Day')} <input type="date" id="dcDay" value="${esc(DC.day)}" max="${dAgo(0)}"></label><span class="muted">${today.length} ${T('បានស្កេន', 'scanned')}</span></div>
          <div class="dc-list">${today.map(r => `<div class="dc-li${r.flag === 'Repeat' ? ' rep' : ''}"><b class="mono">${esc(r.number)}</b><span class="muted">${esc(String(r.time).slice(0, 5))} · ${esc(r.by)}${r.flag === 'Repeat' ? ' · ⛔ ' + T('ម្តងទៀត', 'repeat') : ''}${r.pending ? ' · ⏳' : ''}</span>${!r.pending && (admin || (String(r.email).toLowerCase() === me && r.date === dAgo(0))) ? `<button type="button" class="dc-x" data-ddel="${esc(r.id)}" aria-label="${esc(T('លុប', 'Delete'))}">✕</button>` : ''}</div>`).join('') || `<p class="muted">${T('មិនទាន់មានការស្កេន', 'No scans yet for this day')}</p>`}</div>
          <button type="button" class="btn big" id="dcGo">⇄ ${T('ប្រៀបធៀបជាមួយកម្មវិធី', 'Compare with app')} (${esc(dmy(DC.day).slice(0, 5).replace('-', '/'))})</button>
          ${DC.err ? `<p class="bad">⚠️ ${esc(DC.err)}</p>` : ''}
        </section>
        <section class="card dc-res">
          <h3>${T('លទ្ធផល', 'Result')}${res ? ` · ${esc(dmy(DC.cmp))}` : ''} <span class="dc-sp"></span><span class="fb-seg"><button type="button" data-dby="all" class="${DC.by === 'all' ? 'on' : ''}">${T('អ្នកទាំងអស់', 'Everyone')}</button><button type="button" data-dby="me" class="${DC.by === 'me' ? 'on' : ''}">${T('ខ្ញុំ', 'Me')}</button></span></h3>
          ${!res ? `<p class="muted">${T('ស្កេនក្រដាសទាំងអស់ រួចចុច ⇄ ប្រៀបធៀប', 'Scan all the papers, then press ⇄ Compare.')}</p>` : `
          <div class="dc-kpis">${kpi('ok', T('ត្រូវគ្នា', 'Matched'), 'ok')}${kpi('paper', T('មានតែក្រដាស', 'Paper only'), 'warn')}${kpi('app', T('មានតែក្នុងកម្មវិធី', 'App only'), 'warn')}${kpi('typo', T('វាយខុស?', 'Typo?'), 'warn')}${kpi('day', T('ថ្ងៃខុសគ្នា', 'Other day'), 'warn')}${kpi('rep', T('ស្កេនម្តងទៀត', 'Repeat'), 'bad')}</div>
          ${res.some(x => x.st !== 'ok') ? '' : `<p class="ok">✓ ${T('ទាំងអស់ត្រូវគ្នា', 'Everything matches')}</p>`}
          <div class="dc-tbl"><table class="tbl"><thead><tr><th>${T('ស្ថានភាព', 'Status')}</th><th>${T('លេខក្រដាស', 'Paper no.')}</th><th>${T('ឯកសារយោងក្នុងកម្មវិធី', 'App ref.')}</th><th>${T('ប្រភេទ', 'Type')}</th><th>${T('ទីតាំង', 'Bin')}</th><th class="num">${T('ចំនួន', 'Qty')}</th><th>${T('ដោយ', 'By')}</th><th data-nosort>${T('សកម្មភាព', 'Action')}</th></tr></thead>
          <tbody>${shown.map(x => `<tr><td><span class="st ${DST[x.st][2]}">${T(DST[x.st][0], DST[x.st][1])}</span>${x.st === 'day' && x.date ? ` <span class="muted">${esc(dmy(x.date).slice(0, 5))}</span>` : ''}</td><td class="mono">${esc(x.paper || '—')}</td><td class="mono">${esc(x.ref || '—')}</td><td>${esc(x.type)}</td><td class="mono">${esc(x.bin)}</td><td class="num mono">${esc(x.qty)}</td><td>${esc(x.who)}</td><td>${act(x)}</td></tr>`).join('') || `<tr><td colspan="8" class="muted">${T('គ្មាន', 'Nothing')}</td></tr>`}</tbody></table></div>`}
        </section>
      </div>`);
    pvWire('moves', moves);
    const inp = $('#dcNum');
    $('#dcForm').onsubmit = e => { e.preventDefault(); const v = inp.value; inp.value = ''; docAdd(v); setTimeout(() => { const n = $('#dcNum'); if (n) n.focus(); }, 0); };
    if (!DC.dup && !DC.cam.on && matchMedia('(pointer: fine)').matches) inp.focus();
    $('#dcCam').onclick = () => (DC.cam.on ? (stopDocCam(), docView()) : startDocCam());
    if (DC.cam.on && DC.cam.stream && $('#dcVideo')) { $('#dcVideo').srcObject = DC.cam.stream; $('#dcVideo').play().catch(() => {}); }
    if ($('#dcSkip')) { $('#dcSkip').onclick = () => { DC.dup = null; docView(); }; $('#dcKeep').onclick = () => { const n = DC.dup.num; DC.dup = null; docAdd(n, true); }; }
    $('#dcDay').onchange = e => { DC.day = e.target.value || dAgo(0); docView(); };
    $('#dcGo').onclick = () => { DC.cmp = DC.day; loadLedger('moves', true); docView(); };
    $('#dcScanMode').onclick = () => { stopDocCam(); DC.dup = null; S.view = 'docscan'; route(); };
    $$('[data-dby]').forEach(b => { b.onclick = () => { DC.by = b.dataset.dby; docView(); }; });
    $$('[data-dst]').forEach(b => { b.onclick = () => { const k = b.dataset.dst; DC.st = DC.st.length === 1 && DC.st[0] === k ? [] : [k]; docView(); }; });
    $$('[data-ddel]').forEach(b => { b.onclick = () => { const id = b.dataset.ddel, i = DC.rows.findIndex(r => r.id === id); if (i < 0) return; const r = DC.rows.splice(i, 1)[0]; docView();
      if (!DEMO) SC.api('docDel', { id: id }).then(() => toast(T('បានលុប ', 'Deleted ') + r.number), e => { DC.rows.push(r); toast('⚠️ ' + errText(e)); docRedraw(); }); }; });
    $$('[data-dref]').forEach(b => { b.onclick = () => docOpenMove(b.dataset.dref); });
    $$('[data-dgo]').forEach(b => { b.onclick = () => { stopDocCam(); S.view = 'home'; S.bin = null; route(); }; });
    $$('[data-dnote]').forEach(b => { b.onclick = () => { const ref = b.dataset.dnote, td = b.parentNode;
      td.innerHTML = `<form class="dc-note"><input placeholder="${esc(T('មូលហេតុ (ឧ. ក្រដាសបាត់)', 'Reason (e.g. paper lost)'))}" maxlength="200"><button class="btn sm">💾</button></form>`;
      const f = td.querySelector('form'); f.querySelector('input').focus();
      f.onsubmit = e => { e.preventDefault(); const note = f.querySelector('input').value.trim(); if (!note) return;
        const r = { id: 'n' + Date.now(), date: DC.cmp, time: docTime(), number: docNum(ref), by: (S.user && S.user.name) || '', email: me, flag: 'Note', note: note }; DC.rows.push(r); docView();
        if (!DEMO) SC.api('docNote', { number: ref, note: note, date: DC.cmp }).then(x => { if (x && x.row) Object.assign(r, x.row); }, er => { DC.rows.splice(DC.rows.indexOf(r), 1); toast('⚠️ ' + errText(er)); docRedraw(); }); }; }; });
    if ($('#dcExp')) $('#dcExp').onclick = () => download('document-check-' + DC.cmp + '.csv', [['Status', 'Paper no.', 'App ref.', 'Type', 'Bin', 'Qty', 'By', 'Movement date', 'Reason']]
      .concat(shown.map(x => [DST[x.st][1], x.paper, x.ref, x.type, x.bin, x.qty, x.who, x.date, x.note || ''])));
  }

  // Movements must open on its normal tabs (Kim, 7 Dec): an old 'doc' choice from the home button is cleared on load.
  try { if (localStorage.getItem('sc_view_moves') === 'doc') localStorage.setItem('sc_view_moves', 'table'); } catch (e) { /* private */ }
  tbLoad(TB.list[TB.at].f); if (S.view === 'home' && TB.list[TB.at].v !== 'home') S.view = TB.list[TB.at].v;

  // ------------------------------------------------------------------ count tasks (Kim, 7 Dec 2026)
  // Admins / supervisors tick bins in Bin movement summary and assign a stock count to a person with a date. The person's
  // app asks for tasks every 40 s while open; a new task rings like an incoming call (sound + vibration, 30 s). Start opens the
  // home screen with "My stock counts"; Later rings again in 15 min. Saving a count of the bin closes the task (Stock.gs).
  const TK = { rows: [], canAssign: false, me: '', at: 0, busy: false, sel: new Set(), people: null, sig: '', ac: null, ringT: 0 };
  if (DEMO) { TK.canAssign = true; TK.me = 'demo@isi'; }
  const tkMine = () => TK.rows.filter(r => r.email === TK.me);
  const tkOpen = () => tkMine().filter(r => r.status === 'Open').sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.bin).localeCompare(String(b.bin)));
  const dmy2 = d => String(d || '').slice(8, 10) + '-' + String(d || '').slice(5, 7);
  function tkCell(bin) {
    const r = TK.rows.filter(x => String(x.bin).toUpperCase() === String(bin).toUpperCase()).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    if (!r) return '';
    return `<span class="tktag ${r.status === 'Done' ? 'done' : ''}" title="${esc(T('ចាត់តាំងដោយ', 'Assigned by') + ' ' + r.by + ' · ' + r.at)}">${r.status === 'Done' ? '✓ ' : ''}${esc(r.name)} · ${esc(dmy2(r.date))}</span>`;
  }
  function tkLoad(force) {
    if (TK.busy || (!force && Date.now() - TK.at < 30000)) return;
    if (DEMO) { TK.at = Date.now(); tkAfter(); return; }
    if (!S.user || S.signedOut || S.blocked) return;
    TK.busy = true;
    SC.api('taskList', {}).then(r => { TK.rows = (r && r.rows) || []; TK.canAssign = !!(r && r.canAssign); TK.me = String((r && r.me) || '').toLowerCase(); TK.at = Date.now(); tkAfter(); },
      () => { /* old Stock.gs or offline: no tasks */ TK.at = Date.now(); }).then(() => { TK.busy = false; });
  }
  function tkAfter() {
    const sig = JSON.stringify(TK.rows.map(r => [r.id, r.status, r.seen])) + TK.canAssign;
    if (sig !== TK.sig) { TK.sig = sig; if (S.view === 'binsum') binsum(); }
    tkHome(); tkRingCheck();
  }
  // Home screen summary: what this person still has to count.
  function tkHome() {
    const box = document.getElementById('taskHome');
    if (!box) return;
    const open = tkOpen(), today = dAgo(0), doneToday = tkMine().filter(r => r.status === 'Done' && String(r.done).slice(0, 10) === today);
    if (!open.length && !doneToday.length) { box.innerHTML = ''; return; }
    const late = open.filter(r => r.date < today).length;
    box.innerHTML = `<section class="card tkhome${open.length ? '' : ' alldone'}"><h2>📋 ${open.length ? T('អ្នកមានការរាប់ស្តុក ' + open.length + ' ទីតាំង', 'You have ' + open.length + ' stock count' + (open.length > 1 ? 's' : '') + ' to do') : T('រាប់រួចទាំងអស់ថ្ងៃនេះ', 'All counts done today')}
      ${late ? `<span class="tklate">${late} ${T('ហួសថ្ងៃ', 'late')}</span>` : ''}</h2>
      ${open.map(r => `<button type="button" class="tkrow" data-tkbin="${esc(r.bin)}"><span><b class="mono">${esc(r.bin)}</b><small>${esc(T('ពី', 'From'))} ${esc(r.by)}${r.note ? ' · ' + esc(r.note) : ''}</small></span><span class="tkdue${r.date < today ? ' late' : r.date === today ? ' today' : ''}">${r.date === today ? T('ថ្ងៃនេះ', 'Today') : esc(dmy2(r.date))}</span></button>`).join('')}
      ${doneToday.length ? `<p class="muted tkdone">✓ ${doneToday.length} ${T('រាប់រួចថ្ងៃនេះ', 'done today')}: ${esc(doneToday.map(r => r.bin).join(', '))}</p>` : ''}</section>`;
    box.querySelectorAll('[data-tkbin]').forEach(b => { b.onclick = () => openBin(b.dataset.tkbin); });
  }

  // ------------------------------------------------------------------ variance investigations (Kim, 8 Dec 2026)
  // Mockup https://claude.ai/artifact/3haENdDp4ZbuQX4DRJNhLD. Tick MB51 variance lines → 🔎 Assign Investigation (admin /
  // supervisor): person + fix-by date + note. Stock.gs invAssign saves them as Variance Log cases (Owner, Due Date) and sends an
  // email + a Telegram group message. The person sees "My investigations" on Home; they fix and resolve it in 📉 Variance history.
  const canInv = () => DEMO || !!(S.user && (S.user.admin || S.user.supervisor));
  function invTag(c) {
    if (!c || !c['Due Date']) return '';
    const late = c['Due Date'] < dAgo(0);
    return `<span class="invtag${late ? ' late' : ''}" title="${esc(T('ចាត់តាំងដោយ', 'Assigned by') + ' ' + (c['Assigned By'] || '') + (c['Task Note'] ? ' · ' + c['Task Note'] : ''))}">🔎 ${esc(c.Owner || '')} · ${esc(dmy2(c['Due Date']))}${late ? ' ⚠' : ''}</span>`;
  }
  function invForm(lines, res) {
    if (!lines.length) return;
    const bg = document.createElement('div'); bg.className = 'sheet-bg mbsheet-bg';
    const d3 = new Date(Date.now() + 2 * 864e5), due0 = new Date(d3.getTime() - d3.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    bg.innerHTML = `<div class="sheet tkpop" role="dialog" aria-modal="true" data-nocols><h3>🔎 ${T('ចាត់តាំងស៊ើបអង្កេត', 'Assign Investigation')}</h3><p class="muted">${lines.length} ${T('ជួរខុសគ្នា', 'variance lines')}</p>
      <label for="ivQ">${T('ចាត់តាំងទៅ', 'Assign to')}</label><div class="tkpick"><input id="ivQ" class="need" type="text" autocomplete="off" placeholder="${T('វាយឈ្មោះ ដើម្បីស្វែងរក…', 'Type a name to search…')}"><input type="hidden" id="ivWho" value=""><div class="tklist" id="ivList" hidden></div></div>
      <label for="ivDue">${T('ត្រូវដោះស្រាយមុនថ្ងៃ', 'Fix by')}</label><input type="date" id="ivDue" value="${due0}" min="${dAgo(0)}">
      <label for="ivNote">${T('អ្វីត្រូវពិនិត្យ', 'What to check')} <span class="muted">(${T('សរសេរស្រាប់ កែបាន', 'written for you, edit if needed')})</span></label><textarea id="ivNote" rows="3" maxlength="300"></textarea>
      <div class="ivck"><label><input type="checkbox" id="ivMail" checked> 📧 Email</label><label><input type="checkbox" id="ivTg" checked> ✈️ Telegram</label><label><input type="checkbox" id="ivCc"> CC ${T('ខ្ញុំ', 'me')}</label></div>
      <div class="tkbins">${lines.slice(0, 60).map(x => `<span class="mono">${esc(x.ref || x.material)} · ${esc(x.diff > 0 ? '+' : '')}${esc(fmtQty(x.diff || 0))}</span>`).join('')}${lines.length > 60 ? ` <span>+${lines.length - 60}</span>` : ''}</div>
      <div class="row"><button type="button" class="btn ghost" id="ivCx">${T('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" id="ivGo" disabled>🔎 ${T('ចាត់តាំង និងជូនដំណឹង', 'Assign & notify')}</button></div></div>`;
    document.body.appendChild(bg);
    const shut = () => bg.remove();
    bg.onclick = e => { if (e.target === bg) shut(); };
    bg.querySelector('#ivCx').onclick = shut;
    const q = bg.querySelector('#ivQ'), lst = bg.querySelector('#ivList'), hid = bg.querySelector('#ivWho'), go = bg.querySelector('#ivGo');
    const ok = () => { q.classList.toggle('need', !hid.value); go.disabled = !hid.value; };
    const lab = p => (p.name || p.email) + (p.wh ? ' · ' + p.wh : '');
    const show = () => { const t = q.value.trim().toLowerCase(), all = TK.people || [];
      const hits = all.filter(p => !t || [p.name, p.email, p.wh].join(' ').toLowerCase().indexOf(t) >= 0).slice(0, 40);
      lst.innerHTML = hits.map(p => `<button type="button" data-ivp="${esc(p.email)}"><b>${esc(p.name || p.email)}</b>${p.wh ? ` <small>${esc(p.wh)}</small>` : ''}</button>`).join('') || `<p class="muted">${TK.people ? T('រកមិនឃើញ', 'Nothing found') : T('កំពុងផ្ទុក…', 'Loading…')}</p>`;
      lst.hidden = false;
      lst.querySelectorAll('[data-ivp]').forEach(b => { b.onmousedown = e => e.preventDefault(); b.onclick = () => { const p = all.find(x => x.email === b.dataset.ivp); hid.value = p.email; q.value = lab(p); lst.hidden = true; ok(); }; }); };
    q.oninput = () => { hid.value = ''; ok(); show(); };
    q.onfocus = show;
    q.onblur = () => setTimeout(() => { lst.hidden = true; }, 150);
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const f = lst.querySelector('[data-ivp]'); if (f) f.click(); } };
    if (!TK.people) { if (DEMO) TK.people = [{ name: 'Demo (me)', email: 'demo@isi', wh: 'WH IB' }, { name: 'Sok Dara', email: 'dara@isi', wh: 'WH IB' }];
      else SC.api('taskPeople', {}).then(l => { TK.people = l || []; if (document.activeElement === q) show(); }, e => { toast(errText(e)); shut(); }); }
    // "What to check" is written for the admin from the ticked lines (Kim, 9 Dec); it follows Fix by until the admin types in it.
    const nt = bg.querySelector('#ivNote'), dueEl = bg.querySelector('#ivDue');
    const autoNote = () => {
      const ds = Array.from(new Set(lines.map(x => String(x.post || x.day || '').split(/,\s*/)).reduce((a, b) => a.concat(b), []).filter(Boolean))).sort();
      const on = ds.length ? (ds.length > 1 ? ' posted ' + dmy(ds[0]) + ' – ' + dmy(ds[ds.length - 1]) : ' posted on ' + dmy(ds[0])) : '';
      const by = dueEl.value ? dmy(dueEl.value) : '';
      const sg = v => (v > 0 ? '+' : '') + fmtQty(v);
      if (lines.length === 1) { const x = lines[0];
        return ('Please check ' + (x.ref ? 'Ref ' + x.ref + ' · ' : '') + (x.desc || x.material || '') + on + ': App ' + (x.appQty == null ? '0' : fmtQty(x.appQty)) + ' vs MB51 ' + (x.sapQty == null ? '0' : fmtQty(x.sapQty)) + ' ' + (x.uom || '')
          + ' (diff ' + sg(x.diff || 0) + '). Find the cause, fix it and get back to me' + (by ? ' by ' + by : '') + '.').slice(0, 300); }
      const tot = {}; lines.forEach(x => { const u = x.uom || ''; tot[u] = (tot[u] || 0) + (x.diff || 0); });
      const tt = Object.keys(tot).map(u => sg(Math.round(tot[u] * 1000) / 1000) + ' ' + u).join(', ');
      return ('Please investigate these ' + lines.length + ' variance lines' + on + ' (total diff ' + tt + '), find the cause, fix them and get back to me' + (by ? ' by ' + by : '') + '.').slice(0, 300);
    };
    let noteMine = false;
    nt.value = autoNote();
    nt.oninput = () => { noteMine = true; };
    dueEl.addEventListener('change', () => { if (!noteMine) nt.value = autoNote(); });
    setTimeout(() => q.focus(), 50);
    go.onclick = async () => {
      const due = bg.querySelector('#ivDue').value; if (!due) { bg.querySelector('#ivDue').classList.add('need'); return; }
      const p = { email: hid.value, due: due, note: bg.querySelector('#ivNote').value.trim(), email_: 1, cc: bg.querySelector('#ivCc').checked, tg: bg.querySelector('#ivTg').checked,
        file: MB.name || 'MB51', at: res ? res.from + ' → ' + res.to : dAgo(0),
        rows: lines.map(x => ({ key: x.key, bin: x.bin, material: x.material, batch: x.batch, sloc: x.sloc, desc: x.desc, uom: x.uom, digital: x.appQty, sap: x.sapQty, variance: x.diff, status: MBR[x.res][1] })) };
      if (!bg.querySelector('#ivMail').checked) p.email_ = 0;
      go.disabled = true; go.textContent = T('កំពុងរក្សាទុក…', 'Saving…');
      try {
        if (DEMO) { const who = TK.people.find(x => x.email === p.email) || {}; demoVarSave({ file: p.file, at: p.at, level: 'mb51', lines: p.rows.length, match: 0, matched: [], rows: p.rows });
          D.vlog.cases.forEach(c => { if (p.rows.some(r => c.Key === 'mb51:' + r.key)) Object.assign(c, { Owner: who.name, 'Assignee Email': p.email, 'Due Date': due, 'Assigned By': 'Demo', 'Task Note': p.note }); }); }
        else { const sendMail = p.email_; delete p.email_; if (!sendMail) p.emailOff = 1; await SC.api('invAssign', p); }
        lines.forEach(x => MB.tick.delete(x.key)); shut();
        toast(T('បានចាត់តាំង ' + lines.length + ' ជួរ', 'Assigned ' + lines.length + ' line' + (lines.length > 1 ? 's' : '')));
        VR.at = 0; loadVar('moves', true); if (S.view === 'moves') moves();
      } catch (e) { go.disabled = false; go.textContent = '🔎 ' + T('ចាត់តាំង និងជូនដំណឹង', 'Assign & notify'); toast(errText(e)); }
    };
  }
  // Open Movements › MB51 on the given cases only (Telegram / email link ?inv=VC-..,VC-..&from=&to=, or a Home tap), Kim 8 Dec.
  const atRange = v => { const m = String(v || '').match(/(\d{4}-\d{2}-\d{2})\D+(\d{4}-\d{2}-\d{2})/) || String(v || '').match(/(\d{4}-\d{2}-\d{2})/); return m ? [m[1], m[2] || m[1]] : null; };
  function invOpen(ids, from, to) {
    const want = {}; ids.forEach(i => { want[String(i).trim()] = 1; });
    const go = () => {
      const cs = VR.cases.filter(c => want[c['Case ID']]);
      if (!cs.length) { toast(T('រកមិនឃើញការស៊ើបអង្កេតនេះ', 'Investigation not found')); return; }
      cs.forEach(c => { const r = atRange(c['Last Seen']) || atRange(c['First Seen']); if (r) { if (!from || r[0] < from) from = r[0]; if (!to || r[1] > to) to = r[1]; } });
      MB.only = new Set(cs.map(c => String(c.Key).replace(/^mb51:/i, '').toUpperCase()));
      MB.by = 'line'; Object.keys(MB.F).forEach(k => { MB.F[k] = Array.isArray(MB.F[k]) ? [] : ''; });
      try { localStorage.setItem('sc_view_moves', 'mb51'); } catch (e) { /* private */ }
      S.view = 'moves'; S.bin = null; route(); window.scrollTo(0, 0);
      if (from && to) mbRange(from, to);
      // One case (Kim, 9 Dec): once MB51 has loaded, open that line's detail pop-up straight away.
      if (cs.length === 1) { let n = 0; const w = setInterval(() => {
        if (++n > 240 || S.view !== 'moves') return clearInterval(w);
        if (MB.busy || !MB.rows) return;
        const trs = $$('tr[data-mbi]'); if (!trs.length) { if (n > 40) clearInterval(w); return; }
        clearInterval(w); if (trs.length === 1) trs[0].click(); }, 250); }
    };
    if (VR.cases.some(c => want[c['Case ID']])) return go();
    loadVar('__none', true); const w = setInterval(() => { if (!VR.busy) { clearInterval(w); go(); } }, 300);
  }
  (() => {
    let q = null; try { q = new URLSearchParams(location.search); } catch (e) { return; }
    const ids = String((q && q.get('inv')) || '').split(',').filter(Boolean); if (!ids.length) return;
    const from = q.get('from') || '', to = q.get('to') || '';
    try { history.replaceState(history.state, '', location.pathname); } catch (e) { /* old browser */ }
    let n = 0; const w = setInterval(() => { if ((DEMO || (S.user && S.user.email)) || ++n > 120) { clearInterval(w); if (n <= 120) invOpen(ids, from, to); } }, 250);
  })();
  // Home: my open investigations.
  function invHome() {
    const box = document.getElementById('invHome'); if (!box) return;
    const me = String((S.user && S.user.email) || (DEMO ? 'demo@isi' : '')).toLowerCase(), today = dAgo(0);
    const mine = VR.cases.filter(c => String(c['Assignee Email'] || '').toLowerCase() === me && !/^resolved/i.test(c.Status)).sort((a, b) => String(a['Due Date']).localeCompare(String(b['Due Date'])));
    if (!mine.length) { box.innerHTML = ''; return; }
    const late = mine.filter(c => c['Due Date'] < today).length;
    box.innerHTML = `<section class="card tkhome invhome"><h2>🔎 ${T('អ្នកមានការស៊ើបអង្កេត ' + mine.length, 'You have ' + mine.length + ' variance investigation' + (mine.length > 1 ? 's' : ''))}${late ? `<span class="tklate">${late} ${T('ហួសថ្ងៃ', 'late')}</span>` : ''}</h2>
      ${mine.slice(0, 20).map(c => `<button type="button" class="tkrow" data-ivc="${esc(c['Case ID'])}"><span><b class="mono">${esc(c.Material)}</b> ${esc(c.Description || '')}<small>${esc(c.Result || '')} · ${esc((num(c.Variance) > 0 ? '+' : '') + c.Variance)} ${esc(c.UoM || '')} · ${T('ពី', 'From')} ${esc(c['Assigned By'] || '')}${c['Task Note'] ? ' · ' + esc(c['Task Note']) : ''}</small></span><span class="tkdue${c['Due Date'] < today ? ' late' : c['Due Date'] <= dAgo(-1) ? ' today' : ''}">${c['Due Date'] < today ? T('ហួស', 'Late') + ' ' + esc(dmy2(c['Due Date'])) : esc(dmy2(c['Due Date']))}</span></button>`).join('')}
      <p class="muted tkdone">${T('ចុចដើម្បីបើកក្នុង 📉 ប្រវត្តិខុសគ្នា៖ ជ្រើសមូលហេតុ និងសកម្មភាព រួចបិទ (Resolved)។', 'Tap to see the lines in Movements › MB51. When fixed, choose Reason and Action in 📉 Variance history, then Resolved.')}</p></section>`;
    box.querySelectorAll('[data-ivc]').forEach(b => { b.onclick = () => invOpen([b.dataset.ivc]); });
  }
  const num = v => Number(String(v == null ? '' : v).replace(/,/g, '')) || 0;
  window.SC_TASKS = { home: () => { tkHome(); tkLoad(); invHome(); if (!DEMO && !VR.busy && Date.now() - VR.at > 60000) { loadVar('__none'); const w = setInterval(() => { if (!VR.busy) { clearInterval(w); invHome(); } }, 500); } } };
  // ---- incoming call
  const SNZ = 'sc_tk_snooze';
  const snz = () => { try { return JSON.parse(localStorage.getItem(SNZ) || '{}'); } catch (e) { return {}; } };
  function tkRingCheck() {
    if (document.getElementById('tkCall')) return;
    const z = snz(), now = Date.now();
    const due = tkOpen().filter(r => !r.seen && !(z[r.id] > now));
    if (due.length) tkCall(due);
  }
  function tkTone() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ac = TK.ac || (TK.ac = new AC()); if (ac.state === 'suspended') ac.resume();
      const t0 = ac.currentTime, g = ac.createGain(); g.connect(ac.destination); g.gain.setValueAtTime(0, t0);
      [0, 0.4].forEach(o => { g.gain.setValueAtTime(0.25, t0 + o); g.gain.setValueAtTime(0, t0 + o + 0.35); });
      [440, 480].forEach(f => { const os = ac.createOscillator(); os.frequency.value = f; os.connect(g); os.start(t0); os.stop(t0 + 0.8); });
    } catch (e) { /* no sound */ }
  }
  function tkCall(due) {
    const by = Array.from(new Set(due.map(r => r.by))).join(', '), whs = Array.from(new Set(due.map(r => String(r.bin).split('-')[0]))).join(', ');
    const dates = Array.from(new Set(due.map(r => r.date))).sort(), today = dAgo(0), note = (due.find(r => r.note) || {}).note || '';
    const el = document.createElement('div'); el.id = 'tkCall'; el.className = 'tkcall';
    el.innerHTML = `<div class="tkc-in"><small>SteelApp · ${T('ការរាប់ស្តុក', 'Stock Count')}</small><div class="tkc-ring">📋</div>
      <h2>${T('ការរាប់ស្តុកពី', 'Stock count from')} ${esc(by)}</h2><p>${due.length} ${T('ទីតាំង', due.length > 1 ? 'bins' : 'bin')} · ${esc(whs)} · ${esc(dates.map(d => (d === today ? T('ថ្ងៃនេះ', 'today') : dmy2(d))).join(', '))}</p>
      ${note ? `<p class="tkc-note">“${esc(note)}”</p>` : ''}
      <div class="tkc-acts"><div><button type="button" class="tkc-no" id="tkLater">⏰</button>${T('ពេលក្រោយ', 'Later')}</div><div><button type="button" class="tkc-yes" id="tkStart">✓</button>${T('ចាប់ផ្តើម', 'Start')}</div></div></div>`;
    document.body.appendChild(el);
    let n = 0; const beat = () => { if (!document.getElementById('tkCall') || n++ >= 10) return; tkTone(); try { navigator.vibrate && navigator.vibrate([700, 300, 700]); } catch (e) { /* none */ } TK.ringT = setTimeout(beat, 3000); };
    beat();
    const stop = () => { clearTimeout(TK.ringT); try { navigator.vibrate && navigator.vibrate(0); } catch (e) { /* none */ } el.remove(); };
    el.querySelector('#tkLater').onclick = () => { const z = snz(), t = Date.now() + 15 * 60000; due.forEach(r => { z[r.id] = t; }); try { localStorage.setItem(SNZ, JSON.stringify(z)); } catch (e) { /* private */ } stop(); };
    el.querySelector('#tkStart').onclick = () => {
      stop(); due.forEach(r => { r.seen = 'now'; });
      if (!DEMO) SC.api('taskSeen', { ids: due.map(r => r.id) }).catch(() => {});
      S.view = 'home'; S.bin = null; route(); setTimeout(() => { const b = document.getElementById('taskHome'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 80);
    };
  }
  // Sound needs one tap first (browser rule): unlock it on the first touch.
  document.addEventListener('pointerdown', () => { try { const AC = window.AudioContext || window.webkitAudioContext; if (AC && !TK.ac) TK.ac = new AC(); if (TK.ac && TK.ac.state === 'suspended') TK.ac.resume(); } catch (e) { /* none */ } }, { once: true });
  setInterval(() => { if (document.visibilityState === 'visible') tkLoad(true); }, 40000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tkLoad(true); });
  setTimeout(() => tkLoad(true), 2500);
  // ---- assign pop-up
  function tkAssignForm() {
    const bins = Array.from(TK.sel); if (!bins.length) return;
    const bg = document.createElement('div'); bg.className = 'sheet-bg mbsheet-bg';
    bg.innerHTML = `<div class="sheet tkpop" role="dialog" aria-modal="true" data-nocols><h3>📋 ${T('ចាត់តាំងការរាប់ស្តុក', 'Assign Stock Count')}</h3><p class="muted">${bins.length} ${T('ទីតាំង', 'bins')}</p>
      <label for="tkQ">${T('អ្នករាប់', 'Counter')}</label><div class="tkpick"><input id="tkQ" class="need" type="text" autocomplete="off" placeholder="${T('វាយឈ្មោះ ដើម្បីស្វែងរក…', 'Type a name to search…')}"><input type="hidden" id="tkWho" value=""><div class="tklist" id="tkList" hidden></div></div>
      <label for="tkDate">${T('ថ្ងៃរាប់', 'Count on')}</label><input type="date" id="tkDate" value="${dAgo(0)}" min="${dAgo(0)}">
      <label for="tkNote">${T('កំណត់ចំណាំ', 'Note')} <span class="muted">(${T('មិនចាំបាច់', 'optional')})</span></label><textarea id="tkNote" rows="2" maxlength="200"></textarea>
      <div class="tkbins">${bins.map(b => `<span class="mono">${esc(b)}</span>`).join('')}</div>
      <div class="row"><button type="button" class="btn ghost" id="tkCx">${T('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" id="tkGo" disabled>📞 ${T('ចាត់តាំង និងរោទ៍', 'Assign & ring')}</button></div></div>`;
    document.body.appendChild(bg);
    const shut = () => bg.remove();
    bg.onclick = e => { if (e.target === bg) shut(); };
    bg.querySelector('#tkCx').onclick = shut;
    // Type to search, then pick from the list (Kim, 7 Dec); matches any part of the name, email or WH Group.
    const q = bg.querySelector('#tkQ'), lst = bg.querySelector('#tkList'), hid = bg.querySelector('#tkWho');
    const lab = p => (p.name || p.email) + (p.wh ? ' · ' + p.wh : '');
    const show = () => { const t = q.value.trim().toLowerCase(), all = TK.people || [];
      const hits = all.filter(p => !t || [p.name, p.email, p.wh].join(' ').toLowerCase().indexOf(t) >= 0).slice(0, 40);
      lst.innerHTML = hits.map(p => `<button type="button" data-tkp="${esc(p.email)}"><b>${esc(p.name || p.email)}</b>${p.wh ? ` <small>${esc(p.wh)}</small>` : ''}</button>`).join('') || `<p class="muted">${T('រកមិនឃើញ', 'Nothing found')}</p>`;
      lst.hidden = false;
      lst.querySelectorAll('[data-tkp]').forEach(b => { b.onmousedown = e => e.preventDefault(); b.onclick = () => { const p = all.find(x => x.email === b.dataset.tkp); hid.value = p.email; q.value = lab(p); lst.hidden = true; ok(); }; }); };
    q.oninput = () => { hid.value = ''; ok(); show(); };
    q.onfocus = show;
    q.onblur = () => setTimeout(() => { lst.hidden = true; }, 150);
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const f = lst.querySelector('[data-tkp]'); if (f) f.click(); } };
    const fill = () => { q.placeholder = T('វាយឈ្មោះ ដើម្បីស្វែងរក…', 'Type a name to search…'); if (document.activeElement === q) show(); };
    const ppl = TK.people || (DEMO ? [{ name: 'Demo (me)', email: 'demo@isi', wh: 'WH IB' }, { name: 'Sok Dara', email: 'dara@isi', wh: 'WH IB' }] : null);
    if (ppl) { TK.people = ppl; fill(ppl); } else SC.api('taskPeople', {}).then(l => { TK.people = l || []; fill(TK.people); }, e => { toast(errText(e)); shut(); });
    function ok() { q.classList.toggle('need', !hid.value); bg.querySelector('#tkGo').disabled = !hid.value; }
    setTimeout(() => q.focus(), 50);
    bg.querySelector('#tkGo').onclick = async () => {
      const email = bg.querySelector('#tkWho').value, date = bg.querySelector('#tkDate').value || dAgo(0), note = bg.querySelector('#tkNote').value.trim();
      const b = bg.querySelector('#tkGo'); b.disabled = true; b.textContent = T('កំពុងរក្សាទុក…', 'Saving…');
      try {
        let rows;
        if (DEMO) { const p = TK.people.find(x => x.email === email) || {}, at = dAgo(0) + ' ' + new Date().toTimeString().slice(0, 5);
          rows = bins.map((bn, i) => ({ id: 'CT-demo-' + Date.now() + '-' + i, at: at, by: 'Demo', byEmail: 'demo@isi', name: p.name || email, email: email, bin: bn, date: date, note: note, status: 'Open', seen: '', done: '' })); }
        else rows = ((await SC.api('taskAssign', { email: email, date: date, note: note, bins: bins })) || {}).rows || [];
        TK.rows = TK.rows.concat(rows); TK.sel.clear(); shut();
        toast(T('បានចាត់តាំង ' + rows.length + ' ទីតាំង', 'Assigned ' + rows.length + ' bin' + (rows.length > 1 ? 's' : '')));
        tkAfter(); if (S.view === 'binsum') binsum();
      } catch (e) { b.disabled = false; b.textContent = T('ចាត់តាំង និងរោទ៍', 'Assign & ring'); toast(errText(e)); }
    };
  }

  // ------------------------------------------------------------------ count report
  // Kim, 27 Dec 2026: "stock count report menu where i can filter by counter, by warehouse, product group" + "a and b with tab
  // switch, A add filter by warehouse by sloc". Latest count of each line (Stock On Hand); a recount replaces the old one.
  const CR = { tab: 'list', lv: 'bin', by: 'counter', date: null, who: [], whg: [], wh: [], sloc: [], g1: [], g2: [], g3: [], res: [], rmk: [], q: '', open: {}, sort: null, col: {}, sel: new Set(), selLv: '', rem: null };
  const CR_RES = [['match', 'ត្រូវ', 'Match'], ['short', 'ខ្វះ', 'Short'], ['over', 'លើស', 'Over'], ['na', 'មិនប្រៀបធៀប', 'Not compared'], ['todo', 'មិនទាន់រាប់', 'Not counted']];
  // The ✏️ popup: one box per batch, filled with what was counted. Only the boxes that changed are saved.
  function crEdit(g, L) {
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    const was = r => (r.cnt == null ? '' : String(r.cnt));
    // Only a server with the newer Stock.gs can save another day, so the box shows only then.
    const backDays = DEMO ? 7 : S.settings && S.settings.backDays != null ? Number(S.settings.backDays) : null;
    const last = L.map(r => r.date || '').sort().pop() || '';
    bg.innerHTML = `<div class="sheet sappop credpop" role="dialog" aria-modal="true">
      <div class="sheet-top"><b>✏️ ${esc(g.phys || g.bin)}</b><button type="button" class="icon-btn dark" data-x aria-label="${T('បិទ', 'Close')}">✕</button></div>
      <p>${esc(g.material)} · ${esc(g.desc || '')}</p>
      <table class="rep cretab" data-nosort data-nocols><thead><tr><th data-nosort>Batch</th><th data-nosort class="num">${T('ប្រព័ន្ធ', 'System')}</th><th data-nosort class="num">${T('រាប់បាន', 'Counted')} (${esc(g.uom)})</th></tr></thead><tbody>
      ${L.map((r, i) => `<tr><td>${esc(r.batch || '—')}${L.some(x => x.bin !== L[0].bin) ? '<br><small class="muted">' + esc(r.bin) + '</small>' : ''}</td><td class="num">${r.sys == null ? '—' : fmtQty(r.sys)}</td><td class="num"><input type="text" inputmode="${SC.isKg(r.uom) ? 'decimal' : 'numeric'}" autocomplete="off" data-q="${i}" value="${esc(was(r))}"></td></tr>`).join('')}
      </tbody></table>
      ${backDays == null ? '' : `<div class="crback"><label>📅 ${T('ថ្ងៃរាប់', 'Count date')} <input type="date" data-day value="${dAgo(0)}" min="${dAgo(backDays)}" max="${dAgo(0)}"${backDays ? '' : ' disabled'}></label>
        ${S.user && S.user.admin ? `<label>${T('អនុញ្ញាតថយក្រោយ (ថ្ងៃ)', 'Days back allowed')} <input type="number" data-days min="0" max="60" value="${backDays}"></label>` : ''}</div>
      <p class="muted" data-newer hidden></p>`}
      <p class="muted">${T('បើមិនមានទេ វាយ 0។ ឈ្មោះអ្នកនឹងបង្ហាញជាអ្នករាប់។', 'Type 0 if it is not there. Your name will show as the counter.')}</p>
      <div class="popft"><button type="button" class="btn ghost" data-x>${T('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" data-ok>✓ ${T('រក្សាទុក', 'Save')}</button></div></div>`;
    document.body.appendChild(bg);
    const shut = () => bg.remove(), ok = bg.querySelector('[data-ok]');
    bg.querySelectorAll('[data-x]').forEach(b => { b.onclick = shut; });
    const day = bg.querySelector('[data-day]'), days = bg.querySelector('[data-days]');
    if (day) day.onchange = () => { const n = bg.querySelector('[data-newer]'); n.hidden = !(day.value && day.value < last);
      n.textContent = T('ការរាប់ថ្មីជាងនៅថ្ងៃ ', 'The newer count on ') + last + T(' នៅតែជាការរាប់បច្ចុប្បន្ន។', ' stays as the current one.'); };
    // An admin's new limit is saved at once and moves the calendar.
    if (days) days.onchange = () => { const n = Math.max(0, Math.min(60, Math.floor(Number(days.value) || 0))); days.value = n;
      const was = S.settings && S.settings.backDays; if (S.settings) S.settings.backDays = n; day.min = dAgo(n); day.disabled = !n; if (!n || day.value < day.min) { day.value = dAgo(0); day.onchange(); }
      if (!DEMO) SC.api('countBackSave', { days: n }).then(() => toast(T('បានរក្សាទុក', 'Saved')), e => { if (S.settings) S.settings.backDays = was; toast(T('មិនបានរក្សាទុក៖ ', 'Not saved: ') + e.message); }); };
    ok.onclick = () => {
      const done = [], date = (day && day.value) || dAgo(0), back = date !== dAgo(0);
      if (back && date < day.min) return toast(T('ថ្ងៃនេះហួសកំណត់', 'That date is too far back.'));
      const typed = Array.from(bg.querySelectorAll('[data-q]')).some(inp => inp.value.replace(/,/g, '').trim() !== was(L[Number(inp.dataset.q)]));
      for (const inp of bg.querySelectorAll('[data-q]')) {
        const r = L[Number(inp.dataset.q)], v = inp.value.replace(/,/g, '').trim();
        inp.classList.remove('bad');
        if (v === was(r) && (typed || !back || v === '')) continue;   // a new date alone saves the shown qty on that day
        if (!(SC.isKg(r.uom) ? /^\d+(\.\d*)?$/ : /^\d+$/).test(v)) { inp.classList.add('bad'); inp.focus(); return toast(T('វាយចំនួន (0 បើមិនមាន)', 'Type a number (0 if not there).')); }
        const lot = x => String(x).toUpperCase().replace(/^0+(?=\d)/, '');
        const hits = (S.stock || []).filter(l => String(l.bin).toUpperCase() === String(r.bin).toUpperCase() && String(l.material).toUpperCase() === String(r.material).toUpperCase() && lot(l.batch) === lot(r.batch));
        done.push({ r: r, q: Number(v), s: hits.find(l => String(l.sloc) === String(r.sloc)) || hits[0] });
      }
      if (!done.length) return shut();
      const line = x => Object.assign(x.s ? { material: x.s.material, batch: x.s.batch, sloc: x.s.sloc }
        : { material: x.r.material, batch: x.r.batch, sloc: x.r.sloc === '—' ? '' : x.r.sloc, extra: true, uom: x.r.uom },
        { bundles: '', kg: SC.isKg(x.r.uom) ? x.q : '', pieces: SC.isKg(x.r.uom) ? '' : x.q, remark: 'Edited in Count report' }, back && x.r.sys != null ? { sys: x.r.sys } : null);
      // Kim, 27 Dec 2026: "saving is slow". The popup closes and the report shows the new qty at once; it is sent behind.
      // One send per bin: a row can hold coils counted in more than one place.
      const pls = Array.from(new Set(done.map(x => x.r.bin))).map(bin => Object.assign(back ? { countDate: date } : {}, { bin: bin, lines: done.filter(x => x.r.bin === bin).map(line), photo: '', note: '',
        requestId: 'cred-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) }));
      crSaved(done, date); shut(); crRedraw(); toast(T('បានរក្សាទុក', 'Saved'));
      if (DEMO) return;
      pls.forEach(pl => SC.sendCount(pl).then(now => {
        if (!now) return toast(T('មិនទាន់ផ្ញើបាន នឹងផ្ញើម្តងទៀត', 'Not sent yet. It will be sent again.'));
        if (CR.hist) CR.hist.at = 0;   // read the history again, now that the server has it
        crRedraw();
      }, e => { toast(T('មិនបានរក្សាទុក៖ ', 'Not saved: ') + e.message); CR.hist = null; if (window.SC_REFRESH) window.SC_REFRESH(); }));
    };
  }
  // Kim, 29 Dec 2026: "tick the box then click bulk count 0", "with date change": the ticked lines not counted yet are
  // saved as 0 on the picked date. taken(date) tells which lines already have a count that day; those are left alone.
  function crZero(L, taken) {
    if (CR.zeroBusy) return toast(T('កំពុងរក្សាទុក សូមរង់ចាំ', 'Still saving the last ones. Please wait.'));
    const backDays = DEMO ? 7 : S.settings && S.settings.backDays != null ? Number(S.settings.backDays) : 0;
    let first = asArr(CR.date).slice().sort().pop() || dAgo(0);
    if (first < dAgo(backDays)) first = dAgo(0);
    const bins = new Set(L.map(r => r.bin)).size;
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet sappop credpop" role="dialog" aria-modal="true">
      <div class="sheet-top"><b>${T('រាប់ 0', 'Count 0')}</b><button type="button" class="icon-btn dark" data-x aria-label="${T('បិទ', 'Close')}">✕</button></div>
      <p>${T('ជួរ', 'Lines')}: <b>${fmtQty(L.length)}</b> · ${T('ទីតាំង', 'Bins')}: <b>${fmtQty(bins)}</b></p>
      <div class="crback"><label>📅 ${T('ថ្ងៃរាប់', 'Count date')} <input type="date" data-day value="${first}" min="${dAgo(backDays)}" max="${dAgo(0)}"${backDays ? '' : ' disabled'}></label></div>
      <p class="muted">${T('ជួរទាំងនេះនឹងរក្សាទុកថារាប់បាន 0។', 'These lines will be saved as counted 0.')}</p>
      <div class="popft"><button type="button" class="btn ghost" data-x>${T('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" data-ok>✓ ${T('រក្សាទុក 0', 'Save 0')}</button></div></div>`;
    document.body.appendChild(bg);
    const shut = () => bg.remove(), day = bg.querySelector('[data-day]'), ok = bg.querySelector('[data-ok]');
    bg.querySelectorAll('[data-x]').forEach(b => { b.onclick = shut; });
    ok.onclick = async () => {
      const date = day.value, back = date !== dAgo(0);
      if (!date || date < day.min || date > day.max) return toast(T('ថ្ងៃនេះហួសកំណត់', 'That date is not allowed.'));
      ok.disabled = true;
      let had;
      try { had = await taken(date); } catch (e) { ok.disabled = false; return toast(T('មិនបានរក្សាទុក៖ ', 'Not saved: ') + e.message); }
      if (!bg.isConnected) return;   // cancelled while the day was being read
      const lot = x => String(x).toUpperCase().replace(/^0+(?=\d)/, '');
      const done = L.filter(r => !had(r)).map(r => {
        const hits = (S.stock || []).filter(l => String(l.bin).toUpperCase() === String(r.bin).toUpperCase() && String(l.material).toUpperCase() === String(r.material).toUpperCase() && lot(l.batch) === lot(r.batch));
        return { r: r, q: 0, s: hits.find(l => String(l.sloc || '—') === String(r.sloc)) || hits[0] };
      }).filter(x => !(x.s && String(x.s.countDate || '').slice(0, 10) === date));
      if (!done.length) { shut(); return toast(T('បានរាប់ហើយនៅថ្ងៃនោះ', 'Already counted on that day. Nothing changed.')); }
      const line = x => Object.assign(x.s ? { material: x.s.material, batch: x.s.batch, sloc: x.s.sloc }
        : { material: x.r.material, batch: x.r.batch, sloc: x.r.sloc === '—' ? '' : x.r.sloc, extra: true, uom: x.r.uom },
        { bundles: '', kg: SC.isKg(x.r.uom) ? 0 : '', pieces: SC.isKg(x.r.uom) ? '' : 0, remark: 'Bulk count 0' }, back && x.r.sys != null ? { sys: x.r.sys } : null);
      const pls = Array.from(new Set(done.map(x => x.r.bin))).map(bin => Object.assign(back ? { countDate: date } : {}, { bin: bin, lines: done.filter(x => x.r.bin === bin).map(line), photo: '', note: '',
        requestId: 'zero-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) }));
      const skip = L.length - done.length, said = T('បានរក្សាទុក 0 ជួរ៖ ', 'Saved 0. Lines: ') + done.length + (skip ? T(' · រំលង៖ ', ' · already counted: ') + skip : '');
      CR.sel.clear(); crSaved(done, date); shut(); crRedraw();
      if (DEMO) return toast(said);
      // Sent behind, one bin at a time.
      CR.zeroBusy = true;
      const leave = e => { e.preventDefault(); e.returnValue = ''; };
      window.addEventListener('beforeunload', leave);
      let waiting = 0, bad = '';
      for (let i = 0; i < pls.length; i++) {
        if (pls.length > 1) toast(T('កំពុងផ្ញើទីតាំង ', 'Sending bin ') + (i + 1) + ' / ' + pls.length + T(' កុំបិទទំព័រ', '. Keep this page open.'));
        try { if (!await SC.sendCount(pls[i])) waiting++; } catch (e) { bad = e.message; }
        if (CR.hist) CR.hist.at = Date.now();   // not read again while bins are still going
      }
      CR.zeroBusy = false; window.removeEventListener('beforeunload', leave);
      if (bad) { toast(T('មិនបានរក្សាទុក៖ ', 'Some lines not saved: ') + bad); CR.hist = null; if (window.SC_REFRESH) window.SC_REFRESH(); return; }
      toast(waiting ? T('មិនទាន់ផ្ញើបាន នឹងផ្ញើម្តងទៀត', 'Not all sent yet. They will be sent again.') : said);
      if (CR.hist) CR.hist.at = 0;
      crRedraw();
    };
  }
  // Draw the report again without losing the place in the list.
  function crRedraw() {
    const box = document.querySelector('.screp'), top = box ? box.scrollTop : 0, y = window.scrollY;
    if (!document.querySelector('[data-crtab]') || document.querySelector('#view .crtype')) return;   // not rebuilt while a remark is being typed
    if (document.activeElement && document.activeElement.matches('#rcPick, .rcfix, #upDate, #rcFrom, #rcTo, [data-col]')) return;
    CR.keep = countrep.shown || 0;   // as many rows as were on screen
    const left = box ? box.scrollLeft : 0;
    countrep();
    setTimeout(() => { const n = document.querySelector('.screp'); if (n) { n.scrollTop = top; n.scrollLeft = left; } window.scrollTo(0, y); }, 10);
  }
  // Show a saved edit at once; the history is read again behind it.
  function crSaved(done, date) {
    const today = date || dAgo(0), time = today === dAgo(0) ? new Date().toTimeString().slice(0, 5) : '23:59', who = (S.user && (S.user.fullName || S.user.name)) || '', H = CR.hist;
    const rows = done.map(x => {
      let s = x.s;
      if (!s) { s = { bin: x.r.bin, material: x.r.material, desc: x.r.desc, batch: x.r.batch, sloc: x.r.sloc === '—' ? '' : x.r.sloc, uom: x.r.uom, book: 0, extra: true }; if (S.stock) S.stock.push(s); }
      const book = Number(s.book) || 0;
      if (!s.countDate || String(s.countDate).slice(0, 10) <= today) Object.assign(s, { counted: x.q, diff: SC.round3(x.q - book), countDate: today + ' ' + time, countedBy: who });   // an older day does not replace a newer count
      return [today, time, who, x.r.bin, x.r.material, x.r.desc, s.batch, s.sloc, x.r.uom, today !== dAgo(0) && x.r.sys != null ? x.r.sys : book, '', SC.isKg(x.r.uom) ? x.q : '', SC.isKg(x.r.uom) ? '' : x.q];
    });
    if (H && !H.off) {
      const id = a => [a[3], a[4], a[6]].join('|').toUpperCase(), mine = new Set(rows.map(id));
      if (H.by[today]) H.by[today] = H.by[today].filter(a => !mine.has(id(a))).concat(rows);
      else if (H.dates.indexOf(today) < 0) { H.by[today] = rows; H.dates.push(today); H.dates.sort().reverse(); }
      H.at = Date.now();   // not read again until the server has the edit
    }
    if (CR.date && CR.date.length && CR.date.indexOf(today) < 0) CR.date = CR.date.concat([today]);
  }

  // Every counted day comes from the Counts tab (Kim, 27 Dec 2026). Until the server has it, the stock list's latest counts show.
  // The movements since the count stock was loaded, read again every minute while the report is open.
  const STOCK_BASE = '2026-12-26';
  function crMoves() {
    if (DEMO || CR.ledBusy || (CR.led && Date.now() - CR.led.at < 60000)) return;
    CR.ledBusy = true;
    SC.api('ledger', { from: '2026-12-27' }).then(r => { const rows = (r && r.rows) || [], same = !!CR.led && JSON.stringify(rows) === JSON.stringify(CR.led.rows);
      CR.led = { at: Date.now(), rows: rows }; CR.ledBusy = false; if (!same && (rows.length || CR.led)) crRedraw();
    }, () => { CR.ledBusy = false; CR.led = { at: Date.now(), rows: (CR.led && CR.led.rows) || [] }; });
  }
  // Kim, 29 Dec 2026: "add column Last Q Variance" = last quarter's count difference, from the "Last Q Variance" tab.
  function lqLoad() {
    if (DEMO || CR.lqBusy || (CR.lastQ && Date.now() - CR.lastQ.at < 600000)) return;
    CR.lqBusy = true;
    SC.api('lastQ', {}).then(r => { const rows = (r && r.rows) || [], same = !!CR.lastQ && JSON.stringify(rows) === JSON.stringify(CR.lastQ.rows);
      CR.lastQ = { at: Date.now(), q: (r && r.q) || '', rows: rows }; CR.lqBusy = false; if (!same && rows.length) crRedraw();
    }, () => { CR.lqBusy = false; CR.lastQ = { at: Date.now(), q: '', rows: (CR.lastQ && CR.lastQ.rows) || [] }; });
  }
  // Last Q rows added up the way a view adds its rows: material, + batch, + bin, always per unit. A brand name in the
  // batch column (CHINA, SYS ...) is stock without a batch, which the app keeps under the material code.
  const lqKey = (lv, mat, batch, bin, uom) => {
    const bare = v => String(v == null ? '' : v).trim().toUpperCase().replace(/^0+(?=\d)/, ''), m = bare(mat);
    return [m, lv === 'bin' || lv === 'mb' ? (/\d/.test(String(batch)) ? bare(batch) : m) : '',
      lv === 'bin' || lv === 'bm' ? String(bin || '').replace(/[\s._-]/g, '').toUpperCase() : '', String(uom || '').trim().toUpperCase()].join('|'); };
  const lqIndex = lv => { const by = {}; ((CR.lastQ && CR.lastQ.rows) || []).forEach(x => { const k = lqKey(lv, x[0], x[1], x[2], x[3]);
    const o = by[k] || (by[k] = { d: 0, why: new Set() }); o.d = SC.round3(o.d + Number(x[4] || 0)); if (x[5]) o.why.add(x[5]); }); return by; };
  function crLoad() {
    const H = CR.hist;
    if (DEMO || CR.busy || (H && H.off)) return;
    const all = Array.isArray(CR.date) && !CR.date.length;
    const stale = !H || Date.now() - H.at > 60000;
    const need = !H || stale || (all ? H.dates : CR.date || []).some(d => !H.by[d]);
    if (!need) return;
    CR.busy = true;
    SC.api('countHist', all ? { all: true } : { dates: CR.date || [] }).then(r => {
      if (!r || !Array.isArray(r.dates) || !Array.isArray(r.rows)) throw new Error('no history');
      const by = stale ? {} : CR.hist.by;
      (all ? r.dates : CR.date || []).concat(r.got).forEach(d => { by[d] = []; });   // an asked day with no rows is not asked again
      r.rows.forEach(x => { if (by[x[0]]) by[x[0]].push(x); });
      CR.hist = { at: stale ? Date.now() : CR.hist.at, dates: r.dates, by: by };
      CR.busy = false; crRedraw();
    }).catch(e => { CR.busy = false; if (!CR.hist) { CR.hist = { off: true, dates: [], by: {} }; if (document.querySelector('[data-crtab]')) countrep(); } });
  }
  // Kim, 27 Dec 2026: "there is no back button". A tap that drills into a row is remembered, so Back returns to it.
  const crGet = () => { const m = {}; ['tab', 'rec', 'side', 'lv', 'by', 'q', 'who', 'whg', 'wh', 'sloc', 'g1', 'g2', 'g3', 'res', 'rmk', 'sort'].forEach(k => { m[k] = CR[k]; }); m.col = Object.assign({}, CR.col);
    const spot = document.querySelector('#view [data-crtab]') ? crSpot() : null;
    return () => { Object.assign(CR, m, { col: Object.assign({}, m.col) }); if (spot) { CR.keep = spot.shown; crGo(spot); } }; };
  const crMark = () => SC.step(crGet);
  // Kim, 28 Dec 2026: "the back button doesn't work correctly". Back returns to the view before, at the same place in the list.
  const crSpot = () => { const b = document.querySelector('#view .screp'); return { top: b ? b.scrollTop : 0, left: b ? b.scrollLeft : 0, y: window.scrollY, shown: countrep.shown || 0 }; };
  const crGo = p => setTimeout(() => { const n = document.querySelector('#view .screp'); if (n) { n.scrollTop = p.top; n.scrollLeft = p.left; } window.scrollTo(0, p.y); }, 30);
  // The ▾ on a column heading (Kim, 27 Dec 2026: "filter dropdown like excel"): sort, search and tick the values to keep.
  function crDrop(btn, values, sel, done, sort) {
    const old = document.querySelector('.crpop'); if (old) old.crClose();
    const box = document.createElement('div'); box.className = 'crpop';
    let on = new Set(values.filter(v => !sel || sel.has(v))), saved = on, match = values;
    box.innerHTML = `<button type="button" data-s="1">▲ ${T('តម្រៀប A → Z', 'Sort A → Z')}</button><button type="button" data-s="-1">▼ ${T('តម្រៀប Z → A', 'Sort Z → A')}</button>
      <input type="search" placeholder="${T('ស្វែងរក', 'Search')}" autocomplete="off">
      <label><input type="checkbox" data-all> <b>${T('ជ្រើសទាំងអស់', '(Select all)')}</b></label>
      <div class="crlist"></div>
      <div class="cracts"><button type="button" data-a="clear">${T('លុបតម្រង', 'Clear filter')}</button><button type="button" data-a="cancel">${T('បោះបង់', 'Cancel')}</button><button type="button" data-a="ok">OK</button></div>`;
    const list = box.querySelector('.crlist'), all = box.querySelector('[data-all]'), ok = box.querySelector('[data-a="ok"]');
    const state = () => { const n = match.filter(v => on.has(v)).length; all.checked = !!n && n === match.length; all.indeterminate = !!n && n < match.length; ok.disabled = !n; };
    const draw = () => {
      list.innerHTML = match.slice(0, 500).map((v, i) => `<label><input type="checkbox" data-i="${i}" ${on.has(v) ? 'checked' : ''}> <span>${esc(v)}</span></label>`).join('')
        + (match.length > 500 ? `<p class="muted">${T('វាយស្វែងរក ដើម្បីមើលបន្ថែម', 'Type to search the other ' + (match.length - 500))}</p>` : '');
      state();
    };
    list.onchange = e => { const v = match[Number(e.target.dataset.i)]; if (e.target.checked) on.add(v); else on.delete(v); state(); };
    all.onchange = () => { match.forEach(v => { if (all.checked) on.add(v); else on.delete(v); }); draw(); };
    box.querySelector('input[type="search"]').oninput = e => {   // like Excel: a search ticks what it finds
      const q = e.target.value.trim().toLowerCase();
      if (q) { if (match === values) saved = on; match = values.filter(v => v.toLowerCase().includes(q)); on = new Set(match); }
      else { match = values; on = saved; }
      draw();
    };
    const out = e => { if (!box.contains(e.target)) box.crClose(); }, esck = e => { if (e.key === 'Escape') box.crClose(); };
    box.crClose = () => { document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esck); box.remove(); };
    box.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => { box.crClose(); sort(Number(b.dataset.s)); }; });
    box.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => {
      box.crClose();
      if (b.dataset.a === 'clear') done(null);
      else if (b.dataset.a === 'ok') { const r = match.filter(v => on.has(v)); done(r.length === values.length ? null : new Set(r)); }
    }; });
    draw();
    document.body.appendChild(box);
    const r = btn.getBoundingClientRect(), top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 420));
    box.style.left = Math.max(8, Math.min(r.right - 220, window.innerWidth - box.offsetWidth - 8)) + 'px';
    box.style.top = top + 'px';
    box.style.maxHeight = (window.innerHeight - top - 8) + 'px';
    document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', esck);
  }
  // Kim, 27 Dec 2026: "add tick box to select all, add button to Remark". Kept in the Stock Comments tab, one row per
  // report line (material | batch | bin, blank where the view adds them up), dated the 1st of the count's month.
  const remKey = (lv, r) => [r.material, lv === 'bin' || lv === 'mb' ? String(r.batch).replace(/^0+(?=\d)/, '') : '',
    lv === 'bin' || lv === 'bm' ? String(r.bin === '—' ? r.phys : r.bin).replace(/[\s._-]/g, '') : ''].join('|').toUpperCase().slice(0, 40);
  // A date typed or pasted into Counts as 27-12-2026 is read as 2026-12-27 (Kim, 31 Dec 2026: confirms were refused).
  const isoDay = d => String(d).replace(/^(\d\d)-(\d\d)-(\d{4})/, '$3-$2-$1');
  const remId = (key, uom) => key + '#' + String(uom || '').toUpperCase().slice(0, 10);
  function remLoad(d) {
    if (!CR.rem || CR.rem.d !== d) CR.rem = { d: d, map: {}, mine: {}, at: 0, busy: false };
    const R = CR.rem;
    if (DEMO || R.busy || Date.now() - R.at < 25000) return;
    R.busy = true;
    SC.api('stkCmtList', { date: d, lite: 1 }).then(res => {
      const ae = document.activeElement;   // not redrawn under a finger: the next round brings it in
      if (document.querySelector('.sheet-bg, .crpop, #view .msel-pop:not([hidden])') || (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'checkbox')) { R.busy = false; return; }
      const m = {};
      ((res && res.rows) || []).forEach(x => { if (String(x.Material).indexOf('|') >= 0) m[remId(x.Material, x.UoM)] = { t: x.Note || '', k: CR_CONF[x.Reason] || '', c: x.Counted, s: x.App, at: x.At || '' }; });
      Object.assign(m, R.mine);   // typed here, not yet confirmed by the server
      Object.keys(m).forEach(k => { if (!m[k]) delete m[k]; });
      const changed = JSON.stringify(m) !== JSON.stringify(R.map);
      R.map = m; R.at = Date.now(); R.busy = false;
      if (changed && CR.rem === R) crRedraw();
    }, () => { R.busy = false; R.at = Date.now(); });
  }
  setInterval(() => { if (CR.rem && document.visibilityState === 'visible' && document.querySelector('#view [data-crtab]')) remLoad(CR.rem.d); }, 30000);
  // Shown at once, sent behind. A server with the older Stock.gs saves one line per send, so it takes 100 at most.
  // items = lines with val { t: remark, k: '' | 'match' | 'over' | 'short' = what was confirmed } (both empty removes the line's row).
  const CR_CONF = { 'Confirmed match': 'match', 'Confirmed over': 'over', 'Confirmed short': 'short', 'Batch match': 'link' };   // link = one batch counted as another (Reconcile)
  // Kim, 28 Dec 2026: "auto comment when user click confirm any button": "Confirmed short -5", "Confirmed over 1970".
  // It goes in front of a remark already there, which stays.
  const AUTO = /^Confirmed (?:match|short -[\d.]+|over [\d.]+)(?: · |$)/;
  const unauto = t => String(t || '').replace(AUTO, '');
  const autoText = (r, k) => (k === 'match' ? 'Confirmed match' : k === 'over' ? 'Confirmed over ' + SC.round3(Math.abs(Number(r.diff)))
    : 'Confirmed short -' + SC.round3(Math.abs(Number(r.res === 'todo' ? r.sys : r.diff))));
  function remSave(items, msg, quiet) {
    const R = CR.rem, was = {};
    const put = (id, v) => { if (v) R.map[id] = v; else delete R.map[id]; };
    items.forEach(x => { was[x.id] = R.map[x.id] || null;
      x.v = x.val.t || x.val.k ? { t: x.val.t, k: x.val.k, c: x.cnt, s: x.sys, at: '~' + String(R.seq = (R.seq || 0) + 1).padStart(6, '0') } : null;   // '~' sorts after any saved time
      R.mine[x.id] = x.v; put(x.id, x.v); });
    crKeep(items.map(x => (x.val.k === 'link' ? '' : x.val.t)));
    if (!quiet) crRedraw();
    const pending = x => x.id in R.mine && R.mine[x.id] === x.v, done = x => { if (pending(x)) delete R.mine[x.id]; };
    const saved = () => toast(msg || T('បានរក្សាទុក', 'Saved'));
    if (DEMO) return saved();
    const row = x => ({ material: x.material, uom: x.uom, desc: x.desc, counted: x.cnt != null ? x.cnt : '', app: x.sys != null ? x.sys : '' });   // sent on a removal too: the server checks a confirmation against them
    const noteOf = x => (x.v ? x.v.t : ''), byReason = new Map();
    items.forEach(x => { const reason = x.v ? (x.v.k === 'link' ? 'Batch match' : x.v.k ? 'Confirmed ' + x.v.k : 'Count report') : ''; if (!byReason.has(reason)) byReason.set(reason, []); byReason.get(reason).push(x); });
    (async () => {
      let old = false, singles = 0, fail = null;
      try {
        const groups = [];
        for (const [reason, L] of byReason) {
          const notes = new Map(); L.forEach(x => { const t = noteOf(x); if (!notes.has(t)) notes.set(t, []); notes.get(t).push(x); });
          if (notes.size > 1) {
            const res = await SC.api('stkCmtSave', Object.assign({ date: R.d, reason: reason, note: '', rows: L.map(x => Object.assign(row(x), { note: noteOf(x) })) }, row(L[0])));
            if (res && res.perRow) { L.forEach(done); continue; }
          }
          notes.forEach((list, note) => groups.push({ reason: reason, note: note, L: list }));
        }
        for (const g of groups) {
          const base = { date: R.d, reason: g.reason, note: g.note };
          let i = 0;
          if (!old) {
            const res = await SC.api('stkCmtSave', Object.assign({ rows: g.L.map(row) }, base, row(g.L[0])));
            if (res && res.rows != null) { g.L.forEach(done); continue; }
            old = true; singles++; done(g.L[0]); i = 1;
          }
          for (; i < g.L.length && singles < 100; i++, singles++) {
            if (singles % 5 === 0) toast(T('កំពុងរក្សាទុក', 'Saving') + ` ${singles + 1} / ${Math.min(items.length, 100)}`);
            await SC.api('stkCmtSave', Object.assign({}, base, row(g.L[i])));
            done(g.L[i]);
          }
        }
      } catch (e) { fail = e; }
      const left = items.filter(pending);
      if (!left.length) return saved();
      left.forEach(x => { delete R.mine[x.id]; put(x.id, was[x.id]); });
      crRedraw();
      toast(fail ? T('មិនបានរក្សាទុក៖ ', 'Not saved: ') + fail.message : T('បានរក្សាទុកតែ ១០០ ជួរដំបូង', 'Only the first 100 were saved. Update Stock.gs to save more.'));
    })();
  }
  // Kim, 27 Dec 2026: "dropdown reason or remark, user can manual input other text". Stored in English so everyone reads the same.
  const CR_WHY = [['Re-count', 'រាប់ឡើងវិញ'], ['Investigate', 'ត្រូវពិនិត្យបន្ថែម'], ['Work Center', 'នៅ Work Center'], ['Wrong bin', 'ខុសទីតាំង'], ['Wrong batch', 'ខុស Batch'], ['Input error', 'វាយខុស'], ['SAP not posted', 'SAP មិនទាន់ Post']];
  const crTyped = () => { try { return asArr(JSON.parse(localStorage.getItem('sc_cr_typed') || '[]')); } catch (e) { return []; } };
  const crKeep = list => { const t = list.filter(x => x && !AUTO.test(x) && !CR_WHY.some(a => a[0] === x)); if (t.length) localStorage.setItem('sc_cr_typed', JSON.stringify(Array.from(new Set(t.concat(crTyped()))).slice(0, 30))); };
  const crOwn = () => Array.from(new Set(crTyped().concat(Object.values((CR.rem && CR.rem.map) || {}).map(v => v.t)))).filter(t => t && !AUTO.test(t) && !CR_WHY.some(a => a[0] === t)).slice(0, 30).sort();
  const crOpts = (val, own) => CR_WHY.map(a => [a[0], T(a[1], a[0])]).concat((val && !own.includes(val) && !CR_WHY.some(a => a[0] === val) ? own.concat(val) : own).map(v => [v, v]))
    .map(o => `<option value="${esc(o[0])}"${o[0] === val ? ' selected' : ''}>${esc(o[1])}</option>`).join('');
  const crHidden = () => { try { return new Set(JSON.parse(localStorage.getItem('sc_cr_hide') || '[]')); } catch (e) { return new Set(); } };
  function crColumns(cols, off, save) {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet sappop credpop" role="dialog" aria-modal="true">
      <div class="sheet-top"><b>⚙️ ${T('ជួរឈរ', 'Columns')}</b><button type="button" class="icon-btn dark" data-x aria-label="${T('បិទ', 'Close')}">✕</button></div>
      <div class="crcols">${cols.keys.map((k, i) => `<label><input type="checkbox" data-k="${k}"${off.has(k) ? '' : ' checked'}${k === 'material' ? ' disabled' : ''}> ${esc(cols.heads[i])}</label>`).join('')}</div>
      <div class="popft"><button type="button" class="btn ghost" data-all>${T('បង្ហាញទាំងអស់', 'Show all')}</button><button type="button" class="btn ok" data-ok>✓ ${T('រក្សាទុក', 'Save')}</button></div></div>`;
    document.body.appendChild(bg);
    const shut = () => bg.remove(), boxes = Array.from(bg.querySelectorAll('[data-k]'));
    bg.querySelectorAll('[data-x]').forEach(b => { b.onclick = shut; });
    bg.querySelector('[data-all]').onclick = () => { boxes.forEach(b => { b.checked = true; }); };
    bg.querySelector('[data-ok]').onclick = () => { const next = new Set(off);   // other views keep their own hidden columns
      boxes.forEach(b => { if (b.checked) next.delete(b.dataset.k); else next.add(b.dataset.k); }); shut(); save(next); };
  }
  function crRemark(rows, save) {
    const had = Array.from(new Set(rows.map(r => r.note || ''))), one = had.length === 1 ? had[0] : '', bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet sappop credpop" role="dialog" aria-modal="true">
      <div class="sheet-top"><b>📝 ${T('កំណត់សម្គាល់', 'Remark')} · ${rows.length} ${T('ជួរ', rows.length > 1 ? 'lines' : 'line')}</b><button type="button" class="icon-btn dark" data-x aria-label="${T('បិទ', 'Close')}">✕</button></div>
      <select data-p><option value="">— ${T('ជ្រើសមូលហេតុ', 'Choose a reason')} —</option>${crOpts(one, crOwn())}</select>
      <textarea data-t rows="2" maxlength="300" placeholder="${T('ឬវាយអក្សរផ្សេង', 'or type other text')}">${esc(one)}</textarea>
      <p class="muted">${had.length > 1 ? T('ជួរទាំងនេះមានកំណត់សម្គាល់ខុសគ្នា។ រក្សាទុក នឹងជំនួសទាំងអស់។', 'These lines have different remarks. Save replaces them all.') : T('ទុកទទេ ដើម្បីលុប។', 'Leave empty to remove it.')}</p>
      <div class="popft"><button type="button" class="btn ghost" data-x>${T('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" data-ok>✓ ${T('រក្សាទុក', 'Save')}</button></div></div>`;
    document.body.appendChild(bg);
    const shut = () => bg.remove(), box = bg.querySelector('[data-t]'), pick = bg.querySelector('[data-p]');
    pick.onchange = () => { if (pick.value) box.value = pick.value; };
    bg.querySelectorAll('[data-x]').forEach(b => { b.onclick = shut; });
    bg.querySelector('[data-ok]').onclick = () => { shut(); save(box.value.trim()); };
  }
  // Kim, 27 Dec 2026: "add button to generate Stock Count Report in pdf using same template in SAP Check > Daily pdf".
  // It prints the lines of the open view, with its filters.
  // Kim, 29 Dec 2026: the PDF's group headings are also a filter, "Product group", so both use this.
  const crGroup = (p, mat, desc) => (p && (p.group3 || p.group2 || p.group)) || groupOf({ material: mat, desc: desc }) || T('ផ្សេងៗ', 'Other');
  // Kim, 1 Jan 2027: the PDF and the Excel file are named [Annual Stock Count] - [count date] - [SLoc] - [Product Group].
  function crFile(date, sloc, g3) {
    let name = ''; try { name = (localStorage.getItem('sc_cr_title') || '').trim(); } catch (e) { /* private window */ }
    const dd = x => { const t = new Date(isoDay(x).slice(0, 10) + 'T12:00:00'); return `${('0' + t.getDate()).slice(-2)}-${t.toLocaleString('en-US', { month: 'short' })}-${t.getFullYear()}`; };
    const days = date.map(isoDay).sort(), day = !days.length ? 'All days' : days.length === 1 ? dd(days[0]) : dd(days[0]) + ' to ' + dd(days[days.length - 1]);
    return [(name || 'Annual Stock Count').replace(/\s*report$/i, ''), day, sloc.join(', ') || 'All SLoc', g3.join(', ') || 'All product groups'].join(' - ').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 150);
  }
  function countPdf(L, o) {
    const w = window.open('', '_blank');
    if (!w) { toast(T('សូមអនុញ្ញាត pop-up', 'Please allow pop-ups')); return; }
    const U = v => String(v == null ? '' : v).trim().toUpperCase(), r3 = v => Math.round(v * 1000) / 1000, pm = {};
    (S.products || []).forEach(p => { pm[U(p.material)] = p; });
    const grpOf = r => crGroup(pm[U(r.material)], r.material, r.desc);
    const n = v => (v == null || v === '' ? '—' : (v < 0 ? '−' : '') + fmtQty(Math.abs(r3(v)))), sg = v => (v > 0 ? '+' : '') + n(v);
    const pc = (v, q) => (q ? (Math.round(v / Math.abs(q) * 1000) / 10) + '%' : v ? (v > 0 ? '+100%' : '−100%') : '');
    const dd = x => { const t = new Date(x + 'T12:00:00'); return `${('0' + t.getDate()).slice(-2)}-${t.toLocaleString('en-US', { month: 'short' })}-${t.getFullYear()}`; };
    const nowS = (t => `${('0' + t.getDate()).slice(-2)}-${t.toLocaleString('en-US', { month: 'short' })}-${t.getFullYear()} ${('0' + t.getHours()).slice(-2)}:${('0' + t.getMinutes()).slice(-2)}`)(new Date());
    const days = o.date.slice().sort(), dayS = !days.length ? T('គ្រប់ថ្ងៃ', 'All days') : days.length === 1 ? dd(days[0]) : dd(days[0]) + ' – ' + dd(days[days.length - 1]);
    const pick = v => (v.length ? v.join(', ') : T('ទាំងអស់', 'All')), lvName = { bin: 'Bin + material + batch', bm: 'Bin + material', mb: 'Material + batch', mat: 'Material' }[o.lv];
    const byBin = o.lv === 'bin' || o.lv === 'bm', byBatch = o.lv === 'bin' || o.lv === 'mb';
    const head = (byBin ? [[T('ទីតាំង SAP', 'SAP Bin'), r => r.bin]] : []).concat(byBatch ? [['Batch', r => r.batch]] : []);
    const rows = L.map(r => Object.assign({ g: grpOf(r) }, r)).sort((a, b) => a.g.localeCompare(b.g) || String(a.uom).localeCompare(String(b.uom)) || String(a.material).localeCompare(String(b.material)) || String(a.bin).localeCompare(String(b.bin), undefined, { numeric: true }));
    const ncol = head.length + 10, RES = { match: ['ok', 'ត្រូវ', 'Match'], short: ['bad', 'ខ្វះ', 'Short'], over: ['bad', 'លើស', 'Over'], na: ['mu', 'ឯកតាផ្សេង', 'Other unit'], todo: ['mu', 'មិនទាន់រាប់', 'Not counted'] };
    const sum = R => { const t = {}; R.forEach(r => { const u = U(r.uom), z = t[u] || (t[u] = { a: 0, s: 0, ok: 0, bad: 0, todo: 0, n: 0 }); z.a += Number(r.cnt) || 0; z.s += Number(r.sys) || 0; z.n++;
      if (r.ok || r.res === 'match') z.ok++; else if (r.res === 'todo') z.todo++; else if (r.res !== 'na') z.bad++; }); return t; };
    const tot = (t, lbl, cls) => Object.keys(t).sort().map(u => { const z = t[u], v = r3(z.a - z.s); return `<tr class="${cls}"><td colspan="${head.length + 3}">${lbl} ${esc(u)} (${z.n})</td><td>${esc(u)}</td><td class="r">${n(z.a)}</td><td class="r">${n(z.s)}</td><td class="r">${sg(v)}</td><td class="r">${pc(v, z.s)}</td><td>${z.bad ? `<span class="bad">⚠ ${z.bad}</span> · ` : ''}<span class="ok">✓ ${z.ok}</span>${z.todo ? ` · <span class="mu">${z.todo} ${T('មិនទាន់រាប់', 'not counted')}</span>` : ''}</td><td></td></tr>`; }).join('');
    const th = `<tr>${head.map(h => `<th>${esc(h[0])}</th>`).join('')}<th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បរិយាយ', 'Description')}</th><th>SLoc</th><th>UoM</th><th class="r">${T('រាប់បាន', 'Counted')}</th><th class="r">${T('ប្រព័ន្ធ', 'System')}</th><th class="r">${T('ខុសគ្នា', 'Variance')}</th><th class="r">%</th><th>${T('លទ្ធផល', 'Result')}</th><th>${T('កំណត់សម្គាល់', 'Remark')}</th></tr>`;
    const line = r => { const x = r.ok ? ['ok', 'បានបញ្ជាក់', 'Confirmed'] : r.conf ? [(RES[r.res] || RES.na)[0], r.conf === 'over' ? 'បានបញ្ជាក់ថាលើស' : 'បានបញ្ជាក់ថាខ្វះ', 'Confirmed ' + r.conf] : RES[r.res] || RES.na; return `<tr>${head.map(h => `<td class="m">${esc(h[1](r) == null ? '' : h[1](r))}</td>`).join('')}<td class="m">${esc(r.material)}</td><td>${esc(r.desc)}</td><td>${esc(r.sloc === '—' ? '' : r.sloc || '')}</td><td>${esc(r.uom)}</td><td class="r">${n(r.cnt)}</td><td class="r">${n(r.sys)}</td><td class="r b ${r.diff < 0 ? 'out' : r.diff > 0 ? 'in' : ''}">${r.diff == null ? '' : sg(r.diff)}</td><td class="r">${r.res === 'short' || r.res === 'over' ? pc(r.diff, r.sys) : ''}</td><td class="${x[0]}">${esc(T(x[1], x[2]))}</td><td>${esc(r.remark || '')}</td></tr>`; };
    const by = new Map(); rows.forEach(r => { if (!by.has(r.g)) by.set(r.g, []); by.get(r.g).push(r); });
    const body = Array.from(by.keys()).map(g => `<tr class="gh"><td colspan="${ncol}">${esc(g)}</td></tr>` + by.get(g).map(line).join('') + tot(sum(by.get(g)), T('សរុប', 'Subtotal') + ' ' + esc(g), 'st')).join('') || `<tr><td colspan="${ncol}" class="mu">${T('គ្មានទិន្នន័យ', 'No data')}</td></tr>`;
    const vars = rows.filter(r => !r.ok && (r.res === 'short' || r.res === 'over')), todo = rows.filter(r => !r.ok && r.res === 'todo'), match = rows.filter(r => r.ok || r.res === 'match');
    const big = vars.reduce((a, r) => (!a || Math.abs(r.diff) > Math.abs(a.diff) ? r : a), null);
    const att = [vars.length ? `<li>${T('ជួរខុសគ្នា', 'Lines with a variance')}: <b>${vars.length}</b></li>` : '', todo.length ? `<li>${T('ជួរមិនទាន់រាប់', 'Lines not counted yet')}: <b>${todo.length}</b></li>` : '',
      big ? `<li>${T('ធំបំផុត', 'Biggest')}: ${esc(big.material)} ${esc(big.desc)} (${sg(big.diff)} ${esc(big.uom)})</li>` : ''].join('');
    const src = 'Physical Stock Count › Count report';
    const sub = `<b>${T('ថ្ងៃរាប់', 'Count Date')}:</b> ${esc(dayS)} | <b>WH Group:</b> ${esc(pick(o.whg || []))} | <b>${T('ឃ្លាំង', 'Warehouse')}:</b> ${esc(pick(o.wh))} | <b>SLoc:</b> ${esc(pick(o.sloc))} | <b>${T('ក្រុម L1', 'Group L1')}:</b> ${esc(pick(o.g1 || []))}${o.g3 && o.g3.length ? ` | <b>${T('ក្រុមផលិតផល', 'Product group')}:</b> ${esc(o.g3.join(', '))}` : ''}${o.rmk && o.rmk.length ? ` | <b>${T('កំណត់សម្គាល់', 'Remark')}:</b> ${esc(o.rmk.join(', '))}` : ''} · ${T('តាម', 'By')} ${esc(lvName)}`;
    const rest = `<table class="rp"><thead>${th}</thead><tfoot class="sgsp"><tr><td colspan="20"></td></tr></tfoot><tbody>${body}${tot(sum(rows), T('សរុបរួម', 'Grand total'), 'gt')}</tbody></table>
<h2>⚠ ${T('ត្រូវពិនិត្យ', 'Needs attention')}</h2>${att ? `<ul class="att">${att}</ul>` : `<p class="ok">✓ ${T('គ្មានបញ្ហា — ទាំងអស់ត្រូវគ្នា', 'Nothing to check: everything matches')}</p>`}
<table class="sg"><tr>${rptSign(T('រៀបចំដោយ', 'Prepared by'))}${rptSign(T('ពិនិត្យដោយ', 'Checked by'))}${rptSign(T('អនុម័តដោយ', 'Approved by'))}</tr></table>
${rptFoot(src, nowS)}`;
    const t = sum(rows);
    const bodyTxt = ['Dear Colleagues,', '', `Please find attached the **__NAME__** for **${dayS}** (Warehouse ${pick(o.wh)}, SLoc ${pick(o.sloc)}, by ${lvName}).`, '', 'Summary',
      `- Lines: ${rows.length} (${match.length} match, ${vars.length} variance, ${todo.length} not counted)`].concat(Object.keys(t).sort().map(u => `- ${u}: counted ${n(t[u].a)} vs system ${n(t[u].s)}, variance ${sg(r3(t[u].a - t[u].s))} (${pc(r3(t[u].a - t[u].s), t[u].s)})`))
      .concat(['', 'Best regards,', 'Inventory Controller']).join('\n');
    const logo = new URL('../icons/isi-steel-logo.png', location.href).href;
    // Kim, 28 Dec 2026: "how can i rename the report on my own?": ✏️ Rename on the report page, kept on this device.
    let name = ''; try { name = (localStorage.getItem('sc_cr_title') || '').trim(); } catch (e) { /* private window */ }
    const show = img => {
      const nm = name || 'Stock Count Report';
      rptWrite(w, { title: crFile(o.date, o.sloc || [], o.g3 || []), css: RPT_CSS, report: rptHead(name ? esc(name) : 'STOCK COUNT REPORT', sub, img) + rest,
        subj: `${nm} · ${dayS} · SLoc ${pick(o.sloc)}`, body: bodyTxt.replace('__NAME__', () => nm), bar: nm + ' · ' + dayS, foot: [src, T('បោះពុម្ព', 'Printed') + ': ' + nowS] });
      const b = w.document.createElement('button'), tools = w.document.querySelector('.bar span');
      b.type = 'button'; b.id = 'ren'; b.textContent = '✏️ ' + T('ប្តូរឈ្មោះ', 'Rename');
      b.onclick = () => { const v = w.prompt(T('ឈ្មោះរបាយការណ៍ (ទុកទទេ = ឈ្មោះដើម)', 'Report title (leave empty for the usual one)'), name || 'Stock Count Report');
        if (v === null) return;
        name = v.trim().slice(0, 80); if (name.toUpperCase() === 'STOCK COUNT REPORT') name = '';
        try { localStorage.setItem('sc_cr_title', name); } catch (e) { /* private window */ }
        show(img); };
      if (tools) tools.prepend(b);
    };
    fetch(logo).then(r => r.blob()).then(b => new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(logo); fr.readAsDataURL(b); }), () => logo).then(show);
  }

  function countrep() {
    wide();
    const PMX = {}; (S.products || []).forEach(p => { PMX[String(p.material).toUpperCase()] = p; });
    const whs = {}; (S.bins || []).forEach(b => { whs[String(b.bin).toUpperCase()] = b.warehouse; });
    const whgs = {}; (S.bins || []).forEach(b => { whgs[String(b.bin).toUpperCase()] = b.group || ''; });
    const whg = bin => whgs[String(bin).toUpperCase()] || '—';   // Kim, 27 Dec 2026: "WH Group from bin master"
    const num = v => (v === '' || v == null ? null : Number(v));
    let all = (S.stock || []).filter(l => l.countDate && (l.countedBy || num(l.counted) != null)).map(l => {
      const p = PMX[String(l.material).toUpperCase()] || {}, cnt = num(l.counted), diff = num(l.diff);
      return { date: String(l.countDate).slice(0, 10), time: String(l.countDate).slice(11, 16), who: l.countedBy || '—', wh: whs[String(l.bin).toUpperCase()] || '—', whg: whg(l.bin), bin: l.bin,
        material: l.material, desc: l.desc, batch: l.batch, sloc: l.sloc || '—', uom: l.uom, g1: p.group1 || '—', g2: p.group2 || '—', g3: crGroup(p, l.material, l.desc), cnt: cnt, diff: diff,
        sys: cnt != null && diff != null ? SC.round3(cnt - diff) : null, res: cnt == null || diff == null ? 'na' : diff === 0 ? 'match' : diff < 0 ? 'short' : 'over' };
    });
    const H = CR.hist;
    if (H && !H.off) {
      const ppb = {}; (S.products || []).forEach(p => { ppb[String(p.material).toUpperCase()] = Number(p.ppb) || 1; });
      (S.stock || []).forEach(l => { if (Number(l.pcsPerBundle)) ppb[String(l.material).toUpperCase()] = Number(l.pcsPerBundle); });
      const n = v => (v === '' || v == null ? null : Number(String(v).replace(/,/g, '')));
      all = [].concat(...Object.keys(H.by).map(d => H.by[d])).filter(x => x[4]).map(x => {   // x[4] material: emptied sheet rows are not lines
        const [date, time, who, bin, material, desc, batch, sloc, uom, onHand, bd, kg, pc] = x, key = String(material).toUpperCase(), p = PMX[key] || {};
        const cnt = /^kg$/i.test(uom) ? n(kg) : n(bd) == null && n(pc) == null ? null : SC.round3((n(bd) || 0) * (ppb[key] || 1) + (n(pc) || 0));
        const sys = n(onHand), diff = cnt == null || sys == null ? null : SC.round3(cnt - sys);
        return { date: date, time: time, who: who || '—', wh: whs[String(bin).toUpperCase()] || '—', whg: whg(bin), bin: bin, material: material, desc: desc, batch: batch, sloc: sloc || '—', uom: uom,
          g1: p.group1 || '—', g2: p.group2 || '—', g3: crGroup(p, material, desc), cnt: cnt, diff: diff, sys: sys, res: diff == null ? 'na' : diff === 0 ? 'match' : diff < 0 ? 'short' : 'over' };
      });
    }
    const dates = Array.from(new Set(all.map(r => r.date).concat(H ? H.dates : []))).sort().reverse();
    // Opens on the latest count day. The reconcile tabs take every day of this count, until a date is picked.
    if (CR.date === null) { CR.date = []; CR.dateAuto = true; }
    if (CR.dateAuto && dates.length) CR.date = ['rec', 'side', 'up'].indexOf(CR.tab) >= 0 ? dates.filter(d => d >= STOCK_BASE) : [dates[0]];
    // Kim, 27 Dec 2026: "list down all the stock in system even it's not yet counted": every stock line (not zero)
    // with no count on the chosen day(s). The list shows them; the counter summary stays counted lines only.
    const lineKey = (bin, mat, batch) => [bin, mat, String(batch).replace(/^0+(?=\d)/, '')].join('|').toUpperCase();
    // Kim, 28 Dec 2026: "it's out on 28th, why it show here 27th?": System is the stock of the count day, not today's.
    // Stock in/out made after it is taken back out (a counted line: after it was counted). The count stock was loaded
    // on 27 Dec, so movements up to the 26th are already in it.
    const BASE = STOCK_BASE + ' 99', day1 = (asArr(CR.date).length ? asArr(CR.date) : dates).map(isoDay).sort()[0] || '';
    const cut = day1 && day1 < dAgo(0) ? (day1 + ' 99' > BASE ? day1 + ' 99' : BASE) : '', countedAt = {}, moved = {};
    all.forEach(r => { if (!inSel(CR.date, r.date)) return; const k = lineKey(r.bin, r.material, r.batch), t = r.date + ' ' + (r.time || '99'); if (!countedAt[k] || t > countedAt[k]) countedAt[k] = t; });
    ((CR.led && CR.led.rows) || []).forEach(m => { const d = (Number(m.qtyIn) || 0) - (Number(m.qtyOut) || 0); if (!d) return;
      const k = lineKey(m.bin, m.material, m.batch), byCount = /^CM\d/.test(m.reference) && m.date >= day1;   // a move made by saving a count is taken back whatever its time
      (moved[k] = moved[k] || []).push([byCount ? '9999' : m.date + ' ' + m.time, d]); });
    const STOCK = (S.stock || []).map(l => { const k = lineKey(l.bin, l.material, l.batch); if (!moved[k]) return l;
      const t = countedAt[k] ? (countedAt[k] > (cut || BASE) ? countedAt[k] : cut || BASE) : cut; if (!t && !moved[k].some(x => x[0] === '9999')) return l;
      const d = moved[k].reduce((n, x) => (x[0] > (t || '9998') ? n + x[1] : n), 0); delete moved[k];   // one line takes it
      return d ? Object.assign({}, l, { book: SC.round3((Number(l.book) || 0) - d) }) : l; });
    // Kim, 28 Dec 2026: "double counting, the app should take only the last count". One batch counted in two bins was added
    // twice. Only the last count is used when every count alone is about the whole stock of the batch or more, or, for a coil (kg), when
    // together they are more than the stock. Parts that add up to the stock (pipes in two bins, two coils) stay.
    (() => {
      const bare = v => String(v || '').trim().replace(/^0+(?=\d)/, '').toUpperCase(), when = r => r.date + ' ' + r.time;
      const stockOf = {}, line = {}, batch = {}, gone = new Set();
      STOCK.forEach(l => { const k = lineKey('', l.material, l.batch); stockOf[k] = (stockOf[k] || 0) + (Number(l.book) || 0); });
      all.forEach(r => { if (!inSel(CR.date, r.date) || !bare(r.batch) || bare(r.batch) === bare(r.material)) return;
        const k = lineKey(r.bin, r.material, r.batch); if (!line[k] || when(r) >= when(line[k])) line[k] = r; });
      Object.keys(line).forEach(k => { const r = line[k]; if (r.cnt > 0) { const b = lineKey('', r.material, r.batch); (batch[b] = batch[b] || []).push(r); } });
      Object.keys(batch).forEach(b => { const L = batch[b], sys = stockOf[b];
        if (L.length < 2 || !(sys > 0)) return;
        const whole = L.every(r => r.cnt >= sys * 0.9), coil = /^kg$/i.test(L[0].uom) && L.reduce((n, r) => n + r.cnt, 0) > sys * 1.01;
        if (!whole && !coil) return;
        const last = L.reduce((a, r) => (when(r) >= when(a) ? r : a));
        L.forEach(r => { if (r !== last) gone.add(lineKey(r.bin, r.material, r.batch)); }); });
      if (gone.size) all = all.filter(r => !(inSel(CR.date, r.date) && gone.has(lineKey(r.bin, r.material, r.batch))));
    })();
    const done = new Set(all.filter(r => inSel(CR.date, r.date)).map(r => lineKey(r.bin, r.material, r.batch)));
    const stockRow = l => { const p = PMX[String(l.material).toUpperCase()] || {};
      return { date: '', time: '', who: '', wh: whs[String(l.bin).toUpperCase()] || '—', whg: whg(l.bin), bin: l.bin, material: l.material, desc: l.desc, batch: l.batch, sloc: l.sloc || '—',
        uom: l.uom, g1: p.group1 || '—', g2: p.group2 || '—', g3: crGroup(p, l.material, l.desc), cnt: null, diff: null, sys: Number(l.book), res: 'todo' }; };
    // Kim, 29 Dec 2026: "user count as lumpsum and input one row in total, but the app show not counted for other same sku".
    // A SKU of a bin with several batches is one total when a count has no batch (the material code), or when a piece
    // count is more than the batches it was typed on hold. All its batches are then one row, batch "ALL".
    const num0 = v => String(v == null ? '' : v).trim().replace(/^0+(?=\d)/, '').toUpperCase(), sku = (bin, mat) => (bin + '|' + num0(mat)).toUpperCase();
    const total = new Set(), totMat = new Set();
    (() => {
      const have = {}, last = {}, got = {};
      STOCK.forEach(l => { if (!Number(l.book)) return; const k = sku(l.bin, l.material), m = have[k] || (have[k] = {}), b = num0(l.batch); m[b] = (m[b] || 0) + Number(l.book); });
      all.forEach(r => { if (!inSel(CR.date, r.date) || r.cnt == null) return; const k = lineKey(r.bin, r.material, r.batch), o = last[k]; if (!o || r.date + r.time >= o.date + o.time) last[k] = r; });
      Object.keys(last).forEach(k => { const r = last[k], j = sku(r.bin, r.material); (got[j] = got[j] || []).push(r); });
      Object.keys(got).forEach(k => { const m = have[k], L = got[k]; if (!m || Object.keys(m).length < 2) return;
        const seen = new Set(L.map(r => num0(r.batch)));
        if (Object.keys(m).every(b => seen.has(b))) return;
        const noBatch = L.some(r => !(num0(r.batch) in m) && (!num0(r.batch) || num0(r.batch) === num0(r.material)));
        const sum = L.reduce((n, r) => n + r.cnt, 0), own = Array.from(seen).reduce((n, b) => n + (m[b] || 0), 0);
        if (noBatch || (!/^kg$/i.test(L[0].uom) && sum > own + 0.001)) { total.add(k); totMat.add(num0(L[0].material)); } });
    })();
    const lineOf = x => lineKey(x.bin, x.material, total.has(sku(x.bin, x.material)) ? 'ALL' : x.batch);
    const open = STOCK.filter(l => Number(l.book) && !total.has(sku(l.bin, l.material)) && !done.has(lineKey(l.bin, l.material, l.batch))).map(stockRow);
    // Kim, 27 Dec 2026: "i compare by whatever, the total qty in ewm should be listed": the Warehouse and SLoc filters pick
    // the STOCK in every view. A count belongs to the stock line in its bin; found elsewhere, to where that batch is in stock.
    const lot = x => lineKey('', x.material, x.batch), at = {}, home = {};
    STOCK.forEach(l => { if (!Number(l.book)) return;
      const x = { wh: whs[String(l.bin).toUpperCase()] || '—', whg: whg(l.bin), sloc: l.sloc || '—' }, k = lineKey(l.bin, l.material, l.batch), j = lot(l);
      (at[k] = at[k] || []).push(x); (home[j] = home[j] || []).push(x); if (total.has(sku(l.bin, l.material))) (at[lineOf(l)] = at[lineOf(l)] || []).push(x); });
    const places = r => { if (r.res === 'todo') return [r]; const h = at[lineKey(r.bin, r.material, r.batch)]; if (h) return h;
      const l = home[lot(r)] || home[lot(sapLot(r))]; if (!l) return [r]; const same = l.filter(x => x.wh === r.wh); return same.length ? same : l; };
    // A batch counted as the material code (no batch label) goes to the batch SAP has for that material, e.g. CHINA.
    const code = v => String(v || '').trim().replace(/^0+(?=\d)/, '').toUpperCase(), lots = new Set(), main = {};
    STOCK.forEach(l => { if (!Number(l.book)) return; lots.add(lot(l)); const m = code(l.material); if (!main[m] || Number(l.book) > Number(main[m].book)) main[m] = l; });
    const sapLot = r => { const l = main[code(r.material)], b = code(r.batch); return lots.has(lot(r)) || !l || (b && b !== code(r.material)) ? r : Object.assign({}, r, { batch: l.batch }); };
    // Kim, 27 Dec 2026: "keep the counted qty in the same rows of sap even it's not the same bin, ... Physical Bin next to Bin".
    // One row per stock line: the counts of its batch go on it, wherever they were made. A batch not in stock has no Bin.
    const bySap = () => {
      const last = {}, line = {}, batches = {}, out = [], away = [];
      all.forEach(r => { if (!inSel(CR.date, r.date)) return; const k = lineKey(r.bin, r.material, r.batch), o = last[k]; if (!o || r.date + r.time >= o.date + o.time) last[k] = r; });
      STOCK.forEach(l => { if (!Number(l.book)) return; const k = lineOf(l);
        let r = line[k];
        if (r) { r.sys = SC.round3(r.sys + Number(l.book)); if (!r.total) return;
          r.lots.push(l.batch); r.nb = new Set(r.lots).size; if (l.sloc && r.sloc.split(', ').indexOf(l.sloc) < 0) r.sloc += ', ' + l.sloc; }
        else { r = line[k] = Object.assign(stockRow(l), { src: [] }); if (total.has(sku(l.bin, l.material))) Object.assign(r, { total: true, batch: 'ALL', lots: [l.batch], nb: 1 }); out.push(r); }
        (batches[lot(l)] = batches[lot(l)] || []).push(r); });
      Object.keys(last).forEach(k => { const j = lineOf(last[k]); if (line[j]) line[j].src.push(last[k]); else away.push(last[k]); });
      away.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).forEach(c => {
        const L = batches[lot(sapLot(c))];
        // Not in the stock list at all: System is 0 (the qty it had when counted is not added again, so totals stay = SAP).
        if (!L) return out.push(Object.assign({}, c, { bin: '—', phys: c.bin, src: [c], sys: 0, diff: c.cnt, res: c.cnt == null ? 'na' : c.cnt === 0 ? 'match' : 'over' }));
        const free = L.filter(x => !x.src.length);   // the batch is in several SAP bins: same qty first, then same warehouse
        (free.find(x => x.sys === c.cnt) || free.find(x => x.wh === c.wh) || free[0] || L[0]).src.push(c);
      });
      return out.map(r => { if (r.bin === '—' || !r.src.length) return r;
        const x = r.src.reduce((a, b) => (b.date + b.time >= a.date + a.time ? b : a));
        const cnt = r.src.some(c => c.cnt != null) ? SC.round3(r.src.reduce((n, c) => n + (c.cnt || 0), 0)) : null;
        const diff = cnt == null || !r.src.every(c => c.cnt != null) ? null : SC.round3(cnt - r.sys);
        return Object.assign(r, { date: x.date, time: x.time, who: x.who, phys: Array.from(new Set(r.src.map(c => c.bin))).join(', '), cnt: cnt, diff: diff,
          res: diff == null ? 'na' : diff === 0 ? 'match' : diff < 0 ? 'short' : 'over' }); });
    };
    const P = { date: r => r.res === 'todo' || inSel(CR.date, r.date), who: r => (r.src && r.src.length ? r.src.some(c => inSel(CR.who, c.who)) : inSel(CR.who, r.who)),
      whg: r => !asArr(CR.whg).length || places(r).some(x => inSel(CR.whg, x.whg)),
      wh: r => !asArr(CR.wh).length || places(r).some(x => inSel(CR.wh, x.wh)),
      sloc: r => !asArr(CR.sloc).length || places(r).some(x => inSel(CR.sloc, x.sloc)), g1: r => inSel(CR.g1, r.g1),
      g2: r => inSel(CR.g2, r.g2), g3: r => inSel(CR.g3, r.g3), res: r => inSel(CR.res, r.res), q: r => hit(CR.q, [r.bin, r.phys || '', r.material, r.desc, r.batch].concat(r.lots || [])) };
    const pass = r => Object.keys(P).every(k => P[k](r));
    const rows = all.filter(pass), todo = open.filter(pass), isDone = r => r.res !== 'todo';
    const opt = linked(all.concat(open), P), list = k => withSel(opt(k, r => (k === 'whg' || k === 'wh' || k === 'sloc' ? places(r).map(x => x[k]) : r[k])), CR[k]).map(v => [v, v]);
    const resName = v => { const x = CR_RES.find(a => a[0] === v); return x ? T(x[1], x[2]) : v; };
    const FILTERS = [['date', T('ថ្ងៃរាប់', 'Count date'), withSel(new Set(dates), CR.date).reverse().map(v => [v, v])], ['who', T('អ្នករាប់', 'Counter'), list('who')], ['whg', 'WH Group', list('whg')], ['wh', T('ឃ្លាំង', 'Warehouse'), list('wh')], ['sloc', 'SLoc', list('sloc')],
      ['g3', T('ក្រុមផលិតផល', 'Product group'), list('g3')], ['g1', T('ក្រុម L1', 'Group L1'), list('g1')], ['g2', T('ក្រុម L2', 'Group L2'), list('g2')], ['res', T('លទ្ធផល', 'Result'), CR_RES.map(a => [a[0], T(a[1], a[2])])]];
    const bins = L => new Set([].concat(...L.map(r => (r.src && r.src.length ? r.src.map(c => c.bin) : [r.bin])))).size, of = (L, k) => L.filter(r => r.res === k).length;
    const goBin = r => (r.src && r.src.length ? r.src[0].bin : r.bin);   // a row opens the bin it was counted in
    const signed = v => (v == null ? '' : `<span class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${v > 0 ? '+' : ''}${fmtQty(v)}</span>`);
    const sortVal = v => (v == null ? '' : v);
    const tint = (d, ok) => (ok ? ' cr-conf' : d < 0 ? ' cr-short' : d > 0 ? ' cr-over' : '');   // Kim, 27 Dec 2026: "highlight row color"
    const bySort = (L, keys) => { const s = CR.sort; if (!s || !keys[s.i]) return L; const k = keys[s.i];
      return L.slice().sort((a, b) => { const x = sortVal(a[k]), y = sortVal(b[k]); return s.d * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })); }); };
    const th = (label, i, cls) => `<th data-nosort data-crs="${i}" class="${cls || ''}" style="cursor:pointer">${label}${CR.sort && CR.sort.i === i ? (CR.sort.d > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    // Kim, 27 Dec 2026: by material (+ batch) "why we compare by bin?": System = the stock list's total over ALL bins,
    // so a coil found in another bin is not a difference. Counted = the counted lines.
    // Bin + material (Kim, 27 Dec 2026) compares inside the bin, over all its batches.
    const bare = v => String(v == null ? '' : v).toUpperCase().replace(/^0+(?=\d)/, '');
    let AL = null;
    const links = () => Object.keys((CR.rem && CR.rem.map) || {}).filter(id => CR.rem.map[id].k === 'link').map(id => { const at = id.lastIndexOf('#'), p = id.slice(0, at).split('|');
      return { material: p[0], from: p[1], to: CR.rem.map[id].t, uom: id.slice(at + 1) }; });
    const alias = (material, batch, uom) => { if (!AL) { AL = {}; links().forEach(x => { AL[x.material + '|' + bare(x.from) + '|' + x.uom] = x.to; }); }
      let b = batch;
      for (let i = 0; i < 5; i++) { const t = AL[String(material).toUpperCase() + '|' + bare(b) + '|' + String(uom).toUpperCase()]; if (!t) break; b = t; }
      return b; };
    const lotKey = (x, lv = CR.lv) => [lv === 'bm' ? String(x.bin).toUpperCase() : '', String(x.material).toUpperCase(), lv === 'mb' && !totMat.has(num0(x.material)) ? bare(alias(x.material, x.batch, x.uom)) : '', String(x.uom).toUpperCase()].join('|');
    let used = [];
    // pass = another choice of filters, used to read the confirmations of the other views.
    const noRes = F => r => Object.keys(F).every(k => k === 'res' || F[k](r));
    const totals = (lv = CR.lv, pass) => { const g = {}, book = {}, locs = {}, grps = {}, lotsOf = {}, F = pass ? pass.F : P, sel = pass ? pass.sel : CR, td = pass ? pass.td : todo;
      STOCK.forEach(l => { const p = PMX[String(l.material).toUpperCase()] || {};
        if (!inSel(sel.whg, whg(l.bin)) || !inSel(sel.wh, whs[String(l.bin).toUpperCase()] || '—') || !inSel(sel.sloc, l.sloc || '—') || !inSel(sel.g1, p.group1 || '—') || !inSel(sel.g2, p.group2 || '—') || !inSel(sel.g3, crGroup(p, l.material, l.desc))) return;
        const k = lotKey(l, lv); book[k] = (book[k] || 0) + (Number(l.book) || 0); if (Number(l.book)) (lotsOf[k] = lotsOf[k] || new Set()).add(l.batch); if (Number(l.book) && l.sloc) (locs[k] = locs[k] || new Set()).add(String(l.sloc));
        if (Number(l.book) && whg(l.bin) !== '—') (grps[k] = grps[k] || new Set()).add(whg(l.bin)); });
      const latest = {};
      const u = all.filter(noRes(F)); if (!pass) used = u;
      if (lv === 'bm') {   // by SAP's bin: a coil counted elsewhere stays on its own bin
        bySap().filter(noRes(F)).forEach(r => { const k = lotKey(r.bin === '—' ? { bin: '—' + r.phys, material: r.material, batch: r.batch, uom: r.uom } : r, lv); (g[k] = g[k] || []).push(r); });
      } else {
        u.forEach(r => { const k = lineKey(r.bin, r.material, r.batch), o = latest[k]; if (!o || r.date + r.time >= o.date + o.time) latest[k] = r; });
        Object.keys(latest).forEach(x => { const r = latest[x], k = lotKey(sapLot(r), lv); (g[k] = g[k] || []).push(r); });
        td.forEach(r => { const k = lotKey(r, lv); if (!g[k]) (g[k] = g[k] || []).push(r); else if (!isDone(g[k][0])) g[k].push(r); });
      }
      return Object.keys(g).map(k => { const a = g[k], did = a.filter(isDone), full = did.length && did.every(r => r.cnt != null);   // counted in another unit: no difference
        const cnt = a.some(r => r.cnt != null) ? SC.round3(a.reduce((s, r) => s + (r.cnt || 0), 0)) : null, sys = SC.round3(book[k] || 0);
        const src = [].concat(...did.map(r => r.src || []));
        return { wh: a[0].wh, whg: Array.from(grps[k] || new Set(a.map(r => r.whg).filter(v => v && v !== '—'))).sort().join(', ') || '—', sloc: Array.from(locs[k] || new Set(a.map(r => r.sloc).filter(v => v && v !== '—'))).sort().join(', '), bin: a[0].bin, phys: Array.from(new Set(src.map(c => c.bin))).join(', '), src: src, a: a, material: a[0].material, desc: a[0].desc, g1: a[0].g1, g2: a[0].g2, g3: a[0].g3, batch: lv === 'mb' ? (totMat.has(num0(a[0].material)) ? 'ALL' : alias(a[0].material, sapLot(a[0]).batch, a[0].uom)) : sapLot(a[0]).batch, uom: a[0].uom, batches: totMat.has(num0(a[0].material)) && lotsOf[k] ? lotsOf[k].size : new Set(a.map(r => r.batch)).size, bins: bins(did),
          sys: sys, cnt: cnt, diff: full ? SC.round3(cnt - sys) : null, res: did.length ? '' : 'todo' }; })
        .map(x => Object.assign(x, { res: x.res || (x.diff == null ? 'na' : x.diff === 0 ? 'match' : x.diff < 0 ? 'short' : 'over') })).filter(x => pass || inSel(CR.res, x.res)); };
    // Kim, 27 Dec 2026: "add edit for me". Admin / Supervisor / Reviewer type the right qty; it is saved as a new count
    // of that line (the latest count replaces the old one, both stay in the Counts tab), so the server needs no change.
    const canEd = DEMO || !!(S.user && (S.user.admin || S.user.supervisor || S.user.cmtOk));
    // Kim, 28 Dec 2026: "grey out and not able to change it, except admin".
    const isAdmin = DEMO || !!(S.user && S.user.admin), locked = r => !!r.conf && !isAdmin;
    const lk = r => (locked(r) ? ` disabled title="${T('បានបញ្ជាក់ហើយ៖ មានតែអ្នកគ្រប់គ្រងទេដែលអាចកែ', 'Confirmed: only an admin can change it')}"` : '');
    const edTh = canEd ? '<th data-nosort></th>' : '';
    const edTd = (i, r) => (canEd ? `<td class="num"><button type="button" class="cred" data-cred="${i}"${lk(r)} aria-label="${T('កែ', 'Edit')}" title="${T('កែ', 'Edit')}">✏️</button></td>` : '');
    // The line(s) behind a row: the counts where they were made, or the stock line itself when not counted.
    const edOf = r => (!r.src || !r.src.length ? [r] : r.src.length === 1 ? [Object.assign({}, r.src[0], { sys: r.sys })] : r.src);
    const edLines = g => (g.a ? [].concat(...g.a.map(edOf)) : edOf(g)).slice().sort((a, b) => String(a.batch).localeCompare(String(b.batch), undefined, { numeric: true }));
    if (CR.rem && !document.querySelector('#view [data-crtab]')) CR.rem.at = 0;   // opening the report reads them again
    remLoad(((asArr(CR.date).map(isoDay).sort().pop() || dates.map(isoDay).sort().pop() || dAgo(0)).slice(0, 7)) + '-01');
    if (CR.selLv !== CR.lv) { CR.sel.clear(); CR.selLv = CR.lv; }
    // A confirmation holds only while the counted and system qty are the ones that were confirmed.
    const near = (a, b) => (a === '' || a == null ? b == null || b === '' : b != null && b !== '' && Math.abs(Number(a) - Number(b)) < 0.01);
    const byMat = {};
    Object.keys(CR.rem.map).forEach(id => { const v = CR.rem.map[id], at = id.lastIndexOf('#'), key = id.slice(0, at), p = key.split('|'), t = unauto(v.t);
      if (t && v.k !== 'link') (byMat[p[0]] = byMat[p[0]] || []).push({ id: id, batch: p[1] || '', bin: p[2] || '', uom: id.slice(at + 1), cut: key.length >= 40, t: t, at: v.at || '' }); });
    // Same material, and no clash of batch or bin (blank = the view added them up). Gives the newest one typed in another view.
    const others = (r, own, lv = CR.lv) => { const p = remKey(lv, r).split('|'), uom = String(r.uom || '').toUpperCase().slice(0, 10);
      const fit = (a, b, cut) => !a || !b || a === b || (cut && b.startsWith(a));
      return (byMat[p[0]] || []).filter(x => x.id !== own && x.uom === uom && fit(x.batch, p[1], x.cut) && fit(x.bin, p[2], x.cut)).reduce((a, x) => (!a || x.at > a.at ? x : a), null); };
    const rid = (r, lv = CR.lv) => remId(remKey(lv, r), r.uom);
    // Kim, 28 Dec 2026: "these 4 comparison sync together once the user confirmed?". A confirmation covers the stock lines
    // under its row (bin + material + batch), and a row of any view is confirmed once all its lines are covered.
    const held = (r, lv) => { const m = CR.rem.map[rid(r, lv)]; return m && m.k && (near(m.c, r.cnt) || (m.k === 'short' && (m.c == null || m.c === '') && r.cnt === 0)) && near(m.s, r.sys) ? m.k : ''; };
    const lineSet = (lv, r) => [lv === 'bin' || lv === 'bm' ? String(r.bin === '—' ? '—' + r.phys : r.bin).toUpperCase() : '', String(r.material).toUpperCase(),
      lv === 'mb' ? (totMat.has(num0(r.material)) ? '' : bare(alias(r.material, sapLot(r).batch, r.uom))) : lv === 'bin' ? bare(sapLot(r).batch) : '', String(r.uom).toUpperCase()].join('|');
    const under = (kids, lv, r) => (kids && kids[lineSet(lv, lv === 'bm' && r.a ? r.a[0] : r)]) || [];
    let SY = null;
    const sync = () => { if (SY) return SY;
      const Y = { direct: [], covered: new Set(), atom: {}, kids: {} };
      if (!Object.keys(CR.rem.map).some(id => CR.rem.map[id].k)) return (SY = Y);
      // A search or a filter changes a total, so both the filtered and the whole-stock confirmations are read.
      const cur = { F: P, sel: CR, td: open.filter(noRes(P)) };
      const narrow = CR.q || ['who', 'whg', 'wh', 'sloc', 'g1', 'g2', 'g3'].some(k => asArr(CR[k]).length);
      (narrow ? [cur, { F: { date: P.date }, sel: {}, td: open }] : [cur]).forEach(pass => {
        const atoms = bySap().filter(noRes(pass.F));
        atoms.forEach(a => { const k = lineSet('bin', a); if (!Y.atom[k]) Y.atom[k] = a; });
        ['bin', 'bm', 'mb', 'mat'].forEach(lv => { const kids = {};
          atoms.forEach(a => { const k = lineSet(lv, a); (kids[k] = kids[k] || []).push(lineSet('bin', a)); });
          if (pass === cur) Y.kids[lv] = kids;
          (lv === 'bin' ? atoms : totals(lv, pass)).forEach(r => { if (!held(r, lv)) return;
            const u = under(kids, lv, r); u.forEach(x => Y.covered.add(x)); Y.direct.push({ lv: lv, r: r, under: u }); });
        });
      });
      return (SY = Y); };
    const kindOf = r => (r.res === 'over' ? 'over' : r.res === 'short' || (r.res === 'todo' && Number(r.sys) > 0) ? 'short' : 'match');
    const tag = (L, lv = CR.lv) => { L.forEach(r => { const m = CR.rem.map[rid(r, lv)];
      r.conf = held(r, lv);
      let via = false;   // confirmed in another view
      if (!r.conf) { const Y = sync(), u = under(Y.kids[lv], lv, r); if (u.length && u.every(x => Y.covered.has(x))) { r.conf = kindOf(r); via = true; } }
      r.ok = r.conf === 'match';
      r.note = !m ? '' : r.conf && !via ? m.t : unauto(m.t);   // the automatic text goes when the confirmation lapses
      // Kim, 27 Dec 2026: "keep only the latest remark". The row's own remark or confirmation, or a newer one from another view.
      const o = others(r, rid(r, lv), lv), newer = !!o && (!(r.note || (r.conf && !via)) || o.at > ((m && m.at) || ''));
      r.more = newer ? o.t : ''; if (newer) r.note = '';
      if (via) r.note = [autoText(r, r.conf), r.note].filter(Boolean).join(' · ');
      r.status = r.conf ? '✓ ' + T('បានបញ្ជាក់', 'Confirmed') + (r.conf === 'over' ? ' ' + T('លើស', 'Over') : r.conf === 'short' ? ' ' + T('ខ្វះ', 'Short') : '') : ''; r.remark = r.more || r.note; }); return L; };
    const item = (r, t, k, lv = CR.lv) => ({ id: rid(r, lv), material: remKey(lv, r), uom: r.uom, desc: r.desc, cnt: r.cnt, sys: r.sys, val: { t: t, k: k } });
    const own = canEd ? crOwn() : [];
    const rmTd = (r, i) => (canEd ? `<td class="crrm"><select data-crrm="${i}"${lk(r)} aria-label="${T('កំណត់សម្គាល់', 'Remark')}"><option value="">—</option><option value="__other">✎ ${T('វាយថ្មី…', 'Type new…')}</option>${crOpts(r.note, own)}</select>${r.more ? `<div class="crmore">${esc(r.more)}</div>` : ''}</td>` : `<td class="crrm">${esc(r.remark)}</td>`);
    const stTd = r => `<td class="crst">${r.status ? `<span class="crok ${r.conf}">${esc(r.status)}</span>` : '—'}</td>`;
    const ckTh = canEd ? `<th data-nosort class="crck"><input type="checkbox" data-crall aria-label="${T('ជ្រើសទាំងអស់', 'Select all')}"></th>` : '';
    const ckTd = (r, i) => (canEd ? `<td class="crck${r.conf ? ' done' : ''}"><input type="checkbox" data-crck="${i}"${lk(r)}${CR.sel.has(rid(r)) ? ' checked' : ''}></td>` : ''), ck = canEd ? 1 : 0;
    const adminTab = ['rec', 'side', 'up'].indexOf(CR.tab) >= 0;
    if (adminTab && !isAdmin) CR.tab = 'list';
    let extra = null;
    let graded = rows, shown = CR.tab === 'list' ? rows.concat(todo) : rows;   // what the tiles count and Excel gets: the rows of the chosen view
    // Kim, 27 Dec 2026: "add filter remark". A row's remark is known only after the view adds its lines up, so it is picked here.
    const byRemark = L => { const keysOf = r => { const a = (r.conf ? [r.ok ? '__ok' : '__' + r.conf] : []).concat(unauto(r.more || r.note) || []); return a.length ? a : ['__none']; };
      const name = v => { if (v === '__ok') return '✓ ' + T('បានបញ្ជាក់', 'Confirmed'); if (v === '__over') return '✓ ' + T('បានបញ្ជាក់ថាលើស', 'Confirmed Over'); if (v === '__short') return '✓ ' + T('បានបញ្ជាក់ថាខ្វះ', 'Confirmed Short'); if (v === '__none') return T('គ្មានកំណត់សម្គាល់', 'No remark');
        const x = CR_WHY.find(a => a[0] === v); return x ? T(x[1], x[0]) : v; };
      const opts = withSel(new Set([].concat(...L.map(keysOf))), CR.rmk).map(v => [v, name(v)]);
      FILTERS.push(['rmk', T('កំណត់សម្គាល់', 'Remark'), opts]);
      return asArr(CR.rmk).length ? L.filter(r => keysOf(r).some(k => inSel(CR.rmk, k))) : L; };
    const byLq = (L, lv = CR.lv) => { const idx = {};
      L.forEach(r => { const v = r.batch !== 'ALL' ? lv : lv === 'bin' ? 'bm' : lv === 'mb' ? 'mat' : lv;   // a total row: last Q of all its batches
        const by = idx[v] || (idx[v] = lqIndex(v)), k = lqKey(v, r.material, r.batch, r.bin === '—' ? r.phys : r.bin, r.uom), o = by[k];
        r.lqk = k; r.lq = o ? o.d : null; r.lqw = o ? Array.from(o.why).join(' · ') : '';
        r.lqs = !o ? 'none' : r.diff == null ? 'todo' : Math.abs(r.diff - o.d) < 0.01 ? 'same' : 'diff'; });
      return L; };   // Kim, 29 Dec 2026: no "Against last Q" filter box
    const lqTd = r => `<td class="num crlq"${r.lqw ? ` title="${esc(r.lqw)}"` : ''}>${r.lq == null ? '—' : signed(r.lq) + (r.lqs === 'same' ? ` <span class="crsame">${T('ដដែល', 'Same')}</span>` : '')}</td>`;
    // Column filters of the list: each view keeps its own. A column offers the values left by the other columns.
    const when = r => (!isDone(r) ? '—' : CR.date.length === 1 ? r.time : dm(r.date) + ' ' + r.time);
    const notYet = `<span class="muted">${T('មិនទាន់រាប់', 'Not counted')}</span>`;
    const cell = (r, k) => { if (k === 'time') return when(r);
      const v = r[k]; return v == null || v === '' ? '—' : typeof v === 'number' ? fmtQty(v) : String(v); };
    const picked = k => CR.col[CR.lv + ':' + k];
    const colPass = (r, keys, skip) => keys.every(k => k === skip || !picked(k) || picked(k).has(cell(r, k)));
    const fth = (label, i, cls, k) => th(label, i, cls).replace('</th>', `<button type="button" class="crf${picked(k) ? ' on' : ''}" data-crf="${i}" aria-label="${T('តម្រង', 'Filter')}">▾</button></th>`);
    const offer = (full, keys) => { countrep.col = i => { const k = keys[i], seen = new Map();
      full.forEach(r => { if (colPass(r, keys, k)) seen.set(cell(r, k), r[k]); });
      const values = Array.from(seen.keys()).sort((a, b) => { const x = seen.get(a), y = seen.get(b);
        return typeof x === 'number' && typeof y === 'number' ? x - y : a.localeCompare(b, undefined, { numeric: true }); });
      return { id: CR.lv + ':' + k, values: values }; }; };
    // Kim, 27 Dec 2026: "add sum row": every filtered row, one line per unit. Then "i expect the total in A131 = 1,040,122.20":
    // System adds every listed line, counted or not, and Diff = Counted - System, so it matches EWM in every view.
    const totParts = R => {
      const left = R.filter(r => r.res === 'todo'), done = R.length - left.length, sys = {}, cnt = {}, diff = {}, not = {};
      const add = (o, r, v) => { const k = String(r.uom || '').toUpperCase(); if (v != null) o[k] = (o[k] || 0) + Number(v); };
      R.forEach(r => { add(sys, r, r.sys); add(cnt, r, r.cnt); });
      left.forEach(r => add(not, r, r.sys));
      Object.keys(Object.assign({}, sys, cnt)).forEach(k => { diff[k] = (cnt[k] || 0) - (sys[k] || 0); });
      const sum = (o, sign, gap) => Object.keys(o).sort().map(k => { const v = SC.round3(o[k]); return `${sign && v > 0 ? '+' : ''}${fmtQty(v)} ${esc(k)}`; }).join(gap || '<br>');
      const lq = {}, got = new Set();
      R.forEach(r => { if (r.lq != null && !got.has(r.lqk)) { got.add(r.lqk); add(lq, r, r.lq); } });
      return { label: `${T('សរុប', 'Total')} · ${R.length}<br><small class="muted" style="white-space:normal">${T('រាប់បាន', 'Counted')} · ${done}${left.length ? ` · ${T('មិនទាន់រាប់', 'Not counted')} · ${left.length}: ${sum(not, false, ', ')}` : ''}</small>`,
        cells: `<th class="num">${sum(sys)}</th><th class="num">${sum(lq, true)}</th><th class="num">${sum(cnt)}</th><th class="num">${done ? sum(diff, true) : ''}</th>` }; };
    const lvChips = `<p>${[['bin', 'ទីតាំង + សម្ភារៈ + Batch', 'Bin + material + batch'], ['bm', 'ទីតាំង + សម្ភារៈ', 'Bin + material'], ['mb', 'សម្ភារៈ + Batch', 'Material + batch'], ['mat', 'សម្ភារៈ', 'Material']]
      .map(b => `<button type="button" class="chip${CR.lv === b[0] ? ' on' : ''}" data-crlv="${b[0]}">${T(b[1], b[2])}</button>`).join(' ')}${canEd ? ' <button type="button" class="chip crgo" id="crOk"></button> <button type="button" class="chip crgo over" id="crOver"></button> <button type="button" class="chip crgo short" id="crShort"></button> <button type="button" class="chip crgo zero" id="crZero"></button>' : ''}</p>`;
    let body, more = null, cols = null;
    const again = !document.querySelector('#view [data-crtab]') && CR.pos;   // back from a bin opened here
    if (again) { CR.keep = again.shown; crGo(again); CR.pos = null; }
    const first = CR.keep || 300; CR.keep = 0;
    // Kim, 27 Dec 2026: "add Column setting button to hide or show column". Saved on this device; Material always shows.
    // Hidden by CSS, so sort, filters and rows added on scroll keep working. span = columns under the Total label.
    const off = crHidden();
    const colCss = (keys, heads, span) => { cols = { keys: keys, heads: heads, span: span };
      const sel = keys.map((k, i) => (off.has(k) ? ['thead tr', 'tbody tr.go'].map(t => `#view table.crtab ${t}>:nth-child(${ck + i + 1})`).join(',') : '')).filter(Boolean);
      return sel.length ? `<style>${sel.join(',')}{display:none}</style>` : ''; };
    if (CR.tab === 'list' && CR.lv !== 'bin') {
      const mb = CR.lv === 'mb', bm = CR.lv === 'bm';
      const keys = bm ? ['whg', 'wh', 'bin', 'phys', 'sloc', 'material', 'desc', 'g3', 'g1', 'g2', 'batches', 'sys', 'lq', 'cnt', 'diff', 'status', 'remark'] : ['whg', 'sloc', 'material', 'desc', 'g3', 'g1', 'g2', mb ? 'batch' : 'batches', 'bins', 'sys', 'lq', 'cnt', 'diff', 'status', 'remark'];
      const by = (a, b, k) => String(a[k]).localeCompare(String(b[k]), undefined, { numeric: true });
      const sums = byLq(byRemark(tag(totals())));
      const full = CR.sort ? bySort(sums, keys) : sums.sort(bm ? (a, b) => (a.res === 'todo') - (b.res === 'todo') || by(a, b, 'bin') || by(a, b, 'material') : (a, b) => by(a, b, 'material') || by(a, b, 'batch'));
      const L = full.filter(r => colPass(r, keys));
      offer(full, keys);
      graded = L; countrep.pdfRows = L;
      const spot = CR.lv !== 'bm';
      if (spot) { const got = new Set(used.map(r => lot(sapLot(r)))); shown = used.concat(todo.filter(r => !got.has(lot(r)))); }
      if (bm) shown = [].concat(...L.map(g => g.a));
      else { const left = new Set(L.map(r => lotKey(r))); shown = shown.filter(r => left.has(lotKey(sapLot(r)))); }
      const names = { whg: 'WH Group', wh: T('ឃ្លាំង', 'Warehouse'), bin: T('ទីតាំង', 'Bin'), phys: T('ទីតាំងជាក់ស្តែង', 'Physical Bin'), material: T('សម្ភារៈ', 'Material'), desc: T('ការពិពណ៌នា', 'Description'), batch: 'Batch', batches: T('ចំនួន Batch', 'Batches'),
        bins: T('ទីតាំង', 'Bins'), sys: T('ប្រព័ន្ធ', 'System'), cnt: T('រាប់បាន', 'Counted'), diff: T('ខុសគ្នា', 'Diff'), status: T('ស្ថានភាព', 'Status'), remark: T('កំណត់សម្គាល់', 'Remark'), sloc: 'SLoc',
        g3: T('ក្រុមផលិតផល', 'Product group'), g1: T('ក្រុម L1', 'Group L1'), g2: T('ក្រុម L2', 'Group L2'), lq: T('ខុសត្រីមាសមុន', 'Last Q Variance') };
      const heads = keys.map(k => names[k]), isNum = k => ['batches', 'bins', 'sys', 'lq', 'cnt', 'diff'].indexOf(k) >= 0;
      const tr = (r, i) => `<tr class="go${tint(r.diff, r.ok)}" ${bm ? `data-crbin="${esc(goBin(r))}"` : `data-crmat="${esc(r.material)}"`}>${ckTd(r, i)}${bm ? `<td>${esc(r.whg)}</td><td>${esc(r.wh)}</td><td>${esc(r.bin)}</td><td><div class="crphys">${esc(r.phys || '—')}</div></td>` : `<td><div class="crsl">${esc(r.whg)}</div></td>`}<td><div class="crsl">${esc(r.sloc || '—')}</div></td><td>${esc(r.material)}</td><td>${esc(r.desc)}</td><td>${esc(r.g3)}</td><td>${esc(r.g1)}</td><td>${esc(r.g2)}</td><td${mb ? '' : ' class="num"'}>${esc(mb ? r.batch : r.batches)}</td>${bm ? '' : `<td class="num">${r.res === 'todo' ? '—' : r.bins}</td>`}
          <td class="num">${r.sys == null ? '—' : fmtQty(r.sys) + ' ' + esc(r.uom)}</td>${lqTd(r)}<td class="num">${r.res === 'todo' ? notYet : r.cnt == null ? '—' : fmtQty(r.cnt) + ' ' + esc(r.uom)}</td><td class="num"><b>${signed(r.diff)}</b></td>${stTd(r)}${rmTd(r, i)}${bm ? edTd(i, r) : ''}</tr>`;
      more = { L: L, tr: tr };
      body = `${lvChips}
        <section class="screp">${colCss(keys, heads, 10 * bm + 8 * !bm)}<table class="rep crtab" data-nosort data-nocols><thead><tr>${ckTh}${heads.map((h, i) => fth(h, i, isNum(keys[i]) ? 'num' : '', keys[i])).join('')}${bm ? edTh : ''}</tr></thead><tbody>
        ${L.slice(0, first).map(tr).join('')
          || `<tr><td colspan="${keys.length + ck}" class="muted">${T('គ្មានការរាប់', 'No counted lines')}</td></tr>`}</tbody>
        ${L.length ? `<tfoot><tr class="gtot"><th colspan="${(bm ? 10 : 8) + ck}">${totParts(L).label}</th><th class="num">${bm ? '' : bins(shown.filter(isDone))}</th>${totParts(L).cells}<th></th><th></th>${bm && canEd ? '<th></th>' : ''}</tr></tfoot>` : ''}</table></section>
        <p class="muted">${bm ? T('ប្រព័ន្ធ = ស្តុកសម្ភារៈនេះក្នុងទីតាំង គ្រប់ Batch។ ចុចជួរ ដើម្បីបើកទីតាំង។', 'System = this material in this bin, all batches. Tap a row to open the bin.')
          : T('ប្រព័ន្ធ = ស្តុកសរុបគ្រប់ទីតាំង។ ទីតាំងមិនទាន់រាប់ បង្ហាញជាខ្វះ។ ចុចជួរ ដើម្បីមើលទីតាំង។', 'System = total stock in all bins, so bins not counted yet show as short. Tap a row to see its bins.')}</p>`;
      countrep.ed = L;
      const out = bm ? ['whg', 'wh', 'bin', 'phys', 'sloc', 'material', 'desc', 'g3', 'g1', 'g2', 'batches', 'uom', 'sys', 'lq', 'cnt', 'diff', 'status', 'remark', 'lqw'] : ['whg', 'sloc', 'material', 'desc', 'g3', 'g1', 'g2', mb ? 'batch' : 'batches', 'bins', 'uom', 'sys', 'lq', 'cnt', 'diff', 'status', 'remark', 'lqw'];
      countrep.csv = [out.map(k => (k === 'uom' ? 'UoM' : { whg: 'WH Group', wh: 'Warehouse', bin: 'Bin', phys: 'Physical Bin', material: 'Material', desc: 'Description', batch: 'Batch', batches: 'Batches', bins: 'Bins', sys: 'System', cnt: 'Counted', diff: 'Diff', status: 'Status', remark: 'Remark', sloc: 'SLoc', g3: 'Product group', g1: 'Group L1', g2: 'Group L2', lq: 'Last Q Variance', lqw: 'Last Q Reason' }[k]))]
        .concat(L.map(r => out.map(k => (r[k] == null ? '' : r[k]))));
    } else if (CR.tab === 'list') {
      const keys = ['time', 'who', 'whg', 'wh', 'bin', 'phys', 'sloc', 'material', 'desc', 'g3', 'g1', 'g2', 'batch', 'sys', 'lq', 'cnt', 'diff', 'status', 'remark'];
      const every = byLq(byRemark(tag(bySap().filter(pass))));
      const full = CR.sort ? bySort(every, keys) : every.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || String(a.bin).localeCompare(String(b.bin), undefined, { numeric: true }));
      const L = full.filter(r => colPass(r, keys));
      offer(full, keys);
      graded = L; shown = L; countrep.pdfRows = L;
      const heads = [T('ម៉ោង', 'Time'), T('អ្នករាប់', 'Counter'), 'WH Group', T('ឃ្លាំង', 'Warehouse'), T('ទីតាំង', 'Bin'), T('ទីតាំងជាក់ស្តែង', 'Physical Bin'), 'SLoc', T('សម្ភារៈ', 'Material'), T('ការពិពណ៌នា', 'Description'), T('ក្រុមផលិតផល', 'Product group'), T('ក្រុម L1', 'Group L1'), T('ក្រុម L2', 'Group L2'), 'Batch', T('ប្រព័ន្ធ', 'System'), T('ខុសត្រីមាសមុន', 'Last Q Variance'), T('រាប់បាន', 'Counted'), T('ខុសគ្នា', 'Diff'), T('ស្ថានភាព', 'Status'), T('កំណត់សម្គាល់', 'Remark')];
      const tr = (r, i) => `<tr class="go${tint(r.diff, r.ok)}" data-crbin="${esc(goBin(r))}">${ckTd(r, i)}<td>${esc(when(r))}</td><td>${esc(r.who || '—')}</td><td>${esc(r.whg)}</td><td>${esc(r.wh)}</td><td>${esc(r.bin)}</td><td><div class="crphys">${r.phys && r.phys !== r.bin ? '<b>' + esc(r.phys) + '</b>' : esc(r.phys || '—')}</div></td><td>${esc(r.sloc)}</td>
          <td>${esc(r.material)}</td><td>${esc(r.desc)}</td><td>${esc(r.g3)}</td><td>${esc(r.g1)}</td><td>${esc(r.g2)}</td><td>${esc(r.batch)}</td><td class="num">${r.sys == null ? '—' : fmtQty(r.sys) + ' ' + esc(r.uom)}</td>${lqTd(r)}<td class="num">${r.res === 'todo' ? notYet : r.cnt == null ? '—' : fmtQty(r.cnt)}</td><td class="num"><b>${signed(r.diff)}</b></td>${stTd(r)}${rmTd(r, i)}${edTd(i, r)}</tr>`;
      more = { L: L, tr: tr };
      body = `${lvChips}
        <section class="screp">${colCss(keys, heads, 13)}<table class="rep crtab" data-nosort data-nocols><thead><tr>${ckTh}${heads.map((h, i) => fth(h, i, ['sys', 'lq', 'cnt', 'diff'].indexOf(keys[i]) >= 0 ? 'num' : '', keys[i])).join('')}${edTh}</tr></thead><tbody>
        ${L.slice(0, first).map(tr).join('')
          || `<tr><td colspan="${keys.length + ck}" class="muted">${T('គ្មានការរាប់', 'No counted lines')}</td></tr>`}</tbody>
        ${L.length ? `<tfoot><tr class="gtot"><th colspan="${13 + ck}">${totParts(L).label}</th>${totParts(L).cells}<th></th><th></th>${canEd ? '<th></th>' : ''}</tr></tfoot>` : ''}</table></section>`;
      countrep.ed = L;
    } else if (CR.tab !== 'sum') {   // Kim, 28 Dec 2026: Reconcile, Side by side, Upload paper count (admin), drawn by recon.js
      const cur = { F: P, sel: CR, td: open.filter(noRes(P)) }, memo = {};
      const counted = () => { const out = {}, at = {};
        (S.stock || []).forEach(l => { if (!l.countDate || num(l.counted) == null) return; out[[l.bin, l.material, bare(l.batch), String(l.countDate).slice(0, 10)].join('|').toUpperCase()] = num(l.counted); });
        all.forEach(r => { const k = [r.bin, r.material, bare(r.batch), r.date].join('|').toUpperCase(); if (r.cnt != null && (!at[k] || r.time >= at[k])) { at[k] = r.time; out[k] = r.cnt; } });
        return out; };
      let thenBook = null;
      const ctx = { CR: CR, today: dAgo(0), latest: dates[0] || '', daysAgo: dAgo, mark: crMark, draw: countrep, download: download, xlsx: xlsxLib, counted: counted, links: links,
        rows: lv => memo[lv] || (memo[lv] = tag(totals(lv, cur), lv)),
        atoms: () => memo.atoms || (memo.atoms = bySap().filter(noRes(P))),
        notCounted: () => cur.td,
        bookThen: l => { if (!thenBook) { thenBook = {}; STOCK.forEach(x => { thenBook[lineKey(x.bin, x.material, x.batch)] = x.book; }); } const v = thenBook[lineKey(l.bin, l.material, l.batch)]; return v == null ? l.book : v; },
        autoText: autoText, unauto: unauto, item: item, remSave: items => remSave(items),
        unconfirmMat: m => remSave(unconfirm([m], [item(m, unauto(m.remark), '', 'mat')], 'mat')),
        link: (m, from, to) => { const key = (m.material + '|' + bare(from) + '|~').toUpperCase().slice(0, 40);
          remSave([{ id: remId(key, m.uom), material: key, uom: m.uom, desc: m.desc, cnt: null, sys: null, val: { t: to, k: to ? 'link' : '' } }]); },
        assign: bins => { if (!bins.length) return toast(T('គ្មានទីតាំង', 'No bin to assign.')); TK.sel = new Set(bins); tkAssignForm(); },
        reload: () => { CR.hist = null; CR.led = null; if (CR.rem) CR.rem.at = 0; countrep(); if (window.SC_REFRESH) window.SC_REFRESH(); } };
      extra = window.SC_RECON[CR.tab](ctx); body = extra.html; graded = shown = [];
    } else {
      const BY = { counter: ['who', T('អ្នករាប់', 'Counter'), r => r.wh + ' · ' + r.g2], wh: ['wh', T('ឃ្លាំង', 'Warehouse'), r => r.g1 + ' · ' + r.g2], group: ['g2', T('ក្រុម L2', 'Product group L2'), r => r.wh + ' · ' + r.who] };
      const by = BY[CR.by];
      const sum = (name, L) => { const n = L.length, m = of(L, 'match'), c = n - of(L, 'na');
        return { name: name, bins: bins(L), lines: n, match: m, short: of(L, 'short'), over: of(L, 'over'), acc: c ? Math.round(m / c * 100) : null, last: L.reduce((a, r) => (r.date + ' ' + r.time > a ? r.date + ' ' + r.time : a), '') }; };
      const group = (L, f) => { const g = {}; L.forEach(r => { const k = f(r); (g[k] = g[k] || []).push(r); }); return Object.keys(g).map(k => Object.assign(sum(k, g[k]), { rows: g[k] })); };
      const keys = ['name', 'bins', 'lines', 'match', 'short', 'over', 'acc', 'last'];
      const counted = bySap().filter(pass).filter(isDone); graded = shown = counted; countrep.pdfRows = counted;   // same comparison as the list
      const G = CR.sort ? bySort(group(counted, r => r[by[0]]), keys) : group(counted, r => r[by[0]]).sort((a, b) => b.lines - a.lines);
      const bar = v => (v == null ? '—' : `<span style="display:inline-block;vertical-align:middle;width:70px;height:8px;border-radius:8px;background:var(--line)"><span style="display:block;width:${v}%;height:8px;border-radius:8px;background:var(--ok)"></span></span> ${v}%`);
      const last = v => (v ? (CR.date.length === 1 ? v.slice(11) : dm(v.slice(0, 10)) + v.slice(10)) : '');
      const cells = g => `<td class="num">${g.bins}</td><td class="num">${g.lines}</td><td class="num">${g.match}</td><td class="num out">${g.short}</td><td class="num">${g.over}</td><td>${bar(g.acc)}</td><td>${esc(last(g.last))}</td>`;
      const heads = [by[1], T('ទីតាំង', 'Bins'), T('ជួរ', 'Lines'), T('ត្រូវ', 'Match'), T('ខ្វះ', 'Short'), T('លើស', 'Over'), T('ភាពត្រឹមត្រូវ', 'Accuracy'), T('រាប់ចុងក្រោយ', 'Last count')];
      body = `<p>${[['counter', 'តាមអ្នករាប់', 'By counter'], ['wh', 'តាមឃ្លាំង', 'By warehouse'], ['group', 'តាមក្រុមទំនិញ', 'By product group']].map(b => `<button type="button" class="chip${CR.by === b[0] ? ' on' : ''}" data-crby="${b[0]}">${T(b[1], b[2])}</button>`).join(' ')}</p>
        <section class="screp"><table class="rep" data-nosort data-nocols><thead><tr>${heads.map((h, i) => th(h, i, i && i < 6 ? 'num' : '')).join('')}</tr></thead><tbody>
        ${G.map((g, i) => { const open = !!CR.open[CR.by + '|' + g.name];
          return `<tr class="go" data-crg="${i}"><td><b>${open ? '▾' : '▸'} ${esc(g.name)}</b></td>${cells(g)}</tr>` + (open ? group(g.rows, by[2]).map((x, j) => `<tr class="go" data-crsub="${i}|${j}"><td style="padding-left:28px">${esc(x.name)}</td>${cells(x)}</tr>`).join('') : ''); }).join('')
          || `<tr><td colspan="8" class="muted">${T('គ្មានការរាប់', 'No counted lines')}</td></tr>`}
        ${G.length ? `<tr><td><b>${T('សរុប', 'Total')}</b></td>${cells(sum('', counted))}</tr>` : ''}</tbody></table></section>
        <p class="muted">${T('ចុចជួរ ដើម្បីបើក។ ចុចជួររង ដើម្បីមើលបញ្ជី។', 'Tap a row to open it. Tap a row inside to see its lines.')}</p>`;
      countrep.G = G; countrep.sub = i => group(G[i].rows, by[2]);
    }
    const tile = (v, t, cls) => `<div class="${cls || ''}"><b>${v}</b><span>${t}</span></div>`;
    view(`${catNote()}${H && H.off ? `<p class="muted">${T('ថ្ងៃចាស់ៗ នឹងបង្ហាញ បន្ទាប់ពីធ្វើបច្ចុប្បន្នភាព Stock.gs។', 'Older days will show after the Stock.gs update.')}</p>` : ''}
      <div class="fb-wrap">${FB.head('crep', `📋 ` + T('របាយការណ៍រាប់ស្តុក', 'Count report'), `${isAdmin && window.SC_APPLY ? `<button type="button" class="fb-btn" id="crApply">✅ ${T('អនុវត្តការរាប់', 'Apply count')}</button>` : ''}<button type="button" class="fb-btn" id="crRe">⟳ ${T('ទាញថ្មី', 'Refresh')}</button><button type="button" class="fb-btn" id="crPdf"${extra ? ' style="display:none"' : ''}>📄 PDF</button><button type="button" class="fb-btn" id="crCsv"${extra ? ' style="display:none"' : ''}>⬇ Excel</button>${CR.tab === 'list' ? `<button type="button" class="fb-btn" id="crCols">⚙️ ${T('ជួរឈរ', 'Columns')}</button>` : ''}${canEd && CR.tab === 'list' ? '<button type="button" class="fb-btn" id="crRmk"></button>' : ''}`,
        () => { CR.date = []; CR.dateAuto = false; CR.who = []; CR.whg = []; CR.wh = []; CR.sloc = []; CR.g1 = []; CR.g2 = []; CR.g3 = []; CR.res = []; CR.rmk = []; CR.q = ''; CR.col = {}; countrep(); })}
        ${FB.panel('crep', FB.search('crq', T('ស្វែងរក ទីតាំង សម្ភារៈ Batch', 'Search bin, material, batch'), CR.q) + FILTERS.map(f => msel('cr_' + f[0], f[1], f[2], CR[f[0]], true)).join(''))}</div>
      ${extra ? '' : `<div class="kpis${CR.tab === 'list' ? ' six' : ''}">${tile(bins(shown.filter(isDone)), T('ទីតាំងបានរាប់', 'Bins counted'))}${tile(shown.filter(isDone).length, T('ជួរបានរាប់', 'Lines counted'))}${CR.tab === 'list' ? tile(shown.filter(r => !isDone(r)).length, T('មិនទាន់រាប់', 'Not counted')) : ''}${tile(graded.filter(r => r.ok || r.res === 'match').length, T('ត្រូវ', 'Match'), 'in')}${tile(graded.filter(r => !r.ok && r.res === 'short').length, T('ខ្វះ', 'Short'), 'out')}${tile(graded.filter(r => !r.ok && r.res === 'over').length, T('លើស', 'Over'))}</div>`}
      <div class="svtabs" role="tablist">${[['list', '📄', 'បញ្ជី', 'List'], ['sum', '📊', 'សង្ខេប', 'Summary']].concat(isAdmin ? [['rec', '🧮', 'ផ្ទៀងផ្ទាត់', 'Reconcile'], ['side', '⇄', 'ប្រៀបធៀប', 'Side by side'], ['up', '⬆', 'ការរាប់លើក្រដាស', 'Upload paper']] : []).map(v => `<button type="button" role="tab" class="svtab${CR.tab === v[0] ? ' on' : ''}" data-crtab="${v[0]}">${v[1]} ${T(v[2], v[3])}</button>`).join('')}</div>
      ${body}`);
    FILTERS.forEach(f => mselWire('cr_' + f[0], v => { CR[f[0]] = v; if (f[0] === 'date') CR.dateAuto = false; countrep(); }));
    const foot = cols && document.querySelector('#view table.crtab tfoot tr');
    if (foot) {
      foot.cells[0].colSpan = ck + cols.keys.slice(0, cols.span).filter(k => !off.has(k)).length;
      cols.keys.slice(cols.span).forEach((k, i) => { foot.cells[i + 1].hidden = off.has(k); });
    }
    if ($('#crCols')) $('#crCols').onclick = () => crColumns(cols, off, next => {
      try { localStorage.setItem('sc_cr_hide', JSON.stringify(Array.from(next))); } catch (e) { /* private window */ }
      Object.keys(CR.col).forEach(id => { if (next.has(id.split(':')[1])) delete CR.col[id]; });   // a hidden column filters nothing
      CR.sort = null; countrep(); });
    keep('#crq', v => { CR.q = v; countrep(); });
    $$('[data-crtab]').forEach(b => { b.onclick = () => { if (CR.tab === b.dataset.crtab) return; crMark(); CR.tab = b.dataset.crtab; CR.sort = null; countrep(); }; });
    setTimeout(fitRep, 0);   // the box ends at the window bottom, so the total row stays in sight
    $$('[data-crf]').forEach(b => { b.onclick = e => {
      e.stopPropagation();   // the heading itself still sorts
      const i = Number(b.dataset.crf), c = countrep.col(i);
      crDrop(b, c.values, CR.col[c.id], set => { if (set) CR.col[c.id] = set; else delete CR.col[c.id]; countrep(); }, d => { CR.sort = { i: i, d: d }; countrep(); });
    }; });
    $$('[data-crlv]').forEach(b => { b.onclick = () => { if (CR.lv === b.dataset.crlv) return; crMark(); CR.lv = b.dataset.crlv; CR.sort = null; countrep(); }; });
    $$('[data-crby]').forEach(b => { b.onclick = () => { CR.by = b.dataset.crby; CR.sort = null; countrep(); }; });
    $$('[data-crs]').forEach(h => { h.onclick = () => { const i = Number(h.dataset.crs); CR.sort = { i: i, d: CR.sort && CR.sort.i === i ? -CR.sort.d : 1 }; countrep(); }; });
    const ticked = () => (countrep.ed || []).filter(r => CR.sel.has(rid(r)) && !locked(r));
    // Kim, 28 Dec 2026: "add button confirmed Over / confirmed Short".
    const CONF = [['crOk', 'match', T('បញ្ជាក់ថាត្រូវ', 'Confirm Match Count'), r => r.res !== 'todo'],
      ['crOver', 'over', T('បញ្ជាក់ថាលើស', 'Confirm Over'), r => r.res === 'over'],
      ['crShort', 'short', T('បញ្ជាក់ថាខ្វះ', 'Confirm Short'), r => r.res === 'short' || (r.res === 'todo' && Number(r.sys) > 0)]];
    // Kim, 28 Dec 2026: "once confirmed, let's make the box grey out": select all passes over confirmed lines,
    // unless every line is confirmed (an admin, to undo them all).
    const allLines = () => { const L = countrep.ed.filter(r => !r.conf); return L.length || !isAdmin ? L : countrep.ed; };
    // The stock lines under the ticked rows that have no count yet.
    const todoLines = L => { const by = {}; [].concat(...L.map(edLines)).forEach(r => { if (r.res === 'todo') by[[r.bin, r.material, r.batch, r.sloc].join('|')] = r; }); return Object.keys(by).map(k => by[k]); };
    const mark = () => { const b = $('#crRmk'); if (!b) return;
      const L = ticked(), n = L.length, a = document.querySelector('#view [data-crall]');
      const z = $('#crZero'), nz = z ? todoLines(L).length : 0;
      if (z) z.textContent = T('រាប់ 0', 'Count 0') + (nz ? ` (${nz})` : '');
      b.textContent = '📝 ' + T('កំណត់សម្គាល់', 'Remark') + (n ? ` (${n})` : '');
      CONF.forEach(([id, k, label, takes]) => { const c = $('#' + id); if (!c) return;
        const C = L.filter(takes), undo = !!C.length && C.every(r => r.conf === k);
        c.textContent = (undo ? '↺ ' + T('ដក៖ ', 'Undo: ') : '✓ ') + label + (C.length ? ` (${C.length})` : ''); });
      if (a) { a.checked = !!n && allLines().every(r => CR.sel.has(rid(r))); a.indeterminate = !!n && !a.checked; } };
    // Undo: every view's confirmation over these lines is removed. Other lines it covered keep theirs, line by line.
    const unconfirm = (C, own, lv = CR.lv) => { const Y = sync(), out = {}, put = x => { out[x.id] = x; };
      const U = new Set([].concat(...C.map(r => under(Y.kids[lv], lv, r))));
      const gone = Y.direct.filter(d => d.under.some(x => U.has(x))), off = new Set(gone.map(d => rid(d.r, d.lv))), still = new Set();
      Y.direct.forEach(d => { if (!off.has(rid(d.r, d.lv))) d.under.forEach(x => still.add(x)); });
      gone.forEach(d => put(item(d.r, unauto(CR.rem.map[rid(d.r, d.lv)].t), '', d.lv)));
      gone.forEach(d => d.under.forEach(x => { if (U.has(x) || still.has(x)) return; still.add(x);
        const a = Y.atom[x], k = kindOf(a), m = CR.rem.map[rid(a, 'bin')];
        put(item(a, [autoText(a, k), unauto(m && m.t)].filter(Boolean).join(' · '), k, 'bin')); }));
      own.forEach(put);
      return Object.keys(out).map(id => out[id]); };
    // Kim, 28 Dec 2026: "user manually input and put it as dropdown for next use": typed in the cell, then offered in every list.
    const typeRemark = (why, r) => { const inp = document.createElement('input'); let over = false;
      inp.type = 'text'; inp.maxLength = 300; inp.className = 'crtype'; inp.value = r.remark || ''; inp.placeholder = T('វាយ ហើយចុច Enter', 'Type, then Enter');
      why.hidden = true; why.after(inp); inp.focus(); inp.select();
      const end = save => { if (over) return; over = true; const t = inp.value.trim(), was = r.remark || ''; inp.remove(); why.hidden = false;
        if (save && t !== was) { if (t && !Array.from(why.options).some(o => o.value === t)) why.add(new Option(t, t));
          why.value = t; r.note = r.remark = t; r.more = '';   // a button tapped right after sees the new text
          const more = why.parentNode.querySelector('.crmore'); if (more) more.remove();
          remSave([item(r, t, r.conf)], '', true); }
        setTimeout(crRedraw, 400); };   // after that tap has been handled
      inp.onkeydown = e => { if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); };
      inp.onblur = () => end(true); };
    const wire = list => list.forEach(tr => {   // rows added on scroll work like the first ones
      const c = tr.querySelector('[data-crck]');
      if (c) { c.parentNode.onclick = e => { e.stopPropagation(); if (e.target !== c) c.click(); };
        c.onchange = () => { const id = rid(countrep.ed[Number(c.dataset.crck)]); if (c.checked) CR.sel.add(id); else CR.sel.delete(id); mark(); }; }
      const why = tr.querySelector('[data-crrm]');
      if (why) { why.parentNode.onclick = e => e.stopPropagation();
        why.onchange = () => { const r = countrep.ed[Number(why.dataset.crrm)];
          if (why.value !== '__other') return remSave([item(r, why.value, r.conf)]);
          why.value = r.note; typeRemark(why, r); }; }
      if (tr.dataset.crmat != null) tr.onclick = () => { crMark(); CR.q = tr.dataset.crmat; CR.lv = 'bin'; CR.sort = null; countrep(); };
      if (tr.dataset.crbin != null) tr.onclick = () => { CR.pos = crSpot(); openBin(tr.dataset.crbin); };   // Back from the bin lands on this row again
      const b = tr.querySelector('[data-cred]');
      if (b) b.onclick = e => { e.stopPropagation(); const g = countrep.ed[Number(b.dataset.cred)]; crEdit(g, edLines(g)); };
    });
    const tb = document.querySelector('#view .screp tbody');
    countrep.shown = 0;
    if (tb && CR.tab === 'list') wire(Array.from(tb.rows));
    if (tb && more) {   // Kim, 27 Dec 2026: "list down all the ewm stock": the next 300 rows come when the last one is in sight
      let n = Math.min(first, more.L.length); countrep.shown = n;
      const io = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting) || !tb.isConnected) return; io.disconnect();
        const from = tb.rows.length; tb.insertAdjacentHTML('beforeend', more.L.slice(n, n + 300).map((r, i) => more.tr(r, n + i)).join(''));
        n = Math.min(n + 300, more.L.length); countrep.shown = n; wire(Array.from(tb.rows).slice(from));
        if (n < more.L.length) io.observe(tb.lastElementChild); });
      if (n < more.L.length) io.observe(tb.lastElementChild);
    }
    const ckAll = document.querySelector('#view [data-crall]');
    if (ckAll) ckAll.onchange = () => {   // every filtered line, also the ones not drawn yet
      (ckAll.checked ? allLines() : countrep.ed).forEach(r => { if (ckAll.checked) CR.sel.add(rid(r)); else CR.sel.delete(rid(r)); });
      $$('#view [data-crck]').forEach(c => { c.checked = CR.sel.has(rid(countrep.ed[Number(c.dataset.crck)])); }); mark();
    };
    if ($('#crRmk')) $('#crRmk').onclick = () => { const L = ticked();
      if (!L.length) return toast(T('សូមគូសជួរជាមុន', 'Tick the lines first.'));
      crRemark(L, t => { CR.sel.clear(); remSave(L.map(r => item(r, t, r.conf))); });
    };
    CONF.forEach(([id, k, label, takes]) => { if ($('#' + id)) $('#' + id).onclick = () => { const L = ticked();
      if (!L.length) return toast(T('សូមគូសជួរជាមុន', 'Tick the lines first.'));
      const C = L.filter(takes), skip = L.length - C.length;
      if (!C.length) return toast(k === 'match' ? T('ជួរទាំងនេះមិនទាន់រាប់', 'These lines are not counted yet, so there is nothing to confirm.')
        : k === 'over' ? T('គ្មានជួរលើសត្រូវបានគូស', 'None of the ticked lines is over.') : T('គ្មានជួរខ្វះត្រូវបានគូស', 'None of the ticked lines is short.'));
      const undo = C.every(r => r.conf === k); CR.sel.clear();
      const own = C.map(r => { const rest = unauto(r.remark); return item(r, undo ? rest : [autoText(r, k), rest].filter(Boolean).join(' · '), undo ? '' : k); });   // the remark stays when the status changes
      remSave(undo ? unconfirm(C, own) : own, skip ? T('បានរក្សាទុក។ ជួរត្រូវបានរំលង៖ ', 'Saved. Lines skipped: ') + skip : '');
    }; });
    // Which lines already have a count on a day; a day not read yet is asked from the server.
    const taken = async d => {
      let rows = all.filter(r => r.date === d);
      if (!DEMO && H && !H.off && H.dates.indexOf(d) >= 0 && !H.by[d]) rows = (await SC.api('countHist', { dates: [d] })).rows.filter(a => a[0] === d).map(a => ({ bin: a[3], material: a[4], batch: a[6] }));
      const has = new Set(rows.map(r => lineKey(r.bin, r.material, r.batch)));
      return r => has.has(lineKey(r.bin, r.material, r.batch)); };
    if ($('#crZero')) $('#crZero').onclick = () => { const L = ticked();
      if (!L.length) return toast(T('សូមគូសជួរជាមុន', 'Tick the lines first.'));
      const Z = todoLines(L);
      if (!Z.length) return toast(T('ជួរទាំងនេះបានរាប់ហើយ', 'These lines are already counted. Use ✏️ to change one.'));
      crZero(Z, taken);
    };
    mark();
    if (extra) extra.wire();
    $$('[data-crg]').forEach(tr => { tr.onclick = () => { const k = CR.by + '|' + countrep.G[Number(tr.dataset.crg)].name; CR.open[k] = !CR.open[k]; countrep(); }; });
    $$('[data-crsub]').forEach(tr => { tr.onclick = () => {
      crMark();
      const a = tr.dataset.crsub.split('|').map(Number), g = countrep.G[a[0]], x = countrep.sub(a[0])[a[1]], one = k => Array.from(new Set(x.rows.map(r => r[k])));
      CR[{ counter: 'who', wh: 'wh', group: 'g2' }[CR.by]] = [g.name];
      if (CR.by === 'counter') { CR.wh = one('wh'); CR.g2 = one('g2'); } else if (CR.by === 'wh') { CR.g1 = one('g1'); CR.g2 = one('g2'); } else { CR.wh = one('wh'); CR.who = one('who'); }
      CR.tab = 'list'; CR.sort = null; countrep(); }; });
    $('#crRe').onclick = () => { CR.hist = null; CR.led = null; if (CR.rem) CR.rem.at = 0; if (window.SC_REFRESH) window.SC_REFRESH(); };
    crLoad(); crMoves(); lqLoad();
    if ($('#crApply')) $('#crApply').onclick = window.SC_APPLY;
    $('#crPdf').onclick = () => countPdf(countrep.pdfRows || [], { lv: CR.tab === 'list' ? CR.lv : 'bin', date: asArr(CR.date), whg: asArr(CR.whg), wh: asArr(CR.wh), sloc: asArr(CR.sloc), g1: asArr(CR.g1), g3: asArr(CR.g3), rmk: CR.tab === 'list' ? asArr(CR.rmk).map(v => (v === '__ok' ? 'Confirmed' : v === '__over' ? 'Confirmed Over' : v === '__short' ? 'Confirmed Short' : v === '__none' ? 'No remark' : v)) : [] });
    $('#crCsv').onclick = () => download(crFile(asArr(CR.date), asArr(CR.sloc), asArr(CR.g3)) + '.csv', CR.tab === 'list' && CR.lv !== 'bin' ? countrep.csv : [['Date', 'Time', 'Counter', 'WH Group', 'Warehouse', 'Bin', 'Physical Bin', 'SLoc', 'Product group', 'Group L1', 'Group L2', 'Material', 'Description', 'Batch', 'UoM', 'System', 'Last Q Variance', 'Counted', 'Diff', 'Result', 'Status', 'Remark', 'Last Q Reason']]
      .concat(shown.map(r => [r.date, r.time, r.who, r.whg, r.wh, r.bin, r.phys || (r.res === 'todo' || r.src ? '' : r.bin), r.sloc, r.g3, r.g1, r.g2, r.material, r.desc, r.batch, r.uom, r.sys == null ? '' : r.sys, r.lq == null ? '' : r.lq, r.cnt == null ? '' : r.cnt, r.diff == null ? '' : r.diff, resName(r.res), r.status || '', r.remark || '', r.lqw || ''])));
  }

  // Kim, 27 Dec 2026: "add EWM stock column". The newest uploaded EWM file, as a grid (used by Apply count).
  window.SC_EWM = () => SC.api('sapFiles', { kind: 'ewm' }).then(r => {
    const f = r && (r.file || r.ewm);
    if (!f || !f.gz) return null;
    const bin = Uint8Array.from(atob(f.gz), c => c.charCodeAt(0));
    return new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
      .then(t => ({ file: f.file, date: f.date || odDate(f), grid: mb52Norm(parseCsv(t.replace(/^\uFEFF/, ''))), num: numSap }));
  });
  // ------------------------------------------------------------------ Transfers to PSA (Kim, 2 Jan 2027)
  // One day of Bin to PSA transfers, the same list as the midnight Telegram summary, whose link opens it (?psa=date).
  const PSA = { date: '', rows: null, err: '', busy: false, at: 0 };
  const psaSums = rows => { const m = {}; rows.forEach(r => { m[r.uom] = round3((m[r.uom] || 0) + r.qty); }); return Object.keys(m).map(u => fmtQty(m[u]) + ' ' + u).join(' + '); };
  function psaLoad() {
    const date = PSA.date; if (PSA.busy === date) return;
    PSA.busy = date;
    const done = (rows, err) => { if (PSA.busy === date) PSA.busy = false; if (PSA.date !== date) return; PSA.rows = rows; PSA.err = err; PSA.at = Date.now(); if (S.view === 'psalog') psalog(); };
    if (DEMO) return void setTimeout(() => done([{ id: 'TR-DEMO', time: '13:37', from: 'C1-FG-A-01-01-20', to: 'G2-WC-D', material: '1100000231', desc: 'INTANU G300AZ30 BR 1200x0.220', batch: 'D261023018', qty: 1263, uom: 'KG', receiver: 'Receiver 1', by: 'Demo', remark: '' }], ''), 200);
    SC.api('psaList', { date: date }).then(r => done(r.rows || [], ''), e => done(PSA.rows, e.message || String(e)));
  }
  function psaOpen(r) {
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>${esc(r.id)}</h3>
      <p>${esc(r.desc || r.material)} · ${esc(r.batch)}<br><b>${fmtQty(r.qty)} ${esc(r.uom)}</b> · ${esc(r.from)} → ${esc(r.to)}<br>${T('អ្នកទទួល', 'Received by')} ${esc(r.receiver)} · ${T('អ្នកផ្ញើ', 'sent by')} ${esc(r.by)}${r.remark ? '<br>📝 ' + esc(r.remark) : ''}</p>
      <div id="psaPics"><p class="muted">${T('កំពុងផ្ទុករូបថត…', 'Loading the photos…')}</p></div><button type="button" class="btn ghost big" data-no>${T('បិទ', 'Close')}</button></div>`;
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-no]')) bg.remove(); };
    document.body.appendChild(bg);
    const show = (html) => { const el = bg.querySelector('#psaPics'); if (el) el.innerHTML = html; };
    const img = d => `<img src="${esc(d)}" alt="" style="width:100%;border-radius:10px;margin-bottom:8px;background:#fff">`;
    (DEMO ? Promise.resolve({ photos: [], signature: '' }) : SC.api('psaPhotos', { id: r.id })).then(p => {
      const all = (p.photos || []).concat(p.signature ? [p.signature] : []);
      show(all.length ? all.map(img).join('') : `<p class="muted">${T('គ្មានរូបថត', 'No photos saved')}</p>`);
    }, e => show(`<p class="bad">⚠️ ${esc(e.message || e)}</p>`));
  }
  // The same A4 report the server sends after midnight, to print from the app for any day.
  function psaPdf(rows) {
    const w = window.open('', '_blank');
    if (!w) { toast(T('សូមអនុញ្ញាត pop-up', 'Please allow pop-ups')); return; }
    const date = PSA.date, day = (t => `${('0' + t.getDate()).slice(-2)}-${t.toLocaleString('en-US', { month: 'short' })}-${t.getFullYear()}`)(new Date(date + 'T12:00:00'));
    const nowS = (t => `${('0' + t.getDate()).slice(-2)}-${t.toLocaleString('en-US', { month: 'short' })}-${t.getFullYear()} ${('0' + t.getHours()).slice(-2)}:${('0' + t.getMinutes()).slice(-2)}`)(new Date());
    const to = Array.from(new Set(rows.map(r => r.to))).join(', '), n = new Set(rows.map(r => r.id)).size, sums = {};
    rows.forEach(r => { sums[r.uom] = round3((sums[r.uom] || 0) + r.qty); });
    const th = '<tr><th>No</th><th>Time</th><th>Transfer No</th><th>Material</th><th>Batch</th><th>From</th><th>To</th><th class="r">Qty</th><th>UoM</th><th>Received by</th><th>Sent by</th></tr>';
    const body = rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.time)}</td><td>${esc(r.id)}</td><td>${esc(r.desc || r.material)}</td><td>${esc(r.batch)}</td><td>${esc(r.from)}</td><td>${esc(r.to)}</td><td class="r">${fmtQty(r.qty)}</td><td>${esc(r.uom)}</td><td>${esc(r.receiver)}</td><td>${esc(r.by)}</td></tr>`).join('')
      + Object.keys(sums).map(u => `<tr class="gt"><td colspan="3"></td><td>Total ${esc(u)}</td><td colspan="3"></td><td class="r">${fmtQty(sums[u])}</td><td>${esc(u)}</td><td colspan="2"></td></tr>`).join('');
    const sign = who => `<td><b>${who}</b><div style="height:48px;border-bottom:1px solid #14213d;margin-bottom:6px"></div><div class="mu">Name:<br>Date:</div></td>`;
    const source = 'Source: Stock Count, Transfers to PSA', title = 'PSA Transfers ' + date, logo = new URL('../icons/isi-steel-logo.png', location.href).href;
    const report = rptHead('DAILY TRANSFERS TO PSA REPORT', `<b>Date:</b> ${day} | <b>To:</b> ${esc(to)} | <b>Transfers:</b> ${n}`, '__LOGO__')
      + `<table class="rp"><thead>${th}</thead><tbody>${body}</tbody></table><table class="sg"><tr>${sign('Prepared by')}${sign('Checked by')}${sign('Approved by')}</tr></table>${rptFoot(source, nowS)}`;
    const msg = ['Dear Colleagues,', '', `Please find attached the **Daily Transfers to PSA Report** for **${day}**.`, '', 'Best regards,'].join('\n');
    fetch(logo).then(r => r.blob()).then(b => new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(logo); fr.readAsDataURL(b); }), () => logo)
      .then(src => rptWrite(w, { title: title, css: RPT_CSS, report: report.replace('__LOGO__', src), subj: title, body: msg, bar: 'Transfers to PSA · ' + day, foot: [source, 'Printed: ' + nowS] }));
  }
  // Who gets the midnight PDF by email (Kim, 2 Jan 2027). Saved as soon as an address is added or removed.
  const psaAdmin = () => DEMO || !!(S.user && S.user.admin);
  function psaEmails() {
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>✉ ${T('អ៊ីមែលទទួលរបាយការណ៍ PSA', 'Who gets the PSA report')}</h3>
      <p class="muted">${T('PDF ត្រូវបានផ្ញើដោយស្វ័យប្រវត្តិ ក្រោយម៉ោង ១២ យប់', 'The PDF is sent by itself after 12 at night.')}</p>
      <div id="peList"><p class="muted">${T('កំពុងផ្ទុក…', 'Loading…')}</p></div>
      <div style="display:flex;gap:8px;margin:8px 0"><input type="email" id="peIn" list="pePpl" placeholder="name@company.com" style="flex:1;min-width:0"><button type="button" class="btn" id="peAdd" disabled>+ ${T('បន្ថែម', 'Add')}</button></div><datalist id="pePpl"></datalist>
      <p class="muted" id="peMsg"></p><button type="button" class="btn ghost big" data-no>${T('បិទ', 'Close')}</button></div>`;
    document.body.appendChild(bg);
    const q = s => bg.querySelector(s), say = t => { q('#peMsg').textContent = t; };
    const fail = e => say('⚠️ ' + (/Unknown action/i.test(e.message || e) ? T('សូមបិទភ្ជាប់ Stock.gs ថ្មី', 'Re-paste the new Stock.gs first') : e.message || e));
    let list = [];
    const paint = () => {
      q('#peList').innerHTML = list.length ? list.map((x, i) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid #e5e9ef"><span style="overflow-wrap:anywhere">${esc(x)}</span><button type="button" class="btn ghost" data-rm="${i}" aria-label="${T('លុប', 'Remove')} ${esc(x)}">✕</button></div>`).join('')
        : `<p class="muted">${T('មិនទាន់មានអ៊ីមែល', 'No emails yet')}</p>`;
    };
    const save = next => {
      q('#peAdd').disabled = true; say(T('កំពុងរក្សាទុក…', 'Saving…'));
      (DEMO ? Promise.resolve({ emails: next }) : SC.api('psaMailSave', { emails: next }))
        .then(r => { list = r.emails; paint(); say('✓ ' + T('បានរក្សាទុក', 'Saved')); q('#peIn').value = ''; q('#peAdd').disabled = false; }, e => { fail(e); q('#peAdd').disabled = false; });
    };
    const add = () => {
      const v = q('#peIn').value.trim().toLowerCase(); if (!v || q('#peAdd').disabled) return;
      if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(v)) { say('⚠️ ' + T('អ៊ីមែលមិនត្រឹមត្រូវ', 'Not an email')); return; }
      save(list.filter(x => x !== v).concat(v));
    };
    bg.onclick = e => {
      if (e.target === bg || e.target.closest('[data-no]')) { bg.remove(); return; }
      const rm = e.target.closest('[data-rm]'); if (rm) { save(list.filter((x, i) => i !== Number(rm.dataset.rm))); return; }
      if (e.target.closest('#peAdd')) add();
    };
    q('#peIn').onkeydown = e => { if (e.key === 'Enter') add(); };
    (DEMO ? Promise.resolve({ emails: [] }) : SC.api('psaMail', {})).then(r => { list = r.emails || []; paint(); q('#peAdd').disabled = false; }, e => { q('#peList').innerHTML = ''; fail(e); });
    (DEMO ? Promise.resolve([{ name: 'Demo Manager', email: 'manager@example.com' }]) : SC.api('mailPeople', {}))
      .then(pp => { q('#pePpl').innerHTML = (pp || []).map(x => `<option value="${esc(x.email)}">${esc(x.name)}</option>`).join(''); }, () => {});
  }
  function psalog() {
    wide();
    if (!PSA.date) PSA.date = dAgo(0);
    const rows = PSA.rows || [];
    if (PSA.rows === null && !PSA.err) psaLoad(); else if (Date.now() - PSA.at > 60000) psaLoad();
    view(`
      <div class="fb-wrap">${FB.head('psalog', '🚚 ' + T('ផ្ទេរទៅ PSA', 'Transfers to PSA'), (rows.length ? `<button type="button" class="fb-btn" id="psaPdf">📄 PDF</button>` : '')
        + (can('export') && rows.length ? `<button type="button" class="fb-btn" id="psaXl">${FB.xl} Excel</button>` : '')
        + (psaAdmin() ? `<button type="button" class="fb-btn" id="psaEm">✉ ${T('អ៊ីមែល', 'Emails')}</button>` : ''), () => { PSA.date = dAgo(0); PSA.rows = null; PSA.err = ''; psalog(); }, true)}
      ${FB.panel('psalog', FB.field(T('ថ្ងៃ', 'Date'), `<input type="date" id="psaDate" value="${esc(PSA.date)}" max="${dAgo(0)}">`))}</div>
      ${PSA.err ? `<p class="bad">⚠️ ${esc(PSA.err)}</p>` : ''}
      ${PSA.rows === null && !PSA.err ? `<p class="muted">${T('កំពុងផ្ទុក…', 'Loading…')}</p>` : !rows.length ? `<p class="muted">${T('គ្មានការផ្ទេរទៅ PSA នៅថ្ងៃនេះទេ', 'No transfers to PSA on this day')}</p>` : `
      <p><b>${new Set(rows.map(r => r.id)).size}</b> ${T('ការផ្ទេរ', 'transfer(s)')} · <b>${esc(psaSums(rows))}</b> <span class="muted">· ${T('ចុចជួរ ដើម្បីមើលរូបថត', 'tap a row to see its photos')}</span></p>
      <section class="screp"><table class="rep psat"><thead><tr><th>${T('ថ្ងៃ', 'Date')}</th><th>${T('ម៉ោង', 'Time')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('បាច់', 'Batch')}</th><th>${T('ពី', 'From')}</th><th>${T('ទៅ', 'To')}</th><th class="num">${T('ចំនួន', 'Qty')}</th><th>${T('អ្នកទទួល', 'Received')}</th></tr></thead>
        <tbody>${rows.map((r, i) => `<tr class="go" data-psai="${i}"><td>${esc(PSA.date.split('-').reverse().join('-'))}</td><td>${esc(r.time)}</td><td style="white-space:normal"><b>${esc(r.desc || r.material)}</b></td><td>${esc(r.batch)}</td><td>${esc(r.from)}</td><td>${esc(r.to)}</td><td class="num">${fmtQty(r.qty)} ${esc(r.uom)}</td><td style="white-space:normal">${esc(r.receiver)}</td></tr>`).join('')}</tbody><tfoot>${Object.entries(rows.reduce((m, r) => { m[r.uom] = round3((m[r.uom] || 0) + r.qty); return m; }, {})).map(([u, q]) => `<tr><th></th><th></th><th>${T('សរុប', 'Total')} ${esc(u)}</th><th></th><th></th><th></th><th class="num">${fmtQty(q)} ${esc(u)}</th><th></th></tr>`).join('')}</tfoot></table></section>`}`);
    const d = $('#psaDate'); if (d) d.onchange = () => { if (!d.value || d.value === PSA.date) return; PSA.date = d.value; PSA.rows = null; PSA.err = ''; psalog(); };
    $$('[data-psai]').forEach(tr => { tr.onclick = () => psaOpen(rows[Number(tr.dataset.psai)]); });
    const pd = $('#psaPdf'); if (pd) pd.onclick = () => psaPdf(rows);
    const em = $('#psaEm'); if (em) em.onclick = psaEmails;
    const x = $('#psaXl'); if (x) x.onclick = () => download('Transfers to PSA - ' + PSA.date + '.csv', [['Date', 'Time', 'Transfer No', 'From', 'To', 'Material', 'Description', 'Batch', 'Qty', 'UoM', 'Received by', 'Sent by', 'Remark']]
      .concat(rows.map(r => [PSA.date, r.time, r.id, r.from, r.to, r.material, r.desc, r.batch, r.qty, r.uom, r.receiver, r.by, r.remark])));
  }
  // The Telegram link. Kept for 15 minutes, so signing in on the home menu first does not lose it.
  (() => {
    let d = '';
    try { d = new URLSearchParams(location.search).get('psa') || ''; } catch (e) { return; }
    try {
      if (d) history.replaceState(history.state, '', location.pathname);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) localStorage.setItem('sc_psa_open', JSON.stringify({ d: d, at: Date.now() }));
      const k = JSON.parse(localStorage.getItem('sc_psa_open') || 'null'); d = k && Date.now() - k.at < 9e5 ? k.d : '';
    } catch (e) { /* private mode */ }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    let n = 0; const w = setInterval(() => {
      const ready = DEMO || (S.user && S.user.email && !S.signedOut);
      if (!ready && ++n < 120) return;
      clearInterval(w); if (!ready) return;
      try { localStorage.removeItem('sc_psa_open'); } catch (e) { /* private mode */ }
      PSA.date = d; PSA.rows = null; PSA.err = ''; S.view = 'psalog'; SC.route();
    }, 250);
  })();
  window.SC_PAGES = { psalog: psalog, countrep: countrep, docscan: () => { DC.dup = null; docScanView(); }, varhist: varhist, binsum: binsum, dash: dash, stock: stock, moves: moves, review: review, sap: sap, roles: roles };   // Product menu removed (Kim, 22 Nov: heavy data, not needed)
  route();
})();
