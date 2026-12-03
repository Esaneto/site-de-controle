import json, re, sys, unicodedata
import fitz

CYCLES = 'CPM|AM1|PM1|SD1|AM|PM|SD'
OLD = re.compile(rf'^({CYCLES})[_-]([A-Z]{{1,4}}\d{{1,4}}[A-Z]?)$', re.I)
NEW = re.compile(rf'^([A-Z]{{1,4}}\d{{1,4}}[A-Z]?)[_-]({CYCLES})$', re.I)

def clean(s):
    return unicodedata.normalize('NFC', ' '.join(s.replace('\x00','').split()))

def compact(s):
    return re.sub(r'\s+', '', clean(s)).upper()

def cycle(s):
    return {'AM':'AM1','PM':'PM1','SD':'SD1'}.get(s.upper(),s.upper())

def parse(data):
    rows, warnings, layouts, pages = [], [], set(), []
    date = ''
    with fitz.open(stream=data, filetype='pdf') as doc:
        if doc.needs_pass: raise ValueError('PDF protegido por senha.')
        if len(doc)>120: raise ValueError('PDF acima de 120 páginas.')
        for page in doc:
            w=page.rect.width
            spans=[(s['origin'][0]/w,s['origin'][1],clean(s['text'])) for b in page.get_text('dict',flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks'] for l in b.get('lines',[]) for s in l['spans'] if clean(s['text'])]
            pages.append(dict(width=w,height=page.rect.height,items=[dict(str=t,transform=[1,0,0,1,x*w,page.rect.height-y]) for x,y,t in spans]))
            plain=' '.join(t for _,_,t in spans)
            match=re.search(r'\bData\s*:\s*(20\d{2}-\d{2}-\d{2})\b',plain,re.I)
            if match: date=match.group(1)
            original=[(x,y,OLD.fullmatch(compact(t))) for x,y,t in spans if x<.115 and OLD.fullmatch(compact(t))]
            newer=[(x,y,NEW.fullmatch(compact(t))) for x,y,t in spans if x<.23 and NEW.fullmatch(compact(t))]
            if not original or not newer: continue
            official=sum(x>.13 for x,y,m in newer)>len(newer)/2
            layouts.add('oficial' if official else 'planejamento')
            cb=(.215,.284) if official else (.533,.568)
            mb=(.285,.391) if official else (.359,.440)
            pairs=[]
            for x,y,o in original:
                possible=[(abs(y-ny),nx,ny,n) for nx,ny,n in newer if cycle(o[1])==cycle(n[2]) and abs(ny-y)<=4]
                if possible:
                    _,nx,ny,n=min(possible,key=lambda v:v[0]);pairs.append((y,o,n))
                else: warnings.append(f'Página {page.number+1}: rota {o[2]} sem correspondência.')
            pairs.sort(key=lambda a:a[0])
            for i,(y,o,n) in enumerate(pairs):
                top=(pairs[i-1][0]+y)/2 if i else y-14
                bottom=(pairs[i+1][0]+y)/2 if i+1<len(pairs) else y+14
                cl=''.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if cb[0]<=x<cb[1] and top<=sy<bottom and abs(sy-y)<=5 and re.fullmatch(r'[\d\s;,/+]+',t))
                cl=compact(cl)
                nums=list(dict.fromkeys(map(int,re.findall(r'\d+',cl)))) if re.fullmatch(r'\d{1,2}(?:[;,/+]\d{1,2})*',cl) else []
                modal=clean(' '.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if mb[0]<=x<mb[1] and top<=sy<bottom and abs(sy-y)<=13 and t.lower() not in ('modal','veículo')))
                code=n[1].upper(); orig=o[2].upper(); cyc=cycle(o[1])
                if not nums or any(not 1<=v<=18 for v in nums): warnings.append(f'{code}: cluster não reconhecido.')
                if not modal: warnings.append(f'{code}: veículo não reconhecido.')
                driver = '' if official else clean(' '.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if .755<=x<.85 and top<=sy<bottom))
                driver = re.sub(r'\bID\s*\d+\b', '', driver, flags=re.I).strip()
                if re.fullmatch(r'[-—]+|não informado|sem motorista',driver,re.I): driver=''
                city = '' if official else clean(' '.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if .12<=x<.215 and top<=sy<bottom))
                city = re.sub(r'[\x00-\x1f]', '', city)
                neighborhoods = '' if official else clean(' '.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if .215<=x<.359 and top<=sy<bottom))
                rows.append(dict(cityText=city,neighborhoodText=neighborhoods,driverName=driver,code=code,originalCode=orig,sourceCycle=cyc,regionIds=[f'g{v}' for v in nums if 1<=v<=18],modal=modal,source=f'{cyc}_{orig} | {code}_{cyc} | {cl} | {modal}',clusters=nums,page=page.number+1))
    if not rows: return dict(rows=[],pages=pages,date=date,warnings=warnings)
    return dict(rows=rows,layout=next(iter(layouts)) if len(layouts)==1 else 'misto' if layouts else '',date=date,warnings=warnings)

if __name__=='__main__':
    try:
        print(json.dumps(parse(sys.stdin.buffer.read(30*1024*1024+1)),ensure_ascii=False))
    except Exception:
        print(json.dumps({'error':'Não foi possível extrair a tabela deste PDF. Confira se o documento contém texto e não está protegido.'},ensure_ascii=False))
        sys.exit(1)
