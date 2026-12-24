// Overtime › monthly cycle (Kim, 29 Nov 2026): the line manager's team summary with a Confirm button, and HR's check
// screen with the print-out in the Supply Chain template layout (OT Print Out + Summary by section).
// Hours are grouped 1X (public holiday), 1.5X (weekday) and 2X (Sunday or night); the cycle dates come from the OT sheet's
// Setting tab. Uses the signed-in session and the main iSteel API (Code.gs: otMonthInit, otMonth, otMonthConfirm, otMonthCheck).
(function () {
  'use strict';

  const API = ((window.APP_CONFIG || {}).API_URL || '').trim();
  const TOKEN_KEY = 'fr_id_token';
  const INIT = 'ot_month_init_v1', SIGN = 'ot_month_sign_v2';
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
  const hidden = k => !!(window.MENUS && MENUS.isOff('overtime', k));
  const canCheck = () => { const me = getJ('steel_me', null); return isAdmin() || !!(me && me.job === 'ot checker'); };   // OT check & print-out: admins and OT Checker (Kim, 24 Dec 2026)
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p2 = n => String(n).padStart(2, '0');
  const dmy = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  const dm = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || ''); return m ? `${+m[3]} ${MON[+m[2] - 1]}` : ''; };
  const showTime = ms => { if (!ms) return ''; const d = new Date(ms); return `${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const hrs = n => { const v = Math.round((+n || 0) * 100) / 100; return v ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0'; };
  const cell = n => { const v = Math.round((+n || 0) * 100) / 100; return v ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : ''; };

  let H = null, scr = '';
  let I = getJ(INIT, null);                  // { manager, admin, name, cycles, cur }
  const M = { cycle: '', data: null, loading: false, err: '', busy: false, person: '', pf: '', sel: {}, view: 'rate', only: '' };   // manager screen
  const C = { cycle: '', dept: '', fn: '', sub: '', data: null, loading: false, err: '', show: 'check', fk: '', fi: -1 };    // HR screen
  let sign = getJ(SIGN, { prep: '', prepPos: '', checkName: '', checkPos: '', apprName: '', apprPos: '', appr2Name: 'Kao Meng Chhuon', appr2Pos: 'Supply Chain Director' });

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
  function refreshInit() {
    if (!signedIn()) return Promise.resolve();
    const before = JSON.stringify([I && I.manager, I && I.name]);
    return api('otMonthInit', {}).then(d => {
      I = d; set(INIT, JSON.stringify(d));
      if (JSON.stringify([d.manager, d.name]) !== before && H && H.onMenu && H.onMenu()) H.back();
    }).catch(() => { /* keep the saved copy */ });
  }

  // ---------- helpers ----------
  let toastTimer = 0;
  function toast(msg) { const el = $('#toast'); if (!el) return; el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2800); }
  const backBtn = id => `<button type="button" class="btn back oa-noprint" id="${id}">← ${t('ត្រឡប់', 'Back')}</button>`;
  const spin = `<p class="hint center" style="margin:18px 0"><span class="sp" style="display:inline-block;width:20px;height:20px;border:2.5px solid var(--accent);border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span></p>`;
  function show(html, fn, name) {
    scr = name;
    if (H) H.enter(fn);
    $('#view').innerHTML = html;
  }
  function needSignIn(fn) {
    show(`${backBtn('mBack')}<section class="card"><div class="alert warn">🔐 ${t('សូមចូលគណនី (Sign in) នៅទំព័រដើមជាមុនសិន។', 'Please sign in on the home screen first.')}</div>
      <a class="btn ok big" href="../" style="margin-top:12px">${t('ទៅទំព័រដើម', 'Go to the home screen')}</a></section>`, fn, 'signin');
    $('#mBack').onclick = () => H.back();
  }
  const cycleSel = (id, cycles, cur) => `<select class="in" id="${id}">${(cycles || []).slice(-8).reverse().map(c => `<option value="${esc(c.key)}"${c.key === cur ? ' selected' : ''}>${esc(c.name)} (${esc(dm(c.start))} – ${esc(dm(c.end))})</option>`).join('')}</select>`;
  const chip = (cls, txt) => `<span class="tm-chip ${cls}">${esc(txt)}</span>`;

  // ---------- red number badge: OT waiting for my decision (Kim, 9 Dec 2026) ----------
  const PEND = 'ot_pending_v1';
  function paintBadge(n) {
    $$('.nb').forEach(x => x.remove());
    if (!n) return;
    const add = el => { if (!el) return; const b = document.createElement('span'); b.className = 'nb'; b.textContent = n > 99 ? '99+' : n; b.setAttribute('aria-label', n + ' pending'); el.appendChild(b); };
    add($('.tab[data-grp="2"]'));
    add($('#mMonth'));
  }
  function refreshBadge() {
    if (!signedIn()) return;
    paintBadge(+get(PEND) || 0);
    api('otPending', {}).then(d => { set(PEND, d.n ? String(d.n) : null); paintBadge(d.n); }).catch(() => { /* keep the saved number */ });
  }
  window.OT_BADGE = refreshBadge;

  // ---------- tiles ----------
  function tiles(box, hooks) {
    H = hooks; scr = 'menu';
    if (!box || !signedIn()) return;
    const add = (id, icon, km, en, smKm, smEn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mtile'; b.id = id;
      b.innerHTML = `<span class="mi">${icon}</span><b>${t(km, en)}</b><small>${t(smKm, smEn)}</small>`;
      box.appendChild(b);
      return b;
    };
    if (I && I.manager && !hidden('month')) add('mMonth', '📅', 'OT ក្រុមរបស់ខ្ញុំ', "My team's OT", 'សរុបម៉ោង OT តាមវដ្ត ហើយបញ្ជាក់', 'Hours per cycle, then confirm').onclick = () => { M.err = ''; M.person = ''; renderMonth(); };
    if (canCheck() && !hidden('check')) add('mCheck', '🧮', 'ពិនិត្យ OT និងបោះពុម្ព', 'OT check & print-out', 'ពិនិត្យតាមផ្នែក ហើយបោះពុម្ពតារាង', 'Check by section, then print the list').onclick = () => { C.err = ''; C.show = 'check'; renderCheck(); };
    if (canCheck() && !hidden('check') && !C.loading && (!C.data || Date.now() - (C.at || 0) > 90000)) setTimeout(() => { if (!C.loading && scr !== 'check') loadCheck(); }, 700);   // load it in the background so the tile opens at once
    refreshInit();
    refreshBadge();
  }

  // ---------- 📅 Manager ----------
  function loadMonth(redo) {
    M.loading = true;
    return api('otMonth', { cycle: M.cycle }).then(d => { M.data = d; M.cycle = d.cycle.key; M.err = ''; })
      .catch(e => { M.err = e.message; if (e.code === 'NOACCESS') M.data = null; })
      .finally(() => { M.loading = false; if (scr === 'month' || scr === 'person') (M.person ? renderPerson() : renderMonth()); });
  }
  // Hours per person by status (Kim, 14 Dec 2026, option C): worked out from the day list the server already sends.
  function byStatus(d) {
    const m = {};
    (d.days || []).forEach(x => {
      const r = m[x.id] || (m[x.id] = { ap: 0, pe: 0, rj: 0 });
      const h = +x.hours || 0;
      if (x.status === 'Rejected') r.rj += h; else if (x.status === 'Pending' || x.status === 'Requires Follow-up') r.pe += h; else r.ap += h;
    });
    return m;
  }
  function renderMonth() {
    if (!signedIn()) return needSignIn(renderMonth);
    const d = M.data && (!M.cycle || M.data.cycle.key === M.cycle) ? M.data : null;
    if (!d && !M.loading && !M.err) loadMonth();
    const cycles = (d && d.cycles) || (I && I.cycles) || [];
    const cur = M.cycle || (d && d.cycle.key) || (I && I.cur);
    const c = d && d.confirm;
    const stateChip = !c ? '' : c.state === 'confirmed' ? chip('ok', '✓ ' + t('បានបញ្ជាក់', 'Confirmed')) : c.state === 'changed' ? chip('warn', t('មានការកែ សូមបញ្ជាក់ម្តងទៀត', 'Changed, confirm again')) : '';
    show(`<div class="oa-top">${backBtn('mBack')}<h2>📅 ${t('OT ក្រុមរបស់ខ្ញុំ', "My team's OT")}</h2>
        <button type="button" class="btn sm" id="mRef">${M.loading ? '<span class="sp"></span>' : '↻'}</button></div>
      ${M.err ? `<div class="alert bad">${esc(M.err)}</div>` : ''}
      <div class="field">${cycleSel('mCycle', cycles, cur)}</div>
      ${!d ? (M.err ? '' : spin) : `
      <p class="hint">${esc(d.manager)} · ${d.staff} ${t('នាក់', 'staff')} · ${esc(dmy(d.cycle.start))} – ${esc(dmy(d.cycle.end))}</p>
      <div class="oa-kpis">
        <div class="oa-kpi"><span>${t('ម៉ោង OT', 'OT hours')}</span><b>${hrs(d.totals.total)}</b></div>
        <div class="oa-kpi"><span>${t('សំណើ', 'Requests')}</span><b>${d.requests}</b></div>
        <div class="oa-kpi${d.pending ? ' warn' : ''}"><span>${t('កំពុងរង់ចាំ', 'Pending')}</span><b>${d.pending}</b></div>
        <div class="oa-kpi${d.checks ? ' warn' : ''}"><span>${t('ត្រូវពិនិត្យ', 'To check')}</span><b>${d.checks}</b></div>
      </div>
      ${d.pending ? `<div class="alert warn">⚠ ${t(d.pending + ' សំណើនៅរង់ចាំ។ អ្នកអាចបញ្ជាក់សំណើដែលបានអនុម័តបាន។', d.pending + ' request(s) still pending. You can confirm the approved ones now.')}</div>` : ''}
      ${d.checks ? `<div class="alert warn">⚠ ${t(d.checks + ' សំណើឆ្លងកាត់ម៉ោង 10 យប់ ឬ 5 ព្រឹក។ HR នឹងពិនិត្យ។', d.checks + ' request(s) cross 10 PM or 5 AM. HR will check them.')}</div>` : ''}
      ${(() => {
        const bs = byStatus(d), st = p => bs[p.id] || { ap: 0, pe: 0, rj: 0 };
        const people = d.people.filter(p => !M.only || (M.only === 'pe' ? st(p).pe > 0 : st(p).rj > 0));
        const nPe = d.people.filter(p => st(p).pe > 0).length, nRj = d.people.filter(p => st(p).rj > 0).length;
        const sum = f => people.reduce((a, p) => a + (+f(p) || 0), 0);
        const rate = M.view !== 'status';
        return `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px">
          <button type="button" class="btn${rate ? ' ok' : ''}" data-view="rate">${t('តាមអត្រា', 'By pay rate')}</button>
          <button type="button" class="btn${!rate ? ' ok' : ''}" data-view="status">${t('តាមស្ថានភាព', 'By status')}</button>
          <span style="width:8px"></span>
          <button type="button" class="btn${!M.only ? ' ok' : ''}" data-only="">${t('ទាំងអស់', 'All')} (${d.people.length})</button>
          <button type="button" class="btn${M.only === 'pe' ? ' ok' : ''}" data-only="pe">⏳ ${t('មានរង់ចាំ', 'Has pending')} (${nPe})</button>
          <button type="button" class="btn${M.only === 'rj' ? ' ok' : ''}" data-only="rj">❌ ${t('មានបដិសេធ', 'Has rejected')} (${nRj})</button></div>
        <div class="oa-tw"><table class="oa-t"><thead><tr><th>${t('ឈ្មោះ', 'Name')}</th><th>${t('តួនាទី', 'Role')}</th><th>${t('មុខតំណែង', 'Title')}</th><th>${t('អ្នកអនុម័ត OT', 'OT Approver')}</th>${rate ? `<th class="n">1X</th><th class="n">1.5X</th><th class="n">2X</th>` : `<th class="n">✅ ${t('អនុម័ត', 'Approved')}</th><th class="n">⏳ ${t('រង់ចាំ', 'Pending')}</th><th class="n">❌ ${t('បដិសេធ', 'Rej.')}</th>`}<th class="n">${t('សរុប', 'Total')}</th></tr></thead>
        <tbody>${people.map(p => `<tr class="click" data-p="${esc(p.id)}"><td>${esc(p.name)}${p.pending ? ' ⏳' : ''}${p.check ? ' ⚠' : ''}</td><td>${esc(p.role || '')}</td><td>${esc(p.title || '')}</td><td>${esc(p.appr || '')}</td>${rate ? `<td class="n">${cell(p.h1)}</td><td class="n">${cell(p.h15)}</td><td class="n">${cell(p.h2)}</td>` : `<td class="n">${cell(st(p).ap)}</td><td class="n"${st(p).pe ? ' style="background:#fff1c9"' : ''}>${cell(st(p).pe)}</td><td class="n">${cell(st(p).rj)}</td>`}<td class="n"><b>${hrs(p.total)}</b></td></tr>`).join('')
          || `<tr><td colspan="8" class="center">${t('គ្មាន OT ក្នុងវដ្តនេះ', 'No OT in this cycle')}</td></tr>`}</tbody>
        <tfoot><tr><td colspan="4">${t('សរុប', 'Total')}</td>${rate ? `<td class="n">${cell(sum(p => p.h1))}</td><td class="n">${cell(sum(p => p.h15))}</td><td class="n">${cell(sum(p => p.h2))}</td>` : `<td class="n">${cell(sum(p => st(p).ap))}</td><td class="n">${cell(sum(p => st(p).pe))}</td><td class="n">${cell(sum(p => st(p).rj))}</td>`}<td class="n">${hrs(sum(p => p.total))}</td></tr></tfoot></table></div>`;
      })()}
      <p class="hint">${t('1X = ថ្ងៃបុណ្យ · 1.5X = ថ្ងៃធម្មតា · 2X = ថ្ងៃឈប់សម្រាក ឬយប់។ ចុចលើឈ្មោះដើម្បីមើលតាមថ្ងៃ។', '1X = public holiday · 1.5X = weekday · 2X = day off or night. Tap a name to see each day.')}</p>
      <section class="card">
        <div class="oa-btns">${stateChip}${c && c.state !== 'open' ? `<small>${esc(c.by)} · ${esc(showTime(c.at))} · ${hrs(c.hours)} h</small>` : ''}</div>
        ${d.confirmer ? `<button type="button" class="btn ok big" id="mConfirm" style="margin-top:10px"${!d.requests || (c && c.state === 'confirmed') ? ' disabled' : ''}>${c && c.state === 'confirmed' ? '✓ ' + t('បានបញ្ជាក់រួច', 'Confirmed') : '✓ ' + t('បញ្ជាក់ OT ក្រុមខ្ញុំ', "Confirm my team's OT")}</button>` : `<p class="hint">${t('Supervisor បញ្ជាក់ OT ក្រុមនេះ។', 'Your Supervisor confirms this team\'s OT.')}</p>`}
        <div id="mErr" class="msg-err"></div>
      </section>`}`, renderMonth, 'month');
    $('#mBack').onclick = () => H.back();
    $('#mRef').onclick = () => { M.err = ''; loadMonth(); renderMonth(); };
    $('#mCycle').onchange = e => { M.cycle = e.target.value; M.data = null; M.err = ''; renderMonth(); };
    $$('tr[data-p]').forEach(tr => tr.onclick = () => { M.person = tr.dataset.p; renderPerson(); });
    $$('[data-view]').forEach(b => b.onclick = () => { M.view = b.dataset.view; renderMonth(); });
    $$('[data-only]').forEach(b => b.onclick = () => { M.only = b.dataset.only; renderMonth(); });
    if ($('#mConfirm')) $('#mConfirm').onclick = async () => {
      const b = $('#mConfirm'); b.disabled = true; b.innerHTML = '<span class="sp"></span>';
      try { M.data = await api('otMonthConfirm', { cycle: M.cycle }); toast(t('បានបញ្ជាក់ ✓', 'Confirmed ✓')); renderMonth(); }
      catch (e) { renderMonth(); $('#mErr').textContent = e.message; }
    };
  }
  const stepAt = ms => ms ? new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Phnom_Penh' }) : '';
  function renderPerson() {
    const d = M.data;
    if (!d) { M.person = ''; return renderMonth(); }
    const p = d.people.find(x => x.id === M.person) || { name: M.person };
    const all = d.days.filter(x => x.id === M.person);
    const pend = x => x.status === 'Pending' || x.status === 'Requires Follow-up';
    const days = all.filter(x => !M.pf || (M.pf === 'Pending' ? pend(x) : x.status === M.pf));
    const cnt = k => all.filter(x => !k || (k === 'Pending' ? pend(x) : x.status === k)).length;
    const chips = [['', t('ទាំងអស់', 'All')], ['Approved', t('អនុម័ត', 'Approved')], ['Rejected', t('បដិសេធ', 'Rejected')], ['Pending', t('រង់ចាំ', 'Pending')]]
      .map(c => `<button type="button" class="btn${M.pf === c[0] ? ' ok' : ''}" data-pf="${c[0]}">${c[1]} (${cnt(c[0])})</button>`).join(' ');
    const stCls = s => s === 'Approved' || s === 'Recorded' ? 'ok' : s === 'Rejected' ? 'bad' : 'warn';
    const decidable = days.filter(x => x.reqId && pend(x));
    Object.keys(M.sel).forEach(k => { if (!all.some(x => x.reqId === k && pend(x))) delete M.sel[k]; });
    const nSel = Object.keys(M.sel).length;
    const holCell = x => x.hol ? `<span style="color:#d93025;font-weight:600">🎌 ${esc(x.hol)}</span>` : new Date(x.date + 'T00:00:00').getDay() === 0 ? `<span style="color:#d93025">${t('ថ្ងៃអាទិត្យ', 'Sunday')}</span>` : '–';
    show(`<div class="oa-top">${backBtn('mBack')}<h2>${esc(p.name)}</h2></div>
      <p class="hint">${esc(M.person)} · ${esc(dmy(d.cycle.start))} – ${esc(dmy(d.cycle.end))}</p>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px">${chips} <button type="button" class="btn" id="pDl" style="margin-left:auto">⬇ ${t('ទាញយក', 'Download')}</button></div>
      ${nSel ? `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:var(--card,#fff);border:1px solid #0b4a9b;border-radius:12px;padding:8px 10px;margin:0 0 10px;position:sticky;top:0;z-index:5"><b>${nSel} ${t('បានជ្រើស', 'ticked')}</b><span style="flex:1"></span><button type="button" class="btn ok" id="pApAll">✓ ${t('អនុម័តទាំងអស់', 'Approve all')} (${nSel})</button><button type="button" class="btn" id="pRjAll" style="color:#b3261e;border-color:#b3261e">✕ ${t('បដិសេធទាំងអស់', 'Reject all')} (${nSel})</button></div>` : ''}
      <div class="oa-tw"><table class="oa-t"><thead><tr>${d.canDecide && decidable.length ? `<th><input type="checkbox" id="pAll" title="${t('ជ្រើសទាំងអស់', 'Tick all')}"${decidable.length && decidable.every(x => M.sel[x.reqId]) ? ' checked' : ''}></th>` : ''}<th>${t('ថ្ងៃ', 'Date')}</th><th>${t('ថ្ងៃបុណ្យ', 'Holiday')}</th><th>${t('ម៉ោង', 'Time')}</th><th class="n">${t('ម៉ោង OT', 'OT h')}</th><th>${t('ប្រភេទ', 'Type')}</th><th>${t('ស្ថានភាព', 'Status')}</th><th>${t('មូលហេតុ', 'Reason')}</th><th>${t('មូលហេតុបដិសេធ', 'Reject reason')}</th><th>${t('ស្កេនម្រាមដៃចេញ', 'Fingerprint out')}</th><th>${t('ស្កេនចូលចុងក្រោយ', 'Last 1st scale-in')}</th><th>${t('ស្លាកលេខ', 'Plate')}</th><th>${t('លេខសំបុត្រ', 'Ticket no.')}</th><th>${t('ស្កេនចូល vs OT ដល់', 'Scale-in vs OT end')}</th><th>${t('ជំហានដឹកជញ្ជូនចុងក្រោយ', 'Last delivery step')}</th><th>${t('សម្រេច', 'Decide')}</th></tr></thead>
        <tbody>${days.map(x => `<tr>${d.canDecide && decidable.length ? `<td>${x.reqId && pend(x) ? `<input type="checkbox" data-sel="${esc(x.reqId)}"${M.sel[x.reqId] ? ' checked' : ''}>` : ''}</td>` : ''}<td><a href="#" class="dlink" data-day="${esc(x.date)}" style="text-decoration:underline;font-weight:600">${esc(dm(x.date))}</a></td><td>${holCell(x)}</td><td>${esc(x.from)} – ${esc(x.to)}${x.check ? ' ⚠' : ''}${x.remark ? `<small title="${esc(x.remark)}">✂ ${esc(t('បំបែកដោយស្វ័យប្រវត្តិ ១០ យប់ / ៥ ព្រឹក', 'Auto-split at 10 PM / 5 AM'))}<br>${esc(x.remark.replace(/^Auto-split at 10 PM \/ 5 AM from /, t('ដើម៖ ', 'Was: ')))}</small>` : ''}</td><td class="n">${hrs(x.hours)}</td><td>${esc(x.mult)}</td><td>${chip(stCls(x.status), x.status)}</td><td>${esc(x.reason)}</td><td>${esc(x.rej || '')}</td><td>${esc(x.fp || '')}</td><td>${esc(x.sc || '')}</td><td>${esc(x.plate || '')}</td><td>${esc(x.ticket || '')}</td><td style="font-weight:600;color:${/^OK/i.test(x.cmp || '') ? '#1e7e34' : /^Over/i.test(x.cmp || '') ? '#c62828' : 'inherit'}">${esc(x.cmp || '')}</td><td>${x.step ? esc(x.step) + ' ' + esc(stepAt(x.stepMs)) : ''}</td><td>${d.canDecide && x.reqId && (x.status === 'Pending' || x.status === 'Requires Follow-up') ? `<button type="button" class="btn ok" data-dec="approve" data-req="${esc(x.reqId)}">✓</button> <button type="button" class="btn" data-dec="reject" data-req="${esc(x.reqId)}">✕</button>` : d.canDecide && x.reqId && (x.status === 'Approved' || x.status === 'Rejected') ? `<button type="button" class="btn sm" data-dec="${x.status === 'Approved' ? 'reject' : 'approve'}" data-chg="1" data-req="${esc(x.reqId)}">✎ ${t('កែ', 'Change')}</button>` : ''}</td></tr>`).join('')}</tbody>
        <tfoot><tr style="font-weight:700"><td colspan="${d.canDecide && decidable.length ? 4 : 3}">${t('សរុប', 'Total')}</td><td class="n">${hrs(days.filter(x => x.status !== 'Rejected').reduce((a, x) => a + (+x.hours || 0), 0))}</td><td colspan="11" style="font-weight:400;opacity:.7">${t('មិនរាប់ដែលបានបដិសេធ', 'Rejected not counted')}</td></tr></tfoot></table></div>
      <p class="hint">⚠ ${t('ឆ្លងកាត់ម៉ោង 10 យប់ ឬ 5 ព្រឹក', 'Crosses 10 PM or 5 AM')} · 🎌 ${t('ថ្ងៃបុណ្យ', 'Public holiday')}</p>`, renderPerson, 'person');
    $('#mBack').onclick = () => { M.person = ''; M.pf = ''; renderMonth(); };
    document.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { M.pf = b.dataset.pf; renderPerson(); });
    document.querySelectorAll('[data-sel]').forEach(c => c.onchange = () => { if (c.checked) M.sel[c.dataset.sel] = 1; else delete M.sel[c.dataset.sel]; renderPerson(); });
    if ($('#pAll')) $('#pAll').onchange = e => { decidable.forEach(x => { if (e.target.checked) M.sel[x.reqId] = 1; else delete M.sel[x.reqId]; }); renderPerson(); };
    const bulk = async (decision, reason) => {
      const ids = Object.keys(M.sel);
      ['#pApAll', '#pRjAll'].forEach(q => { if ($(q)) $(q).disabled = true; });
      try { const r = await api('otMonthDecideBulk', { reqIds: ids, decision, reason: reason || '' }); M.sel = {}; toast(r.done + ' ' + t('បានសម្រេច', 'decided') + (r.skipped && r.skipped.length ? ' · ' + r.skipped.length + ' ' + t('រំលង', 'skipped') : '')); }
      catch (e) { toast(e.message); }
      refreshBadge(); loadMonth();
    };
    if ($('#pApAll')) $('#pApAll').onclick = () => bulk('approve');
    if ($('#pRjAll')) $('#pRjAll').onclick = () => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:50';
      box.innerHTML = `<div class="card" style="background:var(--card,#fff);max-width:360px;width:100%;padding:16px;border-radius:12px"><b>${t('មូលហេតុបដិសេធ', 'Reason for rejecting')} (${Object.keys(M.sel).length})</b><textarea class="in" id="rjWhy" maxlength="200" rows="3" style="width:100%;margin:8px 0" placeholder="${t('ជាជម្រើស', 'Optional')}"></textarea><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="rjNo">${t('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" id="rjOk">${t('បដិសេធ', 'Reject')}</button></div></div>`;
      document.body.appendChild(box); box.querySelector('#rjWhy').focus();
      box.querySelector('#rjNo').onclick = () => box.remove();
      box.querySelector('#rjOk').onclick = () => { const w = box.querySelector('#rjWhy').value; box.remove(); bulk('reject', w); };
    };
    document.querySelectorAll('.dlink').forEach(a => a.onclick = ev => {
      ev.preventDefault();
      const day = a.dataset.day, rows = d.days.filter(x => x.date === day).sort((x, y) => String(x.name || '').localeCompare(String(y.name || '')));
      const nameOf = id => (d.people.find(q => q.id === id) || {});
      const tot = rows.filter(x => x.status !== 'Rejected').reduce((n, x) => n + (+x.hours || 0), 0);
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:12px;z-index:50';
      box.innerHTML = `<div class="card" style="background:var(--card,#fff);max-width:760px;width:100%;max-height:88vh;overflow:auto;padding:14px;border-radius:12px"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>${t('OT នៅថ្ងៃទី', 'OT on')} ${esc(dm(day))}</b><div class="hint" style="margin:2px 0">${rows.length} ${t('សំណើ', 'requests')} · ${esc(rows.length ? (rows[0].hol || '') : '')}</div></div><button type="button" class="btn" id="dcClose">✕</button></div>
        <div class="oa-tw"><table class="oa-t"><thead><tr><th>${t('ឈ្មោះ', 'Name')}</th><th>${t('តួនាទី', 'Title')}</th><th>${t('ម៉ោង', 'Time')}</th><th class="n">${t('ម៉ោង OT', 'OT h')}</th><th>${t('ស្ថានភាព', 'Status')}</th><th>${t('មូលហេតុ', 'Reason')}</th></tr></thead><tbody>${rows.map(x => `<tr style="${x.id === M.person ? 'background:#fff7d6;font-weight:600' : ''}"><td>${esc(nameOf(x.id).name || x.id)}</td><td>${esc(nameOf(x.id).title || '')}</td><td>${esc(x.from)} – ${esc(x.to)}</td><td class="n">${hrs(x.hours)}</td><td>${chip(stCls(x.status), x.status)}</td><td>${esc(x.reason)}</td></tr>`).join('')}</tbody>
        <tfoot><tr style="font-weight:700"><td colspan="3">${t('សរុប (មិនរាប់បដិសេធ)', 'Total (not rejected)')}</td><td class="n">${hrs(tot)}</td><td colspan="2"></td></tr></tfoot></table></div></div>`;
      document.body.appendChild(box);
      box.querySelector('#dcClose').onclick = () => box.remove();
      box.onclick = e => { if (e.target === box) box.remove(); };
    });
    $('#pDl').onclick = async () => {
      try {
        await needXlsx();
        const rows = [['Date', 'From', 'To', 'OT h', 'Type', 'Status', 'Reason', 'Reject reason', 'Fingerprint out', 'Last 1st scale-in', 'Plate', 'Ticket no.', 'Scale-in vs OT end', 'Last delivery step']].concat(days.map(x => [dmy(x.date), x.from, x.to, +x.hours || 0, x.mult, x.status, x.reason, x.rej || '', x.fp || '', x.sc || '', x.plate || '', x.ticket || '', x.cmp || '', x.step ? x.step + ' ' + stepAt(x.stepMs) : '']));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'OT');
        XLSX.writeFile(wb, 'OT ' + (p.name || M.person) + ' ' + d.cycle.key + (M.pf ? ' ' + M.pf : '') + '.xlsx');
      } catch (e) { toast(e.message); }
    };
    const decide = async (reqId, decision, reason) => {
      document.querySelectorAll('[data-dec]').forEach(x => { x.disabled = true; });
      try { await api('otMonthDecide', { reqId, decision, reason: reason || '' }); }
      catch (e) { toast(e.message); }
      refreshBadge();
      loadMonth();
    };
    document.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => {
      if (b.dataset.dec === 'approve' && !b.dataset.chg) return decide(b.dataset.req, 'approve');
      const chg = !!b.dataset.chg, toApprove = b.dataset.dec === 'approve';
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:50';
      box.innerHTML = `<div class="card" style="background:var(--card,#fff);max-width:360px;width:100%;padding:16px;border-radius:12px">
        <b>${chg ? (toApprove ? t('ប្តូរទៅ អនុម័ត', 'Change to Approved') : t('ប្តូរទៅ បដិសេធ', 'Change to Rejected')) + ' · ' + t('សូមសរសេរមូលហេតុ', 'please type why') : t('មូលហេតុបដិសេធ', 'Reason for rejecting')}</b>
        <textarea class="in" id="rjWhy" maxlength="200" rows="3" style="width:100%;margin:8px 0" placeholder="${chg ? t('តម្រូវ', 'Required') : t('ជាជម្រើស', 'Optional')}"></textarea>
        <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="rjNo">${t('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" id="rjOk">${chg ? (toApprove ? t('អនុម័ត', 'Approve') : t('បដិសេធ', 'Reject')) : t('បដិសេធ', 'Reject')}</button></div></div>`;
      document.body.appendChild(box);
      box.querySelector('#rjWhy').focus();
      box.querySelector('#rjNo').onclick = () => box.remove();
      box.querySelector('#rjOk').onclick = () => { const w = box.querySelector('#rjWhy').value; if (chg && w.trim().length < 3) { box.querySelector('#rjWhy').style.borderColor = '#c62828'; return; } box.remove(); decide(b.dataset.req, b.dataset.dec, w); };
    });
  }

  // ---------- 🧮 HR check and print-out ----------
  const ckKey = () => 'otchk2:' + C.cycle + '|' + C.dept + '|' + C.fn + '|' + C.sub;
  let tickT = 0;
  function startTick() {   // seconds counter while the server answers (Kim, 9 Dec 2026: "still slow")
    clearInterval(tickT); const t0 = Date.now();
    tickT = setInterval(() => { const el = $('#cTick'); if (!el || !C.loading) { clearInterval(tickT); return; } const n = Math.round((Date.now() - t0) / 1000); el.textContent = n + ' s' + (n > 25 ? ' · ' + t('ម៉ាស៊ីនមេយឺតខុសធម្មតា', 'the server is slow; Code.gs may need a New version') : ''); }, 1000);
  }
  function loadCheck(fresh) {
    C.fresh = !!fresh; C.loading = true; startTick();
    const q = { cycle: C.cycle, dept: C.dept, fn: C.fn, sub: C.sub }, seq = C.seq = (C.seq || 0) + 1;   // only the answer for the latest choice is used (Kim, 22 Dec 2026)
    try { const c = !C.data && localStorage.getItem(ckKey()); if (c) { C.data = JSON.parse(c); C.cycle = C.data.cycle.key; if (scr === 'check') setTimeout(renderCheck, 0); } } catch (e) { /* no cache */ }   // show the last result at once, refresh behind it
    return api('otMonthCheck', Object.assign({ fresh: C.fresh ? 1 : 0 }, q)).then(d => { if (seq !== C.seq) return; C.data = d; C.at = Date.now(); C.cycle = d.cycle.key; C.err = ''; try { localStorage.setItem('otchk2:' + d.cycle.key + '|' + q.dept + '|' + q.fn + '|' + q.sub, JSON.stringify(d)); localStorage.setItem('otchk2:|' + q.dept + '|' + q.fn + '|' + q.sub, JSON.stringify(d)); } catch (e) { /* too big */ } })
      .catch(e => { if (seq === C.seq) C.err = e.message; })
      .finally(() => { if (seq !== C.seq) return; C.loading = false; if (scr === 'check') renderCheck(); else if (scr === 'print') renderPrint(); else if (scr === 'flag') renderFlag(); });
  }
  const KIND = { check: ['bad', 'ឆ្លងម៉ោង', 'Crosses 10 PM/5 AM'], overlap: ['bad', 'ជាន់គ្នា', 'Overlap'], long: ['warn', 'ថ្ងៃវែង', 'Long day'], pending: ['warn', 'រង់ចាំ', 'Pending'] };
  function renderCheck() {
    if (!signedIn()) return needSignIn(renderCheck);
    if (!canCheck()) return H.back();
    const d = C.data;
    if (!C.loading && !C.err && (!d || Date.now() - (C.at || 0) > 90000)) loadCheck();   // shows what it has now, refreshes behind it
    const mg = d ? d.managers : [], ok = mg.filter(m => m.confirm.state === 'confirmed').length;
    const issues = d ? d.issues : [];
    const bySec = {};
    mg.forEach(m => { (bySec[m.section || '—'] = bySec[m.section || '—'] || []).push(m); });
    const pill = m => m.confirm.state === 'confirmed' ? chip('ok', t('បានបញ្ជាក់', 'Confirmed')) : m.confirm.state === 'changed' ? chip('warn', t('មានការកែ', 'Changed')) : m.pending ? chip('warn', t('រង់ចាំ Telegram', 'Pending')) : chip('', t('មិនទាន់បញ្ជាក់', 'Not confirmed'));
    show(`<div class="oa-top">${backBtn('mBack')}<h2>🧮 ${t('ពិនិត្យ OT', 'OT check')}</h2>
        <span style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end">${d ? `<button type="button" class="btn ok sm" id="cPrint">🖨 ${t('តារាងបោះពុម្ព', 'Print-out')}</button><button type="button" class="btn sm" id="cXl">⬇ Excel</button><button type="button" class="btn sm" id="cSheet">📄 ${t('បង្កើត OT Report', 'Create OT Report')}</button>` : ''}</span>
        <button type="button" class="btn sm" id="cRef">${C.loading ? '<span class="sp"></span>' : '↻'}</button></div>
      ${C.err ? `<div class="alert bad">${esc(C.err)}</div>` : ''}
      ${d && d.ms ? `<p class="hint">⏱ ${Math.round(d.ms.total || 0)} ms (server: people ${Math.round(d.ms.people || 0)}, setting ${Math.round((d.ms.setting || 0) - (d.ms.people || 0))}, rows ${Math.round((d.ms.total || 0) - (d.ms.rowsStart || 0))}) · ${t('បើកពីទិន្នន័យចុងក្រោយភ្លាម', 'opens from the last saved result')}</p>` : ''}
      <div class="field">${d ? cycleSel('cCycle', d.cycles, d.cycle.key) : ''}</div>
      <div class="row2">
        <div class="field"><select class="in" id="cDept"><option value="">${t('ដេប៉ាតឺម៉ង់', 'Department')}: ${t('ទាំងអស់', 'All')}</option>${(d ? d.depts : []).map(x => `<option${x === C.dept ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
        <div class="field"><select class="in" id="cFn"><option value="">${t('មុខងារ', 'Function')}: ${t('ទាំងអស់', 'All')}</option>${(d ? d.fns || [] : []).map(x => `<option${x === C.fn ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
        <div class="field"><select class="in" id="cSub"><option value="">${t('មុខងារក្រោម', 'Sub-function')}: ${t('ទាំងអស់', 'All')}</option>${(d ? d.subs || [] : []).map(x => `<option${x === C.sub ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      </div>
      ${!d ? (C.err ? '' : spin + '<p class="hint center" id="cTick"></p>') : `
      <div class="oa-kpis">
        <div class="oa-kpi"><span>${t('អ្នកគ្រប់គ្រងបានបញ្ជាក់', 'Managers confirmed')}</span><b>${ok} / ${mg.length}</b></div>
        <div class="oa-kpi"><span>${t('ម៉ោង OT', 'OT hours')}</span><b>${hrs(mg.reduce((s, m) => s + m.hours, 0))}</b></div>
        <div class="oa-kpi${issues.length ? ' warn' : ''}"><span>${t('ត្រូវពិនិត្យ', 'To check')}</span><b>${issues.length}</b></div>
        <div class="oa-kpi"><span>${t('បុគ្គលិកក្នុងតារាង', 'People in the list')}</span><b>${d.print.length}</b></div>
      </div>
      <div class="oa-grid">
        <section class="card"><h2>👥 ${t('អ្នកគ្រប់គ្រងតាមផ្នែក', 'Managers by section')}</h2>
          ${Object.keys(bySec).sort().map(s => `<div class="tm-sec" style="margin-top:8px">${esc(s)}</div>${bySec[s].map(m => `<div class="oa-li" data-mg="${esc(m.name)}" style="cursor:pointer"><span class="grow"><b>${esc(m.name)}</b><small>${m.staff} ${t('នាក់', 'staff')} · ${hrs(m.hours)} h</small></span>${pill(m)}</div>`).join('')}`).join('') || `<p class="hint">${t('មិនមានទិន្នន័យ', 'No data')}</p>`}
        </section>
        <section class="card"><h2>⚠ ${t('ត្រូវពិនិត្យ', 'To check')} (${issues.length})</h2>
          ${issues.slice(0, 60).map((x, ix) => `<div class="oa-li" data-fi="${ix}" style="cursor:pointer"><span class="grow"><b>${esc(x.name)} · ${esc(dm(x.date))}</b><small>${esc(x.from)} – ${esc(x.to)} · ${hrs(x.hours)} h · ${esc(x.mgr || '')}<br>${esc(x.msg)}</small></span>${chip(KIND[x.kind][0], t(KIND[x.kind][1], KIND[x.kind][2]))}</div>`).join('') || `<p class="hint">${t('គ្មានអ្វីត្រូវពិនិត្យ ✓', 'Nothing to check ✓')}</p>`}
          ${issues.length > 60 ? `<p class="hint">${t('បង្ហាញ 60 ដំបូង', 'Showing the first 60')}</p>` : ''}
          ${issues.length ? `<button type="button" class="btn" id="cCopy" style="width:100%;margin-top:10px">📋 ${t('ចម្លងសារសម្រាប់អ្នកគ្រប់គ្រង', 'Copy message for the managers')}</button>` : ''}
        </section>
      </div>
      <p class="hint" id="cSheetMsg"></p>
      ${d && d.ms ? `<p class="hint" style="opacity:.6">⏱ ${(d.ms.total / 1000).toFixed(1)}s (people ${(d.ms.people / 1000).toFixed(1)} · settings ${((d.ms.setting - d.ms.people) / 1000).toFixed(1)} · OT ${((d.ms.total - d.ms.rowsStart) / 1000).toFixed(1)})</p>` : ''}
      <p class="hint">${t('កែម៉ោង ឬស្ថានភាពនៅ របាយការណ៍ › ចុចលើជួរ។ អ្នកគ្រប់គ្រងត្រូវបញ្ជាក់ម្តងទៀតបន្ទាប់ពីការកែ។', 'Fix hours or status in Report: tap the row. The manager then confirms again.')}</p>`}`, renderCheck, 'check');
    $('#mBack').onclick = () => H.back();
    document.querySelectorAll('[data-fi]').forEach(el => el.onclick = () => { C.fk = ''; C.fi = C.data.issues.indexOf(issues[+el.dataset.fi]); renderFlag(); });
    document.querySelectorAll('[data-mg]').forEach(el => el.onclick = () => { C.mg = el.dataset.mg; renderMgr(); });
    $('#cRef').onclick = () => { C.err = ''; loadCheck(true); renderCheck(); };
    if ($('#cCycle')) $('#cCycle').onchange = e => { C.cycle = e.target.value; C.data = null; C.err = ''; loadCheck(); renderCheck(); };
    if ($('#cDept')) $('#cDept').onchange = e => { C.dept = e.target.value; C.fn = ''; C.sub = ''; C.data = null; C.err = ''; loadCheck(); renderCheck(); };
    if ($('#cFn')) $('#cFn').onchange = e => { C.fn = e.target.value; C.sub = ''; C.data = null; C.err = ''; loadCheck(); renderCheck(); };
    if ($('#cSub')) $('#cSub').onchange = e => { C.sub = e.target.value; C.data = null; C.err = ''; loadCheck(); renderCheck(); };
    if ($('#cCopy')) $('#cCopy').onclick = copyMessage;
    if ($('#cPrint')) $('#cPrint').onclick = () => renderPrint();
    if ($('#cXl')) $('#cXl').onclick = excel;
    if ($('#cSheet')) $('#cSheet').onclick = makeSheet;
  }
  async function makeSheet() {
    const b = $('#cSheet'), msg = $('#cSheetMsg');
    b.disabled = true; msg.textContent = '⏳ ' + t('កំពុងរៀបចំ… (ប្រហែល 20 វិនាទី)', 'Preparing… (about 20 seconds)');
    try {
      const r = await api('otMonthSheet', { cycle: ($('#cCycle') || {}).value || C.cycle, dept: $('#cDept') ? $('#cDept').value : C.dept, fn: $('#cFn') ? $('#cFn').value : C.fn, sub: $('#cSub') ? $('#cSub').value : C.sub });   // exactly what the two selectors show now
      const bin = atob(r.xlsx), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a'); a.href = url; a.download = r.name.replace(/[\\/:*?"<>|]/g, '-') + '.xlsx'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      msg.textContent = '✅ ' + r.people + ' ' + t('នាក់', 'people') + ' · ' + r.rows + ' ' + t('ជួរ', 'rows') + ' · ' + t('បានទាញយក', 'downloaded');
    } catch (e) { msg.textContent = '❌ ' + e.message; }
    b.disabled = false;
  }
  async function copyMessage() {
    const d = C.data, by = {};
    d.issues.forEach(x => { (by[x.mgr || '(no manager)'] = by[x.mgr || '(no manager)'] || []).push(x); });
    const txt = 'OT ' + d.cycle.name + ' (' + dmy(d.cycle.start) + ' – ' + dmy(d.cycle.end) + ')\n' + Object.keys(by).sort().map(m => '\n' + m + ':\n' + by[m].map(x => '- ' + dm(x.date) + ' ' + x.name + ' ' + x.from + '–' + x.to + ': ' + x.msg).join('\n')).join('\n');
    try { await navigator.clipboard.writeText(txt); toast(t('បានចម្លង ✓', 'Copied ✓')); } catch (e) { toast(t('ចម្លងមិនបាន', 'Could not copy')); }
  }

  // The two pages of the template: OT Print Out (one row per person) and Summary (per section).
  function summary(print) {
    const o = {};
    print.forEach(r => { const k = r.section || '—'; const s = o[k] || (o[k] = { section: k, dept: r.dept, prev: [0, 0, 0], cur: [0, 0, 0] }); for (let i = 0; i < 3; i++) { s.prev[i] += r.prev[i]; s.cur[i] += r.cur[i]; } });
    return Object.keys(o).sort().map(k => o[k]);
  }
  const sum3 = a => a[0] + a[1] + a[2];
  const LOGO = new URL('../icons/isi-steel-logo.png', location.href).href;
  function renderPrint() {
    if (!C.data) return renderCheck();
    const d = C.data, pr = d.print, sm = summary(pr);
    const pm = d.prev ? d.prev.name.split(' ')[0].slice(0, 3) + '-' + d.prev.key.slice(0, 4) : '', cm = d.cycle.name.split(' ')[0].slice(0, 3) + '-' + d.cycle.key.slice(0, 4);
    const tot = pr.reduce((s, r) => { for (let i = 0; i < 3; i++) { s.p[i] += r.prev[i]; s.c[i] += r.cur[i]; } return s; }, { p: [0, 0, 0], c: [0, 0, 0] });
    const title = 'List of ' + (d.dept || 'All departments') + ' OT in ' + d.cycle.name.replace(' ', '-');
    const missing = pr.length && !pr.some(r => r.hired) && !pr.some(r => r.rank);
    const sig = `<div class="mp-sign"><div><b>${t('រៀបចំដោយ', 'Prepared by')}</b><input class="mp-in" id="sPrep" value="${esc(sign.prep)}" placeholder="${t('ឈ្មោះ', 'Name')}"><input class="mp-in" id="sPrepP" value="${esc(sign.prepPos)}" placeholder="${t('តួនាទី', 'Title')}"><span>${t('កាលបរិច្ឆេទ', 'Date')}: ……-……-${d.cycle.end.slice(0, 4)}</span></div>
      <div><b>${t('ត្រួតពិនិត្យដោយ', 'Verified by')}</b><input class="mp-in" id="sChk" value="${esc(sign.checkName)}" placeholder="${t('ឈ្មោះ', 'Name')}"><input class="mp-in" id="sChkP" value="${esc(sign.checkPos)}" placeholder="${t('តួនាទី', 'Title')}"><span>${t('កាលបរិច្ឆេទ', 'Date')}: ……-……-${d.cycle.end.slice(0, 4)}</span></div>
      <div><b>${t('អនុម័តដោយ', 'Approved by')}</b><input class="mp-in" id="sApp" value="${esc(sign.apprName)}" placeholder="${t('ឈ្មោះ', 'Name')}"><input class="mp-in" id="sAppP" value="${esc(sign.apprPos)}" placeholder="${t('តួនាទី', 'Title')}"><span>${t('កាលបរិច្ឆេទ', 'Date')}: ……-……-${d.cycle.end.slice(0, 4)}</span></div>
      <div><b>${t('អនុម័តដោយ', 'Approved by')}</b><input class="mp-in" id="sApp2" value="${esc(sign.appr2Name)}" placeholder="${t('ឈ្មោះ', 'Name')}"><input class="mp-in" id="sApp2P" value="${esc(sign.appr2Pos)}" placeholder="${t('តួនាទី', 'Title')}"><span>${t('កាលបរិច្ឆេទ', 'Date')}: ……-……-${d.cycle.end.slice(0, 4)}</span></div></div>`;
    show(`<div class="oa-top oa-noprint">${backBtn('mBack')}<h2>🖨 ${t('តារាងបោះពុម្ព', 'Print-out')}</h2></div>
      ${missing ? `<div class="alert warn oa-noprint">${t('បញ្ជីបុគ្គលិកមិនទាន់មាន Hired Date, Job Rank ទេ (ជួរចុងក្រោយ)។ បំពេញក្នុង Master Data › Employee List។', 'Employee List has no Hired Date or Job Rank yet (last columns). Fill them in Master Data › Employee List.')}</div>` : ''}
      <div class="oa-btns oa-noprint" style="margin-bottom:10px"><button type="button" class="btn ok" id="pPrint">🖨 ${t('បោះពុម្ព / PDF', 'Print / PDF')}</button><button type="button" class="btn" id="pXl">⬇ Excel</button><button type="button" class="btn" id="pEdit">✏️ ${t('កែរបាយការណ៍', 'Edit report')}</button></div>
      <div class="mp-sheet">
        <div style="position:relative;min-height:46px"><img src="${LOGO}" alt="ISI STEEL" style="position:absolute;left:0;top:0;height:44px;width:115px;object-fit:contain"><h3 class="mp-t" style="padding-top:2px">ISI STEEL CO., LTD.</h3><div class="mp-t2">${esc(title)}</div></div>
        <div class="oa-tw"><table class="oa-t mp-tab" data-nosort>
          <thead><tr><th rowspan="2">Nº</th><th rowspan="2">Emp-ID</th><th rowspan="2">Name (EN)</th><th rowspan="2">Department</th><th rowspan="2">Function</th><th rowspan="2">Position</th><th rowspan="2">Job-Rank</th><th rowspan="2">Hired Date</th><th colspan="3">${esc(pm)}</th><th colspan="3">${esc(cm)}</th><th rowspan="2">Total</th></tr>
            <tr><th>1</th><th>1.5</th><th>2</th><th>1</th><th>1.5</th><th>2</th></tr></thead>
          <tbody>${pr.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.id)}</td><td>${esc(r.name)}</td><td>${esc(r.dept)}</td><td>${esc(r.section || r.fn)}</td><td>${esc(r.position)}</td><td>${esc(r.rank)}</td><td>${esc(dmy(r.hired))}</td>${r.prev.map(v => `<td class="n">${cell(v)}</td>`).join('')}${r.cur.map(v => `<td class="n">${cell(v)}</td>`).join('')}<td class="n"><b>${hrs(sum3(r.prev) + sum3(r.cur))}</b></td></tr>`).join('')
            || `<tr><td colspan="15" class="center">${t('គ្មាន OT', 'No OT')}</td></tr>`}</tbody>
          <tfoot><tr><td colspan="8">${t('សរុប', 'Total')}</td>${tot.p.concat(tot.c).map(v => `<td class="n">${cell(v)}</td>`).join('')}<td class="n">${hrs(sum3(tot.p) + sum3(tot.c))}</td></tr></tfoot></table></div>
        ${sig}
      </div>
      <div class="mp-sheet mp-break">
        <div style="position:relative;min-height:46px"><img src="${LOGO}" alt="ISI STEEL" style="position:absolute;left:0;top:0;height:44px;width:115px;object-fit:contain"><h3 class="mp-t" style="padding-top:2px">ISI STEEL CO., LTD.</h3><div class="mp-t2">Summary List of ${esc(d.dept || 'All departments')} OT in ${esc(d.cycle.name.replace(' ', '-'))}</div></div>
        <div class="oa-tw"><table class="oa-t mp-tab" data-nosort>
          <thead><tr><th rowspan="2">Nº</th><th rowspan="2">Department</th><th rowspan="2">Section</th><th colspan="3">${esc(pm)}</th><th colspan="3">${esc(cm)}</th><th rowspan="2">Total Amount</th></tr><tr><th>1</th><th>1.5</th><th>2</th><th>1</th><th>1.5</th><th>2</th></tr></thead>
          <tbody>${sm.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.dept)}</td><td>${esc(s.section)}</td>${s.prev.concat(s.cur).map(v => `<td class="n">${cell(v)}</td>`).join('')}<td class="n"><b>${hrs(sum3(s.prev) + sum3(s.cur))}</b></td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="3">Grand Total:</td>${tot.p.concat(tot.c).map(v => `<td class="n">${cell(v)}</td>`).join('')}<td class="n">${hrs(sum3(tot.p) + sum3(tot.c))}</td></tr></tfoot></table></div>
        ${sig.replace(/id="s/g, 'id="s2')}
      </div>`, renderPrint, 'print');
    $('#mBack').onclick = () => renderCheck();
    $('#pPrint').onclick = () => window.print();
    $('#pXl').onclick = excel;
    $('#pEdit').onclick = () => editReport(d.cycle.name);
    const keep = () => {
      const g = id => ($('#' + id) ? $('#' + id).value.trim() : '');
      sign = { prep: g('sPrep'), prepPos: g('sPrepP'), checkName: g('sChk'), checkPos: g('sChkP'), apprName: g('sApp'), apprPos: g('sAppP'), appr2Name: g('sApp2'), appr2Pos: g('sApp2P') };
      set(SIGN, JSON.stringify(sign));
    };
    $$('.mp-in').forEach(el => el.oninput = () => { keep(); const twin = $('#' + (el.id.startsWith('s2') ? 's' + el.id.slice(2) : 's2' + el.id.slice(1))); if (twin) twin.value = el.value; });
  }
  // Editable report in its own page (Kim, 9 Dec 2026): like the Stock report, pick landscape or portrait, click any text to edit it, then print / PDF.
  function editReport(name) {
    const w = window.open('', '_blank');
    if (!w) { toast(t('សូមអនុញ្ញាត pop-up', 'Please allow pop-ups')); return; }
    const clone = $$('.mp-sheet').map(el => { const c = el.cloneNode(true); c.querySelectorAll('input').forEach(i => { const sp = document.createElement('div'); sp.className = 'mp-in'; sp.textContent = i.value || i.placeholder || ''; i.replaceWith(sp); }); return c.outerHTML; }).join('');
    const css = '*{box-sizing:border-box}body{margin:0;background:#e9edf2;font-family:"Noto Sans Khmer",Arial,sans-serif;color:#000}'
      + '.bar{position:sticky;top:0;z-index:5;background:#011e41;color:#fff;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 16px}'
      + '.bar button,.bar select{font:inherit;font-size:14px;font-weight:700;padding:8px 12px;border:0;border-radius:10px;cursor:pointer;background:#e5e9ef;color:#011e41}.bar .on{background:#61cbf4}'
      + '.page{background:#fff;max-width:1123px;margin:14px auto;padding:24px 28px;box-shadow:0 6px 24px rgba(0,0,0,.15)}'
      + '.mp-sheet{padding:0;margin:0 0 30px}.mp-t{text-align:center;margin:0;font-size:18px}.mp-t2{text-align:center;margin:2px 0 10px;font-weight:700;font-size:14px}'
      + '.mp-tab{width:100%;border-collapse:collapse;font-size:var(--fs,11px)}.mp-tab th,.mp-tab td{border:1px solid #444;padding:3px 5px;background:#fff;white-space:nowrap}.mp-tab th{background:#f2f2f2;text-align:center}.mp-tab .n{text-align:right}.mp-tab tfoot td{font-weight:700}'
      + '.oa-tw{overflow:auto}.mp-sign{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-top:36px;text-align:left}.mp-sign>div{display:flex;flex-direction:column;gap:4px}.mp-in{border-bottom:1px dotted #888;text-align:left;padding:2px;min-height:18px}.mp-sign span{font-size:11px;margin-top:6px}'
      + '[contenteditable]:focus{outline:2px solid #61cbf4}'
      + '@media print{.bar{display:none}body{background:#fff}.page{box-shadow:none;margin:0;padding:0;max-width:none}.mp-break{page-break-before:always}.mp-sheet{display:flex;flex-direction:column;min-height:188mm}.mp-sign{margin-top:auto}}';
    const js = "(function(){var $=function(s){return document.querySelector(s)};var OR='l';try{OR=localStorage.getItem('ot_rpt_orient')||'l'}catch(e){}"
      + "function setOr(v){OR=v;try{localStorage.setItem('ot_rpt_orient',v)}catch(e){}$('#oriS').textContent=v==='p'?'@page{size:A4 portrait;margin:10mm}.page{max-width:794px}':'@page{size:A4 landscape;margin:10mm}';$('#oL').className=v==='p'?'':'on';$('#oP').className=v==='p'?'on':''}"
      + "$('#oL').onclick=function(){setOr('l')};$('#oP').onclick=function(){setOr('p')};setOr(OR);"
      + "$('#fs').onchange=function(){document.body.style.setProperty('--fs',this.value+'px')};"
      + "$('#b').onmousedown=function(e){e.preventDefault();document.execCommand('bold')};"
      + "$('#pg').onpaste=function(e){e.preventDefault();document.execCommand('insertText',false,(e.clipboardData||window.clipboardData).getData('text'))};"
      + "$('#pdf').onclick=function(){print()};})();";
    w.document.open();
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OT ' + esc(name) + '</title><style>' + css + '</style><style id="oriS"></style><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Khmer:wght@400;700&display=swap" rel="stylesheet"></head><body>'
      + '<div class="bar"><b>✏️ ' + t('កែរបាយការណ៍ OT', 'Edit OT report') + ' · ' + t('ចុចលើអក្សរដើម្បីកែ', 'click any text to edit') + '</b><span style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="oL">▭ ' + t('ផ្តេក', 'Landscape') + '</button><button type="button" id="oP">▯ ' + t('បញ្ឈរ', 'Portrait') + '</button><select id="fs"><option value="9">9 px</option><option value="10">10 px</option><option value="11" selected>11 px</option><option value="12">12 px</option><option value="13">13 px</option></select><button type="button" id="b">B</button><button type="button" id="pdf">⬇ PDF / 🖨</button></span></div>'
      + '<div class="page" id="pg" contenteditable="true">' + clone + '</div><script>' + js + '</' + 'script></body></html>');
    w.document.close();
  }
  // ---------- one flag in detail, with Previous / Next (Kim, 12 Dec 2026) ----------
  const tmin = s => { const m = /(\d+):(\d+)\s*(AM|PM)?/i.exec(String(s || '')); if (!m) return null; let h = +m[1] % 12; if ((m[3] || '').toUpperCase() === 'PM') h += 12; if (!m[3]) h = +m[1]; return h * 60 + +m[2]; };
  function renderMgr() {   // one manager's detail (Kim, 14 Dec 2026: "allow click to see details")
    const d = C.data, m = d && d.managers.find(z => z.name === C.mg);
    if (!m) return renderCheck();
    const mine = d.issues.filter(i => i.mgr === m.name), ppl = d.print.filter(p => p.mgr === m.name && p.cur[0] + p.cur[1] + p.cur[2] > 0);
    const st = m.confirm.state === 'confirmed' ? chip('ok', t('បានបញ្ជាក់', 'Confirmed')) : m.confirm.state === 'changed' ? chip('warn', t('មានការកែ', 'Changed')) : m.pending ? chip('warn', t('រង់ចាំ Telegram', 'Pending')) : chip('', t('មិនទាន់បញ្ជាក់', 'Not confirmed'));
    show(`<div class="oa-top">${backBtn('mBack')}<h2>${esc(m.name)}</h2></div>
      <p class="hint">${esc(m.section || '')} ${st}</p>
      <div class="oa-kpis">
        <div class="oa-kpi"><span>${t('បុគ្គលិក', 'Staff')}</span><b>${m.staff}</b></div>
        <div class="oa-kpi"><span>${t('ម៉ោង OT', 'OT hours')}</span><b>${hrs(m.hours)}</b></div>
        <div class="oa-kpi${mine.length ? ' warn' : ''}"><span>${t('ត្រូវពិនិត្យ', 'To check')}</span><b>${mine.length}</b></div>
      </div>
      <section class="card"><h2>👥 ${t('បុគ្គលិក', 'People')} (${ppl.length})</h2>
        <div class="oa-tw"><table class="oa-t"><thead><tr><th>${t('ឈ្មោះ', 'Name')}</th><th>${t('មុខតំណែង', 'Title')}</th><th class="n">✅</th><th class="n">⏳</th><th class="n">❌</th><th class="n">${t('សរុប', 'Total')}</th></tr></thead>
        <tbody>${ppl.map(p => { const z = p.st || [0, 0, 0]; return `<tr><td>${esc(p.name)}</td><td>${esc(p.position || '')}</td><td class="n">${hrs(z[0])}</td><td class="n">${hrs(z[1])}</td><td class="n">${hrs(z[2])}</td><td class="n"><b>${hrs(p.cur[0] + p.cur[1] + p.cur[2])}</b></td></tr>`; }).join('') || `<tr><td colspan="6" class="center">${t('គ្មាន OT', 'No OT')}</td></tr>`}</tbody></table></div>
        ${d.print.length && !d.print.some(p => p.st) ? `<p class="hint">${t('ត្រូវ re-paste Code.gs ដើម្បីបង្ហាញបុគ្គលិក', 'Re-paste Code.gs to show the people')}</p>` : ''}
      </section>
      <section class="card"><h2>⚠ ${t('ត្រូវពិនិត្យ', 'To check')} (${mine.length})</h2>
        ${mine.map(x => `<div class="oa-li" data-fi="${d.issues.indexOf(x)}" style="cursor:pointer"><span class="grow"><b>${esc(x.name)} · ${esc(dm(x.date))}</b><small>${esc(x.from)} – ${esc(x.to)} · ${hrs(x.hours)} h<br>${esc(x.msg)}</small></span>${chip(KIND[x.kind][0], t(KIND[x.kind][1], KIND[x.kind][2]))}</div>`).join('') || `<p class="hint">${t('គ្មានអ្វីត្រូវពិនិត្យ ✓', 'Nothing to check ✓')}</p>`}
      </section>`, renderMgr, 'mgr');
    $('#mBack').onclick = () => renderCheck();
    document.querySelectorAll('[data-fi]').forEach(el => el.onclick = () => { C.fk = ''; C.fi = +el.dataset.fi; renderFlag(); });
  }
  const FEXP = {
    overlap: ['Two requests of this person at the same time on this day, so the hours would count twice. Reject or correct one of them.', 'សំណើពីរនៃអ្នកនេះនៅម៉ោងជាន់គ្នាក្នុងថ្ងៃតែមួយ ម៉ោងនឹងរាប់ពីរដង។ សូមបដិសេធ ឬកែមួយ។'],
    long: ['All OT of this person on this day adds up to more than 12 hours. Probably a double entry: the manager should confirm.', 'OT សរុបក្នុងថ្ងៃនេះលើស ១២ ម៉ោង។ ប្រហែលជាបញ្ចូលស្ទួន អ្នកគ្រប់គ្រងគួរបញ្ជាក់។'],
    check: ['The request runs through 10 PM or 5 AM, where the rate changes. It must be split into two requests.', 'សំណើឆ្លងកាត់ម៉ោង ១០ យប់ ឬ ៥ ព្រឹក ដែលអត្រាប្តូរ។ ត្រូវបំបែកជាពីរ។'],
    pending: ['Still waiting for the manager to approve or reject.', 'នៅរង់ចាំអ្នកគ្រប់គ្រងអនុម័ត ឬបដិសេធ។']
  };
  function renderFlag() {
    const all = (C.data && C.data.issues) || [];
    const list = all.filter(x => !C.fk || x.kind === C.fk);
    let pos = list.indexOf(all[C.fi]);
    if (pos < 0) { pos = 0; C.fi = list.length ? all.indexOf(list[0]) : -1; }
    const x = list[pos];
    const kinds = [['', t('ទាំងអស់', 'All')]].concat(Object.keys(KIND).map(k => [k, t(KIND[k][1], KIND[k][2])]));
    const chips = kinds.map(k => `<button type="button" class="btn sm${C.fk === k[0] ? ' ok' : ''}" data-fk="${k[0]}">${k[1]} (${k[0] ? all.filter(i => i.kind === k[0]).length : all.length})</button>`).join(' ');
    if (!x) {
      show(`<div class="oa-top">${backBtn('mBack')}<h2>⚠ ${t('ត្រូវពិនិត្យ', 'To check')}</h2></div><div style="display:flex;flex-wrap:wrap;gap:6px">${chips}</div><p class="hint">${t('គ្មានអ្វីត្រូវពិនិត្យ ✓', 'Nothing to check ✓')}</p>`, renderFlag, 'flag');
    } else {
      const rows = (x.day && x.day.length ? x.day : [{ reqId: x.reqId, from: x.from, to: x.to, hours: x.hours, status: x.status }]);
      const seg = rows.map(r => { const a = tmin(r.from); let b = tmin(r.to); if (a == null || b == null) return null; if (b <= a) b += 1440; return { r, a, b }; }).filter(Boolean);
      const lo = Math.max(0, Math.floor(Math.min.apply(null, seg.map(z => z.a).concat([840])) / 60) - 1), hi = Math.min(48, Math.ceil(Math.max.apply(null, seg.map(z => z.b).concat([1200])) / 60) + 1), span = (hi - lo) * 60;
      const lab = []; for (let h = lo; h <= hi; h += 2) lab.push(`<span style="position:absolute;left:${((h - lo) * 60 / span * 100).toFixed(1)}%;transform:translateX(-50%)">${h % 12 || 12}${h % 24 < 12 ? 'a' : 'p'}</span>`);
      const total = rows.reduce((a, r) => a + (+r.hours || 0), 0);
      const bar = z => {
        const hot = z.r.reqId === x.reqId;
        return `<div style="display:grid;grid-template-columns:100px 1fr;gap:8px;align-items:center;margin:6px 0"><div style="font-size:12px"><b>${esc(z.r.reqId || '')}</b><br><span style="opacity:.7">${esc(z.r.status || '')} · ${hrs(z.r.hours)} h</span></div><div style="position:relative;height:26px;background:rgba(11,74,162,.1);border-radius:6px"><div style="position:absolute;top:3px;height:20px;left:${((z.a - lo * 60) / span * 100).toFixed(1)}%;width:${((z.b - z.a) / span * 100).toFixed(1)}%;border-radius:6px;background:${hot ? '#b3261e' : '#0b4aa2'};color:#fff;font-size:11px;padding:2px 6px;overflow:hidden;white-space:nowrap">${esc(z.r.from)}–${esc(z.r.to)}${hot ? ' ⚠' : ''}</div></div></div>`;
      };
      const ex = FEXP[x.kind] || ['', ''];
      show(`<div class="oa-top">${backBtn('mBack')}<h2>⚠ ${t('ត្រូវពិនិត្យ', 'To check')}</h2></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px">${chips}</div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 10px"><button type="button" class="btn" id="fFix" style="background:#b3261e;border-color:#b3261e;color:#fff;font-weight:700">✏️ ${t('ត្រូវកែ', 'Required to Fix')}</button><b style="flex:1;text-align:center">${pos + 1} / ${list.length}</b><button type="button" class="btn" id="fPrev"${pos <= 0 ? ' disabled' : ''}>‹ ${t('មុន', 'Previous')}</button><button type="button" class="btn ok" id="fNext"${pos >= list.length - 1 ? ' disabled' : ''}>${t('បន្ទាប់', 'Next')} ›</button></div>
        <section class="card"><h2>${esc(x.name)} · ${esc(dm(x.date))} ${chip(KIND[x.kind][0], t(KIND[x.kind][1], KIND[x.kind][2]))}</h2>
          <p class="hint">${esc(x.mgr || '')} · ${t('សរុបថ្ងៃនេះ', 'Total this day')}: <b>${hrs(total)} h</b></p>
          <p>${t(ex[1], ex[0])}</p>
          <div style="position:relative;height:16px;margin-left:108px;font-size:10px;opacity:.7">${lab.join('')}</div>
          ${seg.map(bar).join('')}
          <p class="hint">${t('ចុច «ត្រូវកែ» ដើម្បីកែ។', 'Press “Required to Fix” to change it.')}</p>
        </section>`, renderFlag, 'flag');
      $('#fFix').onclick = () => { if (window.OT_ADMIN && OT_ADMIN.fix) OT_ADMIN.fix(Object.assign({}, x, { approver: x.mgr }), () => { renderFlag(); loadCheck(); }); else toast(t('សូមកែនៅ របាយការណ៍', 'Fix it in Report')); };
      $('#fPrev').onclick = () => { C.fi = all.indexOf(list[pos - 1]); renderFlag(); };
      $('#fNext').onclick = () => { C.fi = all.indexOf(list[pos + 1]); renderFlag(); };
    }
    $('#mBack').onclick = () => renderCheck();
    document.querySelectorAll('[data-fk]').forEach(b => b.onclick = () => { C.fk = b.dataset.fk; const l = all.filter(i => !C.fk || i.kind === C.fk); C.fi = l.length ? all.indexOf(l[0]) : -1; renderFlag(); });
  }
  function needXlsx() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = '../vendor/xlsx.mini.min.js'; s.onload = ok; s.onerror = () => no(new Error('Excel tool did not load.')); document.head.appendChild(s); });
  }
  async function excel() {
    try {
      await needXlsx();
      const d = C.data, pr = d.print, sm = summary(pr);
      const pm = d.prev ? d.prev.name : 'Previous', cm = d.cycle.name;
      const head1 = ['Nº', 'Emp-ID', 'Name (EN)', 'Department', 'Function', 'Position', 'Job-Rank', 'Hired Date', pm + ' 1X', pm + ' 1.5X', pm + ' 2X', cm + ' 1X', cm + ' 1.5X', cm + ' 2X', 'Total'];
      const rows1 = pr.map((r, i) => [i + 1, r.id, r.name, r.dept, r.section || r.fn, r.position, r.rank, dmy(r.hired)].concat(r.prev, r.cur, [sum3(r.prev) + sum3(r.cur)]));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head1].concat(rows1)), 'OT Print Out');
      const head2 = ['Nº', 'Department', 'Section', pm + ' 1X', pm + ' 1.5X', pm + ' 2X', cm + ' 1X', cm + ' 1.5X', cm + ' 2X', 'Total Amount'];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head2].concat(sm.map((s, i) => [i + 1, s.dept, s.section].concat(s.prev, s.cur, [sum3(s.prev) + sum3(s.cur)])))), 'Summary');
      XLSX.writeFile(wb, 'OT ' + (d.dept || 'All') + ' ' + d.cycle.key + '.xlsx');
    } catch (e) { toast(e.message); }
  }

  window.OT_MONTH = { tiles };
})();
