// Contact sanity checks for public chatbots (Tania, Dec 3 2026: "the people are not putting their
// real phone numbers boo or info"). Sentinell DIY needs a phone or email that actually reaches the
// buyer -- the finished page is delivered that way -- so obviously fake ones are refused and the
// visitor is asked again, instead of being saved as if they were real.
//
// This can only catch numbers/emails that CAN'T be real (wrong shape, 555, 123-456-7890, a
// throwaway inbox, a domain with no mail server). It can't prove a real-looking number belongs to the
// person typing it -- that would need a texted/emailed code, which is a separate, bigger change.
import dns from "node:dns";

// WebSwan's own lines -- visitors sometimes copy the number shown on the page instead of their own.
const OWN_NUMBERS = ["2295446718", "4158770687"];

export function checkPhone(raw, lang) {
  const s = String(raw || "").trim();
  if (!s) return { ok: false, reason: "empty" };
  let d = s.replace(/\D/g, "");
  const intl = /^\s*(\+|00)/.test(s) && !/^\s*(\+|00)\s*1/.test(s);
  if (intl) {
    // Outside the US/Canada/Puerto Rico (e.g. Haiti +509, Brazil +55): E.164 length only.
    if (s.startsWith("00")) d = d.slice(2);
    if (d.length < 8 || d.length > 15) return { ok: false, reason: "length" };
    if (/^(\d)\1+$/.test(d.slice(-8))) return { ok: false, reason: "pattern" };
    return { ok: true, value: "+" + d };
  }
  // Haitian visitors often type their 8-digit local number without +509.
  if (lang === "ht" && d.length === 8 && !/^(\d)\1+$/.test(d)) return { ok: true, value: "+509" + d };
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  if (d.length !== 10) return { ok: false, reason: "length" };
  const area = d.slice(0, 3), exch = d.slice(3, 6), line = d.slice(6);
  if (!/^[2-9]\d\d$/.test(area) || /^[2-9]11$/.test(area)) return { ok: false, reason: "area" };
  if (!/^[2-9]\d\d$/.test(exch) || /^[2-9]11$/.test(exch)) return { ok: false, reason: "exchange" };
  if (exch === "555" || area === "555") return { ok: false, reason: "fictional" };
  if (/^(\d)\1{9}$/.test(d) || /^(\d)\1{6}$/.test(exch + line)) return { ok: false, reason: "pattern" };
  if ("01234567890".includes(d) || "98765432109".includes(d)) return { ok: false, reason: "pattern" };
  if (line === "0000" && /^(\d)\1\1$/.test(exch)) return { ok: false, reason: "pattern" };
  if (OWN_NUMBERS.includes(d)) return { ok: false, reason: "ours" };
  return { ok: true, value: "(" + area + ") " + exch + "-" + line };
}

const THROWAWAY = new Set([
  "example.com", "example.org", "example.net", "test.com", "fake.com", "asdf.com", "abc.com", "none.com",
  "nomail.com", "noemail.com", "no.com", "email.co", "mailinator.com", "guerrillamail.com", "10minutemail.com",
  "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com", "sharklasers.com", "dispostable.com",
  "getnada.com", "throwawaymail.com", "maildrop.cc", "fakeinbox.com"
]);
const TYPOS = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmal.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com",
  "gmail.cm": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com", "yahooo.com": "yahoo.com", "yaho.com": "yahoo.com",
  "yahoo.con": "yahoo.com", "hotmial.com": "hotmail.com", "hotmail.con": "hotmail.com", "hotmai.com": "hotmail.com",
  "outlok.com": "outlook.com", "outlook.con": "outlook.com", "iclod.com": "icloud.com", "icloud.con": "icloud.com"
};
const FAKE_LOCAL = /^(test|testing|asdf+|qwerty|none|no|na|n\/a|noemail|nomail|fake|abc|xxx+|aaa+|123+|me|email|example|sample|user|nobody|null)$/i;

function hasMail(domain, ms = 3000) {
  // Best-effort: true/false when DNS answers, null when it doesn't answer in time (never block on that).
  const look = dns.promises.resolveMx(domain).then((mx) => mx.length > 0)
    .catch((e) => (e && (e.code === "ENOTFOUND" || e.code === "ENODATA"))
      ? dns.promises.resolve4(domain).then((a) => a.length > 0).catch((e2) => (e2 && (e2.code === "ENOTFOUND" || e2.code === "ENODATA")) ? false : null)
      : null);
  return Promise.race([look, new Promise((r) => setTimeout(() => r(null), ms))]);
}

export async function checkEmail(raw, { dnsCheck = true } = {}) {
  const e = String(raw || "").trim().toLowerCase();
  if (!e) return { ok: false, reason: "empty" };
  const m = e.match(/^([a-z0-9._%+-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})$/);
  if (!m) return { ok: false, reason: "format" };
  const [, local, domain] = m;
  if (TYPOS[domain]) return { ok: false, reason: "typo", suggest: local + "@" + TYPOS[domain] };
  if (THROWAWAY.has(domain)) return { ok: false, reason: "throwaway" };
  if (FAKE_LOCAL.test(local)) return { ok: false, reason: "fake" };
  if (dnsCheck && (await hasMail(domain)) === false) return { ok: false, reason: "nodomain" };
  return { ok: true, value: e };
}

// What the visitor sees when a phone/email is refused -- added under Sentinell's own reply.
const MSG = {
  en: { phone: "Hmm, that phone number doesn't look quite right -- could you double-check it? We need a real one to reach you about your page.", email: "Hmm, that email doesn't look quite right -- could you double-check it? Your finished design gets sent there.", typo: (s) => "Quick check -- did you mean " + s + "?" },
  es: { phone: "Mmm, ese número de teléfono no parece correcto -- ¿lo puedes revisar? Necesitamos uno real para comunicarnos contigo sobre tu página.", email: "Mmm, ese email no parece correcto -- ¿lo puedes revisar? Ahí te enviamos tu diseño terminado.", typo: (s) => "Una pregunta rápida -- ¿quisiste decir " + s + "?" },
  ht: { phone: "Hmm, nimewo telefòn sa a pa sanble bon -- ou ka verifye l? Nou bezwen yon vrè nimewo pou nou kontakte w pou paj ou a.", email: "Hmm, imèl sa a pa sanble bon -- ou ka verifye l? Se la nou voye desen fini an.", typo: (s) => "Ti verifikasyon -- èske ou te vle di " + s + "?" },
  pt: { phone: "Hmm, esse número de telefone não parece certo -- pode conferir? Precisamos de um número real para falar com você sobre a sua página.", email: "Hmm, esse email não parece certo -- pode conferir? É para lá que enviamos o seu design pronto.", typo: (s) => "Só confirmando -- você quis dizer " + s + "?" }
};
export function contactNudge(kind, lang, suggest) {
  const t = MSG[lang] || MSG.en;
  return kind === "email" && suggest ? t.typo(suggest) : t[kind];
}
