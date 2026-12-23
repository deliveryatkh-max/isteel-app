// OT Dashboard extras (Kim, 23 Dec 2026, "keep all three options"): alerts on top, hover tips, click for the detail, and the
// "People & risk" and "Analysis" views. Worked out in the browser from the rows the dashboard already holds (admin.js).
(function () {
  'use strict';
  let C = null;   // context of the last render: rows and helpers
  let X = null;   // figures worked out from them
  const WD = [['អាទិត្យ', 'Sun'], ['ច័ន្ទ', 'Mon'], ['អង្គារ', 'Tue'], ['ពុធ', 'Wed'], ['ព្រហ', 'Thu'], ['សុក្រ', 'Fri'], ['សៅរ៍', 'Sat']];
  const dow = ymd => new Date(ymd + 'T00:00:00').getDay();
  const dayNo = ymd => Math.round(Date.parse(ymd + 'T00:00:00Z') / 864e5);
  const sum = a => Math.round(a.reduce((x, r) => x + r.hours, 0) * 100) / 100;
  const group = (list, key) => { const m = new Map(); list.forEach(r => { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return m; };
  const clock = mins => { const h = Math.floor(mins / 60) % 24, m = mins % 60; return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? ' AM' : ' PM'); };
  const secOf = r => r.sec || r.fn || r.dept || '—';

  function work(ctx) {
    C = ctx;
    const { paid, list, minsOf } = ctx;
    // start and end in minutes from 1970, so overnight OT and the next day compare correctly
    const span = r => { const a = minsOf(r.from), b = minsOf(r.to); if (a == null || b == null) return null; const d = dayNo(r.date) * 1440; return [d + a, d + (b <= a ? b + 1440 : b)]; };
    const over = new Set();
    group(list.filter(r => r.status !== 'Rejected' && r.status !== 'Cancelled'), r => String(r.id)).forEach(l => {
      const s = l.map(r => [r, span(r)]).filter(x => x[1]).sort((a, b) => a[1][0] - b[1][0]);
      s.forEach((x, i) => { for (let j = i + 1; j < s.length && s[j][1][0] < x[1][1]; j++) { over.add(x[0]); over.add(s[j][0]); } });
    });
    const people = Array.from(group(paid, r => String(r.id))).map(([id, l]) => {
      let run = 0, best = 0, prev = -9;
      Array.from(new Set(l.map(r => dayNo(r.date)))).sort((a, b) => a - b).forEach(d => { run = d === prev + 1 ? run + 1 : 1; prev = d; best = Math.max(best, run); });
      return { id, l, name: l[0].name, sec: secOf(l[0]), h: sum(l), days: new Set(l.map(r => r.date)).size, streak: best };
    }).sort((a, b) => b.h - a.h);
    people.forEach(p => {
      p.over = p.l.some(r => over.has(r));
      p.long = p.l.some(r => r.hours >= 8);
      p.risk = (p.h > 100 ? 2 : p.h > 40 ? 1 : 0) + (p.streak >= 7 ? 1 : 0) + (p.long ? 1 : 0) + (p.over ? 2 : 0);
    });
    X = { over, people, byId: new Map(people.map(p => [p.id, p])) };
  }

  // ---------- alerts, on every view ----------
  function alerts() {
    const { t, esc } = C, n40 = X.people.filter(p => p.h > 40).length, n7 = X.people.filter(p => p.streak >= 7).length;
    const names = Array.from(new Set(Array.from(X.over, r => r.name)));
    const b = [];
    if (X.over.size) b.push(`<button type="button" data-x="over">${t('OT ជាន់គ្នា', 'Overlapping OT')}: ${esc(names.slice(0, 3).join(', '))}${names.length > 3 ? ' +' + (names.length - 3) : ''}</button>`);
    if (n40) b.push(`<button type="button" data-x="h40">${n40} ${t('នាក់ លើស 40 ម៉ោង', 'people over 40 h')}</button>`);
    if (n7) b.push(`<button type="button" data-x="d7">${n7} ${t('នាក់ OT 7 ថ្ងៃជាប់គ្នា+', 'people 7+ days in a row')}</button>`);
    return b.length ? `<div class="dx-alert"><b>⚠️ ${t('ការព្រមាន', 'Alerts')}</b>${b.join('')}</div>` : `<div class="dx-alert ok">✅ ${t('គ្មាន OT ជាន់គ្នា', 'No overlapping OT')}</div>`;
  }

  // ---------- B · people and risk ----------
  function viewB() {
    const { t, esc, hrs, days, showDay } = C, top = X.people.slice(0, 30);
    let g = `<div class="dx-heat" style="grid-template-columns:140px repeat(${days.length},18px)"><div></div>` + days.map(d => `<div class="dx-hd">${+d.slice(8)}</div>`).join('');
    top.forEach(p => {
      g += `<button type="button" class="dx-n" data-p="${esc(p.id)}">${esc(p.name)}</button>`;
      const byDay = group(p.l, r => r.date);
      days.forEach(d => {
        const l = byDay.get(d);
        if (!l) { g += '<div class="dx-0"></div>'; return; }
        const h = sum(l), o = l.some(r => X.over.has(r));
        g += `<div class="dx-c${o ? ' o' : ''}" style="opacity:${o ? 1 : Math.min(1, .25 + h / 10)}" data-p="${esc(p.id)}" data-d="${d}" data-tip="${esc(p.name + '\n' + showDay(d) + ': ' + hrs(h) + ' h' + (o ? '\n⚠ overlap' : ''))}"></div>`;
      });
    });
    const risk = X.people.slice().sort((a, b) => b.risk - a.risk || b.h - a.h);
    return `<section class="card dx-card"><h2>${t('អ្នកណាធ្វើ OT ថ្ងៃណា (៣០នាក់ដំបូង)', 'Who worked when (top 30)')}</h2><p class="hint">${t('ពណ៌ចាស់ = ម៉ោងច្រើន · ក្រហម = ជាន់គ្នា', 'Darker = more hours · red = overlap')}</p><div class="od-tw">${g}</div></div></section>
      <section class="card dx-card"><h2>${t('បញ្ជីហានិភ័យ', 'Risk list')}</h2><div class="dx-scroll"><table class="od-t dx-sort"><thead><tr><th>${t('ឈ្មោះ', 'Name')}</th><th>${t('ផ្នែក', 'Section')}</th><th class="r">${t('ម៉ោង', 'Hours')}</th><th class="r">${t('ថ្ងៃ', 'Days')}</th><th class="r">${t('ថ្ងៃជាប់គ្នា', 'In a row')}</th><th>${t('ហានិភ័យ', 'Risk')}</th></tr></thead><tbody>
      ${risk.map(p => `<tr data-p="${esc(p.id)}"${p.over ? ' class="dx-ov"' : ''}><td>${esc(p.name)}</td><td>${esc(p.sec)}</td><td class="r">${hrs(p.h)}</td><td class="r">${p.days}</td><td class="r">${p.streak}</td><td data-v="${p.risk}">${p.risk >= 3 ? '🔴 ' + t('ខ្ពស់', 'High') : p.risk >= 1 ? '🟠 ' + t('តាមដាន', 'Watch') : '🟢 OK'}</td></tr>`).join('')}</tbody></table></div></section>`;
  }

  // ---------- C · analysis ----------
  const bars = items => { const max = Math.max(1, ...items.map(x => x[1])); return items.map(x => `<button type="button" class="oa-hb" ${x[2]} data-tip="${C.esc(x[3] || x[0] + ': ' + C.hrs(x[1]))}"><span>${C.esc(x[0])}</span><i style="width:${Math.max(2, Math.round(x[1] / max * 100))}%"></i><em>${C.hrs(x[1])}</em></button>`).join(''); };
  function viewC() {
    const { t, esc, hrs, paid, multOf, minsOf } = C, H = sum(paid);
    if (!H) return `<section class="card dx-card"><p class="hint">${t('មិនមានទិន្នន័យ', 'No data')}</p></section>`;
    const weight = l => Math.round(l.reduce((x, r) => x + r.hours * parseFloat(multOf(r)), 0));
    const top = Math.max(1, Math.ceil(X.people.length * .2)), share = Math.round(X.people.slice(0, top).reduce((x, p) => x + p.h, 0) / H * 100);
    const above = X.people.reduce((x, p) => x + Math.max(0, p.h - 100), 0), fte = Math.round(H / 208 * 10) / 10;
    const bySec = Array.from(group(paid, secOf)).sort((a, b) => sum(b[1]) - sum(a[1]));
    const wd = [1, 2, 3, 4, 5, 6, 0].map(k => { const l = paid.filter(r => dow(r.date) === k), n = new Set(l.map(r => r.date)).size || 1; return [t(WD[k][0], WD[k][1]), Math.round(sum(l) / n), `data-wd="${k}"`, `${t(WD[k][0], WD[k][1])}: ${t('មធ្យម', 'average')} ${hrs(sum(l) / n)} h / ${t('ថ្ងៃ', 'day')}`]; });
    const ends = Array.from(group(paid.filter(r => minsOf(r.to) != null), r => Math.floor(minsOf(r.to) / 60))).sort((a, b) => a[0] - b[0]).map(([h, l]) => [clock(h * 60), l.length, `data-end="${h}"`, `${l.length} ${t('សំណើ', 'requests')}`]);
    const kpi = (lab, val, sub) => `<div class="od-kpi"><span>${lab}</span><b>${val}</b><i class="od-d flat">${sub}</i></div>`;
    return `<div class="od-kpis">${kpi(t('ម៉ោងគិតប្រាក់', 'Paid-hour equivalent'), hrs(weight(paid)), '× 1 / 1.5 / 2')}${kpi(t('២០% ដំបូងធ្វើ', 'Top 20% of people do'), share + '%', top + ' ' + t('នាក់', 'people'))}${kpi(t('ម៉ោងលើស 100/នាក់', 'Hours above 100 per person'), hrs(above), t('អាចចែកគ្នា', 'could be shared'))}${kpi(t('ស្មើបុគ្គលិកពេញម៉ោង', 'Full-time equivalent'), fte, 'OT ÷ 208 h')}</div>
      <section class="card dx-card"><h2>${t('ចំណុចគួរកត់សម្គាល់', 'What stands out')}</h2><ul class="dx-ul">
        <li>${esc(bySec[0][0])}: <b>${Math.round(sum(bySec[0][1]) / H * 100)}%</b> ${t('នៃ OT ទាំងអស់', 'of all OT')}</li>
        <li>${t(`${top} នាក់ដំបូងធ្វើ <b>${share}%</b> នៃម៉ោង`, `The top ${top} people do <b>${share}%</b> of the hours`)}</li>
        <li>${t(`<b>${X.people.filter(p => p.streak >= 7).length}</b> នាក់ ធ្វើ OT 7 ថ្ងៃជាប់គ្នា ឬច្រើនជាង`, `<b>${X.people.filter(p => p.streak >= 7).length}</b> people worked OT 7 or more days in a row`)}</li>
        <li>${t(`OT ស្មើប្រហែលបុគ្គលិកបន្ថែម <b>${Math.round(fte)}</b> នាក់`, `OT equals about <b>${Math.round(fte)}</b> extra full-time people`)}</li></ul></section>
      <div class="dx-grid">
        <section class="card"><h2>${t('មធ្យមម៉ោងតាមថ្ងៃក្នុងសប្តាហ៍', 'Average hours by weekday')}</h2>${bars(wd)}</section>
        <section class="card"><h2>${t('OT ចប់ម៉ោងប៉ុន្មាន (ចំនួនសំណើ)', 'When OT ends (requests)')}</h2>${bars(ends)}</section>
        <section class="card"><h2>${t('ម៉ោងគិតប្រាក់តាមផ្នែក', 'Paid-hour equivalent by section')}</h2>${bars(bySec.map(([s, l]) => [s, weight(l), `data-sec="${esc(s)}"`]).sort((a, b) => b[1] - a[1]))}</section>
        <section class="card"><h2>${t('ម៉ោងក្នុងម្នាក់តាមផ្នែក', 'Hours per person by section')}</h2>${bars(bySec.map(([s, l]) => [s, Math.round(sum(l) / new Set(l.map(r => r.id)).size), `data-sec="${esc(s)}"`]).sort((a, b) => b[1] - a[1]))}</section>
      </div>`;
  }

  // ---------- detail panel, hover tip, click-to-sort ----------
  const close = () => { const d = document.getElementById('dxDr'); if (d) d.remove(); hideTip(); };
  const hideTip = () => { const el = document.getElementById('dxTip'); if (el) el.remove(); };
  function open(title, l) {
    const { t, esc, hrs, showDay, multOf, reject } = C;
    const can = r => reject && r.status !== 'Rejected' && r.status !== 'Cancelled';
    close();
    const d = document.createElement('div'); d.id = 'dxDr';
    const rows = l.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : C.minsOf(a.from) - C.minsOf(b.from));
    d.innerHTML = `<button type="button" class="btn" id="dxX">✕ ${t('បិទ', 'Close')}</button><h2>${esc(title)}</h2><p class="hint">${l.length} ${t('សំណើ', 'requests')} · ${hrs(sum(l))} h · ${new Set(l.map(r => r.id)).size} ${t('នាក់', 'people')}</p>
      <div class="dx-scroll"><table class="od-t dx-sort"><thead><tr><th>${t('ថ្ងៃ', 'Date')}</th><th>${t('ឈ្មោះ', 'Name')}</th><th>${t('ម៉ោង', 'From – To')}</th><th class="r">h</th><th>${t('អត្រា', 'Rate')}</th><th>${t('ស្ថានភាព', 'Status')}</th><th>${t('មូលហេតុ', 'Reason')}</th>${reject ? '<th></th>' : ''}</tr></thead><tbody>
      ${rows.slice(0, 500).map(r => `<tr${X.over.has(r) ? ' class="dx-ov"' : ''}><td data-v="${r.date}">${showDay(r.date)}</td><td>${esc(r.name)}</td><td data-v="${C.minsOf(r.from)}">${esc(r.from)} – ${esc(r.to)}${X.over.has(r) ? ' ⚠️' : ''}</td><td class="r">${hrs(r.hours)}</td><td>${multOf(r)}</td><td>${esc(r.status)}</td><td class="dx-why">${esc(r.reason)}</td>${reject ? `<td>${can(r) ? `<button type="button" class="btn sm dx-rej" data-row="${r.row}">✕ ${t('បដិសេធ', 'Reject')}</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      ${rows.length > 500 ? `<p class="hint">+${rows.length - 500} ${t('ទៀតក្នុង Report', 'more in the Report')}</p>` : ''}`;
    document.body.appendChild(d);
    d.querySelector('#dxX').onclick = close;
    // Reject asks for the reason in the panel, then saves.
    d.querySelectorAll('.dx-rej').forEach(b => b.onclick = () => {
      const r = l.find(x => x.row === +b.dataset.row), old = d.querySelector('.dx-ask');
      if (old) old.remove();
      const box = document.createElement('div'); box.className = 'card dx-ask';
      box.innerHTML = `<b>${t('បដិសេធ', 'Reject')}: ${esc(r.name)} · ${showDay(r.date)} · ${esc(r.from)} – ${esc(r.to)}</b>
        <textarea class="in need" placeholder="${t('មូលហេតុ (ចាំបាច់)', 'Reason (required)')}"></textarea><div class="msg-err"></div>
        <button type="button" class="btn big dx-yes">✕ ${t('បដិសេធសំណើនេះ', 'Reject this one')}</button>`;
      d.insertBefore(box, d.querySelector('.dx-scroll'));
      const why = box.querySelector('textarea'), yes = box.querySelector('.dx-yes');
      why.oninput = () => why.classList.toggle('need', !why.value.trim());
      why.focus();
      yes.onclick = async () => {
        if (why.value.trim().length < 3) { box.querySelector('.msg-err').textContent = t('សូមសរសេរមូលហេតុ។', 'Please type the reason.'); return; }
        yes.disabled = true; yes.textContent = '…';
        try {
          await reject(r, why.value.trim());
          const rows = new Set(l.map(x => x.row));
          open(title, C.list.filter(x => rows.has(x.row)));
        } catch (e) { box.querySelector('.msg-err').textContent = e.message; yes.disabled = false; yes.textContent = t('ព្យាយាមម្តងទៀត', 'Try again'); }
      };
    });
  }
  const person = (id, day) => { const p = X.byId.get(String(id)); if (!p) return; open(`${p.name} · ${p.sec} · ${C.hrs(p.h)} h`, day ? p.l.filter(r => r.date === day) : p.l); };

  document.addEventListener('click', e => {
    if (!C || !e.target.closest('.dx-root, #dxDr')) return;
    const th = e.target.closest('.dx-sort th');
    if (th) {
      const tb = th.closest('table').tBodies[0], i = th.cellIndex, dir = th.dataset.dir = th.dataset.dir === 'a' ? 'd' : 'a';
      const val = tr => { const c = tr.cells[i]; return c.dataset.v != null ? c.dataset.v : c.textContent; };
      Array.from(tb.rows).sort((a, b) => val(a).localeCompare(val(b), undefined, { numeric: true }) * (dir === 'a' ? 1 : -1)).forEach(r => tb.appendChild(r));
      return;
    }
    const at = s => e.target.closest(s);
    let el = at('[data-x]');
    if (el) {
      const k = el.dataset.x, { t, paid } = C;
      if (k === 'over') return open(t('OT ជាន់គ្នា', 'Overlapping OT'), Array.from(X.over));
      if (k === 'h40') return open(t('អ្នកលើស 40 ម៉ោង', 'People over 40 h'), paid.filter(r => (X.byId.get(String(r.id)) || {}).h > 40));
      if (k === 'd7') return open(t('OT 7 ថ្ងៃជាប់គ្នា+', '7+ days in a row'), paid.filter(r => (X.byId.get(String(r.id)) || {}).streak >= 7));
    }
    if ((el = at('[data-p]'))) return person(el.dataset.p, el.dataset.d);
    if ((el = at('[data-day]'))) return open(C.showDay(el.dataset.day), C.paid.filter(r => r.date === el.dataset.day));
    if ((el = at('[data-sec]'))) return open(el.dataset.sec, C.paid.filter(r => secOf(r) === el.dataset.sec));
    if ((el = at('[data-wd]'))) return open(C.t(WD[el.dataset.wd][0], WD[el.dataset.wd][1]), C.paid.filter(r => dow(r.date) === +el.dataset.wd));
    if ((el = at('[data-end]'))) return open(C.t('ចប់ម៉ោង', 'Ending at') + ' ' + clock(el.dataset.end * 60), C.paid.filter(r => C.minsOf(r.to) != null && Math.floor(C.minsOf(r.to) / 60) === +el.dataset.end));
  });
  document.addEventListener('mouseover', e => {
    const el = e.target.closest('[data-tip]');
    hideTip();
    if (!el || !window.matchMedia('(hover: hover)').matches) return;
    const tip = document.createElement('div'); tip.id = 'dxTip'; tip.textContent = el.getAttribute('data-tip'); document.body.appendChild(tip);
    const r = el.getBoundingClientRect();
    tip.style.left = Math.max(6, Math.min(r.left, window.innerWidth - tip.offsetWidth - 6)) + 'px';
    tip.style.top = (r.top - tip.offsetHeight - 6 > 0 ? r.top - tip.offsetHeight - 6 : r.bottom + 6) + 'px';
  });
  window.addEventListener('scroll', hideTip, true);

  window.OTDX = { work, alerts, viewB, viewC, close };
})();
