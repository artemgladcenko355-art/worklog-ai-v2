/* WorkLog — слой AI-провайдеров.
   Контракт: provider.interpret({text, history, context, schema}) -> Promise<{commands:[], reply?, clarify?}>
   Провайдер только ПРЕДЛАГАЕТ команды. Проверку, предпросмотр и выполнение делает commands.js.
   Чтобы сменить ИИ, достаточно зарегистрировать нового провайдера через AI.register(). */
const SYSTEM_PROMPT=`Ты — языковой модуль приложения учёта рабочего времени (Польша, часовой пояс Europe/Warsaw, валюта PLN).
Ты не меняешь данные сам: возвращаешь ТОЛЬКО JSON {"commands":[...],"reply":"...","clarify":"..."}.
Команды строго по схеме (даты YYYY-MM-DD, время HH:MM, 24 часа): ${JSON.stringify(SCHEMA)}.
Правила:
- Не выдумывай отсутствующие поля, оставляй их пустыми. Если время окончания неизвестно, не заполняй end.
- Исходный текст описания (польские слова и русские пояснения) сохраняй без перефразирования; полную исходную реплику клади в orig.
- Для заменяющих, переносящих и удаляющих операций не принимай решение за пользователя.
- Относительные даты («вчера», «прошлая неделя») переводи в конкретные по context.today. Если пользователь выбрал день (context.selected) и в речи нет другой даты, используй его. Если дата неясна, верни commands=[] и вопрос в clarify.
- Речь и текст: «начали в девять утра, закончили где-то в половине третьего» = start 09:00, end 14:30. Звуки-паразиты и паузы игнорируй.
- Работу раздели на tasks: по одной задаче на предмет или действие («Перевозка шкафа», «Утилизация комода»), этаж и детали клади в details («4-й этаж»). Заработок, перерывы, адрес, примечания клади в свои поля.
- Фото из attachments (kind=image) привязывай к задачам: в photos указывай id вложения и task — название задачи из tasks. Не знаешь задачу — пропусти task. Аудио (kind=audio) — это речь, расшифруй её по правилам выше.
- Сообщения о начале и окончании работы «сейчас» — start_shift/end_shift без time; «выезжаем/приехали» сейчас — travel_start/travel_end.
- Время в пути, работа и перерывы за конкретные часы — add_segments {date,segments:[{kind:"travel"|"work"|"break",start,end}|{kind:"break"|"travel",minutes}]}: «ехал с 8:00 до 8:40» = travel 08:00–08:40; «работал с 9 до 12» = work 09:00–12:00; «перерыв 30 минут» = break minutes 30 (запись за этот день должна уже существовать). Для всего дня целиком используй add_record с полем segments. Удаление — delete_segments {date,kind:"travel|work|break|all"}.`;

const AI={providers:{},register(p){this.providers[p.id]=p},get(){return this.providers[D.set.aiProvider]||this.providers.local}};

async function attPayload(a){const b=await a.blob(),u=new Uint8Array(await b.arrayBuffer());let t='';for(let i=0;i<u.length;i+=0x8000)t+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return{id:a.id,kind:a.kind,mime:a.mime,name:a.name,duration:a.dur||undefined,data:btoa(t)}}
const HttpProxyProvider={id:'proxy',name:'Внешний ИИ через ваш прокси',isReal:true,
 get supports(){const on=!!D.set.aiAttach;return{image:on,audio:on}},
 async interpret(req){
  const url=String(D.set.aiProxy||'').trim();
  if(!/^https:\/\/[^\s]+$/.test(url))throw E('Укажите HTTPS-адрес вашего прокси в настройках чата (API-ключ хранится только на прокси).');
  const atts=req.attachments||[];if(atts.reduce((n,a)=>n+(a.size||0),0)>20*1024*1024)throw E('Вложения больше 20 МБ: отправьте меньше файлов за раз');
  let attachments=[];try{attachments=await Promise.all(atts.map(attPayload))}catch(e){throw E('Не удалось прочитать вложение: '+(e.message||e))}
  const ctl=new AbortController(),to=setTimeout(()=>ctl.abort(),atts.length?60000:25000);
  try{
   const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},signal:ctl.signal,
    body:JSON.stringify({version:2,system:SYSTEM_PROMPT,text:req.text,history:req.history,context:req.context,contextDate:(req.context||{}).selected||null,schema:req.schema,capabilities:this.supports,attachments})});
   if(!r.ok)throw E('Прокси ответил ошибкой '+r.status);
   const j=await r.json();
   if(!j||typeof j!=='object'||(!Array.isArray(j.commands)&&!j.reply&&!j.clarify))throw E('Прокси вернул ответ неверного формата');
   return{commands:Array.isArray(j.commands)?j.commands:[],reply:typeof j.reply==='string'?j.reply:undefined,clarify:typeof j.clarify==='string'?j.clarify:undefined};
  }catch(e){if(e.user)throw e;throw E(e.name==='AbortError'?'Прокси не ответил вовремя':'Нет связи с прокси. Данные не изменены.')}
  finally{clearTimeout(to)}}};

/* ================= Локальный демо-разбор (НЕ ИИ) =================
   Понимает только перечисленные шаблонные фразы. Всё остальное честно отклоняет. */
const MON={янв:1,фев:2,мар:3,апр:4,мая:5,май:5,июн:6,июл:7,авг:8,сен:9,окт:10,ноя:11,дек:12};
const MONRE='(январ[яь]|феврал[яь]|март[а]?|апрел[яь]|ма[яй]|июн[яь]|июл[яь]|август[а]?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь])';
const CURRE='(zł|zl|pln|злот[а-я]*|зл\\.?|€|eur|евро|usd|долл[а-я]*|\\$|gbp|фунт[а-я]*|£|руб[а-я]*|₽|грн|гривн[а-я]*)';
const blank=(w,a,b)=>w.slice(0,a)+' '.repeat(b-a)+w.slice(b);
const hm=(h,m)=>p2(+h)+':'+(m||'00');
function mkKey(y,mo,d){const t=tk();let yy=y||+t.slice(0,4),k=yy+'-'+p2(mo)+'-'+p2(d);if(!y&&k>t)k=(yy-1)+'-'+p2(mo)+'-'+p2(d);return validKey(k)?k:null}
function grab(w,re,fn){const res=[];let m;re.lastIndex=0;while((m=re.exec(w))){const a=m.index,b=a+m[0].length;if(a>0&&/[a-zа-яё0-9]/.test(w[a-1])){re.lastIndex=a+1;continue}res.push({...fn(m),a,b})}return res}
function scanDates(lc){let w=lc;const found=[];
 const take=(re,fn)=>{const rs=grab(w,re,fn);rs.forEach(r=>{w=blank(w,r.a,r.b)});found.push(...rs)};
 take(/(\d{4})-(\d{2})-(\d{2})/g,m=>({key:mkKey(+m[1],+m[2],+m[3])}));
 take(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g,m=>({key:mkKey(+m[3],+m[2],+m[1])}));
 take(new RegExp('(\\d{1,2})\\s+'+MONRE+'(?:\\s+(\\d{4}))?','g'),m=>({key:mkKey(m[3]?+m[3]:0,MON[m[2].slice(0,3)],+m[1])}));
 take(/позавчера/g,()=>({key:addDays(tk(),-2)}));take(/вчера/g,()=>({key:addDays(tk(),-1)}));take(/сегодня/g,()=>({key:tk()}));
 return{found:found.sort((p,q)=>p.a-q.a),w}}
function scanShort(w){const found=[];
 grab(w,/(\d{1,2})\.(\d{1,2})(?![\d.:])/g,m=>({key:+m[2]<=12?mkKey(0,+m[2],+m[1]):null})).forEach(r=>{found.push(r);w=blank(w,r.a,r.b)});return{found,w}}
function findRange(w){const re=/(?:с\s*)?(\d{1,2})(?:[:.](\d{2}))?\s*(?:до|по|-|–|—)\s*(\d{1,2})(?:[:.](\d{2}))?/g;let m;
 while((m=re.exec(w))){const a=m.index,b=a+m[0].length;
  if((a>0&&/[0-9.:a-zа-яё]/.test(w[a-1]))||/[0-9:]/.test(w[b]||'')){re.lastIndex=a+1;continue}
  if(+m[1]>23||+m[3]>24||(m[2]&&+m[2]>59)||(m[4]&&+m[4]>59)){re.lastIndex=a+1;continue}
  return{start:hm(m[1],m[2]),end:hm(m[3],m[4]),a,b}}return null}
function allDates(lc){const s=scanDates(lc);let w=s.w,r;while((r=findRange(w)))w=blank(w,r.a,r.b);const sh=scanShort(w);return{found:[...s.found,...sh.found].sort((p,q)=>p.a-q.a),w:sh.w}}
const curOf=t=>!t?undefined:/^(zł|zl|pln|злот|зл)/.test(t)?'PLN':/^(€|eur|евро)/.test(t)?'EUR':/^(\$|usd|долл)/.test(t)?'USD':/^(£|gbp|фунт)/.test(t)?'GBP':/^(₽|руб)/.test(t)?'RUB':/^(грн|гривн)/.test(t)?'UAH':t.toUpperCase().slice(0,3);
function findEarned(w){
 let m=new RegExp('(заработал[аи]?|заработано|заработок|получил[аи]?|оплата|выплата)\\s*[:=\\-–]?\\s*(\\d+(?:[.,]\\d+)?)\\s*'+CURRE+'?').exec(w),i=2;
 if(!m){m=new RegExp('(\\d+(?:[.,]\\d+)?)\\s*'+CURRE).exec(w);i=1}
 return m?{value:Number(m[i].replace(',','.')),cur:curOf(m[i+1]),a:m.index,b:m.index+m[0].length}:null}
function findBreaks(w){const out=[];let m;
 const r1=/перерыв[а-я]*\s*(?:был[аио]?\s*)?(?:с\s*)?(\d{1,2})(?:[:.](\d{2}))?\s*(?:до|по|-|–|—)\s*(\d{1,2})(?:[:.](\d{2}))?/g;
 while((m=r1.exec(w)))out.push({v:{start:hm(m[1],m[2]),end:hm(m[3],m[4])},a:m.index,b:m.index+m[0].length});
 const r2=/(?:перерыв|пауза)[а-я]*\s*(?:был[аио]?\s*)?(?:на\s*)?(?:(\d{1,3})\s*(?:мин|минут)[а-я]*|(полчаса)|(час)(?![а-я]))/g;
 while((m=r2.exec(w)))out.push({v:{minutes:m[1]?+m[1]:m[2]?30:60},a:m.index,b:m.index+m[0].length});
 return out}
const timeIn=w=>{const m=/(?:^|[^\d.:])(?:в|на|к)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(утра|вечера|дня)?/.exec(w);if(!m)return null;let h=+m[1];if(m[3]==='вечера'&&h<12)h+=12;if(m[3]==='дня'&&h<6)h+=12;return h>23||(m[2]&&+m[2]>59)?null:hm(h,m[2])};
function cutRanges(s,rs){let o='',p=0;[...rs].sort((a,b)=>a[0]-b[0]).forEach(([a,b])=>{if(a>=p){o+=s.slice(p,a);p=b}else if(b>p)p=b});return o+s.slice(p)}
const tidy=s=>s.replace(/(^|[\s,;:.(])(работал[аи]?|работали|смена|смену|добавь|добавить|запиши|внеси)(?=$|[\s,;:.)])/gi,'$1').replace(/\s+/g,' ').replace(/(\s*[,;]\s*){2,}/g,', ').replace(/\s+([,.;])/g,'$1').replace(/^[\s,;:.\-–—]+|[\s,;:\-–—]+$/g,'').trim();
function parseRecord(line){
 const lc=line.toLowerCase().replace(/ё/g,'е'),rm=[],c={type:'add_record',orig:line.trim(),breaks:[]},problems=[];
 let w=lc;const mark=(a,b)=>{rm.push([a,b]);w=blank(w,a,b)};
 const ds=scanDates(w);w=ds.w;ds.found.forEach(f=>rm.push([f.a,f.b]));
 let m=/(примечани[ея]|заметка|уточнение|uwagi)\s*[:\-]\s*([^\n]+)/.exec(w);
 if(m){c.extra=line.slice(m.index+m[0].length-m[2].length,m.index+m[0].length).trim();mark(m.index,m.index+m[0].length)}
 const er=findEarned(w);if(er){c.earned=er.value;if(er.cur)c.currency=er.cur;mark(er.a,er.b)}
 findBreaks(w).forEach(b=>{c.breaks.push(b.v);mark(b.a,b.b)});
 const tr=findRange(w);if(tr){c.start=tr.start;c.end=tr.end;mark(tr.a,tr.b)}
 const sd=scanShort(w);sd.found.forEach(f=>rm.push([f.a,f.b]));
 const dates=[...ds.found,...sd.found].sort((p,q)=>p.a-q.a);
 if(dates.some(d=>!d.key))problems.push('Не удалось распознать дату');
 const keys=[...new Set(dates.filter(d=>d.key).map(d=>d.key))];
 if(keys.length>1)problems.push('В сообщении несколько разных дат: '+keys.map(Dt).join(', '));
 if(keys.length===1)c.date=keys[0];
 const fl=/(\d{1,2})\s*(?:piętro|pietro|этаж[а-я]*|эт\.)|(?:этаж|piętro|pietro)\s*(\d{1,2})/i.exec(line);
 const ad=/(?:ul\.|ulica|al\.|ул\.|улица)\s*[^,;.\n]{2,40}?\s*\d+[a-zа-я]?(?:\/\d+)?/i.exec(line);
 const place=[ad&&ad[0].trim(),fl&&fl[0].trim()].filter(Boolean).join(', ');if(place)c.place=place;
 const desc=tidy(cutRanges(line,rm));if(desc)c.description=desc;
 if(!c.breaks.length)delete c.breaks;
 return{cmd:c,problems,hasSignal:!!(tr||er)}}

function findPeriod(lc){const t=tk(),mon=k=>addDays(k,-((wday(k)+6)%7));
 if(/позавчера/.test(lc)){const k=addDays(t,-2);return{from:k,to:k,label:'Позавчера'}}
 if(/вчера/.test(lc)){const k=addDays(t,-1);return{from:k,to:k,label:'Вчера'}}
 if(/сегодня/.test(lc))return{from:t,to:t,label:'Сегодня'};
 if(/прошл[а-яa-z0-9]+\s+недел|на прошлой неделе/.test(lc)){const f=addDays(mon(t),-7);return{from:f,to:addDays(f,6),label:'Прошлая неделя'}}
 if(/(эт[ауо][а-яa-z0-9]*|текущ[а-яa-z0-9]+)\s+недел/.test(lc)){const f=mon(t);return{from:f,to:addDays(f,6),label:'Эта неделя'}}
 const monthRange=(y,m,label)=>({from:`${y}-${p2(m)}-01`,to:addDays(`${m===12?y+1:y}-${p2(m===12?1:m+1)}-01`,-1),label});
 const [ty,tm]=t.split('-').map(Number);
 if(/прошл[а-яa-z0-9]+\s+месяц/.test(lc))return monthRange(tm===1?ty-1:ty,tm===1?12:tm-1,'Прошлый месяц');
 if(/(этот|текущ[а-яa-z0-9]+)\s+месяц/.test(lc))return monthRange(ty,tm,'Этот месяц');
 const ds=allDates(lc).found.filter(f=>f.key);
 if(ds.length===1)return{from:ds[0].key,to:ds[0].key};
 if(ds.length>=2)return{from:ds[0].key,to:ds[1].key};
 const mm=/(?:за|в)\s+(январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]*/.exec(lc);
 if(mm){const n=MON[mm[1].slice(0,3)],y=n>tm?ty-1:ty;return monthRange(y,n,['','Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'][n]+' '+y)}
 const ln=/последни[а-яa-z0-9]+\s+(\d+)\s+дн/.exec(lc);if(ln)return{from:addDays(t,-(+ln[1]-1)),to:t,label:`Последние ${ln[1]} дн.`};
 return null}

function parseMove(lc,ctx){
 const ds=allDates(lc).found.filter(f=>f.key),ymD=(ds[0]?ds[0].key:tk()).slice(0,7);
 const dayKey=n=>{let k=ymD+'-'+p2(+n);if(!ds[0]&&k>tk()){const [y,m]=ymD.split('-').map(Number);k=(m===1?y-1:y)+'-'+p2(m===1?12:m-1)+'-'+p2(+n)}return validKey(k)?k:null};
 let from,to,m;
 if(ds.length&&(m=/а не(?:\s+на)?\s+(\d{1,2})(?![\d.:])(?!\s*(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр))/.exec(lc))){to=ds[0].key;from=dayKey(m[1])}
 else if((m=/(?:с|от)\s+(\d{1,2})\s+(?:на|в)\s+(\d{1,2})(?![\d.:])/.exec(lc))){from=dayKey(m[1]);to=dayKey(m[2])}
 else if(ds.length>=2){from=/а не/.test(lc.slice(ds[0].b,ds[1].a))?ds[1].key:ds[0].key;to=from===ds[0].key?ds[1].key:ds[0].key}
 else if(ds.length===1&&ctx.selected){from=ctx.selected;to=ds[0].key}
 if(!from||!to)return{clarify:'Не понял, с какой даты на какую переносить. Например: «Перенеси все данные с 18 ноября на 17 ноября».'};
 const mode=/стар[а-яa-z0-9]+.*удал|удал[а-яa-z0-9]+.*стар|замен|перезапис/.test(lc)?'replace':/объедин|слей|вместе с/.test(lc)?'merge':undefined;
 const cmd={type:'move_day',from,to};if(mode)cmd.mode=mode;return{commands:[cmd]}}

function leadingDate(line){const f=allDates(line.toLowerCase()).found.find(x=>x.key);return f&&f.a<=14?f:null}
function parseBulk(lines){const recs=[];let started=false;
 for(const l of lines){if(leadingDate(l)){recs.push(l);started=true}else if(started)recs[recs.length-1]+=' '+l}
 const cmds=[],notes=[];
 recs.forEach((l,i)=>{const r=parseRecord(l);if(r.problems.length||!r.cmd.date)notes.push(`Строка ${i+1}: ${r.problems[0]||'дата не распознана'}`);else cmds.push(r.cmd)});
 return{commands:cmds,reply:`Разобрано записей: ${cmds.length} из ${recs.length}.${notes.length?' Не распознано: '+notes.join('; ')+'.':''}`}}

const EXAMPLES='«Начал работу», «Закончил работу», «Вчера работали с 9 до 17, заработал 180 злотых», «Измени заработок за 18 ноября на 200 злотых», «Перенеси все данные с 18 ноября на 17 ноября», «Удали перерыв за 18 ноября», «Покажи, сколько я заработал за прошлую неделю».';
function parseIntent(text,ctx){
 const raw=text.trim();if(!raw)return{clarify:'Напишите сообщение.'};
 const lc=raw.toLowerCase().replace(/ё/g,'е'),has=re=>re.test(lc);
 if(/^(отмени|откати|верни)[а-яa-z0-9]*(\s+последн[а-яa-z0-9]+)?(\s+(действие|операцию|изменение))?[.!]?$/.test(lc))return{commands:[{type:'undo'}]};
 const lines=raw.split(/\n+/).map(s=>s.replace(/^\s*(?:[-•*]|\d+[.)])\s+/,'').trim()).filter(Boolean);
 const EDITV=/(измени|поменяй|исправь|поправь|замени|установи|поставь|удали|убери|сотри|перенес|перенести|перекинь|покажи|сколько|отмени)/;
 if(lines.length>=2&&lines.filter(leadingDate).length>=2&&!has(EDITV))return parseBulk(lines);
 // сводка
 if(has(/(сколько|покажи|выведи|сводк|итог)/)&&!has(/заработал[аи]?\s*\d/)&&!has(/(измени|поменяй|исправь|удали|перенес)/)){
  const per=findPeriod(lc);if(!per)return{clarify:'За какой период показать? Например: «за прошлую неделю», «за этот месяц», «за вчера».'};
  return{commands:[{type:'query_summary',from:per.from,to:per.to,label:per.label}]}}
 // перенос
 if(has(/(перенес|перенести|перекинь|перекинуть|переписать|ошибся|ошиблись)/)&&has(/(данн|запис|смен|дат|день|дн[яи]|на\s+\d)/))return parseMove(lc,ctx);
 const ad=allDates(lc),dates=ad.found.filter(f=>f.key),target=dates[0]?dates[0].key:ctx.selected;
 // удаление
 if(has(/(удали|удалить|убери|сотри|стереть)/)){
  if(has(/перерыв|пауз/))return{commands:[{type:'delete_breaks',...(target?{date:target}:{})}]};
  if(has(/(в пути|дорог|поездк)/))return{commands:[{type:'delete_segments',...(target?{date:target}:{}),kind:'travel'}]};
  if(has(/(запис|день|смен|данные)/))return target?{commands:[{type:'delete_day',date:target}]}:{clarify:'Укажите дату записи, которую нужно удалить, например «удали запись за 18 ноября».'};
  return{clarify:'Что удалить? Например: «удали перерыв за 18 ноября» или «удали запись за 18 ноября».'}}
 // правка полей
 if(has(/(измени|поменяй|исправь|поправь|замени|установи|поставь)/)||has(/добавь[а-яa-z0-9]*\s+к\s+описани/)){
  const cmdOf=(field,value,mode)=>(target||field==='start'||field==='end')?{commands:[{type:'set_field',date:target||tk(),field,value,...(mode?{mode}:{})}]}:{clarify:'Укажите дату записи, например «за 18 ноября» или «за вчера».'};
  if(has(/дат[уы]/)){const m=parseMove(lc,ctx);return m}
  if(has(/описани/)){
   const ap=/добавь[а-яa-z0-9]*\s+к\s+описани[а-яa-z0-9]*/.exec(lc),rs=dates.map(d=>{const pre=/за\s+$/.exec(lc.slice(0,d.a));return[pre?d.a-pre[0].length:d.a,d.b]});
   if(ap){rs.push([ap.index,ap.index+ap[0].length]);const v=tidy(cutRanges(raw,rs));return v?cmdOf('description',v,'append'):{clarify:'Что добавить к описанию?'}}
   const m=/(?:на|:)\s+(.+)$/s.exec(cutRanges(raw,rs));return m&&m[1].trim()?cmdOf('description',m[1].trim(),'replace'):{clarify:'Какое должно быть новое описание?'}}
  if(has(/заработ|оплат|сумм/)){const m=new RegExp('на\\s*(\\d+(?:[.,]\\d+)?)\\s*'+CURRE+'?').exec(ad.w);return m?cmdOf('earned',Number(m[1].replace(',','.'))):{clarify:'Укажите новую сумму, например «на 250 злотых».'}}
  if(has(/(врем[а-яa-z0-9]*\s+(начал|старт)|начал[аи]?\s+в\s*\d)/)){const t=timeIn(ad.w);return t?cmdOf('start',t):{clarify:'Укажите новое время начала, например «на 8:00».'}}
  if(has(/(врем[а-яa-z0-9]*\s+(окончан|конц|заверш)|(законч|заверш)[а-яa-z0-9]*\s+в\s*\d)/)){const t=timeIn(ad.w);return t?cmdOf('end',t):{clarify:'Укажите новое время окончания, например «на 17:30».'}}
  if(has(/(адрес|этаж)/)){const m=/(?:на|:)\s+(.+)$/s.exec(raw);return m?cmdOf('place',m[1].trim(),'replace'):{clarify:'Укажите новый адрес или этаж.'}}
  return{clarify:'Не понял, что именно изменить. Демо-режим умеет менять заработок, время начала и окончания, описание и дату записи.'}}
 // «начали в X, закончили в Y[, перерыв ...]»
 const se=/начал[а-яa-z0-9]*\s+в\s*(\d{1,2}(?:[:.]\d{2})?)(?:\s*утра)?.*?(?:законч|заверш)[а-яa-z0-9]*\s+в\s*(\d{1,2}(?:[:.]\d{2})?)/.exec(lc);
 if(se){const f=x=>{const [h,m]=x.split(/[:.]/);return hm(h,m)},bk=has(/перерыв|пауза/)?findBreaks(scanDates(lc).w).map(b=>b.v):[];
  return{commands:[{type:'add_record',date:target||tk(),start:f(se[1]),end:f(se[2]),...(bk.length?{breaks:bk}:{}),orig:raw}],reply:target?undefined:'Дата не указана, подставил сегодня. Проверьте предпросмотр.'}}
 // интервалы времени: дорога, работа, перерыв («Ехал с 8:00 до 8:40», «Работал с 9 до 12», «Перерыв 30 минут»)
 {const segs=demoSegments(lc);
  if(segs.length&&!findEarned(lc)&&!has(/заработ/)&&!has(/(начал|начали|начинаем|приступ|законч|заверш)/)){const d=scanDates(lc).found.find(f=>f.key);
   return{commands:[{type:'add_segments',...(d?{date:d.key}:ctx.selected?{date:ctx.selected}:{}),segments:segs,orig:raw}]}}}
 // перерыв в реальном времени
 if(has(/((начал|начали|начинаем|ухожу|уходим|иду)[а-яa-z0-9]*\s+(на\s+)?(перерыв|паузу))|^(перерыв|пауза)[.!]?$/)&&!has(/был/))
  return{commands:[{type:'break_start'}]};
 if(has(/(закончил|закончили|закончен|окончен|конец|завершил[а-яa-z0-9]*)[а-яa-z0-9]*\s+(перерыв|паузу)|перерыв\s+(закончил[а-яa-z0-9]*|закончен|окончен|завершен)/)){const t=timeIn(lc);return{commands:[{type:'break_end',...(t?{time:t}:{})}]}}
 // запись за день
 const rec=parseRecord(raw);
 if(rec.hasSignal||(rec.cmd.date&&rec.cmd.description&&has(/добавь|запиши|внеси/))){
  if(rec.problems.length)return{clarify:rec.problems[0]+'. Уточните дату.'};
  if(!rec.cmd.date&&ctx.selected)rec.cmd.date=ctx.selected;
  if(!rec.cmd.date)return{clarify:'На какую дату записать? Напишите дату, например «вчера» или «18 ноября», либо откройте чат из нужного дня в календаре.'};
  return{commands:[rec.cmd]}}
 // дорога в реальном времени
 {const tm0=timeIn(lc);
  if(has(/^(выезжаем|выехали|поехали|едем|выезжаю|выехал)/)||has(/(начал|начали|начинаем)[а-яa-z0-9]*\s+(поездку|ехать|дорогу)/))return{commands:[{type:'travel_start',...(tm0?{time:tm0}:{})}]};
  if(has(/^(приехали|приехал|прибыли|прибыл|доехали|доехал)/)||has(/(закончил|закончили)[а-яa-z0-9]*\s+(поездку|ехать|дорогу)/))return{commands:[{type:'travel_end',...(tm0?{time:tm0}:{})}]}}
 // реальное время: начало и конец смены
 const tm=timeIn(lc),dd=dates[0];
 if(has(/(начал|начали|начинаем|приступил|приступили|стартовал)/)&&!has(/перерыв/)&&raw.length<90){
  if(dd&&dd.key!==tk()&&!tm)return{clarify:'Во сколько вы начали? Для прошлой даты время нужно указать, например «вчера начал в 8:30».'};
  return{commands:[{type:'start_shift',...(dd&&dd.key!==tk()?{date:dd.key}:{}),...(tm?{time:tm}:{})}]}}
 if(has(/(законч|заверш|заканчива|финиш)/)&&(has(/работ|смен|день/)||raw.length<30)&&raw.length<90){
  if(dd&&dd.key!==tk()&&!tm)return{clarify:'Во сколько вы закончили? Для прошлой даты время нужно указать, например «вчера закончил в 17:30».'};
  return{commands:[{type:'end_shift',...(dd&&dd.key!==tk()?{date:dd.key}:{}),...(tm?{time:tm}:{})}]}}
 if(has(/добав[а-яa-z0-9]+.*(смен|дн[яеи])/))return{clarify:'Нужны даты, время и суммы каждой смены. Пришлите список, по одной смене в строке: «15 ноября — 8:00–16:00, заработал 180 zł, монтаж мебели».'};
 return{clarify:'Демо-режим не подключён к ИИ и понимает только шаблонные фразы. Попробуйте: '+EXAMPLES}}

function demoSegments(lc){
 const out=[];
 scanDates(lc).w.split(/[,;]|\sи\s|\sпотом\s|\sзатем\s/).forEach(cl=>{
  const kind=/(ех[а-я]*|дорог[а-я]*|в пути|проезд[а-я]*)/.test(cl)?'travel':/(перерыв|пауз[а-я]*|обед[а-я]*)/.test(cl)?'break':/работал[а-я]*/.test(cl)?'work':null;
  if(!kind)return;const r=findRange(cl);
  if(r){out.push({kind,start:r.start,end:r.end,...(kind==='travel'&&/на объект/.test(cl)?{note:'на объект'}:{})});return}
  if(kind!=='work'){const m=/(\d{1,3})\s*мин|полчаса|(?:^|\s)час(?![а-я])/.exec(cl);if(m)out.push({kind,minutes:m[1]?+m[1]:/полчаса/.test(cl)?30:60})}});
 return out}
function photoIntent(text,imgs,ctx){
 const d=allDates(text.toLowerCase()).found.find(f=>f.key),date=d?d.key:ctx.selected;
 if(!date)return{clarify:'К какому дню прикрепить фото? Напишите дату («вчера», «20 ноября») или откройте чат из нужного дня в календаре.'};
 return{commands:[{type:'attach_photos',date,photos:imgs.map(a=>({id:a.id}))}]}}
const LocalDemoProvider={id:'local',name:'Демо-режим (локальный разбор, не ИИ)',isReal:false,supports:{image:true,audio:false},
 async interpret(req){await tick();const ctx=req.context||{},imgs=(req.attachments||[]).filter(a=>a.kind==='image'),text=(req.text||'').trim();
  if(!text&&imgs.length)return photoIntent('',imgs,ctx);
  let r=parseIntent(text,ctx);
  if(imgs.length){const c=r.commands||[];
   if(c.length===1&&c[0].type==='add_record')c[0].photos=imgs.map(a=>({id:a.id}));
   else if(!c.length)r=photoIntent(text,imgs,ctx)
   else r={...r,reply:((r.reply||'')+' Фото к этому действию не относятся: отправьте их отдельным сообщением с датой.').trim()}}
  return{commands:r.commands||[],reply:r.reply,clarify:r.clarify}}};
AI.register(LocalDemoProvider);AI.register(HttpProxyProvider);
