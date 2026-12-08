/* HTCQA – community chat (TeenzGram / AdultsGram), inbox, admin notices and chat moderation.
   Loaded before app.js; uses its globals at run time. Every rule (who may join, read, send, see a card)
   is enforced by the database, not by this file. */
(function () {
  'use strict';
  const RM = {teenz: {name: 'TeenzGram', icon: '🌟', sub: 'Ages 4 to 19'}, adults: {name: 'AdultsGram', icon: '🏡', sub: 'YAYA and Adults'}};
  const AUD = {all: 'All users', teen: 'Ages 4–19 only (4-5, 6-8, 9-12, 13-15, 16-19)', adult: 'YAYA and Adult only'};
  const AUDS = {all: 'All users', teen: 'Ages 4–19', adult: 'YAYA and Adult'};
  const ROLE = {admin: 'Admin', tutor: 'Tutor', student: ''};
  const C = {st: null, room: null, msgs: [], last: 0, joined: false, unread: 0, n: 0, polling: false, sending: false, warn: '',
    notices: [], threads: [], sent: [], flags: [], muted: [], cf: null, msg: null, sure: null, focus: false, editing: 0, replyTo: null};
  const $c = s => document.querySelector(s);
  const isAd = () => me && (me.role === 'super' || me.role === 'coadmin');
  const ce = e => { const m = (e && e.message) || ''; return /^(Invalid word|Not allowed|Choose who|Write a message|Join the group|Too many messages)/.test(m) ? m : 'Something went wrong. Please try again.'; };
  const hm = x => new Date(x).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
  const dl = x => {
    const d = new Date(x), t = new Date(), y = new Date(Date.now() - 864e5), s = z => z.toDateString();
    return s(d) === s(t) ? 'Today' : s(d) === s(y) ? 'Yesterday' : d.toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'});
  };
  const dtm = x => new Date(x).toLocaleString('en-GB', {day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'});
  const hue = n => { let x = 0; for (const c of String(n)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
  const snip = t => { t = String(t || '').replace(/\s+/g, ' '); return t.length > 90 ? t.slice(0, 90) + '…' : t; };
  const quoteH = m => !m.reply_to ? '' : m.r_name
    ? '<button class="cq q-' + m.r_role + '" data-a="cgoto" data-v="' + m.reply_to + '"><b>' + esc(m.r_name) + '</b><span>' + esc(snip(m.r_body)) + '</span></button>'
    : '<div class="cq gone"><span>↩ The original message was deleted</span></div>';
  const msgNote = () => C.msg ? '<div class="' + (C.msg.k === 'ok' ? 'ok2' : 'err') + '">' + esc(C.msg.s) + '</div>' : '';
  const ok = s => { C.msg = {k: 'ok', s: s}; }, bad = s => { C.msg = {k: 'err', s: s}; };

  /* ---------- status (which groups I can use, unread inbox count) ---------- */
  function badge() { const b = document.querySelector('[data-a="tab"][data-v="inbox"]'); if (b) b.textContent = 'Inbox' + (C.unread ? ' (' + C.unread + ')' : ''); }
  async function status() {
    const r = await sb.rpc('chat_status'); if (r.error || !r.data) return false;
    C.st = r.data; if (C.st.unread !== C.unread) { C.unread = C.st.unread; badge(); } return true;
  }
  const roomInfo = k => ((C.st && C.st.rooms) || []).find(x => x.room === k);

  /* ---------- messages ---------- */
  async function loadMsgs() {
    const r = await sb.rpc('chat_fetch', {p_room: C.room, p_after: 0});
    C.msgs = r.data || []; C.last = C.msgs.length ? C.msgs[C.msgs.length - 1].id : 0;
  }
  function bubbles() {
    let h = '', prevDay = '', prevU = '', prevT = 0;
    C.msgs.forEach(m => {
      const day = dl(m.created_at), t = Date.parse(m.created_at), mine = m.user_id === me.id;
      if (day !== prevDay) { h += '<div class="cday"><span>' + esc(day) + '</span></div>'; prevDay = day; prevU = ''; }
      const first = m.user_id !== prevU || t - prevT > 5 * 60000; prevU = m.user_id; prevT = t;
      const del = mine || isAd();
      h += '<div class="cm r-' + m.role + (mine ? ' me' : '') + (first ? ' first' : '') + '" data-mid="' + m.id + '">' + (mine ? '' : first ? '<div class="cavs" style="--h:' + hue(m.name) + '">' + esc(m.name.charAt(0).toUpperCase()) + '</div>' : '<div class="cavs sp"></div>') + '<div class="cb">' +
        (first ? '<div class="chd"><button class="cn" data-a="cprof" data-v="' + esc(m.user_id) + '">' + esc(m.name) + '</button>' + (ROLE[m.role] ? '<span class="crole">' + ROLE[m.role] + '</span>' : '') + '</div>' : '') +
        quoteH(m) + '<div class="ct">' + esc(m.body) + '</div><div class="cmeta"><button class="cdel" data-a="creply" data-v="' + m.id + '">Reply</button>' + (mine ? '<button class="cdel" data-a="cedit" data-v="' + m.id + '">Edit</button>' : '') + (del ? '<button class="cdel" data-a="cdel" data-v="' + m.id + '">' + (C.sure === m.id ? 'Tap again to delete' : 'Delete') + '</button>' : '') + '<span>' + (m.edited_at ? 'edited · ' : '') + hm(m.created_at) + '</span></div></div></div>';
    });
    return h || '<div class="cday"><span>No messages yet. Say hello! 👋</span></div>';
  }
  function draw(stick) {
    const el = $c('#cmsgs'); if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    el.innerHTML = bubbles(); if (stick || near) el.scrollTop = el.scrollHeight;
  }
  async function poll(force) {
    if (!C.room || !C.joined || C.polling) return; C.polling = true;
    try {
      C.n++;
      if (C.n % 12 === 0) {   // now and then reload the latest messages so deleted ones disappear
        const r = await sb.rpc('chat_fetch', {p_room: C.room, p_after: 0});
        if (!r.error && r.data) { const sg = m => m.id + ':' + (m.edited_at || ''), a = C.msgs.map(sg).join(), b = r.data.map(sg).join(); if (a !== b) { C.msgs = r.data; C.last = C.msgs.length ? C.msgs[C.msgs.length - 1].id : 0; draw(false); } }
        return;
      }
      const r = await sb.rpc('chat_fetch', {p_room: C.room, p_after: C.last});
      if (!r.error && r.data && r.data.length) { C.msgs = C.msgs.concat(r.data).slice(-300); C.last = C.msgs[C.msgs.length - 1].id; draw(!!force); }
    } finally { C.polling = false; }
  }
  setInterval(() => {
    if (!me || document.hidden) return;
    C.tick = (C.tick || 0) + 1;
    if (view === 'chat' && C.room) poll();
    if (C.tick % 12 === 0) status();
  }, 5000);

  /* ---------- chat views ---------- */
  const warnH = () => '<div class="cwarn" id="cwarn"' + (C.warn ? '' : ' hidden') + '>' + esc(C.warn) + '</div>';
  function roomH() {
    const k = C.room, r = RM[k], info = roomInfo(k) || {};
    if (!C.joined) {
      return '<div class="card"><button class="btn sec" data-a="cback">← Back</button><h2 style="margin-top:10px">' + r.icon + ' Join ' + r.name + '?</h2>' +
        '<div class="mu">Joining is your choice. You can leave at any time. Please read and agree:</div>' +
        '<ul class="mu" style="margin:8px 0 8px 18px;padding:0"><li>Be kind and respectful. Bad words and insults are blocked automatically, and repeated attempts lead to a mute.</li>' +
        '<li>Everyone in the group sees your first name and the first letter of your surname. Another member who taps your name sees your full name, your passport photo (if you uploaded one), your province and your parish. No other details are shown.</li>' +
        '<li>Church admins and tutors are in the group and can remove messages.</li><li>Chatting happens only here. There are no private chats.</li></ul>' +
        '<label class="chk"><input type="checkbox" data-k="c_agree"' + (F.c_agree ? ' checked' : '') + '><span>I understand and I want to join' + (me.age_group === '4-5' ? ' (my parent or guardian agrees)' : '') + '. *</span></label>' +
        '<div style="margin-top:10px"><button class="btn" data-a="cjoin">Join ' + r.name + '</button></div>' + msgNote() + '</div>';
    }
    return '<div class="chat t-' + k + '"><div class="chead"><button class="cback" data-a="cback" aria-label="Back">←</button><div class="cav">' + r.icon + '</div>' +
      '<div style="flex:1;min-width:0"><div class="ctitle">' + r.name + '</div><div class="csub">' + (info.members || 0) + ' member' + (info.members === 1 ? '' : 's') + ' · tap a name to see who it is</div></div>' +
      '<button class="cleave" data-a="cleave">' + (F.c_leave ? 'Tap again to leave' : 'Leave') + '</button></div>' +
      '<div class="cmsgs" id="cmsgs">' + bubbles() + '</div>' + warnH() + '<div class="cedit creply" id="creply"' + (C.replyTo ? '' : ' hidden') + '>' + (C.replyTo ? replyBanner() : '') + '</div><div class="cedit" id="cedit"' + (C.editing ? '' : ' hidden') + '>✏️ Editing your message <button data-a="ceditx">Cancel</button></div>' +
      '<div class="ccomp"><input id="cin" data-k="c_text" maxlength="500" autocomplete="off" placeholder="Type a message" value="' + esc(F.c_text || '') + '"><button class="csend" data-a="csend" aria-label="Send">' + (C.editing ? '✔' : '➤') + '</button></div></div>' + msgNote();
  }
  const views = {};
  views.chat = () => {
    if (C.room) {
      setTimeout(() => { const e = $c('#cmsgs'); if (e) e.scrollTop = e.scrollHeight; const i = $c('#cin'); if (C.focus && i) { i.focus(); } }, 0);
      return roomH();
    }
    const rooms = (C.st && C.st.rooms) || [];
    let h = '<div class="card"><h2>Community chat</h2><div class="mu">Chat with other members of the church community. Joining is voluntary. Chatting happens only in the group chat, never privately.</div></div>';
    if (!rooms.length) h += '<div class="card mu">No chat group is available for your account.</div>';
    rooms.forEach(x => {
      const r = RM[x.room];
      h += '<div class="card cgroup t-' + x.room + '"><div class="row sp"><div class="row" style="flex-wrap:nowrap"><div class="cav big">' + r.icon + '</div><div><h3>' + r.name + '</h3><div class="mu">' + r.sub + ' · ' + x.members + ' member' + (x.members === 1 ? '' : 's') + (x.joined ? ' · you are in' : '') + '</div></div></div>' +
        '<button class="btn" data-a="copen" data-v="' + x.room + '">' + (x.joined ? 'Open' : 'Join') + '</button></div></div>';
    });
    return h + msgNote();
  };
  const load = {};
  load.chat = async () => { C.msg = null; C.room = null; C.warn = ''; F.c_leave = false; await status(); };

  const acts = {};
  acts.copen = async d => {
    C.room = d.v; C.msg = null; C.warn = ''; C.focus = false; C.n = 0; C.editing = 0; C.replyTo = null; F.c_text = ''; F.c_agree = false; F.c_leave = false;
    const r = roomInfo(d.v); C.joined = !!(r && r.joined);
    if (C.joined) { try { await loadMsgs(); } catch (e) { C.msgs = []; } }
    R();
  };
  acts.cback = async () => { C.room = null; C.editing = 0; C.replyTo = null; C.msg = null; await status(); R(); };
  acts.cjoin = async () => {
    if (!F.c_agree) { bad('Please tick the box to join.'); return R(); }
    const r = await sb.rpc('chat_join', {p_room: C.room}); if (r.error) { bad(ce(r.error)); return R(); }
    await status(); C.joined = true; C.msg = null; await loadMsgs(); R();
  };
  acts.cleave = async () => {
    if (!F.c_leave) { F.c_leave = true; return R(); }
    F.c_leave = false; const r = await sb.rpc('chat_leave', {p_room: C.room}); if (r.error) { bad(ce(r.error)); return R(); }
    C.room = null; C.joined = false; C.msgs = []; await status(); ok('You have left the group. You can join again any time.'); R();
  };
  const replyBanner = () => '<span>↩ Replying to <b>' + esc(C.replyTo.name) + '</b>: ' + esc(snip(C.replyTo.body)) + '</span><button data-a="creplyx" aria-label="Cancel reply">✕</button>';
  function setReply(id) {
    const m = C.msgs.find(x => x.id === +id); if (!m) return;
    if (C.editing) acts.ceditx();
    C.replyTo = {id: m.id, name: m.name, body: m.body}; C.focus = true;
    const b = $c('#creply'); if (b) { b.innerHTML = replyBanner(); b.hidden = false; }
    const i = $c('#cin'); if (i) i.focus(); warn('');
  }
  function clearReply() { C.replyTo = null; const b = $c('#creply'); if (b) { b.hidden = true; b.innerHTML = ''; } }
  acts.creply = d => setReply(d.v);
  acts.creplyx = () => clearReply();
  acts.cgoto = d => {
    const el = $c('#cmsgs [data-mid="' + d.v + '"]'); if (!el) { warn('That message is further up in the chat.'); return; }
    el.scrollIntoView({block: 'center', behavior: 'smooth'}); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400);
  };
  /* swipe a message to the right to reply (phones); the Reply link does the same on a computer */
  (function () {
    let st = null;
    document.addEventListener('touchstart', e => {
      const row = e.target.closest && e.target.closest('#cmsgs .cm'); if (!row || e.touches.length !== 1) { st = null; return; }
      st = {row: row, x: e.touches[0].clientX, y: e.touches[0].clientY, on: false, id: row.getAttribute('data-mid')};
    }, {passive: true});
    document.addEventListener('touchmove', e => {
      if (!st) return; const t = e.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
      if (!st.on) { if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { st = null; return; } if (dx > 12 && dx > Math.abs(dy)) st.on = true; else return; }
      const mv = Math.max(0, Math.min(dx, 80)), b = st.row.querySelector('.cb'); st.row.classList.toggle('arm', mv > 55);
      if (b) { b.style.transition = 'none'; b.style.transform = 'translateX(' + mv + 'px)'; }
    }, {passive: true});
    const end = () => {
      if (!st) return; const row = st.row, b = row.querySelector('.cb'), go = row.classList.contains('arm'), id = st.id; st = null;
      row.classList.remove('arm'); if (b) { b.style.transition = 'transform .18s'; b.style.transform = ''; }
      if (go) setReply(id);
    };
    document.addEventListener('touchend', end, {passive: true}); document.addEventListener('touchcancel', end, {passive: true});
  })();
  function warn(s) { C.warn = s; const w = $c('#cwarn'); if (w) { w.textContent = s; w.hidden = !s; } }
  function after(r) {
    const s = r.data && r.data.s;
    if (s === 'blocked') warn(r.data.muted ? 'Your message was not sent because it has words that are not allowed. You have been muted for 24 hours.'
      : 'Your message was not saved because it has words that are not allowed. Please keep the chat kind and respectful. (' + r.data.left + ' warning' + (r.data.left === 1 ? '' : 's') + ' left before a 24-hour mute.)');
    else if (s === 'muted') warn('You are muted and cannot send messages until ' + dtm(r.data.until) + '.');
    else if (s === 'slow') warn('You are sending too fast. Please wait a moment.');
  }
  function endEdit() { C.editing = 0; const b = $c('#cedit'); if (b) b.hidden = true; const sb2 = $c('.csend'); if (sb2) sb2.textContent = '➤'; }
  acts.cedit = d => {
    const m = C.msgs.find(x => x.id === +d.v); if (!m) return;
    clearReply(); C.editing = m.id; F.c_text = m.body; C.focus = true; const i = $c('#cin'); if (i) { i.value = m.body; i.focus(); }
    const b = $c('#cedit'); if (b) b.hidden = false; const sb2 = $c('.csend'); if (sb2) sb2.textContent = '✔'; warn('');
  };
  acts.ceditx = () => { F.c_text = ''; const i = $c('#cin'); if (i) i.value = ''; endEdit(); warn(''); };
  acts.csend = async () => {
    const t = (F.c_text || '').trim(); if (!t || C.sending || !C.room) return; C.sending = true; C.focus = true;
    try {
      if (C.editing) {
        const id = C.editing, r = await sb.rpc('chat_edit_msg', {p_id: id, p_body: t});
        if (r.error) { warn('Could not save your change. Please try again.'); return; }
        if (r.data && r.data.s === 'ok') {
          const m = C.msgs.find(x => x.id === id); if (m && m.body !== t) { m.body = t; m.edited_at = r.data.edited_at || new Date().toISOString(); }
          F.c_text = ''; const i = $c('#cin'); if (i) i.value = ''; endEdit(); warn(''); draw(false);
        } else after(r);
        return;
      }
      const r = await sb.rpc('chat_send', {p_room: C.room, p_body: t, p_reply: C.replyTo ? C.replyTo.id : null});
      if (r.error) { warn('Could not send. Please try again.'); return; }
      if (r.data && r.data.s === 'ok') { F.c_text = ''; clearReply(); const i = $c('#cin'); if (i) { i.value = ''; i.focus(); } warn(''); await poll(true); }
      else after(r);
    } finally { C.sending = false; }
  };
  acts.cdel = async d => {
    const id = +d.v; if (C.sure !== id) { C.sure = id; return draw(false); }
    C.sure = null; const r = await sb.rpc('chat_delete_msg', {p_id: id});
    if (r.error) return warn('Could not delete. Please try again.');
    C.msgs = C.msgs.filter(m => m.id !== id); if (C.editing === id) acts.ceditx(); draw(false);
  };
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'cin') { e.preventDefault(); acts.csend(); } });
  document.addEventListener('focusin', e => { if (e.target && e.target.id === 'cin') C.focus = true; });

  /* ---------- member card: full name, photo, province, parish only ---------- */
  function closeCard() { const m = $c('#cmodal'); if (m) { const cv = m.querySelector('canvas'); if (cv) { cv.width = 0; cv.height = 0; } m.remove(); } }
  ['contextmenu', 'dragstart', 'copy', 'cut'].forEach(ev => document.addEventListener(ev, e => { if (e.target && e.target.closest && e.target.closest('#cmodal')) e.preventDefault(); }));
  const cover = on => { const m = $c('#cmodal'); if (m) m.classList.toggle('cover', on); };
  document.addEventListener('visibilitychange', () => cover(document.hidden));
  window.addEventListener('blur', () => cover(true)); window.addEventListener('focus', () => cover(false));
  document.addEventListener('keyup', e => { if (e.key === 'PrintScreen' && $c('#cmodal')) { cover(true); try { navigator.clipboard.writeText(' '); } catch (x) {} setTimeout(() => cover(false), 1500); } });
  document.addEventListener('keydown', e => { if ((e.key === 'PrintScreen' || (e.metaKey && e.shiftKey && /^[345s]$/i.test(e.key))) && $c('#cmodal')) cover(true); });
  function paint(cv, src, nm) {
    const x = cv.getContext('2d'), W = cv.width, H = cv.height;
    const mark = () => {
      x.save(); x.rotate(-0.5); x.font = 'bold 15px system-ui,sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(255,255,255,.55)'; x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 2;
      const t = 'HTCQA · ' + nm;
      for (let yy = -H; yy < H * 1.4; yy += 64) for (let xx = -W * 0.3; xx < W * 1.4; xx += 190) { x.strokeText(t, xx + (yy / 64 % 2 ? 90 : 0), yy); x.fillText(t, xx + (yy / 64 % 2 ? 90 : 0), yy); }
      x.restore();
    };
    if (!src) { x.fillStyle = '#e6ebe8'; x.fillRect(0, 0, W, H); x.fillStyle = '#5d6773'; x.font = '18px system-ui,sans-serif'; x.textAlign = 'center'; x.fillText('No photo', W / 2, H / 2); return; }
    const im = new Image(); im.onload = () => { x.drawImage(im, 0, 0, W, H); mark(); }; im.src = src;
  }
  acts.cprof = async d => {
    closeCard();
    const m = document.createElement('div'); m.id = 'cmodal'; m.className = 'cmodal';
    m.innerHTML = '<div class="cmcard"><button class="cmx" data-a="cmclose" aria-label="Close">×</button><div class="cmload">Loading…</div></div>'; document.body.appendChild(m);
    const [a, b] = await Promise.all([sb.rpc('chat_member_card', {p_user: d.v}), sb.rpc('chat_member_photo', {p_user: d.v})]);
    if (!$c('#cmodal')) return;
    const p = a.data && a.data[0];
    if (!p) { m.querySelector('.cmload').textContent = 'This member is not available.'; return; }
    m.querySelector('.cmcard').innerHTML = '<button class="cmx" data-a="cmclose" aria-label="Close">×</button><div class="cmph"><canvas width="300" height="400"></canvas></div>' +
      '<h3 class="cmname">' + esc(p.full_name) + '</h3><div class="cmrow"><b>Province:</b> ' + esc(p.province || '—') + '</div><div class="cmrow"><b>Parish:</b> ' + esc(p.parish || 'Not given') + '</div>' +
      '<div class="mu cmnote">Please respect this member’s privacy. Do not share their photo.</div>';
    paint(m.querySelector('canvas'), b.data || '', me.first_name + ' ' + String(me.last_name || '').charAt(0).toUpperCase());
  };
  acts.cmclose = () => closeCard();
  document.addEventListener('click', e => { if (e.target && e.target.id === 'cmodal') closeCard(); });

  /* ---------- inbox: notices from the admins + your private trails with the admin team ---------- */
  const trailH = t => '<div class="trail">' + t.posts.map(p => '<div class="tb ' + (p.mine ? 'tm' : 'tt') + '"><div class="tw">' + esc(p.who) + ' · ' + esc(dtm(p.at)) + '</div><div style="white-space:pre-wrap">' + esc(p.body) + '</div></div>').join('') + '</div>';
  views.inbox = () => {
    let h = '<div class="card"><h2>Inbox</h2><div class="mu">Messages from the church admins appear here. If you wrote to the admin through <b>Contact admin</b>, the answer and your private trail are shown below, and you can reply. Chatting with friends happens only in the group chat.</div>' + msgNote() + '</div>';
    if (C.threads.length) h += '<h3 style="margin:14px 2px 6px">Your messages to the admin</h3>' + C.threads.map(t => '<div class="card' + (t.is_new ? ' newn' : '') + '"><div class="row sp"><h3>' + esc(t.subject) + '</h3>' + (t.is_new ? '<span class="pill">New reply</span>' : '') + '</div>' + trailH(t) +
      '<textarea data-k="ir_' + esc(t.id) + '" rows="2" maxlength="2000" placeholder="Write a reply…">' + esc(F['ir_' + t.id] || '') + '</textarea><div style="margin-top:6px"><button class="btn" data-a="ireply" data-v="' + esc(t.id) + '">Send reply</button></div></div>').join('');
    h += '<h3 style="margin:14px 2px 6px">Notices from the admins</h3>';
    h += C.notices.length ? C.notices.map(n => '<div class="card' + (n.is_new ? ' newn' : '') + '"><div class="row sp"><h3>' + esc(n.title || 'Message from the admin') + '</h3>' + (n.is_new ? '<span class="pill">New</span>' : '') + '</div>' +
      '<div style="white-space:pre-wrap;margin:6px 0">' + esc(n.body) + '</div><div class="mu">' + esc(dtm(n.created_at)) + '</div></div>').join('') : '<div class="card mu">No notices yet.</div>';
    return h;
  };
  load.inbox = async () => {
    C.msg = null; const [a, b] = await Promise.all([sb.rpc('notice_list'), sb.rpc('msg_my_threads')]);
    C.notices = a.data || []; C.threads = Array.isArray(b.data) ? b.data : [];
    if (C.notices.some(n => n.is_new) || C.threads.some(t => t.is_new)) { await sb.rpc('notice_mark_seen'); C.unread = 0; }
  };
  acts.ireply = async d => {
    const t = (F['ir_' + d.v] || '').trim(); if (!t) { bad('Write a reply first.'); return R(); }
    const r = await sb.rpc('msg_reply', {p_message: d.v, p_body: t});
    if (r.error) bad(/Too many/.test(r.error.message || '') ? 'Too many messages. Please try again later.' : ce(r.error)); else { ok('Reply sent.'); delete F['ir_' + d.v]; const x = await sb.rpc('msg_my_threads'); C.threads = Array.isArray(x.data) ? x.data : C.threads; }
    R();
  };

  /* ---------- admin: send a notice to inboxes ---------- */
  views.notice = () => {
    let h = '<div class="card"><h2>Send a message to users’ inboxes</h2><div class="mu">The message goes to the Inbox of everyone you choose. They can read it but cannot reply.</div>' +
      '<label>Send to *</label><select data-k="nt_aud"><option value="">Select…</option>' + Object.keys(AUD).map(k => '<option value="' + k + '"' + (F.nt_aud === k ? ' selected' : '') + '>' + esc(AUD[k]) + '</option>').join('') + '</select>' +
      '<label>Heading (optional)</label><input data-k="nt_title" maxlength="80" value="' + esc(F.nt_title || '') + '">' +
      '<label>Message *</label><textarea data-k="nt_body" rows="5" maxlength="1000">' + esc(F.nt_body || '') + '</textarea>';
    if (C.cf) h += '<div class="card" style="margin-top:12px;border-color:var(--ac)"><b>Send to ' + esc(AUD[F.nt_aud]) + '?</b><div class="mu">About ' + C.cf.n + ' people will receive it. This cannot be undone.</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn" data-a="ntsend">Yes, send now</button><button class="btn sec" data-a="ntno">Cancel</button></div></div>';
    else h += '<div style="margin-top:10px"><button class="btn" data-a="ntask">Review and send</button></div>';
    h += msgNote() + '</div>';
    h += '<div class="card"><h3>Recently sent</h3>' + (C.sent.length ? C.sent.map(n => '<div class="item"><div><b>' + esc(n.title || '(no heading)') + '</b> <span class="pill">' + esc(AUDS[n.audience]) + '</span></div><div class="mu" style="white-space:pre-wrap">' + esc(n.body) + '</div><div class="mu">' + esc(dtm(n.created_at)) + '</div></div>').join('') : '<div class="mu">Nothing sent yet.</div>') + '</div>';
    return h;
  };
  load.notice = async () => { C.cf = null; C.msg = null; const r = await sb.rpc('notice_sent_list'); C.sent = r.data || []; };
  acts.ntask = async () => {
    if (!F.nt_aud || !(F.nt_body || '').trim()) { bad('Choose who to send to and write a message.'); return R(); }
    const r = await sb.rpc('notice_count', {p_aud: F.nt_aud}); C.cf = {n: r.data || 0}; C.msg = null; R();
  };
  acts.ntno = () => { C.cf = null; R(); };
  acts.ntsend = async () => {
    const r = await sb.rpc('notice_send', {p_aud: F.nt_aud, p_title: F.nt_title || '', p_body: F.nt_body || ''});
    C.cf = null; if (r.error) { bad(ce(r.error)); return R(); }
    ok('Sent to ' + AUDS[F.nt_aud] + ' (' + r.data + ' people).'); F.nt_body = ''; F.nt_title = ''; F.nt_aud = '';
    const s = await sb.rpc('notice_sent_list'); C.sent = s.data || []; R();
  };

  /* ---------- admin: chat moderation ---------- */
  views.moderation = () => {
    let h = '<div class="card"><h2>Chat moderation</h2><div class="mu">Messages with bad words or insults are blocked before anyone sees them. Five blocked attempts within 24 hours mute the person for 24 hours. Admins can delete any message with the Delete link in the chat.</div>' + msgNote() + '</div>';
    h += '<div class="card"><h3>Add a word to the blocked list</h3><div class="row"><input data-k="mw" maxlength="30" placeholder="word" style="flex:1;min-width:140px" value="' + esc(F.mw || '') + '"><button class="btn" data-a="mwadd">Add and remove matching messages</button></div>' +
      '<div style="margin-top:8px"><button class="btn sec" data-a="mwscan">Scan all existing messages now</button></div></div>';
    h += '<div class="card"><h3>Muted now</h3>' + (C.muted.length ? C.muted.map(m => '<div class="item row sp"><div>' + esc(m.name) + '<div class="mu">until ' + esc(dtm(m.until)) + '</div></div><button class="btn sec" data-a="cunmute" data-v="' + esc(m.user_id) + '">Unmute</button></div>').join('') : '<div class="mu">Nobody is muted.</div>') + '</div>';
    h += '<div class="card"><h3>Blocked attempts (last 14 days)</h3>' + (C.flags.length ? C.flags.map(f => '<div class="item row sp"><div><b>' + esc(f.name) + '</b> · ' + esc((RM[f.room] || {}).name || f.room) + '<div class="mu">“' + esc(f.body) + '” · ' + esc(dtm(f.created_at)) + '</div></div>' +
      (f.muted ? '<span class="pill">Muted</span>' : '<button class="btn sec" data-a="cmute" data-v="' + esc(f.user_id) + '">Mute 24h</button>') + '</div>').join('') : '<div class="mu">None.</div>') + '</div>';
    return h;
  };
  async function modLoad() { const [a, b] = await Promise.all([sb.rpc('chat_flags_list'), sb.rpc('chat_muted_list')]); C.flags = a.data || []; C.muted = b.data || []; }
  load.moderation = async () => { C.msg = null; await modLoad(); };
  acts.cmute = async d => { const r = await sb.rpc('chat_mute', {p_user: d.v, p_hours: 24}); if (r.error) bad(ce(r.error)); else ok('Muted for 24 hours.'); await modLoad(); R(); };
  acts.cunmute = async d => { const r = await sb.rpc('chat_mute', {p_user: d.v, p_hours: 0}); if (r.error) bad(ce(r.error)); else ok('Unmuted.'); await modLoad(); R(); };
  acts.mwadd = async () => {
    const r = await sb.rpc('chat_add_word', {p_word: F.mw || ''}); if (r.error) bad(ce(r.error)); else { ok('Word added. ' + r.data + ' existing message' + (r.data === 1 ? '' : 's') + ' removed.'); F.mw = ''; }
    R();
  };
  acts.mwscan = async () => { const r = await sb.rpc('chat_sweep'); if (r.error) bad(ce(r.error)); else ok(r.data + ' message' + (r.data === 1 ? '' : 's') + ' removed.'); R(); };

  window.CHAT = {
    views: views, acts: acts, load: load,
    unread: () => C.unread,
    start: () => { C.unread = 0; status(); },
    reset: () => { closeCard(); Object.assign(C, {replyTo: null, st: null, room: null, msgs: [], last: 0, joined: false, unread: 0, notices: [], cf: null, msg: null, warn: ''}); }
  };
})();
