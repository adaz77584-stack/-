// اختبارات عقود المدرسين (نسبة/اشتراك) + خطط + فوري المدرس + دومينات + تنبيهات + بنية:  node tests/contracts.test.mjs
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';import http from 'node:http';import fs from 'node:fs';import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';
const PORT=3150,MOCK=3151,B=`http://127.0.0.1:${PORT}/api`;let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x)?.slice(0,300));if(!c)fails++};
const sha=s=>crypto.createHash('sha256').update(s).digest('hex'),two=n=>Number(n).toFixed(2);
for(const f of ['/tmp/ct.db','/tmp/ct.db-wal','/tmp/ct.db-shm','/tmp/ct.db.key','/tmp/dns.json'])try{fs.unlinkSync(f)}catch{}
fs.writeFileSync('/tmp/dns.json','{}');
// ---- فوري وهمي: بيتحقق من التوقيع ومن كود التاجر ----
const KEYS={PLAT:'platkey',TS:'tskey',TP:'tpkey'},charges={},paid=new Set(),seen=[];
const mock=http.createServer((req,res)=>{const u=new URL(req.url,'http://x'),j=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o))};
  if(req.method==='POST'&&u.pathname.endsWith('/payments/charge')){let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{const b=JSON.parse(raw),key=KEYS[b.merchantCode];seen.push({op:'charge',code:b.merchantCode});
    if(!key||b.signature!==sha(b.merchantCode+b.merchantRefNum+''+'PAYATFAWRY'+b.amount+key))return j({statusCode:400,statusDescription:'bad signature'});charges[b.merchantRefNum]={code:b.merchantCode,amount:b.amount};j({statusCode:200,referenceNumber:'FR'+b.merchantRefNum})});return}
  if(u.pathname.endsWith('/payments/status/v2')){const code=u.searchParams.get('merchantCode'),ref=u.searchParams.get('merchantRefNumber'),key=KEYS[code];seen.push({op:'status',code});
    if(!key||u.searchParams.get('signature')!==sha(code+ref+key))return j({statusCode:9999,statusDescription:'bad signature'});const ch=charges[ref];
    return j(ch&&ch.code===code&&paid.has(ref)?{statusCode:200,paymentStatus:'PAID',paymentAmount:+ch.amount}:{statusCode:200,paymentStatus:'UNPAID'})}
  j({ok:1})});await new Promise(r=>mock.listen(MOCK,'127.0.0.1',r));const MB=`http://127.0.0.1:${MOCK}`;
const srv=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT),DB_FILE:'/tmp/ct.db',ADMIN_PASS:'adminpass99',ALLOW_PRIVATE_URLS:'1',DNS_STUB_FILE:'/tmp/dns.json',CADDY_ASK_TOKEN:'asktok',RATE_LIMIT:'100000'},stdio:'ignore'});await sleep(1500);
const call=async(m,p,t,b)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b&&m!=='GET'?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const callHost=(host,p,t)=>new Promise((res,rej)=>{const r=http.request({host:'127.0.0.1',port:PORT,path:'/api'+p,headers:{host,...(t?{authorization:'Bearer '+t}:{})}},x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>res({s:x.statusCode,j:JSON.parse(d||'{}')}))});r.on('error',rej);r.end()});
const AT=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;
await call('POST','/admin/integrations/fawry',AT,{enabled:true,cfg:{merchant_code:'PLAT',secure_key:'platkey',base:MB}});
// ---- 1) الخطط ----
ok('خطة بسعر 0 مرفوضة',(await call('POST','/admin/plans',AT,{name:'x',price:0,max_students:5})).s===400);
ok('خطة بعدد طلاب 0 مرفوضة',(await call('POST','/admin/plans',AT,{name:'x',price:10,max_students:0})).s===400);
const PL=(await call('POST','/admin/plans',AT,{name:'الأساسية',price:300,max_students:2,period_days:30,descr:'وصف',features:['ميزة 1','ميزة 2'],phone:'01099998888',video:'https://youtu.be/dQw4w9WgXcQ'})).j.id;ok('الخطة اتعملت',!!PL);
const pl=(await call('GET','/admin/plans',AT)).j.rows[0];ok('الخطة فيها الميزات والتليفون والحد',pl.features.length===2&&pl.phone==='01099998888'&&pl.max_students===2,pl);
// ---- 2) المدرسين ----
const TS=(await call('POST','/admin/teachers',AT,{name:'مدرس اشتراك',subject:'ع',contract:'subscription',phone:'01012345678'})).j,TP=(await call('POST','/admin/teachers',AT,{name:'مدرس نسبة',subject:'ع',pct:20})).j;
ok('عقد الاشتراك اتسجل',TS.contract==='subscription'&&TP.contract==='percent');
const lg=async t=>(await call('POST','/login',0,{role:'teacher',slug:t.slug,pass:t.pass})).j.token,TST=await lg(TS),TPT=await lg(TP);
ok('نسبة المدير لمدرس الاشتراك مرفوضة',(await call('POST','/admin/teachers/'+TS.id+'/pct',AT,{pct:10})).s===400);
ok('مدرس الاشتراك يشوف الخطط',(await call('GET','/teacher/plan',TST)).j.plans?.length===1);
const pp=(await call('GET','/teacher/plan',TPT)).j;ok('مدرس النسبة ما يشوفش الخطط',pp.contract==='percent'&&!pp.plans);
ok('مدرس النسبة ما يقدرش يشترك في خطة',(await call('POST','/teacher/plan/subscribe',TPT,{plan_id:PL})).s===403);
const CS=(await call('POST','/courses',TST,{grade:'تالتة ثانوي',title:'كورس S',price:100})).j.id,CP=(await call('POST','/courses',TPT,{grade:'تالتة ثانوي',title:'كورس P',price:100})).j.id;
// ---- طلاب ----
let n=0;const mk=async()=>{n++;const ph='0101'+String(1000000+n);await call('POST','/register',0,{name:'ا ب ج د',phone:ph,nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});
  for(const s of (await call('GET','/admin/students?status=pending&limit=100',AT)).j.rows)await call('POST','/admin/students/'+s.id+'/status',AT,{status:'approved'});return(await call('POST','/login',0,{role:'student',phone:ph,pass:'secret12'})).j.token};
const [A,Bs,Cs,D,Es]=[await mk(),await mk(),await mk(),await mk(),await mk()];
// ---- 3) مدرس الاشتراك بدون خطة: مفيش بيع ----
ok('بدون خطة مفعّلة: الطالب ما يقدرش يشترك',(await call('POST','/pay',A,{cid:CS,method:'f'})).s===403);
// ---- 4) فوري المدرس: لازم يضبطه ----
{const TS2=(await call('POST','/admin/teachers',AT,{name:'مدرس اشتراك 2',subject:'ع',contract:'subscription',phone:'01012345679'})).j,TS2T=await lg(TS2);
  await call('POST','/admin/teachers/'+TS2.id+'/plan/grant',AT,{kind:'plan',plan_id:PL});const CS3=(await call('POST','/courses',TS2T,{grade:'تالتة ثانوي',title:'كورس S3',price:100})).j.id,before=Object.keys(charges).length;
  const nf=await call('POST','/pay',A,{cid:CS3,method:'f'});ok('مدرس اشتراك خطته مفعّلة لكن ما ربطش فوري: الدفع مرفوض ومفيش عملية اتبعتت لفوري المنصة',nf.s===403&&/ما فعّلش/.test(nf.j.error)&&Object.keys(charges).length===before,nf)}
const code=await call('POST','/teacher/fawry',TST,{merchant_code:'TS',secure_key:'tskey',base:MB,enabled:true});ok('مدرس الاشتراك يربط فوري بدون إذن',code.s===200,code);
const gf=(await call('GET','/teacher/fawry',TST)).j;ok('المفتاح السري عمره ما بيرجع',!JSON.stringify(gf).includes('tskey')&&gf.key_set===true&&gf.verified_ts===null,gf);
ok('اختبار اتصال فوري المدرس',(await call('POST','/teacher/fawry/test',TST)).j.ok===true);
ok('base غير https/داخلي بيتفحص (رابط غلط)',(await call('POST','/teacher/fawry',TST,{merchant_code:'TS',base:'ftp://x'})).s===400);
// ---- 5) اشتراك المدرس بخطة (على فوري المنصة) ----
const sp=(await call('POST','/teacher/plan/subscribe',TST,{plan_id:PL})).j;ok('طلب دفع الخطة اتعمل بمبلغ الخطة',sp.ref&&sp.amount===300,sp);
ok('الدفع على تاجر المنصة PLAT',charges[sp.ref]?.code==='PLAT',charges[sp.ref]);
ok('لسه ما اتدفعش: مش مفعّل',(await call('POST','/teacher/plan/check',TST,{ref:sp.ref})).j.paid===false&&(await call('GET','/teacher/plan',TST)).j.status==='none');
paid.add(sp.ref);ok('بعد الدفع: متفعّل',(await call('POST','/teacher/plan/check',TST,{ref:sp.ref})).j.paid===true);
let tp=(await call('GET','/teacher/plan',TST)).j;const until1=tp.sub_until;ok('الخطة نشطة وحدها 2 طالب',tp.status==='active'&&tp.cap===2&&tp.used===0&&until1>Date.now()+29*864e5,tp);
await call('POST','/teacher/plan/check',TST,{ref:sp.ref});ok('تأكيد مكرر ما يمدّش الاشتراك مرتين',(await call('GET','/teacher/plan',TST)).j.sub_until===until1);
// ---- 6) دفع الطالب لمدرس الاشتراك: فلوسه للمدرس بس ----
const payOf=async(tok,cid)=>{const r=(await call('POST','/pay',tok,{cid,method:'f'})).j;if(r.ref){paid.add(r.ref);return{r,c:(await call('POST','/pay/check',tok,{ref:r.ref})).j}}return{r}};
const a1=await payOf(A,CS);ok('طالب A دفع لمدرس الاشتراك على تاجر المدرس TS مش PLAT',a1.c.paid===true&&charges[a1.r.ref].code==='TS',charges[a1.r.ref]);
ok('أول معاملة حقيقية بتعلّم الربط "اتختبر"',(await call('GET','/teacher/fawry',TST)).j.verified_ts>0);
ok('محفظة الطالب مرفوضة لمدرس الاشتراك',(await call('POST','/pay',Bs,{cid:CS,method:'w'})).s===403);
ok('تحويل يدوي مرفوض لمدرس الاشتراك',(await call('POST','/pay',Bs,{cid:CS,method:'m:instapay'})).s===403);
const b1=await payOf(Bs,CS);ok('طالب B دفع',b1.c.paid===true);
// ---- 7) المدير ما يشوفش فلوس مدرس الاشتراك ----
const ov=(await call('GET','/admin/overview',AT)).j;ok('إجمالي المنصة عند المدير مفيهوش فلوس مدرس الاشتراك',ov.subs.n===0&&ov.subs.g===0,ov.subs);
const tl=(await call('GET','/teachers?limit=50',AT)).j.rows,rs=tl.find(t=>t.id===TS.id);ok('المدير يشوف عند مدرس الاشتراك: الخطة والحد والعدد فقط (من غير فلوس)',rs.n===0&&rs.g===0&&rs.t===0&&rs.used===2&&rs.cap===2&&rs.plan_name==='الأساسية'&&rs.contract==='subscription',rs);
const cl=(await call('GET','/courses?limit=50',AT)).j.rows.find(c=>c.id===CS);ok('كورس مدرس الاشتراك عند المدير: مفيش أرقام فلوس/مشتركين',cl.n===0&&cl.g===0,cl);
const to=(await call('GET','/teacher/overview',TST)).j.totals;ok('المدرس يشوف كل فلوسه (200) بدون خصم للمدير',to.n===2&&to.g===200&&to.a===0&&to.f===0&&to.t===200,to);
// ---- 8) الحد: تنبيه + قفل ----
let al=(await call('GET','/admin/alerts',AT)).j;ok('وصل الحد: تنبيه واحد للمدير',al.rows.filter(a=>a.kind==='cap').length===1&&al.unseen>=1,al.rows);
const c1=await call('POST','/pay',Cs,{cid:CS,method:'f'});ok('بعد اكتمال العدد: أي طالب جديد ما يقدرش يشترك في أي كورس للمدرس',c1.s===403&&/اكتمال/.test(c1.j.error),c1);
const CS2=(await call('POST','/courses',TST,{grade:'تالتة ثانوي',title:'كورس S2',price:50})).j.id;ok('وكمان في كورس تاني للمدرس نفسه',(await call('POST','/pay',Cs,{cid:CS2,method:'f'})).s===403);
ok('طلبات مرفوضة ما بتولّدش تنبيهات مكررة',(await call('GET','/admin/alerts',AT)).j.rows.filter(a=>a.kind==='cap').length===1);
ok('الطلاب الحاليين لسه عندهم وصول',(await call('GET','/state',A)).j.subs.includes(CS));
// ---- 9) اشتراك إضافي ----
const ex=(await call('POST','/teacher/plan/subscribe',TST,{kind:'extra'})).j;ok('الإضافي بنفس سعر الخطة',ex.amount===300,ex);paid.add(ex.ref);await call('POST','/teacher/plan/check',TST,{ref:ex.ref});
tp=(await call('GET','/teacher/plan',TST)).j;ok('السعة بقت 4 والمدة ما اتغيرتش',tp.cap===4&&tp.extra===2&&tp.sub_until===until1,tp);
const c2=await payOf(Cs,CS);ok('بعد الإضافي الطالب الجديد يقدر',c2.c.paid===true);
ok('تقرير مدفوعات الاشتراك عند المدير (3 مدفوعات = 900 منها منحة يدوية)',(await call('GET','/admin/plan-payments',AT)).j.sum.a===900);
// ---- 10) مدرس النسبة: فلوس عند المدير + تقسيم ----
const d1=await payOf(D,CP);ok('مدرس النسبة: الدفع على تاجر المنصة PLAT',d1.c.paid===true&&charges[d1.r.ref].code==='PLAT');
let o2=(await call('GET','/admin/overview',AT)).j.subs;ok('تقسيم النسبة اتسجل عند المدير (100 = 20 مدير + 10 خدمة + 70 مدرس)',o2.n===1&&o2.g===100&&o2.a===20&&o2.f===10&&o2.t===70,o2);
ok('مدرس النسبة: بدون إذن ما يربطش فوري',(await call('POST','/teacher/fawry',TPT,{merchant_code:'TP',secure_key:'tpkey',base:MB,enabled:true})).s===403);
ok('مدرس النسبة: بدون إذن ما يضيفش دومين',(await call('POST','/teacher/site/domain',TPT,{host:'p-teacher.com'})).s===403);
ok('الإذن للمدرس بنظام الاشتراك مرفوض (عنده أصلًا)',(await call('POST','/admin/teachers/'+TS.id+'/permissions',AT,{can_fawry:1})).s===400);
await call('POST','/admin/teachers/'+TP.id+'/permissions',AT,{can_fawry:1,can_domain:0});
ok('بعد الإذن: مدرس النسبة يربط فوري',(await call('POST','/teacher/fawry',TPT,{merchant_code:'TP',secure_key:'tpkey',base:MB,enabled:true})).s===200);
const e1=await payOf(Es,CP);ok('بعد الإذن: الدفع على تاجر المدرس TP',e1.c.paid===true&&charges[e1.r.ref].code==='TP',charges[e1.r.ref]);
const rp=(await call('GET','/teachers?limit=50',AT)).j.rows.find(t=>t.id===TP.id);ok('تقسيم النسبة لسه بيتسجل + مستحق على المدرس (30 = 20+10)',rp.n===2&&rp.g===200&&rp.a===40&&rp.o===30,rp);
await call('POST','/admin/teachers/'+TP.id+'/permissions',AT,{can_fawry:0});
ok('سحب الإذن: الدفع بيرجع لتاجر المنصة',await(async()=>{const r=(await call('POST','/pay',Bs,{cid:CP,method:'f'})).j;return charges[r.ref]?.code==='PLAT'})());
// ---- 11) دومينات ----
ok('دومين غلط',(await call('POST','/teacher/site/domain',TST,{host:'not a domain'})).s===400);
const dm=(await call('POST','/teacher/site/domain',TST,{host:'https://Courses.S-Teacher.com/'})).j;ok('الدومين اتسجل بقيمة التحقق',dm.host==='courses.s-teacher.com'&&dm.txt_name==='_manssati-verify.courses.s-teacher.com'&&dm.txt_value.startsWith('manssati-verify='),dm);
ok('تكرار الدومين مرفوض 409',(await call('POST','/admin/domains',AT,{host:'courses.s-teacher.com'})).s===409);
ok('قبل التحقق: الدومين ما بيقيّدش العرض (لسه غير متحقق)',(await callHost('courses.s-teacher.com','/courses?limit=50')).j.rows.length>=2);
ok('التحقق من DNS بيفشل لو السجل مش موجود',(await call('POST','/teacher/site/domain/verify',TST,{host:dm.host})).j.verified===false);
fs.writeFileSync('/tmp/dns.json',JSON.stringify({[dm.txt_name]:[dm.txt_value]}));
ok('التحقق من DNS ينجح لو السجل موجود',(await call('POST','/teacher/site/domain/verify',TST,{host:dm.host})).j.verified===true);
const hs=await callHost(dm.host,'/courses?limit=50'),ds=await callHost('127.0.0.1:'+PORT,'/courses?limit=50');
ok('دومين المدرس بيعرض كورسات المدرس بس',hs.j.rows.length>0&&hs.j.rows.every(c=>c.tid===TS.id),hs.j.rows.map(c=>c.tid));
ok('دومين المنصة الافتراضي بيعرض كورسات الكل (الكاش ما اتلخبطش بين الدومينات)',ds.j.rows.some(c=>c.tid===TP.id)&&ds.j.rows.some(c=>c.tid===TS.id));
ok('كورس مدرس تاني على دومين المدرس = 404',(await callHost(dm.host,'/course/'+CP)).s===404&&(await callHost(dm.host,'/course/'+CS)).s===200);
ok('/api/site بيرجّع المدرس',(await callHost(dm.host,'/site')).j.teacher?.id===TS.id&&(await callHost('127.0.0.1','/site')).j.scope==='platform');
const ask=async(d,t)=>(await fetch(`http://127.0.0.1:${PORT}/_caddy/ask?domain=${d}&t=${t}`)).status;
ok('Caddy ask: توكن غلط 403 / دومين متحقق 200 / غير معروف 404',await ask(dm.host,'bad')===403&&await ask(dm.host,'asktok')===200&&await ask('evil.com','asktok')===404);
ok('مدير يضبط دومين المنصة الأساسي',(await call('POST','/admin/domains',AT,{host:'manssati.example.com'})).j.txt_value?.startsWith('manssati-verify='));
await call('POST','/admin/site-base',AT,{base:'edu.test'});ok('معرّف محجوز مرفوض',(await call('POST','/teacher/site/handle',TST,{handle:'admin'})).s===400);
ok('معرّف المدرس',(await call('POST','/teacher/site/handle',TST,{handle:'sam'})).s===200);ok('معرّف مكرر 409',(await call('POST','/teacher/site/handle',TPT,{handle:'sam'})).s===409);
ok('الدومين الفرعي بيشتغل بدون DNS تحقق',(await callHost('sam.edu.test','/courses?limit=50')).j.rows.every(c=>c.tid===TS.id));
await call('POST','/admin/teachers/'+TP.id+'/permissions',AT,{can_domain:1});ok('بعد الإذن: مدرس النسبة يضيف دومين',(await call('POST','/teacher/site/domain',TPT,{host:'p-teacher.com'})).s===200);
// ---- 12) انتهاء الاشتراك ----
const dbh=new DatabaseSync('/tmp/ct.db');dbh.exec('PRAGMA busy_timeout=5000');dbh.prepare('update teachers set sub_until=? where id=?').run(Date.now()-1000,TS.id);
const x1=await call('POST','/pay',Cs,{cid:CS2,method:'f'});ok('بعد انتهاء الاشتراك: البيع متوقف',x1.s===403&&/غير متاح/.test(x1.j.error),x1);
await call('GET','/admin/alerts',AT);ok('تنبيه انتهاء الاشتراك',(await call('GET','/admin/alerts',AT)).j.rows.some(a=>a.kind==='expired'));
ok('الطلاب الحاليين لسه عندهم وصول بعد الانتهاء',(await call('GET','/state',A)).j.subs.includes(CS));
ok('الإضافي بعد الانتهاء مرفوض',(await call('POST','/teacher/plan/subscribe',TST,{kind:'extra'})).s===400);
const rn=(await call('POST','/teacher/plan/subscribe',TST,{plan_id:PL})).j;paid.add(rn.ref);await call('POST','/teacher/plan/check',TST,{ref:rn.ref});tp=(await call('GET','/teacher/plan',TST)).j;ok('التجديد بعد الانتهاء: يفتح من تاني ويصفّر الإضافي (السعة 2 والمستخدم 3 = مقفول)',tp.status==='active'&&tp.extra===0&&tp.cap===2,tp);
ok('المستخدم أكبر من السعة بعد تصفير الإضافي: البيع مقفول لحد إضافي جديد',(await call('POST','/pay',Cs,{cid:CS2,method:'f'})).s===403);
const mg=(await call('POST','/admin/teachers/'+TS.id+'/plan/grant',AT,{kind:'extra',note:'كاش'})).j;ok('المدير يمنح إضافي يدوي',!!mg.ref&&(await call('GET','/teacher/plan',TST)).j.cap===4);
// ---- 13) البنية التحتية ----
ok('نوع بنية غلط',(await call('POST','/admin/infra',AT,{kind:'x',provider:'p'})).s===400);
const soon=new Date(Date.now()+5*864e5).toISOString();
const I1=(await call('POST','/admin/infra',AT,{kind:'hosting',provider:'Hetzner',label:'سيرفر 1',endpoint:MB+'/',expires_at:soon,quota_total:1000,quota_used:850,unit:'GB',token:'SUPERSECRET'})).j.id;
const I2=(await call('POST','/admin/infra',AT,{kind:'server',provider:'VPS',label:'سيرفر ميت',endpoint:'127.0.0.1:1'})).j.id;
ok('اختبار اتصال HTTPS ناجح → connected',(await call('POST','/admin/infra/'+I1+'/test',AT)).j.ok===true);ok('اختبار اتصال TCP فاشل → error',(await call('POST','/admin/infra/'+I2+'/test',AT)).j.ok===false);
const inf=(await call('GET','/admin/infra',AT)).j;const r1=inf.rows.find(r=>r.id===I1);ok('اللوحة: الحالة والانتهاء والاستهلاك',r1.status==='connected'&&r1.days_left<=5&&r1.usage_pct===85&&inf.rows.find(r=>r.id===I2).status==='error'&&inf.summary.connected===1&&inf.summary.error===1,inf);
ok('توكن المزود عمره ما بيرجع',!JSON.stringify(inf).includes('SUPERSECRET')&&r1.token_set===true);
const al2=(await call('GET','/admin/alerts?limit=50',AT)).j.rows.filter(a=>a.kind==='infra');ok('تنبيهات: قرب الانتهاء + استهلاك 80%',al2.some(a=>/قربت/.test(a.msg))&&al2.some(a=>/80%/.test(a.msg)),al2);
// ---- 14) صلاحيات ----
for(const [m,p] of [['GET','/admin/plans'],['POST','/admin/plans'],['GET','/admin/infra'],['GET','/admin/alerts'],['GET','/admin/domains'],['GET','/admin/plan-payments'],['POST','/admin/teachers/'+TS.id+'/permissions'],['POST','/admin/teachers/'+TS.id+'/plan/grant'],['POST','/admin/site-base']])ok(`طالب/مدرس ممنوع من ${p}`,(await call(m,p,A,{})).s===403&&(await call(m,p,TST,{})).s===403);
ok('الطالب ما يدخلش لوحة خطط المدرس',(await call('GET','/teacher/plan',A)).s===403);
ok('مدرس تاني ما يشوفش دومينات غيره',(await call('GET','/teacher/site',TPT)).j.domains.every(d=>d.host!==dm.host));
ok('محاولة حذف دومين مدرس تاني ما بتأثرش عليه',(await call('POST','/teacher/site/domain/remove',TPT,{host:dm.host})).s===200&&(await callHost(dm.host,'/courses?limit=50')).j.rows.every(c=>c.tid===TS.id));
srv.kill();mock.close();await sleep(300);console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
