"""Measure physical pages in a local layout engine, never infer them from word counts."""
import re
import subprocess
import tempfile
from pathlib import Path

HEADING = re.compile(r"^(?:\d+\.?\s*)?(uvod|introduction|zaključak|conclusion|literatura|bibliografija|popis (?:literature|kratica|slika|tablica)|prilozi|sažetak|references|bibliography|appendix)$", re.I)


def measure(rows, total, engine):
    """Rows are (text, first physical page, last physical page) in reading order."""
    headings = [(i, m[1].lower()) for i, (text, _, _) in enumerate(rows)
                if (m := HEADING.fullmatch(text.strip()))]
    starts = [i for i, name in headings if name in ('uvod', 'introduction')]
    result = dict(engine=engine, totalPages=total, status='unresolved')
    if len(starts) != 1:
        return result
    start = starts[0]
    ends = [i for i, name in headings if i > start and name in ('zaključak', 'conclusion')]
    if len(ends) != 1:
        return result
    conclusion = ends[0]
    stop = next((i for i, _ in headings if i > conclusion), len(rows))
    content = [row for row in rows[conclusion + 1:stop] if re.search(r'[a-zA-ZčćžšđČĆŽŠĐ]', row[0])]
    if not content or not any(len(row[0].strip()) >= 20 for row in content):
        return result
    first, last = rows[start][1], content[-1][2]
    if not 1 <= first <= rows[conclusion][1] <= last <= total:
        return result
    return dict(result, status='measured', start=first, conclusion=rows[conclusion][1],
                end=last, pages=last-first+1)


def word(path):
    # Separate instance. wdActiveEndPageNumber (3) ignores section numbering restarts.
    import win32com.client
    app = win32com.client.DispatchEx('Word.Application')
    document = None
    original_links = app.Options.UpdateLinksAtOpen
    try:
        app.Visible = False
        app.DisplayAlerts = 0
        app.AutomationSecurity = 3
        app.Options.UpdateLinksAtOpen = False
        document = app.Documents.Open(str(path.resolve()), ConfirmConversions=False,
                                      ReadOnly=True, AddToRecentFiles=False, Visible=False)
        document.Repaginate()
        rows = []
        for paragraph in document.Paragraphs:
            span = paragraph.Range
            text = span.Text.strip()
            if not text or '\t' in text or not re.search(r'[a-zA-ZčćžšđČĆŽŠĐ]', text):
                continue
            start = document.Range(span.Start, span.Start).Information(3)
            end = max(span.Start, span.End-2)
            rows.append((text, start, document.Range(end, end).Information(3)))
        return measure(rows, document.ComputeStatistics(2), 'Microsoft Word')
    finally:
        try:
            if document is not None:
                document.Close(0)
        finally:
            try:
                app.Options.UpdateLinksAtOpen = original_links
            finally:
                app.Quit(0)


def pdf_pages(pdf, engine="LibreOffice PDF"):
    text = subprocess.check_output(['pdftotext', '-layout', str(pdf), '-'], timeout=60).decode()
    pages = text.removesuffix('\f').split('\f')
    # Word exports can place review balloons in a separate column on the same line.
    def body_column(line):
        return re.split(r"\s{4,}(?:Commented|Komentar) \[[^\]]{1,32}\]:", line, maxsplit=1)[0]
    rows = [(body_column(line), n, n) for n, page in enumerate(pages, 1) for line in page.splitlines()]
    return measure(rows, len(pages), engine)


def paginate(path, engine, word_online_dir=None):
    try:
        if engine == 'word-online':
            import hashlib
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            pdf = word_online_dir / (digest + '.pdf')
            if not pdf.is_file():
                return dict(engine=engine, status='unavailable', reason='missing-export')
            return pdf_pages(pdf, 'Microsoft Word Online PDF')
        if engine == 'word':
            return word(path)
        if engine != 'libreoffice':
            raise ValueError('unknown pagination engine')
        with tempfile.TemporaryDirectory() as tmp:
            profile = (Path(tmp) / 'profile').as_uri()
            subprocess.run(['soffice', '-env:UserInstallation=' + profile, '--headless',
                            '--convert-to', 'pdf', '--outdir', tmp, str(path.resolve())],
                           timeout=120, check=True, capture_output=True)
            return pdf_pages(Path(tmp) / (path.stem + '.pdf'))
    except Exception as error:
        return dict(engine=engine, status='unavailable', reason=type(error).__name__)
