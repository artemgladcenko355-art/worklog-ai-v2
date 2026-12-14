"""Собирает js/pdf-font.js: подмножества Liberation Sans (SIL OFL 1.1) для встраивания в PDF.
Запуск: python3 tools/build_font.py   (нужен fontTools). На хостинг файл tools/ загружать не нужно."""
import base64,io
from fontTools.ttLib import TTFont
from fontTools import subset
SRC='/usr/share/fonts/truetype/liberation/LiberationSans-%s.ttf'
CP=list(range(0x20,0x7F))+list(range(0xA0,0x180))+list(range(0x401,0x460))+[0x490,0x491]+list(range(0x2010,0x2016))+list(range(0x2018,0x201F))+[0x2022,0x2026,0x2116,0x20AC,0x2248,0x2264,0x2265,0x2190,0x2191,0x2192,0x2193,0xD7]
def build(style):
    f=TTFont(SRC%style)
    opt=subset.Options();opt.layout_features=[];opt.hinting=False;opt.glyph_names=False;opt.notdef_outline=True;opt.name_IDs=[0,1,2,4,5,6,13,14];opt.drop_tables+=['GSUB','GPOS','GDEF','kern','DSIG'];opt.legacy_kern=False
    s=subset.Subsetter(opt);s.populate(unicodes=CP);s.subset(f)
    cm=f.getBestCmap();hm=f['hmtx'];upm=f['head'].unitsPerEm;go=f.getGlyphOrder()
    ids={g:i for i,g in enumerate(go)}
    m=';'.join('%s:%s:%d'%(format(cp,'x'),format(ids[g],'x'),round(hm[g][0]*1000/upm)) for cp,g in sorted(cm.items()) if g in ids)
    buf=io.BytesIO();f.save(buf);data=buf.getvalue()
    os2=f['OS/2'];hh=f['hhea']
    return dict(d=base64.b64encode(data).decode(),m=m,asc=round(hh.ascent*1000/upm),desc=round(hh.descent*1000/upm),cap=round(getattr(os2,'sCapHeight',0) or 0.7*upm)*1000//upm,bbox=[round(f['head'].xMin*1000/upm),round(f['head'].yMin*1000/upm),round(f['head'].xMax*1000/upm),round(f['head'].yMax*1000/upm)],n=len(go),size=len(data))
r=build('Regular');b=build('Bold')
js='/* Сгенерировано tools/build_font.py. Liberation Sans, SIL Open Font License 1.1 (https://scripts.sil.org/OFL): подмножество символов для PDF. */\nconst PDF_FONT='+__import__('json').dumps({'r':r,'b':b},ensure_ascii=False,separators=(',',':'))+';\n'
open('js/pdf-font.js','w',encoding='utf-8').write(js)
print('glyphs',r['n'],b['n'],'| ttf',r['size']//1024,'KB +',b['size']//1024,'KB | js',len(js)//1024,'KB')
