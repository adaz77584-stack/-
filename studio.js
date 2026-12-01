'use strict';
// Manssati Design Studio: Design Tokens + قوالب + دمج + ألوان + إصدارات + نشر آمن
module.exports=function install(X){
  const {db,on,one,run,q,tx,Err,bad,need,str,audit,admin}=X;
  db.exec(`CREATE TABLE IF NOT EXISTS design_scopes(scope TEXT PRIMARY KEY,draft TEXT,published TEXT,ver INTEGER DEFAULT 0,updated_ts INTEGER,published_ts INTEGER);
CREATE TABLE IF NOT EXISTS design_versions(id INTEGER PRIMARY KEY AUTOINCREMENT,scope TEXT NOT NULL,kind TEXT NOT NULL,config TEXT NOT NULL,note TEXT,ts INTEGER,by TEXT);
CREATE INDEX IF NOT EXISTS i_dv_scope ON design_versions(scope,id);
CREATE TABLE IF NOT EXISTS ds_templates(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category TEXT,tokens TEXT NOT NULL,ts INTEGER);`);
  // ---------- ألوان وتباين ----------
  const hex2=n=>Math.round(Math.max(0,Math.min(255,n))).toString(16).padStart(2,'0');
  const H=(h,s,l)=>{h=((h%360)+360)%360;s/=100;l/=100;const a=s*Math.min(l,1-l),f=n=>{const k=(n+h/30)%12,c=l-a*Math.max(-1,Math.min(k-3,9-k,1));return hex2(255*c)};return'#'+f(0)+f(8)+f(4)};
  function parseColor(v){v=String(v).trim().toLowerCase();let m;
    if((m=/^#([0-9a-f]{3,8})$/.exec(v))){let h=m[1];if(h.length===3||h.length===4)h=[...h].map(c=>c+c).join('');if(h.length!==6&&h.length!==8)return null;return[parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16),h.length===8?parseInt(h.slice(6,8),16)/255:1]}
    if((m=/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,\/]\s*([\d.]+%?))?\s*\)$/.exec(v))){const a=m[4]===undefined?1:(m[4].endsWith('%')?parseFloat(m[4])/100:+m[4]);return[+m[1],+m[2],+m[3],a]}
    if((m=/^hsla?\(\s*([\d.]+)(?:deg)?[ ,]+([\d.]+)%[ ,]+([\d.]+)%(?:\s*[,\/]\s*([\d.]+%?))?\s*\)$/.exec(v))){const c=parseColor(H(+m[1],+m[2],+m[3]));c[3]=m[4]===undefined?1:(m[4].endsWith('%')?parseFloat(m[4])/100:+m[4]);return c}
    return v==='transparent'?[0,0,0,0]:null}
  const lum=c=>{const f=x=>{x/=255;return x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
  const ratio=(a,b)=>{const x=lum(a),y=lum(b),[hi,lo]=x>y?[x,y]:[y,x];return(hi+.05)/(lo+.05)};
  const stops=v=>/gradient/.test(v)?(String(v).match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g)||[]):[v];
  const ensure=(h,s,l,min=4.5)=>{let c=H(h,s,l);while(l>8&&ratio(parseColor(c),[255,255,255])<min){l-=2;c=H(h,s,l)}return c};
  // ---------- التوكنز ----------
  const T={};const def=(g,t,keys)=>{for(const k of keys.split(' '))T[k]={g,t}};
  def('backgrounds','g','--bg --ds-bg-img --ds-hero-bg');def('typography','c','--tx --mu');def('typography','font','--ds-font');def('typography','fs','--ds-fs');def('typography','lh','--ds-lh');
  def('cards','c','--card --bd');def('cards','len','--ds-card-radius');def('cards','sh','--ds-card-shadow');
  def('buttons','c','--pr --gr --bad --ds-btn-fg --ds-ok --ds-warn --ds-err');def('buttons','len','--ds-btn-radius');def('buttons','sh','--ds-btn-shadow');
  def('forms','c','--in --ds-in-fg --ds-in-bd');def('forms','len','--ds-in-radius');
  def('header','g','--ds-hd-bg --ds-bar-bg');def('header','c','--ds-hd-fg');def('header','len','--ds-hd-radius');def('header','sh','--ds-hd-shadow');
  def('sidebar','g','--ds-sb-bg');def('sidebar','c','--ds-sb-fg --ds-sb-active-bg --ds-sb-active-fg');
  def('navigation','g','--ds-nav-active-bg');def('navigation','c','--ds-nav-bg --ds-nav-fg --ds-nav-active-fg');def('navigation','len','--ds-nav-radius');
  def('dashboard','c','--ds-db-stat-bg --ds-db-accent --cy');def('login','g','--ds-login-bg');def('login','len','--ds-login-radius');def('course','g','--ds-course-cover');
  def('quiz','c','--ds-xp-bg --ds-xp-panel --ds-xp-line --ds-xp-glow --ds-xp-text --ds-xp-mu --ds-xp-chip --ds-xp-chip-t --ds-xp-cur --ds-xp-open --ds-xp-done --ds-xp-bad --ds-xp-ok --ds-xp-finish --ds-xp-nav --ds-xp-sel');
  const GROUPS={};for(const [k,v] of Object.entries(T))(GROUPS[v.g]??=[]).push(k);
  const FONTS={cairo:"Cairo,Tahoma,sans-serif",tahoma:"Tahoma,Arial,sans-serif",system:"system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif",serif:"Georgia,'Times New Roman',serif",mono:"ui-monospace,Menlo,Consolas,monospace"};
  const MODES=['auto','light','dark'],DIRS=['auto','rtl','ltr'],SCOPES=['all','student','teacher','admin'];
  // ---------- التحقق من القيم (مفيش أي حاجة غير CSS آمن) ----------
  const COLOR=/^(#[0-9a-fA-F]{3,8}|(rgb|hsl)a?\([0-9 .,%\/deg-]{3,40}\)|transparent)$/,UNSAFE=/url\s*\(|@|;|\{|\}|<|>|\\|expression|javascript|import|\/\*|[\n\r]/i;
  function validTok(k,v){const d=T[k];if(!d)throw bad('توكن غير معروف: '+k);if(typeof v!=='string')throw bad('قيمة غير صحيحة: '+k);v=v.trim();if(!v||v.length>300||UNSAFE.test(v))throw bad('قيمة غير مسموحة في '+k);
    const colorOk=x=>COLOR.test(x)&&parseColor(x)!==null;
    if(d.t==='c'){if(!colorOk(v))throw bad('لون غير صحيح في '+k)}
    else if(d.t==='g'){if(v!=='none'&&!colorOk(v)&&!(/^(linear|radial)-gradient\([#0-9a-zA-Z(),.%\s-]+\)$/.test(v)&&stops(v).length>=2&&stops(v).every(colorOk)))throw bad('لون/تدرج غير صحيح في '+k)}
    else if(d.t==='len'){if(!/^\d{1,3}(\.\d{1,2})?(px|rem|em|%)$/.test(v))throw bad('قيمة أبعاد غير صحيحة في '+k)}
    else if(d.t==='sh'){if(v!=='none'&&!/^[0-9a-zA-Z#(),.%\s-]{3,120}$/.test(v))throw bad('ظل غير صحيح في '+k)}
    else if(d.t==='font'){if(!Object.values(FONTS).includes(v))throw bad('خط غير مسموح')}
    else if(d.t==='fs'){if(!/^(1[2-9]|20)px$/.test(v))throw bad('حجم الخط من 12px إلى 20px')}
    else if(d.t==='lh'){if(!(+v>=1.2&&+v<=2.2))throw bad('ارتفاع السطر من 1.2 إلى 2.2')}
    return v}
  // ---------- القوالب (24) ----------
  const px=(n)=>n+'px';
  function build(p){const mk=mode=>{const D=mode==='dark',h=p.h,pr=ensure(h,p.s,p.l),ac=H(h+p.ao,72,D?52:40),pr2=ensure(h+p.ao,p.s,Math.max(20,p.l-4)),dpr=H(h,p.s,Math.max(12,p.l-16));
    const bg=D?H(h,p.bs,6):H(h,22,96),card=D?H(h,p.bs-6,11):'#ffffff',inn=D?H(h,p.bs,4.5):H(h,22,96),bd=D?H(h,24,20):H(h,16,88),tx=D?H(h,25,96):H(h,30,14),mu=D?H(h,12,66):H(h,10,38);
    const gr=D?ensure(130,45,36,3.2):ensure(130,50,28,4.5),bad_=D?ensure(0,78,48,3.2):ensure(0,70,42,4.5),warn=D?'#f59e0b':'#b45309';
    const bgimg=p.bg==='grad'?`linear-gradient(160deg,${bg},${D?H(h,p.bs,10):H(h,35,92)})`:p.bg==='glow'?`radial-gradient(ellipse at top,${H(h,70,D?24:80)},${bg} 65%)`:'none';
    const hd=p.hd==='grad'?`linear-gradient(90deg,${pr},${pr2})`:p.hd==='dark'?(D?card:'#ffffff'):p.hd==='tint'?(D?H(h,50,18):H(h,60,90)):pr;
    const hdfg=p.hd==='dark'?tx:p.hd==='tint'?(D?'#ffffff':H(h,45,16)):'#ffffff';
    const sb=p.sb==='grad'?`linear-gradient(180deg,${pr},${dpr})`:p.sb==='neutral'?card:pr,sbfg=p.sb==='neutral'?tx:'#ffffff',sba=p.sb==='neutral'?pr:'#ffffff',sbaf=p.sb==='neutral'?'#ffffff':pr;
    const lineC=D?H(h,85,68):pr,sh=p.shadow==='glow'?`0 0 22px ${H(h,80,50)}55`:p.shadow==='soft'?'0 4px 18px #0003':'none';
    return{'--bg':bg,'--ds-bg-img':bgimg,'--ds-hero-bg':`linear-gradient(${H(h,40,7)},${H(h,60,17)})`,'--tx':tx,'--mu':mu,'--ds-font':FONTS[p.font],'--ds-fs':'16px','--ds-lh':'1.7',
      '--card':card,'--bd':bd,'--ds-card-radius':px(p.rad),'--ds-card-shadow':p.shadow==='none'?'none':sh,'--pr':pr,'--gr':gr,'--bad':bad_,'--ds-btn-fg':'#ffffff','--ds-btn-radius':px(p.brad),'--ds-btn-shadow':p.shadow==='glow'?sh:'none','--ds-ok':gr,'--ds-warn':warn,'--ds-err':bad_,
      '--in':inn,'--ds-in-fg':tx,'--ds-in-bd':bd,'--ds-in-radius':px(Math.min(p.rad,18)),'--ds-hd-bg':hd,'--ds-bar-bg':hd,'--ds-hd-fg':hdfg,'--ds-hd-radius':px(p.hr),'--ds-hd-shadow':sh==='none'?'0 2px 8px #0002':sh,
      '--ds-sb-bg':sb,'--ds-sb-fg':sbfg,'--ds-sb-active-bg':sba,'--ds-sb-active-fg':sbaf,'--ds-nav-bg':card,'--ds-nav-fg':tx,'--ds-nav-active-bg':pr,'--ds-nav-active-fg':'#ffffff','--ds-nav-radius':px(p.nr),
      '--ds-db-stat-bg':inn,'--ds-db-accent':ac,'--cy':ac,'--ds-login-bg':card,'--ds-login-radius':px(p.rad+4),'--ds-course-cover':`linear-gradient(135deg,${dpr},${ac})`,
      '--ds-xp-bg':D?H(h,45,4.5):H(h,25,97),'--ds-xp-panel':D?H(h,35,8):'#ffffff','--ds-xp-line':lineC,'--ds-xp-glow':D?lineC+'66':'#00000022','--ds-xp-text':D?'#ffffff':H(h,30,14),'--ds-xp-mu':D?'#a1a1b5':'#5b6475','--ds-xp-chip':'#e5e7eb','--ds-xp-chip-t':'#111827','--ds-xp-cur':'#facc15','--ds-xp-open':'#fb923c','--ds-xp-done':'#2f6df6','--ds-xp-bad':'#ef4444','--ds-xp-ok':'#22c55e','--ds-xp-finish':'#e11d48','--ds-xp-nav':'#0f9d8a','--ds-xp-sel':ensure(h,90,48,4.5)}};
    return{light:mk('light'),dark:mk('dark')}}
  const P=(id,name,cat,h,s,l,ao,o)=>({id,name,cat,h,s,l,ao,bs:30,hd:'solid',sb:'primary',bg:'flat',rad:16,brad:12,hr:40,nr:12,font:'cairo',shadow:'soft',...o});
  const SPEC=[P('t02','أزرق محيطي','كلاسيك',210,90,42,25,{}),P('t03','Manssati Global','عالمي',262,85,52,150,{bs:40,hd:'grad',sb:'grad',bg:'glow',shadow:'glow',rad:20,brad:14}),P('t04','تركواز هادئ','فاتح هادئ',175,70,32,-20,{hd:'tint',sb:'neutral',rad:14}),P('t05','أخضر الطبيعة','طبيعة',140,55,30,30,{hd:'solid',sb:'neutral',rad:12,brad:10}),
    P('t06','ذهبي ملكي','دافئ',42,85,34,-15,{bs:25,hd:'dark',sb:'neutral',rad:10,brad:8,shadow:'none'}),P('t07','أحمر دافئ','دافئ',4,75,42,20,{hd:'solid',sb:'primary',rad:14}),P('t08','برتقالي نابض','دافئ',24,90,38,-25,{hd:'grad',sb:'grad',rad:18,brad:14}),P('t09','وردي عصري','تدرجات',330,80,44,40,{hd:'grad',sb:'grad',bg:'grad',rad:22,brad:16}),
    P('t10','نيلي عميق','داكن عصري',235,70,45,20,{bs:45,hd:'dark',sb:'neutral',bg:'grad',rad:12}),P('t11','رمادي مؤسسي','مؤسسات',215,22,38,10,{bs:12,hd:'dark',sb:'neutral',rad:6,brad:6,hr:0,nr:6,shadow:'none',font:'tahoma'}),P('t12','أسود أنيق','داكن عصري',260,12,40,60,{bs:8,hd:'dark',sb:'neutral',rad:8,brad:8,hr:0,shadow:'none',font:'system'}),P('t13','نيون سايبر','نيون',292,95,48,120,{bs:50,hd:'grad',sb:'grad',bg:'glow',shadow:'glow',rad:20,brad:12}),
    P('t14','صحراوي','دافئ',35,60,32,-10,{bs:22,hd:'tint',sb:'neutral',rad:12,font:'serif'}),P('t15','بحري','طبيعة',195,80,32,25,{hd:'solid',sb:'grad',bg:'grad'}),P('t16','ليموني','تدرجات',82,70,30,40,{hd:'tint',sb:'neutral',rad:16,brad:20}),P('t17','توت','تدرجات',315,60,38,-30,{hd:'grad',sb:'primary',rad:18}),
    P('t18','فضائي','نيون',250,80,50,100,{bs:55,hd:'dark',sb:'grad',bg:'glow',shadow:'glow',rad:22}),P('t19','غابة داكنة','طبيعة',155,50,28,20,{bs:35,hd:'dark',sb:'neutral',bg:'grad',rad:12}),P('t20','كراميل','دافئ',30,65,32,15,{bs:28,hd:'solid',sb:'neutral',rad:14,font:'serif'}),P('t21','سماوي فاتح','فاتح هادئ',200,75,36,20,{hd:'tint',sb:'neutral',rad:20,brad:18,shadow:'none'}),
    P('t22','ورقي للقراءة','فاتح هادئ',40,35,28,0,{bs:18,hd:'tint',sb:'neutral',rad:6,brad:6,hr:0,shadow:'none',font:'serif'}),P('t23','جامعي رسمي','مؤسسات',225,65,34,0,{hd:'solid',sb:'primary',rad:6,brad:6,hr:0,nr:6,font:'tahoma'}),P('t24','كحلي وذهبي','عالمي',222,70,24,175,{bs:42,hd:'dark',sb:'neutral',bg:'grad',rad:12,brad:10,shadow:'glow'})];
  const orig={light:{'--bg':'#f2f5f8','--card':'#ffffff','--in':'#f2f5f8','--tx':'#1c2733','--mu':'#6b7785','--bd':'#dfe5ec'},dark:{'--bg':'#070b13','--card':'#111827','--in':'#080c14','--tx':'#f1f5f9','--mu':'#8b98a9','--bd':'#1f2a3a'}};
  const T01=(()=>{const o={};for(const m of ['light','dark'])o[m]={...orig[m],'--pr':'#0080ff','--gr':'#43963f','--bad':'#ef4444','--cy':'#06b6d4','--ds-bg-img':'none','--ds-hero-bg':'linear-gradient(#070b13,#0c2040)','--ds-font':FONTS.cairo,'--ds-fs':'16px','--ds-lh':'1.7','--ds-card-radius':'16px','--ds-card-shadow':'none','--ds-btn-fg':'#ffffff','--ds-btn-radius':'12px','--ds-btn-shadow':'none','--ds-ok':'#43963f','--ds-warn':'#f59e0b','--ds-err':'#ef4444','--ds-in-fg':orig[m]['--tx'],'--ds-in-bd':orig[m]['--bd'],'--ds-in-radius':'16px',
      '--ds-hd-bg':'#0080ff','--ds-bar-bg':'#6cbf4a','--ds-hd-fg':'#ffffff','--ds-hd-radius':'40px','--ds-hd-shadow':'0 4px 18px #0005','--ds-sb-bg':'#0080ff','--ds-sb-fg':'#ffffff','--ds-sb-active-bg':'#eaf3ff','--ds-sb-active-fg':'#0080ff','--ds-nav-bg':orig[m]['--card'],'--ds-nav-fg':orig[m]['--tx'],'--ds-nav-active-bg':'#0080ff','--ds-nav-active-fg':'#ffffff','--ds-nav-radius':'12px',
      '--ds-db-stat-bg':orig[m]['--in'],'--ds-db-accent':'#06b6d4','--ds-login-bg':orig[m]['--card'],'--ds-login-radius':'16px','--ds-course-cover':'linear-gradient(135deg,#1e3a8a,#0ea5e9)','--ds-xp-bg':'#08080f','--ds-xp-panel':'#0e0e1a','--ds-xp-line':'#7c5cff','--ds-xp-glow':'#7c5cff66','--ds-xp-text':'#ffffff','--ds-xp-mu':'#a1a1b5','--ds-xp-chip':'#e5e7eb','--ds-xp-chip-t':'#111827','--ds-xp-cur':'#facc15','--ds-xp-open':'#fb923c','--ds-xp-done':'#2f6df6','--ds-xp-bad':'#ef4444','--ds-xp-ok':'#22c55e','--ds-xp-finish':'#f43f5e','--ds-xp-nav':'#12a38f','--ds-xp-sel':'#2b24ff'};return o})();
  const BUILTIN={t01:{id:'t01',name:'منصتي الأصلي',cat:'أساسي',...T01}};for(const p of SPEC)BUILTIN[p.id]={id:p.id,name:p.name,cat:p.cat,...build(p)};
  const tplTokens=id=>{if(BUILTIN[id])return BUILTIN[id];if(/^c\d{1,9}$/.test(id)){const r=one('select * from ds_templates where id=?',+id.slice(1));return r&&{id,name:r.name,cat:r.category||'مخصص',...JSON.parse(r.tokens)}}return null};
  // ---------- الإعدادات ----------
  const normCfg=c=>{if(!c||typeof c!=='object'||Array.isArray(c))throw bad('إعدادات غير صحيحة');if(JSON.stringify(c).length>30000)throw bad('الإعدادات كبيرة');
    const mode=c.mode??'auto',dir=c.dir??'auto',base=String(c.base||'t01');if(!MODES.includes(mode)||!DIRS.includes(dir))throw bad('وضع/اتجاه غير صحيح');if(!tplTokens(base))throw bad('القالب الأساسي غير موجود');
    const mix={};for(const [g,id] of Object.entries(c.mix||{})){if(!GROUPS[g])throw bad('مجموعة غير معروفة: '+g);if(id){if(!tplTokens(String(id)))throw bad('قالب غير موجود في '+g);mix[g]=String(id)}}
    const ov={light:{},dark:{}};for(const m of ['light','dark'])for(const [k,v] of Object.entries(c.ov?.[m]||{}))ov[m][k]=validTok(k,v);return{v:1,mode,dir,base,mix,ov}};
  function resolve(cfg){const base=tplTokens(cfg.base),out={light:{...base.light},dark:{...base.dark}};
    for(const [g,id] of Object.entries(cfg.mix||{})){if(id===cfg.base)continue;const t=tplTokens(id);for(const m of ['light','dark'])for(const k of GROUPS[g])out[m][k]=t[m][k]}
    for(const m of ['light','dark'])Object.assign(out[m],cfg.ov?.[m]||{});return out}
  const PAIRS=[['--tx','--bg',4.5],['--tx','--card',4.5],['--mu','--card',3],['--ds-btn-fg','--pr',3],['--ds-btn-fg','--gr',3],['--ds-btn-fg','--bad',3],['--ds-hd-fg','--ds-hd-bg',3],['--ds-sb-fg','--ds-sb-bg',3],['--ds-sb-active-fg','--ds-sb-active-bg',3],['--ds-nav-fg','--ds-nav-bg',3],['--ds-nav-active-fg','--ds-nav-active-bg',3],['--ds-in-fg','--in',4.5],['--ds-xp-text','--ds-xp-bg',4.5],['--ds-xp-text','--ds-xp-panel',4.5],['--ds-xp-chip-t','--ds-xp-chip',4.5],['#ffffff','--ds-xp-done',3],['#ffffff','--ds-xp-sel',3],['#ffffff','--ds-xp-finish',3],['#ffffff','--ds-xp-nav',3]];
  function check(res){const problems=[],warnings=[],contrast=[];
    for(const m of ['light','dark'])for(const k of Object.keys(T))if(res[m][k]===undefined)problems.push(`توكن ناقص (${m}): ${k}`);
    if(problems.length)return{problems,warnings,contrast};
    for(const m of ['light','dark'])for(const [fa,ba,min] of PAIRS){const f=fa[0]==='#'?[fa]:stops(res[m][fa]),b=stops(res[m][ba]);let worst=99;for(const x of f)for(const y of b){const cx=parseColor(x),cy=parseColor(y);if(cx&&cy)worst=Math.min(worst,ratio(cx,cy))}
      const level=worst<3?'fail':worst<min?'warn':'ok';contrast.push({mode:m,fg:fa,bg:ba,ratio:Math.round(worst*100)/100,min,level});if(level==='fail')problems.push(`تباين ضعيف جدًا (${m}): ${fa} على ${ba} = ${worst.toFixed(2)}`);else if(level==='warn')warnings.push(`تباين أقل من الموصى به (${m}): ${fa} على ${ba} = ${worst.toFixed(2)} (المطلوب ${min})`)}
    return{problems,warnings,contrast}}
  const decl=o=>Object.entries(o).map(([k,v])=>`${k}:${v}`).join(';');
  const cssOf=res=>`:root{${decl(res.dark)}}\n:root[data-theme=light]{${decl(res.light)}}\n@media(prefers-color-scheme:light){:root:not([data-theme=dark]){${decl(res.light)}}}`;
  // ---------- مسارات ----------
  const sc=s=>{if(!SCOPES.includes(s))throw bad('نطاق غير صحيح');return s};
  const getRow=s=>one('select * from design_scopes where scope=?',s);
  const saveVer=(scope,kind,cfg,note,by)=>Number(run('insert into design_versions(scope,kind,config,note,ts,by) values(?,?,?,?,?,?)',scope,kind,JSON.stringify(cfg),str(note,200),Date.now(),by).lastInsertRowid);
  const cache=new Map();
  on('GET','/api/theme',(b,u,ctx)=>{const role=ctx.qs.get('role')||'guest';const scope=['student','teacher','admin'].includes(role)&&getRow(role)?.published?role:'all';const row=getRow(scope);if(!row?.published)return{v:0,scope:'none',mode:'auto',dir:'auto',css:''};
    const key=scope+':'+row.ver;let r=cache.get(key);if(!r){const cfg=JSON.parse(row.published);r={v:row.ver,scope,mode:cfg.mode,dir:cfg.dir,css:cssOf(resolve(cfg))};if(cache.size>50)cache.clear();cache.set(key,r)}return r});
  const summary=t=>({id:t.id,name:t.name,cat:t.cat,swatch:[t.dark['--bg'],t.dark['--pr'],t.dark['--cy'],t.light['--bg']],light:t.light,dark:t.dark});
  on('GET','/api/admin/studio',(b,u)=>{admin(u);const customs=q('select id from ds_templates order by id desc').map(r=>summary(tplTokens('c'+r.id)));
    return{templates:[...Object.values(BUILTIN).map(summary),...customs],groups:GROUPS,tokens:T,fonts:FONTS,pairs:PAIRS,scopes:Object.fromEntries(SCOPES.map(s=>{const r=getRow(s);return[s,{draft:r?.draft?JSON.parse(r.draft):null,published:r?.published?JSON.parse(r.published):null,ver:r?.ver||0,published_ts:r?.published_ts||null}]}))}});
  on('POST','/api/admin/studio/preview',(b,u)=>{admin(u);const cfg=normCfg(b.config),res=resolve(cfg),ck=check(res);return{...ck,vars:res,css:cssOf(res),mode:cfg.mode,dir:cfg.dir}});
  on('POST','/api/admin/studio/draft',(b,u,c)=>{admin(u);const s=sc(b.scope),cfg=normCfg(b.config);const id=tx(()=>{run('insert into design_scopes(scope,draft,updated_ts) values(?,?,?) on conflict(scope) do update set draft=excluded.draft,updated_ts=excluded.updated_ts',s,JSON.stringify(cfg),Date.now());return saveVer(s,'draft',cfg,b.note,'admin')});return{ok:1,version:id}});
  on('POST','/api/admin/studio/publish',(b,u,c)=>{admin(u);const s=sc(b.scope),row=getRow(s);if(!row?.draft)throw bad('مفيش مسودة للنشر');const cfg=normCfg(JSON.parse(row.draft)),ck=check(resolve(cfg));
    if(ck.problems.length)throw new Err(422,'التصميم غير صالح للنشر: '+ck.problems.slice(0,4).join(' • '));
    const ver=tx(()=>{run('update design_scopes set published=draft,ver=ver+1,published_ts=? where scope=?',Date.now(),s);saveVer(s,'publish',cfg,b.note,'admin');return getRow(s).ver});cache.clear();audit('design_publish','admin',`${s} v${ver}`,c.ip);return{ok:1,ver,warnings:ck.warnings}});
  on('POST','/api/admin/studio/reset',(b,u,c)=>{admin(u);const s=sc(b.scope),row=getRow(s);if(row?.published){saveVer(s,'reset',JSON.parse(row.published),'إلغاء النشر','admin');run('update design_scopes set published=NULL,ver=ver+1 where scope=?',s)}cache.clear();audit('design_reset','admin',s,c.ip);return{ok:1}});
  on('GET','/api/admin/studio/versions',(b,u,ctx)=>{admin(u);const s=sc(ctx.qs.get('scope')||'all');return{rows:q('select id,kind,note,ts,by from design_versions where scope=? order by id desc limit 60',s)}});
  on('POST','/api/admin/studio/restore',(b,u,c)=>{admin(u);const v=one('select * from design_versions where id=?',+b.id);if(!v)throw new Err(404,'الإصدار غير موجود');const cfg=normCfg(JSON.parse(v.config)),id=tx(()=>{run('insert into design_scopes(scope,draft,updated_ts) values(?,?,?) on conflict(scope) do update set draft=excluded.draft,updated_ts=excluded.updated_ts',v.scope,JSON.stringify(cfg),Date.now());return saveVer(v.scope,'restore',cfg,'استعادة #'+v.id,'admin')});return{ok:1,scope:v.scope,config:cfg,version:id}});
  on('POST','/api/admin/studio/templates',(b,u)=>{admin(u);const name=str(b.name,60);if(!name)throw bad('اكتب اسم القالب');const res=resolve(normCfg(b.config)),ck=check(res);if(ck.problems.length)throw new Err(422,'التصميم غير صالح للحفظ كقالب: '+ck.problems.slice(0,3).join(' • '));
    return{id:'c'+Number(run('insert into ds_templates(name,category,tokens,ts) values(?,?,?,?)',name,str(b.category,40)||'مخصص',JSON.stringify(res),Date.now()).lastInsertRowid)}});
  on('DELETE','/api/admin/studio/templates/:id',(b,u,c,id)=>{admin(u);const key='"c'+(+id)+'"';for(const r of q('select scope,draft,published from design_scopes'))if((r.draft||'').includes(key)||(r.published||'').includes(key))throw new Err(409,'القالب مستخدم في تصميم منشور أو مسودة (نطاق '+r.scope+')');run('delete from ds_templates where id=?',+id);return{ok:1}});
  return{BUILTIN,GROUPS,T,resolve,check,cssOf,validTok,normCfg,ratio,parseColor};
};
