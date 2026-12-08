/* HTCQA – tutor and admin tools. Loaded before app.js; uses its globals at run time.
   Every rule (who may see or change what) is enforced by the database, not by this file. */
(function () {
  'use strict';
  const S = {edit: null, t: null, qs: [], mine: [], all: [], names: {}, open: null, openQs: {}, parsed: null, msg: null, cf: null,
    pend: [], act: [], rows: null, msgs: [], found: null, who: null, att: []};
  const TITLES = ['ZEAL (Sunday School Manual)', 'Bible Quiz', 'YAYA Sunday School Manual', 'Adult Sunday School Manual', 'Practice'];
  const TYPES = {mcq: 'Multiple choice', tf: 'True / False', fill: 'Fill in the blank'};
  const isSuper = () => me && me.role === 'super';
  const isAd = () => me && (me.role === 'super' || me.role === 'coadmin');
  const TN = t => t.title === 'Practice' ? 'Practice – ' + (t.title_other || '') : t.title;
  const ok = s => { S.msg = {k: 'ok', s: s}; }, bad = s => { S.msg = {k: 'err', s: s}; };
  const note = () => S.msg ? '<div class="' + (S.msg.k === 'ok' ? 'ok2' : 'err') + '">' + esc(S.msg.s) + '</div>' : '';
  const SAFE = /^(Not enough|Choose at least|Allowed time|Students have already|Unpublish|There can only|Only the Super|No pending|Not allowed|No attempt|Person not found|Invalid number|The Super Admin account|Test not found|Question not found|Not enough questions would|cannot be moved to another title|Use Convert|This test is not under Practice|Choose ZEAL|Write a message)/;
  const fe = e => {
    if (e && e.code === '23503') return 'This test already has student results, so it cannot be deleted.';
    const m = (e && e.message) || ''; return SAFE.test(m) ? m : 'Something went wrong. Please try again.';
  };
  async function pg(f) {   // fetch every page of 1000 rows
    const out = [];
    for (let i = 0; ; i += 1000) {
      const r = await f(i, i + 999); if (r.error) throw r.error;
      out.push.apply(out, r.data || []); if (!r.data || r.data.length < 1000) break;
    }
    return out;
  }
  const num = v => { const n = parseInt(v, 10); return isNaN(n) ? 0 : n; };

  /* ================= reading questions from a Word file or pasted text ================= */
  async function docxText(file) {
    const buf = await file.arrayBuffer(), dv = new DataView(buf), u8 = new Uint8Array(buf);
    let e = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('not a zip');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true), hit = null;
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      if (new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)) === 'word/document.xml') {
        hit = {m: dv.getUint16(p + 10, true), cs: dv.getUint32(p + 20, true), lo: dv.getUint32(p + 42, true)}; break;
      }
      p += 46 + nl + el + cl;
    }
    if (!hit) throw new Error('no document');
    const start = hit.lo + 30 + dv.getUint16(hit.lo + 26, true) + dv.getUint16(hit.lo + 28, true), data = u8.subarray(start, start + hit.cs);
    let xml;
    if (hit.m === 0) xml = new TextDecoder().decode(data);
    else if (hit.m === 8) xml = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    else throw new Error('unsupported');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('bad xml');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', lines = [];
    Array.prototype.forEach.call(doc.getElementsByTagNameNS(W, 'p'), para => {
      let s = '';
      Array.prototype.forEach.call(para.getElementsByTagNameNS(W, '*'), el => {
        if (el.localName === 't') s += el.textContent; else if (el.localName === 'tab') s += ' '; else if (el.localName === 'br') s += '\n';
      });
      lines.push(s);
    });
    return lines.join('\n');
  }
  function parseQ(txt) {
    const out = [], skip = [], AN = /^(?:answer|ans)\s*[:\-.]\s*(.+)$/i, NUM = /^\(?\d{1,4}\s*[.):\]]\s*(.+)$/, OPT = /^\(?([A-Ha-h])\s*[.):\]]\s+(.+)$/;
    const lines = String(txt).split(/\r?\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const short = s => s.length > 60 ? s.slice(0, 57) + '…' : s;
    let c = null;
    const fin = () => {
      const q = c; c = null; if (!q) return;
      const a = q.ans.trim(), body = q.q.slice(0, 1000);
      if (q.o.length >= 2) {
        if (q.o.length > 8) return skip.push('Too many options (maximum 8): ' + short(q.q));
        let i = -1; const m = a.replace(/^\(|\)$/g, '').match(/^([A-Ha-h])(?:[.):\s]|$)/);
        if (m) i = 'ABCDEFGH'.indexOf(m[1].toUpperCase());
        if (i < 0 || i >= q.o.length) i = q.o.findIndex(o => o.toLowerCase() === a.toLowerCase());
        if (i < 0) return skip.push('Answer does not match an option: ' + short(q.q));
        out.push({qtype: 'mcq', body: body, options: q.o.map(o => o.slice(0, 300)), answer: String(i)});
      } else if (q.o.length === 1) skip.push('Only one option given: ' + short(q.q));
      else if (/^(true|false)$/i.test(a)) out.push({qtype: 'tf', body: body, options: null, answer: /^t/i.test(a) ? 'True' : 'False'});
      else out.push({qtype: 'fill', body: body, options: null, answer: a.slice(0, 10000)});
    };
    lines.forEach(l => {
      let m;
      if ((m = l.match(AN))) { if (c) { c.ans = m[1]; fin(); } else skip.push('Answer with no question: ' + short(l)); return; }
      if (c && (m = l.match(NUM))) { skip.push('No answer line: ' + short(c.q)); c = null; }
      if (!c) { m = l.match(NUM); c = {q: m ? m[1] : l, o: [], ans: ''}; return; }
      m = l.match(OPT); c.o.push(m ? m[2] : l);
    });
    if (c) skip.push('No answer line: ' + short(c.q));
    return {qs: out, skipped: skip};
  }

  /* ================= build a test (tutor) ================= */
  const load = {}, views = {}, acts = {};
  load.build = async () => {
    if (S.edit) {
      const t = await sb.from('tests').select('*').eq('id', S.edit).maybeSingle();
      S.t = t.data;
      if (S.t) S.qs = await pg((a, b) => sb.from('questions').select('id,qtype,body,options,answer').eq('test_id', S.edit).order('created_at').order('id').range(a, b));
      else S.edit = null;
    }
    if (!S.edit) { const r = await sb.from('tests').select('id,title,title_other,subject,age_group,status,locked,opens_at').eq('created_by', me.id).order('created_at', {ascending: false}); S.mine = r.data || []; }
  };
  // YAYA / Adult manuals belong only to their own age group
  const ageFor = t => t === 'YAYA Sunday School Manual' ? ['YAYA'] : t === 'Adult Sunday School Manual' ? ['Adult'] : AG;
  const titlesFor = a => TITLES.filter(x => ageFor(x).indexOf(a) >= 0);
  const opt = (arr, v, ph) => '<option value="">' + ph + '</option>' + arr.map(x => '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>').join('');
  function listH() {
    { const al = ageFor(F.n_title); if (F.n_age && al.indexOf(F.n_age) < 0) F.n_age = ''; if (al.length === 1) F.n_age = al[0]; }
    let h = '<div class="card"><h2>Set a new test</h2><div class="mu">One test is one subject under a title (for example Obedience under ZEAL), for one age group.</div>' +
      '<label>Test title *</label><select data-k="n_title" data-rr="1">' + opt(TITLES, F.n_title, 'Select…') + '</select>' +
      (F.n_title === 'Practice' ? '<label>Name of the practice *</label><input data-k="n_other" maxlength="80" value="' + esc(F.n_other) + '">' : '') +
      '<label>Subject *</label><input data-k="n_subject" maxlength="80" value="' + esc(F.n_subject) + '" placeholder="e.g. Obedience">' +
      '<label>Age group *</label><select data-k="n_age">' + opt(ageFor(F.n_title), F.n_age, 'Select…') + '</select>' + note() +
      '<div style="margin-top:10px"><button class="btn" data-a="create">Create test</button></div></div>';
    h += '<div class="card"><h3>My tests</h3>';
    if (!S.mine.length) h += '<div class="mu">You have not created any test yet.</div>';
    S.mine.forEach(t => {
      h += '<div class="item row sp"><div>' + esc(t.subject) + ' <span class="pill">' + stP(t) + '</span><div class="mu">' + esc(TN(t)) + ' · ' + esc(agl(t.age_group)) + '</div></div>' +
        '<div class="row"><button class="btn sec" data-a="open" data-v="' + t.id + '">Open</button>' +
        (S.cf === t.id ? '<button class="btn del" data-a="deltest" data-v="' + t.id + '">Confirm delete</button>' : '<button class="btn del" data-a="askdel" data-v="' + t.id + '">Delete</button>') + '</div></div>';
    });
    return h + '</div>';
  }
  function cntBy() { const c = {mcq: 0, tf: 0, fill: 0}; S.qs.forEach(q => c[q.qtype]++); return c; }
  function qList(canDel) {
    if (!S.qs.length) return '<div class="mu">No questions yet.</div>';
    return S.qs.slice(0, 300).map((q, i) => {
      const a = q.qtype === 'mcq' ? String.fromCharCode(65 + +q.answer) + '. ' + (q.options[+q.answer] || '') : String(q.answer).split('|').join(' / ');
      return '<div class="item row sp"><div>' + (i + 1) + '. ' + esc(q.body) + ' <span class="pill">' + TYPES[q.qtype] + '</span>' +
        (q.qtype === 'mcq' ? '<div class="mu">' + q.options.map((o, j) => String.fromCharCode(65 + j) + '. ' + esc(o)).join(' &nbsp; ') + '</div>' : '') +
        '<div class="mu">Answer: ' + esc(a) + '</div></div>' + (canDel ? '<button class="btn del" data-a="delq" data-v="' + q.id + '">Remove</button>' : '') + '</div>';
    }).join('') + (S.qs.length > 300 ? '<div class="mu">Showing the first 300 of ' + S.qs.length + ' questions.</div>' : '');
  }
  function sumH(v, mins, c) {
    const tot = Object.keys(TYPES).reduce((a, k) => a + (num(v[k]) || 0), 0), m = num(mins) || 0;
    const over = Object.keys(TYPES).filter(k => num(v[k]) > c[k]).map(k => 'You only have ' + c[k] + ' ' + TYPES[k].toLowerCase() + ' question(s).');
    let per = '';
    if (tot > 0 && m > 0) {
      const sec = m * 60 / tot, r = Math.round(sec);
      per = '<div>Time per question: <b>' + (sec < 60 ? (Number.isInteger(sec) ? sec : sec.toFixed(1)) + ' sec' : Math.floor(r / 60) + ' min' + (r % 60 ? ' ' + (r % 60) + ' sec' : '')) + '</b>' + (sec < 60 ? ' (about ' + (Math.round(sec / 6) / 10) + ' min)' : '') + '</div>';
    }
    return '<div><b>Questions per student: ' + tot + '</b> (' + Object.keys(TYPES).map(k => (num(v[k]) || 0) + ' ' + TYPES[k].toLowerCase()).join(' + ') + ')</div>' +
      '<div>Time allowed: <b>' + m + ' min</b></div>' + (tot > 0 ? per : '<div>Choose at least one question.</div>') +
      (over.length ? '<div style="color:#b3261e">' + over.join('<br>') + '</div>' : '');
  }
  document.addEventListener('input', e => {
    const k = e.target && e.target.dataset && e.target.dataset.k;
    if (!k || k.slice(0, 2) !== 'p_' || !document.getElementById('pubsum') || !S.t) return;
    const v = {}, g = x => { const el = document.querySelector('[data-k="p_' + x + '"]'); return el ? el.value : 0; };
    Object.keys(TYPES).forEach(t => { v[t] = g(t); });
    document.getElementById('pubsum').innerHTML = sumH(v, g('min'), cntBy());
  });
  const fdt = x => new Date(x).toLocaleString('en-GB', {day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'});
  const stP = t => t.status !== 'published' ? 'Draft' : t.locked ? 'Published · 🔒 Locked' : t.opens_at && Date.parse(t.opens_at) > Date.now() ? 'Published · opens ' + fdt(t.opens_at) : 'Published';
  const toIso = v => { const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };
  function availH(t) {
    const sch = t.opens_at && Date.parse(t.opens_at) > Date.now();
    return '<div class="card"><h3>Availability to students</h3><div class="mu">Students can always <b>see</b> this test. They can only <b>start</b> it when it is available.</div>' +
      '<div style="margin:8px 0"><span class="pill">' + (t.locked ? '🔒 Locked: nobody can start it' : sch ? 'Opens ' + fdt(t.opens_at) : '✅ Available now') + '</span></div>' +
      '<div class="row">' + (t.locked || sch ? '<button class="btn" data-a="topen">Open now</button>' : '') + (t.locked ? '' : '<button class="btn sec" data-a="tlock">Lock it</button>') + '</div>' +
      '<label>' + (sch ? 'Change the opening date and time' : 'Schedule it to open at a date and time') + '</label><input type="datetime-local" data-k="o_at" value="' + esc(F.o_at || '') + '">' +
      '<div style="margin-top:8px"><button class="btn sec" data-a="tsched">Save opening time</button></div>' +
      '<div class="mu">A student who has already started the test can still finish it when you lock it. Times are in your device\'s time zone.</div></div>';
  }
  function copyH(t) {
    const o = [t.title].concat(TITLES.filter(x => x !== 'Practice' && x !== t.title));
    return '<div class="card"><h3>Duplicate or copy this test</h3><div class="mu">Makes a separate draft copy with all its questions, under the same title (a duplicate) or another title. This test stays exactly as it is' + (t.title === 'Practice' ? ', so it also remains in Practice' : '') + '.</div>' +
      '<div class="row" style="margin-top:8px">' + o.map(x => (S.cf === 'copy:' + x ? '<button class="btn" data-a="copydo" data-v="' + esc(x) + '">Yes, ' + (x === t.title ? 'duplicate' : 'copy to ' + esc(x)) + '</button><button class="btn sec" data-a="sdelno">Cancel</button>' : '<button class="btn sec" data-a="sdelask" data-v="copy:' + esc(x) + '">' + (x === t.title ? 'Duplicate under ' + esc(x) : 'Copy to ' + esc(x) + (ageFor(x).length === 1 && ageFor(x)[0] !== t.age_group ? ' (becomes ' + esc(ageFor(x)[0]) + ')' : '')) + '</button>')).join('') + '</div></div>';
  }
  function detH(t) {
    if (F.e_for !== t.id) { F.e_for = t.id; F.e_title = t.title; F.e_other = t.title_other || ''; F.e_subject = t.subject; }
    return '<div class="card"><h3>Test title and subject</h3>' +
      '<label>Test title *</label><select data-k="e_title" data-rr="1">' + opt(t.title === 'Practice' ? ['Practice'] : titlesFor(t.age_group), F.e_title, 'Select…') + '</select>' +
      (F.e_title === 'Practice' ? '<label>Name of the practice *</label><input data-k="e_other" maxlength="80" value="' + esc(F.e_other) + '">' : '') +
      '<label>Subject *</label><input data-k="e_subject" maxlength="80" value="' + esc(F.e_subject) + '">' +
      '<div class="mu">' + (t.status === 'published' ? 'This test is live. Changes show to students straight away, and results move to the new title.' : 'You can change these at any time.') + '</div>' +
      '<div style="margin-top:10px"><button class="btn" data-a="savedet">Save title and subject</button></div></div>' + copyH(t);
  }
  function editorH() {
    const t = S.t, live = t.status === 'published', c = cntBy();
    let h = '<div class="card"><div class="row sp"><div><h2>' + esc(t.subject) + '</h2><div class="mu">' + esc(TN(t)) + ' · ' + esc(agl(t.age_group)) + ' · ' + (live ? 'Published' : 'Draft') + ' · ' + S.qs.length + ' questions in the pool</div></div><button class="btn sec" data-a="closeEd">Back</button></div>' + note() + '</div>';
    h += detH(t);
    if (live) {
      return h + availH(t) + '<div class="card"><div class="mu">This test is live (' + t.duration_minutes + ' min; ' + (t.mix.mcq || 0) + ' multiple choice, ' + (t.mix.tf || 0) + ' true/false, ' + (t.mix.fill || 0) + ' fill-in per student). To change its questions, unpublish it first. This is only possible before any student has taken it.</div><div style="margin-top:10px"><button class="btn sec" data-a="unpub">Unpublish</button></div></div><div class="card"><h3>Questions</h3>' + qList(false) + '</div>';
    }
    const ty = F.q_type || 'mcq';
    h += '<div class="card"><h3>Add a question yourself</h3><label>Type</label><select data-k="q_type" data-rr="1">' + Object.keys(TYPES).map(k => '<option value="' + k + '"' + (k === ty ? ' selected' : '') + '>' + TYPES[k] + '</option>').join('') + '</select>' +
      '<label>Question</label><textarea data-k="q_body" rows="2" maxlength="1000">' + esc(F.q_body) + '</textarea>';
    if (ty === 'mcq') { h += '<label>Options (select the correct one)</label>'; for (let i = 0; i < 4; i++) h += '<div class="row" style="margin-bottom:6px;flex-wrap:nowrap"><input type="radio" name="qa" data-k="q_a" value="' + i + '" style="width:auto"' + ((F.q_a || '0') === String(i) ? ' checked' : '') + '><input data-k="q_o' + i + '" maxlength="300" value="' + esc(F['q_o' + i]) + '" placeholder="Option ' + String.fromCharCode(65 + i) + '"></div>'; }
    else if (ty === 'tf') h += '<label>Correct answer</label><select data-k="q_tf"><option' + (F.q_tf !== 'False' ? ' selected' : '') + '>True</option><option' + (F.q_tf === 'False' ? ' selected' : '') + '>False</option></select>';
    else h += '<label>Accepted answer(s); separate alternatives with |</label><textarea data-k="q_fill" rows="2" maxlength="10000">' + esc(F.q_fill) + '</textarea><div class="mu">Marking ignores capital letters, punctuation and extra spaces. A student may write up to 1000 words, but the whole answer must match one of your accepted answers.</div>';
    h += '<div style="margin-top:10px"><button class="btn" data-a="addq">Add question</button></div></div>';
    h += '<div class="card"><h3>Or upload many questions at once</h3><div class="mu">Upload a Word file (.docx) or paste text, laid out like this: number, question, options A to D, then the answer line. True/False and fill-in-the-blank questions need only the answer line. Keep each question on one line.</div>' +
      '<pre>1. Who built the ark?\nA. Moses\nB. Noah\nC. David\nD. Elijah\nAnswer: B\n\n2. God is faithful.\nAnswer: True\n\n3. Faith comes by ______ the word of God.\nAnswer: hearing</pre>' +
      '<label>Word file</label><input type="file" data-wf="1" accept=".docx"><label>Or paste your questions here</label><textarea data-k="paste" rows="5">' + esc(F.paste) + '</textarea><div style="margin-top:8px"><button class="btn sec" data-a="readpaste">Read pasted text</button></div>';
    if (S.parsed) {
      const P = S.parsed, pc = {mcq: 0, tf: 0, fill: 0}; P.qs.forEach(q => pc[q.qtype]++);
      h += '<div class="' + (P.qs.length ? 'ok2' : 'err') + '" style="margin-top:10px">Found ' + P.qs.length + ' question(s): ' + pc.mcq + ' multiple choice, ' + pc.tf + ' true/false, ' + pc.fill + ' fill-in.</div>';
      if (P.skipped.length) h += '<div class="err">' + P.skipped.length + ' item(s) skipped:<br>' + P.skipped.slice(0, 8).map(esc).join('<br>') + (P.skipped.length > 8 ? '<br>…' : '') + '</div>';
      h += P.qs.slice(0, 5).map((q, i) => '<div class="item mu">' + (i + 1) + '. ' + esc(q.body) + '</div>').join('') + (P.qs.length > 5 ? '<div class="mu">…and ' + (P.qs.length - 5) + ' more</div>' : '');
      if (P.qs.length) h += '<div class="row" style="margin-top:10px"><button class="btn" data-a="addparsed">Add these ' + P.qs.length + ' questions</button><button class="btn sec" data-a="cancelparsed">Cancel</button></div>';
    }
    h += '</div>';
    const d = k => F['p_' + k] !== undefined ? F['p_' + k] : String(t.mix && t.mix[k] ? Math.min(t.mix[k], c[k]) : c[k]);
    h += '<div class="card"><h3>Publish this test</h3><div class="mu">Your questions are sorted by type. Choose how many of each type every student receives. Each student gets a different random selection, in a different order, and the allowed time starts when they press Start.</div>';
    Object.keys(TYPES).forEach(k => { h += '<label>' + TYPES[k] + ' — you have ' + c[k] + ' (how many to give)</label><input type="number" min="0" max="' + c[k] + '" data-k="p_' + k + '" value="' + esc(d(k)) + '"' + (c[k] ? '' : ' disabled') + '>'; });
    const dv = {}; Object.keys(TYPES).forEach(k => { dv[k] = d(k); });
    h += '<label>Allowed time (minutes)</label><input type="number" min="1" max="300" data-k="p_min" value="' + esc(F.p_min !== undefined ? F.p_min : t.duration_minutes) + '">' +
      '<label>When can students start it?</label><select data-k="p_when" data-rr="1"><option value="now"' + (F.p_when !== 'sched' && F.p_when !== 'locked' ? ' selected' : '') + '>Available immediately</option><option value="sched"' + (F.p_when === 'sched' ? ' selected' : '') + '>At a date and time I choose</option><option value="locked"' + (F.p_when === 'locked' ? ' selected' : '') + '>Keep it locked until I open it</option></select>' +
      (F.p_when === 'sched' ? '<label>Opens on (date and time) *</label><input type="datetime-local" data-k="p_at" value="' + esc(F.p_at || '') + '">' : '') +
      '<div class="ok2" id="pubsum" style="margin-top:12px">' + sumH(dv, F.p_min !== undefined ? F.p_min : t.duration_minutes, c) + '</div>' +
      '<div style="margin-top:10px"><button class="btn" data-a="publish">Publish</button></div></div>';
    return h + '<div class="card"><h3>Questions in this test (' + S.qs.length + ')</h3>' + qList(true) + '</div>';
  }
  views.build = () => S.edit && S.t ? editorH() : listH();
  const resetP = () => { ['p_mcq', 'p_tf', 'p_fill', 'p_min'].forEach(k => delete F[k]); };
  acts.create = async () => {
    const t = F.n_title, s = (F.n_subject || '').trim();
    if (!t || !s || !F.n_age || (t === 'Practice' && !(F.n_other || '').trim())) { bad('Choose a title, enter a subject and choose an age group.'); return R(); }
    const r = await sb.from('tests').insert({created_by: me.id, title: t, title_other: t === 'Practice' ? F.n_other.trim() : null, subject: s, age_group: F.n_age, status: 'draft'}).select('id').single();
    if (r.error) { bad(fe(r.error)); return R(); }
    S.edit = r.data.id; F.n_subject = ''; S.msg = null; S.parsed = null; resetP(); go('build');
  };
  acts.open = d => { S.edit = d.v; S.msg = null; S.parsed = null; resetP(); go('build'); };
  acts.savedet = async () => {
    const t = F.e_title, sj = (F.e_subject || '').trim();
    if (!t || !sj || (t === 'Practice' && !(F.e_other || '').trim())) { bad('Choose a title and enter a subject.'); return R(); }
    S.cf = null;
    const r = await sb.from('tests').update({title: t, title_other: t === 'Practice' ? F.e_other.trim() : null, subject: sj}).eq('id', S.edit).select('id');
    if (r.error) bad(fe(r.error)); else if (!r.data || !r.data.length) bad('Not allowed.'); else { ok('Title and subject saved.'); F.e_for = null; }
    go('build');
  };
  async function setAvail(patch, msg) {
    const r = await sb.from('tests').update(patch).eq('id', S.edit).select('id');
    if (r.error) bad(fe(r.error)); else if (!r.data || !r.data.length) bad('Not allowed.'); else ok(msg);
    go('build');
  }
  acts.tlock = () => setAvail({locked: true}, 'Test locked. Students can still see it but cannot start it.');
  acts.topen = () => setAvail({locked: false, opens_at: null}, 'Test opened. Students can start it now.');
  acts.tsched = () => {
    const v = toIso(F.o_at);
    if (!v) { bad('Choose the date and time first.'); return R(); }
    if (Date.parse(v) <= Date.now()) { bad('The opening time must be in the future. Use "Open now" to open it straight away.'); return R(); }
    return setAvail({locked: false, opens_at: v}, 'The test will open on ' + fdt(v) + '.');
  };
  acts.copydo = async d => {
    S.cf = null;
    const r = await sb.rpc('copy_test', {p_test: S.edit, p_title: d.v});
    if (r.error) { bad(fe(r.error)); return go('build'); }
    S.edit = r.data; S.t = null; S.parsed = null; F.e_for = null; resetP(); ok('Done. You are now editing the new draft copy under ' + d.v + '; the original is unchanged. You can rename its subject below.'); go('build');
  };
  acts.closeEd = () => { S.edit = null; S.t = null; S.msg = null; S.parsed = null; go('build'); };
  acts.askdel = d => { S.cf = d.v; R(); };
  acts.deltest = async d => { const r = await sb.from('tests').delete().eq('id', d.v); S.cf = null; if (r.error) bad(fe(r.error)); else ok('Test deleted.'); go(view); };
  acts.addq = async () => {
    const ty = F.q_type || 'mcq', body = (F.q_body || '').trim(); let row;
    if (!body) { bad('Enter the question text.'); return R(); }
    if (ty === 'mcq') {
      const o = [0, 1, 2, 3].map(i => (F['q_o' + i] || '').trim());
      if (o.some(x => !x)) { bad('Fill in all four options.'); return R(); }
      row = {qtype: 'mcq', body: body, options: o, answer: F.q_a || '0'};
    } else if (ty === 'tf') row = {qtype: 'tf', body: body, options: null, answer: F.q_tf === 'False' ? 'False' : 'True'};
    else { const a = (F.q_fill || '').trim(); if (!a) { bad('Enter the accepted answer.'); return R(); } row = {qtype: 'fill', body: body, options: null, answer: a}; }
    row.test_id = S.edit;
    const r = await sb.from('questions').insert(row);
    if (r.error) { bad(fe(r.error)); return R(); }
    ['q_body', 'q_o0', 'q_o1', 'q_o2', 'q_o3', 'q_fill'].forEach(k => delete F[k]); F.q_a = '0'; S.msg = null; go('build');
  };
  acts.delq = async d => { const r = await sb.from('questions').delete().eq('id', d.v); if (r.error) bad(fe(r.error)); go('build'); };
  function setParsed(txt) { S.parsed = parseQ(txt); S.msg = null; R(); }
  acts.readpaste = () => { if (!(F.paste || '').trim()) { bad('Paste your questions first.'); return R(); } setParsed(F.paste); };
  acts.cancelparsed = () => { S.parsed = null; R(); };
  acts.addparsed = async () => {
    const rows = S.parsed.qs.map(q => Object.assign({test_id: S.edit}, q));
    if (rows.length > 2000) { bad('Please upload at most 2000 questions at a time.'); return R(); }
    for (let i = 0; i < rows.length; i += 200) {
      const r = await sb.from('questions').insert(rows.slice(i, i + 200));
      if (r.error) { bad(fe(r.error)); return go('build'); }
    }
    ok(rows.length + ' questions added.'); S.parsed = null; F.paste = ''; go('build');
  };
  acts.publish = async () => {
    const c = cntBy(), mix = {};
    for (const k of Object.keys(TYPES)) {
      const v = F['p_' + k] !== undefined ? num(F['p_' + k]) : num(S.t.mix && S.t.mix[k] ? Math.min(S.t.mix[k], c[k]) : c[k]);
      if (v < 0 || v > c[k]) { bad('You only have ' + c[k] + ' ' + TYPES[k].toLowerCase() + ' question(s).'); return R(); }
      mix[k] = v;
    }
    const mins = F.p_min !== undefined ? num(F.p_min) : S.t.duration_minutes;
    let opens = null; const locked = F.p_when === 'locked';
    if (F.p_when === 'sched') {
      opens = toIso(F.p_at);
      if (!opens) { bad('Choose the date and time the test should open.'); return R(); }
      if (Date.parse(opens) <= Date.now()) { bad('The opening time must be in the future.'); return R(); }
    }
    const r = await sb.rpc('publish_test', {p_test: S.edit, p_mix: mix, p_minutes: mins, p_opens_at: opens, p_locked: locked});
    if (r.error) bad(fe(r.error)); else ok(locked ? 'Test published but LOCKED. Students can see it but cannot start it until you open it.' : opens ? 'Test published. Students can see it now and can start it from ' + fdt(opens) + '.' : 'Test published. Students in age group ' + S.t.age_group + ' can now see it and start it.');
    F.p_when = undefined; F.p_at = undefined;
    go('build');
  };
  acts.unpub = async () => {
    const r = await sb.from('tests').update({status: 'draft'}).eq('id', S.edit).select('id');
    if (r.error) bad(fe(r.error)); else if (!r.data || !r.data.length) bad('Not allowed.'); else ok('Test unpublished.');
    go('build');
  };

  /* ================= catalogue ================= */
  load.cat = async () => {
    S.all = await pg((a, b) => sb.from('tests').select('id,created_by,title,title_other,subject,age_group,status,locked,opens_at,duration_minutes,mix').order('title').order('age_group').order('subject').order('id').range(a, b));
    S.names = {};
    if (isAd()) (await pg((a, b) => sb.from('profiles').select('id,first_name,last_name').in('role', ['tutor', 'coadmin', 'super']).order('id').range(a, b))).forEach(p => { S.names[p.id] = p.first_name + ' ' + p.last_name; });
  };
  views.cat = () => {
    let h = '<div class="card"><h2>Question catalogue</h2><div class="mu">Every test on the app. You can edit only the tests you prepared.</div>' + note() + '</div>';
    if (!S.all.length) return h + '<div class="card mu">No tests yet.</div>';
    const G = {}; S.all.forEach(t => (G[TN(t)] = G[TN(t)] || []).push(t));
    Object.keys(G).forEach(g => {
      h += '<div class="card"><h3>' + esc(g) + '</h3>' + G[g].map(t => {
        const mine = t.created_by === me.id, by = mine ? 'you' : (isAd() ? (S.names[t.created_by] || 'unknown') : 'another tutor');
        let r = '<div class="item"><div class="row sp"><div>' + esc(t.subject) + ' <span class="pill">' + stP(t) + '</span><div class="mu">' + esc(agl(t.age_group)) + ' · by ' + esc(by) + '</div></div><div class="row"><button class="btn sec" data-a="viewq" data-v="' + t.id + '">' + (S.open === t.id ? 'Hide' : 'View') + ' questions</button>' + ((mine || isAd()) ? '<button class="btn sec" data-a="open" data-v="' + t.id + '">Edit</button>' : '') + (isSuper() ? (S.cf === 'T:' + t.id ? '<button class="btn del" data-a="sdeltest" data-v="' + t.id + '">Yes, delete for ever</button><button class="btn sec" data-a="sdelno">Cancel</button>' : '<button class="btn del" data-a="sdelask" data-v="T:' + t.id + '">Delete for ever</button>') : '') + '</div></div>' + (S.cf === 'T:' + t.id ? '<div class="err">This permanently deletes this test, ALL its questions and EVERY student result for it. It cannot be undone.</div>' : '');
        if (S.open === t.id) { const q = S.openQs[t.id] || []; r += '<ol>' + q.slice(0, 300).map(x => '<li>' + esc(x.body) + ' <span class="mu">(' + TYPES[x.qtype] + ')</span>' + (isSuper() ? (S.cf === 'Q:' + x.id ? ' <button class="btn del" data-a="sdelq" data-v="' + x.id + '">Confirm delete</button> <button class="btn sec" data-a="sdelno">Cancel</button>' : ' <button class="btn del" data-a="sdelask" data-v="Q:' + x.id + '">Delete</button>') : '') + '</li>').join('') + '</ol>' + (q.length ? '' : '<div class="mu">No questions yet.</div>'); }
        return r + '</div>';
      }).join('') + '</div>';
    });
    return h;
  };
  acts.sdelask = d => { S.cf = d.v; S.msg = null; R(); };
  acts.sdelno = () => { S.cf = null; R(); };
  acts.sdeltest = async d => {
    const r = await sb.rpc('super_delete_test', {p_test: d.v}); S.cf = null;
    if (r.error) bad(fe(r.error)); else { const x = r.data || {}; ok('Test deleted for ever (' + (x.questions || 0) + ' questions and ' + (x.results || 0) + ' student results removed).'); }
    go(view);
  };
  acts.sdelq = async d => {
    const r = await sb.rpc('super_delete_question', {p_question: d.v}); S.cf = null;
    if (r.error) { bad(fe(r.error)); return R(); }
    ok('Question deleted for ever.'); S.openQs = {}; S.open = null; go(view);
  };
  acts.sdeluser = async d => {
    const r = await sb.rpc('super_delete_user', {p_user: d.v}); S.cf = null;
    if (r.error) { bad(fe(r.error)); return R(); }
    ok('User deleted for ever.'); try { await loadUsers(); } catch (e) {} R();
  };
  acts.viewq = async d => {
    if (S.open === d.v) { S.open = null; return R(); }
    try { S.openQs[d.v] = await pg((a, b) => sb.from('questions').select('id,qtype,body').eq('test_id', d.v).order('created_at').order('id').range(a, b)); S.open = d.v; } catch (e) { bad('Could not load the questions.'); }
    R();
  };

  /* ================= approvals (admin) ================= */
  load.appr = async () => {
    S.pend = await pg((a, b) => sb.from('profiles').select('*').eq('status', 'pending').order('created_at').order('id').range(a, b));
    S.act = await pg((a, b) => sb.from('profiles').select('*').eq('status', 'active').in('role', ['tutor', 'coadmin']).order('created_at').order('id').range(a, b));
  };
  const RL = {tutor: 'Tutor', coadmin: 'Co-admin'};
  const det = u => esc(u.gender) + ' · ' + esc(u.phone) + ' · ' + esc(u.email) + ' · teaches ' + esc(agl(u.age_group)) + ' · ' + esc(u.parish) + ' parish, ' + esc(u.zone) + ' zone, ' + esc(u.province);
  views.appr = () => {
    const sup = me.role === 'super';
    let h = '<div class="card"><h2>Pending applications</h2>' + note();
    if (!S.pend.length) h += '<div class="mu">None.</div>';
    S.pend.forEach(u => {
      const can = u.role === 'tutor' || sup;
      h += '<div class="item row sp"><div><b>' + esc(u.first_name + ' ' + u.last_name) + '</b> <span class="pill">' + RL[u.role] + '</span><div class="mu">' + det(u) + '</div></div>' +
        (can ? '<div class="row"><button class="btn" data-a="decide" data-v="' + u.id + '" data-ok="1">Approve</button><button class="btn del" data-a="decide" data-v="' + u.id + '" data-ok="0">Reject</button></div>' : '<span class="mu">Super Admin only</span>') + '</div>';
    });
    h += '</div><div class="card"><h3>Active tutors and co-admins</h3>';
    if (!S.act.length) h += '<div class="mu">None yet.</div>';
    S.act.forEach(u => {
      const can = u.role === 'tutor' || sup;
      h += '<div class="item row sp"><div>' + esc(u.first_name + ' ' + u.last_name) + ' <span class="pill">' + RL[u.role] + '</span><div class="mu">' + det(u) + '</div></div>' +
        (can ? (S.cf === u.id ? '<button class="btn del" data-a="rmaccess" data-v="' + u.id + '">Confirm remove</button>' : '<button class="btn del" data-a="askrm" data-v="' + u.id + '">Remove access</button>') : '') + '</div>';
    });
    return h + '</div>';
  };
  acts.decide = async (d) => {
    const r = await sb.rpc('approve_user', {p_user: d.v, p_approve: d.ok === '1'});
    if (r.error) bad(fe(r.error)); else ok(d.ok === '1' ? 'Approved.' : 'Application rejected.');
    go('appr');
  };
  acts.askrm = d => { S.cf = d.v; R(); };
  acts.rmaccess = async d => { const r = await sb.rpc('remove_access', {p_user: d.v}); S.cf = null; if (r.error) bad(fe(r.error)); else ok('Access removed.'); go('appr'); };

  /* ================= results (admin) ================= */
  const dayStart = s => s ? new Date(s + 'T00:00:00').toISOString() : null;
  const nextDay = s => { if (!s) return null; const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + 1); return d.toISOString(); };
  load.res = async () => {
    const seen = {};
    const rows = await pg((a, b) => sb.rpc('admin_results', {p_from: dayStart(F.r_from), p_to: nextDay(F.r_to), p_age: F.r_age || null}).range(a, b));
    S.rows = rows.filter(r => { const k = [r.student_id, r.title, r.title_other, r.subject, r.quiz_age_group, r.taken_at].join('|'); if (seen[k]) return false; seen[k] = 1; return true; });
  };
  function board() {   // age group -> title -> ranked students with subject scores and weighted grand score
    const A = {}, lo = F.r_min !== undefined && F.r_min !== '' ? +F.r_min : null, hi = F.r_max !== undefined && F.r_max !== '' ? +F.r_max : null;
    (S.rows || []).forEach(r => {
      const tk = r.title + '|' + (r.title_other || ''), a = A[r.quiz_age_group] = A[r.quiz_age_group] || {};
      const g = a[tk] = a[tk] || {name: r.title === 'Practice' ? 'Practice – ' + (r.title_other || '') : r.title, subs: [], st: {}};
      if (g.subs.indexOf(r.subject) < 0) g.subs.push(r.subject);
      const s = g.st[r.student_id] = g.st[r.student_id] || {p: r, by: {}, sc: 0, tt: 0};
      const x = s.by[r.subject] = s.by[r.subject] || {s: 0, t: 0}; x.s += r.score || 0; x.t += r.total || 0; s.sc += r.score || 0; s.tt += r.total || 0;
    });
    Object.keys(A).forEach(age => Object.keys(A[age]).forEach(k => {
      const g = A[age][k]; g.subs.sort();
      g.list = Object.keys(g.st).map(id => { const s = g.st[id]; s.pct = s.tt ? Math.round(s.sc / s.tt * 1000) / 10 : 0; return s; })
        .filter(s => (lo === null || s.pct >= lo) && (hi === null || s.pct <= hi))
        .sort((x, y) => y.pct - x.pct || (y.sc - x.sc) || (x.p.last_name + x.p.first_name).localeCompare(y.p.last_name + y.p.first_name));
    }));
    return A;
  }
  views.res = () => {
    const B = board();
    let h = '<div class="card"><div class="row sp"><div><h2>Results</h2><div class="mu">Students are ranked by grand score (total correct ÷ total questions across the subjects under a title), highest first, within each age group.</div></div><button class="btn" data-a="xl" data-v="all">Download all (Excel)</button></div>' +
      '<div class="row" style="margin-top:8px"><div style="flex:1;min-width:130px"><label>Taken from</label><input type="date" data-k="r_from" value="' + esc(F.r_from) + '"></div><div style="flex:1;min-width:130px"><label>Taken up to</label><input type="date" data-k="r_to" value="' + esc(F.r_to) + '"></div>' +
      '<div style="flex:1;min-width:110px"><label>Grand score from %</label><input type="number" min="0" max="100" data-k="r_min" value="' + esc(F.r_min) + '"></div><div style="flex:1;min-width:110px"><label>Grand score up to %</label><input type="number" min="0" max="100" data-k="r_max" value="' + esc(F.r_max) + '"></div>' +
      '<div style="flex:1;min-width:110px"><label>Age group</label><select data-k="r_age"><option value="">All</option>' + AG.map(a => '<option' + (a === F.r_age ? ' selected' : '') + '>' + esc(agl(a)) + '</option>').join('') + '</select></div></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn" data-a="applyres">Apply filters</button><button class="btn sec" data-a="clearres">Clear</button></div>' + note() + '</div>';
    let any = false;
    AG.forEach(age => {
      if (!B[age]) return; any = true;
      h += '<div class="card"><div class="row sp"><h2>' + esc(agl(age)) + '</h2><button class="btn sec" data-a="xl" data-v="' + age + '">Download Excel</button></div>';
      Object.keys(B[age]).sort().forEach(k => {
        const g = B[age][k];
        h += '<h3 style="margin-top:12px">' + esc(g.name) + ' <span class="mu">(' + g.list.length + ' student' + (g.list.length === 1 ? '' : 's') + ')</span></h3>';
        if (!g.list.length) { h += '<div class="mu">No student matches the filters.</div>'; return; }
        h += '<div class="tw"><table><tr><th>#</th><th>Name</th><th>Zone</th><th>Phone</th>' + g.subs.map(s => '<th>' + esc(s) + '</th>').join('') + '<th>Grand score</th><th>%</th></tr>' +
          g.list.map((s, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(s.p.first_name + ' ' + s.p.last_name) + '</td><td>' + esc(s.p.zone) + '</td><td>' + esc(s.p.phone) + '</td>' +
            g.subs.map(x => '<td>' + (s.by[x] ? s.by[x].s + '/' + s.by[x].t : '–') + '</td>').join('') + '<td>' + s.sc + '/' + s.tt + '</td><td>' + s.pct + '</td></tr>').join('') + '</table></div>';
      });
      h += '</div>';
    });
    return h + (any ? '' : '<div class="card mu">No results match.</div>');
  };
  acts.applyres = () => { S.msg = null; go('res'); };
  acts.clearres = () => { ['r_from', 'r_to', 'r_min', 'r_max', 'r_age'].forEach(k => delete F[k]); S.msg = null; go('res'); };
  const cell = v => typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;   // stops spreadsheet formula injection
  acts.xl = d => {
    if (typeof XLSX === 'undefined') { bad('The Excel tool did not load.'); return R(); }
    const B = board(), ages = d.v === 'all' ? AG.filter(a => B[a]) : (B[d.v] ? [d.v] : []);
    if (!ages.length) { bad('There are no results to download.'); return R(); }
    const wb = XLSX.utils.book_new();
    ages.forEach(age => {
      const subs = []; Object.keys(B[age]).forEach(k => B[age][k].subs.forEach(s => { if (subs.indexOf(s) < 0) subs.push(s); }));
      const rows = [['Rank', 'Test title', 'First name', 'Last name', 'Gender', 'Age group', 'Province', 'Zone', 'Phone number', 'Email'].concat(subs.map(cell), ['Grand score', 'Total questions', 'Percentage'])];
      Object.keys(B[age]).sort().forEach(k => B[age][k].list.forEach((s, i) => {
        const p = s.p;
        rows.push([i + 1, cell(B[age][k].name), cell(p.first_name), cell(p.last_name), p.gender, p.age_group, cell(p.province), cell(p.zone), cell(p.phone), cell(p.email)]
          .concat(subs.map(x => s.by[x] ? s.by[x].s : ''), [s.sc, s.tt, s.pct]));
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), agl(age));
    });
    const blob = new Blob([XLSX.write(wb, {bookType: 'xlsx', type: 'array'})], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'HTCQA_Results_' + (d.v === 'all' ? 'All_Ages' : 'Ages_' + d.v) + '.xlsx';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  /* ================= messages (admin): private trails; the admin can only answer people who wrote in ================= */
  load.msgs = async () => { const r = await sb.rpc('msg_admin_threads'); S.msgs = r.data || []; };
  views.msgs = () => {
    let h = '<div class="card"><h2>Messages</h2><div class="mu">Messages from students and tutors. You can only answer people who wrote to you. Your answer appears to them as <b>' + (me.role === 'super' ? 'Super Admin' : 'Co-Admin') + '</b>, never with your name. Each trail is private between the sender and the admins.</div>' + note() + '</div>';
    if (!S.msgs.length) return h + '<div class="card mu">No messages.</div>';
    return h + S.msgs.map(m => '<div class="card"><div class="row sp"><h3>' + esc(m.subject) + '</h3>' + (m.needs_reply ? '<span class="pill">Needs reply</span>' : '<span class="mu">Answered</span>') + '</div>' +
      '<div class="mu">' + esc(m.name) + ' · ' + esc(m.role || '') + ' · ' + esc(m.phone || '') + ' · ' + esc(m.email || '') + ' · ' + fdt(m.created_at) + '</div>' +
      '<div class="trail">' + m.posts.map(p => '<div class="tb ' + (p.mine ? 'tm' : 'tt') + '"><div class="tw">' + esc(p.who) + ' · ' + fdt(p.at) + '</div><div style="white-space:pre-wrap">' + esc(p.body) + '</div></div>').join('') + '</div>' +
      '<textarea data-k="rp_' + esc(m.id) + '" rows="2" maxlength="2000" placeholder="Reply to ' + esc(String(m.name).split(' ')[0]) + '…">' + esc(F['rp_' + m.id] || '') + '</textarea>' +
      '<div style="margin-top:6px"><button class="btn" data-a="mreply" data-v="' + esc(m.id) + '">Send reply</button></div></div>').join('');
  };
  acts.mreply = async d => {
    const t = (F['rp_' + d.v] || '').trim(); if (!t) { bad('Write a reply first.'); return R(); }
    const r = await sb.rpc('msg_reply', {p_message: d.v, p_body: t});
    if (r.error) bad(fe(r.error)); else { ok('Reply sent.'); delete F['rp_' + d.v]; const x = await sb.rpc('msg_admin_threads'); S.msgs = x.data || []; }
    R();
  };

  /* ================= reset a score (Super Admin only) ================= */
  load.reset = async () => { S.found = null; S.who = null; S.att = []; };
  views.reset = () => {
    let h = '<div class="card"><h2>Reset a score</h2><div class="mu">Clears a student’s result for one test so they can take it again. Only you can do this.</div><label>Find a student (first name, last name or phone number — one word)</label><div class="row"><input data-k="rs_q" maxlength="40" value="' + esc(F.rs_q) + '" style="flex:1"><button class="btn" data-a="rsfind">Search</button></div>' + note() + '</div>';
    if (S.found) {
      h += '<div class="card"><h3>Matches</h3>' + (S.found.length ? S.found.map(p => '<div class="item row sp"><div>' + esc(p.first_name + ' ' + p.last_name) + '<div class="mu">' + esc(p.phone) + ' · ' + esc(agl(p.age_group)) + ' · ' + esc(p.zone) + '</div></div><button class="btn sec" data-a="rspick" data-v="' + p.id + '">Select</button></div>').join('') : '<div class="mu">No student found.</div>') + '</div>';
    }
    if (S.who) {
      h += '<div class="card"><h3>' + esc(S.who.first_name + ' ' + S.who.last_name) + '</h3>' + (S.att.length ? S.att.map(a => { const t = a.tests || {}; return '<div class="item row sp"><div>' + esc((t.title === 'Practice' ? 'Practice – ' + (t.title_other || '') : t.title) + ' · ' + t.subject) + '<div class="mu">' + (a.score == null ? 'In progress' : a.score + ' / ' + a.total) + ' · ' + dt(a.submitted_at || a.started_at) + '</div></div>' +
        (S.cf === a.test_id ? '<button class="btn del" data-a="rsdo" data-v="' + a.test_id + '">Confirm reset</button>' : '<button class="btn del" data-a="rsask" data-v="' + a.test_id + '">Reset</button>') + '</div>'; }).join('') : '<div class="mu">This student has not started any test.</div>') + '</div>';
    }
    return h;
  };
  acts.rsfind = async () => {
    const t = String(F.rs_q || '').trim().split(/\s+/)[0].replace(/[^\p{L}\p{N}]/gu, '');
    if (t.length < 2) { bad('Type at least 2 letters or digits.'); return R(); }
    const r = await sb.from('profiles').select('id,first_name,last_name,phone,age_group,zone').eq('role', 'student').or('first_name.ilike.%' + t + '%,last_name.ilike.%' + t + '%,phone.ilike.%' + t + '%').order('last_name').limit(20);
    S.found = r.data || []; S.who = null; S.msg = null; R();
  };
  async function loadAtt() { const r = await sb.from('attempts').select('test_id,status,score,total,started_at,submitted_at,tests(title,title_other,subject)').eq('student_id', S.who.id).order('started_at', {ascending: false}); const seen = {}; S.att = (r.data || []).filter(x => seen[x.test_id] ? false : (seen[x.test_id] = true)); }
  acts.rspick = async d => { S.who = (S.found || []).find(p => p.id === d.v); S.cf = null; S.msg = null; await loadAtt(); R(); };
  acts.rsask = d => { S.cf = d.v; R(); };
  acts.rsdo = async d => {
    const r = await sb.rpc('reset_attempt', {p_student: S.who.id, p_test: d.v}); S.cf = null;
    if (r.error) bad(fe(r.error)); else ok('Score reset. The student can take that test again.');
    await loadAtt(); R();
  };

  /* ================= wiring ================= */
  acts.tab = d => { S.msg = null; S.cf = null; go(d.v); };
  async function readFile(f) {
    if (!/\.docx$/i.test(f.name)) { bad('Please choose a .docx Word file.'); return R(); }
    if (f.size > 5 * 1024 * 1024) { bad('That file is too large (limit 5 MB).'); return R(); }
    try { setParsed(await docxText(f)); } catch (e) { bad('Could not read that file. Please save it as a .docx Word file and try again.'); R(); }
  }
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.rr) { F[t.dataset.k] = t.value; R(); return; }
    if (t.dataset && t.dataset.wf !== undefined && t.files && t.files[0]) readFile(t.files[0]);
  });

  /* ================= all users (admins only) ================= */
  const UCOLS = 'id,role,status,first_name,last_name,gender,age_group,province,zone,parish,phone,email,created_at';
  const UPAGE = 50;
  const U = {rows: [], n: 0, page: 0};
  function uquery(sel, opt) {
    let q = sb.from('profiles').select(sel, opt);
    if (F.u_role) q = q.eq('role', F.u_role);
    if (F.u_age) q = q.eq('age_group', F.u_age);
    if (F.u_status) q = q.eq('status', F.u_status);
    const t = String(F.u_q || '').trim().split(/\s+/)[0].replace(/[^\p{L}\p{N}@._-]/gu, '');
    if (t) q = q.or('first_name.ilike.%' + t + '%,last_name.ilike.%' + t + '%,phone.ilike.%' + t + '%,email.ilike.%' + t + '%');
    return q.order('last_name').order('first_name').order('id');
  }
  async function loadUsers() {
    const r = await uquery(UCOLS, {count: 'exact'}).range(U.page * UPAGE, U.page * UPAGE + UPAGE - 1);
    if (r.error) throw r.error;
    U.rows = r.data || []; U.n = r.count || 0;
  }
  load.users = async () => { U.page = 0; await loadUsers(); };
  views.users = () => {
    const o = (arr, v, ph) => '<option value="">' + ph + '</option>' + arr.map(x => '<option value="' + esc(x[0]) + '"' + (x[0] === v ? ' selected' : '') + '>' + esc(x[1]) + '</option>').join('');
    const from = U.n ? U.page * UPAGE + 1 : 0, to = Math.min(U.n, (U.page + 1) * UPAGE);
    let h = '<div class="card"><h2>All users</h2><div class="mu">Everyone who has signed up. Search by name, phone number or email (one word).</div>' +
      '<div class="row" style="margin-top:8px"><input data-k="u_q" maxlength="60" placeholder="Search…" value="' + esc(F.u_q) + '" style="flex:1;min-width:160px">' +
      '<select data-k="u_role">' + o(Object.keys(RN).map(k => [k, RN[k]]), F.u_role, 'All roles') + '</select>' +
      '<select data-k="u_age">' + o(AG.map(a => [a, agl(a)]), F.u_age, 'All age groups') + '</select>' +
      '<select data-k="u_status">' + o([['active', 'Active'], ['pending', 'Pending'], ['rejected', 'Rejected'], ['suspended', 'Suspended']], F.u_status, 'All statuses') + '</select></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn" data-a="usearch">Search</button><button class="btn sec" data-a="uxl">Download Excel</button></div>' + note() + '</div>';
    const cu = S.cf && S.cf.slice(0, 2) === 'U:' ? U.rows.find(u => 'U:' + u.id === S.cf) : null;
    h += (cu ? '<div class="card"><div class="err">Delete ' + esc(cu.first_name + ' ' + cu.last_name) + ' for ever? Their login, profile, results and messages are erased and cannot be recovered. Any tests they prepared are kept and passed to you.</div></div>' : '') + '<div class="card"><div class="mu">' + (U.n ? 'Showing ' + from + '–' + to + ' of ' + U.n : 'No users found.') + '</div>';
    if (U.rows.length) {
      h += '<div class="tw"><table><tr><th>Name</th><th>Role</th><th>Status</th><th>Age group</th><th>Gender</th><th>Phone</th><th>Email</th><th>Zone</th><th>Province</th><th>Parish</th><th>Joined</th>' + (isSuper() ? '<th></th>' : '') + '</tr>' +
        U.rows.map(u => '<tr><td>' + esc(u.first_name + ' ' + u.last_name) + '</td><td>' + esc(RN[u.role] || u.role) + '</td><td>' + esc(u.status) + '</td><td>' + esc(u.age_group) + '</td><td>' + esc(u.gender) + '</td><td>' + esc(u.phone) + '</td><td>' + esc(u.email) + '</td><td>' + esc(u.zone) + '</td><td>' + esc(u.province) + '</td><td>' + esc(u.parish || '') + '</td><td>' + dt(u.created_at) + '</td>' + (isSuper() ? '<td>' + (u.role === 'super' ? '' : S.cf === 'U:' + u.id ? '<button class="btn del" data-a="sdeluser" data-v="' + u.id + '">Yes, delete</button> <button class="btn sec" data-a="sdelno">Cancel</button>' : '<button class="btn del" data-a="sdelask" data-v="U:' + u.id + '">Delete</button>') + '</td>' : '') + '</tr>').join('') + '</table></div>';
      h += '<div class="row" style="margin-top:10px"><button class="btn sec" data-a="upage" data-v="-1"' + (U.page ? '' : ' disabled') + '>Previous</button><button class="btn sec" data-a="upage" data-v="1"' + (to < U.n ? '' : ' disabled') + '>Next</button></div>';
    }
    return h + '</div>';
  };
  acts.usearch = async () => { S.msg = null; U.page = 0; try { await loadUsers(); } catch (e) { bad('Could not load users.'); } R(); };
  acts.upage = async d => { S.msg = null; U.page = Math.max(0, U.page + (+d.v)); try { await loadUsers(); } catch (e) { bad('Could not load users.'); } R(); };
  acts.uxl = async () => {
    if (typeof XLSX === 'undefined') { bad('The Excel tool did not load.'); return R(); }
    let all; try { all = await pg((a, b) => uquery(UCOLS).range(a, b)); } catch (e) { bad('Could not download the list.'); return R(); }
    if (!all.length) { bad('There are no users to download.'); return R(); }
    const rows = [['No.', 'First name', 'Last name', 'Role', 'Status', 'Age group', 'Gender', 'Phone number', 'Email', 'Zone', 'Province', 'Parish', 'Joined']]
      .concat(all.map((u, i) => [i + 1, cell(u.first_name), cell(u.last_name), RN[u.role] || u.role, u.status, u.age_group, u.gender, cell(u.phone), cell(u.email), cell(u.zone), cell(u.province), cell(u.parish || ''), dt(u.created_at)]));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Users');
    const blob = new Blob([XLSX.write(wb, {bookType: 'xlsx', type: 'array'})], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const el = document.createElement('a'); el.href = URL.createObjectURL(blob); el.download = 'HTCQA_Users.xlsx';
    document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(el.href), 4000);
  };

  window.STAFF = {
    tabs: role => {
      const t = [['build', 'Set questions'], ['cat', 'Catalogue']];
      if (role === 'coadmin' || role === 'super') t.push(['appr', 'Approvals'], ['res', 'Results'], ['users', 'All users'], ['msgs', 'Messages']);
      if (role === 'super') t.push(['reset', 'Reset a score']);
      return t;
    },
    views: views, acts: acts, load: load, _t: {parseQ: parseQ, docxText: docxText}
  };
})();
