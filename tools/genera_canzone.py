#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PALCO — Generatore di canzoni karaoke originali.
Produce file .mid KARAOKE (note + testo sincronizzato) pronti per Palco.

La canzone ha: intro, strofe, ritornelli, coda. Melodia, basso, accordi e
batteria. Il testo è sincronizzato sillaba per sillaba (convenzione KAR:
spazio finale = fine parola, \\ = nuova riga).

Uso:  python3 genera_canzone.py "Titolo" "Artista" out.mid
"""
import struct, random, sys

# ---------- utilità MIDI ----------
def vlq(n):
    out = bytearray()
    out.append(n & 0x7F)
    n >>= 7
    while n:
        out.append((n & 0x7F) | 0x80)
        n >>= 7
    return bytes(reversed(out))

def meta(tipo, data):
    return b'\xFF' + bytes([tipo]) + vlq(len(data)) + data

def note_on(ch, n, v): return bytes([0x90 | ch, n, v])
def note_off(ch, n):   return bytes([0x80 | ch, n, 0])
def program(ch, p):    return bytes([0xC0 | ch, p])

def track(events):
    """events: lista di (tick, bytes) già ordinata"""
    out = bytearray()
    prev = 0
    for t, data in events:
        out += vlq(t - prev) + data
        prev = t
    out += vlq(0) + meta(0x2F, b'')
    return b'MTrk' + struct.pack('>I', len(out)) + bytes(out)

# ---------- teoria musicale base ----------
SCALA = [0, 2, 4, 5, 7, 9, 11]  # Do maggiore
GRADI_ACCORDI = {  # grado -> (note relative)
    'I':   (0, 4, 7),
    'V':   (7, 11, 14),
    'vi':  (9, 12, 16),
    'IV':  (5, 9, 12),
}
PROGRESSIONE = ['I', 'V', 'vi', 'IV']

def nota(grado, ottava=5):
    return 12 * (ottava + 1) + grado

# ---------- testo: sillabe per nota ----------
def sillaba_parole(testo):
    """['Can|to|', 'un|a|'] -> [('Can',''),('to',' ')...] spazio dopo parola"""
    out = []
    for parola in testo.split():
        sillabe = [s for s in parola.split('|') if s]
        for i, s in enumerate(sillabe):
            out.append((s, ' ' if i == len(sillabe) - 1 else ''))
    return out

# ---------- generazione ----------
def genera(titolo, artista, seed=7):
    rnd = random.Random(seed)
    TPQ = 480
    BPM = 112
    batt = TPQ * 4  # 4/4

    # --- testo originale (sillabe separate con |) ---
    strofe = [
        ["Ac|cen|di la lu|ce,|", "il pal|co chia|ma noi,|",
         "un ta|sto e par|te il suo|no,|", "can|tia|mo tu|tti quan|ti tu|oi.|"],
        ["La no|te si ac|cen|de,|", "la mu|si|ca non fi|nis|ce,|",
         "o|gni vo|ce ha un po|sto,|", "nel cuo|re di que|sta mu|si|ca.|"],
    ]
    ritornello = [
        "Can|tia|mo in|sie|me,|", "sen|za pau|ra di sbaglia|re,|",
        "il pal|co è no|stro a|de|sso,|", "e la not|te non fi|nis|ce più.|",
    ]
    intro = []   # niente testo in intro
    coda = ["Can|tia|mo in|sie|me…|"]

    # --- struttura: (nome, battute, testo-righe) ---
    struttura = [
        ('intro', 4, intro),
        ('strofa1', 8, strofe[0]),
        ('ritornello', 8, ritornello),
        ('strofa2', 8, strofe[1]),
        ('ritornello2', 8, ritornello),
        ('coda', 4, coda),
    ]

    ev_testo = []   # (tick, testo-chunk)
    ev_mel = []     # (tick, dur, nota, vel)
    ev_basso = []
    ev_acc = []
    ev_batt = []

    tick = 0
    for nome, battute, righe in struttura:
        for b in range(battute):
            t0 = tick + b * batt
            acc = PROGRESSIONE[b % 4]
            gradi = GRADI_ACCORDI[acc]
            # basso: nota fondamentale all'inizio della battuta
            ev_basso.append((t0, batt // 2 - 20, nota(gradi[0], 3), 80))
            ev_basso.append((t0 + batt // 2, batt // 2 - 20, nota(gradi[0], 3), 70))
            # accordi: due tocchi
            for d in (0, batt // 2):
                for g in gradi:
                    ev_acc.append((t0 + d, batt // 2 - 30, nota(g, 4), 55))
            # batteria: kick 1 e 3, rullante 2 e 4, charleston in 8
            ev_batt.append((t0, 60, 36, 100))
            ev_batt.append((t0 + 2 * (batt // 4), 60, 38, 95))
            ev_batt.append((t0 + batt // 2, 60, 36, 90))
            ev_batt.append((t0 + 3 * (batt // 4), 60, 38, 95))
            for e in range(8):
                ev_batt.append((t0 + e * batt // 8, 30, 42, 60 if e % 2 else 75))

        # --- melodia + testo: una nota per sillaba, ordine lineare ---
        if righe:
            slot = max(120, (battute * batt) // max(1, sum(len(sillaba_parole(r)) for r in righe)))
            t = tick
            primo = True
            for r in righe:
                for s, sp in sillaba_parole(r):
                    # nota: la fondamentale dell'accordo della battuta + scarto
                    b_idx = int((t - tick) // batt) % 4
                    gradi = GRADI_ACCORDI[PROGRESSIONE[b_idx]]
                    passo = rnd.choice([0, 2, 4, 0, 2, 4, 7])
                    n = nota(gradi[0] + SCALA[passo % 7], 5)
                    ev_mel.append((t, slot - 40, n, 95))
                    prefisso = '\\\\' if primo else ''
                    primo = False
                    ev_testo.append((t, prefisso + s + sp))
                    t += slot
                primo = True      # ogni riga del testo inizia con \\
        tick += battute * batt

    # --- costruzione tracce ---
    # traccia 0: testo karaoke (con header @T @L)
    tr_testo = [(0, meta(0x01, ('@T' + titolo).encode('latin-1', 'replace'))),
                (0, meta(0x01, ('@K' + artista).encode('latin-1', 'replace'))),
                (0, meta(0x01, b'@LEnglish')),
                (0, meta(0x51, struct.pack('>I', int(60_000_000 / BPM))[1:]))]
    for t, chunk in ev_testo:
        tr_testo.append((t, meta(0x01, chunk.encode('latin-1', 'replace'))))

    tr_mel = [(0, program(0, 73))]  # flauto
    for t, d, n, v in ev_mel:
        tr_mel.append((t, note_on(0, n, v)))
        tr_mel.append((t + d, note_off(0, n)))

    tr_basso = [(0, program(1, 33))]
    for t, d, n, v in ev_basso:
        tr_basso.append((t, note_on(1, n, v)))
        tr_basso.append((t + d, note_off(1, n)))

    tr_acc = [(0, program(2, 48))]
    for t, d, n, v in ev_acc:
        tr_acc.append((t, note_on(2, n, v)))
        tr_acc.append((t + d, note_off(2, n)))

    tr_batt = []
    for t, d, n, v in ev_batt:
        tr_batt.append((t, note_on(9, n, v)))
        tr_batt.append((t + d, note_off(9, n)))

    tracce = [track(sorted(tr_testo)), track(sorted(tr_mel)), track(sorted(tr_basso)),
              track(sorted(tr_acc)), track(sorted(tr_batt))]
    head = b'MThd' + struct.pack('>IHHH', 6, 1, len(tracce), TPQ)
    return head + b''.join(tracce)

if __name__ == '__main__':
    titolo = sys.argv[1] if len(sys.argv) > 1 else 'Cantiamo insieme'
    artista = sys.argv[2] if len(sys.argv) > 2 else 'Palco Originali'
    out = sys.argv[3] if len(sys.argv) > 3 else 'demo-palco.mid'
    data = genera(titolo, artista)
    open(out, 'wb').write(data)
    print(f'Scritto {out} ({len(data)} byte) — {titolo} / {artista}')
