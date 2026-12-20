"""Integracijski test PDF puta sa stvarnim pdfplumberom i pdf2docx-om (pregled na #278).

Postojeci test_pipeline.py mockira pdf_text i pdf_to_docx, pa zelena provjera ne potvrdjuje
konverziju: upstream (PyMuPDF/pdf2docx #357) je pdf2docx 0.5.8 uz PyMuPDF >= 1.26.5 davao DOCX
od 0 bajtova. Ovdje se nista ne mockira. PDF-ovi su sinteticki i generiraju se u testu
iz sirovih bajtova (bez PyMuPDF-a, AGPL; issue #210), bez ijednog stvarnog rada.
Napomena: pdf2docx sam povlaci PyMuPDF kao tranzitivnu ovisnost; vidi izvjesce uz #210.
"""
from __future__ import annotations

import importlib.util
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

PIPELINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PIPELINE / "scripts"))


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(module)
    return module


lib = load("pipeline_lib_pdf", PIPELINE / "lib.py")
extract_documents = load("extract_documents_pdf", PIPELINE / "scripts" / "extract_documents.py")

OCEKIVANO = "Lekta integracijski PDF 2026"


def _pdf_iz_sadrzaja(sadrzaj: str) -> bytes:
    """Najmanji valjani jednostranicni PDF (A4, Helvetica) iz sadrzajnog toka; bez vanjskih biblioteka."""
    tijelo = sadrzaj.encode("latin-1")
    objekti = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(tijelo) + tijelo + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    izlaz = bytearray(b"%PDF-1.4\n")
    pomaci = []
    for broj, objekt in enumerate(objekti, start=1):
        pomaci.append(len(izlaz))
        izlaz += b"%d 0 obj\n" % broj + objekt + b"\nendobj\n"
    xref = len(izlaz)
    izlaz += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objekti) + 1)
    for pomak in pomaci:
        izlaz += b"%010d 00000 n \n" % pomak
    izlaz += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objekti) + 1, xref)
    return bytes(izlaz)


def tekstni_pdf(path: Path) -> None:
    # Okvir i crta: pdf2docx tada prolazi i kroz obradu oblika (upstream #357 je padao u Rect.get_area).
    # Koordinate PDF-a idu od donjeg ruba (A4 visina 842 pt).
    sadrzaj = "\n".join([
        f"BT /F1 12 Tf 72 770 Td ({OCEKIVANO}) Tj ET",
        "BT /F1 12 Tf 72 742 Td (Drugi redak sinteticke stranice.) Tj ET",
        "0.8 g 72 642 228 80 re f",
        "0 G 72 642 228 80 re S",
        "72 622 m 400 622 l S",
        "0 g BT /F1 11 Tf 80 682 Td (Tekst u okviru) Tj ET",
    ])
    path.write_bytes(_pdf_iz_sadrzaja(sadrzaj))


def pdf_bez_tekstnog_sloja(path: Path) -> None:
    """Stranica samo s vektorskim crtezom: kao skenirani rad bez OCR sloja."""
    path.write_bytes(_pdf_iz_sadrzaja("0.5 g 72 642 228 128 re f\n0 G 72 642 228 128 re S"))


class PdfIntegrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.docx_dir = self.root / "docx"

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def record(self, pdf: Path, convert: bool) -> dict:
        manifest = self.root / "manifest.jsonl"
        lib.write_jsonl(manifest, [{"id": pdf.stem, "_localPath": str(pdf)}])
        return list(extract_documents.records(manifest, self.docx_dir, convert))[0]

    def test_pdf_text_izvlaci_ocekivani_niz(self):
        pdf = self.root / "tekst.pdf"
        tekstni_pdf(pdf)
        self.assertIn(OCEKIVANO, extract_documents.pdf_text(pdf))

    def test_pdf_to_docx_daje_otvoriv_nenulti_docx_s_tekstom(self):
        pdf = self.root / "tekst.pdf"
        tekstni_pdf(pdf)
        target = extract_documents.pdf_to_docx(pdf, self.docx_dir, "tekst")
        self.assertIsNotNone(target)
        assert target is not None
        self.assertGreater(target.stat().st_size, 0)
        with zipfile.ZipFile(target) as package:
            self.assertIsNone(package.testzip())
            document_xml = package.read("word/document.xml").decode("utf-8")
        self.assertIn("Lekta", document_xml)
        self.assertIn(OCEKIVANO, extract_documents.docx_text(target))

    def test_records_s_konverzijom_je_ready_i_pokazuje_na_docx(self):
        pdf = self.root / "tekst.pdf"
        tekstni_pdf(pdf)
        record = self.record(pdf, convert=True)
        self.assertEqual(record["extractionStatus"], "ok")
        self.assertEqual(record["analysisStatus"], "ready")
        docx = Path(record["_analysisDocxPath"])
        self.assertTrue(docx.is_file())
        self.assertGreater(docx.stat().st_size, 0)

    def test_convert_pdf_false_preskace_konverziju(self):
        pdf = self.root / "tekst.pdf"
        tekstni_pdf(pdf)
        record = self.record(pdf, convert=False)
        self.assertEqual(record["extractionStatus"], "ok")
        self.assertEqual(record["analysisStatus"], "conversion_not_requested")
        self.assertNotIn("_analysisDocxPath", record)
        self.assertFalse(self.docx_dir.exists() and any(self.docx_dir.iterdir()))

    def test_pdf_bez_tekstnog_sloja_trazi_ocr_bez_iznimke(self):
        pdf = self.root / "sken.pdf"
        pdf_bez_tekstnog_sloja(pdf)
        self.assertEqual(extract_documents.pdf_text(pdf).strip(), "")
        record = self.record(pdf, convert=True)
        self.assertEqual(record["extractedText"].strip(), "")
        self.assertEqual(record["extractionStatus"], "ocr_required")
        self.assertEqual(record["analysisStatus"], "ocr_required")
        self.assertNotIn("extractionError", record)
        self.assertNotIn("_analysisDocxPath", record)


if __name__ == "__main__":
    unittest.main()
