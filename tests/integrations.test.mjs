// اختبار ربط الخدمات (دفع/فيديو/رسائل) ضد سيرفرات وهمية محلية.  node tests/integrations.test.mjs
import {spawn} from 'node:child_process';import http from 'node:http';import crypto from 'node:crypto';import fs from 'node:fs';import {setTimeout as sleep} from 'node:timers/promises';
const PORT=3160,MOCK=3191,B=`http://127.0.0.1:${PORT}/api`;let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x));if(!c)fails++};
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
// ---------- سيرفر وهمي لكل المزوّدين ----------
const M={stripePaid:false,stripeAmount:15000,fawryPaid:false,sessions:[],msgs:[],hooks:[],fawryCharges:[]};
const mock=http.createServer((req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{const u=new URL(req.url,'http://x'),j=o=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(o))};
  if(u.pathname==='/v1/checkout/sessions'&&req.method==='POST'){if(req.headers.authorization!=='Bearer sk_test_SECRET123'){res.writeHead(401);return res.end('{}')}M.sessions.push(Object.fromEntries(new URLSearchParams(raw)));return j({id:'cs_test_1',url:'http://pay.example/cs_test_1'})}
  if(u.pathname==='/v1/checkout/sessions/cs_test_1')return j({payment_status:M.stripePaid?'paid':'unpaid',amount_total:M.stripeAmount,currency:M.sessions.at(-1)?.['line_items[0][price_data][currency]']||'usd'});
  if(u.pathname==='/v1/balance')return j({object:'balance'});
  if(u.pathname==='/ECommerceWeb/Fawry/payments/charge'){const b=JSON.parse(raw),exp=sha(b.merchantCode+b.merchantRefNum+''+'PAYATFAWRY'+b.amount+'FAWRYKEY');M.fawryCharges.push({ref:b.merchantRefNum,sigOk:b.signature===exp});return j({statusCode:200,referenceNumber:'998877'})}
  if(u.pathname==='/ECommerceWeb/Fawry/payments/status/v2'){const ref=u.searchParams.get('merchantRefNumber'),c=M.fawryCharges.find(x=>x.ref===ref);return j({statusCode:200,statusDescription:'ok',paymentStatus:M.fawryPaid&&c?'PAID':'UNPAID',paymentAmount:150})}
  if(/Messages\.json$/.test(u.pathname)){M.msgs.push({via:'twilio',auth:req.headers.authorization,...Object.fromEntries(new URLSearchParams(raw))});return j({sid:'SM1'})}
  if(/^\/2010-04-01\/Accounts\/AC1\.json$/.test(u.pathname))return j({sid:'AC1'});
  if(u.pathname==='/PID/messages'){M.msgs.push({via:'whatsapp',auth:req.headers.authorization,...JSON.parse(raw)});return j({ok:1})}
  if(u.pathname==='/PID')return j({id:'PID'});
  if(u.pathname==='/hook'){M.hooks.push({sig:req.headers['x-signature'],raw});return j({ok:1})}
  res.writeHead(404);res.end('{}')})}).listen(MOCK);
const env={...process.env,PORT:String(PORT),DB_FILE:'/tmp/int.db',ADMIN_PASS:'adminpass99',ALLOW_PRIVATE_URLS:'1',MASTER_KEY:'test-master-key',RATE_LIMIT:'100000'};
for(const f of['/tmp/int.db','/tmp/int.db-wal','/tmp/int.db-shm'])fs.rmSync(f,{force:true});
const srv=spawn('node',['server.js'],{env,stdio:'ignore'});await sleep(1500);
const call=async(m,p,t,b,h={})=>{let r;try{r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:(b===undefined||m==='GET')?undefined:(typeof b=='string'?b:JSON.stringify(b))})}catch{return{s:0,j:{}}}let j;try{j=await r.json()}catch{j={}}return{s:r.status,j}};
const AT=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;
const mk=`http://127.0.0.1:${MOCK}`;
// ----- أساسيات -----
const T=(await call('POST','/admin/teachers',AT,{name:'م',subject:'ع',pct:20})).j;const TT=(await call('POST','/login',0,{role:'teacher',slug:T.slug,pass:T.pass})).j.token;
const C=(await call('POST','/courses',TT,{grade:'تالتة ثانوي',title:'كورس الدفع',price:150})).j.id;
const mkStudent=async(ph)=>{await call('POST','/register',0,{name:'ا ب ج د',phone:ph,nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});const r=(await call('GET','/admin/students?q='+ph,AT)).j.rows[0];await call('POST','/admin/students/'+r.id+'/status',AT,{status:'approved'});return{id:r.id,t:(await call('POST','/login',0,{role:'student',phone:ph,pass:'secret12'})).j.token}};
const subscribed=async(t)=>(await call('GET','/course/'+C,t)).j.course.subscribed;
// ----- أسرار -----
ok('stripe enable w/o keys refused',(await call('POST','/admin/integrations/stripe',AT,{enabled:true,cfg:{}})).s===400);
ok('save stripe',(await call('POST','/admin/integrations/stripe',AT,{enabled:true,cfg:{secret_key:'sk_test_SECRET123',webhook_secret:'whsec_TESTSECRET',api_base:mk}})).j.ok===1);
const ls=await call('GET','/admin/integrations',AT);const st=ls.j.items.find(i=>i.id==='stripe');
ok('secrets masked in admin API (never returned)',!JSON.stringify(ls.j).includes('sk_test_SECRET123')&&!JSON.stringify(ls.j).includes('whsec_TESTSECRET')&&st.fields.find(f=>f.k==='secret_key').set===true);
ok('secrets never in student state',!JSON.stringify((await call('GET','/state',AT)).j).includes('SECRET'));
ok('keeping masked value does not overwrite secret',(await call('POST','/admin/integrations/stripe',AT,{enabled:true,cfg:{secret_key:'••••••',webhook_secret:'',api_base:mk}})).j.ok===1&&(await call('POST','/admin/integrations/stripe/test',AT)).j.ok===true);
await sleep(300);const raw=['/tmp/int.db','/tmp/int.db-wal'].map(f=>fs.existsSync(f)?fs.readFileSync(f).toString('latin1'):'').join('');
ok('secrets ENCRYPTED at rest (not in DB file)',!raw.includes('sk_test_SECRET123')&&!raw.includes('whsec_TESTSECRET'));
ok('unknown provider refused',(await call('POST','/admin/integrations/evil',AT,{enabled:true})).s===400);
ok('non-admin cannot read/save integrations',(await call('GET','/admin/integrations',TT)).s===403&&(await call('POST','/admin/integrations/stripe',TT,{enabled:false})).s===403);
// ----- SSRF (سيرفر تاني بدون ALLOW_PRIVATE_URLS) -----
{const p2=spawn('node',['server.js'],{env:{...env,PORT:String(PORT+1),DB_FILE:'/tmp/int2.db',ALLOW_PRIVATE_URLS:'0'},stdio:'ignore'});await sleep(1500);const b2=`http://127.0.0.1:${PORT+1}/api`;
  const tk=(await (await fetch(b2+'/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'admin',user:'admin',pass:'adminpass99'})})).json()).token;
  for(const u of['http://127.0.0.1:9','http://localhost/x','https://169.254.169.254/latest','https://10.0.0.5','http://example.com'])ok('SSRF blocked: '+u,(await fetch(b2+'/admin/integrations/stripe',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+tk},body:JSON.stringify({enabled:false,cfg:{api_base:u}})})).status===400);p2.kill()}
// ----- Stripe + عملة -----
ok('branding: USD',(await call('POST','/admin/branding',AT,{brand:'Global Academy',currency:'usd',symbol:'$',country_code:'+20',public_url:'http://127.0.0.1:3160'})).j.ok===1);
const s1=await mkStudent('01011111111');
const state=(await call('GET','/state',s1.t)).j.settings;ok('state exposes brand/currency/pay methods',state.brand==='Global Academy'&&state.currency==='USD'&&state.pay.some(p=>p.id==='stripe')&&!JSON.stringify(state).includes('SECRET'),state);
const pay=(await call('POST','/pay',s1.t,{cid:C,method:'stripe'})).j;ok('stripe checkout session created via API',pay.url==='http://pay.example/cs_test_1'&&M.sessions[0]['line_items[0][price_data][unit_amount]']==='15000'&&M.sessions[0]['line_items[0][price_data][currency]']==='usd'&&M.sessions[0].client_reference_id===pay.ref,M.sessions[0]);
ok('unpaid → check says not paid & not subscribed',(await call('POST','/pay/check',s1.t,{ref:pay.ref})).j.paid===false&&!(await subscribed(s1.t)));
const body=JSON.stringify({type:'checkout.session.completed',data:{object:{metadata:{ref:pay.ref}}}}),sign=(t,secret='whsec_TESTSECRET')=>`t=${t},v1=${crypto.createHmac('sha256',secret).update(t+'.'+body).digest('hex')}`;
const wh=(sig)=>call('POST','/stripe/webhook',0,body,{'stripe-signature':sig});const now=Math.floor(Date.now()/1000);
ok('webhook with bad signature rejected',(await wh(sign(now,'wrong'))).s===400);
ok('webhook with stale timestamp (replay) rejected',(await wh(sign(now-3600))).s===400);
ok('webhook without signature rejected',(await wh('')).s===400);
ok('valid webhook but NOT paid at Stripe → no enrollment (re-verified server-side)',(await wh(sign(now))).s===200&&!(await subscribed(s1.t)));
M.stripeAmount=100;M.stripePaid=true;await wh(sign(now));ok('paid but WRONG amount → no enrollment',!(await subscribed(s1.t)));
M.stripeAmount=15000;await wh(sign(now));ok('valid webhook + paid + correct amount → enrolled',await subscribed(s1.t));
await wh(sign(now));ok('webhook replay is idempotent (one subscription)',(await call('GET','/admin/overview',AT)).j.subs.n===1);
// ----- Fawry من الإعدادات -----
await call('POST','/admin/branding',AT,{brand:'Global Academy',currency:'EGP',symbol:'ج.م',country_code:'+20',public_url:''});
ok('fawry save',(await call('POST','/admin/integrations/fawry',AT,{enabled:true,cfg:{merchant_code:'MC1',secure_key:'FAWRYKEY',base:mk}})).j.ok===1);
const s2=await mkStudent('01022222222');const fp=(await call('POST','/pay',s2.t,{cid:C,method:'f'})).j;
ok('fawry charge sent with correct signature + reference returned',fp.fref==='998877'&&M.fawryCharges[0]?.sigOk===true,[fp,M.fawryCharges]);
ok('fawry unpaid → not enrolled',(await call('POST','/pay/check',s2.t,{ref:fp.ref})).j.paid===false&&!(await subscribed(s2.t)));
M.fawryPaid=true;ok('fawry paid → verified with Fawry then enrolled',(await call('POST','/pay/check',s2.t,{ref:fp.ref})).j.paid===true&&await subscribed(s2.t));
ok('fawry test button',(await call('POST','/admin/integrations/fawry/test',AT)).j.ok===true);
// ----- تحويل يدوي -----
await call('POST','/admin/integrations/instapay',AT,{enabled:true,cfg:{handle:'academy@instapay',note:'حوّل المبلغ وابعت رقم العملية'}});
const s3=await mkStudent('01033333333');const mp=(await call('POST','/pay',s3.t,{cid:C,method:'m:instapay'})).j;
ok('manual instructions shown (handle + amount)',mp.manual?.fields.some(f=>f.v==='academy@instapay')&&mp.manual.amount===150,mp);
ok('manual: empty note refused',(await call('POST','/pay/manual',s3.t,{ref:mp.ref,note:''})).s===400);
ok('manual: student cannot self-confirm',(await call('POST','/pay/check',s3.t,{ref:mp.ref})).j.paid===false&&!(await subscribed(s3.t)));
ok('manual: submit proof → review',(await call('POST','/pay/manual',s3.t,{ref:mp.ref,note:'رقم العملية 12345'})).j.ok===1);
const rv=(await call('GET','/admin/payments?status=review',AT)).j;ok('admin sees payment in review with note',rv.rows.length===1&&rv.rows[0].note==='رقم العملية 12345');
ok('student cannot approve own payment',(await call('POST','/admin/payments/'+mp.ref+'/decide',s3.t,{approve:true})).s===403);
ok('admin approves → enrolled',(await call('POST','/admin/payments/'+mp.ref+'/decide',AT,{approve:true})).j.ok===1&&await subscribed(s3.t));
ok('approved payment cannot be decided twice',(await call('POST','/admin/payments/'+mp.ref+'/decide',AT,{approve:true})).s===400);
ok('instapay disabled → method refused',(await call('POST','/admin/integrations/instapay',AT,{enabled:false,cfg:{}})).j.ok===1&&(await call('POST','/pay',(await mkStudent('01044444444')).t,{cid:C,method:'m:instapay'})).s===400);
// ----- فيديو -----
const L=(await call('POST','/courses/'+C+'/lectures',TT,{title:'م1'})).j.id,addv=u=>call('POST','/lectures/'+L+'/media',TT,{sec:'explain',type:'v',title:'v',url:u});
ok('youtube allowed by default',(await addv('https://youtu.be/dQw4w9WgXcQ')).s===200);ok('direct mp4 allowed by default',(await addv('https://cdn.example.com/a.mp4')).s===200);
ok('vimeo refused until enabled',(await addv('https://vimeo.com/76979871')).s===400);
await call('POST','/admin/integrations/vimeo',AT,{enabled:true,cfg:{}});ok('vimeo allowed after admin enables it',(await addv('https://vimeo.com/76979871')).s===200);
ok('unknown video host refused',(await addv('https://evil.example.com/watch?v=1')).s===400);
ok('bunny/cloudflare disabled by default',(await addv('https://iframe.mediadelivery.net/embed/1/abc')).s===400&&(await addv('https://customer-x.cloudflarestream.com/abc/iframe')).s===400);
// ----- رسائل -----
await call('POST','/admin/integrations/twilio',AT,{enabled:true,cfg:{account_sid:'AC1',auth_token:'tok123',from:'+15550001111',api_base:mk}});
await call('POST','/admin/integrations/whatsapp',AT,{enabled:true,cfg:{phone_id:'PID',token:'watoken',api_base:mk}});
await call('POST','/admin/integrations/webhook',AT,{enabled:true,cfg:{url:mk+'/hook',secret:'hooksecret'}});
ok('twilio/whatsapp/webhook test buttons',(await call('POST','/admin/integrations/twilio/test',AT)).j.ok&&(await call('POST','/admin/integrations/whatsapp/test',AT)).j.ok&&(await call('POST','/admin/integrations/webhook/test',AT)).j.ok);
M.msgs.length=0;M.hooks.length=0;
await call('POST','/register',0,{name:'ا ب ج د',phone:'01055555555',nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});
const r5=(await call('GET','/admin/students?q=01055555555',AT)).j.rows[0];await call('POST','/admin/students/'+r5.id+'/status',AT,{status:'approved'});await sleep(800);
const tw=M.msgs.find(m=>m.via==='twilio'),wa=M.msgs.find(m=>m.via==='whatsapp'),hk=M.hooks.at(-1);
ok('approval SMS via Twilio (+20 intl format, basic auth)',tw&&tw.To==='+201055555555'&&tw.From==='+15550001111'&&tw.Body.includes('Global Academy')&&tw.auth==='Basic '+Buffer.from('AC1:tok123').toString('base64'),tw);
ok('approval via WhatsApp Cloud API (bearer token)',wa&&wa.to==='201055555555'&&wa.auth==='Bearer watoken',wa);
ok('webhook delivered with valid HMAC signature',hk&&hk.sig===crypto.createHmac('sha256','hooksecret').update(hk.raw).digest('hex'),hk);
// ----- إعادة تعيين باسورد الطالب -----
const old=s1.t;const rp=(await call('POST','/admin/students/'+s1.id+'/reset',AT)).j;
ok('admin resets student password → temp password works',(await call('POST','/login',0,{role:'student',phone:'01011111111',pass:rp.pass})).s===200);
ok('old password & old sessions dead after reset',(await call('POST','/login',0,{role:'student',phone:'01011111111',pass:'secret12'})).s===401&&(await call('GET','/me/logs',old)).s===403);
ok('student cannot reset passwords',(await call('POST','/admin/students/'+s1.id+'/reset',s2.t)).s===403);
const au=(await call('GET','/admin/audit',AT)).j.rows.map(a=>a.ev);ok('audit has integration_saved / payment_paid / payment_review',['integration_saved','payment_paid','payment_review'].every(e=>au.includes(e)),au);
srv.kill();mock.close();console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
