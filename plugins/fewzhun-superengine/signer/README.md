# Fewzhun signer

The signer is the part of signed approvals that runs OFF the box. It holds what the box must never hold: the Telegram bot token, the approver lists it trusts (Telegram users, and GitHub logins), its own read-only GitHub token, and the install's Ed25519 private key. The box only sends cards and verifies what comes back (`references/signed-approvals.md`). It is the one trust root: notes, GitHub merges, owner setting changes and vouched imports all count only as statements this signer signed.

Two signers speak the same protocol. Pick one per install:
- **n8n** (`n8n-signer.workflow.json`): approvers tap buttons in Telegram.
- **Local signer** (`local-signer.mjs`): runs on a computer the installer's team controls; a person decides at its terminal prompt.

Neither ever runs on the box. Nothing here holds a credential: keys and tokens go into the signer's own settings.

## Who sets it up

The installer's team, per client, on the signer side: the keys, the request token, the signer's approver list (the Telegram user ids, and the GitHub logins whose merges count), its GitHub read token and the Telegram chat. Then the team puts the install's `approvals.signing` (public key, install name, `signer_url`, `token_file`) in the box's first config, which `install.sh --config` copies in. After that the client never types anything: owner setting changes come to the signer as cards (`fewzhun config propose`). The approver lists live ONLY in the signer: the box's own `approvals.approvers` does not decide who may approve once signing is required. To change who may approve, the team edits the signer's settings.

## Protocol

Every call carries `Authorization: Bearer <request token>` (one token per install).

- `POST <signer_url>/card` with `{ install, kind, note_id, note_sha?, text, nonce }` -> `{ card_id, epoch, existing? }`.
  - `kind`: `note` (default), `config_change` (an owner setting change), `vouch` (a list of imported notes), `build` (an initial build or import, one approval) or `guard_override` (0.2.4: the owner lets one call the guard blocked run once; see "One-time guard approvals" below for where it works).
  - `text` is the FULL text: the whole note with line endings LF (private parts included), or the change or vouch text. The signer computes the version itself (sha256 of the text, LF, no BOM) and signs THAT. A `note_sha` from the box must equal it, and a note's frontmatter `id` must equal `note_id`, or the card is refused (400) and nothing is shown.
  - The person sees only what the signer makes from that text. The local signer: `Note: <id> (version <first 12 of the sha>)`, then the text. n8n (0.2.5): one Telegram message in plain words, the codes in one small last line; a text that does not have exactly the shape the box writes is shown as it came, and one too long for a message comes whole in messages before the card. After the tap the buttons go and the card says who decided, and when. On a note card every `<private>...</private>` part shows as `[private part hidden]`. Every other card is shown whole (0.2.5): it is a setting change, a list, a build or a command, and a hidden part of it would still take effect once approved. A box from 0.2.5 also writes each `<` in a value on those cards as `\u003c`, so a signer that has not been updated cannot hide any of it either.
  - An open card for the same install, kind, id and version is never posted twice: the signer answers with that card (`existing: true`).
  - Cards expire after `card_days` (default 7). A tap on an expired card records nothing; the box offers it once more.
  - 401 unknown install or token, 400 a bad card, 429 too many open cards (`max_pending`, default 100).
- `GET <signer_url>/approvals?install=<name>&since=<n>` -> `{ statements: [{ stmt, sig }] with seq > n, next, epoch }`.
- `POST <signer_url>/github` with `{ install, pr, nonce }` -> `{ signed: [note ids], skipped: [{ file?, reason }] }`. The signer reads the PR from the GitHub API with its own token. If it is merged by a login on its own GitHub approver list, it signs each `.md` note as merged (`channel: github`). A merge is signed once.
- `POST <signer_url>/alert` with `{ install, text }` -> `{ ok }`. The box's 15-minute loop sends one line when it fails; the signer shows it to the approvers (n8n: the install's chat; local: its terminal).

A statement is `{ v: 1, kind, install, note_id, note_sha, decision, approver_id, approver_name, channel, nonce, card_id, issued_at, epoch, seq }`. `epoch` is the signer store's id: a new store (a re-imported workflow, a restored database, a local signer started on a new state file) gets a new one, and the box then reads from the start again. `seq` counts 1, 2, 3 per install within an epoch; the box uses it to order two decisions on one version and to see a statement missing from its cache. The signature is Ed25519 over the statement as JSON with its keys sorted (UTF-8), base64. Details: `references/shared-format.md`.

## 1. Keys (on the team's computer)

Type this in your own terminal; the guard refuses it to Claude while the plugin is on.

```
node signer/keygen.mjs --install <install name> [--id k1]
```

It prints three things and writes no file:
1. the public key and the `approvals.signing` settings for the box (safe to share);
2. the request token: goes on the box (its `token_file`) AND in the signer (the local signer reads the token; n8n holds only its sha256, `token_sha256`, which keygen prints too);
3. the private key: goes ONLY in the signer. Never on the box, never in a chat, never in git.

It also prints the key's fingerprint; `fewzhun approvals verify` on the box prints the same one, plus `owner settings sha256` and the owner settings themselves, when the right key is installed.

Changing keys: list the new public key next to the old one (a setting change through the signer), move the signer to the new private key, and keep the old public key listed. A statement only verifies with a listed key, so dropping the old key takes every rule it signed out of force. The box keeps the last good rule files when that happens and alerts, but nothing new is in force until the key is listed again.

## 2a. n8n

No n8n server setting is needed (no environment variable, no restart): the values live in the workflow, and the Code nodes sign with n8n's built-in WebCrypto (Ed25519).

1. Import `n8n-signer.workflow.json` (Workflows, Import from file). It has no credentials inside.
2. Open the **Signer config** node (the Code node every trigger runs through) and fill in the block between `YOUR VALUES BELOW` and `END OF YOUR VALUES`, one entry per install:
   ```js
   const SIGNER = {
     "<install>": {
       "token_sha256": "<request token sha256, from keygen>",
       "chat_id": "<Telegram chat id the cards go to>",
       "approvers": [{ "id": "<Telegram user id>", "name": "<name>" }],
       "public_key_b64": "<ed25519_public_key_b64 from keygen>",
       "card_days": 7,
       "max_pending": 100,
       "github": null
     }
   };
   ```
   - `<install>`: the install name given to keygen (the box's `approvals.signing.install`).
   - `token_sha256`: keygen prints it next to the request token. Only the hash goes here; the token itself goes on the box.
   - `approvers` (and `github.approvers`) are the signer's own lists: only these people can approve for that install, whatever the box says.
   - `public_key_b64`: the public half (keygen's `ed25519_public_key_b64`). The private key is NOT written here (step 5).
   - `github` is optional: `{ "repo": "<owner>/<name>", "token": "<read-only GitHub token>", "approvers": [{ "login": "<GitHub login>", "name": "<name>" }] }`. Without it a merge is never signed.
3. Pick the Telegram credential on the five Telegram nodes (Send card text, Send buttons, Answer tap, Mark card, Send alert) and the Telegram trigger (Telegram taps). Create it once in n8n (Credentials, Telegram API, your bot's token) and name it, for example, `Telegram account`. Use a bot that nothing else polls (Telegram gives each bot's updates to one listener).
4. Activate the workflow. The box's `signer_url` is `https://<your n8n host>/webhook/fewzhun` (the production webhook URL, without `/card`).
5. Put the private key in, once per install, from the team's computer. Write the body to a file only you can read (not on a command line), send it, then delete the file:
   ```
   {"install": "<install>", "private_key_pkcs8_b64": "<private key from keygen>"}
   ```
   `curl -sS -X POST https://<your n8n host>/webhook/fewzhun/setup -H "Authorization: Bearer <request token>" -H "Content-Type: application/json" --data @<that file>` answers `{ "ok": true, "install": ..., "fingerprint": ... }`; the fingerprint equals keygen's. The key is stored only when it is the private half of the install's `public_key_b64` (else 400, nothing stored), so the request token alone cannot swap it. To change keys, set the new `public_key_b64` in the Signer config and send the new private key the same way. Until a key is in, cards are refused (503).
6. Test from the box: `fewzhun approvals send --channel telegram --id <a draft>`, tap Approve, then `fewzhun approvals pull`.

Where the private key lives: only in the workflow's static data (`keys.<install>`), never in a node's settings or a node's output. The Signer config node passes each request on without it, and the workflow saves no execution (settings: successful, failed and manual runs `none`/off, no progress saved), so a run's request token, card text or setup key is never kept in n8n's execution list. Static data is stored in n8n's database with the workflow, so who can export this workflow or read that database can read the key: keep both to the installer's team. To debug a run, turn saving on for a moment with a TEST key only, then off again.

How it keeps state: n8n's workflow static data holds the key, the open cards (each with the text the person sees, private parts of a note hidden, until it is answered), the signed statements and the epoch. n8n saves static data only for production runs of an active workflow, so test with the workflow active, not with "Test workflow" (the setup step too). The GitHub node reads with `this.helpers.httpRequest` (or `fetch` where n8n gives the Code node one).

Known limits:
- Two runs at the same moment can overwrite each other's static data, so a card or a tap can be lost. The box offers an unanswered card again after `card_days`. Fine at a few approvals a day; for more, move the store to a database node.
- Statements are never pruned from static data.

### Updating a live signer

A signer that is already serving an install is changed IN PLACE. Never import `n8n-signer.workflow.json` again over a live signer, and never replace the live workflow with a fresh copy: the workflow's static data holds every install's private key, the open cards, the signed statements and the epoch. A re-import starts with empty static data, so every key has to be sent again (step 5), every open card is lost, and each box sees a new epoch and reads from the start.

This list brings a live workflow of any older version up to 0.2.5. Do every step, whatever version it is on now: a signer from before 0.2.4 lacks the kind `guard_override` (one-time guard approvals), one from before 0.2.0 also lacks `build` (the one approval for an initial build or import), and one from before 0.2.5 shows cards as raw text that does not change after a tap, hides `<private>` text on every card, not only on notes, lets Telegram read `_`, `*` and backticks as formatting (Telegram then refuses the card, or drops the characters), never posts a stored card again that Telegram had refused, and asks a second time about a card whose answer came while the box waited.

**Update every box first.** A box still on 0.2.3 does not know the kind `guard_override`: after one guard decision for its install, it refuses every later pull ("a key change, or a damaged cache"), its rules stop updating, and on a server so do approved notes. This also happens to a box rolled back to 0.2.3. Updating that box cures it; nothing is lost. On a server, updating means running `install.sh` again from the new version.

1. Print the new code of the **Store card** and **Sign decision** nodes, in your own terminal (the guard refuses it to Claude while the plugin is on): `node signer/print-node.mjs "Store card"`, then `node signer/print-node.mjs "Sign decision"`, from the plugin folder.
2. Open each of the two nodes in the live workflow (Code nodes), select all of its code and paste the printed code over it. They hold no value of an install: keys, tokens, chat ids and approvers are in **Signer config** and in the workflow's static data, and both stay as they are.
3. In each of the three nodes that send text (**Send card text**, **Send buttons**, **Send alert**), under Additional Fields add **Parse Mode** and set it to **HTML**, and replace the Text field (as an expression) with the line below. In **Send buttons** also set the two button texts, as expressions, to `{{ $('Store card').first().json.yes }}` and `{{ $('Store card').first().json.no }}`, and turn on **Disable WebPage Preview**.
   - Send card text and Send alert: `{{ $json.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }}`
   - Send buttons: `{{ $('Store card').first().json.last }}`
4. Add three nodes (0.2.5). The easy way: import `n8n-signer.workflow.json` as a separate workflow that is never activated, copy **Long card?**, **Mark it?** and **Mark card** from there and paste them into the live one; pick the Telegram credential on **Mark card**; delete the separate import. Then wire them:
   - Card ok? (true) to **Long card?**; Long card? (true) to Send card text, (false) to Send buttons. Take off the old line from Card ok? to Send card text.
   - Sign decision to **Mark it?**, next to its line to Answer tap, with Mark it? lower on the canvas (n8n runs the upper one first); Mark it? (true) to **Mark card**.
   - In the settings of Answer tap and Mark card, **On Error** is **Continue**: the answer is signed by then, and a Telegram error must not stop the run.
   The time on a decided card is in the workflow's own time zone (Workflow settings, Timezone).
5. Save, and publish the change if your n8n asks for it (an active workflow keeps running its last published version until then). The keys, cards, statements and epoch are untouched.
6. Check from a local install on 0.2.5 that uses this signer: ask Claude to run ``touch -c .claude/revxl/fewzhun.json # _a_ *b* `c` <private>`` there. The guard blocks it and gives a sha; if it is not blocked, the guard is off, and the command changed nothing but the file's date. Run `fewzhun guard allow-once <sha>`: the card arrives headed "Allow one blocked command?", with the whole command on it, every `_`, `*`, backtick and `<` included. Tap Reject: the buttons go, the card says "Rejected by" with your name, and nothing runs. On a server where Claude is not root no allow-once is offered, so check instead that any draft's card still arrives and signs. `fewzhun approvals verify` still prints the same key fingerprint.

The code is the same as in this folder's `n8n-signer.workflow.json`; do not import that file. Until a signer knows the kind it answers 400 to a `guard_override` card, and the box says the signer has not been updated for one-time guard approvals yet.

The local signer needs no edit: update the plugin copy it runs from and start it again with the same `--state` file.

### One-time guard approvals (0.2.4): where they work

- A local install with signed approvals: yes, once its signer has the change above.
- A server: only when Claude runs as root there, and both the server's installed `fewzhun` copy (re-run `install.sh` from 0.2.4) and the signer are updated. In a normal server session Claude is not root: the guard cannot read the install config (`brain.json` is readable by root and the `fbx` group only), so it records no blocked call and offers no allow-once. That is unchanged from 0.2.3, and no permission is loosened to change it.

## 2b. Local signer

On a computer the team controls, with the private key and the token each in a file only they can read:

```
node signer/local-signer.mjs --install <name> --key-file <private key file> --token-file <token file> \
     --approver-id <your id> --approver-name "<your name>" [--port 8799] [--host 127.0.0.1] [--state <file>] \
     [--card-days 7] [--github <file>]
```

Each card that arrives is printed with an approve / reject / skip prompt. Decisions come only from that terminal, typed by a person: it refuses to start with piped or redirected input, so no program can answer for them, and nothing over HTTP can approve. `--github <file>` holds `{ "repo": "<owner>/<name>", "token_file": "<file with a read-only GitHub token>", "approvers": [{ "login": "<GitHub login>", "name": "<name>" }] }`. The box must reach the port: on a tailnet, use `--host <this computer's tailnet IP>` and `signer_url: "http://<that IP>:8799"`. Signed statements are kept in `--state` (default `./fewzhun-signer-<install>.jsonl`), and the open cards and the epoch in `<state>.cards.json`, so a restart keeps both. Always start it with the same `--state` file.

## Files

- `sign.mjs`: the one signing function (`signStatement`), `newKeyPair`, and `bindCard` (the version and the text a person sees, made from the full text). Used by the local signer, keygen and the tests; the n8n Code nodes carry the same lines.
- `print-node.mjs`: prints one Code node of the template, for updating a live signer.
- `keygen.mjs`, `local-signer.mjs`, `n8n-signer.workflow.json`: above.
