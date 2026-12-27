"""Zamjenjuje spremljene hrvatske sluzbene dokumente njihovim tekstom (odluka vlasnika 27. 12. 2026.).

    python scripts/izvori_u_tekst.py [--ostavi <id> ...]

U repozitoriju ostaju tekst po stranicama, poveznica na original i sha256 originala. Tekst cita ISTI
citac kojim revizija provjerava bodovane citate, pa se nista ne usporeduje s drugim citanjem.

Cijela ostaje datoteka koja je vise od teksta ili ciji se citati bez nje ne mogu provjeriti:
  - bez citljivog teksta (sken bez prijepisa),
  - predlozak ciji citat opisuje XML paketa,
  - ona koju kod ili test cita kao datoteku,
  - ona kojoj revizija bodovanih citata (scripts/audit_scored_quotes.py) nakon zamjene da drugaciji ishod.
Strane dokumente zamjenjuje scripts/svijet/tekst.mts.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from collections import defaultdict
from typing import Callable
from concurrent.futures import ProcessPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import audit_scored_quotes as revizija  # noqa: E402

REGISTAR = os.path.join(ROOT, "data", "sources", "source-registry.json")
VRSTE = (".pdf", ".doc", ".docx")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def tekst_dokumenta(rel: str) -> tuple[str, str, dict[str, bool]]:
    """Putanja, tekst po stranicama i oznake originala: stranice koje su samo slika, tekst iz OCR pratitelja."""
    path = os.path.join(ROOT, rel)
    if rel.lower().endswith(".pdf"):
        doc = revizija.vrc.open_pdf(path)
        try:
            stranice = [doc[i].get_text().replace("\f", " ") for i in range(doc.page_count)]
        finally:
            doc.close()
        # Znak koji UTF-8 ne moze zapisati nije tekst nego ostatak osteceno zapisanog fonta.
        tekst = "\f".join(stranice).encode("utf-8", "replace").decode("utf-8")
        prijepis = "" if tekst.replace("\f", " ").strip() else revizija.ocr_sidecar(path)
        return rel, prijepis or tekst, {**({"scannedPages": True} if revizija.has_scanned_pages(rel) else {}), **({"ocr": True} if prijepis else {})}
    return rel, revizija.docx_text(path) if rel.lower().endswith(".docx") else revizija.doc97_text(path), {}


def koristeni_kao_datoteka() -> Callable[[str], bool]:
    """Otvara li kod dokument po putanji, i kad je ime slozeno od dijelova (`a-${vrsta}.docx`); jednokratni generatori profila samo je zapisuju."""
    datoteke = subprocess.run(["git", "ls-files", "src", "scripts", "tests", ".github"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
    jednokratni = ("scripts/gen-", "scripts/seed-", "scripts/add-")
    out = []
    for f in datoteke:
        if f.startswith(jednokratni) or not f.endswith((".ts", ".mts", ".mjs", ".js", ".py", ".yml")):
            continue
        with open(os.path.join(ROOT, f), encoding="utf-8", errors="replace") as fh:
            out.append(fh.read())
    kod = "\n".join(out)
    slozena = [re.compile(re.sub(r"\\\$\\\{.*?\\\}", ".+", re.escape(m))) for m in re.findall(r"[\w.-]*\$\{\w+\}[\w.${}-]*\.(?:pdf|docx?)\b", kod) if len(re.sub(r"\$\{\w+\}", "", m)) > 12]
    return lambda ime: ime in kod or any(r.fullmatch(ime) for r in slozena)


def ishod() -> dict[str, list]:
    """Ishod revizije po izvoru; putanja se izostavlja jer se zamjenom mijenja samo ona."""
    with tempfile.TemporaryDirectory() as mapa:
        put = os.path.join(mapa, "revizija.json")
        subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "audit_scored_quotes.py"), "--json", put], cwd=ROOT, check=True, capture_output=True)
        with open(put, encoding="utf-8") as fh:
            nalazi = json.load(fh)
    po: dict[str, list] = defaultdict(list)
    for vrsta in ("findings", "unverifiable"):
        for r in nalazi[vrsta]:
            po[r["sourceId"]].append((vrsta, r["ruleId"], json.dumps({k: v for k, v in r.items() if k != "snapshot"}, sort_keys=True)))
    return {k: sorted(v) for k, v in po.items()}


def main() -> None:
    ostavi = set(sys.argv[sys.argv.index("--ostavi") + 1:]) if "--ostavi" in sys.argv else set()
    with open(REGISTAR, encoding="utf-8") as fh:
        registar = json.load(fh)
    po_putu: dict[str, list[dict]] = defaultdict(list)
    for s in registar:
        rel = s.get("snapshotPath") or ""
        if rel.lower().endswith(VRSTE) and not rel.startswith("data/sources/svijet-"):
            po_putu[rel].append(s)
    predlosci = {r["entry"].get("sourceId") for r in revizija.collect_scored() if revizija.TEMPLATE_XML_QUOTE.search(r["entry"].get("quote") or "")}
    kod = koristeni_kao_datoteka()
    razlozi: dict[str, str] = {}
    for rel, izvori in po_putu.items():
        ids = {s["id"] for s in izvori}
        if ids & ostavi:
            razlozi[rel] = "zadan rucno"
        elif ids & predlosci:
            razlozi[rel] = "predlozak"
        elif kod(os.path.basename(rel)):
            razlozi[rel] = "kod ga cita kao datoteku"

    prije = ishod()
    with ProcessPoolExecutor() as radnici:
        procitano = list(radnici.map(tekst_dokumenta, [r for r in po_putu if r not in razlozi], chunksize=2))
    staro: dict[str, bytes] = {}
    for rel, tekst, oznake in procitano:
        novi = os.path.splitext(rel)[0] + ".txt"
        if not revizija.squash(tekst.replace("\f", " ")):
            razlozi[rel] = "nema citljivog teksta"
            continue
        if os.path.exists(os.path.join(ROOT, novi)):
            razlozi[rel] = f"{novi} vec postoji"
            continue
        with open(os.path.join(ROOT, rel), "rb") as fh:
            bajtovi = fh.read()
        for s in po_putu[rel]:
            if s["snapshotHash"] != sha256(bajtovi):
                raise SystemExit(f"{s['id']}: datoteka ne odgovara sha256 iz registra")
        zapis = tekst.encode("utf-8")
        with open(os.path.join(ROOT, novi), "wb") as fh:
            fh.write(zapis)
        os.remove(os.path.join(ROOT, rel))
        staro[rel] = bajtovi
        for s in po_putu[rel]:
            s.update(snapshotPath=novi, snapshotHash=sha256(zapis), original={"type": os.path.splitext(rel)[1][1:].lower(), "hash": sha256(bajtovi), **oznake})

    def spremi() -> None:
        with open(REGISTAR, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(registar, fh, ensure_ascii=False, indent=2)
            fh.write("\n")

    spremi()
    poslije = ishod()
    for rel in list(staro):
        if all(prije.get(s["id"], []) == poslije.get(s["id"], []) for s in po_putu[rel]):
            continue
        razlozi[rel] = "revizija citata daje drugi ishod"
        with open(os.path.join(ROOT, rel), "wb") as fh:
            fh.write(staro[rel])
        os.remove(os.path.join(ROOT, os.path.splitext(rel)[0] + ".txt"))
        for s in po_putu[rel]:
            s["snapshotPath"], s["snapshotHash"] = rel, s.pop("original")["hash"]
        del staro[rel]
    spremi()
    if ishod() != prije:
        raise SystemExit("revizija bodovanih citata nije ista kao prije zamjene")
    mb = sum(len(b) for b in staro.values()) / 1e6
    print(f"tekst umjesto datoteke: {len(staro)} dokumenata, {mb:.1f} MB; cijelih ostaje {len(razlozi)}")
    for rel, razlog in sorted(razlozi.items()):
        print(f"  {razlog}: {rel}")


if __name__ == "__main__":
    main()
