'use strict';
// حماية الدخول: تحديد معدل الطلبات لكل IP، حظر تلقائي، مصائد (Honeypot) للماسحات. دفاع فقط.
const HONEY=/^\/(wp-admin|wp-login\.php|wp-content|xmlrpc\.php|\.env|\.git|\.aws|phpmyadmin|pma|admin\.php|config\.php|cgi-bin|vendor\/phpunit|actuator|server-status|\.DS_Store|backup\.(zip|sql|tar))/i;
class Guard{
  constructor(o={}){this.rate=o.rate||300;this.win=o.win||60e3;this.strikeMax=o.strikes||3;this.banMs=o.banMs||3600e3;this.hits=new Map();this.bans=new Map();this.onBan=o.onBan||(()=>{});
    this.t=setInterval(()=>{const n=Date.now();for(const [k,v] of this.hits)if(n-v.t>this.win*10)this.hits.delete(k);for(const [k,v] of this.bans)if(v.until<n)this.bans.delete(k)},30e3);this.t.unref()}
  banned(ip){const b=this.bans.get(ip);if(!b)return false;if(b.until<Date.now()){this.bans.delete(ip);return false}return true}
  ban(ip,why,ms=this.banMs){if(!ip||this.bans.has(ip))return;this.bans.set(ip,{until:Date.now()+ms,why});this.onBan(ip,why,ms)}
  honeypot(ip,path){if(HONEY.test(path)){this.ban(ip,'honeypot:'+path.slice(0,60),86400e3);return true}return false}
  // true = مسموح
  hit(ip){const n=Date.now();let v=this.hits.get(ip);if(!v||n-v.t>=this.win){v={t:n,c:0,s:v?.s||0};this.hits.set(ip,v)}
    if(++v.c>this.rate*3){this.ban(ip,'flood');return false}
    if(v.c>this.rate){if(v.c===this.rate+1){v.s++;if(v.s>=this.strikeMax)this.ban(ip,'rate-limit-abuse')}return false}return true}
}
module.exports={Guard,HONEY};
