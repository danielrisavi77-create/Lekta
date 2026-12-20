#!/usr/bin/env python3
"""Extract text and optionally create DOCX working copies from PDFs."""
from __future__ import annotations

import argparse
from pathlib import Path

from training_pipeline_bootstrap import add_pipeline_to_path

add_pipeline_to_path()
from lib import read_jsonl, write_jsonl  # noqa: E402


def pdf_text(path: Path) -> str:
    import pdfplumber

    # pdfplumber/pdfminer.six (MIT) umjesto PyMuPDF-a (AGPL-3.0), issue #210.
    # Iste postavke kao scripts/lib/pdf_text.py (izmjereno: znakovna podudarnost s PyMuPDF-om 99,9 % umjesto 99,1 %).
    with pdfplumber.open(path) as document:
        return "\n".join(
            (page.extract_text(x_tolerance=1.5, use_text_flow=True) or "") for page in document.pages
        )


def docx_text(path: Path) -> str:
    from docx import Document

    document = Document(path)
    parts = [paragraph.text for paragraph in document.paragraphs]
    for table in document.tables:
        for row in table.rows:
            parts.append("\t".join(cell.text for cell in row.cells))
    return "\n".join(parts)


def pdf_to_docx(path: Path, output_dir: Path, document_id: str) -> Path | None:
    try:
        from pdf2docx import Converter
    except ImportError:
        return None
    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / f"{document_id}.docx"
    converter = Converter(str(path))
    try:
        converter.convert(str(target))
    finally:
        converter.close()
    return target if target.exists() else None


def records(input_path: Path, docx_dir: Path, convert_pdf: bool):
    for record in read_jsonl(input_path):
        path = Path(record["_localPath"])
        is_pdf = path.suffix.lower() == ".pdf"
        try:
            extracted = pdf_text(path) if is_pdf else docx_text(path)
            record["extractedText"] = extracted
            record["extractionStatus"] = "ocr_required" if is_pdf and not extracted.strip() else "ok"
        except Exception as exc:
            record["extractionStatus"] = "error"
            record["extractionError"] = type(exc).__name__
            record["analysisStatus"] = "extraction_error"
            yield record
            continue

        if not is_pdf:
            record["_analysisDocxPath"] = str(path)
            record["analysisStatus"] = "ready"
        elif not extracted.strip():
            record["analysisStatus"] = "ocr_required"
        elif not convert_pdf:
            record["analysisStatus"] = "conversion_not_requested"
        else:
            try:
                converted = pdf_to_docx(path, docx_dir, record["id"])
                if converted:
                    record["_analysisDocxPath"] = str(converted)
                    record["analysisStatus"] = "ready"
                else:
                    record["analysisStatus"] = "conversion_failed"
            except Exception as exc:
                record["analysisStatus"] = "conversion_error"
                record["conversionError"] = type(exc).__name__
        yield record


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--docx-dir", required=True, type=Path)
    parser.add_argument("--convert-pdf", action="store_true")
    args = parser.parse_args()
    count = write_jsonl(args.output, records(args.manifest, args.docx_dir, args.convert_pdf))
    print(f"Extracted {count} documents")


if __name__ == "__main__":
    main()
