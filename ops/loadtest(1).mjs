// eslint-disable
// اختبار تحميل بسيط:  node ops/loadtest.js http://localhost:3000 <مستخدمين> <طلبات_لكل_مستخدم>
const base=process.argv[2]||'http://localhost:3000',N=+process.argv[3]||100,R=+process.argv[4]||20;
const lat=[];let err=0;const t0=Date.now();
async function user(){for(let i=0;i<R;i++){const s=performance.now();try{const r=await fetch(base+(i%4==0?'/healthz':'/api/state'));await r.arrayBuffer();if(!r.ok)err++}catch{err++}lat.push(performance.now()-s)}}
await Promise.all(Array.from({length:N},user));const sec=(Date.now()-t0)/1e3;lat.sort((a,b)=>a-b);const p=x=>lat[Math.min(lat.length-1,Math.floor(lat.length*x))].toFixed(0);
console.log(JSON.stringify({users:N,requests:lat.length,seconds:+sec.toFixed(2),rps:Math.round(lat.length/sec),p50ms:+p(.5),p95ms:+p(.95),p99ms:+p(.99),errors:err}));
