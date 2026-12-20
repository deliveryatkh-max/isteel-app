// Inbound: goods receipt log (Kim's template "GOODS RECEIPT LOG", 26 Oct 2026).
// One record per truck (several items from one PO): arrival / GR / damaged qty per item, date,
// start/end time, time spent, productivity, manpower, truck owner, remark.
// Demo mode while IB_CONFIG.API_URL is empty: data lives in this browser only.
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  const CFG = window.IB_CONFIG || {};
  const DEMO = !CFG.API_URL;
  // The Outlook helper installer opens the app with ?olhelper=1 (removal: 0), so this PC remembers it has the helper
  try { const q = new URLSearchParams(location.search).get('olhelper'); if (q != null) { set('ib_olhelper', q); history.replaceState(null, '', location.pathname + location.hash); } } catch (e) { /* old browser */ }

  const UOMS = ['Kg', 'Ton', 'PC', 'M', 'BAG', 'ROL'];
  let PLATES = ['2A-2233', '3E-2588', '3E-4320', '3E-6115', '3A-2102', '2B-7741', '3C-1180', '2A-9054', '3F-3307', '3B-5521'];
  let CARRIERS = ['FOXS', 'Queen Legacy', 'Srong Sal', 'Chroek Kimheng'];
  let WAREHOUSES = [{ code: 'A1', desc: '' }, { code: 'A2', desc: '' }, { code: 'I1', desc: '' }, { code: 'I2', desc: '' }, { code: 'I3', desc: '' }];   // Warehouse List tab
  // Warehouses (Kim, 2 Nov 2026): each team sees only its own receipts and Incoming Plan. Set per person in 👥 User Management.
  // SITES = the warehouses this person may open; ALLS = may also see all at once. SITE = the one chosen ('' = all, null = not chosen yet).
  let SITES = ['WH IB', 'WH OB', 'WH GVM', 'WH BDM', 'WH METAL'], ALLS = true;
  let SITE = (() => { try { const v = localStorage.getItem('ib_site'); return v === null ? null : v; } catch (e) { return null; } })();
  const setSite = v => { SITE = v; try { localStorage.setItem('ib_site', v); } catch (e) { /* private mode */ } };
  const siteOn = () => SITES.length > 0;
  const fixSite = () => { if (!siteOn()) { SITE = ''; return; } if (SITES.length === 1 && !ALLS) setSite(SITES[0]); else if (SITE !== null && SITE !== '' && SITES.indexOf(SITE) < 0) SITE = null; else if (SITE === '' && !ALLS) SITE = null; };
  const vis = r => !SITE || !r.site || r.site === SITE;
  const VD = () => DATA.filter(vis);
  const VPOS = () => POS.filter(po => PLAN.some(x => x.po === po && vis(x)));
  function siteBar() {
    if (!siteOn()) return '';
    const many = SITES.length > 1 || ALLS;
    return `<div class="whbar"><span class="whi">🏭</span><span class="wht"><small>${t('ឃ្លាំង', 'Warehouse')}</small><b>${SITE ? esc(SITE) : '🌐 ' + t('ទាំងអស់', 'All warehouses')}</b></span>${many ? `<a class="whsw" href="#/site">⇄ ${t('ប្តូរ', 'Change')}</a>` : ''}</div>`;
  }
  let ARRIVALS = [];   // trucks weighed in for unloading at the Truck Scale, not received yet (Kim, 17 Nov 2026)
  let LISTS = [{ name: 'Warehouse', count: 3 }, { name: 'Procurement', count: 2 }, { name: 'Finance', count: 1 }];   // email lists (Email Lists tab)

  // ------------------------------------------------------------------ time helpers
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const showDate = s => { if (!s) return ''; const p = s.split('-'); return p[2] + '.' + p[1] + '.' + p[0]; };
  const toMin = s => { if (!s) return null; const p = s.split(':'); return +p[0] * 60 + +p[1]; };
  const today = () => ymd(new Date());
  const nowHM = () => hm(new Date());
  const spentMin = r => { const a = toMin(r.start), b = r.end ? toMin(r.end) : toMin(nowHM()); if (a == null || b == null) return null; let m = b - a; if (m < 0) m += 1440; return m; };
  const showSpent = m => m == null ? '–' : (m >= 60 ? Math.floor(m / 60) + t('ម៉ោង ', 'h ') + pad(m % 60) + t('នាទី', 'm') : m + t(' នាទី', ' min'));
  const clock = m => (m == null ? '–' : m >= 60 ? Math.floor(m / 60) + ':' + pad(m % 60) : m + t(' នាទី', ' min'));
  const fmt = (n, d = 0) => n == null || isNaN(n) ? '–' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  // A receipt (one truck) carries several items: { material, desc, poQty, arrQty, grQty, dmgQty, dmgType, dmgPh[] }.
  const tot = (r, k) => (r.items || []).reduce((s, i) => s + (+i[k] || 0), 0);
  // Plan Qty is in the line's UoM (Kim, 26 Nov 2026: Incoming Plan "Kg" became "Qty", "PCS" became "UoM"); blank = Kg.
  const UL = x => (x && x.uom) || 'Kg';
  const isW = u => !u || u === 'Kg' || u === 'Ton';   // weighed units count in tonnes / productivity
  const tons = r => (r.uom === 'Ton' ? tot(r, 'grQty') : isW(r.uom) ? tot(r, 'grQty') / 1000 : 0);
  const isDamaged = r => (r.items || []).some(i => +i.dmgQty > 0);
  const isLessItem = i => i.grQty !== '' && i.grQty != null && +i.grQty < +i.arrQty;
  const isLess = r => !!r.end && (r.items || []).some(isLessItem);
  // Productivity = what one person unloads in one hour (tonnes).
  const prod = r => {
    const m = r.end ? spentMin(r) : null; const mp = +r.manpower || 0; const q = tons(r); if (!m || !mp || !q) return null;
    return q / (m / 60) / mp;
  };
  const prodUnit = () => t('តោន/នាក់/ម៉ោង', 't/person/h');
  const diffPct = (a, b) => (!a || !b ? null : (a - b) / b * 100);

  // ------------------------------------------------------------------ incoming plan (Kim's "Incoming Packing List Template")
  // One row per PO line: the real app reads these from the Incoming Plan tab of the sheet.
  const PL = (po, inbound, ref, eta, supplier, lines, site) => lines.map(l => ({ po, inbound, ref, eta, supplier, material: l[0], desc: l[1], plant: 'KMH1', sloc: l[4] || '1020', kg: l[2], pcs: l[3], site: site || '' }));
  let PLAN = [].concat(
    PL('PO5100012725', 'Test IN 1800048956', '1072003238-Lot1', '2026-10-18', 'Regency', [
      ['1100000230', 'INTANU G300AZ30 BT 1200x0.260', 32520, 7], ['1100000231', 'INTANU G300AZ30 BR 1200x0.220', 23550, 5],
      ['1100000232', 'INTANU G300AZ30 BR 1200x0.260', 49000, 11], ['1100000233', 'INTANU G300AZ30 BR 1200x0.310', 36230, 8],
      ['1100000968', 'INTANU G300AZ30 BR 1200x0.360', 46140, 10], ['1100000234', 'INTANU G300AZ30 CH 1200x0.260', 46290, 10],
      ['1100000239', 'INTANU G300AZ30 LB 1200x0.220', 18400, 4], ['1100000240', 'INTANU G300AZ30 LB 1200x0.260', 88170, 19],
      ['1100000241', 'INTANU G300AZ30 LB 1200x0.310', 52560, 12], ['1100000242', 'INTANU G300AZ30 MK 1200x0.260', 37080, 8],
      ['1100000780', 'INTANU G300AZ30 MK 1200x0.310', 53030, 12], ['1100000781', 'INTANU G300AZ30 MK 1200x0.360', 22830, 5],
      ['1100001392', 'INTANU G300AZ30 SW 1065x0.220', 20870, 5], ['1100001393', 'INTANU G300AZ30 SW 1110x0.220', 53360, 12],
      ['1100000244', 'INTANU G300AZ30 YL 1200x0.220', 50730, 11], ['1100000245', 'INTANU G300AZ30 YL 1200x0.260', 174450, 39],
      ['1100000246', 'INTANU G300AZ30 YL 1200x0.310', 90890, 20], ['1100000247', 'INTANU G300AZ30 YL 1200x0.360', 42170, 10]], 'WH BDM'),
    PL('PO5100012740', 'IN 1800049012', '1072003255-Lot2', '2026-10-24', 'Sample Supplier A', [
      ['1100000300', 'HRC SS400 1219x2.00 (sample)', 41200, 2], ['1100000301', 'HRC SS400 1219x2.50 (sample)', 38900, 2], ['1100000302', 'HRC SS400 1219x3.00 (sample)', 44700, 2]], 'WH IB'),
    PL('PO5100012751', 'IN 1800049030', 'ZN-2026-117', '2026-10-27', 'Sample Supplier B', [
      ['1200000101', 'ZINC INGOT SHG 99.995% (sample)', 25000, 1000]], 'WH METAL'));
  PLAN.forEach(x => { x.po = npo(x.po); x.vessel = x.supplier === 'Regency' ? 'MV HAI PHONG 08' : x.supplier === 'Sample Supplier A' ? 'MV ORIENT 12' : ''; x.batch = 'B' + x.material.slice(-6); });
  let POS = Array.from(new Set(PLAN.map(p => p.po)));
  function setPlan(p) { p.forEach(x => { x.po = npo(x.po); }); PLAN = p; POS = Array.from(new Set(PLAN.map(x => x.po))); }
  const lineOf = (po, mat, b) => PLAN.find(p => p.po === po && p.material === mat && (!b || p.batch === b)) || PLAN.find(p => p.po === po && p.material === mat);
  const lineKey = x => x.po + '|' + x.material + '|' + (x.batch || '');   // one plan row per coil when the Batch column is filled (Kim, 19 Nov 2026)
  const showEta = s => { const e = etaOf(s), m = String(e || '').match(/^(\d{4})-(\d\d)-(\d\d)$/);   // dd-mmm-yyyy like Kim's sheet
    return m ? m[3] + '-' + 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[+m[2] - 1] + '-' + m[1] : (e || ''); };

  // damage types (Kim, 28 Oct 2026: Dent, Rust, ... "suggest more")
  const DMG = [
    ['dent', '🔨', 'ផត / បុក', 'Dent'],
    ['rust', '🟤', 'ច្រេះ', 'Rust'],
    ['wet', '💧', 'ទទឹកទឹក', 'Wet / water'],
    ['edge', '🧩', 'ខូចគែម', 'Edge damage'],
    ['scratch', '〰️', 'ស្នាមឆ្កូត', 'Scratch'],
    ['bent', '↪️', 'កោង / ខូចរាង', 'Bent / out of shape'],
    ['coat', '🎨', 'របកថ្នាំ / ស្រទាប់', 'Coating peeled'],
    ['pack', '📦', 'វេចខ្ចប់រហែក', 'Packing torn'],
    ['wrong', '❌', 'ទំនិញខុស', 'Wrong item'],
    ['other', '❓', 'ផ្សេងៗ', 'Other'],
  ];
  const dmgName = k => { const d = DMG.find(x => x[0] === k); return d ? d[1] + ' ' + t(d[2], d[3]) : (k || ''); };
  // unit of the damaged qty (Kim, 31 Oct 2026: "pcs, t, bundle, m, etc.")
  const DMG_UOM = ['Kg', 'PCS', 't', 'Bundle', 'm', 'Coil', 'Roll', 'Sheet', 'Box'];
  const dmgUoms = () => { const s = {}; DATA.forEach(r => (r.items || []).forEach(i => { if (i.dmgUom && !DMG_UOM.includes(i.dmgUom)) s[i.dmgUom] = 1; })); return DMG_UOM.concat(Object.keys(s).sort()); };
  const dmgEn = k => { const d = DMG.find(x => x[0] === k); return d ? d[3] : (k || ''); };
  // damage types typed in by users (Kim, 31 Oct 2026: "allow user to add new type of damage")
  const dmgCustom = () => { const s = {}; DATA.forEach(r => (r.items || []).forEach(i => { if (i.dmgType && !DMG.some(d => d[0] === i.dmgType)) s[i.dmgType] = 1; })); return Object.keys(s).sort(); };
  const MAX_DMG_PH = 10;

  // ------------------------------------------------------------------ data (demo)
  let DATA = [];
  function seed() {
    const out = []; const base = new Date(); base.setHours(0, 0, 0, 0);
    const rows = [
      // daysAgo, start, minutes, items [plan line, arrival kg, GR diff, damaged qty, damage type], men, owner, carrier
      [0, '-420', 48, [[0, 32520, 0]], 3, '3PL', 'FOXS'],
      [0, '-330', 62, [[1, 23550, -120, 1, 'dent'], [6, 18400, 0]], 2, 'ISI', ''],
      [0, '-200', 35, [[21, 25000, 0]], 4, '3PL', 'Queen Legacy'],
      [0, '-52', null, [[18, 41200]], 3, '3PL', 'Srong Sal'],
      [0, '-25', null, [[3, 36230]], 2, 'ISI', ''],
      [1, '07:30', 55, [[2, 40000, 0]], 3, '3PL', 'FOXS'],
      [1, '09:10', 71, [[4, 26140, 0], [11, 12830, 0]], 2, 'ISI', ''],
      [1, '11:00', 40, [[19, 38900, -500, 2, 'rust']], 4, '3PL', 'Chroek Kimheng'],
      [1, '14:30', 55, [[5, 40000, 0]], 2, 'ISI', ''],
      [2, '08:00', 50, [[7, 40000, 0]], 3, '3PL', 'FOXS'],
      [2, '10:45', 90, [[7, 40000, 0]], 2, '3PL', 'Srong Sal'],
      [3, '07:50', 58, [[8, 38000, 0]], 3, 'ISI', ''],
      [3, '09:30', 64, [[15, 40000, -50]], 3, '3PL', 'Srong Sal'],
      [4, '08:15', 52, [[15, 40000, 0]], 3, '3PL', 'Queen Legacy'],
      [4, '10:00', 75, [[16, 39000, -600, 1, 'edge']], 2, 'ISI', ''],
    ];
    rows.forEach((x, i) => {
      const d = new Date(base); d.setDate(d.getDate() - x[0]);
      let start = x[1];
      // today's rows are placed relative to now so the demo always looks live
      if (start[0] === '-') { const s = new Date(Math.max(base.getTime(), Date.now() + (+start) * 60000)); start = hm(s); }
      const end = x[2] == null ? '' : hm(new Date(d.getTime() + (toMin(start) + x[2]) * 60000));
      const p0 = PLAN[x[3][0][0]];
      out.push(Object.assign(header(p0), {
        id: 'IB' + ymd(d).slice(2).replace(/-/g, '') + '-' + pad(i + 1), truck: PLATES[i % PLATES.length], dn3pl: 'DN-' + (26100 + i * 7),
        items: x[3].map(it => Object.assign(item(PLAN[it[0]]), { arrQty: it[1], grQty: end ? it[1] + (it[2] || 0) : '', dmgQty: end ? it[3] || 0 : '', dmgType: it[4] || '', dmgUom: it[3] ? 'Kg' : '', dmgPh: it[3] ? ['sample', 'sample'] : [] })),
        date: ymd(d), start, end, manpower: x[4], owner: end ? x[5] : '', carrier: x[6],
        remark: i === 10 ? 'រង់ចាំស៊ីរ៉ង់ / waited for crane' : '', ph: { front: 'sample', load: 'sample', doc: 'sample' }, warehouse: ['A1', 'A2', 'I1'][i % 3], site: p0.site || '', by: i % 3 ? 'Sokha (Storekeeper)' : 'Dara (Checker)',
      }));
    });
    return out;
  }
  // the greyed fields copied from the plan
  function header(p) { return { po: p.po, inbound: p.inbound, ref: p.ref, supplier: p.supplier, eta: p.eta, uom: UL(p) }; }
  // One truck can bring several POs (Kim, 11 Nov 2026): r.pos lists them, each item keeps its PO, r.po = "PO1, PO2" for display.
  function npo(v) { return String(v == null ? '' : v).replace(/\s+/g, '').toUpperCase().replace(/^PO/, ''); }   // as in Kim's Excel, no "PO" (13 Nov 2026)
  const posOf = r => (r.pos && r.pos.length ? r.pos : String(r.po || '').split(/\s*,\s*/)).map(npo).filter(Boolean);
  function syncPos(r) { const ps = []; r.items.forEach(i => { const x = itemPo(i, r); if (x && ps.indexOf(x) < 0) ps.push(x); }); r.pos = ps; r.po = ps.join(', '); }
  const itemPo = (i, r) => npo(i.po) || posOf(r)[0] || '';
  const multi = r => posOf(r).length > 1;
  function headerOf(pos) {
    const ls = pos.map(po => PLAN.find(x => x.po === po)).filter(Boolean), j = k => Array.from(new Set(ls.map(l => l[k]).filter(Boolean))).join(', ');
    return { po: pos.join(', '), pos: pos.slice(), inbound: j('inbound'), ref: j('ref'), supplier: j('supplier'), eta: ls.length ? ls[0].eta : '', uom: UL(ls[0]) };
  }
  // Batch scan (Kim, 19 Nov 2026, option A): each batch in the Incoming Plan's Batch column is one plan line
  const HAS_BATCH = () => PLAN.some(x => x.batch);
  // Arrival Qty starts with the Kg left on the plan line (Incoming Plan column F), Kim 19 Nov 2026
  const kgLeft = p => { try { return left(p, F && F.id) || ''; } catch (e) { return ''; } };
  function item(p) { return { po: p.po, inbound: p.inbound, material: p.material, batch: p.batch || '', desc: p.desc, poQty: p.kg, pcs: p.pcs, arrQty: kgLeft(p), grQty: '', dmgQty: '', dmgType: '', dmgUom: '', dmgPh: [] }; }
  // kg already arrived (being unloaded) or received against one plan line
  const recvd = (po, mat, skip, b) => DATA.filter(r => r.id !== skip).reduce((s, r) => s + (r.items || []).filter(i => i.material === mat && itemPo(i, r) === po && (!b || i.batch === b)).reduce((a, i) => a + (+(r.end ? i.grQty : i.arrQty) || 0), 0), 0);
  const left = (x, skip) => Math.max(0, x.kg - recvd(x.po, x.material, skip, x.batch));
  // a PO is pending while any of its lines still has kg to receive
  const pendingLines = (po, skip) => PLAN.filter(x => x.po === po && left(x, skip) > 0);
  const pendingPOs = skip => VPOS().filter(po => pendingLines(po, skip).length);
  // Live: everything comes from the Apps Script in one "boot" call and is kept on the phone, so the app opens at once.
  let USER = null;
  let REPC = null;   // from the Apps Script (boot.reportCols); an old script: this device's choice
  window.TC_ADMIN = () => DEMO || !!(USER && USER.admin);   // shared ⚙️ Columns tool (table-cols.js)
  function applyBoot(d) {
    setPlan(d.plan || []); DATA = d.receipts || []; USER = d.user || null;
    if (d.plates && d.plates.length) PLATES = d.plates;
    if (d.carriers && d.carriers.length) CARRIERS = d.carriers;
    LISTS = d.lists || [];
    ARRIVALS = d.arrivals || [];   // an older Apps Script sends none
    WAREHOUSES = d.warehouses || [];   // an older Apps Script sends none: the Entrance box is then hidden
    SITES = d.sites || []; ALLS = !!d.allSites;   // an older Apps Script sends none: no warehouse split
    REPC = d.reportCols && d.reportCols.length ? d.reportCols : null;   // an older Apps Script sends none
    fixSite();
  }
  function load() {
    if (!DEMO) { try { const b = JSON.parse(get('ib_boot') || 'null'); if (b) applyBoot(b); else setPlan([]), DATA = []; } catch (e) { setPlan([]); DATA = []; } return; }
    ARRIVALS = [{ no: 'WB-DEMO-1', date: today(), time: '09:12', truck: '3E-7465', company: 'SRONG SAL', vessel: 'MV HAI PHONG 08', pos: [], kg: 41250 },
      { no: 'WB-DEMO-2', date: today(), time: '08:55', truck: '3A-2399', company: 'S.V (SENG LINDA)', vessel: 'MV ORIENT 12', pos: [], kg: 33230 }];
    const s = get('ib_demo_v5');
    if (s) { try { const o = JSON.parse(s); if (o.day === today()) { DATA = o.rows; return; } } catch (e) { /* reseed */ } }
    DATA = seed(); save();
  }
  function save() {
    if (DEMO) set('ib_demo_v5', JSON.stringify({ day: today(), rows: DATA }));
    else set('ib_boot', JSON.stringify({ plan: PLAN, receipts: DATA, plates: PLATES, carriers: CARRIERS, user: USER, lists: LISTS, warehouses: WAREHOUSES, sites: SITES, allSites: ALLS }));
  }
  const canEdit = r => DEMO || (USER && (USER.admin || USER.reviewer || USER.fixer || r.byEmail === USER.email));

  // ------------------------------------------------------------------ Apps Script (same sign-in as every iSteel app)
  const TOKEN_KEY = 'fr_id_token';
  function claims() {
    try { return JSON.parse(decodeURIComponent(escape(atob((get(TOKEN_KEY) || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); }
    catch (e) { return null; }
  }
  const signedIn = () => { const c = claims(); return !!(c && c.exp * 1000 > Date.now() + 60000); };
  const msgOf = e => { const s = String(e || 'Error'); const m = s.match(/^([A-Z_]+):\s*([\s\S]*)$/); const txt = m ? m[2] : s; const p = txt.split(' || '); return { code: m ? m[1] : '', text: t(p[1] || p[0], p[0]) }; };
  async function api(action, payload) {
    let data;
    try {
      const res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: get(TOKEN_KEY), payload: payload || {} }) });
      data = await res.json();
    } catch (e) {
      throw Object.assign(new Error(t('មិនអាចភ្ជាប់អ៊ីនធឺណិត។ សូមព្យាយាមម្តងទៀត។', 'No connection. Please try again.')), { code: 'NET' });
    }
    if (!data.ok) { const m = msgOf(data.error); throw Object.assign(new Error(m.text), { code: m.code }); }
    if (data.session) set(TOKEN_KEY, data.session);
    return data.data;
  }
  const formOpen = () => /^#\/(new|edit\/|plan-)/.test(location.hash);
  let lastBoot = '';
  // quiet = background refresh: redraws only when something changed, and keeps the scroll position
  // small pill above the tabs: Updating… / ✓ time of the last good update / ⚠️ not updated (tap to retry)
  let syncAt = +(get('ib_boot_at') || 0), syncBusy = false, syncFrom = 0;
  function paintSync(err) {
    if (DEMO) return;
    let el = document.getElementById('sync');
    if (!el) { el = document.createElement('button'); el.id = 'sync'; el.type = 'button'; el.onclick = () => refresh(); document.body.appendChild(el); }
    const hm = syncAt ? new Date(syncAt).toTimeString().slice(0, 5) : '–', old = !syncAt || Date.now() - syncAt > 3 * 60000;
    const slow = syncBusy && Date.now() - syncFrom > 15000;   // still waiting: show it, the old data stays on screen meanwhile
    el.className = 'sync' + (slow ? ' busy bad' : syncBusy ? ' busy' : err || old ? ' bad' : '');
    el.textContent = syncBusy ? '🔄 ' + t('កំពុងធ្វើបច្ចុប្បន្នភាព…', 'Updating…') + (slow ? ' ' + hm : '')
      : err || old ? '⚠️ ' + t('ទិន្នន័យម៉ោង ', 'Data from ') + hm + (typeof err === 'string' ? ' · ' + err : '') + ' · ' + t('ចុចដើម្បីធ្វើថ្មី', 'tap to refresh')
      : '✓ ' + hm;
  }
  setInterval(() => paintSync(), 15000);
  async function refresh(quiet) {
    if (DEMO) return;
    if (syncBusy && Date.now() - syncFrom < 95000) return;   // an answer lost while the phone slept no longer blocks refresh
    syncBusy = true; syncFrom = Date.now(); paintSync();
    try {
      const d = await api('boot'), json = JSON.stringify(d);
      syncAt = Date.now(); set('ib_boot_at', String(syncAt)); syncBusy = false; paintSync();
      if (quiet === true && json === lastBoot) return;
      lastBoot = json;
      applyBoot(d); save();
      if (formOpen()) paintTabs('');
      else if (quiet === true && window.LIVE) LIVE.keep(screen);
      else screen();
    } catch (e) {
      syncBusy = false; paintSync(e.name === 'AbortError' || /abort/i.test(e.message) ? t('គ្មានចម្លើយ', 'no answer') : e.message || true);
      if (e.code === 'AUTH' || e.code === 'NOACCESS') { set('ib_boot', null); showBlocked(e); return; }
      if (quiet === true) throw e;
      toast(e.message);
    }
  }
  function showBlocked(e) {
    $('#view').innerHTML = `<div class="card done"><div class="emoji">🔒</div><h2>${e.code === 'AUTH' ? t('សូមចូលគណនីនៅទំព័រដើម', 'Please sign in on the home menu') : t('មិនទាន់មានសិទ្ធិ', 'No access yet')}</h2>
      <p>${esc(e.message)}</p><a class="btn ok" href="../">${t('ទៅទំព័រដើម', 'Go to the home menu')}</a></div>`;
  }
  // photos saved in Drive come back as small thumbnails, fetched only when a screen shows them
  const THUMBS = {};
  let thumbBusy = false;
  async function loadThumbs() {
    if (DEMO || thumbBusy) return;
    const ids = Array.from(new Set($$('[data-fid]').map(el => el.dataset.fid))).filter(id => !(id in THUMBS));
    if (!ids.length) return;
    thumbBusy = true;
    try {
      const got = await api('photos', { ids: ids.slice(0, 20) });
      ids.forEach(id => { THUMBS[id] = got[id] || ''; });
      $$('[data-fid]').forEach(el => { const u = THUMBS[el.dataset.fid]; if (u) el.outerHTML = `<img src="${u}" alt="" data-zoom data-full="${esc(el.dataset.fid)}">`; });
    } catch (e) { /* offline: keep the placeholders */ }
    thumbBusy = false;
    if ($$('[data-fid]').some(el => !(el.dataset.fid in THUMBS))) loadThumbs();
  }
  // tap a photo to see it big (Kim, 2 Nov 2026); full size comes from Drive, the thumbnail shows meanwhile
  const FULL = {};
  function zoom(img) {
    const bg = document.createElement('div');
    bg.className = 'zoom-bg';
    bg.innerHTML = `<img src="${img.src}" alt=""><button type="button" class="icon-btn zoom-x" aria-label="${esc(t('បិទ', 'Close'))}">✕</button>`;
    const big = bg.querySelector('img'), id = img.dataset.full;
    const onKey = e => { if (e.key === 'Escape') close(); };
    const close = () => { document.removeEventListener('keydown', onKey); bg.remove(); };
    bg.onclick = close;
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    if (id && !DEMO) {
      if (FULL[id]) big.src = FULL[id];
      else { bg.classList.add('loading'); api('photo', { id }).then(d => { if (d && d.url) { FULL[id] = d.url; big.src = d.url; } }).catch(() => {}).finally(() => bg.classList.remove('loading')); }
    }
  }
  document.addEventListener('click', e => {
    const img = e.target.closest && e.target.closest('img[data-zoom]');
    if (!img || img.closest('label')) return;   // photo boxes in the form still open the camera
    e.preventDefault(); e.stopPropagation(); zoom(img);
  }, true);
  const byId = id => DATA.find(r => r.id === id);
  const isLive = r => r.start && !r.end;

  // ------------------------------------------------------------------ chrome
  function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { el.hidden = true; }, 2400); }
  function paintStatic() { $$('[data-km]').forEach(el => { el.textContent = t(el.dataset.km, el.dataset.en); }); }
  function paintTabs(r) { $$('.tab[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === r)); const n = VD().filter(isLive).length; const c = $('#liveCount'); c.textContent = n; c.hidden = !n; const pt = $('#planTab'); pt.hidden = !canPlan(); $('.tabs').classList.toggle('five', canPlan()); }
  const view = html => { $('#view').innerHTML = html; window.scrollTo(0, 0); const m = $('main'); if (m) m.scrollTop = 0; loadThumbs(); paintCards(); };

  const lessBadge = () => `<span class="badge less">⬇ ${t('ទទួលខ្វះ', 'Received less')}</span>`;
  function badges(r) {
    const b = [];
    if (isLive(r)) b.push(`<span class="badge live">⏱ ${t('កំពុងទម្លាក់', 'Unloading')}</span>`);
    else b.push(`<span class="badge ok">✅ ${t('រួចរាល់', 'Done')}</span>`);
    if (r.noPo) b.push(`<span class="badge nopo">⏳ ${t('មិនទាន់មាន PO', 'PO pending')}</span>`);
    if (isDamaged(r)) b.push(`<span class="badge dmg">⚠️ ${t('ខូចខាត', 'Damaged')} ${fmt(tot(r, 'dmgQty'))}</span>`);
    if (isLess(r)) b.push(lessBadge());
    return b.join(' ');
  }
  const ownerTxt = r => r.owner === 'ISI' ? t('ឡាន ISI', 'ISI truck') : '3PL' + (r.carrier ? ' · ' + r.carrier : '');
  function itemHTML(r) {
    const m = spentMin(r), its = r.items || [];
    return `<a class="item${isLive(r) ? ' live' : ''}" href="#/r/${r.id}">
      <div class="top"><span class="id">🚛 ${esc(r.truck)}</span>${isLive(r) ? `<span class="timer${m > 60 ? ' slow' : ''}" data-timer="${r.id}">${clock(m)}</span>` : `<span>${badges(r)}</span>`}</div>
      <div class="ttl">${r.noPo && !its.length ? '⏳ ' + t('មិនទាន់មាន PO · ត្រូវបន្ថែមក្រោយ', 'No PO yet · to be added later') : esc(its[0] ? its[0].desc : '')}${its.length > 1 ? ` <small class="il">+${its.length - 1} ${t('មុខទៀត', 'more')}</small>` : ''}</div>
      <div class="meta">${esc(posOf(r).join(", "))} · ${esc(r.supplier)}</div>
      <div class="meta">${esc(ownerTxt(r))} · <b>${esc(fmt(r.end ? tot(r, 'grQty') : tot(r, 'arrQty')))} ${esc(r.uom)}</b> · ${esc(r.start)}${r.end ? '–' + esc(r.end) : ''} · 👷 ${esc(r.manpower)}</div>
      ${isLive(r) ? `<div class="meta">${badges(r)}</div>` : ''}
      ${r.end && r.dnPaper ? `<div class="meta">📄 ${t('DN លើក្រដាស', 'Paper DN')} <b>${fmt(r.dnPaper.total)}</b> ${r.dnPaper.total === +r.dnQty ? `<span class="dnok">✓</span>` : `<span class="dnbad">⚠️ ${r.dnQty ? t('បានវាយ ', 'typed ') + fmt(r.dnQty) : t('មិនទាន់វាយ', 'not typed')}</span>`}</div>` : r.end && DNB[r.id] ? `<div class="meta">📄 ${t('កំពុងអានរូប DN…', 'Reading the DN photo…')}</div>` : r.end && DNERR[r.id] ? `<div class="meta dnbad">📄 ${esc(DNERR[r.id])}</div>` : ''}
      <div class="scline" data-sc="${esc(r.id)}"></div>
    </a>`;
  }

  // ------------------------------------------------------------------ Today
  // Kim, 6 Dec 2026: the big New goods receipt button is hidden for now; every truck is received from the scale list. Set true to bring it back (Kim will say when).
  const SHOW_NEW_BTN = false;
  function renderHome() {
    paintTabs('home');
    const td = VD().filter(r => r.date === today());
    const live = VD().filter(isLive), done = td.filter(r => r.end);
    const tn = done.reduce((s, r) => s + tons(r), 0);
    const avg = done.length ? done.reduce((s, r) => s + spentMin(r), 0) / done.length : null;
    view(siteBar() + `
      ${SHOW_NEW_BTN || DEMO ? `<button class="btn ok big new-btn" id="newBtn">＋ ${t('ទទួលទំនិញថ្មី', 'New goods receipt')}</button>` : ''}` + tomorrowBar() + `
      ${waitBox()}
      <div class="stats">
        <a class="stat go" href="#/log" data-go="today"><small>${t('ឡានថ្ងៃនេះ', 'Trucks today')}</small><b>${td.length}</b></a>
        <a class="stat go" href="#/log" data-go="live"><small>${t('កំពុងទម្លាក់', 'Unloading now')}</small><b>${live.length}</b></a>
        <a class="stat go" href="#/log" data-go="todaydone"><small>${t('បានទទួល', 'Received')}</small><b>${fmt(tn, 1)}<em>t</em></b></a>
        <a class="stat go" href="#/log" data-go="todaydone"><small>${t('រយៈពេលមធ្យម', 'Avg time')}</small><b>${avg == null ? '–' : fmt(avg)}<em>${t('នាទី', 'min')}</em></b></a>
      </div>
      <div class="head2"><h2>⏱ ${t('កំពុងទម្លាក់ឥឡូវនេះ', 'Unloading now')}</h2></div>
      <div class="list">${live.length ? live.map(itemHTML).join('') : `<div class="empty">${t('គ្មានឡានកំពុងទម្លាក់', 'No truck unloading')}</div>`}</div>
      <div class="head2"><h2>✅ ${t('រួចរាល់ថ្ងៃនេះ', 'Done today')}</h2><a class="link" href="#/log">${t('មើលទាំងអស់', 'See all')} ›</a></div>
      <div class="list">${done.length ? done.slice().reverse().map(itemHTML).join('') : `<div class="empty">${t('មិនទាន់មាន', 'None yet')}</div>`}</div>`);
    if ($('#newBtn')) $('#newBtn').onclick = () => { if (F && F.scaleNo && !F.id) F = null; location.hash = '#/new'; };
    bindWait();
    bindGo();
  }
  // Trucks on the scale, waiting to be received (Kim, 17 Nov 2026, mockup A): weighed in at the Truck Scale with Unload ticked
  let WQ = '', WF = get('ib_wait_f') || 'all';   // WF: filter chips Inbound / Outbound / All (Kim, 9 Dec 2026)
  const dirOf = a => a.remark === 'Outbound' ? 'out' : a.remark === 'Scrap' ? 'scrap' : 'in';
  const waitList = () => {
    const got = {}; DATA.forEach(r => { if (r.scaleNo) got[r.scaleNo] = 1; });
    const q = WQ.toLowerCase();
    return ARRIVALS.filter(a => !got[a.no]).filter(a => WF === 'all' || dirOf(a) === WF).filter(a => !q || [a.truck, a.company, a.vessel].concat(a.pos, a.pos.map(po => (PLAN.find(x => x.po === npo(po)) || {}).supplier || ''), vesPOs(a.vessel).map(x => x.po + ' ' + x.supplier))
      .join(' ').toLowerCase().includes(q)).sort((x, y) => (y.date + y.time).localeCompare(x.date + x.time));
  };
  // Vessel No. of a receipt (Kim, 17 Nov 2026: shown in place of Ref. No., greyed): from the scale, else the plan
  const vesOf = r => r.vessel || (PLAN.find(x => posOf(r).indexOf(x.po) >= 0 && x.vessel) || {}).vessel || '';
  const vesPOs = v => { const o = []; if (v) PLAN.forEach(x => { if (x.vessel === v && !o.some(y => y.po === x.po)) o.push({ po: x.po, supplier: x.supplier }); }); return o; };
  const waitRows = () => { const l = waitList(); return l.length ? l.map(a => `<a class="wtr" href="#/newtk/${encodeURIComponent(a.no)}"><span class="wt1"><b class="pl">${esc(a.truck)}</b><span class="ves">${a.remark === 'Outbound' ? '⬆️ Outbound' : a.remark === 'Scrap' ? '♻️ Scrap' : '⬇️ Inbound'}</span>${a.vessel ? `<span class="ves">🚢 ${esc(a.vessel)}</span>` : `<span class="ves none">🚫 ${t('គ្មានលេខកប៉ាល់', 'No Vessel Number')}</span>`}</span><span class="rcv">📥 ${t('ទទួល', 'Receive')}</span>
      <small>${esc(a.company || '–')}</small><small>⚖️ ${a.date === today() ? '' : showDate(a.date) + ' '}${esc(a.time)}${a.kg ? ' · ' + fmt(a.kg) + ' kg' : ''}</small></a>`).join('')
      : `<div class="empty">${t('រកមិនឃើញ', 'Nothing found')}</div>`; };
  function waitBox() {
    const got = {}; DATA.forEach(r => { if (r.scaleNo) got[r.scaleNo] = 1; });
    const n = ARRIVALS.filter(a => !got[a.no]).length;
    const cnt = k => ARRIVALS.filter(a => !got[a.no] && (k === 'all' || dirOf(a) === k)).length;
    if (!n) return SHOW_NEW_BTN || DEMO ? '' : `<section class="waitbox none"><h3>⚖️ ${t('គ្មានឡានក្នុងបញ្ជីថ្លឹង', 'No truck in the scale list')}</h3><p>${t('បើឡានមិនមាននៅទីនេះ មានន័យថាឡានមិនបានទៅជញ្ជីងទីមួយទេ។ សូមឲ្យឡានត្រឡប់ទៅជញ្ជីងវិញ។', 'If the truck is not here, it did not go to the first scale. Send the truck back to the scale.')}</p></section>`;
    // Hide / Show the list (Kim, 19 Nov 2026), remembered on this phone
    const hid = get('ib_wait_hide') === '1';
    return `<section class="waitbox${hid ? ' hid' : ''}"><h3>⚖️ ${t('ឡានថ្លឹងរួច រង់ចាំទទួល', 'Trucks on the scale, to receive')} <span class="c">${n}</span>
      <button type="button" class="whide" id="wHide">${hid ? '👁 ' + t('បង្ហាញ', 'Show') : '🙈 ' + t('លាក់', 'Hide')}</button></h3>
      ${hid ? '' : `<div class="wfil">${[['in', '⬇️ ' + t('ចូល', 'Inbound')], ['out', '⬆️ ' + t('ចេញ', 'Outbound')], ['all', t('ទាំងអស់', 'All')]].map(x => `<button type="button" class="wf${WF === x[0] ? ' on' : ''}" data-wf="${x[0]}">${x[1]} <b>${cnt(x[0])}</b></button>`).join('')}</div>
      <label class="search"><span aria-hidden="true">🔍</span><input type="search" id="wq" value="${esc(WQ)}" placeholder="${esc(t('ស្វែងរក៖ ផ្លាកលេខ, PO, អ្នកផ្គត់ផ្គង់', 'Search: plate, PO, supplier'))}" autocomplete="off"></label>
      <div id="wlist">${waitRows()}</div>`}</section>`;
  }
  function bindWait() { const h = $('#wHide'); if (h) h.onclick = () => { set('ib_wait_hide', get('ib_wait_hide') === '1' ? '0' : '1'); const b = h.closest('.waitbox'); if (b) { b.outerHTML = waitBox(); bindWait(); } };
    $$('[data-wf]').forEach(b => { b.onclick = () => { WF = b.dataset.wf; set('ib_wait_f', WF); const bx = b.closest('.waitbox'); if (bx) { bx.outerHTML = waitBox(); bindWait(); } }; });
    const q = $('#wq'); if (q) q.oninput = () => { WQ = q.value; $('#wlist').innerHTML = waitRows(); }; }
  // Receive a truck from the scale: step 1 opens with the truck, company and vessel already filled
  const TK_TRIED = {};
  function renderFromScale(no) {
    const started = DATA.find(r => r.scaleNo === no);
    if (started) { location.replace('#/r/' + started.id); return; }   // already received: open its receipt
    const a = ARRIVALS.find(x => x.no === no);
    // opened from the Telegram link: the truck is newer than the data kept on the phone, so fetch first (Kim, 17 Nov 2026)
    if (!a && !DEMO && !TK_TRIED[no]) {
      TK_TRIED[no] = 1; paintTabs('');
      view(`<div class="card empty"><div class="spinner"></div><p>⚖️ ${t('កំពុងបើកឡានពីជញ្ជីង…', 'Opening the truck from the scale…')}</p></div>`);
      const here = location.hash;
      refresh().then(() => { if (location.hash === here) renderFromScale(no); });
      return;
    }
    if (!a) { toast(t('រកមិនឃើញឡាននេះ ឬបានទទួលរួច', 'Truck not found or already received')); location.hash = '#/today'; return; }
    F = blank(); F.scaleNo = a.no; F.vessel = a.vessel || ''; F.company = a.company || ''; F.truck = a.truck; ownerFromScale(F);
    const ps = vesPOs(a.vessel).map(x => x.po).filter(po => pendingPOs().indexOf(po) >= 0);
    if (ps.length === 1 && !HAS_BATCH()) pickPOs(ps);
    location.replace('#/new');
  }

  // ------------------------------------------------------------------ Log
  let LQ = '', LF = 'all', LFROM = '', LTO = '';   // Log date range (Kim, 6 Nov 2026)
  function renderLog() {
    paintTabs('log');
    const q = LQ.toLowerCase();
    const F = { all: () => true, today: r => r.date === today(), todaydone: r => r.date === today() && !!r.end, live: isLive, done: r => !!r.end, dmg: isDamaged, less: isLess,
      period: r => !!r.end && r.date >= sumFrom() };
    const rows = VD().filter(F[LF]).filter(r => (!LFROM || r.date >= LFROM) && (!LTO || r.date <= LTO)).filter(r => !q || [r.po, r.inbound, r.ref, r.supplier, r.dn3pl, r.truck, r.carrier, r.owner, r.remark].concat((r.items || []).map(i => i.material + ' ' + i.desc)).join(' ').toLowerCase().includes(q))
      .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
    let last = '', html = '';
    rows.forEach(r => { if (r.date !== last) { last = r.date; html += `<div class="daylabel">${r.date === today() ? t('ថ្ងៃនេះ', 'Today') + ' · ' : ''}${showDate(r.date)}</div>`; } html += itemHTML(r); });
    // Option D filter header, same as the Truck Scale Report (Kim, 13 Nov 2026)
    const chips = [['all', t('ទាំងអស់', 'All')], ['today', t('ថ្ងៃនេះ', 'Today')]].concat(LF === 'todaydone' ? [['todaydone', t('✅ ថ្ងៃនេះ', '✅ Today')]] : [], LF === 'period' ? [['period', '📊 ' + sumLabel()]] : [],
      [['live', t('⏱ កំពុងទម្លាក់', '⏱ Unloading')], ['done', t('✅ រួចរាល់', '✅ Done')], ['dmg', t('⚠️ ខូចខាត', '⚠️ Damaged')], ['less', t('⬇ ទទួលខ្វះ', '⬇ Received less')]]);
    view(`<div class="fb-wrap">${FB.head('log', `📋 ${t('កំណត់ត្រាទទួលទំនិញ', 'Receiving log')}`, `<button class="fb-btn" id="xls" type="button">${FB.xl} Excel</button>`, () => { LQ = ''; LF = 'all'; LFROM = LTO = ''; renderLog(); })}
      ${FB.panel('log', FB.range('lFrom', 'lTo', LFROM, LTO) + FB.show('lGo') + FB.seg(chips, LF, 'f', true) + FB.search('q', t('ស្វែងរក៖ PO, សម្ភារៈ, ផ្លាកលេខ, DN', 'Search: PO, material, plate, DN'), LQ))}</div>
      <div class="list">${html || `<div class="empty">${t('រកមិនឃើញ', 'Nothing found')}</div>`}</div>
`);
    // trucks finished today that were never read (finished before this feature, or the reading failed once): read them now, one by one
    rows.filter(r => !DEMO && r.end && r.date >= ymd(new Date(Date.now() - 3 * 864e5)) && r.ph && r.ph.doc && !r.dnPaper && !DNB[r.id] && !DNTRY[r.id]).slice(0, 4).forEach(r => { DNTRY[r.id] = 1; dnCheck(r.id); });
    const qi = $('#q'); qi.oninput = () => { LQ = qi.value; const pos = qi.selectionStart; renderLog(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
    $$('[data-f]').forEach(b => { b.onclick = () => { LF = b.dataset.f; renderLog(); }; });
    $('#lFrom').onchange = e => { LFROM = e.target.value; if (LTO && LFROM > LTO) LTO = LFROM; renderLog(); };
    $('#lTo').onchange = e => { LTO = e.target.value; if (LFROM && LTO < LFROM) LFROM = LTO; renderLog(); };
    $('#lGo').onclick = () => { LFROM = $('#lFrom').value; LTO = $('#lTo').value; if (LFROM && LTO && LFROM > LTO) { const x = LFROM; LFROM = LTO; LTO = x; } renderLog(); };
    // Download Excel = Kim's summary report template filled for the dates shown (Kim, 6 Nov 2026); old Apps Script: the CSV log
    $('#xls').onclick = () => (DEMO ? toast(t('សាកល្បង៖ កម្មវិធីពិតនឹងទាញយក Excel', 'Demo: the real app downloads Excel')) : sumReport(rows.filter(r => r.end), 'xlsx', $('#xls'), () => exportCsv(rows)));
  }
  // Summary report for the selected dates (Kim, 6 Nov 2026), in the style of the IB Goods Receipt Report:
  // navy headings, ISI STEEL logo, bilingual section titles. Opens a print page; "Save as PDF" makes the file.
  // Made by the Apps Script from Kim's Excel template in the report template folder (Kim, 6 Nov 2026).
  // Demo, or an Apps Script without the 'summary' action: the built-in print page below.
  async function sumReport(rows, fmt, b, old) {
    if (!rows.length) { toast(t('គ្មានឡានទទួលរួចក្នុងថ្ងៃទាំងនេះ', 'No finished trucks in these dates')); return; }
    if (DEMO) { rangeReport(rows); return; }
    busy(b, true, t('កំពុងធ្វើរបាយការណ៍… (10–30 វិនាទី)', 'Making the report… (10–30 s)'));
    try {
      const x = await api('summary', { ids: rows.map(r => r.id), from: LFROM, to: LTO, site: SITE || '', fmt });
      const bytes = Uint8Array.from(atob(x.b64), ch => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: x.mime || (fmt === 'pdf' ? 'application/pdf' : 'application/octet-stream') }));
      const a = document.createElement('a'); a.href = url; a.download = x.name; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      if (/Unknown action/i.test(e.message || '')) { toast(t('Apps Script ចាស់៖ ទាញយក CSV ជំនួស', 'Old Apps Script: downloading the CSV instead')); (old || (() => rangeReport(rows)))(); }
      else toast('⚠️ ' + oldScript(e));
    }
    busy(b, false);
  }
  function rangeReport(rows) {
    if (!rows.length) { toast(t('គ្មានឡានទទួលរួចក្នុងថ្ងៃទាំងនេះ', 'No finished trucks in these dates')); return; }
    rows = rows.slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const two = (km, en) => `${km} · ${en}`, v = x => (x === '' || x == null ? '-' : esc(x));
    const ds = rows.map(r => r.date).sort(), from = LFROM || ds[0], to = LTO || ds[ds.length - 1];
    const tn = rows.reduce((s, r) => s + tons(r), 0), arr = rows.reduce((s, r) => s + tot(r, 'arrQty'), 0) / 1000, po = rows.reduce((s, r) => s + tot(r, 'poQty'), 0) / 1000;
    const dmgR = rows.filter(isDamaged), lessR = rows.filter(isLess), isi = rows.filter(r => r.owner === 'ISI').length;
    const short = lessR.reduce((s, r) => s + (r.items || []).filter(isLessItem).reduce((a, i) => a + (+i.arrQty - +i.grQty), 0), 0) / 1000;
    const avgM = rows.reduce((s, r) => s + spentMin(r), 0) / rows.length;
    const tr = rows.filter(r => prod(r) != null), manH = tr.reduce((s, r) => s + spentMin(r) / 60 * r.manpower, 0);
    const avgP = manH ? tr.reduce((s, r) => s + tons(r), 0) / manH : null;
    const sup = {}; rows.forEach(r => { const k = r.supplier || '-'; const o = sup[k] || (sup[k] = { n: 0, t: 0, d: 0 }); o.n++; o.t += tons(r); if (isDamaged(r)) o.d++; });
    const kv = q => `<table class="kv">${q.map(x => `<tr><th>${x[0]}</th><td>${x[1]}</td><th>${x[2]}</th><td>${x[3]}</td></tr>`).join('')}</table>`;
    const dmgItems = [].concat.apply([], dmgR.map(r => (r.items || []).filter(i => +i.dmgQty > 0).map(i => ({ r, i }))));
    const logo = 'https://isteel-app.pages.dev/icons/isi-steel-logo.png', trk = n => n + (n === 1 ? ' truck' : ' trucks');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Goods Receipt Summary ${showDate(from)} - ${showDate(to)}</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Khmer:wght@400;700&display=swap" rel="stylesheet">
<style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:11px/1.45 Arial,'Noto Sans Khmer',sans-serif;color:#011e41;margin:0;padding:16px}
.head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #011e41;padding-bottom:8px;margin-bottom:10px}.head b{font-size:16px}.head img{height:46px}
h4{background:#011e41;color:#fff;padding:4px 8px;margin:14px 0 6px;font-size:12px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #b9c3cf;padding:3px 6px;text-align:left;vertical-align:top}
.kv th{background:#d4e1f5;width:20%}.kv td{width:30%}.lst th{background:#d4e1f5;font-size:10px}.lst td{font-size:10px}.n{text-align:right}.tot td{font-weight:bold;background:#f2f5f9}
.bad{color:#b3261e;font-weight:bold}.foot{margin-top:14px;color:#6b7a8c;font-size:9px;text-align:center}.noprint{text-align:right;margin-bottom:8px}.noprint button{font:inherit;font-size:13px;padding:6px 14px;background:#011e41;color:#fff;border:0;border-radius:6px;cursor:pointer}
@media print{.noprint{display:none}body{padding:0}}</style></head><body>
<div class="noprint"><button onclick="print()">🖨 Print / Save as PDF</button></div>
<div class="head"><div><b>ISI STEEL · GOODS RECEIPT SUMMARY REPORT</b><br>របាយការណ៍សង្ខេបការទទួលទំនិញ<br>${showDate(from)} – ${showDate(to)}${SITE ? ' · ' + esc(SITE) : ''}</div><img src="${logo}" alt="ISI STEEL"></div>
<h4>A. ${two('សង្ខេប', 'SUMMARY')}</h4>${kv([
      [two('ឡានទទួលរួច', 'Trucks received'), rows.length, two('ឡាន ISI / 3PL', 'ISI / 3PL trucks'), isi + ' / ' + (rows.length - isi)],
      [two('បរិមាណ PO', 'PO qty'), fmt(po, 1) + ' t', two('បរិមាណមកដល់', 'Arrival qty'), fmt(arr, 1) + ' t'],
      [two('បរិមាណទទួល', 'Received (GR)'), fmt(tn, 1) + ' t', two('ទទួលខ្វះ', 'Received less'), lessR.length ? trk(lessR.length) + ' · ' + fmt(short, 1) + ' t' : 'None'],
      [two('ខូចខាត', 'Damaged'), dmgR.length ? trk(dmgR.length) : 'None', two('រយៈពេលមធ្យម/ឡាន', 'Avg time / truck'), fmt(avgM) + ' min'],
      [two('ផលិតភាពមធ្យម', 'Avg productivity'), avgP == null ? '-' : fmt(avgP, 2) + ' t/person/h', two('អ្នកផ្គត់ផ្គង់', 'Suppliers'), Object.keys(sup).length]])}
<h4>B. ${two('បញ្ជីឡានទទួល', 'RECEIPTS')} (${rows.length})</h4>
<table class="lst"><tr><th>#</th><th>Receipt No.</th><th>Date</th><th>PO</th><th>Supplier</th><th>Truck</th><th>Owner</th><th class="n">Arrival (t)</th><th class="n">GR (t)</th><th class="n">Damaged</th><th class="n">Min</th><th>Remark</th></tr>
${rows.map((r, n) => `<tr><td>${n + 1}</td><td>${esc(r.id)}</td><td>${showDate(r.date)}</td><td>${v(r.po)}</td><td>${v(r.supplier)}</td><td>${v(r.truck)}</td><td>${r.owner === 'ISI' ? 'ISI' : esc(r.carrier || r.owner || '-')}</td><td class="n">${fmt(tot(r, 'arrQty') / 1000, 2)}</td><td class="n">${fmt(tons(r), 2)}${isLess(r) ? ' ⬇' : ''}</td><td class="n${isDamaged(r) ? ' bad' : ''}">${isDamaged(r) ? fmt(tot(r, 'dmgQty')) + ' ' + esc(r.uom || '') : '-'}</td><td class="n">${spentMin(r)}</td><td>${v(r.remark)}</td></tr>`).join('')}
<tr class="tot"><td></td><td colspan="6">${two('សរុប', 'Total')}</td><td class="n">${fmt(arr, 2)}</td><td class="n">${fmt(tn, 2)}</td><td class="n">${dmgR.length || '-'}</td><td class="n">${fmt(avgM)}</td><td></td></tr></table>
<h4>C. ${two('តាមអ្នកផ្គត់ផ្គង់', 'BY SUPPLIER')}</h4>
<table class="lst"><tr><th>Supplier</th><th class="n">Trucks</th><th class="n">GR (t)</th><th class="n">Damaged trucks</th></tr>
${Object.keys(sup).sort((a, b) => sup[b].t - sup[a].t).map(k => `<tr><td>${esc(k)}</td><td class="n">${sup[k].n}</td><td class="n">${fmt(sup[k].t, 2)}</td><td class="n">${sup[k].d || '-'}</td></tr>`).join('')}</table>
${dmgItems.length ? `<h4>D. ${two('ទំនិញខូចខាត', 'DAMAGED ITEMS')}</h4><table class="lst"><tr><th>Receipt No.</th><th>Date</th><th>Material</th><th>Description</th><th class="n">Damaged</th><th>Type</th></tr>
${dmgItems.map(x => `<tr><td>${esc(x.r.id)}</td><td>${showDate(x.r.date)}</td><td>${v(x.i.material)}</td><td>${v(x.i.desc)}</td><td class="n">${fmt(x.i.dmgQty)} ${esc(x.i.dmgUom || x.r.uom || '')}</td><td>${v(dmgEn(x.i.dmgType))}</td></tr>`).join('')}</table>` : ''}
<div class="foot">Generated ${showDate(today())} ${new Date().toTimeString().slice(0, 5)}${USER && USER.name ? ' by ' + esc(USER.name) : ''} · This is a computer-generated document. No signature is required.</div>
<script>window.onload=function(){setTimeout(function(){print()},600)}<\/script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { toast(t('សូមអនុញ្ញាត pop-up ដើម្បីបើករបាយការណ៍', 'Allow pop-ups to open the report')); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }
  // one row per item, in the order of Kim's GOODS RECEIPT LOG
  function exportCsv(rows) {
    const H = ['PO Number', 'Inbound Number', 'Ref. No.', 'Supplier', 'ETA', '3PL DN Number', 'Material', 'Material Description', 'Truck Number/Trailer', 'PO Qty', 'Arrival Qty', 'Actual GR Qty', 'Damaged Qty', 'Damage UoM', 'Damage Type', 'Received Less', 'UoM', 'Receipt Date', 'Start Time', 'End Time', 'Time Spent (min)', 'Productivity (t/person/h)', 'Manpower used to Unload/Receive', 'Truck Owner', 'Entrance', 'Remark', 'Warehouse'];
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const lines = [H.map(q).join(',')];
    rows.forEach(r => (r.items || []).forEach(i => lines.push([
      itemPo(i, r), i.inbound || r.inbound, r.ref, r.supplier, showDate(r.eta), r.dn3pl, i.material, i.desc, r.truck, i.poQty, i.arrQty, i.grQty, i.dmgQty, +i.dmgQty > 0 ? i.dmgUom || r.uom : '', dmgEn(i.dmgType), isLessItem(i) ? 'Yes' : '', r.uom,
      showDate(r.date), r.start, r.end, r.end ? spentMin(r) : '', prod(r) == null ? '' : fmt(prod(r), 2), r.manpower,
      r.owner === 'ISI' ? 'ISI Truck' : r.owner ? '3PL Truck' + (r.carrier ? ' (' + r.carrier + ')' : '') : '', r.warehouse || '', r.remark,
    ].map(q).join(','))));
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
      a.download = 'Goods_Receipt_Log.csv'; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { toast(t('ទាញយកមិនបាន', 'Download failed')); }
  }

  // ------------------------------------------------------------------ form
  // Step 1 (arrival): pick a pending PO, tick the items on this truck, type arrival qty, 3PL DN no., truck, 3 photos.
  // Step 2 (finish): actual GR qty + damaged qty per item (damage type + up to 6 photos), owner, manpower.
  let F = null;
  const PHOTOS = [
    ['front', '🚛', 'រូបថតមុខឡាន (ឃើញផ្លាកលេខ)', 'Front of truck (plate visible)'],
    ['load', '📦', 'រូបថតទំនិញពេញឡាន', 'Full load on the truck'],
    ['doc', '📄', 'រូបថតឯកសារ (Packing List)', 'Shipping document (Packing List)'],
  ];
  function blank() { return { id: '', po: '', pos: [], inbound: '', ref: '', supplier: '', eta: '', dn3pl: '', truck: '', items: [], uom: 'Kg', date: today(), start: '', end: '', manpower: '', owner: '', carrier: '', remark: '', warehouse: '', site: SITE || '', ph: {} }; }
  const pickBtn = (id, v, cls, isNew) => `<button type="button" class="picker${cls || ''}" id="${id}"><span class="${v ? '' : 'pph'}">${esc(v || t('— ជ្រើសរើស —', '— Select —'))}${v && isNew ? ` <small class="new-tag">${t('ថ្មី', 'New')}</small>` : ''}</span><span class="pk-ic" aria-hidden="true">🔍</span></button>`;
  // entrances of one warehouse (Warehouse List tab: Warehouse | Entrance | Description); old tabs have no warehouse = all
  const ents = site => WAREHOUSES.filter(w => !w.site || !site || w.site === site);
  const whName = c => { const w = WAREHOUSES.find(x => x.code === c); return c ? c + (w && w.desc ? ' · ' + w.desc : '') : ''; };
  // voice note on the remark (Kim, 30 Oct 2026: kept for Khmer transcription later). F.voice = new recording (data URL) or the saved file id.
  const voiceHTML = r => r.voice
    ? `<div class="vrow"><button type="button" class="btn sm" id="vPlay">▶️ ${t('ស្តាប់សំឡេង', 'Play voice note')}</button><button type="button" class="btn sm ghost" id="vDel">🗑 ${t('លុប', 'Delete')}</button></div><audio id="vAudio" controls hidden></audio>`
    : `<button type="button" class="btn sm" id="vRec">🎤 ${t('ថតសំឡេង', 'Record voice')}</button> <small class="il" id="vTime"></small>`;
  const grey = (lbl, v) => `<div class="field"><label class="f">${lbl}</label><input class="in ro" value="${esc(v)}" readonly tabindex="-1" placeholder="—"></div>`;
  const phImg = (v, ic) => !v ? `<span class="sam">${ic}<small>${t('ថត', 'Take')}</small></span>`
    : /^data:/.test(v) ? `<img src="${v}" alt="" data-zoom>`
    : v === 'sample' ? `<span class="sam">${ic}<small>${t('គំរូ', 'sample')}</small></span>`
    : THUMBS[v] ? `<img src="${THUMBS[v]}" alt="" data-zoom data-full="${esc(v)}">` : `<span class="sam" data-fid="${esc(v)}">${ic}<small>⏳</small></span>`;
  function phTile(k, ic, km, en) {
    const v = F.ph && F.ph[k];
    return `<label class="shot${v ? ' has' : ''}"><input type="file" accept="image/*" capture="environment" data-ph="${k}" hidden><div class="ph">${phImg(v, v ? ic : '📷')}</div><small>${ic} ${t(km, en)} <span class="req">*</span></small></label>`;
  }
  // the items table: Item | PO Qty | Arrival Qty | Actual GR Qty | Damaged Qty | UoM.
  // Columns that are not asked yet are greyed (arrival: GR + damaged; finish: arrival).
  // Reviewers fix an open (still unloading) receipt: delete item rows, add POs/items (Kim, 17 Nov 2026, mockup)
  const canEditItems = (r, mode) => (mode === 'fin' || mode === 'view') && !!r.id && (isLive(r) ? canPlan() : (mode === 'fin' && !!r.editOn && canFixDone()));
  const EDIT_WHY = [['Forgot an item', 'ភ្លេចមុខទំនិញ', 'Forgot an item'], ['Wrong qty', 'ចំនួនខុស', 'Wrong qty'], ['Wrong PO', 'PO ខុស', 'Wrong PO'], ['Other', 'ផ្សេងៗ', 'Other']];
  const editBar = r => `<section class="card editbar"><div class="edwarn">✏️ ${t('កំពុងកែប្រែការទទួលដែលបានបញ្ចប់។ រាល់ការផ្លាស់ប្តូរត្រូវបានកត់ត្រាជាមួយឈ្មោះ ម៉ោង និងមូលហេតុ។', 'Editing a finished receipt. Every change is saved with your name, time and reason.')}</div>
    <label class="f">${t('មូលហេតុ', 'Reason')} <span class="req">*</span></label><div class="chips" id="edWhy">${EDIT_WHY.map(x => `<button type="button" class="chip${r.editReason === x[0] ? ' on' : ''}" data-why="${x[0]}">${t(x[1], x[2])}</button>`).join('')}</div></section>`;
  let EDIT_GO = null;   // { id, act: 'add' | 'del', n } from the receipt page, done once the edit form is open
  function itemsTable(r, mode) {
    // Kim, 19 Nov 2026: Arrival Qty = received qty (no Actual GR column); Damaged Qty is typed at Start unloading.
    // Old receipts with a GR different from the arrival still show the GR column on the receipt page.
    const showGr = mode === 'view' && r.items.some(i => i.grQty !== '' && i.grQty != null && +i.grQty !== +i.arrQty);
    const cs = showGr ? 4 : 3, de = mode === 'arr' || (mode === 'fin' && (canPlan() || (!!r.editOn && canFixDone())));
    const cell = (i, n, k, on) => on ? `<span class="qwrap"><button type="button" class="calcb" data-calc="${n}:${k}" aria-label="${esc(t('ម៉ាស៊ីនគិតលេខ', 'Calculator'))}">🧮</button><input class="qin" data-it="${n}" data-k="${k}" inputmode="decimal" value="${esc(i[k])}" placeholder="0"></span>`
      : `<span class="qro">${i[k] === '' || i[k] == null ? '—' : fmt(i[k])}</span>`;
    const ed = canEditItems(r, mode), canDel = ed && r.items.length > 1;
    const mp = multi(r); let lastPo = null;
    const rows = r.items.map((i, n) => {
      const less = isLessItem(i), dm = +i.dmgQty > 0;
      let head = '';
      if (mp && itemPo(i, r) !== lastPo) {
        lastPo = itemPo(i, r); const ls = r.items.filter(x => itemPo(x, r) === lastPo), l = PLAN.find(x => x.po === lastPo);
        head = `<tr class="porow"><td colspan="${cs}"><b>📄 ${esc(lastPo)}</b>${l && l.supplier ? ' · ' + esc(l.supplier) : ''} <small>${ls.length} ${t('មុខ', 'items')} · ${fmt(ls.reduce((a, x) => a + (+(x.grQty === '' || x.grQty == null ? x.arrQty : x.grQty) || 0), 0))} ${esc(r.uom)}</small></td></tr>`;
      }
      let out = `<tr class="nmrow${less ? ' lessrow' : ''}"><td colspan="${cs}" class="nm">${i.batch ? `<span class="bbadge">✅ ${esc(i.batch)}</span>` : ''}<b>${n + 1}. ${esc(i.desc)}</b>${i.isNew || i.addedAt ? ` <span class="newtag">${t('ថ្មី', 'NEW')}</span>` : i.editedAt ? ` <span class="newtag ed">${t('បានកែ', 'Edited')}</span>` : ''}<small><b class="pono">PO ${esc(itemPo(i, r))}</b> · ${esc(i.material)}${i.pcs ? ' · ' + esc(i.pcs) + ' PCS' : ''} · <span class="poq">${t('ចំនួន (PO)', 'PO Qty')} ${fmt(i.poQty)} ${esc(r.uom)}</span></small>${less ? ` ${lessBadge()} <small class="il">${fmt(i.grQty - i.arrQty)}</small>` : ''}${mode === 'arr' ? `<button type="button" class="rm" data-rm="${n}" aria-label="remove">✕</button>` : ''}${i.isNew ? ` <span class="newpill">${t('ថ្មី', 'New')}</span>` : ''}${canDel ? `<button type="button" class="rmrow" data-rmask="${n}" aria-label="${esc(t('លុបជួរនេះ', 'Delete row'))}">🗑</button>` : ''}${canDel && r.delAsk === n ? `<div class="rmask"><b>🗑 ${t('លុបជួរនេះ?', 'Delete this row?')}</b><button type="button" class="btn sm" data-rmno>${t('បោះបង់', 'Cancel')}</button><button type="button" class="btn sm danger" data-rm="${n}">${t('លុប', 'Delete')}</button></div>` : ''}</td></tr>
        <tr class="qrow${less ? ' lessrow' : ''}">
        <td class="n c2">${cell(i, n, 'arrQty', mode === 'arr' || (mode === 'fin' && (canPlan() || (!!r.editOn && canFixDone()))))}</td>
        <td class="n c3">${cell(i, n, 'grQty', mode === 'fin')}</td>
        <td class="n c4">${cell(i, n, 'dmgQty', de)}</td>
        <td class="u c5"><span class="qro">${esc(r.uom)}</span></td></tr>`;
      if (dm) {
        const ph = i.dmgPh || [];
        out += `<tr class="dmgrow"><td colspan="${cs}">
          <div class="dmgbox">
            <label class="f">⚠️ ${t('ប្រភេទខូចខាត', 'Damage type')}${de ? ' <span class="req">*</span>' : ''}</label>
            ${de ? pickBtn('dt' + n, i.dmgType ? dmgName(i.dmgType) : '') : `<b>${esc(dmgName(i.dmgType) || '–')}</b>`}
            <label class="f mt">📏 ${t('ឯកតាខូចខាត', 'Damage UoM')}${de ? ' <span class="req">*</span>' : ''}</label>
            ${de ? pickBtn('du' + n, i.dmgUom || '') : `<b>${esc(fmt(i.dmgQty) + ' ' + (i.dmgUom || r.uom))}</b>`}
            <label class="f mt">📷 ${t('រូបថតការខូចខាត', 'Damage photos')} <small class="il">${ph.length}/${MAX_DMG_PH}</small>${de ? ' <span class="req">*</span>' : ''}</label>
            <div class="photos">${ph.map((v, j) => `<div class="ph">${phImg(v, '⚠️')}${de ? `<button type="button" data-delph="${n}:${j}" aria-label="remove">✕</button>` : ''}</div>`).join('')}${de && ph.length < MAX_DMG_PH ? `<label class="ph add"><input type="file" accept="image/*" multiple data-dph="${n}" hidden>📷</label>` : ''}</div>
          </div></td></tr>`;
      }
      return head + out;
    }).join('');
    const sum = k => fmt(tot(r, k));
    return `<div class="tblwrap"><table class="itbl${showGr ? '' : ' nogr'}">
      <thead><tr><th class="n c2">${t('ចំនួន (ដល់)', 'Arrival Qty')}</th><th class="n c3">${t('ទទួល', 'Actual GR Qty')}</th><th class="n c4">${t('ខូចខាត', 'Damaged Qty')}</th><th class="u c5">${t('ឯកតា', 'UoM')}</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="${cs}" class="tl">${t('សរុប', 'Total')} · ${r.items.length} ${t('មុខ', 'items')} · <span class="poq">${t('ចំនួន (PO)', 'PO Qty')} ${sum('poQty')} ${esc(r.uom)}</span></td></tr><tr><td class="n">${sum('arrQty')}</td><td class="n c3">${sum('grQty')}</td><td class="n c4">${sum('dmgQty')}</td><td class="u">${esc(r.uom)}</td></tr></tfoot>
    </table></div>`;
  }
  // Scale net vs the kg typed here (Kim, 14 Nov 2026): the Truck Scale ticket of the same plate (same day, or overnight / one
  // letter off like the Gate vs Scale page) is read with the user's sign-in; red when the kg differ. Nothing is saved.
  const SC_URL = (window.SC_CONFIG || {}).API_URL;
  const SCK = {};   // receipt date -> { at, tickets, err }
  const kgOf = r => Math.round((r.items || []).reduce((a, i) => a + (+(i.grQty === '' || i.grQty == null ? i.arrQty : i.grQty) || 0), 0));
  async function scaleTickets(d) {
    const c = SCK[d]; if (c && (c.p || Date.now() - c.at < 120000)) return c.p || c;
    const add = n => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const p = (async () => {
      try {
        const res = await fetch(SC_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'scList', token: get(TOKEN_KEY), payload: { from: add(-1), to: add(1), all: true } }) });
        const data = await res.json();
        if (!data.ok) throw new Error(msgOf(data.error).text);
        return (SCK[d] = { at: Date.now(), tickets: data.data.tickets || [] });
      } catch (e) { return (SCK[d] = { at: Date.now(), tickets: [], err: e.message }); }
    })();
    SCK[d] = { p };
    return p;
  }
  function scaleMatch(r, tickets) {
    if (!window.GSCORE) return null;
    const me = { id: r.id || 'new', truck: r.truck, date: r.date || today(), start: r.start, end: r.end, items: r.items, uom: r.uom, status: r.status };
    const w = GSCORE.match([me], tickets, me.date, me.date).find(x => x.ib === me && x.sc);
    return w ? { t: w.sc, st: w.st } : null;
  }
  function scaleHtml(r, c) {
    if (!c) return `<div class="scbox wait">⚖️ ${t('កំពុងរកប័ណ្ណជញ្ជីង…', 'Looking for the scale ticket…')}</div>`;
    if (c.err) return `<div class="scbox wait">⚖️ ${t('អានជញ្ជីងមិនបាន', 'Scale not available')}: ${esc(c.err)}</div>`;
    const m = scaleMatch(r, c.tickets);
    if (!m) return `<div class="scbox wait">⚖️ ${t('មិនទាន់មានប័ណ្ណជញ្ជីងសម្រាប់ ', 'No scale ticket yet for ')}${esc(r.truck || '–')}</div>`;
    const net = Math.round(+m.t.net || 0), kg = kgOf(r), diff = kg - net, bad = Math.abs(diff) > SC_TOL;
    return `<div class="scbox ${bad ? 'bad' : 'ok'}">
      <div class="scrow"><span>⚖️ ${t('ជញ្ជីង (Net)', 'Scale net')}</span><b>${fmt(net)} Kg</b></div>
      <div class="scrow"><span>📦 ${t('បញ្ចូលនៅទីនេះ', 'Entered here')}</span><b>${fmt(kg)} Kg</b></div>
      <div class="scrow big"><span>${bad ? '⚠️ ' + t('ខុសគ្នា', 'Difference') : '✅ ' + t('ត្រូវគ្នា (±' + SC_TOL + ' Kg)', 'OK (±' + SC_TOL + ' Kg)')}</span><b>${(diff > 0 ? '+' : '') + fmt(diff) + ' Kg'}</b></div>
      <small>${t('ប័ណ្ណ', 'Ticket')} <a class="sclink" href="../scale/#/t/${encodeURIComponent(m.t.no)}">${esc(m.t.no)} ↗</a> · ${esc(m.t.plate)}${m.st === 'typo' ? ' · ' + t('ផ្លាកលេខខុសគ្នាបន្តិច សូមពិនិត្យ', 'plate typed a little differently, please check') : ''}</small></div>`;
  }
  // the same check on every truck card (Kim, 14 Nov 2026: "so that users notice and take action")
  const SC_TOL = 100;   // GR kg within ±100 Kg of the scale net is fine: green, no action (Kim, 17 Nov 2026)
  function cardLine(r, c) {
    const m = c && !c.err && scaleMatch(r, c.tickets); if (!m) return '';
    const net = Math.round(+m.t.net || 0), diff = kgOf(r) - net;
    return Math.abs(diff) > SC_TOL ? `<span class="scbad">⚠️ ${t('ជញ្ជីង', 'Scale')} ${fmt(net)} Kg · ${t('ខុសគ្នា', 'Difference')} ${diff > 0 ? '+' : ''}${fmt(diff)} Kg</span>`
      : `<span class="scok">✅ ${t('ជញ្ជីង', 'Scale')} ${fmt(net)} Kg${diff ? ` · ${diff > 0 ? '+' : ''}${fmt(diff)} Kg` : ''}</span>`;
  }
  function paintCards() {
    const els = $$('[data-sc]'); if (!els.length || (!SC_URL && !DEMO)) return;
    const byDay = {};
    els.forEach(el => { const r = byId(el.dataset.sc); if (r && r.truck) (byDay[r.date || today()] = byDay[r.date || today()] || []).push([el, r]); });
    Object.keys(byDay).forEach(d => {
      const fill = c => byDay[d].forEach(([el, r]) => { if (el.isConnected) el.innerHTML = cardLine(r, c); });
      if (DEMO) { byDay[d].forEach(([el, r], n) => { const net = Math.round((r.items || []).reduce((a, i) => a + (+i.arrQty || 0), 0)) + (n % 2 ? 0 : 350);
        el.innerHTML = cardLine(r, { tickets: [{ no: 'DEMO', plate: r.truck, type: 'In', status: 'Done', t1: d + 'T' + (r.start || '08:00') + ':00', w1: 50000, w2: 50000 - net, net }] }); }); return; }
      const c = SCK[d]; if (c && !c.p) fill(c);
      scaleTickets(d).then(fill);
    });
  }
  // fills #scBox; the finish form calls it again as the GR qty is typed
  function paintScale(r) {
    const box = $('#scBox'); if (!box) return;
    if (DEMO) { const kg = Math.round((r.items || []).reduce((a, i) => a + (+i.arrQty || 0), 0)); box.innerHTML = scaleHtml(r, { tickets: [{ no: 'DEMO-1', plate: r.truck, type: 'In', status: 'Done', t1: (r.date || today()) + 'T' + (r.start || '08:00') + ':00', w1: 40000, w2: 40000 - kg - 350, net: kg + 350 }] }); return; }
    if (!SC_URL || !r.truck) { box.innerHTML = ''; return; }
    const c = SCK[r.date || today()];
    box.innerHTML = scaleHtml(r, c && !c.p ? c : null);
    scaleTickets(r.date || today()).then(x => { const b = $('#scBox'); if (b && b.dataset.for === (r.id || 'new')) b.innerHTML = scaleHtml(r === F ? F : r, x); });
  }
  const siteLocked = r => !!(r.site && (r.id ? !(USER && (USER.admin || USER.reviewer)) && !DEMO : SITE));
  // Truck Company comes from the weigh scale and decides the truck owner + 3PL company (Kim, 17 Nov 2026: owner buttons removed)
  const coOf = r => String(r.company || (ARRIVALS.find(a => a.no === r.scaleNo) || {}).company || '').trim();
  function ownerFromScale(r) {
    const co = coOf(r); if (!co) return;
    r.company = co;
    if (/^ISI\b|ISI STEEL/i.test(co)) { r.owner = 'ISI'; r.carrier = ''; return; }
    const lc = co.toLowerCase(), m = CARRIERS.find(x => x.toLowerCase() === lc) || CARRIERS.find(x => lc.indexOf(x.toLowerCase()) >= 0 || x.toLowerCase().indexOf(lc) >= 0);
    r.owner = '3PL'; r.carrier = m || co; r.newCarrier = !m; if (!m && CARRIERS.indexOf(co) < 0) CARRIERS.push(co);
  }
  // no company on the receipt yet: take it from today's scale ticket of this plate, then hide the owner buttons
  function paintCo(r) {
    if (coOf(r) || !r.truck || (!SC_URL && !DEMO)) return;
    const put = c => {
      const m = c && !c.err && scaleMatch(r, c.tickets), co = m && String(m.t.company || '').trim(); if (!co || r !== F) return;
      r.company = co; ownerFromScale(r);
      const el = $('#coBox input'); if (el) el.value = co;
      const ob = $('#ownBox'); if (ob) ob.remove();
    };
    if (DEMO) return;
    scaleTickets(r.date || today()).then(put);
  }
  // A truck with no PO (Kim, 20 Dec 2026): unload first, add the PO and items afterwards
  const noPoBox = r => `<div class="nopobox">⏳ <b>${t('គ្មាន PO ឥឡូវ', 'No PO yet')}</b><small>${t('ទម្លាក់ និងបញ្ចប់ជាមុន។ អ្នកមើលខុសត្រូវនឹងបន្ថែម PO និងទំនិញក្រោយ។', 'Unload and finish first. A supervisor adds the PO and items afterwards.')}</small>${r.id ? '' : `<a class="link small" href="#" id="noPoOff">${t('ត្រឡប់ទៅជ្រើស PO', 'Back to choosing a PO')}</a>`}</div>`;
  const noPoLink = () => `<a class="link small" href="#" id="noPoOn">⏳ ${t('ឡានគ្មាន PO — ចាប់ផ្តើមទម្លាក់ជាមុន', 'Truck has no PO — start unloading first')}</a>`;
  function batchCard(r, mode) {
    return `<section class="card"><h2>📦 ${t('ស្កេនលេខ Batch', 'Scan batch numbers')}</h2>
      <div class="scanrow"><input class="in" id="bscan" placeholder="${esc(t('ស្កេន ឬវាយលេខ Batch…', 'Scan or type the batch no.…'))}" autocapitalize="characters" autocomplete="off" enterkeyhint="done"><button type="button" class="scanb" id="bCam" aria-label="${esc(t('ស្កេន', 'Scan'))}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M16 8v8"/></svg></button></div>
      <p class="hint">${t('ស្កេនម្តងមួយ — Batch ដែលត្រូវនឹងផែនការ នឹងបង្ហាញខាងក្រោម', 'One at a time: batches found in the Incoming Plan appear below')}</p>
      ${(r.badB || []).map((b, n) => `<div class="bbad"><b>⚠️ ${esc(b)}</b><small>${badWhy(b)}</small><button type="button" data-bbad="${n}" aria-label="remove">✕</button></div>`).join('')}
      ${r.items.length ? `<div class="row2">${grey(t('លេខ PO', 'PO Number'), r.po)}${grey(t('លេខកប៉ាល់', 'Vessel No.'), vesOf(r))}</div>${itemsTable(r, mode)}` : ''}
      <a class="link small" href="#" id="manPo">${t('ឬជ្រើស PO ដោយដៃ', 'or choose the PO by hand')}</a> ${noPoLink()}</section>`;
  }
  // Why a scanned batch was not taken (Kim, 26 Nov 2026: "why the app say there is no batch?")
  function badWhy(b) {
    const same = x => String(x || '').trim().toUpperCase() === b;
    const ps = PLAN.filter(x => same(x.batch));
    if (!ps.length) return t('មិនមានក្នុងផែនការទំនិញចូល (ឬ Kg = 0)', 'Not in the Incoming Plan (or its Kg is 0)');
    if (SITE && ps.every(x => x.site && x.site !== SITE)) return t('ផែនការសម្រាប់ ', 'Planned for ') + esc(ps[0].site);
    const rc = DATA.filter(r => r.id !== F.id && (r.items || []).some(i => same(i.batch))).map(r => r.id);
    return t('បានទទួលរួចហើយ', 'Already received') + (rc.length ? ' · ' + esc(rc.join(', ')) : '');
  }
  function addBatch(code) {
    collect();
    const c = String(code || '').trim().toUpperCase(), same = x => String(x || '').trim().toUpperCase() === c;
    const el = $('#bscan'); if (el) el.value = '';
    if (!c) return;
    // one batch can sit on several plan rows (e.g. one per PO): every row with Kg left comes in (Kim, 19 Nov 2026)
    const ls = PLAN.filter(x => same(x.batch) && left(x, F.id) > 0 && (!SITE || !x.site || x.site === SITE))
      .filter(x => !F.items.some(i => same(i.batch) && itemPo(i, F) === x.po && i.material === x.material));
    if (!ls.length && F.items.some(i => same(i.batch))) { toast('⚠️ ' + c + t(' បានស្កេនរួច', ' already scanned')); return; }
    if (ls.length && F.items.length && UL(ls[0]) !== (F.uom || 'Kg')) { toast('⚠️ ' + c + ' · ' + UL(ls[0]) + t(' ខុសឯកតាពី ', ' is a different UoM from ') + (F.uom || 'Kg') + t(' — ទទួលលើឡានផ្សេង', ': receive it on another truck')); return; }
    if (!ls.length) {
      F.badB = (F.badB || []).filter(x => x !== c).concat([c]); if (navigator.vibrate) navigator.vibrate(200);
    } else {
      ls.slice(0, 10).forEach(l => F.items.push(item(l))); syncPos(F); Object.assign(F, headerOf(F.pos), { uom: UL(ls[0]) }); if (!F.site && ls[0].site) F.site = ls[0].site;
      toast('✅ ' + c + ' · ' + ls[0].desc + (ls.length > 1 ? ' · ' + ls.length + ' PO' : ''));
    }
    renderForm(F.id); setTimeout(() => { const b = $('#bscan'); if (b) b.focus(); }, 0);
  }
  // DN total unit chosen from a dropdown (Kg / Ton / PC, Kim 14 Dec 2026). No conversion: compared only when it is the receipt unit.
  const DN_UNITS = ['Kg', 'Ton', 'PC'];
  const dnUnit = r => r.dnUom || r.uom || 'Kg';
  // DN total vs the Arrival Qty of the items: green when equal, red with the gap (Kim, 19 Nov 2026)
  function dnCmp(r, short) {
    const a = tot(r, 'arrQty'), d0 = +r.dnQty;
    if (!(d0 > 0)) return '';
    const d = d0;
    if (dnUnit(r) !== (r.uom || 'Kg')) return short ? '' : `<p class="hint">DN <b>${fmt(d0)} ${esc(dnUnit(r))}</b> · ${t('ឯកតាខុសគ្នា មិនប្រៀបធៀប', 'different unit, not compared')}</p>`;   // the arrival total is not shown before the DN total is typed, so nobody copies it (Kim, 28 Nov 2026)
    const g = Math.round((a - d) * 1000) / 1000;
    if (r.dnPaper && r.dnPaper.total && r.dnPaper.total !== d0) return short ? `<span class="dnbad">⚠️ ${t('ខុសពី DN ក្រដាស', 'Not the paper DN')}</span>` : '';   // the paper says something else: never show Matches (Kim, 28 Nov 2026)
    const tag = g === 0 ? `<span class="dnok">✓ ${t('ត្រូវគ្នា', 'Matches')}</span>` : `<span class="dnbad">${g > 0 ? '+' : ''}${fmt(g)} ${esc(r.uom)}</span>`;
    return short ? tag : `<p class="hint">${t('ចំនួនមកដល់សរុប', 'Total arrival qty')}: <b>${fmt(a)} ${esc(r.uom)}</b> · DN <b>${fmt(d0)}</b> ${tag}</p>`;
  }
  // Paper DN check (Kim, 28 Nov 2026): the DN photo is read by a free vision model on the server; the written total is
  // shown next to the total typed here. Only a warning, nothing is blocked.
  const DNB = {}, DNERR = {}, DNRUN = {}, DNTRY = {};
  function dnPaperHtml(r) {
    const p = r.dnPaper, d = +r.dnQty;
    if (p) {
      const g = Math.round((p.total - d) * 1000) / 1000;
      const tag = g === 0 ? `<span class="dnok">✓ ${t('ដូចអ្វីដែលបានវាយ', 'Same as typed')}</span>`
        : `<span class="dnbad">⚠️ ${t('បានវាយ ', 'Typed ')}${fmt(d)} · ${t('ខុសគ្នា ', 'differs ')}${g > 0 ? '−' : '+'}${fmt(Math.abs(g))}</span>`;
      const note = p.sure === false ? '❓ ' + t('AI មិនប្រាកដ', 'AI not sure') + ' ' : !p.written ? t('(បូកពីជួរ)', '(added up from the lines)') : p.sum && p.sum !== p.total ? t('(ជួរបូកបាន ', '(lines add up to ') + fmt(p.sum) + ')' : '';
      return `<b>${fmt(p.total)} ${esc(r.uom)}</b> ${tag} <small class="il">${note} ${t('អានដោយ AI · សូមមើលរូប', 'read by AI · check the photo')}</small> <button type="button" class="btn sm" id="dnChk">↻ ${t('អានម្តងទៀត', 'Re-read')}</button>`;
    }
    if (DNB[r.id]) return `<span class="spinner"></span> ${t('កំពុងអានរូប DN…', 'Reading the DN photo…')}`;
    return (DNERR[r.id] ? `<small class="dnbad">${esc(DNERR[r.id])}</small> ` : '') + `<button type="button" class="btn sm" id="dnChk">🔍 ${t('ពិនិត្យរូប DN', 'Check the DN photo')}</button>`;
  }
  async function dnCheck(id, force) {
    const r = byId(id); if (!r || DNB[id] || DEMO) return;
    DNB[id] = 1; DNERR[id] = ''; if (force) r.dnPaper = null; paintDn(id);
    try { const rec = await api('dnCheck', { id: id, force: !!force }); const i = DATA.findIndex(x => x.id === id); if (i >= 0) DATA[i] = Object.assign({}, DATA[i], { dnPaper: rec.dnPaper }); save(); }
    catch (e) { DNERR[id] = /Unknown action/i.test(e.message) ? t('សូម paste Inbound.gs ថ្មី', 'Re-paste Inbound.gs first') : e.message; }
    DNB[id] = 0; paintDn(id);
    if (location.hash === '#/log') renderLog();
  }
  function paintDn(id) {
    const r = byId(id), el = $('#dnPaper'); if (!r || !el || !/^#\/r\//.test(location.hash) || location.hash.slice(4) !== id) return;
    el.innerHTML = dnPaperHtml(r);
    const b = $('#dnChk'); if (b) b.onclick = () => dnCheck(id, true);
  }
  function renderForm(id) {
    paintTabs('');
    if (!F || F.id !== (id || '')) {
      F = id ? JSON.parse(JSON.stringify(byId(id))) : blank();
      // Finish unloading: Actual GR Qty starts with the Arrival Qty (Kim, 31 Oct 2026)
      if (id && isLive(F)) F.items.forEach(i => { if (i.grQty === '' || i.grQty == null) i.grQty = i.arrQty; });
      if (id && !isLive(F) && canFixDone()) F.editOn = true;   // Kim, 1 Dec 2026: reviewers, supervisors and admins can add or change items on a Done receipt, with a reason
      if (id) ownerFromScale(F);
    }
    const r = F, started = !!r.start, editing = !!r.id;
    const lock = editing ? ' off' : '';
    const mode = started ? 'fin' : 'arr';
    const bmode = !editing && !started && HAS_BATCH() && !r.manualPo;
    const pend = [].concat.apply([], posOf(r).map(po => pendingLines(po, r.id)));
    view(`
      <div class="head2"><h2>${editing ? (isLive(r) ? '⏱ ' + t('បញ្ចប់ការទម្លាក់', 'Finish unloading') : '✏️ ' + t('កែប្រែ', 'Edit')) : '＋ ' + t('ទទួលទំនិញថ្មី', 'New goods receipt')}</h2><a class="link" href="${editing ? '#/r/' + r.id : '#/today'}">✕</a></div>

      ${r.scaleNo && !started ? `<div class="fromsc">⚖️ ${t('ពីជញ្ជីង', 'From the scale')}: <b>${esc(r.truck)}</b>${r.company ? ' · ' + esc(r.company) : ''}${r.vessel ? ' · 🚢 ' + esc(r.vessel) : ' · 🚫 ' + t('គ្មានលេខកប៉ាល់', 'No Vessel Number')}</div>` : ''}
      ${editing && r.editOn ? editBar(r) : ''}
      ${started && r.noPo && !r.items.length ? `<section class="card"><h2>📦 ${t('បរិមាណទំនិញ', 'Items')}</h2>${noPoBox(r)}${canEditItems(r, mode) ? `<div class="additrow"><button type="button" class="btn sm ok" id="addIt">＋ ${t('បន្ថែម PO / ទំនិញ', 'Add PO / item')}</button></div>` : ''}</section>` : started ? `<section class="card"><h2>📦 ${t('បរិមាណទំនិញ', 'Items')} <small class="il">${esc(posOf(r).join(", "))}</small></h2>${canEditItems(r, mode) ? `<div class="additrow"><button type="button" class="btn sm ok" id="addIt">＋ ${t('បន្ថែម PO / ទំនិញ', 'Add PO / item')}</button></div>` : ''}${itemsTable(r, mode)}<div id="scBox" data-for="${esc(r.id || 'new')}"></div></section>` : `
      ${r.noPo && !started ? `<section class="card"><h2>📄 ${t('ផែនការទំនិញចូល', 'Incoming plan')}</h2>${noPoBox(r)}</section>` : bmode ? batchCard(r, mode) : `<section class="card"><h2>📄 ${t('ផែនការទំនិញចូល', 'Incoming plan')}</h2>
        <div class="field"><label class="f">${t('លេខ PO', 'PO Number')} <span class="req">*</span> <small class="il">${t('ជ្រើសបានច្រើន PO សម្រាប់ឡានមួយ', 'one or more POs on this truck')}</small></label>
          ${pickBtn('po', r.po, lock)}${r.po || editing ? '' : noPoLink()}</div>
        ${r.po ? `
        <div class="row2">${grey(t('លេខ Inbound', 'Inbound Number'), r.inbound)}${grey(t('លេខកប៉ាល់', 'Vessel No.'), vesOf(r))}</div>
        <div class="field"><label class="f">${t('ទំនិញលើឡាននេះ', 'Items on this truck')} <span class="req">*</span> <small class="il">${pend.length} ${t('មុខមិនទាន់ទទួល', 'pending')}</small></label>
          ${editing ? '' : `<button type="button" class="picker" id="items"><span class="${r.items.length ? '' : 'pph'}">${r.items.length ? '☑️ ' + r.items.length + ' ' + t('មុខបានជ្រើស', 'items chosen') : t('— ជ្រើសទំនិញ (ច្រើនមុខបាន) —', '— Choose items (several allowed) —')}</span><span class="pk-ic" aria-hidden="true">🔍</span></button>`}</div>
        ${r.items.length ? itemsTable(r, mode) : ''}` : ''}
      </section>`}`}

      <section class="card"><h2>🚛 ${t('ឡាន និងរូបថត', 'Truck and photos')}</h2>
        <div class="row2">
          <div class="field"><label class="f">${t('ផ្លាកលេខឡាន / រ៉ឺម៉ក', 'Truck number / trailer')} <span class="req">*</span></label>
            ${pickBtn('truck', r.truck, '', r.newTruck)}</div>
          <div id="coBox">${grey(t('ក្រុមហ៊ុនឡាន', 'Truck company'), coOf(r))}</div>
        </div>
        ${started ? '' : `<div class="shots">${PHOTOS.map(x => phTile(...x)).join('')}</div>`}
      </section>
      ${ents(r.site).length || siteOn() ? `<section class="card"><h2>🏭 ${t('ឃ្លាំង', 'Warehouse')}</h2>
        ${siteOn() ? `<div class="field"><label class="f">${t('ឃ្លាំង', 'Warehouse')} <span class="req">*</span></label>${siteLocked(r) ? `<div class="in ro locked">🏭 ${esc(r.site)} <span>🔒</span></div>` : pickBtn('site', r.site)}</div>` : ''}
        ${ents(r.site).length ? `<div class="field"><label class="f">${t('ច្រកចូល', 'Entrance')} <span class="req">*</span></label>${pickBtn('wh', whName(r.warehouse))}</div>` : ''}</section>` : ''}

      ${started ? `
      <section class="card"><h2>🧾 ${t('ប័ណ្ណដឹកជញ្ជូន (DN) របស់ 3PL', '3PL Delivery Note')}</h2>
        <div class="field"><label class="f">${t('លេខ DN របស់ 3PL', '3PL DN Number')} <span class="req">*</span></label><div class="scanrow"><input class="in" id="dn3pl" value="${esc(r.dn3pl)}" placeholder="DN-..." autocapitalize="characters"><button type="button" class="scanb" id="dnScan" aria-label="${esc(t('ស្កេន', 'Scan'))}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M16 8v8"/></svg></button></div></div>
        <div class="field"><label class="f">${t('បរិមាណសរុបលើ DN', 'Total Qty on the DN')} <span class="req">*</span></label><div class="dnrow"><input class="in" id="dnQty" inputmode="decimal" value="${esc(r.dnQty == null ? '' : r.dnQty)}" placeholder="0"><select class="in dnu" id="dnUom">${[...new Set([r.uom || 'Kg'].concat(DN_UNITS))].map(u => `<option${u === dnUnit(r) ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select></div></div>
        <div id="dnCmp">${dnCmp(r)}</div></section>
      <section class="card"><h2>👷 ${t('ឡាន និងបុគ្គលិកឃ្លាំង', 'Truck owner and manpower')}</h2>
        ${coOf(r) ? '' : `<div class="field" id="ownBox"><label class="f">${t('ម្ចាស់ឡាន', 'Truck owner')} <span class="req">*</span></label>
          <div class="seg" data-seg="own"><button type="button" data-own="ISI" class="${r.owner === 'ISI' ? 'on' : ''}">🏭 ${t('ឡាន ISI', 'ISI truck')}</button><button type="button" data-own="3PL" class="${r.owner === '3PL' ? 'on' : ''}">🚚 ${t('ឡាន 3PL', '3PL truck')}</button></div></div>`}
        <div class="field"><label class="f">${t('ចំនួនបុគ្គលិកឃ្លាំងលើក/ទទួល', 'Manpower to unload/receive')} <span class="req">*</span></label>
          <div class="stepper" id="mpBox"><button type="button" id="mpm">−</button><b id="mp">${esc(r.manpower || '–')}</b><button type="button" id="mpp">＋</button><span class="hint">👷 ${t('នាក់', 'people')}</span></div></div>
      </section>

      <section class="card"><h2>📝 ${t('សំគាល់', 'Remark')}</h2><textarea class="in" id="remark" rows="2">${esc(r.remark)}</textarea>
        <div class="voice" id="voiceBox">${voiceHTML(r)}</div></section>` : `
      <p class="hint">${t('ម៉ោងចាប់ផ្តើមកត់ត្រាដោយស្វ័យប្រវត្តិ ពេលចុចប៊ូតុងខាងក្រោម។ លេខ DN 3PL និងបរិមាណសរុប បំពេញពេលបញ្ចប់។', 'Start time is taken when you tap the button below. The 3PL DN number and total qty are filled at finish.')}</p>`}

      ${!started ? `<button class="btn ok big bigstart" id="startBtn">▶ ${t('ចាប់ផ្តើមទម្លាក់ឥឡូវ', 'Start unloading now')}</button>`
        : isLive(r) ? `<button class="btn big bigstart endbtn" id="endBtn">⏹ ${t('បញ្ចប់ការទម្លាក់ ហើយរក្សាទុក', 'Finish unloading & save')}</button><button class="btn mt" id="saveBtn">💾 ${t('រក្សាទុក (មិនទាន់បញ្ចប់)', 'Save (not finished)')}</button>`
          : `<button class="btn ok big" id="saveBtn">💾 ${t('រក្សាទុក', 'Save')}</button>`}
      <div style="height:16px"></div>`);
    bindForm();
    if (started) paintScale(F);
    if (EDIT_GO && EDIT_GO.id === F.id) { const g = EDIT_GO; EDIT_GO = null;
      if (g.act === 'add' && $('#addIt')) setTimeout(() => $('#addIt').click(), 50);
      if (g.act === 'del' && F.delAsk !== g.n) { F.delAsk = g.n; setTimeout(() => renderForm(F.id), 0); } }
    paintCo(F);
  }
  function collect() {
    ['dn3pl', 'start', 'end', 'remark'].forEach(k => { const el = $('#' + k); if (el) F[k] = el.value.trim(); });
    const dq = $('#dnQty'); if (dq) { const v = dq.value.replace(/,/g, '').trim(); F.dnQty = v === '' ? '' : +v; }
    const du = $('#dnUom'); if (du) F.dnUom = du.value === (F.uom || 'Kg') ? '' : du.value;
    $$('[data-it]').forEach(el => { const v = el.value.replace(/,/g, '').trim(); F.items[+el.dataset.it][el.dataset.k] = v === '' ? '' : +v; });
    if (F.start) F.items.forEach(i => { i.grQty = i.arrQty; });   // received = arrival (Kim, 19 Nov 2026)
  }
  function pickPOs(list) {
    const keep = { manualPo: F.manualPo, id: F.id, dn3pl: F.dn3pl, truck: F.truck, newTruck: F.newTruck, by: F.by, ph: F.ph, date: F.date, manpower: F.manpower, scaleNo: F.scaleNo, vessel: F.vessel, company: F.company, owner: F.owner, carrier: F.carrier, newCarrier: F.newCarrier };
    const old = F.items || [], was = F;
    const b = blank(); const l = PLAN.find(x => x.po === list[0]);
    F = Object.assign(b, list.length ? headerOf(list) : {}, keep);
    if (l && l.site) F.site = l.site;   // the PO's warehouse from the packing list
    // items already chosen stay; a PO with one pending line gets it at once
    list.forEach(po => { const had = old.filter(i => itemPo(i, was) === po), pend = pendingLines(po, F.id); F.items = F.items.concat(had.length ? had : pend.length === 1 ? [item(pend[0])] : []); });
  }
  // photos are shrunk on the phone (long side 1280 px, JPEG) so saving stays fast on 4G
  // photo stamp like the Fuel app (Kim, 2 Nov 2026): navy band under the photo, receipt no. left, ISI STEEL + date/time right
  const TAKEN = new Map();
  function watermark(dataUrl, id, at) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight, band = Math.max(36, Math.round(w * 0.07));
        const c = document.createElement('canvas');
        c.width = w; c.height = h + band;
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        x.fillStyle = '#011e41'; x.fillRect(0, h, w, band);
        const d = new Date((at || Date.now()) + 7 * 3600 * 1000), p = n => String(n).padStart(2, '0');
        const when = p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
        const pad = Math.round(band * 0.35), mid = h + band / 2;
        x.textBaseline = 'middle'; x.fillStyle = '#fff';
        x.font = `700 ${Math.round(band * 0.5)}px system-ui, sans-serif`;
        x.textAlign = 'left'; x.fillText(id, pad, mid);
        x.font = `400 ${Math.round(band * 0.4)}px system-ui, sans-serif`;
        x.textAlign = 'right'; x.fillText('ISI STEEL · ' + when, w - pad, mid);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => reject(new Error('bad image'));
      img.src = dataUrl;
    });
  }
  // a copy of the receipt with the photos taken in this form stamped; saved photos are left as they are
  async function stamped(r, id) {
    const c = JSON.parse(JSON.stringify(r));
    const one = v => TAKEN.has(v) ? watermark(v, id, TAKEN.get(v)).catch(() => v) : Promise.resolve(v);
    if (c.ph) for (const k of Object.keys(c.ph)) c.ph[k] = await one(c.ph[k]);
    for (const i of c.items || []) if (i.dmgPh) i.dmgPh = await Promise.all(i.dmgPh.map(one));
    return c;
  }
  function shrink(file, done) {
    const rd = new FileReader();
    const at = Date.now();
    rd.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 1280 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); const u = c.toDataURL('image/jpeg', 0.72); TAKEN.set(u, at); done(u); }; im.onerror = () => done(rd.result); im.src = rd.result; };
    rd.readAsDataURL(file);
  }
  // tick several items at once (same look as the picker)
  function openMulti(o) {
    const chosen = new Set(o.value);
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet picker-sheet" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
        <div class="sheet-grip"></div>
        <div class="sheet-top"><div class="sheet-h">${esc(o.title)}</div><button type="button" class="icon-btn" data-close aria-label="${esc(t('បិទ', 'Close'))}">✕</button></div>
        <label class="search"><span aria-hidden="true">🔍</span><input type="search" placeholder="${esc(t('ស្វែងរក', 'Search'))}" autocomplete="off" enterkeyhint="search"></label>
        <div class="pick-list"></div>
        <button type="button" class="btn ok big mt" data-done></button></div>`;
    const input = bg.querySelector('input'), list = bg.querySelector('.pick-list'), done = bg.querySelector('[data-done]');
    const close = () => { bg.classList.remove('open'); setTimeout(() => bg.remove(), 200); };
    const norm = v => String(v || '').toLowerCase().replace(/[\s\-.]/g, '');
    const draw = () => {
      const q = norm(input.value);
      const items = o.items.filter(it => !q || norm(it.label).includes(q) || norm(it.sub).includes(q));
      list.innerHTML = items.map(it => `<label class="pick-item mchk${chosen.has(it.value) ? ' on' : ''}"><span><b>${esc(it.label)}</b><small>${esc(it.sub)}</small></span><input type="checkbox" data-v="${esc(it.value)}"${chosen.has(it.value) ? ' checked' : ''}></label>`).join('') || `<div class="empty">${esc(t('រកមិនឃើញ', 'No match'))}</div>`;
      done.textContent = '✓ ' + t('រួចរាល់', 'Done') + ' (' + chosen.size + ')';
    };
    input.oninput = draw;
    list.onchange = e => { const c = e.target.closest('[data-v]'); if (!c) return; if (c.checked) chosen.add(c.dataset.v); else chosen.delete(c.dataset.v); draw(); };
    bg.onclick = e => {
      if (e.target === bg || e.target.closest('[data-close]')) close();
      else if (e.target.closest('[data-done]')) { close(); o.onDone(Array.from(chosen)); }
    };
    document.body.appendChild(bg);
    draw();
    requestAnimationFrame(() => bg.classList.add('open'));
  }
  // required boxes that are still empty get a red border (Kim, 28 Oct 2026); it clears as soon as they are filled
  function markNeed() {
    const r = F, fin = !!r.start;
    const mark = (el, on) => { if (el) el.classList.toggle('need', !!on); };
    mark($('#po'), !r.po && !r.noPo);
    mark($('#bscan'), !r.items.length && !r.noPo);
    mark($('#items'), r.po && !r.items.length);
    mark($('#truck'), !r.truck);
    mark($('#dn3pl'), fin && !r.dn3pl);
    mark($('#dnQty'), fin && !(+r.dnQty > 0));
    mark($('#wh'), ents(r.site).length && !r.warehouse);
    $$('[data-ph]').forEach(inp => mark(inp.closest('.shot'), !(r.ph && r.ph[inp.dataset.ph])));
    $$('[data-it]').forEach(el => { const i = r.items[+el.dataset.it], k = el.dataset.k;
      mark(el, k === 'arrQty' ? !(+i.arrQty > 0) : k === 'grQty' ? (i.grQty === '' || i.grQty == null) : false); });
    r.items.forEach((i, n) => { if (+i.dmgQty > 0) { mark($('#dt' + n), !i.dmgType); mark($('#du' + n), !i.dmgUom); mark($(`[data-dph="${n}"]`) && $(`[data-dph="${n}"]`).closest('.ph'), !(i.dmgPh || []).length); } });
    mark($('.seg[data-seg="own"]'), fin && !r.owner);
    mark($('#mpBox'), fin && !(+r.manpower > 0));
  }
  function bindForm() {
    markNeed();
    const live = () => { collect(); markNeed(); if (F.start && $('#scBox')) paintScale(F); const dc = $('#dnCmp'); if (dc) dc.innerHTML = dnCmp(F); };
    ['dn3pl', 'dnQty'].forEach(k => { const el = $('#' + k); if (el) el.oninput = live; });
    const dsel = $('#dnUom'); if (dsel) dsel.onchange = live;
    $$('[data-it]').forEach(el => { el.oninput = live; });
    const re = () => { collect(); const y = window.scrollY, m = $('main'), my = m ? m.scrollTop : 0; renderForm(F.id); window.scrollTo(0, y); if (m) m.scrollTop = my; };
    const pk = (id, o) => { const b = $('#' + id); if (b && !b.classList.contains('off')) b.onclick = () => { collect(); openPicker(o()); }; };
    const pob = $('#po');
    if (pob && !pob.classList.contains('off')) pob.onclick = () => { collect(); openMulti({ title: t('លេខ PO (ជ្រើសបានច្រើន)', 'PO Number (one or more)'), value: posOf(F),
      items: (vesPOs(F.vessel).length ? pendingPOs(F.id).filter(x => vesPOs(F.vessel).some(y => y.po === x)) : pendingPOs(F.id)).map(x => { const l = PLAN.filter(y => y.po === x); const pl = pendingLines(x, F.id); return { value: x, label: x, sub: l[0].supplier + ' · ETA ' + showEta(l[0].eta) + ' · ' + pl.length + '/' + l.length + t(' មុខមិនទាន់ទទួល', ' lines pending') + ' · ' + fmt(pl.reduce((s, y) => s + left(y, F.id), 0)) + ' ' + UL(pl[0] || l[0]) }; }),
      // then the items list opens at once (Kim, 19 Nov 2026)
      onDone: v => { pickPOs(v); re(); if (v.length && !F.items.length) setTimeout(() => { const b = $('#items'); if (b) b.click(); }, 80); } }); };
    const it = $('#items');
    if (it) it.onclick = () => { collect(); const ps = posOf(F), key = i => itemPo(i, F) + '|' + i.material + '|' + (i.batch || ''); openMulti({ title: t('ទំនិញលើឡាននេះ', 'Items on this truck'), value: F.items.map(key),
      items: [].concat.apply([], ps.map(po => pendingLines(po, F.id).map(x => ({ value: lineKey(x), label: x.desc, sub: (ps.length > 1 ? po + ' · ' : '') + x.material + (x.batch ? ' · ' + x.batch : '') + ' · ' + t('នៅសល់ ', 'left ') + fmt(left(x, F.id)) + ' / ' + fmt(x.kg) + ' ' + UL(x) + (x.pcs ? ' · ' + x.pcs + ' PCS' : '') })))),
      onDone: keys => { const had = {}; F.items.forEach(i => { had[key(i)] = i; }); const at = k => ps.indexOf(k.split('|')[0]);
        F.items = keys.slice().sort((a, b) => at(a) - at(b)).map(k => had[k] || item(lineOf.apply(null, k.split('|')))); re(); } }); };
    $$('[data-rm]').forEach(b => { b.onclick = () => { collect(); F.items.splice(+b.dataset.rm, 1); F.delAsk = null; if (F.id) { F.itemsEdit = true; syncPos(F); } $$('[data-it]').forEach(el => el.removeAttribute('data-it')); re(); }; });
    $$('[data-rmask]').forEach(b => { b.onclick = () => { collect(); F.delAsk = +b.dataset.rmask; re(); }; });
    $$('[data-rmno]').forEach(b => { b.onclick = () => { collect(); F.delAsk = null; re(); }; });
    $$('[data-why]').forEach(b => { b.onclick = () => { collect(); F.editReason = b.dataset.why; re(); }; });
    const notOn = (po, x) => !F.items.some(i => itemPo(i, F) === po && i.material === x.material && (i.batch || '') === (x.batch || ''));
    const ad = $('#addIt');
    if (ad) ad.onclick = () => { collect(); openMulti({ title: t('បន្ថែម PO / ទំនិញ · លេខ PO', 'Add PO / item · PO Number'), value: [],
      items: pendingPOs(F.id).filter(x => pendingLines(x, F.id).some(y => notOn(x, y))).map(x => ({ value: x, label: x,
        sub: ((PLAN.find(y => y.po === x) || {}).supplier || '') + ' · ' + pendingLines(x, F.id).filter(y => notOn(x, y)).length + t(' មុខមិនទាន់ទទួល', ' lines pending') })),
      onDone: ps => { if (!ps.length) return; setTimeout(() => openMulti({ title: t('ទំនិញមិនទាន់ទទួល', 'Pending items'), value: [],
        items: [].concat.apply([], ps.map(po => pendingLines(po, F.id).filter(x => notOn(po, x))
          .map(x => ({ value: lineKey(x), label: x.desc, sub: po + ' · ' + x.material + (x.batch ? ' · ' + x.batch : '') + ' · ' + t('នៅសល់ ', 'left ') + fmt(left(x, F.id)) + ' ' + UL(x) })))),
        onDone: keys => { keys.forEach(k => { const l = lineOf.apply(null, k.split('|')); if (!l) return;
          const it = item(l); it.isNew = true; F.items.push(it); });
          if (keys.length) { F.itemsEdit = true; syncPos(F); } re(); } }), 50); } }); };
    const bs = $('#bscan');
    if (bs) { bs.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addBatch(bs.value); } }; bs.onchange = () => { if (bs.value.trim()) addBatch(bs.value); }; }
    const bc = $('#bCam'); if (bc) bc.onclick = () => { collect(); scanCode(addBatch); };
    $$('[data-bbad]').forEach(b => { b.onclick = () => { collect(); F.badB.splice(+b.dataset.bbad, 1); re(); }; });
    const npOn = $('#noPoOn'); if (npOn) npOn.onclick = e => { e.preventDefault(); collect(); F.noPo = true; F.po = ''; F.pos = []; F.items = []; F.inbound = F.ref = F.supplier = F.eta = ''; re(); };
    const npOff = $('#noPoOff'); if (npOff) npOff.onclick = e => { e.preventDefault(); collect(); F.noPo = false; re(); };
    const mpo = $('#manPo'); if (mpo) mpo.onclick = e => { e.preventDefault(); collect(); F.manualPo = true; re(); };
    const ds = $('#dnScan'); if (ds) ds.onclick = () => { collect(); scanCode(code => { F.dn3pl = code; const el = $('#dn3pl'); if (el) el.value = code; markNeed(); toast('✓ ' + code); }); };
    $$('[data-calc]').forEach(b => { b.onclick = e => { e.preventDefault(); collect(); const [n, k] = b.dataset.calc.split(':'), i = F.items[+n];
      const col = { arrQty: t('ចំនួន (ដល់)', 'Arrival Qty'), grQty: t('ទទួល', 'Actual GR Qty'), dmgQty: t('ខូចខាត', 'Damaged Qty') }[k] || k;
      openCalc(i.desc + ' · ' + col, v => { const el = $(`[data-it="${n}"][data-k="${k}"]`); if (el) el.value = v; i[k] = v; re(); }); }; });
    $$('[data-it]').forEach(el => { el.onchange = re; });
    F.items.forEach((i, n) => pk('dt' + n, () => ({ title: t('ប្រភេទខូចខាត', 'Damage type'), value: i.dmgType ? dmgName(i.dmgType) : '',
      groups: [{ items: DMG.map(d => ({ value: d[1] + ' ' + t(d[2], d[3]), key: d[0] })).concat(dmgCustom().map(x => ({ value: x }))) }],
      addNew: { label: t('បន្ថែមប្រភេទខូចខាតថ្មី', 'Add new damage type'), clean: v => String(v || '').trim().slice(0, 40) },
      onPick: v => { const d = DMG.find(x => x[1] + ' ' + t(x[2], x[3]) === v); i.dmgType = d ? d[0] : v; re(); } })));
    F.items.forEach((i, n) => pk('du' + n, () => ({ title: t('ឯកតាខូចខាត', 'Damage UoM'), value: i.dmgUom || '',
      groups: [{ items: dmgUoms().map(x => ({ value: x })) }],
      addNew: { label: t('បន្ថែមឯកតាថ្មី', 'Add new unit'), clean: v => String(v || '').trim().slice(0, 15) },
      onPick: v => { i.dmgUom = v; re(); } })));
    // camera or gallery; several photos at once, up to MAX_DMG_PH per item (Kim, 30 Oct 2026)
    $$('[data-dph]').forEach(inp => { inp.onchange = () => {
      collect(); const i = F.items[+inp.dataset.dph], room = MAX_DMG_PH - (i.dmgPh || []).length;
      const files = Array.from(inp.files || []).slice(0, Math.max(0, room)); if (!files.length) return;
      if ((inp.files || []).length > room) toast('⚠️ ' + t('រូបថតអតិបរមា ', 'Up to ') + MAX_DMG_PH + t(' សន្លឹក', ' photos'));
      let left = files.length; const urls = [];
      files.forEach((f, k) => shrink(f, url => { urls[k] = url; if (--left === 0) { i.dmgPh = (i.dmgPh || []).concat(urls.filter(Boolean)).slice(0, MAX_DMG_PH); re(); } }));
    }; });
    $$('[data-delph]').forEach(b => { b.onclick = e => { e.preventDefault(); collect(); const [n, j] = b.dataset.delph.split(':'); F.items[+n].dmgPh.splice(+j, 1); re(); }; });
    const plate = v => String(v || '').toUpperCase().replace(/\s+/g, '');
    pk('truck', () => { const used = Array.from(new Set(DATA.map(r => r.truck).concat(PLATES))); return { title: t('ផ្លាកលេខឡាន / រ៉ឺម៉ក', 'Truck number / trailer'), value: F.truck,
      groups: [{ items: used.map(x => ({ value: x })) }], addNew: { label: t('បន្ថែមឡានថ្មី', 'Add new truck'), clean: plate },
      onPick: (v, isNew) => { if (F.truck !== v && !F.scaleNo) F.company = ''; F.truck = v; F.newTruck = !!isNew; re(); } }; });
    pk('carrier', () => ({ title: t('ក្រុមហ៊ុន 3PL', '3PL company'), value: F.carrier,
      groups: [{ items: CARRIERS.map(x => ({ value: x })) }], addNew: { label: t('បន្ថែមក្រុមហ៊ុនថ្មី', 'Add new company'), clean: v => String(v || '').trim() },
      onPick: (v, isNew) => { F.carrier = v; F.newCarrier = !!isNew; if (isNew && CARRIERS.indexOf(v) < 0) CARRIERS.push(v); re(); } }));
    pk('site', () => ({ title: t('ឃ្លាំង', 'Warehouse'), value: F.site, groups: [{ items: SITES.map(x => ({ value: x })) }], onPick: v => { F.site = v; if (!ents(v).some(w => w.code === F.warehouse)) F.warehouse = ''; re(); } }));
    pk('wh', () => ({ title: t('ច្រកចូល', 'Entrance'), value: whName(F.warehouse),
      groups: [{ items: ents(F.site).map(w => ({ value: whName(w.code), key: w.code })) }],
      onPick: v => { const w = WAREHOUSES.find(x => whName(x.code) === v); F.warehouse = w ? w.code : v; re(); } }));
    bindVoice(re);
    $$('[data-own]').forEach(b => { b.onclick = () => { F.owner = b.dataset.own; if (F.owner === 'ISI') F.carrier = ''; re(); }; });
    const mm = $('#mpm'); if (mm) mm.onclick = () => { F.manpower = +F.manpower > 1 ? +F.manpower - 1 : F.manpower; $('#mp').textContent = F.manpower || '–'; markNeed(); };
    const mp = $('#mpp'); if (mp) mp.onclick = () => { F.manpower = (+F.manpower || 0) + 1; $('#mp').textContent = F.manpower; markNeed(); };
    ['start', 'end'].forEach(k => { const el = $('#' + k); if (el) el.onchange = re; });
    $$('[data-ph]').forEach(inp => { inp.onchange = () => { const f = inp.files && inp.files[0]; if (!f) return; collect(); shrink(f, url => { F.ph = Object.assign({}, F.ph, { [inp.dataset.ph]: url }); re(); }); }; });
    const need = () => {
      const miss = [];
      const noPo = F.noPo && !F.items.length;   // PO and items come later
      if (!F.po && !noPo) miss.push(t('លេខ PO', 'PO number'));
      if (!F.items.length) { if (!noPo) miss.push(t('ទំនិញ', 'Items')); }
      else if (F.items.some(i => !(+i.arrQty > 0))) miss.push(t('ចំនួន (ដល់)', 'Arrival Qty'));
      if (!F.truck) miss.push(t('ផ្លាកលេខ', 'Truck number'));
      F.items.forEach(i => { if (i.dmgQty === '' || i.dmgQty == null) i.dmgQty = 0; });
      const dm = F.items.filter(i => +i.dmgQty > 0);
      if (dm.some(i => !i.dmgType)) miss.push(t('ប្រភេទខូចខាត', 'Damage type'));
      if (dm.some(i => !i.dmgUom)) miss.push(t('ឯកតាខូចខាត', 'Damage UoM'));
      if (dm.some(i => !(i.dmgPh || []).length)) miss.push(t('រូបថតខូចខាត', 'Damage photo'));
      if (siteOn() && !F.site) miss.push(t('ឃ្លាំង', 'Warehouse'));
      if (ents(F.site).length && !F.warehouse) miss.push(t('ច្រកចូល', 'Entrance'));
      PHOTOS.forEach(x => { if (!F.ph || !F.ph[x[0]]) miss.push(x[1]); });
      return miss;
    };
    const needFin = () => {
      const miss = need();
      if (!F.dn3pl) miss.push(t('លេខ DN 3PL', '3PL DN Number'));
      if (!(+F.dnQty > 0)) miss.push(t('បរិមាណសរុបលើ DN', 'Total Qty on the DN'));
      if (!F.owner) miss.push(t('ម្ចាស់ឡាន', 'Truck owner'));
      if (!(+F.manpower > 0)) miss.push(t('ចំនួនបុគ្គលិកឃ្លាំង', 'Manpower'));
      return miss;
    };
    const st = $('#startBtn');
    if (st) st.onclick = async () => {
      collect(); const miss = need(); if (miss.length) return toast('⚠️ ' + miss.join(', '));
      if (!DEMO) { const rec = await send('start', st); if (rec) { toast('▶ ' + t('បានចាប់ផ្តើម ', 'Started ') + rec.start); location.hash = '#/today'; } return; }
      F.date = today(); F.start = nowHM(); F.id = 'IB' + F.date.slice(2).replace(/-/g, '') + '-' + pad(DATA.length + 1); F.by = t('អ្នក (សាកល្បង)', 'You (demo)');
      DATA.push(await stamped(F, F.id)); TAKEN.clear(); save(); F = null; toast('▶ ' + t('បានចាប់ផ្តើម ', 'Started ') + nowHM()); location.hash = '#/today';
    };
    const en = $('#endBtn');
    if (en) en.onclick = async () => {
      collect(); const miss = needFin(); if (miss.length) return toast('⚠️ ' + miss.join(', '));
      if (!DEMO) { const rec = await send('finish', en); if (rec) { toast('✅ ' + t('បានរក្សាទុក ', 'Saved ') + showSpent(spentMin(rec))); dnCheck(rec.id); location.hash = '#/r/' + rec.id; } return; }
      F.end = nowHM(); F = await stamped(F, F.id); TAKEN.clear(); store(); toast('✅ ' + t('បានរក្សាទុក ', 'Saved ') + showSpent(spentMin(F))); const id = F.id; F = null; location.hash = '#/r/' + id;
    };
    const sv = $('#saveBtn');
    if (sv) sv.onclick = async () => { collect(); const miss = F.end ? needFin() : need(); if (F.editOn && !F.editReason) miss.unshift(t('មូលហេតុ', 'Reason')); if (miss.length) return toast('⚠️ ' + miss.join(', '));
      if (!DEMO) { const rec = await send('save', sv); if (rec) { toast('💾 ' + t('បានរក្សាទុក', 'Saved')); location.hash = '#/r/' + rec.id; } return; }
      F = await stamped(F, F.id); TAKEN.clear(); store(); toast('💾 ' + t('បានរក្សាទុក', 'Saved')); const id = F.id; F = null; location.hash = '#/r/' + id; };
  }
  let REC = null;
  function bindVoice(re) {
    const rec = $('#vRec'), play = $('#vPlay'), del = $('#vDel');
    if (rec) rec.onclick = async () => {
      if (REC) { REC.stop(); return; }
      if (!navigator.mediaDevices || !window.MediaRecorder) return toast('⚠️ ' + t('ទូរស័ព្ទនេះថតសំឡេងមិនបាន', 'This phone cannot record here'));
      let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return toast('⚠️ ' + t('សូមអនុញ្ញាតមីក្រូហ្វូន', 'Allow the microphone')); }
      const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(x => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(x)) || '';
      const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined), parts = [], t0 = Date.now();
      REC = mr;
      const tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000), el = $('#vTime'); if (el) el.textContent = '🔴 ' + Math.floor(s / 60) + ':' + pad(s % 60) + ' / 3:00'; if (s >= 180) mr.stop(); }, 500);
      mr.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
      mr.onstop = () => { clearInterval(tick); stream.getTracks().forEach(x => x.stop()); REC = null;
        const blob = new Blob(parts, { type: (mr.mimeType || type || 'audio/webm').split(';')[0] }), rd = new FileReader();
        rd.onload = () => { collect(); F.voice = rd.result; re(); }; rd.readAsDataURL(blob); };
      mr.start(1000);
      rec.innerHTML = '⏹ ' + t('ឈប់ថត', 'Stop');
    };
    if (play) play.onclick = () => playVoice(F, play);
    if (del) del.onclick = () => { collect(); F.voice = ''; re(); };
  }
  async function playVoice(r, b) {
    const a = $('#vAudio');
    if (/^data:/.test(r.voice) || r.voice === 'sample') { if (r.voice === 'sample') return toast('🧪 ' + t('សាកល្បង', 'Demo')); a.src = r.voice; a.hidden = false; a.play(); return; }
    busy(b, true, t('កំពុងទាញ…', 'Loading…'));
    try { const x = await api('voice', { id: r.id }); a.src = x.url; a.hidden = false; a.play(); } catch (e) { toast('⚠️ ' + oldScript(e)); }
    finally { busy(b, false); }
  }
  // Calculator for a qty box (Kim, 14 Nov 2026): add several numbers (e.g. the weights of each coil), then put the total in the box
  function openCalc(title, onDone) {
    let nums = [], cur = '';
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'];
    bg.innerHTML = `<div class="sheet calc-sheet" role="dialog" aria-modal="true" aria-label="${esc(t('ម៉ាស៊ីនគិតលេខ', 'Calculator'))}">
        <div class="sheet-grip"></div>
        <div class="sheet-top"><div class="sheet-h">🧮 ${esc(title)}</div><button type="button" class="icon-btn" data-close aria-label="${esc(t('បិទ', 'Close'))}">✕</button></div>
        <div class="calc-list"></div>
        <div class="calc-disp"><span class="calc-cur"></span></div>
        <div class="calc-keys">${keys.map(k => `<button type="button" data-k="${k}">${k}</button>`).join('')}
          <button type="button" data-k="C" class="calc-c">C</button><button type="button" data-k="+" class="calc-plus">＋</button></div>
        <div class="calc-tot"><span>${t('សរុប', 'Total')}</span><b></b></div>
        <button type="button" class="btn ok big" data-done>✓ ${t('ដាក់ក្នុងប្រអប់', 'Put in the box')}</button></div>`;
    const total = () => nums.concat(cur && cur !== '.' ? [+cur] : []).reduce((a, x) => a + x, 0);
    const round = x => Math.round(x * 1000) / 1000, show = x => round(x).toLocaleString('en-US', { maximumFractionDigits: 3 });
    const draw = () => {
      bg.querySelector('.calc-list').innerHTML = nums.map((x, j) => `<span class="calc-n">${show(x)}<button type="button" data-del="${j}" aria-label="remove">✕</button></span>`).join('<span class="calc-op">+</span>');
      bg.querySelector('.calc-cur').textContent = (nums.length ? '+ ' : '') + (cur || '0');
      bg.querySelector('.calc-tot b').textContent = show(total());
    };
    const close = () => { bg.classList.remove('open'); setTimeout(() => bg.remove(), 200); };
    bg.onclick = e => {
      if (e.target === bg || e.target.closest('[data-close]')) return close();
      const d = e.target.closest('[data-del]'); if (d) { nums.splice(+d.dataset.del, 1); return draw(); }
      if (e.target.closest('[data-done]')) { close(); onDone(round(total())); return; }
      const b = e.target.closest('[data-k]'); if (!b) return;
      const k = b.dataset.k;
      if (k === '+') { if (cur && cur !== '.') nums.push(+cur); cur = ''; }
      else if (k === 'C') { nums = []; cur = ''; }
      else if (k === '⌫') cur = cur.slice(0, -1);
      else if (k === '.') { if (cur.indexOf('.') < 0) cur += cur ? '.' : '0.'; }
      else if (cur.length < 12) cur = cur === '0' ? k : cur + k;
      draw();
    };
    document.body.appendChild(bg);
    draw();
    requestAnimationFrame(() => bg.classList.add('open'));
  }
  // Camera scan of a barcode or QR code (3PL DN, Kim 15 Nov 2026), same as the Incident app: Android uses the built-in
  // BarcodeDetector, other phones load the zxing reader. The number can always be typed instead.
  const HINTS = () => new Map([[3, true], [2, [4, 2, 6, 7, 14, 8, 11]]]);   // TRY_HARDER + only Code128 (4), Code39 (2), EAN-8 (6), EAN-13 (7), UPC-A (14), ITF (8) and QR (11): no Codabar/Code93 false reads. The numbers are zxing's BarcodeFormat ids (the first version had the wrong ids and switched Code128 off on iPhone, 17 Dec 2026)
  function scanCode(onCode) {
    let stream = null, stopped = false, timer = 0, ctrl = null;
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">
        <div class="sheet-grip"></div>
        <div class="sheet-top"><div class="sheet-h">${esc(t('ស្កេនបាកូដ ឬ QR', 'Scan barcode or QR code'))}</div><button type="button" class="icon-btn" data-close aria-label="${esc(t('បិទ', 'Close'))}">✕</button></div>
        <div class="scan-view"><video playsinline muted></video><div class="scan-frame"></div></div>
        <p class="hint" id="scanMsg" style="text-align:center">${esc(t('ដាក់បាកូដក្នុងប្រអប់', 'Hold the code inside the box'))}</p>
        <label class="btn ghost scanphoto">📷 ${esc(t('ថតរូបបាកូដ (iPhone)', 'Take a photo of the code (iPhone)'))}<input type="file" accept="image/*" capture="environment" hidden></label></div>`;
    const video = bg.querySelector('video'), msg = bg.querySelector('#scanMsg');
    const close = () => { stopped = true; clearTimeout(timer); if (ctrl) try { ctrl.stop(); } catch (e) { /* already stopped */ } if (stream) stream.getTracks().forEach(x => x.stop()); bg.classList.remove('open'); setTimeout(() => bg.remove(), 200); };
    const done = code => { if (stopped || !code) return; code = String(code).trim(); if (!/^[\x21-\x7E]{3,}$/.test(code)) return; close(); onCode(code); };   // iPhone reader sometimes gives junk like ,\3·4: ignore it and keep scanning
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-close]')) close(); };
    // iPhone fallback: the phone's own camera (autofocus, full resolution), then read the code from the photo
    bg.querySelector('.scanphoto input').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      msg.textContent = t('កំពុងអាន…', 'Reading…');
      const url = URL.createObjectURL(f);
      try {
        if ('BarcodeDetector' in window) { const r = await new window.BarcodeDetector().detect(await createImageBitmap(f)); if (r && r[0]) return done(r[0].rawValue); }
        const z = await import('../vendor/zxing-browser.min.js');
        const r = await new z.BrowserMultiFormatReader(HINTS()).decodeFromImageUrl(url);
        if (r) return done(r.getText());
      } catch (er) { /* not found */ } finally { URL.revokeObjectURL(url); }
      msg.textContent = t('រកមិនឃើញបាកូដ។ ថតម្តងទៀត ឲ្យជិត និងច្បាស់។', 'No code found. Take it again, closer and sharp.');
    };
    document.body.appendChild(bg);
    requestAnimationFrame(() => bg.classList.add('open'));
    const fail = () => { if (stopped) return; msg.textContent = t('មិនអាចបើកកាមេរ៉ាបានទេ។ សូមវាយលេខ។', 'Camera not available. Please type the number.'); bg.querySelector('.scan-view').hidden = true; };
    if (DEMO) { timer = setTimeout(() => done('DN-0011442'), 1500); return; }
    (async () => {
      try {
        if ('BarcodeDetector' in window) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
          if (stopped) { stream.getTracks().forEach(x => x.stop()); return; }
          video.srcObject = stream; await video.play();
          const det = new window.BarcodeDetector({ formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'itf', 'qr_code', 'upc_a', 'codabar', 'data_matrix'] });
          const tick = async () => { if (stopped) return; try { const r = await det.detect(video); if (r && r[0] && r[0].rawValue) return done(r[0].rawValue); } catch (e) { /* next frame */ } timer = setTimeout(tick, 150); };
          tick();
        } else {
          const z = await import('../vendor/zxing-browser.min.js');
          if (stopped) return;
          // iPhone: back camera at full HD and TRY_HARDER (hint 3), small 1D barcodes need both
          ctrl = await new z.BrowserMultiFormatReader(HINTS(), { delayBetweenScanAttempts: 100 })
            .decodeFromConstraints({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }, video, r => { if (r) done(r.getText()); });
          if (stopped) ctrl.stop();
        }
      } catch (e) { fail(); }
    })();
  }
  // Searchable picker with "add new", same as the Fuel app.
  function openPicker(o) {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet picker-sheet" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
        <div class="sheet-grip"></div>
        <div class="sheet-top"><div class="sheet-h">${esc(o.title)}</div><button type="button" class="icon-btn" data-close aria-label="${esc(t('បិទ', 'Close'))}">✕</button></div>
        <label class="search"><span aria-hidden="true">🔍</span><input type="search" placeholder="${esc(t('ស្វែងរក ឬវាយឈ្មោះថ្មី', 'Search or type a new one'))}" autocomplete="off" enterkeyhint="search"></label>
        <div class="pick-list"></div></div>`;
    const input = bg.querySelector('input'), list = bg.querySelector('.pick-list');
    const onKey = e => { if (e.key === 'Escape') close(); };
    const close = () => { document.removeEventListener('keydown', onKey); bg.classList.remove('open'); setTimeout(() => bg.remove(), 200); };
    const norm = v => String(v || '').toLowerCase().replace(/[\s\-.]/g, '');
    const draw = () => {
      const q = norm(input.value);
      const html = o.groups.map(g => {
        const items = g.items.filter(it => !q || norm(it.value).includes(q) || norm(it.sub).includes(q));
        if (!items.length) return '';
        return (g.label ? `<div class="pick-group">${esc(g.label)}</div>` : '') + items.map(it => `<button type="button" class="pick-item ${it.value === o.value ? 'on' : ''}" data-v="${esc(it.value)}"><span><b>${esc(it.value)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span>${it.value === o.value ? '<span class="tick">✓</span>' : ''}</button>`).join('');
      }).join('');
      const add = o.addNew && o.addNew.clean(input.value);
      const exists = add && o.groups.some(g => g.items.some(it => norm(it.value) === norm(add)));
      const addRow = add && !exists ? `<button type="button" class="pick-item pick-add" data-add="${esc(add)}"><span><b>➕ ${esc(o.addNew.label)}: ${esc(add)}</b></span></button>` : '';
      list.innerHTML = html + addRow || `<div class="empty">${esc(t('រកមិនឃើញ', 'No match'))}${o.addNew ? `<br><small>${esc(t('វាយឈ្មោះ ដើម្បីបន្ថែមថ្មី', 'Type a name to add a new one'))}</small>` : ''}</div>`;
    };
    input.oninput = draw;
    bg.onclick = e => {
      if (e.target === bg || e.target.closest('[data-close]')) { close(); return; }
      const a = e.target.closest('[data-add]'), b = e.target.closest('[data-v]');
      if (a) { close(); o.onPick(a.dataset.add, true); } else if (b) { close(); o.onPick(b.dataset.v, false); }
    };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    draw();
    requestAnimationFrame(() => bg.classList.add('open'));
    const on = list.querySelector('.pick-item.on');
    if (on) on.scrollIntoView({ block: 'center' });
  }

  // live save: the Apps Script stamps the times, keeps the photos in Drive and sends back the saved receipt
  let sending = false;
  async function send(action, btn) {
    if (sending) return null;
    sending = true;
    const html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ' + t('កំពុងរក្សាទុក…', 'Saving…');
    try {
      if (action === 'start' && !F.resId) F.resId = await api('reserve').then(d => d && d.id).catch(() => '');
      const id = action === 'start' ? F.resId || F.po : F.id;   // old Apps Script has no reserve: PO no. instead
      const body = await stamped(F, id); if (action === 'start') { body.id = F.resId || ''; if (!body.dn3pl) body.dn3pl = '-'; }
      const rec = await api(action, { receipt: body });
      TAKEN.clear();
      const i = DATA.findIndex(x => x.id === rec.id); if (i >= 0) DATA[i] = rec; else DATA.push(rec);
      save(); F = null;
      return rec;
    } catch (e) { toast('⚠️ ' + e.message); return null; }
    finally { sending = false; if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
  }
  function store() { const i = DATA.findIndex(x => x.id === F.id); const c = JSON.parse(JSON.stringify(F)); if (i >= 0) DATA[i] = c; else DATA.push(c); save(); }


  // ------------------------------------------------------------------ one receipt
  function renderOne(id) {
    paintTabs('');
    const r = byId(id);
    // opened from a Telegram link: the receipt is newer than the data kept on the phone, so fetch first (Kim, 18 Nov 2026)
    if (!r && !DEMO && !TK_TRIED['r:' + id]) {
      TK_TRIED['r:' + id] = 1;
      view(`<div class="card empty"><div class="spinner"></div><p>📄 ${t('កំពុងបើក ', 'Opening ')}${esc(id)}…</p></div>`);
      const here = location.hash;
      refresh().then(() => { if (location.hash === here) renderOne(id); });
      return;
    }
    if (!r) { toast(t('រកមិនឃើញ ', 'Not found ') + id); location.hash = '#/today'; return; }
    const m = spentMin(r), p = prod(r);
    const kv = (lbl, v, full) => `<div${full ? ' class="full"' : ''}><small>${lbl}</small><b>${v}</b></div>`;
    const ph = r.ph || {};
    view(`
      <div class="head2"><h2>🚛 ${esc(r.truck)}</h2><a class="link" href="#/today">✕</a></div>
      <div style="margin:-4px 2px 12px">${badges(r)}</div>
      <section class="card"><div class="kvs">
        ${kv(t('លេខ PO', 'PO Number'), esc(posOf(r).join(", ")))}${kv(t('លេខ Inbound', 'Inbound Number'), esc(r.inbound))}
        ${kv('Ref. No.', esc(r.ref || '–'))}${kv(t('អ្នកផ្គត់ផ្គង់', 'Supplier'), esc(r.supplier || '–'))}
        ${kv('ETA', showEta(r.eta) || '–')}${kv(t('លេខ DN របស់ 3PL', '3PL DN Number'), esc(r.dn3pl && r.dn3pl !== '-' ? r.dn3pl : '–'))}${r.dnQty ? kv(t('បរិមាណសរុបលើ DN', 'Total Qty on the DN'), fmt(r.dnQty) + ' ' + esc(dnUnit(r)) + ' ' + dnCmp(r, 1)) : ''}${r.dnQty && r.ph && r.ph.doc && !isLive(r) && !DEMO ? kv(t('DN លើក្រដាស', 'DN total on paper'), '<span id="dnPaper">' + dnPaperHtml(r) + '</span>') : ''}
        ${kv(t('ផ្លាកលេខឡាន / រ៉ឺម៉ក', 'Truck / trailer'), esc(r.truck))}${kv(t('ម្ចាស់ឡាន', 'Truck owner'), r.owner ? esc(ownerTxt(r)) : '–')}
        ${r.site ? kv(t('ឃ្លាំង', 'Warehouse'), '🏭 ' + esc(r.site)) : ''}${r.warehouse ? kv(t('ច្រកចូល', 'Entrance'), esc(whName(r.warehouse))) : ''}
      </div></section>
      <section class="card"><h2>📦 ${t('បរិមាណទំនិញ', 'Items')}</h2>${r.noPo && !r.items.length ? noPoBox(Object.assign({}, r, { id: r.id })).replace(/<a class="link small"[^>]*id="noPoOff">.*?<\/a>/, '') : ''}${canEditItems(r, 'view') ? `<div class="additrow"><button type="button" class="btn sm ok" id="addIt">＋ ${t('បន្ថែម PO / ទំនិញ', 'Add PO / item')}</button></div>` : ''}${r.noPo && !r.items.length ? '' : itemsTable(r, 'view')}<div id="scBox" data-for="${esc(r.id)}"></div></section>
      <section class="card"><div class="kvs">
        ${kv(t('ថ្ងៃទទួល', 'Receipt date'), showDate(r.date))}${kv(t('ចំនួនបុគ្គលិកឃ្លាំង', 'Manpower'), '👷 ' + esc(r.manpower))}
        ${kv(t('ម៉ោងចាប់ផ្តើម', 'Start time'), esc(r.start))}${kv(t('ម៉ោងបញ្ចប់', 'End time'), esc(r.end || '–'))}
        ${kv(t('រយៈពេល', 'Time spent'), (isLive(r) ? '⏱ ' : '') + showSpent(m))}${kv(t('ផលិតភាព', 'Productivity'), p == null ? '–' : fmt(p, 1) + ' <small>' + esc(prodUnit()) + '</small>')}
        ${kv(t('សំគាល់', 'Remark'), esc(r.remark || '–') + (r.voice ? ` <button type="button" class="btn sm" id="vPlay">▶️ ${t('ស្តាប់សំឡេង', 'Play voice note')}</button><audio id="vAudio" controls hidden></audio>` : ''), 1)}
        ${kv(t('កត់ត្រាដោយ', 'Recorded by'), esc(r.by || '–'), 1)}
      </div>
      <div class="shots mt">${PHOTOS.map(x => `<div class="shot has"><div class="ph">${phImg(ph[x[0]], x[1])}</div><small>${x[1]} ${t(x[2], x[3])}</small></div>`).join('')}</div>
      </section>
      ${isLive(r) ? `<button class="btn big bigstart endbtn" id="fin">⏹ ${t('បញ្ចប់ការទម្លាក់', 'Finish unloading')}</button>${USER && USER.admin || DEMO ? `<button class="btn danger mt" id="delBtn">🗑 ${t('លុបកំណត់ត្រានេះ', 'Delete this record')}</button><div id="delBox"></div>` : ''}` : `
      ${(r.edits || []).length ? `<section class="card"><h2>✏️ ${t('ប្រវត្តិកែប្រែ', 'Changes after finish')}</h2>${r.edits.slice().reverse().map(e => `<div class="edlog"><b>${esc(e.by)}</b> · ${esc(String(e.at).replace(/^(\d{4})-(\d\d)-(\d\d)/, '$3.$2.$1'))} · ${esc(e.why)}${(e.add || []).map(x => `<div class="ea">＋ ${esc(x)}</div>`).join('')}${(e.del || []).map(x => `<div class="ed">✕ ${esc(x)}</div>`).join('')}${(e.chg || []).map(x => `<div class="ec">✎ ${esc(x)}</div>`).join('')}</div>`).join('')}</section>` : ''}
      <section class="card rep"><h2>📄 ${t('របាយការណ៍', 'Report')}</h2>
        <div class="rep2"><button class="btn ok big" id="pdfBtn">📄 ${t('បង្កើតរបាយការណ៍ PDF', 'Generate Report (PDF)')}</button>
        <button class="btn big" id="mailBtn">✉️ ${t('ផ្ញើអ៊ីមែល', 'Send Email')}</button></div><div id="mailBox"></div></section>
      <button class="btn" id="edit">✏️ ${t('កែប្រែ', 'Edit')}</button>`}`);
    if ($('#vPlay')) $('#vPlay').onclick = () => playVoice(r, $('#vPlay'));
    paintScale(r);
    if ($('#dnPaper')) { const b = $('#dnChk'); if (b) b.onclick = () => dnCheck(id, true); if (DNRUN[id] && !r.dnPaper && !DNB[id]) { DNRUN[id] = 0; dnCheck(id); } }
    // Admin removes a pending unloading record, e.g. a truck started twice (Kim, 3 Nov 2026); a copy stays in the IB Deleted tab
    if ($('#delBtn')) $('#delBtn').onclick = () => {
      $('#delBtn').hidden = true;
      $('#delBox').innerHTML = `<div class="delbox"><b>🗑 ${t('លុប ', 'Delete ')}${esc(r.id)} · ${esc(r.truck)}?</b>
        <label class="f" for="delWhy">${t('មូលហេតុ', 'Reason')} <span class="req">*</span></label><input class="in" id="delWhy" placeholder="${t('ឧ. ចុចចាប់ផ្តើមពីរដង', 'e.g. started twice')}">
        <div class="delrow"><button class="btn" id="delNo">${t('បោះបង់', 'Cancel')}</button><button class="btn danger" id="delYes">🗑 ${t('លុប', 'Delete')}</button></div></div>`;
      $('#delWhy').focus();
      $('#delNo').onclick = () => { $('#delBox').innerHTML = ''; $('#delBtn').hidden = false; };
      $('#delYes').onclick = async () => {
        const why = $('#delWhy').value.trim();
        if (!why) { $('#delWhy').classList.add('bad'); toast('⚠️ ' + t('សូមសរសេរមូលហេតុ', 'Write the reason')); return; }
        if (DEMO) { DATA = DATA.filter(x => x.id !== r.id); save(); }
        else {
          const b = $('#delYes'); busy(b, true, t('កំពុងលុប…', 'Deleting…'));
          try { await api('delete', { id: r.id, reason: why }); DATA = DATA.filter(x => x.id !== r.id); save(); }
          catch (e) { busy(b, false); toast('⚠️ ' + oldScript(e)); return; }
        }
        toast('🗑 ' + t('បានលុប ', 'Deleted ') + r.id); location.hash = '#/today';
      };
    };
    if (!isLive(r)) {
      $('#pdfBtn').onclick = () => makePdf(r, $('#pdfBtn'));
      $('#mailBtn').onclick = () => paintMail(r);
    }
    const go = (act, n) => { EDIT_GO = { id: id, act: act, n: n }; F = null; location.hash = '#/edit/' + id; };
    if ($('#addIt')) $('#addIt').onclick = () => go('add');
    $$('[data-rmask]').forEach(x => { x.onclick = () => go('del', +x.dataset.rmask); });
    const b = $('#fin') || $('#edit'); if (!canEdit(r) && !isLive(r)) { b.remove(); return; } b.onclick = () => { F = null; location.hash = '#/edit/' + id; };
  }

  // ------------------------------------------------------------------ PDF report + email (Kim, 28 Oct 2026)
  function busy(b, on, txt) {
    if (on) { b.dataset.html = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="spinner"></span> ' + (txt || t('កំពុងដំណើរការ…', 'Working…')); }
    else if (b.isConnected) { b.disabled = false; b.innerHTML = b.dataset.html || b.innerHTML; }
  }
  // the Apps Script is updated by hand after a web release: say so instead of "Unknown action"
  const oldScript = e => (/Unknown action/i.test(e.message) ? t('សូមឲ្យ Admin ធ្វើបច្ចុប្បន្នភាព Inbound Apps Script', 'Ask the admin to update the Inbound Apps Script') : e.message);
  async function makePdf(r, b) {
    if (DEMO) { preview(r); return; }
    busy(b, true, t('កំពុងបង្កើត PDF…', 'Making the PDF…'));
    try {
      const x = await api('pdf', { id: r.id });
      const bytes = Uint8Array.from(atob(x.b64), ch => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const a = document.createElement('a'); a.href = url; a.download = fileName(r) + '.pdf'; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { toast('⚠️ ' + oldScript(e)); }
    busy(b, false);
  }
  function paintMail(r) {
    const box = $('#mailBox');
    if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="mailbox"><b>✉️ ${t('ផ្ញើរបាយការណ៍តាមអ៊ីមែល', 'Email the report')}</b>
      ${LISTS.length ? `<p class="hint">${t('បញ្ជីអ៊ីមែល (កំណត់ក្នុង Sheet)', 'Email lists (set in the Sheet)')}</p>` + LISTS.map((l, i) => `<label class="check"><input type="checkbox" data-list="${i}" checked> <span><b>${esc(l.name)}</b> <small class="il">${l.count} ${t('នាក់', 'people')}</small></span></label>`).join('')
        : `<p class="hint">${t('មិនទាន់មានបញ្ជីអ៊ីមែលទេ (Email Lists ក្នុង Sheet)', 'No email lists yet (Email Lists tab in the Sheet)')}</p>`}
      <label class="f mt" for="mailExtra">${t('អ៊ីមែលផ្សេងទៀត (បើមាន)', 'Other emails (optional)')}</label><input class="in" id="mailExtra" type="email" multiple placeholder="name@isisteel.com">
      <label class="f" for="mailNote">${t('សារ', 'Message')}</label><textarea class="in" id="mailNote" rows="14"></textarea>
      <p class="hint">✏️ ${t('អាចកែសារខាងលើមុនផ្ញើ', 'You can edit the message before sending')}</p>
      <p class="hint">📎 ${t('ភ្ជាប់របាយការណ៍ PDF · បើកក្នុង Outlook ដើម្បីកែ អ្នកផ្ញើ អ្នកទទួល ឬសារ មុនផ្ញើ', 'The PDF report is attached · opens in Outlook so you can change the sender, recipients or text before sending')}</p>
      ${get('ib_olhelper') === '1' ? '' : `<p class="hint olhint">⚡ <a href="outlook-helper/" target="_blank" rel="noopener">${t('ដំឡើង Outlook helper ម្តង', 'Install the Outlook helper once')}</a> ${t('ដើម្បីបើក Outlook ភ្លាម ជាមួយ PDF (កុំព្យូទ័រ)', 'so Outlook opens straight away with the PDF (computer)')}</p>`}
      <button class="btn ok big" id="mailSend">📧 ${t('បើកក្នុង Outlook', 'Open in Outlook')}</button><div id="mailMsg"></div></div>`;
    $('#mailNote').value = mailDraft(r);
    $('#mailSend').onclick = async () => {
      // keep only the addresses, so Outlook-style "Name" <name@x.com>, pastes work
      const raw = $('#mailExtra').value.trim(), found = raw.match(/[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+\.[^\s<>()[\],;:"']+/g) || [];
      const lists = $$('[data-list]').filter(x => x.checked).map(x => LISTS[+x.dataset.list].name), extra = found.join(', ');
      const say = (ok, msg) => { $('#mailMsg').innerHTML = `<div class="mailres ${ok ? 'ok' : 'bad'}">${msg}</div>`; toast((ok ? '✅ ' : '⚠️ ') + $('#mailMsg').textContent); };
      if (raw && !found.length) { say(false, t('រកមិនឃើញអ៊ីមែលក្នុងប្រអប់ "អ៊ីមែលផ្សេងទៀត"', 'No email address found in "Other emails"')); return; }
      // Kim, 6 Nov 2026: the email opens in Outlook as a draft instead of being sent by the app, so the sender,
      // recipients and text can be changed there. Computer: an .eml draft (X-Unsent) with the PDF attached, which Outlook
      // opens ready to edit. Phone: the PDF is downloaded and Outlook opens through mailto (attach the PDF there).
      const b = $('#mailSend'); busy(b, true, t('កំពុងរៀបចំ PDF… (10–20 វិនាទី)', 'Preparing the PDF… (10–20 s)')); $('#mailMsg').innerHTML = '';
      try {
        let to = found.slice();
        if (lists.length) {
          if (DEMO) to = to.concat(lists.map(n => n.toLowerCase() + '@isisteel.com'));
          else {
            try { to = to.concat((await api('mailTo', { lists })).emails || []); }
            catch (e) { if (!/Unknown action/i.test(e.message)) throw e; say(false, t('Apps Script ចាស់៖ សូមវាយអ៊ីមែលអ្នកទទួលក្នុង Outlook', 'Old Apps Script: add the list recipients in Outlook')); }
          }
        }
        to = to.filter((x, i) => to.indexOf(x) === i);
        const subject = mailSubject(r), body = $('#mailNote').value;
        const pdf = DEMO ? { name: r.id + '.pdf', b64: btoa('%PDF-1.4 demo') } : await api('pdf', { id: r.id });
        pdf.name = fileName(r) + '.pdf';
        if (matchMedia('(pointer: coarse)').matches && innerWidth < 900) {
          savePdf(pdf);
          location.href = 'mailto:' + to.map(encodeURIComponent).join(',') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
          say(true, t('បានបើក Outlook · PDF ត្រូវបានទាញយក សូមភ្ជាប់វាក្នុងអ៊ីមែល', 'Outlook opened · the PDF was downloaded, attach it to the email'));
        } else {
          const html = mailHtml(r, body);
          const eml = emlDraft(to, subject, body, pdf, html);
          const url = URL.createObjectURL(new Blob([eml], { type: 'message/rfc822' }));
          setTimeout(() => URL.revokeObjectURL(url), 600000);
          // With the Outlook helper on this PC (Kim, 6 Nov 2026): hand the email over through the clipboard and
          // open isteel-outlook:, so Outlook shows the draft with the PDF attached and nothing is downloaded
          let viaHelper = false;
          if (get('ib_olhelper') === '1' && navigator.clipboard) {
            const S = '\n#ISTEEL#\n';
            try { await navigator.clipboard.writeText(['ISTEEL-DRAFT-1', to.join('; '), subject, pdf.name, pdf.b64, html].join(S)); viaHelper = true; } catch (e) { /* page not focused: use the .eml */ }
          }
          if (viaHelper) {
            location.href = 'isteel-outlook:draft';
            say(true, t('កំពុងបើក Outlook… ', 'Opening Outlook… ') + `<small>${t('មិនបើកទេ? ', 'Did not open? ')}<a href="${url}" download="${esc(fileName(r))}.eml">${t('ទាញយក .eml', 'Download the .eml')}</a></small>`);
            busy(b, false); return;
          }
          const a = document.createElement('a'); a.href = url; a.download = fileName(r) + '.eml'; document.body.appendChild(a); a.click(); a.remove();
          say(true, t('កំពុងបើក Outlook… ', 'Opening Outlook… ') + '<small>' + t('បើ Outlook មិនបើកខ្លួនឯង៖ ចុចលើ ', 'If Outlook does not open by itself: click ') + esc(fileName(r)) + '.eml ' +
            t('នៅផ្នែកទាញយក រួចជ្រើស "Always open files of this type" (ធ្វើតែម្តង)', 'in the downloads, then pick "Always open files of this type" (one time only)') + '</small>');
        }
      } catch (e) { say(false, esc(oldScript(e))); }
      busy(b, false);
    };
  }
  // File name for the PDF and the email (Kim, 6 Nov 2026): IB-261106-14 PO 5100013709 3A-3057
  const fileName = r => [r.id, posOf(r).length ? 'PO ' + posOf(r).map(x => x.replace(/^PO\s*/i, '')).join('+') : '', r.truck].filter(String).join(' ').replace(/[\\/:*?"<>|]/g, '-');
  const mailSubject = r => 'Goods receipt ' + r.id + ': ' + r.po + ' · ' + r.truck + ((r.items || []).some(i => +i.dmgQty > 0) ? ' · DAMAGED' : '') + ((r.items || []).some(isLessItem) ? ' · RECEIVED LESS' : '');
  function savePdf(x) {
    const bytes = Uint8Array.from(atob(x.b64), ch => ch.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a'); a.href = url; a.download = x.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // An unsent e-mail file: Outlook opens it as a new draft (X-Unsent: 1) with the PDF already attached
  function emlDraft(to, subject, body, pdf, html) {
    const b64 = str => btoa(unescape(encodeURIComponent(str)));
    const wrap = x => x.replace(/.{1,76}/g, '$&\r\n');
    const k = 'isteel-' + Date.now().toString(36), a = k + '-alt';
    return ['To: ' + to.join(', '), 'Subject: =?UTF-8?B?' + b64(subject) + '?=', 'X-Unsent: 1', 'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="' + k + '"', '', '--' + k,
      'Content-Type: multipart/alternative; boundary="' + a + '"', '', '--' + a,
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(body)), '--' + a,
      'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' + html + '</body></html>')), '--' + a + '--', '--' + k,
      'Content-Type: application/pdf; name="' + pdf.name + '"', 'Content-Disposition: attachment; filename="' + pdf.name + '"',
      'Content-Transfer-Encoding: base64', '', wrap(pdf.b64), '--' + k + '--', ''].join('\r\n');
  }
  // The email body for Outlook: the navy banner, then the message, where "- Label: value" lines become a table.
  // Tables with bgcolor (not div backgrounds) so classic Outlook keeps the colours.
  function mailHtml(r, text) {
    const font = "font-family:Arial,'Noto Sans Khmer',sans-serif;";
    const banner = `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:14px"><tr><td bgcolor="#011e41" style="background:#011e41;padding:12px 16px;${font}color:#ffffff">` +
      `<div style="font-size:12px;color:#c9d3e0">ISI STEEL · Goods Receipt Report · របាយការណ៍ទទួលទំនិញ</div>` +
      `<div style="font-size:18px;font-weight:bold;color:#ffffff">${esc(r.id)} · ${esc(r.truck)}</div>` +
      `<div style="font-size:12px;color:#d9e1eb">${esc([r.site, r.po, r.supplier, showDate(r.date) + ' ' + r.start + '–' + r.end].filter(String).join(' · '))}</div></td></tr></table>`;
    const cell = 'padding:5px 10px;border:1px solid #d6dee8;font-size:13px;' + font;
    const out = [];
    let rows = [], para = [];
    const flushRows = () => { if (rows.length) out.push('<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 12px;min-width:420px">' + rows.join('') + '</table>'); rows = []; };
    const flushPara = () => { if (para.length) out.push('<p style="margin:0 0 12px">' + para.join('<br>') + '</p>'); para = []; };
    String(text || '').split(/\r?\n/).forEach(line => {
      const m = line.match(/^\s*[-*•]\s+(.*)$/);
      if (m) {
        flushPara();
        const kv = m[1].match(/^([^:]{1,60}):\s*(.*)$/);
        rows.push(kv ? `<tr><td bgcolor="#f2f5f9" style="${cell}background:#f2f5f9;font-weight:bold;white-space:nowrap">${esc(kv[1])}</td><td style="${cell}">${esc(kv[2])}</td></tr>`
          : `<tr><td colspan="2" style="${cell}">${esc(m[1])}</td></tr>`);
      } else if (!line.trim()) { flushRows(); flushPara(); }
      else if (/:\s*$/.test(line) && line.length < 40) { flushRows(); flushPara(); out.push(`<p style="margin:0 0 4px;font-weight:bold">${esc(line.trim().replace(/:$/, ''))}</p>`); }
      else { flushRows(); para.push(esc(line)); }
    });
    flushRows(); flushPara();
    return `<div style="${font}font-size:14px;line-height:1.5;color:#011e41;max-width:680px">${banner}${out.join('')}</div><br>`;
  }
  // Ready-made English email text for the receipt; the user can edit it before sending
  function mailDraft(r) {
    const u = ' ' + (r.uom || ''), kg = n => fmt(n) + u;
    const dmgItems = (r.items || []).filter(i => +i.dmgQty > 0), lessItems = (r.items || []).filter(isLessItem);
    const short = lessItems.reduce((s, i) => s + (+i.arrQty - +i.grQty), 0), sp = spentMin(r);
    const l = ['Dear Team,', '',
      `Please be informed that the goods receipt for ${r.po}${r.inbound ? ' (Inbound ' + r.inbound + ')' : ''}${r.supplier ? ' from ' + r.supplier : ''} has been completed on ${showDate(r.date)}.`, '',
      'Summary:',
      `- Receipt No.: ${r.id}`,
      `- Truck: ${r.truck}${r.owner === 'ISI' ? ' (ISI truck)' : r.owner === '3PL' ? ' (3PL' + (r.carrier ? ' · ' + r.carrier : '') + ')' : ''}`];
    if (r.dn3pl) l.push(`- 3PL DN No.: ${r.dn3pl}`);
    if (r.site) l.push(`- Warehouse: ${r.site}`);
    if (r.warehouse) l.push(`- Entrance: ${whName(r.warehouse)}`);
    l.push(`- Items: ${(r.items || []).length} ${(r.items || []).length === 1 ? 'line' : 'lines'}`,
      `- PO Qty: ${kg(tot(r, 'poQty'))}`,
      `- Arrival Qty: ${kg(tot(r, 'arrQty'))}`,
      `- Received (GR) Qty: ${kg(tot(r, 'grQty'))}`,
      `- Damaged Qty: ${dmgItems.length ? kg(tot(r, 'dmgQty')) : 'None'}`,
      `- Received less than arrival: ${lessItems.length ? kg(short) : 'None'}`,
      `- Unloading: ${r.start}–${r.end}${sp == null ? '' : ' (' + sp + ' min'}${r.manpower ? ', ' + r.manpower + ' people' : ''}${sp == null ? '' : ')'}`);
    if (r.remark) l.push(`- Remark: ${r.remark}`);
    if (dmgItems.length) {
      l.push('', 'Damaged items:');
      dmgItems.forEach(i => l.push(`- ${i.material} ${i.desc}: ${fmt(i.dmgQty)} ${i.dmgUom || r.uom}${i.dmgType ? ' (' + dmgEn(i.dmgType) + ')' : ''}`));
    }
    l.push('', `The full Goods Receipt Report (PDF), including photos, is attached for your reference.`,
      dmgItems.length || lessItems.length ? 'Kindly review the damaged / short-received quantities and advise on the next steps.' : 'All goods were received in good condition.',
      '', 'Best regards,', (USER && USER.name) || r.finishedBy || r.by || '', 'Warehouse & Logistics, ISI Steel');
    return l.join('\n');
  }
  // Demo only: how the PDF page looks (the real one is made by the Apps Script)
  function preview(r) {
    const two = (km, en) => `${km} · ${en}`, ph = r.ph || {}, v = x => (x === '' || x == null ? '-' : esc(x));
    const kv = rows => `<table class="pkv">${rows.map(q => `<tr><th>${q[0]}</th><td>${v(q[1])}</td><th>${q[2]}</th><td>${v(q[3])}</td></tr>`).join('')}</table>`;
    const dp = [].concat.apply([], (r.items || []).map(i => i.dmgPh || []));
    const box = document.createElement('div'); box.className = 'pdfv';
    box.innerHTML = `<div class="pbar"><b>📄 ${esc(r.id)}.pdf</b><button type="button" class="btn sm" id="pvX">✕</button></div><div class="page">
      <div class="phead"><div><b>ISI STEEL · GOODS RECEIPT REPORT</b><br>របាយការណ៍ទទួលទំនិញ<br>${esc(r.id)} · ${showDate(r.date)} · Done</div><img class="plogo" src="../icons/isi-steel-logo.png" alt="ISI STEEL"></div>
      <h4>A. ${two('ព័ត៌មានទទួល', 'RECEIPT')}</h4>${kv([[two('លេខ PO', 'PO Number'), r.po, two('លេខ Inbound', 'Inbound No.'), r.inbound], ['Ref. No.', r.ref, two('អ្នកផ្គត់ផ្គង់', 'Supplier'), r.supplier],
        ['ETA', showEta(r.eta), two('លេខ DN 3PL', '3PL DN No.'), r.dn3pl], [two('ឡាន', 'Truck / trailer'), r.truck, two('ម្ចាស់ឡាន', 'Truck owner'), r.owner ? ownerTxt(r) : ''], [two('ឃ្លាំង', 'Warehouse'), r.site || '', two('ច្រកចូល', 'Entrance'), whName(r.warehouse)]])}
      <h4>B. ${two('បរិមាណទំនិញ', 'ITEMS')} (${r.items.length})</h4>
      <table class="pit"><tr><th>#</th><th>${two('សម្ភារៈ', 'Material')}</th><th class="c1">${two('ចំនួន (PO)', 'PO Qty')}</th><th class="c2">${two('ចំនួន (ដល់)', 'Arrival')}</th><th class="c3">${two('ទទួល', 'GR Qty')}</th><th class="c4">${two('ខូច', 'Damaged')}</th><th class="c5">${two('ឯកតា', 'UoM')}</th></tr>
        ${r.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.material)}<br>${esc(i.desc)}${multi(r) ? '<br><small>' + esc(itemPo(i, r)) + '</small>' : ''}${isLessItem(i) ? '<br><b>⬇ Received less</b>' : ''}${+i.dmgQty > 0 ? '<br><b>⚠ ' + esc(dmgEn(i.dmgType)) + '</b>' : ''}</td><td class="n">${fmt(i.poQty)}</td><td class="n">${fmt(i.arrQty)}</td><td class="n">${fmt(i.grQty)}</td><td class="n">${fmt(i.dmgQty || 0)}</td><td>${esc(r.uom)}</td></tr>`).join('')}
        <tr class="tot"><td></td><td>${two('សរុប', 'Total')}</td><td class="n">${fmt(tot(r, 'poQty'))}</td><td class="n">${fmt(tot(r, 'arrQty'))}</td><td class="n">${fmt(tot(r, 'grQty'))}</td><td class="n">${fmt(tot(r, 'dmgQty'))}</td><td>${esc(r.uom)}</td></tr></table>
      <h4>C. ${two('ពេលវេលា និងបុគ្គលិកឃ្លាំង', 'TIME AND MANPOWER')}</h4>${kv([[two('ចាប់ផ្តើម', 'Start'), r.start, two('បញ្ចប់', 'End'), r.end], [two('រយៈពេល', 'Time spent'), spentMin(r) + ' min', two('បុគ្គលិកឃ្លាំង', 'Manpower'), r.manpower],
        [two('ផលិតភាព', 'Productivity'), prod(r) == null ? '' : fmt(prod(r), 2) + ' t/person/h', two('សំគាល់', 'Remark'), r.remark]])}
      <h4>D. ${two('រូបថតឡាន', 'TRUCK PHOTOS')}</h4><div class="pph">${PHOTOS.map(x => `<div>${phImg(ph[x[0]], x[1])}</div>`).join('')}</div>
      ${dp.length ? `<h4>E. ${two('រូបថតខូចខាត', 'DAMAGE PHOTOS')} (${dp.length})</h4><div class="pph sm">${dp.map(x => `<div>${phImg(x, '⚠️')}</div>`).join('')}</div>` : ''}
      <h4>${two('អ្នកកត់ត្រា', 'RECORDED BY')}</h4>${kv([[two('មកដល់', 'Arrival by'), r.by, two('បញ្ចប់ដោយ', 'Finished by'), r.finishedBy || r.by]])}
      <div class="pnote">This is a computer-generated document. No signature is required.</div>
    </div>`;
    document.body.appendChild(box);
    $('#pvX').onclick = () => box.remove();
  }

  // ------------------------------------------------------------------ Summary
  let SP = '7';
  function sumFrom() { const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - (SP === '1' ? 0 : SP === '7' ? 6 : from.getDate() - 1)); return ymd(from); }
  const sumLabel = () => (SP === '1' ? t('ថ្ងៃនេះ', 'Today') : SP === '7' ? t('៧ ថ្ងៃ', '7 days') : t('ខែនេះ', 'This month'));
  // the number boxes open the Log with the matching filter (Kim, 30 Oct 2026)
  function bindGo() { $$('[data-go]').forEach(a => { a.onclick = () => { LF = a.dataset.go; LQ = ''; }; }); }
  // Incoming schedule (Kim, 2 Nov 2026): POs still to receive by ETA, for this warehouse
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return ymd(x); };
  function schedule() {
    return pendingPOs().map(po => { const ls = pendingLines(po), h = poHead(po), kg = ls.filter(x => isW(UL(x))).reduce((n, x) => n + (UL(x) === 'Ton' ? left(x) * 1000 : left(x)), 0);
      const eta = ls.map(x => etaOf(x.eta)).filter(e => /^\d{4}-\d\d-\d\d$/.test(e)).sort()[0] || '';   // earliest line still to come
      return { po, eta, supplier: h.supplier || '', site: h.site || '', kg, trucks: Math.max(1, Math.ceil(kg / 40000)) }; })
      .sort((a, b) => (a.eta || '9999').localeCompare(b.eta || '9999') || a.po.localeCompare(b.po));
  }
  function schedHTML() {
    const td = today(), tm = addDays(td, 1), all = schedule();
    const DOW = [['អាទិត្យ', 'Sun'], ['ច័ន្ទ', 'Mon'], ['អង្គារ', 'Tue'], ['ពុធ', 'Wed'], ['ព្រហស្បតិ៍', 'Thu'], ['សុក្រ', 'Fri'], ['សៅរ៍', 'Sat']];
    const days = []; all.forEach(o => { const k = o.eta || ''; if (days.indexOf(k) < 0) days.push(k); });
    const row = o => `<a class="schr" href="#/plan/${encodeURIComponent(o.po)}">
      <span class="scht"><b>${esc(o.po)}${!SITE && o.site ? ` <span class="whtag">🏭 ${esc(o.site)}</span>` : ''}</b><small>${esc(o.supplier || '–')}</small></span>
      <span class="schn"><b>${fmt(o.kg / 1000, 1)} t</b><small>~${o.trucks} 🚛</small></span></a>`;
    const body = days.map(d => { const l = all.filter(o => (o.eta || '') === d), w = d ? DOW[new Date(d + 'T00:00:00').getDay()] : null;
      const cls = !d ? 'none' : d < td ? 'late' : d === td ? 'today' : d === tm ? 'tom' : '';
      const tag = !d ? '' : d < td ? '⏰ ' + t('យឺត', 'Late') : d === td ? '📍 ' + t('ថ្ងៃនេះ', 'Today') : d === tm ? '🔔 ' + t('ស្អែក', 'Tomorrow') : '';
      return `<div class="schg ${cls}"><h3><span>${d ? t(w[0], w[1]) + ' ' + showEta(d) : t('គ្មាន ETA', 'No ETA')}${tag ? ` <em>${tag}</em>` : ''}</span><small>${l.length} PO · ${fmt(l.reduce((n, o) => n + o.kg, 0) / 1000, 1)} t · ~${l.reduce((n, o) => n + o.trucks, 0)} 🚛</small></h3>${l.map(row).join('')}</div>`; }).join('');
    return `<section class="card sched"><h2>📅 ${t('កាលវិភាគទំនិញចូល', 'Incoming schedule')}</h2>${body || `<div class="empty">${t('គ្មាន PO រង់ចាំ', 'No POs waiting')}</div>`}
      <p class="hint">🔔 ${t('Telegram ជូនដំណឹងមួយថ្ងៃមុន', 'Telegram alert one day before')}</p></section>`;
  }
  // home: a reminder of tomorrow's arrivals
  function tomorrowBar() {
    const tm = addDays(today(), 1), l = schedule().filter(o => o.eta === tm);
    return l.length ? `<a class="tombar" href="#/sched">🔔 <b>${t('ស្អែក', 'Tomorrow')}: ${l.length} PO · ${fmt(l.reduce((n, o) => n + o.kg, 0) / 1000, 1)} t</b><span>${t('មើល', 'View')} ›</span></a>` : '';
  }
  // the incoming schedule on its own page (it was on Summary; the Tomorrow bar opens it)
  function renderSched() { paintTabs(''); view(schedHTML()); }
  // ------------------------------------------------------------------ Report (Kim, 16 Nov 2026): replaces Summary.
  // Filter header like the other reports, one row per item, columns chosen by reviewers / admins for everyone.
  const REP_COLS = [
    ['id', 'លេខទទួល', 'Receipt No'], ['status', 'ស្ថានភាព', 'Status'], ['date', 'ថ្ងៃ', 'Date'], ['po', 'PO', 'PO'],
    ['inbound', 'លេខ Inbound', 'Inbound No'], ['ref', 'លេខយោង', 'Ref. No'], ['supplier', 'អ្នកផ្គត់ផ្គង់', 'Supplier'], ['eta', 'ETA', 'ETA'],
    ['dn3pl', '3PL DN', '3PL DN'], ['material', 'សម្ភារៈ', 'Material'], ['desc', 'ការពិពណ៌នា', 'Description'], ['batch', 'Batch', 'Batch'], ['truck', 'ផ្លាកលេខ', 'Truck'],
    ['poQty', 'ចំនួន (PO)', 'PO Qty', 1], ['arrQty', 'ចំនួន (ដល់)', 'Arrival Qty', 1], ['grQty', 'ទទួល', 'Actual GR Qty', 1],
    ['dmgQty', 'ខូចខាត', 'Damaged Qty', 1], ['dmgUom', 'ឯកតាខូច', 'Damage UoM'], ['dmgType', 'ប្រភេទខូច', 'Damage Type'],
    ['less', 'ទទួលខ្វះ', 'Received Less', 1], ['uom', 'ឯកតា', 'UoM'], ['start', 'ចាប់ផ្តើម', 'Start'], ['end', 'បញ្ចប់', 'End'],
    ['min', 'នាទី', 'Time (min)', 1], ['prod', 'ផលិតភាព', 'Productivity', 1], ['manpower', 'បុគ្គលិក', 'Manpower', 1],
    ['owner', 'ម្ចាស់ឡាន', 'Truck owner'], ['carrier', 'ក្រុមហ៊ុន 3PL', '3PL company'], ['entrance', 'ឃ្លាំង', 'Warehouse'],
    ['site', 'ទីតាំង', 'Site'], ['remark', 'កំណត់សម្គាល់', 'Remark'], ['by', 'កត់ត្រាដោយ', 'Recorded by'], ['finishedBy', 'បញ្ចប់ដោយ', 'Finished by'],
  ];
  const REP_DEF = ['id', 'status', 'date', 'po', 'supplier', 'truck', 'material', 'desc', 'batch', 'entrance', 'arrQty', 'grQty', 'dmgQty', 'less', 'uom', 'min', 'owner'];
  // Batch column (Kim, 26 Nov 2026): shown after Description in lists saved before it existed; "noBatch" marks a list where it was unticked.
  const repCols = () => { const ok = c => REP_COLS.some(x => x[0] === c); let raw = REPC || [];
    if (!raw.filter(ok).length) { try { raw = JSON.parse(get('ib_repcols') || '[]') || []; } catch (e) { raw = []; } }
    const l = raw.filter(ok);
    if (!l.length) return REP_DEF;
    if (l.indexOf('batch') < 0 && raw.indexOf('noBatch') < 0) { const d = l.indexOf('desc'); l.splice(d >= 0 ? d + 1 : l.length, 0, 'batch'); }
    // Warehouse column (Kim, 30 Nov 2026): after Batch in lists saved before it was a default; "noEntrance" marks a list where it was unticked.
    if (l.indexOf('entrance') < 0 && raw.indexOf('noEntrance') < 0) { const d = l.indexOf('batch'); l.splice(d >= 0 ? d + 1 : l.length, 0, 'entrance'); }
    return l; };
  const repVal = (k, r, i) => {
    switch (k) {
      case 'id': return r.id; case 'status': return !r.end ? t('កំពុងទម្លាក់', 'Unloading') : t('រួចរាល់', 'Done');
      case 'date': return r.date; case 'po': return itemPo(i, r); case 'inbound': return i.inbound || r.inbound; case 'eta': return r.eta;
      case 'material': case 'desc': case 'poQty': case 'arrQty': return i[k];
      case 'batch': return i.batch || '';
      case 'grQty': return r.end ? i.grQty : ''; case 'dmgQty': return +i.dmgQty > 0 ? +i.dmgQty : '';
      case 'dmgUom': return +i.dmgQty > 0 ? i.dmgUom || r.uom : ''; case 'dmgType': return +i.dmgQty > 0 ? dmgEn(i.dmgType) : '';
      case 'less': return isLessItem(i) ? +i.arrQty - +i.grQty : '';
      case 'min': return r.end ? spentMin(r) : ''; case 'prod': { const p = r.end ? prod(r) : null; return p == null ? '' : Math.round(p * 100) / 100; }
      case 'owner': return r.owner === 'ISI' ? 'ISI' : r.owner ? '3PL' : ''; case 'entrance': return whName(r.warehouse);
      default: return r[k] == null ? '' : r[k];
    }
  };
  const fq = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 });
  let RP = { q: '', st: 'all', own: 'all', from: '', to: '' };
  function renderSum() {
    paintTabs('sum');
    const td = today();
    if (!RP.from) { RP.to = td; RP.from = addDays(td, -6); }
    const q = RP.q.toLowerCase();
    const recs = VD().filter(r => r.date >= RP.from && r.date <= RP.to)
      .filter(r => RP.own === 'all' || (RP.own === 'ISI' ? r.owner === 'ISI' : r.owner && r.owner !== 'ISI'))
      .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
    const lines = [];
    recs.forEach(r => (r.items || []).forEach(i => {
      if (RP.st === 'live' && r.end) return; if (RP.st === 'done' && !r.end) return;
      if (RP.st === 'dmg' && !(+i.dmgQty > 0)) return; if (RP.st === 'less' && !isLessItem(i)) return;
      if (q && ![r.id, itemPo(i, r), i.inbound || r.inbound, r.ref, r.supplier, r.dn3pl, r.truck, r.carrier, r.remark, i.material, i.desc, i.batch].join(' ').toLowerCase().includes(q)) return;
      lines.push([r, i]);
    }));
    const done = recs.filter(r => r.end && lines.some(l => l[0] === r)), tn = done.reduce((s, r) => s + (tons(r) || 0), 0);
    const avgM = done.length ? done.reduce((s, r) => s + spentMin(r), 0) / done.length : null;
    const tr = done.filter(r => prod(r) != null), manH = tr.reduce((s, r) => s + spentMin(r) / 60 * r.manpower, 0);
    const avgP = manH ? tr.reduce((s, r) => s + tons(r), 0) / manH : null;
    const cols = repCols().map(k => REP_COLS.find(x => x[0] === k));
    const uoms = []; lines.forEach(([r]) => { if (uoms.indexOf(r.uom) < 0) uoms.push(r.uom); });
    const cell = (c, r, i) => { const v = repVal(c[0], r, i);
      if (c[0] === 'id') return `<td class="nw"><a href="#/r/${encodeURIComponent(r.id)}">${esc(v)}</a></td>`;
      if (c[0] === 'status') return `<td class="nw st ${r.end ? 'ok' : 'live'}">${r.end ? '✅' : '⏱'} ${esc(v)}</td>`;
      if (c[0] === 'date' || c[0] === 'eta') return `<td class="nw" data-sort="${esc(v)}">${esc(c[0] === 'eta' ? showEta(v) : showDate(v))}</td>`;
      if (c[3]) return `<td class="n${c[0] === 'dmgQty' && v ? ' bad' : c[0] === 'less' && v ? ' warn' : ''}">${v === '' || v == null ? '' : fq(v)}</td>`;
      return `<td${c[0] === 'truck' ? ' class="pl"' : c[0] === 'desc' || c[0] === 'remark' ? ' class="wrap"' : ' class="nw"'}>${esc(v)}</td>`; };
    const perItem = { poQty: 1, arrQty: 1, grQty: 1, dmgQty: 1, less: 1 };
    const foot = cols.map((c, n) => !n ? `<td><b>${t('សរុប', 'Total')}</b></td>` : perItem[c[0]] && uoms.length === 1 ? `<td class="n"><b>${fq(lines.reduce((s, [r, i]) => s + (+repVal(c[0], r, i) || 0), 0))}</b></td>` : c[0] === 'uom' && uoms.length === 1 ? `<td>${esc(uoms[0])}</td>` : '<td></td>').join('');
    const quick = [['t', t('ថ្ងៃនេះ', 'Today')], ['y', t('ម្សិលមិញ', 'Yesterday')], ['7', t('៧ ថ្ងៃ', '7 days')], ['30', t('៣០ ថ្ងៃ', '30 days')], ['m', t('ខែនេះ', 'This month')]];
    const qOn = RP.to === td ? (RP.from === td ? 't' : RP.from === addDays(td, -6) ? '7' : RP.from === addDays(td, -29) ? '30' : RP.from === td.slice(0, 8) + '01' ? 'm' : '') : RP.from === RP.to && RP.from === addDays(td, -1) ? 'y' : '';
    const sts = [['all', t('ទាំងអស់', 'All')], ['live', t('⏱ កំពុងទម្លាក់', '⏱ Unloading')], ['done', t('✅ រួចរាល់', '✅ Done')], ['dmg', t('⚠️ ខូចខាត', '⚠️ Damaged')], ['less', t('⬇ ទទួលខ្វះ', '⬇ Received less')]];
    const owns = [['all', t('ឡានទាំងអស់', 'All trucks')], ['ISI', 'ISI'], ['3PL', '3PL']];
    view(`<div class="fb-wrap">${FB.head('rep', `📊 ${t('របាយការណ៍ទទួលទំនិញ', 'Goods receipt report')}`, `<button class="fb-btn" id="xls" type="button">${FB.xl} Excel</button>`, () => { RP = { q: '', st: 'all', own: 'all', from: '', to: '' }; renderSum(); })}
      ${FB.panel('rep', FB.seg(quick, qOn, 'qd') + FB.range('rFrom', 'rTo', RP.from, RP.to) + FB.show('rGo') + FB.seg(sts, RP.st, 'rs', true) + FB.seg(owns, RP.own, 'ro') +
        FB.search('rq', t('ស្វែងរក៖ PO, សម្ភារៈ, Batch, ផ្លាកលេខ, DN', 'Search: PO, material, batch, plate, DN'), RP.q))}</div>
      <div class="repk"><span class="key"><b>${done.length}</b> ${t('ឡានរួច', 'trucks done')}</span><span class="key"><b>${fmt(tn, 1)}</b> t</span>
        <span class="key"><b>${avgM == null ? '–' : fmt(avgM)}</b> ${t('នាទី/ឡាន', 'min/truck')}</span><span class="key"><b>${avgP == null ? '–' : fmt(avgP, 1)}</b> ${t('ត/នាក់/ម៉', 't/person/h')}</span>
        <span class="key bad"><b>${recs.filter(isDamaged).length}</b> ${t('ខូចខាត', 'damaged')}</span><span class="key warn"><b>${recs.filter(isLess).length}</b> ${t('ទទួលខ្វះ', 'received less')}</span>
        <span class="sp"></span>${canPlan() ? `<button type="button" class="tc-btn" id="repCols">⚙️ ${t('ជួរឈរ', 'Columns')}</button>` : ''}</div>
      ${lines.length ? `<div class="rep-wrap"><table class="rep-tbl" data-nocols>
        <thead><tr>${cols.map(c => `<th${c[3] ? ' class="n"' : ''}>${esc(t(c[1], c[2]))}</th>`).join('')}</tr></thead>
        <tbody>${lines.map(([r, i]) => `<tr class="${+i.dmgQty > 0 ? 'r-dmg' : isLessItem(i) ? 'r-less' : !r.end ? 'r-live' : ''}">${cols.map(c => cell(c, r, i)).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr>${foot}</tr></tfoot></table></div>` : `<div class="card empty">${t('រកមិនឃើញ', 'Nothing found')}</div>`}
      <p class="hint center">${lines.length} ${t('ជួរ', 'rows')} · ${t('ផលិតភាព = បរិមាណទទួល ÷ ម៉ោង ÷ ចំនួនបុគ្គលិកឃ្លាំង', 'Productivity = qty received ÷ hours ÷ manpower')}</p>`);
    $$('[data-qd]').forEach(b => { b.onclick = () => { const k = b.dataset.qd; RP.to = td;
      RP.from = k === 't' ? td : k === '7' ? addDays(td, -6) : k === '30' ? addDays(td, -29) : k === 'm' ? td.slice(0, 8) + '01' : (RP.to = addDays(td, -1)); renderSum(); }; });
    $$('[data-rs]').forEach(b => { b.onclick = () => { RP.st = b.dataset.rs; renderSum(); }; });
    $$('[data-ro]').forEach(b => { b.onclick = () => { RP.own = b.dataset.ro; renderSum(); }; });
    $('#rGo').onclick = () => { const a = $('#rFrom').value, z = $('#rTo').value; if (a && z) { RP.from = a < z ? a : z; RP.to = a < z ? z : a; } renderSum(); };
    $('#rFrom').onchange = e => { if (e.target.value) { RP.from = e.target.value; if (RP.from > RP.to) RP.to = RP.from; renderSum(); } };
    $('#rTo').onchange = e => { if (e.target.value) { RP.to = e.target.value; if (RP.to < RP.from) RP.from = RP.to; renderSum(); } };
    const qi = $('#rq'); qi.oninput = () => { RP.q = qi.value; const pos = qi.selectionStart; renderSum(); const n = $('#rq'); n.focus(); n.setSelectionRange(pos, pos); };
    $('#xls').onclick = () => repExcel(cols, lines);
    const cb = $('#repCols'); if (cb) cb.onclick = () => repColsDialog();
  }
  // Excel of the columns shown, numbers kept as numbers
  async function repExcel(cols, lines) {
    const head = cols.map(c => c[2]);
    const rows = lines.map(([r, i]) => cols.map(c => { const v = repVal(c[0], r, i); return c[0] === 'date' ? showDate(v) : c[0] === 'eta' ? showEta(v) : c[0] === 'status' ? (r.end ? 'Done' : 'Unloading') : v; }));
    try {
      await loadXlsx();
      const ws = window.XLSX.utils.aoa_to_sheet([head].concat(rows)), wb = window.XLSX.utils.book_new();
      ws['!cols'] = head.map((h, n) => ({ wch: Math.min(40, Math.max(h.length, ...rows.slice(0, 200).map(x => String(x[n] == null ? '' : x[n]).length)) + 2) }));
      window.XLSX.utils.book_append_sheet(wb, ws, 'Inbound Report');
      window.XLSX.writeFile(wb, 'Inbound_Report_' + RP.from + '_' + RP.to + '.xlsx');
    } catch (e) {
      const qv = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + [head].concat(rows).map(x => x.map(qv).join(',')).join('\r\n')], { type: 'text/csv' }));
      a.download = 'Inbound_Report.csv'; document.body.appendChild(a); a.click(); a.remove();
    }
  }
  // ⚙️ Columns (reviewers and admins): tick to show, ▲▼ to order; saved on the Apps Script for everyone
  function repColsDialog() {
    let keys = repCols().slice();
    const back = document.createElement('div');
    back.className = 'tc-back';
    const nm = k => { const c = REP_COLS.find(x => x[0] === k); return t(c[1], c[2]); };
    const draw = () => {
      const rest = REP_COLS.filter(c => keys.indexOf(c[0]) < 0);
      back.innerHTML = `<div class="tc-dlg" role="dialog" aria-modal="true"><h3>⚙️ ${t('ជួរឈររបាយការណ៍', 'Report columns')}</h3>
        <p>${t('ធីក = បង្ហាញ · ▲▼ ប្តូរលំដាប់ · សម្រាប់អ្នកប្រើទាំងអស់', 'Ticked = shown · ▲▼ to order · for everyone')}</p>
        <div class="tc-list">${keys.map((k, n) => `<div class="tc-row"><label><input type="checkbox" checked data-i="${n}"> ${esc(nm(k))}</label><button type="button" class="tc-btn" data-up="${n}" ${n ? '' : 'disabled'}>▲</button><button type="button" class="tc-btn" data-dn="${n}" ${n < keys.length - 1 ? '' : 'disabled'}>▼</button></div>`).join('')}
        ${rest.map(c => `<div class="tc-row tc-off"><label><input type="checkbox" data-add="${c[0]}"> ${esc(t(c[1], c[2]))}</label></div>`).join('')}</div>
        <div class="tc-btns"><button type="button" class="tc-btn" data-act="reset">↺ ${t('លំនាំដើម', 'Default')}</button><span class="tc-sp"></span><button type="button" class="tc-btn" data-act="no">${t('បោះបង់', 'Cancel')}</button><button type="button" class="tc-btn tc-ok" data-act="ok">💾 ${t('រក្សាទុក', 'Save')}</button></div></div>`;
      back.querySelectorAll('input[data-i]').forEach(c => { c.onchange = () => { if (keys.length > 1) keys.splice(+c.dataset.i, 1); draw(); }; });
      back.querySelectorAll('input[data-add]').forEach(c => { c.onchange = () => { keys.push(c.dataset.add); draw(); }; });
      back.querySelectorAll('[data-up]').forEach(b => { b.onclick = () => { const n = +b.dataset.up; keys.splice(n - 1, 0, keys.splice(n, 1)[0]); draw(); }; });
      back.querySelectorAll('[data-dn]').forEach(b => { b.onclick = () => { const n = +b.dataset.dn; keys.splice(n + 1, 0, keys.splice(n, 1)[0]); draw(); }; });
      back.querySelector('[data-act="reset"]').onclick = () => { keys = REP_DEF.slice(); draw(); };
      back.querySelector('[data-act="no"]').onclick = () => back.remove();
      back.querySelector('[data-act="ok"]').onclick = async () => {
        if (keys.indexOf('batch') < 0) keys.push('noBatch');
        if (keys.indexOf('entrance') < 0) keys.push('noEntrance');
        back.remove(); REPC = keys.slice(); set('ib_repcols', JSON.stringify(keys)); renderSum();
        if (DEMO) return toast('✅ ' + t('បានរក្សាទុក', 'Saved'));
        try {
          await api('reportCols', { cols: keys });
          try { const b = JSON.parse(get('ib_boot') || 'null'); if (b) { b.reportCols = keys; set('ib_boot', JSON.stringify(b)); } } catch (e) { /* cache only */ }
          toast('✅ ' + t('បានរក្សាទុកសម្រាប់អ្នកប្រើទាំងអស់', 'Saved for everyone'));
        } catch (e) { toast('⚠️ ' + t('រក្សាទុកតែលើឧបករណ៍នេះ', 'Saved on this device only') + ': ' + e.message); }
      };
    };
    draw();
    back.addEventListener('click', e => { if (e.target === back) back.remove(); });
    document.body.appendChild(back);
  }

  // ------------------------------------------------------------------ start menu (Kim, 28 Oct 2026): Receive goods | Incoming Plan
  const canPlan = () => DEMO || !!(USER && (USER.admin || USER.reviewer));
  const canFixDone = () => canPlan() || !!(USER && USER.fixer);   // Executives also fix a Done receipt (Kim, 14 Dec 2026)
  function renderMenu() {
    paintTabs('');
    const open = pendingPOs().length;
    view(siteBar() + tomorrowBar() + `
      <div class="menu2">
        <a class="mtile" href="#/today"><span class="mi">🚛</span><b>${t('ទទួលទំនិញ', 'Receive goods')}</b>
          <small>${t('កត់ត្រាឡានមកដល់ ទម្លាក់ និងទទួល', 'Record trucks arriving, unloading and received')}</small>
          <em>${VD().filter(isLive).length} ${t('កំពុងទម្លាក់', 'unloading')} · ${open} PO ${t('កំពុងរង់ចាំ', 'pending')}</em></a>
        <a class="mtile" href="#/plan"><span class="mi">📑</span><b>${t('ផែនការទំនិញចូល', 'Incoming Plan')}</b>
          <small>${t('ផ្ទុកផែនការទំនិញចូល', 'Upload the Incoming Plan')}</small>
          <em>${VPOS().length} PO · ${t('សម្រាប់ Supervisor / Admin', 'Supervisor / Admin only')}</em></a>
      </div>${waitBox()}`);
    bindWait();
  }

  // ------------------------------------------------------------------ Incoming Plan (Supervisor / Admin)
  const planKg = po => PLAN.filter(x => x.po === po).reduce((s, x) => s + (+x.kg || 0), 0);
  const poRecvd = po => PLAN.filter(x => x.po === po).reduce((s, x) => s + recvd(x.po, x.material, undefined, x.batch), 0);
  const poHead = po => PLAN.find(x => x.po === po) || {};
  const hasTrucks = po => DATA.some(r => posOf(r).indexOf(po) >= 0);
  function poStatus(po) {
    const k = planKg(po), r = poRecvd(po);
    if (!r) return `<span class="badge live">🕓 ${t('មិនទាន់មក', 'Not arrived')}</span>`;
    if (r < k) return `<span class="badge diff">◐ ${t('មកខ្លះ', 'Partly received')}</span>`;
    return `<span class="badge ok">✅ ${t('ទទួលគ្រប់', 'Complete')}</span>`;
  }
  let PQ = '';
  function renderPlan() {
    paintTabs('plan');
    if (!canPlan()) return view(`<div class="card done"><div class="emoji">🔒</div><h2>${t('សម្រាប់ Supervisor / Admin', 'Supervisor / Admin only')}</h2></div>`);
    const q = PQ.toLowerCase();
    const pos = VPOS().filter(po => { const h = poHead(po); return !q || [po, h.inbound, h.ref, h.supplier].concat(PLAN.filter(x => x.po === po).map(x => x.material + ' ' + x.desc)).join(' ').toLowerCase().includes(q); })
      .sort((a, b) => String(etaOf(poHead(b).eta) || '').localeCompare(String(etaOf(poHead(a).eta) || '')));
    // Grouped by ETA year and month (Kim, 6 Nov 2026): a header per month with the PO count and tonnes
    const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
    const ym = po => { const m = String(etaOf(poHead(po).eta) || '').match(/^(\d{4})-(\d\d)/); return m ? m[1] + '-' + m[2] : ''; };
    const ymTxt = k => k ? MON[+k.slice(5) - 1] + ' ' + k.slice(0, 4) : t('គ្មាន ETA', 'No ETA');
    let lastYm = null;
    view(siteBar() + `
      <div class="upl2"><label class="btn ok big upl"><input type="file" id="xfile" accept=".xlsx,.xls,.csv" hidden>⬆️ ${t('ផ្ទុកផែនការទំនិញចូល', 'Upload Incoming Plan')}</label>
      <a class="btn big tmpl" href="packing-list-template.xlsx" download target="_blank" rel="noopener">⬇️ ${t('ទាញយកគំរូ Excel', 'Download template')}</a></div>
      <div class="fb-wrap">${FB.head('plan', `📑 ${t('ផែនការទំនិញចូល', 'Incoming plan')}`, '', () => { PQ = ''; renderPlan(); })}
      ${FB.panel('plan', FB.search('pq', t('ស្វែងរក៖ PO, អ្នកផ្គត់ផ្គង់, សម្ភារៈ', 'Search: PO, supplier, material'), PQ))}</div>
      <div class="list">${pos.map(po => {
        const h = poHead(po), k = planKg(po), r = poRecvd(po), n = PLAN.filter(x => x.po === po).length, g = ym(po);
        let head = '';
        if (g !== lastYm) { lastYm = g; const grp = pos.filter(x => ym(x) === g); head = `<div class="daylabel ymlabel">📅 ${esc(ymTxt(g))} · ${grp.length} PO · ${fmt(grp.filter(x => isW(UL(PLAN.find(y => y.po === x)))).reduce((s, x) => s + planKg(x), 0) / 1000, 1)} t</div>`; }
        return head + `<a class="item" href="#/plan/${encodeURIComponent(po)}">
          <div class="top"><span class="id">📑 ${esc(po)}${!SITE && h.site ? ` <span class="whtag">🏭 ${esc(h.site)}</span>` : ''}</span>${poStatus(po)}</div>
          <div class="ttl">${esc(h.supplier || '–')}</div>
          <div class="meta">${esc(h.inbound || '')} · ETA ${esc(showEta(h.eta) || '–')} · ${n} ${t('មុខ', 'lines')}</div>
          <div class="prog"><i style="width:${k ? Math.min(100, r / k * 100) : 0}%"></i></div>
          <div class="meta pmeta"><span>${t('បានទទួល', 'Received')} ${isW(UL(PLAN.find(x => x.po === po))) ? `<b>${fmt(r / 1000, 1)}</b> / ${fmt(k / 1000, 1)} t` : `<b>${fmt(r)}</b> / ${fmt(k)} ${esc(UL(PLAN.find(x => x.po === po)))}`}</span><b class="pct">${pctTxt(r, k)}</b></div></a>`;
      }).join('') || `<div class="empty">${t('មិនទាន់មាន PO', 'No PO yet')}</div>`}</div>`);
    $('#xfile').onchange = e => { const f = e.target.files[0]; if (f) readExcel(f); };
    const qi = $('#pq'); qi.oninput = () => { PQ = qi.value; const p = qi.selectionStart; renderPlan(); const n = $('#pq'); n.focus(); n.setSelectionRange(p, p); };
  }
  // % of completion (Kim, 1 Nov 2026); floor so a nearly done PO never shows 100%
  function pctTxt(r, k) { if (!k) return '–'; const p = r / k * 100; return (p >= 100 ? Math.round(p) : Math.floor(p)) + '%'; }
  function renderPo(po) {
    paintTabs('plan');
    const lines = PLAN.filter(x => x.po === po); if (!lines.length) { location.hash = '#/plan'; return; }
    const h = lines[0], kv = (l, v) => `<div><small>${l}</small><b>${v}</b></div>`;
    view(`
      <div class="head2"><h2>📑 ${esc(po)}</h2><a class="link" href="#/plan">✕</a></div>
      <div style="margin:-4px 2px 12px">${poStatus(po)}</div>
      <section class="card"><div class="kvs">
        ${kv(t('លេខ Inbound', 'Inbound Number'), esc(h.inbound || '–'))}${kv('Ref. No.', esc(h.ref || '–'))}
        ${kv(t('អ្នកផ្គត់ផ្គង់', 'Supplier'), esc(h.supplier || '–'))}${kv('ETA', esc(showEta(h.eta) || '–'))}
        ${kv(t('ផែនការ', 'Planned'), fmt(planKg(po)) + ' ' + UL(h))}${kv(t('បានទទួល', 'Received'), fmt(poRecvd(po)) + ' ' + UL(h))}
        ${kv(t('ភាគរយបញ្ចប់', '% Completion'), pctTxt(poRecvd(po), planKg(po)))}
      </div></section>
      <section class="card"><h2>📦 ${t('មុខទំនិញ', 'Lines')} (${lines.length})</h2>
        <table class="tb pl"><tr><th>${t('សម្ភារៈ', 'Material')}</th><th class="n">${t('ផែនការ', 'Plan')}</th><th class="n">${t('ទទួល', 'Recv.')}</th><th class="n">${t('នៅសល់', 'Left')}</th></tr>
        ${lines.map(x => { const r = recvd(x.po, x.material, undefined, x.batch); return `<tr><td><b>${esc(x.material)}</b><small>${esc(x.desc)}</small></td><td class="n">${fmt(x.kg)}</td><td class="n">${fmt(r)}</td><td class="n${left(x) ? '' : ' okc'}">${left(x) ? fmt(left(x)) : '✅'}</td></tr>`; }).join('')}
        </table><p class="hint">${esc(UL(h))} · ${esc(h.plant || '')} ${esc(h.sloc || '')}</p></section>
      ${hasTrucks(po) ? `<p class="hint center">🔒 ${t('មានឡានទទួលរួចហើយ មិនអាចលុប PO នេះបានទេ។ ផ្ទុក Excel ម្តងទៀតដើម្បីកែ។', 'Trucks were received on this PO, so it cannot be deleted. Upload the Excel again to update it.')}</p>`
        : `<button class="btn bad" id="delPo" style="width:100%">🗑️ ${t('លុប PO នេះ', 'Delete this PO')}</button>`}`);
    const d = $('#delPo'); if (d) d.onclick = () => {
      if (d.dataset.sure !== '1') { d.dataset.sure = '1'; d.textContent = '⚠️ ' + t('ចុចម្តងទៀតដើម្បីលុប', 'Tap again to delete'); return; }
      if (!DEMO) { planCall('planDel', { po }, d).then(p => { if (p) { toast('🗑️ ' + t('បានលុប ', 'Deleted ') + po); location.hash = '#/plan'; } }); return; }
      setPlan(PLAN.filter(x => x.po !== po)); save(); toast('🗑️ ' + t('បានលុប ', 'Deleted ') + po); location.hash = '#/plan';
    };
  }

  // Excel: Kim's "Incoming Packing List Template" (sheet PKL). The heading row is found by its names, so extra
  // title rows or moved columns are fine.
  let UP = null;   // { file, lines, skipped, missing }
  const COLS = { material: ['material'], desc: ['description', 'material description'], plant: ['plant'], sloc: ['sloc'], kg: ['qty', 'quantity', 'kg'], uom: ['uom', 'unit'], pcs: ['pcs', 'pc'],
    po: ['po number', 'po'], inbound: ['inbound no.', 'inbound no', 'inbound number'], ref: ['ref. no', 'ref. no.', 'ref no'], eta: ['eta'], supplier: ['supplier'], site: ['warehouse', 'wh', 'site'] };
  const NEED = ['material', 'kg', 'po'];
  const uomOf = v => { const u = String(v || '').trim().toUpperCase(); return !u || /^[\d.,]+$/.test(u) || u === 'KG' || u === 'KGS' ? 'Kg' : u === 'PCS' || u === 'PC' || u === 'EA' ? 'PC' : u === 'T' || u === 'TON' ? 'Ton' : u; };
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = '../vendor/xlsx.mini.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  }
  const MON3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const etaOf = v => {
    if (v instanceof Date) return ymd(new Date(v.getTime() + 12 * 3600000));   // dates come in at UTC midnight: keep the day
    const s = String(v == null ? '' : v).trim(); let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/))) return m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
    const mo = (m = s.match(/^(\d{1,2})[\s./-]*([A-Za-z]{3})[A-Za-z]*[\s.,/-]*(\d{4})$/)) && MON3.indexOf(m[2].toLowerCase());   // 31-Oct-2026
    if (mo >= 0 && mo !== null && m) return m[3] + '-' + pad(mo + 1) + '-' + pad(m[1]);
    return s;
  };
  async function readExcel(f) {
    toast('⏳ ' + t('កំពុងអាន ', 'Reading ') + f.name);
    try {
      await loadXlsx();
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
      const ws = wb.Sheets['PKL'] || wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      const hi = rows.findIndex(r => r.some(c => String(c).trim().toLowerCase() === 'material') && r.some(c => /^po/i.test(String(c).trim())));
      if (hi < 0) throw new Error(t('រកមិនឃើញជួរក្បាល (Material, Qty, PO Number)', 'Heading row not found (Material, Qty, PO Number)'));
      const head = rows[hi].map(c => String(c).trim().toLowerCase());
      const ix = {}; Object.keys(COLS).forEach(k => { ix[k] = head.findIndex(h => COLS[k].indexOf(h) >= 0); });
      const missing = Object.keys(COLS).filter(k => ix[k] < 0);
      if (NEED.some(k => ix[k] < 0)) throw new Error(t('ខ្វះជួរឈរ៖ ', 'Missing columns: ') + NEED.filter(k => ix[k] < 0).join(', '));
      const v = (r, k) => ix[k] < 0 ? '' : r[ix[k]];
      const lines = [], skipped = [];
      rows.slice(hi + 1).forEach((r, i) => {
        if (!r.some(c => String(c).trim())) return;
        const l = { po: String(v(r, 'po')).replace(/\s+/g, '').toUpperCase(), material: String(v(r, 'material')).trim(), desc: String(v(r, 'desc')).trim(),
          plant: String(v(r, 'plant')).trim(), sloc: String(v(r, 'sloc')).trim(), kg: +String(v(r, 'kg')).replace(/,/g, '') || 0, uom: uomOf(v(r, 'uom')), pcs: String(v(r, 'pcs')).trim(),
          inbound: String(v(r, 'inbound')).trim(), ref: String(v(r, 'ref')).trim(), eta: etaOf(v(r, 'eta')), supplier: String(v(r, 'supplier')).trim(), site: String(v(r, 'site')).trim() || SITE || '' };
        l.po = npo(l.po);
        if (!l.po || !l.material || !l.kg) skipped.push(hi + i + 2); else lines.push(l);
      });
      if (!lines.length) throw new Error(t('គ្មានជួរដែលមាន PO, Material និង Qty', 'No rows with PO, Material and Qty'));
      UP = { file: f.name, lines, skipped, missing };
      location.hash = '#/plan-up';
    } catch (e) { toast('⚠️ ' + (e.message || e)); }
  }
  // live: the server rewrites the Incoming Plan tab and sends the new plan back
  async function planCall(action, payload, btn) {
    if (sending) return null;
    sending = true;
    const html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ' + t('កំពុងរក្សាទុក…', 'Saving…');
    try { const p = await api(action, payload); setPlan(p); save(); return p; }
    catch (e) { toast('⚠️ ' + e.message); return null; }
    finally { sending = false; if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
  }
  // Same PO again: its lines are replaced by the file; lines already received and not in the file stay.
  function mergePlan(lines) {
    const pos = Array.from(new Set(lines.map(l => l.po)));
    const keep = PLAN.filter(x => pos.indexOf(x.po) < 0 || (recvd(x.po, x.material) > 0 && !lines.some(l => l.po === x.po && l.material === x.material)));
    return keep.concat(lines);
  }
  function renderUpload() {
    paintTabs('plan');
    if (!UP) { location.hash = '#/plan'; return; }
    const pos = Array.from(new Set(UP.lines.map(l => l.po)));
    view(`
      <div class="head2"><h2>⬆️ ${t('ពិនិត្យមុនរក្សាទុក', 'Check before saving')}</h2><a class="link" href="#/plan">✕</a></div>
      <p class="hint">📄 ${esc(UP.file)} · ${UP.lines.length} ${t('ជួរ', 'rows')} · ${pos.length} PO</p>
      ${UP.skipped.length ? `<div class="cmp"><div class="warn">⚠️ ${t('រំលងជួរ (ខ្វះ PO / Material / Qty)៖ ', 'Rows skipped (no PO / Material / Qty): ')}${UP.skipped.slice(0, 12).join(', ')}${UP.skipped.length > 12 ? '…' : ''}</div></div>` : ''}
      ${UP.missing.length ? `<div class="cmp"><div class="warn">ℹ️ ${t('គ្មានជួរឈរ៖ ', 'Columns not in the file: ')}${esc(UP.missing.join(', '))}</div></div>` : ''}
      ${pos.map(po => {
        const ls = UP.lines.filter(l => l.po === po), h = ls[0], old = PLAN.filter(x => x.po === po).length;
        return `<section class="card mt"><div class="top"><h2 style="margin:0">📑 ${esc(po)}</h2>${old ? `<span class="badge diff">♻️ ${t('ជំនួស', 'Replaces')} ${old} ${t('ជួរ', 'lines')}</span>` : `<span class="badge ok">＋ ${t('ថ្មី', 'New')}</span>`}</div>
          <div class="meta">${esc(h.supplier || '–')} · ${esc(h.inbound || '')} · ${esc(h.ref || '')} · ETA ${esc(showEta(h.eta) || '–')}</div>
          <table class="tb pl mt"><tr><th>${t('សម្ភារៈ', 'Material')}</th><th class="n">${t('ចំនួន', 'Qty')}</th><th class="n">UoM</th></tr>
          ${ls.map(l => `<tr><td><b>${esc(l.material)}</b><small>${esc(l.desc)}</small></td><td class="n">${fmt(l.kg)}</td><td class="n">${esc(l.uom || 'Kg')}</td></tr>`).join('')}
          <tr class="totr"><td>${t('សរុប', 'Total')}</td><td class="n">${fmt(ls.reduce((s, l) => s + l.kg, 0))}</td><td></td></tr></table></section>`;
      }).join('')}
      <button class="btn ok big mt" id="saveUp">💾 ${t('រក្សាទុកក្នុងផែនការ', 'Save to Incoming Plan')}</button>`);
    $('#saveUp').onclick = async () => {
      if (!DEMO) { if (!await planCall('planSave', { lines: UP.lines }, $('#saveUp'))) return; } else { setPlan(mergePlan(UP.lines)); save(); } toast('✅ ' + t('បានរក្សាទុក ', 'Saved ') + UP.lines.length + t(' ជួរ', ' rows')); UP = null; location.hash = '#/plan'; };
  }
  // by hand: PO details once, then one or more lines
  let NP = null;
  function renderPlanNew() {
    paintTabs('plan');
    if (!NP) NP = { po: '', inbound: '', ref: '', eta: '', supplier: '', lines: [{ material: '', desc: '', kg: '', uom: 'Kg' }] };
    const f = (k, km, en, ty, req) => `<label class="f">${t(km, en)}${req ? ' <span class="req">*</span>' : ''}</label><input class="in" data-np="${k}" type="${ty || 'text'}" value="${esc(NP[k])}">`;
    view(`
      <div class="head2"><h2>✍️ ${t('បន្ថែម PO', 'Add a PO')}</h2><a class="link" href="#/plan">✕</a></div>
      <section class="card">${f('po', 'លេខ PO', 'PO Number', '', 1)}${f('inbound', 'លេខ Inbound', 'Inbound Number')}${f('ref', 'Ref. No.', 'Ref. No.')}${f('eta', 'ETA', 'ETA', 'date')}${f('supplier', 'អ្នកផ្គត់ផ្គង់', 'Supplier')}</section>
      ${NP.lines.map((l, i) => `<section class="card mt"><h2><span class="n">${i + 1}</span>${t('មុខទំនិញ', 'Line')}${NP.lines.length > 1 ? `<button class="btn sm ghost" data-rm="${i}" style="margin-left:auto">✕</button>` : ''}</h2>
        <label class="f">${t('សម្ភារៈ', 'Material')} <span class="req">*</span></label><input class="in" data-ln="${i}" data-k="material" value="${esc(l.material)}" inputmode="numeric">
        <label class="f">${t('ការពិពណ៌នា', 'Description')}</label><input class="in" data-ln="${i}" data-k="desc" value="${esc(l.desc)}">
        <div class="timebox"><div><label class="f">${t('ចំនួន', 'Qty')} <span class="req">*</span></label><input class="in" data-ln="${i}" data-k="kg" value="${esc(l.kg)}" inputmode="decimal"></div>
        <div><label class="f">UoM</label><select class="in" data-ln="${i}" data-k="uom">${UOMS.map(u => `<option${u === (l.uom || 'Kg') ? ' selected' : ''}>${u}</option>`).join('')}</select></div></div></section>`).join('')}
      <button class="btn mt" id="addLn" style="width:100%">＋ ${t('បន្ថែមមុខទំនិញ', 'Add a line')}</button>
      <button class="btn ok big mt" id="saveNp">💾 ${t('រក្សាទុក', 'Save')}</button>`);
    const grab = () => { $$('[data-np]').forEach(el => { NP[el.dataset.np] = el.value.trim(); }); $$('[data-ln]').forEach(el => { NP.lines[+el.dataset.ln][el.dataset.k] = el.value.trim(); }); };
    const mark = () => { $$('[data-np="po"],[data-k="material"],[data-k="kg"]').forEach(el => el.classList.toggle('need', !el.value.trim())); };
    $$('#view input').forEach(el => { el.oninput = mark; }); mark();
    $('#addLn').onclick = () => { grab(); NP.lines.push({ material: '', desc: '', kg: '', uom: 'Kg' }); renderPlanNew(); };
    $$('[data-rm]').forEach(b => { b.onclick = () => { grab(); NP.lines.splice(+b.dataset.rm, 1); renderPlanNew(); }; });
    $('#saveNp').onclick = async () => {
      grab();
      let po = npo(NP.po);
      const ls = NP.lines.filter(l => l.material && +String(l.kg).replace(/,/g, '') > 0);
      if (!po || !ls.length) { toast('⚠️ ' + t('សូមបំពេញប្រអប់ពណ៌ក្រហម', 'Please fill the red boxes')); return; }
      if (POS.indexOf(po) >= 0) { toast('⚠️ ' + po + t(' មានរួចហើយ', ' already exists')); return; }
      const add = ls.map(l => ({ po, inbound: NP.inbound, ref: NP.ref, eta: NP.eta, supplier: NP.supplier, material: l.material, desc: l.desc, plant: 'KMH1', sloc: '', kg: +String(l.kg).replace(/,/g, ''), uom: l.uom || 'Kg', site: SITE || '' }));
      if (!DEMO) { if (!await planCall('planSave', { lines: add }, $('#saveNp'))) return; } else { setPlan(PLAN.concat(add)); save(); } toast('✅ ' + t('បានរក្សាទុក ', 'Saved ') + po); NP = null; location.hash = '#/plan/' + encodeURIComponent(po);
    };
  }

  // ------------------------------------------------------------------ router
  function screen() {
    const h = location.hash.replace(/^#\/?/, '');
    document.body.classList.toggle('wide', h === 'sum');   // the report table uses the full width on computers
    if (h === 'site' || (siteOn() && SITE === null)) return renderSite();
    if (h.indexOf('newtk/') === 0) return renderFromScale(decodeURIComponent(h.slice(6)));
    if (h === 'new') return renderForm('');
    if (h.indexOf('edit/') === 0) return renderForm(h.slice(5));
    if (h.indexOf('r/') === 0) return renderOne(h.slice(2));
    if (h === 'log') return renderLog();
    if (h === 'sum') return renderSum();
    if (h === 'sched') return renderSched();
    if (h === 'plan') return renderPlan();
    if (h === 'plan-up') return renderUpload();
    if (h === 'plan-new') return renderPlanNew();
    if (h.indexOf('plan/') === 0) return renderPo(decodeURIComponent(h.slice(5)));
    if (h === 'today' || !canPlan()) return renderHome();
    return renderMenu();
  }
  // choose the warehouse (people with several, or All); the choice is remembered on the phone
  function renderSite() {
    paintTabs('');
    const card = (code, sub, on) => {
      const rs = DATA.filter(r => !code || r.site === code), live = rs.filter(isLive).length;
      const pos = POS.filter(po => PLAN.some(x => x.po === po && (!code || x.site === code)) && pendingLines(po).length).length;
      return `<a class="item whcard${on ? ' on' : ''}" href="#/" data-site="${esc(code)}"><span class="whico">${code ? '🏭' : '🌐'}</span>
        <span class="whtx"><b>${code ? esc(code) : t('ទាំងអស់', 'All warehouses')}</b><small>⏱ ${live} ${t('កំពុងទម្លាក់', 'unloading')} · 📑 ${pos} PO ${t('មិនទាន់ទទួលគ្រប់', 'pending')}</small></span><span class="whgo">›</span></a>`;
    };
    view(`<h2 class="whh">🏭 ${t('ជ្រើសឃ្លាំង', 'Choose your warehouse')}</h2><p class="hint">${t('កម្មវិធីនឹងចាំការជ្រើសរើសនេះ។', 'The app remembers your choice.')}</p>
      <div class="list">${SITES.map(s => card(s, '', s === SITE)).join('')}${ALLS ? card('', '', SITE === '') : ''}</div>`);
    $$('[data-site]').forEach(a => { a.onclick = e => { e.preventDefault(); setSite(a.dataset.site); location.hash = '#/'; screen(); }; });
  }
  // live timers tick every 20 s without redrawing the screen
  setInterval(() => { $$('[data-timer]').forEach(el => { const r = byId(el.dataset.timer); if (r) { const m = spentMin(r); el.textContent = clock(m); el.classList.toggle('slow', m > 60); } }); }, 20000);

  const prefersDark = () => window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  const paintTheme = () => { const th = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); $('#themeBtn').textContent = th === 'dark' ? '☀️' : '🌙'; };
  $('#themeBtn').onclick = () => { const now = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); const next = now === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', next); set('fr_theme', next); paintTheme(); };
  paintTheme();
  if (window.LANG) { LANG.button($('#langBtn')); LANG.onChange(() => { paintStatic(); paintDemo(); screen(); }); }
  function paintDemo() { if (DEMO) { const d = $('#demo'); d.hidden = false; d.textContent = t('🧪 សាកល្បង — ទិន្នន័យគំរូ មិនរក្សាទុកក្នុង Sheet', '🧪 Demo — sample data, not saved to the Sheet'); } }
  paintDemo();
  window.ISTEEL_REFRESH = () => { if (formOpen()) { toast(t('កំពុងបំពេញទម្រង់', 'Form in progress')); return; } screen(); refresh(); };
  // opened from the Telegram button through go.html (?tk=ticket): go to that truck (Kim, 17 Nov 2026)
  { const m = location.search.match(/[?&]tk=([^&]+)/); if (m) history.replaceState(null, '', location.pathname + '#/newtk/' + m[1]); }
  { const m = location.search.match(/[?&]r=([^&]+)/); if (m) history.replaceState(null, '', location.pathname + '#/r/' + m[1]); }
  load(); paintStatic(); window.addEventListener('hashchange', screen);
  if (!DEMO && !signedIn()) showBlocked({ code: 'AUTH', message: t('ការចូលគណនីត្រូវធ្វើនៅទំព័រដើម STEEL។', 'Sign in once on the STEEL home menu, then come back.') });
  else { screen(); refresh(); }
  // screens refresh in the background every minute and when the phone comes back to the app (not while a form is open)
  if (window.LIVE && !DEMO) LIVE.start({ run: () => refresh(true), every: 30000, busy: formOpen });
})();
