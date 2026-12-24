# Server check (headless Linux)

The fewzhun-check skill follows this file on a server install, after `fewzhun check`. It only reads; nothing changes unless the owner says yes to a named fix. Names (`<node>`, `<etc>`, `<root>`, `<code_root>`) are as in `references/server-install.md`.

Never run the search engine's own `status` command (`obsidian-hybrid-search status`): it rewrites the index. `fewzhun status` below is a different, safe command. Never run a forced reindex. Never print, echo or `cat` a token or a token file.

## 1. Is it installed?

`sudo -n test -f <etc>/brain.json && test -d <code_root>/app && echo INSTALLED`

Not installed: say "The brain isn't installed on this server yet" and offer the fewzhun-setup skill. Stop. If `sudo -n true` fails, run only section 2 and say the full check needs an admin session.

## 2. The service, as this user sees it

`fewzhun status` prints the config, the address, whether the service answers, this user's token file, the reader name and spokes, and one line per nightly job. It never prints a token.

Also: `systemctl is-active fewzhun-server; systemctl list-timers 'fewzhun-*' --no-pager`

## 3. The done-test (admin)

Run with `run_in_background` if it is slow (it sends real searches), then read every line:

`sudo -n env FBX_NODE=<node> sh <code_root>/app/cli/done-test.sh`

Each line is PASS, FAIL or SKIP; the last line counts failures.

A FAIL saying a `done_test` setting is not set means the test notes are not picked yet. Pick them by reading the active notes in `<root>/vault`:

- `query`: one word that appears in an active note.
- `semantic`: a question that shares no word longer than 3 letters with one active note, but does share a word stem with it: the same word in another form, such as "ship" in the question and "shipment" in the note. Search drops a note that shares no word stem with the question, however close the meaning, so a question made only of other words fails on a healthy server. With one shared stem the note must also reach the meaning score in `search.floor`; with two it need not. Give that note as `expect_path` (`<spoke>/<path in the spoke>`). Write a real rewording, the way a person would ask.
- `superseded`: a note marked `status: superseded` (or with `superseded_by`) and a query that would match it.
- `decay`: one old dated note in a `decay: true` spoke and one in a `"never"` spoke, plus a query that returns both.

A vault with no superseded note or no old dated notes cannot pass that check: say so plainly; it is not an install fault. Set them with `sudo -n fewzhun config set done_test '<json>'` (show the change first) and run the check again. No restart is needed for `done_test`.

## 4. The nightly job files (admin)

`sudo -n fewzhun status` merges `<root>/status/` with `/var/lib/fewzhun-box/status/sync.json`. Each job line says `ok` or `FAILED` with its reason. No line for a job means it has not run yet. Graph details: `<root>/status/graph.json`, read with the Read tool (Fewzhun's guard denies shell commands that name `<root>`) (`llm_calls` per spoke is 0 on a night with no changed notes).

Only when the graph or harvest reason mentions the login guard: `sudo -n python3 <code_root>/app/py/claude_guard.py check` (reads only).

## 5. What each failure means and the next fix

| What the line says | Plain meaning | Next fix |
|---|---|---|
| `service: not answering`, health FAIL | The brain service is down. | Claude reads `sudo -n journalctl -u fewzhun-server -n 50 --no-pager`, explains it, and on a yes runs `sudo -n systemctl restart fewzhun-server`. |
| `bind ... resolves to no address` | The Docker network the bot uses isn't there. | Check Docker runs (`systemctl is-active docker`). The service retries by itself once it exists. |
| no token / 401 | The token is missing or not recognised. | Worker: re-save the token (server-install section 5). Bot: its builder re-copies it. |
| wrong spoke / 403 | That token may not read that spoke (or it doesn't exist). | Working as designed. To widen access, change `readers` with the fewzhun-setup skill. |
| meaning search FAIL "did not find" | Search left out the test note. | Claude first checks that the question shares a word stem with the note (section 3). It shares none: the server is fine, reword `done_test.semantic`. It shares one: re-run once (the first search after a restart is slower), then reword it to share two. Every search fails: the embedding model did not load; report it. |
| meaning search FAIL "shares words" | The test question proves nothing. | Claude rewords `done_test.semantic` so it shares no word longer than 3 letters with the note, only a word stem (section 3). |
| superseded FAIL | A replaced note still shows up. | Run the sync once (`sudo -n systemctl start fewzhun-sync`), then check again. Still there: report it. |
| ageing FAIL | Older notes aren't ranked as set up. | Check the spoke's `decay` and that both test notes are old and dated. |
| `... is not set in brain.json` | The done-test has no test notes yet. | Claude picks them (section 3 above). |
| outside address answered | **The brain can be reached from the internet.** | Urgent; say so first. Check `bind` is not a public address and no proxy forwards port 8791. |
| listeners FAIL | The service listens somewhere it shouldn't. | Same as above. |
| container FAIL `not found` | The bot's container name changed or the bot is stopped. | Ask if the bot runs; update `done_test.container`. |
| container `/health` FAIL | The bot can't reach the brain. | Usually the firewall (owner step "firewall"). |
| container search not 200 | The bot reaches the brain but its key is wrong. | The bot's builder re-copies its token (`references/agent-wiring.md`). |
| query log FAIL | The query log is missing, or holds a token. | Missing after a fresh install is normal until the first search. Holds a token: urgent, report it. |
| sync `ok: false` | The notes couldn't be pulled. | Most often the deploy key isn't on GitHub yet (owner step "deploy key"). |
| graph `ok: false` | Last night's graph didn't build; the old graph stays. | A login-guard refusal (agent busy, login near expiry) clears by itself. Anything else after two nights: report it. |
| harvest `ok: false` | Last night's drafts weren't made; nothing was half-written. | Same as graph. |

## 6. Open owner steps

Mention each one that still applies, with what Claude can do on a yes:
- **deploy key**: sync is on and its status file is missing or says the pull failed.
- **firewall**: `sudo -n ufw status` is active and the container check could not reach `/health`.
- **kernel setting**: `sysctl -n kernel.apparmor_restrict_unprivileged_userns` prints 1 and Claude workers run here.
- **Tailscale**: `tailnet_bind` is set and `tailscale ip -4` prints nothing.
- **a reader's token**: a reader is in brain.json but its key isn't where it is used.
