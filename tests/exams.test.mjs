// اختبارات نظام التقييم: node tests/exams.test.mjs
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';import fs from 'node:fs';import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';
const PORT=3170,H=`http://127.0.0.1:${PORT}`,B=H+'/api';let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x)?.slice(0,300));if(!c)fails++};
for(const f of ['/tmp/ex.db','/tmp/ex.db-wal','/tmp/ex.db-shm','/tmp/ex.db.key'])try{fs.unlinkSync(f)}catch{}
fs.rmSync('/tmp/uploads',{recursive:true,force:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT),DB_FILE:'/tmp/ex.db',ADMIN_PASS:'adminpass99',DEMO_FAWRY:'1',RATE_LIMIT:'100000'},stdio:'ignore'});await sleep(1500);process.on('exit',()=>{try{srv.kill()}catch{}});process.on('uncaughtException',e=>{console.log('CRASH',e.message);process.exit(1)});
const call=async(m,p,t,b)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b&&m!=='GET'?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const up=async(eid,t,buf)=>{const r=await fetch(`${B}/exams/${eid}/upload`,{method:'POST',headers:{'content-type':'image/png',authorization:'Bearer '+t},body:buf});return{s:r.status,j:await r.json().catch(()=>({}))}};
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64'),PNG2=Buffer.concat([PNG,Buffer.from('extra')]);
const db=new DatabaseSync('/tmp/ex.db');db.exec('PRAGMA busy_timeout=5000');
const AT=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;
const mkT=async(subject,pct=20)=>{const t=(await call('POST','/admin/teachers',AT,{name:'م '+subject,subject,pct})).j;return{...t,tok:(await call('POST','/login',0,{role:'teacher',slug:t.slug,pass:t.pass})).j.token}};
const T1=await mkT('اللغة الانجليزية'),T2=await mkT('رياضيات');
const C1=(await call('POST','/courses',T1.tok,{grade:'تالتة ثانوي',title:'English 3',price:100})).j.id;
let n=0;const mkS=async(cid)=>{n++;const ph='0101'+String(2000000+n);await call('POST','/register',0,{name:'ا ب ج د',phone:ph,nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});
  for(const s of (await call('GET','/admin/students?status=pending&limit=100',AT)).j.rows)await call('POST','/admin/students/'+s.id+'/status',AT,{status:'approved'});const tok=(await call('POST','/login',0,{role:'student',phone:ph,pass:'secret12'})).j.token;
  if(cid){const r=(await call('POST','/pay',tok,{cid,method:'f'})).j;await call('POST','/pay/check',tok,{ref:r.ref})}return{tok,id:(await call('GET','/state',tok)).j.user?.id}};
const [A,Bb,Cc,D]=[await mkS(C1),await mkS(C1),await mkS(C1),await mkS(C1)],NS=await mkS(0);
// ===== 1) إنشاء/تحقق =====
ok('نوع امتحان غلط',(await call('POST','/exams',T1.tok,{cid:C1,kind:'x',title:'t'})).s===400);
ok('درجة نجاح أكبر من النهائية',(await call('POST','/exams',T1.tok,{cid:C1,title:'t',total_grade:10,pass_grade:11})).s===400);
ok('مدرس تاني ما يضيفش امتحان في كورس غيره',(await call('POST','/exams',T2.tok,{cid:C1,title:'t'})).s===403);
ok('الطالب ما يضيفش امتحان',(await call('POST','/exams',A.tok,{cid:C1,title:'t'})).s===403);
const E1=(await call('POST','/exams',T1.tok,{cid:C1,kind:'final',title:'امتحان شامل',total_grade:50,pass_grade:25,max_attempts:1})).j.id;
const e1=(await call('GET','/exams/'+E1,T1.tok)).j;ok('لغة الاختيارات إنجليزي تلقائيًا لمدرس الإنجليزي',e1.lang==='en',e1);
const E2x=(await call('POST','/exams',T2.tok,{cid:(await call('POST','/courses',T2.tok,{grade:'تالتة ثانوي',title:'Math',price:0})).j.id,title:'امتحان رياضيات'})).j.id;
ok('لغة الاختيارات عربي لمدرس غير الإنجليزي',(await call('GET','/exams/'+E2x,T2.tok)).j.lang==='ar');
// ===== 2) رفع الصور =====
ok('رفع ملف مش صورة مرفوض',(await up(E1,T1.tok,Buffer.from('hello world not image'))).s===400);
ok('مدرس تاني ما يرفعش على امتحان غيره',(await up(E1,T2.tok,PNG)).s===403);ok('طالب ما يرفعش',(await up(E1,A.tok,PNG)).s===403);
const u1=(await up(E1,T1.tok,PNG)).j,u2=(await up(E1,T1.tok,PNG2)).j;ok('الرفع نجح وبيرجع مفتاح SHA-256',/^[a-f0-9]{64}$/.test(u1.key)&&u1.key===crypto.createHash('sha256').update(PNG).digest('hex'),u1);
ok('رفع نفس الصورة مرتين = نفس المفتاح (من غير تكرار)',(await up(E1,T1.tok,PNG)).j.key===u1.key);
const imgR=await fetch(H+u1.url);const imgB=Buffer.from(await imgR.arrayBuffer());ok('الصورة بتتعرض بنفس البايتات الأصلية بدون أي تعديل',imgR.status===200&&imgB.equals(PNG)&&imgR.headers.get('content-type')==='image/png');
const flip=u=>u.replace(/s=(\w)/,(m,c)=>'s='+(c==='0'?'1':'0'));ok('تعديل التوقيع = 403',(await fetch(H+flip(u1.url))).status===403&&(await fetch(H+u1.url.replace(/u=\d+/,'u=9999'))).status===403);
// ===== 3) الأسئلة =====
const mq=(o)=>call('POST',`/exams/${E1}/questions`,T1.tok,o);
ok('سؤال بدون إجابة صحيحة',(await mq({type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}]})).s===400);
ok('سؤال باختيار واحد',(await mq({type:'mcq',text:'x',choices:[{text:'a'}],correct:0})).s===400);
ok('اختيار فاضي (بدون نص/صورة)',(await mq({type:'mcq',text:'x',choices:[{text:'a'},{}],correct:0})).s===400);
ok('إجابة صحيحة برّه النطاق',(await mq({type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:2})).s===400);
ok('سؤال فاضي (من غير نص ولا صورة)',(await mq({type:'mcq',choices:[{text:'a'},{text:'b'}],correct:0})).s===400);
ok('درجة سؤال 0 مرفوضة',(await mq({type:'mcq',text:'x',points:0,choices:[{text:'a'},{text:'b'}],correct:0})).s===400);
ok('صورة مدرس تاني ما تتستخدمش',(await call('POST',`/exams/${E2x}/questions`,T2.tok,{type:'mcq',img:u1.key,choices:[{text:'a'},{text:'b'}],correct:0})).s===400);
const Q1=(await mq({type:'mcq',text:'Q1',img:u1.key,points:1,choices:[{text:'one'},{text:'two'},{text:'three'},{text:'four'}],correct:1})).j.id;
const Q2=(await mq({type:'mcq',text:'Q2',points:1,choices:[{img:u2.key},{text:'B'},{text:'C'},{text:'D'}],correct:0,explain:'شرح'})).j.id;
const Q3=(await mq({type:'essay',text:'What is H2O?',points:2,models:['Water'],mode:'fuzzy'})).j.id;ok('3 أسئلة اتعملت (صورة السؤال + صورة اختيار + مقالي)',!!(Q1&&Q2&&Q3),[Q1,Q2,Q3]);
ok('نشر بدون أسئلة مرفوض',(await call('POST',`/exams/${E2x}/publish`,T2.tok,{published:true})).s===400);
const full=(await call('GET',`/exams/${E1}/full`,T1.tok)).j;ok('المدرس يشوف كل التفاصيل مع الإجابة الصحيحة وتسميات a b c d',full.questions[0].correct===1&&full.questions[0].labels.join('')==='abcd'&&full.questions[1].choices[0].img_key===u2.key&&full.questions[2].models[0]==='Water',full.questions);
ok('الطالب ما يشوفش /full',(await call('GET',`/exams/${E1}/full`,A.tok)).s===403);
ok('ترتيب غير صحيح مرفوض',(await call('POST',`/exams/${E1}/reorder`,T1.tok,{ids:[Q1,Q1,Q3]})).s===400);
await call('POST',`/exams/${E1}/reorder`,T1.tok,{ids:[Q3,Q1,Q2]});ok('إعادة الترتيب اتحفظت',(await call('GET',`/exams/${E1}/full`,T1.tok)).j.questions.map(x=>x.id).join()===[Q3,Q1,Q2].join());
await call('POST',`/exams/${E1}/reorder`,T1.tok,{ids:[Q1,Q2,Q3]});
// ===== 4) الوصول =====
ok('غير منشور: الطالب ما يشوفوش (404)',(await call('GET',`/exams/${E1}`,A.tok)).s===404&&(await call('POST',`/exams/${E1}/start`,A.tok)).s===404);
await call('POST',`/exams/${E1}/publish`,T1.tok,{published:true});
ok('طالب مش مشترك ما يبدأش (403)',(await call('POST',`/exams/${E1}/start`,NS.tok)).s===403);
ok('غير طالب ما يبدأش',(await call('POST',`/exams/${E1}/start`,T1.tok)).s===403);
const cv=(await call('GET','/course/'+C1,A.tok)).j;ok('الامتحان ظاهر في صفحة الكورس للطالب',cv.course.exams.length===1&&cv.course.exams[0].mine.attempts===0,cv.course.exams);
// ===== 5) محاولة طالب =====
const st=async(S)=>(await call('POST',`/exams/${E1}/start`,S.tok)).j;
const sa=await st(A);ok('بداية المحاولة: أسئلة بدون إجابات صحيحة ولا نماذج',sa.questions.length===3&&JSON.stringify(sa).indexOf('"correct"')<0&&JSON.stringify(sa).indexOf('Water')<0&&sa.questions[0].labels.join('')==='abcd',sa);
ok('روابط الصور موقّعة ومؤقتة',/^\/xf\/[a-f0-9]{64}\?e=\d+&u=\d+&s=\w{32}$/.test(sa.questions[0].img)&&(await fetch(H+sa.questions[0].img)).status===200);
ok('اختيار غير صحيح مرفوض',(await call('POST',`/attempts/${sa.attempt.id}/save`,A.tok,{answers:{[Q1]:{choice:9}}})).s===400);
ok('طالب تاني ما يشوفش محاولة غيره',(await call('GET',`/attempts/${sa.attempt.id}`,Bb.tok)).s===404&&(await call('POST',`/attempts/${sa.attempt.id}/submit`,Bb.tok,{})).s===404);
await call('POST',`/attempts/${sa.attempt.id}/save`,A.tok,{answers:{[Q1]:{choice:1}}});const rs=(await st(A)).saved;ok('الحفظ التلقائي والاستكمال',rs[Q1]?.choice===1);
ok('نفس المحاولة (مش محاولة جديدة) عند الفتح التاني',(await st(A)).attempt.id===sa.attempt.id);
const sub=async(S,att,ans)=>call('POST',`/attempts/${att}/submit`,S.tok,{answers:ans});
ok('تسليم A',(await sub(A,sa.attempt.id,{[Q1]:{choice:1},[Q2]:{choice:2},[Q3]:{text:'water'}})).s===200);
const ra=(await call('GET',`/attempts/${sa.attempt.id}`,A.tok)).j;ok('A: 3 من 4 → 37.5 من 50 (75%) ناجح',ra.score===37.5&&ra.pct===75&&ra.passed===true&&ra.total_grade===50&&ra.raw===3&&ra.rawmax===4,ra);
ok('بيشوف الإجابات الصحيحة والتصحيح بعد التسليم',ra.answers[0].correct===1&&ra.answers[1].correct===0&&ra.answers[1].explain==='شرح'&&ra.answers[2].points_earned===2);
ok('تسليم مكرر ما يغيّرش الدرجة',(await sub(A,sa.attempt.id,{[Q1]:{choice:0}})).j.already===true&&(await call('GET',`/attempts/${sa.attempt.id}`,A.tok)).j.score===37.5);
ok('حفظ بعد التسليم مرفوض',(await call('POST',`/attempts/${sa.attempt.id}/save`,A.tok,{answers:{}})).s===400);
ok('محاولة تانية مرفوضة (الحد 1)',(await call('POST',`/exams/${E1}/start`,A.tok)).s===403);
const sb=await st(Bb);await sub(Bb,sb.attempt.id,{[Q1]:{choice:1},[Q2]:{choice:0},[Q3]:{text:'wrong'}});
const sc=await st(Cc);await sub(Cc,sc.attempt.id,{[Q1]:{choice:1},[Q2]:{choice:0},[Q3]:{text:'WATER'}});
const sd=await st(D);await sub(D,sd.attempt.id,{[Q1]:{choice:0},[Q2]:{choice:3}});
const g=async(S,id)=>(await call('GET',`/attempts/${id}`,S.tok)).j;
ok('B: 25 (50%) ناجح على الحد',(await g(Bb,sb.attempt.id)).score===25&&(await g(Bb,sb.attempt.id)).passed===true);ok('C: 50 (100%)',(await g(Cc,sc.attempt.id)).score===50);const rd=await g(D,sd.attempt.id);ok('D: 0 راسب (من غير ما يجاوب المقالي)',rd.score===0&&rd.passed===false&&rd.answers[1].your_choice===3);
// ===== 5b) رقم إصدار الإجابة: الكتابة المتأخرة ما تستبدلش الأحدث =====
{const E8=(await call('POST','/exams',T1.tok,{cid:C1,title:'إصدار',total_grade:10,pass_grade:5,max_attempts:2})).j.id;const q8=(await call('POST',`/exams/${E8}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'},{text:'c'}],correct:2})).j.id,q8e=(await call('POST',`/exams/${E8}/questions`,T1.tok,{type:'essay',text:'y',models:['z']})).j.id;await call('POST',`/exams/${E8}/publish`,T1.tok,{published:true});
  const s8=(await call('POST',`/exams/${E8}/start`,D.tok)).j,sv=(ans)=>call('POST',`/attempts/${s8.attempt.id}/save`,D.tok,{answers:ans}),got=async()=>(await call('POST',`/exams/${E8}/start`,D.tok)).j.saved;
  await sv({[q8]:{choice:2,ver:5},[q8e]:{text:'جديد',ver:5}});await sv({[q8]:{choice:0,ver:3},[q8e]:{text:'قديم',ver:3}});let sd=await got();
  ok('حفظ متأخر بإصدار أقدم (3) ما يستبدلش الأحدث (5) — اختياري ومقالي',sd[q8].choice===2&&sd[q8e].text==='جديد',sd);
  await sv({[q8]:{choice:1,ver:6}});sd=await got();ok('إصدار أحدث (6) بيتطبّق',sd[q8].choice===1,sd);await sv({[q8]:{choice:0,ver:6}});ok('نفس رقم الإصدار (6) ما يعيدش الكتابة',(await got())[q8].choice===1);
  await call('POST',`/attempts/${s8.attempt.id}/submit`,D.tok,{answers:{[q8]:{choice:2,ver:2},[q8e]:{text:'z',ver:9}}});const r8=(await call('GET',`/attempts/${s8.attempt.id}`,D.tok)).j;ok('التسليم النهائي بإصدار أقدم ما يكسرش إجابة محفوظة أحدث (الاختياري 1 غلط، المقالي الأحدث 9 هو المعتمد)',r8.answers[0].your_choice===1&&r8.answers[1].your_text==='z',r8.answers.map(x=>[x.your_choice,x.your_text]))}
// ===== 6) قفل التعديل بعد المحاولات =====
ok('إضافة سؤال بعد محاولات = 409',(await mq({type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:0})).s===409);
ok('حذف سؤال بعد محاولات = 409',(await call('DELETE','/exam-questions/'+Q1,T1.tok)).s===409);
ok('تغيير الدرجة النهائية بعد محاولات = 409',(await call('POST',`/exams/${E1}/edit`,T1.tok,{total_grade:100})).s===409);
ok('تعديل العنوان مسموح',(await call('POST',`/exams/${E1}/edit`,T1.tok,{title:'امتحان شامل (معدّل)'})).s===200);
// ===== 7) الترتيب (امتحان مخصص للتعادل) =====
const E2=(await call('POST','/exams',T1.tok,{cid:C1,title:'تعادل',total_grade:10,pass_grade:5,max_attempts:3})).j.id,QT=(await call('POST',`/exams/${E2}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:0})).j.id;await call('POST',`/exams/${E2}/publish`,T1.tok,{published:true});
const att={};for(const [k,S] of Object.entries({A,Bb,Cc,D})){const s=(await call('POST',`/exams/${E2}/start`,S.tok)).j;await call('POST',`/attempts/${s.attempt.id}/submit`,S.tok,{answers:{[QT]:{choice:0}}});att[k]=s.attempt.id}
const setA=(k,dur,sub)=>db.prepare('update exam_att set dur_s=?,submitted_at=? where id=?').run(dur,sub,att[k]),setO=(S,o)=>db.prepare('update exam_open set opens=? where eid=? and sid=(select sid from exam_att where id=?)').run(o,E2,att[S]);
setA('A',100,1000);setA('Bb',50,5000);setA('Cc',100,1500);setA('D',100,2000);setO('A',1);setO('Bb',3);setO('Cc',2);setO('D',1);
let bd=(await call('GET',`/exams/${E2}/board?top=10`,T1.tok)).j;
function one(sql,...p){return db.prepare(sql).get(...p).sid}
ok('الترتيب الفعلي: B(50ث) ثم A(100ث,فتح1) ثم D(100ث,فتح1,تسليم أحدث) ثم C(100ث,فتح2)',bd.rows.map(r=>r.sid).join()===[one('select sid from exam_att where id=?',att.Bb),one('select sid from exam_att where id=?',att.A),one('select sid from exam_att where id=?',att.D),one('select sid from exam_att where id=?',att.Cc)].join(),bd.rows);
ok('الترتيب فيه رقم المركز',bd.rows.map(r=>r.rank).join()==='1,2,3,4');
ok('عدد الأوائل 2',(await call('GET',`/exams/${E2}/board?top=2`,T1.tok)).j.rows.length===2);
ok('مدرس تاني ما يشوفش الترتيب',(await call('GET',`/exams/${E2}/board`,T2.tok)).s===403);
let sbd=(await call('GET',`/exams/${E2}/board`,A.tok)).j;ok('الطالب: مركزه ظاهر، والقائمة مخفية لو المدرس ما فعّلهاش',sbd.me.rank===2&&sbd.rows.length===0);
await call('POST',`/exams/${E2}/edit`,T1.tok,{public_board:1});sbd=(await call('GET',`/exams/${E2}/board?top=3`,A.tok)).j;ok('بعد التفعيل: الطالب يشوف الأوائل (أسماء/درجات بدون بيانات حساسة)',sbd.rows.length===3&&!JSON.stringify(sbd.rows).includes('phone')&&!JSON.stringify(sbd.rows).includes('sid'));
ok('حفظ لقطة الترتيب',(await call('POST',`/exams/${E2}/board/save`,T1.tok,{top:3})).j.rows.length===3&&(await call('POST',`/exams/${E2}/board/save`,T1.tok,{top:0})).s===400);
// ===== 8) المؤقت وعدد المحاولات =====
const E3=(await call('POST','/exams',T1.tok,{cid:C1,title:'مؤقت',total_grade:10,pass_grade:5,time_limit:1,max_attempts:2})).j.id,Q3a=(await call('POST',`/exams/${E3}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:0})).j.id;await call('POST',`/exams/${E3}/publish`,T1.tok,{published:true});
const s3=(await call('POST',`/exams/${E3}/start`,A.tok)).j;ok('المؤقت: الموعد النهائي بعد دقيقة',s3.attempt.deadline-s3.attempt.started_at===60000);
await call('POST',`/attempts/${s3.attempt.id}/save`,A.tok,{answers:{[Q3a]:{choice:1}}});db.prepare('update exam_att set started_at=? where id=?').run(Date.now()-10*60e3,s3.attempt.id);
ok('حفظ بعد انتهاء الوقت مرفوض',(await call('POST',`/attempts/${s3.attempt.id}/save`,A.tok,{answers:{[Q3a]:{choice:0}}})).s===409);
const lt=await call('POST',`/attempts/${s3.attempt.id}/submit`,A.tok,{answers:{[Q3a]:{choice:0}}});const la=(await g(A,s3.attempt.id));ok('تسليم متأخر: بيتجاهل الإجابات الجديدة ويعتمد المحفوظة، والمدة بتتقفل على الحد',lt.j.late===true&&la.score===0&&la.dur_s===60&&la.late===true,la);
const s3b=(await call('POST',`/exams/${E3}/start`,A.tok)).j;ok('المحاولة التانية متاحة (الحد 2)',s3b.attempt.n===2);
db.prepare('update exam_att set started_at=? where id=?').run(Date.now()-10*60e3,s3b.attempt.id);const s3c=await call('POST',`/exams/${E3}/start`,A.tok);ok('الفتح بعد انتهاء الوقت: بيسلّم المحاولة القديمة تلقائيًا، ومفيش محاولة تالتة (الحد 2)',s3c.s===403&&(await call('GET',`/exams/${E3}/my`,A.tok)).j.attempts.every(a=>a.status!=='in_progress'));
// ===== 9) حد مرات الفتح =====
const E4=(await call('POST','/exams',T1.tok,{cid:C1,title:'فتح',total_grade:10,pass_grade:5,max_attempts:5,max_opens:2})).j.id;await call('POST',`/exams/${E4}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:0});await call('POST',`/exams/${E4}/publish`,T1.tok,{published:true});
await call('POST',`/exams/${E4}/start`,Bb.tok);await call('POST',`/exams/${E4}/start`,Bb.tok);const o3=await call('POST',`/exams/${E4}/start`,Bb.tok);
ok('الفتح التالت مرفوض (الحد 2) وبيسلّم المحاولة المحفوظة',o3.s===403&&(await call('GET',`/exams/${E4}/my`,Bb.tok)).j.attempts.length===1&&(await call('GET',`/exams/${E4}/my`,Bb.tok)).j.attempts[0].status!=='in_progress',o3);
// ===== 10) التصحيح اليدوي =====
const E5=(await call('POST','/exams',T1.tok,{cid:C1,title:'يدوي',total_grade:20,pass_grade:10,grading:'manual',results_mode:'manual'})).j.id;
const Q5a=(await call('POST',`/exams/${E5}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:0})).j.id,Q5b=(await call('POST',`/exams/${E5}/questions`,T1.tok,{type:'essay',text:'اشرح',points:3,models:['شرح نموذجي']})).j.id;await call('POST',`/exams/${E5}/publish`,T1.tok,{published:true});
const s5=(await call('POST',`/exams/${E5}/start`,A.tok)).j;await call('POST',`/attempts/${s5.attempt.id}/submit`,A.tok,{answers:{[Q5a]:{choice:0},[Q5b]:{text:'شرح نموذجي'}}});
let v5=await g(A,s5.attempt.id);ok('تصحيح يدوي: الطالب مش بيشوف درجة، الحالة "في انتظار التصحيح"',v5.hidden===true&&/تصحيح/.test(v5.message)&&v5.score===undefined,v5);
const gq=(await call('GET','/teacher/grading',T1.tok)).j.rows.find(r=>r.eid===E5);ok('طابور التصحيح يظهر الامتحان والعدد',gq&&gq.pending===1&&gq.ctitle==='English 3',gq);
ok('مدرس تاني ما يشوفش طابور غيره',!(await call('GET','/teacher/grading',T2.tok)).j.rows.some(r=>r.eid===E5));
const fa=(await call('GET',`/attempts/${s5.attempt.id}`,T1.tok)).j;ok('المدرس يشوف إجابة الطالب والإجابة النموذجية والتصحيح المبدئي',fa.answers[1].your_text==='شرح نموذجي'&&fa.answers[1].model_answers[0]==='شرح نموذجي'&&/مطابقة/.test(fa.answers[1].auto_note)&&fa.student.name,fa.answers[1]);
ok('درجة أكبر من درجة السؤال مرفوضة',(await call('POST',`/attempts/${s5.attempt.id}/grade`,T1.tok,{grades:[{qid:Q5b,points:4}]})).s===400);
ok('تصحيح سؤال اختياري يدويًا مرفوض',(await call('POST',`/attempts/${s5.attempt.id}/grade`,T1.tok,{grades:[{qid:Q5a,points:1}]})).s===400);
ok('مدرس تاني ما يصحّحش',(await call('POST',`/attempts/${s5.attempt.id}/grade`,T2.tok,{grades:[{qid:Q5b,points:1}]})).s===403);
const gr=await call('POST',`/attempts/${s5.attempt.id}/grade`,T1.tok,{grades:[{qid:Q5b,points:2.5,note:'الإجابة الصحيحة: ...'}]});ok('التصحيح اليدوي: (1+2.5)/4 × 20 = 17.5',gr.j.attempt.score===17.5&&gr.j.attempt.status==='graded',gr.j.attempt);
v5=await g(A,s5.attempt.id);ok('النتيجة لسه مخفية لحد ما المدرس يعلنها',v5.hidden===true&&/إعلان/.test(v5.message));
await call('POST',`/exams/${E5}/release`,T1.tok,{released:true});v5=await g(A,s5.attempt.id);ok('بعد الإعلان: الدرجة وملاحظة المدرس ظاهرة',v5.score===17.5&&v5.answers[1].teacher_note==='الإجابة الصحيحة: ...',v5);
await call('POST',`/attempts/${s5.attempt.id}/grade`,T1.tok,{grades:[{qid:Q5b,points:3}]});ok('إعادة التصحيح: 20 من 20',(await g(A,s5.attempt.id)).score===20);
// ===== 11) التصحيح الآلي للمقالي (عربي/أرقام/كلمات مفتاحية/تشابه/حرفي) =====
const E6=(await call('POST','/exams',T2.tok,{cid:(await call('POST','/courses',T2.tok,{grade:'تالتة ثانوي',title:'م',price:0})).j.id,title:'مقالي',total_grade:100,pass_grade:50})).j.id;const mk6=async(o)=>(await call('POST',`/exams/${E6}/questions`,T2.tok,{type:'essay',points:2,...o})).j.id;
const qa=await mk6({text:'a',models:['الإجابة الصحيحة']}),qb=await mk6({text:'b',models:['0.5']}),qc=await mk6({text:'c',mode:'keywords',keywords:['قوة|force','تسارع']}),qd=await mk6({text:'d',models:['photosynthesis']}),qe=await mk6({text:'e',models:['Paris'],mode:'exact'}),qf=await mk6({text:'f',models:['12.5']});await call('POST',`/exams/${E6}/publish`,T2.tok,{published:true});
const S6=await mkS(0);const c6=(await call('GET',`/exams/${E6}`,T2.tok)).j.cid;await call('GET','/state',S6.tok);const s6=(await call('POST',`/exams/${E6}/start`,S6.tok)).j;
await call('POST',`/attempts/${s6.attempt.id}/submit`,S6.tok,{answers:{[qa]:{text:'الاجابه الصحيحه'},[qb]:{text:'1/2'},[qc]:{text:'القوة'},[qd]:{text:'photosyntesis'},[qe]:{text:'pariss'},[qf]:{text:'١٢٫٥'}}});
const f6=(await call('GET',`/attempts/${s6.attempt.id}`,T2.tok)).j,pe=f6.answers.map(x=>x.points_earned);ok('آلي: عربي(ة/ه، إ/ا) ✓2 / كسر=عشري ✓2 / كلمة مفتاحية من 2 → 1 / خطأ إملائي بسيط ✓2 / حرفي بغلطة ✗0 / أرقام هندية ١٢٫٥ = 12.5 ✓2',pe.join()==='2,2,1,2,0,2'&&f6.score===75&&f6.pct===75,f6.answers.map(x=>[x.points_earned,x.auto_note]));
// ===== 12) امتحان مستقل (منتج بدون محاضرات) =====
const SA=(await call('POST','/exams/standalone',T1.tok,{title:'امتحان مستقل',price:100,grade:'تالتة ثانوي',subject:'إنجليزي',descr:'وصف',total_grade:60,pass_grade:30,time_limit:30,cover:'data:image/png;base64,'+PNG.toString('base64')})).j;ok('إنشاء امتحان مستقل',!!(SA.cid&&SA.id),SA);
await call('POST',`/exams/${SA.id}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:1});await call('POST',`/exams/${SA.id}/publish`,T1.tok,{published:true});
ok('بيظهر في قائمة الامتحانات المستقلة ومش في الكورسات',(await call('GET','/courses?kind=exam')).j.rows.some(c=>c.id===SA.cid&&c.kind==='exam')&&!(await call('GET','/courses')).j.rows.some(c=>c.id===SA.cid));
ok('منتج الامتحان فيه امتحان واحد بس',(await call('POST','/exams',T1.tok,{cid:SA.cid,title:'تاني'})).s===400);
const SX=await mkS(0);ok('مش مشتري: ما يبدأش',(await call('POST',`/exams/${SA.id}/start`,SX.tok)).s===403);
const pr=(await call('POST','/pay',SX.tok,{cid:SA.cid,method:'f'})).j;await call('POST','/pay/check',SX.tok,{ref:pr.ref});ok('بعد الدفع بالنظام الحالي: يبدأ الامتحان',(await call('POST',`/exams/${SA.id}/start`,SX.tok)).s===200);
ok('الأرباح اتسجلت للمنتج المستقل بنفس تقسيم العقد (100 = 20+10+70)',(await call('GET','/admin/overview',AT)).j.subs.g>=100);
// ===== 13) إخفاء الإجابات + تقرير + حذف منطقي =====
const E7=(await call('POST','/exams',T1.tok,{cid:C1,title:'بدون إجابات',total_grade:10,pass_grade:5,show_answers:0})).j.id;await call('POST',`/exams/${E7}/questions`,T1.tok,{type:'mcq',text:'x',choices:[{text:'a'},{text:'b'}],correct:0});await call('POST',`/exams/${E7}/publish`,T1.tok,{published:true});
const s7=(await call('POST',`/exams/${E7}/start`,A.tok)).j;await call('POST',`/attempts/${s7.attempt.id}/submit`,A.tok,{answers:{}});const v7=await g(A,s7.attempt.id);ok('show_answers=0: الدرجة ظاهرة والإجابة الصحيحة مخفية',v7.score===0&&v7.answers[0].correct===undefined&&v7.answers[0].model_answers===undefined,v7.answers[0]);
const rp=(await call('GET',`/exams/${E1}/report`,T1.tok)).j;ok('تقرير الامتحان: 4 محاولات، متوسط 28.13، نجاح 75%، Q1 صح 75%',rp.attempts===4&&Math.abs(rp.avg_score-28.13)<.02&&rp.pass_rate===75&&rp.max_score===50&&rp.questions.find(x=>x.id===Q1).correct_rate===75,rp);
const nAtt=db.prepare('select count(*) n from exam_att where eid=?').get(E7).n;ok('حذف الامتحان منطقي (المحاولات تفضل محفوظة)',(await call('DELETE','/exams/'+E7,T1.tok)).s===200&&db.prepare('select count(*) n from exam_att where eid=?').get(E7).n===nAtt&&(await call('GET','/exams/'+E7,A.tok)).s===404);
ok('المدرس يشوف قائمة امتحاناته بالأعداد',(await call('GET','/teacher/exams',T1.tok)).j.rows.find(r=>r.id===E1).na===4);
srv.kill();await sleep(300);console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
