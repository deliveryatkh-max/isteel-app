/* Picture mode for drivers who cannot read (Kim, 13 Dec 2026). Big pictures, one green button, voice on every step.
 * Voice: a recorded file voice/<lang>/<id>.mp3 plays when it exists (Khmer recordings go there later); otherwise the phone's English voice reads the step.
 * It is a guide layer: the last step opens the real app. Switched on per person by the server (home.js sends them here). */
(function () {
  'use strict';
  var scr = document.getElementById('scr'), ttl = document.getElementById('ttl'), snd = true, audio = null;
  var HOME = '../', TOKEN = 'fr_id_token';
  try { if (!localStorage.getItem(TOKEN)) { location.replace(HOME); return; } } catch (e) { /* storage blocked: stay */ }
  var VOICE_LANG = 'km';   // recordings folder; falls back to English speech when the file is missing
  var FLOWS = {
    fuel: { id: 'fuel', n: 'Fuel refill', kh: 'ចាក់សាំង', app: '../fuel/', steps: [
      { id: 'plate', e: '📷', en: 'Take a photo of the number plate', kh: 'ថតរូបផ្លាកលេខឡាន' },
      { id: 'pump', e: '⛽', en: 'Take a photo of the pump', kh: 'ថតរូបម៉ាស៊ីនបូមសាំង' },
      { id: 'odo', e: '🔢', en: 'Take a photo of the odometer', kh: 'ថតរូបលេខគីឡូម៉ែត្រ' },
      { id: 'sendf', e: '✅', en: 'Send', kh: 'ផ្ញើ', last: 'Open fuel' } ] },
    del: { id: 'del', n: 'Delivery', kh: 'ដឹកជញ្ជូន', app: '../delivery/', steps: [
      { id: 'arrive', e: '🏭', en: 'Go to the warehouse and tap arrived', kh: 'ទៅឃ្លាំង ហើយចុច មកដល់' },
      { id: 'goods', e: '📦', en: 'Take a photo of the loaded goods', kh: 'ថតរូបទំនិញលើឡាន' },
      { id: 'leave', e: '🚚', en: 'Tap leave', kh: 'ចុច ចាកចេញ' },
      { id: 'note', e: '🏁', en: 'At the customer, take a photo of the signed note', kh: 'ដល់អតិថិជន ថតរូបវិក្កយបត្រដែលបានចុះហត្ថលេខា', last: 'Open delivery' } ] },
    ot: { id: 'ot', n: 'Overtime', kh: 'ថែមម៉ោង', app: '../overtime/', steps: [
      { id: 'qr', e: '📲', en: 'Scan the QR at the warehouse', kh: 'ស្កេន QR នៅឃ្លាំង' },
      { id: 'req', e: '✅', en: 'Tap request', kh: 'ចុច ស្នើ', last: 'Open overtime' } ] }
  };
  var UI = { choose: 'Choose what you want to do', done: 'Done, thank you', help: 'Call for help', helpMsg: 'Please call your dispatcher' };

  function stop() { try { if (audio) { audio.pause(); audio = null; } if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
  function say(id, text) {
    return; // voice removed (Kim, 13 Dec)
    if (!snd) return;
    stop();
    var a = new Audio('voice/' + VOICE_LANG + '/' + id + '.mp3');
    var fallback = function () {
      try { if (!window.speechSynthesis) return; var u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = .85; speechSynthesis.speak(u); } catch (e) { /* ignore */ }
    };
    a.onerror = fallback;
    audio = a;
    var p = a.play();
    if (p && p.catch) p.catch(fallback);
  }
  // Only the apps this person may use (saved by the home menu); with no list saved, show all three.
  var MY = (function () { try { return JSON.parse(localStorage.getItem('pic_apps') || 'null'); } catch (e) { return null; } })();
  var OK = function (k) { return !MY || MY.indexOf(k) >= 0; };
  function home() {
    stop(); ttl.textContent = 'STEEL';
    scr.innerHTML = '<div class="tiles">' +
      (OK('fuel') ? '<button class="tile t1" data-f="fuel"><span class="e">⛽</span>Fuel<small>ចាក់សាំង</small></button>' : '') +
      (OK('transport') ? '<button class="tile t2" data-f="del"><span class="e">🚚</span>Delivery<small>ដឹកជញ្ជូន</small></button>' : '') +
      (OK('overtime') ? '<button class="tile t3" data-f="ot"><span class="e">🕒</span>Overtime<small>ថែមម៉ោង</small></button>' : '') +
      '<button class="tile t4" id="help"><span class="e">📞</span>Help<small>ហៅជំនួយ</small></button></div>' +
      '<p class="hint"><a href="../?classic=1" style="color:inherit">Normal menu</a></p>';
    scr.querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { flow(b.dataset.f, 0); }; });
    document.getElementById('help').onclick = function () {
      scr.innerHTML = '<div class="step"><div class="big">📞</div><p class="say">' + UI.helpMsg + '</p><p class="say2">សូមហៅអ្នកគ្រប់គ្រង</p><button class="go" id="b">🏠</button></div>';
      document.getElementById('b').onclick = home; say('help', UI.helpMsg);
    };
    say('choose', UI.choose);
  }
  var COL = ['#e07b00', '#0b4aa2', '#6b3fa0', '#1b7f3b'];   // step 1..4: same colour for the same number everywhere
  var colOf = function (k, n) { return k === n - 1 ? '#1b7f3b' : COL[k % 3]; };   // the last step is always green
  function flow(f, i) {
    var F = FLOWS[f], n = F.steps.length, s = F.steps[i], last = !!s.last, c = colOf(i, n), nc = last ? '#1b7f3b' : colOf(i + 1, n);
    ttl.textContent = F.n;
    var strip = F.steps.map(function (_, k) {
      var done = k < i, now = k === i, kc = colOf(k, n);
      return '<span class="chip' + (now ? ' now' : '') + (done ? ' dn' : '') + '" style="' + (done ? 'background:#1b7f3b;border-color:#1b7f3b;color:#fff' : now ? 'background:' + kc + ';border-color:' + kc + ';color:#fff' : 'border-color:' + kc + ';color:' + kc) + '">' + (done ? '✓' : k + 1) + '</span>';
    }).join('<span class="ln"></span>');
    scr.innerHTML = '<div class="step"><div class="strip">' + strip + '</div>' +
      '<div class="num" style="background:' + c + '">' + (i + 1) + '</div>' +
      '<div class="big">' + s.e + '</div><p class="say" style="color:' + c + '">' + s.en + '</p><p class="say2">' + s.kh + '</p>' +
      '<button class="go push" id="go" style="background:' + nc + ';--pc:' + nc + '">' + (last ? '✅ ' + s.last : '<span class="gn">' + (i + 2) + '</span> 👉') + '</button>' +
      '<div class="row2"><button id="bk" aria-label="Back">' + (i ? '⬅️ ' + i : '🏠') + '</button>' + (last ? '' : '<button id="op" aria-label="Open the app">📂</button>') + '</div></div>';
    document.getElementById('go').onclick = function () { if (last) { stop(); location.href = F.app; } else flow(f, i + 1); };
    document.getElementById('bk').onclick = function () { if (i) flow(f, i - 1); else home(); };
    var op = document.getElementById('op'); if (op) op.onclick = function () { stop(); location.href = F.app; };
    say(s.id, s.en);
  }
  var mu = document.getElementById('mute'); if (mu) mu.style.display = 'none';
  if (0) document.getElementById('mute').onclick = function () { snd = !snd; this.textContent = snd ? '🔊' : '🔇'; if (!snd) stop(); };
  home();
})();
