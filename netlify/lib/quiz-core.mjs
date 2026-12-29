// DIY Website Quiz (Tania, Dec 28 2026): 7 spots a month, 3 winners by place (score, then fastest time).
// The answer key is NOT in this public repo: Tania saves it once from the owner panel on the DIY page.
import crypto from "node:crypto";

export const SPOTS = 7, COUNT = 10, MIN_SCORE = 4, MAX_SECONDS = 15 * 60;
export const PRIZES = ["1st place: no setup fee ($698 waived)", "2nd place: 50% off setup ($349)", "3rd place: complimentary SEO Starter Kit and mini website audit"];

export const SETUP_OFF = [100, 50, 0], CODE_DAYS = 14;
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes
export const BAD_CODE = "That code isn't valid for this email, or it was already used or has expired.";

export const monthKey = (now = Date.now()) => new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }).slice(0, 7);
const hash = (s) => crypto.createHash("sha256").update(s + "|diyquiz").digest("hex").slice(0, 32);
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);

async function players(store, month) {
  const { blobs } = await store.list({ prefix: month + "/p/" });
  const all = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return all.filter(Boolean).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

export function ranking(list) {
  return list.filter((p) => p.score != null).sort((a, b) => b.score - a.score || a.seconds - b.seconds)
    .map((p, i) => ({ place: i + 1, prize: i < PRIZES.length && p.score >= MIN_SCORE ? PRIZES[i] : "", name: p.name, business: p.business, email: p.email, score: p.score, seconds: p.seconds }));
}

export async function status(store, now = Date.now()) {
  const month = monthKey(now), key = await store.get("answer-key", { type: "json" });
  const used = (await players(store, month)).length;
  return { open: !!key, month, spots: SPOTS, left: Math.max(0, SPOTS - used) };
}

export async function start(store, b, ip, now = Date.now()) {
  const name = clean(b.name, 80), business = clean(b.business, 120), email = clean(b.email, 160).toLowerCase();
  if (!name || !business || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Please enter your name, business and a valid email." };
  if (b.agree !== true) return { error: "Please accept the game rules to play." };
  if (!(await store.get("answer-key", { type: "json" }))) return { error: "The game is not open yet." };
  const month = monthKey(now), id = hash(email), ipKey = ip ? month + "/ip/" + hash(ip) : "";
  if (await store.get(month + "/p/" + id, { type: "json" })) return { error: "You already played this month. Come back next month!" };
  if (ipKey && (await store.get(ipKey, { type: "json" }))) return { error: "One game per person each month. Come back next month!" };
  const person = { id, name, business, email, at: now };
  const full = async () => {
    const wkey = month + "/wait/" + id, isNew = !(await store.get(wkey, { type: "json" }));
    await store.setJSON(wkey, person);
    return { full: true, waitlist: true, person: isNew ? person : null };
  };
  if ((await players(store, month)).length >= SPOTS) return full();
  const token = crypto.randomBytes(16).toString("hex");
  await store.setJSON(month + "/p/" + id, { ...person, token });
  // Two people grabbing the last spot at once: only the earliest SPOTS keep theirs.
  if ((await players(store, month)).findIndex((p) => p.id === id) >= SPOTS) { await store.delete(month + "/p/" + id); return full(); }
  if (ipKey) await store.setJSON(ipKey, { id });
  return { ok: true, id, token, month, person };
}

export async function submit(store, b, now = Date.now()) {
  const month = /^\d{4}-\d{2}$/.test(b.month) ? b.month : "", id = /^[a-f0-9]{32}$/.test(b.id) ? b.id : "";
  const p = month && id ? await store.get(month + "/p/" + id, { type: "json" }) : null;
  if (!p || p.token !== b.token) return { error: "We couldn't find your game." };
  if (p.score != null) return { error: "Your answers are already in." };
  const key = await store.get("answer-key", { type: "json" });
  const a = Array.isArray(b.answers) ? b.answers : [];
  const seconds = Math.round((now - p.at) / 1000);
  p.score = seconds > MAX_SECONDS ? 0 : key.reduce((n, k, i) => n + (a[i] === k ? 1 : 0), 0);
  p.seconds = seconds;
  await store.setJSON(month + "/p/" + id, p);
  return { ok: true, score: p.score, total: COUNT, seconds, late: seconds > MAX_SECONDS, person: p };
}

// The note Aleksander (Dispatch) and Tania get about the game. Never holds the answer key or a code.
export function dispatchNote(kind, p, st) {
  const who = p.name + " (" + p.business + ", " + p.email + ")";
  const spots = (st.spots - st.left) + " of " + st.spots + " spots taken for " + st.month + ".";
  if (kind === "wait") return "DIY Website Challenge: spots are full, " + who + " joined the waiting list.";
  if (kind === "start") return "DIY Website Challenge: " + who + " started playing. " + spots +
    (st.left ? "" : " ALL SPOTS ARE TAKEN. Once the last player finishes, open the DIY page, Owner only box, click Make winner codes and email the winners within 3 business days.");
  return "DIY Website Challenge: " + who + " finished with " + p.score + "/" + COUNT + " in " + p.seconds + " seconds. " + spots;
}

export async function setKey(store, text) {
  const letters = String(text || "").toUpperCase().replace(/[^ABCD]/g, "");
  if (letters.length !== COUNT) return { error: "Enter exactly 10 letters, A to D." };
  await store.setJSON("answer-key", [...letters].map((c) => "ABCD".indexOf(c)));
  return { ok: true };
}

// One code per discount winner (3rd place gets a kit, not a code). Only its fingerprint is stored; making codes again cancels the unused ones.
export async function makeCodes(store, wanted, now = Date.now()) {
  const current = monthKey(now), month = /^\d{4}-\d{2}$/.test(wanted) ? wanted : current;
  const list = await players(store, month);
  const playing = list.some((p) => p.score == null && now - p.at < MAX_SECONDS * 1000);
  if (month > current || (month === current && (list.length < SPOTS || playing))) return { error: "Wait until all " + SPOTS + " spots are played or the month ends." };
  const codes = [];
  for (const w of ranking(list).filter((p) => p.prize)) {
    if (!SETUP_OFF[w.place - 1]) { codes.push({ place: w.place, name: w.name, email: w.email, code: "no code: send the SEO Starter Kit and mini audit" }); continue; }
    const slot = month + "/winner/" + w.place, old = await store.get(slot, { type: "json" });
    const rec = old ? await store.get("code/" + old.h, { type: "json" }) : null;
    if (rec && rec.usedBy) { codes.push({ place: w.place, name: w.name, email: w.email, code: "already used" }); continue; }
    if (rec) await store.delete("code/" + old.h);
    const code = "SW-" + Array.from({ length: 12 }, () => ABC[crypto.randomInt(ABC.length)]).join("").replace(/(.{4})(?=.)/g, "$1-");
    const h = hash(code), expiresAt = now + CODE_DAYS * 86400000;
    await store.setJSON("code/" + h, { email: w.email, place: w.place, month, setupOff: SETUP_OFF[w.place - 1], expiresAt });
    await store.setJSON(slot, { h });
    codes.push({ place: w.place, name: w.name, email: w.email, code, expires: new Date(expiresAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" }) });
  }
  return { ok: true, month, codes };
}

// Tania only: a $0 first-place code to try the checkout any day. It takes no spot and lasts one day.
export async function testCode(store, email, now = Date.now()) {
  const to = String(email || "").toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { error: "Enter the email you will design with." };
  const code = "SW-" + Array.from({ length: 12 }, () => ABC[crypto.randomInt(ABC.length)]).join("").replace(/(.{4})(?=.)/g, "$1-");
  await store.setJSON("code/" + hash(code), { email: to, place: 1, month: "TEST", setupOff: 100, expiresAt: now + 86400000 });
  return { ok: true, email: to, code };
}

// A code works for the winner's own email, on one design only.
export async function redeem(store, code, email, sessionId, now = Date.now()) {
  const h = hash(String(code || "").toUpperCase().trim()), rec = await store.get("code/" + h, { type: "json" });
  if (!rec || !sessionId || rec.email !== String(email || "").toLowerCase().trim()) return { error: BAD_CODE };
  if (rec.usedBy) return rec.usedBy === sessionId ? { ok: true, setupOff: rec.setupOff, place: rec.place, month: rec.month } : { error: BAD_CODE };
  if (now > rec.expiresAt) return { error: BAD_CODE };
  // If two tries arrive together, only the first claim counts.
  if (!(await store.get("claim/" + h + "/" + sessionId, { type: "json" }))) await store.setJSON("claim/" + h + "/" + sessionId, { at: now, sessionId });
  const { blobs } = await store.list({ prefix: "claim/" + h + "/" });
  const claims = (await Promise.all(blobs.map((x) => store.get(x.key, { type: "json" })))).filter(Boolean).sort((a, b) => a.at - b.at || (a.sessionId < b.sessionId ? -1 : 1));
  if (claims[0].sessionId !== sessionId) return { error: BAD_CODE };
  await store.setJSON("code/" + h, { ...rec, usedBy: sessionId, usedAt: now });
  return { ok: true, setupOff: rec.setupOff, place: rec.place, month: rec.month };
}

export async function results(store, now = Date.now(), wanted = "") {
  const month = /^\d{4}-\d{2}$/.test(wanted) ? wanted : monthKey(now), list = await players(store, month);
  const { blobs } = await store.list({ prefix: month + "/wait/" });
  return { ok: true, month, ranking: ranking(list), unfinished: list.filter((p) => p.score == null).length, waiting: blobs.length };
}
