/* WorkLog — слой действий.
   Единственное место, где команды (от локального разбора или внешнего ИИ) превращаются в изменения данных:
   схема -> проверка -> план с предпросмотром -> выполнение -> отмена. Интерфейс чата и ИИ-провайдеры сюда не лезут в данные напрямую. */
const E=m=>{const e=new Error(m);e.user=true;return e};
const tick=()=>new Promise(r=>setTimeout(r,0));
const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));
const addDays=(k,n)=>{const [y,m,d]=k.split('-').map(Number),x=new Date(Date.UTC(y,m-1,d+n));return x.getUTCFullYear()+'-'+p2(x.getUTCMonth()+1)+'-'+p2(x.getUTCDate())};
const wday=k=>{const [y,m,d]=k.split('-').map(Number);return new Date(Date.UTC(y,m-1,d)).getUTCDay()};
const validKey=k=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(k))return false;const [y,m,d]=k.split('-').map(Number),x=new Date(Date.UTC(y,m-1,d));return x.getUTCMonth()===m-1&&x.getUTCDate()===d};
const hasData=d=>!!(d&&((d.events&&d.events.length)||(d.tasks&&d.tasks.length)||(d.photos&&d.photos.length)||(d.wseg&&d.wseg.length)||d.note||d.earned!=null||d.xbreak||d.xtravel||d.place||d.extra));
const newDay=()=>({events:[],tasks:[],photos:[],wseg:[],earned:null,note:'',log:[],xbreak:0,xtravel:0,place:'',extra:'',orig:''});
/* вложение чата по id (метаданные хранятся в сообщениях, сами файлы — в BlobStore) */
function findAtt(id){for(const c of D.chats)for(const m of c.msgs)for(const a of (m.att||[]))if(a.id===id)return a;return null}
const catOf=n=>D.set.cats.find(c=>c.toLowerCase()===String(n||'').toLowerCase())||D.set.cats.find(c=>c==='Другое')||D.set.cats[0];
const dlog=(d,x)=>{(d.log=d.log||[]).push({at:Date.now(),x})};

/* ---------- Схема команд (единый контракт для локального разбора и внешнего ИИ) ---------- */
const SCHEMA={
 start_shift:{date:'date?',time:'time?'},
 travel_start:{date:'date?',time:'time?'},
 travel_end:{date:'date?',time:'time?'},
 end_shift:{date:'date?',time:'time?'},
 break_start:{time:'time?'},
 break_end:{time:'time?'},
 add_record:{date:'date',start:'time?',end:'time?',breaks:'breaks?',earned:'num?',currency:'cur?',description:'str?',extra:'str?',place:'str?',orig:'str?',tasks:'tasks?',photos:'photos?',segments:'segments?',onConflict:'conf?'},
 attach_photos:{date:'date',photos:'photos'},
 add_break:{date:'date?',start:'time?',end:'time?',minutes:'num?'},
 add_segments:{date:'date?',segments:'segments',orig:'str?'},
 delete_segments:{date:'date?',kind:'skind'},
 set_field:{date:'date?',field:'field',value:'any?',mode:'mode?'},
 delete_breaks:{date:'date?'},
 delete_day:{date:'date'},
 add_tasks:{date:'date',tasks:'tasks'},
 edit_task:{date:'date',task:'str',text:'str?',details:'str?',category:'str?'},
 delete_task:{date:'date',task:'str'},
 move_day:{from:'date',to:'date',mode:'move?'},
 query_summary:{from:'date',to:'date',label:'str?'},
 undo:{}
};
const oneOf=(arr,what)=>v=>{if(!arr.includes(v))throw E(`Недопустимое значение «${v}» (${what})`);return v};
const TYPES={
 date:v=>{if(typeof v!=='string'||!validKey(v))throw E('Некорректная дата «'+v+'»');return v},
 time:v=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(v).trim());if(!m||+m[1]>23||+m[2]>59)throw E('Некорректное время «'+v+'»');return p2(+m[1])+':'+m[2]},
 num:v=>{const n=typeof v==='string'?Number(v.replace(',','.')):v;if(typeof n!=='number'||!isFinite(n)||n<0||n>1e6)throw E('Некорректное число «'+v+'»');return n},
 str:v=>{if(typeof v!=='string')throw E('Ожидался текст');return v.slice(0,3000)},
 cur:v=>{if(!['PLN','ZŁ','ZL'].includes(String(v).toUpperCase()))throw E('Валюта «'+v+'» не поддерживается: приложение ведёт учёт в PLN');return 'PLN'},
 conf:oneOf(['merge','replace','skip'],'конфликт'),move:oneOf(['merge','replace'],'перенос'),
 field:oneOf(['earned','start','end','description','place','extra'],'поле'),mode:oneOf(['replace','append'],'режим'),
 breaks:v=>{if(!Array.isArray(v)||v.length>20)throw E('Некорректный список перерывов');return v.map(b=>{if(!b||typeof b!=='object')throw E('Некорректный перерыв');return b.minutes!=null?{minutes:TYPES.num(b.minutes)}:{start:TYPES.time(b.start),end:TYPES.time(b.end)}})},
 skind:oneOf(['travel','work','break','all'],'тип интервала'),
 segments:v=>{if(!Array.isArray(v)||!v.length||v.length>30)throw E('Некорректный список интервалов');return v.map(s=>{if(!s||typeof s!=='object')throw E('Некорректный интервал');const o={kind:oneOf(['travel','work','break'],'тип интервала')(s.kind)};
  if(s.start||s.end){if(!s.start||!s.end)throw E('У интервала должны быть и начало, и конец');o.start=TYPES.time(s.start);o.end=TYPES.time(s.end)}else if(s.minutes!=null)o.minutes=TYPES.num(s.minutes);else throw E('Укажите время начала и конца или длительность в минутах');
  if(s.note)o.note=TYPES.str(s.note).slice(0,200);return o})},
 tasks:v=>{if(!Array.isArray(v)||v.length>50)throw E('Некорректный список задач');return v.map(t=>{if(!t||typeof t!=='object')throw E('Некорректная задача');const text=TYPES.str(t.text).trim();if(!text)throw E('Пустое название задачи');const o={text:text.slice(0,300)};if(t.category)o.category=TYPES.str(t.category).slice(0,60);if(t.details)o.details=TYPES.str(t.details).slice(0,500);return o})},
 photos:v=>{if(!Array.isArray(v)||v.length>100)throw E('Некорректный список фото');return v.map(p=>{if(!p||typeof p!=='object'||!/^[A-Za-z0-9_-]{4,40}$/.test(String(p.id)))throw E('Некорректный идентификатор фото');const o={id:String(p.id)};if(p.task)o.task=TYPES.str(String(p.task)).slice(0,300);return o})},
 any:v=>v};
function normCmd(c){
 if(!c||typeof c!=='object'||!Object.prototype.hasOwnProperty.call(SCHEMA,c.type))throw E('Неизвестная команда: '+(c&&c.type));
 const o={type:c.type};
 for(const [k,t] of Object.entries(SCHEMA[c.type])){const opt=t.endsWith('?'),ty=t.replace('?','');let v=c[k];
  if(v==null||v===''){if(!opt)throw E(`В команде «${c.type}» не указано поле «${k}»`);continue}o[k]=TYPES[ty](v)}
 if(c.type==='set_field'){const v=c.value,f=o.field;
  if(f==='earned')o.value=v===null?null:TYPES.num(v);
  else if(f==='start'||f==='end')o.value=TYPES.time(v);
  else{if(typeof v!=='string'||!v.trim())throw E('Пустое значение поля');o.value=v.trim().slice(0,3000)}}
 return o}

/* ---------- Вспомогательные операции над днём ---------- */
function seqOk(ev){let st='idle',pv='work';for(const e of [...ev].sort((a,b)=>a.t-b.t)){if(e.type==='bend'){if(st!=='brk')return false;st=pv}else{const n=(NEXT[e.type]||{})[st];if(!n)return false;if(e.type==='bstart')pv=st;st=n}}return true}
const FN={earned:'заработок',start:'время начала',end:'время окончания',description:'описание',place:'адрес / этаж',extra:'примечания'};
function daySum(d){if(!hasData(d))return 'пусто';const c=calc(d),he=d.events.some(e=>e.type==='end');
 return[c.n?`${T(c.s)}–${he?T(c.en):'…'}`:'без времени',d.earned!=null?M(d.earned):'сумма не указана',c.tr?'в пути '+H(c.tr):'',c.br?'отдых '+H(c.br):'',(d.wseg&&d.wseg.length)?'работа '+H(c.w):'',d.tasks&&d.tasks.length?'задачи: '+d.tasks.slice(0,3).map(t=>t.text).join(', ')+(d.tasks.length>3?` и ещё ${d.tasks.length-3}`:''):'',d.photos&&d.photos.length?`фото: ${d.photos.length}`:'',d.note?'«'+d.note.slice(0,70)+(d.note.length>70?'…':'')+'»':'',d.place||''].filter(Boolean).join(' · ')}
function shiftDay(d,from,to){const r=clone(d);r.events.forEach(e=>{e.t=stamp(to,T(e.t))});(r.wseg||[]).forEach(w=>{w.s=stamp(to,T(w.s));w.e=stamp(to,T(w.e))});dlog(r,'Перенесено с '+Dt(from));return r}
function mergeDays(a,b,x){
 const r=clone(a),ev=[...a.events,...clone(b.events).map(e=>({...e,id:uid()}))].sort((p,q)=>p.t-q.t),out=[];let pend=null;
 for(const e of ev){
  if(e.type==='end'){if(pend)out.push(pend);pend=e;continue}
  if(pend){if(e.type==='start'){out.push({id:uid(),t:pend.t,type:'bstart',note:''},{id:uid(),t:e.t,type:'bend',note:''});x.warn.push(`Промежуток ${T(pend.t)}–${T(e.t)} между сменами записан как перерыв`);pend=null;continue}out.push(pend);pend=null}
  out.push(e)}
 if(pend)out.push(pend);
 if(!seqOk(out))throw E('Не удалось объединить: времена записей пересекаются');
 r.events=out;
 if(a.earned!=null||b.earned!=null){r.earned=(a.earned||0)+(b.earned||0);if((a.earned==null)!==(b.earned==null))x.warn.push('Заработок есть только у одной из записей: итог равен ему, у второй суммы нет')}
 r.wseg=[...(a.wseg||[]),...(clone(b.wseg)||[])].sort((p,q)=>p.s-q.s);r.xtravel=(a.xtravel||0)+(b.xtravel||0);r.tasks=[...(a.tasks||[]),...(b.tasks||[])];{const seen=new Set();r.photos=[...(a.photos||[]),...(b.photos||[])].filter(p=>!seen.has(p.id)&&seen.add(p.id))}r.note=[a.note,b.note].filter(Boolean).join('\n');r.xbreak=(a.xbreak||0)+(b.xbreak||0);
 r.place=[...new Set([a.place,b.place].filter(Boolean))].join(' · ');r.extra=[a.extra,b.extra].filter(Boolean).join('; ');r.orig=[a.orig,b.orig].filter(Boolean).join('\n');
 dlog(r,'Данные объединены');return r}
function mkPhotos(list,tasks,x){
 return (list||[]).map(p=>{const m=findAtt(p.id);if(!m||m.gone||m.kind!=='image')throw E('Фото недоступно: вложение удалено или не является изображением');
  let task=null;if(p.task){const t=tasks.find(t=>t.id===p.task)||tasks.find(t=>t.text.toLowerCase()===String(p.task).toLowerCase());if(t)task=t.id;else x.warn.push(`Фото не привязано к задаче: задача «${p.task}» не найдена`)}
  return{id:p.id,task,at:Date.now(),w:m.w||0,h:m.h||0,size:m.size||0,mime:m.mime||'image/jpeg'}})}
const SKN={travel:'Дорога',work:'Работа',break:'Перерыв'},SPR={start:0,bend:1,arrive:1,travel:2,bstart:2,end:3};
/* Раскладывает интервалы (дорога, работа, перерыв) по записи дня: дорога и перерывы становятся событиями таймлайна,
   работа — явными интервалами (d.wseg). Границы смены берутся по интервалам, а предположения попадают в предупреждения предпросмотра. */
function applySegments(d,k,segs,x){
 const now=Date.now(),timed=[],mins=[];d.events=d.events||[];d.wseg=d.wseg||[];
 for(const s of segs){
  if(s.start&&s.end){const a=stamp(k,s.start),b=stamp(k,s.end);
   if(b<=a)throw E(`${SKN[s.kind]}: конец ${s.end} не позже начала ${s.start} (смены через полночь не поддерживаются)`);
   if(b>now+6e4)throw E(`${SKN[s.kind]} ${s.start}–${s.end}: это время ещё не наступило`);timed.push({kind:s.kind,a,b,note:s.note||''})}
  else{if(s.kind==='work')throw E('Для работы нужны начало и конец: длительность без времени разместить негде');mins.push(s)}}
 timed.sort((p,q)=>p.a-q.a);
 for(let i=1;i<timed.length;i++)if(timed[i].a<timed[i-1].b)throw E(`Интервалы пересекаются: ${T(timed[i-1].a)}–${T(timed[i-1].b)} и ${T(timed[i].a)}–${T(timed[i].b)}`);
 if(mins.length&&!timed.length&&!d.events.length)throw E(`За ${Dt(k)} нет смены: длительность без времени добавить некуда. Укажите время начала и конца`);
 mins.forEach(s=>{if(s.kind==='break')d.xbreak=(d.xbreak||0)+s.minutes;else d.xtravel=(d.xtravel||0)+s.minutes});
 const hadW=d.wseg.length>0;
 timed.forEach(t=>{
  if(t.kind==='travel')d.events.push({id:uid(),t:t.a,type:'travel',note:t.note},{id:uid(),t:t.b,type:'arrive',note:''});
  else if(t.kind==='break')d.events.push({id:uid(),t:t.a,type:'bstart',note:''},{id:uid(),t:t.b,type:'bend',note:''});
  else d.wseg.push({s:t.a,e:t.b})});
 if(timed.length){
  const first=timed[0].a,lastEnd=Math.max(...timed.map(t=>t.b));
  const st=d.events.find(e=>e.type==='start');
  if(!st){d.events.push({id:uid(),t:first,type:'start',note:''});x.warn.push(`Начало смены принято по первому интервалу: ${T(first)}`)}
  else if(first<st.t){st.t=first;x.warn.push(`Начало смены сдвинуто на ${T(first)}: интервал начинается раньше`)}
  const en=d.events.find(e=>e.type==='end');
  if(en){if(en.t<lastEnd){en.t=lastEnd;x.warn.push(`Окончание смены сдвинуто на ${T(lastEnd)}: интервал заканчивается позже`)}}
  else if(d.wseg.length){const e2=Math.max(lastEnd,...d.events.map(e=>e.t));d.events.push({id:uid(),t:e2,type:'end',note:''});x.warn.push(`Окончание смены принято по последнему интервалу: ${T(e2)}`)}
  d.events.sort((p,q)=>p.t-q.t||(SPR[p.type]??2)-(SPR[q.type]??2));
  if(!seqOk(d.events))throw E('Интервалы не укладываются в смену: они пересекаются с другой дорогой или перерывом, либо смена уже закончилась раньше');
  const c=calc(d);if(d.wseg.length&&c.idle>=6e4)x.warn.push(`Не распределено ${H(c.idle)}: время смены вне названных интервалов работы, дороги и перерывов`);
  if(!hadW&&d.wseg.length&&d.events.length>2&&c.idle<6e4&&false)x.warn.push('');
 }
}
function buildDay(c,k,x){
 const d=newDay();if(c.end&&!c.start)throw E('Указано время окончания без начала');
 const add=(type,hm)=>d.events.push({id:uid(),t:stamp(k,hm),type,note:''});
 if(c.start)add('start',c.start);
 (c.breaks||[]).forEach(b=>{if(b.minutes!=null)d.xbreak+=b.minutes;else{if(stamp(k,b.end)<=stamp(k,b.start))throw E('Конец перерыва раньше начала');add('bstart',b.start);add('bend',b.end)}});
 if(c.end){if(stamp(k,c.end)<=stamp(k,c.start))throw E(`Окончание ${c.end} не позже начала ${c.start} (смены через полночь не поддерживаются)`);add('end',c.end)}
 if(c.segments&&c.segments.length)applySegments(d,k,c.segments,x);
 d.events.sort((a,b)=>a.t-b.t);
 if(!seqOk(d.events))throw E('Перерывы не укладываются в рабочее время');
 if(d.events.some(e=>e.t>Date.now()+6e4))throw E('Время ещё не наступило');
 d.tasks=(c.tasks||[]).map(t=>({id:uid(),cat:catOf(t.category),text:t.text,details:t.details||'',at:Date.now()}));
 d.photos=mkPhotos(c.photos,d.tasks,x);
 if(c.earned!=null)d.earned=c.earned;d.note=c.description||'';d.extra=c.extra||'';d.place=c.place||'';d.orig=c.orig||'';
 dlog(d,'Создано через чат');return d}

/* ---------- Контекст плана ---------- */
function mkCtx(){const before=new Map(),cur=new Map();
 return{before,cur,trash:[],warn:[],say:[],info:[],errors:[],conflicts:[],tag:{},i:0,
  get(k){if(!cur.has(k)){const o=D.days[k]?clone(D.days[k]):null;before.set(k,o?JSON.stringify(o):null);cur.set(k,o)}return cur.get(k)},
  put(k,v){this.get(k);cur.set(k,v)},
  edit(k){const o=this.get(k);return o?clone(o):newDay()},
  toTrash(k,d,why){this.trash.push({id:uid(),k,snap:clone(d),at:Date.now(),why})},
  ask(key,text,options){this.conflicts.push({i:this.i,key,text,options})}}}

/* ---------- Обработчики команд ---------- */
const HX={};
const MSG_INVALID=(type,st,k)=>({start:`Смена за ${Dt(k)} уже ${st==='done'?'завершена':'начата'} (одна запись на дату)`,
 end:st==='idle'?`За ${Dt(k)} нет начатой смены`:st==='brk'?'Сначала закончите перерыв':'Смена уже завершена',
 bstart:st==='brk'?'Перерыв уже идёт':'Перерыв можно начать только во время смены',bend:'Сейчас нет начатого перерыва'}[type]||'Действие невозможно');
function realtime(x,c,type,say){
 const k=c.date||tk();if(k>tk())throw E('Дата в будущем');
 const d=x.edit(k),cc=calc(d),t=c.time?stamp(k,c.time):Date.now();
 if(t>Date.now()+6e4)throw E(`Время ${c.time} ещё не наступило`);
 const ev=[...d.events].sort((a,b)=>a.t-b.t),last=ev[ev.length-1];
 if(last&&t<last.t)throw E(`Время ${T(t)} раньше последнего события (${T(last.t)})`);
 if(!valid(type,cc.st))throw E(MSG_INVALID(type,cc.st,k));
 d.events.push({id:uid(),t,type,note:''});dlog(d,'Чат: '+LBL[type]+' в '+T(t));x.put(k,d);x.say.push(say(d,t,last,k))}
HX.start_shift=(x,c)=>realtime(x,c,'start',(d,t,l,k)=>`Смена начата в ${T(t)} (${Dt(k)}).`);
HX.end_shift=(x,c)=>realtime(x,c,'end',d=>{const q=calc(d);return `Смена закончена в ${T(q.en)}. Всего ${H(q.shift)}, чистая работа ${H(q.w)}, перерывы ${H(q.br)}.`});
HX.break_start=(x,c)=>realtime(x,c,'bstart',(d,t)=>`Перерыв начат в ${T(t)}.`);
HX.travel_start=(x,c)=>realtime(x,c,'travel',(d,t)=>`Поездка начата в ${T(t)}.`);
HX.travel_end=(x,c)=>realtime(x,c,'arrive',(d,t,l)=>`Поездка завершена в ${T(t)}. Время в пути: ${H(t-l.t)}.`);
HX.break_end=(x,c)=>realtime(x,c,'bend',(d,t,l)=>`Перерыв закончен в ${T(t)}. Длительность: ${H(t-l.t)}.`);

HX.add_record=(x,c)=>{
 const k=c.date;if(k>tk())throw E(`Дата ${Dt(k)} в будущем: записи за будущие дни не создаются`);
 if(c.start==null&&c.end==null&&c.earned==null&&!c.description&&!(c.breaks||[]).length&&!(c.tasks||[]).length&&!(c.photos||[]).length&&!(c.segments||[]).length)throw E(`За ${Dt(k)} не указано ни времени, ни суммы, ни описания`);
 const nd=buildDay(c,k,x),cur=x.get(k);
 if(hasData(cur)){
  if(!c.onConflict){x.ask('onConflict',`За ${Dt(k)} уже есть запись: ${daySum(cur)}`,[['merge','Объединить'],['replace','Заменить (старая — в корзину)'],['skip','Пропустить']]);return}
  if(c.onConflict==='skip'){x.info.push(`${Dt(k)}: пропущено, запись оставлена как есть`);return}
  if(c.onConflict==='replace'){x.toTrash(k,cur,'заменено записью из чата');x.put(k,nd)}else x.put(k,mergeDays(cur,nd,x))}
 else x.put(k,nd)};
HX.attach_photos=(x,c)=>{
 const k=c.date;if(k>tk())throw E(`Дата ${Dt(k)} в будущем`);
 const d=x.edit(k),ph=mkPhotos(c.photos,d.tasks||[],x),have=new Set((d.photos||[]).map(p=>p.id)),add=ph.filter(p=>!have.has(p.id));
 if(!add.length)throw E(`Эти фото уже прикреплены к ${Dt(k)}`);
 d.photos=[...(d.photos||[]),...add];dlog(d,`Чат: прикреплено фото: ${add.length}`);x.put(k,d);x.say.push(`Фото (${add.length}) прикреплены к ${Dt(k)}.`)};
const findTask=(d,key)=>{const k=String(key).toLowerCase().trim(),ts=d.tasks||[];
 return ts.find(t=>t.id===key)||ts.find(t=>t.text.toLowerCase()===k)||(ts.filter(t=>t.text.toLowerCase().includes(k)).length===1?ts.find(t=>t.text.toLowerCase().includes(k)):null)};
HX.add_tasks=(x,c)=>{
 const k=c.date,cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет: сначала создайте запись`);
 const d=clone(cur);d.tasks=d.tasks||[];const have=new Set(d.tasks.map(t=>t.text.toLowerCase()));let n=0;
 c.tasks.forEach(t=>{if(have.has(t.text.toLowerCase()))return;d.tasks.push({id:uid(),cat:catOf(t.category),text:t.text,details:t.details||'',at:Date.now()});have.add(t.text.toLowerCase());n++});
 if(!n)throw E(`Эти задачи уже есть за ${Dt(k)}`);dlog(d,`Чат: добавлено задач: ${n}`);x.put(k,d)};
HX.edit_task=(x,c)=>{
 const k=c.date,cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);
 const d=clone(cur),t=findTask(d,c.task);if(!t)throw E(`Задача «${c.task}» за ${Dt(k)} не найдена или название неоднозначно`);
 if(c.text==null&&c.details==null&&c.category==null)throw E('Не указано, что менять в задаче');
 if(c.text!=null)t.text=c.text.trim();if(c.details!=null)t.details=c.details;if(c.category!=null)t.cat=catOf(c.category);
 dlog(d,`Чат: изменена задача «${t.text}»`);x.put(k,d)};
HX.delete_task=(x,c)=>{
 const k=c.date,cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);
 const d=clone(cur),t=findTask(d,c.task);if(!t)throw E(`Задача «${c.task}» за ${Dt(k)} не найдена или название неоднозначно`);
 d.tasks=d.tasks.filter(x=>x.id!==t.id);(d.photos||[]).forEach(p=>{if(p.task===t.id)p.task=null});dlog(d,`Чат: удалена задача «${t.text}»`);x.put(k,d)};
HX.add_segments=(x,c)=>{
 const k=c.date||tk();if(k>tk())throw E(`Дата ${Dt(k)} в будущем`);
 const d=x.edit(k);applySegments(d,k,c.segments,x);if(c.orig&&!d.orig)d.orig=c.orig;dlog(d,'Чат: добавлены интервалы времени');x.put(k,d)};
HX.delete_segments=(x,c)=>{
 const k=c.date||tk(),cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);
 const d=clone(cur),kd=c.kind;let n=0;
 if(kd==='travel'||kd==='all'){const b=d.events.length;d.events=d.events.filter(e=>e.type!=='travel'&&e.type!=='arrive');n+=b-d.events.length;if(d.xtravel){n++;d.xtravel=0}}
 if(kd==='break'||kd==='all'){const b=d.events.length;d.events=d.events.filter(e=>e.type!=='bstart'&&e.type!=='bend');n+=b-d.events.length;if(d.xbreak){n++;d.xbreak=0}}
 if(kd==='work'||kd==='all'){if(d.wseg&&d.wseg.length){n+=d.wseg.length;d.wseg=[]}}
 if(!n)throw E(`За ${Dt(k)} нет таких интервалов`);dlog(d,'Чат: удалены интервалы ('+kd+')');x.put(k,d)};
HX.add_break=(x,c)=>{
 const k=c.date||tk(),cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);const d=clone(cur);
 if(c.start&&c.end){const a=stamp(k,c.start),b=stamp(k,c.end);if(b<=a)throw E('Конец перерыва раньше начала');
  d.events.push({id:uid(),t:a,type:'bstart',note:''},{id:uid(),t:b,type:'bend',note:''});d.events.sort((p,q)=>p.t-q.t);
  if(!seqOk(d.events))throw E(`Перерыв ${c.start}–${c.end} не укладывается в смену или пересекается с другим перерывом`)}
 else if(c.minutes!=null&&!c.start&&!c.end)d.xbreak=(d.xbreak||0)+c.minutes;
 else throw E('Укажите начало и конец перерыва либо его длительность');
 dlog(d,'Чат: добавлен перерыв');x.put(k,d)};
HX.set_field=(x,c)=>{
 const k=c.date||tk(),cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);
 const d=clone(cur),f=c.field,v=c.value,ev=d.events.sort((a,b)=>a.t-b.t);
 if(f==='earned')d.earned=v;
 else if(f==='description')d.note=c.mode==='append'&&d.note?d.note+'\n'+v:v;
 else if(f==='place'||f==='extra')d[f]=c.mode==='append'&&d[f]?d[f]+'; '+v:v;
 else{const t=stamp(k,v);if(t>Date.now()+6e4)throw E(`Время ${v} ещё не наступило`);
  if(f==='start'){const i=ev.findIndex(e=>e.type==='start');if(i<0)throw E(`У записи за ${Dt(k)} нет времени начала`);if(ev[i+1]&&t>ev[i+1].t)throw E(`Начало ${v} позже следующего события (${T(ev[i+1].t)})`);ev[i].t=t}
  else{const i=ev.findIndex(e=>e.type==='end');
   if(i>=0){if(ev[i-1]&&t<ev[i-1].t)throw E(`Окончание ${v} раньше предыдущего события (${T(ev[i-1].t)})`);ev[i].t=t}
   else{ev.push({id:uid(),t,type:'end',note:''});ev.sort((a,b)=>a.t-b.t);if(!seqOk(ev))throw E('Нельзя добавить окончание: смена не начата, идёт перерыв или время раньше последнего события')}}}
 dlog(d,'Чат: изменено поле «'+FN[f]+'»');x.put(k,d);x.say.push(`Изменено только поле «${FN[f]}» за ${Dt(k)}`)};
HX.delete_breaks=(x,c)=>{
 const k=c.date||tk(),cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);const d=clone(cur);
 if(!d.events.some(e=>e.type==='bstart'||e.type==='bend')&&!d.xbreak)throw E(`У записи за ${Dt(k)} нет перерывов`);
 d.events=d.events.filter(e=>e.type!=='bstart'&&e.type!=='bend');d.xbreak=0;dlog(d,'Чат: перерывы удалены');x.put(k,d)};
HX.delete_day=(x,c)=>{const k=c.date,cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записей нет`);
 if(k===tk()&&['work','travel','brk'].includes(calc(cur).st))throw E('Смена за сегодня ещё идёт: сначала завершите её');
 x.toTrash(k,cur,'удалено через чат');x.put(k,null)};
HX.move_day=(x,c)=>{
 const {from,to}=c;if(from===to)throw E('Даты совпадают');if(to>tk())throw E(`Дата ${Dt(to)} в будущем`);
 const src=x.get(from),dst=x.get(to);if(!hasData(src))throw E(`За ${Dt(from)} записей нет`);
 if(from===tk()&&['work','travel','brk'].includes(calc(src).st))throw E('Смена за сегодня ещё идёт: сначала завершите её');
 if(hasData(dst)&&!c.mode){x.ask('mode',`За ${Dt(to)} уже есть запись: ${daySum(dst)}`,[['replace','Заменить (старая — в корзину)'],['merge','Объединить с переносимой']]);return}
 const moved=shiftDay(src,from,to);
 if(hasData(dst)){if(c.mode==='replace'){x.toTrash(to,dst,`заменено переносом с ${Dt(from)}`);x.put(to,moved)}else x.put(to,mergeDays(dst,moved,x))}
 else x.put(to,moved);
 x.put(from,null);x.tag[from]=`перенесено на ${Dt(to)}`};
function summarize(A,B){const ks=Object.keys(D.days).filter(k=>k>=A&&k<=B&&hasData(D.days[k])).sort();let earn=0,sh=0,w=0,tr=0,br=0;
 ks.forEach(k=>{const c=calc(D.days[k]);earn+=c.earned;sh+=c.shift;w+=c.w;tr+=c.tr;br+=c.br});return{n:ks.length,earn,sh,w,tr,br,rate:sh?earn/(sh/36e5):0}}
HX.query_summary=(x,c)=>{if(c.to<c.from)throw E('Конец периода раньше начала');const s=summarize(c.from,c.to);
 x.info.push(s.n?`${c.label||Dt(c.from)+' – '+Dt(c.to)}: рабочих дней ${s.n}, заработок ${M(s.earn)}, в смене ${H(s.sh)}, чистая работа ${H(s.w)}, в пути ${H(s.tr)}, отдых ${H(s.br)}, средняя ставка ${M(s.rate)}/ч.`:`${c.label||Dt(c.from)+' – '+Dt(c.to)}: записей нет.`)};
HX.undo=()=>{};

/* ---------- План: расчёт результата на копиях, без записи в данные ---------- */
const RT=['start_shift','end_shift','break_start','break_end','travel_start','travel_end'];
async function planCmds(cmds,onProgress){
 const x=mkCtx();
 for(let i=0;i<cmds.length;i++){x.i=i;try{HX[cmds[i].type](x,cmds[i])}catch(e){if(!e.user)throw e;x.errors.push({i,msg:e.message})}
  if(i%25===24){onProgress&&onProgress(i+1,cmds.length);await tick()}}
 const changes=[...x.cur].filter(([k,v])=>JSON.stringify(v)!==x.before.get(k)).map(([k,v])=>{
  const was=x.before.get(k)?JSON.parse(x.before.get(k)):null;
  return{k,kind:!hasData(was)?'new':!hasData(v)?'del':'edit',was:daySum(was),now:x.tag[k]||(hasData(v)?daySum(v):'удалено')}}).sort((a,b)=>a.k<b.k?-1:1);
 const p={cmds,x,changes,errors:x.errors,conflicts:x.conflicts,warn:x.warn,say:x.say,info:x.info,done:false};
 p.destructive=changes.some(c=>c.kind==='del')||x.trash.length>0||cmds.some(c=>c.mode==='merge'||c.onConflict==='merge'||c.type==='delete_task'||c.type==='delete_segments');
 p.realtime=cmds.length>0&&cmds.every(c=>RT.includes(c.type));p.readonly=cmds.every(c=>c.type==='query_summary');return p}
function needsConfirm(p){
 if(p.readonly||(!p.changes.length&&!p.conflicts.length))return false;
 if(p.conflicts.length||p.errors.length||p.destructive||p.cmds.length>1||p.warn.length)return true;
 return !p.realtime&&D.set.confirm!==false}

/* ---------- Выполнение, журнал, отмена, корзина ---------- */
const ser=k=>D.days[k]?JSON.stringify(D.days[k]):null;
function execPlan(p){
 if(p.done)throw E('Это действие уже выполнено');
 if(p.conflicts.length)throw E('Сначала выберите, что делать с совпадающими датами');
 const x=p.x;p.done=true;
 for(const c of p.changes){if(ser(c.k)!==x.before.get(c.k)){p.done=false;throw E(`Данные за ${Dt(c.k)} изменились после предпросмотра. Повторите запрос`)}}
 const id=uid(),before={},after={};
 p.changes.forEach(c=>{const v=x.cur.get(c.k);before[c.k]=x.before.get(c.k);after[c.k]=v?JSON.stringify(v):null;if(v)D.days[c.k]=v;else delete D.days[c.k]});
 D.trash=[...x.trash,...D.trash];
 const n=k=>p.changes.filter(c=>c.kind===k).length,lab=p.say[0]||[n('new')&&`добавлено ${n('new')}`,n('edit')&&`изменено ${n('edit')}`,n('del')&&`удалено/перенесено ${n('del')}`].filter(Boolean).join(', ')||'без изменений';
 const label=lab.charAt(0).toUpperCase()+lab.slice(1);
 D.undo.push({id,at:Date.now(),label,before,after,trashIds:x.trash.map(t=>t.id)});if(D.undo.length>20)D.undo.shift();
 D.actions.unshift({id,at:Date.now(),label,dates:p.changes.map(c=>c.k).slice(0,50),undone:false});if(D.actions.length>200)D.actions.length=200;
 if(!save(true)){
  for(const [k,b] of Object.entries(before)){if(b)D.days[k]=JSON.parse(b);else delete D.days[k]}
  D.trash=D.trash.filter(t=>!x.trash.some(y=>y.id===t.id));D.undo.pop();D.actions.shift();p.done=false;
  throw E('Не удалось сохранить: в хранилище браузера нет места. Данные не изменены. Удалите ненужные чаты или фото и повторите.')}
 return{id,label,lines:p.say.length?p.say:p.changes.map(c=>`${Dt(c.k)}: ${c.now}`),info:p.info}}
function undoLast(){
 const u=D.undo[D.undo.length-1];if(!u)throw E('Отменять нечего');
 for(const k of Object.keys(u.after))if(ser(k)!==u.after[k])throw E(`Нельзя отменить: запись за ${Dt(k)} изменена после этого действия`);
 for(const [k,b] of Object.entries(u.before)){if(b)D.days[k]=JSON.parse(b);else delete D.days[k]}
 D.trash=D.trash.filter(t=>!u.trashIds.includes(t.id));D.undo.pop();
 const a=D.actions.find(a=>a.id===u.id);if(a)a.undone=true;save();return u.label}
function restoreTrash(id){
 const t=D.trash.find(t=>t.id===id);if(!t)throw E('Запись не найдена в корзине');
 if(hasData(D.days[t.k]))throw E(`За ${Dt(t.k)} уже есть запись: сначала перенесите или удалите её`);
 D.days[t.k]=clone(t.snap);dlog(D.days[t.k],'Восстановлено из корзины');D.trash=D.trash.filter(x=>x.id!==id);
 D.actions.unshift({id:uid(),at:Date.now(),label:`Восстановлено из корзины: ${Dt(t.k)}`,dates:[t.k],undone:false});save()}
function appContext(){
 const t=tk(),c=calc(D.days[t]),days=Object.keys(D.days).filter(k=>hasData(D.days[k])).sort().slice(-31).map(k=>{const d=D.days[k],q=calc(d);
  return{date:k,start:q.n?T(q.s):null,end:d.events.some(e=>e.type==='end')?T(q.en):null,earned:d.earned,note:(d.note||'').slice(0,120),place:d.place||undefined,tasks:(d.tasks||[]).map(t=>t.text).slice(0,12),photos:(d.photos||[]).length||undefined}});
 return{app:'WorkLog',tz:TZ,categories:D.set.cats,now:T(Date.now()),today:t,selected:(typeof chatCtx!=='undefined'&&chatCtx.date)||((typeof view!=='undefined'&&view==='day')?sel:null),currency:'PLN',hourlyRate:D.set.rate,activeShift:{date:t,status:c.st,start:c.n?T(c.s):null},recentDays:days}}
const Actions={normCmd,planCmds,needsConfirm,execPlan,undoLast,restoreTrash,appContext,summarize,hasData,daySum};
