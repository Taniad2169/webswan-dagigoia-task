/* Tania, Dec 29 2026: "a little mic button to read aloud the conversation of my agents in studio, just like I have
   for Dispatch and Mariska". Same idea as WorkPilot's 🔊: free, this browser's own voice, nothing is paid for.
   The agent and the caller get two different voices so the conversation is easy to follow by ear.
   Usage: VSReadAloud.toggle(lines, agentName, button)  -- lines = [{ role: 'user' | 'agent', text }]
          VSReadAloud.toggleText(transcriptString, agentName, button) -- "Name: text" lines, "Prospect:"/"Caller:" = the other side
   Tap the same button again (or any other 🔊) to stop. */
(function () {
  const synth = window.speechSynthesis;
  const ok = !!(synth && window.SpeechSynthesisUtterance);
  const MALE = /^(jonathan|sebastien|george|alek|kobe|dispatch|aleksander)/i;
  let active = null; // { btn, label, gen }
  let gen = 0;

  function voices() { return ok ? synth.getVoices().filter((v) => /^en/i.test(v.lang)) : []; }
  function pick(male, avoid) {
    const vs = voices().filter((v) => v !== avoid);
    const us = vs.filter((v) => /en-US/i.test(v.lang));
    const pool = us.length ? us : vs;
    const f = male
      ? (pool.find((v) => /natural|online/i.test(v.name) && /guy|andrew|brian|christopher|eric|davis/i.test(v.name)) || pool.find((v) => /\bmale\b|david|guy|mark|daniel|alex|fred/i.test(v.name) && !/female/i.test(v.name)))
      : (pool.find((v) => /natural|online/i.test(v.name) && /aria|jenny|ava|emma|michelle|sara/i.test(v.name)) || pool.find((v) => /^Google US English$/i.test(v.name)) || pool.find((v) => /female|samantha|zira|aria|jenny/i.test(v.name)));
    return f || pool[0] || null;
  }
  const clean = (s) => String(s || "").replace(/\bAI\b/g, "A I").replace(/\bWSMN\b/g, "W S M N").replace(/\bADA\b/g, "A D A").replace(/\bDr\./g, "Doctor").replace(/\bMrs\./g, "Missus").replace(/\bMr\./g, "Mister").replace(/\bMs\./g, "Miz").replace(/[*_#`>]/g, "").trim();

  function reset() {
    if (active && active.btn) { active.btn.textContent = active.label; active.btn.setAttribute("aria-pressed", "false"); }
    active = null;
  }
  function stop() { gen++; try { ok && synth.cancel(); } catch (e) {} reset(); }

  function toggle(lines, agentName, btn) {
    if (!ok) { alert("This browser can't read out loud. Try Chrome or Edge."); return; }
    const wasMine = active && active.btn === btn;
    stop();
    if (wasMine) return; // second tap on the same button = stop
    const list = (lines || []).filter((l) => l && String(l.text || "").trim());
    if (!list.length) return;
    const my = ++gen;
    const agentVoice = pick(MALE.test(String(agentName || "")));
    const callerVoice = pick(!MALE.test(String(agentName || "")), agentVoice) || agentVoice;
    active = { btn, label: btn ? btn.textContent : "", gen: my };
    if (btn) { btn.textContent = "⏹ Stop"; btn.setAttribute("aria-pressed", "true"); }
    // Short utterances (sentence by sentence) keep Chrome from drifting to another voice mid-way, same fix as Voice Studio's speak().
    const queue = [];
    for (const l of list) {
      const agent = l.role !== "user";
      const chunks = clean(l.text).match(/[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g) || [clean(l.text)];
      chunks.forEach((c) => c.trim() && queue.push({ text: c.trim(), voice: agent ? agentVoice : callerVoice, rate: agent ? 1.02 : 1.0, pitch: agent ? 1 : 0.95 }));
    }
    let i = 0;
    const next = () => {
      if (my !== gen) return;
      if (i >= queue.length) { reset(); return; }
      const q = queue[i++], u = new SpeechSynthesisUtterance(q.text);
      if (q.voice) { u.voice = q.voice; u.lang = q.voice.lang; } else u.lang = "en-US";
      u.rate = q.rate; u.pitch = q.pitch;
      u.onend = next; u.onerror = () => { if (my === gen) reset(); };
      synth.speak(u);
    };
    next();
  }

  function toggleText(transcript, agentName, btn) {
    const lines = String(transcript || "").split("\n").filter(Boolean).map((s) => /^(Prospect|Caller|Customer|User)\s*:/i.test(s)
      ? { role: "user", text: s.replace(/^[^:]+:/, "") }
      : { role: "agent", text: s.replace(/^[^:]{1,40}:/, "") });
    toggle(lines, agentName, btn);
  }

  if (ok && synth.addEventListener) synth.addEventListener("voiceschanged", () => {}); // warms the voice list in Chrome
  window.addEventListener("pagehide", stop);
  window.VSReadAloud = { toggle, toggleText, stop, supported: ok };
})();
