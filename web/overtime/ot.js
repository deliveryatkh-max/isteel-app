// Overtime (ថែមម៉ោង) request form. Employees type their Employee ID, the name and line manager come from the
// "Employee & Approver" sheet, and the request is saved to "OT Data" and sent to that manager on Telegram.
// No sign-in: the server re-checks the ID and the manager on every submission and every approval.
(function () {
  'use strict';

  const API = ((window.OT_CONFIG || {}).OT_API_URL || '').trim();
  const DEMO = !API;
  const $ = s => document.querySelector(s);
  const t = (km, en) => (window.LANG ? LANG.t(km, en) : km);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  const getJ = (k, d) => { try { return JSON.parse(get(k)) || d; } catch (e) { return d; } };

  const K = { dept: 'ot_dept', cfg: 'ot_cfg', id: 'ot_last_id', mine: 'ot_mine', items: 'ot_items', draft: 'ot_draft', people: 'ot_people', shift: 'ot_shift' };
  // The home menu saves the signed-in person's Employee ID; the form starts on it, not on the last ID typed on this phone (Kim, 2026-10-11).
  const me0 = getJ('steel_me', null);
  if (me0) set(K.id, me0.id || null);

  // ---------- server ----------
  const ERR_KM = {
    NOTFOUND: 'រកមិនឃើញលេខកាតបុគ្គលិកនេះទេ។ សូមពិនិត្យម្តងទៀត។',
    DUPLICATE: 'លេខកាតនេះមានច្រើនជាងមួយក្នុងបញ្ជីបុគ្គលិក។ សូមទាក់ទង HR។',
    NOPLAN: 'អ្នកគ្រប់គ្រងមិនទាន់គ្រោង OT ឲ្យអ្នកនៅថ្ងៃនេះទេ។ សូមសុំឲ្យគាត់បន្ថែមអ្នកក្នុងផែនការ។',
    NET: 'មិនអាចភ្ជាប់អ៊ីនធឺណិត។ សូមព្យាយាមម្តងទៀត។',
    BUSY: 'ប្រព័ន្ធកំពុងរវល់។ សូមព្យាយាមម្តងទៀត។',
    LIMIT: 'សំណើច្រើនពេកសម្រាប់លេខកាតនេះ។ សូមរង់ចាំបន្តិច។',
    SAVE: 'មិនអាចរក្សាទុកសំណើបានទេ។ សូមព្យាយាមម្តងទៀត។',
    GPS: 'អ្នកត្រូវនៅជិតកន្លែងធ្វើការរបស់អ្នក។',
    NOSHIFT: 'សូមជ្រើសរើសវេនការងាររបស់អ្នក។',
    BAD_QR: 'QR Code នេះមិនត្រឹមត្រូវទេ។ សូមស្កេន QR Code របស់ផ្នែកអ្នកម្តងទៀត។',
  };
  function niceError(e) {
    const code = e.code || '';
    if (code === 'DUPLICATE_OT') return t('អ្នកមានថែមម៉ោងនៅពេលនេះរួចហើយ។ ', '') + e.message;
    if (ERR_KM[code] && (window.LANG && LANG.get() === 'km')) return ERR_KM[code];
    return e.message;
  }

  async function api(action, payload) {
    if (DEMO) return demo(action, payload || {});
    let data;
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, payload: payload || {} }) });
      data = await res.json();
    } catch (e) {
      throw Object.assign(new Error(t(ERR_KM.NET, 'No connection. Please try again.')), { code: 'NET' });
    }
    if (!data.ok) {
      const m = String(data.error || 'Error').match(/^([A-Z_]+):\s*(.*)$/);
      throw Object.assign(new Error(m ? m[2] : String(data.error)), { code: m ? m[1] : '' });
    }
    return data.data;
  }

  // ---------- small helpers ----------
  const pad = n => String(n).padStart(2, '0');
  const localYmd = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const toMin = s => { const m = String(s || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  // Times in Khmer (Kim, 9 Dec 2026): ព្រឹក 5:00–11:59, រសៀល 12:00–17:59, យប់ 18:00–4:59; English keeps AM/PM.
  const khPart = h => (h >= 5 && h < 12 ? 'ព្រឹក' : h >= 12 && h < 18 ? 'រសៀល' : 'យប់');
  // Reasons that must be explained in a box: OT16, OT20, or any reason whose name says "ត្រូវបញ្ជាក់" / "specify" (Kim, 15 Dec 2026).
  const isSite = pk => /^OT21\b|construction|ការដ្ឋានសំណង់/i.test(pk || '');   // driver helping at a construction site: the site name is required (Kim, 16 Dec 2026)
  const needMore = pk => /^OT(16|20)\b/.test(pk || '') || /ត្រូវបញ្ជាក់|specify/i.test(pk || '') || isSite(pk);
  /** English mode shows column B of the OT Reason tab ("OT01-Truck / Container Unloading"); the saved reason stays the Khmer text. */
  function reasonLabel(r, c) {
    if (isKm()) return r;
    const i = (c.reasons || []).findIndex(x => x.replace(/[.…]+$/, '').trim() === r), en = i >= 0 && c.reasonsEn ? c.reasonsEn[i] : '';
    const code = /^(OT\d{2})/.exec(r);
    return en ? (code ? code[1] + '-' : '') + en : r;
  }
  const isKm = () => !!(window.LANG && LANG.get() === 'km');
  const h12 = s => { const m = toMin(s); if (m == null) return ''; const h = Math.floor(m / 60); return ((h % 12) || 12) + ':' + pad(m % 60) + (isKm() ? ' ' + khPart(h) : (h < 12 ? ' AM' : ' PM')); };
  /** "4:00 PM" inside any text (sheet or server text) to the Khmer form when the page is in Khmer. */
  const kmTimes = x => String(x == null ? '' : x).replace(/(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]\.?/g, (all, hh, mm, ap) => { if (!isKm()) return all; let h = +hh % 12; if (/p/i.test(ap)) h += 12; return (+hh) + ':' + mm + ' ' + khPart(h); });
  const fmtDate = ymd => { if (!ymd) return ''; const d = new Date(ymd + 'T00:00:00'); return d.toLocaleDateString(LANG.get() === 'en' ? 'en-GB' : 'km-KH', { day: 'numeric', month: 'short', year: 'numeric' }); };
  // Day and date as one line: ថ្ងៃអាទិត្យ ទី២៩ វិច្ឆិកា ២០២៦ (Kim, 29 Nov 2026)
  const KH_DAY = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
  const KH_MON = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
  const khNum = n => String(n).replace(/\d/g, c => '០១២៣៤៥៦៧៨៩'[c]);
  const fmtLong = ymd => {
    if (!ymd) return '';
    const d = new Date(ymd + 'T00:00:00');
    if (LANG.get() === 'en') return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
    return 'ថ្ងៃ' + KH_DAY[d.getDay()] + ' ទី' + khNum(d.getDate()) + ' ' + KH_MON[d.getMonth()] + ' ' + khNum(d.getFullYear());
  };
  // Manual times (Kim, 9 Dec 2026): three buttons first (Morning, Day, Night), then a dropdown of that period's times, every 30 minutes.
  const SLOT_MIN = 30;
  const PERIODS = [['m', 'ព្រឹក', 'Morning', 300, 720], ['d', 'រសៀល', 'Day', 720, 1080], ['n', 'យប់', 'Night', 1080, 1740]];   // night runs on to 4:30 next morning
  const periodOf = min => (min >= 300 && min < 720 ? 'm' : min >= 720 && min < 1080 ? 'd' : 'n');
  function slotSelect(id, val, per) {
    const cur = per || (val ? periodOf(toMin(val)) : '');
    const P = PERIODS.find(x => x[0] === cur);
    let o = '<option value=""' + (val ? '' : ' selected') + ' disabled>' + (P ? '—' : t('ជ្រើសព្រឹក/រសៀល/យប់មុន', 'Pick Morning/Day/Night first')) + '</option>', seen = false;
    if (P) for (let m = P[3]; m < P[4]; m += SLOT_MIN) { const v = pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60); if (v === val) seen = true; o += `<option value="${v}"${v === val ? ' selected' : ''}>${h12(v)}</option>`; }
    if (val && !seen && P) o += `<option value="${esc(val)}" selected>${esc(h12(val))}</option>`;
    const btns = PERIODS.map(x => `<button type="button" class="pbtn${x[0] === cur ? ' on' : ''}" data-per="${x[0]}" aria-pressed="${x[0] === cur}">${t(x[1], x[2])}</button>`).join('');
    return `<div class="pseg" data-for="${id}">${btns}</div><select class="in" id="${id}" required${P ? '' : ' disabled'}>${o}</select>`;
  }
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
  const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const hoursText = h => (Math.round(h * 100) / 100).toString();

  function calc(start, end, allowOvernight) {
    const s = toMin(start), e = toMin(end);
    if (s == null || e == null) return null;
    if (s === e) return { err: t('ម៉ោងចាប់ផ្តើម និងម៉ោងបញ្ចប់មិនអាចដូចគ្នាទេ។', 'Start and end time cannot be the same.') };
    const overnight = e < s;
    if (overnight && !allowOvernight) return { err: t('ម៉ោងបញ្ចប់ត្រូវក្រោយម៉ោងចាប់ផ្តើម។', 'End time must be after start time.') };
    return { hours: Math.round(((overnight ? e + 1440 : e) - s) / 60 * 100) / 100, overnight };
  }

  // ---------- One request for the whole day worked (Kim, 14 Dec 2026) ----------
  // The employee types when the day really started and ended; only the time before the shift starts and after it ends counts.
  const actualMode = () => (cfg || {}).workMode === 'actual';
  const noQrMe = () => { if (state && state.emp && typeof state.emp.noQr === 'boolean') return state.emp.noQr;   // the server decides, from the employee's own Role
    if (((cfg || {}).noQrRoles || []).indexOf('all') >= 0) return true; const me = getJ('steel_me', null), r = String((me && me.role) || '').toLowerCase(); return !!r && ((cfg || {}).noQrRoles || []).indexOf(r) >= 0; };
  // Holiday, day off, or a reason that says so (OT18): every worked minute is OT (Kim, 15 Dec 2026).
  const allOt = d => {
    if (!d) return false;
    if (/^OT18\b|holiday|rest day|ថ្ងៃបុណ្យ|ថ្ងៃឈប់/i.test(d.pick || '')) return true;
    const c = cfg || {}, m = String(d.date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    if ((c.holidays || []).some(x => x.date === d.date)) return true;
    const w = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
    return Array.isArray(c.workDays) && c.workDays.length > 0 && c.workDays.indexOf(w) < 0;
  };
  function actualCalc(start, end, all) {
    const a0 = toMin(start), b0 = toMin(end), sh = myShift();
    if (a0 == null || b0 == null) return null;
    if (a0 === b0) return { err: t('ម៉ោងចាប់ផ្តើម និងម៉ោងបញ្ចប់មិនអាចដូចគ្នាទេ។', 'Start and end time cannot be the same.') };
    const a = a0, b = b0 <= a0 ? b0 + 1440 : b0;
    // Kim, 23 Dec 2026: when the OT covers lunch the staff member says how long they stopped (none, 30 min, 1 hour).
    const pick = (cfg || {}).lunchChoice ? (state.draft || {}).lunch : null, choose = lap => !!(cfg || {}).lunchChoice && lap > 0 && pick == null;
    // 2 hours is longer than the break window, so it comes off the OT in full (Kim, 24 Dec 2026).
    const off = (lap, brk, worked) => (pick == null ? lap : Math.min(pick, pick > brk && lap > 0 ? worked : lap));
    if (all) { const br0 = (sh && +sh.breakMin) || +((cfg || {}).breakMin) || 60, bs = (cfg && cfg.breakStart != null) ? +cfg.breakStart : 660; const lap = Math.max(0, Math.min(b, bs + br0) - Math.max(a, bs)), br = off(lap, br0, b - a); /* only the part inside the break window (11:00 + break) comes off */ return { hours: Math.round((b - a - br) / 60 * 100) / 100, overnight: b > 1440, dayOff: true, br, lap, ask: choose(lap) }; }
    if (!sh || !sh.otFrom || !sh.otStart) return { err: t(ERR_KM.NOSHIFT, 'Please choose your shift.') };
    let S = toMin(sh.otFrom), E = toMin(sh.otStart); if (E <= S) E += 1440;
    let best = null;
    [-1440, 0, 1440].forEach(k => { const ov = Math.max(0, Math.min(b, E + k) - Math.max(a, S + k)), dist = Math.abs((S + E) / 2 + k - (a + b) / 2); if (!best || ov > best.ov || (ov === best.ov && dist < best.dist)) best = { k, ov, dist }; });
    S += best.k; E += best.k;
    const before = Math.max(0, Math.min(b, S) - a), after = Math.max(0, b - Math.max(a, E));
    // The lunch break (11:00 for the shift's Break, else 1 h) always comes off the OT that falls inside it (Kim, 17 Dec 2026).
    const brk = (sh && +sh.breakMin) || +((cfg || {}).breakMin) || 60, bs = (cfg && cfg.breakStart != null) ? +cfg.breakStart : 660;
    const inBrk = (x, y) => [0, 1440].reduce((n, k) => n + Math.max(0, Math.min(y, bs + k + brk) - Math.max(x, bs + k)), 0);
    // Kim, 30 Dec 2026: working through the lunch break counts as OT (the times are wholly inside the break).
    if (!before && !after && [0, 1440].some(k => a >= bs + k && b <= bs + k + brk)) return { hours: Math.round((b - a) / 60 * 100) / 100, overnight: false, lunchOt: true, br: 0, lap: 0, ask: false };
    const lap = inBrk(a, Math.min(b, S)) + inBrk(Math.max(a, E), b), br = off(lap, brk, before + after), ask = choose(lap);
    let total = before + after - br;
    if (total <= 0 && !(ask && before + after > 0)) return { err: t('ម៉ោងរបស់អ្នកស្ថិតក្នុងវេន ដូច្នេះគ្មានម៉ោងថែមទេ។', 'Your times are inside your shift, so there is no OT.'), lap };
    return { hours: Math.round(total / 60 * 100) / 100, overnight: b > 1440, before, after, br, lap, ask };
  }
  const durTxt = m => Math.floor(m / 60) + ':' + pad(m % 60);

  // ---------- Working shift (picked by the employee; it can change every month) ----------
  // The list comes from the "Working Shift" tab. The last pick is remembered per Employee ID on this phone.
  const shiftList = () => ((state.emp && state.emp.shiftChoices) || (cfg || {}).shifts || []);   // drivers: only the driver shifts
  // A shift typed in the Employee List (matching a Working Shift name) is picked automatically and locked.
  function fixedShift() {
    const e = state.emp;
    if (e && e.fixedShift) return e.fixedShift;   // a fixed-hours group from "Shift Exceptions" (e.g. Drivers 05:30 – 14:30), set by the server
    if (e && e.shiftChoices) return null;   // a group with several shifts (drivers) always picks, never locked to the Employee List shift
    const nm = e && String(e.shift || '').trim().toLowerCase();
    return nm ? shiftList().find(x => x.name.toLowerCase() === nm) || null : null;
  }
  function myShift() {
    const list = shiftList(), emp = state.emp;
    const fixed = fixedShift();
    if (fixed) return fixed;
    if (!list.length) return null;
    const saved = emp ? getJ(K.shift, {})[emp.id] : state.shiftPick;
    const name = state.shiftPick || saved || (emp && emp.shift) || '';
    return list.find(x => x.name.toLowerCase() === String(name).toLowerCase()) || suggestShift();
  }
  // The shift whose end time passed most recently is the likely one for OT right now.
  function suggestShift() {
    const n = autoNow().min; let best = null, bg = 1e9;
    shiftList().forEach(x => { if (!x.otStart) return; const g = (n - toMin(x.otStart) + 1440) % 1440; if (g < bg) { bg = g; best = x; } });
    return best;
  }
  function shiftWarn(sh) {
    const sg = suggestShift();
    if (!sh || !sg || sg.name === sh.name || fixedShift()) return '';
    return `<div class="msg-warn" role="alert" style="background:#fff4d6;color:#7a5200;border:1px solid #f0c75e;border-radius:10px;padding:8px 10px;margin-top:8px;font-size:13px">⚠️ ${t('ម៉ោងឥឡូវនេះសមនឹងវេន ' + esc(sg.name) + ' ជាង។ សូមពិនិត្យវេនរបស់អ្នក។', 'The time now fits shift ' + esc(sg.name) + ' better. Please check your shift.')} <button type="button" class="link" id="shiftSwitch" data-shift="${esc(sg.name)}">${t('ប្តូរទៅ ', 'Switch to ')}${esc(sg.name)}</button></div>`;
  }
  function chooseShift(name) {
    state.shiftPick = name;
    if (state.emp) { const m = getJ(K.shift, {}); m[state.emp.id] = name; set(K.shift, JSON.stringify(m)); }
  }
  // OT starts when the shift ends: the picked shift, or (before the Working Shift tab has rows) the employee list.
  const otStartOf = emp => { const sh = myShift(); return sh ? sh.otStart : (shiftList().length ? '' : (emp && emp.otStart) || ''); };

  // ---------- Auto date & time (OT App Settings → DATE_TIME_MODE = Auto) ----------
  // Start = end of the employee's shift, End = now (Cambodia time, corrected by the server clock), Date = today.
  // The server works the same times out again when the request is sent; nothing here can be edited.
  function autoNow() {
    const d = new Date(Date.now() + (state.skew || 0) + 7 * 3600000);   // Cambodia is UTC+7 all year
    return { ymd: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  function autoCalc(emp) {
    if (!emp) return null;
    const st = otStartOf(emp);
    if (!st) return { err: t(ERR_KM.NOSHIFT, 'Please choose your shift.') };
    const n = autoNow(), s = toMin(st), max = ((cfg || {}).maxAutoHours || 16) * 60;
    const el = (n.min - s + 1440) % 1440;
    if (el < 1 || el > max) return { err: t('វេនរបស់អ្នកចប់នៅម៉ោង ' + h12(st) + '។ អាចស្នើថែមម៉ោងបានក្រោយម៉ោងនោះ។', 'Your shift ends at ' + h12(st) + '. OT can be requested only after that time.'), start: st };
    const end = pad(Math.floor(n.min / 60)) + ':' + pad(n.min % 60);
    return { date: n.min < s ? addDays(n.ymd, -1) : n.ymd, start: st, end, hours: Math.round(el / 60 * 100) / 100, overnight: n.min < s };
  }
  const isAuto = () => (cfg || {}).timeMode === 'auto' && !actualMode();
  function tickAuto() {
    if (!isAuto() || state.tab !== 'new' || state.result || !$('#roEnd')) return;
    const a = autoCalc(state.emp), n = autoNow();
    const date = (a && a.date) || n.ymd;
    $('#roDate').textContent = fmtLong(date);
    $('#dayInfo').innerHTML = dayHtml(date);
    $('#roStart').textContent = state.emp && otStartOf(state.emp) ? h12(otStartOf(state.emp)) : '—';
    $('#roEnd').textContent = h12(pad(Math.floor(n.min / 60)) + ':' + pad(n.min % 60));
    $('#total').innerHTML = totalHtml(a);
  }
  setInterval(tickAuto, 15000);

  const STATUS = {
    Pending: { cls: 'pending', km: 'កំពុងរង់ចាំ', en: 'Pending', ico: '⏳' },
    Approved: { cls: 'approved', km: 'បានអនុម័ត', en: 'Approved', ico: '✅' },
    Rejected: { cls: 'rejected', km: 'បានបដិសេធ', en: 'Rejected', ico: '❌' },
    'Requires Follow-up': { cls: 'follow', km: 'ត្រូវការតាមដាន', en: 'Requires Follow-up', ico: '⚠️' },
    Cancelled: { cls: 'rejected', km: 'បានលុបចោល', en: 'Cancelled', ico: '🚫' },
    Recorded: { cls: 'recorded', km: 'កត់ត្រាមុន', en: 'Earlier record', ico: '📄' },
  };
  const badge = s => { const x = STATUS[s] || STATUS.Pending; return `<span class="badge ${x.cls}">${x.ico} ${esc(t(x.km, x.en))}</span>`; };

  let toastTimer = 0;
  function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2800); }

  // ---------- state ----------
  let cfg = getJ(K.cfg, null);
  const state0 = {}; set(K.draft, null);   // the form always opens empty: nothing from the last submission is pre-filled (Kim, 15 Dec 2026)
  const state = { skew: 0, dept: null, deptErr: '', deptChecking: false, tab: 'new', group: 1, emp: null, lookingUp: false, lookupErr: '', draft: state0, sending: false, sendErr: '', result: null };
  let redraw = () => {};

  async function loadConfig() {
    try {
      // One call brings the settings, holidays and the employee list (for the search box).
      const c = await api('config', { withEmployees: true });
      if (c.list) {
        state.people = c.list; delete c.list;
        set(K.people, JSON.stringify({ at: Date.now(), list: state.people }));
        // The person already on screen came from the list saved on the phone: take the fresh shift rules for them too.
        const fresh = state.emp && state.people.find(x => x.id === state.emp.id);
        if (fresh && 'manager' in fresh) state.emp = empOf(fresh);
      }
      if (c.serverNow) state.skew = c.serverNow - Date.now();
      cfg = c; set(K.cfg, JSON.stringify(c));
      if (state.tab === 'new' && !state.result && !scanner.on) renderNew(true);
    } catch (e) {
      if (!cfg) { cfg = { reasons: [], overnight: true, needGps: false }; if (state.tab === 'new' && !state.result) renderNew(true); }
    }
  }

  function saveDraft() {
    const d = state.draft;
    /* not saved on purpose */
  }

  // ---------- New request ----------
  const WAVE = '<svg class="wave" viewBox="0 0 380 92" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H380V60C300 30 250 80 190 70C120 60 70 20 0 40Z" fill="var(--w3)"/><path d="M0 0H380V44C310 62 250 70 190 62C120 52 60 36 0 56Z" fill="var(--w2)"/><path d="M0 0H380V30C320 46 260 56 190 48C110 38 60 22 0 34Z" fill="var(--w1)"/></svg>';
  // Required fields that are still empty get a red box (Kim, 29 Nov 2026)
  function markNeed() {
    const f = $('#form'); if (!f) return;
    const flag = (el, on) => { if (el) el.classList.toggle('need', !!on); };
    flag($('#empId'), !String(($('#empId') || {}).value || '').trim());
    flag($('.shifts'), !myShift());
    ['#otDate', '#otStart', '#otEnd'].forEach(id => flag($(id), !($(id) || {}).value));
    const rp = $('#otReasonPick'), rt = $('#otReason');
    flag(rp, rp && !rp.value);
    flag(rt, rt && !rt.hidden && !rt.value.trim());
    flag($('.lunchbtns'), (state.draft || {}).lunch == null);
    const pl = $('#otPlateSearch'); if (pl) flag(pl, !pl.value.trim());
    const kh = $('#khName'); if (kh) flag(kh, !kh.value.trim());
  }
  function renderNew(keep) {
    state.tab = 'new'; paintTabs();
    redraw = () => renderNew(true);
    if (state.result) return renderDone();
    if (!cfg) { $('#view').innerHTML = '<div class="spinner" aria-label="Loading"></div>'; return; }
    if (cfg.needDept && !noQrMe() && !deptOk()) return renderGate();
    const c = cfg || { reasons: [], overnight: true };
    const d = state.draft;
    if (!d.date) d.date = c.today || localYmd();
    if (!d.key) { d.key = uuid(); saveDraft(); }
    const idVal = keep && $('#empId') ? $('#empId').value : (state.emp ? state.emp.id : (get(K.id) || ''));
    const calcd = actualMode() ? actualCalc(d.start, d.end, allOt(d)) : calc(d.start, d.end, c.overnight !== false);
    const auto = isAuto(), ac = auto ? autoCalc(state.emp) : null;
    // Each reason lists the groups that may use it (OT Reason column "For"); a person with a group sees only theirs.
    const myGrp = String((state.emp && state.emp.group) || '').toUpperCase();
    let reasons = (c.reasons || []).map((r, i) => ((c.reasonsFor || [])[i] || []).length && myGrp && c.reasonsFor[i].indexOf(myGrp) < 0 ? '' : r.replace(/[.…]+$/, '').trim()).filter(Boolean);
    if (!reasons.length) reasons = (c.reasons || []).map(r => r.replace(/[.…]+$/, '').trim()).filter(Boolean);   // no reason is listed for this person's group: show all, never an empty box
    const coded = reasons.some(r => /^OT\d{2}\s*-/.test(r));   // the fixed list OT01 to OT16: no free "Other", OT16 asks for details
    const detail = coded && needMore(d.pick);
    const shifts = shiftList(), sh = myShift(), sg0 = fixedShift() ? null : suggestShift(), lock = !!fixedShift();

    $('#view').innerHTML = `
      <form id="form" novalidate autocomplete="off">
        <div class="formhead">${WAVE}<h1>${t('ថែមម៉ោង', 'Overtime')}</h1></div>
        ${c.needDept && state.dept ? `<div class="deptbar">🏢 <span>${t('ផ្នែក', 'Department')}: <b>${esc(state.dept.name)}</b></span><button type="button" class="link" id="rescan">${t('ស្កេនម្តងទៀត', 'Scan again')}</button></div>` : ''}
        ${c.needGps && !noQrMe() ? `<div class="gpsbox">${gpsHtml(c)}</div>` : ''}
        <section class="card">
          ${state.emp ? '' : `<h2><span class="n">1</span>${t('បុគ្គលិក', 'Employee')}</h2>`}
          ${state.emp ? empHtml(state.emp, d) + (lock && sh ? `<div class="shline" id="shLine">🔁 <b>${esc(sh.name)}</b> · ${esc(kmTimes(sh.time))} 🔒</div><div id="shiftWarn">${shiftWarn(sh)}</div>` : '') : `
          <label class="f" for="empId">${t('លេខកាត ឬឈ្មោះបុគ្គលិក', 'Employee ID or name')} <span class="req">*</span></label>
          <div class="idrow">
            <div class="search">
              <input class="in${state.lookupErr ? ' err' : ''}" id="empId" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="60" placeholder="${esc(t('ឧ. 100027 ឬ ទូច អេ ឬ TOUCH E', 'e.g. 100027, TOUCH E or ទូច អេ'))}" value="${esc(idVal)}" role="combobox" aria-autocomplete="list" aria-controls="sugg" aria-expanded="false">
              <div class="sugg" id="sugg" role="listbox" hidden></div>
            </div>
            <button type="button" class="btn" id="findBtn" ${state.lookingUp ? 'disabled' : ''}>${state.lookingUp ? '<span class="sp"></span>' : '🔎'} ${t('ស្វែងរក', 'Search')}</button>
          </div>
          ${state.lookupErr ? `<div class="msg-err" role="alert">${esc(state.lookupErr)}</div>` : ''}`}
        </section>

        <section class="card">
          ${state.emp ? '' : `<h2><span class="n">2</span>${t('ព័ត៌មានថែមម៉ោង', 'OT details')}</h2>`}
          ${shifts.length && !(state.emp && lock && sh) ? `<div class="field">
            <label class="f" id="shiftLbl">${t('វេនការងាររបស់អ្នក', 'Your shift')} ${lock ? '🔒' : '<span class="req">*</span>'}</label>
            <div class="shifts" role="radiogroup" aria-labelledby="shiftLbl">
              ${shifts.map(x => `<button type="button" class="shiftbtn${sh && sh.name === x.name ? ' on' : ''}"${lock ? ' disabled style="opacity:' + (sh && sh.name === x.name ? '.85' : '.4') + ';cursor:not-allowed"' : ''} role="radio" aria-checked="${sh && sh.name === x.name}" data-shift="${esc(x.name)}"><b>${esc(x.name)}</b><small>${esc(kmTimes(x.time))}</small>${sg0 && sg0.name === x.name ? `<i style="font-size:10px;font-style:normal;color:#0a7d3b">${t('ណែនាំ', 'Suggested')}</i>` : ''}</button>`).join('')}
            </div><div id="shiftWarn">${shiftWarn(sh)}</div>
          </div>` : ''}
          ${auto ? `<div class="field">
            <label class="f">${t('ថ្ងៃធ្វើថែមម៉ោង', 'OT date')} 🔒</label>
            <div class="in ro" id="roDate">${esc(fmtLong(ac && ac.date || autoNow().ymd))}</div>
            <div class="dayinfo" id="dayInfo" aria-live="polite">${dayHtml(ac && ac.date || autoNow().ymd)}</div>
          </div>
          <div class="field row2">
            <div>
              <label class="f">${t('ចាប់ពីម៉ោង', 'Start time')} 🔒</label>
              <div class="in ro" id="roStart">${state.emp && otStartOf(state.emp) ? esc(h12(otStartOf(state.emp))) : '—'}</div>
            </div>
            <div>
              <label class="f">${t('ដល់ម៉ោង (ឥឡូវ)', 'End time (now)')} 🔒</label>
              <div class="in ro" id="roEnd">${esc(h12(pad(Math.floor(autoNow().min / 60)) + ':' + pad(autoNow().min % 60)))}</div>
            </div>
          </div>
          <div class="hint autohint">⏱ ${t('ម៉ោងចាប់ផ្តើម = ម៉ោងចប់វេនរបស់អ្នក។ ម៉ោងបញ្ចប់ = ម៉ោងដែលអ្នកចុចផ្ញើ។ មិនអាចកែបានទេ។', 'Start = the end of your shift. End = the time you press Submit. They cannot be changed.')}</div>
          ` : `<div class="field">
            <label class="f" for="otDate">${t('ថ្ងៃធ្វើថែមម៉ោង', 'OT date')} <span class="req">*</span></label>
            <input class="in" type="date" id="otDate" value="${esc(d.date)}" ${c.today && c.maxPast != null ? `min="${addDays(c.today, -c.maxPast)}"` : ''} ${c.today && c.maxFuture != null ? `max="${addDays(c.today, c.maxFuture)}"` : ''} required>
            <div class="dayinfo" id="dayInfo" aria-live="polite">${dayHtml(d.date, true)}</div>
          </div>
          <div class="field row2">
            <div>
              <label class="f" for="otStart">${actualMode() ? t('ខ្ញុំចាប់ផ្តើមធ្វើការម៉ោង', 'I started work at') : t('ចាប់ពីម៉ោង', 'Start time')} <span class="req">*</span></label>
              <div id="otStartBox">${slotSelect('otStart', d.start || '', d.pS)}</div>
            </div>
            <div>
              <label class="f" for="otEnd">${actualMode() ? t('ខ្ញុំឈប់ធ្វើការម៉ោង', 'I finished work at') : t('ដល់ម៉ោង', 'End time')} <span class="req">*</span></label>
              <div id="otEndBox">${slotSelect('otEnd', d.end || '', d.pE)}</div>
            </div>
          </div>
`}          <div id="lunchBox">${auto ? '' : lunchHtml(calcd)}</div>
          <div class="field">
            <div class="total" id="total">${totalHtml(auto ? ac : calcd)}</div>
          </div>
          ${state.emp && state.emp.driver ? plateHtml(d) : ''}
          <div class="field">
            <label class="f" for="otReason">${t('មូលហេតុ / ការងារដែលធ្វើ', 'Reason / work done')} <span class="req">*</span></label>
            ${reasons.length ? `<select class="in" id="otReasonPick">
              <option value="" ${!d.pick ? 'selected' : ''} disabled>${t('— ជ្រើសរើសមូលហេតុ —', '— Choose a reason —')}</option>
              ${reasons.map(r => `<option value="${esc(r)}" ${d.pick === r ? 'selected' : ''}>${esc(reasonLabel(r, c))}</option>`).join('')}
              ${coded ? '' : `<option value="__other" ${d.pick === '__other' ? 'selected' : ''}>${t('ផ្សេងៗ (សរសេរខាងក្រោម)', 'Other (type below)')}</option>`}
            </select>` : ''}
            <textarea class="in" id="otReason" maxlength="500" ${reasons.length && d.pick !== '__other' && !detail ? 'hidden' : ''} placeholder="${esc(detail ? (isSite(d.pick) ? t('ឈ្មោះការដ្ឋានសំណង់', 'Construction site name') : t('សូមបញ្ជាក់មូលហេតុ', 'Please specify the reason')) : t('សរសេរមូលហេតុ ឬការងារដែលធ្វើ', 'Type the reason or work done'))}">${esc(d.pick && d.pick !== '__other' ? '' : (d.reason || ''))}</textarea>
          </div>
        </section>

        ${state.sendErr ? `<div class="alert bad" role="alert" style="margin:0 0 12px">${esc(state.sendErr)}</div>` : ''}
        <button type="submit" class="btn ok big" id="sendBtn" ${state.sending || gpsFar(c) ? 'disabled' : ''}>
          ${state.sending ? `<span class="sp"></span> ${t('កំពុងផ្ញើ…', 'Submitting…')}` : `📨 ${t('ផ្ញើសំណើថែមម៉ោង', 'Submit OT Request')}`}
        </button>
      </form>`;

    const idEl = $('#empId');
    if (idEl) {
    // Nothing is searched while typing: results appear only after the Search button (or Enter).
    idEl.addEventListener('input', () => {
      const v = idEl.value.trim();
      hideSugg();
      if (state.emp && state.emp.id !== v) { state.emp = null; state.lookupErr = ''; renderNew(true); $('#empId').focus(); placeCaret(); }
    });
    idEl.addEventListener('keydown', e => {
      const items = Array.from(document.querySelectorAll('#sugg .opt'));
      const on = items.findIndex(x => x.classList.contains('on'));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!items.length) return;
        e.preventDefault();
        const n = (on + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((x, i) => x.classList.toggle('on', i === n));
      } else if (e.key === 'Enter') { e.preventDefault(); find(on >= 0 ? items[on].dataset.id : null); }
      else if (e.key === 'Escape') hideSugg();
    });
    $('#sugg').addEventListener('mousedown', e => e.preventDefault());   // keep focus so the tap lands
    $('#sugg').addEventListener('click', e => { const o = e.target.closest('.opt'); if (o) pick(o.dataset.id); });
    $('#findBtn').onclick = () => find(null);
    }
    if ($('#notMe')) $('#notMe').onclick = () => { state.emp = null; d.kh = ''; saveDraft(); state.lookupErr = ''; set(K.id, null); renderNew(); const el = $('#empId'); if (el) { el.value = ''; el.focus(); } };
    const khEl = $('#khName');
    if (khEl) khEl.addEventListener('input', () => {
      d.kh = khEl.value; saveDraft();
      const v = khEl.value.trim(), bad = v && !/^[\u1780-\u17FF\u19E0-\u19FF ]+$/.test(v);
      khEl.classList.toggle('need', !v); khEl.classList.toggle('err', !!bad);
      $('#khErr').hidden = !bad;
    });
    if ($('#rescan')) $('#rescan').onclick = () => { setDept(null); renderNew(); };
    $('#form').addEventListener('click', e => { if (!e.target.closest('.idrow')) hideSugg(); });

    plateEvents();
    const onTime = () => {
      const od = d.date;
      d.date = $('#otDate').value; if (od !== d.date && state.emp && state.emp.driver) { d.plate = ''; renderNew(true); } d.start = $('#otStart').value; d.end = $('#otEnd').value; saveDraft();
      $('#dayInfo').innerHTML = dayHtml(d.date, true);
      const c = actualMode() ? actualCalc(d.start, d.end, allOt(d)) : calc(d.start, d.end, (cfg || {}).overnight !== false);
      $('#lunchBox').innerHTML = lunchHtml(c);
      $('#total').innerHTML = totalHtml(c);
      markNeed();
    };
    $('#lunchBox').addEventListener('click', e => { const b = e.target.closest('.lunchbtn'); if (!b) return; d.lunch = +b.dataset.lunch; state.sendErr = ''; onTime(); });
    ['#otDate', '#otStartBox', '#otEndBox'].forEach(s => { const el = $(s); if (!el) return; el.addEventListener('input', onTime); el.addEventListener('change', onTime); });
    [['#otStartBox', 'otStart', 'pS', 'start'], ['#otEndBox', 'otEnd', 'pE', 'end']].forEach(([box, id, pk, vk]) => {
      const el = $(box); if (!el) return;
      el.addEventListener('click', e => {
        const b = e.target.closest('.pbtn'); if (!b) return;
        d[pk] = b.dataset.per;
        const P = PERIODS.find(x => x[0] === d[pk]), m = toMin(d[vk]);
        if (m != null && periodOf(m) !== d[pk]) d[vk] = '';   // the time picked before belongs to another period
        el.innerHTML = slotSelect(id, d[vk] || '', d[pk]);
        onTime(); markNeed();
        const sel = $('#' + id); if (sel && !sel.value) sel.focus();
      });
    });
    $('#otReason').addEventListener('input', e => { d.reason = needMore(d.pick) ? d.pick + ': ' + e.target.value : e.target.value; saveDraft(); });
    const sw = $('#shiftSwitch'); if (sw) sw.onclick = () => { chooseShift(sw.dataset.shift); state.sendErr = ''; renderNew(true); };
    document.querySelectorAll('.shiftbtn').forEach(b => { b.onclick = () => { chooseShift(b.dataset.shift); state.sendErr = ''; renderNew(true); }; });
    const rp = $('#otReasonPick');
    if (rp) rp.addEventListener('change', () => {
      d.pick = rp.value;
      const other = d.pick === '__other', more = needMore(d.pick);
      $('#otReason').hidden = !(other || more);
      $('#otReason').placeholder = more ? (isSite(d.pick) ? t('ឈ្មោះការដ្ឋានសំណង់', 'Construction site name') : t('សូមបញ្ជាក់មូលហេតុ', 'Please specify the reason')) : t('សរសេរមូលហេតុ ឬការងារដែលធ្វើ', 'Type the reason or work done');
      d.reason = other ? $('#otReason').value : more ? d.pick + ($('#otReason').value ? ': ' + $('#otReason').value : '') : d.pick;
      saveDraft();
      if ($('#otStart')) onTime();   // a holiday reason (OT18) changes the total and shows the lunch buttons at once
      if (other || more) $('#otReason').focus();
    });
    $('#form').addEventListener('input', markNeed); $('#form').addEventListener('change', markNeed);
    markNeed();
    $('#form').onsubmit = e => { e.preventDefault(); submit(); };
  }
  // After the scan the person's details from Employee & Approver are shown greyed out (Kim, 2026-10-30).
  // A missing Khmer name is typed once (Khmer letters only) and saved to the sheet with the request.
  const KH_RE = /^[\u1780-\u17FF\u19E0-\u19FF ]+$/;
  const khOk = s => KH_RE.test(s) && s.replace(/ /g, '').length >= 2 && s.length <= 60;
  function empHtml(e, d) {
    const kv = String(d.kh || ''), bad = kv.trim() && !KH_RE.test(kv.trim());
    return `<div class="empro compact" aria-live="polite">
      <div class="idcard">
        <div class="av" aria-hidden="true">${esc(String(e.en || e.kh || '?').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase())}</div>
        <div class="idname"><div class="l1"><b id="roKh">${esc(e.kh || e.en || '—')}</b> <small>#<span id="roId">${esc(e.id || '—')}</span></small></div>${e.kh && e.en ? `<div class="sub" id="roEn">${esc(e.en)}</div>` : '<span id="roEn" hidden></span>'}<div class="sub">${t('អ្នកអនុម័ត', 'Approver')}: <span id="roMgr">${esc(e.manager || '—')}</span> · 🔒</div></div>
        <button type="button" class="link" id="notMe">${t('មិនមែនខ្ញុំ?', 'Not me?')}</button>
      </div>
      ${e.kh ? '' : `<div class="field khfield">
        <label class="f" for="khName">${t('ឈ្មោះ (ខ្មែរ)', 'Name (Khmer)')} <span class="req">*</span></label>
        <input class="in${kv.trim() ? '' : ' need'}${bad ? ' err' : ''}" id="khName" lang="km" autocomplete="off" spellcheck="false" maxlength="60" placeholder="${esc(t('វាយឈ្មោះជាអក្សរខ្មែរ', 'Type your name in Khmer'))}" value="${esc(kv)}">
        <div class="msg-err" id="khErr" role="alert" ${bad ? '' : 'hidden'}>❌ ${t('សូមវាយជាអក្សរខ្មែរតែប៉ុណ្ណោះ (មិនអនុញ្ញាតអក្សរអង់គ្លេស ឬលេខ)។', 'Khmer letters only (no English letters or numbers).')}</div>
        <div class="hint">⌨️ ${t('មិនទាន់មានឈ្មោះខ្មែរក្នុងបញ្ជី។ សូមវាយជាអក្សរខ្មែរតែប៉ុណ្ណោះ។ ឈ្មោះនេះនឹងរក្សាទុកក្នុង Sheet។', 'Your Khmer name is not in the list yet. Type it in Khmer letters only. It will be saved to the sheet.')}</div>
      </div>`}
    </div>
    ${e.ready ? '' : `<div class="alert warn">${t('អ្នកគ្រប់គ្រងរបស់អ្នកមិនទាន់ភ្ជាប់ Telegram ទេ។ សំណើនឹងត្រូវរក្សាទុក ហើយផ្ញើទៅពេលក្រោយ។', "Your line manager is not connected to Telegram yet. Your request will be saved and sent once they are.")}</div>`}`;
  }
  function placeCaret() { const el = $('#empId'); if (el) { const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) { /* number input */ } } }

  // ---------- department QR (scanned before the form opens) ----------
  // The printed QR holds the form link with the department code (…/overtime/?d=D-XXXXXX). It can be scanned
  // here, or opened with the phone camera. The server checks the code on every submission too.
  // The QR must be scanned every time the form is opened (Kim, 30 Oct 2026): a scan counts only for this visit.
  const DEPT_HOURS = 2;
  function deptOk() {
    if (!state.scanned) return false;
    if (!state.dept) state.dept = getJ(K.dept, null);
    if (state.dept && Date.now() - (state.dept.at || 0) > DEPT_HOURS * 3600000) setDept(null);
    return !!state.dept;
  }
  function setDept(d) { state.dept = d; state.scanned = !!d; set(K.dept, d ? JSON.stringify(d) : null); }
  // Same reading of the scan as the server: the bare ID or the whole link with ?d=.
  const deptCodeOf = raw => { const s = String(raw || '').trim(), m = s.match(/[?&]d=([A-Za-z0-9-]+)/); return (m ? m[1] : s).toUpperCase().slice(0, 30); };
  async function sha256hex(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Every QR scan starts a clean form: last request's times, reason and ID are cleared (Kim, 2026-10-30).
  // A signed-in person's own ID (from the home menu) is kept.
  function resetForm() {
    state.draft = {}; set(K.draft, null);
    state.result = null; state.sendErr = ''; state.lookupErr = ''; state.emp = null; state.gps = null;
    const me = getJ('steel_me', null); set(K.id, (me && me.id) || null);
  }
  function freshForm() {
    resetForm();
    if (state.tab !== 'new') return;
    renderNew();
    if (get(K.id)) pick(get(K.id));
  }
  async function checkDept(text, cleared) {
    // Instant: the code is matched against the department fingerprints saved with the settings.
    // Only a code not found there (e.g. a department added a minute ago) asks the server.
    const keys = cfg && cfg.deptKeys, code = deptCodeOf(text);
    if (keys && code && window.crypto && crypto.subtle) {
      try {
        const name = keys[await sha256hex(code)];
        if (name) { setDept({ code, name, at: Date.now() }); state.deptErr = ''; toast('✅ ' + name); if (!cleared) freshForm(); else if (state.tab === 'new' && !state.result) renderNew(); return; }
      } catch (e) { /* fall back to the server */ }
    }
    state.deptChecking = true; state.deptErr = ''; if (state.tab === 'new') renderNew();
    try {
      const d = await api('dept', { code: String(text || '').slice(0, 300) });
      setDept({ code: d.code, name: d.name, at: Date.now() });
      toast('✅ ' + d.name);
      if (!cleared) { state.deptChecking = false; freshForm(); return; }
    } catch (e) {
      setDept(null);
      state.deptErr = e.code === 'BAD_QR' || e.code === '' ? t(ERR_KM.BAD_QR, 'Wrong QR code. Please scan your department QR code again.') : niceError(e);
    } finally {
      state.deptChecking = false;
      if (state.tab === 'new' && !state.result) renderNew();
    }
  }
  // Guided steps (all users): numbered colour steps above the OT screens
  function picOn() { return true; }   // guided steps for everyone in the OT app (Kim, 13 Dec 2026)
  function stepStrip(n) {
    const C = ['#e07b00', '#0b4aa2', '#1b7f3b'];
    const L = [['ស្កេន QR', 'Scan QR'], ['ផ្ញើសំណើ', 'Send request'], ['រង់ចាំ', 'Wait']];
    const chips = L.map((l, i) => {
      const k = i + 1, st = k < n ? 'done' : k === n ? 'now' : 'next';
      return `<div class="pstep ${st}" style="--c:${C[i]}"><b>${st === 'done' ? '✓' : k}</b><span>${t(l[0], l[1])}</span></div>`;
    }).join('<i class="pline"></i>');
    const big = `<div class="pbig" style="background:${C[n - 1]}">${n}</div>`;
    return `<div class="pstrip">${chips}</div>`;
  }
  function paintSteps() {
    const v = $('#view'); if (!v || !picOn()) return;
    document.body.classList.add('picmode');
    const old = v.querySelector('.pstrip'); if (old) return;
    const n = state.result ? 3 : v.querySelector('.gate') ? 1 : 2;
    v.insertAdjacentHTML('afterbegin', stepStrip(n));
    const b = n === 2 ? v.querySelector('#sendBtn') : n === 1 ? v.querySelector('#scanBtn') : null;
    if (b) { b.classList.add('ppush'); b.style.setProperty('--c', n === 1 ? '#0b4aa2' : '#1b7f3b'); b.dataset.next = String(n + 1); }

  }
  const _renderNew = renderNew;
  renderNew = function (keep) { _renderNew(keep); paintSteps(); };

  function renderGate() {
    $('#view').innerHTML = `
      <section class="card gate">
        <div class="gate-ic" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><rect x="7" y="7" width="4" height="4" rx=".5"/><rect x="13" y="7" width="4" height="4" rx=".5"/><rect x="7" y="13" width="4" height="4" rx=".5"/><path d="M13 13h1.5v1.5M17 13v4h-4"/></svg>
        </div>
        <h2>${t('ស្កេន QR Code របស់ផ្នែក', 'Scan your department QR code')}</h2>
        <p class="hint center">${t('សូមស្កេន QR Code ដែលបិទនៅផ្នែករបស់អ្នក ដើម្បីបើកទម្រង់ស្នើថែមម៉ោង។', 'Scan the QR code posted in your department to open the OT request form.')}</p>
        ${state.deptErr ? `<div class="alert bad" role="alert">❌ ${esc(state.deptErr)}</div>` : ''}
        <div class="qr-view" id="qrView" hidden><video playsinline muted></video><div class="qr-frame"></div></div>
        <p class="hint center" id="qrMsg" hidden></p>
        <button type="button" class="btn ok big" id="scanBtn" ${state.deptChecking ? 'disabled' : ''}>${state.deptChecking ? `<span class="sp"></span> ${t('កំពុងពិនិត្យ…', 'Checking…')}` : `📷 ${t('ស្កេន QR Code', 'Scan QR code')}`}</button>
        <label class="btn photo" id="photoBtn"><input type="file" accept="image/*" capture="environment" hidden>🖼️ ${t('ថតរូប QR ជំនួសវិញ', 'Take a photo of the QR instead')}</label>
      </section>`;
    $('#scanBtn').onclick = () => (scanner.on ? scanner.stop() : startScan());
    $('#photoBtn input').onchange = e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const img = new Image();
      img.onload = async () => {
        const text = await decodeQr(img).catch(() => '');
        URL.revokeObjectURL(img.src);
        if (text) checkDept(text);
        else { state.deptErr = t('រកមិនឃើញ QR Code ក្នុងរូបទេ។ សូមថតម្តងទៀត។', 'No QR code found in the photo. Please try again.'); renderNew(); }
      };
      img.src = URL.createObjectURL(file);
    };
  }
  let qrLib = null;
  function loadQrLib() {
    return qrLib || (qrLib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '../vendor/jsQR.min.js'; s.onload = () => resolve(window.jsQR); s.onerror = () => { qrLib = null; reject(new Error('QR reader did not load')); };
      document.head.appendChild(s);
    }));
  }
  const qrCanvas = document.createElement('canvas');
  async function decodeQr(src) {
    const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
    if (!w || !h) return '';
    if ('BarcodeDetector' in window) {
      try { const r = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(src); if (r[0]) return r[0].rawValue; } catch (e) { /* fall back to jsQR */ }
    }
    const jsQR = await loadQrLib();
    const scale = Math.min(1, 720 / Math.max(w, h));
    qrCanvas.width = Math.round(w * scale); qrCanvas.height = Math.round(h * scale);
    const ctx = qrCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, qrCanvas.width, qrCanvas.height);
    const img = ctx.getImageData(0, 0, qrCanvas.width, qrCanvas.height);
    const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
    return code ? code.data : '';
  }
  const scanner = { on: false, stream: null, timer: 0, stop() { this.on = false; clearTimeout(this.timer); if (this.stream) this.stream.getTracks().forEach(x => x.stop()); this.stream = null; } };
  async function startScan() {
    state.deptErr = ''; renderGate();
    const view = $('#qrView'), video = $('#qrView video'), msg = $('#qrMsg');
    view.hidden = false; msg.hidden = false; msg.textContent = t('ដាក់ QR ក្នុងប្រអប់', 'Hold the QR code inside the square');
    $('#scanBtn').textContent = '✖ ' + t('បិទកាមេរ៉ា', 'Close camera');
    scanner.on = true;
    try {
      scanner.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (!scanner.on) { scanner.stop(); return; }
      video.srcObject = scanner.stream; await video.play();
      const tick = async () => {
        if (!scanner.on) return;
        const text = await decodeQr(video).catch(() => '');
        if (text) { scanner.stop(); checkDept(text); } else scanner.timer = setTimeout(tick, 180);
      };
      tick();
    } catch (e) {
      scanner.stop();
      view.hidden = true;
      msg.textContent = t('មិនអាចបើកកាមេរ៉ាបានទេ។ សូមអនុញ្ញាតកាមេរ៉ា ឬថតរូប QR ខាងក្រោម។', 'Cannot open the camera. Allow the camera, or take a photo of the QR below.');
      $('#scanBtn').innerHTML = '📷 ' + t('ស្កេន QR Code', 'Scan QR code');
      const pb = $('#photoBtn'); if (pb) pb.hidden = false;   // camera blocked: the photo is the way in, for everyone
      if (e && /NotAllowed|Permission|Security/i.test(e.name || e.message || '')) msg.textContent += ' ' + t('(ចុចរូបចាក់សោ 🔒 ក្បែរអាសយដ្ឋាន → ការអនុញ្ញាត → កាមេរ៉ា → អនុញ្ញាត)', '(Tap the lock 🔒 next to the address → Permissions → Camera → Allow)');
    }
  }

  // ---------- employee search (ID, English or Khmer name) ----------
  const people = () => (state.people || []);
  const fold = s => String(s || '').toLowerCase().replace(/[\s.\-_]+/g, '');
  function search(q) {
    const f = fold(q);
    if (!f) return [];
    const out = [];
    for (const p of people()) {
      const id = fold(p.id), en = fold(p.en), kh = fold(p.kh);
      let score = -1;
      if (id === f) score = 0;
      else if (id.startsWith(f)) score = 1;
      else if (en.startsWith(f) || kh.startsWith(f)) score = 2;
      else if (en.includes(f) || kh.includes(f) || id.includes(f)) score = 3;
      if (score >= 0) out.push({ p, score });
    }
    out.sort((a, b) => a.score - b.score || a.p.en.localeCompare(b.p.en));
    return out.slice(0, 8).map(x => x.p);
  }
  function showSugg(q) {
    const box = $('#sugg');
    if (!box) return [];
    const hits = state.emp ? [] : search(q);
    if (!hits.length || (hits.length === 1 && hits[0].id === q.trim())) { hideSugg(); return hits; }
    box.innerHTML = hits.map((p, i) => `<div class="opt${i === 0 ? ' on' : ''}" role="option" data-id="${esc(p.id)}"><b>${esc(p.id)}</b><span>${esc(p.en)}</span><span class="kh">${esc(p.kh || '')}</span></div>`).join('');
    box.hidden = false;
    $('#empId').setAttribute('aria-expanded', 'true');
    return hits;
  }
  function hideSugg() { const box = $('#sugg'); if (box) { box.hidden = true; box.innerHTML = ''; } const el = $('#empId'); if (el) el.setAttribute('aria-expanded', 'false'); }
  const empOf = p => ({ id: p.id, en: p.en, kh: p.kh, manager: p.manager, ready: p.ready !== false, shift: p.shift || '', fixedShift: p.fixedShift || null, shiftChoices: p.shiftChoices || null, shiftTime: p.shiftTime || '', otStart: p.otStart || '', group: p.group || '', noQr: p.noQr, driver: !!p.driver });
  function pick(id) {
    hideSugg();
    const el = $('#empId'); if (el) el.value = id;
    const p = people().find(x => x.id === id);
    if (p && 'manager' in p) {   // instant: no wait for the server (it re-checks on submit)
      state.emp = empOf(p);
      state.lookupErr = ''; set(K.id, p.id); renderNew(true); return;
    }
    lookup(id);
  }
  function find(chosen) {
    const v = $('#empId').value.trim();
    if (chosen) return pick(chosen);
    if (!v) return lookup('');
    const hits = search(v);
    const exact = hits.find(p => p.id === v);
    if (exact || hits.length === 1) return pick((exact || hits[0]).id);
    if (hits.length) { showSugg(v); return; }
    if (/^[A-Za-z0-9-]{1,20}$/.test(v) && /\d/.test(v)) return lookup(v);   // an ID not in the saved list yet
    state.emp = null; state.lookupErr = t('រកមិនឃើញបុគ្គលិកដែលមានលេខកាត ឬឈ្មោះនេះទេ។', 'No employee found with that ID or name.'); renderNew(true);
  }
  // The list saved on the phone is used at once; loadConfig() refreshes it in the background.
  function loadPeople() {
    const saved = getJ(K.people, null);
    if (saved && saved.list) state.people = saved.list;
  }

  // ---------- OT date: public holiday from the Setting sheet ----------
  // Supervisor's OT plan for this person and date (Kim, 9 Dec 2026): a small chip under the date, fetched once per person and day.
  const planCache = {};
  function planChip(ymd, withDate) {
    const e = state.emp;
    if (!e || !e.id || !ymd) return '';
    const k = e.id + '|' + ymd, c = planCache[k];
    if (c === undefined) {
      planCache[k] = null;
      api('plan', { id: e.id, date: ymd }).then(d => { planCache[k] = d; }).catch(() => { delete planCache[k]; }).then(() => {
        const el = $('#dayInfo'); if (el && planCache[k]) el.innerHTML = dayHtml(ymd, withDate);
      });
      return '';
    }
    if (!c) return '';
    if (c.rows.length) return ` <span class="tm-chip ok">${t('នៅក្នុងផែនការ', 'In the plan')} ${c.rows.map(r => esc(r.from) + '–' + esc(r.to)).join(', ')}</span>`;
    if (c.mode === 'block') return ` <span class="tm-chip bad">${t('មិនមានក្នុងផែនការ OT', 'Not in the OT plan')}</span>`;
    if (c.mode === 'tag') return ` <span class="tm-chip warn">${t('មិនមានក្នុងផែនការ', 'Not in the plan')}</span>`;
    return '';
  }
  function dayHtml(ymd, withDate) { return dayHtml0(ymd, withDate) + planChip(ymd, withDate); }
  function dayHtml0(ymd, withDate) {
    if (!ymd) return '';
    const lead = withDate ? `<b class="longdate">${esc(fmtLong(ymd))}</b> ` : '';
    const h = ((cfg || {}).holidays || []).find(x => x.date === ymd);
    if (h) return lead + `<span class="hol">🎉 ${esc(t(h.kh || h.en, h.en || h.kh))}</span>`;
    const dow = new Date(ymd + 'T00:00:00').getDay();
    const sh = myShift();
    if (dow === 0) return lead + `<span class="sun">🗓️ ${t('ថ្ងៃអាទិត្យ · 2X', 'Sunday · 2X')}</span>`;
    return lead;
  }

  // ---------- Drivers: truck plate (Kim, 15 Dec 2026) ----------
  // The list holds the plates weighed on the Scale on the OT date; any other truck is searched in the Truck master.
  const plateCache = {};
  function loadPlates() {
    const date = state.draft.date;
    if (!date || (plateCache[date] && plateCache[date].ok)) return;
    plateCache[date] = plateCache[date] || { loading: true };
    api('plates', { date }).then(r => { plateCache[date] = { ok: true, scale: r.scale || [], trucks: r.trucks || [] }; state.trucks = r.trucks || state.trucks || []; }, e => { plateCache[date] = { err: e.message }; })
      .then(() => { if (state.tab === 'new' && !state.result && state.draft.date === date) renderNew(true); });
  }
  function plateHtml(d) {
    const pc = plateCache[d.date];
    if (!pc) setTimeout(loadPlates, 0);
    const label = `<label class="f" for="otPlate">🚚 ${t('ស្លាកលេខឡាន', 'Truck plate')} <span class="req">*</span></label>`;
    if (!pc || pc.loading) return `<div class="field">${label}<div class="hint">${t('កំពុងពិនិត្យជញ្ជីង…', 'Checking the Scale…')}</div></div>`;
    return `<div class="field">${label}
      <div class="psearch"><input class="in" id="otPlateSearch" autocomplete="off" autocapitalize="characters" placeholder="${t('ជ្រើស ឬវាយលេខឡាន', 'Pick or type the plate')}" value="${esc(d.plate || '')}"><div class="psugg" id="plateBox" hidden></div></div>
      ${pc.err ? `<div class="hint">⚠ ${esc(pc.err)}</div>` : ''}</div>`;
  }
  // Same behaviour as the Truck No box on the Scale: tap to see the list, type to narrow it, pick one (Kim, 15 Dec 2026).
  function plateEvents() {
    const d = state.draft, input = $('#otPlateSearch'), box = $('#plateBox'); if (!input || !box) return;
    const pc = plateCache[d.date] || {}, scale = pc.scale || [], trucks = pc.trucks || state.trucks || [];
    const norm = x => String(x || '').toLowerCase().replace(/[\s\-.]/g, '');
    const isW = v => scale.some(y => norm(y) === norm(v));
    const all = scale.map(v => ({ v, sub: '⚖ ' + t('ថ្លឹងថ្ងៃនេះ', 'weighed this date') })).concat(trucks.filter(v => !isW(v)).map(v => ({ v, sub: '' })));
    let items = [], at = -1;
    const paint = () => {
      const q = norm(input.value);
      items = all.filter(x => !q || norm(x.v).indexOf(q) >= 0).slice(0, 40);
      box.innerHTML = items.map((x, i) => `<div class="opt${i === at ? ' on' : ''}" data-i="${i}"><span>${esc(x.v)}</span>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</div>`).join('') || `<div class="opt none">${t('រកមិនឃើញ', 'No match')}</div>`;
      box.hidden = false;
    };
    const pick = v => { input.value = v; d.plate = v.toUpperCase(); box.hidden = true; at = -1; saveDraft(); markNeed(); };
    input.addEventListener('focus', () => { at = -1; paint(); });
    input.addEventListener('input', () => { at = -1; d.plate = ''; paint(); markNeed(); });
    input.addEventListener('keydown', e => {
      if (box.hidden) return;
      if (e.key === 'ArrowDown') { at = Math.min(items.length - 1, at + 1); paint(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { at = Math.max(0, at - 1); paint(); e.preventDefault(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (at >= 0 && items[at]) pick(items[at].v); else if (items.length === 1) pick(items[0].v); }
      else if (e.key === 'Escape') box.hidden = true;
    });
    box.addEventListener('mousedown', e => { const o = e.target.closest('.opt'); if (!o || o.classList.contains('none')) return; e.preventDefault(); pick(items[+o.dataset.i].v); });
    box.addEventListener('touchstart', e => { const o = e.target.closest('.opt'); if (!o || o.classList.contains('none')) return; e.preventDefault(); pick(items[+o.dataset.i].v); }, { passive: false });
    input.addEventListener('blur', () => setTimeout(() => {
      box.hidden = true;
      const hit = all.find(x => norm(x.v) === norm(input.value));
      if (hit) { input.value = hit.v; d.plate = hit.v.toUpperCase(); } else d.plate = '';
      saveDraft(); markNeed();
    }, 150));
  }
  function lunchHtml(c) {
    if (!(cfg || {}).lunchChoice || !c || !c.lap) return '';
    const pick = (state.draft || {}).lunch;
    return `<div class="field"><label class="f">🍚 ${t('សម្រាកបាយ', 'Lunch break')} <span class="req">*</span></label>
      <div class="lunchbtns" role="radiogroup">${[[0, t('គ្មាន', 'No break')], [30, t('30 នាទី', '30 min')], [60, t('1 ម៉ោង', '1 hour')]].concat((cfg || {}).lunch2h ? [[120, t('2 ម៉ោង', '2 hours')]] : []).map(o => `<button type="button" class="lunchbtn${pick === o[0] ? ' on' : ''}" role="radio" aria-checked="${pick === o[0]}" data-lunch="${o[0]}">${o[1]}</button>`).join('')}</div></div>`;
  }
  function totalHtml(c) {
    if (c && c.ask) return `<span>${t('ម៉ោងថែមសរុប', 'Total OT hours')}</span><b>—</b>`;
    if (!c) return `<span>${t('ម៉ោងថែមសរុប', 'Total OT hours')}</span><b>—</b>`;
    if (c.err) return `<span class="msg-err" style="margin:0">${esc(c.err)}</span>`;
    if (c.before != null) return `<div style="width:100%"><div class="brk"><span>${t('មុនវេន', 'Before shift')}</span><b>${durTxt(c.before)}</b></div><div class="brk"><span>${t('ក្រោយវេន', 'After shift')}</span><b>${durTxt(c.after)}</b></div>${c.br ? `<div class="brk"><span>${t('ដកម៉ោងសម្រាក', 'Break')}</span><b>−${durTxt(c.br)}</b></div>` : ''}<div style="display:flex;justify-content:space-between;margin-top:4px"><span>${t('ម៉ោងថែមសរុប', 'Total OT hours')}</span><b>${hoursText(c.hours)} ${t('ម៉ោង', 'h')}</b></div></div>`;
    if (c.dayOff) return `<span>${t('ថ្ងៃបុណ្យ / ថ្ងៃឈប់: គ្រប់ម៉ោងជា OT', 'Holiday / day off: all time is OT')}${c.br ? ` · ${t('ដកម៉ោងសម្រាក', 'Break')} −${durTxt(c.br)}` : ''}</span><b>${hoursText(c.hours)} ${t('ម៉ោង', 'h')}</b>`;
    if (c.lunchOt) return `<span>${t('ធ្វើការពេលសម្រាកបាយ', 'Work during lunch break')}</span><b>${hoursText(c.hours)} ${t('ម៉ោង', 'h')}</b>`;
    return `<span>${t('ម៉ោងថែមសរុប', 'Total OT hours')} ${c.overnight ? `<span class="tag">🌙 ${t('ឆ្លងថ្ងៃ', 'Overnight')}</span>` : ''}</span><b>${hoursText(c.hours)} ${t('ម៉ោង', 'h')}</b>`;
  }

  const lookupCache = {};
  async function lookup(id) {
    if (!id) { state.lookupErr = t('សូមបញ្ចូលលេខកាតបុគ្គលិក។', 'Please enter your Employee ID.'); return renderNew(true); }
    if (!/^[A-Za-z0-9-]{1,20}$/.test(id)) { state.lookupErr = t('លេខកាតមិនត្រឹមត្រូវ។', 'Please enter a valid Employee ID.'); return renderNew(true); }
    if (state.emp && state.emp.id === id) return;
    const hit = lookupCache[id];
    if (hit && Date.now() - hit.at < 120000) { state.emp = hit.emp; state.lookupErr = ''; set(K.id, id); return renderNew(true); }
    state.lookingUp = true; state.lookupErr = ''; renderNew(true);
    try {
      const emp = await api('lookup', { id });
      lookupCache[id] = { emp, at: Date.now() };
      if ($('#empId') && $('#empId').value.trim() !== id) return;   // typed something else meanwhile
      state.emp = emp; set(K.id, emp.id);
    } catch (e) {
      state.emp = null; state.lookupErr = niceError(e);
    } finally {
      state.lookingUp = false;
      if (state.tab === 'new' && !state.result) renderNew(true);
    }
  }

  // Site check on the form (Kim, 30 Oct 2026): the phone's distance to SITE_LATLONG is shown as soon as the form
  // opens, and Submit stays off while it is outside SITE_RADIUS_M. The server checks it again on submit.
  function distM(a, b, c, d) {
    const r = x => x * Math.PI / 180, R = 6371000;
    const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const gpsFar = c => !!(c && !noQrMe() && c.needGps && c.site && state.gps && state.gps.st === 'far');
  function checkGps() {
    const c = cfg || {};
    if (!c.needGps || !c.site || noQrMe()) return;
    state.gps = { st: 'checking' };
    getGps(0).then(p => {
      const m = Math.round(Math.min.apply(null, (c.sites && c.sites.length ? c.sites : [c.site]).map(x => distM(p.lat, p.lng, x.lat, x.lng))));
      state.gps = { st: m <= c.radius ? 'ok' : 'far', m };
    }, e => { state.gps = { st: 'err', msg: e.message }; })
      .then(() => { if (state.tab === 'new' && !state.result) renderNew(true); });
  }
  function gpsHtml(c) {
    const rule = `${t('អាចស្នើបានតែនៅក្នុងចម្ងាយ', 'OT can only be requested within')} ${esc(c.radius)} m ${t('ពីកន្លែងធ្វើការ។', 'of the site.')}`;
    if (!c.site) return `<div class="hint">📍 ${t('ត្រូវការទីតាំងរបស់អ្នក ហើយអ្នកត្រូវនៅក្នុងចម្ងាយ', 'Your location is needed. You must be within')} ${esc(c.radius)} m ${t('ពីកន្លែងធ្វើការរបស់អ្នក។', 'of your workplace.')}</div>`;
    const g = state.gps;
    if (!g) { setTimeout(checkGps, 0); return `<div class="alert gps">📍 ${t('កំពុងពិនិត្យទីតាំងរបស់អ្នក…', 'Checking your location…')}</div>`; }
    if (g.st === 'checking') return `<div class="alert gps">📍 ${t('កំពុងពិនិត្យទីតាំងរបស់អ្នក…', 'Checking your location…')}</div>`;
    if (g.st === 'ok') return `<div class="alert ok">📍 ${t('អ្នកនៅក្នុងកន្លែងធ្វើការ', 'You are at the site')} (${g.m} m)</div>`;
    const again = `<button type="button" class="btn gps-again" id="gpsAgain">🔄 ${t('ពិនិត្យម្តងទៀត', 'Check again')}</button>`;
    if (g.st === 'far') return `<div class="alert bad" role="alert">❌ ${t('អ្នកនៅឆ្ងាយពីកន្លែងធ្វើការ ' + g.m + ' ម៉ែត្រ។', 'You are ' + g.m + ' m from the site.')} ${rule}${again}</div>`;
    return `<div class="alert bad" role="alert">❌ ${esc(g.msg)} ${rule}${again}</div>`;
  }
  document.addEventListener('click', e => { if (e.target && e.target.id === 'gpsAgain') { checkGps(); renderNew(true); } });

  function getGps(maxAge) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error(t('ទូរស័ព្ទនេះមិនអាចរកទីតាំងបានទេ។', 'This phone cannot share its location.')));
      navigator.geolocation.getCurrentPosition(p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => reject(new Error(t('សូមអនុញ្ញាតទីតាំង ហើយព្យាយាមម្តងទៀត។', 'Please allow location and try again.'))),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: maxAge == null ? 30000 : maxAge });
    });
  }

  async function submit() {
    if (state.sending) return;   // double tap
    const d = state.draft, c = cfg || {};
    const problems = [];
    if (!state.emp) problems.push(t('សូមស្វែងរកលេខកាតបុគ្គលិករបស់អ្នកជាមុន។', 'Please find your Employee ID first.'));
    const khTyped = String(d.kh || '').trim().replace(/\s+/g, ' ');
    if (state.emp && !state.emp.kh && !khOk(khTyped)) problems.push(t('សូមវាយឈ្មោះរបស់អ្នកជាអក្សរខ្មែរ។', 'Please type your name in Khmer letters.'));
    const auto = isAuto(), ac = auto ? autoCalc(state.emp) : null;
    const shNow = myShift();
    if (shiftList().length && !shNow) problems.push(t(ERR_KM.NOSHIFT, 'Please choose your shift.'));
    else if (auto && ac && ac.err) problems.push(ac.err);
    if (!auto) {
    if (!d.date) problems.push(t('សូមជ្រើសរើសថ្ងៃ។', 'Please choose the OT date.'));
    const today = c.today || localYmd();
    if (d.date && c.maxPast != null && d.date < addDays(today, -c.maxPast)) problems.push(t('អាចស្នើថ្ងៃថយក្រោយបានត្រឹមតែ ' + c.maxPast + ' ថ្ងៃប៉ុណ្ណោះ។', 'The OT date can be at most ' + c.maxPast + ' days back.'));
    if (d.date && c.maxFuture != null && d.date > addDays(today, c.maxFuture)) problems.push(t('ថ្ងៃនេះឆ្ងាយពេកទៅមុខ។', 'The OT date is too far ahead.'));
    if (!d.start || !d.end) problems.push(t('សូមបញ្ចូលម៉ោងចាប់ផ្តើម និងម៉ោងបញ្ចប់។', 'Please enter the start and end time.'));
    }
    const cc = auto ? (ac && !ac.err ? ac : null) : actualMode() ? actualCalc(d.start, d.end, allOt(d)) : calc(d.start, d.end, c.overnight !== false);
    if (cc && cc.ask) problems.push(t('សូមជ្រើសរើសម៉ោងសម្រាកបាយ។', 'Please choose your lunch break.'));
    if (cc && cc.err) problems.push(cc.err);
    if (cc && !cc.err && !cc.ask && c.maxHours != null && cc.hours > c.maxHours) problems.push(t('ម៉ោងថែមលើសកំណត់', 'OT is more than the limit of') + ' ' + c.maxHours + ' ' + t('ម៉ោង។', 'hours.'));
    if (state.emp && state.emp.driver) {
      const pcx = plateCache[d.date] || {}, list = (pcx.trucks || state.trucks || []), pl = String(d.plate || '').trim().toUpperCase();
      if (!pl) problems.push(t('សូមជ្រើសរើសស្លាកលេខឡាន។', 'Please choose the truck plate.'));
      else if (!(pcx.scale || []).some(x => x.toUpperCase() === pl) && list.length && !list.some(x => x.toUpperCase() === pl)) problems.push(t('ស្លាកលេខនេះមិនមានក្នុងបញ្ជីឡានទេ។ សូមជ្រើសពីបញ្ជី។', 'This plate is not in the truck list. Pick it from the list.'));
    }
    if (String(d.reason || '').trim().length < 3) problems.push(t('សូមបញ្ចូលមូលហេតុ។', 'Please enter the OT reason.'));
    else if (needMore(d.pick) && String(d.reason).replace(/^[^:]*:?/, '').trim().length < 3) problems.push(t('សូមបញ្ជាក់មូលហេតុបន្ថែម។', 'Please specify the reason in the box.'));
    if (problems.length) { state.sendErr = problems.join(' '); renderNew(true); return; }

    state.sending = true; state.sendErr = ''; renderNew(true);
    try {
      const tm = auto ? ac : d;   // in Auto the server sets the date and times itself
      const payload = { key: d.key, id: state.emp.id, date: tm.date, start: tm.start, end: tm.end, reason: String(d.reason).trim(), dept: state.dept && !noQrMe() ? state.dept.code : '', shift: shNow ? shNow.name : '' };
      if (cc && cc.lap && c.lunchChoice && d.lunch != null) payload.lunch = d.lunch;
      if (state.emp.driver) payload.plate = String(d.plate || '').trim().toUpperCase();
      if (!state.emp.kh && khTyped) payload.kh = khTyped;
      if (c.needGps && !noQrMe()) Object.assign(payload, await getGps());
      // No site rule for this person: still record where they sent from, but never block or hold up the request.
      else if (c.needGps) Object.assign(payload, await Promise.race([getGps(60000).catch(() => ({})), new Promise(r => setTimeout(() => r({}), 6000))]));
      const r = await api('submit', payload);
      remember(state.emp.id, r.reqId);
      if (payload.kh) {   // shown greyed next time, before the list refreshes
        state.emp = Object.assign({}, state.emp, { kh: payload.kh });
        const p = people().find(x => x.id === state.emp.id); if (p && !p.kh) { p.kh = payload.kh; set(K.people, JSON.stringify({ at: Date.now(), list: state.people })); }
        Object.keys(lookupCache).forEach(k => delete lookupCache[k]);
      }
      if (shNow) chooseShift(shNow.name);   // remembered for this Employee ID next time
      state.shiftPick = '';                 // the next person on this phone starts from their own last shift
      // A new reason typed under Other is added to the sheet's list by the server; show it here at once too.
      if (d.pick === '__other' && cfg && cfg.reasons) {
        const nr = String(d.reason).trim(), k = x => x.replace(/[.…\s]+$/, '').trim().toLowerCase();
        if (!cfg.reasons.some(x => k(x) === k(nr))) { cfg.reasons = cfg.reasons.concat(nr).sort((x, y) => x.localeCompare(y)); set(K.cfg, JSON.stringify(cfg)); }
      }
      state.result = Object.assign({ hours: cc.hours, date: tm.date, start: tm.start, end: tm.end, emp: state.emp, shift: shNow ? shNow.name : '' }, r);
      state.draft = {};                   // a fresh key, and today's date, for the next request
      saveDraft();
      setDept(null);                      // the next request needs a new scan
      setTimeout(preloadSummary, 300);
    } catch (e) {
      if (e.code === 'BAD_QR') { setDept(null); state.deptErr = niceError(e); state.sending = false; renderNew(); return; }
      // The same key is kept, so trying again can never save the request twice.
      state.sendErr = niceError(e);
    } finally {
      state.sending = false;
      if (state.tab === 'new') renderNew(true);
    }
  }

  function remember(id, reqId) {
    const mine = getJ(K.mine, []).filter(x => x.reqId !== reqId);
    mine.unshift({ id, reqId });
    set(K.mine, JSON.stringify(mine.slice(0, 30)));
  }

  function renderDone() {
    const r = state.result;
    const follow = r.status === 'Requires Follow-up';
    $('#view').innerHTML = `
      <div class="formhead done">${WAVE}</div>
      <section class="card done">
        <div class="emoji">${follow ? '📝' : '✅'}</div>
        <h2>${follow ? t('បានរក្សាទុកសំណើរបស់អ្នក', 'Your OT request has been saved') : t('បានផ្ញើសំណើថែមម៉ោងដោយជោគជ័យ', 'Your OT request has been submitted successfully')}</h2>
        <p>${follow
          ? t('អ្នកគ្រប់គ្រងរបស់អ្នកមិនទាន់អាចទទួលសារ Telegram បានទេ។ សំណើនឹងត្រូវផ្ញើទៅគាត់ភ្លាមៗពេលគាត់ភ្ជាប់រួច។', 'Your line manager cannot receive Telegram messages yet. It will be sent to them as soon as they are connected.')
          : t('សំណើកំពុងរង់ចាំការអនុម័តពី', 'It is now Pending Approval by') + ' <b>' + esc(r.manager || r.emp.manager || '') + '</b>.'}</p>
        <div class="reqid"><span id="rid">${esc(r.reqId)}</span><button type="button" id="copy" aria-label="${esc(t('ចម្លង', 'Copy'))}" title="${esc(t('ចម្លង', 'Copy'))}">📋</button></div>
        <div>${badge(r.status)}</div>
        <div class="item" style="text-align:left;margin-top:16px">
          <div class="meta"><b>${esc(r.emp.en)}</b> · ${esc(r.emp.kh || '')} · ${esc(r.emp.id)}</div>
          ${r.shift ? `<div class="meta">🔁 ${t('វេន', 'Shift')}: <b>${esc(r.shift)}</b></div>` : ''}
          <div class="meta">📅 <b>${esc(fmtLong(r.date))}</b> · 🕒 ${esc(h12(r.start))} – ${esc(h12(r.end))} · <b>${esc(hoursText(r.hours))} ${t('ម៉ោង', 'h')}</b></div>
        </div>
        <div class="actions">
          <button type="button" class="btn ok big" id="again">➕ ${t('ស្នើថ្មីមួយទៀត', 'New request')}</button>
          <button type="button" class="btn big" id="toMine">📋 ${t('មើលសំណើរបស់ខ្ញុំ', 'See my requests')}</button>
        </div>
      </section>`;
    $('#copy').onclick = () => { try { navigator.clipboard.writeText(r.reqId); toast(t('បានចម្លង', 'Copied')); } catch (e) { /* old phone */ } };
    $('#again').onclick = () => { state.result = null; state.scanned = false; renderNew(); };
    $('#toMine').onclick = () => { state.result = null; renderMine(); };
  }

  // ---------- My requests ----------
  // ---------- My requests: total OT between two dates ----------
  // The summary covers every OT row of the employee in the sheet (old ones too), opened with their Employee ID
  // plus one of their Request IDs saved on this phone. The last result is shown at once while it refreshes.
  const monthStart = ymd => ymd.slice(0, 8) + '01';
  const sumKey = (id, from, to) => 'ot_sum_' + id + '_' + from + '_' + to;
  const inflight = {};
  // Fetches (once at a time) and saves the summary; also used to preload it so the tab opens at once.
  function fetchSummary(id, from, to) {
    const key = sumKey(id, from, to);
    if (inflight[key]) return inflight[key];
    const proof = (getJ(K.mine, []).find(m => m.id === id) || {}).reqId;
    if (!proof) return Promise.resolve(null);
    inflight[key] = api('summary', { id, proof, from, to })
      .then(res => { set(key, JSON.stringify(res)); return res; })
      .finally(() => { delete inflight[key]; });
    return inflight[key];
  }
  function preloadSummary() {
    const me = (state.emp && state.emp.id) || get(K.id) || '';
    if (!me) return;
    const today = (cfg && cfg.today) || localYmd();
    const f = state.sumF || { from: monthStart(today), to: today };
    fetchSummary(me, f.from, f.to).catch(() => { /* shown when the tab opens */ });
  }
  // ---------- My OT summary by sign-in (Kim, 20 Dec 2026, mockup A) ----------
  // Signed in: "My requests" opens straight on this person's own cycle (21st to 20th), no search and no saved Request ID.
  // Main API action otMine (Code.gs). If it is not available (old Code.gs, no linked ID, signed out) the old screen below is used.
  const MAIN_API = ((window.APP_CONFIG || {}).API_URL || '').trim();
  const mainClaims = () => { try { return JSON.parse(decodeURIComponent(escape(atob((get('fr_id_token') || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } };
  const mainOk = () => { const c = mainClaims(); return !!(MAIN_API && c && c.exp * 1000 > Date.now() + 60000 && !state.mainOff); };
  async function mainApi(action, payload) {
    const res = await fetch(MAIN_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: get('fr_id_token'), payload: payload || {} }) });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Error');
    if (data.session) set('fr_id_token', data.session);
    return data.data;
  }
  const mineKey = c => 'ot_minem_' + (c || 'cur');
  // One request at a time per cycle: opening My requests while the start-up preload is still running waits for that one, not a second (Kim, 23 Dec 2026: "slow").
  const mineRun = {};
  function mineGet(cycle, fresh) {
    if (!fresh && mineRun[cycle]) return mineRun[cycle];
    const p = mainApi('otMine', { cycle, fresh: !!fresh }).finally(() => { if (mineRun[cycle] === p) delete mineRun[cycle]; });
    return (mineRun[cycle] = p);
  }
  async function renderMineMain(quiet) {
    state.tab = 'mine'; paintTabs();
    const want = state.mineCyc || '';
    const draw = (d, loading, err) => {
      const tt = d && d.totals, sp = d && d.split;
      const cs = (d && d.cycles) || [], ix = d ? cs.findIndex(c => c.key === d.cycle.key) : -1;
      const pct = tt && tt.total ? Math.round(100 * (tt.approved + tt.recorded) / tt.total) : 0;
      $('#view').innerHTML = `
        <div class="head2"><h2>${t('សំណើរបស់ខ្ញុំ', 'My requests')}</h2>
          <button type="button" class="btn" id="refresh" ${loading ? 'disabled' : ''}>${loading && d ? '<span class="sp"></span>' : '🔄'} ${t('ផ្ទុកឡើងវិញ', 'Refresh')}</button></div>
        <section class="card sumcard">
          <div class="who">${d ? `<b>${esc(d.id)}</b> ${esc(d.name)}${d.kh ? ' · ' + esc(d.kh) : ''}` : '&nbsp;'}</div>
          ${d ? `<div class="mcyc" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px">
            <button type="button" class="btn" id="cPrev" ${ix > 0 ? '' : 'disabled'}>◀</button>
            <b>${esc(d.cycle.name)}</b><small>${esc(d.cycle.start.slice(8))}/${esc(d.cycle.start.slice(5, 7))} – ${esc(d.cycle.end.slice(8))}/${esc(d.cycle.end.slice(5, 7))}</small>
            <button type="button" class="btn" id="cNext" ${ix >= 0 && ix < cs.length - 1 ? '' : 'disabled'}>▶</button></div>` : ''}
          <div class="sumtotal">
            <span>${t('ម៉ោងថែមសរុប', 'Total OT')}</span>
            <b>${tt ? esc(hoursText(tt.total)) + ` <small>${t('ម៉ោង', 'h')}</small>` : (loading ? '…' : '—')}</b>
            <em>${tt ? esc(tt.count) + ' ' + t('ដង', tt.count === 1 ? 'request' : 'requests') : ''}</em>
          </div>
          ${tt ? `<div class="sumparts">
            <span class="badge approved">✅ ${hoursText(tt.approved)} ${t('ម៉ោង', 'h')}</span>
            <span class="badge pending">⏳ ${hoursText(tt.pending)} ${t('ម៉ោង', 'h')}</span>
            ${tt.recorded ? `<span class="badge recorded">📄 ${hoursText(tt.recorded)} ${t('ម៉ោង', 'h')}</span>` : ''}
            ${tt.rejected ? `<span class="badge rejected">❌ ${hoursText(tt.rejected)} ${t('ម៉ោង', 'h')}</span>` : ''}
          </div>
          <div style="height:10px;border-radius:5px;background:#e3e8f2;margin:8px 0"><i style="display:block;height:10px;border-radius:5px;background:#2a7de1;width:${pct}%"></i></div>
          <div class="hint">${t('បានអនុម័ត', 'Approved')} ${pct}% · 1X ${hoursText(sp.h1)} · 1.5X ${hoursText(sp.h15)} · 2X ${hoursText(sp.h2)} ${t('ម៉ោង', 'h')}</div>` : ''}
        </section>
        ${err ? `<div class="alert bad" style="margin:0 0 12px">${esc(err)}</div>` : ''}
        <div class="list">${d && d.items.length ? d.items.map(itemHtml).join('') : `<div class="empty">${loading && !d ? '<div class="spinner" style="margin:20px auto"></div>' : t('គ្មានថែមម៉ោងក្នុងវដ្តនេះទេ។', 'No OT in this cycle.')}</div>`}</div>`;
      state.sumF = { id: d ? d.id : '' };
      if ($('#refresh')) $('#refresh').onclick = () => { state.mineFresh = true; renderMineMain(); };
      const go = n => { if (d && cs[ix + n]) { state.mineCyc = cs[ix + n].key; renderMineMain(); } };
      if ($('#cPrev')) $('#cPrev').onclick = () => go(-1);
      if ($('#cNext')) $('#cNext').onclick = () => go(1);
    };
    redraw = () => draw(getJ(mineKey(want), null), false);
    const cached = getJ(mineKey(want), null);
    if (!quiet) draw(cached, true);
    try {
      const d = await mineGet(want, !quiet && !!state.mineFresh);
      state.mineFresh = false;
      set(mineKey(want), JSON.stringify(d));
      if (!want) set(mineKey(d.cycle.key), JSON.stringify(d));
      if (quiet && JSON.stringify(d) === JSON.stringify(cached)) return;
      if (state.tab === 'mine' && (state.mineCyc || '') === want) { if (quiet) LIVE.keep(() => draw(d, false)); else draw(d, false); }
    } catch (e) {
      if (/NOACCESS|Unknown action/i.test(String(e.message))) { state.mainOff = true; return renderMine(quiet); }   // old Code.gs or no linked ID: the old screen
      if (quiet) throw e;
      if (state.tab === 'mine') draw(cached, false, niceError(e));
    }
  }
  // quiet = background refresh: draws again only when the numbers changed, and keeps the scroll position
  async function renderMine(quiet) {
    quiet = quiet === true;
    scanner.stop();
    state.tab = 'mine'; paintTabs();
    if (mainOk()) return renderMineMain(quiet);
    // Only the person using the phone now (the last Employee ID found on the form, or checked below) is shown,
    // never other people who used the same phone before.
    const mine = getJ(K.mine, []);
    const me = (state.emp && state.emp.id) || get(K.id) || '';
    const ids = me && mine.some(m => m.id === me) ? [me] : [];
    const today = (cfg && cfg.today) || localYmd();
    const f = state.sumF = Object.assign({ from: monthStart(today), to: today }, state.sumF || {}, { id: me });
    const cacheKey = () => sumKey(f.id, f.from, f.to);
    const nameOf = id => { const p = people().find(x => x.id === id); return p ? p.en + (p.kh ? ' · ' + p.kh : '') : ''; };
    const draw = (res, loading, err) => {
      const tt = res && res.totals;
      $('#view').innerHTML = `
        <div class="head2"><h2>${t('សំណើរបស់ខ្ញុំ', 'My requests')}</h2>
          ${ids.length ? `<button type="button" class="btn" id="refresh" ${loading ? 'disabled' : ''}>${loading && res ? '<span class="sp"></span>' : '🔄'} ${t('ផ្ទុកឡើងវិញ', 'Refresh')}</button>` : ''}</div>
        ${ids.length ? `
        <section class="card sumcard">
          <div class="who"><b>${esc(f.id)}</b> ${esc(nameOf(f.id))}</div>
          <div class="field row2" style="margin-top:10px">
            <div><label class="f" for="sFrom">${t('ពីថ្ងៃ', 'From')}</label><input class="in" type="date" id="sFrom" value="${esc(f.from)}" max="${esc(f.to)}"></div>
            <div><label class="f" for="sTo">${t('ដល់ថ្ងៃ', 'To')}</label><input class="in" type="date" id="sTo" value="${esc(f.to)}" min="${esc(f.from)}"></div>
          </div>
          <div class="sumtotal">
            <span>${t('ម៉ោងថែមសរុប', 'Total OT')}</span>
            <b id="sumTotal">${tt ? esc(hoursText(tt.total)) + ` <small>${t('ម៉ោង', 'h')}</small>` : (loading ? '…' : '—')}</b>
            <em>${tt ? esc(tt.count) + ' ' + t('ដង', tt.count === 1 ? 'request' : 'requests') : ''}</em>
          </div>
          ${tt ? `<div class="sumparts">
            <span class="badge approved">✅ ${hoursText(tt.approved)} ${t('ម៉ោង', 'h')}</span>
            <span class="badge pending">⏳ ${hoursText(tt.pending)} ${t('ម៉ោង', 'h')}</span>
            ${tt.recorded ? `<span class="badge recorded">📄 ${hoursText(tt.recorded)} ${t('ម៉ោង', 'h')}</span>` : ''}
            ${tt.rejected ? `<span class="badge rejected">❌ ${hoursText(tt.rejected)} ${t('ម៉ោង', 'h')}</span>` : ''}
          </div>
          <div class="hint">${t('សរុប = បានអនុម័ត + កំពុងរង់ចាំ' + (tt.recorded ? ' + កត់ត្រាមុន' : '') + '។ មិនរាប់សំណើដែលបានបដិសេធទេ។', 'Total = approved + pending' + (tt.recorded ? ' + earlier records' : '') + '. Rejected requests are not counted.')}</div>` : ''}
        </section>
        ${err ? `<div class="alert bad" style="margin:0 0 12px">${esc(err)}</div>` : ''}
        <div class="list">${res && res.items.length ? res.items.map(itemHtml).join('') : `<div class="empty">${loading && !res ? '<div class="spinner" style="margin:20px auto"></div>' : t('គ្មានថែមម៉ោងក្នុងចន្លោះថ្ងៃនេះទេ។', 'No OT in these dates.')}</div>`}</div>`
        : `<div class="empty">${me ? esc(me) + ' · ' + t('មិនទាន់មានសំណើនៅលើទូរស័ព្ទនេះទេ។ ប្រើ «ពិនិត្យសំណើ» ខាងក្រោម។', 'No requests on this phone yet. Use "Check a request" below.') : t('សូមស្វែងរកលេខកាតរបស់អ្នកនៅទំព័រ «ស្នើថ្មី» ឬប្រើ «ពិនិត្យសំណើ» ខាងក្រោម។', 'Find your Employee ID on the New request page, or use "Check a request" below.')}</div>`}
        <section class="card" style="margin-top:16px">
          <h2>🔍 ${t('ពិនិត្យសំណើ', 'Check a request')}</h2>
          <div class="field row2">
            <div><label class="f" for="qId">${t('លេខកាតបុគ្គលិក', 'Employee ID')}</label><input class="in" id="qId" inputmode="numeric" value=""></div>
            <div><label class="f" for="qReq">${t('លេខសំណើ', 'Request ID')}</label><input class="in" id="qReq" placeholder="OT-261010-ABCDE" autocapitalize="characters"></div>
          </div>
          <button type="button" class="btn ok" id="qBtn" style="width:100%">${t('ពិនិត្យ', 'Check')}</button>
          <div class="hint">${t('អ្នកអាចមើលបានតែសំណើរបស់អ្នកប៉ុណ្ណោះ (ត្រូវការទាំងលេខកាត និងលេខសំណើ)។', 'You can only see your own requests (both your Employee ID and the Request ID are needed).')}</div>
        </section>`;
      if ($('#refresh')) $('#refresh').onclick = () => renderMine();
      const onDate = () => {
        const a = $('#sFrom').value, b = $('#sTo').value;
        if (!a || !b) return;
        if (a > b) { toast(t('ថ្ងៃចាប់ផ្តើមត្រូវមុនថ្ងៃបញ្ចប់។', '"From" must be before "To".')); return; }
        if (a === f.from && b === f.to) return;
        f.from = a; f.to = b; renderMine();
      };
      if ($('#sFrom')) { $('#sFrom').onchange = onDate; $('#sTo').onchange = onDate; }
      $('#qBtn').onclick = check;
    };
    redraw = () => draw(getJ(cacheKey(), null), false);
    if (!ids.length) return quiet ? undefined : draw(null, false);
    const cached = getJ(cacheKey(), null);
    if (!quiet) draw(cached, true);
    const key = cacheKey();
    try {
      const res = await fetchSummary(f.id, f.from, f.to);
      if (quiet && JSON.stringify(res) === JSON.stringify(cached)) return;
      if (state.tab === 'mine' && key === cacheKey()) { if (quiet) LIVE.keep(() => draw(res, false)); else draw(res, false); }
    } catch (e) {
      if (quiet) throw e;
      if (state.tab === 'mine' && key === cacheKey()) draw(cached, false, niceError(e));
    }
  }

  function itemHtml(i) {
    return `<div class="item">
      <div class="top"><span class="id">${esc(i.reqId || '—')}</span>${badge(i.status)}</div>
      <div class="meta">📅 <b>${esc(i.dateText || fmtDate(i.date))}</b> · 🕒 ${esc(kmTimes(i.from))} – ${esc(kmTimes(i.to))} · <b>${esc(i.hours)} ${t('ម៉ោង', 'h')}</b></div>
      ${i.reason ? `<div class="meta">${esc(i.reason)}</div>` : ''}
      ${i.status === 'Recorded' ? '' : i.status === 'Approved' || i.status === 'Rejected' ? (i.reviewed ? `<div class="meta">${t('ដោយ', 'By')} <b>${esc(i.reviewed)}</b> · ${esc(i.decided)}</div>` : '') : (i.manager ? `<div class="meta">${t('អ្នកអនុម័ត', 'Approver')}: <b>${esc(i.manager)}</b></div>` : '')}
      ${i.rejectReason ? `<div class="why">${t('មូលហេតុបដិសេធ', 'Rejection reason')}: ${esc(i.rejectReason)}</div>` : ''}
      ${i.status === 'Pending' || i.status === 'Requires Follow-up' ? `<button type="button" class="btn tm-bad" style="margin-top:8px;min-height:40px;font-size:14px" data-cancel="${esc(i.reqId)}">🚫 ${t('លុបចោលសំណើ', 'Cancel OT')}</button>` : ''}
    </div>`;
  }

  // Cancel a request nobody has decided yet (tap twice)
  document.addEventListener('click', async ev => {
    const b = ev.target.closest && ev.target.closest('[data-cancel]');
    if (!b) return;
    if (!b.dataset.sure) {
      b.dataset.sure = '1'; b.textContent = t('ចុចម្តងទៀតដើម្បីលុបចោល', 'Tap again to cancel');
      setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = '🚫 ' + t('លុបចោលសំណើ', 'Cancel OT'); } }, 4000);
      return;
    }
    b.disabled = true;
    try {
      await api('cancel', { id: (state.sumF || {}).id || '', requestId: b.dataset.cancel });
      toast(t('បានលុបចោលសំណើ។', 'Request cancelled.'));
      renderMine();
    } catch (e) { b.disabled = false; toast(e.message); }
  });

  async function check() {
    const id = $('#qId').value.trim(), req = $('#qReq').value.trim().toUpperCase();
    if (!id || !/^OT-\d{6}-[A-Z0-9]{5}$/.test(req)) { toast(t('សូមបញ្ចូលលេខកាត និងលេខសំណើឲ្យត្រឹមត្រូវ។', 'Enter your Employee ID and a valid Request ID.')); return; }
    $('#qBtn').disabled = true;
    try {
      const r = await api('status', { id, requests: [req] });
      if (!r.items.length) { toast(t('រកមិនឃើញសំណើនេះសម្រាប់លេខកាតនេះទេ។', 'No request with that ID for this Employee ID.')); return; }
      remember(id, req);
      set(K.id, id); if (state.emp && state.emp.id !== id) state.emp = null;
      const items = getJ(K.items, []).filter(x => x.reqId !== req).concat(r.items);
      set(K.items, JSON.stringify(items));
      renderMine();
    } catch (e) { toast(niceError(e)); }
    finally { if ($('#qBtn')) $('#qBtn').disabled = false; }
  }

  // ---------- start menu (Kim, 30 Oct 2026): Overtime | Sign up as OT approver (+ My info, My Team: team.js) ----------
  function openForm() { if (state.tab !== 'new') state.scanned = false; renderNew(); if (get(K.id) && !state.emp) pick(get(K.id)); }
  function renderMenu() {
    state.tab = 'menu'; paintTabs(); redraw = renderMenu; stopSignupPoll();
    $('#view').innerHTML = `
      <div class="menu2">
        <button type="button" class="mtile" id="mOt"><span class="mi">⏱️</span><b>${t('ថែមម៉ោង', 'Overtime')}</b>
          <small>${t('ស្កេន QR របស់ផ្នែក ហើយស្នើសុំថែមម៉ោង', 'Scan your department QR and request OT')}</small></button>
        <button type="button" class="mtile" id="mSign"><span class="mi">📲</span><b>${t('ចុះឈ្មោះជាអ្នកអនុម័ត OT', 'Sign up as OT approver')}</b>
          <small>${t('សម្រាប់ប្រធានផ្នែក៖ ភ្ជាប់ Telegram ដើម្បីអនុម័តថែមម៉ោង', 'For line managers: link your Telegram to approve OT')}</small></button>
        <button type="button" class="mtile" id="mMine"><span class="mi">📋</span><b>${t('សំណើ OT របស់ខ្ញុំ', 'My OT requests')}</b>
          <small>${t('មើលស្ថានភាពសំណើថែមម៉ោងរបស់អ្នក', 'See the status of your OT requests')}</small></button>
      </div>`;
    $('#mOt').onclick = openForm;
    $('#mMine').onclick = () => renderMine();
    $('#mSign').onclick = () => renderSignup();
    if (window.OT_TEAM && OT_TEAM.isApprover() === false) $('#mSign').remove();   // only listed approvers (Kim, 11 Dec 2026)
    // My info (everyone) and My Team (supervisors and admins): team.js (Kim, 26 Nov 2026)
    if (window.OT_TEAM) OT_TEAM.tiles($('.menu2'), { back: renderMenu, onMenu: () => state.tab === 'menu',
      enter: fn => { stopSignupPoll(); state.tab = 'team'; paintTabs(); redraw = fn; } });
    // Dashboard, Report and Setting (admins only): admin.js (Kim, 27 Nov 2026)
    if (window.OT_ADMIN) OT_ADMIN.tiles($('.menu2'), { back: renderMenu, onMenu: () => state.tab === 'menu', onAdmin: () => state.tab === 'admin',
      enter: fn => { stopSignupPoll(); state.tab = 'admin'; paintTabs(); redraw = fn; } });
    // Monthly cycle: manager summary, HR check and print-out (Kim, 29 Nov 2026)
    if (window.OT_PLAN) OT_PLAN.tiles($('.menu2'), { back: renderMenu, onMenu: () => state.tab === 'menu', onAdmin: () => state.tab === 'admin',
      enter: fn => { stopSignupPoll(); state.tab = 'admin'; paintTabs(); redraw = fn; } });
    if (window.OT_MONTH) OT_MONTH.tiles($('.menu2'), { back: renderMenu, onMenu: () => state.tab === 'menu', onAdmin: () => state.tab === 'admin',
      enter: fn => { stopSignupPoll(); state.tab = 'admin'; paintTabs(); redraw = fn; } });
    // Sidebar groups (Kim, 29 Nov 2026): each tile belongs to one group; the sidebar shows the group chosen
    const box = $('.menu2');
    if (window.MutationObserver) { if (menuObs) menuObs.disconnect(); menuObs = new MutationObserver(applyGroups); menuObs.observe(box, { childList: true }); }
    applyGroups();
  }
  let menuObs = null;
  const GROUP_OF = ['mOt', 'mMine', 'mMonth', 'mPlan', 'mSign', 'mInfo', 'mRes', 'mNew', 'mVac', 'mDash', 'mReport', 'mSetting', 'mCheck'];
  const GROUP_NO = { mOt: 1, mMine: 1, mMonth: 1, mPlan: 1, mSign: 1, mInfo: 2, mRes: 6, mNew: 6, mVac: 6, mDash: 5, mReport: 5, mSetting: 3, mCheck: 4 };   // 1 My OT, 2 Profile, 6 Staff Movement
  function applyGroups() {
    const box = $('.menu2'); if (!box) return;
    const have = {};
    box.querySelectorAll('.mtile').forEach(b => { const g = GROUP_NO[b.id] || 1; have[g] = true; b.style.order = GROUP_OF.indexOf(b.id); b.hidden = g !== state.group; });
    if (!have[state.group]) { state.group = 1; box.querySelectorAll('.mtile').forEach(b => { b.hidden = (GROUP_NO[b.id] || 1) !== 1; }); }
    document.querySelectorAll('.tab[data-grp]').forEach(b => { b.hidden = !have[+b.dataset.grp]; b.classList.toggle('on', +b.dataset.grp === state.group); });
  }

  // Sign up as OT approver: type your Line Manager ID, open Telegram, press Start. The bot saves the chat ID and
  // username in "OT Approvers"; this screen watches for it and shows what was saved. No list of names is shown (Kim, 30 Oct 2026).
  const su = { id: '', err: '', job: null, status: null, timer: 0, until: 0 };
  function stopSignupPoll() { clearTimeout(su.timer); su.timer = 0; }
  function renderSignup() {
    state.tab = 'signup'; paintTabs(); redraw = renderSignup;
    const back = `<button type="button" class="btn back" id="suBack">← ${t('ត្រឡប់', 'Back')}</button>`;
    if (su.job && !su.job.loading) return renderSignupJob(back);
    const busy = !!(su.job && su.job.loading);
    // Signed in on the home menu: the ID is filled in and greyed out, so the manager just taps Search (Kim, 30 Oct 2026).
    const me = getJ('steel_me', null), myId = me && /^\d{6}$/.test(String(me.id || '')) ? String(me.id) : '';
    if (myId) su.id = myId;
    $('#view').innerHTML = `${back}
      <section class="card">
        <h2><span class="n">1</span>${t('លេខកាតសំគាល់ខ្លួនបុគ្គលិក', 'Employee ID')}</h2>
        <div class="idrow">
          <input class="in${su.err ? ' err' : ''}${myId ? ' locked' : ''}" id="suId" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="${esc(t('ឧ. 123456', 'e.g. 123456'))}" value="${esc(su.id)}" ${myId ? 'readonly aria-readonly="true"' : ''}>
          <button type="button" class="btn ok" id="suFind" ${busy ? 'disabled' : ''}>${busy ? '<span class="sp"></span>' : '🔎'} ${t('ស្វែងរក', 'Search')}</button>
        </div>
        ${myId ? `<div class="hint">🔒 ${t('លេខកាតរបស់អ្នក (បានចូលគណនី)។ ចុចស្វែងរក។', 'Your ID (signed in). Tap Search.')}</div>` : ''}
        ${su.err ? `<p class="msg-err" role="alert">${esc(su.err)}</p>` : ''}
      </section>`;
    const inp = $('#suId');
    const go = () => { su.id = inp.value.trim(); startSignup(su.id); };
    $('#suFind').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    $('#suBack').onclick = () => { su.err = ''; renderMenu(); };
  }
  async function startSignup(id) {
    if (!/^\d{6}$/.test(id)) { su.err = t('សុំបញ្ចូលលេខកាត៦ខ្ទង់។', 'Please enter your 6-digit ID.'); return renderSignup(); }
    su.err = ''; su.job = { loading: true }; su.status = null; renderSignup();
    try { su.job = await api('signup', { id }); su.until = Date.now() + 14 * 60000; pollSignup(); }
    catch (e) {
      su.job = null;
      su.err = e.code === 'NOTFOUND' ? t('រកមិនឃើញ៖ លេខកាតនេះមិនមែនជាប្រធានផ្នែកទេ។ សូមប្រាប់ Admin។', 'Not found: this ID is not a line manager. Please ask the admin.')
        : e.code === 'NOTAPPROVER' ? t('មានតែអ្នកដែលមានឈ្មោះក្នុងជួរ OT Approver ទេដែលអាចចុះឈ្មោះបាន។ សូមប្រាប់ HR។', 'Only people named in the OT Approver column can sign up. Please ask HR.')
        : /unknown action|manager/i.test(e.message) && !e.code ? t('Admin ត្រូវធ្វើបច្ចុប្បន្នភាព OT script ជាមុនសិន។', 'The admin needs to update the OT script first.')
        : niceError(e);
    }
    if (state.tab === 'signup') renderSignup();
  }
  function pollSignup(ms) {
    stopSignupPoll();
    su.timer = setTimeout(async () => {
      if (state.tab !== 'signup' || !su.job || !su.job.code) return;
      if (Date.now() > su.until) { su.status = { expired: true }; return renderSignup(); }
      try { su.status = await api('signupStatus', { code: su.job.code }); } catch (e) { /* try again */ }
      const st = su.status || {};
      if (st.ok || st.err || st.expired) { return renderSignup(); }
      pollSignup();
    }, ms == null ? 2500 : ms);
  }
  function renderSignupJob(back) {
    const j = su.job, st = su.status || {};
    const again = `<button type="button" class="btn big" id="suAgain">${t('ព្យាយាមម្តងទៀត', 'Try again')}</button>`;
    let body;
    if (j.loading) body = '<div class="spinner" aria-label="Loading"></div>';
    else if (st.ok) body = `
      <div class="alert ok">✅ ${t('បានចុះឈ្មោះរួចរាល់! សំណើថែមម៉ោងពីក្រុមរបស់អ្នកនឹងផ្ញើមក Telegram នេះ។', 'Signed up! OT requests from your team will come to this Telegram.')}</div>
      <div class="sudone">
        <div><small>${t('ឈ្មោះ', 'Name')}</small><b>${esc(j.manager)}</b></div>
        <div><small>Telegram</small><b>${esc(st.tgName || '—')}</b></div>
        <div><small>Username</small><b>${esc(st.username || '—')}</b></div>
        <div><small>Chat ID</small><b>${esc(st.chatId)}</b></div>
      </div>`;
    else if (st.err) body = `<div class="alert bad" role="alert">❌ ${st.err === 'MISMATCH'
      ? esc(t('Telegram នេះមិនត្រូវនឹងគណនីក្នុង Sheet (' + st.expect + ') ទេ។ សូមប្រើ Telegram នោះ ឬប្រាប់ Admin ឱ្យកែ។', 'This Telegram is not the one in the sheet (' + st.expect + '). Use that Telegram, or ask the admin to correct it.'))
      : st.err === 'TAKEN' ? t('ឈ្មោះនេះបានចុះឈ្មោះជាមួយ Telegram ផ្សេងរួចហើយ។ សូមប្រាប់ Admin។', 'This name is already signed up with another Telegram. Please ask the admin.')
      : esc(st.err)}</div>${again}`;
    else if (st.expired) body = `<div class="alert warn">${t('តំណផុតកំណត់ហើយ។ សូមព្យាយាមម្តងទៀត។', 'The link has expired. Please try again.')}</div>${again}`;
    else body = `
      <p class="hint">${t('ចុចប៊ូតុងខាងក្រោម ដើម្បីបើក Telegram រួចចុច <b>Start</b>។ បន្ទាប់មកត្រឡប់មកទីនេះវិញ។', 'Tap the button below to open Telegram, then press <b>Start</b>. Then come back here.')}</p>
      <a class="btn ok big" id="suTg" href="${esc(j.link)}" target="_blank" rel="noopener">📲 ${t('បើក Telegram', 'Open Telegram')}</a>
      <p class="hint center suwait"><span class="sp"></span> ${t('កំពុងរង់ចាំអ្នកចុច Start…', 'Waiting for you to press Start…')}</p>
      ${j.ready ? `<div class="alert warn">${t('ឈ្មោះនេះបានចុះឈ្មោះរួចហើយ។ ចុះឈ្មោះម្តងទៀតតែពី Telegram ដដែលប៉ុណ្ណោះ។', 'This name is already signed up. Sign up again only from the same Telegram.')}</div>` : ''}`;
    $('#view').innerHTML = `${back}
      <section class="card">
        <h2><span class="n">2</span>${esc(j.manager)}</h2>
        ${body}
      </section>`;
    $('#suBack').onclick = () => { su.job = null; stopSignupPoll(); renderSignup(); };
    if ($('#suAgain')) $('#suAgain').onclick = () => { su.job = null; su.status = null; renderSignup(); };
  }
  // Coming back from Telegram: check at once instead of waiting for the next tick.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.tab === 'signup' && su.timer) pollSignup(0); });

  // ---------- chrome ----------
  // ‹ Back / › Next in the bar (Kim, 9 Dec 2026): each screen (menu, new request, my requests, sign-up, team and admin; a Back/Next to a team or admin page shows the
  // menu) is a history step, so Back returns to the previous screen and Next goes forward again.
  let navTab = null, navPop = false;
  const navKey = tb => tb || 'menu';
  function navPush() {
    if (navPop) return;
    const k = navKey(state.tab); if (k === navTab) return;
    try { if (navTab === null) history.replaceState({ ot: k }, ''); else history.pushState({ ot: k }, ''); } catch (e) { /* old phone */ }
    navTab = k;
  }
  window.addEventListener('popstate', e => {
    const k = e.state && e.state.ot; if (!k || k === navKey(state.tab)) { navTab = k || navTab; return; }
    navPop = true; navTab = k;
    try { stopSignupPoll(); (k === 'new' ? () => renderNew(true) : k === 'mine' ? () => renderMine() : k === 'signup' ? renderSignup : renderMenu)(); navTab = navKey(state.tab); } finally { navPop = false; }
  });
  function paintTabs() {
    document.querySelectorAll('.tab[data-grp]').forEach(b => b.classList.toggle('on', +b.dataset.grp === state.group));
    navPush();
    $('#view').classList.toggle('oa-wide', state.tab === 'admin');   // admin tables use the full width on a PC
    document.querySelectorAll('[data-km]').forEach(el => { el.textContent = t(el.dataset.km, el.dataset.en); });
    $('#sub').textContent = t('ស្នើសុំថែមម៉ោង', 'OT request');
    document.title = t('ថែមម៉ោង', 'Overtime');
    $('#title').textContent = t('ថែមម៉ោង', 'Overtime');
    $('#themeBtn').title = t('ពន្លឺ / ងងឹត', 'Light / Dark');
    if (DEMO) { $('#demo').hidden = false; $('#demo').textContent = t('DEMO · ទិន្នន័យមិនត្រូវបានរក្សាទុក ហើយមិនផ្ញើ Telegram ទេ', 'DEMO · nothing is saved and no Telegram message is sent'); }
  }
  // Each tab remembers the screen you were in (Kim, 12 Dec 2026): switching away and back returns to it, not to the menu. Clicking the tab you are already on goes to its menu.
  const GR = {};
  document.querySelectorAll('.tab[data-grp]').forEach(b => b.onclick = () => {
    stopSignupPoll();
    const g = +b.dataset.grp;
    if (g !== state.group && state.tab !== 'menu' && state.tab !== 'new') GR[state.group] = { tab: state.tab, redraw };
    const m = g !== state.group ? GR[g] : null;
    GR[g] = null;
    state.group = g;
    if (m && typeof m.redraw === 'function') { state.tab = m.tab; paintTabs(); redraw = m.redraw; m.redraw(); return; }
    renderMenu();
  });

  const prefersDark = () => window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  function paintTheme() { const th = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light'); $('#themeBtn').textContent = th === 'dark' ? '☀️' : '🌙'; }
  $('#themeBtn').onclick = () => {
    const now = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light');
    const next = now === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next); set('fr_theme', next); paintTheme();
  };
  paintTheme();
  if (window.LANG) { LANG.button($('#langBtn')); LANG.onChange(() => { paintTabs(); redraw(); }); }

  // ---------- demo backend (no API URL yet) ----------
  function demo(action, p) {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const EMP = {
      100027: { id: '100027', en: 'TOUCH E', kh: 'ទូច អេ', manager: 'Kim Sopheakdey', ready: true, shift: 'Shift 1', shiftTime: '7:00 AM to 4:00 PM', otStart: '16:00', driver: true },
      100037: { id: '100037', en: 'KANG VANNA', kh: 'កាំង វណ្ណា', manager: 'Kim Sopheakdey', ready: true, shift: 'Shift 3', shiftTime: '12:00 PM to 4:00 AM', otStart: '04:00' },
      100022: { id: '100022', en: 'SENG VICHEA', kh: '', manager: 'Kim Sopheakdey', ready: false },
    };
    const db = getJ('ot_demo_db', {});
    return wait(350).then(() => {
      if (action === 'config') return { shifts: [{ name: 'Shift 1', time: '7:00 AM – 4:00 PM', otStart: '16:00', otFrom: '07:00' }, { name: 'Shift 2', time: '4:00 PM – 12:00 AM', otStart: '00:00', otFrom: '16:00' }, { name: 'Shift 3', time: '12:00 AM – 8:00 AM', otStart: '08:00', otFrom: '00:00' }], workMode: 'actual', breakMin: 0, noQrRoles: ['driver'], timeMode: 'auto', serverNow: Date.now(), maxAutoHours: 16, needDept: true, reasons: ['ធ្វើការថ្ងៃបុណ្យ...', 'រៀបចំទំនិញសម្រាប់ដឹកជញ្ជូន...'], overnight: true, needGps: false, maxHours: null, maxPast: 7, today: localYmd(),
        holidays: [{ date: '2026-10-10', en: 'Phcum Ben Festival', kh: 'ពិធីបុណ្យភ្ជុំបិណ្ឌ' }, { date: '2026-10-15', en: "Commemoration Day of King's Father", kh: 'ទិវាប្រារព្ធពិធីគោរពព្រះវិញ្ញាណក្ខន្ធ ព្រះករុណា ព្រះបាទសម្តេចព្រះ នរោត្តម សីហនុ' }], list: p.withEmployees ? Object.values(EMP) : undefined };
      if (action === 'dept') { const c = String(p.code || '').replace(/^.*[?&]d=/, '').toUpperCase(); if (c !== 'D-DEMO01') throw Object.assign(new Error('Wrong QR code.'), { code: 'BAD_QR' }); return { code: c, name: 'Warehouse (demo)' }; }
      if (action === 'employees') return { list: Object.values(EMP) };
      if (action === 'signup') { const m = { 107598: 'KIM SOPHEAKDEY', 100825: 'ENG SONGPHLY' }[p.id]; if (!m) throw Object.assign(new Error('This ID is not a line manager.'), { code: 'NOTFOUND' }); return { code: 'DEMO', link: 'https://t.me/', manager: m, ready: false }; }
      if (action === 'signupStatus') { const n = +(get('ot_demo_su') || 0) + 1; set('ot_demo_su', n > 2 ? null : String(n)); return n > 2 ? { ok: true, username: '@demo_manager', tgName: 'Demo Manager', chatId: '123456789' } : {}; }
      if (action === 'plates') return { date: p.date, scale: [], trucks: ['3C-4266', '3B-1180', '3A-1234', '2AB-5566'] };
      if (action === 'lookup') { const e = EMP[p.id]; if (!e) throw Object.assign(new Error('Employee ID not found.'), { code: 'NOTFOUND' }); return e; }
      if (action === 'submit') {
        if (db['k_' + p.key]) return { reqId: db['k_' + p.key], status: 'Pending', repeated: true };
        const e = EMP[p.id];
        const reqId = 'OT-' + localYmd().slice(2).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 7).toUpperCase().replace(/[^A-Z0-9]/g, 'X').padEnd(5, 'X');
        const c = calc(p.start, p.end, true);
        db['k_' + p.key] = reqId;
        db[reqId] = { reqId, id: p.id, status: e.ready ? 'Pending' : 'Requires Follow-up', date: p.date, from: h12(p.start), to: h12(p.end), hours: c.hours, reason: p.reason, manager: e.manager };
        set('ot_demo_db', JSON.stringify(db));
        return { reqId, status: db[reqId].status, manager: e.manager };
      }
      if (action === 'summary') {
        const items = Object.keys(db).filter(k => /^OT-/.test(k)).map(k => db[k]).filter(x => x.id === p.id && x.date >= p.from && x.date <= p.to);
        const tt = { approved: 0, pending: 0, rejected: 0, recorded: 0, total: 0, count: 0 };
        items.forEach(x => { const k = x.status === 'Approved' ? 'approved' : x.status === 'Rejected' ? 'rejected' : 'pending'; tt[k] += x.hours; if (k !== 'rejected') { tt.total += x.hours; tt.count++; } });
        return { totals: tt, items };
      }
      if (action === 'status') return { items: (p.requests || []).map(r => db[r]).filter(x => x && x.id === p.id) };
      throw new Error('Unknown action');
    });
  }

  // ---------- start ----------
  // Opened from the printed QR with the phone camera: check that code, then tidy the address bar.
  const urlDept = new URLSearchParams(location.search).get('d');
  if (urlDept) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* old phone */ } }
  // Opened from the home menu: the two-choice menu. Opened from a QR scan: straight to the form.
  if (urlDept) { resetForm(); renderNew(); checkDept(urlDept, true); } else renderMenu();
  loadConfig();
  loadPeople();
  if (urlDept && get(K.id) && !state.emp) pick(get(K.id));
  setTimeout(preloadSummary, 1500);
  setTimeout(() => { if (mainOk()) mineGet('', false).then(d => { set(mineKey(''), JSON.stringify(d)); set(mineKey(d.cycle.key), JSON.stringify(d)); }).catch(() => { /* shown when the tab opens */ }); }, 800);   // My OT opens with fresh numbers   // My requests then opens with fresh numbers
  // My requests refreshes in the background every minute, so approvals show without pressing Refresh
})();
