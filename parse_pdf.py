import json, re, sys, unicodedata
import fitz

CYCLES = 'CPM|AM1|PM1|SD1|AM|PM|SD'
OLD = re.compile(rf'^({CYCLES})[_-]([A-Z]{{1,4}}\d{{1,4}}[A-Z]?)$', re.I)
NEW = re.compile(rf'^([A-Z]{{1,4}}\d{{1,4}}[A-Z]?)[_-]({CYCLES})$', re.I)
PLATE_HEADER = re.compile(r'^PLACA(?:D[OE]VE[IÍ]CULO)?$')

def clean(s):
    return unicodedata.normalize('NFC', ' '.join(s.replace('\x00','').split()))

def compact(s):
    return re.sub(r'\s+', '', clean(s)).upper()

def cycle(s):
    return {'AM':'AM1','PM':'PM1','SD':'SD1'}.get(s.upper(),s.upper())

def parse(data):
    rows, warnings, layouts, pages = [], [], set(), []
    date = ''
    expected = 0
    page_counts = []
    plate_layouts = set()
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
            total=re.search(r'\b(\d+)\s+rotas\b',plain,re.I)
            if total: expected=int(total.group(1))
            original=[(x,y,OLD.fullmatch(compact(t))) for x,y,t in spans if x<.115 and OLD.fullmatch(compact(t))]
            newer=[(x,y,NEW.fullmatch(compact(t))) for x,y,t in spans if x<.23 and NEW.fullmatch(compact(t))]
            if not original or not newer:
                page_counts.append(0)
                if original: warnings.append(f'Página {page.number+1}: rotas sem correspondência de códigos.')
                continue
            official=sum(x>.13 for x,y,m in newer)>len(newer)/2
            layout = 'oficial' if official else 'planejamento'
            layouts.add(layout)
            cb=(.215,.284) if official else (.533,.568)
            mb=(.285,.391) if official else (.359,.440)
            pairs=[]
            for x,y,o in original:
                possible=[(abs(y-ny),nx,ny,n) for nx,ny,n in newer if cycle(o[1])==cycle(n[2]) and abs(ny-y)<=4]
                if possible:
                    _,nx,ny,n=min(possible,key=lambda v:v[0]);pairs.append((y,o,n))
                else: warnings.append(f'Página {page.number+1}: rota {o[2]} sem correspondência.')
            pairs.sort(key=lambda a:a[0])
            page_counts.append(len(pairs))
            # This band can contain stop counts/occupancy in an official
            # dashboard. An explicit header distinguishes it from a plate column.
            if pairs and any(.699<=x<.758 and sy<pairs[0][0] and PLATE_HEADER.fullmatch(compact(t)) for x,sy,t in spans):
                plate_layouts.add(layout)
            explicit_plate = layout in plate_layouts
            # The printed table may split one row at a page boundary. Continue the
            # preceding row instead of creating a phantom route or dropping its text.
            if page.number>0 and rows and rows[-1]['page']==page.number and pairs:
                before_first=pairs[0][0]-14
                preceding=[(x,sy,t) for x,sy,t in spans if 65<=sy<before_first]
                for field,lo,hi in [('cityText',.12,.215),('neighborhoodText',.215,.359),('modal',.359,.440)]:
                    more=clean(' '.join(t for x,sy,t in sorted(preceding,key=lambda v:(v[1],v[0])) if lo<=x<hi))
                    if more:
                        # The next page may start with a repeated header; it should
                        # never be merged into the previous route.
                        if field=='modal' and more.lower() in ('modal','veículo'): continue
                        rows[-1][field]=clean((rows[-1].get(field,'')+' '+more).strip())

            # Keep a wrapped paragraph together, even if its last line is
            # closer to the next route anchor. A repeated header starts a page.
            def paragraph_column(lo,hi):
                by_row=[[] for _ in pairs]
                if official or not pairs: return by_row
                groups=[]
                for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])):
                    if not lo<=x<hi or sy<pairs[0][0]-14 or sy>pairs[-1][0]+42: continue
                    if not groups or sy-groups[-1][-1][0]>11: groups.append([])
                    groups[-1].append((sy,t))
                for g in groups:
                    mid=(g[0][0]+g[-1][0])/2
                    owner=min(range(len(pairs)),key=lambda i:abs(pairs[i][0]-mid))
                    if abs(mid-pairs[owner][0])<=max(14,(g[-1][0]-g[0][0])/2+16): by_row[owner].extend(t for _,t in g)
                return by_row
            neighborhoods_by_row=paragraph_column(.215,.359)
            bulk_by_row=paragraph_column(.85,1)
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
                plateparts=[] if official and not explicit_plate else [(sy,x,t) for x,sy,t in spans if .699<=x<.758 and not PLATE_HEADER.fullmatch(compact(t)) and top<=sy<bottom and abs(sy-y)<=14]
                plateparts.sort(key=lambda v:(round(v[0]/3),v[1]))
                plate=compact(''.join(t for sy,x,t in plateparts))
                if plate.startswith('SDD-'): plate=plate[4:]
                if not re.fullmatch(r'[A-Z]{3}[0-9][A-Z0-9][0-9]{2}',plate):
                    if explicit_plate and plate not in ('','-','—'): warnings.append(f'{code}: placa não reconhecida: {plate[:25]}.')
                    plate=''
                driver = '' if official else clean(' '.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if .755<=x<.85 and top<=sy<bottom))
                external_id_match=re.search(r'\bID\s*(\d+)\b',driver,re.I)
                external_id=external_id_match.group(1) if external_id_match else ''
                driver = re.sub(r'\bID\s*\d+\b', '', driver, flags=re.I).strip()
                if re.fullmatch(r'[-—]+|não informado|sem motorista',driver,re.I): driver=''
                city = '' if official else clean(' '.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if .12<=x<.215 and top<=sy<bottom))
                city = re.sub(r'[\x00-\x1f]', '', city)
                neighborhoods=clean(' '.join(neighborhoods_by_row[i]))
                def header(lo,hi,pattern):
                    return not official and any(sy<pairs[0][0] and lo<=x<hi and re.match(pattern,compact(t)) for x,sy,t in spans)
                def text_cell(lo,hi,pattern):
                    if not header(lo,hi,pattern): return ''
                    return clean(' '.join(t for x,sy,t in sorted(spans,key=lambda v:(v[1],v[0])) if lo<=x<hi and top<=sy<bottom))
                kind=text_cell(.44,.5,'^TIPO')
                volume=text_cell(.5,.533,'^M[³3]')
                bulky=clean(' '.join(bulk_by_row[i])) if header(.85,1,'^BULK') else ''
                def count(lo,hi,label):
                    if official or not any(sy<pairs[0][0] and lo<=x<hi and re.match(label,compact(t)) for x,sy,t in spans): return None
                    values=[t for x,sy,t in spans if lo<=x<hi and top<=sy<bottom and abs(sy-y)<=5]
                    if len(values)==1 and re.fullmatch(r'\d{1,4}',values[0]): return int(values[0])
                rows.append(dict(routeType=kind,volumeM3=volume,bulkyText=bulky,residential=count(.600,.628,'^RES$'),packages=count(.668,.699,'^PKGS$'),stops=count(.628,.668,'^PARAD'),commercial=count(.568,.600,'^COM$'),cityText=city,neighborhoodText=neighborhoods,driverName=driver,code=code,originalCode=orig,sourceCycle=cyc,regionIds=[f'g{v}' for v in nums if 1<=v<=18],modal=modal,source=f'{cyc}_{orig} | {code}_{cyc} | {cl} | {modal}',clusters=nums,page=page.number+1,plate=plate,externalDriverId=external_id))
    if expected and expected != len(rows): warnings.append(f'O PDF informa {expected} rotas, mas foram reconhecidas {len(rows)}. Confira as páginas.')
    result_meta=dict(expectedCount=expected or len(rows),pageCount=len(pages),pageCounts=page_counts)
    if not rows: return dict(rows=[],pages=pages,date=date,warnings=warnings,**result_meta)
    return dict(rows=rows,layout=next(iter(layouts)) if len(layouts)==1 else 'misto' if layouts else '',date=date,warnings=warnings,**result_meta)

if __name__=='__main__':
    try:
        print(json.dumps(parse(sys.stdin.buffer.read(30*1024*1024+1)),ensure_ascii=False))
    except Exception:
        print(json.dumps({'error':'Não foi possível extrair a tabela deste PDF. Confira se o documento contém texto e não está protegido.'},ensure_ascii=False))
        sys.exit(1)
