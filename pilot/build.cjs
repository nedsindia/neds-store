const fs=require("node:fs"),cp=require("node:child_process"),path=require("node:path");
const run=(cwd,cmd)=>cp.execSync(cmd,{cwd,stdio:"inherit",env:{...process.env,CI:"1",EXPO_NO_TELEMETRY:"1"}});
const base=path.resolve('apps/customer-app');
if(!fs.existsSync(base+'/node_modules/.bin/expo'))run(base,'npm install --legacy-peer-deps --no-audit --no-fund');
fs.mkdirSync('dist',{recursive:true});
fs.copyFileSync('pilot/index.html','dist/index.html');
for(const role of ['customer','seller','rider']){
 const cwd=path.resolve('apps/'+role+'-app'),prefix='/'+role;
 const app=fs.readFileSync(cwd+'/app.json','utf8');
 const cfg=JSON.parse(app);
 cfg.expo.experiments={...cfg.expo.experiments,baseUrl:prefix};
 const copied=!fs.existsSync(cwd+'/node_modules');
 if(copied)run(cwd,'cp -a ../customer-app/node_modules .');
 try{
  fs.writeFileSync(cwd+'/app.json',JSON.stringify(cfg));
  run(cwd,'./node_modules/.bin/expo export --platform web --max-workers 2 && node ../pwa.cjs');
  const out='dist/'+role;
  fs.cpSync(cwd+'/dist',out,{recursive:true});
  const replace=(file,fn)=>fs.writeFileSync(out+'/'+file,fn(fs.readFileSync(out+'/'+file,'utf8')));
  replace('index.html',s=>s.replace('<script src="'+prefix+'/_expo','<script type="application/x-pilot" data-bundle="'+prefix+'/_expo').replace(/href="\/(manifest|icon)/g,'href="'+prefix+'/$1').replace('<script defer src="/install.js">','<script src="/pilot.js"></script><script defer src="'+prefix+'/install.js">').replace('height: 100%;','height: 100%;').replace('</head>','<style>body{padding-top:36px;box-sizing:border-box}#pilot{position:fixed;top:0;width:100%;left:0;z-index:9999;font:600 13px system-ui;background:#173631;line-height:36px;color:white;text-align:center;text-decoration:none}</style></head>').replace('<body>','<body><a id="pilot" href="/">NEDS · TEST ONLY &nbsp; | &nbsp; Switch app ↗</a>'));
  replace('manifest.webmanifest',s=>{let m=JSON.parse(s);m.id=m.scope=m.start_url=prefix+'/';m.icons.forEach(i=>i.src=prefix+i.src);return JSON.stringify(m)});
  replace('install.js',s=>s.replace("'/sw.js'","'"+prefix+"/sw.js'").replace('top:10px','bottom:16px'));
  replace('sw.js',s=>s.replaceAll("'/offline","'"+prefix+"/offline").replaceAll("'/icon","'"+prefix+"/icon").replaceAll("'/_expo","'"+prefix+"/_expo"));
 }finally{fs.writeFileSync(cwd+'/app.json',app);if(copied)fs.rmSync(cwd+'/node_modules',{recursive:true,force:true})}
}
fs.copyFileSync('pilot/pilot.js','dist/pilot.js');
