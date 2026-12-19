// Backend tests: run with  TZ=Asia/Phnom_Penh node --test apps-script-delivery/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeEnv } = require('./gas-mock');
const { fixture, LOG_HEAD } = require('./fixture');

const as = email => 'google:' + email;
const ADMIN = as('admin@test.kh'), GUARD = as('guard@test.kh'), LOGI = as('logi@test.kh'), WH = as('wh@test.kh'), SUP = as('sup@test.kh');
// Kim's rule (12 Oct 2026): every field is required except the remark. Tests fill the fields they do not test.
function filled(p) {
  p = Object.assign({}, p);
  if (p.code === 1 && !/^TEST-/.test(p.plate || '') && !p.company) p.company = 'TEST 3PL';
  if (p.code === 1 && !('driver' in p)) p.driver = 'TEST driver';
  if (p.code === 2) p.dns = (p.dns || []).map(d => (/^9/.test(d.dn) || d.so ? d : Object.assign({ so: '1069999999' }, d)));
  if (p.code === 6) p = Object.assign({ wh: 'PNP1', kg: 3000, websling: false }, p);
  if (p.code === 9 && !p.receiver) p.receiver = 'TEST receiver';
  return p;
}
let refN = 0;
const ref = () => 'r' + (++refN);

function env() { return makeEnv(fixture()); }
function ok(res) { assert.ok(res.ok, 'expected ok, got ' + JSON.stringify(res.error)); return res.data; }
function rec(e, token, p) { return e.call('record', filled(Object.assign({ ref: ref() }, p)), token); }
const logRows = e => e.ss.getSheetByName('Time Log').rows.slice(1).filter(r => r.some(x => x !== '' && x != null));
const col = name => LOG_HEAD.indexOf(name);
const tripsRows = e => e.ss.getSheetByName('Trips').rows.slice(1);
const step = (e, m) => e.advance((m || 5) * 60000);

function gateIn(e, plate, extra) {
  const r = ok(rec(e, GUARD, Object.assign({ code: 1, plate, driver: '01.Driver A' }, extra)));
  if (r.needConfirm) return r;
  assert.ok(r.tripId, 'trip id');
  return r;
}
/** Pickup DNs, loading and Gate Out for a trip. */
function loadAndOut(e, tripId, dns) {
  step(e); ok(rec(e, LOGI, { code: 2, tripId, dns: dns.map(dn => ({ dn })), confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  step(e); ok(rec(e, LOGI, { code: 3, tripId }));
  step(e); ok(rec(e, WH, { code: 4, tripId }));
  step(e); ok(rec(e, WH, { code: 5, tripId }));
  step(e); ok(rec(e, WH, { code: 6, tripId, wh: 'PNP1', kg: 3000, websling: false }));
  step(e); return ok(rec(e, GUARD, { code: 7, tripId }));
}

test('setup adds Trips and Audit Log without touching other tabs', () => {
  const e = env();
  const before = JSON.stringify(e.ss.getSheetByName('Time Log').rows);
  e.run('setup()');
  assert.ok(e.ss.getSheetByName('Trips'));
  assert.deepStrictEqual(e.ss.getSheetByName('Trips').rows[0], ['Trip ID', 'Trip Date', 'Truck No.', "Driver's Name", 'Trip Round', 'Gate In Time', 'Gate Out Time', 'Trip Status']);
  assert.ok(e.ss.getSheetByName('Audit Log'));
  assert.strictEqual(JSON.stringify(e.ss.getSheetByName('Time Log').rows), before);
});

test('1, 2, 14: Gate In makes a unique Trip ID; same truck twice a day gets round 2; Cambodia time', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  assert.strictEqual(a.tripId, '26-10-12-008');   // October already has 26-10-01-007
  assert.strictEqual(a.round, 'ជើងទី​ 1');
  const rows = logRows(e);
  const last = rows[rows.length - 1];
  assert.strictEqual(last[col('Key No.')], '26-10-12-008-01');
  assert.strictEqual(last[col('ស្ថានភាពដឹកជញ្ជូន')], '១.ចូលថ្លឹង');
  assert.strictEqual(last[col('អ្នកកត់ត្រា')], '១.សន្តិសុខ');
  assert.strictEqual(last[col('Master Trip ID')], a.tripId);
  assert.strictEqual(last[col('Trip ID')], a.tripId);
  const t = last[col('Date & Time of Record')];
  assert.strictEqual(t.getHours(), 8);   // 08:00 Cambodia time (UTC+7)
  assert.strictEqual(t.toISOString(), '2026-10-12T01:00:00.000Z');
  assert.strictEqual(tripsRows(e)[0][0], a.tripId);
  assert.strictEqual(tripsRows(e)[0][7], 'រង់ចាំដំណើរការបន្ទាប់');

  // Second trip for the same truck: the first is still open, so the guard confirms, then a new ID and round 2.
  step(e, 30);
  const warn = ok(rec(e, GUARD, { code: 1, plate: 'TEST-0001' }));
  assert.strictEqual(warn.needConfirm[0].code, 'OPEN_PREV_TRIP');
  const b = ok(rec(e, GUARD, { code: 1, plate: 'TEST-0001', confirm: ['OPEN_PREV_TRIP'] }));
  assert.strictEqual(b.tripId, '26-10-12-009');
  assert.strictEqual(b.round, 'ជើងទី​ 2');
  assert.notStrictEqual(a.tripId, b.tripId);
});

test('Trip ID keeps counting through the month after old trips', () => {
  const e = env(); e.run('setup()');
  // the fixture already has 26-10-01-007 from AppSheet
  assert.strictEqual(gateIn(e, 'TEST-0002').tripId, '26-10-12-008');
});

test('3, 4, 5, 11: every event is its own row on the right trip; Gate Out fills Trips', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  step(e, 2); gateIn(e, 'TEST-0002');   // another truck in between must not mix in
  const before = logRows(e).length;
  loadAndOut(e, a.tripId, ['9000000001', '9000000002']);
  const rows = logRows(e).slice(before);
  // pickup = 2 rows (one per DN), then depart, arrive WH, start, end, gate out = 7 rows
  assert.strictEqual(rows.length, 7);
  rows.forEach(r => assert.strictEqual(r[col('Master Trip ID')], a.tripId));
  rows.forEach(r => assert.strictEqual(r[col('ផ្លាកលេខឡាន')], 'TEST-0001'));
  const keys = logRows(e).map(r => r[0]).filter(k => String(k).startsWith(a.tripId + '-'));
  assert.strictEqual(new Set(keys).size, keys.length, 'Key No. unique');
  const pick = rows.filter(r => r[col('ស្ថានភាពដឹកជញ្ជូន')] === '២.ដល់កន្លែងចែកបុង');
  assert.deepStrictEqual(pick.map(r => r[col('លេខដឹកជញ្ជូន (DN#)')]), ['9000000001', '9000000002']);
  assert.strictEqual(pick[0][col('អតិថិជន')], '6100000001-TEST Customer A');
  assert.strictEqual(pick[0][col('លេខបញ្ជាទិញ (SO)')], '1060000001');
  const end = rows.find(r => r[col('ស្ថានភាពដឹកជញ្ជូន')] === '៤.ឡើងទំនិញ រួចរាល់');
  assert.strictEqual(end[col('ឃ្លាំង')], 'PNP1');
  assert.strictEqual(end[col('ប្រើ Websling?')], 'មិនប្រើ');
  const trip = tripsRows(e).find(r => r[0] === a.tripId);
  assert.ok(trip[6] instanceof Date, 'Gate Out Time filled');
  assert.strictEqual(trip[7], 'កំពុងដឹកជញ្ជូន');
  const other = tripsRows(e).find(r => r[0] !== a.tripId);
  assert.strictEqual(other[6], '', 'other truck untouched');
});

test('6, 7, 8, 9: split DN over two trips (Kim example), customer stops, statuses', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  loadAndOut(e, t1, ['9000000001', '9000000002']);
  // Stop 1: customer A gets DN-1 in full (1000 kg)
  step(e, 30); ok(rec(e, ADMIN, { code: 8, tripId: t1, dns: [{ dn: '9000000001' }] }));
  let d = ok(e.call('trip', { tripId: t1 }, ADMIN));
  assert.strictEqual(d.stage, 'at_customer');
  step(e); ok(rec(e, ADMIN, { code: 9, tripId: t1, dns: [{ dn: '9000000001', kg: 1000 }] }));
  d = ok(e.call('trip', { tripId: t1 }, ADMIN));
  assert.strictEqual(d.stage, 'on_delivery', 'trip not complete: DN-2 still open');
  assert.strictEqual(d.dnInfo['9000000001'].status, 'delivered');
  assert.strictEqual(d.dnInfo['9000000002'].status, 'in_progress', 'DN-2 must not be delivered on trip 1');
  // DN-2: only 800 of 2000 kg delivered on trip 1
  step(e); ok(rec(e, ADMIN, { code: 8, tripId: t1, dns: [{ dn: '9000000002' }] }));
  step(e); ok(rec(e, ADMIN, { code: 9, tripId: t1, dns: [{ dn: '9000000002', kg: 800 }] }));
  d = ok(e.call('trip', { tripId: t1 }, ADMIN));
  assert.strictEqual(d.stage, 'completed', 'every DN on trip 1 has an end state');
  assert.strictEqual(d.dnInfo['9000000002'].status, 'partial');
  assert.strictEqual(tripsRows(e).find(r => r[0] === t1)[7], 'បានបញ្ចប់');

  // Truck comes back: new trip, DN-2 again (the rest), on the same truck
  step(e, 60);
  const t2 = gateIn(e, 'TEST-0001').tripId;
  assert.notStrictEqual(t2, t1);
  // Kim (23 Nov 2026): a DN already on another trip is only a warning, for every role.
  const warned = rec(e, LOGI, { code: 2, tripId: t2, dns: [{ dn: '9000000002' }] });
  assert.ok(warned.ok && warned.data.needConfirm && warned.data.needConfirm[0].code === 'DN_DUPLICATE', JSON.stringify(warned));
  step(e); ok(rec(e, LOGI, { code: 2, tripId: t2, dns: [{ dn: '9000000002' }], confirm: ['DN_DUPLICATE'] }));
  loadRest(e, t2);
  step(e, 20); ok(rec(e, ADMIN, { code: 8, tripId: t2, dns: [{ dn: '9000000002' }] }));
  step(e); ok(rec(e, ADMIN, { code: 9, tripId: t2, dns: [{ dn: '9000000002', kg: 1200 }] }));
  const dn = ok(e.call('dn', { dn: '9000000002' }, ADMIN));
  assert.strictEqual(dn.status, 'delivered');
  assert.strictEqual(dn.kg, 2000, 'counted once per delivery, not twice');
  assert.strictEqual(dn.legs.length, 2);
  assert.deepStrictEqual(dn.legs.map(l => l.tripId).sort(), [t1, t2].sort());
  assert.strictEqual(ok(e.call('trip', { tripId: t2 }, ADMIN)).stage, 'completed');

  // 10: Status of Delivery stays blank on every row
  logRows(e).forEach(r => assert.ok(r[col('Status of Delivery')] === '' || r[col('Status of Delivery')] == null));
});

function loadRest(e, tripId) {
  step(e); ok(rec(e, LOGI, { code: 3, tripId }));
  step(e); ok(rec(e, WH, { code: 4, tripId }));
  step(e); ok(rec(e, WH, { code: 5, tripId }));
  step(e); ok(rec(e, WH, { code: 6, tripId }));
  step(e); ok(rec(e, GUARD, { code: 7, tripId }));
}

test('Kim example: DN-002 still pending on trip 1, delivered on trip 2 by the same truck', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  loadAndOut(e, t1, ['9000000001', '9000000002']);
  step(e, 30); ok(rec(e, ADMIN, { code: 9, tripId: t1, dns: [{ dn: '9000000001', kg: 1000 }], confirm: [] }));
  // truck returns with DN-002 still on board
  step(e, 60);
  const warn = ok(rec(e, GUARD, { code: 1, plate: 'TEST-0001' }));
  assert.strictEqual(warn.needConfirm[0].code, 'OPEN_PREV_TRIP');
  assert.strictEqual(warn.needConfirm[0].tripId, t1);
  const t2 = ok(rec(e, GUARD, { code: 1, plate: 'TEST-0001', confirm: ['OPEN_PREV_TRIP'] })).tripId;
  step(e);
  const w2 = ok(rec(e, SUP, { code: 2, tripId: t2, dns: [{ dn: '9000000002' }] }));
  assert.strictEqual(w2.needConfirm[0].code, 'DN_DUPLICATE', 'warns the supervisor that DN-002 is on trip 1');
  ok(rec(e, SUP, { code: 2, tripId: t2, dns: [{ dn: '9000000002' }], confirm: ['DN_DUPLICATE'] }));
  let one = ok(e.call('trip', { tripId: t1 }, ADMIN));
  assert.strictEqual(one.dns.find(x => x.dn === '9000000002').leg, 'picked', 'not delivered on trip 1');
  assert.strictEqual(one.stage, 'on_delivery');
  loadRest(e, t2);
  step(e, 20); ok(rec(e, ADMIN, { code: 9, tripId: t2, dns: [{ dn: '9000000002', kg: 2000 }] }));
  one = ok(e.call('trip', { tripId: t1 }, ADMIN));
  assert.strictEqual(one.dns.find(x => x.dn === '9000000002').leg, 'moved', 'shown as delivered on another trip');
  assert.strictEqual(one.stage, 'completed');
  assert.strictEqual(tripsRows(e).find(r => r[0] === t1)[7], 'បានបញ្ចប់', 'Trips status of trip 1 updated');
  // the rows for trip 1 never say DN-002 was delivered
  const t1Delivered = logRows(e).filter(r => r[col('Master Trip ID')] === t1 && r[col('ស្ថានភាពដឹកជញ្ជូន')] === '៩.បានប្រគល់ទំនិញ').map(r => r[col('លេខដឹកជញ្ជូន (DN#)')]);
  assert.deepStrictEqual(t1Delivered, ['9000000001']);
  const ops = ok(e.call('ops', {}, ADMIN));
  assert.ok(ops.trips.find(t => t.id === t2).stage === 'completed');
});

test('12: repeated submissions do not create duplicates', () => {
  const e = env(); e.run('setup()');
  const r1 = rec(e, GUARD, { code: 1, plate: 'TEST-0001', ref: 'same-ref' });
  const n = logRows(e).length;
  const r2 = e.call('record', { code: 1, plate: 'TEST-0001', ref: 'same-ref' }, GUARD);
  assert.deepStrictEqual(ok(r2), ok(r1), 'network retry gets the same answer');
  assert.strictEqual(logRows(e).length, n);
  // double tap without the same ref: refused
  const r3 = rec(e, GUARD, { code: 1, plate: 'TEST-0001' });
  assert.ok(!r3.ok && /^DUPLICATE/.test(r3.error));
  const tripId = ok(r1).tripId;
  step(e, 1); ok(rec(e, WH, { code: 4, tripId, confirm: ['ORDER'] }));
  const r4 = rec(e, WH, { code: 4, tripId, confirm: ['ORDER'] });
  assert.ok(!r4.ok && /^(DUPLICATE|STEP_PASSED)/.test(r4.error), r4.error);   // a step done once is closed for the trip
  assert.strictEqual(logRows(e).filter(r => r[col('Master Trip ID')] === tripId).length, 2);
});

test('13: wrong associations are refused or need confirmation', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  // Delivered for a DN that is not on the trip
  let r = rec(e, ADMIN, { code: 9, tripId: t1, dns: [{ dn: '9000000001' }] });
  assert.ok(!r.ok && /^DN_NOT_ON_TRIP/.test(r.error));
  // Trip of another truck
  r = rec(e, ADMIN, { code: 4, tripId: t1, plate: 'TEST-0002' });
  assert.ok(!r.ok && /^WRONG_TRIP/.test(r.error));
  // DN not in Delivery Plan needs confirmation, and a customer
  step(e);
  r = ok(rec(e, LOGI, { code: 2, tripId: t1, dns: [{ dn: '5000999999', custId: '6100000002', custName: 'TEST Customer B' }] }));
  assert.strictEqual(r.needConfirm[0].code, 'DN_NOT_IN_PLAN');
  // Unknown trip
  r = rec(e, ADMIN, { code: 3, tripId: 'nope' });
  assert.ok(!r.ok && /^NOTFOUND/.test(r.error));
  // Events after the trip is finished
  ok(rec(e, ADMIN, { code: 10, tripId: t1 }));
  r = rec(e, ADMIN, { code: 3, tripId: t1 });
  assert.ok(!r.ok && /^TRIP_CLOSED/.test(r.error));
  // Pickup after Gate Out
  const t2 = gateIn(e, 'TEST-0002').tripId;
  step(e); ok(rec(e, GUARD, { code: 7, tripId: t2, confirm: ['NO_DN', 'ORDER'] }));
  r = rec(e, LOGI, { code: 2, tripId: t2, dns: [{ dn: '9000000001' }] });
  assert.ok(!r.ok && /^AFTER_GATE_OUT/.test(r.error));
});

test('roles: each role records only its own events; no role = view only', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  let r = rec(e, GUARD, { code: 5, tripId: t1 });
  assert.ok(!r.ok && /^DENIED/.test(r.error));
  r = rec(e, as('norole@test.kh'), { code: 1, plate: 'TEST-0002' });
  assert.ok(!r.ok && /^DENIED/.test(r.error));
  r = e.call('boot', {}, as('stranger@test.kh'));
  assert.ok(!r.ok && /^NOACCESS/.test(r.error));
  const b = ok(e.call('boot', {}, WH));
  assert.deepStrictEqual(b.events.filter(x => x.can).map(x => x.code), [4, 5, 6]);
  assert.ok(!b.canCorrect);
  assert.ok(ok(e.call('boot', {}, SUP)).canCorrect);
  r = e.call('users', {}, SUP);
  assert.ok(!r.ok && /^DENIED/.test(r.error));
  assert.ok(!JSON.stringify(ok(e.call('boot', {}, ADMIN))).includes('secret1'), 'warehouse passwords never sent');
});

test('sessions: the Google sign-in is swapped for a 30-day session that the other apps share', () => {
  const e = env(); e.run('setup()');
  const res = e.call('boot', {}, ADMIN);
  assert.ok(res.session && res.session.split('.').length === 3);
  const again = e.call('boot', {}, res.session);
  assert.ok(again.ok);
  const bad = e.call('boot', {}, res.session.slice(0, -2) + 'xx');
  assert.ok(!bad.ok && /^AUTH/.test(bad.error));
});

test('driver link: signed per trip, only delivery steps, closes with the trip', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  loadAndOut(e, t1, ['9000000001']);
  const k = ok(e.call('trip', { tripId: t1 }, LOGI)).driverLink;
  assert.ok(k);
  const bad = e.call('drvTrip', { t: t1, k: 'wrong' }, null);
  assert.ok(!bad.ok && /^LINK/.test(bad.error));
  const v = ok(e.call('drvTrip', { t: t1, k }, null));
  assert.strictEqual(v.trip.dns[0].dn, '9000000001');
  const no = e.call('drvRecord', filled({ t: t1, k, code: 4, ref: ref() }), null);
  assert.ok(!no.ok && /^DENIED/.test(no.error));
  step(e, 30); ok(e.call('drvRecord', filled({ t: t1, k, code: 8, dns: [{ dn: '9000000001' }], ref: ref() }), null));
  step(e); ok(e.call('drvRecord', filled({ t: t1, k, code: 9, dns: [{ dn: '9000000001', kg: 1000 }], photo: 'data:image/jpeg;base64,' + Buffer.from('jpg').toString('base64'), ref: ref() }), null));
  const last = logRows(e).pop();
  assert.strictEqual(last[col('អ្នកកត់ត្រា')], '៤.ឡាន ISI');
  assert.strictEqual(last[col('User')], 'driver-link');
  assert.ok(String(last[col('រូបថតបុង')]).startsWith('https://drive.google.com/'));
  // A finished trip still opens (rating QR, site rating) but records nothing more.
  const closed = ok(e.call('drvTrip', { t: t1, k }, null));
  assert.strictEqual(closed.trip.closed, true);
  assert.ok(closed.rate['9000000001']);
  const more = e.call('drvRecord', filled({ t: t1, k, code: 11, dns: [{ dn: '9000000001' }], remark: 'x', ref: ref() }), null);
  assert.ok(!more.ok && /^LINK_CLOSED/.test(more.error));
});

test('no plan weight: Delivered needs the "whole DN" tick, else Partially Delivered', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  step(e); ok(rec(e, LOGI, { code: 2, tripId: t1, dns: [{ dn: '5000111111', custName: 'TEST Customer B', custId: '6100000002' }], confirm: ['DN_NOT_IN_PLAN'] }));
  loadRest(e, t1);
  step(e, 30); ok(rec(e, ADMIN, { code: 9, tripId: t1, dns: [{ dn: '5000111111', kg: 500, final: false }] }));
  assert.strictEqual(ok(e.call('dn', { dn: '5000111111' }, ADMIN)).status, 'partial');
  const row = logRows(e).pop();
  assert.strictEqual(row[col('Form Mode')], 'Partial');
});

test('failed delivery stays open for a later trip; canceled trip', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  loadAndOut(e, t1, ['9000000001']);
  step(e, 30); ok(rec(e, ADMIN, { code: 11, tripId: t1, dns: [{ dn: '9000000001' }], remark: 'customer closed' }));
  assert.strictEqual(ok(e.call('trip', { tripId: t1 }, ADMIN)).stage, 'completed');
  assert.strictEqual(ok(e.call('dn', { dn: '9000000001' }, ADMIN)).status, 'failed');
  const t2 = gateIn(e, 'TEST-0001').tripId;
  step(e); ok(rec(e, ADMIN, { code: 2, tripId: t2, dns: [{ dn: '9000000001' }], confirm: ['DN_DUPLICATE'] }));
  assert.strictEqual(ok(e.call('dn', { dn: '9000000001' }, ADMIN)).status, 'in_progress');
  ok(rec(e, ADMIN, { code: 10, tripId: t2, remark: 'truck broke' }));
  assert.strictEqual(ok(e.call('trip', { tripId: t2 }, ADMIN)).stage, 'canceled');
});

test('changing a recorded time is turned off for everyone (Kim, 12 Oct 2026)', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  const row = ok(e.call('trip', { tripId: t1 }, SUP)).rows[0];
  for (const who of [GUARD, SUP, ADMIN]) {
    const r = e.call('correct', { row: row.row, key: row.key, time: Date.parse('2026-10-12T07:45:00+07:00'), reason: 'guard was late' }, who);
    assert.ok(!r.ok && /^DENIED/.test(r.error));
  }
  assert.strictEqual(ok(e.call('trip', { tripId: t1 }, SUP)).rows[0].time, row.time);
});

test('16: Gate Ins in a row never share a Trip ID', () => {
  const e = env(); e.run('setup()');
  const ids = [];
  for (let i = 0; i < 12; i++) { e.advance(1000); ids.push(gateIn(e, 'TRK-' + i).tripId); }
  assert.strictEqual(new Set(ids).size, 12);
});

test('late phone sends use the phone time; fresh sends use the server time', () => {
  const e = env(); e.run('setup()');
  const taken = e.now() - 10 * 60000;
  const r = ok(rec(e, GUARD, { code: 1, plate: 'TEST-0001', takenAt: taken }));
  assert.strictEqual(r.time, taken);
  const r2 = ok(rec(e, GUARD, { code: 1, plate: 'TEST-0002', takenAt: e.now() + 3600000 }));
  assert.strictEqual(r2.time, e.now(), 'a phone clock in the future is ignored');
});

test('search, history and quality reports', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  loadAndOut(e, t1, ['9000000001', '9000000002']);
  step(e, 30); ok(rec(e, ADMIN, { code: 9, tripId: t1, dns: [{ dn: '9000000001', kg: 1000 }] }));
  const s = ok(e.call('search', { q: 'customer a' }, ADMIN));
  assert.deepStrictEqual(s.items.map(x => x.dn), ['9000000001']);
  assert.strictEqual(s.items[0].status, 'delivered');
  assert.strictEqual(ok(e.call('search', { status: 'in_progress' }, ADMIN)).items[0].dn, '9000000002');
  assert.strictEqual(ok(e.call('search', { q: t1 }, ADMIN)).total, 2);
  const h = ok(e.call('history', { from: '2026-09-01', to: '2026-10-31' }, ADMIN));
  assert.ok(h.items.find(t => t.id === '26-09-01-001' && t.legacy));
  const q = ok(e.call('quality', {}, SUP));
  assert.ok(Array.isArray(q.issues));
});

test('Users screen: Admin adds and changes roles, with audit', () => {
  const e = env(); e.run('setup()');
  ok(e.call('setUser', { email: 'new@test.kh', name: 'New', role: 'Security' }, ADMIN));
  const u = ok(e.call('users', {}, ADMIN)).users.find(x => x.email === 'new@test.kh');
  assert.strictEqual(u.role, 'Security');
  ok(e.call('setUser', { email: 'new@test.kh', role: 'Warehouse' }, ADMIN));
  assert.strictEqual(ok(e.call('users', {}, ADMIN)).users.find(x => x.email === 'new@test.kh').role, 'Warehouse');
  assert.strictEqual(e.ss.getSheetByName('Audit Log').rows.length, 3);
  const r = e.call('setUser', { email: 'admin@test.kh', role: 'Security' }, ADMIN);
  assert.ok(!r.ok);
});

test('the "whole DN" tick with the plan weight finishes the DN', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  loadAndOut(e, t1, ['9000000001']);
  step(e, 30); ok(rec(e, ADMIN, { code: 9, tripId: t1, dns: [{ dn: '9000000001', kg: 1000, final: true }] }));
  const d = ok(e.call('trip', { tripId: t1 }, ADMIN));
  assert.strictEqual(d.dnInfo['9000000001'].status, 'delivered');
  assert.strictEqual(d.stage, 'completed');
});

test('search boxes match any part of the text (Kim, 12 Oct 2026)', () => {
  const { matchText } = require('../Logic.gs');
  assert.ok(matchText('3A-1234 9000000001', '1234'));
  assert.ok(matchText('3A-1234', '3a1234'));
  assert.ok(matchText('DN 9000000001', '0001'));
  assert.ok(!matchText('3A-1234', '5678'));
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  loadAndOut(e, t1, ['9000000001', '9000000002']);
  assert.deepStrictEqual(ok(e.call('search', { q: '0002' }, ADMIN)).items.map(x => x.dn), ['9000000002']);
  assert.strictEqual(ok(e.call('history', { q: '0001' }, ADMIN)).total, 1);
});

test('a step already passed is closed for the trip; an arrived DN cannot arrive again (Kim, 12 Oct 2026)', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  step(e); ok(rec(e, WH, { code: 5, tripId: t1, confirm: ['ORDER'] }));
  step(e); let r = rec(e, WH, { code: 4, tripId: t1 });
  assert.ok(!r.ok && /^STEP_PASSED/.test(r.error), r.error);
  r = rec(e, WH, { code: 5, tripId: t1 });
  assert.ok(!r.ok && /^(STEP_PASSED|DUPLICATE|END_LOADING_FIRST)/.test(r.error), r.error);
  step(e); ok(rec(e, WH, { code: 6, tripId: t1, wh: 'PNP1', kg: 1000, confirm: ['ORDER'] }));
  const t2 = gateIn(e, 'TEST-0002').tripId;
  loadAndOut(e, t2, ['9000000001']);
  step(e, 5); ok(rec(e, ADMIN, { code: 8, tripId: t2, dns: [{ dn: '9000000001' }] }));
  step(e, 5); r = rec(e, ADMIN, { code: 8, tripId: t2, dns: [{ dn: '9000000001' }] });
  assert.ok(!r.ok && /^DN_ARRIVED/.test(r.error), r.error);
});

test('plates like 3E-2588 are saved as text, not 0 (17 Oct 2026)', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, '3E-2588').tripId;
  const lr = logRows(e).find(r => r[col('Master Trip ID')] === t1);
  assert.strictEqual(lr[col('ផ្លាកលេខឡាន')], '3E-2588');
  assert.strictEqual(tripsRows(e).find(r => r[0] === t1)[2], '3E-2588');
  const co = e.ss.getSheetByName('3PL Truck');
  const h = co.rows[0].indexOf('Plate');
  assert.ok(co.rows.slice(1).some(r => r[h] === '3E-2588'), '3PL Truck keeps the plate');
  // the mock does turn it into 0 without Plain text, like Google Sheets
  const sh = e.ss.getSheetByName('Audit Log'); sh.set(50, 1, '3E-2588');
  assert.strictEqual(sh.get(50, 1), 0);
});

test('findZeroPlates lists rows saved as 0 and changes nothing else', () => {
  const e = env(); e.run('setup()');
  const t1 = gateIn(e, 'TEST-0001').tripId;
  const log = e.ss.getSheetByName('Time Log');
  const i = log.rows.findIndex(r => r[col('Master Trip ID')] === t1);
  log.rows[i][col('ផ្លាកលេខឡាន')] = 0;
  const before = JSON.stringify(log.rows);
  assert.match(e.run('findZeroPlates()'), /plate 0: 1/);
  assert.strictEqual(JSON.stringify(log.rows), before);
  const pc = e.ss.getSheetByName('Plate check').rows;
  assert.strictEqual(pc[1][2], t1);
  assert.strictEqual(pc[1][5], 'TEST-0001');   // Driver A's own truck
});

test('one user list and one Role column for every app (Kim, 17 and 30 Oct 2026)', () => {
  const H = ['Email', 'Name', 'Role', 'Active', 'Employee ID', 'Department', 'ចាក់សាំង', 'ដឹកជញ្ជូន', 'ថែមម៉ោង', 'ទីតាំងថ្មី', 'Dashboard'];
  const fuelUsers = [H,
    ['admin@test.kh', 'Kim', 'admin', 'Yes', '1', 'Logistics', true, true, true, true, true],
    ['wh@test.kh', 'Store', 'warehouse', 'Yes', '2', 'Warehouse', true, true, true, true, false],
    ['guard@test.kh', 'Guard', 'Security', 'Yes', '3', 'Warehouse', false, true, false, false, false],
    ['sup@test.kh', 'Sup', 'supervisor', 'Yes', '4', 'Fleet', true, true, true, true, true],
    ['rev@test.kh', 'Rev', 'reviewer', 'Yes', '5', 'Fleet', true, true, true, true, true],
    ['logi@test.kh', 'Plain', 'user', 'Yes', '6', 'Fleet', true, true, true, true, false],
    ['nottick@test.kh', 'No tick', 'driver', 'Yes', '7', 'Fleet', true, false, true, true, false],
    ['off@test.kh', 'Gone', 'logistics', 'No', '8', 'Warehouse', true, true, true, true, false]];
  const e = makeEnv(fixture(), { props: { USERS_SHEET_ID: 'fuel' }, books: { fuel: { Users: fuelUsers } } });
  e.run('setup()');
  const um = JSON.stringify(e.ss.getSheetByName('User Manager').rows);
  const key = t => ok(e.call('boot', {}, t)).user.roleKey;
  assert.strictEqual(key(ADMIN), 'admin');
  assert.strictEqual(key(WH), 'warehouse');
  assert.strictEqual(key(GUARD), 'security', 'Role is read without caring about capitals');
  assert.strictEqual(key(SUP), 'supervisor');
  assert.strictEqual(key(as('rev@test.kh')), 'supervisor', 'a reviewer counts as Supervisor');
  assert.strictEqual(key(LOGI), '', 'a plain user with the tick opens Delivery as view only (Kim, 6 Dec 2026)');
  assert.match(e.call('boot', {}, as('nottick@test.kh')).error, /^NOACCESS/, 'ដឹកជញ្ជូន not ticked');
  assert.match(e.call('boot', {}, as('off@test.kh')).error, /^NOACCESS/);
  // the Users screen writes the one Role column (lower case, like the other apps)
  ok(e.call('setUser', { email: 'new@test.kh', name: 'New', role: 'Logistics' }, ADMIN));
  ok(e.call('setUser', { email: 'logi@test.kh', role: 'Logistics' }, ADMIN));
  const book = e.ctx.SpreadsheetApp.openById('fuel').getSheetByName('Users');
  const head = book.rows[0];
  assert.ok(head.indexOf('Delivery Role') < 0, 'no Delivery Role column is added');
  assert.strictEqual(book.rows.find(r => r[0] === 'new@test.kh')[head.indexOf('Role')], 'logistics');
  assert.strictEqual(book.rows.find(r => r[0] === 'logi@test.kh')[head.indexOf('Role')], 'logistics');
  e.cache && Object.keys(e.cache).forEach(k => delete e.cache[k]);
  assert.strictEqual(key(LOGI), 'logistics');
  assert.strictEqual(JSON.stringify(e.ss.getSheetByName('User Manager').rows), um, 'User Manager untouched');
});

test('roles come straight from the master Employee List when it opens (Kim, 8 Dec 2026)', () => {
  const H = ['Employee ID', 'Full Name', 'Khmer Name', 'Email', 'Role', 'Active', 'ដឹកជញ្ជូន'];
  const FH = ['Email', 'Name', 'Role', 'Active', 'ដឹកជញ្ជូន'];
  const e = makeEnv(fixture(), { props: { USERS_SHEET_ID: 'fuel', MASTER_SHEET_ID: 'master' }, books: {
    master: { 'Employee List': [H,
      ['1', 'A', 'Admin', 'admin@test.kh', 'Admin', 'Yes', true],
      ['2', 'W', 'Wh', 'wh@test.kh, 2@id.isteel', 'Warehouse', 'Yes', true],
      ['3', 'G', 'Guard', 'guard@test.kh', 'Security', 'Yes', false]] },
    fuel: { Users: [FH, ['wh@test.kh', 'W', 'user', 'Yes', true], ['admin@test.kh', 'A', 'admin', 'Yes', true]] } } });
  e.run('setup()');
  assert.strictEqual(ok(e.call('boot', {}, WH)).user.roleKey, 'warehouse', 'master role wins over the stale Fuel copy');
  assert.strictEqual(ok(e.call('boot', {}, ADMIN)).user.roleKey, 'admin');
  assert.match(e.call('boot', {}, GUARD).error, /^NOACCESS/, 'ដឹកជញ្ជូន not ticked in the master');
});

test('old Delivery Role column still works for a plain user until it is merged (30 Oct 2026)', () => {
  const H = ['Email', 'Name', 'Role', 'Delivery Role', 'Active', 'ដឹកជញ្ជូន'];
  const e = makeEnv(fixture(), { props: { USERS_SHEET_ID: 'fuel' }, books: { fuel: { Users: [H,
    ['guard@test.kh', 'G', 'user', 'Security', 'Yes', true],
    ['admin@test.kh', 'A', 'admin', '', 'Yes', true],
    ['wh@test.kh', 'W', 'warehouse', 'Driver', 'Yes', true]] } } });
  e.run('setup()');
  assert.strictEqual(ok(e.call('boot', {}, GUARD)).user.roleKey, 'security');
  assert.strictEqual(ok(e.call('boot', {}, ADMIN)).user.roleKey, 'admin');
  assert.strictEqual(ok(e.call('boot', {}, WH)).user.roleKey, 'warehouse', 'Role wins over the old column');
});

test('one truck list: ISI trucks and drivers come from the Fuel sheet Driver & Truck tab (Kim, 17 Oct 2026)', () => {
  const H = ['Email', 'Name', 'Role', 'Active', 'ដឹកជញ្ជូន', 'Delivery Role'];
  const DT = ['ID_DL', 'ឈ្មោះ', 'ឈ្មោះតៃកុង', 'រូបថត', 'ក្រុមហ៊ុន', 'ប័ណ្ណបើកបរ', 'CODE', 'លេខសំគាល់បុគ្គលិក', 'ទំហំអាវ', 'ទំហាំស្បែកជើង', 'Odometer Broken?'];
  const e = makeEnv(fixture(), { props: { USERS_SHEET_ID: 'fuel' }, books: { fuel: {
    Users: [H, ['guard@test.kh', 'G', 'user', 'Yes', true, 'Security']],
    'Driver & Truck': [DT,
      [1, 'A', '01.Sok', '', 'ISI Steel', '', '3E-2588', '', '', '', 'No'],
      [2, 'B', '02.Dara', '', 'ISI Steel', '', '3E-2588', '', '', '', 'No'],
      [3, 'C', '03.Vibol', '', '', '', '2A-1111', '', '', '', ''],
      [4, 'D', '04.Rent', '', 'Fast Trans', '', '2B-9999', '', '', '', '']],
  } } });
  e.run('setup()');
  const b = ok(e.call('boot', {}, GUARD));
  assert.deepStrictEqual(b.plates, [{ plate: '3E-2588', type: '01.Sok, 02.Dara' }, { plate: '2A-1111', type: '03.Vibol' }]);
  assert.deepStrictEqual(b.drivers.map(d => d.name), ['01.Sok', '02.Dara', '03.Vibol', '04.Rent']);
  assert.ok(!b.plates.some(p => p.plate === 'TEST-0001'), 'the old Plate Number tab is no longer used');
  assert.strictEqual(b.plateCo['2B-9999'], 'Fast Trans');
});

// ---------------------------------------------------------------- 9-step flow (Kim, 20 Nov 2026)
const PHOTO = 'data:image/jpeg;base64,' + Buffer.from('jpg').toString('base64');
function v2Load(e, tripId, wh, dns, kg) {
  step(e); ok(rec(e, WH, { v2: true, code: 4, tripId, wh }));
  step(e); ok(rec(e, WH, { v2: true, code: 5, tripId, wh, dns: dns.map(dn => ({ dn })), confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  // Kim (22 Nov 2026): kg and photos at End Loading
  assert.ok(/^REQUIRED/.test(e.call('record', { v2: true, code: 6, tripId, wh, websling: false, ref: 'nokg' + tripId + wh }, WH).error || ''), 'End Loading needs the kg');
  step(e); ok(rec(e, WH, { v2: true, code: 6, tripId, wh, kg, photo: PHOTO }));
}

test('9-step flow: Scale Gate In, two warehouses, Scale Gate Out, per-DN unloading and delivery', () => {
  const e = env(); e.run('setup()');
  const g = ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', driver: '01.Driver A', ticket: 'T1', kg: 9000 }, GUARD));
  assert.ok(g.tripId);
  const again = ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', ticket: 'T1b' }, GUARD));
  assert.strictEqual(again.tripId, g.tripId); assert.ok(again.existed);
  const t = g.tripId;
  // Start Loading needs a warehouse and a DN
  let r = rec(e, WH, { v2: true, code: 5, tripId: t, dns: [{ dn: '9000000001' }] });
  assert.ok(!r.ok);
  v2Load(e, t, 'PNP1', ['9000000001'], 1200);
  // End Loading twice is refused; start again at the second warehouse
  r = rec(e, WH, { v2: true, code: 6, tripId: t, wh: 'PNP1', kg: 5 });
  assert.ok(!r.ok && /^START_LOADING_FIRST/.test(r.error), r.error);
  step(e); ok(rec(e, WH, { v2: true, code: 5, tripId: t, wh: 'PNP2', dns: [{ dn: '9000000002' }], confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  assert.strictEqual(ok(e.call('scaleTrip', { plate: 'TEST-0001' }, GUARD)).ready, false, 'still loading: the weigher types');
  r = rec(e, WH, { v2: true, code: 5, tripId: t, wh: 'PNP2', kg: 1, dns: [{ dn: '9000000002' }] });
  assert.ok(!r.ok && /^END_LOADING_FIRST/.test(r.error), r.error);
  step(e); ok(rec(e, WH, { v2: true, code: 6, tripId: t, wh: 'PNP2', kg: 800, photo: PHOTO }));
  const trip = ok(e.call('trip', { tripId: t }, ADMIN));
  const s = trip.trip || trip;
  assert.strictEqual(s.lastLoad, 6);
  assert.deepStrictEqual((s.dns || []).map(d => d.dn).sort(), ['9000000001', '9000000002']);
  assert.deepStrictEqual((s.dns || []).sort((a, b) => a.dn < b.dn ? -1 : 1).map(d => d.loadKg), [1200, 800], 'End Loading kg counts for the warehouse DN');
  // Warehouse rows carry the warehouse code and kg on the first DN row only
  const rows = logRows(e).filter(x => x[col('Master Trip ID')] === t);
  const starts = rows.filter(x => x[col('ស្ថានភាពដឹកជញ្ជូន')] === '៣.ចាប់ផ្តើម ឡើងទំនិញ');
  assert.strictEqual(starts.length, 2);

  const st2 = ok(e.call('scaleTrip', { plate: 'TEST-0001' }, GUARD));
  assert.ok(st2.ready);
  assert.deepStrictEqual(st2.dns.map(d => [d.dn, d.kg, d.wh]), [['9000000001', 1200, 'PNP1'], ['9000000002', 800, 'PNP2']]);
  assert.strictEqual(ok(e.call('scaleTrip', { plate: 'NONE-1' }, GUARD)).found, false);
  step(e, 20);
  const out = ok(e.call('scaleGate', { kind: 'out', plate: 'TEST-0001', ticket: 'T1', net: 2000, dns: ['9000000001', '9000000002'] }, GUARD));
  assert.strictEqual(out.tripId, t);
  assert.strictEqual(ok(e.call('scaleGate', { kind: 'out', plate: 'TEST-0001' }, GUARD)).skipped, 'NO_TRIP');

  // Driver steps per DN: unloading before arrival is refused
  r = rec(e, ADMIN, { v2: true, code: 12, tripId: t, dns: [{ dn: '9000000001' }] });
  assert.ok(!r.ok && /^ARRIVE_FIRST/.test(r.error), r.error);
  step(e, 30); ok(rec(e, ADMIN, { v2: true, code: 8, tripId: t, dns: [{ dn: '9000000001' }], photo: PHOTO }));
  r = rec(e, ADMIN, { v2: true, code: 13, tripId: t, dns: [{ dn: '9000000001' }] });
  assert.ok(!r.ok && /^START_UNLOAD_FIRST/.test(r.error), r.error);
  step(e); ok(rec(e, ADMIN, { v2: true, code: 12, tripId: t, dns: [{ dn: '9000000001' }] }));
  step(e); ok(rec(e, ADMIN, { v2: true, code: 13, tripId: t, dns: [{ dn: '9000000001' }] }));
  step(e); ok(rec(e, ADMIN, { v2: true, code: 9, tripId: t, dns: [{ dn: '9000000001', kg: 1200 }], photo: PHOTO }));
  // Second DN fails with a reason
  step(e, 30); ok(rec(e, ADMIN, { v2: true, code: 8, tripId: t, dns: [{ dn: '9000000002' }], photo: PHOTO }));
  r = rec(e, ADMIN, { v2: true, code: 11, tripId: t, dns: [{ dn: '9000000002' }], remark: '' });
  assert.ok(!r.ok);
  step(e); ok(rec(e, ADMIN, { v2: true, code: 11, tripId: t, dns: [{ dn: '9000000002' }], remark: 'customer closed', photo: PHOTO }));
  const end = ok(e.call('trip', { tripId: t }, ADMIN));
  assert.strictEqual((end.trip || end).stage, 'completed');
  // Report tab (Kim, 24 Nov 2026): time at each area; office roles only
  assert.ok(!e.call('report', {}, WH).ok);
  const rep = ok(e.call('report', { fresh: true }, ADMIN));
  assert.strictEqual(rep.summary.trips, 1);
  const tr = rep.trips[0];
  assert.deepStrictEqual([tr.wait, tr.load, tr.gate, tr.road, tr.total], [10, 15, 20, 30, 125], JSON.stringify(tr));   // wait PNP1 5 + PNP2 5; load 10 + 5; Gate Out 20 after; arrival 30 after
  assert.deepStrictEqual(rep.views.wh.map(w => [w.key, w.wait, w.load]), [['PNP1', 5, 10], ['PNP2', 5, 5]]);
  assert.strictEqual(rep.views.wh.find(w => w.key === 'PNP2').gate, 20);
  assert.ok(rep.views.cust.length >= 1 && rep.views.co.length === 1 && rep.views.driver.length === 1);
  assert.strictEqual(rep.targets.load, 90);
  // Delivery Plan STATUS (Kim, 24 Nov 2026): the finished state per DN, written by the 10-minute timer
  e.run('syncPlanStatus()');
  const planTab = e.ss.getSheetByName('Delivery Plan').rows;
  const ph = planTab[0], iS = ph.indexOf('STATUS'), iD = ph.indexOf('DN NUMBER');
  const stOf = dn => (planTab.find(r => String(r[iD]) === dn) || [])[iS];
  assert.strictEqual(stOf('9000000001'), 'បានប្រគល់');
  assert.strictEqual(stOf('9000000002'), 'ប្រគល់មិនបាន');
});

test('Delivery Plan STATUS shows the latest step while the DN is on the way', () => {
  const e = env(); e.run('setup()');
  const g = ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', driver: '01.Driver A', ticket: 'T9', kg: 9000 }, GUARD));
  v2Load(e, g.tripId, 'PNP1', ['9000000001'], 1200);
  e.run('syncPlanStatus()');
  const planTab = e.ss.getSheetByName('Delivery Plan').rows;
  const ph = planTab[0];
  const row = planTab.find(r => String(r[ph.indexOf('DN NUMBER')]) === '9000000001');
  assert.strictEqual(row[ph.indexOf('STATUS')], '៤.ឡើងទំនិញ រួចរាល់');
  const other = planTab.find(r => String(r[ph.indexOf('DN NUMBER')]) === '9000000003');
  assert.ok(!other || !other[ph.indexOf('STATUS')], 'untouched DN stays blank');
});

test('Scale Gate Out adds DNs no warehouse recorded, so the driver can scan them', () => {
  const e = env(); e.run('setup()');
  const g = ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', ticket: 'T7', kg: 9000 }, GUARD));
  v2Load(e, g.tripId, 'PNP1', ['9000000001'], 1200);
  step(e, 20);
  ok(e.call('scaleGate', { kind: 'out', plate: 'TEST-0001', ticket: 'T7', net: 2000, dns: ['9000000001', '9000000002'] }, GUARD));
  const s = ok(e.call('trip', { tripId: g.tripId }, ADMIN)); const t = s.trip || s;
  assert.deepStrictEqual((t.dns || []).map(d => d.dn).sort(), ['9000000001', '9000000002']);
  assert.ok(t.gateOut);
});

test('old Scale Gate Out rows with DNs only in the remark still put the DNs on the trip', () => {
  const e = env();
  const st = e.run("tripState([{ code: 1, time: 1, seq: 1 }, { code: 7, time: 2, seq: 2, remark: '⚖️ WB-1 · Net 20,500 kg · DN 5011992461, 5011992532' }])");
  assert.deepStrictEqual(Object.keys(st.dns).sort(), ['5011992461', '5011992532']);
  assert.strictEqual(st.stage, 'on_delivery');
});

test('warehouse refuses a truck that was not weighed in; a truck inside is not refused', () => {
  const e = env(); e.run('setup()');
  const r = ok(e.call('whReject', { plate: '3F-2414', wh: 'PNP1' }, WH));
  assert.ok(r.saved);
  const rows = e.ss.getSheetByName('Loading Rejected').rows;
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[1][1], '3F-2414');
  const g = ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', ticket: 'T8', kg: 9000 }, GUARD));
  const r2 = ok(e.call('whReject', { plate: 'TEST-0001' }, WH));
  assert.strictEqual(r2.tripId, g.tripId);
  assert.strictEqual(e.ss.getSheetByName('Loading Rejected').rows.length, 2);
});

test('loading queue: number at Gate In, same ticket keeps its number, call, status, board', () => {
  const e = env(); e.run('setup()');
  assert.strictEqual(ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', ticket: 'T0', kg: 9000 }, GUARD)).q, null);   // ISI trucks: no queue number
  const a = ok(e.call('scaleGate', { kind: 'in', plate: '4Z-9001', ticket: 'T1', kg: 9000 }, GUARD));
  const b = ok(e.call('scaleGate', { kind: 'in', plate: '4Z-9002', ticket: 'T2', kg: 9000 }, GUARD));
  assert.strictEqual(a.q.no, 1); assert.strictEqual(b.q.no, 2);
  assert.strictEqual(ok(e.call('scaleGate', { kind: 'in', plate: '4Z-9001', ticket: 'T1' }, GUARD)).q.no, 1);
  const st = ok(e.call('qStatus', { d: b.q.date, n: 2, k: b.q.k }, null));
  assert.strictEqual(st.pos, 2); assert.strictEqual(st.state, 'waiting');
  assert.ok(!e.call('qStatus', { d: b.q.date, n: 2, k: 'wrong' }, null).ok);
  const l = ok(e.call('qList', {}, WH));
  const r1 = l.rows.find(x => x.no === 1);
  ok(e.call('qCall', { row: r1.row, wh: 'PNP1' }, WH));
  const st2 = ok(e.call('qStatus', { d: b.q.date, n: 2, k: b.q.k }, null));
  assert.strictEqual(st2.pos, 1); assert.strictEqual(st2.calling[0].wh, 'PNP1');
  const bd = ok(e.call('qBoard', { k: l.boardKey }, null));
  assert.strictEqual(bd.waiting.length, 1); assert.strictEqual(bd.called[0].no, 1);
  ok(e.call('qCall', { row: r1.row, undo: true }, WH));
  assert.strictEqual(ok(e.call('qBoard', { k: l.boardKey }, null)).waiting.length, 2);
});

test('call any truck inside, even with no queue number (Kim, 8 Dec 2026)', () => {
  const e = env(); e.run('setup()');
  const g = ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', ticket: 'T0', kg: 9000 }, GUARD));
  assert.strictEqual(g.q, null);
  ok(e.call('qCall', { trip: g.tripId, plate: 'TEST-0001', driver: 'D', wh: 'PNP1' }, WH));
  const l = ok(e.call('qList', {}, WH));
  const r = l.rows.find(x => x.trip === g.tripId);
  assert.ok(r && r.state === 'called' && r.wh === 'PNP1', JSON.stringify(l.rows));
  ok(e.call('qCall', { trip: g.tripId, plate: 'TEST-0001', wh: 'PNP2' }, WH));
  const l2 = ok(e.call('qList', {}, WH));
  assert.strictEqual(l2.rows.filter(x => x.trip === g.tripId).length, 1, 'no second row');
  assert.strictEqual(l2.rows.find(x => x.trip === g.tripId).wh, 'PNP2');
});

test('close trips that are not on the scale pending list (Kim, 8 Dec 2026)', () => {
  const e = makeEnv(fixture(), { props: { SCALE_SHEET_ID: 'scale' }, books: { scale: { 'Scale Tickets': [['Ticket No', 'Status', 'Truck No'],
    ['W1', 'Open', 'TEST-0001'], ['W2', 'Done', 'TEST-0002']] } } });
  e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  step(e, 2); const b = gateIn(e, 'TEST-0002');
  assert.match(e.call('staleList', {}, WH).error, /^DENIED/, 'admin only');
  const l = ok(e.call('staleList', {}, ADMIN));
  assert.deepStrictEqual(l.trips.map(x => x.id), [b.tripId]);
  const c = ok(e.call('staleClose', {}, ADMIN));
  assert.strictEqual(c.closed, 1);
  assert.strictEqual(ok(e.call('staleList', {}, ADMIN)).trips.length, 0);
  assert.strictEqual(ok(e.call('homeCount', {}, ADMIN)).waiting, 1, 'the truck still on the scale stays');
});

test('Scale Gate In needs a signed-in active user; old trips are untouched', () => {
  const e = env(); e.run('setup()');
  const r = e.call('scaleGate', { kind: 'in', plate: 'TEST-0002' }, 'google:nobody@test.kh');
  assert.ok(!r.ok);
  assert.ok(!ok(e.call('scaleGate', { kind: 'out', plate: 'TEST-0002' }, GUARD)).tripId);
});

test('home menu: Transport tile counts trucks inside (Gate In, no Gate Out); drivers see none', () => {
  const e = env(); e.run('setup()');
  assert.strictEqual(ok(e.call('homeCount', {}, ADMIN)).waiting, 0);
  const a = gateIn(e, 'TEST-0001');
  step(e, 2); gateIn(e, 'TEST-0002');
  assert.strictEqual(ok(e.call('homeCount', {}, WH)).waiting, 2);
  loadAndOut(e, a.tripId, ['9000000001']);
  assert.strictEqual(ok(e.call('homeCount', {}, ADMIN)).waiting, 1);
});

test('v2 Start Loading: a DN not in the Delivery Plan needs its customer', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  step(e); ok(e.call('record', { v2: true, code: 4, tripId: a.tripId, wh: 'PNP1', ref: ref() }, WH));
  step(e);
  const bad = e.call('record', { v2: true, code: 5, tripId: a.tripId, wh: 'PNP1', dns: [{ dn: '9100000001' }], ref: ref() }, WH);
  assert.ok(!bad.ok && /REQUIRED/.test(bad.error), JSON.stringify(bad));
  ok(e.call('record', { v2: true, code: 5, tripId: a.tripId, wh: 'PNP1', dns: [{ dn: '9000000001' }, { dn: '9100000001', custId: '6100000002', custName: 'TEST Customer B' }], ref: ref(), confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }, WH));
  const r = logRows(e).find(x => String(x[col('លេខដឹកជញ្ជូន (DN#)')]) === '9100000001');
  assert.strictEqual(r[col('អតិថិជន')], '6100000002-TEST Customer B');
});

test('step names numbered like the 9-step flow; old names still read', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  step(e); ok(e.call('record', { v2: true, code: 4, tripId: a.tripId, wh: 'PNP1', ref: ref() }, WH));
  const r = logRows(e).filter(x => x[col('Master Trip ID')] === a.tripId).map(x => x[col('ស្ថានភាពដឹកជញ្ជូន')]);
  assert.deepStrictEqual(r, ['១.ចូលថ្លឹង', '២.ដល់ឃ្លាំង']);
  ['៥.ចាប់ផ្តើម ឡើងទំនិញ', '៣.ចាប់ផ្តើម ឡើងទំនិញ'].forEach(x => assert.strictEqual(e.run('eventCode(' + JSON.stringify(x) + ')'), 5));
  assert.strictEqual(e.run('eventCode("១០.ចាប់ផ្តើមទំលាក់ទំនិញ")'), 12);
  assert.strictEqual(e.run('eventCode("៧.ចាប់ផ្តើមទំលាក់ទំនិញ")'), 12);
  assert.strictEqual(e.run('eventCode("៧.ចេញពីកន្លែងថ្លឹង")'), 7);
  assert.strictEqual(e.run('eventCode("២.ដល់កន្លែងចែកបុង")'), 2);
});

test('recorder: an Admin recording a truck step gets the truck group from the plate (rented = ៥)', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, '3A-9999');
  loadAndOut(e, a.tripId, ['9000000001']);
  step(e); ok(rec(e, ADMIN, { code: 8, tripId: a.tripId, dns: [{ dn: '9000000001' }], truckType: 'isi', confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  const r = logRows(e).filter(x => x[col('Master Trip ID')] === a.tripId).pop();
  assert.strictEqual(r[col('អ្នកកត់ត្រា')], '៥.ឡានជួល');
});

test('warehouses come from SSK-INBOUND-DATA Warehouse List (entrance code, else warehouse code)', () => {
  const e = makeEnv(fixture(), { books: { '1dpT1fKej2LAqu8TCjDGjnutbK0AKc49j0NLig6JGXBM': { 'Warehouse List': [
    ['Warehouse Code', 'Entrace Code', 'Warehouse Description'], ['WH IB', 'A1', 'Raw Materials'], ['WH OB', '', '']] } } });
  e.run('setup()');
  const b = ok(e.call('boot', {}, ADMIN));
  assert.deepStrictEqual(b.warehouses, ['A1', 'WH OB']);
  assert.strictEqual(b.whNames.A1, 'WH IB · Raw Materials');
});

test('master file (Master Data - All - For Apps) wins over the old Warehouse List', () => {
  const e = makeEnv(fixture(), { books: {
    '1AtbdmWOJbYbiXD4vbpz6h5W3G2WWiek_grt1FeQ8hEc': { Warehouse: [['Warehouse Code', 'Entrace Code', 'Warehouse Description'], ['WH GVM', 'G9', 'Master test']] },
    '1dpT1fKej2LAqu8TCjDGjnutbK0AKc49j0NLig6JGXBM': { 'Warehouse List': [['Warehouse Code', 'Entrace Code', 'Warehouse Description'], ['WH IB', 'A1', 'Old']] } } });
  e.run('setup()');
  const b = ok(e.call('boot', {}, ADMIN));
  assert.deepStrictEqual(b.warehouses, ['G9']);
});

test('same DN loaded at a 2nd warehouse on the same truck: warning only (Kim, 23 Nov 2026)', () => {
  const e = env(); e.run('setup()');
  const t = ok(e.call('scaleGate', { kind: 'in', plate: 'TEST-0001', ticket: 'T9' }, GUARD)).tripId;
  v2Load(e, t, 'PNP1', ['9000000001'], 1200);
  step(e);
  const w = rec(e, WH, { v2: true, code: 5, tripId: t, wh: 'PNP2', dns: [{ dn: '9000000001' }] });
  assert.ok(w.ok && w.data.needConfirm && w.data.needConfirm.some(x => x.code === 'DN_SECOND_PICKUP'), JSON.stringify(w));
  ok(rec(e, WH, { v2: true, code: 5, tripId: t, wh: 'PNP2', dns: [{ dn: '9000000001' }], confirm: ['DN_SECOND_PICKUP', 'DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  step(e); ok(rec(e, WH, { v2: true, code: 6, tripId: t, wh: 'PNP2', kg: 800, photo: PHOTO }));
  const s = ok(e.call('trip', { tripId: t }, ADMIN)); const tr = s.trip || s;
  assert.deepStrictEqual((tr.dns || []).map(d => d.dn), ['9000000001'], 'still one DN on the trip');
  assert.strictEqual(tr.dns[0].loadKg, 2000, 'kg from both warehouses adds up');
});

test('record answers with the trip summary so the phone moves on at once', () => {
  const e = env(); e.run('setup()');
  const g = gateIn(e, 'TEST-0001');
  assert.equal(g.trip.id, g.tripId); assert.equal(g.trip.plate, 'TEST-0001'); assert.equal(g.trip.legacy, false);
  step(e); const r = ok(rec(e, WH, { code: 4, tripId: g.tripId, v2: true, wh: 'PNP1' }));
  assert.equal(r.trip.lastLoad, 4); assert.equal(r.trip.wh, 'PNP1');
  const o = ok(e.call('ops', {}, WH)).trips.find(x => x.id === g.tripId);
  assert.deepEqual(r.trip, o);
});

test('undo End Loading (Kim, 7 Dec): the warehouse takes back a mistaken Finish until Gate Out', () => {
  const e = env(); e.run('setup()');
  const { tripId } = gateIn(e, 'TEST-0001');
  step(e); ok(rec(e, LOGI, { code: 2, tripId, dns: [{ dn: 'DN-UNDO-1' }], confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  step(e); ok(rec(e, LOGI, { code: 3, tripId }));
  step(e); ok(rec(e, WH, { code: 4, tripId }));
  step(e); ok(rec(e, WH, { code: 5, tripId }));
  step(e); ok(rec(e, WH, { code: 6, tripId, wh: 'PNP1', kg: 3000, websling: false }));
  const n = e.ss.getSheetByName('Time Log').rows.length;
  ok(e.call('undoEnd', { tripId }, WH));
  assert.strictEqual(e.ss.getSheetByName('Time Log').rows.length, n - 1);
  assert.ok(/^NOTHING/.test(e.call('undoEnd', { tripId }, WH).error));   // nothing left to undo
  step(e); ok(rec(e, WH, { code: 6, tripId, wh: 'PNP1', kg: 3100, websling: false }));   // can finish again
  step(e); ok(rec(e, GUARD, { code: 7, tripId }));
  assert.ok(/^LOCKED/.test(e.call('undoEnd', { tripId }, WH).error));   // weighed out: locked
});

test('edit previous step (Kim, 8 Dec): office roles go back one step with a reason; the scale rows stay', () => {
  const e = env(); e.run('setup()');
  const { tripId } = gateIn(e, 'TEST-0001');
  step(e); ok(rec(e, LOGI, { code: 2, tripId, dns: [{ dn: 'DN-BACK-1' }], confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  step(e); ok(rec(e, LOGI, { code: 3, tripId }));
  ok(e.call('undoStep', { tripId, reason: 'typo' }, WH)); step(e); ok(rec(e, LOGI, { code: 3, tripId }));
  
  const n = e.ss.getSheetByName('Time Log').rows.length;
  ok(e.call('undoStep', { tripId, reason: 'wrong warehouse' }, LOGI));
  assert.strictEqual(e.ss.getSheetByName('Time Log').rows.length, n - 1);
  step(e); ok(rec(e, LOGI, { code: 3, tripId }));   // records it again
});

test('edit previous step: warehouse goes back only its own steps', () => {
  const e = env(); e.run('setup()');
  const { tripId } = gateIn(e, 'TEST-0001');
  step(e); ok(rec(e, LOGI, { code: 2, tripId, dns: [{ dn: 'DN-BACK-2' }], confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  ok(e.call('undoStep', { tripId, reason: 'wrong code' }, WH));   // Arrival (code 2) is a warehouse step
  assert.ok(/^(LOCKED|NOTHING)/.test(e.call('undoStep', { tripId, reason: 'wrong code' }, WH).error), 'Gate In stays with the scale');
});

test('waiting log (Kim, 8 Dec): wall QR and the trip page start a wait, Start Loading or End stops it', () => {
  const e = env(); e.run('setup()');
  const { tripId } = gateIn(e, 'TEST-0001');
  const key = e.run("waitKey_('A1')");
  assert.ok(!e.call('waitInfo', { w: 'A1', k: 'bad' }, null).ok, 'wrong key refused');
  ok(e.call('waitInfo', { w: 'A1', k: key }, null));
  assert.ok(!e.call('waitSave', { w: 'A1', k: key, plate: 'TEST-0001', reason: 'nope' }, null).ok, 'reason must be on the list');
  const s = ok(e.call('waitSave', { w: 'A1', k: key, plate: 'TEST-0001', reason: 'production', remark: 'SKU 12 still on the line' }, null));
  assert.ok(s.linked && !s.existed);
  let w = ok(e.call('ops', {}, WH)).waits;
  assert.strictEqual(w[tripId].reason, 'Production is not complete');
  const again = ok(e.call('waitSave', { w: 'A1', k: key, plate: 'TEST-0001', reason: 'manpower' }, null));
  assert.ok(again.existed, 'same truck keeps its wait');
  step(e, 45);
  ok(e.call('waitEnd', { tripId }, WH));
  assert.deepStrictEqual(ok(e.call('ops', {}, WH)).waits, {});
  const row = e.ss.getSheetByName('Waiting Log').rows[1];
  assert.strictEqual(row[10], 45, 'minutes');
  assert.ok(!e.call('waitStart', { tripId, reason: 'queue' }, as('nobody@test.kh')).ok);
  ok(e.call('waitStart', { tripId, reason: 'queue', remark: 'x' }, WH));
});

test('finished scale ticket whose Gate Out never arrived is picked up (Kim, 15 Dec 2026)', () => {
  const now = new Date();
  const e = makeEnv(fixture(), { props: { SCALE_SHEET_ID: 'scale' }, books: { scale: { 'Scale Tickets': [['Ticket No', 'Status', 'Truck No', 'Come to', 'DN No', '2nd Time', 'Net'],
    ['W9', 'Done', 'TEST-0001', 'Load', '5000978752, 5000978754', new Date(now.getTime() + 60000), 12000]] } } });
  e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  e.run('scaleSync_()');
  e.run('scaleSync_()');
  const o = ok(e.call('ops', {}, ADMIN));
  const tr = (o.trips || []).find(x => x.id === a.tripId);
  assert.ok(tr && tr.gateOut, JSON.stringify(tr));
});

test('Start Loading refuses a DN the plan puts on another truck; Admin/Supervisor may confirm (Kim, 15 Dec 2026)', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, '3A-9998');
  step(e); ok(rec(e, LOGI, { code: 2, tripId: a.tripId, dns: [{ dn: '9000000001' }], confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  step(e); ok(rec(e, LOGI, { code: 3, tripId: a.tripId }));
  step(e); ok(rec(e, WH, { code: 4, tripId: a.tripId }));
  step(e);
  const r = rec(e, WH, { code: 5, tripId: a.tripId, dns: [{ dn: '9000000001' }], confirm: ['DN_SECOND_PICKUP', 'DN_DUPLICATE', 'DN_NOT_IN_PLAN'] });
  assert.match(String(r.error || ''), /PLAN_OTHER_TRUCK/, JSON.stringify(r));
});

test('End Loading with several DNs keeps a kg for each DN (Kim, 15 Dec 2026)', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, '3A-9997');
  step(e); ok(rec(e, LOGI, { code: 2, tripId: a.tripId, dns: [{ dn: '9000000001' }, { dn: '9000000002' }], confirm: ['DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'] }));
  step(e); ok(rec(e, LOGI, { code: 3, tripId: a.tripId }));
  step(e); ok(rec(e, WH, { code: 4, tripId: a.tripId }));
  step(e); ok(rec(e, ADMIN, { code: 5, tripId: a.tripId, confirm: ['DN_SECOND_PICKUP', 'DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'], dns: [{ dn: '9000000001' }, { dn: '9000000002' }] }));
  step(e); const r = ok(rec(e, WH, { code: 6, tripId: a.tripId, wh: 'PNP1', websling: false, dnKg: { '9000000001': 1200, '9000000002': 800 } }));
  const d = (r.data || r).trip.dns;
  assert.strictEqual(d.find(x => x.dn === '9000000001').loadKg, 1200);
  assert.strictEqual(d.find(x => x.dn === '9000000002').loadKg, 800);
});

test('one DN loaded at two warehouses: the scale prefill adds the kg up (Kim, 15 Dec 2026)', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  const CF = ['DN_SECOND_PICKUP', 'DN_DUPLICATE', 'DN_NOT_IN_PLAN', 'PLAN_OTHER_TRUCK'];
  step(e); ok(rec(e, WH, { code: 5, tripId: a.tripId, wh: 'PNP1', dns: [{ dn: '9000000001' }], confirm: CF }));
  step(e); ok(rec(e, WH, { code: 6, tripId: a.tripId, wh: 'PNP1', kg: 400, websling: false }));
  step(e); ok(rec(e, WH, { code: 5, tripId: a.tripId, wh: 'PNP2', dns: [{ dn: '9000000001' }], confirm: CF }));
  step(e); ok(rec(e, WH, { code: 6, tripId: a.tripId, wh: 'PNP2', kg: 600, websling: false }));
  const st = ok(e.call('scaleTrip', { plate: 'TEST-0001' }, GUARD));
  assert.deepStrictEqual(st.dns.map(d => d.kg), [1000]);
  assert.deepStrictEqual(st.dns[0].parts.map(x => [x.wh, x.kg]), [['PNP1', 400], ['PNP2', 600]], 'kg of each warehouse is listed (Kim, 18 Dec 2026)');
});

test('no waiting on a truck that left or a canceled trip; Cancel trip ends a running wait (15 Dec 2026)', () => {
  const e = env(); e.run('setup()');
  const a = gateIn(e, 'TEST-0001');
  ok(e.call('waitStart', { tripId: a.tripId, reason: 'queue' }, WH));
  ok(rec(e, ADMIN, { code: 10, tripId: a.tripId, remark: 'customer cancelled' }));
  assert.deepStrictEqual(ok(e.call('ops', {}, ADMIN)).waits, {});
  assert.ok(!e.call('waitStart', { tripId: a.tripId, reason: 'queue' }, WH).ok);
});

test('2-character plates like 16 are accepted; an open Load ticket with no Gate In opens the trip (Kim, 17 Dec 2026)', () => {
  const now = new Date();
  const e = makeEnv(fixture(), { props: { SCALE_SHEET_ID: 'scale' }, books: { scale: { 'Scale Tickets': [['Ticket No', 'Status', 'Truck No', 'Company', 'Come to', 'DN No', 'Driver', '1st Time', '1st Weight (kg)', '2nd Time', 'Net'],
    ['W16', 'Open', '16', 'RM', 'Load', '', '', new Date(now.getTime() - 60000), '680', '', '']] } } });
  e.run('setup()');
  const g = ok(e.call('scaleGate', { kind: 'in', plate: '04', ticket: 'W04', kg: 600 }, GUARD));
  assert.ok(g.tripId);
  e.run('scaleSync_()'); e.run('scaleSync_()');
  const o = ok(e.call('ops', {}, ADMIN));
  assert.ok((o.trips || []).some(x => x.plate === '16'), 'trip for plate 16');
  assert.strictEqual((o.trips || []).filter(x => x.plate === '16').length, 1);
});

test('KPC delivery report: admin only; Count Day and Pass/Fail; DN once; month report (Kim, 19 Dec 2026)', () => {
  const e = env(); e.run('setup()');
  ok(e.call('kpcInfo', {}, ADMIN));
  assert.ok(!e.call('kpcInfo', {}, SUP).ok, 'supervisor refused for now');
  e.ss.getSheetByName('KPC Customer').rows.push(['6100002125', 'TBK-DEPOT UNG SOTHEOUN', 'ដេប៉ូ អ៊ឹង សុធឿន', '11.9,105.6', 'Krong Suong', 'Tboung Khmum', 'KPC', 'YAN SOPHANIT', 'M', 'H']);
  e.ss.getSheetByName('KPC Truck').rows.push(['100418', 'ហយ ស៊ាងហ៊ត', '976054900', '3A-5526', 'ISI']);
  const info = ok(e.call('kpcInfo', {}, ADMIN));
  assert.strictEqual(info.customers.length, 1); assert.strictEqual(info.trucks[0].truck, '3A-5526');
  const base = { cid: '6100002125', kg: 1275, plan: '2026-11-30', actual: '2026-12-01', time: 'AM', transport: 'ISI', truck: '3A-5526', dn: '5011997222' };
  assert.ok(!e.call('kpcSave', Object.assign({}, base, { dn: '' }), ADMIN).ok, 'DN required');
  assert.ok(!e.call('kpcSave', Object.assign({}, base, { cid: '999' }), ADMIN).ok, 'customer from the list');
  const a = ok(e.call('kpcSave', Object.assign({ ref: 'k1' }, base), ADMIN));
  assert.deepStrictEqual([a.days, a.pf], [1, 'Pass']);
  assert.strictEqual(ok(e.call('kpcSave', Object.assign({ ref: 'k1' }, base), ADMIN)).existed, true, 'same tap twice');
  assert.ok(!e.call('kpcSave', Object.assign({}, base), ADMIN).ok, 'DN only once');
  const b = ok(e.call('kpcSave', Object.assign({}, base, { dn: '5011997223', actual: '2026-12-04', transport: '3PL', truck: '3C-0001', co: 'ACME' }), ADMIN));
  assert.deepStrictEqual([b.days, b.pf], [4, 'Fail']);
  const rep = ok(e.call('kpcReport', { month: '2026-12' }, ADMIN));
  assert.deepStrictEqual([rep.n, rep.kg, rep.pass], [2, 2550, 1]);
  assert.strictEqual(rep.late.length, 1);
  ok(e.call('kpcDelete', { id: b.id, reason: 'test' }, ADMIN));
  assert.strictEqual(ok(e.call('kpcReport', { month: '2026-12' }, ADMIN)).n, 1);
});

test('no-scale branch: QR Gate In uses the fixed empty weight, Gate Out calculates gross; admin only (Kim, 19 Dec 2026)', () => {
  const TH = ['CODE', 'ក្រុមហ៊ុន', 'Inspected Vehicle Weight (kg)', 'Actual Vehicle Weight (kg)', 'Max. Gross Weight (kg)'];
  const e = makeEnv(fixture(), { props: { MASTER_SHEET_ID: 'master' }, books: { master: { Truck: [TH, ['TEST-0001', 'ISI Steel', 7600, 7850, 16000], ['3A-1111', 'ISI Steel', 7000, '', 16000], ['3A-2222', 'ISI Steel', '', '', '']] } } });
  e.run('setup()');
  assert.ok(!e.call('qrGate', { kind: 'in', plate: 'TEST-0001' }, SUP).ok, 'admin only');
  assert.ok(!e.call('qrGate', { kind: 'in', plate: '3A-2222' }, ADMIN).ok, 'a truck without a fixed weight is refused');
  const info = ok(e.call('qrTruck', { plate: 'https://x/q?plate=3A-1111' }, ADMIN));
  assert.deepStrictEqual([info.plate, info.master.empty, info.master.src], ['3A-1111', 7000, 'certificate'], 'certificate weight when never weighed');
  const a = ok(e.call('qrGate', { kind: 'in', plate: 'TEST-0001' }, ADMIN));
  assert.strictEqual(a.empty, 7850); assert.ok(a.tripId);
  assert.ok(!e.call('qrGate', { kind: 'out', plate: 'TEST-0001' }, ADMIN).ok, 'not ready before End Loading');
  v2Load(e, a.tripId, 'G3', ['9000000001'], 4650);
  const o = ok(e.call('qrGate', { kind: 'out', plate: 'TEST-0001' }, ADMIN));
  assert.deepStrictEqual([o.goods, o.gross, o.over], [4650, 12500, false]);
  const tr = (ok(e.call('ops', {}, ADMIN)).trips || []).find(x => x.id === a.tripId);
  assert.ok(tr && tr.gateOut, 'Gate Out written');
});
