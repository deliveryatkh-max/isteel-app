/* Stock list Excel report (Kim, 13 Dec 2026): one .xlsx with 3 sheets, ready to print.
 *  1. Summary            – key figures, totals by Material Group L1 / L2 and by bin
 *  2. Stock Count Report – same look as the SAP check report: ISI STEEL logo, navy header, Result,
 *                          Needs attention, Prepared / Checked / Approved by. A4 landscape.
 *  3. Data               – the plain table (filter + frozen header), like the old CSV.
 * ExcelJS (web/vendor/exceljs.min.js) is loaded only when the button is pressed.
 * window.stockXlsx(ctx) → Promise<Blob>.  ctx = { name, asOf, wh, sloc, lines, mats, byBin, dataHead, dataRows, user }
 */
(function () {
  'use strict';
  let libP = null;
  const lib = () => (window.ExcelJS ? Promise.resolve(window.ExcelJS) : (libP = libP || new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = '../vendor/exceljs.min.js?v=4.4.0';
    s.onload = () => (window.ExcelJS ? ok(window.ExcelJS) : no(new Error('ExcelJS'))); s.onerror = () => { libP = null; no(new Error('ExcelJS')); };
    document.head.appendChild(s); })));
  let logoP = null;
  const logo = () => (logoP = logoP || fetch('../icons/isi-steel-logo.png').then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null));

  const NAVY = 'FF0B2A55', BLUE = 'FF1E6FD9', GROUP = 'FFE8EFFA', TOTAL = 'FFDFE6F0', LINE = 'FFD0D7E2';
  const GREEN = 'FF137A3A', RED = 'FFC62828', AMBER = 'FFA15C00';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dmy = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? m[3] + '-' + MON[Number(m[2]) - 1] + '-' + m[1] : String(s || ''); };
  const num = v => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
  const r3 = v => Math.round(v * 1000) / 1000;
  const NF = '#,##0.###;[Red]-#,##0.###;0';
  const fill = c => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
  const thin = { style: 'thin', color: { argb: LINE } };
  const result = (cnt, diff) => (cnt == null ? 'Not counted' : !diff ? 'Match' : diff < 0 ? 'Short' : 'Over');
  const resColor = r => (r === 'Match' ? GREEN : r === 'Short' ? RED : AMBER);

  // Title block: logo at the right, title + meta line at the left, navy rule under it.
  function head(wb, ws, img, title, meta, cols) {
    ws.mergeCells(1, 1, 1, Math.max(2, cols - 3)); ws.mergeCells(2, 1, 2, Math.max(2, cols - 3));
    const t = ws.getCell(1, 1); t.value = title; t.font = { name: 'Arial', size: 18, bold: true, color: { argb: NAVY } }; t.alignment = { vertical: 'middle' };
    const m = ws.getCell(2, 1); m.value = meta; m.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF333333' } };
    ws.getRow(1).height = 30; ws.getRow(2).height = 18;
    if (img != null) ws.addImage(img, { tl: { col: cols - 2.4, row: 0.1 }, ext: { width: 120, height: 46 }, editAs: 'oneCell' });
    for (let c = 1; c <= cols; c++) ws.getCell(3, c).border = { bottom: { style: 'medium', color: { argb: NAVY } } };
    ws.getRow(3).height = 6;
  }
  function headRow(ws, r, labels, numCols) {
    const row = ws.getRow(r); labels.forEach((l, i) => { const c = row.getCell(i + 1); c.value = l; c.fill = fill(NAVY);
      c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.alignment = { vertical: 'middle', horizontal: numCols && numCols.indexOf(i + 1) >= 0 ? 'right' : 'left', wrapText: true }; });
    row.height = 22; return row;
  }
  function bodyRow(ws, r, vals, opt) {
    const row = ws.getRow(r); opt = opt || {};
    vals.forEach((v, i) => { const c = row.getCell(i + 1); c.value = v == null ? null : v;
      c.font = { name: 'Arial', size: 10, bold: !!opt.bold }; c.border = { bottom: thin };
      if (typeof v === 'number') c.numFmt = opt.pct && opt.pct.indexOf(i + 1) >= 0 ? '0.0%;[Red]-0.0%;0.0%' : NF;
      else if (i > 0) c.alignment = { horizontal: 'left', indent: 1 };
      if (opt.fill) c.fill = fill(opt.fill); });
    return row;
  }
  function section(ws, r, text, cols) {
    ws.mergeCells(r, 1, r, cols); const c = ws.getCell(r, 1); c.value = text;
    c.font = { name: 'Arial', size: 12, bold: true, color: { argb: NAVY } }; ws.getRow(r).height = 20;
  }
  function sign(ws, r, cols, user) {
    const at = [1, Math.max(3, Math.round(cols / 3) + 1), Math.max(5, Math.round(cols * 2 / 3) + 1)];
    ['Prepared by', 'Checked by', 'Approved by'].forEach((t, i) => {
      const c = ws.getCell(r, at[i]); c.value = t; c.font = { name: 'Arial', size: 11, bold: true };
      const n = ws.getCell(r + 1, at[i]); n.value = 'Name: ' + (i === 0 && user ? user : ''); n.font = { name: 'Arial', size: 10, color: { argb: 'FF555555' } };
      const d = ws.getCell(r + 2, at[i]); d.value = 'Date:'; d.font = { name: 'Arial', size: 10, color: { argb: 'FF555555' } };
      const s = ws.getCell(r + 3, at[i]); s.value = 'Signature:'; s.font = { name: 'Arial', size: 10, color: { argb: 'FF555555' } }; });
    return r + 4;
  }
  function print(ws, titleRow, lastCol) {
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 }, horizontalCentered: true };
    if (titleRow) ws.pageSetup.printTitlesRow = titleRow + ':' + titleRow;
    ws.headerFooter = { oddFooter: '&L&8&"Arial"Physical Stock Count › Stock list&R&8&"Arial"Page &P of &N' };
    ws.views = [{ showGridLines: false }];
  }


  // ---- Charts drawn on a canvas and put in the sheet as pictures (ExcelJS cannot write native Excel charts).
  const CW = 900, CH = 420;
  function canvas(title, sub) {
    const c = document.createElement('canvas'); c.width = CW * 2; c.height = CH * 2; const x = c.getContext('2d'); x.scale(2, 2);
    x.fillStyle = '#fff'; x.fillRect(0, 0, CW, CH); x.strokeStyle = '#d0d7e2'; x.strokeRect(0.5, 0.5, CW - 1, CH - 1);
    x.fillStyle = '#0b2a55'; x.font = 'bold 18px Arial'; x.fillText(title, 20, 32);
    if (sub) { x.fillStyle = '#666'; x.font = '12px Arial'; x.fillText(sub, 20, 52); }
    return [c, x];
  }
  const fmtN = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const clip = (x, t, w) => { t = String(t); if (x.measureText(t).width <= w) return t; while (t.length > 1 && x.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; };
  // Horizontal bars: items = [{ label, value, color }]
  function bars(title, sub, items, opt) {
    opt = opt || {}; const [c, x] = canvas(title, sub);
    if (!items.length) { x.fillStyle = '#888'; x.font = '14px Arial'; x.fillText('No data', 20, 100); return c; }
    const top = 70, lw = 230, vw = 90, rh = Math.min(30, (CH - top - 16) / items.length), bw = CW - lw - vw - 40;
    const mn = Math.min(0, ...items.map(i => i.value)), mx = Math.max(0, ...items.map(i => i.value)), span = (mx - mn) || 1;
    const z = 20 + lw + (-mn / span) * bw;
    items.forEach((it, i) => { const y = top + i * rh, h = Math.max(6, rh - 8);
      x.fillStyle = '#222'; x.font = '13px Arial'; x.textBaseline = 'middle'; x.fillText(clip(x, it.label, lw - 10), 20, y + rh / 2);
      const w = Math.abs(it.value) / span * bw, x0 = it.value < 0 ? z - w : z;
      x.fillStyle = it.color || '#1e6fd9'; x.fillRect(x0, y + (rh - h) / 2, Math.max(1, w), h);
      x.fillStyle = '#222'; x.font = 'bold 12px Arial'; const t = (opt.pct ? Math.round(it.value * 100) + '%' : fmtN(it.value)) + (it.unit ? ' ' + it.unit : '');
      const tw = x.measureText(t).width;
      if (it.value < 0 && x0 - tw - 6 < 20 + lw) { x.fillStyle = '#fff'; x.fillText(t, x0 + 6, y + rh / 2); } else x.fillText(t, it.value < 0 ? x0 - tw - 6 : x0 + w + 6, y + rh / 2); });
    x.strokeStyle = '#999'; x.beginPath(); x.moveTo(z, top - 4); x.lineTo(z, top + items.length * rh); x.stroke();
    return c;
  }
  function donut(title, sub, parts, share, shareLabel) {
    const [c, x] = canvas(title, sub); const tot = parts.reduce((a, p) => a + p.value, 0) || 1;
    const cx = 230, cy = 240, R = 140, r0 = 82; let a = -Math.PI / 2;
    parts.forEach(p => { const b = a + p.value / tot * Math.PI * 2; x.beginPath(); x.arc(cx, cy, R, a, b); x.arc(cx, cy, r0, b, a, true); x.closePath(); x.fillStyle = p.color; x.fill(); a = b; });
    x.fillStyle = '#0b2a55'; x.font = 'bold 34px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(Math.round(share * 100) + '%', cx, cy - 8); x.font = '13px Arial'; x.fillStyle = '#555'; x.fillText(shareLabel, cx, cy + 20); x.textAlign = 'left';
    parts.forEach((p, i) => { const y = 150 + i * 46; x.fillStyle = p.color; x.fillRect(450, y - 10, 20, 20);
      x.fillStyle = '#222'; x.font = '15px Arial'; x.fillText(p.label, 482, y); x.font = 'bold 15px Arial'; x.fillText(fmtN(p.value) + (p.value === 1 ? ' line' : ' lines'), 700, y); });
    return c;
  }
  const toPng = c => { const d = c.toDataURL('image/png'); return d.slice(d.indexOf(',') + 1); };

  window.stockXlsx = function (ctx) {
    return Promise.all([lib(), logo()]).then(([X, png]) => {
      const wb = new X.Workbook(); wb.creator = 'iSteel Stock Count'; wb.created = new Date();
      const img = png ? wb.addImage({ buffer: png, extension: 'png' }) : null;
      const L = ctx.lines, M = ctx.mats;
      const printed = (() => { const d = new Date(); return dmy(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')) + ' ' + d.toTimeString().slice(0, 5); })();
      const meta = 'Stock as of: ' + dmy(ctx.asOf) + ' (end of day)   |   Warehouse: ' + (ctx.wh || 'All') + '   |   SLoc: ' + (ctx.sloc || 'All');
      const byU = (arr, f) => { const o = {}; arr.forEach(x => { const v = num(x[f]); if (v == null) return; const u = String(x.uom || '').toUpperCase() || '-'; o[u] = r3((o[u] || 0) + v); }); return o; };
      const uTxt = o => Object.keys(o).sort().map(u => Number(o[u]).toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' ' + u).join('  ·  ') || '0';

      // ---------------- 1. Summary
      const s1 = wb.addWorksheet('Summary', { properties: { tabColor: { argb: NAVY } } });
      s1.columns = [{ width: 24 }, { width: 24 }, { width: 11 }, { width: 10 }, { width: 15 }, { width: 8 }, { width: 14 }, { width: 11 }, { width: 15 }];
      head(wb, s1, img, 'STOCK REPORT · SUMMARY', meta, 9);
      let r = 5;
      const counted = L.filter(l => l.cd).length, withDiff = L.filter(l => num(l.diff)).length;
      const kp = [['Materials', M.length], ['Lines (bin × material)', L.length], ['Bins', new Set(L.map(l => l.bin)).size],
        ['On hand', uTxt(byU(L, 'book'))], ['Lines counted', counted + (L.length ? '  (' + Math.round(counted / L.length * 100) + '%)' : '')],
        ['Never counted', L.length - counted], ['Lines with a difference', withDiff], ['Net difference', uTxt(byU(L.filter(l => num(l.diff)), 'diff'))]];
      kp.forEach(([k, v]) => { const a = s1.getCell(r, 1); a.value = k; a.font = { name: 'Arial', size: 10, color: { argb: 'FF555555' } }; a.border = { bottom: thin };
        s1.mergeCells(r, 2, r, 5); const b = s1.getCell(r, 2); b.value = v; b.font = { name: 'Arial', size: 11, bold: true, color: { argb: k === 'Lines with a difference' && v ? RED : 'FF101418' } };
        b.alignment = { horizontal: 'left' }; b.border = { bottom: thin }; r++; });
      r++; section(s1, r++, 'By Material Group L1 / L2', 9);
      headRow(s1, r++, ['Group L1', 'Group L2', 'Materials', 'Lines', 'On hand', 'UoM', 'Counted lines', 'Coverage', 'Difference'], [3, 4, 5, 7, 8, 9]);
      const gk = {}; L.forEach(l => { const k = (l.g1 || '—') + '|' + (l.g2 || '—') + '|' + (String(l.uom || '').toUpperCase());
        const g = gk[k] || (gk[k] = { g1: l.g1 || '—', g2: l.g2 || '—', uom: String(l.uom || '').toUpperCase(), mats: new Set(), lines: 0, book: 0, cnt: 0, diff: 0 });
        g.mats.add(l.material); g.lines++; g.book = r3(g.book + (num(l.book) || 0)); if (l.cd) g.cnt++; g.diff = r3(g.diff + (num(l.diff) || 0)); });
      Object.values(gk).sort((a, b) => a.g1.localeCompare(b.g1) || a.g2.localeCompare(b.g2) || a.uom.localeCompare(b.uom)).forEach(g => {
        const row = bodyRow(s1, r++, [g.g1, g.g2, g.mats.size, g.lines, g.book, g.uom, g.cnt, g.lines ? g.cnt / g.lines : 0, g.diff], { pct: [8] });
        if (g.diff) row.getCell(9).font = { name: 'Arial', size: 10, bold: true, color: { argb: g.diff < 0 ? RED : AMBER } }; });
      const tb = byU(L, 'book'), td = byU(L, 'diff');
      Object.keys(tb).sort().forEach((u, i) => { const Lu = L.filter(l => String(l.uom || '').toUpperCase() === u);
        bodyRow(s1, r++, [i ? '' : 'Grand total', '', new Set(Lu.map(l => l.material)).size, Lu.length, tb[u], u, Lu.filter(l => l.cd).length, Lu.length ? Lu.filter(l => l.cd).length / Lu.length : 0, td[u] || 0], { bold: true, fill: TOTAL, pct: [8] }); });
      r++; section(s1, r++, 'By Bin', 9);
      headRow(s1, r++, ['Bin', 'Bin Zone', 'Lines', 'Materials', 'On hand', 'UoM', 'Counted lines', 'Coverage', 'Last count'], [3, 4, 5, 7, 8]);
      const bk = {}; L.forEach(l => { const k = l.bin + '|' + String(l.uom || '').toUpperCase();
        const b = bk[k] || (bk[k] = { bin: l.bin, zone: l.zone || '', uom: String(l.uom || '').toUpperCase(), lines: 0, mats: new Set(), book: 0, cnt: 0, cd: '' });
        b.lines++; b.mats.add(l.material); b.book = r3(b.book + (num(l.book) || 0)); if (l.cd) { b.cnt++; if (l.cd > b.cd) b.cd = l.cd; } });
      Object.values(bk).sort((a, b) => String(a.bin).localeCompare(String(b.bin)) || a.uom.localeCompare(b.uom)).forEach(b => {
        bodyRow(s1, r++, [b.bin, b.zone, b.lines, b.mats.size, b.book, b.uom, b.cnt, b.lines ? b.cnt / b.lines : 0, b.cd ? dmy(b.cd) : '—'], { pct: [8] }); });
      r += 1; const f1 = s1.getCell(r, 1); f1.value = 'Printed: ' + printed; f1.font = { name: 'Arial', size: 8, color: { argb: 'FF777777' } };
      print(s1, 0, 9);


      // ---------------- Charts
      const sc = wb.addWorksheet('Charts', { properties: { tabColor: { argb: GREEN } } });
      sc.columns = Array.from({ length: 16 }, () => ({ width: 10 }));
      head(wb, sc, img, 'STOCK REPORT · CHARTS', meta, 16);
      const nC = L.filter(l => l.cd).length, nDiff = L.filter(l => num(l.diff)).length;
      const ch = [];
      ch.push(donut('Count coverage', 'Lines (bin × material) counted at least once', [{ label: 'Counted', value: nC - nDiff, color: '#137a3a' }, { label: 'Counted with a difference', value: nDiff, color: '#c62828' }, { label: 'Never counted', value: L.length - nC, color: '#c9d2de' }].filter((p, i) => i === 0 || p.value), L.length ? nC / L.length : 0, 'counted'));
      const units = Object.keys(byU(L, 'book')).sort((a, b) => (byU(L, 'book')[b]) - (byU(L, 'book')[a])).slice(0, 2);
      units.forEach(u => { const o = {}; L.filter(l => String(l.uom || '').toUpperCase() === u).forEach(l => { const k = (l.g2 || l.g1 || '—'); o[k] = r3((o[k] || 0) + (num(l.book) || 0)); });
        ch.push(bars('On hand by Material Group L2 (' + u + ')', 'Stock as of ' + dmy(ctx.asOf), Object.keys(o).map(k => ({ label: k, value: o[k], unit: u })).sort((a, b) => b.value - a.value).slice(0, 10))); });
      const cov = {}; L.forEach(l => { const k = l.bin || '—'; const b = cov[k] || (cov[k] = { n: 0, c: 0 }); b.n++; if (l.cd) b.c++; });
      ch.push(bars('Count coverage by bin', 'Share of lines counted', Object.keys(cov).map(k => ({ label: k, value: cov[k].c / cov[k].n, color: cov[k].c === cov[k].n ? '#137a3a' : '#1e6fd9' })).sort((a, b) => a.value - b.value).slice(0, 10), { pct: true }));
      ch.push(bars('Biggest differences (top 10)', 'Counted Qty − OH last count, by material', M.filter(g => num(g.diff)).sort((a, b) => Math.abs(num(b.diff)) - Math.abs(num(a.diff))).slice(0, 10)
        .map(g => ({ label: g.material + ' ' + (g.desc || ''), value: num(g.diff), unit: g.uom, color: num(g.diff) < 0 ? '#c62828' : '#a15c00' }))));
      ch.forEach((cv, i) => { const id = wb.addImage({ base64: toPng(cv), extension: 'png' });
        sc.addImage(id, { tl: { col: (i % 2) * 8, row: 4 + Math.floor(i / 2) * 15 }, ext: { width: 600, height: 280 } }); });
      print(sc, 0, 16); sc.pageSetup.fitToHeight = 1;

      // ---------------- 2. Stock Count Report (SAP check report look)
      const s2 = wb.addWorksheet('Stock Count Report', { properties: { tabColor: { argb: BLUE } } });
      const H2 = ['Material', 'Description', 'UoM', 'On hand ' + dmy(ctx.asOf).slice(0, 6), 'OH last count', 'Counted Qty', 'Difference', '%', 'Result', 'Last count', 'Remark'];
      s2.columns = [{ width: 14 }, { width: 40 }, { width: 7 }, { width: 18 }, { width: 14 }, { width: 13 }, { width: 12 }, { width: 9 }, { width: 13 }, { width: 13 }, { width: 22 }];
      head(wb, s2, img, 'STOCK COUNT REPORT', 'Stock Date: ' + dmy(ctx.asOf) + '   |   Warehouse: ' + (ctx.wh || 'All') + '   |   SLoc: ' + (ctx.sloc || 'All') + '   |   By Material', 11);
      r = 5; const hr = r; headRow(s2, r++, H2, [4, 5, 6, 7, 8]);
      let lastG = null;
      M.forEach(g => { const gn = (g.g1 || '—') + ' · ' + (g.g2 || '—');
        if (gn !== lastG) { lastG = gn; s2.mergeCells(r, 1, r, 11); const c = s2.getCell(r, 1); c.value = gn; c.font = { name: 'Arial', size: 10, bold: true, color: { argb: NAVY } };
          for (let i = 1; i <= 11; i++) s2.getCell(r, i).fill = fill(GROUP); r++; }
        const ohc = num(g.ohc), cnt = num(g.counted), dif = num(g.diff), res = result(cnt, dif);
        const row = bodyRow(s2, r++, [g.material, g.desc, g.uom, num(g.book), ohc, cnt, dif, ohc && dif != null ? dif / ohc : (cnt != null ? 0 : null), res, g.cd ? dmy(g.cd) : '—', ''], { pct: [8] });
        row.getCell(1).alignment = { horizontal: 'left' };
        row.getCell(9).font = { name: 'Arial', size: 10, bold: true, color: { argb: resColor(res) } };
        if (dif) row.getCell(7).font = { name: 'Arial', size: 10, bold: true, color: { argb: dif < 0 ? RED : AMBER } }; });
      if (!M.length) { s2.getCell(r, 1).value = 'No data'; r++; }
      const tB = byU(M, 'book'), tO = byU(M, 'ohc'), tC = byU(M, 'counted'), tD = byU(M, 'diff');
      Object.keys(tB).sort().forEach((u, i) => bodyRow(s2, r++, [i ? '' : 'Grand total', '', u, tB[u], u in tO ? tO[u] : null, u in tC ? tC[u] : null, u in tD ? tD[u] : null, null, '', '', ''], { bold: true, fill: TOTAL }));
      r++; section(s2, r++, '⚠ Needs attention', 11);
      const att = L.filter(l => num(l.diff)).sort((a, b) => Math.abs(num(b.diff)) - Math.abs(num(a.diff)));
      if (!att.length) { const c = s2.getCell(r++, 1); c.value = '✓ Nothing to check: every counted line matches'; c.font = { name: 'Arial', size: 10, bold: true, color: { argb: GREEN } }; }
      else { headRow(s2, r++, ['Material', 'Description', 'UoM', 'Bin', 'OH last count', 'Counted Qty', 'Difference', '%', 'Result', 'Count date', 'Counted by'], [5, 6, 7, 8]);
        att.forEach(l => { const o = num(l.ohc), d = num(l.diff), res = result(num(l.counted), d);
          const row = bodyRow(s2, r++, [l.material, l.desc, l.uom, l.bin, o, num(l.counted), d, o ? d / o : null, res, l.cd ? dmy(l.cd) : '', l.by || ''], { pct: [8] });
          row.getCell(9).font = { name: 'Arial', size: 10, bold: true, color: { argb: resColor(res) } }; }); }
      r += 2; r = sign(s2, r, 11, ctx.user);
      r++; const f2 = s2.getCell(r, 1); f2.value = 'Physical Stock Count › Stock list · ' + ctx.name.replace(/\.xlsx$/, ''); f2.font = { name: 'Arial', size: 8, color: { argb: 'FF777777' } };
      const p2 = s2.getCell(r, 10); p2.value = 'Printed: ' + printed; p2.font = { name: 'Arial', size: 8, bold: true };
      print(s2, hr, 11);

      // ---------------- 3. Data
      const s3 = wb.addWorksheet('Data', { views: [{ state: 'frozen', ySplit: 1 }] });
      s3.addRow(ctx.dataHead); s3.getRow(1).eachCell(c => { c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill(NAVY); });
      ctx.dataRows.forEach(v => { const row = s3.addRow(v.map(x => (x === '' || x == null ? null : x))); row.eachCell(c => { if (typeof c.value === 'number') c.numFmt = NF; }); });
      s3.columns.forEach((c, i) => { let w = String(ctx.dataHead[i] || '').length; ctx.dataRows.slice(0, 300).forEach(v => { w = Math.max(w, String(v[i] == null ? '' : v[i]).length); }); c.width = Math.min(45, w + 2); });
      s3.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ctx.dataHead.length } };
      s3.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' };

      return wb.xlsx.writeBuffer().then(buf => new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    });
  };
})();
