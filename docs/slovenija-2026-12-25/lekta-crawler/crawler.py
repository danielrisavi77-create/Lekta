#!/usr/bin/env python3
"""Lekta crawler: sam pronalazi i skida pravila oblikovanja po fakultetu.

Nacin rada, isti za svaku drzavu, mijenja se samo config (ustanove, domene,
upiti na jeziku drzave):
  1. otkrivanje: seed URL-ovi + sitemap + pretrazivac (site:domena) +
     BFS po sluzbenoj domeni, linkovi bodovani kljucnim rijecima pravila
  2. dohvat: izravno, pa Wayback Machine (available API), svaki dokument
     spremljen s hashom, datumom, kanalom i HTTP statusom, dedupe po hashu
  3. izvlačenje: PDF kodom (pdftotext po stranicama), DOCX kodom iz XML-a
     (stilovi, margine, pismo, prored), HTML tekst. Bez AI i bez tokena.
  4. pravila: deterministicki regex, svako pravilo s doslovnim citatom,
     stranicom, URL-om i hashom izvora. Sto izvor ne kaze, ostaje nepoznato.

Samo standardna biblioteka. Postuje robots.txt za izravan dohvat,
rate limit po domeni, ne zaobilazi zastite, ne skida radove studenata.
"""
import argparse, hashlib, html, io, json, os, re, subprocess, sys, time
import unicodedata, urllib.parse, urllib.request, urllib.robotparser, zipfile
from collections import deque
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

UA = "LektaCrawler/1.0 (+https://lekta.hr; pravila oblikovanja, kontakt info@lekta.hr)"
KEYWORDS = {  # slovenski + opci, bodovi za rangiranje linkova/dokumenata
    "zakljucn": 5, "pravilnik": 4, "navodila": 4, "predloga": 5, "predlog": 3,
    "oblikovanje": 4, "izdelavo": 3, "izdelava": 3, "magistrsk": 3,
    "diplomsk": 3, "pisnih del": 4, "pisnega dela": 4, "tehnicn": 2,
    "citiranje": 3, "navajanje": 3, "avtorstvu": 2, "izjava": 1,
    "seminarsk": 2, "vaje": -6, "rezultati": -6, "izpiti": -5, "doktorat": 2, "doktorsk": 2, "usmeritve": 4,
    "pripravo": 2, "priprava": 2, "oddajo": 1, "predaja": 1,
}
NEGATIVE = {"zaposlitev": -6, "razpis za delo": -6, "cenik": -3, "urnik": -4,
            "prijava na izpit": -5, "novice": -2, "dogodki": -3, "galerija": -4}
DOC_EXT = (".pdf", ".docx", ".doc", ".odt", ".rtf")

def norm(s):
    s = unicodedata.normalize("NFKD", (s or "").lower())
    return "".join(c for c in s if not unicodedata.combining(c))

def score_text(text):
    t = norm(urllib.parse.unquote(text or ""))
    return (sum(v for k, v in KEYWORDS.items() if k in t)
            + sum(v for k, v in NEGATIVE.items() if k in t))

def score_url(url, anchor=""):
    s = score_text(url) + score_text(anchor)
    if url.lower().split("?")[0].endswith(DOC_EXT):
        s += 3
    if url.lower().split("?")[0].endswith((".docx", ".doc")):
        s += 2  # predlozak je najjaci dokaz
    return s

class Fetcher:
    """Dohvat s rate limitom po domeni i lancem kanala: izravno -> Wayback."""
    def __init__(self, delay=1.0, timeout=30):
        self.delay, self.timeout = delay, timeout
        self.last = {}
        self.robots = {}

    def _wait(self, host):
        wait = self.delay - (time.time() - self.last.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        self.last[host] = time.time()

    def raw(self, url):
        host = urllib.parse.urlparse(url).netloc
        self._wait(host)
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            return r.status, r.headers.get_content_type(), r.read(), r.geturl()

    def allowed(self, url):
        p = urllib.parse.urlparse(url)
        base = f"{p.scheme}://{p.netloc}"
        if base not in self.robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                _, _, body, _ = self.raw(base + "/robots.txt")
                rp.parse(body.decode("utf-8", "ignore").splitlines())
            except Exception:
                rp = None  # nema robots.txt ili nedostupan: dopusteno
            self.robots[base] = rp
        rp = self.robots[base]
        return True if rp is None else rp.can_fetch(UA, url)

    def fetch(self, url):
        """Vraca dict s bajtovima ili greskom. Kanal se biljezi, nista tiho."""
        errors = []
        if self.allowed(url):
            try:
                status, ctype, body, final = self.raw(url)
                if body:
                    return dict(ok=True, channel="izravno", status=status,
                                content_type=ctype, body=body, final_url=final)
                errors.append("izravno: prazan odgovor")
            except Exception as e:
                errors.append(f"izravno: {type(e).__name__} {e}")
        else:
            errors.append("izravno: robots.txt zabranjuje")
        # Kanal 2: Wayback Machine, najnoviji snapshot izvornog URL-a.
        try:
            api = ("https://archive.org/wayback/available?url="
                   + urllib.parse.quote(url, safe=""))
            _, _, body, _ = self.raw(api)
            snap = (json.loads(body).get("archived_snapshots") or {}).get("closest")
            if snap and snap.get("available"):
                ts = snap["timestamp"]
                raw_url = f"https://web.archive.org/web/{ts}id_/{url}"
                status, ctype, body, final = self.raw(raw_url)
                if body:
                    return dict(ok=True, channel=f"wayback:{ts}", status=status,
                                content_type=ctype, body=body, final_url=final)
            errors.append("wayback: nema snapshota")
        except Exception as e:
            errors.append(f"wayback: {type(e).__name__} {e}")
        return dict(ok=False, errors=errors)

class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self._href, self._text = [], None, []
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self._href = dict(attrs).get("href")
            self._text = []
    def handle_data(self, data):
        if self._href:
            self._text.append(data)
    def handle_endtag(self, tag):
        if tag == "a" and self._href:
            self.links.append((self._href, " ".join(self._text).strip()))
            self._href = None

def extract_links(body, base_url):
    p = LinkParser()
    try:
        p.feed(body.decode("utf-8", "ignore"))
    except Exception:
        return []
    out = []
    for href, anchor in p.links:
        url = urllib.parse.urljoin(base_url, html.unescape(href or "")).split("#")[0]
        if url.startswith(("http://", "https://")):
            out.append((url, anchor))
    return out

def same_domain(url, domain):
    host = urllib.parse.urlparse(url).netloc.lower().removeprefix("www.")
    d = domain.lower().removeprefix("www.")
    return host == d or host.endswith("." + d)

def discover(fetcher, inst, max_pages=25, log=print):
    """Otkriva dokumente pravila za jednu ustanovu. Vraca rangirane URL-ove."""
    domain, found = inst["domain"], {}
    def add(url, anchor, via):
        if not same_domain(url, domain):
            return
        s = score_url(url, anchor)
        if url not in found or s > found[url]["score"]:
            found[url] = dict(url=url, score=s, anchor=anchor[:120], via=via)
    for seed in inst.get("seeds", []):
        found[seed] = dict(url=seed, score=99, anchor="", via="seed")
    # Sitemap
    for sm in (f"https://www.{domain}/sitemap.xml", f"https://{domain}/sitemap.xml",
               f"https://www.{domain}/sitemap_index.xml"):
        r = fetcher.fetch(sm)
        if r["ok"]:
            for loc in re.findall(r"<loc>\s*([^<]+?)\s*</loc>",
                                  r["body"].decode("utf-8", "ignore")):
                add(html.unescape(loc), "", "sitemap")
            log(f"  sitemap {sm}: {len(found)} kandidata ({r['channel']})")
            break
    # Pretrazivac po domeni, upiti na jeziku drzave iz configa
    for q in inst.get("queries", []):
        query = f"site:{domain} {q}"
        url = ("https://html.duckduckgo.com/html/?q="
               + urllib.parse.quote(query))
        try:
            _, _, body, _ = fetcher.raw(url)
        except Exception as e:
            log(f"  pretraga pala: {e}")
            continue
        for href, anchor in extract_links(body, url):
            m = re.search(r"[?&]uddg=([^&]+)", href)
            if m:
                add(urllib.parse.unquote(m.group(1)), anchor, "pretraga")
    # Wayback CDX: popis arhiviranih dokumenata domene, kljucne rijeci u URL-u
    try:
        cdx = ("https://web.archive.org/cdx/search/cdx?url=" + domain +
               "/*&output=json&fl=original&filter=statuscode:200"
               "&collapse=urlkey&limit=3000")
        _, _, body, _ = fetcher.raw(cdx)
        for row in json.loads(body)[1:]:
            if row and row[0].lower().split("?")[0].endswith(DOC_EXT):
                add(row[0], "", "wayback-cdx")
    except Exception as e:
        log(f"  cdx nedostupan: {type(e).__name__}")
    # BFS po sluzbenoj domeni, samo stranice s visokim bodovima
    start = inst.get("home") or f"https://www.{domain}/"
    queue, seen, pages = deque([(start, 0)]), set(), 0
    for cand in sorted(found.values(), key=lambda x: -x["score"])[:15]:
        if not cand["url"].lower().split("?")[0].endswith(DOC_EXT) and cand["score"] >= 4:
            queue.append((cand["url"], 1))
    while queue and pages < max_pages:
        url, depth = queue.popleft()
        if url in seen or depth > 2:
            continue
        seen.add(url)
        r = fetcher.fetch(url)
        if not r["ok"] or "html" not in (r["content_type"] or ""):
            continue
        pages += 1
        for link, anchor in extract_links(r["body"], r["final_url"]):
            add(link, anchor, "bfs")
            if (depth < 2 and same_domain(link, domain)
                    and not link.lower().split("?")[0].endswith(DOC_EXT)
                    and score_url(link, anchor) >= 4):
                queue.append((link, depth + 1))
    ranked = sorted(found.values(), key=lambda x: -x["score"])
    out, seen_paths = [], set()
    for x in ranked:
        path = urllib.parse.urlparse(x["url"]).path.lower()
        if (x["score"] >= 6 and path.endswith(DOC_EXT)
                and path not in seen_paths):
            seen_paths.add(path)
            out.append(x)
    return out

def pdf_pages(body):
    """Tekst PDF-a po stranicama kodom, pdftotext ako postoji."""
    try:
        p = subprocess.run(["pdftotext", "-layout", "-", "-"], input=body,
                           capture_output=True, timeout=60)
        if p.returncode == 0 and p.stdout.strip():
            return p.stdout.decode("utf-8", "ignore").split("\f")
    except Exception:
        pass
    return []

def docx_info(body):
    """Stilovi, margine, pismo i prored iz DOCX XML-a, bez AI."""
    info = {"margine_mm": {}, "pisma": [], "velicine_pt": [], "prored": []}
    try:
        z = zipfile.ZipFile(io.BytesIO(body))
    except Exception:
        return info, []
    text = ""
    for name in ("word/document.xml", "word/styles.xml"):
        if name not in z.namelist():
            continue
        xml = z.read(name).decode("utf-8", "ignore")
        if name.endswith("document.xml"):
            text = re.sub(r"<[^>]+>", " ", xml)
            m = re.search(r"<w:pgMar[^>]*>", xml)
            if m:
                for attr, key in (("top", "gore"), ("bottom", "dolje"),
                                  ("left", "lijevo"), ("right", "desno")):
                    a = re.search(attr + r'="(\d+)"', m.group(0))
                    if a:  # twips -> mm
                        info["margine_mm"][key] = round(int(a.group(1)) * 25.4 / 1440, 1)
        info["pisma"] += re.findall(r'w:ascii="([^"]+)"', xml)
        info["velicine_pt"] += [int(v) / 2 for v in re.findall(r'<w:sz w:val="(\d+)"', xml)]
        info["prored"] += [int(v) / 240 for v in re.findall(r'w:line="(\d+)"', xml)
                           if 200 <= int(v) <= 720]
    for k in ("pisma", "velicine_pt", "prored"):
        info[k] = sorted(set(info[k]), key=lambda x: str(x))
    return info, [re.sub(r"\s+", " ", text)] if text else []

RULE_PATTERNS = [
    ("pismo", r"\b(Calibri|Times New Roman|Times|Arial|Cambria|Georgia|"
              r"Garamond|Verdana|Helvetica|Latin Modern|Computer Modern)\b"),
    ("velicina_pisma_pt", r"(\d{1,2}(?:[.,]\d)?)\s*(?:pt|točk\w*|tock\w*|points?)\b"),
    ("prored", r"(?:prored\w*|razmak\w* med vrsticami|razmik med vrsticami|"
               r"line spacing|vrstičn\w* razmak\w*|medvrstičn\w* razmik\w*)"
               r"[^.\n]{0,90}?(\d[.,]\d{1,2})\b"),
    ("prored", r"(enojni|dvojni|enojni|dvojni) (?:razmik|razmak)"),
    ("prored", r"(enojni|dvojni) razmik med vrsticami"),
    ("margina", r"(?:rob\w*|margina\w*|margin\w*)[^.\n]{0,80}?"
                r"(\d{1,3}(?:[.,]\d)?)\s*(mm|cm)\b"),
    ("margina", r"(?:zgornji|spodnji|notranji|zunanji|levi|desni|gornji|donji|"
                r"unutarnji|vanjski) rob\w*[^.\n]{0,30}?(\d{1,3}(?:[.,]\d)?)\s*(mm|cm)\b"),
    ("opseg_stranica", r"(\d{1,3})\s*(?:do|–|-|in)\s*(\d{1,3})\s*stran\w*"),
    ("opseg_stranica", r"(\d{1,3})\s*strani[^.\n]{0,40}?(\d{1,3})\s*strani"),
    ("opseg_stranica_max", r"(?:največ|najvec|najviše|najvise|do)\s*(\d{1,3})\s*stran\w*"),
    ("opseg_znakova", r"([\d.]{4,9})\s*(?:do|–|-)\s*([\d.]{4,9})\s*znakov\w*"),
    ("opseg_besed", r"([\d.]{3,9})\s*(?:do|–|-)\s*([\d.]{3,9})\s*(?:besed|riječi|rijeci|words)\b"),
    ("povzetek_besed", r"(?:povzetek|sažetak|sazetak|abstract)[^.\n]{0,80}?"
                       r"(\d{2,4})\s*(?:besed|riječi|rijeci|words)\b"),
    ("kljucne_besede", r"(?:ključn\w* besed\w*|kljucn\w* besed\w*|ključne riječi|"
                       r"keywords)[^.\n]{0,40}?(\d{1,2})\b"),
    ("citiranje", r"\b(APA|Chicago|IEEE|Vancouver|Harvard|MLA|ISO 690|"
                  r"Turabian|AMA|ACS|Vancouversk\w*|chicašk\w*|chicask\w*)\b"),
    ("citiranje", r"(citiranje virov v besedilu|navajanje virov|"
                  r"standard\w* citiranja|sistem\w* citiranja|"
                  r"način\w* citiranja|avtor[- ]leto|author[- ]year)"),
]

def extract_rules(pages, url, sha):
    """Svako pravilo: vrijednost, doslovan citat, stranica, URL, hash."""
    rules, seen = [], set()
    for i, page in enumerate(pages, 1):
        clean = re.sub(r"[ \t]+", " ", page)
        sentences = re.split(r"(?<=[.;])\s+|\n", clean)
        for sent in sentences:
            s = sent.strip()
            if not (8 <= len(s) <= 400):
                continue
            for name, pat in RULE_PATTERNS:
                m = re.search(pat, s, re.I)
                if not m:
                    continue
                value = " ".join(g for g in m.groups() if g)
                key = (name, norm(value), norm(s)[:80])
                if key in seen:
                    continue
                seen.add(key)
                rules.append(dict(pravilo=name, vrijednost=value,
                                  citat=s[:300], stranica=i, url=url,
                                  hash=sha[:16]))
    return rules

def crawl(config, outdir, only=None, max_docs=6, max_pages=25, log=print, jobs=4):
    from concurrent.futures import ThreadPoolExecutor
    insts=[i for i in config["institutions"] if not only or i["id"] in only]
    if jobs>1 and len(insts)>1:
        # paralelno po ustanovama, svaka svoj Fetcher i rate limit po domeni
        with ThreadPoolExecutor(max_workers=jobs) as ex:
            results=list(ex.map(lambda i: crawl({**config,"institutions":[i]},
                outdir,only=None,max_docs=max_docs,max_pages=max_pages,
                log=log,jobs=1), insts))
        profiles=[p for ps,_ in results for p in ps]
        manifest=[m for _,ms in results for m in ms]
        out=Path(outdir)
        (out/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=1),encoding="utf-8")
        (out/"profili.json").write_text(json.dumps(profiles,ensure_ascii=False,indent=1),encoding="utf-8")
        return profiles, manifest
    out = Path(outdir)
    (out / "dokumenti").mkdir(parents=True, exist_ok=True)
    fetcher = Fetcher(delay=config.get("delay", 1.0))
    manifest, profiles = [], []
    seen_hash = {}
    for inst in config["institutions"]:
        if only and inst["id"] not in only:
            continue
        log(f"== {inst['id']} {inst['name']} ({inst['domain']})")
        candidates = discover(fetcher, inst, max_pages=max_pages, log=log)
        log(f"  kandidata dokumenata: {len(candidates)}")
        profile = dict(id=inst["id"], name=inst["name"], domain=inst["domain"],
                       dokumenti=[], pravila=[], status="nepoznato")
        for cand in candidates[:max_docs]:
            url = cand["url"]
            r = fetcher.fetch(url)
            rec = dict(ustanova=inst["id"], url=url, bodovi=cand["score"],
                       via=cand["via"], datum=datetime.now(timezone.utc).isoformat())
            if not r["ok"]:
                rec.update(ok=False, greske=r["errors"])
                manifest.append(rec)
                log(f"  NE {url[:90]} :: {'; '.join(r['errors'])}")
                continue
            sha = hashlib.sha256(r["body"]).hexdigest()
            ext = Path(urllib.parse.urlparse(url).path).suffix.lower() or ".bin"
            fname = f"{inst['id']}-{sha[:12]}{ext}"
            if sha not in seen_hash:
                (out / "dokumenti" / fname).write_bytes(r["body"])
                seen_hash[sha] = fname
            rec.update(ok=True, kanal=r["channel"], status=r["status"],
                       content_type=r["content_type"], bajtova=len(r["body"]),
                       hash=sha, datoteka=seen_hash[sha])
            manifest.append(rec)
            profile["dokumenti"].append(rec)
            log(f"  OK {r['channel']} {len(r['body'])} B {url[:90]}")
            if ext == ".pdf":
                pages = pdf_pages(r["body"])
                if not any(p.strip() for p in pages):
                    rec["napomena"] = "skenirani PDF bez teksta, treba OCR"
                    profile.setdefault("napomene", []).append(
                        f"skenirani PDF bez teksta, treba OCR: {url}")
            elif ext in (".docx", ".doc"):
                info, pages = docx_info(r["body"])
                if info["margine_mm"] or info["pisma"]:
                    profile.setdefault("predlozak", []).append(
                        dict(url=url, hash=sha[:16], **info))
                    if info["pisma"]:
                        profile["pravila"].append(dict(
                            pravilo="pismo", vrijednost=info["pisma"][0],
                            citat=f"predloga DOCX, pismo iz XML-a: {info['pisma']}",
                            stranica=1, url=url, hash=sha[:16]))
                    if info["margine_mm"]:
                        profile["pravila"].append(dict(
                            pravilo="margina",
                            vrijednost=str(info["margine_mm"]),
                            citat=f"predloga DOCX, margine mm iz XML-a: {info['margine_mm']}",
                            stranica=1, url=url, hash=sha[:16]))
                    if info["prored"]:
                        profile["pravila"].append(dict(
                            pravilo="prored", vrijednost=str(info["prored"][0]),
                            citat=f"predloga DOCX, prored iz XML-a: {info['prored']}",
                            stranica=1, url=url, hash=sha[:16]))
            else:
                pages = []
            profile["pravila"] += extract_rules(pages, url, sha)
        kinds = {p["pravilo"] for p in profile["pravila"]}
        core = {"pismo", "prored", "margina", "citiranje"}
        profile["status"] = ("verified-oblik" if core <= kinds else
                             "partial" if profile["dokumenti"] else "nepoznato")
        profiles.append(profile)
        log(f"  status {profile['status']}, pravila {len(profile['pravila'])}, "
            f"vrste {sorted(kinds)}")
    (out / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "profili.json").write_text(
        json.dumps(profiles, ensure_ascii=False, indent=1), encoding="utf-8")
    lines = ["# Lekta crawler izvjestaj", "",
             f"Datum: {datetime.now(timezone.utc).date()}", ""]
    for p in profiles:
        lines += [f"## {p['id']} {p['name']}", f"Status: {p['status']}",
                  f"Dokumenata: {len(p['dokumenti'])}, pravila: {len(p['pravila'])}"]
        for d in p["dokumenti"]:
            lines.append(f"- [{d['kanal']}] {d['url']} hash {d['hash'][:16]}")
        for r in p["pravila"][:40]:
            lines.append(f"  - {r['pravilo']}: {r['vrijednost']} "
                         f"(str. {r['stranica']}) citat: {r['citat'][:160]}")
        lines.append("")
    (out / "izvjestaj.md").write_text("\n".join(lines), encoding="utf-8")
    return profiles, manifest

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", default=str(Path(__file__).with_name("slovenija.json")))
    ap.add_argument("--out", default=str(Path(__file__).with_name("out")))
    ap.add_argument("--only", help="id-jevi ustanova, odvojeni zarezom")
    ap.add_argument("--max-docs", type=int, default=6)
    ap.add_argument("--max-pages", type=int, default=25)
    ap.add_argument("--jobs", type=int, default=4)
    a = ap.parse_args()
    config = json.loads(Path(a.config).read_text(encoding="utf-8"))
    only = set(a.only.split(",")) if a.only else None
    profiles, _ = crawl(config, a.out, only=only, max_docs=a.max_docs,
                        max_pages=a.max_pages, jobs=a.jobs)
    ok = sum(1 for p in profiles if p["dokumenti"])
    print(f"Gotovo: {ok}/{len(profiles)} ustanova s dokumentima, "
          f"izlaz u {a.out}")

if __name__ == "__main__":
    main()
