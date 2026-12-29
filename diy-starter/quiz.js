// DIY Website Quiz (Tania, Dec 28 2026). Spots, scoring and winners are decided on the server (diy-quiz).
(function () {
  const API = 'https://webswan-billing.netlify.app/.netlify/functions/diy-quiz';
  const box = document.getElementById('wsq'); if (!box) return;
  const $ = (id) => box.querySelector('#' + id);
  const YN = ['Yes', 'No'];
  const Q = [
    ['What does SEO stand for?', ['Social Engagement Online', 'Search Engine Optimization', 'Site Email Outreach', 'Secure Encrypted Operation']],
    ['What does GEO (Generative Engine Optimization) help your business do?', ['Get mentioned and cited in AI-generated answers', 'Draw a map to your office', 'Collect more likes', 'Move your server to another country']],
    ['What is AEO (Answer Engine Optimization)?', ['Designing app icons', 'Buying ads by the hour', 'Writing your content so search tools can give it as a direct answer', 'Sending automatic email replies']],
    ['What is the main difference between custom web development and a template?', ['A template always loads faster', 'Custom is built around your business and goals; a template is a ready-made layout many businesses share', 'A custom site cannot be updated', 'There is no difference']],
    ['What is a benefit of working with a certified web developer?', ['A guaranteed #1 spot on Google', 'A site that never needs maintenance', 'Free advertising for life', 'Trained skills to build a secure, accessible, search-ready site']],
    ['Why is ranking organically on Google important?', ['People can keep finding you without you paying for each click', 'It happens instantly', 'It guarantees sales', 'It only matters for big companies']],
    ['Does paying for Google Ads by itself raise your organic ranking?', YN],
    ['What helps make a website visible online?', ['A bright background color', 'Publishing it once and never touching it', 'Useful content, fast mobile-friendly pages, clear titles and links from trusted sites', 'Hiding keywords in invisible text']],
    ['Can a professional online presence help customers trust you before they ever call?', YN],
    ['Who is The WebSwan?', ['A pet supply shop', 'A phone carrier', 'A social network', 'A web and software development company that helps small businesses shine online']]
  ];
  const call = async (body, auth) => {
    const h = { 'Content-Type': 'application/json' };
    if (auth && window._founderAuth) { const t = await window._founderAuth.token(); if (t) h.Authorization = 'Bearer ' + t; }
    const r = await fetch(API, { method: 'POST', headers: h, body: JSON.stringify(body) });
    return r.json().catch(() => ({ error: 'The game had a problem. Please try again.' }));
  };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (t) => { $('wsq-msg').textContent = t || ''; };
  let game = null, left = 0, open = false;

  async function refresh() {
    const s = await call({ action: 'status' }).catch(() => ({}));
    open = !!s.open; left = s.left || 0;
    if (s.spots === undefined) { $('wsq-spots').textContent = ''; $('wsq-go').hidden = true; return; }
    $('wsq-spots').textContent = !open ? 'Opening soon.' : left ? left + ' of ' + s.spots + ' spots left this month.' : "This month's spots are full. Join the waiting list.";
    $('wsq-go').hidden = !open;
    $('wsq-go').textContent = left ? 'Play now' : 'Join the waiting list';
  }

  $('wsq-go').onclick = () => { $('wsq-form').hidden = false; $('wsq-go').hidden = true; };
  $('wsq-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button'); btn.disabled = true; say('One moment...');
    const r = await call({ action: 'start', name: f.elements.name.value, business: f.elements.business.value, email: f.elements.email.value, agree: f.elements.agree.checked, website: f.elements.website.value });
    btn.disabled = false;
    if (r.error) return say(r.error);
    f.hidden = true;
    if (r.full) { say("This month's spots are full. You're on the waiting list, and we'll email you about next month."); return refresh(); }
    game = r; say('You have 15 minutes. Faster finishes break ties.'); ask();
  };

  function ask() {
    const form = $('wsq-quiz'); form.textContent = '';
    Q.forEach((q, i) => {
      const set = el('fieldset'); set.appendChild(el('legend', (i + 1) + '. ' + q[0]));
      q[1].forEach((choice, n) => {
        const lab = el('label'), input = el('input');
        input.type = 'radio'; input.name = 'q' + i; input.value = n; input.required = true;
        lab.appendChild(input); lab.appendChild(document.createTextNode(' ' + choice)); set.appendChild(lab);
      });
      form.appendChild(set);
    });
    form.appendChild(el('button', 'Submit my answers', 'wsq-btn'));
    form.hidden = false;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button'); btn.disabled = true;
      const answers = Q.map((q, i) => Number(new FormData(form).get('q' + i)));
      const r = await call({ action: 'submit', month: game.month, id: game.id, token: game.token, answers });
      if (r.error) { btn.disabled = false; return say(r.error); }
      form.hidden = true;
      say(r.late ? 'Time ran out, so this game scored 0.' : 'You scored ' + r.score + ' out of ' + r.total + '. Winners are picked when all 7 spots are played or the month ends. Winners get an email from The WebSwan within 3 business days, with their access code or their prize.');
      refresh();
    };
  }

  // Tania only: save the answer key and see who is winning.
  window.addEventListener('founderauth', async (ev) => {
    const owner = ev.detail && ev.detail.ok;
    $('wsq-owner').hidden = !owner;
  });
  $('wsq-key-btn').onclick = async () => {
    const r = await call({ action: 'set_key', key: $('wsq-key').value }, true);
    $('wsq-owner-out').textContent = r.error || 'Answer key saved. The game is open.'; $('wsq-key').value = ''; refresh();
  };
  $('wsq-res-btn').onclick = async () => {
    const r = await call({ action: 'results', month: $('wsq-month').value.trim() }, true), out = $('wsq-owner-out');
    if (r.error) { out.textContent = r.error; return; }
    out.textContent = r.month + ': ' + r.ranking.length + ' finished, ' + r.unfinished + ' unfinished, ' + r.waiting + ' waiting.';
    r.ranking.forEach((p) => out.appendChild(el('div', p.place + '. ' + p.name + ' (' + p.business + ', ' + p.email + ') ' + p.score + '/10 in ' + p.seconds + 's' + (p.prize ? ' -- ' + p.prize : ''))));
  };
  $('wsq-test-btn').onclick = async () => {
    const r = await call({ action: 'test_code', email: $('wsq-test-email').value }, true), out = $('wsq-owner-out');
    out.textContent = r.error || 'Test code for ' + r.email + ' (works once, for 24 hours): ' + r.code;
  };
  $('wsq-code-btn').onclick = async () => {
    const r = await call({ action: 'make_codes', month: $('wsq-month').value.trim() }, true), out = $('wsq-owner-out');
    if (r.error) { out.textContent = r.error; return; }
    out.textContent = r.codes.length ? 'Copy these now and email them. They are shown only once.' : 'No winners for ' + r.month + '.';
    r.codes.forEach((c) => out.appendChild(el('div', c.place + '. ' + c.name + ' (' + c.email + '): ' + c.code + (c.expires ? ' -- expires ' + c.expires : ''))));
  };
  refresh();
})();
