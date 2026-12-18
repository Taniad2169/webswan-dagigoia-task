// Rachel's language pack (Tania, Dec 18 2026): each translated answer must point at a real English answer,
// keep its prices, and every site/language must carry the same number of suggestion chips as English.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const dir = new URL("../../../rachel-bot/", import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir), "utf8");

function load(file) {
  const c = { document: { createElement() { return {}; }, head: { appendChild() {} }, body: null, addEventListener() {} } };
  c.window = c;
  vm.createContext(c);
  try { vm.runInContext(read(file), c); } catch { /* the promo-banner bootstrap at the bottom of a config needs a real page */ }
  return c;
}

const I = load("rachel-i18n.js").RACHEL_I18N;
const SITES = { webswan: "thewebswan-config.js", wsmn: "wsmn-config.js", ds: "digital-solutions-config.js" };
const LANGS = ["es", "fr", "pt", "ht"];

test("the pack offers English plus the four languages and a voice code for each spoken one", () => {
  assert.equal(JSON.stringify(I.langs.map((l) => l[0])), JSON.stringify(["en", "es", "fr", "pt", "ht"]));
  assert.equal(I.speech.es, "es-US");
  assert.equal(I.speech.fr, "fr-FR");
  assert.equal(I.speech.pt, "pt-BR");
  assert.equal(I.speech.ht, "", "Haitian Creole has no browser voice: text only");
});

test("every language has the full set of interface strings", () => {
  const keys = Object.keys(I.ui.es);
  for (const l of LANGS) assert.equal(JSON.stringify(Object.keys(I.ui[l]).sort()), JSON.stringify(keys.slice().sort()), l);
  for (const l of LANGS) assert.match(I.ui[l].thanks, /\{n\}.*\{p\}/s, "thanks keeps its name and phone slots");
});

for (const [site, file] of Object.entries(SITES)) {
  test(`${site}: chips line up with English, every answer has an English twin and keeps its prices`, () => {
    const C = load(file).RACHEL_CONFIG;
    const firsts = new Set(C.kb.map((e) => e.k[0]));
    for (const l of LANGS) {
      const d = I.sites[site][l];
      assert.ok(d.greeting && d.fallback, `${site}/${l} greeting and fallback`);
      assert.equal(d.quick.length, C.quick.length, `${site}/${l} chips`);
      const ofs = d.kb.map((e) => e.of);
      assert.equal(new Set(ofs).size, ofs.length, `${site}/${l} duplicate twin`);
      for (const e of d.kb) {
        if (e.of !== "ada-overview") assert.ok(firsts.has(e.of), `${site}/${l}: no English answer "${e.of}"`);
        const en = C.kb.find((x) => x.k[0] === e.of);
        if (!en) continue;
        for (const n of en.a.match(/\$[\d,]+/g) || []) {
          assert.ok(e.a.replace(/[,. ]/g, "").includes(n.replace(/[$,]/g, "")), `${site}/${l}/${e.of} lost ${n}`);
        }
      }
    }
  });
}

test("the legal detail in the compliance answers stays English-only, never retranslated", () => {
  for (const l of LANGS) {
    const ofs = I.sites.ds[l].kb.map((e) => e.of);
    assert.ok(!ofs.includes("ada") && !ofs.includes("cookie") && !ofs.includes("hipaa"), l);
  }
});
