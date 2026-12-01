'use strict';
// نظام التقييم: امتحانات/كويزات/واجبات/ورش/مراجعات/شامل + أسئلة مصورة + مقالي + تصحيح آلي/يدوي + محاولات + ترتيب
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const LABELS={ar:['أ','ب','ج','د','هـ','و','ز','ح'],en:['a','b','c','d','e','f','g','h']};
const KINDS=['quiz','hw','workshop','review','final'],GRACE=30e3,SEC_TTL=10*60e3;
module.exports=function install(X){
  const {db,on,one,run,q,tx,Err,bad,need,str,num,getS,setS,audit,img,owns,student,subscribed,r2,pageOf,E,INT,examVideoUrl}=X;
  const DIR=path.join(path.dirname(E.DB_FILE||path.join(__dirname,'data.db')),'uploads'),VIDEO_DIR=path.join(DIR,'videos','exams');fs.mkdirSync(DIR,{recursive:true});
  X.addCol('courses','kind',"TEXT DEFAULT 'course'");
  db.exec(`CREATE TABLE IF NOT EXISTS exams(id INTEGER PRIMARY KEY AUTOINCREMENT,tid INTEGER NOT NULL REFERENCES teachers(id),cid INTEGER NOT NULL REFERENCES courses(id),lid INTEGER,kind TEXT NOT NULL,title TEXT NOT NULL,descr TEXT,lang TEXT DEFAULT 'ar',total_grade REAL NOT NULL,pass_grade REAL NOT NULL,time_limit INTEGER DEFAULT 0,max_attempts INTEGER DEFAULT 1,max_opens INTEGER DEFAULT 0,grading TEXT DEFAULT 'auto',results_mode TEXT DEFAULT 'auto',released INTEGER DEFAULT 0,show_answers INTEGER DEFAULT 1,public_board INTEGER DEFAULT 0,published INTEGER DEFAULT 0,pos INTEGER DEFAULT 0,deleted INTEGER DEFAULT 0,ts INTEGER);
CREATE INDEX IF NOT EXISTS i_exams_cid ON exams(cid,deleted);
CREATE TABLE IF NOT EXISTS exam_q(id INTEGER PRIMARY KEY AUTOINCREMENT,eid INTEGER NOT NULL REFERENCES exams(id),pos INTEGER DEFAULT 0,type TEXT NOT NULL,text TEXT,img TEXT,points REAL NOT NULL,correct INTEGER,models TEXT,mode TEXT,keywords TEXT,explain TEXT);
CREATE INDEX IF NOT EXISTS i_exam_q ON exam_q(eid,pos);
CREATE TABLE IF NOT EXISTS exam_c(id INTEGER PRIMARY KEY AUTOINCREMENT,qid INTEGER NOT NULL REFERENCES exam_q(id) ON DELETE CASCADE,pos INTEGER NOT NULL,text TEXT,img TEXT);
CREATE INDEX IF NOT EXISTS i_exam_c ON exam_c(qid,pos);
CREATE TABLE IF NOT EXISTS exam_files(key TEXT PRIMARY KEY,tid INTEGER NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,ts INTEGER);
CREATE TABLE IF NOT EXISTS exam_att(id INTEGER PRIMARY KEY AUTOINCREMENT,eid INTEGER NOT NULL REFERENCES exams(id),sid INTEGER NOT NULL REFERENCES students(id),n INTEGER NOT NULL,started_at INTEGER NOT NULL,submitted_at INTEGER,dur_s INTEGER,status TEXT NOT NULL,late INTEGER DEFAULT 0,raw REAL,rawmax REAL,score REAL,pct REAL,passed INTEGER,UNIQUE(eid,sid,n));
CREATE INDEX IF NOT EXISTS i_att_eid ON exam_att(eid,status);
CREATE UNIQUE INDEX IF NOT EXISTS u_att_inprog ON exam_att(eid,sid) WHERE status='in_progress';
CREATE TABLE IF NOT EXISTS exam_ans(aid INTEGER NOT NULL REFERENCES exam_att(id) ON DELETE CASCADE,qid INTEGER NOT NULL,choice INTEGER,text TEXT,auto_pts REAL,auto_note TEXT,man_pts REAL,note TEXT,PRIMARY KEY(aid,qid));
CREATE TABLE IF NOT EXISTS exam_open(eid INTEGER NOT NULL,sid INTEGER NOT NULL,opens INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(eid,sid));
CREATE TABLE IF NOT EXISTS exam_boards(id INTEGER PRIMARY KEY AUTOINCREMENT,eid INTEGER NOT NULL,top INTEGER,ts INTEGER,rows TEXT,archived INTEGER DEFAULT 0);`);
  db.exec(`CREATE TABLE IF NOT EXISTS exam_media(id INTEGER PRIMARY KEY AUTOINCREMENT,eid INTEGER NOT NULL REFERENCES exams(id),sec TEXT NOT NULL,type TEXT NOT NULL,title TEXT NOT NULL,url TEXT NOT NULL,mime TEXT,size INTEGER DEFAULT 0,ts INTEGER);CREATE INDEX IF NOT EXISTS i_exam_media_eid ON exam_media(eid,sec,id);`);
  X.addCol('exam_ans','ver','INTEGER');
  if(!getS('file_secret'))setS('file_secret',crypto.randomBytes(32).toString('hex'));
  const SECRET=()=>getS('file_secret');
  const sign=(key,exp,uid)=>crypto.createHmac('sha256',SECRET()).update(key+'|'+exp+'|'+uid).digest('hex').slice(0,32);
  const furl=(key,uid)=>{if(!key)return'';const e=Date.now()+SEC_TTL;return`/xf/${key}?e=${e}&u=${uid||0}&s=${sign(key,e,uid||0)}`};
  function file(key,qs){if(!/^[a-f0-9]{64}$/.test(key))throw new Err(404,'غير موجود');const e=+qs.get('e'),uid=+qs.get('u')||0,s=qs.get('s')||'';
    const ok=s.length===32&&crypto.timingSafeEqual(Buffer.from(s),Buffer.from(sign(key,e,uid)));if(!ok||!(e>Date.now()))throw new Err(403,'الرابط انتهى أو غير صالح');
    const f=one('select * from exam_files where key=?',key);if(!f)throw new Err(404,'غير موجود');return{buf:fs.readFileSync(path.join(DIR,key)),type:f.mime}}
  const sniff=b=>{if(b.length>12&&b[0]===0xFF&&b[1]===0xD8&&b[2]===0xFF)return'image/jpeg';if(b.length>12&&b.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A])))return'image/png';if(b.length>12&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return'image/webp';return null};
  // ---------- تطبيع النص العربي + مقارنة ----------
  const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[^\p{L}\p{N}.\/%+\-^*=\s]/gu,' ').replace(/\s+/g,' ').trim();
  const toNum=s=>{s=norm(String(s).replace(/٫/g,'.').replace(/,/g,'.')).replace(/\s/g,'');const m=/^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(s);if(m)return +m[2]?+m[1]/+m[2]:null;return/^-?\d+(\.\d+)?$/.test(s)?parseFloat(s):null};
  const ratio=(a,b)=>{a=a.slice(0,400);b=b.slice(0,400);if(a===b)return 1;const n=a.length,m=b.length;if(!n||!m)return 0;let p=Array.from({length:m+1},(_,j)=>j);for(let i=1;i<=n;i++){const c=[i];for(let j=1;j<=m;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c}return 1-p[m]/Math.max(n,m)};
  // تصحيح مقالي آلي مبدئي بالقواعد (مطابقة/رقمي/تشابه/كلمات مفتاحية). مفيش نموذج ذكاء اصطناعي هنا.
  function essayGrade(qq,text){const t=norm(text);if(!t)return{pts:0,note:'لم يُجب'};const models=JSON.parse(qq.models||'[]'),kws=JSON.parse(qq.keywords||'[]');
    if(qq.mode==='keywords'&&kws.length){let f=0;for(const k of kws)if(String(k).split('|').some(x=>norm(x)&&t.includes(norm(x))))f++;return{pts:f===kws.length?qq.points:Math.round(qq.points*f/kws.length*4)/4,note:`كلمات مفتاحية ${f} من ${kws.length}`}}
    if(!models.length)return{pts:null,note:'مفيش إجابة نموذجية: محتاج تصحيح يدوي'};
    const tn=toNum(text);let best=0;for(const m of models){const mn=norm(m);if(t===mn)return{pts:qq.points,note:'مطابقة تامة'};const mv=toNum(m);if(tn!==null&&mv!==null&&Math.abs(tn-mv)<=1e-9*Math.max(1,Math.abs(mv)))return{pts:qq.points,note:'مطابقة رقمية'};best=Math.max(best,ratio(t,mn))}
    if(qq.mode!=='exact'&&best>=.88)return{pts:qq.points,note:`تشابه ${Math.round(best*100)}%`};return{pts:0,note:`أقرب تشابه ${Math.round(best*100)}% (غير كافٍ)`}}
  // ---------- أدوات ----------
  const int=(v,lo,hi,msg)=>{v=Number(v);if(!Number.isInteger(v)||v<lo||v>hi)throw bad(msg);return v};
  const exam=id=>{const e=one('select * from exams where id=? and deleted=0',id);if(!e)throw new Err(404,'الامتحان غير موجود');return e};
  const ownsE=(u,id)=>{const e=exam(id);owns(u,e.cid);return e};
  const guessLang=(subject)=>/english|انجليز|إنجليز/i.test(subject||'')?'en':'ar';
  const hasAtt=eid=>!!one('select 1 from exam_att where eid=? limit 1',eid);
  function examFields(b,old){const kind=b.kind??old?.kind??'quiz';if(!KINDS.includes(kind))throw bad('نوع امتحان غير صحيح');const title=str(b.title??old?.title,150);if(!title)throw bad('اكتب اسم الامتحان');
    const total=num(b.total_grade??old?.total_grade??100),pass=num(b.pass_grade??old?.pass_grade??total/2);if(!(total>0&&total<=10000))throw bad('الدرجة النهائية غير صحيحة');if(!(pass>=0&&pass<=total))throw bad('درجة النجاح لازم تكون بين 0 والدرجة النهائية');
    const lang=b.lang??old?.lang??'ar';if(!LABELS[lang])throw bad('لغة غير صحيحة');const grading=b.grading??old?.grading??'auto',rm=b.results_mode??old?.results_mode??'auto';if(!['auto','manual'].includes(grading)||!['auto','manual'].includes(rm))throw bad('إعداد غير صحيح');
    return{kind,title,descr:str(b.descr??old?.descr,2000),lang,total,pass,time_limit:int(b.time_limit??old?.time_limit??0,0,600,'الوقت بالدقائق من 0 إلى 600'),max_attempts:int(b.max_attempts??old?.max_attempts??1,0,100,'عدد المحاولات من 0 (بلا حد) إلى 100'),max_opens:int(b.max_opens??old?.max_opens??0,0,1000,'عدد مرات الفتح من 0 (بلا حد) إلى 1000'),grading,rm,
      show:(b.show_answers??old?.show_answers??1)?1:0,board:(b.public_board??old?.public_board??0)?1:0}}
  const examRow=e=>({id:e.id,cid:e.cid,kind:e.kind,title:e.title,descr:e.descr,lang:e.lang,total_grade:e.total_grade,pass_grade:e.pass_grade,time_limit:e.time_limit,max_attempts:e.max_attempts,max_opens:e.max_opens,grading:e.grading,results_mode:e.results_mode,released:!!e.released,show_answers:!!e.show_answers,public_board:!!e.public_board,published:!!e.published,pos:e.pos});
  const mediaRows=(eid,u)=>q('select id,sec,type,title,url,mime,size from exam_media where eid=? order by sec,id',eid).map(m=>({...m,url:m.url.startsWith('/api/exam-videos/')?examVideoUrl(m.id,u):m.url}));
  const mediaForStream=(id,u)=>{const m=one('select * from exam_media where id=? and url like ? and mime is not null',+id,'/api/exam-videos/%');if(!m)throw new Err(404,'الفيديو غير موجود');
    const e=exam(m.eid),c=one('select * from courses where id=?',e.cid);if(u?.role==='teacher'||u?.role==='admin')owns(u,e.cid);
    else if(u?.role==='student'){student(u);if(!e.published||!subscribed(u,c))throw new Err(403,'غير مسموح بمشاهدة الفيديو')}
    else if(c.price!==0||!subscribed(null,c))throw new Err(403,'غير مسموح بمشاهدة الفيديو');return m};
  const addUploadedVideo=(u,eid,sec,title,mime,size)=>{const e=ownsE(u,+eid);if(!['explain','solution'].includes(sec))throw bad('قسم الفيديو غير صحيح');
    return Number(run('insert into exam_media(eid,sec,type,title,url,mime,size,ts) values(?,?,?,?,?,?,?,?)',e.id,sec,'v',str(title,150)||'فيديو مرفوع','/api/exam-videos/pending',mime,size,Date.now()).lastInsertRowid)};
  const authorizeExamUpload=(u,eid)=>ownsE(u,+eid);
  const updateUploadedVideo=(id)=>run('update exam_media set url=? where id=?',`/api/exam-videos/${id}`,id);
  const removeVideoRecord=id=>{const m=one('select * from exam_media where id=?',id);if(!m)return;run('delete from exam_media where id=?',id);
    const hit=/^\/api\/exam-videos\/(\d+)$/.exec(m.url||'');if(hit){const file=path.join(VIDEO_DIR,`${hit[1]}.${m.mime==='video/webm'?'webm':'mp4'}`);if(fs.existsSync(file))fs.unlinkSync(file)}};
  function insertExam(tid,cid,f,lid,pub){return Number(run('insert into exams(tid,cid,lid,kind,title,descr,lang,total_grade,pass_grade,time_limit,max_attempts,max_opens,grading,results_mode,show_answers,public_board,published,pos,ts) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',tid,cid,lid||null,f.kind,f.title,f.descr,f.lang,f.total,f.pass,f.time_limit,f.max_attempts,f.max_opens,f.grading,f.rm,f.show,f.board,pub?1:0,one('select coalesce(max(pos),0)+1 n from exams where cid=?',cid).n,Date.now()).lastInsertRowid)}
  const lidOk=(cid,lid)=>{if(lid&&!one('select 1 from lectures where id=? and cid=?',+lid,cid))throw bad('المحاضرة مش تبع الكورس');return lid?+lid:null};
  // ---------- إنشاء/تعديل ----------
  on('POST','/api/exams',(b,u)=>{const c=owns(u,+b.cid);if(c.kind==='exam'&&one('select 1 from exams where cid=? and deleted=0',c.id))throw bad('منتج الامتحان فيه امتحان بالفعل');
    const t=one('select subject from teachers where id=?',c.tid),f=examFields({lang:guessLang(c.subject||t?.subject),...b});return{id:insertExam(c.tid,c.id,f,lidOk(c.id,b.lid),0)}});
  on('POST','/api/exams/standalone',(b,u)=>{need(u?.role==='teacher'||u?.role==='admin','للمدرس فقط');const tid=u.role==='admin'?+b.tid:u.uid;if(!one('select 1 from teachers where id=?',tid))throw bad('مدرس غير موجود');
    const title=str(b.title,150);if(!title)throw bad('اكتب اسم الامتحان');const price=num(b.price??0);if(!(price>=0))throw bad('السعر غير صحيح');const subj=str(b.subject,80),f=examFields({kind:'final',lang:guessLang(subj),...b});
    return tx(()=>{const cid=Number(run("insert into courses(tid,grade,title,price,kind,subject,descr) values(?,?,?,?,'exam',?,?)",tid,str(b.grade,60),title,price,subj,str(b.descr,2000)).lastInsertRowid);
      if(b.cover){run('update courses set cover=?,cv=coalesce(cv,0)+1 where id=?',img(b.cover),cid)}return{cid,id:insertExam(tid,cid,{...f,title},null,0)}})});
  on('POST','/api/exams/:id/edit',(b,u,c,id)=>{const e=ownsE(u,+id),f=examFields(b,e);if(hasAtt(e.id)&&(f.grading!==e.grading||f.total!==e.total_grade))throw new Err(409,'فيه محاولات متسجلة: مش ممكن تغيّر الدرجة النهائية أو نظام التصحيح');
    run('update exams set kind=?,title=?,descr=?,lang=?,total_grade=?,pass_grade=?,time_limit=?,max_attempts=?,max_opens=?,grading=?,results_mode=?,show_answers=?,public_board=?,lid=? where id=?',f.kind,f.title,f.descr,f.lang,f.total,f.pass,f.time_limit,f.max_attempts,f.max_opens,f.grading,f.rm,f.show,f.board,b.lid===undefined?e.lid:lidOk(e.cid,b.lid),e.id);return{ok:1}});
  on('POST','/api/exams/:id/publish',(b,u,c,id)=>{const e=ownsE(u,+id);if(b.published){const n=one('select count(*) n from exam_q where eid=?',e.id).n;if(!n)throw bad('ضيف سؤال واحد على الأقل قبل النشر');
      for(const qq of q("select id from exam_q where eid=? and type='mcq' and correct is null",e.id))throw bad('فيه سؤال اختياري من غير إجابة صحيحة')}
    run('update exams set published=? where id=?',b.published?1:0,e.id);return{ok:1}});
  on('POST','/api/exams/:id/release',(b,u,c,id)=>{const e=ownsE(u,+id);run('update exams set released=? where id=?',b.released?1:0,e.id);return{ok:1}});
  // حذف منطقي فقط (النتائج والمحاولات بتفضل محفوظة)
  on('DELETE','/api/exams/:id',(b,u,c,id)=>{const e=ownsE(u,+id);run('update exams set deleted=1,published=0 where id=?',e.id);audit('exam_deleted','t'+e.tid,'#'+e.id,c.ip);return{ok:1}});
  // ---------- رفع الصور (الأصل بدون أي تعديل) ----------
  on('POST','/api/exams/:id/upload',(b,u,ctx,id)=>{const e=ownsE(u,+id),buf=ctx.buf;if(!buf||!buf.length)throw bad('مفيش ملف');if(buf.length>8*1024*1024)throw bad('الحجم الأقصى 8MB');const mime=sniff(buf);if(!mime)throw bad('الملف لازم يكون صورة JPG أو PNG أو WebP');
    const key=crypto.createHash('sha256').update(buf).digest('hex'),p=path.join(DIR,key);if(!fs.existsSync(p)){const tmp=p+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,buf);fs.renameSync(tmp,p)}
    run('insert or ignore into exam_files(key,tid,mime,size,ts) values(?,?,?,?,?)',key,e.tid,mime,buf.length,Date.now());return{key,mime,size:buf.length,url:furl(key,u.uid)}});
  on('POST','/api/exams/:id/media',(b,u,c,id)=>{const e=ownsE(u,+id),sec=str(b.sec,10),title=str(b.title,150)||'فيديو',raw=str(b.url,1000);if(!['explain','solution'].includes(sec))throw bad('قسم الفيديو غير صحيح');
    let vu;try{vu=new URL(raw)}catch{throw bad('رابط الفيديو غير صحيح')}if(vu.protocol!=='https:')throw bad('رابط الفيديو لازم يكون HTTPS عشان يشتغل بأمان');
    const vp=INT.videoProvider(raw);if(!vp)throw bad('رابط الفيديو لازم يكون من مزوّد مدعوم (YouTube / Vimeo / Bunny / Cloudflare أو رابط mp4/m3u8 مباشر)');if(!INT.isOn(vp))throw bad('مزوّد الفيديو مش مفعّل من إدارة المنصة');
    run('insert into exam_media(eid,sec,type,title,url,ts) values(?,?,?,?,?,?)',e.id,sec,'v',title,raw,Date.now());return{ok:1}});
  on('DELETE','/api/exam-media/:id',(b,u,c,id)=>{const m=one('select * from exam_media where id=?',+id);need(m,'غير موجود');ownsE(u,m.eid);removeVideoRecord(m.id);return{ok:1}});
  // ---------- الأسئلة ----------
  const keyOk=(key,tid)=>{key=str(key,64);if(!key)return'';if(!one('select 1 from exam_files where key=? and tid=?',key,tid))throw bad('صورة غير موجودة، ارفعها الأول');return key};
  const list=(v,max,len)=>(Array.isArray(v)?v:String(v||'').split('\n')).map(x=>String(x).trim().slice(0,len)).filter(Boolean).slice(0,max);
  function qFields(e,b,old){const type=b.type??old?.type;if(!['mcq','essay'].includes(type))throw bad('نوع السؤال: اختياري أو مقالي');const text=str(b.text??old?.text,3000),im=b.img!==undefined?keyOk(b.img,e.tid):(old?.img||'');if(!text&&!im)throw bad('اكتب نص السؤال أو ارفع صورته');
    const points=num(b.points??old?.points??(type==='mcq'?1:2));if(!(points>0&&points<=100))throw bad('درجة السؤال لازم تكون أكبر من 0 وأقل من 100');
    const o={type,text,img:im,points,explain:str(b.explain??old?.explain,1500),correct:null,models:'[]',mode:null,keywords:'[]'};
    if(type==='mcq'){const ch=Array.isArray(b.choices)?b.choices:null;if(!ch)throw bad('ضيف الاختيارات');if(ch.length<2||ch.length>8)throw bad('الاختيارات من 2 إلى 8');o.choices=ch.map(c=>({text:str(c?.text,500),img:keyOk(c?.img,e.tid)}));if(o.choices.some(c=>!c.text&&!c.img))throw bad('كل اختيار لازم يكون له نص أو صورة');
      const cr=Number(b.correct);if(!Number.isInteger(cr)||cr<0||cr>=ch.length)throw bad('حدد الإجابة الصحيحة');o.correct=cr}
    else{o.mode=['fuzzy','exact','keywords'].includes(b.mode)?b.mode:(old?.mode||'fuzzy');o.models=JSON.stringify(list(b.models??JSON.parse(old?.models||'[]'),20,500));o.keywords=JSON.stringify(list(b.keywords??JSON.parse(old?.keywords||'[]'),20,200));
      if(o.mode==='keywords'&&JSON.parse(o.keywords).length===0)throw bad('اكتب الكلمات المفتاحية')}
    return o}
  const writeChoices=(qid,chs)=>{run('delete from exam_c where qid=?',qid);chs.forEach((c,i)=>run('insert into exam_c(qid,pos,text,img) values(?,?,?,?)',qid,i,c.text,c.img))};
  on('POST','/api/exams/:id/questions',(b,u,c,id)=>{const e=ownsE(u,+id);if(hasAtt(e.id))throw new Err(409,'فيه محاولات متسجلة، مش ممكن تضيف أسئلة');const o=qFields(e,b);
    return tx(()=>{const qid=Number(run('insert into exam_q(eid,pos,type,text,img,points,correct,models,mode,keywords,explain) values(?,?,?,?,?,?,?,?,?,?,?)',e.id,one('select coalesce(max(pos),0)+1 n from exam_q where eid=?',e.id).n,o.type,o.text,o.img,o.points,o.correct,o.models,o.mode,o.keywords,o.explain).lastInsertRowid);if(o.choices)writeChoices(qid,o.choices);return{id:qid}})});
  on('POST','/api/exam-questions/:id/edit',(b,u,c,id)=>{const qq=one('select * from exam_q where id=?',+id);need(qq,'غير موجود');const e=ownsE(u,qq.eid);if(hasAtt(e.id))throw new Err(409,'فيه محاولات متسجلة، مش ممكن تعدّل الأسئلة');
    const o=qFields(e,{...b,type:qq.type},qq);tx(()=>{run('update exam_q set text=?,img=?,points=?,correct=?,models=?,mode=?,keywords=?,explain=? where id=?',o.text,o.img,o.points,o.correct,o.models,o.mode,o.keywords,o.explain,qq.id);if(o.choices)writeChoices(qq.id,o.choices)});return{ok:1}});
  on('DELETE','/api/exam-questions/:id',(b,u,c,id)=>{const qq=one('select * from exam_q where id=?',+id);need(qq,'غير موجود');const e=ownsE(u,qq.eid);if(hasAtt(e.id))throw new Err(409,'فيه محاولات متسجلة، مش ممكن تحذف أسئلة');tx(()=>{run('delete from exam_c where qid=?',qq.id);run('delete from exam_q where id=?',qq.id)});return{ok:1}});
  on('POST','/api/exams/:id/reorder',(b,u,c,id)=>{const e=ownsE(u,+id);const ids=Array.isArray(b.ids)?b.ids.map(Number):[],have=q('select id from exam_q where eid=?',e.id).map(r=>r.id);if(ids.length!==have.length||new Set(ids).size!==ids.length||!ids.every(x=>have.includes(x)))throw bad('ترتيب غير صحيح');tx(()=>ids.forEach((x,i)=>run('update exam_q set pos=? where id=?',i+1,x)));return{ok:1}});
  const qView=(e,qq,uid,full)=>{const chs=q('select pos,text,img from exam_c where qid=? order by pos',qq.id).map(c=>({text:c.text,img:furl(c.img,uid),img_key:full?c.img:undefined}));
    return{id:qq.id,pos:qq.pos,type:qq.type,text:qq.text,img:furl(qq.img,uid),img_key:full?qq.img:undefined,points:qq.points,choices:chs,labels:LABELS[e.lang].slice(0,chs.length),...(full?{correct:qq.correct,models:JSON.parse(qq.models||'[]'),mode:qq.mode,keywords:JSON.parse(qq.keywords||'[]'),explain:qq.explain}:{})}};
  on('GET','/api/exams/:id/full',(b,u,c,id)=>{const e=ownsE(u,+id);return{exam:examRow(e),locked:hasAtt(e.id),videos:mediaRows(e.id,u),questions:q('select * from exam_q where eid=? order by pos,id',e.id).map(x=>qView(e,x,u.uid,true))}});
  // ---------- المحاولات (الطالب) ----------
  const canTake=(u,e)=>{const s=student(u),c=one('select * from courses where id=?',e.cid);if(!e.published||!c)throw new Err(404,'الامتحان غير متاح');if(!subscribed(u,c))throw new Err(403,'لازم تشترك في الكورس الأول');return s};
  const myStats=(sid,eid)=>{const a=q("select n,status,score,pct,passed,submitted_at,dur_s from exam_att where eid=? and sid=? order by n",eid,sid),o=one('select opens from exam_open where eid=? and sid=?',eid,sid);return{attempts:a.length,opens:o?.opens||0,last:a[a.length-1]||null}};
  const deadline=(e,a)=>e.time_limit>0?a.started_at+e.time_limit*60000:null;
  function finalize(e,a,late){const now=Date.now(),dl=deadline(e,a),sub=dl?Math.min(now,dl):now,dur=Math.max(0,Math.round((sub-a.started_at)/1000));
    for(const qq of q('select * from exam_q where eid=?',e.id)){const ans=one('select * from exam_ans where aid=? and qid=?',a.id,qq.id)||{};let pts=null,note=null;
      if(qq.type==='mcq'){pts=ans.choice!=null&&ans.choice===qq.correct?qq.points:0;note=ans.choice==null?'لم يُجب':null}else{const g=essayGrade(qq,ans.text);pts=g.pts;note=g.note}
      run('insert into exam_ans(aid,qid,auto_pts,auto_note) values(?,?,?,?) on conflict(aid,qid) do update set auto_pts=excluded.auto_pts,auto_note=excluded.auto_note',a.id,qq.id,pts,note)}
    run("update exam_att set status='submitted',submitted_at=?,dur_s=?,late=? where id=? and status='in_progress'",sub,dur,late?1:0,a.id);recompute(e,a.id)}
  // الدرجة النهائية = (مجموع النقاط / مجموع نقاط الأسئلة) × الدرجة النهائية اللي حددها المدرس
  function recompute(e,aid){const rows=q('select x.points,x.type,n.auto_pts,n.man_pts from exam_q x left join exam_ans n on n.qid=x.id and n.aid=? where x.eid=?',aid,e.id);let raw=0,max=0,pending=0;
    for(const r of rows){max+=r.points;const useAuto=r.type==='mcq'||e.grading==='auto';const v=r.man_pts!=null?r.man_pts:(useAuto?r.auto_pts:null);if(v==null&&r.type==='essay')pending++;else raw+=v||0}
    const score=max?r2(raw/max*e.total_grade):0,pct=max?r2(raw/max*100):0;run('update exam_att set raw=?,rawmax=?,score=?,pct=?,passed=?,status=? where id=?',r2(raw),r2(max),score,pct,score>=e.pass_grade?1:0,pending?'needs_review':'graded',aid)}
  const attPayload=(e,a,uid)=>({attempt:{id:a.id,n:a.n,started_at:a.started_at,deadline:deadline(e,a)},exam:{id:e.id,title:e.title,kind:e.kind,lang:e.lang,time_limit:e.time_limit,total_grade:e.total_grade,pass_grade:e.pass_grade},
    questions:q('select * from exam_q where eid=? order by pos,id',e.id).map(x=>qView(e,x,uid,false)),saved:Object.fromEntries(q('select qid,choice,text from exam_ans where aid=?',a.id).map(r=>[r.qid,{choice:r.choice,text:r.text}])),server_now:Date.now()});
  on('GET','/api/exams/:id',(b,u,c,id)=>{const e=exam(+id);if(u?.role==='student'){const cc=one('select * from courses where id=?',e.cid);if(!e.published)throw new Err(404,'الامتحان غير متاح');return{...examRow(e),subscribed:subscribed(u,cc),mine:myStats(u.uid,e.id)}}owns(u,e.cid);return{...examRow(e),questions:one('select count(*) n from exam_q where eid=?',e.id).n,attempts:one('select count(*) n from exam_att where eid=?',e.id).n}});
  on('POST','/api/exams/:id/start',(b,u,c,id)=>{const e=exam(+id),s=canTake(u,e);const r=tx(()=>{let a=one("select * from exam_att where eid=? and sid=? and status='in_progress'",e.id,s.id);const opens=one('select opens from exam_open where eid=? and sid=?',e.id,s.id)?.opens||0,now=Date.now();
      if(a){const dl=deadline(e,a);if(dl&&now>dl+GRACE){finalize(e,a,true);a=null}else if(e.max_opens&&opens>=e.max_opens){finalize(e,a,false);return{deny:'استنفدت عدد مرات فتح الامتحان، واتسلّمت إجاباتك المحفوظة'}}}
      if(!a){const n=one('select count(*) n from exam_att where eid=? and sid=?',e.id,s.id).n;if(e.max_attempts&&n>=e.max_attempts)return{deny:'خلصت محاولاتك في الامتحان ده'};if(e.max_opens&&opens>=e.max_opens)return{deny:'استنفدت عدد مرات فتح الامتحان'};
        a=one('select * from exam_att where id=?',Number(run("insert into exam_att(eid,sid,n,started_at,status) values(?,?,?,?,'in_progress')",e.id,s.id,n+1,now).lastInsertRowid))}
      run('insert into exam_open(eid,sid,opens) values(?,?,1) on conflict(eid,sid) do update set opens=opens+1',e.id,s.id);return attPayload(e,a,s.id)});if(r.deny)throw new Err(403,r.deny);return r});
  const myAtt=(u,aid)=>{const s=student(u),a=one('select * from exam_att where id=?',aid);if(!a||a.sid!==s.id)throw new Err(404,'غير موجود');return{s,a,e:one('select * from exams where id=?',a.eid)}};
  function saveAns(e,a,answers){if(!answers||typeof answers!=='object')return;const qs=new Map(q('select id,type from exam_q where eid=?',e.id).map(r=>[r.id,r.type])),nc=new Map(q('select x.id,count(c.id) n from exam_q x left join exam_c c on c.qid=x.id where x.eid=? group by x.id',e.id).map(r=>[r.id,r.n]));
    for(const [k,v] of Object.entries(answers)){const qid=+k,t=qs.get(qid);if(!t)continue;const ver=Number.isInteger(v?.ver)&&v.ver>=0?v.ver:null;if(t==='mcq'){const ch=v?.choice;if(ch===null||ch===undefined)run('insert into exam_ans(aid,qid,choice,ver) values(?,?,NULL,?) on conflict(aid,qid) do update set choice=NULL,ver=excluded.ver where excluded.ver is null or exam_ans.ver is null or excluded.ver>exam_ans.ver',a.id,qid,ver);else{if(!Number.isInteger(ch)||ch<0||ch>=nc.get(qid))throw bad('اختيار غير صحيح');run('insert into exam_ans(aid,qid,choice,ver) values(?,?,?,?) on conflict(aid,qid) do update set choice=excluded.choice,ver=excluded.ver where excluded.ver is null or exam_ans.ver is null or excluded.ver>exam_ans.ver',a.id,qid,ch,ver)}}
      else run('insert into exam_ans(aid,qid,text,ver) values(?,?,?,?) on conflict(aid,qid) do update set text=excluded.text,ver=excluded.ver where excluded.ver is null or exam_ans.ver is null or excluded.ver>exam_ans.ver',a.id,qid,String(v?.text??'').slice(0,5000),ver)}}
  on('POST','/api/attempts/:id/save',(b,u,c,id)=>{const {a,e}=myAtt(u,+id);if(a.status!=='in_progress')throw bad('المحاولة اتسلّمت');const dl=deadline(e,a);if(dl&&Date.now()>dl+GRACE)throw new Err(409,'الوقت خلص');tx(()=>saveAns(e,a,b.answers));return{ok:1,server_now:Date.now()}});
  on('POST','/api/attempts/:id/submit',(b,u,c,id)=>{const {a,e}=myAtt(u,+id);if(a.status!=='in_progress')return{ok:1,already:true};const dl=deadline(e,a),late=!!(dl&&Date.now()>dl+GRACE);
    tx(()=>{if(!late)saveAns(e,a,b.answers);finalize(e,a,late)});return{ok:1,late}});
  const visible=(e,a)=>a.status==='graded'&&(e.results_mode==='auto'||!!e.released);
  function attView(e,a,full,uid){const base={id:a.id,n:a.n,status:a.status,started_at:a.started_at,submitted_at:a.submitted_at,dur_s:a.dur_s,late:!!a.late};
    if(!full&&!visible(e,a))return{...base,hidden:true,message:a.status==='in_progress'?'لسه شغال':a.status==='needs_review'?'في انتظار تصحيح المدرس':e.results_mode==='manual'?'في انتظار إعلان النتيجة':'جاري التصحيح'};
    const show=full||e.show_answers;return{...base,score:a.score,total_grade:e.total_grade,pass_grade:e.pass_grade,pct:a.pct,passed:!!a.passed,raw:a.raw,rawmax:a.rawmax,
      answers:q('select * from exam_q where eid=? order by pos,id',e.id).map(qq=>{const n=one('select * from exam_ans where aid=? and qid=?',a.id,qq.id)||{},pts=n.man_pts!=null?n.man_pts:((qq.type==='mcq'||e.grading==='auto')?n.auto_pts:null);
        return{...qView(e,qq,uid,full),your_choice:n.choice??null,your_text:n.text??null,points_earned:pts,auto_note:full?n.auto_note:undefined,teacher_note:n.note||'',...(show?{correct:qq.correct,model_answers:full||e.show_answers?JSON.parse(qq.models||'[]'):undefined,explain:qq.explain}:{correct:undefined,choices:qView(e,qq,uid,false).choices})}})}}
  on('GET','/api/attempts/:id',(b,u,c,id)=>{if(u?.role==='student'){const {a,e}=myAtt(u,+id);return attView(e,a,false,u.uid)}const a=one('select * from exam_att where id=?',+id);need(a,'غير موجود');const e=one('select * from exams where id=?',a.eid);owns(u,e.cid);
    return{...attView(e,a,true,u.uid),student:one('select id,name,phone from students where id=?',a.sid)}});
  on('GET','/api/exams/:id/my',(b,u,c,id)=>{const e=exam(+id),s=student(u);return{mine:myStats(s.id,e.id),attempts:q('select * from exam_att where eid=? and sid=? order by n',e.id,s.id).map(a=>attView(e,a,false,s.id))}});
  // ---------- التصحيح اليدوي ----------
  on('GET','/api/teacher/grading',(b,u)=>{need(u?.role==='teacher'||u?.role==='admin','للمدرس فقط');const w=u.role==='admin'?'':'and e.tid=?',p=u.role==='admin'?[]:[u.uid];
    return{rows:q(`select e.id eid,e.title,e.kind,e.grading,e.cid,c.title ctitle,c.grade,(select count(*) from exam_att a where a.eid=e.id and a.status='needs_review') pending,(select count(*) from exam_att a where a.eid=e.id and a.status<>'in_progress') total from exams e join courses c on c.id=e.cid where e.deleted=0 ${w} order by pending desc,e.id desc limit 300`,...p)}});
  on('GET','/api/exams/:id/attempts',(b,u,ctx,id)=>{const e=ownsE(u,+id),st=ctx.qs.get('status')||'all',{lim,off,pg}=pageOf(ctx.qs),w=st==='all'?"a.status<>'in_progress'":'a.status=?',p=st==='all'?[]:[st];
    return{page:pg,limit:lim,total:one(`select count(*) n from exam_att a where a.eid=? and ${w}`,e.id,...p).n,rows:q(`select a.id,a.n,a.status,a.score,a.pct,a.passed,a.dur_s,a.submitted_at,a.late,s.id sid,s.name,(select opens from exam_open o where o.eid=a.eid and o.sid=a.sid) opens from exam_att a join students s on s.id=a.sid where a.eid=? and ${w} order by a.submitted_at desc limit ? offset ?`,e.id,...p,lim,off)}});
  on('POST','/api/attempts/:id/grade',(b,u,c,id)=>{const a=one('select * from exam_att where id=?',+id);need(a,'غير موجود');const e=one('select * from exams where id=?',a.eid);owns(u,e.cid);if(a.status==='in_progress')throw bad('الطالب لسه بيحل');const grades=Array.isArray(b.grades)?b.grades:[];if(!grades.length)throw bad('مفيش درجات');
    const qs=new Map(q('select id,points,type from exam_q where eid=?',e.id).map(r=>[r.id,r]));tx(()=>{for(const g of grades){const qq=qs.get(+g.qid);if(!qq)throw bad('سؤال غير موجود');if(qq.type!=='essay')throw bad('التصحيح اليدوي للأسئلة المقالية فقط');const p=Number(g.points);if(!(p>=0&&p<=qq.points))throw bad(`الدرجة لازم تكون بين 0 و ${qq.points}`);
        run('insert into exam_ans(aid,qid,man_pts,note) values(?,?,?,?) on conflict(aid,qid) do update set man_pts=excluded.man_pts,note=excluded.note',a.id,qq.id,r2(p),str(g.note,1000))}recompute(e,a.id)});audit('exam_graded','t'+e.tid,'att'+a.id,c.ip);return{ok:1,attempt:attView(e,one('select * from exam_att where id=?',a.id),true,u.uid)}});
  // ---------- الترتيب ----------
  // الترتيب: أعلى درجة ← أقل وقت مستغرق ← أقل عدد مرات فتح ← أبكر تسليم ← أقل رقم طالب (معيار ثابت أخير)
  function board(eid,top,review){const rows=q(`with best as (select a.*,row_number() over (partition by a.sid order by a.score desc,a.dur_s asc,a.submitted_at asc) rn from exam_att a where a.eid=? and a.status='graded')
    select b.id aid,b.sid,s.name,b.score,b.pct,b.passed,b.dur_s,b.submitted_at,b.n,coalesce(o.opens,0) opens,(select count(*) from exam_att z where z.eid=b.eid and z.sid=b.sid and z.status<>'in_progress') attempts from best b join students s on s.id=b.sid left join exam_open o on o.eid=b.eid and o.sid=b.sid where b.rn=1 order by b.score desc,b.dur_s asc,opens asc,b.submitted_at asc,b.sid asc limit ?`,eid,top);
    return rows.map((r,i)=>({rank:i+1,...r}))}
  on('GET','/api/exams/:id/board',(b,u,ctx,id)=>{const e=exam(+id),top=Math.min(Math.max(+ctx.qs.get('top')||10,1),1000);
    if(u?.role==='student'){const s=student(u);canTake(u,e);const all=board(e.id,100000),me=all.find(r=>r.sid===s.id)||null;return{top,total:all.length,me:me&&{rank:me.rank,score:me.score,pct:me.pct,dur_s:me.dur_s},rows:e.public_board?all.slice(0,top).map(r=>({rank:r.rank,name:r.name,score:r.score,pct:r.pct,dur_s:r.dur_s})):[],public:!!e.public_board}}
    owns(u,e.cid);const rows=board(e.id,top);return{top,total_graded:one("select count(distinct sid) n from exam_att where eid=? and status='graded'",e.id).n,needs_review:one("select count(*) n from exam_att where eid=? and status='needs_review'",e.id).n,total_grade:e.total_grade,rows,criteria:'أعلى درجة ← أقل وقت ← أقل عدد مرات فتح ← أبكر تسليم ← أقل رقم طالب'}});
  on('POST','/api/exams/:id/board/save',(b,u,c,id)=>{const e=ownsE(u,+id),top=int(b.top??10,1,1000,'عدد الأوائل من 1 إلى 1000'),rows=board(e.id,top);const bid=Number(run('insert into exam_boards(eid,top,ts,rows) values(?,?,?,?)',e.id,top,Date.now(),JSON.stringify(rows)).lastInsertRowid);audit('board_saved','t'+e.tid,'exam'+e.id,c.ip);return{id:bid,rows}});
  // ---------- تقرير الامتحان ----------
  on('GET','/api/exams/:id/report',(b,u,c,id)=>{const e=ownsE(u,+id),g=one("select count(*) n,count(distinct sid) students,coalesce(avg(score),0) avg,coalesce(max(score),0) max,coalesce(min(score),0) min,coalesce(sum(passed),0) passed,coalesce(avg(dur_s),0) dur from exam_att where eid=? and status='graded'",e.id);
    const qs=q(`select x.id,x.pos,x.type,x.text,x.points,count(n.aid) answered,coalesce(avg(case when coalesce(n.man_pts,n.auto_pts)>=x.points then 1.0 else 0.0 end),0) correct_rate from exam_q x left join exam_ans n on n.qid=x.id and n.aid in (select id from exam_att where eid=x.eid and status='graded') where x.eid=? group by x.id order by x.pos,x.id`,e.id);
    return{exam:examRow(e),attempts:g.n,students:g.students,avg_score:r2(g.avg),max_score:g.max,min_score:g.min,pass_rate:g.n?r2(g.passed*100/g.n):0,avg_duration_s:Math.round(g.dur),by_status:q('select status,count(*) n from exam_att where eid=? group by status',e.id),questions:qs.map(x=>({...x,correct_rate:r2(x.correct_rate*100)}))}});
  // ---------- قوائم ----------
  on('GET','/api/teacher/exams',(b,u)=>{need(u?.role==='teacher','للمدرس فقط');return{rows:q(`select e.*,c.title ctitle,c.kind ckind,(select count(*) from exam_q where eid=e.id) nq,(select count(*) from exam_att a where a.eid=e.id and a.status<>'in_progress') na,(select count(*) from exam_att a where a.eid=e.id and a.status='needs_review') pending from exams e join courses c on c.id=e.cid where e.tid=? and e.deleted=0 order by e.id desc limit 300`,u.uid).map(r=>({...examRow(r),ctitle:r.ctitle,ckind:r.ckind,nq:r.nq,na:r.na,pending:r.pending}))}});
  function examsOf(u,c){const teacher=u?.role==='admin'||(u?.role==='teacher'&&c.tid===u.uid),canView=teacher||subscribed(u,c);const rows=q(`select * from exams where cid=? and deleted=0 ${teacher?'':'and published=1'} order by pos,id`,c.id);
    return rows.map(e=>({...examRow(e),nq:one('select count(*) n from exam_q where eid=?',e.id).n,...(canView?{videos:mediaRows(e.id,u)}:{}),...(u?.role==='student'?{mine:myStats(u.uid,e.id)}:{})}))}
  function cloneLectureExams(fromLid,toLid,cid,tid){
    for(const e of q('select * from exams where lid=? and deleted=0 order by pos,id',fromLid)){
      const pos=one('select coalesce(max(pos),0)+1 n from exams where cid=?',cid).n;
      const eid=Number(run('insert into exams(tid,cid,lid,kind,title,descr,lang,total_grade,pass_grade,time_limit,max_attempts,max_opens,grading,results_mode,released,show_answers,public_board,published,pos,deleted,ts) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        tid,cid,toLid,e.kind,e.title,e.descr,e.lang,e.total_grade,e.pass_grade,e.time_limit,e.max_attempts,e.max_opens,e.grading,e.results_mode,e.released,e.show_answers,e.public_board,e.published,pos,0,Date.now()).lastInsertRowid);
      for(const x of q('select * from exam_q where eid=? order by pos,id',e.id)){
        const qid=Number(run('insert into exam_q(eid,pos,type,text,img,points,correct,models,mode,keywords,explain) values(?,?,?,?,?,?,?,?,?,?,?)',eid,x.pos,x.type,x.text,x.img,x.points,x.correct,x.models,x.mode,x.keywords,x.explain).lastInsertRowid);
        for(const choice of q('select pos,text,img from exam_c where qid=? order by pos',x.id))run('insert into exam_c(qid,pos,text,img) values(?,?,?,?)',qid,choice.pos,choice.text,choice.img);
      }
    }
  }
  return{examsOf,file,norm,essayGrade,toNum,ratio,cloneLectureExams,addUploadedVideo,authorizeExamUpload,updateUploadedVideo,removeVideoRecord,mediaForStream};
};
