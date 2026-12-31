/* ============================================================
 * effetto-palco — guida di primo avvio (v95.37)
 * Mostra la scheda "Tre passi e canti" solo finché l'utente
 * non la chiude. Non blocca nulla, non raccoglie dati: ricorda
 * la chiusura in localStorage su questo dispositivo.
 * In modalità TV (?tv=1) o telecomando (?ctrl=1) non compare.
 * ============================================================ */
(function () {
  'use strict';
  var CHIAVE = 'palco-onboarding-v1';
  function avvia() {
    var box = document.getElementById('onboarding');
    if (!box) return;
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('tv') === '1' || q.get('ctrl') === '1') return;
      if (localStorage.getItem(CHIAVE) === 'chiusa') return;
    } catch (e) { /* storage non disponibile: mostra comunque */ }
    box.hidden = false;
    var btn = document.getElementById('onb-chiudi');
    if (btn) btn.addEventListener('click', function () {
      box.hidden = true;
      try { localStorage.setItem(CHIAVE, 'chiusa'); } catch (e) { /* noop */ }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia);
  else avvia();
})();
