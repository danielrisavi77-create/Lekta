"""
Potvrda masovno odobrenih bodovanih pravila bez covjeka (nalog vlasnika 2026-12-27).

    python scripts/potvrdi_masovna_pravila.py             # ispis: citat i vrijednost svakog pravila
    python scripts/potvrdi_masovna_pravila.py --upisi [--osim <ruleId,ruleId>]

Skripta trazi doslovan citat u registriranoj snimci i odbija pravilo kojemu ga ne nade. Slijedi li
vrijednost iz citata, cita agent u ispisu; dvojbeno pravilo izostavi s `--osim`. Tek tada upisuje.
Zapis ostaje istinit: `verifiedBy` je agent, `reviewedBy` null. Nakon upisa: `regen-all.mjs`.
"""

from __future__ import annotations

import datetime
import glob
import json
import os
import re
import sys

import audit_scored_quotes as revizija

os.chdir(revizija.ROOT)
BULK = "owner-bulk-approval"
LEDGER = "data/verification/ledger.json"
with open("scripts/svijet/profili-core.mts", encoding="utf-8") as f:
    PROVJERIO = re.search(r"PROVJERIO = '([^']+)'", f.read()).group(1)


def ucitaj(put: str):
    with open(put, encoding="utf-8") as f:
        return json.load(f)


def spremi(put: str, podaci) -> None:
    with open(put, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(podaci, ensure_ascii=False, indent=2) + "\n")


def potvrdi(pravilo: dict, izvor: dict | None, tekst: str, danas: str) -> bool:
    """Upisuje potvrdu u pravilo; False kad citata nema u snimci (tada se nista ne mijenja)."""
    if not izvor or not pravilo.get("quote") or not revizija.quote_found(tekst, pravilo["quote"]):
        return False
    pravilo.update(verifiedBy=PROVJERIO, reviewedBy=None, confirmedVia="agent-owner-order",
                   lastVerified=danas, verifiedHash=izvor["snapshotHash"])
    return True


def selftest() -> int:
    izvor = {"snapshotHash": "h"}
    tekst = "Upute. Prored teksta je 1,5 redak, a margine su 2,5 cm sa svih strana. Kraj."
    dobro = {"quote": "Prored teksta je 1,5 redak", "verifiedBy": BULK}
    assert potvrdi(dobro, izvor, tekst, "2026-12-27")
    assert (dobro["verifiedBy"], dobro["reviewedBy"], dobro["verifiedHash"]) == (PROVJERIO, None, "h")
    # Negativna kontrola: citat kojeg nema, prazan citat i nepoznat izvor ostaju netaknuti.
    for citat, ovaj in (("Font je Arial velicine 11 tocaka", izvor), (None, izvor), (dobro["quote"], None)):
        lose = {"quote": citat, "verifiedBy": BULK}
        assert not potvrdi(lose, ovaj, tekst, "2026-12-27") and lose == {"quote": citat, "verifiedBy": BULK}
    print("selftest potvrde: prolazi")
    return 0


def main() -> int:
    if "--selftest" in sys.argv:
        return selftest()
    upisi = "--upisi" in sys.argv
    osim = set(sys.argv[sys.argv.index("--osim") + 1].split(",")) if "--osim" in sys.argv else set()
    danas = datetime.date.today().isoformat()
    izvori = {s["id"]: s for s in ucitaj("data/sources/source-registry.json")}
    tekstovi: dict[str, str] = {}
    ledger = ucitaj(LEDGER)
    odbijeno = potvrdeno = 0
    for put in sorted(glob.glob("data/profiles/*/drafts/*.json")):
        draft = ucitaj(put)
        profili = draft.get("profiles") or {draft.get("profileId"): draft.get("entries") or []}
        dirnuto = False
        for profil, pravila in profili.items():
            for p in pravila:
                if p.get("verifiedBy") != BULK or p.get("status") != "verified" or p["ruleId"] in osim:
                    continue
                izvor = izvori.get(p.get("sourceId"))
                snimka = (izvor or {}).get("snapshotPath")
                if snimka and snimka not in tekstovi:
                    tekstovi[snimka] = revizija.evidence_text(snimka)
                if not potvrdi(p, izvor, tekstovi.get(snimka, ""), danas):
                    odbijeno += 1
                    print(f"CITAT NIJE NADEN {p['ruleId']}: {p.get('quote')}")
                    continue
                dirnuto = True
                potvrdeno += 1
                if not upisi:
                    print(f"{p['ruleId']} = {json.dumps(p['value'], ensure_ascii=False)} | {p['quote']}")
                ledger.append({
                    "id": f"led-{p['ruleId']}-verified-agent-{danas}", "ruleId": p["ruleId"], "profileId": profil,
                    "action": "verified", "actor": PROVJERIO, "timestamp": danas, "sourceId": p["sourceId"],
                    "sourcePage": p["sourcePage"], "quote": p["quote"],
                    "note": "Prije masovno odobreno. Citat strojno potvrden u registriranoj snimci; vrijednost i "
                            "citat procitao agent po nalogu vlasnika. Covjek izvor nije pojedinacno citao.",
                })
        if dirnuto and upisi:
            spremi(put, draft)
    if upisi and potvrdeno:
        spremi(LEDGER, ledger)
        manifest = ucitaj("data/manifest.json")
        next(m for m in manifest if m["name"] == "VERIFICATION_LEDGER")["entries"] = len(ledger)
        spremi("data/manifest.json", manifest)
    print(f"{'Upisano' if upisi else 'Za potvrdu'}: {potvrdeno}. Bez citata u izvoru: {odbijeno}.")
    return 1 if odbijeno else 0


if __name__ == "__main__":
    raise SystemExit(main())
