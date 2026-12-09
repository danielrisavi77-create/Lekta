"""
Zajednicka ekstrakcija teksta iz PDF-a nad pdfplumber/pdfminer.six (MIT), umjesto PyMuPDF-a (AGPL-3.0).

Zasto: issue #210 (DAN-17). PyMuPDF je AGPL ili komercijalna Artifex licenca; svako premjestanje
skripte u servis ili isporuceni alat aktiviralo bi obveze. pdfplumber i pdfminer.six su MIT.

Sucelje je namjerno uzano i nalikuje onome sto su skripte vec koristile:

    from pdf_text import open_pdf

    with open_pdf(path) as doc:
        doc.page_count
        doc[i].get_text()        # tekstualni sloj stranice, bez OCR-a
        doc[i].has_images()      # stranica nosi umetnutu sliku (skenirana stranica)

Ovo je samo ekstrakcija TEKSTA. Rasterizacija i fontovi po rasponu ostaju izvan modula.
Nista ne mijenja ni ne ocjenjuje sadrzaj.
"""

from __future__ import annotations

import re
import sys

try:
    import pdfplumber
except ImportError:  # pragma: no cover
    print("pdfplumber nije instaliran: pip install pdfplumber==0.11.10", file=sys.stderr)
    raise SystemExit(1)


# Manji x_tolerance od zadanih 3: pdfplumber inace spaja rijeci razdvojene uskim razmakom
# ("obostrano poravnat" -> "obostranoporavnat"), pa bi doslovni citat pao na sidru. Izmjereno nad
# data/sources (vidi PR): s 1.5 nestaje jedini razlikovni nalaz prema PyMuPDF-u (vguk-smjernice-2026).
X_TOLERANCE = 1.5

# use_text_flow: redoslijed iz sadrzajnog toka PDF-a (kao PyMuPDF), ne sortiranje po y/x. Bez toga se
# retci iz susjednih stupaca/popisa preplicu i viserecnicni citat pada na sidru. Izmjereno na uzorku od
# 468 stranica: identican niz rijeci kao PyMuPDF na 430, a bez toga na 112.

# Glif bez ToUnicode mape pdfminer zapisuje kao literal "(cid:254)", a PyMuPDF kao znak s tim kodom
# (chr(254), chr(1) za oznaku popisa). Isto se radi ovdje, da se tekst ne razlikuje od dosadasnjeg
# (inace "(cid:1)" ulazi u citate umjesto upravljackog znaka koji normalizacija odbacuje).
_CID = re.compile(r"\(cid:(\d+)\)")


def _cid_to_char(match: "re.Match[str]") -> str:
    code = int(match.group(1))
    return chr(code) if code < 0x110000 else match.group(0)


# Ista stranica se u jednom pokretanju cita vise puta (sidro, odricaj, skenirane stranice);
# pdfplumber je znatno sporiji od PyMuPDF-a, pa se rezultat pamti po (putanja, stranica).
_text_cache: dict[tuple[str, int], str] = {}
_image_cache: dict[tuple[str, int], bool] = {}


class PdfPage:
    def __init__(self, page: "pdfplumber.page.Page", key: tuple[str, int]) -> None:
        self._page = page
        self._key = key

    def get_text(self) -> str:
        if self._key not in _text_cache:
            raw = self._page.extract_text(x_tolerance=X_TOLERANCE, use_text_flow=True) or ""
            _text_cache[self._key] = _CID.sub(_cid_to_char, raw)
        return _text_cache[self._key]

    def has_images(self) -> bool:
        if self._key not in _image_cache:
            _image_cache[self._key] = bool(self._page.images)
        return _image_cache[self._key]


class PdfDocument:
    def __init__(self, path: str) -> None:
        self._path = str(path)
        self._pdf = pdfplumber.open(path)
        self.page_count = len(self._pdf.pages)

    def __getitem__(self, index: int) -> PdfPage:
        return PdfPage(self._pdf.pages[index], (self._path, index))

    def __iter__(self):
        for index in range(self.page_count):
            yield self[index]

    def close(self) -> None:
        self._pdf.close()

    def __enter__(self) -> "PdfDocument":
        return self

    def __exit__(self, *_exc) -> None:
        self.close()


def open_pdf(path: str) -> PdfDocument:
    return PdfDocument(path)


# --- SAMOPROVJERA --------------------------------------------------------------------------------
# Izravan signal za ovaj mehanizam: sidra nad STVARNIM snapshotima koja su motivirala postavke gore.
# Svako sidro ima negativnu kontrolu koja ga obara (zadane postavke pdfplumbera ili izgubljena
# dijakritika), pa zeleno ne moze znaciti da se nista ne trazi.
#   python scripts/lib/pdf_text.py --selftest

def _squash(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def selftest() -> int:
    import os
    import unicodedata

    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
    cases = [
        # (snapshot, stranica 1-based, doslovno sidro, sto ga obara)
        ("data/sources/vguk/vguk-smjernice-2026.pdf", 9, "prored - 1,5 - tekst obostrano poravnat, a razmak prije i poslije 0 pt", "default"),
        ("data/sources/unizd/unizd-turizam-upute.pdf", None, "Završni rad treba sadržavati sljedeće cjeline: \x01 Sadržaj \x01 Uvod", "diacritics"),
    ]
    failures = 0
    for rel, page, anchor, breaker in cases:
        path = os.path.join(root, rel)
        with open_pdf(path) as doc:
            pages = [page - 1] if page else list(range(doc.page_count))
            text = _squash(" ".join(doc[i].get_text() for i in pages))
            if breaker == "default":
                with pdfplumber.open(path) as raw:
                    broken = _squash(" ".join((raw.pages[i].extract_text() or "") for i in pages))
            else:
                broken = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
        # Sidro se mora nalaziti u sluzbenom izlazu, a NE u pokvarenom (negativna kontrola grize).
        if anchor not in text:
            failures += 1
            print(f"  PROMASAJ sidro se ne nalazi: {rel}: {anchor[:60]}")
        if anchor in broken:
            failures += 1
            print(f"  PROMASAJ negativna kontrola ne grize ({breaker}): {rel}")
    print(f"pdf_text samoprovjera: {len(cases)} sidra, promasaja: {failures}")
    return failures


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        raise SystemExit(1 if selftest() else 0)
    print("Upotreba: python scripts/lib/pdf_text.py --selftest", file=sys.stderr)
    raise SystemExit(2)
