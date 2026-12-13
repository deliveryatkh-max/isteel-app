/**
 * Task Dashboard (PK, 2-3 Dec 2026). Private: reads PK's Tasks Google Sheet through the Master App Apps Script
 * (action tasksList, admins only) with the iSteel Google sign-in. No public link. Alerts (Telegram + email) run in the same script.
 */
(function () {
  'use strict';
  const API = (window.APP_CONFIG || {}).API_URL, TOKEN_KEY = 'fr_id_token';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = n => ('0' + n).slice(-2);
  let HEAD = [], ROWS = [], LOG = [], ATT = [], AT = 0, ERR = '', busy = false, SEL = '', SET = null, TG = false;
  let F = Object.assign({ q: '', st: '', owner: '', pri: '', cat: '', grp: '', card: '', type: '', dept: '', appr: '', due: '', view: 'table' }, (() => { try { return JSON.parse(get('tk_f')) || {}; } catch (e) { return {}; } })());
  const saveF = () => set('tk_f', JSON.stringify(F));

  const GNAME = 'Group Category L1';
  let GM = (() => { try { return JSON.parse(get('tk_groups')) || {}; } catch (e) { return {}; } })();   // category (L2) -> group (L1), saved in this browser
  const l2 = c => String(c || '').trim();
  const grpOf = c => { c = l2(c); if (!c) return ''; return GM[c] || (c.split(/[\s\-_/:,(]+/)[0] || c); };   // default L1 = first word, e.g. "SAP Master Data" -> "SAP"
  const col = name => HEAD.findIndex(h => h.trim().toLowerCase() === name.toLowerCase());
  const val = (r, name) => { if (name === GNAME) return grpOf(val(r, 'Task Category')); if (name === 'Alert') return alertOf(r).txt; if (name === 'Progress') return progTxt(r); if (name === 'Record Type') return typeOf(r); const i = col(name); return i < 0 ? '' : String(r[i] || '').trim(); };
  const VH = () => { const h = HEAD.slice(); const i = h.findIndex(x => x.toLowerCase() === 'task category'); h.splice(i < 0 ? h.length : i, 0, GNAME); const j = h.findIndex(x => x.toLowerCase() === 'status'); h.splice(j < 0 ? h.length : j + 1, 0, 'Alert', 'Progress'); return h; };
  function toDate(v) {   // yyyy-mm-dd, dd/mm/yyyy, dd-Mon-yyyy
    v = String(v || '').trim(); let m;
    if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], m[2] - 1, +m[3]);
    if ((m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/))) return new Date(+m[3], m[2] - 1, +m[1]);
    if ((m = v.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{4})/))) { const k = MON.findIndex(x => x.toLowerCase() === m[2].toLowerCase()); if (k >= 0) return new Date(+m[3], k, +m[1]); }
    if ((m = v.match(/^([A-Za-z]{3})[a-z]*\.? +(\d{1,2}),? +(\d{4})/))) { const k = MON.findIndex(x => x.toLowerCase() === m[1].toLowerCase()); if (k >= 0) return new Date(+m[3], k, +m[2]); }
    return null;
  }
  const dShow = v => { const d = toDate(v); return d ? pad(d.getDate()) + '-' + MON[d.getMonth()] + '-' + d.getFullYear() : v; };
  const sClass = s => { s = s.toLowerCase(); return /complete|done|close/.test(s) ? 'done' : /progress|doing|verif/.test(s) ? 'prog' : /hold|cancel|wait/.test(s) ? 'hold' : 'open'; };
  const isClosed = s => /complete|done|close|cancel/i.test(s);
  function isLate(r) {
    if (isClosed(val(r, 'Status'))) return false;
    const d = toDate(val(r, 'Due Date')); if (!d) return false;
    const n = new Date(); n.setHours(0, 0, 0, 0); return d < n;
  }
  const isHigh = r => /high|urgent|critical/i.test(val(r, 'Priority')) && !isClosed(val(r, 'Status'));
  const today0 = () => { const n = new Date(); n.setHours(0, 0, 0, 0); return n; };
  function dueDays(r) { const d = toDate(val(r, 'Due Date')); return d ? Math.round((d - today0()) / 864e5) : null; }
  const isToday = r => !isClosed(val(r, 'Status')) && dueDays(r) === 0;
  const isSoon = r => { const d = dueDays(r); return !isClosed(val(r, 'Status')) && d !== null && d > 0 && d <= 3; };
  function staleDays(r) { const d = toDate(val(r, 'Last Updated')); return d ? Math.round((today0() - d) / 864e5) : null; }
  const isStale = r => !isClosed(val(r, 'Status')) && (staleDays(r) || 0) >= 7;
  function alertOf(r) {   // red = overdue, orange = due today / no update 7 days, green = on track
    if (isClosed(val(r, 'Status'))) return { k: 'done', txt: '✔' };
    const d = dueDays(r);
    if (d === null) return { k: 'none', txt: '⚠ no date' };
    if (d < -7) return { k: 'esc', txt: '🔥 ' + (-d) + ' d late' };
    if (d < 0) return { k: 'late', txt: '🔴 ' + (-d) + ' d late' };
    if (d === 0) return { k: 'today', txt: '🟠 today' };
    if (d <= 3) return { k: 'soon', txt: '🟠 ' + d + ' d' };
    return { k: 'ok', txt: '🟢 ' + d + ' d' };
  }



  // ---------------------------------------------------------------- Master Tracker helpers (PK, 13 Dec 2026)
  const TYPES = ['Task', 'Meeting Action', 'Equipment Purchase', 'Build', 'Improvement'];
  const TICON = { 'Task': '📌', 'Meeting Action': '💬', 'Equipment Purchase': '🛒', 'Build': '🛠', 'Improvement': '💡' };
  const isMaterial = ty => ty === 'Equipment Purchase' || ty === 'Build' || ty === 'Improvement';
  function rawv(r, name) { const i = col(name); return i < 0 ? '' : String(r[i] || '').trim(); }
  function typeOf(r) { const x = rawv(r, 'Record Type'); return TYPES.includes(x) ? x : (rawv(r, 'Meeting Date') ? 'Meeting Action' : 'Task'); }
  const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(x) ? 0 : x; };
  const money = n => (n ? '$' + Math.round(n).toLocaleString('en-US') : '–');
  const idOf = r => rawv(r, 'Task ID');
  function sizesOf(r) { try { const a = JSON.parse(rawv(r, 'Size Details') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function progOf(r) {   // quantity record: completed / required (never divides by zero); otherwise a manual %
    const req = num(rawv(r, 'Required Qty')), done = num(rawv(r, 'Completed Qty'));
    if (req > 0) { const p = done / req * 100; return { qty: true, pct: Math.round(p * 10) / 10, bar: Math.max(0, Math.min(100, p)), over: done > req, req, done, unit: rawv(r, 'Unit') }; }
    let m = rawv(r, 'Manual %'); if (m === '') m = (rawv(r, 'Remarks').match(/\[[^\]]*?(\d{1,3})%\]\s*[^\n]*$/) || [])[1] || '';
    const p = m === '' ? null : Math.max(0, Math.min(100, num(m)));
    return { qty: false, pct: p, bar: p || 0, over: false, req: 0, done: 0, unit: '' };
  }
  function progTxt(r) { const g = progOf(r); return g.qty ? g.done + '/' + g.req + (g.unit ? ' ' + g.unit : '') + ' · ' + g.pct + '%' : (g.pct === null ? '' : g.pct + '%'); }
  const bar = g => `<span class="rbar${g.over ? ' over' : ''}" title="${g.pct === null ? '' : g.pct + '%'}"><i style="width:${g.bar}%"></i></span>`;
  const isAppr = r => !isClosed(val(r, 'Status')) && /pend|await|wait|submit|draft/i.test(val(r, 'Approval Status'));
  const inProg = r => /progress|verif/i.test(val(r, 'Status')) || num(rawv(r, 'Completed Qty')) > 0;
  const isBuy = r => typeOf(r) === 'Equipment Purchase' && !isClosed(val(r, 'Status')) && inProg(r);
  const isBld = r => (typeOf(r) === 'Build' || typeOf(r) === 'Improvement') && !isClosed(val(r, 'Status')) && inProg(r);
  function dueBucket(r) {
    if (isClosed(val(r, 'Status'))) return t('បានបិទ', 'Closed');
    const d = dueDays(r); if (d === null) return t('គ្មានកាលបរិច្ឆេទ', 'No date');
    return d < 0 ? t('ហួសកំណត់', 'Overdue') : d === 0 ? t('ថ្ងៃនេះ', 'Today') : d <= 7 ? t('ក្នុង ៧ ថ្ងៃ', 'Next 7 days') : d <= 31 ? t('ក្នុង ៣០ ថ្ងៃ', 'Next 30 days') : t('ក្រោយនោះ', 'Later');
  }
  const logsOf = id => LOG.filter(x => x['Record ID'] === id).sort((a, b) => (b['Update Date'] + b['Logged At']).localeCompare(a['Update Date'] + a['Logged At']));
  const attsOf = id => ATT.filter(x => x['Record ID'] === id);
  const isImg = a => /^image\//.test(a.Mime || '') || /\.(jpe?g|png|gif|webp|heic)$/i.test(a['File Name'] || '');
  const thumb = (a, w) => 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(a['Drive File ID']) + '&sz=w' + (w || 400);
  const fileUrl = a => 'https://drive.google.com/file/d/' + encodeURIComponent(a['Drive File ID']) + '/view';
  function coverOf(r) {   // latest progress photo, else a reference picture
    const all = attsOf(idOf(r)).filter(isImg), pr = all.filter(a => a.Kind === 'progress'), rf = all.filter(a => a.Kind === 'ref');
    if (pr.length) return { a: pr[pr.length - 1], k: 'progress' };
    if (rf.length) return { a: rf[0], k: 'ref' };
    return null;
  }
  const DEFHID = ['Description', 'Location', 'Date Raised', 'Specification', 'Required Qty', 'Unit', 'Completed Qty', 'Unit Cost', 'Approved Budget', 'Supplier / Team', 'Approver', 'Approval Date', 'Target Date', 'Manual %', 'Size Details', 'Verified By', 'Verified Date'];
  const userName = () => String((claims() || {}).name || '').trim();

  // ---------------------------------------------------------------- Excel-like columns: hide/show, resize, move (saved in this browser)
  let CL = (() => { try { return Object.assign({ hidden: [], widths: {}, order: [], shown: [] }, JSON.parse(get('tk_cols')) || {}); } catch (e) { return { hidden: [], widths: {}, order: [], shown: [] }; } })();
  const saveCL = () => set('tk_cols', JSON.stringify(CL));
  const defW = h => (/description|specification/i.test(h) ? 260 : /progress/i.test(h) ? 150 : /record type/i.test(h) ? 130 : /action/i.test(h) ? 320 : /remark/i.test(h) ? 300 : /follow-up/i.test(h) ? 240 : /owner/i.test(h) ? 140 : /task id/i.test(h) ? 80 : 120);
  const wOf = h => Math.max(50, CL.widths[h] || defW(h));
  function colOrder() {   // header names in the saved order; new headers go to the end
    const V = VH(), o = CL.order.filter(h => V.includes(h));
    V.forEach(h => { if (!o.includes(h)) o.push(h); });
    return o;
  }
  const hid = h => CL.hidden.includes(h) || (DEFHID.includes(h) && !CL.shown.includes(h));
  const shownCols = () => colOrder().filter(h => !hid(h));

  const claims = () => { try { return JSON.parse(decodeURIComponent(escape(atob((get(TOKEN_KEY) || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } };
  const signedIn = () => { const c = claims(); return !!(c && c.exp * 1000 > Date.now() + 60000); };
  const msgOf = e => { const x = String(e || 'Error'); const m = x.match(/^([A-Z_]+):\s*([\s\S]*)$/); const txt = m ? m[2] : x; const p = txt.split(' / '); return t(p[1] || p[0], p[0]); };
  async function api(action, payload) {
    let data;
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: get(TOKEN_KEY), payload: payload || {} }) });
      data = await res.json();
    } catch (e) { throw new Error(t('មិនអាចភ្ជាប់អ៊ីនធឺណិត។', 'No connection.')); }
    if (!data.ok) throw new Error(msgOf(data.error));
    if (data.session) set(TOKEN_KEY, data.session);
    return data.data;
  }
  function apply(d) { HEAD = d.cols; ROWS = d.rows; LOG = d.log || []; ATT = d.att || []; SET = d.settings; TG = !!d.tg; AT = d.at ? new Date(d.at).getTime() : Date.now(); }
  async function load(fresh) {
    if (busy) return;
    if (!signedIn()) { ERR = t('សូមចូលគណនីពីទំព័រដើមជាមុនសិន។', 'Please sign in from the Home page first.'); render(); return; }
    busy = true;
    try { const d = await api('tasksList', fresh === true ? { fresh: 1 } : {}); apply(d); ERR = ''; set('tk_cache', JSON.stringify(d)); notifyOnce(); }
    catch (e) { ERR = e.message; }
    busy = false;
    if (window.LIVE) LIVE.keep(render); else render();
  }
  { let wide = window.innerWidth >= 900; window.addEventListener('resize', () => { const w = window.innerWidth >= 900; if (w !== wide) { wide = w; if (HEAD.length) render(); } }); }
  (() => { try { const c = JSON.parse(get('tk_cache')); if (c && c.cols) apply(c); } catch (e) { /* none yet */ } })();

  const uniq = name => Array.from(new Set(ROWS.map(r => val(r, name)).filter(Boolean))).sort();
  const opt = (arr, cur, all) => `<option value="">${all}</option>` + arr.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('');
  function filtered(skip) {
    const q = F.q.trim().toLowerCase();
    return ROWS.filter(r => {
      if (skip !== 'st' && F.st && val(r, 'Status') !== F.st) return false;
      if (F.owner && val(r, 'Owner') !== F.owner) return false;
      if (skip !== 'type' && F.type && typeOf(r) !== F.type) return false;
      if (skip !== 'dept' && F.dept && val(r, 'Department') !== F.dept) return false;
      if (skip !== 'appr' && F.appr && val(r, 'Approval Status') !== F.appr) return false;
      if (skip !== 'due' && F.due && dueBucket(r) !== F.due) return false;
      if (skip !== 'pri' && F.pri && val(r, 'Priority') !== F.pri) return false;
      if (skip !== 'grp' && F.grp && grpOf(val(r, 'Task Category')) !== F.grp) return false;
      if (skip !== 'cat' && F.cat && val(r, 'Task Category') !== F.cat) return false;
      if (F.card === 'open' && isClosed(val(r, 'Status'))) return false;
      if (F.card === 'late' && !isLate(r)) return false;
      if (F.card === 'today' && !isToday(r)) return false;
      if (F.card === 'soon' && !isSoon(r)) return false;
      if (F.card === 'stale' && !isStale(r)) return false;
      if (F.card === 'high' && !isHigh(r)) return false;
      if (F.card === 'done' && !/complete|done|close/i.test(val(r, 'Status'))) return false;
      if (F.card === 'appr' && !isAppr(r)) return false;
      if (F.card === 'buy' && !isBuy(r)) return false;
      if (F.card === 'bld' && !isBld(r)) return false;
      return !q || r.join(' ').toLowerCase().includes(q);
    });
  }
  function cell(h, v, r) {
    const k = h.toLowerCase();
    if (k === 'record type') return `<td class="nw" title="${esc(v)}">${TICON[v] || ''} ${esc(v)}</td>`;
    if (k === 'progress') { const g = progOf(r); return `<td class="nw">${g.pct === null ? '' : bar(g) + ' ' + esc(v)}${g.over ? ' ⚠' : ''}</td>`; }
    if (/cost|budget/.test(k)) return `<td class="nw">${v ? money(num(v)) : ''}</td>`;
    if (/description|specification/.test(k)) return `<td class="wide">${esc(v)}</td>`;
    if (k === 'alert') return `<td class="nw al-${alertOf(r).k}">${esc(v)}</td>`;
    if (k === 'status') return `<td class="nw"><span class="pill s-${isLate(r) ? 'late' : sClass(v)}">${esc(v)}</span></td>`;
    if (k === 'priority') return `<td class="nw">${v ? `<span class="pill${/high|urgent|critical/i.test(v) ? ' p-high' : ''}">${esc(v)}</span>` : ''}</td>`;
    if (/date|follow-up|last updated|^target/.test(k) && k !== 'verified by') return `<td class="nw">${esc(dShow(v))}</td>`;
    if (/action|remark/.test(k)) return `<td class="wide">${esc(v)}</td>`;
    return `<td class="nw">${esc(v)}</td>`;
  }
  // ---------------------------------------------------------------- computers: numbers, search, filters and buttons live in the top bar (PK picked C, 13 Dec 2026)
  function topbar(rows) {
    const hdr = document.querySelector('header.bar'), wide = window.innerWidth >= 900;
    let top = document.getElementById('tkTop');
    if (!wide || !hdr) { if (top) top.remove(); document.body.classList.remove('tk-topmode'); return; }
    document.body.classList.add('tk-topmode');
    if (!top) { top = document.createElement('div'); top.id = 'tkTop'; hdr.insertBefore(top, hdr.querySelector('.bar-right')); }
    { const at = document.getElementById('apptabs'); if (at && top.previousElementSibling !== at) at.after(top); }
    const nOpen = ROWS.filter(r => !isClosed(val(r, 'Status'))).length, nLate = ROWS.filter(isLate).length, nAppr = ROWS.filter(isAppr).length;
    const nF = ['type', 'st', 'owner', 'pri', 'cat', 'grp', 'dept', 'appr', 'due'].filter(k => F[k]).length;
    const mk = (id, html, cls, title) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.className = 'tk-tchip ' + (cls || ''); b.innerHTML = html; if (title) b.title = title; return b; };
    top.appendChild(mk('tkKpi', `📂 <b>${nOpen}</b> ▾`, TOPEN === 'kpi' ? 'on' : '', t('លេខសង្ខេប', 'Summary numbers')));
    const fq = $('#fq'); if (fq) { fq.classList.add('tk-tsearch'); top.appendChild(fq); }
    top.appendChild(mk('tkFlt', `🎛${nF ? ' <b>' + nF + '</b>' : ''} ▾`, (TOPEN === 'flt' ? 'on ' : '') + (nF ? 'has' : ''), t('តម្រង', 'Filters')));
    top.appendChild(mk('tkLate', `⏰ <b>${nLate}</b>`, (F.card === 'late' ? 'on ' : '') + (nLate ? 'bad' : ''), t('ហួសកំណត់', 'Overdue')));
    top.appendChild(mk('tkAppr', `⏳ <b>${nAppr}</b>`, F.card === 'appr' ? 'on' : '', t('រង់ចាំអនុម័ត', 'Pending approval')));
    const hb = $('.tk-hbtns'); if (hb) { hb.classList.add('in-top'); top.appendChild(hb); }
    const place = (panel, btn) => { const r = btn.getBoundingClientRect(), w = Math.min(panel.id === 'kpiPanel' ? 700 : 820, window.innerWidth - 24); panel.style.cssText = 'width:' + w + 'px;left:' + Math.max(12, Math.min(r.left, window.innerWidth - w - 12)) + 'px;top:' + (r.bottom + 8) + 'px'; };
    const kp = document.createElement('div'); kp.className = 'tkpanel'; kp.id = 'kpiPanel'; const cards = $('.tk-cards'); if (cards) kp.appendChild(cards);
    const fp = document.createElement('div'); fp.className = 'tkpanel'; fp.id = 'fltPanel'; const bar = $('.tk-bar'); if (bar) fp.appendChild(bar);
    document.body.appendChild(kp); document.body.appendChild(fp);
    kp.style.display = TOPEN === 'kpi' ? 'block' : 'none'; fp.style.display = TOPEN === 'flt' ? 'block' : 'none';
    if (TOPEN === 'kpi') place(kp, $('#tkKpi')); if (TOPEN === 'flt') place(fp, $('#tkFlt'));
    $('#tkKpi').onclick = () => { TOPEN = TOPEN === 'kpi' ? '' : 'kpi'; render(); };
    $('#tkFlt').onclick = () => { TOPEN = TOPEN === 'flt' ? '' : 'flt'; render(); };
    $('#tkLate').onclick = () => { F.card = F.card === 'late' ? '' : 'late'; saveF(); render(); };
    $('#tkAppr').onclick = () => { F.card = F.card === 'appr' ? '' : 'appr'; saveF(); render(); };
  }
  document.addEventListener('click', e => { if (TOPEN && document.contains(e.target) && !e.target.closest('.tkpanel, #tkTop button, #tkTop input, .tk-pop, .tk-dd, .tk-back')) { TOPEN = ''; render(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && TOPEN) { TOPEN = ''; render(); } });
  let TOPEN = '';   // which top-bar panel is open: '' | 'kpi' | 'flt'
  function topClear() { const tp = document.getElementById('tkTop'); if (tp) tp.innerHTML = ''; $$('.tkpanel').forEach(x => x.remove()); }
  function render() {
    topClear();
    const view = $('#view');
    if (!HEAD.length) { view.innerHTML = ERR ? `<div class="tk-err">${esc(ERR)}</div>` : '<div class="spinner" role="status"></div>'; return; }
    const n = f => ROWS.filter(f).length;
    const nLate = n(isLate), nToday = n(isToday), nSoon = n(isSoon), nStale = n(isStale), nDone = n(r => /complete|done|close/i.test(val(r, 'Status')));
    const cards = [['open', '📂 ' + t('បើកសរុប', 'Total open'), n(r => !isClosed(val(r, 'Status'))), 'open'], ['late', '⏰ ' + t('ហួសកំណត់', 'Overdue'), nLate, 'late'], ['appr', '⏳ ' + t('រង់ចាំអនុម័ត', 'Pending approval'), n(isAppr), 'appr'],
      ['buy', '🛒 ' + t('ទិញកំពុងដំណើរការ', 'Purchases in progress'), n(isBuy), 'prog'], ['bld', '🛠 ' + t('សាងសង់/កែលម្អ', 'Builds / improvements'), n(isBld), 'prog'], ['done', '✅ ' + t('បានបញ្ចប់', 'Completed'), nDone, 'done'],
      ['today', t('ដល់កំណត់ថ្ងៃនេះ', 'Due today'), nToday, 'today'], ['soon', t('ក្នុង ៣ ថ្ងៃ', 'Due in 3 days'), nSoon, 'soon'],
      ['stale', t('មិនធ្វើបច្ចុប្បន្នភាព ៧ ថ្ងៃ', 'No update 7d'), nStale, 'stale'], ['high', t('អាទិភាពខ្ពស់', 'High priority'), n(isHigh), 'high'], ['', t('សរុប', 'Total'), ROWS.length, '']];
    const bell = $('#bellN'); if (bell) { const c = nLate + nToday; bell.textContent = c; bell.hidden = !c; }
    const hr = new Date().getHours(), cl = claims() || {}, name = String(cl.name || '').split(' ')[0];
    const hello = (hr < 12 ? t('អរុណសួស្តី', 'Good morning') : hr < 18 ? t('ទិវាសួស្តី', 'Good afternoon') : t('សាយ័ណ្ហសួស្តី', 'Good evening')) + (name ? ', ' + name : '');
    const focus = ROWS.filter(r => isLate(r) || isToday(r) || (isHigh(r) && isSoon(r)) || (!isClosed(val(r, 'Status')) && dueDays(r) === null)).sort((a, b) => (dueDays(a) === null ? 999 : dueDays(a)) - (dueDays(b) === null ? 999 : dueDays(b)));
    const fItem = r => { const a = alertOf(r); return `<div class="fi ${a.k}" data-id="${esc(val(r, 'Task ID'))}"><span class="tag">${esc(a.k === 'none' ? t('គ្មានកាលបរិច្ឆេទ', 'no due date') : a.txt.replace(/^[^\w⚠]+/, ''))}</span><b>${esc(val(r, 'Task ID'))} · ${esc(val(r, 'Action Item').slice(0, 70))}</b><small>${esc(val(r, 'Owner') || '–')} · ${esc(val(r, 'Priority') || '–')} · ${esc(val(r, 'Status') || '–')}</small></div>`; };
    const rows = filtered();
    view.innerHTML = `${ERR ? `<div class="tk-err">${esc(ERR)}</div>` : ''}
      <div class="tk-hero slim"><h1>${esc(hello)} 👋</h1>
        <div class="tk-cards">${cards.map(c => `<button type="button" class="tk-card ${c[3]}${F.card === c[0] ? ' on' : ''}" data-card="${c[0]}"><span>${c[1]}</span><b>${c[2]}</b></button>`).join('')}</div>
        <div class="tk-hbtns"><span class="tk-views" id="hViews">${viewBtns()}</span><button type="button" class="tk-btn pri" id="hChase" title="${t('ទាមទារកិច្ចការយឺតទាំងអស់', 'Chase all overdue')}"${nLate ? '' : ' disabled'}>✉<span class="lb"> ${t('ទាមទារ', 'Chase')}</span></button><button type="button" class="tk-btn" id="hNew" title="${t('កិច្ចការថ្មី', 'New task / minute')}">➕<span class="lb"> ${t('ថ្មី', 'New')}</span></button><button type="button" class="tk-btn" id="hAlert" title="${t('ការជូនដំណឹង', 'Alerts')}">⏰</button><button type="button" class="tk-btn" id="hCheck" title="${t('ពិនិត្យទិន្នន័យ', 'Data check')}">🩺 ${ROWS.filter(r => issuesOf(r).length).length}</button><button type="button" class="tk-btn" id="hIcs" title="${t('ប្រតិទិន', 'Calendar')}">📅</button></div></div>
      <div class="tk-layout"><aside class="tk-focus"><h3>🎯 ${t('ត្រូវធ្វើថ្ងៃនេះ', 'Today focus')} <small>${focus.length}</small></h3>${focus.length ? focus.slice(0, 12).map(fItem).join('') : `<p class="tk-muted">${t('គ្មាន', 'Nothing urgent.')}</p>`}</aside><section class="tk-body">
      <div class="tk-bar">
        <input type="search" id="fq" data-live-ok placeholder="${t('ស្វែងរក...', 'Search task, owner, remark...')}" value="${esc(F.q)}">
        <select id="fow">${opt(uniq('Owner'), F.owner, t('ម្ចាស់ទាំងអស់', 'All owners'))}</select>
        ${dd('type', '🗂 ' + t('ប្រភេទកំណត់ត្រា', 'Type'), TYPES)}${dd('st', t('ស្ថានភាព', 'Status'), uniq('Status'))}${dd('appr', '✔ ' + t('ការអនុម័ត', 'Approval'), uniq('Approval Status'))}${dd('dept', '🏭 ' + t('នាយកដ្ឋាន', 'Department'), uniq('Department'))}${dd('due', '📅 ' + t('កាលកំណត់', 'Due'), [t('ហួសកំណត់', 'Overdue'), t('ថ្ងៃនេះ', 'Today'), t('ក្នុង ៧ ថ្ងៃ', 'Next 7 days'), t('ក្នុង ៣០ ថ្ងៃ', 'Next 30 days'), t('ក្រោយនោះ', 'Later'), t('គ្មានកាលបរិច្ឆេទ', 'No date')])}${dd('pri', t('អាទិភាព', 'Priority'), uniq('Priority'))}${dd('grp', t('ក្រុម L1', 'Group'), Array.from(new Set(uniq('Task Category').map(grpOf))).sort())}${F.grp ? dd('cat', t('ប្រភេទ L2', 'Category'), uniq('Task Category').filter(c => grpOf(c) === F.grp)) : ''}
        <button type="button" class="tk-btn clr" id="fclr" title="Clear all filters">✕ ${t('សម្អាត', 'Clear')}</button>
        <button type="button" class="tk-btn" id="fgrp">🗂 ${t('ក្រុមប្រភេទ', 'Groups')}</button>
        <button type="button" class="tk-btn" id="fcols">⚙ ${t('ជួរឈរ', 'Columns')}</button>
        <button type="button" class="tk-btn pri" id="fmail">✉ ${t('ផ្ញើអ៊ីមែលតាមដាន', 'Send follow-up email')}</button>
      </div>
      <div class="tk-src">${t('បង្ហាញ', 'Showing')} ${rows.length} / ${ROWS.length} · 💲 ${t('ប៉ាន់ស្មាន', 'Est')} ${money(rows.reduce((n2, r) => n2 + num(rawv(r, 'Estimated Cost')), 0))} · ${t('ជាក់ស្តែង', 'Actual')} ${money(rows.reduce((n2, r) => n2 + num(rawv(r, 'Actual Cost')), 0))} · ${t('ធ្វើបច្ចុប្បន្នភាព', 'Updated')} ${AT ? pad(new Date(AT).getHours()) + ':' + pad(new Date(AT).getMinutes()) : '–'}</div>
      ${F.view === 'table' ? selBar() : ''}${viewHtml(rows)}</section></div>`;
    { const old = document.getElementById('tkSide'); if (old) old.remove();   // Today focus lives in the empty part of the side menu on computers (PK, 3 Dec 2026)
      const fa = $('.tk-focus'), nav = document.querySelector('nav.tabs');
      if (fa && nav && window.innerWidth >= 900) { fa.id = 'tkSide'; fa.classList.add('in-nav'); nav.appendChild(fa); $('.tk-layout').classList.add('nofocus'); } }
    topbar(rows); wireCols(); wireSel(); wireHero(rows); wireViews(rows);
    $$('.tk-card').forEach(b => { b.onclick = () => { F.card = F.card === b.dataset.card ? '' : b.dataset.card; TOPEN = ''; saveF(); render(); }; });
    const bind = (id, key) => { $(id).onchange = e => { F[key] = e.target.value; saveF(); render(); }; };
    bind('#fow', 'owner');
    $$('.pill-more').forEach(b => { b.onclick = () => { OPEN_ROW[b.dataset.k] = !OPEN_ROW[b.dataset.k]; render(); }; });
    { const pop = $('.tk-pop'), btn = pop && pop.parentNode.querySelector('.tk-ddb'); if (pop && btn && window.innerWidth > 700) { const r = btn.getBoundingClientRect(), w = Math.min(560, window.innerWidth - 24); pop.style.cssText = 'position:fixed;width:' + w + 'px;top:' + (r.bottom + 6) + 'px;left:' + Math.max(12, Math.min(r.left, window.innerWidth - w - 12)) + 'px'; } }
    $$('.tk-ddb').forEach(b => { b.onclick = () => { OPEN_POP = OPEN_POP === b.dataset.k ? '' : b.dataset.k; render(); }; });
    $$('.pill-btn').forEach(b => { b.onclick = () => { OPEN_POP = ''; const k = b.dataset.k; F[k] = F[k] === b.dataset.v ? '' : b.dataset.v; if (k === 'grp') F.cat = ''; saveF(); render(); }; });
    $$('.pill-all').forEach(b => { b.onclick = () => { OPEN_POP = ''; F[b.dataset.k] = ''; if (b.dataset.k === 'grp') F.cat = ''; saveF(); render(); }; });
    $('#fgrp').onclick = groupsDialog;
    $('#fq').oninput = e => { F.q = e.target.value; saveF(); clearTimeout(render.t); render.t = setTimeout(() => { const p = e.target.selectionStart; render(); const el = $('#fq'); el.focus(); el.setSelectionRange(p, p); }, 250); };
    $('#fcols').onclick = colsDialog; $('#fmail').onclick = () => mailDialog(rows);
    $('#fclr').onclick = () => { F = { q: '', st: '', owner: '', pri: '', cat: '', grp: '', card: '', type: '', dept: '', appr: '', due: '', view: F.view }; saveF(); render(); };
  }




  const tableHtml = rows => `<div class="tbl-wrap"><table class="tk-tbl" data-nocols style="width:${shownCols().reduce((n, h) => n + wOf(h), 0)}px"><colgroup>${shownCols().map(h => `<col data-h="${esc(h)}" style="width:${wOf(h)}px">`).join('')}</colgroup><thead><tr>${shownCols().map(h => `<th draggable="true" data-h="${esc(h)}">${esc(h)}<i class="rz" data-h="${esc(h)}"></i></th>`).join('')}</tr></thead>
      <tbody>${rows.length ? rows.map(r => `<tr data-id="${esc(val(r, 'Task ID'))}" class="${isLate(r) ? 'late ' : ''}${val(r, 'Task ID') === SEL ? 'sel' : ''}">${shownCols().map(h => cell(h, val(r, h), r)).join('')}</tr>`).join('') : `<tr><td colspan="${shownCols().length || 1}">${t('មិនមានកិច្ចការ', 'No matching tasks.')}</td></tr>`}</tbody></table></div>`;

  // ---------------------------------------------------------------- three views: table, photo cards, list + detail
  const VIEWS = [['table', '☰', 'Table', 'តារាង'], ['cards', '▦', 'Photo cards', 'កាតរូបភាព'], ['split', '◫', 'List + detail', 'បញ្ជី + ព័ត៌មាន']];
  const viewBtns = () => VIEWS.map(v => `<button type="button" class="tk-vbtn${F.view === v[0] ? ' on' : ''}" data-view="${v[0]}" title="${esc(t(v[3], v[2]))}" aria-label="${esc(v[2])}">${v[1]}</button>`).join('');
  function placeViews() { const top = document.getElementById('dockTop'); if (top) top.innerHTML = viewBtns(); wireViewBtns(); }
  function wireViewBtns() { $$('[data-view]').forEach(b => { b.onclick = () => { F.view = b.dataset.view; saveF(); render(); }; }); }
  function wireViews(rows) {
    placeViews(); wireViewBtns();
    $$('.rc[data-id]').forEach(el => { el.onclick = () => { SEL = el.dataset.id; detailDialog(rowById(SEL)); }; });
    $$('.sl-item[data-id]').forEach(el => { el.onclick = () => { SEL = el.dataset.id; render(); }; });
    const pn = $('#spPanel'); if (pn && SEL) wireRec(pn, rowById(SEL));
  }
  window.addEventListener('load', () => { if (HEAD.length) placeViews(); });
  const cardHtml = r => {
    const id = idOf(r), ty = typeOf(r), g = progOf(r), a = alertOf(r), cv = coverOf(r), late = isLate(r);
    const img = cv ? `<img loading="lazy" src="${thumb(cv.a, 500)}" alt=""><em class="${cv.k}" title="${cv.k === 'progress' ? t('រូបវឌ្ឍនភាព', 'Progress photo') : t('រូបយោង/ការរចនា', 'Reference / design picture')}">${cv.k === 'progress' ? '📸 ' + esc(dShow(cv.a['Uploaded At'].slice(0, 10)).slice(0, 6)) : '📐'}</em>` : `<span class="noph" title="${t('មិនទាន់មានរូប', 'No photo yet')}">🚫🖼</span>`;
    return `<div class="rc${late ? ' late' : ''}" data-id="${esc(id)}"><div class="rimg${cv ? '' : ' none'}">${img}</div><div class="rb"><b>${esc(id)}</b> <span title="${esc(ty)}">${TICON[ty]}</span> ${esc(val(r, 'Action Item'))}
      <div class="rl">👤 ${esc(val(r, 'Owner') || '–')}${val(r, 'Location') || val(r, 'Department') ? ' · 📍 ' + esc(val(r, 'Location') || val(r, 'Department')) : ''}</div>
      <div class="rl"><span class="pill s-${late ? 'late' : sClass(val(r, 'Status'))}" title="${t('ស្ថានភាព', 'Status')}">${esc(val(r, 'Status'))}</span> ${val(r, 'Approval Status') ? `<span class="pill" title="${t('ការអនុម័ត', 'Approval')}">✔ ${esc(val(r, 'Approval Status'))}</span>` : ''}</div>
      <div class="rl">📅 ${esc(dShow(val(r, 'Due Date')) || '–')} ${a.k === 'late' || a.k === 'esc' ? `<b class="red">⏰ ${esc(a.txt.replace(/^[^\w]+/, ''))}</b>` : ''}</div>
      <div class="rl">${g.pct === null ? '' : bar(g) + ' ' + esc(progTxt(r)) + (g.over ? ' ⚠' : '')}</div>
      ${num(rawv(r, 'Estimated Cost')) || num(rawv(r, 'Actual Cost')) ? `<div class="rl">💲 ${money(num(rawv(r, 'Estimated Cost')))} / ${money(num(rawv(r, 'Actual Cost')))}</div>` : ''}</div></div>`;
  };
  function viewHtml(rows) {
    if (F.view === 'cards') return rows.length ? `<div class="rgrid">${rows.map(cardHtml).join('')}</div>` : `<div class="tk-sel off">${t('មិនមានកិច្ចការ', 'No matching records.')}</div>`;
    if (F.view === 'split') {
      if (!SEL || !rows.some(r => idOf(r) === SEL)) SEL = rows.length ? idOf(rows[0]) : '';
      const r0 = SEL && rowById(SEL);
      return `<div class="split"><div class="sl">${rows.map(r => { const g = progOf(r); return `<div class="sl-item${idOf(r) === SEL ? ' sel' : ''}${isLate(r) ? ' late' : ''}" data-id="${esc(idOf(r))}"><b>${esc(idOf(r))}</b> ${TICON[typeOf(r)]} ${esc(val(r, 'Action Item').slice(0, 70))}<small>${esc(val(r, 'Owner') || '–')} · ${esc(dShow(val(r, 'Due Date')) || '–')}${g.pct === null ? '' : ' · ' + g.pct + '%'}</small></div>`; }).join('')}</div><div class="sp" id="spPanel">${r0 ? recBody(r0) : ''}</div></div>`;
    }
    return tableHtml(rows);
  }

  // ---------------------------------------------------------------- click a task: send email for that one task (Outlook opens with the text already in the body)
  const rowById = id => ROWS.find(r => val(r, 'Task ID') === id);
  function selBar() {
    const r = SEL && rowById(SEL);
    if (!r) return `<div class="tk-sel off">${t('ចុចលើកិច្ចការមួយ ដើម្បីផ្ញើអ៊ីមែលតាមដាន', 'Click a task to send a follow-up email for it')}</div>`;
    const owner = val(r, 'Owner'); let to = ''; try { to = (JSON.parse(get('tk_mails')) || {})[owner] || ''; } catch (e) { /* none */ }
    return `<div class="tk-sel"><b>${esc(SEL)}</b> · ${esc(owner || '–')} <input id="sTo" type="email" placeholder="${t('អ៊ីមែល PIC', 'PIC email')}" value="${esc(to)}">
      <button type="button" class="tk-btn pri" id="sSend" title="Sends the email from the app, no Outlook needed">🚀 ${t('ផ្ញើឥឡូវនេះ', 'Send now')}</button><button type="button" class="tk-btn" id="sWeb" title="Opens a new email in Outlook on the web, with the table">📧 ${t('ផ្ញើអ៊ីមែល (Outlook)', 'Send email (Outlook)')}</button>
      <button type="button" class="tk-btn" id="sOut" title="Opens a ready draft with the table in Outlook desktop; you choose who to send to">🖥 ${t('Outlook កុំព្យូទ័រ', 'Outlook desktop')}</button>
      <button type="button" class="tk-btn pri" id="sUpd">✏ ${t('ធ្វើបច្ចុប្បន្នភាព', 'Update progress')}</button>
      <button type="button" class="tk-btn" id="sCopy">📋 ${t('ចម្លងតារាង', 'Copy with table')}</button>
      <span class="tk-hint" id="sNote"></span>
      <button type="button" class="tk-btn" id="sX">✕</button></div>`;
  }
  function shell(r) {   // short text body around the pasted table, so the email is never blank
    const first = (val(r, 'Owner').split(/[ ,]+/)[0] || 'colleague'), N = '\r\n';
    return `Dear ${first},${N}${N}Your update is needed on this task. >>> Press Ctrl+V here to paste the task table <<<${N}${N}Please reply with: progress %, any blocker or support needed, and the new completion date. Reply by end of day tomorrow.${N}${N}Thank you.`;
  }
  function oneMail(r) {   // format B "Action required" (PK, 2 Dec 2026): plain text so Outlook opens with it filled in
    const owner = val(r, 'Owner'), first = owner.split(/[ ,]+/)[0] || 'colleague', id = val(r, 'Task ID'), N = '\r\n';
    const due = toDate(val(r, 'Due Date')), today0 = new Date(); today0.setHours(0, 0, 0, 0);
    const days = isLate(r) && due ? Math.round((today0 - due) / 864e5) : 0;
    const late = days > 0 ? `overdue ${days} day${days === 1 ? '' : 's'}` : '';
    const hi = isHigh(r);
    const what = [late && 'overdue', hi && 'high-priority'].filter(Boolean).join(' ');
    const bar = '━━━━━━━━━━━━━━━━━━━━━━';
    const meta = ['Due: ' + (dShow(val(r, 'Due Date')) || '–') + (late ? ` (${late})` : ''), 'Priority: ' + (val(r, 'Priority') || '–'), 'Status: ' + (val(r, 'Status') || '–')].join('  |  ');
    const notes = [val(r, 'Remarks'), val(r, 'Next Follow-up') && 'Next follow-up: ' + val(r, 'Next Follow-up')].filter(Boolean).join(N);
    const body = `Dear ${first},${N}${N}Your update is needed on one ${what ? what + ' ' : ''}task.${N}${N}${bar}${N}${id} · ${val(r, 'Action Item')}${N}${bar}${N}${meta}${N}${N}` +
      (notes ? `Background${N}${notes}${N}${N}` : '') +
      `What I need from you${N}  1. Current progress (%)${N}  2. Any blocker or support needed${N}  3. New completion date${N}${N}Please reply by end of day tomorrow.${N}${N}Thank you.`;
    const subject = (late || hi ? 'ACTION REQUIRED' : 'Follow-up') + ` · ${id}` + (late ? ` · ${late[0].toUpperCase() + late.slice(1)}` : ` · ${val(r, 'Action Item').slice(0, 60)}`);
    return { subject, body };
  }
  // Format T2 (PK, 3 Dec 2026): one-row task table. Outlook's mail link cannot carry tables, so the button saves a small
  // unsent-draft file (.eml); opening it shows the new email in Outlook with the table already in the body.
  function oneMailHtml(r) {
    const owner = val(r, 'Owner'), first = owner.split(/[ ,]+/)[0] || 'colleague', id = val(r, 'Task ID');
    const due = toDate(val(r, 'Due Date')), t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const days = isLate(r) && due ? Math.round((t0 - due) / 864e5) : 0;
    const th = 'style="background:#dbe7f5;color:#011e41;font-weight:bold;padding:6px 9px;border:1px solid #9db4d3;text-align:left;font-size:12px;font-family:Calibri,Arial,sans-serif"';
    const td = 'style="padding:6px 9px;border:1px solid #c9d3e0;vertical-align:top;font-size:12px;font-family:Calibri,Arial,sans-serif"';
    const tdRed = td.replace('font-size:12px', 'color:#c62828;font-size:12px');
    const pri = val(r, 'Priority'), hiP = /high|urgent|critical/i.test(pri);
    const dueCell = (dShow(val(r, 'Due Date')) || '–') + (days ? `<br><b>overdue ${days} d</b>` : '');
    const fix = x => esc(String(x).replace(/\bPK\b/g, 'Sopheakdey')).replace(/^\[([^\]]+)\]/, '<span style="background-color:#00ff00">[$1]</span>');   // PK = Sopheakdey; date tag highlighted green (PK, 3 Dec 2026)
    const lis = x => String(x || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => `<li>${fix(l)}</li>`).join('');
    const bgList = lis(val(r, 'Remarks')), nfList = lis(val(r, 'Next Follow-up'));
    return `<div style="font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1f2937"><p>Dear ${esc(first)},</p><p>Your update is needed on this task:</p>
<table style="border-collapse:collapse"><tr><th ${th}>Task ID</th><th ${th}>Action item</th><th ${th}>Due</th><th ${th}>Priority</th><th ${th}>Status</th></tr>
<tr><td ${td}>${esc(id)}</td><td ${td}>${esc(val(r, 'Action Item'))}</td><td ${days ? tdRed : td}>${dueCell}</td><td ${td}${hiP ? ' bgcolor="#f1e5fa"' : ''}><b>${esc(pri)}</b></td><td ${td} bgcolor="#d4e1f5"><b>${esc(val(r, 'Status'))}</b></td></tr></table>
${bgList ? `<p style="margin-bottom:0"><b>Background:</b></p><ul style="margin-top:2px">${bgList}</ul>` : ''}${nfList ? `<p style="margin-bottom:0"><b>Next follow-up:</b></p><ul style="margin-top:2px">${nfList}</ul>` : ''}
<p><b>Please reply with:</b> progress %, any blocker or support needed, and the new completion date.<br>Reply by end of day tomorrow.<br>Thank you.</p></div>`;
  }
  function oneMailHtmlShort(r) {   // short inline styles so the whole email fits in an Outlook Web link
    const owner = val(r, 'Owner'), first = owner.split(/[ ,]+/)[0] || 'colleague';
    const d = dueDays(r), late = isLate(r) && d !== null ? ` <b style="color:#c62828">(overdue ${-d} d)</b>` : '';
    const th = 'style="background:#dbe7f5;color:#011e41;font-weight:bold;padding:5px 8px;border:1px solid #9db4d3;text-align:left"', td = 'style="padding:5px 8px;border:1px solid #c9d3e0;vertical-align:top"';
    const bg = [val(r, 'Remarks').slice(0, 300), val(r, 'Next Follow-up') && 'Next follow-up: ' + val(r, 'Next Follow-up').slice(0, 200)].filter(Boolean).map(esc).join('<br>');
    return `<p>Dear ${esc(first)},</p><p>Your update is needed on this task:</p><table style="border-collapse:collapse;font-size:12px"><tr><th ${th}>Task ID</th><th ${th}>Action item</th><th ${th}>Due</th><th ${th}>Priority</th><th ${th}>Status</th></tr><tr><td ${td}>${esc(val(r, 'Task ID'))}</td><td ${td}>${esc(val(r, 'Action Item'))}</td><td ${td}>${esc(dShow(val(r, 'Due Date')) || '–')}${late}</td><td ${td}><b>${esc(val(r, 'Priority'))}</b></td><td ${td}><b>${esc(val(r, 'Status'))}</b></td></tr></table>${bg ? `<p><b>Background:</b><br>${bg}</p>` : ''}<p><b>Please reply with:</b> progress %, any blocker or support needed, and the new completion date.<br>Reply by end of day tomorrow.</p><p>Thank you.</p>`;
  }
  const b64 = str => btoa(unescape(encodeURIComponent(str)));
  function downloadEml(to, subject, html) {
    const wrap = x => x.replace(/(.{76})/g, '$1\r\n');
    const eml = (to ? `To: ${to}\r\n` : '') + `Subject: =?UTF-8?B?${b64(subject)}?=\r\nX-Unsent: 1\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n` + wrap(b64('<html><body>' + html + '</body></html>')) + '\r\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([eml], { type: 'message/rfc822' }));
    a.download = 'Follow-up ' + (subject.match(/[A-Za-z]+-?\d+/) || ['task'])[0] + '.eml'; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function wireSel() {
    $$('.tk-tbl tbody tr[data-id]').forEach(tr => { tr.onclick = e => {
      if (getSelection().toString()) return;
      if (e.target.closest('td.wide')) { SEL = tr.dataset.id; render(); detailDialog(rowById(SEL)); return; }   // click the action text: full detail pop-up (PK, 3 Dec 2026)
      SEL = SEL === tr.dataset.id ? '' : tr.dataset.id; render(); }; });
    const r = SEL && rowById(SEL); if (!r || !$('#sOut')) return;
    const keep = () => { const v = $('#sTo').value.trim(); if (v) { let m = {}; try { m = JSON.parse(get('tk_mails')) || {}; } catch (e) { /* none */ } m[val(r, 'Owner')] = v; set('tk_mails', JSON.stringify(m)); } return v; };
    const note = () => t('បានចម្លងតារាង។ ក្នុង Outlook ចុចក្នុងតួអ៊ីមែល រួច Ctrl+V។', 'Table copied. In Outlook click the email body and press Ctrl+V.');
    $('#sOut').onclick = () => {   // ready draft with the table; To is left for PK (3 Dec 2026). Click the downloaded file once; Chrome can open it automatically ("Always open files of this type").
      const m = oneMail(r); downloadEml(keep(), m.subject, oneMailHtml(r));
      $('#sNote').textContent = t('ចុចឯកសារដែលទើបទាញយក វានឹងបើកក្នុង Outlook។ គន្លឹះ៖ ចុច ⋮ លើឯកសារ រួចជ្រើស "បើកជានិច្ច"។', 'Click the file that just downloaded: it opens in Outlook desktop, To empty. Tip: on the download choose ⋮ › "Always open files of this type".');
    };
    $('#sUpd').onclick = () => updateDialog(r);
    $('#sCopy').onclick = async () => { const ok = await copyRich(oneMailHtml(r), oneMail(r).body); $('#sNote').textContent = ok ? t('បានចម្លង។ បិទភ្ជាប់ក្នុង Outlook (Ctrl+V)។', 'Copied with the table. Paste into Outlook (Ctrl+V).') : t('មិនអាចចម្លងបាន។', 'Could not copy.'); };
    $('#sWeb').onclick = () => {
      const m = oneMail(r); copyRich(oneMailHtml(r), m.body);
      window.open('https://outlook.office.com/mail/deeplink/compose?to=' + encodeURIComponent(keep()) + '&subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(shell(r).replace(/\r\n/g, '\n')), '_blank', 'noopener');
      $('#sNote').textContent = note();
    };
    $('#sX').onclick = () => { SEL = ''; render(); };
  }
  function wireCols() {
    const tbl = $('.tk-tbl'); if (!tbl) return;
    const apply = (h, w) => { CL.widths[h] = Math.max(50, Math.round(w)); const c = tbl.querySelector('col[data-h="' + h.replace(/"/g, '\\"') + '"]'); if (c) c.style.width = CL.widths[h] + 'px'; tbl.style.width = shownCols().reduce((n, x) => n + wOf(x), 0) + 'px'; };
    $$('.tk-tbl th .rz').forEach(z => {
      z.onclick = e => e.stopPropagation();
      z.draggable = false;
      z.ondragstart = e => e.preventDefault();
      z.onpointerdown = e => {
        e.preventDefault(); e.stopPropagation(); z.setPointerCapture(e.pointerId);
        const h = z.dataset.h, x0 = e.clientX, w0 = wOf(h), th = z.parentElement; th.draggable = false;
        z.onpointermove = m => apply(h, w0 + m.clientX - x0);
        z.onpointerup = () => { z.onpointermove = z.onpointerup = null; th.draggable = true; saveCL(); };
      };
      z.ondblclick = e => {   // double-click = fit to the longest text (like Excel)
        e.stopPropagation(); const h = z.dataset.h, i = shownCols().indexOf(h);
        let m = h.length * 9 + 24; $$('.tk-tbl tbody tr').forEach(tr => { const c = tr.children[i]; if (c) m = Math.max(m, Math.min(600, c.textContent.length * 7.2 + 20)); });
        apply(h, m); saveCL();
      };
    });
    let drag = '';
    $$('.tk-tbl th').forEach(th => {
      th.ondragstart = e => { drag = th.dataset.h; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', drag); } catch (x) { /* old browser */ } };
      th.ondragover = e => { if (drag) { e.preventDefault(); th.classList.add('dropto'); } };
      th.ondragleave = () => th.classList.remove('dropto');
      th.ondrop = e => { e.preventDefault(); th.classList.remove('dropto'); const to = th.dataset.h; if (!drag || drag === to) return; const o = colOrder().filter(x => x !== drag); o.splice(o.indexOf(to), 0, drag); CL.order = o; saveCL(); drag = ''; render(); };
    });
  }
  function dlg(html) {
    const bg = document.createElement('div'); bg.className = 'tk-back'; bg.setAttribute('data-live-hold', '');
    bg.innerHTML = `<div class="tk-dlg">${html}</div>`;
    bg.onclick = e => { if (e.target === bg) bg.remove(); };
    document.body.appendChild(bg); return bg;
  }

  const PILL_MAX = 8, OPEN_ROW = {};   // show the 8 biggest buttons; "+N more" opens the rest
  const pillVal = (k, r) => (k === 'type' ? typeOf(r) : k === 'dept' ? val(r, 'Department') : k === 'appr' ? val(r, 'Approval Status') : k === 'due' ? dueBucket(r) : k === 'st' ? val(r, 'Status') : k === 'pri' ? val(r, 'Priority') : k === 'grp' ? grpOf(val(r, 'Task Category')) : val(r, 'Task Category'));
  let OPEN_POP = '';
  const dd = (k, label, list) => `<span class="tk-dd"><button type="button" class="tk-btn tk-ddb${F[k] ? ' has' : ''}" data-k="${k}">${esc(label)}: <b>${esc(F[k] || t('ទាំងអស់', 'All'))}</b> ▾</button>${OPEN_POP === k ? `<div class="tk-pop">${pills(k, label, list)}</div>` : ''}</span>`;
  document.addEventListener('click', e => { if (OPEN_POP && !e.target.closest('.tk-dd')) { OPEN_POP = ''; render(); } });
  const pills = (k, label, list) => {
    const base = filtered(k), cnt = {}; base.forEach(r => { const v = pillVal(k, r); if (v) cnt[v] = (cnt[v] || 0) + 1; });
    const all = list.slice().sort((a, b) => (cnt[b] || 0) - (cnt[a] || 0) || a.localeCompare(b));
    const open = OPEN_ROW[k] || all.indexOf(F[k]) >= PILL_MAX;
    const shown = open ? all : all.slice(0, PILL_MAX), hidden = all.length - shown.length;
    const dot = k === 'st' ? v => `<i class="dt s-${sClass(v)}"></i>` : k === 'pri' ? v => `<i class="dt p-${/high|urgent|critical/i.test(v) ? 'high' : /low/i.test(v) ? 'low' : 'mid'}"></i>` : () => '';
    return `<div class="pg"><span class="pl">${label}</span><button type="button" class="pill-all${F[k] ? '' : ' on'}" data-k="${k}">${t('ទាំងអស់', 'All')} <em>${base.length}</em></button>${shown.map(v => `<button type="button" class="pill-btn${F[k] === v ? ' on' : ''}${cnt[v] ? '' : ' zero'}" data-k="${k}" data-v="${esc(v)}">${dot(v)}${esc(v)} <em>${cnt[v] || 0}</em>${F[k] === v ? ' <u>✕</u>' : ''}</button>`).join('')}${hidden > 0 ? `<button type="button" class="pill-more" data-k="${k}">+${hidden} ${t('ទៀត', 'more')} ▾</button>` : (open && all.length > PILL_MAX ? `<button type="button" class="pill-more" data-k="${k}">${t('បង្រួម', 'less')} ▴</button>` : '')}</div>`;
  };
  function groupsDialog() {
    const cats = uniq('Task Category');
    const bg = dlg(`<h3>🗂 ${t('ក្រុមប្រភេទ (L1)', 'Group Category (L1)')}</h3><p>${t('ដាក់ប្រភេទដែលស្រដៀងគ្នាក្នុងក្រុមតែមួយ (ឧ. SAP)។ ប្រភេទដើមជា L2។', 'Put similar categories in one group (e.g. SAP). Your existing categories are L2. Default group = first word.')}</p>
      <div class="tk-list">${cats.map((c, i) => `<div class="tk-row"><label style="flex:1">${esc(c)}</label><input data-c="${i}" list="gl" value="${esc(grpOf(c))}" class="gin"></div>`).join('') || '<div class="tk-row">–</div>'}</div>
      <datalist id="gl">${Array.from(new Set(cats.map(grpOf))).map(g => `<option value="${esc(g)}">`).join('')}</datalist>
      <div class="tk-btns"><button type="button" class="tk-btn" id="gRst">${t('កំណត់ឡើងវិញ', 'Reset')}</button><span class="sp"></span><button type="button" class="tk-btn pri" id="gOk">OK</button></div>`);
    $('#gOk').onclick = () => { $$('.gin').forEach(i => { const c = cats[+i.dataset.c], v = i.value.trim(); if (v) GM[c] = v; else delete GM[c]; }); set('tk_groups', JSON.stringify(GM)); F.grp = ''; F.cat = ''; saveF(); bg.remove(); render(); };
    $('#gRst').onclick = () => { GM = {}; set('tk_groups', '{}'); F.grp = ''; F.cat = ''; saveF(); bg.remove(); render(); };
  }
  function colsDialog() {
    const bg = dlg(`<h3>⚙ ${t('ជួរឈរ', 'Columns')}</h3><p>${t('ធីកដើម្បីបង្ហាញ/លាក់ · ▲▼ ដើម្បីរៀបលំដាប់ · អូសគែមក្បាលជួរដើម្បីកែទទឹង', 'Tick to show or hide · ▲▼ to move · drag the edge of a header to change its width, double-click to fit')}</p><div class="tk-list" id="cl"></div>
      <div class="tk-btns"><button type="button" class="tk-btn" id="cAll">${t('បង្ហាញទាំងអស់', 'Show all')}</button><button type="button" class="tk-btn" id="cRst">${t('កំណត់ឡើងវិញ', 'Reset')}</button><span class="sp"></span><button type="button" class="tk-btn pri" id="cOk">OK</button></div>`);
    const draw = () => {
      const o = colOrder();
      $('#cl').innerHTML = o.map((h, i) => `<div class="tk-row"><label><input type="checkbox" data-h="${esc(h)}"${hid(h) ? '' : ' checked'}> ${esc(h)}</label><button type="button" class="tk-btn" data-up="${i}"${i ? '' : ' disabled'}>▲</button><button type="button" class="tk-btn" data-dn="${i}"${i < o.length - 1 ? '' : ' disabled'}>▼</button></div>`).join('');
      $$('#cl input').forEach(c => { c.onchange = () => { const h = c.dataset.h; CL.hidden = CL.hidden.filter(x => x !== h); CL.shown = CL.shown.filter(x => x !== h); if (c.checked) CL.shown.push(h); else CL.hidden.push(h); saveCL(); render(); }; });
      const mv = (i, d) => { const x = colOrder(); const [m] = x.splice(i, 1); x.splice(i + d, 0, m); CL.order = x; saveCL(); draw(); render(); };
      $$('#cl [data-up]').forEach(b => { b.onclick = () => mv(+b.dataset.up, -1); });
      $$('#cl [data-dn]').forEach(b => { b.onclick = () => mv(+b.dataset.dn, 1); });
    };
    draw();
    $('#cAll').onclick = () => { CL.hidden = []; CL.shown = DEFHID.slice(); saveCL(); draw(); render(); };
    $('#cRst').onclick = () => { CL = { hidden: [], widths: {}, order: [], shown: [] }; saveCL(); draw(); render(); };
    $('#cOk').onclick = () => bg.remove();
  }

  // ---------------------------------------------------------------- follow-up email to a PIC (Outlook mailto + copy with formatting)
  const MAIL_COLS = ['Task ID', 'Action Item', 'Due Date', 'Priority', 'Status', 'Next Follow-up', 'Remarks'];
  function mailParts(owner, rows, withDone) {
    const mine = rows.filter(r => val(r, 'Owner') === owner && (withDone || !isClosed(val(r, 'Status'))));
    mine.sort((a, b) => (toDate(val(a, 'Due Date')) || 9e15) - (toDate(val(b, 'Due Date')) || 9e15));
    const cols = MAIL_COLS.filter(c => col(c) >= 0);
    const late = mine.filter(isLate).length, high = mine.filter(isHigh).length;
    const first = (owner.split(/[ ,]+/)[0]) || owner;
    const intro = `Dear ${first},`;
    const sum = `Please find your follow-up on ${mine.length} task${mine.length === 1 ? '' : 's'}` + (late || high ? ` (${[late && late + ' overdue', high && high + ' high priority'].filter(Boolean).join(', ')})` : '') + '. Kindly update the status and next steps.';
    const th = 'style="background:#dbe7f5;color:#011e41;font-weight:bold;padding:6px 8px;border:1px solid #9db4d3;text-align:left;font-size:12px"';
    const td = 'style="padding:6px 8px;border:1px solid #c9d3e0;vertical-align:top;font-size:12px"';
    const tr = r => `<tr>${cols.map(c => { let v = val(r, c); if (/date|follow-up/i.test(c)) v = dShow(v); const lateC = c === 'Due Date' && isLate(r) ? ' style="padding:6px 8px;border:1px solid #c9d3e0;vertical-align:top;font-size:12px;color:#c62828;font-weight:bold"' : ' ' + td; return `<td${lateC}>${esc(v)}</td>`; }).join('')}</tr>`;
    const table = `<table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif"><thead><tr>${cols.map(c => `<th ${th}>${esc(c)}</th>`).join('')}</tr></thead><tbody>${mine.map(tr).join('')}</tbody></table>`;
    const html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:14px"><p>${esc(intro)}</p><p>${esc(sum)}</p>${table}<p>Thank you.</p></div>`;
    const text = `${intro}\n\n${sum}\n\n` + mine.map(r => '- ' + cols.map(c => { let v = val(r, c); if (/date|follow-up/i.test(c)) v = dShow(v); return c + ': ' + v; }).join(' | ')).join('\n') + '\n\nThank you.';
    return { n: mine.length, html, text, subject: `Follow-up: ${mine.length} open task${mine.length === 1 ? '' : 's'} – ${owner}` };
  }
  async function copyRich(html, text) {
    try {
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
        return true;
      }
    } catch (e) { /* fall through */ }
    try {   // older browsers: select the shown preview and copy it
      const box = $('#mPrev'); const r = document.createRange(); r.selectNodeContents(box);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); const ok = document.execCommand('copy'); sel.removeAllRanges(); return ok;
    } catch (e) { return false; }
  }

  // two-click send: first click arms the button, second click within 5 s sends
  function sendNow(btn, noteEl, getMail) {
    if (!btn.dataset.armed) {
      btn.dataset.armed = '1'; btn.dataset.lbl = btn.textContent; btn.textContent = t('ប្រាកដទេ? ចុចម្តងទៀត', 'Sure? Click again to send');
      setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = btn.dataset.lbl; } }, 5000); return;
    }
    delete btn.dataset.armed; const m = getMail(); if (!m) { btn.textContent = btn.dataset.lbl; return; }
    btn.disabled = true; btn.textContent = t('កំពុងផ្ញើ...', 'Sending...'); noteEl.textContent = '';
    api('tasksSendMail', m).then(() => { noteEl.textContent = '✅ ' + t('បានផ្ញើទៅ ', 'Sent to ') + m.to; toast(t('បានផ្ញើអ៊ីមែល', 'Email sent')); btn.textContent = btn.dataset.lbl; btn.disabled = false; })
      .catch(e => { noteEl.textContent = '⚠ ' + e.message; btn.textContent = btn.dataset.lbl; btn.disabled = false; });
  }
  function mailDialog(rows) {
    const owners = Array.from(new Set(rows.map(r => val(r, 'Owner')).filter(Boolean))).sort();
    if (!owners.length) { toast(t('មិនមានម្ចាស់កិច្ចការ', 'No owner (PIC) in the tasks shown.')); return; }
    let owner = owners.includes(F.owner) ? F.owner : owners.find(o => rows.some(r => val(r, 'Owner') === o && !isClosed(val(r, 'Status')))) || owners[0];
    let withDone = false;
    const mails = (() => { try { return JSON.parse(get('tk_mails')) || {}; } catch (e) { return {}; } })();
    const bg = dlg(`<h3>✉ ${t('អ៊ីមែលតាមដាន PIC', 'Follow-up email to PIC')}</h3>
      <div class="tk-form"><label>PIC<select id="mOwn">${owners.map(o => `<option${o === owner ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      <label>To<input id="mTo" type="email" placeholder="name@company.com"></label>
      <label class="chk"><input type="checkbox" id="mDone"> ${t('រួមទាំងកិច្ចការបានបញ្ចប់', 'Include completed tasks')}</label></div>
      <div class="tk-prev" id="mPrev"></div>
      <p class="tk-note" id="mNote"></p>
      <div class="tk-btns"><button type="button" class="tk-btn pri" id="mSend">🚀 ${t('ផ្ញើឥឡូវនេះ', 'Send now')}</button><button type="button" class="tk-btn" id="mOut">📧 ${t('បើក Outlook', 'Open in Outlook')}</button><button type="button" class="tk-btn" id="mCopy">📋 ${t('ចម្លងអ៊ីមែល', 'Copy email body')}</button><span class="sp"></span><button type="button" class="tk-btn" id="mX">${t('បិទ', 'Close')}</button></div>`);
    let cur;
    const paint = () => { owner = $('#mOwn').value; withDone = $('#mDone').checked; cur = mailParts(owner, rows, withDone); $('#mPrev').innerHTML = cur.html; $('#mTo').value = mails[owner] || ''; $('#mNote').textContent = ''; };
    $('#mOwn').onchange = paint; $('#mDone').onchange = paint; paint();
    const keepTo = () => { const v = $('#mTo').value.trim(); if (v) { mails[owner] = v; set('tk_mails', JSON.stringify(mails)); } return v; };
    $('#mCopy').onclick = async () => { keepTo(); $('#mNote').textContent = (await copyRich(cur.html, cur.text)) ? t('បានចម្លង។ បិទភ្ជាប់ក្នុង Outlook (Ctrl+V)។', 'Copied with formatting. Paste into Outlook (Ctrl+V).') : t('មិនអាចចម្លងបាន។ ជ្រើសតារាងខាងលើ ហើយចម្លងដោយដៃ។', 'Could not copy. Select the table above and copy it by hand.'); };
    $('#mOut').onclick = async () => {
      const to = keepTo(), ok = await copyRich(cur.html, cur.text);
      const body = 'Dear ' + (owner.split(/[ ,]+/)[0] || owner) + ',\r\n\r\n[Paste the task table here: Ctrl+V]\r\n\r\nThank you.';
      location.href = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(cur.subject) + '&body=' + encodeURIComponent(body);
      $('#mNote').textContent = ok ? t('Outlook កំពុងបើក។ តារាងបានចម្លងរួច៖ បិទភ្ជាប់ (Ctrl+V) ក្នុងអ៊ីមែល។', 'Outlook is opening. The table is copied: paste it (Ctrl+V) into the email.') : t('Outlook កំពុងបើក។ សូមចុច "ចម្លងអ៊ីមែល" រួចបិទភ្ជាប់។', 'Outlook is opening. Press "Copy email body" and paste it into the email.');
    };
    $('#mSend').onclick = () => sendNow($('#mSend'), $('#mNote'), () => { const to = keepTo(); if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) { $('#mNote').textContent = '⚠ ' + t('សូមវាយអ៊ីមែលតែមួយ។', 'Type one valid email address in To.'); return null; } return { to, subject: cur.subject, html: cur.html, text: cur.text }; });
    $('#mX').onclick = () => bg.remove();
  }
  let toastT = 0;
  function toast(m) { const el = $('#toast'); if (!el) return; el.textContent = m; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3000); }



  // ---------------------------------------------------------------- data checks and calendar reminders
  function issuesOf(r) {
    if (isClosed(val(r, 'Status'))) return [];
    const o = [];
    if (!val(r, 'Due Date')) o.push(t('គ្មានកាលបរិច្ឆេទកំណត់', 'No due date'));
    else if (!toDate(val(r, 'Due Date'))) o.push(t('មិនអាចអានកាលបរិច្ឆេទ', 'Cannot read the due date'));
    if (!val(r, 'Owner')) o.push(t('គ្មានម្ចាស់ (PIC)', 'No owner (PIC)'));
    if (!val(r, 'Priority')) o.push(t('គ្មានអាទិភាព', 'No priority'));
    if (!val(r, 'Last Updated')) o.push(t('គ្មានកាលបរិច្ឆេទធ្វើបច្ចុប្បន្នភាព', 'No Last Updated date'));
    return o;
  }
  function checkDialog() {
    const bad = ROWS.map(r => [r, issuesOf(r)]).filter(x => x[1].length);
    const bg = dlg(`<h3>🩺 ${t('ពិនិត្យទិន្នន័យ', 'Data check')} <small>${bad.length}</small></h3><p>${t('កិច្ចការដែលខ្វះព័ត៌មាន ហេតុនេះការជូនដំណឹងអាចខកខាន។', 'Open tasks with missing information, so alerts could miss them. Click one to find it.')}</p>
      <div class="tk-list">${bad.length ? bad.map(([r, is]) => `<div class="tk-row" data-id="${esc(val(r, 'Task ID'))}" style="cursor:pointer"><label style="flex:1"><b>${esc(val(r, 'Task ID'))}</b> · ${esc(val(r, 'Action Item').slice(0, 60))}<br><small>${esc(is.join(' · '))}</small></label></div>`).join('') : `<div class="tk-row">✅ ${t('គ្មានបញ្ហា', 'No problems found.')}</div>`}</div>
      <div class="tk-btns"><span class="sp"></span><button type="button" class="tk-btn pri" id="cX">OK</button></div>`);
    $$('.tk-list .tk-row[data-id]').forEach(el => { el.onclick = () => { SEL = el.dataset.id; F.q = ''; F.card = ''; saveF(); bg.remove(); render(); const tr = $('.tk-tbl tbody tr.sel'); if (tr) tr.scrollIntoView({ block: 'center' }); }; });
    $('#cX').onclick = () => bg.remove();
  }
  function downloadIcs() {   // all-day event on each due date, with a reminder 9:00 the day before and 9:00 on the day
    const fmt = d => d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    const esc2 = x => String(x || '').replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\r?\n/g, '\\n');
    const ev = ROWS.filter(r => !isClosed(val(r, 'Status')) && toDate(val(r, 'Due Date'))).map(r => {
      const d = toDate(val(r, 'Due Date')), e = new Date(d); e.setDate(e.getDate() + 1);
      return ['BEGIN:VEVENT', 'UID:task-' + val(r, 'Task ID').replace(/\W/g, '') + '@isteel', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d+/g, ''), 'DTSTART;VALUE=DATE:' + fmt(d), 'DTEND;VALUE=DATE:' + fmt(e),
        'SUMMARY:' + esc2('[' + val(r, 'Task ID') + '] ' + val(r, 'Action Item')), 'DESCRIPTION:' + esc2('Owner: ' + val(r, 'Owner') + '\nPriority: ' + val(r, 'Priority') + '\nStatus: ' + val(r, 'Status')),
        'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Task due tomorrow', 'TRIGGER:-PT15H', 'END:VALARM', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Task due today', 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT'].join('\r\n');
    });
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ISI STEEL//Tasks//EN', 'CALSCALE:GREGORIAN'].concat(ev, ['END:VCALENDAR']).join('\r\n') + '\r\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'ISI-tasks.ics'; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast(ev.length + t(' កិច្ចការត្រូវបានទាញយក។ បើកឯកសារដើម្បីបន្ថែមក្នុងប្រតិទិន Outlook/Google។', ' tasks exported. Open the file to add them to your Outlook/Google calendar.'));
  }


  // ---------------------------------------------------------------- record detail (dialog or the right panel of the list + detail view)
  function lightbox(src, open) {
    const bg = document.createElement('div'); bg.className = 'tk-back tk-lb'; bg.style.zIndex = 100000;
    bg.innerHTML = `<img src="${esc(src)}" alt=""><a href="${esc(open)}" target="_blank" rel="noopener" class="tk-btn">↗</a>`;
    bg.onclick = e => { if (!e.target.closest('a')) bg.remove(); }; document.body.appendChild(bg);
  }
  const attHtml = a => isImg(a)
    ? `<a class="ath ${a.Kind === 'ref' ? 'ref' : 'prg'}" data-full="${esc(thumb(a, 1800))}" data-open="${esc(fileUrl(a))}" title="${esc(a['File Name'])}"><img loading="lazy" src="${esc(thumb(a, 300))}" alt=""></a>`
    : `<a class="afl" href="${esc(fileUrl(a))}" target="_blank" rel="noopener" title="${esc(a['File Name'])}">📄 ${esc(a['File Name'].replace(/^[^_]*_/, '').slice(0, 40))}</a>`;
  function recBody(r) {
    const id = idOf(r), ty = typeOf(r), g = progOf(r), a = alertOf(r), st = val(r, 'Status'), sz = sizesOf(r), logs = logsOf(id), atts = attsOf(id);
    const f = (ic, lab, v) => v ? `<div><span>${ic} ${lab}</span><b>${esc(v).replace(/\n/g, '<br>')}</b></div>` : '';
    const refs = atts.filter(x => x.Kind === 'ref'), docs = atts.filter(x => x.Kind === 'doc');
    const pend = /verif/i.test(st), strict = isMaterial(ty) || g.qty;
    const est = num(rawv(r, 'Estimated Cost')), bud = num(rawv(r, 'Approved Budget')), act = num(rawv(r, 'Actual Cost'));
    return `<div class="rec" data-id="${esc(id)}"><div class="rec-h"><h3>${TICON[ty]} ${esc(id)} <small>${esc(ty)} · ${esc(a.txt)}</small></h3>
      <div class="tk-btns"><button type="button" class="tk-btn pri" data-act="upd" title="${t('ធ្វើបច្ចុប្បន្នភាព', 'Update progress')}">✏ ${t('ធ្វើបច្ចុប្បន្នភាព', 'Update')}</button><button type="button" class="tk-btn" data-act="edit" title="${t('កែ', 'Edit record')}">🧾</button>${pend ? `<button type="button" class="tk-btn ok" data-act="verify" title="${t('ផ្ទៀងផ្ទាត់ការបញ្ចប់', 'Verify completion')}">✅ ${t('ផ្ទៀងផ្ទាត់', 'Verify')}</button>` : ''}<span class="sp"></span><button type="button" class="tk-btn" data-act="close" title="Close">✕</button></div></div>
      <p class="tk-big">${esc(val(r, 'Action Item'))}</p>
      <div class="rec-p"><span class="pill s-${isLate(r) ? 'late' : sClass(st)}">${esc(st)}</span> ${val(r, 'Approval Status') ? `<span class="pill">✔ ${esc(val(r, 'Approval Status'))}</span>` : ''}
        ${g.pct === null ? '' : bar(g) + ` <b>${g.pct}%</b>`}${g.qty ? ` · ${g.done}/${g.req} ${esc(g.unit)}` : ''}${g.over ? ` <b class="red">⚠ ${t('លើសចំនួនត្រូវការ', 'above required')}</b>` : ''}${pend ? ` <b class="red">🔍 ${t('រង់ចាំផ្ទៀងផ្ទាត់មុនបិទ', 'needs verification before closing')}</b>` : ''}${rawv(r, 'Verified By') ? ` <small>✅ ${esc(rawv(r, 'Verified By'))} · ${esc(dShow(rawv(r, 'Verified Date')))}</small>` : ''}</div>
      <div class="tk-det">${f('👤', t('ម្ចាស់', 'Owner'), val(r, 'Owner'))}${f('🏭', t('នាយកដ្ឋាន', 'Department'), val(r, 'Department'))}${f('📍', t('ទីតាំង', 'Location'), val(r, 'Location'))}${f('🚩', t('អាទិភាព', 'Priority'), val(r, 'Priority'))}${f('🗓', t('ថ្ងៃបង្កើត', 'Raised'), dShow(rawv(r, 'Date Raised')))}${f('📅', t('កាលកំណត់', 'Due'), dShow(val(r, 'Due Date')))}${f('🏁', t('គោលដៅ', 'Target'), dShow(rawv(r, 'Target Date')))}${f('🏷', t('ប្រភេទ', 'Category'), val(r, 'Task Category'))}
        ${f('🏭', t('អ្នកផ្គត់ផ្គង់/ក្រុម', 'Supplier / team'), rawv(r, 'Supplier / Team'))}${f('✍', t('អ្នកអនុម័ត', 'Approver'), rawv(r, 'Approver') + (rawv(r, 'Approval Date') ? ' · ' + dShow(rawv(r, 'Approval Date')) : ''))}
        ${est || bud || act ? `<div><span>💲 ${t('ថ្លៃដើម', 'Cost')}</span><b>${t('ប៉ាន់ស្មាន', 'Estimated')} ${money(est)} · ${t('ថវិកាអនុម័ត', 'Budget')} ${money(bud)} · ${t('ជាក់ស្តែង', 'Actual')} ${money(act)}</b></div>` : ''}
        ${f('📝', t('ពិពណ៌នា', 'Description'), val(r, 'Description'))}${f('📐', t('លក្ខណៈបច្ចេកទេស', 'Specification'), rawv(r, 'Specification'))}${f('💬', t('កំណត់ចំណាំ', 'Remarks'), val(r, 'Remarks'))}${f('➡', t('តាមដានបន្ទាប់', 'Next follow-up'), val(r, 'Next Follow-up'))}</div>
      ${sz.length ? `<table class="szt"><tr><th>${t('ទំហំ', 'Size')}</th><th>${t('ត្រូវការ', 'Required')}</th><th>${t('បានទទួល', 'Received')}</th><th>${t('នៅសល់', 'Left')}</th></tr>${sz.map(x => `<tr><td>${esc(x.s)}</td><td>${num(x.q)}</td><td>${num(x.r)}</td><td>${Math.max(0, num(x.q) - num(x.r))}</td></tr>`).join('')}<tr><td><b>Σ</b></td><td><b>${sz.reduce((n, x) => n + num(x.q), 0)}</b></td><td><b>${sz.reduce((n, x) => n + num(x.r), 0)}</b></td><td></td></tr></table>` : ''}
      ${refs.length ? `<div class="rec-s"><span title="${t('រូបយោង/ការរចនា', 'Reference / design')}">📐</span>${refs.map(attHtml).join('')}</div>` : ''}${docs.length ? `<div class="rec-s"><span>📎</span>${docs.map(attHtml).join('')}</div>` : ''}
      <div class="rec-l"><h4>🕘 ${t('ប្រវត្តិវឌ្ឍនភាព', 'Progress history')} <small>${logs.length}</small></h4>${logs.length ? logs.map(l => `<div class="log"><b>${esc(dShow(l['Update Date']))}</b> · 👤 ${esc(l['Updated By'] || '–')}${l['Cumulative Qty'] !== '' ? ` · ✔ ${esc(l['Cumulative Qty'])}${g.req ? '/' + g.req : ''}` : ''}${l['Progress %'] !== '' ? ` · ${esc(l['Progress %'])}%` : ''}${l.Status ? ` · <span class="pill">${esc(l.Status)}</span>` : ''}
        ${l.Comment ? `<div>💬 ${esc(l.Comment)}</div>` : ''}${l.Blockers ? `<div>⛔ ${esc(l.Blockers)}</div>` : ''}${l['Next Action'] ? `<div>➡ ${esc(l['Next Action'])}</div>` : ''}<div class="rec-s">${atts.filter(x => x['Log ID'] === l['Log ID']).map(attHtml).join('')}</div></div>`).join('') : `<p class="tk-muted">${t('មិនទាន់មានការធ្វើបច្ចុប្បន្នភាព', 'No updates yet.')}</p>`}</div></div>`;
  }
  function wireRec(root, r, bg) {
    if (!r) return;
    root.querySelectorAll('a.ath').forEach(el => { el.onclick = e => { e.preventDefault(); lightbox(el.dataset.full, el.dataset.open); }; });
    const on = (act, fn) => { const b = root.querySelector('[data-act="' + act + '"]'); if (b) b.onclick = fn; };
    on('upd', () => { if (bg) bg.remove(); updateDialog(r); });
    on('edit', () => { if (bg) bg.remove(); recordDialog(typeOf(r), r); });
    on('close', () => { if (bg) bg.remove(); else { SEL = ''; render(); } });
    on('verify', async () => {
      const b = root.querySelector('[data-act="verify"]'); if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = t('ប្រាកដទេ? ចុចម្តងទៀត', 'Sure? Click again'); setTimeout(() => { if (b.dataset.armed) { delete b.dataset.armed; b.textContent = '✅ ' + t('ផ្ទៀងផ្ទាត់', 'Verify'); } }, 5000); return; }
      b.disabled = true; try { await api('trkVerify', { id: idOf(r) }); if (bg) bg.remove(); toast(t('បានបញ្ចប់ និងផ្ទៀងផ្ទាត់', 'Completed and verified')); load(true); } catch (e) { toast(e.message); b.disabled = false; }
    });
  }
  function detailDialog(r) {
    if (!r) return;
    const bg = dlg(recBody(r)); bg.firstChild.classList.add('wide'); wireRec(bg, r, bg);
  }
  // ---------------------------------------------------------------- photos and files: pick, shrink, upload to Drive
  const fuHtml = () => `<div class="fu"><button type="button" class="tk-btn" id="fuCamB" title="${t('ថតរូប', 'Take photo')}">📷</button><button type="button" class="tk-btn" id="fuAddB" title="${t('បន្ថែមឯកសារ/រូប', 'Add photos or files')}">📎</button><span class="tk-muted" id="fuList"></span>
    <input type="file" id="fuCam" accept="image/*" capture="environment" hidden><input type="file" id="fuAdd" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.dwg,.dxf,.txt,.csv" hidden></div>`;
  function fuWire() {
    const files = [];
    const paint = () => { $('#fuList').innerHTML = files.map((f, i) => `<span class="chipf">${f.type.indexOf('image') === 0 ? '🖼' : '📄'} ${esc(f.name.slice(0, 22))} <u data-rm="${i}">✕</u></span>`).join(' ');
      $$('#fuList [data-rm]').forEach(u => { u.onclick = () => { files.splice(+u.dataset.rm, 1); paint(); }; }); };
    $('#fuCamB').onclick = () => $('#fuCam').click(); $('#fuAddB').onclick = () => $('#fuAdd').click();
    [$('#fuCam'), $('#fuAdd')].forEach(inp => { inp.onchange = () => { Array.from(inp.files).forEach(f => files.push(f)); inp.value = ''; paint(); }; });
    return files;
  }
  function prepFile(f) {
    return new Promise((res, rej) => {
      if (/^image\//.test(f.type)) {
        const url = URL.createObjectURL(f), im = new Image();
        im.onload = () => { const k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
          res({ name: f.name.replace(/\.[^.]+$/, '') + '.jpg', mime: 'image/jpeg', b64: c.toDataURL('image/jpeg', 0.82).split(',')[1], img: true }); };
        im.onerror = () => rej(new Error(t('មិនអាចអានរូប៖ ', 'Cannot read the picture: ') + f.name)); im.src = url;
      } else {
        if (f.size > 6e6) { rej(new Error(f.name + ': ' + t('ធំពេក (អតិបរមា ៦MB)', 'too big (max 6 MB)'))); return; }
        const fr = new FileReader(); fr.onload = () => res({ name: f.name, mime: f.type || 'application/octet-stream', b64: String(fr.result).split(',')[1], img: false }); fr.onerror = () => rej(new Error('Cannot read ' + f.name)); fr.readAsDataURL(f);
      }
    });
  }
  async function uploadAll(id, logId, files, kindOf, msgEl) {
    const bad = [];
    for (let i = 0; i < files.length; i++) {
      try { if (msgEl) msgEl.textContent = t('កំពុងផ្ទុកឡើង ', 'Uploading ') + (i + 1) + '/' + files.length + '...'; const x = await prepFile(files[i]); await api('trkUpload', { id, logId, kind: kindOf(x), name: x.name, mime: x.mime, b64: x.b64 }); }
      catch (e) { bad.push(files[i].name + ': ' + e.message); }
    }
    return bad;
  }
  // ---------------------------------------------------------------- update progress + copy for ChatGPT
  function gptPrompt(r, status, pct, note) {
    const L = [`Task ${val(r, 'Task ID')}: ${val(r, 'Action Item')}`, `Owner: ${val(r, 'Owner') || '-'} | Due: ${dShow(val(r, 'Due Date')) || '-'} | Priority: ${val(r, 'Priority') || '-'}`,
      `Status: ${status || val(r, 'Status')}${pct ? ' | Progress: ' + pct + '%' : ''}`, val(r, 'Remarks') && 'Earlier notes: ' + val(r, 'Remarks').replace(/\n/g, ' / '), `My update today: ${note || '(none)'}`].filter(Boolean);
    return L.join('\n') + '\n\nPlease rewrite my update as a clear, professional progress note (2-3 lines), then suggest the next steps and any risk to watch.';
  }
  function updateDialog(r) {   // one progress update = one row in the Progress Log (PK, 13 Dec 2026)
    const id = idOf(r), ty = typeOf(r), g = progOf(r), sz = sizesOf(r), strict = isMaterial(ty) || g.qty, cur = val(r, 'Status');
    const sts = (strict ? ['Open', 'In Progress', 'On Hold'] : ['Open', 'In Progress', 'On Hold', 'Completed']); if (cur && !sts.includes(cur)) sts.unshift(cur);
    const today = new Date(), iso = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
    const qtyHtml = sz.length ? `<table class="szt"><tr><th>${t('ទំហំ', 'Size')}</th><th>${t('ត្រូវការ', 'Required')}</th><th>${t('បានទទួល (សរុប)', 'Received (total)')}</th></tr>${sz.map((x, i) => `<tr><td>${esc(x.s)}</td><td>${num(x.q)}</td><td><input type="number" min="0" step="any" data-sz="${i}" value="${num(x.r)}"></td></tr>`).join('')}</table>`
      : g.qty ? `<label>✔ ${t('បរិមាណបញ្ចប់/ទទួលសរុប', 'Cumulative completed / received')} (${g.req} ${esc(g.unit)})<input id="uQty" type="number" min="0" step="any" value="${g.done}"></label>`
      : `<label>${t('វឌ្ឍនភាព', 'Progress')} <b id="uPv">${g.pct || 0}%</b><input id="uPc" type="range" min="0" max="100" step="5" value="${g.pct || 0}"></label>`;
    const bg = dlg(`<h3>✏ ${esc(id)} <small>${esc(val(r, 'Owner') || '')}</small></h3><p>${esc(val(r, 'Action Item'))}</p>
      <div class="tk-form"><label>📅 ${t('កាលបរិច្ឆេទ', 'Update date')}<input id="uDate" type="date" value="${iso}"></label><label>👤 ${t('ធ្វើដោយ', 'Updated by')}<input id="uBy" value="${esc(userName())}"></label>
      <label>🔵 ${t('ស្ថានភាព', 'Status')}<select id="uSt">${sts.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label><div></div></div>
      ${qtyHtml}<div class="tk-hint" id="uCalc"></div>
      <label>💬 ${t('កំណត់ចំណាំ', 'Progress comment')}<textarea id="uNote" rows="3" placeholder="${t('តើមានអ្វីថ្មី?', 'What is new?')}"></textarea></label>
      <div class="tk-form"><label>⛔ ${t('ឧបសគ្គ', 'Blockers')}<input id="uBlk"></label><label>➡ ${t('សកម្មភាពបន្ទាប់', 'Next action')}<input id="uNext"></label></div>
      <div>📸 ${t('រូបភាពវឌ្ឍនភាព / ឯកសារ', 'Progress photos / files')} ${fuHtml()}</div>
      <div class="tk-btns"><button type="button" class="tk-btn" id="uGpt">🤖 ${t('ចម្លងសម្រាប់ ChatGPT', 'Copy for ChatGPT')}</button><span class="sp"></span><button type="button" class="tk-btn" id="uX">${t('បោះបង់', 'Cancel')}</button><button type="button" class="tk-btn pri" id="uOk">${t('រក្សាទុក', 'Save')}</button></div>
      <div class="tk-hint" id="uMsg"></div>`);
    const files = fuWire();
    const szVals = () => sz.map((x, i) => Object.assign({}, x, { r: num(($('[data-sz="' + i + '"]') || {}).value) }));
    const calc = () => {   // % = completed / required x 100 (no division by zero)
      let done = null, req = g.req;
      if (sz.length) { done = szVals().reduce((n, x) => n + x.r, 0); req = sz.reduce((n, x) => n + num(x.q), 0); } else if (g.qty) done = num($('#uQty').value);
      if (done !== null) { const pc = req > 0 ? Math.round(done / req * 1000) / 10 : 0; $('#uCalc').textContent = done + ' / ' + req + ' = ' + pc + '%' + (done > req ? ' ⚠ ' + t('លើសចំនួនត្រូវការ', 'above required') : '') + (req > 0 && done >= req ? ' · 🔍 ' + t('នឹងរង់ចាំផ្ទៀងផ្ទាត់', 'will wait for verification') : ''); }
      else $('#uPv').textContent = $('#uPc').value + '%';
    };
    $$('#uQty, [data-sz], #uPc').forEach(el => { el.oninput = calc; }); calc();
    $('#uX').onclick = () => bg.remove();
    $('#uGpt').onclick = async () => {
      const txt = gptPrompt(r, $('#uSt').value, g.qty || sz.length ? '' : ($('#uPc').value !== '0' ? $('#uPc').value : ''), $('#uNote').value.trim());
      let ok = false; try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { ok = document.execCommand('copy'); } catch (e2) { /* none */ } ta.remove(); }
      $('#uMsg').textContent = ok ? t('បានចម្លង។ បិទភ្ជាប់ក្នុង ChatGPT។', 'Copied. Paste it into ChatGPT.') : t('មិនអាចចម្លងបាន។', 'Could not copy.');
    };
    $('#uOk').onclick = async () => {
      const b = $('#uOk'); b.disabled = true; $('#uMsg').textContent = t('កំពុងរក្សាទុក...', 'Saving...');
      try {
        const pl = { id, date: $('#uDate').value, by: $('#uBy').value.trim(), status: $('#uSt').value, comment: $('#uNote').value.trim(), blockers: $('#uBlk').value.trim(), next: $('#uNext').value.trim() };
        if (sz.length) pl.sizes = JSON.stringify(szVals()); else if (g.qty) pl.cum = $('#uQty').value; else pl.pct = $('#uPc').value !== '0' ? $('#uPc').value : '';
        const res = await api('trkLog', pl);
        const bad = await uploadAll(id, res.logId, files, x => (x.img ? 'progress' : 'doc'), $('#uMsg'));
        if (bad.length) { $('#uMsg').textContent = '⚠ ' + t('រក្សាទុកហើយ ប៉ុន្តែឯកសារខ្លះមិនបានផ្ទុក៖ ', 'Saved, but some files did not upload: ') + bad.join('; '); b.disabled = false; b.textContent = 'OK'; b.onclick = () => { bg.remove(); load(true); }; load(true); return; }
        bg.remove(); toast(res.status === 'Pending verification' ? t('ដល់ ១០០%៖ រង់ចាំការផ្ទៀងផ្ទាត់', '100%: now waiting for verification') : t('បានរក្សាទុក។', 'Saved.')); load(true);
      } catch (e) { $('#uMsg').textContent = '⚠ ' + e.message; b.disabled = false; }
    };
  }

  // ---------------------------------------------------------------- create / edit a record of any type (all fields, reference pictures and drawings)
  function recordDialog(type0, r) {
    const edit = !!r, id = edit ? idOf(r) : '', v = n => (edit ? rawv(r, n) : ''), today = new Date(), iso = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
    const isoIn = x => { const d = toDate(x); return d ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) : ''; };
    const cats = Array.from(new Set(STARTER_CATS.concat(uniq('Task Category')))).sort();
    const g0 = edit ? progOf(r) : { qty: false };
    let szRows = edit ? sizesOf(r) : [];
    const inp = (k, lab, val0, type) => `<label>${lab}<input data-f="${k}" type="${type || 'text'}" value="${esc(val0)}"></label>`;
    const sel = (k, lab, opts, cur) => `<label>${lab}<select data-f="${k}">${opts.map(o => `<option value="${esc(o)}"${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    const dl = (name, arr) => `<datalist id="${name}">${arr.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
    const curSt = edit ? val(r, 'Status') : 'Open', stOpts = ['Open', 'In Progress', 'On Hold']; if (curSt && !stOpts.includes(curSt)) stOpts.push(curSt);
    const bg = dlg(`<h3>${edit ? '🧾 ' + esc(id) : '➕ ' + t('កំណត់ត្រាថ្មី', 'New record')}</h3>
      <div class="tk-form">${sel('type', '🗂 ' + t('ប្រភេទកំណត់ត្រា', 'Record type'), TYPES, type0)}${inp('status_', '', '', 'hidden')}
      <label class="full">📝 ${t('ចំណងជើង', 'Title')}<input data-f="title" value="${esc(edit ? val(r, 'Action Item') : '')}"></label>
      <label class="full">${t('ពិពណ៌នា', 'Description')}<textarea data-f="desc" rows="2">${esc(v('Description'))}</textarea></label>
      ${inp('owner', '👤 ' + t('ម្ចាស់ (PIC)', 'Owner'), edit ? val(r, 'Owner') : '')}${inp('dept', '🏭 ' + t('នាយកដ្ឋាន', 'Department'), v('Department'))}${inp('loc', '📍 ' + t('ទីតាំង', 'Location'), v('Location'))}
      ${sel('pri', '🚩 ' + t('អាទិភាព', 'Priority'), ['High', 'Medium', 'Low'], edit ? val(r, 'Priority') || 'Medium' : 'Medium')}${inp('raised', '🗓 ' + t('ថ្ងៃបង្កើត', 'Date raised'), isoIn(v('Date Raised')) || iso, 'date')}${inp('due', '📅 ' + t('កាលកំណត់', 'Due date'), isoIn(v('Due Date')), 'date')}
      ${sel('status', '🔵 ' + t('ស្ថានភាព', 'Status'), stOpts, curSt)}${sel('appr', '✔ ' + t('ការអនុម័ត', 'Approval status'), ['', 'Pending', 'Approved', 'Rejected', 'Not required'], v('Approval Status'))}${inp('cat', '🏷 ' + t('ប្រភេទ', 'Category'), v('Task Category')).replace('<input', '<input list="rcCat"')}
      <label class="full">💬 ${t('កំណត់ចំណាំ', 'Remarks')}<textarea data-f="remarks" rows="2">${esc(edit ? val(r, 'Remarks') : '')}</textarea></label></div>
      <div class="tk-form mat" id="rcMat"><label class="full">📐 ${t('លក្ខណៈបច្ចេកទេស (ទំហំ សម្ភារៈ...)', 'Specification (dimensions, material, size)')}<textarea data-f="spec" rows="2">${esc(v('Specification'))}</textarea></label>
      ${inp('req', '🎯 ' + t('បរិមាណត្រូវការ', 'Required quantity'), v('Required Qty'), 'number')}${inp('unit', t('ឯកតា', 'Unit'), v('Unit'))}
      ${inp('ucost', '💲 ' + t('តម្លៃមួយឯកតា', 'Unit cost'), v('Unit Cost'), 'number')}${inp('est', '💲 ' + t('ថ្លៃប៉ាន់ស្មាន', 'Estimated cost'), v('Estimated Cost'), 'number')}${inp('budget', '💰 ' + t('ថវិកាអនុម័ត', 'Approved budget'), v('Approved Budget'), 'number')}${inp('actual', '🧾 ' + t('ថ្លៃជាក់ស្តែង', 'Actual cost'), v('Actual Cost'), 'number')}
      ${inp('supplier', '🏭 ' + t('អ្នកផ្គត់ផ្គង់ / ក្រុមផលិត', 'Supplier or fabrication team'), v('Supplier / Team'))}${inp('approver', '✍ ' + t('អ្នកអនុម័ត', 'Approver'), v('Approver'))}${inp('apprDate', t('ថ្ងៃអនុម័ត', 'Approval date'), isoIn(v('Approval Date')), 'date')}${inp('target', '🏁 ' + t('កាលបរិច្ឆេទគោលដៅ', 'Target delivery / completion'), isoIn(v('Target Date')), 'date')}</div>
      <div id="rcSz" class="mat"></div>
      <div class="mat">📐 ${t('រូបយោង / គំនូរ / ឯកសារគាំទ្រ', 'Reference photos, drawings, supporting documents')} ${fuHtml()}</div>
      ${edit ? `<div class="rec-s">${attsOf(id).filter(x => x.Kind !== 'progress').map(attHtml).join('')}</div>` : ''}
      ${dl('rcCat', cats)}${dl('rcOwn', uniq('Owner'))}
      <div class="tk-btns"><span class="sp"></span><button type="button" class="tk-btn" id="rX">${t('បោះបង់', 'Cancel')}</button><button type="button" class="tk-btn pri" id="rOk">${t('រក្សាទុក', 'Save')}</button></div><div class="tk-hint" id="rMsg"></div>`);
    $('[data-f="owner"]').setAttribute('list', 'rcOwn');
    const F_ = k => bg.querySelector('[data-f="' + k + '"]'), files = fuWire();
    const showMat = () => { const m = isMaterial(F_('type').value); $$('.mat').forEach(el => { el.style.display = m ? '' : 'none'; }); drawSz(); };
    function drawSz() {   // shoe sizes: quantity per size; the record total is calculated from them
      const box = $('#rcSz'); if (!box) return;
      const buy = F_('type').value === 'Equipment Purchase';
      if (!buy) { box.innerHTML = ''; return; }
      box.innerHTML = `<div>📏 ${t('បរិមាណតាមទំហំ (ស្រេចចិត្ត)', 'Quantity by size (optional)')}</div><table class="szt"><tr><th>${t('ទំហំ', 'Size')}</th><th>${t('ត្រូវការ', 'Required')}</th><th></th></tr>${szRows.map((x, i) => `<tr><td><input data-s="${i}" data-w="s" value="${esc(x.s)}"></td><td><input type="number" min="0" data-s="${i}" data-w="q" value="${num(x.q)}"></td><td><u data-sd="${i}">✕</u></td></tr>`).join('')}</table><button type="button" class="tk-btn" id="szAdd">➕ ${t('បន្ថែមទំហំ', 'Add size')}</button>`;
      $$('#rcSz input').forEach(i2 => { i2.oninput = () => { const x = szRows[+i2.dataset.s]; x[i2.dataset.w] = i2.value; totals(); }; });
      $$('#rcSz [data-sd]').forEach(u => { u.onclick = () => { szRows.splice(+u.dataset.sd, 1); drawSz(); totals(); }; });
      $('#szAdd').onclick = () => { szRows.push({ s: '', q: 0, r: 0 }); drawSz(); };
      totals();
    }
    function totals() {
      const use = szRows.length > 0, rq = F_('req'), est = F_('est'), uc = num(F_('ucost').value);
      rq.readOnly = est.readOnly = use && F_('type').value === 'Equipment Purchase';
      if (rq.readOnly) { const q = szRows.reduce((n, x) => n + num(x.q), 0); rq.value = q; if (uc > 0) est.value = Math.round(q * uc * 100) / 100; }
    }
    F_('type').onchange = showMat; F_('ucost').oninput = totals; showMat();
    $('#rX').onclick = () => bg.remove();
    $('#rOk').onclick = async () => {
      const f = {}; bg.querySelectorAll('[data-f]').forEach(el => { if (el.dataset.f !== 'status_') f[el.dataset.f] = el.value; });
      if (!String(f.title || '').trim()) { $('#rMsg').textContent = t('សូមសរសេរចំណងជើង។', 'Write the title first.'); return; }
      if (!isMaterial(f.type)) ['spec', 'req', 'unit', 'ucost', 'est', 'budget', 'actual', 'supplier', 'approver', 'apprDate', 'target'].forEach(k => { delete f[k]; });
      else if (f.type === 'Equipment Purchase') f.sizes = szRows.filter(x => String(x.s).trim()).length ? JSON.stringify(szRows.filter(x => String(x.s).trim()).map(x => ({ s: String(x.s).trim(), q: num(x.q), r: num(x.r) }))) : '';
      if (!edit) delete f.status_; const b = $('#rOk'); b.disabled = true; $('#rMsg').textContent = t('កំពុងរក្សាទុក...', 'Saving...');
      try {
        const res = await api('trkSave', { id, f });
        const bad = await uploadAll(res.id, '', files, () => 'ref', $('#rMsg'));
        bg.remove(); toast(bad.length ? '⚠ ' + bad.join('; ') : t('បានរក្សាទុក ', 'Saved ') + res.id); await load(true); SEL = res.id; render();
      } catch (e) { $('#rMsg').textContent = '⚠ ' + e.message; b.disabled = false; }
    };
  }

  // ---------------------------------------------------------------- new task / meeting minute
  const STARTER_CATS = ['SAP Master Data', 'SAP Inbound', 'SAP Outbound', 'SAP Policy', 'WH Master', 'WH Racks', 'WH Safety', 'WH Stock Count', 'Delivery Planning', 'Delivery 3PL', 'Fuel Control', 'Billing Process', 'Material Handling', 'Production Support', 'Dev App', 'Dev Reports', 'HR Staffing', 'Budget Cost', 'Safety Incident'];
  // Option C (PK, 3 Dec 2026): write first, the app suggests category, owner and due date from keywords in the text (no AI service).
  const STOP = new Set('the and for with from that this have will need please about into over under after before then than also our are was were has had not but can all any who what when where which task update call send check review make get give team'.split(' '));
  const tokOf = x => (String(x || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(w => !STOP.has(w));
  const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function parseDue(text) {
    const x = String(text).toLowerCase(), now = new Date(); now.setHours(0, 0, 0, 0);
    const add = n => { const d = new Date(now); d.setDate(d.getDate() + n); return d; };
    if (/\btoday\b/.test(x)) return add(0);
    if (/\btomorrow\b/.test(x)) return add(1);
    if (/next week/.test(x)) return add(7);
    if (/end of (the )?month/.test(x)) return new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const w = x.match(/\b(?:next\s+)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/);
    if (w) { let n = (days.indexOf(w[1]) - now.getDay() + 7) % 7; if (n === 0) n = 7; return add(n); }
    const m = x.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
    if (m) { const d = new Date(now.getFullYear(), MON.map(q => q.toLowerCase()).indexOf(m[2]), Number(m[1])); if (d < now) d.setFullYear(d.getFullYear() + 1); return d; }
    return null;
  }
  function suggestCats(text, cats) {
    const tt = tokOf(text), words = {};
    cats.forEach(c => { words[c] = {}; tokOf(c).forEach(w => { words[c][w] = 3; }); });
    ROWS.forEach(r => { const c = val(r, 'Task Category'); if (!words[c]) return; tokOf(val(r, 'Action Item')).forEach(w => { if (!words[c][w]) words[c][w] = 1; }); });
    const sc = cats.map(c => [c, tt.reduce((n, w) => n + (words[c][w] || 0), 0)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const used = {}; ROWS.forEach(r => { const c = val(r, 'Task Category'); if (c) used[c] = (used[c] || 0) + 1; });
    const fill = Object.keys(used).sort((a, b) => used[b] - used[a]);
    return Array.from(new Set(sc.concat(fill))).slice(0, 3);
  }
  function suggestOwners(text, cat) {
    const owners = uniq('Owner'), tt = tokOf(text), hit = owners.filter(o => tokOf(o).some(w => tt.includes(w)));
    const used = {}; ROWS.forEach(r => { if (val(r, 'Task Category') === cat && val(r, 'Owner')) used[val(r, 'Owner')] = (used[val(r, 'Owner')] || 0) + 1; });
    return Array.from(new Set(hit.concat(Object.keys(used).sort((a, b) => used[b] - used[a])))).slice(0, 3);
  }
  function newDialog() {
    const cats = Array.from(new Set(STARTER_CATS.concat(uniq('Task Category')))).sort((a, b) => grpOf(a).localeCompare(grpOf(b)) || a.localeCompare(b));
    const S = { ty: '', cat: '', owner: '', due: '', pri: 'Medium', catSet: false, ownSet: false, dueSet: false };
    const chip = (on, k, v, label) => `<button type="button" class="tk-chip${on ? ' on' : ''}" data-k="${k}" data-v="${esc(v)}">${esc(label || v)}</button>`;
    const bg = dlg(`<h3>✍ ${t('សរសេរវាចុះ', 'Just write it')}</h3>
      <textarea id="nItem" rows="5" placeholder="${t('ឧ. ហៅ Finance ពិនិត្យគោលនយោបាយ Scrap, Samoul តាមដានមុនថ្ងៃសុក្រ...', 'e.g. Call finance to review scrap policy, Samoul to follow up by Friday...')}"></textarea>
      <div id="nSug"></div>
      <div class="tk-btns"><span class="sp"></span><button type="button" class="tk-btn" id="nX">${t('បោះបង់', 'Cancel')}</button><button type="button" class="tk-btn pri" id="nOk">${t('បន្ថែម', 'Add')}</button></div>
      <div class="tk-hint" id="nMsg"></div>
      <div class="tk-btns"><button type="button" class="tk-btn" id="nDemo" title="Two example records (ids start with DEMO-). Your real records are not touched.">🧪 ${t('ឧទាហរណ៍', 'Load demo records')}</button><button type="button" class="tk-btn" id="nDemoX" title="Remove the demo records again">🗑 ${t('លុបឧទាហរណ៍', 'Remove demo')}</button></div>`);
    $('#nDemo').onclick = async () => { try { const d = await api('trkDemo', {}); bg.remove(); toast(d.exists ? t('មានឧទាហរណ៍រួចហើយ', 'Demo records are already there.') : t('បានបន្ថែមឧទាហរណ៍', 'Demo records added.')); load(true); } catch (e) { $('#nMsg').textContent = '⚠ ' + e.message; } };
    $('#nDemoX').onclick = async () => { try { await api('trkDemo', { clear: 1 }); bg.remove(); toast(t('បានលុបឧទាហរណ៍', 'Demo records removed.')); load(true); } catch (e) { $('#nMsg').textContent = '⚠ ' + e.message; } };
    const lines = () => $('#nItem').value.split('\n').map(x => x.trim()).filter(Boolean);
    function paint() {
      const text = $('#nItem').value, d = parseDue(text);
      if (!S.catSet) S.cat = suggestCats(text, cats)[0] || S.cat;
      const cs = Array.from(new Set([S.cat].concat(suggestCats(text, cats)))).filter(Boolean).slice(0, 3);
      if (!S.ownSet) S.owner = suggestOwners(text, S.cat)[0] || '';
      const os = Array.from(new Set([S.owner].concat(suggestOwners(text, S.cat)))).filter(Boolean).slice(0, 3);
      if (!S.dueSet) S.due = d ? isoOf(d) : S.due;
      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); const nw = new Date(); nw.setDate(nw.getDate() + 7);
      const dd = [d && [isoOf(d), d.toDateString().slice(0, 10)], [isoOf(tomorrow), t('ថ្ងៃស្អែក', 'Tomorrow')], [isoOf(nw), t('សប្តាហ៍ក្រោយ', 'Next week')]].filter(Boolean);
      const dupe = new Set(); const dchips = dd.filter(x => !dupe.has(x[0]) && dupe.add(x[0]));
      $('#nSug').innerHTML = `<div class="tk-lb">${t('ប្រភេទដែលណែនាំ (ចុចដើម្បីប្តូរ)', 'Suggested category (tap to change)')}</div><div>${cs.map(c => chip(S.cat === c, 'cat', c)).join('')}<select id="nCatMore"><option value="">${t('ផ្សេងទៀត...', 'More...')}</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}<option value="__new">➕ ${t('ប្រភេទថ្មី', 'New category')}</option></select></div>
        <input id="nCatNew" placeholder="${t('ឈ្មោះប្រភេទថ្មី', 'New category name')}" hidden>
        <div class="tk-lb">${t('ម្ចាស់ (PIC)', 'Owner (PIC)')}</div><div>${os.map(o => chip(S.owner === o, 'owner', o)).join('')}<input id="nOwn" list="nOwnL" placeholder="${t('ឬវាយ', 'or type')}" value="${S.owner && !os.includes(S.owner) ? esc(S.owner) : ''}"><datalist id="nOwnL">${uniq('Owner').map(o => `<option value="${esc(o)}">`).join('')}</datalist></div>
        <div class="tk-lb">${t('កាលបរិច្ឆេទកំណត់', 'Due')}</div><div>${dchips.map(x => chip(S.due === x[0], 'due', x[0], x[1])).join('')}<input id="nDue" type="date" value="${S.due}"></div>
        <div class="tk-lb">${t('អាទិភាព', 'Priority')}</div><div>${['High', 'Medium', 'Low'].map(x => chip(S.pri === x, 'pri', x)).join('')}</div>
        <div class="tk-lb">${t('ប្រភេទ', 'Type')}</div><div>${chip(S.ty === '', 'ty', '', t('កិច្ចការ', 'Task'))}${chip(S.ty === 'm', 'ty', 'm', t('កំណត់ត្រាប្រជុំ', 'Meeting minute'))}${chip(S.ty === 'x', 'ty', 'x', t('កិច្ចការច្រើន (មួយបន្ទាត់ម្តង)', 'Several tasks (one per line)'))}${chip(false, 'ty', 'Equipment Purchase', '🛒 ' + t('ទិញឧបករណ៍', 'Purchase'))}${chip(false, 'ty', 'Build', '🛠 ' + t('សាងសង់', 'Build'))}${chip(false, 'ty', 'Improvement', '💡 ' + t('កែលម្អ', 'Improvement'))}</div>`;
      $$('#nSug .tk-chip').forEach(b => { b.onclick = () => { const k = b.dataset.k, v = b.dataset.v; if (k === 'ty' && isMaterial(v)) { bg.remove(); recordDialog(v); return; } S[k] = v; if (k === 'cat') S.catSet = true; if (k === 'owner') S.ownSet = true; if (k === 'due') S.dueSet = true; paint(); }; });
      $('#nCatMore').onchange = e => { if (e.target.value === '__new') { $('#nCatNew').hidden = false; $('#nCatNew').focus(); S.catSet = true; $('#nCatNew').oninput = () => { S.cat = $('#nCatNew').value.trim(); }; } else if (e.target.value) { S.cat = e.target.value; S.catSet = true; paint(); } };
      $('#nOwn').oninput = e => { S.owner = e.target.value.trim(); S.ownSet = true; };
      $('#nDue').onchange = e => { S.due = e.target.value; S.dueSet = true; paint(); };
    }
    let tm = 0; $('#nItem').oninput = () => { clearTimeout(tm); tm = setTimeout(paint, 250); };
    paint(); $('#nItem').focus();
    $('#nX').onclick = () => bg.remove();
    $('#nOk').onclick = async () => {
      const items = S.ty === 'x' ? lines() : [$('#nItem').value.trim()].filter(Boolean);
      if (!items.length) { $('#nMsg').textContent = t('សូមសរសេរកិច្ចការ។', 'Please write the task.'); return; }
      if (!S.cat) { $('#nMsg').textContent = t('សូមជ្រើសប្រភេទ។', 'Please choose a category.'); return; }
      const b = $('#nOk'); b.disabled = true; $('#nMsg').textContent = t('កំពុងរក្សាទុក...', 'Saving...');
      try {
        let last = '';
        for (const item of items) { const d = await api('tasksAdd', { cat: S.cat, item, owner: S.owner, due: S.due, pri: S.pri, meeting: S.ty === 'm', remarks: '' }); last = d.id; }
        bg.remove(); toast(t('បានបន្ថែម ', 'Added ') + (items.length > 1 ? items.length + ' tasks' : last)); await load(true); SEL = last; F.q = ''; render();
      } catch (e) { $('#nMsg').textContent = '⚠ ' + e.message; b.disabled = false; }
    };
  }
  // ---------------------------------------------------------------- hero buttons, today-focus clicks
  function wireHero(rows) {
    $$('.tk-focus .fi').forEach(el => { el.onclick = () => { SEL = el.dataset.id; F.q = ''; render(); const tr = $('.tk-tbl tbody tr.sel'); if (tr) tr.scrollIntoView({ block: 'center' }); }; });
    $('#hAlert').onclick = alertsDialog; $('#hCheck').onclick = checkDialog; $('#hIcs').onclick = downloadIcs; $('#hNew').onclick = newDialog;
    $('#hChase').onclick = () => { F.card = 'late'; saveF(); render(); mailDialog(ROWS.filter(isLate)); };
  }
  function alertsDialog() {
    const S = Object.assign({ digest: true, overdue: true, high: true, due3: true, stale: true, weekly: true, tg: true, email: true, address: '' }, SET || {});
    const items = [['digest', t('សង្ខេបព្រឹក ០៨:០០ (ច័ន្ទ–សុក្រ)', 'Morning digest 08:00 (Mon–Fri)')], ['overdue', t('កិច្ចការក្លាយជាយឺត (ភ្លាមៗ)', 'Task becomes overdue (instant)')], ['high', t('កិច្ចការអាទិភាពខ្ពស់ថ្មី', 'New High priority task')],
      ['due3', t('ជូនដំណឹងមុន ៣ ថ្ងៃ', 'Due in 3 days (heads-up)')], ['stale', t('មិនទាន់ធ្វើបច្ចុប្បន្នភាព ៧ ថ្ងៃ', 'No update for 7 days')], ['weekly', t('សង្ខេបសប្តាហ៍ សុក្រ ១៦:០០', 'Weekly summary, Friday 16:00')]];
    const bg = dlg(`<h3>⏰ ${t('ការជូនដំណឹង', 'Alerts')}</h3><p>${t('ផ្ញើដោយស្វ័យប្រវត្តិពីសន្លឹក Tasks។', 'Sent automatically from your Tasks sheet.')}</p>
      <div class="tk-list">${items.map(([k, l]) => `<div class="tk-row"><label style="flex:1">${l}</label><input type="checkbox" data-k="${k}"${S[k] ? ' checked' : ''}></div>`).join('')}
      <div class="tk-row"><label style="flex:1">📱 Telegram ${TG ? '<b style="color:#1e7b46">(' + t('បានភ្ជាប់', 'connected') + ')</b>' : '<b style="color:#c62828">(' + t('មិនទាន់ភ្ជាប់', 'not connected') + ')</b>'}</label><input type="checkbox" data-k="tg"${S.tg ? ' checked' : ''}><button type="button" class="tk-btn" id="aTg">${t('ភ្ជាប់', 'Connect')}</button></div>
      <div class="tk-row"><label style="flex:1">✉ Email</label><input type="checkbox" data-k="email"${S.email ? ' checked' : ''}><input id="aAddr" class="gin" type="email" placeholder="you@email.com" value="${esc(S.address)}"></div>
      <div class="tk-row"><label style="flex:1">🔔 ${t('ការជូនដំណឹងក្នុងកម្មវិធីរុករក', 'Browser notification')}</label><button type="button" class="tk-btn" id="aBr">${t('បើក', 'Enable')}</button></div></div>
      <p class="tk-note" id="aNote"></p>
      <div class="tk-btns"><button type="button" class="tk-btn" id="aTest">🧪 ${t('ផ្ញើតេស្ត', 'Send test now')}</button><span class="sp"></span><button type="button" class="tk-btn pri" id="aOk">${t('រក្សាទុក', 'Save')}</button></div>`);
    const note = m => { $('#aNote').textContent = m; };
    const collect = () => { const o = { address: $('#aAddr').value.trim() }; $$('#aOk').length; $$('.tk-dlg input[data-k]').forEach(i => { o[i.dataset.k] = i.checked; }); return o; };
    const save = async () => { const d = await api('tasksSettings', collect()); SET = d.settings; return d; };
    $('#aOk').onclick = async () => { try { await save(); bg.remove(); toast(t('បានរក្សាទុក', 'Saved')); } catch (e) { note(e.message); } };
    $('#aTg').onclick = async () => { try { await save(); await api('tasksConnect'); TG = true; note(t('Telegram បានភ្ជាប់។ សូមពិនិត្យសារ។', 'Telegram connected. Check your Telegram.')); } catch (e) { note(e.message); } };
    $('#aTest').onclick = async () => { try { await save(); const r = await api('tasksTest'); note(r.sent ? t('បានផ្ញើតេស្ត។', 'Test sent.') : t('គ្មានអ្វីត្រូវផ្ញើ ឬមិនទាន់ភ្ជាប់។', 'Nothing to send, or no channel connected.')); } catch (e) { note(e.message); } };
    $('#aBr').onclick = async () => { if (!('Notification' in window)) { note('Not supported in this browser.'); return; } const p = await Notification.requestPermission(); note(p === 'granted' ? t('បានបើក។', 'Enabled.') : t('មិនត្រូវបានអនុញ្ញាត។', 'Not allowed in the browser.')); };
  }
  function notifyOnce() {   // browser notification once a day when the page is open
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const day = new Date().toISOString().slice(0, 10); if (get('tk_notif') === day) return;
      const c = ROWS.filter(r => isLate(r) || isToday(r)).length; if (!c) return;
      set('tk_notif', day); new Notification('ISI Tasks', { body: c + ' task(s) overdue or due today', icon: '../icons/app-180.png' });
    } catch (e) { /* not supported */ }
  }
  const prefersDark = () => window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  const paintTheme = () => { const th = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); $('#themeBtn').textContent = th === 'dark' ? '☀️' : '🌙'; };
  $('#themeBtn').onclick = () => { const now = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); const next = now === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', next); set('fr_theme', next); paintTheme(); };
  paintTheme();
  const paintStatic = () => $$('[data-km]').forEach(el => { el.textContent = t(el.dataset.km, el.dataset.en); });
  if (window.LANG) { LANG.button($('#langBtn')); LANG.onChange(() => { paintStatic(); render(); }); }
  paintStatic();
  window.ISTEEL_REFRESH = () => { load(true); };
  const bellEl = $('#bell'); if (bellEl) bellEl.onclick = () => { const f = $('.tk-focus'); if (f) f.scrollIntoView({ behavior: 'smooth' }); };
  render(); load();
  if (window.LIVE) LIVE.start({ run: load, every: 60000, busy: () => busy });
})();
