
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
