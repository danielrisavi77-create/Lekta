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

Uz tekst modul daje i ono sto su skripte za naslovnice trebale od PyMuPDF-a:

    doc[i].width, doc[i].height      # dimenzije stranice u tockama
    doc[i].get_lines()               # linije s dominantnim fontom, velicinom, bold zastavicom i bbox-om
    doc[i].render_png(path, dpi)     # rasterizacija (pdfplumber -> pypdfium2, Apache-2.0/BSD)

open_pdf prima putanju ili bajtove PDF-a. Nista ne mijenja ni ne ocjenjuje sadrzaj.
"""

from __future__ import annotations

import io
import re
import os
import sys
from collections import Counter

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


_BOLD_HINTS = ("bold", "black", "heavy", "semibold", "demibold")


def _bold_font(fontname: str) -> bool:
    # pdfplumber ne izlaze FontDescriptor zastavice kao PyMuPDF; ime fonta ("...-Bold", "...BoldMT")
    # je jedini signal koji ostaje.
    low = (fontname or "").lower()
    return any(hint in low for hint in _BOLD_HINTS)


class PdfPage:
    def __init__(self, page: "pdfplumber.page.Page", key: "tuple[str, int] | None") -> None:
        self._page = page
        self._key = key

    @property
    def width(self) -> float:
        return float(self._page.width)

    @property
    def height(self) -> float:
        return float(self._page.height)

    def _extract_text(self) -> str:
        raw = self._page.extract_text(x_tolerance=X_TOLERANCE, use_text_flow=True) or ""
        return _CID.sub(_cid_to_char, raw)

    def get_text(self) -> str:
        if self._key is None:
            return self._extract_text()
        if self._key not in _text_cache:
            _text_cache[self._key] = self._extract_text()
        return _text_cache[self._key]

    def has_images(self) -> bool:
        if self._key is None:
            return bool(self._page.images)
        if self._key not in _image_cache:
            _image_cache[self._key] = bool(self._page.images)
        return _image_cache[self._key]

    def get_lines(self) -> list[dict]:
        """Linije stranice odozgo prema dolje: text, font, size, bold, bbox (x0, top, x1, bottom).

        Font i velicina su dominantni (po broju znakova) u liniji, kao `max(spans, key=len)` kod PyMuPDF-a.
        """
        lines = self._page.extract_text_lines(
            x_tolerance=X_TOLERANCE, return_chars=True, strip=True
        )
        out: list[dict] = []
        for line in lines:
            chars = [c for c in line.get("chars", []) if c.get("text", "").strip()]
            text = _CID.sub(_cid_to_char, line.get("text", "")).strip()
            if not chars or not text:
                continue
            font = Counter(c.get("fontname", "") for c in chars).most_common(1)[0][0]
            size = Counter(round(float(c.get("size", 0)), 2) for c in chars).most_common(1)[0][0]
            out.append({
                "text": text,
                "font": font,
                "size": size,
                "bold": _bold_font(font),
                "bbox": (float(line["x0"]), float(line["top"]), float(line["x1"]), float(line["bottom"])),
            })
        return out

    def render_png(self, path: str, dpi: int = 120) -> None:
        """Rasterizira stranicu u PNG (pdfplumber koristi pypdfium2)."""
        self._page.to_image(resolution=dpi).save(str(path), format="PNG")


class PdfDocument:
    def __init__(self, source: "str | bytes") -> None:
        if isinstance(source, (bytes, bytearray)):
            # Bajtovi nemaju putanju, pa se kes stranica ne koristi.
            self._path = None
            self._pdf = pdfplumber.open(io.BytesIO(bytes(source)))
        else:
            self._path = str(source)
            self._pdf = pdfplumber.open(source)
        self.page_count = len(self._pdf.pages)

    def __getitem__(self, index: int) -> PdfPage:
        key = None if self._path is None else (self._path, index)
        return PdfPage(self._pdf.pages[index], key)

    def __iter__(self):
        for index in range(self.page_count):
            yield self[index]

    def close(self) -> None:
        self._pdf.close()

    def __enter__(self) -> "PdfDocument":
        return self

    def __exit__(self, *_exc) -> None:
        self.close()


class _TextPage:
    def __init__(self, text: str) -> None:
        self._text = text

    def get_text(self) -> str:
        return self._text

    def has_images(self) -> bool:
        return False


class TextDocument:
    """Tekst sluzbenog dokumenta umjesto datoteke; stranice dijeli `\\f`, pa broj stranice ostaje isti."""

    def __init__(self, path: str) -> None:
        with open(path, encoding="utf-8", newline="") as fh:
            self._pages = fh.read().split("\f")
        self.page_count = len(self._pages)

    def __getitem__(self, index: int) -> _TextPage:
        return _TextPage(self._pages[index])

    def __iter__(self):
        return (self[i] for i in range(self.page_count))

    def close(self) -> None:
        pass

    def __enter__(self) -> "TextDocument":
        return self

    def __exit__(self, *_exc) -> None:
        pass


def domestic_documents(mapa: str) -> "list[str]":
    """PDF-ovi i tekstovi koji ih zamjenjuju u `mapa`; bez OCR pratitelja i stranih ustanova."""
    return sorted(
        os.path.join(d, f)
        for d, _, fs in os.walk(mapa)
        if not os.path.basename(d).startswith("svijet-")
        for f in fs
        if f.lower().endswith((".pdf", ".txt")) and not f.endswith("ocr.txt")
    )


def open_pdf(source: "str | bytes") -> "PdfDocument | TextDocument":
    if isinstance(source, str) and source.lower().endswith(".txt"):
        return TextDocument(source)
    return PdfDocument(source)


# --- SAMOPROVJERA --------------------------------------------------------------------------------
# Izravan signal za ovaj mehanizam: sidra nad STVARNIM snapshotima koja su motivirala postavke gore.
# Svako sidro ima negativnu kontrolu koja ga obara (zadane postavke pdfplumbera ili izgubljena
# dijakritika), pa zeleno ne moze znaciti da se nista ne trazi.
#   python scripts/lib/pdf_text.py --selftest

def _squash(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def selftest() -> int:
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
