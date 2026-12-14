const KEY='worklog-ai-v1';
let D;try{D=JSON.parse(localStorage.getItem(KEY))}catch(e){}
D=D||{days:{},set:{rate:40,pTravel:true,pBreak:false,cats:['Погрузка','Разгрузка','Перенос мебели','Демонтаж','Уборка','Перевозка','Другое']}};
const migrate=()=>{
 if(!D.v){try{localStorage.setItem(KEY+'-v1-backup',JSON.stringify(D))}catch(e){}D.chat=[];D.undo=[]}
 else if(D.v===2){try{localStorage.setItem(KEY+'-v2-backup',JSON.stringify(D))}catch(e){}}
 D.days=D.days||{};D.set=D.set||{};if(D.set.rate==null)D.set.rate=40;if(D.set.confirm===undefined)D.set.confirm=true;if(!D.set.aiProvider)D.set.aiProvider='local';
 ['chat','undo','actions','trash'].forEach(k=>{if(!Array.isArray(D[k]))D[k]=[]});
 D.trash=D.trash.filter(t=>Date.now()-t.at<30*864e5);
 if(!Array.isArray(D.chats)||!D.chats.length){D.chats=[{id:'c'+Date.now().toString(36),name:'Чат 1',at:Date.now(),named:true,msgs:Array.isArray(D.chat)?D.chat:[]}]}
 delete D.chat;D.chats.forEach(c=>{if(!Array.isArray(c.msgs))c.msgs=[]});
 if(!D.chats.some(c=>c.id===D.chatId))D.chatId=D.chats[0].id;
 D.v=3};migrate();
let saveWarned=0;
const save=quiet=>{try{localStorage.setItem(KEY,JSON.stringify(D));return true}catch(e){if(!quiet&&Date.now()-saveWarned>4000){saveWarned=Date.now();try{toast('Не удалось сохранить: в хранилище браузера нет места. Удалите ненужные чаты или фото.')}catch(x){}}return false}};
const $=id=>document.getElementById(id);
const p2=n=>String(n).padStart(2,'0');
const TZ='Europe/Warsaw';
const _tzf=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const tzp=t=>{const o={};_tzf.formatToParts(new Date(t)).forEach(p=>o[p.type]=p.value);return o};
const dk=t=>{const o=tzp(t);return o.year+'-'+o.month+'-'+o.day};
const T=t=>{const o=tzp(t);return o.hour+':'+o.minute};
const tzOff=t=>{const o=tzp(t);return Date.UTC(+o.year,+o.month-1,+o.day,+o.hour,+o.minute,+o.second)-Math.floor(t/1000)*1000};
function stamp(k,hhmm){const [y,m,d]=k.split('-').map(Number),[h,mi]=hhmm.split(':').map(Number),g=Date.UTC(y,m-1,d,h,mi);let t=g-tzOff(g);t=g-tzOff(t);return t}
const tk=()=>dk(Date.now());
const ldk=x=>x.getFullYear()+'-'+p2(x.getMonth()+1)+'-'+p2(x.getDate());
const Dt=k=>new Date(k+'T12:00:00Z').toLocaleDateString('pl-PL',{timeZone:'UTC'});
const DL=k=>new Date(k+'T12:00:00Z').toLocaleDateString('ru-RU',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'});
const M=n=>(n||0).toLocaleString('pl-PL',{style:'currency',currency:'PLN'});
const H=ms=>{const m=Math.round(ms/6e4);return Math.floor(m/60)+' ч '+p2(m%60)+' мин'};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const APP_BUILD='worklog-v6';
let _toastT=0;
const toast=(t,ms=1800)=>{const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(_toastT);_toastT=setTimeout(()=>e.classList.remove('on'),ms)};
const uid=()=>Math.random().toString(36).slice(2,9);
const NEXT={start:{idle:'work'},travel:{work:'travel'},arrive:{travel:'work'},bstart:{work:'brk',travel:'brk'},end:{work:'done',travel:'done'}};
const LBL={start:'Начало работы',travel:'Выезд / поездка',arrive:'Прибытие на объект',bstart:'Начало перерыва',bend:'Конец перерыва',end:'Завершение смены'};
const STL={idle:['Не работаю','#8b97a8'],work:['Работаю','var(--wk)'],travel:['В пути','var(--tr)'],brk:['Перерыв','var(--br)'],done:['Смену завершил','var(--ac)']};
const COLS={work:'var(--wk)',travel:'var(--tr)',brk:'var(--br)'};
const valid=(t,st)=>t==='bend'?st==='brk':!!(NEXT[t]||{})[st];

function calc(d){
 const ev=[...(d?.events||[])].sort((a,b)=>a.t-b.t);let st='idle',pv='work',w=0,tr=0,br=0,last=null;
 const iv=[],add=(k,a,b)=>{const du=b-a;if(k==='work')w+=du;else if(k==='travel'){tr+=du;iv.push([a,b])}else if(k==='brk'){br+=du;iv.push([a,b])}};
 ev.forEach(e=>{
  if(last&&last.st!=='idle'&&last.st!=='done')add(last.st,last.t,e.t);
  if(e.type==='bend'){if(st==='brk')st=pv}else{if(e.type==='bstart')pv=st;st=(NEXT[e.type]||{})[st]||st}
  last={t:e.t,st};
 });
 const live=last&&last.st!=='idle'&&last.st!=='done'&&dk(last.t)===tk();
 if(live)add(last.st,last.t,Date.now());
 const s=ev[0]?.t,endEv=ev.find(e=>e.type==='end'),en=endEv?endEv.t:live?Date.now():last?.t;
 const shift=s?Math.max(0,en-s):0;
 /* явные интервалы работы («работал с 9 до 12»): работа = только они, за вычетом дороги и перерывов; остальное время смены «не распределено» */
 const hasW=!!(d&&d.wseg&&d.wseg.length&&s);
 if(hasW){const mg=a=>{const o=[];a.filter(x=>x[1]>x[0]).sort((p,q)=>p[0]-q[0]).forEach(x=>{const l=o[o.length-1];if(l&&x[0]<=l[1])l[1]=Math.max(l[1],x[1]);else o.push([x[0],x[1]])});return o},len=a=>a.reduce((n,x)=>n+x[1]-x[0],0);
  const W=mg(d.wseg.map(x=>[Math.max(x.s,s),Math.min(x.e,en)])),X=mg(iv);let ov=0;W.forEach(a=>X.forEach(b=>{ov+=Math.max(0,Math.min(a[1],b[1])-Math.max(a[0],b[0]))}));w=len(W)-ov}
 const xb=(d?.xbreak||0)*6e4,xt=(d?.xtravel||0)*6e4;
 if(xb){w=Math.max(0,w-xb);br+=xb}if(xt){w=Math.max(0,w-xt);tr+=xt}
 const idle=hasW?Math.max(0,shift-(w+tr+br)):0;
 const S=D.set,auto=(w+(S.pTravel?tr:0)+(S.pBreak?br:0))/36e5*S.rate;
 const earned=d&&d.earned!=null?d.earned:auto;
 return{st,w,tr,br,idle,shift,s,en,auto,earned,manual:d&&d.earned!=null,r1:shift?earned/(shift/36e5):0,r2:w?earned/(w/36e5):0,n:ev.length,tasks:(d?.tasks||[]).length};
}
function getDay(k,create){if(create&&!D.days[k])D.days[k]={events:[],tasks:[],earned:null,note:'',log:[]};return D.days[k]}
function log(d,x){d.log.push({at:Date.now(),x})}
function addEv(k,type,t,note){
 const d=getDay(k,1);d.events.push({id:uid(),t,type,note:note||''});log(d,'Добавлено: '+LBL[type]+' в '+T(t));save();
}
function stats(c){return`<div class="g"><div class="st"><b>${M(c.earned)}</b><span>Заработок${c.manual?'':' (по ставке)'}</span></div><div class="st"><b>${c.n?T(c.s):'—'}</b><span>Начало дня</span></div>
<div class="st"><b>${H(c.shift)}</b><span>Длительность смены</span></div><div class="st"><b>${H(c.w)}</b><span>Чистая работа</span></div>
<div class="st"><b>${H(c.tr)}</b><span>В пути</span></div><div class="st"><b>${H(c.br)}</b><span>Отдых</span></div>
<div class="st"><b>${M(c.r1)}/ч</b><span>Ставка за смену</span></div><div class="st"><b>${M(c.r2)}/ч</b><span>Ставка за чистую работу</span></div>
<div class="st"><b>${c.tasks}</b><span>Задач выполнено</span></div>${c.idle>=6e4?`<div class="st"><b>${H(c.idle)}</b><span>Не распределено</span></div>`:''}</div>`}

let view='home',cm=tk().slice(0,7),sel=tk(),q='',rng='m',cf='',ct='';
const ICO={home:'<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',stat:'<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',more:'<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>'};
const TABS=[['home','Сегодня'],['cal','Календарь'],['stat','Аналитика'],['more','Ещё']];

const V={
home(){
 const k=tk(),d=getDay(k),c=calc(d),s=STL[c.st];
 const qb=[['travel','Начать поездку'],['arrive','Прибыли на объект'],['bstart','Начать перерыв'],['bend','Закончить перерыв'],['start','Начать работу'],['end','Завершить работу']];
 const main=c.st==='idle'?['start','Начать смену',0]:c.st==='done'?['',`Смена завершена в ${T(c.en)}`,1]:c.st==='brk'?['bend','Закончить перерыв',0]:['end','Завершить смену',0];
 return`<div class="top"><div><h1>WorkLog AI</h1><div class="sub">${DL(k)} · ${Dt(k)}</div></div><span class="pill" style="background:${s[1]}">${s[0]}</span></div>
 <button class="btn big" data-ev="${main[0]}" ${main[2]?'disabled':''}>${main[1]}</button>
 <div class="card"><label style="margin-top:0">Объект или адрес (попадёт в следующее событие)</label><input id="obj" placeholder="Например, ul. Marszałkowska 10">
 <div class="g" style="margin-top:10px">${qb.map(b=>`<button class="btn s" data-ev="${b[0]}" ${valid(b[0],c.st)?'':'disabled'}>${b[1]}</button>`).join('')}<button class="btn s" data-act="task" style="grid-column:span 2">+ Добавить задачу</button></div></div>
 <div id="live">${stats(c)}</div>`;
},
cal(){
 const [y,m]=cm.split('-').map(Number),first=new Date(y,m-1,1),off=(first.getDay()+6)%7,n=new Date(y,m,0).getDate();
 let cells='';for(let i=0;i<off;i++)cells+='<button class="e"></button>';
 for(let i=1;i<=n;i++){const k=`${cm}-${p2(i)}`,d=getDay(k),c=d&&(d.events.length||d.earned!=null)?calc(d):null;
  cells+=`<button data-day="${k}" class="${k===tk()?'td':''}">${i}<small>${c?Math.round(c.earned)+' zł':'&nbsp;'}</small></button>`}
 const ql=q.toLowerCase();
 const keys=Object.keys(D.days).filter(k=>{const d=D.days[k];if(!d.events.length&&!d.tasks.length&&!d.note)return false;
  if(ql)return(Dt(k)+' '+d.note+' '+d.tasks.map(t=>t.cat+' '+t.text).join(' ')+' '+d.events.map(e=>e.note).join(' ')).toLowerCase().includes(ql);return k.startsWith(cm)}).sort().reverse();
 return`<h1>Календарь</h1><div class="sub">Нажмите на дату, чтобы открыть день или добавить запись задним числом</div>
 <div class="card"><div class="top"><button class="btn s sm" data-mv="-1">‹</button><b>${first.toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</b><button class="btn s sm" data-mv="1">›</button></div>
 <div class="cal">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>`<div class="h">${x}</div>`).join('')}${cells}</div></div>
 <input id="q" placeholder="Поиск по дате, объекту, задаче, комментарию" value="${esc(q)}" style="margin-bottom:12px">
 ${keys.map(k=>{const d=D.days[k],c=calc(d);return`<div class="card" data-day="${k}" style="cursor:pointer"><div class="top"><b>${Dt(k)}</b><b>${M(c.earned)}</b></div>
 <div class="mu">${c.n?`${T(c.s)}–${c.en&&d.events.some(e=>e.type==='end')?T(c.en):'…'} · смена ${H(c.shift)} · работа ${H(c.w)}`:'Нет событий'}</div>
 <div class="mu">В пути ${H(c.tr)} · отдых ${H(c.br)} · ${M(c.r1)}/ч</div>${d.place?`<div class="mu">📍 ${esc(d.place)}</div>`:''}${d.photos&&d.photos.length?`<div class="mu">📷 ${d.photos.length}</div>`:''}${d.note?`<div style="margin-top:6px">${esc(d.note)}</div>`:''}</div>`}).join('')||'<div class="mu" style="text-align:center;padding:20px">Записей нет. Выберите дату, чтобы добавить.</div>'}`;
},
day(){
 const k=sel,d=getDay(k),c=calc(d),ev=d?[...d.events].sort((a,b)=>a.t-b.t):[];
 const cats=D.set.cats.map(x=>`<option>${esc(x)}</option>`).join('');
 let st='idle',pv='work';const colr=[];
 ev.forEach(e=>{if(e.type==='bend'){if(st==='brk')st=pv}else{if(e.type==='bstart')pv=st;st=(NEXT[e.type]||{})[st]||st}colr.push(COLS[st]||'var(--mu)')});
 return`<div class="top"><button class="btn s sm" data-back>‹ Назад</button><div class="r"><b>${Dt(k)}</b><button class="btn s sm" data-c-day>AI-чат дня</button></div></div><div class="sub">${DL(k)}</div>
 ${stats(c)}
 <div class="card" style="margin-top:12px"><h2>Заработок и комментарий</h2><label style="margin-top:0">Сумма за день, zł (пусто — расчёт по ставке: ${M(c.auto)})</label>
 <input type="number" step="0.01" min="0" data-f="earned" value="${d&&d.earned!=null?d.earned:''}" inputmode="decimal">
 <label>Краткое описание работы и комментарий</label><textarea data-f="note" style="font:inherit">${esc(d?.note||'')}</textarea>
 <label>Адрес / этаж</label><input data-f="place" value="${esc(d?.place||'')}" placeholder="Например, ul. Prosta 5, 3 piętro">
 <label>Примечания</label><textarea data-f="extra" style="font:inherit;min-height:60px">${esc(d?.extra||'')}</textarea>
 ${d&&d.xbreak?`<div class="mu" style="margin-top:8px">Перерыв без точного времени: ${d.xbreak} мин (учтён в отдыхе)</div>`:''}${d&&d.xtravel?`<div class="mu" style="margin-top:8px">Дорога без точного времени: ${d.xtravel} мин (учтена в «В пути»)</div>`:''}
 ${d&&d.orig?`<details style="margin-top:10px"><summary class="mu">Исходный текст записи</summary><div style="white-space:pre-wrap;font-size:13px;margin-top:6px">${esc(d.orig)}</div></details>`:''}</div>
 <div class="card"><h2>Хронология</h2>${ev.map((e,i)=>`<div class="ev"><span class="dot" style="background:${colr[i]}"></span><div><b>${LBL[e.type]}</b></div><input type="time" data-et="${e.id}" value="${T(e.t)}">
 <span></span><input data-en="${e.id}" placeholder="Объект, комментарий" value="${esc(e.note)}"><button class="btn s sm" data-del="${e.id}">Удалить</button></div>`).join('')||'<div class="mu">Событий пока нет</div>'}
 <label>Добавить событие</label><div class="r"><select id="nt">${Object.keys(LBL).map(t=>`<option value="${t}">${LBL[t]}</option>`).join('')}</select><input type="time" id="ntm" value="${k===tk()?T(Date.now()):'08:00'}" style="width:100px"><button class="btn sm" data-addev>Добавить</button></div></div>
 ${d&&d.wseg&&d.wseg.length?`<div class="card"><h2>Интервалы работы</h2>${d.wseg.slice().sort((a,b)=>a.s-b.s).map((w,i)=>`<div class="row"><span>${T(w.s)}–${T(w.e)} <span class="mu">(${H(w.e-w.s)})</span></span><button class="btn s sm" data-wsdel="${d.wseg.indexOf(w)}" aria-label="Удалить интервал">Удалить</button></div>`).join('')}<div class="mu" style="font-size:12px;margin-top:6px">Работа считается по этим интервалам. Остальное время смены (если есть) показано как «Не распределено».</div></div>`:''}<div class="card"><h2>Задачи (${c.tasks})</h2>${(d?.tasks||[]).map(t=>`<div class="tk"><div class="row" style="border:0;padding-bottom:4px"><div><span class="chip">${esc(t.cat)}</span>${esc(t.text)}${t.details?`<div class="mu" style="font-size:13px">${esc(t.details)}</div>`:''}</div><div class="r" style="flex:none"><button class="btn s sm" data-ph-add="${t.id}" aria-label="Добавить фото к задаче">📷</button><button class="btn s sm" data-deltask="${t.id}" aria-label="Удалить задачу">✕</button></div></div>${typeof phGrid==='function'?phGrid(d,t.id):''}</div>`).join('')||'<div class="mu">Задач нет</div>'}
 <div class="r" style="margin-top:10px"><select id="tc" style="width:40%">${cats}</select><input id="tt" placeholder="Что сделано"><button class="btn sm" data-addtask>+</button></div></div>
 <div class="card"><h2>Фото дня</h2>${typeof phGrid==='function'?phGrid(d,null):''}<div class="mu" style="font-size:13px;margin:6px 0">Фото без привязки к задаче. Чтобы привязать к задаче, нажмите 📷 у нужной задачи или откройте фото.</div><button class="btn s sm" data-ph-add="">📷 Добавить фото</button></div>
 <div class="card"><h2>История изменений</h2>${(d?.log||[]).slice().reverse().slice(0,20).map(l=>`<div class="row" style="font-size:13px"><span>${esc(l.x)}</span><span class="mu">${Dt(dk(l.at))} ${T(l.at)}</span></div>`).join('')||'<div class="mu">Изменений нет</div>'}</div>`;
},
stat(){
 const nk=tk().split('-').map(Number),now=new Date(nk[0],nk[1]-1,nk[2]);let a,b;
 if(rng==='w'){const o=(now.getDay()+6)%7;a=new Date(now.getFullYear(),now.getMonth(),now.getDate()-o);b=new Date(a.getFullYear(),a.getMonth(),a.getDate()+6)}
 else if(rng==='m'){a=new Date(now.getFullYear(),now.getMonth(),1);b=new Date(now.getFullYear(),now.getMonth()+1,0)}
 else if(rng==='y'){a=new Date(now.getFullYear(),0,1);b=new Date(now.getFullYear(),11,31)}
 else{a=cf?new Date(cf+'T12:00'):now;b=ct?new Date(ct+'T12:00'):now}
 const A=ldk(a),B=ldk(b),keys=Object.keys(D.days).filter(k=>k>=A&&k<=B&&(D.days[k].events.length||D.days[k].earned!=null)).sort();
 const cs=keys.map(k=>({k,...calc(D.days[k])}));const sum=f=>cs.reduce((x,c)=>x+f(c),0);
 const span=(b-a)/864e5,mode=span<=14?'d':span<=120?'w':'m',bk={};
 const bkey=k=>{const x=new Date(k+'T12:00');if(mode==='d')return k;if(mode==='m')return k.slice(0,7);x.setDate(x.getDate()-(x.getDay()+6)%7);return ldk(x)};
 cs.forEach(c=>{const z=bkey(c.k);bk[z]=(bk[z]||0)+c.earned});
 const bs=Object.keys(bk).sort(),mx=Math.max(1,...bs.map(z=>bk[z])),w=Math.min(60,500/Math.max(bs.length,1));
 const lab=z=>mode==='m'?z.slice(5)+'.'+z.slice(2,4):z.slice(8)+'.'+z.slice(5,7);
 const best=cs.reduce((x,c)=>!x||c.earned>x.earned?c:x,null),long=cs.reduce((x,c)=>!x||c.shift>x.shift?c:x,null),tot=sum(c=>c.earned),sh=sum(c=>c.shift);
 return`<h1>Аналитика</h1><div class="sub">${Dt(A)} – ${Dt(B)}</div>
 <div class="seg">${[['w','Неделя'],['m','Месяц'],['y','Год'],['c','Период']].map(r=>`<button class="btn ${rng===r[0]?'':'s'} sm" data-rng="${r[0]}">${r[1]}</button>`).join('')}</div>
 ${rng==='c'?`<div class="r" style="margin-bottom:12px"><input type="date" data-cf value="${cf}"><input type="date" data-ct value="${ct}"></div>`:''}
 <div class="g"><div class="st"><b>${M(tot)}</b><span>Заработок</span></div><div class="st"><b>${cs.length}</b><span>Рабочих дней</span></div>
 <div class="st"><b>${H(sh)}</b><span>Часов в смене</span></div><div class="st"><b>${cs.length?H(sh/cs.length):'—'}</b><span>В среднем за смену</span></div>
 <div class="st"><b>${sh?M(tot/(sh/36e5)):M(0)}/ч</b><span>Средняя ставка</span></div><div class="st"><b>${cs.length?M(tot/cs.length):M(0)}</b><span>В среднем за день</span></div>
 <div class="st"><b>${H(sum(c=>c.tr))}</b><span>Время поездок</span></div><div class="st"><b>${H(sum(c=>c.br))}</b><span>Время отдыха</span></div>
 <div class="st"><b>${best?M(best.earned):'—'}</b><span>Лучший день${best?' · '+Dt(best.k):''}</span></div><div class="st"><b>${long?H(long.shift):'—'}</b><span>Длиннейший день${long?' · '+Dt(long.k):''}</span></div></div>
 <div class="card" style="margin-top:12px"><h2>Динамика заработка</h2>${bs.length?`<div style="overflow-x:auto"><svg viewBox="0 0 540 190" style="min-width:${Math.max(300,bs.length*40)}px;width:100%">${bs.map((z,i)=>{const h=bk[z]/mx*125,x=20+i*w+w*.15;return`<rect x="${x}" y="${145-h}" width="${w*.7}" height="${Math.max(h,2)}" rx="4" fill="var(--ac)"><title>${lab(z)}: ${M(bk[z])}</title></rect><text x="${x+w*.35}" y="165" text-anchor="middle">${lab(z)}</text><text x="${x+w*.35}" y="${139-h}" text-anchor="middle">${Math.round(bk[z])}</text>`}).join('')}</svg></div>`:'<div class="mu">Нет данных за период</div>'}</div>`;
},
more(){
 const S=D.set;
 const csv=['Дата;Начало;Конец;Смена, мин;Работа, мин;В пути, мин;Отдых, мин;Заработок, PLN;Ставка за смену;Ставка за работу;Задач;Комментарий;Место'].concat(Object.keys(D.days).sort().filter(k=>D.days[k].events.length||D.days[k].earned!=null).map(k=>{const d=D.days[k],c=calc(d),m=x=>Math.round(x/6e4);
  return[Dt(k),c.n?T(c.s):'',d.events.some(e=>e.type==='end')?T(c.en):'',m(c.shift),m(c.w),m(c.tr),m(c.br),c.earned.toFixed(2),c.r1.toFixed(2),c.r2.toFixed(2),c.tasks,'"'+(d.note||'').replace(/"/g,'""')+'"','"'+(d.place||'').replace(/"/g,'""')+'"'].join(';')})).join('\n');
 return`<h1>Настройки</h1><div class="sub">Ставка, категории, резервная копия</div>
 <div class="card"><h2>Оплата</h2><label style="margin-top:0">Стандартная ставка, zł/ч</label><input type="number" min="0" step="0.5" data-s="rate" value="${S.rate}" inputmode="decimal">
 <div class="row"><span>Поездки оплачиваются</span><input type="checkbox" data-s="pTravel" ${S.pTravel?'checked':''} style="width:22px;height:22px"></div>
 <div class="row"><span>Перерывы оплачиваются</span><input type="checkbox" data-s="pBreak" ${S.pBreak?'checked':''} style="width:22px;height:22px"></div>
 <div class="mu" style="font-size:12px">Если за день указана своя сумма (фикс за смену или объект), она заменяет расчёт, а фактическая ставка в час всё равно считается.</div></div>
 <div class="card"><h2>Категории работ</h2>${S.cats.map((c,i)=>`<span class="chip">${esc(c)} <a data-rc="${i}" style="cursor:pointer;color:var(--bad)">✕</a></span>`).join('')}
 <div class="r" style="margin-top:10px"><input id="nc" placeholder="Новая категория"><button class="btn sm" data-addcat>+</button></div></div>
 <div class="card"><h2>Резервная копия</h2><div class="mu" style="font-size:13px;margin-bottom:8px">Данные хранятся только на этом устройстве. Раз в неделю скачивайте файл и сохраняйте его в «Файлах» или iCloud Drive.</div>
 <textarea id="bk" readonly>${esc(JSON.stringify(D))}</textarea><div class="r" style="margin-top:8px;flex-wrap:wrap"><button class="btn sm" data-dl="json">Скачать файл</button><button class="btn s sm" data-pick>Загрузить из файла</button><button class="btn s sm" data-copy="bk">Копировать</button><button class="btn s sm" data-act="restore">Вставить текст</button><input type="file" id="fi" accept=".json,application/json" hidden></div></div>
 <div class="card"><h2>Экспорт в CSV (для Excel)</h2><textarea id="csv" readonly>${esc(csv)}</textarea><div class="r" style="margin-top:8px"><button class="btn sm" data-dl="csv">Скачать CSV</button><button class="btn s sm" data-copy="csv">Копировать</button></div></div>
 <div class="card"><h2>Установка на iPhone</h2><p class="hint">1. Откройте сайт в <b>Safari</b>.<br>2. Нажмите «Поделиться» и выберите <b>На экран «Домой»</b>.<br>3. Запускайте иконку WorkLog: приложение откроется без адресной строки и будет работать без интернета.</p><p class="hint">Сборка ${APP_BUILD}. Данные хранятся на этом устройстве. В интернет уходит только то, что вы сами отправите внешнему ИИ через ваш прокси (по умолчанию ничего).</p></div>
 <div class="card"><button class="btn s sm" data-act="wipe">Удалить все данные</button></div>`;
}};

function render(){
 $('app').innerHTML=V[view]();
 const cur=view==='day'?'cal':view;
 $('nav').innerHTML=TABS.map(t=>`<button class="${cur===t[0]?'on':''}" data-tab="${t[0]}"><svg viewBox="0 0 24 24">${ICO[t[0]]}</svg>${t[1]}</button>`).join('');
 const qi=$('q');if(qi)qi.oninput=e=>{q=e.target.value;const p=e.target.selectionStart;render();const n=$('q');n.focus();n.setSelectionRange(p,p)};
}
function dialog(html,ok){const d=$('dlg');d.innerHTML=`<form method="dialog" id="f">${html}<div class="acts"><button type="button" class="btn s" id="cx">Отмена</button><button class="btn">OK</button></div></form>`;
 $('cx').onclick=()=>d.close();$('f').onsubmit=e=>{e.preventDefault();ok(Object.fromEntries(new FormData(e.target)));d.close()};d.showModal()}
const sure=(t,fn)=>dialog(`<h2>${t}</h2>`,fn);

document.addEventListener('click',e=>{
 const b=e.target.closest('button,[data-rc],[data-day],a');if(!b)return;const s=b.dataset;
 if(s.tab){view=s.tab;render();scrollTo(0,0)}
 else if(s.ev!==undefined){if(!s.ev)return;const c=calc(getDay(tk()));if(!valid(s.ev,c.st))return;const o=$('obj');addEv(tk(),s.ev,Date.now(),o?o.value.trim():'');render();toast(LBL[s.ev])}
 else if(s.day){sel=s.day;view='day';render();scrollTo(0,0)}
 else if(s.mv!==undefined){const [y,m]=cm.split('-').map(Number),x=new Date(y,m-1+ +s.mv,1);cm=x.getFullYear()+'-'+p2(x.getMonth()+1);render()}
 else if(s.back!==undefined){view='cal';render()}
 else if(s.del){const k=sel;sure('Удалить это событие?',()=>{const d=getDay(k);const ev=d.events.find(x=>x.id===s.del);d.events=d.events.filter(x=>x.id!==s.del);log(d,'Удалено: '+LBL[ev.type]+' '+T(ev.t));save();render();toast('Событие удалено')})}
 else if(s.addev!==undefined){const t=$('ntm').value;if(!t)return;addEv(sel,$('nt').value,stamp(sel,t),'');render();toast('Событие добавлено')}
 else if(s.addtask!==undefined){const x=$('tt').value.trim();if(!x)return;const d=getDay(sel,1);d.tasks.push({id:uid(),cat:$('tc').value,text:x});log(d,'Задача: '+x);save();render()}
 else if(s.wsdel!==undefined){const d=getDay(sel),w=d.wseg.splice(+s.wsdel,1)[0];if(!d.wseg.length)d.wseg=[];if(w)log(d,`Удалён интервал работы ${T(w.s)}–${T(w.e)}`);save();render();toast('Интервал удалён')}
 else if(s.deltask){const d=getDay(sel);d.tasks=d.tasks.filter(t=>t.id!==s.deltask);(d.photos||[]).forEach(p=>{if(p.task===s.deltask)p.task=null});log(d,'Задача удалена (фото остались в «Фото дня»)');save();render()}
 else if(s.act==='task'){const k=tk();dialog(`<h2>Новая задача</h2><label>Категория</label><select name="c">${D.set.cats.map(x=>`<option>${esc(x)}</option>`).join('')}</select><label>Описание</label><input name="t" required>`,f=>{const d=getDay(k,1);d.tasks.push({id:uid(),cat:f.c,text:f.t});log(d,'Задача: '+f.t);save();render();toast('Задача добавлена')})}
 else if(s.rng){rng=s.rng;render()}
 else if(s.rc!==undefined){if(D.set.cats.length>1){D.set.cats.splice(+s.rc,1);save();render()}}
 else if(s.addcat!==undefined){const v=$('nc').value.trim();if(v){D.set.cats.push(v);save();render()}}
 else if(s.copy){const t=$(s.copy);t.select();try{navigator.clipboard.writeText(t.value).then(()=>toast('Скопировано'),()=>toast('Выделено, скопируйте вручную'))}catch(x){toast('Выделено, скопируйте вручную')}}
 else if(s.act==='restore')dialog(`<h2>Восстановление</h2><div class="mu" style="font-size:13px">Вставьте текст резервной копии. Текущие данные заменятся, но предыдущая версия останется в памяти браузера.</div><textarea name="j" required></textarea>`,f=>{try{const j=JSON.parse(f.j);if(!j.days||!j.set)throw 0;try{localStorage.setItem(KEY+'-prev',JSON.stringify(D))}catch(x){}D=j;migrate();save();render();toast('Данные восстановлены')}catch(x){toast('Неверный формат копии')}})
 else if(s.act==='wipe')sure('Удалить все данные без возможности вернуть?',()=>{try{localStorage.setItem(KEY+'-prev',JSON.stringify(D))}catch(x){}D.days={};save();render();toast('Данные удалены')});
});
document.addEventListener('change',e=>{
 const t=e.target,s=t.dataset;
 if(s.et){const d=getDay(sel),ev=d.events.find(x=>x.id===s.et);if(!t.value)return;const o=T(ev.t);ev.t=stamp(sel,t.value);log(d,`Время изменено: ${o} → ${t.value}`);save();render()}
 else if(s.en){const d=getDay(sel);d.events.find(x=>x.id===s.en).note=t.value;save()}
 else if(s.f==='earned'){const d=getDay(sel,1);d.earned=t.value===''?null:+t.value;log(d,'Сумма: '+(d.earned==null?'по ставке':M(d.earned)));save();render()}
 else if(s.f==='place'||s.f==='extra'){const d=getDay(sel,1);d[s.f]=t.value;log(d,'Изменено поле: '+(s.f==='place'?'адрес / этаж':'примечания'));save()}
 else if(s.f==='note'){const d=getDay(sel,1);d.note=t.value;log(d,'Изменён комментарий');save()}
 else if(s.s){D.set[s.s]=t.type==='checkbox'?t.checked:Math.max(0,+t.value||0);save();toast('Сохранено')}
 else if('cf' in s){cf=t.value;render()}else if('ct' in s){ct=t.value;render()}
});
setInterval(()=>{if(view==='home'&&!$('dlg').open){const l=$('live');if(l)l.innerHTML=stats(calc(getDay(tk())))}},1000);
render();

/* ===== Файлы: скачивание и загрузка резервной копии ===== */
function dl(name,text,type){try{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1500);toast('Файл сохранён')}catch(e){toast('Не удалось скачать, скопируйте текст')}}
document.addEventListener('click',e=>{const b=e.target.closest('[data-dl],[data-pick]');if(!b)return;
 if(b.dataset.dl==='json')dl(`worklog-backup-${tk()}.json`,JSON.stringify(D),'application/json');
 else if(b.dataset.dl==='csv')dl(`worklog-${tk()}.csv`,'\ufeff'+$('csv').value,'text/csv;charset=utf-8');
 else if(b.dataset.pick!==undefined)$('fi').click()});
document.addEventListener('change',e=>{if(e.target.id!=='fi'||!e.target.files[0])return;const fr=new FileReader(),inp=e.target;
 fr.onload=()=>{try{const j=JSON.parse(String(fr.result));if(!j.days||!j.set)throw 0;
  sure('Заменить все данные данными из файла?',()=>{try{localStorage.setItem(KEY+'-prev',JSON.stringify(D))}catch(x){}D=j;migrate();save();render();toast('Данные восстановлены')})}catch(x){toast('Неверный формат файла')}inp.value=''};
 fr.readAsText(inp.files[0])});
/* ===== PWA ===== */
try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist()}catch(e){}
if('serviceWorker' in navigator&&location.protocol!=='file:'){
 const had=!!navigator.serviceWorker.controller;let told=false;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had&&!told){told=true;toast('Установлена новая версия. Закройте приложение и откройте его снова.',7000)}});
 addEventListener('load',()=>navigator.serviceWorker.register('sw.js').then(r=>{r.update().catch(()=>{});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')r.update().catch(()=>{})})}).catch(()=>{}))}
