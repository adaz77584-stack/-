// اختبارات انتهاء الكورس وتجديده: node tests/expiry.test.mjs
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';import fs from 'node:fs';import {DatabaseSync} from 'node:sqlite';
const PORT=3190,B=`http://127.0.0.1:${PORT}/api`;let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x)?.slice(0,300));if(!c)fails++};
for(const f of ['/tmp/xp.db','/tmp/xp.db-wal','/tmp/xp.db-shm','/tmp/xp.db.key'])try{fs.unlinkSync(f)}catch{}
const srv=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT),DB_FILE:'/tmp/xp.db',ADMIN_PASS:'adminpass99',DEMO_FAWRY:'1',RATE_LIMIT:'100000'},stdio:'ignore'});await sleep(1500);process.on('exit',()=>{try{srv.kill()}catch{}});process.on('uncaughtException',e=>{console.log('CRASH',e.message);process.exit(1)});
const call=async(m,p,t,b)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b&&m!=='GET'?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const db=new DatabaseSync('/tmp/xp.db');db.exec('PRAGMA busy_timeout=5000');
const AT=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;
const mkT=async()=>{const t=(await call('POST','/admin/teachers',AT,{name:'م',subject:'ع',pct:20})).j;return{...t,tok:(await call('POST','/login',0,{role:'teacher',slug:t.slug,pass:t.pass})).j.token}};const T1=await mkT(),T2=await mkT();
const day=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
// ===== إنشاء بتاريخ انتهاء =====
const mk=(b)=>call('POST','/courses',T1.tok,{grade:'تالتة ثانوي',title:'ك',price:100,...b});
ok('تاريخ في الماضي مرفوض',(await mk({ends_at:'2020-01-01'})).s===400);ok('تاريخ غلط مرفوض',(await mk({ends_at:'غلط'})).s===400);ok('بعيد أكتر من 5 سنين مرفوض',(await mk({ends_at:day(2000)})).s===400);
const C=(await mk({ends_at:day(30)})).j.id;const cv0=(await call('GET','/course/'+C,T1.tok)).j.course;ok('التاريخ اتسجل (آخر اليوم) والكورس مش منتهي',cv0.ends_at>Date.now()+29*864e5&&cv0.expired===false,cv0);
ok('كورس من غير تاريخ لسه مسموح (مفتوح)',(await mk({})).s===200);
// ===== محتوى + طالب =====
const L=(await call('POST','/courses/'+C+'/lectures',T1.tok,{title:'م1'})).j.id;await call('POST','/lectures/'+L+'/media',T1.tok,{sec:'explain',type:'v',title:'شرح',url:'https://youtu.be/dQw4w9WgXcQ'});
await call('POST','/lectures/'+L+'/questions',T1.tok,{list:[{kind:'quiz',text:'س',opts:['أ','ب'],correct:0}]});
await call('POST','/register',0,{name:'ا ب ج د',phone:'01012345001',nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});for(const s of (await call('GET','/admin/students?status=pending&limit=100',AT)).j.rows)await call('POST','/admin/students/'+s.id+'/status',AT,{status:'approved'});
const ST=(await call('POST','/login',0,{role:'student',phone:'01012345001',pass:'secret12'})).j.token;const pay=(await call('POST','/pay',ST,{cid:C,method:'f'})).j;await call('POST','/pay/check',ST,{ref:pay.ref});
const view=async()=>(await call('GET','/course/'+C,ST)).j;let v=await view();
const hasMedia=x=>JSON.stringify(x.lectures).includes('youtu.be');
ok('قبل الانتهاء: الطالب مشترك والمحاضرة مفتوحة وفيها الفيديو',v.course.subscribed===true&&hasMedia(v)&&v.lectures[0].open===true,v.lectures[0]);
const ex=(await call('POST','/exams',T1.tok,{cid:C,title:'امتحان',total_grade:10,pass_grade:5})).j.id;await call('POST',`/exams/${ex}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:0});await call('POST',`/exams/${ex}/publish`,T1.tok,{published:true});
ok('قبل الانتهاء: الامتحان بيبدأ',(await call('POST',`/exams/${ex}/start`,ST)).s===200);
const revBefore=(await call('GET','/admin/overview',AT)).j.subs,subsBefore=db.prepare('select count(*) n from subs').get().n;
// ===== بعد الانتهاء =====
db.prepare('update courses set ends_at=? where id=?').run(Date.now()-1000,C);v=await view();
ok('بعد الانتهاء: الطالب مش مشترك والمحتوى مقفول والفيديو مش بيتسرّب',v.course.subscribed===false&&v.course.expired===true&&!hasMedia(v)&&v.lectures[0].open===false,v.lectures[0]);
ok('الكويز مقفول بعد الانتهاء',(await call('POST','/lectures/'+L+'/quiz',ST,{kind:'quiz'})).s===403);
ok('الامتحان ما يتفتحش بعد الانتهاء',(await call('POST',`/exams/${ex}/start`,ST)).s===403);
ok('اشتراك جديد في كورس منتهي مرفوض',await(async()=>{await call('POST','/register',0,{name:'ا ب ج ه',phone:'01012345002',nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});for(const s of (await call('GET','/admin/students?status=pending&limit=100',AT)).j.rows)await call('POST','/admin/students/'+s.id+'/status',AT,{status:'approved'});const S2=(await call('POST','/login',0,{role:'student',phone:'01012345002',pass:'secret12'})).j.token;const r=await call('POST','/pay',S2,{cid:C,method:'f'});return r.s===403&&/انتهى/.test(r.j.error)})());
const own=(await call('GET','/course/'+C,T1.tok)).j;ok('المدرس لسه يشوف ويدير محتواه بعد الانتهاء',own.course.priv===true&&own.course.expired===true&&hasMedia(own));
ok('بيانات الاشتراك والأرباح ما اتمسحتش بالانتهاء (مفيش حذف)',db.prepare('select count(*) n from subs').get().n===subsBefore&&(await call('GET','/admin/overview',AT)).j.subs.g===revBefore.g);
const listed=(await call('GET','/courses?mine=1',T1.tok)).j.rows.find(c=>c.id===C);ok('قائمة المدرس فيها تاريخ الانتهاء',listed.ends_at<Date.now(),listed);
// ===== التجديد =====
ok('مدرس تاني ما يجددش',(await call('POST','/courses/'+C+'/renew',T2.tok,{ends_at:day(30)})).s===403);ok('الطالب ما يجددش',(await call('POST','/courses/'+C+'/renew',ST,{ends_at:day(30)})).s===403);
ok('تجديد بتاريخ ماضي مرفوض',(await call('POST','/courses/'+C+'/renew',T1.tok,{ends_at:'2020-01-01'})).s===400);ok('تجديد من غير تاريخ مرفوض',(await call('POST','/courses/'+C+'/renew',T1.tok,{})).s===400);
const rn=await call('POST','/courses/'+C+'/renew',T1.tok,{ends_at:day(365)});ok('المدرس يجدد الكورس',rn.s===200&&rn.j.ends_at>Date.now()+360*864e5,rn);
v=await view();ok('بعد التجديد: كل حاجة زي ما هي (المحتوى والاشتراك رجعوا)',v.course.subscribed===true&&v.course.expired===false&&hasMedia(v)&&v.lectures[0].open===true);
ok('بعد التجديد: الامتحان بيشتغل تاني',(await call('POST',`/exams/${ex}/start`,ST)).s===200);
db.prepare('update courses set ends_at=? where id=?').run(Date.now()-1000,C);ok('المدير يجدد أي كورس',(await call('POST','/courses/'+C+'/renew',AT,{ends_at:day(100)})).s===200);
// ===== كورس مجاني =====
const F=(await mk({price:0,ends_at:day(10)})).j.id;db.prepare('update courses set ends_at=? where id=?').run(Date.now()-1000,F);const fv=(await call('GET','/course/'+F,ST)).j;ok('الكورس المجاني كمان بيتقفل بعد الانتهاء',fv.course.subscribed===false&&fv.course.expired===true);
srv.kill();await sleep(300);console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
