// Only a generic prompt is visible outside the authenticated app.
self.addEventListener('push',event=>{
  const data=event.data?.json()?.data;
  // attendance reminder: session name and hours only, never a player's name
  if(data?.kind==='attendance'){
    const text=(v,n)=>String(v||'').slice(0,n);
    event.waitUntil(self.registration.showNotification(text(data.title,80)||'תזכורת נוכחות',{
      body:text(data.body,400),lang:'he',dir:'rtl',icon:'./icon-192.png',badge:'./icon-192.png',
      tag:text(data.tag,60)||'attendance',renotify:true,data:{sid:/^[\d-]{10}_[0-5]_[a-z]{2}$/.test(data.sid||'')?data.sid:'',kind:'attendance'}
    }));return;
  }
  if(!data?.noticeId||!['message','daily','weekly','missing','reminder'].includes(data.kind))return;
  event.waitUntil(self.registration.showNotification('וינגייט · טניס שולחן',{
    body:'עדכון חדש מחכה לך באפליקציה',lang:'he',dir:'rtl',tag:data.noticeId,renotify:false
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const to=event.notification.data;
  if(to?.kind==='attendance'||event.notification.tag==='on'){
    const sid=to?.sid||'';
    event.waitUntil((async()=>{
      const open=(await clients.matchAll({type:'window',includeUncontrolled:true})).find(c=>c.url.startsWith(self.registration.scope));
      if(open){await open.focus();if(sid)open.postMessage({kind:'attendance',sid});return}
      await clients.openWindow(new URL(sid?'./?ses='+sid:'./',self.registration.scope).href);
    })());return;
  }
  event.waitUntil(clients.openWindow(new URL('./?updates=1',self.registration.scope).href));
});
