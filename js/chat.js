/* WorkLog — раздел «AI-чат» (интерфейс).
   Данные меняет только слой действий (commands.js); команды приходят от активного AI-провайдера (ai-provider.js);
   файлы лежат в media.js. Чат устроен как колонка на всю высоту видимой области:
   шапка и поле ввода не прокручиваются, прокручивается только область сообщений. */
let chatCtl=null,chatBusy=false,chatPlan=null,chatProg='',chatDraft='',chatPanel=null,chatLastPanel=null,chatAll=false,chatStick=true,chatMounted=false,chatForce=false,chatAtt=[],attBusy=false;
const chatCtx={date:null};
const fld=(l,n,v,t='text',x='')=>`<label>${l}</label><input name="${n}" type="${t}" value="${esc(v)}" ${x}>`;
const curChat=()=>D.chats.find(c=>c.id===D.chatId)||D.chats[0];
const cmsg=(r,t,extra)=>{const c=curChat();c.msgs.push({id:uid(),r,t,at:Date.now(),...extra});if(c.msgs.length>200)c.msgs.splice(0,c.msgs.length-200);c.at=Date.now();
 if(r==='u'&&!c.named){c.name=String(t).replace(/\s+/g,' ').trim().slice(0,30)||'Чат';c.named=true}save()};
const lastUndoId=()=>D.undo.length?D.undo[D.undo.length-1].id:null;
const QUICK=[['Начал работу','send'],['Закончил работу','send'],['Сколько я заработал за прошлую неделю?','send'],['Вчера работали с 9 до 17, заработал 180 злотых','fill'],['Измени заработок за вчера на 250 злотых','fill'],['Перенеси все данные с 18 ноября на 17 ноября','fill']];
const AUDIO_NOTE='Голосовое сохранено в чате, но распознавание речи требует подключённого ИИ, а текущий режим его не поддерживает. Напишите то же текстом или подключите ИИ (Журнал → AI-провайдер).';
const IMAGE_NOTE='Этот провайдер не получает фото (включите передачу вложений в разделе «Журнал»). Фото можно прикрепить к дню вручную в календаре.';
const attSummary=a=>'📎 '+[a.filter(x=>x.kind==='image').length&&`Фото: ${a.filter(x=>x.kind==='image').length}`,a.filter(x=>x.kind==='audio').length&&`Голосовых: ${a.filter(x=>x.kind==='audio').length}`].filter(Boolean).join(', ');

/* ---------- разметка ---------- */
const attHTML=m=>(m.att&&m.att.length)?`<div class="mia">${m.att.map(a=>a.gone?'<span class="mu" style="font-size:12px">[вложение удалено]</span>':a.kind==='image'?`<img class="mi" data-ph="${a.id}" data-media-open="${a.id}" data-media-set="${m.att.filter(x=>x.kind==='image'&&!x.gone).map(x=>x.id).join(',')}" alt="">`:`<audio controls preload="none" data-au="${a.id}"></audio>`).join('')}</div>`:'';
const msgHTML=m=>`<div class="m ${m.r}">${esc(m.t).replace(/\n/g,'<br>')}${attHTML(m)}${m.act&&m.act===lastUndoId()?' <button class="lnk" data-c-undo>Отменить</button>':''}<small>${T(m.at)}</small></div>`;
function headerHTML(){const c=curChat();
 return`<div class="ttl"><b>${esc(c.name)}</b></div><div class="r hb"><button class="btn s sm" data-c-panel="chats">${chatPanel==='chats'?'← Чат':'Чаты'}</button><button class="btn s sm" data-c-panel="log">${chatPanel==='log'?'← Чат':'Журнал'}</button><button class="btn s sm" data-c-undo ${D.undo.length?'':'disabled'} aria-label="Отменить последнее действие">↶ Отменить</button></div>`}
function cbarHTML(){const pv=AI.get(),demo=!pv.isReal,lbl=demo?'Демо-режим: ИИ не подключён, понимаются только шаблонные фразы':pv.id==='claude'?'Claude · ваш аккаунт, без API-ключа':'Внешний ИИ через ваш прокси';
 return`<span class="demo ${demo?'':'real'}">${lbl}</span>${chatCtx.date?`<span class="ctxchip">День: ${Dt(chatCtx.date)}<button data-c-ctxoff aria-label="Убрать выбранный день">✕</button></span>`:''}`}
function cxHTML(){
 const v=typeof Voice!=='undefined'?Voice:{state:'idle'};let h='';
 if(v.state==='rec')h+=`<div class="vbar"><span class="rec-dot"></span><b>${fmtDur(v.dur)}</b><span class="mu" style="flex:1">Идёт запись…</span><button class="btn sm" data-c-vstop>Стоп</button><button class="btn s sm" data-c-vcancel>Отмена</button></div>`;
 else if(v.state==='review')h+=`<div class="vbar"><audio controls src="${v.url}"></audio><button class="btn s sm" data-c-vcancel aria-label="Удалить запись">✕</button><button class="btn sm" data-c-vattach>Прикрепить</button></div>`;
 if(attBusy)h+='<div class="mu" style="font-size:13px;margin-bottom:6px">Обработка файла…</div>';
 if(chatAtt.length)h+=`<div class="atts">${chatAtt.map(a=>a.kind==='image'?`<div class="att"><img data-ph="${a.id}" alt=""><button class="x" data-c-attrm="${a.id}" aria-label="Убрать фото">×</button></div>`:`<div class="att au"><audio controls preload="none" data-au="${a.id}"></audio><button class="x" data-c-attrm="${a.id}" aria-label="Убрать аудио">×</button></div>`).join('')}</div>`;
 return h+`<div class="chips">${QUICK.map(q=>`<button class="btn s sm" data-c-chip="${esc(q[0])}" data-c-mode="${q[1]}" ${chatBusy?'disabled':''}>${esc(q[0].length>34?q[0].slice(0,32)+'…':q[0])}</button>`).join('')}<button class="btn s sm" data-c-clear="${D.chatId}" ${curChat().msgs.length?'':'disabled'}>Очистить историю</button></div>`}

const SEGN={travel:'В пути',work:'Работа',break:'Перерыв'};
const segRows=sg=>sg&&sg.length?`<div class="kv"><span>Интервалы</span><span><ul>${sg.map(s=>`<li>${SEGN[s.kind]} ${s.start?s.start+'–'+s.end:s.minutes+' мин'}${s.note?' ('+esc(s.note)+')':''}</li>`).join('')}</ul></span></div>`:'';
function recRows(c){
 const kv=(k,v)=>v?`<div class="kv"><span>${k}</span><span>${v}</span></div>`:'',ph=c.photos||[],tk=c.tasks||[];
 const same=(a,b)=>a&&b&&String(a).toLowerCase()===String(b).toLowerCase();
 const tasks=tk.map(t=>{const n=ph.filter(p=>same(p.task,t.text)).length;return`<li>${esc(t.text)}${t.details?` — ${esc(t.details)}`:''}${n?` · 📷 ${n}`:''}</li>`}).join('');
 const unl=ph.filter(p=>!tk.some(t=>same(p.task,t.text))).length;
 return kv('Дата',esc(DL(c.date))+' · '+Dt(c.date))+kv('Начало',c.start||'не указано')+kv('Окончание',c.end||'не указано')
  +kv('Перерывы',(c.breaks||[]).map(b=>b.minutes!=null?b.minutes+' мин':`${b.start}–${b.end}`).join(', '))+kv('Заработок',c.earned!=null?M(c.earned):'')
  +segRows(c.segments)+(tasks?kv('Задачи','<ul>'+tasks+'</ul>'):'')+kv('Описание',esc(c.description||''))+kv('Адрес / этаж',esc(c.place||''))+kv('Примечания',esc(c.extra||''))
  +kv('Фото',ph.length?`${ph.length}${unl&&tk.length?` (без задачи: ${unl})`:''}`:'')}
function pendingHTML(){
 const cp=chatPlan;if(!cp)return'';const p=cp.plan,one=p.cmds.length===1?p.cmds[0]:null,rec=one&&one.type==='add_record'?one:null,att=one&&one.type==='attach_photos'?one:null,seg=one&&one.type==='add_segments'?one:null;
 const lim=chatAll?1e9:12,kc={new:'+',edit:'~',del:'−'};
 let h=`<div class="card pv ${rec?'rc':''}"><b>${rec?'Распознана рабочая запись':att?'Прикрепить фото к дню':seg?'Время в пути, работа и перерывы':'Предпросмотр'}</b><div class="mu" style="font-size:12px;margin-bottom:6px">Данные ещё не сохранены</div>`;
 h+=p.conflicts.map(c=>`<div class="cf"><div>${esc(c.text)}</div><div class="r" style="flex-wrap:wrap;margin-top:6px">${c.options.map(o=>`<button class="btn s sm" data-c-res="${c.i}|${c.key}|${o[0]}">${esc(o[1])}</button>`).join('')}<button class="btn s sm" data-c-res="x|x|cancel">Отмена</button></div></div>`).join('');
 if(rec)h+=recRows(rec);
 else if(seg)h+=`<div class="kv"><span>Дата</span><span>${esc(DL(seg.date||tk()))} · ${Dt(seg.date||tk())}</span></div>${segRows(seg.segments)}`;
 else if(att)h+=`<div class="kv"><span>День</span><span>${esc(DL(att.date))} · ${Dt(att.date)}</span></div><div class="kv"><span>Фото</span><span>${att.photos.length}</span></div>`;
 else h+=p.changes.slice(0,lim).map(c=>`<div class="chg ${c.kind}"><b>${kc[c.kind]} ${Dt(c.k)}</b><div>${c.kind==='new'?'':`<span class="mu">было: ${esc(c.was)}</span><br>`}<span>${c.kind==='del'?'будет: ':'станет: '}${esc(c.now)}</span></div></div>`).join('')
  +(p.changes.length>lim?`<button class="btn s sm" data-c-all style="margin:8px 0">Показать все (${p.changes.length})</button>`:'');
 if(p.x.trash.length)h+=`<div class="mu" style="font-size:12px;margin-top:6px">В корзину (30 дней, можно восстановить): ${p.x.trash.map(t=>Dt(t.k)).join(', ')}</div>`;
 h+=p.warn.map(w=>`<div class="wrn">⚠ ${esc(w)}</div>`).join('')+p.errors.map(e=>`<div class="wrn" style="color:var(--bad)">✕ Команда ${e.i+1} будет пропущена: ${esc(e.msg)}</div>`).join('');
 return h+`<div class="r" style="margin-top:10px;flex-wrap:wrap"><button class="btn" data-c-conf ${p.conflicts.length||!p.changes.length?'disabled':''}>${p.errors.length?`Сохранить без ошибочных (${p.changes.length})`:'Подтвердить и сохранить'}</button>${rec||att?'<button class="btn s" data-c-edit>Изменить</button>':''}<button class="btn s" data-c-cancel>Отмена</button></div></div>`}
function chatsPanel(){
 return`<div class="chl"><button class="btn" data-c-new style="width:100%;margin-bottom:10px">＋ Новый чат</button>${D.chats.slice().sort((a,b)=>b.at-a.at).map(c=>`<div class="card ${c.id===D.chatId?'cur':''}" style="padding:10px 12px;margin-bottom:8px"><div class="row" style="border:0;padding:0"><div data-c-open="${c.id}" style="flex:1;min-width:0;cursor:pointer"><b>${esc(c.name)}</b><div class="mu" style="font-size:12px">${c.msgs.length} сообщ. · ${Dt(dk(c.at))} ${T(c.at)}${c.id===D.chatId?' · открыт':''}</div></div><div class="r" style="flex:none"><button class="btn s sm" data-c-clear="${c.id}">Очистить</button><button class="btn s sm" data-c-del="${c.id}" aria-label="Удалить чат">🗑</button></div></div></div>`).join('')}</div>`}
function logPanel(){
 const pr=D.set.aiProvider||'local';
 return`<div class="card"><h2>AI-провайдер</h2><select data-c-prov><option value="local" ${pr==='local'?'selected':''}>Демо-режим (локальный разбор, не ИИ)</option><option value="claude" ${pr==='claude'?'selected':''} ${ClaudeProvider.available?'':'disabled'}>Claude (встроенный, без ключа)${ClaudeProvider.available?'':' — только внутри Artifact'}</option><option value="proxy" ${pr==='proxy'?'selected':''}>Внешний ИИ через ваш прокси</option></select>
 ${pr==='claude'?`<label>Модель Claude</label><select data-c-tier>${[['quick','Быстрая (проще и дешевле)'],['default','Сбалансированная'],['complex','Самая точная (медленнее)']].map(t=>`<option value="${t[0]}" ${(D.set.aiTier||'default')===t[0]?'selected':''}>${t[1]}</option>`).join('')}</select><div class="mu" style="font-size:12px;margin-top:6px">Запросы идут через ваш аккаунт Claude и расходуют его лимит (при первом запросе Claude спросит разрешение). Фото ${ClaudeProvider.supports.image?'передаются Claude и распознаются':'в этом окне не передаются'}. <b>Аудио Claude не принимает</b>: для речи используйте диктовку на клавиатуре iPhone.</div>`:''}
 ${pr==='proxy'?`<label>HTTPS-адрес прокси (API-ключ хранится только на нём, не в приложении)</label><input data-c-url value="${esc(D.set.aiProxy||'')}" placeholder="https://ваш-прокси.example.workers.dev"><div class="row"><span>Прокси принимает фото и аудио</span><input type="checkbox" data-s="aiAttach" ${D.set.aiAttach?'checked':''} style="width:22px;height:22px"></div><div class="mu" style="font-size:12px">Включайте, если ваша модель умеет обрабатывать изображения и речь. Файлы уходят на ваш прокси по HTTPS.</div>`:''}
 <div class="mu" style="font-size:12px;margin-top:6px">Подключение ИИ описано в docs/AI-INTEGRATION.md. Без прокси работает только демо-режим: он не распознаёт речь и содержимое фото.</div>
 <div class="row"><span>Подтверждать изменения</span><input type="checkbox" data-s="confirm" ${D.set.confirm!==false?'checked':''} style="width:22px;height:22px"></div>
 <div class="mu" style="font-size:12px">Удаления, переносы, замены и пакеты из нескольких записей подтверждаются всегда.</div></div>
 ${typeof selfTestHTML==='function'?selfTestHTML():''}
 <div class="card"><h2>Журнал действий</h2>${D.actions.slice(0,15).map(a=>`<div class="row" style="font-size:13px;align-items:flex-start"><span>${esc(a.label)}${a.undone?' <i class="mu">(отменено)</i>':''}</span><span class="mu" style="white-space:nowrap">${Dt(dk(a.at))} ${T(a.at)}</span></div>`).join('')||'<div class="mu">Действий пока нет</div>'}</div>
 <div class="card"><h2>Корзина (30 дней)</h2>${D.trash.map(t=>`<div class="row" style="align-items:flex-start"><div><b>${Dt(t.k)}</b> <span class="mu" style="font-size:12px">${esc(t.why)}</span><div class="mu" style="font-size:12px">${esc(Actions.daySum(t.snap))}</div></div><button class="btn s sm" data-c-rest="${t.id}">Восстановить</button></div>`).join('')||'<div class="mu">Корзина пуста</div>'}</div>`}
function bodyHTML(){
 if(chatPanel==='chats')return chatsPanel();if(chatPanel==='log')return logPanel();
 const ms=curChat().msgs;
 return(ms.length?ms.map(msgHTML).join(''):'<div class="mu" style="text-align:center;padding:18px 8px">Пишите, что произошло на работе, записывайте голос или прикрепляйте фото. Примеры ниже.</div>')
  +(chatBusy?`<div class="m a typing">Обрабатываю запрос${chatProg?' · '+chatProg:''}<span>.</span><span>.</span><span>.</span>${chatCtl?' <button class="btn s sm" data-c-stop>Стоп</button>':''}</div>`:'')+pendingHTML()}
V.chat=function(){
 return`<div class="cw" id="cw"><div class="hdr" id="ch">${headerHTML()}</div><div class="cbar" id="cb">${cbarHTML()}</div><div class="msgs" id="cm">${bodyHTML()}</div><button class="down" id="cdown" data-c-down hidden aria-label="К последнему сообщению">↓</button><div class="comp" id="cc"><div id="ccx">${cxHTML()}</div><div class="inrow"><button class="btn s" data-c-attach aria-label="Прикрепить файл">＋</button><textarea id="ci" rows="1" placeholder="Сообщение" enterkeyhint="send">${esc(chatDraft)}</textarea><button class="btn s" data-c-mic aria-label="Записать голосовое">🎙</button><button class="btn" id="cs" data-c-send aria-label="Отправить" ${chatBusy||attBusy?'disabled':''}>↑</button></div></div></div>`};

/* ---------- обновление без пересоздания поля ввода ---------- */
function chatAfter(prevTop){
 const m=$('cm');if(!m)return;
 if(chatPanel!==chatLastPanel){m.scrollTop=0;chatLastPanel=chatPanel}
 else if(!chatPanel&&(chatForce||chatStick))m.scrollTop=m.scrollHeight;
 else if(typeof prevTop==='number')m.scrollTop=prevTop;
 chatForce=false;const d=$('cdown');if(d)d.hidden=chatStick||!!chatPanel;
 const cc=$('cc'),r=document.documentElement;if(cc&&cc.offsetHeight&&r&&r.style)r.style.setProperty('--compH',cc.offsetHeight+'px')}
function chatUpdate(){
 const m=$('cm'),prev=m?m.scrollTop:0;
 $('ch').innerHTML=headerHTML();$('cb').innerHTML=cbarHTML();m.innerHTML=bodyHTML();$('ccx').innerHTML=cxHTML();
 const s=$('cs');if(s)s.disabled=chatBusy||attBusy;
 hydrateMedia();chatAfter(prev)}
function voiceChanged(){if(view==='chat'&&chatMounted){$('ccx').innerHTML=cxHTML();hydrateMedia()}}
function syncVV(){
 const r=typeof document!=='undefined'&&document.documentElement;if(!r||!r.style)return;
 const vv=typeof window!=='undefined'?window.visualViewport:null,nav=document.getElementById('nav');
 if(nav&&nav.offsetHeight)r.style.setProperty('--navh',nav.offsetHeight+'px');
 if(vv){r.style.setProperty('--vvh',vv.height+'px');r.style.setProperty('--vvt',vv.offsetTop+'px')}
 const kb=view==='chat'&&!!vv&&(window.innerHeight-vv.height>120);
 if(document.body.classList)document.body.classList.toggle('kb',kb);
 const cc=$('cc');if(cc&&cc.offsetHeight)r.style.setProperty('--compH',cc.offsetHeight+'px');
 if(view==='chat'&&!chatPanel&&(kb||chatStick)){const m=$('cm');if(m&&m.scrollHeight)m.scrollTop=m.scrollHeight}}
if(typeof window!=='undefined'){if(window.visualViewport){window.visualViewport.addEventListener('resize',syncVV);window.visualViewport.addEventListener('scroll',syncVV)}window.addEventListener('resize',syncVV)}
document.addEventListener('scroll',e=>{const m=e.target;if(m&&m.id==='cm'){chatStick=m.scrollHeight-m.scrollTop-m.clientHeight<80;const d=$('cdown');if(d)d.hidden=chatStick||!!chatPanel}},true);
const _chatBase=render;
render=function(){
 if(view==='chat'){
  if(document.body.classList)document.body.classList.add('chatmode');
  if(chatMounted&&$('cw')&&$('ci')){chatUpdate();return}
  _chatBase();$('app').classList.add('cv');chatMounted=true;chatForce=true;chatLastPanel=chatPanel;syncVV();chatAfter()}
 else{chatMounted=false;if(document.body.classList)document.body.classList.remove('chatmode','kb');if(view!=='day')chatCtx.date=null;if($('app').classList)$('app').classList.remove('cv');_chatBase()}};

/* ---------- отправка сообщения ---------- */
const wrapAtt=a=>({...a,blob:async()=>{const r=await BlobStore.get(a.id);if(!r)throw E('Вложение недоступно');return new Blob([r.data],{type:r.mime})}});
async function chatSend(txt){
 const text=String(txt!==undefined?txt:chatDraft).trim(),atts=chatAtt.slice();
 if(chatBusy||attBusy||(!text&&!atts.length))return;
 if(typeof Voice!=='undefined'&&Voice.state==='review'){toast('Прикрепите или удалите записанное голосовое сообщение');return}
 chatBusy=true;chatPlan=null;chatProg='';chatDraft='';chatAll=false;chatAtt=[];chatForce=true;chatPanel=null;chatCtl=new AbortController();
 const ci=$('ci');if(ci){ci.value='';ci.style.height=''}
 cmsg('u',text||attSummary(atts),atts.length?{att:atts.map(a=>({...a}))}:{});render();
 try{
  const pv=AI.get(),sup=pv.supports||{},ok=atts.filter(a=>sup[a.kind]),skipped=atts.filter(a=>!sup[a.kind]);
  if(skipped.some(a=>a.kind==='audio'))cmsg('a',pv.audioNote||AUDIO_NOTE);
  if(skipped.some(a=>a.kind==='image'))cmsg('a',IMAGE_NOTE);
  if(!text&&!ok.length)return;
  const res=await pv.interpret({text,history:curChat().msgs.filter(m=>m.r==='u'||m.r==='a').slice(-11,-1).map(m=>({role:m.r==='u'?'user':'assistant',content:m.t})),context:Actions.appContext(),schema:SCHEMA,attachments:ok.map(wrapAtt),capabilities:sup,signal:chatCtl.signal});
  if(res.clarify)cmsg('a',res.clarify);
  if(!res.commands||!res.commands.length){if(res.reply&&res.reply!==res.clarify)cmsg('a',res.reply);if(!res.clarify&&!res.reply)cmsg('a','Не нашёл действий в сообщении.')}
  else{
   if(res.reply)cmsg('a',res.reply);
   const cmds=[],bad=[];res.commands.forEach((c,i)=>{try{cmds.push(Actions.normCmd(c))}catch(e){if(!e.user)throw e;bad.push(`Команда ${i+1}: ${e.message}`)}});
   if(bad.length)cmsg('err','Команды отклонены проверкой, данные не изменены:\n'+bad.slice(0,8).join('\n')+(bad.length>8?`\n…и ещё ${bad.length-8}`:''));
   else if(cmds.some(c=>c.type==='undo')){if(cmds.length>1)cmsg('err','«Отмена» не сочетается с другими действиями.');else{const l=Actions.undoLast();cmsg('a','Отменено: '+l)}}
   else await chatReplan(cmds)}
 }catch(e){cmsg('err',e.user?e.message:'Ошибка: '+e.message)}
 finally{chatBusy=false;chatCtl=null;chatProg='';save();render()}}
async function chatReplan(cmds){
 const plan=await Actions.planCmds(cmds,(n,t)=>{chatProg=`${n} из ${t}`;render()});
 const only=plan.errors.length&&!plan.changes.length&&!plan.conflicts.length&&!plan.info.length;
 if(only){cmsg('err',plan.errors.map(e=>e.msg).join('\n')+'\nДанные не изменены.');chatPlan=null;return}
 if(plan.readonly||(!plan.changes.length&&!plan.conflicts.length)){cmsg('a',plan.info.join('\n')||'Изменений нет.');chatPlan=null;return}
 if(!Actions.needsConfirm(plan)){const r=Actions.execPlan(plan);cmsg('a',r.lines.join('\n'),{act:r.id});chatPlan=null;return}
 if(plan.info.length)cmsg('a',plan.info.join('\n'));
 chatPlan={plan,cmds}}
function chatConfirm(){
 const cp=chatPlan;if(!cp||cp.plan.done||chatBusy)return;
 try{const r=Actions.execPlan(cp.plan);chatPlan=null;const n=r.lines.length;cmsg('a','Готово.\n'+r.lines.slice(0,10).join('\n')+(n>10?`\n…и ещё ${n-10}`:''),{act:r.id});chatForce=true}
 catch(e){cp.plan.done=false;cmsg('err',e.user?e.message:'Ошибка: '+e.message);if(e.user&&/изменились/.test(e.message))chatPlan=null}
 render()}
async function chatResolve(i,key,val){
 const cp=chatPlan;if(!cp||chatBusy)return;
 if(val==='cancel'){chatPlan=null;cmsg('s','Отменено, данные не изменены.');render();return}
 const cmds=cp.cmds.map(c=>({...c}));cmds[+i][key]=val;chatBusy=true;render();
 try{await chatReplan(cmds)}catch(e){cmsg('err',e.user?e.message:'Ошибка: '+e.message)}finally{chatBusy=false;chatProg='';render()}}
async function chatReapply(n){
 try{const cmd=Actions.normCmd(JSON.parse(JSON.stringify(n)));chatBusy=true;render();await chatReplan([cmd])}
 catch(e){toast(e.user?e.message:'Ошибка: '+e.message)}finally{chatBusy=false;render()}}

/* ---------- правка распознанной записи ---------- */
function chatEdit(){
 const cp=chatPlan;if(!cp||cp.plan.cmds.length!==1)return;const c=cp.plan.cmds[0];
 if(c.type==='add_record'){
  const tk=c.tasks||[],ph=c.photos||[];
  const opts=cur=>'<option value="">Без задачи</option>'+tk.map((t,i)=>`<option value="${i}" ${cur&&String(cur).toLowerCase()===t.text.toLowerCase()?'selected':''}>${esc(t.text)}</option>`).join('');
  dialog(`<div class="ed"><h2>Изменить запись</h2>${fld('Дата','date',c.date,'date','required')}<div class="two"><div>${fld('Начало','start',c.start||'','time')}</div><div>${fld('Окончание','end',c.end||'','time')}</div></div>${fld('Заработок, zł','earned',c.earned??'','number','min="0" step="0.01" inputmode="decimal"')}<label>Задачи (по одной в строке: «задача — детали»)</label><textarea name="tasks">${esc(tk.map(t=>t.text+(t.details?' — '+t.details:'')).join('\n'))}</textarea><label>Описание</label><textarea name="description">${esc(c.description||'')}</textarea>${fld('Адрес / этаж','place',c.place||'')}${fld('Примечания','extra',c.extra||'')}${ph.length?'<label>Фото и задачи</label>'+ph.map((p,i)=>`<div class="edph"><img data-ph="${p.id}" alt=""><select name="ph${i}">${opts(p.task)}</select></div>`).join(''):''}</div>`,f=>{
   const lines=String(f.tasks||'').split('\n').map(x=>x.trim()).filter(Boolean).map(x=>{const m=x.split(/\s+[—–-]\s+/),text=m[0].trim(),prev=tk.find(t=>t.text===text);return{text,...(m.length>1?{details:m.slice(1).join(' — ').trim()}:{}),...(prev&&prev.category?{category:prev.category}:{})}});
   const n={...c,date:f.date,start:f.start||undefined,end:f.end||undefined,earned:f.earned===''?undefined:Number(f.earned),tasks:lines.length?lines:undefined,description:String(f.description||'').trim()||undefined,place:String(f.place||'').trim()||undefined,extra:String(f.extra||'').trim()||undefined,onConflict:undefined};
   n.photos=ph.map((p,i)=>{const v=f['ph'+i];return v===''||v==null||!lines[+v]?{id:p.id}:{id:p.id,task:lines[+v].text}});
   chatReapply(n)});hydrateMedia()}
 else if(c.type==='attach_photos'){
  const tasks=(D.days[c.date]&&D.days[c.date].tasks)||[];
  if(!tasks.length){toast('У этого дня нет задач: фото будут сохранены как «Фото дня»');return}
  dialog(`<div class="ed"><h2>Привязать фото к задачам</h2>${c.photos.map((p,i)=>`<div class="edph"><img data-ph="${p.id}" alt=""><select name="ph${i}"><option value="">Без задачи</option>${tasks.map(t=>`<option value="${t.id}" ${p.task===t.id?'selected':''}>${esc(t.text)}</option>`).join('')}</select></div>`).join('')}</div>`,f=>{
   chatReapply({...c,photos:c.photos.map((p,i)=>f['ph'+i]?{id:p.id,task:f['ph'+i]}:{id:p.id})})});hydrateMedia()}}

/* ---------- управление чатами ---------- */
function chatNew(){const c={id:uid(),name:'Новый чат',at:Date.now(),named:false,msgs:[]};D.chats.unshift(c);D.chatId=c.id;chatPlan=null;chatAtt=[];chatPanel=null;chatStick=true;chatForce=true;save();render()}
function chatOpen(id){if(chatBusy){toast('Дождитесь ответа');return}if(!D.chats.some(c=>c.id===id))return;D.chatId=id;chatPlan=null;chatPanel=null;chatForce=true;chatStick=true;save();render()}
function chatDelete(id){
 const i=D.chats.findIndex(c=>c.id===id);if(i<0||chatBusy)return;D.chats.splice(i,1);
 if(!D.chats.length)D.chats.push({id:uid(),name:'Новый чат',at:Date.now(),named:false,msgs:[]});
 if(D.chatId===id){D.chatId=D.chats.slice().sort((a,b)=>b.at-a.at)[0].id;chatPlan=null}
 save();render();setTimeout(()=>gcBlobs(60000),300)}
function chatClear(id){const c=D.chats.find(c=>c.id===id);if(!c||chatBusy)return;c.msgs=[];c.name='Новый чат';c.named=false;if(id===D.chatId)chatPlan=null;save();render();setTimeout(()=>gcBlobs(60000),300)}

/* ---------- вложения ---------- */
async function chatPick(kind,files){
 attBusy=true;if(chatMounted)chatUpdate();
 try{
  if(kind==='aud'){for(const f of files){try{if(!/^audio\//.test(f.type)&&!/\.(m4a|mp3|wav|aac|ogg|webm)$/i.test(f.name||''))throw E('Это не аудиофайл');if(chatAtt.length>=12)throw E('Не больше 12 вложений за раз');chatAtt.push(await storeAudio(f,f.name||'Аудиофайл',0))}catch(e){toast(e.message)}}}
  else{const r=await addImageFiles(files.slice(0,Math.max(0,12-chatAtt.length)));chatAtt.push(...r.refs);if(r.errors.length)toast(r.errors[0]);else if(files.length>r.refs.length)toast('Не больше 12 вложений за раз')}
 }catch(e){toast(e.message||String(e))}
 finally{attBusy=false;render()}}
function chatSheet(){const d=$('dlg');d.innerHTML='<h2>Прикрепить</h2><div class="sheet"><button class="btn" data-c-pick="cam">📷 Сделать фото</button><button class="btn s" data-c-pick="gal">🖼 Фото из галереи</button><button class="btn s" data-c-pick="aud">🎵 Аудиофайл</button></div><div class="acts"><button class="btn s" data-pv-close>Закрыть</button></div>';d.showModal()}
async function chatAttRemove(id){chatAtt=chatAtt.filter(a=>a.id!==id);try{await BlobStore.del(id)}catch(e){}dropUrls(id);render()}

/* ---------- события ---------- */
document.addEventListener('click',e=>{
 const b=e.target.closest&&e.target.closest('[data-c-send],[data-c-chip],[data-c-undo],[data-c-panel],[data-c-clear],[data-c-conf],[data-c-cancel],[data-c-res],[data-c-all],[data-c-rest],[data-c-edit],[data-c-new],[data-c-open],[data-c-del],[data-c-attach],[data-c-pick],[data-c-mic],[data-c-vstop],[data-c-vcancel],[data-c-vattach],[data-c-attrm],[data-c-ctxoff],[data-c-down],[data-c-day],[data-c-stop]');if(!b)return;const s=b.dataset;
 if(s.cSend!==undefined)chatSend();
 else if(s.cChip!==undefined){if(s.cMode==='send')chatSend(s.cChip);else{chatDraft=s.cChip;const t=$('ci');if(t){t.value=chatDraft;t.focus()}}}
 else if(s.cUndo!==undefined){try{const l=Actions.undoLast();cmsg('a','Отменено: '+l)}catch(x){cmsg('err',x.message)}chatPlan=null;render()}
 else if(s.cPanel!==undefined){chatPanel=chatPanel===s.cPanel?null:s.cPanel;render()}
 else if(s.cClear!==undefined){const id=s.cClear||D.chatId;dialog('<h2>Очистить историю этого чата?</h2><div class="mu" style="font-size:13px">Сообщения будут удалены. Данные смен, журнал действий и корзина не затрагиваются.</div>',()=>chatClear(id))}
 else if(s.cDel!==undefined){const id=s.cDel;dialog('<h2>Удалить чат?</h2><div class="mu" style="font-size:13px">Чат и все его сообщения будут удалены. Данные смен не затрагиваются.</div>',()=>chatDelete(id))}
 else if(s.cNew!==undefined)chatNew();
 else if(s.cOpen!==undefined)chatOpen(s.cOpen);
 else if(s.cConf!==undefined)chatConfirm();
 else if(s.cEdit!==undefined)chatEdit();
 else if(s.cCancel!==undefined){chatPlan=null;cmsg('s','Отменено, данные не изменены.');render()}
 else if(s.cRes!==undefined){const [i,k,v]=s.cRes.split('|');chatResolve(i,k,v)}
 else if(s.cAll!==undefined){chatAll=true;render()}
 else if(s.cRest){try{Actions.restoreTrash(s.cRest);toast('Запись восстановлена')}catch(x){toast(x.message)}render()}
 else if(s.cAttach!==undefined)chatSheet();
 else if(s.cPick){$('dlg').close();pickTarget={mode:'chat'};pickFiles(s.cPick)}
 else if(s.cMic!==undefined){if(!chatBusy)voiceStart()}
 else if(s.cVstop!==undefined)voiceStop();
 else if(s.cVcancel!==undefined)voiceCancel();
 else if(s.cVattach!==undefined)(async()=>{try{const r=await voiceAttach();if(r)chatAtt.push(r)}catch(x){toast(x.message)}render()})();
 else if(s.cAttrm)chatAttRemove(s.cAttrm);
 else if(s.cCtxoff!==undefined){chatCtx.date=null;render()}
 else if(s.cDown!==undefined){chatStick=true;chatForce=true;const m=$('cm');if(m)m.scrollTop=m.scrollHeight;const d=$('cdown');if(d)d.hidden=true}
 else if(s.cStop!==undefined){if(chatCtl)chatCtl.abort()}
 else if(s.cDay!==undefined){chatCtx.date=sel;chatPanel=null;view='chat';render();scrollTo(0,0)}});
document.addEventListener('input',e=>{if(e.target.id==='ci'){chatDraft=e.target.value;e.target.style.height='auto';e.target.style.height=Math.min(110,e.target.scrollHeight)+'px';syncVV()}});
document.addEventListener('keydown',e=>{if(e.target.id==='ci'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();chatSend()}});
document.addEventListener('change',e=>{const t=e.target;
 if(t.dataset&&t.dataset.cProv!==undefined){D.set.aiProvider=t.value;D.set.aiChosen=true;save();render()}
 else if(t.dataset&&t.dataset.cTier!==undefined){D.set.aiTier=t.value;save();toast('Модель изменена')}
 else if(t.dataset&&t.dataset.cUrl!==undefined){D.set.aiProxy=t.value.trim();save();toast('Адрес сохранён')}});

/* подключение раздела к навигации */
ICO.chat='<path d="M4 5h16v11H9l-5 4z"/>';
if(!TABS.some(t=>t[0]==='chat'))TABS.splice(2,0,['chat','AI-чат']);
render();
