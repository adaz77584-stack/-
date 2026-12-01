'use strict';
// نظام ربط الخدمات: كل خدمة ليها أكتر من مزوّد، بتتفعّل وتتضبط من إعدادات المدير.
// المفاتيح السرية بتتخزن مشفّرة (AES-256-GCM) ومبترجعش للمتصفح أبدًا.
const crypto=require('node:crypto'),fs=require('node:fs'),net=require('node:net');
const F=(k,l,def='',o={})=>({k,l,def,...o});
const REG={
  fawry:{cat:'payment',name:'Fawry — فوري',fields:[F('merchant_code','Merchant Code'),F('secure_key','Secure Key','',{secret:1}),F('base','Base URL','https://atfawry.fawrystaging.com',{url:1})]},
  stripe:{cat:'payment',name:'Stripe — بطاقات بنكية (عالمي)',fields:[F('secret_key','Secret Key (sk_...)','',{secret:1}),F('webhook_secret','Webhook Signing Secret (whsec_...)','',{secret:1,opt:1}),F('api_base','API Base','https://api.stripe.com',{url:1})]},
  instapay:{cat:'payment',manual:1,name:'InstaPay — تحويل يدوي',fields:[F('handle','عنوان الدفع (IPA)'),F('note','تعليمات للطالب','',{opt:1})]},
  vodafone_cash:{cat:'payment',manual:1,name:'Vodafone Cash — تحويل يدوي',fields:[F('number','رقم المحفظة'),F('note','تعليمات للطالب','',{opt:1})]},
  bank:{cat:'payment',manual:1,name:'تحويل بنكي — يدوي',fields:[F('bank','اسم البنك'),F('iban','رقم الحساب / IBAN'),F('holder','اسم صاحب الحساب','',{opt:1}),F('note','تعليمات للطالب','',{opt:1})]},
  youtube:{cat:'video',name:'YouTube (غير مدرج Unlisted)',fields:[],def:1},
  vimeo:{cat:'video',name:'Vimeo',fields:[]},
  bunny:{cat:'video',name:'Bunny Stream',fields:[]},
  cloudflare:{cat:'video',name:'Cloudflare Stream',fields:[]},
  direct:{cat:'video',name:'رابط مباشر (mp4/webm/m3u8)',fields:[],def:1},
  twilio:{cat:'messaging',name:'Twilio SMS',fields:[F('account_sid','Account SID'),F('auth_token','Auth Token','',{secret:1}),F('from','رقم/اسم المُرسل'),F('api_base','API Base','https://api.twilio.com',{url:1})]},
  whatsapp:{cat:'messaging',name:'WhatsApp Cloud API',fields:[F('phone_id','Phone Number ID'),F('token','Access Token','',{secret:1}),F('api_base','API Base','https://graph.facebook.com/v19.0',{url:1})]},
  webhook:{cat:'messaging',name:'Webhook عام (Zapier / n8n / أي نظام)',fields:[F('url','Webhook URL','',{url:1}),F('secret','مفتاح التوقيع (HMAC)','',{secret:1,opt:1})]},
};
const MASK='••••••';
function create({one,run,q,keyPath,masterKey,allowPrivate}){
  run("create table if not exists integrations(id text primary key,enabled integer default 0,cfg text,ts integer)");
  let key;
  if(masterKey)key=crypto.createHash('sha256').update(masterKey).digest();
  else{try{key=Buffer.from(fs.readFileSync(keyPath,'utf8').trim(),'hex')}catch{key=crypto.randomBytes(32);fs.writeFileSync(keyPath,key.toString('hex'),{mode:0o600});console.warn('[integrations] اتولّد مفتاح التشفير في',keyPath,'— خد منه نسخة احتياطية واحميه، وبدونه المفاتيح المحفوظة تضيع')}}
  const enc=o=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv),ct=Buffer.concat([c.update(JSON.stringify(o),'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),ct]).toString('base64')};
  const dec=s=>{try{const b=Buffer.from(s,'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8'))}catch{return {}}};
  const cache=new Map();
  const get=id=>{const c=cache.get(id);if(c&&c.t>Date.now())return c.v;const r=one('select enabled,cfg from integrations where id=?',id);const def=REG[id]?.def?1:0;const v=r?{enabled:!!r.enabled,cfg:r.cfg?dec(r.cfg):{}}:{enabled:!!def,cfg:{}};cache.set(id,{v,t:Date.now()+4000});return v};
  const isOn=id=>get(id).enabled;
  const cfgOf=id=>{const g=get(id),o={};for(const f of REG[id].fields)o[f.k]=g.cfg[f.k]||f.def||'';return o};
  const safeUrl=(u,label)=>{let x;try{x=new URL(u)}catch{throw new Error(label+': رابط غير صحيح')}if(!/^https?:$/.test(x.protocol))throw new Error(label+': لازم http أو https');
    if(!allowPrivate){const h=x.hostname.replace(/^\[|\]$/g,'');if(h==='localhost'||h.endsWith('.local')||h.endsWith('.internal')||(net.isIP(h)&&/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fc|fd|fe80)/i.test(h)))throw new Error(label+': عناوين الشبكة الداخلية ممنوعة');if(x.protocol!=='https:')throw new Error(label+': لازم https')}return x.toString().replace(/\/$/,'')};
  function list(){return Object.entries(REG).map(([id,r])=>{const g=get(id);return{id,cat:r.cat,name:r.name,manual:!!r.manual,enabled:g.enabled,fields:r.fields.map(f=>({k:f.k,l:f.l,secret:!!f.secret,def:f.def,value:f.secret?'':(g.cfg[f.k]||''),set:!!g.cfg[f.k]}))}})}
  function save(id,{enabled,cfg}){const r=REG[id];if(!r)throw new Error('مزوّد غير معروف');const old=get(id).cfg,n={};
    for(const f of r.fields){let v=cfg&&cfg[f.k];if(v===undefined||v===null||(f.secret&&(v===''||v===MASK)))v=old[f.k]||'';v=String(v).trim().slice(0,500);if(f.url&&v)v=safeUrl(v,f.l);n[f.k]=v}
    if(enabled&&r.fields.some(f=>!f.opt&&!f.def&&!n[f.k]))throw new Error('املا بيانات الربط قبل التفعيل');
    run('insert into integrations(id,enabled,cfg,ts) values(?,?,?,?) on conflict(id) do update set enabled=excluded.enabled,cfg=excluded.cfg,ts=excluded.ts',id,enabled?1:0,enc(n),Date.now());cache.delete(id)}
  // ---- HTTP ----
  async function hx(url,{method='GET',headers={},body,timeout=10000}={}){const c=new AbortController(),t=setTimeout(()=>c.abort(),timeout);try{const r=await fetch(url,{method,headers,body,signal:c.signal,redirect:'manual'}),txt=await r.text();let j;try{j=JSON.parse(txt)}catch{}return{status:r.status,ok:r.ok,json:j,text:txt.slice(0,300)}}finally{clearTimeout(t)}}
  const base=(c,k)=>safeUrl(c[k],'API Base');
  // ---- Stripe ----
  const stripe={
    async create(c,{ref,amount,currency,title,successUrl,cancelUrl}){const b=new URLSearchParams({mode:'payment',success_url:successUrl,cancel_url:cancelUrl,'line_items[0][quantity]':'1','line_items[0][price_data][currency]':currency.toLowerCase(),'line_items[0][price_data][unit_amount]':String(Math.round(amount*100)),'line_items[0][price_data][product_data][name]':title.slice(0,120),client_reference_id:ref,'metadata[ref]':ref});
      const r=await hx(base(c,'api_base')+'/v1/checkout/sessions',{method:'POST',headers:{authorization:'Bearer '+c.secret_key,'content-type':'application/x-www-form-urlencoded'},body:b});if(!r.ok||!r.json?.url)throw new Error('Stripe رفض الطلب: '+(r.json?.error?.message||r.status));return{id:r.json.id,url:r.json.url}},
    async paid(c,sid,amount,currency){const r=await hx(base(c,'api_base')+'/v1/checkout/sessions/'+encodeURIComponent(sid),{headers:{authorization:'Bearer '+c.secret_key}});const j=r.json||{};return r.ok&&j.payment_status==='paid'&&j.amount_total===Math.round(amount*100)&&String(j.currency).toLowerCase()===currency.toLowerCase()},
    verify(c,raw,header){if(!c.webhook_secret||!header)return null;const p=Object.fromEntries(String(header).split(',').map(x=>x.split('=')));if(!p.t||!p.v1)return null;if(Math.abs(Date.now()/1000-+p.t)>300)return null;
      const exp=crypto.createHmac('sha256',c.webhook_secret).update(p.t+'.'+raw).digest('hex'),a=Buffer.from(exp),b=Buffer.from(p.v1);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return null;try{return JSON.parse(raw)}catch{return null}},
    async test(c){const r=await hx(base(c,'api_base')+'/v1/balance',{headers:{authorization:'Bearer '+c.secret_key}});return{ok:r.ok,detail:r.ok?'الاتصال شغّال':'فشل ('+r.status+') '+(r.json?.error?.message||'')}}};
  // ---- رسائل ----
  const intl=(phone,cc)=>{let p=String(phone).replace(/[^\d+]/g,'');if(p.startsWith('+'))return p;if(p.startsWith('00'))return '+'+p.slice(2);return cc+p.replace(/^0/,'')};
  const msg={
    async twilio(c,to,text){const r=await hx(base(c,'api_base')+`/2010-04-01/Accounts/${encodeURIComponent(c.account_sid)}/Messages.json`,{method:'POST',headers:{authorization:'Basic '+Buffer.from(c.account_sid+':'+c.auth_token).toString('base64'),'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({To:to,From:c.from,Body:text})});if(!r.ok)throw new Error('Twilio '+r.status)},
    async whatsapp(c,to,text){const r=await hx(base(c,'api_base')+'/'+encodeURIComponent(c.phone_id)+'/messages',{method:'POST',headers:{authorization:'Bearer '+c.token,'content-type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:to.replace('+',''),type:'text',text:{body:text}})});if(!r.ok)throw new Error('WhatsApp '+r.status)},
    async webhook(c,to,text,event){const body=JSON.stringify({event,to,text,ts:Date.now()});const h={'content-type':'application/json'};if(c.secret)h['x-signature']=crypto.createHmac('sha256',c.secret).update(body).digest('hex');const r=await hx(safeUrl(c.url,'Webhook URL'),{method:'POST',headers:h,body});if(!r.ok)throw new Error('Webhook '+r.status)}};
  async function notify(phone,text,event,cc,onFail){const to=intl(phone,cc||'+20');for(const id of['twilio','whatsapp','webhook'])if(isOn(id)){try{await msg[id](cfgOf(id),to,text,event)}catch(e){onFail&&onFail(id,e.message)}}}
  async function test(id){const c=cfgOf(id);try{
    if(id==='stripe')return await stripe.test(c);
    if(id==='twilio'){const r=await hx(base(c,'api_base')+`/2010-04-01/Accounts/${encodeURIComponent(c.account_sid)}.json`,{headers:{authorization:'Basic '+Buffer.from(c.account_sid+':'+c.auth_token).toString('base64')}});return{ok:r.ok,detail:r.ok?'الاتصال شغّال':'فشل ('+r.status+')'}}
    if(id==='whatsapp'){const r=await hx(base(c,'api_base')+'/'+encodeURIComponent(c.phone_id),{headers:{authorization:'Bearer '+c.token}});return{ok:r.ok,detail:r.ok?'الاتصال شغّال':'فشل ('+r.status+')'}}
    if(id==='webhook'){await msg.webhook(c,'+0','اختبار اتصال','test');return{ok:true,detail:'الـWebhook استلم الطلب'}}
    if(id==='fawry'){const ref='TEST'+Date.now(),sig=crypto.createHash('sha256').update(c.merchant_code+ref+c.secure_key).digest('hex');const r=await hx(base(c,'base')+`/ECommerceWeb/Fawry/payments/status/v2?merchantCode=${encodeURIComponent(c.merchant_code)}&merchantRefNumber=${ref}&signature=${sig}`);return{ok:r.status<500&&!!r.json,detail:r.json?('رد فوري: '+(r.json.statusDescription||r.status)):'فشل ('+r.status+')'}}
    return{ok:true,detail:'مفيش اختبار اتصال لهذا النوع (ربط بالرابط فقط)'}}catch(e){return{ok:false,detail:e.message}}}
  // ---- فيديو ----
  function videoProvider(u){let x;try{x=new URL(u)}catch{return null}const h=x.hostname.toLowerCase();
    if(/(^|\.)youtube\.com$|^youtu\.be$|(^|\.)youtube-nocookie\.com$/.test(h))return'youtube';if(/(^|\.)vimeo\.com$/.test(h))return'vimeo';if(/mediadelivery\.net$|\.b-cdn\.net$/.test(h))return'bunny';if(/cloudflarestream\.com$|videodelivery\.net$/.test(h))return'cloudflare';
    if(/\.(mp4|webm|m3u8)(\?|$)/i.test(x.pathname+x.search))return'direct';return null}
  const videoOn=()=>Object.keys(REG).filter(k=>REG[k].cat==='video'&&isOn(k));
  return{REG,list,save,isOn,cfgOf,get,test,stripe,notify,videoProvider,videoOn,safeUrl,MASK,hx,enc,dec};
}
module.exports={create,REG,MASK};
