import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const PORT=4184, OUT='/workspace/shots/phone'; mkdirSync(OUT,{recursive:true});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const srv=spawn('npx',['vite','--host','127.0.0.1','--port',String(PORT),'--strictPort'],{stdio:['ignore','pipe','pipe']});
for(let i=0;i<160;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/`);if(r.ok)break;}catch{}await wait(500);}
await wait(3000);
const b=await chromium.launch();
try{
 const ctx=await b.newContext({viewport:{width:390,height:844},locale:'ar-EG'});
 const p=await ctx.newPage(); p.setDefaultNavigationTimeout(60000);
 await p.goto(`http://127.0.0.1:${PORT}/#/dev/dashboard?account=mostafa.atteef%40gmail.com`,{waitUntil:'domcontentloaded'});
 await wait(1800);
 await p.screenshot({path:`${OUT}/dashboard-390.png`,fullPage:false});
 const h=await p.evaluate(()=>{const k=document.querySelector('.dsh-kpis');const c=document.querySelector('.dsh-kpi');return {cols:k?getComputedStyle(k).gridTemplateColumns:null,cardH:c?Math.round(c.getBoundingClientRect().height):null,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};});
 console.log(JSON.stringify(h));
}finally{await b.close();srv.kill('SIGTERM');await wait(300);}
