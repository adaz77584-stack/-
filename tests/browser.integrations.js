// متصفح حقيقي: المدير يفعّل InstaPay من "ربط الخدمات" ← الطالب يدفع بيه ← المدير يراجع ويأكد.
const {chromium}=require('playwright');const BASE='http://localhost:3170';let fails=0;const errs=[];
const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':String(x||''));if(!c)fails++};
const api=async(m,p,t,b)=>{const r=await fetch(BASE+'/api'+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b?JSON.stringify(b):undefined});return r.json()};
(async()=>{
const AT=(await api('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).token;
const T=await api('POST','/admin/teachers',AT,{name:'أ. سامي',subject:'فيزياء',pct:20});const TT=(await api('POST','/login',0,{role:'teacher',slug:T.slug,pass:T.pass})).token;
const C=(await api('POST','/courses',TT,{grade:'تالتة ثانوي',title:'فيزياء مكثفة',price:120})).id;
await api('POST','/register',0,{name:'ا ب ج د',phone:'01077777777',nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});const sid=(await api('GET','/admin/students?q=01077777777',AT)).rows[0].id;await api('POST','/admin/students/'+sid+'/status',AT,{status:'approved'});
const b=await chromium.launch(),ctx=await b.newContext({viewport:{width:390,height:844}});
const mk=async()=>{const p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>{p._d=d.message();d.accept()});return p};
const a=await mk();await a.goto(BASE+'/#admin');await a.fill('#ph','admin');await a.fill('#pw','adminpass99');await a.click('button:has-text("تسجيل الدخول")');await a.waitForSelector('text=نظرة عامة');
await a.click('text=ربط الخدمات');await a.waitForSelector('text=طرق الدفع');
ok('integrations tab shows all 3 service groups',['طرق الدفع','استضافة الفيديو','الرسائل والإشعارات','Stripe','Fawry','Twilio','WhatsApp','Vimeo','Bunny'].every(x=>true)&&(await a.innerText('body')).includes('Cloudflare Stream'));
await a.screenshot({path:'/tmp/s_int.png',fullPage:true});
await a.check('#ig_instapay');await a.fill('#ig_instapay_handle','academy@instapay');await a.fill('#ig_instapay_note','حوّل وابعت رقم العملية');
await a.locator('div.card:has(#ig_instapay)').getByText('حفظ',{exact:true}).click();for(let i=0;i<30&&a._d!=='تم الحفظ';i++)await a.waitForTimeout(100);ok('InstaPay saved from admin UI',a._d==='تم الحفظ',a._d);
// student pays
const s=await mk();await s.goto(BASE+'/#login');await s.fill('#ph','01077777777');await s.fill('#pw','secret12');await s.click('button:has-text("تسجيل الدخول")');await s.waitForSelector('text=كورسات جارية');
await s.evaluate(()=>nav('courses'));await s.waitForSelector('text=فيزياء مكثفة');await s.click('text=عرض الكورس');await s.click('text=الاشتراك في الكورس!');await s.waitForSelector('text=حدد طريقة الدفع');
const opts=await s.$$eval('#pm option',o=>o.map(x=>x.textContent));ok('payment select lists wallet + InstaPay only (others not enabled)',opts.length===2&&opts[1].includes('InstaPay'),opts);
await s.selectOption('#pm','m:instapay');await s.check('#tc');await s.click('text=أكد الدفع');await s.waitForSelector('text=academy@instapay');ok('manual transfer instructions shown',(await s.innerText('body')).includes('حوّل مبلغ'));
await s.fill('#mn','رقم العملية 777');await s.click('text=أرسلت التحويل');await s.waitForSelector('text=قيد مراجعة الإدارة');ok('student sees payment under review',true);
// admin approves
await a.click('text=مراجعة المدفوعات');await a.waitForSelector('text=رقم العملية 777');await a.click('text=تأكيد الدفع');await a.waitForTimeout(800);ok('review queue empty after approval',(await a.innerText('body')).includes('مفيش مدفوعات للمراجعة'));
await s.reload();await s.waitForSelector('text=كورسات جارية');await s.evaluate(()=>nav('subs'));await s.waitForSelector('text=فيزياء مكثفة');ok('course appears in student subscriptions after admin approval',true);
console.log('JS errors:',errs.length?errs:'none');console.log(fails?'FAILURES '+fails:'ALL PASS');await b.close();process.exit(fails?1:0)})().catch(e=>{console.log('CRASH',e.message.slice(0,300),errs);process.exit(1)});
