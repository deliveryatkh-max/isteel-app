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
      b.innerHTML = `<span class="mi">🗒️</span><b>${t('គ្រោង OT', 'Plan OT')}</b><small>${t('ចុះបញ្ជីអ្នកធ្វើ OT មុនថ្ងៃ', 'List who works OT, before the day')}</small>`;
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
  const tabs = cur => `<div class="oa-btns" style="margin:6px 0 12px"><button type="button" class="btn sm${cur === 'plan' ? ' ok' : ''}" data-tab="plan">${t('គ្រោង OT', 'Plan')}</button><button type="button" class="btn sm${cur === 'cmp' ? ' ok' : ''}" data-tab="cmp">${t('ផែនការ ទល់នឹង ជាក់ស្តែង', 'Plan vs actual')}</button></div>`;
  function wireTabs() { $$('[data-tab]').forEach(b => b.onclick = () => { P.tab = b.dataset.tab; P.tab === 'cmp' ? renderCompare() : renderPlan(); }); }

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

  window.OT_PLAN = { tiles };
})();
