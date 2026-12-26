/* ============================================================
 * PALCO — configurazione del backend online (Supabase)
 * La publishable key è pubblica per progetto: non permette
 * operazioni di amministrazione, le tabelle palco_* hanno le
 * policy RLS definite nel database.
 * ============================================================ */
window.PALCO_SUPABASE = {
  url: 'https://gjcjuqegdpwzbhqyjdwl.supabase.co',
  key: 'sb_publishable_hgWGZhTKgg0wR1_bP-Ku-w_Evzg0_9R',
  // App ID del ricevitore Chromecast (Custom Receiver, cast.html).
  // Vuoto = nessuno: il pulsante Chromecast mostra il link della TV.
  castAppId: '23E35951',
};
window.PALCO_CAST_APP_ID = '23E35951';

/* v95.24 — rilevamento device deboli/obsoleti: TV, Chromecast e telefoni
   con poca CPU/RAM girano in modalita' leggera (e ultraleggera se molto
   deboli). Forzabile con ?debole=1, dal pannello regia o con ?tv=1. */
try {
  var _ua = navigator.userAgent || '';
  var _q = new URLSearchParams(location.search);
  var _cores = navigator.hardwareConcurrency || 8;
  var _mem = navigator.deviceMemory || 99;
  var _uaTV = /TV|SmartTV|Android TV|CrKey|Bravia|Viera|Tizen|webOS|NetCast|HbbTV|Chromecast/i.test(_ua);
  var _debForzato = _q.get('debole') === '1' || localStorage.getItem('palco-debole') === '1';
  if (_q.get('tv') === '1' || _uaTV || _debForzato) window.PALCO_AUDIO_LEGGERO = true;
  if (window.PALCO_AUDIO_LEGGERO && (_cores <= 4 || _mem <= 4 || _debForzato)) window.PALCO_DEBOLE = true;
} catch (e) { /* noop */ }
