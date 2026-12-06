# Get your own private vault from this template

This repository is a **template for a personal password and secrets vault** that runs as a plain static website. There is no server
to run and no account to sign in to. You prove who you are with a few **layers of identification** (for example a passphrase, a date,
a colour and a tap pattern), and those answers are the encryption key. Everything is encrypted **in your browser** before it is stored.

You get your own copy, on your own free accounts. Nothing is shared with the template's author or with anyone else who uses it.

**You will need:** a GitHub account, a Google account (for Firebase, free tier), and about 15 minutes.
Cloudflare is optional and only adds a second storage.

---

## What is private and what is public

| | What it contains | Who can see it |
|---|---|---|
| **Your vault data** (passwords, notes, 2FA secrets) | Everything you store | Stored only as **AES-256-GCM ciphertext** in your databases. Unreadable without your answers. |
| **Your answers** (passphrase, date, colour…) | The key to everything | **Never stored anywhere.** Held in memory while you unlock, then cleared. |
| **Your profile** | A random salt, the layer types, optional prompts, database URLs | **Public.** The page must load it to show the unlock screen. It holds no answers and no data. |
| **This repository** | Generic code, no personal data | Public, and safe to be. |

Your profile lives in a GitHub **secret** called `VAULT_PROFILE`, which a workflow injects when it builds your site. That keeps it out of
your repository, so the repo stays a clean template. It does **not** hide it from visitors to your site, and it doesn't need to.

**Inspecting the page, the repo or the network traffic gives nobody your data or any admin access.** The Firebase and Cloudflare
credentials used to *deploy* are GitHub secrets that never reach the website, and the app itself needs no service-account key.

---

## Quick start

### 1. Copy the template

Click **Use this template → Create a new repository**. (A public repo is fine: it contains nothing personal.) Keep the branch name `main`.

### 2. Create a Firebase Realtime Database

1. [console.firebase.google.com](https://console.firebase.google.com) → **Add project** (Analytics off).
2. **Build → Realtime Database → Create database** (any region, *locked mode*).
3. Open the **Rules** tab, paste the contents of [`firebase/database.rules.json`](firebase/database.rules.json), and **Publish**.
4. Copy the database URL (it ends in `firebaseio.com` or `firebasedatabase.app`). You'll need it in step 5.

> The rules are what protect the database: no listing, no deleting, and every record must sit under a 64-hex id that only your answers can
> derive. Do not skip them.

### 3. (Optional, recommended) Add a second storage

Every save is written to **all** storages, so a second one protects you if one provider has an outage or a leak. Choose any:

* **A second Firebase project**: repeat step 2.
* **Cloud Firestore**: rules in [`firebase/firestore.rules`](firebase/firestore.rules). The wizard asks for the project id and web API key. Fine for vaults under about 350 KB.
* **Cloudflare Worker + KV** (free plan is plenty):
  1. Create a KV namespace: `npx wrangler kv namespace create VAULT`, and note its **id**.
  2. Create an API token with *Workers Scripts: Edit* and *Workers KV Storage: Edit*, and note your **Account ID**.
  3. In your repo, add the secrets and variables from the [table below](#secrets-and-variables).
  4. **Actions → Deploy Cloudflare Worker (optional) → Run workflow.**
  5. Your Worker URL (`https://vault-store.<you>.workers.dev`) is entered in the wizard as an *HTTP* storage.

### 4. Turn on GitHub Pages

Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
Then **Actions → Deploy vault → Run workflow**. Your site appears at `https://<you>.github.io/<repo>/`.

Until you add your profile (next step), the site is in **setup mode** and shows the setup wizard.

### 5. Create your vault

Open your site → **Create my vault**.

* Pick your layers and set the answers. **Use a long random passphrase (6–7 random words or more).** It carries the real strength; see [Be honest about the limits](#be-honest-about-the-limits).
* Add your database URL(s).
* Choose key-stretching strength. *Balanced* is fine; use *Test speed* on your slowest device.

The wizard ends by showing your **profile** as one line of JSON, with a **Copy profile** button.

### 6. Save the profile as a secret and redeploy

Repo → **Settings → Secrets and variables → Actions → New repository secret**
Name: **`VAULT_PROFILE`**  ·  Value: the copied profile  → save.

Run **Deploy vault** again. From now on every device that opens your site goes straight to unlock, and the site's Content-Security-Policy is
**pinned to exactly your database hosts**.

### 7. Write down your code fingerprint

The unlock screen shows a short code fingerprint, and the deploy run's summary prints the same value. Note it. If the page ever shows a
different one and you did not deploy, someone has changed the code, so treat your hosting account as compromised.

---

## Secrets and variables

Set under **Settings → Secrets and variables → Actions** (*Secrets* tab for secrets, *Variables* tab for variables).

| Name | Kind | Needed for | Where to get it |
|---|---|---|---|
| `VAULT_PROFILE` | secret | Your personalised site (**required** after step 5) | Setup wizard → *Copy profile*, or *Settings → Data → Copy profile* |
| `CLOUDFLARE_API_TOKEN` | secret | Worker deploy (optional) | Cloudflare → My Profile → API Tokens |
| `CLOUDFLARE_ACCOUNT_ID` | secret | Worker deploy (optional) | Cloudflare → Workers & Pages overview |
| `CLOUDFLARE_KV_NAMESPACE_ID` | variable | Worker deploy (optional) | `npx wrangler kv namespace create VAULT` |
| `ALLOWED_ORIGINS` | variable | Worker deploy (optional) | Your site origin, e.g. `https://you.github.io` (no path, no trailing slash; comma-separate several) |
| `FIREBASE_SERVICE_ACCOUNT` | secret | "Publish Firebase rules" workflow (optional, experimental) | Firebase → Project settings → Service accounts → Generate key |
| `FIREBASE_PROJECT_ID` | variable | same | Firebase → Project settings |

You never *need* the last two: pasting the rules in the Firebase console (step 2) does the same job without any secret.
If your host mangles the JSON, store it base64-encoded as `VAULT_PROFILE_B64` instead (`base64 -w0 profile.json`).

---

## Other ways to host it

**Cloudflare Pages:** *Workers & Pages → Create → Pages → Connect to Git*, choose your repo, then
build command `node tools/build.mjs`, output directory `dist`, and environment variables `NODE_VERSION=22` and `VAULT_PROFILE` (type *Secret*).
Add your `*.pages.dev` address to `ALLOWED_ORIGINS` if you use the Worker.

**On your own phone or PC (no hosting):** with Node and Python installed (Termux: `pkg install git nodejs python`):

```
git clone https://github.com/<you>/<repo>.git && cd <repo>
# save your profile JSON as profile.json (it is gitignored), then:
node tools/build.mjs                      # builds ./dist with your profile injected
cd dist && python3 -m http.server 8080    # Windows: py -m http.server 8080
```

Open `http://localhost:8080`. Or skip the build and use **Import profile** on the welcome screen.

---

## Everyday use

* **Search** with `/`, **new item** with `n`, **back** with `Esc`.
* 78 built-in vault types in 9 categories (logins, cards, banks, Wi-Fi, API keys, crypto seeds, IDs, servers and more), plus **your own custom types**.
* Secrets are masked, revealed briefly, and copied with an **auto-clearing clipboard**. Auto-lock on idle and when the tab is hidden.
* Built-in **2FA code** generator (TOTP), password generator and **health report** (weak, reused, old and expiring items).
* Import CSV from KeePassXC, Bitwarden or Chrome; export CSV (it is plain text, so delete it after use).
* 11 themes and many appearance options. Preferences are stored *inside* the encrypted vault and follow you across devices.
* Works offline. Edits made on several devices are **merged**, not overwritten.

## Changing things later

* **Changed answers or layers** (*Settings → Security → Change answers / layers*), **or added a storage?** Copy the new profile, update the `VAULT_PROFILE` secret, re-run **Deploy vault**.
  After a re-key, press **Retire the old copy** only once your other devices have the new profile.
* **Deleted the site files from a device?** Re-download the repo. Your data lives in the databases, so open the site and enter your answers.
* **Sealed backup:** *Settings → Data* downloads an encrypted backup file. Restore it from the unlock screen (*More → Restore from backup file*).
  Keep backups somewhere private. Do not commit them to a public repo.
* **Updating the template code:** add the template as a git remote and merge, or copy over the changed files. Your secrets and your data are not in the repo, so nothing of yours is affected.

---

## Be honest about the limits

* **Your passphrase carries the weight.** A date of birth is about 14 bits and a colour from a list about 4, so extra layers help against casual guessing but add little if a database ever leaks. A passphrase of **6–7 random words or more** is what makes offline guessing impractical.
* **There is no recovery.** Forget the answers and the vault is gone. Keep your passphrase on paper somewhere safe.
* **A static site cannot rate-limit guessing.** The "wait after 3 failures" delay is only a speed bump for someone at your keyboard. Slow key-stretching (scrypt) is the real cost to an attacker.
* **A compromised device beats everything:** malware, a keylogger or a hostile browser extension can read what you type. Keep your devices clean.
* **Public databases can be spammed with junk** by strangers. That cannot expose or delete your real data, but it can use up free-tier quota. Set a budget alert in Firebase.
* **The profile is not confidential** (see the table at the top). Layer prompts such as "Favourite colour" are visible to anyone who opens the page. Use the wizard's *stealth* option to show only "Layer 1, Layer 2…".
* **This has not had an independent security audit.** It uses only the browser's built-in Web Crypto plus a self-contained, test-vector-verified scrypt, and has no third-party code. Still, review it yourself before trusting it with anything critical.
* The GitHub Actions workflows are provided as-is. The "Publish Firebase rules" workflow in particular is optional and experimental.

## Questions

**Can the template's author, GitHub, Firebase or Cloudflare read my data?** They can store and serve the ciphertext, but they cannot decrypt it. The key exists only in your browser while you are unlocked.

**Do I need a Firebase service-account key?** No. The app uses locked-down public rules and only ever stores ciphertext. If you hold such a key for other reasons, store it *inside* the vault.

**Why is my profile public if it is "secret"?** The deployed page has to load it. The secret exists so the *repository* stays generic and reusable, not to hide the profile from visitors.

**Can I use this with more than one vault or person?** Each profile defines one vault. Several people can each use their own copy of the template. Sharing one vault between people is not supported.

**Is a licence included?** Check the repository's `LICENSE` file. If there is none, ask the repository owner before reusing the code.
