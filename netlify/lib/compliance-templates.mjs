// Dec 8 2026 (Tania): NO fixed email templates. Sebastien writes all 3 paragraphs himself; this file only holds link helpers.

// Pulls every URL out of a paragraph (markdown or bare) and checks each one actually answers. Anything that 404s, errors out
// or times out means the paragraph is not used -- a fabricated source link in a legal email is worse than no paragraph.
export function extractUrls(text) {
  return [...new Set((String(text || "").match(/https?:\/\/[^\s)\]>"']+/g) || []).map((u) => u.replace(/[.,;]+$/, "")))];
}
export async function verifyLinks(text, fetchFn = fetch) {
  const urls = extractUrls(text);
  if (!urls.length) return { ok: false, urls, bad: [], why: "no source links" };
  const bad = [];
  for (const u of urls.slice(0, 6)) {
    try {
      const r = await fetchFn(u, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(7000), headers: { "User-Agent": "Mozilla/5.0 (compatible; WebSwanLinkCheck/1.0)" } });
      if (!(r.status < 400 || r.status === 403 || r.status === 429)) bad.push(u + " (" + r.status + ")");
    } catch (e) { bad.push(u + " (unreachable)"); }
  }
  return { ok: bad.length === 0, urls, bad, why: bad.length ? "dead links: " + bad.join(", ") : "" };
}

// Perplexity answers come back as text with [1] [2] markers plus a "Sources:" list appended by askAI (team.mjs). The email
// must carry real clickable links, never the markers or the raw list: turn each [n] into a markdown link to the n-th source,
// drop markers with no matching source, and cut the Sources list off.
export function linkifyCitations(raw) {
  const text = String(raw || "");
  const si = text.search(/\n\s*Sources:\s*\n/);
  const body = si >= 0 ? text.slice(0, si) : text;
  const block = si >= 0 ? text.slice(si) : "";
  const srcs = [...block.matchAll(/^\s*-\s+(.*?)\s+\((https?:\/\/[^\s)]+)\)\s*$/gm)].map((m) => ({ title: m[1].replace(/[\[\]()]/g, "").slice(0, 60) || "source", url: m[2] }));
  let out = body.replace(/\s?\[(\d{1,2})\](?!\()/g, (m, n) => (srcs[n - 1] ? ` [${srcs[n - 1].title}](${srcs[n - 1].url})` : "")).trim();
  // No inline markers came back but real sources did: attach the top ones so the reader can still verify (the link check runs after this).
  if (!/https?:\/\//.test(out) && srcs.length) out += " You can verify this yourself: " + srcs.slice(0, 3).map((x) => `[${x.title}](${x.url})`).join(", ") + ".";
  return out;
}

// Dec 8 2026: Eva's Gmail draft showed [text](url) as raw text. Turn markdown links into real anchors (html) / "text (url)" (plain text).
export function mdLinksToHtml(escaped) {
  return String(escaped || "").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => '<a href="' + u.replace(/"/g, "%22") + '">' + t + "</a>");
}
export function mdLinksToText(t) {
  return String(t || "").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)");
}
// Drops every sentence that cites a link that did not answer; returns the cleaned paragraph.
export function dropSentencesWithUrls(text, badUrls) {
  const bad = (badUrls || []).map((x) => String(x).replace(/ \(.*\)$/, ""));
  if (!bad.length) return String(text || "");
  return String(text || "").split(/(?<=[.!?])\s+(?=[A-Z\[])/).filter((sent) => !bad.some((u) => sent.includes(u))).join(" ").trim();
}
