/* WorkLog — минимальный генератор PDF без внешних библиотек.
   A4, встроенный шрифт Liberation Sans (js/pdf-font.js): кириллица, польские буквы, типографские знаки.
   Текст в PDF остаётся текстом: его можно выделять, копировать и искать. Совместим с просмотром на iPhone и компьютере. */
const PdfLib=(()=>{
 const PW=595.28,PH=841.89,cache={};
 const ALT={0x202f:0x20,0x2009:0x20,0x2007:0x20,0x2002:0x20,0x2003:0x20,0x2011:0x2d,0x2212:0x2d,0xa0:0x20};
 const font=k=>cache[k]||(cache[k]=(()=>{const s=PDF_FONT[k],map=new Map(),w=new Map();
  s.m.split(';').forEach(t=>{const p=t.split(':'),g=parseInt(p[1],16);map.set(parseInt(p[0],16),g);w.set(g,+p[2])});
  const bin=atob(s.d),b=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)b[i]=bin.charCodeAt(i);return{s,map,w,b}})());
 const num=n=>String(Math.round(n*100)/100),h4=n=>n.toString(16).padStart(4,'0');
 const u16=s=>{let o='FEFF';for(const ch of s){const c=ch.codePointAt(0);if(c>0xFFFF){const v=c-0x10000;o+=h4(0xD800+(v>>10))+h4(0xDC00+(v&0x3FF))}else o+=h4(c)}return o};
 class Doc{
  constructor(title){this.title=title;this.pages=[];this.used={r:new Map(),b:new Map()};this.addPage()}
  addPage(){this.cur=[];this.pages.push(this.cur);return this.pages.length-1}
  setPage(i){this.cur=this.pages[i]}
  glyph(cp,k){const f=font(k);if(f.map.has(cp))return[f.map.get(cp),cp];const a=ALT[cp];if(a&&f.map.has(a))return[f.map.get(a),a];return[f.map.get(0x3f),0x3f]}
  width(str,size,bold){const k=bold?'b':'r',f=font(k);let w=0;for(const ch of str){w+=f.w.get(this.glyph(ch.codePointAt(0),k)[0])||500}return w*size/1000}
  text(x,y,str,size,bold,col){
   if(!str)return;const k=bold?'b':'r',used=this.used[k];let h='';
   for(const ch of str){const [g,cp]=this.glyph(ch.codePointAt(0),k);used.set(g,cp);h+=h4(g)}
   this.cur.push(`BT /${bold?'F2':'F1'} ${num(size)} Tf ${(col||[0,0,0]).map(num).join(' ')} rg ${num(x)} ${num(PH-y)} Td <${h}> Tj ET`)}
  textRight(xr,y,str,size,bold,col){this.text(xr-this.width(str,size,bold),y,str,size,bold,col)}
  line(x1,y1,x2,y2,w,col){this.cur.push(`${num(w)} w ${(col||[0,0,0]).map(num).join(' ')} RG ${num(x1)} ${num(PH-y1)} m ${num(x2)} ${num(PH-y2)} l S`)}
  rect(x,y,w,h,fill){this.cur.push(`${fill.map(num).join(' ')} rg ${num(x)} ${num(PH-y-h)} ${num(w)} ${num(h)} re f`)}
  wrap(str,maxW,size,bold){
   const out=[];let line='';
   const put=w=>{if(!line){line=w;return}const t=line+' '+w;if(this.width(t,size,bold)<=maxW)line=t;else{out.push(line);line=w}};
   for(const word of String(str).split(/\s+/).filter(Boolean)){
    if(this.width(word,size,bold)<=maxW){put(word);continue}
    let part='';for(const ch of word){if(this.width(part+ch,size,bold)>maxW&&part){put(part);out.push(line);line='';part=''}part+=ch}if(part)put(part)}
   if(line)out.push(line);return out.length?out:['']}
  save(){
   const enc=new TextEncoder(),chunks=[],offs=[];let len=0;
   const push=c=>{const u=typeof c==='string'?enc.encode(c):c;chunks.push(u);len+=u.length};
   const obj=(id,...body)=>{offs[id]=len;push(`${id} 0 obj\n`);body.forEach(push);push('\nendobj\n')};
   const stream=(id,dict,bytes)=>obj(id,`<<${dict}/Length ${bytes.length}>>\nstream\n`,bytes,'\nendstream');
   push('%PDF-1.4\n');push(new Uint8Array([0x25,0xE2,0xE3,0xCF,0xD3,0x0A]));
   const n=this.pages.length,firstPage=14,ids=this.pages.map((_,i)=>firstPage+i*2);
   obj(1,'<</Type/Catalog/Pages 2 0 R>>');
   obj(2,`<</Type/Pages/Kids[${ids.map(i=>i+' 0 R').join(' ')}]/Count ${n}>>`);
   const d=new Date(),p2=x=>String(x).padStart(2,'0');
   obj(3,`<</Title<${u16(this.title)}>/Producer<${u16('WorkLog')}>/Creator<${u16('WorkLog')}>/CreationDate(D:${d.getUTCFullYear()}${p2(d.getUTCMonth()+1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z)>>`);
   [['r',4,'AAAAAA+LiberationSans',80],['b',9,'BBBBBB+LiberationSans-Bold',140]].forEach(([k,base,name,stemv])=>{
    const f=font(k),s=f.s,gids=[...this.used[k].keys()].sort((a,b)=>a-b);
    obj(base,`<</Type/Font/Subtype/Type0/BaseFont/${name}/Encoding/Identity-H/DescendantFonts[${base+1} 0 R]/ToUnicode ${base+4} 0 R>>`);
    obj(base+1,`<</Type/Font/Subtype/CIDFontType2/BaseFont/${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${base+2} 0 R/DW 500/W[${gids.map(g=>`${g}[${f.w.get(g)||500}]`).join(' ')}]/CIDToGIDMap/Identity>>`);
    obj(base+2,`<</Type/FontDescriptor/FontName/${name}/Flags 32/FontBBox[${s.bbox.join(' ')}]/ItalicAngle 0/Ascent ${s.asc}/Descent ${s.desc}/CapHeight ${s.cap}/StemV ${stemv}/FontFile2 ${base+3} 0 R>>`);
    stream(base+3,`/Length1 ${f.b.length}`,f.b);
    const ents=gids.map(g=>`<${h4(g)}> <${u16(String.fromCodePoint(this.used[k].get(g))).slice(4)}>`);let cm='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>> def\n/CMapName/Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for(let i=0;i<ents.length;i+=100){const c=ents.slice(i,i+100);cm+=`${c.length} beginbfchar\n${c.join('\n')}\nendbfchar\n`}
    cm+='endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';stream(base+4,'',enc.encode(cm))});
   this.pages.forEach((ops,i)=>{
    obj(ids[i],`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PW} ${PH}]/Resources<</Font<</F1 4 0 R/F2 9 0 R>>>>/Contents ${ids[i]+1} 0 R>>`);
    stream(ids[i]+1,'',enc.encode(ops.join('\n')))});
   const size=firstPage+n*2,xr=len;push(`xref\n0 ${size}\n0000000000 65535 f \n`);
   for(let i=1;i<size;i++)push(String(offs[i]).padStart(10,'0')+' 00000 n \n');
   push(`trailer\n<</Size ${size}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${xr}\n%%EOF\n`);
   const out=new Uint8Array(len);let p=0;chunks.forEach(c=>{out.set(c,p);p+=c.length});return out}
 }
 return{Doc,PW,PH}})();
