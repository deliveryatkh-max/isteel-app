// Pick-or-type boxes in the ISI font (Kim, 12 Dec 2026): the browser's own <datalist> pop-up uses the system font,
// so every input with list="…" is upgraded here to a tap list built from the same options (the datalist is removed).
(function () {
  'use strict';
  function upgrade(inp) {
    const dl = document.getElementById(inp.getAttribute('list'));
    if (!dl) return;
    const items = Array.from(dl.querySelectorAll('option')).map(o => o.value);
    inp.removeAttribute('list'); dl.remove();
    const box = document.createElement('div');
    box.className = 'tm-hits cb-list'; box.hidden = true;
    inp.insertAdjacentElement('afterend', box);
    const show = () => {
      const q = inp.value.trim().toLowerCase();
      const hits = items.filter(x => !q || x.toLowerCase().indexOf(q) >= 0).slice(0, 30);
      if (!hits.length) { box.hidden = true; return; }
      box.innerHTML = hits.map(x => `<button type="button" class="tm-hit${x === inp.value ? ' on' : ''}"></button>`).join('');
      Array.from(box.children).forEach((b, i) => { b.textContent = hits[i]; });
      box.hidden = false;
    };
    inp.addEventListener('focus', show);
    inp.addEventListener('input', show);
    inp.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 200));
    box.addEventListener('mousedown', e => e.preventDefault());
    box.addEventListener('click', e => {
      const b = e.target.closest('.tm-hit'); if (!b) return;
      inp.value = b.textContent; box.hidden = true;
      inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); inp.blur();
    });
  }
  const scan = () => document.querySelectorAll('input[list]').forEach(upgrade);
  const start = () => { scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
