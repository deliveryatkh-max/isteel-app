// Overtime › admin menus (Kim, 27 Nov 2026, from the mockups): 📊 Dashboard, 📑 Report and ⚙️ Setting.
// Admins only (Role = admin; the server checks again). Uses the signed-in session of the home menu and the main iSteel
// API (apps-script/Code.gs: otAdmin, otFix, otSettings, otSettingsSave). Dashboard and Report are worked out here in the
// browser from every OT row, so filters answer at once; the last copy is kept so the screens open straight away.
(function () {
  'use strict';

  const API = ((window.APP_CONFIG || {}).API_URL || '').trim();
  const TOKEN_KEY = 'fr_id_token';
  const CACHE = 'ot_admin_v1', SCACHE = 'ot_admin_set_v1';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private mode or full */ } };
  const getJ = (k, d) => { try { return JSON.parse(get(k)) || d; } catch (e) { return d; } };
  const claims = () => { try { return JSON.parse(decodeURIComponent(escape(atob((get(TOKEN_KEY) || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } };
  const signedIn = () => { const c = claims(); return !!(API && c && c.exp * 1000 > Date.now() + 60000); };
  const isAdmin = () => { const me = getJ('steel_me', null); return !!(me && me.role === 'admin'); };
  const isChk = () => { const me = getJ('steel_me', null); return !!(me && me.job === 'ot checker'); };   // Role = OT Checker: Dashboard and Report (Kim, 12 Dec 2026)
  const isSup = () => { const me = getJ('steel_me', null); return !!(me && (me.job === 'supervisor' || /^(hr|human resources?)\b/i.test(me.dept || ''))); };   // Role = supervisor: Dashboard and Report only (Kim, 9 Dec 2026)
  const hidden = k => !!(window.MENUS && MENUS.isOff('overtime', k));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p2 = n => String(n).padStart(2, '0');
  const ymdOf = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const todayYmd = () => ymdOf(new Date());
  const dmy = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const showDay = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ''); return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : ''; };
  const showTime = ms => { if (!ms) return ''; const d = new Date(ms); return `${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const hrs = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const stepAt = ms => ms ? new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Phnom_Penh' }) : '';
  // Columns button (Kim, 17 Dec 2026): show, hide and order the Requests columns; kept in this browser.
  const CK = 'ot_rep_cols_v1';
  const ckLoad = () => { try { return JSON.parse(localStorage.getItem(CK) || 'null') || {}; } catch (e) { return {}; } };
  const ckSave = o => { try { localStorage.setItem(CK, JSON.stringify(o)); } catch (e) { /* no storage: layout is not kept */ } };
  function colOrder(n) {
    const o = (ckLoad().order || []).filter(i => i >= 0 && i < n && o0(i));
    const seen = {}; const out = [];
    o.forEach(i => { if (!seen[i]) { seen[i] = 1; out.push(i); } });
    for (let i = 0; i < n; i++) if (!seen[i]) out.push(i);
    return out;
    function o0(i) { return i === (i | 0); }
  }
  function visCols(n) {
    const hide = (ckLoad().hide || []), v = colOrder(n).filter(i => hide.indexOf(i) < 0);
    return v.length ? v : colOrder(n);
  }
  function openCols(names, done) {
    let order = colOrder(names.length), hide = (ckLoad().hide || []).slice();
    const back = document.createElement('div');
    back.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:99999';
    const close = () => back.remove();
    const draw = () => {
      back.innerHTML = '<div style="background:Canvas;color:CanvasText;border-radius:14px;padding:16px;width:calc(100% - 32px);max-width:420px;max-height:86vh;display:flex;flex-direction:column;gap:10px">'
        + '<h3 style="margin:0;font-size:17px">☰ ' + t('ជួរឈរ', 'Columns') + '</h3><p style="margin:0;font-size:13px;opacity:.7">' + t('ដាក់ ឬដកជួរ ហើយប្តូរលំដាប់ដោយប៊ូតុង ▲ ▼។', 'Tick to show or hide a column, use ▲ ▼ to change the order.') + '</p>'
        + '<div style="overflow:auto;border:1px solid rgba(127,127,127,.35);border-radius:10px">'
        + order.map((c, k) => '<div style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid rgba(127,127,127,.2)"><label style="flex:1;display:flex;gap:8px;align-items:center;margin:0">'
          + '<input type="checkbox" data-c="' + c + '"' + (hide.indexOf(c) < 0 ? ' checked' : '') + '> ' + esc(names[c]) + (c === 15 ? ' <small style="background:#fff3c4;color:#6b5200;border-radius:6px;padding:0 5px">NEW</small>' : '') + '</label>'
          + '<button type="button" data-up="' + k + '"' + (k ? '' : ' disabled') + ' style="padding:2px 8px">▲</button><button type="button" data-dn="' + k + '"' + (k < order.length - 1 ? '' : ' disabled') + ' style="padding:2px 8px">▼</button></div>').join('')
        + '</div><div style="display:flex;gap:8px"><button type="button" id="ocReset" style="flex:1;padding:8px">' + t('កំណត់ដើម', 'Reset') + '</button><button type="button" id="ocDone" style="flex:1;padding:8px;background:#0e2342;color:#fff;border:0;border-radius:8px;font-weight:700">' + t('រួចរាល់', 'Done') + '</button></div></div>';
      back.querySelectorAll('input[data-c]').forEach(cb => { cb.onchange = () => { const c = +cb.dataset.c; if (cb.checked) hide = hide.filter(x => x !== c); else if (order.length - hide.length > 1) hide.push(c); draw(); }; });
      back.querySelectorAll('[data-up]').forEach(b => { b.onclick = () => { const k = +b.dataset.up; order.splice(k - 1, 0, order.splice(k, 1)[0]); draw(); }; });
      back.querySelectorAll('[data-dn]').forEach(b => { b.onclick = () => { const k = +b.dataset.dn; order.splice(k + 1, 0, order.splice(k, 1)[0]); draw(); }; });
      back.querySelector('#ocReset').onclick = () => { order = names.map((_, i) => i); hide = []; draw(); };
      back.querySelector('#ocDone').onclick = () => { ckSave({ order: order, hide: hide }); close(); done(); };
    };
    back.onclick = ev => { if (ev.target === back) close(); };
    document.body.appendChild(back);
    draw();
  }
  const WAIT = ['Pending', 'Requires Follow-up'];

  let H = null, scr = '', redraw = null;
  const mine = () => !!(H && H.onAdmin && H.onAdmin());   // still on an admin screen (not moved to another tab)
  let A = getJ(CACHE, null), S = getJ(SCACHE, null);   // OT rows (otAdmin) and the Setting screen data (otSettings)
  let loading = null, sLoading = null, loadErr = '';

  // ---------- server ----------
  const msgText = s => { const m = String(s || 'Error').match(/^([A-Z_]+):\s*([\s\S]*)$/); const txt = m ? m[2] : String(s); const p = txt.split(' / '); return { code: m ? m[1] : '', text: p.length > 1 ? t(p.slice(1).join(' / '), p[0]) : txt }; };
  async function api(action, payload) {
    let data;
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: get(TOKEN_KEY), payload: payload || {} }) });
      data = await res.json();
    } catch (e) {
      throw Object.assign(new Error(t('មិនអាចភ្ជាប់អ៊ីនធឺណិត។ សូមព្យាយាមម្តងទៀត។', 'No connection. Please try again.')), { code: 'NET' });
    }
    if (!data.ok) {
      if (/Unknown action/i.test(data.error)) throw Object.assign(new Error(t('Admin ត្រូវបិទភ្ជាប់ Code.gs ថ្មី រួច Deploy (New version) ជាមុនសិន។', 'The admin needs to paste the new Code.gs and deploy a New version first.')), { code: 'OLD' });
      const m = msgText(data.error);
      throw Object.assign(new Error(m.text), { code: m.code });
    }
    if (data.session) set(TOKEN_KEY, data.session);
    return data.data;
  }
  function load() {
    if (loading) return loading;
    loading = api('otAdmin', {}).then(d => { A = d; ROWS = null; loadErr = ''; set(CACHE, JSON.stringify(d)); })
      .catch(e => { loadErr = e.message; })
      .finally(() => { loading = null; if (mine() && scr !== 'menu' && scr !== 'fix' && redraw) redraw(); else if (scr === 'menu' && H && H.onMenu && H.onMenu()) paintWaitTile(); });
    return loading;
  }
  function loadSettings() {
    if (sLoading) return sLoading;
    sLoading = api('otSettings', {}).then(d => { S = d; loadErr = ''; set(SCACHE, JSON.stringify(d)); })
      .catch(e => { loadErr = e.message; })
      .finally(() => { sLoading = null; if (mine() && scr === 'setting') renderSetting(); });
    return sLoading;
  }

  // ---------- rows ----------
  let ROWS = null;
  function rows() {
    if (ROWS) return ROWS;
    if (!A || !A.rows) return [];
    const c = A.cols, ix = n => c.indexOf(n);
    const k = {}; c.forEach(n => { k[n] = ix(n); });
    ROWS = A.rows.map(r => ({
      row: r[k.row], date: r[k.date], id: r[k.id], name: r[k.name], kh: r[k.kh], from: r[k.from], to: r[k.to], hours: +r[k.hours] || 0,
      reason: r[k.reason], status: r[k.status] || 'Recorded', approver: r[k.approver], decided: r[k.decided], record: r[k.record],
      reqId: r[k.reqId], dept: r[k.dept] || '—', shift: r[k.shift], rej: r[k.rejectReason],
      fn: r[k.fn] || '', sec: r[k.section] || '', delay: k.delay >= 0 ? r[k.delay] : '',
      fp: k.fp >= 0 ? r[k.fp] : '', scTime: k.scaleTime >= 0 ? r[k.scaleTime] : '', scPlate: k.scalePlate >= 0 ? r[k.scalePlate] : '', ticket: k.ticket >= 0 ? r[k.ticket] : '', scCmp: k.scaleCmp >= 0 ? r[k.scaleCmp] : '', step: k.step >= 0 ? r[k.step] : '', stepMs: k.stepTime >= 0 ? r[k.stepTime] : 0,
    }));
    return ROWS;
  }
  const isWait = r => WAIT.indexOf(r.status) >= 0;
  const overdue = r => isWait(r) && r.record && Date.now() - r.record > 24 * 3600000;
  const counts = r => r.status === 'Approved' || r.status === 'Recorded';   // hours that count for pay (old rows have no status)
  function minsOf(s) {
    const m = /(\d{1,2}):(\d{2})\s*([AaPp][Mm])?/.exec(String(s || ''));
    if (!m) return null;
    let h = +m[1]; if (m[3]) h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0);
    return h * 60 + +m[2];
  }
  // Payroll split (assumed, Kim to confirm): public holiday from the Setting tab, Sunday, then night = shift 3 or a start
  // from 10 PM to before 5 AM, else weekday day.
  function otType(r) {
    const hol = (A && A.holidays || []).some(h => h.date === r.date);
    if (hol) return 'ph';
    const d = new Date(r.date + 'T00:00:00');
    if (d.getDay() === 0) return 'sun';   // Sunday is the only weekend day (report template)
    const st = minsOf(r.from);
    if (/\b3\b/.test(r.shift || '') || (st != null && (st >= 22 * 60 || st < 5 * 60))) return 'night';
    return 'day';
  }

  // ---------- small UI helpers ----------
  let toastTimer = 0;
  function toast(msg) { const el = $('#toast'); if (!el) return; el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2800); }
  const backBtn = id => `<button type="button" class="btn back oa-noprint" id="${id}">← ${t('ត្រឡប់', 'Back')}</button>`;
  function busyBtn(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.txt = btn.innerHTML; btn.innerHTML = '<span class="sp"></span>'; } else if (btn.dataset.txt) btn.innerHTML = btn.dataset.txt; }
  function show(html, fn, name) {
    scr = name; redraw = fn;
    if (window.OTDX) OTDX.close();
    if (H) H.enter(fn);
    $('#view').innerHTML = html;
  }
  const chip = s => {
    const cls = s === 'Approved' ? 'ok' : s === 'Rejected' ? 'bad' : WAIT.indexOf(s) >= 0 ? 'warn' : '';
    const km = { Approved: 'អនុម័ត', Rejected: 'បដិសេធ', Pending: 'កំពុងរង់ចាំ', 'Requires Follow-up': 'ត្រូវតាមដាន', Recorded: 'កត់ត្រា' }[s] || s;
    return `<span class="tm-chip ${cls}">${esc(t(km, s))}</span>`;
  };
  const top = (title, id) => `<div class="oa-top">${backBtn(id)}<h2>${title}</h2>
    <button type="button" class="btn sm oa-noprint" id="oaRef" title="${t('ទាញទិន្នន័យថ្មី', 'Refresh')}">${loading || sLoading ? '<span class="sp"></span>' : '↻'}</button></div>
    ${loadErr ? `<div class="alert bad oa-noprint">${esc(loadErr)}</div>` : ''}`;
  function needSignIn(back) {
    show(`${backBtn('oaBack')}<section class="card"><div class="alert warn">🔐 ${t('សូមចូលគណនី (Sign in) នៅទំព័រដើមជាមុនសិន។', 'Please sign in on the home screen first.')}</div>
      <a class="btn ok big" href="../" style="margin-top:12px">${t('ទៅទំព័រដើម', 'Go to the home screen')}</a></section>`, back, 'signin');
    $('#oaBack').onclick = () => H.back();
  }
  const spin = `<p class="hint center" style="margin:18px 0"><span class="sp" style="display:inline-block;width:20px;height:20px;border:2.5px solid var(--accent);border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span></p>`;

  // ---------- menu tiles ----------
  // Role changes show on this page at once (not only after a visit to Home): ask who I am once per page load.
  let meAsked = false;
  function freshMe() {
    if (meAsked || !signedIn()) return;
    meAsked = true;
    api('home').then(d => {
      const u = d && d.user;
      if (!u || !('employeeId' in u)) return;
      if (window.MENUS && Array.isArray(d.menusOff)) MENUS.set(d.menusOff);
      const now = JSON.stringify({ id: u.employeeId || '', role: u.role || '', job: u.job || '', dept: u.dept || '', name: u.name || '' });
      if (get('steel_me') === now) return;
      set('steel_me', now);
      if (H && H.onMenu()) H.back();
    }).catch(() => { meAsked = false; });
  }
  function tiles(box, hooks) {
    H = hooks; scr = 'menu';
    if (box) freshMe();
    if (!box || !(isAdmin() || isSup() || isChk()) || !signedIn()) return;
    const add = (id, icon, km, en, smKm, smEn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mtile'; b.id = id;
      b.innerHTML = `<span class="mi">${icon}</span><b>${t(km, en)}</b><small>${t(smKm, smEn)}</small>`;
      box.appendChild(b);
      return b;
    };
    const go = fn => () => { loadErr = ''; ST.loaded = false; fn(); };
    if (!hidden('dash')) add('mDash', '📊', 'ផ្ទាំងគ្រប់គ្រង', 'Dashboard', 'ម៉ោង OT ថ្ងៃនេះ សប្តាហ៍ ខែ និងសំណើរង់ចាំ', 'OT hours today, this week, this month and waiting').onclick = go(renderDash);
    if (!hidden('report')) add('mReport', '📑', 'របាយការណ៍', 'Report', 'តម្រង តាមបុគ្គលិក ផ្នែក និងបើកប្រាក់ · Excel', 'Filters, per person, per dept, payroll · Excel').onclick = go(renderReport);
    if (isAdmin() && !hidden('setting')) add('mSetting', '⚙️', 'ការកំណត់', 'Setting', 'ច្បាប់ មូលហេតុ ផ្នែក QR អ្នកអនុម័ត ថ្ងៃឈប់', 'Rules, reasons, depts & QR, approvers, holidays').onclick = go(renderSetting);
    paintWaitTile();
    load();
  }
  function paintWaitTile() {
    const el = $('#mDash small');
    if (!el || !A) return;
    const n = rows().filter(overdue).length;
    if (n) el.innerHTML = `<span class="oa-late">⚠ ${t(n + ' សំណើរង់ចាំលើស 24 ម៉ោង', n + ' waiting over 24 h')}</span>`;
  }

  // ---------- 📊 Dashboard (Kim, 12 Dec 2026, from the mockup): one OT cycle at a time, worked out here from every OT row ----------
  const D = { cycle: '', dept: '', fn: '', sec: '', tab: 'a' };
  function periodRange(p) {
    const now = new Date(), to = todayYmd();
    if (p === 'today') return [to, to];
    if (p === 'week') { const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [ymdOf(d), to]; }
    return [ymdOf(new Date(now.getFullYear(), now.getMonth(), 1)), to];
  }
  const multOf = r => { const k = otType(r); return k === 'ph' ? '1X' : k === 'day' ? '1.5X' : '2X'; };
  const cyclesOf = () => {
    const c = (A && A.cycles) || [];
    if (c.length) return c;
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    return [{ key: 'm' + y + p2(m + 1), name: MON[m] + ' ' + y, start: ymdOf(new Date(y, m, 1)), end: ymdOf(new Date(y, m + 1, 0)) }];
  };
  function pickCycle(list) {
    let i = list.findIndex(c => c.key === D.cycle);
    if (i < 0) { const td = todayYmd(); i = list.findIndex(c => c.start <= td && td <= c.end); if (i < 0) i = list.length - 1; }
    return i;
  }
  const sel = (id, label, opts, val) => `<label class="od-f">${label}<select class="in" id="${id}">${opts.map(o => `<option value="${esc(o[0])}"${o[0] === val ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
  const uniq = (list, f) => Array.from(new Set(list.map(f).filter(x => x && x !== '—'))).sort();
  function renderDash() {
    if (!signedIn()) return needSignIn(renderDash);
    if (!A) { show(top('📊 ' + t('ផ្ទាំង OT', 'OT Dashboard'), 'oaBack') + (loadErr ? '' : spin), renderDash, 'dash'); wire(); if (!loadErr) load(); return; }
    const cyc = cyclesOf(), ci = pickCycle(cyc), cur = cyc[ci], prev = ci > 0 ? cyc[ci - 1] : null;
    const all = rows();
    const f = r => (!D.dept || r.dept === D.dept) && (!D.fn || r.fn === D.fn) && (!D.sec || r.sec === D.sec);
    const inC = c => c ? all.filter(r => r.date >= c.start && r.date <= c.end && f(r)) : [];
    const list = inC(cur), pl = inC(prev);
    const paid = list.filter(counts), ppaid = pl.filter(counts);
    const sum = a => a.reduce((x, r) => x + r.hours, 0);
    const H1 = sum(paid), P1 = sum(ppaid);
    const ppl = a => new Set(a.map(r => r.id)).size;
    const nP = ppl(paid), avg = nP ? H1 / nP : 0, pavg = ppl(ppaid) ? P1 / ppl(ppaid) : 0;
    const mh = { '1X': 0, '1.5X': 0, '2X': 0 }; paid.forEach(r => { mh[multOf(r)] += r.hours; });
    const share2 = H1 ? mh['2X'] / H1 * 100 : 0, pm2 = ppaid.reduce((x, r) => x + (multOf(r) === '2X' ? r.hours : 0), 0), pshare2 = P1 ? pm2 / P1 * 100 : 0;
    const wait = list.filter(isWait), over48 = wait.filter(r => r.record && Date.now() - r.record > 48 * 3600000);
    const withDelay = list.filter(r => r.delay !== '' && r.delay != null && !isNaN(+r.delay));
    const lateRows = withDelay.filter(r => +r.delay > 12);
    const delta = (a, b, unit, goodDown) => { if (!b) return `<i class="od-d flat">—</i>`; const d = a - b, pc = Math.abs(d / b * 100); return `<i class="od-d ${Math.abs(d) < 0.05 * b ? 'flat' : (d > 0) === !goodDown ? 'good' : 'bad'}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${unit === '%' ? pc.toFixed(1) + '%' : hrs(Math.abs(d)) + (unit || '')} ${t('ធៀបវដ្តមុន', 'vs last cycle')}</i>`; };
    // hours per day, stacked
    const days = []; for (let d = new Date(cur.start + 'T00:00:00'); ymdOf(d) <= cur.end; d.setDate(d.getDate() + 1)) days.push(ymdOf(d));
    const perDay = {}; days.forEach(d => { perDay[d] = { '1X': 0, '1.5X': 0, '2X': 0, ids: new Set() }; });
    paid.forEach(r => { const o = perDay[r.date]; if (o) { o[multOf(r)] += r.hours; o.ids.add(r.id); } });
    const maxDay = Math.max(10, ...days.map(d => perDay[d]['1X'] + perDay[d]['1.5X'] + perDay[d]['2X']));
    const W = 640, Ht = 220, L = 34, B = 24, T = 8, bw = (W - L) / days.length, ny = v => T + (Ht - T - B) * (1 - v / maxDay);
    let bars = '';
    [0, .25, .5, .75, 1].forEach(g => { const v = Math.round(maxDay * g); bars += `<line x1="${L}" x2="${W}" y1="${ny(v)}" y2="${ny(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${ny(v) + 4}" text-anchor="end">${v}</text>`; });
    days.forEach((d, i) => {
      let acc = 0; const x = L + i * bw + 1;
      [['1X', 'var(--ok)'], ['1.5X', '#f2a900'], ['2X', '#7a4fd1']].forEach(([k, c]) => { const v = perDay[d][k]; if (!v) return; bars += `<rect x="${x}" y="${ny(acc + v)}" width="${Math.max(1, bw - 2)}" height="${ny(acc) - ny(acc + v)}" rx="2" fill="${c}" data-day="${d}" data-tip="${esc(showDay(d) + ' · ' + hrs(perDay[d]['1X'] + perDay[d]['1.5X'] + perDay[d]['2X']) + ' h · ' + perDay[d].ids.size + ' ' + t('នាក់', 'people') + '\n' + k + ': ' + hrs(v) + ' h')}"></rect>`; acc += v; });
      if (i % Math.ceil(days.length / 7) === 0) bars += `<text x="${x + bw / 2}" y="${Ht - 6}" text-anchor="middle">${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}</text>`;
    });
    // donut
    const parts = [['1X', 'var(--ok)'], ['1.5X', '#f2a900'], ['2X', '#7a4fd1']]; let a0 = -Math.PI / 2, dn = '';
    const cx = 110, cy = 96, r0 = 66, pt = (a, rr) => (cx + rr * Math.cos(a)).toFixed(1) + ',' + (cy + rr * Math.sin(a)).toFixed(1);
    parts.forEach(([k, c]) => { const fr = H1 ? mh[k] / H1 : 0; if (fr <= 0) return; const a1 = a0 + Math.min(fr, .9999) * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0; dn += `<path d="M${pt(a0, r0)}A${r0},${r0} 0 ${big} 1 ${pt(a1, r0)}L${pt(a1, r0 - 26)}A${r0 - 26},${r0 - 26} 0 ${big} 0 ${pt(a0, r0 - 26)}Z" fill="${c}"/>`; a0 = a1; });
    // by section
    const bySec = {}; paid.forEach(r => { const k = r.sec || r.fn || r.dept; const o = bySec[k] || (bySec[k] = { k, h: 0, '1X': 0, '1.5X': 0, '2X': 0 }); o.h += r.hours; o[multOf(r)] += r.hours; });
    const secs = Object.values(bySec).sort((a, b) => b.h - a.h).slice(0, 8), smax = secs.length ? secs[0].h : 1;
    // top people
    const pp = {}; paid.forEach(r => { const o = pp[r.id] || (pp[r.id] = { id: r.id, name: r.name, sec: r.sec || r.fn || r.dept, h: 0, d: 0, n: 0 }); o.h += r.hours; if (r.delay !== '' && !isNaN(+r.delay)) { o.d += +r.delay; o.n++; } });
    const topP = Object.values(pp).sort((a, b) => b.h - a.h).slice(0, 10);
    // status
    const st = { Approved: 0, wait: 0, Rejected: 0, other: 0 }; list.forEach(r => { if (r.status === 'Approved') st.Approved++; else if (isWait(r)) st.wait++; else if (r.status === 'Rejected') st.Rejected++; else st.other++; });
    const stRows = [[t('អនុម័ត', 'Approved'), st.Approved, 'var(--ok)'], [t('កំពុងរង់ចាំ', 'Waiting / follow-up'), st.wait, '#f2a900'], [t('បដិសេធ', 'Rejected'), st.Rejected, 'var(--bad)'], [t('កត់ត្រា (ចាស់)', 'Recorded (old)'), st.other, 'var(--muted)']].filter(x => x[1]);
    const dec = list.filter(r => r.decided && r.record && r.decided > r.record).map(r => (r.decided - r.record) / 3600000).sort((a, b) => a - b);
    const median = dec.length ? dec[Math.floor(dec.length / 2)] : null;
    // late-recording buckets
    const bk = [[t('ក្នុង 1 ម៉ោង', '< 1 h'), 0], ['1–3 h', 0], ['3–12 h', 0], ['12–24 h', 0], ['> 24 h', 0]];
    withDelay.forEach(r => { const d = +r.delay; bk[d < 1 ? 0 : d < 3 ? 1 : d < 12 ? 2 : d < 24 ? 3 : 4][1]++; });
    const bmax = Math.max(1, ...bk.map(x => x[1])); let late = '';
    bk.forEach((x, i) => { const h = 132 * x[1] / bmax, bx = 6 + i * 58; late += `<rect x="${bx + 5}" y="${150 - h}" width="48" height="${h}" rx="4" fill="${i >= 3 ? 'var(--bad)' : 'var(--accent)'}"/><text x="${bx + 29}" y="${146 - h}" text-anchor="middle">${x[1]}</text><text x="${bx + 29}" y="172" text-anchor="middle">${esc(x[0])}</text>`; });
    // attention
    const att = [], dayTot = {};
    paid.forEach(r => { const k = r.id + '|' + r.date; (dayTot[k] = dayTot[k] || { r, h: 0 }).h += r.hours; });
    Object.values(dayTot).filter(x => x.h > 12).forEach(x => att.push([x.r.name + ' · ' + showDay(x.r.date), t('លើស 12 ម៉ោងក្នុងមួយថ្ងៃ', 'Over 12 h in one day'), x.h, 'bad', t('លើស 12 ម៉ោង', 'over 12 h')]));
    over48.forEach(r => att.push([r.name + ' · ' + showDay(r.date), t('រង់ចាំអ្នកអនុម័តលើស 48 ម៉ោង', 'Waiting over 48 h for the manager'), r.hours, 'warn', t('រង់ចាំ', 'waiting')]));
    lateRows.filter(r => +r.delay > 24).forEach(r => att.push([r.name + ' · ' + showDay(r.date), t('កត់ត្រាយឺត ' + Math.round(r.delay) + ' ម៉ោងក្រោយចេញ', 'Recorded ' + Math.round(r.delay) + ' h after check-out'), r.hours, 'warn', t('យឺត', 'late')]));
    // managers who record late
    const mg = {}; withDelay.forEach(r => { if (!r.approver) return; const o = mg[r.approver] || (mg[r.approver] = { n: 0, s: 0 }); o.n++; o.s += +r.delay; });
    const mgr = Object.keys(mg).filter(k => mg[k].n >= 3).map(k => [k, mg[k].s / mg[k].n]).sort((a, b) => b[1] - a[1]).slice(0, 6), mmax = mgr.length ? Math.max(1, mgr[0][1]) : 1;
    const dOpts = [['', t('ទាំងអស់', 'All')]];
    const depts = uniq(all, r => r.dept), fns = uniq(all, r => r.fn), secsAll = uniq(all, r => r.sec);
    const kpi = (lab, val, sub, cls) => `<div class="od-kpi${cls ? ' ' + cls : ''}"><span>${lab}</span><b>${val}</b>${sub || ''}</div>`;
    OTDX.close();
    // Admin: reject one request straight from the detail panel (Kim, 23 Dec 2026). Works for old paper rows too.
    const reject = !isAdmin() ? null : async (r, why) => {
      await api('otFix', { row: r.row, reqId: r.reqId, id: r.id, status: 'Rejected', hours: '', why });
      const raw = A.rows.find(x => x[A.cols.indexOf('row')] === r.row);
      if (raw) { raw[A.cols.indexOf('status')] = 'Rejected'; ROWS = null; set(CACHE, JSON.stringify(A)); }
      toast(t('បានបដិសេធ ✓', 'Rejected ✓'));
      renderDash();
      load();
    };
    OTDX.work({ list, paid, days, t, esc, hrs, showDay, multOf, minsOf, reject });
    const viewA = D.tab !== 'a' ? '' : `
      <div class="od-kpis">
        ${kpi(t('ម៉ោង OT', 'OT hours'), hrs(H1), delta(H1, P1, ' h', true))}
        ${kpi(t('អ្នកមាន OT', 'People with OT'), nP, `<i class="od-d flat">${list.length} ${t('សំណើ', 'requests')}</i>`)}
        ${kpi(t('មធ្យម/នាក់', 'Avg per person'), hrs(avg) + ' h', delta(avg, pavg, ' h', true))}
        ${kpi(t('យប់ + អាទិត្យ (2X)', 'Night + Sunday (2X)'), share2.toFixed(0) + '%', delta(share2, pshare2, '%', true))}
        ${kpi(t('រង់ចាំអ្នកអនុម័ត', 'Waiting for manager'), wait.length, `<i class="od-d ${over48.length ? 'bad' : 'flat'}">${over48.length} ${t('លើស 48 ម៉ោង', 'over 48 h')}</i>`, wait.length ? 'warn' : '')}
        ${kpi(t('កត់ត្រាយឺត (> 12 ម៉ោង)', 'Recorded late (> 12 h)'), lateRows.length, `<i class="od-d ${lateRows.length ? 'bad' : 'flat'}">${withDelay.length ? (lateRows.length / withDelay.length * 100).toFixed(1) + '%' : t('មិនទាន់មានទិន្នន័យ', 'no data yet')}</i>`)}
      </div>
      <div class="od-grid">
        <section class="card od-c8"><h2>${t('ម៉ោងតាមថ្ងៃ', 'Hours per day')}</h2><p class="hint">${t('តាមអត្រាបើកប្រាក់', 'Stacked by pay multiplier')}</p>
          <svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Hours per day">${bars}</svg>
          <div class="od-leg"><span><i style="background:var(--ok)"></i>1X</span><span><i style="background:#f2a900"></i>1.5X</span><span><i style="background:#7a4fd1"></i>2X</span></div></section>
        <section class="card od-c4"><h2>${t('ចែកអត្រា', 'Pay split')}</h2><p class="hint">${t('ម៉ោងដែលរាប់', 'Counted hours')}</p>
          <svg viewBox="0 0 220 190" role="img" aria-label="Pay split">${dn}<text x="110" y="100" text-anchor="middle" style="font:700 22px sans-serif;fill:var(--text)">${hrs(H1)}</text><text x="110" y="118" text-anchor="middle">${t('ម៉ោង', 'hours')}</text></svg>
          <div class="od-leg">${parts.map(([k, c]) => `<span><i style="background:${c}"></i>${k} ${H1 ? Math.round(mh[k] / H1 * 100) : 0}%</span>`).join('')}</div></section>
        <section class="card od-c6"><h2>${t('ម៉ោងតាមផ្នែក', 'Hours by section')}</h2>
          ${secs.length ? secs.map(x => `<button type="button" class="oa-hb" data-sec="${esc(x.k)}"><span>${esc(x.k)}</span><i style="width:${Math.max(2, Math.round(x.h / smax * 100))}%"></i><em>${hrs(x.h)}</em></button>`).join('') : `<p class="hint">${t('មិនមានទិន្នន័យ', 'No data')}</p>`}</section>
        <section class="card od-c6"><h2>${t('OT ច្រើនជាងគេ ១០នាក់', 'Top 10 people')}</h2><p class="hint">${t('ក្រហម = លើស 40 ម៉ោងក្នុងវដ្ត', 'Red = over 40 h in the cycle')}</p>
          <div class="od-tw"><table class="od-t dx-sort"><tr><th>${t('ឈ្មោះ', 'Name')}</th><th>${t('ផ្នែក', 'Section')}</th><th class="r">${t('ម៉ោង', 'Hours')}</th><th class="r">${t('យឺតមធ្យម', 'Avg delay')}</th></tr>
          ${topP.map(x => `<tr data-p="${esc(x.id)}"><td>${esc(x.name)}</td><td>${esc(x.sec)}</td><td class="r">${x.h > 40 ? `<span class="od-pill bad">${hrs(x.h)}</span>` : hrs(x.h)}</td><td class="r">${x.n ? hrs(x.d / x.n) + ' h' : '—'}</td></tr>`).join('') || `<tr><td colspan="4" class="hint">${t('មិនមានទិន្នន័យ', 'No data')}</td></tr>`}</table></div></section>
        <section class="card od-c4"><h2>${t('ស្ថានភាពអនុម័ត', 'Approval status')}</h2><p class="hint">${t('សំណើទាំងអស់ក្នុងវដ្ត', 'All requests this cycle')}: ${list.length}</p>
          ${stRows.map(x => `<div class="od-row"><span>${x[0]}</span><div class="od-track"><b style="width:${Math.round(x[1] / list.length * 100)}%;background:${x[2]}"></b></div><em>${x[1]}</em></div>`).join('') || `<p class="hint">${t('មិនមានទិន្នន័យ', 'No data')}</p>`}
          ${median != null ? `<p class="hint">${t('ពេលអនុម័តកណ្តាល', 'Median time to approve')}: <b>${hrs(median)} h</b></p>` : ''}</section>
        <section class="card od-c4"><h2>${t('កត់ត្រា OT ពេលណា?', 'When is OT recorded?')}</h2><p class="hint">${t('ម៉ោងពីចេញការងារដល់កត់ត្រា', 'Hours from check-out to recording')}</p>
          ${withDelay.length ? `<svg viewBox="0 0 300 180" role="img" aria-label="Recording delay">${late}</svg>` : `<p class="hint">${t('ត្រូវ re-paste OT.gs ហើយ run setup() ដើម្បីមានជួរ Record Delay (h)។', 'Needs the Record Delay (h) column: re-paste OT.gs and run setup().')}</p>`}</section>
        <section class="card od-c4"><h2>${t('អ្នកអនុម័តដែលកត់ត្រាយឺត', 'Managers who record late')}</h2><p class="hint">${t('ពេលយឺតមធ្យម (≥ 3 សំណើ)', 'Average delay (at least 3 requests)')}</p>
          ${mgr.map(x => `<div class="od-row"><span>${esc(x[0])}</span><div class="od-track"><b style="width:${Math.round(x[1] / mmax * 100)}%;background:${x[1] > 12 ? 'var(--bad)' : 'var(--accent)'}"></b></div><em>${hrs(x[1])} h</em></div>`).join('') || `<p class="hint">${t('មិនមានទិន្នន័យ', 'No data')}</p>`}</section>
        <section class="card od-c12"><h2>${t('ត្រូវយកចិត្តទុកដាក់', 'Needs attention')}</h2>
          <div class="od-tw"><table class="od-t dx-sort"><tr><th>${t('អ្នកណា', 'Who')}</th><th>${t('បញ្ហា', 'Issue')}</th><th class="r">${t('ម៉ោង', 'Hours')}</th><th></th></tr>
          ${att.slice(0, 15).map(x => `<tr><td>${esc(x[0])}</td><td>${esc(x[1])}</td><td class="r">${hrs(x[2])}</td><td><span class="od-pill ${x[3]}">${esc(x[4])}</span></td></tr>`).join('') || `<tr><td colspan="4" class="hint">✅ ${t('គ្មានបញ្ហា', 'Nothing to check')}</td></tr>`}</table></div>
          ${att.length > 15 ? `<p class="hint">+${att.length - 15} ${t('ទៀតក្នុង Report', 'more in the Report')}</p>` : ''}</section>
      </div>`;
    show(`<div class="dx-root">${top('📊 ' + t('ផ្ទាំង OT', 'OT Dashboard'), 'oaBack')}
      <div class="od-filters">
        ${sel('odCyc', t('វដ្ត', 'Cycle'), cyc.slice().reverse().map(c => [c.key, c.name + ' (' + showDay(c.start).replace(/ \d{4}$/, '') + ' – ' + showDay(c.end).replace(/ \d{4}$/, '') + ')']), cur.key)}
        ${sel('odDept', t('នាយកដ្ឋាន', 'Department'), dOpts.concat(depts.map(x => [x, x])), D.dept)}
        ${sel('odFn', t('មុខងារ', 'Function'), dOpts.concat(fns.map(x => [x, x])), D.fn)}
        ${sel('odSec', t('ផ្នែក', 'Section'), dOpts.concat(secsAll.map(x => [x, x])), D.sec)}
      </div>
      ${OTDX.alerts()}
      <div class="dx-tabs">${[['a', t('ការព្រមាន', 'Alerts first')], ['b', t('មនុស្ស និងហានិភ័យ', 'People & risk')], ['c', t('វិភាគ', 'Analysis')]].map(x => `<button type="button" data-tab="${x[0]}"${D.tab === x[0] ? ' class="on"' : ''}>${x[1]}</button>`).join('')}</div>
      ${D.tab === 'b' ? OTDX.viewB() : D.tab === 'c' ? OTDX.viewC() : viewA}
    </div>`, renderDash, 'dash');
    wire();
    const re = (k, id) => { $(id).onchange = e => { D[k] = e.target.value; renderDash(); }; };
    re('cycle', '#odCyc'); re('dept', '#odDept'); re('fn', '#odFn'); re('sec', '#odSec');
    $$('[data-tab]').forEach(b => b.onclick = () => { D.tab = b.dataset.tab; renderDash(); });
  }
  function wire() {
    if ($('#oaBack')) $('#oaBack').onclick = () => H.back();
    if ($('#oaRef')) $('#oaRef').onclick = () => { loadErr = ''; busyBtn($('#oaRef'), true); (scr === 'setting' ? loadSettings() : load()); };
  }

  // ---------- 📑 Report ----------
  const R = { from: '', to: '', dept: '', fn: '', sec: '', status: '', appr: '', q: '', tab: 'req' };
  (function () { const [f, to] = periodRange('month'); R.from = f; R.to = to; })();
  const STATUSES = [['', 'ទាំងអស់', 'All'], ['wait', 'កំពុងរង់ចាំ', 'Waiting'], ['late', 'រង់ចាំលើស 24 ម៉ោង', 'Waiting over 24 h'], ['Approved', 'អនុម័ត', 'Approved'], ['Rejected', 'បដិសេធ', 'Rejected'], ['Recorded', 'កត់ត្រា (ចាស់)', 'Recorded (old)']];
  function filtered() {
    const q = R.q.trim().toLowerCase();
    return rows().filter(r => (!R.from || r.date >= R.from) && (!R.to || r.date <= R.to) && (!R.dept || r.dept === R.dept) && (!R.appr || r.approver === R.appr)
      && (!R.fn || r.fn === R.fn) && (!R.sec || r.sec === R.sec)
      && (!R.status || (R.status === 'wait' ? isWait(r) : R.status === 'late' ? overdue(r) : r.status === R.status))
      && (!q || (r.id + ' ' + r.name + ' ' + r.kh + ' ' + r.reqId).toLowerCase().indexOf(q) >= 0))
      .sort((a, b) => (b.date.localeCompare(a.date)) || (b.record - a.record));
  }
  // Each tab as [headers, rows, number columns, total row]; the same arrays feed the screen and Excel.
  function table(list) {
    if (R.tab === 'person' || R.tab === 'pay') {
      const o = {};
      list.forEach(r => {
        const p = o[r.id] || (o[r.id] = { id: r.id, name: r.name, dept: r.dept, n: 0, h: 0, ok: 0, wait: 0, ph: 0, sun: 0, day: 0, night: 0 });
        p.n++; p.h += r.hours;
        if (counts(r)) { p.ok += r.hours; p[otType(r)] += r.hours; }
        if (isWait(r)) p.wait++;
      });
      const ps = Object.values(o).sort((a, b) => b.h - a.h);
      if (R.tab === 'person') {
        const tot = ps.reduce((s, p) => [s[0] + p.n, s[1] + p.h, s[2] + p.ok, s[3] + p.wait], [0, 0, 0, 0]);
        return [[t('លេខកាត', 'ID'), t('ឈ្មោះ', 'Name'), t('ផ្នែក', 'Dept'), t('សំណើ', 'Requests'), t('ម៉ោងសរុប', 'Total h'), t('ម៉ោងអនុម័ត', 'Approved h'), t('រង់ចាំ', 'Waiting')],
          ps.map(p => [p.id, p.name, p.dept, p.n, hrs(p.h), hrs(p.ok), p.wait]), [3, 4, 5, 6],
          [t('សរុប', 'Total') + ' (' + ps.length + ')', '', '', tot[0], hrs(tot[1]), hrs(tot[2]), tot[3]]];
      }
      const rate = k => { const x = (A && A.rates || []).find(r => r.type.toLowerCase().indexOf(k) === 0); const m = x && /\(([^)]+)\)/.exec(x.rate); return m ? ' ' + m[1] : ''; };
      const pay = ps.filter(p => p.ok > 0);
      const tot = pay.reduce((s, p) => [s[0] + p.ph, s[1] + p.sun, s[2] + p.day, s[3] + p.night, s[4] + p.ok], [0, 0, 0, 0, 0]);
      return [[t('លេខកាត', 'ID'), t('ឈ្មោះ', 'Name'), t('ផ្នែក', 'Dept'), t('ថ្ងៃបុណ្យ', 'Holiday') + rate('ph'), t('ថ្ងៃអាទិត្យ', 'Sunday') + rate('weekend'), t('ថ្ងៃធម្មតា', 'Weekday') + rate('weekday (day'), t('យប់', 'Night') + rate('weekday (night'), t('សរុប', 'Total')],
        pay.map(p => [p.id, p.name, p.dept, hrs(p.ph), hrs(p.sun), hrs(p.day), hrs(p.night), hrs(p.ok)]), [3, 4, 5, 6, 7],
        [t('សរុប', 'Total') + ' (' + pay.length + ')', '', '', hrs(tot[0]), hrs(tot[1]), hrs(tot[2]), hrs(tot[3]), hrs(tot[4])]];
    }
    if (R.tab === 'dept') {
      const o = {};
      list.forEach(r => { const d = o[r.dept] || (o[r.dept] = { dept: r.dept, staff: {}, n: 0, h: 0, ok: 0 }); d.staff[r.id] = 1; d.n++; d.h += r.hours; if (counts(r)) d.ok += r.hours; });
      const ds = Object.values(o).sort((a, b) => b.h - a.h);
      const tot = ds.reduce((s, d) => [s[0] + Object.keys(d.staff).length, s[1] + d.n, s[2] + d.h, s[3] + d.ok], [0, 0, 0, 0]);
      return [[t('ផ្នែក', 'Department'), t('បុគ្គលិក', 'Staff'), t('សំណើ', 'Requests'), t('ម៉ោងសរុប', 'Total h'), t('ម៉ោងអនុម័ត', 'Approved h'), t('មធ្យម/សំណើ', 'Avg h / request')],
        ds.map(d => [d.dept, Object.keys(d.staff).length, d.n, hrs(d.h), hrs(d.ok), hrs(d.n ? d.h / d.n : 0)]), [1, 2, 3, 4, 5],
        [t('សរុប', 'Total'), tot[0], tot[1], hrs(tot[2]), hrs(tot[3]), hrs(tot[1] ? tot[2] / tot[1] : 0)]];
    }
    const tot = list.reduce((s, r) => s + r.hours, 0);
    return [[t('ថ្ងៃ', 'Date'), t('លេខកាត', 'ID'), t('ឈ្មោះ', 'Name'), t('ផ្នែក', 'Dept'), t('ចាប់ពី', 'From'), t('ដល់', 'To'), t('ម៉ោង', 'OT hr'), t('មូលហេតុ', 'Reason'), t('ស្ថានភាព', 'Status'), t('អ្នកអនុម័ត', 'Approver'), t('ស្កេនម្រាមដៃចេញ', 'Fingerprint out'), t('ស្កេនចូលចុងក្រោយ', 'Last 1st scale-in'), t('ស្លាកលេខ', 'Plate'), t('លេខសំបុត្រ', 'Ticket no.'), t('ស្កេនចូល vs OT ដល់', 'Scale-in vs OT end'), t('ជំហានដឹកជញ្ជូនចុងក្រោយ', 'Last delivery step'), t('លេខសំណើ', 'Request ID')],
      list.map(r => [dmy(r.date), r.id, r.name, r.dept, r.from, r.to, hrs(r.hours), r.reason, r.status, r.approver, r.fp, r.scTime, r.scPlate, r.ticket, r.scCmp, r.step ? r.step + ' ' + stepAt(r.stepMs) : '', r.reqId]), [6],
      [t('សរុប', 'Total') + ' (' + list.length + ')', '', '', '', '', '', hrs(tot), '', '', '', '', '', '', '', '', '', '']];
  }
  function renderReport() {
    if (!signedIn()) return needSignIn(renderReport);
    if (!A) { show(top('📑 ' + t('របាយការណ៍', 'Report'), 'oaBack') + (loadErr ? '' : spin), renderReport, 'report'); wire(); if (!loadErr) load(); return; }
    const all = rows();
    const uniq = a => a.filter((x, i) => x && a.indexOf(x) === i).sort((a2, b) => a2.localeCompare(b));
    const depts = uniq(all.map(r => r.dept)), apprs = uniq(all.map(r => r.approver));
    const fns = uniq(all.map(r => r.fn)), secs = uniq(all.map(r => r.sec));
    const opt = (v, label, on) => `<option value="${esc(v)}"${v === on ? ' selected' : ''}>${esc(label)}</option>`;
    const list = filtered();
    let [head, body, nums, foot] = table(list);
    const fullHead = head;
    let ix = head.map((_, i) => i);
    if (R.tab === 'req') {
      ix = visCols(head.length);
      body = body.map(r => ix.map(i => r[i]));
      nums = nums.map(n => ix.indexOf(n)).filter(n => n >= 0);
      foot = ix.map(i => foot[i]);
      head = ix.map(i => head[i]);
    }
    const MAX = 500, shown = body.slice(0, MAX);
    const cell = (v, i, tag) => `<${tag}${nums.indexOf(i) >= 0 ? ' class="n"' : ''}>${ix[i] === 8 && R.tab === 'req' && tag === 'td' ? chip(v) : ix[i] === 14 && R.tab === 'req' && tag === 'td' && /^Over/.test(v) ? `<b style="color:#b3261e">${esc(v)}</b>` : ix[i] === 14 && R.tab === 'req' && tag === 'td' && /^OK/.test(v) ? `<span style="color:#14612f">${esc(v)}</span>` : esc(v)}</${tag}>`;
    const fb = window.FB;
    show(`${backBtn('oaBack')}
      <div class="fb-wrap">
        ${fb.head('otr', '📑 ' + t('របាយការណ៍ OT', 'OT report'),
          `${R.tab === 'req' ? '<button type="button" class="fb-btn" id="oaCols">☰ ' + t('ជួរឈរ', 'Columns') + '</button>' : ''}<button type="button" class="fb-btn" id="oaXl">${fb.xl} Excel</button><button type="button" class="fb-btn" id="oaPrint">🖨 PDF</button><button type="button" class="fb-btn" id="oaRef">${loading ? '<span class="sp"></span>' : '↻'}</button>`,
          () => { Object.assign(R, { from: '', to: '', dept: '', fn: '', sec: '', status: '', appr: '', q: '' }); renderReport(); })}
        ${fb.panel('otr', fb.range('rFrom', 'rTo', R.from, R.to)
          + fb.field(t('ផ្នែក', 'Department'), `<select id="rDept">${opt('', t('ទាំងអស់', 'All'), R.dept)}${depts.map(d => opt(d, d, R.dept)).join('')}</select>`)
          + fb.field(t('មុខងារ', 'Function'), `<select id="rFn">${opt('', t('ទាំងអស់', 'All'), R.fn)}${fns.map(d => opt(d, d, R.fn)).join('')}</select>`)
          + fb.field(t('ផ្នែករង', 'Section'), `<select id="rSec">${opt('', t('ទាំងអស់', 'All'), R.sec)}${secs.map(d => opt(d, d, R.sec)).join('')}</select>`)
          + fb.field(t('ស្ថានភាព', 'Status'), `<select id="rStatus">${STATUSES.map(s => opt(s[0], t(s[1], s[2]), R.status)).join('')}</select>`)
          + fb.field(t('អ្នកអនុម័ត', 'Approver'), `<select id="rAppr">${opt('', t('ទាំងអស់', 'All'), R.appr)}${apprs.map(d => opt(d, d, R.appr)).join('')}</select>`)
          + fb.search('rQ', t('លេខកាត ឈ្មោះ ឬលេខសំណើ', 'ID, name or request ID'), R.q))}
      </div>
      ${loadErr ? `<div class="alert bad oa-noprint">${esc(loadErr)}</div>` : ''}
      <div class="fb-wrap oa-bar oa-noprint">${fb.seg([['req', t('សំណើ', 'Requests')], ['person', t('តាមបុគ្គលិក', 'Per person')], ['dept', t('តាមផ្នែក', 'Per dept')], ['pay', t('បើកប្រាក់', 'Payroll')]], R.tab, 'oatab')}</div>
      <p class="oa-print-only"><b>${t('របាយការណ៍ OT', 'OT report')}</b> · ${esc(R.from ? dmy(R.from) : '…')} – ${esc(R.to ? dmy(R.to) : '…')}${R.dept ? ' · ' + esc(R.dept) : ''}</p>
      ${R.tab === 'pay' ? `<p class="hint oa-noprint">${t('រាប់តែម៉ោងដែលបានអនុម័ត (និងជួរចាស់ដែលគ្មានស្ថានភាព)។ យប់ = វេនទី 3 ឬចាប់ផ្តើមពីម៉ោង 10 យប់ ដល់មុនម៉ោង 5 ព្រឹក។', 'Counts approved hours only (and old rows with no status). Night = shift 3, or a start from 10 PM to before 5 AM.')}</p>` : ''}
      ${R.tab === 'req' ? `<p class="hint oa-noprint">${t('ចុចលើជួរ ដើម្បីកែស្ថានភាព ឬម៉ោង។', 'Tap a row to fix its status or hours.')}</p>` : ''}
      <div class="oa-tw"><table class="oa-t">
        <thead><tr>${head.map((h, i) => cell(h, i, 'th')).join('')}</tr></thead>
        <tbody>${shown.length ? shown.map((r, k) => `<tr${R.tab === 'req' ? ` class="click" data-k="${k}"` : ''}>${r.map((v, i) => cell(v, i, 'td')).join('')}</tr>`).join('')
          : `<tr><td colspan="${head.length}" class="center">${t('មិនមានទិន្នន័យ', 'No data')}</td></tr>`}</tbody>
        ${body.length ? `<tfoot><tr>${foot.map((v, i) => `<td${nums.indexOf(i) >= 0 ? ' class="n"' : ''}>${esc(v)}</td>`).join('')}</tr></tfoot>` : ''}
      </table></div>
      ${body.length > MAX ? `<p class="hint">${t('បង្ហាញ ' + MAX + ' ជួរដំបូង។ Excel មានទាំងអស់ ' + body.length + ' ជួរ។', 'Showing the first ' + MAX + ' rows. Excel has all ' + body.length + '.')}</p>` : ''}`, renderReport, 'report');
    wire();
    const re = () => { R.from = $('#rFrom').value; R.to = $('#rTo').value; R.dept = $('#rDept').value; R.fn = $('#rFn').value; R.sec = $('#rSec').value; R.status = $('#rStatus').value; R.appr = $('#rAppr').value; renderReport(); };
    ['#rFrom', '#rTo', '#rDept', '#rFn', '#rSec', '#rStatus', '#rAppr'].forEach(s => { $(s).onchange = re; });
    let qt = 0;
    $('#rQ').oninput = () => { clearTimeout(qt); qt = setTimeout(() => { R.q = $('#rQ').value; renderReport(); const q = $('#rQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 300); };
    $$('[data-oatab]').forEach(b => b.onclick = () => { R.tab = b.dataset.oatab; renderReport(); });
    $$('tr[data-k]').forEach(tr => tr.onclick = () => { FIXBACK = null; renderFix(list[+tr.dataset.k]); });
    if ($('#oaCols')) $('#oaCols').onclick = () => openCols(fullHead, renderReport);
    $('#oaXl').onclick = () => excel(head, body, foot);
    $('#oaPrint').onclick = () => window.print();
  }
  function needXlsx() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = '../vendor/xlsx.mini.min.js'; s.onload = ok; s.onerror = () => no(new Error('Excel tool did not load.')); document.head.appendChild(s); });
  }
  async function excel(head, body, foot) {
    try {
      await needXlsx();
      const num = v => (typeof v === 'string' && /^-?[\d,]*\.?\d+$/.test(v) ? +v.replace(/,/g, '') : v);
      const ws = XLSX.utils.aoa_to_sheet([head].concat(body.map(r => r.map(num)), [foot.map(num)]));
      ws['!cols'] = head.map(h => ({ wch: Math.max(10, String(h).length + 2) }));
      const wb = XLSX.utils.book_new();
      const name = { req: 'Requests', person: 'Per person', dept: 'Per dept', pay: 'Payroll' }[R.tab];
      XLSX.utils.book_append_sheet(wb, ws, name);
      XLSX.writeFile(wb, 'OT ' + name + ' ' + (R.from || 'all') + ' to ' + (R.to || todayYmd()) + '.xlsx');
    } catch (e) { toast(e.message); }
  }

  // Admin fix of one request: status and/or hours, with a reason (logged; the old values go in Note).
  let FIXBACK = null;   // set when opened from OT check (month.js): where Back / Save return to
  function renderFix(r) {
    if (!r) return;
    const st = ['Pending', 'Approved', 'Rejected', 'Requires Follow-up'];
    const canFix = !!r.reqId && isAdmin();
    show(`${backBtn('oaBack')}
      <section class="card">
        <h2>✏️ ${t('កែសំណើ OT', 'Fix OT request')}</h2>
        <div class="tm-kv">
          <span>${t('លេខសំណើ', 'Request ID')}</span>${r.day && r.day.length > 1 ? `<select class="in" id="fPick" style="max-width:220px;justify-self:end">${r.day.map(d => `<option value="${esc(d.reqId)}"${d.reqId === r.reqId ? ' selected' : ''}>${esc(d.reqId)} · ${esc(d.from)}–${esc(d.to)} · ${esc(d.status)}</option>`).join('')}</select>` : `<b>${esc(r.reqId || '—')}</b>`}
          <span>${t('បុគ្គលិក', 'Employee')}</span><b>${esc(r.id)} ${esc(r.name)}</b>
          <span>${t('ថ្ងៃ', 'Date')}</span><b>${esc(showDay(r.date))} · ${esc(r.from)} – ${esc(r.to)}</b>
          <span>${t('ផ្នែក', 'Dept')}</span><b>${esc(r.dept)}</b>
          <span>${t('មូលហេតុ', 'Reason')}</span><b>${esc(r.reason)}</b>
          <span>${t('ស្ថានភាព', 'Status')}</span><b>${chip(r.status)}</b>
          <span>${t('អ្នកអនុម័ត', 'Approver')}</span><b>${esc(r.approver || '—')}</b>
          ${r.rej ? `<span>${t('មូលហេតុបដិសេធ', 'Rejection reason')}</span><b>${esc(r.rej)}</b>` : ''}
        </div>
      </section>
      ${canFix ? `<section class="card">
        <div class="row2">
          <div class="field"><label class="f" for="fSt">${t('ស្ថានភាព', 'Status')}</label><select class="in" id="fSt">${st.map(s => `<option value="${s}"${s === r.status ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
          <div class="field"><label class="f" for="fH">${t('ម៉ោង OT', 'OT hours')}</label><input class="in" id="fH" type="number" step="0.25" min="0.25" max="24" inputmode="decimal" value="${esc(r.hours)}"></div>
        </div>
        <div class="field"><label class="f" for="fWhy">${t('មូលហេតុនៃការកែ', 'Reason for the change')} <span class="req">*</span></label><textarea class="in" id="fWhy" data-need placeholder="${t('ឧ. អ្នកអនុម័តបានយល់ព្រមតាមទូរស័ព្ទ', 'e.g. Manager approved by phone')}"></textarea></div>
        <p class="hint">${t('ការកែត្រូវបានកត់ត្រាក្នុង Note និង OT Log។ មិនផ្ញើ Telegram ទេ។', 'The change is written in Note and OT Log. No Telegram message is sent.')}</p>
        <div id="fErr" class="msg-err"></div>
        <button type="button" class="btn ok big" id="fSave">${t('រក្សាទុក', 'Save')}</button>
      </section>` : `<div class="alert warn">${t('ជួរចាស់នេះគ្មានលេខសំណើ ដូច្នេះកែក្នុង Sheet ផ្ទាល់។', 'This old row has no Request ID, so fix it in the sheet itself.')}</div>`}`, () => renderFix(r), 'fix');
    $('#oaBack').onclick = () => (FIXBACK ? FIXBACK() : renderReport());
    const pk = $('#fPick');
    if (pk) pk.onchange = () => { const d = r.day.find(z => z.reqId === pk.value); if (d) renderFix(Object.assign({}, r, d, { row: d.row || r.row })); };
    const why = $('#fWhy');
    if (why) { const mark = () => why.classList.toggle('need', !why.value.trim()); why.oninput = mark; mark(); }
    if (!$('#fSave')) return;
    $('#fSave').onclick = async () => {
      const status = $('#fSt').value, hours = $('#fH').value, w = why.value.trim();
      if (w.length < 3) { $('#fErr').textContent = t('សូមសរសេរមូលហេតុនៃការកែ។', 'Please type the reason for the change.'); return; }
      busyBtn($('#fSave'), true);
      try {
        await api('otFix', { row: r.row, reqId: r.reqId, id: r.id, status, hours: +hours === r.hours ? '' : hours, why: w });
        const raw = A && A.rows && A.rows.find(x => x[0] === r.row);
        if (raw) { raw[A.cols.indexOf('status')] = status; raw[A.cols.indexOf('hours')] = +hours; ROWS = null; set(CACHE, JSON.stringify(A)); }
        toast(t('បានរក្សាទុក ✓', 'Saved ✓'));
        if (FIXBACK) { FIXBACK(); return; }
        renderReport();
        load();
      } catch (e) { $('#fErr').textContent = e.message; busyBtn($('#fSave'), false); }
    };
  }

  // ---------- ⚙️ Setting ----------
  const ST = { tab: 'rules', edit: null, confirm: '', upload: null };
  const RULES = [
    ['DATE_TIME_MODE', 'ថ្ងៃ និងម៉ោង', 'Date & time', 'Auto = ថ្ងៃនេះ ម៉ោងចាប់ពីចប់វេន · Manual = បុគ្គលិកវាយខ្លួនឯង', 'Auto = today, start at shift end · Manual = staff type them', 'mode'],
    ['MAX_HOURS_PER_REQUEST', 'ម៉ោងច្រើនបំផុតក្នុងមួយសំណើ', 'Max hours per request', 'ទទេ = គ្មានកំណត់', 'Blank = no limit', 'num'],
    ['MAX_DAYS_IN_PAST', 'ថ្ងៃថយក្រោយបាន', 'Days back allowed', '0 = ថ្ងៃនេះប៉ុណ្ណោះ', '0 = today only', 'num'],
    ['MAX_DAYS_IN_FUTURE', 'ថ្ងៃទៅមុខបាន', 'Days ahead allowed', 'ទទេ = គ្មានកំណត់', 'Blank = no limit', 'num'],
    ['ALLOW_OVERNIGHT', 'OT ឆ្លងយប់', 'Overnight OT', 'ម៉ោងចប់មុនម៉ោងចាប់ផ្តើម = ព្រឹកបន្ទាប់', 'End before start = next morning', 'yes'],
    ['SITE_LATLONG', 'ទីតាំង GPS ឃ្លាំង', 'Site GPS', 'ឧ. 11.5564, 104.9282 · ទទេ = មិនពិនិត្យ', 'e.g. 11.5564, 104.9282 · blank = no check', 'text'],
    ['SITE_RADIUS_M', 'ចម្ងាយពីឃ្លាំង (ម៉ែត្រ)', 'Distance from site (m)', 'ទូរស័ព្ទត្រូវនៅក្នុងចម្ងាយនេះ', 'The phone must be within this distance', 'num'],
    ['UNPLANNED_OT', 'បុគ្គលិកក្រៅផែនការ OT', 'Staff not in the OT plan', 'Allow = ស្នើបាន · Tag = ស្នើបាន ដាក់ស្លាក Unplanned · Block = មិនឲ្យស្នើ', 'Allow = can request · Tag = can request, marked Unplanned · Block = cannot request', 'plan'],
    ['PLAN_TOL_MIN', 'នាទីអត់ឱនពីផែនការ', 'Plan tolerance (minutes)', 'ខុសគ្នាមិនលើសនេះ ចាត់ជាត្រូវ · ទទេ = 15', 'Difference up to this still matches · blank = 15', 'num'],
    ['REMIND_AFTER_H', 'រំលឹកអ្នកអនុម័តក្រោយ (ម៉ោង)', 'Remind approver after (h)', 'Telegram រំលឹកម្តង បើនៅរង់ចាំ · ទទេ = បិទ', 'One Telegram reminder if still waiting · blank = off', 'num'],
  ];
  function renderSetting() {
    if (!signedIn()) return needSignIn(renderSetting);
    const tabs = [['rules', t('ច្បាប់', 'Rules')], ['reasons', t('មូលហេតុ', 'Reasons')], ['depts', t('ផ្នែក & QR', 'Depts & QR')], ['appr', t('អ្នកអនុម័ត', 'Approvers')], ['hol', t('ថ្ងៃឈប់', 'Holidays')], ['shifts', t('វេន', 'Shifts')], ['log', t('ប្រវត្តិ', 'History')]];
    const body = !S ? (loadErr ? '' : spin) : ({ rules: setRules, reasons: setReasons, depts: setDepts, appr: setAppr, hol: setHol, shifts: setShifts, log: setLog }[ST.tab])();
    show(`${top('⚙️ ' + t('ការកំណត់', 'Setting'), 'oaBack')}
      <div class="fb-wrap oa-bar oa-scroll">${FB.seg(tabs, ST.tab, 'oaset', true)}</div>
      ${body}
      <p class="hint">${t('ការផ្លាស់ប្តូរបង្ហាញលើទម្រង់ស្នើសុំក្នុងរយៈពេល 2 នាទី។', 'Changes reach the request form within 2 minutes.')}</p>`, renderSetting, 'setting');
    wire();
    $$('[data-oaset]').forEach(b => b.onclick = () => { ST.tab = b.dataset.oaset; ST.edit = null; ST.confirm = ''; ST.upload = null; renderSetting(); });
    if (S) ({ rules: wireRules, reasons: wireReasons, depts: wireDepts, appr: wireAppr, hol: wireHol, shifts: wireShifts, log: () => {} }[ST.tab])();
    if (!ST.loaded) { ST.loaded = true; loadSettings(); }
  }
  async function save(btn, payload, okMsg) {
    busyBtn(btn, true);
    try {
      const d = await api('otSettingsSave', payload);
      S = d; set(SCACHE, JSON.stringify(d));
      ST.edit = null; ST.confirm = ''; ST.upload = null;
      toast(d.saved ? (okMsg || t('បានរក្សាទុក ✓', 'Saved ✓')) : t('មិនមានអ្វីផ្លាស់ប្តូរ', 'Nothing changed'));
      renderSetting();
      return true;
    } catch (e) { toast(e.message); busyBtn(btn, false); return false; }
  }
  const li = (main, side) => `<div class="oa-li"><span class="grow">${main}</span>${side || ''}</div>`;

  function setRules() {
    const v = S.rules || {};
    const input = r => {
      const val = v[r[0]] == null ? '' : v[r[0]];
      if (r[5] === 'mode') return `<select class="in" data-rule="${r[0]}">${['Auto', 'Manual'].map(o => `<option${/^manual/i.test(val) === (o === 'Manual') ? ' selected' : ''}>${o}</option>`).join('')}</select>`;
      if (r[5] === 'plan') return `<select class="in" data-rule="${r[0]}">${[['Allow', t('Allow · អនុញ្ញាត', 'Allow')], ['Tag', t('Tag · ដាក់ស្លាក Unplanned', 'Tag as Unplanned')], ['Block', t('Block · មិនអនុញ្ញាត', 'Block')]].map(o => `<option value="${o[0]}"${(String(val || 'Allow').toLowerCase() === o[0].toLowerCase()) ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>`;
      if (r[5] === 'days') {
        const on = String(val || 'Mon,Tue,Wed,Thu,Fri,Sat').split(/[,\s]+/).map(x => x.slice(0, 3).toLowerCase());
        return `<div class="oa-days" data-rule="${r[0]}">${[['Mon', 'ច័ន្ទ'], ['Tue', 'អង្គារ'], ['Wed', 'ពុធ'], ['Thu', 'ព្រហ'], ['Fri', 'សុក្រ'], ['Sat', 'សៅរ៍'], ['Sun', 'អាទិត្យ']].map(d => `<label class="oa-day"><input type="checkbox" value="${d[0]}"${on.indexOf(d[0].toLowerCase()) >= 0 ? ' checked' : ''}><span>${t(d[1], d[0])}</span></label>`).join('')}</div>`;
      }
      if (r[5] === 'yes') return `<select class="in" data-rule="${r[0]}">${['Yes', 'No'].map(o => `<option${/^(no|n|false|0)$/i.test(val) === (o === 'No') ? ' selected' : ''}>${o}</option>`).join('')}</select>`;
      return `<input class="in" data-rule="${r[0]}" ${r[5] === 'num' ? 'type="number" min="0" step="any" inputmode="decimal"' : 'type="text"'} value="${esc(val)}">`;
    };
    return `<section class="card">${RULES.map(r => `<div class="oa-rule"><label>${t(r[1], r[2])}<small>${t(r[3], r[4])}</small></label>${input(r)}</div>`).join('')}
      <button type="button" class="btn ok big" id="rSave" style="margin-top:12px">${t('រក្សាទុក', 'Save')}</button></section>`;
  }
  function wireRules() {
    $('#rSave').onclick = () => { const values = {}; $$('[data-rule]').forEach(el => { values[el.dataset.rule] = el.classList.contains('oa-days') ? Array.from(el.querySelectorAll('input:checked')).map(x => x.value).join(',') : el.value.trim(); }); save($('#rSave'), { kind: 'rules', values }); };
  }

  function setReasons() {
    const list = S.reasons || [];
    return `<section class="card">
      <div class="idrow"><input class="in" id="rsNew" placeholder="${t('មូលហេតុថ្មី', 'New reason')}" maxlength="200"><button type="button" class="btn ok" id="rsAdd">＋ ${t('បន្ថែម', 'Add')}</button></div>
      <div style="margin-top:10px">${list.map((x, i) => ST.edit === 'r' + i
        ? li(`<input class="in" id="rsEd" value="${esc(x)}" maxlength="200">`, `<button type="button" class="btn sm ok" id="rsOk" data-i="${i}">${t('រក្សាទុក', 'Save')}</button><button type="button" class="btn sm" id="rsNo">✕</button>`)
        : li(esc(x), `<button type="button" class="btn sm" data-ren="${i}" title="${t('កែ', 'Rename')}">✏️</button><button type="button" class="btn sm${ST.confirm === 'r' + i ? ' tm-bad' : ''}" data-del="${i}">${ST.confirm === 'r' + i ? t('លុប?', 'Remove?') : '🗑'}</button>`)).join('')
        || `<p class="hint">${t('មិនទាន់មានមូលហេតុ', 'No reasons yet')}</p>`}</div></section>`;
  }
  function wireReasons() {
    const list = S.reasons || [];
    $('#rsAdd').onclick = () => { const v = $('#rsNew').value.trim(); if (v) save($('#rsAdd'), { kind: 'reason', op: 'add', to: v }); };
    $('#rsNew').onkeydown = e => { if (e.key === 'Enter') $('#rsAdd').click(); };
    $$('[data-ren]').forEach(b => b.onclick = () => { ST.edit = 'r' + b.dataset.ren; ST.confirm = ''; renderSetting(); const e = $('#rsEd'); if (e) e.focus(); });
    $$('[data-del]').forEach(b => b.onclick = () => {
      const k = 'r' + b.dataset.del;
      if (ST.confirm !== k) { ST.confirm = k; renderSetting(); return; }
      save(b, { kind: 'reason', op: 'remove', from: list[+b.dataset.del] });
    });
    if ($('#rsOk')) $('#rsOk').onclick = () => save($('#rsOk'), { kind: 'reason', op: 'rename', from: list[+$('#rsOk').dataset.i], to: $('#rsEd').value.trim() });
    if ($('#rsNo')) $('#rsNo').onclick = () => { ST.edit = null; renderSetting(); };
  }

  function setDepts() {
    const list = S.depts || [];
    return `<section class="card">
      <div class="row2"><input class="in" id="dName" placeholder="${t('ឈ្មោះផ្នែក', 'Department name')}"><input class="in" id="dFn" placeholder="${t('មុខងារ (មិនបាច់ក៏បាន)', 'Function (optional)')}"></div>
      <button type="button" class="btn ok" id="dAdd" style="margin-top:10px;width:100%">＋ ${t('បន្ថែមផ្នែក និងបង្កើត QR', 'Add department and make its QR')}</button>
      <div style="margin-top:10px">${list.map((d, i) => li(`<b>${esc(d.name)}</b><small>${esc(d.id)}${d.fn ? ' · ' + esc(d.fn) : ''}</small>`,
        `${d.print ? `<a class="btn sm" href="${esc(d.print)}" target="_blank" rel="noopener">🖨 QR</a>` : ''}<button type="button" class="btn sm oa-tog${d.active ? ' on' : ''}" data-act="${i}">${d.active ? t('បើក', 'On') : t('បិទ', 'Off')}</button>`)).join('')}</div>
      <p class="hint">${t('បិទ = QR របស់ផ្នែកនោះលែងប្រើបាន។', 'Off = that department QR stops working.')}</p></section>`;
  }
  function wireDepts() {
    const list = S.depts || [];
    $('#dAdd').onclick = () => { const name = $('#dName').value.trim(); if (!name) { $('#dName').classList.add('need'); return; } save($('#dAdd'), { kind: 'dept', op: 'add', name, fn: $('#dFn').value.trim() }); };
    $$('[data-act]').forEach(b => b.onclick = () => { const d = list[+b.dataset.act]; save(b, { kind: 'dept', op: 'active', row: d.row, name: d.name, on: !d.active }); });
  }

  function setAppr() {
    const list = S.approvers || [], off = list.filter(a => !a.linked);
    return `<div class="oa-kpis oa-k2">
        <div class="oa-kpi"><span>${t('ភ្ជាប់ Telegram រួច', 'Telegram linked')}</span><b>${list.length - off.length}</b></div>
        <div class="oa-kpi${off.length ? ' warn' : ''}"><span>${t('មិនទាន់ភ្ជាប់', 'Not linked')}</span><b>${off.length}</b></div>
      </div>
      ${off.length ? `<button type="button" class="btn" id="aCopy" style="width:100%;margin-bottom:12px">📋 ${t('ចម្លងការណែនាំចុះឈ្មោះ', 'Copy sign-up steps')}</button>` : ''}
      <section class="card">${list.map(a => li(`<b>${esc(a.name)}</b><small>${esc(a.tg || t('គ្មាន Telegram ក្នុងបញ្ជី', 'No Telegram in the list'))} · ${a.staff} ${t('នាក់', 'staff')}${a.linked && a.at ? ' · ' + esc(showTime(a.at)) : ''}</small>`,
        a.linked ? `<span class="tm-chip ok">✓ ${t('ភ្ជាប់', 'Linked')}</span>` : `<span class="tm-chip warn">⚠ ${t('មិនទាន់', 'Not yet')}</span>`)).join('') || `<p class="hint">${t('មិនមានទិន្នន័យ', 'No data')}</p>`}</section>`;
  }
  function wireAppr() {
    if (!$('#aCopy')) return;
    $('#aCopy').onclick = async () => {
      const url = S.formUrl || 'https://isteel-app.pages.dev/overtime/';
      const txt = 'ដើម្បីអនុម័ត OT តាម Telegram៖\n1. បើក ' + url + '\n2. ចុច 📲 ចុះឈ្មោះជាអ្នកអនុម័ត OT\n3. វាយលេខកាតបុគ្គលិករបស់អ្នក\n4. បើក Telegram ហើយចុច Start\n\n'
        + 'To approve OT on Telegram:\n1. Open ' + url + '\n2. Tap 📲 Sign up as OT approver\n3. Type your Employee ID\n4. Open Telegram and press Start';
      try { await navigator.clipboard.writeText(txt); toast(t('បានចម្លង ✓', 'Copied ✓')); } catch (e) { toast(t('ចម្លងមិនបាន', 'Could not copy')); }
    };
  }

  function setHol() {
    const list = (S.holidays || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const e = ST.edit && ST.edit.hol ? ST.edit : null;
    const up = ST.upload;
    return `<section class="card">
      <h2>${e ? '✏️ ' + t('កែថ្ងៃឈប់', 'Edit holiday') : '＋ ' + t('បន្ថែមថ្ងៃឈប់', 'Add holiday')}</h2>
      <div class="field"><label class="f" for="hDate">${t('ថ្ងៃខែ', 'Date')}</label><input class="in" type="date" id="hDate" value="${esc(e ? e.date : '')}"></div>
      <div class="field"><label class="f" for="hEn">${t('ឈ្មោះ (អង់គ្លេស)', 'Name (English)')}</label><input class="in" id="hEn" value="${esc(e ? e.en : '')}"></div>
      <div class="field"><label class="f" for="hKh">${t('ឈ្មោះ (ខ្មែរ)', 'Name (Khmer)')}</label><input class="in" id="hKh" value="${esc(e ? e.kh : '')}"></div>
      <div class="oa-btns"><button type="button" class="btn ok" id="hSave">${t('រក្សាទុក', 'Save')}</button>${e ? `<button type="button" class="btn" id="hCancel">${t('បោះបង់', 'Cancel')}</button>` : ''}
        <label class="btn" for="hFile">⬆ ${t('បញ្ចូល Excel', 'Upload Excel')}</label><input type="file" id="hFile" accept=".xlsx,.xls,.csv" hidden></div>
      <p class="hint">${t('Excel៖ ជួរឈរ Date, Public Holiday, Khmer (ថ្ងៃដដែល = កែប្រែ)។', 'Excel: columns Date, Public Holiday, Khmer (same date = update).')}</p>
      ${up ? `<div class="alert ok">${t('រកឃើញ ' + up.length + ' ថ្ងៃឈប់', up.length + ' holidays found')}: ${up.slice(0, 3).map(h => esc(dmy(h.date) + ' ' + (h.en || h.kh))).join(', ')}${up.length > 3 ? '…' : ''}
        <div class="oa-btns" style="margin-top:8px"><button type="button" class="btn ok sm" id="hUp">${t('បញ្ចូលទាំងអស់', 'Upload all')}</button><button type="button" class="btn sm" id="hUpNo">✕</button></div></div>` : ''}
    </section>
    <div class="oa-tw"><table class="oa-t"><thead><tr><th>${t('ថ្ងៃខែ', 'Date')}</th><th>${t('ថ្ងៃឈប់', 'Holiday')}</th><th>${t('ខ្មែរ', 'Khmer')}</th><th data-nosort></th></tr></thead>
      <tbody>${list.map(h => `<tr><td>${esc(dmy(h.date))}</td><td>${esc(h.en)}</td><td>${esc(h.kh)}</td><td class="oa-act"><button type="button" class="btn sm" data-hed="${h.row}">✏️</button><button type="button" class="btn sm${ST.confirm === 'h' + h.row ? ' tm-bad' : ''}" data-hdel="${h.row}">${ST.confirm === 'h' + h.row ? t('លុប?', 'Remove?') : '🗑'}</button></td></tr>`).join('')
        || `<tr><td colspan="4" class="center">${t('មិនមានទិន្នន័យ', 'No data')}</td></tr>`}</tbody></table></div>`;
  }
  function wireHol() {
    const list = S.holidays || [];
    const e = ST.edit && ST.edit.hol ? ST.edit : null;
    $('#hSave').onclick = () => {
      const date = $('#hDate').value, en = $('#hEn').value.trim(), kh = $('#hKh').value.trim();
      if (!date || !(en || kh)) { ['#hDate', '#hEn'].forEach(s => $(s).classList.toggle('need', !$(s).value.trim())); return; }
      save($('#hSave'), Object.assign({ kind: 'holiday', date, en, kh }, e ? { row: e.row, was: e.date } : {}));
    };
    if ($('#hCancel')) $('#hCancel').onclick = () => { ST.edit = null; renderSetting(); };
    $$('[data-hed]').forEach(b => b.onclick = () => { const h = list.find(x => x.row === +b.dataset.hed); ST.edit = Object.assign({ hol: 1 }, h); ST.confirm = ''; renderSetting(); window.scrollTo(0, 0); });
    $$('[data-hdel]').forEach(b => b.onclick = () => {
      const k = 'h' + b.dataset.hdel;
      if (ST.confirm !== k) { ST.confirm = k; renderSetting(); return; }
      const h = list.find(x => x.row === +b.dataset.hdel);
      save(b, { kind: 'holiday', remove: true, row: h.row, date: h.date });
    });
    $('#hFile').onchange = async ev => {
      const f = ev.target.files[0];
      if (!f) return;
      try { await needXlsx(); const up = parseHolidays(XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true })); ST.upload = up.length ? up : null; if (!up.length) toast(t('រកមិនឃើញថ្ងៃឈប់ក្នុងឯកសារ', 'No holidays found in the file')); renderSetting(); }
      catch (err) { toast(err.message); }
    };
    if ($('#hUp')) $('#hUp').onclick = () => save($('#hUp'), { kind: 'holidays', rows: ST.upload });
    if ($('#hUpNo')) $('#hUpNo').onclick = () => { ST.upload = null; renderSetting(); };
  }
  // The first sheet: a header row with "Date" and "Holiday" (Khmer column optional); without headers, columns A, B, C.
  function parseHolidays(wb) {
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    const key = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
    let hr = aoa.findIndex(r => r.some(c => key(c) === 'date') && r.some(c => key(c).indexOf('holiday') >= 0));
    let dc = 0, ec = 1, kc = 2;
    if (hr >= 0) {
      const h = aoa[hr].map(key);
      dc = h.indexOf('date'); ec = h.findIndex(k => k.indexOf('holiday') >= 0 && k.indexOf('khmer') < 0); kc = h.findIndex(k => k.indexOf('khmer') >= 0);
    }
    const toYmd = v => {
      if (v instanceof Date && !isNaN(v)) return ymdOf(v);
      if (typeof v === 'number' && v > 20000 && v < 80000) return ymdOf(new Date(Math.round((v - 25569) * 86400000) + new Date().getTimezoneOffset() * 60000));
      const s = String(v || '').trim();
      let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
      if (m) return m[1] + '-' + p2(m[2]) + '-' + p2(m[3]);
      m = /^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{2,4})$/.exec(s);
      if (m && MON.indexOf(m[2][0].toUpperCase() + m[2].slice(1, 3).toLowerCase()) >= 0) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + p2(MON.indexOf(m[2][0].toUpperCase() + m[2].slice(1, 3).toLowerCase()) + 1) + '-' + p2(m[1]);
      m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
      if (m) return m[3] + '-' + p2(m[2]) + '-' + p2(m[1]);   // day first, as in Cambodia
      return '';
    };
    const out = [], seen = {};
    aoa.slice(hr + 1).forEach(r => {
      const date = toYmd(r[dc]), en = ec >= 0 ? String(r[ec] || '').trim() : '', kh = kc >= 0 ? String(r[kc] || '').trim() : '';
      if (!date || !(en || kh) || seen[date + en]) return;
      seen[date + en] = 1;
      out.push(Object.assign({ date, en }, kc >= 0 && kh ? { kh } : {}));
    });
    return out;
  }

const dayOpts = sel => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(d => `<option${String(sel || '').slice(0, 3).toLowerCase() === d.slice(0, 3).toLowerCase() ? ' selected' : ''}>${d}</option>`).join('');
  function setShifts() {
    const list = S.shifts || [];
    const e = ST.edit && ST.edit.shift ? ST.edit : null;
    return `<section class="card">${list.map(s => li(`<b>${esc(s.name)}</b><small>${esc(s.from)} – ${esc(s.to)}${s.brk ? ' · ' + t('សម្រាក', 'Break') + ' ' + esc(s.brk) : ''}${s.wdFrom ? ' · ' + esc(String(s.wdFrom).slice(0, 3)) + '–' + esc(String(s.wdTo).slice(0, 3)) : ''}</small>`, `<button type="button" class="btn sm" data-sed="${s.row}">✏️</button>`)).join('')}</section>
      <section class="card"><h2>${e ? '✏️ ' + t('កែវេន', 'Edit shift') : '＋ ' + t('បន្ថែមវេន', 'Add shift')}</h2>
        <div class="field"><label class="f" for="sName">${t('ឈ្មោះវេន', 'Shift name')}</label><input class="in" id="sName" value="${esc(e ? e.name : '')}"></div>
        <div class="row2"><div class="field"><label class="f" for="sFrom">${t('ចាប់ពី', 'From')}</label><input class="in" id="sFrom" placeholder="7:00 AM" value="${esc(e ? e.from : '')}"></div>
          <div class="field"><label class="f" for="sTo">${t('ដល់', 'To')}</label><input class="in" id="sTo" placeholder="4:00 PM" value="${esc(e ? e.to : '')}"></div></div>
        <div class="field"><label class="f" for="sBrk">${t('សម្រាក', 'Break')}</label><input class="in" id="sBrk" placeholder="1 Hour" value="${esc(e ? e.brk : '')}"></div>
        <div class="row2"><div class="field"><label class="f" for="sWf">${t('ថ្ងៃធ្វើការ ចាប់ពី', 'Working day from')}</label><select class="in" id="sWf">${dayOpts(e && e.wdFrom || 'Monday')}</select></div>
          <div class="field"><label class="f" for="sWt">${t('ដល់', 'to')}</label><select class="in" id="sWt">${dayOpts(e && e.wdTo || 'Saturday')}</select></div></div>
        <div class="oa-btns"><button type="button" class="btn ok" id="sSave">${t('រក្សាទុក', 'Save')}</button>${e ? `<button type="button" class="btn" id="sCancel">${t('បោះបង់', 'Cancel')}</button>` : ''}</div>
        <p class="hint">${t('វេនស្ថិតនៅក្នុង Master Data (Working Shift)។', 'Shifts live in Master Data (Working Shift).')}</p></section>`;
  }
  function wireShifts() {
    const list = S.shifts || [];
    const e = ST.edit && ST.edit.shift ? ST.edit : null;
    $$('[data-sed]').forEach(b => b.onclick = () => { ST.edit = Object.assign({ shift: 1 }, list.find(x => x.row === +b.dataset.sed)); renderSetting(); const n = $('#sName'); if (n) n.scrollIntoView({ block: 'center' }); });
    if ($('#sCancel')) $('#sCancel').onclick = () => { ST.edit = null; renderSetting(); };
    $('#sSave').onclick = () => save($('#sSave'), Object.assign({ kind: 'shift', name: $('#sName').value.trim(), from: $('#sFrom').value.trim(), to: $('#sTo').value.trim(), brk: $('#sBrk').value.trim(), wdFrom: $('#sWf').value, wdTo: $('#sWt').value }, e ? { row: e.row, was: e.name } : {}));
  }

  function setLog() {
    const list = S.log || [];
    return `<section class="card tm-log">${list.map(x => `<div class="tm-li"><span class="tm-chip${x.event === 'ADMIN_FIX' ? ' warn' : ''}">${x.event === 'ADMIN_FIX' ? t('កែសំណើ', 'Fix') : t('ការកំណត់', 'Setting')}</span><div><b>${esc(x.detail)}</b><small>${esc(x.by)} · ${esc(showTime(x.time))}${x.reqId ? ' · ' + esc(x.reqId) : ''}</small></div></div>`).join('')
      || `<p class="hint center" style="margin:6px 0">${t('មិនទាន់មានការផ្លាស់ប្តូរ។', 'No changes yet.')}</p>`}</section>`;
  }

  window.OT_ADMIN = { tiles, fix: (r, back) => { FIXBACK = back || null; renderFix(r); } };
})();
