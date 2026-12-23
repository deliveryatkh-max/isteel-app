/* Count Lab (Kim, 1 Dec 2026): test 3 faster ways to count debar bundles, side by side, without touching the real app.
 *  A  Scan the QR on each bundle tag: one scan = one bundle, double scans are blocked.
 *  B  Bundle numbers: type the first and last number of a stack and tap the missing ones.
 *  C  Photo count: take a photo of the stack ends; the phone finds the bar ends (or tags), you tap to fix.
 * Everything stays in this phone's localStorage ('sc_lab_v1'). Nothing goes to the server, stock or ledger. */
(function () {
  'use strict';
  const T = (km, en) => LANG.t(km, en);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'sc_lab_v1';
  const now = () => Date.now();
  const fresh = () => ({ id: now(), bin: '', note: '', a: { codes: [], t0: 0, t1: 0 }, b: { stacks: [{ from: 1, to: '', miss: [] }], t0: 0, t1: 0 }, c: { photos: [], t0: 0, t1: 0 }, d: { ids: [], photos: 0, from: '', to: '', t0: 0, t1: 0 } });
  let DB = { cur: fresh(), hist: [] };
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && v.cur) DB = v; } catch (e) { /* private mode */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { /* full or private */ } };
  const C = () => DB.cur;
  const touch = m => { const x = C()[m]; if (!x.t0) x.t0 = now(); x.t1 = now(); save(); };
  let tab = 'a';
  try { tab = sessionStorage.getItem('sc_lab_tab') || 'a'; } catch (e) { /* ignore */ }

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.k); toast.k = setTimeout(() => { t.hidden = true; }, 1800); }
  let ac = null;
  function beep(ok) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = ok ? 1250 : 320; g.gain.value = 0.15; o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + (ok ? 0.09 : 0.25));
    } catch (e) { /* no sound */ }
    if (navigator.vibrate) navigator.vibrate(ok ? 40 : [60, 60, 60]);
  }

  // ---------------------------------------------------------------- counts
  const countA = t => t.a.codes.length;
  const stackN = s => { const f = parseInt(s.from, 10), to = parseInt(s.to, 10); if (!(f >= 0) || !(to >= f)) return 0; return to - f + 1 - s.miss.filter(n => n >= f && n <= to).length; };
  const countB = t => t.b.stacks.reduce((a, s) => a + stackN(s), 0);
  const countC = t => t.c.photos.reduce((a, p) => a + (p.n || 0), 0);
  const Dd = t => (t.d = t.d || { ids: [], photos: 0, from: '', to: '', t0: 0, t1: 0 });
  const countD = t => Dd(t).ids.length;
  const secs = x => (x.t0 && x.t1 > x.t0 ? Math.round((x.t1 - x.t0) / 1000) : 0);
  const dur = s => (s ? (s >= 60 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : s + 's') : '–');

  // ---------------------------------------------------------------- page
  function render() {
    stopCam();
    const t = C();
    const tabs = [['a', 'A', T('ស្កេនស្លាក', 'Scan tags'), countA(t)], ['b', 'B', T('លេខបាច់', 'Bundle no.'), countB(t)], ['c', 'C', T('រាប់ពីរូបថត', 'Photo count'), countC(t)], ['d', 'D', T('ស្ទីគ័រកូដ', 'Code stickers'), countD(t)], ['r', '📊', T('លទ្ធផល', 'Results'), DB.hist.length]];
    $('#lab').innerHTML = `
      <div class="testban">🧪 ${T('ទំព័រសាកល្បង៖ មិនរក្សាទុកក្នុងស្តុក ឬ SAP ទេ។ លទ្ធផលនៅលើទូរស័ព្ទនេះប៉ុណ្ណោះ។', 'Test page: nothing is saved to stock or SAP. Results stay on this phone only.')}</div>
      <div class="card">
        <div class="row"><div><label>${T('ទីតាំង', 'Bin')}</label><input type="text" id="lbin" value="${esc(t.bin)}" placeholder="A-01-01" autocapitalize="characters"></div>
        <div><label>${T('ទំនិញ / កំណត់ចំណាំ', 'Material / note')}</label><input type="text" id="lnote" value="${esc(t.note)}" placeholder="DB12"></div></div>
      </div>
      <div class="ltabs">${tabs.map(x => `<button type="button" data-lt="${x[0]}" class="${tab === x[0] ? 'on' : ''}"><b>${x[1]}</b>${esc(x[2])}<br><span class="pill">${x[3]}</span></button>`).join('')}</div>
      <div id="pane"></div>`;
    $('#lbin').onchange = e => { t.bin = e.target.value.trim().toUpperCase(); save(); };
    $('#lnote').onchange = e => { t.note = e.target.value.trim(); save(); };
    document.querySelectorAll('[data-lt]').forEach(b => { b.onclick = () => { tab = b.dataset.lt; try { sessionStorage.setItem('sc_lab_tab', tab); } catch (e) { /* ignore */ } render(); }; });
    ({ a: paneA, b: paneB, c: paneC, d: paneD, r: paneR })[tab]();
  }
  const refreshPills = () => { const t = C(), n = { a: countA(t), b: countB(t), c: countC(t), d: countD(t) }; document.querySelectorAll('[data-lt]').forEach(b => { if (n[b.dataset.lt] != null) b.querySelector('.pill').textContent = n[b.dataset.lt]; }); };

  // ---------------------------------------------------------------- A: scan tags
  let qrLib = null;
  const loadJsQR = () => qrLib || (qrLib = new Promise((res, rej) => { const s = document.createElement('script'); s.src = '../vendor/jsQR.min.js'; s.onload = () => res(window.jsQR); s.onerror = () => { qrLib = null; rej(new Error('jsQR')); }; document.head.appendChild(s); }));
  const hasBD = 'BarcodeDetector' in window;
  let bd = null;
  const cv = document.createElement('canvas');
  // All codes in a picture: BarcodeDetector (Android) finds many at once; jsQR (iPhone) finds one, so a photo is cut in tiles.
  async function readAll(src, tiles) {
    const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
    if (!w || !h) return [];
    if (hasBD) {
      try { bd = bd || new window.BarcodeDetector({ formats: ['qr_code', 'data_matrix', 'code_128'] }); return (await bd.detect(src)).map(r => r.rawValue); } catch (e) { /* fall back */ }
    }
    const jsQR = await loadJsQR(), out = new Set(), ctx = cv.getContext('2d', { willReadFrequently: true });
    const grid = tiles ? [1, 2, 3, 4] : [1];
    grid.forEach(g => {
      const tw = w / g * (g > 1 ? 1.4 : 1), th = h / g * (g > 1 ? 1.4 : 1);
      for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
        const x = Math.max(0, Math.min(w - tw, (w / g) * i - (tw - w / g) / 2)), y = Math.max(0, Math.min(h - th, (h / g) * j - (th - h / g) / 2));
        const k = Math.min(1, 800 / Math.max(tw, th));
        cv.width = Math.round(tw * k); cv.height = Math.round(th * k);
        ctx.drawImage(src, x, y, tw, th, 0, 0, cv.width, cv.height);
        const r = jsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' });
        if (r && r.data) out.add(r.data);
      }
    });
    return Array.from(out);
  }
  function addCodes(list) {
    const t = C(), have = new Set(t.a.codes.map(c => c.c));
    let added = 0, dup = 0;
    list.map(s => String(s).trim()).filter(Boolean).forEach(s => { if (have.has(s)) dup++; else { have.add(s); t.a.codes.push({ c: s, at: now() }); added++; } });
    if (added || dup) touch('a');
    return { added, dup };
  }
  const cam = { stream: null, on: false, k: 0, last: '' };
  function stopCam() { cam.on = false; clearTimeout(cam.k); if (cam.stream) cam.stream.getTracks().forEach(x => x.stop()); cam.stream = null; }
  function paneA() {
    const t = C();
    $('#pane').innerHTML = `<div class="card">
      <div class="big-n" id="aN">${countA(t)}<small>${T('បាច់ (ស្លាកមិនស្ទួន)', 'bundles (unique tags)')} · ⏱ ${dur(secs(t.a))}</small></div>
      <div class="cam" id="cam" hidden><video id="vid" playsinline muted></video><div class="aim"></div></div>
      <div class="btns">
        <button type="button" class="btn big" id="camBtn">📷 ${T('បើកកាមេរ៉ា ស្កេនជាប់ៗ', 'Start camera, keep scanning')}</button>
        <label class="btn ghost" style="margin:0">🖼 ${T('រូបថតស្លាកច្រើន', 'Photo of many tags')}<input type="file" accept="image/*" capture="environment" id="aPhoto" hidden></label>
        <button type="button" class="btn ghost" id="aType">⌨️ ${T('វាយលេខ', 'Type a code')}</button>
      </div>
      <p class="muted">${T('ដាក់ QR នៃស្លាកនីមួយៗក្នុងប្រអប់។ ឮសំឡេង "ប៊ីប" = បានរាប់។ ស្កេនម្តងទៀត = មិនរាប់ពីរដង។', 'Point at each tag QR. A beep = counted. The same tag again is not counted twice.')}</p>
      <div class="codes">${t.a.codes.slice().reverse().map((c, i) => `<div class="c"><i>${t.a.codes.length - i}</i><span>${esc(c.c.length > 90 ? c.c.slice(0, 90) + '…' : c.c)}</span><button type="button" class="x" data-ax="${esc(c.c)}">✕</button></div>`).join('')}</div>
      ${t.a.codes.length ? `<div class="btns"><button type="button" class="btn ghost" id="aClr">🗑 ${T('លុបទាំងអស់', 'Clear all')}</button></div>` : ''}
    </div>`;
    $('#camBtn').onclick = () => (cam.on ? (stopCam(), paneA()) : startCam());
    $('#aPhoto').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      toast(T('កំពុងអាន…', 'Reading…'));
      const img = await loadImg(f), r = addCodes(await readAll(img, true));
      beep(r.added > 0); toast(T(`បានរាប់ ${r.added} · ស្ទួន ${r.dup}`, `Counted ${r.added} · already ${r.dup}`) + (r.added + r.dup ? '' : ' · ' + T('រកមិនឃើញ QR', 'no QR found')));
      paneA(); refreshPills();
    };
    $('#aType').onclick = () => { const s = prompt(T('លេខស្លាក / បាច់', 'Tag / bundle code')); if (s) { const r = addCodes([s]); beep(r.added > 0); if (r.dup) toast(T('រាប់រួចហើយ', 'Already counted')); paneA(); refreshPills(); } };
    document.querySelectorAll('[data-ax]').forEach(b => { b.onclick = () => { t.a.codes = t.a.codes.filter(c => c.c !== b.dataset.ax); save(); paneA(); refreshPills(); }; });
    if ($('#aClr')) $('#aClr').onclick = () => { if (confirm(T('លុបការស្កេនទាំងអស់?', 'Clear all scans?'))) { t.a = { codes: [], t0: 0, t1: 0 }; save(); paneA(); refreshPills(); } };
  }
  async function startCam() {
    try {
      cam.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    } catch (e) { toast(T('បើកកាមេរ៉ាមិនបាន', 'Camera not allowed')); return; }
    cam.on = true; $('#cam').hidden = false; $('#camBtn').textContent = '⏹ ' + T('បិទកាមេរ៉ា', 'Stop camera');
    const v = $('#vid'); v.srcObject = cam.stream; await v.play().catch(() => {});
    const loop = async () => {
      if (!cam.on) return;
      let codes = [];
      try { codes = await readAll(v, false); } catch (e) { /* keep going */ }
      if (codes.length) {
        const r = addCodes(codes), box = $('#cam');
        if (r.added) { beep(true); box.className = 'cam hit'; } else if (r.dup && codes.join() !== cam.last) { beep(false); box.className = 'cam dup'; toast(T('ស្លាកនេះរាប់រួចហើយ', 'This tag is already counted')); }
        cam.last = codes.join();
        setTimeout(() => { if ($('#cam')) $('#cam').className = 'cam'; }, 400);
        if (r.added) { const t = C(); $('#aN').innerHTML = `${countA(t)}<small>${T('បាច់ (ស្លាកមិនស្ទួន)', 'bundles (unique tags)')} · ⏱ ${dur(secs(t.a))}</small>`; refreshPills(); }
      } else cam.last = '';
      cam.k = setTimeout(loop, 250);
    };
    loop();
  }

  // ---------------------------------------------------------------- B: bundle numbers
  function paneB() {
    const t = C();
    $('#pane').innerHTML = `<div class="card">
      <div class="big-n">${countB(t)}<small>${T('បាច់', 'bundles')} · ⏱ ${dur(secs(t.b))}</small></div>
      ${t.b.stacks.map((s, i) => {
        const f = parseInt(s.from, 10), to = parseInt(s.to, 10), ok = f >= 0 && to >= f && to - f < 600;
        return `<div class="stack"><div class="row">
          <b class="shrink">${T('គំនរ', 'Stack')} ${i + 1}</b>
          <div><label>${T('ពីលេខ', 'From no.')}</label><input type="number" inputmode="numeric" data-bf="${i}" value="${esc(s.from)}"></div>
          <div><label>${T('ដល់លេខ', 'To no.')}</label><input type="number" inputmode="numeric" data-bt="${i}" value="${esc(s.to)}"></div>
          ${t.b.stacks.length > 1 ? `<button type="button" class="x shrink" data-bdel="${i}">✕</button>` : ''}</div>
          ${ok ? `<p class="muted">${T('ចុចលេខដែលបាត់ (ក្រហម)', 'Tap the numbers that are missing (red)')} · <b>${stackN(s)}</b> ${T('បាច់', 'bundles')}</p>
          <div class="nums">${Array.from({ length: to - f + 1 }, (_, k) => f + k).map(n => `<button type="button" data-bn="${i}:${n}" class="${s.miss.indexOf(n) >= 0 ? 'miss' : ''}">${n}</button>`).join('')}</div>` : ''}
        </div>`;
      }).join('')}
      <div class="btns"><button type="button" class="btn ghost" id="bAdd">➕ ${T('បន្ថែមគំនរ', 'Add a stack')}</button></div>
      <p class="muted">${T('បាច់នីមួយៗមានលេខសរសេរដៃ។ ចំនួន = លេខចុងក្រោយ − លេខដំបូង + 1 − លេខដែលបាត់។', 'Each bundle has a handwritten number. Count = last − first + 1 − missing.')}</p>
    </div>`;
    document.querySelectorAll('[data-bf]').forEach(el => { el.onchange = () => { t.b.stacks[+el.dataset.bf].from = el.value; touch('b'); setTimeout(() => { paneB(); refreshPills(); }); }; });
    document.querySelectorAll('[data-bt]').forEach(el => { el.onchange = () => { t.b.stacks[+el.dataset.bt].to = el.value; touch('b'); setTimeout(() => { paneB(); refreshPills(); }); }; });
    document.querySelectorAll('[data-bdel]').forEach(el => { el.onclick = () => { t.b.stacks.splice(+el.dataset.bdel, 1); save(); paneB(); refreshPills(); }; });
    document.querySelectorAll('[data-bn]').forEach(el => {
      el.onclick = () => {
        const [i, n] = el.dataset.bn.split(':').map(Number), m = t.b.stacks[i].miss, at = m.indexOf(n);
        if (at >= 0) m.splice(at, 1); else m.push(n);
        el.classList.toggle('miss'); touch('b');
        const p = el.closest('.stack').querySelector('.muted b'); if (p) p.textContent = stackN(t.b.stacks[i]);
        $('#pane .big-n').innerHTML = `${countB(t)}<small>${T('បាច់', 'bundles')} · ⏱ ${dur(secs(t.b))}</small>`; refreshPills();
      };
    });
    $('#bAdd').onclick = () => { const last = t.b.stacks[t.b.stacks.length - 1], to = parseInt(last && last.to, 10); t.b.stacks.push({ from: to >= 0 ? to + 1 : 1, to: '', miss: [] }); save(); paneB(); };
  }

  // ---------------------------------------------------------------- C: photo count
  // On the phone, no AI service: bright bar ends (or white tags) on darker gaps -> local threshold -> distance map ->
  // one peak per round end. The person taps a missed one to add it, or a wrong mark to remove it.
  // Modes (tested on Kim's 5 stack photos): 'tag' = white bundle tags (one per bundle), 'paint' = painted bundle ends of the
  // colour the person taps, 'bar' = each round bar end (only for close-up photos: a whole stack has thousands).
  const P = { img: null, marks: [], r: 0, auto: true, sens: 25, what: 'tag', W: 0, H: 0, gray: null, rgb: null, pick: null, close: 0 };
  function loadImg(f) { return new Promise((res, rej) => { const u = URL.createObjectURL(f), i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; }); }
  function prep(img) {
    const k = Math.min(1, 1100 / Math.max(img.naturalWidth, img.naturalHeight));
    P.W = Math.round(img.naturalWidth * k); P.H = Math.round(img.naturalHeight * k);
    const c = document.createElement('canvas'); c.width = P.W; c.height = P.H;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, P.W, P.H);
    const d = x.getImageData(0, 0, P.W, P.H).data, g = new Float32Array(P.W * P.H);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    P.gray = g; P.rgb = d;
  }
  const hsv = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn; let h = 0;
    if (c) h = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
    return [h * 60, mx ? c / mx : 0, mx / 255]; };
  // Tags / paint: colour mask -> close small gaps (dilate + erode) -> blobs -> a blob about twice the usual size counts 2.
  function blobs() {
    const W = P.W, H = P.H, n = W * H, d = P.rgb, m = new Uint8Array(n);
    let ok;
    if (P.what === 'tag') { const vmin = (215 - P.sens * 2) / 255; ok = (h, s, v) => v > vmin && s < 0.22; }
    else { if (!P.pick) { P.marks = []; return; } const [ph, ps] = P.pick, tol = 6 + P.sens * 0.8;
      ok = (h, s, v) => v > 0.18 && s > Math.max(0.18, ps * 0.45) && Math.min(Math.abs(h - ph), 360 - Math.abs(h - ph)) < tol; }
    for (let i = 0, j = 0; i < n; i++, j += 4) { const x = hsv(d[j], d[j + 1], d[j + 2]); if (ok(x[0], x[1], x[2])) m[i] = 1; }
    const cr = P.auto ? (P.what === 'tag' ? 1 : Math.max(2, Math.round(W / 220))) : P.r;
    P.close = cr; if (P.auto) P.r = cr;
    const box = (src, r, all) => { const I = new Int32Array((W + 1) * (H + 1)), out = new Uint8Array(n);
      for (let y = 0; y < H; y++) { let s2 = 0; for (let x = 0; x < W; x++) { s2 += src[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s2; } }
      for (let y = 0; y < H; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
        for (let x = 0; x < W; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), t = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
          out[y * W + x] = all ? (t === (y1 - y0) * (x1 - x0) ? 1 : 0) : (t > 0 ? 1 : 0); } }
      return out; };
    const mk = cr > 0 ? box(box(m, cr, false), cr, true) : m;
    const lab = new Int32Array(n), st = new Int32Array(n), comps = [];
    for (let i = 0; i < n; i++) {
      if (!mk[i] || lab[i]) continue;
      let sp = 0, a = 0, sx = 0, sy = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; st[sp++] = i; lab[i] = comps.length + 1;
      while (sp) { const k = st[--sp], x = k % W, y = (k / W) | 0; a++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && mk[k - 1] && !lab[k - 1]) { lab[k - 1] = lab[i]; st[sp++] = k - 1; } if (x < W - 1 && mk[k + 1] && !lab[k + 1]) { lab[k + 1] = lab[i]; st[sp++] = k + 1; }
        if (y > 0 && mk[k - W] && !lab[k - W]) { lab[k - W] = lab[i]; st[sp++] = k - W; } if (y < H - 1 && mk[k + W] && !lab[k + W]) { lab[k + W] = lab[i]; st[sp++] = k + W; } }
      comps.push({ a, cx: sx / a, cy: sy / a, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
    const minA = Math.max(12, n * 0.00004);
    let cs = comps.filter(c => c.a >= minA && c.w < W * 0.25 && c.h < H * 0.25);
    const med = cs.length ? cs.map(c => c.a).sort((a, b) => a - b)[Math.floor(cs.length * 0.6)] : 0;
    cs = cs.filter(c => c.a >= med * 0.3);
    P.marks = [];
    cs.forEach(c => { const k = Math.max(1, Math.min(6, Math.round(c.a / med))); for (let q = 0; q < k; q++) P.marks.push([c.cx + (q - (k - 1) / 2) * Math.sqrt(med), c.cy]); });
    P.dot = Math.max(5, Math.sqrt(med) / 2);
  }
  const inRoi = m => !P.roi || (m[0] >= P.roi[0] && m[0] <= P.roi[2] && m[1] >= P.roi[1] && m[1] <= P.roi[3]);
  function detect() { detect0(); P.marks = P.marks.filter(inRoi); }
  function detect0() {
    if (P.what !== 'bar') return blobs();
    P.dot = 0;
    const W = P.W, H = P.H, g = P.gray, n = W * H;
    const r0 = P.auto || !P.r ? Math.max(4, Math.round(Math.min(W, H) / 60)) : P.r;
    // local mean (integral image) over a box ~3x the end size
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { s += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; } }
    const run = r => {
      const h = Math.max(6, Math.round(r * 3)), m = new Uint8Array(n);
      for (let y = 0; y < H; y++) {
        const y0 = Math.max(0, y - h), y1 = Math.min(H, y + h + 1);
        for (let x = 0; x < W; x++) {
          const x0 = Math.max(0, x - h), x1 = Math.min(W, x + h + 1);
          const mean = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((y1 - y0) * (x1 - x0));
          m[y * W + x] = g[y * W + x] > mean + P.sens ? 1 : 0;
        }
      }
      // chamfer distance (3-4) to the nearest dark pixel
      const D = new Float32Array(n), BIG = 1e6;
      for (let i = 0; i < n; i++) D[i] = m[i] ? BIG : 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!D[i]) continue; let v = D[i];
        if (x > 0) v = Math.min(v, D[i - 1] + 3); if (y > 0) { v = Math.min(v, D[i - W] + 3); if (x > 0) v = Math.min(v, D[i - W - 1] + 4); if (x < W - 1) v = Math.min(v, D[i - W + 1] + 4); } D[i] = v; }
      for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (!D[i]) continue; let v = D[i];
        if (x < W - 1) v = Math.min(v, D[i + 1] + 3); if (y < H - 1) { v = Math.min(v, D[i + W] + 3); if (x < W - 1) v = Math.min(v, D[i + W + 1] + 4); if (x > 0) v = Math.min(v, D[i + W - 1] + 4); } D[i] = v; }
      const pk = [];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x, v = D[i] / 3; if (v < 2) continue;
        if (D[i] >= D[i - 1] && D[i] >= D[i + 1] && D[i] >= D[i - W] && D[i] >= D[i + W] && D[i] >= D[i - W - 1] && D[i] >= D[i + W + 1]) pk.push([x, y, v]);
      }
      return pk;
    };
    let pk = run(r0), r = r0;
    if (P.auto && pk.length) {   // size = typical peak radius of the bigger blobs
      const vs = pk.map(p => p[2]).sort((a, b) => a - b); r = Math.max(3, Math.round(vs[Math.floor(vs.length * 0.85)]));
      pk = run(r); P.r = r;
    }
    pk = pk.filter(p => p[2] >= r * 0.45).sort((a, b) => b[2] - a[2]);
    const keep = [], md = (r * 1.5) * (r * 1.5);
    pk.forEach(p => { if (!keep.some(q => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 < md)) keep.push(p); });
    P.marks = keep.map(p => [p[0], p[1]]);
  }
  function draw() {
    const c = $('#pc'); if (!c || !P.img) return;
    c.width = P.W; c.height = P.H;
    const x = c.getContext('2d'); x.drawImage(P.img, 0, 0, P.W, P.H);
    const rr = P.dot || Math.max(3, P.r * 0.8);
    x.lineWidth = Math.max(2, P.W / 400);
    if (P.roi) { x.save(); x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.rect(0, 0, P.W, P.H); x.rect(P.roi[0], P.roi[1], P.roi[2] - P.roi[0], P.roi[3] - P.roi[1]); x.fill('evenodd');
      x.strokeStyle = '#61cbf4'; x.lineWidth = Math.max(2, P.W / 300); x.strokeRect(P.roi[0], P.roi[1], P.roi[2] - P.roi[0], P.roi[3] - P.roi[1]); x.restore(); }
    P.marks.forEach(m => { x.beginPath(); x.arc(m[0], m[1], rr, 0, Math.PI * 2); x.strokeStyle = '#22c55e'; x.stroke(); x.fillStyle = 'rgba(34,197,94,.35)'; x.fill(); });
    $('#cN').innerHTML = `${P.marks.length}<small>${T('ក្នុងរូបនេះ', 'in this photo')}</small>`;
  }
  function paneC() {
    const t = C();
    const pcs = parseInt(t.c.pcs, 10) || 0;
    $('#pane').innerHTML = `<div class="card">
      <div class="big-n">${countC(t)}<small>${T('សរុប', 'total')} ${t.c.photos.length} ${T('រូប', 'photos')} · ⏱ ${dur(secs(t.c))}${pcs ? ` · ≈ ${Math.round(countC(t) / pcs * 10) / 10} ${T('បាច់', 'bundles')}` : ''}</small></div>
      <div class="btns"><label class="btn big" style="margin:0">📷 ${T('ថតចុងដែកនៃគំនរ', 'Photo of the stack ends')}<input type="file" accept="image/*" capture="environment" id="cPhoto" hidden></label></div>
      <div class="row" style="margin-top:8px"><div><label>${T('រាប់អ្វី', 'Count what')}</label>
        <select id="cWhat" class="btn ghost" style="width:100%">${[['tag', T('ស្លាកបាច់ (ពណ៌ស)', 'Bundle tags (white)')], ['paint', T('ពណ៌លាបចុងបាច់', 'Painted bundle ends')], ['bar', T('ចុងដែកនីមួយៗ (ថតជិត)', 'Each bar end (close-up)')]].map(o => `<option value="${o[0]}"${P.what === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select></div>
        <div><label>${T('ដែក/បាច់ (ស្រេចចិត្ត)', 'Bars per bundle (optional)')}</label><input type="number" inputmode="numeric" id="cPcs" value="${esc(t.c.pcs || '')}"></div></div>
      <div id="cWork" ${P.img ? '' : 'hidden'}>
        <div class="big-n" id="cN"></div>
        <div class="photo"><canvas id="pc"></canvas></div>
        <div class="ctl"><span>${T('ទំហំ', 'Size')}</span><input type="range" id="cR" min="${P.what === 'bar' ? 3 : 0}" max="${P.what === 'bar' ? 60 : 12}" value="${P.r || 0}"><button type="button" class="btn ghost" id="cAuto" style="min-height:36px">${T('ស្វ័យប្រវត្តិ', 'Auto')}</button></div>
        <div class="ctl"><span>${T('ភាពរសើប', 'Sensitivity')}</span><input type="range" id="cS" min="2" max="40" value="${42 - P.sens}"><span></span></div>
        ${P.what === 'paint' && !P.pick ? `<p class="testban">👆 ${T('ចុចលើចុងបាច់ដែលមានពណ៌លាប ១ ដង ដើម្បីជ្រើសពណ៌', 'Tap one painted bundle end to pick the colour')}</p>` : ''}
        <p class="muted">${T('ចុចលើកន្លែងដែលខកខាន ដើម្បីបន្ថែម។ ចុចលើរង្វង់ខុស ដើម្បីលុប។', 'Tap a missed one to add it. Tap a wrong circle to remove it.')}</p>
        <div class="btns"><button type="button" class="btn ghost" id="cRoi">${P.drawing ? '👆 ' + T('អូសលើគំនរ…', 'Drag over the stack…') : '▭ ' + T('កំណត់តំបន់គំនរ', 'Mark the stack area')}</button>${P.roi ? `<button type="button" class="btn ghost" id="cRoiX">✕ ${T('តំបន់ទាំងមូល', 'Whole photo')}</button>` : ''}</div>
        <div class="btns"><button type="button" class="btn ok" id="cKeep">✅ ${T('រក្សាទុករូបនេះ', 'Keep this photo')}</button><button type="button" class="btn ghost" id="cDrop">✕ ${T('បោះបង់', 'Discard')}</button></div>
      </div>
      <div class="codes">${t.c.photos.map((p, i) => `<div class="c"><i>${i + 1}</i><span>📷 ${p.n} · ${T('ស្វ័យប្រវត្តិ', 'auto')} ${p.auto} · ${T('កែ', 'fixed')} ${p.n - p.auto >= 0 ? '+' : ''}${p.n - p.auto}</span><button type="button" class="x" data-cx="${i}">✕</button></div>`).join('')}</div>
      <p class="muted">${T('ថតត្រង់ៗពីមុខ មានពន្លឺល្អ ឲ្យគំនរពេញរូប។ ការរាប់ធ្វើលើទូរស័ព្ទ មិនផ្ញើទៅណាទេ។', 'Shoot straight on, good light, stack filling the photo. Counting runs on the phone; the photo is not sent anywhere.')}</p>
    </div>`;
    $('#cWhat').onchange = e => { P.what = e.target.value; P.sens = P.what === 'bar' ? 12 : 25; P.pick = null; P.auto = true; if (P.img) { detect(); paneC(); } };
    $('#cPcs').onchange = e => { t.c.pcs = e.target.value; save(); setTimeout(paneC); };
    $('#cPhoto').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      toast(T('កំពុងរាប់…', 'Counting…'));
      P.img = await loadImg(f); P.auto = true; P.r = 0; P.pick = null; P.roi = null; P.drawing = false; P.t0 = now();
      if (!t.c.t0) t.c.t0 = now();
      setTimeout(() => { prep(P.img); detect(); paneC(); draw(); }, 30);
    };
    if (!P.img) return;
    draw();
    $('#cR').oninput = e => { P.auto = false; P.r = +e.target.value; detect(); draw(); };
    $('#cS').oninput = e => { P.sens = 42 - +e.target.value; detect(); draw(); };
    $('#cAuto').onclick = () => { P.auto = true; P.sens = P.what === 'bar' ? 12 : 25; detect(); draw(); $('#cR').value = P.r; $('#cS').value = 42 - P.sens; };
    P.autoN = P.marks.length;
    $('#cRoi').onclick = () => { P.drawing = !P.drawing; paneC(); };
    if ($('#cRoiX')) $('#cRoiX').onclick = () => { P.roi = null; detect(); paneC(); };
    const pt = e => { const b = $('#pc').getBoundingClientRect(); return [(e.clientX - b.left) * P.W / b.width, (e.clientY - b.top) * P.H / b.height]; };
    let dragA = null;
    $('#pc').onpointerdown = e => { if (!P.drawing) return; e.preventDefault(); dragA = pt(e); $('#pc').setPointerCapture(e.pointerId); };
    $('#pc').onpointermove = e => { if (!dragA) return; const b = pt(e); P.roi = [Math.min(dragA[0], b[0]), Math.min(dragA[1], b[1]), Math.max(dragA[0], b[0]), Math.max(dragA[1], b[1])]; draw(); };
    $('#pc').onpointerup = e => { if (!dragA) return; dragA = null; P.drawing = false; if (P.roi && (P.roi[2] - P.roi[0] < 20 || P.roi[3] - P.roi[1] < 20)) P.roi = null; detect(); P.autoN = P.marks.length; paneC(); P.skipClick = true; };
    $('#pc').style.touchAction = P.drawing ? 'none' : 'manipulation';
    $('#pc').onclick = e => {
      if (P.drawing || P.skipClick) { P.skipClick = false; return; }
      const c = e.currentTarget, b = c.getBoundingClientRect(), x = (e.clientX - b.left) * P.W / b.width, y = (e.clientY - b.top) * P.H / b.height;
      if (P.what === 'paint' && !P.pick) {   // first tap = the paint colour to count
        const i = (Math.round(y) * P.W + Math.round(x)) * 4, d = P.rgb; P.pick = hsv(d[i], d[i + 1], d[i + 2]);
        if (P.pick[1] < 0.18) { P.pick = null; toast(T('ចុចលើពណ៌លាប (ខៀវ ផ្កាឈូក…)', 'Tap on the paint colour (blue, pink…)')); return; }
        detect(); paneC(); P.autoN = P.marks.length; return;
      }
      const rr = Math.max(6, (P.dot || P.r) * 1.1), hit = P.marks.findIndex(m => (m[0] - x) ** 2 + (m[1] - y) ** 2 < rr * rr);
      if (hit >= 0) P.marks.splice(hit, 1); else P.marks.push([x, y]);
      draw();
    };
    $('#cKeep').onclick = () => { t.c.photos.push({ n: P.marks.length, auto: P.autoN || 0, at: now() }); P.img = null; touch('c'); paneC(); refreshPills(); };
    $('#cDrop').onclick = () => { P.img = null; paneC(); };
    document.querySelectorAll('[data-cx]').forEach(b => { b.onclick = () => { t.c.photos.splice(+b.dataset.cx, 1); save(); paneC(); refreshPills(); }; });
  }

  // ---------------------------------------------------------------- D: printed code stickers
  // One numbered ArUco sticker per bundle (stickers.html prints them). Every sticker seen in any photo of the bin counts once,
  // so two photos of the same stack never double count, and numbers in the range that were not seen are listed.
  let arP = null, arDet = null;
  const loadAr = () => arP || (arP = ['../vendor/aruco/cv.js', '../vendor/aruco/aruco.js'].reduce((p, src) => p.then(() => new Promise((res, rej) => {
    const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => { arP = null; rej(new Error(src)); }; document.head.appendChild(el); })), Promise.resolve()));
  const DV = { img: null, found: [], W: 0, H: 0 };
  function readStickers(img) {
    arDet = arDet || new window.AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 4 });
    const out = new Map(), w0 = img.naturalWidth, h0 = img.naturalHeight;
    [3200, 1600, 900].forEach(mx => {     // big and small stickers both get found at one of these sizes
      const k = Math.min(1, mx / Math.max(w0, h0)), W = Math.round(w0 * k), H = Math.round(h0 * k);
      if (mx < 3200 && k === 1) return;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H);
      arDet.detect(x.getImageData(0, 0, W, H)).forEach(m => {
        if (m.id < 1 || out.has(m.id)) return;
        out.set(m.id, m.corners.map(p => [p.x / k, p.y / k]));
      });
    });
    return Array.from(out, ([id, cs]) => ({ id, cs }));
  }
  function drawD() {
    const c = $('#dc'); if (!c || !DV.img) return;
    const k = Math.min(1, 1100 / Math.max(DV.img.naturalWidth, DV.img.naturalHeight));
    c.width = Math.round(DV.img.naturalWidth * k); c.height = Math.round(DV.img.naturalHeight * k);
    const x = c.getContext('2d'); x.drawImage(DV.img, 0, 0, c.width, c.height);
    x.lineWidth = Math.max(3, c.width / 250); x.font = `bold ${Math.max(16, c.width / 40)}px sans-serif`; x.textAlign = 'center';
    DV.found.forEach(m => {
      x.beginPath(); m.cs.forEach((p, i) => (i ? x.lineTo(p[0] * k, p[1] * k) : x.moveTo(p[0] * k, p[1] * k))); x.closePath();
      x.strokeStyle = '#22c55e'; x.stroke(); x.fillStyle = 'rgba(34,197,94,.3)'; x.fill();
      const cx = m.cs.reduce((a, p) => a + p[0], 0) / 4 * k, cy = m.cs.reduce((a, p) => a + p[1], 0) / 4 * k;
      x.fillStyle = '#000'; x.fillText(m.id, cx + 2, cy + 8); x.fillStyle = '#fde047'; x.fillText(m.id, cx, cy + 6);
    });
  }
  function paneD() {
    const t = C(), d = Dd(t), ids = d.ids.slice().sort((a, b) => a - b);
    const f = parseInt(d.from, 10) || (ids[0] || 0), to = parseInt(d.to, 10) || (ids[ids.length - 1] || 0);
    const have = new Set(ids), miss = [];
    if (f && to >= f && to - f < 600) for (let n = f; n <= to; n++) if (!have.has(n)) miss.push(n);
    $('#pane').innerHTML = `<div class="card">
      <div class="big-n">${ids.length}<small>${T('បាច់ (ស្ទីគ័រមិនស្ទួន)', 'bundles (unique stickers)')} · ${d.photos} ${T('រូប', 'photos')} · ⏱ ${dur(secs(d))}</small></div>
      <div class="btns"><label class="btn big" style="margin:0">📷 ${T('ថតរូបគំនរ (ថតបានច្រើនរូប)', 'Photo of the stack (more photos OK)')}<input type="file" accept="image/*" capture="environment" id="dPhoto" hidden></label></div>
      <div class="row" style="margin-top:8px">
        <div><label>${T('លេខរំពឹង ពី', 'Expected from')}</label><input type="number" inputmode="numeric" id="dFrom" value="${esc(d.from)}" placeholder="${f || 1}"></div>
        <div><label>${T('ដល់', 'to')}</label><input type="number" inputmode="numeric" id="dTo" value="${esc(d.to)}" placeholder="${to || ''}"></div></div>
      ${f && to ? `<p class="${miss.length ? 'bad' : 'muted'}" style="font-weight:700">${miss.length ? '⚠️ ' + T('រកមិនឃើញ', 'Not seen') + ` (${miss.length}): ` + miss.slice(0, 80).join(', ') + (miss.length > 80 ? '…' : '') : '✅ ' + T('ឃើញគ្រប់លេខ', 'All numbers seen') + ` ${f}–${to}`}</p>` : ''}
      <div class="photo" ${DV.img ? '' : 'hidden'}><canvas id="dc"></canvas></div>
      ${ids.length ? `<p class="muted">${T('លេខដែលបានឃើញ (ចុចដើម្បីលុបបើខុស)', 'Numbers seen (tap to remove a wrong one)')}</p><div class="nums">${ids.map(n => `<button type="button" data-dx="${n}">${n}</button>`).join('')}</div>
        <div class="btns"><button type="button" class="btn ghost" id="dClr">🗑 ${T('ចាប់ផ្តើមម្តងទៀត', 'Start over')}</button></div>` : ''}
      <div class="btns"><a class="btn ghost" href="stickers.html">🖨 ${T('បោះពុម្ពស្ទីគ័រ', 'Print stickers')}</a> <a class="btn ghost" href="labels.html">🏷 ${T('ស្ទីគ័រ Bin / Batch', 'Bin & Batch labels')}</a></div>
      <p class="muted">${T('បិទស្ទីគ័រលេខ ១ ក្នុង ១ បាច់ (ទំហំ ៨ ស.ម)។ ថតត្រង់ៗ ពីចម្ងាយ ៣–៥ ម៉ែត្រ ពន្លឺល្អ។ ថតម្តងទៀតពីមុំផ្សេង ក៏មិនរាប់ស្ទួនដែរ។', 'One numbered sticker per bundle (8 cm). Shoot straight on from 3–5 m in good light. Another photo from a different angle never double counts.')}</p>
    </div>`;
    drawD();
    $('#dFrom').onchange = e => { d.from = e.target.value; save(); setTimeout(paneD); };
    $('#dTo').onchange = e => { d.to = e.target.value; save(); setTimeout(paneD); };
    $('#dPhoto').onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      toast(T('កំពុងអានស្ទីគ័រ…', 'Reading stickers…'));
      try { await loadAr(); } catch (err) { toast(T('ផ្ទុកកម្មវិធីអានមិនបាន', 'Reader did not load')); return; }
      const img = await loadImg(file);
      setTimeout(() => {
        const found = readStickers(img), before = new Set(d.ids);
        const added = found.filter(m => !before.has(m.id)).length;
        found.forEach(m => before.add(m.id)); d.ids = Array.from(before); d.photos++;
        DV.img = img; DV.found = found; touch('d');
        beep(found.length > 0);
        toast(T(`ឃើញ ${found.length} · ថ្មី ${added}`, `Seen ${found.length} · new ${added}`));
        paneD(); refreshPills();
      }, 30);
    };
    document.querySelectorAll('[data-dx]').forEach(b => { b.onclick = () => { d.ids = d.ids.filter(n => n !== +b.dataset.dx); save(); paneD(); refreshPills(); }; });
    if ($('#dClr')) $('#dClr').onclick = () => { if (confirm(T('លុបការអានទាំងអស់?', 'Clear all readings?'))) { t.d = { ids: [], photos: 0, from: d.from, to: d.to, t0: 0, t1: 0 }; DV.img = null; save(); paneD(); refreshPills(); } };
  }

  // ---------------------------------------------------------------- results
  function paneR() {
    const t = C(), rows = [t].concat(DB.hist.slice().reverse());
    const cell = (n, s) => `<td class="n">${n || '–'}<br><small class="muted">⏱ ${dur(s)}</small></td>`;
    $('#pane').innerHTML = `<div class="card">
      <p class="muted">${T('ប្រៀបធៀបចំនួន និងពេលវេលា។ ពេល = ពីសកម្មភាពដំបូងដល់ចុងក្រោយ។', 'Compare counts and time. Time = first to last action.')}</p>
      <div style="overflow:auto"><table class="res"><thead><tr><th>${T('ទីតាំង', 'Bin')}</th><th class="n">A ${T('ស្កេន', 'Scan')}</th><th class="n">B ${T('លេខ', 'No.')}</th><th class="n">C ${T('រូប', 'Photo')}</th><th class="n">D ${T('ស្ទីគ័រ', 'Sticker')}</th><th class="n">${T('ពិត', 'Actual')}</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr><td><b>${esc(x.bin || '–')}</b><br><small class="muted">${esc(x.note || '')}${i === 0 ? ' · ' + T('កំពុងរាប់', 'current') : ''}</small></td>
        ${cell(countA(x), secs(x.a))}${cell(countB(x), secs(x.b))}${cell(countC(x), secs(x.c))}${cell(countD(x), secs(Dd(x)))}
        <td class="n">${i === 0 ? `<input type="number" id="rAct" value="${esc(x.actual || '')}" style="width:70px;min-height:40px;font-size:16px">` : esc(x.actual || '–')}</td></tr>`).join('')}</tbody></table></div>
      <div class="btns">
        <button type="button" class="btn ok" id="rNew">💾 ${T('រក្សាទុក ហើយចាប់ផ្តើមទីតាំងថ្មី', 'Save and start next bin')}</button>
        <button type="button" class="btn ghost" id="rCopy">📋 ${T('ចម្លងជាតារាង', 'Copy as table')}</button>
      </div>
      <p class="muted">${T('"ពិត" = ចំនួនដែលរាប់ដោយដៃ (ស្រេចចិត្ត) ដើម្បីដឹងថាវិធីណាត្រឹមត្រូវជាង។', '"Actual" = the hand count (optional), to see which way is most accurate.')}</p>
    </div>`;
    $('#rAct').onchange = e => { t.actual = e.target.value; save(); };
    $('#rNew').onclick = () => {
      if (!countA(t) && !countB(t) && !countC(t) && !countD(t)) { toast(T('មិនទាន់មានការរាប់', 'Nothing counted yet')); return; }
      DB.hist.push(t); DB.cur = fresh(); DB.cur.note = t.note; save(); tab = 'a'; render(); toast(T('បានរក្សាទុក', 'Saved'));
    };
    $('#rCopy').onclick = () => {
      const head = ['Bin', 'Note', 'A scan', 'A sec', 'B numbers', 'B sec', 'C photo', 'C sec', 'D stickers', 'D sec', 'Actual', 'Date'];
      const txt = [head].concat(rows.map(x => [x.bin, x.note, countA(x), secs(x.a), countB(x), secs(x.b), countC(x), secs(x.c), countD(x), secs(Dd(x)), x.actual || '', new Date(x.id).toISOString().slice(0, 16).replace('T', ' ')])).map(r => r.join('\t')).join('\n');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast(T('បានចម្លង បិទភ្ជាប់ក្នុង Excel', 'Copied, paste in Excel')), () => toast(T('ចម្លងមិនបាន', 'Copy failed')));
    };
  }

  LANG.button($('#langBtn'));
  LANG.onChange(() => { document.querySelectorAll('[data-km]').forEach(el => { el.textContent = T(el.dataset.km, el.dataset.en); }); render(); });
  document.querySelectorAll('[data-km]').forEach(el => { el.textContent = T(el.dataset.km, el.dataset.en); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && cam.on) { stopCam(); if (tab === 'a') paneA(); } });
  render();
})();
