// تعبئة قاعدة بحجم منصة كبيرة للاختبار:  DB_FILE=/tmp/big.db node ops/seed.mjs
import {DatabaseSync} from 'node:sqlite';import crypto from 'node:crypto';
const db=new DatabaseSync(process.env.DB_FILE);db.exec('PRAGMA journal_mode=WAL;PRAGMA synchronous=OFF');
const T=+process.env.TEACHERS||500,CPT=+process.env.CPT||14,LPC=6,S=+process.env.STUDENTS||100000,SUBS=+process.env.SUBS||300000;
const GR=['أولى إعدادي','تانية إعدادي','تالتة إعدادي','أولى ثانوي','تانية ثانوي','تالتة ثانوي'];
const sc=(p,s)=>s+':'+crypto.scryptSync(p,s,32).toString('hex'),H=sc('secret12','00112233445566778899aabbccddeeff');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex'),R=n=>Math.floor(Math.random()*n);
const t0=Date.now();db.exec('BEGIN');
const iT=db.prepare("insert into teachers(name,subject,slug,pct,hash,bio,loc_name,loc_addr,lock) values(?,?,?,?,?,?,?,?,1)"),iC=db.prepare("insert into courses(tid,grade,title,price,old_price,subject,descr) values(?,?,?,?,?,?,?)"),iL=db.prepare("insert into lectures(cid,title,pos) values(?,?,?)"),iM=db.prepare("insert into media(lid,sec,type,title,url) values(?,?,?,?,?)"),iQ=db.prepare("insert into questions(lid,kind,text,opts,correct) values(?,?,?,?,?)");
for(let t=1;t<=T;t++){iT.run('مدرس '+t,'مادة '+(t%12),crypto.randomBytes(4).toString('hex')+t,20,H,'نبذة','سنتر '+t,'عنوان '+t)}
let cid=0,lid=0;const OPT=JSON.stringify(['أ','ب','ج','د']);
for(let t=1;t<=T;t++)for(let c=0;c<CPT;c++){cid++;iC.run(t,GR[R(6)],`كورس ${cid}`,[0,50,100,150,200][R(5)],0,'مادة','وصف الكورس');
  for(let l=1;l<=LPC;l++){lid++;iL.run(cid,`محاضرة ${l}`,l);for(let m=0;m<4;m++)iM.run(lid,'explain','v','شرح '+m,'https://youtu.be/dQw4w9WgXcQ');for(let m=0;m<2;m++)iM.run(lid,'extra',m?'p':'v','حل '+m,'https://example.com/x');
    for(const k of['quiz','hw'])for(let q=0;q<5;q++)iQ.run(lid,k,`سؤال ${q}`,OPT,R(4))}}
db.exec('COMMIT');console.log('catalog',{teachers:T,courses:cid,lectures:lid,s:((Date.now()-t0)/1e3).toFixed(1)});
db.exec('BEGIN');const iS=db.prepare("insert into students(name,phone,grade,nid,hash,status,wallet,ts) values(?,?,?,?,?,'approved',0,?)"),iSub=db.prepare("insert or ignore into subs(sid,cid,ts,ref,method,g,a,f,t) values(?,?,?,?,?,100,20,10,70)"),iSe=db.prepare("insert or replace into sessions values(?,?,?,?)");
for(let i=1;i<=S;i++)iS.run('طالب '+i,'01'+String(100000000+i),GR[R(6)],'12345678901234',H,Date.now());
for(let i=0;i<SUBS;i++)iSub.run(1+R(S),1+R(cid),Date.now(),'seed','wallet');
for(let i=1;i<=5000;i++)iSe.run(sha(sha('seed'+i)),'student',i,Date.now()+864e6);
db.exec('COMMIT');
const n=t=>db.prepare(`select count(*) n from ${t}`).get().n;console.log('totals',Object.fromEntries(['students','teachers','courses','lectures','media','questions','subs'].map(t=>[t,n(t)])),{s:((Date.now()-t0)/1e3).toFixed(1)});
db.exec('ANALYZE;PRAGMA wal_checkpoint(TRUNCATE)');
