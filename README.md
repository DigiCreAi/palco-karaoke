# 🎤 PALCO — Karaoke Studio

Karaoke da vero palco, direttamente nel browser. **Nessun server, nessun account**:
apri il sito, scegli un brano e canta.

Le basi sono **file MIDI reali** suonati con un **banco strumenti General MIDI**
(senza nessuna voce registrata): senti esattamente l'arrangiamento originale,
non una imitazione sintetizzata. Il testo scorre **parola per parola** seguendo le
note — si ferma sulle note lunghe e non spezza mai le parole — e passa da
**bianco bold a blu** mentre canti. All'apertura il **titolo della canzone
riempie lo schermo** e poi sfuma in dissolvenza, lasciando la scena al testo.

## ✨ Cosa fa

- **1.559 brani cantabili** (versione completa) con basi MIDI verificate, senza voce.
- Testo **sincronizzato sillaba per sillaba**, come i veri karaoke.
- **Punteggio dell'intonazione** in tempo reale con microfono.
- **Tempo** (90–110 %) e **tonalità** (±12 semitoni) regolabili.
- **Palco**: visualizer del spettro, fischio con riduzione voce, microfono monitor.
- **Registrazione video** del tuo canto e foto del palco.
- **Auto-Karaoke Lab**: trasforma un qualsiasi file audio + testo in un brano
  sincronizzato (allineamento automatico, tocco, modifica).
- **Drag & drop** di file `.kar` / `.mid` e di file audio + `.lrc`.
- **Installabile come app** (PWA): si aggiunge alla Home e funziona anche offline.
- Ricerca per **titolo** e **autore**, catalogo con filtri per lingua.

## 🚀 Provalo

1. Apri l'indirizzo della pagina (GitHub Pages o Cloudflare Pages).
2. **Libreria** → cerca un brano con il badge **base MIDI** → **▶ Cantala**.
3. Per i prossimi aggiornamenti: **🔄 Aggiorna** in alto a destra.

Sul telefono: menu del browser → **Aggiungi a Home** / **Installa app**.

## 📦 Due versioni

| | Contenuto | Peso |
|---|---|---|
| **Cloudflare Pages** (completa) | app + 1.559 basi (199 + 1.360 da Google Drive) | ~122 MB |
| **GitHub Pages** (leggera) | app + 199 basi, niente basi Drive | ~29 MB |

Entrambe hanno la stessa interfaccia e le stesse funzioni; cambia solo il numero
di brani disponibili.

## 🛠 Tecnologia

HTML + CSS + JavaScript puro, **nessun framework e nessuna build**.
Il cuore è un **lettore SoundFont** scritto su misura (`js/sf2.js`): analizza il
file `.sf2` (preset, zone, campioni, loop), ricampiona i campioni alla frequenza
del dispositivo ed è controllato da un unico **limitatore** (−3 dB, ratio 16) per
un suono pulito senza distorsioni.

- `js/midi.js` — parser di file MIDI/KAR, testo in sillabe, dizionario per la spaziatura.
- `js/sf2.js` — player SoundFont (banco GM, nessuna voce).
- `js/app.js` — catalogo, player, palco, registrazione, PWA.
- `soundfont/TimGM6mb.sf2` — banco General MIDI (GPL-2).

## ⚖️Nota sul copyright

I file MIDI karaoke sono **di terzi** (catalogo iw9hly) e sono inclusi **solo per
uso privato e didattico**: nessuna voce, nessuna distribuzione commerciale.
L'applicazione e il codice sono rilasciati per uso personale.

## 📄 Licenza

Il codice dell'app è rilasciato sotto **MIT**.
Il soundfont `TimGM6mb.sf2` è **GPL-2** (vedi i rispettivi file).
