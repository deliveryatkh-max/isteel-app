/**
 * Task Dashboard (PK, 2 Dec 2026). Shows the Tasks Google Sheet that ChatGPT fills. Read-only.
 * The sheet is published to the web as CSV (File > Share > Publish to web); this page reads that link every minute.
 * No Apps Script and no sign-in. To point it at another sheet, change CSV_URL.
 */
(function () {
  'use strict';
  const CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ-YU_dA0tMyBzSXX7v-nPOyujqU2x_jw4OnrJTMMMxpVM64uf_s0uz3twxVO7qR1G0j3RzGWYjwu3c/pub?gid=0&single=true&output=csv';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = n => ('0' + n).slice(-2);
  let HEAD = [], ROWS = [], AT = 0, ERR = '', busy = false;
  let F = Object.assign({ q: '', st: '', owner: '', pri: '', cat: '', card: '' }, (() => { try { return JSON.parse(get('tk_f')) || {}; } catch (e) { return {}; } })());
  const saveF = () => set('tk_f', JSON.stringify(F));

  function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  const col = name => HEAD.findIndex(h => h.trim().toLowerCase() === name.toLowerCase());
  const val = (r, name) => { const i = col(name); return i < 0 ? '' : String(r[i] || '').trim(); };
  function toDate(v) {   // yyyy-mm-dd, dd/mm/yyyy, dd-Mon-yyyy
    v = String(v || '').trim(); let m;
    if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], m[2] - 1, +m[3]);
    if ((m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/))) return new Date(+m[3], m[2] - 1, +m[1]);
    if ((m = v.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{4})/))) { const k = MON.findIndex(x => x.toLowerCase() === m[2].toLowerCase()); if (k >= 0) return new Date(+m[3], k, +m[1]); }
    if ((m = v.match(/^([A-Za-z]{3})[a-z]*\.? +(\d{1,2}),? +(\d{4})/))) { const k = MON.findIndex(x => x.toLowerCase() === m[1].toLowerCase()); if (k >= 0) return new Date(+m[3], k, +m[2]); }
    return null;
  }
  const dShow = v => { const d = toDate(v); return d ? pad(d.getDate()) + '-' + MON[d.getMonth()] + '-' + d.getFullYear() : v; };
  const sClass = s => { s = s.toLowerCase(); return /complete|done|close/.test(s) ? 'done' : /progress|doing/.test(s) ? 'prog' : /hold|cancel|wait/.test(s) ? 'hold' : 'open'; };
  const isClosed = s => /complete|done|close|cancel/i.test(s);
  function isLate(r) {
    if (isClosed(val(r, 'Status'))) return false;
    const d = toDate(val(r, 'Due Date')); if (!d) return false;
    const n = new Date(); n.setHours(0, 0, 0, 0); return d < n;
  }
  const isHigh = r => /high|urgent|critical/i.test(val(r, 'Priority')) && !isClosed(val(r, 'Status'));

  async function load() {
    if (busy) return; busy = true;
    try {
      const res = await fetch(CSV_URL + '&t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const all = parseCSV(await res.text()).filter(r => r.some(c => String(c).trim()));
      if (!all.length) throw new Error(t('សន្លឹកទទេ', 'The sheet is empty.'));
      HEAD = all[0].map(h => String(h).trim());
      ROWS = all.slice(1).filter(r => String(r[0] || '').trim());
      AT = Date.now(); ERR = '';
    } catch (e) { ERR = t('មិនអាចអានសន្លឹកបាន។ ពិនិត្យតំណ Publish to web។', 'Cannot read the sheet. Check the Publish to web link.') + ' (' + e.message + ')'; }
    busy = false;
    if (window.LIVE) LIVE.keep(render); else render();
  }

  const uniq = name => Array.from(new Set(ROWS.map(r => val(r, name)).filter(Boolean))).sort();
  const opt = (arr, cur, all) => `<option value="">${all}</option>` + arr.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('');
  function filtered() {
    const q = F.q.trim().toLowerCase();
    return ROWS.filter(r => {
      if (F.st && val(r, 'Status') !== F.st) return false;
      if (F.owner && val(r, 'Owner') !== F.owner) return false;
      if (F.pri && val(r, 'Priority') !== F.pri) return false;
      if (F.cat && val(r, 'Task Category') !== F.cat) return false;
      if (F.card === 'open' && isClosed(val(r, 'Status'))) return false;
      if (F.card === 'prog' && sClass(val(r, 'Status')) !== 'prog') return false;
      if (F.card === 'late' && !isLate(r)) return false;
      if (F.card === 'high' && !isHigh(r)) return false;
      if (F.card === 'done' && !/complete|done|close/i.test(val(r, 'Status'))) return false;
      return !q || r.join(' ').toLowerCase().includes(q);
    });
  }
  function cell(h, v, r) {
    const k = h.toLowerCase();
    if (k === 'status') return `<td class="nw"><span class="pill s-${isLate(r) ? 'late' : sClass(v)}">${esc(v)}</span></td>`;
    if (k === 'priority') return `<td class="nw">${v ? `<span class="pill${/high|urgent|critical/i.test(v) ? ' p-high' : ''}">${esc(v)}</span>` : ''}</td>`;
    if (/date|follow-up|last updated/.test(k)) return `<td class="nw">${esc(dShow(v))}</td>`;
    if (/action|remark/.test(k)) return `<td class="wide">${esc(v)}</td>`;
    return `<td class="nw">${esc(v)}</td>`;
  }
  function render() {
    const view = $('#view');
    if (!HEAD.length) { view.innerHTML = ERR ? `<div class="tk-err">${esc(ERR)}</div>` : '<div class="spinner" role="status"></div>'; return; }
    const n = f => ROWS.filter(f).length;
    const cards = [['', t('សរុប', 'Total'), ROWS.length, ''], ['open', t('នៅបើក', 'Active'), n(r => !isClosed(val(r, 'Status'))), 'open'],
      ['prog', t('កំពុងធ្វើ', 'In progress'), n(r => sClass(val(r, 'Status')) === 'prog'), 'prog'], ['late', t('ហួសកំណត់', 'Overdue'), n(isLate), 'late'],
      ['high', t('អាទិភាពខ្ពស់', 'High priority'), n(isHigh), 'high'], ['done', t('បានបញ្ចប់', 'Completed'), n(r => /complete|done|close/i.test(val(r, 'Status'))), 'done']];
    const rows = filtered();
    view.innerHTML = `${ERR ? `<div class="tk-err">${esc(ERR)}</div>` : ''}
      <div class="tk-cards">${cards.map(c => `<button type="button" class="tk-card ${c[3]}${F.card === c[0] ? ' on' : ''}" data-card="${c[0]}"><span>${c[1]}</span><b>${c[2]}</b></button>`).join('')}</div>
      <div class="tk-bar">
        <input type="search" id="fq" data-live-ok placeholder="${t('ស្វែងរក...', 'Search task, owner, remark...')}" value="${esc(F.q)}">
        <select id="fst">${opt(uniq('Status'), F.st, t('ស្ថានភាពទាំងអស់', 'All status'))}</select>
        <select id="fow">${opt(uniq('Owner'), F.owner, t('ម្ចាស់ទាំងអស់', 'All owners'))}</select>
        <select id="fpr">${opt(uniq('Priority'), F.pri, t('អាទិភាពទាំងអស់', 'All priority'))}</select>
        <select id="fct">${opt(uniq('Task Category'), F.cat, t('ប្រភេទទាំងអស់', 'All categories'))}</select>
        <button type="button" class="icon-btn" id="fclr" title="Clear">✕</button>
      </div>
      <div class="tk-src">${t('បង្ហាញ', 'Showing')} ${rows.length} / ${ROWS.length} · ${t('ធ្វើបច្ចុប្បន្នភាព', 'Updated')} ${AT ? pad(new Date(AT).getHours()) + ':' + pad(new Date(AT).getMinutes()) : '–'}</div>
      <div class="tbl-wrap"><table class="tk-tbl"><thead><tr>${HEAD.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.length ? rows.map(r => `<tr${isLate(r) ? ' class="late"' : ''}>${HEAD.map((h, i) => cell(h, String(r[i] || '').trim(), r)).join('')}</tr>`).join('') : `<tr><td colspan="${HEAD.length}">${t('មិនមានកិច្ចការ', 'No matching tasks.')}</td></tr>`}</tbody></table></div>`;
    $$('.tk-card').forEach(b => { b.onclick = () => { F.card = F.card === b.dataset.card ? '' : b.dataset.card; saveF(); render(); }; });
    const bind = (id, key) => { $(id).onchange = e => { F[key] = e.target.value; saveF(); render(); }; };
    bind('#fst', 'st'); bind('#fow', 'owner'); bind('#fpr', 'pri'); bind('#fct', 'cat');
    $('#fq').oninput = e => { F.q = e.target.value; saveF(); clearTimeout(render.t); render.t = setTimeout(() => { const p = e.target.selectionStart; render(); const el = $('#fq'); el.focus(); el.setSelectionRange(p, p); }, 250); };
    $('#fclr').onclick = () => { F = { q: '', st: '', owner: '', pri: '', cat: '', card: '' }; saveF(); render(); };
  }

  const prefersDark = () => window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  const paintTheme = () => { const th = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); $('#themeBtn').textContent = th === 'dark' ? '☀️' : '🌙'; };
  $('#themeBtn').onclick = () => { const now = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); const next = now === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', next); set('fr_theme', next); paintTheme(); };
  paintTheme();
  const paintStatic = () => $$('[data-km]').forEach(el => { el.textContent = t(el.dataset.km, el.dataset.en); });
  if (window.LANG) { LANG.button($('#langBtn')); LANG.onChange(() => { paintStatic(); render(); }); }
  paintStatic();
  window.ISTEEL_REFRESH = () => { load(); };
  render(); load();
  if (window.LIVE) LIVE.start({ run: load, every: 60000, busy: () => busy });
})();
