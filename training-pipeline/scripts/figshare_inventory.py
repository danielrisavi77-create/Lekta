"""List thesis DOCX candidates without downloading documents or granting build rights."""
import argparse
import json
import re
import time
from pathlib import Path
from urllib.request import urlopen

API = "https://api.figshare.com/v2/articles"
EXCLUDE = re.compile(r"appendi[xc]|supplement|questionnaire|template|consent|supporting|survey|prilog|upitnik|predlo[zž]ak", re.I)


def fetch(path):
    with urlopen(API + path, timeout=25) as response:
        return json.load(response)


def inventory(pages, get=fetch):
    seen = set()
    report = {"records": 0, "missingFileLists": 0, "pdfFiles": 0, "docxFiles": 0, "candidates": []}
    for page in range(1, pages + 1):
        suffix = "" if page == 1 else f"&page={page}"
        records = get("?item_type=8&page_size=100" + suffix)
        for row in records:
            article = int(row["id"])
            if row["defined_type"] != 8 or article in seen:
                continue
            seen.add(article)
            report["records"] += 1
            if get is fetch:
                time.sleep(0.25)
            item = get(f"/{article}")
            if item["id"] != article or item["defined_type"] != 8:
                raise ValueError("Unexpected Figshare record")
            if not isinstance(item.get("files"), list):
                report["missingFileLists"] += 1
                continue
            for file in item["files"]:
                name = file["name"].lower()
                if name.endswith(".pdf"):
                    report["pdfFiles"] += 1
                if not name.endswith(".docx"):
                    continue
                report["docxFiles"] += 1
                if (not item.get("is_public") or item.get("is_embargoed") or item.get("download_disabled")
                        or file.get("is_link_only") or EXCLUDE.search(name) or EXCLUDE.search(item["title"])):
                    continue
                report["candidates"].append({
                    "record": f"{API}/{article}", "fileId": file["id"], "doi": item.get("doi"),
                    "license": item.get("license"), "rights": "review-required",
                })
        if len(records) < 100:
            break
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pages", type=int, default=1, choices=range(1, 11))
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = inventory(args.pages)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"{result['records']} records, {len(result['candidates'])} candidates for review")
