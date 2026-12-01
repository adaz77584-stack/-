'use strict';
// عقود المدرسين (نسبة / اشتراك) + خطط الاشتراك + فوري الخاص بالمدرس + الدومينات + تنبيهات + سجل البنية التحتية
const dnsP=require('node:dns').promises,fs=require('node:fs'),net=require('node:net');
const HOST_RE=/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const HANDLE_RE=/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/,RESERVED=new Set(['www','admin','api','app','mail','ftp','static','cdn','dev','test','staging','root','support']);
const DAY=864e5;
module.exports=function install(X){
  const {db,on,one,run,q,tx,Err,bad,need,str,num,getS,setS,audit,INT,rnd,two,img,url,fcfg,fawryCharge,fawryPaid,FAWRY,admin,notify,pageOf,E,sha,addCol}=X;
  // ---------- المخطط (إضافات فقط، مفيش حذف لأي حاجة قديمة) ----------
  for(const [t,c,d] of [['teachers','contract',"TEXT DEFAULT 'percent'"],['teachers','plan_id','INTEGER DEFAULT 0'],['teachers','sub_until','INTEGER DEFAULT 0'],['teachers','cap_extra','INTEGER DEFAULT 0'],['teachers','can_fawry','INTEGER DEFAULT 0'],['teachers','can_domain','INTEGER DEFAULT 0'],['teachers','handle','TEXT'],['teachers','cap_alert','INTEGER DEFAULT 0'],['teachers','exp_alert','INTEGER DEFAULT 0'],['teachers','phone','TEXT'],['subs','route',"TEXT DEFAULT 'platform'"],['payments','mtid','INTEGER DEFAULT 0'],['payments','route',"TEXT DEFAULT 'platform'"]])addCol(t,c,d);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS u_teacher_handle ON teachers(handle) WHERE handle IS NOT NULL;
CREATE TABLE IF NOT EXISTS plans(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,img TEXT,video TEXT,features TEXT,descr TEXT,price REAL NOT NULL,phone TEXT,max_students INTEGER NOT NULL,period_days INTEGER NOT NULL DEFAULT 30,active INTEGER DEFAULT 1,ts INTEGER);
CREATE TABLE IF NOT EXISTS tplan_pay(ref TEXT PRIMARY KEY,tid INTEGER NOT NULL REFERENCES teachers(id),plan_id INTEGER NOT NULL REFERENCES plans(id),kind TEXT NOT NULL,amount REAL NOT NULL,cap_add INTEGER NOT NULL,period_days INTEGER NOT NULL,status TEXT NOT NULL,fref TEXT,method TEXT,note TEXT,ts INTEGER,paid_ts INTEGER);
CREATE INDEX IF NOT EXISTS i_tpay_tid ON tplan_pay(tid,ts);
CREATE TABLE IF NOT EXISTS teacher_fawry(tid INTEGER PRIMARY KEY REFERENCES teachers(id),enabled INTEGER DEFAULT 0,cfg TEXT,ts INTEGER,verified_ts INTEGER);
CREATE TABLE IF NOT EXISTS domains(host TEXT PRIMARY KEY,scope TEXT NOT NULL,tid INTEGER,token TEXT NOT NULL,verified INTEGER DEFAULT 0,ts INTEGER,verified_ts INTEGER);
CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY AUTOINCREMENT,ts INTEGER,kind TEXT,tid INTEGER,msg TEXT,seen INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS i_alerts_seen ON alerts(seen,id);
CREATE TABLE IF NOT EXISTS infra(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,provider TEXT NOT NULL,label TEXT,endpoint TEXT,cfg TEXT,expires_at INTEGER,quota_total REAL,quota_used REAL,unit TEXT,notes TEXT,status TEXT DEFAULT 'unknown',last_check INTEGER,last_detail TEXT,alert_lvl INTEGER DEFAULT 0,ts INTEGER);`);
  const T=id=>one('select * from teachers where id=?',id),planOf=id=>id?one('select * from plans where id=?',id):null;
  const usedOf=tid=>one('select count(distinct s.sid) n from subs s join courses c on c.id=s.cid where c.tid=?',tid).n;
  const capOf=t=>{const p=planOf(t.plan_id);return(p?p.max_students:0)+(t.cap_extra||0)};
  const isSub=t=>t.contract==='subscription';
  const allowedFawry=t=>isSub(t)||!!t.can_fawry,allowedDomain=t=>isSub(t)||!!t.can_domain;
  // ---------- تنبيهات ----------
  function alert(kind,tid,msg){run('insert into alerts(ts,kind,tid,msg,seen) values(?,?,?,?,0)',Date.now(),kind,tid||0,String(msg).slice(0,300));audit('alert:'+kind,'system',msg);
    const ap=getS('admin_phone');if(ap)notify(ap,msg,'admin_alert');const t=tid&&T(tid);if(t&&t.phone&&/^(cap|expiring|expired)$/.test(kind))notify(t.phone,msg,'teacher_alert')}
  // ---------- بوابة البيع حسب العقد ----------
  const sellGate=t=>{if(!t.plan_id||(t.sub_until||0)<=Date.now())return'الاشتراك في كورسات المدرس غير متاح حاليًا';if(usedOf(t.id)>=capOf(t))return'تم اكتمال العدد المتاح لدى المدرس حاليًا، تواصل مع المدرس';return null};
  const tfcfg=tid=>{const r=one('select enabled,cfg from teacher_fawry where tid=?',tid);if(!r||!r.enabled)return{on:false};const c=INT.dec(r.cfg);if(!c.merchant_code||!c.secure_key)return{on:false};return{on:true,code:c.merchant_code,key:c.secure_key,base:(c.base||'https://atfawry.fawrystaging.com').replace(/\/$/,'')}};
  function routeFor(c,m){const t=T(c.tid);if(!t)throw bad('كورس غير موجود');
    if(isSub(t)){const g=sellGate(t);if(g)throw new Err(403,g);if(m!=='f')throw new Err(403,'المدرس ده بيستقبل الدفع عن طريق فوري الخاص به فقط');
      const f=tfcfg(t.id);if(!f.on&&!FAWRY.demo)throw new Err(403,'المدرس لسه ما فعّلش الدفع، حاول لاحقًا');return{route:'own',mtid:t.id,f:f.on?f:null}}
    if(m==='f'&&t.can_fawry){const f=tfcfg(t.id);if(f.on)return{route:'owed',mtid:t.id,f}}
    return{route:'platform',mtid:0,f:null}}
  function afterEnroll(tid){const t=T(tid);if(!t||!isSub(t))return;const cap=capOf(t),used=usedOf(tid);
    if(cap>0&&used>=cap&&run('update teachers set cap_alert=? where id=? and cap_alert<>?',cap,tid,cap).changes)alert('cap',tid,`المدرس ${t.name}: وصل لحد الطلاب (${used}/${cap}). اتقفل الاشتراك في كورساته لحد ما يدفع اشتراك إضافي.`)}
  const markVerified=tid=>{run('update teacher_fawry set verified_ts=? where tid=? and verified_ts is null',Date.now(),tid)};
  // ---------- انتهاء الاشتراكات + البنية ----------
  function sweep(){const now=Date.now();
    for(const t of q("select * from teachers where contract='subscription' and plan_id>0")){const left=t.sub_until-now,lvl=left<=0?2:left<=7*DAY?1:0;
      if(lvl>t.exp_alert&&run('update teachers set exp_alert=? where id=? and exp_alert<?',lvl,t.id,lvl).changes)alert(lvl===2?'expired':'expiring',t.id,lvl===2?`اشتراك المدرس ${t.name} انتهى. اتقفلت الاشتراكات الجديدة في كورساته.`:`اشتراك المدرس ${t.name} هينتهي خلال ${Math.max(1,Math.ceil(left/DAY))} يوم.`)}
    for(const r of q('select * from infra')){const flags=[];if(r.expires_at){const left=r.expires_at-now;if(left<=0)flags.push([2,'انتهت صلاحية']);else if(left<=14*DAY)flags.push([1,'قربت تنتهي صلاحية'])}
      if(r.quota_total>0){const pc=(r.quota_used||0)/r.quota_total;if(pc>=1)flags.push([8,'استُهلك كامل الحد في']);else if(pc>=.8)flags.push([4,'استُهلك 80% من'])}
      for(const [bit,txt] of flags)if(run('update infra set alert_lvl=alert_lvl|? where id=? and (alert_lvl&?)=0',bit,r.id,bit).changes)alert('infra',0,`${txt} ${r.label||r.provider} (${r.kind})`)}}
  setInterval(()=>{try{sweep()}catch(e){console.error('[sweep]',e.message)}},10*60e3).unref();
  // ---------- الخطط (المدير) ----------
  const feats=v=>{const a=Array.isArray(v)?v:String(v||'').split('\n');return JSON.stringify(a.map(x=>String(x).trim().slice(0,150)).filter(Boolean).slice(0,20))};
  const planRow=p=>({...p,features:JSON.parse(p.features||'[]')});
  function planFields(b,old){const name=str(b.name??old?.name,80),price=num(b.price??old?.price),ms=Math.floor(Number(b.max_students??old?.max_students)),pd=Math.floor(Number(b.period_days??old?.period_days??30));
    if(!name)throw bad('اكتب اسم الخطة');if(!(price>0))throw bad('السعر لازم يكون أكبر من صفر');if(!Number.isInteger(ms)||ms<1||ms>1e7)throw bad('عدد الطلاب غير صحيح');if(!Number.isInteger(pd)||pd<1||pd>3650)throw bad('مدة الخطة بالأيام غير صحيحة');
    const phone=str(b.phone??old?.phone,20);if(phone&&!/^\+?\d{8,15}$/.test(phone))throw bad('رقم التليفون غير صحيح');
    return[name,b.img!==undefined?img(b.img):(old?.img||''),b.video!==undefined?url(b.video):(old?.video||''),b.features!==undefined?feats(b.features):(old?.features||'[]'),str(b.descr??old?.descr,1000),price,phone,ms,pd]}
  on('GET','/api/admin/plans',(b,u)=>{admin(u);return{rows:q('select * from plans order by id desc').map(planRow)}});
  on('POST','/api/admin/plans',(b,u)=>{admin(u);const f=planFields(b);return{id:Number(run('insert into plans(name,img,video,features,descr,price,phone,max_students,period_days,active,ts) values(?,?,?,?,?,?,?,?,?,1,?)',...f,Date.now()).lastInsertRowid)}});
  on('POST','/api/admin/plans/:id/edit',(b,u,c,id)=>{admin(u);const o=planOf(+id);if(!o)throw new Err(404,'غير موجود');run('update plans set name=?,img=?,video=?,features=?,descr=?,price=?,phone=?,max_students=?,period_days=?,active=? where id=?',...planFields(b,o),b.active===undefined?o.active:(b.active?1:0),+id);return{ok:1}});
  // الخطة اللي عليها اشتراكات ما بتتمسحش، بتتعطّل بس
  on('DELETE','/api/admin/plans/:id',(b,u,c,id)=>{admin(u);if(!planOf(+id))throw new Err(404,'غير موجود');run('update plans set active=0 where id=?',+id);return{ok:1}});
  // ---------- عقد المدرس ----------
  on('POST','/api/admin/teachers/:id/permissions',(b,u,c,id)=>{admin(u);const t=T(+id);if(!t)throw new Err(404,'غير موجود');if(isSub(t))throw bad('مدرس الاشتراك عنده الصلاحيات دي أصلًا');
    run('update teachers set can_fawry=?,can_domain=? where id=?',b.can_fawry?1:0,b.can_domain?1:0,+id);siteCache.clear();audit('teacher_permissions','admin',`t${id} fawry=${!!b.can_fawry} domain=${!!b.can_domain}`,c.ip);return{ok:1}});
  on('POST','/api/admin/teachers/:id/phone',(b,u,c,id)=>{admin(u);const ph=str(b.phone,20);if(!/^\+?\d{8,15}$/.test(ph))throw bad('رقم التليفون غير صحيح');if(!T(+id))throw new Err(404,'غير موجود');run('update teachers set phone=? where id=?',ph,+id);return{ok:1}});
  on('POST','/api/admin/settings/phone',(b,u)=>{admin(u);const ph=str(b.phone,20);if(ph&&!/^\+?\d{8,15}$/.test(ph))throw bad('رقم التليفون غير صحيح');setS('admin_phone',ph);return{ok:1}});
  // ---------- مدفوعات اشتراك المدرس ----------
  const newRef=()=>{for(let i=0;i<8;i++){const r='TP'+rnd(8,'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');if(!one('select 1 from payments where ref=?',r)&&!one('select 1 from tplan_pay where ref=?',r))return r}throw new Err(500,'تعذّر إنشاء مرجع')};
  function applyPay(p){const t=T(p.tid),now=Date.now();
    if(p.kind==='plan'){const reset=(t.sub_until||0)<now;run('update teachers set plan_id=?,sub_until=?,cap_extra=?,cap_alert=0,exp_alert=0 where id=?',p.plan_id,Math.max(now,t.sub_until||0)+p.period_days*DAY,reset?0:t.cap_extra,p.tid)}
    else run('update teachers set cap_extra=cap_extra+?,cap_alert=0 where id=?',p.cap_add,p.tid)}
  async function settlePlan(ref){const p=one('select * from tplan_pay where ref=?',ref);if(!p)throw bad('عملية غير موجودة');if(p.status==='paid')return true;if(p.status!=='pending')return false;
    const ok=await fawryPaid(fcfg(),ref,p.amount);if(!ok)return false;
    tx(()=>{if(run("update tplan_pay set status='paid',paid_ts=? where ref=? and status='pending'",Date.now(),ref).changes)applyPay(p)});audit('plan_paid','t'+p.tid,p.kind+' '+ref);return true}
  const needSubT=u=>{need(u?.role==='teacher','للمدرس فقط');const t=T(u.uid);need(t&&isSub(t),'الخطط متاحة لمدرسي نظام الاشتراك فقط');return t};
  function planStatus(t){if(!t.plan_id)return'none';const left=t.sub_until-Date.now();return left<=0?'expired':left<=7*DAY?'expiring':'active'}
  on('GET','/api/teacher/plan',(b,u)=>{need(u?.role==='teacher','للمدرس فقط');const t=T(u.uid);if(!isSub(t))return{contract:'percent'};
    const p=planOf(t.plan_id);return{contract:'subscription',status:planStatus(t),plan:p?planRow(p):null,sub_until:t.sub_until,used:usedOf(t.id),cap:p?capOf(t):0,extra:t.cap_extra||0,admin_phone:getS('admin_phone')||p?.phone||'',
      plans:q('select * from plans where active=1 order by price').map(planRow),history:q('select ref,kind,amount,status,method,ts,paid_ts from tplan_pay where tid=? order by ts desc limit 20',t.id)}});
  on('POST','/api/teacher/plan/subscribe',async(b,u)=>{const t=needSubT(u),kind=b.kind==='extra'?'extra':'plan';let plan;
    if(kind==='plan'){plan=planOf(+b.plan_id);if(!plan||!plan.active)throw bad('خطة غير متاحة')}
    else{plan=planOf(t.plan_id);if(!plan)throw bad('اشترك في خطة الأول');if((t.sub_until||0)<=Date.now())throw bad('اشتراكك منتهي، جدّده الأول')}
    const f=fcfg();if(!f.on&&!FAWRY.demo)throw bad('الدفع بفوري على حساب المنصة لسه مش متفعل، تواصل مع الإدارة');if(f.on&&!t.phone)throw bad('رقم تليفونك مش مسجّل، اطلب من الإدارة تسجّله');
    const ref=newRef(),amount=plan.price,fref=f.on?await fawryCharge(f,ref,{id:'plan'+plan.id,title:'اشتراك '+plan.name,price:amount},{name:t.name,phone:t.phone}):'DEMO'+ref;
    run("insert into tplan_pay(ref,tid,plan_id,kind,amount,cap_add,period_days,status,fref,method,ts) values(?,?,?,?,?,?,?,'pending',?,'fawry',?)",ref,t.id,plan.id,kind,amount,plan.max_students,plan.period_days,fref,Date.now());return{ref,fref,amount}});
  on('POST','/api/teacher/plan/check',async(b,u)=>{const t=needSubT(u),p=one('select * from tplan_pay where ref=?',str(b.ref,20));need(p&&p.tid===t.id);return{paid:await settlePlan(p.ref)}});
  on('POST','/api/admin/teachers/:id/plan/grant',(b,u,c,id)=>{admin(u);const t=T(+id);if(!t)throw new Err(404,'غير موجود');if(!isSub(t))throw bad('المدرس ده بنظام النسبة');const kind=b.kind==='extra'?'extra':'plan';
    const plan=kind==='plan'?planOf(+b.plan_id):planOf(t.plan_id);if(!plan)throw bad('خطة غير صحيحة');if(kind==='extra'&&(t.sub_until||0)<=Date.now())throw bad('اشتراك المدرس منتهي');
    const ref=newRef();tx(()=>{run("insert into tplan_pay(ref,tid,plan_id,kind,amount,cap_add,period_days,status,method,note,ts,paid_ts) values(?,?,?,?,?,?,?,'paid','manual',?,?,?)",ref,t.id,plan.id,kind,plan.price,plan.max_students,plan.period_days,str(b.note,200),Date.now(),Date.now());applyPay({tid:t.id,kind,plan_id:plan.id,period_days:plan.period_days,cap_add:plan.max_students})});
    audit('plan_grant','admin',`t${t.id} ${kind} plan${plan.id}`,c.ip);return{ref}});
  on('GET','/api/admin/plan-payments',(b,u,ctx)=>{admin(u);const {lim,off,pg}=pageOf(ctx.qs);return{total:one('select count(*) n from tplan_pay').n,page:pg,limit:lim,
    sum:one("select coalesce(sum(amount),0) a,count(*) n from tplan_pay where status='paid'"),rows:q('select p.ref,p.kind,p.amount,p.status,p.method,p.ts,p.paid_ts,t.name tname,l.name plan from tplan_pay p join teachers t on t.id=p.tid join plans l on l.id=p.plan_id order by p.ts desc limit ? offset ?',lim,off)}});
  on('GET','/api/admin/alerts',(b,u,ctx)=>{admin(u);sweep();const {lim,off,pg}=pageOf(ctx.qs);return{total:one('select count(*) n from alerts').n,unseen:one('select count(*) n from alerts where seen=0').n,page:pg,limit:lim,rows:q('select id,ts,kind,tid,msg,seen from alerts order by id desc limit ? offset ?',lim,off)}});
  on('POST','/api/admin/alerts/seen',(b,u)=>{admin(u);if(b.id)run('update alerts set seen=1 where id=?',+b.id);else run('update alerts set seen=1 where seen=0');return{ok:1}});
  // ---------- فوري الخاص بالمدرس ----------
  const needT=u=>{need(u?.role==='teacher','للمدرس فقط');return T(u.uid)};
  on('GET','/api/teacher/fawry',(b,u)=>{const t=needT(u),r=one('select * from teacher_fawry where tid=?',t.id),c=r?INT.dec(r.cfg):{};
    return{allowed:allowedFawry(t),contract:t.contract,enabled:!!r?.enabled,merchant_code:c.merchant_code||'',base:c.base||'https://atfawry.fawrystaging.com',key_set:!!c.secure_key,verified_ts:r?.verified_ts||null}});
  on('POST','/api/teacher/fawry',(b,u,c)=>{const t=needT(u);need(allowedFawry(t),'ربط فوري الخاص بيك محتاج إذن من المدير');
    const old=one('select * from teacher_fawry where tid=?',t.id),oc=old?INT.dec(old.cfg):{},code=str(b.merchant_code,60);let key=b.secure_key===undefined||b.secure_key===''||b.secure_key===INT.MASK?(oc.secure_key||''):str(b.secure_key,200),base;
    try{base=INT.safeUrl(str(b.base,200)||oc.base||'https://atfawry.fawrystaging.com','Base URL')}catch(e){throw bad(e.message)}
    const en=!!b.enabled;if(en&&(!code||!key))throw bad('املا Merchant Code و Secure Key قبل التفعيل');
    const changed=code!==(oc.merchant_code||'')||key!==(oc.secure_key||'')||base!==(oc.base||'');
    run('insert into teacher_fawry(tid,enabled,cfg,ts,verified_ts) values(?,?,?,?,NULL) on conflict(tid) do update set enabled=excluded.enabled,cfg=excluded.cfg,ts=excluded.ts,verified_ts=case when ? then NULL else teacher_fawry.verified_ts end',t.id,en?1:0,INT.enc({merchant_code:code,secure_key:key,base}),Date.now(),changed?1:0);
    audit('teacher_fawry_saved','t'+t.id,'enabled='+en,c.ip);return{ok:1}});
  on('POST','/api/teacher/fawry/test',async(b,u)=>{const t=needT(u);need(allowedFawry(t),'غير مسموح');const f=tfcfg(t.id);if(!f.on)throw bad('فعّل واحفظ بيانات فوري الأول');
    try{const ref='TEST'+Date.now(),r=await INT.hx(`${INT.safeUrl(f.base,'Fawry')}/ECommerceWeb/Fawry/payments/status/v2?merchantCode=${encodeURIComponent(f.code)}&merchantRefNumber=${ref}&signature=${sha(f.code+ref+f.key)}`);return{ok:r.status<500&&!!r.json,detail:r.json?('رد فوري: '+(r.json.statusDescription||r.status)):'فشل ('+r.status+')'}}catch(e){return{ok:false,detail:e.message}}});
  // ---------- الدومينات والمواقع ----------
  const siteCache=new Map(),normHost=h=>String(h||'').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/[\/:?#].*$/,'').replace(/\.$/,'');
  function siteOf(h){if(!h)return null;h=String(h).toLowerCase().replace(/:\d+$/,'');const c=siteCache.get(h);if(c&&c.t>Date.now())return c.v;let v=null;const d=one('select * from domains where host=? and verified=1',h);
    if(d){if(d.scope==='platform')v={scope:'platform'};else{const t=T(d.tid);if(t&&allowedDomain(t))v={scope:'teacher',tid:t.id}}}
    else{const base=getS('site_base');if(base&&h.endsWith('.'+base)){const hd=h.slice(0,-(base.length+1));if(!hd.includes('.')){const t=one('select * from teachers where handle=?',hd);if(t)v={scope:'teacher',tid:t.id}}}}
    if(siteCache.size>2000)siteCache.clear();siteCache.set(h,{v,t:Date.now()+10e3});return v}
  const stub=()=>{if(E.NODE_ENV==='production'||!E.DNS_STUB_FILE)return null;try{return JSON.parse(fs.readFileSync(E.DNS_STUB_FILE,'utf8'))}catch{return null}};
  async function dnsTxt(name){const s=stub();if(s)return s[name]||[];try{return(await dnsP.resolveTxt(name)).map(a=>a.join(''))}catch{return[]}}
  const txtName=h=>'_manssati-verify.'+h,txtVal=t=>'manssati-verify='+t;
  function addDomain(scope,tid,hostRaw){const host=normHost(hostRaw);if(!HOST_RE.test(host)||net.isIP(host))throw bad('اسم الدومين غير صحيح');const base=getS('site_base');if(base&&(host===base||host.endsWith('.'+base)))throw bad('ده دومين المنصة نفسها، استخدم المعرّف (subdomain) بدل كده');
    if(one('select 1 from domains where host=?',host))throw new Err(409,'الدومين ده مسجّل بالفعل');if(tid&&one('select count(*) n from domains where tid=?',tid).n>=3)throw bad('الحد الأقصى 3 دومينات');
    const token=rnd(32,'abcdefghjkmnpqrstuvwxyz23456789');run('insert into domains(host,scope,tid,token,verified,ts) values(?,?,?,?,0,?)',host,scope,tid||null,token,Date.now());return{host,txt_name:txtName(host),txt_value:txtVal(token)}}
  async function verifyDomain(d){const vals=await dnsTxt(txtName(d.host));if(!vals.includes(txtVal(d.token)))return false;run('update domains set verified=1,verified_ts=? where host=?',Date.now(),d.host);siteCache.clear();
    if(d.scope==='platform'&&!getS('public_url'))setS('public_url','https://'+d.host);return true}
  const domView=d=>({host:d.host,scope:d.scope,tid:d.tid,verified:!!d.verified,txt_name:txtName(d.host),txt_value:txtVal(d.token),verified_ts:d.verified_ts})
  on('GET','/api/site',(b,u,c)=>{const s=c.site;if(!s||s.scope!=='teacher')return{scope:'platform'};const t=one('select id,name,subject,bio,loc_name,loc_addr,loc_map,loc_phone,pv from teachers where id=?',s.tid);return{scope:'teacher',teacher:t}});
  on('GET','/api/teacher/site',(b,u)=>{const t=needT(u);return{handle:t.handle||'',site_base:getS('site_base')||'',custom_allowed:allowedDomain(t),contract:t.contract,domains:q('select * from domains where tid=? order by ts',t.id).map(domView)}});
  on('POST','/api/teacher/site/handle',(b,u,c)=>{const t=needT(u),h=str(b.handle,30).toLowerCase();if(!HANDLE_RE.test(h)||RESERVED.has(h))throw bad('المعرّف: حروف إنجليزية صغيرة وأرقام وشرطة (3 إلى 30)، وماينفعش يكون اسم محجوز');
    try{run('update teachers set handle=? where id=?',h,t.id)}catch{throw new Err(409,'المعرّف ده مستخدم')}siteCache.clear();return{ok:1}});
  on('POST','/api/teacher/site/domain',(b,u)=>{const t=needT(u);need(allowedDomain(t),'ربط دومين خاص بيك محتاج إذن من المدير');return addDomain('teacher',t.id,b.host)});
  on('POST','/api/teacher/site/domain/verify',async(b,u)=>{const t=needT(u);need(allowedDomain(t),'غير مسموح');const d=one('select * from domains where host=? and tid=?',normHost(b.host),t.id);if(!d)throw new Err(404,'الدومين غير موجود');return{verified:await verifyDomain(d)}});
  on('POST','/api/teacher/site/domain/remove',(b,u)=>{const t=needT(u);run('delete from domains where host=? and tid=?',normHost(b.host),t.id);siteCache.clear();return{ok:1}});
  on('GET','/api/admin/domains',(b,u)=>{admin(u);return{site_base:getS('site_base')||'',rows:q('select d.*,t.name tname from domains d left join teachers t on t.id=d.tid order by d.ts desc').map(d=>({...domView(d),tname:d.tname}))}});
  on('POST','/api/admin/site-base',(b,u)=>{admin(u);const h=normHost(b.base);if(h&&!HOST_RE.test(h))throw bad('دومين غير صحيح');setS('site_base',h);siteCache.clear();return{ok:1}});
  on('POST','/api/admin/domains',(b,u)=>{admin(u);return addDomain('platform',null,b.host)});
  on('POST','/api/admin/domains/verify',async(b,u)=>{admin(u);const d=one('select * from domains where host=?',normHost(b.host));if(!d)throw new Err(404,'الدومين غير موجود');return{verified:await verifyDomain(d)}});
  on('POST','/api/admin/domains/remove',(b,u,c)=>{admin(u);run('delete from domains where host=?',normHost(b.host));siteCache.clear();audit('domain_removed','admin',normHost(b.host),c.ip);return{ok:1}});
  // Caddy On-Demand TLS: بيسأل قبل ما يطلب شهادة (لازم CADDY_ASK_TOKEN)
  const caddyAsk=(domain,tok)=>{if(!E.CADDY_ASK_TOKEN||tok!==E.CADDY_ASK_TOKEN)return 403;const s=siteOf(normHost(domain));return s?200:404};
  // ---------- سجل البنية التحتية والخدمات (المدير) ----------
  const KINDS=['hosting','server','video','storage','cdn','database','payment','other'];
  const infraView=r=>{const left=r.expires_at?Math.ceil((r.expires_at-Date.now())/DAY):null;return{id:r.id,kind:r.kind,provider:r.provider,label:r.label,endpoint:r.endpoint,expires_at:r.expires_at,days_left:left,quota_total:r.quota_total,quota_used:r.quota_used,unit:r.unit,usage_pct:r.quota_total>0?Math.round(r.quota_used*1000/r.quota_total)/10:null,usage_source:'manual',notes:r.notes,status:r.status,last_check:r.last_check,last_detail:r.last_detail,token_set:!!r.cfg}};
  function infraFields(b,old){const kind=str(b.kind??old?.kind,20);if(!KINDS.includes(kind))throw bad('نوع غير صحيح');const provider=str(b.provider??old?.provider,60);if(!provider)throw bad('اكتب اسم المزوّد');
    let ep=str(b.endpoint??old?.endpoint,200);if(ep&&/^https?:\/\//i.test(ep)){try{ep=INT.safeUrl(ep,'العنوان')}catch(e){throw bad(e.message)}}else if(ep&&!/^[\w.-]+(:\d{1,5})?$/.test(ep))throw bad('العنوان: رابط https أو host:port');
    const exp=b.expires_at!==undefined?(b.expires_at?Date.parse(b.expires_at):null):(old?.expires_at??null);if(exp!==null&&!Number.isFinite(exp))throw bad('تاريخ الانتهاء غير صحيح');
    const qt=b.quota_total!==undefined?(b.quota_total===''?null:num(b.quota_total)):(old?.quota_total??null),qu=b.quota_used!==undefined?(b.quota_used===''?null:num(b.quota_used)):(old?.quota_used??null);
    let cfg=old?.cfg||null;if(b.token!==undefined&&b.token!==''&&b.token!==INT.MASK)cfg=INT.enc({token:str(b.token,500)});
    return[kind,provider,str(b.label??old?.label,80),ep,cfg,exp,qt,qu,str(b.unit??old?.unit,20),str(b.notes??old?.notes,300)]}
  on('GET','/api/admin/infra',(b,u)=>{admin(u);const rows=q('select * from infra order by id desc').map(infraView);return{rows,summary:{total:rows.length,connected:rows.filter(r=>r.status==='connected').length,error:rows.filter(r=>r.status==='error').length,expiring:rows.filter(r=>r.days_left!==null&&r.days_left<=14).length}}});
  on('POST','/api/admin/infra',(b,u,c)=>{admin(u);const id=Number(run('insert into infra(kind,provider,label,endpoint,cfg,expires_at,quota_total,quota_used,unit,notes,status,ts) values(?,?,?,?,?,?,?,?,?,?,?,?)',...infraFields(b),'unknown',Date.now()).lastInsertRowid);audit('infra_added','admin','#'+id,c.ip);return{id}});
  on('POST','/api/admin/infra/:id/edit',(b,u,c,id)=>{admin(u);const o=one('select * from infra where id=?',+id);if(!o)throw new Err(404,'غير موجود');const f=infraFields(b,o);run('update infra set kind=?,provider=?,label=?,endpoint=?,cfg=?,expires_at=?,quota_total=?,quota_used=?,unit=?,notes=?,alert_lvl=0 where id=?',...f,+id);return{ok:1}});
  on('DELETE','/api/admin/infra/:id',(b,u,c,id)=>{admin(u);run('delete from infra where id=?',+id);audit('infra_removed','admin','#'+id,c.ip);return{ok:1}});
  // اختبار الاتصال: فحص وصول فقط (HTTPS أو اتصال TCP)، مفيش تنفيذ أوامر على أي سيرفر
  const tcp=(host,port)=>new Promise(res=>{const s=net.connect({host,port,timeout:3000});s.once('connect',()=>{s.destroy();res(true)});s.once('timeout',()=>{s.destroy();res(false)});s.once('error',()=>res(false))});
  on('POST','/api/admin/infra/:id/test',async(b,u,c,id)=>{admin(u);const r=one('select * from infra where id=?',+id);if(!r)throw new Err(404,'غير موجود');let ok=false,detail='';
    try{if(!r.endpoint)detail='مفيش عنوان للفحص';else if(/^https?:\/\//i.test(r.endpoint)){const x=await INT.hx(INT.safeUrl(r.endpoint,'العنوان'),{timeout:8000});ok=x.status<500;detail='HTTP '+x.status}else{const [h,pt]=r.endpoint.split(':');ok=await tcp(h,+pt||22);detail=ok?'اتصال TCP ناجح':'مفيش اتصال'}}catch(e){detail=e.message}
    run('update infra set status=?,last_check=?,last_detail=? where id=?',!r.endpoint?'unknown':(ok?'connected':'error'),Date.now(),detail,r.id);return{ok,detail}});
  return{payOnly:tid=>{const t=T(tid);return t&&isSub(t)?'f':''},routeFor,afterEnroll,markVerified,siteOf,sweep,settlePlan,tfcfg,caddyAsk,tcp,decorate};
  function decorate(rows){for(const t of rows){if(t.contract!=='subscription')continue;const p=planOf(t.plan_id);t.plan_name=p?.name||'';t.used=usedOf(t.id);t.cap=p?capOf(t):0;t.status=planStatus(t)}}
};
