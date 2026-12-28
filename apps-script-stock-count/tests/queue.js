// Move queue test: lines are accepted, posted in order, a refusal is reported, a repeat is not posted twice.
// Run: node apps-script-stock-count/tests/queue.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const grid = [];
const sh = { getLastRow: () => grid.length, getLastColumn: () => 7, getMaxRows: () => 1000, setFrozenRows() {}, appendRow: r => { grid.push(r.slice()); },
  deleteRows: (a, n) => { grid.splice(a - 1, n); },
  getRange: (r, c, nr, nc) => { nr = nr || 1; nc = nc || 1; const rg = {
    getValues: () => grid.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)), getDisplayValues: () => rg.getValues(),
    setValue: v => { grid[r - 1][c - 1] = v; }, setValues: vs => vs.forEach((row, i) => row.forEach((v, j) => { grid[r - 1 + i][c - 1 + j] = v; })),
    setFontWeight: () => rg, setBackground: () => rg, setFontColor: () => rg, setNumberFormat: () => rg }; return rg; } };
grid.push(['Request ID', 'Queued At', 'User', 'Payload', 'Status', 'Result', 'Tries']);
const ctx = { console, SpreadsheetApp: { flush() {}, getActive: () => ({ getSheetByName: () => sh, insertSheet: () => sh }) },
  CacheService: { getScriptCache: () => ({ get: () => JSON.stringify({ Name: 'Op' }), put() {} }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'x', setProperty() {} }) },
  ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
  Utilities: { formatDate: () => '2026-12-24 10:00:00' }, ContentService: {}, DriveApp: {}, UrlFetchApp: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'rules.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Stock.gs'), 'utf8') + `
let posted = [];
move_ = (u, p) => { if (p.bad) fail_('DN_USED', 'again'); posted.push(p.requestId); return { id: 'T' + p.requestId, balance: 5 }; };
this.run = (l) => mqRun_({ email: 'a@b' }, l); this.posted = () => posted; this.status = ids => mqStatus_(ids); this.tick = mqTick;`, ctx);
const j = x => JSON.parse(JSON.stringify(x));
let r = j(ctx.run([{ requestId: 'a' }, { requestId: 'b', bad: 1 }, { requestId: 'c' }]));
assert.deepStrictEqual(r.map(x => x.ok), [true, false, true]);
assert.strictEqual(r[0].res.id, 'Ta'); assert.strictEqual(r[1].code, 'DN_USED');
assert.deepStrictEqual(j(ctx.posted()), ['a', 'c']);
r = j(ctx.run([{ requestId: 'a' }]));   // sent again: answered from the queue, not posted twice
assert.strictEqual(r[0].res.id, 'Ta'); assert.deepStrictEqual(j(ctx.posted()), ['a', 'c']); assert.strictEqual(grid.length, 4);
assert.strictEqual(j(ctx.status(['c', 'zz'])).c.s, 'DONE');
assert.throws(() => ctx.run([{}]), /BAD/);
console.log('Move queue tests: passed');
