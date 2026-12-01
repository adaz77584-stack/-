// اختبارات الإصلاحات: node tests/fixes.test.mjs  (بيشغّل سيرفر مؤقت على 3140)
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';import http from 'node:http';import fs from 'node:fs';
const PORT=3140,B=`http://127.0.0.1:${PORT}/api`;let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x));if(!c)fails++};
for(const f of ['/tmp/fx.db','/tmp/fx.db-wal','/tmp/fx.db-shm','/tmp/fx.db.key'])try{fs.unlinkSync(f)}catch{}
const srv=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT),DB_FILE:'/tmp/fx.db',ADMIN_PASS:'adminpass99',DEMO_FAWRY:'1',RATE_LIMIT:'1000'},stdio:'ignore'});await sleep(1500);
const call=async(m,p,t,b)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b&&m!=='GET'?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const AT=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;
const T=(await call('POST','/admin/teachers',AT,{name:'م',subject:'ع',pct:20})).j,TT=(await call('POST','/login',0,{role:'teacher',slug:T.slug,pass:T.pass})).j.token;
const C=(await call('POST','/courses',TT,{grade:'تالتة ثانوي',title:'ك',price:100})).j.id;
await call('POST','/register',0,{name:'ا ب ج د',phone:'01011111111',nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});
const sid=(await call('GET','/admin/students?status=pending',AT)).j.rows[0].id;await call('POST','/admin/students/'+sid+'/status',AT,{status:'approved'});
const ST=(await call('POST','/login',0,{role:'student',phone:'01011111111',pass:'secret12'})).j.token;
// 1) تغيير السعر بعد إنشاء طلب الدفع ما يغيّرش الأرباح المسجلة
const pay=(await call('POST','/pay',ST,{cid:C,method:'f'})).j;ok('طلب دفع فوري اتعمل',!!pay.ref,pay);
await call('POST','/courses/'+C+'/edit',TT,{price:500,title:'ك',grade:'تالتة ثانوي'});
ok('بعد تعديل السعر الطالب لسه مش مشترك',(await call('GET','/state',ST)).j.subs.length===0);
ok('تأكيد الدفع نجح',(await call('POST','/pay/check',ST,{ref:pay.ref})).j.paid===true);
const ov=(await call('GET','/admin/overview',AT)).j.subs;ok('الأرباح اتسجلت بمبلغ الطلب (100) مش السعر الجديد (500)',ov.g===100&&ov.a===20&&ov.f===10&&ov.t===70,ov);
ok('إشعار/تأكيد مكرر ما يسجلش مرتين',(await call('POST','/pay/check',ST,{ref:pay.ref})).j.paid===true&&(await call('GET','/admin/overview',AT)).j.subs.n===1);
// 2) نسبة الخدمة
ok('نسبة خدمة 85 + مدرس 20 مرفوضة',(await call('POST','/admin/settings',AT,{fee:85})).s===400);
ok('نسبة خدمة 70 + مدرس 20 مقبولة',(await call('POST','/admin/settings',AT,{fee:70})).s===200);await call('POST','/admin/settings',AT,{fee:10});
// 3) حماية سجل الأرباح من الحذف
ok('حذف كورس عليه مشتركين مرفوض (409)',(await call('DELETE','/courses/'+C,TT)).s===409);
ok('حذف مدرس عنده مشتركين مرفوض (409)',(await call('DELETE','/admin/teachers/'+T.id,AT)).s===409);
ok('الاشتراك لسه موجود بعد محاولة الحذف',(await call('GET','/state',ST)).j.subs.includes(C));
// 4) الحروف العربية ما تتلفش لو الـchunk اتقطع في نص الحرف
const bio='عربي '.repeat(200).trim(),body=Buffer.from(JSON.stringify({bio,lock:0})),cut=body.indexOf(Buffer.from('ع'))+1;
await new Promise((res,rej)=>{const r=http.request({host:'127.0.0.1',port:PORT,path:'/api/teachers/'+T.id+'/profile',method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+TT,'content-length':body.length}},x=>{x.resume();x.on('end',res)});r.on('error',rej);r.write(body.subarray(0,cut));setTimeout(()=>r.end(body.subarray(cut)),150)});
ok('نص عربي اتقطع في نص الحرف اتحفظ سليم',(await call('GET','/teachers/'+T.id)).j.bio===bio);
// 5) الصور: نسخة + ETag
const px='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
await call('POST','/teachers/'+T.id+'/profile',TT,{photo:px,bio:'x'});const pv=(await call('GET','/teachers/'+T.id)).j.pv;
const r1=await fetch(`http://127.0.0.1:${PORT}/img/t/${T.id}`);ok('الصورة بتتعرض 200 image/png',r1.status===200&&r1.headers.get('content-type')==='image/png');
const r2=await fetch(`http://127.0.0.1:${PORT}/img/t/${T.id}`,{headers:{'if-none-match':r1.headers.get('etag')}});ok('ETag بيرجّع 304',r2.status===304);
await call('POST','/teachers/'+T.id+'/profile',TT,{photo:px.replace('iVBOR','iVBOR'),bio:'y'});
srv.kill();await sleep(300);console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
