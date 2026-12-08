'use strict';
/* HTCQA – core app: sign-up/login, student tests, results, PDF, contact admin.
   All marking, shuffling and rules are enforced by the database, not by this file. */
const CFG = {url: 'https://hujnxleagbhlifqzmvfb.supabase.co', key: 'sb_publishable_M5j0rxx2aEnJemI-zLBOsA_H6o5ssR2',
  mail: 'https://script.google.com/macros/s/AKfycbwRAk0ELz6Zu16R4KhWRe6RQiyQZpqo6qpGqXBooafuAnmbyPhbOQKjMrG-YFkY4u9Z/exec'};   // Google mail-bridge address; filled in after the email setup step
const HASH = location.hash || '';
const RECOVERY = /type=recovery/.test(HASH), LINKERR = /error_code=|error=access_denied/.test(HASH);
const AG = ['4-5', '6-8', '9-12', '13-15', '16-19', 'YAYA', 'Adult'];
const agl = a => /^\d/.test(a) ? 'Ages ' + a : a;   // label: "Ages 6-8", "YAYA", "Adult"
const REM = 'htcqa_remember';
const uname = p => p.first_name + ' ' + String(p.last_name || '').charAt(0).toUpperCase();   // chat/user name: first name + first letter of surname
const RN = {student: 'Student', tutor: 'Tutor', coadmin: 'Co-admin', super: 'Super Admin'};

/* "Remember me": saved login lives in localStorage; otherwise only until the tab closes */
const store = {
  getItem: k => { try { return sessionStorage.getItem(k) ?? localStorage.getItem(k); } catch (e) { return null; } },
  setItem: (k, v) => { try { (localStorage.getItem(REM) === '1' ? localStorage : sessionStorage).setItem(k, v); } catch (e) {} },
  removeItem: k => { try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch (e) {} }
};
const sb = window.supabase.createClient(CFG.url, CFG.key,
  {auth: {storage: store, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const dt = x => new Date(x).toLocaleDateString('en-GB', {day: '2-digit', month: 'short', year: 'numeric'});
const ordn = n => n + ((n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({1: 'st', 2: 'nd', 3: 'rd'}[n % 10] || 'th'));
const wordsN = s => (String(s).match(/\S+/g) || []).length;
const opts = a => a.map(x => [x, x]);
const friendly = e => { const m = (e && e.message) || ''; return /already taken this test|not available|no questions|Students only|Too many messages|already registered to another|That photo could not|This test is locked|This test is not open yet|Please fill in every|A parent or guardian|Invalid phone|once a month/i.test(m) ? m : 'Something went wrong. Please try again.'; };

let showPw = false;
let me = null, view = '', F = {mode: 'login'}, N = null, busy = false, T = null, D = {}, timer = null;
const ACT = {}, V = {}, LOAD = {};

/* ---------- forms ---------- */
const FS = [['first_name', 'First name'], ['last_name', 'Last name'], ['gender', 'Gender', 's', opts(['Male', 'Female'])],
  ['age_group', 'Age group', 's', opts(AG)], ['province', 'Province'], ['zone', 'Zone'], ['parish', 'Parish (optional, shown to chat members)', 'text', null, 'opt'], ['phone', 'Phone number', 'tel'],
  ['email', 'Email address', 'email'], ['password', 'Password (at least 8 characters, with letters and numbers)', 'password'], ['password2', 'Confirm password', 'password']];
const FT = [['apply_as', 'Applying as', 's', [['tutor', 'Tutor'], ['coadmin', 'Co-admin']]], ['first_name', 'First name'], ['last_name', 'Second name'],
  ['gender', 'Gender', 's', opts(['Male', 'Female'])], ['phone', 'Phone number', 'tel'], ['email', 'Email address', 'email'],
  ['age_group', 'Age group you teach', 's', opts(AG)], ['province', 'Province'], ['zone', 'Zone'], ['parish', 'Parish'],
  ['password', 'Password (at least 8 characters, with letters and numbers)', 'password'], ['password2', 'Confirm password', 'password']];
const PRIV = '<details class="priv"><summary>Privacy note</summary><p>HTCQA collects your name, gender, age group, province, zone, phone number and email only to run church quizzes, show you your results and contact you about them. Church administrators can see your details. Joining the community chat is optional; if you join, other members of your group can see your full name, passport photo (if you add one), province and parish, and nothing else. We do not sell or share them. To correct or delete your details, use Contact admin after you log in.</p></details>';

function form(fs) {
  return fs.map(f => {
    const k = f[0], v = F[k] || '';
    const pw = f[2] === 'password';
    let i = f[2] === 's'
      ? '<select data-k="' + k + '"' + (k === 'age_group' && F.mode === 'stu' ? ' data-rr="1"' : '') + '><option value="">Select…</option>' + f[3].map(o => '<option value="' + esc(o[0]) + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>'
      : '<input data-k="' + k + '" type="' + (f[2] || 'text') + '" value="' + esc(v) + '" maxlength="120" autocomplete="' + (k === 'password' ? (F.mode === 'login' ? 'current-password' : 'new-password') : k === 'password2' ? 'new-password' : k === 'email' ? 'username' : 'off') + '">';
    if (pw) i = '<div class="pwrow">' + i.replace('type="password"', 'type="' + (showPw ? 'text' : 'password') + '"') + '<button type="button" class="pwb" data-a="pw">' + (showPw ? 'Hide' : 'Show') + '</button></div>';
    return '<label>' + f[1] + (f[4] === 'opt' ? '' : ' *') + '</label>' + i;
  }).join('');
}
const fsStu = () => F.age_group === '4-5' ? FS.flatMap(f => f[0] === 'age_group' ? [f, ['guardian_name', 'Parent / guardian full name']] : [f]) : FS;
const noteH = () => N ? '<div class="' + (N.k === 'ok' ? 'ok2' : 'err') + '">' + esc(N.s) + '</div>' : '';
const fail = s => { N = {k: 'err', s: s}; busy = false; R(); };

function authH() {
  if (F.mode === 'forgot' || F.mode === 'reset') return resetH();
  const m = F.mode, tabs = [['login', 'Log in'], ['stu', 'Student sign-up'], ['tut', 'Tutor / Co-admin']];
  let h = '<div class="card"><img class="authlogo" src="img/logo.svg" alt="HTCQA"><div class="tabs">' + tabs.map(x => '<button class="tab' + (m === x[0] ? ' on' : '') + '" data-a="mode" data-v="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>';
  h += m === 'login' ? form([['email', 'Email address', 'email'], ['password', 'Password', 'password']]) + '<p class="mu">Your password must contain letters and numbers (at least 8 characters).</p><p class="mu"><a href="#" data-a="forgot">Forgot your password?</a></p>' : form(m === 'stu' ? fsStu() : FT);
  if (m === 'stu') h += PRIV + '<label class="chk"><input type="checkbox" data-k="consent"' + (F.consent ? ' checked' : '') + '><span>' + (F.age_group === '4-5' ? 'I am the parent/guardian of this child and I agree to the child\'s details being used as described in the privacy note. *' : 'I am 18 or older, or my parent/guardian has agreed to my details being used as described in the privacy note. *') + '</span></label>';
  h += '<label class="chk"><input type="checkbox" data-k="remember"' + (F.remember ? ' checked' : '') + '><span>Remember me on this device</span></label>' + noteH();
  h += '<div style="margin-top:12px"><button class="btn" data-a="' + (m === 'login' ? 'login' : 'signup') + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Please wait…' : m === 'login' ? 'Log in' : m === 'stu' ? 'Sign up' : 'Send application') + '</button></div>';
  if (m !== 'login') h += '<p class="mu">Fields marked * are compulsory. You sign up only once; afterwards you log in with your email and password.</p>';
  return h + '</div>';
}
function resetH() {
  const r = F.mode === 'reset';
  return '<div class="card"><h2>' + (r ? 'Choose a new password' : 'Forgot your password?') + '</h2>' +
    (r ? form([['password', 'New password (at least 8 characters, with letters and numbers)', 'password'], ['password2', 'Confirm new password', 'password']])
       : '<p class="mu">Enter the email address you signed up with. We will email you a link to choose a new password. Check your spam folder if it does not arrive.</p>' + form([['email', 'Email address', 'email']])) +
    noteH() + '<div style="margin-top:12px"><button class="btn" data-a="' + (r ? 'doreset' : 'sendreset') + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Please wait…' : r ? 'Save new password' : 'Send reset link') + '</button> ' +
    (r ? '' : '<button class="btn sec" data-a="mode" data-v="login">Back to log in</button>') + '</div></div>';
}
ACT.forgot = () => { F = {mode: 'forgot'}; N = null; R(); };
ACT.sendreset = async () => {
  const em = (F.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return fail('Enter a valid email address.');
  busy = true; N = null; R();
  await sb.auth.resetPasswordForEmail(em, {redirectTo: location.origin + location.pathname}).catch(() => {});
  busy = false; F = {mode: 'login'}; N = {k: 'ok', s: 'If that email is registered, a reset link has been sent. It may take a few minutes; check your spam folder too.'}; R();
};
ACT.doreset = async () => {
  if (!F.password || F.password.length < 8 || !/[A-Za-z]/.test(F.password) || !/[0-9]/.test(F.password)) return fail('Your password must be at least 8 characters and contain both letters and numbers.');
  if (F.password !== F.password2) return fail('The two passwords do not match.');
  busy = true; N = null; R();
  const {error} = await sb.auth.updateUser({password: F.password});
  if (error) return fail('Could not change the password. The link may have expired; please request a new one.');
  await sb.auth.signOut(); busy = false; F = {mode: 'login'}; N = {k: 'ok', s: 'Password changed. Please log in with your new password.'}; R();
};
function normPhone(p) { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('234') && d.length === 13) d = '0' + d.slice(3); return /^[0-9]{10,15}$/.test(d) ? d : null; }

ACT.pw = () => { showPw = !showPw; document.querySelectorAll('input[data-k^="password"]').forEach(i => { i.type = showPw ? 'text' : 'password'; }); document.querySelectorAll('.pwb').forEach(b => { b.textContent = showPw ? 'Hide' : 'Show'; }); };
ACT.mode = d => { F = {mode: d.v}; N = null; R(); };
ACT.signup = async () => {
  const stu = F.mode === 'stu', fs = stu ? fsStu() : FT; N = null;
  if (fs.some(f => f[4] !== 'opt' && !String(F[f[0]] || '').trim())) return fail('All fields marked * are compulsory. Please complete every field.');
  const ph = normPhone(F.phone), em = F.email.trim().toLowerCase();
  if (!ph) return fail('Enter a valid phone number.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return fail('Enter a valid email address.');
  if (F.password.length < 8 || !/[A-Za-z]/.test(F.password) || !/[0-9]/.test(F.password)) return fail('Your password must be at least 8 characters and contain both letters and numbers.');
  if (F.password !== F.password2) return fail('The two passwords do not match.');
  if (stu && !F.consent) return fail('Please tick the consent box to continue.');
  const meta = {apply_as: stu ? 'student' : F.apply_as, first_name: F.first_name.trim(), last_name: F.last_name.trim(), gender: F.gender,
    age_group: F.age_group, province: F.province.trim(), zone: F.zone.trim(), phone: ph};
  if (stu) { meta.consent = 'true'; meta.parish = (F.parish || '').trim(); if (F.age_group === '4-5') meta.guardian_name = F.guardian_name.trim(); } else meta.parish = F.parish.trim();
  busy = true; R();
  try { localStorage.setItem(REM, F.remember ? '1' : '0'); } catch (e) {}
  const {data, error} = await sb.auth.signUp({email: em, password: F.password, options: {data: meta}});
  if (error) {
    const m = error.message || '';
    return fail(/already registered|already exists/i.test(m) ? 'This email is already registered. Please log in.'
      : /database error/i.test(m) ? 'This email or phone number is already registered, or a detail is invalid. Each phone number and email can be used only once.'
      : 'Could not sign up. Please check your details and try again.');
  }
  busy = false;
  if (!stu) { await sb.auth.signOut(); F = {mode: 'login'}; N = {k: 'ok', s: 'Application received. You can log in once an admin approves it.'}; return R(); }
  if (data.session) { await loadMe(); if (me) { F = {mode: 'login'}; N = null; return enter(); } }
  F = {mode: 'login'}; N = {k: 'ok', s: 'Account created. Please log in.'}; R();
};
ACT.login = async () => {
  if (!F.email || !F.password) return fail('Enter your email and password.');
  busy = true; N = null; R();
  try { localStorage.setItem(REM, F.remember ? '1' : '0'); } catch (e) {}
  const {error} = await sb.auth.signInWithPassword({email: F.email.trim().toLowerCase(), password: F.password});
  if (error) return fail('Wrong email or password.');
  await loadMe(); busy = false; F = {mode: 'login'};
  if (me) { N = null; return enter(); }
  R();
};
ACT.logout = async () => { clearInterval(timer); if (window.CHAT) window.CHAT.reset(); await sb.auth.signOut(); me = null; T = null; D = {}; F = {mode: 'login'}; N = null; R(); };

async function loadMe() {
  const {data: {session}} = await sb.auth.getSession();
  if (!session) { me = null; return; }
  const {data, error} = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error || !data) { await sb.auth.signOut(); me = null; N = {k: 'err', s: 'Could not load your account.'}; return; }
  if (data.status !== 'active') {
    await sb.auth.signOut(); me = null;
    N = {k: 'err', s: data.status === 'pending' ? 'Your application is still awaiting approval.' : 'This account is not active. Please contact the admin.'}; return;
  }
  me = data;
}

/* ---------- navigation ---------- */
function tabs() {
  const u = window.CHAT ? window.CHAT.unread() : 0, adm = me.role === 'super' || me.role === 'coadmin', ch = adm ? [['chat', 'Chat']] : [['chat', 'Chat'], ['inbox', 'Inbox' + (u ? ' (' + u + ')' : '')]];
  if (me.role === 'student') return [['tests', 'Tests'], ['results', 'My results']].concat(ch, [['profile', 'My profile'], ['contact', 'Contact admin']]);
  const t = window.STAFF ? window.STAFF.tabs(me.role) : [], ad = (me.role === 'super' || me.role === 'coadmin') ? [['notice', 'Send notice'], ['moderation', 'Chat moderation']] : [];
  return me.role === 'super' ? t.concat(ch, ad, [['profile', 'My profile']]) : t.concat(ch, ad, [['profile', 'My profile']]);
}
async function go(v) { view = v; N = null; busy = true; R(); try { if (LOAD[v]) await LOAD[v](); } catch (e) { N = {k: 'err', s: 'Could not load. Please try again.'}; } busy = false; R(); }
function enter() { if (window.CHAT) window.CHAT.start(); return go(me.role === 'student' ? 'tests' : tabs()[0][0]); }
ACT.tab = d => go(d.v);

function R() {
  $('#who').innerHTML = me ? esc(uname(me)) + ' · ' + RN[me.role] + ' <button class="btn sec" data-a="logout">Log out</button>' : '';
  if (!me) { $('#nav').innerHTML = ''; $('#main').innerHTML = authH(); return; }
  $('#nav').innerHTML = tabs().map(x => '<button class="tab' + (x[0] === view ? ' on' : '') + '" data-a="tab" data-v="' + x[0] + '">' + esc(x[1]) + '</button>').join('');
  $('#main').innerHTML = busy ? '<div class="card mu">Loading…</div>' : (V[view] ? V[view]() : '');
  if (T && !T.done) tick();
}

/* ---------- student: tests ---------- */
const tk = t => t.title === 'Practice' ? 'Practice – ' + (t.title_other || '') : t.title;
const nq = t => Object.values(t.mix || {}).reduce((s, x) => s + (+x || 0), 0);
const mixTxt = t => { const m = t.mix || {}, p = [[m.mcq, 'multiple choice'], [m.tf, 'true/false'], [m.fill, 'fill-in']].filter(x => +x[0] > 0).map(x => x[0] + ' ' + x[1]); return p.length ? ' (' + p.join(', ') + ')' : ''; };
LOAD.tests = async () => {
  const [a, b] = await Promise.all([
    sb.from('tests').select('id,title,title_other,subject,duration_minutes,mix,locked,opens_at').order('title').order('subject'),
    sb.from('attempts').select('id,test_id,status,score,total,deadline')]);
  D.tests = a.data || []; D.att = b.data || [];
};
const lockInfo = t => t.locked ? '🔒 Locked' : t.opens_at && Date.parse(t.opens_at) > Date.now() ? 'Opens ' + new Date(t.opens_at).toLocaleString('en-GB', {day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';
V.tests = () => {
  if (T) return T.done ? doneH() : takeH();
  const A = {}; (D.att || []).forEach(a => A[a.test_id] = a);
  let h = '<div class="card"><h2>Hello, ' + esc(me.first_name) + '</h2><div class="mu">Tests for ' + esc(/^\d/.test(me.age_group) ? 'ages ' + me.age_group : 'the ' + me.age_group + ' group') + '. Each test can be taken once, except tests under <b>Practice</b>, which you can take as many times as you like (your best score counts). The timer starts as soon as you press Start.</div>' + noteH() + '</div>';
  const G = {}; (D.tests || []).forEach(t => (G[tk(t)] = G[tk(t)] || []).push(t));
  if (!Object.keys(G).length) h += '<div class="card mu">No tests are available for your age group yet.</div>';
  for (const g in G) {
    h += '<div class="card"><h3>' + esc(g) + '</h3>' + G[g].map(t => {
      const a = A[t.id]; let b;
      if (t.title === 'Practice') {
        const mine = (D.att || []).filter(x => x.test_id === t.id), open = mine.find(x => x.status === 'in_progress' && Date.parse(x.deadline) > Date.now()),
          dn = mine.filter(x => x.status !== 'in_progress' && x.total), bp = dn.reduce((m, x) => Math.max(m, (x.score || 0) / x.total), -1), bx = dn.find(x => (x.score || 0) / x.total === bp);
        return '<div class="item row sp"><div>' + esc(t.subject) + '<div class="mu">' + nq(t) + ' questions' + mixTxt(t) + ' · ' + t.duration_minutes + ' min · can be repeated' + (bx ? ' · best ' + bx.score + '/' + bx.total + ' · ' + dn.length + ' attempt' + (dn.length > 1 ? 's' : '') : '') + '</div></div>' +
          (open ? '<button class="btn" data-a="start" data-v="' + t.id + '">Resume</button>' : lockInfo(t) ? '<span class="pill">' + lockInfo(t) + '</span>' : '<button class="btn" data-a="start" data-v="' + t.id + '">' + (dn.length ? 'Take again' : 'Start') + '</button>') + '</div>';
      }
      if (!a) b = lockInfo(t) ? '<span class="pill">' + lockInfo(t) + '</span>' : '<button class="btn" data-a="start" data-v="' + t.id + '">Start</button>';
      else if (a.status === 'in_progress' && Date.parse(a.deadline) > Date.now()) b = '<button class="btn" data-a="start" data-v="' + t.id + '">Resume</button>';
      else b = '<span class="pill">Completed' + (a.score != null ? ' · ' + a.score + '/' + a.total : '') + '</span>';
      return '<div class="item row sp"><div>' + esc(t.subject) + '<div class="mu">' + nq(t) + ' questions' + mixTxt(t) + ' · ' + t.duration_minutes + ' min</div></div>' + b + '</div>';
    }).join('') + '</div>';
  }
  return h;
};

/* ---------- student: taking a test ---------- */
const ansKey = id => 'htcqa_a_' + id;
const saveAns = () => { try { localStorage.setItem(ansKey(T.attempt), JSON.stringify(T.ans)); } catch (e) {} };
ACT.start = async d => {
  N = null; busy = true; R();
  const {data, error} = await sb.rpc('start_attempt', {p_test: d.v});
  busy = false;
  if (error) { N = {k: 'err', s: friendly(error)}; await go('tests'); return; }
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(ansKey(data.attempt_id)) || '{}'); } catch (e) {}
  T = {attempt: data.attempt_id, qs: data.questions, off: Date.parse(data.server_now) - Date.now(), dl: Date.parse(data.deadline), cur: 0, ans: saved};
  clearInterval(timer); timer = setInterval(tick, 500); R();
};
function tick() {
  if (!T || T.done) return;
  const l = T.dl - (Date.now() + T.off), e = $('#tm');
  if (e) { e.textContent = fmt(l); e.classList.toggle('low', l < 60000); }
  if (l <= 0 && !T.sending && Date.now() >= (T.next || 0)) submit(true);
}
const isAns = q => (T.ans[q.id] || '') !== '';
function takeH() {
  const q = T.qs[T.cur], n = T.qs.length, a = T.ans[q.id], dn = T.qs.filter(isAns).length;
  let h = '<div class="card"><div class="row sp"><div class="mu">Answered ' + dn + ' of ' + n + '</div><div class="timer" id="tm">' + fmt(T.dl - (Date.now() + T.off)) + '</div></div><div class="bar"><i style="width:' + (dn / n * 100) + '%"></i></div></div>';
  h += '<div class="card"><div class="mu">Question ' + (T.cur + 1) + ' of ' + n + '</div><h2>' + esc(q.body) + '</h2>';
  if (q.type === 'mcq') q.options.forEach((o, i) => { h += '<button class="opt' + (a === String(i) ? ' sel' : '') + '" data-a="pick" data-v="' + i + '">' + String.fromCharCode(65 + i) + '. ' + esc(o) + '</button>'; });
  else if (q.type === 'tf') ['True', 'False'].forEach(o => { h += '<button class="opt' + (a === o ? ' sel' : '') + '" data-a="pick" data-v="' + o + '">' + o + '</button>'; });
  else h += '<textarea data-fill="1" rows="5" maxlength="10000" placeholder="Type your answer (up to 1000 words)">' + esc(a || '') + '</textarea><div class="mu"><span id="wc">' + wordsN(a || '') + '</span> / 1000 words</div>';
  h += '<div class="row sp" style="margin-top:12px"><button class="btn sec" data-a="step" data-v="-1"' + (T.cur ? '' : ' disabled') + '>Previous</button><button class="btn sec" data-a="step" data-v="1"' + (T.cur === n - 1 ? ' disabled' : '') + '>Next</button></div>';
  h += '<div class="dots">' + T.qs.map((x, i) => '<button class="dot' + (isAns(x) ? ' ans' : '') + (i === T.cur ? ' cur' : '') + '" data-a="jump" data-v="' + i + '">' + (i + 1) + '</button>').join('') + '</div></div>';
  h += (T.err ? '<div class="err">' + esc(T.err) + '</div>' : '') + '<button class="btn" style="width:100%" data-a="confirm">Submit test</button>';
  if (T.confirm) {
    const u = n - dn;
    h += '<div class="card" style="margin-top:12px">' + (u ? 'You have ' + u + ' unanswered question' + (u > 1 ? 's' : '') + '. ' : '') + 'Submit now? You cannot change answers afterwards.<div class="row" style="margin-top:8px"><button class="btn" data-a="submit">Yes, submit</button><button class="btn sec" data-a="noconfirm">Keep going</button></div></div>';
  }
  return h;
}
ACT.pick = d => { T.ans[T.qs[T.cur].id] = d.v; saveAns(); R(); };
ACT.step = d => { T.cur += +d.v; T.confirm = false; R(); };
ACT.jump = d => { T.cur = +d.v; T.confirm = false; R(); };
ACT.confirm = () => { T.confirm = true; R(); };
ACT.noconfirm = () => { T.confirm = false; R(); };
ACT.submit = () => submit(false);
async function submit(auto) {
  if (!T || T.done || T.sending) return;
  T.sending = true; T.err = ''; T.confirm = false;
  const answers = Object.entries(T.ans).filter(([k, v]) => String(v).trim() !== '').map(([q, a]) => ({q: q, a: String(a)}));
  const {data, error} = await sb.rpc('submit_attempt', {p_attempt: T.attempt, p_answers: answers});
  T.sending = false;
  if (error || !data) { T.err = 'Could not submit. Check your connection; we will keep trying.'; T.next = Date.now() + 3000; R(); return; }
  clearInterval(timer); try { localStorage.removeItem(ansKey(T.attempt)); } catch (e) {}
  T.done = {score: data.score, total: data.total, status: data.status, auto: auto}; R();
}
function doneH() {
  const d = T.done;
  return '<div class="card"><h2>Test submitted</h2><div class="score">' + d.score + ' / ' + d.total + '</div><div class="mu">' + (d.auto ? 'Time ran out, so your test was submitted automatically. ' : '') + 'Well done!</div><div style="margin-top:10px"><button class="btn" data-a="back">Back to my tests</button></div></div>';
}
ACT.back = () => { T = null; go('tests'); };

/* ---------- student: results, position, PDF ---------- */
function grp(rows) {
  const G = {};
  rows.forEach(r => {
    const k = r.title + '|' + (r.title_other || '');
    const g = G[k] = G[k] || {key: k, title: r.title, other: r.title_other, name: r.title === 'Practice' ? 'Practice – ' + (r.title_other || '') : r.title, rows: [], sc: 0, tt: 0};
    g.rows.push(r); g.sc += r.score || 0; g.tt += r.total || 0;
  });
  return G;
}
LOAD.results = async () => {
  const r = await sb.rpc('my_results'); D.res = r.data || []; D.rank = {};
  await Promise.all(Object.values(grp(D.res)).map(async g => {
    const x = await sb.rpc('my_rank', {p_title: g.title, p_other: g.other || null}); D.rank[g.key] = x.data;
  }));
};
V.results = () => {
  const G = Object.values(grp(D.res || []));
  let h = noteH() + '<div class="card"><div class="row sp"><div><h2>My results</h2><div class="mu">Grand score = total correct answers across all subjects under a title, divided by total questions.</div></div>' +
    '<div class="row"><button class="btn" data-a="pdf"' + (G.length ? '' : ' disabled') + '>Download PDF</button><button class="btn sec" data-a="mailpdf"' + (G.length && CFG.mail ? '' : ' disabled') + '>Email me the PDF</button></div></div></div>';
  if (!G.length) h += '<div class="card mu">You have not completed any test yet.</div>';
  G.forEach(g => {
    const p = g.tt ? Math.round(g.sc / g.tt * 1000) / 10 : 0, rk = (D.rank || {})[g.key];
    h += '<div class="card"><h3>' + esc(g.name) + '</h3><div class="tw"><table><tr><th>Subject</th><th>Score</th><th>Date taken</th></tr>' +
      g.rows.map(r => '<tr><td>' + esc(r.subject) + (r.attempts > 1 ? ' <span class="mu">(best of ' + r.attempts + ' attempts)</span>' : '') + '</td><td>' + r.score + ' / ' + r.total + '</td><td>' + dt(r.taken_at) + '</td></tr>').join('') +
      '<tr><td><b>Grand score</b></td><td><b>' + g.sc + ' / ' + g.tt + ' (' + p + '%)</b></td><td></td></tr></table></div>' +
      (rk ? '<p class="mu">Your position in age group ' + esc(me.age_group) + ': <b>' + ordn(rk.rank) + '</b> out of ' + rk.of + '</p>' : '') + '</div>';
  });
  return h;
};
ACT.mailpdf = async () => {
  if (!CFG.mail) return;
  N = {k: 'ok', s: 'Sending… please wait.'}; R();
  try {
    const {data: {session}} = await sb.auth.getSession();
    const r = await fetch(CFG.mail, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify({kind: 'result', token: session && session.access_token})});
    const j = await r.json();
    N = j.ok ? {k: 'ok', s: 'Done. Your result was sent to ' + me.email + '. Check your spam folder if you do not see it.'}
      : {k: 'err', s: j.error === 'limit' ? 'You can email your result up to 3 times a day. Please try again tomorrow.' : j.error === 'busy' ? 'Email is busy right now. Please try again later.' : 'Could not send the email. Please try again, or download the PDF instead.'};
  } catch (e) { N = {k: 'err', s: 'Could not send the email. Please try again, or download the PDF instead.'}; }
  R();
};
const logoData = () => new Promise(res => {
  const im = new Image();
  im.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 256; c.getContext('2d').drawImage(im, 0, 0, 256, 256); res(c.toDataURL('image/png')); } catch (e) { res(null); } };
  im.onerror = () => res(null); im.src = 'img/logo-512.png';
});
ACT.pdf = async () => {
  if (!window.jspdf) { N = {k: 'err', s: 'PDF tool did not load.'}; return R(); }
  const logo = await logoData();
  const d = new window.jspdf.jsPDF({unit: 'mm', format: 'a4'}); let y = 18;
  if (logo) { try { d.addImage(logo, 'PNG', 92, 10, 26, 26); y = 44; } catch (e) {} }
  let ph = D.photo; if (ph === undefined) { try { ph = (await sb.rpc('my_photo')).data || null; } catch (e) { ph = null; } }
  if (ph) { try { d.addImage(ph, 'JPEG', 165, 10, 30, 40); d.setDrawColor(150); d.rect(165, 10, 30, 40); y = Math.max(y, 58); } catch (e) {} }
  const line = (t, x, size, bold, al) => { d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(size || 10); d.text(String(t), x, y, al ? {align: al} : undefined); };
  const nl = n => { y += n; if (y > 275) { d.addPage(); y = 18; } };
  line('THE HOLY GHOST TEENZ COMMUNITY QUIZ APP (HTCQA)', 105, 13, true, 'center'); nl(7);
  line('Result Slip', 105, 11, false, 'center'); nl(10);
  [['Name', me.first_name + ' ' + me.last_name], ['Gender', me.gender], ['Age group', me.age_group], ['Province', me.province], ['Zone', me.zone], ['Phone', me.phone], ['Email', me.email]]
    .forEach(r => { line(r[0] + ':', 14, 10, true); line(r[1], 42, 10); nl(6); });
  nl(4);
  Object.values(grp(D.res || [])).forEach(g => {
    line(g.name, 14, 11, true); nl(6);
    line('Subject', 14, 9, true); line('Score (out of total questions)', 100, 9, true); line('Date taken', 160, 9, true); nl(5);
    g.rows.forEach(r => { line(String(r.subject).slice(0, 40) + (r.attempts > 1 ? ' (best of ' + r.attempts + ')' : ''), 14, 10); line(r.score + ' / ' + r.total, 100, 10); line(dt(r.taken_at), 160, 10); nl(5.5); });
    const p = g.tt ? Math.round(g.sc / g.tt * 1000) / 10 : 0;
    line('Grand score: ' + g.sc + ' / ' + g.tt + ' (' + p + '%)', 14, 10, true); nl(5.5);
    const rk = (D.rank || {})[g.key]; if (rk) { line('Position in age group ' + me.age_group + ': ' + ordn(rk.rank) + ' of ' + rk.of, 14, 10); nl(5.5); }
    nl(5);
  });
  line('Generated on ' + dt(Date.now()), 14, 8); d.save('HTCQA_Result_' + me.first_name + '_' + me.last_name + '.pdf');
};

/* ---------- my profile ---------- */
LOAD.profile = async () => {
  await loadMe(); if (!me) return;
  try { const r = await sb.rpc('my_photo'); D.photo = r.data || null; } catch (e) { D.photo = null; }
  Object.assign(F, {p_first: me.first_name, p_last: me.last_name, p_gender: me.gender, p_age: me.age_group, p_province: me.province, p_zone: me.zone, p_phone: me.phone, p_parish: me.parish || '', p_guardian: me.guardian_name || ''});
};
const ageLock = () => { if (!me.age_changed_at || !/^(student|tutor)$/.test(me.role)) return ''; const d = new Date(new Date(me.age_changed_at).getTime() + 30 * 864e5); return d > new Date() ? d.toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) : ''; };
V.profile = () => {
  const stu = me.role === 'student', fld = (k, l, t) => '<label>' + l + ' *</label><input data-k="' + k + '" ' + (t ? 'type="' + t + '" ' : '') + 'maxlength="120" value="' + esc(F[k]) + '">';
  const sel = (k, l, o, rr) => '<label>' + l + ' *</label><select data-k="' + k + '"' + (rr ? ' data-rr="1"' : '') + '>' + o.map(x => '<option' + (x === F[k] ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>';
  let h = '<div class="card"><h2>My profile</h2><div class="mu">' + esc(RN[me.role]) + ' · chat name: <b>' + esc(uname(me)) + '</b> · ' + esc(me.email) + ' (your email is your login and cannot be changed here; use Contact admin if it must change).</div>' +
    '<div class="row" style="align-items:center;gap:14px;margin:12px 0"><div class="ph">' + (D.photo ? '<img src="' + D.photo + '" alt="Your photo">' : '<div class="phn">No photo</div>') + '</div><div style="flex:1;min-width:200px"><b>Passport photo</b><input type="file" data-pf="1" accept="image/jpeg,image/png,image/webp"><div class="mu">Optional. JPG or PNG, up to 5 MB (it is shrunk automatically). Use a clear, passport-style photo with the face centred. Only you and church administrators can see it, and it is printed on your result slip.</div>' + (D.photo ? '<button class="btn sec" data-a="rmphoto" style="margin-top:6px">Remove photo</button>' : '') + '</div></div>' +
    fld('p_first', 'First name') + fld('p_last', 'Last name') + sel('p_gender', 'Gender', ['Male', 'Female']) +
    sel('p_age', stu ? 'Age group' : 'Age group you teach', AG, true) +
    (stu ? '<div class="mu">Your age group decides which tests you can see. If you change it, you will see the tests of your new age group, and tests you already took stay in your results.</div>' : '') +
    (ageLock() ? '<div class="mu"><b>Note:</b> you can change your age group only once a month. You changed it recently, so the next change is possible after ' + ageLock() + '.</div>' : (me.role === 'student' || me.role === 'tutor' ? '<div class="mu"><b>Note:</b> after you change your age group you cannot change it again for a month.</div>' : '')) +
    (stu && F.p_age === '4-5' ? fld('p_guardian', 'Parent / guardian full name') : '') +
    fld('p_province', 'Province') + fld('p_zone', 'Zone') + (stu ? '<label>Parish (optional; shown to members in the chat)</label><input data-k="p_parish" maxlength="120" value="' + esc(F.p_parish) + '">' : fld('p_parish', 'Parish')) + fld('p_phone', 'Phone number', 'tel') +
    noteH() + '<div style="margin-top:12px"><button class="btn" data-a="saveprofile"' + (busy ? ' disabled' : '') + '>Save changes</button></div></div>';
  return h;
};
const MAXPHOTO = 5 * 1024 * 1024;
function makePhoto(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      try {
        const W = 300, H = 400, c = document.createElement('canvas'); c.width = W; c.height = H;
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
        const sc = Math.max(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * sc, h = im.naturalHeight * sc;
        x.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
        let q = 0.85, out = c.toDataURL('image/jpeg', q);
        while (out.length > 140000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        URL.revokeObjectURL(url); res(out);
      } catch (e) { URL.revokeObjectURL(url); rej(e); }
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('bad image')); };
    im.src = url;
  });
}
document.addEventListener('change', async e => {
  const t = e.target; if (!t.dataset || !t.dataset.pf || !me) return;
  const f = t.files && t.files[0]; if (!f) return; N = null;
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return fail('Please choose a JPG or PNG picture.');
  if (f.size > MAXPHOTO) return fail('That picture is larger than 5 MB. Please choose a smaller one.');
  busy = true; R();
  try {
    const data = await makePhoto(f), r = await sb.rpc('set_my_photo', {p_photo: data});
    busy = false; if (r.error) return fail(friendly(r.error));
    D.photo = data; N = {k: 'ok', s: 'Your photo has been saved.'}; R();
  } catch (err) { busy = false; fail('That picture could not be read. Please try a JPG or PNG file.'); }
});
ACT.rmphoto = async () => {
  const r = await sb.rpc('remove_my_photo'); if (r.error) return fail('Could not remove the photo.');
  D.photo = null; N = {k: 'ok', s: 'Your photo has been removed.'}; R();
};
ACT.saveprofile = async () => {
  const stu = me.role === 'student', ph = normPhone(F.p_phone); N = null;
  if (![F.p_first, F.p_last, F.p_province, F.p_zone].every(x => String(x || '').trim()) || (!stu && !String(F.p_parish || '').trim())) return fail('All fields marked * are compulsory.');
  if (!ph) return fail('Enter a valid phone number.');
  if (stu && F.p_age === '4-5' && !String(F.p_guardian || '').trim()) return fail('Please enter the parent or guardian name for ages 4-5.');
  const {error} = await sb.rpc('update_my_profile', {p_first: F.p_first.trim(), p_last: F.p_last.trim(), p_gender: F.p_gender, p_age: F.p_age, p_province: F.p_province.trim(), p_zone: F.p_zone.trim(), p_phone: ph, p_parish: F.p_parish || '', p_guardian: F.p_guardian || ''});
  if (error) return fail(friendly(error));
  await loadMe(); if (!me) return R();
  N = {k: 'ok', s: 'Your profile has been saved.'}; R();
};

/* ---------- contact admin ---------- */
V.contact = () => '<div class="card"><h2>Contact the admin</h2><div class="mu">Your message goes to the church admin team.</div><label>Subject *</label><input data-k="c_subject" maxlength="150" value="' + esc(F.c_subject) + '"><label>Message *</label><textarea data-k="c_body" rows="5" maxlength="2000">' + esc(F.c_body) + '</textarea>' + noteH() + '<div style="margin-top:10px"><button class="btn" data-a="send">Send message</button></div></div>';
ACT.send = async () => {
  if (!(F.c_subject || '').trim() || !(F.c_body || '').trim()) { N = {k: 'err', s: 'Please fill in both the subject and the message.'}; return R(); }
  const {error} = await sb.from('messages').insert({subject: F.c_subject.trim(), body: F.c_body.trim()});
  if (error) N = {k: 'err', s: friendly(error)}; else { N = {k: 'ok', s: 'Message sent. Thank you. The admin’s reply will appear in your Inbox.'}; F.c_subject = ''; F.c_body = ''; }
  R();
};

/* ---------- wiring ---------- */
if (window.STAFF) { Object.assign(V, window.STAFF.views || {}); Object.assign(ACT, window.STAFF.acts || {}); Object.assign(LOAD, window.STAFF.load || {}); }
if (window.CHAT) { Object.assign(V, window.CHAT.views); Object.assign(ACT, window.CHAT.acts); Object.assign(LOAD, window.CHAT.load); }
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const f = ACT[b.dataset.a]; if (f) { e.preventDefault(); f(b.dataset, b); } });
function onIn(e) {
  const t = e.target;
  if (t.dataset.k) F[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
  if (t.dataset.fill !== undefined && T && !T.done) {
    if (wordsN(t.value) > 1000) t.value = t.value.trim().split(/\s+/).slice(0, 1000).join(' ');
    T.ans[T.qs[T.cur].id] = t.value; saveAns();
    const wc = $('#wc'); if (wc) wc.textContent = wordsN(t.value);
  }
}
document.addEventListener('input', onIn); document.addEventListener('change', onIn);
document.addEventListener('keydown', e => { if (e.key === 'Enter' && !me && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') ACT[F.mode === 'login' ? 'login' : 'signup'](); });
sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && me) { me = null; T = null; F = {mode: 'login'}; R(); } });
(async () => {
  if (RECOVERY) {
    await sb.auth.getSession();
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    F = {mode: 'reset'}; return R();
  }
  if (LINKERR) { try { history.replaceState(null, '', location.pathname); } catch (e) {} N = {k: 'err', s: 'That link has expired or was already used. Please request a new one using Forgot your password.'}; }
  await loadMe(); if (me) await enter(); else R();
})();
