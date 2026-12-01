// اختبارات الدفع: Webhook موقّع، مطابقة، تكرار، استرداد، سجل مالي، إدارة مالية:  node tests/payments.test.mjs
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';import http from 'node:http';import fs from 'node:fs';import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';
const PORT=3200,MOCK=3201,B=`http://127.0.0.1:${PORT}/api`;let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x)?.slice(0,320));if(!c)fails++};
const sha=s=>crypto.createHash('sha256').update(s).digest('hex'),two=n=>Number(n).toFixed(2);
for(const f of ['/tmp/pm.db','/tmp/pm.db-wal','/tmp/pm.db-shm','/tmp/pm.db.key'])try{fs.unlinkSync(f)}catch{}
// ---- فوري وهمي ----
const KEY='platkey',CODE='PLAT',orders={},refunds=[],charges=[];let down=false,refundMode='ok';
const mock=http.createServer((req,res)=>{const u=new URL(req.url,'http://x'),j=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o))};
  if(down){res.destroy();return}
  if(req.method==='POST'){let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{const b=JSON.parse(raw||'{}');
    if(u.pathname.endsWith('/payments/charge')){if(b.merchantCode!==CODE||b.signature!==sha(b.merchantCode+b.merchantRefNum+''+'PAYATFAWRY'+b.amount+KEY))return j({statusCode:400,statusDescription:'bad signature'});
      charges.push(b);orders[b.merchantRefNum]={amount:+b.amount,status:'UNPAID',paidAmount:null,currency:'EGP',fawryRef:'FR'+b.merchantRefNum};return j({statusCode:200,referenceNumber:'FR'+b.merchantRefNum})}
    if(u.pathname.endsWith('/payments/refund')){if(b.merchantCode!==CODE||b.signature!==sha(b.merchantCode+b.referenceNumber+two(b.refundAmount)+b.reason+KEY))return j({statusCode:400,statusDescription:'bad refund signature'});
      const o=Object.values(orders).find(x=>x.fawryRef===b.referenceNumber);if(!o||refundMode==='reject')return j({statusCode:400,statusDescription:'refund rejected'});refunds.push(b);
      if(refundMode==='ok')o.status=b.refundAmount>=o.amount-0.001?'REFUNDED':'PARTIAL_REFUNDED';return j({statusCode:200,statusDescription:'Operation done successfully'})}
    return j({ok:1})});return}
  if(u.pathname.endsWith('/payments/status/v2')){const code=u.searchParams.get('merchantCode'),ref=u.searchParams.get('merchantRefNumber');if(code!==CODE||u.searchParams.get('signature')!==sha(code+ref+KEY))return j({statusCode:9999,statusDescription:'bad signature'});
    const o=orders[ref];return o?j({statusCode:200,merchantRefNumber:ref,paymentStatus:o.status,paymentAmount:o.paidAmount??o.amount,currencyCode:o.currency,fawryRefNumber:o.fawryRef}):j({statusCode:9999,statusDescription:'order not found'})}
  j({ok:1})});await new Promise(r=>mock.listen(MOCK,'127.0.0.1',r));
const MB=`http://127.0.0.1:${MOCK}/fawrystaging`;let srv;
const start=async()=>{srv=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT),DB_FILE:'/tmp/pm.db',ADMIN_PASS:'adminpass99',ALLOW_PRIVATE_URLS:'1',RATE_LIMIT:'100000'},stdio:'ignore'});await sleep(1500)};
await start();process.on('exit',()=>{try{srv.kill()}catch{}});process.on('uncaughtException',e=>{console.log('CRASH',e.message);process.exit(1)});
const call=async(m,p,t,b)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b&&m!=='GET'?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const hook=async(b,{key=KEY,sign=true}={})=>{const full={paymentMethod:'PAYATFAWRY',paymentRefrenceNumber:'PR1',orderAmount:b.paymentAmount,orderStatus:'PAID',...b};full.fawryRefNumber=full.fawryRefNumber??'FR'+full.merchantRefNumber;
  if(sign)full.messageSignature=sha(full.fawryRefNumber+full.merchantRefNumber+two(full.paymentAmount)+two(full.orderAmount)+full.orderStatus+full.paymentMethod+full.paymentRefrenceNumber+key);
  const r=await fetch(`http://127.0.0.1:${PORT}/api/webhooks/fawry`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(full)});return{s:r.status,j:await r.json().catch(()=>({}))}};
const D=()=>{const d=new DatabaseSync('/tmp/pm.db');d.exec('PRAGMA busy_timeout=5000');return d};let db=D();
const AT=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;
ok('ضبط فوري (Sandbox وهمي) من لوحة المدير',(await call('POST','/admin/integrations/fawry',AT,{enabled:true,cfg:{merchant_code:CODE,secure_key:KEY,base:MB}})).s===200);
const T=(await call('POST','/admin/teachers',AT,{name:'م',subject:'ك',pct:20})).j,TT=(await call('POST','/login',0,{role:'teacher',slug:T.slug,pass:T.pass})).j.token;
const C=(await call('POST','/courses',TT,{grade:'تالتة ثانوي',title:'كيمياء',price:100})).j.id;
let n=0;const mkS=async()=>{n++;const ph='0101'+String(3000000+n);await call('POST','/register',0,{name:'طالب رقم '+n+' اختبار',phone:ph,nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});
  for(const s of (await call('GET','/admin/students?status=pending&limit=100',AT)).j.rows)await call('POST','/admin/students/'+s.id+'/status',AT,{status:'approved'});return{tok:(await call('POST','/login',0,{role:'student',phone:ph,pass:'secret12'})).j.token}};
const order=async(S,cid=C)=>(await call('POST','/pay',S.tok,{cid,method:'f'})).j;const subs=(cid=C)=>db.prepare('select count(*) n from subs where cid=?').get(cid).n;
const subOf=async(S,cid=C)=>(await call('GET','/course/'+cid,S.tok)).j.course.subscribed;
const [A,Bs,Cs,Ds,Es,Fs,Gs,Hs,Is]=[await mkS(),await mkS(),await mkS(),await mkS(),await mkS(),await mkS(),await mkS(),await mkS(),await mkS()];
// ===== 1) إعدادات البوابة =====
const g0=(await call('GET','/admin/gateway',AT)).j;ok('الافتراضي 10 أيام والبيئة Sandbox والـWebhook مسجّل',g0.expiry_days===10&&g0.env==='sandbox'&&g0.enabled===true&&g0.callback_path==='/api/webhooks/fawry'&&!JSON.stringify(g0).includes(KEY),g0);
for(const x of [0,31,1.5,'x'])ok('صلاحية '+x+' مرفوضة',(await call('POST','/admin/gateway',AT,{expiry_days:x,refund_window_days:14})).s===400);ok('مدة استرداد -1 مرفوضة',(await call('POST','/admin/gateway',AT,{expiry_days:10,refund_window_days:-1})).s===400);
ok('الطالب/المدرس ما يدخلوش إعدادات البوابة',(await call('GET','/admin/gateway',A.tok)).s===403&&(await call('POST','/admin/gateway',TT,{expiry_days:5,refund_window_days:5})).s===403);
ok('اختبار الاتصال ينجح ويتسجّل تاريخه',(await call('POST','/admin/gateway/test',AT)).j.ok===true&&(await call('GET','/admin/gateway',AT)).j.last_test?.ok===true);
// ===== 2) إنشاء الطلب والصلاحية =====
const oA=await order(A);const o10=charges.at(-1);ok('طلب فوري: المبلغ من القاعدة، والرقم المرجعي ظاهر',oA.amount===100&&oA.fref==='FR'+oA.ref&&o10.amount==='100.00',oA);
ok('صلاحية الرقم 10 أيام (في الطلب لفوري وفي القاعدة)',Math.abs(o10.paymentExpiry-(Date.now()+10*864e5))<120e3&&Math.abs(oA.expires_at-o10.paymentExpiry)<2000,[o10.paymentExpiry,oA.expires_at]);
await call('POST','/admin/gateway',AT,{expiry_days:3,refund_window_days:14});const oB=await order(Bs);ok('المدير غيّر الصلاحية لـ3 أيام → الطلب الجديد 3 أيام',Math.abs(charges.at(-1).paymentExpiry-(Date.now()+3*864e5))<120e3);
await call('POST','/admin/gateway',AT,{expiry_days:10,refund_window_days:14});
const mp=(await call('GET','/me/payments',A.tok)).j;const rowA=mp.rows.find(r=>r.ref===oA.ref);ok('صفحة حالة الدفع للطالب: معلّق + الرقم + المبلغ + الانتهاء + غير مفعّل',rowA.status==='pending'&&rowA.fref===oA.fref&&rowA.amount===100&&rowA.expires_at>Date.now()&&rowA.activated===false&&rowA.course==='كيمياء',rowA);
ok('الطالب ما يشوفش دفعات غيره',!(await call('GET','/me/payments',Bs.tok)).j.rows.some(r=>r.ref===oA.ref));
ok('قبل الدفع: الكورس مقفول',(await subOf(A))===false&&subs()===0);
{const r=await call('POST','/pay/check',Bs.tok,{ref:oA.ref});ok('طالب تاني ما يأكّدش دفعة غيره (مرفوض)',r.s>=400&&r.j.paid!==true,r)}
// ===== 3) Webhook: توقيع =====
const pay=(ref,amt=100,x={})=>({merchantRefNumber:ref,paymentAmount:amt,...x});
const e1=await hook(pay(oA.ref),{sign:false});ok('بدون توقيع → 401',e1.s===401);
const e2=await hook(pay(oA.ref),{key:'wrongkey'});ok('توقيع بمفتاح غلط → 401',e2.s===401);
const sigBody={...pay(oA.ref,100),paymentMethod:'PAYATFAWRY',paymentRefrenceNumber:'PR1',orderAmount:100,orderStatus:'PAID',fawryRefNumber:'FR'+oA.ref};sigBody.messageSignature=sha(sigBody.fawryRefNumber+sigBody.merchantRefNumber+'100.00'+'100.00'+'PAID'+'PAYATFAWRY'+'PR1'+KEY);sigBody.paymentAmount=1;sigBody.orderAmount=1;
const e3=await fetch(`http://127.0.0.1:${PORT}/api/webhooks/fawry`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(sigBody)});ok('تعديل المبلغ بعد التوقيع → 401',e3.status===401);
ok('الثلاث محاولات ما فعّلوش حاجة وبيتسجّلوا في سجل الأحداث',(await subOf(A))===false&&subs()===0&&db.prepare("select coalesce(sum(count),0) n from payment_events where outcome='bad_signature'").get().n>=3);
// ===== 4) إشعار موقّع لكن فوري بيقول غير مدفوع =====
const e4=await hook(pay(oA.ref));ok('إشعار موقّع "PAID" لكن فوري (الاستعلام المباشر) بيقول UNPAID → ما يتفعّلش',e4.s===200&&e4.j.paid===false&&(await subOf(A))===false&&subs()===0,e4);
// ===== 5) دفع ناجح =====
orders[oA.ref].status='PAID';const e5=await hook(pay(oA.ref));ok('إشعار موقّع + تأكيد فوري → تفعيل تلقائي',e5.s===200&&e5.j.paid===true&&(await subOf(A))===true&&subs()===1,e5);
const pr=db.prepare('select * from payments where ref=?').get(oA.ref);ok('تسجيل وقت الدفع ووقت التفعيل ومرجع فوري',pr.status==='paid'&&pr.paid_ts>0&&pr.activated_ts>=pr.paid_ts&&pr.fawry_ref==='FR'+oA.ref,pr);
const sale=db.prepare("select * from ledger where kind='sale' and ref=?").get(oA.ref);ok('السجل المالي: 100 = 20 منصة + 10 خدمات + 70 مدرس',sale&&sale.gross===100&&sale.platform===20&&sale.service===10&&sale.teacher===70,sale);
ok('الطالب بيشوف "مدفوع ومفعّل" وزر الاسترداد متاح',await(async()=>{const r=(await call('GET','/me/payments',A.tok)).j.rows.find(x=>x.ref===oA.ref);return r.status==='paid'&&r.activated&&r.can_refund})());
// ===== 6) تكرار الإشعار =====
for(let i=0;i<9;i++)await hook(pay(oA.ref));await Promise.all(Array.from({length:10},()=>hook(pay(oA.ref))));
ok('19 إشعار مكرر: اشتراك واحد وقيد مالي واحد ودفعة واحدة',subs()===1&&db.prepare("select count(*) n from ledger where ref=? and kind='sale'").get(oA.ref).n===1&&db.prepare("select count(*) n from payments where ref=? and status='paid'").get(oA.ref).n===1);
const ev=db.prepare("select count,outcome from payment_events where ref=? and outcome in ('paid','not_confirmed') order by count desc limit 1").get(oA.ref);ok('الأحداث المتطابقة بتتجمّع في سطر واحد بعدّاد',ev&&ev.count>=15,ev);
// ===== 7) مبلغ/عملة/مرجع غير مطابق =====
const oC=await order(Cs);orders[oC.ref].status='PAID';orders[oC.ref].paidAmount=50;const e7=await hook(pay(oC.ref,50));
ok('إشعار بمبلغ مختلف (50 بدل 100) → مراجعة، مفيش تفعيل',e7.j.flagged===true&&(await subOf(Cs))===false&&db.prepare('select status from payments where ref=?').get(oC.ref).status==='under_review');
ok('تنبيه للمدير بالدفعة المحتاجة مراجعة',(await call('GET','/admin/alerts?limit=50',AT)).j.rows.some(a=>a.kind==='payment_review'&&a.msg.includes(oC.ref)));
const oD=await order(Ds);orders[oD.ref].status='PAID';orders[oD.ref].currency='USD';await call('POST','/pay/check',Ds.tok,{ref:oD.ref});ok('عملة غير EGP من فوري → مراجعة، مفيش تفعيل',(await subOf(Ds))===false&&db.prepare('select status from payments where ref=?').get(oD.ref).status==='under_review');
{const J=await mkS(),K=await mkS();const oJ=await order(J);orders[oJ.ref].status='PAID';orders[oJ.ref].paidAmount=60;await call('POST','/pay/check',J.tok,{ref:oJ.ref});
  ok('فوري (استعلام مباشر) بيقول مدفوع 60 بدل 100 → مراجعة، مفيش تفعيل',(await subOf(J))===false&&db.prepare('select status from payments where ref=?').get(oJ.ref).status==='under_review');
  const oK=await order(K);orders[oK.ref].status='PAID';orders[oK.ref].paidAmount=60;const wk=await hook(pay(oK.ref,100));
  ok('إشعار موقّع بالمبلغ الصحيح لكن فوري (الاستعلام) بيقول 60 → مراجعة، مفيش تفعيل',wk.s===200&&(await subOf(K))===false&&db.prepare('select status from payments where ref=?').get(oK.ref).status==='under_review',wk);
  db.prepare("update payments set status='expired' where ref in (?,?)").run(oJ.ref,oK.ref)}
const unk=await hook(pay('NOPE123456'));ok('مرجع مجهول → يتسجّل ويتجاهل بدون أثر',unk.s===200&&unk.j.ignored===true&&db.prepare("select count(*) n from payments where ref='NOPE123456'").get().n===0);
// ===== 8) مطابقة دورية =====
const oE=await order(Es);orders[oE.ref].status='PAID';ok('الطالب دفع وقفل التطبيق ومفيش Webhook: قبل المطابقة لسه مش مفعّل',(await subOf(Es))===false);
const rc=(await call('POST','/admin/gateway/reconcile',AT)).j;ok('المطابقة الدورية بتأكد من فوري وتفعّل تلقائيًا',(await subOf(Es))===true&&rc.paid>=1,rc);
const oF=await order(Fs);db.prepare('update payments set expires_at=?,last_check=NULL where ref=?').run(Date.now()-2*3600e3,oF.ref);const oG=await order(Gs);orders[oG.ref].status='EXPIRED';const oH=await order(Hs);
await call('POST','/admin/gateway/reconcile',AT);const stOf=r=>db.prepare('select status from payments where ref=?').get(r).status;
ok('انتهى الرقم (فوري EXPIRED) → Expired',stOf(oG.ref)==='expired');ok('عدّى الانتهاء + ساعة ومفيش دفع → Expired',stOf(oF.ref)==='expired');ok('رقم صالح لسه → يفضل Pending',stOf(oH.ref)==='pending'&&(await subOf(Hs))===false);
ok('بعد الانتهاء: الكورس مقفول',(await subOf(Fs))===false);
// ===== 9) انقطاع الاتصال والخادم =====
const oI=await order(Is);orders[oI.ref].status='PAID';down=true;db.prepare('update payments set last_check=NULL where ref=?').run(oI.ref);
const wd=await hook(pay(oI.ref));ok('فوري واقف: الإشعار الموقّع بيتردّ بـ503 عشان فوري يعيد الإرسال، مفيش تفعيل',wd.s===503&&(await subOf(Is))===false,wd);
await call('POST','/admin/gateway/reconcile',AT);ok('المطابقة والاتصال مقطوع: يفضل Pending والملاحظة "تعذّر الاتصال" وسجل الأخطاء فيه status_error',stOf(oI.ref)==='pending'&&db.prepare('select note from payments where ref=?').get(oI.ref).note.startsWith('تعذّر')&&db.prepare("select count(*) n from gw_log where kind='status_error'").get().n>=1);
srv.kill();await sleep(500);db.close();await start();db=D();ok('بعد إعادة تشغيل الخادم: الطلب المعلّق لسه موجود',stOf(oI.ref)==='pending');
const AT2=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;down=false;db.prepare('update payments set last_check=NULL where ref=?').run(oI.ref);await call('POST','/admin/gateway/reconcile',AT2);ok('رجع الاتصال + المطابقة: التفعيل تلقائي',(await subOf(Is))===true&&stOf(oI.ref)==='paid');
// ===== 10) السجل المالي ثابت =====
let thrown=0;for(const sql of ["update ledger set gross=1","delete from ledger"])try{db.exec(sql)}catch(e){if(/غير قابل/.test(e.message))thrown++}ok('السجل المالي: التعديل والحذف مرفوضين من القاعدة نفسها',thrown===2);
// ===== 11) الاسترداد =====
const pol=(await call('GET','/refund-policy')).j;ok('سياسة الاسترداد معلنة (14 يوم)',pol.window_days===14&&pol.policy.length>20&&pol.revokes===true);
const rq=(b,S)=>call('POST','/refunds',S.tok,b);
ok('استرداد دفعة معلّقة مرفوض',(await rq({ref:oH.ref,reason:'سبب كافي'},Hs)).s===409);ok('استرداد دفعة غيرك 404',(await rq({ref:oA.ref,reason:'سبب كافي'},Bs)).s===404);ok('سبب قصير مرفوض',(await rq({ref:oA.ref,reason:'x'},A)).s===400);
db.prepare('update payments set paid_ts=? where ref=?').run(Date.now()-20*864e5,oE.ref);ok('خارج مدة الاسترداد مرفوض',(await rq({ref:oE.ref,reason:'سبب كافي'},Es)).s===409);
const r1=await rq({ref:oA.ref,reason:'غيّرت رأيي في الكورس'},A);ok('طلب استرداد صالح',r1.s===200&&r1.j.id>0,r1);ok('طلب مكرر لنفس الدفعة مرفوض',(await rq({ref:oA.ref,reason:'مرة تانية'},A)).s===409);
ok('الطالب/المدرس ما يقرروش على الاسترداد',(await call('POST','/admin/refunds/'+r1.j.id+'/decide',A.tok,{approve:true})).s===403&&(await call('POST','/admin/refunds/'+r1.j.id+'/decide',TT,{approve:true})).s===403);
refundMode='noconfirm';const d1=(await call('POST','/admin/refunds/'+r1.j.id+'/decide',AT,{approve:true,note:'موافق'})).j;
ok('فوري قبل الطلب لكن لسه ما أكّدش: الحالة "جاري" مش "تم"',d1.status==='processing'&&db.prepare('select status from payments where ref=?').get(oA.ref).status==='paid'&&(await subOf(A))===true,d1);
ok('طلب الاسترداد وصل لفوري بتوقيع صحيح ومبلغ 100.00',refunds.length===1&&refunds[0].referenceNumber==='FR'+oA.ref&&refunds[0].refundAmount===100);
ok('قرار تاني على نفس الطلب مرفوض (مفيش استرداد مزدوج)',(await call('POST','/admin/refunds/'+r1.j.id+'/decide',AT,{approve:true})).s===409&&refunds.length===1);
orders[oA.ref].status='REFUNDED';await call('POST','/admin/gateway/reconcile',AT);
ok('بعد تأكيد فوري: Refunded وصلاحية الكورس اتسحبت',db.prepare('select status from payments where ref=?').get(oA.ref).status==='refunded'&&(await subOf(A))===false);
const led=db.prepare("select kind,gross,platform,service,teacher from ledger where ref=?").all(oA.ref);const sm=k=>led.reduce((a,x)=>a+x[k],0);ok('السجل المالي: بيع + استرداد = صفر لكل الأطراف (من غير مسح أي سطر)',led.length===2&&['gross','platform','service','teacher'].every(k=>Math.abs(sm(k))<1e-9),led);
ok('الطالب بيشوف Refunded',(await call('GET','/me/payments',A.tok)).j.rows.find(r=>r.ref===oA.ref).status==='refunded');
// رفض
const oR=await order(Bs);orders[oR.ref].status='PAID';await hook(pay(oR.ref));const rj=(await rq({ref:oR.ref,reason:'مش عايزه'},Bs)).j.id;const dj=(await call('POST','/admin/refunds/'+rj+'/decide',AT,{approve:false,note:'خارج السياسة'})).j;ok('رفض الاسترداد: الدفعة والاشتراك زي ما هم',dj.status==='rejected'&&stOf(oR.ref)==='paid'&&(await subOf(Bs))===true);
// فشل من فوري
refundMode='reject';const oX=await order(Cs);orders[oX.ref].status='PAID';await hook(pay(oX.ref));const rx=(await rq({ref:oX.ref,reason:'سبب كافي'},Cs)).j.id;const dx=(await call('POST','/admin/refunds/'+rx+'/decide',AT,{approve:true})).j;
ok('فوري رفض الاسترداد: الحالة failed والدفعة والاشتراك سليمين',dx.status==='failed'&&stOf(oX.ref)==='paid'&&(await subOf(Cs))===true);
// جزئي
refundMode='ok';const oP=await order(Ds);orders[oP.ref].status='PAID';await hook(pay(oP.ref));const rpid=(await rq({ref:oP.ref,reason:'سبب كافي'},Ds)).j.id;
ok('مبلغ استرداد أكبر من المدفوع مرفوض',(await call('POST','/admin/refunds/'+rpid+'/decide',AT,{approve:true,amount:150})).s===400);
const dp=(await call('POST','/admin/refunds/'+rpid+'/decide',AT,{approve:true,amount:40})).j;const lp=db.prepare("select * from ledger where kind='refund' and ref=?").get(oP.ref);
ok('استرداد جزئي 40: Partially Refunded، الاشتراك لسه شغّال، والقيد -40 موزّع (-8/-4/-28)',dp.status==='refunded'&&stOf(oP.ref)==='partially_refunded'&&(await subOf(Ds))===true&&lp.gross===-40&&lp.platform===-8&&lp.service===-4&&lp.teacher===-28,[dp,lp]);
ok('الاسترداد الذاتي ما بيفتحش لدفعة اتردّت جزئيًا (حالتها مش paid)',(await rq({ref:oP.ref,reason:'تاني'},Ds)).s===409);
ok('قائمة الاستردادات للمدير',(await call('GET','/admin/refunds',AT)).j.rows.length===4&&(await call('GET','/admin/refunds?status=failed',AT)).j.rows.length===1);
// ===== 12) إدارة مالية =====
const fin=(await call('GET','/admin/finance',AT)).j;const conf=[oA,oE,oI,oR,oX,oP].map(()=>100).reduce((a,b)=>a+b,0);
ok('الإجمالي: مبيعات 600 − استردادات 140 = صافي 460',fin.totals.sales===conf&&fin.totals.refunds===140&&fin.totals.net===460&&fin.totals.n===6,fin.totals);
ok('نصيب المنصة 20% / الخدمات 10% / المدرس 70% من الصافي',fin.totals.platform===92&&fin.totals.service===46&&fin.totals.teacher===322,fin.totals);
ok('عدّادات الحالات: مدفوع/منتهي/مراجعة/معلّق/مسترد',fin.payments.paid.n===4&&fin.payments.expired.n===4&&fin.payments.under_review.n===2&&fin.payments.pending.n>=1&&fin.payments.refunded.n===1&&fin.payments.partially_refunded.n===1,fin.payments);
const today=new Date(Date.now()+2*3600e3).toISOString().slice(0,10);ok('المدفوعات اليومية والشهرية والسنوية',fin.daily[0].d===today&&fin.daily[0].sales===600&&fin.monthly[0].d===today.slice(0,7)&&fin.yearly[0].d===today.slice(0,4)&&fin.yearly[0].net===460,[fin.daily[0],fin.monthly[0]]);
const tx1=(await call('GET','/admin/finance/transactions?status=paid',AT)).j;ok('جدول العمليات بالفلتر: كل الأعمدة المطلوبة',tx1.total===4&&['ref','fref','amount','method','status','created','confirmed','student','teacher','course','active'].every(k=>k in tx1.rows[0]),tx1.rows[0]);
ok('البحث باسم الطالب',(await call('GET','/admin/finance/transactions?q='+encodeURIComponent('طالب رقم 1 '),AT)).j.total>=1&&(await call('GET','/admin/finance/transactions?q=zzzz',AT)).j.total===0);
const C2=(await call('POST','/courses',TT,{grade:'تالتة ثانوي',title:'=HYPERLINK("http://evil")',price:100})).j.id;await order(Fs,C2);const ex=(await call('GET','/admin/finance/export',AT)).j;
ok('تصدير CSV: عنوان + صفوف، ومحمي من حقن الصيغ (= في أول الخلية)',ex.csv.split('\r\n').length===ex.count+1&&ex.csv.includes('"\'=HYPERLINK')&&!ex.csv.includes(',"=HYPERLINK'),ex.csv.split('\r\n').slice(0,2));
ok('الإدارة المالية للمدير فقط',(await call('GET','/admin/finance',A.tok)).s===403&&(await call('GET','/admin/finance/export',TT)).s===403&&(await call('GET','/admin/finance/transactions',TT)).s===403);
// ===== 13) اشتراك المدرس بنفس نظام الـWebhook =====
const PL=(await call('POST','/admin/plans',AT,{name:'خطة',price:300,max_students:5})).j.id;const TS=(await call('POST','/admin/teachers',AT,{name:'مدرس اشتراك',subject:'ك',contract:'subscription',phone:'01012345678'})).j,TST=(await call('POST','/login',0,{role:'teacher',slug:TS.slug,pass:TS.pass})).j.token;
const sp=(await call('POST','/teacher/plan/subscribe',TST,{plan_id:PL})).j;orders[sp.ref].status='PAID';const w1=await hook(pay(sp.ref,300));const u1=(await call('GET','/teacher/plan',TST)).j.sub_until;await hook(pay(sp.ref,300));
ok('اشتراك المدرس بيتفعّل بإشعار موقّع مرة واحدة (تكرار الإشعار ما بيمدّش الاشتراك)',w1.j.paid===true&&u1>Date.now()&&(await call('GET','/teacher/plan',TST)).j.sub_until===u1);
ok('إشعار اشتراك مدرس بتوقيع غلط → 401',(await hook(pay(sp.ref,300),{key:'bad'})).s===401);
srv.kill();mock.close();await sleep(300);console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
