// Only the isolated pilot export loads this script.
const role=location.pathname.split('/')[1];
if(['customer','seller','rider'].includes(role)){
 const tokenKey='neds_'+role+'_auth_token';
 const sessionKey='neds_pilot_session';
 if(!localStorage.getItem(sessionKey))localStorage.setItem(sessionKey,crypto.randomUUID());
 if(!localStorage.getItem(tokenKey)||Number(localStorage.getItem(tokenKey+'_time')||0)<Date.now()-3600000||location.pathname.endsWith('/login')){
  // Defer app scripts until the test identity is ready.
  window.pilotReady=fetch('/api/pilot/start',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role,key:localStorage.getItem(sessionKey)})}).then(async r=>{
   if(!r.ok)throw Error('Test database unavailable');
   const data=await r.json();
   localStorage.setItem(tokenKey,data.token);localStorage.setItem(tokenKey+'_time',String(Date.now()));
  });
 }
}
const realFetch=window.fetch.bind(window);
window.fetch=(url,init={})=>typeof url==='string'&&url.startsWith('/api/')?
 realFetch(url,{...init,headers:{...init.headers,'x-pilot':localStorage.getItem('neds_pilot_session')}}):realFetch(url,init);
Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:ok=>ok({coords:{latitude:27.101,longitude:84.4,accuracy:5},timestamp:Date.now()})}});
document.addEventListener('DOMContentLoaded',async()=>{
 try{
  await window.pilotReady;
  const s=document.createElement('script');s.src=document.querySelector('[data-bundle]').dataset.bundle;
  document.body.appendChild(s);
 }catch{document.querySelector('#root').textContent='टेस्ट सर्वर उपलब्ध नहीं है। कुछ देर बाद दोबारा खोलें।'}
});
