// قياس أداء على بيانات كبيرة:  node ops/bench-scale.mjs http://localhost:3000 <مستخدمين> <طلبات>
import crypto from 'node:crypto';
const base=process.argv[2],N=+process.argv[3]||100,R=+process.argv[4]||20;const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const tok=i=>sha('seed'+i);const rnd=n=>1+Math.floor(Math.random()*n);
let pairs={};if(process.env.DB_FILE){const {DatabaseSync}=await import('node:sqlite');const d=new DatabaseSync(process.env.DB_FILE,{readOnly:true});for(const r of d.prepare('select sid,cid from subs where sid<=5000 group by sid').all())pairs[r.sid]=r.cid}
async function run(name,mk){const lat=[];let err=0;const t0=Date.now();await Promise.all(Array.from({length:N},async(_,u)=>{const id=1+(u%5000);for(let i=0;i<R;i++){const s=performance.now();try{const [p,m,b]=mk(id);const r=await fetch(base+p,{method:m||'GET',headers:{'content-type':'application/json',authorization:'Bearer '+tok(id)},body:b?JSON.stringify(b):undefined});await r.arrayBuffer();if(r.status>=500||r.status===429)err++}catch{err++}lat.push(performance.now()-s)}}));
  const sec=(Date.now()-t0)/1e3;lat.sort((a,b)=>a-b);const p=x=>lat[Math.floor(lat.length*x)].toFixed(0);console.log(JSON.stringify({scenario:name,users:N,requests:lat.length,rps:Math.round(lat.length/sec),p50:+p(.5),p95:+p(.95),p99:+p(.99),errors:err}))}
await run('قايمة كورسات (صفحة 24 من 7000)',()=>[`/api/courses?page=${rnd(200)}&limit=24`]);
await run('قايمة كورسات بفلتر صف + بحث',()=>[`/api/courses?grade=${encodeURIComponent('تالتة ثانوي')}&q=${encodeURIComponent('كورس 1')}&page=1`]);
await run('صفحة كورس (6 محاضرات + قفل)',()=>[`/api/course/${rnd(7000)}`]);
if(Object.keys(pairs).length)await run('صفحة كورس لطالب مشترك (محاضرات مفتوحة + محتوى)',id=>[`/api/course/${pairs[id]||1}`]);
await run('جلب أسئلة كويز',()=>[`/api/lectures/${rnd(42000)}/quiz`,'POST',{kind:'quiz'}]);
await run('state الطالب',()=>['/api/state']);
