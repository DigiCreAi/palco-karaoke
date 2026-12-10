# PALCO — Karaoke Studio (versione GitHub Pages)

Versione pubblicabile su **GitHub Pages**: contiene l'app completa
(soundfont GM, 199 basi MIDI verificate: 170 + 29 extra) e i cataloghi base.
Le basi recuperate da Google Drive non sono incluse (sono 90 MB): per averle
usa la versione Cloudflare.

## Pubblicazione (2 minuti)

1. Crea un repository su github.com, ad es. `palco-karaoke`, **pubblico**.
2. Premi **Add file → Upload files → choose your files** e trascina tutto il
   contenuto di questa cartella (anche `.nojekyll`).
3. Vai in **Settings → Pages** e imposta **Source: Deploy from a branch**,
   **Branch: main / (root)**, poi **Save**.
4. Aspetta 1–2 minuti: l'app è in `https://TUO-NOME.github.io/palco-karaoke/`.

In alternativa, da riga di comando:

```bash
git init && git add -A && git commit -m "PALCO Karaoke Studio"
git branch -M main
git remote add origin https://github.com/TUO-NOME/palco-karaoke.git
git push -u origin main
```

Nota: GitHub Pages ha un limite di 1 GB per repository e 100 MB per file.
Qui il file più grande è `soundfont/TimGM6mb.sf2` (5,7 MB): nessun problema.

## Aggiornamenti

Dopo ogni modifica, ricarica la pagina **due volte** (il service worker
controlla la rete, ma il browser deve prima scaricare il nuovo `sw.js`).
Il pulsante **🔄 Aggiorna** in alto a destra nella Libreria forza il controllo.
