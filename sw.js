/* WorkLog service worker: офлайн-режим и безопасное обновление.
   При выпуске новой версии увеличьте номер VERSION (и APP_BUILD в js/app.js): старый кэш будет удалён автоматически.
   Данные пользователя (localStorage, IndexedDB) service worker не трогает. */
const VERSION='worklog-v6';
const ASSETS=['./','index.html','css/styles.css','js/app.js','js/commands.js','js/ai-provider.js','js/ai-claude.js','js/media.js','js/pdf-font.js','js/pdf.js','js/reports.js','js/chat.js','js/ai-selftest.js','manifest.json','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png','icons/apple-touch-icon.png','icons/favicon-32.png'];
/* при установке файлы берутся с сервера в обход HTTP-кэша хостинга, чтобы в новый кэш не попали устаревшие копии */
self.addEventListener('install',e=>{e.waitUntil(caches.open(VERSION).then(c=>Promise.all(ASSETS.map(u=>c.add(new Request(u,{cache:'reload'}))))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const r=e.request;
 if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
 e.respondWith(caches.match(r,{ignoreSearch:true}).then(hit=>{
  const net=fetch(r,{cache:'no-cache'}).then(res=>{if(res&&res.ok){const cp=res.clone();caches.open(VERSION).then(c=>c.put(r,cp))}return res}).catch(()=>hit);
  if(hit){e.waitUntil(net.catch(()=>{}));return hit}
  return net;
 }).then(res=>res||caches.match('index.html')));
});
