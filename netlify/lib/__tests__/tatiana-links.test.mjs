import test from "node:test";
import assert from "node:assert/strict";
import { linksToRead, workPilotLinks, openLinksContext } from "../tatiana-links.mjs";

test("she opens pasted links, named links and 'open that link', and nothing else", () => {
  assert.deepEqual(linksToRead("what does https://example.com/a say?"), ["https://example.com/a"]);
  assert.deepEqual(linksToRead("go click the Dr. Sebi link"), ["https://drsebis.com/pages/the-healing-library"]);
  assert.match(linksToRead("open the recipe link")[0], /cookaifood/);
  assert.deepEqual(linksToRead("open that link", "Here: https://example.org/x."), ["https://example.org/x"]);
  assert.deepEqual(linksToRead("write a note to Mariska", "https://example.org/x"), []);
});

test("WorkPilot header links are listed by name, and a failed page is said plainly", async () => {
  assert.deepEqual(workPilotLinks('<a class="btn btn-outline" href="https://a.b/c" target="_blank">🌿 Dr. Sebi remedy</a>'), [{ name: "Dr. Sebi remedy", url: "https://a.b/c" }]);
  const r = await openLinksContext("read https://example.com", "", async () => { throw new Error("HTTP 403"); });
  assert.match(r.context, /Could not open https:\/\/example\.com/);
});
