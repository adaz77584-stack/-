// اختبارات أمان دفاعية على نسختك: node tests/security.test.mjs  (بيشغّل سيرفر مؤقت على 3130)
import {spawn} from 'node:child_process';import {setTimeout as sleep} from 'node:timers/promises';import crypto from 'node:crypto';
const PORT=3130,ROOT=`http://127.0.0.1:${PORT}`,B=ROOT+'/api';let fails=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':JSON.stringify(x));if(!c)fails++};
const srv=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT),DB_FILE:'/tmp/sec.db',ADMIN_PASS:'adminpass99',RATE_LIMIT:'400'},stdio:'ignore'});await sleep(1500);
const call=async(m,p,t,b,h={})=>{let r;try{r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:(b===undefined||m==='GET')?undefined:(typeof b=='string'?b:JSON.stringify(b))})}catch{return{s:0,j:{},h:new Headers()}}let j;try{j=await r.json()}catch{j={}}return{s:r.status,j,h:r.headers}};
// totp helper
const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',dec=s=>{let bits='';for(const c of s)bits+=B32.indexOf(c).toString(2).padStart(5,'0');const o=[];for(let i=0;i+8<=bits.length;i+=8)o.push(parseInt(bits.slice(i,i+8),2));return Buffer.from(o)};
const totp=sec=>{const c=Buffer.alloc(8);c.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const h=crypto.createHmac('sha1',dec(sec)).update(c).digest(),o=h[19]&15;return String(((h.readUInt32BE(o)&0x7fffffff)%1e6)).padStart(6,'0')};
// 1) headers
const r0=await call('GET','/state');for(const h of['content-security-policy','strict-transport-security','x-frame-options','x-content-type-options'])ok('header '+h,!!r0.h.get(h));
// 2) admin login + MFA
const AT=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).j.token;
const su=(await call('POST','/admin/mfa/setup',AT)).j;ok('MFA setup returns secret',/^[A-Z2-7]{32}$/.test(su.secret));
ok('MFA enable rejects wrong code',(await call('POST','/admin/mfa/enable',AT,{code:'000000'})).s===400);
ok('MFA enable accepts correct TOTP',(await call('POST','/admin/mfa/enable',AT,{code:totp(su.secret)})).j.ok===1);
ok('admin login without OTP is refused',(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99'})).s===400);
ok('admin login with wrong OTP is refused',(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99',otp:'123456'})).s===401);
const AT2=(await call('POST','/login',0,{role:'admin',user:'admin',pass:'adminpass99',otp:totp(su.secret)})).j.token;ok('admin login with correct OTP works',!!AT2);
// 3) setup data
const T=(await call('POST','/admin/teachers',AT2,{name:'م',subject:'ع',pct:20})).j;const TT=(await call('POST','/login',0,{role:'teacher',slug:T.slug,pass:T.pass})).j.token;
const C=(await call('POST','/courses',TT,{grade:'تالتة ثانوي',title:'ك',price:100})).j.id;
const reg=async(ph)=>call('POST','/register',0,{name:'ا ب ج د',phone:ph,nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي'});
await reg('01011111111');await reg('01022222222');
// mass assignment: status in register must be ignored
const reg3=await call('POST','/register',0,{name:'ا ب ج د',phone:'01033333333',nid:'12345678901234',pass:'secret12',grade:'تالتة ثانوي',status:'approved',wallet:9999});
ok('mass-assignment (status/wallet) ignored → still pending',(await call('POST','/login',0,{role:'student',phone:'01033333333',pass:'secret12'})).j.error?.includes('قيد المراجعة'));
const st=(await call('GET','/admin/students?status=pending',AT2)).j.rows;for(const s of st)await call('POST','/admin/students/'+s.id+'/status',AT2,{status:'approved'});
const S1=(await call('POST','/login',0,{role:'student',phone:'01011111111',pass:'secret12'})).j.token;
// 4) authorization (role / IDOR)
for(const [m,p] of [['GET','/admin/students'],['GET','/admin/audit'],['POST','/admin/codes'],['POST','/admin/teachers'],['POST','/admin/settings'],['GET','/admin/overview']])ok('student blocked from '+p,(await call(m,p,S1,{amount:5,name:'x',pct:1,fee:0})).s===403);
ok('student cannot create course',(await call('POST','/courses',S1,{grade:'تالتة ثانوي',title:'x',price:1})).s===403);
ok('student cannot edit teacher course',(await call('POST','/courses/'+C+'/edit',S1,{title:'hack'})).s===403);
const T2=(await call('POST','/admin/teachers',AT2,{name:'م2',subject:'ع',pct:20})).j;const TT2=(await call('POST','/login',0,{role:'teacher',slug:T2.slug,pass:T2.pass})).j.token;
ok('teacher B cannot edit teacher A course',(await call('POST','/courses/'+C+'/edit',TT2,{title:'hack'})).s===403);
ok('teacher B cannot delete teacher A course',(await call('DELETE','/courses/'+C,TT2)).s===403);
ok('teacher cannot read admin endpoints',(await call('GET','/admin/students',TT)).s===403);
ok('teacher B sees no earnings stats for A course list',(await call('GET','/courses?mine=0',TT2)).j.rows.every(r=>r.n===undefined));
ok('student A cannot read student B logs',(await call('GET','/me/logs',S1)).j.attempts.length===0);
// 5) token tampering
ok('garbage token rejected',(await call('GET','/me/logs','a'.repeat(64))).s===403);
ok('token of wrong length rejected',(await call('GET','/me/logs','abc')).s===403);
ok('student cannot use token as admin by editing role (no effect)',(await call('GET','/admin/students',S1.slice(0,-1)+'0')).s===403);
// 6) injection
const sqli=["' OR 1=1 --","'; DROP TABLE students; --","%' UNION SELECT hash FROM teachers --"];
for(const x of sqli){const r=await call('GET','/courses?q='+encodeURIComponent(x));ok('SQLi in q safe: '+x.slice(0,18),r.s===200&&r.j.rows.length===0);}
ok('SQLi in login',(await call('POST','/login',0,{role:'student',phone:"' OR '1'='1",pass:"' OR '1'='1"})).s===401);
ok('students table still intact',(await call('GET','/admin/students',AT2)).j.total>=3);
ok('grade filter injection safe',(await call('GET','/courses?grade='+encodeURIComponent("x' OR '1'='1"))).j.total===0);
ok('LIKE wildcard escaping (q=%) does not dump everything',(await call('GET','/courses?q=%25')).j.total===0);
// 7) input abuse
ok('invalid JSON → 400',(await call('POST','/login',0,'{bad')).s===400);
ok('JSON array body → 400',(await call('POST','/login',0,'[1,2]')).s===400);
ok('oversized body rejected',(await call('POST','/login',0,{role:'student',phone:'x'.repeat(700000)})).s!==200);
ok('huge limit param is capped',(await call('GET','/courses?limit=999999')).j.limit<=100);
ok('negative page handled',(await call('GET','/courses?page=-5')).s===200);
const xss='<img src=x onerror=alert(1)>';ok('XSS payload stored as text only (client escapes)',(await call('POST','/post',S1,{text:xss})).s===200&&(await call('GET','/posts')).j.rows[0].text===xss);
ok('javascript: URL blocked',(await call('POST','/courses/'+C+'/lectures',TT,{title:'L'})).s===200&&(await call('POST','/lectures/1/media',TT,{sec:'extra',type:'p',title:'x',url:'javascript:alert(1)'})).s===400);
ok('data: image with script blocked',(await call('POST','/teachers/'+T.id+'/profile',TT,{photo:'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='})).s===400);
// 8) path traversal / static
for(const p of['/../server.js','/..%2fserver.js','/%2e%2e/server.js','/public/../server.js'])ok('traversal '+p+' not served',!(await fetch(ROOT+p).then(r=>r.text()).catch(()=>'')).includes('createServer'));
// 9) account lockout
for(let i=0;i<5;i++)await call('POST','/login',0,{role:'student',phone:'01022222222',pass:'wrong'+i});
ok('student account locks after 5 failures (even with correct password)',(await call('POST','/login',0,{role:'student',phone:'01022222222',pass:'secret12'})).s===429);
// 10) session invalidation after teacher password reset
const rs=(await call('POST','/admin/teachers/'+T.id+'/reset',AT2)).j;ok('old teacher session dead after password reset',(await call('POST','/courses',TT,{grade:'تالتة ثانوي',title:'z',price:1})).s===403);
// 11) audit trail
const au=(await call('GET','/admin/audit',AT2)).j;ok('audit log recorded logins/lockouts/admin actions',au.rows.some(a=>a.ev==='lockout')&&au.rows.some(a=>a.ev==='admin_action')&&au.rows.some(a=>a.ev==='admin_login'),au.rows.map(a=>a.ev));
// 12) honeypot + rate limit ban
ok('honeypot hit drops connection',await fetch(ROOT+'/.env').then(()=>false).catch(()=>true));
let dropped=false;try{await fetch(ROOT+'/healthz')}catch{dropped=true}ok('honeypot IP is banned afterwards',dropped);
srv.kill();await sleep(300);
// rate-limit test on a fresh instance
const srv2=spawn('node',['server.js'],{env:{...process.env,PORT:String(PORT+1),DB_FILE:'/tmp/sec2.db',ADMIN_PASS:'adminpass99',RATE_LIMIT:'50'},stdio:'ignore'});await sleep(1500);
let c429=0,ban=false;for(let i=0;i<400;i++){try{const r=await fetch(`http://127.0.0.1:${PORT+1}/api/state`);if(r.status===429)c429++}catch{ban=true;break}}
ok('flood → 429 then automatic IP ban',c429>0&&ban,{c429,ban});srv2.kill();
console.log(fails?'FAILURES '+fails:'ALL PASS');process.exit(fails?1:0);
