/**
 * Delivery Journey: business rules with no Google services in them.
 * The same file runs inside Apps Script and in Node tests (delivery-src/test), so keep it plain JavaScript.
 *
 * Words used here:
 *   trip   = one truck journey, started by a Gate In, identified by its Trip ID ("Master Trip ID" in Time Log)
 *   DN     = one delivery note; it can ride on several trips and trucks
 *   row    = one Time Log record = one event (Key No. is unique on every row this app writes)
 */

// Kim (23 Nov 2026): new rows are numbered like the 9-step flow (៣.ចាប់ផ្តើម ឡើងទំនិញ …); old = the text older rows and
// the Type Record tab still carry, read the same way.
// The journey events exactly as the Type Record sheet and Time Log spell them (the ៤ event has a double ់ in
// the real data, kept on purpose). scope: trip = one row per event; dn = one row per DN it is about.
const EVENTS = [
  { code: 1, key: 'gate_in', kh: '១.ចូលថ្លឹង', en: 'Gate In', scope: 'trip' },
  { code: 2, key: 'pickup_arrive', kh: '២.ដល់កន្លែងចែកបុង', en: 'Arrival-Pickup DN', scope: 'dn' },
  { code: 3, key: 'pickup_depart', kh: '៣.ចេញពីកន្លែងចែកបុង', en: 'Departure-Pickup DN', scope: 'trip' },
  { code: 4, key: 'wh_arrive', kh: '២.ដល់ឃ្លាំង', old: '៤.ដល់់ឃ្លាំង', en: 'Arrival-Loading Area', scope: 'trip' },
  { code: 5, key: 'load_start', kh: '៣.ចាប់ផ្តើម ឡើងទំនិញ', old: '៥.ចាប់ផ្តើម ឡើងទំនិញ', en: 'Start Loading', scope: 'trip' },
  { code: 6, key: 'load_end', kh: '៤.ឡើងទំនិញ រួចរាល់', old: '៦.ឡើងទំនិញ រួចរាល់', en: 'End Loading', scope: 'trip' },
  { code: 7, key: 'gate_out', kh: '៥.ចេញពីកន្លែងថ្លឹង', old: '៧.ចេញពីកន្លែងថ្លឹង', en: 'Gate Out', scope: 'trip' },
  { code: 8, key: 'arrive_dest', kh: '៦.មកដល់ទីតាំងទំលាក់', old: '៨.មកដល់ទីតាំងទំលាក់', en: 'Arrival Destination', scope: 'dn' },
  { code: 9, key: 'delivered', kh: '៩.បានប្រគល់ទំនិញ', en: 'Delivered', scope: 'dn' },
  { code: 10, key: 'canceled', kh: 'x.លុបចោលការដឹកជញ្ជូន', en: 'Canceled', scope: 'any' },
  { code: 11, key: 'failed', kh: 'x.ការដឹកជញ្ជូនបរាជ័យ', en: 'Delivery Failed', scope: 'dn' },
  // Kim's 9-step flow (20 Nov 2026): unloading at the customer, recorded per DN by the driver.
  { code: 12, key: 'unload_start', kh: '៧.ចាប់ផ្តើមទំលាក់ទំនិញ', old: '១០.ចាប់ផ្តើមទំលាក់ទំនិញ', en: 'Start Unloading', scope: 'dn' },
  { code: 13, key: 'unload_end', kh: '៨.ទំលាក់ទំនិញរួចរាល់', old: '១១.ទំលាក់ទំនិញរួចរាល់', en: 'Finish Unloading', scope: 'dn' },
];

/**
 * Kim's 9-step flow (20 Nov 2026), as shown on the phone. The pickup-DN steps (2, 3) are dropped; Gate In and Gate Out
 * come from the Truck Scale; steps 3–4 repeat for each warehouse; steps 6–9 are per DN. The Time Log keeps the codes above.
 */
const FLOW = [
  { n: 1, code: 1, by: 'scale' }, { n: 2, code: 4, by: 'warehouse' }, { n: 3, code: 5, by: 'warehouse' }, { n: 4, code: 6, by: 'warehouse' },
  { n: 5, code: 7, by: 'scale' }, { n: 6, code: 8, by: 'driver' }, { n: 7, code: 12, by: 'driver' }, { n: 8, code: 13, by: 'driver' },
  { n: 9, code: 9, by: 'driver' },
];
/** Recorder groups for events the Type Record tab may not list yet (warehouse ៣, trucks ៤ ៥ ៦). */
const DEFAULT_ALLOWED = { 4: '៣', 5: '៣', 6: '៣', 8: '៤|៥|៦', 9: '៤|៥|៦', 11: '៤|៥|៦', 12: '៤|៥|៦', 13: '៤|៥|៦' };
const EV = {};
EVENTS.forEach(e => { EV[e.key] = e; EV[e.code] = e; });

/** Event code from the Khmer text in a Time Log row ('' or unknown text = 0). Tolerates the ់ typo either way. */
function eventCode(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return 0;
  for (const e of EVENTS) if (e.kh === s || e.old === s) return e.code;
  const loose = s.replace(/់+/g, '់').replace(/\s+/g, '');
  const norm = x => String(x || '').replace(/់+/g, '់').replace(/\s+/g, '');
  for (const e of EVENTS) if (norm(e.kh) === loose || (e.old && norm(e.old) === loose)) return e.code;
  return 0;
}

// Truck journey status, written in Khmer to Trips > Trip Status (Kim, 11 Oct 2026). en is for the English screen.
const STAGES = {
  waiting: { kh: 'រង់ចាំដំណើរការបន្ទាប់', en: 'Waiting for next process' },
  at_pickup: { kh: 'នៅកន្លែងចែកបុង', en: 'At Pickup' },
  departed_pickup: { kh: 'ចេញពីកន្លែងចែកបុង', en: 'Departed Pickup' },
  at_loading: { kh: 'នៅកន្លែងឡើងទំនិញ', en: 'At Loading Area' },
  loading: { kh: 'កំពុងឡើងទំនិញ', en: 'Loading' },
  loaded: { kh: 'ឡើងទំនិញរួចរាល់', en: 'Loading Completed' },
  on_delivery: { kh: 'កំពុងដឹកជញ្ជូន', en: 'On Delivery' },
  at_customer: { kh: 'នៅទីតាំងអតិថិជន', en: 'At Customer' },
  completed: { kh: 'បានបញ្ចប់', en: 'Completed' },
  canceled: { kh: 'បានលុបចោល', en: 'Canceled' },
};
const STAGE_BY_EVENT = { 1: 'waiting', 2: 'at_pickup', 3: 'departed_pickup', 4: 'at_loading', 5: 'loading', 6: 'loaded', 7: 'on_delivery' };

// Status of one DN, calculated (the "Status of Delivery" column stays blank on purpose).
const DN_STATUS = {
  not_started: { kh: 'មិនទាន់ចាប់ផ្តើម', en: 'Not Started' },
  in_progress: { kh: 'កំពុងដំណើរការ', en: 'In Progress' },
  partial: { kh: 'បានប្រគល់ខ្លះ', en: 'Partially Delivered' },
  delivered: { kh: 'បានប្រគល់', en: 'Delivered' },
  failed: { kh: 'ប្រគល់មិនបាន', en: 'Delivery Failed' },
  canceled: { kh: 'បានលុបចោល', en: 'Canceled' },
};

// What a DN is doing on one trip.
const LEG = {
  picked: { kh: 'បានយកបុង', en: 'Picked up' },
  at_customer: { kh: 'នៅទីតាំងអតិថិជន', en: 'At customer' },
  unloading: { kh: 'កំពុងទំលាក់ទំនិញ', en: 'Unloading' },
  unloaded: { kh: 'ទំលាក់ទំនិញរួចរាល់', en: 'Unloaded' },
  delivered: { kh: 'បានប្រគល់', en: 'Delivered' },
  failed: { kh: 'ប្រគល់មិនបាន', en: 'Failed' },
  canceled: { kh: 'បានលុបចោល', en: 'Canceled' },
  moved: { kh: 'ប្រគល់តាមជើងផ្សេង', en: 'Delivered on another trip' },
};
const LEG_DONE = { delivered: 1, failed: 1, canceled: 1, moved: 1 };
const AT_CUSTOMER = { at_customer: 1, unloading: 1, unloaded: 1 };

const ROUND_WORD = 'ជើងទី​ ';   // as in Delivery Plan and Time Log: "ជើងទី​ 1"
const roundText = n => ROUND_WORD + n;
const roundNumber = s => { const m = String(s || '').match(/(\d+)\s*$/); return m ? +m[1] : 0; };

const normDn = v => String(v == null ? '' : v).replace(/\.0+$/, '').replace(/\s+/g, '').toUpperCase();
const normPlate = v => String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, '');

/**
 * Builds the state of one trip from its Time Log rows.
 * row = { key, code, dn, cust, time (ms), kg, mode ('Final'|'Partial'|''), plate, driver }
 * doneElsewhere = { dn: true } for DNs already fully delivered (on any trip): a DN still open on this trip
 * but delivered by another truck or round shows as "Delivered on another trip", so this trip can finish
 * without ever saying the DN was delivered here.
 */
function tripState(rows, doneElsewhere) {
  rows = rows.slice().sort((a, b) => a.time - b.time || a.seq - b.seq);
  const out = { gateIn: null, gateOut: null, canceled: false, dns: {}, last: null, lastProgress: 0, lastLoad: 0, wh: '', events: rows.length };
  const startDns = { list: [], closed: false };
  rows.forEach(r => {
    if (r.code === 1 && out.gateIn == null) out.gateIn = r.time;
    if (r.code === 7 && out.gateOut == null) out.gateOut = r.time;
    if (r.code === 10 && !r.dn) out.canceled = true;
    if (r.code >= 1 && r.code <= 7 && r.code !== 2) out.lastProgress = Math.max(out.lastProgress, r.code);
    if (r.code === 2) out.lastProgress = Math.max(out.lastProgress, 2);
    if (r.code >= 4 && r.code <= 6) { out.lastLoad = r.code; if (r.wh) out.wh = r.wh; }
    // End Loading carries the warehouse's total kg (22 Nov 2026): it counts for the first DN started at that warehouse.
    if (r.code === 5 && r.dn) { if (startDns.closed) { startDns.list = []; startDns.closed = false; } startDns.list.push(r.dn); }
    if (r.code === 6) {
      const split = /\[kg ([^\]]+)\]/.exec(String(r.remark || ''));   // per-DN kg (15 Dec 2026)
      if (split) split[1].split(';').forEach(x => { const a = x.split('='), d = out.dns[a[0]]; if (d && Number(a[1]) > 0) { d.loadKg = (d.loadKg || 0) + Number(a[1]); d.dnKg = Number(a[1]); } });
      else if (!r.dn && r.kg && startDns.list.length && out.dns[startDns.list[0]]) out.dns[startDns.list[0]].loadKg = (out.dns[startDns.list[0]].loadKg || 0) + Number(r.kg);
      startDns.closed = true;
    }
    // Gate Out from the Scale before 27 Nov 2026 kept its DNs only in the remark ("⚖️ WB-… · DN a, b"): when no
    // warehouse recorded Start Loading, those DNs still count as on the truck so the driver can scan them.
    if (r.code === 7 && !r.dn && /^⚖️/.test(String(r.remark || ''))) {
      const m = String(r.remark).match(/DN ([0-9A-Z, -]+)$/);
      if (m) m[1].split(',').map(normDn).filter(x => /^[0-9A-Z-]{4,20}$/.test(x)).forEach(x => { if (!out.dns[x]) out.dns[x] = { dn: x, cust: '', leg: 'picked', kg: 0, final: false, time: r.time }; });
    }
    if (r.dn) {
      const d = out.dns[r.dn] || (out.dns[r.dn] = { dn: r.dn, cust: '', leg: 'picked', kg: 0, final: false, time: r.time });
      if (r.cust) d.cust = r.cust;
      if (r.code === 8 && !LEG_DONE[d.leg] && !AT_CUSTOMER[d.leg]) d.leg = 'at_customer';
      if (r.code === 12 && !LEG_DONE[d.leg]) d.leg = 'unloading';
      if (r.code === 13 && !LEG_DONE[d.leg]) d.leg = 'unloaded';
      if (r.code === 5 && r.kg) d.loadKg = (d.loadKg || 0) + Number(r.kg);
      if (r.code === 9) { d.leg = 'delivered'; d.kg += Number(r.kg) || 0; if (r.mode === 'Final') d.final = true; d.time = r.time; }
      if (r.code === 11) { d.leg = 'failed'; d.time = r.time; }
      if (r.code === 10) { d.leg = 'canceled'; d.time = r.time; }
    }
    out.last = r;
  });
  const dnList = Object.keys(out.dns).map(k => out.dns[k]);
  dnList.forEach(d => { if (!LEG_DONE[d.leg] && doneElsewhere && doneElsewhere[d.dn]) d.leg = 'moved'; });
  const open = dnList.filter(d => !LEG_DONE[d.leg]);
  let stage;
  if (out.canceled) stage = 'canceled';
  else if (out.gateOut != null && dnList.length && !open.length) stage = 'completed';
  else if (open.some(d => AT_CUSTOMER[d.leg])) stage = 'at_customer';
  else if (out.gateOut != null) stage = 'on_delivery';
  else stage = STAGE_BY_EVENT[out.lastProgress] || 'waiting';
  out.stage = stage;
  out.closed = stage === 'completed' || stage === 'canceled';
  out.dnList = dnList;
  out.openDns = open.map(d => d.dn);
  return out;
}

/**
 * Overall status of one DN from every trip it rode on.
 * legs = [{ tripId, leg, kg, final, time }], planKg = weight in Delivery Plan (0 = unknown).
 * Delivered when the delivered kg reach the plan weight, or when a Delivered step without a weight was marked
 * "the whole DN / last part" (Form Mode = Final). Anything less is Partially Delivered.
 */
function dnStatus(legs, planKg) {
  planKg = Number(planKg) || 0;
  if (!legs.length) return { status: 'not_started', kg: 0, planKg: planKg, openTrips: [] };
  const delivered = legs.filter(l => l.leg === 'delivered');
  const kg = delivered.reduce((s, l) => s + (Number(l.kg) || 0), 0);
  const openTrips = legs.filter(l => !LEG_DONE[l.leg]).map(l => l.tripId);
  let status;
  if (delivered.length) {
    // Weight decides when it is known (plan weight and delivered kg typed); a "whole DN / last part" tick
    // without a weight finishes the DN on its own (Kim's answer C).
    const tickOnly = delivered.some(l => l.final && !(planKg > 0 && Number(l.kg) > 0));
    const full = tickOnly || (planKg > 0 ? kg >= planKg * 0.995 : false);
    status = full ? 'delivered' : 'partial';
  } else if (openTrips.length) status = 'in_progress';
  else {
    const latest = legs.slice().sort((a, b) => b.time - a.time)[0];
    status = latest.leg === 'failed' ? 'failed' : legs.every(l => l.leg === 'canceled') ? 'canceled' : 'failed';
  }
  return { status: status, kg: kg, planKg: planKg, openTrips: openTrips };
}

/**
 * Next Trip ID for a date: yy-mm-dd-NNN, where NNN keeps counting through the month like the old trips
 * (26-09-01-001 … 26-09-22-502), so a new ID can never repeat an old one.
 */
function nextTripId(ymd, existingIds) {
  const prefix = ymd.slice(2, 4) + '-' + ymd.slice(5, 7) + '-';
  let max = 0;
  existingIds.forEach(id => {
    const m = String(id || '').match(/^(\d\d-\d\d)-\d\d-(\d+)$/);
    if (m && m[1] + '-' === prefix) max = Math.max(max, +m[2]);
  });
  return prefix + ymd.slice(8, 10) + '-' + String(max + 1).padStart(3, '0');
}

/** Key No. for a new row: Trip ID + running number inside the trip (26-10-11-001-03). */
function nextKey(tripId, existingKeys) {
  let max = 0;
  const re = new RegExp('^' + String(tripId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(\\d+)$');
  existingKeys.forEach(k => { const m = String(k || '').match(re); if (m) max = Math.max(max, +m[1]); });
  return tripId + '-' + String(max + 1).padStart(2, '0');
}

/**
 * Which recorder groups (Type Record "Allowed Recorders", e.g. "១.សន្តិសុខ|៤.ឡាន ISI") a User Manager role covers.
 * Supervisor and Admin may record every event.
 */
const ROLE_GROUPS = {
  security: ['១'], logistics: ['២'], lt: ['២'], warehouse: ['៣'], driver: ['៤', '៥', '៦'],
};
function roleKey(role) {
  const r = String(role || '').trim().toLowerCase();
  if (!r) return '';
  if (/admin/.test(r)) return 'admin';
  if (/super|manager|lead|exec/.test(r)) return 'supervisor';
  if (/secur|សន្តិសុខ/.test(r)) return 'security';
  if (/^lt$|logist|ភស្តុភារ/.test(r)) return 'logistics';
  if (/wareh|ឃ្លាំង/.test(r)) return 'warehouse';
  if (/driver|តៃកុង|ឡាន/.test(r)) return 'driver';
  return '';
}
function canRecord(role, allowedText, code) {
  const k = roleKey(role);
  if (k === 'admin' || k === 'supervisor') return true;
  const groups = ROLE_GROUPS[k] || [];
  const allowed = (String(allowedText || '') + '|' + (DEFAULT_ALLOWED[code] || '')).split('|').map(s => s.trim().charAt(0)).filter(Boolean);
  return groups.some(g => allowed.indexOf(g) >= 0);
}

/**
 * Warnings and hard stops for a new event on a trip. Pure: everything it needs is passed in.
 * ctx = { code, trip (tripState or null), dns: [normalised DN], dnInfo: {dn: {plan, legs: [{tripId, leg}]}}, plate }
 * Returns { errors: [{code,msg}], warnings: [{code,msg}] }; warnings need the user to confirm.
 */
function checkEvent(ctx) {
  const errors = [], warnings = [];
  const ev = EV[ctx.code];
  const t = ctx.trip;
  const err = (c, en, kh) => errors.push({ code: c, en: en, kh: kh });
  const warn = (c, en, kh) => warnings.push({ code: c, en: en, kh: kh });
  if (!ev) { err('EVENT', 'Unknown event.', 'ព្រឹត្តិការណ៍មិនត្រឹមត្រូវ។'); return { errors, warnings }; }
  if (ev.code !== 1) {
    if (!t) { err('NO_TRIP', 'Choose the trip first.', 'សូមជ្រើសរើសជើងដឹកជាមុន។'); return { errors, warnings }; }
    if (t.closed) err('TRIP_CLOSED', 'This trip is already ' + STAGES[t.stage].en + '. Start a new trip with Gate In.', 'ជើងដឹកនេះ' + STAGES[t.stage].kh + 'រួចហើយ។ សូមចាប់ផ្តើមជើងថ្មីដោយ ចូលថ្លឹង។');
    if (t.gateIn == null) warn('NO_GATE_IN', 'This trip has no Gate In record.', 'ជើងដឹកនេះគ្មានការកត់ត្រា ចូលថ្លឹង។');
  }
  const dns = ctx.dns || [];
  if (ev.scope === 'dn' && !dns.length) err('NEED_DN', 'Choose at least one DN.', 'សូមជ្រើសរើស DN យ៉ាងហោចណាស់មួយ។');

  if (t && !t.closed) {
    const onTrip = dn => !!t.dns[dn];
    if (ev.code === 7 && !t.dnList.length) warn('NO_DN', 'No DN has been picked up on this trip yet.', 'មិនទាន់មាន DN ណាមួយនៅលើជើងដឹកនេះទេ។');
    if (ev.code >= 2 && ev.code <= 7 && t.gateOut != null) err('AFTER_GATE_OUT', 'The truck already left (Gate Out). This step belongs before Gate Out.', 'ឡានបានចេញពីកន្លែងថ្លឹងរួចហើយ។');
    // Kim (12 Oct 2026): once a trip has done a step, that step and the ones before it are closed for it.
    // Steps 3–4 of the 9-step flow (Start / End Loading) repeat for each warehouse (Kim, 20 Nov 2026).
    if (ev.code === 5 && t.gateOut == null && t.lastLoad === 5) err('END_LOADING_FIRST', 'Loading has started and has not ended. Record End Loading first.', 'កំពុងឡើងទំនិញ មិនទាន់រួចរាល់។ សូមកត់ត្រា ឡើងទំនិញរួចរាល់ ជាមុន។');
    if (ev.code === 6 && t.gateOut == null && t.lastLoad !== 5) err('START_LOADING_FIRST', 'Record Start Loading first.', 'សូមកត់ត្រា ចាប់ផ្តើមឡើងទំនិញ ជាមុន។');
    if ([3, 4, 7].indexOf(ev.code) >= 0 && t.gateOut == null && t.lastProgress >= ev.code) err('STEP_PASSED', 'This trip is already at ' + EV[t.lastProgress].en + '. Earlier steps can no longer be recorded.', 'ជើងដឹកនេះនៅជំហាន ' + EV[t.lastProgress].kh + ' រួចហើយ។ មិនអាចកត់ត្រាជំហានមុនបានទៀតទេ។');
    if ([8, 9, 11, 12, 13].indexOf(ev.code) >= 0 && t.gateOut == null) warn('NOT_OUT', 'This truck has no Gate Out yet.', 'ឡាននេះមិនទាន់ចេញពីកន្លែងថ្លឹងទេ។');
    if ([8, 9, 11, 12, 13].indexOf(ev.code) >= 0 || (ev.code === 10 && dns.length)) {
      dns.forEach(dn => {
        if (!onTrip(dn)) err('DN_NOT_ON_TRIP', 'DN ' + dn + ' is not on this trip.', 'DN ' + dn + ' មិននៅលើជើងដឹកនេះទេ។');
        else if (ev.code === 8 && AT_CUSTOMER[t.dns[dn].leg]) err('DN_ARRIVED', 'DN ' + dn + ' has already arrived at the customer.', 'DN ' + dn + ' បានមកដល់ទីតាំងទំលាក់រួចហើយ។');
        else if (ev.code === 12 && t.dns[dn].leg !== 'at_customer' && !LEG_DONE[t.dns[dn].leg]) err(t.dns[dn].leg === 'picked' ? 'ARRIVE_FIRST' : 'DN_UNLOADING', t.dns[dn].leg === 'picked' ? 'Record Arrival Destination for DN ' + dn + ' first.' : 'DN ' + dn + ' is already ' + LEG[t.dns[dn].leg].en + '.', t.dns[dn].leg === 'picked' ? 'សូមកត់ត្រា មកដល់ទីតាំងទំលាក់ សម្រាប់ DN ' + dn + ' ជាមុន។' : 'DN ' + dn + ' ' + LEG[t.dns[dn].leg].kh + ' រួចហើយ។');
        else if (ev.code === 13 && t.dns[dn].leg !== 'unloading' && !LEG_DONE[t.dns[dn].leg]) err('START_UNLOAD_FIRST', 'Record Start Unloading for DN ' + dn + ' first.', 'សូមកត់ត្រា ចាប់ផ្តើមទំលាក់ទំនិញ សម្រាប់ DN ' + dn + ' ជាមុន។');
        else if (LEG_DONE[t.dns[dn].leg]) err('DN_DONE_ON_TRIP', 'DN ' + dn + ' is already ' + LEG[t.dns[dn].leg].en + ' on this trip.', 'DN ' + dn + ' ' + LEG[t.dns[dn].leg].kh + ' នៅលើជើងដឹកនេះរួចហើយ។');
      });
    }
    if (ev.code === 2 || ev.code === 5) {
      dns.forEach(dn => {
        const info = (ctx.dnInfo || {})[dn] || {};
        // Kim (23 Nov 2026): one DN may be picked up at several warehouses on the same trip: Start Loading only warns.
        if (onTrip(dn) && ev.code === 5) warn('DN_SECOND_PICKUP', 'DN ' + dn + ' was already loaded on this truck. Load it again here only if part of it is at this warehouse.', 'DN ' + dn + ' បានឡើងលើឡាននេះរួចហើយ។ ឡើងម្តងទៀតនៅទីនេះ តែពេលទំនិញខ្លះនៅឃ្លាំងនេះ។');
        else if (onTrip(dn)) err('DN_ALREADY_ON_TRIP', 'DN ' + dn + ' is already on this trip.', 'DN ' + dn + ' មាននៅលើជើងដឹកនេះរួចហើយ។');
        if (!info.plan) warn('DN_NOT_IN_PLAN', 'DN ' + dn + ' is not in Delivery Plan.', 'DN ' + dn + ' មិនមាននៅក្នុង Delivery Plan ទេ។');
        if (info.status === 'delivered') err('DN_DELIVERED', 'DN ' + dn + ' is already fully delivered.', 'DN ' + dn + ' បានប្រគល់គ្រប់ហើយ។');
        // A DN already on another trip, any day: a warning to confirm (Kim, 23 Nov 2026: several pickups for one DN are
        // allowed, alert only; on 22 Nov only Supervisor/Admin could). A canceled leg does not count.
        const others = Array.from(new Set((info.legs || []).filter(l => l.tripId !== ctx.tripId && l.leg !== 'canceled').map(l => l.tripId)));
        if (others.length) {
          const en = 'DN ' + dn + ' is already on trip ' + others.join(', ') + '.', kh = 'DN ' + dn + ' មាននៅលើជើងដឹក ' + others.join(', ') + ' រួចហើយ។';
          warn('DN_DUPLICATE', en + ' Record it again only if it is split or re-delivered.', kh + ' កត់ត្រាម្តងទៀតតែពេលបែងចែក ឬដឹកម្តងទៀត។');
        }
        if (info.plan && info.plan.plate && ctx.plate && normPlate(info.plan.plate) !== normPlate(ctx.plate)) (ctx.approver || ev.code !== 5 || others.length ? warn : err)('PLAN_OTHER_TRUCK', 'Delivery Plan puts DN ' + dn + ' on truck ' + info.plan.plate + '.', 'Delivery Plan ដាក់ DN ' + dn + ' លើឡាន ' + info.plan.plate + '។');
      });
    }
  }
  return { errors, warnings };
}

/** Same trip, same event, same DN within this many minutes = a repeated tap or a network retry. */
const DUPLICATE_MINUTES = 3;
function isDuplicate(code, dn, nowMs, tripRows) {
  return tripRows.some(r => r.code === code && (r.dn || '') === (dn || '') && Math.abs(nowMs - r.time) < DUPLICATE_MINUTES * 60000);
}

// ---------------------------------------------------------------- KPIs (dashboard)
/** Plant stages measured from the first time of each step: [key, from code, to code]. */
const SEGMENTS = [
  ['gate_to_bill', 1, 2], ['at_bill', 2, 3], ['to_wh', 3, 4], ['wait_load', 4, 5], ['loading', 5, 6], ['to_gate_out', 6, 7],
];
/** Minutes of each plant stage for one trip (only stages whose two steps exist, in order). total = Gate In → Gate Out. */
function stageMinutes(rows) {
  const first = {};
  rows.forEach(r => { if (r.code >= 1 && r.code <= 7 && (first[r.code] == null || r.time < first[r.code])) first[r.code] = r.time; });
  const out = {};
  SEGMENTS.forEach(s => {
    const a = first[s[1]], b = first[s[2]];
    if (a != null && b != null && b >= a) out[s[0]] = (b - a) / 60000;
  });
  if (first[1] != null && first[7] != null && first[7] >= first[1]) out.total = (first[7] - first[1]) / 60000;
  return out;
}

/**
 * OTIF of one DN: info = dnsInfo entry (legs, status), due = plan date yyyy-mm-dd, ymdOf = time → yyyy-mm-dd.
 * Returns null when the DN does not count (canceled, or late only because of a confirmed customer delay),
 * else { ok, onTime, inFull, failed, doneAt }.
 */
function otifOf(info, due, ymdOf, customerDelay) {
  if (!info || info.status === 'canceled') return null;
  const failed = info.legs.some(l => l.leg === 'failed');
  const delivered = info.legs.filter(l => l.leg === 'delivered');
  const doneAt = delivered.length ? Math.max.apply(null, delivered.map(l => l.time)) : 0;
  const inFull = info.status === 'delivered';
  const onTime = !!doneAt && (!due || ymdOf(doneAt) <= due);
  if (!onTime && customerDelay && inFull && !failed) return null;
  return { ok: onTime && inFull && !failed, onTime: onTime, inFull: inFull, failed: failed, doneAt: doneAt };
}

/** Straight-line distance in km between two "lat,long" texts (null when either is missing). */
function distanceKm(a, b) {
  const p = String(a || '').split(',').map(Number), q = String(b || '').split(',').map(Number);
  if (p.length !== 2 || q.length !== 2 || p.some(isNaN) || q.some(isNaN) || (!p[0] && !p[1]) || (!q[0] && !q[1])) return null;
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(q[0] - p[0]), dLon = rad(q[1] - p[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(p[0])) * Math.cos(rad(q[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Customer ID from the Time Log customer text "6100000001-Name" (empty when there is none). */
function custIdOf(text) { const m = String(text || '').match(/^\s*(\d{6,})/); return m ? m[1] : ''; }

/** Search boxes match any part of the text: "1234" finds 3A-1234 or DN 8001234567; spaces, dashes and dots are ignored. */
function matchText(hay, q) {
  const squash = s => String(s || '').toLowerCase().replace(/[\s\-_.\/]+/g, '');
  const w = String(q || '').trim().toLowerCase();
  return !w || String(hay || '').toLowerCase().indexOf(w) >= 0 || squash(hay).indexOf(squash(w)) >= 0;
}

/**
 * Phone GPS stops (Kim, 25 Nov 2026): one trip's points [{t, ll, acc}] sorted by time become stops (the phone stayed
 * within radiusM of one place for at least minMin minutes) and no-signal gaps (no point for gapMin minutes while the
 * phone moved, e.g. the driver page was closed). A gap with both ends at the same place counts as part of that stop.
 */
const GPS_STOP = { radiusM: 150, minMin: 5, gapMin: 10, badAccM: 300 };
function gpsStops(points, opts) {
  const o = Object.assign({}, GPS_STOP, opts || {});
  const pts = (points || []).filter(p => p && p.t && distanceKm(p.ll, p.ll) != null && !(p.acc > o.badAccM)).sort((a, b) => a.t - b.t);
  const ll = p => String(p.ll).split(',').map(Number);
  const out = { stops: [], gaps: [], km: 0, start: pts.length ? pts[0].t : null, end: pts.length ? pts[pts.length - 1].t : null, points: pts.length };
  let i = 0;
  while (i < pts.length) {
    let lat = ll(pts[i])[0], lng = ll(pts[i])[1], n = 1, j = i + 1, gap = false;
    while (j < pts.length) {
      const km = distanceKm(lat + ',' + lng, pts[j].ll);
      if (km * 1000 > o.radiusM) break;
      if (pts[j].t - pts[j - 1].t > o.gapMin * 60000) gap = true;
      const q = ll(pts[j]); lat = (lat * n + q[0]) / (n + 1); lng = (lng * n + q[1]) / (n + 1); n++; j++;
    }
    const from = pts[i].t, to = pts[j - 1].t;
    if (j - i >= 2 && to - from >= o.minMin * 60000) {
      out.stops.push({ ll: lat.toFixed(6) + ',' + lng.toFixed(6), from: from, to: to, min: Math.round((to - from) / 60000), gap: gap });
    }
    if (j < pts.length) {
      const d = distanceKm(pts[j - 1].ll, pts[j].ll);
      out.km += d;
      if (pts[j].t - pts[j - 1].t > o.gapMin * 60000) out.gaps.push({ from: pts[j - 1].t, to: pts[j].t, min: Math.round((pts[j].t - pts[j - 1].t) / 60000), km: Math.round(d * 10) / 10 });
    }
    i = j;
  }
  out.km = Math.round(out.km * 10) / 10;
  return out;
}

if (typeof module !== 'undefined') {
  module.exports = { EVENTS, EV, FLOW, DEFAULT_ALLOWED, AT_CUSTOMER, STAGES, DN_STATUS, LEG, LEG_DONE, eventCode, tripState, dnStatus, nextTripId, nextKey, roleKey, canRecord, checkEvent, isDuplicate, roundText, roundNumber, normDn, normPlate, DUPLICATE_MINUTES, SEGMENTS, stageMinutes, otifOf, distanceKm, custIdOf, matchText, gpsStops, GPS_STOP };
}
