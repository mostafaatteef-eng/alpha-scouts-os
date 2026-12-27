import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const svc = JSON.parse(readFileSync('/tmp/svc.json','utf8')).password;
const BASE='https://mostafaatteef-eng.github.io/alpha-scouts-os/';
const b=await chromium.launch({channel:'chrome'});
const out=[];
for (const [label,w,h] of [['390',390,844],['1440',1440,900]]) {
  const ctx=await b.newContext({viewport:{width:w,height:h}});
  const p=await ctx.newPage();
  await p.goto(BASE+'?fresh='+Date.now(),{waitUntil:'load'});
  const signIn=await p.evaluate(async(key)=>{
    const base='https://stuqksfglmttcgidjbhs.supabase.co';
    const gl=await fetch(base+'/auth/v1/admin/generate_link',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({email:'mostafa.atteef@gmail.com',type:'magiclink'})});
    const g=await gl.json();
    const v=await fetch(base+'/auth/v1/verify',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({type:'magiclink',token_hash:g.hashed_token})});
    const vj=await v.json();
    if(!vj.access_token) return 'fail';
    localStorage.setItem('sb-stuqksfglmttcgidjbhs-auth-token',JSON.stringify({access_token:vj.access_token,refresh_token:vj.refresh_token,expires_in:vj.expires_in,expires_at:vj.expires_at,token_type:'bearer',user:vj.user}));
    return 'ok';
  },svc);
  await p.goto(BASE+'?fresh2='+Date.now()+'#/admin',{waitUntil:'load'});
  await p.waitForTimeout(5000);
  const m=await p.evaluate(()=>{
    const links=[...document.querySelectorAll('a')].map(a=>({t:(a.textContent||'').trim(),h:a.getAttribute('href')})).filter(x=>x.t);
    const txt=document.body.innerText;
    return {
      messages: links.filter(l=>l.t.includes('الرسائل')),
      progression: links.filter(l=>l.t.includes('الترقي')||l.t.includes('الشارات')),
      groups: [...new Set([...document.querySelectorAll('a')].map(a=>a.closest('div')?.previousElementSibling?.textContent?.trim()).filter(Boolean))].slice(0,8),
      all: links.map(l=>l.t).slice(0,30),
      pageWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth,
    };
  });
  await p.screenshot({path:`/downloads/menu-${label}.png`});
  out.push({label,signIn,...m});
  await ctx.close();
}
console.log(JSON.stringify(out,null,1));
await b.close();
