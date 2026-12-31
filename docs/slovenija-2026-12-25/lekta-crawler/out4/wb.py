import urllib.request, urllib.parse, json, gzip, re, sys, time, html
def fetch(url, tries=4):
    for i in range(tries):
        try:
            req=urllib.request.Request(url, headers={'User-Agent':'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=60) as r:
                data=r.read(); 
                if data[:2]==b'\x1f\x8b': data=gzip.decompress(data)
                return r.status, r.geturl(), data
        except Exception as e:
            print('ERR',e); time.sleep(3+i*4)
    return None,None,None
def avail(url):
    q='https://archive.org/wayback/available?url='+urllib.parse.quote(url,safe='')
    s,u,d=fetch(q)
    if d:
        j=json.loads(d); snap=j.get('archived_snapshots',{}).get('closest')
        return snap
    return None
def page(url):
    snap=avail(url); print('SNAP',snap)
    if not snap: return
    ts=snap['timestamp']
    s,u,d=fetch(f'https://web.archive.org/web/{ts}id_/{url}')
    print('STATUS',s,u,len(d or b''))
    if not d: return
    t=d.decode('utf-8','replace')
    links=re.findall(r'href=["\']([^"\']+)["\'][^>]*>(.*?)</a>',t,re.S|re.I)
    seen=set()
    for href,label in links:
        href=html.unescape(href); label=re.sub('<[^>]+>',' ',label); label=re.sub(r'\s+',' ',html.unescape(label)).strip()
        full=urllib.parse.urljoin(url,href)
        key=(full,label)
        if key in seen: continue
        seen.add(key)
        blob=(full+' '+label).lower()
        if any(k in blob for k in ['zakljuc','diplom','magistr','navodil','predlog','pravilnik','oblikov','pisn','obrazec','studij','študij','student','pravila','knjiznic','knjižnic']):
            print(label[:90],'|',full)
    text=re.sub(r'<script.*?</script>|<style.*?</style>',' ',t,flags=re.S|re.I)
    text=re.sub('<[^>]+>',' ',text); text=re.sub(r'\s+',' ',html.unescape(text))
    print('TEXT:',text[:2500])
if __name__=='__main__':
    for u in sys.argv[1:]:
        print('\n===',u); page(u)
