// Post-process each Expo web export. Each role needs its own origin.
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const local = require('node:module').createRequire(process.cwd()+'/package.json');
const {Resvg} = local('@resvg/resvg-js');
const {name,slug,primaryColor:color} = local('./app.json').expo;
const write = (file,data)=>fs.writeFileSync('dist/'+file,data);
const glyph = slug.endsWith('rider') ?
 '<circle cx="151" cy="324" r="39"/><circle cx="361" cy="324" r="39"/><path d="M115 280h142l55-98h-41m41 0 49 142M147 238h75m-64 42 62 43h61"/>' :
 slug.endsWith('seller') ?
 '<path d="M138 231v121h236V231M122 221l30-72h208l30 72q-33 54-67 0-33 54-67 0-33 54-67 0-33 54-67 0M225 350v-66h62v66"/>' :
 '<path d="M149 196h214l17 170H132zM206 211v-48a50 50 0 0 1 100 0v48M210 270q46 64 92 0"/>';
const icons = [192,512].map(size=>{
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="'+size+'" height="'+size+'"><rect width="512" height="512" fill="'+color+'"/><g fill="none" stroke="white" stroke-width="21" stroke-linecap="round" stroke-linejoin="round">'+glyph+'</g></svg>';
 const src='/icon-'+size+'.png';
 write(src.slice(1),new Resvg(svg).render().asPng());
 return {src,sizes:size+'x'+size,type:'image/png',purpose:'any maskable'};
});
write('manifest.webmanifest',JSON.stringify({name,short_name:name,id:'/'+slug,start_url:'/',scope:'/',display:'standalone',theme_color:color,background_color:'#ffffff',icons}));
let html=fs.readFileSync('dist/index.html','utf8').replace('</head>',
 '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-192.png"><meta name="theme-color" content="'+color+'"><script defer src="/install.js"></script></head>');
write('index.html',html);
write('install.js',`
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(console.warn);
addEventListener('beforeinstallprompt', event=>{
 event.preventDefault();
 const b=document.createElement('button');
 b.textContent='Install ${name}';
 b.style.cssText='position:fixed;right:12px;top:10px;background:${color};color:white;border:0;border-radius:22px;padding:10px 14px;z-index:2000;font-weight:bold';
 b.onclick=async()=>{b.remove();await event.prompt()};
 document.body.append(b);
 addEventListener('appinstalled',()=>b.remove(),{once:true});
});
`);
write('offline.html','<!doctype html><meta name="viewport" content="width=device-width"><main style="font:18px system-ui;padding:10vw;color:'+color+'"><h1>'+name+'</h1><p>इंटरनेट कनेक्शन जाँचें। ऑर्डर की स्थिति के लिए दोबारा कनेक्ट करें।</p><button onclick="location.reload()">फिर कोशिश करें</button></main>');
const rev=createHash('sha256').update(html).update(fs.readFileSync(__filename)).digest('hex').slice(0,16);
write('sw.js',`
const prefix='${slug}-', key=prefix+'${rev}';
self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(c=>c.addAll(['/offline.html','/icon-192.png','/icon-512.png']))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==key).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);
 if(r.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||r.headers.has('authorization'))return;
 if(r.mode==='navigate') e.respondWith(fetch(r).catch(()=>caches.match('/offline.html')));
 else if(u.pathname.startsWith('/_expo/static/')) e.respondWith(caches.match(r).then(async cached=>{
   if(cached)return cached;
   const res=await fetch(r);
   if(res.ok) await (await caches.open(key)).put(r,res.clone());
   return res;
 }));
});`);
