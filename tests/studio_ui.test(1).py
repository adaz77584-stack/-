# اختبار واجهة Design Studio بمتصفح حقيقي:  python3 tests/studio_ui.test.py
import subprocess,os,json,time,urllib.request,sys
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));PORT=3220;B=f'http://127.0.0.1:{PORT}/api';SH=os.environ.get('SHOTS','/tmp/shots');os.makedirs(SH,exist_ok=True)
for f in ['/tmp/su.db','/tmp/su.db-wal','/tmp/su.db-shm','/tmp/su.db.key']:
    try: os.remove(f)
    except FileNotFoundError: pass
srv=subprocess.Popen(['node','server.js'],cwd=ROOT,env={**os.environ,'PORT':str(PORT),'DB_FILE':'/tmp/su.db','ADMIN_PASS':'adminpass99','DEMO_FAWRY':'1','RATE_LIMIT':'100000'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);time.sleep(1.5)
fails=0
def ok(n,c,x=''):
    global fails
    print('PASS' if c else 'FAIL',n,'' if c else str(x)[:260]);fails+= 0 if c else 1
def api(m,p,t=None,b=None):
    r=urllib.request.Request(B+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'content-type':'application/json',**({'authorization':'Bearer '+t} if t else {})})
    try: return json.loads(urllib.request.urlopen(r).read() or b'{}')
    except urllib.error.HTTPError as e: return {'_s':e.code,**json.loads(e.read() or b'{}')}
rgb=lambda h:'rgb(%d, %d, %d)'%(int(h[1:3],16),int(h[3:5],16),int(h[5:7],16))
blank=lambda **o:{'v':1,'mode':'auto','dir':'auto','base':'t01','mix':{},'ov':{'light':{},'dark':{}},**o}
def publish(scope,cfg):
    api('POST','/admin/studio/draft',AT,{'scope':scope,'config':cfg});return api('POST','/admin/studio/publish',AT,{'scope':scope})
try:
    AT=api('POST','/login',None,{'role':'admin','user':'admin','pass':'adminpass99'})['token']
    T=api('POST','/admin/teachers',AT,{'name':'مدرس','subject':'اللغة الانجليزية','pct':20});TT=api('POST','/login',None,{'role':'teacher','slug':T['slug'],'pass':T['pass']})['token']
    C=api('POST','/courses',TT,{'grade':'تالتة ثانوي','title':'English','price':0})['id']
    E=api('POST','/exams',TT,{'cid':C,'kind':'quiz','title':'اختبار التركيز','total_grade':6,'pass_grade':3,'max_attempts':0})['id']
    for i in range(6): api('POST',f'/exams/{E}/questions',TT,{'type':'mcq','text':f'Question {i+1}?','choices':[{'text':'thought'},{'text':'decided'}],'correct':0})
    api('POST',f'/exams/{E}/publish',TT,{'published':True})
    api('POST','/register',None,{'name':'طالب تجربة اختبار واجهة','phone':'01011110000','nid':'12345678901234','pass':'secret12','grade':'تالتة ثانوي'})
    for s in api('GET','/admin/students?status=pending',AT)['rows']: api('POST',f'/admin/students/{s["id"]}/status',AT,{'status':'approved'})
    TPL={t['id']:t for t in api('GET','/admin/studio',AT)['templates']}
    errs=[];dialogs=[]
    with sync_playwright() as pw:
        br=pw.chromium.launch()
        def W(sec): br.contexts[0].pages[0].wait_for_timeout(int(sec*1000))
        def poll(fn,sec=4):
            for _ in range(int(sec*5)):
                if fn(): return True
                W(.2)
            return False
        def newpage(w=1100,h=900,mobile=False):
            c=br.new_context(viewport={'width':w,'height':h},locale='ar-EG',is_mobile=mobile,has_touch=mobile);p=c.new_page()
            p.on('pageerror',lambda e:errs.append('pageerror: '+str(e)))
            p.on('dialog',lambda d:(dialogs.append(d.message),d.accept()));return p
        def txt(p,t,to=4000):
            try: p.wait_for_selector(f'text={t}',timeout=to);return True
            except Exception: return False
        CSSV=lambda p,sel,k:p.evaluate(f"getComputedStyle(document.querySelector('{sel}')).getPropertyValue('{k}').trim()")
        ROOTV=lambda p,k:p.evaluate(f"getComputedStyle(document.documentElement).getPropertyValue('{k}').trim()")
        def snap(p):
            return p.evaluate("""()=>{const o={};for(const s of ['body','.pill','.hero','button','input','.card']){const e=document.querySelector(s);if(!e)continue;const c=getComputedStyle(e);o[s]=[c.backgroundColor,c.backgroundImage,c.color,c.borderRadius,c.boxShadow,c.fontFamily,c.fontSize]}return o}""")
        # ---------- القالب الأصلي = نفس شكل المنصة الحالي ----------
        g=newpage();g.goto(f'http://127.0.0.1:{PORT}/');g.wait_for_selector('.pill');W(.8);base=snap(g)
        publish('all',blank(base='t01'));g.reload();g.wait_for_selector('.pill');W(.8);after=snap(g)
        ok('القالب "الأصلي" المنشور = نفس الأنماط الفعلية بدون أي قالب (جسر التوكنز ما غيّرش حاجة)',base==after and len(base)>=4,[k for k in base if base[k]!=after.get(k)])
        ok('الصفحة بتستخدم متغيرات التصميم (ds style موجود)',g.evaluate("!!document.getElementById('ds')"))
        api('POST','/admin/studio/reset',AT,{'scope':'all'})
        # ---------- المدير: الاستوديو ----------
        a=newpage();a.goto(f'http://127.0.0.1:{PORT}/#admin');a.fill('#ph','admin');a.fill('#pw','adminpass99');a.click('button:has-text("دخول")');txt(a,'Design Studio')
        a.click('button:text-is("Design Studio")');a.wait_for_load_state('networkidle');W(1.2)
        ok('تبويب Design Studio: 24 قالب + معاينة حية + Theme Mixer + Color Studio',a.locator('.ds-tp').count()==24 and a.locator('.ds-prev').count()==1 and txt(a,'Theme Mixer') and txt(a,'Color Studio'),a.locator('.ds-tp').count())
        PRV=lambda k:CSSV(a,'.ds-prev',k)
        a.locator('.ds-tp:has-text("Manssati Global") button:text-is("اعتماد")').click();W(.8)
        ok('اعتماد قالب → المعاينة اتغيّرت للونه الحقيقي',PRV('--pr')==TPL['t03']['dark']['--pr'],[PRV('--pr'),TPL['t03']['dark']['--pr']])
        a.locator('label:has-text("الشريط الجانبي") select').select_option('t06');W(.8)
        ok('Theme Mixer: الشريط الجانبي من قالب تاني والباقي لسه من الأساسي',PRV('--ds-sb-bg')==TPL['t06']['dark']['--ds-sb-bg'] and PRV('--pr')==TPL['t03']['dark']['--pr'],[PRV('--ds-sb-bg')])
        a.fill('#dsh','#ff3366');a.press('#dsh','Tab');W(.8);ok('Color Studio: HEX',PRV('--pr')=='#ff3366' and a.input_value('#dsr')=='255' and a.input_value('#dsg')=='51')
        a.fill('#dsr','0');a.fill('#dsg','128');a.fill('#dsb','255');a.click('button:text-is("تطبيق RGB")');W(.8);ok('Color Studio: RGB',PRV('--pr')=='rgba(0,128,255,1)',PRV('--pr'))
        a.fill('#dsH','160');a.fill('#dsS','80');a.fill('#dsL','40');a.click('button:text-is("تطبيق HSL")');W(.8);ok('Color Studio: HSL',PRV('--pr').startswith('hsla(160,80%,40%'),PRV('--pr'))
        a.locator('input[type=range][id=dsa]').evaluate("e=>{e.value=50;e.dispatchEvent(new Event('change'))}");W(.8);ok('Color Studio: شفافية 50%','0.5)' in PRV('--pr') or ',.5)' in PRV('--pr'),PRV('--pr'))
        a.locator('.ds-sw button[title="تدرج / Overlay الخلفية"]').click();W(.4);a.click('button:text-is("طبقة تعتيم Overlay")');W(.8);ok('Overlay على الخلفية',('rgba(0,0,0,.45)' in PRV('--ds-bg-img')),PRV('--ds-bg-img'))
        a.fill('#dg1','#ff0000') if False else None
        a.click('button:text-is("تطبيق التدرج")');W(.8);ok('Gradient builder',PRV('--ds-bg-img').startswith('linear-gradient(135deg'),PRV('--ds-bg-img'))
        a.locator('.ds-sw button[title="اللون الأساسي"]').click();W(.3);a.fill('#dsh','#0080ff');a.press('#dsh','Tab');W(.5)
        # تباين
        a.locator('.ds-sw button[title="النص"]').click();W(.3);a.fill('#dsh','#0b0f18');a.press('#dsh','Tab');W(1)
        ok('تباين ضعيف: رسالة مشكلة + زر النشر متعطّل',txt(a,'تباين ضعيف جدًا') and a.locator('button:text-is("نشر")').is_disabled())
        a.screenshot(path=SH+'/studio_admin.png',full_page=True)
        a.click('button:text-is("↩ تراجع")');W(1);ok('التراجع (Undo) رجّع اللون والنشر اتفتح',a.locator('button:text-is("نشر")').is_enabled() and txt(a,'التصميم صالح للنشر'))
        a.click('button:text-is("↪ إعادة")');W(.8);ok('إعادة (Redo) رجّعت التعديل',a.locator('button:text-is("نشر")').is_disabled());a.click('button:text-is("↩ تراجع")');W(.8)
        a.locator('#dsview').select_option('light');W(.8);ok('التعديل على الوضع الفاتح مستقل',CSSV(a,'.ds-prev','--bg')==TPL['t03']['light']['--bg'],CSSV(a,'.ds-prev','--bg'))
        a.locator('#dsview').select_option('dark');W(.5)
        # معاينة على الموقع كله
        a.click('button:text-is("معاينة على الموقع كله")');W(.8);ok('معاينة على الموقع كله: style مؤقت متضاف',a.evaluate("!!document.getElementById('ds-live')"))
        a.click('button:text-is("الإدارة المالية")');W(.8);ok('الخروج من التبويب بيشيل المعاينة المؤقتة',not a.evaluate("!!document.getElementById('ds-live')"))
        a.click('button:text-is("Design Studio")');W(1.5)
        # نشر موحّد (مسودة المدير ما اتحفظتش بعد التبويب: نعيد الاعتماد)
        a.locator('.ds-tp:has-text("Manssati Global") button:text-is("اعتماد")').click();W(.6);a.locator('#dsmode').select_option('dark');W(.6)
        d0=len(dialogs);a.click('button:text-is("نشر")');W(1.5);ok('النشر للكل من الواجهة',any('اتنشر' in d for d in dialogs[d0:]) and api('GET','/theme')['css'].find('--pr:'+TPL['t03']['dark']['--pr'])>0,dialogs[d0:])
        ok('المدير نفسه شاف التصميم فورًا',ROOTV(a,'--pr')==TPL['t03']['dark']['--pr'],ROOTV(a,'--pr'))
        a.click('button:text-is("سجل الإصدارات")');W(.8);ok('سجل الإصدارات ظاهر وفيه استعادة',txt(a,'سجل الإصدارات') and a.locator('button:text-is("استعادة")').count()>=2)
        # ---------- نطاق الطالب ----------
        a.click('button:has-text("الطالب")>>nth=0');W(1)
        a.locator('.ds-tp:has-text("نيون سايبر") button:text-is("اعتماد")').click();W(.6);a.locator('#dsmode').select_option('light');W(.6);d0=len(dialogs);a.click('button:text-is("نشر")');W(1.5)
        ok('نشر تصميم مستقل للطالب',api('GET','/theme?role=student')['scope']=='student' and api('GET','/theme?role=teacher')['scope']=='all',api('GET','/theme?role=student')['scope'])
        a.screenshot(path=SH+'/studio_after_publish.png',full_page=False)
        # ---------- الطالب يشوف التصميم ----------
        s=newpage();s.goto(f'http://127.0.0.1:{PORT}/#login');s.fill('#ph','01011110000');s.fill('#pw','secret12');s.click('button:has-text("دخول")');txt(s,'أهلا')
        W(1);ok('الطالب: وضع فاتح + ألوان قالب النيون',s.evaluate("document.documentElement.dataset.theme")=='light' and ROOTV(s,'--pr')==TPL['t13']['light']['--pr'],[ROOTV(s,'--pr'),TPL['t13']['light']['--pr']])
        ok('الطالب: الهيدر خد التدرج من القالب',s.evaluate("(()=>{const e=document.querySelector('.bar');return !!e&&getComputedStyle(e).backgroundImage.includes('linear-gradient')})()"))
        # امتحان كامل تحت التصميم
        s.evaluate(f'showC({C})');txt(s,'اختبار التركيز');s.click('button:text-is("ابدأ الامتحان")');s.wait_for_selector('.xp')
        xpbg=s.evaluate("getComputedStyle(document.querySelector('.xp')).getPropertyValue('--xp-bg').trim()");ok('الكويز والامتحان خد ألوان القالب (--xp-bg)',xpbg==TPL['t13']['light']['--ds-xp-bg'],[xpbg,TPL['t13']['light']['--ds-xp-bg']])
        s.locator('.xp-a').first.click();W(.3);s.click('button:text-is("السؤال التالي")');W(.3)
        ok('الامتحان شغّال تحت التصميم (ألوان الحالات لسه صح)',s.locator('.xp-n').nth(0).evaluate('e=>getComputedStyle(e).backgroundColor')==rgb(TPL['t13']['light']['--ds-xp-done']),s.locator('.xp-n').nth(0).evaluate('e=>getComputedStyle(e).backgroundColor'))
        s.screenshot(path=SH+'/studio_student_exam.png')
        # خروج ودخول: التصميم بيفضل
        s.evaluate('out()');W(1);ok('بعد تسجيل الخروج: الزائر على التصميم الموحّد (مش الطالب)',ROOTV(s,'--pr')==TPL['t03']['dark']['--pr'],ROOTV(s,'--pr'))
        s.goto(f'http://127.0.0.1:{PORT}/#login');s.fill('#ph','01011110000');s.fill('#pw','secret12');s.click('button:has-text("دخول")');W(1.5)
        ok('بعد الدخول تاني: تصميم الطالب راجع',ROOTV(s,'--pr')==TPL['t13']['light']['--pr'])
        # ---------- 6 قوالب: مفيش وظيفة بتتعطل + مفيش سكرول أفقي على الموبايل ----------
        api('POST','/admin/studio/reset',AT,{'scope':'student'})
        for tid in ['t02','t05','t10','t13','t22','t24']:
            publish('all',blank(base=tid))
            for mob,(w,h) in [(False,(1100,900)),(True,(390,844))]:
                p=newpage(w,h,mob);n0=len(errs)
                p.goto(f'http://127.0.0.1:{PORT}/#login');p.fill('#ph','01011110000');p.fill('#pw','secret12');p.click('button:has-text("دخول")');W(1)
                p.evaluate(f'showC({C})');txt(p,'اختبار التركيز');p.click('button:text-is("استكمال"), button:text-is("ابدأ الامتحان")');p.wait_for_selector('.xp')
                p.locator('.xp-a').first.click();p.click('button:text-is("السؤال التالي")');W(.2);p.evaluate("zoomImg&&0")
                p.evaluate('nav("payst")');txt(p,'حالة مدفوعاتي');W(.3)
                over=p.evaluate('document.documentElement.scrollWidth>document.documentElement.clientWidth')
                ok(f'قالب {tid} ({"موبايل" if mob else "كمبيوتر"}): دخول + كورس + امتحان + مدفوعات شغّالين، من غير سكرول أفقي أو أخطاء',not over and len(errs)==n0 and ROOTV(p,'--pr')==TPL[tid]['dark' if p.evaluate("document.documentElement.dataset.theme")!='light' else 'light']['--pr'],[tid,over,errs[n0:]])
                p.context.close()
        ok('مفيش أخطاء JavaScript في أي صفحة',not [e for e in errs if 'ERR_NAME' not in e],errs[:3])
        br.close()
finally: srv.kill()
print('FAILURES',fails) if fails else print('ALL PASS');sys.exit(1 if fails else 0)
