/* WorkLog — медиа: фото и аудио.
   Файлы лежат в IndexedDB (ArrayBuffer), в данных приложения (localStorage) хранятся только ссылки:
   день -> photos:[{id,task,w,h,size}], сообщение чата -> att:[{id,kind,...}].
   Поэтому localStorage не раздувается, а фото переживают перезапуск и обновление приложения. */
const MAXSIDE=1600,THUMBSIDE=320,MAXAUDIO=25*1024*1024,MAXPHOTO_IN=40*1024*1024,MAXREC_SEC=600;
const newMediaId=()=>'m'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const fitSize=(w,h,max)=>{const k=Math.min(1,max/Math.max(w,h));return[Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k))]};
const fmtDur=s=>Math.floor(s/60)+':'+p2(Math.floor(s%60));
const mediaErr=e=>/quota/i.test(String((e&&e.name)||'')+String((e&&e.message)||''))?'Недостаточно места на устройстве для сохранения файла. Удалите ненужные фото или чаты.':'Не удалось сохранить файл: '+((e&&e.message)||e);

const MemStore=(()=>{const m=new Map();return{kind:'memory',available:()=>true,async put(r){m.set(r.id,r)},async get(id){return m.get(id)||null},async del(id){m.delete(id)},async keys(){return[...m.keys()]}}})();
const IdbStore=(()=>{let dbp=null;
 const open=()=>dbp||(dbp=new Promise((res,rej)=>{if(typeof indexedDB==='undefined')return rej(new Error('IndexedDB недоступен'));
  const r=indexedDB.open('worklog-blobs',1);r.onupgradeneeded=()=>{r.result.createObjectStore('blobs',{keyPath:'id'})};
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);r.onblocked=()=>rej(new Error('база данных заблокирована другой вкладкой'))}).catch(e=>{dbp=null;throw e}));
 const run=async(mode,fn)=>{const db=await open();return new Promise((res,rej)=>{const t=db.transaction('blobs',mode);let out;const rq=fn(t.objectStore('blobs'));
  if(rq)rq.onsuccess=()=>{out=rq.result};t.oncomplete=()=>res(out);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('операция прервана'))})};
 return{kind:'indexeddb',available:()=>typeof indexedDB!=='undefined',put:r=>run('readwrite',s=>s.put(r)),get:async id=>(await run('readonly',s=>s.get(id)))||null,del:id=>run('readwrite',s=>s.delete(id)),keys:()=>run('readonly',s=>s.getAllKeys())}})();
let BlobStore=IdbStore;
const needStore=()=>{if(!BlobStore.available())throw E('Хранилище файлов недоступно в этом режиме браузера (например, в приватной вкладке). Фото и аудио сохранить нельзя.')};

/* ---------- Фото: сжатие и сохранение ---------- */
async function loadBitmap(file){
 if(typeof createImageBitmap==='function'){try{return await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){try{return await createImageBitmap(file)}catch(e2){}}}
 return new Promise((res,rej)=>{const u=URL.createObjectURL(file),im=new Image();im.onload=()=>{URL.revokeObjectURL(u);res(im)};im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('формат не поддерживается'))};im.src=u})}
const toJpeg=(src,w,h,q)=>new Promise((res,rej)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(src,0,0,w,h);c.toBlob(b=>b?res(b):rej(new Error('не удалось сжать')),'image/jpeg',q)});
async function compressImage(file){
 const bm=await loadBitmap(file),W=bm.width||bm.naturalWidth,Hh=bm.height||bm.naturalHeight;if(!W||!Hh)throw new Error('пустое изображение');
 const [w,h]=fitSize(W,Hh,MAXSIDE),[tw,th]=fitSize(W,Hh,THUMBSIDE);
 const full=await toJpeg(bm,w,h,.8),thumb=await toJpeg(bm,tw,th,.7);if(bm.close)bm.close();return{full,thumb,w,h}}
async function addImageFiles(files){
 needStore();const refs=[],errors=[];
 for(const f of files){
  try{
   if(f.size>MAXPHOTO_IN)throw new Error('файл больше 40 МБ');
   if(!/^image\//.test(f.type)&&!/\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name||''))throw new Error('это не изображение');
   const {full,thumb,w,h}=await compressImage(f),id=newMediaId();
   try{await BlobStore.put({id,kind:'image',mime:'image/jpeg',w,h,size:full.size,at:Date.now(),name:f.name||'photo.jpg',data:await full.arrayBuffer(),thumb:await thumb.arrayBuffer()})}catch(e){throw new Error(mediaErr(e))}
   refs.push({id,kind:'image',mime:'image/jpeg',name:f.name||'photo.jpg',size:full.size,w,h})}
  catch(e){errors.push(`${f.name||'файл'}: ${e.message||e}`)}}
 return{refs,errors}}
async function storeAudio(blob,name,dur){
 needStore();if(!blob||!blob.size)throw E('Запись пустая');if(blob.size>MAXAUDIO)throw E('Аудио больше 25 МБ: сократите запись');
 const id=newMediaId(),mime=blob.type||'audio/mp4';
 try{await BlobStore.put({id,kind:'audio',mime,at:Date.now(),name,size:blob.size,dur:dur||0,data:await blob.arrayBuffer()})}catch(e){throw E(mediaErr(e))}
 return{id,kind:'audio',mime,name,size:blob.size,dur:dur||0}}

/* ---------- Показ файлов ---------- */
const urlCache=new Map();
async function mediaUrl(id,thumb){const key=id+(thumb?':t':'');if(urlCache.has(key))return urlCache.get(key);
 let rec;try{rec=await BlobStore.get(id)}catch(e){return null}if(!rec)return null;
 const u=URL.createObjectURL(new Blob([thumb&&rec.thumb?rec.thumb:rec.data],{type:rec.mime}));urlCache.set(key,u);return u}
function dropUrls(id){for(const k of [id,id+':t']){if(urlCache.has(k)){try{URL.revokeObjectURL(urlCache.get(k))}catch(e){}urlCache.delete(k)}}}
function hydrateMedia(){
 if(typeof document.querySelectorAll!=='function')return;
 document.querySelectorAll('img[data-ph]:not([data-ok]),img[data-phfull]:not([data-ok]),audio[data-au]:not([data-ok])').forEach(el=>{
  el.setAttribute('data-ok','1');const full=el.hasAttribute('data-phfull'),id=el.getAttribute(full?'data-phfull':el.hasAttribute('data-au')?'data-au':'data-ph');
  mediaUrl(id,!full&&el.tagName==='IMG').then(u=>{if(u)el.src=u;else{el.classList.add('miss');if(el.tagName==='IMG')el.alt='файл недоступен'}})})}
const phGrid=(d,tid)=>{const ps=((d&&d.photos)||[]).filter(p=>(p.task||null)===(tid||null));
 return ps.length?`<div class="pg">${ps.map(p=>`<button class="ph" data-ph-open="${p.id}" aria-label="Открыть фото"><img data-ph="${p.id}" alt=""></button>`).join('')}</div>`:''};

/* ---------- Фото в рабочем дне ---------- */
let pickTarget={mode:'day',k:null,task:null};
function askPhotoSource(k,task){pickTarget={mode:'day',k,task:task||null};
 const d=$('dlg');d.innerHTML='<h2>Добавить фото</h2><div class="sheet"><button class="btn" data-ph-src="cam">📷 Сделать снимок</button><button class="btn s" data-ph-src="gal">🖼 Выбрать из галереи</button></div><div class="acts"><button class="btn s" data-pv-close>Отмена</button></div>';d.showModal()}
async function addDayPhotos(k,files,taskId){
 toast('Обработка фото…');let res;
 try{res=await addImageFiles(files)}catch(e){toast(e.message);return}
 if(res.refs.length){
  const d=getDay(k,1);const had=JSON.stringify(d);d.photos=d.photos||[];
  res.refs.forEach(r=>d.photos.push({id:r.id,task:taskId||null,at:Date.now(),w:r.w,h:r.h,size:r.size,mime:r.mime}));
  log(d,'Добавлено фото: '+res.refs.length);
  if(!save(true)){D.days[k]=JSON.parse(had);for(const r of res.refs){try{await BlobStore.del(r.id)}catch(e){}}toast('Не удалось сохранить: нет места в хранилище. Фото не добавлены.');render();return}}
 render();
 toast(res.errors.length?`Добавлено: ${res.refs.length}. Ошибка: ${res.errors[0]}`:`Фото добавлено: ${res.refs.length}`)}
/* ---------- Галерея: свайп влево/вправо по всем фото дня (или сообщения), счётчик «3 / 7» ---------- */
const GAL={ids:[],i:0,k:null,raf:0,pending:null};
function galOrder(d){const ps=(d&&d.photos)||[],tk=d.tasks||[];
 return [...tk.flatMap(t=>ps.filter(p=>p.task===t.id)),...ps.filter(p=>!p.task||!tk.some(t=>t.id===p.task))].map(p=>p.id)}
function galFoot(){
 const k=GAL.k,d=k&&D.days[k];if(!d)return'';const id=GAL.ids[GAL.i],p=(d.photos||[]).find(x=>x.id===id);if(!p)return'';
 return`<select data-pv-task="${id}" aria-label="Задача для этого фото"><option value="">Без задачи (фото дня)</option>${(d.tasks||[]).map(t=>`<option value="${t.id}" ${p.task===t.id?'selected':''}>${esc(t.text)}</option>`).join('')}</select><button class="btn s" data-pv-del="${id}">Удалить</button>`}
function galUpdate(){
 const n=GAL.ids.length,c=$('gcount');if(c)c.textContent=`${GAL.i+1} / ${n}`;
 const f=$('gfoot');if(f)f.innerHTML=galFoot();
 const pv=document.querySelector&&document.querySelector('.gp'),nx=document.querySelector&&document.querySelector('.gnx');if(pv)pv.hidden=GAL.i<=0;if(nx)nx.hidden=GAL.i>=n-1;
 [GAL.i-1,GAL.i,GAL.i+1].forEach(j=>{if(j<0||j>=n||!document.querySelector)return;const im=document.querySelector(`.gslide[data-gi="${j}"] img`);
  if(im&&!im.getAttribute('data-ok')){im.setAttribute('data-ok','1');mediaUrl(GAL.ids[j],false).then(u=>{if(u)im.src=u;else{im.classList.add('miss');im.alt='файл недоступен'}})}})}
function openGallery(ids,start,opts){
 if(!ids||!ids.length)return;GAL.ids=ids;GAL.i=Math.max(0,Math.min(start||0,ids.length-1));GAL.k=(opts&&opts.k)||null;
 const dl=$('dlg');dl.className='gal';
 dl.innerHTML=`<div class="gh"><b id="gcount"></b><button class="gx" data-gal-close aria-label="Закрыть">✕</button></div><div class="gs" id="gslider">${ids.map((id,n)=>`<div class="gslide" data-gi="${n}"><img class="pvi" alt=""></div>`).join('')}</div><button class="gn gp" data-gal-prev aria-label="Предыдущее фото">‹</button><button class="gn gnx" data-gal-next aria-label="Следующее фото">›</button><div class="gf" id="gfoot"></div>`;
 dl.showModal();const sl=$('gslider');
 requestAnimationFrame(()=>{if(sl&&sl.clientWidth)sl.scrollLeft=GAL.i*sl.clientWidth;galUpdate()});galUpdate()}
function galGo(n){const sl=$('gslider');if(!sl||n<0||n>=GAL.ids.length)return;sl.scrollTo({left:n*sl.clientWidth,behavior:'smooth'})}
function openPhoto(id){const k=sel,d=D.days[k];if(!d)return;const o=galOrder(d);openGallery(o,Math.max(0,o.indexOf(id)),{k})}
function openMedia(id,set){const ids=set&&set.length?set:[id];openGallery(ids,Math.max(0,ids.indexOf(id)),{k:null})}
function galAskDelete(){const id=GAL.ids[GAL.i];GAL.pending={k:GAL.k,id,ids:GAL.ids.slice(),idx:GAL.i};
 const dl=$('dlg');dl.className='';dl.innerHTML='<h2>Удалить фото?</h2><div class="mu" style="font-size:13px">Снимок будет удалён с устройства безвозвратно.</div><div class="acts"><button class="btn s" data-gal-back>Отмена</button><button class="btn" data-gal-delok>Удалить</button></div>'}
async function galDeleteOk(){const p=GAL.pending;if(!p)return;GAL.pending=null;$('dlg').close();await deletePhoto(p.k,p.id);
 const d=D.days[p.k],o=galOrder(d);if(o.length)openGallery(o,Math.min(p.idx,o.length-1),{k:p.k})}
function relinkPhoto(id,task){const d=D.days[sel],p=d&&(d.photos||[]).find(x=>x.id===id);if(!p)return;p.task=task||null;log(d,'Фото привязано к другой задаче');save();render();toast('Привязка изменена')}
async function purgeBlob(id){
 try{await BlobStore.del(id)}catch(e){}dropUrls(id);
 D.chats.forEach(c=>c.msgs.forEach(m=>(m.att||[]).forEach(a=>{if(a.id===id)a.gone=true})));
 if(typeof chatAtt!=='undefined')chatAtt=chatAtt.filter(a=>a.id!==id)}
async function deletePhoto(k,id){
 const d=D.days[k];if(!d)return;d.photos=(d.photos||[]).filter(p=>p.id!==id);log(d,'Фото удалено');
 await purgeBlob(id);save();render();toast('Фото удалено')}
function relinkPhoto(id,task){const d=D.days[sel],p=d&&(d.photos||[]).find(x=>x.id===id);if(!p)return;p.task=task||null;log(d,'Фото привязано к другой задаче');save();render();toast('Привязка изменена')}

/* ---------- Сборка мусора и хранилище ---------- */
async function gcBlobs(grace){
 if(!BlobStore.available())return 0;let n=0;
 try{const keys=await BlobStore.keys();const all=JSON.stringify(D)+JSON.stringify(typeof chatAtt!=='undefined'?chatAtt:[]);
  for(const id of keys){if(all.includes(id))continue;const r=await BlobStore.get(id);if(r&&Date.now()-r.at>(grace==null?864e5:grace)){await BlobStore.del(id);dropUrls(id);n++}}}catch(e){}
 return n}
async function updateStorageInfo(){
 const el=$('stinfo');if(!el)return;let photos=0,bytes=0;
 Object.values(D.days).forEach(d=>(d.photos||[]).forEach(p=>{photos++;bytes+=p.size||0}));
 let line=`Фото в записях: ${photos}, около ${(bytes/1048576).toFixed(1)} МБ.`;
 try{if(navigator.storage&&navigator.storage.estimate){const e=await navigator.storage.estimate();line+=` Занято на устройстве: ${((e.usage||0)/1048576).toFixed(1)} из ${Math.round((e.quota||0)/1048576)} МБ.`}}catch(x){}
 if(!BlobStore.available())line+=' Хранилище файлов недоступно.';el.textContent=line}
const _moreBase=V.more;
V.more=function(){return _moreBase().replace('<div class="card"><h2>Резервная копия</h2>','<div class="card"><h2>Фото и хранилище</h2><div id="stinfo" class="mu" style="font-size:13px">Считаю…</div><div class="mu" style="font-size:12px;margin-top:6px">Фото хранятся на этом устройстве (IndexedDB) и сжимаются до 1600 px. Резервная копия JSON и CSV содержат только связи фото с задачами, но не сами снимки.</div></div><div class="card"><h2>Резервная копия</h2>')};

/* ---------- Запись звука ---------- */
const Voice={state:'idle',t0:0,dur:0,blob:null,url:null,mr:null,stream:null,chunks:[],timer:null};
const voiceNotify=()=>{if(typeof voiceChanged==='function')voiceChanged()};
const stopTracks=()=>{if(Voice.stream){Voice.stream.getTracks().forEach(t=>t.stop());Voice.stream=null}};
function voiceReset(){clearInterval(Voice.timer);stopTracks();if(Voice.url){try{URL.revokeObjectURL(Voice.url)}catch(e){}}Object.assign(Voice,{state:'idle',blob:null,url:null,mr:null,chunks:[],dur:0});voiceNotify()}
async function voiceStart(){
 if(Voice.state!=='idle')return;
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||typeof MediaRecorder==='undefined'){toast('Запись звука не поддерживается в этом браузере. Прикрепите готовый аудиофайл.');return}
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});Voice.stream=stream;
  const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg'].find(t=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(t));
  const mr=new MediaRecorder(stream,mime?{mimeType:mime}:{});Voice.mr=mr;Voice.chunks=[];
  mr.ondataavailable=e=>{if(e.data&&e.data.size)Voice.chunks.push(e.data)};
  mr.onstop=()=>{clearInterval(Voice.timer);stopTracks();
   if(Voice.state==='discard'){Voice.state='idle';voiceNotify();return}
   const blob=new Blob(Voice.chunks,{type:mr.mimeType||mime||'audio/mp4'});
   if(!blob.size){Voice.state='idle';toast('Запись получилась пустой');voiceNotify();return}
   Voice.blob=blob;Voice.url=URL.createObjectURL(blob);Voice.state='review';voiceNotify()};
  mr.start(1000);Voice.t0=Date.now();Voice.dur=0;Voice.state='rec';
  Voice.timer=setInterval(()=>{Voice.dur=(Date.now()-Voice.t0)/1000;if(Voice.dur>=MAXREC_SEC){voiceStop();toast('Достигнут предел записи: 10 минут')}voiceNotify()},500);voiceNotify()}
 catch(e){stopTracks();Voice.state='idle';toast(e&&e.name==='NotAllowedError'?'Нет доступа к микрофону. Разрешите его в настройках браузера.':e&&e.name==='NotFoundError'?'Микрофон не найден':'Не удалось начать запись: '+((e&&e.message)||e));voiceNotify()}}
function voiceStop(){if(Voice.state==='rec'&&Voice.mr&&Voice.mr.state!=='inactive'){Voice.dur=(Date.now()-Voice.t0)/1000;Voice.mr.stop()}}
function voiceCancel(){if(Voice.state==='rec'){Voice.state='discard';try{Voice.mr.stop()}catch(e){}clearInterval(Voice.timer);stopTracks();Voice.state='idle';voiceNotify()}else voiceReset()}
async function voiceAttach(){
 if(Voice.state!=='review'||!Voice.blob)return null;
 const ref=await storeAudio(Voice.blob,'Голосовое сообщение '+T(Date.now()),Math.round(Voice.dur));voiceReset();return ref}

/* ---------- Выбор файлов (камера, галерея, аудио) ---------- */
function ensureInputs(){
 if(typeof document.createElement!=='function'||typeof document.body.appendChild!=='function')return;
 [['mi-cam','image/*',false,true],['mi-gal','image/*',true,false],['mi-aud','audio/*,.m4a,.mp3,.wav,.aac,.ogg',true,false]].forEach(([id,acc,multi,cap])=>{
  const i=document.createElement('input');i.type='file';i.id=id;i.accept=acc;i.multiple=multi;if(cap)i.setAttribute('capture','environment');i.hidden=true;document.body.appendChild(i)})}
async function handlePicked(kind,files){
 if(pickTarget.mode==='chat'){if(typeof chatPick==='function')await chatPick(kind,files);return}
 if(pickTarget.mode==='selftest'){if(typeof stPick==='function')await stPick(files);return}
 if(kind==='aud')return;await addDayPhotos(pickTarget.k,files,pickTarget.task)}
function pickFiles(kind){const i=$('mi-'+kind);if(i&&i.click)i.click()}
document.addEventListener('change',e=>{const t=e.target;if(!t)return;
 if(/^mi-(cam|gal|aud)$/.test(t.id||'')){const files=[...(t.files||[])];t.value='';if(files.length)handlePicked(t.id.slice(3),files)}
 else if(t.dataset&&t.dataset.pvTask!==undefined){relinkPhoto(t.dataset.pvTask,t.value);galUpdate()}});
document.addEventListener('click',e=>{
 const b=e.target.closest&&e.target.closest('[data-ph-add],[data-ph-open],[data-ph-src],[data-pv-del],[data-pv-close],[data-media-open],[data-gal-close],[data-gal-prev],[data-gal-next],[data-gal-back],[data-gal-delok]');if(!b)return;const s=b.dataset;
 if(s.phAdd!==undefined)askPhotoSource(sel,s.phAdd);
 else if(s.phOpen)openPhoto(s.phOpen);
 else if(s.mediaOpen)openMedia(s.mediaOpen,s.mediaSet?s.mediaSet.split(','):null);
 else if(s.phSrc){$('dlg').close();pickFiles(s.phSrc)}
 else if(s.pvClose!==undefined||s.galClose!==undefined)$('dlg').close();
 else if(s.pvDel)galAskDelete();
 else if(s.galPrev!==undefined)galGo(GAL.i-1);
 else if(s.galNext!==undefined)galGo(GAL.i+1);
 else if(s.galBack!==undefined){const p=GAL.pending;GAL.pending=null;if(p)openGallery(p.ids,p.idx,{k:p.k});else $('dlg').close()}
 else if(s.galDelok!==undefined)galDeleteOk()});
/* Свайп: Pointer Events (палец или мышь тянут ленту, при отпускании — переход к соседнему фото). Порог: 18% ширины или быстрый взмах. */
const SWP={on:false,id:null,x0:0,y0:0,s0:0,t0:0,dx:0,i0:0,lock:null};
const swStart=e=>{const sl=$('gslider');if(!sl||!e.target.closest||!e.target.closest('#gslider')||(e.pointerType==='mouse'&&e.button!==0))return;
 Object.assign(SWP,{on:true,id:e.pointerId,x0:e.clientX,y0:e.clientY,s0:sl.scrollLeft,t0:Date.now(),dx:0,i0:GAL.i,lock:null})};
const swMove=e=>{if(!SWP.on||e.pointerId!==SWP.id)return;const sl=$('gslider');if(!sl)return;const dx=e.clientX-SWP.x0,dy=e.clientY-SWP.y0;
 if(SWP.lock===null&&(Math.abs(dx)>8||Math.abs(dy)>8))SWP.lock=Math.abs(dx)>Math.abs(dy)?'x':'y';
 if(SWP.lock!=='x')return;SWP.dx=dx;sl.scrollLeft=SWP.s0-dx};
const swEnd=e=>{if(!SWP.on||(e&&e.pointerId!==SWP.id))return;SWP.on=false;if(SWP.lock!=='x')return;const sl=$('gslider');if(!sl)return;
 const w=sl.clientWidth||1,v=SWP.dx/Math.max(1,Date.now()-SWP.t0);let n=SWP.i0;
 if(SWP.dx<-w*0.18||v<-0.45)n=SWP.i0+1;else if(SWP.dx>w*0.18||v>0.45)n=SWP.i0-1;
 n=Math.max(0,Math.min(GAL.ids.length-1,n));sl.scrollTo({left:n*w,behavior:'smooth'})};
document.addEventListener('pointerdown',swStart);document.addEventListener('pointermove',swMove);
document.addEventListener('pointerup',swEnd);document.addEventListener('pointercancel',swEnd);
document.addEventListener('scroll',e=>{const sl=e.target;if(!sl||sl.id!=='gslider')return;cancelAnimationFrame(GAL.raf);GAL.raf=requestAnimationFrame(()=>{const n=sl.clientWidth?Math.round(sl.scrollLeft/sl.clientWidth):GAL.i;if(n!==GAL.i&&n>=0&&n<GAL.ids.length){GAL.i=n;galUpdate()}})},true);
document.addEventListener('keydown',e=>{const dl=$('dlg');if(!dl||!dl.open||dl.className!=='gal')return;if(e.key==='ArrowLeft')galGo(GAL.i-1);else if(e.key==='ArrowRight')galGo(GAL.i+1)});
if(typeof window!=='undefined')window.addEventListener('resize',()=>{const dl=$('dlg'),sl=$('gslider');if(dl&&dl.open&&dl.className==='gal'&&sl&&sl.clientWidth)sl.scrollLeft=GAL.i*sl.clientWidth});
{const dl=$('dlg');if(dl&&dl.addEventListener)dl.addEventListener('close',()=>{dl.className='';GAL.pending=null})}
const _mediaBase=render;
render=function(){_mediaBase();hydrateMedia();if(view==='more')updateStorageInfo()};
ensureInputs();setTimeout(gcBlobs,4000);
