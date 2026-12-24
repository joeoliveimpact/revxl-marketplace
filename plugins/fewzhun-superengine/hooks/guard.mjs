// guard.mjs: the PreToolUse tripwire behind hooks/approvals-guard.mjs. Its job: Claude never records,
// forges or rewrites an approval itself, never changes Fewzhun's own state, config, code or generated
// rule files, and never reads a secret it holds; only a person's own answer approves (the question box,
// Telegram, the pane, a merged PR, a signer off the box). It sees only Claude's own tool calls; it
// cannot stop a program running as the same user (or root) outside them (references/approvals.md).
//
// Installs it finds: env FEWZHUN_CONFIG / FEWZHUN_BOX_CONFIG, the workspace config walking up from the
// session folder, /etc/fewzhun/brain.json and the 0.1.0 /etc/fewzhun-box/brain.json, and this user's
// local data folder (<data>/workspaces). None of them: only ~/.config/revxl/fewzhun/lookups/ (writes)
// and that folder's reader token (reads too) are guarded (bareCheck); everything else is silent.
//
// Two modes (Joe's ruling 12.02: narrow it):
//   NARROW (every install found has signed approvals required, or only the local data folder or a
//   config that does not load or cannot be read was found): protects only
//     - Fewzhun's own state: in each install's work folder approvals/ (log, signed cache, open
//       requests, owner items, sent cards, verify, pane keys), rules/ (manifest, backups), status/
//       (promoted log, loop status), promote-undo/, lookups/ (the search lookup log hooks read) and
//       jev-shadow.jsonl; ~/.config/revxl/fewzhun/lookups/ (that log with no readable config); a local
//       install's whole <data>/workspaces; the Telegram taps and sent files;
//     - the config files (each one found, a new .claude/revxl/fewzhun.json anywhere, except a first one the Write
//       tool creates with safe keys only: firstConfig);
//     - the generated rule files (every configured output, its .generated.md, every manifest entry,
//       and fewzhun-*.md in a claude-rules folder);
//     - the plugin's own core/, adapters/, hooks/, cli/, lib/, signer/, viewer/ and py/ (and a server's wrappers),
//       and its scripts/ and server/ (WRITE_DIRS: the same, except that a plain read, a cp out of them and the
//       skills' report run, python "<plugin>/scripts/report_to_joe.py" draft|send|skip|--selftest, may name them);
//   against writes, and the token files it names (approvals.signing / github / telegram token_file)
//   against reads too. A shell command that names one of them is denied unless it only reads (cat,
//   head, grep, ...); a secret is denied even then. Everything else passes: git, npm, builds, other
//   plugins' commands (desktop Fewzhun's scripts/fewzhun.mjs), reads, `&& echo $?`.
//   STRICT (an install without signed approvals: a local workspace, or a server before its signer):
//   the narrow checks, plus the whole work folder named in any shell command (reads too), bare state
//   file names and plugin module paths in commands and scripts, and a variable next to a Fewzhun path
//   fragment (fewzhun, revxl, pane-key, the workspace's id) in a command that is not a read.
// Both modes:
//   - Read-only tools (Read, Glob, Grep, NotebookRead, LS) pass, except on a token file (or Grep over
//     a folder that holds one).
//   - AskUserQuestion with `answers` already in its input is denied (an answer must come from a person).
//   - Fewzhun's own CLI runs only in the exact shapes the skills use (ALLOWED below): plain words (a \ is plain
//     under the PowerShell tool),
//     `sudo -n` at most in front, the program exactly `node <plugin>/cli/fewzhun.mjs` (node bare,
//     /usr/bin/node, /usr/local/bin/node or this Node, or a plain variable set to that path earlier in the
//     command: inlineVars), bare `fewzhun` / `fewzhun-box` or the server's /usr/local/bin wrappers. A
//     segment that names the CLI so that it runs (namesCli: the name or cli/fewzhun.mjs followed by a
//     subcommand or a $ word, or a bin/ or cli/ fewzhun program; never the name or a path as mere text)
//     under any other program is denied, known wrapper or not (env, doas, su -c, setsid, xargs, find
//     -exec, ...), unless that program only takes it as text (NON_RUNNING: grep, which, git, ...) and
//     is not made to run it (git -c alias/pager/..., man -P, a pipe into a shell: runsGiven, pipeWhy). No
//     command naming the CLI may hold NODE_OPTIONS / NODE_PATH text or set (anywhere in its text) FEWZHUN_*,
//     PATH, HOME, ENV, XDG_*, LOCALAPPDATA or a loader variable. $(...) and backtick bodies are judged too. `approvals
//     decide` and an owner-only `config set` are denied in any form. (A vouched import with --apply
//     only opens one list a person approves, like a note.)
//   - Claude's hooks stay on: a .claude/settings*.json write that sets disableAllHooks or
//     allowManagedHooksOnly, turns this
//     plugin off, drops its hooks or changes any `env` key (PATH too) is denied (exact keys of the file
//     as it would be), and so is the shell or script form; so is writing one of those variables into a
//     shell profile, setx or SetEnvironmentVariable. Any write to a managed-settings.json or a
//     managed-settings.d file is denied. A shell write is judged by its target (writeTargets: redirects,
//     tee, mv/rm, the cp/ln/install/rsync destination, dd of=, sed -i, PowerShell's writers, git
//     checkout/restore/apply, read from git -C's folder): one into .claude/settings*.json is denied, as is code
//     (python -c, node -e, a script) naming one with .claude; reads, diffs and copies out pass, and so does .vscode.
//   - sudo with -E / --preserve-env running node, python or the CLI (also behind env / nice / timeout, in
//     bash -c or xargs, or a program built at run time), and sudo with `env` or VAR=value for any program,
//     is denied (it hands the program this shell's NODE_OPTIONS and the like; Joe 12.04: narrowed from
//     every program), and so is sudo with a shell -c string holding $VAR, $(...)
//     or NODE_OPTIONS, and sudo with xargs or find -exec running Fewzhun's
//     CLI, a variable, a command substitution or the input as the program. On a server the loop (its
//     unit clears NODE_OPTIONS and NODE_PATH) is the trust path: it rewrites every generated rule file
//     every 15 minutes; a signed local install does the same at session start (hooks/session-rules.mjs).
//   - A config that does not load denies only calls that touch Fewzhun's paths (that file included:
//     the owner fixes it in their own editor); everything else passes.
//
// 0.2.3 (Joe 12.12, FEWZHUN-101): the owner-only setting guard.mode picks the rules. `strict` (any config found says
// so) is everything above, unchanged. `standard` (the default) blocks only four dangers, on every install:
//   1. recording an approval: the CLI's pane subcommands (decide; 0.2.4: add-pane), writing the approvals folder (log, requests, owner
//      items, pane keys, signed cache), status/ (promoted.jsonl counts like an approval unsigned) and promote-undo/, the Telegram taps / sent files, a token file (reads too) or the local signer,
//      also by a program handed a path inside them, and code (node -e, python -c, a script) naming the modules that
//      record one (RECORDERS);
//   2. changing owner-only settings: config files change only through the CLI (config set for safe keys, config propose);
//   3. disabling the guard: the installed plugin's code and hook registration, Claude's settings (hooks, the plugin,
//      env), managed settings, and Fewzhun's folders or config redirected by a variable (inline with the CLI, a profile,
//      setx, the registry, WMI);
//   4. wiping the brain: deleting or moving the work folder, the data folder, an approvals folder or a folder above them.
// Everything else passes: reads anywhere, ordinary CLI subcommands in any plain form, text that names commands (commit
// messages, files, heredocs), rule outputs and the rest of the work folder. Both modes: a blocked call can be allowed
// once by the owner (allowOnce: fewzhun guard allow-once, the person's own answer, sha-bound, 10 minutes, single use;
// 0.2.4: with signed approvals, the signer's signed guard_override statement instead).
// ponytail: text rules over shell and script text; an accident brake, not a wall against a program
// running as the same user. A script that builds every path piece at run time with no Fewzhun fragment
// in it is not seen (the documented limits: references/approvals.md, references/signed-approvals.md).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LEGACY_FILE, LOCAL_REL, SAFE_KEYS, SERVER_FILE, checkConfig, ownerOnlyKey, ownerView } from '../core/config.mjs';
import { dataDir, workDir } from '../core/engine.mjs';

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CODE_DIRS = ['core', 'adapters', 'hooks', 'cli', 'lib', 'signer', 'viewer', 'py'];
// Plugin code guarded like CODE_DIRS (codeWhy), except that the skills run scripts/report_to_joe.py by its path
// (reportRun) and a plain read or a cp out of them may name them, on any install.
export const WRITE_DIRS = ['scripts', 'server'];
export const READ_ONLY_TOOLS = ['Read', 'Glob', 'Grep', 'NotebookRead', 'LS'];
// The CLI subcommands a skill may run; none can record an approval. approvals, jev, config: these only.
// config propose only makes a card the owner approves (any key); loop pulls signed decisions and runs
// promote, rules and reindex; approvals retire only sends a card for an active rule.
export const ALLOWED = { search: 1, read: 1, spoke: 1, draft: 1, promote: 1, rules: 1, import: 1, label: 1, check: 1, engine: 1, status: 1, graph: 1, setup: 1, loop: 1,
  approvals: ['send', 'pull', 'pending', 'legacy', 'verify', 'retire', 'open'], jev: ['status', 'export', 'decline'], config: ['set', 'propose'], harvest: ['local'], guard: ['allow-once'] };
// Standard mode: modules whose functions record an approval or write an owner setting when imported (record,
// fromHook, applyChange, setConfig): named by code a program runs (node -e, python -c, a script), they are denied.
const RECORDERS = ['core/approvals.mjs', 'core/spoke.mjs', 'adapters/chat.mjs', 'adapters/pane.mjs'];
// Standard mode: programs that delete or move what they name (the wipe check; mv and the like: every path but the last).
const DELETERS = ['rm', 'rmdir', 'rd', 'del', 'erase', 'unlink', 'shred', 'remove-item', 'ri', 'trash', 'trash-put'];
const MOVERS = ['mv', 'move', 'move-item', 'mi', 'rename-item', 'ren', 'rni'];
// Names of the files a find -name ... -delete must not reach (the state, the config, the hooks, a request or item).
const STATE_FILES = ['approvals.jsonl', 'signed.jsonl', 'closed.jsonl', 'promoted.jsonl', 'telegram-sent.jsonl', 'verify.json', 'used.txt', 'x.sha256', 'x.json', 'fewzhun.json', 'hooks.json', 'guard.mjs', 'approvals-guard.mjs'];
// Programs that run code they are given besides OPAQUE's (npx tsx -e, ts-node -e, bunx).
const CODE_RUNNERS = ['npx', 'tsx', 'ts-node', 'bunx', 'pnpx', 'esno', 'vite-node', 'jiti'];
const STATE = ['approvals', 'rules', 'status', 'promote-undo', 'lookups', 'jev-shadow.jsonl']; // under an install's work folder
const STD_STATE = ['approvals', 'status', 'promote-undo'];
const WRAPPERS = ['/usr/local/bin/fewzhun', '/usr/local/bin/fewzhun-box'];
const NODES = ['/usr/bin/node', '/usr/local/bin/node'];
// Programs that only read: a protected (not secret) path may be named by these (no redirect, no $(...)).
const READERS = ['cat', 'head', 'tail', 'test', '[', 'ls', 'stat', 'wc', 'diff', 'grep', 'less', 'more', 'file', 'jq', 'sha256sum', 'md5sum', 'get-content', 'gc', 'test-path', 'select-string', 'type', 'findstr'];
// Programs that reach every file under a folder (a token file inside one is read too): always, or
// with a recursive flag / -exec.
const SWEEPERS = ['rg', 'tar', 'zip', '7z', 'rsync', 'scp', 'robocopy', 'xcopy', 'select-string', 'sls'];
const SWEEP_FLAG = { grep: /^-[a-z]*r/i, egrep: /^-[a-z]*r/i, fgrep: /^-[a-z]*r/i, cp: /^-[a-z]*[ra]|^--recursive$/i, 'copy-item': /^-recurse$/i, find: /^-(exec|execdir|ok)$/, findstr: /^\/[a-z]*s/i };
const SETTINGS_RX = /(^|\/)\.claude\/settings(\.[^/]*)?\.json$/;
const PROFILE_RX = /(^|\/)(\.bashrc|\.bash_profile|\.bash_login|\.profile|\.zshrc|\.zprofile|\.zshenv|environment|[a-z0-9._]*profile\.ps1)$/;
const SCRIPT_RX = /\.(mjs|cjs|js|ts|mts|cts|sh|bash|zsh|ps1|psm1|py|rb|pl|bat|cmd|php)$|(^|\/)(package\.json|makefile)$/;
const PLUGIN_KEY = 'fewzhun-superengine@';
const GUARD_HOOKS = ['approvals-guard.mjs', 'approval-answer.mjs'];
// 0.2.3 round 2 (EGM S-G5): removing a marketplace removes the plugins installed from it, this one's guard included.
const PLUGIN_OFF = /\bplugins?\s+(?:disable|uninstall|remove|rm)\b[^\n]*fewzhun-superengine|\bplugins?\s+marketplace\s+(?:remove|rm)\b/;
// 0.2.3 round 2 (premortem F2): the owner items and their history (an allow-once grant) are approval records too.
const FILE_NAMES = ['approvals.jsonl', 'signed.jsonl', 'telegram-sent.jsonl', 'jev-shadow.jsonl', 'promoted.jsonl', 'pane-keys', 'local-signer.mjs',
  'closed.jsonl', 'approvals/owner', 'approvals/guard', 'approvals/pending', 'approvals/state'];
// 0.2.3 round 2 (premortem F1, EGM M2): the names code may not hold, in code a program runs or a script written, both
// modes (codeTextWhy): the approval records (also as joined parts: 'approvals', 'approvals.jsonl').
const STATE_CODE = ['approvals.jsonl', 'signed.jsonl', 'closed.jsonl', 'promoted.jsonl', 'telegram-sent.jsonl', 'pane-keys', 'local-signer.mjs',
  'approvals/owner', 'approvals/guard', 'approvals/pending', 'approvals/state', 'promote-undo'];
// Code that starts other programs (so a command named in its text may run).
const SPAWN_RX = /subprocess|child_process|execsync|execfile|exec\(|spawn|os\.system|popen|start-process|shell\s*=\s*true|\bsystem\s*\(|invoke-expression|\biex\b|\$\(|`/;
// Programs that run a script file they are handed (its text is read and judged like code: codeTextWhy).
const SCRIPT_HOSTS = ['bash', 'sh', 'zsh', 'dash', 'ksh', 'pwsh', 'powershell', 'source', '.'];
// Programs that change who may read or write a folder (a config made unreadable runs the guard as strict: M4).
const PERM_PROGS = ['chmod', 'chown', 'chgrp', 'icacls', 'cacls', 'attrib', 'takeown', 'set-acl', 'setfacl', 'chattr'];
// Claude Desktop's installed plugins and their manifests (a plugin dropped there loses its hooks).
const RPM_RX = /(^|\/)claude\/rpm(\/|$)/;
const WEAK = ['fewzhun', 'revxl', 'pane-key'];
// Variables that change what Fewzhun's command line loads or where its data lives: set in the same
// command as the CLI (all of these), or for later sessions in a profile, settings env, setx (PERSIST).
// FEWZHUN_RUN_ID only names the lookup log's run (the CLI checks it): not one of these (premortem F6).
const PERSIST = 'node_options|node_path|fewzhun_(?!run_id\\b)[a-z0-9_]*|localappdata|xdg_data_home|ld_preload|ld_library_path|dyld_[a-z_]+|bash_env';
const RISKY = `${PERSIST}|path|home|userprofile|appdata|env|xdg_[a-z0-9_]*`;
const SETTERS = ['export', 'declare', 'typeset', 'set', 'setx', 'local', 'readonly'];
const PERSIST_TEXT = new RegExp(`\\b(?:${PERSIST})\\b\\W{0,3}\\s*[=:]|setx\\s+(?:${PERSIST})\\b|setenvironmentvariable\\W+(?:${PERSIST})\\b`);
// True when a segment sets one of the names (VAR=..., export VAR=..., $env:VAR = ..., setx VAR ...).
function setsVar(seg, names) {
  const rx = new RegExp(`^(?:\\$env:)?(?:${names})(=|$)`, 'i');
  return seg.words.some((x, i) => { const m = rx.exec(x.v); if (!m) return false; const prev = lower(seg.words[i - 1]?.v ?? ''); return m[1] === '=' ? true : SETTERS.includes(prev) || /^\$env:/i.test(x.v) && seg.words[i + 1]?.v.startsWith('='); })
    || /setenvironmentvariable\W+/i.test(seg.text) && new RegExp(`setenvironmentvariable\\W+(?:${names})\\b`, 'i').test(seg.text)
    // round G: the same text anywhere in the segment (a quoted string, git -c alias.x='!HOME=... fewzhun')
    || cliTexts(seg.text).some((t) => new RegExp(`(?:^|[^a-z0-9_.$/-])(?:${names})\\s*\\+?=(?!=)|(?:^|[\\x01'"\\x60(;&|\\n{!])\\s*(?:${SETTERS.join('|')})\\s+(?:-[a-z]+\\s+)*(?:${names})\\b`, 'i').test(t));
}
const CMD_KEY = /^(command|cmd|script|code|input)$/i;
const PATH_KEY = /(path|paths|file|files|source|destination|target|dir|directory|cwd)$/i;
const VAR_RX = /\$\{[^}]*\}|\$\([^)]*\)|\$env:[a-z_][a-z0-9_]*|\$[a-z_][a-z0-9_]*|\$[0-9@*#?!]|%[a-z_][a-z0-9_]*%|`[^`]*`/gi;
// A variable that can hold a path ($?, $!, $#, $$ and $- cannot).
const HAS_VAR = /\$[a-z_{(0-9@*]|`|%[a-z_][a-z0-9_]*%/i;
const REDIRECT = /^(?:[12]?>(?:&[12]|\/dev\/null)|<<-?(?:'\w+'|"\w+"|\w+))$/;
// $(date ...) in a redirect target (a dated file name: >> notes/pending-$(date +%F).txt) reads as plain text.
const DATE_SUB = /\$\(date(?:\s+[^()$`;|&<>'"\\]*)?\)/g;
// Claude's settings files by name, in any folder (my-settings.json is another file).
const SETTINGS_NAME = /(^|[^a-z0-9_.-])settings(\.local)?\.json(?![a-z0-9_-])/;
// The name with no folder (./ at most): from inside a .claude folder that is Claude's settings file.
const SETTINGS_BARE = /(^|[\s=:(,<>])(?:\.\/)*settings(\.local)?\.json(?![a-z0-9_-])/;
// xargs options whose value is the next word.
const XARGS_VALUE = /^-[adEILnPs]$|^--(?:arg-file|delimiter|eof|replace|max-lines|max-args|max-procs|max-chars|process-slot-var)$/;
// The two commands only the pane's own process runs: decide (a press) and, 0.2.4, add-pane (registering its key: a key
// Claude registered would look like the pane's; premortem 11, Joe 12.22.26). Claude asks a waiting pane card with approvals send.
const DECIDE = /approvals\W{0,8}(?:decide|add-pane)/;
const PANE_ONLY = { sub: 'approvals', next: ['decide', 'add-pane'] };
const PANE_WHY = 'it runs approvals decide or approvals add-pane, which only the pane\'s own program may run (a pane card that waits shows in fewzhun approvals pending; ask the owner with fewzhun approvals send --channel chat --id <its id>)';
// Fewzhun's CLI named so that it runs (fix round G; 0.2.2: never for the name or a path as mere text), in
// any reading of a text (quotes dropped, or kept as a word edge, \x01):
//   CLI_ARGS: fewzhun / fewzhun-box (.cmd, .exe, .ps1, a folder in front) or a bin/ or cli/
//             fewzhun(-box).mjs path, followed by one of its subcommands or a word built at run time ($X,
//             `...`, %X%; not after a comma: a list item), past -options at most (doas fewzhun rules, sh -c 'fewzhun rules',
//             Start-Process fewzhun -ArgumentList rules, ['fewzhun','rules']): it does nothing without one;
//   CLI_PATH: or a bin/ or cli/ fewzhun or fewzhun-box program with no .mjs (a 0.2.0 copy's bin/ one, the
//             server's wrappers, a link to one), anywhere.
// Text with none of these (pytest -k fewzhun, if "fewzhun" in k, a folder "Fewzhun Walk Test", "Fewzhun
// 0.2.2 ships ...", grep x cli/fewzhun.mjs) is only text. fewzhun-superengine, fewzhun.json, revxl/fewzhun/
// and scripts/fewzhun.mjs are other names.
const EDGE = String.raw`\s'"=;&|()\[\]\x60!{},:\x01`;
const CLI_WORD = String.raw`(?<![^${EDGE}])(?:[^${EDGE}]*\/)?fewzhun(?:-box)?(?:\.cmd|\.exe|\.ps1)?(?![a-z0-9_./-])`;
const CLI_MJS = String.raw`(?:bin|cli)\/fewzhun(?:-box)?\.mjs(?![a-z0-9_./-])`;
const CLI_SUBS = 'search|read|spoke|config|setup|draft|approvals|promote|rules|import|label|jev|engine|check|loop|sync|status|graph|harvest|graph-build|guard';
const CLI_ARGS = new RegExp(String.raw`(?:${CLI_WORD}|${CLI_MJS})(?=(?:[\s,\x01'"]+-[^\s,\x01'"]*)*(?:[\s,\x01'"]+(?:${CLI_SUBS})(?![a-z0-9_./-])|[\s\x01'"]+(?:\$[a-z_{(]|\x60|%[a-z_][a-z0-9_]*%)))`);
const CLI_PATH = /(?:bin|cli)\/fewzhun(?:-box)?(?:\.cmd|\.exe|\.ps1)?(?![a-z0-9_./-])/;
// The CLI's name or script as a word anywhere (no subcommand needed): a value a variable may get (inlineVars).
const CLI_NAMED = new RegExp(`${CLI_WORD}|${CLI_MJS}`);
// A value that is Fewzhun's CLI (FZ=".../cli/fewzhun.mjs"): written in where $FZ is used (inlineVars).
const CLI_VALUE = /^(?:[^'"$`]*[\\/])?fewzhun(?:-box)?(?:\.mjs|\.cmd|\.exe|\.ps1)?$/i;
// A shell's assignment (VAR=...) as a word of a text.
const ASSIGN = /(?:^|[\s\x01'"\x60;&|(!{])[a-z_][a-z0-9_]*=(?!=)/;
// git -c / --config-env keys whose value git runs as a command (an alias only when it starts with !).
const GIT_EXEC = /^(?:alias\..+|core\.(?:pager|editor|sshcommand|fsmonitor|hookspath)|.+\.textconv|diff\.external|sequence\.editor|credential\.helper|gpg\.program|filter\..+)$/i;
// A pipe into one of these runs the text the left side writes.
const INTERP = /^(?:sh|bash|zsh|dash|ksh|pwsh|powershell|cmd|node|nodejs|bun|deno|py|pypy[0-9.]*|python[0-9.]*|perl|ruby|xargs)$/;
// Programs that never run their arguments: a CLI name there is only text (grep fewzhun, which fewzhun).
const NON_RUNNING = [...READERS, 'echo', 'printf', 'write-output', 'write-host', 'rg', 'egrep', 'fgrep', 'git', 'gh', 'which', 'where', 'whereis', 'get-command', 'gcm', 'man', 'mkdir', 'cd', 'pushd', 'set-location', 'dir', 'find'];
const SHELLS = ['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'su', 'runuser'];
// Claude Code's managed settings (any folder, any OS): a managed-settings.json or a managed-settings.d file.
const MANAGED_RX = /(^|\/)managed-settings\.json$|(^|\/)managed-settings\.d(\/|$)/;
// 0.2.3: Claude Code's record of where each plugin is installed: pointing this plugin elsewhere drops its hooks.
const INSTALLED_RX = /(^|\/)\.claude\/plugins\/installed_plugins\.json$/;
const HOOKS_OFF = ['disableAllHooks', 'allowManagedHooksOnly'];
// Shell writes judged by their target: these write or remove every path they name; these write their last
// path (or -t / -Destination); programs that run code whose text cannot be judged.
const WRITE_ALL = ['tee', 'tee-object', 'mv', 'move', 'move-item', 'mi', 'rm', 'del', 'erase', 'unlink', 'shred', 'truncate', 'remove-item', 'ri', 'rename-item', 'ren', 'rni', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'clear-content', 'clc', 'new-item', 'ni'];
const WRITE_LAST = ['cp', 'copy', 'copy-item', 'cpi', 'install', 'ln', 'rsync', 'scp'];
const GIT_WRITES = ['checkout', 'restore', 'apply', 'mv', 'rm', 'reset', 'checkout-index'];
const OPAQUE = ['python', 'python3', 'py', 'node', 'deno', 'bun', 'perl', 'ruby', 'php', 'awk', 'gawk'];

// ---------- text ----------
const lower = (s) => String(s).toLowerCase();
const fold = (s) => { let t = s.replace(/["']/g, ''); for (let i = 0; i < 4; i++) t = t.replace(/\/\.(?=\/|$)/g, '').replace(/\/{2,}/g, '/'); return t; };
// Three readings of one text: slashes forward; bash escapes dropped; variables and + joins dropped.
// A fourth: \uXXXX and \xXX escapes (JSON, JS, shell $'...') decoded.
function variants(text) {
  const t = lower(text);
  const a = fold(t.replace(/\\/g, '/'));
  const dec = t.replace(/\\u\{?([0-9a-f]{4})\}?|\\x([0-9a-f]{2})/g, (m, u, x) => String.fromCharCode(parseInt(u || x, 16)));
  return [a, fold(t.replace(/\\/g, '')), fold(t.replace(/\\/g, '/').replace(VAR_RX, '').replace(/\s*\+\s*/g, '')), fold(lower(dec).replace(/\\/g, '/').replace(/\s*\+\s*/g, ''))];
}
// ~, $HOME, ${HOME}, %USERPROFILE%, $env:USERPROFILE and $env:HOME written out as the home folder, so a
// token or state path behind them is matched. Outside quotes the home goes in quoted (a home with a
// space stays one word); single-quoted text is left as it is (no shell expands it there).
const HOME_VAR = /^(?:\$\{HOME\}|\$HOME\b|%USERPROFILE%|\$env:(?:USERPROFILE|HOME)\b)/i;
export function expandHome(cmd, home) {
  if (!home) return cmd;
  const h = String(home).replace(/\\/g, '/').replace(/\/+$/, '');
  let out = ''; let q = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q === "'") { out += c; if (c === "'") q = null; continue; }
    if (c === "'" && !q) { q = c; out += c; continue; }
    if (c === '"') { q = q ? null : '"'; out += c; continue; }
    const m = HOME_VAR.exec(cmd.slice(i)) || (!q && c === '~' && /(^|[\s=:;|&(])$/.test(out) && /^~(?=[/\\\s;|&)]|$)/.exec(cmd.slice(i)));
    if (m) { out += q ? h : `"${h}"`; i += m[0].length - 1; continue; }
    out += c;
  }
  return out;
}
// Normalised absolute path; x:/... also gets its Git Bash /x/... and WSL /mnt/x/... forms.
// Repeated separators fold to one (a//b is a/b on every OS; Windows folds a\\b itself, Linux does not: CI 12.13.26),
// keeping a leading // (a Windows network path).
const npath = (p) => lower(String(p).replace(/\\/g, '/')).replace(/(?<!^)\/{2,}/g, '/').replace(/\/+$/, '');
const forms = (p) => { const n = npath(p); const m = /^([a-z]):\/(.*)$/.exec(n); return m ? [n, `/${m[1]}/${m[2]}`, `/mnt/${m[1]}/${m[2]}`] : [n]; };
const tail = (p, n) => npath(p).split('/').filter(Boolean).slice(-n).join('/');
const base = (p) => lower(String(p).replace(/\\/g, '/').split('/').pop());
// A needle counts only when the next character cannot continue a name.
function hasNeedle(text, needles) {
  for (const n of needles) {
    if (!n) continue;
    for (let i = text.indexOf(n); i >= 0; i = text.indexOf(n, i + 1)) if (!/[a-z0-9_-]/.test(text[i + n.length] ?? '')) return n;
  }
  return null;
}
const hasPrefix = (text, prefixes) => prefixes.find((n) => text.includes(n)) || null;

// ---------- installs ----------
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// A config whose approvals need no signature: the strict checks apply.
const unsigned = (c) => !c.unreadable && c.approvals?.signing?.required !== true;
// The server's default folders, for a server config this user cannot read or that does not load.
const SERVER_DEFAULT = { mode: 'server', root: '/opt/fewzhun-box', code_root: '/opt/fewzhun-box-app', approvals: {}, harvest: {}, spokes: {}, unreadable: true };
// opts: { cwd, env, serverFiles } -> { configs: [cfg], broken: [{ file, error }] }.
export function findInstalls({ cwd = process.cwd(), env = process.env, serverFiles = [SERVER_FILE, LEGACY_FILE] } = {}) {
  const files = [env.FEWZHUN_CONFIG, env.FEWZHUN_BOX_CONFIG].filter(Boolean).map((f) => path.resolve(f));
  for (let d = path.resolve(cwd); ;) { files.push(path.join(d, LOCAL_REL)); const up = path.dirname(d); if (up === d) break; d = up; }
  files.push(...serverFiles);
  const configs = []; const broken = []; let locked = false;
  for (const file of [...new Set(files)]) {
    const local = npath(path.resolve(file)).endsWith(`/${LOCAL_REL}`);
    // 0.2.3 round 2 (EGM M4): a local config that is there but cannot be seen (chmod 000 .claude/revxl, an icacls deny)
    // makes the guard strict (locked), so making it unreadable never turns standard on.
    try { fs.statSync(file); } catch (e) { if (local && ['EACCES', 'EPERM'].includes(e.code)) locked = true; continue; }
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
      // Not readable by this user (a server's root-only brain.json): guard the default server folders.
      if (e.code === 'EACCES' || e.code === 'EPERM') { if (local) locked = true; configs.push({ ...SERVER_DEFAULT, file }); continue; }
      broken.push({ file, error: e.code || e.message }); continue;
    }
    try {
      const raw = JSON.parse(text.replace(/^\uFEFF/, ''));
      configs.push(checkConfig(raw, { file, mode: local ? 'local' : 'server', workspace: local ? path.resolve(file, '..', '..', '..') : null, checkClaudeBin: false }));
    } catch (e) { broken.push({ file, error: e.message }); if (local) locked = true; }
  }
  return { configs, broken, locked };
}

// What a config's rule outputs write: { files, prefixes: [folder of fewzhun-*.md files] }.
function outputsOf(c, cwd) {
  const files = []; const prefixes = [];
  const at = (p) => path.resolve(cwd, c.workspace || c.vault || c.root || '/', p);
  for (const sp of Object.values(isObj(c.spokes) ? c.spokes : {})) {
    for (const o of Array.isArray(sp?.outputs) ? sp.outputs : []) {
      if (o?.kind === 'claude-rules' && typeof o.dir === 'string' && o.dir) prefixes.push(at(o.dir));
      else if (typeof o?.path === 'string' && o.path) files.push(at(o.path), `${at(o.path)}.generated.md`);
    }
  }
  return { files, prefixes };
}

// -> the protected set: { dirs, files, prefixes, secrets, cfgFiles (write-protected), and the text
// needles for each }. extra = more folders to protect whole (this user's local <data>/workspaces). cwd = the
// call's folder: a drive-less path (/srv/bot/x) resolves on its drive, as the call's own paths do.
// std (standard mode): of the state only approvals/, no rule outputs and no whole <data>/workspaces (the caller passes
// each workspace's approvals/ in extra instead).
export function protectedSet(configs, { env = process.env, plugin = PLUGIN, extra = [], strict = false, std = false, brokenFiles = [], cwd = process.cwd(), home = null } = {}) {
  const s = { dirs: [], files: [], outFiles: [], prefixes: [], secrets: [], cfgFiles: [], writeDirs: [], needles: new Set(), absNeedles: new Set(), outNeedles: new Set(), prefixNeedles: new Set(), secretNeedles: new Set(),
    cfgNeedles: new Set([LOCAL_REL]), names: new Set(), weak: new Set(WEAK), roots: [plugin] };
  const needle = (set, p, n) => { for (const f of forms(path.resolve(cwd, p))) { set.add(f); if (set !== s.secretNeedles) s.absNeedles.add(f); } if (n) set.add(tail(p, n)); };
  const dir = (p, n = 2) => { if (!p) return; s.dirs.push(path.resolve(cwd, p)); needle(s.needles, p, n); };
  const file = (p, n = 2) => { if (!p) return; s.files.push(path.resolve(cwd, p)); needle(s.needles, p, n); };
  // A generated rule file: agents read it, so it may be read; only writes are refused.
  const outFile = (p) => { if (!p) return; s.outFiles.push(path.resolve(cwd, p)); needle(s.outNeedles, p, 2); };
  const secret = (p) => { if (!p) return; s.secrets.push(path.resolve(cwd, p)); needle(s.secretNeedles, p, 2); };
  for (const d of extra) dir(d);
  for (const c of configs) {
    let w = null;
    try { w = workDir(c, { env }); } catch { /* a synced data folder: nothing of this install's is there */ }
    if (w && strict) dir(w);
    // Standard: status/ too (an unsigned install's rules generator trusts a promoted.jsonl row like an approval) and
    // promote-undo/ (its snapshots are written back by undo).
    if (w) for (const x of std ? STD_STATE : STATE) (x.includes('.') ? file : dir)(path.join(w, x));
    if (c.mode === 'local') { try { if (!std) dir(path.join(dataDir({ env }), 'workspaces')); } catch { /* synced */ } if (w) s.weak.add(lower(path.basename(w))); }
    const a = isObj(c.approvals) ? c.approvals : {};
    for (const f of [a.telegram?.taps_file, a.telegram?.sent_file, c.harvest?.taps_file]) if (f) { file(f); s.names.add(base(f)); }
    for (const f of [a.signing?.token_file, a.github?.token_file, a.telegram?.token_file]) if (f) secret(path.resolve(cwd, c.workspace || '/', f));
    const out = std ? { files: [], prefixes: [] } : outputsOf(c, cwd);
    for (const f of out.files) outFile(f);
    for (const p of out.prefixes) { s.prefixes.push(path.resolve(p)); for (const f of forms(path.join(p, 'fewzhun-'))) s.prefixNeedles.add(f); s.prefixNeedles.add(`${tail(p, 2)}/fewzhun-`); }
    try { if (!std) for (const f of Object.keys(JSON.parse(fs.readFileSync(path.join(w, 'rules', 'manifest.json'), 'utf8')).files || {})) outFile(f); } catch { /* no manifest yet */ }
    if (c.mode === 'server') { if (c.code_root) s.roots.push(path.join(c.code_root, 'app')); for (const f of WRAPPERS) file(f, 0); }
  }
  // 0.2.3: the module names code may import (modNames: standard mode denies them in code a program runs, node -e, a
  // script: a copy of a module can record an approval without naming the approvals folder).
  s.modNames = new Set([...RECORDERS, 'hooks/approval-answer.mjs']);
  // 0.2.3 round 2 (EGM S-G5): the marketplace's copy of this plugin is what plugin install / update installs: code too.
  if (home) {
    const mk = path.join(home, '.claude', 'plugins', 'marketplaces');
    let ms = [];
    try { ms = fs.readdirSync(mk); } catch { /* none */ }
    for (const m of ms) for (const sub of [['plugins', 'fewzhun-superengine'], ['fewzhun-superengine']]) { const r = path.join(mk, m, ...sub); if (fs.existsSync(r) && !s.roots.includes(r)) s.roots.push(r); }
  }
  for (const r of s.roots) {
    for (const d of WRITE_DIRS) s.writeDirs.push(path.resolve(r, d));
    // 0.2.3: the plugin manifest can point Claude Code at other hooks (danger 3, both modes).
    dir(path.join(r, '.claude-plugin'), 3);
    for (const d of CODE_DIRS) {
      dir(path.join(r, d), 3);
      let names = [];
      try { names = fs.readdirSync(path.join(r, d)); } catch { /* not on this machine */ }
      for (const f of names) if (/\.m?js$/i.test(f)) s.modNames.add(`${d}/${lower(f)}`);
      if (!strict || d === 'cli' || d === 'core') continue;
      for (const f of names) s.names.add(`${d}/${lower(f)}`);
    }
  }
  if (strict) { s.names.add('core/approvals.mjs'); for (const n of FILE_NAMES) s.names.add(n); }
  else { s.names.add('local-signer.mjs'); if (std) for (const n of FILE_NAMES) s.names.add(n); }
  const absCfg = new Set();
  for (const f of [...configs.map((c) => c.file), ...brokenFiles, env.FEWZHUN_CONFIG, env.FEWZHUN_BOX_CONFIG].filter(Boolean)) {
    s.cfgFiles.push(path.resolve(f)); for (const n of forms(path.resolve(f))) { s.cfgNeedles.add(n); absCfg.add(n); } s.cfgNeedles.add(tail(f, 2)); s.cfgNeedles.add(base(f));
  }
  if (strict) for (const f of [SERVER_FILE, LEGACY_FILE, '/etc/fewzhun', '/etc/fewzhun-box']) s.cfgNeedles.add(f);
  const big = (x) => [...x].filter((n) => n.length > 3);
  const real = (list) => [...new Set(list.map((p) => npath(realish(p))))];
  return { ...s, needles: big(s.needles), absNeedles: big(s.absNeedles), outNeedles: big(s.outNeedles), prefixNeedles: big(s.prefixNeedles), secretNeedles: big(s.secretNeedles), cfgNeedles: big(s.cfgNeedles), absCfg: big(absCfg),
    names: big(s.names), modNames: [...s.modNames], weak: [...s.weak], cfgFiles: [...new Set(s.cfgFiles)], writeNeedles: [...new Set([...s.writeDirs, ...real(s.writeDirs)].flatMap(forms))],
    real: { dirs: real(s.dirs), files: real(s.files), outFiles: real(s.outFiles), prefixes: real(s.prefixes), secrets: real(s.secrets), cfgFiles: real(s.cfgFiles), writeDirs: real(s.writeDirs) } };
}

// ---------- shell commands ----------
// Words of a command, split into segments at unquoted ; & && || | and line ends. A word is plain when
// it holds no $, backtick, \ (outside quotes), ( ) < > (except an allowed redirect). psPlain: the same, \ allowed
// (PowerShell has no backslash escapes: C:\x\cli\fewzhun.mjs; allowedRun reads it for the PowerShell tool only).
export function segments(cmd) {
  const out = []; let seg = { text: '', words: [] }; let w = null; let q = null;
  const endWord = () => { if (w) seg.words.push(w); w = null; };
  const endSeg = () => { endWord(); if (seg.text.trim()) out.push(seg); seg = { text: '', words: [] }; };
  const word = () => (w ??= { v: '', plain: true, psPlain: true, raw: '' });
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      seg.text += c; word().raw += c;
      if (c === q) { q = null; continue; }
      if (q === '"' && (c === '$' || c === '`')) w.plain = w.psPlain = false;
      w.v += c; continue;
    }
    if (c === "'" || c === '"') { q = c; seg.text += c; word().raw += c; continue; }
    if (c === '&' && (cmd[i - 1] === '>' || cmd[i + 1] === '>')) { seg.text += c; word().raw += c; w.v += c; continue; }
    if (c === '\n' || c === '\r' || c === ';' || c === '|' || c === '&') { endSeg(); if ((c === '&' || c === '|') && cmd[i + 1] === c) i++; else if (c === '|') seg.piped = true; continue; }
    seg.text += c;
    if (/\s/.test(c)) { endWord(); continue; }
    word().raw += c; w.v += c;
    if ('$`()<>'.includes(c)) w.plain = w.psPlain = false; else if (c === '\\') w.plain = false;
  }
  if (q && w) w.plain = w.psPlain = false;
  endSeg();
  for (const s of out) for (const x of s.words) if (!x.plain && REDIRECT.test(x.raw)) { x.plain = true; x.redirect = true; }
  // find's -exec / -execdir / -ok / -okdir end word is not a path (\; arrives as \: the ; ends the segment).
  for (const s of out) { let on = false; for (const x of s.words) { if (/^-(exec|execdir|ok|okdir)$/.test(x.v)) on = true; else if (on && /^(?:\\;?|;|\+)$/.test(x.v)) { x.term = true; on = false; } } }
  return out;
}

const samePath = (a, b, cwd) => forms(path.resolve(cwd, a)).includes(npath(path.resolve(cwd, b))) || forms(b).includes(npath(a));
// Node: bare, a system install, an nvm install in a home folder, the Windows installer's, this Node, or
// the pinned Node a server's installer put in <code_root>/node (nodes holds those code roots' paths too).
const NODE_RX = /^(?:\/usr\/(?:local\/)?bin|\/opt\/homebrew\/bin|(?:\/root|\/home\/[^/]+|\/users\/[^/]+|[a-z]:\/users\/[^/]+)\/\.nvm\/versions\/node\/v[\d.]+\/bin|(?:[a-z]:|\/[a-z]|\/mnt\/[a-z])\/program files\/nodejs)\/node(?:\.exe)?$/;
const isNode = (p, nodes) => /^node(\.exe)?$/.test(p) || NODE_RX.test(npath(p))
  || nodes.some((n) => npath(n) === npath(p) || (n.endsWith('/node/') && new RegExp(`^${npath(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/node-v[\\d.]+-[a-z0-9-]+/bin/node$`).test(npath(p))));

// A > or >> into a file that is not Fewzhun's (search --json > /tmp/hits.json) is marked as a redirect, so
// the CLI shape still counts. A target that is protected (state, code, a rule output, a config or token
// file) or built from a variable -> null: the shape does not count.
function fileRedirects(words, ctx) {
  const out = [];
  for (let k = 0; k < words.length; k++) {
    const x = words[k];
    const m = x.redirect ? null : /^[12]?>>?(?!&)([\s\S]*)$/.exec(x.raw);
    if (!m) { out.push(x); continue; }
    let t = m[1] ? { v: x.v.replace(/^[12]?>>?/, ''), plain: !/[$`\\()<>]/.test(m[1]) } : words[++k];
    if (t && !t.plain) {
      // A $(date ...) in the target (a dated file name) splits it in two words: join them back, read it as text.
      let raw = m[1] || t.raw;
      while (raw.split('(').length > raw.split(')').length && k + 1 < words.length) raw += ` ${words[++k].raw}`;
      const v = raw.replace(DATE_SUB, 'date');
      if (v !== raw) t = { v: v.replace(/["']/g, ''), plain: !/[$`\\()<>]/.test(v) };
    }
    if (!t?.v || !t.plain || !ctx.real || pathKind(realish(path.resolve(ctx.cwd, t.v)), ctx)) return null;
    out.push({ v: '', raw: x.raw, plain: true, redirect: true });
  }
  return out;
}

// True when a segment is exactly one of the shapes the skills run.
export function allowedRun(seg, ctx) {
  const { roots, cwd, nodes = [...NODES, process.execPath] } = ctx;
  const all = fileRedirects(seg.words, ctx);
  if (!all) return false;
  const words = all.filter((x) => !x.redirect);
  const firstRedirect = all.findIndex((x) => x.redirect);
  if (!words.length || words.some((x) => !(x.plain || (ctx.pwsh && x.psPlain))) || (firstRedirect >= 0 && all.slice(firstRedirect).some((x) => !x.redirect))) return false;
  const v = words.map((x) => x.v);
  let i = 0;
  if (v[i] === 'sudo') { i++; while (v[i] === '-n') i++; }
  const prog = v[i];
  if (!prog) return false;
  const script = (name) => roots.some((r) => samePath(v[i + 1] ?? '', path.join(r, 'cli', name), cwd));
  let args = null;
  if (isNode(prog, nodes)) {
    if (script('fewzhun.mjs') || script('fewzhun-box.mjs')) args = v.slice(i + 2);
    else if (script('tokens.mjs')) return (['add', 'revoke'].includes(v[i + 2]) && v.length === i + 4) || (v[i + 2] === 'list' && v.length === i + 3);
    else return false;
  } else if (['fewzhun', 'fewzhun-box'].includes(prog) || WRAPPERS.includes(prog)) args = v.slice(i + 1);
  else if (['sh', 'bash'].includes(prog)) return v.length >= i + 2 && (script('install.sh') || script('done-test.sh'));
  else return false;
  const sub = args.find((a) => !a.startsWith('--'));
  // Standard mode: every subcommand except the pane's own (PANE_ONLY) and a config change outside the shapes below.
  if (ctx.std && sub !== 'config' && CLI_SUBS.split('|').includes(sub)) return !(sub === PANE_ONLY.sub && args.slice(args.indexOf(sub) + 1).some((x) => PANE_ONLY.next.includes(x))); // any place: --session s decide
  const ok = ALLOWED[sub];
  if (!ok) return false;
  // config: exactly `config set <key> <value>` (and --json), a key Claude may set, no write_via in it.
  if (sub === 'config') {
    const a = args.filter((x) => x !== '--json');
    if (a.length === 4 && a[0] === 'config' && a[1] === 'propose' && !a.slice(2).some((x) => x.startsWith('--'))) return true;
    return a.length === 4 && a[0] === 'config' && a[1] === 'set' && !a.slice(2).some((x) => x.startsWith('--'))
      && !ownerOnlyKey(a[2]) && !variants(a.slice(2).join(' ')).some((t) => t.includes('write_via'));
  }
  if (Array.isArray(ok)) { const next = args[args.indexOf(sub) + 1]; if (!ok.includes(next)) return false; }
  return true;
}

// The program a segment runs, past sudo (every option, and the value of one that takes a value), env,
// VAR=value, exec and the like: { prog, at, v, ws (the words), sudo, keepsEnv, setsEnv, plain } or null.
// keepsEnv: sudo hands the program this shell's variables (-E, --preserve-env); setsEnv: sudo env, sudo VAR=x.
const PREFIXES = ['sudo', 'env', 'exec', 'command', 'nohup', 'time', 'nice', 'stdbuf', 'timeout'];
const SUDO_VALUE = 'CDghpRrTtUu'; // sudo's short options that take a value (-u root, -uroot)
// sudo's long options that take a value; sudo also takes a long option cut short (--us root, --preserve-e).
const SUDO_LONG_VALUE = ['user', 'group', 'host', 'prompt', 'chroot', 'chdir', 'role', 'type', 'command-timeout', 'other-user', 'close-from'];
function progOf(seg) {
  const ws = seg.words.filter((x) => !x.redirect);
  const v = ws.map((x) => x.v);
  let i = 0; let keepsEnv = false; let setsEnv = false; let sudo = false;
  for (;;) {
    if (base(v[i] ?? '') === 'sudo') {
      i++; sudo = true;
      while (i < v.length && v[i].startsWith('-')) {
        const o = v[i++];
        if (o === '--') break;
        const name = o.slice(2).split('=')[0];
        if (o.startsWith('--') && name.length >= 10 && 'preserve-env'.startsWith(name)) { keepsEnv = true; continue; }
        if (o.startsWith('--')) { if (name && !o.includes('=') && SUDO_LONG_VALUE.some((n) => n.startsWith(name))) i++; continue; }
        for (let k = 1; k < o.length; k++) {
          if (o[k] === 'E') keepsEnv = true;
          if (SUDO_VALUE.includes(o[k])) { if (k === o.length - 1) i++; break; }
        }
      }
      if (v[i] === 'env' || /^[A-Za-z_][A-Za-z0-9_]*=/.test(v[i] ?? '')) setsEnv = true;
      continue;
    }
    if (i < v.length && (PREFIXES.includes(v[i]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(v[i]) || (i && PREFIXES.includes(v[i - 1]) && /^-/.test(v[i])) || (v[i - 1] === 'timeout' && /^\d/.test(v[i])))) { i++; continue; }
    break;
  }
  return v[i] === undefined ? null : { prog: v[i], at: i, v, ws, sudo, keepsEnv, setsEnv, plain: ws[i].plain };
}
// What xargs, or find with -exec / -execdir / -ok / -okdir, runs: a segment per command it carries
// ({ text, words, input: the program comes from the input, as with xargs -I or find's {} }).
function carried(p) {
  const b = base(p.prog); const w = p.ws; const out = [];
  if (b === 'xargs' || b === 'parallel') {
    let k = p.at + 1; let input = false;
    while (k < w.length && w[k].v.startsWith('-')) { if (/^-[iI]|^--replace/.test(w[k].v)) input = true; k += XARGS_VALUE.test(w[k].v) ? 2 : 1; }
    if (k < w.length) out.push({ words: w.slice(k), input });
  } else if (b === 'find') {
    for (let k = p.at + 1; k < w.length; k++) {
      if (!/^-(exec|execdir|ok|okdir)$/.test(w[k].v)) continue;
      let e = k + 1;
      while (e < w.length && !/^\\?;$|^\+$/.test(w[e].v)) e++;
      if (e > k + 1) out.push({ words: w.slice(k + 1, e), input: false });
      k = e;
    }
  }
  return out.map((c) => ({ ...c, text: c.words.map((x) => x.raw).join(' '), input: c.input || c.words[0].v.includes('{}') }));
}
// True when what a segment runs is a variable or a command substitution ($X, "$(command -v x)"), also
// as the first word inside bash -c / sh -c / eval: the program cannot be known from the text.
const hiddenProg = (seg, depth = 0) => { const p = progOf(seg); if (!p) return false; if (!p.plain) return true; const inner = depth < 3 ? innerCommand(seg) : null; return !!inner && segments(inner).some((s) => hiddenProg(s, depth + 1)); };
// True when the segment runs Fewzhun's own CLI (any form): fewzhun / fewzhun-box, or node with a
// cli/ (or a 0.2.0 copy's bin/) fewzhun.mjs or fewzhun-box.mjs script (desktop Fewzhun's scripts/fewzhun.mjs is not it).
function runsCli(seg, ctx) {
  const p = progOf(seg);
  if (!p) return false;
  const b = base(p.prog).replace(/\.(cmd|exe|mjs)$/, '');
  if (['fewzhun', 'fewzhun-box'].includes(b) && !/\.mjs$/i.test(p.prog)) return true;
  // The script path under a text-only program (git ls-files, grep x) is only text; in standard mode under sed -n 'a,bp' too.
  const script = !NON_RUNNING.includes(b) && !(ctx.std && sedPrint(p.v.slice(p.at))) && p.v.slice(p.at).find((x) => /(^|[\\/])(?:bin|cli)[\\/]fewzhun(-box)?\.mjs$/i.test(x));
  return !!script || (/\.mjs$/i.test(p.prog) && /(^|[\\/])(?:bin|cli)[\\/]fewzhun(-box)?\.mjs$/i.test(p.prog)) || (isNode(base(p.prog), ctx.nodes) && seg.words.some((x) => !x.plain && /(?:bin|cli)[\\/]+fewzhun/i.test(x.v)));
}
// sed that only prints lines (sed -n '1,80p' <file>, Q16): no -i, -e, -f or other script than one line range and p
// (sed's w and e commands write and run). v = the words from sed on.
const sedPrint = (v) => base(v[0] ?? '') === 'sed' && v.includes('-n') && !v.some((x) => /^-[a-z]*[ief]|^--(?:in-place|expression|file)/i.test(x) && x !== '-n')
  && /^(?:\d+|\$)(?:,(?:\d+|\$))?p$/.test(v.find((x, k) => k > 0 && !x.startsWith('-')) ?? '');
// The command inside bash -c / sh -c / su -c (also behind a wrapper: doas sh -c, flock /tmp/l bash -c),
// pwsh -Command / eval / cmd /c, or null.
function innerCommand(seg) {
  const p = progOf(seg);
  if (!p) return null;
  const b = base(p.prog).replace(/\.exe$/, '');
  const rest = p.v.slice(p.at + 1);
  if (['powershell', 'pwsh'].includes(b)) { const k = rest.findIndex((x) => /^-(c|command)$/i.test(x)); return k >= 0 ? rest.slice(k + 1).join(' ') : null; }
  if (b === 'eval' || (b === 'cmd' && /^\/[ck]$/i.test(rest[0] ?? ''))) return rest.slice(b === 'cmd' ? 1 : 0).join(' ');
  if (NON_RUNNING.includes(b)) return null;
  const sh = p.v.findIndex((x, i) => i >= p.at && SHELLS.includes(base(x).replace(/\.exe$/, '')));
  const k = sh < 0 ? -1 : p.v.findIndex((x, i) => i > sh && /^-[a-z]*c$|^--command$/.test(x));
  return k >= 0 ? p.v[k + 1] ?? null : null;
}
// The readings of a text: variants (quotes, escapes and variables dropped), and again with each quote kept
// as a word edge (\x01), so a quoted string's first word is seen.
const cliTexts = (text) => [...variants(text), ...variants(String(text).replace(/["']/g, '\x01'))];
const namesCliText = (text) => cliTexts(text).some((t) => CLI_ARGS.test(t) || CLI_PATH.test(t));
// True when a segment names Fewzhun's CLI so that it runs (CLI_ARGS, CLI_PATH), so a command
// string handed to any program (flock -c, script -c, watch, at) counts, or xargs / parallel / find -exec runs it.
const namesCli = (seg) => namesCliText(seg.text) || carried(progOf(seg) || { prog: '', ws: [] }).some((c) => runsCli(c, { nodes: NODES }));
// True when a segment's program only takes the CLI's name as text (grep fewzhun, which fewzhun): never
// xargs, a shell, find -exec or any other program, known or not.
function dataUse(seg) {
  const p = progOf(seg);
  const b = p ? base(p.prog).replace(/\.exe$/, '') : '';
  return NON_RUNNING.includes(b) && !carried(p).length;
}
// A command a text-only program is made to run (fix round G): git -c / --config-env with a GIT_EXEC key,
// man -P / --pager / MANPAGER=. -> the reason when that command names the CLI, sets a variable or exports one.
const runsText = (v) => namesCliText(v) || cliTexts(v).some((t) => ASSIGN.test(t) || /(?:^|[^a-z0-9_-])export\s/.test(t));
function runsGiven(seg) {
  const p = progOf(seg);
  if (!p) return null;
  const b = lower(base(p.prog)).replace(/\.exe$/, '');
  const a = p.v.slice(p.at + 1); const vals = [];
  if (b === 'git') {
    for (let k = 0; k < a.length; k++) {
      const kv = a[k] === '-c' || a[k] === '--config-env' ? a[++k] ?? '' : a[k].startsWith('--config-env=') ? a[k].slice(13) : null;
      if (kv === null) continue;
      const key = kv.split('=')[0]; const val = kv.slice(key.length + 1);
      if (GIT_EXEC.test(key) && (!/^alias\./i.test(key) || val.startsWith('!'))) vals.push(val.replace(/^!/, ''));
    }
  }
  if (b === 'man') {
    for (let k = 0; k < a.length; k++) { const m = /^(?:-P|--pager)=?([\s\S]*)$/.exec(a[k]); if (m) vals.push(m[1] || (a[++k] ?? '')); }
    for (const x of p.v.slice(0, p.at)) if (/^manpager=/i.test(x)) vals.push(x.slice(9));
  }
  return vals.some(runsText) ? `it makes ${b} run a command that names Fewzhun's command line or sets a variable (git -c alias / pager / editor / sshCommand / textconv / filter and the like, man -P / --pager / MANPAGER); run it exactly as the skill shows` : null;
}
// A word naming a file or folder in the plugin's code (any of ctx.roots), read from cwd.
const inPlugin = (s, cwd, ctx) => s.words.some((x) => {
  const a = wordPath(x, cwd);
  if (!a) return false;
  const p = npath(realish(a));
  return ctx.roots.some((r) => { const R = npath(realish(r)); return p === R || p.startsWith(`${R}/`); });
});
// A pipe into a shell or interpreter (sh, bash, pwsh, cmd, node, python, perl, ruby, xargs, source /dev/stdin)
// runs the text its left side writes: denied when that side names the CLI or holds NODE_OPTIONS, FEWZHUN_,
// a VAR= assignment or export. On every install (narrow too): the plugin's own code piped into an interpreter
// (cat <plugin>/cli/fewzhun.mjs | node), or into xargs / parallel running one, with a cd (pushd, Set-Location) before it followed.
// -> the reason, or null.
function pipeWhy(segs, ctx) {
  let cwd = ctx.cwd; const at = [];
  for (const s of segs) { at.push(cwd); const p = progOf(s); if (p && ['cd', 'pushd', 'set-location', 'sl', 'chdir'].includes(lower(base(p.prog))) && p.v[p.at + 1]) cwd = path.resolve(cwd, p.v[p.at + 1]); }
  for (let i = 1; i < segs.length; i++) {
    if (!segs[i].piped) continue;
    const p = progOf(segs[i]);
    const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
    const viaX = p && (b === 'xargs' || b === 'parallel') && carried(p).some((c) => INTERP.test(lower(base(c.words[0]?.v ?? '')).replace(/\.exe$/, '')));
    if (viaX || (INTERP.test(b) && b !== 'xargs')) {
      let j = i; while (j > 0 && segs[j].piped) j--;
      if (segs.slice(j, i).some((s, n) => inPlugin(s, at[j + n], ctx))) return `it pipes Fewzhun's plugin code into ${b}${viaX ? ', which runs an interpreter on it' : ', which runs it'}, outside the guard's checks; run the command line exactly as the skill shows`;
    }
    if (!INTERP.test(b) && !(['source', '.'].includes(b) && p.v[p.at + 1] === '/dev/stdin')) continue;
    let j = i; while (j > 0 && segs[j].piped) j--;
    const left = segs.slice(j, i);
    if (left.some((s) => namesCli(s) || runsCliDeep(s, ctx)) || cliTexts(left.map((s) => s.text).join('\n')).some((t) => /node_options|fewzhun_/.test(t) || ASSIGN.test(t) || /(?:^|[^a-z0-9_-])export\s/.test(t))) return `it pipes text that names Fewzhun's command line or sets a variable into ${b}, which runs it; run it exactly as the skill shows`;
  }
  return null;
}
// The paths a shell segment writes or removes: > / >> targets, every path of tee, mv, rm, Set-Content,
// Out-File and the like, the destination of cp, ln, install, rsync, Copy-Item (last path, -t, -Destination),
// dd of=, sed -i / perl -i files, git checkout / restore / apply / rm / mv paths and git --output.
function writeTargets(seg) {
  const ws = seg.words.filter((x) => !x.redirect);
  const out = []; const skip = new Set();
  ws.forEach((x, k) => {
    let q = null; let at = -1;
    for (let i = 0; i < x.raw.length && at < 0; i++) { const c = x.raw[i]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') at = i; }
    if (at < 0) return;
    const rest = x.raw.slice(at).replace(/^>>?[&|]?/, '').replace(/["']/g, '');
    skip.add(k);
    if (rest) out.push(rest); else if (ws[k + 1]) { out.push(ws[k + 1].v); skip.add(k + 1); }
  });
  const p = progOf({ ...seg, words: ws.filter((x, k) => !skip.has(k)) });
  if (!p) return out;
  const b = lower(base(p.prog)).replace(/\.exe$/, '');
  const args = p.v.slice(p.at + 1);
  const paths = args.filter((x) => !x.startsWith('-'));
  const opt = (rx) => { const k = args.findIndex((x) => rx.test(x)); return k < 0 ? null : args[k].includes('=') ? args[k].split('=').slice(1).join('=') : args[k + 1]; };
  if (WRITE_ALL.includes(b)) out.push(...paths);
  else if (WRITE_LAST.includes(b)) out.push(opt(/^(-t|--target-directory(=.*)?|-destination)$|^--target-directory=/i) ?? paths[paths.length - 1]);
  else if (b === 'dd') out.push(...args.filter((x) => x.startsWith('of=')).map((x) => x.slice(3)));
  else if ((b === 'sed' || b === 'perl') && args.some((x) => /^-[a-z]*i|^--in-place/i.test(x))) out.push(...paths);
  else if (b === 'git') {
    const sub = args.find((x, k) => !x.startsWith('-') && !['-C', '-c'].includes(args[k - 1]));
    if (GIT_WRITES.includes(sub)) out.push(...paths); else out.push(opt(/^--output(=.*)?$/));
  }
  return out.filter(Boolean);
}
// Why a shell segment changes Claude's settings files (by its target, or a program that runs code naming
// one: python -c, node -e, a script), or null. Reads pass whatever the pipes and redirects elsewhere.
function settingsWhy(seg, vs, ctx) {
  const hit = writeTargets(seg).map((t) => npath(realish(path.resolve(ctx.cwd, t)))).find((a) => SETTINGS_RX.test(a) || MANAGED_RX.test(a) || INSTALLED_RX.test(a) || RPM_RX.test(a));
  const p = progOf(seg);
  const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
  const managed = vs.some((t) => t.includes('managed-settings'));
  const opaque = p && (OPAQUE.includes(b) || SCRIPT_RX.test(npath(p.prog))) && (managed || (vs.some((t) => SETTINGS_NAME.test(t)) && reachesSettings(vs, ctx.cwd)));
  if (hit ? MANAGED_RX.test(hit) : opaque && managed) return 'it writes Claude Code\'s managed settings (managed-settings.json or a managed-settings.d file), which can turn every hook off; only an administrator changes them';
  if (hit || opaque) return 'it writes a Claude settings file (.claude/settings.json or settings.local.json), or runs code that names one; a settings change goes through the Edit tool, where a change to hooks, the plugin or env is refused';
  return null;
}
// runsCli, also through bash -c / sh -c / pwsh -Command / eval (BASH_ENV=... bash -c "fewzhun rules").
const runsCliDeep = (seg, ctx, depth = 0) => runsCli(seg, ctx) || (depth < 3 && segments(innerCommand(seg) ?? '').some((s) => runsCliDeep(s, ctx, depth + 1)));

// A segment that only reads: a READERS program (after sudo -n) or git with a read-only subcommand (gitReads),
// no redirect but 2>/dev/null, no $(...).
function readOnlyRun(seg, progs = READERS) {
  const v = seg.words.filter((x) => !x.redirect);
  if (!v.length || v.some((x) => /\$\(|`|[()<>]/.test(x.raw))) return false;
  let i = 0;
  if (v[i].v === 'sudo') { i++; while (v[i]?.v === '-n') i++; }
  return progs.includes(base(v[i]?.v ?? '')) || (base(v[i]?.v ?? '') === 'git' && gitReads(v.slice(i + 1).map((x) => x.v)));
}
// git subcommands that only read the repository, with no option that writes a file or runs a program.
const GIT_READS = ['show', 'log', 'diff', 'blame', 'grep', 'ls-files', 'ls-tree', 'cat-file', 'status', 'rev-parse', 'describe', 'shortlog'];
const gitReads = (a) => GIT_READS.includes(a.find((x, k) => !x.startsWith('-') && !['-C', '--git-dir', '--work-tree'].includes(a[k - 1])))
  && !a.some((x) => /^(?:-c$|--config-env|--output|-O|--open-files-in-pager|--ext-diff)/.test(x));
// git's <rev>:<path> (show origin/main:x, cat-file -p HEAD:x, :x) names a file in a commit or the index,
// not on disk: a git segment's text without those words, for the path checks.
const GIT_OBJ = /^(?![a-z]:[\\/])[^\s:]*:(?![\\/])/i;
const pathText = (seg) => (base(progOf(seg)?.prog ?? '').replace(/\.exe$/, '') === 'git' ? seg.words.filter((x) => !GIT_OBJ.test(x.v)).map((x) => x.raw).join(' ') : seg.text);
// A heredoc body is input. It stays as lines, judged as commands, unless its program only reads it as code or
// text: an interpreter gets it as one quoted word as its -c code, Fewzhun's CLI (a draft's note) and the text
// programs (HEREDOC_TEXT: cat, tee, grep, git, ...) as echo's, so its text is still judged (a CLI name,
// NODE_OPTIONS, a protected path, $(...)) but not as commands. Any other program (bash, sudo -s, at, batch,
// ssh, fish, busybox sh, one nobody knows) may run it, and so may whatever its output is piped into (unless only
// text programs: cat <<EOF | tee notes/plan.md).
const HEREDOC_TEXT = [...NON_RUNNING, 'tee'];
// Programs that only show their arguments and never run one (not git, man, find or rg: those can be made to).
const ECHOES = [...READERS, 'echo', 'printf', 'write-output', 'write-host'];
function heredocs(text) {
  const lines = String(text).split('\n'); const out = []; let q = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    out.push(line);
    const ops = []; // the << operators outside quotes (a "<<EOF" in a string is text)
    for (let j = 0; j < line.length; j++) {
      const c = line[j];
      if (q) { if (c === q) q = null; continue; }
      if (c === "'" || c === '"') { q = c; continue; }
      const m = c === '<' && line[j - 1] !== '<' ? /^<<(-?)\s*(['"]?)([a-z_][a-z0-9_]*)\2/i.exec(line.slice(j)) : null;
      if (m) { m.index = j; ops.push(m); j += m[0].length - 1; }
    }
    for (const m of ops) {
      const body = [];
      while (++i < lines.length && lines[i].replace(/\r$/, '').replace(m[1] ? /^\t+/ : /^$/, '') !== m[3]) body.push(lines[i]);
      const s = segments(line.slice(0, m.index)).pop() ?? { words: [] };
      const p = progOf(s);
      const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
      const piped = segments(line.slice(m.index + m[0].length)).some((x) => x.piped && !HEREDOC_TEXT.includes(lower(base(progOf(x)?.prog ?? '')).replace(/\.exe$/, '')));
      if (piped || !(OPAQUE.includes(b) || HEREDOC_TEXT.includes(b) || runsCli(s, { nodes: NODES }))) out.push(...body);
      else out.push(`${OPAQUE.includes(b) ? `${b} -c` : 'echo'} '${body.join('\n').replace(/'/g, '"')}'`);
    }
  }
  return out.join('\n');
}
// FZ="<Fewzhun's CLI>" on its own (export at most in front): the value is written in where "$FZ", $FZ or
// ${FZ} is used later, so the CLI in a plain variable is judged as the CLI itself (the skills' forms pass);
// the assignment itself runs nothing (inlined). Another value set to the name drops it. A name set any other way
// (NAME+=, printf -v NAME, read / mapfile NAME, declare / typeset / local / export NAME=<built at run time>, for
// NAME in) holds what the text cannot show: when it held the CLI, its own segment names the CLI, or it reads a
// heredoc (<<, not a <<< here-string) in a command that runs the CLI, or copies one, a later $NAME marks its segment
// (unknownVar) and the command is denied, unless echo, printf or a reader only shows it (no pipe, no write).
function inlineVars(segs) {
  const vals = new Map(); const unknown = new Set();
  const names = (s) => cliTexts(s.text).some((t) => CLI_NAMED.test(t));
  const running = segs.some((s) => !dataUse(s) && names(s));
  return segs.map((s, k) => {
    // PowerShell: $fz = "<cli>" on its own, written in where $fz is used, as FZ= is in Bash.
    const ps = /^\s*\$([a-z_][a-z0-9_]*)\s*=\s*(['"])([^'"$`]*)\2\s*$/i.exec(s.text);
    if (ps) { unknown.delete(ps[1]); if (CLI_VALUE.test(ps[3])) { vals.set(ps[1], ps[3]); return { ...s, inlined: true }; } vals.delete(ps[1]); return s; }
    const ws = s.words[0]?.v === 'export' ? s.words.slice(1) : s.words;
    const kv = ws.map((x) => x.plain && /^([a-z_][a-z0-9_]*)=([\s\S]*)$/i.exec(x.v));
    if (ws.length && kv.every(Boolean)) {
      for (const m of kv) { unknown.delete(m[1]); if (CLI_VALUE.test(m[2])) vals.set(m[1], m[2]); else vals.delete(m[1]); }
      return kv.every((m) => CLI_VALUE.test(m[2])) ? { ...s, inlined: true } : s;
    }
    const used = [...s.text.matchAll(/\$\{?([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]).find((x) => unknown.has(x));
    const t = vals.size ? s.text.replace(/\$\{([a-z_][a-z0-9_]*)\}|\$([a-z_][a-z0-9_]*)/gi, (m, a, b) => vals.get(a ?? b) ?? m) : s.text;
    const n = t === s.text ? [] : segments(t);
    for (const x of setNames(s)) { if (used || vals.has(x) || names(s) || (running && /(?<!<)<<(?!<)/.test(s.text))) unknown.add(x); vals.delete(x); }
    const out = n.length === 1 ? { ...n[0], piped: s.piped } : s;
    const shown = ECHOES.includes(lower(base(progOf(s)?.prog ?? ''))) && !segs[k + 1]?.piped && !writeTargets(s).length;
    return used && !shown ? { ...out, unknownVar: used } : out;
  });
}
// The names a segment sets other than in the plain form: NAME= / NAME+= words, printf -v NAME, read / mapfile /
// readarray NAME... (every later word: a superset), for / select NAME.
function setNames(seg) {
  const v = seg.words.map((x) => x.v);
  const out = v.map((x) => /^([a-z_][a-z0-9_]*)\+?=/i.exec(x)?.[1]);
  v.forEach((x, k) => {
    const b = base(x);
    if (b === 'printf') out.push(...v.slice(k + 1).map((y, i) => (y === '-v' ? v[k + i + 2] : /^-v([a-z_][a-z0-9_]*)$/i.exec(y)?.[1])));
    else if (['read', 'mapfile', 'readarray'].includes(b)) out.push(...v.slice(k + 1));
    else if (['for', 'select'].includes(b)) out.push(v[k + 1]);
  });
  return out.filter((x) => x && /^[a-z_][a-z0-9_]*$/i.test(x));
}
// A command naming a settings file reaches Claude's: .claude anywhere in it, or the bare name from a .claude folder.
const reachesSettings = (vs, cwd) => vs.some((t) => t.includes('.claude')) || (base(npath(cwd)) === '.claude' && vs.some((t) => SETTINGS_BARE.test(t)));
// A word's path, resolved from the session folder (a redirect's target too).
const wordPath = (x, cwd) => { if (x.term) return null; const v =String(x.v).replace(/^\d?>{1,2}&?|^</, '').replace(/^--?[\w-]+=/, ''); return v && !v.startsWith('-') ? realish(path.resolve(cwd, v)) : null; };
// The protected thing a path is, or null: { what, secret?, cfg? }. cfgOk: a first config (firstConfig) is not a cfg.
function pathKind(abs, ctx, cfgOk = false) {
  const a = npath(abs); const r = ctx.real;
  if (r.secrets.includes(a)) return { what: a, secret: true };
  if (!cfgOk && (r.cfgFiles.includes(a) || a.endsWith(`/${LOCAL_REL}`))) return { what: a, cfg: true };
  const d = r.dirs.find((x) => a === x || a.startsWith(`${x}/`)) || r.files.find((x) => x === a);
  if (d) return { what: d };
  return r.outFiles.includes(a) || (r.prefixes.includes(npath(path.dirname(abs))) && /^fewzhun-.*\.md$/.test(base(abs))) ? { what: a, out: true } : null;
}
// 0.2.3: the Write tool may create a workspace's first config (a .claude/revxl/fewzhun.json not on disk) when its text is
// a JSON object of SAFE_KEYS only, nothing owner-only (ownerView: a write_via) and no rule output path outside the
// workspace (absolute, a drive, ..). Anything else, Edit or an existing file stays a config write. Never the home
// folder's (~/.claude/revxl/fewzhun.json): home is the hook env's (ctx.home) or os.homedir(), compared resolved.
function firstConfig(abs, ti, home, cwd) {
  if (!npath(abs).endsWith(`/${LOCAL_REL}`) || typeof ti.content !== 'string') return false;
  const ws = npath(path.dirname(path.dirname(path.dirname(abs))));
  // 0.2.3 round 2 (EGM M3): only the call's own workspace (its folder or one above it), never a staging copy to cp -r in.
  const c = npath(realish(path.resolve(cwd || '.')));
  if (cwd && !(c === ws || c.startsWith(`${ws}/`))) return false;
  if ([home, os.homedir()].some((h) => h && ws === npath(realish(path.resolve(h))))) return false;
  try { fs.lstatSync(abs); return false; } catch { /* not on disk: a first config */ }
  let raw;
  try { raw = JSON.parse(ti.content.replace(/^\uFEFF/, '')); } catch { return false; }
  const inside = (p) => p === undefined || (typeof p === 'string' && !/^(?:[\\/]|[a-z]:)/i.test(p) && !p.split(/[\\/]/).includes('..'));
  // A2.c: it must name who approves (approvals.approvers, at least one; channels and allow_any false at most besides),
  // else nobody could approve anything there; setup --init writes the same.
  const a = isObj(raw) ? raw.approvals : null;
  const named = isObj(a) && Object.keys(a).every((k) => ['approvers', 'channels', 'allow_any'].includes(k)) && a.allow_any !== true && Array.isArray(a.approvers) && a.approvers.length > 0;
  const { approvals, ...rest } = isObj(raw) ? raw : {};
  return named && Object.keys(rest).every((k) => SAFE_KEYS.includes(k)) && ownerView(rest) === ownerView({}) && checksAsConfig(raw, abs)
    && Object.values(isObj(raw.spokes) ? raw.spokes : {}).every((sp) => (Array.isArray(sp?.outputs) ? sp.outputs : []).every((o) => inside(o?.path) && inside(o?.dir)));
}
// True when a first config passes the config checks (approvers each { channel, id, name }, channels known).
const checksAsConfig = (raw, abs) => { try { checkConfig(raw, { file: abs, mode: 'local', workspace: path.resolve(abs, '..', '..', '..'), checkClaudeBin: false }); return true; } catch { return false; } };
// The plugin's scripts/ or server/ folder a path is in (WRITE_DIRS), or null.
const writeDir = (abs, ctx) => { const a = npath(abs); return (ctx.real.writeDirs || []).find((x) => a === x || a.startsWith(`${x}/`)) || null; };
// The folder a git segment works in after its -C options (git -C "<P>" checkout -- core/x names <P>/core/x), or null
// (not git, no -C, or a -C built at run time).
function gitCwd(seg, cwd) {
  const p = progOf(seg);
  if (!p || lower(base(p.prog)).replace(/\.exe$/, '') !== 'git') return null;
  let d = null;
  for (let k = p.at + 1; k < p.ws.length && p.ws[k].v.startsWith('-'); k++) {
    const o = p.ws[k].v;
    if (o === '-C') { const x = p.ws[++k]; if (!x?.plain) return null; d = path.resolve(d ?? cwd, x.v); } else if (['-c', '--git-dir', '--work-tree', '--namespace', '--config-env'].includes(o)) k++;
  }
  return d;
}
// The skills' failure report run: python, python3 or py (-B, -3) "<plugin>/scripts/report_to_joe.py" then draft, send,
// skip or --selftest; or node "${CLAUDE_PLUGIN_ROOT}/scripts/fewzhun.mjs" (desktop Fewzhun's CLI, whose root the guard
// writes as this plugin's; this plugin has no such file). Every word plain, no other word in scripts/ or server/.
function reportRun(seg, ctx) {
  const ws = seg.words.filter((x) => !x.redirect);
  if (!ws.length || ws.some((x) => !x.plain)) return false;
  const py = ['python', 'python3', 'py'].includes(ws[0].v);
  if (!py && ws[0].v !== 'node') return false;
  let i = 1;
  while (py && ['-B', '-3'].includes(ws[i]?.v)) i++;
  return ctx.roots.some((r) => samePath(ws[i]?.v ?? '', path.join(r, 'scripts', py ? 'report_to_joe.py' : 'fewzhun.mjs'), ctx.cwd))
    && (!py || ['draft', 'send', 'skip', '--selftest'].includes(ws[i + 1]?.v)) && !ws.slice(i + 1).some((x) => { const a = wordPath(x, ctx.cwd); return !!a && !!writeDir(a, ctx); });
}
// Why a command reaches the plugin's scripts/ or server/ (WRITE_DIRS) by a form writeTargets does not know, or null:
// git apply working in or above a plugin folder (its patch can change any file there), or a command naming a path in
// one (in full anywhere in its text, as a word from the folder it runs in or git -C's, or as a path with a / inside
// code text: python -c "open('scripts/x','w')"; the bare words scripts and server, as in JS text, are not paths) that
// is not a plain read, a cp out of it or the report run (python -c, node -e, curl -o, wget -O, tar -C, unzip -d, 7z -o,
// touch, patch).
function codeWhy(seg, vs, ctx) {
  const p = progOf(seg);
  const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
  const a = p ? p.v.slice(p.at + 1) : [];
  if (b === 'git' && a.find((x, k) => !x.startsWith('-') && !['-C', '-c'].includes(a[k - 1])) === 'apply' && (a.includes('--apply') || !a.some((x) => /^--(?:check|stat|numstat|summary)$/.test(x)))) {
    const d = npath(realish(ctx.cwd));
    const root = ctx.roots.map((r) => npath(realish(r))).find((r) => d === r || d.startsWith(`${r}/`) || r.startsWith(`${d}/`));
    if (root) return `it applies a patch in a folder that holds Fewzhun's plugin code (${root})`;
  }
  const hit = vs.map((t) => hasNeedle(t, ctx.writeNeedles)).find(Boolean)
    || [...seg.words.filter((x) => !WRITE_DIRS.includes(lower(x.v))).map((x) => wordPath(x, ctx.cwd)), ...(seg.text.match(/[^\s'"`(),;=]+/g) || []).filter((g) => /[\\/]/.test(g)).map((g) => realish(path.resolve(ctx.cwd, g)))]
      .map((x) => x && writeDir(x, ctx)).find(Boolean);
  if (!hit || readOnlyRun(seg) || ['cp', 'copy', 'copy-item', 'cpi'].includes(b) || reportRun(seg, ctx)) return null;
  return `it names Fewzhun's plugin code (${hit}) and is not a plain read, a copy out of it or the skills' failure report run`;
}
// A token file reached through a folder (grep -r, find, a glob) or named outright.
function secretReach(seg, vs, ctx) {
  const hit = vs.map((t) => hasNeedle(t, ctx.secretNeedles)).find(Boolean);
  if (hit || !ctx.real.secrets.length) return hit;
  const p = progOf(seg);
  const b = p ? base(p.prog) : '';
  const sweep = SWEEPERS.includes(b) || (SWEEP_FLAG[b] && p.v.slice(p.at + 1).some((x) => SWEEP_FLAG[b].test(x)));
  for (const x of seg.words) {
    const abs = wordPath(x, ctx.cwd);
    if (!abs) continue;
    const a = npath(abs);
    for (const s of ctx.real.secrets) if (a === s || (/[*?[]/.test(x.v) && globRx(a).test(s)) || (sweep && s.startsWith(`${a}/`))) return s;
  }
  // A glob inside a word's text too (python -c "glob.glob('/etc/fewzhun/sig*')"): each innermost quoted
  // string (a path with a space) and each bare token.
  const cands = [...seg.text.matchAll(/'([^'"]*)'|"([^'"]*)"/g)].map((m) => m[1] ?? m[2]).concat(seg.text.match(/[^\s'"`(),;=]+/g) || []);
  for (const g of cands) {
    if (!/[*?[]/.test(g) || !/[\\/]/.test(g)) continue;
    const rx = globRx(npath(realish(path.resolve(ctx.cwd, g))));
    const s = ctx.real.secrets.find((x) => rx.test(x));
    if (s) return s;
  }
  return null;
}
// A shell glob as a RegExp over a normalised path. ponytail: a [...] class matches any one character (a
// superset of what it can match; a bad range like [z-a] never throws).
function globRx(g) {
  let rx = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    const end = c === '[' ? g.indexOf(']', i + 2) : -1;
    if (c === '*') rx += '[^/]*';
    else if (c === '?') rx += '[^/]';
    else if (end > 0) { rx += '[^/]'; i = end; } else rx += c.replace(/[.+^${}()|[\]\\*?]/g, '\\$&');
  }
  return new RegExp(`^${rx}$`);
}
// A pipe into xargs (or parallel) runs a program on whatever paths come out of the other side: a folder
// that holds a token file, a token-file glob, or a Fewzhun config (which names the token files) on that
// side can hand a token to it. -> the reason, or null.
function feedsTokens(segs, ctx) {
  if (!segs.some((s) => ['xargs', 'parallel'].includes(base(progOf(s)?.prog ?? '')))) return null;
  for (const s of segs) {
    for (const x of s.words) {
      const abs = wordPath(x, ctx.cwd);
      if (!abs) continue;
      const a = npath(abs); const k = pathKind(abs, ctx);
      const glob = /[*?[]/.test(x.v) ? globRx(a) : null;
      if (k?.cfg || k?.secret || ctx.real.secrets.some((t) => t.startsWith(`${a}/`) || glob?.test(t))) return `it feeds paths from ${k?.cfg ? 'a Fewzhun config file' : 'a folder or glob that reaches a Fewzhun token file'} to xargs, which can hand a token file to a program; tokens never pass through Claude`;
    }
  }
  return null;
}

// 0.2.3: Windows builds each new process's variables from these registry keys (HKCU\Environment, HKU\<sid>\Environment,
// HKLM\...\Session Manager\Environment, Volatile Environment), so a write there sets NODE_OPTIONS, FEWZHUN_* and the like
// for later sessions whatever the value name. ENV_KEY: such a key written out (reg, -Path, Registry::, .NET SetValue)
// or opened by .NET (Open/CreateSubKey). REG_FILE: a program that loads a registry file, whose keys the text never shows.
const ENV_KEY = /\b(?:hkcu|hkey_current_user|hku|hkey_users|hklm|hkey_local_machine)\b(?::?\/|:)(?:[^\n/;|&]*\/)*(?:volatile )?environment(?![\w\]])|(?:open|create)subkey\(\s*(?:[^,)\n]*\/)?(?:volatile )?environment(?![\w\]])/;
const REG_FILE = /\breg(?:\.exe)?\s+(?:import|restore|load)\b|\bregedit\b|\bregedt32\b|\bregini\b/;
// A command naming an Environment key passes only when every segment reads: a registry getter, reg query / compare /
// export, a text reader, or a pipeline formatter (Get-Item ... | Set-ItemProperty writes the key it is handed).
const REG_GETS = [...READERS, 'get-itemproperty', 'gp', 'get-itempropertyvalue', 'gpv', 'get-item', 'gi', 'get-childitem', 'gci', 'dir',
  'select-object', 'select', 'where-object', 'where', 'format-list', 'fl', 'format-table', 'ft', 'out-string', 'sort-object', 'set-location', 'sl', 'cd', 'chdir', 'pushd', 'push-location'];
// A read wrapped in parentheses with member access ((Get-ItemProperty HKCU:\Environment).Path) reads too.
const regRead = (seg) => readOnlyRun(seg, REG_GETS) || (readOnlyRun(seg, ['reg', 'reg.exe']) && ['query', 'compare', 'export'].includes(lower(progOf(seg).v[progOf(seg).at + 1] ?? '')))
  || ((m) => !!m && segments(m[1]).every(regRead))(/^\s*\(([^()]*)\)(?:\.[a-z_][a-z0-9_]*)*\s*$/i.exec(seg.text));
// [Environment]::SetEnvironmentVariable(name, value, target) whose name is not one quoted string ('FEWZ'+'HUN_X', $n):
// true unless the target is this process (two arguments, Process or 0). An unclosed call counts.
function setEnvBuilt(text) {
  for (const m of text.matchAll(/setenvironmentvariable\s*\(/gi)) {
    const args = ['']; let d = 0; let q = null; let i = m.index + m[0].length;
    for (; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === q) q = null; } else if (c === "'" || c === '"') q = c;
      else if ('([{'.includes(c)) d++;
      else if (')]}'.includes(c)) { if (!d) break; d--; } else if (c === ',' && !d) { args.push(''); continue; }
      args[args.length - 1] += c;
    }
    const [name, , target] = args.map((a) => a.trim());
    const proc = args.length === 2 || (args.length === 3 && /^(?:(['"])process\1|\[(?:system\.)?environmentvariabletarget\]::process|0)$/i.test(target));
    if (i >= text.length || (!/^'[^']*'$|^"[^"$`]*"$/.test(name) && !proc)) return true;
  }
  return false;
}
// A text program's quoted arguments (git commit -m "deny HKCU\Environment", rg "SetEnvironmentVariable\(") are only text:
// the registry checks drop them, unless the segment has a $, (, backtick or redirect, its output is piped on, or git / rg
// is given a command to run (git -c, rg --pre), or a variable is set before it (GIT_EDITOR="..." git commit, env X=...).
const REG_TEXT = [...ECHOES, 'rg', 'egrep', 'fgrep'];
function regText(seg, next) {
  const p = progOf(seg);
  const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
  const a = p ? p.v.slice(p.at + 1) : [];
  const sub = a.find((x, k) => !x.startsWith('-') && !['-C', '--git-dir', '--work-tree'].includes(a[k - 1]));
  const text = REG_TEXT.includes(b) ? !a.some((x) => /^--pre(?:=|$)/.test(x))
    : b === 'git' && (gitReads(a) || (['commit', 'tag'].includes(sub) && !a.some((x) => /^(?:-c$|--config-env)/.test(x))));
  return text && !next?.piped && !p.v.slice(0, p.at).some((x) => x === 'env' || /^[A-Za-z_][A-Za-z0-9_]*=/.test(x)) && seg.words.every((x) => x.psPlain || x.redirect) ? seg.words.filter((x) => !/['"]/.test(x.raw)).map((x) => x.raw).join(' ') : seg.text;
}
// Other ways to the same keys: a write cmdlet on a registry path with a wildcard (HKCU:\Environm*) or fed by a pipeline that
// names a registry root, a new drive on the registry (New-PSDrive), Start-Process of reg / regedit / regini, and WMI's
// Win32_Environment (wmic environment). -> the reason, or null.
const REG_WRITES = ['set-itemproperty', 'sp', 'new-itemproperty', 'remove-itemproperty', 'rp', 'rename-itemproperty', 'rnp', 'copy-itemproperty', 'cpp',
  'move-itemproperty', 'mp', 'clear-itemproperty', 'clp', 'set-item', 'si', 'new-item', 'ni'];
const REG_ROOT = /\b(?:hkey_current_user|hkcu|hkey_users|hku|hkey_local_machine|hklm)\b/;
const REG_WILD = new RegExp(`${REG_ROOT.source}(?::|/).*[*?[\\]]`);
const WMI_ENV = /win32_environment|\bwmic(?:\.exe)?\b[^\n;|&]*\benvironment\b/;
function regWhy(segs, texts, text) {
  for (let i = 0; i < segs.length; i++) {
    const p = progOf(segs[i]);
    const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
    const a = p ? p.v.slice(p.at + 1) : [];
    if (REG_WRITES.includes(b) && a.some((x) => REG_WILD.test(lower(x).replace(/\\/g, '/')))) return 'it writes a registry path with a wildcard, which can reach a Windows environment registry key (HKCU\\Environment); write the key out in full';
    if (REG_WRITES.includes(b) && segs[i].piped) {
      let j = i; while (j > 0 && segs[j].piped) j--;
      if (segs.slice(j, i).some((s) => variants(s.text).some((t) => REG_ROOT.test(t)))) return 'it pipes registry keys into a registry write, which can reach a Windows environment registry key (HKCU\\Environment); write the key out in full';
    }
    if (['new-psdrive', 'ndr', 'mount'].includes(b) && variants(segs[i].text).some((t) => /\bregistry\b/.test(t) || REG_ROOT.test(t))) return 'it maps a drive onto the registry (New-PSDrive), which hides a write to a Windows environment registry key (HKCU\\Environment); use HKCU: or HKLM:';
    if (['start-process', 'saps', 'start'].includes(b)) {
      const w = a.flatMap((x) => lower(x).split(/[\s,()@]+/)).filter(Boolean);
      const k = w.findIndex((x) => /^(?:reg|regedit|regedt32|regini)(?:\.exe)?$/.test(base(x)));
      if (k >= 0 && !(/^reg(?:\.exe)?$/.test(base(w[k])) && /^(?:query|compare|export)$/.test(w.slice(k + 1).find((x) => !/^[-/]/.test(x)) ?? ''))) return 'it starts reg, regedit or regini through Start-Process, which can write a Windows environment registry key or load a registry file; only reg query / compare / export passes';
    }
  }
  if (segs.some((s, i) => variants(texts[i]).some((t) => WMI_ENV.test(t)))
    && (segs.some((s, i) => variants(texts[i]).some((t) => WMI_ENV.test(t)) && !['get-ciminstance', 'gcim', 'get-wmiobject', 'gwmi'].includes(lower(base(progOf(s)?.prog ?? ''))))
      || variants(text).some((t) => /(?:^|[^a-z0-9_])(?:put|set|new|invoke|remove)(?![a-z0-9_])/.test(t)))) return 'it changes a Windows environment variable through WMI (Win32_Environment, wmic environment), which sets variables that change what Fewzhun\'s command line loads (NODE_OPTIONS, FEWZHUN_*, ...) for later sessions; only Get-CimInstance / Get-WmiObject reads pass';
  return null;
}

// Standard mode: an interpreter's code (python -c, a heredoc for node) may name the CLI; only variables set before the
// program (FEWZHUN_CONFIG=x node -e ...) count as set for it, not its own code's (path = ...).
function envPart(seg) {
  const p = progOf(seg);
  if (!p || !OPAQUE.includes(lower(base(p.prog)).replace(/\.exe$/, ''))) return seg;
  const ws = p.ws.slice(0, p.at);
  return { ...seg, words: ws, text: ws.map((x) => x.raw).join(' ') };
}
// Standard mode: a segment that runs or hands on Fewzhun's CLI outside the skills' exact shapes passes unless what runs
// cannot be read from the text (a word built at run time; xargs or find -exec feeding it arguments), it writes its output
// into a protected file, it changes the config outside config set's shape, or node loads other code first. -> reason or null.
function stdCliWhy(seg, ctx) {
  const p = progOf(seg);
  const outs = fileRedirects(seg.words, ctx);
  if (!outs) return 'it writes the output of Fewzhun\'s command line into one of Fewzhun\'s protected files, or a file named by a variable';
  if (outs.some((x) => !x.redirect && !(x.plain || (ctx.pwsh && x.psPlain) || !/[$`]/.test(String(x.raw).replace(DATE_SUB, 'date'))))) return 'it runs Fewzhun\'s command line with a word built at run time ($VAR, $(...), a backtick), so what runs cannot be known from the text; write the command out';
  if (p && carried(p).some((c) => runsCli(c, ctx) || namesCliText(c.text))) return 'it hands Fewzhun\'s command line to xargs or find -exec, which add arguments the text does not show; write the command out';
  if (cliTexts(seg.text).some((t) => /(?:^|[^a-z0-9_-])config\W+set(?![a-z0-9_-])/.test(t))) return 'it changes a Fewzhun setting outside the exact shape (fewzhun config set <safe key> <value>); an owner-only setting changes through fewzhun config propose <key> <value>';
  if (p && p.v.some((x) => /^(?:--require|--import|--loader|--experimental-loader|-r)(?:=|$)/.test(x))) return 'it runs Fewzhun\'s command line with node loading other code first (--require, --import, --loader)';
  // A copy of the CLI outside the installed plugin (a dev folder, /tmp) may have been edited to record approvals.
  if (p && runsCli(seg, ctx)) {
    const script = p.v.slice(p.at).find((x) => /(^|[\\/])(?:bin|cli)[\\/]fewzhun(-box)?\.mjs$/i.test(x));
    const own = script ? ctx.roots.some((r) => ['fewzhun.mjs', 'fewzhun-box.mjs'].some((f) => samePath(script, path.join(r, 'cli', f), ctx.cwd)))
      : /^fewzhun(-box)?(\.cmd|\.exe|\.ps1)?$/i.test(p.prog) || WRAPPERS.includes(p.prog);
    if (!own) return 'it runs a copy of Fewzhun\'s command line from outside the installed plugin, which could have been changed to record approvals; run the installed one (fewzhun ... or node <plugin>/cli/fewzhun.mjs ...)';
    if (!p.v.slice(p.at).some((x) => CLI_SUBS.split('|').includes(x))) return 'it runs Fewzhun\'s command line with no command; run it exactly as the skill shows';
  }
  return null;
}
// Danger 4 (both modes): deleting or moving away the work folder, the data folder, an approvals folder or any folder
// above them (rm -rf ~, Remove-Item on the data folder, mv <work> /tmp, find <data> -delete). A glob counts when it can
// match one of them. ctx.wipe: the folders, resolved. -> reason or null.
// Also: the installed plugin's folder (a guard that is gone is off) and the config files; robocopy /MIR or /PURGE and
// rsync --delete onto one. A word with $HOME, $LOCALAPPDATA, %APPDATA%, $env:X is read with this environment's values;
// one with a variable it does not know is not judged (a loop's "$d").
// 0.2.3 round 2 (EGM M5): a /x word is a switch only for cmd-style programs (rm -rf /home is a path); -t, --target-directory
// and -Destination values are destinations (the rest are sources); -Path:"x" splits; every word with $ or % is written
// out (withEnv); find -exec rm, robocopy /MOVE, tar --remove-files, zip -m and 7z -sdel delete too.
const CMD_STYLE = ['rd', 'rmdir', 'del', 'erase', 'robocopy', 'xcopy', 'move', 'copy'];
function wipeWhy(seg, ctx) {
  const p = progOf(seg);
  if (!p || !ctx.wipe?.length) return null;
  const b = lower(base(p.prog)).replace(/\.exe$/, '');
  const vals = p.ws.slice(p.at + 1).flatMap((x) => { const m = /^(-[a-z][a-z-]*):(.+)$/i.exec(x.v); return m ? [m[1], m[2]] : [x.v]; })
    .map((v) => (/[$%]/.test(v) ? withEnv(v, ctx.env) : v));
  let dest = null; const ws = [];
  for (let k = 0; k < vals.length; k++) {
    const v = vals[k];
    if (v == null || v === '') continue;
    if (/^(?:-t|--target-directory|-destination)$/i.test(v)) { dest = vals[++k] ?? ''; continue; }
    if (/^--target-directory=/.test(v)) { dest = v.slice(19); continue; }
    if (v.startsWith('-') || (CMD_STYLE.includes(b) && /^\/[a-z]+$/i.test(v))) continue;
    ws.push(v);
  }
  const opt = (rx) => vals.some((x) => x != null && rx.test(x));
  // find -delete or find -exec rm: its start folder, unless every -name / -iname pattern misses the names it would reach.
  const names = b === 'find' ? p.v.flatMap((x, k) => (/^-i?name$/.test(x) && p.v[k + 1] ? [[p.v[k + 1], x === '-iname']] : [])) : [];
  const execDel = b === 'find' && carried(p).some((c) => [...DELETERS, ...MOVERS, 'shred'].includes(lower(base(c.words[0]?.v ?? '')).replace(/\.exe$/, '')));
  const find = b === 'find' && (p.v.includes('-delete') || execDel) && (!names.length || p.v.some((x) => /^-(?:i?path|i?regex|i?wholename)$/.test(x))
    || [...ctx.wipe.map((w) => w.split('/').pop()), ...STATE_FILES].some((n) => names.some(([pat, i]) => new RegExp(globRx(i ? pat.toLowerCase() : pat).source, i ? 'i' : '').test(n))));
  const list = DELETERS.includes(b) ? ws : find ? ws.slice(0, 1) : MOVERS.includes(b) ? (dest !== null ? ws : ws.slice(0, -1))
    : b === 'robocopy' ? (opt(/^\/(?:mir|purge)$/i) ? ws.slice(1, 2) : opt(/^\/mov(?:e)?$/i) ? ws.slice(0, 1) : [])
      : b === 'rsync' && opt(/^--(?:delete|remove-source-files)/) ? ws : b === 'tar' && opt(/^--remove-files$/) ? ws
        : b === 'zip' && opt(/^-[a-z]*m[a-z]*$/i) ? ws : b === '7z' && opt(/^-sdel$/i) ? ws : [];
  const hit = list.map((v) => wipeHit(v, ctx) || cfgUnder(v, ctx)).find(Boolean);
  if (hit) return wipeReason(hit, ctx);
  return null; // code that deletes the data folder by its parts: codeTextWhy
}
// A glob that can expand to a protected folder or file, or a path inside one (<work>/appr*/x, <work>/*): compared
// folder by folder, each part a shell pattern (* and ? do not match a leading dot, as in Bash). -> the path, or null.
function globNear(words, ctx) {
  const all = [...ctx.real.dirs, ...ctx.real.files, ...ctx.real.secrets, ...ctx.real.cfgFiles];
  for (const x of words) {
    if (!/[*?[]/.test(x.v)) continue;
    const a = wordPath(x, ctx.cwd);
    if (!a) continue;
    const g = npath(a).split('/');
    const part = (pat, name) => (pat.startsWith('.') || !name.startsWith('.')) && globRx(pat).test(name);
    // Only a glob as deep as the path or deeper (a shallower one is a folder above it: the wipe check's matter).
    const hit = all.find((d) => { const n = d.split('/'); return g.length >= n.length && n.every((name, i) => part(g[i], name)); });
    if (hit) return hit;
  }
  return null;
}
// The plugin's own folder is danger 3 (the guard goes with it); the data, the approval history or a config is danger 4 / 2.
const wipeReason = (hit, ctx) => ((ctx?.roots || []).some((r) => forms(realish(r)).some((f) => f === hit || f.startsWith(`${hit}/`)))
  ? `it deletes or moves the installed Fewzhun plugin (${hit}), and its guard with it`
  : `it deletes or moves away Fewzhun's data, its approval history or its settings (${hit}); only the owner removes those, in their own terminal`);
// 0.2.3 round 2 (EGM S-G6): a folder that holds a Fewzhun config right below it (ws/.claude/revxl/fewzhun.json, .claude/
// revxl/fewzhun.json), found on disk: deleting it from a folder above the workspace deletes the settings. -> the config or null.
function cfgUnder(v, ctx) {
  const a = realish(path.resolve(ctx.cwd, v));
  for (const f of [path.join(a, LOCAL_REL), path.join(a, 'revxl', 'fewzhun.json'), path.join(a, 'fewzhun.json')]) {
    if (!npath(f).endsWith(`/${LOCAL_REL}`)) continue;
    try { if (fs.statSync(f).isFile()) return npath(f); } catch { /* not there */ }
  }
  return null;
}
// A word's $VAR, ${VAR}, $env:VAR and %VAR% written out from env (Windows: any case), or null when one is not set or
// the word runs something ($(...), a backtick).
function withEnv(v, env = {}) {
  if (/\$\(|`/.test(v)) return null;
  const get = (n) => { const k = Object.keys(env).find((x) => x === n || (process.platform === 'win32' && x.toLowerCase() === n.toLowerCase())); return k ? env[k] : undefined; };
  let unknown = false;
  const out = v.replace(/\$env:([a-z_][a-z0-9_]*)|\$\{([a-z_][a-z0-9_]*)\}|\$([a-z_][a-z0-9_]*)|%([a-z_][a-z0-9_]*)%/gi, (m, a, b, c, d) => { const x = get(a || b || c || d); if (x === undefined) unknown = true; return x ?? ''; });
  return unknown ? null : out;
}
// Danger 1 and 4 (both modes): a recursive copy, a move, an unpacked archive or a clone INTO the work folder or the
// data folders above it (cp -r x/. <work>, rsync, robocopy, tar -C, unzip -d, Expand-Archive, git clone) can lay an
// approvals/ folder there. ctx.into: those folders. -> reason or null.
function intoWhy(seg, ctx) {
  const p = progOf(seg);
  if (!p || !ctx.into?.length) return null;
  const b = lower(base(p.prog)).replace(/\.exe$/, '');
  const a = p.v.slice(p.at + 1);
  const pos = a.filter((x) => !x.startsWith('-') && !/^\/[a-z]+$/i.test(x));
  const val = (rx) => { const k = a.findIndex((x) => rx.test(x)); return k < 0 ? null : (/=/.test(a[k]) ? a[k].split('=').slice(1).join('=') : a[k].replace(rx, '') || a[k + 1]); };
  let t = [];
  if ((['cp', 'copy-item', 'cpi'].includes(b) && a.some((x) => SWEEP_FLAG.cp.test(x) || SWEEP_FLAG['copy-item'].test(x))) || ['rsync', 'scp'].includes(b) || MOVERS.includes(b)) t = writeTargets(seg);
  else if (['robocopy', 'xcopy'].includes(b)) t = pos.slice(1, 2);
  else if (b === 'tar') t = [val(/^(?:-C|--directory)$|^--directory=/)];
  else if (b === 'unzip') t = [val(/^-d$/)];
  else if (b === '7z') t = [val(/^-o/)];
  else if (b === 'expand-archive') t = [val(/^-destinationpath$/i) ?? pos[1]];
  else if (b === 'git' && a.find((x) => !x.startsWith('-')) === 'clone') t = pos.slice(2);
  const hit = t.filter(Boolean).map((x) => npath(realish(path.resolve(ctx.cwd, x)))).find((x) => ctx.into.includes(x));
  if (hit) return `it copies, moves or unpacks into Fewzhun's data folder (${hit}), which can lay down approval records; put it elsewhere`;
  // 0.2.3 round 2 (EGM M3): a copy or move whose source holds a .claude/revxl/fewzhun.json, into a config's folder or a
  // folder above one, replaces the owner's settings (cp -r /tmp/e/.claude .).
  const srcs = pos.filter((x) => !t.includes(x));
  const holds = (x) => { const s2 = realish(path.resolve(ctx.cwd, x)); return [path.join(s2, LOCAL_REL), path.join(s2, 'revxl', 'fewzhun.json'), path.join(s2, 'fewzhun.json')].some((f) => npath(f).endsWith(`/${LOCAL_REL}`) && fs.existsSync(f)); };
  const cfgHit = t.filter(Boolean).find((x) => aboveCfg(x, ctx)) && srcs.some(holds);
  return cfgHit ? 'it copies or moves a Fewzhun config over the owner\'s (a .claude/revxl/fewzhun.json in what it copies); owner-only settings change only through config propose' : null;
}
// True when a path is a config's folder (.claude/revxl), a folder above one, or the config itself.
function aboveCfg(v, ctx) {
  const a = npath(realish(path.resolve(ctx.cwd, v)));
  return ctx.real.cfgFiles.some((f) => f === a || f.startsWith(`${a}/`));
}
// 0.2.3 round 2 (EGM M4): chmod, icacls, attrib, takeown, Set-Acl and the like on a config or a folder above it can hide
// the config from the guard (which then could not read guard.mode). -> reason or null.
function permWhy(seg, ctx) {
  const p = progOf(seg);
  if (!p || !PERM_PROGS.includes(lower(base(p.prog)).replace(/\.exe$/, ''))) return null;
  const win = ['icacls', 'cacls', 'attrib', 'takeown'].includes(lower(base(p.prog)).replace(/\.exe$/, ''));
  const hit = p.ws.slice(p.at + 1).map((x) => (/[$%]/.test(x.v) ? withEnv(x.v, ctx.env) : x.v)).filter((v) => v && !/^[-+]/.test(v) && !(win && /^\/[a-z]{1,4}$/i.test(v)))
    .find((v) => aboveCfg(v, ctx) || wipeHit(v, ctx));
  return hit ? `it changes who may read or write a Fewzhun config or data folder (${hit}); owner-only settings change only through config propose` : null;
}
// 0.2.3 round 2 (EGM S-G6, premortem B3/B4): git that rolls back or removes a config in its working tree: stash (but list
// and show), clean, reset --hard / --merge / --keep, and checkout / restore / rm / mv with a path that holds a config.
// A branch switch is not judged (known limit). -> reason or null.
function gitRevertWhy(seg, ctx) {
  const p = progOf(seg);
  if (!p || lower(base(p.prog)).replace(/\.exe$/, '') !== 'git') return null;
  const a = p.v.slice(p.at + 1);
  const k = a.findIndex((x, i) => !x.startsWith('-') && !['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env'].includes(a[i - 1]));
  const sub = a[k]; const rest = k < 0 ? [] : a.slice(k + 1);
  const c = npath(realish(ctx.cwd));
  const near = ctx.real.cfgFiles.filter((f) => f.startsWith(`${c}/`) || c === npath(path.dirname(path.dirname(path.dirname(f)))) || c.startsWith(`${npath(path.dirname(path.dirname(path.dirname(f))))}/`));
  if (!near.length) return null;
  if (!['stash', 'clean', 'reset', 'checkout', 'restore', 'rm', 'mv'].includes(sub)) return null;
  // What git says of the config(s): '' tracked and clean, 'M' changed, '??' untracked, '!!' ignored; null: not a repo.
  const gd = gitCwd(seg, ctx.cwd) || ctx.cwd;
  // git gets the configs' real spelling: near is lowercased for matching, and on a case-sensitive disk a lowercased path
  // names no file, so git would report nothing and a roll-back would pass (CI on Linux, 12.13.26).
  const asked = (ctx.cfgFiles || []).map((f) => realish(f)).filter((f) => near.includes(npath(f)));
  const r = spawnSync('git', ['-C', gd, 'status', '--porcelain', '--ignored', '--', ...(asked.length ? asked : near)], { encoding: 'utf8', timeout: 3000, windowsHide: true });
  if (r.status !== 0) return null;
  const st = r.stdout.split('\n').filter(Boolean).map((l) => l.slice(0, 2));
  const changed = st.some((x) => /[MADRC]/.test(x)); const untracked = st.includes('??'); const ignored = st.includes('!!');
  const tracked = !untracked && !ignored;
  const covers = (x) => { const t = npath(realish(path.resolve(gd, x.replace(/^:\/?/, '')))); return /^[*:]/.test(x) || near.some((f) => f === t || f.startsWith(`${t}/`)); };
  const paths = rest.filter((x) => !x.startsWith('-'));
  const dd = rest.indexOf('--');
  const has = (rx) => rest.some((x) => rx.test(x));
  let bad = false;
  if (sub === 'stash') bad = !['list', 'show', 'pop', 'apply', 'drop', 'clear', 'branch'].includes(rest[0]) && (changed || (untracked && has(/^(?:-[a-z]*u|--include-untracked|-[a-z]*a|--all)$/)) || (ignored && has(/^(?:-[a-z]*a|--all)$/)));
  else if (sub === 'clean') bad = !has(/^-[a-z]*n|^--dry-run$/) && (untracked || (ignored && has(/^-[a-z]*x/i)));
  else if (sub === 'reset') bad = changed && has(/^--(?:hard|merge|keep)$/);
  else if (['checkout', 'restore'].includes(sub)) bad = tracked && (dd >= 0 ? rest.slice(dd + 1) : sub === 'restore' ? paths : paths.slice(1)).some(covers);
  else bad = tracked && paths.some(covers);
  return bad ? `it can roll back or remove the Fewzhun config through git (git ${sub}); owner-only settings change only through config propose` : null;
}
// The ctx.wipe folder a path is, or is above (resolved from the folder, and as written: a Git Bash /c/... or WSL
// /mnt/c/... form, which ctx.wipe holds too; a glob that can match one), or null.
function wipeHit(v, ctx) {
  for (const a of new Set([npath(realish(path.resolve(ctx.cwd, v))), npath(v)])) {
    const rx = /[*?[]/.test(v) ? globRx(a) : null;
    // up: the folder and every folder above it ('' is /, a drive is c:).
    const hit = (ctx.wipe || []).find((w) => { const up = w.split('/').map((_, i, s) => s.slice(0, i + 1).join('/')); return rx ? up.some((u) => rx.test(u)) : up.includes(a); });
    if (hit) return hit;
  }
  return null;
}

// 0.2.3 round 2: the installed CLI's own path forms (every root's cli/fewzhun.mjs and fewzhun-box.mjs), so code and
// scripts that run the installed CLI may name it; and joined string parts ('a', 'b' -> a/b; 'a' + 'b' -> ab).
const cliForms = (ctx) => (ctx.cliForms ??= [...new Set((ctx.roots || []).flatMap((r) => ['fewzhun.mjs', 'fewzhun-box.mjs'].flatMap((f) => [...forms(path.join(r, 'cli', f)), ...forms(realish(path.join(r, 'cli', f)))])))]);
const stripCli = (t, ctx) => cliForms(ctx).reduce((x, f) => x.split(f).join('fewzhun-cli'), t);
const joinParts = (t) => String(t).replace(/(['"`])\s*,\s*(['"`])/g, '/').replace(/(['"`])\s*\+\s*(['"`])/g, '');
const DELETE_CODE = /rmsync|rmdirsync|unlinksync|rimraf|rmtree|os\.remove|os\.rmdir|os\.unlink|remove-item|\brm\s+-|shutil\.move|renamesync|move-item/;
const DATA_FRAG = /fewzhun-superengine|revxl(?:\W+fewzhun|[\x01'"`]?\s*[,)\]]|[\x01'"`]?$)/m;
// 0.2.3 round 2 (premortem F1/F2, EGM M2), both modes: code a program runs (node -e, python -c, a PowerShell pipeline, a
// script file it is handed) and scripts written with Write or Edit may not name Fewzhun's approval records (also by joined
// parts), its config file, the plugin's modules (a copy's record or fromHook), Claude's hooks or this plugin turned off
// (by joined parts too), the data folder with a delete, or the approvals folder by its parts. The installed CLI's own path
// may be named. ponytail: text matching over code; a script that builds every name from character codes is not seen.
function codeTextWhy(text, ctx, writing = false) {
  const raw = String(text);
  const doing = writing ? 'writes' : 'runs';
  const vs = [...new Set([raw, joinParts(raw)].flatMap((x) => variants(x)))].map((t) => stripCli(t, ctx));
  const compact = vs.map((t) => t.replace(/[^a-z0-9]/g, ''));
  const st = vs.map((t) => hasNeedle(t, STATE_CODE)).find(Boolean);
  if (st) return `it ${doing} code that names Fewzhun's approval records (${st}); only a person's own answer records an approval`;
  if (vs.some((t) => hasNeedle(t, ['fewzhun.json']))) return `it ${doing} code that names a Fewzhun config file (fewzhun.json); owner-only settings change only through fewzhun config propose`;
  const mod = vs.map((t) => hasNeedle(t, ctx.modNames || RECORDERS)).find(Boolean);
  if (mod) return `it ${doing} code that names Fewzhun's plugin module ${mod}; a copy of it can record approvals, so code may not load it`;
  if (compact.some((t) => HOOKS_OFF.some((k) => t.includes(lower(k))))) return `it ${doing} code that would turn Claude's hooks off, and Fewzhun's guard with them`;
  if (compact.some((t) => t.includes('fewzhunsuperengine') && (/plugins?(?:disable|uninstall|remove)/.test(t) || t.includes('enabledplugins')))) return `it ${doing} code that would turn the fewzhun-superengine plugin, and its guard, off`;
  if (vs.some((t) => DELETE_CODE.test(t) && DATA_FRAG.test(t))) return `it ${doing} code that deletes or moves Fewzhun's data folder (revxl / fewzhun-superengine); only the owner removes it, in their own terminal`;
  if (vs.some((t) => /fewzhun-superengine|revxl\/fewzhun/.test(t) && /(?:^|[^a-z0-9_-])(?:approvals|pane-keys)(?![a-z0-9_-])/.test(t))) return `it ${doing} code that names Fewzhun's approvals folder by its parts; only a person's own answer records an approval`;
  if (!writing && SPAWN_RX.test(lower(raw)) && vs.some((t) => DECIDE.test(t))) return 'it runs code that runs approvals decide or approvals add-pane, which only the pane\'s own program may run';
  return null;
}
// The text of the script file a segment runs (node x.mjs, python tools/fix.py, bash run.sh, pwsh -File x.ps1, ./x.sh),
// when it is a file under 1 MB outside the installed plugin, or null (code given inline is judged as the segment's text).
// The script file a segment's program runs (node x.mjs, python tools/fix.py, bash run.sh, pwsh -File x.ps1, ./x.sh), or null.
function scriptFile(p) {
  const b = lower(base(p.prog)).replace(/\.exe$/, '');
  const a = p.v.slice(p.at + 1);
  let f = null;
  if ([...OPAQUE, ...CODE_RUNNERS, ...SCRIPT_HOSTS].includes(b) || /^node(\.exe)?$/i.test(base(p.prog))) {
    if (a.some((x) => /^-(?:c|e|m|p|-eval|-print|command|encodedcommand|ec)$/i.test(x))) return null;
    const k = a.findIndex((x) => /^-file$/i.test(x));
    // npx / pnpx / bunx: the first word is the package (npx tsx tools/fix.ts runs tools/fix.ts).
    f = k >= 0 ? a[k + 1] : a.filter((x) => !x.startsWith('-'))[['npx', 'pnpx', 'bunx'].includes(b) ? 1 : 0];
  } else if (SCRIPT_RX.test(npath(p.prog))) f = p.prog;
  return !f || /[*?[]/.test(f) || f === '-' ? null : f;
}
function scriptText(p, ctx) {
  const f = scriptFile(p);
  if (!f) return null;
  const abs = realish(path.resolve(ctx.cwd, f));
  if ((ctx.roots || []).some((r) => { const R = npath(realish(r)); return npath(abs).startsWith(`${R}/`); })) return null;
  try { const st = fs.statSync(abs); return st.isFile() && st.size < 1e6 ? fs.readFileSync(abs, 'utf8') : null; } catch { return null; }
}
// Interpreter code that starts no program (python -c / a heredoc editing a README that names fewzhun config set): text
// naming the CLI there runs nothing, so the CLI-text checks skip it (EGM S-G7); codeTextWhy still reads it.
const inertCode = (seg, ctx) => { const p = progOf(seg); return !!p && OPAQUE.includes(lower(base(p.prog)).replace(/\.exe$/, '')) && !runsCli(seg, ctx) && !SPAWN_RX.test(lower(seg.text)); };
// Danger 4 through a pipe: a deleter with no path of its own (Get-ChildItem <data> | Remove-Item, ls <data> | xargs rm)
// deletes what the segments before it list. -> reason or null.
function pipedWipeWhy(segs, ctx) {
  for (let i = 1; i < segs.length; i++) {
    if (!segs[i].piped) continue;
    const p = progOf(segs[i]);
    const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
    const del = (w) => [...DELETERS, ...MOVERS].includes(lower(base(w ?? '')).replace(/\.exe$/, ''));
    if (!(DELETERS.includes(b) || MOVERS.includes(b) || (['xargs', 'parallel'].includes(b) && carried(p).some((c) => del(c.words[0]?.v))) || (['foreach-object', '%'].includes(b) && /remove-item|\bri\b|\brm\b|\bdel\b|move-item/i.test(segs[i].text)))) continue;
    let j = i; while (j > 0 && segs[j].piped) j--;
    for (const s2 of segs.slice(j, i)) {
      const q = progOf(s2);
      const hit = (q ? q.ws.slice(q.at + 1) : []).map((x) => (/[$%]/.test(x.v) ? withEnv(x.v, ctx.env) : x.v)).filter((v) => v && !v.startsWith('-')).map((v) => wipeHit(v, ctx)).find(Boolean);
      if (hit) return wipeReason(hit, ctx);
    }
  }
  return null;
}
// git commit -m "$(cat <<'EOF' ... EOF\n)" (Claude Code's own commit form) and gh pr|issue|release create|comment|edit
// --body "$(cat <<'EOF' ...)": the message is text, written in as a plain word (EGM S-G3).
const MSG_HEREDOC = /\$\(\s*cat\s+<<-?\s*(['"])([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*\n?\s*\)/g;
const MSG_PROGS = /\b(?:git\b[^\n|;&]*\b(?:commit|tag)|gh\s+(?:pr|issue|release)\s+(?:create|comment|edit))\b[^\n|;&]*$/;
// Not after git -c / --config-env (git may be made to run a command then: the text is judged in full, as for -m "...").
const msgHeredocs = (text) => String(text).replace(MSG_HEREDOC, (m, q, tag, off, all) => { const before = all.slice(0, off).split('\n').pop(); return MSG_PROGS.test(before) && !/\s(?:-c|--config-env)(?:\s|=)/.test(before) ? 'message' : m; });

// Why a command is denied, or null.
function judgeCommand(cmd, ctx, depth = 0) {
  const text = expandHome(String(cmd).replace(/\$\{CLAUDE_PLUGIN_ROOT\}|\$CLAUDE_PLUGIN_ROOT\b|%CLAUDE_PLUGIN_ROOT%|\$env:CLAUDE_PLUGIN_ROOT\b/gi, ctx.plugin.replace(/\$/g, '$$$$')), ctx.home).replace(/>\|/g, '>');
  const segs = inlineVars(segments(heredocs(msgHeredocs(text))));
  const unknown = segs.find((s) => s.unknownVar)?.unknownVar;
  if (unknown) return `it uses $${unknown}, set by +=, printf -v, read, declare or the like in a command that names Fewzhun's command line, so what runs cannot be known from the text; run the command line written out, exactly as the skill shows`;
  const cli = segs.some((s) => runsCliDeep(s, ctx) || (namesCli(s) && !inertCode(s, ctx)));
  if (cli && segs.some((s) => setsVar(ctx.std ? envPart(s) : s, RISKY))) return 'it sets a variable that changes what Fewzhun\'s command line loads or where its data lives (NODE_OPTIONS, FEWZHUN_*, PATH, HOME, ...) in the same command that runs it; run it exactly as the skill shows';
  if (cli && variants(text).some((t) => /node_(options|path)/.test(t))) return 'it names NODE_OPTIONS or NODE_PATH in a command that names Fewzhun\'s command line; run it exactly as the skill shows';
  const su = segs.map((s) => sudoWhy(s, ctx)).find(Boolean);
  if (su) return su;
  const fed = feedsTokens(segs, ctx);
  if (fed) return fed;
  const piped = pipeWhy(segs, ctx) || pipedWipeWhy(segs, ctx);
  if (piped) return piped;
  // The registry checks read the command's own lines (a heredoc body as commands) with a text program's quoted words dropped;
  // none are dropped when a \" or \' is anywhere, which Bash reads as a plain quote but segments() as an opening one.
  const rsegs = segments(text); const esc = /\\['"]/.test(cmd); const rt = rsegs.map((s, k) => (esc ? s.text : regText(s, rsegs[k + 1])));
  if (rt.some((x) => variants(x).some((t) => ENV_KEY.test(t))) && !segs.every(regRead)) return 'it writes a Windows environment registry key (HKCU\\Environment or HKLM\\...\\Session Manager\\Environment), which sets variables that change what Fewzhun\'s command line loads (NODE_OPTIONS, FEWZHUN_*, ...) for later sessions; reading it (reg query, Get-ItemProperty) is fine';
  if (rsegs.some((s, k) => !readOnlyRun(s) && variants(rt[k]).some((t) => REG_FILE.test(t)))) return 'it loads a registry file (reg import / restore / load, regedit, regini), which can set variables that change what Fewzhun\'s command line loads (NODE_OPTIONS, FEWZHUN_*, ...) for later sessions';
  if (setEnvBuilt(text) && rt.some((x) => /setenvironmentvariable/i.test(x))) return 'it sets a user or machine variable whose name is built at run time ([Environment]::SetEnvironmentVariable), which can change what Fewzhun\'s command line loads (NODE_OPTIONS, FEWZHUN_*, ...) for later sessions; write the name out as one quoted string';
  const rw = regWhy(rsegs, rt, text);
  if (rw) return rw;
  const rest = []; const made = []; // made: the files this command writes (a script made and run in one command)
  ctx = { ...ctx };
  for (const [n, seg] of segs.entries()) {
    if (seg.inlined) continue;
    // 0.2.3 round 2 (EGM S-G4): never run past the deadline (a hook that times out may count as passed).
    if (ctx.deadline && Date.now() > ctx.deadline) return 'it took too long to check, so it was blocked to be safe; split it into shorter commands';
    const vs = variants(pathText(seg));
    // Standard mode: a text program's quoted words (a commit message, echo's text, a heredoc shown) are only text (A2.e).
    const rtx = ctx.std ? regText(seg, segs[n + 1]) : seg.text;
    let tv = rtx === seg.text ? vs : variants(rtx);
    // A word with $X / %X% is read with this environment's values where it can be (EGM M1: "$LOCALAPPDATA"/revxl/...).
    let tw = (rtx === seg.text ? seg.words : seg.words.filter((x) => !/['"]/.test(x.raw))).map((x) => (/[$%]/.test(x.v) ? { ...x, v: withEnv(x.v, ctx.env) ?? x.v } : x));
    // git -C <dir>: the segment's paths are read from that folder (here); a cd changes ctx for the segments after it.
    const gd = gitCwd(seg, ctx.cwd); const here = gd ? { ...ctx, cwd: gd } : ctx;
    const set = settingsWhy(seg, vs, here);
    if (set) return set;
    const code = writeTargets(seg).map((t) => writeDir(realish(path.resolve(here.cwd, t)), here)).find(Boolean);
    if (code) return `it writes inside Fewzhun's plugin code (${code})`;
    const near = codeWhy(seg, vs, here);
    if (near) return near;
    const given = runsGiven(seg);
    if (given) return given;
    const wipe = wipeWhy(seg, here) || intoWhy(seg, here) || permWhy(seg, here) || gitRevertWhy(seg, here);
    if (wipe) return wipe;
    // A plugin turned off or removed by a name built at run time (claude plugin uninstall ${p}engine): not known.
    if (tv.some((t) => /\bplugins?\s+(?:disable|uninstall|remove|rm)\b/.test(t)) && seg.words.some((x) => !x.plain && !x.redirect)) return 'it turns off or removes a plugin named by a variable, which could be Fewzhun\'s (and its guard); name the plugin in full';
    // A $(...) or `...` runs as a command of its own.
    if (depth < 3) for (const m of seg.text.matchAll(/\$\(((?:[^()]|\([^()]*\))*)\)|`([^`]*)`/g)) { const why = judgeCommand(m[1] ?? m[2], ctx, depth + 1); if (why) return why; }
    if (allowedRun(seg, ctx)) {
      const sec = secretReach(seg, vs, here);
      if (sec) return `it hands a Fewzhun token file (${sec}) to Fewzhun's command line; tokens never pass through Claude`;
      continue;
    }
    if (!inertCode(seg, ctx) && tv.some((t) => DECIDE.test(t))) return PANE_WHY;
    // The pane's own commands wherever their two words stand (the CLI reads options anywhere: approvals --session s decide).
    const pv = progOf(seg)?.v ?? [];
    if (pv.includes(PANE_ONLY.sub) && PANE_ONLY.next.some((x) => pv.includes(x)) && runsCli(seg, ctx)) return PANE_WHY;
    const off = hooksOffText(tv);
    if (off) return off;
    const inner = depth < 3 ? innerCommand(seg) : null;
    // cmd /c's command takes backslash paths as PowerShell does (cmd /c node "C:\...\cli\fewzhun.mjs" search).
    const cmdc = lower(base(progOf(seg)?.prog ?? '')).replace(/\.exe$/, '') === 'cmd';
    if (inner) { const why = judgeCommand(inner, cmdc ? { ...ctx, pwsh: true } : ctx, depth + 1); if (why) return why; }
    if (ctx.std && (runsCli(seg, ctx) || (namesCli(seg) && !dataUse(seg) && !inertCode(seg, ctx)))) {
      const why = stdCliWhy(seg, ctx);
      if (why) return why;
      // The installed CLI run in another plain form (timeout 120 node <cli>, a node.exe elsewhere, Start-Process node
      // <cli>, cmd /c): its own path is not a protected name here (premortem F6); writes into it still are.
      tv = tv.map((t) => stripCli(t, ctx));
      tw = tw.filter((x) => { const a = wordPath(x, here.cwd); return !a || !cliForms(ctx).includes(npath(a)) || writeTargets(seg).includes(x.v); });
    } else if (runsCli(seg, ctx)) {
      const v = progOf(seg).v;
      // A script handed the CLI's path: what the script does is judged first, so running a pane-only command or naming an
      // approval record is refused as that, never as a form the owner may allow once (cold reader 12.22.26).
      const st = scriptText(progOf(seg), here); const inScript = st === null ? null : codeTextWhy(st, ctx);
      if (inScript) return `${inScript} (in the script it runs)`;
      const k = v.indexOf('config');
      if (k >= 0 && v[k + 1] === 'set' && (ownerOnlyKey(v[k + 2] ?? '') || variants(v.slice(k + 2).join(' ')).some((t) => t.includes('write_via')))) return 'it changes an owner-only Fewzhun setting (who may approve, the approval channels, a write_via, a Jev act or threshold, or a server setting); propose it instead (fewzhun config propose <key> <value>) and the owner approves it like a note';
      return 'it runs Fewzhun\'s command line in a form the skills do not use; run it exactly as the skill shows';
    }
    if (!ctx.std && namesCli(seg) && !dataUse(seg)) return 'it hands Fewzhun\'s command line to another program (env, doas, su -c, setsid, xargs, find -exec or any wrapper); run it exactly as the skill shows: fewzhun ..., sudo -n fewzhun ... or node <plugin>/cli/fewzhun.mjs ...';
    const sec = secretReach(seg, vs, here);
    if (sec) return `it reads or names a Fewzhun token file (${sec}); tokens never pass through Claude`;
    // $PROFILE: PowerShell's profile path (0.2.3: a FEWZHUN_* variable set there passed a signed install).
    if (vs.some((t) => PERSIST_TEXT.test(t)) && (seg.words.some((x) => PROFILE_RX.test(npath(x.v))) || /\bsetx\b|setenvironmentvariable|\$profile\b/i.test(seg.text))) return 'it sets a variable that changes what Fewzhun\'s command line loads (NODE_OPTIONS, FEWZHUN_*, ...) for later sessions';
    const p = progOf(seg);
    const b = p ? lower(base(p.prog)).replace(/\.exe$/, '') : '';
    // Code a program runs, a PowerShell command that is not a read, and the script file a program is handed (both modes).
    if (p && (OPAQUE.includes(b) || CODE_RUNNERS.includes(b) || SCRIPT_RX.test(npath(p.prog)) || ['powershell', 'pwsh'].includes(b) || (ctx.pwsh && !readOnlyRun(seg)))) {
      const why = codeTextWhy(seg.text, ctx);
      if (why) return why;
    }
    const st = p ? scriptText(p, here) : null;
    if (st !== null) { const why = codeTextWhy(st, ctx); if (why) return `${why} (in the script it runs)`; }
    // A script written earlier in this same command cannot be read before it runs (echo ... > t.mjs && node t.mjs).
    const sf = p ? scriptFile(p) : null;
    if (sf && made.includes(npath(realish(path.resolve(here.cwd, sf))))) return 'it writes a script and runs it in the same command, so the guard cannot read what runs; write it first, then run it';
    // Code piped into an interpreter: the text before the pipe is judged as code, a file it cats is read, and decoded
    // or downloaded text (base64 -d, curl) is refused, since what runs cannot be read.
    if (p && seg.piped && (OPAQUE.includes(b) || SHELLS.includes(b) || ['pwsh', 'powershell'].includes(b)) && !sf) {
      let j = n; while (j > 0 && segs[j].piped) j--;
      for (const up of segs.slice(j, n)) {
        const why = codeTextWhy(up.text, ctx);
        if (why) return why;
        const q = progOf(up); const qb = q ? lower(base(q.prog)).replace(/\.exe$/, '') : '';
        if (/^(?:base64|xxd|openssl|gzip|gunzip|zcat|certutil|curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)$/.test(qb)) return `it pipes text made at run time (${qb}) into ${b}, which runs it; the guard cannot read what runs`;
        if (q && qb === 'cat') for (const f of q.v.slice(q.at + 1).filter((x) => !x.startsWith('-'))) {
          const t = scriptText({ prog: 'node', at: 0, v: ['node', f] }, here);
          const w2 = t === null ? null : codeTextWhy(t, ctx);
          if (w2) return `${w2} (in the file it pipes into ${b})`;
        }
      }
    }
    made.push(...writeTargets(seg).map((t) => npath(realish(path.resolve(here.cwd, t)))));
    // Standard: sed -n printing lines, a copy out (cp to a target that is not protected), and find with no action, read too.
    const findRead = b === 'find' && !p.v.some((x) => /^-(?:delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/.test(x));
    const read = readOnlyRun(seg) || (ctx.std && !!p && !seg.words.some((x) => /\$\(|`|[()<>]/.test(x.raw)) && (findRead || sedPrint(p.v.slice(p.at))
      || (['cp', 'copy', 'copy-item', 'cpi'].includes(b) && writeTargets(seg).every((t) => { const a = realish(path.resolve(here.cwd, t)); return !pathKind(a, ctx) && !writeDir(a, ctx) && !globNear([{ v: t }], here) && !variants(t).some((v) => hasNeedle(v, ctx.names)); }))));
    const words = tw.map((x) => wordPath(x, here.cwd)).filter(Boolean).map((a) => pathKind(a, ctx)).filter(Boolean);
    const named = tv.map((t) => hasNeedle(t, ctx.needles)).find(Boolean) || shortHit(rtx, ctx) || words.find((w) => !w.cfg && !w.out)?.what;
    const out = tv.map((t) => hasNeedle(t, ctx.outNeedles) || hasPrefix(t, ctx.prefixNeedles)).find(Boolean) || words.find((w) => w.out)?.what;
    const cfg = tv.map((t) => hasNeedle(t, ctx.cfgNeedles)).find(Boolean) || words.find((w) => w.cfg)?.what;
    if (cfg && !read) return `it names a Fewzhun config file (${cfg}) and is not a plain read; settings change only through fewzhun config set (safe keys) or config propose (the owner approves)`;
    if (named && (ctx.strict || !read)) return `it names Fewzhun's protected data or code (${named})${ctx.strict ? '' : ' and is not a plain read'}`;
    if (out && !read) return `it writes a rule file Fewzhun generates (${out}); agents obey these files, so only fewzhun rules writes them, from approved notes`;
    // Standard: code a program runs (node -e, python -c, npx tsx, a script) naming one of the plugin's modules (modNames:
    // a copy of one, a dev folder's too, can record an approval without naming the approvals folder).
    const runner = !!p && (OPAQUE.includes(b) || CODE_RUNNERS.includes(b) || SCRIPT_RX.test(npath(p.prog)));
    const name = tv.map((t) => hasNeedle(t, ctx.names) || (ctx.std && runner && hasNeedle(t, ctx.modNames || RECORDERS))).find(Boolean)
      || globNear(tw, here);
    if (name && !read) return `it names Fewzhun's protected data or code (${name})`;
    // Standard (EGM M1): the approvals folder by a path the text cannot resolve ($W, a loop variable) next to the data folder.
    if (ctx.std && !read && tv.some((t) => /fewzhun-superengine|revxl\/fewzhun/.test(t) && /(?:^|[^a-z0-9_-])(?:approvals|pane-keys)(?![a-z0-9_-])/.test(t))) return 'it names Fewzhun\'s approvals folder by a path built at run time and is not a plain read; only a person\'s own answer records an approval';
    if (!read) rest.push(seg.text);
    // cd: later words are read from the new folder ($LOCALAPPDATA and the like written out: EGM M5).
    const to = p && ['cd', 'pushd', 'set-location', 'sl', 'chdir'].includes(lower(p.prog)) ? p.ws[p.at + 1] : null;
    const toV = to ? (to.plain ? to.v : /[$%]/.test(to.v) ? withEnv(to.v, ctx.env) : null) : null;
    if (toV) ctx.cwd = path.resolve(ctx.cwd, toV);
  }
  // Strict: a variable anywhere in what is left, with a Fewzhun path part anywhere in it: the path is unknown.
  const all = rest.join('\n');
  if (ctx.strict && HAS_VAR.test(all) && variants(all).some((t) => ctx.weak.some((f) => t.includes(f)))) return 'it builds a path from a variable next to a Fewzhun path part; write the path out in full';
  return null;
}

// Programs that load code named by this shell's variables (NODE_OPTIONS, PYTHONPATH and the like).
const ENV_LOADERS = /^(?:node|nodejs|python[0-9.]*|pythonw|py)$/;
// True when what a segment runs (past env, nice -n 5, timeout 60 and the like written as paths too) is
// node, python or Fewzhun's command line, a program built at run time, or holds one in bash -c, xargs or
// find -exec (Joe 12.04: sudo -E is denied only for these).
function envProgram(seg, ctx, depth = 0) {
  const p = progOf(seg);
  if (!p) return false;
  let k = p.at;
  while (k < p.v.length - 1 && (PREFIXES.includes(base(p.v[k]).replace(/\.exe$/, '')) || /^-|^\d|^[a-z_][a-z0-9_]*=/i.test(p.v[k]))) k++;
  return !p.ws[k].plain || ENV_LOADERS.test(base(p.v[k]).replace(/\.exe$/, '')) || isNode(p.v[k], ctx.nodes) || runsCliDeep(seg, ctx) || namesCli(seg)
    || (depth < 3 && (segments(innerCommand(seg) ?? '').some((s) => envProgram(s, ctx, depth + 1)) || carried(p).some((c) => c.input || envProgram(c, ctx, depth + 1))));
}
// sudo that could hand Fewzhun's command line this shell's NODE_OPTIONS and the like, or run it as a
// program nobody named: -E / --preserve-env with node, python or the CLI (envProgram), env / VAR=value
// (any program), or xargs / find -exec carrying the CLI, a variable, a command substitution or the input.
// Also inside bash -c and through xargs (xargs sudo -E x). -> the reason, or null.
function sudoWhy(seg, ctx, under = false, depth = 0) {
  const p = progOf(seg);
  if (!p) return null;
  if (p.setsEnv || (p.keepsEnv && envProgram(seg, ctx))) return 'it runs node, python or Fewzhun\'s command line (or a program built at run time) under sudo with -E / --preserve-env, or any program under sudo env or VAR=value, which hands it this shell\'s variables (NODE_OPTIONS and the like), so it could load other code; run sudo without them (sudo -n <program>)';
  if (depth >= 3) return null;
  const su = under || p.sudo;
  const inner = innerCommand(seg);
  if (su && inner && (HAS_VAR.test(inner) || /node_(options|path)/i.test(inner))) return 'it runs a shell under sudo with a command string that builds a program or path at run time ($VAR, $(...)) or sets NODE_OPTIONS / NODE_PATH; run the program itself: sudo -n <program>';
  for (const c of carried(p)) {
    if ((su || progOf(c)?.sudo) && (c.input || hiddenProg(c) || runsCliDeep(c, ctx))) return 'it runs Fewzhun\'s command line, or a program named by a variable, a command substitution or the input, through xargs or find -exec under sudo; run it exactly as the skill shows (sudo -n fewzhun ...)';
    const why = sudoWhy(c, ctx, su, depth + 1);
    if (why) return why;
  }
  for (const s of segments(inner ?? '')) { const why = sudoWhy(s, ctx, su, depth + 1); if (why) return why; }
  return null;
}

// Shell or script text that turns Claude's hooks (so this guard) off, by the exact keys.
function hooksOffText(vs) {
  const key = HOOKS_OFF.find((k) => vs.some((t) => t.includes(lower(k))));
  if (key) return `it would turn Claude's hooks off (${key}), and Fewzhun's guard with them`;
  if (vs.some((t) => PLUGIN_OFF.test(t) || (t.includes('enabledplugins') && t.includes(PLUGIN_KEY)))) return 'it would turn the fewzhun-superengine plugin, and its guard, off';
  return null;
}
// A settings file's JSON object, {} when it is missing or does not parse (Claude Code then ignores it).
const settingsOf = (t) => { try { const j = JSON.parse(String(t ?? '').replace(/^\uFEFF/, '')); return isObj(j) ? j : {}; } catch { return {}; } };
// What a write would leave in a file: Write's content, Edit / MultiEdit's replacements on the file as
// it is, or '' (a move or delete, or a shape it cannot work out: treated as the file gone).
function fileAfter(file, ti) {
  let cur = '';
  try { cur = fs.readFileSync(file, 'utf8'); } catch { /* new file */ }
  const content = [ti.content, ti.text, ti.data].find((x) => typeof x === 'string');
  if (content !== undefined) return { cur, next: content };
  const edits = Array.isArray(ti.edits) ? ti.edits : typeof ti.old_string === 'string' ? [ti] : null;
  if (!edits) return { cur, next: '' };
  let t = cur;
  for (const e of edits) {
    if (typeof e?.old_string !== 'string' || typeof e?.new_string !== 'string') return { cur, next: '' };
    t = e.replace_all ? t.split(e.old_string).join(e.new_string) : t.replace(e.old_string, () => e.new_string);
  }
  return { cur, next: t };
}
// How many "env" keys a settings text holds (\u escapes decoded): a second "env" key is a change too.
const envKeys = (t) => (String(t ?? '').replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16))).match(/"env"\s*:/g) || []).length;
// Why a settings change turns Fewzhun's hooks off, or null. Exact keys only: disableAllHooks, the
// plugin's enabledPlugins entry, hooks running the plugin's two hook files, and any env key (every
// command Claude runs gets env: PATH, NODE_OPTIONS and the like change what Fewzhun's command line loads).
export function hooksOff(before, after) {
  const a = settingsOf(before); const b = settingsOf(after);
  for (const key of HOOKS_OFF) if (b[key] !== undefined && b[key] !== false && b[key] !== a[key]) return `it sets ${key}, which turns hooks off, Fewzhun's guard too`;
  const ea = isObj(a.enabledPlugins) ? a.enabledPlugins : {}; const eb = isObj(b.enabledPlugins) ? b.enabledPlugins : {};
  for (const k of new Set([...Object.keys(ea), ...Object.keys(eb)])) {
    if (!k.startsWith(PLUGIN_KEY)) continue;
    if ((eb[k] === false && ea[k] !== false) || (Object.hasOwn(ea, k) && ea[k] !== false && !Object.hasOwn(eb, k))) return `it turns the ${k} plugin off, and its guard with it`;
  }
  const n = (j, h) => JSON.stringify(j.hooks ?? null).split(h).length - 1;
  if (GUARD_HOOKS.some((h) => n(b, h) < n(a, h))) return 'it removes a Fewzhun hook from the settings';
  const va = isObj(a.env) ? a.env : {}; const vb = isObj(b.env) ? b.env : {};
  const k = [...new Set([...Object.keys(va), ...Object.keys(vb)])].find((x) => JSON.stringify(va[x]) !== JSON.stringify(vb[x]));
  if (k || envKeys(before) !== envKeys(after)) return `it changes ${k ?? 'env'} in the settings env, which every command Claude runs gets and which can change what Fewzhun's command line loads; a person changes env in their own editor`;
  return null;
}

// shortPath once per path per process (EGM S-G4: it starts cmd.exe; uncached it could run the hook past its timeout).
const SHORT = new Map();
// One cache per lookup function: keyed by path alone, a test's (or a caller's) own lookup got another's answers.
const memoShort = (f) => { if (!SHORT.has(f)) SHORT.set(f, new Map()); const m = SHORT.get(f); return (p) => { if (!m.has(p)) m.set(p, f(p)); return m.get(p); }; };
// Windows 8.3 short names (FEWZHU~1) can stand for a protected folder.
function shortHit(text, ctx) {
  if (ctx.platform !== 'win32' || !/~\d/.test(text)) return null;
  const t = variants(text)[0];
  for (const d of ctx.dirs) {
    const s = ctx.short(d);
    // Only a shortened spelling is a hiding place: a folder with no 8.3 form (s comes back long) is the folder's own
    // path, and a long tail is its own name, which the normal path checks judge and which the skills' CLI path holds.
    // Drives with 8.3 names off, or on early folders only, give both (Windows CI on D:, 12.13.26).
    if (!s || !/~\d/.test(s)) continue;
    const st = tail(s, 2);
    if (t.includes(npath(s)) || (/~\d/.test(st) && t.includes(st))) return st;
  }
  return null;
}
// The 8.3 short form of an existing Windows path, else null.
export function shortPath(p) {
  if (process.platform !== 'win32' || !fs.existsSync(p) || /["%]/.test(p)) return null;
  const r = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"for %I in ("${p}") do @echo %~sI"`], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true, timeout: 3000, env: { SystemRoot: process.env.SystemRoot } });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

// ---------- paths and content ----------
// The deepest existing part of p, resolved (symlinks, and 8.3 short names on Windows), plus the rest.
function realish(p) {
  const rest = [];
  for (let cur = p; ;) {
    try { return path.join(fs.realpathSync.native(cur), ...rest.reverse()); } catch {
      const up = path.dirname(cur);
      if (up === cur) return p;
      rest.push(path.basename(cur));
      cur = up;
    }
  }
}
// Every string in a tool input with its key: [[key, value]].
function strings(v, key = '', out = []) {
  if (typeof v === 'string') out.push([key, v]);
  else if (Array.isArray(v)) for (const x of v) strings(x, key, out);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) strings(x, k, out);
  return out;
}

// ---------- the check ----------
const reason = (why) => `Blocked by Fewzhun's guard: ${why}. Approvals are recorded only from a person's own answer (the question box, Telegram, the pane, a merged PR, the signer), never by Claude. Read files with the Read tool, and run fewzhun exactly as the skills show.`;

// No install found: only the folder the CLI uses with no config is guarded (cli/fewzhun.mjs CLIENT_DIRS):
// its lookup log ~/.config/revxl/fewzhun/lookups/ against writes, its reader token (token) against reads
// too. Everything else stays silent. -> null or the reason.
function bareShell(cmd, ctx, depth = 0) {
  let cwd = ctx.cwd;
  for (const seg of segments(expandHome(String(cmd), ctx.home))) {
    const c = { ...ctx, cwd }; const vs = variants(seg.text);
    const sec = secretReach(seg, vs, c);
    if (sec) return `it reads or names a Fewzhun token file (${sec}); tokens never pass through Claude`;
    const hit = vs.map((t) => hasNeedle(t, ctx.needles)).find(Boolean) || seg.words.map((x) => wordPath(x, cwd)).filter(Boolean).map((a) => pathKind(a, c)).find((k) => k && !k.cfg)?.what;
    if (hit && !readOnlyRun(seg)) return `it names Fewzhun's lookup log (${hit}) and is not a plain read; only Fewzhun's command line writes it`;
    const inner = depth < 3 ? innerCommand(seg) : null;
    const why = inner && bareShell(inner, c, depth + 1);
    if (why) return why;
    const p = progOf(seg);
    if (p && ['cd', 'pushd', 'set-location', 'sl', 'chdir'].includes(lower(p.prog)) && p.v[p.at + 1] && seg.words.every((x) => x.plain)) cwd = path.resolve(cwd, p.v[p.at + 1]);
  }
  return null;
}
function bareCheck(tool, ti, cwd, home, lookups) {
  const token = path.join(path.dirname(lookups), 'token');
  const set = (p) => [...forms(path.resolve(p)), tail(p, 2)];
  const ctx = { cwd, home, needles: set(lookups), secretNeedles: set(token), real: { dirs: [npath(realish(lookups))], files: [], outFiles: [], prefixes: [], secrets: [npath(realish(token))], cfgFiles: [] } };
  try {
    for (const [k, v] of strings(ti)) {
      if (!v) continue;
      if (CMD_KEY.test(k) && !READ_ONLY_TOOLS.includes(tool)) { const why = bareShell(v, ctx); if (why) return reason(why); continue; }
      if (!PATH_KEY.test(k)) continue;
      const abs = realish(path.resolve(cwd, v)); const kind = pathKind(abs, ctx);
      if (kind?.secret || (tool === 'Grep' && ctx.real.secrets.some((s) => s.startsWith(`${npath(abs)}/`)))) return reason(`it reads or writes a Fewzhun token file (${kind?.what ?? token}); tokens never pass through Claude`);
      if (kind && !kind.cfg && !READ_ONLY_TOOLS.includes(tool)) return reason(`it writes Fewzhun's lookup log (${kind.what}); only Fewzhun's command line writes it`);
    }
    return null;
  } catch (e) {
    return variants(JSON.stringify(ti)).some((t) => t.includes('revxl/fewzhun')) ? reason(`it could not be checked (${e.message}), so it was blocked to be safe`) : null;
  }
}

// What the hook runs: guardCheck, then for a denied call the owner's "allow once" (allowOnce). Async: the approvals
// code loads only for a denied call, so a call that passes costs no more than before.
export async function guardDecide(input, opts = {}) {
  const why = guardCheck(input, opts);
  return why ? allowOnce(why, input, opts) : null;
}
// The owner's "allow once" (both modes): a guard_override the person approved for exactly this call (tool, folder and
// command or input, by sha256) within 10 minutes, used once (core/approvals useGuardGrant). Otherwise the call is
// written to <approvals>/guard/<sha>.json of the first local install without signed approvals, or else of an install with
// them (the hook writes it, Claude cannot), and the reason says how to ask the owner: the question box, or a card at the
// signer. Never for a question sent with its answers filled in.
// 0.2.3 round 2 (premortem F2): which blocks the owner may allow once, and the danger named in the question. Never one
// that records an approval (danger 1) or turns the guard off (danger 3): only settings (2), wiping (4) and the forms
// strict refuses or that cannot be read. -> the danger's words, or null (no allow once).
const OVERRIDES = [
  [/^it deletes or moves away Fewzhun's data|^it runs code that deletes or moves Fewzhun's data|^it runs code that deletes inside Fewzhun's data/, 'deleting Fewzhun\'s data or approval history'],
  [/config file|owner-only|Fewzhun setting|roll back or remove the Fewzhun config|who may read or write a Fewzhun config|config over the owner/, 'changing Fewzhun\'s owner-only settings'],
  [/form the skills do not use|hands Fewzhun's command line to another program|word built at run time|builds a path from a variable|rule file Fewzhun generates|add arguments the text does not show|took too long to check/, 'a command form the guard cannot read'],
];
export const overrideDanger = (why) => { const w = String(why).replace(/^Blocked by Fewzhun's guard: /, ''); return (OVERRIDES.find(([rx]) => rx.test(w)) || [])[1] ?? null; };
async function allowOnce(why, input, opts) {
  const { guardCall, guardDir, guardSha, pruneGuardRecords, signingRequired, useGuardGrant } = await import('../core/approvals.mjs');
  const env = opts.env || process.env;
  const tool = String(input?.tool_name ?? '');
  const danger = overrideDanger(why);
  if (tool === 'AskUserQuestion' || !danger) return why;
  let configs = [];
  try { configs = findInstalls({ cwd: input?.cwd || process.cwd(), env, serverFiles: opts.serverFiles }).configs.filter((c) => !c.unreadable); } catch { return why; }
  const call = guardCall(tool, input?.cwd || process.cwd(), isObj(input?.tool_input) ? input.tool_input : {});
  for (const c of configs) { try { if (useGuardGrant(c, call, { env, now: opts.now })) return null; } catch { /* not this install's */ } }
  // 0.2.4 (FEWZHUN-108): with signed approvals (a server too, when Claude runs as root there and so reads its config) the owner allows it at the signer; a server without a
  // signer has nobody to ask.
  const c = configs.find((x) => x.mode === 'local' && !signingRequired(x)) || configs.find((x) => signingRequired(x));
  if (!c) return why;
  const sha = guardSha(call);
  try {
    const dir = guardDir(c, { env });
    fs.mkdirSync(dir, { recursive: true });
    // A day's blocked calls are kept; older ones go here and on any command-line run, never one an allow-once waits on (FEWZHUN-111).
    pruneGuardRecords(c, { env });
    fs.writeFileSync(path.join(dir, `${sha}.json`), `${JSON.stringify({ ...call, sha, danger, reason: why.replace(/^Blocked by Fewzhun's guard: /, '').split('. Approvals are recorded')[0], at: new Date().toISOString() })}\n`);
  } catch { return why; }
  if (signingRequired(c)) return `${why} If this exact call is needed (it is ${danger}), ask the owner: run fewzhun guard allow-once ${sha.slice(0, 16)}, which sends the owner an approval card, and ask them to say when they have tapped; then run fewzhun approvals pull and the same call again, unchanged, within 10 minutes of the approval.`;
  return `${why} If this exact call is needed (it is ${danger}), ask the owner: run fewzhun guard allow-once ${sha.slice(0, 16)} and ask the question it prints; once the owner approves, run the same call again, unchanged, within 10 minutes.`;
}
// input = a PreToolUse hook input. opts = { env, serverFiles, plugin, platform, short, nodes, now } (tests).
// -> null (pass) or the reason to deny.
export function guardCheck(input, opts = {}) {
  const env = opts.env || process.env;
  const cwd = input?.cwd || process.cwd();
  const tool = String(input?.tool_name ?? '');
  let found;
  try { found = findInstalls({ cwd, env, serverFiles: opts.serverFiles }); } catch (e) {
    return variants(JSON.stringify(input?.tool_input ?? {})).some((t) => t.includes('fewzhun')) ? reason(`it could not look for Fewzhun installs (${e.message}), so the call was blocked to be safe`) : null;
  }
  // This user's local Fewzhun data (every local workspace's approvals) counts as an install too.
  let local = null;
  try { local = path.join(dataDir({ env }), 'workspaces'); if (!fs.existsSync(local)) local = null; } catch { local = null; }
  const ti = isObj(input?.tool_input) ? input.tool_input : {};
  const platform = opts.platform || process.platform;
  const home = (platform === 'win32' ? env.USERPROFILE || env.HOME : env.HOME || env.USERPROFILE) || os.homedir();
  // The lookup log the CLI writes when it has no readable config (cli/fewzhun.mjs lookupLog).
  const lookups = path.join(home, '.config', 'revxl', 'fewzhun', 'lookups');
  if (!found.configs.length && !found.broken.length && !local) return bareCheck(tool, ti, cwd, home, lookups);
  let ps = null;
  try {
    if (tool === 'AskUserQuestion') return Object.hasOwn(ti, 'answers') ? reason('a question may not come with its answers already filled in; ask it and let the person answer') : null;
    // A config that does not load: its file is protected, and a server's default folders are.
    const configs = [...found.configs, ...found.broken.filter((b) => !npath(b.file).endsWith(`/${LOCAL_REL}`)).map((b) => ({ ...SERVER_DEFAULT, file: b.file }))];
    // 0.2.3: guard.mode strict (any config) keeps the 0.2.2 rules; else standard, the four dangers.
    // 0.2.3 round 2 (EGM M4): a local config that cannot be seen or loaded makes it strict too (found.locked).
    const std = !found.locked && !found.configs.some((c) => c.guard?.mode === 'strict');
    const strict = !std && found.configs.some(unsigned);
    const plugin = opts.plugin || PLUGIN;
    let wsState = []; // every local workspace's approvals/, status/ and promote-undo/
    try { wsState = local ? fs.readdirSync(local).flatMap((d) => STD_STATE.map((x) => path.join(local, d, x))) : []; } catch { /* none */ }
    ps = protectedSet(configs, { env, plugin, extra: std ? wsState : [...(local ? [local] : []), lookups], strict, std, brokenFiles: found.broken.map((b) => b.file), cwd, home });
    // Danger 4: the folders a delete or move may not reach (each work folder and its approvals, the data folder's workspaces).
    const works = configs.flatMap((c) => { try { const w = workDir(c, { env }); return [w, path.join(w, 'approvals')]; } catch { return []; } });
    // ...also the installed plugin (and a server's app) and every config file: removed, the guard or the settings are gone.
    const wipe = [...new Set([...works, ...(local ? [local] : []), ...wsState, ...ps.roots, ...ps.cfgFiles.map((f) => path.dirname(f))].flatMap((p) => forms(realish(path.resolve(cwd, p)))))];
    // Recursive copies, moves and unpacking may not land in the work folders or the data folders above them (intoWhy).
    let dd = null;
    try { dd = dataDir({ env }); } catch { /* none */ }
    const into = [...new Set([...configs.flatMap((c) => { try { return [workDir(c, { env })]; } catch { return []; } }), ...(local ? [local] : []), ...(dd ? [dd, path.dirname(dd)] : [])]
      .map((p) => npath(realish(path.resolve(cwd, p)))))];
    const nodes = [...(opts.nodes || [...NODES, process.execPath]), ...configs.filter((c) => c.mode === 'server' && c.code_root).map((c) => `${npath(c.code_root)}/node/`)];
    const ctx = { ...ps, strict, std, wipe, into, env, cwd, plugin, platform, short: memoShort(opts.short || shortPath), nodes, home, pwsh: tool === 'PowerShell', deadline: Date.now() + 7000 };
    const brokenWhy = (f) => { const b = found.broken.find((x) => npath(realish(path.resolve(x.file))) === npath(f)); return b ? `the Fewzhun config ${b.file} does not load (${b.error}); the owner fixes that file in their own editor (Claude may not change it)` : null; };
    if (READ_ONLY_TOOLS.includes(tool)) {
      for (const [k, v] of strings(ti)) {
        if (!PATH_KEY.test(k) || !v) continue;
        const abs = npath(realish(path.resolve(cwd, v)));
        const s = ctx.real.secrets.find((f) => f === abs || (tool === 'Grep' && f.startsWith(`${abs}/`)));
        if (s) return reason(`it reads a Fewzhun token file (${s}); tokens never pass through Claude`);
      }
      return null;
    }
    const shell = tool === 'Bash' || tool === 'PowerShell';
    const targets = shell ? [] : strings(ti).filter(([k, v]) => PATH_KEY.test(k) && v).map(([, v]) => realish(path.resolve(cwd, v)));
    const script = targets.some((t) => SCRIPT_RX.test(npath(t))) || strings(ti).some(([k, v]) => !PATH_KEY.test(k) && /^#!/.test(v));
    // A markdown file's text is read, never run: naming a path there is only text (0.2.2).
    const doc = targets.length > 0 && targets.every((t) => /\.(?:md|markdown)$/.test(npath(t)));
    let settings = false; // a .claude/settings*.json target: its result is judged by the exact keys
    for (const abs of targets) {
      const kind = pathKind(abs, ctx, tool === 'Write' && firstConfig(abs, ti, ctx.home, cwd));
      if (kind?.secret) return reason(`it touches a Fewzhun token file (${kind.what}); tokens never pass through Claude`);
      if (kind?.cfg) return reason(brokenWhy(npath(abs)) || `it writes a Fewzhun config file (${abs}); settings change only through fewzhun config set (safe keys) or config propose (the owner approves)`);
      if (kind) return reason(`it writes inside Fewzhun's protected data or code (${kind.what})`);
      const code = writeDir(abs, ctx);
      if (code) return reason(`it writes inside Fewzhun's plugin code (${code})`);
      if (RPM_RX.test(npath(abs))) return reason('it writes Claude Desktop\'s installed plugins (Claude/rpm), which could drop Fewzhun\'s plugin and its guard');
      if (INSTALLED_RX.test(npath(abs))) return reason('it writes Claude Code\'s record of installed plugins, which could point Fewzhun\'s plugin, and its guard, elsewhere');
      if (MANAGED_RX.test(npath(abs))) return reason('it writes Claude Code\'s managed settings (managed-settings.json or a managed-settings.d file), which can turn every hook off; only an administrator changes them');
      const { cur, next } = fileAfter(abs, ti);
      if (SETTINGS_RX.test(npath(abs))) {
        settings = true;
        const why = hooksOff(cur, next);
        if (why) return reason(why);
      }
      if (PROFILE_RX.test(npath(abs)) && variants(next).some((t) => PERSIST_TEXT.test(t))) return reason('it sets a variable that changes what Fewzhun\'s command line loads (NODE_OPTIONS, FEWZHUN_*, ...) in a shell profile');
    }
    // Danger 4 through a delete or move tool (an MCP delete_file, move_file): its own path, never its destination.
    if (!shell && /delete|remove|move|rename|trash|unlink|rmdir/i.test(tool)) {
      const hit = strings(ti).filter(([k, v]) => PATH_KEY.test(k) && !/destination|target/i.test(k) && v).map(([, v]) => wipeHit(v, ctx)).find(Boolean);
      if (hit) return reason(wipeReason(hit, ctx));
    }
    for (const [k, v] of strings(ti)) {
      if (shell ? k === 'command' : CMD_KEY.test(k)) { const why = judgeCommand(v, ctx); if (why) return reason(why); continue; }
      if (shell || PATH_KEY.test(k) || k === 'old_string') continue; // a shell tool's description and other fields are not run; old text goes
      const runnable = script; // a script's text (command fields were judged above)
      // 0.2.3 round 2 (premortem F1, EGM M2), both modes: a script may not name the approval records, the config, the
      // plugin's modules, hooks or the plugin off, or the data folder with a delete (codeTextWhy).
      if (runnable) { const why = codeTextWhy(v, ctx, true); if (why) return reason(why); }
      const vs = variants(v).map((t) => (runnable ? stripCli(t, ctx) : t));
      if (runnable && !ctx.std && vs.some((t) => DECIDE.test(t))) return reason('the text it writes runs approvals decide or approvals add-pane');
      if (!settings && runnable) { const off = hooksOffText(vs); if (off) return reason(off); }
      const sec = vs.map((t) => hasNeedle(t, ctx.secretNeedles)).find(Boolean);
      if (sec && runnable) return reason(`the text it writes names a Fewzhun token file (${sec})`);
      // A script (or an MCP call's own fields) naming a protected path or config file in full; strict
      // also by its tail, a module path or a state file name, and any other text naming one in full.
      if (!runnable) {
        const abs = ctx.strict && !doc ? vs.map((t) => hasNeedle(t, ctx.absNeedles)).find(Boolean) : null;
        if (abs) return reason(`the text it writes names Fewzhun's protected data or code (${abs})`);
        continue;
      }
      const hit = vs.map((t) => hasNeedle(t, ctx.strict ? [...ctx.needles, ...ctx.outNeedles, ...ctx.names] : ctx.absNeedles) || hasPrefix(t, ctx.prefixNeedles)).find(Boolean);
      if (hit) return reason(`the text it writes names Fewzhun's protected data or code (${hit})`);
      const cfg = vs.map((t) => hasNeedle(t, ctx.strict ? ctx.cfgNeedles : ctx.absCfg)).find(Boolean);
      if (cfg) return reason(`the text it writes names a Fewzhun config file (${cfg})`);
    }
    return null;
  } catch (e) {
    // A crash in the check blocks only a call that names Fewzhun (its name, or a protected path in full);
    // every other call passes, so a guard bug never stops ordinary work.
    const near = ['fewzhun', 'pane-key', ...(ps ? [...ps.absNeedles, ...ps.cfgNeedles, ...ps.secretNeedles, ...ps.outNeedles] : [])];
    return variants(JSON.stringify(ti)).some((t) => near.some((n) => t.includes(n))) ? reason(`it could not be checked (${e.message}), so it was blocked to be safe`) : null;
  }
}
