/**
 * Stock Count rules: pure functions, no Apps Script calls.
 * Used by Code.gs in Apps Script and by apps-script-stock-count/tests/run.js in Node.
 * web/stock-count/sc.js keeps a copy of countedPcs / statusOf / needsPhoto / comparable (same logic).
 */

// Counted pieces = bundles x pieces per bundle (bin master) + loose pieces.
function countedPcs(bundles, pcsPerBundle, pieces) {
  return (Number(bundles) || 0) * (Number(pcsPerBundle) || 1) + (Number(pieces) || 0);
}

// MATCH when the difference is within tolerance, otherwise SHORT (less than book) or OVER (more than book).
function statusOf(diff, tolerance) {
  if (Math.abs(diff) <= (Number(tolerance) || 0)) return 'MATCH';
  return diff < 0 ? 'SHORT' : 'OVER';
}

// A mismatch needs a photo of the bin before it is saved.
function needsPhoto(status) {
  return status === 'SHORT' || status === 'OVER';
}

// Bundle and Pcs are whole numbers, Kg can have decimals; blank = 0; at least one must be filled. Returns '' when valid.
function validateCount(c) {
  const n = v => (v === '' || v == null ? 0 : Number(v));
  const whole = v => isFinite(n(v)) && n(v) >= 0 && Math.floor(n(v)) === n(v);
  if (!whole(c.bundles) || !whole(c.pieces)) return 'Enter Bundle and Pcs as whole numbers (0 or blank is allowed).';
  if (!isFinite(n(c.kg)) || n(c.kg) < 0) return 'Enter Kg as a number.';
  if (c.bundles === '' && c.kg === '' && c.pieces === '') return 'Fill Bundle, Kg or Pcs for every line.';
  return '';
}

// Counted qty in the book unit: Kg when the line is kept in KG, otherwise bundles x pcs per bundle + pcs.
function countedQty(c, uom, pcsPerBundle) {
  const n = v => (v === '' || v == null ? 0 : Number(v)) || 0;
  if (/^(kg|kgs|ton|t)$/i.test(String(uom || '').trim())) return n(c.kg);
  return countedPcs(n(c.bundles), pcsPerBundle, n(c.pieces));
}

// A count can be compared with the book only when the box in the book unit is filled:
// Kg for a KG line, Bundle or Pcs for a line kept in pieces. Otherwise the count is only recorded.
function comparable(c, uom) {
  const has = v => !(v === '' || v == null);
  if (/^(kg|kgs|ton|t)$/i.test(String(uom || '').trim())) return has(c.kg);
  return has(c.bundles) || has(c.pieces);
}


// Counted totals of one line in kg: kg counted + (bundles x pcs per bundle + loose pcs) x kg per piece.
// kgPerPc is 0 when the material is not in the Product Master: then only the kg box counts.
function countedKg(t, pcsPerBundle, kgPerPc) {
  const pcs = (Number(t.bundles) || 0) * (Number(pcsPerBundle) || 1) + (Number(t.pieces) || 0);
  return Math.round(((Number(t.kg) || 0) + pcs * (Number(kgPerPc) || 0)) * 1000) / 1000;
}
// Difference against the book, in the book unit: kg for KG lines, pieces for the rest (kg counted is turned into pieces).
function countDiff(t, uom, pcsPerBundle, kgPerPc, book) {
  if (/^(kg|kgs|ton|t)$/i.test(String(uom || '').trim())) return Math.round((countedKg(t, pcsPerBundle, kgPerPc) - (Number(book) || 0)) * 1000) / 1000;
  const k = Number(kgPerPc) || 0;
  const pcs = (Number(t.bundles) || 0) * (Number(pcsPerBundle) || 1) + (Number(t.pieces) || 0) + (k ? (Number(t.kg) || 0) / k : 0);
  return Math.round((pcs - (Number(book) || 0)) * 1000) / 1000;
}

// Stock out: qty must be more than 0 and no more than what is on hand. Returns '' when valid.
function outOk(out, onHand) {
  if (!(Number(out) > 0) || Math.floor(Number(out)) !== Number(out)) return 'Out Qty must be a whole number above 0.';
  if (Number(out) > Number(onHand)) return 'Out Qty is more than qty on hand.';
  return '';
}

// Accuracy of one bin = share of MATCH among its last `win` counts (null when never counted).
function accuracyPct(statuses, win) {
  const last = (statuses || []).slice(-(Number(win) || 10));
  if (!last.length) return null;
  return Math.round(100 * last.filter(s => s === 'MATCH').length / last.length);
}

// Today's list: active bins, least recently counted first (never counted = empty date = first).
function todayList(bins, n) {
  return bins.filter(b => b.active !== false)
    .slice()
    .sort((a, b) => (a.lastCount || '') < (b.lastCount || '') ? -1 : (a.lastCount || '') > (b.lastCount || '') ? 1 : 0)
    .slice(0, Number(n) || 20);
}

// Stock movement (In / Out / Transfer): qty is a number above 0; Out and Transfer cannot take more than the balance.
// Whole numbers only for lines kept in pieces. Returns '' when valid.
function moveOk(type, qty, balance, uom) {
  const q = Number(qty);
  if (!isFinite(q) || !(q > 0)) return 'Quantity must be above 0.';
  if (!/^(kg|kgs|ton|t)$/i.test(String(uom || '').trim()) && Math.floor(q) !== q) return 'Quantity must be a whole number.';
  if (type !== 'IN' && q > Number(balance)) return 'Quantity is more than the stock in this bin.';
  return '';
}

// DN used once (Kim, 16 Dec 2026, replaces the 14 Dec bin + batch rule): DN / reference + Material + Qty is one unique
// number per movement type. A second Stock IN (or a second Stock OUT) with the same three is refused, unless the first was reversed.
// rows: ledger rows { id, type, material, reference, qty }; reversed: { txnId: 1 }. Returns the earlier row or null.
function dnUsed(rows, reversed, ref, type, material, qty) {
  const n = v => String(v == null ? '' : v).trim().toUpperCase(), r0 = n(ref).replace(/^0+/, ''), t = n(type);
  const q = v => Math.round((Number(String(v == null ? '' : v).replace(/,/g, '')) || 0) * 1000);
  if (!r0 || (t !== 'IN' && t !== 'OUT')) return null;
  return (rows || []).find(r => n(r.type) === t && n(r.reference).replace(/^0+/, '') === r0 && n(r.material).replace(/^0+/, '') === n(material).replace(/^0+/, '')
    && q(r.qty) === q(qty) && !(reversed || {})[r.id]) || null;
}

// New balance after a movement. IN adds; OUT and TRANSFER OUT subtract. Rounded to 3 decimals (kg).
function balanceAfter(type, qty, balance) {
  const b = Number(balance) || 0, q = Number(qty) || 0;
  return Math.round((type === 'IN' || type === 'TRANSFER IN' ? b + q : b - q) * 1000) / 1000;
}

// Transfer needs a destination bin that is not the source bin. Returns '' when valid.
function transferOk(fromBin, toBin) {
  const a = String(fromBin || '').trim().toUpperCase(), b = String(toBin || '').trim().toUpperCase();
  if (!b) return 'Scan or type the destination bin.';
  if (a === b) return 'Destination bin must be different from the source bin.';
  return '';
}
