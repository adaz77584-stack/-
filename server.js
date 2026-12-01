'use strict';
// منصة تعليمية - سيرفر بدون مكتبات خارجية (Node >= 22.13)
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
try{for(const l of fs.readFileSync(path.join(__dirname,'.env'),'utf8').split('\n')){const m=l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);if(m&&!(m[1] in process.env))process.env[m[1]]=m[2]}}catch{}
const E=process.env,PORT=+E.PORT||3000;
const VIDEO_DIR=path.join(path.dirname(E.DB_FILE||path.join(__dirname,'data.db')),'uploads','videos'),EXAM_VIDEO_DIR=path.join(VIDEO_DIR,'exams'),VIDEO_MAX=250*1024*1024;
fs.mkdirSync(VIDEO_DIR,{recursive:true});
fs.mkdirSync(EXAM_VIDEO_DIR,{recursive:true});
const FAWRY={code:E.FAWRY_MERCHANT_CODE||'',key:E.FAWRY_SECURE_KEY||'',base:(E.FAWRY_BASE||'https://atfawry.fawrystaging.com').replace(/\/$/,''),email:E.FAWRY_CUSTOMER_EMAIL||'noreply@example.com',demo:E.DEMO_FAWRY==='1'};
const FAWRY_ON=!!(FAWRY.code&&FAWRY.key);
const db=new DatabaseSync(E.DB_FILE||path.join(__dirname,'data.db'));
db.exec('PRAGMA busy_timeout=15000');
db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
CREATE TABLE IF NOT EXISTS teachers(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,subject TEXT,slug TEXT UNIQUE NOT NULL,pct REAL NOT NULL,hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS courses(id INTEGER PRIMARY KEY AUTOINCREMENT,tid INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,grade TEXT,title TEXT NOT NULL,price REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY AUTOINCREMENT,cid INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,type TEXT,title TEXT,url TEXT);
CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,phone TEXT UNIQUE,grade TEXT,nid TEXT,hash TEXT,status TEXT DEFAULT 'pending',wallet REAL DEFAULT 0,ts INTEGER);
CREATE TABLE IF NOT EXISTS subs(id INTEGER PRIMARY KEY AUTOINCREMENT,sid INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,cid INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,ts INTEGER,ref TEXT,method TEXT,g REAL,a REAL,f REAL,t REAL,UNIQUE(sid,cid));
CREATE TABLE IF NOT EXISTS codes(code TEXT PRIMARY KEY,amount REAL,used_by INTEGER,used_ts INTEGER);
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY AUTOINCREMENT,sid INTEGER,name TEXT,text TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS payments(ref TEXT PRIMARY KEY,sid INTEGER,cid INTEGER,amount REAL,status TEXT,fref TEXT,ts INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,role TEXT,uid INTEGER,exp INTEGER);`);
db.exec('PRAGMA busy_timeout=8000;PRAGMA cache_size=-65536;PRAGMA temp_store=MEMORY;PRAGMA synchronous='+(E.SQLITE_SYNC||'FULL'));
const SC=new Map(),P=s=>{let x=SC.get(s);if(!x){if(SC.size>800)SC.clear();x=db.prepare(s);SC.set(s,x)}return x};
let EXT=null,EXT2=null,EXT3=null,EXT4=null;
const q=(s,...p)=>P(s).all(...p),one=(s,...p)=>P(s).get(...p),run=(s,...p)=>P(s).run(...p);


const addCol=(t,c,d)=>{if(!q(`pragma table_info(${t})`).some(x=>x.name===c))db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`)};
for(const [t,c,d] of [['payments','method','TEXT'],['payments','note','TEXT'],['teachers','pv','INTEGER DEFAULT 0'],['courses','cv','INTEGER DEFAULT 0'],['students','fail_n','INTEGER DEFAULT 0'],['students','lock_until','INTEGER DEFAULT 0'],['teachers','fail_n','INTEGER DEFAULT 0'],['teachers','lock_until','INTEGER DEFAULT 0']])addCol(t,c,d);
for(const [c,d] of [['photo','TEXT'],['bio','TEXT'],['loc_name','TEXT'],['loc_addr','TEXT'],['loc_map','TEXT'],['loc_phone','TEXT'],['lock','INTEGER DEFAULT 0']])addCol('teachers',c,d);
for(const [c,d] of [['descr','TEXT'],['subject','TEXT'],['old_price','REAL DEFAULT 0'],['cover','TEXT'],['group_url','TEXT']])addCol('courses',c,d);
db.exec(`CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,ts INTEGER,ip TEXT,actor TEXT,ev TEXT,detail TEXT);
CREATE TABLE IF NOT EXISTS lectures(id INTEGER PRIMARY KEY AUTOINCREMENT,cid INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,title TEXT NOT NULL,descr TEXT,release_at TEXT,pos INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY AUTOINCREMENT,lid INTEGER NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,sec TEXT,type TEXT,title TEXT,url TEXT);
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY AUTOINCREMENT,lid INTEGER NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,kind TEXT,text TEXT,opts TEXT,correct INTEGER);
CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY AUTOINCREMENT,sid INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,lid INTEGER NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,kind TEXT,answers TEXT,score INTEGER,total INTEGER,ts INTEGER,UNIQUE(sid,lid,kind));`);
addCol('questions','img','TEXT');
addCol('media','mime','TEXT');
addCol('media','size','INTEGER DEFAULT 0');
db.exec(`CREATE INDEX IF NOT EXISTS i_subs_cid ON subs(cid);CREATE INDEX IF NOT EXISTS i_courses_tid ON courses(tid);CREATE INDEX IF NOT EXISTS i_courses_grade ON courses(grade);CREATE INDEX IF NOT EXISTS i_lec_cid ON lectures(cid,pos);CREATE INDEX IF NOT EXISTS i_media_lid ON media(lid,sec);CREATE INDEX IF NOT EXISTS i_q_lid ON questions(lid,kind);CREATE INDEX IF NOT EXISTS i_att_lid ON attempts(lid,kind);CREATE INDEX IF NOT EXISTS i_st_status ON students(status,id);CREATE INDEX IF NOT EXISTS i_pay_sid ON payments(sid);`);

const getS=k=>one('select v from settings where k=?',k)?.v,setS=(k,v)=>run('insert into settings(k,v) values(?,?) on conflict(k) do update set v=excluded.v',k,String(v));
if(!getS('video_secret'))setS('video_secret',crypto.randomBytes(32).toString('hex'));
const videoSig=(id,exp,role,uid)=>crypto.createHmac('sha256',getS('video_secret')).update(`${id}|${exp}|${role}|${uid}`).digest('hex');
const videoUrl=(id,u)=>{const exp=Date.now()+8*60*60*1000,role=u?.role||'anon',uid=u?.uid||0;return`/api/videos/${id}?e=${exp}&r=${role}&u=${uid}&s=${videoSig(id,exp,role,uid)}`};
const examVideoSig=(id,exp,role,uid)=>crypto.createHmac('sha256',getS('video_secret')).update(`exam|${id}|${exp}|${role}|${uid}`).digest('hex');
const examVideoUrl=(id,u)=>{const exp=Date.now()+8*60*60*1000,role=u?.role||'anon',uid=u?.uid||0;return`/api/exam-videos/${id}?e=${exp}&r=${role}&u=${uid}&s=${examVideoSig(id,exp,role,uid)}`};
const INT=require('./integrations.js').create({one,run,q,keyPath:(E.DB_FILE||path.join(__dirname,'data.db'))+'.key',masterKey:E.MASTER_KEY,allowPrivate:E.ALLOW_PRIVATE_URLS==='1'});
// ---------- أمان ----------
const hashPw=p=>{const s=crypto.randomBytes(16).toString('hex');return s+':'+crypto.scryptSync(p,s,32).toString('hex')};
const chkPw=(p,h)=>{if(!h)return false;const [s,x]=h.split(':'),y=crypto.scryptSync(String(p),s,32);return crypto.timingSafeEqual(y,Buffer.from(x,'hex'))};
const rnd=(n,a='abcdefghjkmnpqrstuvwxyz23456789')=>Array.from(crypto.randomBytes(n),b=>a[b%a.length]).join('');
if(!getS('fee'))setS('fee',10);
if(!getS('admin_hash')){const p=E.ADMIN_PASS||rnd(12),r=run("insert or ignore into settings(k,v) values('admin_hash',?)",hashPw(p));if(r.changes){setS('admin_user',E.ADMIN_USER||'admin');console.log(`\n== حساب المدير ==\nuser: ${getS('admin_user')}\npass: ${p}\n(غيّر الباسورد بعد أول دخول)\n`)}}
const sha=s=>crypto.createHash('sha256').update(s).digest('hex'),two=n=>Number(n).toFixed(2);
const audit=(ev,actor,detail,ip)=>{try{run('insert into audit(ts,ip,actor,ev,detail) values(?,?,?,?,?)',Date.now(),ip||'',String(actor||''),ev,String(detail||'').slice(0,300));if(Math.random()<.01)run('delete from audit where id<(select max(id)-20000 from audit)')}catch{}};
const newSession=(role,uid)=>{const t=crypto.randomBytes(32).toString('hex');run('insert into sessions values(?,?,?,?)',sha(t),role,uid,Date.now()+7*864e5);return t};
const auth=req=>{const t=(req.headers.authorization||'').replace('Bearer ','');if(!t||t.length!==64)return null;const s=one('select * from sessions where token=?',sha(t));if(!s||s.exp<Date.now())return null;if(s.role==='teacher'&&!one('select 1 from teachers where id=?',s.uid))return null;if(s.role==='student'&&!one('select 1 from students where id=? and status=?',s.uid,'approved'))return null;return{token:sha(t),role:s.role,uid:s.uid}};
setInterval(()=>{try{run('delete from sessions where exp<?',Date.now())}catch{}},6e5).unref();
// TOTP (RFC 6238) للمدير
const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc=b=>{let bits='',o='';for(const x of b)bits+=x.toString(2).padStart(8,'0');for(let i=0;i<bits.length;i+=5)o+=B32[parseInt(bits.slice(i,i+5).padEnd(5,'0'),2)];return o};
const b32dec=s=>{let bits='';for(const c of s)bits+=B32.indexOf(c).toString(2).padStart(5,'0');const o=[];for(let i=0;i+8<=bits.length;i+=8)o.push(parseInt(bits.slice(i,i+8),2));return Buffer.from(o)};
const totp=(sec,t=Date.now())=>{const c=Buffer.alloc(8);c.writeBigUInt64BE(BigInt(Math.floor(t/30000)));const h=crypto.createHmac('sha1',b32dec(sec)).update(c).digest(),o=h[19]&15;return String(((h.readUInt32BE(o)&0x7fffffff)%1e6)).padStart(6,'0')};
const totpOk=(sec,code)=>{code=String(code||'').trim();for(const d of[-1,0,1])if(totp(sec,Date.now()+d*30000)===code)return true;return false};
const lockMsg=u=>u.lock_until>Date.now()?'الحساب مقفول مؤقتًا بسبب محاولات كتير، جرب بعد 15 دقيقة':null;
class Err extends Error{constructor(c,m){super(m);this.c=c}}
const bad=m=>new Err(400,m),need=(c,m='غير مسموح')=>{if(!c)throw new Err(403,m)};
const str=(v,max=200)=>{v=String(v??'').trim();if(v.length>max)throw bad('نص طويل جدًا');return v};
const num=v=>{v=+v;if(!Number.isFinite(v)||v<0||v>1e6)throw bad('رقم غير صحيح');return v};
const GR=['أولى إعدادي','تانية إعدادي','تالتة إعدادي','أولى ثانوي','تانية ثانوي','تالتة ثانوي'];
const r2=n=>Math.round(n*100)/100;
// ---------- المنطق المالي ----------
function enroll(sid,cid,ref,method,amount,route){ // يسجل الاشتراك ويثبت تقسيم الفلوس وقت الدفع. route: platform | owed | own
  const c=one('select c.*,t.pct from courses c join teachers t on t.id=c.tid where c.id=?',cid);if(!c)throw bad('كورس غير موجود');
  if(one('select 1 from subs where sid=? and cid=?',sid,cid))return;
  const own=route==='own',fee=+getS('fee'),g=amount??c.price,a=own?0:r2(g*c.pct/100),f=own?0:r2(g*fee/100);
  const sid2=Number(run('insert into subs(sid,cid,ts,ref,method,g,a,f,t,route) values(?,?,?,?,?,?,?,?,?,?)',sid,cid,Date.now(),ref,method,g,a,f,r2(g-a-f),route||'platform').lastInsertRowid);
  run("insert into ledger(ts,kind,sub_id,ref,sid,cid,tid,gross,platform,service,teacher,route,method) values(?,'sale',?,?,?,?,?,?,?,?,?,?,?)",Date.now(),sid2,ref,sid,cid,c.tid,g,a,f,r2(g-a-f),route||'platform',method);
  if(EXT)EXT.afterEnroll(c.tid);
}
const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
// ---------- المدفوعات (أكتر من طريقة، بتتضبط من إعدادات المدير) ----------
const REG=INT.REG,cur=()=>getS('currency')||'EGP',brand=()=>getS('brand')||'منصتي';
const fcfg=()=>{if(INT.isOn('fawry')){const c=INT.cfgOf('fawry');if(c.merchant_code&&c.secure_key)return{code:c.merchant_code,key:c.secure_key,base:c.base.replace(/\/$/,''),on:true}}if(FAWRY.code&&FAWRY.key)return{code:FAWRY.code,key:FAWRY.key,base:FAWRY.base,on:true};return{on:false}};
const expiryDays=()=>{const d=Math.floor(+getS('fawry_expiry_days'));return d>=1&&d<=30?d:10}; // الافتراضي 10 أيام، المدير يغيّره
async function fawryCharge(f,p,c,u,exp){
  const body={merchantCode:f.code,merchantRefNum:p,customerName:u.name,customerMobile:u.phone,customerEmail:FAWRY.email,paymentMethod:'PAYATFAWRY',amount:two(c.price),currencyCode:'EGP',description:c.title,paymentExpiry:exp||Date.now()+expiryDays()*864e5,chargeItems:[{itemId:String(c.id),description:c.title,price:two(c.price),quantity:1}]};
  body.signature=sha(f.code+p+''+'PAYATFAWRY'+two(c.price)+f.key);
  const r=await INT.hx(INT.safeUrl(f.base,'Fawry')+'/ECommerceWeb/Fawry/payments/charge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=r.json||{};
  if(!r.ok||j.statusCode!==200){if(EXT3)EXT3.gwlog('charge_failed',p,j.statusDescription||('HTTP '+r.status));throw new Err(502,'فوري رفض الطلب: '+(j.statusDescription||r.status))}return j.referenceNumber;
}
// حالة العملية من فوري مباشرة (Get Payment Status V2 بتوقيع SHA-256). بترجّع null لو الاتصال فشل أو الرد مش صالح
async function fawryStatus(f,ref){
  if(!f.on)return FAWRY.demo?{demo:true,status:'PAID',amount:null}:null;
  let r;try{r=await INT.hx(`${INT.safeUrl(f.base,'Fawry')}/ECommerceWeb/Fawry/payments/status/v2?merchantCode=${encodeURIComponent(f.code)}&merchantRefNumber=${encodeURIComponent(ref)}&signature=${sha(f.code+ref+f.key)}`)}catch(e){if(EXT3)EXT3.gwlog('status_error',ref,e.message);return null}
  const j=r.json;if(!r.ok||!j||typeof j!=='object'){if(EXT3)EXT3.gwlog('status_error',ref,'HTTP '+r.status);return null}
  if(j.merchantRefNumber&&String(j.merchantRefNumber)!==ref)return{status:'MISMATCH',amount:null,why:'رقم الطلب في رد فوري مش مطابق'};
  return{status:String(j.paymentStatus||j.orderStatus||'').toUpperCase(),amount:j.paymentAmount!=null?+j.paymentAmount:null,fawryRef:j.fawryRefNumber||j.referenceNumber||null,currency:j.currencyCode||j.currency||null}}
const stOk=(st,amount)=>!!st&&(st.demo||(st.status==='PAID'&&st.amount!==null&&Math.abs(st.amount-amount)<0.01&&(!st.currency||String(st.currency).toUpperCase()==='EGP')));
async function fawryPaid(f,ref,amount){return stOk(await fawryStatus(f,ref),amount)}
// بيتأكد من مزوّد الدفع مباشرة قبل التفعيل (مبيثقش في أي طلب جاي من برا). آمن للتكرار: التفعيل بيحصل مرة واحدة بس
function applyFawryState(p,st){const now=Date.now();let ns=null,note=null;
  if(st.status==='PAID'||st.status==='MISMATCH'){ns='under_review';note=st.why||(st.amount===null?'فوري أكد الدفع من غير مبلغ':`المبلغ المدفوع ${st.amount} مش مطابق للطلب ${p.amount}`+(st.currency&&String(st.currency).toUpperCase()!=='EGP'?' / عملة '+st.currency:''))}
  else if(st.status==='EXPIRED')ns='expired';else if(st.status==='CANCELED'||st.status==='CANCELLED')ns='cancelled';else if(st.status==='FAILED')ns='failed';
  else if(p.expires_at&&now>p.expires_at+3600e3)ns='expired';
  run('update payments set last_check=?,note=coalesce(?,note) where ref=?',now,note,p.ref);
  if(ns&&ns!==p.status&&run("update payments set status=? where ref=? and status in ('pending','under_review')",ns,p.ref).changes===1){audit('payment_'+ns,'s'+p.sid,p.ref+(note?' — '+note:''));
    if(ns==='under_review')run("insert into alerts(ts,kind,tid,msg,seen) values(?,'payment_review',0,?,0)",now,`دفعة محتاجة مراجعة (${p.ref}): ${note}`)}}
async function settle(ref){
  const p=one('select * from payments where ref=?',ref);if(!p)throw bad('عملية غير موجودة');if(p.status==='paid')return true;if(!['pending','under_review'].includes(p.status))return false;
  const m=p.method||'fawry';let ok=false,st=null;
  if(m==='fawry'){st=await fawryStatus(p.mtid?EXT.tfcfg(p.mtid):fcfg(),ref);if(!st){run('update payments set last_check=?,note=? where ref=?',Date.now(),'تعذّر الاتصال بفوري، هيتعاد الفحص تلقائيًا',ref);return false}
    ok=stOk(st,p.amount);if(!ok){applyFawryState(p,st);return false}}
  else if(m==='stripe')ok=await INT.stripe.paid(INT.cfgOf('stripe'),p.fref,p.amount,cur());
  if(!ok)return false;
  let first=false;tx(()=>{if(run("update payments set status='paid',paid_ts=?,fawry_ref=?,note=NULL where ref=? and status in ('pending','under_review')",Date.now(),st?.fawryRef||null,ref).changes===1){first=true;enroll(p.sid,p.cid,ref,m,p.amount,p.route||'platform');run('update payments set activated_ts=? where ref=?',Date.now(),ref)}});
  if(first){if(p.mtid&&EXT.tfcfg(p.mtid).on)EXT.markVerified(p.mtid);audit('payment_paid','s'+p.sid,m+' '+ref)}return true;
}
const payMethods=()=>{const o=[];if(fcfg().on||FAWRY.demo)o.push({id:'f',name:'Fawry — فوري'});if(INT.isOn('stripe'))o.push({id:'stripe',name:'بطاقة بنكية (Stripe)'});for(const id of['instapay','vodafone_cash','bank'])if(INT.isOn(id))o.push({id:'m:'+id,name:REG[id].name.split(' — ')[0]+' (تحويل)'});return o};
const notify=(phone,text,ev)=>INT.notify(phone,text,ev,getS('country_code')||'+20',(id,m)=>audit('notify_fail',id,m)).catch(()=>{});
// ---------- الحالة حسب الصلاحية ----------
function state(u){
  const st={me:null,settings:{fee:+getS('fee'),brand:brand(),currency:cur(),symbol:getS('symbol')||'ج',pay:payMethods(),video:INT.videoOn(),mfa:u?.role==='admin'?!!getS('admin_totp'):undefined},mine:null,subs:[]};
  if(u?.role==='admin')st.me={role:'admin',id:0};
  if(u?.role==='teacher'){const t=one('select id,name,subject,bio,loc_name,loc_addr,loc_map,loc_phone,lock,pv,contract,can_fawry,can_domain from teachers where id=?',u.uid);st.me={role:'teacher',id:t.id,name:t.name};st.mine=t}
  if(u?.role==='student'){const s=one('select id,name,phone,grade,wallet,status from students where id=?',u.uid);st.me={role:'student',id:s.id,name:s.name};st.mine=s;st.subs=q('select cid from subs where sid=?',s.id).map(x=>x.cid)}
  return st;
}
// ---------- الطلبات ----------
const R=[];const on=(m,p,fn)=>R.push([m,new RegExp('^'+p.replace(/:id/g,'(\\d+)')+'$'),fn]);
on('GET','/api/state',(b,u)=>state(u));
const authFail=(tbl,row,ip,who)=>{const n=(row.fail_n||0)+1;if(n>=5){run(`update ${tbl} set fail_n=0,lock_until=? where id=?`,Date.now()+15*60e3,row.id);audit('lockout',who,tbl+':'+row.id,ip)}else run(`update ${tbl} set fail_n=? where id=?`,n,row.id)};
const FAKE=hashPw('x');
on('POST','/api/login',(b,u,ctx)=>{
  let t;const ip=ctx.ip;
  if(b.role==='admin'){
    const lk=Number(getS('admin_lock')||0),fn=Number(getS('admin_fail')||0);if(lk>Date.now())throw new Err(429,'الحساب مقفول مؤقتًا، جرب بعد 15 دقيقة');
    const okU=b.user===getS('admin_user'),okP=chkPw(b.pass,getS('admin_hash')),sec=getS('admin_totp');
    if(okU&&okP&&sec&&!totpOk(sec,b.otp)){audit('admin_login_otp_fail','admin','',ip);if(!b.otp)throw bad('أدخل كود التحقق (Google Authenticator)');}
    else if(okU&&okP){t=newSession('admin',0);setS('admin_fail',0);audit('admin_login','admin','',ip)}
    if(!t){if(fn+1>=5){setS('admin_fail',0);setS('admin_lock',Date.now()+15*60e3);audit('admin_lockout','admin','',ip)}else setS('admin_fail',fn+1);audit('admin_login_fail','admin','',ip)}
  }else if(b.role==='teacher'){const x=one('select * from teachers where slug=?',str(b.slug,20));
    if(x){const m=lockMsg(x);if(m)throw new Err(429,m);if(chkPw(b.pass,x.hash)){t=newSession('teacher',x.id);run('update teachers set fail_n=0 where id=?',x.id);audit('teacher_login','t'+x.id,'',ip)}else authFail('teachers',x,ip,'t'+x.id)}else chkPw(b.pass,FAKE)}
  else{const s=one('select * from students where phone=?',str(b.phone,15));
    if(!s)chkPw(b.pass,FAKE);else{const m=lockMsg(s);if(m)throw new Err(429,m);
      if(chkPw(b.pass,s.hash)){if(s.status==='pending')throw bad('طلبك لسه قيد المراجعة');if(s.status==='rejected')throw bad('تم رفض الطلب، تواصل مع الدعم');t=newSession('student',s.id);run('update students set fail_n=0 where id=?',s.id)}else authFail('students',s,ip,'s'+s.id)}}
  if(!t)throw new Err(401,'بيانات الدخول غلط');return{token:t};
});
on('GET','/api/tslug/([\\w-]+)',(b,u,c,slug)=>{const t=one('select id,name from teachers where slug=?',slug);if(!t)throw new Err(404,'الرابط غير صحيح');return t});
on('POST','/api/logout',(b,u)=>{if(u)run('delete from sessions where token=?',u.token);return{ok:1}});
on('POST','/api/register',(b,u,ctx)=>{
  const name=str(b.name,120),phone=str(b.phone,15),nid=str(b.nid,14),pass=str(b.pass,100),grade=str(b.grade,40);
  if(name.split(/\s+/).length<4)throw bad('اكتب الاسم رباعي');if(!/^01\d{9}$/.test(phone))throw bad('رقم الهاتف غير صحيح');if(!/^\d{14}$/.test(nid))throw bad('الرقم القومي 14 رقم');
  if(pass.length<6)throw bad('كلمة السر 6 على الأقل');if(!GR.includes(grade))throw bad('صف غير صحيح');if(one('select 1 from students where phone=?',phone))throw bad('الرقم مسجل بالفعل');
  run('insert into students(name,phone,grade,nid,hash,status,wallet,ts) values(?,?,?,?,?,?,0,?)',name,phone,grade,nid,hashPw(pass),'pending',Date.now());return{ok:1};
});
const student=u=>{need(u?.role==='student','سجل دخول الأول');return one('select * from students where id=?',u.uid)};
on('POST','/api/pay',async(b,u,ctx)=>{
  const s=student(u),c=one('select * from courses where id=?',+b.cid);if(!c)throw bad('كورس غير موجود');
  if(isExpired(c))throw new Err(403,'الكورس ده انتهى، مفيش اشتراك جديد فيه');
  if(one('select 1 from subs where sid=? and cid=?',s.id,c.id)||c.price===0)return{ok:1};
  const m=String(b.method||''),rt=EXT.routeFor(c,m);
  if(m==='w')return tx(()=>{const w=one('select wallet from students where id=?',s.id).wallet;if(w<c.price)throw bad('رصيدك مش كفاية، اشحن المحفظة');
    run('update students set wallet=wallet-? where id=?',c.price,s.id);enroll(s.id,c.id,'wallet','wallet',c.price,'platform');return{ok:1}});
  const ref=rnd(10,'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'),ins=(m2,fref,exp)=>run('insert into payments(ref,sid,cid,amount,status,fref,ts,method,mtid,route,expires_at) values(?,?,?,?,?,?,?,?,?,?,?)',ref,s.id,c.id,c.price,'pending',fref,Date.now(),m2,rt.mtid,rt.route,exp||null);
  if(m==='f'){const f=rt.mtid?(rt.f||{on:false}):fcfg();if(!f.on&&!FAWRY.demo)throw bad('الدفع بفوري لسه مش متفعل');const exp=Date.now()+expiryDays()*864e5,fref=f.on?await fawryCharge(f,ref,c,s,exp):'DEMO'+ref;ins('fawry',fref,exp);return{ref,fref,amount:c.price,expires_at:exp}}
  if(m==='stripe'){if(!INT.isOn('stripe'))throw bad('الدفع بالبطاقة مش متفعل');const pub=(getS('public_url')||ctx.origin||'').replace(/\/$/,'');if(!/^https?:\/\//.test(pub))throw bad('المدير لازم يضبط "الرابط العام للموقع" من الإعدادات');
    const ss=await INT.stripe.create(INT.cfgOf('stripe'),{ref,amount:c.price,currency:cur(),title:c.title,successUrl:pub+'/#paid',cancelUrl:pub+'/'});ins('stripe',ss.id);return{ref,url:ss.url}}
  if(m.startsWith('m:')){const id=m.slice(2);if(!REG[id]?.manual||!INT.isOn(id))throw bad('طريقة الدفع دي مش متاحة');
    const old=one("select ref from payments where sid=? and cid=? and method=? and status in ('awaiting','review')",s.id,c.id,m),r2=old?old.ref:ref;
    if(!old)run('insert into payments(ref,sid,cid,amount,status,fref,ts,method) values(?,?,?,?,?,?,?,?)',ref,s.id,c.id,c.price,'awaiting','',Date.now(),m);
    const cfg=INT.cfgOf(id);return{ref:r2,manual:{name:REG[id].name,amount:c.price,fields:REG[id].fields.map(f=>({l:f.l,v:cfg[f.k]})).filter(x=>x.v)}}}
  throw bad('طريقة دفع غير معروفة');
});
on('POST','/api/pay/manual',(b,u)=>{const s=student(u),p=one('select * from payments where ref=?',str(b.ref,20)),note=str(b.note,300);need(p&&p.sid===s.id);if(!note)throw bad('اكتب رقم العملية أو بيانات التحويل');if(!['awaiting','review'].includes(p.status))throw bad('العملية دي اتقفلت');
  run("update payments set status='review',note=? where ref=?",note,p.ref);audit('payment_review','s'+s.id,p.method+' '+p.ref);return{ok:1}});
on('POST','/api/pay/check',async(b,u)=>{const s=student(u),p=one('select * from payments where ref=?',str(b.ref,20));need(p&&p.sid===s.id);return{paid:await settle(p.ref)}});
on('POST','/api/stripe/webhook',async(b,u,ctx)=>{const ev=INT.stripe.verify(INT.cfgOf('stripe'),ctx.raw,ctx.sig);if(!ev)throw new Err(400,'توقيع غير صحيح');
  if(ev.type==='checkout.session.completed'){const ref=ev.data?.object?.metadata?.ref;if(ref&&one('select 1 from payments where ref=?',String(ref)))await settle(String(ref))}return{received:true}});
on('POST','/api/charge',(b,u)=>{const s=student(u);return tx(()=>{const c=one('select * from codes where code=?',str(b.code,20).toLowerCase());if(!c||c.used_by)throw bad('كود غير صحيح أو مستخدم');
  run('update codes set used_by=?,used_ts=? where code=?',s.id,Date.now(),c.code);run('update students set wallet=wallet+? where id=?',c.amount,s.id);return{ok:1}})});
on('POST','/api/post',(b,u)=>{const s=student(u);run('insert into posts(sid,name,text,ts) values(?,?,?,?)',s.id,s.name,str(b.text,500),Date.now());return{ok:1}});
// كورسات ومحتوى (مدير أو صاحب الكورس)
// ===== قوائم مقسّمة صفحات (مبنية لحجم كبير: 100 ألف طالب / 7000 كورس) =====
const pageOf=qs=>{const lim=Math.min(Math.max(+qs.get('limit')||24,1),100),pg=Math.max(+qs.get('page')||1,1);return{lim,off:(pg-1)*lim,pg}};
const like=s=>'%'+String(s).replace(/[\\%_]/g,'\\$&')+'%';
const cache=new Map();const cached=(k,ms,fn)=>{const c=cache.get(k);if(c&&c.t>Date.now())return c.v;const v=fn();cache.set(k,{v,t:Date.now()+ms});return v};
const SUMS=(cond,hide)=>{const C=hide?cond+" and s.route<>'own'":cond;return`(select count(*) from subs s ${C}) n,(select coalesce(sum(s.g),0) from subs s ${C}) g,(select coalesce(sum(s.a),0) from subs s ${C}) a,(select coalesce(sum(s.f),0) from subs s ${C}) f,(select coalesce(sum(s.t),0) from subs s ${C}) t,(select coalesce(sum(s.a+s.f),0) from subs s ${C} and s.route='owed') o`};
on('GET','/api/courses',(b,u,ctx)=>{
  const qs=ctx.qs,{lim,off,pg}=pageOf(qs),w=[],p=[],grade=qs.get('grade'),qq=(qs.get('q')||'').slice(0,60),tid=ctx.site?.tid||+qs.get('tid')||0,mine=qs.get('mine')==='1';
  if(grade){w.push('c.grade=?');p.push(grade)}if(qq){w.push("(c.title like ? escape '\\' or c.subject like ? escape '\\' or t.name like ? escape '\\')");p.push(like(qq),like(qq),like(qq))}if(tid){w.push('c.tid=?');p.push(tid)}
  {const kd=qs.get('kind');if(kd==='exam'||kd==='course'){w.push('c.kind=?');p.push(kd)}else if(kd!=='all'&&!mine&&u?.role!=='admin')w.push("c.kind='course'")}
  if(mine){if(u?.role==='teacher'){w.push('c.tid=?');p.push(u.uid)}else if(u?.role==='student'){w.push('exists(select 1 from subs where sid=? and cid=c.id)');p.push(u.uid)}}
  const priv=u?.role==='admin'||(u?.role==='teacher'&&mine),wh=w.length?'where '+w.join(' and '):'',stu=u?.role==='student';
  const total=one(`select count(*) n from courses c join teachers t on t.id=c.tid ${wh}`,...p).n;
  const rows=q(`select c.id,c.tid,t.name tname,t.pv tpv,c.cv,c.grade,c.title,c.price,c.old_price,c.subject,c.kind,c.ends_at,substr(c.descr,1,140) descr,(select count(*) from lectures where cid=c.id) nl${stu?',exists(select 1 from subs where sid=? and cid=c.id) sub':''}${priv?','+SUMS('where s.cid=c.id',u?.role==='admin'):''} from courses c join teachers t on t.id=c.tid ${wh} order by c.id desc limit ? offset ?`,...(stu?[u.uid]:[]),...p,lim,off);
  return{total,page:pg,limit:lim,rows};
});
on('GET','/api/teachers',(b,u,ctx)=>{
  const qs=ctx.qs,{lim,off,pg}=pageOf(qs),w=[],p=[],grade=qs.get('grade'),qq=(qs.get('q')||'').slice(0,60),adm=u?.role==='admin';
  if(grade){w.push('exists(select 1 from courses where tid=t.id and grade=?)');p.push(grade)}if(qq){w.push("t.name like ? escape '\\'");p.push(like(qq))}if(qs.get('loc')==='1')w.push("(coalesce(t.loc_name,'')!='' or coalesce(t.loc_addr,'')!='')");
  if(ctx.site?.tid){w.push('t.id=?');p.push(ctx.site.tid)}
  const wh=w.length?'where '+w.join(' and '):'',total=one(`select count(*) n from teachers t ${wh}`,...p).n;
  const rows=q(`select t.id,t.name,t.subject,t.pv,t.lock,t.loc_name,t.loc_addr,t.loc_map,t.loc_phone,(select count(*) from courses where tid=t.id) nc${adm?',t.slug,t.pct,t.contract,t.plan_id,t.sub_until,t.cap_extra,t.can_fawry,t.can_domain,t.phone,t.handle,'+SUMS('join courses c on c.id=s.cid where c.tid=t.id',true):''} from teachers t ${wh} order by t.id desc limit ? offset ?`,...p,lim,off);if(adm)EXT.decorate(rows);
  return{total,page:pg,limit:lim,rows};
});
on('GET','/api/teachers/:id',(b,u,c,id)=>{const t=one('select id,name,subject,bio,loc_name,loc_addr,loc_map,loc_phone,lock,pv from teachers where id=?',+id);if(!t)throw new Err(404,'غير موجود');return t});
on('GET','/api/admin/overview',(b,u)=>{admin(u);return cached('ov',15e3,()=>({students:one("select count(*) total,sum(status='pending') pending from students"),teachers:one('select count(*) n from teachers').n,courses:one('select count(*) n from courses').n,lectures:one('select count(*) n from lectures').n,subs:one("select count(*) n,coalesce(sum(g),0) g,coalesce(sum(a),0) a,coalesce(sum(f),0) f,coalesce(sum(t),0) t from subs where route<>'own'"),alerts:one('select count(*) n from alerts where seen=0').n}))});
on('GET','/api/teacher/overview',(b,u)=>{need(u?.role==='teacher');const own='join courses c on c.id=s.cid where c.tid=?';
  return{totals:one(`select count(*) n,coalesce(sum(s.g),0) g,coalesce(sum(s.a),0) a,coalesce(sum(s.f),0) f,coalesce(sum(s.t),0) t from subs s ${own}`,u.uid),
    byGrade:q('select c.grade,count(distinct c.id) courses,(select count(*) from subs s2 join courses c2 on c2.id=s2.cid where c2.tid=c.tid and c2.grade=c.grade) n,(select coalesce(sum(s2.g),0) from subs s2 join courses c2 on c2.id=s2.cid where c2.tid=c.tid and c2.grade=c.grade) g from courses c where c.tid=? group by c.grade',u.uid)}});
on('GET','/api/admin/students',(b,u,ctx)=>{admin(u);const qs=ctx.qs,{lim,off,pg}=pageOf(qs),w=[],p=[],st=qs.get('status'),qq=(qs.get('q')||'').slice(0,60);
  if(st){w.push('status=?');p.push(st)}if(qq){w.push("(name like ? escape '\\' or phone like ? escape '\\')");p.push(like(qq),like(qq))}const wh=w.length?'where '+w.join(' and '):'';
  return{total:one(`select count(*) n from students ${wh}`,...p).n,page:pg,limit:lim,rows:q(`select id,name,phone,grade,nid,status,wallet,ts from students ${wh} order by id desc limit ? offset ?`,...p,lim,off)}});
on('GET','/api/admin/codes',(b,u,ctx)=>{admin(u);const {lim,off,pg}=pageOf(ctx.qs);return{total:one('select count(*) n from codes').n,page:pg,limit:lim,rows:q('select code,amount,used_by from codes order by rowid desc limit ? offset ?',lim,off)}});
on('GET','/api/admin/audit',(b,u,ctx)=>{admin(u);const {off,pg}=pageOf(ctx.qs);return{total:one('select count(*) n from audit').n,page:pg,limit:24,rows:q('select ts,ip,actor,ev,detail from audit order by id desc limit 24 offset ?',off)}});
on('GET','/api/posts',()=>({rows:q('select name,text from posts order by id desc limit 60')}));
// MFA للمدير
on('POST','/api/admin/mfa/setup',(b,u)=>{admin(u);if(getS('admin_totp'))throw bad('مفعّل بالفعل');const sec=b32enc(crypto.randomBytes(20));setS('admin_totp_pending',sec);return{secret:sec,url:`otpauth://totp/EduPlatform:admin?secret=${sec}&issuer=EduPlatform`}});
on('POST','/api/admin/mfa/enable',(b,u)=>{admin(u);const sec=getS('admin_totp_pending');if(!sec||!totpOk(sec,b.code))throw bad('الكود غير صحيح');setS('admin_totp',sec);setS('admin_totp_pending','');return{ok:1}});
on('POST','/api/admin/mfa/disable',(b,u)=>{admin(u);const sec=getS('admin_totp');if(!chkPw(b.pass,getS('admin_hash'))||!totpOk(sec,b.code))throw bad('بيانات غير صحيحة');setS('admin_totp','');return{ok:1}});

// ===== كورسات / محاضرات / محتوى / أسئلة =====
const owns=(u,cid)=>{const c=one('select * from courses where id=?',cid);need(c,'غير موجود');need(u?.role==='admin'||(u?.role==='teacher'&&c.tid===u.uid));return c};
const ownsL=(u,lid)=>{const l=one('select * from lectures where id=?',lid);need(l,'غير موجود');owns(u,l.cid);return l};
const deleteVideoIfUnused=m=>{const hit=/^\/api\/videos\/(\d+)$/.exec(m.url||'');if(!hit||one('select 1 from media where url=? and id<>?',m.url,m.id))return;const ext=m.mime==='video/webm'?'webm':'mp4',file=path.join(VIDEO_DIR,`${hit[1]}.${ext}`);if(fs.existsSync(file))fs.unlinkSync(file)};
const url=(v,max=1000)=>{v=str(v,max);if(v&&!/^https?:\/\//i.test(v))throw bad('الرابط لازم يبدأ بـ http أو https');return v};
const img=v=>{v=str(v,220000);if(!v)return'';if(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)||/^https?:\/\//i.test(v))return v;throw bad('صورة غير صالحة')};
const iso=v=>{v=str(v,40);if(!v)return null;if(isNaN(Date.parse(v)))throw bad('تاريخ غير صحيح');return new Date(v).toISOString()};
function courseFields(b,old){
  const price=num(b.price??old?.price??0),op=num(b.old_price??old?.old_price??0);if(op&&op<price)throw bad('السعر قبل الخصم لازم يكون أكبر من بعده');
  const grade=str(b.grade??old?.grade,40);if(!GR.includes(grade))throw bad('صف غير صحيح');const title=str(b.title??old?.title,150);if(!title)throw bad('اكتب اسم الكورس');
  return[grade,title,price,op,str(b.subject??old?.subject,60),str(b.descr??old?.descr,1500),b.cover!==undefined?img(b.cover):(old?.cover||''),b.group_url!==undefined?url(b.group_url):(old?.group_url||'')];
}
on('POST','/api/courses',(b,u)=>{need(u&&u.role!=='student');const tid=u.role==='admin'?+b.tid:u.uid;need(one('select 1 from teachers where id=?',tid),'مدرس غير موجود');
  const f=courseFields(b),ea=endsAt(b.ends_at);return{id:Number(run('insert into courses(tid,grade,title,price,old_price,subject,descr,cover,group_url,cv,ends_at) values(?,?,?,?,?,?,?,?,?,?,?)',tid,...f,f[6]?Date.now():0,ea).lastInsertRowid)}});
// تجديد الكورس / تغيير تاريخ الانتهاء. المحتوى والمشتركين والأرباح كلها بتفضل زي ما هي
on('POST','/api/courses/:id/renew',(b,u,c,id)=>{const o=owns(u,+id),ea=endsAt(b.ends_at);if(ea===null)throw bad('اكتب تاريخ الانتهاء الجديد');run('update courses set ends_at=? where id=?',ea,o.id);audit('course_renewed','u'+u.uid,`c${o.id} → ${new Date(ea).toISOString()}`,c.ip);return{ok:1,ends_at:ea}});
on('POST','/api/courses/:id/edit',(b,u,c,id)=>{const o=owns(u,+id);run('update courses set grade=?,title=?,price=?,old_price=?,subject=?,descr=?,cover=?,group_url=?,cv=? where id=?',...courseFields(b,o),b.cover!==undefined?Date.now():o.cv,+id);return{ok:1}});
on('DELETE','/api/courses/:id',(b,u,c,id)=>{owns(u,+id);if(one('select 1 from subs where cid=?',+id))throw new Err(409,'الكورس عليه مشتركين ومسجّل له أرباح، مش ممكن حذفه');const files=q("select m.id,m.url,m.mime from media m join lectures l on l.id=m.lid where l.cid=? and m.url like '/api/videos/%'",+id);run('delete from courses where id=?',+id);files.forEach(deleteVideoIfUnused);return{ok:1}});
on('POST','/api/teachers/:id/profile',(b,u,c,id)=>{need(u&&(u.role==='admin'||(u.role==='teacher'&&u.uid===+id)));need(one('select 1 from teachers where id=?',+id),'غير موجود');
  const ph=b.photo!==undefined,old=one('select photo,pv from teachers where id=?',+id);run('update teachers set photo=?,pv=?,bio=?,loc_name=?,loc_addr=?,loc_map=?,loc_phone=?,lock=? where id=?',ph?img(b.photo):old.photo,ph?Date.now():old.pv,str(b.bio,1500),str(b.loc_name,120),str(b.loc_addr,300),url(b.loc_map),str(b.loc_phone,30),b.lock?1:0,+id);return{ok:1}});
on('POST','/api/teacher/password',(b,u)=>{need(u?.role==='teacher','للمدرس فقط');const t=one('select hash from teachers where id=?',u.uid);need(t,'حساب المدرس غير موجود');
  if(!chkPw(str(b.current,100),t.hash))throw bad('كلمة المرور الحالية غير صحيحة');const pass=str(b.new_pass,100);if(pass.length<8)throw bad('كلمة المرور الجديدة لازم تكون 8 أحرف على الأقل');
  if(pass!==str(b.confirm,100))throw bad('تأكيد كلمة المرور غير مطابق');run('update teachers set hash=? where id=?',hashPw(pass),u.uid);
  run("delete from sessions where role='teacher' and uid=? and token<>?",u.uid,u.token);return{ok:1}});
on('POST','/api/courses/:id/lectures',(b,u,c,id)=>{owns(u,+id);const t=str(b.title,150);if(!t)throw bad('اكتب عنوان المحاضرة');const pos=(one('select max(pos) m from lectures where cid=?',+id).m||0)+1;
  return{id:Number(run('insert into lectures(cid,title,descr,release_at,pos) values(?,?,?,?,?)',+id,t,str(b.descr,500),iso(b.release_at),pos).lastInsertRowid)}});
on('POST','/api/lectures/:id/edit',(b,u,c,id)=>{const l=ownsL(u,+id);run('update lectures set title=?,descr=?,release_at=? where id=?',str(b.title??l.title,150),str(b.descr??l.descr,500),b.release_at!==undefined?iso(b.release_at):l.release_at,+id);return{ok:1}});
on('DELETE','/api/lectures/:id',(b,u,c,id)=>{ownsL(u,+id);const files=q("select id,url,mime from media where lid=? and url like '/api/videos/%'",+id);run('delete from lectures where id=?',+id);files.forEach(deleteVideoIfUnused);return{ok:1}});
on('POST','/api/courses/:id/copy-lessons',(b,u,c,id)=>{const src=owns(u,+id),entries=Array.isArray(b.lessons)?b.lessons:[];if(!entries.length||entries.length>100)throw bad('اختار من محاضرة واحدة إلى 100 محاضرة');
  const ids=entries.map(x=>+(x&&x.id));if(ids.some(x=>!Number.isInteger(x)||x<1)||new Set(ids).size!==ids.length)throw bad('اختيار المحاضرات غير صحيح');
  const originals=q(`select * from lectures where cid=? and id in (${ids.map(()=>'?').join(',')})`,src.id,...ids);if(originals.length!==ids.length)throw bad('فيه محاضرة مش موجودة في الكورس الأصلي');
  const byId=new Map(originals.map(x=>[x.id,x])),title=str(b.title,150);if(!title)throw bad('اكتب اسم الكورس الجديد');
  const fields=courseFields({grade:b.grade??src.grade,title,price:b.price??src.price,old_price:b.old_price??src.old_price,subject:b.subject??src.subject,descr:b.descr??src.descr,cover:b.cover??src.cover,group_url:b.group_url??src.group_url},src);
  return tx(()=>{const cid=Number(run('insert into courses(tid,grade,title,price,old_price,subject,descr,cover,group_url,cv,ends_at) values(?,?,?,?,?,?,?,?,?,?,?)',src.tid,...fields,fields[6]?Date.now():src.cv||0,endsAt(b.ends_at)).lastInsertRowid);
    for(let i=0;i<entries.length;i++){const old=byId.get(ids[i]),item=entries[i],release=item.release_at===undefined?null:iso(item.release_at),lid=Number(run('insert into lectures(cid,title,descr,release_at,pos) values(?,?,?,?,?)',cid,old.title,old.descr,release,i+1).lastInsertRowid);
      for(const m of q('select sec,type,title,url,mime,size from media where lid=? order by id',old.id))run('insert into media(lid,sec,type,title,url,mime,size) values(?,?,?,?,?,?,?)',lid,m.sec,m.type,m.title,m.url,m.mime||null,m.size||0);
      for(const x of q('select kind,text,opts,correct,img from questions where lid=? order by id',old.id))run('insert into questions(lid,kind,text,opts,correct,img) values(?,?,?,?,?,?)',lid,x.kind,x.text,x.opts,x.correct,x.img||'');
      if(EXT2?.cloneLectureExams)EXT2.cloneLectureExams(old.id,lid,cid,src.tid);
    }return{id:cid,lessons:entries.length}});
});
on('POST','/api/lectures/:id/media',(b,u,c,id)=>{ownsL(u,+id);const sec=str(b.sec,10),type=str(b.type,1);if(!['explain','extra'].includes(sec)||!['v','p'].includes(type))throw bad('نوع غير صحيح');
  if(sec==='explain'&&type!=='v')throw bad('قسم الشرح فيديوهات فقط');const u2=url(b.url);if(!u2)throw bad('الرابط مطلوب');if(type==='v'){let vu;try{vu=new URL(u2)}catch{throw bad('رابط الفيديو غير صحيح')}if(vu.protocol!=='https:')throw bad('رابط الفيديو لازم يكون HTTPS عشان يشتغل بأمان');const vp=INT.videoProvider(u2);if(!vp)throw bad('رابط الفيديو لازم يكون من مزوّد مدعوم (YouTube / Vimeo / Bunny / Cloudflare أو رابط mp4/m3u8 مباشر)');if(!INT.isOn(vp))throw bad('مزوّد الفيديو '+REG[vp].name+' مش مفعّل من إدارة المنصة')}run('insert into media(lid,sec,type,title,url) values(?,?,?,?,?)',+id,sec,type,str(b.title,150)||'بدون عنوان',u2);return{ok:1}});
on('DELETE','/api/media/:id',(b,u,c,id)=>{const m=one('select * from media where id=?',+id);need(m,'غير موجود');ownsL(u,m.lid);run('delete from media where id=?',+id);deleteVideoIfUnused(m);return{ok:1}});
on('POST','/api/lectures/:id/questions',(b,u,c,id)=>{ownsL(u,+id);const list=Array.isArray(b.list)?b.list:[b];if(!list.length||list.length>100)throw bad('عدد الأسئلة غير صحيح');
  tx(()=>{for(const x of list){const kind=str(x.kind,4),text=str(x.text,1000),image=img(x.img),opts=(Array.isArray(x.opts)?x.opts:[]).map(o=>str(o,300)).filter(Boolean),cor=+x.correct;
    if(!['quiz','hw'].includes(kind))throw bad('نوع غير صحيح');if(!text&&!image)throw bad('اكتب السؤال أو ارفع صورته');if(opts.length<2||opts.length>6)throw bad('من 2 إلى 6 اختيارات');if(!Number.isInteger(cor)||cor<0||cor>=opts.length)throw bad('اختر الإجابة الصحيحة');
    run('insert into questions(lid,kind,text,opts,correct,img) values(?,?,?,?,?,?)',+id,kind,text,JSON.stringify(opts),cor,image)}});return{ok:list.length}});
on('DELETE','/api/questions/:id',(b,u,c,id)=>{const x=one('select * from questions where id=?',+id);need(x,'غير موجود');ownsL(u,x.lid);run('delete from questions where id=?',+id);return{ok:1}});
// ----- منطق الفتح والقفل (بيتطبق على السيرفر فقط) -----
const endsAt=v=>{if(v===undefined||v===null||v==='')return null;let t=typeof v==='number'?v:(/^\d{4}-\d{2}-\d{2}$/.test(String(v))?Date.parse(v+'T23:59:59+02:00'):Date.parse(v));if(!Number.isFinite(t))throw bad('تاريخ الانتهاء غير صحيح');if(t<=Date.now())throw bad('تاريخ الانتهاء لازم يكون في المستقبل');if(t>Date.now()+5*365*864e5)throw bad('تاريخ الانتهاء بعيد جدًا (أقصى حد 5 سنين)');return t};
const isExpired=c=>!!(c&&c.ends_at&&c.ends_at<Date.now());
const priv=(u,c)=>u&&(u.role==='admin'||(u.role==='teacher'&&u.uid===c.tid));
const subscribed=(u,c)=>!isExpired(c)&&(c.price===0||(u?.role==='student'&&!!one('select 1 from subs where sid=? and cid=?',u.uid,c.id)));
const done=(sid,lid,kind)=>sid?one('select score,total,ts from attempts where sid=? and lid=? and kind=?',sid,lid,kind):null;
function lecStates(u,c){
  const P=priv(u,c),sub=P||subscribed(u,c),sid=u?.role==='student'?u.uid:0,t=one('select lock from teachers where id=?',c.tid),now=Date.now();let prevOk=true;const out=[];
  const lecs=q('select * from lectures where cid=? order by pos,id',c.id),qc=new Map(),att=new Map();
  for(const r of q('select lid,kind,count(*) n from questions where lid in (select id from lectures where cid=?) group by lid,kind',c.id))qc.set(r.lid+r.kind,r.n);
  if(sid)for(const r of q('select lid,kind,score,total,ts from attempts where sid=? and lid in (select id from lectures where cid=?)',sid,c.id))att.set(r.lid+r.kind,{score:r.score,total:r.total,ts:r.ts});
  for(const l of lecs){
    const nq={quiz:qc.get(l.id+'quiz')||0,hw:qc.get(l.id+'hw')||0},aq=att.get(l.id+'quiz')||null,ah=att.get(l.id+'hw')||null,released=!l.release_at||Date.parse(l.release_at)<=now;
    const open=sub&&(P||(released&&(!t.lock||prevOk)));
    const solved=P||((nq.quiz===0||!!aq)&&(nq.hw===0||!!ah)),hwSolved=P||(nq.hw===0&&nq.quiz===0)||(nq.hw>0?!!ah:!!aq);
    const why=!sub?'sub':!released?'release':(t.lock&&!prevOk)?'prev':null;
    out.push({l,nq,aq,ah,released,open,why,extraOpen:open&&solved,P});
    prevOk=P||hwSolved;
  }
  return out;
}
function courseView(u,id){
  const c=one('select * from courses where id=?',id);need(c,'الكورس غير موجود');const t=one('select id,name,subject,pv,bio,loc_name,loc_addr,loc_map,loc_phone,lock from teachers where id=?',c.tid),P=priv(u,c),sub=P||subscribed(u,c);
  const sts=lecStates(u,c),mediaBy=new Map();
  for(const m of q('select id,lid,sec,type,title,url from media where lid in (select id from lectures where cid=?) order by id',c.id)){const k=m.lid+m.sec;(mediaBy.get(k)||mediaBy.set(k,[]).get(k)).push({id:m.id,type:m.type,title:m.title,url:m.url.startsWith('/api/videos/')?videoUrl(m.url.slice('/api/videos/'.length),u):m.url})}
  let qsBy=new Map(),stBy=new Map();
  if(P){for(const x of q('select id,lid,kind,text,img,opts,correct from questions where lid in (select id from lectures where cid=?) order by id',c.id))(qsBy.get(x.lid)||qsBy.set(x.lid,[]).get(x.lid)).push({...x,opts:JSON.parse(x.opts)});
    for(const r of q('select lid,kind,count(*) n,avg(score*100.0/total) a from attempts where lid in (select id from lectures where cid=?) group by lid,kind',c.id))stBy.set(r.lid+r.kind,{n:r.n,a:r.a})}
  const lecs=sts.map(({l,nq,aq,ah,released,open,why,extraOpen})=>{
    const ex=mediaBy.get(l.id+'explain')||[],xt=mediaBy.get(l.id+'extra')||[];
    const o={id:l.id,title:l.title,descr:l.descr,release_at:l.release_at,released,open,why,nExplain:ex.length,nExtra:xt.length,quiz:{n:nq.quiz,done:aq},hw:{n:nq.hw,done:ah},explain:open?ex:[],extraOpen,extra:extraOpen?xt:[]};
    if(P){o.stats={quiz:stBy.get(l.id+'quiz')||{n:0,a:null},hw:stBy.get(l.id+'hw')||{n:0,a:null}};o.explain=ex;o.extra=xt;o.qs=qsBy.get(l.id)||[]}
    return o});
  return{course:{id:c.id,tid:c.tid,grade:c.grade,title:c.title,price:c.price,old_price:c.old_price||0,subject:c.subject,descr:c.descr,cv:c.cv,group_url:sub?c.group_url:'',subscribed:sub,priv:!!P,payOnly:EXT?EXT.payOnly(c.tid):'',kind:c.kind,ends_at:c.ends_at||null,expired:isExpired(c),exams:EXT2?EXT2.examsOf(u,c):[]},teacher:t,lectures:lecs};
}
on('GET','/api/course/:id',(b,u,c,id)=>{const v=courseView(u,+id);if(c.site?.tid&&v.course.tid!==c.site.tid)throw new Err(404,'الكورس غير موجود');return v});
const lecAccess=(u,lid)=>{const l=one('select * from lectures where id=?',lid);need(l,'غير موجود');const c=one('select * from courses where id=?',l.cid),st=lecStates(u,c).find(x=>x.l.id===l.id);need(st?.open,'المحاضرة مقفولة');return{l,c,st}};
on('POST','/api/lectures/:id/quiz',(b,u,c,id)=>{const {l,c:co,st}=lecAccess(u,+id);const kind=str(b.kind,4);if(!['quiz','hw'].includes(kind))throw bad('نوع غير صحيح');
  const qs=q('select * from questions where lid=? and kind=? order by id',l.id,kind),P=priv(u,co),at=u.role==='student'?done(u.uid,l.id,kind):null;
  const full=P||!!at,mine=at?JSON.parse(one('select answers from attempts where sid=? and lid=? and kind=?',u.uid,l.id,kind).answers):{};
  return{kind,done:at,questions:qs.map(x=>({id:x.id,text:x.text,img:x.img||'',opts:JSON.parse(x.opts),...(full?{correct:x.correct,yours:mine[x.id]}:{})}))}});
on('POST','/api/lectures/:id/submit',(b,u,c,id)=>{need(u?.role==='student','للطالب فقط');const {l}=lecAccess(u,+id);const kind=str(b.kind,4);if(!['quiz','hw'].includes(kind))throw bad('نوع غير صحيح');
  const ex=done(u.uid,l.id,kind);if(ex)return{already:1,...ex};const qs=q('select * from questions where lid=? and kind=?',l.id,kind);if(!qs.length)throw bad('مفيش أسئلة');
  const a=b.answers&&typeof b.answers==='object'?b.answers:{},clean={};let score=0;for(const x of qs){const v=a[x.id];if(Number.isInteger(v)){clean[x.id]=v;if(v===x.correct)score++}}
  try{run('insert into attempts(sid,lid,kind,answers,score,total,ts) values(?,?,?,?,?,?,?)',u.uid,l.id,kind,JSON.stringify(clean),score,qs.length,Date.now())}catch{return{already:1,...done(u.uid,l.id,kind)}}
  return{score,total:qs.length}});
// سجلات الطالب
on('GET','/api/me/logs',(b,u)=>{need(u?.role==='student','للطالب فقط');const at=q(`select a.kind,a.score,a.total,a.ts,l.id lid,l.title lecture,c.id cid,c.title course from attempts a join lectures l on l.id=a.lid join courses c on c.id=l.cid where a.sid=? order by a.ts desc limit 500`,u.uid);
  const pays=q('select s.ts,s.ref,s.method,s.g,c.title course from subs s join courses c on c.id=s.cid where s.sid=? order by s.ts desc',u.uid);
  const sched=q(`select l.title lecture,l.release_at,c.title course,c.id cid from lectures l join courses c on c.id=l.cid join subs s on s.cid=c.id and s.sid=? where l.release_at is not null order by l.release_at`,u.uid);
  const miss=[],pa=new Map();for(const r of q('select a.id aid,a.answers,l.title lecture,x.id qid,x.text,x.opts,x.correct from attempts a join lectures l on l.id=a.lid join questions x on x.lid=a.lid and x.kind=a.kind where a.sid=? order by a.ts desc,x.id limit 3000',u.uid)){let ans=pa.get(r.aid);if(!ans){ans=JSON.parse(r.answers);pa.set(r.aid,ans)}const y=ans[r.qid];if(y!==r.correct)miss.push({lecture:r.lecture,text:r.text,opts:JSON.parse(r.opts),correct:r.correct,yours:y??null})}
  const pend=q("select p.ref,p.method,p.status,p.note,p.amount,c.title course from payments p join courses c on c.id=p.cid where p.sid=? and p.status in ('awaiting','review','rejected','pending') order by p.ts desc limit 20",u.uid);return{attempts:at,pays,sched,miss,pend}});

// المدير
const admin=u=>need(u?.role==='admin','للمدير فقط');
const fee=()=>+getS('fee');
on('POST','/api/admin/teachers',(b,u)=>{admin(u);const name=str(b.name,100),sub=b.contract==='subscription',pct=sub?0:num(b.pct),ph=str(b.phone,20);if(!name)throw bad('اكتب الاسم');if(ph&&!/^\+?\d{8,15}$/.test(ph))throw bad('رقم التليفون غير صحيح');if(pct+fee()>100)throw bad('النسب أكبر من 100');
  const pass=rnd(10),slug=rnd(8);const id=run('insert into teachers(name,subject,slug,pct,hash,contract,phone) values(?,?,?,?,?,?,?)',name,str(b.subject,80),slug,pct,hashPw(pass),sub?'subscription':'percent',ph||null).lastInsertRowid;return{id:Number(id),slug,pass,contract:sub?'subscription':'percent'}});
on('POST','/api/admin/teachers/:id/pct',(b,u,c,id)=>{admin(u);if(one("select 1 from teachers where id=? and contract='subscription'",+id))throw bad('مدرس الاشتراك ملوش نسبة');const p=num(b.pct);if(p+fee()>100)throw bad('النسب أكبر من 100');run('update teachers set pct=? where id=?',p,+id);return{ok:1}});
on('POST','/api/admin/teachers/:id/reset',(b,u,c,id)=>{admin(u);const pass=rnd(10);run('update teachers set hash=? where id=?',hashPw(pass),+id);run("delete from sessions where role='teacher' and uid=?",+id);return{pass}});
on('DELETE','/api/admin/teachers/:id',(b,u,c,id)=>{admin(u);if(one('select 1 from subs s join courses c on c.id=s.cid where c.tid=?',+id))throw new Err(409,'المدرس عنده مشتركين وأرباح مسجّلة، مش ممكن حذفه');const files=q("select m.id,m.url,m.mime from media m join lectures l on l.id=m.lid join courses c on c.id=l.cid where c.tid=? and m.url like '/api/videos/%'",+id);run('delete from teachers where id=?',+id);files.forEach(deleteVideoIfUnused);return{ok:1}});
on('POST','/api/admin/students/:id/status',(b,u,c,id)=>{admin(u);if(!['approved','rejected','pending'].includes(b.status))throw bad('حالة غير صحيحة');const st=one('select phone from students where id=?',+id);if(!st)throw bad('غير موجود');run('update students set status=? where id=?',b.status,+id);if(b.status==='approved')notify(st.phone,`تم قبول حسابك على ${brand()}. تقدر تسجّل دخول دلوقتي.`,'student_approved');if(b.status==='rejected')notify(st.phone,`للأسف ما اتقبلش طلب التسجيل على ${brand()}. تواصل مع الدعم.`,'student_rejected');return{ok:1}});
on('POST','/api/admin/codes',(b,u)=>{admin(u);const a=num(b.amount);if(!a)throw bad('اكتب المبلغ');const code=rnd(10);run('insert into codes(code,amount) values(?,?)',code,a);return{code}});
on('POST','/api/admin/settings',(b,u)=>{admin(u);if(b.fee!==undefined&&b.fee!==''){const f=num(b.fee);if(f>100)throw bad('نسبة غير صحيحة');const mx=one('select coalesce(max(pct),0) m from teachers').m;if(mx+f>100)throw bad('نسبة الخدمة + أعلى نسبة مدير عند أي مدرس بتعدّي 100%');setS('fee',f)}
  if(b.pass){const p=str(b.pass,100);if(p.length<8)throw bad('الباسورد 8 على الأقل');setS('admin_hash',hashPw(p))}return{ok:1}});

// ===== ربط الخدمات (للمدير) =====
on('GET','/api/admin/integrations',(b,u)=>{admin(u);return{items:INT.list(),branding:{brand:brand(),currency:cur(),symbol:getS('symbol')||'ج',country_code:getS('country_code')||'+20',public_url:getS('public_url')||''}}});
on('POST','/api/admin/integrations/(\\w+)',(b,u,c,id)=>{admin(u);try{INT.save(id,{enabled:!!b.enabled,cfg:b.cfg||{}})}catch(e){throw bad(e.message)}audit('integration_saved','admin',id+' enabled='+!!b.enabled,c.ip);return{ok:1}});
on('POST','/api/admin/integrations/(\\w+)/test',async(b,u,c,id)=>{admin(u);if(!REG[id])throw bad('غير معروف');return INT.test(id)});
on('POST','/api/admin/branding',(b,u)=>{admin(u);const br=str(b.brand,40)||'منصتي',cu=str(b.currency,3).toUpperCase()||'EGP',sy=str(b.symbol,6)||'ج',cc=str(b.country_code,5)||'+20',pu=str(b.public_url,200);
  if(!/^[A-Z]{3}$/.test(cu))throw bad('كود العملة 3 حروف (EGP, USD, SAR…)');if(!/^\+\d{1,4}$/.test(cc))throw bad('كود الدولة بالشكل +20');
  if(pu){try{INT.safeUrl(pu,'الرابط العام')}catch(e){throw bad(e.message)}}setS('brand',br);setS('currency',cu);setS('symbol',sy);setS('country_code',cc);setS('public_url',pu);return{ok:1}});
on('GET','/api/admin/payments',(b,u,ctx)=>{admin(u);const {lim,off,pg}=pageOf(ctx.qs),st=ctx.qs.get('status')||'review';
  return{total:one('select count(*) n from payments where status=?',st).n,page:pg,limit:lim,rows:q(`select p.ref,p.method,p.amount,p.note,p.ts,p.status,s.name,s.phone,c.title from payments p join students s on s.id=p.sid join courses c on c.id=p.cid where p.status=? order by p.ts desc limit ? offset ?`,st,lim,off)}});
on('POST','/api/admin/payments/(\\w+)/decide',(b,u,c,ref)=>{admin(u);const p=one('select p.*,s.phone,c.title from payments p join students s on s.id=p.sid join courses c on c.id=p.cid where p.ref=?',ref);if(!p||p.status!=='review')throw bad('العملية مش في المراجعة');
  if(b.approve){tx(()=>{run("update payments set status='paid' where ref=?",ref);enroll(p.sid,p.cid,ref,p.method,p.amount)});notify(p.phone,`تم تأكيد دفعك واشتراكك في "${p.title}" على ${brand()}.`,'payment_approved')}
  else{run("update payments set status='rejected' where ref=?",ref);notify(p.phone,`تعذّر تأكيد تحويلك لكورس "${p.title}". راجع الدعم.`,'payment_rejected')}return{ok:1}});
on('POST','/api/admin/students/(\\d+)/reset',(b,u,c,id)=>{admin(u);const s=one('select * from students where id=?',+id);if(!s)throw bad('غير موجود');const pass=rnd(10);
  run('update students set hash=?,fail_n=0,lock_until=0 where id=?',hashPw(pass),s.id);run("delete from sessions where role='student' and uid=?",s.id);notify(s.phone,`كلمة السر المؤقتة لحسابك على ${brand()}: ${pass} — غيّرها بعد الدخول.`,'password_reset');return{pass}});

addCol('courses','ends_at','INTEGER');
EXT=require('./ext.js')({db,on,one,run,q,tx,Err,bad,need,str,num,getS,setS,audit,INT,rnd,two,img,url,fcfg,fawryCharge,fawryPaid,FAWRY,admin,notify,pageOf,E,sha,addCol});
EXT2=require('./exams.js')({db,on,one,run,q,tx,Err,bad,need,str,num,getS,setS,audit,img,owns,student,subscribed,r2,pageOf,E,INT,examVideoUrl,addCol});
EXT3=require('./pay.js')({db,on,one,run,q,tx,Err,bad,need,str,num,getS,setS,audit,INT,rnd,two,sha,r2,pageOf,admin,student,E,addCol,FAWRY,fcfg,fawryStatus,stOk,settle,applyFawryState,EXT,expiryDays,notify});
EXT4=require('./studio.js')({db,on,one,run,q,tx,Err,bad,need,str,audit,admin});
// ---------- السيرفر ----------
const zlib=require('node:zlib'),{Guard}=require('./guard.js'),HLS_B=fs.readFileSync(path.join(path.dirname(require.resolve('hls.js')),'hls.min.js'));
const guard=new Guard({rate:+E.RATE_LIMIT||300,onBan:(ip,why)=>{audit('ban',ip,why,ip);console.warn('[security] banned',ip,why)}});
const SEC={'x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'same-origin','strict-transport-security':'max-age=31536000; includeSubDomains','permissions-policy':'camera=(),microphone=(),geolocation=()','cross-origin-opener-policy':'same-origin',
  'content-security-policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://iframe.mediadelivery.net https://iframe.cloudflarestream.com https://*.cloudflarestream.com https://iframe.videodelivery.net; media-src *; img-src 'self' data: https:; connect-src 'self' https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const HTMLB=fs.readFileSync(path.join(__dirname,'public','index.html')),HTMLZ=zlib.gzipSync(HTMLB,{level:9});
const imgCache=new Map();
function image(kind,id){const k=kind+id,c=imgCache.get(k);const vr=kind==='t'?one('select pv v from teachers where id=?',id):one('select cv v from courses where id=?',id);if(!vr)return null;if(c&&c.v===vr.v)return c;
  const row=kind==='t'?one('select photo d,pv v from teachers where id=?',id):one('select cover d,cv v from courses where id=?',id);if(!row||!row.d)return null;const m=/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(row.d);if(!m)return null;const o={v:row.v,type:m[1],buf:Buffer.from(m[2],'base64')};if(imgCache.size>1500)imgCache.clear();imgCache.set(k,o);return o}
const M={req:0,err:0,limited:0,banned:0};
const ipOf=req=>(E.TRUST_PROXY?(req.headers['x-real-ip']||req.headers['x-forwarded-for']?.split(',')[0]?.trim()):null)||req.socket.remoteAddress;
const srv=http.createServer(async(req,res)=>{
  const ip=ipOf(req);
  if(guard.banned(ip)){M.banned++;return req.socket.destroy()}
  const send=(c,o,h={})=>{const raw=typeof o==='string'||Buffer.isBuffer(o),body=raw?o:JSON.stringify(o),hd={...SEC,'content-type':raw?'text/html; charset=utf-8':'application/json; charset=utf-8','cache-control':'no-store',...h};
    if(!h['content-encoding']&&body.length>1024&&/gzip/.test(req.headers['accept-encoding']||'')){return zlib.gzip(body,{level:1},(e,z)=>{res.writeHead(c,{...hd,'content-encoding':'gzip',vary:'accept-encoding'});res.end(e?body:z)})}res.writeHead(c,hd);res.end(body)};
  try{
    const url=new URL(req.url,'http://x'),p=url.pathname;
    if(p==='/healthz')return send(200,{ok:1});
    if(p==='/readyz'){one('select 1');return send(200,{ok:1,db:1})}
    if(req.method==='GET'&&p==='/vendor/hls.js')return send(200,HLS_B,{'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=31536000, immutable'});
    if(p==='/_caddy/ask'){const cd=EXT.caddyAsk(url.searchParams.get('domain'),url.searchParams.get('t'));return send(cd,{ok:cd===200})}
    if(p==='/metrics'){if(ip!=='127.0.0.1'&&ip!=='::1'&&ip!=='::ffff:127.0.0.1'&&!E.METRICS_OPEN)throw new Err(403,'غير مسموح');return send(200,`app_requests_total ${M.req}\napp_errors_total ${M.err}\napp_rate_limited_total ${M.limited}\napp_banned_drops_total ${M.banned}\napp_uptime_seconds ${Math.round(process.uptime())}\n`,{'content-type':'text/plain'})}
    if(guard.honeypot(ip,p)){return req.socket.destroy()}
    if(!guard.hit(ip)){M.limited++;return send(429,{error:'طلبات كتير، استنى شوية'},{'retry-after':'30'})}
    M.req++;
    if(req.method==='GET'&&p.startsWith('/img/')){const m=/^\/img\/(t|c)\/(\d+)$/.exec(p),im=m&&image(m[1],+m[2]);if(!im)throw new Err(404,'غير موجود');const et='"'+im.v+'"';
      if(req.headers['if-none-match']===et){res.writeHead(304,{...SEC,etag:et});return res.end()}res.writeHead(200,{...SEC,'content-type':im.type,'cache-control':'public, max-age=31536000, immutable',etag:et,'content-length':im.buf.length});return res.end(im.buf)}
    if(req.method==='GET'&&p.startsWith('/xf/')){const f=EXT2.file(p.slice(4),url.searchParams);res.writeHead(200,{...SEC,'content-type':f.type,'cache-control':'private, max-age=300','x-content-type-options':'nosniff','content-length':f.buf.length});return res.end(f.buf)}
    if(req.method==='POST'&&/^\/api\/lectures\/\d+\/video$/.test(p)){
      const id=+p.match(/\d+/)[0],u=auth(req);ownsL(u,id);const sec=url.searchParams.get('sec')||'explain';if(!['explain','extra'].includes(sec))throw bad('قسم المحاضرة غير صحيح');const mime=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
      const ext=mime==='video/mp4'?'mp4':mime==='video/webm'?'webm':'';if(!ext)throw bad('ارفع فيديو بصيغة MP4 أو WebM');
      if(+req.headers['content-length']>VIDEO_MAX)throw new Err(413,'الحد الأقصى لحجم الفيديو 250 ميجابايت');
      const tmp=path.join(VIDEO_DIR,`${Date.now()}-${rnd(12)}.tmp`),head=Buffer.alloc(16);let size=0,headSize=0,handle;
      try{
        handle=await fs.promises.open(tmp,'wx');
        for await(const chunk of req){size+=chunk.length;if(size>VIDEO_MAX)continue;
          if(headSize<head.length){const n=Math.min(head.length-headSize,chunk.length);chunk.copy(head,headSize,0,n);headSize+=n}
          let off=0;while(off<chunk.length){const w=await handle.write(chunk,off,chunk.length-off,null);off+=w.bytesWritten}
        }
        await handle.close();handle=null;
        if(size>VIDEO_MAX)throw new Err(413,'الحد الأقصى لحجم الفيديو 250 ميجابايت');
        if(size<12||(ext==='mp4'&&head.subarray(4,8).toString()!=='ftyp')||(ext==='webm'&&!head.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))))throw bad('محتوى الملف لا يطابق صيغة الفيديو المختارة');
        let target='';
        try{const mid=tx(()=>{const n=Number(run("insert into media(lid,sec,type,title,url,mime,size) values(?,?,?,?,?,?,?)",id,sec,'v',str(url.searchParams.get('title'),150)||'فيديو مرفوع','/api/videos/pending',mime,size).lastInsertRowid);
            target=path.join(VIDEO_DIR,`${n}.${ext}`);fs.renameSync(tmp,target);run('update media set url=? where id=?',`/api/videos/${n}`,n);return n});
          return send(200,{ok:1,id:mid});
        }catch(e){if(target&&fs.existsSync(target))fs.unlinkSync(target);throw e}
      }catch(e){if(handle)await handle.close();if(fs.existsSync(tmp))fs.unlinkSync(tmp);throw e}
    }
    if(req.method==='POST'&&/^\/api\/exams\/\d+\/video$/.test(p)){
      const id=+p.match(/\d+/)[0],u=auth(req),sec=url.searchParams.get('sec')||'explain';EXT2.authorizeExamUpload(u,id);if(!['explain','solution'].includes(sec))throw bad('قسم الفيديو غير صحيح');
      const mime=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase(),ext=mime==='video/mp4'?'mp4':mime==='video/webm'?'webm':'';
      if(!ext)throw bad('ارفع فيديو بصيغة MP4 أو WebM');if(+req.headers['content-length']>VIDEO_MAX)throw new Err(413,'الحد الأقصى لحجم الفيديو 250 ميجابايت');
      const tmp=path.join(EXAM_VIDEO_DIR,`${Date.now()}-${rnd(12)}.tmp`),head=Buffer.alloc(16);let size=0,headSize=0,handle;
      try{
        handle=await fs.promises.open(tmp,'wx');
        for await(const chunk of req){size+=chunk.length;if(size>VIDEO_MAX)continue;
          if(headSize<head.length){const n=Math.min(head.length-headSize,chunk.length);chunk.copy(head,headSize,0,n);headSize+=n}
          let off=0;while(off<chunk.length){const w=await handle.write(chunk,off,chunk.length-off,null);off+=w.bytesWritten}
        }
        await handle.close();handle=null;
        if(size>VIDEO_MAX)throw new Err(413,'الحد الأقصى لحجم الفيديو 250 ميجابايت');
        if(size<12||(ext==='mp4'&&head.subarray(4,8).toString()!=='ftyp')||(ext==='webm'&&!head.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xDF,0xA3]))))throw bad('محتوى الملف لا يطابق صيغة الفيديو المختارة');
        let mid=0,target='';
        try{mid=EXT2.addUploadedVideo(u,id,sec,url.searchParams.get('title'),mime,size);target=path.join(EXAM_VIDEO_DIR,`${mid}.${ext}`);fs.renameSync(tmp,target);EXT2.updateUploadedVideo(mid);return send(200,{ok:1,id:mid})}
        catch(e){if(mid)EXT2.removeVideoRecord(mid);if(target&&fs.existsSync(target))fs.unlinkSync(target);throw e}
      }catch(e){if(handle)await handle.close();if(fs.existsSync(tmp))fs.unlinkSync(tmp);throw e}
    }
    if(req.method==='GET'&&/^\/api\/exam-videos\/\d+$/.test(p)){
      const id=+p.match(/\d+/)[0],exp=+url.searchParams.get('e'),role=url.searchParams.get('r')||'',uid=+url.searchParams.get('u'),sig=url.searchParams.get('s')||'',expected=examVideoSig(id,exp,role,uid);
      if(!(exp>Date.now())||exp>Date.now()+8*60*60*1000||!['anon','student','teacher','admin'].includes(role)||!Number.isInteger(uid)||!(/^[a-f0-9]{64}$/.test(sig))||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw new Err(403,'رابط الفيديو انتهى أو غير صالح');
      if(role==='student'&&!one("select 1 from students where id=? and status='approved'",uid))throw new Err(403,'الحساب غير متاح');
      if(role==='teacher'&&!one('select 1 from teachers where id=?',uid))throw new Err(403,'الحساب غير متاح');
      if(role==='anon'&&uid!==0)throw new Err(403,'رابط الفيديو غير صالح');
      const m=EXT2.mediaForStream(id,role==='anon'?null:{role,uid}),ext=m.mime==='video/webm'?'webm':'mp4',file=path.join(EXAM_VIDEO_DIR,`${id}.${ext}`);
      if(!fs.existsSync(file))throw new Err(404,'ملف الفيديو غير موجود');
      const size=fs.statSync(file).size;let start=0,end=size-1,status=200;
      if(req.headers.range){const r=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);if(!r||(!r[1]&&!r[2]))throw new Err(416,'نطاق الفيديو غير صالح');
        if(!r[1]){const suffix=+r[2];if(!suffix)throw new Err(416,'نطاق الفيديو غير صالح');start=Math.max(0,size-suffix)}else start=+r[1];
        end=r[2]?Math.min(+r[2],size-1):size-1;if(start>=size||end<start){res.writeHead(416,{...SEC,'content-range':`bytes */${size}`});return res.end()}status=206}
      res.writeHead(status,{...SEC,'content-type':m.mime,'cache-control':'private, max-age=60','accept-ranges':'bytes','content-length':end-start+1,...(status===206?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
      const stream=fs.createReadStream(file,{start,end});stream.on('error',()=>{if(!res.headersSent)send(404,{error:'ملف الفيديو غير موجود'});else res.destroy()});return stream.pipe(res);
    }
    if(req.method==='GET'&&/^\/api\/videos\/\d+$/.test(p)){
      const id=+p.match(/\d+/)[0],m=one("select * from media where type='v' and url=? order by id limit 1",`/api/videos/${id}`);if(!m)throw new Err(404,'الفيديو غير موجود');
      const exp=+url.searchParams.get('e'),role=url.searchParams.get('r')||'',uid=+url.searchParams.get('u'),sig=url.searchParams.get('s')||'',expected=videoSig(id,exp,role,uid);
      if(!(exp>Date.now())||exp>Date.now()+8*60*60*1000||!['anon','student','teacher','admin'].includes(role)||!Number.isInteger(uid)||!(/^[a-f0-9]{64}$/.test(sig))||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw new Err(403,'رابط الفيديو انتهى أو غير صالح');
      if(role==='student'&&!one("select 1 from students where id=? and status='approved'",uid))throw new Err(403,'الحساب غير متاح');
      if(role==='teacher'&&!one('select 1 from teachers where id=?',uid))throw new Err(403,'الحساب غير متاح');
      if(role==='anon'&&uid!==0)throw new Err(403,'رابط الفيديو غير صالح');
      const viewer=role==='anon'?null:{role,uid},refs=q('select l.id lid,c.id cid from media x join lectures l on l.id=x.lid join courses c on c.id=l.cid where x.url=?',`/api/videos/${id}`);
      const allowed=refs.some(r=>{const co=one('select * from courses where id=?',r.cid);return co&&lecStates(viewer,co).some(s=>s.l.id===r.lid&&s.open)});
      if(!allowed)throw new Err(403,'غير مسموح بمشاهدة الفيديو');
      const ext=m.mime==='video/webm'?'webm':'mp4',file=path.join(VIDEO_DIR,`${id}.${ext}`);if(!fs.existsSync(file))throw new Err(404,'ملف الفيديو غير موجود');
      const size=fs.statSync(file).size;let start=0,end=size-1,status=200;
      if(req.headers.range){const r=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);if(!r)throw new Err(416,'نطاق الفيديو غير صالح');if(!r[1]&&!r[2])throw new Err(416,'نطاق الفيديو غير صالح');
        if(!r[1]){const suffix=+r[2];if(!suffix)throw new Err(416,'نطاق الفيديو غير صالح');start=Math.max(0,size-suffix)}else start=+r[1];
        end=r[2]?Math.min(+r[2],size-1):size-1;if(start>=size||end<start){res.writeHead(416,{...SEC,'content-range':`bytes */${size}`});return res.end()}status=206}
      res.writeHead(status,{...SEC,'content-type':m.mime,'cache-control':'private, max-age=60','accept-ranges':'bytes','content-length':end-start+1,...(status===206?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
      const stream=fs.createReadStream(file,{start,end});stream.on('error',()=>{if(!res.headersSent)send(404,{error:'ملف الفيديو غير موجود'});else res.destroy()});return stream.pipe(res);
    }
    if(req.method==='GET'&&!p.startsWith('/api/')){const gz=/gzip/.test(req.headers['accept-encoding']||'');res.writeHead(200,{...SEC,'content-type':'text/html; charset=utf-8','cache-control':'no-cache',...(gz?{'content-encoding':'gzip',vary:'accept-encoding'}:{})});return res.end(gz?HTMLZ:HTMLB)}
    if(!p.startsWith('/api/'))throw new Err(404,'غير موجود');
    const isUp=req.method==='POST'&&/^\/api\/exams\/\d+\/upload$/.test(p),maxB=isUp?9e6:6e5,parts=[];let size=0;for await(const ch of req){size+=ch.length;if(size>maxB){req.destroy();throw bad('الطلب كبير')}parts.push(ch)}const buf=Buffer.concat(parts),raw=isUp?'':buf.toString('utf8');
    let b={};if(raw){try{b=JSON.parse(raw)}catch{throw bad('JSON غير صالح')}if(b===null||typeof b!=='object'||Array.isArray(b))throw bad('طلب غير صالح')}
    const u=auth(req),anonCache=req.method==='GET'&&!u&&/^\/api\/(courses|teachers|state)$/.test(p),ck=(req.headers.host||'')+req.url;
    if(anonCache){const h=cache.get('pub:'+ck);if(h&&h.t>Date.now())return send(200,h.v)}
    for(const [m,re,fn] of R){const x=re.exec(p);if(m===req.method&&x){const out=await fn(b,u,{ip,qs:url.searchParams,raw,sig:req.headers['stripe-signature'],origin:req.headers.origin,buf:isUp?buf:null,site:EXT?EXT.siteOf(req.headers.host):null},...x.slice(1));if(m!=='GET')cache.clear();if(anonCache){if(cache.size>3000)cache.clear();cache.set('pub:'+ck,{v:out,t:Date.now()+10e3})}if(u?.role==='admin'&&m!=='GET'&&!/mfa/.test(p))audit('admin_action',u.role,m+' '+p,ip);return send(200,out)}}
    throw new Err(404,'غير موجود');
  }catch(e){M.err++;if(!(e instanceof Err))console.error(e);send(e.c||500,{error:e instanceof Err?e.message:'خطأ في السيرفر'})}
});
srv.keepAliveTimeout=65e3;srv.headersTimeout=20e3;srv.requestTimeout=15*60e3;srv.maxHeadersCount=60;
srv.listen(PORT,E.BIND||'0.0.0.0',()=>console.log(`http://localhost:${PORT}  | pid ${process.pid} | فوري: ${fcfg().on?'متصل':FAWRY.demo?'تجريبي':'غير مفعّل'}`));
process.on('SIGTERM',()=>{srv.close(()=>process.exit(0));setTimeout(()=>process.exit(0),8000).unref()});
