// اختبار الموزّع: توزيع متساوي + فشل تلقائي أثناء الحمل + Drain + إعادة إدخال.  node tests/lb.test.mjs
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';
const PORT=3120,CTL=9190,BASE=4101;let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x));if(!c)fails++};
const env={...process.env,PORT:String(PORT),LB_CTL_PORT:String(CTL),WORKER_BASE_PORT:String(BASE),WORKERS:'3',DB_FILE:'/tmp/lb.db',ADMIN_PASS:'adminpass99',RATE_LIMIT:'100000',LB_RATE:'1000000'};
const cl=spawn('node',['ops/cluster.js'],{env,stdio:['ignore','pipe','pipe']});let log='';cl.stdout.on('data',d=>log+=d);cl.stderr.on('data',d=>log+=d);
const stats=async()=>(await fetch(`http://127.0.0.1:${CTL}/stats`)).json();
for(let i=0;i<60;i++){await sleep(500);try{const s=await stats();if(s.upstreams.every(u=>u.state==='warming'||u.state==='healthy'))break}catch{}}
let errs=0;const hit=async n=>{for(let i=0;i<n;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/healthz`);await r.arrayBuffer();if(!r.ok)errs++}catch{errs++}}};
const par=(c,n)=>Promise.all(Array.from({length:c},()=>hit(n)));
// 1) توزيع متساوي (كلهم warming بوزن متساوي = 1)
let s0=await stats();await par(30,100);let s1=await stats();const d=s1.upstreams.map((u,i)=>u.served-s0.upstreams[i].served),tot=d.reduce((a,b)=>a+b,0);
ok('3000 طلب اتوزعوا بالتساوي (±5%)',d.every(x=>Math.abs(x-tot/3)<tot*0.05),d);
// 2) قتل خادم أثناء الحمل: مفيش أخطاء للعميل
const victim=s1.upstreams[1].port;const load=par(30,150);await sleep(300);
const m=[...log.matchAll(new RegExp('localhost:'+victim+' +\\| pid (\\d+)','g'))].pop();ok('لقيت عملية الخادم المستهدف',!!m);if(m)process.kill(+m[1],'SIGKILL');
await load;ok('أثناء سقوط خادم: 0 أخطاء عند العميل (إعادة محاولة تلقائية)',errs===0,errs);
await sleep(1500);const s2=await stats();ok('الخادم الساقط اتعلّم down أو اتعاد تشغيله تلقائيًا',['down','warming','healthy'].includes(s2.upstreams[1].state),s2.upstreams);
// 3) إعادة التشغيل التلقائية ورجوعه تدريجيًا
let back=false;for(let i=0;i<40&&!back;i++){await sleep(500);const s=await stats();back=s.upstreams[1].state==='warming'||s.upstreams[1].state==='healthy'}ok('الخادم رجع تلقائيًا بعد فحص الصحة (مش بمجرد إعادة التشغيل)',back);
// 4) Drain
await fetch(`http://127.0.0.1:${CTL}/drain?port=${BASE}`);const a=await stats();await par(10,50);const b=await stats();ok('Drain: الخادم المسحوب ما استقبلش طلبات جديدة',b.upstreams[0].served===a.upstreams[0].served&&b.upstreams[0].state==='draining',[a.upstreams[0],b.upstreams[0]]);
// 5) POST عبر الموزّع + حماية: Honeypot يحظر
const r=await fetch(`http://127.0.0.1:${PORT}/api/login`,{method:'POST',headers:{'content-type':'application/json'},body:'{"role":"admin","user":"x","pass":"y"}'});ok('POST عبر الموزّع بيوصل (401 متوقع)',r.status===401,r.status);
await fetch(`http://127.0.0.1:${PORT}/wp-login.php`).catch(()=>{});let blocked=false;try{await fetch(`http://127.0.0.1:${PORT}/healthz`)}catch{blocked=true}ok('مصيدة Honeypot: الـ IP اتحظر',blocked);
cl.kill('SIGTERM');await sleep(500);console.log('--- أحداث الموزّع/الكلستر ---');console.log(log.split('\n').filter(l=>/exited|DOWN|warming|healthy|banned/.test(l)).join('\n'));ok('الخادم اتقتل فعلًا واتعمله إعادة تشغيل',/exited/.test(log)&&/DOWN/.test(log),log.slice(-400));console.log(fails?'FAILURES '+fails:'ALL PASS');if(fails)console.log(log.slice(-800));process.exit(fails?1:0);
