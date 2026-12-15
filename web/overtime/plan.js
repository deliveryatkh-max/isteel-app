// Overtime › Plan OT (Kim, 9 Dec 2026): before the OT day a Supervisor lists who will work OT, from when to when, and why.
// The plan is the base to compare with the actual OT requests ("Plan vs actual" tab). Staff outside the plan follow the admin
// setting UNPLANNED_OT. Uses the signed-in session and the main iSteel API (Code.gs: otPlanInit, otPlanSave, otPlanCompare).
(function () {
  'use strict';

  const API = ((window.APP_CONFIG || {}).API_URL || '').trim();
  const TOKEN_KEY = 'fr_id_token', CAN = 'ot_plan_can_v1';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private mode or full */ } };
  const claims = () => { try { return JSON.parse(decodeURIComponent(escape(atob((get(TOKEN_KEY) || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } };
  const signedIn = () => { const c = claims(); return !!(API && c && c.exp * 1000 > Date.now() + 60000); };
  const hidden = k => !!(window.MENUS && MENUS.isOff('overtime', k));
  const p2 = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return ymd(d); };
  const hrs = n => { const v = Math.round((+n || 0) * 100) / 100; return v ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0'; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dm = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${+m[3]} ${MON[+m[2] - 1]}` : ''; };

  let H = null, scr = '';
  // P: the plan being edited. sel = people ticked, { id: { from, to } }.
  const P = { tab: 'plan', date: tomorrow(), reason: '', data: null, sel: {}, loading: false, busy: false, err: '', ok: '', defFrom: '17:00', defTo: '19:00' };
  const X = { from: ymd(new Date()), to: ymd(new Date()), data: null, loading: false, err: '' };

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

  const backBtn = id => `<button type="button" class="btn back oa-noprint" id="${id}">← ${t('ត្រឡប់', 'Back')}</button>`;
  const spin = `<p class="hint center" style="margin:18px 0"><span class="sp" style="display:inline-block;width:20px;height:20px;border:2.5px solid var(--accent);border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span></p>`;
  const chip = (cls, txt) => `<span class="tm-chip ${cls}">${esc(txt)}</span>`;
  function show(html, fn, name) { scr = name; if (H) H.enter(fn); $('#view').innerHTML = html; }
  function needSignIn(fn) {
    show(`${backBtn('pBack')}<section class="card"><div class="alert warn">🔐 ${t('សូមចូលគណនី (Sign in) នៅទំព័រដើមជាមុនសិន។', 'Please sign in on the home screen first.')}</div>
      <a class="btn ok big" href="../" style="margin-top:12px">${t('ទៅទំព័រដើម', 'Go to the home screen')}</a></section>`, fn, 'signin');
    $('#pBack').onclick = () => H.back();
  }

  // ---------- tile ----------
  function refreshCan() {
    if (!signedIn()) return Promise.resolve();
    return api('otPlanInit', { date: P.date }).then(d => {
      const had = get(CAN) === '1';
      set(CAN, '1');
      if (!had && H && H.onMenu && H.onMenu()) H.back();
    }).catch(e => { if (e.code === 'NOACCESS') { const had = get(CAN) === '1'; set(CAN, null); if (had && H && H.onMenu && H.onMenu()) H.back(); } });
  }
  function tiles(box, hooks) {
    H = hooks; scr = 'menu';
    if (!box || !signedIn()) return;
    if (get(CAN) === '1' && !hidden('plan')) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'mtile'; b.id = 'mPlan';
      b.innerHTML = `<span class="mi">🗒️</span><b>${t('គ្រោង OT', 'Plan Overtime')}</b><small>${t('ចុះបញ្ជីអ្នកធ្វើ OT មុនថ្ងៃ', 'List who works OT, before the day')}</small>`;
      b.onclick = () => { P.err = ''; P.ok = ''; P.tab = 'plan'; renderPlan(); };
      box.appendChild(b);
    }
    refreshCan();
  }

  // ---------- plan ----------
  function loadPlan() {
    P.loading = true;
    return api('otPlanInit', { date: P.date }).then(d => {
      P.data = d; P.err = '';
      P.sel = {};
      d.plans.forEach(r => { P.sel[r.id] = { from: r.from, to: r.to }; if (!P.reason) P.reason = r.reason; });
    }).catch(e => { P.err = e.message; })
      .finally(() => { P.loading = false; if (scr === 'plan') renderPlan(); });
  }
  const tabs = cur => `<div class="oa-btns" style="margin:6px 0 12px"><button type="button" class="btn sm${cur === 'plan' ? ' ok' : ''}" data-tab="plan">${t('គ្រោង OT', 'Plan')}</button><button type="button" class="btn sm${cur === 'month' ? ' ok' : ''}" data-tab="month">${t('ប្រចាំខែ', 'Month')}</button><button type="button" class="btn sm${cur === 'cmp' ? ' ok' : ''}" data-tab="cmp">${t('ផែនការ ទល់នឹង ជាក់ស្តែង', 'Plan vs actual')}</button></div>`;
  function wireTabs() { $$('[data-tab]').forEach(b => b.onclick = () => { P.tab = b.dataset.tab; P.tab === 'cmp' ? renderCompare() : P.tab === 'month' ? renderMonth() : renderPlan(); }); }

  function rowHtml(e) {
    const s = P.sel[e.id];
    return `<div class="oa-li pl-row" data-id="${esc(e.id)}" data-q="${esc((e.name + ' ' + (e.kh || '') + ' ' + e.id).toLowerCase())}" style="gap:10px;flex-wrap:wrap">
      <label class="grow" style="display:flex;gap:10px;align-items:center;min-width:150px"><input type="checkbox" class="pl-on"${s ? ' checked' : ''}><span><b>${esc(e.name)}</b>${e.kh ? `<small>${esc(e.kh)}</small>` : ''}</span></label>
      <span style="display:flex;gap:6px"><input type="time" class="in pl-from" value="${esc(s ? s.from : '')}" aria-label="${t('ពី', 'From')}" style="width:128px"${s ? '' : ' disabled'}>
      <input type="time" class="in pl-to" value="${esc(s ? s.to : '')}" aria-label="${t('ដល់', 'To')}" style="width:128px"${s ? '' : ' disabled'}></span></div>`;
  }
  function count() { const n = Object.keys(P.sel).length; const el = $('#plCount'); if (el) el.textContent = n; const b = $('#plSave'); if (b) b.disabled = !n || P.busy; }
  function renderPlan() {
    if (!signedIn()) return needSignIn(renderPlan);
    const d = P.data && P.data.date === P.date ? P.data : null;
    if (!d && !P.loading && !P.err) loadPlan();
    show(`<div class="oa-top">${backBtn('pBack')}<h2>🗒️ ${t('គ្រោង OT', 'Plan OT')}</h2></div>${tabs('plan')}
      ${P.err ? `<div class="alert bad">${esc(P.err)}</div>` : ''}${P.ok ? `<div class="alert ok">✓ ${esc(P.ok)}</div>` : ''}
      <section class="card">
        <div class="field"><label for="plDate">${t('ថ្ងៃ OT', 'OT date')}</label><input class="in" type="date" id="plDate" value="${esc(P.date)}" min="${esc(ymd(new Date()))}"></div>
        <div class="field"><label for="plReason">${t('មូលហេតុ', 'Reason')}</label><input class="in" id="plReason" list="plReasons" value="${esc(P.reason)}" maxlength="120" placeholder="${t('ឧ. ដឹកជញ្ជូនបន្ទាន់', 'e.g. urgent delivery')}">
          <datalist id="plReasons">${((d && d.reasons) || []).map(r => `<option value="${esc(r)}">`).join('')}</datalist></div>
        <div class="field"><label>${t('ម៉ោងលំនាំដើម សម្រាប់អ្នកដែលទើបចុចជ្រើស', 'Default times for newly ticked people')}</label>
          <div style="display:flex;gap:8px"><input type="time" class="in" id="plDefFrom" value="${esc(P.defFrom)}"><input type="time" class="in" id="plDefTo" value="${esc(P.defTo)}"></div></div>
      </section>
      ${!d ? (P.err ? '' : spin) : `
      <section class="card"><div class="field"><input class="in" id="plQ" type="search" placeholder="${t('ស្វែងរកឈ្មោះ', 'Search name')}" autocomplete="off"></div>
        <p class="hint"><b id="plCount">${Object.keys(P.sel).length}</b> / ${d.team.length} ${t('នាក់ត្រូវបានជ្រើស', 'selected')}</p>
        <div id="plList">${d.team.map(rowHtml).join('') || `<p class="hint">${t('គ្មានបុគ្គលិកក្នុងក្រុមរបស់អ្នក', 'No staff in your team')}</p>`}</div></section>
      <button type="button" class="btn ok big" id="plSave"${Object.keys(P.sel).length && !P.busy ? '' : ' disabled'}>${P.busy ? '<span class="sp"></span>' : '✓ ' + t('ផ្ញើផែនការ', 'Save plan')}</button>
      <p class="hint">${t('ការរក្សាទុកម្តងទៀតសម្រាប់ថ្ងៃដដែល ជំនួសផែនការមុន។', 'Saving again for the same date replaces the earlier plan.')}</p>`}`, renderPlan, 'plan');
    $('#pBack').onclick = () => H.back();
    wireTabs();
    $('#plDate').onchange = e => { P.date = e.target.value || tomorrow(); P.data = null; P.err = ''; P.ok = ''; P.sel = {}; renderPlan(); };
    $('#plReason').oninput = e => { P.reason = e.target.value; };
    $('#plDefFrom').onchange = e => { P.defFrom = e.target.value; };
    $('#plDefTo').onchange = e => { P.defTo = e.target.value; };
    if (!d) return;
    $('#plQ').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.pl-row').forEach(r => { r.hidden = !!q && r.dataset.q.indexOf(q) < 0; }); };
    $('#plList').addEventListener('change', e => {
      const row = e.target.closest('.pl-row'); if (!row) return;
      const id = row.dataset.id, f = row.querySelector('.pl-from'), tt = row.querySelector('.pl-to');
      if (e.target.classList.contains('pl-on')) {
        if (e.target.checked) { f.value = f.value || P.defFrom; tt.value = tt.value || P.defTo; P.sel[id] = { from: f.value, to: tt.value }; }
        else delete P.sel[id];
        f.disabled = tt.disabled = !e.target.checked;
      } else if (P.sel[id]) P.sel[id] = { from: f.value, to: tt.value };
      count();
    });
    $('#plSave').onclick = savePlan;
  }
  async function savePlan() {
    const rows = Object.keys(P.sel).map(id => ({ id, from: P.sel[id].from, to: P.sel[id].to }));
    P.busy = true; P.err = ''; P.ok = ''; count();
    try {
      const d = await api('otPlanSave', { date: P.date, reason: P.reason, rows });
      P.data = d; P.sel = {}; d.plans.forEach(r => { P.sel[r.id] = { from: r.from, to: r.to }; });
      P.ok = t('បានរក្សាទុកផែនការ ' + d.plans.length + ' នាក់សម្រាប់ ' + dm(d.date) + '។', 'Plan saved: ' + d.plans.length + ' people for ' + dm(d.date) + '.');
    } catch (e) { P.err = e.message; }
    P.busy = false;
    if (scr === 'plan') renderPlan();
  }

  // ---------- plan vs actual ----------
  function loadCompare() {
    X.loading = true;
    return api('otPlanCompare', { from: X.from, to: X.to }).then(d => { X.data = d; X.err = ''; })
      .catch(e => { X.err = e.message; })
      .finally(() => { X.loading = false; if (scr === 'cmp') renderCompare(); });
  }
  const STATE = {
    match: ['ok', '✓ ' + 'ត្រូវ', '✓ Match'], more: ['warn', '', ''], less: ['warn', '', ''],
    none: ['bad', 'មិនទាន់ស្នើ', 'Not requested'], unplanned: ['warn', 'ក្រៅផែនការ', 'Unplanned'],
  };
  function stateChip(x) {
    if (x.state === 'more') return chip('warn', '+' + hrs(x.diff) + ' ' + t('ម៉ោង', 'h'));
    if (x.state === 'less') return chip('warn', hrs(x.diff) + ' ' + t('ម៉ោង', 'h'));
    const s = STATE[x.state]; return chip(s[0], t(s[1], s[2]));
  }
  function renderCompare() {
    if (!signedIn()) return needSignIn(renderCompare);
    const d = X.data && X.data.from === X.from && X.data.to === X.to ? X.data : null;
    if (!d && !X.loading && !X.err) loadCompare();
    show(`<div class="oa-top">${backBtn('pBack')}<h2>🗒️ ${t('ផែនការ ទល់នឹង ជាក់ស្តែង', 'Plan vs actual')}</h2>
        <button type="button" class="btn sm" id="xRef">${X.loading ? '<span class="sp"></span>' : '↻'}</button></div>${tabs('cmp')}
      ${X.err ? `<div class="alert bad">${esc(X.err)}</div>` : ''}
      <section class="card"><div style="display:flex;gap:8px;align-items:center"><input class="in" type="date" id="xFrom" style="min-width:0;flex:1" value="${esc(X.from)}" aria-label="${t('ពី', 'From')}"><span>→</span><input class="in" type="date" id="xTo" style="min-width:0;flex:1" value="${esc(X.to)}" aria-label="${t('ដល់', 'To')}"></div></section>
      ${!d ? (X.err ? '' : spin) : `
      <div class="oa-kpis">
        <div class="oa-kpi"><span>${t('ម៉ោងតាមផែនការ', 'Planned hours')}</span><b>${hrs(d.planHours)}</b></div>
        <div class="oa-kpi"><span>${t('ម៉ោងជាក់ស្តែង', 'Actual hours')}</span><b>${hrs(d.actualHours)}</b></div>
        <div class="oa-kpi${d.counts.none ? ' warn' : ''}"><span>${t('មិនទាន់ស្នើ', 'Not requested')}</span><b>${d.counts.none}</b></div>
        <div class="oa-kpi${d.counts.unplanned ? ' warn' : ''}"><span>${t('ក្រៅផែនការ', 'Unplanned')}</span><b>${d.counts.unplanned}</b></div>
      </div>
      <div class="oa-tw"><table class="oa-t"><thead><tr><th>${t('ថ្ងៃ', 'Date')}</th><th>${t('ឈ្មោះ', 'Name')}</th><th class="n">${t('ផែនការ', 'Plan')}</th><th class="n">${t('ជាក់ស្តែង', 'Actual')}</th><th>${t('ស្ថានភាព', 'Status')}</th></tr></thead>
        <tbody>${d.list.map(x => `<tr><td>${esc(dm(x.date))}</td><td>${esc(x.name)}${x.reason ? `<small style="display:block">${esc(x.reason)}</small>` : ''}</td><td class="n">${x.plan ? esc(x.from) + '–' + esc(x.to) + '<small style="display:block">' + hrs(x.plan) + ' h</small>' : '—'}</td><td class="n">${x.rows ? hrs(x.actual) : '—'}</td><td>${stateChip(x)}</td></tr>`).join('')
          || `<tr><td colspan="5" class="center">${t('គ្មានផែនការ ឬ OT ក្នុងអំឡុងនេះ', 'No plan or OT in this period')}</td></tr>`}</tbody></table></div>
      <p class="hint">${t('ត្រូវ = ខុសគ្នាមិនលើស ' + d.tol + ' នាទី។ បុគ្គលិកក្រៅផែនការ៖ ' + d.unplannedMode + '។', 'Match = within ' + d.tol + ' minutes. Staff outside the plan: ' + d.unplannedMode + '.')}</p>`}`, renderCompare, 'cmp');
    $('#pBack').onclick = () => H.back();
    wireTabs();
    $('#xRef').onclick = () => { X.err = ''; X.data = null; renderCompare(); };
    $('#xFrom').onchange = e => { X.from = e.target.value || X.from; if (X.to < X.from) X.to = X.from; X.data = null; X.err = ''; renderCompare(); };
    $('#xTo').onchange = e => { X.to = e.target.value || X.to; if (X.to < X.from) X.from = X.to; X.data = null; X.err = ''; renderCompare(); };
  }


  // ---------- month grid + Excel (Kim, 11 Dec 2026) ----------
  // People down, the days of the OT cycle (21st to 20th) across. Tap a day to set from, to and reason. Or upload an Excel file.
  const addDays = (s0, n) => { const d = new Date(s0 + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
  const cycleOf = s0 => { const d = new Date(s0 + 'T00:00:00'); let y = d.getFullYear(), m = d.getMonth(); if (d.getDate() < 21) { m -= 1; if (m < 0) { m = 11; y -= 1; } } return { start: ymd(new Date(y, m, 21)), end: ymd(new Date(y, m + 1, 20)) }; };
  const M = Object.assign({ data: null, cells: {}, loading: false, busy: false, err: '', ok: '', edit: null, up: null, xl: false, xs: '17:00', xr: '' }, cycleOf(tomorrow()));
  const hm = s0 => { const m = /^(\d{1,2}):(\d{2})/.exec(s0 || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const spanH = (a, b) => { const x = hm(a), y = hm(b); return x == null || y == null ? 0 : ((y <= x ? y + 1440 : y) - x) / 60; };
  const todayS = () => ymd(new Date());
  const dayList = () => { const out = []; for (let d = M.start; d <= M.end; d = addDays(d, 1)) out.push(d); return out; };
  function loadMonth() {
    M.loading = true;
    return api('otPlanRange', { from: M.start, to: M.end }).then(d => {
      M.data = d; M.err = ''; M.cells = {};
      d.plans.forEach(x => { (M.cells[x.id] = M.cells[x.id] || {})[x.date] = { from: x.from, to: x.to, reason: x.reason }; });
    }).catch(e => { M.err = e.message; })
      .finally(() => { M.loading = false; if (scr === 'month') renderMonth(); });
  }
  const mTotal = id => Object.keys(M.cells[id] || {}).reduce((n, d) => n + spanH(M.cells[id][d].from, M.cells[id][d].to), 0);
  function renderMonth() {
    if (!signedIn()) return needSignIn(renderMonth);
    const d = M.data && M.data.from === M.start && M.data.to === M.end ? M.data : null;
    if (!d && !M.loading && !M.err) loadMonth();
    const days = dayList(), today = todayS(), W = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const head = days.map(x => { const dt = new Date(x + 'T00:00:00'), wd = dt.getDay(); return `<th class="pm-d${wd === 0 ? ' sun' : ''}${x < today ? ' past' : ''}"><b>${dt.getDate()}</b><small>${W[wd]}</small></th>`; }).join('');
    const body = d ? d.team.map(e => `<tr><td class="pm-n"><b>${esc(e.name)}</b></td>${days.map(x => {
      const c = (M.cells[e.id] || {})[x], wd = new Date(x + 'T00:00:00').getDay(), past = x < today;
      return `<td class="pm-c${c ? ' has' : ''}${wd === 0 ? ' sun' : ''}${past ? ' past' : ''}" data-id="${esc(e.id)}" data-d="${x}"${c ? ` title="${esc(c.from + '–' + c.to + ' ' + (c.reason || ''))}"` : ''}>${c ? hrs(spanH(c.from, c.to)) : ''}</td>`;
    }).join('')}<td class="pm-t" data-tot="${esc(e.id)}">${hrs(mTotal(e.id))}</td></tr>`).join('') : '';
    show(`<div class="oa-top">${backBtn('pBack')}<h2>🗒️ ${t('គ្រោង OT ប្រចាំខែ', 'Monthly OT plan')}</h2></div>${tabs('month')}
      ${M.err ? `<div class="alert bad">${esc(M.err)}</div>` : ''}${M.ok ? `<div class="alert ok">✓ ${esc(M.ok)}</div>` : ''}
      <section class="card"><div style="display:flex;gap:8px;align-items:center;justify-content:space-between">
        <button type="button" class="btn sm" id="mPrev">←</button><b>${esc(dm(M.start))} – ${esc(dm(M.end))} ${esc(M.end.slice(0, 4))}</b><button type="button" class="btn sm" id="mNext">→</button></div>
        <p class="hint" style="margin:8px 0 0">${t('ចុចលើថ្ងៃដើម្បីដាក់ម៉ោង និងមូលហេតុ។ លេខ = ម៉ោង OT។ ពណ៌លឿង = ថ្ងៃអាទិត្យ។', 'Tap a day to set from, to and reason. The number is OT hours. Yellow = Sunday.')}</p></section>
      ${!d ? (M.err ? '' : spin) : `<div class="oa-tw pm-wrap"><table class="oa-t pm-tab" data-nosort><thead><tr><th class="pm-n">${t('ឈ្មោះ', 'Name')}</th>${head}<th class="pm-t">${t('សរុប', 'Hr')}</th></tr></thead><tbody>${body}</tbody></table></div>
      <div class="oa-btns" style="margin-top:12px"><button type="button" class="btn ok big" id="mSave"${M.busy ? ' disabled' : ''}>${M.busy ? '<span class="sp"></span>' : '✓ ' + t('រក្សាទុកផែនការខែ', 'Save month plan')}</button>
        <button type="button" class="btn" id="mXl">📥 ${t('ផ្ទុកឡើងពី Excel', 'Upload from Excel')}</button></div>
      <p class="hint">${t('ថ្ងៃកន្លងទៅមិនអាចកែបានទេ។ ការរក្សាទុកជំនួសផែនការមុនសម្រាប់ថ្ងៃទាំងនេះ។', 'Past days cannot be changed. Saving replaces the earlier plan for the days in this period.')}</p>
      ${M.xl ? excelCard(d) : ''}`}
      ${M.edit ? editDlg(d) : ''}`, renderMonth, 'month');
    $('#pBack').onclick = () => H.back();
    wireTabs();
    $('#mPrev').onclick = () => { const c = cycleOf(addDays(M.start, -1)); Object.assign(M, c, { data: null, err: '', ok: '', up: null }); renderMonth(); };
    $('#mNext').onclick = () => { const c = cycleOf(addDays(M.end, 1)); Object.assign(M, c, { data: null, err: '', ok: '', up: null }); renderMonth(); };
    if (!d) return;
    $$('.pm-c').forEach(td => { if (td.classList.contains('past')) return; td.onclick = () => { const c = (M.cells[td.dataset.id] || {})[td.dataset.d]; M.edit = { id: td.dataset.id, date: td.dataset.d, from: c ? c.from : P.defFrom, to: c ? c.to : P.defTo, reason: c ? c.reason : lastReason(td.dataset.id), has: !!c }; renderMonth(); }; });
    $('#mSave').onclick = saveMonth;
    $('#mXl').onclick = () => { M.xl = !M.xl; renderMonth(); };
    wireEdit(); if (M.xl) wireExcel(d);
  }
  const lastReason = id => { const c = M.cells[id] || {}; const k = Object.keys(c).sort().pop(); if (k) return c[k].reason; let any = ''; Object.keys(M.cells).forEach(i => Object.keys(M.cells[i]).forEach(x => { any = M.cells[i][x].reason || any; })); return any || P.reason || ''; };
  function editDlg(d) {
    const e = M.edit, who = d.team.find(x => x.id === e.id) || { name: e.id };
    return `<div class="pm-ov" id="pmOv"><div class="pm-dlg" role="dialog"><h3 style="margin:0 0 4px">${esc(who.name)}</h3><p class="hint" style="margin:0 0 10px">${esc(dm(e.date))}</p>
      <div class="field"><label>${t('ពី', 'From')} → ${t('ដល់', 'To')}</label><div style="display:flex;gap:8px"><input type="time" class="in" id="eFrom" value="${esc(e.from)}"><input type="time" class="in" id="eTo" value="${esc(e.to)}"></div></div>
      <div class="field"><label>${t('មូលហេតុ', 'Reason')}</label><input class="in" id="eReason" list="eReasons" value="${esc(e.reason)}" maxlength="120"><datalist id="eReasons">${(d.reasons || []).map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div class="field"><label><input type="checkbox" id="eRow"> ${t('ដាក់ដូចគ្នាគ្រប់ថ្ងៃធ្វើការដែលនៅសល់ (មិនរួមថ្ងៃអាទិត្យ)', 'Same for every remaining working day in this period (not Sundays)')}</label></div>
      <p class="alert bad" id="eErr" hidden></p>
      <div class="oa-btns"><button type="button" class="btn ok" id="eOk">✓ ${t('យល់ព្រម', 'OK')}</button>${e.has ? `<button type="button" class="btn" id="eClr">🗑 ${t('លុប', 'Clear')}</button>` : ''}<button type="button" class="btn" id="eNo">${t('បោះបង់', 'Cancel')}</button></div></div></div>`;
  }
  function wireEdit() {
    if (!M.edit) return;
    const close = () => { M.edit = null; renderMonth(); };
    $('#eNo').onclick = close; $('#pmOv').onclick = ev => { if (ev.target.id === 'pmOv') close(); };
    if ($('#eClr')) $('#eClr').onclick = () => { const c = M.cells[M.edit.id]; if (c) delete c[M.edit.date]; close(); };
    $('#eOk').onclick = () => {
      const f = $('#eFrom').value, tt = $('#eTo').value, why = $('#eReason').value.trim(), err = $('#eErr');
      if (hm(f) == null || hm(tt) == null || f === tt) { err.textContent = t('សូមពិនិត្យម៉ោង។', 'Please check the times.'); err.hidden = false; return; }
      if (why.replace(/\s/g, '').length < 3) { err.textContent = t('សូមសរសេរមូលហេតុ យ៉ាងតិច ៣ តួអក្សរ។', 'Please write the reason, at least 3 letters.'); err.hidden = false; return; }
      const id = M.edit.id, rows = $('#eRow').checked ? dayList().filter(x => x >= M.edit.date && new Date(x + 'T00:00:00').getDay() !== 0) : [M.edit.date];
      rows.forEach(x => { (M.cells[id] = M.cells[id] || {})[x] = { from: f, to: tt, reason: why }; });
      P.defFrom = f; P.defTo = tt; close();
    };
  }
  async function saveMonth() {
    const today = todayS(), rows = [];
    Object.keys(M.cells).forEach(id => Object.keys(M.cells[id]).forEach(x => { if (x >= today) rows.push(Object.assign({ id, date: x }, M.cells[id][x])); }));
    M.busy = true; M.err = ''; M.ok = ''; renderMonth();
    try {
      const r = await api('otPlanBulk', { rows, dates: dayList().filter(x => x >= today), strict: true, source: 'grid' });
      M.ok = t('បានរក្សាទុក ' + r.saved + ' ជួរ សម្រាប់ ' + r.days + ' ថ្ងៃ។', 'Saved ' + r.saved + ' rows for ' + r.days + ' days.');
      M.data = null;
    } catch (e) { M.err = e.message; }
    M.busy = false; if (scr === 'month') renderMonth();
  }

  // ----- Excel -----
  function needXlsx() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = '../vendor/xlsx.mini.min.js'; sc.onload = ok; sc.onerror = () => no(new Error(t('មិនអាចផ្ទុកឧបករណ៍ Excel។', 'Excel tool did not load.'))); document.head.appendChild(sc); });
  }
  function excelCard(d) {
    const u = M.up;
    return `<section class="card" style="margin-top:12px"><h3 style="margin:0 0 6px">📥 ${t('ផ្ទុកឡើងពី Excel', 'Upload from Excel')}</h3>
      <p class="hint" style="margin:0 0 8px">${t('គំរូ៖ បុគ្គលិកនៅខាងឆ្វេង ថ្ងៃនៅខាងលើ ហើយក្នុងប្រអប់ដាក់ចំនួនម៉ោង OT (ឧ. 2)។ ទទេ = គ្មាន OT។ (ទ្រង់ទ្រាយចាស់៖ Employee ID · Date · From · To · Reason ក៏ប្រើបាន។)', 'Template: people down, dates across, and the OT hours in each box (e.g. 2). Empty = no OT. (The old Employee ID · Date · From · To · Reason layout also works.)')}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px"><label style="flex:0 0 120px;font-size:12px">${t('ចាប់ផ្តើម OT', 'OT starts at')}<input type="time" class="in" id="xStart" value="${esc(M.xs)}"></label>
        <label style="flex:1;min-width:160px;font-size:12px">${t('មូលហេតុ (កូដ ឬអក្សរ)', 'Reason (code or text)')}<input class="in" id="xReason" list="xReasons" value="${esc(M.xr)}" maxlength="120"><datalist id="xReasons">${(d.reasons || []).map(x => `<option value="${esc(x)}">`).join('')}</datalist></label></div>
      <div class="oa-btns"><button type="button" class="btn" id="xTpl">⬇ ${t('ទាញយកគំរូ', 'Download template')}</button>
        <label class="btn ok" style="cursor:pointer">⬆ ${t('ជ្រើសឯកសារ Excel', 'Choose Excel file')}<input type="file" id="xFile" accept=".xlsx,.xls,.csv" hidden></label></div>
      ${u ? (u.err ? `<div class="alert bad" style="margin-top:10px">${esc(u.err)}</div>` : `<div class="oa-tw" style="margin-top:10px"><table class="oa-t"><thead><tr><th>#</th><th>${t('បុគ្គលិក', 'Employee')}</th><th>${t('ថ្ងៃ', 'Date')}</th><th>${t('ម៉ោង', 'Time')}</th><th>${t('មូលហេតុ', 'Reason')}</th><th>${t('ពិនិត្យ', 'Check')}</th></tr></thead><tbody>${u.rows.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.id)} ${esc(x.name || '')}</td><td>${esc(x.date ? dm(x.date) : x.rawDate)}</td><td>${esc(x.from)}–${esc(x.to)}</td><td>${esc(String(x.reason).slice(0, 40))}</td><td>${x.bad ? `<span class="bad">✕ ${esc(x.bad)}</span>` : '<span class="ok">✓</span>'}</td></tr>`).join('')}</tbody></table></div>
        <p class="hint">${u.rows.filter(x => !x.bad).length} ${t('ជួរត្រឹមត្រូវ', 'rows OK')} · ${u.rows.filter(x => x.bad).length} ${t('ជួរមានបញ្ហា (នឹងរំលង)', 'rows with problems (skipped)')}. ${t('ថ្ងៃដែលមានក្នុងឯកសារ នឹងជំនួសផែនការមុន។', 'The days in the file replace the earlier plan for those days.')}</p>
        ${u.msg ? `<div class="alert ok">✓ ${esc(u.msg)}</div>` : ''}
        <button type="button" class="btn ok big" id="xGo"${u.rows.some(x => !x.bad) && !u.busy && !u.msg ? '' : ' disabled'}>${u.busy ? '<span class="sp"></span>' : '✓ ' + t('នាំចូល', 'Import') + ' ' + u.rows.filter(x => !x.bad).length}</button>`) : ''}</section>`;
  }
  const pad2 = n => String(n).padStart(2, '0');
  const MONI = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function parseDate(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') { if (v < 1000) return ''; const d = new Date(Math.round((v - 25569) * 86400000)); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
    const s0 = String(v).trim();
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s0); if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    m = /^(\d{1,2})[-/. ]([A-Za-z]{3})[a-z]*[-/. ](\d{2,4})/.exec(s0); if (m && MONI[m[2].toLowerCase()]) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad2(MONI[m[2].toLowerCase()]) + '-' + pad2(m[1]);
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s0); if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad2(m[2]) + '-' + pad2(m[1]);
    return '';
  }
  function parseTime(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') { const mins = Math.round((v % 1) * 1440); return v >= 1 && v % 1 === 0 ? pad2(v % 24) + ':00' : pad2(Math.floor(mins / 60) % 24) + ':' + pad2(mins % 60); }
    const s0 = String(v).trim().toLowerCase(); const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(s0); if (!m) return '';
    let h = +m[1]; if (m[3] === 'pm' && h < 12) h += 12; if (m[3] === 'am' && h === 12) h = 0;
    return h > 23 ? '' : pad2(h) + ':' + (m[2] || '00');
  }
  // Grid file (people x dates, hours in the box): the start time and the reason come from the two boxes above the preview.
  function buildGrid(ids) {
    if (!M.up || !M.up.grid) return;
    const today = todayS(), a = hm(M.xs) == null ? 1020 : hm(M.xs), reason = M.xr.trim();
    M.up.rows = M.up.grid.filter(g => g.date >= today).map(g => {
      const e = Math.round(a + g.hours * 60) % 1440, to = pad2(Math.floor(e / 60)) + ':' + pad2(e % 60);
      const o = { id: g.id, name: (ids[g.id] || {}).name || '', date: g.date, rawDate: g.date, from: pad2(Math.floor(a / 60)) + ':' + pad2(a % 60), to, reason, bad: '' };
      if (!ids[g.id]) o.bad = t('មិនមែនក្នុងក្រុមរបស់អ្នក', 'Not in your team');
      else if (g.hours > 12) o.bad = t('ម៉ោងច្រើនពេក', 'Too many hours');
      else if (reason.replace(/\s/g, '').length < 3) o.bad = t('ខ្វះមូលហេតុ', 'Reason missing');
      return o;
    });
    M.up.skippedPast = M.up.grid.length - M.up.rows.length;
    if (!M.up.rows.length) M.up = { err: t('មានតែថ្ងៃកន្លងទៅក្នុងឯកសារ។', 'Only past days found in the file.') };
  }
  function wireExcel(d) {
    const ids0 = {}; d.team.forEach(e => { ids0[e.id] = e; });
    const regrid = () => { M.xs = $('#xStart').value || '17:00'; M.xr = $('#xReason').value; if (M.up && M.up.grid) buildGrid(ids0); renderMonth(); };
    $('#xStart').onchange = regrid; $('#xReason').onchange = regrid;
    $('#xTpl').onclick = async () => {
      try {
        await needXlsx();
        const wb = XLSX.utils.book_new(), days = dayList();
        const head = ['Employee ID', 'Name'].concat(days.map(x => { const p = x.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }));
        const ws = XLSX.utils.aoa_to_sheet([head].concat(d.team.map(e => [e.id, e.name])), { cellDates: true });
        days.forEach((x, k) => { const c = ws[XLSX.utils.encode_cell({ r: 0, c: k + 2 })]; if (c) c.z = 'dd-mmm'; });
        ws['!cols'] = [{ wch: 12 }, { wch: 24 }].concat(days.map(() => ({ wch: 7 })));
        XLSX.utils.book_append_sheet(wb, ws, 'OT Plan');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Employee ID', 'Name']].concat(d.team.map(e => [e.id, e.name]))), 'Team');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Reasons (use the code, e.g. OT10)']].concat((d.reasons || []).map(x => [x]))), 'Reasons');
        XLSX.writeFile(wb, 'OT Plan template.xlsx');
      } catch (e) { M.err = e.message; renderMonth(); }
    };
    $('#xFile').onchange = async ev => {
      const f = ev.target.files && ev.target.files[0]; if (!f) return;
      try {
        await needXlsx();
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames.find(n => /plan/i.test(n)) || wb.SheetNames[0]];
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        const ids = {}; d.team.forEach(e => { ids[e.id] = e; });
        const hd0 = aoa[0] || [], dcols = [];
        hd0.forEach((x, k) => { if (k >= 2) { const dt = parseDate(x); if (dt) dcols.push([k, dt]); } });
        if (dcols.length >= 3) {
          const grid = [];
          aoa.slice(1).forEach(r => { const id = String(r[0]).trim().replace(/\.0$/, ''); if (!id) return; dcols.forEach(([k, dt]) => { const h = parseFloat(String(r[k]).replace(/[^0-9.]/g, '')); if (h > 0) grid.push({ id, date: dt, hours: h }); }); });
          M.up = grid.length ? { grid, busy: false, msg: '' } : { err: t('រកមិនឃើញម៉ោង OT ក្នុងឯកសារ។', 'No OT hours found in the file.') };
          buildGrid(ids);
        } else {
        const hd = hd0.map(x => String(x).toLowerCase());
        const col = (re, dflt) => { const i = hd.findIndex(x => re.test(x)); return i >= 0 ? i : dflt; };
        const ci = { id: col(/id|emp/, 0), date: col(/date/, 1), from: col(/from|start/, 2), to: col(/^to|end/, 3), reason: col(/reason/, 4) };
        const today = todayS(), seen = {};
        const rows = aoa.slice(1).filter(r => r.some(x => String(x).trim() !== '')).map(r => {
          const id = String(r[ci.id]).trim().replace(/\.0$/, ''), date = parseDate(r[ci.date]), from = parseTime(r[ci.from]), to = parseTime(r[ci.to]), reason = String(r[ci.reason] || '').trim();
          const o = { id, name: (ids[id] || {}).name || '', date, rawDate: String(r[ci.date]), from: from || String(r[ci.from]), to: to || String(r[ci.to]), reason, bad: '' };
          if (!ids[id]) o.bad = t('មិនមែនក្នុងក្រុមរបស់អ្នក', 'Not in your team');
          else if (!date) o.bad = t('ថ្ងៃមិនត្រឹមត្រូវ', 'Date not understood');
          else if (date < today) o.bad = t('ថ្ងៃកន្លងទៅ', 'Past date');
          else if (!from || !to || from === to) o.bad = t('ម៉ោងមិនត្រឹមត្រូវ', 'Check the times');
          else if (reason.replace(/\s/g, '').length < 3) o.bad = t('ខ្វះមូលហេតុ', 'Reason missing');
          else if (seen[date + '|' + id]) o.bad = t('ស្ទួន', 'Listed twice');
          if (!o.bad) seen[date + '|' + id] = 1;
          return o;
        });
        M.up = rows.length ? { rows, busy: false, msg: '' } : { err: t('រកមិនឃើញជួរទិន្នន័យ។', 'No rows found in the file.') };
        }
      } catch (e) { M.up = { err: e.message }; }
      renderMonth();
    };
    if ($('#xGo')) $('#xGo').onclick = async () => {
      M.up.busy = true; renderMonth();
      try {
        const good = M.up.rows.filter(x => !x.bad).map(x => ({ id: x.id, date: x.date, from: x.from, to: x.to, reason: x.reason }));
        const r = await api('otPlanBulk', { rows: good, source: 'excel' });
        M.up.msg = t('បាននាំចូល ' + r.saved + ' ជួរ សម្រាប់ ' + r.days + ' ថ្ងៃ' + (r.errors.length ? ' · រំលង ' + r.errors.length : '') + '។', 'Imported ' + r.saved + ' rows for ' + r.days + ' days' + (r.errors.length ? ' · skipped ' + r.errors.length : '') + '.');
        M.data = null;
      } catch (e) { M.up.err = e.message; }
      M.up.busy = false; M.data = null; renderMonth();
    };
  }

  window.OT_PLAN = { tiles };
})();
