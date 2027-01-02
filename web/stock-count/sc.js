// Stock Count: scan a bin, then In / Out / Count. Count and Out work on every SKU line in the bin.
(function () {
  'use strict';
  const CFG = window.SC_CONFIG || {};
  const DEMO = !CFG.API_URL;
  const TOKEN_KEY = 'fr_id_token';
  const QUEUE_KEY = 'sc_queue';
  const CACHE_KEY = 'sc_boot';   // last boot answer, shown at once on the next open
  const T = (km, en) => LANG.t(km, en);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {
    if (k !== 'sc_boot') try { localStorage.removeItem('sc_boot'); localStorage.setItem(k, v); } catch (e2) { /* private mode */ } } };
  const jget = (k, d) => { try { return JSON.parse(get(k)) || d; } catch (e) { return d; } };

  // Same rules as apps-script-stock-count/rules.gs (keep in step).
  const countedPcs = (b, ppb, p) => (Number(b) || 0) * (Number(ppb) || 1) + (Number(p) || 0);
  const statusOf = (diff, tol) => (Math.abs(diff) <= (Number(tol) || 0) ? 'MATCH' : diff < 0 ? 'SHORT' : 'OVER');
  const needsPhoto = s => s === 'SHORT' || s === 'OVER';
  const whole = v => v !== '' && v != null && isFinite(Number(v)) && Number(v) >= 0 && Math.floor(Number(v)) === Number(v);
  const n0 = v => (v === '' || v == null ? 0 : Number(v)) || 0;
  const isKg = u => /^(kg|kgs|ton|t)$/i.test(String(u || '').trim());
  // Counted qty in the book unit: Kg for KG lines, else bundles x pcs per bundle + pcs (same as rules.gs countedQty).
  const countedQty = (c, uom, ppb) => (isKg(uom) ? n0(c.kg) : countedPcs(n0(c.bundles), ppb, n0(c.pieces)));
  // Any one of Bundle / Kg / Pcs is enough (Kim, 13 Nov); the other two can stay blank.
  const numOk = v => v === '' || (isFinite(Number(v)) && Number(v) >= 0);
  const lineOk = c => (c.bundles === '' || whole(c.bundles)) && (c.pieces === '' || whole(c.pieces)) && numOk(c.kg) && !(c.bundles === '' && c.kg === '' && c.pieces === '');
  // The book is compared and changed only when the box in the book unit is filled (same as rules.gs comparable).
  const comparable = (c, uom) => (isKg(uom) ? c.kg !== '' : (c.bundles !== '' || c.pieces !== ''));
  const worstOf = list => (list.indexOf('SHORT') >= 0 ? 'SHORT' : list.indexOf('OVER') >= 0 ? 'OVER' : 'MATCH');

  // Demo data (sample only, not real ISI Steel stock): 2 warehouses, 10 bins, 10 materials, several batches.
  const dAgo = n => { const d = new Date(Date.now() - n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const DEMO_BINS = [
    ['I1-DB-A-01-01-01', 'WH I1'], ['I1-DB-A-02-01-01', 'WH I1'], ['I1-DB-A-03-01-01', 'WH I1'], ['I1-DB-A-04-01-01', 'WH I1'], ['I1-DB-A-05-01-01', 'WH I1'],
    ['C1-FG-A-01-01-20', 'WH C1'], ['C1-FG-A-01-01-21', 'WH C1'], ['C1-FG-A-01-01-22', 'WH C1'], ['C1-FG-A-01-01-23', 'WH C1'], ['C1-FG-A-01-01-24', 'WH C1'],
  ].map(x => ({ bin: x[0], warehouse: x[1], lastCount: '', lastStatus: '', accuracy: null }));
  const DEMO_STOCK = [
    ['I1-DB-A-01-01-01', '1100000231', 'INTANU G300AZ30 BR 1200x0.220', 'D261023018', '1020', 'KG', 1, 4620],
    ['I1-DB-A-02-01-01', '1100000231', 'INTANU G300AZ30 BR 1200x0.220', 'D261023023', '1020', 'KG', 1, 4530],
    ['I1-DB-A-03-01-01', '1100000245', 'GI COIL Z80 1219x0.30', 'D261101004', '1020', 'KG', 1, 5210],
    ['I1-DB-A-04-01-01', '1100000260', 'PPGI COIL BLUE 1200x0.35', 'D261102011', '1020', 'KG', 1, 3980],
    ['I1-DB-A-04-01-01', '1100000261', 'PPGI COIL RED 1200x0.35', 'D261102015', '1020', 'KG', 1, 4105],
    ['I1-DB-A-05-01-01', '1100000302', 'HR COIL SS400 1250x2.0', 'H261028002', '1010', 'KG', 1, 8640],
    ['C1-FG-A-01-01-20', 'PIPE-25X25', 'Square Steel Pipe 25 x 25 x 1.2', '26080153', '2010', 'PC', 150, 150, 5.3],
    ['C1-FG-A-01-01-20', 'PIPE-25X25', 'Square Steel Pipe 25 x 25 x 1.2', '26080154', '2010', 'PC', 150, 80, 5.3],
    ['C1-FG-A-01-01-21', 'PIPE-40X40', 'Square Steel Pipe 40 x 40 x 1.4', '26080155', '2010', 'PC', 100, 120, 10.2],
    ['C1-FG-A-01-01-22', 'PIPE-RD-21', 'Round Steel Pipe 21.3 x 1.6', '26090021', '2010', 'PC', 200, 400, 4.7],
    ['C1-FG-A-01-01-22', 'PIPE-RD-27', 'Round Steel Pipe 26.9 x 1.6', '26090030', '2010', 'PC', 150, 300, 6.0],
    ['C1-FG-A-01-01-23', 'CPURLIN-100', 'C Purlin 100 x 50 x 2.0', '26100007', '2010', 'PC', 50, 200, 17.8],
    ['C1-FG-A-01-01-24', 'ROOF-760', 'Roofing Sheet 760 x 0.35 Blue', '26100112', '2010', 'PC', 100, 650],
  ].map(x => ({ bin: x[0], material: x[1], desc: x[2], batch: x[3], sloc: x[4], uom: x[5], pcsPerBundle: x[6], book: x[7], kgPerPc: x[8] || 0 }));
  // Demo Product Master (part of Kim's list, 19 Nov) for the IN material picker.
  const DEMO_PRODUCTS = [
    ['1500000000', 'Debar SD390 12mm ISI', 100, 10.66], ['1500000001', 'Debar SD390 14mm ISI', 100, 14.5], ['1500000002', 'Debar SD390 16mm ISI', 100, 18.95],
    ['1500000004', 'Debar SD390 20mm ISI', 50, 29.6], ['1500000016', 'Debar SD295 10mm ISI', 150, 7.4], ['1500000034', 'Debar SD390 16mm HOA PHAT', 100, 18.95],
  ].map(x => ({ material: x[0], desc: x[1], uom: 'PC', ppb: x[2], kg: x[3] }));
  // Opening movements, so every stock card has a history and its last balance equals the stock above.
  const DEMO_LEDGER = [];
  (function seed() {
    const add = (ago, time, type, l, qtyIn, qtyOut, balance, reference, user, otherBin) => DEMO_LEDGER.push({ id: (type === 'IN' ? 'IN' : type === 'OUT' ? 'OUT' : 'TR') + dAgo(ago).slice(2).replace(/-/g, '') + '-' + String(DEMO_LEDGER.length + 1).padStart(4, '0'),
      date: dAgo(ago), time: time, type: type, bin: l.bin, material: l.material, desc: l.desc, batch: l.batch, sloc: l.sloc, uom: l.uom, qtyIn: qtyIn, qtyOut: qtyOut, balance: balance, reference: reference, otherBin: otherBin || '', user: user });
    DEMO_STOCK.forEach((l, i) => {
      const out1 = l.uom === 'KG' ? 0 : 20 + (i % 3) * 10, in2 = l.uom === 'KG' ? 0 : 30;
      const open = l.book + out1 - in2;
      add(6, '08:1' + (i % 10), 'IN', l, open, 0, open, 'OPEN-' + String(i + 1).padStart(3, '0'), 'admin@isi');
      if (out1) add(3 - (i % 3), '10:2' + (i % 10), 'OUT', l, 0, out1, open - out1, 'DN-81004522' + (30 + i), 'sokha@isi');
      if (in2) add(1, '14:0' + (i % 10), 'IN', l, in2, 0, l.book, 'GR-00' + (40 + i), 'dara@isi');
    });
  })();
  // Counts waiting for a supervisor (only counts with a difference need review).
  const DEMO_COUNTS = [
    { id: 'SC' + dAgo(1).slice(2).replace(/-/g, '') + '-A1F0', date: dAgo(1), time: '16:40', bin: 'C1-FG-A-01-01-20', material: 'PIPE-25X25', desc: 'Square Steel Pipe 25 x 25 x 1.2', batch: '26080153', sloc: '2010', uom: 'PC', book: 150, counted: 140, variance: -10, status: 'Submitted', by: 'sokha@isi', remark: 'One bundle opened' },
    { id: 'SC' + dAgo(1).slice(2).replace(/-/g, '') + '-B7C2', date: dAgo(1), time: '16:55', bin: 'C1-FG-A-01-01-22', material: 'PIPE-RD-21', desc: 'Round Steel Pipe 21.3 x 1.6', batch: '26090021', sloc: '2010', uom: 'PC', book: 400, counted: 405, variance: 5, status: 'Submitted', by: 'dara@isi', remark: '' },
    { id: 'SC' + dAgo(2).slice(2).replace(/-/g, '') + '-C3D9', date: dAgo(2), time: '09:15', bin: 'I1-DB-A-03-01-01', material: '1100000245', desc: 'GI COIL Z80 1219x0.30', batch: 'D261101004', sloc: '1020', uom: 'KG', book: 5210, counted: 5210, variance: 0, status: 'Approved', by: 'sokha@isi', remark: '' },
  ];
  const demoBinList = () => DEMO_BINS.map(b => Object.assign({}, b, { lines: DEMO_STOCK.filter(l => l.bin === b.bin).length }));

  const S = { list: [], bins: [], stock: [], dash: null, card: null, move: null, lineIdx: -1, user: null, view: 'home', bin: null, mode: '', result: null, photo: '', signedOut: false, blocked: '' };
  // Kim, 19 Dec: lines the server refused stay listed on the phone until they are saved, on every screen.
  const UNS_KEY = 'sc_unsaved_v1';
  const unsGet = () => { try { return JSON.parse(get(UNS_KEY) || '[]'); } catch (e) { return []; } };
  const unsPut = list => { try { put(UNS_KEY, JSON.stringify(list)); } catch (e) { /* private mode */ } };
  S.unsaved = unsGet();
  // Kim, 24 Dec 2026: the server accepts a save at once and posts it from a queue ("queued"). The phone remembers those lines here
  // and asks every few seconds how they went. Posted = forgotten; refused = back in the red "NOT saved" list with the reason.
  const PQ_KEY = 'sc_pendq_v1';
  S.pendQ = (() => { try { return JSON.parse(get(PQ_KEY) || '[]'); } catch (e) { return []; } })();
  const pqPut = () => { try { put(PQ_KEY, JSON.stringify(S.pendQ)); } catch (e) { /* private mode */ } };
  let pqBusy = false;
  function pendAdd(pl, label) {
    if (!pl || !pl.requestId || S.pendQ.some(x => x.pl.requestId === pl.requestId)) return;
    S.pendQ.push({ pl: pl, label: label || '', at: Date.now() }); pqPut();
    setTimeout(pendPoll, 3500);
  }
  async function pendPoll() {
    if (pqBusy || DEMO || !navigator.onLine || !S.user || !S.pendQ.length) return;
    pqBusy = true;
    try {
      const items = (await api('qStatus', { ids: S.pendQ.slice(0, 100).map(x => x.pl.requestId) })).items || {};
      let posted = false, refused = null;
      S.pendQ = S.pendQ.filter(x => {
        const it = items[x.pl.requestId], rid = x.pl.requestId;
        if (it && it.s === 'DONE') { posted = true; if (S.lastMove && S.lastMove.rid === rid && it.r && it.r.res && it.r.res.id) S.lastMove.id = it.r.res.id; return false; }
        if (it && it.s === 'ERR') { const r = it.r || {}; refused = r.message || r.code || 'Not saved'; S.unsaved = S.unsaved.filter(u => !(u.pl && u.pl.requestId === rid)).concat([{ pl: x.pl, label: x.label, msg: refused, auto: false }]); return false; }
        if (!it && Date.now() - x.at > 180000) { S.unsaved = S.unsaved.filter(u => !(u.pl && u.pl.requestId === rid)).concat([{ pl: x.pl, label: x.label, msg: '', auto: true }]); return false; }   // lost: send again (same id, never doubled)
        return true;
      });
      pqPut(); unsPut(S.unsaved); unsavedBar();
      if (refused) toast(refused);
      if (posted && typeof refreshQuiet === 'function') refreshQuiet();
    } catch (e) { /* offline or busy: ask again next time */ } finally { pqBusy = false; }
  }
  setInterval(pendPoll, 6000);
  window.addEventListener('online', () => setTimeout(pendPoll, 1500));
  S.unsaved.forEach(u => { if (u.auto === undefined) u.auto = !u.msg || /saving at once|No connection|too slow|Many people|ច្រើនពេក|មិនអាចភ្ជាប់|យឺតពេក/i.test(u.msg); });   // lines saved before 22 Dec: busy/network ones now resend by themselves

  // ------------------------------------------------------------------ Apps Script (same sign-in as every iSteel app)
  function claims() {
    try { return JSON.parse(decodeURIComponent(escape(atob((get(TOKEN_KEY) || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); }
    catch (e) { return null; }
  }
  const signedIn = () => { const c = claims(); return !!(c && c.exp * 1000 > Date.now() + 60000); };
  const msgOf = e => {
    const s = String(e || 'Error');
    const m = s.match(/^([A-Z_]+):\s*([\s\S]*)$/);
    const txt = m ? m[2] : s;
    const p = txt.split(' || ');
    return { code: m ? m[1] : '', text: T(p[1] || p[0], p[0]) };
  };
  // Saved copies of the read calls (Kim, 4 Dec: "check all the data loading in every screen to make it faster"): each
  // screen opens at once from the last copy kept in this browser (IndexedDB), and the fresh data follows behind.
  const RC = {}, RC_ACT = /^(ledger|products|varList|giList|sapCheck|sapFiles|mbCompare|docList)$/;
  let rcDb = null;
  const rcWho = () => String((S.user && (S.user.email || S.user.id || S.user.name)) || '');
  const rcKey = (a, p) => rcWho() + '|' + a + ':' + JSON.stringify(p || {});
  const rcReady = new Promise(ok => {
    const done = () => ok();
    setTimeout(done, 400);   // never hold the app longer than this
    try {
      const rq = indexedDB.open('sc_cache', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('r');
      rq.onerror = done;
      rq.onsuccess = () => {
        rcDb = rq.result;
        try { const cur = rcDb.transaction('r').objectStore('r').openCursor(); cur.onsuccess = () => { const c = cur.result; if (c) { RC[c.key] = c.value; c.continue(); } else done(); }; cur.onerror = done; } catch (e) { done(); }
      };
    } catch (e) { done(); }
  });
  function rcPut(k, v) {
    RC[k] = v;
    if (!rcDb) return;
    try {
      const st = rcDb.transaction('r', 'readwrite').objectStore('r');
      st.put(v, k);
      // Keep the store small: only the newest "stock as of" ledger per user (one per date would pile up).
      if (k.indexOf('|ledger:{"from"') > 0 && k.indexOf('2000-01-01') < 0) Object.keys(RC).forEach(o => { if (o !== k && o.split('|')[0] === k.split('|')[0] && o.indexOf('|ledger:{"from"') > 0 && o.indexOf('2000-01-01') < 0) { delete RC[o]; st.delete(o); } });
    } catch (e) { /* full or blocked: memory only */ }
  }
  const cget = (action, payload) => RC[rcKey(action, payload)] || null;
  async function api(action, payload) {
    const out = await apiNet(action, payload);
    if (RC_ACT.test(action) && out && typeof out === 'object' && !(payload && (payload.gz || (action === 'sapFiles' && payload.kind)))) rcPut(rcKey(action, payload), out);
    return out;
  }
  // Kim, 22 Dec 2026: "too many users submit at the same time". The server saves one request at a time, so when it is busy the phone
  // now waits a few seconds and tries again by itself (up to 4 times) instead of showing the error. BUSY means nothing was saved, so a retry is safe.
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function apiNet(action, payload) {
    if (action !== 'binAdd' && newBins().length) {
      const body = JSON.stringify(payload || {}).toUpperCase();
      for (const c of newBins()) if (body.includes('"' + c + '"')) await saveNewBin(c);
    }
    for (let i = 0; ; i++) {
      try { return await apiNet1(action, payload); }
      catch (e) { if (e.code !== 'BUSY' || i >= 3) throw e; await sleep(1500 + Math.random() * 3000); }
    }
  }
  async function apiNet1(action, payload) {
    let data;
    // 45 s limit, so a lost request never leaves the screen on the loading bars.
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), action === 'psaTransfer' || /^apply/.test(action) ? 150000 : 45000) : null;
    try {
      const res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, token: get(TOKEN_KEY), payload: payload || {} }), signal: ctl ? ctl.signal : undefined });
      data = await res.json();
    } catch (e) {
      const slow = e && e.name === 'AbortError';
      throw Object.assign(new Error(slow ? T('ម៉ាស៊ីនមេយឺតពេក។ ចុចឡូហ្គោ ISI ដើម្បីព្យាយាមម្តងទៀត។', 'Server too slow. Tap the ISI logo to try again.')
        : T('មិនអាចភ្ជាប់អ៊ីនធឺណិត។ សូមព្យាយាមម្តងទៀត។', 'No connection. Please try again.')), { code: 'NET' });
    } finally { if (timer) clearTimeout(timer); }
    if (!data.ok) { const m = msgOf(data.error); throw Object.assign(new Error(m.text), { code: m.code }); }
    if (data.session) put(TOKEN_KEY, data.session);
    return data.data;
  }

  // ------------------------------------------------------------------ helpers
  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }
  // Scan beep (Kim, 19 Dec 2026): a short beep when any scanner field reads a code, so the person knows it worked.
  function scanBeep() {
    try {
      keyAudio = keyAudio || new (window.AudioContext || window.webkitAudioContext)();
      if (keyAudio.state === 'suspended') keyAudio.resume();
      const o = keyAudio.createOscillator(), g = keyAudio.createGain(), t = keyAudio.currentTime;
      o.type = 'sine'; o.frequency.value = 1500;
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g); g.connect(keyAudio.destination); o.start(t); o.stop(t + 0.13);
    } catch (e) { /* no sound on this phone */ }
    try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) {}
  }
  // Key click on every keypad and the calculator (Kim, 20 Nov): short beep + a tiny vibration where the phone allows it.
  let keyAudio = null;
  function keyClick() {
    try {
      keyAudio = keyAudio || new (window.AudioContext || window.webkitAudioContext)();
      if (keyAudio.state === 'suspended') keyAudio.resume();
      const o = keyAudio.createOscillator(), g = keyAudio.createGain(), t = keyAudio.currentTime;
      o.type = 'square'; o.frequency.value = 1200;
      g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      o.connect(g); g.connect(keyAudio.destination); o.start(t); o.stop(t + 0.06);
    } catch (e) { /* no sound on this phone */ }
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {}
  }
  document.addEventListener('pointerdown', e => { const k = e.target.closest && e.target.closest('.kpad button, .calc-keys button'); if (k && !k.disabled) keyClick(); }, true);
  // Kim, 1 Dec: the bin code in the move / count header shrinks to fit one line on the phone.
  function fitBins() {
    document.querySelectorAll('.mhero .bin').forEach(el => {
      let f = 26; el.style.fontSize = f + 'px';
      while (f > 13 && el.scrollWidth > el.clientWidth + 1) { f--; el.style.fontSize = f + 'px'; }
    });
  }
  window.addEventListener('resize', fitBins);
  const view = html => { $('#view').innerHTML = html; addBack($('#view')); addCalc($('#view')); if (window.SC_SUB) window.SC_SUB($('#view')); fitBins(); };
  // Kim, 28 Dec 2026: "always put the back button in all screen and always go to previous page".
  function addBack(v) {
    if (v.querySelector('[data-scback]')) return;
    const b = `<button type="button" class="scback" data-scback>← ${T('ត្រឡប់', 'Back')}</button>`, h = v.querySelector('.fb-head h2');
    if (h) h.insertAdjacentHTML('afterbegin', b + ' '); else v.insertAdjacentHTML('afterbegin', `<div class="scbackbar">${b}</div>`);
  }
  // Header item info in 2 lines max (Kim, 1 Dec): code · batch, then the description.
  const heroItem = (mat, desc, batch) => `<b>${esc(mat)}${batch ? ` <small>· Batch ${esc(batch)}</small>` : ''}</b>${desc ? `<span>${esc(desc)}</span>` : ''}`;
  // 🧮 on every qty box, same as the Inbound app (Kim, 19 Nov): add several numbers (e.g. each coil's weight), put the total in.
  function addCalc(root) {
    root.querySelectorAll('input[type="number"]:not([disabled])').forEach(el => {
      if (el.parentNode.classList.contains('qwrap')) return;
      const w = document.createElement('span'); w.className = 'qwrap';
      el.parentNode.insertBefore(w, el); w.appendChild(el);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'calcb'; b.textContent = '🧮';
      b.setAttribute('aria-label', T('ម៉ាស៊ីនគិតលេខ', 'Calculator'));
      w.insertBefore(b, el);
      b.onclick = e => {
        e.preventDefault(); e.stopPropagation();
        const lb = el.id && document.querySelector(`label[for="${el.id}"]`);
        openCalc(lb ? lb.textContent.trim() : T('ចំនួន', 'Quantity'), v => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
      };
    });
  }
  // 🧮 pop-up (Kim, 1 Dec, mockup A): each entry can be a sum like 240 × 5; ＋ Add puts it in the list, Put in the box sends the total.
  function openCalc(title, onDone) {
    let nums = [], cur = '';
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '.', '0', '⌫', 'C'];
    bg.innerHTML = `<div class="sheet calc-sheet" role="dialog" aria-modal="true" aria-label="${T('ម៉ាស៊ីនគិតលេខ', 'Calculator')}">
        <div class="sheet-top"><b>🧮 ${esc(title)}</b><button type="button" class="icon-btn dark" data-close aria-label="${T('បិទ', 'Close')}">✕</button></div>
        <div class="calc-list"></div>
        <div class="calc-disp"><small class="calc-exp"></small><span class="calc-cur"></span></div>
        <div class="calc-keys c4">${keys.map(k => `<button type="button" data-k="${k}"${isOp(k) ? ' class="calc-op4"' : k === 'C' ? ' class="calc-c"' : ''}>${k}</button>`).join('')}
          <button type="button" data-k="+" class="calc-plus">＋ ${T('បន្ថែម', 'Add')}</button></div>
        <div class="calc-tot"><span>${T('សរុប', 'Total')}</span><b></b></div>
        <button type="button" class="btn ok big" data-done>✓ ${T('ដាក់ក្នុងប្រអប់', 'Put in the box')}</button></div>`;
    const curVal = () => { const v = padEval(cur); return v === '' ? null : +v; };
    const total = () => nums.reduce((a, x) => a + x.v, 0) + (curVal() || 0);
    const show = x => round3(x).toLocaleString('en-US', { maximumFractionDigits: 3 });
    const expr = e => String(e).replace(/([+−×÷])/g, ' $1 ');
    const draw = () => {
      bg.querySelector('.calc-list').innerHTML = nums.map((x, j) => `<span class="calc-n">${/[−×÷]/.test(x.e) ? expr(x.e) + ' = ' : ''}${show(x.v)}<button type="button" data-del="${j}" aria-label="remove">✕</button></span>`).join('<span class="calc-op">+</span>');
      bg.querySelector('.calc-exp').textContent = (nums.length ? '+ ' : '') + (/[−×÷]/.test(cur) ? expr(cur) : '');
      bg.querySelector('.calc-cur').textContent = cur ? show(curVal() || 0) : '0';
      bg.querySelector('.calc-tot b').textContent = show(total());
    };
    const close = () => bg.remove();
    bg.onclick = e => {
      if (e.target === bg || e.target.closest('[data-close]')) return close();
      const d = e.target.closest('[data-del]'); if (d) { nums.splice(+d.dataset.del, 1); return draw(); }
      if (e.target.closest('[data-done]')) { close(); onDone(round3(total())); return; }
      const b = e.target.closest('[data-k]'); if (!b) return;
      const k = b.dataset.k;
      if (k === '+') { const v = curVal(); if (v != null) nums.push({ e: cur, v: v }); cur = ''; }
      else if (k === 'C') { nums = []; cur = ''; }
      else cur = padPress(cur, k, true);
      draw();
    };
    document.body.appendChild(bg);
    draw();
  }
  const queue = () => jget(QUEUE_KEY, []);
  const saveQueue = q => put(QUEUE_KEY, JSON.stringify(q));
  const accText = a => (a == null ? '—' : a + '%');
  const shortDate = s => (s ? s.slice(5, 16) : T('មិនទាន់រាប់', 'Never'));
  const statusLabel = s => ({ MATCH: T('ត្រូវ', 'Match'), SHORT: T('ខ្វះ', 'Short'), OVER: T('លើស', 'Over') }[s] || '');

  // light: Transfer to PSA photos stay around 100 KB (Kim, 30 Dec 2026), stepping down until they fit.
  function shrink(file, light) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let out = '';
        for (const [max, quality] of light ? [[1024, 0.6], [1024, 0.45], [800, 0.45], [640, 0.45]] : [[1280, 0.72]]) {
          const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', quality);
          if (out.length <= 170000) break;   // about 125 KB
        }
        resolve(out);
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  // ------------------------------------------------------------------ boot and queue
  // Kim, 21 Dec 2026: every open checks for a newer version first. If the site's page names a newer sc.js tag, reload once
  // before any data is shown. The sessionStorage guard stops a loop if the server still serves the old page.
  async function versionGate() {
    if (DEMO) return false;
    try {
      const tag = document.querySelector('script[src^="sc.js"]'); const mine = tag && tag.getAttribute('src');
      if (!mine) return false;
      const r = await fetch(location.pathname + '?nosw=1', { cache: 'no-store' }); if (!r.ok) return false;
      const m = (await r.text()).match(/src="sc\.js\?v=[^"]*"/);
      if (m && m[0] !== 'src="' + mine + '"' && sessionStorage.getItem('sc_vr') !== m[0]) { sessionStorage.setItem('sc_vr', m[0]); location.reload(); return true; }
    } catch (e) { /* offline or slow: open the app as it is */ }
    return false;
  }

  // Kim, 24 Dec 2026: people who leave the app open all day also get the newest version: every 5 min (and when the app comes back to the
  // front) the page file is checked (Cloudflare, not Apps Script); a newer sc.js tag shows a "tap to update" bar. Never reloads by itself.
  function updateWatch() {
    if (DEMO) return;
    let shown = false;
    const check = async () => {
      if (shown) return;
      try {
        const tag = document.querySelector('script[src^="sc.js"]'); const mine = tag && tag.getAttribute('src'); if (!mine) return;
        const r = await fetch(location.pathname + '?nosw=1&t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return;
        const m = (await r.text()).match(/src="sc\.js\?v=[^"]*"/);
        if (m && m[0] !== 'src="' + mine + '"') {
          shown = true;
          const d = document.createElement('div');
          d.style.cssText = 'position:fixed;left:10px;right:10px;bottom:76px;z-index:90;background:#011e41;color:#fff;border-radius:12px;padding:12px 14px;display:flex;align-items:center;gap:10px;box-shadow:0 6px 22px rgba(0,0,0,.35);font-weight:700';
          d.innerHTML = '<span style="flex:1">' + T('មានកំណែថ្មី', 'New version available') + '</span><button type="button" style="border:0;border-radius:9px;background:#61cbf4;color:#011e41;font-weight:800;padding:9px 14px">' + T('ចុចដើម្បីធ្វើបច្ចុប្បន្នភាព', 'Tap to update') + '</button>';
          d.querySelector('button').onclick = () => { location.href = location.pathname + '?r=' + Date.now(); };
          document.body.appendChild(d);
        }
      } catch (e) { /* offline: try again later */ }
    };
    setInterval(check, 300000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }

  // Kim, 24 Dec 2026: tap a number on the Scan screen to see what is behind it.
  async function kpiOpen(k) {
    if (k === 'bins' || k === 'lines') { const pg = k === 'bins' ? 'binsum' : 'stock'; if (window.SC_PAGES_OK && SC_PAGES_OK(pg)) { S.view = pg; route(); window.scrollTo(0, 0); } else toast(k === 'bins' ? S.dash.bins + ' ' + T('ទីតាំង', 'bins') : S.dash.lines + ' ' + T('ប្រភេទស្តុក', 'stock lines')); return; }
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    const title = k === 'IN' ? T('ចូលថ្ងៃនេះ', 'IN today') : k === 'OUT' ? T('ចេញថ្ងៃនេះ', 'OUT today') : T('ផ្ទេរថ្ងៃនេះ', 'Transfers today');
    bg.innerHTML = '<div class="sheet" style="max-height:80vh;overflow:auto"><h3 style="margin:4px 0 8px">' + esc(title) + '</h3><div id="kpiBody" class="muted">' + T('កំពុងផ្ទុក…', 'Loading…') + '</div><button type="button" class="btn ghost" style="margin-top:10px;width:100%" data-no>' + T('បិទ', 'Close') + '</button></div>';
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-no]')) bg.remove(); };
    document.body.appendChild(bg);
    try {
      const td = dAgo(0), r = await api('ledger', { from: td });
      const ok = x => String(x.date) === td && (k === 'IN' ? x.type === 'IN' : k === 'OUT' ? x.type === 'OUT' : /^TRANSFER/.test(x.type) && x.type === 'TRANSFER OUT');
      const rows = (r.rows || []).filter(ok).sort((a, b) => String(b.time).localeCompare(String(a.time)));
      const box = bg.querySelector('#kpiBody');
      box.className = '';
      box.innerHTML = rows.length ? rows.map(x => '<div style="border-top:1px solid var(--line);padding:8px 0"><b>' + esc(x.bin) + '</b> <small class="muted">' + esc(x.time || '') + '</small><div>' + esc(x.material) + ' · ' + esc(x.desc || '') + '</div><div class="muted" style="font-size:12px">' + esc(x.batch || '') + (x.reference ? ' · ' + esc(x.reference) : '') + (x.otherBin ? ' · ' + esc(x.otherBin) : '') + '</div><b class="' + (x.qtyIn ? 'in' : 'out') + '">' + (x.qtyIn ? '+' + fmtQty(x.qtyIn) : '-' + fmtQty(x.qtyOut)) + ' ' + esc(x.uom || '') + '</b></div>').join('') : '<p class="muted">' + T('គ្មាន', 'None yet today') + '</p>';
    } catch (e) { bg.querySelector('#kpiBody').textContent = T('មិនអាចផ្ទុកបាន', 'Could not load'); }
  }

  async function boot() {
    if (await versionGate()) return;
    updateWatch();
    if (DEMO) { S.bins = demoBinList(); S.stock = DEMO_STOCK; S.products = DEMO_PRODUCTS; S.list = S.bins.slice(0, 5); S.user = { name: 'Demo' }; S.dash = demoDash(); route(); return resumeCount(); }
    if (!signedIn()) { S.signedOut = true; return route(); }
    const cached = jget(CACHE_KEY, null);
    await rcReady;
    if (cached && !S.user) { useBoot(cached); route(); resumeCount(); }   // fast: last data at once, fresh data follows
    const bar = document.createElement('div'), t0 = Date.now();   // Kim, 21 Dec 2026: show that fresh data is loading (first load can take a minute)
    bar.style.cssText = 'position:fixed;left:10px;bottom:72px;z-index:99999;background:rgba(30,41,59,.92);color:#fff;font:600 13px/1.3 system-ui,sans-serif;padding:7px 12px;border-radius:999px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.3)';   // Kim, 22 Dec: small chip that never blocks buttons (was a big red box in the middle)
    const tick = () => { bar.textContent = '⏳ ' + T('កំពុងទាញទិន្នន័យថ្មី… ', 'Loading fresh data… ') + Math.round((Date.now() - t0) / 1000) + 's'; };
    tick(); document.body.appendChild(bar); const iv = setInterval(tick, 1000);
    try {
      const b = await api('boot');
      useBoot(b); put(CACHE_KEY, JSON.stringify(b)); S.freshAt = new Date();
      flush();   // in the background: the screen does not wait for the waiting counts
    } catch (e) {
      if (e.code === 'AUTH') S.signedOut = true;
      else if (e.code === 'NOACCESS') S.blocked = e.message;
      else { S.loadError = e.message; if (S.user) toast(T('មិនអាចទាញទិន្នន័យថ្មីបាន៖ ', 'Could not load fresh data: ') + e.message); }   // Kim, 21 Dec 2026: no silent fallback to the saved copy
    } finally { clearInterval(iv); bar.remove(); }
    route();
    if (S.user) resumeCount();
  }

  function useBoot(b) {
    S.whSloc = b.whSloc || {}; S.user = b.user; S.settings = b.settings || {}; S.ms = b.ms || null; S.binSrc = b.binSrc || null; S.list = b.today || []; S.bins = b.bins || []; S.stock = b.stock || []; S.products = b.products || []; S.dash = b.dash || null;
    S.signedOut = false; S.blocked = ''; S.loadError = '';
    newBins().forEach(c => { if (!S.bins.some(x => String(x.bin).toUpperCase() === c)) S.bins.push(blankBin(c)); });
  }
  // Bin from the booted data (no request). null when the bin is not in Bin Master.
  function localBin(key) {
    const b = S.bins.find(x => String(x.bin).toUpperCase() === key);
    if (!b) return null;
    return Object.assign({}, b, { lines: S.stock.filter(l => String(l.bin).toUpperCase() === key).map(l => Object.assign({}, l)) });
  }

  // Counts and outs saved on the phone while offline are sent when the connection is back.
  // Kim, 25 Dec 2026 (before the physical count): an item leaves the queue only when it is saved or really refused.
  const REFUSED = /^(BAD|NOLINE|NOBIN|NOACCESS|DENIED|OFF)$/;
  let queueBusy = false;
  // Kim, 27 Dec 2026 (count day): "waiting to send is stuck". An item now leaves the queue as soon as it is saved, so closing
  // or refreshing the app keeps the progress, and the number on screen goes down while it sends.
  async function flush() {
    if (DEMO || queueBusy || !queue().length) return;
    queueBusy = true; paintQueue();
    let sent = 0, lost = 0;
    const has = key => queue().some(x => JSON.stringify(x) === key);
    const gone = key => { saveQueue(queue().filter(x => JSON.stringify(x) !== key)); sent++; paintQueue(); };
    try {
      for (const item of queue()) {
        const key = JSON.stringify(item);
        if (!has(key)) continue;   // a newer count of the same lines replaced it meanwhile
        try { await api(item.action, item.payload); gone(key); lost = 0; }
        catch (e) {
          if (e.code === 'DN_USED' && !item.payload.confirmDup) { item.payload.confirmDup = true;
            try { await api(item.action, item.payload); gone(key); toast('⚠️ ' + String(e.message || '').replace(/^DN_USED:\s*/, '')); } catch (e2) { toast(e2.message); }
          } else if (REFUSED.test(e.code || '')) { gone(key); toast(e.message); }
          else if (e.code === 'AUTH' || !navigator.onLine || (e.code === 'NET' && ++lost >= 3)) break;   // try again in 30 s
        }
      }
    } finally { queueBusy = false; paintQueue(); }
    if (sent) toast(T('បានផ្ញើការរាប់ដែលរក្សាទុកក្នុងទូរស័ព្ទ', 'Saved counts sent'));
  }
  function paintQueue() {
    const pill = $('#qPill'), btn = $('#sendQ'); if (!pill) return;
    const n = queue().length;
    pill.textContent = n + ' ' + T('រង់ចាំផ្ញើ', 'waiting to send');
    pill.parentElement.hidden = !n;
    if (btn) { btn.disabled = queueBusy; btn.textContent = queueBusy ? T('កំពុងផ្ញើ…', 'Sending…') : T('ផ្ញើឥឡូវ', 'Send now'); }
  }
  // A newer count of a line replaces one still waiting on this phone, so the old qty is not sent after it.
  function dropWaiting(pl) {
    const key = (c, l) => [c.bin, l.material, l.batch].join('|').toUpperCase(), mine = new Set(pl.lines.map(l => key(pl, l)));
    saveQueue(queue().map(q => {
      const c = q.payload && q.payload.count;
      if (!c) return q;
      const lines = c.lines.filter(l => !mine.has(key(c, l)));
      if (lines.length === c.lines.length) return q;
      return lines.length ? Object.assign({}, q, { payload: { count: Object.assign({}, c, { lines: lines }) } }) : null;
    }).filter(Boolean));
  }
  setInterval(() => { if (navigator.onLine && S.user && queue().length) flush(); }, 30000);
  setInterval(() => { if (navigator.onLine && S.user) newBins().forEach(c => saveNewBin(c).catch(() => {})); }, 30000);
  window.addEventListener('online', () => { flush().then(() => route()); });
  window.SC_REFRESH = () => { boot(); };
  // Kim, 16 Dec 2026: a new IN / OUT / transfer / count shows on other screens within ~10 s. Every 8 s a tiny 'ver' call asks
  // the server for its change number; only when it changed is the data loaded again (never while typing or a form is open).
  let liveVer = null, liveBusy = false, liveAt = 0;
  setInterval(async () => {
    if (DEMO || liveBusy || document.visibilityState !== 'visible' || !navigator.onLine || !S.user || !signedIn()) return;
    liveBusy = true;
    try {
      const r = await apiNet('ver', {}), v = r && r.v;
      const ae = document.activeElement, typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'checkbox';
      const form = Array.from(document.querySelectorAll('.sheet')).some(x => x.offsetParent !== null && !x.hidden);
      const calm = /^(home|dash|stock|countrep|moves|binsum|review|varhist|tasks)$/.test(String(S.view || '')) && !typing && !form;
      if (v && liveVer !== null && v !== liveVer && calm && Date.now() - liveAt > 180000) {
        liveAt = Date.now();
        const y = window.scrollY;
        const b = await api('boot'); useBoot(b); put(CACHE_KEY, JSON.stringify(b));
        if (window.SC_LIVE) window.SC_LIVE();
        route(); requestAnimationFrame(() => window.scrollTo(0, y));
        liveVer = v;
      } else if (v && (liveVer === null || v === liveVer)) liveVer = v;
    } catch (e) { /* offline or server busy: try again next time */ }
    liveBusy = false;
  }, 8000);

  // ------------------------------------------------------------------ screens
  // Screens go into the browser history (Kim, 19 Nov): the ‹ button and the phone's back gesture return to the previous
  // screen instead of leaving the app. A result replaces its form, so Back from a result goes to the bin, not the form.
  const HIST = [];
  let histAt = -1, histPop = false, histSkip = false, histFwd = false;
  // A tap on a menu is always a new page, even when it is the page just before (Back must return to where the tap was made).
  document.addEventListener('click', e => { const t = e.target.closest ? e.target : e.target.parentNode;
    if (t.closest('[data-scback]')) { e.preventDefault(); goBack(); return; }
    if (t.closest('#scTabs [data-tab], #scTabBar button, [data-sub], [data-go], [data-att], [data-kpi]')) histFwd = true; }, true);
  // A step inside one screen (another view of a report, a drill into a row) is a page too. get() returns a function that
  // puts the screen back as it is now.
  function step(get) {
    if (histAt < 0) return;
    const cur = HIST[histAt]; cur.get = get; cur.put = get();
    HIST.length = histAt + 1; HIST.push(Object.assign({}, cur, { put: null })); histAt++;
    try { history.pushState({ scAt: histAt }, ''); } catch (e) { /* history not available */ }
  }
  const histKey = () => S.view + '|' + (S.bin ? S.bin.bin : '') + '|' + (S.view === 'card' ? S.lineIdx : '');
  function histSave() {
    const fwd = histFwd; histFwd = false;
    if (histPop) { histPop = false; return; }
    const snap = { key: histKey(), view: S.view, bin: S.bin, card: S.card, move: S.move, edit: S.edit, result: S.result, lineIdx: S.lineIdx, mode: S.mode };
    try {
      if (histAt < 0) { HIST.length = 0; HIST.push(snap); histAt = 0; history.replaceState({ scAt: 0 }, ''); return; }
      if (HIST[histAt] && HIST[histAt].key === snap.key) { snap.get = HIST[histAt].get; HIST[histAt] = snap; return; }
      const prev = HIST[histAt];
      // An in-app Back to the screen just before: step the history back too, so ‹ never bounces forward.
      if (prev && prev.get) prev.put = prev.get();
      if (!fwd && histAt > 0 && HIST[histAt - 1].key === snap.key) { histAt--; snap.get = HIST[histAt].get; HIST[histAt] = snap; histSkip = true; history.back(); return; }
      if (S.view === 'result' && prev && /^(move|edit|count)$/.test(prev.view)) { HIST[histAt] = snap; history.replaceState({ scAt: histAt }, ''); return; }
      HIST.length = histAt + 1; HIST.push(snap); histAt++;
      history.pushState({ scAt: histAt }, '');
    } catch (e) { /* history not available: the in-app Back buttons still work */ }
  }
  window.addEventListener('popstate', e => {
    if (histSkip) { histSkip = false; return; }
    const i = e.state && typeof e.state.scAt === 'number' ? e.state.scAt : -1, h = HIST[i];
    if (!h) return;
    const from = HIST[histAt]; if (from && from.get && from !== h) from.put = from.get();
    histAt = i; histPop = true;
    Object.assign(S, { view: h.view, bin: h.bin, card: h.card, move: h.move, edit: h.edit, result: h.result, lineIdx: h.lineIdx, mode: h.mode });
    if (S.move && S.view === 'move') S.move = Object.assign({}, S.move, { requestId: newId() });   // a new post, never a repeat
    if (S.edit && S.view === 'edit') S.edit = Object.assign({}, S.edit, { requestId: newId(), confirm: false });
    if (S.bin && !DEMO) { const nb = localBin(S.bin.bin.toUpperCase()); if (nb) S.bin = nb; }
    if (h.put) h.put();
    window.scrollTo(0, 0); route();
  });
  // Kim, 19 Dec: a red bar on every screen while lines are not saved. Tap it to open them on the Stock IN screen.
  function unsavedBar() {
    let bar = document.getElementById('unsBar');
    if (!S.unsaved.length) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('button'); bar.type = 'button'; bar.id = 'unsBar'; bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:60;background:#dc2626;color:#fff;font:700 16px system-ui,sans-serif;padding:14px 16px;border:0;cursor:pointer'; document.body.appendChild(bar); bar.onclick = reviewUnsaved; }
    if (S.unsaved.every(u => u.auto)) { bar.textContent = T('⏳ ' + S.unsaved.length + ' បន្ទាត់កំពុងផ្ញើ (ព្យាយាមម្តងទៀតដោយខ្លួនឯង)', '⏳ ' + S.unsaved.length + ' line(s) waiting for the server · sending again automatically'); bar.style.background = '#d97706'; return; }
    bar.style.background = '#dc2626';
    bar.textContent = T('⚠️ ' + S.unsaved.length + ' បន្ទាត់មិនបានរក្សាទុក · ចុចពិនិត្យ', '⚠️ ' + S.unsaved.length + ' line(s) NOT saved. Tap to review');
  }
  // Kim, 22 Dec 2026: lines that failed only because the network or the server was busy are sent again by themselves
  // (every 20 s, and when the phone is back online). The same requestId means the server never posts a line twice.
  let flushing = false;
  let flushSmall = false;
  async function flushUnsaved() {
    if (flushing || DEMO || !navigator.onLine || !S.user) return;
    const todo = S.unsaved.filter(u => u.auto && u.pl);
    if (!todo.length) return;
    flushing = true;
    try {
      const step = flushSmall ? 1 : 3;   // after a time-out, one line per request so each call finishes inside the 45 s limit
      for (let i = 0; i < todo.length; i += step) {
        const part = todo.slice(i, i + step);
        let res;
        try { res = (await api('moveBatch', { lines: part.map(x => x.pl), q: 1 })).results || []; flushSmall = false; }
        catch (e) {
          if (e.code === 'AUTH') return;
          if (e.code === 'NET' || e.code === 'BUSY') { flushSmall = true; break; }
          // the server refused the whole request for a real reason: show it (red bar) instead of retrying silently for ever
          part.forEach(u => { u.auto = false; u.msg = e.message || e.code || 'Server error'; });
          unsPut(S.unsaved); unsavedBar(); continue;
        }
        part.forEach((u, k) => {
          const x = res[k] || {};
          if (x.ok) { S.unsaved = S.unsaved.filter(v => !(v.pl && v.pl.requestId === u.pl.requestId)); if (x.res && x.res.queued) pendAdd(u.pl, u.label); }
          else if (x.code !== 'NET' && x.code !== 'BUSY') { u.auto = false; u.msg = x.message || x.code || ''; }
        });
        unsPut(S.unsaved); unsavedBar();
      }
    } finally { flushing = false; }
  }
  setInterval(flushUnsaved, 20000);
  window.addEventListener('online', () => setTimeout(flushUnsaved, 1500));
  function reviewUnsaved() {
    const first = S.unsaved[0]; if (!first) return;
    S.bin = { bin: first.pl.bin, lines: [] }; S.result = null;
    S.basket = { bin: first.pl.bin, rows: S.unsaved.filter(u => u.pl.bin === first.pl.bin).map(u => ({ pl: u.pl, label: u.label })), ref: '' };
    S.move = { type: 'IN', line: -1, requestId: newId(), short: [], qty: '', pick: null }; S.view = 'move'; route();
  }
  function route() {
    try {
      route_(); histSave(); unsavedBar();
      if (S.view === 'count' && S.bin) put(VIEW_KEY, JSON.stringify({ bin: S.bin.bin, at: Date.now() }));
      else if (!resumeView) put(VIEW_KEY, 'null');
    }
    catch (e) {   // a drawing error must never leave the loading bars on screen
      view(`<div class="card blocked"><div class="emoji">⚠️</div><h2>${T('មានបញ្ហាបង្ហាញទំព័រ', 'Could not show the page')}</h2><p class="muted">${esc(e && e.message || e)}</p>
        <button type="button" class="btn" onclick="location.reload()">${T('ផ្ទុកឡើងវិញ', 'Reload')}</button></div>`);
    }
  }
  function route_() {
    $('#demo').hidden = !DEMO;
    $('#demo').textContent = DEMO ? T('ដំណើរការសាកល្បង: មិនទាន់រក្សាទុកទៅ Google Sheet', 'Demo mode: nothing is saved to the Google Sheet yet') : '';
    if (S.signedOut) return blockedScreen(T('សូមចូលគណនីនៅទំព័រដើម', 'Please sign in on the home menu'), T('ការចូលបានផុតកំណត់ ឬមិនទាន់ចូល', 'Not signed in or sign-in expired'));
    if (S.blocked) return blockedScreen(T('មិនទាន់មានសិទ្ធិ', 'No access yet'), S.blocked);
    document.body.classList.remove('wide');
    if (window.SC_NAV) window.SC_NAV();
    if (window.SC_PAGES && window.SC_PAGES[S.view]) return window.SC_PAGES[S.view]();
    if (S.view === 'bin' && S.bin) return binScreen();
    if (S.view === 'count' && S.bin) return lineScreen('count');
    if (S.view === 'card' && S.bin && S.card) return cardScreen();
    if (S.view === 'move' && S.bin && S.move) return moveScreen();
    if (S.view === 'edit' && S.bin && S.edit) return editScreen();
    if (S.view === 'result' && S.result) return resultScreen();
    return homeScreen();
  }
  function blockedScreen(title, text) {
    view(`<div class="card blocked"><div class="emoji">🔒</div><h2>${esc(title)}</h2><p class="muted">${esc(text)}</p>
      <a class="btn" href="../">${T('ទៅទំព័រដើម', 'Go to the home menu')}</a></div>`);
  }

  function homeScreen() {
    if (DEMO) S.dash = demoDash();
    const q = queue();
    const list = S.list.map(b => `<button type="button" class="item" data-bin="${esc(b.bin)}">
        <span><span class="bin">${esc(b.bin)}</span><br>
        <span class="muted">${esc(b.warehouse)} · ${b.lines ? b.lines + ' ' + T('ប្រភេទ', 'SKU') : ''} · ${T('បានរាប់ចុងក្រោយ', 'last counted')}: ${esc(shortDate(b.lastCount))}</span></span>
        <span class="acc">${accText(b.accuracy)}<small>${T('ភាពត្រឹមត្រូវ', 'accuracy')}</small></span></button>`).join('');
    view(`
      <div id="taskHome"></div>
      <div id="invHome"></div>
      <section class="card gate">
        <div class="gate-ic" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><rect x="7" y="7" width="4" height="4" rx=".5"/><rect x="13" y="7" width="4" height="4" rx=".5"/><rect x="7" y="13" width="4" height="4" rx=".5"/><path d="M13 13h1.5v1.5M17 13v4h-4"/></svg>
        </div>
        <h2>${T('ស្កេន QR Code របស់ទីតាំង', 'Scan the bin QR code')}</h2>
        <p class="muted center">${T('សូមស្កេន QR Code ដែលបិទនៅទីតាំង ដើម្បីបើកកាតស្តុក។', 'Scan the QR code posted on the bin to open its stock card.')}</p>
        <div class="qr-view" id="qrView" hidden><video playsinline muted></video><div class="qr-frame"></div></div>
        <p class="muted center" id="binMsg" hidden></p>
        <button type="button" class="btn ok big" id="scanBtn">📷 ${T('ស្កេន QR Code', 'Scan QR code')}</button>
        <div class="row" style="margin-top:12px">
          <input id="binIn" type="text" autocomplete="off" autocapitalize="characters" placeholder="${T('វាយបញ្ចូលលេខកូដទីតាំង', 'Type the location code')}">
          <button type="button" class="btn ghost shrink" id="goBin">${T('ទៅ', 'Go')}</button>
        </div>
      </section>
      ${(() => { const u = S.user || {}, c = [].concat(u.cats || [], u.l2 || [], u.l3 || []), w = u.wh || []; return c.length || w.length ? `<p class="catnote">🔒 ${T('អ្នកឃើញតែ', 'You see only')}: ${esc([w.length ? '🏭 ' + w.join(', ') : '', c.length ? '📦 ' + c.join(', ') : ''].filter(Boolean).join(' · '))}</p>` : ''; })()}
      ${S.dash ? `<div class="kpis"><div data-kpi="bins"><b>${S.dash.bins}</b><span>${T('ទីតាំង', 'Bins')}</span></div><div data-kpi="lines"><b>${S.dash.lines}</b><span>${T('ប្រភេទស្តុក', 'Stock lines')}</span></div>
        <div class="in" data-kpi="IN"><b>${S.dash.inToday}</b><span>${T('ចូលថ្ងៃនេះ', 'IN today')}</span></div><div class="out" data-kpi="OUT"><b>${S.dash.outToday}</b><span>${T('ចេញថ្ងៃនេះ', 'OUT today')}</span></div>
        <div data-kpi="TR"><b>${S.dash.transferToday}</b><span>${T('ផ្ទេរថ្ងៃនេះ', 'Transfers today')}</span></div></div><p class="muted" style="font-size:12px">${S.freshAt ? 'Fresh data ' + String(S.freshAt.getHours()).padStart(2, '0') + ':' + String(S.freshAt.getMinutes()).padStart(2, '0') : '⚠ Saved copy, fresh data not loaded yet'}${S.loadError ? ' · <b style="color:#b91c1c">' + esc(S.loadError) + '</b>' : ''}</p>${S.ms ? `<p class="muted" style="font-size:11px">Server ms: ${esc(Object.keys(S.ms).map(k => k + ' ' + S.ms[k]).join(' · '))}</p>` : ''}${S.binSrc ? `<p class="muted" style="font-size:12px">Bin source: ${esc(S.binSrc.file || S.binSrc.error || '')} · ${esc(S.binSrc.tab || '')} · ${S.binSrc.rows || 0} rows · WH groups ${S.binSrc.wh || 0}</p>` : ''}` : ''}
      <section class="card doc-home"><button type="button" class="btn big" id="docBtn">📑 ${T('ពិនិត្យឯកសារ (DN / GR)', 'Document check (DN / GR)')}</button>
        <p class="muted center">${T('ស្កេនក្រដាស DN / GR រួចប្រៀបធៀបជាមួយឯកសារយោងក្នុងកម្មវិធី', 'Scan the DN / GR papers and compare them with the references in the app')}</p></section>
      ${S.loadError ? `<div class="card err"><b>⚠️ ${T('ផ្ទុកទិន្នន័យមិនបាន', 'Could not load the data')}</b><p class="muted">${esc(S.loadError)}</p><button type="button" class="btn ghost" id="retry">${T('ព្យាយាមម្តងទៀត', 'Try again')}</button></div>` : ''}
      ${q.length ? `<div class="card"><span class="pill" id="qPill">${q.length} ${T('រង់ចាំផ្ញើ', 'waiting to send')}</span> <button type="button" class="btn ghost" id="sendQ">${T('ផ្ញើឥឡូវ', 'Send now')}</button></div>` : ''}
      ${SHOW_TODAY_LIST ? `<h2>${T('បញ្ជីរាប់ថ្ងៃនេះ', "Today's count list")} (${S.list.length})</h2>
      ${list || `<p class="muted">${T('មិនទាន់មានទីតាំង។', 'No bins yet.')}</p>`}` : ''}
      ${SHOW_RECENT && S.dash && S.dash.recent && S.dash.recent.length ? `<h2>${T('សកម្មភាពថ្មីៗ', 'Recent activity')}</h2><section class="card scroll"><table class="lines hist"><tr><th>${T('ថ្ងៃ', 'Date')}</th><th>${T('ទីតាំង', 'Bin')}</th><th>${T('សម្ភារៈ', 'Material')}</th><th>${T('ប្រភេទ', 'Type')}</th><th>${T('ចំនួន', 'Qty')}</th></tr>${
        listRows(S.dash.recent).map(r => `<tr><td>${esc((r.date || '').slice(5))} <small class="muted">${esc(r.time || '')}</small></td><td>${esc(r.bin)}</td><td>${esc(r.material)}</td><td>${esc(typeLabel(rowType(r)))}</td><td class="num ${r.qtyIn ? 'in' : 'out'}">${r.qtyIn ? '+' + fmtQty(r.qtyIn) : '-' + fmtQty(r.qtyOut)}</td></tr>`).join('')}</table></section>` : ''}
    `);
    const go = () => { const code = $('#binIn').value.trim(); if (code) openBin(code); };
    $('#goBin').onclick = go;
    document.querySelectorAll('.kpis [data-kpi]').forEach(d => { d.style.cursor = 'pointer'; d.onclick = () => kpiOpen(d.dataset.kpi); });
    $('#binIn').onkeydown = e => { if (e.key === 'Enter') go(); };
    $('#scanBtn').onclick = () => (scanner.on ? stopScan() : startScan());
    // Kim, 7 Dec: Document check from the scan screen (opens Movements › 📑 Doc check).
    $('#docBtn').onclick = () => { stopScan(); S.view = 'docscan'; route(); };
    if (window.SC_TASKS) window.SC_TASKS.home();   // pending stock counts assigned to me (Kim, 7 Dec)
    if ($('#photoBtn input')) $('#photoBtn input').onchange = scanPhoto;
    if ($('#sendQ')) $('#sendQ').onclick = () => flush().then(route);
    paintQueue();
    if ($('#retry')) $('#retry').onclick = () => { view('<div class="loading"><div class="skel"></div><div class="skel short"></div></div>'); boot(); };
    document.querySelectorAll('[data-bin]').forEach(el => { el.onclick = () => openBin(el.dataset.bin); });
  }

  // Scan like the Overtime app: live camera inside the card, or a photo of the QR. Android reads QR and barcodes with the
  // built-in BarcodeDetector; other phones load jsQR (QR only). The bin code can always be typed instead.
  let qrLib = null;
  function loadQrLib() {
    return qrLib || (qrLib = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = '../vendor/jsQR.min.js'; el.onload = () => resolve(window.jsQR); el.onerror = () => { qrLib = null; reject(new Error('QR reader did not load')); };
      document.head.appendChild(el);
    }));
  }
  const qrCanvas = document.createElement('canvas');
  async function decodeQr(src) {
    const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
    decodeQr.sure = false;
    if (!w || !h) return '';
    if ('BarcodeDetector' in window) {
      try { const r = await new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'itf', 'upc_a', 'codabar', 'data_matrix'] }).detect(src); if (r[0]) return r[0].rawValue; } catch (e) { /* fall back to jsQR */ }
    }
    const jsQR = await loadQrLib();
    // Kim, 26 Dec 2026 (iPhone too slow): from the live camera, read only the middle square first. It is small and quick,
    // so many frames a second are tried. The whole picture and the line barcodes are tried on every second miss.
    const live = !!src.videoWidth;
    const draw = (cv, side, sx, sy, sw, sh) => {
      const k = Math.min(1, side / Math.max(sw, sh));
      cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      return ctx;
    };
    const qr = (side, sx, sy, sw, sh, invert) => {
      const ctx = draw(qrCanvas, side, sx, sy, sw, sh);
      const code = jsQR(ctx.getImageData(0, 0, qrCanvas.width, qrCanvas.height).data, qrCanvas.width, qrCanvas.height, { inversionAttempts: invert });
      if (code && code.data) decodeQr.sure = true;
      return code ? code.data : '';
    };
    if (live) {
      const side = Math.round(Math.min(w, h) * 0.8);
      const hit = qr(600, Math.round((w - side) / 2), Math.round((h - side) / 2), side, side, 'dontInvert');
      if (hit) return hit;
      if ((decodeQr.n = (decodeQr.n || 0) + 1) % 2) return '';
    }
    const full = qr(720, 0, 0, w, h, 'attemptBoth');
    if (full) return full;
    // Line barcodes (batch / material labels, Kim 19 Nov): iPhone has no BarcodeDetector, so the zxing reader reads them,
    // at up to 1280px because thin bars are lost when the picture is made small.
    const zx = await zxReader();
    if (!zx) return '';
    draw(zxCanvas, 1280, 0, 0, w, h);
    try { return zx.decodeFromCanvas(zxCanvas).getText(); } catch (e) { return ''; }
  }
  const zxCanvas = document.createElement('canvas');
  // Live camera: a code is taken only when the same text is read twice in a row (Kim, 3 Dec 2026: DN 5011993935 was saved as
  // 501199393 because one blurry frame of a line barcode gave a short read). A photo is still read once.
  // A QR code read by jsQR checks itself, so one read is enough there.
  const twice = () => { let last = '', n = 0; return t => { t = String(t || '').trim(); if (!t) return ''; n = t === last ? n + 1 : 1; last = t; return n >= 2 || decodeQr.sure ? t : ''; }; };
  let zxP = null;
  const zxReader = () => (zxP = zxP || import('../vendor/zxing-browser.min.js').then(z => new z.BrowserMultiFormatReader(new Map([[3, true]]))).catch(() => { zxP = null; return null; }));
  const scanner = { on: false, stream: null, timer: 0 };
  function stopScan() {
    scanner.on = false; clearTimeout(scanner.timer);
    if (scanner.stream) scanner.stream.getTracks().forEach(x => x.stop());
    scanner.stream = null;
    if ($('#qrView')) { $('#qrView').hidden = true; $('#binMsg').hidden = true; $('#scanBtn').innerHTML = '📷 ' + T('ស្កេន QR Code', 'Scan QR code'); }
  }
  async function startScan() {
    const view = $('#qrView'), video = $('#qrView video'), msg = $('#binMsg');
    view.hidden = false; msg.hidden = false; msg.textContent = T('ដាក់ QR ក្នុងប្រអប់', 'Hold the QR code inside the square');
    $('#scanBtn').textContent = '✖ ' + T('បិទកាមេរ៉ា', 'Close camera');
    scanner.on = true;
    if (DEMO) { scanner.timer = setTimeout(() => { scanBeep(); stopScan(); openBin(DEMO_BINS[5].bin); }, 1200); return; }
    try {
      scanner.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (!scanner.on) { stopScan(); return; }
      video.srcObject = scanner.stream; await video.play();
      const ok2 = twice();
      const tick = async () => {
        if (!scanner.on) return;
        const text = ok2(await decodeQr(video).catch(() => ''));
        if (text) { scanBeep(); stopScan(); openBin(text.trim()); } else scanner.timer = setTimeout(tick, 60);
      };
      tick();
    } catch (e) {
      stopScan();
      msg.hidden = false;
      msg.textContent = T('មិនអាចបើកកាមេរ៉ាបានទេ។ សូមអនុញ្ញាតកាមេរ៉ា ឬថតរូប QR ខាងក្រោម។', 'Cannot open the camera. Allow the camera, or take a photo of the QR below.');
    }
  }
  function scanPhoto(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const msg = $('#binMsg');
    const img = new Image();
    img.onload = async () => {
      const text = await decodeQr(img).catch(() => '');
      URL.revokeObjectURL(img.src);
      if (text) { scanBeep(); openBin(text.trim()); }
      else { msg.hidden = false; msg.textContent = T('រកមិនឃើញ QR Code ក្នុងរូបទេ។ សូមថតម្តងទៀត។', 'No QR code found in the photo. Please try again.'); }
    };
    img.src = URL.createObjectURL(file);
  }

  function addBinAsk(code) {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px';
    ov.innerHTML = `<div style="background:#fff;color:#111;border-radius:16px;padding:20px;max-width:380px;width:100%;font:16px system-ui,sans-serif"><b style="font-size:18px">${T('រកមិនឃើញទីតាំង', 'Bin not found')}</b><p style="margin:10px 0 4px;font-size:22px;font-weight:800;word-break:break-all">${esc(code)}</p><p class="muted" style="margin:0 0 14px">${T('បន្ថែមទីតាំងនេះទៅក្នុងបញ្ជី?', 'Add this bin to the list?')}</p><button type="button" id="abYes" class="btn big ok" style="width:100%;margin-bottom:8px">${T('បន្ថែមទីតាំងនេះ', 'Add this bin')}</button><button type="button" id="abNo" class="btn ghost" style="width:100%">${T('បោះបង់', 'Cancel')}</button></div>`;
    document.body.appendChild(ov);
    ov.querySelector('#abNo').onclick = () => ov.remove();
    ov.querySelector('#abYes').onclick = () => {
      // Kim, 27 Dec 2026 (during the count): "Adding new bin is stuck". The bin opens at once; the server save runs behind.
      ov.remove();
      if (!S.bins.some(x => String(x.bin).toUpperCase() === code)) S.bins.push(blankBin(code));
      if (!DEMO) {
        put(NEWBIN_KEY, JSON.stringify(newBins().filter(c => c !== code).concat([code])));
        saveNewBin(code).catch(() => {});   // no signal or server busy: sent again later, and before anything saved to this bin
      }
      toast(T('បានបន្ថែមទីតាំង ' + code, 'Bin added: ' + code));
      openBin(code);
    };
  }

  const NEWBIN_KEY = 'sc_newbins', binSaving = {};
  const newBins = () => jget(NEWBIN_KEY, []);
  const blankBin = code => ({ bin: code, warehouse: '', lastCount: '', lastStatus: '', active: true, accuracy: null, lines: 0 });
  const dropNewBin = code => put(NEWBIN_KEY, JSON.stringify(newBins().filter(c => c !== code)));
  function saveNewBin(code) {
    if (!binSaving[code]) {
      binSaving[code] = api('binAdd', { bin: code }).then(() => dropNewBin(code), e => {
        if (REFUSED.test(e.code || '')) { dropNewBin(code); S.bins = S.bins.filter(x => String(x.bin).toUpperCase() !== code); toast(e.message); }
        throw e;
      }).finally(() => { delete binSaving[code]; });
    }
    return binSaving[code];
  }

  async function openBin(code) {
    const key = code.toUpperCase();
    let b = null;
    if (DEMO || S.bins.length) b = localBin(key);
    else {
      try { b = await api('bin', { bin: code }); }
      catch (e) { if (e.code === 'AUTH') S.signedOut = true; if (e.code === 'NOBIN') b = null; else { toast(e.message); return; } }
    }
    if (!b) {
      // Kim, 22 Dec 2026: offer to add the scanned bin (setting ADD_BIN_ENABLED on the server)
      if (S.settings && S.settings.addBin === false || !/^[A-Za-z0-9][A-Za-z0-9._()\/-]{2,39}$/.test(code.trim())) { toast(T('រកមិនឃើញទីតាំងនេះ', 'Bin not found')); return; }
      if ((S.products || []).some(x => String(x.material).toUpperCase() === key)) { toast(T('នេះជាកូដទំនិញ មិនមែនទីតាំងទេ', 'That is a material code, not a bin')); return; }
      addBinAsk(code.trim().toUpperCase());
      return;
    }
    stopScan();
    S.bin = b; S.view = 'bin'; S.photo = ''; histFwd = true;
    route();
    loadBinHist(b.bin);
  }

  // Stock card history kept per bin (Kim, 28 Nov: "history takes much time to display"): fetched once when the bin opens,
  // saved on the phone, so the card shows it at once; the card still refreshes itself in the background.
  const HIST_KEY = b => 'sc_hist_' + String(b).toUpperCase();
  const binHist = bin => { const h = S.hist && S.hist[String(bin).toUpperCase()]; return h || jget(HIST_KEY(bin), null); };
  function saveBinHist(bin, rows) {
    S.hist = S.hist || {}; S.hist[String(bin).toUpperCase()] = rows;
    put(HIST_KEY(bin), JSON.stringify(rows.slice(0, 200)));
  }
  async function loadBinHist(bin) {
    if (DEMO || !bin) return;
    try { const r = await api('binCards', { bin: bin }); saveBinHist(bin, r.rows || []); } catch (e) { /* the card asks again */ }
  }

  // Bin screen: the three choices, and the bin's SKU lines.
  function binScreen() {
    const b = S.bin;
    // Admins get a ⋮ menu on each line: stock card, edit, delete (Kim, 19 Nov, option 2).
    const isAdmin = DEMO || !!(S.user && S.user.admin);
    // Kim, 25 Dec 2026: no zero-stock cards. A line counted above 0 but not yet applied still shows.
    const inStock = l => Number(l.book) !== 0 || Number(l.counted) > 0, nShown = (b.lines || []).filter(inStock).length;
    // Kim, 26 Dec 2026: the bin's total quantity on its card, one figure per unit.
    const tot = {}; (b.lines || []).forEach(l => { tot[l.uom] = round3((tot[l.uom] || 0) + (Number(l.book) || 0)); });
    const binTotal = Object.keys(tot).map(u => fmtQty(tot[u]) + ' ' + esc(u)).join(' + ') || '0';
    const rows = (b.lines || []).map((l, i) => !inStock(l) ? '' : `<div class="lwrap" data-q="${esc([l.material, l.desc, l.batch].join(' ').toUpperCase())}"><button type="button" class="item" data-line="${i}">
        <span><span class="sku"><b>${esc(l.material)}</b> · ${esc(l.desc)}</span><br><span class="muted">Batch: ${esc(l.batch)} · SLOC ${esc(l.sloc)}</span></span>
        <span class="acc">${fmtQty(l.book)}<small>${esc(l.uom)}</small>${l.countDate && l.counted !== '' && l.counted != null ? `<small class="binct">${T('រាប់បាន', 'Counted')} ${fmtQty(l.counted)}<br>${esc(l.countDate.slice(8, 10))}/${esc(l.countDate.slice(5, 7))}</small>` : ''}</span></button>${isAdmin ? `<button type="button" class="kebab" data-menu="${i}" aria-label="${T('ជម្រើស', 'Options')}">⋮</button>` : ''}</div>`).join('');
    view(`
      <section class="card hero"><div class="bin">${esc(b.bin)}</div><div class="bsum"><span class="muted">${esc(b.warehouse)} · ${nShown} ${T('ប្រភេទ', 'SKU')}</span><span>${T('សរុប', 'Total')} <b>${binTotal}</b></span></div></section>
      <div class="quad">
        <button type="button" class="btn ok" id="actIn">${typeLabel('IN')}</button>
        <button type="button" class="btn warn" id="actOut">${typeLabel('OUT')}</button>
        <button type="button" class="btn blue" id="actTr">${typeLabel('TRANSFER')}</button>
        <button type="button" class="btn" id="actCount">${T('រាប់ស្តុក', 'Stock Count')}</button>
      </div>
      ${undoBar()}
      <h2>${T('ស្តុកក្នុងទីតាំងនេះ (ចុចដើម្បីមើលកាតស្តុក)', 'Stock in this bin (tap a line for its stock card)')}</h2>
      ${nShown > 5 ? `<input type="search" id="binQ" class="binq" autocomplete="off" placeholder="🔍 ${T('ស្វែងរក សម្ភារៈ បរិយាយ ឬ Batch', 'Search material, description or batch')}">` : ''}
      ${rows || `<p class="muted">${T('ទីតាំងនេះទទេ។ ប្រើ ចូលស្តុក ដើម្បីដាក់ទំនិញ។', 'This bin is empty. Use Stock IN to put material here.')}</p>`}
      <button type="button" class="btn ghost big" id="back">${T('ត្រឡប់', 'Back')}</button>`);
    $('#actIn').onclick = () => openMove('IN');
    $('#actOut').onclick = () => openMove('OUT');
    $('#actTr').onclick = () => openMove('TRANSFER');
    $('#actCount').onclick = () => { S.mode = 'count'; S.view = 'count'; S.photo = ''; route(); };
    document.querySelectorAll('[data-line]').forEach(el => { el.onclick = () => openCard(Number(el.dataset.line)); });
    document.querySelectorAll('[data-menu]').forEach(el => { el.onclick = e => { e.stopPropagation(); lineMenu(el, Number(el.dataset.menu)); }; });
    // Search the lines of a big bin (Kim, 27 Nov, point 3): any part of code, description or batch; every word must match.
    if ($('#binQ')) $('#binQ').oninput = e => { const w = e.target.value.trim().toUpperCase().split(/\s+/).filter(Boolean);
      document.querySelectorAll('.lwrap[data-q]').forEach(el => { el.hidden = !w.every(x => el.dataset.q.indexOf(x) >= 0); }); };
    undoWire();
    $('#back').onclick = goBack;   // the page before: a report, the Scan screen, …
  }

  // ------------------------------------------------------------------ digital stock card: In / Out / Transfer / history
  const SHOW_RECENT = false;   // Kim, 20 Nov 2026: hide "Recent activity" on the Scan screen (Movements has it all)
  const SHOW_TODAY_LIST = false;   // Kim, 20 Nov 2026: hide "Today's count list" on the Scan screen
  // Late entry (Kim, 7 Dec 2026, mockup A): Admin or Reviewer may set a posting date up to 7 days back on Stock IN / OUT.
  const lateOk = () => DEMO || !!(S.user && (S.user.lateOk || S.user.admin));
  const ymd = d => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  const today = () => ymd(new Date());
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  const HIDE_REF = false;   // Kim, 20 Nov 2026: shown again (set true to hide) Reference document (GR / PO, DN) on Stock IN / OUT for now
  const fmtQty = n => (n == null || n === '' ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }));
  // MB52 unrestricted stock per batch + material (Kim, 17 Dec 2026): filled into Stock IN and Stock Count, always changeable.
  // Asked once per visit; an old Stock.gs sends no qty, then nothing is filled.
  const askBatches = () => S.batchP || (S.batchP = DEMO ? Promise.resolve().then(() => { S.batchQty = { 'D261023018|1100000231': 4610, 'D261101004|1100000245': 12000 }; S.qtyDate = '17-Dec'; }) : api('batches', {}).then(r => {
    S.batches = r.rows || []; S.batchQty = r.qty || {}; S.batchBin = r.qtyBin || {}; S.qtyDate = r.qtyDate || ''; S.descOf = r.descs || {}; S.uomOf = {};
    S.batches.forEach(x => { if (x[2]) S.uomOf[String(x[1]).trim().toUpperCase()] = String(x[2]).toUpperCase(); });
  }, e => { S.batchP = null; S.batchErr = (e && e.message) || 'error'; toast(T('មិនអាចទាញបញ្ជីបាច់បាន៖ ', 'Batch list not loaded: ') + S.batchErr); }));
  const binQty = (mat, bt) => { const q = S.batchBin && S.bin && S.batchBin[(String(bt || '').trim() + '|' + String(mat || '').trim().replace(/^0+(?=\d)/, '') + '|' + String(S.bin.bin || '')).toUpperCase()]; return q == null || !isFinite(q) ? null : Number(q); };
  const mbQty = (mat, bt) => { const q = S.batchQty && S.batchQty[(String(bt || '').trim() + '|' + String(mat || '').trim().replace(/^0+(?=\d)/, '')).toUpperCase()]; return q == null || !isFinite(q) ? null : Number(q); };
  const sameLot = (l, mat, bt) => String(l.material).trim().replace(/^0+(?=\d)/, '').toUpperCase() === String(mat).trim().replace(/^0+(?=\d)/, '').toUpperCase() && String(l.batch || '').trim().toUpperCase() === String(bt || '').trim().toUpperCase();
  // SAP 8-digit references starting with 81 are 0081… in MB51 (Kim, 7 Dec): add the 00 by itself.
  const refFix = v => { const t = String(v == null ? '' : v).trim(); return /^81\d{6}$/.test(t) ? '00' + t : t; };
  const FIRST_IN = 'First Time Stock In';   // Kim, 17 Dec: reference for the first stock in of a line (no GR / PO)
  // Kim, 25 Dec 2026: 1800… and 110… (SAP Order) too. First Time Stock In is always allowed.
  const refOk = v => /^(0081\d{6}|501\d{7}|510\d{7}|1800\d{6}|110\d{7,9})$/.test(refFix(v)) || String(v || '').trim().toUpperCase() === FIRST_IN.toUpperCase();
  const newId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'r' + Date.now() + '-' + Math.random().toString(36).slice(2, 10));
  // Kim, 2 Jan 2027: a move to PSA is a stock out, so it reads "Issue to PSA", not "Transfer out". The ledger type stays.
  const isPsa = r => /^PSA · /.test(r.remark || ''), rowType = r => (r.type === 'TRANSFER OUT' && isPsa(r) ? 'PSA OUT' : r.type);
  // "No need PSA received" (Kim, 2 Jan 2027): lists of movements leave out the line into the PSA bin (and its reversal).
  const listRows = rows => { const gone = new Set(rows.filter(r => r.type === 'TRANSFER IN' && isPsa(r)).map(r => r.id)); return rows.filter(r => !gone.has(r.id) && !gone.has(r.reverses)); };
  const typeLabel = t => ({ 'PSA OUT': T('បញ្ចេញទៅ PSA', 'Issue to PSA'), IN: T('ចូលស្តុក', 'Stock IN'), OUT: T('ចេញស្តុក', 'Stock OUT'), TRANSFER: T('ផ្ទេរ', 'Transfer'),
    'TRANSFER OUT': T('ផ្ទេរចេញ', 'Transfer out'), 'TRANSFER IN': T('ផ្ទេរចូល', 'Transfer in'), ADJUST: T('កែតម្រូវ', 'Adjustment'), REVERSAL: T('បញ្ច្រាស', 'Reversal') }[t] || t);
  const sameLine = (a, b) => [a.material, a.batch, a.sloc].join('|').toUpperCase() === [b.material, b.batch, b.sloc].join('|').toUpperCase();
  // A line's history: rows written before the SLoc column was filled have no SLoc (Kim, 26 Dec 2026).
  const sameHist = (r, l) => sameLine(Object.assign({}, r, { sloc: '' }), Object.assign({}, l, { sloc: '' })) && (!r.sloc || !l.sloc || String(r.sloc) === String(l.sloc));
  const round3 = n => Math.round(n * 1000) / 1000;
  // Keypad like a calculator (Kim, 20 Nov): + − × ÷ with normal order (× ÷ before + −).
  // The box keeps the result; the display shows "170 × 25 = 4,250".
  const OPS = '+−×÷', isOp = c => OPS.indexOf(c) >= 0;
  const PAD_KEYS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '.', '0', '⌫', '+', 'C', '='];
  const padHtml = () => PAD_KEYS.map(k => `<button type="button" data-k="${k}"${k === '=' ? ' class="eq"' : isOp(k) ? ' class="op"' : ''}>${k}</button>`).join('');
  // Kim, 1 Dec (mockup A): no keypad on the screen; 🧮 or the box opens the calculator pop-up (openCalc).
  const padEval = e => {
    const tk = String(e || '').split(/([+−×÷])/).filter(x => x !== '');
    while (tk.length && (isOp(tk[tk.length - 1]) || tk[tk.length - 1] === '.')) tk.pop();
    if (!tk.length) return '';
    const terms = [], sg = [1]; let cur = Number(tk[0]);
    for (let i = 1; i < tk.length; i += 2) {
      const op = tk[i], n = Number(tk[i + 1]);
      if (op === '×') cur *= n; else if (op === '÷') cur = n ? cur / n : NaN;
      else { terms.push(cur); sg.push(op === '−' ? -1 : 1); cur = n; }
    }
    terms.push(cur);
    const r = terms.reduce((a, t, i) => a + sg[i] * t, 0);
    return isFinite(r) ? String(round3(r)) : '';
  };
  const padPress = (e, key, dot) => {
    e = String(e || ''); const last = e.split(/[+−×÷]/).pop(), end = e.slice(-1);
    if (key === '⌫') return e.slice(0, -1);
    if (key === 'C') return '';
    if (key === '=') return padEval(e);
    if (isOp(key)) return !e || end === '.' ? e : isOp(end) ? e.slice(0, -1) + key : e + key;
    if (key === '.') return !dot || last.indexOf('.') >= 0 ? e : e + (last ? '.' : '0.');
    if (last.replace('.', '').length >= 9) return e;
    return last === '0' ? e.slice(0, -1) + key : e + key;
  };
  const padShow = (e, v) => (/[+−×÷]/.test(String(e || '')) ? `${String(e).replace(/([+−×÷])/g, ' $1 ')} = ${fmtQty(v)}` : (v || '0'));
  // Typing history like SAP (Kim, 20 Nov): tap the box (or type a space) to see the values used before on this phone.
  const histGet = k => { try { return JSON.parse(localStorage.getItem('sc_hist_' + k) || '[]'); } catch (e) { return []; } };
  const histAdd = (k, v) => { v = String(v || '').trim(); if (!v) return; const a = [v].concat(histGet(k).filter(x => x !== v)).slice(0, 20); try { localStorage.setItem('sc_hist_' + k, JSON.stringify(a)); } catch (e) { /* private mode */ } };
  function histBox(input, k, onPick) {
    if (!input) return;
    const box = document.createElement('div'); box.className = 'sug hist'; box.hidden = true;
    (input.closest('.row') || input).insertAdjacentElement('afterend', box);
    const show = () => {
      const q = input.value.trim().toUpperCase();
      const list = histGet(k).filter(v => !q || (v.toUpperCase().indexOf(q) >= 0 && v.toUpperCase() !== q)).slice(0, 10);
      box.innerHTML = list.map(v => `<button type="button" data-v="${esc(v)}"><span>🕘</span><b>${esc(v)}</b></button>`).join('');
      box.hidden = !list.length;
      box.querySelectorAll('[data-v]').forEach(bn => { bn.onpointerdown = e => e.preventDefault(); bn.onclick = () => { input.value = bn.dataset.v; box.hidden = true; onPick(); }; });
    };
    input.addEventListener('focus', show); input.addEventListener('input', show);
    input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 200));
  }
  // Header stays frozen under the app bar (Kim, 20 Nov).
  const setBarH = () => { const h = document.querySelector('header.bar'); if (h) document.documentElement.style.setProperty('--barh', h.offsetHeight + 'px'); };
  window.addEventListener('resize', setBarH); setTimeout(setBarH, 0);
  // Same rules as rules.gs moveOk / transferOk; the server checks again before posting.
  const moveBad = (type, qty, balance, uom) => {
    const q = Number(qty);
    if (qty === '' || !isFinite(q) || !(q > 0)) return T('ចំនួនត្រូវធំជាង 0', 'Quantity must be above 0');
    if (!isKg(uom) && Math.floor(q) !== q) return T('ចំនួនត្រូវជាលេខគត់', 'Quantity must be a whole number');
    if (type !== 'IN' && q > Number(balance)) return T('ចំនួនច្រើនជាងស្តុកក្នុងទីតាំង', 'More than the stock in this bin');
    return '';
  };

  // Camera scan in a sheet over the screen (product barcode, destination bin). The code can always be typed instead.
  function scanSheet(title, onText, demoText) {
    stopScan();
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet"><div class="sheet-top"><b>${esc(title)}</b><button type="button" class="icon-btn dark" data-close aria-label="Close">✕</button></div>
      <div class="qr-view"><video playsinline muted></video><div class="qr-frame"></div></div><p class="muted center" data-msg>${T('ដាក់កូដក្នុងប្រអប់', 'Hold the code inside the square')}</p></div>`;
    let on = true, stream = null, timer = 0;
    const close = () => { on = false; clearTimeout(timer); if (stream) stream.getTracks().forEach(x => x.stop()); bg.remove(); };
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-close]')) close(); };
    document.body.appendChild(bg);
    if (DEMO) { timer = setTimeout(() => { scanBeep(); close(); onText(demoText || ''); }, 1000); return; }
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (!on) { stream.getTracks().forEach(x => x.stop()); return; }
        const video = bg.querySelector('video');
        video.srcObject = stream; await video.play();
        const ok2 = twice();
        const tick = async () => {
          if (!on) return;
          const text = ok2(await decodeQr(video).catch(() => ''));
          if (text) { scanBeep(); close(); onText(text.trim()); } else timer = setTimeout(tick, 60);
        };
        tick();
      } catch (e) { bg.querySelector('.qr-view').hidden = true; bg.querySelector('[data-msg]').textContent = T('មិនអាចបើកកាមេរ៉ាបានទេ។ សូមវាយកូដ។', 'Cannot open the camera. Please type the code.'); }
    })();
  }

  // Fix a wrong movement (Kim, 27 Nov, question 2). Undo for 5 minutes after a save; later from ⋮ on the stock card.
  // The server adds a REVERSAL row (the old row is kept) and puts the balance back.
  const UNDO_MS = 5 * 60000;
  const undoLeft = () => (S.lastMove ? UNDO_MS - (Date.now() - S.lastMove.at) : 0);
  function undoBar() {
    const left = undoLeft();
    if (left <= 0) return '';
    if (S.lastMove.bin && S.bin && String(S.lastMove.bin).toUpperCase() !== String(S.bin.bin).toUpperCase()) return '';   // that save was in another bin
    return `<div class="undobar"><span>✓ ${esc(S.lastMove.text)}</span><button type="button" id="undoBtn">↶ ${T('ធ្វើអោយដូចដើម', 'Undo')} ${Math.floor(left / 60000)}:${('0' + Math.floor(left / 1000) % 60).slice(-2)}</button></div>`;
  }
  function undoWire() {
    const b = $('#undoBtn'); if (!b) return;
    b.onclick = async () => {
      b.disabled = true;
      const out = await doReverse(S.lastMove.id, { undo: true });
      if (out) { toast(T('បានធ្វើអោយដូចដើម', 'Undone')); S.view = S.bin ? 'bin' : 'home'; S.result = null; route(); } else b.disabled = false;
    };
  }
  async function doReverse(id, o) {
    const pl = { requestId: newId(), id: id, undo: !!o.undo, reason: o.reason || '' };
    let out;
    try { out = DEMO ? demoReverse(pl) : await api('reverse', pl); }
    catch (e) { if (e.code === 'AUTH') { S.signedOut = true; route(); return null; } toast(e.code === 'NET' ? T('គ្មានអ៊ីនធឺណិត', 'No internet. Try again when online.') : e.message); return null; }
    (out.balances || []).forEach(x => {
      [S.stock || [], S.bin && S.bin.bin.toUpperCase() === String(x.bin).toUpperCase() ? S.bin.lines || [] : []].forEach(L => {
        const l = L.find(y => (!y.bin || String(y.bin).toUpperCase() === String(x.bin).toUpperCase()) && sameLine(y, x)); if (l) l.book = x.balance; });
    });
    if (S.lastMove && (S.lastMove.id === id || (out.reversed || []).indexOf(S.lastMove.id) >= 0)) S.lastMove = null;
    refreshQuiet();
    return out;
  }
  function demoReverse(pl) {
    if (DEMO_LEDGER.some(r => r.requestId === pl.requestId)) return { duplicate: true };
    const i = DEMO_LEDGER.findIndex(r => r.id === pl.id);
    if (i < 0) throw new Error(T('រកមិនឃើញចលនានេះ', 'This movement is not in the Stock Ledger.'));
    const r0 = DEMO_LEDGER[i], rows = [r0];
    if (/^TRANSFER/.test(r0.type)) { const j = r0.type === 'TRANSFER OUT' ? i + 1 : i - 1; if (DEMO_LEDGER[j] && /^TRANSFER/.test(DEMO_LEDGER[j].type)) rows.push(DEMO_LEDGER[j]); }
    if (!/^(IN|OUT|TRANSFER IN|TRANSFER OUT)$/.test(r0.type)) throw new Error(T('អាចកែបានតែ ចូល ចេញ និងផ្ទេរ', 'Only Stock IN, OUT and Transfer can be reversed.'));
    if (DEMO_LEDGER.some(r => rows.some(x => r.reverses === x.id))) throw new Error(T('ចលនានេះបានកែរួចហើយ', 'This movement was already reversed.'));
    const plan = rows.map(r => { const s = demoLine(r.bin, r), delta = round3((Number(r.qtyOut) || 0) - (Number(r.qtyIn) || 0)), bal = round3((s ? s.book : 0) + delta);
      if (!s || bal < 0) throw new Error(T('ស្តុកមិនគ្រប់ដើម្បីកែ', 'Not enough stock to reverse this (it was already moved out).')); return { r: r, s: s, delta: delta, bal: bal }; });
    let id = '';
    plan.forEach(x => { x.s.book = x.bal; id = demoLog('REVERSAL', x.r.bin, x.s, x.delta > 0 ? x.delta : 0, x.delta < 0 ? -x.delta : 0, x.bal, { requestId: pl.requestId, reference: x.r.reference, remark: '↶ ' + x.r.id + ' · ' + (pl.reason || 'Undo') }, x.r.otherBin, 'REV');
      DEMO_LEDGER[DEMO_LEDGER.length - 1].reverses = x.r.id; });
    S.bins = demoBinList();
    return { id: id, reversed: rows.map(r => r.id), balances: plan.map(x => ({ bin: x.r.bin, material: x.s.material, batch: x.s.batch, sloc: x.s.sloc, balance: x.bal })) };
  }
  // Possible duplicate (same bin, material, batch, type, qty and reference within 10 minutes on this phone).
  const recentGet = () => { try { return JSON.parse(localStorage.getItem('sc_recent_moves') || '[]').filter(x => Date.now() - x.t < 600000); } catch (e) { return []; } };
  const recentAdd = x => { try { localStorage.setItem('sc_recent_moves', JSON.stringify(recentGet().concat([Object.assign({ t: Date.now() }, x)]).slice(-30))); } catch (e) { /* private mode */ } };
  const sigOf = x => [x.bin, x.material, x.batch, x.type, x.qty, x.reference || ''].join('|').toUpperCase();
  function lineMenu(btn, i) {
    const old = document.querySelector('.lmenu'); if (old) { old.remove(); if (old.dataset.i === String(i)) return; }
    const m = document.createElement('div');
    m.className = 'lmenu'; m.dataset.i = String(i);
    m.innerHTML = `<button type="button" data-a="card">📄 ${T('កាតស្តុក', 'Stock card')}</button><button type="button" data-a="edit">✏️ ${T('កែបន្ទាត់', 'Edit line')}</button><button type="button" data-a="del" class="red">🗑 ${T('លុបបន្ទាត់', 'Delete line')}</button>`;
    btn.parentNode.appendChild(m);
    m.onclick = e => { const a = e.target.closest('[data-a]'); if (!a) return; m.remove(); if (a.dataset.a === 'card') openCard(i); else openEdit(i, a.dataset.a === 'del'); };
    setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', off); } }), 0);
  }
  function openEdit(i, del) { S.edit = { line: i, del: !!del, requestId: newId(), confirm: false }; S.view = 'edit'; route(); }
  // Admin fix of one line: batch, SLOC, correct balance, or delete. A reason is always required.
  function editScreen() {
    const b = S.bin, e = S.edit, l = (b.lines || [])[e.line];
    if (!l) { S.view = 'bin'; return route(); }
    view(`
      <section class="card hero"><div class="bin">${esc(b.bin)}</div><div class="muted">${e.del ? '🗑 ' + T('លុបបន្ទាត់', 'Delete line') : '✏️ ' + T('កែបន្ទាត់', 'Edit line')}</div></section>
      <section class="card form">
        <label>${T('សម្ភារៈ', 'Material')}</label><input type="text" value="${esc(l.material + ' · ' + l.desc)}" disabled>
        <div class="fields"><div><label for="eBatch">Batch</label><input id="eBatch" type="text" autocapitalize="characters" autocomplete="off" value="${esc(l.batch)}" ${e.del ? 'disabled' : ''}></div>
          <div><label for="eSloc">SLOC</label><input id="eSloc" type="text" autocomplete="off" value="${esc(l.sloc)}" ${e.del ? 'disabled' : ''}></div></div>
        <div class="fields"><div><label>${T('សមតុល្យឥឡូវ', 'Balance now')}</label><input type="text" value="${fmtQty(l.book)} ${esc(l.uom)}" disabled></div>
          <div><label for="eBal">${T('សមតុល្យត្រឹមត្រូវ', 'Correct balance')} (${esc(l.uom)})</label><input id="eBal" type="number" inputmode="decimal" min="0" step="any" value="${e.del ? 0 : l.book}" ${e.del ? 'disabled' : ''}></div></div>
        <label for="eWhy">${T('មូលហេតុ (ចាំបាច់)', 'Reason (required)')}</label><input id="eWhy" type="text" maxlength="200" autocomplete="off" class="need">
        <p class="note">${T('ការកែសមតុល្យ ត្រូវបានរក្សាទុកជាជួរ ADJUST ក្នុង Stock Ledger (ជួរចាស់មិនត្រូវកែ) ជាមួយឈ្មោះ និងមូលហេតុរបស់អ្នក។', 'A balance change is saved as an ADJUST row in the Stock Ledger (old rows are never changed), with your name and reason.')}</p>
        <div class="live" id="eMsg"></div>
      </section>
      ${e.del ? `<button type="button" class="btn big bad" id="eDel">🗑 ${T('លុបបន្ទាត់ (សមតុល្យ → 0)', 'Delete line (balance → 0)')}</button>`
        : `<button type="button" class="btn big blue" id="eSave">${T('រក្សាទុក', 'Save')}</button>
           <button type="button" class="btn ghost big red-text" id="eToDel">🗑 ${T('លុបបន្ទាត់', 'Delete line')}</button>`}
      <button type="button" class="btn ghost big" id="back">${T('បោះបង់', 'Cancel')}</button>`);
    const go = $('#eSave') || $('#eDel');
    const check = () => {
      const why = $('#eWhy').value.trim(), bal = $('#eBal').value, q = Number(bal);
      $('#eWhy').classList.toggle('need', !why);
      let bad = !why ? T('សូមបញ្ចូលមូលហេតុ', 'Enter the reason') : bal === '' || !isFinite(q) || q < 0 ? T('សមតុល្យត្រូវ 0 ឬច្រើនជាងនេះ', 'Balance must be 0 or more')
        : !isKg(l.uom) && Math.floor(q) !== q ? T('សមតុល្យត្រូវជាលេខគត់', 'Balance must be a whole number') : '';
      if (!bad && !e.del && q === Number(l.book) && $('#eBatch').value.trim() === l.batch && $('#eSloc').value.trim() === l.sloc) bad = T('មិនមានការផ្លាស់ប្តូរ', 'Nothing changed');
      $('#eMsg').innerHTML = bad ? `<span class="need-text">${esc(bad)}</span>` : e.del ? T('ចុចម្តងទៀតដើម្បីបញ្ជាក់ការលុប', 'Tap Delete, then tap again to confirm') : `${T('សមតុល្យថ្មី', 'New balance')}: <b>${fmtQty(q)} ${esc(l.uom)}</b>`;
      go.disabled = !!bad;
    };
    document.querySelectorAll('.form input').forEach(el => { el.oninput = check; });
    $('#back').onclick = () => { S.view = 'bin'; route(); };
    if ($('#eToDel')) $('#eToDel').onclick = () => openEdit(e.line, true);
    go.onclick = async () => {
      if (e.del && !e.confirm) { e.confirm = true; go.textContent = '⚠️ ' + T('ចុចម្តងទៀត ដើម្បីលុប', 'Tap again to delete'); return; }
      const pl = { requestId: e.requestId, bin: b.bin, material: l.material, batch: l.batch, sloc: l.sloc, reason: $('#eWhy').value.trim() };
      if (e.del) pl.delete = true; else { pl.balance = Number($('#eBal').value); pl.newBatch = $('#eBatch').value.trim(); pl.newSloc = $('#eSloc').value.trim(); }
      go.disabled = true; go.textContent = T('កំពុងរក្សាទុក…', 'Saving…');
      let out;
      try { out = DEMO ? demoEdit(pl, l) : await api('editLine', pl); }
      catch (er) { if (er.code === 'AUTH') { S.signedOut = true; return route(); } toast(er.message); e.confirm = false; return route(); }
      // Phone copy in step, then a quiet refresh from the server.
      const idx = (S.stock || []).findIndex(x => String(x.bin).toUpperCase() === b.bin.toUpperCase() && sameLine(x, l));
      if (out.deleted) { b.lines.splice(e.line, 1); if (idx >= 0 && !DEMO) S.stock.splice(idx, 1); }
      else { Object.assign(l, { batch: out.batch, sloc: out.sloc, book: out.balance }); if (idx >= 0 && !DEMO) Object.assign(S.stock[idx], { batch: out.batch, sloc: out.sloc, book: out.balance }); }
      refreshQuiet();
      toast(out.deleted ? T('បានលុបបន្ទាត់', 'Line deleted') : T('បានរក្សាទុក', 'Saved'));
      S.view = 'bin'; route();
    };
    check();
  }
  function demoEdit(pl, l) {
    const s = demoLine(pl.bin, l);
    const bal = pl.delete ? 0 : pl.balance, diff = round3(bal - (s ? s.book : 0));
    const n = Object.assign({}, s, pl.delete ? {} : { batch: pl.newBatch, sloc: pl.newSloc });
    const id = demoLog('ADJUST', pl.bin, n, diff > 0 ? diff : 0, diff < 0 ? -diff : 0, bal, { reference: '', remark: pl.reason, requestId: pl.requestId }, '', 'ADJ');
    if (s) { if (pl.delete) DEMO_STOCK.splice(DEMO_STOCK.indexOf(s), 1); else Object.assign(s, { batch: n.batch, sloc: n.sloc, book: bal }); }
    S.bins = demoBinList();
    return { id: id, balance: bal, deleted: !!pl.delete, batch: n.batch, sloc: n.sloc };
  }

  // Small QR of the bin code on the stock card (Kim, 28 Nov); tap it to make it big for scanning.
  function binQr(bin) {
    if (!window.qrcode || !bin) return '';
    try { const q = window.qrcode(0, 'M'); q.addData(String(bin)); q.make();
      return `<button type="button" class="cqr" aria-label="QR ${esc(bin)}" title="${esc(bin)}">${q.createSvgTag({ cellSize: 4, margin: 1, scalable: true })}</button>`; }
    catch (e) { return ''; }
  }

  // The latest count of a line as the stock list keeps it (shown at once, and until the server sends every count).
  function lastCount(l) {
    if (!l || !l.countDate || l.counted === '' || l.counted == null) return [];
    const d = String(l.countDate), qty = Number(l.counted);
    return [{ date: d.slice(0, 10), time: d.slice(11, 16), by: l.countedBy || '', qty: qty, book: l.diff === '' || l.diff == null ? '' : round3(qty - Number(l.diff)), uom: l.uom }];
  }

  // Stock card of one line: header, balance and every movement (newest first).
  async function openCard(i) {
    const l = S.bin.lines[i];
    const kept = DEMO ? null : binHist(S.bin.bin);
    S.lineIdx = i; S.cardUom = ''; S.card = { line: l, rows: kept ? kept.filter(r => sameHist(r, l)) : null, counts: lastCount(l), error: '' }; S.view = 'card'; route();
    try {
      const c = DEMO ? { line: l, rows: DEMO_LEDGER.filter(r => r.bin === S.bin.bin && sameLine(r, l)).slice().reverse() }
        : await Promise.all([api('card', { bin: S.bin.bin, material: l.material, batch: l.batch, sloc: l.sloc }), api('binCards', { bin: S.bin.bin })])
          .then(x => ({ line: x[0].line, counts: x[0].counts, rows: (x[1].rows || []).filter(r => sameHist(r, l)) }));
      l.book = c.line.book;
      if (S.card.line !== l) return;   // another card was opened meanwhile
      S.card = { line: l, rows: c.rows, counts: c.counts || lastCount(c.line), error: '' };
      if (!DEMO) { const all = (binHist(S.bin.bin) || []).filter(r => !sameHist(r, l)).concat(c.rows); all.sort((a, b) => (b.date + b.time + b.id).localeCompare(a.date + a.time + a.id)); saveBinHist(S.bin.bin, all); }
    } catch (e) { if (e.code === 'AUTH') S.signedOut = true; if (S.card.line !== l) return; if (!S.card.rows) S.card.rows = []; S.card.error = kept ? '' : e.message; }
    // Kim, 30 Nov ("cannot click to edit"): the background refresh redrew the card and closed an open ⋮ fix box.
    if (S.view === 'card' && !document.querySelector('.fixbox')) route();
  }
  function cardScreen() {
    const b = S.bin, c = S.card, l = c.line;
    // UoM filter (Kim, 14 Nov): show the card in the line's own unit (default), or converted with the Product Master factors.
    const kgPc = Number(l.kgPerPc) || 0, ppb = Number(l.pcsPerBundle) || 1;
    const units = [[l.uom, 1, l.uom]];
    if (isKg(l.uom)) { if (kgPc) { units.push(['PCS', 1 / kgPc, T('រាយ', 'Pcs')]); if (ppb > 1) units.push(['BD', 1 / (kgPc * ppb), T('បាច់', 'Bundle')]); } }
    else { if (ppb > 1) units.push(['BD', 1 / ppb, T('បាច់', 'Bundle')]); if (kgPc) units.push(['KG', kgPc, 'KG']); }
    const u = units.find(x => x[0] === S.cardUom) || units[0], cv = v => round3((Number(v) || 0) * u[1]);
    const uomSel = units.length > 1 ? `<select id="cUom">${units.map(x => `<option value="${esc(x[0])}" ${x[0] === u[0] ? 'selected' : ''}>${esc(x[2])}</option>`).join('')}</select>` : '';
    // Timeline list (Kim picked mockup 1, 14 Nov): one row per movement, no sideways scrolling.
    const icon = t => (t === 'OUT' ? ['i-out', '⬆'] : t === 'TRANSFER OUT' || t === 'TRANSFER IN' ? ['i-tr', '⇄'] : t === 'ADJUST' ? ['i-tr', '✎'] : t === 'REVERSAL' ? ['i-tr', '↶'] : ['i-in', '⬇']);
    const revd = new Set((c.rows || []).map(r => r.reverses).filter(Boolean)), boss = DEMO || !!(S.user && (S.user.admin || S.user.supervisor));
    const fixable = r => /^(IN|OUT|TRANSFER IN|TRANSFER OUT)$/.test(r.type) && !revd.has(r.id) && (boss || r.date === dAgo(0));
    const moves = (c.rows || []).map((r, ri) => { const ic = icon(r.type), out = Number(r.qtyOut) || 0; return { at: (r.date || '') + ' ' + (r.time || ''), html: `<div class="lrow${revd.has(r.id) ? ' rev' : ''}">
      <div class="ic ${ic[0]}" aria-hidden="true">${ic[1]}</div>
      <div class="lmid"><b>${esc(typeLabel(rowType(r)))}</b>
        <div>${esc(r.reference || r.id || '')}${r.otherBin ? ` ${r.type === 'TRANSFER IN' ? '←' : '→'} ${esc(r.otherBin)}` : ''}${r.user ? ' · ' + esc(String(r.user).split('@')[0]) : ''}</div>
        <div>${esc((r.date || '').slice(5))} ${esc(r.time || '')}${revd.has(r.id) ? ` <span class="revtag">↶ ${T('បានបញ្ច្រាស', 'reversed')}</span>` : ''}</div></div>
      <div class="lqty"><b class="${out ? 'out' : 'in'}">${out ? '-' + fmtQty(cv(out)) : '+' + fmtQty(cv(r.qtyIn))}</b>
        <div>${T('នៅសល់', 'left')} ${fmtQty(cv(r.balance))}</div></div>${fixable(r) ? `<button type="button" class="lfix" data-fix="${ri}" aria-label="${T('កែ', 'Fix')}">⋮</button>` : ''}</div>` }; });
    // Kim, 27 Dec 2026: "stock count history should be displayed here too". Counts sit in the same timeline by date and time.
    const counts = (c.counts || []).map(n => { const has = n.qty !== '' && n.qty != null, df = has && n.book !== '' && n.book != null ? round3(n.qty - n.book) : null;
      return { at: (n.date || '') + ' ' + (n.time || ''), html: `<div class="lrow">
      <div class="ic i-tr" aria-hidden="true">📋</div>
      <div class="lmid"><b>${T('រាប់ស្តុក', 'Stock count')}</b><div>${esc(n.by || '')}</div><div>${esc(String(n.date || '').slice(5))} ${esc(n.time || '')}</div></div>
      <div class="lqty"><b>${has ? fmtQty(cv(n.qty)) : esc(n.text || '')}</b><div>${df == null ? '' : df === 0 ? T('ត្រូវ', 'match') : T('ខុស', 'diff') + ' ' + (df > 0 ? '+' : '') + fmtQty(cv(df))}</div></div></div>` }; });
    const rows = moves.concat(counts).sort((a, b) => b.at.localeCompare(a.at)).map(x => x.html).join('');
    view(`
      <section class="card hero chero">${binQr(b.bin)}
        <div class="muted">${esc(b.bin)} · ${esc(b.warehouse || '')}</div>
        <div class="cdesc">${esc(l.desc)}</div>
        <div class="ccode">${esc(l.material)} <span class="muted">Batch: ${esc(l.batch)} · SLOC ${esc(l.sloc)}</span></div>
        <div class="kv"><div><span class="muted">${T('សមតុល្យបច្ចុប្បន្ន', 'Current balance')}</span><b>${fmtQty(cv(l.book))} ${esc(u[2])}</b></div>
          <div><span class="muted">${T('ចលនាចុងក្រោយ', 'Last movement')}</span><b style="font-size:15px">${c.rows && c.rows[0] ? esc(c.rows[0].date + ' ' + c.rows[0].time) : '—'}</b></div></div>
      </section>
      <div class="quad">
        <button type="button" class="btn ok" data-move="IN">${typeLabel('IN')}</button>
        <button type="button" class="btn warn" data-move="OUT">${typeLabel('OUT')}</button>
        <button type="button" class="btn blue" data-move="TRANSFER">${typeLabel('TRANSFER')}</button>
      </div>
      <div class="hrow"><h2>${T('ប្រវត្តិចលនា', 'Stock card history')}</h2>${uomSel}</div>
      ${c.error ? `<div class="card err"><p class="muted">${esc(c.error)}</p></div>` : ''}
      ${c.rows == null ? '<div class="loading"><div class="skel"></div></div>'
        : rows ? `<section class="card tl">${rows}</section>`
        : `<p class="muted">${T('មិនទាន់មានចលនា។', 'No movements yet.')}</p>`}
      <button type="button" class="btn ghost big" id="back">${T('ត្រឡប់', 'Back')}</button>`);
    document.querySelectorAll('[data-move]').forEach(el => { el.onclick = () => openMove(el.dataset.move, S.lineIdx); });
    document.querySelectorAll('[data-fix]').forEach(el => { el.onclick = () => fixBox(el, c.rows[Number(el.dataset.fix)]); });
    const us = $('#cUom'); if (us) us.onchange = () => { S.cardUom = us.value; route(); };
    const qr = $('.cqr'); if (qr) qr.onclick = () => qr.classList.toggle('big');
    $('#back').onclick = () => { S.view = 'bin'; route(); };
  }

  // ⋮ on a movement: change qty, wrong bin, wrong material / batch, or reverse. Each one reverses first (reason required),
  // then opens the form again with the reference filled in, so the right movement is one tap away.
  function fixBox(btn, r) {
    const old = document.querySelector('.fixbox'); if (old) { const same = old.dataset.id === r.id; old.parentNode.removeChild(old); if (same) return; }
    const box = document.createElement('div');
    box.className = 'fixbox'; box.dataset.id = r.id;
    const tr = /^TRANSFER/.test(r.type);
    box.innerHTML = `<b>${T('កែចលនានេះ', 'Fix this movement')}</b> <span class="muted">${esc(r.id)}</span>
      <input type="text" id="fixWhy" class="need" maxlength="150" placeholder="${T('មូលហេតុ (ត្រូវការ)', 'Reason (required)')}">
      <div class="fixacts">${tr ? '' : `<button type="button" class="btn ghost" data-fa="qty">✏️ ${T('ប្តូរចំនួន', 'Change qty')}</button><button type="button" class="btn ghost" data-fa="bin">🔁 ${T('ទីតាំងខុស', 'Wrong bin, move it')}</button><button type="button" class="btn ghost" data-fa="mat">📦 ${T('សម្ភារៈ ឬ Batch ខុស', 'Wrong material or batch')}</button>`}
      <button type="button" class="btn ghost red" data-fa="rev">↶ ${T('បញ្ច្រាស (លុបចោល)', 'Reverse (cancel it)')}</button></div>`;
    btn.closest('.lrow').insertAdjacentElement('afterend', box);
    const why = box.querySelector('#fixWhy');
    why.oninput = () => why.classList.toggle('need', !why.value.trim());
    box.querySelectorAll('[data-fa]').forEach(b => { b.onclick = async () => {
      const reason = why.value.trim();
      if (!reason) { why.focus(); why.placeholder = T('សូមវាយមូលហេតុជាមុនសិន', 'Type the reason first'); why.classList.remove('shake'); void why.offsetWidth; why.classList.add('shake'); return; }
      const a = b.dataset.fa, label = { qty: 'Change qty', bin: 'Wrong bin', mat: 'Wrong material/batch', rev: 'Reverse' }[a];
      box.querySelectorAll('button').forEach(x => { x.disabled = true; });
      const out = await doReverse(r.id, { reason: label + ': ' + reason });
      if (!out) { box.querySelectorAll('button').forEach(x => { x.disabled = false; }); return; }
      toast(T('បានបញ្ច្រាស', 'Reversed') + ' ' + r.id);
      const type = r.type === 'IN' ? 'IN' : 'OUT';
      if (a === 'qty') { openMove(type, S.lineIdx); S.move.pre = { ref: r.reference || '' }; route(); }
      else if (a === 'mat') { openMove(type, -1); S.move.pre = { ref: r.reference || '' }; route(); }
      else if (a === 'bin') { toast(T('ស្កេនទីតាំងត្រឹមត្រូវ ហើយធ្វើម្តងទៀត', 'Now scan the right bin and do it again.')); S.view = 'home'; S.bin = null; route(); }
      else openCard(S.lineIdx);
    }; });
  }
  // In / Out / Transfer form. One request id per opened form, so a double tap or a re-send is never posted twice.
  function openMove(type, lineIdx) {
    S.move = { type: type, requestId: newId(), from: S.view, line: lineIdx == null ? ((S.bin.lines || []).length === 1 ? 0 : -1) : lineIdx };
    S.view = 'move'; route();
  }
  // Product Master list for the IN material picker: the server's list plus any material already in stock.
  function products() {
    const out = {}, list = [];
    (S.products || []).forEach(p => { const k = String(p.material).toUpperCase(); if (!out[k]) { out[k] = Object.assign({}, p); list.push(out[k]); } });
    (S.stock || []).forEach(l => {
      const k = String(l.material).toUpperCase(), p = out[k];
      if (!p) { out[k] = { material: l.material, desc: l.desc, uom: l.uom, ppb: l.pcsPerBundle, kg: l.kgPerPc || 0 }; list.push(out[k]); }
      else if (!p.uom) p.uom = l.uom;
    });
    // Kim, 21 Dec 2026: a batch must always find its material, with or without the Product Master. Missing description: from MB52 / EWM; missing material: added from the batch list.
    const nz = v => String(v == null ? '' : v).trim().replace(/^0+(?=\d)/, '').toUpperCase();
    if (S.descOf) { list.forEach(p => { if (!p.desc) p.desc = S.descOf[nz(p.material)] || ''; });
      const have = {}; list.forEach(p => { have[nz(p.material)] = 1; });
      (S.batches || []).forEach(x => { const k = nz(x[1]); if (k && !have[k]) { have[k] = 1; list.push({ material: String(x[1]).trim().replace(/^0+(?=\d)/, ''), desc: S.descOf[k] || '', uom: '', ppb: 0, kg: 0 }); } }); }
    if (S.uomOf) list.forEach(p => { if (!p.uom) p.uom = S.uomOf[String(p.material).toUpperCase()] || ''; });   // no UoM in the master: MB52 base unit (Kim, 17 Dec)
    return list;
  }
  // Total in the SAP unit (Kim, 19 Nov): bundles x pcs per bundle + loose pcs, turned into kg when SAP books the line in kg.
  // Total in the SAP unit (Kim, 19 Nov): Bundle | Kg | Pcs like the count screen. Pieces = bundles x pcs per bundle + pcs;
  // a KG line adds the pieces as kg (x Kg/PC), a PC line adds the kg as pieces (÷ Kg/PC). A box that cannot be
  // converted (no Kg/PC in the Product Master) is greyed.
  // "100 bd + 20 pcs" from a quantity in the line's unit (KG lines go through Kg per pc).
  function bdTxt(qty, u) {
    if (!u || !(Number(u.ppb) > 1) || qty === '' || qty == null) return '';
    const pcs = isKg(u.uom) ? (u.kg ? Number(qty) / u.kg : null) : Number(qty);
    if (pcs == null || !isFinite(pcs)) return '';
    const bd = Math.floor(pcs / u.ppb), rem = Math.round(pcs - bd * u.ppb);
    return `${fmtQty(bd)} ${T('បាច់', 'bd')}${rem ? ` + ${fmtQty(rem)} ${T('រាយ', 'pcs')}` : ''}`;
  }
  // Short bundles (Kim, 27 Nov, question 1): a bundle with fewer pcs than the Product Master default is counted with its real pcs.
  const shortTxt = (L, ppb) => (L && L.length ? `${T('បាច់ខ្វះ', 'Short bundle')}: ${L.map(v => v + '/' + ppb).join(', ')} pcs` : '');
  function moveQty(u) {
    const bd = $('#mBd').value, kg = $('#mKgIn').value, pc = $('#mPc').value;
    const useBd = !$('#mBd').disabled && bd !== '', useKg = !$('#mKgIn').disabled && kg !== '', usePc = !$('#mPc').disabled && pc !== '';
    if (!useBd && !useKg && !usePc) return { qty: '', text: '' };
    const sh = useBd && S.move && S.move.short ? S.move.short : [], nS = sh.length, sumS = sh.reduce((a, v) => a + v, 0);
    if (nS > Number(bd || 0)) return { qty: '', text: '', bad: T('បាច់ខ្វះច្រើនជាងចំនួនបាច់', 'More short bundles than bundles') };
    const pcs = (useBd ? (Number(bd) - nS) * (u.ppb || 1) + sumS : 0) + (usePc ? Number(pc) : 0), kgN = useKg ? Number(kg) : 0;
    const qty = isKg(u.uom) ? round3(kgN + pcs * (u.kg || 0)) : pcs + (u.kg ? Math.round(kgN / u.kg) : 0);
    const parts = [];
    if (useBd && Number(bd)) parts.push(nS ? `${fmtQty(Number(bd) - nS)} × ${fmtQty(u.ppb || 1)} + ${sh.join(' + ')}` : `${fmtQty(Number(bd))} ${T('បាច់', 'bundle')} × ${fmtQty(u.ppb || 1)}`);
    if (useKg && kgN) parts.push(isKg(u.uom) ? `${fmtQty(kgN)} KG` : `${fmtQty(kgN)} KG ÷ ${fmtQty(u.kg)}`);
    if (usePc && Number(pc)) parts.push(`${fmtQty(Number(pc))} ${T('រាយ', 'pcs')}${isKg(u.uom) ? ' × ' + fmtQty(u.kg) : ''}`);
    return { qty: String(qty), text: `${parts.join(' + ')} = <b>${fmtQty(qty)} ${esc(u.uom)}</b>` };
  }
  // Option B bulk Stock IN (Kim, 18 Dec 2026): one bin, many batches, one Submit. Lines stay on the phone until Submit.
  const BK_MAX = 20;
  const rowLabel = r => String(r.label || '').trim() || [(r.pl || {}).material, (r.pl || {}).batch, (r.pl || {}).qty != null ? fmtQty(r.pl.qty) : ''].filter(x => x !== '' && x != null).join(' · ') || T('(គ្មានព័ត៌មាន)', '(no details)');
  function basketHtml() {
    const rows = S.basket && S.bin && S.basket.bin === S.bin.bin ? S.basket.rows : [];
    if (!rows.length) return '';
    return `<section class="card basket"><div class="bk-h"><b>${T('បានបន្ថែម', 'In basket')}: ${rows.length}</b><span class="muted">${esc(S.basket.ref || '')}</span></div>
      ${rows.map((r, i) => `<div class="bk-r"><span>${esc(rowLabel(r))}</span><button type="button" class="linkbtn" data-bkdel="${i}" aria-label="${T('លុប', 'Remove')}">✕</button></div>`).join('')}
      <button type="button" class="linkbtn" id="mClearAll" style="margin:6px 0;color:#b91c1c">${T('សម្អាតបញ្ជីទាំងអស់', 'Clear all')}</button>
      <button type="button" class="btn big ok" id="mSubmitAll">${T('បញ្ជាក់ទាំងអស់', 'Submit all')} (${rows.length})</button></section>`;
  }
  // Kim, 2 Jan 2027: typed codes are capitals and English only (no small letters, no Khmer). Names and remarks stay free.
  const CODE_BOX = '#binIn,#binQ,#eBatch,#eSloc,#mMat,#mBatch,#mOther,#mTo,#mRef,#xMat,#cFind';
  document.addEventListener('input', e => {
    const el = e.target; if (!el || el.tagName !== 'INPUT' || !el.matches(CODE_BOX)) return;
    const clean = v => v.toUpperCase().replace(/[^\x20-\x7E]/g, ''), v = clean(el.value);
    if (v === el.value) return;
    const at = el.selectionStart == null ? null : clean(el.value.slice(0, el.selectionStart)).length;
    el.value = v; if (at != null) try { el.setSelectionRange(at, at); } catch (x) { /* search boxes on old phones */ }
  }, true);
  function moveScreen() {
    const b = S.bin, m = S.move, isIn = m.type === 'IN', isTr = m.type === 'TRANSFER', isOut = m.type === 'OUT', lines = (b.lines || []).concat(m.other ? [m.other] : []);
    const opts = lines.map((l, i) => `<option value="${i}" ${m.line === i ? 'selected' : ''}>${esc(l.material)} · ${esc(l.batch)} · ${fmtQty(l.book)} ${esc(l.uom)}</option>`).join('');
    const pre = m.line >= 0 && lines[m.line] ? lines[m.line] : null;
    if (isIn && m.pick === undefined) m.pick = pre ? (products().find(p => String(p.material).toUpperCase() === String(pre.material).toUpperCase()) || null) : null;
    const pickText = p => (p ? `${p.material} · ${p.desc || ''}` : '');
    const psaOn = isTr && !!(S.settings && S.settings.psa), psa = psaOn && !!m.psa;
    if (psa) { m.items = m.items || []; m.photos = m.photos || []; }
    view(`
      <section class="card hero mhero vm-keep"><div class="mh-l"><div class="bin">${esc(b.bin)}</div><div class="mh-item" id="mHeroItem"></div></div>
        <div class="mh-r"><span class="tbadge ${isIn ? 'in' : isTr ? 'tr' : 'out'}">${typeLabel(m.type)}</span><div class="mh-sum" id="mSum"></div></div></section>
      ${psaOn ? `<div class="seg cmode psakind vm-keep" id="mKind"><button type="button" data-psa="0" class="${psa ? '' : 'on'}">${T('Bin ទៅ Bin', 'Bin to Bin')}</button><button type="button" data-psa="1" class="${psa ? 'on' : ''}">${T('Bin ទៅ PSA', 'Bin to PSA')}</button></div>` : ''}
      <section class="card form">
        ${psa ? '<div class="psaitems" id="mItems"></div>' : ''}
        <div class="icard" id="mCard" hidden></div>
        <div id="mPick">
        ${isIn ? `<label for="mMat">${T('សម្ភារៈ (វាយកូដ ឬបរិយាយ)', 'Material (type code or description)')}</label>
        <div class="row"><input id="mMat" type="search" autocomplete="off" placeholder="${T('ឧ. 1500000000 ឬ Debar 12mm', 'e.g. 1500000000 or Debar 12mm')}" value="${esc(pickText(m.pick))}">
          <button type="button" class="btn ghost shrink" id="mScan" title="Scan">📷</button></div>
        <div class="sug" id="mSug" hidden></div></div>
        <label for="mBatch">${T('លេខបាច់ផលិត (Batch)', 'Batch number')}</label>
        <div class="row"><input id="mBatch" type="text" autocapitalize="characters" autocomplete="off" value="${esc(pre ? pre.batch : '')}">
          <button type="button" class="btn ghost shrink" id="mBatchScan" title="Scan">📷</button></div>`
        : `<label for="mLine">${T('សម្ភារៈ / បាច់', 'Material / batch')}</label>
        <div class="row"><select id="mLine"><option value="-1">${T('— ជ្រើសរើស —', '— choose —')}</option>${opts}</select>
          <button type="button" class="btn ghost shrink" id="mScan" title="Scan">📷</button></div>
        ${isOut || isTr ? `<div class="row"><input id="mOther" type="text" autocapitalize="characters" autocomplete="off" placeholder="${T('ឬវាយបាច់ ឬកូដសម្ភារៈ', 'or type a batch or material code')}"><button type="button" class="btn ghost shrink" id="mOtherGo">OK</button></div><div class="sug" id="mOtherSug" hidden></div>` : ''}</div>`}
        <p class="muted" id="mInfo"></p>
        <div class="seg" id="mSeg">
          <button type="button" data-box="mBd"><span>${T('បាច់', 'Bundle')}</span> <b></b></button>
          <button type="button" data-box="mKgIn"><span>Kg</span> <b></b></button>
          <button type="button" data-box="mPc"><span>${T('រាយ', 'Pcs')}</span> <b></b></button></div>
        <input type="hidden" id="mBd"><input type="hidden" id="mKgIn"><input type="hidden" id="mPc">
        <div class="kdisp" id="mDisp"><button type="button" class="calcb" id="mCalc" aria-label="${T('ម៉ាស៊ីនគិតលេខ', 'Calculator')}">🧮</button><span></span></div>
        <div class="kpad" id="mPad" hidden>${padHtml()}</div>
        <div class="tot" id="mTot"></div>
        <div class="mbhint" id="mMbHint" hidden></div>
        <div class="shortbox" id="mShortBox" hidden><button type="button" class="linkbtn" id="mShortBtn">✂️ ${T('បាច់ខ្វះ?', 'Short bundle?')}</button>
          <div class="shortin" id="mShortIn" hidden><span class="muted" id="mShortStd"></span><div class="row"><input id="mSp" type="number" inputmode="numeric" min="1" placeholder="${T('ចំនួនរាយក្នុងបាច់នេះ', 'pcs in this bundle')}"><button type="button" class="btn ghost shrink" id="mSadd">+ ${T('បន្ថែម', 'add')}</button></div><div class="chips" id="mSl"></div></div></div>
        ${psa ? psaHtml() : isTr ? `<label for="mTo">${T('ប្តូរទៅទីតាំង៖', 'Move to location:')}</label>
          <div class="row"><input id="mTo" type="text" autocapitalize="characters" autocomplete="off" class="need"><button type="button" class="btn ghost shrink" id="mToScan" title="Scan">📷</button></div>` : ''}
        ${!isTr && lateOk() ? `<label for="mPost">📅 ${T('ថ្ងៃ Post', 'Posting date')} <span class="muted">(Admin / Reviewer)</span></label>
          <input id="mPost" type="date" value="${today()}" min="${daysAgo(7)}" max="${today()}">
          <p class="latenote" id="mLate" hidden>⚠️ ${T('បញ្ចូលយឺត៖ រក្សាទុកនៅថ្ងៃដែលបានជ្រើស ហើយស្តុកចាប់ពីថ្ងៃនោះត្រូវគណនាឡើងវិញ។ ឈ្មោះ និងម៉ោងពិតរបស់អ្នកត្រូវបានរក្សាទុក។', 'Late entry: saved on the chosen day and stock from that day on is recalculated. Your name and the real time are kept.')}</p>` : ''}
        ${isTr || HIDE_REF ? '' : `<label for="mRef">${isIn ? T('លេខឯកសារយោង (GR / PO)', 'Reference document (GR / PO)') : T('លេខ DN / ឯកសារយោង', 'Delivery note / reference')}</label>
        <div class="row"><input id="mRef" type="text" maxlength="60" autocomplete="off" class="need"><button type="button" class="btn ghost shrink" id="mRefScan" title="Scan">📷</button></div>${isIn ? `<div class="refchips"><button type="button" class="chip" id="mFirst">🆕 ${T('ស្តុកចូលលើកដំបូង', 'First Time Stock In')}</button></div>` : ''}`}
        <label for="mRmk">${T('កំណត់សម្គាល់ (មិនចាំបាច់)', 'Remark (optional)')}</label>
        <input id="mRmk" type="text" maxlength="150" autocomplete="off" placeholder="${T('ឧ. Sale Return, ទំនិញត្រឡប់មកវិញ', 'e.g. Sale Return')}">
        <div class="live" id="mAfter"></div>
      </section>
      ${isIn ? basketHtml() : ''}
      ${isIn ? `<button type="button" class="btn big vm-keep" id="mAdd" disabled>＋ ${T('បន្ថែម ហើយស្កេនបន្ទាប់', 'Add & scan next')}</button>` : ''}
      <button type="button" class="btn big ${isIn ? 'ok' : isTr ? 'blue' : 'warn'}" id="mSave" disabled>${psa ? T('បញ្ជាក់ ហើយផ្ញើទៅ Telegram', 'Confirm and send to Telegram') : T('បញ្ជាក់', 'Confirm') + ' ' + typeLabel(m.type)}</button>
      <button type="button" class="btn ghost big" id="back">${T('ត្រឡប់', 'Back')}</button>`);

    // IN: the line of this bin with the same material + batch, else a new line (SLOC taken from this bin or the material).
    const inLine = () => {
      const p = m.pick, bt = $('#mBatch').value.trim().toUpperCase();
      if (!p) return null;
      return lines.find(l => String(l.material).toUpperCase() === String(p.material).toUpperCase() && String(l.batch).toUpperCase() === bt) || null;
    };
    // Kim, 24 Dec 2026: the SLoc comes from the SAP file for this batch and material (MB52 / EWM); else the old guess.
    const guessSloc = (p, bt) => { const mm = String(p.material || '').replace(/^0+(?=\d)/, '').toUpperCase(), bb = String(bt || '').trim().toUpperCase();
      const hit = (S.batches || []).find(x => x[5] && String(x[0]).trim().toUpperCase() === bb && String(x[1]).replace(/^0+(?=\d)/, '').toUpperCase() === mm); if (hit) return String(hit[5]);
      const same = (S.stock || []).find(l => String(l.material).toUpperCase() === String(p.material).toUpperCase()); return (lines[0] && lines[0].sloc) || (same && same.sloc) || ''; };
    const line = () => (isIn ? inLine() : (Number($('#mLine').value) >= 0 ? lines[Number($('#mLine').value)] : null));
    const unit = () => {
      const l = line(), p = isIn ? m.pick : null;
      if (l) return { uom: l.uom, ppb: Number(l.pcsPerBundle) || (p && p.ppb) || 1, kg: Number(l.kgPerPc) || (p && p.kg) || 0, book: l.book };
      if (p) return { uom: m.uomSel || p.uom || 'PC', ppb: Number(p.ppb) || 1, kg: Number(p.kg) || 0, book: 0 };   // new line: the tapped box can set the unit
      return null;
    };
    const refresh = () => {
      const l = line(), u = unit(), ref = $('#mRef') ? $('#mRef').value.trim() : '';
      // A kg line with no kg per piece in the master can only be entered in kg.
      // No Kg/PC: a KG line can only take kg, a PC line can only take bundles and pieces.
      const noConv = !!u && !u.kg && !!l;   // Kim, 17 Dec: a new line keeps every box open (the box sets its unit)
      $('#mBd').disabled = $('#mPc').disabled = noConv && isKg(u.uom);
      $('#mKgIn').disabled = noConv && !isKg(u.uom);
      // Form 5 (Kim, 19 Nov): chosen item as a card, Bundle | Kg | Pcs tabs, big on-screen keypad.
      const chosen = isIn ? m.pick : l;
      const hb = isIn ? $('#mBatch').value.trim() : (l ? l.batch : '');
      $('#mHeroItem').innerHTML = chosen ? heroItem(chosen.material, chosen.desc || '', hb) : '';
      $('#mCard').hidden = true;   // Kim, 19 Nov: no item card; code + name are in the header, the picker stays
      if (false) {
        const bt = isIn ? $('#mBatch').value.trim() : l.batch;
        $('#mCard').innerHTML = `<span class="icard-ic">🏗️</span><div class="icard-t">
          <div class="chips">${bt ? `<i>Batch ${esc(bt)}</i>` : ''}${u.ppb > 1 ? `<i>${fmtQty(u.ppb)} ${T('រាយ/បាច់', 'pcs/bundle')}</i>` : ''}<i>${esc(u.uom)}</i></div></div>
          <button type="button" class="icard-ed" id="mEdit" aria-label="${T('ប្តូរ', 'Change')}">✏️</button>`;
        $('#mEdit').onclick = () => {
          if (isIn) { m.pick = null; $('#mMat').value = ''; refresh(); $('#mMat').focus(); }
          else { $('#mLine').value = '-1'; refresh(); }
        };
      }
      // Kim, 21 Dec 2026: until the user taps a box (or MB52 fills one), the box follows the unit, which can arrive after the screen opens (batch scan).
      if (!m.actUser && !m.mbBox) act = !u ? 'mPc' : isKg(u.uom) ? 'mKgIn' : 'mPc';
      if (!act || $('#' + act).disabled) act = !u ? 'mPc' : isKg(u.uom) ? 'mKgIn' : 'mPc';
      if ($('#' + act).disabled) act = ['mPc', 'mKgIn', 'mBd'].find(id => !$('#' + id).disabled);
      const q = u ? moveQty(u) : { qty: '', text: '' };
      document.querySelectorAll('#mSeg [data-box]').forEach(bn => {
        const el = $('#' + bn.dataset.box);
        bn.disabled = el.disabled; bn.classList.toggle('on', bn.dataset.box === act);
        bn.querySelector('b').textContent = el.value;
        bn.classList.toggle('need', q.qty === '' && !el.disabled);
      });
      const av = act ? $('#' + act).value : '';
      $('#mDisp span').textContent = padShow(ex[act], av);
      $('#mDisp').classList.toggle('expr', /[+−×÷]/.test(ex[act] || ''));
      $('#mDisp').classList.toggle('empty', !av);
      $('#mDisp').classList.toggle('need', q.qty === '');
      $('#mPad [data-k="."]').disabled = act !== 'mKgIn';
      $('#mTot').innerHTML = u && q.text ? `${T('សរុប', 'Total')}: ${q.text}` : u ? `<span class="muted">${T('ឯកតា SAP', 'SAP unit')}: ${esc(u.uom)}${u.ppb > 1 ? ` · 1 ${T('បាច់', 'bundle')} = ${fmtQty(u.ppb)} ${T('រាយ', 'pcs')}` : ''}</span>` : '';
      $('#mInfo').textContent = (isOut || isTr) && noStock(l) ? (isTr ? T('បាច់នេះគ្មានស្តុកក្នុងបញ្ជីទេ · នៅតែផ្ទេរបាន សមតុល្យនឹងអវិជ្ជមាន', 'The stock list has none of this batch · you can still move it, its balance here goes below 0') : T('បាច់នេះគ្មានស្តុកក្នុងបញ្ជីទេ · នៅតែចេញបាន សមតុល្យនឹងអវិជ្ជមាន', 'The stock list has none of this batch · you can still issue it, its balance goes below 0')) : l ? '' : isIn && m.pick ? `${T('បាច់ថ្មីក្នុងទីតាំងនេះ', 'New batch in this bin')}${guessSloc(m.pick, ($('#mBatch') || {}).value || '') ? ' · SLOC ' + guessSloc(m.pick, ($('#mBatch') || {}).value || '') : ''}` : '';
      $('#mShortBox').hidden = !u || !(u.ppb > 1) || $('#mBd').disabled;
      if (u && u.ppb > 1) { $('#mShortStd').textContent = `${T('ស្តង់ដារ', 'Standard')} ${fmtQty(u.ppb)} ${T('រាយ/បាច់', 'pcs/bundle')}`;
        $('#mSl').innerHTML = (m.short || []).map((v, j) => `<button type="button" class="chip" data-srm="${j}">${v} pcs ✕</button>`).join('');
        $('#mSl').querySelectorAll('[data-srm]').forEach(x => { x.onclick = () => { m.short.splice(Number(x.dataset.srm), 1); refresh(); }; }); }
      let bad = !u ? T('សូមជ្រើសរើសសម្ភារៈ', 'Choose the material') : q.bad ? q.bad : isIn && !$('#mBatch').value.trim() ? T('សូមបញ្ចូល ឬស្កេនលេខបាច់', 'Enter or scan the batch number') : moveBad((isOut || isTr) && noStock(l) ? 'IN' : m.type, q.qty, u.book, u.uom);
      if (!bad && isTr) { const to = $('#mTo').value.trim().toUpperCase(); bad = !to ? T('ស្កេន ឬវាយទីតាំងទៅ', 'Scan or type the destination bin') : to === b.bin.toUpperCase() ? T('ទីតាំងទៅត្រូវខុសពីទីតាំងដើម', 'Destination must be a different bin') : ''; }
      if (!bad && isTr && psaOn && !psa && isPsaBin($('#mTo').value)) bad = T('ទីតាំងនេះជា PSA។ សូមចុច «Bin ទៅ PSA»', 'This is a PSA bin. Tap Bin to PSA.');
      if (psa) bad = psaBad(l, q);
      if (!bad && !isTr && !HIDE_REF && !ref) bad = T('សូមបញ្ចូលលេខឯកសារយោង', 'Enter the reference document');
      // Kim, 7 Dec: only 10-digit references, 0081… (81… gets 00 added) or 501…; 510… added 10 Dec.
      if (!bad && !isTr && !HIDE_REF && ref && !refOk(ref)) bad = T('លេខឯកសារយោងត្រូវមាន ១០ ខ្ទង់ ចាប់ផ្តើម 0081, 501, 510 ឬ 1800 (ឬលេខ 110…) ឬ First Time Stock In', 'Reference must start with 0081 (or 81…), 501, 510, 1800 or 110…, or be First Time Stock In');
      const empty = q.qty === '';
      if (isIn) { $('#mMat').classList.toggle('need', !m.pick); $('#mBatch').classList.toggle('need', !$('#mBatch').value.trim()); }
      if ($('#mTo')) $('#mTo').classList.toggle('need', !$('#mTo').value.trim());
      if (!isTr && $('#mRef')) $('#mRef').classList.toggle('need', !ref || !refOk(ref));
      const after = u && !empty && isFinite(Number(q.qty)) ? round3(isIn ? u.book + Number(q.qty) : u.book - Number(q.qty) - (psa ? psaUsed(l) : 0)) : null;
      $('#mAfter').innerHTML = bad ? `<span class="need-text">${esc(bad)}</span>` : after == null ? (psa ? `${T('មាន', 'Ready')}: <b>${m.items.length}</b> ${T('មុខ', 'item(s)')}` : '') : `${T('សមតុល្យក្រោយ', 'Balance after')}: <b>${fmtQty(after)} ${esc(u.uom)}</b>`;
      if (psa) { psaKeep(); $('#mAdd2').disabled = !(l && q.qty !== '' && !q.bad && !psaQtyBad(l, q)); }
      $('#mSave').disabled = !!bad || !!m.sending;
      if ($('#mAdd')) $('#mAdd').disabled = !!bad;
      // Bundle summary from Pcs per bundle in the material master (Kim, 20 Nov).
      $('#mSum').innerHTML = u ? `<span>${T('ស្តុក', 'On hand')}</span><b>${bdTxt(u.book, u) || fmtQty(u.book) + ' ' + esc(u.uom)}</b>${bdTxt(u.book, u) ? `<small>${fmtQty(u.book)} ${esc(u.uom)}</small>` : ''}`
        + (after != null && !bad && bdTxt(after, u) ? `<small class="mh-after">${T('ក្រោយ', 'After')}: ${bdTxt(after, u)}</small>` : '') : '';
      mbHint();
      m.qty = q.qty; m.unit = u;
    };
    let act = null;
    const ex = {};
    document.querySelectorAll('.form input, .form select').forEach(el => { if (el.id !== 'mMat' && el.id !== 'mOther') { el.oninput = refresh; el.onchange = refresh; } });
    document.querySelectorAll('#mSeg [data-box]').forEach(bn => { bn.onclick = () => {
      act = bn.dataset.box; m.actUser = true;
      // New line in this bin and no Kg/PC in the master: Kg = a KG line, Bundle / Pcs = a PC line; the other boxes are emptied.
      const u0 = unit(); if (isIn && !line() && m.pick && u0 && !u0.kg) {
        const want = act === 'mKgIn' ? 'KG' : 'PC';
        if (isKg(u0.uom) !== (want === 'KG')) { m.uomSel = want; ['mBd', 'mKgIn', 'mPc'].filter(id => id !== act).forEach(id => { $('#' + id).value = ''; ex[id] = null; }); }
      }
      refresh(); }; });
    $('#mPad').onclick = e => {
      const k = e.target.closest('[data-k]'); if (!k || k.disabled || !act) return;
      const el = $('#' + act);
      if (el.disabled) return;
      ex[act] = padPress(ex[act] != null ? ex[act] : el.value, k.dataset.k, act === 'mKgIn');
      el.value = padEval(ex[act]); refresh();
    };
    $('#mDisp').onclick = () => {
      if (!act || $('#' + act).disabled) return;
      const bn = document.querySelector(`#mSeg [data-box="${act}"] span`);
      openCalc(bn ? bn.textContent : T('ចំនួន', 'Quantity'), v => { $('#' + act).value = act === 'mKgIn' ? String(v) : String(Math.round(v)); ex[act] = null; refresh(); });
    };

    // Batch -> material (Kim, 17 Dec): batches of the newest MB52 / EWM file (asked once), else a stock line anywhere with that batch.
    if (isIn) { askBatches().then(() => { if (document.body.contains($('#mMbHint'))) { mbFill(); refresh(); } }); setTimeout(() => { if (document.body.contains($('#mMbHint'))) mbHint(); }, 0); }
    // A batch can sit on several materials (MB52: POSCO, 168 ...): one = filled at once, several = shown to pick from.
    const batchMats = v => {
      const k = String(v || '').trim().toUpperCase(); if (!k) return [];
      const mats = {};
      (S.batches || []).forEach(x => { if (String(x[0]).trim().toUpperCase() === k) mats[String(x[1]).trim().replace(/^0+(?=\d)/, '').toUpperCase()] = 1; });
      (S.stock || []).forEach(l => { if (l.batch && String(l.batch).trim().toUpperCase() === k && String(l.batch).toUpperCase() !== String(l.material).toUpperCase()) mats[String(l.material).trim().replace(/^0+(?=\d)/, '').toUpperCase()] = 1; });
      const uomOf = {}; (S.batches || []).forEach(x => { if (x[2]) uomOf[String(x[1]).trim().replace(/^0+(?=\d)/, '').toUpperCase()] = String(x[2]).toUpperCase(); });
      const nk = v => String(v).trim().replace(/^0+(?=\d)/, '').toUpperCase();
      return products().filter(x => mats[nk(x.material)]).map(x => (!x.uom && uomOf[nk(x.material)] ? Object.assign(x, { uom: uomOf[nk(x.material)] }) : x));
    };
    // Kim, 17 Dec: a batch that matches no material (or another material) clears the material picked before.
    // While typing it only fills on a match; the clearing waits for the scan / leaving the box.
    const fromBatch = typing => {
      if (!isIn) return;
      const bv = $('#mBatch').value.trim(); if (!bv) return;
      const L = batchMats(bv), pk = m.pick ? String(m.pick.material).toUpperCase() : '';
      m.batchUser = true;
      if (pk && (L.some(p => String(p.material).toUpperCase() === pk) || bv.toUpperCase() === pk)) return;
      if (L.length === 1) return choose(L[0]);
      if (typing === true) return;
      if (pk) { m.pick = null; $('#mMat').value = ''; }
      if (!L.length) { $('#mSug').hidden = true; if (pk) toast(T('រកមិនឃើញបាច់នេះ · បានសម្អាតសម្ភារៈ', 'Batch not found · material cleared')); refresh(); return; }
      const sug = $('#mSug');
      sug.innerHTML = `<p class="muted">${T('បាច់នេះមានលើសម្ភារៈ ' + L.length + ' · ជ្រើសមួយ', 'This batch is on ' + L.length + ' materials · pick one')}</p>` + L.slice(0, 30).map((p, i) => `<button type="button" data-b="${i}"><b>${esc(p.material)}</b><span>${esc(p.desc || '')}</span></button>`).join('');
      sug.hidden = false; sug.querySelectorAll('[data-b]').forEach(el => { el.onclick = () => choose(L[Number(el.dataset.b)]); });
      refresh();
    };
    // Material picker: type part of the code or description (any order of words), tap an item.
    const choose = p => {
      m.pick = p; m.uomSel = ''; $('#mMat').value = pickText(p); $('#mSug').hidden = true;
      // Batch = first 10 digits of the material code (Kim, 20 Nov), unless a batch was typed or scanned.
      const auto = String(p.material || '').replace(/\D/g, '').slice(0, 10), bt = $('#mBatch').value.trim();
      if (auto && (!m.batchUser || !bt || bt === m.autoBatch)) { $('#mBatch').value = auto; m.autoBatch = auto; m.batchUser = false; }
      mbFill(); refresh();
    };
    // Stock IN: qty = MB52 unrestricted of this batch minus what the app already holds in any bin (what is still to be put away). Fills empty boxes only (or the box this filled before and nobody changed).
    const mbBoxes = ['mBd', 'mKgIn', 'mPc'];
    function mbFill() {
      if (!isIn || !m.pick) return;
      const bt = $('#mBatch').value.trim(), bq = binQty(m.pick.material, bt), mq = bq != null ? bq : mbQty(m.pick.material, bt);   // EWM qty of THIS bin first (Kim, 21 Dec 2026: 985 was the SAP total, bin holds 630)
      const inApp = mq == null ? 0 : round3((S.stock || []).filter(l => sameLot(l, m.pick.material, bt) && (bq == null || l.bin === S.bin.bin)).reduce((a, l) => a + (Number(l.book) || 0), 0));
      m.mb = mq == null ? null : { mq: mq, inApp: inApp, rem: Math.max(0, round3(mq - inApp)) };
      const empty = mbBoxes.every(id => $('#' + id).value === ''), intact = m.mbBox && $('#' + m.mbBox).value === m.mbVal && mbBoxes.every(id => id === m.mbBox || $('#' + id).value === '');
      if (!empty && !intact) return;
      if (intact) { $('#' + m.mbBox).value = ''; m.mbBox = m.mbVal = null; }
      const u = unit(); if (!u || !m.mb || !(m.mb.rem > 0)) return;
      const box = isKg(u.uom) ? 'mKgIn' : 'mPc', val = isKg(u.uom) ? String(m.mb.rem) : String(Math.round(m.mb.rem));
      if ($('#' + box).disabled || Number(val) <= 0) return;
      $('#' + box).value = val; m.mbBox = box; m.mbVal = val; act = box;
    }
    const mbHint = () => {
      const h = $('#mMbHint'); if (!h) return;
      if (isIn && !S.batchQty) { h.hidden = false; h.textContent = S.batchErr ? '⚠ Batch list not loaded: ' + S.batchErr + ' (reopen the app to retry)' : '⏳ Loading the SAP batch list… (first time after an update takes about a minute)'; return; }
      if (!isIn || !m.pick || !m.mb) { h.hidden = true; return; }
      const u = unit(), same = m.mbBox && $('#' + m.mbBox).value === m.mbVal, uom = u ? esc(u.uom) : '';
      h.hidden = false; h.classList.toggle('changed', !same);
      h.innerHTML = `<b>MB52${S.qtyDate ? ' ' + esc(S.qtyDate) : ''}</b> · ${T('មានស្តុក', 'unrestricted')} ${fmtQty(m.mb.mq)} ${uom}${m.mb.inApp ? ` − ${T('មានក្នុងកម្មវិធីរួច', 'already in app bins')} ${fmtQty(m.mb.inApp)}` : ''} = <b>${fmtQty(m.mb.rem)} ${uom}</b>`
        + (same ? ` <span class="mbtag">${T('បំពេញស្វ័យប្រវត្តិ · អាចកែបាន', 'auto-filled · you can change it')}</span>` : m.mbBox ? ` <span class="mbtag">${T('អ្នកបានកែ', 'changed by you')}</span>` : '');
    };
    if (isIn) {
      const sug = $('#mSug');
      const show = () => {
        const words = $('#mMat').value.trim().toUpperCase().split(/\s+/).filter(Boolean);
        const inBin = lines.map(l => String(l.material).toUpperCase());
        let list = products().filter(p => { const t = (p.material + ' ' + (p.desc || '')).toUpperCase(); return words.every(w => t.indexOf(w) >= 0); });
        if (!words.length) list = list.filter(p => inBin.indexOf(String(p.material).toUpperCase()) >= 0);
        list = list.slice(0, 30);
        sug.innerHTML = list.length ? list.map((p, i) => `<button type="button" data-i="${i}"><b>${esc(p.material)}</b><span>${esc(p.desc || '')}</span>${p.ppb > 1 ? `<i>${fmtQty(p.ppb)} ${T('រាយ/បាច់', 'pcs/bd')}</i>` : ''}</button>`).join('')
          : words.length ? `<p class="muted">${T('រកមិនឃើញក្នុង Product Master', 'Not found in the Product Master')}</p>` : '';
        sug.hidden = !sug.innerHTML;
        sug.querySelectorAll('[data-i]').forEach(el => { el.onclick = () => choose(list[Number(el.dataset.i)]); });
      };
      $('#mMat').oninput = () => { m.pick = null; show(); refresh(); };
      $('#mMat').onfocus = show;
      document.addEventListener('click', function off(e) { if (!document.body.contains(sug)) return document.removeEventListener('click', off); if (!e.target.closest('#mSug, #mMat')) sug.hidden = true; });
      // Kim, 19 Dec: wait for the batch list before looking up, so the first scan fills the material (and qty) without a second scan.
      $('#mBatchScan').onclick = () => scanSheet(T('ស្កេន QR លេខបាច់', 'Scan the batch QR code'), text => { $('#mBatch').value = text.trim(); m.batchUser = true; askBatches().then(() => { fromBatch(); mbFill(); refresh(); }); }, 'D261119007');
      $('#mBatch').addEventListener('input', () => { m.batchUser = true; });
      $('#mBatch').addEventListener('change', () => { askBatches().then(() => { fromBatch(); mbFill(); refresh(); }); });
      let bT = 0; $('#mBatch').addEventListener('input', () => { clearTimeout(bT); bT = setTimeout(() => askBatches().then(() => fromBatch(true)), 600); });   // typed: look up without leaving the box
    }
    // Kim, 26 Dec 2026: Stock Out also takes a batch the stock list (MB52 / EWM) doesn't have; the real label may differ from SAP.
    // Kim, 2 Jan 2027: Transfer too, and the box also takes a material code or name.
    const useOther = text => {
      const t = String(text || '').trim().toUpperCase(); if (!t) return;
      const bare = v => String(v || '').trim().replace(/^0+(?=\d)/, '').toUpperCase();
      const at = (b.lines || []).findIndex(l => bare(l.batch) === bare(t));
      if (at >= 0) { m.other = null; $('#mLine').value = String(at); return refresh(); }
      askBatches().then(() => {
        if (!document.body.contains($('#mOtherSug'))) return;
        let list = batchMats(t), byMat = false;
        if (!list.length) {   // not a batch: a full material code, or words from its name
          const words = t.split(/\s+/), isName = words.length > 1 || !/\d/.test(t);
          list = products().filter(p => { if (!isName) return bare(p.material) === bare(t); const s = (p.material + ' ' + (p.desc || '')).toUpperCase(); return words.every(w => s.indexOf(w) >= 0); });
          byMat = list.length > 0;
        }
        if (!list.length) { const have = new Set((b.lines || []).map(l => bare(l.material))); list = products().filter(p => have.has(bare(p.material))); }
        if (!list.length) return toast(T('រកមិនឃើញ · សូមវាយកូដសម្ភារៈ', 'Not found. Type the material code.'));
        const take = p => {
          const has = (b.lines || []).findIndex(l => bare(l.material) === bare(p.material)), same = (b.lines || [])[has];
          if (byMat && same) { m.other = null; $('#mLine').value = String(has); $('#mOtherSug').hidden = true; return refresh(); }
          const batch = byMat ? String(p.material).replace(/\D/g, '').slice(0, 10) || t : t;   // Kim, 20 Nov: no batch given = first 10 digits of the code
          if ($('#mTo') && !psa) m.toKeep = $('#mTo').value;   // the screen is drawn again: keep what was typed
          if ($('#mRef')) m.refKeep = $('#mRef').value;
          m.rmk = $('#mRmk').value;
          m.other = { bin: b.bin, material: same ? same.material : p.material, desc: (same && same.desc) || p.desc || '', batch: batch, sloc: (same && same.sloc) || guessSloc(p, batch),
            uom: (same && same.uom) || p.uom || 'PC', pcsPerBundle: (same && same.pcsPerBundle) || p.ppb || 1, kgPerPc: (same && same.kgPerPc) || p.kg || 0, book: 0 };
          m.line = (b.lines || []).length; route();
        };
        if (list.length === 1) return take(list[0]);
        const sug = $('#mOtherSug');
        sug.innerHTML = `<p class="muted">${esc(t)} · ${T('ជ្រើសសម្ភារៈ', 'pick the material')}</p>` + list.slice(0, 30).map((p, i) => `<button type="button" data-o="${i}"><b>${esc(p.material)}</b><span>${esc(p.desc || '')}</span></button>`).join('');
        sug.hidden = false; sug.querySelectorAll('[data-o]').forEach(el => { el.onclick = () => take(list[Number(el.dataset.o)]); });
      });
    };
    if ($('#mOtherGo')) { $('#mOtherGo').onclick = () => useOther($('#mOther').value); $('#mOther').onkeydown = e => { if (e.key === 'Enter') useOther($('#mOther').value); }; }
    // Product barcode: matched to a line of this bin (batch or material code), or for IN to a Product Master material.
    $('#mScan').onclick = () => scanSheet(T('ស្កេនបាកូដទំនិញ', 'Scan the product barcode'), text => {
      const up = text.toUpperCase();
      const i = lines.findIndex(l => (l.batch && up.indexOf(String(l.batch).toUpperCase()) >= 0) || (l.material && up.indexOf(String(l.material).toUpperCase()) >= 0));
      if (isIn) {
        askBatches().then(() => {   // Kim, 19 Dec: wait for the batch list so the first scan resolves the material
          const l = lines[i], p = products().find(x => up.indexOf(String(x.material).toUpperCase()) >= 0 || (l && String(x.material).toUpperCase() === String(l.material).toUpperCase()));
          if (p) { if (l && l.batch && up.indexOf(String(l.batch).toUpperCase()) >= 0) { $('#mBatch').value = l.batch; m.batchUser = true; } choose(p); }
          else if (batchMats(text).length) { $('#mBatch').value = text.trim(); fromBatch(); refresh(); }
          else { $('#mMat').value = text; m.pick = null; $('#mMat').focus(); toast(T('រកមិនឃើញក្នុង Product Master', 'Not found in the Product Master')); refresh(); }
        });
        return;
      }
      if ((isOut || isTr) && !lines.some(l => l.batch && up.indexOf(String(l.batch).toUpperCase()) >= 0)) return useOther(text);
      if (i >= 0) $('#mLine').value = String(i);
      else toast(T('បាកូដនេះមិនត្រូវនឹងស្តុកក្នុងទីតាំងនេះទេ', 'This barcode does not match the stock in this bin'));
      refresh();
    }, (lines[0] || {}).batch || (products()[0] || {}).material);
    // Reference barcode (Kim, 14 Nov): scan the GR / PO / DN barcode instead of typing it.
    if ($('#mKind')) $('#mKind').querySelectorAll('[data-psa]').forEach(x => { x.onclick = () => {
      const want = x.dataset.psa === '1';
      if (m.sending || want === !!m.psa) return;
      m.line = Number($('#mLine').value); m.rmk = $('#mRmk').value; m.to = ''; m.psa = want; route(); }; });
    if (m.rmk) $('#mRmk').value = m.rmk;
    if (m.toKeep && $('#mTo') && !psa) $('#mTo').value = m.toKeep;
    if (m.refKeep && $('#mRef')) $('#mRef').value = m.refKeep;
    m.toKeep = m.refKeep = '';
    if (psa) psaWire();
    if ($('#mPost')) $('#mPost').onchange = e => { const v = e.target.value; $('#mLate').hidden = !v || v === today(); e.target.classList.toggle('late', !!v && v !== today()); };
    if ($('#mRefScan')) $('#mRefScan').onclick = () => scanSheet(T('ស្កេនបាកូដឯកសារ', 'Scan the document barcode'), text => { $('#mRef').value = refFix(text); refresh(); }, isIn ? 'GR-2611-0042' : 'DN-2611-0188');
    if ($('#mToScan')) $('#mToScan').onclick = () => scanSheet(T('ស្កេនទីតាំងទៅ', 'Scan the destination bin'), text => { if (psa) { const k = String(text).trim().toUpperCase(), o = [...$('#mTo').options].find(x => x.value.toUpperCase() === k); if (!o) { toast(T('ទីតាំងនេះមិនមែនជា PSA ទេ', 'This is not a PSA bin')); return; } $('#mTo').value = o.value; } else $('#mTo').value = text; refresh(); }, (DEMO_BINS.find(x => x.bin !== b.bin) || {}).bin);
    if ($('#mRef')) $('#mRef').addEventListener('change', e => { e.target.value = refFix(e.target.value); });
    if ($('#mFirst')) $('#mFirst').onclick = () => { $('#mRef').value = FIRST_IN; refresh(); };
    histBox($('#mRef'), isIn ? 'ref_in' : 'ref_out', refresh); histBox($('#mBatch'), 'batch', () => { m.batchUser = true; refresh(); }); if (!psa) histBox($('#mTo'), 'bin', refresh); else histBox($('#mRcv'), 'receiver', refresh);
    $('#mShortBtn').onclick = () => { $('#mShortIn').hidden = !$('#mShortIn').hidden; if (!$('#mShortIn').hidden) $('#mSp').focus(); };
    $('#mSadd').onclick = () => { const u = unit(), v = Math.round(Number($('#mSp').value)); if (!u || !(v > 0) || v >= u.ppb) { toast(T('ចំនួនរាយត្រូវតិចជាងស្តង់ដារ', 'Pcs must be less than the standard')); return; }
      m.short = (m.short || []).concat([v]); $('#mSp').value = ''; refresh(); };
    $('#mSp').onkeydown = e => { if (e.key === 'Enter') $('#mSadd').click(); };
    if (m.pre) { if ($('#mRef') && m.pre.ref) $('#mRef').value = m.pre.ref; if ($('#mTo') && m.pre.toBin) $('#mTo').value = m.pre.toBin; }
    $('#back').onclick = () => { S.view = m.from === 'card' ? 'card' : 'bin'; route(); };
    $('#mSave').onclick = () => {
      if (psa) return psaSend();
      if ($('#mRef')) $('#mRef').value = refFix($('#mRef').value);
      // Possible duplicate (question 2): warn once, the second tap saves.
      const l0 = line(), src0 = l0 || (m.pick ? { material: m.pick.material, batch: $('#mBatch').value.trim() } : null);
      if (src0 && !m.dupOk) { const sig = sigOf({ bin: b.bin, material: src0.material, batch: src0.batch, type: m.type, qty: m.qty, reference: $('#mRef') ? $('#mRef').value.trim() : ($('#mTo') ? $('#mTo').value.trim() : '') });
        const hitR = recentGet().filter(x => x.sig === sig).pop();
        if (hitR) {   // Kim, 16 Dec: same detailed pop-up as the server check (not a small box)
          const mins = Math.max(1, Math.round((Date.now() - hitR.t) / 60000)), ref0 = $('#mRef') ? $('#mRef').value.trim() : '', isIn0 = m.type === 'IN';
          const tm = new Date(hitR.t).toTimeString().slice(0, 5), mat0 = src0.material, q0 = fmtQty(m.qty) + ' ' + ((m.unit || {}).uom || '');
          const msg = T(typeLabel(m.type) + (ref0 ? ' DN ' + ref0 : '') + ' សម្ភារៈ ' + mat0 + ' ចំនួន ' + q0 + ' បានរក្សាទុករួចហើយ ' + mins + ' នាទីមុន (' + tm + ', ទីតាំង ' + b.bin + ', ទូរស័ព្ទនេះ)។',
            typeLabel(m.type) + (ref0 ? ' with DN ' + ref0 : '') + ', material ' + mat0 + ' and qty ' + q0 + ' was already saved ' + mins + ' min ago (' + tm + ', bin ' + b.bin + ', this phone).');
          dupAsk(m.type, msg, () => { m.dupOk = true; $('#mSave').click(); }); return; } }
      if ($('#mRef')) histAdd(isIn ? 'ref_in' : 'ref_out', $('#mRef').value); if ($('#mBatch')) histAdd('batch', $('#mBatch').value); if ($('#mTo')) histAdd('bin', $('#mTo').value);
      const l = line(); saveMove(l, isIn && !l, l ? null : { material: m.pick.material, batch: $('#mBatch').value.trim(), sloc: guessSloc(m.pick, ($('#mBatch') || {}).value || ''), desc: m.pick.desc, uom: m.unit.uom }); };
    if (isIn) {
      if (!S.basket || S.basket.bin !== b.bin) S.basket = { bin: b.bin, rows: [], ref: '' };
      if ($('#mRef') && !$('#mRef').value && S.basket.ref) $('#mRef').value = S.basket.ref;
      // Kim, 18 Dec: an empty bin (no stock in it yet) starts with First Time Stock In in the reference box.
      if ($('#mRef') && !$('#mRef').value && !lines.some(l => Number(l.book) > 0)) $('#mRef').value = FIRST_IN;
      // Add the current line to the basket, then start the next one (same bin and reference).
      if ($('#mAdd')) $('#mAdd').onclick = () => {
        if ($('#mRef')) $('#mRef').value = refFix($('#mRef').value);
        const l = line(), src = l || { material: m.pick.material, batch: $('#mBatch').value.trim(), sloc: guessSloc(m.pick, ($('#mBatch') || {}).value || ''), desc: m.pick.desc, uom: m.unit.uom };
        const qty = Number(m.qty), ref = $('#mRef').value.trim();
        const pl = { requestId: newId(), type: 'IN', bin: b.bin, material: src.material, batch: src.batch, sloc: src.sloc, qty: qty, reference: ref,
          remark: [$('#mRmk') ? $('#mRmk').value.trim() : '', $('#mBd').value && m.short && m.short.length ? shortTxt(m.short, (m.unit || {}).ppb) : ''].filter(Boolean).join(' · ') };
        if (!l) { pl.desc = src.desc; pl.uom = src.uom; }
        if ($('#mBd').value || $('#mPc').value) { pl.bundles = Number($('#mBd').value) || 0; pl.pieces = Number($('#mPc').value) || 0; }
        if ($('#mPost') && $('#mPost').value && $('#mPost').value !== today()) pl.postDate = $('#mPost').value;
        // Kim, 19 Dec: at most 20 lines per Submit all, so each submit stays quick and no line is lost to a timeout.
        if (S.basket.rows.length >= BK_MAX) { toast(T('ច្រើនបំផុត ' + BK_MAX + ' បន្ទាត់ក្នុងមួយដង · សូមបញ្ជាក់ទាំងអស់ជាមុន', 'Max ' + BK_MAX + ' lines per submit. Submit all first.')); return; }
        // Kim, 18 Dec: same material + batch + qty already in the basket = alert, the user decides.
        const dupRow = S.basket.rows.some(r => r.pl.bin === pl.bin && String(r.pl.material).toUpperCase() === String(pl.material).toUpperCase() && String(r.pl.batch).toUpperCase() === String(pl.batch).toUpperCase() && Number(r.pl.qty) === Number(pl.qty));
        if (dupRow && !m.basketOk) { dupAsk('IN', T('សម្ភារៈ ' + pl.material + ' បាច់ ' + pl.batch + ' ចំនួន ' + fmtQty(qty) + ' មាននៅក្នុងបញ្ជីរួចហើយ', 'Material ' + pl.material + ', batch ' + pl.batch + ', qty ' + fmtQty(qty) + ' is already in the basket.'), () => { m.basketOk = true; $('#mAdd').click(); }); return; }
        m.basketOk = false;
        S.basket.rows.push({ pl: pl, label: src.material + ' · ' + src.batch + ' · ' + fmtQty(qty) + ' ' + ((m.unit || {}).uom || '') });
        S.basket.ref = ref;
        if (ref) histAdd('ref_in', ref);
        toast(T('បានបន្ថែម', 'Added') + ' · ' + S.basket.rows.length);
        m.pick = null; m.line = -1; m.short = []; m.qty = '';
        route();
        // Kim, 18 Dec: open the batch scanner for the next line straight away.
        setTimeout(() => { const bs = $('#mBatchScan'); if (bs) bs.click(); }, 0);
      };
      const dropUns = rs => { const ids = new Set(rs.map(r => r.pl && r.pl.requestId)); S.unsaved = S.unsaved.filter(u => u.pl && !ids.has(u.pl.requestId)); unsPut(S.unsaved); unsavedBar(); };   // Kim, 22 Dec: removing a line also clears it from the red "NOT saved" list
      document.querySelectorAll('[data-bkdel]').forEach(x => { x.onclick = () => { const gone = S.basket.rows.splice(Number(x.dataset.bkdel), 1); dropUns(gone); route(); }; });
      if ($('#mClearAll')) $('#mClearAll').onclick = () => { const gone = S.basket.rows.splice(0); dropUns(gone); route(); };
      if ($('#mSubmitAll')) $('#mSubmitAll').onclick = () => {
        // Instant (Kim, 19 Dec 2026): the screen shows "saved" at once and the lines post in the background.
        // Lines the server refuses come back into the basket with the reason; a DN already saved asks once.
        const rows = S.basket.rows.slice(), total = rows.length;
        S.unsaved = S.unsaved.filter(u => !rows.some(r => r.pl.requestId === u.pl.requestId)); unsPut(S.unsaved); unsavedBar();
        S.basket = null;
        S.result = { kind: 'move', status: 'MATCH', offline: false, pending: true, title: T('ចូលស្តុក ', 'Stock IN ') + total + T(' បន្ទាត់ រួចរាល់', ' lines posted'), detail: '', docId: '' };
        S.view = 'result'; route();
        const send = async list => { if (DEMO) return list.map(x => { const o = demoMove(x.pl, null); return o && o.duplicate ? { ok: true, res: o } : (o && o.error ? { ok: false, code: o.error, message: o.message || '' } : { ok: true, res: o }); }); const outR = []; for (let i = 0; i < list.length; i += 3) { const part = list.slice(i, i + 3);
          // Kim, 19 Dec: a failed group marks only its own lines; earlier groups keep their result. Re-sent lines keep their requestId, so the server never posts them twice.
          try { const rs = (await api('moveBatch', { lines: part.map(x => x.pl), q: 1 })).results || []; rs.forEach((x, k) => { if (x && x.ok && x.res && x.res.queued && part[k]) pendAdd(part[k].pl, part[k].label); }); outR.push(...rs); }
          catch (e) { if (e.code === 'AUTH') { S.signedOut = true; route(); return null; } part.forEach(() => outR.push({ ok: false, code: e.code || 'NET', message: e.message || '' })); } }
        return outR; };
        // Lines the server skipped because it was busy are sent again (up to 3 times, a few seconds apart); nothing was saved for them.
        const sendRetry = async list => { let res = await send(list); for (let t = 0; res && t < 3; t++) { const idx = []; res.forEach((x, i) => { if (x && !x.ok && x.code === 'BUSY') idx.push(i); }); if (!idx.length) break; await sleep(2000 + Math.random() * 3000); const r2 = await send(idx.map(i => list[i])); if (!r2) return null; idx.forEach((i, k) => { res[i] = r2[k]; }); } return res; };
        const backToBasket = list => { if (!list.length) return; const ids = new Set(list.map(r => r.pl.requestId)); S.unsaved = S.unsaved.filter(u => !ids.has(u.pl.requestId)).concat(list.map(r => ({ pl: r.pl, label: r.label, msg: r.msg || '', auto: !!r.auto }))); unsPut(S.unsaved); unsavedBar(); };
        const finishUp = (savedN, failed) => {
          if (S.result && S.result.kind === 'move') { S.result.pending = false; if (failed.length) { S.result.title = T('រក្សាទុកបាន ', 'Saved ') + savedN + T(' · មិនបាន ', ' · not saved ') + failed.length; S.result.failedMsgs = failed.map(f => f.msg); } if (S.view === 'result') route(); }
          if (failed.length) { backToBasket(failed.map(f => ({ pl: f.r.pl, label: f.r.label, msg: f.msg, auto: f.auto }))); toast(failed[0].msg + ' · ' + T('បន្ទាត់នៅក្នុងបញ្ជី', 'lines are back in the basket')); if (S.view !== 'result') route(); }
          refreshQuiet();
        };
        (async () => {
          const res = await sendRetry(rows);
          if (!res) return;
          const failed = [], dups = [];
          rows.forEach((r, i) => { const x = res[i] || {}; if (x.ok) return; if (x.code === 'DN_USED') dups.push(r); else failed.push({ r: r, msg: x.message || x.code || '', auto: x.code === 'NET' || x.code === 'BUSY' }); });
          const savedN = rows.length - failed.length - dups.length;
          if (!dups.length) return finishUp(savedN, failed);
          // Same DN + material + qty already saved: one alert for those lines, the user decides (Save anyway resends them with confirmDup).
          dupAsk('IN', T(dups.length + ' បន្ទាត់ ធ្លាប់បានរក្សាទុករួចហើយ (DN + សម្ភារៈ + ចំនួន)', dups.length + ' line(s) already saved (same DN + material + qty).'), async () => {
            const again = dups.map(r => ({ pl: Object.assign({}, r.pl, { confirmDup: true, remark: [r.pl.remark, '⚠️ DN+Material+Qty again (user OK)'].filter(Boolean).join(' · ') }) }));
            const res2 = await sendRetry(again);
            if (!res2) return;
            const f2 = [];
            again.forEach((r, i) => { const x = res2[i] || {}; if (!x.ok) f2.push({ r: { pl: Object.assign({}, r.pl, { confirmDup: false }) }, msg: x.message || x.code || '', auto: x.code === 'NET' || x.code === 'BUSY' }); });
            finishUp(savedN + dups.length - f2.length, failed.concat(f2));
          }, () => { backToBasket(dups.map(r => ({ pl: r.pl, label: r.label, msg: T('DN + សម្ភារៈ + ចំនួន រក្សាទុករួចហើយ', 'DN + material + qty already saved') }))); finishUp(savedN, failed); });
        })();
      };
    }
    refresh();
    // Transfer to PSA (Kim, 30 Dec 2026): several items, photos of the goods, receiver name and signature, sent to Telegram.
    function psaHtml() {
      const bins = S.bins.filter(x => isPsaBin(x.bin) && x.bin !== b.bin).map(x => x.bin).sort();
      return `<button type="button" class="btn ghost" id="mAdd2" style="width:100%">＋ ${T('បន្ថែមមុខទំនិញមួយទៀត', 'Add another item')}</button>
        <label for="mTo">${T('ប្តូរទៅទីតាំង PSA៖', 'Move to PSA location:')}</label>
        <div class="row"><select id="mTo" class="need"><option value="">${T('— ជ្រើសរើស —', '— choose —')}</option>${bins.map(x => `<option ${m.to === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
          <button type="button" class="btn ghost shrink" id="mToScan" title="Scan">📷</button></div>
        <label>${T('រូបថតទំនិញ', 'Photos of the goods')} <span class="need-text">*</span></label>
        <div class="psaphotos" id="mPhotos"></div><input type="file" accept="image/*" multiple id="mFile" hidden>
        <label for="mRcv">${T('ឈ្មោះអ្នកទទួល', 'Receiver name')} <span class="need-text">*</span></label>
        <div class="row"><input id="mRcv" type="text" maxlength="60" autocomplete="off" value="${esc(m.rcv || '')}"></div>
        <label>${T('ហត្ថលេខាអ្នកទទួល', 'Receiver signature')} <span class="need-text">*</span></label>
        <div class="psasigbox"><canvas class="psasig locked" id="mSig"></canvas><button type="button" class="psalock" id="mSigUnlock">🔓 ${T('ដោះសោដើម្បីចុះហត្ថលេខា', 'Unlock to sign')}</button></div>
        <div class="psasig-h"><span class="muted" id="mSigHint"></span><span id="mSigTools" hidden><button type="button" class="linkbtn" id="mSigRelock">🔒 ${T('ចាក់សោ', 'Lock')}</button> <button type="button" class="linkbtn" id="mSigClear">${T('លុបហត្ថលេខា', 'Clear')}</button></span></div>`;
    }
    function psaUsed(l) { return (m.items || []).reduce((a, x) => a + (sameLine(x, l) ? x.qty : 0), 0); }
    function psaQtyBad(l, q) { return q.bad || moveBad(noStock(l) ? 'IN' : 'TRANSFER', q.qty, round3(Number(l.book) - psaUsed(l)), l.uom); }
    function psaBad(l, q) {
      if (!l && !m.items.length) return T('សូមជ្រើសរើសសម្ភារៈ', 'Choose the material');
      if (l && q.qty === '' && m.items.length) return T('បញ្ចូលចំនួន ឬជ្រើស «— ជ្រើសរើស —»', 'Enter the quantity, or set the material back to choose');
      if (l && psaQtyBad(l, q)) return psaQtyBad(l, q);
      if (!$('#mTo').value) return T('ជ្រើសរើសទីតាំង PSA', 'Choose the PSA location');
      if (!m.photos.length) return T('ថតរូបទំនិញ', 'Take a photo of the goods');
      if (!$('#mRcv').value.trim()) return T('បញ្ចូលឈ្មោះអ្នកទទួល', 'Enter the receiver name');
      if (!m.sig) return T('អ្នកទទួលត្រូវចុះហត្ថលេខា', 'The receiver must sign');
      return '';
    }
    function psaKeep() {
      m.to = $('#mTo').value; m.rcv = $('#mRcv').value; m.rmk = $('#mRmk').value;
      $('#mTo').classList.toggle('need', !m.to); $('#mRcv').classList.toggle('need', !m.rcv.trim());
      $('#mPhotos').classList.toggle('need', !m.photos.length); $('#mSig').classList.toggle('need', !m.sig);
    }
    // The line being typed, as an item (null when no line or no quantity).
    function psaCur() {
      const l = line();
      return l && m.qty !== '' && Number(m.qty) > 0 ? { material: l.material, batch: l.batch, sloc: l.sloc, desc: l.desc, uom: l.uom, qty: Number(m.qty), other: noStock(l) } : null;
    }
    function psaPaint() {
      $('#mItems').innerHTML = m.items.map((x, i) => `<div class="bk-r"><span>${esc(x.desc || x.material)}<small class="muted"> · ${esc(x.batch)}</small></span><b>${fmtQty(x.qty)} ${esc(x.uom)}</b><button type="button" class="linkbtn" data-idel="${i}" aria-label="${T('លុប', 'Remove')}">✕</button></div>`).join('');
      $('#mItems').querySelectorAll('[data-idel]').forEach(x => { x.onclick = () => { if (m.sending) return; m.items.splice(Number(x.dataset.idel), 1); psaPaint(); refresh(); }; });
      $('#mPhotos').innerHTML = m.photos.map((d, i) => `<span class="psaph"><img src="${d}" alt=""><button type="button" data-pdel="${i}" aria-label="${T('លុប', 'Remove')}">✕</button></span>`).join('')
        + (m.photos.length < 4 ? `<button type="button" class="psaadd" id="mPhotoAdd">📷<br>${T('បន្ថែម', 'Add')}</button>` : '');
      $('#mPhotos').querySelectorAll('[data-pdel]').forEach(x => { x.onclick = () => { if (m.sending) return; m.photos.splice(Number(x.dataset.pdel), 1); psaPaint(); refresh(); }; });
      if ($('#mPhotoAdd')) $('#mPhotoAdd').onclick = () => { if (!m.sending) $('#mFile').click(); };
    }
    function psaWire() {
      psaPaint();
      $('#mAdd2').onclick = () => {
        const it = psaCur(), l = line();
        if (!it || m.sending || psaQtyBad(l, { qty: m.qty })) return;
        if (m.items.length >= 19) { toast(T('ច្រើនបំផុត ២០ មុខ', 'Max 20 items')); return; }
        m.items.push(it); m.other = null; m.line = -1; m.qty = ''; m.short = []; psaKeep(); route();
      };
      $('#mFile').onchange = async e => {
        const files = [...e.target.files].slice(0, 4 - m.photos.length); e.target.value = '';
        for (const f of files) { try { const d = await shrink(f, true); if (m.photos.length < 4) m.photos.push(d); } catch (x) { toast(T('អានរូបមិនបាន', 'Could not read the photo')); } }
        if (document.body.contains($('#mPhotos'))) { psaPaint(); refresh(); }
      };
      signPad($('#mSig'));
      // Kim, 30 Dec: locked until tapped, so scrolling the screen cannot draw on the signature.
      sigOpen(false);
      $('#mSigUnlock').onclick = () => { if (!m.sending) sigOpen(true); };
      $('#mSigRelock').onclick = () => sigOpen(false);
      $('#mSigClear').onclick = () => { if (m.sending) return; m.sig = ''; signPad($('#mSig')); refresh(); };
    }
    function sigOpen(on) {
      $('#mSig').classList.toggle('locked', !on); $('#mSigUnlock').hidden = on; $('#mSigTools').hidden = !on;
      $('#mSigHint').textContent = on ? T('ចុះហត្ថលេខាដោយម្រាមដៃ', 'Sign with a finger') : '';
    }
    function signPad(c) {
      const w = c.clientWidth || 320, h = c.clientHeight || 140, g = c.getContext('2d');
      c.width = w * 2; c.height = h * 2; g.scale(2, 2);
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);   // white, so the picture reads the same in Telegram and dark mode
      g.strokeStyle = '#14213d'; g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round';
      if (m.sig) { const img = new Image(); img.onload = () => g.drawImage(img, 0, 0, w, h); img.src = m.sig; }
      let last = null, len = 0;
      const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * w / r.width, (e.clientY - r.top) * h / r.height]; };
      c.onpointerdown = e => { if (m.sending || c.classList.contains('locked')) return; e.preventDefault(); c.setPointerCapture(e.pointerId); last = at(e); };
      c.onpointermove = e => { if (!last) return; const pt = at(e); g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(pt[0], pt[1]); g.stroke(); len += Math.hypot(pt[0] - last[0], pt[1] - last[1]); last = pt; };
      c.onpointerup = c.onpointercancel = () => { if (!last) return; last = null; if (m.sig || len > 40) { m.sig = c.toDataURL('image/jpeg', 0.8); refresh(); } };   // a tap or a dot is not a signature
    }
    // Kim, 2 Jan 2027: every photo carries the receiver's signature, the date and time and the transfer number, so the
    // signature is not sent as a picture of its own. Places Kim marked: number bottom left, small signature bottom right,
    // date and time top right.
    const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
    function inkOnly(img) {   // the signature without its white margins
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4] < 150) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 <= x0 || y1 <= y0) return { c: c, x: 0, y: 0, w: c.width, h: c.height };
      const x = Math.max(0, x0 - 6), y = Math.max(0, y0 - 6);
      return { c: c, x: x, y: y, w: Math.min(c.width, x1 + 6) - x, h: Math.min(c.height, y1 + 6) - y };
    }
    async function stampPhoto(photo, sig, at, id) {
      const img = await loadImg(photo), ink = inkOnly(await loadImg(sig));
      const c = document.createElement('canvas'), w = c.width = img.width, h = c.height = img.height, g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const fs = Math.max(13, Math.round(Math.min(w, h * 0.9) * 0.042)), pad = Math.round(fs * 0.4);
      const mx = Math.round(w * 0.025), my = Math.round(h * 0.02), th = Math.round(fs * 1.2) + pad * 2;
      g.font = 'bold ' + fs + 'px monospace'; g.textBaseline = 'middle';
      const plate = (x, y, pw, ph) => { g.fillStyle = 'rgba(255,255,255,0.88)'; g.fillRect(x, y, pw, ph); };
      const text = (t, x, y) => { const tw = g.measureText(t).width + pad * 2; plate(x, y, tw, th); g.fillStyle = '#14213d'; g.fillText(t, x + pad, y + th / 2); };
      text(id, mx, h - my - th);                                             // transfer number, bottom left
      text(at, w - mx - g.measureText(at).width - pad * 2, my);              // date and time, top right
      const k = Math.min(w * 0.26 / ink.w, h * 0.09 / ink.h), sw = ink.w * k, sh = ink.h * k;   // small signature, bottom right
      plate(w - mx - sw - pad * 2, h - my - sh - pad * 2, sw + pad * 2, sh + pad * 2);
      g.globalCompositeOperation = 'multiply';
      g.drawImage(ink.c, ink.x, ink.y, ink.w, ink.h, w - mx - pad - sw, h - my - pad - sh, sw, sh);
      g.globalCompositeOperation = 'source-over';
      let out = c.toDataURL('image/jpeg', 0.6);
      if (out.length > 190000) out = c.toDataURL('image/jpeg', 0.45);
      return out;
    }
    // Transfer number and time, made once for this request so a retry stamps the same ones (same shape as the server's).
    function psaStampNew() {
      const t = new Date(Date.now() + 7 * 3600e3).toISOString();   // Phnom Penh
      const hex = ('000' + Math.floor(Math.random() * 65536).toString(16)).slice(-4).toUpperCase();
      return { id: 'TR' + t.slice(2, 19).replace(/\D/g, '') + '-' + hex, at: `${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)} ${t.slice(11, 16)}` };
    }
    // Unlike other moves this one waits for the server: the photos and signature must not be lost. The same request id is
    // used on every try, so tapping again never moves the stock twice.
    async function psaSend() {
      if (m.sending) return;
      const cur = psaCur(), items = m.items.concat(cur ? [cur] : []);
      if (!items.length) return;
      const pl = { requestId: m.requestId, bin: b.bin, toBin: m.to, lines: items.map(x => Object.assign({ material: x.material, batch: x.batch, sloc: x.sloc, qty: x.qty }, x.other ? { otherBatch: true, desc: x.desc, uom: x.uom } : {})),
        receiver: m.rcv.trim(), remark: (m.rmk || '').trim(), photos: m.photos.slice(), signature: m.sig };
      const busy = on => { m.sending = on; if (document.body.contains($('#mItems'))) { $('#mSave').disabled = on; $('#mSave').textContent = on ? T('កំពុងផ្ញើ… សូមរង់ចាំ', 'Sending… please wait') : T('បញ្ជាក់ ហើយផ្ញើទៅ Telegram', 'Confirm and send to Telegram'); } };
      busy(true);
      if (S.settings && S.settings.psaStamp) {   // only when the server takes the phone's transfer number
        try {
          m.stamp = m.stamp || psaStampNew();
          pl.photos = await Promise.all(pl.photos.map(d => stampPhoto(d, pl.signature, m.stamp.at, m.stamp.id)));
          pl.transferId = m.stamp.id; pl.stamped = 1;
        } catch (e) { pl.photos = m.photos.slice(); }   // unstamped: the server then sends the signature picture too
      }
      let out;
      try { out = DEMO ? { id: 'DEMO', sent: true, lines: pl.lines.length, toBin: pl.toBin } : await api('psaTransfer', pl); }
      catch (e) {
        busy(false);
        if (e.code === 'AUTH') { S.signedOut = true; route(); return; }
        const msg = e.code === 'NET' ? T('មិនទាន់ដឹងថាបានរក្សាទុកទេ។ កុំចាកចេញពីទំព័រនេះ ចុចប៊ូតុងម្តងទៀត។', 'Not confirmed. Stay on this screen and tap the button again.') : e.message;
        if (document.body.contains($('#mAfter'))) $('#mAfter').innerHTML = `<span class="need-text">${esc(msg)}</span>`;
        toast(msg); return;
      }
      m.sending = false;
      items.forEach(x => { [(b.lines || []), S.stock.filter(y => String(y.bin).toUpperCase() === b.bin.toUpperCase())].forEach(a => { const y = a.find(z => sameLine(z, x)); if (y && !out.duplicate) y.book = round3(Number(y.book) - x.qty); }); });
      histAdd('receiver', pl.receiver);
      psaResult(pl, out);
      refreshQuiet();
    }
    function psaResult(pl, out) {
      const detail = `${out.lines} ${T('មុខ', 'item(s)')} → ${out.toBin} · ${T('អ្នកទទួល', 'received by')} ${pl.receiver}`;
      S.result = { kind: 'move', status: out.sent ? 'MATCH' : 'SHORT', docId: out.id,
        title: out.sent ? T('ផ្ទេរទៅ PSA រួចរាល់', 'Transfer to PSA done') : T('បានរក្សាទុក តែមិនទាន់ផ្ញើទៅ Telegram', 'Saved, but NOT sent to Telegram'),
        detail: out.sent ? detail + ' · ' + T('បានផ្ញើទៅ Telegram', 'sent to Telegram') : detail + ' · ' + (out.reason || ''),
        resend: out.sent ? null : async btn => {
          btn.disabled = true; btn.textContent = T('កំពុងផ្ញើ…', 'Sending…');
          try { psaResult(pl, await api('psaTransfer', pl)); }
          catch (e) { toast(e.message); btn.disabled = false; btn.textContent = T('ផ្ញើទៅ Telegram ម្តងទៀត', 'Send to Telegram again'); }
        } };
      S.view = 'result'; route();
    }
  }

  const isPsaBin = code => { const k = String(code || '').trim().toUpperCase(); return !!k && S.bins.some(x => String(x.bin).toUpperCase() === k && String(x.group || '').trim().toUpperCase() === 'PSA'); };
  const noStock = l => !!l && !(Number(l.book) > 0);
  // Local copy of the server's moveOk guard, so an instant save never shows "posted" for a move the server will reject outright.
  function moveOkLocal(type, qty, book, uom) {
    if (!isFinite(qty) || !(qty > 0)) return T('ចំនួនត្រូវលើសពី 0', 'Quantity must be above 0.');
    if (!/^(kg|kgs|ton|t)$/i.test(String(uom || '').trim()) && Math.floor(qty) !== qty) return T('ចំនួនត្រូវជាលេខគត់', 'Quantity must be a whole number.');
    if (type !== 'IN' && qty > Number(book || 0)) return T('ចំនួនលើសពីស្តុកក្នុងទីតាំងនេះ', 'Quantity is more than the stock in this bin.');
    return '';
  }
  const balAfter = (type, qty, book) => Math.round((type === 'IN' ? Number(book || 0) + Number(qty) : Number(book || 0) - Number(qty)) * 1000) / 1000;
  // Instant save (Kim, 19 Dec 2026): show the new balance at once from the phone's own numbers, post in the background,
  // then reconcile with the server's answer or roll back if it is rejected. No waiting on the round trip.
  async function saveMove(l, isNew, fresh) {
    const b = S.bin, m = S.move, isTr = m.type === 'TRANSFER', qty = Number(m.qty);
    const src = l || fresh;
    // Wrong-bin guard (Kim, 24 Dec 2026): SAP EWM lists the bins of every batch. If it lists this batch only in OTHER bins, ask before the IN is saved.
    if (m.type === 'IN' && !m.binOk && !DEMO && S.batchBin) {
      const pre = (String(src.batch || '').trim() + '|' + String(src.material || '').trim().replace(/^0+(?=\d)/, '') + '|').toUpperCase(), me = String(b.bin).toUpperCase();
      const ks = Object.keys(S.batchBin).filter(k => k.indexOf(pre) === 0).map(k => k.slice(pre.length));
      if (ks.length && ks.indexOf(me) < 0) {
        const bg = document.createElement('div'); bg.className = 'sheet-bg';
        bg.innerHTML = `<div class="sheet dupask pulse" role="alertdialog" aria-modal="true"><div class="dupask-ic">⚠️</div>
          <h3>${T('ទីតាំងអាចខុស', 'Check the bin')}</h3>
          <p>${T('SAP EWM បង្ហាញបាច់នេះនៅ', 'SAP EWM shows this batch in')}: <b>${esc(ks.slice(0, 3).join(', '))}</b><br>${T('អ្នកកំពុងរក្សាទុកចូល', 'You are saving it IN to')}: <b>${esc(b.bin)}</b></p>
          <div class="dupask-btns"><button type="button" class="btn ghost" data-no>${T('បោះបង់ ពិនិត្យម្តងទៀត', 'Cancel, check the bin')}</button><button type="button" class="btn warn" data-yes>${T('ទីតាំងនេះត្រឹមត្រូវ', 'This bin is right')}</button></div></div>`;
        bg.onclick = e => { if (e.target === bg || e.target.closest('[data-no]')) bg.remove(); else if (e.target.closest('[data-yes]')) { bg.remove(); m.binOk = true; saveMove(l, isNew, fresh); } };
        document.body.appendChild(bg); return;
      }
    }
    const pl = { requestId: m.requestId, type: m.type, bin: b.bin, material: src.material, batch: src.batch, sloc: src.sloc, qty: qty,
      reference: $('#mRef') ? $('#mRef').value.trim() : '',   // Remark box (Kim, 14 Dec 2026: e.g. Sale Return) + short bundles
      remark: [$('#mRmk') ? $('#mRmk').value.trim() : '', $('#mBd').value && m.short && m.short.length ? shortTxt(m.short, (m.unit || {}).ppb) : ''].filter(Boolean).join(' · ') };
    const other = (m.type === 'OUT' || isTr) && noStock(l);
    if (isNew || other) { pl.desc = src.desc; pl.uom = src.uom; }
    if (other) pl.otherBatch = true;
    if ($('#mBd').value || $('#mPc').value) { pl.bundles = Number($('#mBd').value) || 0; pl.pieces = Number($('#mPc').value) || 0; }
    if (isTr) pl.toBin = $('#mTo').value.trim();
    if (m.dupOk && pl.reference && !isTr) { pl.confirmDup = true; pl.remark = [pl.remark, '⚠️ DN+Material+Qty again (user OK)'].filter(Boolean).join(' · '); }   // already said Save anyway to the phone's own warning: don't ask twice
    if (!isTr && $('#mPost') && $('#mPost').value && $('#mPost').value !== today()) pl.postDate = $('#mPost').value;   // late entry (Kim, 7 Dec 2026)
    const action = isTr ? 'transfer' : 'move';
    const uom = (m.unit || {}).uom || (l ? l.uom : src.uom) || '';
    // Hard blocks checked up front, so "posted" is never shown for a move the server would refuse.
    const guard = moveOkLocal(other ? 'IN' : m.type, qty, l ? Number(l.book) : 0, uom);
    if (guard) { toast(guard); return; }
    if (isTr && pl.toBin.toUpperCase() === b.bin.toUpperCase()) { toast(T('ទីតាំងទៅ ត្រូវខុសពីទីតាំងដើម', 'The destination bin must be different.')); return; }
    if (l && l === m.other) { b.lines = (b.lines || []).concat([l]); m.other = null; }
    recentAdd({ sig: sigOf({ bin: b.bin, material: src.material, batch: src.batch, type: m.type, qty: m.qty, reference: pl.reference || pl.toBin || '' }) });

    const showResult = (detail, pending, offline, docId) => { S.result = { kind: 'move', status: 'MATCH', offline: !!offline, pending: !!pending, title: typeLabel(m.type) + ' ' + T('រួចរាល់', 'posted'), detail: detail, docId: docId || '' }; S.view = 'result'; route(); };
    const detailOf = (bal, toBal, u) => { u = u || uom; return `${fmtQty(qty)} ${u} · ${T('សមតុល្យថ្មី', 'New balance')}: ${fmtQty(bal)} ${u}` + (isTr && toBal != null ? ` · ${pl.toBin}: ${fmtQty(toBal)} ${u}` : ''); };

    if (DEMO) { const out = demoMove(pl, l) || {}; if (l) l.book = out.balance; showResult(detailOf(out.balance, out.toBalance), false, false, out.id); return; }

    const sLine = S.stock.find(x => String(x.bin).toUpperCase() === b.bin.toUpperCase() && sameLine(x, src));
    const oldBook = l ? l.book : null, oldS = sLine ? sLine.book : null;
    const expBal = balAfter(m.type, qty, l ? Number(l.book) : 0);
    const dst = isTr ? S.stock.find(x => String(x.bin).toUpperCase() === pl.toBin.toUpperCase() && sameLine(x, src)) : null;
    const expTo = isTr ? (dst ? Number(dst.book) : 0) + qty : null;
    const applyExp = () => { if (l) l.book = expBal; if (sLine) sLine.book = expBal; };
    const revert = () => { if (l && oldBook != null) l.book = oldBook; if (sLine && oldS != null) sLine.book = oldS; };
    const toForm = () => { S.result = null; S.view = m.from === 'card' ? 'card' : 'bin'; route(); };
    applyExp();
    S.lastMove = { id: '', bin: b.bin, at: Date.now(), text: `${typeLabel(m.type)} ${fmtQty(qty)} ${uom}` };
    showResult(detailOf(expBal, expTo), true, false, '');

    const post = async pl2 => {
      let out;
      try { out = await api(action, pl2); }
      catch (e) {
        if (e.code === 'NET') { saveQueue(queue().concat([{ action: action, payload: pl2 }])); if (S.result && S.result.kind === 'move') { S.result.pending = false; S.result.offline = true; S.result.detail = ''; if (S.view === 'result') route(); } return; }
        revert();
        if (e.code === 'AUTH') { S.signedOut = true; route(); return; }
        // Kim, 16 Dec: DN + Material + Qty seen before = warning pop-up, the user decides (no hard block).
        if (e.code === 'DN_USED' || /DN_USED/.test(e.message || '')) { const msg = String(e.message || '').replace(/^DN_USED:\s*/, '');
          toForm();
          dupAsk(m.type, msg, () => { pl2.confirmDup = true; pl2.remark = [pl2.remark, '⚠️ DN+Material+Qty again (user OK)'].filter(Boolean).join(' · '); applyExp(); S.lastMove = { id: '', bin: b.bin, at: Date.now(), text: `${typeLabel(m.type)} ${fmtQty(qty)} ${uom}` }; showResult(detailOf(expBal, expTo), true, false, ''); post(pl2); });
          return; }
        toast(e.message); toForm(); return;
      }
      if (out.queued) {   // accepted: the server posts it from its queue in a moment; the phone keeps the new balance and checks later
        pendAdd(pl2, typeLabel(m.type) + ' ' + src.material + ' · ' + src.batch + ' · ' + fmtQty(qty));
        if (S.lastMove) S.lastMove.rid = pl2.requestId;
        if (S.result && S.result.kind === 'move') { S.result.pending = false; S.result.detail = detailOf(expBal, expTo); if (S.view === 'result') route(); }
        return;
      }
      if (out.id && !out.duplicate) S.lastMove = { id: out.id, bin: b.bin, at: Date.now(), text: `${typeLabel(m.type)} ${fmtQty(qty)} ${out.uom || uom}` };
      if (out.balance != null) { if (l) l.book = out.balance; if (sLine) sLine.book = out.balance; }
      if (S.result && S.result.kind === 'move') { S.result.pending = false; if (out.id) S.result.docId = out.id; S.result.detail = detailOf(out.balance, isTr ? out.toBalance : null, out.uom || uom); if (S.view === 'result') route(); }
      refreshQuiet();
    };
    if (action === 'move') pl.q = 1;   // Kim, 24 Dec: saved through the server queue, so a busy server never makes this phone wait
    post(pl);
  }
  // ⚠️ pop-up when DN + Material + Qty was already received/issued (Kim, 16 Dec 2026): Cancel or Save anyway.
  function mbAsk(n, onYes) {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet dupask pulse" role="alertdialog" aria-modal="true">
      <div class="dupask-ic">📋</div>
      <h3>${T(n + ' បន្ទាត់នៅតែជាលេខបំពេញស្វ័យប្រវត្តិ', n + ' line' + (n > 1 ? 's are' : ' is') + ' still the auto-filled number')}</h3>
      <p class="muted">${T('តើអ្នកបានរាប់ ហើយចំនួនដូចគ្នាឬទេ? បើមិនទាន់ទេ សូមត្រឡប់ទៅរាប់។', 'Did you count it and is it the same? If not, go back and count.')}</p>
      <div class="dupask-btns"><button type="button" class="btn ghost" data-no>${T('ត្រឡប់ទៅពិនិត្យ', 'Check again')}</button><button type="button" class="btn ok" data-yes>${T('បាទ ដូចគ្នា', 'Yes, counted the same')}</button></div></div>`;
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-no]')) bg.remove(); else if (e.target.closest('[data-yes]')) { bg.remove(); onYes(); } };
    document.body.appendChild(bg);
  }
  function dupAsk(type, msg, onYes, onNo) {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    const isIn = type === 'IN';
    bg.innerHTML = `<div class="sheet dupask pulse" role="alertdialog" aria-modal="true">
      <div class="dupask-ic">⚠️</div>
      <h3>${isIn ? T('DN + សម្ភារៈ + ចំនួន នេះបានទទួលរួចហើយ', 'This DN + Material + Qty was already received') : T('DN + សម្ភារៈ + ចំនួន នេះបានចេញរួចហើយ', 'This DN + Material + Qty was already issued')}</h3>
      <p>${esc(msg)}</p>
      <p class="muted">${T('ពិនិត្យមុនពេលរក្សាទុក។ បើជាការដឹកជញ្ជូនថ្មីពិតប្រាកដ ចុច «នៅតែរក្សាទុកដដែរ»។', 'Please check before saving. If this really is a new delivery, tap Save anyway.')}</p>
      <div class="dupask-btns"><button type="button" class="btn ghost" data-no>${T('បោះបង់', 'Cancel')}</button><button type="button" class="btn warn" data-yes>${T('នៅតែរក្សាទុកដដែរ', 'Save anyway')}</button></div></div>`;
    const close = () => bg.remove();
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-no]')) { close(); if (onNo) onNo(); } else if (e.target.closest('[data-yes]')) { close(); onYes(); } };
    document.body.appendChild(bg);
  }
  // Fresh data from the server without leaving the current screen.
  function refreshQuiet() {
    if (DEMO) return;
    api('boot').then(bt => { useBoot(bt); put(CACHE_KEY, JSON.stringify(bt)); if (S.bin) { const nb = localBin(S.bin.bin.toUpperCase()); if (nb) S.bin = nb; } }).catch(() => {});
  }

  // Demo mode: the same checks and postings, kept in memory only.
  function demoDash() {
    const today = dAgo(0), t = DEMO_LEDGER.filter(r => r.date === today);
    return { bins: DEMO_BINS.length, lines: DEMO_STOCK.length, inToday: t.filter(r => r.type === 'IN').length, outToday: t.filter(r => r.type === 'OUT').length,
      transferToday: t.filter(r => r.type === 'TRANSFER OUT').length, recent: DEMO_LEDGER.slice(-10).reverse() };
  }
  const demoLine = (bin, l) => DEMO_STOCK.find(x => x.bin.toUpperCase() === String(bin).toUpperCase() && sameLine(x, l));
  const demoLog = (type, bin, l, qtyIn, qtyOut, balance, pl, otherBin, idPrefix) => {
    const now = new Date(), d = dAgo(0), id = idPrefix + d.slice(2).replace(/-/g, '') + '-' + String(DEMO_LEDGER.length + 1).padStart(4, '0');
    DEMO_LEDGER.push({ id: id, requestId: pl.requestId, date: d, time: now.toTimeString().slice(0, 5), type: type, bin: bin, material: l.material, desc: l.desc, batch: l.batch, sloc: l.sloc, uom: l.uom,
      qtyIn: qtyIn, qtyOut: qtyOut, balance: balance, reference: pl.reference || '', remark: pl.remark || '', otherBin: otherBin || '', user: 'demo@isi' });
    return id;
  };
  function demoMove(pl, l) {
    if (DEMO_LEDGER.some(r => r.requestId === pl.requestId)) return { duplicate: true, balance: l ? l.book : 0 };
    if ((pl.type === 'OUT' || pl.type === 'IN') && pl.reference && !pl.confirmDup) { const N = v => String(v || '').trim().toUpperCase(), r0 = N(pl.reference).replace(/^0+/, ''), revd = {}; DEMO_LEDGER.forEach(r => { if (r.reverses) revd[r.reverses] = 1; });
      const mat = N(l ? l.material : pl.material), q = Math.round(Number(pl.qty) * 1000);
      const hit = DEMO_LEDGER.find(r => r.type === pl.type && N(r.reference).replace(/^0+/, '') === r0 && N(r.material) === mat && Math.round(Number(pl.type === 'IN' ? r.qtyIn : r.qtyOut) * 1000) === q && !revd[r.id]);
      if (hit) throw Object.assign(new Error(T('ស្តុក' + (pl.type === 'IN' ? 'ចូល' : 'ចេញ') + ' DN ' + pl.reference + ' សម្ភារៈ ' + mat + ' ចំនួន ' + pl.qty + ' បានរក្សាទុករួចហើយ (' + hit.date + ' ' + hit.time + ', ទីតាំង ' + hit.bin + ', ' + hit.user + ')។',
        'Stock ' + pl.type + ' with DN ' + pl.reference + ', material ' + mat + ' and qty ' + pl.qty + ' was already saved (' + hit.date + ' ' + hit.time + ', bin ' + hit.bin + ', ' + hit.user + ').')), { code: 'DN_USED' }); }
    const isTr = pl.type === 'TRANSFER', to = isTr ? pl.toBin.trim().toUpperCase() : '';
    if (isTr && !DEMO_BINS.some(x => x.bin === to)) throw Object.assign(new Error(T('រកមិនឃើញទីតាំងទៅ', 'Destination bin not found')), { code: 'NOBIN' });
    let s = l ? demoLine(pl.bin, l) : null;
    if (!s) {
      const known = DEMO_STOCK.find(x => x.material.toUpperCase() === String(pl.material).toUpperCase());
      s = { bin: pl.bin, material: known ? known.material : pl.material, desc: known ? known.desc : (pl.desc || pl.material), batch: pl.batch, sloc: pl.sloc, uom: known ? known.uom : (pl.uom || 'KG'), pcsPerBundle: known ? known.pcsPerBundle : 1, book: 0 };
      DEMO_STOCK.push(s); S.bin.lines.push(Object.assign({}, s));
    }
    const bal = round3(pl.type === 'IN' ? s.book + pl.qty : s.book - pl.qty);
    let id, toBal;
    if (isTr) {
      let d = demoLine(to, s);
      if (!d) { d = Object.assign({}, s, { bin: to, book: 0 }); DEMO_STOCK.push(d); }
      toBal = round3(d.book + pl.qty); d.book = toBal;
      id = demoLog('TRANSFER OUT', pl.bin, s, 0, pl.qty, bal, pl, to, 'TR');
      demoLog('TRANSFER IN', to, d, pl.qty, 0, toBal, { reference: pl.reference, remark: pl.remark }, pl.bin, 'TR');
    } else id = demoLog(pl.type, pl.bin, s, pl.type === 'IN' ? pl.qty : 0, pl.type === 'IN' ? 0 : pl.qty, bal, pl, '', pl.type);
    s.book = bal;
    const cur = (S.bin.lines || []).find(x => sameLine(x, s)); if (cur) cur.book = bal;
    S.bins = demoBinList();
    return { id: id, balance: bal, uom: s.uom, toBin: to, toBalance: toBal };
  }

  // Typed counts are kept on the phone until the bin is submitted (Kim, 25 Dec 2026), with the batches added as not listed.
  // Kim, 27 Dec 2026 (during the count): "if app refresh make sure the data being scanned is not lost". Quantities are already
  // kept per bin (below). Also kept: codes read by the open camera before Done, and which bin was being counted.
  const SCAN_KEY = 'sc_cscan', VIEW_KEY = 'sc_cview';
  const scanGet = () => { const d = jget(SCAN_KEY, null); return d && Date.now() - d.at < 43200000 ? d : null; };
  function scanKeep(bin, codes, qty) {
    let d = scanGet(); if (!d || d.bin !== bin) d = { bin: bin, codes: [], qty: {} };
    codes.forEach(c => { if (d.codes.indexOf(c) < 0) d.codes.push(c); });
    Object.assign(d.qty, qty || {}); d.at = Date.now(); put(SCAN_KEY, JSON.stringify(d));
  }
  function scanOnly(codes) { const d = scanGet(); if (d) { d.codes = d.codes.filter(c => codes.indexOf(c) >= 0); put(SCAN_KEY, JSON.stringify(d)); } }
  function scanDrop(code) { const d = scanGet(); if (d) scanOnly(d.codes.filter(c => c !== code)); }
  // Read once when the page opens: what was on screen before the reload.
  let resumeView = jget(VIEW_KEY, null), leftScans = scanGet();
  function resumeCount() {
    const v = resumeView; resumeView = null;
    if (!v || Date.now() - v.at > 7200000 || S.view !== 'home') return;
    const b = localBin(String(v.bin).toUpperCase()); if (!b) return;
    S.bin = b; S.view = 'bin'; route(); S.mode = 'count'; S.view = 'count'; route();
  }

  const DRAFT_KEY = 'sc_cdraft';
  const draftKey = l => [l.material, l.batch, l.sloc].join('|').toUpperCase();
  const draftGet = bin => { const d = jget(DRAFT_KEY, {})[String(bin).toUpperCase()]; return d && Date.now() - d.at < 43200000 ? d : { at: Date.now(), lines: {}, extra: [] }; };
  const draftPut = (bin, d) => { const all = jget(DRAFT_KEY, {}); d.at = Date.now(); all[String(bin).toUpperCase()] = d; put(DRAFT_KEY, JSON.stringify(all)); };
  const draftClear = bin => { const all = jget(DRAFT_KEY, {}); delete all[String(bin).toUpperCase()]; put(DRAFT_KEY, JSON.stringify(all)); };

  // A quantity typed in the scan pop-up (Kim, 26 Dec 2026) goes straight into that line's count.
  function setQty(bin, key, uom, n) {
    if (!(n > 0) || (!isKg(uom) && !Number.isInteger(n))) return;
    const d = draftGet(bin), v = {}; v[isKg(uom) ? 'kg' : 'pieces'] = String(n);
    d.lines[key] = { v: v, dt: '', short: [], rem: '' };
    draftPut(bin, d);
  }
  // A batch found in the bin that is not on its list becomes a line with book 0. `fill` / `from`: its quantity and bin in Stock On Hand.
  function putFound(p, bv, fill, from) {
    const b = S.bin, lot = (S.stock || []).find(l => sameLot(l, p.material, bv)) || (b.lines || [])[0] || {};
    const code = v => String(v || '').trim().replace(/^0+(?=\d)/, '').toUpperCase(), sameMat = (S.stock || []).find(l => !l.extra && code(l.material) === code(p.material) && l.uom && Number(l.book) > 0);   // unit as the stock list has it (coils are KG; the product list often has none)
    // Kim, 27 Dec 2026: "the sloc should be I111": where SAP has stock in this bin, else where it has most of this batch or material.
    const mainSloc = L => { const q = {}; L.forEach(l => { if (l.sloc && Number(l.book) > 0) q[l.sloc] = (q[l.sloc] || 0) + Number(l.book); }); return Object.keys(q).sort((x, y) => q[y] - q[x])[0]; };
    const sloc = mainSloc(b.lines || []) || mainSloc((S.stock || []).filter(l => sameLot(l, p.material, bv))) || mainSloc((S.stock || []).filter(l => code(l.material) === code(p.material))) || lot.sloc || '1021';
    const line = { bin: b.bin, material: p.material, desc: p.desc, batch: bv, sloc: sloc, uom: (sameMat && sameMat.uom) || p.uom || (S.uomOf || {})[String(p.material).toUpperCase()] || 'PC',
      pcsPerBundle: Number(p.ppb) || 1, kgPerPc: Number(p.kg) || 0, book: 0, extra: true };
    if (fill > 0) { line.fill = fill; line.from = from; }
    const d = draftGet(b.bin);
    const same = (b.lines || []).concat(d.extra).find(l => draftKey(l) === draftKey(line));
    if (same) d.pick = (d.pick || []).concat([draftKey(same)]); else d.extra.push(line);
    draftPut(b.bin, d);
    const typedQty = (S.popQty || {})[String(bv).toUpperCase()];
    if (typedQty) setQty(b.bin, draftKey(line), (same || line).uom, typedQty);
    return draftKey(line);
  }
  function addFound(p, bv, fill, from) { S.gotoLine = putFound(p, bv, fill, from); route(); }
  // The one product a batch belongs to, and the quantity if Stock On Hand has it in just one place; null when it must be asked.
  function lookupBatch(batch) {
    const nk = v => String(v || '').trim().replace(/^0+(?=\d)/, '').toUpperCase(), bt = String(batch || '').trim().toUpperCase();
    const other = (S.stock || []).filter(l => String(l.batch || '').trim().toUpperCase() === bt);
    const mats = {};
    (S.batches || []).forEach(x => { if (String(x[0]).trim().toUpperCase() === bt) mats[nk(x[1])] = 1; });
    other.forEach(l => { mats[nk(l.material)] = 1; });
    const found = Object.keys(mats), p = found.length === 1 && (S.products || []).find(x => nk(x.material) === found[0]);
    if (!p) return null;
    const one = other.length === 1 && Number(other[0].book) > 0 ? other[0] : null;
    return { p, fill: one ? Number(one.book) : 0, from: one ? one.bin : '' };
  }
  // Products whose code or description holds every typed word (Kim, 26 Dec 2026).
  function prodSearch(text) {
    const w = String(text || '').trim().toUpperCase().replace(/×/g, 'X').split(/\s+/).filter(Boolean);
    return w.length ? (S.products || []).filter(p => { const t = (p.material + ' ' + (p.desc || '')).toUpperCase().replace(/×/g, 'X'); return w.every(x => t.indexOf(x) >= 0); }) : [];
  }
  // A scanned batch that is known for one material is added at once, with no questions (Kim, 25 Dec).
  function addScanned(batch) {
    askBatches().then(() => {
      const f = lookupBatch(batch);
      if (!f) return addExtra(batch);
      addFound(f.p, batch, f.fill, f.from);
    });
  }
  // Way A (Kim, 25 Dec): the camera stays open for one batch after another; Done adds them all at once.
  function scanMany(describe, onDone, skip, qtyOf) {
    stopScan();
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet smsheet"><div class="sheet-top"><b>${T('ស្កេនបាច់បន្តបន្ទាប់', 'Scan batches one after another')}</b><button type="button" class="icon-btn dark" data-close aria-label="Close">✕</button></div>
      <div class="qr-view"><video playsinline muted></video><div class="qr-frame"></div></div><p class="muted center" data-msg>${T('ដាក់កូដក្នុងប្រអប់', 'Hold the code inside the square')}</p>
      <div class="smany"></div><button type="button" class="btn big ok" data-done>✓ ${T('រួចរាល់', 'Done')} (<span>0</span>)</button></div>`;
    let on = true, stream = null, timer = 0, asking = false;
    const got = [], qty = {};
    // SAP has nothing for this batch: ask the quantity now, then carry on scanning.
    const askQty = (t, row) => {
      asking = true;
      const pop = document.createElement('div');
      pop.className = 'qtypop';
      pop.innerHTML = `<form><b>${esc(t)}</b><span class="muted">${esc(describe(t))}</span><label>${T('ចំនួនរាប់បាន', 'Counted quantity')}<input inputmode="decimal" autocomplete="off"></label>
        <button type="submit" class="btn big ok">OK</button><button type="button" class="btn ghost" data-skip>${T('រំលង', 'Skip')}</button></form>`;
      const end = () => { pop.remove(); asking = false; };
      pop.querySelector('form').onsubmit = e => {
        e.preventDefault();
        const n = Number(pop.querySelector('input').value.replace(/,/g, '').trim());
        if (!(n > 0)) return pop.querySelector('input').focus();
        qty[t] = n; scanKeep(S.bin.bin, [], qty); row.insertAdjacentHTML('beforeend', ` · <b>${T('រាប់បាន', 'Counted')}: ${fmtQty(n)}</b>`); end();
      };
      pop.querySelector('[data-skip]').onclick = e => { e.stopPropagation(); end(); };
      bg.appendChild(pop);
      pop.querySelector('input').focus();
    };
    const close = () => { on = false; clearTimeout(timer); if (stream) stream.getTracks().forEach(x => x.stop()); bg.remove(); };
    const take = text => {
      const t = String(text).trim();
      if (!t || asking || skip(t.toUpperCase()) || got.some(x => x.toUpperCase() === t.toUpperCase())) return;
      got.push(t); scanBeep(); scanKeep(S.bin.bin, [t]);
      bg.querySelector('.smany').insertAdjacentHTML('afterbegin', `<p><b>${esc(t)}</b> <span class="muted">${esc(describe(t))}</span>${qtyOf && qtyOf(t) ? `<br><b>${esc(qtyOf(t))}</b>` : ''}</p>`);
      bg.querySelector('[data-done] span').textContent = got.length;
      if (qtyOf && /^SAP: 0( |$)/.test(qtyOf(t))) askQty(t, bg.querySelector('.smany p'));
    };
    // ✕ keeps what was already scanned, the same as Done.
    bg.onclick = e => { if (e.target === bg || e.target.closest('[data-close]') || e.target.closest('[data-done]')) { close(); if (got.length) onDone(got, qty); } };
    document.body.appendChild(bg);
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (!on) { stream.getTracks().forEach(x => x.stop()); return; }
        const video = bg.querySelector('video');
        video.srcObject = stream; await video.play();
        const ok2 = twice();
        const tick = async () => {
          if (!on) return;
          if (asking) { timer = setTimeout(tick, 200); return; }
          const text = ok2(await decodeQr(video).catch(() => ''));
          if (text) take(text);
          timer = setTimeout(tick, 60);
        };
        tick();
      } catch (e) { bg.querySelector('.qr-view').hidden = true; bg.querySelector('[data-msg]').textContent = T('មិនអាចបើកកាមេរ៉ាបានទេ។ សូមវាយកូដ។', 'Cannot open the camera. Please type the code.'); }
    })();
  }
  // Batch unknown or on several materials: pick the material by hand.
  function addExtra(batch, material, words) {
    askBatches().then(() => {
      const b = S.bin, nk = v => String(v || '').trim().replace(/^0+(?=\d)/, '').toUpperCase(), bt = String(batch || '').trim().toUpperCase();
      const mats = {};
      (S.batches || []).forEach(x => { if (bt && String(x[0]).trim().toUpperCase() === bt) mats[nk(x[1])] = 1; });
      (S.stock || []).forEach(l => { if (bt && String(l.batch || '').trim().toUpperCase() === bt) mats[nk(l.material)] = 1; });
      const found = Object.keys(mats);
      const bg = document.createElement('div');
      bg.className = 'sheet-bg';
      bg.innerHTML = `<div class="sheet"><div class="sheet-top"><b>${bt ? T('បាច់មិនមានក្នុងបញ្ជី', 'Batch not in this list') + ' · ' + esc(String(batch).trim()) : T('សម្ភារៈមិនមានក្នុងបញ្ជី', 'Material not in this list')} · ${esc(b.bin)}</b><button type="button" class="icon-btn dark" data-close aria-label="Close">✕</button></div>
        <div class="xrow"><label>${T('កូដ ឬឈ្មោះសម្ភារៈ', 'Material code or description')}<input type="text" id="xMat" autocomplete="off" value="${esc(words || material || (found.length === 1 ? found[0] : ''))}"></label><button type="button" class="btn ghost" id="xScanMat" aria-label="${T('ស្កេនកូដសម្ភារៈ', 'Scan material code')}">📷</button></div>
        <div class="xpicks" id="xHits"></div>
        ${found.length > 1 && !material ? `<p class="muted">${T('លេខបាច់នេះមានលើសម្ភារៈ ' + found.length + ' · ចុចជ្រើសមួយ', 'This batch number is on ' + found.length + ' products. Tap yours.')}</p><div class="xpicks">${found.map(m => {
          const p = (S.products || []).find(x => nk(x.material) === m), l = (S.stock || []).find(x => nk(x.material) === m && String(x.batch || '').trim().toUpperCase() === bt);
          return `<button type="button" class="btn ghost xpick" data-m="${esc(m)}"><b>${esc(p ? p.desc : m)}</b><small>${esc(m)}${l ? ' · ' + esc(l.bin) + ' · ' + fmtQty(l.book) + ' ' + esc(l.uom) : ''}</small></button>`; }).join('')}</div>` : ''}
        <p class="muted" id="xDesc"></p>
        <button type="button" class="btn big" id="xAdd">${T('បន្ថែមទៅការរាប់', 'Add to this count')}</button></div>`;
      document.body.appendChild(bg);
      const q = id => bg.querySelector(id);
      const prod = () => (S.products || []).find(p => nk(p.material) === nk(q('#xMat').value));
      const show = () => {
        const p = prod(), v = q('#xMat').value.trim(), hits = p || v.length < 2 ? [] : prodSearch(v);
        q('#xHits').innerHTML = hits.slice(0, 20).map(x => `<button type="button" class="btn ghost xpick" data-hit="${esc(x.material)}"><b>${esc(x.desc)}</b><small>${esc(x.material)}</small></button>`).join('')
          + (hits.length > 20 ? `<p class="muted">${T('វាយបន្ថែម ដើម្បីបង្រួម', 'Type more to narrow the ' + hits.length + ' matches.')}</p>` : '');
        q('#xHits').querySelectorAll('[data-hit]').forEach(x => { x.onclick = () => { q('#xMat').value = x.dataset.hit; show(); }; });
        q('#xDesc').textContent = p ? p.desc : v && !hits.length ? T('រកមិនឃើញ', 'Nothing found in the product list') : ''; q('#xAdd').disabled = !p; };
      q('#xMat').oninput = show; show();
      bg.querySelectorAll('.xpick[data-m]').forEach(x => { x.onclick = () => { q('#xMat').value = x.dataset.m; bg.querySelectorAll('.xpick').forEach(y => y.classList.toggle('blue', y === x)); bg.querySelectorAll('.xpick').forEach(y => y.classList.toggle('ghost', y !== x)); show(); }; });
      q('#xScanMat').onclick = () => scanSheet(T('ស្កេនកូដសម្ភារៈ', 'Scan the material code'), text => { q('#xMat').value = String(text).trim(); show(); bg.querySelectorAll('.xpick').forEach(y => { const on = nk(y.dataset.m) === nk(text); y.classList.toggle('blue', on); y.classList.toggle('ghost', !on); }); }, '');
      // Codes still waiting from the open camera are asked one after another, so none is lost.
      const left = S.askQ && S.askQ.bin === b.bin ? S.askQ.list.length : 0;
      if (left) q('.sheet-top b').insertAdjacentText('beforeend', ' · ' + T('នៅសល់ ' + left, left + ' more'));
      bg.onclick = e => { if (!e.target.closest('[data-close]')) return; bg.remove(); scanDrop(batch); if (S.askQ && S.askQ.bin === b.bin && S.askQ.list.length) addExtra(S.askQ.list.shift()); };
      q('#xAdd').onclick = () => {
        // Kim, 26 Dec 2026: no batch box. The scanned batch is kept; without one the material code is used, as SAP lists such items.
        const p = prod(), bv = String(batch || '').trim() || String(p.material);
        const at = (S.stock || []).filter(l => sameLot(l, p.material, bv) && Number(l.book) > 0);
        bg.remove(); scanDrop(batch); addFound(p, bv, at.length === 1 ? Number(at[0].book) : 0, at.length === 1 ? at[0].bin : '');
      };
    });
  }

  // Count or Out: a table of every SKU line in the bin, one submit.
  function lineScreen(mode) {
    let b = S.bin;
    const isCount = mode === 'count';
    if (isCount) {   // lines added as not listed stay on the screen
      const have = new Set((b.lines || []).map(draftKey));
      b.lines = (b.lines || []).concat(draftGet(b.bin).extra.filter(l => !have.has(draftKey(l))));
      askBatches();
    }
    // Kim, 25 Dec 2026: the count is physical, so a line shows only after its batch is scanned or typed (also keeps big bins fast).
    // Kim, 26 Dec 2026: everyone picks Camera (stays open, many scans) or List (tick each line). Camera unless List was chosen.
    const way = isCount && localStorage.getItem('sc_way') === 'list' ? 'list' : 'cam';
    const allLines = b.lines || [], big = isCount && !(way === 'list' && allLines.length <= 100);
    if (isCount) {
      if (big) { const d = draftGet(b.bin), on = new Set((d.pick || []).concat(Object.keys(d.lines), d.extra.map(draftKey)));
        b = Object.assign({}, b, { lines: allLines.filter(l => on.has(draftKey(l))) }); }
      S.countLines = b.lines;
    }
    // Kim, 19 Dec: each count line gets its own colour box, so lines are easy to tell apart.
    const LINE_CLR = ['#2563eb', '#16a34a', '#f97316', '#9333ea', '#dc2626', '#0891b2'];
    const rows = (b.lines || []).map((l, i) => isCount
      ? `<div class="cline" data-line="${i}" style="--lc:${LINE_CLR[i % LINE_CLR.length]}">
        <div class="ctop"><button type="button" class="chead" data-fold><span class="cdesc">${esc(l.desc)}</span><span class="ccode">${esc(l.material)} <span class="muted">Batch: ${esc(l.batch)}</span>${l.extra ? ` <b class="out">${T('មិនមានក្នុងបញ្ជី', 'Not in list')}</b>` : ''}</span><i aria-hidden="true">▾</i></button>${big || l.extra ? `<button type="button" class="cdel" data-del="${i}" aria-label="${T('លុបការស្កេននេះ', 'Delete this scan')}">✕</button>` : ''}</div>
        ${way === 'list' && !l.extra && Number(l.book) > 0 ? `<button type="button" class="btn ghost ctick" data-tick="${i}">✓ ${T('ឃើញ', 'Seen')} · ${fmtQty(l.book)} ${esc(l.uom)}</button>` : ''}
        <div class="seg cmode"><button type="button" data-i="${i}" data-mode="good" class="on">✅ ${T('ល្អ', 'Good')}</button><button type="button" data-i="${i}" data-mode="dmg">⚠️ ${T('ខូច', 'Damaged')} <b></b></button></div>
        <div class="seg cbox">
          <button type="button" data-i="${i}" data-box="bundles"><span>${T('បាច់', 'Bundle')}</span> <b></b></button>
          <button type="button" data-i="${i}" data-box="kg"><span>Kg</span> <b></b></button>
          <button type="button" data-i="${i}" data-box="pieces"><span>${T('រាយ', 'Pcs')}</span> <b></b></button></div>
        <input type="hidden" data-i="${i}" data-f="bundles"><input type="hidden" data-i="${i}" data-f="kg"><input type="hidden" data-i="${i}" data-f="pieces">
        <input type="hidden" data-i="${i}" data-f="dbundles"><input type="hidden" data-i="${i}" data-f="dkg"><input type="hidden" data-i="${i}" data-f="dpieces">
        <div class="cdmg" data-dm="${i}" hidden><span class="muted">${T('ប្រភេទខូច', 'Damage type')}</span>${DMG.map(d => `<button type="button" class="chip" data-i="${i}" data-dt="${esc(d[0])}">${esc(T(d[1], d[0]))}</button>`).join('')}</div>
        <div class="cextra">${Number(l.pcsPerBundle) > 1 ? `<div class="shortbox"><button type="button" class="linkbtn" data-short="${i}">✂️ ${T('បាច់ខ្វះ?', 'Short bundle?')}</button>
          <div class="shortin" data-sb="${i}" hidden><span class="muted">${T('ស្តង់ដារ', 'Standard')} ${fmtQty(l.pcsPerBundle)} ${T('រាយ/បាច់', 'pcs/bundle')}</span><div class="row"><input type="number" inputmode="numeric" min="1" data-sp="${i}" placeholder="${T('ចំនួនរាយក្នុងបាច់នេះ', 'pcs in this bundle')}"><button type="button" class="btn ghost shrink" data-sadd="${i}">+ ${T('បន្ថែម', 'add')}</button></div><div class="chips" data-sl="${i}"></div></div></div>` : ''}
          <input type="text" class="crem" data-rem="${i}" maxlength="150" placeholder="📝 ${T('កំណត់សម្គាល់ (ស្រេចចិត្ត)', 'Remark (optional)')}"></div>
      </div>`
      : `<tr>
        <td>${esc(l.material)}<br><small class="muted">${esc(l.desc)}</small><br><small class="muted">${esc(l.batch)} · ${esc(l.sloc)}</small></td>
        <td>${l.book}</td>
        <td class="in"><input type="number" inputmode="numeric" min="0" placeholder=" " data-i="${i}" data-f="outQty"></td><td class="diff" data-i="${i}">—</td>
      </tr>`).join('');
    view(`
      ${isCount ? `<section class="card hero mhero vm-keep"><div class="mh-l"><div class="bin">${esc(b.bin)}</div><div class="mh-item" id="cHeroItem"></div></div>
        <div class="mh-r"><span class="tbadge cnt">${T('រាប់ស្តុក', 'Count')}</span><button type="button" class="cbadge" id="cBadge" title="${T('ទៅបន្ទាត់មិនទាន់រាប់', 'Go to the next line not counted')}"></button><div class="mh-sum" id="cSum"></div></div></section>`
        : `<section class="card hero"><div class="bin">${esc(b.bin)}</div><div class="muted">${T('ចេញស្តុកពីទីតាំង', 'Stock out from this bin')}</div></section>`}
      ${isCount ? `<div class="seg wayseg">${[['cam', '📷 ' + T('កាមេរ៉ា', 'Camera')], ['list', '📋 ' + T('បញ្ជី', 'List')]].map(w => `<button type="button" data-way="${w[0]}" class="${way === w[0] ? 'on' : ''}">${w[1]}</button>`).join('')}</div>` : ''}
      ${isCount && way === 'list' && allLines.length > 100 ? `<p class="muted">${T('ទីតាំងនេះមាន ' + allLines.length + ' ជួរ ច្រើនពេកសម្រាប់បញ្ជី។ សូមស្កេន។', 'This bin has ' + allLines.length + ' lines, too many to list. Scan instead.')}</p>` : ''}
      ${isCount ? `<button type="button" class="btn blue big" id="cScan">📷 ${T('ស្កេនបាច់', 'Scan batch')}</button>
        <div class="row"><input id="cFind" type="text" autocomplete="off" placeholder="${T('ឬវាយ បាច់ / កូដ / ឈ្មោះ', 'or type batch, code or name')}"><button type="button" class="btn ghost shrink" id="cFindGo">OK</button></div>
        ${(b.lines || []).length ? '' : `<p class="muted">${T('ស្កេនបាច់ដើម្បីរាប់។', 'Scan a batch to count it.')}</p>`}` : ''}
      ${isCount ? `<section class="card${foldGet() ? ' cfold' : ''}${oneGet() ? ' cone' : ''}" id="cLines"${(b.lines || []).length ? '' : ' hidden'}><div class="cnav"><button type="button" id="cPrev">← ${T('មុន', 'Previous')}</button><span id="cPos" class="muted"></span><button type="button" id="cNext">${T('បន្ទាប់', 'Next')} →</button><button type="button" id="cOne">${oneGet() ? T('ទាំងអស់', 'All lines') : T('មួយម្តង', 'One at a time')}</button></div>${rows}
        <div id="cPad"><div class="kdisp" id="cDisp"><button type="button" class="calcb" id="cCalc" aria-label="${T('ម៉ាស៊ីនគិតលេខ', 'Calculator')}">🧮</button><span></span></div>
        <div class="kpad" hidden>${padHtml()}</div></div></section>`
        : `<section class="card" style="overflow-x:auto"><table class="lines"><tr><th>${T('កូដ', 'Material')}</th><th>${T('ក្នុងស្តុក', 'On hand')}</th><th>${T('ចំនួនចេញ', 'Out Qty')}</th><th>${T('នៅសល់', 'After')}</th></tr>${rows}</table></section>`}
      <section class="card" id="photoBox" hidden>
        <div class="photo" id="photoRow"><label class="btn ghost shrink" for="photoIn" style="margin:0;cursor:pointer">📷 ${T('ថតរូប', 'Take photo')}<input id="photoIn" type="file" accept="image/*" capture="environment" hidden></label>
        <img id="photoPrev" alt="" hidden><span class="need-text" id="needTxt"></span></div>
      </section>
      <button type="button" class="btn big vm-keep" id="submit" disabled>${isCount ? T('បញ្ជូនការរាប់', 'Submit count') : T('បញ្ជូនការចេញ', 'Submit Out')}</button>
      <button type="button" class="btn ghost big" id="back">${T('ត្រឡប់', 'Back')}</button>`);

    const refresh = () => {
      let ok = true, needPhoto = false, nFilled = 0;
      const statuses = [];
      const anyFilled = isCount && (b.lines || []).some((x, j) => { const cj = comb(j); return !(cj.bundles === '' && cj.kg === '' && cj.pieces === ''); });   // partial count: blank lines are simply not counted
      (b.lines || []).forEach((l, i) => {
        const cell = document.querySelector(`.diff[data-i="${i}"]`);
        if (isCount) {
          const c = comb(i), dm = cMode[i] === 'dmg';
          const empty = c.bundles === '' && c.kg === '' && c.pieces === '';   // all three red until one has a value
          ['bundles', 'kg', 'pieces'].forEach(f => {
            const bn = document.querySelector(`.cbox [data-i="${i}"][data-box="${f}"]`);
            bn.querySelector('b').textContent = fv(i, (dm ? 'd' : '') + f);
            bn.classList.toggle('need', empty && !anyFilled);
            bn.classList.toggle('on', !!cAct && cAct.i === i && cAct.f === f);
          });
          document.querySelectorAll(`.cmode [data-i="${i}"]`).forEach(bn => { bn.classList.toggle('on', bn.dataset.mode === (dm ? 'dmg' : 'good')); });
          const dq = hasD(i), dmb = document.querySelector(`.cmode [data-i="${i}"][data-mode="dmg"] b`);
          dmb.textContent = dq ? ['dbundles', 'dkg', 'dpieces'].map(f => fv(i, f)).filter(v => v !== '').join(' / ') : '';
          const dbox = document.querySelector(`[data-dm="${i}"]`);
          dbox.hidden = !dm && !dq; dbox.classList.toggle('need', dq && !dType[i]);
          dbox.querySelectorAll('[data-dt]').forEach(x => { x.classList.toggle('on', x.dataset.dt === dType[i]); });
          const sl = document.querySelector(`[data-sl="${i}"]`);
          if (sl) { sl.innerHTML = (shortB[i] || []).map((v, j) => `<button type="button" class="chip" data-srm="${i}:${j}">${v} pcs ✕</button>`).join('');
            sl.querySelectorAll('[data-srm]').forEach(x => { x.onclick = () => { const a = x.dataset.srm.split(':'); shortB[a[0]].splice(Number(a[1]), 1); refresh(); }; }); }
          if (empty) return;   // not counted this time
          nFilled++;
          if (!lineOk(c) || (dq && !dType[i]) || (shortB[i] || []).length > Number(fv(i, 'bundles') || 0)) { ok = false; return; }
          if (comparable(c, l.uom)) statuses.push(statusOf(countedQty(c, l.uom, l.pcsPerBundle) - l.book, 0));   // status only for the photo rule
        } else {
          const v = document.querySelector(`[data-i="${i}"][data-f="outQty"]`).value;
          if (v === '') { cell.textContent = '—'; return; }   // blank line = no out
          if (!whole(v) || Number(v) === 0 || Number(v) > l.book) { cell.textContent = '!'; ok = false; return; }
          cell.textContent = l.book - Number(v);
        }
      });
      if (isCount && cAct) {
        const el = document.querySelector(`[data-i="${cAct.i}"][data-f="${fk()}"]`), v = el ? el.value : '';
        // Header like Stock IN / OUT (Kim, 20 Nov): the line being counted, on hand and counted in bundles.
        const hl = b.lines[cAct.i], hu = { uom: hl.uom, ppb: Number(hl.pcsPerBundle) || 1, kg: Number(hl.kgPerPc) || 0 };
        const hc = comb(cAct.i);
        // Badge (point 4): line n of all lines in this bin, and how many are counted.
        const nDone = (b.lines || []).filter((x, j) => { const cj = comb(j); return !(cj.bundles === '' && cj.kg === '' && cj.pieces === ''); }).length;
        $('#cBadge').innerHTML = `${cAct.i + 1} / ${(b.lines || []).length}${nDone ? ` · ✓${nDone}` : ''}`;
        const hq = lineOk(hc) && comparable(hc, hl.uom) ? countedQty(hc, hl.uom, hl.pcsPerBundle) : null, hd = hq == null ? null : round3(hq - hl.book);
        $('#cHeroItem').innerHTML = heroItem(hl.material, hl.desc || '', hl.batch);
        $('#cSum').innerHTML = `<span>${T('ស្តុក', 'On hand')}</span><b>${bdTxt(hl.book, hu) || fmtQty(hl.book) + ' ' + esc(hl.uom)}</b>${bdTxt(hl.book, hu) ? `<small>${fmtQty(hl.book)} ${esc(hl.uom)}</small>` : ''}`
          + (hq != null ? `<small class="mh-after">${T('រាប់បាន', 'Counted')}: ${bdTxt(hq, hu) || fmtQty(hq) + ' ' + esc(hl.uom)}</small><small class="${hd < 0 ? 'out' : hd > 0 ? 'in' : ''}">${T('ខុសគ្នា', 'Diff')}: ${hd > 0 ? '+' : ''}${fmtQty(hd)} ${esc(hl.uom)}</small>` : '');
        fitBins();   // the totals on the right can widen after the first fit and cut the bin code off
        $('#cDisp span').textContent = padShow(cEx[cAct.i + ':' + fk()], v);
        $('#cDisp').classList.toggle('expr', /[+−×÷]/.test(cEx[cAct.i + ':' + fk()] || ''));
        $('#cDisp').classList.toggle('empty', !v);
        $('#cPad [data-k="."]').disabled = cAct.f !== 'kg';
      }
      if (isCount) {
        needPhoto = false;   // no photo rule for now (Kim, 13 Nov: no Diff / Status / Photo columns in Counts)
        $('#photoBox').hidden = !needPhoto;
        $('#photoRow').classList.toggle('need', needPhoto && !S.photo);
        $('#needTxt').textContent = needPhoto && !S.photo ? T('ត្រូវថតរូបមុនបញ្ជូន', 'Photo needed before submit') : '';
      }
      $('#submit').disabled = !ok || (needPhoto && !S.photo) || (!isCount && !anyOut()) || (isCount && !nFilled);
      gPaint();
      saveDraft();
    };
    function saveDraft() {
      if (!isCount) return;
      const d = draftGet(b.bin);
      (b.lines || []).forEach((l, i) => {
        const v = {}; ['bundles', 'kg', 'pieces', 'dbundles', 'dkg', 'dpieces'].forEach(f => { if (fv(i, f) !== '') v[f] = fv(i, f); });
        const rem = (document.querySelector(`[data-rem="${i}"]`) || {}).value || '';
        if (Object.keys(v).length || rem || (shortB[i] || []).length) d.lines[draftKey(l)] = { v: v, mode: cMode[i], dt: dType[i], short: shortB[i] || [], rem: rem, mb: mbPre[i] };
        else delete d.lines[draftKey(l)];
      });
      draftPut(b.bin, d);
    }
    // Form 5 on the count screen (Kim, 19 Nov): tap Bundle / Kg / Pcs of a line, the keypad moves under that line.
    const cEx = {}, cMode = {}, dType = {}, shortB = {}, mbPre = {};   // mbPre: line -> qty filled from MB52
    let cAct = isCount && (b.lines || []).length ? { i: 0, f: isKg((b.lines[0] || {}).uom) ? 'kg' : 'pieces' } : null;
    // Kim, 19 Dec: 'One at a time' shows one line with Previous / Next; 'All lines' brings the whole list back.
    function applyOne() {
      const n = (b.lines || []).length, on = oneGet() && !!cAct && n > 1;
      const L = $('#cLines'); if (L) L.classList.toggle('cone', on);
      document.querySelectorAll('.cline').forEach(ln => { ln.hidden = on && Number(ln.dataset.line) !== cAct.i; });
      const cn = document.querySelector('#cLines .cnav'); if (cn) cn.hidden = n <= 1;
      if (groups.length) {
        if (cn) cn.hidden = true;
        groups.forEach(g => g.ix.forEach(i => { document.querySelector(`.cline[data-line="${i}"]`).hidden = true; }));
        ['#cHeroItem', '#cSum', '#cBadge'].forEach(x => { if ($(x)) $(x).hidden = true; });
      }
      if ($('#cPos') && cAct) $('#cPos').textContent = (cAct.i + 1) + ' / ' + n;
      if ($('#cPrev')) $('#cPrev').disabled = !cAct || cAct.i <= 0;
      if ($('#cNext')) $('#cNext').disabled = !cAct || cAct.i >= n - 1;
      if ($('#cOne')) $('#cOne').textContent = on ? T('ទាំងអស់', 'All lines') : T('មួយម្តង', 'One at a time');
    }
    // Kim, 26 Dec 2026: the List counts by material. One quantity per material; the batches are filled behind it.
    const groups = [];
    if (isCount && way === 'list' && !big) {
      const byKey = {};
      (b.lines || []).forEach((l, i) => {
        if (l.extra) return;
        const k = String(l.material) + '|' + l.uom;
        if (!byKey[k]) { byKey[k] = { l: l, ix: [] }; groups.push(byKey[k]); }
        byKey[k].ix.push(i);
      });
      groups.forEach((g, n) => {
        const kg = isKg(g.l.uom), f = kg ? 'kg' : 'pieces', book = i => Math.max(0, Number(b.lines[i].book) || 0);
        const el = i => document.querySelector(`[data-i="${i}"][data-f="${f}"]`);
        // Oldest batch first (batch numbers run by date): a shortage comes off the oldest, any extra goes to the newest.
        const order = g.ix.slice().sort((x, y) => String(b.lines[x].batch).localeCompare(String(b.lines[y].batch)));
        g.total = round3(g.ix.reduce((a, i) => a + book(i), 0));
        const fill = v => {
          let left = v === '' ? 0 : Number(v);
          order.slice().reverse().forEach((i, k) => {
            // The newest batch carries any extra. With one batch it is also the last one, which already takes everything.
            const last = k === order.length - 1, extra = k === 0 && !last ? Math.max(0, round3(left - g.total)) : 0;
            const take = last ? left : Math.min(left, book(i));
            const q = round3(take + extra);
            left = round3(left - take - extra);
            el(i).value = v === '' ? '' : String(q);
          });
        };
        const box = document.createElement('div');
        box.className = 'mgrp'; box.dataset.g = n;
        box.style.setProperty('--lc', LINE_CLR[n % LINE_CLR.length]);
        box.innerHTML = `<div class="mghead"><span class="mgsap">SAP ${fmtQty(g.total)} ${esc(g.l.uom)}</span><b>${esc(g.l.desc)}</b><small>${esc(g.l.material)}</small></div>
          <label class="mgqty"><button type="button" class="calcb" aria-label="${T('ម៉ាស៊ីនគិតលេខ', 'Calculator')}">🧮</button><input type="text" inputmode="${kg ? 'decimal' : 'numeric'}" autocomplete="off" placeholder="${T('ចំនួនរាប់បាន', 'Counted quantity')}"><span>${esc(g.l.uom)}</span></label><div class="mgdiff" hidden></div>`;
        $('#cLines').appendChild(box);
        g.ix.forEach(i => { box.appendChild(document.querySelector(`.cline[data-line="${i}"]`)); });
        g.box = box; g.f = f;
        const inp = box.querySelector('input');
        inp.oninput = () => {
          const v = inp.value.replace(/,/g, '').trim(), ok = v === '' || (kg ? /^\d+(\.\d*)?$/ : /^\d+$/).test(v);
          inp.classList.toggle('bad', !ok);
          fill(ok ? v : ''); refresh();
        };
        box.querySelector('.calcb').onclick = e => { e.preventDefault();
          openCalc(T('ចំនួនរាប់បាន', 'Counted quantity'), v => { inp.value = String(kg ? v : Math.round(v)); inp.oninput(); }); };
      });
    }
    const gPaint = () => groups.forEach(g => {
      const has = g.ix.map(i => fv(i, g.f)).filter(v => v !== ''), sum = round3(has.reduce((a, v) => a + Number(v), 0));
      const inp = g.box.querySelector('input');
      if (document.activeElement !== inp) inp.value = has.length ? String(sum) : '';
      // Kim, 27 Dec 2026: "show the difference too when input qty is not matched".
      const d = g.box.querySelector('.mgdiff'), diff = round3(sum - g.total);
      d.hidden = !has.length || !diff;
      d.className = 'mgdiff ' + (diff < 0 ? 'short' : 'over');
      d.textContent = d.hidden ? '' : T('ខុសគ្នា', 'Difference') + ' ' + (diff > 0 ? '+' : '') + fmtQty(diff) + ' ' + g.l.uom;
    });
    const goLine = j => { if (!cAct || j < 0 || j >= (b.lines || []).length) return; cAct = { i: j, f: isKg(b.lines[j].uom) ? 'kg' : 'pieces' }; cMove(); mbCount(); };
    if ($('#cPrev')) { $('#cPrev').onclick = () => goLine(cAct.i - 1); $('#cNext').onclick = () => goLine(cAct.i + 1); $('#cOne').onclick = () => { oneSet(!oneGet()); applyOne(); mbCount(); }; }
    applyOne();
    const fv = (i, f) => { const el = document.querySelector(`[data-i="${i}"][data-f="${f}"]`); return el ? el.value : ''; };
    const fk = () => (cMode[cAct.i] === 'dmg' ? 'd' : '') + cAct.f;   // the hidden box the keypad writes to
    const hasD = i => ['dbundles', 'dkg', 'dpieces'].some(f => fv(i, f) !== '');
    // Total counted = good + damaged; short bundles count with their real pcs (question 1).
    const comb = i => {
      const sh = shortB[i] || [], add = (a, d) => (a === '' && d === '' ? '' : String(round3((Number(a) || 0) + (Number(d) || 0))));
      let gb = fv(i, 'bundles'), gp = fv(i, 'pieces');
      if (sh.length) { gb = String((Number(gb) || 0) - sh.length); gp = String((Number(gp) || 0) + sh.reduce((a, v) => a + v, 0)); }
      return { bundles: add(gb, fv(i, 'dbundles')), kg: add(fv(i, 'kg'), fv(i, 'dkg')), pieces: add(gp, fv(i, 'dpieces')) };
    };
    countInfo = i => ({ c: comb(i), dmg: hasD(i) ? { bundles: fv(i, 'dbundles'), kg: fv(i, 'dkg'), pieces: fv(i, 'dpieces'), type: dType[i] || '' } : null, short: shortB[i] || [] });
    const cMove = () => { const ln = document.querySelector(`.cline[data-line="${cAct.i}"]`); if (ln && $('#cPad').parentNode !== ln) ln.insertBefore($('#cPad'), ln.querySelector('.cextra')); applyOne(); };
    if (isCount && cAct) {
      document.querySelectorAll('.cline .cbox [data-box]').forEach(bn => { bn.onclick = () => { cAct = { i: Number(bn.dataset.i), f: bn.dataset.box }; cMove(); refresh(); }; });
      // Good | Damaged (point 7): the same Bundle / Kg / Pcs boxes, kept apart; damaged is part of the total counted.
      document.querySelectorAll('.cmode [data-mode]').forEach(bn => { bn.onclick = () => { const i = Number(bn.dataset.i); cMode[i] = bn.dataset.mode; cAct = { i: i, f: cAct.i === i ? cAct.f : (isKg(b.lines[i].uom) ? 'kg' : 'pieces') }; cMove(); refresh(); }; });
      document.querySelectorAll('[data-dt]').forEach(bn => { bn.onclick = () => { dType[bn.dataset.i] = bn.dataset.dt; refresh(); }; });
      document.querySelectorAll('[data-fold]').forEach(bn => { bn.onclick = () => { const f = !foldGet(); foldSet(f); $('#cLines').classList.toggle('cfold', f); }; });
      document.querySelectorAll('[data-short]').forEach(bn => { bn.onclick = () => { const x = document.querySelector(`[data-sb="${bn.dataset.short}"]`); x.hidden = !x.hidden; }; });
      document.querySelectorAll('[data-sadd]').forEach(bn => { bn.onclick = () => {
        const i = Number(bn.dataset.sadd), inp = document.querySelector(`[data-sp="${i}"]`), v = Math.round(Number(inp.value)), ppb = Number(b.lines[i].pcsPerBundle) || 1;
        if (!(v > 0) || v >= ppb) { toast(T('ចំនួនរាយត្រូវតិចជាងស្តង់ដារ', 'Pcs must be less than the standard')); return; }
        shortB[i] = (shortB[i] || []).concat([v]); inp.value = ''; refresh(); }; });
      document.querySelectorAll('[data-sp]').forEach(inp => { inp.onkeydown = e => { if (e.key === 'Enter') document.querySelector(`[data-sadd="${inp.dataset.sp}"]`).click(); }; });
      $('#cBadge').onclick = () => {
        const n = (b.lines || []).length, empty = j => { const c = comb(j); return c.bundles === '' && c.kg === '' && c.pieces === ''; };
        for (let k = 1; k <= n; k++) { const j = (cAct.i + k) % n; if (empty(j)) { cAct = { i: j, f: isKg(b.lines[j].uom) ? 'kg' : 'pieces' }; cMove(); refresh();
          const ln = document.querySelector(`.cline[data-line="${j}"]`); if (ln && ln.scrollIntoView) ln.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; } }
        toast(T('រាប់គ្រប់បន្ទាត់ហើយ', 'Every line is counted'));
      };
      $('#cPad .kpad').onclick = e => {
        const k = e.target.closest('[data-k]'); if (!k || k.disabled) return;
        const el = document.querySelector(`[data-i="${cAct.i}"][data-f="${fk()}"]`), kk = cAct.i + ':' + fk();
        cEx[kk] = padPress(cEx[kk] != null ? cEx[kk] : el.value, k.dataset.k, cAct.f === 'kg');
        el.value = padEval(cEx[kk]); refresh();
      };
      $('#cDisp').onclick = () => {
        const bn = document.querySelector(`.cbox [data-i="${cAct.i}"][data-box="${cAct.f}"] span`);
        openCalc(bn ? bn.textContent : T('ចំនួន', 'Quantity'), v => { document.querySelector(`[data-i="${cAct.i}"][data-f="${fk()}"]`).value = cAct.f === 'kg' ? String(v) : String(Math.round(v)); cEx[cAct.i + ':' + fk()] = null; refresh(); });
      };
      cMove();
    } else if ($('#cPad')) $('#cPad').hidden = true;
    // Kim, 25 Dec 2026: the count is filled with this bin's quantity from Stock On Hand (the EWM paste); always changeable.
    const mbCount = () => {
      if (!isCount) return;
      (b.lines || []).forEach((l, i) => {
        const bq = Number(l.extra ? l.fill : l.book); if (!(bq > 0)) return;
        if (way === 'list' && !l.extra && !(draftGet(b.bin).pick || []).includes(draftKey(l))) return;
        const f = isKg(l.uom) ? 'kg' : 'pieces', el = document.querySelector(`[data-i="${i}"][data-f="${f}"]`), c = comb(i);
        if (!el || !(c.bundles === '' && c.kg === '' && c.pieces === '') || (f !== 'kg' && !Number.isInteger(bq))) return;
        const v = String(f === 'kg' ? round3(bq) : bq); el.value = v; mbPre[i] = v;
      });
      (b.lines || []).forEach((l, i) => {
        const ln = document.querySelector(`.cline[data-line="${i}"]`);
        if (mbPre[i] != null && ln && !ln.querySelector('.mbhint')) ln.insertAdjacentHTML('afterbegin', `<div class="mbhint" data-mbl="${i}">${T('បំពេញស្វ័យប្រវត្តិ ' + fmtQty(l.book) + ' ' + l.uom + ' ពីស្តុកក្នុងបញ្ជី · សូមពិនិត្យ ឬកែ', 'auto-filled ' + fmtQty(l.book) + ' ' + l.uom + ' from stock on hand · check it or change it')}</div>`);
        if (mbPre[i] != null && ln && l.extra) ln.querySelector('.mbhint').textContent = T('បាច់នេះនៅទីតាំង ' + l.from + ' ក្នុងបញ្ជី · បំពេញ ' + fmtQty(l.fill) + ' ' + l.uom + ' · សូមពិនិត្យ ឬកែ', 'listed in bin ' + l.from + ' · auto-filled ' + fmtQty(l.fill) + ' ' + l.uom + ' · check it or change it');
      });
      refresh();
    };
    const mbUntouched = () => (b.lines || []).map((l, i) => i).filter(i => mbPre[i] != null && fv(i, isKg(b.lines[i].uom) ? 'kg' : 'pieces') === mbPre[i] && !hasD(i) && !(shortB[i] || []).length);
    const anyOut = () => (b.lines || []).some((l, i) => Number((document.querySelector(`[data-i="${i}"][data-f="outQty"]`) || {}).value) > 0);
    document.querySelectorAll('.lines input, .cgrid input').forEach(el => { el.oninput = refresh; });
    if ($('#photoIn')) $('#photoIn').onchange = async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try { S.photo = await shrink(f); } catch (err) { toast(T('មិនអាចប្រើរូបនេះបាន', 'Cannot use this photo')); return; }
      $('#photoPrev').src = S.photo; $('#photoPrev').hidden = false;
      const pd = draftGet(b.bin); pd.photo = S.photo; draftPut(b.bin, pd);
      refresh();
    };
    if (isCount) {
      const d = draftGet(b.bin);
      if (!S.photo && d.photo && $('#photoPrev')) { S.photo = d.photo; $('#photoPrev').src = S.photo; $('#photoPrev').hidden = false; }
      (b.lines || []).forEach((l, i) => {
        const x = d.lines[draftKey(l)]; if (!x) return;
        Object.keys(x.v || {}).forEach(f => { const el = document.querySelector(`[data-i="${i}"][data-f="${f}"]`); if (el) el.value = x.v[f]; });
        cMode[i] = x.mode; dType[i] = x.dt; shortB[i] = x.short || []; if (x.mb != null) mbPre[i] = x.mb;
        const rem = document.querySelector(`[data-rem="${i}"]`); if (rem) rem.value = x.rem || '';
      });
      document.querySelectorAll('[data-rem]').forEach(el => { el.oninput = saveDraft; });
      // ✕ on a line removes a wrong scan from this count (Kim, 25 Dec); the stock list is not touched.
      document.querySelectorAll('[data-del]').forEach(bn => { bn.onclick = () => {
        const l = b.lines[Number(bn.dataset.del)], k = draftKey(l);
        if (!confirm(T('លុប ' + l.batch + ' ចេញពីការរាប់នេះ?', 'Remove ' + l.batch + ' from this count?'))) return;
        saveDraft();
        const d = draftGet(b.bin); delete d.lines[k]; d.pick = (d.pick || []).filter(x => x !== k); d.extra = d.extra.filter(x => draftKey(x) !== k);
        draftPut(b.bin, d);
        S.bin.lines = (S.bin.lines || []).filter(x => !(x.extra && draftKey(x) === k));
        route();
      }; });
      const jump = j => { const g = groups.find(x => x.ix.indexOf(j) >= 0); if (g) { g.box.scrollIntoView({ behavior: 'smooth', block: 'center' }); return g.box.querySelector('input').focus({ preventScroll: true }); }
        cAct = { i: j, f: isKg(b.lines[j].uom) ? 'kg' : 'pieces' }; cMove(); refresh();
        const ln = document.querySelector(`.cline[data-line="${j}"]`); if (ln && ln.scrollIntoView) ln.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
      // Kim, 26 Dec 2026: the sheet drops a batch's leading zero (label 0260071321, list 260071321), so match them as one.
      const canon = code => {
        const t = String(code || '').trim(); if (!/^0\d+$/.test(t)) return t;
        const all = (S.stock || []).map(l => String(l.batch || '').trim()), bare = t.replace(/^0+(?=\d)/, '');
        return all.indexOf(t) >= 0 ? t : all.find(v => v.replace(/^0+(?=\d)/, '') === bare) || t;
      };
      const find = text => {
        text = canon(text);
        const t = String(text || '').trim().toUpperCase(); if (!t) return;
        if ((S.bins || []).some(x => String(x.bin || '').trim().toUpperCase() === t)) return toast(T('នេះជាកូដទីតាំង មិនមែនបាច់ទេ', 'That is a bin code, not a batch'));
        const is = l => [l.batch, l.material].some(v => String(v || '').trim().toUpperCase() === t);
        const hits = (b.lines || []).map((l, i) => i).filter(i => is(b.lines[i])), open = hits.find(i => { const c = comb(i); return c.bundles === '' && c.kg === '' && c.pieces === ''; });
        if (open != null) return jump(open);
        const have = new Set((b.lines || []).map(draftKey)), next = big && allLines.find(l => is(l) && !have.has(draftKey(l)));
        if (next) { const d = draftGet(b.bin); d.pick = (d.pick || []).concat([draftKey(next)]); draftPut(b.bin, d); S.gotoLine = draftKey(next); return route(); }
        if (hits.length) return jump(hits[0]);
        // A material code scanned or typed goes to the material box, not the batch box.
        const code = (S.products || []).find(p => String(p.material).trim().toUpperCase() === t);
        // Words from a description open the search; a known batch number is added as before.
        const known = () => (S.batches || []).some(x => String(x[0]).trim().toUpperCase() === t) || (S.stock || []).some(l => String(l.batch || '').trim().toUpperCase() === t);
        if (S.settings && S.settings.countExtra && !code && /[^0-9]/.test(t) && !known() && prodSearch(t).length) return addExtra('', '', String(text).trim());
        if (S.settings && S.settings.countExtra) return code ? addExtra('', code.material) : addScanned(String(text).trim());
        toast(T('បាច់នេះមិនមានក្នុងទីតាំងនេះ៖ ', 'This batch is not listed in this bin: ') + t);
      };
      const isCode = (l, t) => [l.batch, l.material].some(v => String(v || '').trim().toUpperCase() === t);
      const isBin = t => (S.bins || []).some(x => String(x.bin || '').trim().toUpperCase() === t);
      const binMsg = () => T('នេះជាកូដទីតាំង មិនមែនបាច់ទេ', 'That is a bin code, not a batch');
      // Kim, 26 Dec 2026: the SAP quantity beside each scanned code (this bin first, else where the stock list has it).
      const sapQty = code => {
        const t = canon(code).toUpperCase(); if (isBin(t)) return '';
        let at = allLines.filter(l => !l.extra && isCode(l, t)), away = false;
        if (!at.length) { at = (S.stock || []).filter(l => !l.extra && String(l.batch || '').trim().toUpperCase() === t && Number(l.book) > 0); away = true; }
        if (!at.length) return 'SAP: 0';
        const sum = {}; at.forEach(l => { sum[l.uom] = round3((sum[l.uom] || 0) + (Number(l.book) || 0)); });
        const bins = Array.from(new Set(at.map(l => l.bin)));
        return 'SAP: ' + Object.keys(sum).map(u => fmtQty(sum[u]) + ' ' + u).join(' + ') + (away ? ' · ' + (bins.length === 1 ? bins[0] : bins.length + ' bins') : '');
      };
      const describe = raw => {
        const code = canon(raw);
        if (isBin(code.toUpperCase())) return binMsg();
        const t = code.toUpperCase(), l = allLines.find(x => isCode(x, t));
        if (l) return l.desc;
        const f = lookupBatch(code);
        return f ? f.p.desc : T('មិនស្គាល់ · នឹងសួរ', 'not known, will ask after Done');
      };
      const takeMany = (codes, qty) => askBatches().then(() => {
        const ask = [];
        S.popQty = {}; Object.keys(qty || {}).forEach(k => { S.popQty[canon(k).toUpperCase()] = qty[k]; });
        codes.map(canon).forEach(code => {
          const t = code.toUpperCase(), listed = allLines.filter(l => isCode(l, t));
          if (!listed.length && isBin(t)) return;
          if (listed.length) { const d = draftGet(b.bin); d.pick = (d.pick || []).concat(listed.map(draftKey)); draftPut(b.bin, d);
            if (S.popQty[t]) setQty(b.bin, draftKey(listed[0]), listed[0].uom, S.popQty[t]);
            return; }
          if (!(S.settings && S.settings.countExtra)) return;
          if (draftGet(b.bin).extra.some(l => isCode(l, t))) return;
          const f = lookupBatch(code);
          if (f) putFound(f.p, code, f.fill, f.from); else ask.push(code);
        });
        S.askQ = { bin: b.bin, list: ask };
        scanOnly(codes.filter(c => ask.indexOf(canon(c)) >= 0));
        route();
      });
      // The label also has a material barcode: in the open camera it is passed over, only the batch counts.
      const isMat = t => (S.products || []).some(p => String(p.material).trim().toUpperCase() === t) && !allLines.some(l => String(l.batch || '').trim().toUpperCase() === t);
      $('#cScan').onclick = way === 'cam' ? () => scanMany(describe, takeMany, isMat, sapQty)
        : () => scanSheet(T('ស្កេន QR លេខបាច់', 'Scan the batch QR code'), find, (allLines[0] || {}).batch);
      document.querySelectorAll('[data-way]').forEach(x => { x.onclick = () => { saveDraft(); localStorage.setItem('sc_way', x.dataset.way); route(); }; });
      document.querySelectorAll('[data-tick]').forEach(x => { x.onclick = () => {
        const i = Number(x.dataset.tick), l = b.lines[i], f = isKg(l.uom) ? 'kg' : 'pieces', el = document.querySelector(`[data-i="${i}"][data-f="${f}"]`);
        el.value = el.value === '' ? String(f === 'kg' ? round3(Number(l.book)) : Number(l.book)) : '';
        refresh();
      }; });
      // C: a handheld scanner types into the box and presses Enter, so the box stays ready.
      if (way === 'gun') setTimeout(() => { const el = $('#cFind'); if (el) el.focus({ preventScroll: true }); }, 0);
      if (S.askQ && S.askQ.bin === b.bin && S.askQ.list.length && !document.querySelector('.sheet-bg')) addExtra(S.askQ.list.shift());
      const typed = () => { const el = $('#cFind'), v = el.value; if (way === 'gun') { el.value = ''; el.focus({ preventScroll: true }); } find(v); };
      $('#cFindGo').onclick = typed;
      if (leftScans && leftScans.bin === b.bin) { const x = leftScans; leftScans = null; if (x.codes.length) setTimeout(() => takeMany(x.codes, x.qty), 0); }
      $('#cFind').onkeydown = e => { if (e.key === 'Enter') typed(); };
      if (S.gotoLine) { const j = (b.lines || []).findIndex(l => draftKey(l) === S.gotoLine); S.gotoLine = ''; if (j >= 0) setTimeout(() => jump(j), 0); }
    }
    if (isCount) mbCount();
    $('#back').onclick = () => { S.view = 'bin'; route(); };
    $('#submit').onclick = () => {
      if (!isCount) return submitOut();
      const n = mbUntouched().length;
      if (!n) return submitCount();
      mbAsk(n, submitCount);   // some counts are still the MB52 number: ask once
    };
    refresh();
  }

  // Damage types for the count (point 7).
  const DMG = [['Bent', 'កោង'], ['Rust', 'ច្រេះ'], ['Broken / cut', 'បាក់ / កាត់'], ['Wet', 'សើម'], ['Other', 'ផ្សេងៗ']];
  const foldGet = () => { try { return localStorage.getItem('sc_cfold') === '1'; } catch (e) { return false; } };
  const foldSet = v => { try { localStorage.setItem('sc_cfold', v ? '1' : '0'); } catch (e) { /* private mode */ } };
  const oneGet = () => { try { return localStorage.getItem('sc_cone') === '1'; } catch (e) { return false; } };
  const oneSet = v => { try { localStorage.setItem('sc_cone', v ? '1' : '0'); } catch (e) { /* private mode */ } };
  let countInfo = null;   // set by the count screen: total (good + damaged), damaged part and short bundles of a line
  function readLines(isCount) {
    return ((isCount ? S.countLines : S.bin.lines) || []).map((l, i) => {
      const base = { material: l.material, batch: l.batch, sloc: l.sloc };
      if (l.extra) { base.extra = true; base.uom = l.uom; }
      if (isCount) {
        const x = countInfo(i), rem = (document.querySelector(`[data-rem="${i}"]`) || {}).value || '';
        const dTxt = x.dmg ? `${T('ខូច', 'Damaged')}: ${[x.dmg.bundles && x.dmg.bundles + ' bd', x.dmg.kg && x.dmg.kg + ' kg', x.dmg.pieces && x.dmg.pieces + ' pcs'].filter(Boolean).join(' ')} (${x.dmg.type})` : '';
        return Object.assign(base, x.c, { remark: [rem.trim(), x.short.length ? shortTxt(x.short, l.pcsPerBundle) : '', dTxt].filter(Boolean).join(' · '), damaged: x.dmg });
      }
      return Object.assign(base, { outQty: Number((document.querySelector(`[data-i="${i}"][data-f="outQty"]`) || { value: 0 }).value) || 0 });
    }).filter(x => !isCount || !(x.bundles === '' && x.kg === '' && x.pieces === ''));   // a count sends only the lines that were counted
  }

  // A count sent behind the screen (Kim, 27 Dec 2026: "saving is slow"): no signal or a busy server keeps it on the
  // phone and sends it again. True = saved now, false = waiting. A refused count throws.
  async function sendCount(pl) {
    dropWaiting(pl);
    try { await api('submit', { count: pl }); refreshQuiet(); return true; }
    catch (e) {
      if (REFUSED.test(e.code || '')) throw e;
      saveQueue(queue().concat([{ action: 'submit', payload: { count: pl } }]));
      if (e.code === 'AUTH') { S.signedOut = true; route(); }
      return false;
    }
  }

  // Kim, 27 Dec 2026: "a summary screen what the user submitted after they click submit". One row per material.
  function countSum(b, lines) {
    const all = S.countLines || b.lines || [], by = {};
    const same = (x, y) => x.material === y.material && x.batch === y.batch && x.sloc === y.sloc;
    lines.forEach(li => {
      const l = all.find(x => same(x, li)) || li, byUom = comparable(li, l.uom);
      const uom = byUom ? l.uom : 'KG', q = byUom ? countedQty(li, l.uom, l.pcsPerBundle) : Number(li.kg) || 0;
      const g = by[li.material + '|' + uom] || (by[li.material + '|' + uom] = { material: li.material, desc: l.desc || '', uom: uom, sap: 0, counted: 0, cmp: byUom });
      g.counted = round3(g.counted + q); g.sap = round3(g.sap + (Number(l.book) || 0));
    });
    const done = new Set(lines.map(l => l.material));
    return { bin: b.bin, rows: Object.values(by), left: new Set(all.filter(l => !l.extra && !done.has(l.material)).map(l => l.material)).size };
  }
  function sumTable(m) {
    const diff = (d, ok) => (ok ? `<span class="${d < 0 ? 'short' : d > 0 ? 'over' : ''}">${d > 0 ? '+' : ''}${fmtQty(d)}</span>` : '—');
    const uoms = [...new Set(m.rows.map(r => r.uom))];
    const tot = u => {
      const L = m.rows.filter(r => r.uom === u), add = k => round3(L.reduce((a, r) => a + r[k], 0)), ok = L.every(r => r.cmp);
      return `<tr><th>${T('សរុប', 'Total')} ${esc(u)}</th><th class="num">${ok ? fmtQty(add('sap')) : '—'}</th><th class="num">${fmtQty(add('counted'))}</th><th class="num">${diff(round3(add('counted') - add('sap')), ok)}</th></tr>`;
    };
    return `<table class="lines sum" data-nocols><tr><th>${T('សម្ភារៈ', 'Material')}</th><th class="num">SAP</th><th class="num">${T('រាប់បាន', 'Counted')}</th><th class="num">${T('ខុសគ្នា', 'Diff')}</th></tr>
      ${m.rows.map(r => `<tr><td><b>${esc(r.desc)}</b><small>${esc(r.material)} · ${esc(r.uom)}</small></td><td class="num">${r.cmp ? fmtQty(r.sap) : '—'}</td><td class="num">${fmtQty(r.counted)}</td><td class="num">${diff(round3(r.counted - r.sap), r.cmp)}</td></tr>`).join('')}
      <tfoot>${uoms.map(tot).join('')}</tfoot></table>${m.left ? `<p class="muted" style="margin:8px 4px 0">${T('មិនទាន់រាប់', 'Not counted')}: ${m.left}</p>` : ''}`;
  }

  async function submitCount() {
    const b = S.bin;
    const lines = readLines(true);
    const note = '';
    const pl = { bin: b.bin, lines: lines, photo: S.photo, note: note, requestId: newId() };
    const sum = countSum(b, lines);
    if (DEMO) { draftClear(b.bin); demoCount(b, lines); S.result = { title: T('បានរក្សាទុក', 'Saved'), status: 'MATCH', lines: [], offline: false, kind: 'saved', sum: sum }; S.view = 'result'; S.photo = ''; route(); return; }
    // Instant save (Kim, 19 Dec 2026): show Saved at once, post in the background. A count never changes Book Qty, so nothing to roll back.
    S.result = { title: T('បានរក្សាទុក', 'Saved'), status: 'MATCH', lines: [], offline: false, kind: 'saved', sum: sum };
    S.view = 'result'; S.photo = ''; route();
    const keep = draftGet(b.bin); draftClear(b.bin);
    dropWaiting(pl);
    try { await api('submit', { count: pl }); refreshQuiet(); }
    catch (e) {
      if (!REFUSED.test(e.code || '')) {   // no signal, server busy or any other fault: keep it on the phone and send again
        saveQueue(queue().concat([{ action: 'submit', payload: { count: pl } }]));
        if (S.result && S.result.kind === 'saved') { S.result.offline = true; if (S.view === 'result') route(); }
        if (e.code === 'AUTH') { S.signedOut = true; route(); }
      } else {   // refused: put the typed numbers back on the count screen
        draftPut(b.bin, keep); toast(e.message); S.result = null; S.bin = b; S.view = 'count'; route();
      }
    }
  }

  function demoCount(b, lines) {
    const now = new Date();
    const out = (b.lines || []).map((l, i0) => {
      const li = lines.find(x => x.material === l.material && x.batch === l.batch && x.sloc === l.sloc) || { bundles: '', kg: '', pieces: '' };
      if (!comparable(li, l.uom)) return { material: l.material, desc: l.desc, uom: l.uom, book: l.book, counted: null, diff: null, status: '' };
      const counted = countedQty(li, l.uom, l.pcsPerBundle);
      const diff = round3(counted - l.book);
      if (DEMO) DEMO_COUNTS.unshift({ id: 'SC' + dAgo(0).slice(2).replace(/-/g, '') + '-' + String(DEMO_COUNTS.length + 1).padStart(4, '0'), date: dAgo(0), time: now.toTimeString().slice(0, 5), bin: b.bin,
        material: l.material, desc: l.desc, batch: l.batch, sloc: l.sloc, uom: l.uom, book: l.book, counted: counted, variance: diff, status: diff === 0 ? 'Approved' : 'Submitted', by: 'demo@isi', remark: li.remark || '' });
      return { material: l.material, desc: l.desc, uom: l.uom, book: l.book, counted: counted, diff: diff, status: statusOf(diff, 0) };
    });
    return { status: worstOf(out.map(x => x.status)), lines: out, accuracy: null };
  }

  async function submitOut() {
    const b = S.bin;
    const lines = readLines(false).filter(l => l.outQty > 0);
    const pl = { bin: b.bin, lines: lines, note: '' };
    if (DEMO) {
      const out = { lines: lines.map(l => { const s = b.lines.find(x => x.material === l.material); const after = s.book - l.outQty; s.book = after; return { material: l.material, desc: s.desc, out: l.outQty, after: after }; }) };
      S.result = { title: T('ចេញស្តុករួច', 'Out saved'), status: 'OUT', lines: out.lines, offline: false, kind: 'out' };
      S.view = 'result'; route(); return;
    }
    // Instant save (Kim, 19 Dec 2026): compute each new balance from the phone, show at once, post in the background, roll back on error.
    const chg = lines.map(l => { const s = S.stock.find(x => String(x.bin).toUpperCase() === b.bin.toUpperCase() && x.material === l.material); return { l: l, s: s, old: s ? s.book : null, after: s ? round3(Number(s.book) - Number(l.outQty)) : null }; });
    const bad = chg.find(c => c.after != null && c.after < 0);
    if (bad) { toast(T('ចំនួនលើសពីស្តុកក្នុងទីតាំងនេះ', 'Quantity is more than the stock in this bin.')); return; }
    chg.forEach(c => { if (c.s && c.after != null) c.s.book = c.after; });
    S.result = { title: T('ចេញស្តុករួច', 'Out saved'), status: 'OUT', lines: lines.map(l => ({ material: l.material, out: l.outQty, after: (chg.find(c => c.l === l) || {}).after })), offline: false, pending: true, kind: 'out' };
    S.view = 'result'; route();
    try {
      const out = await api('out', { out: pl });
      (out.lines || []).forEach(l => { const s = S.stock.find(x => String(x.bin).toUpperCase() === b.bin.toUpperCase() && x.material === l.material); if (s && l.after != null) s.book = l.after; });
      if (S.result && S.result.kind === 'out') { S.result.lines = out.lines; S.result.pending = false; if (S.view === 'result') route(); }
      refreshQuiet();
    } catch (e) {
      chg.forEach(c => { if (c.s && c.old != null) c.s.book = c.old; });
      if (e.code === 'NET') { saveQueue(queue().concat([{ action: 'out', payload: { out: pl } }])); if (S.result && S.result.kind === 'out') { S.result.offline = true; S.result.pending = false; if (S.view === 'result') route(); } }
      else if (e.code === 'AUTH') { S.signedOut = true; route(); }
      else { toast(e.message); S.result = null; S.view = 'bin'; route(); }
    }
  }

  function resultScreen() {
    const r = S.result;
    const cls = r.status === 'OUT' ? 'MATCH' : r.status;
    const rows = (r.lines || []).map(l => r.kind === 'out'
      ? `<tr><td>${esc(l.material)}</td><td>${l.out}</td><td>${l.after != null ? l.after : ''}</td></tr>`
      : `<tr><td>${esc(l.material)}</td><td>${l.book}</td><td>${l.counted == null ? '—' : l.counted}</td><td>${l.counted == null ? '—' : `<span class="badge ${l.status}">${l.diff > 0 ? '+' : ''}${l.diff}</span>`}</td></tr>`).join('');
    view(`
      <section class="card hero" style="text-align:center">
        <div class="emoji" style="font-size:40px">${r.status === 'OUT' || r.status === 'MATCH' ? '✅' : r.status === 'SHORT' ? '⚠️' : '🔶'}</div>
        <div class="bin">${esc(r.title)}</div>
        ${r.sum ? `<p style="margin:6px 0 0;font-size:17px">${esc(r.sum.bin)}</p>` : ''}
        ${r.kind === 'count' ? `<span class="badge ${r.status}">${statusLabel(r.status)}</span>` : ''}
        ${r.detail ? `<p style="margin:10px 0 0;font-size:17px">${esc(r.detail)}</p>` : ''}${r.docId ? `<p class="muted" style="margin:4px 0 0">${esc(r.docId)}</p>` : ''}
        ${r.offline ? `<p class="muted" style="margin-top:10px">${T('បានរក្សាទុកក្នុងទូរស័ព្ទ។ នឹងផ្ញើនៅពេលមានអ៊ីនធឺណិត។', 'Saved on this phone. It will be sent when you are online.')}</p>` : ''}
      </section>
      ${(r.lines || []).length ? `<table class="lines">${r.kind === 'out' ? `<tr><th>Material</th><th>Out</th><th>After</th></tr>` : `<tr><th>Material</th><th>Book</th><th>Counted</th><th>Diff</th></tr>`}${rows}</table>` : ''}
      ${r.sum ? sumTable(r.sum) : ''}
      <div style="height:12px"></div>
      ${r.failedMsgs && r.failedMsgs.length ? `<div class="card" style="margin-top:10px"><b>${T('មិនបានរក្សាទុក', 'Not saved')}: ${r.failedMsgs.length}</b>${[...new Set(r.failedMsgs)].map(m => `<p class="muted" style="margin:4px 0 0">${esc(m || '—')}</p>`).join('')}<button type="button" class="btn big" id="toBasket" style="margin-top:10px">${T('ត្រឡប់ទៅកន្ត្រក', 'Back to the basket')}</button></div>` : ''}
      ${r.resend ? `<button type="button" class="btn big" id="resend">${T('ផ្ញើទៅ Telegram ម្តងទៀត', 'Send to Telegram again')}</button>` : ''}
      ${r.kind === 'move' ? undoBar() : ''}
      ${r.kind === 'move' && S.bin ? `<button type="button" class="btn big" id="toBin">${T('ត្រឡប់ទៅទីតាំង', 'Back to the bin')} ${esc(S.bin.bin)}</button>` : ''}
      ${r.sum && S.bin ? `<button type="button" class="btn big ghost" id="toBin" style="margin-bottom:10px">${T('ត្រឡប់ទៅទីតាំង', 'Back to the bin')} ${esc(S.bin.bin)}</button>` : ''}
      <button type="button" class="btn big ${r.kind === 'move' ? 'ghost' : 'ok'}" id="next">${T('ត្រឡប់ទៅបញ្ជី', 'Back to list')}</button>`);
    if ($('#toBin')) $('#toBin').onclick = () => { S.view = 'bin'; S.result = null; route(); };
    if ($('#toBasket')) $('#toBasket').onclick = () => { S.result = null; S.view = 'move'; S.move = { type: 'IN', line: -1, requestId: newId(), short: [], qty: '', pick: null }; route(); };
    undoWire();
    if ($('#resend')) $('#resend').onclick = () => r.resend($('#resend'));
    $('#next').onclick = () => { S.view = 'home'; S.bin = null; S.result = null; route(); };
  }

  // Shared with desk.js (dashboard, stock list, movements, count review, SAP reconciliation).
  function goBack() { if (histAt > 0) history.back(); else if (S.view !== 'home') { S.view = 'home'; S.bin = null; route(); } else location.href = '../'; }
  window.SC = { sendCount: sendCount, back: goBack, step: step, refFix: refFix, refOk: refOk, api: api, cget: cget, S: S, T: T, esc: esc, $: $, view: view, route: route, toast: toast, fmtQty: fmtQty, rowType: rowType, listRows: listRows, typeLabel: typeLabel, isKg: isKg, round3: round3, sameLine: sameLine, openBin: openBin, decodeQr: decodeQr, twice: twice,
    DEMO: DEMO, dAgo: dAgo, demo: DEMO ? { bins: DEMO_BINS, stock: DEMO_STOCK, ledger: DEMO_LEDGER, counts: DEMO_COUNTS, log: demoLog, binList: demoBinList } : null };

  // ------------------------------------------------------------------ start
  window.addEventListener('DOMContentLoaded', () => {
    LANG.button($('#langBtn'));
    LANG.onChange(() => route());
    const dark = $('#themeBtn');
    const paintTheme = () => { dark.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? '☀️' : '🌙'; };
    dark.onclick = () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next); put('fr_theme', next); paintTheme();
    };
    paintTheme();
    boot();
  });
})();
