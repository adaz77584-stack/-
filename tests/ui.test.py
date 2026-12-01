# اختبار الواجهة بمتصفح حقيقي:  python3 tests/ui.test.py   (محتاج playwright + chromium)
import subprocess,os,json,time,urllib.request,sys
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));PORT=3160;B=f'http://127.0.0.1:{PORT}/api';SH=os.environ.get('SHOTS','/tmp/shots');os.makedirs(SH,exist_ok=True)
for f in ['/tmp/ui.db','/tmp/ui.db-wal','/tmp/ui.db-shm','/tmp/ui.db.key']:
    try: os.remove(f)
    except FileNotFoundError: pass
srv=subprocess.Popen(['node','server.js'],cwd=ROOT,env={**os.environ,'PORT':str(PORT),'DB_FILE':'/tmp/ui.db','ADMIN_PASS':'adminpass99','DEMO_FAWRY':'1','RATE_LIMIT':'100000'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);time.sleep(1.5)
fails=0
def ok(n,c,x=''):
    global fails
    print('PASS' if c else 'FAIL',n,'' if c else str(x)[:200]);fails+= 0 if c else 1
def api(m,p,t=None,b=None):
    r=urllib.request.Request(B+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'content-type':'application/json',**({'authorization':'Bearer '+t} if t else {})})
    try: return json.loads(urllib.request.urlopen(r).read() or b'{}')
    except urllib.error.HTTPError as e: return {'_s':e.code,**json.loads(e.read() or b'{}')}
try:
    AT=api('POST','/login',None,{'role':'admin','user':'admin','pass':'adminpass99'})['token']
    PL=api('POST','/admin/plans',AT,{'name':'الأساسية','price':300,'max_students':5,'phone':'01099998888','features':['ميزة أ','ميزة ب']})['id']
    SUB=api('POST','/admin/teachers',AT,{'name':'مدرس الاشتراك','subject':'فيزياء','contract':'subscription','phone':'01012345678'})
    PCT=api('POST','/admin/teachers',AT,{'name':'مدرس النسبة','subject':'كيمياء','pct':20})
    tt=lambda t: api('POST','/login',None,{'role':'teacher','slug':t['slug'],'pass':t['pass']})['token']
    ST,PT=tt(SUB),tt(PCT)
    api('POST',f'/admin/teachers/{SUB["id"]}/plan/grant',AT,{'kind':'plan','plan_id':PL})
    CS=api('POST','/courses',ST,{'grade':'تالتة ثانوي','title':'كورس الاشتراك','price':100})['id']
    CP=api('POST','/courses',PT,{'grade':'تالتة ثانوي','title':'كورس النسبة','price':100})['id']
    api('POST','/admin/site-base',AT,{'base':'edu.test'});api('POST','/teacher/site/handle',ST,{'handle':'sam'})
    r=api('POST','/register',None,{'name':'طالب تجربة اختبار واجهة','phone':'01011110000','nid':'12345678901234','pass':'secret12','grade':'تالتة ثانوي'});assert not r.get('error'),r
    for s in api('GET','/admin/students?status=pending',AT)['rows']: api('POST',f'/admin/students/{s["id"]}/status',AT,{'status':'approved'})
    errs=[];dialogs=[];br=None
    def poll(fn,sec=4):
        for _ in range(int(sec*5)):
            if fn(): return True
            W(.2)
        return False
    def W(sec):
        c=br.contexts[0];c.pages[0].wait_for_timeout(int(sec*1000))
    with sync_playwright() as pw:
        br=pw.chromium.launch(args=['--host-resolver-rules=MAP *.edu.test 127.0.0.1'])
        def newpage(w=420,h=900):
            c=br.new_context(viewport={'width':w,'height':h},locale='ar-EG');p=c.new_page()
            p.on('pageerror',lambda e:errs.append('pageerror: '+str(e)));p.on('console',lambda m:errs.append('console: '+m.text) if m.type=='error' else None)
            p.on('dialog',lambda d:(dialogs.append(d.message),d.accept('2' if d.type=='prompt' else None)));return p
        def txt(p,t,to=4000):
            try: p.wait_for_selector(f'text={t}',timeout=to);return True
            except Exception: return False
        # ---------- المدير ----------
        a=newpage(900,1000);a.goto(f'http://127.0.0.1:{PORT}/#admin');a.fill('#ph','admin');a.fill('#pw','adminpass99');a.click('button:has-text("دخول")')
        ok('المدير دخل ويشوف التبويبات الجديدة',all(txt(a,t) for t in ['خطط الاشتراك','اشتراكات المدرسين','الدومينات','البنية والخدمات','التنبيهات']))
        a.click('button:text-is("خطط الاشتراك")');a.wait_for_load_state('networkidle');W(1.2);ok('تبويب الخطط: الخطة الموجودة ظاهرة',txt(a,'الأساسية'))
        a.fill('#pn','خطة المتقدمة');a.fill('#pp','900');a.fill('#pm2','50');a.fill('#pph','01011112222');a.fill('#pft','ميزة 1\nميزة 2');a.click('button:has-text("إنشاء")')
        ok('إنشاء خطة من الواجهة',txt(a,'خطة المتقدمة'));a.screenshot(path=SH+'/admin_plans.png')
        ok('الخطة اتسجلت في الخادم بالميزات',any(p['name']=='خطة المتقدمة' and len(p['features'])==2 and p['max_students']==50 for p in api('GET','/admin/plans',AT)['rows']))
        a.click('button:text-is("المدرسين")');a.wait_for_load_state('networkidle');W(1.2);a.select_option('#tk','subscription');a.fill('#tn','مدرس جديد اشتراك');a.fill('#ts','أحياء');a.fill('#tph','01055556666');a.click('button:has-text("إنشاء حساب")')
        ok('إنشاء مدرس بنظام الاشتراك من الواجهة (متأكد من الخادم)',poll(lambda:any(t['name']=='مدرس جديد اشتراك' and t['contract']=='subscription' and t['phone']=='01055556666' for t in api('GET','/teachers?limit=50',AT)['rows'])) and txt(a,'مدرس جديد اشتراك'));W(1)
        ok('مدرس النسبة عنده أزرار الإذن وللاشتراك لأ',txt(a,'فوري خاص') and a.locator('button:has-text("فوري خاص")').count()==1,a.locator('button:has-text("فوري خاص")').count())
        a.click('button:has-text("فوري خاص")');W(.8);ok('زر الإذن اشتغل (محفوظ في الخادم)',poll(lambda:any(t['can_fawry']==1 for t in api('GET','/teachers?limit=50',AT)['rows'] if t['id']==PCT['id'])))
        a.click('button:text-is("اشتراكات المدرسين")');a.wait_for_load_state('networkidle');W(1.2);ok('تبويب اشتراكات المدرسين: حالة المدرس وحد الطلاب',txt(a,'0/5 طالب') or txt(a,'0/5'));a.screenshot(path=SH+'/admin_tsub.png')
        a.click('button:text-is("الدومينات")');a.wait_for_load_state('networkidle');W(1.2);ok('تبويب الدومينات',txt(a,'دومين المنصة الرئيسي') and a.input_value('#sbs')=='edu.test')
        a.fill('#pdm','manssati.example.com');a.click('button:has-text("إضافة")');ok('إضافة دومين المنصة بيظهر سجل TXT',txt(a,'_manssati-verify.manssati.example.com'))
        a.click('button:text-is("البنية والخدمات")');a.wait_for_load_state('networkidle');W(1.2);a.select_option('#ik','server');a.fill('#ip','VPS تجربة');a.fill('#ie','127.0.0.1:1');a.fill('#iq','100');a.fill('#iu','90');a.fill('#iun','GB');a.click('button:has-text("إضافة")')
        ok('إضافة خدمة بنية تحتية',txt(a,'VPS تجربة'));a.click('button:has-text("اختبار الاتصال")');ok('اختبار الاتصال الفاشل بيظهر 🔴',txt(a,'🔴 فيه مشكلة'));ok('الاستهلاك 90% ظاهر',txt(a,'90%'));a.screenshot(path=SH+'/admin_infra.png')
        a.click('button:text-is("التنبيهات")');a.wait_for_load_state('networkidle');W(1.2);ok('تنبيه استهلاك البنية ظاهر',txt(a,'80%'))
        # ---------- مدرس الاشتراك ----------
        t=newpage();t.goto(f'http://127.0.0.1:{PORT}/#t-{SUB["slug"]}');t.fill('#pw',SUB['pass']);t.click('button:has-text("دخول")')
        ok('مدرس الاشتراك: لوحة اشتراكي والخطط وفوري وموقعي',all(txt(t,x) for x in ['اشتراكي في المنصة','خطط الاشتراك المتاحة','ربط فوري الخاص بيك','موقعي']))
        ok('رقم المدير بيظهر للمدرس',txt(t,'01099998888'));t.screenshot(path=SH+'/teacher_sub.png',full_page=True)
        t.locator('button:has-text("تجديد")').first.click();ok('طلب الدفع بيظهر الرقم المرجعي',txt(t,'DEMO'))
        n0=len(dialogs);t.click('button:has-text("تحقق من الدفع")');W(1.5);ok('التحقق من الدفع نجح',any('تم تأكيد الدفع' in d for d in dialogs[n0:]),dialogs[n0:]);print('  history:',[ (h['kind'],h['status']) for h in api('GET','/teacher/plan',ST)['history']])
        t.fill('#tfc','M1');t.fill('#tfk','secretkey');t.fill('#tfb','https://atfawry.fawrystaging.com');t.check('#tfe');t.click('button:has-text("حفظ")>>nth=1')
        W(.8);ok('فوري المدرس اتحفظ، ومفتاحه ما بيرجعش للصفحة',txt(t,'لسه ما اتجربش بمعاملة حقيقية') and 'secretkey' not in t.content())
        # ---------- مدرس النسبة ----------
        pp=newpage();pp.goto(f'http://127.0.0.1:{PORT}/#t-{PCT["slug"]}');pp.fill('#pw',PCT['pass']);pp.click('button:has-text("دخول")')
        ok('مدرس النسبة: بيشوف عقد النسبة ومش بيشوف الخطط',txt(pp,'عقدك: نسبة من كل طالب') and pp.locator('text=خطط الاشتراك المتاحة').count()==0)
        ok('مدرس النسبة (بعد إذن فوري): فورم فوري ظاهر، ودومين لسه محتاج إذن',txt(pp,'ربط فوري الخاص بيك') and txt(pp,'ربط دومين خاص بيك محتاج إذن'))
        # ---------- زائر على دومين المدرس ----------
        v=newpage();v.goto(f'http://sam.edu.test:{PORT}/');ok('دومين المدرس الفرعي: اسم المدرس',txt(v,'مدرس الاشتراك'))
        ok('عرض كورسات المدرس بس',txt(v,'كورس الاشتراك') and v.locator('text=كورس النسبة').count()==0);v.screenshot(path=SH+'/visitor_site.png')
        d=newpage();d.goto(f'http://127.0.0.1:{PORT}/');ok('الدومين الرئيسي: كورسات الاتنين',txt(d,'كورس الاشتراك') and txt(d,'كورس النسبة'))
        # ---------- طالب: صفحة الدفع ----------
        s=newpage();s.goto(f'http://127.0.0.1:{PORT}/#login');s.fill('#ph','01011110000');s.fill('#pw','secret12');s.click('button:has-text("دخول")');W(1)
        s.screenshot(path=SH+'/student_after_login.png');print('  STUDENT BODY:',s.inner_text('body')[:250].replace(chr(10),' | '));s.evaluate(f'showC({CS})');W(1);s.screenshot(path=SH+'/student_course.png');print('  AFTER showC:',s.inner_text('body')[:250].replace(chr(10),' | '));ok('صفحة كورس مدرس الاشتراك',txt(s,'كورس الاشتراك'))
        s.locator('button:has-text("الاشتراك في الكورس")').first.click();W(.5)
        opts=s.locator('#pm option').all_inner_texts();ok('مدرس الاشتراك: طريقة الدفع فوري فقط (مفيش محفظة)',len(opts)==1 and 'Fawry' in opts[0],opts)
        s.evaluate(f'showC({CP})');s.locator('button:has-text("الاشتراك في الكورس")').first.click();W(.5)
        opts=s.locator('#pm option').all_inner_texts();ok('مدرس النسبة: المحفظة متاحة',any('المحفظة' in o for o in opts),opts)
        # ---------- التقييم: مدرس يبني امتحان بصورة، وطالب يحلّه ----------
        import base64
        open('/tmp/q.png','wb').write(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='))
        stu=api('POST','/login',None,{'role':'student','phone':'01011110000','pass':'secret12'})['token'];pr=api('POST','/pay',stu,{'cid':CP,'method':'f'});api('POST','/pay/check',stu,{'ref':pr['ref']})
        pp.goto(f'http://127.0.0.1:{PORT}/#t-{PCT["slug"]}');pp.reload();W(1.5)
        ok('المدرس: كارت الامتحانات ظاهر',txt(pp,'📝 الامتحانات'))
        pp.fill('#xt','امتحان من الواجهة');pp.fill('#xtg','10');pp.fill('#xpg','5');pp.click('button[onclick="exCreate()"]')
        ok('المحرر اتفتح بعد إنشاء الامتحان',txt(pp,'إضافة سؤال'))
        pp.fill('textarea >> nth=0','ما هي عاصمة مصر؟');pp.set_input_files('input[type=file] >> nth=0','/tmp/q.png')
        ok('رفع صورة السؤال: بيتعرض معاينة والنص ما اتمسحش',pp.wait_for_selector('img[src^="/xf/"]',timeout=5000) is not None and pp.input_value('textarea >> nth=0')=='ما هي عاصمة مصر؟')
        for i,c in enumerate(['الإسكندرية','القاهرة','الجيزة','أسوان']): pp.fill(f'input[placeholder="نص الاختيار"] >> nth={i}',c)
        pp.check('input[name=cr] >> nth=1');pp.click('button:text-is("إضافة السؤال")');ok('السؤال الاختياري اتضاف',txt(pp,'الإجابة') or txt(pp,'✓ الصحيحة'))
        eid=api('GET','/teacher/exams',PT)['rows'][0]['id'];fx=api('GET',f'/exams/{eid}/full',PT)
        ok('الخادم: السؤال فيه صورة أصلية والإجابة الصحيحة = الثانية',bool(fx['questions'][0]['img_key']) and fx['questions'][0]['correct']==1 and fx['questions'][0]['choices'][1]['text']=='القاهرة',fx['questions'])
        pp.select_option('select >> nth=0','essay');W(.3);pp.fill('textarea >> nth=0','اكتب اسم الكوكب');pp.fill('textarea >> nth=1','الأرض');pp.click('button:text-is("إضافة السؤال")');ok('السؤال المقالي اتضاف',txt(pp,'مقالي'));pp.screenshot(path=SH+'/exam_editor.png',full_page=True)
        pp.click('button:text-is("نشر")');ok('النشر',txt(pp,'منشور'))
        api('POST',f'/exams/{eid}/questions',PT,{'type':'mcq','text':'ما لون السماء؟','choices':[{'text':'أزرق'},{'text':'أخضر'}],'correct':0})
        s2=newpage(1100,900);s2.goto(f'http://127.0.0.1:{PORT}/#login');s2.fill('#ph','01011110000');s2.fill('#pw','secret12');s2.click('button:has-text("دخول")');W(1)
        s2.evaluate(f'showC({CP})');ok('الطالب: الامتحان ظاهر في صفحة الكورس',txt(s2,'امتحان من الواجهة'))
        s2.click('button:text-is("ابدأ الامتحان")');ok('المشغّل: نص السؤال وصورته',txt(s2,'ما هي عاصمة مصر؟') and s2.locator('img.xq').count()>=1)
        bg=lambda sel,k=0: s2.locator(sel).nth(k).evaluate('e=>getComputedStyle(e).backgroundColor')
        GRAY,YEL,ORG,BLU='rgb(229, 231, 235)','rgb(250, 204, 21)','rgb(251, 146, 60)','rgb(47, 109, 246)';cell=lambda k:bg('.xp-grid .xp-n',k)
        ok('الشكل المعتمد: لوحة داكنة بإطار بنفسجي + عنوان + شبكة أسئلة + زر إنهاء',s2.locator('.xp').count()==1 and bg('.xp')=='rgb(8, 8, 15)' and s2.locator('.xp-grid .xp-n').count()==3 and s2.locator('.xp-finish').inner_text()=='انهاء الاختبار' and 'امتحان من الواجهة' in s2.locator('.xp-badge').inner_text())
        ok('البداية: السؤال الحالي أصفر والباقي رمادي',cell(0)==YEL and cell(1)==GRAY and cell(2)==GRAY,[cell(0),cell(1),cell(2)])
        ok('إحصائيات: الدرجة 10 • الأسئلة 3 • مفتوح 1 • غير محلول 3 • محلول 0',s2.locator('.xp-stat b').all_inner_texts()==['10','3','1','3','0'],s2.locator('.xp-stat b').all_inner_texts())
        ok('مربعات الإحصائيات: مفتوح أصفر، غير محلول أحمر',s2.locator('.xp-stat.y b').evaluate('e=>getComputedStyle(e).backgroundColor')==YEL and s2.locator('.xp-stat.r b').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(239, 68, 68)')
        s2.screenshot(path=SH+'/exam_player.png');s2.click('img.xq');ok('تكبير الصورة',txt(s2,'إغلاق'));s2.click('#zx')
        qimg=s2.locator('.xp-q-visual').bounding_box();qans=s2.locator('.xp-q-response').bounding_box();nav=s2.locator('.xp-grid').bounding_box();stats=s2.locator('.xp-stats').bounding_box()
        ok('الامتحان: الصورة في العمود الأيسر والاختيارات في الأيمن',qimg['x']<qans['x'],[qimg,qans])
        ok('الامتحان: أرقام الأسئلة في أعلى الجهة اليمنى والإحصائيات يسارها',nav['x']>stats['x'],[nav,stats])
        ok('الصورة أصغر من عرض متوسط مع بقاء نافذة التكبير',s2.locator('img.xq').evaluate('e=>e.getBoundingClientRect().width')<=320)
        s2.click('button:text-is("استكمال لاحقًا")');W(1)
        ok('استكمال لاحقًا يحفظ المحاولة ويرجع للكورس',txt(s2,'استكمال'))
        s2.click('button:text-is("استكمال")');W(1)
        ok('استكمال الاختبار يعيد فتح نفس المحاولة',s2.locator('.exam-play').count()==1 and s2.locator('button:text-is("استكمال لاحقًا")').count()==1)
        labs=s2.locator('.xp-a .ltr').all_inner_texts();ok('تسميات الاختيارات أ ب ج د (مادة عربي) في دواير سودا',labs==['أ','ب','ج','د'] and s2.locator('.xp-a .ltr').first.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(0, 0, 0)',labs)
        s2.click('button:text-is("السؤال التالي")');W(.3)
        ok('اتفتح سؤال 2 وسبت سؤال 1 من غير حل → سؤال 1 برتقالي وسؤال 2 أصفر',cell(0)==ORG and cell(1)==YEL and s2.locator('.xp-stat b').all_inner_texts()[2]=='2',[cell(0),cell(1)])
        s2.fill('textarea','الارض');W(.3)
        ok('كتب إجابة سؤال 2 → أزرق فورًا (من غير ما يفقد المؤشر) والإحصائيات اتحدّثت',cell(1)==BLU and s2.locator('.xp-stat b').all_inner_texts()[3:]==['2','1'] and s2.locator('textarea').input_value()=='الارض')
        ok('زر الإملاء الصوتي موجود للمقالي',s2.locator('.xp-mic').count()==1)
        s2.click('button:text-is("السؤال التالي")');W(.3);ok('سؤال 3 أصفر وسؤال 2 فضل أزرق وسؤال 1 لسه برتقالي',cell(2)==YEL and cell(1)==BLU and cell(0)==ORG,[cell(0),cell(1),cell(2)])
        s2.locator('.xp-grid .xp-n').nth(0).click();W(.3);ok('الرجوع لسؤال 1 من الشبكة: بيتظلّل بإطار',s2.locator('.xp-n.cur').inner_text()=='1')
        s2.locator('.xp-a:has-text("القاهرة")').click();W(.3)
        ok('اختار إجابة سؤال 1 → أزرق، والإجابة المختارة بلون الأزرق الغامق',cell(0)==BLU and s2.locator('.xp-a.sel').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(43, 36, 255)')
        s2.screenshot(path=SH+'/exam_player_answered.png')
        s2.click('.xp-finish');W(1)
        txt(s2,'ناجح');s2.screenshot(path=SH+'/exam_result.png',full_page=True);mine=api('GET',f'/exams/{eid}/my',stu)['attempts']
        ok('النتيجة في الخادم: 7.5 من 10 وناجح (سؤال 3 اتسابت من غير حل، المقالي "الارض" = "الأرض" بعد توحيد الهمزة)',len(mine)==1 and mine[0]['score']==7.5 and mine[0]['passed'] is True,mine)
        ok('النتيجة معروضة في الواجهة "7.5 من 10"','7.5 من 10' in ' '.join(s2.inner_text('body').split()),' '.join(s2.inner_text('body').split())[:150])
        pp.click('button:text-is("رجوع")');W(1);pp.locator('button:text-is("الترتيب")').first.click();ok('المدرس: الترتيب بيعرض الطالب بمركز 1',txt(pp,'طالب تجربة اختبار واجهة') and txt(pp,'أول 10'))
        # ---------- انتهاء الكورس وتجديده من الواجهة ----------
        import sqlite3,datetime
        pp.click('button:text-is("رجوع")');W(1);pp.reload();W(1.5)
        pp.fill('#cn','كورس بتاريخ انتهاء');pp.fill('#cp','50');n0=len(api('GET','/courses?mine=1',PT)['rows']);d0=len(dialogs)
        pp.click('button[onclick^="addC("]');W(.8)
        ok('إنشاء كورس من غير تاريخ انتهاء مرفوض في الواجهة',any('حدد تاريخ انتهاء' in d for d in dialogs[d0:]) and len(api('GET','/courses?mine=1',PT)['rows'])==n0,dialogs[d0:])
        fut=(datetime.date.today()+datetime.timedelta(days=40)).isoformat();pp.fill('#ced',fut);pp.click('button[onclick^="addC("]')
        ok('إنشاء كورس بتاريخ انتهاء: كارت الانتهاء ظاهر',txt(pp,'ينتهي الكورس'))
        nc=[c for c in api('GET','/courses?mine=1',PT)['rows'] if c['title']=='كورس بتاريخ انتهاء'][0];ok('التاريخ اتحفظ في الخادم',nc['ends_at'] and nc['ends_at']>0,nc)
        pr2=api('POST','/pay',stu,{'cid':nc['id'],'method':'f'});api('POST','/pay/check',stu,{'ref':pr2['ref']})
        c_=sqlite3.connect('/tmp/ui.db',timeout=5);c_.execute('update courses set ends_at=? where id=?',(int(time.time()*1000)-1000,nc['id']));c_.commit();c_.close()
        s2.evaluate(f'showC({nc["id"]})');ok('الطالب: لافتة "الكورس انتهى"',txt(s2,'الكورس انتهى'))
        pp.evaluate(f'showC({nc["id"]})');ok('المدرس: زر تجديد الكورس ظاهر',txt(pp,'تجديد الكورس'))
        pp.fill('#rnd',(datetime.date.today()+datetime.timedelta(days=200)).isoformat());pp.click('button:text-is("تجديد الكورس")');W(1)
        ok('التجديد اتحفظ في الخادم',api('GET','/courses?mine=1',PT)['rows'][0] is not None and [c for c in api('GET','/courses?mine=1',PT)['rows'] if c['id']==nc['id']][0]['ends_at']>time.time()*1000+190*864e5)
        s2.evaluate(f'showC({nc["id"]})');W(1);ok('بعد التجديد: الطالب مشترك والكورس مفتوح من تاني',s2.locator('text=الكورس انتهى').count()==0 and api('GET','/course/'+str(nc['id']),stu)['course']['subscribed'] is True)
        # ---------- حالة المدفوعات للطالب + الإدارة المالية للمدير ----------
        po=api('POST','/pay',stu,{'cid':CS,'method':'f'})
        s2.evaluate("nav('payst')");ok('الطالب: صفحة حالة المدفوعات',txt(s2,'حالة مدفوعاتي'))
        ok('بتعرض الدفعات المؤكدة وزر دخول الكورس وسياسة الاسترداد',txt(s2,'تم الدفع بنجاح') and txt(s2,'دخول الكورس') and txt(s2,'سياسة الاسترداد'))
        ok('الدفعة المعلّقة: الرقم المرجعي ورسالة "فوري هتأكد"',txt(s2,po['fref']) and txt(s2,'في انتظار الدفع') and txt(s2,'الكورس هيتفعّل لوحده'))
        s2.screenshot(path=SH+'/student_payments.png',full_page=True)
        a.click('button:text-is("الإدارة المالية")');a.wait_for_load_state('networkidle');W(1.5)
        ok('المدير: الإدارة المالية + إعدادات البوابة + سياسة الاسترداد',txt(a,'الإدارة المالية') and txt(a,'Payment Gateway Settings') and '/api/webhooks/fawry' in a.content() and a.input_value('#gwe')=='10',a.input_value('#gwe'))
        a.fill('#gwe','7');a.click('button:text-is("حفظ")>>nth=0');W(1.2)
        ok('تغيير صلاحية رقم الدفع من الواجهة محفوظ في الخادم',api('GET','/admin/gateway',AT)['expiry_days']==7)
        d0=len(dialogs);a.click('button:text-is("اختبار الاتصال")');W(1.2);ok('اختبار الاتصال بدون فوري مفعّل: رسالة واضحة بتقول يضبط الأول',any('فوري مش مفعّل' in d for d in dialogs[d0:]),dialogs[d0:])
        ok('جدول العمليات بيعرض مدفوعات',a.locator('table tr').count()>3 and txt(a,'كل العمليات'))
        a.screenshot(path=SH+'/admin_finance.png',full_page=True)
        with a.expect_download() as dl: a.click('button:text-is("تصدير CSV")')
        csvp=dl.value.path();csv=open(csvp,encoding='utf-8-sig').read();ok('تصدير CSV: ملف حقيقي بعناوين الأعمدة والصفوف',csv.startswith('"رقم العملية","الطالب"') and csv.count(chr(10))>=2,csv[:80])
        real=[e for e in errs if 'ERR_NAME_NOT_RESOLVED' not in e and 'ERR_INTERNET_DISCONNECTED' not in e and 'untrustworthy' not in e];ok('مفيش أخطاء JavaScript في أي صفحة (بتجاهل تحميل الخطوط الخارجية لو مفيش إنترنت)',not real,real[:5])
        br.close()
finally:
    srv.kill()
print('FAILURES',fails) if fails else print('ALL PASS');sys.exit(1 if fails else 0)
