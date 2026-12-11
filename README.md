# 🎤 PALCO — Karaoke Studio

Software karaoke **professionale e multiplatform**: è un'app web, quindi funziona
identicamente su **Windows, macOS, Linux, Android e iOS** con qualsiasi browser
moderno (Chrome, Edge, Firefox, Safari). Installabile come app (PWA) e utilizzabile
offline.

> **Tema DigiCreAi**: l'interfaccia segue il tema chiaro di
> [digicreai.com](https://digicreai.com) (fondo `#EEF3FA`, carte bianche con
> bordo sfumato `#245BFF → #66C8FF`, primario blu elettrico), con **tema
> chiaro/scuro** commutabile. Il **palco** del player resta scuro e a tutto
> schermo, perché i testi **bold bianco → blu** si leggono meglio. PALCO è un
> prodotto di **DigiCreAi**.

## ▶️ Installazione e prova (passo passo)

L'app è **solo client-side**: non serve installare librerie, database o server.
Basta un computer con un browser moderno (Chrome, Edge, Firefox, Safari) e un
server web locale, perché il browser vieta di leggere i file MIDI/JSON da `file://`.

### 1. Copia i file sul computer

L'intera cartella `karaoke/` (circa **118 MB**, di cui **90 MB** di basi `.kar` in
`basi-drive/` e **5,7 MB** del banco strumenti GM in `soundfont/`). Se ti serve
solo l'app senza il catalogo Drive, puoi omettere `basi-drive/` e
`data/basi-drive.json` / `data/catalogo-drive.json`: l'app resta funzionante con
1.029 brani e 199 basi.

> In `basi-drive/` restano **437 file `.kar` non referenziati** (22 MB): sono i
> brani senza testo, i duplicati e quelli scartati per durata anomala. L'app non
> li usa; puoi tenerli come archivio o eliminarli in sicurezza.

### 2. Avvia un server locale

Da terminale, dentro la cartella:

```bash
cd karaoke
python3 -m http.server 8000
```

In alternativa: `npx serve .`, `php -S localhost:8000`, oppure in Windows
`python -m http.server 8000`. Poi apri **http://localhost:8000** nel browser.

> Se apri direttamente `index.html` (doppio clic), il trascinamento dei file
> funziona ma il catalogo e il microfono potrebbero essere bloccati: usa il server.

### 3. Installa la PWA (opzionale)

Nella barra del browser comparirà l'icona "Installa" (Chrome/Edge) oppure usa
**Condividi → Aggiungi a Home** (iOS/Android). L'app lavora anche offline per
le pagine e i dati già caricati; le basi `.kar` vengono scaricate al momento.

### 4. Prova dal vivo (checklist)

1. **Catalogo**: apri **📚 Catalogo** → verifica il conteggio in alto
   (`2.386 brani · 1.857 italiani + 500 internazionali + 29 extra`) e il
   messaggio `✅ Catalogo pronto: … · 1.559 basi MIDI verificate`.
2. **Ricerca**: scrivi `zingara` (o un titolo/artista a caso) → la lista si
   filtra in tempo reale.
3. **Riproduzione**: premi **▶ Cantala** su un brano con badge **base MIDI**.
   - All'apertura il **titolo della canzone appare a piena pagina** e poi
     **sfuma** lasciando la scena al testo.
   - Deve partire la base MIDI con il banco strumenti GM (nessuna voce).
   - I testi sono in **bold bianco** e la parte cantata **diventa blu**,
     scorrendo sillaba per sillaba e fermandosi sulle note lunghe.
   - Il toast mostra `🎹 Base MIDI (senza voce) · N note`.
4. **Microfono e punteggio**: apri il pannello **🎤 Voce** (o 🎛️), attiva il
   microfono e canta: devi vedere il punteggio salire, la combo e le stelle.
   - **Niente fischio/feedback** di default: il monitor vocale è **spento**
     (gain 0) e c'è un limitatore a −3 dB prima dello spettro. Se lo accendi,
     usa le cuffie.
5. **Audio**: regola **Tonalità** e **Tempo**; il tono e la velocità cambiano
   senza storcere il testo.
6. **Effetti palco**: prova i 5 visualizzatori, gli effetti video, **📸 foto**
   e **⏺ registrazione** (viene scaricato un `.webm` con audio + scena).
7. **Video/CD+G**: carica un `.mp4`/`.webm` o una coppia `.mp3` + `.cdg`/`.bin`.
8. **Auto-Karaoke Lab**: carica una canzone cantata, prendi il testo da
   internet o incollalo, allinea (automatico o tap guidato) e scarica il `.lrc`.

### 5. Se qualcosa non funziona

- **App che non si aggiorna** (specie da smartphone): nella **Libreria** c'è il
  pulsante **🔄 Aggiorna**: forza il controllo di una versione nuova del service
  worker e ricarica. In alternativa, ricarica due volte o cancella i dati del
  sito dalle impostazioni del browser.

- **Catalogo vuoto / errori**: apri la console (F12) e controlla che
  `data/catalogo.json`, `data/catalogo-drive.json` e `data/basi-drive.json`
  siano serviti (stato 200). Ricarica con **↻**.
- **Nessun audio**: il browser blocca l'audio finché non clicchi: premi play.
  Verifica che il volume del sistema non sia a zero.
- **Microfono negato**: controlla le autorizzazioni del sito (lucchetto nella
  barra degli indirizzi) e che sia in uso da un'altra app.
- **Basi Drive**: la prima apertura di un brano richiede il download del `.kar`
  (circa 20–200 KB): attendi il toast `🎹 Base MIDI…`.
- **PWA datata**: dopo un aggiornamento, apri il sito e ricarica due volte
  (o cambia la versione cache in `sw.js`).

## ✨ Funzionalità

| Funzione | Dettaglio |
|---|---|
| ✨ **Auto-Karaoke Lab** | Carica una canzone **cantata**: analisi degli onsets vocali, **allineamento automatico del testo** (o **tap guidato** battendo le righe a tempo), generazione e download del `.lrc` |
| 🎤 **Riduzione voce** | Trattamento mid/side: "Karaoke" (strumentale senza voce) o "Acappella" (solo voce), per brani stereo |
| 🎵 **Audio + testo** | Trascina o seleziona un file audio (mp3/wav/ogg/m4a/flac/opus…) e un testo `.lrc` · `.srt` · `.vtt` |
| 📝 **Sincronia parola-per-parola** | Supporta LRC standard e avanzato con tag `<mm:ss.xx>`; nei file `.kar` le parole seguono le **sillabe del file** (si colorano scorrendo e si fermano sulle note lunghe), senza spezzare le parole; senza timestamp il riempimento viene distribuito automaticamente |
| 🎼 **Demo integrata** | Canzone originale "Luce nella Notte" sintetizzata dal browser (melodia, basso, pad, batteria), con track note per provare subito il punteggio |
| 🎯 **Punteggio intonazione live** | Rilevamento del tono vocale dal microfono (autocorrelazione), confronto con la nota target, precisione, combo e stelle finali |
| 🎛️ **Tempo e tonalità indipendenti** | Slider 60–140 % e −6…+6 semitoni (compensazione di tono attiva) |
| ⏱️ **Ritardo testi** | Calibrazione ±1000 ms |
| 📐 **Scala tempo testo** | Corregge la deriva progressiva della sincronia (90–110 %) |
| 🎙️ **Onset "a fiato"** | Il Lab filtra la batteria e allinea le parole solo sulle sillabe vocali, con indicatore di qualità dell'allineamento |
| 🎚️ **Monitor microfono** | Con eco opzionale (consigliate le cuffie) |
| 📊 **Visualizzatore** | Spettro audio live dietro i testi |
| ⏪ **Countdown, seek, scorciatoie** | Spazio = play/pausa, ←/→ = ±5 s, R = ricomincia, Esc = chiudi pannello |
| 🎛️ **Pannello impostazioni** | Si apre/chiude con 🎛️, con il pulsante ✕ o con un click fuori dal riquadro |
| 🎹 **MIDI: suono GM** | Le note del file `.kar`/`.mid` sono riprodotte con un **vero banco strumenti General MIDI** (**GeneralUser GS** 32 MB, predefinito, oppure **TimGM6mb** 5,7 MB): piano, archi, ottoni, basso, chitarra, **batteria GM** (grancassa, rullante, hi-hat, piatti, tom…), con inviluppi, loop e bilanciamento del banco; **limitatore anti-clipping** e **trasposizione col slider Tonalità**. Niente strumenti "costruiti" o aggiunti: suona il file così com'è |
| ☀️🌙 **Tema chiaro/scuro** | Due temi DigiCreAi (chiaro `#EEF3FA` / scuro `#050811`) con toggle ☾/☀️ nell'angolo; il palco del player resta sempre scuro e occupa tutto lo schermo |
| 📚 **Libreria recente** | Ultime 12 canzoni in locale (ri-selezioni l'audio al riavvio) |
| ⬇ **Export .lrc** | Scarica il testo sincronizzato generato |
| 📚 **Catalogo 2.386 brani** | 1.857 italiani + 500 internazionali + 29 extra: ricerca per titolo/artista; **1.559 brani** hanno il badge **base MIDI**, cioè una base `.kar` (senza voce, con musica e testo sincronizzato); export `.kar` |
| 🎬 **Video karaoke** | Associa un `.mp4`/`.webm` come sfondo del palco, sincronizzato col brano (audio del video a scelta) |
| 🎤 **Modalità serata** | **Coda dei brani**: aggiungi un brano dal catalogo con **＋**, parti con **▶ Avvia la coda** e la serata prosegue in sequenza; la coda è salvata nel dispositivo |
| 👥 **Duetto / squadre** | Le righe si alternano tra il cantante **A** (azzurro) e **B** (rosa) e i punti sono **separati**, con vincitore finale nel risultato |
| 🏆 **Classifica locale** | Salvataggio del punteggio con nome, stelle e brano; voti 👍/👎 del pubblico; classifica in home |
| ⏴⏵ **Scorri i versi** | Tocca il lato sinistro/destro del palco (o i tasti ⏴ ⏵) per andare al verso precedente/successivo |
| 🔁 **Ripeti verso** | Ripete il verso corrente a fine riga: utile per provare un passaggio |
| 🎙️ **Presentatore virtuale** | Introduce ogni brano con una frase e **ringrazia alla fine**; nome configurabile (Digi, Kira, Leo, Nova) |
| ⏺ **Registrazione del canto** | Registra **solo l'audio** (base + voce) in `.webm`/`.m4a`, oltre al video del palco |
| 📤 **Condivisione** | Condividi il video registrato o il link dell'app (Web Share API, con copia negli appunti come riserva) |
| 🎚️ **Suono: EQ + pulizia** | 5 preset (Piatto, Caldo, Chiaro, Discoteca, Compatto), slider Calore/Chiarezza e **Pulisci audio** (taglio dei gravi che toglie il fruscio/ronzio del banco) |
| 🥁 **Metronomo e guida** | Click e guida melodica costruiti con i **campioni di percussione del banco GM** (niente oscillatori/sintetizzatori), BPM 50–200 |
| 🎨 **Temi del palco** | 10 effetti video: Neon, VHS, B/N, Pop, Notte, **Retro, Cinema, Arcobaleno, Soft** |
| 📱 **Foglio azioni (mobile)** | Su telefono i tasti si raggruppano in un foglio: Registra, Foto, Microfono, Schermo intero, Condividi, Serata, Ripeti verso, tema |
| 🎨 **CD+G / MP3+G** | Decodifica la grafica CD+G (`.cdg`/`.bin`, 300 pacchetti/s, tile 6×12, palette 16 colori, scroll) e la disegna sul palco sincronizzata; con MP3+G bastano i due file |

## 📖 Formati

### Testo `.lrc`
```
[ti:Titolo]
[ar:Artista]
[offset:-300]
[00:12.50]Prima riga del testo
[00:18.00]<00:18.00>Eva<00:18.80>ry <00:19.60>word
```

### Sottotitoli `.srt` e `.vtt`
Accettati oltre all'`.lrc`: il parser (`js/subs.js`) rileva il formato e converte
automaticamente i timestamp in righe sincronizzate, distribuendo il riempimento
parola-per-parola sulla durata della riga.

### Track note (punteggio) `.txt`
```
# inizio fine nota — secondi + MIDI o nome della nota
2.50 3.00 60
3.00 3.50 64
3.50 4.00 C5
```
Nomi supportati: `C4`, `Do4`, `La3`, `Sol#4`, `Fa b3`… (MIDI: 60 = Do4).

## 🧱 Architettura

```
index.html        struttura delle due schermate
css/style.css     tema "palcoscenico" + responsive
js/lrc.js         parser/builder LRC (standard + avanzato)
js/pitch.js       pitch detection (autocorrelazione) + utilità MIDI
js/player.js      player audio (playbackRate + detune compensato)
js/demo.js        composizione e sintesi della demo
js/sync.js        Auto-Karaoke Lab: analisi onset + allineamento testo
js/midi.js        .kar/.mid: parser e costruttore (il suono è in sf2.js)
js/sf2.js         SoundFont 2: lettore del banco GM + player campioni
js/app.js         UI, sincronia testi, punteggio, libreria, PWA, riduzione voce
soundfont/         banchi strumenti GM (GeneralUser-GS.sf2 32 MB, TimGM6mb.sf2 5,7 MB)
manifest.webmanifest / sw.js / icon.svg   installabilità offline
```

### Auto-Karaoke Lab (da una canzone cantata a karaoke)
1. **Brano cantato** → il app analizza la banda vocale (180 Hz–3,8 kHz), trova i
   segmenti/versi e gli onsets (inizi sillabe).
2. **Testo** → inserisci **artista e titolo** e premi **🌐 Scarica testo da internet**
   (lyrics.ovh, con suggerimento automatico se manca l'artista), oppure incolla il testo,
   una riga per verso.
3. **Allinea** → automatico (le parole seguono gli onsets rilevati) oppure
   **tap guidato**: ascolti e premi `TAP` (o la barra spaziatrice) a ogni inizio riga.
4. Il `.lrc` generato si può scaricare o mandare direttamente al player; lì
   potrai anche attivare la **riduzione voce** per cantare sull'strumentale.

Nessun server, nessun upload: audio e testi restano sul dispositivo.

### 📚 Catalogo 2.386 brani
- `data/catalogo.json` contiene **1.000 voci** (500 internazionali + 500 italiani)
  con `titolo, artista, anno, genere, lingua, slug`. Le voci italiane provengono
  dalle classifiche annuali di hitparadeitalia.it (1980-2019).
- Una copia condivisibile è pubblicata su Google Drive:
  <https://drive.google.com/file/d/1r0k-ZcrWWf8Q7UJ9wgmGTmk043YhvPUd/view>
- **Basi MIDI verificate**: `data/basi-reali.json` indicizza **170 brani** con una
  **base MIDI/KAR** (senza voce, con musica e testo sincronizzato) verificata
  brano per brano: artista, titolo e testo controllati (il testo del file è incrociato
  con una fonte di riferimento e con il nome del file), file in `basi/<slug>.kar|.mid`.
  Nel catalogo questi brani mostrano il badge **base MIDI**; il pulsante **▶ Cantala**
  carica il file vero e lo riproduce con il banco GM. Il testo mostrato è quello
  verificato (spaziatura e accenti corretti, crediti e nomi degli strumenti rimossi).
  Esempi: Gianni Togni – Luna, Laura Pausini – La Solitudine, Vasco Rossi – Vita
  spericolata, Toto Cutugno – L'Italiano, Eiffel 65 – Blue, Jovanotti – Un raggio di sole.
  Il catalogo mostra **solo i brani con base**; per vedere anche quelli senza,
  spunta **“Mostra anche i brani senza base”**.
  Fonti: raccolte MIDI/KAR private (uso personale), `ItalianKaraokeMegaraccolta`
  (Internet Archive) e **vittoriain.it** (122 basi: Mina, Raf, Jovanotti, 883,
  Ligabue, Elisa, Giorgia, Negramaro, Michael Jackson, Queen, ABBA, Whitney
  Houston, Metallica, Oasis…).
- **Catalogo Drive**: `data/catalogo-drive.json` aggiunge **1.357 nuovi titoli** con
  musica e testo, provenienti dalla cartella Google Drive “ITA” (cartella mista
  italiano/stranieri). Sono state scartate le basi senza testo (strumentali puri), i
  duplicati (stesso titolo/artista) e i brani già presenti nel catalogo base: su
  1.515 basi con testo, **119 erano già nel catalogo** e **39 duplicati interni**.
  Le basi sono in `basi-drive/` (file `.kar`), indicate in `data/basi-drive.json`.
  Ogni base è stata accoppiata al suo file per nome e verificata (titolo/testo
  controllati). Sono file MIDI/KAR di terzi, **uso personale e non commerciale**;
  56 file con tempo/dati corrotti o illeggibili sono stati scartati e 3 brani
  (Vivere a colori, Vorrei, Vita spericolata) sono rimasti senza base disponibile.
  - **883**: la cartella Drive dell'artista (91 file) è stata integrata a parte.
    I 25 brani 883 sono ora tutti con artista **883** e titolo corretto (prima
    alcuni avevano il titolo "grezzo" del file e nessun artista, quindi non
    comparivano cercando "883"); **22 hanno una base MIDI utilizzabile**. Sono
    state aggiunte *Io ci sarò*, *Chiuditi nel cesso*, *Rotta x casa di dio* e
    *Senza averti qui*. Restano senza base *Nella notte*, *Un giorno così* e
    *Bella vera*: gli unici file presenti hanno il tempo/dati corrotti (durata
    anomala) o il testo fuso illeggibile, quindi sono stati scartati.
- **Catalogo extra**: `data/catalogo-extra.json` aggiunge **29 brani "varie"** (religiosi,
  filastrocche, bambini, natalizie) con le loro basi MIDI in `basi-extra/` e il testo
  allineato riga per riga ai tempi del MIDI (fonte: piccolesorprese.it). Nel catalogo il
  filtro **🎁 Varie / Extra** li mostra tutti; anche questi hanno il badge **base MIDI**.
- **🎆 Palco live** (pannello player, 🎛️ per aprire/chiudere): 5 visualizzatori —
  spettro a barre, spettro circolare, onde/oscilloscopio, luci da palco che seguono i
  bassi e **faccia che canta** (sfondo animato al posto dello spettro, stile anni
  80/90 con bocca guidata dal volume) — 5 effetti video (Neon, VHS, bianco/nero, pop,
  notte), **applausometro** live dal microfono, **📸 foto** del palco e **⏺
  registrazione video** (.webm) di audio + scena completa (effetti, faccia e testo
  sincronizzato).
- Per i brani **senza** base MIDI l'app non genera più melodie procedurali: mostra
  un avviso e invita a caricare un `.kar`/`.mid` con il pulsante **Apri brano**.
  La ricerca per titolo/artistа è sempre attiva.
- **Nota**: i file delle basi sono MIDI/KAR di terzi, per **uso personale e non
  commerciale**; la musica originale non è distribuita per ragioni di copyright.
  Per cantare sull'originale carica il tuo audio o un file `.kar`/`.mid`.

### ⚖️ Vendita a professionisti e SIAE

Le basi `.kar`/`.mid` e le tracce audio sono **opere di terzi** (le relative
licenze restano quelle di chi le ha prodotte: il codice dell'app è MIT, il
soundfont GPL-2). Per usare PALCO **solo per cantare in privato** non serve
nulla. Se invece lo **distribui/vendi a professionisti** che lo impiegano per
esecuzioni pubbliche (discoteche, bar, eventi), il discorso cambia:

- **Togliere tutte le basi MIDI/audio dal pacchetto** (lasciando solo il
  software, il banco GM e il catalogo *senza* file) è la soluzione più sicura:
  l'acquirente deve fornire basi di cui ha i diritti, e l'app è un semplice
  lettore. Niente rischi per te.
- **Pagare la SIAE** è necessario solo se l'app **distribuisce/consegna** la
  musica protetta (basi karaoke o audio) per l'esecuzione pubblica: la SIAE
  chiede l'autorizzazione — e di solito un corrispettivo — per l'**esecuzione
  pubblica** dell'opera. Se vendi il solo software e l'utente usa file di cui ha
  i diritti, il titolare del locale/palco è chiamato a pagare il suo quota
  SIAE (come avviene per qualsiasi karaoke già in commercio).

In pratica: **due versioni** — una "privata" con catalogo informativo e nessuna
base protetta, una "pro" (solo software + soundfont, senza musica) venduta con
contratto che spetta all'acquirente fornire basi legittime e, se fa
esecuzione pubblica, pagare la SIAE.

### .kar / .mid
- **Lettura**: trascina un `.kar`/`.mid` tra i file audio → viene riprodotto dal
  banco GM e il testo sincronizzato (convenzione `/` nuova riga, `\` sillaba,
  spazio = parola) viene letto automaticamente; le note diventano la track per il punteggio.
- **Creazione**: il pulsante **⬇ .kar** nel player (e nel Lab) genera un vero file
  karaoke MIDI con testo, tempo e melodia guida (dalla track note, se presente).
- Due file di esempio reali sono in `samples/` per provare subito.

## Pubblicazione (deploy)

Il progetto è già pronto per due host statici. I pacchetti sono in
`../karaoke-deploy/`:

- **`palco-cloudflare-pages.zip`** (~42 MB): versione **completa**, con tutte
  le basi (1.559 brani) e i cataloghi Drive. Si carica in
  *dash.cloudflare.com → Workers & Pages → Create → Pages → Upload assets*.
- **`palco-github-pages.zip`** (~40 MB): versione **leggera** (199 basi, niente
  Drive). Si carica su GitHub Pages (repo pubblico → Settings → Pages).

Le istruzioni dettagliate sono in `../karaoke-deploy/LEGGIMI.md`.

## 📄 Licenza

Il codice dell'app è rilasciato sotto **MIT**.
I banchi strumenti GM hanno licenze proprie: **GeneralUser GS** (GeneralUser GS
License v2.0, libera anche per uso commerciale) e **TimGM6mb** (GPL-2). Il
dettaglio è in `soundfont/LIZENZE.txt`.
