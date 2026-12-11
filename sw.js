/* PALCO — service worker: cache offline per l'installazione PWA */
'use strict';

const CACHE = 'palco-gh-4';
const ASSETS = [
  '.',
  'index.html',
  'css/style.css',
  'js/lrc.js',
  'js/pitch.js',
  'js/player.js',
  'js/demo.js',
  'js/sync.js',
  'js/midi.js',
  'js/sf2.js',
  'js/subs.js',
  'soundfont/TimGM6mb.sf2',
  'soundfont/GeneralUser-GS.sf2',
  'js/cdg.js',
  'js/app.js',
  'js/extra.js',
  'data/catalogo.json',
  'data/basi-reali.json',
  'data/basi-extra.json',
  'data/catalogo-extra.json',
  'data/catalogo-drive.json',
  'data/basi-drive.json',
  'data/dizionario.txt',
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
  'manifest.webmanifest',
  'icon.svg',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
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
  /* i file dell'interfaccia vanno preferiti dalla rete: così un aggiornamento
     si vede subito, senza attendere che scada la cache */
  /* i file dell'interfaccia e degli script vanno preferiti dalla rete: così un
     aggiornamento si vede subito, senza attendere che scadi la cache (evita di
     restare con una versione vecchia di uno script, es. il suono) */
  const critico = /(\/index\.html|\/sw\.js|\/js\/|\/css\/|\/manifest\.webmanifest)$/.test(path);
  if (critico) {
    e.respondWith(
      fetch(e.request).then(resp => {
        if (resp && resp.ok && e.request.url.startsWith(self.location.origin)) {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return resp;
      }).catch(() => caches.match(e.request).then(h => h || caches.match('index.html')))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(resp => {
      if (resp && resp.ok && (e.request.url.startsWith(self.location.origin))) {
        const copy = resp.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return resp;
    }).catch(() => caches.match('index.html')))
  );
});
