#!/usr/bin/env python3
"""Spaja sve out*/profili.json + ponovno izvlači pravila iz skinutih dokumenata
novim obrascima, nasljeđivanje krovnih (UM, NU), piše profili-slovenija-sve.json."""
import glob, hashlib, json, os, subprocess, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from crawler import extract_rules, pdf_pages, docx_info

BASE = Path(__file__).parent
CORE = {"pismo", "prored", "margina", "citiranje"}
RANK = {"nepoznato": 0, "partial": 1, "verified-oblik": 2}

def status_of(p):
    kinds = {r["pravilo"] for r in p.get("pravila", [])}
    if CORE <= kinds:
        return "verified-oblik"
    return "partial" if p.get("dokumenti") or p.get("pravila") else "nepoznato"

def main():
    configs = []
    for f in ["slovenija.json", "slovenija-ostali.json"]:
        configs += json.loads((BASE / f).read_text())["institutions"]
    profiles = {c["id"]: dict(id=c["id"], name=c["name"], domain=c["domain"],
                              dokumenti=[], pravila=[], status="nepoznato")
                for c in configs}
    # 1. svi profili iz out*
    for f in sorted(glob.glob(str(BASE / "out*" / "profili.json"))):
        try:
            data = json.loads(Path(f).read_text())
        except Exception:
            continue
        for p in data:
            if p["id"] not in profiles:
                continue
            cur = profiles[p["id"]]
            seen = {(r["pravilo"], r["vrijednost"], r["citat"][:80]) for r in cur["pravila"]}
            for r in p.get("pravila", []):
                k = (r["pravilo"], r["vrijednost"], r["citat"][:80])
                if k not in seen:
                    cur["pravila"].append(r); seen.add(k)
            urls = {d["url"] for d in cur["dokumenti"]}
            for d in p.get("dokumenti", []):
                if d["url"] not in urls:
                    cur["dokumenti"].append(d); urls.add(d["url"])
            for key in ("predlozak", "napomene"):
                if p.get(key):
                    cur.setdefault(key, []).extend(
                        x for x in p[key] if x not in cur.get(key, []))
    # 2. ponovno izvlačenje iz skinutih dokumenata, prefiks datoteke = ustanova
    ids = sorted(profiles, key=len, reverse=True)
    for path in sorted(glob.glob(str(BASE / "out*" / "dokumenti" / "*"))):
        name = Path(path).name
        inst = next((i for i in ids if name.startswith(i + "-")), None)
        if not inst:
            continue
        body = Path(path).read_bytes()
        if len(body) < 500:
            continue
        sha = hashlib.sha256(body).hexdigest()
        ext = Path(path).suffix.lower()
        pages, info = [], None
        if ext == ".pdf":
            pages = pdf_pages(body)
        elif ext in (".docx", ".doc"):
            info, pages = docx_info(body)
            if not any(p.strip() for p in pages):
                with tempfile.TemporaryDirectory() as td:
                    try:
                        subprocess.run(["libreoffice", "--headless", "--convert-to",
                                        "txt", "--outdir", td, path],
                                       capture_output=True, timeout=90)
                        txt = list(Path(td).glob("*.txt"))
                        if txt:
                            pages = [txt[0].read_text("utf-8", "ignore")]
                    except Exception:
                        pass
        cur = profiles[inst]
        url = next((d["url"] for d in cur["dokumenti"]
                    if d.get("hash", "").startswith(sha[:12])), f"datoteka:{name}")
        seen = {(r["pravilo"], r["vrijednost"], r["citat"][:80]) for r in cur["pravila"]}
        for r in extract_rules(pages, url, sha):
            k = (r["pravilo"], r["vrijednost"], r["citat"][:80])
            if k not in seen:
                cur["pravila"].append(r); seen.add(k)
        if info:
            extra = []
            if info["pisma"]:
                extra.append(("pismo", info["pisma"][0],
                              f"predloga DOCX, pismo iz XML-a: {info['pisma']}"))
            if info["margine_mm"]:
                extra.append(("margina", str(info["margine_mm"]),
                              f"predloga DOCX, margine mm iz XML-a: {info['margine_mm']}"))
            if info["prored"]:
                extra.append(("prored", str(info["prored"][0]),
                              f"predloga DOCX, prored iz XML-a: {info['prored']}"))
            for pravilo, vrijednost, citat in extra:
                k = (pravilo, vrijednost, citat[:80])
                if k not in seen:
                    cur["pravila"].append(dict(pravilo=pravilo, vrijednost=vrijednost,
                        citat=citat, stranica=1, url=url, hash=sha[:16]))
                    seen.add(k)
        if not any(d.get("hash", "").startswith(sha[:12]) for d in cur["dokumenti"]):
            cur["dokumenti"].append(dict(ustanova=inst, url=url, ok=True,
                kanal="skinuto-ranije", hash=sha, datoteka=name,
                bajtova=len(body)))
    # 3. nasljeđivanje krovnih pravila oblika: UM -> um-*, NU -> nu-*
    for parent, prefix in (("um", "um-"), ("nu", "nu-")):
        if status_of(profiles[parent]) != "verified-oblik":
            continue
        core_rules = [r for r in profiles[parent]["pravila"]
                      if r["pravilo"] in CORE]
        for pid, p in profiles.items():
            if pid.startswith(prefix):
                kinds = {r["pravilo"] for r in p["pravila"]}
                for r in core_rules:
                    if r["pravilo"] not in kinds:
                        p["pravila"].append({**r, "naslijedeno_od": parent})
                        kinds.add(r["pravilo"])
    out = []
    for c in configs:
        p = profiles[c["id"]]
        p["status"] = status_of(p)
        p["fali"] = sorted(CORE - {r["pravilo"] for r in p["pravila"]})
        out.append(p)
    (BASE / "profili-slovenija-sve.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    from collections import Counter
    print(Counter(p["status"] for p in out), "pravila",
          sum(len(p["pravila"]) for p in out))
    for p in out:
        if p["status"] != "verified-oblik":
            print(p["id"], p["status"], "fali", ",".join(p["fali"]),
                  "dok", len(p["dokumenti"]), "pravila", len(p["pravila"]))

if __name__ == "__main__":
    main()
