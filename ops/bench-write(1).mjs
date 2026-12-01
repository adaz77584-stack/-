// قياس سرعة الكتابة (تسليم كويز = كتابة إجابة دائمة):  DB_FILE=... node ops/bench-write.mjs http://host:port 3000
import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';
const base=process.argv[2],N=+process.argv[3]||3000,sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const d=new DatabaseSync(process.env.DB_FILE,{readOnly:true});const pairs=d.prepare('select sid,cid from subs where sid<=5000 group by sid').all().slice(0,N);
const lat=[];let err=0,ok=0;const t0=Date.now();
await Promise.all(pairs.map(async({sid,cid})=>{const lid=(cid-1)*6+1,s=performance.now();try{const r=await fetch(`${base}/api/lectures/${lid}/submit`,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+sha('seed'+sid)},body:JSON.stringify({kind:'quiz',answers:{}})});const j=await r.json();if(r.ok&&j.total)ok++;else err++}catch{err++}lat.push(performance.now()-s)}));
const sec=(Date.now()-t0)/1e3;lat.sort((a,b)=>a-b);const p=x=>lat[Math.floor(lat.length*x)].toFixed(0);
console.log(JSON.stringify({writes:pairs.length,durable_ok:ok,errors:err,seconds:+sec.toFixed(2),writes_per_sec:Math.round(pairs.length/sec),p50:+p(.5),p95:+p(.95),p99:+p(.99)}));
