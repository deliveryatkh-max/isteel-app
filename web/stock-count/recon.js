/* Count report › Reconcile, Side by side, Upload paper count (admin only).
   Kim, 28 Dec 2026: "can i have these three with tab to switch for admin first?"
   countrep() in desk.js hands over its figures (c); this file only draws them and saves through it. */
(function () {
  'use strict';
  const SC = window.SC;
  const T = SC.T, esc = SC.esc, fmtQty = SC.fmtQty, round3 = SC.round3, toast = SC.toast;
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const bare = v => String(v == null ? '' : v).trim().replace(/^0+(?=\d)/, '').toUpperCase();
  const sum = (L, f) => round3(L.reduce((n, r) => n + (Number(f(r)) || 0), 0));
  const signed = v => (v == null ? '—' : `<span class="${v < 0 ? 'out' : v > 0 ? 'in' : ''}">${v > 0 ? '+' : ''}${fmtQty(v)}</span>`);
  const qty = (v, u) => (v == null ? '—' : fmtQty(v) + ' ' + esc(u));
  const dm = d => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '');
  const btn = (attr, label, cls) => `<button type="button" class="rcbtn ${cls || ''}" ${attr}>${label}</button>`;

  const CATS = [['all', 'ទាំងអស់', 'All materials'], ['match', 'ត្រូវ', 'Match'], ['mix', 'Batch ច្រឡំ', 'Batch mix-up'], ['none', 'មិនទាន់រាប់', 'Nothing counted'],
    ['part', 'រាប់បានខ្លះ', 'Partly counted'], ['short', 'ខ្វះ', 'Short'], ['over', 'លើស', 'Over'], ['na', 'មិនប្រៀបធៀប', 'Not compared']];
  const ORDER = { mix: 0, short: 1, over: 2, part: 3, none: 4, na: 5, match: 6 };
  const catName = k => { const x = CATS.find(a => a[0] === k); return T(x[1], x[2]); };

  // One row per material + unit, with its batches under it.
  function materials(c) {
    const by = {};
    c.rows('mb').forEach(r => { const k = String(r.material).toUpperCase() + '|' + String(r.uom).toUpperCase(); (by[k] = by[k] || []).push(r); });
    return c.rows('mat').map(m => {
      const k = String(m.material).toUpperCase() + '|' + String(m.uom).toUpperCase(), L = by[k] || [];
      const over = L.filter(r => r.diff > 0), short = L.filter(r => r.diff < 0), nc = L.filter(r => r.res === 'todo'), na = L.some(r => r.res === 'na');
      const up = sum(over, r => r.diff), down = round3(sum(nc, r => (r.sys > 0 ? r.sys : 0)) - sum(short, r => r.diff)), mixed = up > 0 && down > 0 && Math.min(up, down) >= 0.3 * Math.max(up, down);
      const cat = L.length && nc.length === L.length ? 'none' : !over.length && !short.length && !nc.length ? (na ? 'na' : 'match')
        // A mix-up only when the two sides are of a similar size: a little over next to a big short is a short.
        : mixed ? 'mix' : short.length && over.length ? (up > down ? 'over' : 'short') : short.length ? 'short' : over.length ? 'over' : 'part';
      return Object.assign(m, { k: k, lots: L, cat: cat, gap: round3((m.cnt || 0) - m.sys), overQ: sum(over, r => r.diff), shortQ: round3(sum(short, r => r.diff) - sum(nc, r => r.sys)), ncN: nc.length, closed: cat === 'match' || !!m.conf });
    });
  }
  function why(m) {
    const t = (cls, s, more) => `<span class="rctag ${cls}">${s}</span>${more ? `<small>${more}</small>` : ''}`;
    if (m.cat === 'mix') return t('amb', catName('mix'), `${T('លើស', 'Over')} +${fmtQty(m.overQ)} ${T('ក្នុង Batch មួយ', 'in one batch')}, ${fmtQty(m.shortQ)} ${T('ក្នុង Batch ផ្សេង', 'in another')}`);
    if (m.cat === 'short') return t('red', catName('short'), m.ncN ? m.ncN + ' ' + T('Batch មិនទាន់រាប់', 'batches not counted') : '');
    if (m.cat === 'over') return t('blu', catName('over'));
    if (m.cat === 'match') return t('grn', catName('match'));
    if (m.cat === 'part') return t('gry', catName('part'), m.ncN + ' ' + T('Batch មិនទាន់រាប់', 'batches not counted'));
    return t('gry', catName(m.cat));
  }
  const confBtn = m => (m.conf ? `<span class="crok ${m.conf}">✓ ${T('បានបញ្ជាក់', 'Confirmed')}</span>`
    : m.res === 'todo' ? '' : btn(`data-conf="${esc(m.k)}"`, m.gap > 0 ? T('បញ្ជាក់ថាលើស', 'Confirm over') : m.gap < 0 ? T('បញ្ជាក់ថាខ្វះ', 'Confirm short') : T('បញ្ជាក់ថាត្រូវ', 'Confirm match')));
  function confirmMat(c, m) {
    const k = m.gap > 0 ? 'over' : m.gap < 0 ? 'short' : 'match';
    const note = [c.autoText(m, k), c.unauto(m.remark)].filter(Boolean).join(' · ');
    c.remSave([c.item(m, note, k, 'mat')]);
  }
  // Every bin of a material: where the list has it and where it was counted.
  function binsOf(c, keys) {
    const want = new Set(keys), out = new Set();
    c.atoms().forEach(a => { if (!want.has(String(a.material).toUpperCase() + '|' + String(a.uom).toUpperCase())) return;
      if (a.bin !== '—') out.add(a.bin); (a.src || []).forEach(x => out.add(x.bin)); });
    return Array.from(out);
  }

  // ------------------------------------------------------------ 1. reconcile
  function reconcile(c) {
    const CR = c.CR, all = materials(c), n = {};
    all.forEach(m => { n[m.cat] = (n[m.cat] || 0) + 1; });
    CR.rec = CR.rec && (CR.rec === 'all' || n[CR.rec]) ? CR.rec : 'all';
    const keys = ['material', 'desc', 'sys', 'cnt', 'gap', 'cat'];
    let L = CR.rec === 'all' ? all : all.filter(m => m.cat === CR.rec);
    const s = CR.rcSort;
    L.sort(s ? (a, b) => { const k = keys[s.i], x = k === 'cat' ? ORDER[a.cat] : a[k], y = k === 'cat' ? ORDER[b.cat] : b[k];
      return s.d * (typeof x === 'number' || typeof y === 'number' ? (x || 0) - (y || 0) : String(x).localeCompare(String(y), undefined, { numeric: true })); }
      : (a, b) => ORDER[a.cat] - ORDER[b.cat] || Math.abs(b.gap) - Math.abs(a.gap));
    const closed = all.filter(m => m.closed).length, pc = all.length ? Math.round(closed / all.length * 100) : 0;
    const heads = [T('សម្ភារៈ', 'Material'), T('ការពិពណ៌នា', 'Description'), T('ប្រព័ន្ធ', 'System'), T('រាប់បាន', 'Counted'), T('ខុសគ្នាសុទ្ធ', 'Net gap'), T('មូលហេតុ', 'Why')];
    const tr = m => `<tr class="go" data-mat="${esc(m.k)}"><td><b>${esc(m.material)}</b></td><td>${esc(m.desc)}</td><td class="num">${qty(m.sys, m.uom)}</td><td class="num">${m.res === 'todo' ? '—' : qty(m.cnt, m.uom)}</td><td class="num"><b>${signed(m.gap)}</b></td><td class="rcwhy">${why(m)}</td>
      <td class="rcact">${m.cat === 'mix' ? btn(`data-side="${esc(m.k)}"`, T('ផ្គូផ្គង Batch', 'Match batches'), 'navy') : ''}${m.closed ? '' : btn(`data-assign="${esc(m.k)}"`, m.cat === 'none' || m.cat === 'part' ? T('ចាត់ឱ្យរាប់', 'Assign count') : T('រាប់ម្តងទៀត', 'Count again'))}${m.cat === 'mix' ? '' : confBtn(m)}</td></tr>`;
    const max = CR.rcMax || 200;
    const html = `<div class="rcchips">${CATS.filter(a => a[0] === 'all' || n[a[0]]).map(a => `<button type="button" class="rcchip${CR.rec === a[0] ? ' on' : ''}" data-rec="${a[0]}"><b>${fmtQty(a[0] === 'all' ? all.length : n[a[0]])}</b><span>${T(a[1], a[2])}</span></button>`).join('')}</div>
      <div class="rcbar"><b>${T('បានបិទ', 'Closed')}</b><div><i style="width:${pc}%"></i></div><b>${fmtQty(closed)} / ${fmtQty(all.length)}</b></div>
      <p class="rctools">${btn('data-dl="again"', '⬇ ' + T('បញ្ជីរាប់ម្តងទៀត', 'Recount list'))}${btn('data-dl="adj"', '⬇ ' + T('បញ្ជីកែក្នុង SAP', 'SAP adjustment list'))}</p>
      <section class="screp"><table class="rep crtab rc" data-nosort data-nocols><thead><tr>${heads.map((h, i) => `<th data-nosort data-rcs="${i}" class="${i > 1 && i < 5 ? 'num' : ''}" style="cursor:pointer">${h}${s && s.i === i ? (s.d > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th data-nosort>${T('ជំហានបន្ទាប់', 'Next step')}</th></tr></thead>
      <tbody>${L.slice(0, max).map(tr).join('') || `<tr><td colspan="7" class="muted">${T('គ្មាន', 'Nothing here')}</td></tr>`}</tbody></table>
      ${L.length > max ? `<p>${btn('data-more', T('បង្ហាញបន្ថែម', 'Show more') + ` (${fmtQty(L.length - max)})`)}</p>` : ''}</section>`;
    const wire = () => {
      const find = k => all.find(m => m.k === k);
      $$('[data-rec]').forEach(b => { b.onclick = () => { CR.rec = b.dataset.rec; CR.rcMax = 0; c.draw(); }; });
      $$('[data-rcs]').forEach(h => { h.onclick = () => { const i = Number(h.dataset.rcs); CR.rcSort = { i: i, d: s && s.i === i ? -s.d : 1 }; c.draw(); }; });
      const open = k => { c.mark(); CR.side = k; CR.tab = 'side'; window.scrollTo(0, 0); c.draw(); };
      $$('tr[data-mat]').forEach(t => { t.onclick = () => open(t.dataset.mat); });
      $$('[data-side]').forEach(b => { b.onclick = e => { e.stopPropagation(); open(b.dataset.side); }; });
      $$('[data-assign]').forEach(b => { b.onclick = e => { e.stopPropagation(); c.assign(binsOf(c, [b.dataset.assign])); }; });
      $$('[data-conf]').forEach(b => { b.onclick = e => { e.stopPropagation(); confirmMat(c, find(b.dataset.conf)); }; });
      $$('.rcact .crok').forEach(x => { x.onclick = e => e.stopPropagation(); });
      if ($('[data-more]')) $('[data-more]').onclick = () => { CR.rcMax = max + 300; c.draw(); };
      $$('[data-dl]').forEach(b => { b.onclick = () => {
        if (b.dataset.dl === 'again') {   // the bins to go back to: every material shown that is not closed
          const want = new Set(L.filter(m => !m.closed).map(m => m.k));
          const rows = c.atoms().filter(a => want.has(String(a.material).toUpperCase() + '|' + String(a.uom).toUpperCase()));
          c.download('Recount list ' + c.today + '.csv', [['Bin', 'Material', 'Description', 'Batch', 'SLoc', 'UoM', 'System', 'Counted', 'Physical Bin', 'New count']]
            .concat(rows.sort((x, y) => String(x.bin).localeCompare(String(y.bin), undefined, { numeric: true })).map(a => [a.bin, a.material, a.desc, a.batch, a.sloc, a.uom, a.sys, a.cnt == null ? '' : a.cnt, a.phys || '', ''])));
        } else {   // confirmed lines with a difference only: nothing goes to SAP that nobody has checked
          const rows = c.rows('mb').filter(r => r.conf && r.diff);
          if (!rows.length) return toast(T('មិនទាន់មានជួរខុសគ្នាដែលបានបញ្ជាក់', 'No confirmed differences yet. Confirm short or over lines first.'));
          c.download('SAP adjustment list ' + c.today + '.csv', [['Material', 'Description', 'Batch', 'SLoc', 'UoM', 'System', 'Counted', 'Diff', 'Remark']]
            .concat(rows.map(r => [r.material, r.desc, r.batch, r.sloc, r.uom, r.sys, r.cnt == null ? 0 : r.cnt, r.diff, r.remark || ''])));
        }
      }; });
    };
    return { html: html, wire: wire };
  }

  // ------------------------------------------------------------ 2. one material side by side
  function side(c) {
    const CR = c.CR, all = materials(c), m = all.find(x => x.k === CR.side);
    const pick = `<p class="rcpick"><label>${T('សម្ភារៈ', 'Material')} <input id="rcPick" list="rcList" autocomplete="off" placeholder="${T('វាយលេខ ឬឈ្មោះ', 'Type a code or name')}" value="${m ? esc(m.material + ' · ' + m.desc) : ''}"></label>
      <datalist id="rcList">${all.map(x => `<option value="${esc(x.material + ' · ' + x.desc)}">`).join('')}</datalist></p>`;
    const picked = () => { const p = $('#rcPick'); if (!p) return;
      p.onfocus = () => p.select();
      p.onchange = () => { const q = p.value.split(' · ')[0].trim().toUpperCase(), x = all.find(y => String(y.material).toUpperCase() === q); if (x) { c.mark(); CR.side = x.k; c.draw(); } }; };
    if (!m) return { html: pick + `<p class="muted">${T('ជ្រើសសម្ភារៈ ឬចុចជួរក្នុង Reconcile។', 'Pick a material here, or tap a row in Reconcile.')}</p>`, wire: picked };
    const atoms = c.atoms().filter(a => String(a.material).toUpperCase() + '|' + String(a.uom).toUpperCase() === m.k);
    const sap = atoms.filter(a => a.bin !== '—' && a.sys), floor = [].concat(...atoms.map(a => a.src || []));
    const line = (a, b) => `<div class="rcline"><span>${a}</span><b>${b}</b></div>`;
    const card = (title, rows, total) => `<div class="rccard"><h3>${title}</h3><div class="rclist">${rows.join('') || `<p class="muted">—</p>`}</div>${line(`<b>${T('សរុប', 'Total')}</b>`, total)}</div>`;
    const cards = `<div class="rccards">${card(T('SAP និយាយថា', 'SAP says'), sap.map(a => line(`Batch ${esc(a.batch || '—')} · ${esc(a.bin)}`, fmtQty(a.sys))), qty(m.sys, m.uom))}
      ${card(T('រាប់បាននៅកន្លែងពិត', 'Counted on the floor'), floor.map(x => line(`Batch ${esc(x.batch || '—')} · ${esc(x.bin)}<small>${esc(x.who || '')} ${dm(x.date)}</small>`, x.cnt == null ? '—' : fmtQty(x.cnt))), m.res === 'todo' ? '—' : qty(m.cnt, m.uom))}</div>`;
    // The batch counted over goes to the batch short or not counted whose gap is closest to it.
    const gapOf = r => (r.res === 'todo' ? -r.sys : r.diff), over = m.lots.filter(r => r.diff > 0), under = m.lots.filter(r => gapOf(r) < 0);
    let from = over.slice().sort((a, b) => (a.sys > 0) - (b.sys > 0) || b.diff - a.diff)[0];
    const to = from && under.slice().sort((a, b) => Math.abs(gapOf(a) + from.diff) - Math.abs(gapOf(b) + from.diff))[0];
    const sug = from && to ? `<div class="rcsug"><b>${T('យោបល់', 'Suggestion')}: ${T('ចំនួនដែលរាប់ជា Batch', 'what was counted as batch')} ${esc(from.batch)} ${T('គឺ Batch', 'is batch')} ${esc(to.batch)}</b>
        <span>${T('ឥឡូវ', 'Now')}: ${signed(gapOf(to))} ${T('និង', 'and')} ${signed(from.diff)}. ${T('ក្រោយផ្គូផ្គង', 'After matching')}: <b>${signed(round3(gapOf(to) + from.diff))}</b></span>
        <p>${btn('data-link', T('ផ្គូផ្គង Batch', 'Match batches'), 'navy')}</p></div>` : '';
    const lots = `<section class="screp"><table class="rep crtab rc" data-nosort data-nocols><thead><tr><th>Batch</th><th class="num">${T('ប្រព័ន្ធ', 'System')}</th><th class="num">${T('រាប់បាន', 'Counted')}</th><th class="num">${T('ខុសគ្នា', 'Diff')}</th><th>${T('ស្ថានភាព', 'Status')}</th></tr></thead><tbody>
      ${m.lots.map(r => `<tr><td>${esc(r.batch)}</td><td class="num">${qty(r.sys, r.uom)}</td><td class="num">${r.res === 'todo' ? T('មិនទាន់រាប់', 'Not counted') : qty(r.cnt, r.uom)}</td><td class="num"><b>${signed(r.diff)}</b></td><td>${r.status ? `<span class="crok ${r.conf}">${esc(r.status)}</span>` : '—'}</td></tr>`).join('')}</tbody></table></section>`;
    const names = m.lots.map(r => r.batch).filter(Boolean);
    const opts = (L, sel) => L.map(v => `<option${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const hand = names.length > 1 ? `<p class="rcpick">${T('ផ្គូផ្គងដោយដៃ៖ Batch', 'Match by hand: batch')} <select id="rcFrom">${opts(names, from && from.batch)}</select> ${T('គឺ Batch', 'is batch')} <select id="rcTo">${opts(names, to ? to.batch : names.find(v => !from || v !== from.batch))}</select> ${btn('data-hand', T('ផ្គូផ្គង', 'Match'))}</p>` : '';
    const links = c.links().filter(x => x.material === String(m.material).toUpperCase() && x.uom === String(m.uom).toUpperCase());
    const linked = links.map(x => `<p class="rclinked">✓ ${T('Batch', 'Batch')} <b>${esc(x.from)}</b> ${T('រាប់ជា Batch', 'is counted as batch')} <b>${esc(x.to)}</b> ${btn(`data-unlink="${esc(x.from)}"`, '↺ ' + T('ដក', 'Undo'))}</p>`).join('');
    const html = `${pick}<h2 class="rch">${esc(m.material)} · ${esc(m.desc)}</h2>
      <p class="rctools">${T('ខុសគ្នាសុទ្ធ', 'Net gap')} <b>${signed(m.gap)} ${esc(m.uom)}</b> ${btn('data-again', T('រាប់ម្តងទៀត', 'Count again'))} ${confBtn(m)}${m.conf ? btn('data-undoconf', '↺ ' + T('ដកការបញ្ជាក់', 'Undo confirm')) : ''}</p>
      ${cards}${linked}${sug}${lots}${hand}
      <p class="muted">${T('មិនប្តូរអ្វីក្នុង SAP ឬស្តុកទេ។ ការផ្គូផ្គងភ្ជាប់ជួរក្នុងរបាយការណ៍នេះ ហើយអាចដកវិញបាន។', 'Nothing changes in SAP or stock. Matching only joins the two batches in this report, and you can undo it.')}</p>`;
    const wire = () => {
      picked();
      const link = (a, b) => { if (!a || !b || bare(a) === bare(b)) return toast(T('ជ្រើស Batch ពីរផ្សេងគ្នា', 'Pick two different batches.')); c.link(m, a, b); };
      if ($('[data-link]')) $('[data-link]').onclick = () => link(from.batch, to.batch);
      if ($('[data-hand]')) $('[data-hand]').onclick = () => link($('#rcFrom').value, $('#rcTo').value);
      $$('[data-unlink]').forEach(b => { b.onclick = () => c.link(m, b.dataset.unlink, ''); });
      $('[data-again]').onclick = () => c.assign(binsOf(c, [m.k]));
      if ($('[data-conf]')) $('[data-conf]').onclick = () => confirmMat(c, m);
      if ($('[data-undoconf]')) $('[data-undoconf]').onclick = () => c.unconfirmMat(m);
    };
    return { html: html, wire: wire };
  }

  // ------------------------------------------------------------ 3. upload paper counts
  const UP = { grid: null, file: '', map: null, rows: [], date: '', replace: false, busy: '', done: null };
  const FIELDS = [['bin', 'ទីតាំង', 'Bin', /bin|location|ទីតាំង/i], ['material', 'សម្ភារៈ', 'Material', /material(?!.*desc)|sku|item.?code|product.?code|^code$|^product$|សម្ភារៈ/i], ['batch', 'Batch', 'Batch', /batch|lot|coil/i],
    ['qty', 'ចំនួនរាប់', 'Counted qty', /counted.?qty|count.?qty|physical|^counted$|^qty$|quantity|ចំនួន/i], ['who', 'អ្នករាប់', 'Counted by', /counted.?by|counter|checker|^name$|អ្នករាប់/i], ['date', 'ថ្ងៃរាប់', 'Count date', /date|ថ្ងៃ/i]];
  const text = v => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v == null ? '' : v).trim());
  function dayOf(v) {
    if (v instanceof Date) { const d = new Date(v.getTime() + 12 * 36e5); return d.toISOString().slice(0, 10); }
    const s = text(v);
    if (!s) return '';
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) { const x = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/); if (x) m = [0, x[3].length === 2 ? '20' + x[3] : x[3], x[2], x[1]]; }   // dd/mm/yyyy
    return m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : '?';
  }
  function guess(head) {
    const map = {}, used = new Set();
    FIELDS.forEach(f => { const i = head.findIndex((h, j) => !used.has(j) && f[3].test(h)); map[f[0]] = i; if (i >= 0) used.add(i); });
    return map;
  }
  // The file's rows as typed, before checking. Rows with no qty are lines nobody counted: left out.
  function readRows() {
    const g = UP.grid, at = k => UP.map[k];
    UP.rows = g.rows.map((r, i) => { const v = k => (at(k) >= 0 ? r[at(k)] : '');
      return { n: g.first + i, bin: text(v('bin')), material: text(v('material')).replace(/\.0+$/, ''), batch: text(v('batch')), qty: text(v('qty')).replace(/,/g, ''), who: text(v('who')), day: dayOf(v('date')) };
    }).filter(r => r.qty !== '');
  }
  function check(c) {
    const S = SC.S, squash = v => String(v).toUpperCase().replace(/[\s._-]/g, '');
    const bins = {}, near = {}; (S.bins || []).forEach(b => { const up = String(b.bin).toUpperCase(); bins[up] = b.bin; const k = squash(up); near[k] = k in near ? '' : b.bin; });
    const prod = {}; (S.products || []).forEach(p => { prod[bare(p.material)] = p; });
    const inBin = {}; (S.stock || []).forEach(l => { const k = String(l.bin).toUpperCase() + '|' + bare(l.material); (inBin[k] = inBin[k] || []).push(l); });
    const counted = c.counted(), seen = {}, back = S.settings && S.settings.backDays != null ? Number(S.settings.backDays) : 0;
    const first = c.daysAgo(back);
    UP.rows.forEach(r => {
      r.err = ''; r.info = ''; r.old = null; r.line = null;
      const bad = (field, msg) => { if (!r.err) { r.err = msg; r.field = field; } };
      const day = r.day || UP.date, bin = bins[r.bin.toUpperCase()] || near[squash(r.bin)] || '';
      r.useDay = day; r.useBin = bin;
      if (day === '?') bad('day', T('ថ្ងៃមិនត្រឹមត្រូវ', 'Date not understood'));
      else if (day > c.today) bad('day', T('ថ្ងៃនៅអនាគត', 'Date is in the future'));
      else if (day < first) bad('day', T('ថ្ងៃចាស់ពេក', 'Date too old'));
      if (!bin) bad('bin', T('រកមិនឃើញទីតាំង', 'Bin not found'));
      const code = bare(r.material), lines = inBin[String(bin).toUpperCase() + '|' + code] || [], p = prod[code];
      if (!code || (!p && !lines.length)) bad('material', T('រកមិនឃើញសម្ភារៈ', 'Material not found'));
      let s = null;
      if (r.batch) s = lines.find(l => bare(l.batch) === bare(r.batch)) || null;
      else { const held = lines.filter(l => Number(l.book)); if (held.length > 1) bad('batch', T('ត្រូវការ Batch', 'Batch needed')); else s = held[0] || (lines.length === 1 ? lines[0] : null); }
      const uom = String(s ? s.uom : lines[0] ? lines[0].uom : (p && p.uom) || 'PC').toUpperCase(), q = Number(r.qty);
      r.uom = uom;
      if (!/^\d+(\.\d+)?$/.test(r.qty)) bad('qty', T('ចំនួនមិនមែនជាលេខ', 'Qty is not a number'));
      else if (uom === 'PC' && q % 1) bad('qty', T('ចំនួន PC ត្រូវជាចំនួនគត់', 'Pieces must be a whole number'));
      r.line = s; r.useMaterial = s ? s.material : lines[0] ? lines[0].material : p ? p.material : r.material;
      r.useBatch = s ? s.batch : r.batch || r.useMaterial;
      if (!r.err && !s) r.info = T('ថ្មីក្នុងទីតាំងនេះ', 'New in this bin');
      if (r.err) return;
      const key = [bin, r.useMaterial, bare(r.useBatch), day].join('|').toUpperCase();
      if (seen[key]) { r.twice = true; r.info = T('មានពីរដងក្នុងឯកសារ៖ បូកបញ្ចូលគ្នា', 'Twice in the file: added together'); seen[key].twice = true; } else { r.twice = false; seen[key] = r; }
      if (bin && r.line !== undefined) { const o = counted[key]; if (o != null) r.old = o; }
    });
  }
  const ready = r => !r.err && (r.old == null || UP.replace);
  // One send per bin, date and counter, as the count screen sends a bin.
  function groups(tag) {
    const by = {};
    UP.rows.filter(ready).forEach(r => {
      const g = by[[r.useBin, r.useDay, r.who].join('|')] || (by[[r.useBin, r.useDay, r.who].join('|')] = { bin: r.useBin, day: r.useDay, who: r.who, lines: {}, rows: [] });
      const k = String(r.useMaterial + '|' + bare(r.useBatch)).toUpperCase(), x = g.lines[k] || (g.lines[k] = { r: r, q: 0 });
      x.q = round3(x.q + Number(r.qty)); g.rows.push(r);
    });
    // The id comes from what is sent, so sending the same lines again is not counted twice.
    const hash = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
    return Object.keys(by).map(k => Object.assign(by[k], { id: 'paper-' + tag + '-' + hash(k + Object.keys(by[k].lines).map(x => x + '=' + by[k].lines[x].q).join(';')) }));
  }
  function payload(c, g, tag) {
    const back = g.day !== c.today;
    const lines = Object.keys(g.lines).map(k => { const x = g.lines[k], r = x.r, s = r.line, kg = SC.isKg(r.uom);
      return Object.assign(s ? { material: s.material, batch: s.batch, sloc: s.sloc } : { material: r.useMaterial, batch: r.useBatch, sloc: '', uom: r.uom, extra: true },
        { bundles: '', kg: kg ? x.q : '', pieces: kg ? '' : x.q, remark: 'Paper ' + tag + (g.who ? ' · ' + g.who : '') }, back && s ? { sys: c.bookThen(s) } : null); });
    return Object.assign(back ? { countDate: g.day } : {}, { bin: g.bin, lines: lines, photo: '', note: '', paper: g.who || 'Paper', requestId: g.id });
  }
  async function send(c) {
    const tag = UP.tag || (UP.tag = 'P' + new Date().toISOString().replace(/\D/g, '').slice(2, 14)), L = groups(tag), failed = [];
    let n = 0;
    const leave = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', leave);
    for (let i = 0; i < L.length; i++) {
      UP.busy = T('កំពុងរក្សាទុកទីតាំង ', 'Saving bin ') + (i + 1) + ' / ' + L.length + '…';
      const p = $('#upBusy'); if (p) p.textContent = UP.busy;
      try { await SC.api('submit', { count: payload(c, L[i], tag) }); n += L[i].rows.length; L[i].rows.forEach(r => { r.sent = true; }); }
      catch (e) { failed.push({ bin: L[i].bin, msg: e.message }); if (e.code === 'NET' || e.code === 'AUTH') break; }
    }
    window.removeEventListener('beforeunload', leave);
    UP.rows = UP.rows.filter(r => !r.sent); UP.busy = '';
    UP.done = { tag: tag, n: n, failed: failed };
    if (n) { try { const was = JSON.parse(localStorage.getItem('sc_paper_last') || 'null'); localStorage.setItem('sc_paper_last', JSON.stringify({ tag: tag, n: n + (was && was.tag === tag ? was.n : 0), at: c.today })); } catch (e) { /* private window */ } }
    if (!UP.rows.some(r => !r.err && r.old == null)) UP.tag = '';
    c.reload();
  }
  function upload(c) {
    const S = SC.S, back = S.settings && S.settings.backDays != null ? Number(S.settings.backDays) : 0;
    if (!UP.date) UP.date = c.latest || c.today;
    if (UP.date < c.daysAgo(back)) UP.date = c.today;
    if (UP.grid && !UP.busy) check(c);
    let last = null; try { last = JSON.parse(localStorage.getItem('sc_paper_last') || 'null'); } catch (e) { /* none */ }
    const g = UP.grid, step = (t, s, x) => `<div class="rccard"><h3>${t}</h3><p class="muted">${s}</p>${x}</div>`;
    const steps = `<div class="rccards">${step('1. ' + T('ទាញយកបញ្ជី', 'Get the list'), T('ជួរមិនទាន់រាប់ ដោយទុកប្រអប់ចំនួនទទេ។ ជ្រើសឃ្លាំងក្នុងតម្រង ដើម្បីបានបញ្ជីខ្លី។', 'Lines not counted yet, with an empty Counted qty. Use the filters above for a shorter list.'), btn('data-tmpl', '⬇ ' + T('ទាញយក', 'Download not counted')))}
      ${step('2. ' + T('បំពេញពីក្រដាស', 'Fill it from paper'), T('Excel ផ្ទាល់ខ្លួនក៏បាន។ អ្នកជ្រើសថាជួរឈរណាជា ទីតាំង សម្ភារៈ Batch និងចំនួន។', 'Your own Excel is fine too. You pick which column is Bin, Material, Batch and Qty.'),
        `<label>${T('ថ្ងៃរាប់ (ជួរដែលគ្មានថ្ងៃ)', 'Count date (rows with no date)')} <input type="date" id="upDate" value="${UP.date}" min="${c.daysAgo(back)}" max="${c.today}"></label>`)}
      ${step('3. ' + T('បញ្ចូល ហើយពិនិត្យ', 'Upload and check'), T('មិនរក្សាទុកអ្វីទេ រហូតដល់អ្នកចុច Add។', 'Nothing is saved until you press Add.'),
        `<label class="rcbtn navy">⬆ ${T('ជ្រើសឯកសារ Excel', 'Choose Excel file')}<input type="file" id="upFile" accept=".xlsx,.xls,.xlsm,.csv" hidden></label>${UP.file ? `<p class="muted">${esc(UP.file)}</p>` : ''}`)}</div>`;
    const undo = last ? `<p class="rclinked">${T('ការបញ្ចូលចុងក្រោយ', 'Last upload')} ${esc(last.at)}: ${fmtQty(last.n)} ${T('ជួរ', 'lines')} ${btn('data-undoup', '↺ ' + T('ដកការបញ្ចូលនេះ', 'Undo this upload'))}</p>` : '';
    const done = UP.done ? `<div class="rcsug"><b>✓ ${fmtQty(UP.done.n)} ${T('ជួរបានបញ្ចូល', 'lines added')}</b>${UP.done.failed.slice(0, 20).map(f => `<span class="out">${esc(f.bin)}: ${esc(f.msg)}</span>`).join('')}${UP.done.failed.length ? `<span>${T('ចុច Add ម្តងទៀត សម្រាប់ជួរដែលនៅសល់។', 'Press Add again for the lines still listed.')}</span>` : ''}</div>` : '';
    let preview = '';
    if (g) {
      const cols = `<p class="rcpick">${FIELDS.map(f => `<label>${T(f[1], f[2])} <select data-col="${f[0]}"><option value="-1">—</option>${g.head.map((h, i) => `<option value="${i}"${UP.map[f[0]] === i ? ' selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></label>`).join(' ')}</p>`;
      const need = ['bin', 'material', 'qty'].filter(k => UP.map[k] < 0);
      if (need.length) preview = cols + `<p class="out">${T('សូមជ្រើសជួរឈរ ទីតាំង សម្ភារៈ និងចំនួន។', 'Pick the columns for Bin, Material and Counted qty.')}</p>`;
      else {
        const toFix = UP.rows.filter(r => r.err).length, had = UP.rows.filter(r => !r.err && r.old != null).length, ok = UP.rows.filter(ready).length;
        const order = r => (r.err ? 0 : r.old != null ? 1 : 2), show = UP.rows.map((r, i) => [r, i]).sort((a, b) => order(a[0]) - order(b[0]) || a[1] - b[1]).slice(0, 300);
        const cell = (r, i, k, v) => (r.err && r.field === k ? `<input class="rcfix" data-fix="${i}" data-k="${k}" value="${esc(v)}" type="${k === 'day' ? 'date' : 'text'}">` : esc(v || '—'));
        const note = r => (r.err ? `<span class="rctag red">${esc(r.err)}</span>` : r.old != null ? `<span class="rctag amb">${T('បានរាប់រួច', 'Already counted')} ${fmtQty(r.old)}</span> ${UP.replace ? T('នឹងជំនួស', 'will be replaced') : T('រំលង', 'skipped')}` : `<span class="rctag grn">${T('រួចរាល់', 'Ready')}</span> ${esc(r.info)}`);
        preview = `${cols}<section class="screp"><table class="rep crtab rc" data-nosort data-nocols><thead><tr><th>${T('ជួរ', 'Row')}</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th>Batch</th><th class="num">${T('ចំនួន', 'Qty')}</th><th>${T('អ្នករាប់', 'Counted by')}</th><th>${T('ថ្ងៃ', 'Date')}</th><th>${T('ពិនិត្យ', 'Check')}</th></tr></thead><tbody>
          ${show.map(x => { const r = x[0], i = x[1]; return `<tr><td>${r.n}</td><td>${cell(r, i, 'bin', r.useBin || r.bin)}</td><td>${cell(r, i, 'material', r.material)}</td><td>${cell(r, i, 'batch', r.batch || (r.err ? '' : r.useBatch))}</td><td class="num">${r.err && r.field === 'qty' ? cell(r, i, 'qty', r.qty) : fmtQty(Number(r.qty)) + ' ' + esc(r.uom || '')}</td><td>${esc(r.who || '—')}</td><td>${cell(r, i, 'day', r.useDay)}</td><td>${note(r)}</td></tr>`; }).join('')
            || `<tr><td colspan="8" class="muted">${T('គ្មានជួរមានចំនួន', 'No rows with a counted qty.')}</td></tr>`}</tbody></table></section>
          <p class="rctools"><b>${fmtQty(ok)} ${T('រួចរាល់', 'ready')} · ${fmtQty(toFix)} ${T('ត្រូវកែ', 'to fix')} · ${fmtQty(had)} ${T('បានរាប់រួច', 'already counted')}</b>
          ${had ? `<label><input type="checkbox" id="upRep"${UP.replace ? ' checked' : ''}> ${T('ជំនួសជួរដែលបានរាប់', 'Replace already counted')}</label>` : ''}
          ${btn('data-cancel', T('បោះបង់', 'Cancel'))}${btn('data-add' + (ok ? '' : ' disabled'), T('បញ្ចូល ', 'Add ') + fmtQty(ok) + T(' ជួរ', ok === 1 ? ' count' : ' counts'), 'navy')}</p>`;
      }
    }
    const html = UP.busy ? `<p class="rcsug"><b id="upBusy">${esc(UP.busy)}</b><span>${T('សូមកុំបិទទំព័រនេះ។', 'Keep this page open.')}</span></p>` : `${steps}${done}${undo}${preview}`;
    const wire = () => {
      if (UP.busy) return;
      $('[data-tmpl]').onclick = () => c.download('Not counted ' + c.today + '.csv', [['Bin', 'Material', 'Description', 'Batch', 'UoM', 'Counted qty', 'Counted by', 'Count date']]
        .concat(c.notCounted().slice().sort((a, b) => String(a.bin).localeCompare(String(b.bin), undefined, { numeric: true })).map(r => [r.bin, r.material, r.desc, r.batch, r.uom, '', '', ''])));
      $('#upDate').onchange = e => { if (e.target.value) { UP.date = e.target.value; c.draw(); } };
      $('#upFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        toast(T('កំពុងអាន…', 'Reading…'));
        Promise.all([f.arrayBuffer(), c.xlsx()]).then(a => {
          const X = a[1], wb = X.read(new Uint8Array(a[0]), { type: 'array', cellDates: true });
          const size = x => (x && x['!ref'] ? X.utils.decode_range(x['!ref']).e.r : -1);
          const sh = wb.SheetNames.map(n => wb.Sheets[n]).reduce((x, y) => (size(y) > size(x) ? y : x));
          const all = X.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '', blankrows: false });
          // The heading row is the first one that names a bin and something else we know.
          let hi = all.slice(0, 30).findIndex(r => { const L = r.map(text), m = guess(L); return m.bin >= 0 && (m.material >= 0 || m.qty >= 0); });
          if (hi < 0) hi = 0;
          UP.grid = { head: (all[hi] || []).map(text), rows: all.slice(hi + 1), first: hi + 2 };
          UP.file = f.name; UP.map = guess(UP.grid.head); UP.done = null; UP.tag = ''; readRows(); c.draw();
        }).catch(() => toast(T('អានឯកសារមិនបាន', 'Could not read that file.')));
      };
      $$('[data-col]').forEach(s => { s.onchange = () => { UP.map[s.dataset.col] = Number(s.value); readRows(); c.draw(); }; });
      $$('[data-fix]').forEach(i => { i.onchange = () => { UP.rows[Number(i.dataset.fix)][i.dataset.k] = i.value.trim().replace(i.dataset.k === 'qty' ? /,/g : /^$/, ''); c.draw(); }; });
      if ($('#upRep')) $('#upRep').onchange = e => { UP.replace = e.target.checked; c.draw(); };
      if ($('[data-cancel]')) $('[data-cancel]').onclick = () => { Object.assign(UP, { grid: null, file: '', rows: [], done: null, tag: '' }); c.draw(); };
      if ($('[data-add]')) $('[data-add]').onclick = () => { UP.done = null; UP.busy = T('កំពុងរក្សាទុក…', 'Saving…'); c.draw(); send(c); };
      if ($('[data-undoup]')) $('[data-undoup]').onclick = () => {
        const b = $('[data-undoup]'); if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = T('ចុចម្តងទៀត ដើម្បីដក ', 'Tap again to remove ') + fmtQty(last.n) + T(' ជួរ', ' lines'); return; }
        b.disabled = true;
        SC.api('countUndo', { tag: last.tag }).then(r => { try { localStorage.removeItem('sc_paper_last'); } catch (e) { /* private window */ } UP.done = null; toast(T('បានដក ', 'Removed ') + fmtQty((r && r.rows) || 0) + T(' ជួរ', ' lines')); c.reload(); },
          e => { b.disabled = false; toast(/unknown action/i.test(e.message) ? T('ត្រូវ paste Stock.gs ថ្មីសិន', 'Paste the new Stock.gs first, then undo.') : e.message); });
      };
    };
    return { html: html, wire: wire };
  }

  window.SC_RECON = { rec: reconcile, side: side, up: upload };
})();
