# PALCO — pacchetti di pubblicazione pronti

Due versioni dell'app, già impacchettate per i due host. Entrambe contengono
l'interfaccia **tema DigiCreAi chiaro/scuro**, il **palco a tutto schermo**,
il **titolo a pagina piena** con fade-out e il banco strumenti
**GeneralUser GS** (più ricco e pulito) oltre a TimGM6mb.

| File | Dimensione | Cosa contiene | Perché |
|---|---|---|---|
| `palco-cloudflare-pages.zip` | ~72 MB (152 MB estratto) | **Tutto**: app + 2 banchi GM + 199 basi + **1.360 basi Drive** = 1.559 brani cantabili | È la versione completa |
| `palco-github-pages.zip` | ~40 MB (55 MB estratto) | App + 2 banchi GM + 199 basi (170 + 29 extra), catalogo 2.386 brani | Versione leggera, senza le basi Drive (90 MB) |

Entrambi gli zip hanno i file **alla radice**: basta trascinarli sul pannello di
upload, senza sotto-cartelle.

---

## 1. Cloudflare Pages (versione completa)

1. Apri <https://dash.cloudflare.com> → **Workers & Pages** → **Create** →
   **Pages** → **Upload assets**.
2. Trascina il file `palco-cloudflare-pages.zip` (o la cartella estratta) e dài
   un nome, ad es. `palco-karaoke`.
3. Fatto: l'indirizzo sarà `https://palco-karaoke.nome.pages.dev`.

`_headers` (già incluso) mantiene in cache soundfont, `.kar` e JSON, ma fa
controllare online `index.html`, `sw.js`, `js/app.js` e `css/style.css`: le
modifiche future si vedono subito.

## 2. GitHub Pages (versione leggera)

1. Crea un repository **pubblico**, ad es. `palco-karaoke`.
2. **Add file → Upload files** e trascina il contenuto dello zip (attenzione:
   GitHub non estrae gli zip, quindi estrai prima con il tuo computer).
3. **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**.
4. L'app sarà in `https://TUO-NOME.github.io/palco-karaoke/`.

In alternativa da terminale:

```bash
unzip palco-github-pages.zip -d palco-karaoke
cd palco-karaoke
git init && git add -A && git commit -m "PALCO Karaoke Studio"
git branch -M main
git remote add origin https://github.com/TUO-NOME/palco-karaoke.git
git push -u origin main
```

Su GitHub Pages l'app funziona anche dal sotto-percorso `/palco-karaoke/`
(tutti i percorsi sono relativi).

---

## Sugli aggiornamenti (entrambi gli host)

Il pulsante **🔄 Aggiorna** in alto a destra nella **Libreria** forza il
controllo del service worker e ricarica da solo. Se un telefono mostrasse
ancora la vecchia versione, bastano **due ricariche** oppure
**Aggiungi a Home → reinstalla**.

## Installazione sul telefono

1. Apri l'indirizzo sul telefono.
2. Menu del browser → **Aggiungi a Home** (Android) o **Condividi → Aggiungi a
   Home** (iPhone).
3. L'app si installa come PWA e funziona offline (brani, basi e suono).
