/*!
 * RachelBot — talking AI web assistant for The WebSwan family of sites.
 * Built by The WebSwan (Tania Domingue). Runs fully in the visitor's browser:
 * no AI service, no API key, nothing typed is sent anywhere.
 * VOICE INPUT (Tania, Nov 23 -- both sides talking, free/native, not a vendor integration):
 * the mic listens the whole time the chat is open (no tap needed) using the browser's own
 * built-in speech recognition -- the same browser-level service already behind the
 * text-to-speech voice below. The moment the visitor starts talking, even while Rachel is
 * mid-sentence, her voice cuts off right away so they can talk over her, same as a real
 * conversation. The mic button itself just mutes/unmutes that always-on listening; tapping
 * it isn't required to talk. Chrome/Edge/Safari support this; Firefox and some mobile
 * browsers don't -- the mic button simply doesn't appear there (same graceful-degrade pattern
 * already used for text-to-speech), and the browser's own permission prompt still applies.
 * This is not ElevenLabs or Cartesia: a real vendor voice (nicer TTS, more accurate STT) would
 * need a server-side proxy and a per-minute cost, which breaks the "nothing sent anywhere, no
 * API key" promise this widget is built on. Honest limitation: without the visitor wearing
 * headphones, the mic can pick up some of Rachel's own voice through their speakers for a
 * beat before it cuts off -- normal for any browser-based (non-telephony) voice widget.
 *
 * Install: set window.RACHEL_CONFIG = {...} then load this file.
 *   brand, subtitle, image, color, greeting, quick:[...], kb:[{k:[keywords], a:'html answer'}],
 *   fallback, hide:'css selectors of old bots to hide'
 */
(function () {
  'use strict';
  if (window.__rachelBot) return; window.__rachelBot = true;
  var C = window.RACHEL_CONFIG || {};
  var BASE = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '');
  var IMG = C.image || BASE + 'rachel-thewebswan.jpg';
  var BRAND = C.brand || 'The WebSwan';
  var NAME = C.name || 'Rachel';
  var COLOR = C.color || '#1b70c2';
  var DARK = C.dark || '#062743';
  var synth = window.speechSynthesis, canSpeak = !!(synth && window.SpeechSynthesisUtterance);
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition, canListen = !!SR;
  var root = document.documentElement;
  /* ---------- languages (Tania, Dec 18 2026: language drop-down) ----------
     English stays the source of truth. rachel-i18n.js (loaded only when needed) carries the Spanish, French,
     Portuguese and Haitian Creole text. Kreyol has no browser voice, so it is text only (no read-aloud, no mic). */
  var LANG = 'en', I18N = null, i18nLoading = false;
  try { var savedLang = localStorage.getItem('rbt_lang'); if (/^(es|fr|pt|ht)$/.test(savedLang || '')) LANG = savedLang; } catch (e) {}
  var SITEKEY = C.i18nSite || ({ 'The WebSwan': 'webswan', 'WebSwan Media Network': 'wsmn', 'WebSwan Digital Solutions': 'ds' })[BRAND] || '';
  var EN = {
    bar: 'Rachel reads her answers out loud', voiceOn: '🔊 Voice on', voiceOff: '🔈 Voice off', listen: '🔊 Listen', stop: '⏹ Stop',
    ph: 'Type your question here…', phListening: 'Listening… just start talking', send: 'Send', label: 'Type your question', lang: 'Language',
    foot: C.foot || 'General information only, not legal or medical advice. Please don’t share sensitive personal details here.',
    offer: 'Would you like to schedule an appointment with Tania?', yes: 'Yes, please', no: 'No, thanks', okNo: 'Ok, no problem! 😊 Do you have any other questions?',
    bookIntro: 'Wonderful! Please fill out the form with your <b>name</b>, <b>business name</b>, <b>phone number</b>, a <b>subject</b> and a short <b>comment</b>, and Tania will reach out to set your appointment.',
    bookQ: 'That’s a great question for Tania! I don’t have that answer, but if you fill out the form below with your <b>name</b>, <b>business name</b>, <b>phone number</b>, a <b>subject</b> and your <b>question</b>, Tania will reach out to you.',
    nameL: 'Your name', bizL: 'Business name', phoneL: 'Phone number', subjL: 'Subject', commL: 'Comment', note: 'Please don’t include medical, patient or case details.',
    submit: 'Send to Tania', sending: 'Sending…', errFill: 'Please fill in: ', f_name: 'name', f_business: 'business', f_phone: 'phone', f_subject: 'subject',
    errPhone: 'Please enter a full phone number with area code.',
    thanks: 'Thank you, <b>{n}</b>! 🎉 Tania received your request and will reach out at <b>{p}</b> to set your appointment.',
    errSend: 'Sorry, that didn’t go through. Please try again, or call {ph}.', eng: 'This answer is in English for now:'
  };
  function t(k) { var u = (LANG !== 'en' && I18N && I18N.ui && I18N.ui[LANG]) || null; return (u && u[k]) || EN[k]; }
  function fold(x) { return String(x || '').toLowerCase().replace(/[’]/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function canSpeakNow() { return canSpeak && LANG !== 'ht'; }
  function canListenNow() { return canListen && LANG !== 'ht'; }
  function speechCode() { return LANG === 'en' ? 'en-US' : ((I18N && I18N.speech && I18N.speech[LANG]) || ''); }
  function siteLang() { return (LANG !== 'en' && I18N && I18N.sites && I18N.sites[SITEKEY] && I18N.sites[SITEKEY][LANG]) || null; }
  function loadI18n(cb) {
    if (I18N) { cb(); return; }
    var waiting = (loadI18n.q = loadI18n.q || []); waiting.push(cb);
    if (i18nLoading) return; i18nLoading = true;
    window.__rachelI18nReady = function () { I18N = window.RACHEL_I18N || null; var q = loadI18n.q; loadI18n.q = []; q.forEach(function (f) { try { f(); } catch (e) {} }); };
    var sc = document.createElement('script'); sc.src = BASE + 'rachel-i18n.js'; sc.async = true;
    sc.onerror = function () { i18nLoading = false; LANG = 'en'; var q = loadI18n.q; loadI18n.q = []; q.forEach(function (f) { try { f(); } catch (e) {} }); };
    document.head.appendChild(sc);
  }
  /* ---------- Dispatch notification (Tania, Dec 12 2026) ----------
     "nothing typed is sent anywhere" (see file header) stays true for plain chat: the "chat" ping below carries
     only the site name and page URL, never a word the visitor typed. The booking form is different -- a visitor
     who fills it out is already knowingly sending Tania their name/business/phone (it already emails her via
     Formspree below); this just gives that same submission a WorkPilot/Dispatch trace too, so she isn't relying
     on email alone to notice it. Both calls are fire-and-forget and never affect the visitor's experience. */
  var RVID; try { RVID = localStorage.getItem('rbt_vid'); if (!RVID) { RVID = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); localStorage.setItem('rbt_vid', RVID); } } catch (e) { RVID = 'v' + Date.now().toString(36); }
  function pingDispatch(extra) {
    try {
      var body = Object.assign({ sid: RVID, brand: BRAND, page: location.href }, extra || {});
      fetch('https://webswan-billing.netlify.app/.netlify/functions/rachel-chat-ping', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) }).catch(function () {});
    } catch (e) {}
  }

  /* ---------- styles ---------- */
  var css = [
    '.rbt-pic{position:relative;overflow:hidden;display:block;flex:none;background:#2f9fd0}',
    '.rbt-pic .rbt-stage{position:absolute;width:166.667%;height:166.667%;left:-42.593%;top:-11.111%}',
    '.rbt-pic.full .rbt-stage{width:100%;height:100%;left:0;top:0}',
    '.rbt-stage img{position:absolute;display:block;max-width:none!important;margin:0!important;border:0!important;box-shadow:none!important;padding:0!important}',
    '.rbt-stage .rb{left:0;top:0;width:100%;height:100%}',
    '.rbt-stage .rg{left:45.41%;top:39.795%;width:12.451%;height:2.295%}',
    '.rbt-stage .rj{left:42.48%;top:38.574%;width:17.578%;height:13.184%;will-change:transform}',
    'html.rbt-talking .rbt-stage .rj{animation:rbtTalk .95s ease-in-out infinite}',
    '@keyframes rbtTalk{0%,100%{transform:translateY(0)}12%{transform:translateY(5.5%)}26%{transform:translateY(1.5%)}40%{transform:translateY(8%)}55%{transform:translateY(2.5%)}70%{transform:translateY(6.5%)}85%{transform:translateY(1%)}}',
    '@media (prefers-reduced-motion:reduce){html.rbt-talking .rbt-stage .rj{animation-duration:1.6s}}',
    '#rbt-launch{position:fixed;left:20px;bottom:20px;z-index:2147483000;display:flex;align-items:center;gap:10px;border:0;cursor:pointer;background:' + COLOR + ';color:#fff;border-radius:999px;padding:6px 18px 6px 6px;font:800 14px/1.2 Inter,Arial,Helvetica,sans-serif;box-shadow:0 12px 30px rgba(8,42,72,.35)}',
    '#rbt-launch .rbt-pic{width:46px;height:46px;border-radius:50%;border:2px solid #fff}',
    '#rbt-launch:hover{filter:brightness(1.08)}',
    '#rbt-launch:focus-visible,#rbt-panel button:focus-visible,#rbt-panel a:focus-visible,#rbt-panel input:focus-visible{outline:3px solid #ffbf47;outline-offset:2px}',
    '#rbt-panel{position:fixed;left:20px;bottom:84px;z-index:2147483001;width:390px;max-width:calc(100vw - 32px);height:min(640px,calc(100vh - 110px));height:min(640px,calc(100dvh - 110px));background:#fff;border-radius:22px;box-shadow:0 30px 70px rgba(8,42,72,.35);display:flex;flex-direction:column;overflow:hidden;border:1px solid #d7e6ee;font:15px/1.5 Inter,Arial,Helvetica,sans-serif;color:#18364a;text-align:left}',
    '#rbt-panel[hidden],#rbt-launch[hidden]{display:none}',
    '#rbt-panel *{box-sizing:border-box}',
    '.rbt-top{display:flex;align-items:center;gap:12px;padding:12px 14px;background:linear-gradient(120deg,' + DARK + ',' + COLOR + ');color:#fff}',
    '.rbt-top .rbt-pic{width:54px;height:54px;border-radius:50%;border:2px solid #a9ecfc}',
    '.rbt-top b{display:block;font-size:16px;color:#fff}.rbt-top small{display:block;color:#c4e8f3;font-size:12px}',
    '.rbt-top .rbt-x{margin-left:auto;background:rgba(255,255,255,.15);border:0;color:#fff;width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:22px;line-height:1}',
    '.rbt-langrow{display:flex;align-items:center;gap:8px;padding:6px 14px;background:#f6fafc;border-bottom:1px solid #dcebf2;font-size:12px;color:#41606f}.rbt-langrow select{flex:1;min-width:0;border:1.5px solid #b9d6e3;border-radius:10px;padding:5px 8px;font:13px Inter,Arial,sans-serif;color:#18364a;background:#fff}',
    '.rbt-bar{display:flex;justify-content:space-between;align-items:center;padding:7px 14px;background:#eef6fa;border-bottom:1px solid #dcebf2;font-size:12px;color:#41606f}',
    '.rbt-bar button{border:1px solid #b9d6e3;background:#fff;color:' + COLOR + ';border-radius:999px;padding:5px 11px;font:700 12px Inter,Arial,sans-serif;cursor:pointer}',
    '.rbt-log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:9px;background:#f7fbfd}',
    '.rbt-hero{align-self:center;margin:2px 0 4px}',
    '.rbt-hero .rbt-pic{width:170px;height:170px;border-radius:18px;box-shadow:0 10px 24px rgba(8,42,72,.25)}',
    '.rbt-msg{max-width:88%;padding:10px 13px;border-radius:16px;font-size:14px;line-height:1.5;color:#18364a;background:#fff;border:1px solid #e1eef4;align-self:flex-start;border-bottom-left-radius:5px;white-space:normal;word-wrap:break-word}',
    '.rbt-msg.me{align-self:flex-end;background:' + COLOR + ';color:#fff;border-color:' + COLOR + ';border-bottom-left-radius:16px;border-bottom-right-radius:5px}',
    '.rbt-msg a{color:' + COLOR + ';font-weight:700}.rbt-msg ul{margin:6px 0 0;padding-left:18px}.rbt-msg p{margin:0 0 6px}',
    '.rbt-listen{margin-top:6px;border:1px solid #b9d6e3;background:#fff;color:' + COLOR + ';border-radius:999px;padding:3px 10px;font:700 11.5px Inter,Arial,sans-serif;cursor:pointer}',
    '.rbt-chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-top:1px solid #e1eef4;background:#fff;max-height:120px;overflow-y:auto}',
    '.rbt-chips button{border:1px solid #b9d6e3;background:#fff;color:#0b4164;border-radius:999px;padding:6px 11px;font:600 12.5px Inter,Arial,sans-serif;cursor:pointer;text-align:left}',
    '.rbt-chips button:hover{border-color:' + COLOR + '}',
    '.rbt-form{display:grid;grid-template-columns:auto 1fr auto;gap:8px;padding:10px 12px;border-top:1px solid #e1eef4;background:#fff}',
    '.rbt-form input{border:1.5px solid #b9d6e3;border-radius:12px;padding:10px 12px;font:14px Inter,Arial,sans-serif;min-width:0;color:#18364a;background:#fff}',
    '.rbt-form button[type=submit]{border:0;background:' + COLOR + ';color:#fff;border-radius:12px;padding:0 16px;font:800 14px Inter,Arial,sans-serif;cursor:pointer}',
    '.rbt-mic{border:1.5px solid #b9d6e3;background:#fff;color:' + COLOR + ';border-radius:12px;width:42px;flex:none;cursor:pointer;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center}',
    '.rbt-mic.on{background:#e4403b;border-color:#e4403b;color:#fff;animation:rbtMicPulse 1.1s ease-in-out infinite}',
    '@keyframes rbtMicPulse{0%,100%{box-shadow:0 0 0 0 rgba(228,64,59,.45)}50%{box-shadow:0 0 0 7px rgba(228,64,59,0)}}',
    '.rbt-foot{padding:0 12px 10px;font-size:10.5px!important;line-height:1.4!important;color:#5c7180;background:#fff}',
    '.rbt-sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    '@media(max-width:600px){#rbt-launch .rbt-lbl{display:none}#rbt-launch{padding:5px;left:50%;transform:translateX(-50%)}#rbt-panel{left:8px;right:8px;width:auto;bottom:80px}}',
    '@media(max-height:720px){.rbt-hero .rbt-pic{width:120px;height:120px}.rbt-top .rbt-pic{width:42px;height:42px}}',
        '.rbt-yn{display:flex;gap:8px;margin-top:8px}.rbt-yn button{flex:1;border:0;border-radius:999px;padding:9px 10px;font-weight:700;cursor:pointer;background:' + COLOR + ';color:#fff}.rbt-yn button+button{background:#fff;color:' + DARK + ';border:2px solid ' + COLOR + '}',
    '.rbt-book{background:#f4f9ff;border:1px solid #c9dcef;border-radius:14px;padding:12px;margin:6px 0;display:flex;flex-direction:column;gap:4px;font-size:14px;color:#0a1e2f}.rbt-book label{font-weight:700;margin-top:4px;display:flex;justify-content:space-between}.rbt-book input,.rbt-book textarea{width:100%;box-sizing:border-box;border:1px solid #a9c4dd;border-radius:10px;padding:8px;font:inherit;background:#fff;color:#0a1e2f}.rbt-book textarea{resize:vertical}.rbt-book button{margin-top:8px;border:0;border-radius:999px;padding:10px;font-weight:800;cursor:pointer;background:' + COLOR + ';color:#fff}.rbt-book button:disabled{opacity:.6}.rbt-note{margin:4px 0 0;font-size:12px;color:#35506a}.rbt-err{margin:4px 0 0;color:#b00020;font-weight:700;font-size:13px}.rbt-count{font-weight:400;color:#35506a}',
C.launchCss ? '@media(min-width:601px){#rbt-launch{' + C.launchCss + '}}' : '',
    C.hide ? C.hide + '{display:none!important}' : ''
  ].join('\n');
  var st = document.createElement('style'); st.id = 'rbt-style'; st.textContent = css; document.head.appendChild(st);

  function pic(cls) {
    var s = document.createElement('span'); s.className = 'rbt-pic ' + (cls || ''); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<span class="rbt-stage"><img class="rb" src="' + IMG + '" alt=""><img class="rg" src="' + BASE + 'rachel-gap.png" alt=""><img class="rj" src="' + BASE + 'rachel-jaw.png" alt=""></span>';
    return s;
  }

  /* ---------- voice (female US English, browser only) ---------- */
  var voiceOn = true;
  try { if (localStorage.getItem('rbt_voice') === 'off') voiceOn = false; } catch (e) {}
  var FEMALE = /samantha|ava|allison|susan|zoe|google us english|aria|jenny|michelle|emma|ashley|cora|elizabeth|jane|nancy|sara|amber|monica|zira|joanna|salli|kendra|kimberly|ivy|female/i;
  var MALE = /\b(alex|daniel|fred|tom|thomas|oliver|arthur|aaron|gordon|rishi|david|mark|guy|george|james|ryan|eric|andrew|brian|christopher|roger|steffan|male)\b/i;
  function pickVoice() {
    if (!canSpeakNow()) return null;
    if (LANG !== 'en') {
      var pre = (speechCode().split('-')[0] || '').toLowerCase();
      var lv = synth.getVoices().filter(function (v) { return new RegExp('^' + pre + '[-_]', 'i').test(v.lang); });
      return lv.filter(function (v) { return /natural|online/i.test(v.name); })[0] || lv.filter(function (v) { return /google|premium|enhanced/i.test(v.name); })[0] || lv[0] || null;
    }
    var vs = synth.getVoices().filter(function (v) { return /^en[-_]US/i.test(v.lang) && FEMALE.test(v.name) && !MALE.test(v.name); });
    return vs.filter(function (v) { return /natural|online/i.test(v.name); })[0] || vs.filter(function (v) { return /premium|enhanced|siri/i.test(v.name); })[0] || vs.filter(function (v) { return /google/i.test(v.name); })[0] || vs[0] || null;
  }
  if (canSpeak && synth.addEventListener) synth.addEventListener('voiceschanged', function () {});
  function talking(on) { root.classList.toggle('rbt-talking', !!on); }
  if (canSpeak) setInterval(function () { var on = synth.speaking && !synth.paused; if (on !== root.classList.contains('rbt-talking')) talking(on); }, 150);
  var curBtn = null;
  function mark(btn, playing) { if (!btn) return; btn.textContent = playing ? t('stop') : t('listen'); btn.setAttribute('aria-pressed', String(playing)); }
  function plain(el) {
    var c = el.cloneNode(true); c.querySelectorAll('button').forEach(function (b) { b.remove(); });
    c.querySelectorAll('li').forEach(function (li) { li.append('. '); });
    return (c.textContent || '').replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, '').replace(/•/g, ', ').replace(/\bWSBPA\b/g, 'W S B P A').replace(/\bSBPA\b/g, 'W S B P A').replace(/\bADA\b/g, 'A D A').replace(/\bWCAG\b/g, 'W-CAG').replace(/\bUX\/UI\b/g, 'U X, U I').replace(/\bWSMN\b/g, 'W S M N').replace(/\bHIPAA\b/g, 'hippa').replace(/\bSEO\b/g, 'S E O').replace(/\bPWAs?\b/g, 'W S B P A').replace(/\/month\b/g, ' per month').replace(/\/mo\b/g, ' per month').replace(/\/year\b/g, ' per year').replace(/\/yr\b/g, ' per year')
      .replace(/\(?(\d{3})\)?[ -.]?(\d{3})-(\d{4})/g, function (m, a, b, d) { return a.split('').join(' ') + ', ' + b.split('').join(' ') + ', ' + d.split('').join(' '); })
      .replace(/\s+/g, ' ').trim();
  }
  // Tania, Nov 27 (found while digging into "stopped then said I don't know the answer" on a longer reply):
  // Chrome has a long-documented bug where speechSynthesis just silently halts an utterance after roughly
  // 15 seconds of continuous speech (unrelated to the echo issue above) -- many of Rachel's real answers
  // (bullet lists, the "how it works" steps, pricing breakdowns) run longer than that. The standard
  // workaround is to nudge the engine with pause()/resume() every few seconds while it's talking, which
  // resets Chrome's internal timer; it's a no-op on browsers that don't have the bug.
  var keepAliveTimer = null;
  function startKeepAlive() { stopKeepAlive(); keepAliveTimer = setInterval(function () { if (synth.speaking) { synth.pause(); synth.resume(); } else stopKeepAlive(); }, 9000); }
  function stopKeepAlive() { if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; } }
  function speak(el, btn) {
    if (!canSpeakNow()) return;
    try {
      var words = plain(el); if (!words) return;
      lastSpoken = norm(words); lastSpokenWords = wordSet(words);
      // ~380ms/word is a typical spoken rate at utterance rate 1; floor + tail cover short replies and echo/reverb
      lastSpokenUntil = Date.now() + Math.max(5000, words.split(/\s+/).length * 380) + 3000;
      synth.cancel(); if (synth.paused) synth.resume();
      var u = new SpeechSynthesisUtterance(words), v = pickVoice();
      if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = speechCode() || 'en-US'; }
      u.rate = 1; u.pitch = 1;
      u.onstart = function () { if (curBtn && curBtn !== btn) mark(curBtn, false); curBtn = btn; mark(btn, true); talking(true); startKeepAlive(); };
      u.onend = u.onerror = function () { mark(btn, false); if (curBtn === btn) curBtn = null; stopKeepAlive(); };
      synth.speak(u);
    } catch (e) { mark(btn, false); }
  }
  function stopVoice() { if (canSpeak) synth.cancel(); if (curBtn) mark(curBtn, false); curBtn = null; talking(false); stopKeepAlive(); }

  /* ---------- voice INPUT: visitor can talk any time, even over her -- always-on while the chat is open ---------- */
  // Tania, Nov 27 (first pass): tried a straight substring match against her last reply within a flat 6-second
  // window. Tania, Nov 27 (still happening): that wasn't enough -- two problems. (1) Audio bouncing off her
  // speakers back into the mic is NEVER a clean copy of the text; it's noisy, partial, sometimes garbled by
  // recognition, so a strict "is this text contained in what she said" check almost never matched, and the
  // echo slipped through as if it were a real question -- same loop as before. (2) The 6-second window was way
  // too short for anything but a one-line reply; most KB answers take much longer than that to speak out loud,
  // so for a longer answer the filter had already expired before she even finished talking, meaning the second
  // half of every long reply was wide open to being "heard" and answered all over again.
  // Fix: isEcho() does fuzzy word-overlap (not exact substring) against the words of her last reply, and the
  // window (lastSpokenUntil) is sized to roughly how long THAT reply actually takes to say out loud, plus a
  // few seconds of tail for echo/reverberation, instead of one fixed number for every reply. It's also now
  // checked on every mic result, not just the final one, so her own voice coming back doesn't even cut her own
  // sentence off mid-way (false "barge-in") -- only genuine different speech from the visitor does that.
  var lastSpoken = '', lastSpokenWords = null, lastSpokenUntil = 0;
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim(); }
  function wordSet(s) { var o = {}; norm(s).split(' ').forEach(function (w) { if (w.length >= 3) o[w] = true; }); return o; }
  function isEcho(text) {
    if (!lastSpokenWords || Date.now() > lastSpokenUntil) return false;
    var words = norm(text).split(' ').filter(function (w) { return w.length >= 3; });
    if (!words.length) return false;
    var hit = 0; words.forEach(function (w) { if (lastSpokenWords[w]) hit++; });
    return (hit / words.length) >= 0.6;
  }
  var recog = null, listening = false, manualMicStop = false;
  var micOn = canListen;
  try { if (localStorage.getItem('rbt_mic') === 'off') micOn = false; } catch (e) {}
  function setListening(on) { listening = on; var b = panel && panel.querySelector('.rbt-mic'); if (b) b.classList.toggle('on', on && micOn); }
  function paintMic() {
    var b = panel && panel.querySelector('.rbt-mic'); if (!b) return;
    b.setAttribute('aria-pressed', String(micOn));
    b.setAttribute('aria-label', micOn ? 'Mute microphone' : 'Turn microphone on');
    b.style.opacity = micOn ? '1' : '.45';
    input.placeholder = micOn && listening ? t('phListening') : t('ph');
  }
  function startListening() {
    if (!canListenNow() || !micOn || listening) return;
    manualMicStop = false;
    try {
      recog = new SR();
      recog.lang = speechCode() || 'en-US'; recog.continuous = true; recog.interimResults = true; recog.maxAlternatives = 1;
      recog.onstart = function () { setListening(true); paintMic(); };
      recog.onresult = function (e) {
        var r = e.results[e.results.length - 1];
        var text = ((r[0] && r[0].transcript) || '').trim();
        var echo = !!text && isEcho(text);
        // let the visitor talk OVER Rachel for real speech -- but her own voice bouncing back through the
        // speakers doesn't count, so it no longer cuts her own sentence off mid-way
        if (synth && synth.speaking && !echo) stopVoice();
        if (!r || !r.isFinal) return;
        if (!text || echo) return; // nothing said, or just her own voice coming back through the mic
        ask(text);
      };
      recog.onerror = function (e) {
        setListening(false);
        if (e && e.error === 'not-allowed') { micOn = false; try { localStorage.setItem('rbt_mic', 'off'); } catch (e2) {} }
        paintMic();
      };
      recog.onend = function () {
        setListening(false); paintMic();
        // browsers auto-stop a continuous session after a while of silence -- keep the conversation open
        if (micOn && !manualMicStop && panel && !panel.hidden) setTimeout(startListening, 250);
      };
      recog.start();
    } catch (e) { setListening(false); paintMic(); }
  }
  function stopListening() { manualMicStop = true; if (recog) { try { recog.stop(); } catch (e) {} } setListening(false); }

  /* ---------- knowledge ---------- */
  var KB = C.kb || [];
  var FALLBACK = C.fallback || 'Hmm 🤔 I don’t know the answer to that question, but you can call the number on the screen to ask Tania: <a href="tel:+14158770687"><b>📞 (415) 877-0687</b></a>';
  // Tania, Nov 27: "I want Rachel to read, inspect, study all my website links and content... she should
  // answer the question if they are on the webswan, she give all answers that are displayed on my page" --
  // rather than only ever answering from this hand-written KB (which drifts out of date whenever the page
  // copy changes), Rachel now also reads the ACTUAL live page she's sitting on, section by section (by
  // heading), and will pull a real answer out of it when nothing in the KB scored well enough. Works the
  // same way on all 4 sites with zero per-site code, and stays correct automatically as the pages change.
  function pageSections() {
    var out = [];
    try {
      document.querySelectorAll('h1,h2,h3,h4').forEach(function (h) {
        if (h.closest && h.closest('#rbt-panel,#rbt-launch')) return; // never read Rachel's own widget back to herself
        var title = (h.textContent || '').trim(); if (!title) return;
        var txt = '', n = h.nextElementSibling, steps = 0;
        while (n && steps < 25 && !/^H[1-4]$/.test(n.tagName)) {
          if (!(n.closest && n.closest('#rbt-panel,#rbt-launch'))) txt += ' ' + (n.textContent || '');
          n = n.nextElementSibling; steps++;
        }
        txt = txt.replace(/\s+/g, ' ').trim();
        if (txt.length > 20) out.push({ title: title, text: txt.slice(0, 700) });
      });
    } catch (e) {}
    return out;
  }
  function pageAnswer(text) {
    var secs = pageSections(); if (!secs.length) return null;
    var words = text.toLowerCase().split(/\s+/).filter(function (w) { return w.replace(/[^a-z0-9]/g, '').length >= 4; });
    if (!words.length) return null;
    var best = null, score = 0;
    secs.forEach(function (s) {
      var hay = ' ' + (s.title + ' ' + s.text).toLowerCase() + ' ', hit = 0;
      words.forEach(function (w) { if (hay.indexOf(w.replace(/[^a-z0-9]/g, '')) > -1) hit++; });
      if (hit > score) { score = hit; best = s; }
    });
    return (best && score >= 2) ? ('Here’s what’s on our <b>' + best.title + '</b> section of this page: ' + best.text) : null;
  }
  function fbNow() { var sl = siteLang(); return (sl && sl.fallback) || FALLBACK; }
  function bestOf(list, text, folded) {
    var tt = ' ' + (folded ? fold(text) : text.toLowerCase().replace(/[’']/g, "'")) + ' ', best = null, score = 0;
    list.forEach(function (e) { var s = 0; e.k.forEach(function (k) { var kk = folded ? fold(k) : k; if (tt.indexOf(kk) > -1) s += kk.length > 3 ? 2 + (kk.indexOf(' ') > -1 ? 1 : 0) : 1; }); if (s > score) { score = s; best = e; } });
    return (best && score >= 2) ? best : null;
  }
  function answer(text) {
    var sl = siteLang();
    if (sl && sl.kb) {
      var hit = bestOf(sl.kb, text, true); if (hit) return hit.a;           // typed in the chosen language
      var en = bestOf(KB, text, false);                                       // typed in English while another language is on
      if (en) { var tr = sl.kb.filter(function (e) { return e.of === en.k[0]; })[0]; return tr ? tr.a : ('<i>' + t('eng') + '</i><br>' + en.a); }
      var pg = pageAnswer(text); return pg ? ('<i>' + t('eng') + '</i><br>' + pg) : fbNow();
    }
    var best = bestOf(KB, text, false);
    if (best) return best.a;
    return pageAnswer(text) || FALLBACK;
  }
  // a tapped suggestion: its English twin picks the answer, the translated twin is what the visitor sees and gets
  function answerFromEnglish(enText) {
    var sl = siteLang(); var en = bestOf(KB, enText, false);
    if (!en) return fbNow();
    if (sl && sl.kb) { var tr = sl.kb.filter(function (e) { return e.of === en.k[0]; })[0]; return tr ? tr.a : ('<i>' + t('eng') + '</i><br>' + en.a); }
    return en.a;
  }

  /* ---------- interface ---------- */
  var launch = document.createElement('button');
  launch.id = 'rbt-launch'; launch.type = 'button'; launch.setAttribute('aria-expanded', 'false'); launch.setAttribute('aria-controls', 'rbt-panel');
  launch.setAttribute('aria-label', 'Chat with ' + NAME + ', ' + BRAND + ' assistant');
  launch.appendChild(pic());
  var lbl = document.createElement('span'); lbl.className = 'rbt-lbl'; lbl.textContent = C.launchText || 'Ask Rachel'; launch.appendChild(lbl);

  var panel = document.createElement('div');
  panel.id = 'rbt-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Chat with ' + NAME + ', ' + BRAND); panel.hidden = true;
  panel.innerHTML =
    '<div class="rbt-top"><div class="rbt-tp"></div><div><b>' + NAME + '</b><small>' + (C.subtitle || BRAND + ' web assistant') + '</small></div><button type="button" class="rbt-x" aria-label="Close chat">×</button></div>' +
    '<div class="rbt-langrow"><label for="rbt-lang"></label><select id="rbt-lang" class="rbt-lang"></select></div>' +
    '<div class="rbt-bar"><span class="rbt-bartxt">' + EN.bar + '</span><button type="button" class="rbt-voice" aria-pressed="true"></button></div>' +
    '<div class="rbt-log" role="log" aria-live="polite"></div>' +
    '<div class="rbt-chips" aria-label="Suggested questions"></div>' +
    '<form class="rbt-form" autocomplete="off">' + (canListen ? '<button type="button" class="rbt-mic" aria-pressed="false" aria-label="Speak your question"><span aria-hidden="true">🎤</span></button>' : '') + '<label class="rbt-sr" for="rbt-q">Type your question</label><input id="rbt-q" maxlength="300" placeholder="Type your question here…"><button type="submit">Send</button></form>' +
    '<div class="rbt-foot">' + EN.foot + '</div>';
  panel.querySelector('.rbt-tp').replaceWith(pic());
  var log = panel.querySelector('.rbt-log'), chips = panel.querySelector('.rbt-chips'), input = panel.querySelector('#rbt-q'), vbtn = panel.querySelector('.rbt-voice');
  function paintVoice() { vbtn.textContent = voiceOn ? t('voiceOn') : t('voiceOff'); vbtn.setAttribute('aria-pressed', String(voiceOn)); }
  function paintBar() { panel.querySelector('.rbt-bar').style.display = canSpeakNow() ? '' : 'none'; }
  paintBar();
  paintVoice();
  vbtn.addEventListener('click', function () { voiceOn = !voiceOn; try { localStorage.setItem('rbt_voice', voiceOn ? 'on' : 'off'); } catch (e) {} if (!voiceOn) stopVoice(); paintVoice(); });
  var micBtn = panel.querySelector('.rbt-mic');
  if (micBtn) {
    micBtn.addEventListener('click', function () {
      micOn = !micOn; try { localStorage.setItem('rbt_mic', micOn ? 'on' : 'off'); } catch (e) {}
      if (micOn) startListening(); else stopListening();
      paintMic();
    });
    paintMic();
  }

  function add(html, me) {
    var d = document.createElement('div'); d.className = 'rbt-msg' + (me ? ' me' : '');
    if (me) d.textContent = html; else d.innerHTML = html;
    if (!me && canSpeakNow()) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'rbt-listen'; mark(b, false);
      b.addEventListener('click', function () { if (b.getAttribute('aria-pressed') === 'true') stopVoice(); else speak(d, b); });
      var w = document.createElement('div'); w.appendChild(b); d.appendChild(w);
      if (voiceOn) speak(d, b);
    }
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }
  /* ---------- "Would you like to schedule an appointment with Tania?" ---------- */
  // Turned on per site with C.booking = { endpoint, after, brand }. Rachel offers once (after a few questions,
  // or right away when someone asks to book), then shows a short form that goes to Tania by email.
  var BK = C.booking || null, answered = 0, offered = false, pending = false;
  var BOOK_RX = /\b(appointment|schedule|book|booking|meet|meeting|call me|talk to tania|speak (to|with) tania|consultation|demo|cita|agendar|programar|reservar|rendez-vous|consulta|randevou|marcar)\b/i;
  function offer() {
    if (!BK || offered) return; offered = true; pending = true;
    var d = add(t('offer'));
    var row = document.createElement('div'); row.className = 'rbt-yn';
    [[t('yes'), true], [t('no'), false]].forEach(function (o) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = o[0];
      b.addEventListener('click', function () { row.remove(); reply(o[1]); });
      row.appendChild(b);
    });
    d.appendChild(row); log.scrollTop = log.scrollHeight;
  }
  function reply(yes) {
    pending = false; var r = log.querySelector('.rbt-yn'); if (r) r.remove();
    add(yes ? t('yes') : t('no'), true);
    setTimeout(function () { if (yes) bookForm(); else add(t('okNo')); }, 300);
  }
  var submitted = false;
  function bookForm(intro) {
    offered = true; pending = false;
    add(intro || t('bookIntro'));
    var f = document.createElement('form'); f.className = 'rbt-book'; f.noValidate = true;
    var id = 'rbk' + Date.now();
    f.innerHTML =
      '<label for="' + id + 'n">' + t('nameL') + '</label><input id="' + id + 'n" name="name" required maxlength="80" autocomplete="name">' +
      '<label for="' + id + 'b">' + t('bizL') + '</label><input id="' + id + 'b" name="business" required maxlength="120" autocomplete="organization">' +
      '<label for="' + id + 'p">' + t('phoneL') + '</label><input id="' + id + 'p" name="phone" type="tel" required maxlength="25" autocomplete="tel">' +
      '<label for="' + id + 's">' + t('subjL') + '</label><input id="' + id + 's" name="subject" required maxlength="100">' +
      '<label for="' + id + 'c">' + t('commL') + ' <span class="rbt-count" aria-live="polite">0/400</span></label><textarea id="' + id + 'c" name="comment" rows="3" maxlength="400"></textarea>' +
      '<p class="rbt-note">' + t('note') + '</p>' +
      '<button type="submit">' + t('submit') + '</button><p class="rbt-err" role="alert"></p>';
    var ta = f.querySelector('textarea'), cnt = f.querySelector('.rbt-count'), err = f.querySelector('.rbt-err');
    ta.addEventListener('input', function () { cnt.textContent = ta.value.length + '/400'; });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = function (n) { return (f.elements[n].value || '').trim(); };
      var miss = ['name', 'business', 'phone', 'subject'].filter(function (n) { return !v(n); });
      if (miss.length) { err.textContent = t('errFill') + miss.map(function (m) { return t('f_' + m); }).join(', ') + '.'; f.elements[miss[0]].focus(); return; }
      if (v('phone').replace(/\D/g, '').length < 10) { err.textContent = t('errPhone'); f.elements.phone.focus(); return; }
      var btn = f.querySelector('button'); btn.disabled = true; btn.textContent = t('sending'); err.textContent = '';
      var body = { name: v('name'), business: v('business'), phone: v('phone'), subject: v('subject'), comment: v('comment').slice(0, 400),
        source: 'Rachel chat · ' + (BK.brand || BRAND), page: location.href, _subject: 'Appointment request from Rachel chat (' + (BK.brand || BRAND) + '): ' + v('subject') };
      fetch(BK.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { if (!r.ok) throw new Error(r.status); submitted = true; f.remove(); add(t('thanks').replace('{n}', esc(body.name)).replace('{p}', esc(body.phone))); pingDispatch({ kind: 'booking', brand: body.source, name: body.name, business: body.business, phone: body.phone, subject: body.subject }); })
        .catch(function () { btn.disabled = false; btn.textContent = t('submit'); err.innerHTML = t('errSend').replace('{ph}', (BK.phoneHtml || '<a href="tel:+13162486839">(316) 248-6839</a>')); });
    });
    log.appendChild(f); log.scrollTop = log.scrollHeight;
    setTimeout(function () { f.elements.name.focus(); }, 80);
  }
  function esc(x) { return String(x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var chatPinged = false;
  function ask(text) {
    var enText = arguments[1]; // a tapped suggestion passes its English twin here
    text = String(text || '').trim(); if (!text) return;
    if (!chatPinged) { chatPinged = true; pingDispatch({ kind: 'chat' }); } // once per visit -- never their question
    if (BK && pending && /^(y|yes|yeah|yep|sure|ok|okay|please|yes please|si|sí|sim|oui|wi|claro|bien sûr|bien sur)\b/i.test(text)) { var r0 = log.querySelector('.rbt-yn'); if (r0) r0.remove(); pending = false; add(text, true); setTimeout(bookForm, 300); return; }
    if (BK && pending && /^(n|no|nope|not now|no thanks|no thank you|nao|não|non|non merci|no gracias)\b/i.test(text)) { reply(false); return; }
    add(text, true);
    if (BK && !offered && BOOK_RX.test(text)) { setTimeout(offer, 300); return; }
    var a = enText ? answerFromEnglish(enText) : answer(text);
    chips.style.display = 'none'; // more room to read and type once the conversation starts
    if (BK && a === fbNow() && !submitted && !log.querySelector('.rbt-book')) {
      setTimeout(function () { bookForm(t('bookQ')); }, 300);
      return;
    }
    answered++;
    setTimeout(function () { add(a); if (BK && !offered && answered >= (BK.after || 3)) setTimeout(offer, 900); }, 300);
  }
  function renderChips() {
    chips.textContent = '';
    var sl = siteLang(), qs = (sl && sl.quick && sl.quick.length === (C.quick || []).length) ? sl.quick : (C.quick || []);
    qs.forEach(function (q, i) { var b = document.createElement('button'); b.type = 'button'; b.textContent = q; b.addEventListener('click', function () { ask(q, qs === C.quick ? null : C.quick[i]); }); chips.appendChild(b); });
  }
  renderChips();
  panel.querySelector('.rbt-form').addEventListener('submit', function (e) { e.preventDefault(); var v = input.value; input.value = ''; ask(v); });
  log.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href^="#"]'); if (a) close(); });

  function greetingNow() { var sl = siteLang(); return (sl && sl.greeting) || C.greeting || ('Hi, I’m Rachel with ' + BRAND + '. 👋 How can I help you today?'); }
  var langSel = panel.querySelector('#rbt-lang');
  [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['pt', 'Português'], ['ht', 'Kreyòl ayisyen']].forEach(function (l) { var o = document.createElement('option'); o.value = l[0]; o.textContent = l[1]; langSel.appendChild(o); });
  function paintLang(announce) {
    langSel.value = LANG;
    panel.querySelector('.rbt-langrow label').textContent = t('lang');
    panel.querySelector('.rbt-bartxt').textContent = t('bar');
    panel.querySelector('.rbt-foot').innerHTML = LANG === 'en' ? EN.foot : (C.foot && LANG === 'en' ? C.foot : t('foot'));
    panel.querySelector('.rbt-sr').textContent = t('label');
    panel.querySelector('.rbt-form button[type=submit]').textContent = t('send');
    paintVoice(); paintBar(); paintMic(); renderChips();
    if (LANG === 'ht' || !canSpeakNow()) stopVoice();
    if (LANG === 'ht') stopListening(); else if (started && canListenNow() && micOn && !panel.hidden) { stopListening(); setTimeout(startListening, 350); }
    if (announce && started) { chips.style.display = ''; add(greetingNow()); }
  }
  langSel.addEventListener('change', function () {
    var want = langSel.value;
    var apply = function () { LANG = want; try { localStorage.setItem('rbt_lang', LANG); } catch (e) {} paintLang(true); };
    if (want === 'en') { apply(); return; }
    loadI18n(function () { if (!I18N) { langSel.value = LANG; return; } apply(); });
  });
  if (LANG !== 'en') loadI18n(function () { if (I18N) paintLang(false); else { LANG = 'en'; paintLang(false); } });
  else paintLang(false);

  var started = false, lastFocus = null;
  function open() {
    lastFocus = document.activeElement;
    if (canSpeakNow() && !open.unlocked) { open.unlocked = true; try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch (e) {} }
    panel.hidden = false; launch.setAttribute('aria-expanded', 'true');
    if (!started) {
      started = true;
      var h = document.createElement('div'); h.className = 'rbt-hero'; h.appendChild(pic('full')); log.appendChild(h);
      add(greetingNow());
    }
    setTimeout(function () { input.focus(); }, 60);
    if (canListenNow() && micOn) startListening(); // hands-free from the moment she opens, no tap needed
  }
  function close() { stopVoice(); stopListening(); panel.hidden = true; launch.setAttribute('aria-expanded', 'false'); if (lastFocus && lastFocus.focus) lastFocus.focus(); else launch.focus(); }
  launch.addEventListener('click', function () { panel.hidden ? open() : close(); });
  panel.querySelector('.rbt-x').addEventListener('click', close);
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  window.addEventListener('pagehide', stopVoice);
  window.addEventListener('pagehide', stopListening);
  // any link or button with data-open-rachel, or a link to #ask-rachel, opens her
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('[data-open-rachel],a[href$="#ask-rachel"]');
    if (t) { e.preventDefault(); open(); }
  });

  function mount() { document.body.appendChild(launch); document.body.appendChild(panel); if (location.hash === '#ask-rachel') setTimeout(open, 400); }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
  window.RachelBot = { open: open, close: close, ask: function (q) { open(); ask(q); } };

  /* ---------- Swan Video: Tania's video bubble (right corner; Rachel stays left) ---------- */
  (function () {
    var vs = C.videoSite; if (!vs || window.__swanVideo || document.querySelector('script[src*="swan-video.js"]')) return;
    var s = document.createElement('script');
    s.src = BASE.replace(/rachel-bot\/$/, 'swan-video/') + 'swan-video.js';
    s.setAttribute('data-site', vs); s.defer = true;
    (document.body || document.head).appendChild(s);
  })();
})();
