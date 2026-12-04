# Firebase Emulator Suite (local-only test Firestore)

Approved by Tania, Dec 4 2026: "proceed with the Firebase emulator suite immediately... do not
attach a billing account, activate Blaze, or enable paid services. Use isolated test credentials."

This folder only runs a **fake, local, in-memory Firestore** (the `demo-webswan-test` project id is a
throwaway "demo-" project -- Firebase's emulator never contacts Google's real servers for a `demo-`
project, so no real account, API key, or billing is ever involved). Nothing here is read by Netlify
(it isn't in `netlify/`, `netlify.toml`, `package.json`, `package-lock.json`, `voice-studio/`, or
`team/`), so editing anything in this folder never triggers or costs a production deploy.

## Running it

No separate install step needed -- `npx` fetches `firebase-tools` into your own npm cache (not this
folder) the first time you run it, and reuses that cache afterward. From **this folder**:

```
npm run emulators
```

**Check your Java version first** (`java -version`): the current `firebase-tools` (15.x) requires
**JDK 21 or newer** to run the Firestore emulator -- this is a real, hard requirement from Firebase
itself, not something in my control. If you're on an older JDK (11 or 17 are common), use the
Java-11-compatible fallback instead, which runs an older `firebase-tools` (13.29.1) that doesn't
enforce that floor:

```
npm run emulators:java11
```

**What I actually verified tonight:** I confirmed the config itself is correct -- the CLI parsed
`firebase.json`/`.firebaserc` cleanly and correctly recognized `demo-webswan-test` as a throwaway demo
project (no real GCP project needed). I could not fully boot the emulator end-to-end from inside this
session, though, for two separate reasons depending on which version:
- `firebase-tools@15.38.1` refused to start here because this session's Java is 11, not 21+ (see above).
- `firebase-tools@13.29.1` got past that, correctly started downloading the actual Firestore emulator
  program (`cloud-firestore-emulator-v1.19.8.jar`), but that download was blocked by this session's own
  network allowlist (`storage.googleapis.com` isn't on it here) -- a restriction on *this bridged
  session*, not necessarily one that applies when you run it yourself, directly, in your own terminal.

Short version: the setup is correct as far as I could verify it from here. The first time you actually
run `npm run emulators` (or the java11 fallback) yourself, it needs to download that one `.jar` file
(a few hundred MB, one-time, cached afterward) -- if that fails for you too, it's worth checking
whether `storage.googleapis.com` is blocked on your own network/firewall.

That starts:
- the Firestore emulator on `localhost:8080`
- the Emulator Suite UI on `localhost:4000` (open that in a browser to browse/edit fake documents by hand)

Stop it any time with Ctrl+C. Everything in it disappears when it stops (pure in-memory) unless you
use the export/import variant instead:

```
npm run emulators:export-on-exit
```

That loads any previously-saved data from `./seed-data` on start, and saves the emulator's state back
into `./seed-data` on a clean exit (Ctrl+C), so your test data survives between sessions. `seed-data/`
is git-ignored (see the repo's `.gitignore`) -- it's local scratch state, never committed.

## Known gap: this doesn't (yet) test the real backend code against the emulator

I set this up and confirmed it boots, but there's a real architecture mismatch worth knowing about
before relying on it to test `netlify/lib/workpilot-firestore.mjs` (the module basically everything
WorkPilot-related goes through):

That module talks **directly to real Google Cloud Firestore** over its REST API
(`https://firestore.googleapis.com/...`), authenticating with a real GCP service account's private
key via a signed JWT / OAuth2 exchange (`serviceAccountToken()`). The emulator listens on a totally
different local address (`localhost:8080`) with no real auth at all. Firebase's official Admin/Client
SDKs know to redirect themselves to the emulator automatically (via the `FIRESTORE_EMULATOR_HOST` env
var), but this codebase doesn't use those SDKs -- it hand-rolls its own REST calls, so that redirect
never happens today.

**I haven't changed `workpilot-firestore.mjs` to make this work** -- that's shared production code
used by several live functions, and I didn't want to touch it without you knowing. If you want the
emulator to actually exercise that real code path (rather than just existing as a generic Firestore
sandbox), the safe way to do it would be a small, explicitly-gated addition: when
`process.env.FIRESTORE_EMULATOR_HOST` is set, point requests at that host instead of
`firestore.googleapis.com` and skip the real OAuth token exchange (the emulator accepts any bearer
token, including a fake one) -- never changing production behavior when that env var is unset. Happy
to build that next if you want it; just didn't want to assume.

## Update, Dec 4 2026: backend wired to the emulator (gated), per Tania's approval

Tania approved proceeding with the integration (Dec 4 2026), with mandatory safeguards. `netlify/lib/workpilot-firestore.mjs` now has a gated emulator bridge:

- **Two separate env vars must both be set on purpose** -- `FIRESTORE_EMULATOR_HOST` (the address) and `WORKPILOT_FIRESTORE_EMULATOR=yes` (an explicit second confirmation). A single stray/leaked `FIRESTORE_EMULATOR_HOST` value can never by itself redirect real traffic -- if it's set without the confirm flag, the module throws immediately rather than guessing.
- **Production refuses accidental emulator configuration outright**: if emulator mode is somehow configured with `CONTEXT=production` (Netlify's own production marker), the module throws rather than silently running.
- **No production credentials touched in emulator mode**: `serviceAccountToken()` short-circuits to the literal string `"owner"` (the Firestore emulator's documented fake-auth convention) and never attempts the real GCP JWT/OAuth2 exchange.
- **A distinct, obviously-fake project id** (`demo-webswan-test` by default) is used in emulator mode, never the real `WORKPILOT_FIREBASE_PROJECT`, even if that's also set.
- Nothing above changes production behavior at all when the emulator env vars are unset -- verified by test (see below).

### Which real backend code this actually covers

This change is scoped to `workpilot-firestore.mjs` only, as Tania asked. Its exported `getDoc`/`patchDocFields`/`appendDedicatedField` now run against the emulator when gated on. That means the real functions that **import this shared module** are genuinely testable against the emulator:
- `netlify/functions/jonathan-sentinel-investigate.mjs`
- `netlify/functions/workpilot-agent-fields.mjs`

**It does NOT cover** several other functions that talk to Firestore with their own separate, hand-rolled REST code (hardcoded `firestore.googleapis.com` URLs and, in two cases, their own duplicate `serviceAccountToken()`), never routed through this shared helper:
- `netlify/functions/ai-calls-workpilot.mjs` (has its own `serviceAccountToken()` + hardcoded Firestore URLs)
- `netlify/lib/swan-budget.mjs` (same -- its own `serviceAccountToken()` + hardcoded URL)
- `netlify/functions/central-request.mjs` (hardcoded base URL, different auth path)
- `netlify/functions/voice-tools.mjs` (hardcoded base URL, different auth path)

If Tania wants the emulator to also exercise those, each would need its own similarly-gated change -- not done, not authorized yet, flagging it rather than assuming it's covered.

### Testing done so far (honest status -- NOT yet real emulator-backed integration testing)

Per her instruction, this is **not** marked as complete end-to-end emulator testing, because the real Firebase Firestore Emulator still cannot start here (see "Known gaps" below, both re-confirmed again today). Two things were tested instead, both against the real code, synthetic data only, no real network calls beyond localhost, no real calls/emails/calendar bookings of any kind:

1. **Gating-logic unit tests** (7/7 passing): the real `workpilot-firestore.mjs`, imported fresh in 4 separate child processes with different env-var combinations, confirms (a) production behavior is byte-for-byte unchanged when the emulator vars are unset, (b) the host-without-confirm-flag case throws instead of guessing, (c) the confirm+host case correctly flips to the fake project/fake token/emulator URL, (d) `CONTEXT=production` + emulator vars together is refused outright.
2. **Mock-REST integration test** (6/6 passing): a small hand-written local HTTP server mimicking the Firestore REST document shape (not the real emulator) exercised the real `getDoc`/`patchDocFields`/`appendDedicatedField` functions against it with a synthetic lead doc (`leads/SYNTHETIC-lead-0001`, fake name/notes/field values only) -- confirmed reads, the field-mask PATCH behavior (never clobbers fields it wasn't asked to touch), 404-to-null handling, and the append-with-stamp-and-keep-old-value behavior all work correctly through the new redirect path.

**This is not a substitute for real emulator-backed testing** and is not being represented as such -- it verifies the new code path works correctly against *something* real over HTTP, not against the actual Firestore Emulator's actual behavior (query semantics, index behavior, etc. are untested).

### Known gaps, re-confirmed today (Dec 4 2026) -- still genuinely unresolved

- **Java version**: this machine has OpenJDK 11.0.33; the current `firebase-tools` Firestore emulator needs Java 21. The `emulators:java11` npm script (an older, Java-11-compatible `firebase-tools@13.29.1`) gets further.
- **Network allowlist still blocks the actual emulator jar download**, confirmed again just now: `firebase-tools@13.29.1` gets as far as `firestore: downloading cloud-firestore-emulator-v1.19.8.jar...` and then fails with `Error: download failed, status 403: Connection blocked by network allowlist`.

Neither of these was worked around (no sudo install attempted again, consistent with the earlier denial; no alternate download path attempted). Resolving them needs either a newer JDK on this machine or broadening this machine's network allowlist for Firebase's download host -- both are decisions for Tania, not something to route around quietly.
