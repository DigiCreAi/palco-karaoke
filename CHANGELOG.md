
## v95.7 — Riproduzione MIDI continua e bilanciata (fix "Bella vera")
- **Niente più "muri di note" dopo uno stallo**: se il telefono rallenta (memoria,
  app in secondo piano, caricamenti…) le note in ritardo non si ammassano più tutte
  insieme in un colpo solo (la musica "si sentiva per un attimo ogni tot secondi"):
  le note già finite vengono saltate, quelle lunghe partono troncate.
- **Musica continua anche col main thread occupato**: la finestra di programmazione
  delle note passa da 1,5 s a 3 s — anche con rallentamenti di qualche secondo la
  musica non si interrompe (le note erano già programmate nell'audio).
- **Cap polifonia corretto**: il limite di voci simultanee ora conta solo le note che
  stanno suonando, non quelle già programmate nel futuro — quelle venivano "uccise"
  prima ancora di sentirle: l'altro motivo per cui la musica spariva a tratti.
- **Batteria bilanciata col canto**: nel mix "Banda" (predefinito) il kit batteria è
  alla parità energetica con la melodia (prima la dominava di ~7 dB, come in
  "Bella vera" dove il rullante sovrastava il canto); "Leggero" ancora più morbido.
  Gli altri mix (Senza batteria, Solo melodia, Senza melodia) invariati.

## v95.6 — Convertitore video karaoke nell'app
- **Convertitore video → base karaoke** nel Lab (scheda "Da video karaoke"): carica un
  video karaoke (con il testo che si evidenzia durante il canto) e — opzionalmente —
  audio del brano (.mp3/.m4a) e testo (.kar/.txt/.lrc): il convertitore legge i tempi
  del canto dal video e crea la base in "Le tue basi" + .lrc scaricabile.
- **Motore di conversione** (`js/convertitore.js`): stessa pipeline validata di
  convertitorekar.py — maschere colore (parole cantate BLU, da cantare CREMA, riga
  dopo bianca), sessioni di canto, OCR della riga (tesseract.js, caricato al volo),
  allineamento per parole col testo fornito (edit distance tra caratteri). Se non
  carichi un testo usa quello letto dal video; se lo carichi NON viene mai sostituito.
- **Analisi video**: riproduzione accelerata con campionamento (veloce) + modalità seek
  automatica dove la riproduzione non è temporizzata; l'audio della base è il file che
  carichi (o l'audio estratto dal video, convertito in wav).
- Riconoscimento testi via tesseract.js da CDN (prima volta: scarica i dati lingua).
