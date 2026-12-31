import io, unittest, zipfile
import crawler

class TestCrawler(unittest.TestCase):
    def test_score(self):
        self.assertGreater(crawler.score_url(
            "https://www.fri.uni-lj.si/x/Navodila_za_magistrsk.pdf"), 6)
        self.assertLess(crawler.score_url(
            "https://www.fri.uni-lj.si/novice/urnik.pdf"), 6)
        self.assertGreater(crawler.score_url("https://fe.uni-lj.si/predloga.docx"),
                           crawler.score_url("https://fe.uni-lj.si/predloga.pdf"))

    def test_same_domain(self):
        self.assertTrue(crawler.same_domain("https://www.ef.uni-lj.si/a.pdf", "ef.uni-lj.si"))
        self.assertFalse(crawler.same_domain("https://mojadiploma.com/a.pdf", "ef.uni-lj.si"))

    def test_extract_rules(self):
        pages = ["Besedilo je napisano s pisavo Calibri 12 pt, prored 1,5. "
                 "Robovi so 30 mm zgoraj. Povzetek obsega največ 200 besed. "
                 "Citiranje je po slogu APA. Delo obsega 40 do 60 strani."]
        rules = crawler.extract_rules(pages, "https://x.si/a.pdf", "abc123")
        kinds = {r["pravilo"] for r in rules}
        self.assertTrue({"pismo", "prored", "margina", "citiranje",
                         "opseg_stranica"} <= kinds)
        for r in rules:
            self.assertEqual(r["stranica"], 1)
            self.assertTrue(r["citat"])

    def test_unknown_stays_unknown(self):
        self.assertEqual(crawler.extract_rules(["Ni pravil tukaj."],
                                               "https://x.si", "h"), [])

    def test_docx_info(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("word/document.xml",
                       '<w:document><w:pgMar w:top="1701" w:bottom="1701" '
                       'w:left="1985" w:right="1418"/>'
                       '<w:rFonts w:ascii="Calibri"/><w:sz w:val="24"/>'
                       '<w:spacing w:line="360"/></w:document>')
        info, pages = crawler.docx_info(buf.getvalue())
        self.assertEqual(info["margine_mm"]["gore"], 30.0)
        self.assertIn("Calibri", info["pisma"])
        self.assertIn(12.0, info["velicine_pt"])
        self.assertIn(1.5, info["prored"])

    def test_links(self):
        body = b'<a href="/docs/pravilnik-zakljucno-delo.pdf">Pravilnik</a>'
        links = crawler.extract_links(body, "https://www.fdv.uni-lj.si/")
        self.assertEqual(links[0][0],
                         "https://www.fdv.uni-lj.si/docs/pravilnik-zakljucno-delo.pdf")

if __name__ == "__main__":
    unittest.main()
