import urllib.request,urllib.parse,json,hashlib,os,time,gzip,sys
out=os.path.expanduser('~/workspace/ductura/funkcije/lekta-crawler/out4/dokumenti'); os.makedirs(out,exist_ok=True)
items=[
 ('ul-fe-zakljucno-delo-predloga-2026.docx','https://fe.uni-lj.si/wp-content/uploads/2026/08/zakljucno-delo-predloga-2026.docx'),
 ('ul-fe-navodilo-oddaja-2026.pdf','https://fe.uni-lj.si/wp-content/uploads/2026/08/NAVODILO-ZA-ODDAJO-ELEKTRONSKEGA-IZVODA-ZAKLJUCNEGA-DELA_2026.pdf'),
 ('ul-fe-predloga2018.zip','https://fe.uni-lj.si/wp-content/uploads/2023/02/Predloga2018_v11.zip'),
 ('ul-pef-zagovori-navodila-2023.pdf','https://www.pef.uni-lj.si/wp-content/uploads/2023/06/Zagovori-zakljucnih-del-junij2023-NOVO.pdf'),
 ('ul-pef-dispozicija-navodila-2025.pdf','https://www.pef.uni-lj.si/wp-content/uploads/2025/10/Navodila-za-pripravo-dispozicije-magistrske-teme_oktober_2025.pdf'),
 ('ul-mf-pravila-studija.bin','https://www.mf.uni-lj.si/download_file/view/17432/488'),
]
if len(sys.argv)>1: items=[i for i in items if sys.argv[1] in i[0]]
def fetch(u):
 req=urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0','Accept-Encoding':'gzip'})
 with urllib.request.urlopen(req,timeout=90) as r:
  b=r.read(); ct=r.headers.get('Content-Type')
  if r.headers.get('Content-Encoding')=='gzip' or b[:2]==b'\x1f\x8b':
   try: b=gzip.decompress(b)
   except Exception: pass
  return b,ct
for name,url in items:
 print('\n',name,url,flush=True); done=False
 for attempt in range(5):
  try:
   d=json.loads(fetch('https://archive.org/wayback/available?url='+urllib.parse.quote(url,safe=''))[0])
   snap=d.get('archived_snapshots',{}).get('closest'); print(' snap',snap,flush=True)
   if not snap: break
   b,ct=fetch(f"https://web.archive.org/web/{snap['timestamp']}id_/{url}")
   open(os.path.join(out,name),'wb').write(b)
   print(' OK',len(b),ct,hashlib.sha256(b).hexdigest(),b[:8],flush=True); done=True; break
  except Exception as e:
   print(' ERR',e,flush=True); time.sleep(15)
 if not done: print(' FAILED',flush=True)
 time.sleep(4)
