const {chromium}=require('playwright');
const BASE='http://localhost:3113',errs=[];let fails=0;
const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':String(x||''));if(!c)fails++};
(async()=>{
const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:844},locale:'ar-EG'});
const mk=async()=>{const p=await ctx.newPage();p.on('pageerror',e=>errs.push('pageerror: '+e.message+' @ '+(e.stack||'').split('\n').slice(1,3).join('|')));p.on('response',r=>{if(r.status()>=400&&r.url().includes('/api/'))errs.push(r.status()+' '+r.request().method()+' '+r.url().replace(BASE,''))});p.on('console',m=>{if(m.type()=='error')errs.push('console: '+m.text())});p.on('dialog',d=>{p._dlg=d.message();d.accept()});return p};
// ---- admin: create teacher
let a=await mk();await a.goto(BASE+'/');ok('home renders',(await a.innerText('body')).includes('ابدأ رحلتك'));
await a.screenshot({path:'/tmp/s_home.png'});
await a.goto(BASE+'/#admin');await a.fill('#ph','admin');await a.fill('#pw','adminpass99');await a.click('text=تسجيل الدخول');
await a.waitForSelector('text=نظرة عامة');
await a.click('text=المدرسين');await a.waitForTimeout(700);await a.fill('#tn','أ. محمد صلاح');await a.fill('#ts','لغة عربية');await a.click('text=إنشاء حساب + رابط');
await a.waitForSelector('text=احفظها دلوقتي');const box=await a.textContent('.box');
const link=box.match(/(http\S+?#t-\w{8})/)[1],pass=box.match(/pass: (\w+)/)[1];ok('teacher link+pass created',!!link&&!!pass,box);
// ---- teacher
const t=await mk();await t.goto(link);await t.reload();await t.waitForSelector('#pw');await t.fill('#pw',pass);await t.click('text=تسجيل الدخول');await t.waitForSelector('text=ملف المدرس والمكان');
await t.fill('#bio','خبرة 15 سنة');await t.fill('#ln','سنتر النور');await t.fill('#la','شارع الجمهورية - طنطا');await t.fill('#lp','01000000000');await t.fill('#lm','https://maps.google.com/?q=30,31');await t.check('#lk');
await t.click('text=حفظ >> nth=0');for(let i=0;i<50&&t._dlg!='تم الحفظ';i++)await t.waitForTimeout(100);ok('teacher profile saved',t._dlg=='تم الحفظ',t._dlg);await t.waitForTimeout(300);
await t.fill('#cn','مراجعة نهائية');await t.selectOption('#cg','تالتة ثانوي');await t.fill('#cs','لغة عربية');await t.fill('#cp','150');await t.fill('#co','200');await t.fill('#cd','كورس شامل');
await t.click('text=إنشاء >> nth=-1');await t.waitForSelector('text=إضافة محاضرة');
ok('course page shows discount',(await t.innerText('body')).includes('خصم 25%'));
for(const n of ['المحاضرة الأولى','المحاضرة الثانية']){await t.fill('#nl1',n);await t.click('text=إضافة >> nth=-1');await t.waitForSelector('text=1. '+'المحاضرة الأولى');}
await t.waitForSelector('text=2. المحاضرة الثانية');
// add 6 explain videos to lecture 1 (more than 5)
const sel=async(id,v)=>t.selectOption(id,v);
const ids=await t.$$eval('[id^=lt]',e=>e.map(x=>x.id.slice(2)));const L1=ids[0];
for(let i=1;i<=6;i++){await t.fill('#mt'+L1,'شرح '+i);await t.fill('#mu'+L1,'https://youtu.be/dQw4w9WgXcQ');await t.click(`button:near(#mu${L1}) >> text=إضافة >> nth=0`).catch(async()=>{await t.evaluate(id=>addM(+id),L1)});await t.waitForFunction(([id,i])=>document.body.innerText.includes('شرح '+i),[L1,i]);}
await t.selectOption('#ms'+L1,'extra|p');await t.fill('#mt'+L1,'ملزمة');await t.fill('#mu'+L1,'https://example.com/a.pdf');await t.evaluate(id=>addM(+id),L1);await t.waitForSelector('text=ملزمة');
for(const [k,n] of [['quiz',2],['hw',2]])for(let i=1;i<=n;i++){await t.selectOption('#qk'+L1,k);await t.fill('#qt'+L1,`${k} سؤال ${i}`);await t.fill(`#qo${L1}_0`,'خطأ');await t.fill(`#qo${L1}_1`,'صح');await t.check(`input[name=qc${L1}][value="1"]`);await t.evaluate(id=>addQ(+id),L1);await t.waitForFunction(([k,i])=>document.body.innerText.includes(k+' سؤال '+i),[k,i]);}
ok('teacher UI: 6 explain videos + questions added',true);
await t.screenshot({path:'/tmp/s_teacher.png',fullPage:true});
// ---- student register via UI
const s=await mk();await s.goto(BASE+'/#register');
for(const [i,v] of [['n0','محمد'],['n1','اشرف'],['n2','عبد الحميد'],['n3','يونس'],['ph','01012345678'],['ni','12345678901234']])await s.fill('#'+i,v);await s.selectOption('#gr','تالتة ثانوي');await s.click('text=التالي');
await s.waitForSelector('#pw2');await s.fill('#pw','secret12');await s.fill('#pw2','secret12');await s.click('text=إرسال الطلب');await s.waitForSelector('text=أهلا تاني');
await s.fill('#ph','01012345678');await s.fill('#pw','secret12');await s.click('button:has-text("تسجيل الدخول")');await s.waitForSelector('text=طلبك لسه قيد المراجعة');ok('pending student blocked',true);
// admin approves + creates wallet code
await a.click('text=طلبات التسجيل');await a.click('text=قبول');await a.waitForSelector('text=مفيش طلبات');
await a.click('text=أكواد الشحن');await a.waitForTimeout(700);await a.fill('#am','500');await a.click('text=إنشاء >> nth=-1');await a.waitForSelector('.box');const code=(await a.textContent('.box')).match(/(\w{10})/)[1];
await s.fill('#pw','secret12');await s.click('button:has-text("تسجيل الدخول")');await s.waitForSelector('text=كورسات جارية');
// charge wallet
await s.click('.chip');await s.fill('#cd',code);await s.click('text=أكد الشحن');await s.waitForSelector('text=تم شحن المحفظة');
// open course from courses page
await s.click('.av');await s.click('text=الكورسات >> nth=-1').catch(()=>{});
await s.evaluate(()=>nav('courses'));await s.waitForSelector('text=مراجعة نهائية');await s.click('text=عرض الكورس');await s.waitForSelector('text=الاشتراك في الكورس!');
const body=await s.innerText('body');ok('course page: price/discount/teacher/location',body.includes('خصم 25%')&&body.includes('سنتر النور')&&body.includes('شارع الجمهورية')&&body.includes('خبرة 15'),body.slice(0,300));
ok('lectures locked before subscribe',(await s.$$('text=اشترك في الكورس لفتح المحاضرات')).length==2);
await s.screenshot({path:'/tmp/s_course_locked.png',fullPage:true});
await s.click('text=الاشتراك في الكورس!');await s.waitForSelector('text=الدفع:');await s.check('#tc');await s.click('text=أكد الدفع');await s.waitForSelector('text=1. المحاضرة الأولى');
const b2=await s.innerText('body');ok('subscribed: 6 explain videos visible',b2.includes('فيديوهات شرح المحاضرة (6)'));
ok('lecture 2 locked by previous hw',b2.includes('لازم تحل واجب المحاضرة السابقة'));
ok('section 3 locked',b2.includes('مقفولة — احل كويز وواجب'));
await s.screenshot({path:'/tmp/s_course_open.png',fullPage:true});
// solve quiz
await s.click('text=ابدأ >> nth=0');await s.waitForSelector('text=تسليم الإجابات');for(const r of await s.$$('#qz input[value="1"]'))await r.check();await s.click('text=تسليم الإجابات');await s.waitForSelector('text=2/2');ok('quiz graded 2/2',true);
await s.click('text=رجوع للمحاضرة');
ok('extra still locked after quiz only',(await s.innerText('body')).includes('مقفولة — احل كويز وواجب'));
await s.click('text=ابدأ >> nth=0');await s.waitForSelector('text=تسليم الإجابات');const rs=await s.$$('#qz input[value="1"]');await rs[0].check();await s.click('text=تسليم الإجابات');await s.waitForSelector('text=1/2');
await s.click('text=رجوع للمحاضرة');const b3=await s.innerText('body');ok('after hw: lecture 1 extra unlocked (PDF shown)',b3.includes('ملزمة'));ok('after hw: lecture 2 unlocked',!b3.includes('لازم تحل واجب المحاضرة السابقة'));
await s.screenshot({path:'/tmp/s_course_unlocked.png',fullPage:true});
// logs
await s.evaluate(()=>{CV=null;QZ=null});await s.evaluate(()=>nav('hw'));await s.waitForSelector('text=سجل الواجبات');await s.waitForSelector('text=1/2');ok('hw log shows 1/2',true);
await s.evaluate(()=>nav('miss'));await s.waitForSelector('text=الأسئلة اللي غلطت فيها');await s.waitForSelector('text=الصح');ok('mistakes page',true);
await s.evaluate(()=>nav('centers'));await s.waitForSelector('text=سنتر النور');ok('centers page',true);
await s.screenshot({path:'/tmp/s_centers.png'});
// admin sees earnings
await a.click('text=نظرة عامة');await a.waitForTimeout(1200);const ab=await a.innerText('body');ok('admin earnings split 30/15/105',ab.includes('٣٠')&&ab.includes('١٥')&&ab.includes('١٠٥'),ab.slice(0,400));
console.log('JS errors:',errs.length?errs:'none');console.log(fails?'FAILURES '+fails:'ALL PASS');await b.close();})().catch(e=>{console.log('TEST CRASH',e.message.slice(0,400),errs);process.exit(1)});
