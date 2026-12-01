'use strict';
// يشغّل عدة نسخ من التطبيق (Workers) + موزّع الحمل. كل النسخ متساوية (Symmetric) وبتشارك نفس قاعدة البيانات.
// تشغيل: WORKERS=4 PORT=3000 node ops/cluster.js
const {fork}=require('node:child_process'),os=require('node:os'),path=require('node:path'),{startLB}=require('./lb.js');
const N=+process.env.WORKERS||os.cpus().length,PORT=+process.env.PORT||3000,BASE=+process.env.WORKER_BASE_PORT||4001,CTL=+process.env.LB_CTL_PORT||9090;
const kids=new Map();let stopping=false;
function spawn(i,delay=0){const port=BASE+i;setTimeout(()=>{if(stopping)return;const c=fork(path.join(__dirname,'..','server.js'),[],{env:{...process.env,PORT:String(port),BIND:'127.0.0.1',TRUST_PROXY:'1',RATE_LIMIT:process.env.RATE_LIMIT||'5000'}});kids.set(i,c);
  c.on('exit',(code,sig)=>{kids.delete(i);if(!stopping){console.warn(`[cluster] worker ${i} (port ${port}) exited ${code||sig}; restarting`);spawn(i,1000)}})},delay)}
for(let i=0;i<N;i++)spawn(i);
const lb=startLB({port:PORT,ctlPort:CTL,rate:+process.env.LB_RATE||600,realIpHeader:process.env.REAL_IP_HEADER||'',upstreams:Array.from({length:N},(_,i)=>({port:BASE+i}))});
console.log(`[cluster] ${N} workers behind LB on :${PORT}  control: 127.0.0.1:${CTL}/stats`);
const stop=()=>{stopping=true;lb.stop();for(const c of kids.values())c.kill('SIGTERM');setTimeout(()=>process.exit(0),3000).unref()};process.on('SIGTERM',stop);process.on('SIGINT',stop);
