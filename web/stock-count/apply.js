// Apply a physical count to the stock list (Kim, 25 Dec 2026, mockup https://claude.ai/artifact/JWzEZesY5KGhxg49Fkf81K).
// Admin only: shows every line of the counted bins, Apply makes the stock list equal to the count. The server keeps the log.
(function () {
  const SC = window.SC;
  if (!SC) return;
  const T = SC.T, esc = SC.esc, q = v => (v === '' || v == null ? '—' : SC.fmtQty(v));
  const day = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  const KIND = { qty: ['ចំនួនខុស', 'Qty differs'], mv: ['ប្តូរទីតាំង', 'Moved'], new: ['មិនមានក្នុងបញ្ជី', 'Not on list'], gone: ['មិនបានស្កេន', 'Not scanned'], check: ['ពិនិត្យដោយដៃ', 'Check by hand'], ok: ['ត្រូវគ្នា', 'Matches'] };
  const MAX = 300;
  let box, A;
  // Kim, 25 Dec 2026: a line that wasn't scanned keeps its stock. It is always sent as skipped.
  const can = l => l.st !== 'ok' && l.st !== 'check' && l.st !== 'gone';
  const what = l => (l.st === 'mv' ? T('ប្តូរមកពី ', 'Moves here from ') + l.from : l.st === 'gone' ? T('មិនបានស្កេន · រក្សាដដែល', 'Not scanned · stays as is')
    : l.st === 'qty' ? T('ចំនួនខុស ', 'Qty differs ') + (l.now > l.book ? '+' : '') + q(Math.round((l.now - l.book) * 1000) / 1000) : T(KIND[l.st][0], KIND[l.st][1]));
  const shown = () => { const w = A.q.trim().toUpperCase().split(/\s+/).filter(Boolean);
    return A.lines.filter(l => (A.f === 'all' || l.st === A.f) && w.every(x => [l.bin, l.material, l.desc, l.batch].join(' ').toUpperCase().indexOf(x) >= 0)); };
  const picked = () => A.lines.filter(l => can(l) && !A.skip.has(l.id)).length;

  function table() {
    const rows = shown();
    box.querySelector('#apTable').innerHTML = `<table data-nosort><thead><tr><th><input type="checkbox" id="apAll" title="${T('ធីកទាំងអស់', 'Tick or untick all')}"></th><th>Bin</th><th>${T('សម្ភារៈ · បាច់', 'Material · batch')}</th><th class="n">${T('បញ្ជីស្តុក', 'Stock list')}</th><th class="n">${T('រាប់បាន', 'Counted')}</th><th>${T('នឹងកើតអ្វី', 'What happens')}</th></tr></thead><tbody>${rows.slice(0, MAX).map(l =>
      `<tr><td><input type="checkbox" data-id="${esc(l.id)}" ${!can(l) ? 'disabled' : A.skip.has(l.id) ? '' : 'checked'}></td><td><b>${esc(l.bin)}</b></td><td>${esc(l.desc)}<small>${esc(l.material)} · ${esc(l.batch)}</small></td><td class="n">${q(l.book)}</td><td class="n"><b>${l.st === 'gone' ? '—' : q(l.now)}</b> <small>${esc(l.uom)}</small></td><td><span class="aptag ${l.st}">${esc(what(l))}</span></td></tr>`).join('')}</tbody></table>
      ${rows.length > MAX ? `<p class="muted">${T('បង្ហាញ ' + MAX + ' ក្នុងចំណោម ' + rows.length + '។ ស្វែងរក ឬជ្រើសតម្រង។', 'Showing ' + MAX + ' of ' + rows.length + '. Search or pick a filter to see the rest.')}</p>` : ''}${rows.length ? '' : `<p class="muted">${A.busy ? T('កំពុងផ្ទុក…', 'Loading…') : T('មិនមានជួរ', 'No lines.')}</p>`}`;
    // Kim, 25 Dec 2026: one box ticks or unticks every line of the current filter and search, also those past the first 300.
    const all = box.querySelector('#apAll'), mine = rows.filter(can);
    const sync = () => { const n = mine.filter(l => !A.skip.has(l.id)).length; all.disabled = !mine.length; all.checked = !!n && n === mine.length; all.indeterminate = !!n && n < mine.length; };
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
    try { const r = await SC.api('applyPlan', { since: A.since }); A.lines = r.lines || []; A.sig = r.sig; A.last = r.last; }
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
    const rows = [['Bin', 'Material', 'Description', 'Batch', 'SLOC', 'UoM', 'Stock list', 'Counted', 'What happens', 'Apply']].concat(shown().map(l => [l.bin, l.material, l.desc, l.batch, l.sloc, l.uom, l.book, l.st === 'gone' ? '' : l.now, what(l), can(l) && !A.skip.has(l.id) ? 'Yes' : 'No']));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'count-differences-' + A.since + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  function open() {
    A = { since: (A && A.since) || day(), f: 'all', q: '', lines: [], skip: new Set() };
    box = document.createElement('div');
    box.className = 'apply';
    box.innerHTML = `<div class="aphead"><b>✅ ${T('អនុវត្តការរាប់', 'Apply count')}</b><button type="button" id="apClose" aria-label="Close">✕</button></div>
      <div class="apbody"><div class="apbar"><label>${T('រាប់ចាប់ពី', 'Counted since')} <input type="date" id="apSince" value="${A.since}"></label><button type="button" class="apchip" id="apRe">⟳ Refresh</button><input type="search" id="apQ" placeholder="🔍 Bin, material, batch"></div>
      <div class="apbar" id="apChips"></div><div class="apwrap" id="apTable"></div></div>
      <div class="apfoot"><button type="button" class="apchip" id="apCsv">⬇ Excel</button><button type="button" class="apchip" id="apUndo" hidden></button><span id="apMsg"></span><button type="button" id="apGo" class="apgo" disabled></button></div>`;
    document.body.appendChild(box);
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
