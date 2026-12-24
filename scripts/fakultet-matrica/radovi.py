"""Izmisljeni radovi za matricu fakulteta: 7 oblika x 5 vrsta rada, uz engleski diplomski. Nisu izvor pravila.

  python scripts/fakultet-matrica/radovi.py <mapa>   (trazi python-docx)
"""
import os,re,sys,zipfile
from docx import Document
from docx.shared import Pt,Cm,RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH as A
from docx.enum.section import WD_ORIENT,WD_SECTION
from docx.oxml import OxmlElement,parse_xml
from docx.oxml.ns import qn,nsdecls
from docx.opc.part import Part
from docx.opc.packuri import PackURI
T={'seminar':'SEMINARSKI RAD','final':'ZAVRŠNI RAD','graduate':'DIPLOMSKI RAD','specialist':'SPECIJALISTIČKI RAD','doctoral':'DOKTORSKI RAD'}
P=['Političko sudjelovanje mladih važna je tema suvremene politologije, a istraživanja pokazuju da odaziv ovisi o obrazovanju i povjerenju u institucije (Horvat, 2020).',
 'Prema nekim autorima ključnu ulogu imaju stranke i mediji, dok drugi naglašavaju obiteljsku socijalizaciju i lokalnu zajednicu (Babić i Novak, 2018).',
 'U ovom se poglavlju uspoređuju nalazi ranijih studija te se objašnjava zašto se razlike među skupinama ne mogu svesti na samo jedan čimbenik (Kovač, 2021).',
 'Analiza pokazuje da se oblici sudjelovanja mijenjaju, pa se uz izlazak na izbore prate i peticije, prosvjedi te rasprave na društvenim mrežama.']
PE=['Political participation of young people is an important topic in political science, and research shows that turnout depends on education and institutional trust (Horvat, 2020).',
 'Some authors stress the role of parties and the media, while others emphasise family socialisation and the local community (Babić and Novak, 2018).',
 'This chapter compares the findings of earlier studies and explains why group differences cannot be reduced to a single factor (Kovač, 2021).',
 'The analysis shows that forms of participation are changing, so petitions, protests and online debates are observed alongside voting.']
H=['Uvod','Teorijski okvir','Metodologija','Rezultati','Rasprava','Zaključak']; HE=['Introduction','Theoretical Framework','Methodology','Results','Discussion','Conclusion']
LIT=['Babić, I. i Novak, M. (2018). Stranke i mladi. Zagreb: Ogledna naklada.','Horvat, A. (2020). Mladi i politika. Zagreb: Ogledna naklada.','Kovač, P. (2021). Oblici sudjelovanja. Ogledni časopis, 58(2), 45-67.']
def fld(p,code,res='1'):
    for t,v in (('begin',None),('i',code),('separate',None),('t',res),('end',None)):
        r=p.add_run()
        if t=='i':
            e=OxmlElement('w:instrText'); e.set(qn('xml:space'),'preserve'); e.text=v; r._r.append(e)
        elif t=='t': r.text=v
        else:
            e=OxmlElement('w:fldChar'); e.set(qn('w:fldCharType'),t); r._r.append(e)
def footnotes(d,refs):
    x='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes %s><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'%nsdecls('w')
    for i,(p,t) in enumerate(refs,1):
        x+='<w:footnote w:id="%d"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> %s</w:t></w:r></w:p></w:footnote>'%(i,t)
        r=p.add_run(); r.font.superscript=True; e=OxmlElement('w:footnoteReference'); e.set(qn('w:id'),str(i)); r._r.append(e)
    part=Part(PackURI('/word/footnotes.xml'),'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',(x+'</w:footnotes>').encode(),d.part.package)
    d.part.relate_to(part,'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes')
def make(kind,wt,en):
    d=Document(); n=d.styles['Normal']; ok=kind!='stil'
    good=kind=='uskladen'
    font,size,sp=('Times New Roman',12,1.5) if kind in('uskladen','direktno','tezak','brojevi','podnozje') else ('Calibri',11,1.15)
    n.font.name=font; n._element.rPr.rFonts.set(qn('w:eastAsia'),font); n._element.rPr.rFonts.set(qn('w:cs'),font); n.font.size=Pt(size)
    n.paragraph_format.line_spacing=sp; n.paragraph_format.space_after=Pt(0 if good else 8)
    if good: n.paragraph_format.alignment=A.JUSTIFY
    for i in(1,2,3):
        s=d.styles['Heading %d'%i]; s.font.name=font; s.font.size=Pt(16-2*i+2 if good else 15); s.font.color.rgb=RGBColor(0,0,0) if good else RGBColor(0x2e,0x74,0xb5); s._element.rPr.rFonts.attrib.pop(qn('w:asciiTheme'),None); s._element.rPr.rFonts.attrib.pop(qn('w:hAnsiTheme'),None); s.paragraph_format.alignment=A.LEFT
    s=d.sections[0]; s.page_width,s.page_height=(Cm(21),Cm(29.7)) if kind!='direktno' else (Cm(21.59),Cm(27.94))
    m=2.5 if good else 1.5
    s.left_margin=s.right_margin=s.top_margin=s.bottom_margin=Cm(m)
    for t,b in [('Sveučilište u Zagrebu',0),('Fakultet političkih znanosti',0),('',0),('Ivan Ogledni',0),('POLITIČKO SUDJELOVANJE MLADIH U HRVATSKOJ' if not en else 'POLITICAL PARTICIPATION OF YOUTH IN CROATIA',1),(T[wt] if not en else 'MASTER THESIS',1),('Mentor: prof. dr. sc. Ana Ogledna',0),('Zagreb, 2026.',0)]:
        p=d.add_paragraph(); p.alignment=A.CENTER; r=p.add_run(t); r.bold=bool(b); r.font.size=Pt(14 if b else 12)
    if kind!='tezak': d.add_page_break()
    else: d.add_section(WD_SECTION.NEW_PAGE)
    hs=HE if en else H; ps=PE if en else P; refs=[]
    def head(t,l=1,num=''):
        if kind=='tezak' and l==1:
            p=d.add_paragraph(); r=p.add_run(num+t); r.bold=True; r.font.size=Pt(14)   # lazni naslov
        else: d.add_heading(num+t,l)
    head('Sažetak' if not en else 'Abstract'); d.add_paragraph(ps[0]+' '+ps[3]); d.add_paragraph(('Ključne riječi: ' if not en else 'Keywords: ')+'mladi, izbori, politika')
    head('Sadržaj' if not en else 'Table of Contents')
    p=d.add_paragraph()
    if kind in('uskladen','stil'):
        from docx.enum.style import WD_STYLE_TYPE
        s1=d.styles.add_style('toc 1',WD_STYLE_TYPE.PARAGRAPH); s1.base_style=n; p.style=s1
        fld(p,' TOC \\o "1-3" \\h \\z \\u ','1. '+hs[0]+'\t3')
    else:
        p.add_run('1. %s ........................ 3'%hs[0])
        for i,h in enumerate(hs[1:],2): d.add_paragraph('%d. %s ........................ %d'%(i,h,i*3))
    for i,h in enumerate(hs,1):
        if (good or kind in('brojevi','podnozje')) and i==1: d.add_page_break()
        head(h,1,'%d. '%i)
        for j in range(9):
            p=d.add_paragraph()
            txt=' '.join(ps[(j+k)%4] for k in range(3))
            if kind=='direktno':
                r=p.add_run(txt); r.font.name='Arial'; r.font.size=Pt(11); p.paragraph_format.line_spacing=1.0; p.alignment=A.LEFT
            else: p.add_run(txt)
            if j in(1,5): refs.append((p,'Usporedi Horvat (2020: %d).'%(i*10+j)))
            if j==4 and i in(2,4): head(('Podnaslov ' if not en else 'Section ')+str(i),2,'%d.1. '%i)
        if kind=='tezak' and i==2:
            for _ in range(4): d.add_paragraph()
            d.add_paragraph('Ovaj  odlomak ima dvostruki razmak i poveznicu doi:10.1234/ogledni.2026.1 u tekstu .')
            q=d.add_paragraph(style='Quote'); q.add_run('Doslovni navod koji autor namjerno piše kurzivom i uvučeno.'); q.paragraph_format.left_indent=Cm(1.5)
            for li in('prva stavka','druga stavka'): d.add_paragraph(li,style='List Bullet')
        if i==4:
            if kind!='direktno':
                c=d.add_paragraph('Tablica 1. Odaziv mladih po godinama'); 
            t=d.add_table(rows=3,cols=3); t.style='Table Grid'
            for a,row in enumerate([('Godina','Odaziv','Uzorak'),('2020.','46 %','1200'),('2024.','62 %','1180')]):
                for b,v in enumerate(row): t.cell(a,b).text=v
            if kind=='uskladen': d.add_paragraph('Izvor: izrada autora.')
            if kind=='tezak':
                ns=d.add_section(WD_SECTION.NEW_PAGE); ns.orientation=WD_ORIENT.LANDSCAPE; ns.page_width,ns.page_height=ns.page_height,ns.page_width
                d.add_paragraph('Široka tablica u položenoj sekciji.'); t=d.add_table(rows=2,cols=8); t.style='Table Grid'
                for b in range(8): t.cell(0,b).text='St. %d'%b; t.cell(1,b).text=str(b*7)
                ns=d.add_section(WD_SECTION.NEW_PAGE); ns.orientation=WD_ORIENT.PORTRAIT; ns.page_width,ns.page_height=ns.page_height,ns.page_width
    head('Literatura' if not en else 'References')
    for l in (LIT if kind!='tezak' else LIT[::-1]+['Zorić, M. (2019). Necitirani izvor. Zagreb: Ogledna naklada.']): d.add_paragraph(l)
    if good and wt in('final','graduate','specialist','doctoral'):
        head('Izjava o autorstvu'); d.add_paragraph('Izjavljujem da sam rad napisao samostalno. Izmišljeni rad za provjeru programa.')
    if kind in('uskladen',): 
        p=d.sections[0].footer.paragraphs[0]; p.alignment=A.CENTER; fld(p,' PAGE ')
    if kind=='brojevi':   # najcesci stvarni rad: broj od naslovnice nadalje, tekst u zaglavlju
        p=d.sections[0].footer.paragraphs[0]; p.alignment=A.CENTER; fld(p,' PAGE ')
        d.sections[0].header.paragraphs[0].text='Politicko sudjelovanje mladih'
    if kind=='podnozje':  # podnozje s tekstom, bez broja stranice
        d.sections[0].footer.paragraphs[0].text='Ivan Ogledni'
    footnotes(d,refs)
    d.save(OUT+'/%s__%s__%s.docx'%(kind,wt,'en' if en else 'hr'))
OUT=sys.argv[1]; os.makedirs(OUT,exist_ok=True)
def hrvatski(name):
    """Hrvatski Word stilove naslova sprema kao Naslov1..9; ime stila ostaje "heading 1"."""
    src=OUT+'/tezak__%s.docx'%name; dst=OUT+'/hrvatski__%s.docx'%name
    with zipfile.ZipFile(src) as a,zipfile.ZipFile(dst,'w',zipfile.ZIP_DEFLATED) as b:
        for i in a.infolist():
            x=a.read(i)
            if i.filename.startswith('word/') and i.filename.endswith('.xml'): x=re.sub(rb'"Heading([1-9])(Char)?"',lambda m:b'"Naslov'+m[1]+(m[2] or b'')+b'"',x).replace(b'"Caption"',b'"Opisslike"')
            b.writestr(i,x)
for k in('uskladen','direktno','stil','tezak','brojevi','podnozje'):
    for w in T: make(k,w,False)
    make(k,'graduate',True)
for n in [w+'__hr' for w in T]+['graduate__en']: hrvatski(n)
