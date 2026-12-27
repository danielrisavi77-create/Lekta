# Citatni spec: unin-vancouver (outcome: style-pin, status: verified)

Stil: **Vancouver (službene upute UNIN, tehničke znanosti)** (token `vancouver`)
Izvor: Upute za izradu završnih i diplomskih radova (Sveučilište Sjever) (`unin-upute-radovi-2026`)
Snapshot: `data/sources/unin/unin-upute.txt` (hash `b973e52c8ac9...`)

## STYLE-PIN dokaz  [str. 1] (rule-text)
Otvori PDF: `data/sources/unin/unin-upute.txt#page=1`
```
PIN     : izvor propisuje stil "vancouver" -> format ostaje obiteljski motor
QUOTE   : Vancouver stil citiranja u području tehničkih znanosti.   [grep: OK]
```

## Verifikacija
VERIFICIRANO: Daniel Risavi (2026-07-10); verifiedHash `53d0ff0b8b18...` sidri na snapshot izvora.
Reverifikacija nakon drifta (izvor promijenjen): `node scripts/approve-citation-spec.mjs unin-vancouver "Daniel Risavi"`.
