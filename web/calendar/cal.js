/* Holiday + my OT calendar (Kim, 12 Dec 2026). One server call (calMy) gives the public holidays and the signed-in person's own OT requests.
   Opens at once from the saved copy and refreshes in the background. */
(function () {
  'use strict';
  const API = (window.APP_CONFIG || {}).API_URL || '';
  const TOKEN_KEY = 'fr_id_token', CACHE = 'cal_c';
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  const claims = () => { try { return JSON.parse(decodeURIComponent(escape(atob((get(TOKEN_KEY) || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } };
  const p2 = n => String(n).padStart(2, '0');
  const ymd = (y, m, d) => y + '-' + p2(m + 1) + '-' + p2(d);
  const MKH = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
  const MEN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WKH = ['អា', 'ច', 'អ', 'ពុ', 'ព្រ', 'សុ', 'សៅ'], WEN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const view = document.getElementById('view');

  const now = new Date();
  let Y = now.getFullYear(), M = now.getMonth(), sel = ymd(now.getFullYear(), now.getMonth(), now.getDate());
  let D = null;
  try { D = JSON.parse(get(CACHE)); } catch (e) { D = null; }

  const hol = {};            // date -> { en, kh }
  const ot = {};             // date -> [requests]
  function index() {
    Object.keys(hol).forEach(k => delete hol[k]); Object.keys(ot).forEach(k => delete ot[k]);
    ((D && D.holidays) || []).forEach(h => { if (h.date) hol[h.date] = h; });
    ((D && D.mine) || []).forEach(r => { if (r.date && !/cancel/i.test(r.status)) (ot[r.date] = ot[r.date] || []).push(r); });
  }
  const kind = s => /^approv/i.test(s) ? 'ok' : /^reject/i.test(s) ? 'no' : 'wait';
  // One colour per day: any approved = green, else waiting = yellow, else rejected = red.
  function dayKind(list) {
    if (!list || !list.length) return '';
    const ks = list.map(r => kind(r.status));
    return ks.indexOf('ok') >= 0 ? 'ok' : ks.indexOf('wait') >= 0 ? 'wait' : 'no';
  }
  const hname = h => (window.LANG && LANG.get() === 'en') ? (h.en || h.kh) : (h.kh || h.en);
  const stText = k => k === 'ok' ? t('បានអនុម័ត', 'Approved') : k === 'no' ? t('បានបដិសេធ', 'Rejected') : t('កំពុងរង់ចាំ', 'Waiting');

  function draw() {
    const first = new Date(Y, M, 1).getDay(), n = new Date(Y, M + 1, 0).getDate();
    const en = window.LANG && LANG.get() === 'en';
    const today = ymd(now.getFullYear(), now.getMonth(), now.getDate());
    let g = (en ? WEN : WKH).map(w => `<div class="h">${w}</div>`).join('');
    for (let i = 0; i < first; i++) g += '<div class="cal-d off"></div>';
    for (let d = 1; d <= n; d++) {
      const k = ymd(Y, M, d), w = new Date(Y, M, d).getDay(), h = hol[k], dk = dayKind(ot[k]);
      g += `<button type="button" class="cal-d${w === 0 ? ' sun' : ''}${h ? ' ph' : ''}${dk ? ' ' + dk : ''}${k === today ? ' today' : ''}${k === sel ? ' sel' : ''}" data-k="${k}"><b>${d}</b>${h ? `<small>${esc(hname(h))}</small>` : ''}</button>`;
    }
    // The selected day: its holiday and its OT requests
    const h = hol[sel], list = ot[sel] || [];
    let ev = '';
    if (h) ev += `<div class="cal-e"><span class="t">${esc(hname(h))}</span><span class="cal-st wait">${t('ថ្ងៃឈប់សម្រាក', 'Public holiday')}</span></div>`;
    if (list.length) list.forEach(r => { const k = kind(r.status); ev += `<div class="cal-e"><span class="t">${esc(r.from)} – ${esc(r.to)} · ${esc(r.hours)} ${t('ម៉ោង', 'h')}</span><span class="cal-st ${k}">${stText(k)}</span><small>${esc(r.reqId)}${r.reason ? ' · ' + esc(r.reason) : ''}${r.rejectReason ? ' · ' + esc(r.rejectReason) : ''}</small></div>`; });
    else ev += `<div class="cal-e"><small>${esc(sel)} · ${t('មិនបានស្នើថែមម៉ោងទេ', 'No OT submitted')}</small></div>`;
    view.innerHTML = `<div class="cal">
      <div class="cal-hd"><h1>${en ? MEN[M] : MKH[M]} ${Y}</h1><div class="cal-nav"><button type="button" id="cPv" aria-label="Previous">‹</button><button type="button" id="cTd">${t('ថ្ងៃនេះ', 'Today')}</button><button type="button" id="cNx" aria-label="Next">›</button></div></div>
      <div class="cal-g">${g}</div>
      <div class="cal-leg"><span><i style="background:var(--cal-ok)"></i>${t('ថែមម៉ោង បានអនុម័ត', 'OT approved')}</span><span><i style="background:var(--cal-no)"></i>${t('បានបដិសេធ', 'Rejected')}</span><span><i style="background:var(--cal-wait)"></i>${t('កំពុងរង់ចាំ', 'Waiting')}</span><span><i></i>${t('គ្មានថែមម៉ោង', 'No OT')}</span><span style="color:var(--cal-ph)">● ${t('ថ្ងៃឈប់', 'Holiday')}</span></div>
      <div class="cal-ev">${ev}</div></div>`;
    view.querySelectorAll('.cal-d[data-k]').forEach(b => { b.onclick = () => { sel = b.dataset.k; draw(); }; });
    document.getElementById('cPv').onclick = () => { M--; if (M < 0) { M = 11; Y--; } draw(); };
    document.getElementById('cNx').onclick = () => { M++; if (M > 11) { M = 0; Y++; } draw(); };
    document.getElementById('cTd').onclick = () => { Y = now.getFullYear(); M = now.getMonth(); sel = today; draw(); };
  }

  async function refresh() {
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'calMy', token: get(TOKEN_KEY), payload: {} }) });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error');
      if (data.session) set(TOKEN_KEY, data.session);
      D = data.data;
      set(CACHE, JSON.stringify(D));
      index(); draw();
    } catch (e) {
      if (!D) view.innerHTML = `<div class="cal"><div class="cal-e"><span class="t">${t('មិនអាចបើកប្រតិទិនបានទេ', 'Could not open the calendar')}</span><small>${esc(String(e.message || e).replace(/^[A-Z_]+:\s*/, ''))}</small></div></div>`;
    }
  }

  // Header buttons: language and light/dark, as in the other apps
  const tr = () => document.querySelectorAll('[data-km]').forEach(e => { e.textContent = t(e.dataset.km, e.dataset.en); });
  if (window.LANG) { LANG.button(document.getElementById('langBtn')); tr(); }
  const tb = document.getElementById('themeBtn');
  const paintTheme = () => { const dk = document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches); tb.textContent = dk ? '☀️' : '🌙'; };
  tb.onclick = () => { const dk = tb.textContent === '☀️'; const v = dk ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', v); set('fr_theme', v); paintTheme(); };
  paintTheme();

  const c = claims();
  if (!API || !c || c.exp * 1000 < Date.now()) { location.replace('../'); return; }
  index(); draw();   // from the saved copy at once
  refresh();
  if (window.LANG && LANG.onChange) LANG.onChange(() => { tr(); index(); draw(); });
})();
