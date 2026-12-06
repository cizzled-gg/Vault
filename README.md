# Vault

A private, **client-side encrypted** vault that runs as a plain static website (GitHub Pages, Cloudflare Pages, or a folder
served from your phone). There is no server and no sign-in. You prove who you are with **layers of identification**
(passphrase → date of birth → favourite colour → tap pattern → …), and those answers *are* the encryption key.

> **v1.2 status:** unlock, 78 built-in vault types + your own custom types, editor, search, folders, TOTP, generator, health report,
> 11 themes, multi-database sync, backups, offline use, **re-keying**, and **template mode**: this repository is generic, and
> everything personal lives in your own Firebase / Cloudflare accounts and one GitHub secret (`VAULT_PROFILE`).
> See [Not built yet](#not-built-yet).

## Using this as a template

The repo contains **no personal data**. Your vault's "shape" (a random salt, which layer types you chose, your database URLs) is
kept in a GitHub **secret** called `VAULT_PROFILE`, and a workflow injects it when it builds your site. Anyone can click
**Use this template**, follow the steps below, and get their own vault on their own accounts. Nothing is shared between copies.

> **Honest note:** `VAULT_PROFILE` is *not confidential*. The deployed page has to serve it to every visitor, so anyone can read it from
> your site. The secret keeps it **out of the repository** (so the repo stays a clean template and your config isn't in git history),
> not out of sight. That's fine: it holds no answers and no data. Your protection is your answers, never this file.
> (If you're the template's owner: tick **Settings → General → Template repository** so others get the green *Use this template* button.)

---

## How it protects you (and what it can't)

```
answers ──► normalise ──► scrypt (64 MiB, memory-hard) ──► HKDF ─┬─► vault id   (where the ciphertext lives)
                                                                 └─► AES-256-GCM key
```

* The **identification layers are real cryptography**, not a login screen. Every answer feeds the key. A wrong answer anywhere
  derives a different id and simply finds *nothing*. The page never says which layer was wrong.
* The databases only ever hold **padded, compressed, AES-256-GCM ciphertext** under a 64-hex id that only your answers can derive.
  Nothing in the repo, the page, or the databases identifies you or reveals sizes or contents.
* The site is **public and inspectable** by design. It contains no secrets. Reading the code gives an attacker nothing.
* **No third-party code**: no CDN scripts, no analytics, no fonts, no cookies. A strict Content-Security-Policy pins what runs and
  where it may connect. A **code fingerprint** on the unlock screen changes if any file is altered.
* Revisions are authenticated (a replayed or relabelled old record is rejected); every save keeps the previous copy; edits made
  on several devices are **merged**, never overwritten; deletes propagate.

**Be honest about the limits**

* **Your passphrase carries the weight.** A date of birth is ~14 bits; a colour from a list is ~4 bits; a 5-tap pattern ~17 bits.
  They stop casual guessing but add little if the database ever leaks. Use a passphrase of **6–7 random words or more**
  (the wizard can suggest one). If a database leaks, an attacker can attack the ciphertext offline; scrypt makes each guess expensive,
  but it cannot rescue a guessable passphrase.
* **There is no recovery.** Forget the answers, lose the vault. Keep the passphrase on paper somewhere safe.
* A static page **cannot rate-limit** guesses. The "wait after 3 failures" timer is only a speed bump for a person at your keyboard.
* Compromised device (malware, keylogger, hostile browser extension) beats everything. Keep your devices clean.
* Public databases can be **spammed with junk** by strangers (rules can only check shape, not identity). That can't expose or delete
  your data (deletes are blocked, junk is ignored and healed over), but it can use up free-tier quota. Set a budget alert.

---

## Setup after you clone (about 15 minutes)

You need: a GitHub account, a Google account (Firebase, free tier). Cloudflare is optional (a second storage).

### 1 · Get your own copy

On GitHub click **Use this template → Create a new repository** (a **public** repo is fine and needed for free Pages on most plans;
it contains nothing personal). Or fork it. Keep the default branch name `main`.

### 2 · Make a database (Firebase, free tier)

1. [console.firebase.google.com](https://console.firebase.google.com) → *Add project* (turn Analytics off).
2. *Build → Realtime Database → Create database* (any region, start in locked mode).
3. Open the **Rules** tab, paste the contents of `firebase/database.rules.json`, **Publish**.
4. Copy the database URL (ends in `firebaseio.com` or `firebasedatabase.app`). You'll paste it into the wizard.

**You don't need a service-account key** for any of this: the page uses locked-down public rules and everything stored is ciphertext.

### 3 · (Optional) A second, independent copy

Every save is written to all storages, so a second one means an outage or leak at one provider can't lose you. Pick any:

* **A second Firebase project**: repeat step 2.
* **Cloud Firestore**: rules in `firebase/firestore.rules`; the wizard asks for project id + web API key; fine for vaults under ~350 KB.
* **Cloudflare Worker + KV** (the free plan is plenty):
  1. `npx wrangler kv namespace create VAULT` and note the namespace **id** (or create it in the dashboard: *Workers & Pages → KV*).
  2. Create an API token (*My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" template*, plus *Workers KV Storage: Edit*)
     and note your **Account ID** (right side of the *Workers & Pages* overview).
  3. In your repo add the secrets/variables in the table below, then run **Actions → Deploy Cloudflare Worker (optional) → Run workflow**.
  4. Your Worker URL (`https://vault-store.<you>.workers.dev`) goes into the wizard as an *HTTP* storage.
  Prefer the command line? Edit `cloudflare/wrangler.toml` locally (KV id, `ALLOWED_ORIGINS`) and run `npx wrangler deploy` from `cloudflare/`.

### 4 · Turn on GitHub Pages (from Actions)

Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**. Then **Actions → Deploy vault → Run workflow**
(it also runs on every push to `main`). Your site appears at `https://<you>.github.io/<repo>/`. The run's summary shows the **code fingerprint**.

At this point there's no `VAULT_PROFILE` yet, so the site is in **setup mode** and shows the setup wizard.

### 5 · Create your vault and store the profile secret

Open your site → **Create my vault**. Choose layers, set and confirm the answers, add your database URL(s), pick the key-stretching
strength (**Balanced** is fine; try *Test speed* on your slowest phone). The wizard ends with a one-line **profile** and a *Copy profile* button.

Then: repo → **Settings → Secrets and variables → Actions → New repository secret** → name **`VAULT_PROFILE`**, paste, save.
Run **Deploy vault** again. Now **any device** that opens the site goes straight to unlock, and the Content-Security-Policy is
**pinned to exactly your database hosts** (no wildcards). The unlock screen still allows *Import profile* if you ever need it.

### 6 · Note your code fingerprint

Write down the short fingerprint on the unlock screen (the deploy summary prints the same value). If the page ever shows a different one
and you didn't deploy, treat the hosting account as compromised. `node tools/fingerprint.mjs` re-checks the repo files.

---

## Secrets and variables reference

Set under **Settings → Secrets and variables → Actions** (*Secrets* tab for secrets, *Variables* tab for variables).

| Name | Kind | Needed for | Where to get it |
|---|---|---|---|
| `VAULT_PROFILE` | secret | your personalised site (**required** after the wizard) | wizard → *Copy profile*, or *Settings → Data → Copy profile* |
| `CLOUDFLARE_API_TOKEN` | secret | Worker deploy (optional) | Cloudflare → My Profile → API Tokens (Workers Scripts: Edit, Workers KV Storage: Edit) |
| `CLOUDFLARE_ACCOUNT_ID` | secret | Worker deploy (optional) | Cloudflare → Workers & Pages overview |
| `CLOUDFLARE_KV_NAMESPACE_ID` | variable | Worker deploy (optional) | `npx wrangler kv namespace create VAULT` |
| `ALLOWED_ORIGINS` | variable | Worker deploy (optional) | your site origin, e.g. `https://you.github.io` (no path, no trailing slash; comma-separate several) |
| `FIREBASE_SERVICE_ACCOUNT` | secret | *Publish Firebase rules* workflow (optional, untested) | Firebase → Project settings → Service accounts → Generate key (paste the whole JSON) |
| `FIREBASE_PROJECT_ID` | variable | same | Firebase → Project settings |

You never *need* the last two rows: pasting the rules in the console (step 2) does the same job without any secret.

If your host mangles the JSON (quotes, newlines), store the profile base64-encoded as `VAULT_PROFILE_B64` and the build accepts that too
(`base64 -w0 profile.json` on Linux/Termux).

## Alternative: Cloudflare Pages instead of GitHub Pages

*Workers & Pages → Create → Pages → Connect to Git* → pick your repo, then:

* **Build command:** `node tools/build.mjs`   **Build output directory:** `dist`
* **Environment variables** (Settings → Variables and secrets): `NODE_VERSION` = `22`, and `VAULT_PROFILE` = your profile (type **Secret**).

`_headers` is copied into `dist` so Cloudflare adds the hardened response headers. After changing `VAULT_PROFILE`, trigger a new deployment.
Remember to add your `*.pages.dev` origin to `ALLOWED_ORIGINS` if you use the Worker.

## Run it on your own phone or PC (no hosting)

Termux (`pkg install git nodejs python`), Windows (Node + Python) or anything with Node:

```
git clone https://github.com/<you>/<repo>.git && cd <repo>
# save your profile JSON as profile.json (it's gitignored), then:
node tools/build.mjs            # builds ./dist with your profile injected and the CSP pinned
cd dist && python3 -m http.server 8080      # Windows: py -m http.server 8080
```

Open `http://localhost:8080` (`localhost` counts as a secure context, which the crypto needs). Without a `profile.json` you
get setup mode, or just use **Import profile** on the welcome screen. It's stored in the browser on that device.

## Changing things later

* **Added or changed a storage, or re-keyed?** Copy the new profile (*Settings → Storage* or *Data → Copy profile*), update the
  `VAULT_PROFILE` secret, re-run **Deploy vault**.
* **Not using GitHub Actions?** The wizard also offers a ready-made `js/config.js` (under *Not using GitHub Actions?*). Drop it in
  place of the repo's one, run `node tools/pin-csp.mjs` to pin the CSP to your hosts, and deploy the folder however you like.
  (That puts your profile in the repo, which is fine for a private repo but defeats template mode.)
* **Custom domain** for a database or Worker: it must appear in `connect-src`. Pinning derives it from your profile automatically.
* **Pull upstream improvements** into your copy: add the template as a remote and merge, or re-copy the changed files. Your secrets
  and vault are untouched because none of them are in the repo.

---

## If files get deleted on a phone or PC

The code holds no secrets, so just re-download the repo from GitHub. Your data lives in the databases (and optionally a sealed
backup). Open the page, enter your answers, and it pulls everything back. You can also restore a **sealed backup file**:
unlock screen → *More → Restore from backup file*.

> Don't commit sealed backups to a **public** repo: they'd be a permanent target for offline guessing you can never revoke.
> Keep them in a private place (cloud drive, email to yourself, USB).

`node tools/vaultctl.mjs pull rtdb <db-url> <vault-id>` / `push …` backs up and restores the sealed record from Termux or Windows
(vault id: *Settings → Data*).

## Changing your answers (re-key)

*Settings → Security → Change answers / layers.* You confirm your **current** answers, choose a new set of layers, set and confirm
the new answers, and the whole vault is re-encrypted under a fresh salt and key, then saved to every storage. The old copy keeps
working until you press **Retire the old copy**, which overwrites it with an unreadable record. Do that only after your other
devices have the new profile (the screen gives you the new profile JSON: update the `VAULT_PROFILE` secret and redeploy; on each other device use *More → Forget profile* and
*Settings → Data → Wipe this device's copy*). Downloaded backup files made before the change still open with the *old* answers, so
delete them.

## Custom types

*Settings → Types → New type.* Name it, pick an icon and category, and add fields of any kind (text, hidden, link, phone, date,
number, multi-line, PIN, 2FA code, pick-from-list). You can also start from any built-in type and tweak it.

## Everyday use

`/` search · `n` new item · `Esc` back. Secrets are masked, revealed briefly, copied with **auto-clearing clipboard**.
Auto-lock on idle and when the tab/app is hidden. Look and security preferences live **inside** the encrypted vault and follow you
across devices. Import CSV from KeePassXC / Bitwarden / Chrome; export CSV (plain text! delete it after use).

## Develop / test

```
node --test tests/*.test.mjs                                  # crypto (RFC vectors), model, storage, worker, rules
NODE_PATH=/opt/npm-tools/node_modules node tests/e2e.cjs     # real-browser end-to-end (needs playwright)
node tools/fingerprint.mjs                                    # code fingerprint of the repo files
node tools/build.mjs                                          # build ./dist (reads VAULT_PROFILE or profile.json)
```

## Licence

No licence file is included. If you publish this as a template, add one (MIT or Apache-2.0 are the usual choices) so others know
they may reuse it.

## Not built yet

Bulk actions (multi-select move/delete), drag-and-drop ordering, an import path for KeePass `.kdbx` files (CSV works today),
and end-to-end shared vaults between different people. Ideas welcome.
