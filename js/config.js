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
