// نسخة احتياطية متسقة + اختبار استعادة فعلي:  node ops/backup.js [مجلد_النسخ]
const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs'),path=require('node:path');
const src=process.env.DB_FILE||path.join(__dirname,'..','data.db'),dir=process.argv[2]||path.join(__dirname,'..','backups');
fs.mkdirSync(dir,{recursive:true});const out=path.join(dir,'backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.db');
const db=new DatabaseSync(src);db.exec(`VACUUM INTO '${out.replace(/'/g,"''")}'`);db.close();
// اختبار الاستعادة: افتح النسخة وافحص سلامتها وقارن الأعداد
const a=new DatabaseSync(src,{readOnly:true}),b=new DatabaseSync(out,{readOnly:true});
const chk=b.prepare('pragma integrity_check').get().integrity_check;let same=true;const rows={};
for(const t of ['students','teachers','courses','lectures','questions','attempts','subs']){const x=a.prepare(`select count(*) n from ${t}`).get().n,y=b.prepare(`select count(*) n from ${t}`).get().n;rows[t]=y;if(x!==y)same=false}
// صور الأسئلة (ملفات على القرص باسمها = SHA-256 يعني ما بتتغيرش): نسخ تزايدي + تأكيد إن كل صورة مسجلة في القاعدة موجودة في النسخة
const upSrc=path.join(path.dirname(src),'uploads'),upDst=path.join(dir,'uploads');let upCopied=0,upMissing=[];
try{const keys=b.prepare('select key from exam_files').all().map(r=>r.key);fs.mkdirSync(upDst,{recursive:true});
  for(const k of keys){const d=path.join(upDst,k),f=path.join(upSrc,k);if(!fs.existsSync(d)){if(fs.existsSync(f)){fs.copyFileSync(f,d);upCopied++}else upMissing.push(k.slice(0,12))}}
  rows.exam_files=keys.length;for(const t of ['exams','exam_q','exam_att']){rows[t]=b.prepare(`select count(*) n from ${t}`).get().n;if(a.prepare(`select count(*) n from ${t}`).get().n!==rows[t])same=false}}catch(e){if(!/no such table/.test(e.message))throw e}
if(upMissing.length){console.error('فشل: صور ناقصة من المصدر: '+upMissing.join(','));process.exit(1)}
console.log(JSON.stringify({uploadsCopied:upCopied,backup:out,sizeKB:Math.round(fs.statSync(out).size/1024),integrity:chk,countsMatch:same,rows}));
if(chk!=='ok'||!same){console.error('فشل اختبار الاستعادة');process.exit(1)}
// احتفظ بآخر 14 نسخة
const all=fs.readdirSync(dir).filter(f=>f.startsWith('backup-')).sort();for(const f of all.slice(0,-14))fs.unlinkSync(path.join(dir,f));
