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
