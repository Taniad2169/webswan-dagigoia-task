import test from "node:test";
import assert from "node:assert/strict";
import { LANGUAGE_TUTOR_KNOWLEDGE, TUTOR_LANGUAGES, TUTOR_SCENES } from "../language-tutor-knowledge.mjs";
import { TATIANA_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { AGENTS } from "../team.mjs";

test("Jennifer's SwanPad rules came across whole", () => {
  for (const must of [
    "Reply ONLY in the practice language",
    "Never switch to English",
    "six words or fewer",
    "ALWAYS end with a question",
    "work the correct form into your own reply",
    "Never explain grammar unless she asks in English",
    "Never write stage directions, asterisks or emoji",
    "ask an easier question",
    "whole number from 1 to 10",
    "at most 3 items",
    "at most 5 useful words",
    "If she barely spoke, say so and score low",
    "world-class professional translator",
    "Output ONLY the translated text",
    "asere",
    "qué lo qué",
    "chido",
  ]) assert.ok(LANGUAGE_TUTOR_KNOWLEDGE.includes(must), "missing: " + must);
});

test("all nine SwanPad languages and seven scenes are there", () => {
  assert.equal(TUTOR_LANGUAGES.length, 9);
  assert.equal(TUTOR_SCENES.length, 7);
  for (const l of ["Mexican Spanish", "Cuban Spanish", "Dominican Spanish", "French", "Haitian Creole", "Brazilian Portuguese", "Italian", "English"])
    assert.ok(TUTOR_LANGUAGES.some((x) => x.v === l), l);
  for (const sc of ["Restaurant", "Airport and taxi", "Doctor's office", "Business call", "Shopping", "Hotel"])
    assert.ok(LANGUAGE_TUTOR_KNOWLEDGE.includes(sc), sc);
});

test("Tatiana (phone app and team page) carries the tutor, and it never sends her back to SwanPad's Jennifer", () => {
  assert.ok(TATIANA_SYSTEM.includes("LANGUAGE TUTOR AND TRANSLATOR"));
  assert.ok(AGENTS.tatiana.system.includes("LANGUAGE TUTOR AND TRANSLATOR"));
  assert.ok(/never send her to SwanPad's Jennifer/.test(LANGUAGE_TUTOR_KNOWLEDGE));
});

import { languageTutorForAlek } from "../language-tutor-knowledge.mjs";
test("Aleksander's copy is the same brain in his words", () => {
  const t = languageTutorForAlek();
  assert.ok(!/\b(she|her|hers|Tania|Jennifer|SwanPad)\b/i.test(t), "leftover: " + (t.match(/\b(she|her|hers|Tania|Jennifer|SwanPad)\b/i) || [])[0]);
  assert.ok(t.includes("Aleksander uses you as his language instructor"));
  assert.ok(t.includes("Job site: he is an electrician"));
  for (const must of ["ALWAYS end with a question", "six words or fewer", "whole number from 1 to 10", "Output ONLY the translated text"]) assert.ok(t.includes(must), must);
});

import { JENNIFER_BODY } from "../jennifer-receptionist.mjs";
test("Jennifer only offers the Creole callback when the caller asks for it, never by guessing", () => {
  assert.ok(JENNIFER_BODY.includes("NEVER assume a caller needs Creole"));
  assert.ok(JENNIFER_BODY.includes("ONLY when a caller speaks Creole to you, or tells you they do not speak English"));
  assert.ok(JENNIFER_BODY.includes("Je suis désolée, je ne parle pas créole"));
});
