/* PALCO — service worker: cache offline per l'installazione PWA.
   Regole:
   - all'installazione mettiamo in cache SOLO i file piccoli (interfaccia,
     script, dati, basi extra). I due SoundFont (32 MB e 5,7 MB) no: se
     l'installazione fallisce, il service worker non si attiva e l'utente
     resta con la versione vecchia per sempre. I SoundFont si mettono in
     cache al primo uso (sotto, cache-first).
   - index.html, css, js, manifest: prima la RETE (così un aggiornamento si
     vede subito), in fallback la cache.
   - il resto (SoundFont, basi MIDI, video): prima la CACHE, poi la rete. */
'use strict';

const CACHE = 'palco-gh-109b';

const PICCOLI = [
  'index.html',
  'versione.txt',
  'css/style.css',
  'js/lrc.js',
  'js/pitch.js',
  'js/player.js',
  'js/demo.js',
  'js/sync.js',
  'js/midi.js',
  'js/nav.js',
  'js/setup.js',
  'js/cast.js',
  'js/sf2.js',
  'js/subs.js',
  'js/cdg.js',
  'js/icone.js',
  'js/app.js',
  'js/tv.js',
  'js/extra.js',
  'js/presentatore.js',
  'js/voce.js',
  'js/djfx.js',
  'css/djfx.css',
  'audio/djfx/frase1.mp3',
  'audio/djfx/frase2.mp3',
  'audio/djfx/frase3.mp3',
  'audio/djfx/frase4.mp3',
  'audio/djfx/frase5.mp3',
  'audio/djfx/frase6.mp3',
  'data/catalogo.json',
  'data/basi-reali.json',
  'data/basi-extra.json',
  'data/catalogo-extra.json',
  'data/catalogo-drive.json',
  'data/basi-drive.json',
  'data/dizionario.txt',
  'manifest.webmanifest',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  /* caratteri del palco (OFL) — scelta dell'utente */
  'fonts/stage/baloo2-latin.woff2',
  'fonts/stage/baloo2-latin-ext.woff2',
  'fonts/stage/fredoka-latin.woff2',
  'fonts/stage/fredoka-latin-ext.woff2',
  'fonts/stage/bungee-latin.woff2',
  'fonts/stage/bungee-latin-ext.woff2',
  'fonts/stage/titan-latin.woff2',
  'fonts/stage/titan-latin-ext.woff2',
  'fonts/stage/archivo-latin.woff2',
  'fonts/stage/archivo-latin-ext.woff2',
  'fonts/stage/lilita-latin.woff2',
  'fonts/stage/lilita-latin-ext.woff2',
  'basi-extra/balalaika-magica.mid',
  'basi-extra/bambu-balla.mid',
  'basi-extra/benediro-il-signore.mid',
  'basi-extra/bobo.mid',
  'basi-extra/bravissimissima.mid',
  'basi-extra/canzone-indigena.mid',
  'basi-extra/che-fai-tu-qui.mid',
  'basi-extra/clementina.mid',
  'basi-extra/ecco-quel-che-abbiamo.mid',
  'basi-extra/gesu-bambino-e-nato.mid',
  'basi-extra/grande-diventero.mid',
  'basi-extra/il-cielo-di-beirut.mid',
  'basi-extra/il-mio-fratellino-a-distanza.mid',
  'basi-extra/il-tip-tap-del-millepiedi.mid',
  'basi-extra/la-guerra-dei-mutandoni.mid',
  'basi-extra/la-vera-gioia.mid',
  'basi-extra/lo-stelliere.mid',
  'basi-extra/magico.mid',
  'basi-extra/marcobaleno.mid',
  'basi-extra/maria-la-prescelta.mid',
  'basi-extra/mio-fratello.mid',
  'basi-extra/nonni-nonni.mid',
  'basi-extra/olga-la-tata-del-volga.mid',
  'basi-extra/osanna-eh.mid',
  'basi-extra/pane-della-vita.mid',
  'basi-extra/personaggi-del-presepio.mid',
  'basi-extra/questo-piccolo-grande-amore.mid',
  'basi-extra/se-ci-credi-anche-tu.mid',
  'basi-extra/vorrei-un-mondo-che.mid',
];

self.addEventListener('install', e => {
  /* v95.14 — attivazione VELOCE: in waitUntil solo i file piccoli e
     indispensabili; il resto (dizionario, font, basi extra) entra in cache
     da solo al primo uso dai gestori fetch. Cosi' il worker e' attivo in
     un attimo e Chrome puo' dichiarare l'app installabile. */
  const critici = PICCOLI.filter(u => !u.startsWith('fonts/') && !u.startsWith('basi-extra/') && u !== 'data/dizionario.txt');
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(critici))
      .catch(err => { console.warn('SW: cache iniziale parziale', err && err.message); })
      .then(() => self.skipWaiting())
  );
});

/* il pulsante "🔄 Aggiorna" chiede di attivare subito la versione nuova */
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  let path = '';
  try { path = new URL(e.request.url).pathname; } catch (err) { /* noop */ }

  /* NAVIGAZIONI (la pagina stessa): SEMPRE prima la rete.
     Prima cadevano nel ramo «cache-first» sotto, e la home
     (/palco-karaoke/) restava quella vecchia per sempre: l'utente vedeva
     sempre la vecchia versione anche dopo aver cancellato i dati. */
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' }).then(resp => {
        if (resp && resp.ok && e.request.url.startsWith(self.location.origin)) {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return resp;
      }).catch(() => caches.match(e.request).then(h => h || caches.match('index.html')))
    );
    return;
  }

  /* interfaccia e script: prima la rete, cache come riserva.
     Attenzione: il `$` nella vecchia riga faceva dipendere il risultato
     dall'ULTIMA alternativa — così /js/app.js e /css/style.css (che non
     finiscono con /js/ o /css/) finivano nel ramo «prima la cache» e
     l'utente restava con la versione vecchia dopo un aggiornamento. */
  const critico = ['/index.html', '/sw.js', '/versione.txt', '/js/', '/css/', '/data/', '/manifest.webmanifest'].some(s => path.includes(s));
  if (critico) {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' }).then(resp => {
        if (resp && resp.ok && e.request.url.startsWith(self.location.origin)) {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return resp;
      }).catch(() => caches.match(e.request).then(h => h || caches.match('index.html')))
    );
    return;
  }

  /* SoundFont, basi MIDI, dati: prima la cache (sono grandi e rari) */
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(resp => {
      if (resp && resp.ok && e.request.url.startsWith(self.location.origin)) {
        const copy = resp.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return resp;
    }).catch(() => caches.match('index.html')))
  );
});
