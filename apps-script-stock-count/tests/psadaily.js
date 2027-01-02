// The day's PSA list and the midnight Telegram summary. Run: node apps-script-stock-count/tests/psadaily.js
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'Stock.gs'), 'utf8');
const part = src.slice(src.indexOf('const PSA_APP'), src.indexOf('function psaDailyTrigger_'));
const led = [
  { Date: '2027-01-02', Time: '13:37', Type: 'TRANSFER OUT', 'Txn ID': 'T1-O', 'Transfer ID': 'T1', Bin: 'A', 'Other Bin': 'P', Material: '1', Description: 'Coil <a>', Batch: 'B1', Out: '1,263', UoM: 'KG', Remark: 'PSA · received by Son', User: 'u' },
  { Date: '2027-01-02', Time: '09:00', Type: 'TRANSFER OUT', 'Txn ID': 'T2-1-O', 'Transfer ID': 'T2-1', Bin: 'A', 'Other Bin': 'P', Material: '2', Description: 'Pipe', Batch: 'B2', Out: '5', UoM: 'PC', Remark: 'PSA · received by Dara', User: 'u' },
  { Date: '2027-01-02', Time: '10:00', Type: 'TRANSFER OUT', 'Txn ID': 'T3-O', 'Transfer ID': 'T3', Bin: 'A', 'Other Bin': 'P', Material: '3', Out: '9', UoM: 'KG', Remark: 'PSA · received by X' },
  { Date: '2027-01-02', Time: '11:00', Type: 'TRANSFER OUT', 'Txn ID': 'T4-O', 'Transfer ID': 'T4', Bin: 'A', 'Other Bin': 'C', Material: '4', Out: '7', UoM: 'KG', Remark: '' },
  { Date: '2027-01-03', Time: '08:00', Type: 'REVERSAL', Reverses: 'T3-O', Remark: '' }];
const log = [{ 'Transfer ID': 'T1', Receiver: 'Son' }, { 'Transfer ID': 'T2', Receiver: 'Dara' }];
const sent = [], props = { PSA_TG_CHAT: '-1' };
let chartFails = false;
const chain = () => { const o = new Proxy({}, { get: (t, k) => (k === 'getAs' ? () => { if (chartFails) throw new Error('no'); return { setName: () => 'PNG' }; } : () => o) }); return o; };
const ctx = { SH: {}, PSA_COLS: [], console: { log() {}, warn() {} }, ledFind_: (c, v) => led.filter(r => r[c] === v), objs_: () => log, num_: v => Number(String(v).replace(/,/g, '')),
  counter_: () => ({}), clip_: v => v, prop_: k => props[k] || '', psaToken_: () => 'tok', psaNum_: n => n.toLocaleString('en-US'), invEsc_: s => String(s).replace(/</g, '&lt;'),
  fmt_: (d, f) => (f === 'EEE' ? 'Sat' : f === 'dd-MM-yyyy' ? '02-01-2027' : new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10)),
  psaApi_: (tok, m, payload) => { sent.push([m, payload]); return { ok: true }; }, Charts: { ColumnType: {}, newDataTable: chain, newTableChart: chain },
  PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => { props[k] = v; } }) } };
vm.createContext(ctx);
vm.runInContext(part, ctx);
const day = JSON.parse(JSON.stringify(ctx.psaList_({}, { date: '2027-01-02' })));
assert.deepStrictEqual(day.rows.map(r => [r.id, r.receiver, r.qty]), [['T2', 'Dara', 5], ['T1', 'Son', 1263]]);
assert.strictEqual(ctx.psaDailySend_('2027-01-02'), '');
assert.strictEqual(sent[0][0], 'sendPhoto');
assert(sent[0][1].caption.includes('2 transfers, 5 PC + 1,263 KG'));
assert(sent[0][1].caption.includes('?psa=2027-01-02'));
chartFails = true;
assert.strictEqual(ctx.psaDailySend_('2027-01-02'), '');
assert.strictEqual(sent[1][0], 'sendMessage');
assert(sent[1][1].text.includes('Coil &lt;a>, B1'));
assert(ctx.psaDailySend_('2027-01-05').startsWith('No PSA'));
assert.strictEqual(sent.length, 2);
console.log('PSA daily summary tests: passed');

// The midnight PDF report: laid out in a temp sheet, then Drive, Telegram and email. Every block written must match its range.
const mails = [], saved = [], written = [];
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 1 : any()), apply: () => any() });
const range = (r, c, h, w) => { const o = new Proxy({}, { get: (t, k) => (k === 'setValues' ? v => { assert.strictEqual(v.length, h || 1); v.forEach(x => assert.strictEqual(x.length, w || 1)); written.push(v); return o; } : () => o) }); return o; };
const sheet = new Proxy({}, { get: (t, k) => (k === 'getRange' ? range : k === 'getMaxRows' ? () => 1000 : k === 'getMaxColumns' ? () => 26 : k === 'insertImage' ? () => { throw new Error('no logo'); } : () => 7) });
const folder = { getFoldersByName: () => ({ hasNext: () => false }), createFolder: () => folder, getId: () => 'F', getFilesByName: () => ({ hasNext: () => false }), createFile: f => { saved.push(f.name); return { getUrl: () => 'u' }; } };
const pdf = { setName(n) { this.name = n; return this; }, getName() { return this.name; } };
Object.assign(ctx, { SpreadsheetApp: { create: () => ({ getSheets: () => [sheet], getId: () => 'S' }), flush() {}, BorderStyle: any(), newRichTextValue: any, newTextStyle: any },
  ScriptApp: { getOAuthToken: () => 't' }, UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getBlob: () => pdf }) },
  DriveApp: { createFolder: () => folder, getFolderById: () => folder, getFileById: () => ({ setTrashed() {} }) },
  MailApp: { sendEmail: m => mails.push(m) }, fail_: (c, m) => { throw new Error(m); }, counter_: () => ({ admin: true }) });
props.PSA_REPORT_EMAILS = '';
assert.throws(() => ctx.psaMailSave_({}, { emails: ['nope'] }), /Not an email/);
assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.psaMailSave_({}, { emails: [' A@b.co ', 'a@b.co', 'c@d.co'] }))), { emails: ['a@b.co', 'c@d.co'] });
sent.length = 0;
assert.strictEqual(ctx.psaDailyReport_('2027-01-02'), '');
assert.deepStrictEqual(saved, ['PSA Transfers 2027-01-02.pdf']);
assert.strictEqual(sent[0][0], 'sendDocument');
assert.strictEqual(mails[0].to, 'a@b.co,c@d.co');
assert(mails[0].subject.startsWith('PSA Transfers Report, '));
assert(mails[0].htmlBody.includes('?psa=2027-01-02" style=') && mails[0].htmlBody.includes('>View in the app</a>'));
assert(!mails[0].body.includes('http'));
fs.writeFileSync(path.join(require('os').tmpdir(), 'psa-mail.html'), '<meta charset="utf-8">' + mails[0].htmlBody);
assert.strictEqual(written[2].length, 2);   // one total per unit
assert.strictEqual(ctx.psaDailyReport_('2027-01-05'), '');
assert.strictEqual(mails.length, 1);
console.log('PSA daily report tests: passed');
