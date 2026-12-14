/* WorkLog — провайдер «Claude внутри Artifact».
   Использует встроенную возможность claude.ai (capability `sample`): запросы идут от имени и за счёт аккаунта Claude того,
   кто открыл страницу. API-ключ НЕ нужен и нигде не хранится. Работает только когда приложение открыто как Artifact
   внутри Claude; на отдельном хостинге провайдер сообщает «недоступен», а для ИИ используется прокси (docs/AI-INTEGRATION.md).
   Claude получает текст и фото. Аудио Claude не принимает: речь нужно превратить в текст (диктовка на клавиатуре iPhone). */
const ClaudeSample={sample:null,limits:null,state:'loading'};
const CLAUDE_RULES=`Ты — языковой модуль приложения учёта рабочего времени грузчика (Польша, часовой пояс Europe/Warsaw, валюта PLN). Пользователь говорит по-русски и по-польски, иногда смешивает языки; речь может быть разговорной, с паузами и неточным порядком.
Сам ты ничего не меняешь. Ты возвращаешь ТОЛЬКО один JSON-объект без Markdown и без пояснений: {"commands":[...],"reply":"...","clarify":"..."}. Приложение проверит команды, покажет пользователю подтверждение и только потом сохранит.

КОМАНДЫ (даты YYYY-MM-DD, время HH:MM, 24 часа; поля, о которых в речи ничего не сказано, просто НЕ пиши):
- add_record — новая запись за день: {date,start,end,breaks:[{start,end}|{minutes}],segments:[как в add_segments],earned (число, PLN),description,tasks:[{text,details,category}],place,extra,orig,photos:[{id,task}]}
- add_tasks {date,tasks:[{text,details,category}]} — добавить задачи в существующую запись
- edit_task {date,task:"название существующей задачи",text?,details?,category?}; delete_task {date,task}
- set_field {date,field:"earned|start|end|description|place|extra",value,mode:"replace|append"} — изменить ОДНО поле существующей записи
- add_segments {date,segments:[{kind:"travel"|"work"|"break",start,end,note?} или {kind:"break"|"travel",minutes}]} — время в пути, работа и перерывы за названные часы или минуты; delete_segments {date,kind:"travel|work|break|all"}
- add_break {date,start,end} или {date,minutes}; delete_breaks {date}
- move_day {from,to,mode?:"replace|merge"} — перенос записи на другую дату; delete_day {date}
- attach_photos {date,photos:[{id,task}]} — прикрепить фото к существующему дню
- start_shift / end_shift / travel_start / travel_end / break_start / break_end {time?} — действие «прямо сейчас» (без time = текущее время): «начал работу», «закончил работу», «выезжаем/поехали», «приехали», «начал перерыв», «перерыв закончен»
- query_summary {from,to,label} — вопросы «сколько заработал / отработал» (суммы считает приложение, не ты)
- undo {}

ПРАВИЛА
1. Даты. Сегодня = context.today. «вчера/wczoraj», «позавчера/przedwczoraj», «в понедельник/w poniedziałek» (последний такой день не позже сегодня), «18 ноября/18 listopada», «18.11». Если пользователь открыл чат из дня (context.selected) и в речи нет другой даты, используй context.selected. Если дату определить нельзя, верни commands=[] и вопрос в clarify.
2. Время. Понимай числительные словами: «в девять», «o ósmej», «половина третьего» и «wpół do trzeciej» = 14:30 (для конца смены) / 02:30, «без пятнадцати три» = 14:45, «в три» после «начали в девять утра» = 15:00. Смена не идёт через полночь: конец должен быть позже начала, поэтому при 12-часовой речи прибавляй 12 часов. Если время неоднозначно, спроси (clarify). Если конец не назван, поле end НЕ пиши.
3. Ничего не выдумывай: отсутствующие поля не заполняй, суммы, этажи и предметы не додумывай.
4. Задачи. Одна задача на один предмет или действие: «Перевозка шкафа», «Утилизация старого дивана». Этаж и детали клади в details («с 3-го этажа»). Названия оставляй на языке пользователя (польские слова не переводи). category выбирай из context.categories (если не подходит, не пиши).
5. Заработок: число в PLN («250 злотых», «250 zł», «dwieście pięćdziesiąt złotych»). Если названа другая валюта, не пиши earned и объясни в clarify.
6. description — краткое описание работ словами пользователя; orig — исходная реплика дословно (так сохраняются польские и русские детали).
7. Несколько дней в одном сообщении = несколько команд add_record. Правки, переносы и удаления тоже возвращай командами: приложение само запросит подтверждение. «Эту запись/этот день» = context.selected.
8. Правка одного поля = ровно set_field с этим полем, остальное не трогай. Задачи существующих дней смотри в context.recentDays[].tasks: в edit_task/delete_task указывай название оттуда.
9. Фото. К сообщению могут быть приложены фото; они подписаны photo1, photo2… в порядке показа. В photos[].id пиши эту метку. Определи, что на каждом фото, и привяжи фото к подходящей задаче: в photos[].task пиши точное название задачи (из tasks новой записи или из context.recentDays[].tasks существующего дня). Если не уверен, task не пиши. В reply напиши по строке на каждое фото: «Фото 1: что на нём → к какой задаче отнёс (или почему не отнёс)». Не описывай то, чего не видно.
10. Ты НЕ получаешь аудио. Если сообщение — расшифровка диктовки, обрабатывай как обычный текст, даже если слова неточные.
11. Время в пути, работа и перерывы. «Ехал на объект с 8:00 до 8:40» = add_segments, kind travel 08:00–08:40 (note «на объект»). «Работал с 9 до 12» = kind work 09:00–12:00. «Перерыв с 12 до 12:30» = kind break 12:00–12:30. «Перерыв 30 минут» / «перерыв полчаса» = kind break, minutes 30 (за этот день запись должна уже существовать; если её нет и время неизвестно, спроси). Несколько интервалов одного дня = один add_segments. Если называют весь день с суммой или задачами, возвращай один add_record с полем segments; start и end смены в таком случае пиши только если они названы, иначе приложение возьмёт границы по интервалам. Интервалы одного дня не должны пересекаться. Работа считается ТОЛЬКО по названным интервалам работы, время вне них приложение покажет как «не распределено»: ничего не придумывай и не заполняй промежутки сам. Чтобы изменить интервал, верни delete_segments нужного kind и в том же ответе add_segments с новым временем; «убери время в пути» = delete_segments travel.
12. Если сообщение не про учёт работы или непонятно, верни commands=[] и короткий вопрос в clarify. reply — 1–2 предложения по-русски о том, как ты понял сообщение.

ПРИМЕРЫ (даты условные, считай от context.today; пример 1: сегодня 2026-03-12)
Сообщение: «Сегодня начали в девять утра, закончили в три. Перевозили шкаф с третьего этажа, кровать со второго, старый диван отправили на утилизацию. Заработали 250 злотых»
Ответ: {"commands":[{"type":"add_record","date":"2026-03-12","start":"09:00","end":"15:00","earned":250,"description":"Перевозка шкафа и кровати, утилизация старого дивана","tasks":[{"text":"Перевозка шкафа","details":"с 3-го этажа"},{"text":"Перевозка кровати","details":"со 2-го этажа"},{"text":"Утилизация старого дивана"}],"orig":"Сегодня начали в девять утра, закончили в три. Перевозили шкаф с третьего этажа, кровать со второго, старый диван отправили на утилизацию. Заработали 250 злотых"}],"reply":"Запись за сегодня: 09:00–15:00, 250 zł, три задачи."}
Сообщение: «Wczoraj od ósmej do wpół do trzeciej. Znosiliśmy szafę z drugiego piętra i wywóz starej kanapy. Dostaliśmy 200 zł»
Ответ: {"commands":[{"type":"add_record","date":"2026-03-11","start":"08:00","end":"14:30","earned":200,"tasks":[{"text":"Znoszenie szafy","details":"2 piętro"},{"text":"Wywóz starej kanapy"}],"orig":"Wczoraj od ósmej do wpół do trzeciej. Znosiliśmy szafę z drugiego piętra i wywóz starej kanapy. Dostaliśmy 200 zł"}],"reply":"Запись за вчера: 08:00–14:30, 200 zł, две задачи."}
Сообщение: «Поменяй заработок за вчера на 250 и добавь вынос холодильника»
Ответ: {"commands":[{"type":"set_field","date":"2026-03-11","field":"earned","value":250},{"type":"add_tasks","date":"2026-03-11","tasks":[{"text":"Вынос холодильника"}]}],"reply":"Меняю заработок за вчера на 250 zł и добавляю задачу."}
Сообщение: «Эта смена должна быть на 10 марта, а не на 11»
Ответ: {"commands":[{"type":"move_day","from":"2026-03-11","to":"2026-03-10"}],"reply":"Переношу запись с 11 на 10 марта."}
Сообщение: «Вчера ехал на объект с 8 до 8:40, работал с 9 до 12, перерыв полчаса»
Ответ: {"commands":[{"type":"add_segments","date":"2026-03-11","segments":[{"kind":"travel","start":"08:00","end":"08:40","note":"на объект"},{"kind":"work","start":"09:00","end":"12:00"},{"kind":"break","minutes":30}],"orig":"Вчера ехал на объект с 8 до 8:40, работал с 9 до 12, перерыв полчаса"}],"reply":"Вчера: дорога 08:00–08:40, работа 09:00–12:00, перерыв 30 минут."}
Сообщение: «Сегодня работал с 13 до 16:30»
Ответ: {"commands":[{"type":"add_segments","date":"2026-03-12","segments":[{"kind":"work","start":"13:00","end":"16:30"}]}],"reply":"Работа сегодня 13:00–16:30."}
Сообщение с двумя фото в открытом дне context.selected=2026-03-11, у дня задачи ["Перевозка шкафа","Утилизация дивана"]: «вот фото»
Ответ: {"commands":[{"type":"attach_photos","date":"2026-03-11","photos":[{"id":"photo1","task":"Перевозка шкафа"},{"id":"photo2"}]}],"reply":"Фото 1: платяной шкаф → к задаче «Перевозка шкафа». Фото 2: не уверен, что на нём (размыто), без задачи."}`;

function claudeErr(e){
 const c=e&&e.code;
 return({not_granted:'Доступ к Claude не разрешён. Разрешите его в окне запроса и отправьте сообщение снова.',
  rate_limited:'Слишком много запросов или исчерпан лимит вашего аккаунта Claude. Подождите и повторите.',
  cancelled:'Запрос остановлен.',
  images_unavailable:'В этом окне Claude не принимает фото. Фото можно прикрепить к дню вручную.',
  image_rejected:'Claude не смог прочитать одно из фото (формат, размер или повреждение). Уберите его и повторите.',
  invalid_json:'Claude ответил не в формате JSON. Повторите или упростите сообщение.',
  empty_completion:'Claude не дал ответа. Повторите сообщение.',
  session_expired:'Нужно заново войти в Claude.',
  sampling_disabled:'Использование Claude отключено для этого аккаунта или организации.'}[c])||('Ошибка Claude'+(c?' ('+c+')':'')+'. Данные не изменены, попробуйте ещё раз.')}

const ClaudeProvider={id:'claude',name:'Claude (встроенный, без API-ключа)',isReal:true,
 get available(){return !!ClaudeSample.sample},
 get supports(){return{image:!!(ClaudeSample.limits&&ClaudeSample.limits.images),audio:false}},
 audioNote:'Claude не принимает аудио, поэтому голосовое сохранено в чате, но не распознано. Для речи используйте диктовку на клавиатуре iPhone (значок микрофона на клавиатуре): текст появится в поле, отправьте его. Русский и польский поддерживаются диктовкой iOS, если язык добавлен в клавиатуры.',
 async interpret(req){
  const sm=ClaudeSample.sample;
  if(!sm)throw E('Встроенный Claude недоступен: он работает только когда приложение открыто как Artifact внутри Claude. На отдельном хостинге подключите ИИ через прокси (docs/AI-INTEGRATION.md).');
  const imgs=(req.attachments||[]).filter(a=>a.kind==='image'),max=(ClaudeSample.limits&&ClaudeSample.limits.images&&ClaudeSample.limits.images.maxCount)||imgs.length;
  if(imgs.length>max)throw E(`Claude принимает не больше ${max} фото за раз`);
  const labels=imgs.map((a,i)=>({label:'photo'+(i+1),id:a.id}));
  let blobs=[];try{blobs=await Promise.all(imgs.map(a=>a.blob()))}catch(e){throw E('Не удалось прочитать фото: '+((e&&e.message)||e))}
  const ctx=req.context||{};
  const turns=[{role:'user',content:CLAUDE_RULES+'\n\nТЕКУЩЕЕ СОСТОЯНИЕ (JSON):\n'+JSON.stringify(ctx)},
   ...(req.history||[]).map(h=>({role:h.role,content:String(h.content).slice(0,1500)})),
   {role:'user',content:'СООБЩЕНИЕ ПОЛЬЗОВАТЕЛЯ: '+(req.text||'(без текста)')+(labels.length?`\nПриложены фото (в порядке показа): ${labels.map(l=>l.label).join(', ')}.`:'')}];
  const opts={cache:false,signal:req.signal,modelTier:(typeof D!=='undefined'&&D.set.aiTier)||'default'};if(blobs.length)opts.images=blobs;
  let res;try{res=await sm.json(turns,opts)}catch(e){throw E(claudeErr(e))}
  const out=Array.isArray(res)?{commands:res}:(res&&typeof res==='object'?res:{});
  const map=Object.fromEntries(labels.map(l=>[l.label,l.id]));
  const cmds=Array.isArray(out.commands)?out.commands.filter(c=>c&&typeof c==='object'):[];
  cmds.forEach(c=>{if(Array.isArray(c.photos))c.photos.forEach(p=>{if(p&&map[p.id])p.id=map[p.id]})});
  return{commands:cmds,reply:typeof out.reply==='string'?out.reply:undefined,clarify:typeof out.clarify==='string'?out.clarify:undefined}}};
AI.register(ClaudeProvider);

(async()=>{
 try{if(typeof window!=='undefined'&&window.claude&&window.claude.use){const s=await window.claude.use('sample');if(s){ClaudeSample.sample=s;try{ClaudeSample.limits=await s.limits()}catch(e){ClaudeSample.limits=null}}}}catch(e){}
 ClaudeSample.state=ClaudeSample.sample?'ready':'none';
 /* по умолчанию включаем Claude, пока пользователь сам не выбрал другого провайдера */
 if(ClaudeSample.sample&&!D.set.aiChosen&&D.set.aiProvider!=='claude'){D.set.aiProvider='claude';save(true)}
 if(typeof view!=='undefined'&&view==='chat')render()})();
