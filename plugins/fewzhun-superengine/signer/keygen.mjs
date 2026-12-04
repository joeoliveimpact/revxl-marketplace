#!/usr/bin/env node
// keygen.mjs: makes one install's signing key pair and request token, and PRINTS them. It writes no
// file. Run it on the owner's own computer, never on the box:
//   node signer/keygen.mjs --install <name> [--id <key id>]
// The public key goes into the box's first config (the installer's team puts it there); the private key and the
// token go into the signer (n8n: Signer config + setup webhook, or the local signer's files). The private
// key never goes on the box. Node 20+, standard library only.
import crypto from 'node:crypto';
import { newKeyPair } from './sign.mjs';
import { keyFingerprint } from '../core/signed.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const install = arg('install');
const id = arg('id', `k${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`);
if (!install || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(install) || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)) {
  process.stderr.write('usage: node signer/keygen.mjs --install <name> [--id <key id>]   (names: letters, digits, - and _)\n');
  process.exit(2);
}
const k = newKeyPair();
const token = crypto.randomBytes(24).toString('base64url');
process.stdout.write(`Fewzhun signing keys for install "${install}" (key ${id}, fingerprint ${keyFingerprint(k.publicKeyB64)}).

1. FOR THE BOX (public, safe to share). Put it in the box's first config (install.sh --config); later key changes go through the signer (fewzhun config propose):
   approvals.signing = { "required": true, "install": "${install}", "public_keys": [{ "id": "${id}", "ed25519_public_key_b64": "${k.publicKeyB64}" }], "signer_url": "<your signer address>", "token_file": "<file on the box holding the request token>" }

2. REQUEST TOKEN (lets the box ask for cards and read statements; it cannot sign). Put it in the
   box's token_file, and in the local signer's token file (n8n's Signer config takes only its sha256):
   ${token}
   token_sha256: ${crypto.createHash('sha256').update(token).digest('hex')}

3. PRIVATE KEY (SECRET). Only in the signer: n8n's setup webhook (once, signer/README.md 2a step 5),
   or the local signer's key file. Never on the box, never in a chat, never in git:
   ${k.privateKeyB64}
`);
