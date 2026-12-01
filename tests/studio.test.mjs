// اختبارات Design Studio: node tests/studio.test.mjs
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';import fs from 'node:fs';import {DatabaseSync} from 'node:sqlite';
const PORT=3210,B=`http://127.0.0.1:${PORT}/api`;let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x)?.slice(0,300));if(!c)fails++};
for(const f of ['/tmp/st.db','/tmp/st.db-wal','/tmp/st.db-shm','/tmp/st.db.key'])try{fs.unlinkSync(f)}catch{}
let srv;const start=async()=>{srv=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT),DB_FILE:'/tmp/st.db',ADMIN_PASS:'adminpass99',RATE_LIMIT:'100000'},stdio:'ignore'});await sleep(1500)};await start();
process.on('exit',()=>{try{srv.kill()}catch{}});process.on('uncaughtException',e=>{console.log('CRASH',e.message);process.exit(1)});
const call=async(m,p,t,b)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b&&m!=='GET'?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const login=async()=>(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;let AT=await login();
const blank=(o={})=>({v:1,mode:'auto',dir:'auto',base:'t01',mix:{},ov:{light:{},dark:{}},...o});
const prev=async(config,t=AT)=>call('POST','/admin/studio/preview',t,{config});
// ===== 1) المكتبة =====
const st=(await call('GET','/admin/studio',AT)).j,T=st.templates;const ids=T.map(t=>t.id),keys=Object.keys(st.tokens);
ok('24 قالب على الأقل بأسماء وتصنيفات مختلفة',T.length>=24&&new Set(ids).size===T.length&&new Set(T.map(t=>t.name)).size===T.length&&new Set(T.map(t=>t.cat)).size>=6,[T.length,new Set(T.map(t=>t.cat)).size]);
ok('كل قالب كامل (كل التوكنز في الفاتح والداكن)',T.every(t=>keys.every(k=>t.light[k]&&t.dark[k])),T.find(t=>!keys.every(k=>t.light[k]&&t.dark[k]))?.id);
ok('12 مجموعة عناصر قابلة للدمج',Object.keys(st.groups).sort().join()==='backgrounds,buttons,cards,course,dashboard,forms,header,login,navigation,quiz,sidebar,typography');
let badT=[];for(const id of ids){const r=await prev(blank({base:id}));if(r.j.problems?.length)badT.push([id,r.j.problems[0]])}ok('كل القوالب صالحة للنشر (تباين ≥ 3:1 في الوضعين)',badT.length===0,badT);
const t01=T.find(t=>t.id==='t01');ok('القالب "الأصلي" = قيم المنصة الحالية بالظبط',t01.dark['--bg']==='#070b13'&&t01.dark['--card']==='#111827'&&t01.dark['--pr']==='#0080ff'&&t01.light['--bg']==='#f2f5f8'&&t01.dark['--ds-hd-bg']==='#0080ff'&&t01.dark['--ds-bar-bg']==='#6cbf4a');
// ===== 2) الدمج الحقيقي =====
const tk=id=>T.find(t=>t.id===id);const G=st.groups;
const mix12={};const pool=['t03','t04','t06','t09','t10','t12','t13','t15','t18','t21','t22','t24'];Object.keys(G).forEach((g,i)=>mix12[g]=pool[i]);
const mx=(await prev(blank({base:'t02',mix:mix12}))).j;
const sameGroup=(g,t,m)=>G[g].every(k=>mx.vars[m][k]===tk(t).dark[k]||m==='light');
ok('كل عنصر خد توكنز القالب اللي اختاره (مش الأساسي) — الدمج على مستوى التوكنز',Object.entries(mix12).every(([g,t])=>G[g].every(k=>mx.vars.dark[k]===tk(t).dark[k]&&mx.vars.light[k]===tk(t).light[k])),Object.entries(mix12).filter(([g,t])=>!G[g].every(k=>mx.vars.dark[k]===tk(t).dark[k])).map(x=>x[0]));
const m2=(await prev(blank({base:'t02',mix:{sidebar:'t03',buttons:'t13'}}))).j;
ok('دمج جزئي: الشريط الجانبي من t03 والأزرار من t13 والباقي من الأساسي t02',m2.vars.dark['--ds-sb-bg']===tk('t03').dark['--ds-sb-bg']&&m2.vars.dark['--pr']===tk('t13').dark['--pr']&&m2.vars.dark['--ds-hd-bg']===tk('t02').dark['--ds-hd-bg']&&m2.vars.dark['--card']===tk('t02').dark['--card']);
ok('الدمج بيطلع CSS فيه المتغيرات الحقيقية للوضعين',m2.css.includes(':root{')&&m2.css.includes(':root[data-theme=light]{')&&m2.css.includes('prefers-color-scheme:light')&&m2.css.includes('--pr:'+tk('t13').dark['--pr']));
ok('الدمج مع قالب غير موجود أو مجموعة غلط مرفوض',(await prev(blank({mix:{sidebar:'t99'}}))).s===400&&(await prev(blank({mix:{nope:'t02'}}))).s===400&&(await prev(blank({base:'zzz'}))).s===400);
// ===== 3) تخصيص الألوان =====
const ov=(await prev(blank({ov:{dark:{'--pr':'#ff0000'},light:{}}}))).j;ok('تخصيص لون الوضع الداكن بس',ov.vars.dark['--pr']==='#ff0000'&&ov.vars.light['--pr']==='#0080ff');
const forms=[['hex','#12ab34'],['rgb','rgb(10,120,200)'],['rgba','rgba(10,120,200,0.5)'],['hsl','hsl(210,80%,45%)'],['hsla','hsla(210,80%,45%,0.4)'],['hex8','#0080ff80'],['grad','linear-gradient(135deg,#0080ff,#06b6d4)'],['radial','radial-gradient(circle,#ff0066,#220033)']];
for(const [n,v] of forms){const k=n==='grad'||n==='radial'?'--ds-bg-img':'--pr';const r=await prev(blank({ov:{dark:{[k]:v}}}));ok('قيمة '+n+' مقبولة ('+v.slice(0,22)+')',r.s===200&&r.j.vars.dark[k]===v,r)}
const evil=[['--pr','url(http://evil)'],['--pr','red;background:url(x)'],['--pr','#fff}body{display:none'],['--pr','red'],['--bg','@import url(x)'],['--tx','javascript:alert(1)'],['--ds-bg-img','url(http://evil.com/x.png)'],['--ds-bg-img','linear-gradient(red,blue)'],['--ds-hd-bg','linear-gradient(#fff)'],['--ds-font','Evil,serif'],['--ds-fs','30px'],['--ds-lh','5'],['--ds-card-radius','9999px'],['--ds-card-radius','10;color:red'],['--ds-card-shadow','0 0 0 #000;x'],['--zzz','#fff'],['--ds-fs',12],['--pr','<script>'],['--pr','#fff\n}'],['--ds-card-shadow','url(a)'],['--ds-btn-shadow','0 0 0 #000 expression(1)'],['--ds-hd-shadow','javascript(1)'],['--ds-card-shadow','0 0 0 import']];
let leaks=[];for(const [k,v] of evil){const r=await prev(blank({ov:{dark:{[k]:v}}}));if(r.s!==400)leaks.push([k,v,r.s])}ok('رفض كل قيم CSS غير الآمنة (url / ; / } / @import / javascript / خط خارجي / تدرج غلط / توكن مجهول)',leaks.length===0,leaks);
ok('إعدادات ضخمة مرفوضة',(await prev(blank({ov:{dark:Object.fromEntries(Array.from({length:3000},(_,i)=>['--pr'+i,'#fff'])) }}))).s===400);
ok('وضع/اتجاه غلط مرفوض',(await prev(blank({mode:'x'}))).s===400&&(await prev(blank({dir:'up'}))).s===400);
// ===== 4) تباين =====
const lo=await prev(blank({ov:{dark:{'--tx':'#0b0f18'}}}));ok('نص غامق على خلفية غامقة → مشاكل تباين وغير صالح للنشر',lo.j.problems.some(p=>p.includes('--tx')&&p.includes('--bg')),lo.j.problems);
const wr=await prev(blank({ov:{dark:{'--tx':'#6b7785'}}}));ok('تباين 3–4.5 → تنبيه بس (صالح)',wr.j.problems.length===0&&wr.j.warnings.some(w=>w.includes('--tx')),[wr.j.problems,wr.j.warnings.slice(0,2)]);
ok('تقرير التباين فيه كل الأزواج للوضعين بنسب',wr.j.contrast.length===st.pairs.length*2&&wr.j.contrast.every(c=>typeof c.ratio==='number'));
const gh=await prev(blank({ov:{dark:{'--ds-hd-bg':'linear-gradient(90deg,#ffffff,#eeeeee)'}}}));ok('تدرج الهيدر بيتفحص بكل ألوانه (أبيض على أبيض = مرفوض)',gh.j.problems.some(p=>p.includes('--ds-hd-bg')));
// ===== 5) نشر =====
ok('قبل أي نشر: مفيش CSS (الافتراضي شغّال)',(await call('GET','/theme')).j.css==='');
ok('نشر من غير مسودة مرفوض',(await call('POST','/admin/studio/publish',AT,{scope:'all'})).s===400);
await call('POST','/admin/studio/draft',AT,{scope:'all',config:blank({base:'t03',ov:{dark:{'--tx':'#0b0f18'}}})});const pf=await call('POST','/admin/studio/publish',AT,{scope:'all'});ok('نشر تصميم ضعيف التباين = 422 ومفيش تأثير',pf.s===422&&(await call('GET','/theme')).j.css==='',pf);
await call('POST','/admin/studio/draft',AT,{scope:'all',config:blank({base:'t03',mode:'dark',dir:'rtl'})});const pu=await call('POST','/admin/studio/publish',AT,{scope:'all'});ok('نشر تصميم صالح',pu.s===200&&pu.j.ver===1,pu);
const th=(await call('GET','/theme')).j;ok('/api/theme (من غير تسجيل دخول) بيرجّع CSS الجديد + الوضع والاتجاه',th.css.includes('--pr:'+tk('t03').dark['--pr'])&&th.mode==='dark'&&th.dir==='rtl'&&th.v===1&&th.scope==='all',th.scope);
ok('حجم الـCSS صغير (أقل من 12KB) — مفيش تأثير على الأداء',th.css.length<12000,th.css.length);
ok('مفيش أي أسرار في رد التصميم',!/secret|token|password|merchant|key/i.test(JSON.stringify(th).replace(/--[a-z-]+/g,'')),JSON.stringify(th).slice(0,100));
const t0=Date.now();for(let i=0;i<150;i++)await fetch(B+'/theme');ok('150 طلب تصميم في أقل من 3 ثواني',Date.now()-t0<3000,Date.now()-t0);
// نطاقات
await call('POST','/admin/studio/draft',AT,{scope:'student',config:blank({base:'t13',mode:'light'})});await call('POST','/admin/studio/publish',AT,{scope:'student'});
const rs=async r=>(await call('GET','/theme?role='+r)).j;const s1=await rs('student');
ok('تصميم مختلف للطالب',s1.scope==='student'&&s1.css.includes('--pr:'+tk('t13').dark['--pr'])&&s1.mode==='light');
ok('المدرس/المدير/الزائر لسه على الموحّد',(await rs('teacher')).scope==='all'&&(await rs('admin')).scope==='all'&&(await rs('guest')).scope==='all'&&(await rs('hacker')).scope==='all');
await call('POST','/admin/studio/draft',AT,{scope:'teacher',config:blank({base:'t06'})});await call('POST','/admin/studio/publish',AT,{scope:'teacher'});await call('POST','/admin/studio/draft',AT,{scope:'admin',config:blank({base:'t12'})});await call('POST','/admin/studio/publish',AT,{scope:'admin'});
ok('تصميم مستقل لكل واجهة (طالب/مدرس/مدير)',(await rs('teacher')).css.includes('--pr:'+tk('t06').dark['--pr'])&&(await rs('admin')).css.includes('--pr:'+tk('t12').dark['--pr'])&&new Set([(await rs('student')).css,(await rs('teacher')).css,(await rs('admin')).css]).size===3);
await call('POST','/admin/studio/draft',AT,{scope:'all',config:blank({base:'t09'})});const p2=await call('POST','/admin/studio/publish',AT,{scope:'all'});ok('نشر جديد: الإصدار 2 والكاش اتحدّث فورًا',p2.j.ver===2&&(await rs('guest')).css.includes('--pr:'+tk('t09').dark['--pr'])&&(await rs('guest')).v===2);
await call('POST','/admin/studio/reset',AT,{scope:'student'});ok('إلغاء نشر نطاق الطالب → يرجع للموحّد',(await rs('student')).scope==='all');
// ===== 6) إصدارات =====
const vs=(await call('GET','/admin/studio/versions?scope=all',AT)).j.rows;ok('سجل الإصدارات فيه المسودات والنشر',vs.length>=4&&vs.some(v=>v.kind==='publish')&&vs.some(v=>v.kind==='draft'),vs.map(v=>v.kind));
const firstPub=vs.filter(v=>v.kind==='publish').at(-1);const rst=await call('POST','/admin/studio/restore',AT,{id:firstPub.id});ok('استعادة إصدار قديم (t03) كمسودة (ما بتنشرش لوحدها)',rst.s===200&&rst.j.config.base==='t03'&&(await rs('guest')).css.includes('--pr:'+tk('t09').dark['--pr']));
await call('POST','/admin/studio/publish',AT,{scope:'all'});ok('نشر المستعاد = رجوع للتصميم القديم',(await rs('guest')).css.includes('--pr:'+tk('t03').dark['--pr']));
ok('استعادة إصدار مش موجود 404',(await call('POST','/admin/studio/restore',AT,{id:99999})).s===404);
// ===== 7) قوالب مخصصة =====
const ct=await call('POST','/admin/studio/templates',AT,{name:'قالبي الأول',config:blank({base:'t02',mix:{sidebar:'t03'},ov:{dark:{'--pr':'#aa00ff'}}})});ok('حفظ تصميم مدمج كقالب مخصص',ct.s===200&&/^c\d+$/.test(ct.j.id),ct);
const st2=(await call('GET','/admin/studio',AT)).j,cT=st2.templates.find(t=>t.id===ct.j.id);ok('القالب المخصص فيه التوكنز المدمجة (الشريط من t03 واللون المخصص)',cT&&cT.dark['--pr']==='#aa00ff'&&cT.dark['--ds-sb-bg']===tk('t03').dark['--ds-sb-bg']&&st2.templates.length===T.length+1);
const useC=await prev(blank({base:ct.j.id,mix:{header:'t06'}}));ok('القالب المخصص يتستخدم كأساس وفي الدمج',useC.j.vars.dark['--pr']==='#aa00ff'&&useC.j.vars.dark['--ds-hd-bg']===tk('t06').dark['--ds-hd-bg']);
await call('POST','/admin/studio/draft',AT,{scope:'teacher',config:blank({base:ct.j.id})});ok('حذف قالب مستخدم في مسودة مرفوض (409)',(await call('DELETE','/admin/studio/templates/'+ct.j.id.slice(1),AT)).s===409);
await call('POST','/admin/studio/draft',AT,{scope:'teacher',config:blank({base:'t06'})});ok('بعد الاستغناء عنه: الحذف يشتغل',(await call('DELETE','/admin/studio/templates/'+ct.j.id.slice(1),AT)).s===200&&!(await call('GET','/admin/studio',AT)).j.templates.some(t=>t.id===ct.j.id));
ok('حفظ كقالب لتصميم ضعيف التباين مرفوض (422)',(await call('POST','/admin/studio/templates',AT,{name:'سيئ',config:blank({ov:{dark:{'--tx':'#0b0f18'}}})})).s===422);
// غير مكتمل
const dbh=new DatabaseSync('/tmp/st.db');dbh.exec('PRAGMA busy_timeout=5000');const partial=JSON.stringify({light:{'--bg':'#fff'},dark:{'--bg':'#000'}});const rid=Number(dbh.prepare('insert into ds_templates(name,category,tokens,ts) values(?,?,?,?)').run('ناقص','مخصص',partial,Date.now()).lastInsertRowid);
const inc=await prev(blank({base:'c'+rid}));ok('قالب غير مكتمل: بيتكشف ومش صالح للنشر',inc.j.problems.some(p=>p.includes('توكن ناقص')),inc.j.problems.slice(0,2));
await call('POST','/admin/studio/draft',AT,{scope:'student',config:blank({base:'c'+rid})});ok('نشر تصميم غير مكتمل مرفوض (422)',(await call('POST','/admin/studio/publish',AT,{scope:'student'})).s===422);
// ===== 8) صلاحيات =====
const SA=(()=>({}))();await call('POST','/register',0,{name:'ا ب ج د',phone:'01012340001',nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});for(const s of (await call('GET','/admin/students?status=pending',AT)).j.rows)await call('POST','/admin/students/'+s.id+'/status',AT,{status:'approved'});const ST=(await call('POST','/login',0,{role:'student',phone:'01012340001',pass:'secret12'})).j.token;
const tt=(await call('POST','/admin/teachers',AT,{name:'م',subject:'ك',pct:20})).j,TT=(await call('POST','/login',0,{role:'teacher',slug:tt.slug,pass:tt.pass})).j.token;
let denied=0,total=0;for(const [m,p] of [['GET','/admin/studio'],['POST','/admin/studio/preview'],['POST','/admin/studio/draft'],['POST','/admin/studio/publish'],['POST','/admin/studio/reset'],['GET','/admin/studio/versions'],['POST','/admin/studio/restore'],['POST','/admin/studio/templates'],['DELETE','/admin/studio/templates/1']])for(const t of [ST,TT,null]){total++;if((await call(m,p,t,{scope:'all',config:blank(),name:'x',id:1})).s>=401)denied++}
ok('الطالب/المدرس/الزائر ممنوعين من كل مسارات الاستوديو ('+total+' محاولة)',denied===total,[denied,total]);
// ===== 9) ما بيكسرش حاجة =====
ok('تسجيل الدخول والصلاحيات شغّالين بعد النشر',(await call('GET','/state',ST)).s===200&&(await call('GET','/admin/overview',ST)).s===403&&(await call('GET','/admin/overview',AT)).s===200&&(await call('GET','/courses')).s===200);
// ===== 10) المسودة بتفضل بعد خروج/دخول وإعادة تشغيل =====
await call('POST','/admin/studio/draft',AT,{scope:'all',config:blank({base:'t15',mix:{cards:'t22'},ov:{light:{'--pr':'#aa2200'}}}),note:'مسودة بعد الخروج'});await call('POST','/logout',AT);AT=await login();
const back=(await call('GET','/admin/studio',AT)).j.scopes.all;ok('المسودة محفوظة بعد تسجيل خروج ودخول',back.draft.base==='t15'&&back.draft.mix.cards==='t22'&&back.draft.ov.light['--pr']==='#aa2200');
await call('POST','/admin/studio/draft',AT,{scope:'all',config:blank({base:'t24',mode:'dark'})});await call('POST','/admin/studio/publish',AT,{scope:'all'});const before=(await rs('guest'));
srv.kill();await sleep(600);dbh.close();await start();AT=await login();const after=await rs('guest');ok('التصميم المنشور بعد إعادة تشغيل الخادم زي ما هو',after.css===before.css&&after.v===before.v&&after.css.length>100);
srv.kill();await sleep(300);console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
