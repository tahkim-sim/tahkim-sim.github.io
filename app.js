/* منصة التدريب القانوني — المحاكاة التحكيمية — الواجهة */
'use strict';

const sb = supabase.createClient(window.APP_CONFIG.url, window.APP_CONFIG.key, { auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true } });
const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
let ME = null; // { id, email, full_name, role }

// ---------------------------------------------------------------- أدوات عامة
const ROLE_LABEL = {
  claimant_counsel: 'وكيل المدعي', respondent_counsel: 'وكيل المدعى عليه', secretary: 'أمين سر هيئة التحكيم',
  sole_arbitrator: 'محكّم فرد', expert: 'خبير', tribunal_chair: 'رئيس هيئة التحكيم', court: 'المحكمة المختصة'
};
// سلّم الأدوار في خطة الشعبة: st أرقام المراحل وعناوينها، وdays مدة كل مرحلة
const STAGE_TITLES = { 1: 'اتفاق التحكيم', 2: 'طلب التحكيم', 3: 'تشكيل هيئة التحكيم', 4: 'الإجراءات الأولية', 5: 'تبادل المذكرات', 6: 'الجلسات والإثبات', 7: 'المداولة والحكم', 8: 'ما بعد الحكم', 9: 'البطلان والتنفيذ' };
const std = (...nos) => nos.map(no => [no, STAGE_TITLES[no]]);
const PLAN = [
  { seq: 1, role: 'claimant_counsel', st: [...std(1, 2, 3), [5, 'بيان الدعوى']], days: 3, weeks: '1–2' },
  { seq: 2, role: 'respondent_counsel', st: std(1, 2, 3, 4), days: 3, weeks: '3–4' },
  { seq: 3, role: 'secretary', st: [[4, 'الإبلاغ وحساب المدد'], [6, 'محضر الجلسة']], days: 3, weeks: '5' },
  { seq: 4, role: 'sole_arbitrator', st: [[4, 'الإجراءات الأولية'], [5, 'تبادل المذكرات والإثبات'], [7, 'المداولة والحكم']], days: 3, weeks: '6–7' },
  { seq: 5, role: 'expert', st: [[1, 'مهمة الخبير الأولى: قبول المهمة والإفصاح وتحديد النطاق'], [2, 'مهمة الخبير الثانية: تقرير الخبرة']], days: 3, weeks: '8' },
  { seq: 6, role: 'tribunal_chair', st: std(7, 8), days: 5, weeks: '9–10' },
  { seq: 7, role: 'court', st: std(9), days: 5, weeks: '11–12' }
];
// رقم المرحلة المعروض: ترتيبها بين مراحل قضيتها (١، ٢، ٣...) والرقم المخزّن يبقى كما هو
const stPos = (s, all) => (all || []).filter(x => x.assignment_id === s.assignment_id && x.stage_no <= s.stage_no).length || s.stage_no;
const weeksText = p => (p.weeks.includes('–') ? 'الأسبوعان ' : 'الأسبوع ') + p.weeks;
const stagesText = p => p.st.length === 1 ? 'مرحلة واحدة' : p.st.length === 2 ? 'مرحلتان' : `${p.st.length} مراحل`;
const planOf = sq => PLAN.find(p => p.seq === sq);
const DONE = ['approved', 'approved_with_notes', 'failed'];
const STATUS_LABEL = {
  locked: 'مقفلة', open: 'لم تُسلَّم بعد', submitted: 'قيد مراجعة أستاذ المقرر',
  approved: 'مجتازة', approved_with_notes: 'مجتازة مع ملاحظات', returned: 'مطلوب إعادة', failed: 'لم يجتز'
};
const STAFF_STATUS_LABEL = { ...STATUS_LABEL, open: 'لم يسلّم', submitted: 'بانتظار مراجعتك', returned: 'في مهلة الإعادة' };
// مهلة الإعادة الافتراضية: ثلاثة أيام للمراحل الثقيلة، ويومان لغيرها
const resubmitDefault = s => Number(s?.duration_days || 3) >= 5 ? 3 : 2;
const resubmitBadge = s => s?.resubmits ? `<span class="badge b-resub">أُعيدت ${s.resubmits === 1 ? 'مرة' : s.resubmits === 2 ? 'مرتين' : s.resubmits + ' مرات'}</span>` : '';
// نتيجة كل معيار من معايير التقييم: [{ text, met, note }]
const marksHtml = (marks) => (marks || []).length ? `<ul class="marks">${marks.map(c => `<li class="${c.met ? 'met' : 'unmet'}"><span class="mk">${c.met ? '✓' : '✗'}</span><div>${esc(c.text)} <span class="small muted">(${c.met ? 'متحقق' : 'غير متحقق'})</span>${c.note ? `<div class="mk-note">${esc(c.note)}</div>` : ''}</div></li>`).join('')}</ul>` : '';
const DECISION_LABEL = { approved: 'اجتاز المرحلة', approved_with_notes: 'اجتاز المرحلة مع ملاحظات', returned: 'لم يجتز، ويعيد المرحلة' };
// درجة واحدة لكل قضية، تُحفظ عند اعتمادها فقط
const gradeText = a => a.final_score == null ? '' : `${Number(a.final_score)} من ${Number(a.max_score)}`;
const USER_ROLE_LABEL = { supervisor: 'مشرف', instructor: 'أستاذ المقرر', student: 'طالب' };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = html => DOMPurify.sanitize(html || '', { USE_PROFILES: { html: true } });
const badge = (st, labels = STATUS_LABEL) => `<span class="badge b-${esc(st)}">${esc(labels[st] || st)}</span>`;

const fmtH = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtG = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric' });
const fmtT = new Intl.DateTimeFormat('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
function dual(d, withTime = false) {
  if (!d) return '—';
  const x = new Date(d);
  return `${fmtH.format(x)} (${fmtG.format(x)})${withTime ? ' — ' + fmtT.format(x) : ''}`;
}
function lateBy(due, at) {
  if (!due) return '';
  const ms = new Date(at || Date.now()) - new Date(due);
  if (ms <= 0) return '';
  const h = Math.round(ms / 36e5);
  return h < 24 ? `${h} ساعة` : `${Math.round(h / 24)} يوم`;
}

// موعد نهاية المرحلة: آخر دقيقة من اليوم الذي تنتهي فيه المدة
function dueFrom(from, days) { const d = new Date(from); d.setDate(d.getDate() + Number(days || 4)); d.setHours(23, 59, 0, 0); return d; }
// العدّاد التنازلي للمراحل
function arCount(n, one, two, few, many) { return n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`; }
// آخر ظهور بعبارة قصيرة
function agoText(ts) {
  if (!ts) return 'لم يدخل بعد';
  const mi = Math.floor((Date.now() - new Date(ts)) / 6e4), h = Math.floor(mi / 60);
  if (mi < 1) return 'الآن';
  if (h < 1) return 'قبل ' + (mi === 1 ? 'دقيقة' : mi === 2 ? 'دقيقتين' : mi <= 10 ? mi + ' دقائق' : mi + ' دقيقة');
  if (h < 24) return 'قبل ' + (h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? h + ' ساعات' : h + ' ساعة');
  const d = Math.floor(h / 24);
  return d === 1 ? 'أمس' : 'قبل ' + (d === 2 ? 'يومين' : d <= 10 ? d + ' أيام' : d + ' يوماً');
}
const agoDays = ts => ts ? (Date.now() - new Date(ts)) / 864e5 : Infinity;
const seenHtml = ts => `<span class="seen ${agoDays(ts) > 7 ? 'seen-old' : 'muted'}">${agoText(ts)}</span>`;
async function activityOf(secId) {
  try { const r = await q(sb.rpc('section_activity', { p_section: secId })); return r && r.length ? Object.fromEntries(r.map(x => [x.student_id, x])) : null; } catch (e) { return null; }
}
// تسجيل الظهور: مرة كل خمس دقائق على الأكثر
let LAST_TOUCH = 0;
function touchSeen() { if (!ME || Date.now() - LAST_TOUCH < 3e5) return; LAST_TOUCH = Date.now(); sb.rpc('touch_seen').then(() => {}, () => {}); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touchSeen(); });
function fmtLeft(ms) {
  const m = Math.floor(ms / 6e4), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  const D = n => arCount(n, 'يوم واحد', 'يومان', 'أيام', 'يوماً'), H = n => arCount(n, 'ساعة واحدة', 'ساعتان', 'ساعات', 'ساعة'), M = n => arCount(n, 'دقيقة واحدة', 'دقيقتان', 'دقائق', 'دقيقة');
  if (d > 0) return D(d) + (h ? ' و' + H(h) : '');
  if (h > 0) return H(h) + (mi ? ' و' + M(mi) : '');
  return M(Math.max(mi, 1));
}
function countdown(s, compact = false) {
  if (!s || !s.due_at || !['open', 'returned'].includes(s.status)) return '';
  return `<div class="cd${compact ? ' cd-c' : ''}" data-due="${esc(s.due_at)}" data-from="${esc(s.opened_at || s.created_at || '')}"></div>`;
}
function tickCountdowns() {
  document.querySelectorAll('.cd').forEach(el => {
    const due = new Date(el.dataset.due), now = new Date(), left = due - now;
    const from = el.dataset.from ? new Date(el.dataset.from) : new Date(due - 4 * 864e5);
    const pct = Math.min(100, Math.max(0, (now - from) / (due - from) * 100 || 0));
    const cls = left <= 0 ? 'cd-late' : left < 864e5 ? 'cd-red' : left < 2 * 864e5 ? 'cd-amber' : 'cd-green';
    const txt = left <= 0 ? `فات الموعد ومضى عليه ${fmtLeft(-left)}، والتسليم ما زال متاحاً` : `بقي ${fmtLeft(left)}`;
    el.className = 'cd ' + cls + (el.classList.contains('cd-c') ? ' cd-c' : '');
    el.innerHTML = el.classList.contains('cd-c') ? `<span class="cd-t">${txt}</span>` : `<div class="cd-t">${txt}</div><div class="cd-bar"><span style="width:${left <= 0 ? 100 : pct}%"></span></div>`;
  });
}
setInterval(tickCountdowns, 30000);

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 3500);
}
function ask(html, okLabel = 'تأكيد', danger = false) {
  return new Promise(resolve => {
    const m = document.getElementById('modal');
    document.getElementById('modal-body').innerHTML = html;
    const a = document.getElementById('modal-actions');
    a.innerHTML = `<button class="btn ${danger ? 'danger' : ''}" data-ok>${esc(okLabel)}</button><button class="btn ghost" data-no>إلغاء</button>`;
    m.classList.remove('hidden');
    a.querySelector('[data-ok]').onclick = () => { m.classList.add('hidden'); resolve(true); };
    a.querySelector('[data-no]').onclick = () => { m.classList.add('hidden'); resolve(false); };
  });
}
function fail(e) { console.error(e); toast('تعذّر: ' + (e?.message || e)); }
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
function download(name, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
}
const normEmail = v => String(v || '').toLowerCase().replace(/[^a-z0-9@._+\-]/g, '');
const isStaff = () => ME && (ME.role === 'instructor' || ME.role === 'supervisor');

// ---------------------------------------------------------------- الدخول
function renderLogin(msg) {
  $nav.innerHTML = '';
  $app.innerHTML =
    '<div class="login card">' +
    '<h1>الدخول</h1>' +
    '<label>البريد الإلكتروني</label>' +
    '<input id="email" type="email" dir="ltr" autocomplete="username" placeholder="name@example.com">' +
    '<label>كلمة المرور</label>' +
    '<input id="pw" type="password" dir="ltr" autocomplete="current-password">' +
    '<div class="row" style="margin-top:14px"><button class="btn" id="login">دخول</button><button class="btn ghost" id="go-reg">تسجيل جديد</button></div>' +
    '<p class="small" style="margin-top:14px"><a href="javascript:void 0" id="forgot">نسيت كلمة المرور؟</a></p>' +
    '<p class="small muted" id="msg"></p>' +
    '<p class="small hidden" id="staff-wrap" style="margin-top:18px;border-top:1px solid var(--line);padding-top:10px"><a href="#/staff" class="muted">دخول أساتذة المقرر</a></p>' +
    '</div>';
  const $msg = document.getElementById('msg');
  $msg.textContent = msg || '';
  const login = async () => {
    const email = normEmail(document.getElementById('email').value);
    const password = document.getElementById('pw').value;
    if (!email || !password) { $msg.textContent = 'اكتب البريد وكلمة المرور.'; return; }
    const b = document.getElementById('login'); b.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    b.disabled = false;
    if (error) $msg.textContent = 'بيانات الدخول غير صحيحة. وإن لم يكن لك حساب فاضغط «تسجيل جديد».';
  };
  document.getElementById('login').onclick = login;
  document.getElementById('pw').onkeydown = e => { if (e.key === 'Enter') login(); };
  document.getElementById('go-reg').onclick = renderRegister;
  document.getElementById('forgot').onclick = async () => {
    const email = normEmail(document.getElementById('email').value);
    if (!email) { $msg.textContent = 'اكتب بريدك في الخانة أعلاه، ثم اضغط «نسيت كلمة المرور؟».'; return; }
    await sb.rpc('request_password_reset', { p_email: email });
    $msg.textContent = 'وصل طلبك إلى أستاذ المقرر. وبعد موافقته يصلك على بريدك رابط تختار به كلمة مرور جديدة.';
  };
  getSetting('show_staff_login').then(v => { if (v !== false) document.getElementById('staff-wrap')?.classList.remove('hidden'); });
}

// ---------------------------------------------------------------- الصفحات العامة
async function getSetting(key) {
  const { data } = await sb.from('app_settings').select('value').eq('key', key).maybeSingle();
  return data ? data.value : null;
}
const CONTACT_EMAIL = 'tahkim.trainin@gmail.com';
function showContact() {
  const m = document.getElementById('modal');
  document.getElementById('modal-body').innerHTML = `<h3>للتواصل</h3><p>بريد المنصة:</p><p dir="ltr" style="font-size:17px;font-weight:600">${CONTACT_EMAIL}</p>
    <p class="small muted">للطلاب: استفسارات القضايا تُكتب داخل المنصة من صفحة المرحلة، لا بالبريد.</p>`;
  const a = document.getElementById('modal-actions');
  a.innerHTML = `<a class="btn" href="mailto:${CONTACT_EMAIL}" style="text-decoration:none">فتح البريد</a><button class="btn ghost" data-copy>نسخ العنوان</button><button class="btn ghost" data-no>إغلاق</button>`;
  m.classList.remove('hidden');
  a.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(CONTACT_EMAIL); toast('نُسخ العنوان.'); } catch (_) { toast(CONTACT_EMAIL); } };
  a.querySelector('[data-no]').onclick = () => m.classList.add('hidden');
}
function showSoon() {
  const m = document.getElementById('modal');
  document.getElementById('modal-body').innerHTML = '<h3>المحاكاة القضائية</h3><p>المنصة قيد الإعداد، وسيُعلن عن تدشينها قريباً.</p>';
  const a = document.getElementById('modal-actions');
  a.innerHTML = '<button class="btn" data-no>حسناً</button>';
  m.classList.remove('hidden');
  a.querySelector('[data-no]').onclick = () => m.classList.add('hidden');
}
function renderPortal() {
  if (!ME) $nav.innerHTML = '';
  $app.innerHTML = `<div class="portal">
    <h1 class="portal-name">مِنَصَّةُ التَّدْرِيبِ القَانُونِيِّ</h1>
    <p class="portal-sub">(تدريب تطبيقي على الممارسة القانونية من خلال قضايا ومهام تحاكي الواقع)</p>
    <div class="portal-cards">
      <a class="pcard" href="${ME ? '#/' : '#/login'}"><img src="logo.svg" alt="" class="pcard-icon"><span class="pcard-title">المحاكاة التحكيمية</span><span class="pcard-go">دخول</span></a>
      <a class="pcard soon" href="javascript:void 0" id="soon-card"><span class="pcard-icon ico-court" aria-hidden="true">⚖</span><span class="pcard-title">المحاكاة القضائية</span><span class="pcard-go">قريباً</span></a>
    </div></div>`;
  document.getElementById('soon-card').onclick = showSoon;
}
function renderPrivacy() {
  if (!ME) $nav.innerHTML = '';
  $app.innerHTML = `<div class="card prose" style="max-width:760px;margin:auto">
    <h1>إشعار الخصوصية</h1>
    <p>تجمع المنصة من الطالب: اسمه الكامل، ورقمه الجامعي، وبريده الإلكتروني، وما يكتبه في مراحل القضايا، واستفساراته، وأوقات التسليم ومدة الكتابة.</p>
    <p>وتُستعمل هذه البيانات لغرض واحد هو تدريب الطالب في المقرر وتقييمه: إسناد القضايا، ومتابعة المهل، والتصحيح، ورصد الدرجات، وإرسال إشعارات المقرر إلى بريده.</p>
    <p>ولا يطّلع عليها إلا أستاذ مقرر الطالب، ومشرف المنصة. وقد تُعرض أعمال الطلاب على أدوات الذكاء الاصطناعي للمساعدة في إعداد مسودات التقييم، دون الاسم ولا الرقم الجامعي ولا البريد، ويبقى القرار والدرجة لأستاذ المقرر.</p>
    <p>ولا تُباع البيانات ولا تُنشر، ولا تُستعمل في غير ما ذُكر، وتُحفظ لدى مزوّد استضافة يحميها بالتشفير.</p>
    <p>وللطالب أن يطلب الاطلاع على بياناته أو تصحيحها أو حذفها بعد انتهاء المقرر، بمراسلة بريد المنصة <span dir="ltr">${CONTACT_EMAIL}</span>.</p>
    <p class="small muted">تخضع معالجة البيانات لنظام حماية البيانات الشخصية في المملكة العربية السعودية.</p>
    <p><a href="${ME ? '#/' : '#/login'}">رجوع</a></p></div>`;
}
function renderStaffLogin() {
  $nav.innerHTML = '';
  $app.innerHTML =
    '<div class="login card">' +
    '<h1>دخول أساتذة المقرر</h1>' +
    '<p class="muted small">هذه الصفحة للدخول أول مرة بعد دعوة المشرف. اكتب اسمك وبريدك، فيصلك رابط تختار به كلمة مرورك، ثم تدخل بعدها من صفحة الدخول المعتادة.</p>' +
    '<label>الاسم</label><input id="st-name" autocomplete="name">' +
    '<label>البريد الإلكتروني</label><input id="st-email" type="email" dir="ltr" autocomplete="username" placeholder="name@example.com">' +
    '<div class="row" style="margin-top:14px"><button class="btn" id="st-go">إرسال رابط الدخول</button><a class="btn ghost" href="#/login" style="text-decoration:none">رجوع</a></div>' +
    '<p class="small muted" id="msg"></p></div>';
  const $msg = document.getElementById('msg');
  document.getElementById('st-go').onclick = async () => {
    const name = document.getElementById('st-name').value.trim(), email = normEmail(document.getElementById('st-email').value);
    if (!name || !email.includes('@')) { $msg.textContent = 'اكتب اسمك وبريدك.'; return; }
    const b = document.getElementById('st-go'); b.disabled = true;
    const { data: ok } = await sb.rpc('staff_login_check', { p_email: email, p_full_name: name });
    if (!ok) { b.disabled = false; $msg.textContent = 'هذا البريد غير مسجّل لأستاذ مقرر. تأكد منه، أو راسل مشرف المنصة.'; return; }
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + '?setpw=1', shouldCreateUser: true, data: { full_name: name } } });
    b.disabled = false;
    $msg.textContent = error
      ? (/rate limit/i.test(error.message) ? 'بلغت المنصة حد الرسائل المسموح به الآن، فحاول بعد قليل.' : 'تعذّر الإرسال: ' + error.message)
      : 'أُرسل رابط الدخول إلى بريدك. افتحه، ثم اختر كلمة مرورك.';
  };
}
// الصفحات التي تُفتح دون دخول
function publicRoute() {
  const h = location.hash.replace(/^#\/?/, '').split('/')[0];
  if (h === 'privacy') return renderPrivacy();
  if (h === 'staff') return renderStaffLogin();
  if (h === 'login' || h === 'register') return h === 'register' ? renderRegister() : renderLogin();
  return renderPortal();
}

function renderRegister() {
  $nav.innerHTML = '';
  $app.innerHTML =
    '<div class="login card" style="max-width:480px">' +
    '<h1>تسجيل طالب جديد</h1>' +
    '<p class="muted small">التسجيل مرة واحدة فقط، ويدخل الطالب الشعبة بعد موافقة أستاذ المقرر.</p>' +
    '<label>الاسم الكامل</label><input id="r-name" autocomplete="name">' +
    '<label>الرقم الجامعي</label><input id="r-uid" dir="ltr" inputmode="numeric">' +
    '<label>البريد الإلكتروني</label><input id="r-email" type="email" dir="ltr" autocomplete="username" placeholder="name@example.com">' +
    '<label>كلمة المرور (8 أحرف على الأقل)</label><input id="r-pw1" type="password" dir="ltr" autocomplete="new-password">' +
    '<label>أعد كتابة كلمة المرور</label><input id="r-pw2" type="password" dir="ltr" autocomplete="new-password">' +
    '<label>رمز الشعبة</label><input id="r-code" dir="ltr" style="text-transform:uppercase;letter-spacing:3px" maxlength="10">' +
    '<div class="row" style="margin-top:14px"><button class="btn" id="r-go">تسجيل</button><button class="btn ghost" id="r-back">لديّ حساب</button></div>' +
    '<p class="small muted" id="msg"></p></div>';
  const $msg = document.getElementById('msg');
  const val = id => document.getElementById(id).value.trim();
  document.getElementById('r-back').onclick = () => renderLogin();
  document.getElementById('r-go').onclick = async () => {
    const name = val('r-name'), uid = val('r-uid'), email = normEmail(val('r-email')), p1 = document.getElementById('r-pw1').value, p2 = document.getElementById('r-pw2').value;
    const code = val('r-code').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (name.split(/\s+/).length < 2) { $msg.textContent = 'اكتب اسمك كاملاً، الاسم الأول واسم العائلة على الأقل.'; return; }
    if (!uid) { $msg.textContent = 'اكتب الرقم الجامعي.'; return; }
    if (!email.includes('@')) { $msg.textContent = 'اكتب بريداً إلكترونياً صحيحاً.'; return; }
    if (p1.length < 8) { $msg.textContent = 'كلمة المرور قصيرة، اجعلها 8 أحرف على الأقل.'; return; }
    if (p1 !== p2) { $msg.textContent = 'كلمتا المرور غير متطابقتين.'; return; }
    const b = document.getElementById('r-go'); b.disabled = true;
    try {
      const { data: title } = await sb.rpc('check_join_code', { p_code: code });
      if (!title) { $msg.textContent = 'رمز الشعبة غير صحيح، أو أن التسجيل فيها مغلق. تأكد منه من أستاذ المقرر.'; b.disabled = false; return; }
      const { data, error } = await sb.auth.signUp({ email, password: p1, options: { data: { full_name: name, password_set: true } } });
      if (error) {
        $msg.textContent = /registered|exists/i.test(error.message)
          ? 'هذا البريد مسجّل من قبل. ادخل من صفحة الدخول، ثم أضف رمز الشعبة من صفحتك.'
          : 'تعذّر التسجيل: ' + error.message;
        b.disabled = false; return;
      }
      if (!data.session) { $msg.textContent = 'تعذّر إكمال التسجيل الآن، فراجع أستاذ المقرر.'; b.disabled = false; return; }
      const { error: e2 } = await sb.rpc('request_join', { p_code: code, p_full_name: name, p_university_id: uid });
      if (e2) { $msg.textContent = 'أُنشئ حسابك، لكن تعذّر إرسال طلب الانضمام: ' + e2.message; b.disabled = false; return; }
      toast('أُرسل طلب انضمامك إلى «' + title + '».');
      ME = null; boot();
    } catch (e) { b.disabled = false; fail(e); }
  };
}

function renderSetPassword() {
  $nav.innerHTML = '';
  $app.innerHTML =
    '<div class="login card">' +
    '<h1>اختر كلمة المرور</h1>' +
    '<p class="muted">ستدخل بها بعد اليوم مع بريدك من صفحة الدخول، دون حاجة إلى رابط.</p>' +
    '<label>كلمة المرور (8 أحرف على الأقل)</label><input id="pw1" type="password" dir="ltr" autocomplete="new-password">' +
    '<label>أعد كتابة كلمة المرور</label><input id="pw2" type="password" dir="ltr" autocomplete="new-password">' +
    '<div class="row" style="margin-top:14px"><button class="btn" id="setpw">حفظ والدخول</button></div>' +
    '<p class="small muted" id="msg"></p></div>';
  const $msg = document.getElementById('msg');
  document.getElementById('setpw').onclick = async () => {
    const p1 = document.getElementById('pw1').value, p2 = document.getElementById('pw2').value;
    if (p1.length < 8) { $msg.textContent = 'كلمة المرور قصيرة، اجعلها 8 أحرف على الأقل.'; return; }
    if (p1 !== p2) { $msg.textContent = 'كلمتا المرور غير متطابقتين.'; return; }
    const { error } = await sb.auth.updateUser({ password: p1, data: { password_set: true } });
    if (error) { $msg.textContent = 'تعذّر الحفظ: ' + error.message; return; }
    history.replaceState(null, '', location.pathname);
    toast('حُفظت كلمة المرور.');
    route();
  };
}

async function renderJoinBox() {
  const reqs = await q(sb.from('join_requests').select('status,created_at').eq('student_id', ME.id).neq('status', 'approved').order('created_at', { ascending: false }));
  let html = '<div id="joinbox">';
  reqs.forEach(r => {
    html += r.status === 'pending'
      ? '<div class="card"><span class="badge b-submitted">بانتظار الموافقة</span> طلب انضمامك إلى الشعبة وصل إلى أستاذ المقرر في ' + dual(r.created_at) + '، وتظهر قضاياك هنا بعد موافقته.</div>'
      : '<div class="card"><span class="badge b-late">لم يُقبل</span> لم يوافق أستاذ المقرر على طلب انضمامك. راجعه إن كان ذلك خطأ.</div>';
  });
  if ((await getSetting('show_join_other')) === true) html += '<details class="card"><summary>الانضمام إلى شعبة أخرى برمز الشعبة</summary><div class="row" style="margin-top:10px"><input id="j-code" dir="ltr" style="max-width:200px;text-transform:uppercase;letter-spacing:3px" placeholder="رمز الشعبة"><button class="btn" id="j-go">إرسال طلب الانضمام</button></div></details>';
  html += '</div>';
  const old = document.getElementById('joinbox'); if (old) old.remove();
  $app.insertAdjacentHTML('beforeend', html);
  if (document.getElementById('j-go')) document.getElementById('j-go').onclick = async () => {
    const code = document.getElementById('j-code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    try { await q(sb.rpc('request_join', { p_code: code, p_full_name: ME.full_name, p_university_id: ME.university_id || '' })); toast('أُرسل طلب الانضمام.'); studentHome(); } catch (e) { fail(e); }
  };
}

async function loadMe() {
  await sb.rpc('claim_my_invites');
  const { data: { user } } = await sb.auth.getUser();
  ME = await q(sb.from('profiles').select('*').eq('id', user.id).single());
}

function renderNav() {
  const h = location.hash || '#/';
  const link = (href, label) => `<a href="${href}" class="${h === href || (href !== '#/' && h.startsWith(href)) ? 'on' : ''}">${label}</a>`;
  let html = '';
  if (ME.role === 'student') html += link('#/', 'قضاياي');
  if (isStaff()) html += link('#/', 'الشعب الدراسية') + link('#/bank', 'بنك القضايا');
  if (ME.role === 'supervisor') html += link('#/admin', 'لوحة المشرف');
  html += `<button id="bell" class="bell" aria-label="الإشعارات" title="الإشعارات"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><span class="bdg hidden" id="bell-n"></span></button>`;
  html += `<span class="who">${esc(ME.full_name || ME.email)} · ${USER_ROLE_LABEL[ME.role]}</span><button id="logout">خروج</button>`;
  $nav.innerHTML = html;
  setupBell();
  document.getElementById('logout').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); location.hash = '#/'; };
}

// ---------------------------------------------------------------- الإشعارات
async function refreshBell() {
  const { count } = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
  const b = document.getElementById('bell-n'); if (!b) return;
  b.textContent = count > 99 ? '99+' : String(count || ''); b.classList.toggle('hidden', !count);
}
function setupBell() {
  const btn = document.getElementById('bell'); if (!btn) return;
  refreshBell();
  clearInterval(setupBell._t); setupBell._t = setInterval(refreshBell, 120000);
  btn.onclick = async e => {
    e.stopPropagation();
    let p = document.getElementById('notif-panel');
    if (p) { p.remove(); return; }
    p = document.createElement('div'); p.id = 'notif-panel'; p.className = 'notif-panel';
    p.innerHTML = '<div class="muted small" style="padding:10px">جارٍ التحميل…</div>';
    document.body.appendChild(p);
    const rows = await q(sb.from('notifications').select('id,title,body,link,read_at,created_at').order('created_at', { ascending: false }).limit(25));
    p.innerHTML = '<div class="np-head">الإشعارات</div>' + (rows.length ? rows.map(r => `<a class="np-item ${r.read_at ? '' : 'unread'}" href="${esc(r.link || '#/')}"><strong>${esc(r.title)}</strong>${r.body ? `<span>${esc(r.body)}</span>` : ''}<small>${dual(r.created_at, true)}</small></a>`).join('') : '<div class="muted small" style="padding:12px">لا إشعارات بعد.</div>');
    p.querySelectorAll('a').forEach(a => a.addEventListener('click', () => p.remove()));
    if (rows.some(r => !r.read_at)) { await sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null); refreshBell(); }
  };
  if (!setupBell._doc) { setupBell._doc = true; document.addEventListener('click', e => { const p = document.getElementById('notif-panel'); if (p && !p.contains(e.target)) p.remove(); }); }
}

// ---------------------------------------------------------------- الموجّه
async function route() {
  if (!ME) return publicRoute();
  renderNav();
  touchSeen();
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  try {
    if (parts[0] === 'portal') return renderPortal();
    if (parts[0] === 'privacy') return renderPrivacy();
    if (parts[0] === 'case') return await studentCase(parts[1]);
    if (parts[0] === 'section' && isStaff()) return await sectionPage(parts[1], parts[2] || 'matrix');
    if (parts[0] === 'plan' && isStaff() && planOf(Number(parts[2]))) return await casePage(parts[1], parts[2], parts[3]);
    if (parts[0] === 'assignment' && isStaff()) return await staffAssignment(parts[1]);
    if (parts[0] === 'bank' && isStaff()) return await bankPage(parts[1]);
    if (parts[0] === 'admin' && ME.role === 'supervisor') return await adminPage();
    if (isStaff()) return await staffHome();
    return await studentHome();
  } catch (e) { fail(e); $app.innerHTML = `<div class="card">حدث خطأ أثناء التحميل: ${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', async () => {
  // تعديل غير محفوظ في صفحة القضية
  if (EDIT.dirty) {
    const to = location.hash;
    history.replaceState(null, '', EDIT.hash);
    if (!await ask('<h3>لم تحفظ تعديلاتك</h3><p>إن خرجت من الصفحة الآن ضاعت التعديلات.</p>', 'خروج دون حفظ', true)) return;
    EDIT.dirty = false; history.pushState(null, '', to);
  }
  route();
});

// ================================================================ الطالب
async function studentHome() {
  const asg = await q(sb.from('case_assignments').select('id,title,role,sequence,section_id,final_score,max_score,score_visible,sections(title,show_map)').eq('student_id', ME.id).order('sequence'));
  const ids = asg.map(a => a.id);
  const stages = ids.length ? await q(sb.from('stages').select('id,assignment_id,stage_no,title,status,due_at,opened_at').in('assignment_id', ids).order('stage_no')) : [];
  const reviews = await q(sb.from('reviews').select('feedback,decision,released_at,submissions(stage_id)').eq('released', true).order('released_at', { ascending: false }).limit(1));
  const upcoming = stages.filter(s => ['open', 'returned'].includes(s.status) && s.due_at).sort((a, b) => new Date(a.due_at) - new Date(b.due_at))[0];

  let tipSeen = false; try { tipSeen = localStorage.getItem('mailtip_' + ME.id) === '1'; } catch (e) {}
  let top = tipSeen ? '' : `<div class="card mail-tip" id="mail-tip"><div class="spread"><div><strong>تأكد من وصول إشعارات المنصة إلى بريدك</strong>
    <div class="small">ترسل المنصة إشعاراتها من <b dir="ltr">tahkim.trainin@gmail.com</b>: إسناد القضايا وطلبات الإعادة وقرب المواعيد. أضف هذا العنوان إلى جهات الاتصال، وإن وصلتك رسالة منه في البريد غير المرغوب فيه (Spam) فافتحها واضغط «ليست رسالة غير مرغوب فيها».</div></div>
    <button class="btn ghost" id="mail-tip-ok">فهمت</button></div></div>`;
  top += '<div class="kpi">';
  top += `<div class="card"><span class="muted small">أقرب موعد تسليم</span><b style="font-size:16px">${upcoming ? dual(upcoming.due_at, true) : 'لا يوجد'}</b></div>`;
  const lr = reviews[0], ls = lr && stages.find(s => s.id === lr.submissions?.stage_id), la = ls && asg.find(x => x.id === ls.assignment_id);
  const fb = lr && (lr.feedback || '').trim();
  top += `<div class="card"><span class="muted small">آخر تقييم من أستاذ المقرر</span>${lr ? `
    ${la ? `<div class="small" style="font-weight:600">القضية ${la.sequence} · المرحلة ${stPos(ls, stages)}${ls.title ? ': ' + esc(ls.title) : ''}</div>` : ''}
    <div style="margin:4px 0">${badge(lr.decision === 'returned' ? 'returned' : 'approved', { approved: DECISION_LABEL[lr.decision], returned: DECISION_LABEL.returned })}</div>
    ${fb ? `<div class="small muted">«${esc(fb.length > 110 ? fb.slice(0, 110) + '…' : fb)}»</div>` : ''}
    ${la ? `<a class="small" href="#/case/${la.id}">عرض التقييم كاملاً ←</a>` : ''}` : '<div class="muted">لا توجد بعد</div>'}</div>`;
  top += '</div>';

  const cards = asg.map(a => {
    const st = stages.filter(s => s.assignment_id === a.id);
    const cur = st.find(s => ['open', 'returned', 'submitted'].includes(s.status)) || st[st.length - 1];
    return `<a class="card" href="#/case/${a.id}" style="display:block;text-decoration:none;color:inherit">
      <div class="spread"><strong>${esc(a.title)}</strong>${cur ? badge(cur.status) : ''}</div>
      <div class="muted small">دورك: ${esc(ROLE_LABEL[a.role])} · ${esc(a.sections?.title || '')}</div>
      ${a.final_score != null && a.score_visible !== false ? `<div><strong>درجة القضية: ${gradeText(a)}</strong></div>` : ''}
      ${cur ? `<div class="small">المرحلة الحالية: ${esc(cur.title || 'المرحلة ' + stPos(cur, stages))}${cur.due_at ? ' · الموعد: ' + dual(cur.due_at) : ''}</div>` : ''}
      ${countdown(cur, true)}
    </a>`;
  }).join('');

  const mySecs = await q(sb.from('sections').select('id,show_map'));
  const map = mySecs.some(x => x.show_map) ? studentMap(asg, stages) : '';
  $app.innerHTML = `<h1>قضاياي</h1>${top}${map}<h2>القضايا المسندة إليك</h2>
    ${asg.length ? `<div class="grid">${cards}</div>` : '<div class="card muted">لم تُسند إليك قضية بعد.</div>'}`;
  const mt = document.getElementById('mail-tip-ok');
  if (mt) mt.onclick = () => { try { localStorage.setItem('mailtip_' + ME.id, '1'); } catch (e) {} document.getElementById('mail-tip')?.remove(); };
  await renderJoinBox();
  tickCountdowns();
}

// خريطة القضايا: رقم القضية ودورها وموضع الطالب منها فقط
function studentMap(asg, stages) {
  const cells = PLAN.map(p => {
    const a = asg.find(x => x.sequence === p.seq);
    const st = a ? stages.filter(s => s.assignment_id === a.id).sort((x, y) => x.stage_no - y.stage_no) : [];
    const done = a && st.length && st.every(s => DONE.includes(s.status));
    const cls = done ? 'done' : a ? 'now' : '';
    const sq = (st.length ? st.map(s => DONE.includes(s.status) ? 'approved' : s.status) : p.st.map(() => 'locked'))
      .map((k, i) => `<i class="q q-${k}" title="المرحلة ${i + 1}"></i>`).join('');
    return `<li class="${cls}"><span class="n">${done ? '✓' : p.seq}</span><span class="t">القضية ${p.seq}</span><span class="r">${esc(ROLE_LABEL[p.role])}</span><span class="stg">${sq}</span></li>`;
  }).join('');
  const all = asg.length === PLAN.length && PLAN.every(p => { const a = asg.find(x => x.sequence === p.seq); const st = stages.filter(s => s.assignment_id === a.id); return st.length && st.every(s => DONE.includes(s.status)); });
  return `<div class="card"><strong>خريطة القضايا</strong><ol class="cmap">${cells}<li class="end ${all ? 'done' : ''}"><span class="n">★</span><span class="t">إتمام البرنامج</span></li></ol>
    <div class="cmap-key small muted"><span><i class="q q-approved"></i> مجتازة</span><span><i class="q q-open"></i> مفتوحة</span><span><i class="q q-submitted"></i> قيد المراجعة</span><span><i class="q q-returned"></i> مطلوب إعادتها</span><span><i class="q q-locked"></i> لم تُفتح</span></div></div>`;
}

async function studentCase(id) {
  const a = await q(sb.from('case_assignments').select('*,sections(title)').eq('id', id).single());
  const stages = await q(sb.from('stages').select('*').eq('assignment_id', id).order('stage_no'));
  const total = await q(sb.rpc('assignment_stage_count', { aid: id }));
  const sids = stages.map(s => s.id);
  const subs = sids.length ? await q(sb.from('submissions').select('id,stage_id,version,body,is_late,submitted_at').in('stage_id', sids).order('version')) : [];
  const revs = subs.length ? await q(sb.from('reviews').select('submission_id,decision,feedback,criteria_marks,released_at').in('submission_id', subs.map(s => s.id)).eq('released', true)) : [];
  const drafts = sids.length ? await q(sb.from('drafts').select('stage_id,body,updated_at').in('stage_id', sids)) : [];
  // الاستفسارات: عن أي مرحلة مرّ بها الطالب في هذه القضية أو في قضاياه السابقة، أو استفسار عام
  const myAsg = await q(sb.from('case_assignments').select('id,title,sequence').eq('section_id', a.section_id).eq('student_id', ME.id).order('sequence'));
  const prevAsg = myAsg.filter(x => x.id !== id && x.sequence < a.sequence).sort((x, y) => y.sequence - x.sequence);
  const prevStages = prevAsg.length ? await q(sb.from('stages').select('assignment_id,stage_no,title').in('assignment_id', prevAsg.map(x => x.id)).order('stage_no')) : [];
  const inq = await q(sb.from('inquiries').select('*').eq('section_id', a.section_id).eq('student_id', ME.id).order('created_at', { ascending: false }));
  const asgTitle = aid => { const x = myAsg.find(m => m.id === aid); return x ? `القضية ${x.sequence}` : ''; };
  const iqLabel = i => [i.assignment_id && i.assignment_id !== id ? asgTitle(i.assignment_id) : '', i.stage_no ? 'المرحلة ' + stPos({ assignment_id: i.assignment_id, stage_no: i.stage_no }, stages.concat(prevStages)) : 'استفسار عام'].filter(Boolean).join(' · ');
  const stOpt = (aid, s) => `<option value="${aid}|${s.stage_no}">المرحلة ${stPos({ assignment_id: aid, stage_no: s.stage_no }, stages.concat(prevStages))}${s.title ? ': ' + esc(s.title) : ''}</option>`;
  const iqOptions = `<option value="">استفسار عام</option>` +
    (stages.length ? `<optgroup label="القضية ${a.sequence} (الحالية)">${stages.map(s => stOpt(id, s)).join('')}</optgroup>` : '') +
    prevAsg.map(x => { const st = prevStages.filter(s => s.assignment_id === x.id); return st.length ? `<optgroup label="القضية ${x.sequence}: ${esc(x.title)}">${st.map(s => stOpt(x.id, s)).join('')}</optgroup>` : ''; }).join('');
  const sc = a.student_content || {};

  const docs = (list) => (list || []).map(d => `<details class="doc"><summary>${esc(d.title)}</summary>${clean(d.body_html)}</details>`).join('');

  const stageHtml = stages.map(s => {
    const mySubs = subs.filter(x => x.stage_id === s.id);
    const subsHtml = mySubs.map(x => {
      const r = revs.find(r => r.submission_id === x.id);
      return `<details class="doc"><summary>تسليمك — النسخة ${x.version} · ${dual(x.submitted_at, true)} ${x.is_late ? '<span class="badge b-late">متأخر</span>' : ''}</summary>
        <div class="rendered">${clean(x.body)}</div>
        ${r ? `<div class="feedback ${r.decision === 'returned' ? 'returned' : ''}"><strong>قرار أستاذ المقرر: ${esc(DECISION_LABEL[r.decision])}</strong>${marksHtml(r.criteria_marks)}<div style="white-space:pre-wrap">${esc(r.feedback || '')}</div></div>` : ''}
      </details>`;
    }).join('');
    const canWrite = ['open', 'returned'].includes(s.status) && !a.closed_at;
    const d = drafts.find(x => x.stage_id === s.id);
    const late = s.due_at && new Date() > new Date(s.due_at);
    const done = ['approved', 'approved_with_notes', 'failed'].includes(s.status);
    const num = stPos(s, stages).toLocaleString('ar-EG');
    const sec = (label, body) => body ? `<div class="sec"><div class="sec-lb">${label}</div><div class="sec-bd">${body}</div></div>` : '';
    const docsList = (s.documents || []).length ? docs(s.documents) : '';
    const body = `
      ${s.status === 'failed' ? sec('القرار', `<strong style="color:var(--bad)">لم يجتز</strong>${s.close_note ? ` · ${esc(s.close_note)}` : ''}`) : ''}
      ${sec('المطلوب', clean(s.task))}
      ${sec('المعايير', (s.criteria || []).length ? `<ul class="crit">${s.criteria.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '')}
      ${sec('المستندات', docsList)}
      ${sec('تسليماتك', subsHtml)}
      ${canWrite ? sec(s.status === 'returned' ? 'النسخة المعدّلة' : 'عملك', `
        <div class="toolbar" data-for="${s.id}">
          <button data-cmd="bold"><b>عريض</b></button>
          <button data-cmd="formatBlock" data-val="h3">عنوان</button>
          <button data-cmd="formatBlock" data-val="p">فقرة</button>
          <button data-cmd="insertOrderedList">ترقيم</button>
          <button data-cmd="insertUnorderedList">بنود</button>
          <button data-cmd="justifyRight">يمين</button>
          <button data-cmd="justifyCenter">وسط</button>
        </div>
        <div class="editor" contenteditable="true" data-stage="${s.id}">${d ? clean(d.body) : ''}</div>
        <div class="spread" style="margin-top:8px"><span class="small muted" data-saved="${s.id}">${d ? 'آخر حفظ للمسودة: ' + dual(d.updated_at, true) : 'تُحفظ المسودة تلقائياً أثناء الكتابة.'}</span>
        <button class="btn" data-submit="${s.id}">تسليم المرحلة</button></div>`) : ''}`;
    const state = `<span class="stg-state st-${esc(s.status)}">${esc(STATUS_LABEL[s.status] || s.status)}</span>`;
    if (done) return `<details class="stg stg-done" id="st-${s.id}"><summary><span class="stg-no">${num}</span><span class="stg-t">${esc(s.title)}</span>${state}</summary><div class="stg-in">${body}</div></details>`;
    return `<section class="stg" id="st-${s.id}">
      <div class="stg-head"><span class="stg-no">${num}</span><div class="stg-hx"><div class="stg-t">${esc(s.title)}</div>
      <div class="stg-meta">${state}${s.due_at ? ` · ${s.status === 'returned' ? 'مهلة الإعادة تنتهي' : 'ينتهي'} ${dual(s.due_at, true)}` : ''}</div></div></div>
      ${countdown(s, true)}
      ${body}
    </section>`;
  }).join('');

  const locked = (total || 0) - stages.length;

  $app.innerHTML = `
    <p class="small"><a href="#/">← قضاياي</a></p>
    <h1 class="case-h1">${esc(a.title)}</h1>
    <p class="muted">دورك في هذه القضية: <strong>${esc(ROLE_LABEL[a.role])}</strong> · ${esc(a.sections?.title || '')}</p>
    ${a.closed_at ? '<div class="feedback returned"><strong>أغلق أستاذ المقرر هذه القضية</strong><div>لا يمكن التسليم في مراحلها، ويبقى ما سلّمته محفوظاً.</div></div>' : ''}
    ${a.final_score != null && (a.score_visible !== false || a.final_note) ? `<div class="feedback">${a.score_visible !== false ? `<strong>درجة القضية: ${gradeText(a)}</strong>` : '<strong>التعليق الختامي لأستاذ المقرر</strong>'}${a.final_note ? `<div style="white-space:pre-wrap">${esc(a.final_note)}</div>` : ''}</div>` : ''}
    <div class="tabs"><a href="javascript:void 0" data-tab="file" class="on">ملف القضية</a><a href="javascript:void 0" data-tab="stages">المراحل</a><a href="javascript:void 0" data-tab="ask">الاستفسارات</a></div>
    <section data-pane="file">
      <div class="file">${sc.facts_html ? `<div class="sec"><div class="sec-lb">الوقائع</div><div class="sec-bd">${clean(sc.facts_html)}</div></div>` : ''}
      ${(sc.documents || []).length ? `<div class="sec"><div class="sec-lb">المستندات</div><div class="sec-bd">${docs(sc.documents)}</div></div>` : ''}</div>
    </section>
    <section data-pane="stages" class="hidden">${stageHtml}${locked > 0 ? `<p class="stg-rest">تبقّى ${locked.toLocaleString('ar-EG')} من المراحل، تُفتح بعد اجتياز ما قبلها.</p>` : ''}</section>
    <section data-pane="ask" class="hidden">
      <div class="card"><h3 style="margin-top:0">استفسار جديد لأستاذ المقرر</h3>
        <label>موضوع الاستفسار</label><select id="iq-stage">${iqOptions}</select>
        <label>نص الاستفسار</label><textarea id="iq-text"></textarea>
        <div class="row" style="margin-top:10px"><button class="btn" id="iq-send">إرسال</button></div></div>
      ${inq.map(i => `<div class="card"><div class="small muted">${dual(i.created_at, true)} · ${iqLabel(i)}</div><div style="white-space:pre-wrap">${esc(i.question)}</div>
        ${i.answer ? `<div class="feedback"><strong>جواب أستاذ المقرر</strong><div style="white-space:pre-wrap">${esc(i.answer)}</div></div>` : '<div class="small muted">لم يُردّ بعد.</div>'}</div>`).join('')}
    </section>`;

  // التبويبات
  $app.querySelectorAll('[data-tab]').forEach(t => t.onclick = () => {
    $app.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === t));
    $app.querySelectorAll('[data-pane]').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== t.dataset.tab));
  });
  if (stages.some(s => ['open', 'returned'].includes(s.status))) $app.querySelector('[data-tab="stages"]').click();
  tickCountdowns();

  // المحرر: شريط التنسيق
  $app.querySelectorAll('.toolbar button').forEach(b => b.onmousedown = e => {
    e.preventDefault(); document.execCommand(b.dataset.cmd, false, b.dataset.val || null);
  });

  // المحرر: الحفظ التلقائي وعدّ اللصق وقياس وقت الكتابة
  if (window._actTimer) clearInterval(window._actTimer);
  const eds = [...$app.querySelectorAll('.editor')];
  window._actTimer = setInterval(() => {
    const now = Date.now();
    eds.forEach(ed => { if (document.visibilityState === 'visible' && now - (ed._lastAct || 0) < 60000) ed._pending = (ed._pending || 0) + 15; });
  }, 15000);
  eds.forEach(ed => {
    const stage = ed.dataset.stage;
    const key = 'pasted:' + stage;
    let pasted = Number(localStorage.getItem(key) || 0);
    let timer = null;
    ['input', 'keydown'].forEach(ev => ed.addEventListener(ev, () => { ed._lastAct = Date.now(); }));
    ed._pending = 0;
    const save = async () => {
      const delta = ed._pending;
      try {
        await q(sb.rpc('save_draft', { p_stage: stage, p_body: ed.innerHTML, p_pasted: pasted, p_active_delta: delta }));
        ed._pending -= delta;
        $app.querySelector(`[data-saved="${stage}"]`).textContent = 'حُفظت المسودة ' + fmtT.format(new Date());
      } catch (e) { $app.querySelector(`[data-saved="${stage}"]`).textContent = 'تعذّر حفظ المسودة، تحقق من الاتصال.'; }
    };
    ed.addEventListener('paste', e => {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text/plain');
      pasted += text.length;
      try { localStorage.setItem(key, String(pasted)); } catch (_) {}
      document.execCommand('insertText', false, text);
    });
    ed.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(save, 2500); });
    ed._pasted = () => pasted;
    ed._clearPasted = () => { try { localStorage.removeItem(key); } catch (_) {} };
  });

  $app.querySelectorAll('[data-submit]').forEach(b => b.onclick = async () => {
    const ed = $app.querySelector(`.editor[data-stage="${b.dataset.submit}"]`);
    if (!ed.innerText.trim()) return toast('لا يمكن تسليم عمل فارغ.');
    if (!await ask('<h3>تسليم المرحلة</h3><p>بعد التسليم لا يمكنك التعديل إلا إذا طلب أستاذ المقرر الإعادة. هل تريد التسليم الآن؟</p>', 'تسليم')) return;
    b.disabled = true;
    try {
      await q(sb.rpc('submit_stage', { p_stage: b.dataset.submit, p_body: ed.innerHTML, p_pasted: ed._pasted(), p_active_delta: ed._pending || 0 }));
      ed._clearPasted(); toast('تم التسليم.'); studentCase(id);
    } catch (e) { b.disabled = false; fail(e); }
  });

  const iq = document.getElementById('iq-send');
  if (iq) iq.onclick = async () => {
    const text = document.getElementById('iq-text').value.trim();
    if (!text) return;
    const [aid, sn] = (document.getElementById('iq-stage').value || '').split('|');
    try {
      await q(sb.from('inquiries').insert({ section_id: a.section_id, student_id: ME.id, assignment_id: aid || id, stage_no: sn ? Number(sn) : null, question: text }));
      toast('أُرسل الاستفسار.'); studentCase(id);
    } catch (e) { fail(e); }
  };
}

// ================================================================ أستاذ المقرر
async function staffHome() {
  let qq = sb.from('sections').select('*').order('starts_on', { ascending: false });
  if (ME.role !== 'supervisor') qq = qq.or(`instructor_id.eq.${ME.id},co_instructor_id.eq.${ME.id}`);
  const secs = await q(qq);
  const today = new Date().toISOString().slice(0, 10);
  const staffList = ME.role === 'supervisor' ? await q(sb.from('profiles').select('id,full_name,email').in('role', ['instructor', 'supervisor']).order('full_name')) : [];
  $app.innerHTML = `<h1>الشعب الدراسية</h1>
    <div class="grid">${secs.map(s => `<a class="card" href="#/section/${s.id}" style="display:block;text-decoration:none;color:inherit">
      <div class="spread"><strong>${esc(s.title)}</strong>${s.ends_on < today ? '<span class="badge b-locked">مؤرشف</span>' : '<span class="badge b-approved">قائم</span>'}</div>
      <div class="small muted">${secLine(s)}</div></a>`).join('') || '<div class="card muted">لا توجد شعب بعد.</div>'}</div>
    ${ME.role === 'supervisor' ? `<div class="card"><h2 style="margin-top:0">إنشاء شعبة جديدة</h2>
      <div class="grid">
        <div><label>اسم الشعبة</label><input id="s-title" placeholder="التدريب الميداني في التحكيم — الشعبة 1"></div>
        <div><label>اسم المقرر ورمزه</label><input id="s-code" placeholder="قضا 0000"></div>
        <div><label>الفصل الدراسي</label><input id="s-term" placeholder="الفصل الثاني 1448هـ"></div>
        <div><label>تاريخ البداية</label><input id="s-start" type="date"></div>
        <div><label>تاريخ النهاية</label><input id="s-end" type="date"></div>
        <div><label>أستاذ المقرر</label><select id="s-inst">${staffList.map(x => `<option value="${x.id}" ${x.id === ME.id ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select></div>
      </div>
      <div class="row" style="margin-top:12px"><button class="btn" id="s-create">إنشاء الشعبة</button></div></div>` : ''}`;
  const sc = document.getElementById('s-create');
  if (sc) sc.onclick = async () => {
    const v = id => document.getElementById(id).value.trim();
    if (!v('s-title') || !v('s-start') || !v('s-end')) return toast('أكمل الاسم وتاريخي البداية والنهاية.');
    try {
      const s = await q(sb.from('sections').insert({ title: v('s-title'), course_code: v('s-code') || null, term: v('s-term') || null, starts_on: v('s-start'), ends_on: v('s-end'), instructor_id: v('s-inst') || ME.id }).select().single());
      location.hash = '#/section/' + s.id;
    } catch (e) { fail(e); }
  };
}

async function sectionData(id) {
  const sec = await q(sb.from('sections').select('*').eq('id', id).single());
  const members = await q(sb.from('section_members').select('student_id,reopened_until,open_all,profiles(id,full_name,email,university_id)').eq('section_id', id));
  const asg = await q(sb.from('case_assignments').select('id,student_id,title,role,sequence,template_id,final_score,max_score').eq('section_id', id).eq('hidden', false).order('sequence'));
  const stages = asg.length ? await q(sb.from('stages').select('id,assignment_id,stage_no,title,status,due_at,resubmits').in('assignment_id', asg.map(a => a.id)).order('stage_no')) : [];
  return { sec, members, asg, stages };
}

// ما بقي من مدة الشعبة بعبارة قصيرة
function secRemaining(sec) {
  const day = 864e5, now = new Date(); now.setHours(0, 0, 0, 0);
  const st = new Date(sec.starts_on + 'T00:00:00'), en = new Date(sec.ends_on + 'T23:59:59');
  const span = (ms) => { const d = Math.ceil(ms / day); return d >= 14 ? arCount(Math.round(d / 7), 'أسبوع واحد', 'أسبوعان', 'أسابيع', 'أسبوعاً') : arCount(d, 'يوم واحد', 'يومان', 'أيام', 'يوماً'); };
  if (now < st) return 'تبدأ بعد ' + span(st - now);
  if (now > en) return 'انتهت';
  return 'بقي ' + span(en - now);
}
const secLine = sec => [sec.course_code, sec.term, sec.starts_on && sec.ends_on ? secRemaining(sec) : ''].filter(Boolean).map(esc).join(' · ');

async function sectionPage(id, tab) {
  const { sec, members, asg, stages } = await sectionData(id);
  const tabs = [['matrix', 'مصفوفة الشعبة'], ['queue', 'ما ينتظرني'], ['students', 'الطلاب والتسجيل'], ['assign', 'توزيع القضايا'], ['inquiries', 'الاستفسارات'], ['claude', 'مراجعة Claude']];
  const claudeOk = ME.role === 'supervisor' || (await getSetting('show_claude_review')) === true;
  if (!claudeOk) { const ci = tabs.findIndex(t => t[0] === 'claude'); if (ci >= 0) tabs.splice(ci, 1); if (tab === 'claude') tab = 'matrix'; }
  const head = `<p class="small"><a href="#/">← الشعب الدراسية</a></p><h1 class="case-h1">${esc(sec.title)}</h1>
    <p class="muted small">${secLine(sec)}</p>
    <div class="tabs">${tabs.map(([k, l]) => `<a href="#/section/${id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  const name = sid => { const m = members.find(m => m.student_id === sid); return m?.profiles?.full_name || m?.profiles?.email || '—'; };

  if (tab === 'matrix' || tab === 'present') {
    const present = tab === 'present';
    const act = present ? null : await activityOf(id);
    const seqs = [...new Set([...PLAN.map(p => p.seq), ...asg.map(a => a.sequence)])].sort((a, b) => a - b);
    const rows = members.map((m, i) => {
      const cells = seqs.map(sq => {
        const a = asg.find(a => a.student_id === m.student_id && a.sequence === sq);
        if (!a) return '<td><span class="mx-empty" title="لم يبدأ">—</span></td>';
        const st = stages.filter(s => s.assignment_id === a.id);
        const dots = st.map(s => {
          const late = s.due_at && ['open', 'returned'].includes(s.status) && new Date() > new Date(s.due_at);
          return `<span class="dot d-${s.status}${s.resubmits ? ' rs' : ''}" title="المرحلة ${stPos(s, st)}: ${esc(STAFF_STATUS_LABEL[s.status])}${s.resubmits ? ` · أُعيدت ${s.resubmits}` : ''}${late ? ' (متأخر)' : ''}" style="${late ? 'outline:2px solid var(--bad)' : ''}"></span>`;
        }).join('');
        const done = st.length && st.every(s => DONE.includes(s.status));
        const late = st.some(s => s.due_at && ['open', 'returned'].includes(s.status) && new Date() > new Date(s.due_at));
        let lab;
        if (done) lab = `<div class="mx-f mx-done">تمّت${present ? '' : a.final_score != null ? `<span class="mx-tag">${gradeText(a)}</span>` : '<span class="mx-tag">بلا درجة</span>'}</div>`;
        else {
          const k = st.findIndex(s => !DONE.includes(s.status));
          const rs = st[k]?.status === 'returned';
          const frac = `${(k + 1).toLocaleString('ar-EG')}/${st.length.toLocaleString('ar-EG')}`;
          lab = `<div class="mx-f${late ? ' mx-late' : rs ? ' mx-rs' : ''}">${frac}${rs ? '<span class="mx-tag">إعادة</span>' : ''}${late ? '<span class="mx-tag">متأخر</span>' : ''}</div>`;
        }
        const nRs = st.reduce((t, s) => t + (s.resubmits || 0), 0);
        if (nRs && !present) lab += `<div class="small" style="color:var(--resub)">مرات الإعادة: ${nRs}</div>`;
        const inner = `${lab}<div title="${esc(a.title)}">${dots}</div>`;
        return `<td>${present ? inner : `<a href="#/assignment/${a.id}" style="text-decoration:none;color:inherit;display:block">${inner}</a>`}</td>`;
      }).join('');
      const label = (present && !sectionPage._names ? `طالب ${i + 1}` : esc(m.profiles?.full_name || m.profiles?.email)) + (act ? `<div class="small">آخر ظهور: ${seenHtml(act[m.student_id]?.last_seen)}</div>` : '');
      return `<tr><td>${label}</td>${cells}</tr>`;
    }).join('');
    const legend = ['locked', 'open', 'submitted', 'approved', 'returned', 'failed'].map(s => `<span class="small"><span class="dot d-${s}"></span> ${STAFF_STATUS_LABEL[s]}</span>`).join(' &nbsp; ');
    const temps = present ? [] : await q(sb.from('case_templates').select('id,content'));
    const th = sq => { const p = planOf(sq); const a = asg.find(a => a.sequence === sq); const have = temps.some(t => t.content?.role === p?.role); return `<th>${present || !p ? `القضية ${sq}` : `<a href="#/plan/${id}/${sq}" title="عرض القضية وتعديلها">القضية ${sq}</a>${have ? '' : '<div class="small" style="color:var(--warn)">لم تُكتب هذه القضية بعد</div>'}`}<div class="small muted">${esc(ROLE_LABEL[p?.role || a?.role] || '')}</div>${p ? `<div class="small muted">${weeksText(p)}</div>` : ''}</th>`; };
    $app.innerHTML = (present ? `<h1>${esc(sec.title)}</h1>` : head) + `
      ${sec.no_wait && !present ? `<div class="feedback returned" style="margin-bottom:10px"><strong>التقدّم دون انتظار التقييم مفعّل</strong> · تُفتح للطلاب المرحلة التالية فور التسليم. <a href="#/section/${id}/students">إيقافه</a></div>` : ''}
      <div class="spread"><div>${legend} &nbsp; <span class="small"><span class="dot d-open" style="outline:2px solid var(--bad)"></span> متأخر</span> &nbsp; <span class="small"><span class="dot d-approved rs"></span> مرّت بإعادة</span></div>
      <div class="row">${present ? `<button class="btn ghost" id="names">${sectionPage._names ? 'إخفاء الأسماء' : 'إظهار الأسماء'}</button><a class="btn ghost" href="#/section/${id}/matrix" style="text-decoration:none">خروج من وضع العرض</a>` : `<a href="#/section/${id}/present">وضع العرض للقاء الأسبوعي</a> · <button class="btn ghost" id="export">تصدير الدرجات (Excel)</button>`}</div></div>
      <div class="card" style="overflow:auto;padding:0;margin-top:12px"><table class="matrix"><tr><th>الطالب</th>${seqs.map(th).join('')}</tr>${rows || `<tr><td colspan="${seqs.length + 1}" class="muted">لا طلاب بعد.</td></tr>`}</table></div>`;
    const nb = document.getElementById('names');
    if (nb) nb.onclick = () => { sectionPage._names = !sectionPage._names; sectionPage(id, 'present'); };
    const ex = document.getElementById('export');
    if (ex) ex.onclick = () => exportGrades(members, asg, stages);
    return;
  }

  if (tab === 'queue') {
    const waiting = stages.filter(s => s.status === 'submitted');
    const subs = waiting.length ? await q(sb.from('submissions').select('stage_id,submitted_at,is_late,version').in('stage_id', waiting.map(s => s.id)).order('submitted_at')) : [];
    const latest = {}; subs.forEach(s => latest[s.stage_id] = s);
    const list = waiting.map(s => ({ s, sub: latest[s.id], a: asg.find(a => a.id === s.assignment_id) })).sort((x, y) => new Date(x.sub?.submitted_at) - new Date(y.sub?.submitted_at));
    const inq = await q(sb.from('inquiries').select('id').eq('section_id', id).is('answer', null));
    const ungraded = asg.filter(a => { const st = stages.filter(s => s.assignment_id === a.id); return a.final_score == null && st.length && st.every(s => DONE.includes(s.status)); });
    $app.innerHTML = head + `
      ${ungraded.length ? `<div class="card"><strong>قضايا انتهت مراحلها وتنتظر درجتها</strong>${ungraded.map(a => `<div><a href="#/assignment/${a.id}">${esc(name(a.student_id))}: ${esc(a.title)}</a></div>`).join('')}</div>` : ''}
      ${inq.length ? `<div class="card"><a href="#/section/${id}/inquiries">${inq.length} استفسار بانتظار ردّك</a></div>` : ''}
      <div class="card" style="padding:0"><table><tr><th>الطالب</th><th>القضية</th><th>المرحلة</th><th>سُلّمت</th><th></th></tr>
      ${list.map(({ s, sub, a }) => `<tr><td>${esc(name(a.student_id))}</td><td>${esc(a.title)}</td><td>${stPos(s, stages)}: ${esc(s.title)}${sub?.version > 1 ? ` (نسخة ${sub.version})` : ''} ${s.resubmits ? '<span class="badge b-resub">نسخة معدّلة بعد الإعادة</span>' : ''}</td>
        <td>${dual(sub?.submitted_at, true)} ${sub?.is_late ? '<span class="badge b-late">متأخر</span>' : ''}</td><td><a href="#/assignment/${a.id}">مراجعة</a></td></tr>`).join('') || '<tr><td colspan="5" class="muted">لا تسليمات بانتظار المراجعة.</td></tr>'}</table></div>`;
    return;
  }

  if (tab === 'students') {
    const reqs = await q(sb.from('join_requests').select('*').eq('section_id', id).order('created_at'));
    const resets = await q(sb.from('password_reset_requests').select('*').eq('section_id', id).eq('status', 'pending').order('created_at'));
    const pending = reqs.filter(r => r.status === 'pending');
    // القضايا المكتملة من خطة الشعبة، لزر «فتح كل القضايا»
    const allTemps = await q(sb.from('case_templates').select('id,title,content').order('created_at'));
    const openPlan = PLAN.map(p => ({ seq: p.seq, role: p.role, template: allTemps.find(t => t.content?.role === p.role && caseReady(t.content))?.id })).filter(p => p.template);
    // الطلاب الذين لم تُسند إليهم أي قضية (ولو مخفية)
    const anyAsg = await q(sb.from('case_assignments').select('student_id').eq('section_id', id));
    const noCase = members.filter(m => !anyAsg.some(a => a.student_id === m.student_id)).map(m => m.student_id);
    const firstT = allTemps.find(t => t.id === openPlan.find(p => p.seq === 1)?.template);
    const act = await activityOf(id);
    let h = head;
    if (noCase.length) h += '<div class="card"><div class="spread"><div><strong>توزيع القضية الأولى</strong><div class="small muted">' + noCase.length + ' من الطلاب لم تُسند إليهم قضية بعد. تُسند إليهم القضية الأولى وتُفتح مرحلتها الأولى من اليوم، ثم تتوالى القضايا تلقائياً.</div></div>' +
      (firstT ? '<button class="btn" id="dist-all">إسناد القضية الأولى إلى ' + noCase.length + ' من الطلاب</button>' : '<span class="small" style="color:var(--bad)">لا توجد قضية أولى مكتملة في البنك.</span>') + '</div></div>';
    h += '<div class="card"><div class="spread"><div><span class="muted small">رمز الشعبة</span><div style="font-size:28px;font-weight:700;letter-spacing:6px" dir="ltr">' + esc(sec.join_code) + '</div></div>' +
      '<div class="row">' + (sec.join_open ? '<span class="badge b-approved">التسجيل مفتوح</span>' : '<span class="badge b-locked">التسجيل مغلق</span>') +
      '<button class="btn ghost" id="j-toggle">' + (sec.join_open ? 'إيقاف التسجيل' : 'فتح التسجيل') + '</button><button class="btn ghost" id="j-regen">تغيير الرمز</button></div></div>' +
      '<p class="small muted" style="margin-bottom:0">أرسل للطلاب: افتحوا tahkim-sim.github.io، واضغطوا «المحاكاة التحكيمية» ثم «تسجيل جديد»، واكتبوا رمز الشعبة ' + esc(sec.join_code) + '.</p></div>';
    h += '<div class="card"><div class="spread"><div><strong>خريطة القضايا عند الطلاب</strong><div class="small muted">تُظهر للطالب أرقام القضايا السبع وأدوارها وموضعه منها، دون أي تفاصيل أخرى.</div></div>' +
      '<div class="row">' + (sec.show_map ? '<span class="badge b-approved">ظاهرة</span>' : '<span class="badge b-locked">مخفية</span>') +
      '<button class="btn ghost" id="map-toggle">' + (sec.show_map ? 'إخفاء الخريطة' : 'إظهار الخريطة') + '</button></div></div></div>';
    h += '<div class="card"><div class="spread"><div><strong>التقدّم دون انتظار التقييم</strong><div class="small muted">عند تشغيله تُفتح للطالب المرحلة التالية فور تسليمه، وتبقى المسلّمة بانتظار مراجعتك. يناسب غيابك المؤقت كالسفر، وأوقفه عند عودتك.</div></div>' +
      '<div class="row">' + (sec.no_wait ? '<span class="badge b-late">مفعّل</span>' : '<span class="badge b-locked">موقوف</span>') +
      '<button class="btn ghost" id="nowait-toggle">' + (sec.no_wait ? 'إيقاف' : 'تشغيل') + '</button></div></div></div>';
    h += '<h2>طلبات الانضمام' + (pending.length ? ' (' + pending.length + ')' : '') + '</h2><div class="card" style="padding:0"><table><tr><th>الاسم</th><th>الرقم الجامعي</th><th>التاريخ</th><th></th></tr>';
    h += pending.map(r => '<tr><td>' + esc(r.full_name) + '</td><td dir="ltr">' + esc(r.university_id) + '</td><td class="small">' + dual(r.created_at, true) + '</td><td><div class="row"><button class="btn" data-approve="' + r.id + '">قبول</button><button class="btn ghost" data-reject="' + r.id + '">رفض</button></div></td></tr>').join('') || '<tr><td colspan="4" class="muted">لا طلبات جديدة.</td></tr>';
    h += '</table></div>';
    if (resets.length) {
      h += '<h2>طلبات كلمة مرور جديدة (' + resets.length + ')</h2><div class="card" style="padding:0"><table><tr><th>الطالب</th><th>التاريخ</th><th></th></tr>';
      h += resets.map(r => '<tr><td>' + esc(name(r.student_id)) + '</td><td class="small">' + dual(r.created_at, true) + '</td><td><div class="row"><button class="btn" data-reset-ok="' + r.id + '">إرسال رابط كلمة مرور جديدة</button><button class="btn ghost" data-reset-no="' + r.id + '">رفض</button></div></td></tr>').join('');
      h += '</table></div>';
    }
    h += '<h2>طلاب الشعبة (' + members.length + ')</h2><div class="card" style="padding:0"><table><tr><th>الاسم</th><th>الرقم الجامعي</th><th>البريد</th>' + (act ? '<th>آخر ظهور</th><th title="عدد الأيام التي دخل فيها المنصة في آخر 14 يوماً">أيام النشاط (١٤ يوماً)</th>' : '') + (ME.role === 'supervisor' ? '<th>فتح الدخول بعد انتهاء الشعبة حتى</th>' : '') + '<th></th></tr>';
    h += members.map(m => '<tr><td>' + esc(m.profiles && m.profiles.full_name) + '</td><td dir="ltr">' + esc(m.profiles && m.profiles.university_id) + '</td><td dir="ltr">' + esc(m.profiles && m.profiles.email) + '</td>' + (act ? '<td class="small">' + seenHtml(act[m.student_id] && act[m.student_id].last_seen) + '</td><td>' + ((act[m.student_id] && act[m.student_id].days14) || 0) + '</td>' : '') +
      (ME.role === 'supervisor' ? '<td><input type="date" data-reopen="' + m.student_id + '" value="' + esc(m.reopened_until || '') + '" style="max-width:170px"></td>' : '') + '<td><div class="row">' + (firstT && noCase.includes(m.student_id) ? '<button class="btn" data-assign1="' + m.student_id + '">إسناد القضية الأولى</button>' : '') + (m.open_all ? '<span class="badge b-open">كل القضايا مفتوحة</span><button class="btn ghost" data-closeall="' + m.student_id + '">إغلاق القضايا</button>' + (openPlan.some(p => !asg.some(a => a.student_id === m.student_id && a.sequence === p.seq)) ? '<button class="btn ghost" data-openall="' + m.student_id + '">إضافة القضايا الجديدة</button>' : '') : '<button class="btn ghost" data-openall="' + m.student_id + '">فتح كل القضايا</button>') + '<button class="btn ghost" data-remove="' + m.student_id + '">إزالة من الشعبة</button></div></td></tr>').join('') || '<tr><td colspan="4" class="muted">لا طلاب بعد.</td></tr>';
    h += '</table></div>';
    if (ME.role === 'supervisor') {
      const staffL = await q(sb.from('profiles').select('id,full_name,email').in('role', ['instructor', 'supervisor']).order('full_name'));
      h += `<details class="card" id="sec-edit"><summary><strong>تعديل بيانات الشعبة</strong> <span class="small muted">للمشرف</span></summary>
        <div class="grid" style="margin-top:10px">
          <div><label>اسم الشعبة</label><input id="se-title" value="${esc(sec.title || '')}"></div>
          <div><label>رمز المقرر</label><input id="se-code" value="${esc(sec.course_code || '')}" placeholder="مثل: قضا 4471"></div>
          <div><label>الفصل الدراسي</label><input id="se-term" value="${esc(sec.term || '')}" placeholder="مثل: الفصل الثاني 1448هـ"></div>
          <div><label>تاريخ البداية</label><input id="se-start" type="date" value="${esc(sec.starts_on || '')}"></div>
          <div><label>تاريخ النهاية</label><input id="se-end" type="date" value="${esc(sec.ends_on || '')}"></div>
          <div><label>أستاذ المقرر</label><select id="se-inst">${[].concat(staffL || []).map(x => `<option value="${x.id}" ${x.id === sec.instructor_id ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select></div>
        </div>
        <div class="row" style="margin-top:10px"><button class="btn" id="se-save">حفظ</button></div></details>`;
    }
    $app.innerHTML = h;
    const seSave = document.getElementById('se-save');
    if (seSave) seSave.onclick = async () => {
      const v = k => document.getElementById(k).value.trim();
      if (!v('se-title') || !v('se-start') || !v('se-end')) return toast('اكتب اسم الشعبة وتاريخي البداية والنهاية.');
      if (v('se-end') < v('se-start')) return toast('تاريخ النهاية قبل تاريخ البداية.');
      try { seSave.disabled = true; await q(sb.from('sections').update({ title: v('se-title'), course_code: v('se-code') || null, term: v('se-term') || null, starts_on: v('se-start'), ends_on: v('se-end'), instructor_id: v('se-inst') }).eq('id', id)); toast('حُفظت بيانات الشعبة.'); sectionPage(id, 'students'); } catch (e) { seSave.disabled = false; fail(e); }
    };
    document.getElementById('nowait-toggle').onclick = async () => {
      if (!sec.no_wait && !await ask('<h3>التقدّم دون انتظار التقييم</h3><p>ستُفتح لكل طالب في الشعبة المرحلة التالية فور تسليمه، وتُسند إليه القضية التالية إذا سلّم آخر مرحلة. ولا يُغلق ما فُتح لهم عند إيقافه.</p>', 'تشغيل')) return;
      try { await q(sb.from('sections').update({ no_wait: !sec.no_wait }).eq('id', id)); sectionPage(id, 'students'); } catch (e) { fail(e); }
    };
    document.getElementById('map-toggle').onclick = async () => { try { await q(sb.from('sections').update({ show_map: !sec.show_map }).eq('id', id)); sectionPage(id, 'students'); } catch (e) { fail(e); } };
    document.getElementById('j-toggle').onclick = async () => { try { await q(sb.from('sections').update({ join_open: !sec.join_open }).eq('id', id)); sectionPage(id, 'students'); } catch (e) { fail(e); } };
    document.getElementById('j-regen').onclick = async () => {
      if (!await ask('<h3>تغيير رمز الشعبة</h3><p>لن يعمل الرمز القديم بعد التغيير. ولا يتأثر الطلاب المسجلون.</p>', 'تغيير')) return;
      try { await q(sb.rpc('regenerate_join_code', { p_section: id })); sectionPage(id, 'students'); } catch (e) { fail(e); }
    };
    $app.querySelectorAll('[data-approve]').forEach(b => b.onclick = async () => { try { await q(sb.rpc('decide_join', { p_request: b.dataset.approve, p_approve: true })); toast('قُبل الطالب.'); sectionPage(id, 'students'); } catch (e) { fail(e); } });
    $app.querySelectorAll('[data-reject]').forEach(b => b.onclick = async () => { try { await q(sb.rpc('decide_join', { p_request: b.dataset.reject, p_approve: false })); sectionPage(id, 'students'); } catch (e) { fail(e); } });
    $app.querySelectorAll('[data-reset-ok]').forEach(b => b.onclick = async () => {
      try {
        const mail = await q(sb.rpc('decide_reset', { p_request: b.dataset.resetOk, p_sent: true }));
        const { error } = await inviteClient.auth.signInWithOtp({ email: mail, options: { emailRedirectTo: location.origin + location.pathname + '?setpw=1', shouldCreateUser: false } });
        if (error) throw error;
        toast('أُرسل الرابط إلى الطالب.'); sectionPage(id, 'students');
      } catch (e) { fail(e); }
    });
    $app.querySelectorAll('[data-reset-no]').forEach(b => b.onclick = async () => { try { await q(sb.rpc('decide_reset', { p_request: b.dataset.resetNo, p_sent: false })); sectionPage(id, 'students'); } catch (e) { fail(e); } });
    const give1 = async sids => { const start = new Date(); for (const sid of sids) await assignCase(id, sid, firstT, firstT.content?.role || 'claimant_counsel', 1, start, 10); };
    const da = document.getElementById('dist-all');
    if (da) da.onclick = async () => {
      if (!await ask(`<h3>توزيع القضية الأولى</h3><p>تُسند «${esc(firstT.content?.title || firstT.title || '')}» إلى ${noCase.length} من الطلاب: ${esc(noCase.map(name).join('، '))}.</p>`, 'إسناد')) return;
      try { da.disabled = true; await give1(noCase); toast('وُزّعت القضية الأولى.'); sectionPage(id, 'students'); } catch (e) { da.disabled = false; fail(e); }
    };
    $app.querySelectorAll('[data-assign1]').forEach(b => b.onclick = async () => {
      try { b.disabled = true; await give1([b.dataset.assign1]); toast('أُسندت القضية الأولى.'); sectionPage(id, 'students'); } catch (e) { b.disabled = false; fail(e); }
    });
    $app.querySelectorAll('[data-openall]').forEach(b => b.onclick = async () => {
      if (!await ask(`<h3>فتح كل القضايا: ${esc(name(b.dataset.openall))}</h3><p>تُفتح له القضايا المكتملة (${openPlan.length} من ${PLAN.length}) بكل مراحلها، دون مواعيد نهائية.</p><p style="color:var(--bad)">المراحل اللاحقة تكشف أجوبة ما قبلها، فلا تفتحها لطالب متدرب إلا لحاجة.</p>`, 'فتح')) return;
      try { await q(sb.rpc('open_all_cases', { p_section: id, p_student: b.dataset.openall, p_plan: openPlan })); toast('فُتحت القضايا.'); sectionPage(id, 'students'); } catch (e) { fail(e); }
    });
    $app.querySelectorAll('[data-closeall]').forEach(b => b.onclick = async () => {
      if (!await ask(`<h3>إغلاق القضايا: ${esc(name(b.dataset.closeall))}</h3><p>تعود المراحل التي لم يسلّمها إلى حالها ومواعيدها قبل الفتح، وتُحجب عنه القضايا التي أضافها الفتح. ويبقى ما كتبه محفوظاً، ويظهر إن فُتحت له من جديد.</p>`, 'إغلاق')) return;
      try { await q(sb.rpc('close_all_cases', { p_section: id, p_student: b.dataset.closeall })); toast('أُغلقت القضايا.'); sectionPage(id, 'students'); } catch (e) { fail(e); }
    });
    $app.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
      if (!await ask('<h3>إزالة الطالب من الشعبة</h3><p>لن يرى الطالب قضايا هذه الشعبة بعد الإزالة، وتبقى أعماله محفوظة. ويستطيع أن يطلب الانضمام من جديد برمز الشعبة.</p>', 'إزالة', true)) return;
      try { await q(sb.rpc('remove_member', { p_section: id, p_student: b.dataset.remove })); toast('أُزيل الطالب من الشعبة.'); sectionPage(id, 'students'); } catch (e) { fail(e); }
    });
    $app.querySelectorAll('[data-reopen]').forEach(inp => inp.onchange = async () => {
      try { await q(sb.from('section_members').update({ reopened_until: inp.value || null }).eq('section_id', id).eq('student_id', inp.dataset.reopen)); toast('حُفظ.'); } catch (e) { fail(e); }
    });
    return;
  }

  if (tab === 'assign') {
    const temps = await q(sb.from('case_templates').select('id,title,bank,content').order('created_at'));
    const done = sq => members.length && members.every(m => asg.some(a => a.student_id === m.student_id && a.sequence === sq));
    const nextSeq = (PLAN.find(p => !done(p.seq)) || PLAN[PLAN.length - 1]).seq;
    const tOpt = t => {
      const who = [...new Set(asg.filter(a => a.template_id === t.id).map(a => name(a.student_id)))];
      return `<option value="${t.id}">${who.length ? '✓ ' : ''}${esc(t.title)}${t.bank === 'public' ? ' (البنك العام)' : ''}${who.length ? ' (أُسندت إلى: ' + esc(who.join('، ')) + ')' : ''}</option>`;
    };
    $app.innerHTML = head + `
      <div class="card"><h2 style="margin-top:0">توزيع القضايا</h2>
        <label>القضية</label><select id="as-t">${temps.map(tOpt).join('')}</select>
        <div id="as-hint" class="small muted"></div>
        <div class="grid">
          <div><label>رقم القضية في خطة الشعبة</label><select id="as-seq">${PLAN.map(p => `<option value="${p.seq}" ${p.seq === nextSeq ? 'selected' : ''}>${done(p.seq) ? '✓ ' : ''}القضية ${p.seq}: ${ROLE_LABEL[p.role]} (${stagesText(p)}، ${weeksText(p)})</option>`).join('')}</select></div>
          <div><label>تاريخ فتح المرحلة الأولى</label><input id="as-start" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
          <div><label>الدرجة العظمى للقضية</label><input id="as-max" type="number" min="1" value="10"></div>
        </div>
        <div class="small">دور الطالب: <b id="as-rolelab"></b> · <a href="javascript:void 0" id="as-chg">تغيير الدور</a></div>
        <div id="as-rolebox" style="display:none"><label>الدور (للحالات الاستثنائية)</label><select id="as-role">${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <label>الطلاب</label>
        <div id="as-studs"></div>
        <p class="small muted">يأخذ كل طالب نسخة مستقلة من القضية بمراحلها ومواعيدها، وتُحسب مواعيد المراحل من تاريخ الفتح بحسب المدد المقترحة في القضية، وتستطيع تعديلها لاحقاً.</p>
        <div class="row"><button class="btn" id="as-go">إسناد</button></div></div>`;
    const tsel = document.getElementById('as-t'), ssel = document.getElementById('as-seq'), rsel = document.getElementById('as-role');
    const sync = () => {
      const t = temps.find(t => t.id === tsel.value), sq = Number(ssel.value), p = planOf(sq);
      if (document.getElementById('as-rolebox').style.display === 'none') rsel.value = p.role;
      document.getElementById('as-rolelab').textContent = ROLE_LABEL[rsel.value];
      const tr = t?.content?.role;
      document.getElementById('as-hint').innerHTML = tr && tr !== rsel.value ? `<span style="color:var(--bad)">تنبيه: هذه القضية معدّة لدور ${esc(ROLE_LABEL[tr] || tr)}.</span>` : '';
      document.getElementById('as-studs').innerHTML = members.map(m => {
        const hasT = asg.some(a => a.student_id === m.student_id && a.template_id === tsel.value);
        const hasS = asg.find(a => a.student_id === m.student_id && a.sequence === sq);
        const note = hasT ? 'أخذ هذه القضية من قبل' : hasS ? `لديه القضية ${sq}: ${esc(hasS.title)}` : '';
        return `<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" value="${m.student_id}" ${note ? '' : 'checked'} style="width:auto"> ${esc(m.profiles?.full_name || m.profiles?.email)}${note ? ` <span class="badge b-returned">${note}</span>` : ''}</label>`;
      }).join('') || '<span class="muted">لا طلاب في الشعبة بعد.</span>';
    };
    tsel.onchange = sync; ssel.onchange = sync; rsel.onchange = sync;
    document.getElementById('as-chg').onclick = () => { document.getElementById('as-rolebox').style.display = 'block'; };
    sync();
    document.getElementById('as-go').onclick = async () => {
      const t = temps.find(t => t.id === tsel.value);
      const studs = [...document.querySelectorAll('#as-studs input[type=checkbox]:checked')].map(c => c.value);
      if (!t || !studs.length) return toast('اختر القضية والطلاب.');
      if (!caseReady(t.content)) return toast('هذه القضية غير مكتملة: أكمل وقائعها والمطلوب في كل مراحلها قبل إسنادها.');
      const role = rsel.value, seq = Number(ssel.value), max = Number(document.getElementById('as-max').value);
      if (!(max > 0)) return toast('اكتب الدرجة العظمى للقضية.');
      const start = new Date(document.getElementById('as-start').value + 'T08:00:00');
      const dup = studs.filter(sid => asg.some(a => a.student_id === sid && (a.template_id === t.id || a.sequence === seq)));
      const warn = dup.length ? `<p style="color:var(--bad)">تنبيه: ${dup.length} من الطلاب المختارين أخذوا هذه القضية أو لديهم القضية ${seq} من قبل: ${esc(dup.map(name).join('، '))}.</p>` : '';
      if (!await ask(`<h3>إسناد «${esc(t.title)}»</h3><p>إلى ${studs.length} من الطلاب، القضية ${seq} في خطة الشعبة، بدور ${esc(ROLE_LABEL[role])}.</p>${warn}`, 'إسناد')) return;
      try {
        for (const sid of studs) await assignCase(id, sid, t, role, seq, start, max);
        toast('تم الإسناد.'); location.hash = `#/section/${id}/matrix`;
      } catch (e) { fail(e); }
    };
    return;
  }

  if (tab === 'inquiries') {
    const inq = await q(sb.from('inquiries').select('*').eq('section_id', id).order('created_at', { ascending: false }));
    $app.innerHTML = head + inq.map(i => `<div class="card"><div class="spread"><strong>${esc(name(i.student_id))}</strong><span class="small muted">${dual(i.created_at, true)} · ${(() => { const x = asg.find(x => x.id === i.assignment_id); return [x ? 'القضية ' + x.sequence : '', i.stage_no ? 'المرحلة ' + stPos({ assignment_id: i.assignment_id, stage_no: i.stage_no }, stages) : 'استفسار عام'].filter(Boolean).join(' · '); })()}</span></div>
      <div style="white-space:pre-wrap">${esc(i.question)}</div>
      ${i.answer ? `<div class="feedback"><strong>ردّك</strong><div style="white-space:pre-wrap">${esc(i.answer)}</div></div>` : `<label>الرد</label><textarea data-ans="${i.id}"></textarea><div class="row" style="margin-top:8px"><button class="btn" data-reply="${i.id}">إرسال الرد</button></div>`}</div>`).join('') || head + '<div class="card muted">لا استفسارات.</div>';
    $app.querySelectorAll('[data-reply]').forEach(b => b.onclick = async () => {
      const t = $app.querySelector(`[data-ans="${b.dataset.reply}"]`).value.trim(); if (!t) return;
      try { await q(sb.from('inquiries').update({ answer: t, answered_by: ME.id, answered_at: new Date().toISOString() }).eq('id', b.dataset.reply)); toast('أُرسل الرد.'); sectionPage(id, 'inquiries'); } catch (e) { fail(e); }
    });
    return;
  }

  if (tab === 'claude') {
    $app.innerHTML = head + `
      <div class="card"><h2 style="margin-top:0">١. تصدير التسليمات لمراجعة Claude</h2>
        <p class="small muted">ينزّل ملفاً بكل تسليم بانتظار المراجعة، مع مهمة المرحلة ومعاييرها والمسائل الدقيقة في القضية. أحضر الملف إلى محادثة Claude واطلب مسودات التقييم.</p>
        <button class="btn" id="cl-export">تنزيل ملف التسليمات</button></div>
      <div class="card"><h2 style="margin-top:0">٢. استيراد مسودات التقييم</h2>
        <p class="small muted">الصق هنا النص الذي يعيده Claude. تدخل المسودات إلى صفحة كل تسليم، ولا يراها الطالب حتى تعتمدها.</p>
        <textarea id="cl-json" style="min-height:160px" dir="ltr"></textarea>
        <div class="row" style="margin-top:10px"><button class="btn" id="cl-import">استيراد</button></div></div>`;
    document.getElementById('cl-export').onclick = async () => {
      try {
        const waiting = stages.filter(s => s.status === 'submitted');
        if (!waiting.length) return toast('لا تسليمات بانتظار المراجعة.');
        const full = await q(sb.from('stages').select('id,assignment_id,stage_no,title,task,criteria').in('id', waiting.map(s => s.id)));
        const subs = await q(sb.from('submissions').select('id,stage_id,version,body,is_late,submitted_at').in('stage_id', waiting.map(s => s.id)));
        const keys = await q(sb.from('case_assignment_keys').select('*').in('assignment_id', [...new Set(full.map(s => s.assignment_id))]));
        const metrics = await q(sb.from('submission_metrics').select('*').in('submission_id', subs.map(s => s.id)));
        const items = full.map(s => {
          const sub = subs.filter(x => x.stage_id === s.id).sort((a, b) => b.version - a.version)[0];
          const a = asg.find(a => a.id === s.assignment_id);
          const tmp = document.createElement('div'); tmp.innerHTML = clean(sub.body);
          return { submission_id: sub.id, student: name(a.student_id), case: a.title, role: ROLE_LABEL[a.role], stage_no: stPos(s, stages), stage_title: s.title,
            task: s.task, criteria: s.criteria, version: sub.version, is_late: sub.is_late, paste_ratio: metrics.find(m => m.submission_id === sub.id)?.paste_ratio, active_minutes: Math.round((metrics.find(m => m.submission_id === sub.id)?.active_seconds || 0) / 60),
            answer_text: tmp.innerText, case_keys: keys.find(k => k.assignment_id === s.assignment_id)?.content };
        });
        download(`tasleemat-${sec.title}-${new Date().toISOString().slice(0, 10)}.json`, {
          instructions: 'راجع كل تسليم على معايير مرحلته والمسائل الدقيقة في القضية، وأعد مصفوفة JSON بالصيغة: [{"submission_id":"...","decision":"approved|approved_with_notes|returned","criteria_marks":[{"text":"نص المعيار","met":true,"note":"..."}],"feedback":"..."}]، ويكون في criteria_marks عنصر لكل معيار في criteria بالترتيب نفسه',
          items });
      } catch (e) { fail(e); }
    };
    document.getElementById('cl-import').onclick = async () => {
      let arr; try { const raw = document.getElementById('cl-json').value.trim(); arr = JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1)); } catch (_) { return toast('النص ليس بالصيغة المطلوبة.'); }
      try {
        const rows = arr.filter(r => r.submission_id).map(r => ({ submission_id: r.submission_id, source: 'claude_draft', decision: DECISION_LABEL[r.decision] ? r.decision : null, feedback: r.feedback || '', criteria_marks: Array.isArray(r.criteria_marks) ? r.criteria_marks : null }));
        await q(sb.from('reviews').insert(rows));
        toast(`استُورد ${rows.length} من المسودات.`); location.hash = `#/section/${id}/queue`;
      } catch (e) { fail(e); }
    };
  }
}

// ================================================================ قضايا خطة الشعبة: معاينة وتعديل قبل الإسناد
const ORD = ['', 'الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة'];
const caseReady = c => !!(c?.student_content?.facts_html && (c.stages || []).length && c.stages.every(s => s.task));
const EDIT = { dirty: false, hash: '' };
window.addEventListener('beforeunload', e => { if (EDIT.dirty) e.preventDefault(); });
const getP = (o, p) => p.split('.').reduce((x, k) => x?.[k], o);
const setP = (o, p, v) => { const ks = p.split('.'), l = ks.pop(); let x = o; ks.forEach(k => { x = x[k] ?? (x[k] = {}); }); x[l] = v; };

async function casePage(secId, seqStr, tid, editing = false, work = null) {
  const seq = Number(seqStr), p = planOf(seq);
  const { sec, members, asg } = await sectionData(secId);
  const temps = (await q(sb.from('case_templates').select('id,title,bank,owner_id,content').order('created_at')))
    .filter(t => t.content?.role === p.role || asg.some(a => a.sequence === seq && a.template_id === t.id));
  const base = `#/plan/${secId}/${seq}`;
  const t = temps.find(x => x.id === tid) || temps[0];
  EDIT.dirty = !!work; EDIT.hash = location.hash;
  const create = async () => {
    try {
      const title = `القضية ${ORD[seq]} (مسودة)`;
      const content = { title, role: p.role, summary: '', student_content: { facts_html: '', documents: [] },
        stages: p.st.map(([no, title]) => ({ no, title, task: '', criteria: [], days: p.days, weight: 0, documents: [] })),
        keys: { traps: [], reference_html: '', stage_criteria: {} } };
      const n = await q(sb.from('case_templates').insert({ title, content, owner_id: ME.id }).select('id').single());
      history.replaceState(null, '', `${base}/${n.id}`); casePage(secId, seq, n.id, true);
    } catch (e) { fail(e); }
  };
  const head = `<p class="small"><a href="#/section/${secId}/matrix">← ${esc(sec.title)}</a></p>
    <div class="row">${PLAN.map(x => `<a class="small" href="#/plan/${secId}/${x.seq}" style="${x.seq === seq ? 'font-weight:700;text-decoration:none' : ''}">القضية ${x.seq}</a>`).join(' · ')}</div>
    <h1 style="margin-top:10px">القضية ${ORD[seq]}</h1><p class="muted">دور الطالب: ${esc(ROLE_LABEL[p.role])} · ${stagesText(p)} · ${weeksText(p)}</p>`;
  if (!t) {
    $app.innerHTML = head + `<div class="card"><strong>لم تُكتب هذه القضية بعد.</strong>
      <p class="muted">مراحلها المقررة: ${p.st.map(([n, x]) => `${n}: ${x}`).join('، ')}.</p>
      <button class="btn" id="c-new">إنشاء مسودة القضية وكتابتها</button></div>`;
    document.getElementById('c-new').onclick = create; return;
  }
  const c = work || JSON.parse(JSON.stringify(t.content || {}));
  c.title = c.title || t.title;
  c.student_content = c.student_content || {}; c.keys = c.keys || {};
  const canEdit = ME.role === 'supervisor' || t.owner_id === ME.id;
  const none = '<p class="muted small">لم يُكتب بعد.</p>';
  const html = path => { const v = getP(c, path) || ''; return editing
    ? `<div class="toolbar"><button type="button" data-cmd="bold"><b>عريض</b></button><button type="button" data-cmd="insertOrderedList">ترقيم</button><button type="button" data-cmd="insertUnorderedList">بنود</button></div><div class="editor" style="min-height:110px" contenteditable="true" data-p="${path}" data-t="html">${clean(v)}</div>`
    : (v ? clean(v) : none); };
  const text = (path, label) => `<div><label>${label}</label><input data-p="${path}" data-t="text" value="${esc(getP(c, path) ?? '')}"></div>`;
  const lines = path => { const v = getP(c, path) || []; return editing ? `<textarea data-p="${path}" data-t="lines" placeholder="كل معيار في سطر">${esc(v.join('\n'))}</textarea>` : (v.length ? `<ul>${v.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : none); };
  const docs = path => { const v = getP(c, path) || []; return v.map((d, i) => editing
    ? `<div class="doc"><div class="spread"><strong>مستند ${i + 1}</strong><button type="button" class="linkish" data-del="${path}.${i}">حذف المستند</button></div>${text(`${path}.${i}.title`, 'عنوان المستند')}<label>نص المستند</label>${html(`${path}.${i}.body_html`)}</div>`
    : `<details class="doc"><summary>${esc(d.title)}</summary>${clean(d.body_html)}</details>`).join('') + (editing ? `<button type="button" class="linkish" data-add="${path}">+ إضافة مستند</button>` : v.length ? '' : '<p class="muted small">لا مستندات.</p>'); };
  const see = '<span class="vis-chip">يراه الطالب</span>', only = '<span class="so-chip">يظهر لك فقط</span>';
  const traps = c.keys.traps || [];
  const trapHtml = editing
    ? traps.map((x, i) => `<div class="mark-row"><div class="grid">${text(`keys.traps.${i}.stage`, 'المرحلة')}${text(`keys.traps.${i}.basis`, 'السند')}${text(`keys.traps.${i}.trap`, 'المسألة الدقيقة')}${text(`keys.traps.${i}.answer`, 'وجه الصواب')}</div><button type="button" class="linkish" data-del="keys.traps.${i}">حذف المسألة</button></div>`).join('') + '<button type="button" class="linkish" data-add="keys.traps">+ إضافة مسألة دقيقة</button>'
    : traps.length ? `<table><tr><th>المرحلة</th><th>المسألة الدقيقة</th><th>وجه الصواب</th><th>السند</th></tr>${traps.map(x => `<tr><td>${esc(x.stage)}</td><td>${esc(x.trap)}</td><td>${esc(x.answer)}</td><td>${esc(x.basis)}</td></tr>`).join('')}</table>` : none;
  const given = asg.filter(a => a.template_id === t.id);
  const who = a => { const m = members.find(m => m.student_id === a.student_id); return esc(m?.profiles?.full_name || m?.profiles?.email || '—'); };
  const bar = editing ? '<div class="row"><button class="btn" data-save>حفظ التعديلات</button><button class="btn ghost" data-cancel>إلغاء</button></div>'
    : `<div class="row">${canEdit ? '<button class="btn" data-edit>تعديل القضية</button>' : '<span class="muted small">هذه القضية من البنك العام، ولا يعدّلها إلا صاحبها أو المشرف.</span>'}<a href="#/section/${secId}/assign">إسنادها إلى الطلاب</a></div>`;
  $app.innerHTML = head + `
    ${temps.length > 1 && !editing ? `<div class="card"><strong>القضايا المعدّة لهذا الدور</strong>${temps.map(x => `<div>${x.id === t.id ? '◂ ' + esc(x.title) : `<a href="${base}/${x.id}">${esc(x.title)}</a>`}</div>`).join('')}</div>` : ''}
    <div class="card"><div class="spread">${editing ? `<div style="flex:1">${text('title', 'عنوان القضية')}</div>` : `<h2 style="margin:0">${esc(t.title)}</h2>`}${caseReady(c) ? '' : '<span class="badge b-submitted">غير مكتملة</span>'}</div>
      ${given.length ? `<p class="small">أُسندت إلى: ${given.map(a => `<a href="#/assignment/${a.id}">${who(a)}</a>`).join('، ')}. لكل طالب نسخة مستقلة، فالتعديل هنا يسري على من تُسند إليه لاحقاً، أما نسخة من أُسندت إليه فتُعدّل من صفحته.</p>` : '<p class="small muted">لم تُسند بعد إلى أي طالب في هذه الشعبة، ولا يراها الطلاب.</p>'}
      <div style="margin-top:10px">${bar}</div></div>
    <div class="card"><h2 style="margin-top:0">الوقائع ${see}</h2>${html('student_content.facts_html')}<h2>المستندات ${see}</h2>${docs('student_content.documents')}</div>
    ${(c.stages || []).map((s, i) => `<div class="card"><h2 style="margin-top:0">المرحلة ${i + 1}: ${esc(s.title)}</h2>
      ${editing ? `<div class="grid">${text(`stages.${i}.title`, 'عنوان المرحلة')}<div><label>مدة المرحلة بالأيام</label><input type="number" min="1" data-p="stages.${i}.days" data-t="num" value="${esc(s.days || 4)}"></div></div>` : `<p class="small muted">المدة: ${esc(s.days || 4)} أيام</p>`}
      <h3>المطلوب من الطالب ${see}</h3>${html(`stages.${i}.task`)}
      <h3>معايير التقييم ${see}</h3>${lines(`stages.${i}.criteria`)}
      <h3>مستندات المرحلة ${see}</h3>${docs(`stages.${i}.documents`)}
      <div class="staff-only">${only}<strong>معايير أستاذ المقرر التفصيلية</strong>${lines(`keys.stage_criteria.${s.no || i + 1}`)}</div></div>`).join('')}
    <div class="card staff-only">${only}<h2 style="margin-top:0">المسائل الدقيقة</h2>${trapHtml}<h2>الحكم المرجعي</h2>${html('keys.reference_html')}</div>
    ${editing ? `<div class="card">${bar}</div>` : ''}`;

  $app.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => casePage(secId, seq, t.id, true));
  if (!editing) return;
  const collect = () => { $app.querySelectorAll('[data-p]').forEach(el => {
    const k = el.dataset.t;
    setP(c, el.dataset.p, k === 'html' ? (el.textContent.trim() ? clean(el.innerHTML) : '') : k === 'lines' ? el.value.split('\n').map(x => x.trim()).filter(Boolean) : k === 'num' ? Number(el.value) || 4 : el.value.trim());
  }); return c; };
  const redraw = async () => { const y = window.scrollY; await casePage(secId, seq, t.id, true, c); window.scrollTo(0, y); };
  $app.oninput = e => { if (e.target.closest?.('[data-p]')) EDIT.dirty = true; };
  $app.querySelectorAll('.toolbar button').forEach(b => b.onmousedown = e => { e.preventDefault(); document.execCommand(b.dataset.cmd, false, null); });
  $app.querySelectorAll('.editor').forEach(ed => ed.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }));
  $app.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { collect(); const k = b.dataset.add; setP(c, k, [...(getP(c, k) || []), k === 'keys.traps' ? { stage: '', trap: '', answer: '', basis: '' } : { title: '', body_html: '' }]); redraw(); });
  $app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { collect(); const ks = b.dataset.del.split('.'), i = Number(ks.pop()), k = ks.join('.'); setP(c, k, getP(c, k).filter((_, j) => j !== i)); redraw(); });
  $app.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => { if (EDIT.dirty && !await ask('<h3>إلغاء التعديل</h3><p>ستضيع التعديلات التي لم تحفظها.</p>', 'إلغاء التعديل', true)) return; casePage(secId, seq, t.id); });
  $app.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
    collect(); if (!c.title) return toast('اكتب عنوان القضية.');
    try {
      const ok = await q(sb.from('case_templates').update({ title: c.title, content: c, updated_at: new Date().toISOString() }).eq('id', t.id).select('id'));
      if (!ok.length) throw new Error('لا صلاحية لتعديل هذه القضية.');
      toast('حُفظت القضية.'); casePage(secId, seq, t.id);
    } catch (e) { fail(e); }
  });
}

// إرسال رابط الدخول لطالب: عميل منفصل لا يمسّ جلسة أستاذ المقرر
const inviteClient = supabase.createClient(window.APP_CONFIG.url, window.APP_CONFIG.key, { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'invite-sender' } });
async function sendInvite(email, full_name = '') {
  email = normEmail(email);
  const { error } = await inviteClient.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true, data: { full_name } } });
  if (error) throw error;
}

async function assignCase(sectionId, studentId, t, role, seq, start, max) {
  const c = t.content || {};
  const a = await q(sb.from('case_assignments').insert({ section_id: sectionId, student_id: studentId, template_id: t.id, role, title: c.title || t.title, sequence: seq, max_score: max, student_content: c.student_content || {} }).select().single());
  await q(sb.from('case_assignment_keys').insert({ assignment_id: a.id, content: c.keys || {} }));
  const rows = (c.stages || []).map((s, i) => {
    const days = Number(s.days) || 4;
    return { assignment_id: a.id, stage_no: s.no || i + 1, title: s.title || '', task: s.task || '', criteria: s.criteria || [], weight: s.weight || 0,
      documents: s.documents || [], duration_days: days, due_at: i === 0 ? dueFrom(start, days).toISOString() : null,
      status: i === 0 ? 'open' : 'locked', opened_at: i === 0 ? new Date().toISOString() : null };
  });
  if (rows.length) await q(sb.from('stages').insert(rows));
}

// مؤشر التشابه بين تسليمات الطلاب في المرحلة نفسها (لأستاذ المقرر فقط)
const AR_NORM = t => String(t || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ')
  .replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/[^\u0621-\u064A0-9a-zA-Z\u0660-\u0669]+/g, ' ').trim().split(/\s+/).filter(Boolean);
function shingles(text, n = 5) {
  const w = AR_NORM(text), out = new Set();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
}
async function similarityFor(a, stages, subs) {
  const res = {};
  try {
    let pq = sb.from('case_assignments').select('id,student_id,profiles(full_name,email)').neq('id', a.id);
    pq = a.template_id ? pq.eq('template_id', a.template_id) : pq.eq('section_id', a.section_id).eq('sequence', a.sequence);
    const peers = await q(pq);
    if (!peers.length) return res;
    const pst = await q(sb.from('stages').select('id,assignment_id,stage_no').in('assignment_id', peers.map(p => p.id)));
    if (!pst.length) return res;
    const psub = await q(sb.from('submissions').select('stage_id,version,body').in('stage_id', pst.map(x => x.id)));
    const latest = {};
    for (const x of psub) if (!latest[x.stage_id] || latest[x.stage_id].version < x.version) latest[x.stage_id] = x;
    const common = shingles([AR_NORM(a.student_content?.facts_html).join(' '), ...(a.student_content?.documents || []).map(d => AR_NORM(d.body_html).join(' '))].join(' '));
    for (const s of stages) {
      const mine = subs.filter(x => x.stage_id === s.id).pop();
      if (!mine) continue;
      const base = new Set([...common, ...shingles(s.task), ...(s.documents || []).flatMap(d => [...shingles(d.body_html)])]);
      const others = pst.filter(x => x.stage_no === s.stage_no && latest[x.id]).map(x => ({ p: peers.find(p => p.id === x.assignment_id), sh: shingles(latest[x.id].body) }));
      if (!others.length) continue;
      const freq = {};
      for (const o of others) for (const g of o.sh) freq[g] = (freq[g] || 0) + 1;
      const crowd = others.length >= 3 ? Math.ceil(others.length * 0.5) : Infinity;
      const keep = set => new Set([...set].filter(g => !base.has(g) && (freq[g] || 0) < crowd));
      const m = keep(shingles(mine.body));
      if (m.size < 15) { res[s.id] = { tiny: true, n: others.length }; continue; }
      let best = null;
      for (const o of others) {
        const os = keep(o.sh); if (os.size < 15) continue;
        let inter = 0; for (const g of m) if (os.has(g)) inter++;
        const pct = Math.round(100 * inter / Math.min(m.size, os.size));
        if (!best || pct > best.pct) best = { pct, p: o.p };
      }
      res[s.id] = best ? { ...best, n: others.length } : { tiny: true, n: others.length };
    }
  } catch (e) { console.warn('similarity', e); }
  return res;
}
function simHtml(r) {
  if (!r) return '';
  if (r.tiny || !r.p) return '';
  const who = esc(r.p.profiles?.full_name || r.p.profiles?.email || 'طالب آخر');
  const lvl = r.pct >= 50 ? 'hi' : r.pct >= 25 ? 'mid' : 'lo';
  const txt = lvl === 'lo' ? `لا تشابه لافت مع تسليمات زملائه (أعلى نسبة ${r.pct}%)` : `تشابه ${r.pct}% مع تسليم <a href="#/assignment/${r.p.id}">${who}</a>`;
  return `<div class="sim sim-${lvl}"><span class="so-chip">يظهر لك فقط</span>${txt}</div>`;
}

async function staffAssignment(id) {
  const a = await q(sb.from('case_assignments').select('*,profiles(full_name,email),sections(title)').eq('id', id).single());
  const stages = await q(sb.from('stages').select('*').eq('assignment_id', id).order('stage_no'));
  const keys = await q(sb.from('case_assignment_keys').select('content').eq('assignment_id', id).maybeSingle());
  const subs = stages.length ? await q(sb.from('submissions').select('*').in('stage_id', stages.map(s => s.id)).order('version')) : [];
  const metrics = subs.length ? await q(sb.from('submission_metrics').select('*').in('submission_id', subs.map(s => s.id))) : [];
  const revs = subs.length ? await q(sb.from('reviews').select('*').in('submission_id', subs.map(s => s.id)).order('created_at')) : [];
  const k = keys?.content || {};
  const sim = await similarityFor(a, stages, subs);

  const html = stages.map(s => {
    const ss = subs.filter(x => x.stage_id === s.id);
    const last = ss[ss.length - 1];
    const m = last && metrics.find(m => m.submission_id === last.id);
    const draft = last && revs.filter(r => r.submission_id === last.id && !r.released).pop();
    const done = last && revs.find(r => r.submission_id === last.id && r.released);
    const num = stPos(s, stages).toLocaleString('ar-EG');
    const sec = (label, body) => body ? `<div class="sec"><div class="sec-lb">${label}</div><div class="sec-bd">${body}</div></div>` : '';
    const isDone = DONE.includes(s.status) && !(last && !done);
    const state = `<span class="stg-state st-${esc(s.status)}">${esc(STAFF_STATUS_LABEL[s.status] || s.status)}</span>`;
    const headInner = `<span class="stg-no">${num}</span><div class="stg-hx"><div class="stg-t">${esc(s.title)}</div><div class="stg-meta">${state}${s.resubmits ? ` · أُعيدت ${Number(s.resubmits).toLocaleString('ar-EG')}` : ''}${s.due_at ? ` · ${s.status === 'returned' ? 'مهلة الإعادة حتى' : 'ينتهي'} ${dual(s.due_at, true)}` : ''}</div></div>`;
    return `<${isDone ? 'details' : 'section'} class="stg${isDone ? ' stg-done' : ''}">
      ${isDone ? `<summary><span class="stg-no">${num}</span><span class="stg-t">${esc(s.title)}</span>${state}</summary><div class="stg-in">` : `<div class="stg-head">${headInner}</div>`}
      ${sec('المطلوب', clean(s.task))}
      ${sec('المعايير', (s.criteria || []).length ? `<ul class="crit">${s.criteria.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '')}
      ${sec('المستندات', (s.documents || []).map(d => `<details class="doc"><summary>${esc(d.title)}</summary>${clean(d.body_html)}</details>`).join(''))}
      ${((k.stage_criteria || {})[s.stage_no] || []).length ? `<div class="staff-only"><span class="so-chip">يظهر لك فقط</span><strong>معايير أستاذ المقرر التفصيلية</strong><ul>${k.stage_criteria[s.stage_no].map(c => `<li>${esc(c)}</li>`).join('')}</ul>${(k.traps || []).filter(t => String(t.stage) === String(s.stage_no)).length ? `<strong>المسائل الدقيقة في هذه المرحلة</strong><ul>${k.traps.filter(t => String(t.stage) === String(s.stage_no)).map(t => `<li>${esc(t.trap)}: ${esc(t.answer)} (${esc(t.basis)})</li>`).join('')}</ul>` : ''}</div>` : ''}
      ${['open', 'returned', 'submitted'].includes(s.status) ? `<div class="stg-actions"><button class="btn ghost bad-ghost" data-fail="${s.id}" data-no="${stPos(s, stages)}">لم يجتز وإغلاق المرحلة</button><span class="small muted">ولو لم يسلّم، كأن يتأخر عن الموعد</span></div>` : ''}
      ${s.status === 'failed' ? `<div class="sec"><div class="sec-lb">القرار</div><div class="sec-bd"><strong style="color:var(--bad)">لم يجتز</strong>${s.close_note ? ` · ${esc(s.close_note)}` : ''}<div style="margin-top:6px"><button class="btn ghost" data-reopen="${s.id}">التراجع وإعادة فتح المرحلة</button></div></div></div>` : ''}
      <details class="stg-set"><summary>إعدادات المرحلة: الموعد والحالة والمهمة والمعايير والأحداث الطارئة</summary>
      <div class="grid">
        <div><label>الموعد النهائي</label><input type="datetime-local" data-due="${s.id}" value="${s.due_at ? new Date(new Date(s.due_at) - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : ''}">${!s.due_at && s.duration_days ? `<div class="small muted">يُحسب عند انفتاح المرحلة</div>` : ''}</div>
        <div><label>مدة المرحلة بالأيام</label><input type="number" min="1" data-days="${s.id}" value="${s.duration_days || ''}"></div>
        <div><label>الحالة</label><select data-status="${s.id}">${Object.keys(STAFF_STATUS_LABEL).map(k => `<option value="${k}" ${k === s.status ? 'selected' : ''}>${STAFF_STATUS_LABEL[k]}</option>`).join('')}</select></div>
      </div>
        <label>المهمة <span class="vis-chip">يراها الطالب</span></label><textarea data-task="${s.id}">${esc(s.task)}</textarea>
        <label>معايير التقييم (كل معيار في سطر) <span class="vis-chip">يراها الطالب</span></label><textarea data-crit="${s.id}">${esc((s.criteria || []).join('\n'))}</textarea>
        <div class="staff-only"><span class="so-chip">يظهر لك فقط</span><label>معايير أستاذ المقرر التفصيلية (كل معيار في سطر)</label><textarea data-scrit="${s.stage_no}">${esc(((k.stage_criteria || {})[s.stage_no] || []).join('\n'))}</textarea></div>
        <div class="row" style="margin-top:8px"><button class="btn ghost" data-savestage="${s.id}">حفظ تعديل المرحلة</button></div>
        <h3>إضافة حدث طارئ أو طلب إلى هذه المرحلة</h3>
        <input data-evt-title="${s.id}" placeholder="عنوان المستند، مثل: طلب ردّ المحكّم">
        <textarea data-evt-body="${s.id}" placeholder="نص المستند كما يصل إلى الطالب"></textarea>
        <div class="row" style="margin-top:8px"><button class="btn ghost" data-addevt="${s.id}">إضافة إلى مستندات المرحلة</button></div>
      </details>
      ${ss.length ? `<div class="sec"><div class="sec-lb">${ss.length > 1 ? 'التسليمات' : 'التسليم'}</div><div class="sec-bd">` + simHtml(sim[s.id]) + ss.map(x => {
        const mm = metrics.find(m => m.submission_id === x.id);
        return `<details class="doc" ${x === last ? 'open' : ''}><summary>النسخة ${x.version} · ${dual(x.submitted_at, true)} ${x.is_late ? `<span class="badge b-late">متأخر ${lateBy(s.due_at, x.submitted_at)}</span>` : ''} · <span class="so-inline">نسبة اللصق: <strong>${mm ? mm.paste_ratio + '%' : '—'}</strong> · وقت الكتابة الفعلي: <strong>${mm ? (mm.active_seconds >= 60 ? fmtLeft(mm.active_seconds * 1000) : 'أقل من دقيقة') : '—'}</strong></span></summary><div class="rendered">${clean(x.body)}</div></details>`;
      }).join('') + '</div></div>' : '<div class="sec"><div class="sec-lb">التسليم</div><div class="sec-bd muted">لم يسلّم بعد.</div></div>'}
      ${last && !done ? `<div class="card staff-only">
        <span class="so-chip">يظهر لك فقط حتى تعتمده</span><h3 style="margin-top:0">قرارك ${draft?.source === 'claude_draft' ? '<span class="badge b-open">مسودة من Claude</span>' : ''}</h3>
        <div class="grid"><div><label>القرار</label><div class="dec-row"><select data-dec="${last.id}"><option value="">اختر</option>${Object.entries(DECISION_LABEL).map(([k, v]) => `<option value="${k}" ${draft?.decision === k ? 'selected' : ''}>${v}</option>`).join('')}</select>${(s.criteria || []).length ? `<label class="mark-all"><input type="checkbox" data-markall="${last.id}" ${s.criteria.every((c, i) => ((draft?.criteria_marks || [])[i] || {}).met) ? 'checked' : ''}> اختيار الكل</label>` : ''}</div></div>
          <div data-rsbox="${last.id}" ${draft?.decision === 'returned' ? '' : 'hidden'}><label>مهلة الإعادة بالأيام</label><input type="number" min="1" max="14" data-rsdays="${last.id}" value="${draft?.resubmit_days || resubmitDefault(s)}"><div class="small muted">تُحسب من لحظة اعتماد القرار</div></div></div>
        ${(s.criteria || []).length ? `<label>معايير التقييم: ضع علامة صح أمام المعيار المتحقق</label><div data-marks="${last.id}">${s.criteria.map((c, i) => { const d = (draft?.criteria_marks || [])[i] || {}; return `<div class="mark-row" data-text="${esc(c)}"><label class="mark-line"><input type="checkbox" ${d.met ? 'checked' : ''}><span>${esc(c)}</span></label><button type="button" class="linkish" data-addnote ${d.note ? 'hidden' : ''}>+ إضافة ملاحظة</button><textarea placeholder="ملاحظة على هذا المعيار، يراها الطالب بعد الاعتماد" ${d.note ? '' : 'hidden'}>${esc(d.note || '')}</textarea></div>`; }).join('')}</div>` : ''}
        <label>ملاحظات عامة للطالب</label><textarea data-fb="${last.id}" style="min-height:120px">${esc(draft?.feedback || '')}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn" data-release="${last.id}" data-draft="${draft?.id || ''}">اعتماد وإرسال للطالب</button></div></div>` : ''}
      ${done ? `<div class="feedback ${done.decision === 'returned' ? 'returned' : ''}"><strong>${esc(DECISION_LABEL[done.decision])}</strong> · ${dual(done.released_at, true)}${marksHtml(done.criteria_marks)}<div style="white-space:pre-wrap">${esc(done.feedback || '')}</div></div>` : ''}
    ${isDone ? '</div></details>' : '</section>'}`;
  }).join('');

  // درجة القضية: تظهر بعد اجتياز كل المراحل، مع ملخص الأداء
  const allDone = stages.length && stages.every(s => DONE.includes(s.status));
  const relRevs = revs.filter(r => r.released);
  const lastMarks = stages.flatMap(s => { const ids = subs.filter(x => x.stage_id === s.id).map(x => x.id); return relRevs.filter(r => ids.includes(r.submission_id)).sort((x, y) => new Date(x.released_at) - new Date(y.released_at)).pop()?.criteria_marks || []; });
  const facts = [
    lastMarks.length ? `معايير التقييم المتحققة في آخر نسخة: <strong>${lastMarks.filter(m => m.met).length} من ${lastMarks.length}</strong>` : '',
    `مرات الإعادة: <strong>${relRevs.filter(r => r.decision === 'returned').length}</strong>`,
    `التسليمات المتأخرة: <strong>${subs.filter(x => x.is_late).length}</strong>`,
    `المراحل المجتازة مع ملاحظات: <strong>${stages.filter(s => s.status === 'approved_with_notes').length} من ${stages.length}</strong>`
  ].filter(Boolean);
  const finalHtml = `<div class="card" id="final"><h2 style="margin-top:0">درجة القضية</h2>
    ${a.final_score != null ? `<div class="feedback"><div class="spread"><span><strong>${gradeText(a)}</strong> · ${dual(a.final_at, true)}</span><span class="row">${a.score_visible !== false ? '<span class="badge b-approved">ظاهرة للطالب</span><button class="btn ghost" id="vis-toggle">إخفاؤها عن الطالب</button>' : '<span class="badge b-locked">مخفية عن الطالب</span><button class="btn ghost" id="vis-toggle">إظهارها للطالب</button>'}</span></div>${a.final_note ? `<div style="white-space:pre-wrap">${esc(a.final_note)}</div>` : ''}</div>` : ''}
    ${allDone || a.final_score != null ? `<details ${a.final_score == null ? 'open' : ''}><summary>${a.final_score == null ? 'وضع الدرجة' : 'تعديل الدرجة'}</summary><div class="staff-only"><span class="so-chip">يظهر لك فقط حتى تعتمده</span><strong>ملخص أداء الطالب</strong><ul>${facts.map(f => `<li>${f}</li>`).join('')}</ul>
      <div class="grid"><div><label>الدرجة</label><input id="fin-score" type="number" min="0" step="0.5" value="${a.final_score ?? ''}"></div><div><label>الدرجة العظمى</label><input id="fin-max" type="number" min="1" value="${Number(a.max_score)}"></div></div>
      <label>تعليق ختامي للطالب (اختياري)</label><textarea id="fin-note">${esc(a.final_note || '')}</textarea>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-weight:400"><input type="checkbox" id="fin-vis" style="width:auto" ${a.score_visible !== false ? 'checked' : ''}> إظهار الدرجة للطالب</label>
      <div class="row" style="margin-top:8px"><button class="btn" id="fin-go">اعتماد الدرجة</button></div></div></details>` : '<p class="muted small" style="margin:0">تظهر هنا خانة الدرجة بعد اجتياز آخر مرحلة، ومعها ملخص أداء الطالب.</p>'}</div>`;

  $app.innerHTML = `<p class="small"><a href="#/section/${a.section_id}/matrix">← ${esc(a.sections?.title)}</a></p>
    <h1 class="case-h1">${esc(a.title)}</h1><div class="spread"><p class="muted" style="margin:0">${esc(a.profiles?.full_name || a.profiles?.email)} · ${esc(ROLE_LABEL[a.role])} · الدرجة العظمى للقضية: ${Number(a.max_score)}</p>
    <span class="row">${a.closed_at ? '<span class="badge b-failed">القضية مغلقة على الطالب</span><button class="btn ghost" id="case-close">إعادة فتح القضية</button>' : '<button class="btn ghost bad-ghost" id="case-close">إغلاق القضية على الطالب</button>'}</span></div>
    <details class="card"><summary>ملف القضية كما يراه الطالب: الوقائع والمستندات <span class="vis-chip">يراه الطالب</span></summary>
      ${a.student_content?.facts_html ? `<h3>الوقائع</h3>${clean(a.student_content.facts_html)}` : ''}
      ${(a.student_content?.documents || []).length ? `<h3>المستندات</h3>${a.student_content.documents.map(d => `<details class="doc"><summary>${esc(d.title)}</summary>${clean(d.body_html)}</details>`).join('')}` : ''}</details>
    <details class="card staff-only"><summary><span class="so-chip">يظهر لك فقط</span> مفاتيح القضية: المسائل الدقيقة والحكم المرجعي</summary>
      ${(k.traps || []).length ? `<table><tr><th>المرحلة</th><th>المسألة الدقيقة</th><th>وجه الصواب</th><th>السند</th></tr>${k.traps.map(t => `<tr><td>${esc(t.stage)}</td><td>${esc(t.trap)}</td><td>${esc(t.answer)}</td><td>${esc(t.basis)}</td></tr>`).join('')}</table>` : ''}
      ${k.reference_html ? `<h3>الحكم المرجعي</h3>${clean(k.reference_html)}` : ''}</details>
    ${html}${finalHtml}`;

  const vt = document.getElementById('vis-toggle');
  if (vt) vt.onclick = async () => { try { await q(sb.from('case_assignments').update({ score_visible: a.score_visible === false }).eq('id', id)); toast(a.score_visible === false ? 'صارت الدرجة ظاهرة للطالب.' : 'أُخفيت الدرجة عن الطالب.'); staffAssignment(id); } catch (e) { fail(e); } };
  const fin = document.getElementById('fin-go');
  if (fin) fin.onclick = async () => {
    const raw = document.getElementById('fin-score').value, score = Number(raw), max = Number(document.getElementById('fin-max').value);
    if (raw === '' || !(max > 0) || !(score >= 0 && score <= max)) return toast('اكتب درجة بين صفر والدرجة العظمى.');
    const note = document.getElementById('fin-note').value.trim();
    const vis = document.getElementById('fin-vis').checked;
    if (!await ask(`<h3>اعتماد درجة القضية: ${score} من ${max}</h3><p>${vis ? 'سيرى الطالب الدرجة' + (note ? ' والتعليق الختامي' : '') + '.' : 'لن يرى الطالب الدرجة' + (note ? '، وسيرى التعليق الختامي وحده' : '') + '، ويمكنك إظهارها لاحقاً.'}</p>`, 'اعتماد')) return;
    try {
      const saved = await q(sb.from('case_assignments').update({ final_score: score, max_score: max, final_note: note || null, final_at: new Date().toISOString(), score_visible: vis }).eq('id', id).select('id'));
      if (!saved.length) throw new Error('لم تُحفظ الدرجة، لا صلاحية على هذه القضية.');
      toast('اعتُمدت الدرجة.'); staffAssignment(id);
    } catch (e) { fail(e); }
  };
  const upd = async (sid, patch) => { try { await q(sb.from('stages').update(patch).eq('id', sid)); toast('حُفظ.'); } catch (e) { fail(e); } };
  $app.querySelectorAll('[data-due]').forEach(i => i.onchange = () => upd(i.dataset.due, { due_at: i.value ? new Date(i.value).toISOString() : null }));
  $app.querySelectorAll('[data-days]').forEach(i => i.onchange = () => upd(i.dataset.days, { duration_days: Number(i.value) || null }));
  $app.querySelectorAll('[data-status]').forEach(i => i.onchange = () => {
    const st = stages.find(x => x.id === i.dataset.status);
    upd(i.dataset.status, { status: i.value, ...(i.value === 'open' ? { opened_at: new Date().toISOString(), ...(!st.due_at && st.duration_days ? { due_at: dueFrom(new Date(), st.duration_days).toISOString() } : {}) } : {}) });
  });
  $app.querySelectorAll('[data-fail]').forEach(b => b.onclick = async () => {
    const ok = await ask(`<h3>لم يجتز المرحلة ${b.dataset.no}</h3><p>تُغلق المرحلة على هذا الطالب وحده، فلا يستطيع التسليم فيها، ويصله إشعار بالقرار.</p>
      <label>سبب القرار (يراه الطالب)</label><textarea id="fail-note">لم يجتز المرحلة لعدم التسليم في الموعد.</textarea>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-weight:400"><input type="checkbox" id="fail-next" style="width:auto" checked> فتح المرحلة التالية له ليكمل القضية</label>`, 'لم يجتز وإغلاق', true);
    if (!ok) return;
    const note = document.getElementById('fail-note').value, next = document.getElementById('fail-next').checked;
    try { await q(sb.rpc('fail_stage', { p_stage: b.dataset.fail, p_note: note, p_open_next: next })); toast('أُغلقت المرحلة بقرار «لم يجتز».'); staffAssignment(id); } catch (e) { fail(e); }
  });
  $app.querySelectorAll('[data-reopen]').forEach(b => b.onclick = async () => {
    if (!await ask('<h3>إعادة فتح المرحلة</h3><p>يُلغى قرار «لم يجتز»، وتُفتح المرحلة للطالب بمهلة يومين من الآن.</p>', 'إعادة الفتح')) return;
    try { await q(sb.rpc('reopen_stage', { p_stage: b.dataset.reopen, p_days: 2 })); toast('أُعيد فتح المرحلة.'); staffAssignment(id); } catch (e) { fail(e); }
  });
  const cc = document.getElementById('case-close');
  if (cc) cc.onclick = async () => {
    const closing = !a.closed_at;
    if (!await ask(closing ? '<h3>إغلاق القضية على الطالب</h3><p>لا يستطيع الطالب التسليم في أي مرحلة من هذه القضية، ويبقى ما سلّمه محفوظاً، ويمكنك رصد درجته. ويصله إشعار بالإغلاق.</p>' : '<h3>إعادة فتح القضية</h3><p>يعود الطالب إلى التسليم في مراحلها المفتوحة.</p>', closing ? 'إغلاق القضية' : 'إعادة الفتح', closing)) return;
    try { await q(sb.from('case_assignments').update({ closed_at: closing ? new Date().toISOString() : null }).eq('id', id)); toast(closing ? 'أُغلقت القضية على الطالب.' : 'أُعيد فتح القضية.'); staffAssignment(id); } catch (e) { fail(e); }
  };
  $app.querySelectorAll('[data-savestage]').forEach(b => b.onclick = () => {
    const sid = b.dataset.savestage;
    upd(sid, { task: $app.querySelector(`[data-task="${sid}"]`).value, criteria: $app.querySelector(`[data-crit="${sid}"]`).value.split('\n').map(x => x.trim()).filter(Boolean) });
    const st = stages.find(x => x.id === sid), sc = $app.querySelector(`[data-scrit="${st.stage_no}"]`);
    if (sc) { k.stage_criteria = { ...(k.stage_criteria || {}), [st.stage_no]: sc.value.split('\n').map(x => x.trim()).filter(Boolean) }; sb.from('case_assignment_keys').update({ content: k }).eq('assignment_id', id).then(({ error }) => error && fail(error)); }
  });
  $app.querySelectorAll('[data-addevt]').forEach(b => b.onclick = async () => {
    const sid = b.dataset.addevt, s = stages.find(s => s.id === sid);
    const title = $app.querySelector(`[data-evt-title="${sid}"]`).value.trim(), body = $app.querySelector(`[data-evt-body="${sid}"]`).value.trim();
    if (!title || !body) return toast('اكتب عنوان المستند ونصه.');
    const docs = [...(s.documents || []), { title, body_html: esc(body).replace(/\n/g, '<br>'), injected_at: new Date().toISOString() }];
    await upd(sid, { documents: docs }); staffAssignment(id);
  });
  $app.querySelectorAll('[data-dec]').forEach(sel => sel.onchange = () => { const box = $app.querySelector(`[data-rsbox="${sel.dataset.dec}"]`); if (box) box.hidden = sel.value !== 'returned'; });
  $app.querySelectorAll('[data-markall]').forEach(all => {
    const box = $app.querySelector(`[data-marks="${all.dataset.markall}"]`); if (!box) return;
    const items = [...box.querySelectorAll('.mark-line input')];
    const sync = () => { const n = items.filter(i => i.checked).length; all.checked = n === items.length; all.indeterminate = n > 0 && n < items.length; };
    all.onchange = () => { items.forEach(i => { i.checked = all.checked; }); sync(); };
    items.forEach(i => i.addEventListener('change', sync)); sync();
  });
  $app.querySelectorAll('[data-addnote]').forEach(b => b.onclick = () => { const t = b.nextElementSibling; b.hidden = true; t.hidden = false; t.focus(); });
  $app.querySelectorAll('[data-release]').forEach(b => b.onclick = async () => {
    const subId = b.dataset.release;
    const decision = $app.querySelector(`[data-dec="${subId}"]`).value;
    const feedback = $app.querySelector(`[data-fb="${subId}"]`).value;
    if (!decision) return toast('اختر القرار.');
    const rsDays = decision === 'returned' ? Number($app.querySelector(`[data-rsdays="${subId}"]`)?.value) || null : null;
    if (decision === 'returned' && !(rsDays >= 1)) return toast('اكتب مهلة الإعادة بالأيام.');
    const marks = [...$app.querySelectorAll(`[data-marks="${subId}"] .mark-row`)].map(r => ({ text: r.dataset.text, met: r.querySelector('input').checked, note: r.querySelector('textarea').value.trim() }));
    if (!await ask(`<h3>اعتماد القرار: ${esc(DECISION_LABEL[decision])}</h3>${marks.length ? `<p>المعايير المتحققة: <strong>${marks.filter(m => m.met).length} من ${marks.length}</strong>، وما لم تضع عليه علامة يظهر للطالب «غير متحقق».</p>` : ''}<p>سيرى الطالب القرار والملاحظات${decision !== 'returned' ? '، وتُفتح له المرحلة التالية' : `، ويُطلب منه نسخة معدّلة خلال ${rsDays === 1 ? 'يوم واحد' : rsDays === 2 ? 'يومين' : rsDays + ' أيام'} تنتهي ${dual(dueFrom(new Date(), rsDays), true)}`}.</p>`, 'اعتماد')) return;
    try {
      const row = { submission_id: subId, decision, feedback, criteria_marks: marks.length ? marks : null, source: 'instructor', resubmit_days: rsDays };
      let rid = b.dataset.draft;
      if (rid) await q(sb.from('reviews').update(row).eq('id', rid));
      else rid = (await q(sb.from('reviews').insert(row).select().single())).id;
      await q(sb.rpc('release_review', { p_review: rid }));
      toast('أُرسل القرار للطالب.'); staffAssignment(id);
    } catch (e) { fail(e); }
  });
}

async function exportGrades(members, asg, stages) {
  const rows = [['الطالب', 'الرقم الجامعي', 'البريد', 'القضية', 'الدور', 'المراحل المجتازة', 'الدرجة', 'الدرجة العظمى']];
  for (const m of members) {
    const mine = asg.filter(a => a.student_id === m.student_id), who = [m.profiles?.full_name, m.profiles?.university_id, m.profiles?.email];
    for (const a of mine) {
      const st = stages.filter(s => s.assignment_id === a.id);
      rows.push([...who, a.title, ROLE_LABEL[a.role], `${st.filter(s => DONE.includes(s.status)).length} من ${st.length}`, a.final_score ?? '', a.max_score]);
    }
    const g = mine.filter(a => a.final_score != null);
    if (g.length) rows.push([...who, 'المجموع', '', '', g.reduce((t, a) => t + Number(a.final_score), 0), g.reduce((t, a) => t + Number(a.max_score), 0)]);
  }
  const csv = '\ufeff' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'darajat.csv'; a.click();
}

// ================================================================ بنك القضايا
async function bankPage(editId) {
  const temps = await q(sb.from('case_templates').select('id,title,bank,owner_id,updated_at,content').order('created_at'));
  const cur = editId && editId !== 'new' ? temps.find(t => t.id === editId) : null;
  const BANK = { private: 'خاص بي', pending: 'بانتظار اعتماد المشرف', public: 'البنك العام' };
  $app.innerHTML = `<h1>بنك القضايا</h1>
    <div class="card" style="padding:0"><table><tr><th>القضية</th><th>البنك</th><th>آخر تعديل</th><th></th></tr>
      ${temps.map(t => `<tr><td>${esc(t.title)}</td><td>${esc(BANK[t.bank])}</td><td>${dual(t.updated_at)}</td><td><a href="#/bank/${t.id}">فتح</a>
        ${t.owner_id === ME.id && t.bank === 'private' ? ` · <a href="javascript:void 0" data-propose="${t.id}">رفعها للبنك العام</a>` : ''}
        ${ME.role === 'supervisor' && t.bank === 'pending' ? ` · <a href="javascript:void 0" data-approve="${t.id}">اعتمادها</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">لا قضايا بعد.</td></tr>'}</table></div>
    <div class="card"><h2 style="margin-top:0">${cur ? 'تعديل: ' + esc(cur.title) : 'إضافة قضية'}</h2>
      <p class="small muted">تُدخل القضية بصيغة ملف القضية الموحّد الذي يعدّه Claude، فالصقه هنا كما هو.</p>
      <label>العنوان</label><input id="b-title" value="${esc(cur?.title || '')}">
      <label>ملف القضية</label><textarea id="b-json" dir="ltr" style="min-height:260px;font-family:monospace;font-size:12px">${esc(cur ? JSON.stringify(cur.content, null, 2) : '')}</textarea>
      <div class="row" style="margin-top:10px"><button class="btn" id="b-save">${cur ? 'حفظ التعديل' : 'إضافة إلى بنكي'}</button>${cur ? '<a href="#/bank">قضية جديدة</a>' : ''}</div></div>`;
  document.getElementById('b-save').onclick = async () => {
    let content; try { content = JSON.parse(document.getElementById('b-json').value); } catch (_) { return toast('ملف القضية ليس بالصيغة الصحيحة.'); }
    const title = document.getElementById('b-title').value.trim() || content.title;
    if (!title) return toast('اكتب عنوان القضية.');
    try {
      if (cur) await q(sb.from('case_templates').update({ title, content, updated_at: new Date().toISOString() }).eq('id', cur.id));
      else await q(sb.from('case_templates').insert({ title, content, owner_id: ME.id }));
      toast('حُفظت القضية.'); location.hash = '#/bank'; bankPage();
    } catch (e) { fail(e); }
  };
  $app.querySelectorAll('[data-propose]').forEach(a => a.onclick = async () => { try { await q(sb.from('case_templates').update({ bank: 'pending' }).eq('id', a.dataset.propose)); bankPage(); } catch (e) { fail(e); } });
  $app.querySelectorAll('[data-approve]').forEach(a => a.onclick = async () => { try { await q(sb.from('case_templates').update({ bank: 'public' }).eq('id', a.dataset.approve)); bankPage(); } catch (e) { fail(e); } });
}

// ================================================================ المشرف
async function adminPage() {
  const staff = await q(sb.from('profiles').select('*').in('role', ['instructor', 'supervisor']).order('created_at'));
  const invites = await q(sb.from('staff_invites').select('*').order('created_at'));
  const secs = await q(sb.from('sections').select('*,profiles!sections_instructor_id_fkey(full_name,email)').order('starts_on', { ascending: false }));
  const students = await q(sb.from('profiles').select('id', { count: 'exact', head: false }).eq('role', 'student'));
  const today = new Date().toISOString().slice(0, 10);
  const showStaff = (await getSetting('show_staff_login')) !== false;
  const showJoin = (await getSetting('show_join_other')) === true;
  const showClaude = (await getSetting('show_claude_review')) === true;
  const showAct = (await getSetting('show_student_activity')) === true;
  let perf = [];
  try { perf = await q(sb.rpc('staff_activity')) || []; } catch (e) { perf = []; }
  const hrs = h => h == null ? '—' : h < 24 ? arCount(Math.max(1, Math.round(h)), 'ساعة', 'ساعتان', 'ساعات', 'ساعة') : arCount(Math.round(h / 24), 'يوم', 'يومان', 'أيام', 'يوماً');
  const since = ts => ts ? hrs((Date.now() - new Date(ts)) / 36e5) : '';
  const perfRow = s => { const p = perf.find(x => x.staff_id === s.id) || {}; const oldD = p.oldest_pending ? (Date.now() - new Date(p.oldest_pending)) / 864e5 : 0;
    return `<tr><td>${esc(s.full_name || s.email)}</td><td class="small">${seenHtml(p.last_seen)}</td><td>${p.days14 || 0}</td>
      <td>${p.pending ? `${p.pending} <span class="small ${oldD > 3 ? 'seen-old' : 'muted'}">أقدمها منذ ${since(p.oldest_pending)}</span>` : '<span class="muted">لا شيء</span>'}</td>
      <td>${p.reviews60 ? `${hrs(Number(p.avg_review_hours))} <span class="small muted">(${p.reviews60} تقييماً)</span>` : '<span class="muted">—</span>'}</td>
      <td>${p.open_inquiries ? `${p.open_inquiries} <span class="small muted">أقدمها منذ ${since(p.oldest_inquiry)}</span>` : '<span class="muted">لا شيء</span>'}</td></tr>`; };
  $app.innerHTML = `<h1>لوحة المشرف</h1>
    <div class="kpi"><div class="card"><span class="muted small">أساتذة المقرر</span><b>${staff.filter(s => s.role === 'instructor').length}</b></div>
      <div class="card"><span class="muted small">الشعب القائمة</span><b>${secs.filter(s => s.ends_on >= today).length}</b></div>
      <div class="card"><span class="muted small">الطلاب</span><b>${students.length}</b></div></div>
    <div class="card"><div class="spread"><div><strong>رابط «دخول أساتذة المقرر» في صفحة الدخول</strong><div class="small muted">يحتاجه أستاذ المقرر المدعو ليختار كلمة مروره أول مرة، ويمكن إخفاؤه بعد دخول الجميع.</div></div>
      <div class="row">${showStaff ? '<span class="badge b-approved">ظاهر</span>' : '<span class="badge b-locked">مخفي</span>'}<button class="btn ghost" id="staff-toggle">${showStaff ? 'إخفاء الرابط' : 'إظهار الرابط'}</button></div></div></div>
    <div class="card"><div class="spread"><div><strong>خيار «الانضمام إلى شعبة أخرى برمز الشعبة» في صفحة الطالب</strong><div class="small muted">يحتاجه الطالب إذا سُجّل في أكثر من شعبة.</div></div>
      <div class="row">${showJoin ? '<span class="badge b-approved">ظاهر</span>' : '<span class="badge b-locked">مخفي</span>'}<button class="btn ghost" id="join-toggle">${showJoin ? 'إخفاء الخيار' : 'إظهار الخيار'}</button></div></div></div>
    <div class="card"><div class="spread"><div><strong>تبويب «مراجعة Claude» عند أساتذة المقررات</strong><div class="small muted">يظهر للمشرف دائماً، ولأساتذة المقررات إذا أظهرته هنا.</div></div>
      <div class="row">${showClaude ? '<span class="badge b-approved">ظاهر</span>' : '<span class="badge b-locked">مخفي</span>'}<button class="btn ghost" id="claude-toggle">${showClaude ? 'إخفاء التبويب' : 'إظهار التبويب'}</button></div></div></div>
    <div class="card"><div class="spread"><div><strong>آخر ظهور الطلاب وأيام نشاطهم عند أساتذة المقررات</strong><div class="small muted">يظهر للمشرف دائماً في مصفوفة الشعبة وقائمة الطلاب، ولأساتذة المقررات إذا أظهرته هنا.</div></div>
      <div class="row">${showAct ? '<span class="badge b-approved">ظاهر</span>' : '<span class="badge b-locked">مخفي</span>'}<button class="btn ghost" id="act-toggle">${showAct ? 'إخفاء' : 'إظهار'}</button></div></div></div>
    <h2>متابعة أساتذة المقرر</h2>
    <p class="small muted">للمشرف وحده. أيام النشاط في آخر 14 يوماً، ومتوسط مدة التقييم من التسليم إلى القرار في آخر 60 يوماً.</p>
    <div class="card" style="padding:0;overflow:auto"><table><tr><th>الاسم</th><th>آخر ظهور</th><th>أيام النشاط</th><th>تسليمات بانتظار التقييم</th><th>متوسط مدة التقييم</th><th>استفسارات بلا رد</th></tr>
      ${staff.map(perfRow).join('')}</table></div>
    <h2>أساتذة المقرر</h2>
    <div class="card" style="padding:0"><table><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th></th></tr>
      ${staff.map(s => `<tr><td>${esc(s.full_name)}</td><td dir="ltr">${esc(s.email)}</td><td>${USER_ROLE_LABEL[s.role]}</td><td>${s.id === ME.id ? '<span class="small muted">حسابك</span>' : `<button class="btn ghost bad-ghost" data-rmstaff="${s.id}">إزالة</button>`}</td></tr>`).join('')}
      ${invites.filter(i => !i.claimed_at).map(i => `<tr><td>${esc(i.full_name || '')}</td><td dir="ltr">${esc(i.email)}</td><td><span class="badge b-submitted">دُعي ولم يدخل بعد</span></td><td><button class="btn ghost bad-ghost" data-rminvite="${esc(i.email)}">حذف الدعوة</button></td></tr>`).join('')}</table></div>
    <div class="card"><h3 style="margin-top:0">دعوة أستاذ مقرر</h3><div class="grid"><div><label>الاسم</label><input id="i-name"></div><div><label>البريد</label><input id="i-email" type="email" dir="ltr"></div>
      <div><label>الدور</label><select id="i-role"><option value="instructor">أستاذ المقرر</option><option value="supervisor">مشرف</option></select></div></div>
      <div class="row" style="margin-top:10px"><button class="btn" id="i-send">إرسال الدعوة</button></div></div>
    <h2>الشعب</h2>
    <div class="card" style="padding:0"><table><tr><th>الشعبة</th><th>أستاذ المقرر</th><th>المدة</th><th>أستاذ المقرر المشارك</th><th></th></tr>
      ${secs.map(s => `<tr><td>${esc(s.title)}</td><td>${esc(s.profiles?.full_name || s.profiles?.email || '')}</td><td class="small">${dual(s.starts_on)} — ${dual(s.ends_on)}</td>
        <td><select data-co="${s.id}"><option value="">—</option>${staff.filter(x => x.id !== s.instructor_id).map(x => `<option value="${x.id}" ${x.id === s.co_instructor_id ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select></td>
        <td><a href="#/section/${s.id}">فتح</a></td></tr>`).join('') || '<tr><td colspan="5" class="muted">لا شعب.</td></tr>'}</table></div>`;
  $app.querySelectorAll('[data-rmstaff]').forEach(b => b.onclick = async () => {
    const s = staff.find(x => x.id === b.dataset.rmstaff);
    if (!await ask(`<h3>إزالة ${esc(s.full_name || s.email)}</h3><p>تُسحب منه صلاحية التدريس فلا يرى الشعب ولا يقيّم، ويبقى ما كتبه من تقييمات وقضايا محفوظاً. وإن كان يتولى شعبة فأسندها إلى أستاذ آخر أولاً من «تعديل بيانات الشعبة».</p>`, 'إزالة', true)) return;
    try { await q(sb.rpc('remove_staff', { p_id: s.id })); toast('أُزيل.'); adminPage(); } catch (e) { fail(e); }
  });
  $app.querySelectorAll('[data-rminvite]').forEach(b => b.onclick = async () => {
    if (!await ask(`<h3>حذف الدعوة</h3><p>تُحذف دعوة <span dir="ltr">${esc(b.dataset.rminvite)}</span>، فلا يستطيع الدخول بها.</p>`, 'حذف', true)) return;
    try { await q(sb.from('staff_invites').delete().eq('email', b.dataset.rminvite)); toast('حُذفت الدعوة.'); adminPage(); } catch (e) { fail(e); }
  });
  document.getElementById('act-toggle').onclick = async () => { try { await q(sb.from('app_settings').upsert({ key: 'show_student_activity', value: !showAct, updated_at: new Date().toISOString() })); adminPage(); } catch (e) { fail(e); } };
  document.getElementById('claude-toggle').onclick = async () => { try { await q(sb.from('app_settings').upsert({ key: 'show_claude_review', value: !showClaude, updated_at: new Date().toISOString() })); adminPage(); } catch (e) { fail(e); } };
  document.getElementById('join-toggle').onclick = async () => { try { await q(sb.from('app_settings').upsert({ key: 'show_join_other', value: !showJoin, updated_at: new Date().toISOString() })); adminPage(); } catch (e) { fail(e); } };
  document.getElementById('staff-toggle').onclick = async () => { try { await q(sb.from('app_settings').upsert({ key: 'show_staff_login', value: !showStaff, updated_at: new Date().toISOString() })); adminPage(); } catch (e) { fail(e); } };
  document.getElementById('i-send').onclick = async () => {
    const email = normEmail(document.getElementById('i-email').value), full_name = document.getElementById('i-name').value.trim(), role = document.getElementById('i-role').value;
    if (!email) return;
    try { await q(sb.from('staff_invites').upsert({ email, full_name, role })); await sendInvite(email, full_name); toast('أُرسلت الدعوة.'); adminPage(); } catch (e) { fail(e); }
  };
  $app.querySelectorAll('[data-co]').forEach(s => s.onchange = async () => { try { await q(sb.from('sections').update({ co_instructor_id: s.value || null }).eq('id', s.dataset.co)); toast('حُفظ.'); } catch (e) { fail(e); } });
  // سجل العمليات مخفي من اللوحة، والتقييد مستمر في قاعدة البيانات
}

// ---------------------------------------------------------------- التشغيل
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return publicRoute();
  try { await loadMe(); } catch (e) { fail(e); return renderLogin('تعذّر تحميل حسابك.'); }
  const { data: { user: u } } = await sb.auth.getUser();
  if (!(u.user_metadata && u.user_metadata.password_set) || new URLSearchParams(location.search).has('setpw')) return renderSetPassword();
  if (location.hash.includes('access_token')) history.replaceState(null, '', location.pathname);
  if (/^#\/(login|register|staff)\b/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');
  route();
}
// القائمة العلوية والتواصل
(() => {
  const btn = document.getElementById('menu-btn'), menu = document.getElementById('menu');
  const close = () => { menu.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); };
  btn.onclick = e => { e.stopPropagation(); const open = menu.classList.toggle('hidden') === false; btn.setAttribute('aria-expanded', String(open)); };
  menu.querySelector('[data-soon]').onclick = () => { close(); showSoon(); };
  menu.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', close));
  document.addEventListener('click', e => { if (!menu.contains(e.target)) close(); });
  document.getElementById('contact-link').onclick = showContact;
})();
sb.auth.onAuthStateChange((ev) => {
  if (ev === 'SIGNED_OUT') { ME = null; renderLogin(); }
  if (ev === 'SIGNED_IN' && !ME) boot();
});
boot();
