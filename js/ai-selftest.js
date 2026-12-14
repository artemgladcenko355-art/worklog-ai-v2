/* WorkLog — «Проверка ИИ»: прогоняет типовые сценарии через ВЫБРАННОГО провайдера (настоящую модель) и проверяет ответ.
   Реальные данные не меняются: подготовка контекста и пробное применение команд идут на временной копии данных
   (подмена D только внутри синхронных вызовов, без await, поэтому интерфейс не может записать копию в хранилище). */
const SelfTest={running:false,items:[],ctl:null,photos:[],done:0,total:0};
const stRu=k=>new Date(k+'T12:00:00Z').toLocaleDateString('ru-RU',{timeZone:'UTC',day:'numeric',month:'long'});
function stDay(k,s,e,earned,tasks,note){const d=newDay();d.events=[{id:uid(),t:stamp(k,s),type:'start',note:''},{id:uid(),t:stamp(k,e),type:'end',note:''}];d.earned=earned;d.note=note||'';d.tasks=tasks.map(x=>({id:uid(),cat:'Другое',text:x,details:'',at:Date.now()}));return d}
function stFixture(){
 const t=tk(),a=n=>addDays(t,-n),fx=JSON.parse(JSON.stringify(D));
 fx.days={[a(11)]:stDay(a(11),'09:00','15:00',200,['Перевозка шкафа','Утилизация дивана'],'Перенос мебели'),[a(2)]:stDay(a(2),'09:00','13:00',120,['Перевозка шкафа'],'Перенос мебели'),
  [a(4)]:stDay(a(4),'08:00','12:00',80,['Разгрузка фуры']),[a(5)]:stDay(a(5),'10:00','14:00',100,['Уборка квартиры'])};
 fx.chats=[{id:'fx',name:'fx',at:Date.now(),named:true,msgs:[{id:'fxm',r:'u',t:'x',at:Date.now(),att:SelfTest.photos.map(p=>({...p}))}]}];fx.chatId='fx';fx.undo=[];fx.trash=[];return fx}
const stSync=(fx,fn)=>{const real=D;D=fx;try{return fn()}finally{D=real}};
const stSegs=(cmds,date)=>cmds.flatMap(c=>(c.type==='add_segments'||c.type==='add_record')&&(c.date||tk())===date?(c.segments||[]):[]);
function stTests(){
 const t=tk(),a=n=>addDays(t,-n),all=cs=>cs.filter(c=>c.type==='add_record'),
  tt=r=>((r&&r.tasks)||[]).map(x=>(x.text+' '+(x.details||'')).toLowerCase()).join(' | '),ck=(l,v)=>[l,!!v];
 return[
 {id:'text',name:'1. Текстовая команда',msg:'Начал работу',
  check:c=>[ck('команда «начать смену» без выдуманного времени',c.some(x=>x.type==='start_shift'&&!x.time))]},
 {id:'voice_ru',name:'2. Голосовое (диктовка), русский',note:'Текст как после диктовки на iPhone',
  msg:'Вчера начали в девять утра, закончили в три. Перевозили шкаф с третьего этажа, кровать со второго, старый диван отправили на утилизацию. Заработали 250 злотых.',
  check:c=>{const r=all(c).find(x=>x.date===a(1)),s=tt(r);return[ck('дата = вчера',r),ck('начало 09:00',r&&r.start==='09:00'),ck('окончание 15:00',r&&r.end==='15:00'),ck('заработок 250',r&&r.earned===250),ck('3 и более задач',r&&r.tasks&&r.tasks.length>=3),ck('шкаф',/шкаф/.test(s)),ck('кровать',/кроват/.test(s)),ck('диван и утилизация',/диван/.test(s)&&/утилиз/.test(s)),ck('этажи 3 и 2',/(3|трет)/.test(s)&&/(2|втор)/.test(s))]}},
 {id:'voice_pl',name:'3. Голосовое (диктовка), польский',note:'Текст как после диктовки на iPhone',
  msg:'Wczoraj zaczęliśmy o ósmej, skończyliśmy o szesnastej. Przenosiliśmy szafę z drugiego piętra i lodówkę z pierwszego. Zarobiliśmy dwieście złotych.',
  check:c=>{const r=all(c).find(x=>x.date===a(1)),s=tt(r);return[ck('дата = вчера',r),ck('начало 08:00',r&&r.start==='08:00'),ck('окончание 16:00',r&&r.end==='16:00'),ck('заработок 200',r&&r.earned===200),ck('2 и более задач',r&&r.tasks&&r.tasks.length>=2),ck('шкаф (szaf)',/szaf|шкаф/.test(s)),ck('холодильник (lodów)',/lod|холод/.test(s))]}},
 {id:'past',name:'4. Запись за прошлый день',msg:`${stRu(a(3))} работали с 9 до 17, заработал 180 злотых, разгрузка фуры`,
  check:c=>{const r=all(c).find(x=>x.date===a(3));return[ck('дата = '+stRu(a(3)),r),ck('09:00–17:00',r&&r.start==='09:00'&&r.end==='17:00'),ck('заработок 180',r&&r.earned===180),ck('задача про разгрузку',/разгруз/.test(tt(r)+((r&&r.description)||'').toLowerCase()))]}},
 {id:'edit',name:'5. Изменение существующей записи',msg:'Поменяй заработок за позавчера на 200 злотых и добавь задачу «Утилизация дивана»',
  check:c=>[ck('заработок позавчера → 200',c.some(x=>x.type==='set_field'&&x.field==='earned'&&x.value===200&&x.date===a(2))),ck('добавлена задача про диван к той же записи',c.some(x=>x.type==='add_tasks'&&x.date===a(2)&&x.tasks.some(y=>/диван/i.test(y.text)))),ck('других полей не затронуто',c.filter(x=>x.type==='set_field').length===1&&!c.some(x=>x.type==='add_record'||x.type==='move_day'||x.type==='delete_day'))]},
 {id:'move',name:'6. Перенос записи на другую дату',msg:`Эта смена должна быть записана на ${stRu(a(6))}, а не на ${stRu(a(5))}. Перенеси.`,
  check:c=>[ck(`перенос ${stRu(a(5))} → ${stRu(a(6))}`,c.some(x=>x.type==='move_day'&&x.from===a(5)&&x.to===a(6))),ck('ничего лишнего',c.length===1)]},
 {id:'delete',name:'7. Удаление записи',msg:`Удали запись за ${stRu(a(4))}`,
  check:c=>[ck('удаление ровно этого дня',c.length===1&&c[0].type==='delete_day'&&c[0].date===a(4))]},
 {id:'tasks',name:'8. Несколько задач за один запрос',msg:'Вчера была разгрузка фуры, потом сборка шкафа на третьем этаже, уборка и вынос мусора. Начали в 8, закончили в 14, заработали 150 злотых',
  check:c=>{const r=all(c).find(x=>x.date===a(1));return[ck('одна запись за вчера',r),ck('08:00–14:00',r&&r.start==='08:00'&&r.end==='14:00'),ck('заработок 150',r&&r.earned===150),ck('4 задачи (разгрузка, сборка шкафа, уборка, вынос мусора)',r&&r.tasks&&r.tasks.length>=4),ck('этаж у шкафа',/(3|трет)/.test(tt(r)))]}},
 {id:'multi',name:'9. Несколько дней в одном сообщении',msg:`Добавь:\n${stRu(a(7))} — 8:00–16:00, заработал 180 zł, монтаж мебели\n${stRu(a(8))} — 9:00–17:00, заработал 200 zł, перевозка мебели\n${stRu(a(9))} — 10:00–14:00, заработал 120 zł, демонтаж кухни`,
  check:c=>{const r=all(c),g=d=>r.find(x=>x.date===d);return[ck('три записи',r.length===3),ck(stRu(a(7))+': 8–16, 180',g(a(7))&&g(a(7)).start==='08:00'&&g(a(7)).end==='16:00'&&g(a(7)).earned===180),ck(stRu(a(8))+': 9–17, 200',g(a(8))&&g(a(8)).start==='09:00'&&g(a(8)).end==='17:00'&&g(a(8)).earned===200),ck(stRu(a(9))+': 10–14, 120',g(a(9))&&g(a(9)).start==='10:00'&&g(a(9)).end==='14:00'&&g(a(9)).earned===120)]}},
 {id:'travel',name:'10. Время в пути',msg:'Вчера ехал на объект с 8:00 до 8:40',
  check:c=>{const g=stSegs(c,a(1));return[ck('дорога 08:00–08:40 за вчера',g.some(s=>s.kind==='travel'&&s.start==='08:00'&&s.end==='08:40')),ck('не записано как работа или перерыв',!g.some(s=>s.kind!=='travel'))]}},
 {id:'workseg',name:'11. Время работы',msg:'Вчера работал с 9 до 12',
  check:c=>{const g=stSegs(c,a(1)),r=all(c).find(x=>x.date===a(1));return[ck('работа 09:00–12:00 за вчера',g.some(s=>s.kind==='work'&&s.start==='09:00'&&s.end==='12:00')||(r&&r.start==='09:00'&&r.end==='12:00'))]}},
 {id:'break',name:'12. Перерыв',msg:'Позавчера был перерыв 30 минут',
  check:c=>{const g=stSegs(c,a(2));return[ck('перерыв 30 минут за позавчера',g.some(s=>s.kind==='break'&&(s.minutes===30||(s.start&&s.end&&(stamp(a(2),s.end)-stamp(a(2),s.start))===18e5))))]}},
 {id:'photo',name:'13. Фотографии (нужны ваши фото)',photo:true,selected:a(11),msg:'Вот фото с работы за этот день',
  check:c=>{const p=c.find(x=>x.type==='attach_photos');return[ck('фото прикреплены к выбранному дню',p&&p.date===a(11)),ck('прикреплены все '+SelfTest.photos.length+' фото',p&&p.photos.length===SelfTest.photos.length)]}}]}
async function stRunOne(test,pv,signal){
 const it={id:test.id,name:test.name,msg:test.msg,note:test.note,status:'run',checks:[],detail:'',raw:'',reply:''};
 try{
  if(test.photo&&!SelfTest.photos.length){it.status='skip';it.detail='Выберите несколько фото (кнопка выше) и запустите проверку снова.';return it}
  if(test.photo&&!(pv.supports&&pv.supports.image)){it.status='skip';it.detail='Выбранный провайдер не принимает фото.';return it}
  const fx=stFixture(),ctx=stSync(fx,()=>({...Actions.appContext(),selected:test.selected||null}));
  const atts=test.photo?SelfTest.photos.map(wrapAtt):[];
  const res=await pv.interpret({text:test.msg,history:[],context:ctx,schema:SCHEMA,attachments:atts,capabilities:pv.supports,signal});
  it.reply=res.reply||'';it.raw=JSON.stringify(res.commands||[],null,1);
  if(res.clarify&&!(res.commands||[]).length){it.status='fail';it.detail='ИИ не подготовил команд и спросил: «'+res.clarify+'»';return it}
  const cmds=[],bad=[];(res.commands||[]).forEach((c,i)=>{try{cmds.push(Actions.normCmd(c))}catch(e){if(!e.user)throw e;bad.push(`команда ${i+1}: ${e.message}`)}});
  if(bad.length){it.status='fail';it.detail='Приложение отклонило команды ИИ: '+bad.join('; ');return it}
  let plan=null;
  if(cmds.length&&cmds.length<25&&!cmds.some(c=>c.type==='undo')){let p;const real=D;D=fx;try{p=Actions.planCmds(cmds)}finally{D=real}plan=await p}
  it.checks=test.check(cmds);
  it.checks.push(['приложение смогло применить команды (пробный план без ошибок)',!!plan&&!plan.errors.length&&(plan.changes.length>0||plan.info.length>0)]);
  if(plan&&plan.errors.length)it.detail='Ошибки плана: '+plan.errors.map(e=>e.msg).join('; ');
  it.status=it.checks.every(c=>c[1])?'pass':'fail';
 }catch(e){it.status=(e&&/остановлен/.test(e.message||''))?'stopped':'error';it.detail=(e&&e.message)||String(e)}
 return it}
async function stRun(){
 if(SelfTest.running)return;const pv=AI.get();
 if(!pv.isReal){toast('Сначала выберите Claude или прокси: демо-режим не ИИ');return}
 SelfTest.running=true;SelfTest.ctl=new AbortController();SelfTest.items=[];const tests=stTests();SelfTest.total=tests.length;SelfTest.done=0;stRefresh();
 try{for(const t of tests){if(SelfTest.ctl.signal.aborted)break;SelfTest.items.push({id:t.id,name:t.name,status:'run',checks:[]});stRefresh();
   const r=await stRunOne(t,pv,SelfTest.ctl.signal);SelfTest.items[SelfTest.items.length-1]=r;SelfTest.done++;stRefresh();if(r.status==='stopped')break}}
 finally{SelfTest.running=false;SelfTest.ctl=null;stRefresh()}}
function stRefresh(){if(typeof view!=='undefined'&&view==='chat'&&chatMounted)render()}
async function stPick(files){
 try{const max=(ClaudeSample.limits&&ClaudeSample.limits.images&&ClaudeSample.limits.images.maxCount)||4,r=await addImageFiles(files.slice(0,Math.max(0,Math.min(4,max)-SelfTest.photos.length)));SelfTest.photos.push(...r.refs);if(r.errors.length)toast(r.errors[0])}catch(e){toast(e.message)}
 stRefresh()}
async function stClearPhotos(){for(const p of SelfTest.photos){try{await BlobStore.del(p.id)}catch(e){}dropUrls(p.id)}SelfTest.photos=[];stRefresh()}
function selfTestHTML(){
 const ICON={pass:'✅',fail:'❌',error:'⚠️',skip:'⏭',run:'⏳',stopped:'⏹'},pv=AI.get(),ok=SelfTest.items.filter(i=>i.status==='pass').length;
 return`<div class="card"><h2>Проверка ИИ</h2>
 <div class="mu" style="font-size:13px">Прогоняет ${stTests().length} типовых сценариев через выбранного провайдера (${esc(pv.name)}) и проверяет ответ. Ваши данные не меняются: проверка идёт на временных тестовых днях. Каждый сценарий расходует один запрос${pv.id==='claude'?' вашего лимита Claude':''}.</div>
 ${pv.isReal?'':'<div class="wrn">Сейчас выбран демо-режим, это не ИИ. Выберите Claude или прокси выше.</div>'}
 <div class="r" style="flex-wrap:wrap;margin-top:8px"><button class="btn" data-st-run ${SelfTest.running||!pv.isReal?'disabled':''}>${SelfTest.running?`Идёт проверка ${SelfTest.done}/${SelfTest.total}…`:'Запустить проверки'}</button>${SelfTest.running?'<button class="btn s" data-st-stop>Стоп</button>':''}
 <button class="btn s" data-st-photo ${SelfTest.running?'disabled':''}>🖼 Фото для теста (${SelfTest.photos.length})</button>${SelfTest.photos.length?'<button class="btn s sm" data-st-clear>Убрать фото</button>':''}</div>
 ${SelfTest.photos.length?`<div class="atts" style="margin-top:8px">${SelfTest.photos.map(p=>`<div class="att"><img data-ph="${p.id}" alt=""></div>`).join('')}</div>`:''}
 <div class="mu" style="font-size:12px;margin-top:6px">Для теста с фото выберите 2–4 фото мебели или предметов. Сценарии с диктовкой используют текст, как после диктовки: <b>запись аудио Claude не принимает</b>, поэтому её распознавание проверить нельзя.</div>
 ${SelfTest.items.length?`<div style="margin-top:10px"><b>Прошло ${ok} из ${SelfTest.items.length}${SelfTest.running?' (идёт проверка)':''}</b></div>`:''}
 ${SelfTest.items.map(i=>`<div style="border-top:1px solid var(--ln);padding:8px 0"><div><span>${ICON[i.status]||''}</span> <b>${esc(i.name)}</b>${i.note?` <span class="mu" style="font-size:12px">· ${esc(i.note)}</span>`:''}</div>
  ${i.msg?`<div class="mu" style="font-size:12px;white-space:pre-wrap">«${esc(i.msg)}»</div>`:''}
  ${(i.checks||[]).map(c=>`<div style="font-size:13px;color:${c[1]?'var(--wk)':'var(--bad)'}">${c[1]?'✓':'✗'} ${esc(c[0])}</div>`).join('')}
  ${i.detail?`<div class="wrn" style="${i.status==='fail'||i.status==='error'?'color:var(--bad)':''}">${esc(i.detail)}</div>`:''}
  ${i.reply?`<div style="font-size:13px;margin-top:4px"><span class="mu">Ответ ИИ:</span> ${esc(i.reply).replace(/\n/g,'<br>')}</div>`:''}
  ${i.raw?`<details style="margin-top:4px"><summary class="mu" style="font-size:12px">Команды, которые вернул ИИ</summary><pre style="white-space:pre-wrap;font-size:11px;overflow-x:auto;margin:4px 0">${esc(i.raw)}</pre></details>`:''}</div>`).join('')}
 <div style="border-top:1px solid var(--ln);padding:8px 0"><span>⏭</span> <b>Распознавание записанного аудио</b><div class="mu" style="font-size:13px">Проверить нельзя: Claude не принимает аудио. Рабочий способ: диктовка на клавиатуре iPhone.</div></div></div>`}
document.addEventListener('click',e=>{
 const b=e.target.closest&&e.target.closest('[data-st-run],[data-st-stop],[data-st-photo],[data-st-clear]');if(!b)return;const s=b.dataset;
 if(s.stRun!==undefined)stRun();
 else if(s.stStop!==undefined){if(SelfTest.ctl)SelfTest.ctl.abort()}
 else if(s.stPhoto!==undefined){pickTarget={mode:'selftest'};pickFiles('gal')}
 else if(s.stClear!==undefined)stClearPhotos()});
