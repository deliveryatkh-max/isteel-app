// Truck Scale (ជញ្ជីងឡាន), Kim 6 Nov 2026: replaces the supplier's old "S3 Smart Weight" program on the scale PC.
// Chrome / Edge read the Keli XK3118K8 indicator through the USB serial cable (Web Serial). The weight is taken only
// when it is stable; a typed weight needs an Admin and a reason. 1st weigh -> truck waits on site -> 2nd weigh ->
// gross / tare / net, warnings (unusual empty weight, overload), A4 ticket (Print or PDF).
// Everything is kept on the PC first and sent in the background, so the scale keeps working without internet.
// Data: apps-script-dataentry/Scale.gs (same Apps Script as Agent Data Entry). Masters come from one source each.
(function () {
  'use strict';

  const API = ((window.SC_CONFIG || {}).API_URL || '').trim();
  const DEMO = !API || /[?&]demo=1/.test(location.search);
  const TOKEN_KEY = 'fr_id_token';
  const CORE = window.SCALECORE;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const warnTxt = w => t(CORE.warnKm(w), w);   // saved warnings are English; Khmer screen shows Khmer (Kim, 6 Nov 2026)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); return true; } catch (e) { return false; } };
  const getJ = (k, d) => { try { return JSON.parse(get(k)) || d; } catch (e) { return d; } };
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const iso = d => ymd(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  const today = () => ymd(new Date());
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const kg = n => (n === '' || n == null || isNaN(n) ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));
  const hm = s => (s ? String(s).slice(11, 16) : '');
  const dmy = s => (s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + '/' + String(s).slice(0, 4) : '');
  // Khmer digits ០១២៣៤៥៦៧៨៩ (a barcode scanner with the Khmer keyboard on) become 0-9 (Kim, 8 Nov 2026)
  const khNum = s => String(s || '').replace(/[\u17E0-\u17E9]/g, c => String(c.charCodeAt(0) - 0x17E0));
  const normP = s => String(s || '').toUpperCase().replace(/[\s\-.]/g, '');
  let toastTimer = 0;
  function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3500); }
  const busy = (b, on) => { if (!b) return; b.disabled = on; if (on) { b.dataset.t = b.innerHTML; b.innerHTML = '<span class="sp"></span>'; } else if (b.dataset.t) b.innerHTML = b.dataset.t; };
  // Load / Unload is what the weigher ticks at the 1st weigh; In = 1st weigh (truck comes in), Out = 2nd weigh (truck leaves) (Kim, 12 Nov 2026).
  // Stored values stay 'Out' (load) and 'In' (unload) so old tickets read the same.
  const TYPE = { In: ['ទំលាក់ទំនិញ', 'Unload'], Out: ['ឡើងទំនិញ', 'Load'], Scrap: ['យកសំណល់ដែក', 'Pickup Scrap'] };   // Pickup Scrap: no DN at the 2nd weigh (Kim, 16 Nov 2026)
  const typeName = k => (TYPE[k] ? t(TYPE[k][0], TYPE[k][1]) : k || '');
  // Fallback for tickets with no Load/Unload tick: heavier at the 1st weigh = unloaded here ('In'), lighter = loaded here ('Out').
  const dirOf = (w1, w2) => (w1 === '' || w1 == null || w2 === '' || w2 == null ? '' : Number(w1) > Number(w2) ? 'In' : 'Out');
  const typeOf = x => (x.type === 'In' || x.type === 'Out' || x.type === 'Scrap' ? x.type : dirOf(x.w1, x.w2));
  /** At the 2nd weigh: is a DN needed? Yes unless the scale now reads lighter than the 1st weigh (truck came in loaded). */
  // DN is required when the truck came to load goods, and not when it came to unload (Kim, 8 Nov 2026): only the tick decides.
  // Truck goes back without goods (Kim, 26 Nov 2026): saved as the Item; no Item, Destination or DN at the 2nd weigh
  const RET = 'ឡានត្រលប់ទៅវិញ គ្មានទំនិញ';
  const isRet = () => typeof F !== 'undefined' && F && F.item === RET;
  const dnNeed = sel => !!sel && !isRet() && ['In', 'Scrap'].indexOf(F.type || sel.type || 'Out') < 0;

  // ---------------------------------------------------------------- Apps Script
  const msgOf = e => { const s = String(e || 'Error'); const m = s.match(/^([A-Z_]+):\s*([\s\S]*)$/); const txt = m ? m[2] : s; const p = txt.split(' || '); return { code: m ? m[1] : '', text: t(p[1] || p[0], p[0]) }; };
  async function api(action, payload) {
    if (DEMO) return demoApi(action, payload || {});
    let data;
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: get(TOKEN_KEY), payload: payload || {} }) });
      data = await res.json();
    } catch (e) {
      throw Object.assign(new Error(t('មិនអាចភ្ជាប់អ៊ីនធឺណិត។ ទិន្នន័យនៅរក្សាក្នុងកុំព្យូទ័រ ហើយនឹងផ្ញើពេលមានអ៊ីនធឺណិត។', 'No internet. Data stays on this PC and is sent when the internet is back.')), { code: 'NET' });
    }
    if (!data.ok) { const m = msgOf(data.error); throw Object.assign(new Error(m.text), { code: m.code }); }
    if (data.session) set(TOKEN_KEY, data.session);
    return data.data;
  }
  // Inbound Apps Script (Kim, 17 Nov 2026): Vessel No. list from the Incoming Plan, and the 1st weigh of an unloading
  // truck is sent to Inbound (Telegram + "Trucks on the scale" box). Same sign-in as the scale.
  const IB_API = (window.IB_CONFIG || {}).API_URL;
  let VESSELS = getJ('sc_vessels', null), vesAt = 0;
  async function ibApi(action, payload) {
    const res = await fetch(IB_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: get(TOKEN_KEY), payload: payload || {} }) });
    const data = await res.json();
    if (!data.ok) throw new Error(msgOf(data.error).text);
    if (data.session) set(TOKEN_KEY, data.session);
    return data.data;
  }
  function loadVessels(force) {
    if (DEMO) { VESSELS = [{ vessel: 'MV HAI PHONG 08', kg: 412000, pos: [{ po: '5100012725', supplier: 'Regency', kg: 212400 }, { po: '5100012751', supplier: 'Zinc Co', kg: 150000 }, { po: '5100012760', supplier: 'Regency', kg: 49600 }] },
      { vessel: 'MV ORIENT 12', kg: 96000, pos: [{ po: '5100012790', supplier: 'Nippon', kg: 96000 }] }]; return; }
    if (!IB_API || (!force && Date.now() - vesAt < 10 * 60000)) return;
    vesAt = Date.now();
    flushArrive(); flushGate();
    ibApi('vessels').then(v => { if (Array.isArray(v)) { VESSELS = v; set('sc_vessels', JSON.stringify(v)); if (F && F.type === 'In' && !ticketBy(F.cid)) paintForm(); } }).catch(() => { /* old Inbound script or offline: the box stays as it was */ });
  }
  const NO_VES = '—';
  // the alert to Inbound; kept on this PC and sent again when it fails (no internet)
  function sendArrive(a) {
    if (DEMO || !IB_API) return;
    const q = getJ('sc_arrq', []).filter(x => x.no !== a.no).concat([a]).slice(-30);
    set('sc_arrq', JSON.stringify(q)); flushArrive();
  }
  let arrBusy = false;
  async function flushArrive() {
    if (arrBusy || DEMO || !IB_API) return;
    arrBusy = true;
    try {
      let bad = '';
      // one failing alert must not block the others behind it; the reason is shown so the weigher can tell Kim
      for (const a of getJ('sc_arrq', [])) {
        try { await ibApi('scaleArrive', a); set('sc_arrq', JSON.stringify(getJ('sc_arrq', []).filter(x => x.no !== a.no))); }
        catch (e) { bad = (a.plate || a.no) + ': ' + (e && e.message || 'offline'); }
      }
      if (bad && typeof toast === 'function') toast('⚠️ ' + t('មិនទាន់បានផ្ញើទៅ Inbound ', 'Not sent to Inbound yet ') + bad);
    } finally { arrBusy = false; }
  }
  // Delivery Journey (Kim, 20 Nov 2026): a loading truck's 1st weigh is its Gate In and its 2nd weigh its Gate Out,
  // so nobody types them again. Kept on this PC and sent in order; dropped only when the Delivery script refuses it.
  const DLV_API = (window.DELIVERY_CONFIG || {}).API_URL;
  function sendGate(g) {
    if (DEMO || !DLV_API) return;
    const q = getJ('sc_gateq', []).filter(x => x.id !== g.id).concat([g]).slice(-40);
    set('sc_gateq', JSON.stringify(q)); flushGate();
  }
  let gateBusy = false;
  async function flushGate() {
    if (gateBusy || DEMO || !DLV_API) return;
    gateBusy = true;
    try {
      for (const g of getJ('sc_gateq', [])) {
        const res = await fetch(DLV_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'scaleGate', token: get(TOKEN_KEY), payload: g }) });
        const data = await res.json();
        if (data && data.session) set(TOKEN_KEY, data.session);
        if (data && !data.ok && /^(AUTH|BUSY)/.test(String(data.error))) break;   // signed out or sheet busy: tried again later
        if (data && data.ok && data.data && data.data.q && g.kind === 'in') queueLabel(g, data.data.q);
        set('sc_gateq', JSON.stringify(getJ('sc_gateq', []).filter(x => x.id !== g.id)));
      }
    } catch (e) { /* no internet: tried again at the next weigh or refresh */ } finally { gateBusy = false; }
  }
  // Loading queue (Kim, 3 Dec 2026): the Delivery script gives the truck a queue number at Gate In; this PC prints the label
  // on its label printer (tick in Settings) and keeps it so the ticket page can print it again. Prints once per number.
  function queueLabel(g, q) {
    const T = getJ('sc_qinfo', {});
    const first = !(T[g.ticket] && T[g.ticket].no === q.no && T[g.ticket].date === q.date);
    T[g.ticket] = { no: q.no, date: q.date, k: q.k, at: q.at, plate: g.plate, driver: g.driver || '', company: g.company || '' };
    const ks = Object.keys(T); ks.slice(0, Math.max(0, ks.length - 60)).forEach(c => delete T[c]);
    set('sc_qinfo', JSON.stringify(T));
    if (first && get('sc_qlabel') === '1') printQueueLabel(g.ticket);
  }
  function printQueueLabel(ticket) {
    const i = getJ('sc_qinfo', {})[ticket];
    if (!i) { toast(t('មិនទាន់មានលេខជួរ (ត្រូវការអ៊ីនធឺណិត)', 'No queue number yet (needs internet)')); return; }
    const d = new Date(i.at || Date.now()), p2 = n => ('0' + n).slice(-2);
    const url = new URL('../delivery/q.html', location.href).href + '?d=' + encodeURIComponent(i.date) + '&n=' + i.no + '&k=' + encodeURIComponent(i.k);
    const qs = new URLSearchParams({ no: i.no, plate: i.plate, co: i.company, dr: i.driver, tk: ticket, tm: p2(d.getDate()) + '-' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()] + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()),
      url: url, mm: Number(S().SCALE_LABEL_MM) || 80, print: '1' });
    let f = document.getElementById('qLabelFrame');
    if (f && f.parentNode) f.parentNode.removeChild(f);
    f = document.createElement('iframe'); f.id = 'qLabelFrame'; f.style.cssText = 'position:fixed;left:-9999px;width:400px;height:600px;border:0';
    f.src = 'label.html?' + qs.toString(); document.body.appendChild(f);
  }
  // Kim (22 Nov 2026): the 2nd weigh of a loading truck is filled with the DNs and actual kg the warehouse typed in
  // Delivery. Until the last warehouse has recorded End Loading, nothing is filled and the weigher types them.
  async function loadFromDelivery(x) {
    if (DEMO || !DLV_API || !x || typeOf(x) !== 'Out') return;
    try {
      const res = await fetch(DLV_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'scaleTrip', token: get(TOKEN_KEY), payload: { plate: x.plate } }) });
      const data = await res.json();
      if (data && data.session) set(TOKEN_KEY, data.session);
      if (!data || !data.ok || !data.data || !data.data.found) return;
      const d = data.data;
      // Driver link (Kim, 24 Nov 2026): a driver who is not signed in scans the DRIVERQR picture on the ticket.
      if (d.k && d.tripId) {
        const m = getJ('sc_drv', {});
        m[x.cid] = new URL('../delivery/', location.href).href + '?t=' + encodeURIComponent(d.tripId) + '&k=' + encodeURIComponent(d.k);
        const ks = Object.keys(m); ks.slice(0, Math.max(0, ks.length - 200)).forEach(c => delete m[c]);
        set('sc_drv', JSON.stringify(m));
      }
      if (F.cid !== x.cid || F.dns.length) return;
      if (!d.ready) { toast('⏳ ' + t('ឃ្លាំងមិនទាន់ឡើងទំនិញរួច។ សូមវាយ DN និង kg ដោយដៃ។', 'Loading is not finished yet. Type the DN and kg.')); return; }
      const list = (d.dns || []).filter(z => z && z.dn && !dnUsedBy(z.dn));
      // Kim (8 Dec 2026, "still not show dn"): say why when a Delivery DN is not filled in (it is already on another ticket).
      const used = (d.dns || []).filter(z => z && z.dn && dnUsedBy(z.dn));
      if (used.length) toast('⚠️ ' + t('DN នេះមាននៅលើសំបុត្រផ្សេងរួចហើយ៖ ', 'Already on another ticket, not filled in: ') + used.map(z => { const u = dnUsedBy(z.dn); return z.dn + (u && u.no ? ' (' + u.no + ')' : ''); }).join(', '));
      if (!list.length) return;
      F.dns = list.map(z => z.dn);
      F.dnkg = {};
      list.forEach(z => { if (Number(z.kg) > 0) F.dnkg[z.dn] = Number(z.kg); });
      F.dnparts = {}; list.forEach(z => { if (Array.isArray(z.parts) && z.parts.length > 1) F.dnparts[z.dn] = z.parts; });   // one DN from several warehouses: the kg of each is shown under it (Kim, 18 Dec 2026)
      keepForm(); paintForm();
      toast('📦 ' + t('DN និង kg ពីឃ្លាំង (ដឹកជញ្ជូន)', 'DN and kg from the warehouse (Delivery)'));
    } catch (e) { /* no internet: the weigher types them */ }
  }
  function claims() {
    try { return JSON.parse(decodeURIComponent(escape(atob((get(TOKEN_KEY) || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); }
    catch (e) { return null; }
  }
  const signedIn = () => { const c = claims(); return !!(c && c.exp * 1000 > Date.now() + 60000); };

  // ---------------------------------------------------------------- state (kept on this PC so it opens at once and works offline)
  let B = getJ('sc_boot', null);                 // trucks, customers, items, settings, recent tickets
  let LOC = getJ('sc_loc', {});                  // tickets made or changed here: cid -> ticket (until the server has them)
  let Q = getJ('sc_q', []);                      // cids waiting to be sent
  const saveLoc = () => { set('sc_loc', JSON.stringify(LOC)); set('sc_q', JSON.stringify(Q)); paintSync(); };
  const S = () => (B && B.settings) || {};
  const me = () => (B && B.user) || {};
  const isAdmin = () => !!me().admin;
  const canEdit = () => !!(me().admin || me().reviewer);
  // Named weighers (DE Settings SCALE_EDIT24_USERS) may fix a finished ticket for 24 h after the 2nd weigh (Kim, 26 Nov 2026)
  const canEdit24 = x => !!(me().edit24 && x && x.status === 'Done' && x.t2 && Date.now() - new Date(x.t2) < 24 * 3600000);
  const trucks = () => (B && B.trucks) || [];
  const truckOf = p => trucks().find(x => normP(x.plate) === normP(p)) || null;
  // Empty truck at the 1st weigh (Kim, 12 Nov 2026; labels and Empty + pallets added 14 Nov 2026)
  const EMPTY_OPTS = [['Yes', '🚚 ឡានទទេ', '🚚 Empty truck'], ['Pallet', '🚚🪵 ឡានទទេ+ផាឡែត', '🚚🪵 Empty + pallets'], ['No', '🚚📦 ឡានមានទំនិញ', '🚚📦 Loaded truck']];
  const emptyTxt = v => { const o = EMPTY_OPTS.find(e => e[0] === v); return o ? t(o[1].replace(/^\S+\s/, ''), o[2].replace(/^\S+\s/, '')) : ''; };
  function tickets() {
    const map = {};
    ((B && B.tickets) || []).forEach(x => { map[x.cid || x.no] = x; });
    Object.keys(LOC).forEach(c => { map[c] = LOC[c]; });
    return Object.keys(map).map(k => map[k]);
  }
  const ticketBy = k => tickets().find(x => x.cid === k || x.no === k) || null;
  const openTickets = () => tickets().filter(x => x.status === 'Open').sort((a, b) => String(a.t1).localeCompare(String(b.t1)));

  // ---------------------------------------------------------------- the scale (Web Serial)
  const CONN_DEF = { baud: 9600, bits: 8, parity: 'none', stop: 1, fmt: 'auto', stableMs: 1500 };
  const conn = () => Object.assign({}, CONN_DEF, getJ('sc_conn', {}));
  const SER = { port: null, lastPort: null, reader: null, on: false, buf: '', raw: '', last: 0, bytes: 0, lastByte: 0, since: 0, err: '', finding: '', st: CORE.Stable(conn().stableMs) };
  const SIM = { on: false, target: 0, kg: 0, timer: 0 };
  let MANUAL = null;                             // { kg, reason } typed by an Admin, used for the next weigh only
  const hasSerial = () => 'serial' in navigator;

  async function serialStart(ask) {
    if (!hasSerial()) { SER.err = t('កម្មវិធីនេះមិនអាចភ្ជាប់ជញ្ជីងបានទេ។ សូមបើកក្នុង Chrome ឬ Edge លើកុំព្យូទ័រជញ្ជីង។', 'This browser cannot reach the scale. Open the app in Chrome or Edge on the scale PC.'); paintLcd(); return; }
    try {
      const ports = ask ? [] : await navigator.serial.getPorts();
      // Auto mode: the port used last time, else the USB cable with the same ids as last time, else the only one allowed.
      const id = getJ('sc_port', null), same = p => { try { const i = p.getInfo(); return id && i.usbVendorId === id.v && i.usbProductId === id.p; } catch (e) { return false; } };
      const port = ask ? await navigator.serial.requestPort() : (ports.indexOf(SER.lastPort) >= 0 ? SER.lastPort : ports.filter(same)[0] || ports[0]);
      SER.off = false;
      if (!port) { paintLcd(); return; }
      await serialStop();
      const c = conn();
      await port.open({ baudRate: +c.baud, dataBits: +c.bits, parity: c.parity, stopBits: +c.stop, bufferSize: 65536 });
      try { const i = port.getInfo(); set('sc_port', JSON.stringify({ v: i.usbVendorId, p: i.usbProductId })); } catch (e) { /* no USB ids */ }
      SER.port = port; SER.lastPort = port; SER.on = true; SER.err = ''; SER.buf = ''; SER.since = Date.now(); SER.bytes = 0; SER.st.setMs(+c.stableMs || 1500); SER.st.reset();
      readLoop(port);
    } catch (e) {
      SER.err = /already open/i.test(e.message) ? t('ច្រកនេះកំពុងប្រើដោយកម្មវិធីផ្សេង (កម្មវិធីចាស់?)។ សូមបិទវាសិន។', 'The port is used by another program (the old scale software?). Close it first.')
        : /No port selected/i.test(e.message) ? '' : e.message;
    }
    paintLcd();
  }
  async function readLoop(port) {
    while (SER.port === port && port.readable) {
      const reader = port.readable.getReader();
      SER.reader = reader;
      try {
        for (;;) { const r = await reader.read(); if (r.done) break; if (SER.err && /overrun|break|framing|parity/i.test(SER.errRaw || '')) { SER.err = ''; SER.errRaw = ''; } onBytes(r.value); }
      } catch (e) {
        // Buffer overrun = the scale sent faster than the page read (busy PC, tab in the background): some readings
        // were dropped, the loop opens a new reader and goes on. Not worth a red message (Kim, 8 Nov 2026).
        if (/overrun/i.test(e.name + ' ' + e.message)) { SER.buf = ''; continue; }
        SER.err = e.message; SER.errRaw = e.name + ' ' + e.message;
      }
      finally { try { reader.releaseLock(); } catch (e) { /* closed */ } }
      if (!SER.on) break;
    }
    if (SER.port === port) { SER.on = false; paintLcd(); }
  }
  async function serialStop() {
    const p = SER.port;
    SER.on = false; SER.port = null;
    if (SER.reader) { try { await SER.reader.cancel(); } catch (e) { /* gone */ } SER.reader = null; }
    if (p) { try { await p.close(); } catch (e) { /* gone */ } }
  }
  function onBytes(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    SER.raw = (SER.raw + s).slice(-300);
    SER.bytes += u8.length; SER.lastByte = Date.now();
    SER.buf += s;
    const r = CORE.parse(SER.buf, conn().fmt);
    SER.buf = r.rest;
    r.weights.forEach(w => { if (!SIM.on) SER.st.push(w.kg, w.stable); });
    if (r.weights.length) SER.last = Date.now();
    lcdSoon();
  }
  // Keep the scale connected without pressing anything (Kim, 8 Nov 2026): when the app opens, when the cable is
  // plugged back in, when the PC wakes up, and every 5 s while it is lost. Only "Disconnect" stops it.
  let autoBusy = false;
  async function autoConnect() {
    if (!hasSerial() || SER.on || SER.off || SIM.on || SER.finding || autoBusy) return;
    autoBusy = true;
    try { if ((await navigator.serial.getPorts()).length) await serialStart(false); } catch (e) { /* try again later */ }
    autoBusy = false;
  }
  if (hasSerial()) {
    navigator.serial.addEventListener('connect', () => setTimeout(autoConnect, 1000));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) autoConnect(); });
    setInterval(autoConnect, 5000);
  }
  if (hasSerial()) navigator.serial.addEventListener('disconnect', e => { if (e.target === SER.port) { serialStop(); SER.err = t('ខ្សែជញ្ជីងត្រូវបានដក។', 'The scale cable was unplugged.'); paintLcd(); } });

  function simStart() {
    SIM.on = true; SER.st.reset();
    clearInterval(SIM.timer);
    SIM.timer = setInterval(() => {
      const d = SIM.target - SIM.kg;
      SIM.kg = Math.abs(d) < 30 ? SIM.target : SIM.kg + Math.round(d * 0.35 / 10) * 10 + (Math.random() < .5 ? -10 : 10);
      SER.st.push(SIM.kg); SER.last = Date.now(); lcdSoon();
    }, 200);
  }
  function simStop() { SIM.on = false; clearInterval(SIM.timer); SER.st.reset(); lcdSoon(); }

  /** The weight to use now: { kg, stable, src, ok } — ok only when stable and above the minimum. */
  function cur() {
    if (MANUAL) return { kg: MANUAL.kg, stable: true, src: 'Manual', ok: true };
    const live = SIM.on || (SER.on && Date.now() - SER.last < 3000);
    const w = live ? SER.st.kg : null;
    const stable = live && SER.st.isStable();
    const min = Number(S().SCALE_MIN_KG) || 200;
    return { kg: w, stable, src: SIM.on ? 'Simulator' : 'Scale', ok: stable && w != null && w >= min, live, min };
  }
  /** Says exactly why a weight can't be saved: no data, still moving, or under the minimum (Kim, 8 Nov 2026). */
  function whyNot(w) {
    if (!w.live || w.kg == null) return t('មិនទាន់មានទម្ងន់ពីជញ្ជីង', 'No weight from the scale yet');
    if (!w.stable) return t('សូមរង់ចាំទម្ងន់មានលំនឹង', 'Wait until the weight is STABLE');
    return t('ទម្ងន់ ' + kg(w.kg) + ' kg តិចជាងអប្បបរមា ' + kg(w.min) + ' kg។ Admin ប្តូរបាននៅ ការកំណត់ › ការព្រមាន & ប័ណ្ណ។', 'The weight ' + kg(w.kg) + ' kg is below the minimum ' + kg(w.min) + ' kg. An Admin can change it in Settings › Warnings & ticket.');
  }

  // ---------------------------------------------------------------- offline queue
  let flushing = false;
  async function flush() {
    if (flushing || !Q.length) { paintSync(); return; }
    flushing = true;
    let sent = 0;
    try {
      for (const cid of Q.slice()) {
        const tk = LOC[cid];
        if (!tk) { Q = Q.filter(c => c !== cid); continue; }
        if (tk.err) continue;
        const op = Object.assign({}, tk);
        delete op.err; delete op.synced; delete op.pdf;   // pdf here is the Drive link; the file itself is sent only once
        const pdf = get('sc_pdf_' + cid);
        if (pdf) op.pdf = pdf;
        [1, 2].forEach(n => { const ph = get(phKey(cid, n)); delete op['ph' + n]; if (ph && !tk['ph' + n]) op['ph' + n + 'img'] = ph; });   // each photo goes up once
        try {
          const r = await api('scSave', { ops: [op] });
          const s = ((r && r.saved) || [])[0] || {};   // an older server copy may answer without the list; the ticket is saved all the same
          const now = LOC[cid];
          if (now) { now.no = s.no || now.no; if (s.pdf) now.pdf = s.pdf; if (s.ph1) now.ph1 = s.ph1; if (s.ph2) now.ph2 = s.ph2; now.synced = Date.now(); }
          // a newer change made while sending stays queued
          if (!now || now.v === op.v) Q = Q.filter(c => c !== cid);
          if (pdf && get('sc_pdf_' + cid) === pdf) set('sc_pdf_' + cid, null);
          sent++;
          saveLoc();
        } catch (e) {
          if (['NET', 'BUSY', 'SERVER', 'AUTH'].indexOf(e.code) >= 0) break;
          LOC[cid].err = e.message;
          Q = Q.filter(c => c !== cid);
          saveLoc();
          toast(e.message);
        }
      }
    } finally { flushing = false; paintSync(); }
    if (sent) { paintLists(); refresh(true).catch(() => {}); if (Q.some(c => LOC[c] && !LOC[c].err)) setTimeout(flush, 300); }
  }
  function putTicket(tk) {
    delete tk.err;
    tk.v = (Number(tk.v) || 0) + 1;
    LOC[tk.cid] = tk;
    if (Q.indexOf(tk.cid) < 0) Q.push(tk.cid);
    saveLoc();
    flush();
  }
  window.addEventListener('online', () => flush());
  setInterval(() => flush(), 60000);
  function paintSync() {
    const d = $('#syncDot');
    if (!d) return;
    const errs = Object.keys(LOC).filter(c => LOC[c].err).length;
    d.hidden = !Q.length && !errs;
    d.className = 'syncdot' + (errs ? ' bad' : '');
    d.textContent = errs ? '⚠ ' + errs : '⏳ ' + Q.length;
    d.title = errs ? t('ប័ណ្ណមិនបានរក្សាទុក', 'Tickets not saved') : t('កំពុងរង់ចាំផ្ញើ', 'Waiting to send');
  }

  // Click the ⚠ badge (Kim, 9 Dec 2026): lists the tickets the server refused, with the reason, and a Send again button.
  function syncPop() {
    const bad = Object.keys(LOC).filter(c => LOC[c].err);
    if (!bad.length) return;
    const old = $('#syncPop'); if (old) old.remove();
    const back = document.createElement('div');
    back.className = 'popwrap'; back.id = 'syncPop';
    back.innerHTML = `<div class="popbox warnpop" role="dialog" aria-modal="true" style="max-height:80vh;overflow:auto"><h3>⚠️ ${t('ប័ណ្ណមិនបានរក្សាទុក', 'Tickets not saved')} (${bad.length})</h3><p class="hint">${t('ម៉ាស៊ីនមេបដិសេធ ហើយរក្សាច្បាប់ដើមរបស់វា។ ប្រសិនបើមិនត្រូវការ សូមលុបចេញ។', 'The server refused these and keeps its own copy. Remove them if you do not need the change.')}</p>
      ${bad.map(c => `<div class="wline"><b>${esc(LOC[c].no || '')}</b> ${esc(LOC[c].plate || '')}<br><small>${esc(String(LOC[c].err).replace(/^[A-Z_]+:\s*/, '').split(' || ').reverse().join(' · '))}</small></div>`).join('')}
      <div class="btns"><button type="button" class="btn big" id="spClose">${t('បិទ', 'Close')}</button><button type="button" class="btn warnbtn big" id="spDrop">🗑 ${t('លុបចេញពីកុំព្យូទ័រនេះ', 'Remove from this PC')}</button><button type="button" class="btn ok big" id="spRetry">🔁 ${t('ផ្ញើម្តងទៀត', 'Send again')}</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector('#spClose').onclick = () => back.remove();
    // The server refused these and keeps its own saved copy, so the PC's refused copy can go (Kim, 9 Dec 2026).
    back.querySelector('#spDrop').onclick = () => { bad.forEach(c => { delete LOC[c]; Q = Q.filter(x => x !== c); }); saveLoc(); back.remove(); toast(t('បានលុប', 'Removed') + ' ' + bad.length); paintLists(); refresh(true).catch(() => {}); };
    back.querySelector('#spRetry').onclick = () => { bad.forEach(c => { delete LOC[c].err; if (Q.indexOf(c) < 0) Q.push(c); }); saveLoc(); back.remove(); flush(); };
  }
  document.addEventListener('click', e => { if (e.target && e.target.id === 'syncDot') syncPop(); });

  // ---------------------------------------------------------------- data refresh
  let lastBoot = '';
  async function refresh(quiet) {
    try {
      const d = await api('scBoot');
      const json = JSON.stringify(d);
      if (quiet === true && json === lastBoot) return;
      lastBoot = json;
      B = d;
      set('sc_boot', json);
      // tickets the server has now are no longer needed here
      const have = {};
      (d.tickets || []).forEach(x => { if (x.cid) have[x.cid] = x; if (x.no) have['#' + x.no] = x; });
      // The server sends every open ticket, so a sent copy here that is still Open but not in that list was finished
      // or deleted on another PC: drop it, or this PC keeps showing the truck as waiting (Kim, 14 Nov 2026).
      Object.keys(LOC).forEach(c => {
        const l = LOC[c]; if (!l.synced || Q.indexOf(c) >= 0) return;
        if (have[c] || (l.no && have['#' + l.no]) || Date.now() - l.synced > 4 * 86400000 || (l.status === 'Open' && Date.now() - l.synced > 120000)) delete LOC[c];
      });
      saveLoc();
      paintTabs();
      if (quiet === true) { paintLists(); if (/^#\/?set/.test(location.hash) && !document.activeElement.closest('input,select,textarea')) route(); }
      else route();
    } catch (e) {
      if (e.code === 'AUTH' || e.code === 'NOACCESS') { set('sc_boot', null); B = null; showBlocked(e); return; }
      if (!B) { $('#view').innerHTML = `<div class="card"><div class="alert bad">${esc(e.message)}</div><button class="btn mt" id="retry">${t('ព្យាយាមម្តងទៀត', 'Try again')}</button></div>`; $('#retry').onclick = () => refresh(); }
      else if (quiet !== true) toast(e.message);
    }
  }
  function paintStatic() { $$('[data-km]').forEach(el => { el.textContent = t(el.dataset.km, el.dataset.en); }); }
  function paintTabs() { const st = $('.tab[data-r="set"]'); if (st) st.hidden = !isAdmin(); const dc = $('.tab[data-r="dnc"]'); if (dc) dc.hidden = !canDnc(); }

  // ---------------------------------------------------------------- router
  let screen = () => {};
  function route() {
    document.body.classList.remove('freeze'); $('#view').style.height = '';
    const h = location.hash.replace(/^#\/?/, '');
    const top = h.split('/')[0] || 'home';
    $$('.tab[data-r]').forEach(a => a.classList.toggle('on', top === a.dataset.r || (top === 't' && a.dataset.r === 'list') || (top === 'miss' && a.dataset.r === 'tat')));
    if (!B) { $('#view').innerHTML = '<div class="spinner"></div>'; screen = route; return; }
    if (top === 'list') return renderList();
    if (top === 'rep') return renderReport();
    if (top === 'tat') return renderTat();
    if (top === 'miss') return renderMiss();
    if (top === 'dnc') return renderDnc();
    if (top === 't') return renderTicket(decodeURIComponent(h.slice(2).split('?')[0]));
    if (top === 'set') return isAdmin() ? renderSettings(h.split('/')[1] || 'trucks') : (location.hash = '#/');
    return renderHome();
  }
  window.addEventListener('hashchange', route);
  // the frozen scale display and filters sit right under the banner, whatever its height
  const barH = () => { const b = $('.bar'); if (b) document.documentElement.style.setProperty('--barh', b.offsetHeight + 'px'); };
  barH(); window.addEventListener('resize', barH);

  // ---------------------------------------------------------------- pickers (search, "+ Add new", like the Fuel app)
  const destsOf = s => String(s || '').split(/\s*,\s*/).filter(Boolean);
  // Phnom Penh is first in the Destination list (Kim, 10 Nov 2026; not ticked by default)
  const homeDest = () => { const l = (B && B.dests) || []; return l.find(v => /^12\s*PNH\b/i.test(v)) || l.find(v => v.indexOf('ភ្នំពេញ') >= 0) || ''; };
  const destList = () => { const l = (B && B.dests) || [], h = homeDest(); return h ? [h].concat(l.filter(v => v !== h)) : l; };
  /** Trips per truck (all tickets in the sheet, from the server; else the tickets on this PC), so the most used trucks come first (Kim, 12 Nov 2026). */
  function plateUse() {
    if (B && B.plateUse) return B.plateUse;
    const n = {}; tickets().forEach(x => { if (x.status !== 'Void' && x.plate) { const k = normP(x.plate); n[k] = (n[k] || 0) + 1; } });
    return n;
  }
  function picker(input, opts) {
    const box = document.createElement('div');
    box.className = 'sugg'; box.hidden = true;
    input.parentNode.classList.add('search');
    input.parentNode.appendChild(box);
    let items = [], at = -1;
    const norm = s => String(s || '').toLowerCase().replace(/[\s\-.]/g, '');
    function paint() {
      const q = norm(input.value);
      const all = opts.list();
      items = all.filter(x => !q || norm(x.v).indexOf(q) >= 0 || norm(x.sub).indexOf(q) >= 0 || norm(x.key).indexOf(q) >= 0).slice(0, 40);   // key: searchable, not shown (Employee ID)
      const exact = all.some(x => norm(x.v) === q);
      const fx = opts.fix || (v => v);
      const add = opts.addNew && q && !exact ? fx(input.value.trim()) : '';
      box.innerHTML = items.map((x, i) => `<div class="opt${i === at ? ' on' : ''}" data-i="${i}"><span>${esc(x.v)}</span>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</div>`).join('') +
        (add ? `<div class="opt add" data-add="1"><span>＋ ${t('បន្ថែមថ្មី', 'Add new')}: <b>${esc(add)}</b></span></div>` : '') +
        (!items.length && !add ? `<div class="opt none">${t('រកមិនឃើញ', 'No match')}</div>` : '');
      box.hidden = false;
    }
    const pick = v => { if (opts.fix && !opts.list().some(x => x.v === v)) v = opts.fix(v); if (!v) { input.value = ''; box.hidden = true; return; } input.value = v; box.hidden = true; at = -1; opts.onPick(v); };
    input.addEventListener('focus', () => { at = -1; paint(); });
    input.addEventListener('input', () => { at = -1; paint(); opts.onType && opts.onType(input.value); });
    input.addEventListener('keydown', e => {
      if (box.hidden) return;
      if (e.key === 'ArrowDown') { at = Math.min(items.length - 1, at + 1); paint(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { at = Math.max(0, at - 1); paint(); e.preventDefault(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (at >= 0 && items[at]) pick(items[at].v); else if (items.length === 1) pick(items[0].v); else if (opts.addNew && input.value.trim()) pick(input.value.trim()); }
      else if (e.key === 'Escape') box.hidden = true;
    });
    box.addEventListener('mousedown', e => {
      const o = e.target.closest('.opt');
      if (!o || o.classList.contains('none')) return;
      e.preventDefault();
      if (o.dataset.add) pick(input.value.trim()); else pick(items[+o.dataset.i].v);
    });
    input.addEventListener('blur', () => setTimeout(() => {
      box.hidden = true;
      const v = input.value.trim();
      if (!v) { opts.onPick(''); return; }
      const hit = opts.list().find(x => norm(x.v) === norm(v));
      if (hit) { if (hit.v !== v) input.value = hit.v; opts.onPick(hit.v); }
      else if (opts.addNew) { const f = opts.fix ? opts.fix(v) : v; input.value = f; opts.onPick(f); }
      else { input.value = ''; opts.onPick(''); }
    }, 120));
  }

  // ---------------------------------------------------------------- weigh screen
  const EMPTY_F = () => ({ missed1: '', goodsKg: '', cid: '', plate: '', company: '', customer: '', item: '', type: '', dns: [], dnkg: {}, driver: '', dest: '', note: '', vessel: '', load: get('sc_load') || LOAD_DEF });
  const LOAD_DEF = 'ISI Steel';   // loading place when this PC has none set (Kim, 8 Nov 2026)
  // Loading place (Kim, 6 Nov 2026: trucks load somewhere else too, not only KMH1): this PC's own place by default.
  const places = () => { const s = []; [get('sc_load'), LOAD_DEF].concat((B && B.dests) || [], tickets().map(x => x.load)).forEach(v => { if (v && s.indexOf(v) < 0) s.push(v); }); return s.map(v => ({ v })); };
  /** Truck plates written one way (Kim, 6 Nov 2026): 3A1234 or 3ab1234 becomes 3A-1234 / 3AB-1234. */
  function fixPlate(v) {
    const s = String(v || '').toUpperCase().replace(/[\s\-.]/g, '');
    const m = s.match(/^(\d{0,2}[A-Z]{1,3})(\d{3,5})$/);
    return m ? m[1] + '-' + m[2] : String(v || '').toUpperCase().trim();
  }
  /** A new 3PL company is typed in English capital letters only (Kim, 6 Nov 2026). */
  const fixCompany = v => String(v || '').toUpperCase().replace(/[^A-Z0-9 &.,()\-\/]/g, '').replace(/\s+/g, ' ').trim();
  let F = getJ('sc_form', null) || EMPTY_F();
  let SITEJOB = '';                              // Come to filter of the same list (Kim, 9 Dec 2026)
  let SITEQ = '';                                // search over the trucks waiting for the 2nd weigh (Kim, 6 Nov 2026)
  let PENDING = null;                            // 2nd weigh waiting for "Save anyway" after a warning
  let LASTDONE = '';                             // cid of the ticket just finished, shown under the buttons
  const keepForm = () => set('sc_form', JSON.stringify(F));

  function renderHome() {
    screen = renderHome;
    document.body.classList.add('wide', 'freeze');
    const sel = F.cid ? ticketBy(F.cid) : null;
    if (F.cid && (!sel || sel.status !== 'Open')) { F = EMPTY_F(); keepForm(); }
    $('#view').innerHTML = `
      <section class="lcd" id="lcd"></section>
      <div class="grid2">
        <section class="card" id="formCard"></section>
        <section class="card">
          <div class="cambox" id="camBox" hidden></div>
          <h2>🚚 ${t('ឡានកំពុងរង់ចាំថ្លឹងលើកទី២', 'On site, waiting for 2nd weigh')} <span class="cnt" id="siteCnt"></span></h2>
          <div class="siterow"><input type="search" class="in sitesearch" id="siteQ" data-live-ok autocomplete="off" placeholder="🔍 ${t('ស្វែងរកលេខឡាន', 'Search truck number')}" value="${esc(SITEQ)}">
            <select class="in sitesearch" id="siteJob" title="${t('ឡានមកដើម្បី', 'Truck Come to')}"><option value="">${t('ឡានមកដើម្បី: ទាំងអស់', 'Truck Come to: All')}</option>${COME_OPTS.map(o => `<option value="${o[0]}"${SITEJOB === o[0] ? ' selected' : ''}>${t(o[1], o[2])}</option>`).join('')}</select></div>
          <div id="site"></div>
        </section>
      </div>`;   // the "Today" card was removed from this page (Kim, 8 Nov 2026): today's tickets are under Tickets
    $('#siteQ').oninput = e => { SITEQ = e.target.value; paintLists(); };
    $('#siteJob').onchange = e => { SITEJOB = e.target.value; paintLists(); };
    paintForm(); paintLcd(); paintLists(); paintCam(); camStart(); prunePhotos();
    // The waiting list ends level with the form and scrolls by itself (Kim, 8 Nov 2026)
    if (window.ResizeObserver) new ResizeObserver(fitSite).observe($('#formCard'));
  }
  /** The whole weigh screen stays still on the scale PC (Kim, 8 Nov 2026): the page fits the window, only the lists scroll. */
  function fitFreeze() {
    const v = $('#view');
    if (!document.body.classList.contains('freeze') || window.innerWidth <= 980) { v.style.height = ''; return false; }
    window.scrollTo(0, 0);
    v.style.height = Math.max(520, window.innerHeight - v.getBoundingClientRect().top - 8) + 'px';
    return true;
  }
  function fitSite() {
    if (fitFreeze()) { const tb0 = $('#site .tbl'); if (tb0) tb0.style.maxHeight = ''; return; }
    const f = $('#formCard'), tb = $('#site .tbl');
    if (!f || !tb) return;
    if (window.innerWidth <= 980) { tb.style.maxHeight = ''; return; }
    const hint = $('#site .hint');
    const h = f.getBoundingClientRect().bottom - tb.getBoundingClientRect().top - (hint ? hint.offsetHeight + 10 : 0) - 25;
    tb.style.maxHeight = Math.max(220, Math.round(h)) + 'px';
  }
  window.addEventListener('resize', () => { fitSite(); fitTables(); });
  // Table headers and filter bars always stay frozen (Kim, 8 Nov 2026): a long table scrolls inside its own box,
  // which ends at the bottom of the window, so the filters above it and its header row never move away.
  function fitTables() {
    $$('.tbl.fit').forEach(tb => {
      const top = tb.getBoundingClientRect().top + window.scrollY;
      tb.style.maxHeight = Math.max(280, Math.round(window.innerHeight - top - 20)) + 'px';
    });
  }
  let fitQ = 0;
  new MutationObserver(() => { cancelAnimationFrame(fitQ); fitQ = requestAnimationFrame(fitTables); }).observe($('#view'), { childList: true, subtree: true });

  // ---------------------------------------------------------------- column layout for every table (Kim, 12 Nov 2026)
  // Admins drag a header onto another to move the column, or press ⚙️ Columns above the table to hide, show and order
  // columns. Saved per table in DE Settings SCALE_TABLE_COLS (for everyone). The Report has its own, richer list.
  const TSEL = '#view .tbl table:not(.rep):not([data-nocols])';
  const tCols = () => { try { return JSON.parse(S().SCALE_TABLE_COLS || get('sc_tcols') || '{}') || {}; } catch (e) { return {}; } };
  const tKey = tb => (location.hash.replace(/^#\/?/, '').split('/')[0] || 'home') + ':' + $$(TSEL).indexOf(tb) + ':' + tb.rows[0].children.length;
  function tApply(tb, lay) {
    const n = tb.__n;
    const order = Array.isArray(lay) && lay.length && lay.every(i => i >= 0 && i < n) ? lay : [...Array(n).keys()];
    [...tb.rows].forEach(r => {
      if (r.children.length !== n) return;
      const cells = [...r.children].sort((a, b) => a.__ci - b.__ci);
      cells.forEach((c, i) => { c.hidden = order.indexOf(i) < 0; });
      order.forEach(i => r.appendChild(cells[i]));
      cells.forEach((c, i) => { if (order.indexOf(i) < 0) r.appendChild(c); });
    });
  }
  const tShown = tb => [...tb.rows[0].children].filter(c => !c.hidden).map(c => c.__ci);
  async function tSave(key, lay) {
    const all = tCols();
    if (lay) all[key] = lay; else delete all[key];
    const v = Object.keys(all).length ? JSON.stringify(all) : '';
    set('sc_tcols', v || null);
    if (B) B.settings = Object.assign({}, B.settings, { SCALE_TABLE_COLS: v });
    $$(TSEL).forEach(tb => { if (tb.__key === key) tApply(tb, lay); });
    if (DEMO) return;
    try { const r = await api('scSettings', { SCALE_TABLE_COLS: v }); if (r.settings) B.settings = r.settings; toast(t('បានរក្សាទុកសម្រាប់អ្នកប្រើទាំងអស់', 'Saved for everyone')); }
    catch (e) { toast(t('រក្សាទុកតែលើកុំព្យូទ័រនេះ (Server មិនទាន់ទទួល)', 'Saved on this PC only (server not updated yet)') + ': ' + e.message); }
  }
  function colKit(tb) {
    if (tb.__ck) return;
    tb.__ck = 1;
    const head = tb.rows[0];
    if (!head || head.children.length < 3) return;
    const n = tb.__n = head.children.length, key = tb.__key = tKey(tb);
    [...tb.rows].forEach(r => { if (r.children.length === n) [...r.children].forEach((c, i) => { c.__ci = i; }); });
    const lay = tCols()[key];
    if (lay) tApply(tb, lay);
    if (!me().admin) return;
    const name = i => ([...head.children].find(c => c.__ci === i) || {}).textContent || '';
    let from = -1;
    [...head.children].forEach(th => {
      th.draggable = true; th.title = t('អូសដើម្បីរៀបចំជួរឈរ', 'Drag to move the column');
      th.addEventListener('dragstart', e => { from = th.__ci; try { e.dataTransfer.setData('text/plain', String(from)); } catch (er) { /* old browser */ } th.classList.add('dragging'); });
      th.addEventListener('dragend', () => { th.classList.remove('dragging'); head.querySelectorAll('.dropto').forEach(x => x.classList.remove('dropto')); });
      th.addEventListener('dragover', e => { if (from >= 0 && from !== th.__ci) { e.preventDefault(); th.classList.add('dropto'); } });
      th.addEventListener('dragleave', () => th.classList.remove('dropto'));
      th.addEventListener('drop', e => {
        e.preventDefault(); th.classList.remove('dropto');
        const keys = tShown(tb), a = keys.indexOf(from), b = keys.indexOf(th.__ci);
        from = -1;
        if (a < 0 || b < 0 || a === b) return;
        keys.splice(b, 0, keys.splice(a, 1)[0]);
        tSave(key, keys);
      });
    });
    const box = tb.closest('.tbl');
    // one table under an Option D header: ⚙️ Columns sits with Excel in the header (Kim, 12 Nov 2026)
    const facts = $('#view .fhead .facts');
    if (facts && $$(TSEL).length === 1) {
      let cb = facts.querySelector('[data-tcols]');
      if (!cb) { cb = document.createElement('button'); cb.type = 'button'; cb.className = 'btn'; cb.dataset.tcols = '1'; cb.textContent = '⚙️ ' + t('ជួរឈរ', 'Columns'); facts.insertBefore(cb, facts.querySelector('[data-ftog]')); }
      cb.onclick = () => {
        const all = [...Array(n).keys()].map(i => ({ k: i, h: name(i).trim() || '#' + (i + 1) }));
        colsDialog(t('ជួរឈរតារាង', 'Table columns'), all, tShown(tb), [...Array(n).keys()], keys => tSave(key, keys.join(',') === [...Array(n).keys()].join(',') ? null : keys));
      };
      return;
    }
    if (box && !(box.previousElementSibling && box.previousElementSibling.classList.contains('colbar'))) {
      const bar = document.createElement('div');
      bar.className = 'colbar';
      bar.innerHTML = `<button type="button" class="btn sm">⚙️ ${t('ជួរឈរ', 'Columns')}</button>`;
      bar.firstChild.onclick = () => {
        const all = [...Array(n).keys()].map(i => ({ k: i, h: name(i).trim() || '#' + (i + 1) }));
        colsDialog(t('ជួរឈរតារាង', 'Table columns'), all, tShown(tb), [...Array(n).keys()], keys => tSave(key, keys.join(',') === [...Array(n).keys()].join(',') ? null : keys));
      };
      box.parentNode.insertBefore(bar, box);
    }
  }
  /** Columns dialog: tick to show, drag or ▲▼ to order. all = [{k, h}], keys = shown keys in order. */
  function colsDialog(title, all, keys, def, onSave) {
    keys = keys.slice();
    const back = document.createElement('div');
    back.className = 'popwrap';
    const hOf = k => (all.find(c => c.k === k) || {}).h || '';
    const draw = () => {
      const rest = all.filter(c => keys.indexOf(c.k) < 0);
      back.innerHTML = `<div class="popbox colsdlg" role="dialog" aria-modal="true"><h3>⚙️ ${esc(title)}</h3>
        <p class="hint">${t('ធីក = បង្ហាញ · អូស ឬ ▲▼ ដើម្បីប្តូរលំដាប់ · រក្សាទុកសម្រាប់អ្នកប្រើទាំងអស់', 'Ticked = shown · drag or ▲▼ to change the order · saved for everyone')}</p>
        <div class="collist">${keys.map((k, i) => `<div class="colrow" draggable="true" data-i="${i}"><span class="grip" aria-hidden="true">⠿</span><label><input type="checkbox" checked data-i="${i}"> ${esc(hOf(k))}</label><span class="sp"></span><button type="button" class="btn sm" data-up="${i}" ${i ? '' : 'disabled'}>▲</button><button type="button" class="btn sm" data-dn="${i}" ${i < keys.length - 1 ? '' : 'disabled'}>▼</button></div>`).join('')}
        ${rest.map(c => `<div class="colrow off"><span class="grip" aria-hidden="true"></span><label><input type="checkbox" data-add="${all.indexOf(c)}"> ${esc(c.h)}</label></div>`).join('')}</div>
        <div class="btns mt"><button type="button" class="btn" id="cdReset">↺ ${t('លំនាំដើម', 'Default')}</button><span class="sp"></span><button type="button" class="btn" id="cdNo">${t('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" id="cdOk">💾 ${t('រក្សាទុក', 'Save')}</button></div></div>`;
      back.querySelectorAll('input[data-i]').forEach(cb => { cb.onchange = () => { if (keys.length > 1) keys.splice(+cb.dataset.i, 1); draw(); }; });
      back.querySelectorAll('input[data-add]').forEach(cb => { cb.onchange = () => { keys.push(all[+cb.dataset.add].k); draw(); }; });
      back.querySelectorAll('[data-up]').forEach(b => { b.onclick = () => { const i = +b.dataset.up; keys.splice(i - 1, 0, keys.splice(i, 1)[0]); draw(); }; });
      back.querySelectorAll('[data-dn]').forEach(b => { b.onclick = () => { const i = +b.dataset.dn; keys.splice(i + 1, 0, keys.splice(i, 1)[0]); draw(); }; });
      let from = -1;
      back.querySelectorAll('.colrow[draggable]').forEach(r => {
        r.addEventListener('dragstart', e => { from = +r.dataset.i; try { e.dataTransfer.setData('text/plain', String(from)); } catch (er) { /* old browser */ } });
        r.addEventListener('dragover', e => { if (from >= 0 && from !== +r.dataset.i) { e.preventDefault(); r.classList.add('dropto'); } });
        r.addEventListener('dragleave', () => r.classList.remove('dropto'));
        r.addEventListener('drop', e => { e.preventDefault(); const b = +r.dataset.i; if (from >= 0) { keys.splice(b, 0, keys.splice(from, 1)[0]); from = -1; draw(); } });
      });
      back.querySelector('#cdReset').onclick = () => { keys = def.slice(); draw(); };
      back.querySelector('#cdNo').onclick = () => back.remove();
      back.querySelector('#cdOk').onclick = () => { back.remove(); onSave(keys); };
    };
    draw();
    back.addEventListener('click', e => { if (e.target === back) back.remove(); });
    document.body.appendChild(back);
  }
  let ckQ = 0;
  new MutationObserver(() => { cancelAnimationFrame(ckQ); ckQ = requestAnimationFrame(() => $$(TSEL).forEach(colKit)); }).observe($('#view'), { childList: true, subtree: true });

  // ---------------------------------------------------------------- truck info + photo (Kim, 8 Nov 2026)
  /** A Drive link becomes an image address the page can show; any other https link is used as it is. */
  function photoSrc(u) {
    u = String(u || '').trim();
    const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=|thumbnail\?id=)([\w-]{20,})/);
    if (m) return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w800';
    return /^(https:\/\/|data:image\/)/.test(u) ? u : '';
  }

  // ---------------------------------------------------------------- weighbridge webcam (Kim's option B, 10 Nov 2026)
  // A webcam on the scale PC (ticked in Settings › Scale connection) shows the truck live above the waiting list.
  // A photo is taken by itself at the 1st and 2nd weigh (or the one taken with "Take photo" just before), kept on
  // this PC for printing, and sent to Drive with the ticket (columns Photo 1st / Photo 2nd).
  const CAM = { on: get('sc_cam') === '1', dev: get('sc_cam_dev') || '', stream: null, video: null, err: '', shot: null, starting: false, retry: 0 };
  async function camStart() {
    if (!CAM.on || CAM.stream || CAM.starting) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { CAM.err = t('កម្មវិធីរុករកនេះប្រើកាមេរ៉ាមិនបាន', 'This browser cannot use a camera'); paintCam(); return; }
    CAM.starting = true;
    try {
      const v = { width: { ideal: 1280 }, height: { ideal: 720 } };
      if (CAM.dev) v.deviceId = { exact: CAM.dev };
      let st;
      try { st = await navigator.mediaDevices.getUserMedia({ video: v, audio: false }); }
      catch (e) { if (CAM.dev && e && e.name === 'OverconstrainedError') { delete v.deviceId; st = await navigator.mediaDevices.getUserMedia({ video: v, audio: false }); } else throw e; }
      if (!CAM.on) { st.getTracks().forEach(x => x.stop()); return; }
      CAM.stream = st;
      if (!CAM.video) { CAM.video = document.createElement('video'); CAM.video.muted = true; CAM.video.playsInline = true; CAM.video.autoplay = true; CAM.video.className = 'camvid'; }
      CAM.video.srcObject = st;
      CAM.video.play().catch(() => {});
      CAM.err = ''; CAM.retry = 0;
      st.getVideoTracks().forEach(tr => { tr.onended = () => { CAM.stream = null; CAM.err = t('កាមេរ៉ាដាច់ · កំពុងភ្ជាប់ឡើងវិញ…', 'Camera unplugged · trying again…'); paintCam(); setTimeout(camStart, 3000); }; });
    } catch (e) {
      CAM.stream = null;
      CAM.err = e && e.name === 'NotAllowedError' ? t('កាមេរ៉ាត្រូវបានបិទ: ចុចរូបកាមេរ៉ាលើរបារអាសយដ្ឋាន ហើយអនុញ្ញាត', 'Camera blocked: click the camera sign in the address bar and allow it')
        : t('រកមិនឃើញកាមេរ៉ា: ដោតកាមេរ៉ា USB', 'No camera found: plug in the USB webcam') + (e && e.name && e.name !== 'NotFoundError' ? ' (' + e.name + ')' : '');
      if (CAM.on && e && e.name !== 'NotAllowedError') setTimeout(camStart, Math.min(60000, 5000 * ++CAM.retry));   // plugged in later: it starts by itself
    } finally { CAM.starting = false; }
    paintCam();
  }
  function camStop() { if (CAM.stream) CAM.stream.getTracks().forEach(x => x.stop()); CAM.stream = null; }
  /** A JPEG of the camera now (at most 960 px wide) with the date, time and words stamped on it, or '' with no picture. */
  function camGrab(label) {
    const v = CAM.video;
    if (!CAM.stream || !v || !v.videoWidth) return '';
    const w = Math.min(960, v.videoWidth), h = Math.round(w * v.videoHeight / v.videoWidth);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.drawImage(v, 0, 0, w, h);
    const now = new Date();
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, h - 34, w, 34);
    g.fillStyle = '#fff'; g.font = '600 20px sans-serif';
    g.fillText(dmy(iso(now)) + ' ' + hm(iso(now)) + ':' + pad(now.getSeconds()) + (label ? '  ·  ' + label : ''), 10, h - 11);
    return c.toDataURL('image/jpeg', 0.72);
  }
  const phKey = (cid, n) => 'sc_ph' + n + '_' + cid;
  const phLocal = (x, n) => (x && x.cid ? get(phKey(x.cid, n)) || '' : '');
  const phSrc = (x, n) => phLocal(x, n) || photoSrc(x && x['ph' + n]);
  /** Keeps the photo for the 1st (n = 1) or 2nd (n = 2) weigh: the one just taken with "Take photo", else one taken now. */
  function keepPhoto(cid, n, label) {
    if (!CAM.on) return false;
    const s = CAM.shot && CAM.shot.cid === F.cid && Date.now() - CAM.shot.at < 300000 ? CAM.shot.img : camGrab(label);
    CAM.shot = null;
    if (!s || !set(phKey(cid, n), s)) return false;
    const ix = getJ('sc_phs', {}); ix[cid] = Date.now(); set('sc_phs', JSON.stringify(ix));
    return true;
  }
  /** Photos stay on this PC 3 days after the truck left (for printing again), then only in Drive. */
  function prunePhotos() {
    const ix = getJ('sc_phs', {}), old = Date.now() - 3 * 864e5;
    let ch = false;
    Object.keys(ix).forEach(cid => {
      const x = ticketBy(cid);
      if (ix[cid] > old || (x && x.status === 'Open') || Q.indexOf(cid) >= 0) return;
      set(phKey(cid, 1), null); set(phKey(cid, 2), null); delete ix[cid]; ch = true;
    });
    if (ch) set('sc_phs', JSON.stringify(ix));
  }
  function camThumb(src, cap, empty) {
    return src ? `<figure class="camth" data-big="${esc(src)}"><img src="${esc(src)}" alt=""><figcaption>${cap}</figcaption></figure>`
      : `<figure class="camth none"><div>${empty}</div></figure>`;
  }
  function paintCam() {
    const box = $('#camBox');
    if (!box) return;
    if (!CAM.on) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    if (CAM.shot && CAM.shot.cid !== F.cid) CAM.shot = null;
    const sel = ticketBy(F.cid), p1 = sel ? phSrc(sel, 1) : '', shot = CAM.shot ? CAM.shot.img : '';
    const th = sel
      ? camThumb(p1, `📷 ${t('លើកទី១', '1st')} · ${hm(sel.t1)} · ${kg(sel.w1)} kg`, t('លើកទី១: គ្មានរូប', '1st weigh: no photo'))
        + camThumb(shot, `📸 ${t('លើកទី២ (ថតហើយ)', '2nd (taken)')}`, `📷 ${t('លើកទី២: ថតពេលចុច "ថ្លឹងបញ្ចប់"', '2nd: taken at Finish')}`)
      : camThumb(shot, `📸 ${t('ថតហើយ', 'Taken')}`, `📷 ${t('លើកទី១: ថតពេលចុច "ថ្លឹងលើកទី១"', '1st: taken at Weigh 1st')}`);
    box.innerHTML = `<div class="camhead"><b>📷 ${t('កាមេរ៉ាស្ពានថ្លឹង', 'Weighbridge camera')}</b><span class="campill ${CAM.stream ? 'on' : 'off'}">${CAM.stream ? '● LIVE' : t('គ្មានរូប', 'No picture')}</span></div>
      <div class="camview" id="camView">${CAM.stream ? '' : `<div class="camerr">${esc(CAM.err || t('កំពុងបើកកាមេរ៉ា…', 'Starting the camera…'))}</div>`}
        <button type="button" class="camcap" id="camShot"${CAM.stream ? '' : ' disabled'}>📸 ${t('ថតរូប', 'Take photo')}</button></div>
      <div class="camths">${th}</div>`;
    if (CAM.stream && CAM.video) { $('#camView').prepend(CAM.video); CAM.video.play().catch(() => {}); }
    $('#camShot').onclick = () => {
      const img = camGrab(F.plate || '');
      if (!img) { toast(t('គ្មានរូបពីកាមេរ៉ា', 'No picture from the camera')); return; }
      CAM.shot = { img: img, at: Date.now(), cid: F.cid };
      toast('📸 ' + t('ថតហើយ · រក្សាទុកពេលថ្លឹង', 'Taken · saved with the weigh'));
      paintCam();
    };
    box.querySelectorAll('[data-big]').forEach(f => { f.onclick = () => popup(`<img class="campop" src="${esc(f.dataset.big)}" alt="">`); });
    fitSite();
  }
  /** dd-mm-yyyy or yyyy-mm-dd → days from today (negative = past), or null. */
  function daysTo(d) {
    let m = String(d || '').match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/), dt = null;
    if (m) dt = new Date(+m[3], +m[2] - 1, +m[1]);
    else if ((m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/))) dt = new Date(+m[1], +m[2] - 1, +m[3]);
    if (!dt) return null;
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    return Math.round((dt - t0) / 86400000);
  }
  function truckInfoHtml(tr) {
    // Four lines only (Kim, 8 Nov 2026): company; vehicle weight, max load, max gross; axles; loading rules.
    const i = tr.info || {}, src = photoSrc(tr.photo);
    const kgv = v => { const n = Number(String(v == null ? '' : v).replace(/[^0-9.]/g, '')); return v !== '' && v != null && isFinite(n) && n > 0 ? kg(Math.round(n)) : '—'; };
    const ax = i.axles ? String(+String(i.axles).replace(/[^0-9.]/g, '') || i.axles) : '—';
    const rules = [i.r1, i.r2, i.r3].filter(Boolean);
    return `<div class="tinfo" id="tInfo">
      <div class="ti-info">
        <div class="ti-head">🚚 <b class="mono">${esc(tr.plate)}</b></div>
        <div class="ti-row"><span>${t('ក្រុមហ៊ុន', 'Company')}</span><b>${esc(tr.company || '—')}</b></div>
        <table class="ti-tbl">
          <tr><th>${t('ទម្ងន់ឡានតាមប័ណ្ណត្រួតពិនិត្យ (kg)', 'Inspected Vehicle Weight (kg)')}</th><td>${kgv(tr.insp)}</td></tr>
          <tr><th>${t('ទម្ងន់ឡានជាក់ស្តែង (kg)', 'Actual Vehicle Weight (kg)')}</th><td>${kgv(tr.empty)}</td></tr>
          <tr><th>${t('ផ្ទុកអតិបរមា (kg)', 'Max. Load (kg)')}</th><td>${kgv(i.load)}</td></tr>
          <tr><th>${t('ទម្ងន់សរុបអតិបរមា (kg)', 'Max. Gross Weight (kg)')}</th><td>${kgv(tr.max)}</td></tr>
        </table>
        <div class="ti-row"><span>${t('ចំនួនអ័ក្ស', 'Number of Axles')}</span><b>${esc(ax)}</b></div>
        <div class="ti-rules${rules.length ? '' : ' none'}"><b>📏 ${t('ច្បាប់ផ្ទុកទំនិញ', 'Loading Rule')}</b>${rules.length ? `<ul>${rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ` —`}</div>
      </div>
      <div class="ti-photo">
        ${src ? `<img id="tiImg" src="${esc(src)}" alt="${esc(tr.plate)}" title="${t('ចុចដើម្បីបើករូបធំ', 'Click to open the photo')}" referrerpolicy="no-referrer" onerror="this.hidden=true;this.nextElementSibling.hidden=false">` : ''}
        <div class="ti-nophoto"${src ? ' hidden' : ''}>📷<br>${t('មិនទាន់មានរូបថត', 'No photo yet')}</div>
        ${isAdmin() ? `<label class="btn ti-add">📷 ${src ? t('ប្តូររូបថត', 'Change photo') : t('បន្ថែមរូបថត', 'Add photo')}<input type="file" id="tiPhotoIn" accept="image/*" hidden></label>` : ''}
      </div>
    </div>`;
  }
  /** Shows a photo full screen; click anywhere or press Esc to close. */
  function openPhoto(src, cap, link) {
    if (!src) return;
    const o = document.createElement('div');
    o.className = 'phbox';
    o.innerHTML = `<img src="${esc(src)}" alt="${esc(cap || '')}" referrerpolicy="no-referrer"><div class="phbar"><b class="mono">${esc(cap || '')}</b>${/^https:\/\//.test(link || '') ? `<a href="${esc(link)}" target="_blank" rel="noopener">${t('បើកក្នុង Drive', 'Open in Drive')} ↗</a>` : ''}<button type="button" class="btn">✕ ${t('បិទ', 'Close')}</button></div>`;
    const close = () => { o.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = e => { if (e.key === 'Escape') close(); };
    o.onclick = e => { if (e.target.tagName !== 'A') close(); };
    document.addEventListener('keydown', esc_);
    document.body.appendChild(o);
  }
  /** Shrinks the photo to 1280 px JPEG on this PC, then saves it to the truck (Admin). */
  async function truckPhoto(plate, file) {
    const lab = $('.ti-add');
    if (lab) lab.classList.add('busy');
    try {
      const url = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(file); });
      const img = await new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = url; });
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      const r = await api('scTruckPhoto', { plate, img: cv.toDataURL('image/jpeg', 0.82) });
      B.trucks = r.trucks; set('sc_boot', JSON.stringify(B));
      toast('✅ ' + t('បានរក្សាទុករូបថត', 'Photo saved'));
    } catch (e) { toast(e.message || t('មិនអាចបើករូបថត', 'Could not open the photo')); }
    paintForm();
  }

  // Come to: asked in a popup after the 1st weigh is tapped, nothing ticked by default (Kim, 9 Dec 2026)
  const COME_OPTS = [['Out', '⬆️ ឡើងទំនិញ', '⬆️ Load'], ['In', '⬇️ ទំលាក់ទំនិញ', '⬇️ Unload'], ['Scrap', '♻️ យកសំណល់ដែក', '♻️ Pickup Scrap']];
  function jobPop() {
    const old = $('#jobPop'); if (old) old.remove();
    const back = document.createElement('div');
    back.className = 'popwrap'; back.id = 'jobPop';
    back.innerHTML = `<div class="popbox" role="dialog" aria-modal="true"><h3>🔄 ${t('ឡានមកដើម្បី?', 'The truck comes to?')}</h3>
      ${COME_OPTS.map(o => `<button type="button" class="btn big jobopt" data-job="${o[0]}" style="display:block;width:100%;margin:8px 0;text-align:left">${t(o[1], o[2])}</button>`).join('')}
      <div class="btns"><button type="button" class="btn big" id="jpCancel">${t('បោះបង់', 'Cancel')}</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector('#jpCancel').onclick = () => back.remove();
    back.querySelectorAll('[data-job]').forEach(b => { b.onclick = () => { F.type = b.dataset.job; keepForm(); back.remove(); weigh1(); }; });
  }
  function paintForm() {
    const card = $('#formCard');
    if (!card) return;
    const sel = F.cid ? ticketBy(F.cid) : null;
    const tr = truckOf(F.plate);
    const lastT = B && B.lastTare && F.plate ? B.lastTare[normP(F.plate)] : null;
    const need = v => (v ? '' : ' need');
    const req = '<span class="req">*</span>';
    card.innerHTML = `
      <h2>${sel ? '⚖️ ' + t('ថ្លឹងលើកទី២', '2nd weigh') + ' · <span class="mono">' + esc(sel.no) + '</span>' : '🆕 ' + t('ថ្លឹងថ្មី (លើកទី១)', 'New weighing (1st weigh)')}
        ${sel ? `<button type="button" class="btn newtruck" id="newBtn">➕ ${t('ថ្លឹងឡានថ្មី', 'New truck')}</button>` : ''}</h2>
      <div class="fgrid toprow">
      ${sel || F.missed1 ? `<div class="field"><span class="f lc-blue">🔄 ${t('ឡានមកដើម្បី', 'The truck comes to')}${sel ? '' : ' ' + req}</span>
        <div class="chips jobchips${sel || F.type ? '' : ' need'}" id="jobBox">${COME_OPTS.map(o => { const ty = sel ? (F.type || 'Out') : F.type; return `<label class="chip${ty === o[0] ? ' on' : ''}"><input type="radio" name="fJob" value="${o[0]}"${ty === o[0] ? ' checked' : ''}> ${t(o[1], o[2])}</label>`; }).join('')}</div></div>` : ''}
      ${!sel ? `<div class="field"><span class="f lc-green">🚛 ${t('ឡានទទេ?', 'Empty truck?')} ${F.missed1 ? '' : req}</span>
        <div class="chips jobchips${F.empty1 || F.missed1 ? '' : ' need'}" id="emptyBox"${F.missed1 ? ' hidden' : ''}>${EMPTY_OPTS.map(o => `<label class="chip${F.empty1 === o[0] ? ' on' : ''}"><input type="radio" name="fEmpty1" value="${o[0]}"${F.empty1 === o[0] ? ' checked' : ''}> ${t(o[1], o[2])}</label>`).join('')}</div>
        <label class="chip misschip${F.missed1 ? ' on' : ''}"><input type="checkbox" id="fMissed"${F.missed1 ? ' checked' : ''}> ⚠️ ${t('ភ្លេចថ្លឹងលើកទី១ (ឡានចេញឥឡូវ)', 'Forgot 1st weigh (truck is leaving now)')}</label></div>` : ''}
      ${sel ? `<div class="field"><span class="f lc-teal">⛺ ${t('តង់', 'Canvas')} ${req}</span>
        <div class="chips jobchips${F.tarp ? '' : ' need'}" id="tarpBox">${[['Yes', '✅ គ្របតង់', '✅ Covered'], ['No', '❌ មិនគ្របតង់', '❌ Not covered']].map(o => `<label class="chip${F.tarp === o[0] ? ' on' : ''}"><input type="radio" name="fTarp" value="${o[0]}"${F.tarp === o[0] ? ' checked' : ''}> ${t(o[1], o[2])}</label>`).join('')}</div>
        <label class="chip retchip${isRet() ? ' on' : ''}"><input type="checkbox" id="fRet"${isRet() ? ' checked' : ''}> 🔙 ${t(RET, 'Truck goes back, no goods')}</label></div>` : ''}
      </div>
      <div class="fgrid">
        <div class="frow2"><div class="field"><label class="f lc-navy">🚚 ${t('លេខឡាន', 'Truck No')} ${req}</label><div class="clrwrap"><input class="in${need(F.plate)}${sel ? ' locked' : ''}" id="fPlate" autocomplete="off" value="${esc(F.plate)}" placeholder="3B-5956"${sel ? ' readonly tabindex="-1" title="' + t('មិនអាចប្តូរលេខឡាននៅលើកទី២', 'The truck number can\'t be changed at the 2nd weigh') + '"' : ''}>${sel ? '<span class="lockic" aria-hidden="true">🔒</span>' : F.plate ? `<button type="button" class="clr" id="fPlateClr" aria-label="Clear" title="${t('សម្អាត', 'Clear')}">✕</button>` : ''}</div>
          ${tr ? ''
            : F.plate ? `<div class="hint">🆕 ${t('ឡានថ្មី នឹងបន្ថែមក្នុងបញ្ជីឡាន', 'New truck: it will be added to the truck list')}</div>` : ''}</div>
        <div class="field"><label class="f lc-purple">🏢 ${t('ក្រុមហ៊ុនឡាន', 'Truck company')}</label><div><input class="in" id="fCompany" autocomplete="off" autocapitalize="characters" value="${esc(F.company)}"></div></div></div>
        ${!sel ? `<div class="field"><label class="f lc-teal">👷 ${t('អ្នកបើកបរ', 'Driver')}${F.missed1 ? ' ' + req : ''}</label><div><input class="in${F.missed1 && !F.driver ? ' need' : ''}" id="fDriver" autocomplete="off" value="${esc(F.driver)}" placeholder="${t('រើស ឬវាយឈ្មោះ', 'Pick or type the name')}"></div></div>` : ''}
        ${sel && !isRet() ? `<div class="field"><label class="f lc-orange">📦 ${t('ទំនិញ', 'Item')}</label><div><input class="in" id="fItem" autocomplete="off" value="${esc(F.item)}"></div></div>` : ''}
        ${sel && !isRet() ? `<div class="field"><label class="f lc-green">📍 ${t('គោលដៅ', 'Destination')} ${req}</label>
          <div class="dnbox destbox" id="destTags"${destsOf(F.dest).length ? '' : ' hidden'}></div>
          <div class="search"><input class="in ddl${!destsOf(F.dest).length ? ' need' : ''}" id="fDest" autocomplete="off" value=""><div class="sugg msel" id="destBox" hidden></div></div></div>` : ''}
        ${sel && dnNeed(sel) ? `<div class="field span2"><label class="f lc-pink">🧾 ${t('លេខ DN', 'DN No')} ${req}</label>
          <div class="dnbox in${dnNeed(sel) && !F.dns.length ? ' need' : ''}" id="dnBox">${F.dns.map((d, i) => `<span class="dn">${esc(d)}<button type="button" data-dn="${i}" aria-label="Remove">×</button></span>`).join('')}
            <input id="fDn" autocomplete="off" inputmode="numeric" placeholder="${t('វាយ ឬស្កេន DN (លេខ ៨ ឬ ១០ ខ្ទង់) ហើយចុច Enter', 'Type or scan a DN (8 or 10 digits), press Enter')}"></div>
          ${F.dns.length ? `<div class="dnkg" id="dnKg"><table><tr><th>🧾 DN</th><th class="r">${t('ទម្ងន់លើ DN (kg)', 'Kg on the DN')} ${req}</th></tr>
            ${F.dns.map((d, i) => `<tr><td class="mono">${esc(d)}</td><td class="r"><input class="in dkin mono${dnKgOf(F, d) ? '' : ' need'}" data-dk="${i}" inputmode="numeric" autocomplete="off" value="${dnKgOf(F, d) || ''}"></td></tr>${((F.dnparts || {})[d] || []).map(w => `<tr class="dnpart"><td>🏭 ${esc(w.wh || '')}</td><td class="r mono">${kg(w.kg)}</td></tr>`).join('')}`).join('')}
            <tr class="tot"><td>${t('សរុប DN', 'DN total')}</td><td class="r mono" id="dnTot">—</td></tr></table><div id="dnCmp"></div></div>` : ''}</div>` : ''}
        ${`<div class="field span2"><label class="f lc-grey">📝 ${t('កំណត់ចំណាំ', 'Note')}</label><input class="in" id="fNote" autocomplete="off" value="${esc(F.note)}"></div>`}
      </div>
      ${sel ? againRows(sel) : ''}
      ${!sel && F.missed1 ? missHtml() : ''}
      <div id="warnBox"></div>
      <div class="btns">
        ${sel ? `<button type="button" class="btn big againbtn" id="agBtn">🔁 ${t('ថ្លឹងម្តងទៀត', 'Scale again')}</button><button type="button" class="btn ok big" id="w2Btn">⚖️ ${t('ថ្លឹងបញ្ចប់ + រក្សាទុក', 'Finish weigh + Save')}</button>`
              : `<button type="button" class="btn ok big" id="w1Btn">⚖️ ${F.missed1 ? t('ថ្លឹងចេញ (ភ្លេចលើកទី១)', 'Weigh out (forgot 1st)') : t('ថ្លឹងលើកទី១', 'Weigh 1st')}</button>`}
      </div>
      ${canType() ? `<div class="manual">${MANUAL ? `<div class="alert bad">✍ ${t('ទម្ងន់វាយដោយដៃ', 'Typed weight')}: <b>${kg(MANUAL.kg)} kg</b> · ${esc(MANUAL.reason)} <button type="button" class="link" id="manOff">${t('បោះបង់', 'Cancel')}</button></div>`
        : `<button type="button" class="link" id="manOn">✍ ${manAll() ? t('វាយទម្ងន់ដោយដៃ', 'Type a weight') : t('វាយទម្ងន់ដោយដៃ (Admin)', 'Type a weight (Admin)')}</button>`}<div id="manBox"></div></div>` : ''}
      ${tr && !sel ? truckInfoHtml(tr) : ''}
      <div id="doneBox">${LASTDONE && !sel ? doneHtml(ticketBy(LASTDONE)) : ''}</div>`;

    const upd = (k, v) => { F[k] = v; keepForm(); };
    if ($('#tiImg')) $('#tiImg').onclick = () => openPhoto(photoSrc(tr.photo).replace(/&sz=w\d+/, '&sz=w2000'), tr.plate, tr.photo);   // click to open big (Kim, 12 Nov 2026)
    if ($('#tiPhotoIn')) $('#tiPhotoIn').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) truckPhoto(tr.plate, f); };
    // Load or unload, ticked at the 1st weigh, Load by default (Kim, 8 Nov 2026). Unloading trucks need no DN.
    document.querySelectorAll('input[name="fJob"]').forEach(r => { r.onchange = () => { upd('type', r.value); if (r.value === 'In') { F.dns = []; F.dnkg = {}; F.load = ''; keepForm(); } else if (!F.load) { F.load = get('sc_load') || LOAD_DEF; keepForm(); } paintForm(); }; });   // Unload: no DN, no loading place (Kim, 12 Nov 2026)   // Unload: no DN (Kim, 12 Nov 2026)
    // Tarpaulin covered or not, ticked at the 2nd weigh (Kim, 8 Nov 2026)
    document.querySelectorAll('input[name="fTarp"]').forEach(r => { r.onchange = () => { upd('tarp', r.value); paintForm(); }; });
    if ($('#fRet')) $('#fRet').onchange = e => { if (e.target.checked) { F.item = RET; F.dest = ''; F.dns = []; F.dnkg = {}; } else F.item = ''; keepForm(); paintForm(); };
    if ($('#fMissed')) $('#fMissed').onchange = e => { upd('missed1', e.target.checked ? 'Yes' : ''); paintForm(); };
    if ($('#fGoods')) $('#fGoods').oninput = e => { F.goodsKg = e.target.value.replace(/[^0-9]/g, ''); keepForm(); e.target.classList.toggle('need', !(Number(F.goodsKg) > 0)); };
    document.querySelectorAll('input[name="fEmpty1"]').forEach(r => { r.onchange = () => { upd('empty1', r.value); paintForm(); }; });   // Empty truck tick at the 1st weigh (Kim, 12 Nov 2026)
    // The truck number is fixed after the 1st weigh (Kim, 9 Nov 2026)
    if (!sel) picker($('#fPlate'), {
      list: () => { const n = plateUse(); return trucks().map(x => ({ v: x.plate, n: n[normP(x.plate)] || 0, sub: [x.company, x.type].filter(Boolean).join(' · ') }))
        .sort((a, b) => b.n - a.n || a.v.localeCompare(b.v)).map(x => (x.n ? Object.assign(x, { sub: x.sub + (x.sub ? ' · ' : '') + x.n + ' ' + t('ជើង', 'trips') }) : x)); }, addNew: true, fix: fixPlate,
      onPick: v => { const was = F.plate; upd('plate', v ? fixPlate(v) : ''); const tr2 = truckOf(v); if (tr2 && was !== F.plate) { F.company = tr2.company || F.company; if (tr2.drivers.length === 1) F.driver = tr2.drivers[0]; keepForm(); } paintForm(); },
    });
    // ✕ in the Truck No box clears the truck, its company and driver (Kim, 8 Nov 2026)
    if ($('#fPlateClr')) $('#fPlateClr').onclick = () => { const tr0 = truckOf(F.plate); F.plate = ''; if (!tr0 || F.company === tr0.company) F.company = ''; F.driver = ''; keepForm(); paintForm(); setTimeout(() => $('#fPlate') && $('#fPlate').focus(), 0); };
    // Driver at the 1st weigh (Kim, 24 Nov 2026): the truck's usual drivers first, then every driver of the Employee List; a
    // 3PL or customer driver who is not in the list is typed.
    if ($('#fDriver')) picker($('#fDriver'), {
      list: () => {
        const tr3 = truckOf(F.plate), seen = {}, out = [];
        ((tr3 && tr3.drivers) || []).forEach(d => { if (d && !seen[d]) { seen[d] = 1; out.push({ v: d, sub: '🚚 ' + (tr3.plate || '') }); } });
        ((B && B.drivers) || []).forEach(d => { if (d[0] && !seen[d[0]]) { seen[d[0]] = 1; out.push({ v: d[0], sub: d[1] !== d[0] ? d[1] : '', key: d[2] || '' }); } });
        return out;
      }, addNew: true, onPick: v => { upd('driver', v || ''); paintForm(); },
    });
    const companies = () => { const s = []; trucks().forEach(x => { if (x.company && s.indexOf(x.company) < 0) s.push(x.company); }); return s.sort().map(v => ({ v })); };
    picker($('#fCompany'), { list: companies, addNew: true, fix: fixCompany, onPick: v => upd('company', v) });
    // Item and Destination are asked at the 2nd weigh only (Kim, 8 Nov 2026)
    if ($('#fItem')) picker($('#fItem'), { list: () => ((B && B.items) || []).filter(i => i[2] !== 'No').map(i => ({ v: i[0], sub: i[1] })), addNew: true, onPick: v => { upd('item', v); } });
    // More than one destination can be picked (Kim, 8 Nov 2026); they are kept as one text "A, B".
    if ($('#fDest')) {
      // Tick several destinations straight in the list; it stays open until you click outside (Kim, 8 Nov 2026).
      const di = $('#fDest'), db = $('#destBox'), tags = $('#destTags');
      const setD = a => { upd('dest', a.join(', ')); di.classList.toggle('need', !a.length); paintTags(); };
      const paintTags = () => {
        const a = destsOf(F.dest);
        tags.hidden = !a.length;
        tags.innerHTML = a.map((d, i) => `<span class="dn">${esc(d)}<button type="button" data-dst="${i}" aria-label="Remove">×</button></span>`).join('');
        di.placeholder = a.length ? t('➕ ធីកគោលដៅទៀត', '➕ Tick another destination') : t('ធីកពីបញ្ជី (បានច្រើន)', 'Tick from the list (one or more)');
        if (!db.hidden) paintBox();
      };
      const paintBox = () => {
        const q = di.value.trim().toLowerCase(), a = destsOf(F.dest);
        const l = destList().filter(v => !q || v.toLowerCase().indexOf(q) >= 0);
        db.innerHTML = l.map(v => `<label class="opt mopt${a.indexOf(v) >= 0 ? ' on' : ''}"><input type="checkbox" value="${esc(v)}"${a.indexOf(v) >= 0 ? ' checked' : ''}> <span>${esc(v)}</span></label>`).join('')
          || `<div class="opt none">${t('រកមិនឃើញ', 'No match')}</div>`;
        db.hidden = false;
      };
      di.onfocus = paintBox; di.onclick = paintBox; di.oninput = paintBox;
      di.onkeydown = e => { if (e.key === 'Escape') db.hidden = true; };
      db.onmousedown = e => e.preventDefault();          // keep the box open while ticking
      db.onchange = e => { const v = e.target.value, a = destsOf(F.dest), i = a.indexOf(v); if (e.target.checked && i < 0) a.push(v); if (!e.target.checked && i >= 0) a.splice(i, 1); setD(a); };
      di.onblur = () => setTimeout(() => { db.hidden = true; di.value = ''; }, 150);
      tags.onclick = e => { const x = e.target.closest('[data-dst]'); if (x) { const a = destsOf(F.dest); a.splice(+x.dataset.dst, 1); setD(a); } };
      paintTags();
    }
    // Loading place is not asked on the weigh form (Kim, 8 Nov 2026): it is this PC's default, else ISI Steel; change it on the ticket page.
    if ($('#fNote')) $('#fNote').oninput = e => upd('note', e.target.value);
    if ($('#fVessel')) $('#fVessel').onchange = e => { upd('vessel', e.target.value); paintForm(); };
    const addDn = raw => {
      if (document.querySelector('.popwrap')) return;   // a message is open: the input's blur must not open a 2nd one
      if ($('#fDn')) $('#fDn').value = '';   // else repainting the form blurs the box and adds the same text again
      const used = [], bad = [];
      khNum(raw).split(/[\s,;]+/).map(s => s.trim()).filter(Boolean).forEach(d => {
        if (!/^(\d{8}|\d{10})$/.test(d)) { bad.push(d); return; }   // DN = numbers only, 8 or 10 digits (Kim, 12 Nov 2026)
        const u = dnUsedBy(d);
        if (u) { used.push([d, u]); return; }   // one DN, one ticket (Kim, 9 Nov 2026)
        if (F.dns.indexOf(d) < 0 && F.dns.length < 30) F.dns.push(d);
      });
      keepForm(); paintForm();
      if (bad.length) toast('❌ ' + bad.join(', ') + ' · ' + t('DN ត្រូវតែជាលេខ ៨ ឬ ១០ ខ្ទង់', 'A DN must be 8 or 10 digits'));
      if (used.length) popup(used.map(x => `<p>⚠️ <b class="mono">${esc(x[0])}</b><br>${t('DN នេះបានប្រើរួចហើយ តាំងពី', 'This DN was used already since')} <b>${esc(x[1].date)}</b>${x[1].no ? ` · ${t('ប័ណ្ណ', 'ticket')} <span class="mono">${esc(x[1].no)}</span>` : ''}.</p>`).join(''), () => $('#fDn') && $('#fDn').focus());
      else setTimeout(() => $('#fDn') && $('#fDn').focus(), 0);   // scan every DN first, type the kg after (Kim, 10 Nov 2026)
    };
    const dn = $('#fDn');
    if (dn) {
    dn.oninput = () => { const v = khNum(dn.value); if (v !== dn.value) dn.value = v; };   // a scanner on the Khmer keyboard types ០-៩
    dn.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ',' || e.key === 'Tab' || e.key === ' ') { if (dn.value.trim()) { e.preventDefault(); addDn(dn.value); } else if (e.key === 'Enter') { const k = $$('[data-dk]').find(k => !k.value); if (k) { e.preventDefault(); k.focus(); } } }   // Enter on an empty box: to the first empty kg
      else if (e.key === 'Backspace' && !dn.value && F.dns.length) { F.dns.pop(); keepForm(); paintForm(); setTimeout(() => $('#fDn').focus(), 0); }
    };
    dn.onblur = () => { if (dn.value.trim()) addDn(dn.value); };
    dn.addEventListener('paste', e => { const s = (e.clipboardData || window.clipboardData).getData('text'); if (/[\s,;]/.test(s.trim())) { e.preventDefault(); addDn(s); } });
    $('#dnBox').onclick = e => { const x = e.target.closest('[data-dn]'); if (x) { F.dns.splice(+x.dataset.dn, 1); keepForm(); paintForm(); } else dn.focus(); };
    }
    $$('[data-dk]').forEach(k => {
      k.oninput = () => {
        const v = khNum(k.value).replace(/[^0-9]/g, '');
        if (v !== k.value) k.value = v;
        F.dnkg = F.dnkg || {};
        const d = F.dns[+k.dataset.dk];
        if (v) F.dnkg[d] = Number(v); else delete F.dnkg[d];
        k.classList.toggle('need', !v); keepForm(); paintDnCmp();   // red until filled, like the other required boxes
      };
      k.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const n = $('[data-dk="' + (+k.dataset.dk + 1) + '"]') || $('#fDn'); if (n) n.focus(); } };
    });
    paintDnCmp();
    if ($('#newBtn')) $('#newBtn').onclick = () => { F = EMPTY_F(); keepForm(); PENDING = null; paintForm(); paintLcd(); };
    if ($('#w1Btn')) $('#w1Btn').onclick = weigh1;
    if ($('#w2Btn')) $('#w2Btn').onclick = () => weigh2(false);
    if ($('#agBtn')) $('#agBtn').onclick = () => scaleAgain();
    if ($('#saveOpen')) $('#saveOpen').onclick = saveOpen;
    if ($('#manOn')) $('#manOn').onclick = () => {
      $('#manBox').innerHTML = `<div class="manform"><input class="in" id="manKg" inputmode="numeric" placeholder="kg"><input class="in" id="manWhy" placeholder="${t('មូលហេតុ (ចាំបាច់)', 'Reason (required)')}"><button type="button" class="btn ok" id="manUse">${t('ប្រើ', 'Use')}</button></div>`;
      $('#manUse').onclick = () => {
        const v = Number(String($('#manKg').value).replace(/[^0-9.]/g, '')), why = $('#manWhy').value.trim();
        if (!(v > 0)) { $('#manKg').classList.add('need'); return; }
        if (!why) { $('#manWhy').classList.add('need'); return; }
        MANUAL = { kg: Math.round(v), reason: why }; paintForm(); paintLcd();
      };
    };
    if ($('#manOff')) $('#manOff').onclick = () => { MANUAL = null; paintForm(); paintLcd(); };
    bindDone();
    paintWarn();
    paintButtons();
    paintCam();
  }

  /** The ticket a DN is already on (another ticket, not cancelled), from this PC's tickets and the server's list of every DN used. */
  function dnUsedBy(d) {
    const x = tickets().filter(x => x.cid !== F.cid && x.status !== 'Void' && (x.dns || []).indexOf(d) >= 0)
      .sort((a, b) => String(a.t2 || a.t1).localeCompare(String(b.t2 || b.t1)))[0];
    if (x) return { date: dmy(x.t2 || x.t1), no: x.no || '' };
    const u = B && B.dnUsed && B.dnUsed[d];
    if (u && u[2] !== F.cid && !(LOC[u[2]] && LOC[u[2]].status === 'Void')) return { date: u[0] ? dmy(u[0]) : '', no: u[1] || '' };
    return null;
  }
  /** A message box with one OK button. */
  function popup(html, done) {
    const o = document.createElement('div');
    o.className = 'popwrap';
    o.innerHTML = `<div class="popbox" role="alertdialog">${html}<div class="btns"><button type="button" class="btn ok big" id="popOk">OK</button></div></div>`;
    document.body.appendChild(o);
    const close = () => { o.remove(); document.removeEventListener('keydown', key, true); if (done) done(); };
    const key = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    o.querySelector('#popOk').onclick = close;
    setTimeout(() => document.addEventListener('keydown', key, true), 300);   // a scanner's own Enter must not close it at once
    o.querySelector('#popOk').focus();
  }
  // Vessel No. at the 1st weigh of an unloading truck (Kim, 17 Nov 2026), from column R of the Incoming Plan; its POs are listed
  const vesNeed = () => !!(VESSELS && VESSELS.length);
  function vesselHtml() {
    loadVessels();
    const l = VESSELS || [], v = l.find(x => x.vessel === F.vessel);
    const opts = l.map(x => `<option value="${esc(x.vessel)}"${x.vessel === F.vessel ? ' selected' : ''}>${esc(x.vessel)} · ${x.pos.length} PO · ${kg(Math.round(x.kg / 1000))} t</option>`).join('');
    return `<div class="field span2"><label class="f lc-blue">🚢 ${t('លេខកប៉ាល់', 'Vessel No')} ${vesNeed() ? '<span class="req">*</span>' : ''}</label>
      <div><select class="in${vesNeed() && !F.vessel ? ' need' : ''}" id="fVessel"><option value="">${t('— ជ្រើសរើស —', '— Select —')}</option>${opts}
        <option value="${NO_VES}"${F.vessel === NO_VES ? ' selected' : ''}>🚫 ${t('មិនទាន់មានលេខកប៉ាល់', 'No Vessel No.')}</option></select>
      ${!l.length ? `<div class="hint">${IB_API ? t('កំពុងទាញបញ្ជីកប៉ាល់…', 'Loading the vessel list…') : ''}</div>` : ''}
      ${v ? `<div class="vespos"><small>📑 PO ${t('ក្នុងកប៉ាល់នេះ', 'in this vessel')}:</small> ${v.pos.map(o => `<span class="vpo" title="${esc(o.supplier || '')}">${esc(o.po)}</span>`).join('')}</div>` : ''}</div></div>`;
  }
  function formOk(second) {
    const miss = [];
    if (!F.plate) miss.push('#fPlate');
    if (!ticketBy(F.cid) && !F.empty1 && !F.missed1) miss.push('#emptyBox');
    if (!ticketBy(F.cid) && F.missed1 && !F.type) miss.push('#jobBox');
    if (!ticketBy(F.cid) && F.missed1 && F.type === 'In' && !(Number(F.goodsKg) > 0)) miss.push('#fGoods');
    if (!ticketBy(F.cid) && F.missed1 && !String(F.driver || '').trim()) miss.push('#fDriver');   // driver required when the 1st weigh was missed (Kim, 28 Nov 2026)
    // Driver optional again at the 1st weigh (Kim, 26 Nov 2026)
    // Vessel No. removed from the 1st weigh, Note box back (Kim, 19 Nov 2026)   // only on the 1st weigh form; a truck already on site never asks again   // Empty truck? Yes / No required at the 1st weigh (Kim, 12 Nov 2026)
    // Item is optional (Kim, 12 Nov 2026)
    if (second && !isRet() && !destsOf(F.dest).length) miss.push('#fDest');   // Destination required for every truck, load or unload (Kim, 9 Nov 2026)
    if (second && !F.tarp) miss.push('#tarpBox');
    if (second && !F.dns.length) {   // DN needed only when the truck leaves loaded (Out)
      if (dnNeed(ticketBy(F.cid)) || (!ticketBy(F.cid) && !isRet() && ['In', 'Scrap'].indexOf(F.type) < 0)) miss.push('#dnBox');
    }
    if (second && F.dns.length && dnNeed(ticketBy(F.cid))) {   // the kg written on every DN (Kim, 10 Nov 2026)
      const e = $$('[data-dk]').filter(k => !dnKgOf(F, F.dns[+k.dataset.dk]));
      if (e.length) { e.forEach(k => k.classList.add('need')); miss.push('#dnKgMiss'); }
    }
    miss.forEach(s => $(s) && $(s).classList.add('need'));
    if (miss.length) {   // scroll to the first red box so the weigher sees what is missing (Kim, 12 Nov 2026)
      const first = miss.map(q => $(q)).filter(Boolean)[0] || document.querySelector('.need');
      if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); const f = first.matches('input,select,textarea') ? first : first.querySelector('input'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 300); }
      toast(t('សូមបំពេញប្រអប់ពណ៌ក្រហម', 'Fill in the red boxes')); return false;
    }
    return true;
  }
  // Typing a weight by hand: Admins always; everyone when an Admin ticks it in Settings (Kim, 10 Nov 2026). A reason is always needed.
  const manAll = () => String(S().SCALE_MANUAL_ALL || '').toLowerCase() === 'yes';
  const canType = () => isAdmin() || manAll();
  const fromForm = () => ({ plate: F.plate, company: F.company, customer: F.customer, item: F.item, type: F.type, dns: F.type === 'In' ? [] : F.dns.slice(), dnkg: F.dns.reduce((o, d) => { const v = dnKgOf(F, d); if (v) o[d] = v; return o; }, {}), driver: F.driver, dest: F.dest, note: F.type === 'In' && F.vessel && F.vessel !== NO_VES && !ticketBy(F.cid) ? 'Vessel No: ' + F.vessel : F.note, load: F.type === 'In' ? '' : F.load || get('sc_load') || LOAD_DEF, tarp: F.tarp || '', empty1: F.empty1 || '' });

  // Missed 1st weigh (Kim, 28 Nov 2026)
  const emptyOf = plate => { const l = B && B.lastTare ? Number(B.lastTare[normP(plate)]) : 0; if (l > 0) return { kg: l, from: t('ការថ្លឹងឡានទទេចុងក្រោយ', 'last empty weigh') };
    const tr = truckOf(plate); return tr && Number(tr.empty) > 0 ? { kg: Number(tr.empty), from: t('ទម្ងន់ឡានក្នុងបញ្ជីឡាន', 'truck list weight') } : null; };
  function missW1(now) {
    if (F.type === 'In') { const g = Number(F.goodsKg); return g > 0 ? { kg: Math.round(now + g), src: 'Estimate', note: 'Forgot 1st weigh: gross = empty ' + now + ' + goods on paper ' + g + ' kg' } : null; }
    const e = emptyOf(F.plate); return e ? { kg: Math.round(e.kg), src: 'Master', note: 'Forgot 1st weigh: tare from ' + (B && B.lastTare && B.lastTare[normP(F.plate)] ? 'last empty weigh' : 'truck list') } : null;
  }
  function missHtml() {
    const e = F.type !== 'In' ? emptyOf(F.plate) : null;
    return `<div class="alert warn missbox">⚠️ <b>${t('ភ្លេចថ្លឹងលើកទី១', 'Forgot 1st weigh')}</b> · ${t('ត្រូវការ Admin អនុម័ត (Telegram)', 'needs Admin approval (Telegram)')}<br>
      ${F.type === 'In' ? `${t('ឡានទំលាក់ទំនិញរួច៖ វាយទម្ងន់ទំនិញលើក្រដាស', 'Unloaded truck: type the goods kg on the paper')} <span class="req">*</span>
        <input class="in mono${Number(F.goodsKg) > 0 ? '' : ' need'}" id="fGoods" inputmode="numeric" autocomplete="off" value="${esc(F.goodsKg || '')}" placeholder="kg" style="max-width:160px;margin-top:6px">
        <div class="hint">${t('សរុប = ទម្ងន់ឡានទទេឥឡូវ + ទម្ងន់ទំនិញ (ប៉ាន់ស្មាន)', 'Gross = empty truck now + goods kg (estimate)')}</div>`
      : e ? `${t('ទម្ងន់ឡានទទេ', 'Tare')}: <b>${kg(e.kg)} kg</b> (${e.from})` : `<b>${t('គ្មានទម្ងន់ឡានទទេសម្រាប់ឡាននេះទេ', 'No empty weight for this truck')}</b>`}</div>`;
  }
  const apprTxt = x => (x.appr === 'Approved' ? '✅ ' + t('បានអនុម័ត', 'Approved') : x.appr === 'Rejected' ? '❌ ' + t('បានបដិសេធ', 'Rejected') : '⏳ ' + t('រង់ចាំអនុម័ត', 'Waiting for approval')) + (x.apprBy ? ' · ' + x.apprBy : '');
  async function decide(x, a) {
    try { const r = await api('scApprove', { no: x.no, a }); x.appr = r.appr; x.apprBy = r.by; if (LOC[x.cid]) { LOC[x.cid].appr = r.appr; LOC[x.cid].apprBy = r.by; saveLoc(); } toast(apprTxt(x)); }
    catch (e) { toast(e.message); }
    screen();
  }

  function weigh1() {
    if (!formOk(false)) return;
    const w = cur();
    if (!w.ok) { toast(whyNot(w)); return; }
    if (!F.type) { jobPop(); return; }
    if (openTickets().some(x => normP(x.plate) === normP(F.plate))) { toast(t('ឡាននេះកំពុងរង់ចាំថ្លឹងលើកទី២ហើយ។ សូមរើសពីបញ្ជីខាងស្តាំ។', 'This truck is already waiting for its 2nd weigh. Pick it from the list on the right.')); return; }
    const known = tickets().map(x => x.no);
    // Forgot the 1st weigh (Kim, 28 Nov 2026): the truck is on the scale on its way out. Its 1st weight comes from the
    // last empty weigh (load) or from the goods kg on the paper (unload); the 2nd weigh opens at once; an Admin approves.
    const ms = F.missed1 ? missW1(w.kg) : null;
    if (F.missed1 && !ms) { toast(t('គ្មានទម្ងន់ឡានទទេសម្រាប់ឡាននេះទេ។ សូមឲ្យ Admin វាយទម្ងន់។', 'No empty weight for this truck. Ask an Admin to type the weight.')); return; }
    const tk = Object.assign(fromForm(), { cid: uid(), no: CORE.nextNo(S().SCALE_PREFIX || 'WB', new Date(), known), status: 'Open',
      w1: ms ? ms.kg : w.kg, t1: iso(new Date()), s1: ms ? ms.src : w.src, w2: '', t2: '', s2: '', warn: '', op: me().name || '', reason: w.src === 'Manual' ? MANUAL.reason : '' },
      ms ? { missed1: 'Yes', appr: 'Pending', empty1: F.type === 'In' ? 'No' : 'Yes', note: [F.note, ms.note].filter(Boolean).join(' · ') } : {});
    keepPhoto(tk.cid, 1, tk.plate + ' · 1st ' + kg(tk.w1) + ' kg');   // webcam photo (Kim, 10 Nov 2026)
    putTicket(tk);
    { const v = tk.type === 'In' ? (VESSELS || []).find(x => x.vessel === F.vessel) : null;   // every 1st-weigh truck goes to Inbound with a remark Inbound / Outbound (Kim, 9 Dec 2026)
      sendArrive({ no: tk.no, type: tk.type || 'Out', plate: tk.plate, company: tk.company, vessel: tk.type === 'In' && F.vessel !== NO_VES ? F.vessel : '', pos: v ? v.pos.map(o => o.po) : [], kg: tk.w1, time: new Date().toTimeString().slice(0, 5) }); }
    if (tk.type === 'Out') sendGate({ id: tk.no + '_in', kind: 'in', plate: tk.plate, driver: tk.driver || '', company: tk.company || '', ticket: tk.no, kg: tk.w1 });
    MANUAL = null; LASTDONE = '';
    if (ms) {   // straight to the 2nd weigh of this ticket: the truck is still on the scale
      F = { cid: tk.cid, plate: tk.plate, company: tk.company || '', customer: tk.customer || '', item: tk.item || '', type: tk.type || '', dns: [], dnkg: {}, driver: tk.driver || '', dest: '', note: tk.note || '', load: tk.load || '', tarp: '', empty1: tk.empty1 };
      keepForm(); toast('⚠️ ' + tk.no + ' · ' + t('បំពេញ ហើយចុច ថ្លឹងបញ្ចប់', 'Fill in, then Finish weigh'));
      paintForm(); paintLists(); paintLcd(); window.scrollTo(0, 0); return;
    }
    F = EMPTY_F(); keepForm();
    toast('✅ ' + tk.no + ' · ' + t('លើកទី១', '1st') + ' ' + kg(tk.w1) + ' kg');
    paintForm(); paintLists(); paintLcd();
  }

  // "Scale again" (Kim's option A, 9 Nov 2026): a truck parked overnight is weighed again, as often as needed, before its 2nd weigh.
  const againTol = () => Math.max(0, Number(S().SCALE_AGAIN_KG) || 20);
  const lastAgain = x => (x && x.again && x.again.length ? x.again[x.again.length - 1] : null);
  /** A ticket still on site, printed with its last "Scale again" weight as the 2nd weight (Kim, 10 Nov 2026). Finished tickets print as they are. */
  function forPrint(x) {
    const c = x && x.status === 'Open' ? lastAgain(x) : null;
    if (!c) return x;
    const g = CORE.finish(Number(x.w1), Number(c.kg), truckOf(x.plate), S().SCALE_TARE_PCT);
    return Object.assign({}, x, { w2: c.kg, t2: c.t, s2: c.src || 'Scale', gross: g.gross, tare: g.tare, net: g.net, agn: x.again.length });
  }
  const agCls = d => (Math.abs(d) <= againTol() ? 'same' : d > 0 ? 'heavy' : 'light');
  const agTxt = d => (Math.abs(d) <= againTol() ? t('ដូចមុន', 'Same as before') : d > 0 ? t('ធ្ងន់ជាងមុន', 'Heavier than before') : t('ស្រាលជាងមុន', 'Lighter than before'));
  const sgn = d => (d > 0 ? '+' : d < 0 ? '−' : '±') + kg(Math.abs(d));
  const againWarn = (sel, kgv) => { const a = lastAgain(sel), d = a ? Math.round(kgv - Number(a.kg)) : 0;
    return a && d > againTol() ? [{ km: 'ធ្ងន់ជាងការថ្លឹងម្តងទៀតចុងក្រោយ ' + sgn(d) + ' kg', en: 'Heavier than the last scale-again weight by ' + sgn(d) + ' kg' }] : []; };
  // DN kg check (Kim's option A, 10 Nov 2026): the weigher types the kg written on each DN; the DN total must match the
  // scale net within ± SCALE_DN_VAR_KG (120 kg unless an Admin changes it in Settings).
  const dnTol = () => { const v = S().SCALE_DN_VAR_KG; return v === '' || v == null || isNaN(Number(v)) ? 120 : Math.max(0, Number(v)); };
  const dnKgOf = (x, d) => { const v = x && x.dnkg ? Number(x.dnkg[d]) : 0; return v > 0 ? v : 0; };
  const dnSum = x => { const l = x.dns || []; return !l.length || l.some(d => !dnKgOf(x, d)) ? null : l.reduce((a, d) => a + dnKgOf(x, d), 0); };
  // Pallet Kg (Kim, 26 Nov 2026): lightest weigh marked Empty + pallets minus lightest marked Empty truck. Taken off the
  // net when the tare was weighed without the pallets, so the net is the cargo only.
  const palletKg = x => { const w = [{ kg: Number(x.w1), e: x.empty1 }].concat((x.again || []).map(c => ({ kg: Number(c.kg), e: c.e }))).filter(o => o.kg > 0);
    const lo = e => { const l = w.filter(o => o.e === e).map(o => o.kg); return l.length ? Math.min.apply(null, l) : null; };
    const em = lo('Yes'), pa = lo('Pallet'); return em != null && pa != null && pa > em && Number(x.tare) < pa ? Math.round(pa - em) : 0; };
  const cargoNet = x => (x.net === '' || x.net == null ? x.net : Math.round(Number(x.net) - palletKg(x)));
  const dnCheck = x => { const s = dnSum(x); if (s == null || x.net === '' || x.net == null) return null; const d = Math.round(Number(cargoNet(x)) - s); return { sum: s, d, ok: Math.abs(d) <= dnTol() }; };
  const dnList = x => (x.dns || []).map(d => (dnKgOf(x, d) ? d + ' (' + kg(dnKgOf(x, d)) + ' kg)' : d)).join(', ');
  const dnWarn = (sel, kgv) => { const s = dnSum(F); if (s == null) return []; const d = Math.round(Math.abs(kgv - Number(sel.w1)) - s);
    return Math.abs(d) > dnTol() ? [{ km: 'ទម្ងន់ DN សរុប ' + kg(s) + ' kg ខុសពីទម្ងន់សុទ្ធ ' + sgn(d) + ' kg (អនុញ្ញាត ±' + dnTol() + ' kg)', en: 'DN total ' + kg(s) + ' kg differs from the scale net by ' + sgn(d) + ' kg (allowed ±' + dnTol() + ' kg)' }] : []; };
  function paintDnCmp() {
    const box = $('#dnCmp');
    if (!box) return;
    const sel = ticketBy(F.cid), l = F.dns, ks = l.map(d => dnKgOf(F, d)), got = ks.filter(Boolean).length, sum = ks.reduce((a, b) => a + b, 0);
    const tot = got ? kg(sum) + ' kg' : '—';
    if ($('#dnTot') && $('#dnTot').textContent !== tot) $('#dnTot').textContent = tot;
    const w = cur(), net = sel && w.kg != null && sel.w1 !== '' && sel.w1 != null ? Math.abs(w.kg - Number(sel.w1)) : null;
    let h;
    if (got < l.length) h = `<div class="dncmp wait">🧮 ${t('វាយ kg ដែលសរសេរលើ DN នីមួយៗ', 'Type the kg written on each DN')} (${got}/${l.length})</div>`;
    else if (net == null) h = `<div class="dncmp wait">⚖️ ${t('រង់ចាំទម្ងន់ពីជញ្ជីង', 'Waiting for the scale weight')}</div>`;
    else {
      const d = Math.round(net - sum), ok = Math.abs(d) <= dnTol();
      h = `<div class="dncmp ${ok ? 'ok' : 'bad'}"><div><small>${t('សរុប DN', 'DN total')}</small><b>${kg(sum)}</b></div><div><small>${t('ទម្ងន់សុទ្ធជញ្ជីង', 'Scale net')}</small><b>${kg(net)}</b></div>
        <div><small>${t('ខុសគ្នា', 'Difference')}</small><b>${sgn(d)}</b></div><div class="vd"><b>${ok ? '✅ ' + t('ត្រូវគ្នា', 'Match') : '❌ ' + t('ខុសគ្នា', 'Variance')}</b><small>${t('អនុញ្ញាត', 'Allowed')} ±${kg(dnTol())} kg</small></div></div>`;
    }
    if (box._h !== h) { box._h = h; box.innerHTML = h; }
  }
  // Each "Scale again" asks Empty truck? (Kim, 18 Nov 2026)
  function scaleAgain(e) {
    const sel = ticketBy(F.cid);
    if (!sel || !formOk(false)) return;
    const w = cur();
    if (!w.ok) { toast(whyNot(w)); return; }
    const a = lastAgain(sel);
    if (a && Date.now() - new Date(a.t) < 60000 && Math.abs(Number(a.kg) - w.kg) <= againTol()) { toast(t('បានរក្សាទុករួចហើយ', 'Already saved')); return; }   // one tap = one row
    if (typeof e !== 'string') {
      const back = document.createElement('div');
      back.className = 'popwrap';
      back.innerHTML = `<div class="popbox stdlg" role="dialog" aria-modal="true"><h3>🔁 ${t('ថ្លឹងម្តងទៀត', 'Scale again')} · ${esc(sel.plate)}</h3>
        <p class="hint">${t('ឡានទទេ?', 'Empty truck?')} <span class="req">*</span></p>
        <div class="chips">${EMPTY_OPTS.map(o => `<button type="button" class="chip" data-ae="${o[0]}">${t(o[1], o[2])}</button>`).join('')}</div>
        <div class="btns mt"><span class="sp"></span><button type="button" class="btn" id="aeNo">${t('បោះបង់', 'Cancel')}</button></div></div>`;
      back.querySelectorAll('[data-ae]').forEach(b => { b.onclick = () => { back.remove(); scaleAgain(b.dataset.ae); }; });
      back.querySelector('#aeNo').onclick = () => back.remove();
      back.addEventListener('click', ev => { if (ev.target === back) back.remove(); });
      document.body.appendChild(back);
      return;
    }
    const c = { t: iso(new Date()), kg: w.kg, diff: Math.round(w.kg - (a ? Number(a.kg) : Number(sel.w1))), by: me().name || '', src: w.src, e: e };
    putTicket(Object.assign({}, sel, fromForm(), { again: (sel.again || []).concat(c) }));
    MANUAL = null; PENDING = null; LASTDONE = sel.cid;   // Print / PDF under the buttons, as after the 2nd weigh
    F = EMPTY_F(); keepForm();
    if (get('sc_autoprint') === '1') printTicket(forPrint(ticketBy(sel.cid)));
    toast('🔁 ' + sel.plate + ' · ' + kg(w.kg) + ' kg · ' + t('រក្សាទុកហើយ (មិនទាន់ចេញ)', 'saved, still on site'));
    paintForm(); paintLists(); paintLcd();
  }
  function againRows(x) {
    const l = x.again || [];
    return l.map((c, i) => `<div class="agrow">🔁 <span>${t('ថ្លឹងម្តងទៀត', 'Scale again')} #${i + 1}</span> <b class="mono">${kg(c.kg)} kg</b> <span class="muted">· ${dmy(c.t).slice(0, 5)} ${hm(c.t)}${c.e ? ' · ' + emptyTxt(c.e) : ''}${c.by ? ' · ' + esc(c.by) : ''}</span>${i === l.length - 1 ? `<span class="agnow">${t('ឥឡូវ', 'Now')} <b id="agNow" class="agd">—</b></span>` : ''}</div>`).join('');
  }
  function saveOpen() {
    const sel = ticketBy(F.cid);
    if (!sel || !formOk(false)) return;
    putTicket(Object.assign({}, sel, fromForm()));
    toast(t('បានរក្សាទុក', 'Saved'));
    paintLists();
  }

  function weigh2(force) {
    const sel = ticketBy(F.cid);
    if (!sel || !formOk(true)) return;
    const w = cur();
    if (!w.ok) { toast(whyNot(w)); return; }
    const f = CORE.finish(Number(sel.w1), w.kg, truckOf(F.plate), S().SCALE_TARE_PCT);
    f.warn = f.warn.concat(againWarn(sel, w.kg), dnWarn(sel, w.kg));   // heavier than the last "Scale again" (Kim, 9 Nov 2026)
    if (f.warn.length && !force) { PENDING = { kg: w.kg, src: w.src, warn: f.warn }; paintWarn(); return; }
    const use = force && PENDING ? PENDING : { kg: w.kg, src: w.src, warn: f.warn };
    const g = CORE.finish(Number(sel.w1), use.kg, truckOf(F.plate), S().SCALE_TARE_PCT);
    g.warn = g.warn.concat(againWarn(sel, use.kg), dnWarn(sel, use.kg));
    const ds = dnSum(F);
    const reason = [sel.reason, use.src === 'Manual' && MANUAL ? MANUAL.reason : ''].filter(Boolean).join(' · ');
    const tk = Object.assign({}, sel, fromForm(), { type: F.type || sel.type || 'Out', status: 'Done', w2: use.kg, t2: iso(new Date()), s2: use.src, gross: g.gross, tare: g.tare, net: g.net,
      warn: g.warn.map(x => x.en).join(' | '), reason: reason, dnTot: ds == null ? '' : ds, dnVar: ds == null ? '' : g.net - ds });
    PENDING = null; MANUAL = null;
    keepPhoto(tk.cid, 2, tk.plate + ' · 2nd ' + kg(tk.w2) + ' kg · Net ' + kg(tk.net) + ' kg');
    putTicket(tk);
    if (sel.type !== tk.type) sendArrive({ no: tk.no, type: tk.type, plate: tk.plate, company: tk.company, kg: tk.w1 });   // ticked another way at the 2nd weigh: only the Remark changes (Kim, 9 Dec 2026)
    if (tk.type === 'Out') sendGate({ id: tk.no + '_out', kind: 'out', plate: tk.plate, ticket: tk.no, kg: tk.w2, net: tk.net, dns: (tk.dns || []).slice() });
    LASTDONE = tk.cid;
    F = EMPTY_F(); keepForm();
    paintForm(); paintLists(); paintLcd();
    // The PDF (from the Word template when there is one, else the built-in ticket) goes up to Drive with the ticket.
    if (get('sc_autoprint') === '1') printTicket(tk);   // print first; the Drive PDF waits its turn
    bestPdf(tk).then(b64 => { if (b64 && set('sc_pdf_' + tk.cid, b64) && LOC[tk.cid]) { LOC[tk.cid].v = (Number(LOC[tk.cid].v) || 0) + 1; if (Q.indexOf(tk.cid) < 0) Q.push(tk.cid); saveLoc(); flush(); } }).catch(() => {});
  }

  // Warnings at the 2nd weigh show in a pop-up, easy to see (Kim, 24 Nov 2026)
  function paintWarn() {
    const old = $('#warnPop');
    if (old) old.remove();
    if ($('#warnBox')) $('#warnBox').innerHTML = '';
    if (!PENDING) return;
    const back = document.createElement('div');
    back.className = 'popwrap'; back.id = 'warnPop';
    back.innerHTML = `<div class="popbox warnpop" role="alertdialog" aria-modal="true"><h3>⚠️ ${t('សូមពិនិត្យមុនរក្សាទុក', 'Please check before saving')}</h3>
      ${PENDING.warn.map(x => `<div class="wline">⚠️ ${esc(t(x.km, x.en))}</div>`).join('')}
      <div class="btns"><button type="button" class="btn big" id="wCancel">${t('បោះបង់ ហើយពិនិត្យ', 'Cancel and check')}</button><button type="button" class="btn warnbtn big" id="wForce">${t('នៅតែរក្សាទុកដដែរ', 'Save anyway')}</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector('#wCancel').onclick = () => { PENDING = null; paintWarn(); };
    back.querySelector('#wForce').onclick = () => { back.remove(); weigh2(true); };
    back.querySelector('#wCancel').focus();
  }

  function doneHtml(tk) {
    if (!tk) return '';
    tk = forPrint(tk);
    if (tk.agn) return `<div class="donebox"><div><b>🔁 ${esc(tk.no)}</b> · ${esc(tk.plate)} · ${t('ថ្លឹងម្តងទៀត', 'Scale again')} <b>${kg(tk.w2)} kg</b> · ${t('សុទ្ធ', 'Net')} <b>${kg(tk.net)} kg</b> <span class="badge follow">${t('មិនទាន់ចេញ', 'Still on site')}</span></div>
      <div class="btns"><button type="button" class="btn ok" data-print="${esc(tk.cid)}">🖨 ${t('បោះពុម្ព', 'Print')}</button><button type="button" class="btn" data-pdf="${esc(tk.cid)}">📄 PDF</button></div></div>`;
    return `<div class="donebox"><div><b>✅ ${esc(tk.no)}</b> · ${esc(tk.plate)} · ${t('សុទ្ធ', 'Net')} <b>${kg(tk.net)} kg</b>${tk.warn ? ` <span class="badge pending">⚠️ ${t('មានការព្រមាន', 'Warning')}</span>` : ''}</div>
      <div class="btns"><button type="button" class="btn ok" data-print="${esc(tk.cid)}">🖨 ${t('បោះពុម្ព', 'Print')}</button><button type="button" class="btn" data-pdf="${esc(tk.cid)}">📄 PDF</button></div></div>`;
  }
  function bindDone() {
    $$('[data-print]').forEach(b => { b.onclick = () => { const tk = ticketBy(b.dataset.print); if (tk) printTicket(forPrint(tk)); }; });
    $$('[data-qlabel]').forEach(b => { b.onclick = () => printQueueLabel(b.dataset.qlabel); });
    $$('[data-pdf]').forEach(b => { b.onclick = async () => { const tk = ticketBy(b.dataset.pdf); if (!tk) return; busy(b, true); try { await downloadPdf(forPrint(tk)); } catch (e) { toast(e.message); } busy(b, false); }; });
  }

  let lcdRaf = 0;
  const lcdSoon = () => { if (!lcdRaf) lcdRaf = requestAnimationFrame(() => { lcdRaf = 0; paintLcd(); }); };
  function paintLcd() {
    paintDnCmp();
    const el = $('#lcd');
    if (el) {
      const w = cur();
      const state = MANUAL ? ['manual', '✍ ' + t('វាយដោយដៃ', 'TYPED')] : !w.live ? ['off', SER.on ? t('គ្មានសញ្ញា', 'NO SIGNAL') : t('មិនទាន់ភ្ជាប់', 'NOT CONNECTED')]
        : w.stable ? ['ok', t('មានលំនឹង', 'STABLE')] : ['move', t('កំពុងរំកិល', 'MOVING')];
      el.className = 'lcd ' + state[0];
      const num = `${w.kg != null ? kg(w.kg) : '-----'}<span>kg</span>`;
      // At the 2nd weigh (a waiting truck is picked): live weight, 1st weight and net side by side (Kim's option C).
      const sel = ticketBy(F.cid);
      let nums = `<div class="num">${num}</div>`;
      if (sel && sel.status === 'Open' && sel.w1 !== '' && sel.w1 != null && lastAgain(sel)) {
        // After "Scale again" (Kim's option A, 9 Nov 2026): 1st weigh, last scale-again weight, change since then, net.
        const w1 = Number(sel.w1), a = lastAgain(sel), ref = Number(a.kg), has = w.kg != null, d = has ? Math.round(w.kg - ref) : 0, cls = has ? agCls(d) : '';
        nums = `<div class="cell"><div class="lab">${t('ទម្ងន់ឥឡូវ (លើកទី២)', 'Now (2nd weigh)')}</div><div class="num">${num}</div><div class="sub">${!has || w.kg >= w1 ? 'Gross' : 'Tare'}</div></div>
          <div class="cell"><div class="lab">${t('ទម្ងន់លើកទី១', '1st weigh')}</div><div class="num n1">${kg(w1)}</div><div class="sub">${dmy(sel.t1).slice(0, 5)} ${hm(sel.t1)}</div></div>
          <div class="cell ag"><div class="lab">🔁 ${t('ថ្លឹងម្តងទៀត', 'Scale again')}</div><div class="num n1">${kg(ref)}</div><div class="sub">${dmy(a.t).slice(0, 5)} ${hm(a.t)}</div></div>
          <div class="cell ow ${!has ? 'none' : cls === 'same' ? 'ok' : cls === 'heavy' ? 'over' : 'light'}"><div class="lab">${!has ? t('ខុសពីមុន', 'Change') : (cls === 'same' ? '✅ ' : cls === 'heavy' ? '⚠️ ' : '⬇️ ') + agTxt(d)}</div><div class="owv">${has ? sgn(d) + ' kg' : '—'}</div><div class="sub">${t('អនុញ្ញាត', 'Allowed')} ±${againTol()} kg</div></div>
          <div class="cell net"><div class="lab">${t('ទម្ងន់សុទ្ធ', 'Net')}</div><div class="num nn">${has ? kg(Math.abs(w.kg - w1)) : '-----'}</div><div class="sub">${has ? typeName(F.type || 'Out') : '&nbsp;'}</div></div>`;
      } else if (sel && sel.status === 'Open' && sel.w1 !== '' && sel.w1 != null) {
        const w1 = Number(sel.w1), has = w.kg != null, liveGross = !has || w.kg >= w1;
        const G = t('ទម្ងន់សរុប', 'Gross'), T = t('ឡានទទេ', 'Tare');
        nums = `<div class="cell"><div class="lab">${t('ទម្ងន់ឥឡូវ (លើកទី២)', 'Now (2nd weigh)')}</div><div class="num">${num}</div><div class="sub">${liveGross ? G : T}</div></div>
          <div class="cell"><div class="lab">${t('ទម្ងន់លើកទី១', '1st weigh')}</div><div class="num n1">${kg(w1)}</div><div class="sub">${liveGross ? T : G} · ${hm(sel.t1)}${sel.s1 && sel.s1 !== 'Scale' ? ' · ' + esc(sel.s1) : ''}</div></div>
          <div class="cell net"><div class="lab">${t('ទម្ងន់សុទ្ធ', 'Net')}</div><div class="num nn">${has ? kg(Math.abs(w.kg - w1)) : '-----'}</div><div class="sub">${has ? typeName(F.type || 'Out') : '&nbsp;'}</div></div>`;
        // Over weight (Kim, 12 Nov 2026): goods allowed = Max. Gross Weight − Inspected Vehicle Weight; red when over.
        // Without an Inspected weight, the gross is checked against Max. Gross Weight (8 Nov 2026).
        const trk = truckOf(F.plate || sel.plate);
        const gross = has ? Math.max(w.kg, w1) : w1, net = has ? Math.abs(w.kg - w1) : 0;
        const ov = CORE.overOf(trk, net, gross);
        const lim = ov && ov.allow ? `${t('ទំនិញអនុញ្ញាត', 'Goods allowed')} ${kg(ov.allow)} kg` : ov ? `${t('អតិបរមា', 'Max')} ${kg(ov.max)} kg` : '';
        if (!ov) nums += `<div class="cell ow none"><div class="lab">${t('លើសទម្ងន់?', 'Over weight?')}</div><div class="owv">—</div><div class="sub">${t('មិនទាន់មានទម្ងន់សរុបអតិបរមា', 'No Max. Gross Weight')}</div></div>`;
        else if (ov.allow && !has) nums += `<div class="cell ow none"><div class="lab">${t('លើសទម្ងន់?', 'Over weight?')}</div><div class="owv">—</div><div class="sub">${lim}</div></div>`;
        else if (ov.over > 0) nums += `<div class="cell ow over"><div class="lab">⚠️ ${t('លើសទម្ងន់', 'OVER WEIGHT')}</div><div class="owv">+${kg(ov.over)} kg</div><div class="sub">${lim}</div></div>`;
        else nums += `<div class="cell ow ok"><div class="lab">✅ ${t('មិនលើសទម្ងន់', 'Not over weight')}</div><div class="owv">${kg(-ov.over)} kg</div><div class="sub">${t('នៅសល់', 'left')} · ${lim}</div></div>`;
      }
      const side = `<div class="side"><span class="st">${state[1]}</span>
          <span>${SIM.on ? '🧪 ' + t('ម៉ាស៊ីនសាកល្បង', 'Simulator') : SER.on ? '🔌 ' + t('ភ្ជាប់ជញ្ជីង', 'Scale connected') + ' · ' + conn().baud : ''}</span>
          ${SER.finding ? `<span class="err">🔍 ${esc(SER.finding)}</span>` : SER.on && !w.live && !SIM.on && Date.now() - SER.since > 3000 ? `<span class="err">${esc(noSignalWhy())}</span>` : ''}
          <div class="lcdbtns">
          ${!SER.on && !SIM.on && !MANUAL ? `<button type="button" class="btn conn" id="connBtn">🔌 ${t('ភ្ជាប់ជញ្ជីង', 'Connect scale')}</button>` : ''}
          ${!SER.on && !SIM.on && SER.lastPort ? `<button type="button" class="btn conn2" id="reconBtn">🔄 ${t('ភ្ជាប់ឡើងវិញ', 'Reconnect')}</button>` : ''}
          ${SER.on && !SER.finding ? `<button type="button" class="btn conn2" id="reconBtn">🔄 ${t('ភ្ជាប់ឡើងវិញ', 'Reconnect')}</button><button type="button" class="btn conn2" id="offBtn">⏏ ${t('ផ្តាច់', 'Disconnect')}</button>` : ''}
          ${SER.on && !w.live && !SIM.on && !SER.finding && Date.now() - SER.since > 3000 ? `<button type="button" class="btn conn" id="findBtn">🔍 ${t('រកការកំណត់ដោយខ្លួនឯង', 'Find settings')}</button>` : ''}
          </div>
          ${SER.err ? `<span class="err">${esc(SER.err)}</span>` : ''}</div>`;
      // only the number changes many times a second; the buttons are drawn again only when they change, so clicks are not lost
      if (el._side === side && el.querySelector('.nums')) { const n = el.querySelector('.nums'); if (n._h !== nums) { n._h = nums; n.innerHTML = nums; } paintButtons(); return paintRaw(); }
      el._side = side;
      el.innerHTML = `<div class="nums">${nums}</div>` + side;
      el.querySelector('.nums')._h = nums;
      const cb = $('#connBtn');
      if (cb) cb.onclick = () => serialStart(true);
      if ($('#reconBtn')) $('#reconBtn').onclick = () => serialStart(false);
      if ($('#offBtn')) $('#offBtn').onclick = () => { SER.off = true; serialStop().then(paintLcd); };
      if ($('#findBtn')) $('#findBtn').onclick = findSettings;
    }
    paintButtons();
    paintRaw();
  }
  function paintRaw() {
    const raw = $('#rawBox');
    if (raw) { raw.textContent = SER.raw.replace(/[\x00-\x1f]/g, c => c === '\n' ? '⏎\n' : c === '\r' ? '' : '[' + c.charCodeAt(0).toString(16).padStart(2, '0') + ']') || '—'; const pw = $('#rawKg'); if (pw) pw.textContent = SER.st.kg == null ? '—' : kg(SER.st.kg) + ' kg' + (SER.st.isStable() ? ' · STABLE' : ''); }
  }
  /** Why there is no weight: nothing arrives, or something arrives that can't be read. */
  function noSignalWhy() {
    if (!SER.bytes || Date.now() - SER.lastByte > 3000) return t('គ្មានទិន្នន័យពីជញ្ជីងទេ។ ពិនិត្យខ្សែ ច្រក COM ឬការកំណត់ផ្ញើទិន្នន័យលើក្បាលជញ្ជីង។', 'Nothing is coming from the scale. Check the cable, the COM port, or the indicator\'s output setting.');
    return t('មានទិន្នន័យមក តែអានមិនបាន។ ចុច "រកការកំណត់"។', 'Data is coming but can\'t be read. Press "Find settings".');
  }
  /** Tries the usual Keli settings one by one until a weight is read (about 2.5 s each). */
  async function findSettings() {
    const tries = [];
    [9600, 4800, 2400, 1200, 19200].forEach(b => { tries.push({ baud: b, bits: 8, parity: 'none', stop: 1 }); });
    [9600, 4800, 2400, 1200].forEach(b => { tries.push({ baud: b, bits: 7, parity: 'even', stop: 1 }); });
    const keep = conn();
    for (let i = 0; i < tries.length; i++) {
      const c = Object.assign({}, keep, tries[i], { fmt: 'auto' });
      SER.finding = t('កំពុងសាក', 'Trying') + ' ' + c.baud + ' ' + c.bits + (c.parity === 'none' ? 'N' : 'E') + '1 (' + (i + 1) + '/' + tries.length + ')';
      set('sc_conn', JSON.stringify(c));
      await serialStart(false);
      const t0 = Date.now();
      while (Date.now() - t0 < 2500 && !(SER.last > t0)) await new Promise(r => setTimeout(r, 200));
      if (SER.last > t0) {
        SER.finding = '';
        toast('✅ ' + t('រកឃើញ', 'Found') + ': ' + c.baud + ' ' + c.bits + (c.parity === 'none' ? 'N' : 'E') + '1');
        paintLcd(); if (/^#\/?set\/scale/.test(location.hash)) setScale();
        return;
      }
    }
    SER.finding = '';
    set('sc_conn', JSON.stringify(keep));
    await serialStart(false);
    toast(t('រកមិនឃើញ។ សូមផ្ញើរូបប្រអប់ "ទិន្នន័យពីជញ្ជីង" ក្នុង ការកំណត់ › ការភ្ជាប់ជញ្ជីង មក Claude។', 'Not found. Send Claude a screenshot of "Data from the scale" in Settings › Scale connection.'));
  }
  function paintButtons() {
    const w = cur();
    const b1 = $('#w1Btn'), b2 = $('#w2Btn');
    if (b1) b1.classList.toggle('wait', !w.ok);
    if (b2) b2.classList.toggle('wait', !w.ok);
    if ($('#agBtn')) $('#agBtn').classList.toggle('wait', !w.ok);
    const sel = F.cid ? ticketBy(F.cid) : null;
    if (sel && $('#w2now')) {
      $('#w2now').textContent = w.kg != null ? kg(w.kg) : '—';
      $('#netNow').textContent = w.kg != null ? kg(Math.abs(w.kg - Number(sel.w1))) : '—';
    }
    const an = $('#agNow'), la = sel ? lastAgain(sel) : null;
    if (an && la) { const d = w.kg != null ? Math.round(w.kg - Number(la.kg)) : null; an.textContent = d == null ? '—' : sgn(d) + ' kg'; an.className = 'agd' + (d == null ? '' : ' ' + agCls(d)); }
  }

  function paintLists() {
    if ($('#site')) {
      const all0 = openTickets();
      const all = SITEJOB ? all0.filter(x => (x.type || 'Out') === SITEJOB) : all0;
      const q = String(SITEQ || '').toLowerCase().replace(/[\s\-.]/g, '');
      const open = q ? all.filter(x => [x.plate, x.company].join(' ').toLowerCase().replace(/[\s\-.]/g, '').indexOf(q) >= 0) : all;
      $('#siteCnt').textContent = all.length ? '(' + (q ? open.length + ' / ' : '') + all.length + ')' : '';
      $('#site').innerHTML = q && all.length && !open.length ? `<div class="empty">${t('រកមិនឃើញ', 'No match')}</div>` : open.length ? `<div class="tbl"><table><tr><th>${t('ឡាន', 'Truck')}</th><th>${t('ក្រុមហ៊ុនឡាន', 'Company')}</th><th>${t('ថ្ងៃចូល', 'Date In')}</th><th>DN</th><th>${t('ម៉ោងចូល', 'In')}</th><th class="r">${t('លើកទី១', '1st')}</th><th>${t('រង់ចាំ', 'Wait')}</th>${isAdmin() ? '<th></th>' : ''}</tr>
        ${open.map(x => { const m = Math.round((Date.now() - new Date(x.t1)) / 60000); return `<tr class="pick${x.cid === F.cid ? ' on' : ''}${x.err ? ' errrow' : ''}" data-open="${esc(x.cid)}"><td><b>${esc(x.plate)}</b>${lastAgain(x) ? ` <span class="agpill">🔁 ${kg(lastAgain(x).kg)}${x.again.length > 1 ? ' · ' + x.again.length + '×' : ''}</span>` : ''}</td><td>${esc(x.company || '')}</td><td class="nw">${dmy(x.t1).slice(0, 5)}</td><td>${x.dns && x.dns.length ? x.dns.length : '<span class="need-t">0</span>'}</td><td>${hm(x.t1)}</td><td class="r mono">${kg(x.w1)}</td><td><span class="badge ${m > 120 ? 'pending' : 'approved'}">${m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + pad(m % 60)}</span></td>${isAdmin() ? `<td class="nw rowacts"><button type="button" class="rowic" data-tedit="${esc(x.cid)}" title="${t('កែ', 'Edit')}" aria-label="Edit">✏️</button><button type="button" class="rowic del" data-tdel="${esc(x.cid)}" title="${t('លុប', 'Delete')}" aria-label="Delete">🗑</button></td>` : ''}</tr>`; }).join('')}</table></div>
        <p class="hint">${t('ចុចលើឡាន ដើម្បីថ្លឹងលើកទី២', 'Tap a truck to load it for the 2nd weigh')}</p>`
        : `<div class="empty">${t('គ្មានឡានរង់ចាំ', 'No truck waiting')}</div>`;
      fitSite();
      // Admin: edit or delete a waiting truck from the list (Kim, 9 Nov 2026)
      $$('#site [data-tedit]').forEach(b => { b.onclick = e => { e.stopPropagation(); location.hash = '#/t/' + encodeURIComponent(b.dataset.tedit) + '?edit'; }; });
      $$('#site [data-tdel]').forEach(b => { b.onclick = e => { e.stopPropagation(); location.hash = '#/t/' + encodeURIComponent(b.dataset.tdel) + '?void'; }; });
      $$('[data-open]').forEach(r => { r.onclick = () => { const x = ticketBy(r.dataset.open); if (!x) return; F = { cid: x.cid, plate: x.plate, company: x.company || '', customer: x.customer || '', item: x.item || '', type: x.type || '', dns: (x.dns || []).slice(), dnkg: Object.assign({}, x.dnkg || {}), driver: x.driver || '', dest: x.dest || '', note: x.note || '', load: x.load || '', tarp: x.tarp || '', empty1: x.empty1 || '' }; keepForm(); PENDING = null; LASTDONE = ''; paintForm(); paintLists(); paintLcd(); window.scrollTo(0, 0); loadFromDelivery(x); }; });
    }
    if ($('#todayList')) {
      const td = today();
      const list = tickets().filter(x => x.status !== 'Open' && String(x.t2 || x.t1).slice(0, 10) === td).sort((a, b) => String(b.t2).localeCompare(String(a.t2)));
      const done = list.filter(x => x.status === 'Done');
      $('#todayCnt').textContent = done.length ? '· ' + done.length + ' ' + t('ប័ណ្ណ', 'tickets') + ' · ' + kg(done.reduce((s, x) => s + Number(x.net || 0), 0) / 1000) + ' t' : '';
      $('#todayList').innerHTML = list.length ? ticketTable(list) : `<div class="empty">${t('មិនទាន់មានប័ណ្ណថ្ងៃនេះ', 'No tickets yet today')}</div>`;
      bindTable();
    }
  }
  function ticketTable(list) {
    const SB = SCANBAD();
    return `<div class="tbl fit"><table class="tt"><tr><th>${t('លេខប័ណ្ណ', 'Ticket')}</th><th>${t('ស្ថានភាព', 'Status')}</th><th>${t('ឡាន', 'Truck')}</th><th>DN</th><th>${t('ឡើង / ទំលាក់', 'Load / Unload')}</th><th>${t('ទំនិញ', 'Item')}</th><th>${t('ម៉ោងចូល–ចេញ', 'In–Out time')}</th><th class="r">Gross</th><th class="r">Tare</th><th class="r">Net</th><th></th></tr>
      ${list.map(x => `<tr class="pick${x.status === 'Void' ? ' void' : ''}${x.err ? ' errrow' : ''}${SB[x.no] ? ' scanbad' : ''}" title="${esc(SB[x.no] || '')}" data-tk="${esc(x.cid || x.no)}"><td class="mono">${esc(x.no)}</td><td${isAdmin() && x.cid ? ` class="stchg" data-stchg="${esc(x.cid)}" title="${t('ចុចដើម្បីប្តូរស្ថានភាព', 'Click to change the status')}"` : ''}>${x.status === 'Void' ? `<span class="badge rejected">${t('បានលុប', 'Cancelled')}</span>` : x.status === 'Open' ? `<span class="badge follow">${t('នៅលើទីតាំង', 'On site')}</span>` : `<span class="badge approved">${t('រួចរាល់', 'Done')}</span>`}${isAdmin() && x.cid ? ' <span class="stcaret" aria-hidden="true">▾</span>' : ''}</td><td>${esc(x.plate)}</td><td>${esc((x.dns || []).join(', '))}</td><td>${typeOf(x) === 'In' ? '⬇️ ' + typeName('In') : typeOf(x) === 'Out' ? '⬆️ ' + typeName('Out') : ''}</td><td>${esc(x.item || '')}</td>
        <td>${dmy(x.t1) === dmy(new Date().toISOString()) ? '' : dmy(x.t1) + ' '}${hm(x.t1)}${x.t2 ? '–' + hm(x.t2) : ''}</td><td class="r mono">${kg(x.gross)}</td><td class="r mono">${kg(x.tare)}</td><td class="r mono"><b>${kg(x.net)}</b></td>
        <td class="nw">${x.warn ? '<span title="' + esc(warnTxt(x.warn)) + '">⚠️</span>' : ''}${[x.s1, x.s2].some(s => s === 'Manual') ? '<span title="Manual">✍</span>' : ''}${[x.s1, x.s2].some(s => s === 'Simulator') ? '<span title="Simulator">🧪</span>' : ''}${x.err ? '<span title="' + esc(x.err) + '">❗</span>' : Q.indexOf(x.cid) >= 0 ? '<span title="' + t('រង់ចាំផ្ញើ', 'Waiting to send') + '">⏳</span>' : ''}</td></tr>`).join('')}</table></div>`;
  }
  function bindTable() {
    $$('[data-tk]').forEach(r => { r.onclick = () => { location.hash = '#/t/' + encodeURIComponent(r.dataset.tk); }; });
    $$('[data-stchg]').forEach(c => { c.onclick = e => { e.stopPropagation(); const x = ticketBy(c.dataset.stchg) || ((LIST.rows || []).find(y => y.cid === c.dataset.stchg)); if (x) statusDialog(x); }; });
  }
  /** Admin: change a ticket's status from the list (Kim, 14 Nov 2026). Cancel needs a reason, like the 🗑 button. */
  function statusDialog(x) {
    const back = document.createElement('div');
    back.className = 'popwrap';
    let pick = x.status;
    const OPTS = [['Open', 'follow', '🚚 ' + t('នៅលើទីតាំង', 'On site')], ['Done', 'approved', '✅ ' + t('រួចរាល់', 'Done')], ['Void', 'rejected', '🗑 ' + t('បានលុប', 'Cancelled')]];
    const draw = () => {
      back.innerHTML = `<div class="popbox stdlg" role="dialog" aria-modal="true"><h3>${t('ប្តូរស្ថានភាព', 'Change status')} · <span class="mono">${esc(x.no)}</span></h3>
        <p class="hint">${esc(x.plate)}${x.w2 === '' || x.w2 == null ? ' · ' + t('មិនទាន់ថ្លឹងលើកទី២', 'no 2nd weigh yet') : ''}</p>
        <div class="chips">${OPTS.map(o => `<button type="button" class="chip${pick === o[0] ? ' on' : ''}" data-st="${o[0]}"${o[0] === 'Done' && (x.w2 === '' || x.w2 == null) ? ' disabled' : ''}>${o[2]}</button>`).join('')}</div>
        <label class="mt" style="display:block">${t('មូលហេតុ', 'Reason')}${pick === 'Void' ? ' <span class="req">*</span>' : ''}<textarea class="in" id="stWhy" rows="2"></textarea></label>
        <div class="btns mt"><span class="sp"></span><button type="button" class="btn" id="stNo">${t('បោះបង់', 'Cancel')}</button><button type="button" class="btn ok" id="stOk"${pick === x.status ? ' disabled' : ''}>💾 ${t('រក្សាទុក', 'Save')}</button></div></div>`;
      back.querySelectorAll('[data-st]').forEach(b => { b.onclick = () => { const why = back.querySelector('#stWhy').value; pick = b.dataset.st; draw(); back.querySelector('#stWhy').value = why; }; });
      back.querySelector('#stNo').onclick = () => back.remove();
      back.querySelector('#stOk').onclick = () => {
        const why = back.querySelector('#stWhy').value.trim();
        if (pick === 'Void' && !why) { back.querySelector('#stWhy').classList.add('need'); back.querySelector('#stWhy').focus(); return; }
        back.remove();
        const tk = Object.assign({}, x, { status: pick, reason: why || t('Admin ប្តូរស្ថានភាព', 'Status changed by Admin') });
        putTicket(tk);
        (LIST.rows || []).forEach(y => { if (y.cid === x.cid) y.status = pick; });
        toast('✔ ' + x.no + ' → ' + stName(pick));
        if (typeof paintListBody === 'function' && $('#lBody')) paintListBody(); else route();
      };
    };
    back.addEventListener('click', e => { if (e.target === back) back.remove(); });
    draw();
    document.body.appendChild(back);
  }

  // ---------------------------------------------------------------- ticket list, search, Excel
  const ALL_FROM = '2020-01-01';   // "All" = every ticket (Kim, 10 Nov 2026: the default)
  let LIST = { from: ALL_FROM, to: today(), q: '', rows: null, more: false, st: '' };
  // Status filter (Kim, 10 Nov 2026): '' = all, 'Done' = Complete, 'Open' = still on site
  const QSTATUS = [['', 'ស្ថានភាពទាំងអស់', 'All status'], ['Done', 'រួចរាល់', 'Complete'], ['Open', 'មិនទាន់រួច', 'Open']];
  const QRANGES = [['all', 'ទាំងអស់', 'All'], ['today', 'ថ្ងៃនេះ', 'Today'], ['month', 'ខែនេះ', 'This month']];
  function rangeOf(k) {
    const d = new Date();
    if (k === 'all') return [ALL_FROM, ymd(d)];
    if (k === 'd7') { const a = new Date(d); a.setDate(d.getDate() - 6); return [ymd(a), ymd(d)]; }
    if (k === 'month') return [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), ymd(d)];
    return [ymd(d), ymd(d)];
  }
  const rangeIs = k => { const r = rangeOf(k); return LIST.from === r[0] && LIST.to === r[1]; };
  const paintRanges = () => $$('[data-rg]').forEach(b => b.classList.toggle('on', rangeIs(b.dataset.rg)));
  // ---------------------------------------------------------------- filter header, "Option D" (Kim, 12 Nov 2026)
  // Title + action buttons on one line, and a Filter button that opens or closes the filter panel (remembered per screen).
  const fOpen = k => get('sc_fo_' + k) !== '0';
  const fHead = (k, title, acts) => `<div class="fhead"><h2>${title}</h2><div class="facts"><button type="button" class="btn fclr" data-fclr="${k}">✕ ${t('សម្អាតទាំងអស់', 'Clear all')}</button>${acts}<button type="button" class="btn fbtn${fOpen(k) ? ' on' : ''}" data-ftog="${k}" aria-expanded="${fOpen(k)}">⏷ ${t('តម្រង', 'Filter')} <span class="car">${fOpen(k) ? '▴' : '▾'}</span></button></div></div>`;
  const fPanel = (k, inner) => `<div class="filters fpanel" data-fp="${k}"${fOpen(k) ? '' : ' hidden'}>${inner}</div>`;
  const fRange = (a, b, va, vb) => `<label class="frange">📅 ${t('ចន្លោះថ្ងៃ', 'Date range')}<span><input type="date" class="in" id="${a}" value="${va}"><i>–</i><input type="date" class="in" id="${b}" value="${vb}"></span></label>`;
  const fSearch = (id, ph, v, cls) => `<label class="fsearch${cls ? ' ' + cls : ''}"><span class="ico" aria-hidden="true">🔍</span><input type="search" class="in" id="${id}" data-live-ok placeholder="${ph}" value="${esc(v)}" aria-label="${t('ស្វែងរក', 'Search')}"></label>`;
  const fShow = id => `<button type="button" class="btn fshow" id="${id}">🔍 ${t('បង្ហាញ', 'Show')}</button>`;
  // Clear all (Kim, 12 Nov 2026): every filter of the screen back to its start value, then load again
  const FCLR = {
    list: () => { Object.assign(LIST, { from: ALL_FROM, to: today(), q: '', st: '' }); renderList(); },
    rep: () => { Object.assign(REP, { from: today(), to: today(), q: '', st: '', co: '', ty: '' }); renderReport(); },
    tat: () => { Object.assign(TAT, { from: monthStart(), to: today(), slow: 120, fl: '', jb: '', yr: '12' }); renderTat(); },
    dnc: () => { Object.assign(DNC, { from: monthStart(), to: today(), co: '', q: '', de: '' }); renderDnc(); }
  };
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-fclr]');
    if (b && FCLR[b.dataset.fclr]) FCLR[b.dataset.fclr]();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-ftog]');
    if (!b) return;
    const k = b.dataset.ftog, p = $(`[data-fp="${k}"]`), open = p ? p.hidden : false;
    if (p) p.hidden = !open;
    set('sc_fo_' + k, open ? null : '0');
    b.classList.toggle('on', open); b.setAttribute('aria-expanded', open);
    b.querySelector('.car').textContent = open ? '▴' : '▾';
    requestAnimationFrame(fitTables);
  });
  function renderList() {
    screen = renderList;
    document.body.classList.add('wide');
    $('#view').innerHTML = `<section class="card"><div class="fwrap">
      ${fHead('list', `🗂️ ${t('បញ្ជីប័ណ្ណថ្លឹង', 'Weighing tickets')}`, `<button type="button" class="btn" id="lXls"><span class="xl">X</span> Excel</button><button type="button" class="btn" id="lScan">🔍 ${t('ស្កេនពិនិត្យប័ណ្ណ', 'Scan check')}</button>`)}
      ${fPanel('list', `${fRange('lFrom', 'lTo', LIST.from, LIST.to)}${fShow('lGo')}
        <div class="qchips">${QRANGES.map(r => `<button type="button" class="chip${rangeIs(r[0]) ? ' on' : ''}" data-rg="${r[0]}">${t(r[1], r[2])}</button>`).join('')}</div>
        <div class="qchips">${QSTATUS.map(r => `<button type="button" class="chip${LIST.st === r[0] ? ' on' : ''}" data-st="${r[0]}">${t(r[1], r[2])}</button>`).join('')}</div>
        ${fSearch('lQ', t('ស្វែងរក ឡាន DN អតិថិជន...', 'Search truck, DN, customer...'), LIST.q)}`)}</div>
      <div id="lSum" class="sumline"></div>
      <div id="lBody"><div class="spinner"></div></div></section>`;
    $('#lGo').onclick = () => { LIST.from = $('#lFrom').value; LIST.to = $('#lTo').value; loadList(); paintRanges(); };
    // Quick dates: Today, Last 7 days, This month (Kim, 8 Nov 2026)
    $$('[data-rg]').forEach(b => { b.onclick = () => { const r = rangeOf(b.dataset.rg); LIST.from = r[0]; LIST.to = r[1]; $('#lFrom').value = r[0]; $('#lTo').value = r[1]; paintRanges(); loadList(); }; });
    $('#lQ').oninput = e => { LIST.q = e.target.value; paintListBody(); };
    $$('[data-st]').forEach(b => { b.onclick = () => { LIST.st = b.dataset.st; $$('[data-st]').forEach(c => c.classList.toggle('on', c.dataset.st === LIST.st)); paintListBody(); }; });
    $('#lXls').onclick = exportXls;
    $('#lScan').onclick = scanCheck;
    loadList();
  }
  async function loadList() {
    const local = tickets().filter(x => { const d = String(x.t1 || '').slice(0, 10); return d >= LIST.from && d <= LIST.to; });
    LIST.rows = local; paintListBody();
    if (DEMO) return;
    try {
      const r = await api('scList', { from: LIST.from, to: LIST.to, all: LIST.from === ALL_FROM ? 1 : '' });
      LIST.more = !!r.more;
      const map = {};
      r.tickets.forEach(x => { map[x.cid || x.no] = x; });
      local.forEach(x => { if (LOC[x.cid]) map[x.cid] = x; });
      LIST.rows = Object.keys(map).map(k => map[k]);
      paintListBody();
    } catch (e) { if (e.code !== 'NET') toast(e.message); else if ($('#lSum')) $('#lSum').insertAdjacentHTML('beforeend', ` <span class="badge pending">${t('គ្មានអ៊ីនធឺណិត៖ បង្ហាញតែទិន្នន័យក្នុងកុំព្យូទ័រ', 'Offline: showing what is on this PC')}</span>`); }
  }
  const listRows = () => {
    const q = LIST.q.trim().toLowerCase();
    return (LIST.rows || []).filter(x => !LIST.st || x.status === LIST.st).filter(x => !q || [x.no, x.plate, x.company, x.customer, x.item, x.driver, x.dest, x.note, (x.dns || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0)
      .sort((a, b) => String(b.t1).localeCompare(String(a.t1)));
  };
  function paintListBody() {
    if (!$('#lSum')) return;   // the list was left before the server answered
    const rows = listRows();
    const done = rows.filter(x => x.status === 'Done');
    const open = rows.filter(x => x.status === 'Open').length, voids = rows.length - done.length - open;   // count every ticket shown (Kim, 10 Nov 2026)
    $('#lSum').innerHTML = `<b>${rows.length}</b> ${t('ប័ណ្ណ', 'tickets')} (${done.length} ${t('រួចរាល់', 'complete')} · ${open} ${t('មិនទាន់រួច', 'open')}${voids ? ' · ' + voids + ' ' + t('បានលុប', 'cancelled') : ''}) · <b>${kg(done.reduce((s, x) => s + Number(x.net || 0), 0) / 1000)} t</b> ${t('សុទ្ធ', 'net')}${LIST.more ? ` <span class="badge pending">${t('បង្ហាញតែ ៥០០០ ប័ណ្ណចុងក្រោយ', 'Showing the newest 5,000 tickets')}</span>` : ''}`;
    $('#lBody').innerHTML = rows.length ? ticketTable(rows) : `<div class="empty">${t('គ្មានប័ណ្ណ', 'No tickets')}</div>`;
    bindTable();
  }

  // ---------------------------------------------------------------- Scan check (Kim, 18 Dec 2026)
  // The weigher scans the printed tickets of one day; the scan is compared with the system's tickets of that day.
  // A code is a ticket number (WB-…) or a plate (the barcode on the ticket template); a plate matches one ticket of that day at a time.
  const SCANBAD = () => getJ('sc_scanbad', {});
  // Scans live on the server (tab "Scan Check") so every device sees them; scans not sent yet wait on this PC (sc_scanp_<date>).
  const SCANSRV = {};
  const scanPend = d => getJ('sc_scanp_' + d, []);
  const scanPendSet = (d, l) => set('sc_scanp_' + d, JSON.stringify(l.slice(-300)));
  const scanGet = d => (SCANSRV[d] || []).concat(scanPend(d));
  async function scanPull(d) {
    if (DEMO) return;
    const r = await api('scScanList', { date: d });
    SCANSRV[d] = (r.scans || []).map(x => ({ code: x.code, at: x.at, id: x.id }));
    const ids = {}; SCANSRV[d].forEach(x => { if (x.id) ids[x.id] = 1; });
    scanPendSet(d, scanPend(d).filter(x => !ids[x.id]));   // already on the server
  }
  async function scanPush(d) {
    for (const x of scanPend(d).slice()) {
      try { await api('scScanAdd', { date: d, code: x.code, at: x.at, id: x.id }); }
      catch (e) { return; }   // offline: stays pending, tried again on the next scan
      (SCANSRV[d] = SCANSRV[d] || []).push(x); scanPendSet(d, scanPend(d).filter(y => y.id !== x.id));
    }
  }
  function scanCompare(date, sys, codes) {
    const day = sys.filter(x => String(x.t1 || '').slice(0, 10) === date), used = {}, res = [];
    codes.forEach(c => {
      const code = String(c.code || '').trim().toUpperCase(), at = c.at;
      if (!code) return;
      const byNo = sys.find(x => String(x.no).toUpperCase() === code);
      if (byNo) {
        if (String(byNo.t1 || '').slice(0, 10) !== date) res.push({ code, kind: 'other', x: byNo, at });
        else if (used[byNo.no]) res.push({ code, kind: 'twice', x: byNo, at });
        else { used[byNo.no] = 1; res.push({ code, kind: 'ok', x: byNo, at }); }
        return;
      }
      const cands = day.filter(x => x.status !== 'Void' && normP(x.plate) === normP(code));
      if (!cands.length) { res.push({ code, kind: 'nf', at }); return; }
      const free = cands.find(x => !used[x.no]);
      if (free) { used[free.no] = 1; res.push({ code, kind: 'ok', x: free, at }); } else res.push({ code, kind: 'twice', x: cands[0], at });
    });
    return { day, res, matched: res.filter(r => r.kind === 'ok').length,
      missing: day.filter(x => x.status === 'Done' && !used[x.no]), onsite: day.filter(x => x.status === 'Open' && !used[x.no]) };
  }
  async function scanTickets(date) {
    const local = tickets().filter(x => String(x.t1 || '').slice(0, 10) === date);
    if (DEMO) return local;
    const r = await api('scList', { from: date, to: date });
    const map = {};
    (r.tickets || []).forEach(x => { map[x.cid || x.no] = x; });
    local.forEach(x => { if (LOC[x.cid]) map[x.cid] = x; });
    return Object.keys(map).map(k => map[k]);
  }
  function scanCheck() {
    const old = $('#scanPop'); if (old) old.remove();
    const back = document.createElement('div');
    back.className = 'popwrap'; back.id = 'scanPop';
    let date = LIST.from === LIST.to && LIST.from !== ALL_FROM ? LIST.from : today(), sys = null, sendArm = 0, last = '', FLT = 'all', scanRows = [];
    back.innerHTML = `<div class="popbox scanbox" role="dialog" aria-modal="true" style="max-width:940px;max-height:92vh;overflow:auto;border-top-color:#0b2a55">
      <div class="fhead"><h2>🔍 ${t('ស្កេនពិនិត្យប័ណ្ណ', 'Scan check')}</h2><div class="facts"><button type="button" class="btn" id="scX">✕ ${t('បិទ', 'Close')}</button></div></div>
      <div class="filters fpanel"><label class="frange">📅 ${t('ថ្ងៃត្រួតពិនិត្យ', 'Date to check')}<span><input type="date" class="in" id="scDate" value="${date}"></span></label>
        <span id="scSys" class="muted"></span><button type="button" class="btn" id="scReset">↺ ${t('ចាប់ផ្តើមស្កេនឡើងវិញ', 'Reset scan')}</button></div>
      <div class="scanin"><input class="in" id="scIn" autocomplete="off" placeholder="📷 ${t('ស្កេនបារកូដលើប័ណ្ណបោះពុម្ពឥឡូវនេះ…', 'Scan the barcode on the printed ticket now…')}" style="width:100%;font-size:18px;min-height:52px;border:2px dashed #1a5fb4"><div id="scLast" class="hint" style="margin-top:4px"></div></div>
      <div id="scK" class="kpis"></div><div id="scT"></div>
      <div class="btns" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="btn" id="scXls"><span class="xl">X</span> Excel</button><button type="button" class="btn" id="scTg">✈️ ${t('ផ្ញើសរុបទៅ Telegram', 'Send summary to Telegram')}</button></div>
      <p class="hint">${t('ឡានដែលនៅលើទីតាំង មិនរាប់ជាបាត់ក្រដាសទេ។', 'Trucks still on site are not counted as missing paper.')}</p></div>`;
    document.body.appendChild(back);
    const cmp = () => scanCompare(date, sys || [], scanGet(date));
    const reasons = c => { const o = {}; c.missing.forEach(x => { o[x.no] = t('បាត់ក្រដាស', 'Paper not scanned'); }); c.res.forEach(r => { if (r.kind !== 'ok' && r.x) o[r.x.no] = r.kind === 'twice' ? t('ស្កេនពីរដង', 'Scanned twice') : t('ថ្ងៃផ្សេង', 'Other day'); }); return o; };
    function paint() {
      if (!sys) { $('#scT').innerHTML = '<div class="spinner"></div>'; return; }
      const c = cmp(), nf = c.res.filter(r => r.kind === 'nf'), oth = c.res.filter(r => r.kind === 'other'), tw = c.res.filter(r => r.kind === 'twice');
      $('#scSys').innerHTML = `${t('ក្នុងប្រព័ន្ធ', 'System')}: <b>${c.day.length}</b> (${t('រួចរាល់', 'Done')} ${c.day.filter(x => x.status === 'Done').length} · ${t('នៅលើទីតាំង', 'On site')} ${c.day.filter(x => x.status === 'Open').length})`;
      $('#scK').innerHTML = [['b', scanGet(date).length, t('បានស្កេន', 'Scanned')], ['g', c.matched, '✅ ' + t('ត្រូវគ្នា', 'Matched')], ['o', c.missing.length, '⚠️ ' + t('មានក្នុងប្រព័ន្ធ មិនទាន់ស្កេន', 'In system, paper not scanned')], ['r', nf.length + oth.length + tw.length, '❌ ' + t('ស្កេនហើយ មិនត្រូវ/ថ្ងៃផ្សេង/ពីរដង', 'Not found / other day / twice')]]
        .map(k => `<div class="kpi k-${k[0]}"><b>${k[1]}</b>${k[2]}</div>`).join('');
      const hm = v => String(v || '').slice(11, 16), tm = x => hm(x.t1) + (x.t2 ? '–' + hm(x.t2) : ''), job = x => x ? (typeOf(x) === 'In' ? '⬇️ ' + typeName('In') : typeOf(x) === 'Out' ? '⬆️ ' + typeName('Out') : '') : '';
      // row = [class, ticket, result, truck, scanned code, scanned at, company, come to, DN, in–out, gross, tare, net, operator, why]
      const R = (cl, x, code, at, res, why) => [cl, x ? x.no : code, res, x ? x.plate : '', code || '', at || '', x ? x.company || '' : '', job(x), x ? (x.dns || []).join(', ') : '', x ? tm(x) : '', x ? x.gross : '', x ? x.tare : '', x ? x.net : '', x ? x.op || '' : '', why];
      const rows = [].concat(
        c.missing.map(x => R('m', x, '', '', '⚠️ ' + t('បាត់ក្រដាស', 'Missing paper'), t('នៅក្នុងប្រព័ន្ធ មិនទាន់ស្កេន', 'In system, not scanned'))),
        nf.map(r => R('u', null, r.code, r.at, '❌ ' + t('រកមិនឃើញ', 'Not found'), t('គ្មានប័ណ្ណនេះថ្ងៃនេះ', 'No such ticket on this day'))),
        oth.map(r => R('u', r.x, r.code, r.at, '❌ ' + t('ថ្ងៃផ្សេង', 'Other day'), t('ប័ណ្ណថ្ងៃ ', 'Ticket dated ') + dmy(r.x.t1))),
        tw.map(r => R('u', r.x, r.code, r.at, '❌ ' + t('ស្កេនពីរដង', 'Scanned twice'), t('ស្កេនម្តងទៀត ', 'Again at ') + (r.at || ''))),
        c.onsite.map(x => R('', x, '', '', '⏳ ' + t('នៅលើទីតាំង', 'On site'), t('មិនរាប់', 'Not counted'))),
        c.res.filter(r => r.kind === 'ok').map(r => R('g', r.x, r.code, r.at, '✅ ' + t('ត្រូវគ្នា', 'Matched'), '')));
      const shown = rows.filter(r => FLT === 'ok' ? r[0] === 'g' : FLT === 'bad' ? r[0] === 'm' || r[0] === 'u' : true);
      const chip = (k, n, l) => `<button type="button" class="chip${FLT === k ? ' on' : ''}" data-flt="${k}">${l} <b>${n}</b></button>`;
      const head = `<div class="scflt">${chip('all', rows.length, t('ទាំងអស់', 'All'))}${chip('bad', rows.filter(r => r[0] === 'm' || r[0] === 'u').length, '⚠️ ' + t('មិនត្រូវ', 'Problems'))}${chip('ok', rows.filter(r => r[0] === 'g').length, '✅ ' + t('ត្រូវគ្នា', 'Matched'))}</div>`;
      const TH = [t('ប័ណ្ណ', 'Ticket'), t('លទ្ធផល', 'Result'), t('ឡាន', 'Truck'), t('កូដស្កេន', 'Scanned code'), t('ម៉ោងស្កេន', 'Scan time'), t('ក្រុមហ៊ុន', 'Company'), t('ឡើង/ទំនិញ', 'Come to'), 'DN', t('ម៉ោង', 'In–out'), 'Gross', 'Tare', 'Net', t('អ្នកថ្លឹង', 'Weigher'), t('មូលហេតុ', 'Why')];
      $('#scT').innerHTML = rows.length ? head + `<div class="tbl"><table class="tt"><tr>${TH.map(h => `<th>${h}</th>`).join('')}</tr>${shown.map(r => `<tr class="${r[0] === 'm' ? 'scanm' : r[0] === 'u' ? 'scanu' : r[0] === 'g' ? 'scang' : ''}"><td class="mono">${esc(r[1])}</td><td><b>${r[2]}</b></td><td>${esc(r[3])}</td><td class="mono">${esc(r[4])}</td><td class="mono">${esc(r[5])}</td><td>${esc(r[6])}</td><td>${r[7]}</td><td>${esc(r[8])}</td><td class="mono">${esc(r[9])}</td>${[10, 11, 12].map(i => `<td class="r mono">${r[i] === '' || r[i] == null ? '' : kg(r[i])}</td>`).join('')}<td>${esc(r[13])}</td><td>${esc(r[14])}</td></tr>`).join('')}</table></div>`
        : `<div class="empty">${scanGet(date).length ? '✅ ' + t('ត្រូវគ្នាទាំងអស់', 'Everything matches') : t('ចាប់ផ្តើមស្កេន', 'Start scanning')}</div>`;
      $('#scT').querySelectorAll('[data-flt]').forEach(b => { b.onclick = () => { FLT = b.dataset.flt; paint(); }; });
      scanRows = rows;
      const bad = SCANBAD(), m = reasons(c);
      Object.keys(bad).forEach(k => { if (c.day.some(x => x.no === k)) delete bad[k]; });
      Object.assign(bad, m); set('sc_scanbad', JSON.stringify(bad));
      $('#scLast').textContent = last;
    }
    const load = async () => { sys = null; paint(); try { sys = await scanTickets(date); await scanPush(date); await scanPull(date); } catch (e) { toast(e.message); sys = sys || []; } paint(); $('#scIn').focus(); };
    const tick = setInterval(async () => { if (!document.body.contains(back)) { clearInterval(tick); return; } if (!sys) return; try { await scanPush(date); await scanPull(date); paint(); } catch (e) { /* offline */ } }, 12000);
    const beep = ok => { try { const A = new (window.AudioContext || window.webkitAudioContext)(), o = A.createOscillator(); o.frequency.value = ok ? 880 : 220; o.connect(A.destination); o.start(); setTimeout(() => { o.stop(); A.close(); }, ok ? 90 : 300); } catch (e) { /* silent */ } };
    $('#scIn').onkeydown = e => {
      if (e.key !== 'Enter') return;
      const code = e.target.value.trim(); e.target.value = '';
      if (!code || !sys) return;
      const l0 = scanPend(date); l0.push({ code, at: new Date().toTimeString().slice(0, 5), id: uid() }); scanPendSet(date, l0); const l = scanGet(date);
      const r = scanCompare(date, sys, l).res.pop();
      last = code + ' · ' + (r && r.kind === 'ok' ? '✅ ' + t('ត្រូវគ្នា', 'matched') : r && r.kind === 'twice' ? '❌ ' + t('ស្កេនពីរដង', 'scanned twice') : r && r.kind === 'other' ? '❌ ' + t('ថ្ងៃផ្សេង', 'other day') : '❌ ' + t('រកមិនឃើញ', 'not found'));
      beep(r && r.kind === 'ok'); paint();
      scanPush(date).then(paint);
    };
    $('#scDate').onchange = e => { date = e.target.value || today(); last = ''; load(); };
    $('#scReset').onclick = () => { if ($('#scReset').dataset.arm) { scanPendSet(date, []); SCANSRV[date] = []; api('scScanReset', { date }).catch(e => toast(e.message)); delete $('#scReset').dataset.arm; $('#scReset').textContent = '↺ ' + t('ចាប់ផ្តើមស្កេនឡើងវិញ', 'Reset scan'); last = ''; paint(); } else { $('#scReset').dataset.arm = '1'; $('#scReset').textContent = t('ចុចម្តងទៀតដើម្បីលុប', 'Tap again to clear'); setTimeout(() => { const b = $('#scReset'); if (b) { delete b.dataset.arm; b.textContent = '↺ ' + t('ចាប់ផ្តើមស្កេនឡើងវិញ', 'Reset scan'); } }, 4000); } };
    $('#scX').onclick = () => { back.remove(); if ($('#lBody')) paintListBody(); };
    $('#scXls').onclick = () => {
      if (!sys || !window.XLSX) return;
      const data = [['Date', 'Ticket', 'Result', 'Truck', 'Scanned code', 'Scan time', 'Company', 'Come to', 'DN', 'In–out', 'Gross (kg)', 'Tare (kg)', 'Net (kg)', 'Weigher', 'Why']]
        .concat(scanRows.map(r => [date, r[1], String(r[2]).replace(/^\S+\s/, ''), r[3], r[4], r[5], r[6], String(r[7]).replace(/^\S+\s/, ''), r[8], r[9], num(r[10]), num(r[11]), num(r[12]), r[13], r[14]]));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), 'Scan check'); XLSX.writeFile(wb, 'Scan_check_' + date + '.xlsx');
    };
    $('#scTg').onclick = async () => {
      const b = $('#scTg'); if (!sys) return;
      if (!sendArm) { sendArm = 1; b.textContent = '✈️ ' + t('ចុចម្តងទៀតដើម្បីផ្ញើ', 'Tap again to send'); setTimeout(() => { sendArm = 0; if ($('#scTg')) $('#scTg').textContent = '✈️ ' + t('ផ្ញើសរុបទៅ Telegram', 'Send summary to Telegram'); }, 4000); return; }
      sendArm = 0; b.disabled = true;
      const c = cmp();
      try {
        await api('scScanReport', { date, system: c.day.filter(x => x.status !== 'Void').length, done: c.day.filter(x => x.status === 'Done').length, scanned: scanGet(date).length, matched: c.matched,
          missing: c.missing.map(x => x.no), notfound: c.res.filter(r => r.kind === 'nf').map(r => r.code), other: c.res.filter(r => r.kind === 'other').map(r => r.x.no), twice: c.res.filter(r => r.kind === 'twice').map(r => r.x.no) });
        toast('✈️ ' + t('បានផ្ញើទៅ Telegram', 'Sent to Telegram'));
      } catch (e) { toast(e.message); }
      b.disabled = false; b.textContent = '✈️ ' + t('ផ្ញើសរុបទៅ Telegram', 'Send summary to Telegram');
    };
    load();
  }
  function exportXls() {
    const rows = listRows();
    if (!rows.length || !window.XLSX) { toast(t('គ្មានប័ណ្ណ', 'No tickets')); return; }
    const head = ['Ticket No', 'Status', 'Truck No', 'Company', 'Customer', 'Item', 'Load/Unload', 'DN No', 'DN Count', 'DN Kg', 'DN Total (kg)', 'DN Variance (kg)', 'Driver', 'Loading Place', 'Destination', 'Canvas', 'Note', '1st Time', '1st Weight (kg)', '2nd Time', '2nd Weight (kg)', 'Gross (kg)', 'Tare (kg)', 'Net (kg)', 'Source', 'Warnings', 'Operator', 'Photo 1st', 'Photo 2nd', 'Empty Truck'];
    const data = rows.map(x => [x.no, x.status, x.plate, x.company, x.customer, x.item, typeOf(x) === 'In' ? 'Unload' : typeOf(x) === 'Out' ? 'Load' : typeOf(x) === 'Scrap' ? 'Pickup Scrap' : '', (x.dns || []).join(', '), (x.dns || []).length, (x.dns || []).filter(d => dnKgOf(x, d)).map(d => d + ': ' + dnKgOf(x, d)).join(', '), num(dnSum(x)), dnCheck(x) ? dnCheck(x).d : '', x.driver, x.load || '', x.dest, x.tarp === 'Yes' ? 'Covered' : x.tarp === 'No' ? 'Not covered' : '', x.note,
      String(x.t1 || '').replace('T', ' '), num(x.w1), String(x.t2 || '').replace('T', ' '), num(x.w2), num(x.gross), num(x.tare), num(x.net), [x.s1, x.s2].filter(Boolean).join(' / '), x.warn || '', x.op || '', x.ph1 || '', x.ph2 || '', EMPTY_OPTS.some(o => o[0] === x.empty1) ? x.empty1 : '']);
    const ws = XLSX.utils.aoa_to_sheet([head].concat(data));
    ws['!cols'] = head.map((h, i) => ({ wch: [16, 8, 11, 16, 24, 14, 7, 28, 6, 32, 10, 10, 18, 16, 16, 12, 20, 18, 10, 18, 10, 10, 10, 10, 12, 40, 14, 30, 30, 10][i] }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Scale Tickets');
    XLSX.writeFile(wb, 'Scale_Tickets_' + LIST.from + (LIST.to !== LIST.from ? '_to_' + LIST.to : '') + '.xlsx');
  }
  const num = v => (v === '' || v == null ? '' : Number(v));

  // ---------------------------------------------------------------- Report (Kim, 12 Nov 2026)
  // One row per DN (a ticket without DN = one row). The ticket's weights are on every row of the ticket;
  // "Trips" is 1 on the ticket's first row, 0 on the others, so totals count each truck once
  // (Excel: SUMIFS(Net, Trips, 1)).
  let REP = { from: today(), to: today(), q: '', st: '', co: '', ty: '', rows: null };
  const RRANGES = [['today', 'ថ្ងៃនេះ', 'Today'], ['month', 'ខែនេះ', 'This month'], ['all', 'ទាំងអស់', 'All']];
  const RSTATUS = [['', 'ទាំងអស់', 'All'], ['Done', 'រួចរាល់', 'Done'], ['Open', 'នៅលើទីតាំង', 'On site'], ['Void', 'បានលុប', 'Cancelled']];
  function repRange(k) {
    const d = new Date();
    if (k === 'week') { const a = new Date(d); a.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [ymd(a), ymd(d)]; }   // Monday to today
    return rangeOf(k);
  }
  const repRangeIs = k => { const r = repRange(k); return REP.from === r[0] && REP.to === r[1]; };
  // Report columns (Kim, 12 Nov 2026): admins add, remove and move columns on the screen (⚙️ Columns, or drag a header).
  // Saved in DE Settings SCALE_REPORT_COLS for everyone; empty = the default list.
  // k key · h header · v value · num number column · sum 'all' (every row) or 'first' (first row of the ticket) · w Excel width
  const stName = s => (s === 'Void' ? t('បានលុប', 'Cancelled') : s === 'Open' ? t('នៅលើទីតាំង', 'On site') : t('រួចរាល់', 'Done'));
  const tarpName = v => (v === 'Yes' ? 'Covered' : v === 'No' ? 'Not covered' : '');
  const RC = (k, h, v, o) => Object.assign({ k, h, v, w: 12 }, o || {});
  const REP_COLS = [
    RC('no', 'Ticket No', l => l.x.no, { w: 16, mono: 1 }),
    RC('status', 'Status', l => l.x.status, { w: 9, td: c => `<td><span class="badge ${c === 'Void' ? 'rejected' : c === 'Open' ? 'follow' : 'approved'}">${stName(c)}</span></td>`, x: c => (c === 'Void' ? 'Cancelled' : c === 'Open' ? 'On site' : 'Done') }),
    RC('plate', 'Truck No', l => l.x.plate, { w: 11 }),
    RC('type', 'Load/Unload', l => typeOf(l.x), { w: 10, td: c => `<td>${c === 'In' ? '⬇️ ' + typeName('In') : c === 'Out' ? '⬆️ ' + typeName('Out') : c === 'Scrap' ? '♻️ ' + typeName('Scrap') : ''}</td>`, x: c => (c === 'In' ? 'Unload' : c === 'Out' ? 'Load' : c === 'Scrap' ? 'Pickup Scrap' : '') }),
    RC('company', 'Company', l => l.x.company || '', { w: 22 }),
    RC('customer', 'Customer', l => l.x.customer || '', { w: 22 }),
    RC('item', 'Item', l => l.x.item || '', { w: 22 }),
    RC('dn', 'DN No', l => l.d, { w: 13, mono: 1 }),
    RC('dnkg', 'DN Kg', l => (l.d ? dnKgOf(l.x, l.d) || '' : ''), { w: 9, num: 1, sum: 'all' }),
    RC('load', 'Loading Place', l => l.x.load || '', { w: 14 }),
    RC('dest', 'Destination', l => l.x.dest || '', { w: 26 }),
    RC('tarp', 'Canvas', l => l.x.tarp || '', { w: 11, td: c => `<td>${c === 'Yes' ? t('គ្របតង់', 'Covered') : c === 'No' ? t('មិនគ្របតង់', 'Not covered') : ''}</td>`, x: tarpName }),
    RC('driver', 'Driver', l => l.x.driver || '', { w: 18 }),
    RC('in', 'In Time', l => l.x.t1 || '', { w: 19, time: 1 }),
    RC('out', 'Out Time', l => l.x.t2 || '', { w: 19, time: 1 }),
    RC('total', 'Total Time', l => (l.x.t2 ? dur(mins(l.x)) : ''), { w: 11, td: c => `<td class="nw r">${esc(c)}</td>` }),
    RC('mins', 'Total Time (min)', l => (l.x.t2 && mins(l.x) != null ? mins(l.x) : ''), { w: 10, num: 1 }),
    RC('w1', '1st Weight (kg)', l => num(l.x.w1), { w: 12, num: 1 }),
    RC('w2', '2nd Weight (kg)', l => num(l.x.w2), { w: 12, num: 1 }),
    RC('gross', 'Gross (kg)', l => num(l.x.gross), { w: 11, num: 1, sum: 'first' }),
    RC('tare', 'Tare (kg)', l => num(l.x.tare), { w: 11, num: 1, sum: 'first' }),
    RC('net', 'Net (kg)', l => num(l.x.net), { w: 11, num: 1, sum: 'first', bold: 1 }),
    RC('trips', 'Trips', l => l.first, { w: 6, num: 1, sum: 'first' }),
    RC('empty1', 'Empty Truck', l => l.x.empty1 || '', { w: 10 }),
    RC('note', 'Note', l => l.x.note || '', { w: 24 }),
    RC('warn', 'Warnings', l => l.x.warn || '', { w: 30 }),
    RC('op', 'Operator', l => l.x.op || '', { w: 16 }),
  ];
  REP_COLS.forEach(c => {
    const td0 = c.td;
    c.td = l => { const v = c.v(l); if (td0) return td0(v); if (c.time) return `<td class="nw">${whenTxt(v)}</td>`;
      if (c.num) return `<td class="r mono"${c.bold ? ' style="font-weight:700"' : ''}>${v === '' || v == null ? '' : kg(v)}</td>`;
      return `<td${c.mono ? ' class="mono"' : ''}>${esc(v)}</td>`; };
    const x0 = c.x;
    c.x = l => { const v = c.v(l); return x0 ? x0(v) : c.time ? String(v || '').replace('T', ' ').slice(0, 19) : v; };
  });
  const REP_DEF = ['no', 'status', 'plate', 'type', 'company', 'dn', 'dnkg', 'load', 'dest', 'tarp', 'in', 'out', 'total', 'gross', 'tare', 'net', 'trips'];
  function repCols() {
    const s = String(S().SCALE_REPORT_COLS || get('sc_repcols') || '').split(',').map(x => x.trim()).filter(Boolean);
    const out = (s.length ? s : REP_DEF).map(k => REP_COLS.find(c => c.k === k)).filter(Boolean);
    return out.length ? out : REP_DEF.map(k => REP_COLS.find(c => c.k === k));
  }
  function renderReport() {
    screen = renderReport;
    document.body.classList.add('wide');
    $('#view').innerHTML = `<section class="card"><div class="fwrap">
      ${fHead('rep', `🚚 ${t('របាយការណ៍ដឹកជញ្ជូន', 'Trip report')}`, `<button type="button" class="btn" id="rXls"><span class="xl">X</span> Excel</button>
        <button type="button" class="btn" id="rDn">🧾 Debit Note</button>
        ${me().admin ? `<button type="button" class="btn" id="rCols">⚙️ ${t('ជួរឈរ', 'Columns')}</button>` : ''}`)}
      ${fPanel('rep', `${fRange('rFrom', 'rTo', REP.from, REP.to)}${fShow('rGo')}
        <div class="qchips">${RRANGES.map(r => `<button type="button" class="chip${repRangeIs(r[0]) ? ' on' : ''}" data-rr="${r[0]}">${t(r[1], r[2])}</button>`).join('')}</div>
        <label>${t('ស្ថានភាព', 'Status')}<select class="in" id="rSt">${RSTATUS.map(r => `<option value="${r[0]}"${REP.st === r[0] ? ' selected' : ''}>${t(r[1], r[2])}</option>`).join('')}</select></label>
        <label>${t('ឡើង / ទំលាក់', 'Load / Unload')}<select class="in" id="rTy">${[['', 'ទាំងអស់', 'All'], ['Out', '⬆️ ឡើងទំនិញ', '⬆️ Load'], ['In', '⬇️ ទំលាក់ទំនិញ', '⬇️ Unload'], ['Scrap', '♻️ យកសំណល់ដែក', '♻️ Pickup Scrap']].map(r => `<option value="${r[0]}"${REP.ty === r[0] ? ' selected' : ''}>${t(r[1], r[2])}</option>`).join('')}</select></label>
        <label>${t('ក្រុមហ៊ុនដឹក', 'Transporter')}<select class="in" id="rCo"><option value="">${t('ទាំងអស់', 'All')}</option></select></label>
        ${fSearch('rQ', t('ស្វែងរក ឡាន DN ទំនិញ គោលដៅ...', 'Search truck, DN, item, destination...'), REP.q)}`)}</div>
      <div id="rSum" class="sumline"></div>
      <div id="rBody"><div class="spinner"></div></div></section>`;
    const paint = () => $$('[data-rr]').forEach(b => b.classList.toggle('on', repRangeIs(b.dataset.rr)));
    $('#rGo').onclick = () => { REP.from = $('#rFrom').value; REP.to = $('#rTo').value; paint(); loadReport(); };
    $$('[data-rr]').forEach(b => { b.onclick = () => { const r = repRange(b.dataset.rr); REP.from = r[0]; REP.to = r[1]; $('#rFrom').value = r[0]; $('#rTo').value = r[1]; paint(); loadReport(); }; });
    $('#rSt').onchange = e => { REP.st = e.target.value; paintReport(); };
    $('#rCo').onchange = e => { REP.co = e.target.value; paintReport(); };
    $('#rTy').onchange = e => { REP.ty = e.target.value; paintReport(); };
    $('#rQ').oninput = e => { REP.q = e.target.value; paintReport(); };
    $('#rXls').onclick = exportReport;
    $('#rDn').onclick = exportDebitNote;
    if ($('#rCols')) $('#rCols').onclick = repColsDialog;
    loadReport();
  }
  async function loadReport() {
    const local = tickets().filter(x => { const d = String(x.t1 || '').slice(0, 10); return d >= REP.from && d <= REP.to; });
    REP.rows = local; paintReport();
    if (DEMO) return;
    try {
      const r = await api('scList', { from: REP.from, to: REP.to, all: REP.from === ALL_FROM ? 1 : '' });
      const map = {};
      r.tickets.forEach(x => { map[x.cid || x.no] = x; });
      local.forEach(x => { if (LOC[x.cid]) map[x.cid] = x; });
      REP.rows = Object.keys(map).map(k => map[k]);
      paintReport();
    } catch (e) { if (e.code !== 'NET') toast(e.message); }
  }
  const repTickets = () => {
    const q = REP.q.trim().toLowerCase();
    return (REP.rows || []).filter(x => !REP.st || x.status === REP.st).filter(x => !REP.co || (x.company || '') === REP.co).filter(x => !REP.ty || typeOf(x) === REP.ty)
      .filter(x => !q || [x.no, x.plate, x.company, x.item, x.dest, x.load, x.note, (x.dns || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0)
      .sort((a, b) => String(b.t1).localeCompare(String(a.t1)));
  };
  /** The report rows, one per DN: { x, d (DN or ''), first (1 on the ticket's first row) }. */
  function repLines(list) {
    const out = [];
    list.forEach(x => { const dns = x.dns && x.dns.length ? x.dns : ['']; dns.forEach((d, i) => out.push({ x, d, first: i === 0 ? 1 : 0 })); });
    return out;
  }
  /** Grand total of the rows shown (Kim, 12 Nov 2026): DN Kg adds every row; weights and Trips add only the first row of a ticket, so each truck counts once. */
  const repTotal = (lines, cols) => cols.map(c => (c.sum ? lines.reduce((s, l) => s + (c.sum === 'all' || l.first ? Number(c.v(l)) || 0 : 0), 0) : ''));
  const whenTxt = v => String(v || '').replace('T', ' ').slice(0, 16);
  function paintReport() {
    if (!$('#rSum')) return;
    const co = $('#rCo');
    if (co) {   // transporters in the chosen dates
      const names = [...new Set((REP.rows || []).map(x => x.company || '').filter(Boolean))].sort();
      const h = `<option value="">${t('ទាំងអស់', 'All')}</option>` + names.map(n => `<option${n === REP.co ? ' selected' : ''}>${esc(n)}</option>`).join('');
      if (co._h !== h) { co._h = h; co.innerHTML = h; }
    }
    const list = repTickets(), lines = repLines(list), cols = repCols();
    const done = list.filter(x => x.status === 'Done'), open = list.filter(x => x.status === 'Open').length;
    const net = done.reduce((s, x) => s + (Number(x.net) || 0), 0), dnKg = lines.reduce((s, l) => s + (l.d ? dnKgOf(l.x, l.d) : 0), 0);
    $('#rSum').innerHTML = `<b>${lines.length}</b> ${t('ជួរ', 'rows')} · <b>${list.length}</b> ${t('ជើង', 'trips')} (${done.length} ${t('រួចរាល់', 'done')} · ${open} ${t('នៅលើទីតាំង', 'on site')}) · ${t('សុទ្ធ', 'Net')} <b>${kg(net)} kg</b> · ${t('សរុប DN', 'DN total')} <b>${kg(dnKg)} kg</b>`;
    if (!lines.length) { $('#rBody').innerHTML = `<div class="empty">${t('គ្មានទិន្នន័យ', 'No data')}</div>`; return; }
    const adm = !!me().admin;
    $('#rBody').innerHTML = `<div class="tbl fit"><table class="tt rep"><tr>${cols.map(c => `<th data-ck="${c.k}"${c.num ? ' class="r"' : ''}${adm ? ' draggable="true" title="' + t('អូសដើម្បីរៀបចំជួរឈរ', 'Drag to move the column') + '"' : ''}>${esc(c.h)}</th>`).join('')}</tr>
      ${lines.map(l => `<tr class="pick" data-tk="${esc(l.x.cid || l.x.no)}">${cols.map(c => c.td(l)).join('')}</tr>`).join('')}
      <tr class="gtot">${repTotal(lines, cols).map((v, i, all) => `<th${cols[i].num ? ' class="r mono"' : ''}>${i === all.indexOf('') ? t('សរុបរួម', 'Grand total') : v === '' ? '' : kg(v)}</th>`).join('')}</tr></table></div>
      <div class="hint">${t('មួយជួរ = មួយ DN · ទម្ងន់ប័ណ្ណនៅគ្រប់ជួរ · Trips = 1 នៅជួរទីមួយនៃប័ណ្ណ (Excel: SUMIFS(Net, Trips, 1))', 'One row per DN · ticket weights on every row · Trips = 1 on the first row of each ticket (Excel: SUMIFS(Net, Trips, 1))')}${adm ? ' · ' + t('Admin: អូសចំណងជើងជួរឈរដើម្បីប្តូរលំដាប់ ឬចុច ⚙️ ជួរឈរ ដើម្បីបន្ថែម/ដកចេញ', 'Admin: drag a column header to move it, or press ⚙️ Columns to add or remove columns') : ''}</div>`;
    bindTable();
    if (adm) repDrag();
  }
  /** Admin drags a header onto another to move the column there (Kim, 12 Nov 2026). */
  function repDrag() {
    let from = '';
    $$('.rep th[data-ck]').forEach(th => {
      th.addEventListener('dragstart', e => { from = th.dataset.ck; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', from); } catch (er) { /* old browser */ } th.classList.add('dragging'); });
      th.addEventListener('dragend', () => { th.classList.remove('dragging'); $$('.rep th.dropto').forEach(x => x.classList.remove('dropto')); });
      th.addEventListener('dragover', e => { if (from && from !== th.dataset.ck) { e.preventDefault(); th.classList.add('dropto'); } });
      th.addEventListener('dragleave', () => th.classList.remove('dropto'));
      th.addEventListener('drop', e => {
        e.preventDefault(); th.classList.remove('dropto');
        const keys = repCols().map(c => c.k), a = keys.indexOf(from), b = keys.indexOf(th.dataset.ck);
        if (a < 0 || b < 0 || a === b) return;
        keys.splice(b, 0, keys.splice(a, 1)[0]); from = '';
        saveRepCols(keys);
      });
    });
  }
  /** ⚙️ Columns (admins): tick the columns to show, drag or ▲▼ to order them; saved for everyone. */
  function repColsDialog() {
    colsDialog(t('ជួរឈររបាយការណ៍', 'Report columns'), REP_COLS.map(c => ({ k: c.k, h: c.h })), repCols().map(c => c.k), REP_DEF, saveRepCols);
  }
  async function saveRepCols(keys) {
    const v = keys.join(',') === REP_DEF.join(',') ? '' : keys.join(',');
    set('sc_repcols', v || null);   // this PC at once
    if (B) { B.settings = Object.assign({}, B.settings, { SCALE_REPORT_COLS: v }); }
    paintReport();
    if (DEMO) return;
    try { const r = await api('scSettings', { SCALE_REPORT_COLS: v }); if (r.settings) B.settings = r.settings; toast(t('បានរក្សាទុកសម្រាប់អ្នកប្រើទាំងអស់', 'Saved for everyone')); }
    catch (e) { toast(t('រក្សាទុកតែលើកុំព្យូទ័រនេះ (Server មិនទាន់ទទួល)', 'Saved on this PC only (server not updated yet)') + ': ' + e.message); }
  }
  function exportReport() {
    const lines = repLines(repTickets()), cols = repCols();
    if (!lines.length || !window.XLSX) { toast(t('គ្មានទិន្នន័យ', 'No data')); return; }
    const head = cols.map(c => c.h), data = lines.map(l => cols.map(c => c.x(l)));
    const gt = repTotal(lines, cols); if (gt.indexOf('') >= 0) gt[gt.indexOf('')] = 'Grand total';
    const ws = XLSX.utils.aoa_to_sheet([head].concat(data, [[], gt]));   // a blank row keeps the total out of Excel's filter and sort
    ws['!cols'] = cols.map(c => ({ wch: c.w || 12 }));
    ws['!autofilter'] = { ref: 'A1:' + XLSX.utils.encode_col(cols.length - 1) + (data.length + 1) };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, 'Scale_Report_' + REP.from + (REP.to !== REP.from ? '_to_' + REP.to : '') + '.xlsx');
  }

  // ---------------------------------------------------------------- Debit Note from the Report (Kim, 12 Nov 2026)
  // Fills Kim's "Delivery Service Debit Note" Excel template with the finished trips of the filtered Report: one row per
  // ticket. The template lives in Drive (G:\My Drive\SSK-STEEL\SSK-WEIGHT, Setting SCALE_DEBIT_NOTE_LINK) so Kim can change
  // it; columns are found by their header words, so moving or adding a column keeps working. Offline, or before Scale.gs
  // is updated, the copy shipped with the app (debit-note-template.xlsx) is used.
  async function dnTemplate() {
    if (!DEMO) {
      let T = null;
      try { T = JSON.parse(get('sc_dntpl') || 'null'); } catch (e) { T = null; }
      try {
        const r = await api('scDnTemplate', { stamp: (T && T.stamp) || '' });
        if (r.b64) { T = { stamp: r.stamp, b64: r.b64 }; set('sc_dntpl', JSON.stringify(T)); }
      } catch (e) { /* offline or old Scale.gs: the copy on this PC, else the app's copy */ }
      if (T && T.b64) return Uint8Array.from(atob(T.b64), ch => ch.charCodeAt(0));
    }
    const r = await fetch('debit-note-template.xlsx?v=1');
    if (!r.ok) throw new Error('debit-note-template.xlsx ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  }
  const xesc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xunesc = v => String(v).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const xSerial = d => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); return m ? Math.round((Date.UTC(+m[1], m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000) : ''; };
  const colNo = c => c.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  const colOf = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const DN_COLS = [['no', /ticket/i], ['plate', /truck|plate/i], ['date', /date/i], ['load', /origin|loading|ដើម/i], ['dest', /destination|កន្លែងទៅ/i],
    ['unit', /unit|ឯកតា/i], ['qty', /quantity|weight|ទម្ងន់/i], ['rate', /rate/i], ['extra', /extra/i], ['amount', /amount/i], ['dns', /\bdn\b|delivery note/i],
    ['item', /item|goods|ទំនិញ/i], ['company', /transporter|company/i], ['seq', /\bno\.?$|^no\b|ល\.រ/im]];
  /** Builds the Debit Note .xlsx (Uint8Array) for the trips in `list`. */
  async function buildDebitNote(bytes, list, docNo) {
    await loadJs('../vendor/jszip.min.js');
    const zip = await JSZip.loadAsync(bytes);
    const book = await zip.file('xl/workbook.xml').async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const rid = (/<sheet [^>]*r:id="([^"]+)"/.exec(book) || [])[1];
    const tgt = (new RegExp('<Relationship [^>]*Id="' + rid + '"[^>]*>').exec(rels) || [''])[0].match(/Target="([^"]+)"/);
    const sheetPath = tgt ? 'xl/' + tgt[1].replace(/^\/?xl\//, '') : 'xl/worksheets/sheet1.xml';
    let s = await zip.file(sheetPath).async('string');
    const sstF = zip.file('xl/sharedStrings.xml');
    const sst = sstF ? ((await sstF.async('string')).match(/<si>[\s\S]*?<\/si>/g) || []).map(x => xunesc((x.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(y => y.replace(/<[^>]+>/g, '')).join(''))) : [];
    const styles = await zip.file('xl/styles.xml').async('string');
    // one date style without border for the Invoice Date (the template has dd-mmm-yyyy)
    const fmts = {}; (styles.match(/<numFmt [^>]*>/g) || []).forEach(f => { fmts[(/numFmtId="(\d+)"/.exec(f) || [])[1]] = (/formatCode="([^"]*)"/.exec(f) || [])[1] || ''; });
    const xfs = ((/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles) || [])[1] || '').match(/<xf [^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [];
    const dateXf = xfs.findIndex(x => { const id = +(/numFmtId="(\d+)"/.exec(x) || [])[1]; return (id >= 14 && id <= 22 || /[dmy]{2}/i.test(fmts[id] || '')) && /borderId="0"/.test(x); });
    const ROW = /<row [^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, CELL = /<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    const rows = (s.match(ROW) || []).map(x => ({ xml: x, r: +(/ r="(\d+)"/.exec(x) || [])[1] }));
    const cells = x => { const out = []; let m; CELL.lastIndex = 0; while ((m = CELL.exec(x))) {
      const a = m[3], v = (/<v>([\s\S]*?)<\/v>/.exec(m[4] || '') || [])[1], f = (/<f[^>]*>([\s\S]*?)<\/f>/.exec(m[4] || '') || [])[1];
      out.push({ c: m[1], n: colNo(m[1]), s: (/ s="(\d+)"/.exec(a) || [])[1] || '0', f, txt: /t="s"/.test(a) ? sst[+v] || '' : /t="inlineStr"/.test(a) ? xunesc((m[4] || '').replace(/<[^>]+>/g, '')) : v == null ? '' : xunesc(v) });
    } return out; };
    const head = rows.find(o => { const t2 = cells(o.xml).map(c => c.txt).join(' '); return /truck|plate/i.test(t2) && /date/i.test(t2); });
    if (!head) throw new Error(t('រកមិនឃើញជួរចំណងជើងក្នុងគំរូ', 'Header row not found in the template'));
    const H = head.r, tot = rows.find(o => o.r > H && cells(o.xml).some(c => /grand total|សរុប/i.test(c.txt)));
    const T = tot ? tot.r : (rows.filter(o => o.r > H).pop() || head).r + 1;
    const sample = rows.find(o => o.r === H + 1) || head, sc = cells(sample.xml);
    const map = {}; cells(head.xml).forEach(c => { const k = (DN_COLS.find(d => !Object.values(map).includes(d[0]) && d[1].test(c.txt.trim())) || [])[0]; if (k) map[c.c] = k; });
    const colFor = k => Object.keys(map).find(c => map[c] === k);
    const firstCol = sc.length ? sc[0].c : 'A', lastCol = (sc[sc.length - 1] || {}).c || 'K';
    const ownF = (sc.find(c => map[c.c] === 'amount' && c.f) || {}).f || '';
    const N = list.length, d = N - (T - H - 1), shift = r => (r >= T ? r + d : r);
    const rowAttr = (/<row ([^>]*?)\/?>/.exec(sample.xml) || [])[1].replace(/ ?r="\d+"/, '').replace(/ ?spans="[^"]*"/, '').replace(/\/$/, '');
    const cq = colFor('qty'), cr = colFor('rate'), ce = colFor('extra');
    let sumQ = 0, sumA = 0;
    const out = list.map((x, i) => {
      const r = H + 1 + i, pl = priceOf(x), q = Math.round((Number(x.net) || 0) / 10) / 100;
      const perT = !!pl && /(^|\W)(t|ton|tons|តោន)(\W|$)/i.test(pl.per || '') && !/trip|truck|ជើង/i.test(pl.per || '');
      const rate = pl && pl.price !== '' && isFinite(pl.price) ? Number(pl.price) : '';
      const amt = rate === '' ? '' : Math.round((perT ? q * rate : rate) * 100) / 100;
      sumQ += q; sumA += amt || 0;
      const val = { seq: i + 1, date: xSerial(tripDay(x)), plate: x.plate || '', no: x.no || '', load: x.load || '', dest: x.dest || '', unit: 'តោន', qty: q,
        rate, extra: '', dns: (x.dns || []).join(', '), item: x.item || '', company: x.company || '' };
      const cs = sc.map(c => {
        const ref = c.c + r, k = map[c.c];
        if (k === 'amount') {
          const f = perT && cq && cr ? `IF(${cr}${r}="","",ROUND(${cq}${r}*${cr}${r},2)${ce ? '+N(' + ce + r + ')' : ''})` : ownF ? ownF.replace(new RegExp('([A-Z]+)\\$?' + (H + 1) + '(?!\\d)', 'g'), '$1' + r) : '';
          return f ? `<c r="${ref}" s="${c.s}"><f>${f}</f>${amt === '' ? '' : '<v>' + amt + '</v>'}</c>` : amt === '' ? `<c r="${ref}" s="${c.s}"/>` : `<c r="${ref}" s="${c.s}"><v>${amt}</v></c>`;
        }
        const v = k ? val[k] : '';
        if (v === '' || v == null) return `<c r="${ref}" s="${c.s}"/>`;
        return typeof v === 'number' ? `<c r="${ref}" s="${c.s}"><v>${v}</v></c>` : `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
      }).join('');
      return `<row r="${r}" ${rowAttr}>${cs}</row>`;
    });
    const fixF = (f, r0) => f.replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(])/g, (all, a, c, b, n) => { n = +n; return a + c + b + (n >= T ? n + d : n === T - 1 && r0 >= T ? H + N : n); });
    const moveRow = o => {
      const nr = shift(o.r);
      let x = o.xml.replace(/^<row ([^>]*?) ?r="\d+"/, (all, pre) => `<row ${pre} r="${nr}"`).replace(/<c r="([A-Z]+)\d+"/g, (all, c) => `<c r="${c}${nr}"`);
      x = x.replace(/<f([^>]*)>([\s\S]*?)<\/f>/g, (all, a, f) => `<f${a.replace(/ref="([^"]+)"/, (z, rf) => 'ref="' + fixF(rf, o.r) + '"')}>${fixF(f, o.r)}</f>`).replace(/(<\/f>)<v>[^<]*<\/v>/g, '$1');
      if (o === tot) { if (cq) x = x.replace(new RegExp(`(<c r="${cq}${nr}"[^>]*>[\\s\\S]*?</f>)`), `$1<v>${Math.round(sumQ * 100) / 100}</v>`); const ca = colFor('amount'); if (ca) x = x.replace(new RegExp(`(<c r="${ca}${nr}"[^>]*>[\\s\\S]*?</f>)`), `$1<v>${Math.round(sumA * 100) / 100}</v>`); }
      return x;
    };
    // header fields above the table: value goes after the ":" cell next to the label
    const company = REP.co || [...new Set(list.map(x => x.company).filter(Boolean))].join(', ');
    // right-aligned copies of cell styles, added to styles.xml
    let stylesOut = styles; const rightOf = {};
    const rightXf = i => {
      if (rightOf[i] != null) return rightOf[i];
      const base = (xfs[i] || '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>').replace(/\/>$/, '>').replace(/<alignment[^>]*\/>|<\/xf>$/g, '').replace(/ applyAlignment="\d"/, '');
      const nx = base.replace(/>$/, ' applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>');
      const n = (stylesOut.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].match(/<xf [^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || []).length;
      stylesOut = stylesOut.replace(/<\/cellXfs>/, nx + '</cellXfs>').replace(/<cellXfs count="\d+"/, `<cellXfs count="${n + 1}"`);
      return (rightOf[i] = n);
    };
    const setAfter = (o, re, v, num) => {
      const cs = cells(o.xml), lab = cs.find(c => re.test(c.txt)); if (!lab || v === '' || v == null) return o.xml;
      // value in the last column of the table (K), right aligned (Kim, 12 Nov 2026)
      const colon = cs.find(c => c.n > lab.n && c.txt.trim() === ':'), vc = lastCol, st = rightXf(num && dateXf >= 0 ? dateXf : +((colon || lab).s));
      const cell = num ? `<c r="${vc}${o.r}" s="${st}"><v>${v}</v></c>` : `<c r="${vc}${o.r}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
      let x = o.xml.replace(new RegExp(`<c r="${vc}${o.r}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`), '');
      const after = cells(x).filter(c => c.n > colNo(vc))[0];
      if (after) x = x.replace(new RegExp(`<c r="${after.c}${o.r}"`), cell + `<c r="${after.c}${o.r}"`);
      else x = x.replace(/<\/row>$/, cell + '</row>').replace(/^(<row [^>]*?)\/>$/, '$1>' + cell + '</row>');
      return x;
    };
    const top = rows.filter(o => o.r < H).map(o => {
      let x = o.xml;
      x = setAfter({ xml: x, r: o.r }, /invoice date/i, xSerial(today()), true);
      x = setAfter({ xml: x, r: o.r }, /delivered by|transporter|supplier|vendor/i, company);   // truck company (Kim, 12 Nov 2026)
      // DEBIT NOTE - [DOCUMENT NUMBER]: the number from the Debit Notes log
      cells(x).filter(c => /\[DOCUMENT NUMBER\]/i.test(c.txt) || (c.txt.trim() === 'DEBIT NOTE' && !/\[DOCUMENT NUMBER\]/i.test(sst.join(' ')))).forEach(c => {
        const v = /\[DOCUMENT NUMBER\]/i.test(c.txt) ? c.txt.replace(/\[DOCUMENT NUMBER\]/ig, docNo || '') : c.txt + ' - ' + (docNo || '');
        x = x.replace(new RegExp(`<c r="${c.c}${o.r}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`), `<c r="${c.c}${o.r}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`);
      });
      return x;
    });
    const rest = rows.filter(o => o.r >= T).map(moveRow);
    s = s.replace(/<sheetData>[\s\S]*<\/sheetData>|<sheetData\/>/, '<sheetData>' + top.join('') + head.xml + out.join('') + rest.join('') + '</sheetData>');
    const lastRow = Math.max(H + N, ...rows.map(o => shift(o.r)));
    s = s.replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="${firstCol === 'A' ? 'A' : firstCol}1:${lastCol}${lastRow}"/>`);
    s = s.replace(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g, (all, a, r1, b, r2) => (+r1 > H && +r1 < T ? '' : `<mergeCell ref="${a}${shift(+r1)}:${b}${shift(+r2)}"/>`));
    s = s.replace(/<mergeCells count="\d+">/, () => `<mergeCells count="${(s.match(/<mergeCell ref=/g) || []).length}">`);
    s = s.replace(/<selection [^>]*\/>/, '');
    zip.file(sheetPath, s);
    zip.file('xl/styles.xml', stylesOut);
    // print area and other names below the table move down too; Excel recalculates on open
    zip.file('xl/workbook.xml', book.replace(/(<definedName [^>]*>)([^<]*)(<\/definedName>)/g, (all, a, v, b) => a + v.replace(/\$(\d+)/g, (z, n) => '$' + shift(+n)) + b)
      .replace(/<calcPr([^>]*?)\/>/, (all, a) => `<calcPr${a.replace(/ fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`));
    if (zip.file('xl/calcChain.xml')) {
      zip.remove('xl/calcChain.xml');
      zip.file('xl/_rels/workbook.xml.rels', rels.replace(/<Relationship [^>]*calcChain[^>]*\/>/, ''));
      const ct = await zip.file('[Content_Types].xml').async('string');
      zip.file('[Content_Types].xml', ct.replace(/<Override [^>]*calcChain[^>]*\/>/, ''));
    }
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }
  // Debit Note number (Kim, 12 Nov 2026): truck company initials + YYMM + 4-digit number, e.g. CK-2611-0001. The server gives
  // the next number for that prefix and month and logs it in the "Debit Notes" tab (the same log as Data Entry), so it is unique.
  const DN_SKIP = /^(CO|CO\.?,?|LTD|LTD\.?|COLTD|COMPANY|CORP|ENTERPRISE|TRANSPORT|TRANSPORTATION|LOGISTICS|SERVICE|SERVICES|GROUP|AND|&)$/;
  function dnPrefix(name) {
    const w = String(name || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter(x => x && !DN_SKIP.test(x));
    if (!w.length) return 'DN';
    return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[1][0]).padEnd(2, 'X');
  }
  async function dnNumber(list) {
    const cos = [...new Set(list.map(x => x.company).filter(Boolean))];
    const prefix = dnPrefix(REP.co || (cos.length === 1 ? cos[0] : '')) + '-' + today().slice(2, 4) + today().slice(5, 7);
    const qty = list.reduce((a, x) => a + Math.round((Number(x.net) || 0) / 10) / 100, 0);
    // same tickets = same Debit Note: a reprint keeps its first number (Kim, 12 Nov 2026)
    const raw = (REP.co || cos.join(',')) + '|' + list.map(x => x.no).sort().join(','); let h = 5381;
    for (let i = 0; i < raw.length; i++) h = ((h * 33) ^ raw.charCodeAt(i)) >>> 0;
    const key = 'K' + h.toString(36) + '-' + list.length;
    let known = {}; try { known = JSON.parse(get('sc_dnkeys') || '{}') || {}; } catch (e) { known = {}; }
    const keep = no => { known[key] = no; set('sc_dnkeys', JSON.stringify(known)); return no; };
    if (known[key] && !/-T\d+$/.test(known[key])) return known[key];
    if (!DEMO) {
      try {
        const r = await api('scDnNo', { prefix, company: REP.co || cos.join(', '), dest: [...new Set(list.map(x => x.dest).filter(Boolean))].join(', ').slice(0, 200),
          period: REP.from + (REP.to !== REP.from ? ' to ' + REP.to : ''), trips: list.length, qty: Math.round(qty * 100) / 100, key });
        if (r.no) return keep(r.no);
      } catch (e) { toast(t('មិនអាចយកលេខ Debit Note ពី Server (ប្រើលេខបណ្តោះអាសន្ន)', 'Could not get a Debit Note number from the server (temporary number used)') + ': ' + e.message); }
    }
    return known[key] || (DEMO ? keep(prefix + '-' + ('000' + (Object.keys(known).length + 1)).slice(-4)) : keep(prefix + '-T' + String(Date.now()).slice(-3)));
  }
  async function exportDebitNote() {
    if (!REP.co) {   // one Debit Note per truck company (Kim, 12 Nov 2026)
      toast(t('សូមជ្រើសរើសក្រុមហ៊ុនដឹកជាមុនសិន', 'Choose a Transporter first'));
      const co = $('#rCo'); if (co) { co.classList.add('need'); co.focus(); setTimeout(() => co.classList.remove('need'), 2500); }
      return;
    }
    const list = repTickets().filter(x => x.status === 'Done').sort((a, b) => String(a.t2 || a.t1).localeCompare(String(b.t2 || b.t1)));
    if (!list.length) { toast(t('គ្មានជើងដែលរួចរាល់ក្នុងតារាង', 'No finished trips in the table')); return; }
    const btn = $('#rDn'); if (btn) btn.disabled = true;
    try {
      const docNo = await dnNumber(list);
      const out = await buildDebitNote(await dnTemplate(), list, docNo);
      const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a'), u = URL.createObjectURL(blob);
      a.href = u; a.download = 'Debit_Note_' + docNo + '_' + (REP.co ? REP.co.replace(/[^A-Za-z0-9]+/g, '_') + '_' : '') + REP.from + (REP.to !== REP.from ? '_to_' + REP.to : '') + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
      if (!canDnc()) toast(t('តម្លៃមិនបានបំពេញ (សម្រាប់អ្នកពិនិត្យ Debit Note តែប៉ុណ្ណោះ)', 'Rates left empty (Price List is for Debit Note checkers only)'));
    } catch (e) { toast('Debit Note: ' + e.message); }
    finally { if (btn) btn.disabled = false; }
  }

  // ---------------------------------------------------------------- turnaround dashboard (Kim, feature 8; dashboard A, 19 Nov 2026)
  // Time on site = 1st weigh (truck arrives on the scale) to 2nd weigh (truck leaves), for finished tickets in the dates
  // picked, plus the trucks still on site now. Split by fleet (ISI truck / 3PL / customer truck) and by job (Load / Unload),
  // with a month-by-month trend for the last 12 months or a year. Feeds the 3PL scorecard.
  const monthStart = () => today().slice(0, 8) + '01';
  let TAT = { from: monthStart(), to: today(), rows: null, slow: 120, fl: '', jb: '', yr: '12', mon: null, monKey: '' };
  const mins = x => { const a = new Date(x.t1), b = new Date(x.t2); const m = (b - a) / 60000; return isFinite(m) && m >= 0 ? Math.round(m) : null; };
  const dur = m => (m == null ? '—' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + pad(m % 60));
  // Fleet: company "ISI…" = ISI truck; no company (on the ticket or in the Truck master) = customer truck; else 3PL
  const FLEETS = [['ISI', '🚛', 'ឡាន ISI', 'ISI Truck', '#011e41'], ['3PL', '🚚', 'ឡាន 3PL', '3PL', '#e08a1e'], ['Cust', '🧑‍💼', 'ឡានអតិថិជន', 'Customer', '#15a08c']];
  const JOBS = [['Out', '⬆️', 'ឡើងទំនិញ', 'Load'], ['In', '⬇️', 'ទំលាក់ទំនិញ', 'Unload'], ['Scrap', '♻️', 'យកសំណល់ដែក', 'Pickup Scrap']];
  const fleetCo = (co, plate) => String(co || (truckOf(plate) || {}).company || '').trim();
  const fleetOf = (co, plate) => { const c = fleetCo(co, plate); return !c ? 'Cust' : /\bisi\b/i.test(c) ? 'ISI' : '3PL'; };
  const fleetName = k => { const f = FLEETS.find(x => x[0] === k); return f ? f[1] + ' ' + t(f[2], f[3]) : ''; };
  const jobOf = x => (typeOf(x) === 'In' ? 'In' : typeOf(x) === 'Scrap' ? 'Scrap' : 'Out');
  const avgOf = l => (l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null);
  const medOf = l => { const s = l.slice().sort((a, b) => a - b); return s.length ? Math.round((s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2) : null; };
  const tatPass = (fl, jb) => (!TAT.fl || TAT.fl === fl) && (!TAT.jb || TAT.jb === jb);
  // Who forgets the 1st weigh most (Kim, 28 Nov 2026): missed tickets at the scale + loading refused by the warehouse.
  const MISS = { from: '', to: '', rows: null };
  function renderMiss() {
    screen = renderMiss;
    document.body.classList.add('wide');
    if (!MISS.from) { MISS.from = monthStart(); MISS.to = today(); }
    $('#view').innerHTML = `<section class="card"><div class="fwrap">
      ${fHead('miss', `⚠️ ${t('អ្នកបើកបរភ្លេចថ្លឹងលើកទី១', 'Drivers who forgot the 1st weigh')}`, `<a class="btn" href="#/tat">⏱️ ${t('រយៈពេល', 'Turnaround')}</a>`)}
      ${fPanel('miss', `${fRange('mFrom', 'mTo', MISS.from, MISS.to)}${fShow('mGo')}`)}</div>
      <p class="hint">${t('រាប់ទាំងពីរ៖ ប័ណ្ណ "ភ្លេចថ្លឹងលើកទី១" នៅជញ្ជីង និងឃ្លាំងបដិសេធមិនឲ្យឡើងទំនិញ', 'Counts both: tickets marked "Forgot 1st weigh" at the scale and loading refused by the warehouse')}</p>
      <div id="mBody"><div class="spinner"></div></div></section>`;
    $('#mGo').onclick = () => { MISS.from = $('#mFrom').value; MISS.to = $('#mTo').value; loadMiss(); };
    loadMiss();
  }
  async function loadMiss() {
    try { MISS.rows = (await api('scMissed', { from: MISS.from, to: MISS.to })).rows || []; }
    catch (e) { $('#mBody').innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; return; }
    paintMiss();
  }
  function paintMiss() {
    const box = $('#mBody'); if (!box) return;
    const rows = (MISS.rows || []).slice().sort((a, b) => String(b.t).localeCompare(String(a.t)));
    if (!rows.length) { box.innerHTML = `<div class="empty">✅ ${t('គ្មានទេ ក្នុងចន្លោះថ្ងៃនេះ', 'None in these dates')}</div>`; return; }
    const g = {};
    rows.forEach(r => { const k = r.driver || ('🚚 ' + r.plate); const o = g[k] || (g[k] = { who: k, co: r.company || '', n: 0, sc: 0, wh: 0, plates: {} }); o.n++; if (r.where === 'wh') o.wh++; else o.sc++; o.plates[r.plate] = 1; if (!o.co && r.company) o.co = r.company; });
    const list = Object.keys(g).map(k => g[k]).sort((a, b) => b.n - a.n || a.who.localeCompare(b.who)), mx = list[0].n;
    box.innerHTML = `<div class="tgrid"><div class="tbox"><h3>🏆 ${t('អ្នកភ្លេចច្រើនបំផុត', 'Who forgets most')}</h3><div class="tbl"><table class="tmx">
      <tr><th>${t('អ្នកបើកបរ', 'Driver')}</th><th>${t('ក្រុមហ៊ុនឡាន', 'Truck company')}</th><th>${t('ឡាន', 'Truck')}</th><th class="r">⚖️</th><th class="r">🏭</th><th class="r">${t('សរុប', 'Total')}</th><th></th></tr>
      ${list.map(o => `<tr><td>${esc(o.who)}</td><td>${esc(o.co)}</td><td class="mono">${esc(Object.keys(o.plates).join(', '))}</td><td class="r">${o.sc || ''}</td><td class="r">${o.wh || ''}</td><td class="r"><b>${o.n}</b></td><td style="min-width:120px"><div style="height:12px;border-radius:4px;background:#d9534f;width:${Math.round(o.n / mx * 100)}%"></div></td></tr>`).join('')}</table></div>
      <p class="hint">⚖️ ${t('ជញ្ជីង (ភ្លេចថ្លឹងលើកទី១)', 'Scale (forgot 1st weigh)')} · 🏭 ${t('ឃ្លាំងបដិសេធ', 'Warehouse refused loading')}</p></div>
      <div class="tbox"><h3>📋 ${t('បញ្ជី', 'List')} (${rows.length})</h3><div class="tbl"><table>
      <tr><th>${t('ថ្ងៃ', 'Date')}</th><th>${t('ឡាន', 'Truck')}</th><th>${t('អ្នកបើកបរ', 'Driver')}</th><th>${t('កន្លែង', 'Where')}</th><th>${t('ស្ថានភាព', 'Status')}</th></tr>
      ${rows.map(r => `<tr${r.no ? ` data-tk="${esc(r.no)}" class="click"` : ''}><td>${dmy(r.t)} ${hm(r.t)}</td><td class="mono">${esc(r.plate)}</td><td>${esc(r.driver || '')}</td><td>${r.where === 'wh' ? '🏭 ' + esc(r.wh || t('ឃ្លាំង', 'Warehouse')) : '⚖️ ' + esc(r.no)}</td><td>${r.where === 'wh' ? t('បដិសេធមិនឲ្យឡើងទំនិញ', 'Loading refused') + (r.by ? ' · ' + esc(r.by) : '') : esc(apprTxt(r))}</td></tr>`).join('')}</table></div></div></div>`;
    $$('#mBody [data-tk]').forEach(r => { r.onclick = () => { location.hash = '#/t/' + encodeURIComponent(r.dataset.tk); }; });
  }
  function renderTat() {
    screen = renderTat;
    document.body.classList.add('wide');
    const chip = (k, v, label, on) => `<button type="button" class="chip${on ? ' on' : ''}" data-${k}="${v}">${label}</button>`;
    $('#view').innerHTML = `<section class="card"><div class="fwrap">
      ${fHead('tat', `⏱️ ${t('ផ្ទាំងរយៈពេលឡាននៅក្នុងរោងចក្រ', 'Turnaround dashboard')}`, `<a class="btn" href="#/miss">⚠️ ${t('ភ្លេចថ្លឹងលើកទី១', 'Forgot 1st weigh')}</a><button type="button" class="btn" id="tXls"><span class="xl">X</span> Excel</button>`)}
      ${fPanel('tat', `${fRange('tFrom', 'tTo', TAT.from, TAT.to)}${fShow('tGo')}
        <label>${t('ឡាន', 'Fleet')}<span class="qchips">${chip('tfl', '', t('ទាំងអស់', 'All'), !TAT.fl)}${FLEETS.map(f => chip('tfl', f[0], f[1] + ' ' + t(f[2], f[3]), TAT.fl === f[0])).join('')}</span></label>
        <label>${t('ការងារ', 'Job')}<span class="qchips">${chip('tjb', '', t('ទាំងអស់', 'All'), !TAT.jb)}${JOBS.map(j => chip('tjb', j[0], j[1] + ' ' + t(j[2], j[3]), TAT.jb === j[0])).join('')}</span></label>
        <label>${t('យឺត បើលើស (នាទី)', 'Slow if over (min)')}<input type="number" class="in" id="tSlow" min="10" step="10" value="${TAT.slow}" style="width:110px"></label>
`)}</div>
      <p class="hint">${t('ពីការថ្លឹងលើកទី១ (ឡានមកដល់) ដល់ការថ្លឹងលើកទី២ (ឡានចេញ)', 'From the 1st weigh (truck arrives) to the 2nd weigh (truck leaves)')} · ${t('ឡាន ISI = ក្រុមហ៊ុន ISI · ឡានអតិថិជន = គ្មានក្រុមហ៊ុនឡាន · 3PL = ក្រុមហ៊ុនផ្សេងទៀត', 'ISI Truck = company ISI · Customer = no truck company · 3PL = every other company')}</p>
      <div id="tBody"><div class="spinner"></div></div></section>`;
    $('#tGo').onclick = () => { TAT.from = $('#tFrom').value; TAT.to = $('#tTo').value; loadTat(); };
    $('#tSlow').onchange = e => { TAT.slow = Math.max(10, +e.target.value || 120); paintTat(); };
    $$('[data-tfl]').forEach(b => { b.onclick = () => { TAT.fl = b.dataset.tfl; $$('[data-tfl]').forEach(c => c.classList.toggle('on', c === b)); paintTat(); }; });
    $$('[data-tjb]').forEach(b => { b.onclick = () => { TAT.jb = b.dataset.tjb; $$('[data-tjb]').forEach(c => c.classList.toggle('on', c === b)); paintTat(); }; });
    $('#tXls').onclick = tatXls;
    loadTat(); loadTatMonths();
  }
  async function loadTat() {
    const local = tickets().filter(x => { const d = String(x.t1 || '').slice(0, 10); return d >= TAT.from && d <= TAT.to; });
    TAT.rows = local; paintTat();
    if (DEMO) return;
    try {
      const r = await api('scList', { from: TAT.from, to: TAT.to });
      const map = {};
      r.tickets.forEach(x => { map[x.cid || x.no] = x; });
      local.forEach(x => { if (LOC[x.cid]) map[x.cid] = x; });
      TAT.rows = Object.keys(map).map(k => map[k]);
      paintTat();
    } catch (e) { if (e.code !== 'NET') toast(e.message); }
  }
  // Months of the trend: the last 12 months, or January to December of the year picked
  function tatMonths() {
    const out = [];
    if (TAT.yr === '12') { const d = new Date(today().slice(0, 7) + '-01T00:00:00'); d.setMonth(d.getMonth() - 11); for (let i = 0; i < 12; i++) { out.push(d.getFullYear() + '-' + pad(d.getMonth() + 1)); d.setMonth(d.getMonth() + 1); } }
    else for (let i = 1; i <= 12; i++) out.push(TAT.yr + '-' + pad(i));
    return out;
  }
  // Server sums per month × job × company (Scale.gs scTatMonths). An older Scale.gs: the tickets on screen are used.
  async function loadTatMonths() {
    const ms = tatMonths(), from = ms[0] + '-01', to = ms[11] + '-31', key = from + to;
    if (TAT.monKey === key && TAT.mon) { paintTat(); return; }
    TAT.monKey = key; TAT.mon = null;
    if (DEMO) return;
    try { const r = await api('scTatMonths', { from: from, to: to }); if (TAT.monKey === key) { TAT.mon = r.rows || []; paintTat(); } }
    catch (e) { if (TAT.monKey === key) { TAT.mon = 'old'; paintTat(); } }
  }
  function tatMonRows() {
    if (Array.isArray(TAT.mon)) return TAT.mon.map(r => ({ m: r[0], jb: r[1], fl: fleetOf(r[2], r[3]), n: +r[4] || 0, sum: +r[5] || 0 }));
    const agg = {};   // fallback: the finished tickets on screen
    (TAT.rows || []).forEach(x => { if (x.status !== 'Done') return; const m = mins(x); if (m == null) return; const k = String(x.t1).slice(0, 7) + '|' + jobOf(x) + '|' + fleetOf(x.company, x.plate); const o = agg[k] || (agg[k] = { n: 0, sum: 0 }); o.n++; o.sum += m; });
    return Object.keys(agg).map(k => { const a = k.split('|'); return { m: a[0], jb: a[1], fl: a[2], n: agg[k].n, sum: agg[k].sum }; });
  }
  function tatStats() {
    const by = {};
    const row = (c, fl) => by[c] || (by[c] = { co: c, fl: fl, m: [], mo: [], mi: [], net: 0, slow: 0, onsite: 0, wait: 0, inn: 0, out: 0 });
    (TAT.rows || []).forEach(x => {
      if (x.status !== 'Done') return;
      const m = mins(x), fl = fleetOf(x.company, x.plate), jb = jobOf(x);
      if (m == null || !tatPass(fl, jb)) return;
      const r = row(x.company || fleetCo('', x.plate) || '—', fl); r.m.push(m); r.net += Number(x.net || 0); if (m > TAT.slow) r.slow++;
      if (jb === 'In') { r.inn++; r.mi.push(m); } else { r.out++; if (jb === 'Out') r.mo.push(m); }
    });
    openTickets().forEach(x => { const fl = fleetOf(x.company, x.plate); if (!tatPass(fl, jobOf(x))) return; const r = row(x.company || fleetCo('', x.plate) || '—', fl); r.onsite++; r.wait = Math.max(r.wait, Math.round((Date.now() - new Date(x.t1)) / 60000)); });
    const ord = k => FLEETS.findIndex(f => f[0] === k);
    return Object.keys(by).map(k => by[k]).map(r => Object.assign(r, { n: r.m.length, avg: avgOf(r.m), med: medOf(r.m), max: r.m.length ? Math.max.apply(null, r.m) : null, avo: avgOf(r.mo), avi: avgOf(r.mi) }))
      .sort((a, b) => ord(a.fl) - ord(b.fl) || b.n - a.n || b.onsite - a.onsite);
  }
  function paintTat() {
    if (!$('#tBody')) return;
    const done = (TAT.rows || []).filter(x => x.status === 'Done' && mins(x) != null).map(x => ({ x: x, m: mins(x), fl: fleetOf(x.company, x.plate), jb: jobOf(x) }));
    const sel = done.filter(d => tatPass(d.fl, d.jb)), all = sel.map(d => d.m);
    const open = openTickets().filter(x => tatPass(fleetOf(x.company, x.plate), jobOf(x))).map(x => ({ x: x, w: Math.max(0, Math.round((Date.now() - new Date(x.t1)) / 60000)) })).sort((a, b) => b.w - a.w);
    const nSlow = all.filter(m => m > TAT.slow).length, pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
    const avgJ = j => avgOf(sel.filter(d => d.jb === j).map(d => d.m));
    // fleet × job
    const cell = (fl, jb) => done.filter(d => d.fl === fl && (!jb || d.jb === jb)).map(d => d.m);
    const MX = FLEETS.map(f => ({ f: f, n: cell(f[0]).length, lo: avgOf(cell(f[0], 'Out')), un: avgOf(cell(f[0], 'In')), all: avgOf(cell(f[0])), sl: pct(cell(f[0]).filter(m => m > TAT.slow).length, cell(f[0]).length) }));
    const mxMax = Math.max.apply(null, [1].concat(MX.map(r => Math.max(r.lo || 0, r.un || 0))));
    const mbar = (v, cls, fl, jb) => `<button type="button" class="tmxb" data-tmx="${fl}|${jb}"><i class="${cls}" style="width:${Math.round((v || 0) / mxMax * 100)}%"></i><span>${dur(v)}</span></button>`;
    const slCls = p => (p >= 60 ? 'rejected' : p >= 30 ? 'pending' : 'approved');
    // how long trucks stay
    const BK = [[0, 60, '<1 h'], [60, 120, '1–2 h'], [120, 240, '2–4 h'], [240, 480, '4–8 h'], [480, 1440, '8–24 h'], [1440, 2880, '1–2 d'], [2880, 1e9, '>2 d']];
    const hc = BK.map(b => all.filter(m => m >= b[0] && m < b[1]).length), hMax = Math.max.apply(null, [1].concat(hc));
    // monthly trend
    const MS = tatMonths(), MR = tatMonRows().filter(r => !TAT.jb || r.jb === TAT.jb), FL = TAT.fl ? FLEETS.filter(f => f[0] === TAT.fl) : FLEETS;
    const mAvg = (m, fl) => { const l = MR.filter(r => r.m === m && (!fl || r.fl === fl)); const n = l.reduce((a, r) => a + r.n, 0); return n ? Math.round(l.reduce((a, r) => a + r.sum, 0) / n) : null; };
    const mN = (m, fl) => MR.filter(r => r.m === m && (!fl || r.fl === fl)).reduce((a, r) => a + r.n, 0);
    const series = FL.map(f => ({ f: f, v: MS.map(m => mAvg(m, f[0])) })).concat([{ f: ['All', '', 'ទាំងអស់', 'All', '#8a94a6'], v: MS.map(m => mAvg(m, TAT.fl)), all: true }]);
    const yMax = Math.max(TAT.slow, ...series.map(s => Math.max(0, ...s.v.filter(v => v != null)))) * 1.1, W = 1100, H = 230, X0 = 46, Y0 = 196;
    const px = i => X0 + i * (W - X0 - 16) / 11, py = v => Y0 - v / yMax * (Y0 - 14);
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const path = s => { let d = '', on = false; s.v.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? 'L' : 'M') + px(i).toFixed(1) + ',' + py(v).toFixed(1); on = true; }); return d; };
    const yTicks = [0, 0.25, 0.5, 0.75, 1].map(k => Math.round(yMax / 1.1 * k / 60));
    const yrNow = +today().slice(0, 4), yrs = [['12', t('១២ ខែចុងក្រោយ', 'Last 12 months')], [String(yrNow), String(yrNow)], [String(yrNow - 1), String(yrNow - 1)]];
    const L = tatStats(), maxAvg = Math.max.apply(null, [1].concat(L.map(r => r.avg || 0)));
    const slowest = sel.filter(d => d.m > TAT.slow).sort((a, b) => b.m - a.m).slice(0, 10);
    $('#tBody').innerHTML = `
      <div class="tkpi">
        <div class="tk"><small>${t('ជើងឡានចប់', 'Finished trips')}</small><b>${all.length}</b><span>${t('នៅលើទីតាំងឥឡូវ', 'On site now')} <b>${open.length}</b></span></div>
        <div class="tk"><small>${t('រយៈពេលមធ្យម', 'Average turnaround')}</small><b>${dur(avgOf(all))}</b><span>⬆️ ${dur(avgJ('Out'))} · ⬇️ ${dur(avgJ('In'))}</span></div>
        <div class="tk"><small>${t('កណ្តាល', 'Median')}</small><b>${dur(medOf(all))}</b><span>${t('ពាក់កណ្តាលនៃឡានចេញក្នុងរយៈពេលនេះ', 'half of trucks leave within')}</span></div>
        <div class="tk"><small>${t('ជើងយឺត', 'Slow trips')} (&gt;${TAT.slow} min)</small><b>${nSlow}</b><span class="${pct(nSlow, all.length) >= 50 ? 'bad' : ''}">${pct(nSlow, all.length)}% ${t('នៃជើងទាំងអស់', 'of trips')}</span></div>
        <div class="tk"><small>${t('នៅយូរបំផុតឥឡូវ', 'Longest on site now')}</small><b>${open.length ? dur(open[0].w) : '—'}</b><span>${open.length ? esc(open[0].x.plate) + ' · ' + esc(open[0].x.company || fleetName(fleetOf('', open[0].x.plate))) : ''}</span></div>
      </div>
      <div class="tgrid">
        <div class="tbox"><h3>${t('រយៈពេលមធ្យម · ឡាន × ការងារ', 'Average turnaround · Fleet × Job')}</h3>
          <div class="tbl"><table class="tmx" data-nocols><tr><th>${t('ឡាន', 'Fleet')}</th><th class="r">${t('ជើង', 'Trips')}</th><th>⬆️ ${t('ឡើង', 'Load')}</th><th>⬇️ ${t('ទំលាក់', 'Unload')}</th><th class="r">${t('ទាំងអស់', 'All')}</th><th class="r">${t('យឺត', 'Slow')}</th></tr>
          ${MX.map(r => `<tr class="${TAT.fl === r.f[0] ? 'on' : ''}"><td><span class="tdot" style="background:${r.f[4]}"></span><b>${r.f[1]} ${t(r.f[2], r.f[3])}</b></td><td class="r">${r.n}</td><td>${mbar(r.lo, 'lo', r.f[0], 'Out')}</td><td>${mbar(r.un, 'un', r.f[0], 'In')}</td><td class="r"><b>${dur(r.all)}</b></td><td class="r">${r.n ? `<span class="badge ${slCls(r.sl)}">${r.sl}%</span>` : ''}</td></tr>`).join('')}</table></div>
          <p class="hint">${t('ចុចលើរបារ ដើម្បីច្រោះតារាងខាងក្រោម', 'Tap a bar to filter the tables below')}</p></div>
        <div class="tbox"><h3>${t('ឡាននៅប៉ុន្មានម៉ោង', 'How long trucks stay')}</h3>
          <div class="thist">${BK.map((b, i) => `<div class="hc"><em>${hc[i]}</em><i class="${b[0] >= TAT.slow * 4 ? 'r2' : b[0] >= TAT.slow ? 'r1' : ''}" style="height:${Math.round(hc[i] / hMax * 100)}%"></i><small>${b[2]}</small></div>`).join('')}</div>
          <p class="hint">${t('ពណ៌ខៀវ = មិនយឺត · ពណ៌លឿង/ក្រហម = យឺត', 'Blue = on time · amber/red = slow')} (&gt;${TAT.slow} min)</p></div>
      </div>
      <div class="tbox mt"><div class="thd"><h3>📈 ${t('រយៈពេលមធ្យមតាមខែ', 'Average turnaround by month')}</h3><span class="qchips">${yrs.map(y => `<button type="button" class="chip${TAT.yr === y[0] ? ' on' : ''}" data-tyr="${y[0]}">${y[1]}</button>`).join('')}</span></div>
        ${TAT.mon === null && !DEMO ? '<div class="spinner"></div>' : `<svg class="ttrend" viewBox="0 0 ${W} ${H}" role="img" aria-label="Average turnaround by month">
          ${yTicks.map((h, i) => { const y = py(yMax / 1.1 * i / 4); return `<line x1="${X0}" x2="${W - 10}" y1="${y}" y2="${y}" class="gl"/><text x="${X0 - 6}" y="${y + 4}" text-anchor="end">${h} h</text>`; }).join('')}
          <line x1="${X0}" x2="${W - 10}" y1="${py(TAT.slow)}" y2="${py(TAT.slow)}" class="sl"/><text x="${W - 12}" y="${py(TAT.slow) - 5}" text-anchor="end" class="slt">${t('យឺត', 'Slow')} ${TAT.slow} min</text>
          ${MS.map((m, i) => `<text x="${px(i)}" y="${H - 14}" text-anchor="middle">${MON[+m.slice(5) - 1]}</text>${i === 0 || m.slice(5) === '01' ? `<text x="${px(i)}" y="${H - 1}" text-anchor="middle" class="yr">${m.slice(0, 4)}</text>` : ''}`).join('')}
          ${series.map(s => `<path d="${path(s)}" fill="none" stroke="${s.f[4]}" stroke-width="${s.all ? 2 : 3}"${s.all ? ' stroke-dasharray="6 4"' : ''}/>${s.v.map((v, i) => v == null ? '' : `<circle cx="${px(i)}" cy="${py(v)}" r="${s.all ? 3 : 4}" fill="${s.f[4]}"><title>${MON[+MS[i].slice(5) - 1]} ${MS[i].slice(0, 4)} · ${s.all ? t('ទាំងអស់', 'All') : t(s.f[2], s.f[3])}: ${dur(v)} (${mN(MS[i], s.all ? TAT.fl : s.f[0])} ${t('ជើង', 'trips')})</title></circle>`).join('')}`).join('')}
        </svg>
        <div class="tleg">${series.map(s => `<span><i style="background:${s.f[4]}"></i>${s.all ? t('ទាំងអស់', 'All') : s.f[1] + ' ' + t(s.f[2], s.f[3])}</span>`).join('')}${TAT.mon === 'old' ? `<span class="muted">· ${t('បង្ហាញតែថ្ងៃដែលបានរើស (សូមដាក់ Scale.gs ថ្មី)', 'Only the dates picked (re-paste Scale.gs for all months)')}</span>` : ''}</div>
        <div class="tbl"><table class="tt tmon" data-nocols><tr><th></th>${MS.map(m => `<th class="r">${MON[+m.slice(5) - 1]}</th>`).join('')}</tr>
          <tr><td>${t('ជើង', 'Trips')}</td>${MS.map(m => `<td class="r">${mN(m, TAT.fl) || ''}</td>`).join('')}</tr>
          ${series.map(s => `<tr><td><span class="tdot" style="background:${s.f[4]}"></span>${s.all ? t('ទាំងអស់', 'All') : t(s.f[2], s.f[3])}</td>${s.v.map(v => `<td class="r${v != null && v > TAT.slow ? ' slowv' : ''}">${v == null ? '' : dur(v)}</td>`).join('')}</tr>`).join('')}</table></div>`}
      </div>
      <h3 class="mt">🚚 ${t('ក្រុមហ៊ុនឡាន', 'Truck companies')}${TAT.fl || TAT.jb ? ` <span class="badge follow">${[TAT.fl ? fleetName(TAT.fl) : '', TAT.jb ? JOBS.filter(j => j[0] === TAT.jb).map(j => j[1] + ' ' + t(j[2], j[3]))[0] : ''].filter(Boolean).join(' · ')}</span>` : ''}</h3>
      ${L.length ? `<div class="tbl"><table class="tt"><tr><th>${t('ក្រុមហ៊ុនឡាន', 'Truck company')}</th><th>${t('ឡាន', 'Fleet')}</th><th class="r">${t('ជើង', 'Trips')}</th><th class="r">⬆️ ${t('ឡើង', 'Load')}</th><th class="r">⬇️ ${t('ទំលាក់', 'Unload')}</th><th>${t('មធ្យម', 'Average')}</th><th class="r">${t('កណ្តាល', 'Median')}</th><th class="r">${t('យូរបំផុត', 'Longest')}</th><th class="r">${t('យឺត', 'Slow')}</th><th class="r">${t('ទម្ងន់សុទ្ធ', 'Net')} (t)</th><th class="r">${t('នៅលើទីតាំងឥឡូវ', 'On site now')}</th></tr>
        ${L.map(r => `<tr><td><b>${esc(r.co)}</b></td><td class="nw">${fleetName(r.fl)}</td><td class="r">${r.n}</td><td class="r">${r.out ? dur(r.avo) + ` <small class="muted">(${r.out})</small>` : '—'}</td><td class="r">${r.inn ? dur(r.avi) + ` <small class="muted">(${r.inn})</small>` : '—'}</td>
          <td><div class="tatbar"><i style="width:${Math.round((r.avg || 0) / maxAvg * 100)}%" class="${r.avg > TAT.slow ? 'bad' : ''}"></i><span>${dur(r.avg)}</span></div></td>
          <td class="r">${dur(r.med)}</td><td class="r">${dur(r.max)}</td><td class="r">${r.slow ? `<span class="badge pending">${r.slow} (${Math.round(r.slow / r.n * 100)}%)</span>` : r.n ? '0' : ''}</td>
          <td class="r mono">${kg(r.net / 1000)}</td><td class="r">${r.onsite ? `<span class="badge follow">${r.onsite} · ${dur(r.wait)}</span>` : ''}</td></tr>`).join('')}</table></div>`
        : `<div class="empty">${t('គ្មានប័ណ្ណ', 'No tickets')}</div>`}
      ${slowest.length ? `<h3 class="mt">🐢 ${t('ជើងយឺតបំផុត', 'Slowest trips')}</h3><div class="tbl"><table class="tt"><tr><th>${t('លេខប័ណ្ណ', 'Ticket')}</th><th>${t('ឡាន', 'Truck')}</th><th>${t('ក្រុមហ៊ុនឡាន', 'Company')}</th><th>${t('ការងារ', 'Job')}</th><th>${t('ចូល', 'In')}</th><th>${t('ចេញ', 'Out')}</th><th class="r">${t('រយៈពេល', 'Time')}</th></tr>
        ${slowest.map(d => `<tr class="pick" data-tk="${esc(d.x.cid || d.x.no)}"><td class="mono">${esc(d.x.no)}</td><td>${esc(d.x.plate)}</td><td>${esc(d.x.company || '')}</td><td>${JOBS.filter(j => j[0] === d.jb).map(j => j[1] + ' ' + t(j[2], j[3]))[0]}</td><td>${String(d.x.t1 || '').slice(5, 16).replace('T', ' ')}</td><td>${String(d.x.t2 || '').slice(5, 16).replace('T', ' ')}</td><td class="r"><b>${dur(d.m)}</b></td></tr>`).join('')}</table></div>` : ''}`;
    $$('[data-tmx]').forEach(b => { b.onclick = () => { const a = b.dataset.tmx.split('|'); const same = TAT.fl === a[0] && TAT.jb === a[1]; TAT.fl = same ? '' : a[0]; TAT.jb = same ? '' : a[1]; $$('[data-tfl]').forEach(c => c.classList.toggle('on', c.dataset.tfl === TAT.fl)); $$('[data-tjb]').forEach(c => c.classList.toggle('on', c.dataset.tjb === TAT.jb)); paintTat(); }; });
    $$('[data-tyr]').forEach(b => { b.onclick = () => { TAT.yr = b.dataset.tyr; loadTatMonths(); paintTat(); }; });
    bindTable();
  }
  function tatXls() {
    if (!window.XLSX) return;
    const L = tatStats(), JN = x => (jobOf(x) === 'In' ? 'Unload' : jobOf(x) === 'Scrap' ? 'Pickup Scrap' : 'Load');
    const a = [['Truck company', 'Fleet', 'Trips', 'Load', 'Load avg (min)', 'Unload', 'Unload avg (min)', 'Average (min)', 'Median (min)', 'Longest (min)', 'Slow (> ' + TAT.slow + ' min)', 'Net (t)', 'On site now']].concat(L.map(r => [r.co, fleetName(r.fl).replace(/^\S+\s/, ''), r.n, r.out, r.avo, r.inn, r.avi, r.avg, r.med, r.max, r.slow, Math.round(r.net) / 1000, r.onsite]));
    const b = [['Ticket No', 'Truck No', 'Company', 'Fleet', 'Load/Unload', '1st Time', '2nd Time', 'Minutes']].concat((TAT.rows || []).filter(x => x.status === 'Done').map(x => [x.no, x.plate, x.company, fleetName(fleetOf(x.company, x.plate)).replace(/^\S+\s/, ''), JN(x), String(x.t1 || '').replace('T', ' '), String(x.t2 || '').replace('T', ' '), mins(x)]));
    const MR = tatMonRows();
    const c = [['Month', 'Fleet', 'Job', 'Trips', 'Average (min)']].concat(MR.slice().sort((p, q) => p.m.localeCompare(q.m) || p.fl.localeCompare(q.fl)).map(r => [r.m, fleetName(r.fl).replace(/^\S+\s/, ''), r.jb === 'In' ? 'Unload' : r.jb === 'Scrap' ? 'Pickup Scrap' : 'Load', r.n, Math.round(r.sum / (r.n || 1))]));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a), 'By company');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(c), 'By month');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(b), 'Trips');
    XLSX.writeFile(wb, 'Turnaround_' + TAT.from + '_' + TAT.to + '.xlsx');
  }

  // ---------------------------------------------------------------- Debit Note check (Kim, 6 Nov 2026, option C)
  // The tickets of one truck company next to the Debit Note it sent: each DN line is matched to a ticket by truck and
  // date, then the net weight, unit price, date and company are compared. Unit price and UoM come from the Price List.
  function canDnc() { return !!(me().admin || me().dnc); }
  let DNC = { from: monthStart(), to: today(), co: '', q: '', tab: 'all', rows: null, dn: null, file: '', busy: '', pick: {}, px: {}, de: '' };
  const normC = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(CO|LTD|COLTD|COMPANY)$/, '');
  const normD = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const tripDay = x => String(x.t2 || x.t1 || '').slice(0, 10);
  const dayDiff = (a, b) => Math.round((new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 86400000);
  const money2 = v => (v == null || v === '' || !isFinite(v) ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  function priceOf(x) {
    const P = (B && B.prices) || [];
    const d = normD(x.dest);
    if (!d) return null;
    const hit = P.find(r => normC(r[0]) === normC(x.company) && normD(r[1]) === d) || (() => { const same = P.filter(r => normD(r[1]) === d); return same.length && same.every(r => r[3] === same[0][3]) ? same[0] : null; })();
    return hit ? { price: hit[3], per: hit[2], uom: hit[4] || hit[2] || '' } : null;
  }
  // A confirmed ticket shows the price it was confirmed with, not the Price List (Kim, 13 Nov 2026)
  const billPl = x => (x.billPrice !== '' && x.billPrice != null && isFinite(+x.billPrice) ? { price: +x.billPrice, per: String(x.billUom || ''), uom: String(x.billUom || '') } : priceOf(x));
  function plateGap(a, b) {   // letters that differ, same length only (3E-0044 read for 3E-9044 = 1)
    a = normP(a); b = normP(b);
    if (a === b) return 0;
    if (a.length !== b.length) return 9;
    let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
    return n;
  }
  const dncCompanies = () => { const s = []; trucks().concat(DNC.rows || []).forEach(x => { if (x.company && s.indexOf(x.company) < 0) s.push(x.company); }); return s.sort(); };
  const dncRangeIs = k => { const r = rangeOf(k); return DNC.from === r[0] && DNC.to === r[1]; };
  const dncDests = () => { const s = []; ((B && B.dests) || []).concat(...(DNC.rows || []).map(x => String(x.dest || '').split(/\s*,\s*/))).forEach(d => { d = String(d || '').trim(); if (d && s.indexOf(d) < 0) s.push(d); }); return s.sort(); };
  const dncTickets = () => {
    const q = DNC.q.trim().toLowerCase();
    return (DNC.rows || []).filter(x => x.status === 'Done' && (!DNC.co || normC(x.company) === normC(DNC.co) || String(x.company || '').toLowerCase().indexOf(DNC.co.toLowerCase()) >= 0) &&
      (!DNC.de || String(x.dest || '').toLowerCase().indexOf(DNC.de.toLowerCase()) >= 0) &&
      (!q || [x.no, x.plate, x.company, x.item, x.dest, x.load, (x.dns || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0))
      .sort((a, b) => String(a.t2 || a.t1).localeCompare(String(b.t2 || b.t1)));
  };
  /** Pairs DN lines with tickets: same truck (or one letter off, a reading slip) within 3 days, closest weight first. */
  function dncMatch() {
    const T = dncTickets(), dn = DNC.dn;
    const res = T.map(x => ({ x, d: null, diffs: [], notes: [] }));
    if (!dn) return { res, only: [] };
    const pairs = [];
    dn.rows.forEach((d, di) => res.forEach((r, ti) => {
      // same weight to 20 kg is a strong sign: then a scan may have misread two letters of the plate or a digit of the day
      const qd = d.qty ? Math.abs(d.qty - Number(r.x.net || 0) / 1000) : 5, same = qd <= 0.02;
      const g = plateGap(d.plate, r.x.plate); if (g > (same ? 2 : 1)) return;
      const dd = d.date ? Math.abs(dayDiff(d.date, tripDay(r.x))) : 1; if (dd > (same ? 10 : 3)) return;
      pairs.push({ di, ti, s: g * 6 + dd * 2 + Math.min(qd, 5) });
    }));
    pairs.sort((a, b) => a.s - b.s);
    const usedD = {}, usedT = {};
    pairs.forEach(p => { if (usedD[p.di] || usedT[p.ti]) return; usedD[p.di] = usedT[p.ti] = 1; res[p.ti].d = dn.rows[p.di]; });
    const agent = normC(dn.agent);
    res.forEach(r => {
      const d = r.d, x = r.x; if (!d) return;
      const pl = billPl(x), netT = Number(x.net || 0) / 1000;
      if (normP(d.plate) !== normP(x.plate)) r.notes.push(t('DN អានបាន ', 'DN read ') + d.plate);
      if (!d.ok || d.guess) r.notes.push('⚠ ' + t('ជួរនេះអានមិនច្បាស់: ពិនិត្យក្នុងតារាង DN ខាងក្រោម', 'this DN line was not read clearly: check it in the DN lines below'));
      if (d.date && d.date !== tripDay(x)) r.diffs.push({ k: 'date', txt: t('ថ្ងៃ', 'Date') + ' DN ' + dmy(d.date) + ' · ' + t('កម្មវិធី', 'app') + ' ' + dmy(tripDay(x)) });
      if (d.qty != null && Math.abs(d.qty * 1000 - Number(x.net || 0)) > 10) r.diffs.push({ k: 'net', kg: Math.round(d.qty * 1000 - Number(x.net || 0)), txt: 'Net DN ' + kg(Math.round(d.qty * 1000)) + ' · ' + t('កម្មវិធី', 'app') + ' ' + kg(x.net) + ' (' + (d.qty * 1000 > x.net ? '+' : '') + kg(Math.round(d.qty * 1000 - x.net)) + ' kg)' });
      if (pl && d.price != null && Math.abs(d.price - pl.price) > 0.005) r.diffs.push({ k: 'price', txt: t('តម្លៃ', 'Price') + ' DN ' + money2(d.price) + ' · ' + t('បញ្ជីតម្លៃ', 'price list') + ' ' + money2(pl.price) });
      if (agent && x.company && normC(x.company) !== agent && normC(x.company).indexOf(agent) < 0 && agent.indexOf(normC(x.company)) < 0) r.diffs.push({ k: 'co', txt: t('ក្រុមហ៊ុន', 'Company') + ' DN ' + dn.agent + ' · ' + t('កម្មវិធី', 'app') + ' ' + x.company });
      r.billed = d.total != null ? d.total : (d.qty || 0) * ((d.price || 0) + (d.extra || 0));
      r.app = netT * ((pl ? pl.price : d.price) || 0) + netT * (d.extra || 0);
    });
    const only = dn.rows.filter((d, i) => !usedD[i]);
    return { res, only };
  }
  function renderDnc() {
    if (!canDnc()) { location.hash = '#/'; return; }
    screen = renderDnc;
    document.body.classList.add('wide');
    $('#view').innerHTML = `<section class="card dncf">
      <div class="fwrap">${fHead('dnc', `🧾 ${t('ពិនិត្យ Debit Note', 'Debit Note check')}`, `<button type="button" class="btn" id="dXls"><span class="xl">X</span> Excel</button>
        <label class="btn ok" style="display:inline-flex">⬆ ${t('ផ្ទុក Debit Note', 'Upload Debit Note')}<input type="file" id="dUp" accept="application/pdf,image/*" hidden></label>`)}
      ${fPanel('dnc', `${fRange('dFrom', 'dTo', DNC.from, DNC.to)}${fShow('dGo')}
        <div class="qchips">${QRANGES.map(r => `<button type="button" class="chip${dncRangeIs(r[0]) ? ' on' : ''}" data-drg="${r[0]}">${t(r[1], r[2])}</button>`).join('')}</div>
        <label>${t('ក្រុមហ៊ុនឡាន', 'Truck company')}<input class="in" id="dCo" type="search" list="dCoList" autocomplete="off" placeholder="${t('ទាំងអស់ · វាយដើម្បីស្វែងរក', 'All · type to search')}" value="${esc(DNC.co)}"><datalist id="dCoList">${dncCompanies().map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist></label>
        <label>${t('កន្លែងទម្លាក់', 'Destination')}<input class="in" id="dDe" type="search" list="dDeList" autocomplete="off" placeholder="${t('ទាំងអស់ · វាយដើម្បីស្វែងរក', 'All · type to search')}" value="${esc(DNC.de)}"><datalist id="dDeList">${dncDests().map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist></label>
        ${fSearch('dQ', t('ស្វែងរក ឡាន DN ទីកន្លែង...', 'Search truck, DN, place...'), DNC.q, 'grow')}`)}</div>
      <div id="dStat"></div></section>
      <div id="dBody"><div class="spinner"></div></div>`;
    $('#dGo').onclick = () => { DNC.from = $('#dFrom').value; DNC.to = $('#dTo').value; loadDnc(); };
    // Truck company: pick from the list or type part of the name (Kim, 13 Nov 2026)
    let coT; $('#dCo').oninput = e => { clearTimeout(coT); coT = setTimeout(() => { DNC.co = e.target.value.trim(); paintDnc(); }, 250); };
    // Today / This month / All and Destination (Kim, 13 Nov 2026)
    let deT; $('#dDe').oninput = e => { clearTimeout(deT); deT = setTimeout(() => { DNC.de = e.target.value.trim(); paintDnc(); }, 250); };
    $$('[data-drg]').forEach(b => { b.onclick = () => { const r = rangeOf(b.dataset.drg); DNC.from = r[0]; DNC.to = r[1]; $('#dFrom').value = r[0]; $('#dTo').value = r[1]; $$('[data-drg]').forEach(c => c.classList.toggle('on', c === b)); loadDnc(); }; });
    ['dFrom', 'dTo'].forEach(id => { $('#' + id).addEventListener('change', () => $$('[data-drg]').forEach(c => c.classList.remove('on'))); });
    $('#dQ').oninput = e => { DNC.q = e.target.value; paintDnc(); };
    $('#dXls').onclick = dncXls;
    $('#dUp').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) readDn(f); };
    loadDnc();
  }
  async function loadDnc() {
    const local = tickets().filter(x => { const d = tripDay(x); return d >= DNC.from && d <= DNC.to; });
    DNC.rows = local; paintDnc();
    if (DEMO) return;
    try {
      const r = await api('scList', { from: DNC.from, to: DNC.to });
      const map = {};
      r.tickets.forEach(x => { map[x.cid || x.no] = x; });
      local.forEach(x => { if (LOC[x.cid]) map[x.cid] = x; });
      DNC.rows = Object.keys(map).map(k => map[k]);
      paintDnc();
    } catch (e) { if (e.code !== 'NET') toast(e.message); }
  }
  async function readDn(file) {
    if (!window.DnRead) { toast('dn-read.js'); return; }
    DNC.busy = t('កំពុងអាន Debit Note…', 'Reading the Debit Note…'); DNC.file = file.name; paintDnc();
    try {
      const r = await DnRead.readFile(file, s => { if (s === 'ocr') { DNC.busy = t('កំពុងអានរូបភាព (ស្កេន)… ប្រហែល ១០ វិនាទី', 'Reading the scanned page… about 10 seconds'); paintDnc(); } });
      const dn = DnRead.parse(r.lines);
      dn.scanned = r.scanned;
      DNC.dn = dn; DNC.busy = '';
      if (!dn.rows.length) toast(t('រកមិនឃើញជួរជើងឡានក្នុង Debit Note', 'No trip lines found in the Debit Note'));
      // the DN's truck company picks the filter, and its trip dates the period
      if (dn.agent) { const c = dncCompanies().find(c2 => normC(c2) === normC(dn.agent)) || dncCompanies().find(c2 => normC(c2).indexOf(normC(dn.agent)) >= 0 || normC(dn.agent).indexOf(normC(c2)) >= 0); if (c) DNC.co = c; }
      const ds = dn.rows.map(d => d.date).filter(Boolean).sort();
      if (ds.length && (ds[0] < DNC.from || ds[ds.length - 1] > DNC.to)) { DNC.from = ds[0] < DNC.from ? ds[0] : DNC.from; DNC.to = ds[ds.length - 1] > DNC.to ? ds[ds.length - 1] : DNC.to; renderDnc(); return; }
      renderDnc();
    } catch (e) { DNC.busy = ''; paintDnc(); toast(e.message); }
  }
  const CHK = {
    ok: ['approved', '✅', 'ត្រូវ', 'Matched'], diff: ['pending', '⚠️', 'ខុស', 'Different'], only: ['rejected', '➕', 'មានតែក្នុង DN', 'On DN only'], none: ['recorded', '—', 'មិនមានក្នុង DN', 'Not on DN'],
  };
  const chip = k => `<span class="badge ${CHK[k][0]}">${CHK[k][1]} ${t(CHK[k][2], CHK[k][3])}</span>`;
  function dncState(r) { return !DNC.dn ? '' : !r.d ? 'none' : r.diffs.length ? 'diff' : 'ok'; }
  function paintDnc() {
    if (!$('#dBody')) return;
    const M = dncMatch(), dn = DNC.dn;
    $('#dStat').innerHTML = DNC.busy ? `<div class="sumline"><span class="spin-s"></span> ${esc(DNC.busy)}</div>`
      : dn ? `<div class="sumline">📄 <b>${esc(DNC.file)}</b> · ${dn.no ? 'No ' + esc(dn.no) + ' · ' : ''}${dn.agent ? esc(dn.agent) + ' · ' : ''}${dn.date ? dmy(dn.date) + ' · ' : ''}${dn.rows.length} ${t('ជួរ', 'lines')}${dn.scanned ? ' · ' + t('ស្កេន', 'scanned') : ''}
          <button type="button" class="link" id="dClr">✕ ${t('ដក DN ចេញ', 'Remove DN')}</button></div>` : '';
    if ($('#dClr')) $('#dClr').onclick = () => { DNC.dn = null; DNC.file = ''; paintDnc(); };
    const n = { all: M.res.length + M.only.length, ok: 0, diff: 0, only: M.only.length, none: 0 };
    M.res.forEach(r => { const s = dncState(r); if (s) n[s]++; });
    const billed = M.res.reduce((s, r) => s + (r.billed || 0), 0) + M.only.reduce((s, d) => s + (d.total != null ? d.total : (d.qty || 0) * ((d.price || 0) + (d.extra || 0))), 0);
    const app = M.res.reduce((s, r) => s + (r.app || 0), 0);
    const card = (v, l, cls) => `<div class="dcard ${cls || ''}"><b>${v}</b><small>${l}</small></div>`;
    const cards = `<div class="dcards">${card(M.res.length, t('ជើងក្នុងកម្មវិធី', 'Trips in app'))}${card(dn ? dn.rows.length : '—', t('ជើងក្នុង DN', 'Trips on DN'))}
      ${card(dn ? n.ok : '—', t('ត្រូវ', 'Matched'), 'ok')}${card(dn ? n.diff : '—', t('ខុស', 'Different'), n.diff ? 'warn' : '')}${card(dn ? n.only : '—', t('មានតែក្នុង DN', 'On DN only'), n.only ? 'bad' : '')}
      ${card(dn ? (billed - app >= 0 ? '+' : '−') + '$' + money2(Math.abs(billed - app)) : '—', t('DN គិត − កម្មវិធី', 'Billed − app'), dn && Math.abs(billed - app) > 1 ? 'bad' : '')}</div>`;
    const tabs = dn ? `<div class="dtabs">${[['all', t('ទាំងអស់', 'All')], ['ok', t('ត្រូវ', 'Matched')], ['diff', t('ខុស', 'Different')], ['only', t('មានតែក្នុង DN', 'On DN only')], ['none', t('មិនមានក្នុង DN', 'Not on DN')]]
      .map(x => `<button type="button" class="chip${DNC.tab === x[0] ? ' on' : ''}" data-tab="${x[0]}">${x[1]} <b>${n[x[0]]}</b></button>`).join('')}</div>` : '';
    const show = s => !dn || DNC.tab === 'all' || DNC.tab === s;
    const rowHtml = r => {
      const x = r.x, pl = billPl(x), s = dncState(r);
      const k = x.no || x.cid;
      return `<tr class="pick${s === 'diff' ? ' warnrow' : ''}${DNC.pick[k] ? ' picked' : ''}" data-tk="${esc(x.cid || x.no)}"><td class="ckc"><input type="checkbox" data-pick="${esc(k)}"${DNC.pick[k] ? ' checked' : ''} aria-label="${t('ធីក', 'Tick')}"></td><td>${s ? chip(s) : ''}</td><td>${billChip(x)}</td><td class="mono">${esc(x.billDn || '')}</td><td class="mono">${esc(x.no)}</td><td><b>${esc(x.plate)}</b></td><td>${esc(x.company || '')}</td><td>${esc((x.dns || []).join(', '))}</td><td>${esc(x.item || '')}</td>
        <td>${esc(x.load || '')}</td><td>${esc(x.dest || '')}</td><td class="nw">${dmy(tripDay(x))}</td><td class="r mono"><b>${kg(x.net)}</b></td><td class="r mono">${pl ? money2(pl.price) : ''}</td><td>${pl ? esc(pl.uom) : ''}</td>
        <td class="dd">${r.diffs.map(d => esc(d.txt)).join('<br>')}${r.notes.length ? `<small class="muted">${esc(r.notes.join(' · '))}</small>` : ''}</td></tr>`;
    };
    const onlyHtml = d => `<tr class="warnrow"><td></td><td>${chip('only')}</td><td></td><td></td><td class="muted">DN #${d.n}</td><td><b>${esc(d.plate)}</b></td><td>${esc(dn.agent || '')}</td><td></td><td></td><td></td><td>${esc(d.place || '')}</td><td class="nw">${d.date ? dmy(d.date) : '?'}</td>
      <td class="r mono">${d.qty != null ? kg(Math.round(d.qty * 1000)) : ''}</td><td class="r mono">${money2(d.price)}</td><td></td><td class="dd">${t('គ្មានប័ណ្ណថ្លឹងសម្រាប់ជួរនេះ', 'No weigh ticket for this line')}</td></tr>`;
    const body = M.res.filter(r => show(dncState(r))).map(rowHtml).join('') + (show('only') && dn ? M.only.map(onlyHtml).join('') : '');
    const list = M.res.filter(r => dncState(r) === 'diff');
    const diffList = dn ? `<h3 class="mt">📝 ${t('សេចក្តីសង្ខេបភាពខុសគ្នា', 'Summary of differences')}</h3>
      ${!list.length && !M.only.length && !n.none ? `<div class="alert ok">✅ ${t('Debit Note ត្រូវនឹងប័ណ្ណថ្លឹងទាំងអស់', 'The Debit Note matches the weigh tickets')}</div>` : `<ul class="dlist">
        ${list.map(r => `<li>${chip('diff')} <b>${esc(r.x.plate)}</b> ${dmy(tripDay(r.x))} · <span class="mono">${esc(r.x.no)}</span>: ${r.diffs.map(d => esc(d.txt)).join('; ')}${r.notes.length ? ` <small class="muted">(${esc(r.notes.join(' · '))})</small>` : ''}</li>`).join('')}
        ${M.only.map(d => `<li>${chip('only')} DN #${d.n} <b>${esc(d.plate)}</b> ${d.date ? dmy(d.date) : ''} · ${d.qty != null ? kg(Math.round(d.qty * 1000)) + ' kg' : ''} · $${money2(d.total)}: ${t('គ្មានប័ណ្ណថ្លឹង', 'no weigh ticket')}</li>`).join('')}
        ${n.none ? `<li>${chip('none')} ${n.none} ${t('ប័ណ្ណក្នុងកម្មវិធី មិនមានក្នុង Debit Note នេះទេ (អាចនៅក្នុង DN ផ្សេង)', 'tickets in the app are not on this Debit Note (they may be on another one)')}</li>` : ''}</ul>`}
      ${dncTotals(M)}
      ${dncReadTable()}` : `<p class="hint mt">${t('ផ្ទុក Debit Note (PDF ឬរូបថត) ដើម្បីប្រៀបធៀបជាមួយប័ណ្ណថ្លឹងក្នុងតារាងនេះ៖ លេខឡាន ថ្ងៃ ទម្ងន់សុទ្ធ តម្លៃ និងក្រុមហ៊ុនឡាន។', 'Upload the Debit Note (PDF or photo) to compare it with the weigh tickets in this table: truck, date, net weight, unit price and truck company.')}</p>`;
    $('#dBody').innerHTML = `<section class="card">${cards}${tabs}
      ${body ? `<div class="tbl dncfit"><table class="tt dnct"><tr><th class="ckc" data-nosort><input type="checkbox" id="dPickAll" aria-label="${t('ធីកទាំងអស់', 'Tick all')}"></th><th>${t('ពិនិត្យ', 'Check')}</th><th>${t('វិក្កយបត្រ', 'Billing')}</th><th>${t('លេខ DN អតិថិជន', "Customer's DN #")}</th><th>${t('លេខប័ណ្ណ', 'Ticket')}</th><th>${t('ឡាន', 'Truck')}</th><th>${t('ក្រុមហ៊ុនឡាន', 'Truck company')}</th><th>DN</th><th>${t('ទំនិញ', 'Item')}</th><th>${t('កន្លែងផ្ទុក', 'Loading place')}</th><th>${t('កន្លែងទម្លាក់', 'Unloading place')}</th><th>${t('ថ្ងៃដឹក', 'Trip date')}</th><th class="r">Net (kg)</th><th class="r">${t('តម្លៃឯកតា', 'Unit price')}</th><th>UoM</th><th>${t('ភាពខុសគ្នា', 'Difference')}</th></tr>${body}</table></div>`
        : `<div class="empty">${t('គ្មានប័ណ្ណ', 'No tickets')}</div>`}
      ${pickTable(M)}
      ${diffList}</section>`;
    $$('[data-tab]').forEach(b => { b.onclick = () => { DNC.tab = b.dataset.tab; paintDnc(); }; });
    // A click on a row ticks it, it no longer opens the ticket (Kim, 13 Nov 2026)
    $$('table.dnct tr[data-tk]').forEach(r => { r.onclick = e => { if (e.target.closest('input,button,a,select')) return; const c = r.querySelector('[data-pick]'); if (c) { c.checked = !c.checked; c.onchange(); } }; });
    // Tick tickets, check them in the table below, then Confirm = the truck company's billing is correct (Kim, 13 Nov 2026)
    $$('[data-pick]').forEach(c => { c.onclick = e => e.stopPropagation(); c.onchange = () => { if (c.checked) DNC.pick[c.dataset.pick] = 1; else delete DNC.pick[c.dataset.pick]; paintDnc(); }; });
    const all = $('#dPickAll'), vis = $$('[data-pick]');
    if (all) { all.checked = vis.length > 0 && vis.every(c => c.checked); all.onchange = () => { vis.forEach(c => { if (all.checked) DNC.pick[c.dataset.pick] = 1; else delete DNC.pick[c.dataset.pick]; }); paintDnc(); }; }
    $$('[data-px]').forEach(el => {
      const save = () => { const o = DNC.px[el.dataset.px] = DNC.px[el.dataset.px] || {}; o[el.dataset.f] = el.value; };
      if (el.tagName === 'SELECT') { el.onchange = () => { save(); paintDnc(); }; return; }
      el.oninput = () => { save(); pickSums(); };
    });
    if ($('#dDnNo')) $('#dDnNo').oninput = e => { DNC.billNo = e.target.value; };
    if ($('#dConfirm')) $('#dConfirm').onclick = () => confirmBilling(true);
    if ($('#dUnconfirm')) $('#dUnconfirm').onclick = () => confirmBilling(false);
    if ($('#dPickClr')) $('#dPickClr').onclick = () => { DNC.pick = {}; paintDnc(); };
    $$('[data-dn-row]').forEach(inp => { inp.onchange = () => { const d = DNC.dn.rows[+inp.dataset.dnRow], k = inp.dataset.k; d[k] = k === 'date' ? inp.value : k === 'plate' ? inp.value.trim().toUpperCase() : (inp.value === '' ? null : +inp.value); d.ok = true; d.guess = false; paintDnc(); }; });
    if ($('#dAdd')) $('#dAdd').onclick = () => { DNC.dn.rows.push({ n: DNC.dn.rows.length + 1, date: DNC.to, plate: '', qty: null, price: null, extra: 0, total: null, place: '', ok: true }); paintDnc(); };
  }
  const billChip = x => (x.bill ? `<span class="badge approved" title="${esc([x.billBy, x.billAt ? String(x.billAt).replace('T', ' ').slice(0, 16) : '', x.billDn ? 'DN ' + x.billDn : ''].filter(Boolean).join(' · '))}">✔ Confirmed Billing</span>` : '');
  // Unit price and UoM for billing: typed by the user, else the confirmed one, else the Price List (Kim, 13 Nov 2026)
  const isTon = u => /^(t|ton|tons|tonne|mt|per\s*t(on)?)$/i.test(String(u || '').trim());
  function pickSums() {   // re-adds the ticked table without redrawing it, so focus and the next click stay
    const M = dncMatch(); let sum = 0;
    M.res.forEach(r => { const k = r.x.no || r.x.cid; if (!DNC.pick[k]) return; const v = pxOf(r.x), c = document.querySelector(`[data-amt="${CSS.escape(String(k))}"]`); if (c) c.textContent = v.amt == null ? '' : money2(v.amt); if (v.amt != null) sum += v.amt; });
    const tc = $('#dPickSum'); if (tc) tc.innerHTML = '<b>' + money2(sum) + '</b>';
  }
  function pxOf(x) {
    const o = DNC.px[x.no || x.cid] || {}, pl = priceOf(x), has = v => v != null && v !== '';
    const price = has(o.price) ? +o.price : has(x.billPrice) ? +x.billPrice : pl ? pl.price : null;
    const uom = o.uom != null ? o.uom : has(x.billUom) ? String(x.billUom) : pl ? (isTon(pl.uom) || isTon(pl.per) ? 't' : 'Trip') : '';
    const amt = price == null || !isFinite(price) ? null : isTon(uom) ? Number(x.net || 0) / 1000 * price : price;
    return { price, uom, amt };
  }
  /** The ticked tickets, under the check table, with Confirm (the bill from the truck company is right for these). */
  function pickTable(M) {
    const rows = M.res.filter(r => DNC.pick[r.x.no || r.x.cid]);
    if (!rows.length) return `<p class="hint mt">☑ ${t('ធីកប័ណ្ណដែលត្រឹមត្រូវ ហើយចុច Confirm ដើម្បីបញ្ជាក់វិក្កយបត្រ', 'Tick the tickets that are right, then press Confirm to mark their billing as confirmed')}</p>`;
    let sumKg = 0, sumAmt = 0;
    const body = rows.map(r => {
      const x = r.x, k = x.no || x.cid, v = pxOf(x), amt = v.amt;
      sumKg += Number(x.net || 0); if (amt != null) sumAmt += amt;
      const uo = ['t', 'Trip'].concat(v.uom && ['t', 'Trip'].indexOf(v.uom) < 0 ? [v.uom] : []);
      return `<tr><td class="mono">${esc(x.no)}</td><td><b>${esc(x.plate)}</b></td><td>${esc(x.company || '')}</td><td>${esc(x.dest || '')}</td><td class="nw">${dmy(tripDay(x))}</td><td class="r mono">${kg(x.net)}</td><td class="r"><input class="pxin" type="number" step="0.01" min="0" inputmode="decimal" data-px="${esc(k)}" data-f="price" value="${v.price == null ? '' : v.price}" placeholder="0.00"></td><td><select class="pxin" data-px="${esc(k)}" data-f="uom"><option value=""></option>${uo.map(u => `<option${u === v.uom ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select></td><td class="r mono" data-amt="${esc(k)}">${amt == null ? '' : money2(amt)}</td><td>${billChip(x)}</td><td class="mono">${esc(x.billDn || '')}</td></tr>`;
    }).join('');
    const done = rows.filter(r => r.x.bill).length;
    return `<h3 class="mt">☑ ${t('ប័ណ្ណដែលបានធីក', 'Ticked tickets')} (${rows.length})</h3>
      <div class="tbl"><table class="tt dncpick" data-nocols><tr><th>${t('លេខប័ណ្ណ', 'Ticket')}</th><th>${t('ឡាន', 'Truck')}</th><th>${t('ក្រុមហ៊ុនឡាន', 'Truck company')}</th><th>${t('កន្លែងទម្លាក់', 'Unloading place')}</th><th>${t('ថ្ងៃដឹក', 'Trip date')}</th><th class="r">Net (kg)</th><th class="r">${t('តម្លៃឯកតា', 'Unit price')}</th><th>UoM</th><th class="r">${t('ចំនួនទឹកប្រាក់', 'Amount')}</th><th>${t('វិក្កយបត្រ', 'Billing')}</th><th>${t('លេខ DN អតិថិជន', "Customer's DN #")}</th></tr>
      ${body}<tr class="tot"><td colspan="5"><b>${t('សរុប', 'Total')}</b></td><td class="r mono"><b>${kg(sumKg)}</b></td><td></td><td></td><td class="r mono" id="dPickSum"><b>${money2(sumAmt)}</b></td><td></td><td></td></tr></table></div>
      <div class="dnno mt"><label class="req" for="dDnNo">🧾 ${t('លេខ DN អតិថិជន', "Customer's DN #")}</label><input id="dDnNo" type="text" autocomplete="off" placeholder="${t('វាយលេខ Debit Note', 'Type the Debit Note number')}" value="${esc(DNC.billNo != null ? DNC.billNo : (DNC.dn && DNC.dn.no) || '')}"></div>
      <div class="btns mt"><button type="button" class="btn ok" id="dConfirm"${done === rows.length ? ' disabled' : ''}>✔ ${t('បញ្ជាក់', 'Confirm')} (${rows.length - done})</button>
        ${isAdmin() && done ? `<button type="button" class="btn" id="dUnconfirm">↺ ${t('ដកការបញ្ជាក់', 'Undo confirm')} (${done})</button>` : ''}
        <button type="button" class="btn" id="dPickClr">✕ ${t('ដកធីកទាំងអស់', 'Clear ticks')}</button></div>`;
  }
  async function confirmBilling(on) {
    const M = dncMatch(), list = M.res.map(r => r.x).filter(x => DNC.pick[x.no || x.cid] && (on ? !x.bill : x.bill));
    const nos = list.map(x => x.no).filter(Boolean);
    if (!nos.length) { toast(t('គ្មានប័ណ្ណត្រូវបញ្ជាក់', 'Nothing to confirm')); return; }
    // The customer's Debit Note number is typed before Confirm and saved on each ticket (Kim, 13 Nov 2026)
    const dnNo = on ? String(($('#dDnNo') && $('#dDnNo').value) || '').trim() : '';
    if (on && !dnNo) { toast(t('សូមវាយលេខ DN អតិថិជន', "Type the Customer's DN # first")); if ($('#dDnNo')) { $('#dDnNo').classList.add('bad'); $('#dDnNo').focus(); } return; }
    const b = $(on ? '#dConfirm' : '#dUnconfirm'); if (b) b.disabled = true;
    try {
      const px = {}; list.forEach(x => { if (!x.no) return; const v = pxOf(x); px[x.no] = { price: v.price == null ? '' : v.price, uom: v.uom || '' }; });
      const r = await api('scBill', { nos, on: on ? 1 : '', dn: dnNo, px });
      const mark = x => { if (nos.indexOf(x.no) < 0) return; x.bill = on ? 'Confirmed Billing' : ''; x.billBy = on ? r.by : ''; x.billAt = on ? r.at : ''; x.billDn = on ? dnNo : ''; x.billPrice = on ? px[x.no].price : ''; x.billUom = on ? px[x.no].uom : ''; };
      (DNC.rows || []).forEach(mark); ((B && B.tickets) || []).forEach(mark);
      if (r.prices && B) B.prices = r.prices;   // the Price List was updated with the confirmed prices
      if (on) { DNC.pick = {}; DNC.billNo = null; DNC.px = {}; }
      toast((on ? '✔ ' + t('បានបញ្ជាក់', 'Confirmed') : '↺ ' + t('បានដក', 'Undone')) + ': ' + (r.n != null ? r.n : nos.length) + ' ' + t('ប័ណ្ណ', 'tickets') + (r.pl ? ' · ' + t('តារាងតម្លៃបានកែ', 'Price List updated') + ': ' + r.pl : ''));
    } catch (e) { toast(e.message); }
    paintDnc();
  }
  function dncTotals(M) {
    const dn = DNC.dn, sumQ = dn.rows.reduce((s, d) => s + (d.qty || 0), 0), sumT = dn.rows.reduce((s, d) => s + (d.total || 0), 0), extra = dn.rows.reduce((s, d) => s + (d.qty || 0) * (d.extra || 0), 0);
    const appT = M.res.filter(r => r.d).reduce((s, r) => s + Number(r.x.net || 0), 0) / 1000;
    return `<div class="sumline mt">${t('សរុបក្នុង DN', 'DN total')}: <b>${kg(Math.round(sumQ * 1000) / 1000)} t</b> · <b>$${money2(sumT)}</b>${dn.total != null && Math.abs(dn.total - sumT) > 0.5 ? ` <span class="badge pending">${t('សរុបដែលបោះពុម្ព', 'printed total')} $${money2(dn.total)}: ${t('ពិនិត្យជួរដែលអានមិនបាន', 'check lines not read')}</span>` : ''}
      · ${t('ប័ណ្ណដែលត្រូវគ្នា', 'matched tickets')}: <b>${kg(Math.round(appT * 1000) / 1000)} t</b>${extra ? ` · ${t('ថ្លៃបន្ថែម', 'extra charge')} $${money2(extra)}` : ''}</div>`;
  }
  /** The DN lines as read, editable: a scan can misread a digit, so the person can fix it and the check runs again. */
  function dncReadTable() {
    const dn = DNC.dn, bad = dn.rows.filter(d => !d.ok || d.guess).length;
    const cell = (i, k, v, type, w) => `<input class="in sm" data-dn-row="${i}" data-k="${k}" type="${type}" value="${v == null ? '' : esc(v)}" style="width:${w}px"${type === 'number' ? ' step="0.01"' : ''}>`;
    return `<details class="mt"${bad ? ' open' : ''}><summary><b>📄 ${t('ជួរ Debit Note ដែលបានអាន', 'Debit Note lines as read')} (${dn.rows.length})</b>${bad ? ` <span class="badge pending">⚠ ${bad} ${t('សូមពិនិត្យ', 'to check')}</span>` : ''}</summary>
      <p class="hint">${t('កែលេខដែលអានខុស នោះការពិនិត្យនឹងរត់ម្តងទៀត។ ជួរ ⚠ = ចំនួន × តម្លៃ មិនស្មើសរុប ឬថ្ងៃមិនច្បាស់។', 'Fix anything read wrong and the check runs again. ⚠ = qty × price does not equal the total, or the date was not clear.')}</p>
      <div class="tbl"><table class="tt"><tr><th>#</th><th>${t('ថ្ងៃ', 'Date')}</th><th>${t('ឡាន', 'Truck')}</th><th class="r">Qty (t)</th><th class="r">${t('តម្លៃ', 'Price')}</th><th class="r">${t('បន្ថែម', 'Extra')}</th><th class="r">${t('សរុប', 'Total')}</th><th>${t('ទីកន្លែង', 'Place')}</th><th></th></tr>
      ${dn.rows.map((d, i) => `<tr class="${!d.ok || d.guess ? 'warnrow' : ''}"><td>${i + 1}</td><td>${cell(i, 'date', d.date, 'date', 150)}</td><td>${cell(i, 'plate', d.plate, 'text', 100)}</td><td class="r">${cell(i, 'qty', d.qty, 'number', 90)}</td><td class="r">${cell(i, 'price', d.price, 'number', 80)}</td><td class="r">${cell(i, 'extra', d.extra, 'number', 70)}</td><td class="r">${cell(i, 'total', d.total, 'number', 100)}</td><td>${esc(d.place || '')}</td><td>${!d.ok || d.guess ? '⚠' : ''}</td></tr>`).join('')}</table></div>
      <button type="button" class="btn mt" id="dAdd">＋ ${t('បន្ថែមជួរ', 'Add a line')}</button></details>`;
  }
  function dncXls() {
    if (!window.XLSX) return;
    const M = dncMatch(), dn = DNC.dn;
    const st = r => ({ ok: 'Matched', diff: 'Different', none: 'Not on DN', '': '' })[dncState(r)];
    const a = [['Check', 'Billing', "Customer's DN #", 'Ticket No', 'Truck No', 'Truck Company', 'DN No', 'Item', 'Loading Place', 'Unloading Place', 'Trip Date', 'Net (kg)', 'Unit Price', 'UoM', 'DN Qty (t)', 'DN Price', 'DN Extra', 'DN Total', 'App Amount', 'Difference']]
      .concat(M.res.map(r => { const x = r.x, pl = billPl(x), d = r.d || {}; return [st(r), x.bill || '', x.billDn || '', x.no, x.plate, x.company, (x.dns || []).join(', '), x.item, x.load || '', x.dest, tripDay(x), num(x.net), pl ? pl.price : '', pl ? pl.uom : '', d.qty == null ? '' : d.qty, d.price == null ? '' : d.price, d.extra == null ? '' : d.extra, d.total == null ? '' : d.total, r.app ? Math.round(r.app * 100) / 100 : '', r.diffs.map(z => z.txt).concat(r.notes).join('; ')]; }))
      .concat(dn ? M.only.map(d => ['On DN only', '', '', '', d.plate, dn.agent, '', '', '', d.place, d.date, '', '', '', d.qty, d.price, d.extra, d.total, '', 'No weigh ticket']) : []);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(a);
    ws['!cols'] = a[0].map((h, i) => ({ wch: [12, 18, 16, 16, 11, 18, 16, 14, 16, 16, 11, 10, 9, 8, 9, 8, 8, 10, 10, 50][i] }));
    XLSX.utils.book_append_sheet(wb, ws, 'Check');
    if (dn) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['#', 'Date', 'Truck No', 'Qty (t)', 'Price', 'Extra', 'Total', 'Place', 'Read OK']].concat(dn.rows.map((d, i) => [i + 1, d.date, d.plate, d.qty, d.price, d.extra, d.total, d.place, d.ok && !d.guess ? 'Yes' : 'Check']))), 'Debit Note');
    XLSX.writeFile(wb, 'Debit_Note_Check_' + (DNC.co ? DNC.co.replace(/[^A-Za-z0-9]+/g, '_') + '_' : '') + DNC.from + '_' + DNC.to + '.xlsx');
  }

  // ---------------------------------------------------------------- one ticket
  async function renderTicket(key) {
    screen = () => renderTicket(key);
    document.body.classList.remove('wide');
    let x = ticketBy(key) || (LIST.rows || []).find(r => r.cid === key || r.no === key);
    if (!x && !DEMO) {
      $('#view').innerHTML = '<div class="spinner"></div>';
      try {
        const m = String(key).match(/-(\d{2})(\d{2})(\d{2})-/);
        const d = m ? '20' + m[1] + '-' + m[2] + '-' + m[3] : today();
        const r = await api('scList', { from: d, to: d });
        x = r.tickets.find(r2 => r2.no === key || r2.cid === key);
      } catch (e) { toast(e.message); }
      if (!/^#\/?t\//.test(location.hash)) return;   // left this ticket before the server answered
    }
    if (!x) { $('#view').innerHTML = `<div class="card empty">${t('រកមិនឃើញប័ណ្ណ', 'Ticket not found')} ${esc(key)}</div>`; return; }
    const kv = (a, b) => `<div class="kv"><span>${a}</span><b>${b || '—'}</b></div>`;
    const editing = location.hash.indexOf('?edit') > 0;
    $('#view').innerHTML = `<section class="card">
      <div class="head2"><h2 class="mono">${esc(x.no)}</h2>${x.status === 'Void' ? `<span class="badge rejected">${t('បានលុប', 'Cancelled')}</span>` : x.status === 'Open' ? `<span class="badge follow">${t('នៅលើទីតាំង', 'On site')}</span>` : `<span class="badge approved">${t('រួចរាល់', 'Done')}</span>`}</div>
      <div class="btns tbtns">
        ${x.status !== 'Open' || lastAgain(x) ? `<button type="button" class="btn ok" data-print="${esc(x.cid || x.no)}">🖨 ${t('បោះពុម្ព', 'Print')}</button><button type="button" class="btn" data-pdf="${esc(x.cid || x.no)}">📄 PDF</button>` : ''}
        ${x.type === 'Out' && getJ('sc_qinfo', {})[x.no] ? `<button type="button" class="btn" data-qlabel="${esc(x.no)}">🏷 ${t('សំបុត្រជួរ', 'Queue label')} ${esc(getJ('sc_qinfo', {})[x.no].no)}</button>` : ''}
        ${x.cid && ((canEdit() && x.status === 'Done') || canEdit24(x) || (isAdmin() && x.status === 'Open')) ? `<button type="button" class="btn" id="tEdit">✏️ ${t('កែព័ត៌មាន', 'Edit details')}</button>` : ''}
        ${isAdmin() && (x.status === 'Done' || x.status === 'Open') && x.cid ? `<button type="button" class="btn danger" id="tVoid">🗑 ${t('លុបប័ណ្ណ', 'Cancel ticket')}</button>` : ''}
        ${x.err && x.cid && LOC[x.cid] ? `<button type="button" class="btn" id="tRetry">↻ ${t('ផ្ញើម្តងទៀត', 'Send again')}</button>` : ''}
      </div>
      ${x.status !== 'Open' ? `<div class="tprev" id="tPrev"><div class="spinner"></div></div>` : `<div class="emp">
        ${kv(t('លេខឡាន', 'Truck No'), esc(x.plate))}${kv(t('ក្រុមហ៊ុនឡាន', 'Truck company'), esc(x.company))}${kv(t('អតិថិជន', 'Customer'), esc(x.customer))}
        ${kv(t('ទំនិញ', 'Item'), esc(x.item))}${kv(t('ឡើង / ទំលាក់', 'Load / Unload'), esc(typeName(typeOf(x))))}${kv('DN No', esc(dnList(x)))}
        ${kv(t('អ្នកបើកបរ', 'Driver'), esc(x.driver))}${kv(t('កន្លែងផ្ទុក', 'Loading place'), esc(x.load))}${kv(t('តង់', 'Canvas'), x.tarp === 'Yes' ? t('គ្របតង់', 'Covered') : x.tarp === 'No' ? t('មិនគ្របតង់', 'Not covered') : '')}${kv(t('ឡានទទេ (លើកទី១)', 'Empty truck (1st weigh)'), emptyTxt(x.empty1))}${kv(t('គោលដៅ', 'Destination'), esc(x.dest))}${kv(t('កំណត់ចំណាំ', 'Note'), esc(x.note))}
      </div>`}
      <div class="w3 mt"><div><small>${t('លើកទី១', '1st')} · ${dmy(x.t1)} ${hm(x.t1)}</small><b>${kg(x.w1)}</b><em class="src">${esc(x.s1 || '')}</em></div>
        <div><small>${t('លើកទី២', '2nd')} · ${dmy(x.t2)} ${hm(x.t2)}</small><b>${kg(x.w2)}</b><em class="src">${esc(x.s2 || '')}</em></div>
        ${palletKg(x) ? `<div><small>🪵 ${t('ទម្ងន់ផាឡែត', 'Pallet Kg')}</small><b>${kg(palletKg(x))}</b></div>` : ''}<div><small>${t('សុទ្ធ', 'Net')}${palletKg(x) ? ' (' + t('ទំនិញ', 'cargo') + ')' : ''}</small><b>${kg(cargoNet(x))}</b></div></div>
      ${dnCheck(x) ? (c => `<div class="alert ${c.ok ? 'ok' : 'warn'} mt">${c.ok ? '✅' : '❌'} ${t('សរុប DN', 'DN total')} <b>${kg(c.sum)} kg</b> · ${t('សុទ្ធ', 'Net')} <b>${kg(cargoNet(x))} kg</b> · ${t('ខុសគ្នា', 'Difference')} <b>${sgn(c.d)} kg</b> · ${c.ok ? t('ត្រូវគ្នា', 'Match') : t('ខុសគ្នា', 'Variance')} (±${kg(dnTol())})</div>`)(dnCheck(x)) : ''}
      ${phSrc(x, 1) || phSrc(x, 2) ? `<div class="camths mt">${camThumb(phSrc(x, 1), '📷 ' + t('លើកទី១', '1st weigh') + ' · ' + hm(x.t1), t('គ្មានរូប', 'No photo'))}${camThumb(phSrc(x, 2), '📷 ' + t('លើកទី២', '2nd weigh') + (x.t2 ? ' · ' + hm(x.t2) : ''), t('គ្មានរូប', 'No photo'))}</div>` : ''}
      ${x.again && x.again.length ? `<h3 class="mt">🔁 ${t('ថ្លឹងម្តងទៀត', 'Scale again')}</h3><div class="tbl"><table><tr><th>#</th><th>${t('ម៉ោង', 'Time')}</th><th>${t('ឡានទទេ', 'Empty Truck')}</th><th class="r">kg</th><th class="r">${t('ខុសពីមុន', 'Change')}</th><th>${t('អ្នកថ្លឹង', 'Weigher')}</th></tr>${x.again.map((c, i) => `<tr><td>${i + 1}</td><td>${dmy(c.t)} ${hm(c.t)}</td><td>${emptyTxt(c.e)}</td><td class="r mono">${kg(c.kg)}</td><td class="r mono">${sgn(Number(c.diff) || 0)}</td><td>${esc(c.by || '')}${c.src && c.src !== 'Scale' ? ' · ' + esc(c.src) : ''}</td></tr>`).join('')}</table></div>` : ''}
      ${x.missed1 === 'Yes' ? `<div class="alert ${x.appr === 'Approved' ? 'ok' : x.appr === 'Rejected' ? 'bad' : 'warn'} mt">⚠️ <b>${t('ភ្លេចថ្លឹងលើកទី១', 'Forgot 1st weigh')}</b> · ${t('ទម្ងន់លើកទី១', '1st weight')} ${x.s1 === 'Master' ? t('ពីការថ្លឹងឡានទទេចុងក្រោយ', 'from the last empty weigh') : t('ប៉ាន់ស្មាន', 'estimated')} · ${esc(apprTxt(x))}
        ${isAdmin() && x.status === 'Done' && x.appr !== 'Approved' ? ` <button type="button" class="btn ok" id="tAppr">✅ ${t('អនុម័ត', 'Approve')}</button>` : ''}${isAdmin() && x.status === 'Done' && x.appr !== 'Rejected' ? ` <button type="button" class="btn danger" id="tRej">❌ ${t('បដិសេធ', 'Reject')}</button>` : ''}</div>` : ''}
      ${x.warn ? `<div class="alert warn">⚠️ ${esc(warnTxt(x.warn))}</div>` : ''}
      ${x.err ? `<div class="alert bad">❗ ${esc(x.err)}</div>` : ''}
      <div class="hint">${t('អ្នកថ្លឹង', 'Weigher')}: ${esc(x.op || '')}${x.pdf ? ` · <a href="${esc(x.pdf)}" target="_blank" rel="noopener">PDF Drive</a>` : ''}</div>
      <div id="tMore"></div></section>`;
    bindDone();
    if ($('#tPrev')) ticketPreview(x, $('#tPrev'));
    if ($('#tRetry')) $('#tRetry').onclick = () => { putTicket(LOC[x.cid]); renderTicket(key); };
    if ($('#tAppr')) $('#tAppr').onclick = () => decide(x, 'ok');
    if ($('#tRej')) $('#tRej').onclick = () => decide(x, 'no');
    if ($('#tVoid')) $('#tVoid').onclick = () => {
      $('#tMore').innerHTML = `<div class="alert bad"><b>${t('លុបប័ណ្ណនេះ?', 'Cancel this ticket?')}</b><input class="in mt" id="vWhy" placeholder="${t('មូលហេតុ (ចាំបាច់)', 'Reason (required)')}"><div class="btns mt"><button type="button" class="btn danger" id="vGo">${t('លុប', 'Cancel ticket')}</button></div></div>`;
      $('#vGo').onclick = () => { const why = $('#vWhy').value.trim(); if (!why) { $('#vWhy').classList.add('need'); return; } putTicket(Object.assign({}, x, { status: 'Void', reason: why })); toast(t('បានលុប', 'Cancelled')); renderTicket(key); };
    };
    if ($('#tEdit')) $('#tEdit').onclick = () => editTicket(x, key);
    if (editing && $('#tEdit')) editTicket(x, key);
    if (location.hash.indexOf('?void') > 0 && $('#tVoid')) { $('#tVoid').click(); setTimeout(() => $('#vWhy') && $('#vWhy').focus(), 0); }
  }
  function editTicket(x, key) {
    const f = (id, label, v) => `<div class="field"><label class="f">${label}</label><div><input class="in" id="${id}" autocomplete="off" value="${esc(v || '')}"></div></div>`;
    $('#tMore').innerHTML = `<div class="card soft mt"><div class="fgrid">
      ${(x.status === 'Open' && isAdmin()) || x.status === 'Done' ? f('ePlate', t('លេខឡាន', 'Truck No'), x.plate) : ''}${f('eCompany', t('ក្រុមហ៊ុនឡាន', 'Truck company'), x.company)}${f('eCustomer', t('អតិថិជន', 'Customer'), x.customer)}${f('eItem', t('ទំនិញ', 'Item'), x.item)}
      ${canEdit() || isAdmin() ? f('eDn', 'DN No (, )', (x.dns || []).join(', ')) : `<div class="field"><label class="f">DN No 🔒</label><div><input class="in locked" id="eDn" readonly value="${esc((x.dns || []).join(', '))}"></div></div>`}${f('eDriver', t('អ្នកបើកបរ', 'Driver'), x.driver)}${f('eLoad', t('កន្លែងផ្ទុក', 'Loading place'), x.load || '')}${f('eDest', t('គោលដៅ', 'Destination'), x.dest)}
      ${isAdmin() || canEdit() ? `<div class="field"><label class="f">${t('ប្រភេទប័ណ្ណ', 'Ticket type')}</label><div><select class="in" id="eType"><option value="Out"${x.type === 'Out' ? ' selected' : ''}>${t('ដឹកទំនិញចេញ (Load)', 'Load (goods out)')}</option><option value="In"${x.type === 'In' ? ' selected' : ''}>${t('ទំនិញចូល (Unload)', 'Unload (goods in)')}</option>${x.type === 'Scrap' ? `<option value="Scrap" selected>Scrap</option>` : ''}</select></div></div>` : ''}
      ${f('eNote', t('កំណត់ចំណាំ', 'Note'), x.note)}${f('eWhy', t('មូលហេតុនៃការកែ', 'Reason for the change'), '')}</div>
      <div class="hint">${t('ទម្ងន់មិនអាចកែបានទេ។ ការកែទាំងអស់ត្រូវកត់ត្រាក្នុង Scale Log។', 'Weights cannot be changed here. Every change is written to the Scale Log.')}</div>
      <div class="btns mt"><button type="button" class="btn ok" id="eSave">💾 ${t('រក្សាទុក', 'Save')}</button></div></div>`;
    picker($('#eCustomer'), { list: () => ((B && B.customers) || []).map(c => ({ v: c[1], sub: c[0] })), addNew: true, onPick: () => {} });
    picker($('#eItem'), { list: () => ((B && B.items) || []).map(i => ({ v: i[0] })), addNew: true, onPick: () => {} });
    picker($('#eDest'), { list: () => destList().map(v => ({ v })), addNew: true, onPick: () => {} });
    picker($('#eLoad'), { list: places, addNew: true, onPick: () => {} });
    $('#eSave').onclick = () => {
      const v = id => $(id).value.trim();
      const nx = Object.assign({}, x, $('#ePlate') && v('#ePlate') ? { plate: fixPlate(v('#ePlate')) } : {}, { company: v('#eCompany'), customer: v('#eCustomer'), item: v('#eItem'), dns: khNum(v('#eDn')).split(/[\s,;]+/).filter(Boolean), driver: v('#eDriver'), dest: v('#eDest'), load: v('#eLoad'), note: v('#eNote'), reason: v('#eWhy') }, $('#eType') ? { type: $('#eType').value } : {});
      putTicket(nx);
      // Changed to Unload on a truck still waiting: tell Inbound now, as the 1st weigh would have (Kim, 7 Dec 2026)
      if (nx.type !== x.type && nx.status === 'Open') sendArrive({ no: nx.no, type: nx.type, plate: nx.plate, company: nx.company, vessel: '', pos: [], kg: nx.w1, time: new Date().toTimeString().slice(0, 5) });
      toast(t('បានរក្សាទុក', 'Saved'));
      renderTicket(key);
    };
  }

  // ---------------------------------------------------------------- A4 ticket: picture -> Print or PDF
  let LOGO = null;
  const logo = () => LOGO || (LOGO = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '../icons/isi-steel-logo.png'; }));
  const ticketUrl = x => location.origin + location.pathname.replace(/[^/]*$/, '') + '#/t/' + encodeURIComponent(x.no);

  /** The ticket as it will print (Word template, else the built-in ticket), shown on the ticket page (Kim). */
  async function ticketPreview(x, el) {
    try {
      if (tplOn()) {
        try {
          const box = await tplRender(x);
          const hold = await tplMount(box);
          if (!el.isConnected) { hold.remove(); return; }
          el.innerHTML = ''; el.appendChild(box); hold.remove();
          const page = box.querySelector('section.docx') || box;
          // a page wider than the screen is shown smaller (phones); the print itself is not changed
          const pw = page.offsetWidth || 794;
          const fit = () => { const room = el.clientWidth - 24; box.style.zoom = pw > room && room > 0 ? (room / pw).toFixed(3) : ''; };
          fit(); requestAnimationFrame(fit);
          if (window.ResizeObserver) new ResizeObserver(fit).observe(el);
          return;
        } catch (e) { /* template not available: built-in ticket below */ }
      }
      const c = await drawTicket(x);
      if (!el.isConnected) return;
      el.innerHTML = '';
      const img = new Image(); img.src = c.toDataURL('image/png'); img.alt = x.no; img.className = 'tprevimg';
      el.appendChild(img);
    } catch (e) { el.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
  }
  async function drawTicket(x) {
    const W = 1240, H = 1754, M = 90;              // A4 at 150 dpi
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    try { await document.fonts.ready; } catch (e) { /* old browser */ }
    const KH = '"Noto Sans Khmer", "Khmer OS", sans-serif';
    const font = (px, w) => { g.font = (w || 400) + ' ' + px + 'px ' + KH; };
    const NAVY = '#011e41', BLUE = '#0b4ea2', GREY = '#555';
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const lg = await logo();
    if (lg) { const h = 92, w = lg.width * h / lg.height; g.drawImage(lg, M, M - 10, w, h); }
    g.textAlign = 'right'; g.fillStyle = NAVY;
    font(46, 700); g.fillText('WEIGHING TICKET', W - M, M + 26);
    font(30, 600); g.fillStyle = BLUE; g.fillText('សំបុត្រថ្លឹងទម្ងន់', W - M, M + 70);
    g.textAlign = 'left';
    g.fillStyle = BLUE; g.fillRect(M, M + 102, W - 2 * M, 5);
    font(26, 400); g.fillStyle = GREY; g.fillText(S().SCALE_COMPANY || 'ISI STEEL', M, M + 145);
    g.textAlign = 'right'; g.fillText('Printed ' + dmy(iso(new Date())) + ' ' + hm(iso(new Date())), W - M, M + 145); g.textAlign = 'left';

    // ticket number, date, and a QR code that opens this ticket in the app (to check it is real)
    let y = M + 210;
    font(26, 400); g.fillStyle = GREY; g.fillText('Ticket No / លេខប័ណ្ណ', M, y);
    font(52, 700); g.fillStyle = NAVY; g.fillText(x.no, M, y + 60);
    font(26, 400); g.fillStyle = GREY; g.fillText('Date / កាលបរិច្ឆេទ', M + 560, y);
    font(44, 700); g.fillStyle = NAVY; g.fillText(dmy(x.t2 || x.t1), M + 560, y + 56);
    const QS = 150;
    if (window.qrcode) {
      try {
        const qr = qrcode(0, 'M'); qr.addData(ticketUrl(x)); qr.make();
        const n = qr.getModuleCount(), cell = QS / n, qx = W - M - QS, qy = y - 30;
        g.fillStyle = '#000';
        for (let r = 0; r < n; r++) for (let cc = 0; cc < n; cc++) if (qr.isDark(r, cc)) g.fillRect(qx + cc * cell, qy + r * cell, Math.ceil(cell), Math.ceil(cell));
      } catch (e) { /* too long */ }
    }
    y += 150;

    // details, two per line
    const wrap = (text, maxW) => { const out = []; let line = ''; String(text || '').split(/(\s+|,\s*)/).forEach(w => { if (g.measureText(line + w).width > maxW && line) { out.push(line.trim()); line = w.replace(/^\s+/, ''); } else line += w; }); if (line.trim()) out.push(line.trim()); return out.length ? out : ['—']; };
    const half = (W - 2 * M) / 2, LW = 175;
    const cellAt = (cx, label, kh, value, width) => {
      font(22, 400); g.fillStyle = GREY; g.fillText(label, cx, y + 30); font(21, 400); g.fillText(kh, cx, y + 58);
      font(30, 700); g.fillStyle = NAVY;
      if (wrap(value, width - LW - 20).length > 1) font(25, 700);
      const ls = wrap(value, width - LW - 20).slice(0, 2);
      ls.forEach((l, i) => g.fillText(l, cx + LW, y + (ls.length > 1 ? 32 : 44) + i * 32));
    };
    // Customer, In / Out and Driver are no longer typed on the scale (Kim, 6 Nov 2026); older tickets still show them
    const cells = [['Truck No', 'លេខឡាន', x.plate], ['Truck company', 'ក្រុមហ៊ុនឡាន', x.company], ['Item', 'ទំនិញ', x.item], ['Destination', 'គោលដៅ', x.dest]]
      .concat(x.customer ? [['Customer', 'អតិថិជន', x.customer]] : [], x.driver ? [['Driver', 'អ្នកបើកបរ', x.driver]] : [], [['Note', 'កំណត់ចំណាំ', x.note]]);
    const pairs = [];
    for (let i = 0; i < cells.length; i += 2) pairs.push([cells[i], cells[i + 1] || null]);
    g.strokeStyle = '#d0d7e2'; g.lineWidth = 2;
    const rule = () => { g.strokeStyle = '#d0d7e2'; g.beginPath(); g.moveTo(M, y); g.lineTo(W - M, y); g.stroke(); };
    rule();
    pairs.forEach(pr => { cellAt(M, pr[0][0], pr[0][1], pr[0][2], half); if (pr[1]) cellAt(M + half + 20, pr[1][0], pr[1][1], pr[1][2], half - 20); y += 80; rule(); });
    font(24, 400); g.fillStyle = GREY; g.fillText('DN No', M, y + 30); font(21, 400); g.fillText('លេខ DN (' + (x.dns || []).length + ')', M, y + 58);
    font(30, 700); g.fillStyle = NAVY;
    const dl = wrap(dnList(x), W - 2 * M - LW).slice(0, 3);
    dl.forEach((l, i) => g.fillText(l, M + LW, y + 44 + i * 38));
    let dh = Math.max(80, 26 + dl.length * 38);
    const dc = dnCheck(x);   // DN kg vs scale net (Kim, 10 Nov 2026)
    if (dc) { font(24, 700); g.fillStyle = dc.ok ? '#15803d' : '#b91c1c'; g.fillText((dc.ok ? '✓ MATCH' : '✗ VARIANCE') + '   DN total ' + kg(dc.sum) + ' kg  ·  Net ' + kg(x.net) + ' kg  ·  Diff ' + sgn(dc.d) + ' kg (±' + dnTol() + ')', M + LW, y + dh + 2); dh += 36; }
    y += dh; rule();
    y += 50;

    // weights
    const colX = [M, M + 470, W - M];
    font(24, 600); g.fillStyle = GREY;
    g.fillText('Date / Time', colX[1], y); g.textAlign = 'right'; g.fillText('Weight (kg)', colX[2], y); g.textAlign = 'left';
    y += 14; g.fillStyle = NAVY; g.fillRect(M, y, W - 2 * M, 3); y += 6;
    const wRow = (a, b, time, v, src) => {
      font(30, 600); g.fillStyle = NAVY; g.fillText(a, colX[0], y + 40); font(22, 400); g.fillStyle = GREY; g.fillText(b, colX[0], y + 68);
      font(28, 400); g.fillStyle = NAVY; g.fillText(time, colX[1], y + 46);
      g.textAlign = 'right'; font(38, 700); g.fillText(kg(v), colX[2], y + 48);
      if (src && src !== 'Scale') { font(20, 700); g.fillStyle = '#b3261e'; g.fillText(src === 'Manual' ? 'TYPED BY HAND' : 'TEST (simulator)', colX[2], y + 72); }
      g.textAlign = 'left'; y += 82; rule();
    };
    wRow('1st weigh', 'ថ្លឹងលើកទី១', dmy(x.t1) + ' ' + hm(x.t1), x.w1, x.s1);
    wRow('2nd weigh', 'ថ្លឹងលើកទី២', dmy(x.t2) + ' ' + hm(x.t2), x.w2, x.s2);
    wRow('Gross', 'ទម្ងន់សរុប', '', x.gross);
    wRow('Tare', 'ទម្ងន់ឡានទទេ', '', x.tare);
    g.fillStyle = '#e8eef8'; g.fillRect(M, y + 12, W - 2 * M, 104);
    g.fillStyle = BLUE; g.fillRect(M, y + 12, 10, 104);
    font(38, 700); g.fillStyle = NAVY; g.fillText('NET', M + 36, y + 62); font(24, 600); g.fillText('ទម្ងន់សុទ្ធ', M + 36, y + 98);
    g.textAlign = 'right'; font(62, 700); g.fillText(kg(x.net) + ' kg', W - M - 24, y + 88); g.textAlign = 'left';
    y += 150;
    if (x.warn) { font(22, 600); g.fillStyle = '#8a5a00'; wrap('ការព្រមាន: ' + CORE.warnKm(x.warn), W - 2 * M).slice(0, 3).forEach(l => { g.fillText(l, M, y); y += 30; }); }

    // webcam photos of the truck (Kim, 10 Nov 2026), small, side by side, when this PC has them and they fit
    let sgap = 110;
    const phs = [[phLocal(x, 1), '1st weigh'], [phLocal(x, 2), '2nd weigh']].filter(a => a[0]);
    if (phs.length && y - 20 + 130 + 45 + 40 <= H - M - 60) {
      const ph = 130, pw = Math.round(ph * 16 / 9), py = y - 20;
      for (let i = 0; i < phs.length; i++) {
        const im = await new Promise(res => { const m = new Image(); m.onload = () => res(m); m.onerror = () => res(null); m.src = phs[i][0]; });
        if (!im) continue;
        const px = M + i * (pw + 24), r = Math.max(pw / im.width, ph / im.height), sw0 = pw / r, sh0 = ph / r;
        g.drawImage(im, (im.width - sw0) / 2, (im.height - sh0) / 2, sw0, sh0, px, py, pw, ph);
        g.strokeStyle = '#d0d7e2'; g.strokeRect(px, py, pw, ph);
        font(18, 600); g.fillStyle = 'rgba(1,30,65,.8)'; g.fillRect(px, py, 112, 26); g.fillStyle = '#fff'; g.fillText(phs[i][1], px + 8, py + 19);
      }
      y = py + ph; sgap = 45;
    }

    // signatures
    const names = String(S().SCALE_SIGN || 'Weigher, Driver, Security').split(',').map(s => s.trim()).filter(Boolean).slice(0, 4);
    const sy = Math.max(y + sgap, H - M - 150), sw = (W - 2 * M - (names.length - 1) * 50) / names.length;
    names.forEach((n, i) => {
      const sx = M + i * (sw + 50);
      g.strokeStyle = '#777'; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + sw, sy); g.stroke();
      font(26, 600); g.fillStyle = GREY; g.textAlign = 'center'; g.fillText(n, sx + sw / 2, sy + 38); g.textAlign = 'left';
    });
    // footer
    font(22, 400); g.fillStyle = '#777';
    g.fillText('Weighed by ' + (x.op || '') + ' · weight read from the scale indicator (Keli XK3118K8)', M, H - M - 40);
    g.fillText('SteelApp · Truck Scale · ' + ticketUrl(x).replace(/^https?:\/\//, ''), M, H - M - 8);
    if (x.agn) { font(26, 700); g.fillStyle = '#6b3fa0'; g.fillText('SCALE AGAIN #' + x.agn + ' · truck still on site, not the final ticket', M, sy - 40); }
    if (x.status === 'Void' || [x.s1, x.s2].indexOf('Simulator') >= 0) {
      g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 6); font(150, 700); g.fillStyle = 'rgba(179,38,30,.22)'; g.textAlign = 'center';
      g.fillText(x.status === 'Void' ? 'CANCELLED' : 'TEST', 0, 0); g.restore();
    }
    return c;
  }
  async function makePdf(x) {
    const c = await drawTicket(x);
    const data = c.toDataURL('image/jpeg', 0.85);
    const bin = atob(data.split(',')[1]);
    const jpg = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) jpg[i] = bin.charCodeAt(i);
    const pdf = CORE.jpegPdf(jpg, c.width, c.height, paper());
    let s = '';
    for (let i = 0; i < pdf.length; i += 0x8000) s += String.fromCharCode.apply(null, pdf.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // Ticket from Kim's Word template (Settings › Warnings & ticket). The Word file is drawn here on the scale PC, so the
  // template keeps its own fonts (e.g. MiSans Khmer, which Google can't print) and layout. The file is kept on this PC,
  // so it works offline too. With no template, or on any error, the built-in ticket above is used.
  // Paper of this PC's printer: A4 (default) or A5. On A5 the A5 template is used, or the A4 one shrunk to A5.
  const paper = () => (get('sc_paper') === 'A5' ? 'A5' : 'A4');
  const tplOn = () => !DEMO && !!String(S().SCALE_TEMPLATE_LINK || '').trim();
  // The Word files are kept in the browser's Cache Storage (a template with its fonts is a few MB, too big for localStorage).
  set('sc_tpl', null);                           // old place
  const TPL = {}, tplAsked = {};                 // size -> { stamp, name, b64 }
  const tplKey = size => 'sc-tpl-' + size;
  async function tplCache(size, v) {
    try {
      const c = await caches.open('sc-tpl');
      if (v === undefined) { const r = await c.match(tplKey(size)); return r ? await r.json() : null; }
      if (v) await c.put(tplKey(size), new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } }));
      else await c.delete(tplKey(size));
    } catch (e) { /* no Cache Storage: kept in memory only */ }
    return v;
  }
  async function tplLoad(force, size) {
    if (!tplOn()) return null;
    size = size || paper();
    if (TPL[size] === undefined) TPL[size] = await tplCache(size);
    const T = TPL[size];
    if (!force && T && Date.now() - (tplAsked[size] || 0) < 10 * 60000) return T;
    tplAsked[size] = Date.now();
    try {
      const r = await api('scTemplate', { size: size, stamp: force ? '' : (T && T.stamp) || '' });
      if (r.none) { TPL[size] = null; tplCache(size, null); }
      else if (!r.same && r.b64) { TPL[size] = { stamp: r.stamp, name: r.name || '', b64: r.b64 }; tplCache(size, TPL[size]); }
    } catch (e) { if (!T || force) throw e; }    // offline: the copy on this PC
    return TPL[size];
  }
  const A5_PARTS = /^word\/(document|header\d*|footer\d*|styles|footnotes|endnotes)\.xml$/;
  /** Shrinks a Word file (JSZip) from A4 to A5 in place. */
  async function zipToA5(zip) {
    for (const n of Object.keys(zip.files)) if (A5_PARTS.test(n)) zip.file(n, CORE.toA5(await zip.file(n).async('string')));
  }
  /** Settings: downloads an A5 copy of the A4 template, to change in Word and put in Drive as the A5 template. */
  async function a5Copy() {
    const T = await tplLoad(true, 'A4');
    if (!T) throw new Error(t('មិនទាន់មានគំរូ', 'No template yet'));
    await loadJs('../vendor/jszip.min.js');
    const zip = await JSZip.loadAsync(T.b64, { base64: true });
    if (/^A4/.test(CORE.paperOf(await zip.file('word/document.xml').async('string')))) await zipToA5(zip);
    const u = URL.createObjectURL(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    const a = document.createElement('a');
    a.href = u; a.download = String(T.name || 'scale-ticket-template').replace(/\.docx?$/i, '') + ' A5.docx';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
  }
  const libs = {};
  const loadJs = src => libs[src] || (libs[src] = new Promise((res, rej) => {
    const el = document.createElement('script'); el.src = src; el.onload = res;
    el.onerror = () => { delete libs[src]; rej(new Error('Could not load ' + src)); };
    document.head.appendChild(el);
  }));
  function qrPng(x) { return qrOf(ticketUrl(x)); }
  /** Driver link of a ticket, saved when the truck was opened for its 2nd weigh. */
  const drvUrl = x => (x && getJ('sc_drv', {})[x.cid]) || '';
  const whitePng = () => { const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 8, 8); return c.toDataURL('image/png'); };
  function qrOf(text) {
    try {
      const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
      const n = qr.getModuleCount(), cell = 8, q = 4, c = document.createElement('canvas');
      c.width = c.height = (n + 2 * q) * cell;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect((k + q) * cell, (r + q) * cell, cell, cell);
      return c.toDataURL('image/png');
    } catch (e) { return ''; }
  }
  /** Code 128 (set B) barcode of a short text, e.g. the plate 3B-5956, as a PNG with the text under it. */
  const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
  function barcodePng(text) {
    try {
      const v = String(text || '').replace(/[^\x20-\x7e]/g, '').trim();
      if (!v) return '';
      const codes = [104];   // Start B
      for (const ch of v) codes.push(ch.charCodeAt(0) - 32);
      let sum = 104; for (let i = 1; i < codes.length; i++) sum += codes[i] * i;
      codes.push(sum % 103, 106);   // check digit, Stop
      const bars = codes.map(c => C128[c]).join('');
      const unit = 4, quiet = 10 * unit, h = 120;   // bars only, no plate text under them (Kim, 13 Nov 2026)
      const w = [...bars].reduce((a, d) => a + +d, 0) * unit + 2 * quiet;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
      let x = quiet;
      [...bars].forEach((d, i) => { const bw = +d * unit; if (i % 2 === 0) g.fillRect(x, 0, bw, h); x += bw; });
      return c.toDataURL('image/png');
    } catch (e) { return ''; }
  }
  /** The words for each {{tag}} in the Word file. */
  function tplVals(x) {
    const when = v => (v ? dmy(v) + ' ' + hm(v) : '');
    const src = v => (v === 'Manual' ? 'TYPED BY HAND' : v === 'Simulator' ? 'TEST (simulator)' : '');
    const dns = x.dns || [];
    return {
      TicketNo: x.no || '', Date: dmy(x.t2 || x.t1), TruckNo: x.plate || '', Company: x.company || '', Item: x.item || '', Destination: x.dest || '', Tarp: x.tarp === 'Yes' ? 'គ្របតង់' : x.tarp === 'No' ? 'មិនគ្របតង់' : '', EmptyTruck: x.empty1 === 'Yes' ? 'ឡានទទេ' : x.empty1 === 'Pallet' ? 'ឡានទទេ+ផាឡែត' : '',
      DN: dnList(x), DNCount: String(dns.length), DNTotal: dnSum(x) == null ? '' : kg(dnSum(x)), DNVariance: dnCheck(x) ? sgn(dnCheck(x).d) : '', DNCheck: dnCheck(x) ? (dnCheck(x).ok ? 'MATCH' : 'VARIANCE') : '', Note: x.note || '', Customer: x.customer || '', Driver: x.driver || '', Type: TYPE[typeOf(x)] ? TYPE[typeOf(x)][0] : '',
      Weight1: kg(x.w1), Time1: when(x.t1), Source1: src(x.s1), Weight2: kg(x.w2), Time2: when(x.t2), Source2: src(x.s2),
      Gross: kg(x.gross), Tare: kg(x.tare), Net: kg(cargoNet(x)), PalletKg: kg(palletKg(x)), NetAll: kg(x.net), Warning: x.warn ? 'ការព្រមាន: ' + CORE.warnKm(x.warn) : '', Operator: x.op || '',   // Khmer on the ticket (Kim, 12 Nov 2026)
      Status: x.status === 'Void' ? 'CANCELLED' : x.agn ? 'SCALE AGAIN #' + x.agn + ' · NOT FINISHED' : x.status === 'Open' ? 'NOT FINISHED' : '',
      // {{Again}}: each Scale again with its Empty truck answer (Kim, 18 Nov 2026)
      Again: (x.again || []).map(c => kg(c.kg) + ' kg' + (c.e === 'Yes' ? ' (ទទេ)' : c.e === 'Pallet' ? ' (ទទេ+ផាឡែត)' : c.e === 'No' ? ' (មានទំនិញ)' : '')).join(' · '),
      Printed: dmy(iso(new Date())) + ' ' + hm(iso(new Date())), CompanyName: S().SCALE_COMPANY || 'ISI STEEL',
    };
  }
  /** Fills the Word file for this ticket and draws it into a new box (not yet on the page). */
  async function tplRender(x) {
    const T = await tplLoad();
    if (!T) throw new Error(t('មិនទាន់មានគំរូ', 'No template yet'));
    await loadJs('../vendor/jszip.min.js');
    await loadJs('../vendor/docx-preview.min.js');
    const zip = await JSZip.loadAsync(T.b64, { base64: true });
    let pp = CORE.paperOf(await zip.file('word/document.xml').async('string'));
    if (paper() === 'A5' && /^A4/.test(pp)) { await zipToA5(zip); pp = pp.replace('A4', 'A5'); }
    const vals = tplVals(x);
    const W = '(?:<[^>]*>)*';
    const re = new RegExp('\\{' + W + '\\{((?:' + W + '[A-Za-z0-9_])+)' + W + '\\}' + W + '\\}', 'g');
    const xml = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const picT = {};   // alt text -> picture file in the .docx (QR, PHOTO1, PHOTO2, BARCODE)
    const parts = {};  // part name -> its xml, after the {{ }} values are filled in
    for (const n of Object.keys(zip.files)) {
      if (!/^word\/(document|header\d*|footer\d*)\.xml$/.test(n)) continue;
      let d = await zip.file(n).async('string');
      d = d.replace(re, (all, k) => { k = k.replace(/<[^>]*>/g, ''); return Object.prototype.hasOwnProperty.call(vals, k) ? xml(vals[k]) : all; });
      zip.file(n, d);
      parts[n] = d;
    }
    // Marked pictures may sit in the page body, a header or a footer (Kim's QR is in the footer), each part with its
    // own links. A picture copied in Word shares one image file with the first one, so filling the barcode also
    // changed the QR (Kim, 13 Nov 2026): every marked picture after the first on the same file gets its own copy.
    const found = [], relsOf = {};
    for (const n of Object.keys(parts)) {
      const rp = n.replace(/^word\//, 'word/_rels/') + '.rels', rf = zip.file(rp);
      relsOf[n] = rf ? await rf.async('string') : '';
      for (const key of ['QR', 'PHOTO1', 'PHOTO2', 'BARCODE', 'DRIVERQR']) {
        if (found.some(f => f.key === key)) continue;
        const at = parts[n].search(new RegExp('<wp:docPr\\b[^>]*(?:descr|title|name)="' + key + '"', 'i'));
        const emb = at >= 0 ? parts[n].slice(at).match(/r:embed="([^"]+)"/) : null;
        const rel = emb && relsOf[n].match(new RegExp('<Relationship[^>]*Id="' + emb[1] + '"[^>]*>'));
        const tg = rel && rel[0].match(/Target="([^"]+)"/);
        if (tg) found.push({ n, key, at, rid: emb[1], tg: tg[1], file: 'word/' + tg[1].replace(/^\.?\//, '').replace(/^word\//, '') });
      }
    }
    const used = {}, changed = {};
    found.forEach(f => {
      if (!used[f.file]) { used[f.file] = 1; return; }
      const file = zip.file(f.file);
      if (!file) return;
      const ext = (f.tg.match(/\.[a-z0-9]+$/i) || ['.png'])[0], nt = 'media/sc_' + f.key.toLowerCase() + ext, nid = 'rIdSc' + f.key;
      zip.file('word/' + nt, file.async('uint8array'));
      relsOf[f.n] = relsOf[f.n].replace('</Relationships>', `<Relationship Id="${nid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${nt}"/></Relationships>`);
      const old = 'r:embed="' + f.rid + '"', i = parts[f.n].indexOf(old, f.at);
      if (i >= 0) parts[f.n] = parts[f.n].slice(0, i) + 'r:embed="' + nid + '"' + parts[f.n].slice(i + old.length);
      f.file = 'word/' + nt; changed[f.n] = 1;
    });
    Object.keys(changed).forEach(n => { zip.file(n, parts[n]); zip.file(n.replace(/^word\//, 'word/_rels/') + '.rels', relsOf[n]); });
    found.forEach(f => { picT[f.key] = f.file; });
    const qrTarget = picT.QR || '';
    const qr = qrPng(x);
    if (qrTarget && qr && zip.file(qrTarget)) zip.file(qrTarget, qr.split(',')[1], { base64: true });
    if (picT.DRIVERQR && zip.file(picT.DRIVERQR)) {   // blank when the truck has no Delivery trip
      const du = drvUrl(x), dq = (du && qrOf(du)) || whitePng();
      zip.file(picT.DRIVERQR, dq.split(',')[1], { base64: true });
    }
    const bc = picT.BARCODE && barcodePng(x.plate);
    if (bc && zip.file(picT.BARCODE)) zip.file(picT.BARCODE, bc.split(',')[1], { base64: true });
    [1, 2].forEach(k => { const ph = phLocal(x, k), tg = picT['PHOTO' + k]; if (ph && tg && zip.file(tg)) zip.file(tg, ph.split(',')[1], { base64: true }); });
    const box = document.createElement('div');
    box.className = 'tplbox';
    box.dataset.paper = pp;
    await docx.renderAsync(await zip.generateAsync({ type: 'blob' }), box, null,
      { inWrapper: false, breakPages: true, renderHeaders: true, renderFooters: true, experimental: true, ignoreLastRenderedPageBreak: true, useBase64URL: true });
    // A Word table row's "alignment" moves the row, not its text; docx-preview centres the text instead, so undo that.
    box.querySelectorAll('tr').forEach(r => { r.style.textAlign = ''; });
    return box;
  }
  /** PDF of the drawn Word file: the first page as a picture, like the built-in ticket. */
  /** Puts the drawn Word file on the page out of sight, waits for its fonts and pictures, and fits table text like Word. */
  async function tplMount(box) {
    const hold = document.createElement('div');
    hold.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff';
    hold.appendChild(box);
    document.body.appendChild(hold);
    try { await document.fonts.ready; } catch (e) { /* old browser */ }
    await Promise.all([...box.querySelectorAll('img')].map(im => (im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; }))));
    fitCells(box);
    return hold;
  }
  /**
   * The browser measures text a little wider than Word, so a table label that just fits on one line in Word
   * (e.g. "ក្រុមហ៊ុនឡាន / Company") can wrap here. Such text is made up to 12% smaller so it stays on one line;
   * text that really is longer than its cell still wraps, as in Word.
   */
  function fitCells(box) {
    box.querySelectorAll('td p, th p').forEach(p => {
      if (!p.textContent.trim() || p.querySelector('br')) return;
      const avail = p.clientWidth, h = p.getBoundingClientRect().height;
      if (!avail || !h) return;
      p.classList.add('fitnw');
      const rg = document.createRange(); rg.selectNodeContents(p);
      const need = rg.getBoundingClientRect().width, h1 = p.getBoundingClientRect().height;
      p.classList.remove('fitnw');
      if (!(h > h1 * 1.4 && need > avail && need <= avail * 1.12)) return;
      const k = (avail / need) * 0.98;
      const els = [p, ...p.querySelectorAll('span')];
      const sizes = els.map(e => parseFloat(getComputedStyle(e).fontSize));
      els.forEach((e, i) => { if (sizes[i]) e.style.fontSize = (sizes[i] * k).toFixed(2) + 'px'; });
    });
  }
  async function tplPdf(x) {
    await loadJs('../vendor/html2canvas.min.js');
    return tplOne(async () => {
    const box = await tplRender(x);
    const hold = await tplMount(box);
    try {
      const page = box.querySelector('section.docx') || box;
      const c = await html2canvas(page, { scale: 4, backgroundColor: '#ffffff', logging: false, useCORS: true });
      const data = c.toDataURL('image/jpeg', 0.92);
      const bin = atob(data.split(',')[1]);
      const jpg = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) jpg[i] = bin.charCodeAt(i);
      const pdf = CORE.jpegPdf(jpg, c.width, c.height, box.dataset.paper);
      let s2 = '';
      for (let i = 0; i < pdf.length; i += 0x8000) s2 += String.fromCharCode.apply(null, pdf.subarray(i, i + 0x8000));
      return btoa(s2);
    } finally { hold.remove(); }
    });
  }
  /** Template PDF when there is a template, else the built-in one. */
  async function bestPdf(x) {
    let b64 = null;
    if (tplOn()) { try { b64 = await tplPdf(x); } catch (e) { toast(t('ប្រើប័ណ្ណស្តង់ដារ (គំរូ Word មិនដំណើរការ)', 'Using the standard ticket (Word template not available)') + ': ' + e.message); } }
    if (!b64) b64 = await makePdf(x);
    return b64;
  }
  const pdfBlob = b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: 'application/pdf' }); };
  async function downloadPdf(x) {
    const b64 = await bestPdf(x);
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url; a.download = x.no + '_' + String(x.plate || '').replace(/[^A-Z0-9\-]/gi, '') + '.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  // One Word ticket drawn at a time: the print and the Drive PDF used to draw together right after the 2nd weigh,
  // and a print could come out with empty boxes (Kim, 12 Nov 2026).
  let tplLock = Promise.resolve();
  const tplOne = fn => { const p = tplLock.then(fn, fn); tplLock = p.catch(() => {}); return p; };
  async function printTicket(x) {
    if (tplOn()) {
      try {
        const { box, hold } = await tplOne(async () => { const bx = await tplRender(x); return { box: bx, hold: await tplMount(bx) }; });
        const area = $('#printArea');
        area.innerHTML = '';
        area.appendChild(box);
        hold.remove();
        pageSize(box.dataset.paper);
        document.body.classList.add('printing');
        setTimeout(() => { window.print(); }, 80);
        return;
      } catch (e) { toast(t('ប្រើប័ណ្ណស្តង់ដារ (គំរូ Word មិនដំណើរការ)', 'Using the standard ticket (Word template not available)') + ': ' + e.message); }
    }
    const c = await drawTicket(x);
    const area = $('#printArea');
    area.innerHTML = '';
    pageSize(paper());
    const img = new Image();
    img.onload = () => { document.body.classList.add('printing'); setTimeout(() => { window.print(); }, 50); };
    img.src = c.toDataURL('image/png');
    area.appendChild(img);
  }
  /** The printed page size for the next print: A4 or A5, with L for landscape (the Word file's own page). */
  function pageSize(p) {
    let st = $('#pageSize');
    if (!st) { st = document.createElement('style'); st.id = 'pageSize'; document.head.appendChild(st); }
    const sz = /^A5/.test(p) ? 'A5' : 'A4', land = /L$/.test(p);
    st.textContent = '@media print { @page { size: ' + sz + (land ? ' landscape' : '') + '; margin: 0; }' +
      (sz === 'A5' && !land ? ' body.printing #printArea img { width: 148mm; height: 210mm; }' : '') + ' }';
  }
  window.addEventListener('afterprint', () => { document.body.classList.remove('printing'); });

  // ---------------------------------------------------------------- settings (Admin)
  const SET_TABS = [['trucks', '🚚', 'ឡាន', 'Trucks'], ['customers', '🏢', 'អតិថិជន', 'Customers'], ['items', '📦', 'ទំនិញ', 'Items'], ['dests', '📍', 'គោលដៅ', 'Destinations'],
    ['scale', '🔌', 'ការភ្ជាប់ជញ្ជីង', 'Scale connection'], ['rules', '⚠️', 'ការព្រមាន & ប័ណ្ណ', 'Warnings & ticket'], ['access', '👥', 'អ្នកមើល Debit Note', 'Debit Note check access']];
  let setQ = '';
  function renderSettings(tab) {
    screen = () => renderSettings(tab);
    document.body.classList.add('wide');
    $('#view').innerHTML = `<div class="setwrap"><nav class="setnav">${SET_TABS.map(x => `<a href="#/set/${x[0]}" class="${x[0] === tab ? 'on' : ''}">${x[1]} ${t(x[2], x[3])}</a>`).join('')}</nav><section class="card setbody" id="setBody"></section></div>`;
    ({ trucks: setTrucks, customers: setCustomers, items: setItems, dests: setDests, scale: setScale, rules: setRules, access: setAccess }[tab] || setTrucks)();
  }
  function masterTable(o) {
    // o: { title, note, cols: [[label, key, align]], rows: [], tmpl: [header...], fromRow(obj) -> payload row, key, form(row) html, read() -> payload row, kind }
    const body = $('#setBody');
    const q = setQ.trim().toLowerCase();
    const rows = o.rows.filter(r => !q || o.cols.map(c => r[c[1]]).join(' ').toLowerCase().indexOf(q) >= 0);
    body.innerHTML = `<div class="head2"><h2>${o.title} <span class="cnt">${o.rows.length}</span></h2>
      <div class="btns"><button type="button" class="btn" id="mTmpl">⬇ ${t('គំរូ Excel', 'Download template')}</button><label class="btn">⬆ ${t('ផ្ទុក Excel', 'Upload Excel')}<input type="file" id="mUp" accept=".xlsx,.xls,.csv" hidden></label><button type="button" class="btn ok" id="mAdd">＋ ${t('បន្ថែម', 'Add')}</button></div></div>
      <p class="hint">${o.note}</p>
      <div id="mForm"></div>
      <input type="search" class="in" id="mQ" data-live-ok placeholder="${t('ស្វែងរក', 'Search')}" value="${esc(setQ)}">
      <div class="tbl fit mt"><table><tr>${o.cols.map(c => `<th class="${c[2] || ''}">${c[0]}</th>`).join('')}</tr>
        ${rows.slice(0, 500).map((r, i) => `<tr class="pick" data-row="${o.rows.indexOf(r)}">${o.cols.map(c => `<td class="${c[2] || ''}">${esc(c[2] === 'r' ? kg(r[c[1]]) : r[c[1]])}</td>`).join('')}</tr>`).join('')}</table></div>`;
    $('#mQ').oninput = e => { setQ = e.target.value; masterTable(o); $('#mQ').focus(); $('#mQ').setSelectionRange(setQ.length, setQ.length); };
    const openForm = r => {
      $('#mForm').innerHTML = `<div class="card soft"><div class="fgrid">${o.form(r || {})}</div><div class="btns mt"><button type="button" class="btn ok" id="mSave">💾 ${t('រក្សាទុក', 'Save')}</button><button type="button" class="btn" id="mCancel">${t('បោះបង់', 'Cancel')}</button></div></div>`;
      $('#mCancel').onclick = () => { $('#mForm').innerHTML = ''; };
      $('#mSave').onclick = async () => { const row = o.read(); if (!row) return; await saveMaster(o.kind, [row], $('#mSave')); };
      const first = $('#mForm input:not([readonly])'); if (first) first.focus();
    };
    $('#mAdd').onclick = () => openForm(null);
    $$('[data-row]').forEach(tr => { tr.onclick = () => { openForm(o.rows[+tr.dataset.row]); window.scrollTo(0, 0); }; });
    $('#mTmpl').onclick = () => {
      const ws = XLSX.utils.aoa_to_sheet([o.tmpl].concat(o.rows.map(o.toRow)));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, o.kind); XLSX.writeFile(wb, 'Scale_' + o.kind + '_template.xlsx');
    };
    $('#mUp').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false });
        const head = (aoa[0] || []).map(h => String(h).trim().toLowerCase());
        const idx = o.tmpl.map(h => head.indexOf(h.toLowerCase()));
        if (idx[0] < 0) { toast(t('ជួរទី១ត្រូវមានឈ្មោះជួរឈរ ដូចគំរូ', 'Row 1 must have the column names of the template') + ': ' + o.tmpl.join(', ')); return; }
        const rows = aoa.slice(1).map(r => o.fromRow(idx.map(i => (i >= 0 ? String(r[i] == null ? '' : r[i]).trim() : undefined)))).filter(Boolean);
        if (!rows.length) { toast(t('គ្មានជួរ', 'No rows')); return; }
        await saveMaster(o.kind, rows, null);
      } catch (err) { toast(err.message); }
      e.target.value = '';
    };
  }
  async function saveMaster(kind, rows, btn) {
    if (btn) busy(btn, true);
    try {
      let added = 0, changed = 0, r;
      for (let i = 0; i < rows.length; i += 200) {
        r = await api('scMaster', { kind, rows: rows.slice(i, i + 200) });
        added += r.added; changed += r.changed;
      }
      B.trucks = r.trucks; B.customers = r.customers; B.items = r.items; set('sc_boot', JSON.stringify(B));
      toast('✅ ' + t('បន្ថែម', 'Added') + ' ' + added + ' · ' + t('កែ', 'Changed') + ' ' + changed);
      route();
    } catch (e) { toast(e.message); if (btn) busy(btn, false); }
  }
  const inp = (id, label, v, extra) => `<div class="field"><label class="f">${label}</label><input class="in" id="${id}" autocomplete="off" value="${esc(v == null ? '' : v)}" ${extra || ''}></div>`;
  function setTrucks() {
    masterTable({
      kind: 'truck', title: '🚚 ' + t('បញ្ជីឡាន', 'Truck list'),
      note: t('បញ្ជីតែមួយ៖ ផ្ទាំង "Truck" ក្នុង Fuel Refill (មួយជួរ មួយឡាន)។ តៃកុងនៅផ្ទាំង "Driver & Truck" (CODE = ឡានធម្មតា)។ ទម្ងន់ទទេបំពេញដោយខ្លួនឯងពីការថ្លឹងលើកដំបូង។',
        'One list: the "Truck" tab of the Fuel Refill sheet, one row per plate. Drivers are in the "Driver & Truck" tab (CODE = usual truck); any driver can take any truck. An empty Actual Vehicle Weight fills itself from the truck\'s first weigh.'),
      cols: [[t('លេខឡាន', 'Plate'), 'plate'], [t('ក្រុមហ៊ុន', 'Company'), 'company'], [t('ប្រភេទ', 'Truck type'), 'type'], [t('ទម្ងន់ទទេ (kg)', 'Empty (kg)'), 'empty', 'r'], [t('អតិបរមា (kg)', 'Max gross (kg)'), 'max', 'r'], [t('អ្នកបើកបរ', 'Drivers'), 'dr']],
      rows: trucks().map(x => Object.assign({}, x, { dr: x.drivers.join(', ') })),
      tmpl: ['Plate', 'Company', 'Truck Type', 'Actual Vehicle Weight (kg)', 'Max. Gross Weight (kg)'],
      toRow: r => [r.plate, r.company, r.type, r.empty, r.max],
      fromRow: a => (a[0] ? { plate: a[0].toUpperCase(), company: a[1], type: a[2], empty: a[3], max: a[4] } : null),
      form: r => inp('tPlate', t('លេខឡាន', 'Plate') + ' <span class="req">*</span>', r.plate, r.plate ? 'readonly' : '') + inp('tCo', t('ក្រុមហ៊ុន', 'Company'), r.company) + inp('tType', t('ប្រភេទឡាន', 'Truck type'), r.type) +
        inp('tEmpty', t('ទម្ងន់ឡានទទេ (kg)', 'Empty weight (kg)'), r.empty, 'inputmode="numeric"') + inp('tMax', t('ទម្ងន់សរុបអតិបរមា (kg)', 'Max gross (kg)'), r.max, 'inputmode="numeric"'),
      read: () => { const p = $('#tPlate').value.trim().toUpperCase(); if (!p) { $('#tPlate').classList.add('need'); return null; } return { plate: p, company: $('#tCo').value.trim(), type: $('#tType').value.trim(), empty: $('#tEmpty').value.replace(/[^0-9.]/g, ''), max: $('#tMax').value.replace(/[^0-9.]/g, '') }; },
    });
  }
  function setCustomers() {
    masterTable({
      kind: 'customer', title: '🏢 ' + t('អតិថិជន', 'Customers'),
      note: t('បញ្ជីតែមួយ៖ ផ្ទាំង "Customer" ក្នុង SSK-DELIVERY-DATA (ប្រើរួមជាមួយកម្មវិធីដឹកជញ្ជូន)។', 'One list: the "Customer" tab of SSK-DELIVERY-DATA, shared with the Delivery app.'),
      cols: [['Customer ID', 'id'], [t('ឈ្មោះ', 'Customer name'), 'name']],
      rows: ((B && B.customers) || []).map(c => ({ id: c[0], name: c[1] })),
      tmpl: ['Customer ID', 'Customer Name'], toRow: r => [r.id, r.name],
      fromRow: a => (a[1] || a[0] ? { id: a[0] || '', name: a[1] || '' } : null),
      form: r => inp('cId', 'Customer ID', r.id) + inp('cName', t('ឈ្មោះ', 'Customer name') + ' <span class="req">*</span>', r.name),
      read: () => { const n = $('#cName').value.trim(); if (!n) { $('#cName').classList.add('need'); return null; } return { id: $('#cId').value.trim(), name: n }; },
    });
  }
  function setItems() {
    masterTable({
      kind: 'item', title: '📦 ' + t('ទំនិញ', 'Items'),
      note: t('ផ្ទាំង "Item List" ក្នុង SSK-WEIGHT-SCALE-DATA (មិនទាន់មានបញ្ជីទំនិញពីមុន)។ Active = No លាក់ពីបញ្ជី។', 'The "Item List" tab of SSK-WEIGHT-SCALE-DATA (there was no item list before). Active = No hides an item.'),
      cols: [[t('ទំនិញ', 'Item'), 'name'], [t('ឯកតា', 'Unit'), 'unit'], ['Active', 'active']],
      rows: ((B && B.items) || []).map(i => ({ name: i[0], unit: i[1], active: i[2] })),
      tmpl: ['Item', 'Unit', 'Active'], toRow: r => [r.name, r.unit, r.active],
      fromRow: a => (a[0] ? { name: a[0], unit: a[1] || 'kg', active: a[2] || 'Yes' } : null),
      form: r => inp('iName', t('ទំនិញ', 'Item') + ' <span class="req">*</span>', r.name, r.name ? 'readonly' : '') + inp('iUnit', t('ឯកតា', 'Unit'), r.unit || 'kg') +
        `<div class="field"><label class="f">Active</label><select class="in" id="iAct"><option${r.active !== 'No' ? ' selected' : ''}>Yes</option><option${r.active === 'No' ? ' selected' : ''}>No</option></select></div>`,
      read: () => { const n = $('#iName').value.trim(); if (!n) { $('#iName').classList.add('need'); return null; } return { name: n, unit: $('#iUnit').value.trim(), active: $('#iAct').value }; },
    });
  }
  function setDests() {
    $('#setBody').innerHTML = `<h2>📍 ${t('គោលដៅ', 'Destinations')}</h2>
      <p class="hint">${t('បញ្ជីតែមួយ៖ ជួរឈរ Destination ក្នុងផ្ទាំង "Price List" (ប្រើរួមជាមួយ Debit Note)។ កែនៅក្នុង Sheet។', 'One list: the Destination column of the "Price List" tab, shared with the Debit Note. Edit it in the sheet.')}</p>
      ${B.sheetUrl ? `<a class="btn" href="${esc(B.sheetUrl)}" target="_blank" rel="noopener">📗 ${t('បើក Sheet', 'Open the sheet')}</a>` : ''}
      <div class="chips mt">${((B && B.dests) || []).map(d => `<span class="chip">${esc(d)}</span>`).join('') || `<div class="empty">—</div>`}</div>`;
  }
  function setScale() {
    const c = conn();
    const sel = (id, label, opts, v) => `<div class="field"><label class="f">${label}</label><select class="in" id="${id}">${opts.map(o => `<option value="${o[0]}"${String(o[0]) === String(v) ? ' selected' : ''}>${o[1]}</option>`).join('')}</select></div>`;
    $('#setBody').innerHTML = `<h2>🔌 ${t('ការភ្ជាប់ជញ្ជីង (កុំព្យូទ័រនេះ)', 'Scale connection (this PC)')}</h2>
      <p class="hint">${t('Keli XK3118K8 ភ្ជាប់តាមខ្សែ USB serial។ បិទកម្មវិធីចាស់សិន ព្រោះមួយច្រកប្រើបានតែមួយកម្មវិធី។ ចុច "ភ្ជាប់" ហើយរើសច្រក (USB Serial / COM)។ កម្មវិធីនឹងចាំ ហើយភ្ជាប់ដោយខ្លួនឯងពេលក្រោយ។',
        'Keli XK3118K8 on the USB serial cable. Close the old scale program first: only one program can use the port. Press Connect and pick the port (USB Serial / COM). The app remembers it and connects by itself next time.')}</p>
      ${hasSerial() ? '' : `<div class="alert bad">${t('កម្មវិធីរុករកនេះមិនអាចភ្ជាប់ជញ្ជីងបានទេ។ ប្រើ Chrome ឬ Edge លើកុំព្យូទ័រ។', 'This browser cannot reach the scale. Use Chrome or Edge on a computer.')}</div>`}
      <div class="btns"><button type="button" class="btn ok" id="sConn">🔌 ${SER.on ? t('ភ្ជាប់ច្រកផ្សេង', 'Choose another port') : t('ភ្ជាប់ជញ្ជីង', 'Connect scale')}</button>${SER.on ? `<button type="button" class="btn" id="sOff">${t('ផ្តាច់', 'Disconnect')}</button>` : ''}</div>
      <div class="fgrid mt">
        ${sel('sBaud', 'Baud rate', [1200, 2400, 4800, 9600, 19200].map(v => [v, v]), c.baud)}
        ${sel('sBits', 'Data bits', [[8, 8], [7, 7]], c.bits)}
        ${sel('sPar', 'Parity', [['none', 'None'], ['even', 'Even'], ['odd', 'Odd']], c.parity)}
        ${sel('sStop', 'Stop bits', [[1, 1], [2, 2]], c.stop)}
        ${sel('sFmt', t('ទម្រង់ទិន្នន័យ', 'Data format'), [['auto', 'Auto'], ['keli', 'Keli continuous (=…, tF 0)'], ['stx', 'Keli STX frame (tF 1)'], ['line', 'One reading per line']], c.fmt)}
        ${sel('sMs', t('ទម្ងន់ឈប់ក្នុងរយៈ', 'Stable for'), [[1000, '1 s'], [1500, '1.5 s'], [2000, '2 s'], [3000, '3 s']], c.stableMs)}
      </div>
      <div class="btns"><button type="button" class="btn ok" id="sSave">💾 ${t('រក្សាទុក ហើយភ្ជាប់ឡើងវិញ', 'Save and reconnect')}</button></div>
      <h3 class="mt">${t('ទិន្នន័យពីជញ្ជីង (ផ្ទាល់)', 'Data from the scale (live)')}</h3>
      <div class="rawkg">${t('អានបាន', 'Read')}: <b id="rawKg">—</b></div>
      <pre class="raw" id="rawBox">—</pre>
      <p class="hint">${t('បើលេខខុស សូមប្តូរ Baud rate ឬទម្រង់ ហើយមើលម្តងទៀត។ ផ្ញើរូបប្រអប់នេះមក Claude ប្រសិនបើមិនទាន់ត្រូវ។', 'If the number is wrong, change the baud rate or format and look again. Send a screenshot of this box to Claude if it is still wrong.')}</p>
      <h3 class="mt">📷 ${t('កាមេរ៉ាស្ពានថ្លឹង (កុំព្យូទ័រនេះ)', 'Weighbridge camera (this PC)')}</h3>
      <p class="hint">${t('ដោតកាមេរ៉ា USB (webcam) ហើយធីក "បើក"។ រូបឡានបង្ហាញផ្ទាល់លើបញ្ជីឡានរង់ចាំ ហើយថតដោយខ្លួនឯងពេលថ្លឹងលើកទី១ និងទី២ (រក្សាទុកក្នុង Drive ជាមួយប័ណ្ណ)។',
        'Plug in the USB webcam and tick On. The truck shows live above the waiting list, and a photo is taken by itself at the 1st and 2nd weigh (saved in Drive with the ticket).')}</p>
      <div class="btns"><label class="chip${CAM.on ? ' on' : ''}"><input type="checkbox" id="camOn"${CAM.on ? ' checked' : ''}> ${t('បើក', 'On')}</label>
        <select class="in" id="camDev" style="max-width:340px"${CAM.on ? '' : ' disabled'}><option value="">${t('កាមេរ៉ាលំនាំដើម', 'Default camera')}</option></select></div>
      <div class="camview small mt" id="camTest"${CAM.on ? '' : ' hidden'}><div class="camerr">${esc(CAM.err || t('កំពុងបើកកាមេរ៉ា…', 'Starting the camera…'))}</div></div>
      <h3 class="mt">🧪 ${t('ម៉ាស៊ីនសាកល្បង (បណ្តុះបណ្តាល)', 'Simulator (training)')}</h3>
      <p class="hint">${t('សាកល្បងដោយគ្មានជញ្ជីង។ ប័ណ្ណមានសញ្ញា TEST។', 'Try the app without the scale. Tickets are marked TEST.')}</p>
      <div class="btns"><label class="chip${SIM.on ? ' on' : ''}"><input type="checkbox" id="simOn"${SIM.on ? ' checked' : ''}> ${t('បើក', 'On')}</label>
        <input type="range" id="simKg" min="0" max="50000" step="10" value="${SIM.target}" ${SIM.on ? '' : 'disabled'}><b id="simV">${kg(SIM.target)} kg</b></div>`;
    $('#sConn').onclick = () => serialStart(true).then(setScale);
    if ($('#sOff')) $('#sOff').onclick = () => { SER.off = true; serialStop().then(setScale); };
    $('#sSave').onclick = () => {
      set('sc_conn', JSON.stringify({ baud: +$('#sBaud').value, bits: +$('#sBits').value, parity: $('#sPar').value, stop: +$('#sStop').value, fmt: $('#sFmt').value, stableMs: +$('#sMs').value }));
      SER.st.setMs(+$('#sMs').value);
      toast(t('បានរក្សាទុក', 'Saved'));
      if (SER.on) serialStart(false).then(setScale);
    };
    $('#simOn').onchange = e => { if (e.target.checked) simStart(); else simStop(); setScale(); };
    const camTest = () => { const b = $('#camTest'); if (!b) return; if (CAM.stream && CAM.video) { b.innerHTML = ''; b.appendChild(CAM.video); CAM.video.play().catch(() => {}); } else b.innerHTML = `<div class="camerr">${esc(CAM.err || t('កំពុងបើកកាមេរ៉ា…', 'Starting the camera…'))}</div>`; };
    const camList = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
      const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      const sel = $('#camDev'); if (!sel) return;
      sel.innerHTML = `<option value="">${t('កាមេរ៉ាលំនាំដើម', 'Default camera')}</option>` + l.map((d, i) => `<option value="${esc(d.deviceId)}"${d.deviceId === CAM.dev ? ' selected' : ''}>${esc(d.label || 'Camera ' + (i + 1))}</option>`).join('');
    };
    if (CAM.on) camStart().then(() => { camTest(); camList(); });
    $('#camOn').onchange = e => { CAM.on = e.target.checked; set('sc_cam', CAM.on ? '1' : null); if (CAM.on) { CAM.err = ''; camStart().then(() => { camTest(); camList(); }); } else camStop(); $('#camDev').disabled = !CAM.on; $('#camTest').hidden = !CAM.on; e.target.parentNode.classList.toggle('on', CAM.on); camTest(); };
    $('#camDev').onchange = e => { CAM.dev = e.target.value; set('sc_cam_dev', CAM.dev || null); camStop(); camStart().then(camTest); };
    $('#simKg').oninput = e => { SIM.target = +e.target.value; $('#simV').textContent = kg(SIM.target) + ' kg'; };
    paintLcd();
  }
  /** Admin picks who sees the Debit Note check menu (Kim, 6 Nov 2026). Admins always see it. */
  function setAccess() {
    const on = String(S().SCALE_DNC_USERS || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
    const ppl = ((B && B.people) || []).slice().sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
    const extra = on.filter(e => !ppl.some(p => p.email === e));
    $('#setBody').innerHTML = `<h2>👥 ${t('អ្នកដែលមើលឃើញ "ពិនិត្យ Debit Note"', 'Who sees "Debit Note check"')}</h2>
      <p class="hint">${t('ធីកអ្នកដែលអាចមើលម៉ឺនុយនេះ (មានតម្លៃដឹកជញ្ជូន)។ Admin មើលឃើញជានិច្ច។', 'Tick the people who can see this menu (it shows transport prices). Admins always see it.')}</p>
      <input type="search" class="in" id="aQ" data-live-ok placeholder="${t('ស្វែងរក', 'Search')}">
      <div class="alist mt">${ppl.map(p => `<label class="arow" data-q="${esc((p.name + ' ' + p.email).toLowerCase())}"><input type="checkbox" value="${esc(p.email)}"${p.admin ? ' checked disabled' : on.indexOf(p.email) >= 0 ? ' checked' : ''}> <b>${esc(p.name || p.email)}</b> <small class="muted">${esc(p.email)}</small>${p.admin ? ' <span class="badge follow">Admin</span>' : ''}</label>`).join('')
        || `<div class="empty">${t('មិនទាន់មានបញ្ជីអ្នកប្រើ។ សូមដាក់ Scale.gs ថ្មី ហើយ Deploy។', 'No user list yet. Paste the new Scale.gs and deploy.')}</div>`}</div>
      ${extra.length ? `<p class="hint">${t('ផ្សេងទៀត', 'Others')}: ${esc(extra.join(', '))}</p>` : ''}
      <div class="btns mt"><button type="button" class="btn ok" id="aSave">💾 ${t('រក្សាទុក', 'Save')}</button></div>`;
    $('#aQ').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.arow').forEach(r => { r.hidden = !!q && r.dataset.q.indexOf(q) < 0; }); };
    $('#aSave').onclick = async () => {
      const b = $('#aSave'); busy(b, true);
      const list = $$('.arow input:checked:not([disabled])').map(i => i.value).concat(extra);
      try {
        const r = await api('scSettings', { SCALE_DNC_USERS: list.join(', ') });
        B.settings = r.settings; set('sc_boot', JSON.stringify(B)); toast(t('បានរក្សាទុក', 'Saved')); setAccess();
        return;
      } catch (e) { toast(e.message); }
      busy(b, false);
    };
  }
  function setRules() {
    const s = S();
    $('#setBody').innerHTML = `<h2>⚠️ ${t('ការព្រមាន & ប័ណ្ណ', 'Warnings & ticket')}</h2>
      <div class="fgrid">
        ${inp('rPct', t('ព្រមានពេលទម្ងន់ទទេខុសពីបញ្ជីឡានលើស (%)', 'Warn when the empty weight differs from the truck list by more than (%)'), s.SCALE_TARE_PCT, 'inputmode="numeric"')}
        ${inp('rMin', t('ទម្ងន់តិចជាងនេះ មិនយក (kg)', 'Ignore weights below (kg)'), s.SCALE_MIN_KG, 'inputmode="numeric"')}
        ${inp('rDnVar', t('ពិនិត្យ kg លើ DN: ខុសពីទម្ងន់សុទ្ធបាន (± kg)', 'DN kg check: allowed difference from the net (± kg)'), dnTol(), 'inputmode="numeric"')}
        ${inp('rPre', t('ផ្នែកដំបូងនៃលេខប័ណ្ណ', 'Ticket number prefix'), s.SCALE_PREFIX)}
        ${inp('rCo', t('ឈ្មោះលើប័ណ្ណ', 'Name on the ticket'), s.SCALE_COMPANY)}
        ${inp('rSign', t('ប្រអប់ហត្ថលេខា (ក្បៀស)', 'Signature boxes (comma separated)'), s.SCALE_SIGN)}
      </div>
      <p class="hint">${t('លើសទម្ងន់: ទំនិញអនុញ្ញាត = Max. Gross Weight − Inspected Vehicle Weight ក្នុងបញ្ជីឡាន។', 'Over weight: goods allowed = Max. Gross Weight − Inspected Vehicle Weight in the truck list (gross vs Max. Gross Weight when Inspected is empty).')}</p>
      <h3>📄 ${t('គំរូប័ណ្ណ Word', 'Ticket template (Word)')}</h3>
      <div class="field"><label class="f" for="rTpl">${t('Link Google Drive របស់ឯកសារ Word (ឬ Folder)', 'Google Drive link of the Word file (or its folder)')}</label>
        <input class="in" id="rTpl" autocomplete="off" placeholder="https://drive.google.com/file/d/..." value="${esc(s.SCALE_TEMPLATE_LINK || '')}"></div>
      <p class="hint">${t('ទុកទទេ = ប្រើប័ណ្ណស្តង់ដារ។ ទាញយកគំរូ កែក្នុង Word រក្សាពាក្យ {{...}} ហើយដាក់ក្នុង Drive។ រូប QR ត្រូវមាន Alt Text "QR"។ Font ក្នុង Word (ឧ. MiSans Khmer) ត្រូវភ្ជាប់ក្នុងឯកសារ (Word › Options › Save › Embed fonts) ឬដំឡើងលើកុំព្យូទ័រនេះ។',
        'Empty = the standard ticket. Download the template, change it in Word keeping the {{...}} words, then put it in Drive. The QR picture keeps the alt text "QR". The fonts used in the Word file (e.g. MiSans Khmer) must be embedded in it (Word › Options › Save › Embed fonts) or installed on this PC.')}
        <a href="scale-ticket-template.docx" download>⬇ scale-ticket-template.docx</a></p>
      <details class="hint"><summary>${t('ពាក្យ {{...}} ដែលប្រើបាន', 'Words you can use')}</summary>
        <span class="mono">{{TicketNo}} {{Date}} {{TruckNo}} {{Company}} {{Item}} {{Destination}} {{DN}} {{DNCount}} {{DNTotal}} {{DNVariance}} {{DNCheck}} {{Tarp}} {{EmptyTruck}} {{Note}} {{Weight1}} {{Time1}} {{Source1}} {{Weight2}} {{Time2}} {{Source2}} {{Gross}} {{Tare}} {{Net}} {{Warning}} {{Operator}} {{Status}} {{Printed}} {{CompanyName}} {{Customer}} {{Driver}} {{Type}} · ${t('រូបថតឡាន: រូបក្នុង Word ដែលមាន Alt Text "PHOTO1" ឬ "PHOTO2"', 'Truck photos: a picture in Word with alt text "PHOTO1" or "PHOTO2"')} · ${t('បាកូដលេខឡាន: រូបក្នុង Word ដែលមាន Alt Text "BARCODE"', 'Plate barcode: a picture in Word with alt text "BARCODE"')} · ${t('QR សម្រាប់អ្នកបើកបរ (ជំហានដឹកជញ្ជូន): រូបក្នុង Word ដែលមាន Alt Text "DRIVERQR"', 'Driver QR (delivery steps): a picture in Word with alt text "DRIVERQR"')}</span></details>
      <div class="field mt"><label class="f" for="rTpl5">${t('Link គំរូ A5 (មិនចាំបាច់)', 'Link of the A5 template (optional)')}</label>
        <input class="in" id="rTpl5" autocomplete="off" placeholder="https://drive.google.com/file/d/..." value="${esc(s.SCALE_TEMPLATE_A5_LINK || '')}"></div>
      <p class="hint">${t('ទុកទទេ = គំរូ A4 បង្រួមជា A5 ដោយខ្លួនឯង។ ចុច "ច្បាប់ចម្លង A5" ដើម្បីទាញយក កែក្នុង Word ហើយដាក់ក្នុង Drive។',
        'Empty = the A4 template shrunk to A5 by itself. Press "A5 copy" to download it, change it in Word, then put it in Drive.')}</p>
      <div class="field mt"><label class="f" for="rLoad">${t('កន្លែងផ្ទុកលំនាំដើម (កុំព្យូទ័រនេះ)', 'Default loading place (this PC)')}</label>
        <input class="in" id="rLoad" autocomplete="off" placeholder="${LOAD_DEF}" value="${esc(get('sc_load') || '')}"></div>
      <div class="field mt"><span class="f">${t('ក្រដាសរបស់ម៉ាស៊ីនបោះពុម្ព (កុំព្យូទ័រនេះ)', 'Printer paper (this PC)')}</span>
        <div class="chips" style="display:flex;gap:8px;flex-wrap:wrap"><label class="chip"><input type="radio" name="rPaper" value="A4"${paper() === 'A4' ? ' checked' : ''}> A4</label>
        <label class="chip"><input type="radio" name="rPaper" value="A5"${paper() === 'A5' ? ' checked' : ''}> A5</label></div></div>
      ${s.SCALE_TEMPLATE_LINK ? `<div class="btns mt"><button type="button" class="btn" id="rA5">📄 ${t('ទាញយកច្បាប់ចម្លង A5 (Word)', 'Download an A5 copy (Word)')}</button>
        <button type="button" class="btn" id="rTest">🧪 ${t('សាកល្បងគំរូ (PDF)', 'Test the template (PDF)')}</button></div>` : ''}
      <div class="mt"></div><label class="chip mt"><input type="checkbox" id="rMan"${manAll() ? ' checked' : ''}> ✍ ${t('អនុញ្ញាតអ្នកថ្លឹងទាំងអស់ វាយទម្ងន់ (kg) ដោយដៃ (ត្រូវមានមូលហេតុ)', 'Allow every weigher to type the weight (kg) by hand (reason required)')}</label>
      <p class="hint">${t('មិនធីក = មានតែ Admin ទេដែលអាចវាយបាន។ ទម្ងន់វាយដោយដៃ មានសញ្ញា ✍ និងកត់ត្រាមូលហេតុ។', 'Not ticked = only Admins can type a weight. Typed weights are marked ✍ and the reason is logged.')} ${t('ចុច រក្សាទុក ខាងក្រោម។', 'Press Save below.')}</p>
      <div class="mt"></div><label class="chip mt"><input type="checkbox" id="rAuto"${get('sc_autoprint') === '1' ? ' checked' : ''}> ${t('បោះពុម្ពដោយខ្លួនឯង ក្រោយថ្លឹងលើកទី២ (កុំព្យូទ័រនេះ)', 'Print by itself after the 2nd weigh (this PC)')}</label>
      <div class="mt"></div><label class="chip mt"><input type="checkbox" id="rQLabel"${get('sc_qlabel') === '1' ? ' checked' : ''}> 🏷 ${t('បោះពុម្ពសំបុត្រជួរ ក្រោយថ្លឹងលើកទី១ ឡានដឹក (កុំព្យូទ័រនេះ)', 'Print a queue label after the 1st weigh of a loading truck (this PC)')}</label>
      <div class="btns mt"><button type="button" class="btn ok" id="rSave">💾 ${t('រក្សាទុក', 'Save')}</button></div>`;
    $('#rAuto').onchange = e => set('sc_autoprint', e.target.checked ? '1' : null);
    $('#rQLabel').onchange = e => set('sc_qlabel', e.target.checked ? '1' : null);
    picker($('#rLoad'), { list: places, addNew: true, onPick: v => { set('sc_load', v || null); if (!F.cid && !F.plate) { F.load = v || ''; keepForm(); } toast(t('បានរក្សាទុក', 'Saved')); } });
    document.querySelectorAll('input[name="rPaper"]').forEach(r => { r.onchange = () => { set('sc_paper', r.value === 'A5' ? 'A5' : null); toast(t('ក្រដាស ', 'Paper ') + r.value); if (tplOn()) tplLoad().catch(() => {}); }; });
    if ($('#rA5')) $('#rA5').onclick = async () => {
      const b = $('#rA5'); busy(b, true);
      try { await a5Copy(); } catch (e) { toast(e.message); }
      busy(b, false);
    };
    $('#rSave').onclick = async () => {
      const b = $('#rSave'); busy(b, true);
      try {
        const r = await api('scSettings', { SCALE_TARE_PCT: $('#rPct').value, SCALE_MIN_KG: $('#rMin').value, SCALE_PREFIX: $('#rPre').value.replace(/[^0-9A-Za-z]/g, '') || 'WB', SCALE_COMPANY: $('#rCo').value, SCALE_SIGN: $('#rSign').value, SCALE_TEMPLATE_LINK: $('#rTpl').value.trim(), SCALE_TEMPLATE_A5_LINK: $('#rTpl5').value.trim(), SCALE_MANUAL_ALL: $('#rMan').checked ? 'Yes' : 'No', SCALE_DN_VAR_KG: $('#rDnVar').value.replace(/[^0-9]/g, '') || '120' });
        B.settings = r.settings; set('sc_boot', JSON.stringify(B)); toast(t('បានរក្សាទុក', 'Saved'));
        if (tplOn()) tplLoad(true).catch(e => toast(e.message)); else { ['A4', 'A5'].forEach(z => { TPL[z] = null; tplCache(z, null); }); }
        setRules();
        return;
      } catch (e) { toast(e.message); }
      busy(b, false);
    };
    if ($('#rTest')) $('#rTest').onclick = async () => {
      const b = $('#rTest'); busy(b, true);
      const x = tickets().filter(k => k.status === 'Done').sort((a, c) => String(c.t2).localeCompare(String(a.t2)))[0] ||
        { cid: 'test', no: 'WB-TEST-001', status: 'Done', plate: '3B-5956', company: 'ISI Steel', item: 'Steel pipe', dns: ['8000123', '8000124'], dest: 'Phnom Penh', note: 'Test', w1: 32440, t1: iso(new Date()), s1: 'Scale', w2: 11300, t2: iso(new Date()), s2: 'Scale', gross: 32440, tare: 11300, net: 21140, warn: '', op: me().name || '' };
      try {
        await tplLoad(true);
        const u = URL.createObjectURL(pdfBlob(await tplPdf(x)));
        const a = document.createElement('a'); a.href = u; a.download = 'template-test.pdf'; document.body.appendChild(a); a.click(); a.remove();
        toast('✅ ' + t('គំរូដំណើរការ', 'The template works'));
      } catch (e) { toast(e.message); }
      busy(b, false);
    };
  }

  // ---------------------------------------------------------------- start
  function showBlocked(e) {
    $('#view').innerHTML = `<div class="card done"><div class="emoji">🔒</div><h2>${e.code === 'AUTH' ? t('សូមចូលគណនីនៅទំព័រដើម', 'Please sign in on the home menu') : t('មិនទាន់មានសិទ្ធិ', 'No access yet')}</h2>
      <p>${esc(e.message)}</p><a class="btn ok" href="../">${t('ទៅទំព័រដើម', 'Go to the home menu')}</a></div>`;
  }
  if (DEMO) { $('#demo').hidden = false; $('#demo').textContent = t('DEMO · ឧទាហរណ៍ប៉ុណ្ណោះ មិនរក្សាទុកក្នុង Google Sheet ទេ', 'DEMO · sample only, nothing is saved to the Google Sheet'); }
  if (window.LANG) { LANG.button($('#langBtn')); LANG.onChange(() => { paintStatic(); route(); }); }
  paintStatic();
  const prefersDark = () => window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  const paintTheme = () => { const th = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); $('#themeBtn').textContent = th === 'dark' ? '☀️' : '🌙'; };
  $('#themeBtn').onclick = () => { const now = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); const next = now === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', next); set('fr_theme', next); paintTheme(); };
  paintTheme();
  window.ISTEEL_REFRESH = () => refresh();
  paintSync();
  if (!DEMO && !signedIn()) showBlocked({ code: 'AUTH', message: t('ការចូលគណនីត្រូវធ្វើនៅទំព័រដើម STEEL។', 'Sign in once on the STEEL home menu, then come back.') });
  else { if (B) paintTabs(); route(); refresh().then(flush).then(() => tplLoad()).catch(() => {}); }
  if (window.LIVE && !DEMO) LIVE.start({ run: () => refresh(true).then(flush), busy: () => /^#\/?set/.test(location.hash) });
  autoConnect();                                 // reconnects to the port picked last time (no prompt)
  setInterval(() => { if (SER.on || SIM.on) lcdSoon(); if ($('#site')) paintLists(); }, 30000);
  setInterval(() => { if (SER.on && Date.now() - SER.last > 3000) lcdSoon(); }, 1000);

  // ---------------------------------------------------------------- demo (no API_URL, or ?demo=1)
  async function demoApi(action, p) {
    await new Promise(r => setTimeout(r, 200));
    const db = getJ('sc_demo', null) || {
      trucks: [{ plate: '3B-5956', company: 'ISI Steel', drivers: ['02.កាំង វណ្ណា'], type: 'Crane Truck', empty: 11300, max: 25000, photo: '',
        info: { loc: 'ISI Steel KMH1', mark: 'HINO', vtype: 'Crane Truck', vtypeKh: 'ដឹកទំនិញធុនធ្ងន់', colour: 'ខៀវ', year: '2019', load: '12,750.0', len: '9.7', wid: '2.5', hei: '3.6', axles: '3.0', insp: '18-08-2026', exp: '18-08-2027', r1: 'Pipes: max 12 m long, tie every 3 m', r2: 'No load over the cab' } },
        { plate: '3C-4266', company: 'ISI Steel', drivers: ['01.ទូច អេ'], type: 'Crane truck', empty: 10400, max: 24000 },
        { plate: '3F-8691', company: '3PL #1', drivers: [], type: '10-wheel', empty: '', max: '' }],
      customers: [['6100000002', '000002-Hun Bonita'], ['6100000005', '000005-ក្រុមហ៊ុន ហ្វូស៊ីន ស្ទីល ប៊ីលឌីង ឯ.ក']],
      items: [['Steel pipe', 'kg', 'Yes'], ['Steel coil', 'kg', 'Yes'], ['Scrap', 'kg', 'Yes']],
      dests: ['KPC Branch', 'Kampong Cham', '12 PNH រាជធានីភ្នំពេញ', 'Siem Reap'], tickets: [],
      settings: { SCALE_TARE_PCT: '5', SCALE_MIN_KG: '200', SCALE_PREFIX: 'WB', SCALE_SIGN: 'Weigher, Driver, Security', SCALE_COMPANY: 'ISI STEEL', SCALE_TEMPLATE_LINK: '', SCALE_DNC_USERS: '' },
      prices: [['CHROEK KIMHENG', 'KPC Branch', 'Per t', 8.5, 't'], ['3PL #1', 'Kampong Cham', 'Per t', 9, 't']],
    };
    const keep = () => set('sc_demo', JSON.stringify(db));
    const u = { name: 'Kim (demo)', email: 'kim@demo', admin: true, reviewer: true };
    if (action === 'scBoot') return { user: Object.assign({ dnc: true }, u), prices: db.prices || [], people: [{ email: 'kim@demo', name: 'Kim (demo)', admin: true }, { email: 'dara@demo', name: 'Dara' }, { email: 'sok@demo', name: 'Sok' }], trucks: db.trucks, drivers: [['អ៊ិន សំណាង', 'EN SAMNANG', '100531'], ['កាំង វណ្ណា', 'KANG VANNA', '100037']], customers: db.customers, items: db.items, dests: db.dests, settings: db.settings, tickets: db.tickets, lastTare: {}, sheetUrl: '' };
    if (action === 'scSave') {
      const out = [];
      p.ops.forEach(op => {
        const o = Object.assign({}, op); delete o.pdf; delete o.reason; delete o.ph1img; delete o.ph2img;
        const i = db.tickets.findIndex(x => x.cid === o.cid);
        if (o.w1 !== '' && o.w2 !== '' && o.w2 != null) { o.gross = Math.max(o.w1, o.w2); o.tare = Math.min(o.w1, o.w2); o.net = o.gross - o.tare; }
        if (i >= 0) db.tickets[i] = o; else db.tickets.push(o);
        if (!db.trucks.some(x => normP(x.plate) === normP(o.plate))) db.trucks.push({ plate: o.plate, company: o.company, drivers: [], type: '', empty: o.status === 'Done' ? o.tare : '', max: '' });
        out.push({ cid: o.cid, no: o.no });
      });
      keep();
      return { saved: out };
    }
    if (action === 'scMissed') return { rows: db.tickets.filter(x => x.missed1 === 'Yes' && String(x.t1).slice(0, 10) >= p.from && String(x.t1).slice(0, 10) <= p.to).map(x => ({ t: x.t2 || x.t1, no: x.no, plate: x.plate, company: x.company || '', driver: x.driver || '', where: 'scale', appr: x.appr || 'Pending' }))
      .concat([{ t: today() + 'T09:20:00', plate: '3A-2669', company: 'SRONG SAL', driver: '', where: 'wh', wh: 'PNP1', by: 'Dara' }]) };
    if (action === 'scApprove') { const x = db.tickets.find(y => y.no === p.no); if (x) { x.appr = p.a === 'ok' ? 'Approved' : 'Rejected'; x.apprBy = 'Kim (demo)'; keep(); } return { no: p.no, appr: p.a === 'ok' ? 'Approved' : 'Rejected', by: 'Kim (demo)' }; }
    if (action === 'scList') return { tickets: db.tickets.filter(x => String(x.t1).slice(0, 10) >= p.from && String(x.t1).slice(0, 10) <= p.to) };
    if (action === 'scMaster') {
      let added = 0, changed = 0;
      p.rows.forEach(r => {
        if (p.kind === 'truck') { const x = db.trucks.find(y => normP(y.plate) === normP(r.plate)); if (x) { Object.assign(x, r); changed++; } else { db.trucks.push(Object.assign({ drivers: [] }, r)); added++; } }
        if (p.kind === 'customer') { const i = db.customers.findIndex(c => c[0] === r.id || c[1] === r.name); if (i >= 0) { db.customers[i] = [r.id, r.name]; changed++; } else { db.customers.push([r.id, r.name]); added++; } }
        if (p.kind === 'item') { const i = db.items.findIndex(c => c[0] === r.name); if (i >= 0) { db.items[i] = [r.name, r.unit, r.active]; changed++; } else { db.items.push([r.name, r.unit, r.active]); added++; } }
      });
      keep();
      return { added, changed, trucks: db.trucks, customers: db.customers, items: db.items };
    }
    if (action === 'scBill') { const at = new Date().toISOString().slice(0, 19); db.tickets.forEach(x => { if (p.nos.indexOf(x.no) >= 0) { x.bill = p.on ? 'Confirmed Billing' : ''; x.billBy = p.on ? u.name : ''; x.billAt = p.on ? at : ''; x.billDn = p.on ? p.dn || '' : ''; const v = (p.px || {})[x.no] || {}; x.billPrice = p.on ? v.price : ''; x.billUom = p.on ? v.uom : ''; } }); keep(); let pl = 0; if (p.on) { db.prices = db.prices || []; const nc = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), nd = v => String(v || '').toLowerCase().trim(); db.tickets.forEach(x => { const v = (p.px || {})[x.no]; if (p.nos.indexOf(x.no) < 0 || !v || v.price === '' || !x.company || !x.dest) return; const per = /^t$/i.test(v.uom) ? 'Charge per t' : 'Charge per trip', i = db.prices.findIndex(q => nc(q[0]) === nc(x.company) && nd(q[1]) === nd(x.dest)); if (i >= 0) { if (+db.prices[i][3] === +v.price && db.prices[i][4] === v.uom) return; db.prices[i] = [db.prices[i][0], db.prices[i][1], per, +v.price, v.uom]; } else db.prices.push([x.company, x.dest, per, +v.price, v.uom]); pl++; }); keep(); }
      return { n: p.nos.length, by: u.name, at, pl, prices: pl ? db.prices : null }; }
    if (action === 'scTruckPhoto') { const x = db.trucks.find(y => normP(y.plate) === normP(p.plate)); if (!x) throw Object.assign(new Error('This truck is not in the Truck list.'), { code: 'BAD' }); x.photo = p.img; keep(); return { trucks: db.trucks }; }
    if (action === 'scSettings') { ['SCALE_TEMPLATE_LINK', 'SCALE_TEMPLATE_A5_LINK', 'SCALE_MANUAL_ALL', 'SCALE_DN_VAR_KG'].concat(Object.keys(db.settings)).forEach(k => { if (p[k] !== undefined) db.settings[k] = p[k]; }); keep(); return { settings: db.settings }; }
    throw Object.assign(new Error('Unknown action'), { code: 'BAD' });
  }
})();
