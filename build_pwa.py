import pathlib, shutil, struct, zlib, sys, subprocess
subprocess.run([sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check', '--target', '.pdfdeps', 'PyMuPDF==1.26.7'], check=True)
out=pathlib.Path('public');out.mkdir(exist_ok=True)
for name in ['index.html','board.js','board.css','manifest.webmanifest','icon.svg','sync-core.js','wave-reader.js','v2.js','ui-refresh.css']:
    shutil.copyfile(name,out/name)
def png(n):
    def px(x,y):
        x=x*192/n;y=y*192/n
        body=(29<=x<=110 and 64<=y<=119) or (110<=x<=155 and 81<=y<=119 and (x<=137 or y>=x-55))
        wheels=any((x-cx)**2+(y-125)**2<=14**2 for cx in (59,135))
        hubs=any((x-cx)**2+(y-125)**2<=6**2 for cx in (59,135))
        window=(120<=x<=138 and 88<=y<=101)
        return (20,35,55) if hubs or window or not(body or wheels) else (255,255,255)
    raw=b''.join(b'\0'+bytes(c for x in range(n) for c in px(x,y)) for y in range(n))
    def chunk(t,d):return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',n,n,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b'')
for n in [192,512]:
    (out/f'icon-{n}.png').write_bytes(png(n))

# PDF.js is bundled, never fetched from a third-party CDN on the device.
import hashlib, json
pdfroot=pathlib.Path('node_modules/pdfjs-dist')
pdfout=out/'pdfjs';pdfout.mkdir(exist_ok=True)
for name in ['pdf.min.mjs','pdf.worker.min.mjs']:
    shutil.copyfile(pdfroot/'legacy'/'build'/name,pdfout/name)
for folder in ['cmaps','standard_fonts','wasm']:
    if (pdfroot/folder).is_dir():
        shutil.copytree(pdfroot/folder,pdfout/folder,dirs_exist_ok=True)
# Bundle OCR scripts locally; language model is downloaded by the worker.
ocrout=out/'ocr';ocrout.mkdir(exist_ok=True)
for name in ['tesseract.min.js','worker.min.js']:
    shutil.copyfile(pathlib.Path('node_modules/tesseract.js/dist')/name,ocrout/name)
for f in pathlib.Path('node_modules/tesseract.js-core').glob('*.wasm*'):
    shutil.copyfile(f,ocrout/f.name)
# Inline the two app scripts so a cached HTML document never mixes versions.
index=out/'index.html'
html=index.read_text()
for name in ['board.js','sync-core.js','wave-reader.js','v2.js']:
    script=(out/name).read_text().replace('</script','<\\/script')
    html=html.replace('<script src="'+name+'"></script>','<script>\n'+script+'\n</script>')
index.write_text(html)
subprocess.run(['node','guide.js'],check=True)
paths=sorted(p.relative_to(out).as_posix() for p in out.rglob('*') if p.is_file() and p.name!='sw.js')
digest=hashlib.sha256()
for p in paths:
    digest.update(p.encode());digest.update((out/p).read_bytes())
cache='decargo-shell-v2-'+digest.hexdigest()[:12]
template=pathlib.Path('sw.js').read_text()
(out/'sw.js').write_text(template.replace('__CACHE__',json.dumps(cache)).replace('__ASSETS__',json.dumps(['./']+['./'+p for p in paths])))
print('DECARGO PWA built:',cache,len(paths),'assets')
