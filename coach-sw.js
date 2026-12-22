// Only a generic prompt is visible outside the authenticated app.
self.addEventListener('push',event=>{
  const data=event.data?.json()?.data;
  if(!data?.noticeId||!['message','daily','weekly','missing','reminder'].includes(data.kind))return;
  event.waitUntil(self.registration.showNotification('וינגייט · טניס שולחן',{
    body:'עדכון חדש מחכה לך באפליקציה',lang:'he',dir:'rtl',tag:data.noticeId,renotify:false
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(clients.openWindow(new URL('./?updates=1',self.registration.scope).href));
});
