#!/usr/bin/env python3
"""Discover PDF/DOCX files and emit an internal manifest."""
from __future__ import annotations

import argparse
from pathlib import Path

from training_pipeline_bootstrap import add_pipeline_to_path

add_pipeline_to_path()
from lib import hash_file, write_jsonl  # noqa: E402

EXTENSIONS = {".pdf", ".docx"}
SKIP_PARTS = {".git", "node_modules", "dist", "artifacts", "training-pipeline"}
SKIP_PREFIXES = (("data", "sources"), ("tests", "fixtures"))


def is_skipped(relative_path: Path) -> bool:
    parts = relative_path.parts
    return any(part in SKIP_PARTS for part in parts) or any(
        parts[: len(prefix)] == prefix for prefix in SKIP_PREFIXES
    )


def discover(roots: list[Path], limit: int, max_documents: int | None = None, docx_only: bool = False):
    discovered = 0
    for root in roots:
        if not root.exists():
            continue
        repository = root.name.replace("__", "/")
        for path in sorted(root.rglob("*")):
            if not path.is_file() or path.suffix.lower() not in EXTENSIONS:
                continue
            if docx_only and path.suffix.lower() != ".docx":
                continue
            if is_skipped(path.relative_to(root)):
                continue
            size = path.stat().st_size
            if size > limit:
                continue
            digest = hash_file(path)
            yield {
                "id": digest[:24],
                "repository": repository,
                "relativePath": path.relative_to(root).as_posix(),
                "extension": path.suffix.lower(),
                "sizeBytes": size,
                "sha256": digest,
                "reviewStatus": "pending",
                "_localPath": str(path.resolve()),
            }
            discovered += 1
            if max_documents is not None and discovered >= max_documents:
                return


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--roots", nargs="+", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--max-file-size-mb", type=int, default=50)
    parser.add_argument("--max-documents", type=int)
    parser.add_argument("--docx-only", action="store_true")
    args = parser.parse_args()
    if args.max_documents is not None and not 1 <= args.max_documents <= 50:
        parser.error("--max-documents must be between 1 and 50")
    count = write_jsonl(
        args.out,
        discover(args.roots, args.max_file_size_mb * 1024 * 1024, args.max_documents, args.docx_only),
    )
    print(f"Discovered {count} documents")


if __name__ == "__main__":
    main()
