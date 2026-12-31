// Apply a physical count to the stock list (Kim, 25 Dec 2026, mockup https://claude.ai/artifact/JWzEZesY5KGhxg49Fkf81K).
// Admin only: shows every line of the counted bins, Apply makes the stock list equal to the count. The server keeps the log.
(function () {
  const SC = window.SC;
  if (!SC) return;
  const T = SC.T, esc = SC.esc, q = v => (v === '' || v == null ? '—' : SC.fmtQty(v));
  const KIND = { qty: ['ចំនួនខុស', 'Qty differs'], mv: ['ប្តូរទីតាំង', 'Moved'], new: ['មិនមានក្នុងបញ្ជី', 'Not on list'], gone: ['មិនបានស្កេន', 'Not scanned'], check: ['ពិនិត្យដោយដៃ', 'Check by hand'], ok: ['ត្រូវគ្នា', 'Matches'] };
  const MAX = 300;
  let box, A;
  // Kim, 25 Dec 2026: a line that wasn't scanned keeps its stock. It is always sent as skipped.
  const can = l => l.st !== 'ok' && l.st !== 'check' && l.st !== 'gone';
  const what = l => (l.why === 'later' ? T('មានស្តុកចូល/ចេញក្រោយរាប់ · រក្សាដដែល', 'Stock in/out after count · stays as is') : l.why === 'two' ? T('រាប់ពីរទីតាំង · រក្សាដដែល', 'Counted in 2 bins · check by hand') : l.st === 'mv' ? T('ប្តូរមកពី ', 'Moves here from ') + l.from : l.st === 'gone' ? T('មិនបានស្កេន · រក្សាដដែល', 'Not scanned · stays as is')
    : l.st === 'qty' ? T('ចំនួនខុស ', 'Qty differs ') + (l.now > l.book ? '+' : '') + q(Math.round((l.now - l.book) * 1000) / 1000) : T(KIND[l.st][0], KIND[l.st][1]));
  // Kim, 27 Dec 2026: "make this table work like excel, hide/add or move column. add EWM stock column, more columns in Column setting".
  const bare = v => String(v == null ? '' : v).trim().toUpperCase().replace(/^0+(?=\d)/, '');
  const lot = l => bare(l.material) + '|' + bare(l.batch);
  const at = (bin, l) => String(bin || '').trim().toUpperCase() + '|' + lot(l);
  function readEwm(x) {
    if (!x) return { miss: true };
    const h = (x.grid[0] || []).map(c => String(c == null ? '' : c).trim()), col = re => h.findIndex(c => re.test(c) && !/desc|group|type/i.test(c));
    const im = col(/^material|^product/i), ib = col(/\bbin\b/i), it = col(/batch/i), iq = col(/unrestricted|quantity|qty|closing stock/i);
    if (im < 0 || iq < 0) return { miss: true };
    const e = { file: x.file, date: x.date, bin: {}, all: {}, bins: {}, hasBin: ib >= 0 };
    x.grid.slice(1).forEach(r => {
      const n = x.num(r[iq]); if (!r[im] || isNaN(n)) return;
      const l = { material: r[im], batch: it >= 0 ? r[it] : '' }, k = lot(l), b = ib >= 0 ? String(r[ib] || '').trim().toUpperCase() : '';
      e.all[k] = SC.round3((e.all[k] || 0) + n);
      if (b) { e.bin[at(b, l)] = SC.round3((e.bin[at(b, l)] || 0) + n); (e.bins[k] = e.bins[k] || new Set()).add(b); }
    });
    return e;
  }
  // Everything a column can show, worked out once per load.
  function enrich() {
    const info = {}, wh = {}, pm = {};
    (SC.S.stock || []).forEach(s => { if (s.countDate) info[at(s.bin, s)] = s; });
    (SC.S.bins || []).forEach(b => { wh[String(b.bin).toUpperCase()] = b.warehouse; });
    (SC.S.products || []).forEach(p => { pm[bare(p.material)] = p; });
    const E = A.ewm;
    A.lines.forEach(l => {
      const s = info[at(l.bin, l)] || {}, p = pm[bare(l.material)] || {};
      l.wh = wh[String(l.bin).toUpperCase()] || ''; l.g1 = p.group1 || ''; l.g2 = p.group2 || ''; l.by = s.countedBy || ''; l.when = s.countDate || '';
      l.counted = l.st === 'gone' ? null : Number(l.now);
      l.diff = l.counted == null ? null : SC.round3(l.counted - Number(l.book));
      const ok = E && !E.miss;
      l.ewm = ok ? (E.hasBin ? E.bin[at(l.bin, l)] || 0 : E.all[lot(l)] || 0) : null;
      l.ewmAll = ok ? E.all[lot(l)] || 0 : null;
      l.ewmBins = ok && E.bins[lot(l)] ? [...E.bins[lot(l)]].slice(0, 4).join(', ') + (E.bins[lot(l)].size > 4 ? ' …' : '') : '';
      l.dewm = ok && l.counted != null ? SC.round3(l.counted - l.ewm) : null;
    });
  }
  const sg = v => (v == null ? '—' : (v > 0 ? '+' : '') + q(v));
  const clr = v => (v > 0 ? ' up' : v < 0 ? ' down' : '');
  // [key, heading, value for sort / Excel, cell, number?, hidden until ticked in Columns]
  const COLS = () => [
    ['bin', 'Bin', l => l.bin, l => `<b>${esc(l.bin)}</b>`],
    ['md', T('សម្ភារៈ · បាច់', 'Material · batch'), l => l.desc, l => `${esc(l.desc)}<small>${esc(l.material)} · ${esc(l.batch)}</small>`],
    ['mat', T('កូដសម្ភារៈ', 'Material code'), l => l.material, l => esc(l.material), 0, 1],
    ['desc', T('បរិយាយ', 'Description'), l => l.desc, l => esc(l.desc), 0, 1],
    ['batch', 'Batch', l => l.batch, l => esc(l.batch), 0, 1],
    ['sloc', 'SLoc', l => l.sloc, l => esc(l.sloc), 0, 1],
    ['wh', T('ឃ្លាំង', 'Warehouse'), l => l.wh, l => esc(l.wh), 0, 1],
    ['g1', T('ក្រុម L1', 'Group L1'), l => l.g1, l => esc(l.g1), 0, 1],
    ['g2', T('ក្រុម L2', 'Group L2'), l => l.g2, l => esc(l.g2), 0, 1],
    ['uom', 'UoM', l => l.uom, l => esc(l.uom), 0, 1],
    ['book', T('បញ្ជីស្តុក', 'Stock list'), l => l.book, l => q(l.book), 1],
    ['cnt', T('រាប់បាន', 'Counted'), l => l.counted, l => `<b>${q(l.counted)}</b> <small>${esc(l.uom)}</small>`, 1],
    ['diff', T('រាប់ − បញ្ជី', 'Count − list'), l => l.diff, l => `<span class="apd${clr(l.diff)}">${sg(l.diff)}</span>`, 1, 1],
    ['ewm', T('ស្តុក EWM', 'EWM stock'), l => l.ewm, l => q(l.ewm), 1],
    ['dewm', T('រាប់ − EWM', 'Count − EWM'), l => l.dewm, l => `<span class="apd${clr(l.dewm)}">${sg(l.dewm)}</span>`, 1],
    ['ewmAll', T('EWM គ្រប់ទីតាំង', 'EWM all bins'), l => l.ewmAll, l => q(l.ewmAll), 1, 1],
    ['ewmBins', T('ទីតាំងក្នុង EWM', 'EWM bin'), l => l.ewmBins, l => esc(l.ewmBins), 0, 1],
    ['by', T('រាប់ដោយ', 'Counted by'), l => l.by, l => esc(l.by), 0, 1],
    ['when', T('ពេលរាប់', 'Counted at'), l => l.when, l => esc(l.when), 0, 1],
    ['what', T('នឹងកើតអ្វី', 'What happens'), l => what(l), l => `<span class="aptag ${l.st}">${esc(what(l))}</span>`],
  ];
  const shown = () => {
    const w = A.q.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const L = A.lines.filter(l => (A.f === 'all' || l.st === A.f) && w.every(x => [l.bin, l.material, l.desc, l.batch].join(' ').toUpperCase().indexOf(x) >= 0));
    const c = A.sort && COLS().find(x => x[0] === A.sort.k);
    if (c) L.sort((a, b) => { const x = c[2](a), y = c[2](b);
      if (x == null || x === '') return y == null || y === '' ? 0 : 1;
      if (y == null || y === '') return -1;
      return A.sort.d * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })); });
    return L;
  };
  const picked = () => A.lines.filter(l => can(l) && !A.skip.has(l.id)).length;
  // Kim, 27 Dec 2026: "add sum row". One cell per column, so hiding or moving a column keeps it under its heading.
  // One line per unit; an EWM figure shared by several rows is counted once.
  function totals(rows, cols) {
    const E = A.ewm, byBin = !!(E && E.hasBin);
    return cols.map(c => {
      const k = c[0];
      if (k === 'bin') return `<th>${T('សរុប', 'Total')} · ${rows.length}</th>`;
      if (!c[4] || (k === 'dewm' && !byBin)) return '<th></th>';
      const u = {}, seen = new Set();
      rows.forEach(l => {
        const v = c[2](l);
        if (v == null) return;
        if (k === 'ewm' || k === 'ewmAll') { const key = k === 'ewm' && byBin ? at(l.bin, l) : lot(l); if (seen.has(key)) return; seen.add(key); }
        const m = String(l.uom || '').toUpperCase();
        u[m] = (u[m] || 0) + Number(v);
      });
      const signed = k === 'diff' || k === 'dewm';
      return `<th class="n">${Object.keys(u).sort().map(m => { const v = SC.round3(u[m]); return `${signed ? sg(v) : q(v)} ${esc(m)}`; }).join('<br>')}</th>`;
    }).join('');
  }

  function table() {
    const rows = shown(), cols = COLS(), wrap = box.querySelector('#apTable'), x = wrap.scrollLeft;
    const E = A.ewm, note = !E ? T('កំពុងផ្ទុកស្តុក EWM…', 'Loading EWM stock…') : E.miss ? T('គ្មានឯកសារ EWM', 'No EWM file found. Upload it in SAP check.') : 'EWM: ' + E.file;
    wrap.innerHTML = `<p class="muted">${esc(note)} · ${T('ចុចក្បាលជួរ ដើម្បីតម្រៀប', 'Tap a heading to sort')}</p>
      <table data-nosort data-tcv="ewm"><thead><tr><th data-tcname="${T('ធីក', 'Tick')}"><input type="checkbox" id="apAll" title="${T('ធីកទាំងអស់', 'Tick or untick all')}"></th>${cols.map(c =>
        `<th data-sort="${c[0]}" class="${c[4] ? 'n' : ''}"${c[5] ? ' data-tcoff' : ''} data-tcname="${esc(c[1])}" style="cursor:pointer">${esc(c[1])}${A.sort && A.sort.k === c[0] ? (A.sort.d > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, MAX).map(l =>
        `<tr><td><input type="checkbox" data-id="${esc(l.id)}" ${!can(l) ? 'disabled' : A.skip.has(l.id) ? '' : 'checked'}></td>${cols.map(c => `<td class="${c[4] ? 'n' : ''}">${c[3](l)}</td>`).join('')}</tr>`).join('')}</tbody>${rows.length ? `<tfoot><tr><th></th>${totals(rows, cols)}</tr></tfoot>` : ''}</table>
      ${rows.length > MAX ? `<p class="muted">${T('បង្ហាញ ' + MAX + ' ក្នុងចំណោម ' + rows.length + '។ ស្វែងរក ឬជ្រើសតម្រង។', 'Showing ' + MAX + ' of ' + rows.length + '. Search or pick a filter to see the rest.')}</p>` : ''}${rows.length ? '' : `<p class="muted">${A.busy ? T('កំពុងផ្ទុក…', 'Loading…') : T('មិនមានជួរ', 'No lines.')}</p>`}`;
    wrap.scrollLeft = x;
    wrap.querySelectorAll('[data-sort]').forEach(h => { h.onclick = () => { const k = h.dataset.sort; A.sort = { k: k, d: A.sort && A.sort.k === k ? -A.sort.d : 1 }; table(); }; });
    // Kim, 25 Dec 2026: one box ticks or unticks every line of the current filter and search, also those past the first 300.
    const all = box.querySelector('#apAll'), mine = rows.filter(can);
    const sync = () => { const n = mine.filter(l => !A.skip.has(l.id)).length; all.disabled = !mine.length; all.checked = !!n && n === mine.length; all.indeterminate = !!n && n < mine.length; };
    all.onclick = e => e.stopPropagation();
    all.onchange = () => { mine.forEach(l => { if (all.checked) A.skip.delete(l.id); else A.skip.add(l.id); }); table(); foot(); };
    box.querySelectorAll('input[data-id]').forEach(i => { i.onchange = () => { if (i.checked) A.skip.delete(i.dataset.id); else A.skip.add(i.dataset.id); sync(); foot(); }; });
    sync();
  }
  function foot() {
    const n = picked(), go = box.querySelector('#apGo');
    go.textContent = T('អនុវត្ត ' + n + ' ការផ្លាស់ប្តូរ', 'Apply ' + n + ' changes to stock'); go.disabled = !n || A.busy;
  }
  function paint() {
    const count = k => (k === 'all' ? A.lines.length : A.lines.filter(l => l.st === k).length);
    box.querySelector('#apChips').innerHTML = ['all', 'qty', 'mv', 'new', 'gone', 'check', 'ok'].filter(k => k !== 'check' || count(k)).map(k =>
      `<button type="button" class="apchip${A.f === k ? ' on' : ''}" data-f="${k}">${k === 'all' ? T('ទាំងអស់', 'All') : T(KIND[k][0], KIND[k][1])} <b>${count(k)}</b></button>`).join('');
    box.querySelectorAll('[data-f]').forEach(b => { b.onclick = () => { A.f = b.dataset.f; paint(); }; });
    const u = box.querySelector('#apUndo');
    u.hidden = !A.last;
    if (A.last) u.textContent = T('↶ ត្រឡប់ការអនុវត្តចុងក្រោយ', '↶ Undo last apply') + ' (' + A.last.n + ' · ' + A.last.at.slice(5) + ')';
    table(); foot();
  }
  const msg = t => { box.querySelector('#apMsg').textContent = t; };
  async function load() {
    A.busy = true; A.lines = []; A.skip = new Set(); msg(''); paint();
    try { const r = await SC.api('applyPlan', { since: A.since }); A.lines = r.lines || []; A.sig = r.sig; A.last = r.last; enrich(); }
    catch (e) { msg(e.message); }
    A.busy = false; paint();
  }
  async function send(action, pl, done) {
    A.busy = true; foot(); msg(T('កំពុងរក្សាទុក… សូមរង់ចាំ', 'Saving… please wait'));
    let text;
    try { text = done(await SC.api(action, pl)); SC.toast(text); }
    catch (e) { text = e.message; }
    await load(); msg(text);
    if (window.SC_REFRESH) window.SC_REFRESH();
  }
  function csv() {
    const cell = v => '"' + String(v == null ? '' : v).replace(/^([=+\-@])(?=\D)/, "'$1").replace(/"/g, '""') + '"';
    // Excel gets every column, shown or not.
    const cols = COLS().filter(c => c[0] !== 'md');
    const rows = [cols.map(c => c[1]).concat(['Apply'])].concat(shown().map(l => cols.map(c => { const v = c[2](l); return v == null ? '' : v; }).concat([can(l) && !A.skip.has(l.id) ? 'Yes' : 'No'])));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'count-differences-' + A.since + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  function open() {
    A = { since: (A && A.since) || '2026-12-26', f: 'all', q: '', lines: [], skip: new Set() };
    box = document.createElement('div');
    box.className = 'apply';
    box.innerHTML = `<div class="aphead"><b>✅ ${T('អនុវត្តការរាប់', 'Apply count')}</b><button type="button" id="apClose" aria-label="Close">✕</button></div>
      <div class="apbody"><div class="apbar"><label>${T('រាប់ចាប់ពី', 'Counted since')} <input type="date" id="apSince" value="${A.since}"></label><button type="button" class="apchip" id="apRe">⟳ Refresh</button><input type="search" id="apQ" placeholder="🔍 Bin, material, batch"></div>
      <div class="apbar" id="apChips"></div><div class="apwrap" id="apTable"></div></div>
      <div class="apfoot"><button type="button" class="apchip" id="apCsv">⬇ Excel</button><button type="button" class="apchip" id="apUndo" hidden></button><span id="apMsg"></span><button type="button" id="apGo" class="apgo" disabled></button></div>`;
    document.body.appendChild(box);
    // the EWM file arrives on its own; the list does not wait for it
    const mine = A;
    (window.SC_EWM ? window.SC_EWM() : Promise.resolve(null)).then(readEwm, () => ({ miss: true })).then(e => { mine.ewm = e; if (mine === A && box.isConnected) { enrich(); table(); } });
    const g = id => box.querySelector(id);
    g('#apClose').onclick = () => box.remove();
    g('#apRe').onclick = load;
    g('#apSince').onchange = e => { if (e.target.value) { A.since = e.target.value; load(); } };
    g('#apQ').oninput = e => { A.q = e.target.value; table(); };
    g('#apCsv').onclick = csv;
    g('#apGo').onclick = () => {
      if (!confirm(T('អនុវត្ត ' + picked() + ' ការផ្លាស់ប្តូរ?', 'Change ' + picked() + ' lines of the stock list? Lines not scanned stay as they are.'))) return;
      send('applyDo', { since: A.since, sig: A.sig, skip: [...A.skip, ...A.lines.filter(l => l.st === 'gone').map(l => l.id)] }, r => T('បានអនុវត្ត ' + r.n + ' ជួរ · ', 'Applied ' + r.n + ' lines · ') + r.id);
    };
    g('#apUndo').onclick = () => {
      if (!confirm(T('ត្រឡប់ការអនុវត្តចុងក្រោយ?', 'Put the stock list back as it was before the last apply?'))) return;
      send('applyUndo', { id: A.last.id }, r => T('បានត្រឡប់ ' + r.n + ' ជួរ', 'Restored ' + r.n + ' lines') + (r.skipped ? T(' · រំលង ' + r.skipped, ' · ' + r.skipped + ' moved since, left as they are') : ''));
    };
    load();
  }
  // The button sits in the bottom / side menu for admins only; the menu is rebuilt on every screen change, so it is added again.
  const nav = () => document.querySelector('[data-tab="lab"]');
  function addTab() {
    const lab = nav();
    if (!lab || !(SC.S.user && SC.S.user.admin) || lab.parentNode.querySelector('[data-apply]')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tab'; b.dataset.apply = '1';
    b.innerHTML = `<span>✅</span><b>${T('អនុវត្តការរាប់', 'Apply count')}</b>`;
    b.onclick = open;
    lab.parentNode.insertBefore(b, lab);
  }
  new MutationObserver(addTab).observe(document.body, { childList: true, subtree: true });
  addTab();
})();
