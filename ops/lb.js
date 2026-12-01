'use strict';
// موزّع حمل (Smooth Weighted Round-Robin) + فحص صحة + فشل تلقائي + Drain + إدخال تدريجي بعد التعافي.
const http=require('node:http'),{Guard}=require('../guard.js');
function startLB(o){
  const up=o.upstreams.map(u=>({host:u.host||'127.0.0.1',port:u.port,state:'down',cw:0,ok:0,bad:0,served:0,errors:0,since:Date.now(),w:4}));
  const guard=new Guard({rate:o.rate||600,onBan:(ip,why)=>console.warn('[lb] banned',ip,why)});
  const elig=()=>up.filter(x=>x.state==='healthy'||x.state==='warming');
  const pick=(skip=[])=>{const e=elig().filter(x=>!skip.includes(x));if(!e.length)return null;let tot=0,best=null;for(const x of e){const w=x.state==='warming'?1:x.w;x.cw+=w;tot+=w;if(!best||x.cw>best.cw)best=x}best.cw-=tot;return best};
  const mark=(x,ok)=>{if(ok){x.bad=0;x.ok++;if(x.state==='down'&&x.ok>=(o.rise||3)){x.state='warming';x.since=Date.now();console.log('[lb] warming',x.port)}else if(x.state==='warming'&&Date.now()-x.since>(o.warmMs||8000)){x.state='healthy';console.log('[lb] healthy',x.port)}}
    else{x.ok=0;x.bad++;if((x.state==='healthy'||x.state==='warming')&&x.bad>=(o.fall||2)){x.state='down';x.since=Date.now();console.log('[lb] DOWN',x.port)}}};
  const check=x=>{if(x.state==='draining')return;const r=http.get({host:x.host,port:x.port,path:'/readyz',timeout:1000,agent:false},res=>{res.resume();mark(x,res.statusCode===200)});r.on('error',()=>mark(x,false));r.on('timeout',()=>{r.destroy();mark(x,false)})};
  const hc=setInterval(()=>up.forEach(check),o.hcMs||1000);up.forEach(check);
  const agents=up.map(()=>new http.Agent({keepAlive:true,maxSockets:512}));
  const server=http.createServer((req,res)=>{
    const ip=(o.realIpHeader&&String(req.headers[o.realIpHeader]||'').split(',')[0].trim())||req.socket.remoteAddress;
    if(guard.banned(ip))return req.socket.destroy();
    if(guard.honeypot(ip,req.url.split('?')[0]))return req.socket.destroy();
    if(!guard.hit(ip)){res.writeHead(429,{'retry-after':'30'});return res.end('{"error":"طلبات كتير"}')}
    const chunks=[];let n=0;req.on('data',c=>{n+=c.length;if(n>7e5){res.writeHead(413);res.end();req.destroy()}else chunks.push(c)});
    req.on('end',()=>{const body=Buffer.concat(chunks),tried=[],idem=req.method==='GET'||req.method==='HEAD';
      const go=()=>{const x=pick(tried);if(!x){res.writeHead(503,{'retry-after':'5'});return res.end('{"error":"الخدمة مش متاحة مؤقتًا"}')}tried.push(x);
        const h={...req.headers,'x-real-ip':ip,'x-forwarded-for':ip};delete h['x-forwarded-for'];h['x-forwarded-for']=ip;h.host=req.headers.host;
        const pr=http.request({host:x.host,port:x.port,method:req.method,path:req.url,headers:h,agent:agents[up.indexOf(x)],timeout:o.timeoutMs||30000},pres=>{x.served++;res.writeHead(pres.statusCode,pres.headers);pres.pipe(res)});
        pr.on('error',e=>{x.errors++;mark(x,false);const safe=idem||e.code==='ECONNREFUSED';if(!res.headersSent&&safe&&tried.length<3)return go();if(!res.headersSent){res.writeHead(502);res.end('{"error":"خطأ في الاتصال بالخادم"}')}else res.destroy()});
        pr.on('timeout',()=>pr.destroy(new Error('timeout')));pr.end(body)};
      go()})});
  server.keepAliveTimeout=65e3;server.listen(o.port,o.bind||'0.0.0.0');
  // لوحة تحكم محلية فقط
  const ctl=http.createServer((req,res)=>{const u=new URL(req.url,'http://x'),p=+u.searchParams.get('port'),x=up.find(v=>v.port===p),j=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o))};
    if(u.pathname==='/stats')return j({upstreams:up.map(({host,port,state,served,errors})=>({host,port,state,served,errors})),banned:guard.bans.size});
    if(x&&u.pathname==='/drain'){x.state='draining';return j({ok:1})}
    if(x&&u.pathname==='/undrain'){x.state='down';x.ok=0;return j({ok:1})}
    res.writeHead(404);res.end()});
  ctl.listen(o.ctlPort||0,'127.0.0.1');
  return{up,server,ctl,stop:()=>{clearInterval(hc);server.close();ctl.close();agents.forEach(a=>a.destroy())}};
}
module.exports={startLB};
