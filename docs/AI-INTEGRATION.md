# Подключение настоящего ИИ к WorkLog

Сейчас работает только **демо-режим**: локальный разбор нескольких шаблонных фраз (это не ИИ).
Приложение уже готово принять настоящую модель, но ключи API нельзя хранить в JavaScript на GitHub Pages:
их увидит любой посетитель. Поэтому нужен небольшой прокси-сервер, где лежит ключ.

## Как это устроено
```
Чат (js/chat.js) -> AI.get().interpret() -> ваш прокси -> OpenAI / Claude / Gemini
                         ^ ответ: {commands:[...], reply, clarify}
commands.js: проверка схемы -> предпросмотр -> подтверждение -> выполнение -> журнал / отмена
```
Модель **ничего не меняет сама**: она только возвращает команды. Все команды проходят проверку `normCmd`,
затем показываются в предпросмотре. Удаления, переносы, замены и пакеты из нескольких записей подтверждаются всегда.

## Контракт прокси (POST, HTTPS, JSON), версия 2
Запрос:
```
{version:2, system, text, history:[{role,content}], context, contextDate, schema, capabilities:{image,audio},
 attachments:[{id, kind:'image'|'audio', mime, name, duration?, data:<base64>}]}
```
Ответ: `{commands:[...], reply?:string, clarify?:string}`

- `system` — готовый системный промпт (`SYSTEM_PROMPT` в js/ai-provider.js), `schema` — схема команд (`SCHEMA` в js/commands.js).
- `context` — сегодняшняя дата, статус смены, последние 31 день. `contextDate` — день, из которого открыт чат (или null).
- `attachments` приходят, только если в чате включено «Прокси принимает фото и аудио». Фото уже сжаты (до 1600 px, JPEG).
  Аудио приходит как записано на телефоне (на iPhone обычно `audio/mp4`): прокси должен сам расшифровать речь
  (модель с аудиовходом или сервис распознавания речи) и вернуть команды в том же формате, что и для текста.
- Лимит вложений за запрос: 20 МБ.

## Что должен вернуть ИИ для рабочего дня
Команда `add_record` (все поля, кроме `date`, необязательны; отсутствующие НЕ выдумываются):
```json
{"type":"add_record","date":"2026-11-20","start":"09:00","end":"14:30","description":"Переезд",
 "tasks":[{"text":"Перевозка шкафа","details":"4-й этаж"},{"text":"Утилизация комода"}],
 "photos":[{"id":"<id вложения>","task":"Перевозка шкафа"}],
 "earned":300,"breaks":[{"start":"12:00","end":"12:30"}],"place":"ul. Prosta 5","extra":"…","orig":"<исходная реплика>"}
```
`photos[].task` — название задачи из `tasks`; `id` берётся из `attachments[].id`. Команда `attach_photos {date, photos:[{id,task?}]}` прикрепляет фото к уже существующему дню.
Любой ответ проходит проверку схемы, затем показывается на экране подтверждения («Подтвердить и сохранить / Изменить / Отмена»).
Неверная команда отклоняет весь пакет, данные не меняются.

## Пример прокси (Cloudflare Worker, Claude API) — не проверен с реальным ключом
```js
export default {
  async fetch(req, env) {
    const cors = {'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type'};
    if (req.method === 'OPTIONS') return new Response(null, {headers: cors});
    const b = await req.json();
    const messages = [...(b.history || []), {role: 'user', content: b.text + '\n\nКонтекст: ' + JSON.stringify(b.context)}];
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
      body: JSON.stringify({model: env.MODEL, max_tokens: 1500, system: b.system, messages})
    });
    const j = await r.json();
    const text = (j.content || []).map(c => c.text || '').join('');
    let out; try { out = JSON.parse(text.replace(/^```json|```$/g, '').trim()); } catch { out = {commands: [], clarify: 'Не удалось разобрать ответ модели'}; }
    return new Response(JSON.stringify(out), {headers: {...cors, 'Content-Type': 'application/json'}});
  }
};
```
Пример выше обрабатывает только текст. Для фото добавьте в `messages` блоки изображений (`{type:'image', source:{type:'base64', media_type:a.mime, data:a.data}}`), для аудио нужен отдельный этап распознавания речи. Для OpenAI или Gemini меняется только запрос внутри прокси; формат ответа для приложения остаётся тем же.

## Включение
Чат → «Журнал» → AI-провайдер → «Внешний ИИ через ваш прокси» → вставить HTTPS-адрес прокси.
Другой провайдер можно добавить без правок интерфейса: `AI.register({id, name, isReal, interpret(req)})`.

## Стоимость и приватность
Внешний ИИ платный и работает только с интернетом. В запрос уходят текст сообщения, сводка последних дней и (если включено) выбранные фото и аудио.

## Команды для времени в пути, работы и перерывов (v6)
```json
{"type":"add_segments","date":"2026-11-20","segments":[
  {"kind":"travel","start":"08:00","end":"08:40","note":"на объект"},
  {"kind":"work","start":"09:00","end":"12:00"},
  {"kind":"break","minutes":30}]}
```
`kind`: `travel` (в пути), `work` (работа), `break` (перерыв); у интервала либо `start`+`end`, либо `minutes` (для работы минуты без времени не принимаются).
`add_record` принимает то же поле `segments`. `delete_segments {date,kind:"travel|work|break|all"}` удаляет интервалы.
Действия «сейчас»: `travel_start` / `travel_end` («выезжаем», «приехали»).
Работа считается только по интервалам `work`; время смены вне названных интервалов приложение показывает как «не распределено».
