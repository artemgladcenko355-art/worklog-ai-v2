/* WorkLog — отчёты в PDF. Используют существующие записи календаря и те же расчёты (calc), отдельной системы учёта нет.
   Неизвестные данные не выдумываются и не заменяются нулями: нет окончания смены — нет и длительностей; нет суммы — нет суммы. */
const RP={mode:'day',day:null,week:null,month:null,from:null,to:null,pickMonth:null,pick:new Set(),last:null};
const RP_MONTHS=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const rpWd=k=>['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][new Date(k+'T12:00:00Z').getUTCDay()];
const rpDate=k=>k.split('-').reverse().join('.');
const rpDur=ms=>{const m=Math.round(ms/6e4),h=Math.floor(m/60),r=m%60;return h&&r?`${h} ч ${r} мин`:h?`${h} ч`:`${r} мин`};
const rpMoney=v=>v.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2}).replace(/[\u00a0\u202f]/g,' ')+' zł';
function rpInit(){const t=tk();RP.day=RP.day||t;RP.week=RP.week||t;RP.month=RP.month||t.slice(0,7);RP.from=RP.from||addDays(t,-6);RP.to=RP.to||t;RP.pickMonth=RP.pickMonth||t.slice(0,7)}
const rpReportable=d=>!!(d&&((d.events&&d.events.length)||d.earned!=null||(d.tasks&&d.tasks.length)||d.note||d.place));
const rpWeekStart=k=>addDays(k,-((wday(k)+6)%7));
function rpKeys(mode,p){
 let ks;
 if(mode==='day')ks=[p.day];
 else if(mode==='week'){const a=rpWeekStart(p.week),b=addDays(a,6);ks=Object.keys(D.days).filter(k=>k>=a&&k<=b)}
 else if(mode==='month')ks=Object.keys(D.days).filter(k=>k.startsWith(p.month));
 else if(mode==='period'){const a=p.from<=p.to?p.from:p.to,b=p.from<=p.to?p.to:p.from;ks=Object.keys(D.days).filter(k=>k>=a&&k<=b)}
 else ks=[...p.pick];
 return ks.filter(k=>validKey(k)&&rpReportable(D.days[k])).sort()}
function rpLabel(mode,p,keys){
 if(mode==='day')return rpDate(p.day);
 if(mode==='week'){const a=rpWeekStart(p.week);return `Неделя ${rpDate(a)} – ${rpDate(addDays(a,6))}`}
 if(mode==='month'){const [y,m]=p.month.split('-').map(Number);return `${RP_MONTHS[m-1]} ${y}`}
 if(mode==='period'){const a=p.from<=p.to?p.from:p.to,b=p.from<=p.to?p.to:p.from;return `${rpDate(a)} – ${rpDate(b)}`}
 return `Выбранные дни (${keys.length}): ${rpDate(keys[0])}${keys.length>1?' – '+rpDate(keys[keys.length-1]):''}`}
function rpFile(mode,p,keys){
 if(mode==='day')return `WorkLog_${p.day}.pdf`;if(mode==='month')return `WorkLog_${p.month}.pdf`;
 if(mode==='week'){const a=rpWeekStart(p.week);return `WorkLog_${a}_${addDays(a,6)}.pdf`}
 if(mode==='period')return `WorkLog_${p.from<=p.to?p.from:p.to}_${p.from<=p.to?p.to:p.from}.pdf`;
 return `WorkLog_${keys.length}-days_${keys[0]}.pdf`}

/* ---------- данные дня для отчёта ---------- */
function rpInfo(k,d){
 const c=calc(d),ev=d.events||[],st=ev.find(e=>e.type==='start'),en=ev.find(e=>e.type==='end'),cnt=t=>ev.filter(e=>e.type===t).length;
 const notes=[...new Set([d.place,...ev.filter(e=>e.type==='travel'||e.type==='arrive').map(e=>e.note)].map(x=>(x||'').trim()).filter(Boolean))];
 return{k,d,c,st,en,hasEnd:!!(st&&en),
  travel:cnt('travel')>0||(d.xtravel||0)>0,tClosed:cnt('travel')===cnt('arrive'),
  brk:cnt('bstart')>0||(d.xbreak||0)>0,bClosed:cnt('bstart')===cnt('bend'),
  earned:d.earned!=null?d.earned:null,addr:notes}}

/* ---------- вёрстка ---------- */
const RPL={M:42,TOP:50,BOT:58,INK:[0.1,0.11,0.13],GRAY:[0.36,0.39,0.45],LINE:[0.82,0.84,0.87],TILE:[0.945,0.953,0.965]};
function rpDayBlock(doc,i,W){
 const {k,d,c}=i,parts=[];
 if(i.st&&i.en)parts.push(`Смена ${T(i.st.t)}–${T(i.en.t)} (${rpDur(c.shift)})`);else if(i.st)parts.push(`Смена с ${T(i.st.t)}, окончание не указано`);
 if(i.hasEnd)parts.push(`Работа ${rpDur(c.w)}`);
 if(i.travel&&(i.hasEnd||i.tClosed))parts.push(`В пути ${rpDur(c.tr)}`);
 if(i.brk&&(i.hasEnd||i.bClosed))parts.push(`Перерывы ${rpDur(c.br)}`);
 const timeLines=parts.length?doc.wrap(parts.join('   ·   '),W,9.5,false):[];
 const tasks=(d.tasks||[]).map(t=>t.text+(t.details?` (${t.details})`:'')).join('; ');
 const taskLines=tasks?doc.wrap('Задачи: '+tasks,W,9.5,false):(d.note?doc.wrap('Работа: '+d.note.replace(/\s+/g,' ').slice(0,300),W,9.5,false):[]);
 const addrLines=i.addr.length?doc.wrap('Адрес: '+i.addr.join('; '),W,9.5,false):[];
 const h=6+16+(timeLines.length+taskLines.length+addrLines.length)*12.5+6;
 return{h,draw(y){const M=RPL.M;
  doc.text(M,y+6+11,`${rpWd(k)}, ${rpDate(k)}`,10.5,true,RPL.INK);
  if(i.earned!=null)doc.textRight(M+W,y+6+11,rpMoney(i.earned),10.5,true,RPL.INK);
  let yy=y+6+16;[...timeLines,...taskLines,...addrLines].forEach(l=>{doc.text(M,yy+9,l,9.5,false,RPL.GRAY);yy+=12.5});
  doc.line(M,y+h,M+W,y+h,0.5,RPL.LINE)}}}
function rpTotals(infos){
 const t={days:infos.length,shift:0,shiftN:0,tr:0,trN:0,br:0,brN:0,earn:0,earnN:0,work:0};
 infos.forEach(i=>{if(i.hasEnd){t.shift+=i.c.shift;t.work+=i.c.w;t.shiftN++}
  if(i.travel&&(i.hasEnd||i.tClosed)){t.tr+=i.c.tr;t.trN++}
  if(i.brk&&(i.hasEnd||i.bClosed)){t.br+=i.c.br;t.brN++}
  if(i.earned!=null){t.earn+=i.earned;t.earnN++}});
 return t}
function buildReport(keys,label,mode,fileName){
 if(!keys.length)throw new Error('нет записей для отчёта');
 const infos=keys.map(k=>rpInfo(k,D.days[k])),single=mode==='day'&&keys.length===1,{M,TOP,BOT}=RPL,PW=PdfLib.PW,PH=PdfLib.PH,W=PW-2*M;
 const doc=new PdfLib.Doc(`Отчёт WorkLog: ${label}`);let y=TOP;
 doc.text(M,y+14,single?`Отчёт за ${rpDate(keys[0])}`:'Отчёт о рабочем времени',16,true,RPL.INK);
 doc.textRight(M+W,y+13,`Сформирован ${rpDate(tk())}`,8,false,RPL.GRAY);y+=22;
 if(!single){doc.text(M,y+10,label,10.5,false,RPL.GRAY);y+=16}
 doc.line(M,y+2,M+W,y+2,1,RPL.INK);y+=8;
 const newPage=()=>{doc.addPage();y=TOP-14;doc.text(M,y,`Отчёт о рабочем времени · ${label}`,8,false,RPL.GRAY);y+=10;doc.line(M,y,M+W,y,0.5,RPL.LINE);y+=4};
 infos.forEach(i=>{const b=rpDayBlock(doc,i,W);if(y+b.h>PH-BOT)newPage();b.draw(y);y+=b.h});
 if(!single){
  const t=rpTotals(infos),tiles=[['Рабочих дней',String(t.days)]];
  if(t.shiftN){tiles.push(['Время смен',rpDur(t.shift)],['Время работы',rpDur(t.work)])}
  if(t.trN)tiles.push(['В пути',rpDur(t.tr)]);if(t.brN)tiles.push(['Перерывы',rpDur(t.br)]);if(t.earnN)tiles.push(['Заработано',rpMoney(t.earn)]);
  const notes=[];if(t.shiftN<t.days)notes.push(`Время смен и работа посчитаны по ${t.shiftN} из ${t.days} дней: у остальных не указано окончание смены.`);
  if(t.earnN<t.days)notes.push(`Сумма указана в ${t.earnN} из ${t.days} дней.`);
  const rows=Math.ceil(tiles.length/3),gap=8,tw=(W-2*gap)/3,th=40,noteLines=notes.flatMap(n=>doc.wrap(n,W,8.5,false)),need=18+rows*(th+gap)+noteLines.length*11+4;
  if(y+need>PH-BOT)newPage();
  y+=10;doc.text(M,y+11,'Итого',12,true,RPL.INK);y+=18;
  tiles.forEach((t2,idx)=>{const x=M+(idx%3)*(tw+gap),yy=y+Math.floor(idx/3)*(th+gap);doc.rect(x,yy,tw,th,RPL.TILE);doc.text(x+8,yy+14,t2[0],8.5,false,RPL.GRAY);doc.text(x+8,yy+31,t2[1],12,true,RPL.INK)});
  y+=rows*(th+gap);noteLines.forEach(l=>{doc.text(M,y+8,l,8.5,false,RPL.GRAY);y+=11})}
 const n=doc.pages.length;
 for(let p=0;p<n;p++){doc.setPage(p);doc.line(M,PH-36,M+W,PH-36,0.5,RPL.LINE);doc.text(M,PH-24,`WorkLog · ${label}`,8,false,RPL.GRAY);doc.textRight(M+W,PH-24,`Стр. ${p+1} из ${n}`,8,false,RPL.GRAY)}
 return{bytes:doc.save(),pages:n,name:fileName,days:keys.length}}

/* ---------- интерфейс ---------- */
function rpCard(){
 rpInit();const m=RP.mode,keys=rpKeys(m,RP);
 const chip=(k,t)=>`<button class="chip ${m===k?'on':''}" data-rp-mode="${k}">${t}</button>`;
 let inp='';
 if(m==='day')inp=`<label>День</label><input type="date" data-rp-in="day" value="${RP.day}">`;
 else if(m==='week'){const a=rpWeekStart(RP.week);inp=`<label>Любая дата нужной недели</label><input type="date" data-rp-in="week" value="${RP.week}"><div class="mu" style="font-size:13px;margin-top:4px">Неделя: ${rpDate(a)} – ${rpDate(addDays(a,6))}</div>`}
 else if(m==='month')inp=`<label>Месяц</label><input type="month" data-rp-in="month" value="${RP.month}">`;
 else if(m==='period')inp=`<div class="two" style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label>С</label><input type="date" data-rp-in="from" value="${RP.from}"></div><div><label>По</label><input type="date" data-rp-in="to" value="${RP.to}"></div></div>`;
 else{const pk=Object.keys(D.days).filter(k=>k.startsWith(RP.pickMonth)&&rpReportable(D.days[k])).sort(),[y,mo]=RP.pickMonth.split('-').map(Number);
  inp=`<div class="top" style="margin-top:10px"><button class="btn s sm" data-rp-mv="-1">‹</button><b>${RP_MONTHS[mo-1]} ${y}</b><button class="btn s sm" data-rp-mv="1">›</button></div>
  <div class="r" style="margin-bottom:6px"><button class="btn s sm" data-rp-all>Выбрать все</button><button class="btn s sm" data-rp-none>Снять</button></div>
  ${pk.length?pk.map(k=>`<div class="row"><span>${rpWd(k)}, ${rpDate(k)}${D.days[k].earned!=null?' · '+rpMoney(D.days[k].earned):''}</span><input type="checkbox" data-rp-pick="${k}" ${RP.pick.has(k)?'checked':''} style="width:22px;height:22px"></div>`).join(''):'<div class="mu" style="padding:8px 0">В этом месяце нет записей</div>'}`}
 return`<div class="card" id="rpcard"><h2>Отчёты в PDF</h2><div class="tools" style="margin-bottom:4px">${chip('day','День')}${chip('week','Неделя')}${chip('month','Месяц')}${chip('period','Период')}${chip('days','Выбор дней')}</div>${inp}
 <div class="mu" style="font-size:13px;margin:8px 0">${keys.length?`В отчёт войдёт дней с записями: ${keys.length}.`:'За выбранное время нет записей.'}${m==='days'&&RP.pick.size?` Выбрано дней: ${RP.pick.size}.`:''}</div>
 <button class="btn" data-rp-make ${keys.length?'':'disabled'}>Создать PDF</button></div>`}
const _rpMore=V.more;
V.more=function(){const h=_rpMore(),mark='<div class="card"><h2>Фото и хранилище</h2>',alt='<div class="card"><h2>Резервная копия</h2>';return h.includes(mark)?h.replace(mark,rpCard()+mark):h.replace(alt,rpCard()+alt)};
const _rpDay=V.day;
V.day=function(){return _rpDay().replace('<button class="btn s sm" data-c-day>','<button class="btn s sm" data-rp-day aria-label="Отчёт PDF за этот день">PDF</button><button class="btn s sm" data-c-day>')};

function rpMake(mode,params){
 try{
  const keys=rpKeys(mode,params);if(!keys.length){toast('За выбранное время нет записей');return}
  const r=buildReport(keys,rpLabel(mode,params,keys),mode,rpFile(mode,params,keys));
  if(RP.last&&RP.last.url){try{URL.revokeObjectURL(RP.last.url)}catch(e){}}
  const file=new File([r.bytes],r.name,{type:'application/pdf'});RP.last={file,url:URL.createObjectURL(file),pages:r.pages,days:r.days};
  const d=$('dlg');d.innerHTML=`<h2>PDF готов</h2><div class="mu" style="font-size:13px;margin-bottom:10px">${esc(r.name)}<br>${r.days} дн. · ${r.pages} стр. · ${Math.max(1,Math.round(r.bytes.length/1024))} КБ</div>
   <div class="sheet"><button class="btn" data-rp-share>Поделиться / сохранить в «Файлы»</button><button class="btn s" data-rp-open>Открыть</button><button class="btn s" data-rp-dl>Скачать файл</button></div><div class="acts"><button class="btn s" data-pv-close>Закрыть</button></div>`;
  d.showModal()}
 catch(e){toast('Не удалось создать PDF: '+((e&&e.message)||e))}}
async function rpShare(){
 const f=RP.last&&RP.last.file;if(!f)return;
 try{if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:f.name});return}}catch(e){if(e&&e.name==='AbortError')return}
 rpDownload();toast('Меню «Поделиться» недоступно здесь: файл скачан')}
function rpDownload(){const l=RP.last;if(!l)return;try{const a=document.createElement('a');a.href=l.url;a.download=l.file.name;document.body.appendChild(a);a.click();setTimeout(()=>a.remove(),1500)}catch(e){toast('Не удалось скачать файл')}}
function rpOpen(){const l=RP.last;if(!l)return;const w=window.open(l.url,'_blank');if(!w)toast('Браузер заблокировал открытие: используйте «Скачать файл» или «Поделиться»')}
document.addEventListener('click',e=>{
 const b=e.target.closest&&e.target.closest('[data-rp-mode],[data-rp-make],[data-rp-day],[data-rp-share],[data-rp-open],[data-rp-dl],[data-rp-mv],[data-rp-all],[data-rp-none]');if(!b)return;const s=b.dataset;rpInit();
 if(s.rpMode){RP.mode=s.rpMode;render()}
 else if(s.rpMake!==undefined)rpMake(RP.mode,RP);
 else if(s.rpDay!==undefined){rpMake('day',{...RP,day:sel})}
 else if(s.rpShare!==undefined)rpShare();
 else if(s.rpOpen!==undefined)rpOpen();
 else if(s.rpDl!==undefined)rpDownload();
 else if(s.rpMv!==undefined){const [y,m]=RP.pickMonth.split('-').map(Number),x=new Date(y,m-1+ +s.rpMv,1);RP.pickMonth=x.getFullYear()+'-'+p2(x.getMonth()+1);render()}
 else if(s.rpAll!==undefined){Object.keys(D.days).filter(k=>k.startsWith(RP.pickMonth)&&rpReportable(D.days[k])).forEach(k=>RP.pick.add(k));render()}
 else if(s.rpNone!==undefined){[...RP.pick].filter(k=>k.startsWith(RP.pickMonth)).forEach(k=>RP.pick.delete(k));render()}});
document.addEventListener('change',e=>{const t=e.target;if(!t.dataset)return;
 if(t.dataset.rpIn){if(t.value){RP[t.dataset.rpIn]=t.value;render()}}
 else if(t.dataset.rpPick){if(t.checked)RP.pick.add(t.dataset.rpPick);else RP.pick.delete(t.dataset.rpPick);render()}});
