import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pagination import measure, pdf_pages, paginate


class PaginationTests(unittest.TestCase):
    def test_word_comment_column(self):
        for suffix, expected in [('     Commented [AB1]: bilješka', 'measured'),
                                 (' Commented [AB1]: tekst', 'unresolved')]:
            with patch('pagination.subprocess.check_output', return_value=(
                    'Uvod' + suffix + '\fZaključak\nDovoljno dug tekst zaključka.\f').encode()):
                self.assertEqual(pdf_pages('file.pdf')['status'], expected)

    def test_pdf(self):
        with patch("pagination.subprocess.check_output", return_value=(
                "Uvod ... 1\f1. Uvod\f2. Zaključak\nDovoljno dug tekst zaključka.\f"
                "Zadnja rečenica.\fLiteratura\nAutor i naslov\f").encode()):
            result = pdf_pages("file.pdf", "Word Online")
        self.assertEqual((result["start"], result["end"], result["pages"]), (2, 4, 3))
        self.assertEqual(result["totalPages"], 5)
        self.assertEqual(result["engine"], "Word Online")

    def test_ambiguous_or_empty(self):
        rows = [("Uvod", 1, 1), ("Zaključak", 4, 4)]
        self.assertEqual(measure(rows, 5, "test")["status"], "unresolved")
        rows += [("Dovoljno dug tekst zaključka.", 4, 4), ("Uvod", 5, 5)]
        self.assertEqual(measure(rows, 5, "test")["status"], "unresolved")

    def test_missing_export(self):
        self.assertEqual(paginate(Path(__file__), "word-online", Path(__file__).parent)["reason"],
                         "missing-export")
