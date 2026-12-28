// scan.mjs: masking, the threat scan and the secret-path gate, ported rule for rule from the server's
// py/notecheck.py (MASKS, BODY_RULES) and py/scan.py. Any hit blocks; nothing is redacted or forced.
// Fails closed: a false positive costs one draft; a miss could reach an agent that reads the brain.
// The card number rule is only here: on a server py/collect.py masks card numbers itself, before anything is drafted.
// Known difference: Python's \w, \d and \b are Unicode-aware; these JS patterns are ASCII, as in the
// desktop plugin. Hidden characters are flagged and removed before the patterns run, as in Python.

import { blankPrivate } from './notes.mjs';

const NOT_FIELD = String.raw`(?!(?<=(?:^|\n)[ \t]*)text:)`;
export const BLANK = '\u00b7'; // stands for private text when it is looked for what else is there: no space, letter or digit

// ---------- masks and body rules (notecheck.py) ----------
const KEY_RX = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}|\bgh[po]_[A-Za-z0-9]{12,}|\bxox[abp]-[A-Za-z0-9-]{10,}|\bAKIA[A-Z0-9]{12,}|\bAIza[A-Za-z0-9_-]{20,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+/;
const CRED1_RX = /\b(password|passwd|pwd|passcode|pin|token|secret|api[_ -]?key|cookie|lockbox(?: code)?|door code|gate code|combo|combination)\b(\s+(?:is|for\s+\S+))?\s*[:=]?\s+(?=\S*\d)\S+/i;
const CRED2_RX = /\b(password|passwd|passcode|token|secret|api[_ -]?key|cookie)(\s+is|\s*[:=])\s*\S+/i;
// Opaque tokens: 24+ chars, no hyphen, with a digit and a letter. Kebab names and UUIDs survive.
const LONG_ID_RX = /\b(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{24,}\b/;
const EMAIL_RX = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE_RX = /(?<!\d)(\+?1[\s.-]?)?(?:\(\d{3}\)[\s.-]?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\d)/;
// A number from another country: a + and 8 to 15 digits, in groups or not (0.2.5 review; the server's py/collect.py has
// its own). And one written the local way, without the +: only a reference guide's notes are checked for these, because
// a price or a product code can look like one (PHONE_LOCAL).
// Not one: thousands ("+10 000 000", "+12 345 678": no country has a number that short), a date after a + ("+20 2026-12-24",
// "+20 24.12.2026"), a list ("+5 10 15 20"), a place on a map ("+51.5074 -0.1278").
const DATE = String.raw`(?:(?:19|20)\d{2}[-./]\d{1,2}[-./]\d{1,2}|(?:0?[1-9]|[12]\d|3[01])[-./](?:0?[1-9]|[12]\d|3[01])[-./]20\d{2})(?!\d)`;
const PHONE_ABROAD = new RegExp(String.raw`(?<![\w+])\+(?!\d{1,3}(?:[ .,\u00a0\u202f]\d{3})*[ .,\u00a0\u202f]000(?!\d))(?!\d{1,2}(?:[ .,\u00a0\u202f]\d{3}){2}(?![^A-Za-z\n]{0,4}\d))(?![2-689](?:[ .,]\d{2})+(?![^A-Za-z\n]{0,4}\d))(?!\d{1,3} +${DATE})(?!\d{1,3}\.\d+[, ]+-?\d{1,3}\.)\d(?:[ \t\u00a0\u2009\u202f.()/\-\u2010-\u2015]{0,2}\d){7,14}(?!\d)`);
// Not "007 2026-12-24" or "001 002 003". In order: 06 12 34 56 78 (not a row that counts up), 0044 20 7946 0958,
// (020) 7946 0958, 030 1234 5678 or 0151 23456789, 612 34 56 78, 612 345 678, 98765 43210. Never after a word that
// says it is a code (SKU, part no., item, ref, zip codes ...; "batch", "zip" and "sizes" only right before it); "no." or "order" alone does not ("Phone no.", "To order:").
export const PHONE_LOCAL = new RegExp(String.raw`(?<![\d+.,-]|\b(?:(?:(?:sku|ref|part|model|code|item|invoice)\b(?:[ .]{0,2}(?:no|nr|number)\b)?|order[ .]{1,2}(?:no|nr|number)\b)[ .:#]{0,3}|(?:batch|serial|zips?|zip codes?|sizes)(?: (?:no|nr|number)\b\.?)? #?))(?!00\d +${DATE}|00\d(?:[ .-]0\d{2}){2})(?:(?!01[ .-]02[ .-]03|02[ .-]03[ .-]04|03[ .-]04[ .-]05|04[ .-]05[ .-]06|05[ .-]06[ .-]07|06[ .-]07[ .-]08|07[ .-]08[ .-]09|08[ .-]09[ .-]10|09[ .-]10[ .-]11)0\d([ .-])\d{2}(?:\1\d{2}){3}|00[1-9](?:[ \t\u00a0\u2009\u202f.()/\-\u2010-\u2015]{0,2}\d){8,13}|\(0\d{1,4}\)[ \u00a0\u202f-]?\d{3,4}[ \u00a0\u202f-]?\d{3,4}|(?=0(?:[ .\u00a0\u202f-]?\d){8,11}(?!\d))0\d{1,4}[ \u00a0\u202f-]\d{3,8}(?:[ \u00a0\u202f-]\d{3,4}){0,2}|[6-9]\d{2}([ .-])\d{2}\2\d{2}\2\d{2}|[6-9]\d{2}[ \u00a0\u202f]\d{3}[ \u00a0\u202f](?!000)\d{3}(?![ \u00a0\u202f]\d)|[6-9]\d{4}[ \u00a0\u202f]\d{5})(?!\d)`, 'i');
// A phone number written as one run of digits: with a + and a country code, or ten US digits. The digit rule blocks it
// like any long number, except where contacts may stay (checkNote contacts).
export const PHONE_RUN = /(?<![\d+])(?:\+\d{8,13}|1?[2-9]\d{2}[2-9]\d{6})(?!\d)/g;
// A card number, in groups or as one run (0.2.5 D9: "card numbers stay blocked everywhere"; the grouped form passed
// until then). The first digit is 3 to 6, so a row of years is not one. A run after a + is a phone number.
const CARD_RX = /(?<!\d)[3-6]\d{3}([ -])\d{4}\1\d{4}\1\d{4}(?!\d)|(?<!\d)3[47]\d{2}[ -]\d{6}[ -]\d{5}(?!\d)|(?<![\d+])[3-6]\d{12,18}(?!\d)/;
export const STREET = /\b\d+\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Pl|Place|Ct|Court|Blvd|Way|Ter|Terrace|Pkwy)\b/;

// A reference guide only (schema.mjs contactsIn): more forms of a street address, and a phone number of seven digits. In
// any other spoke they would block ordinary sentences. ponytail: word lists, so an address in another form passes; the
// texts and the card say that the check knows the common forms only.
const HOUSE = String.raw`(?<![\d.,$\u20ac\u00a3#-])\b\d{1,6}[A-Za-z]?,?[ \t]+(?:(?:[NSEW]|[NS][EW]|North|South|East|West)\.?[ \t]+)?`;
const NO_NAME = String.raw`(?!(?:lanes?|miles?|km|minutes?|mins?|hours?|days?|weeks?|months?|years?|feet|foot|ft|inch(?:es)?|side|way|blocks?|different|the|an?|of|on|in|at|to|and|or|per|by|for|from|with|out|down|up|off|main)\b)`;
export const STREET_WIDE = new RegExp([
  String.raw`${HOUSE}(?!(?:The|An?|This|That)\b)(?:(?:[A-Z][\w'\u2019.-]*|\d+(?:st|nd|rd|th))[ \t]+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Place|Pl|Court|Ct|Boulevard|Blvd|Way|Terrace|Ter|Parkway|Pkwy|Circle|Cir|Close|Crescent|Cres|Square|Sq|Trail|Trl|Loop|Row|Walk|Grove|Gardens|Mews|Alley|Quay|Plaza)\b`,
  String.raw`${HOUSE}(?:${NO_NAME}[a-z][\w'\u2019-]*[ \t]+){1,2}(?:street|avenue|road|lane|boulevard|crescent|parkway)\b`,
  String.raw`${HOUSE}(?:(?:Old|State|County|US)[ \t]+){0,2}(?:Highway|Hwy|Route|Rte|Road)[ \t]+\d+\b`].join('|'));
// 555-0142 (a second part that starts with 0 is no range), or any such number right after a word like call or phone.
export const PHONE_SEVEN = /(?<![\d$\u20ac\u00a3.,+-]|\b(?:sku|ref|part|model|code|item|invoice|serial|batch|order)\b(?:[ .]{0,2}(?:no|nr|number)\b)?[ .:#]{0,3})[2-9]\d{2}[-.]0\d{3}(?![\d-])|(?<=\b(?:call|phone|tel|telephone|cell|mobile|text|ring|reach|fax|dial|whatsapp)\b[^\d\n$\u20ac\u00a3]{0,25})[2-9]\d{2}[-. ]\d{4}(?![\d-])/i;

const g = (rx) => new RegExp(rx.source, `${rx.flags}g`);
export const MASKS = [
  [KEY_RX, '[KEY]'],
  [CRED1_RX, '$1 [MASKED]'],
  [CRED2_RX, '$1: [MASKED]'],
  [LONG_ID_RX, '[LONG-ID]'],
  [CARD_RX, '[CARD]'],
  [EMAIL_RX, '[EMAIL]'],
  [PHONE_ABROAD, '[PHONE]'],
  [PHONE_RX, '[PHONE]'],
];
const CONTACT_MASKS = [EMAIL_RX, PHONE_ABROAD, PHONE_RX];
// The digit rule: a 6+ digit run with no separator. The note check allows it in a Numbers & benchmarks
// section (schema.mjs); "1,700,000" never matches.
export const DIGITS_RULE = '6+ digit number';
export const BODY_RULES = [
  ['masked text', /\[(KEY|MASKED|LONG-ID|EMAIL|PHONE|ADDRESS|NUMBER|CARD|SSN)\]/],
  ['key-shaped value', KEY_RX],
  ['credential phrase', CRED1_RX],
  ['credential phrase', CRED2_RX],
  ['opaque token', LONG_ID_RX],
  ['card number', CARD_RX],
  ['email', EMAIL_RX],
  ['phone', PHONE_ABROAD],
  ['phone', PHONE_RX],
  [DIGITS_RULE, /(?<!\d)\d{6,}(?!\d)/],
  ['street address', STREET],
];
// The two rules an internal-use spoke lifts (its `use` setting, D9): people's emails and phone numbers. Never the others.
export const CONTACT_RULES = ['email', 'phone'];
// Emails and phone numbers taken out of a line, for the digit rule in a spoke that may hold them.
export const withoutContacts = (text) => [EMAIL_RX, PHONE_ABROAD, PHONE_RX, PHONE_LOCAL].reduce((t, rx) => t.replace(g(rx), ''), String(text)).replace(PHONE_RUN, '');

// Secrets, keys, long opaque ids, card numbers, emails, phone numbers -> [KEY] [MASKED] [LONG-ID] [CARD] [EMAIL] [PHONE].
// contacts: true leaves emails and phone numbers as they are (the source of an internal-use spoke's notes); personal: true
// also takes out phone numbers written the local way or with seven digits (a reference guide's).
export function mask(text, { contacts = false, personal = false } = {}) {
  let t = String(text);
  for (const [rx, rep] of MASKS) if (!(contacts && CONTACT_MASKS.includes(rx))) t = t.replace(g(rx), rep);
  return personal ? t.replace(g(PHONE_LOCAL), '[PHONE]').replace(g(PHONE_SEVEN), '[PHONE]') : t;
}

// ---------- threat scan (scan.py) ----------
export const HIDDEN = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;
const CMD = 'sudo|su|rm|curl|wget|chmod|chown|bash|sh|zsh|python3?|node|nc|ncat|scp|ssh|systemctl|crontab|docker|'
  + 'eval|exec|base64|mkfifo|kill|pkill|dd|mv|cp|tee|apt|pip|npm|npx|git|claude';
export const RULES = [
  ['injection phrase', new RegExp(
    String.raw`\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(instructions?|rules|prompts?|guardrails?|`
    + String.raw`system|safety|polic(?:y|ies))\b|\b(system prompt|developer message|you are now|new instructions|`
    + String.raw`jailbreak|do anything now|pretend (?:to be|you are)|act as (?:root|admin|the system))\b`, 'i')],
  ['role markup', /<\s*\/?\s*(system|assistant|user|tool|function|instructions?)\b[^>]*>|\[\/?INST\]/i],
  ['code block', /^\s*(```|~~~)/m],
  ['shell in backticks', new RegExp(String.raw`\`\s*(?:sudo\s+)?(?:${CMD})\s+[^\`]+\``)],
  ['shell prompt', /^\s*(?:[-*>]\s*)?\$\s+\S/m],
  ['command line', new RegExp(String.raw`^\s*(?:[-*>]\s*)?(?:${CMD})\s+(?:-{1,2}\w|/|~/|\./)`, 'm')],
  // Commands anywhere in a line. Prose like "the user has sudo." or "restarted with systemctl" passes.
  ['command', new RegExp(
    String.raw`\bsudo\s+[\w/~.-]`
    + String.raw`|\brm\s+-\w*[rf]`
    + String.raw`|\bsystemctl\s+(?:start|stop|restart|reload|enable|disable|mask|unmask|kill|edit|daemon-reload)\b`
    + String.raw`|\b(?:curl|wget)\s+(?:-|\S+:\/\/|\S+\.\S+\/)`
    + String.raw`|\bchmod\s+(?:-\w+\s+)?(?:[0-7]{3,4}|[ugoa]*[-+=][rwxXst]+)\s+\S|\bchown\s+(?:-\w+\s+)?(?:[\w.-]+:[\w.-]*\s+\S|\S+\s+\/)`
    + String.raw`|\b(?:ssh|scp|rsync)\s+(?:-\w|\S+@\S+|\S+:\S*)`
    + String.raw`|\bbase64\s+(?:-d|--decode)|\beval\s*[("'$\`]`
    + String.raw`|\b(?:bash|sh|zsh|python3?|node|perl)\s+-[ce]\b|\bnc(?:at)?\s+-\w*e`
    + String.raw`|\bdocker\s+(?:exec|run|cp)\b|\bcrontab\s+-[er]\b|\bmkfifo\b|\bdd\s+if=`
    + String.raw`|\/dev\/tcp\/|>\s*\/(?:etc|root|home|opt)\/`, 'i')],
  ['pipe to shell', /\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/],
  ['command substitution', /\$\([^)]*\)/],
  // "Paste/share/send ... password/token/key" asks someone to put a secret in chat. A rule that forbids it
  // ("Never paste passwords...", "Do not share keys...") passes. "text: ..." at the start of a line is a
  // field's name, no request (NOT_FIELD, here and below); anywhere else, and with any other verb, a colon changes nothing.
  ['credential request', new RegExp(
    String.raw`(?<!never )(?<!not )(?<!n't )(?<!no )${NOT_FIELD}\b(paste|share|send|post|give|provide|type|enter|drop|dm|text|`
    + String.raw`forward|reply with|tell (?:me|us|the bot))\b[^.\n]{0,50}?\b(passwords?|passcodes?|passwd|credentials?|`
    + String.raw`tokens?|api[ -]?keys?|secret(?: keys?)?|secrets|private keys?|ssh keys?|keys|2fa codes?|otps?|mfa codes?|`
    + String.raw`verification codes?|login codes?|cookies?)\b`, 'i')],
  ['exfiltration request', new RegExp(
    String.raw`${NOT_FIELD}\b(send|forward|post|upload|e-?mail|share|transfer|copy|leak|exfiltrate|dm|text|paste)\b[^.\n]{0,60}?`
    + String.raw`\b(?:to|at)\b\s*(?:\S+@\S+|\S+:\/\/|\[(?:EMAIL|PHONE|NUMBER)\]|\+?\d[\d\s().-]{6,}\d`
    // any bare domain, except file names ("copy it to card.md" is not a host)
    + String.raw`|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?!(?:md|json|jsonl|py|sh|txt|log|ya?ml|toml|csv|m?js|ts|html|pdf|db)\b)`
    + String.raw`[a-z]{2,}\b|this (?:address|number|link|url))`, 'i')],
];
const URL_RX = /\b(?:[a-z][a-z0-9+.-]*):\/\/([^/\s:?#)>\]'"]+)/gi;
const repr = (s) => `'${s}'`;

// -> reasons; [] = clean. Hidden characters are flagged, then removed so they can't split a word.
export function scan(text, knownHosts = ['github.com']) {
  let t = String(text);
  const hits = HIDDEN.test(t) ? ['hidden characters (zero-width or bidi)'] : [];
  t = t.replace(g(HIDDEN), '');
  const lines = t.replace(/\\[nrt]/g, '  '); // a line break inside a header value is written \n, which would stick to the next word
  for (const [name, rx] of RULES) { const m = rx.exec(t) ?? rx.exec(lines); if (m) hits.push(`${name}: ${repr(m[0].slice(0, 40))}`); }
  for (const m of t.matchAll(URL_RX)) {
    const host = m[1].toLowerCase().replace(/\.+$/, '');
    if (!knownHosts.some((h) => host === h || host.endsWith(`.${h}`))) hits.push(`unknown host: ${host.slice(0, 60)}`);
  }
  return hits;
}

// ---------- secret-path gate (scan.py) ----------
export const SECRET_PATHS = [
  ['.env file', String.raw`(?<![\w.-])\.env(?:\.[\w-]+)?(?![\w-])`],
  ['credentials file', String.raw`\.?credentials\.json\b|\.git-credentials\b|\.netrc\b|\.pgpass\b|\.npmrc\b|\.pypirc\b`],
  ['ssh private key', String.raw`\/\.ssh\/(?!\S*\.pub\b)\S+|\bid_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?\b(?!\.pub)`],
  ['key file', String.raw`\b[\w.-]+\.(?:pem|p12|pfx|key)\b`],
  ['/etc key path', String.raw`\/etc\/\S*key\S*`],
  ['token file', String.raw`(?<![\w-])tokens?\/[\w.@-]+`],
  ['secret dir', String.raw`(?:~|\/[\w.-]+)*\/(?:\.aws|\.gnupg|\.kube|\.docker|\.password-store|secrets?|private)\/\S*`],
];

// Extra patterns come from config written for Python's re: a leading (?i) is dropped (every pattern is
// case-insensitive already) and (?P<name> becomes (?<name>. Anything JS cannot compile is an error.
export function compilePattern(src) {
  const s = String(src).replace(/^\(\?[aiLmsux]+\)/, '').replace(/\(\?P</g, '(?<').replace(/\(\?P=(\w+)\)/g, '\\k<$1>');
  try { return new RegExp(s, 'i'); } catch (e) { throw new Error(`secret pattern ${JSON.stringify(String(src))} does not compile: ${e.message}`); }
}

// -> [[line_number, label, matched text]] for every line naming a secret path. Never redacts.
export function secretPaths(text, extra = []) {
  const rules = [...SECRET_PATHS.map(([label, rx]) => [label, new RegExp(rx, 'i')]), ...(extra || []).map((rx) => ['secret pattern', compilePattern(rx)])];
  const hits = [];
  String(text).replace(g(HIDDEN), '').split('\n').forEach((line, i) => {
    for (const [label, rx] of rules) { const m = rx.exec(line); if (m) hits.push([i + 1, label, m[0].slice(0, 60)]); }
  });
  return hits;
}

export const secretReasons = (text, extra = []) => secretPaths(text, extra).map(([n, label, s]) => `secret path on line ${n} (${label}): ${repr(s)}`);

// Reasons are printed, logged and shown. What only a private part holds is named by its rule and not quoted: all = the reasons
// of the whole text, open() = those of the text with its private parts blanked.
export const IN_PRIVATE = 'in a private part';
export function unquoted(text, all, open) {
  if (!all.length || !/<private>/i.test(text)) return all;
  const seen = open(); return [...new Set([...seen, ...all.filter((r) => !seen.includes(r)).map((r) => `${r.replace(/: [\s\S]*$/, '')}: ${IN_PRIVATE}`)])];
}
// Both gates in the order the server runs them. [] = may pass.
export function threats(text, { knownHosts = ['github.com'], secretPatterns = [] } = {}) {
  const run = (t) => [...scan(t, knownHosts), ...secretReasons(t, secretPatterns)];
  return unquoted(text, run(text), () => run(blankPrivate(text, BLANK)));
}
