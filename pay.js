'use strict';
// الدفع: Webhook موقّع + سجل أحداث + مطابقة دورية + سجل مالي ثابت + استرداد + إدارة مالية
const crypto=require('node:crypto');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
module.exports=function install(X){
  const {db,on,one,run,q,tx,Err,bad,need,str,num,getS,setS,audit,INT,two,sha,r2,pageOf,admin,student,E,addCol,FAWRY,fcfg,fawryStatus,settle,applyFawryState,EXT,notify}=X;
  for(const [c,d] of [['expires_at','INTEGER'],['paid_ts','INTEGER'],['activated_ts','INTEGER'],['fawry_ref','TEXT'],['last_check','INTEGER'],['note','TEXT']])addCol('payments',c,d);
  db.exec(`CREATE INDEX IF NOT EXISTS i_pay_status ON payments(status,ts);
CREATE INDEX IF NOT EXISTS i_pay_sid ON payments(sid,ts);
CREATE TABLE IF NOT EXISTS payment_events(id INTEGER PRIMARY KEY AUTOINCREMENT,body_hash TEXT NOT NULL UNIQUE,ref TEXT,fawry_ref TEXT,order_status TEXT,amount REAL,sig_ok INTEGER,outcome TEXT,raw TEXT,count INTEGER DEFAULT 1,first_ts INTEGER,last_ts INTEGER);
CREATE INDEX IF NOT EXISTS i_pev_ref ON payment_events(ref);
CREATE TABLE IF NOT EXISTS gw_log(id INTEGER PRIMARY KEY AUTOINCREMENT,ts INTEGER,kind TEXT,ref TEXT,msg TEXT);
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY AUTOINCREMENT,ts INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('sale','refund')),sub_id INTEGER,ref TEXT,sid INTEGER,cid INTEGER,tid INTEGER,gross REAL NOT NULL,platform REAL NOT NULL,service REAL NOT NULL,teacher REAL NOT NULL,route TEXT,method TEXT,note TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS u_ledger_sale ON ledger(sub_id) WHERE kind='sale';
CREATE INDEX IF NOT EXISTS i_ledger_ts ON ledger(ts);
CREATE INDEX IF NOT EXISTS i_ledger_ref ON ledger(ref);
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'السجل المالي غير قابل للتعديل'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'السجل المالي غير قابل للحذف'); END;
CREATE TABLE IF NOT EXISTS refund_requests(id INTEGER PRIMARY KEY AUTOINCREMENT,pref TEXT NOT NULL,sid INTEGER NOT NULL,cid INTEGER NOT NULL,amount REAL NOT NULL,reason TEXT,status TEXT NOT NULL,ts INTEGER,decided_ts INTEGER,admin_note TEXT,fawry_resp TEXT,executed_ts INTEGER,last_check INTEGER);
CREATE INDEX IF NOT EXISTS i_refund_pref ON refund_requests(pref);
CREATE INDEX IF NOT EXISTS i_refund_status ON refund_requests(status);
INSERT INTO ledger(ts,kind,sub_id,ref,sid,cid,tid,gross,platform,service,teacher,route,method,note) SELECT s.ts,'sale',s.id,s.ref,s.sid,s.cid,c.tid,s.g,s.a,s.f,s.t,s.route,s.method,'backfill' FROM subs s JOIN courses c ON c.id=s.cid WHERE NOT EXISTS(SELECT 1 FROM ledger l WHERE l.sub_id=s.id AND l.kind='sale');`);
  const clean=m=>String(m||'').replace(/signature=[a-f0-9]+/gi,'signature=***').slice(0,300);
  const gwlog=(kind,ref,msg)=>{try{run('insert into gw_log(ts,kind,ref,msg) values(?,?,?,?)',Date.now(),kind,ref||null,clean(msg));run('delete from gw_log where id<(select max(id)-2000 from gw_log)')}catch{}};
  const DAY=864e5,alertA=(kind,msg)=>run('insert into alerts(ts,kind,tid,msg,seen) values(?,?,0,?,0)',Date.now(),kind,msg);
  const winDays=()=>{const d=getS('refund_window_days');return d===''||d==null||isNaN(+d)?14:Math.max(0,Math.min(365,Math.floor(+d)))};
  const revokes=()=>getS('refund_revokes')!=='0';
  const policy=()=>getS('refund_policy')||`يحق للطالب طلب استرداد قيمة الاشتراك خلال ${winDays()} يوم من تاريخ الدفع. الطلب بيتراجع من الإدارة، ولما يوافقوا بيتنفّذ الاسترداد من فوري ولا بيتعلّم "تم" إلا بعد تأكيد فوري. عند الاسترداد الكامل بتتسحب صلاحية الكورس. بعد انتهاء المدة، الاشتراك غير قابل للاسترداد.`;
  // ---------- Webhook: Server To Server Notification V2 ----------
  // التوقيع الرسمي: SHA-256( fawryRefNumber + merchantRefNum + paymentAmount(2dp) + orderAmount(2dp) + orderStatus + paymentMethod + paymentRefrenceNumber(لو موجود) + secureKey )
  const sigOf=(b,key)=>sha(String(b.fawryRefNumber??'')+String(b.merchantRefNumber??b.merchantRefNum??'')+two(b.paymentAmount)+two(b.orderAmount)+String(b.orderStatus??'')+String(b.paymentMethod??'')+String(b.paymentRefrenceNumber??b.paymentReferenceNumber??'')+key);
  const eq=(a,b)=>{a=String(a).toLowerCase();b=String(b);return a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b))};
  async function webhook(b,u,ctx){
    b=b&&typeof b==='object'?b:{};const raw=String(ctx.raw||'').slice(0,20000),hash=sha(raw||JSON.stringify(b)),ref=str(b.merchantRefNumber??b.merchantRefNum??'',40),os=String(b.orderStatus||'').toUpperCase();
    const log=(outcome,sig)=>run('insert into payment_events(body_hash,ref,fawry_ref,order_status,amount,sig_ok,outcome,raw,first_ts,last_ts) values(?,?,?,?,?,?,?,?,?,?) on conflict(body_hash) do update set count=count+1,last_ts=excluded.last_ts,outcome=excluded.outcome,sig_ok=excluded.sig_ok',hash,ref||null,String(b.fawryRefNumber||'').slice(0,40)||null,os||null,Number.isFinite(+b.paymentAmount)?+b.paymentAmount:null,sig,outcome,raw.slice(0,4000),Date.now(),Date.now());
    if(!ref){log('no_ref',null);throw bad('مرجع الطلب ناقص')}
    const p=one('select * from payments where ref=?',ref),tp=p?null:one('select * from tplan_pay where ref=?',ref);
    if(!p&&!tp){log('unknown_ref',null);return{ok:true,ignored:true}}
    const f=p&&p.mtid?EXT.tfcfg(p.mtid):fcfg();let sig=null;
    if(f.on){if(!eq(b.messageSignature||'',sigOf(b,f.key))){log('bad_signature',0);gwlog('bad_signature',ref,'إشعار بتوقيع غير صحيح');throw new Err(401,'توقيع غير صحيح')}sig=1}
    else if(!FAWRY.demo){log('no_key',null);throw new Err(503,'بوابة الدفع غير مفعّلة')}
    // مطابقة المبلغ من الإشعار الموقّع قبل أي حاجة
    if(p&&os==='PAID'){const bad1=Math.abs(+b.paymentAmount-p.amount)>=0.01||(b.orderAmount!=null&&Math.abs(+b.orderAmount-p.amount)>=0.01);
      if(bad1&&p.status!=='paid'){applyFawryState(p,{status:'PAID',amount:+b.paymentAmount});log('amount_mismatch',sig);return{ok:true,flagged:true}}}
    let paid=false;
    try{paid=p?await settle(ref):await EXT.settlePlan(ref)}catch(e){gwlog('webhook_error',ref,e.message);log('error',sig);throw new Err(503,'تعذّر التحقق الآن، أعد الإرسال')}
    if(!paid&&os==='PAID'&&p){const np=one('select note from payments where ref=?',ref);if(np?.note&&np.note.startsWith('تعذّر')){log('unverified',sig);throw new Err(503,'تعذّر التأكد من فوري الآن، أعد الإرسال')}}
    log(paid?'paid':'not_confirmed',sig);return{ok:true,paid}}
  on('POST','/api/webhooks/fawry',webhook);on('POST','/api/fawry/webhook',webhook);
  // ---------- مطابقة دورية للمعلّق ----------
  let running=false;
  async function reconcile(limit=40){if(running)return{skipped:true};running=true;const out={checked:0,paid:0,expired:0,errors:0,refunds:0};
    try{const rows=q("select ref from payments where status in ('pending','under_review') and method='fawry' and (last_check is null or last_check<?) order by coalesce(last_check,0) limit ?",Date.now()-120e3,limit);
      for(const r of rows){out.checked++;try{if(await settle(r.ref))out.paid++;else if(one("select 1 from payments where ref=? and status='expired'",r.ref))out.expired++}catch(e){out.errors++;gwlog('reconcile_error',r.ref,e.message)}await sleep(120)}
      for(const rr of q("select * from refund_requests where status='processing' limit 20")){try{if(await checkRefund(rr.id))out.refunds++}catch(e){gwlog('refund_check_error',rr.pref,e.message)}await sleep(120)}}
    finally{running=false}return out}
  setInterval(()=>reconcile().catch(()=>{}),5*60e3).unref();
  // ---------- الاسترداد ----------
  const OPEN=['requested','approved','processing'];
  const lastRefund=pref=>one('select * from refund_requests where pref=? order by id desc limit 1',pref);
  on('GET','/api/refund-policy',()=>({window_days:winDays(),policy:policy(),revokes:revokes()}));
  on('POST','/api/refunds',(b,u)=>{const s=student(u),p=one('select * from payments where ref=? and sid=?',str(b.ref,40),s.id);if(!p)throw new Err(404,'الدفعة غير موجودة');if(p.status!=='paid')throw new Err(409,'الاسترداد متاح للمدفوعات المؤكدة فقط');
    if(p.method!=='fawry'||(p.route||'platform')!=='platform')throw new Err(409,'الاسترداد التلقائي مش متاح للدفعة دي، تواصل مع الإدارة أو المدرس');
    const reason=str(b.reason,500);if(reason.length<3)throw bad('اكتب سبب طلب الاسترداد');if(Date.now()-(p.paid_ts||p.ts)>winDays()*DAY)throw new Err(409,`مدة الاسترداد (${winDays()} يوم) انتهت`);
    const last=lastRefund(p.ref);if(last&&OPEN.includes(last.status))throw new Err(409,'فيه طلب استرداد جاري لنفس الدفعة');
    const id=Number(run("insert into refund_requests(pref,sid,cid,amount,reason,status,ts) values(?,?,?,?,?,'requested',?)",p.ref,s.id,p.cid,p.amount,reason,Date.now()).lastInsertRowid);alertA('refund_request',`طلب استرداد جديد (${p.ref}) بمبلغ ${p.amount}`);audit('refund_requested','s'+s.id,p.ref);return{id}});
  on('GET','/api/me/payments',(b,u)=>{const s=student(u);const rows=q(`select p.ref,p.fref,p.amount,p.status,p.ts,p.expires_at,p.paid_ts,p.activated_ts,p.method,p.route,c.id cid,c.title,t.name tname,exists(select 1 from subs x where x.sid=p.sid and x.cid=p.cid) active,(select status from refund_requests r where r.pref=p.ref order by r.id desc limit 1) refund from payments p join courses c on c.id=p.cid join teachers t on t.id=c.tid where p.sid=? order by p.ts desc limit 100`,s.id);
    return{policy:policy(),window_days:winDays(),rows:rows.map(r=>({ref:r.ref,fref:r.fref,amount:r.amount,status:r.status,created:r.ts,expires_at:r.expires_at,paid_ts:r.paid_ts,activated:!!r.active,method:r.method,cid:r.cid,course:r.title,teacher:r.tname,refund:r.refund,
      can_refund:r.status==='paid'&&r.method==='fawry'&&(r.route||'platform')==='platform'&&!!r.active&&!(r.refund&&OPEN.includes(r.refund))&&Date.now()-(r.paid_ts||r.ts)<=winDays()*DAY}))}});
  async function finalizeRefund(rr,p){let done=false;
    tx(()=>{if(run("update refund_requests set status='refunded',executed_ts=? where id=? and status in ('processing','approved')",Date.now(),rr.id).changes!==1)return;done=true;const full=rr.amount>=p.amount-0.01;
      run('update payments set status=? where ref=?',full?'refunded':'partially_refunded',p.ref);const sale=one("select * from ledger where kind='sale' and ref=? order by id desc",p.ref);
      if(sale){const k=full?1:rr.amount/sale.gross,part=v=>-(full?v:r2(v*k));run("insert into ledger(ts,kind,sub_id,ref,sid,cid,tid,gross,platform,service,teacher,route,method,note) values(?,'refund',?,?,?,?,?,?,?,?,?,?,?,?)",Date.now(),sale.sub_id,p.ref,p.sid,p.cid,sale.tid,-rr.amount,part(sale.platform),part(sale.service),part(sale.teacher),sale.route,sale.method,`refund #${rr.id}`)}
      if(full&&revokes())run('delete from subs where sid=? and cid=? and ref=?',p.sid,p.cid,p.ref)});
    if(done)audit('refund_done','admin',`${p.ref} ${rr.amount}`);return done}
  async function checkRefund(id){const rr=one('select * from refund_requests where id=?',id),p=rr&&one('select * from payments where ref=?',rr.pref);if(!rr||rr.status!=='processing'||!p)return false;
    const st=await fawryStatus(fcfg(),p.ref);run('update refund_requests set last_check=? where id=?',Date.now(),id);if(!st)return false;
    const full=rr.amount>=p.amount-0.01,want=full?'REFUNDED':'PARTIAL_REFUNDED';if(st.demo||st.status===want)return finalizeRefund(rr,p);return false}
  async function execRefund(id){const rr=one('select * from refund_requests where id=?',id),p=one('select * from payments where ref=?',rr.pref);
    const fail=m=>{run("update refund_requests set status='failed',fawry_resp=? where id=?",clean(m),id);gwlog('refund_failed',p.ref,m);return'failed'};
    if(p.status!=='paid')return fail('الدفعة مش في حالة مدفوعة');if(p.method!=='fawry'||(p.route||'platform')!=='platform')return fail('الاسترداد التلقائي لمسار الدفع ده غير مدعوم، لازم يتنفّذ من حساب فوري صاحب التحصيل');
    const f=fcfg();if(!f.on){if(FAWRY.demo){run("update refund_requests set status='processing' where id=?",id);await finalizeRefund(one('select * from refund_requests where id=?',id),p);return'refunded'}return fail('بوابة فوري غير مفعّلة')}
    const reason='student_refund',amt=two(rr.amount),body={merchantCode:f.code,referenceNumber:p.fref,refundAmount:Number(amt),reason,signature:sha(f.code+p.fref+amt+reason+f.key)};
    let r;try{r=await INT.hx(INT.safeUrl(f.base,'Fawry')+'/ECommerceWeb/Fawry/payments/refund',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})}catch(e){return fail('تعذّر الاتصال بفوري: '+e.message)}
    const j=r.json||{};if(!r.ok||(j.statusCode!==undefined&&j.statusCode!==200))return fail('فوري رفض الاسترداد: '+(j.statusDescription||r.status));
    run("update refund_requests set status='processing',fawry_resp=? where id=?",clean(JSON.stringify({statusCode:j.statusCode,statusDescription:j.statusDescription})),id);
    return(await checkRefund(id))?'refunded':'processing'}
  on('GET','/api/admin/refunds',(b,u,ctx)=>{admin(u);const st=ctx.qs.get('status')||'',{lim,off,pg}=pageOf(ctx.qs),w=st?'where r.status=?':'',pr=st?[st]:[];
    return{page:pg,limit:lim,total:one(`select count(*) n from refund_requests r ${w}`,...pr).n,rows:q(`select r.id,r.pref,r.amount,r.reason,r.status,r.ts,r.decided_ts,r.admin_note,r.fawry_resp,r.executed_ts,s.name student,c.title course,p.amount paid,p.route from refund_requests r join students s on s.id=r.sid join courses c on c.id=r.cid join payments p on p.ref=r.pref ${w} order by r.id desc limit ? offset ?`,...pr,lim,off)}});
  on('POST','/api/admin/refunds/:id/decide',async(b,u,c,id)=>{admin(u);const rr=one('select * from refund_requests where id=?',+id);if(!rr)throw new Err(404,'غير موجود');const note=str(b.note,500);
    if(!b.approve){if(run("update refund_requests set status='rejected',decided_ts=?,admin_note=? where id=? and status='requested'",Date.now(),note,rr.id).changes!==1)throw new Err(409,'الطلب اتقرر بالفعل');audit('refund_rejected','admin',String(rr.id),c.ip);return{status:'rejected'}}
    const p=one('select * from payments where ref=?',rr.pref),amt=b.amount===undefined?rr.amount:r2(num(b.amount));if(!(amt>0&&amt<=p.amount+0.001))throw bad('مبلغ الاسترداد لازم يكون أكبر من 0 ومش أكتر من المدفوع');
    if(run("update refund_requests set status='approved',decided_ts=?,admin_note=?,amount=? where id=? and status='requested'",Date.now(),note,amt,rr.id).changes!==1)throw new Err(409,'الطلب اتقرر بالفعل');
    audit('refund_approved','admin',`${rr.id} ${amt}`,c.ip);return{status:await execRefund(rr.id)}});
  // ---------- الإدارة المالية ----------
  const D2=ts=>`strftime('%Y-%m-%d',(${ts}/1000)+7200,'unixepoch')`;
  const sumsOf=(grp)=>q(`select ${grp} d,sum(case when kind='sale' then 1 else 0 end) n,coalesce(sum(case when kind='sale' then gross end),0) sales,coalesce(-sum(case when kind='refund' then gross end),0) refunds,coalesce(sum(gross),0) net,coalesce(sum(platform),0) platform,coalesce(sum(service),0) service,coalesce(sum(teacher),0) teacher from ledger where route<>'own' group by d order by d desc`);
  on('GET','/api/admin/finance',(b,u)=>{admin(u);const L=one("select coalesce(sum(case when kind='sale' then gross end),0) sales,coalesce(-sum(case when kind='refund' then gross end),0) refunds,coalesce(sum(gross),0) net,coalesce(sum(platform),0) platform,coalesce(sum(service),0) service,coalesce(sum(teacher),0) teacher,sum(case when kind='sale' then 1 else 0 end) n from ledger where route<>'own'");
    const by=Object.fromEntries(q("select status,count(*) n,coalesce(sum(amount),0) amt from payments where route<>'own' group by status").map(r=>[r.status,{n:r.n,amount:r.amt}]));
    const tp=one("select coalesce(sum(case when status='paid' then amount end),0) paid,sum(case when status='paid' then 1 else 0 end) np,sum(case when status='pending' then 1 else 0 end) pending from tplan_pay");
    return{totals:L,payments:by,teacher_subscriptions:{paid_amount:tp.paid,paid:tp.np||0,pending:tp.pending||0},refunds_open:one("select count(*) n from refund_requests where status in ('requested','approved','processing')").n,under_review:by.under_review?.n||0,
      daily:sumsOf(D2('ts')).slice(0,30),monthly:sumsOf("substr("+D2('ts')+",1,7)").slice(0,12),yearly:sumsOf("substr("+D2('ts')+",1,4)")}});
  function txWhere(qs){const w=["p.route<>'own'"],p=[],st=qs.get('status'),s=(qs.get('q')||'').trim().slice(0,60),from=Date.parse(qs.get('from')||''),to=Date.parse(qs.get('to')||'');
    if(st){w.push('p.status=?');p.push(st)}if(s){w.push('(p.ref like ? or p.fref like ? or s.name like ? or s.phone like ? or c.title like ? or t.name like ?)');const l='%'+s.replace(/[%_]/g,'')+'%';p.push(l,l,l,l,l,l)}
    if(Number.isFinite(from)){w.push('p.ts>=?');p.push(from)}if(Number.isFinite(to)){w.push('p.ts<?');p.push(to+DAY)}return{w:'where '+w.join(' and '),p}}
  const TXQ=`select p.ref,p.fref,p.amount,p.method,p.status,p.ts created,p.paid_ts confirmed,p.expires_at,p.activated_ts,s.name student,t.name teacher,c.title course,exists(select 1 from subs x where x.sid=p.sid and x.cid=p.cid) active from payments p join students s on s.id=p.sid join courses c on c.id=p.cid join teachers t on t.id=c.tid`;
  on('GET','/api/admin/finance/transactions',(b,u,ctx)=>{admin(u);const {lim,off,pg}=pageOf(ctx.qs),{w,p}=txWhere(ctx.qs);return{page:pg,limit:lim,total:one(`select count(*) n from payments p join students s on s.id=p.sid join courses c on c.id=p.cid join teachers t on t.id=c.tid ${w}`,...p).n,rows:q(`${TXQ} ${w} order by p.ts desc limit ? offset ?`,...p,lim,off)}});
  const cell=v=>{v=v==null?'':String(v);if(/^[=+\-@\t\r]/.test(v))v="'"+v;return'"'+v.replace(/"/g,'""')+'"'};
  on('GET','/api/admin/finance/export',(b,u,ctx)=>{admin(u);const {w,p}=txWhere(ctx.qs),rows=q(`${TXQ} ${w} order by p.ts desc limit 5000`,...p),H=['رقم العملية','الطالب','المدرس','الكورس','المبلغ','وسيلة الدفع','الرقم المرجعي','الحالة','تاريخ الإنشاء','تاريخ التأكيد','تفعيل الاشتراك'];
    const iso=t=>t?new Date(t).toISOString():'';return{count:rows.length,csv:'\ufeff'+[H.map(cell).join(','),...rows.map(r=>[r.ref,r.student,r.teacher,r.course,r.amount,r.method,r.fref,r.status,iso(r.created),iso(r.confirmed),r.active?'مفعّل':'غير مفعّل'].map(cell).join(','))].join('\r\n')}});
  // ---------- إعدادات البوابة ----------
  const envOf=f=>f.on?(/fawrystaging|staging|sandbox/i.test(f.base)?'sandbox':'production'):'off';
  on('GET','/api/admin/gateway',(b,u)=>{admin(u);const f=fcfg();let lt=null;try{lt=JSON.parse(getS('gw_last_test')||'null')}catch{}
    return{enabled:f.on,env:envOf(f),demo:FAWRY.demo,expiry_days:X.expiryDays(),refund_window_days:winDays(),refund_revokes:revokes(),refund_policy:policy(),callback_path:'/api/webhooks/fawry',public_url:getS('public_url')||'',last_test:lt,
      pending:one("select count(*) n from payments where status='pending' and method='fawry'").n,under_review:one("select count(*) n from payments where status='under_review'").n,
      log:q('select ts,kind,ref,msg from gw_log order by id desc limit 30'),events:q('select id,ref,order_status,amount,sig_ok,outcome,count,first_ts,last_ts from payment_events order by id desc limit 30')}});
  on('POST','/api/admin/gateway',(b,u,c)=>{admin(u);const d=Number(b.expiry_days),w=Number(b.refund_window_days);if(!Number.isInteger(d)||d<1||d>30)throw bad('صلاحية رقم الدفع من 1 إلى 30 يوم');if(!Number.isInteger(w)||w<0||w>365)throw bad('مدة الاسترداد من 0 إلى 365 يوم');
    setS('fawry_expiry_days',String(d));setS('refund_window_days',String(w));setS('refund_revokes',b.refund_revokes===false||b.refund_revokes===0?'0':'1');if(b.refund_policy!==undefined)setS('refund_policy',str(b.refund_policy,2000));audit('gateway_settings','admin',`expiry=${d} refund_window=${w}`,c.ip);return{ok:1}});
  on('POST','/api/admin/gateway/test',async(b,u)=>{admin(u);const f=fcfg();let res;if(!f.on)res={ok:false,detail:'فوري مش مفعّل: اضبط Merchant Code و Secure Key الأول من "ربط الخدمات"'};
    else{const st=await fawryStatus(f,'TEST'+Date.now());res=st?{ok:true,detail:'الاتصال شغّال (رد فوري: '+(st.status||'بدون حالة')+')'}:{ok:false,detail:'تعذّر الاتصال بفوري أو الرد غير صالح، راجع سجل الأخطاء'}}
    setS('gw_last_test',JSON.stringify({...res,ts:Date.now(),env:envOf(f)}));gwlog('test',null,res.detail);return res});
  on('POST','/api/admin/gateway/reconcile',async(b,u)=>{admin(u);return reconcile(100)});
  return{gwlog,reconcile,webhook,sigOf,execRefund};
};
