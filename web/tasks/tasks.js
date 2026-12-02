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
  let HEAD = [], ROWS = [], AT = 0, ERR = '', busy = false, SEL = '';
  let F = Object.assign({ q: '', st: '', owner: '', pri: '', cat: '', grp: '', card: '' }, (() => { try { return JSON.parse(get('tk_f')) || {}; } catch (e) { return {}; } })());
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
  const GNAME = 'Group Category L1';
  let GM = (() => { try { return JSON.parse(get('tk_groups')) || {}; } catch (e) { return {}; } })();   // category (L2) -> group (L1), saved in this browser
  const l2 = c => String(c || '').trim();
  const grpOf = c => { c = l2(c); if (!c) return ''; return GM[c] || (c.split(/[\s\-_/:,(]+/)[0] || c); };   // default L1 = first word, e.g. "SAP Master Data" -> "SAP"
  const col = name => HEAD.findIndex(h => h.trim().toLowerCase() === name.toLowerCase());
  const val = (r, name) => { if (name === GNAME) return grpOf(val(r, 'Task Category')); const i = col(name); return i < 0 ? '' : String(r[i] || '').trim(); };
  const VH = () => { const h = HEAD.slice(); const i = h.findIndex(x => x.toLowerCase() === 'task category'); h.splice(i < 0 ? h.length : i, 0, GNAME); return h; };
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


  // ---------------------------------------------------------------- Excel-like columns: hide/show, resize, move (saved in this browser)
  let CL = (() => { try { return Object.assign({ hidden: [], widths: {}, order: [] }, JSON.parse(get('tk_cols')) || {}); } catch (e) { return { hidden: [], widths: {}, order: [] }; } })();
  const saveCL = () => set('tk_cols', JSON.stringify(CL));
  const defW = h => (/action/i.test(h) ? 320 : /remark/i.test(h) ? 300 : /follow-up/i.test(h) ? 240 : /owner/i.test(h) ? 140 : /task id/i.test(h) ? 80 : 120);
  const wOf = h => Math.max(50, CL.widths[h] || defW(h));
  function colOrder() {   // header names in the saved order; new headers go to the end
    const V = VH(), o = CL.order.filter(h => V.includes(h));
    V.forEach(h => { if (!o.includes(h)) o.push(h); });
    return o;
  }
  const shownCols = () => colOrder().filter(h => !CL.hidden.includes(h));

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
      if (F.grp && grpOf(val(r, 'Task Category')) !== F.grp) return false;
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
        <select id="fow">${opt(uniq('Owner'), F.owner, t('ម្ចាស់ទាំងអស់', 'All owners'))}</select>
        <button type="button" class="tk-btn clr" id="fclr" title="Clear all filters">✕ ${t('សម្អាត', 'Clear')}</button>
        <button type="button" class="tk-btn" id="fgrp">🗂 ${t('ក្រុមប្រភេទ', 'Groups')}</button>
        <button type="button" class="tk-btn" id="fcols">⚙ ${t('ជួរឈរ', 'Columns')}</button>
        <button type="button" class="tk-btn pri" id="fmail">✉ ${t('ផ្ញើអ៊ីមែលតាមដាន', 'Send follow-up email')}</button>
      </div>
      <div class="tk-pills">${pills('st', t('ស្ថានភាព', 'Status'), uniq('Status'))}${pills('pri', t('អាទិភាព', 'Priority'), uniq('Priority'))}${pills('grp', t('ក្រុម L1', 'Group L1'), Array.from(new Set(uniq('Task Category').map(grpOf))).sort())}${F.grp ? pills('cat', t('ប្រភេទ L2', 'Category L2'), uniq('Task Category').filter(c => grpOf(c) === F.grp)) : ''}</div>
      <div class="tk-src">${t('បង្ហាញ', 'Showing')} ${rows.length} / ${ROWS.length} · ${t('ធ្វើបច្ចុប្បន្នភាព', 'Updated')} ${AT ? pad(new Date(AT).getHours()) + ':' + pad(new Date(AT).getMinutes()) : '–'}</div>
      ${selBar()}
      <div class="tbl-wrap"><table class="tk-tbl" data-nocols style="width:${shownCols().reduce((n, h) => n + wOf(h), 0)}px"><colgroup>${shownCols().map(h => `<col data-h="${esc(h)}" style="width:${wOf(h)}px">`).join('')}</colgroup><thead><tr>${shownCols().map(h => `<th draggable="true" data-h="${esc(h)}">${esc(h)}<i class="rz" data-h="${esc(h)}"></i></th>`).join('')}</tr></thead>
      <tbody>${rows.length ? rows.map(r => `<tr data-id="${esc(val(r, 'Task ID'))}" class="${isLate(r) ? 'late ' : ''}${val(r, 'Task ID') === SEL ? 'sel' : ''}">${shownCols().map(h => cell(h, val(r, h), r)).join('')}</tr>`).join('') : `<tr><td colspan="${shownCols().length || 1}">${t('មិនមានកិច្ចការ', 'No matching tasks.')}</td></tr>`}</tbody></table></div>`;
    wireCols(); wireSel();
    $$('.tk-card').forEach(b => { b.onclick = () => { F.card = F.card === b.dataset.card ? '' : b.dataset.card; saveF(); render(); }; });
    const bind = (id, key) => { $(id).onchange = e => { F[key] = e.target.value; saveF(); render(); }; };
    bind('#fow', 'owner');
    $$('.pill-btn').forEach(b => { b.onclick = () => { const k = b.dataset.k; F[k] = F[k] === b.dataset.v ? '' : b.dataset.v; if (k === 'grp') F.cat = ''; saveF(); render(); }; });
    $$('.pill-all').forEach(b => { b.onclick = () => { F[b.dataset.k] = ''; if (b.dataset.k === 'grp') F.cat = ''; saveF(); render(); }; });
    $('#fgrp').onclick = groupsDialog;
    $('#fq').oninput = e => { F.q = e.target.value; saveF(); clearTimeout(render.t); render.t = setTimeout(() => { const p = e.target.selectionStart; render(); const el = $('#fq'); el.focus(); el.setSelectionRange(p, p); }, 250); };
    $('#fcols').onclick = colsDialog; $('#fmail').onclick = () => mailDialog(rows);
    $('#fclr').onclick = () => { F = { q: '', st: '', owner: '', pri: '', cat: '', grp: '', card: '' }; saveF(); render(); };
  }



  // ---------------------------------------------------------------- click a task: send email for that one task (Outlook opens with the text already in the body)
  const rowById = id => ROWS.find(r => val(r, 'Task ID') === id);
  function selBar() {
    const r = SEL && rowById(SEL);
    if (!r) return `<div class="tk-sel off">${t('ចុចលើកិច្ចការមួយ ដើម្បីផ្ញើអ៊ីមែលតាមដាន', 'Click a task to send a follow-up email for it')}</div>`;
    const owner = val(r, 'Owner'); let to = ''; try { to = (JSON.parse(get('tk_mails')) || {})[owner] || ''; } catch (e) { /* none */ }
    return `<div class="tk-sel"><b>${esc(SEL)}</b> · ${esc(owner || '–')} <input id="sTo" type="email" placeholder="${t('អ៊ីមែល PIC', 'PIC email')}" value="${esc(to)}">
      <button type="button" class="tk-btn pri" id="sOut" title="Opens in Outlook with the task table">📧 ${t('ផ្ញើអ៊ីមែល (Outlook)', 'Send email (Outlook)')}</button>
      <button type="button" class="tk-btn" id="sCopy">📋 ${t('ចម្លងតារាង', 'Copy with table')}</button>
      <button type="button" class="tk-btn" id="sWeb" title="Outlook on the web (plain text)">🌐 Web</button>
      <span class="tk-hint" id="sNote"></span>
      <button type="button" class="tk-btn" id="sX">✕</button></div>`;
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
    const th = 'style="background:#011e41;color:#ffffff;padding:6px 9px;border:1px solid #011e41;text-align:left;font-size:12px;font-family:Calibri,Arial,sans-serif"';
    const td = 'style="padding:6px 9px;border:1px solid #c9d3e0;vertical-align:top;font-size:12px;font-family:Calibri,Arial,sans-serif"';
    const tdRed = td.replace('font-size:12px', 'color:#c62828;font-size:12px');
    const pri = val(r, 'Priority'), hiP = /high|urgent|critical/i.test(pri);
    const dueCell = (dShow(val(r, 'Due Date')) || '–') + (days ? `<br><b>overdue ${days} d</b>` : '');
    const bg = [val(r, 'Remarks'), val(r, 'Next Follow-up') && 'Next follow-up: ' + val(r, 'Next Follow-up')].filter(Boolean).map(esc).join('<br>');
    return `<div style="font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1f2937"><p>Dear ${esc(first)},</p><p>Your update is needed on this task:</p>
<table style="border-collapse:collapse"><tr><th ${th}>Task ID</th><th ${th}>Action item</th><th ${th}>Due</th><th ${th}>Priority</th><th ${th}>Status</th></tr>
<tr><td ${td}>${esc(id)}</td><td ${td}>${esc(val(r, 'Action Item'))}</td><td ${days ? tdRed : td}>${dueCell}</td><td ${td}${hiP ? ' bgcolor="#f1e5fa"' : ''}><b>${esc(pri)}</b></td><td ${td} bgcolor="#d4e1f5"><b>${esc(val(r, 'Status'))}</b></td></tr></table>
${bg ? `<p><b>Background:</b><br>${bg}</p>` : ''}
<p><b>Please reply with:</b> progress %, any blocker or support needed, and the new completion date.<br>Reply by end of day tomorrow.</p><p>Thank you.<br>Best regards,</p></div>`;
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
    $$('.tk-tbl tbody tr[data-id]').forEach(tr => { tr.onclick = () => { if (getSelection().toString()) return; SEL = SEL === tr.dataset.id ? '' : tr.dataset.id; render(); }; });
    const r = SEL && rowById(SEL); if (!r) return;
    const keep = () => { const v = $('#sTo').value.trim(); if (v) { let m = {}; try { m = JSON.parse(get('tk_mails')) || {}; } catch (e) { /* none */ } m[val(r, 'Owner')] = v; set('tk_mails', JSON.stringify(m)); } return v; };
    $('#sOut').onclick = () => {
      const m = oneMail(r); downloadEml(keep(), m.subject, oneMailHtml(r));
      $('#sNote').textContent = t('បើកឯកសារដែលទើបទាញយក (ចុចលើវាខាងក្រោមកម្មវិធីរុករក) ដើម្បីបើកក្នុង Outlook។', 'Now click the downloaded file at the bottom of your browser: it opens in Outlook with the table.');
    };
    $('#sCopy').onclick = async () => { const ok = await copyRich(oneMailHtml(r), oneMail(r).body); $('#sNote').textContent = ok ? t('បានចម្លង។ បិទភ្ជាប់ក្នុង Outlook (Ctrl+V)។', 'Copied with the table. Paste into Outlook (Ctrl+V).') : t('មិនអាចចម្លងបាន។', 'Could not copy.'); };
    $('#sWeb').onclick = () => { const m = oneMail(r); window.open('https://outlook.office.com/mail/deeplink/compose?to=' + encodeURIComponent(keep()) + '&subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(m.body.replace(/\r\n/g, '\n')), '_blank', 'noopener'); };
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

  const pills = (k, label, list) => `<div class="pg"><span class="pl">${label}</span><button type="button" class="pill-all${F[k] ? '' : ' on'}" data-k="${k}">${t('ទាំងអស់', 'All')}</button>${list.map(v => `<button type="button" class="pill-btn${F[k] === v ? ' on' : ''}" data-k="${k}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>`;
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
      $('#cl').innerHTML = o.map((h, i) => `<div class="tk-row"><label><input type="checkbox" data-h="${esc(h)}"${CL.hidden.includes(h) ? '' : ' checked'}> ${esc(h)}</label><button type="button" class="tk-btn" data-up="${i}"${i ? '' : ' disabled'}>▲</button><button type="button" class="tk-btn" data-dn="${i}"${i < o.length - 1 ? '' : ' disabled'}>▼</button></div>`).join('');
      $$('#cl input').forEach(c => { c.onchange = () => { CL.hidden = CL.hidden.filter(x => x !== c.dataset.h); if (!c.checked) CL.hidden.push(c.dataset.h); saveCL(); render(); }; });
      const mv = (i, d) => { const x = colOrder(); const [m] = x.splice(i, 1); x.splice(i + d, 0, m); CL.order = x; saveCL(); draw(); render(); };
      $$('#cl [data-up]').forEach(b => { b.onclick = () => mv(+b.dataset.up, -1); });
      $$('#cl [data-dn]').forEach(b => { b.onclick = () => mv(+b.dataset.dn, 1); });
    };
    draw();
    $('#cAll').onclick = () => { CL.hidden = []; saveCL(); draw(); render(); };
    $('#cRst').onclick = () => { CL = { hidden: [], widths: {}, order: [] }; saveCL(); draw(); render(); };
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
    const th = 'style="background:#011e41;color:#fff;padding:6px 8px;border:1px solid #c9d3e0;text-align:left;font-size:12px"';
    const td = 'style="padding:6px 8px;border:1px solid #c9d3e0;vertical-align:top;font-size:12px"';
    const tr = r => `<tr>${cols.map(c => { let v = val(r, c); if (/date|follow-up/i.test(c)) v = dShow(v); const lateC = c === 'Due Date' && isLate(r) ? ' style="padding:6px 8px;border:1px solid #c9d3e0;vertical-align:top;font-size:12px;color:#c62828;font-weight:bold"' : ' ' + td; return `<td${lateC}>${esc(v)}</td>`; }).join('')}</tr>`;
    const table = `<table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif"><thead><tr>${cols.map(c => `<th ${th}>${esc(c)}</th>`).join('')}</tr></thead><tbody>${mine.map(tr).join('')}</tbody></table>`;
    const html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:14px"><p>${esc(intro)}</p><p>${esc(sum)}</p>${table}<p>Thank you.<br>Best regards,</p></div>`;
    const text = `${intro}\n\n${sum}\n\n` + mine.map(r => '- ' + cols.map(c => { let v = val(r, c); if (/date|follow-up/i.test(c)) v = dShow(v); return c + ': ' + v; }).join(' | ')).join('\n') + '\n\nThank you.\nBest regards,';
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
      <div class="tk-btns"><button type="button" class="tk-btn pri" id="mOut">📧 ${t('បើក Outlook', 'Open in Outlook')}</button><button type="button" class="tk-btn" id="mCopy">📋 ${t('ចម្លងអ៊ីមែល', 'Copy email body')}</button><span class="sp"></span><button type="button" class="tk-btn" id="mX">${t('បិទ', 'Close')}</button></div>`);
    let cur;
    const paint = () => { owner = $('#mOwn').value; withDone = $('#mDone').checked; cur = mailParts(owner, rows, withDone); $('#mPrev').innerHTML = cur.html; $('#mTo').value = mails[owner] || ''; $('#mNote').textContent = ''; };
    $('#mOwn').onchange = paint; $('#mDone').onchange = paint; paint();
    const keepTo = () => { const v = $('#mTo').value.trim(); if (v) { mails[owner] = v; set('tk_mails', JSON.stringify(mails)); } return v; };
    $('#mCopy').onclick = async () => { keepTo(); $('#mNote').textContent = (await copyRich(cur.html, cur.text)) ? t('បានចម្លង។ បិទភ្ជាប់ក្នុង Outlook (Ctrl+V)។', 'Copied with formatting. Paste into Outlook (Ctrl+V).') : t('មិនអាចចម្លងបាន។ ជ្រើសតារាងខាងលើ ហើយចម្លងដោយដៃ។', 'Could not copy. Select the table above and copy it by hand.'); };
    $('#mOut').onclick = async () => {
      const to = keepTo(), ok = await copyRich(cur.html, cur.text);
      const body = 'Dear ' + (owner.split(/[ ,]+/)[0] || owner) + ',\r\n\r\n[Paste the task table here: Ctrl+V]\r\n\r\nThank you.\r\nBest regards,';
      location.href = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(cur.subject) + '&body=' + encodeURIComponent(body);
      $('#mNote').textContent = ok ? t('Outlook កំពុងបើក។ តារាងបានចម្លងរួច៖ បិទភ្ជាប់ (Ctrl+V) ក្នុងអ៊ីមែល។', 'Outlook is opening. The table is copied: paste it (Ctrl+V) into the email.') : t('Outlook កំពុងបើក។ សូមចុច "ចម្លងអ៊ីមែល" រួចបិទភ្ជាប់។', 'Outlook is opening. Press "Copy email body" and paste it into the email.');
    };
    $('#mX').onclick = () => bg.remove();
  }
  let toastT = 0;
  function toast(m) { const el = $('#toast'); if (!el) return; el.textContent = m; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3000); }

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
