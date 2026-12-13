/* Per-person cache guard (Kim, 13 Dec 2026): saved Overtime data (My info, team, month check...) belongs to the person who was signed in.
 * When another person signs in on the same phone, drop the old person's saved data before any screen reads it. */
(function () {
  try {
    var who = '';
    try { var t = localStorage.getItem('fr_id_token') || ''; who = String((JSON.parse(decodeURIComponent(escape(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))) || {}).email || '').toLowerCase(); } catch (e) { who = ''; }
    if (!who) return;
    var KEY = 'ot_cache_owner', owner = localStorage.getItem(KEY);
    if (owner && owner !== who) {
      var del = [];
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^ot_/.test(k) && k !== 'ot_dept' && k !== 'ot_cfg' && k !== KEY) del.push(k); }
      del.forEach(function (k) { localStorage.removeItem(k); });
    }
    localStorage.setItem(KEY, who);
  } catch (e) { /* storage blocked */ }
})();
