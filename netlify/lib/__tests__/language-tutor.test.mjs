import test from "node:test";
import assert from "node:assert/strict";
import { LANGUAGE_TUTOR_KNOWLEDGE, TUTOR_LANGUAGES, TUTOR_SCENES } from "../language-tutor-knowledge.mjs";
import { TATIANA_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { AGENTS } from "../team.mjs";

test("Jennifer's SwanPad rules came across whole", () => {
  for (const must of [
    "reply ONLY in the practice language",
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

// Tania, Dec 24 2026: "she's not a native speaker... I don't understand what she's saying, and I don't even speak the language."
// She got Spanish, Portuguese and Italian in one greeting, no English help, and learner mistakes ("¿cómo foi", "tive").
test("practice is one language at a time, beginner by default with an English line, written like a native", () => {
  for (const must of [
    "ONE LANGUAGE AT A TIME",
    "Never greet or speak in two or three languages in the same turn",
    "never show sample lines in several languages",
    "Unless she names a level, use BEGINNER",
    "English: <the meaning>",
    "Add the English: line only when she asks what it means",
    "não entendi",
    "Only Spanish uses ¿ and ¡",
    "Come sta andando la tua giornata?",
    "never a mix of languages",
  ]) assert.ok(LANGUAGE_TUTOR_KNOWLEDGE.includes(must), "missing: " + must);
  assert.ok(!LANGUAGE_TUTOR_KNOWLEDGE.includes("suggest a default (everyday small talk, intermediate)"));
  assert.ok(TATIANA_SYSTEM.includes("ONE LANGUAGE AT A TIME"));
  assert.ok(AGENTS.tatiana.system.includes("ONE LANGUAGE AT A TIME"));
  const alek = languageTutorForAlek();
  assert.ok(alek.includes("ONE LANGUAGE AT A TIME") && alek.includes("Unless he names a level, use BEGINNER"));
});

import { pickBrain, isLanguagePractice } from "../alek-assistant-core.mjs";
import { pickTatianaBrain } from "../tatiana-assistant-core.mjs";
test("language practice never goes to the web-search brain", () => {
  // practice words that used to trip the research rule ("today", "best", "available")
  for (const t of ["Let's practise Portuguese today", "Spanish lesson, beginner, what is the best way to say hello", "Oi, hoje foi bom", "Hola, estoy bien, ¿y tú?", "Ciao, sto bene grazie", "score me"])
    assert.equal(pickTatianaBrain(t, pickBrain), "claude", t);
  // an English answer in the middle of a practice chat
  assert.equal(pickTatianaBrain("I went to the best market today", pickBrain, "Oi! Como foi o seu dia hoje?\nEnglish: Hi! How was your day today?"), "claude");
  assert.equal(pickBrain("what's the latest news today", "Olá! Tudo bem?"), "claude");
  // ordinary research still goes to the web, and a job search stays on the live web even if it names a language
  assert.equal(pickBrain("what's the latest news today"), "perplexity");
  assert.equal(pickTatianaBrain("find Spanish speaking jobs near me hiring", pickBrain), "perplexity");
  assert.equal(isLanguagePractice("Check the price of a flight"), false);
});
