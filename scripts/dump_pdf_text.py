"""Privremeni pomocnik: ispis teksta PDF-a po stranicama, za pilot s agentima."""
import io
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
from pdf_text import open_pdf  # noqa: E402  (pdfplumber, MIT; vidi scripts/lib/pdf_text.py)

src = sys.argv[1]
out = sys.argv[2]
doc = open_pdf(src)
parts = []
for index, page in enumerate(doc):
    text = page.get_text().strip()
    if text:
        parts.append("===== STRANICA " + str(index + 1) + " =====\n" + text)
doc.close()
io.open(out, "w", encoding="utf-8", newline="\n").write("\n\n".join(parts))
print("zapisano:", out, os.path.getsize(out), "bajtova")
