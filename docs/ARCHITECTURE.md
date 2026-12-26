# Architecture decisions

26 December 2026.

## 1. Drive the vendors' own programs, never their tokens

trio starts the unmodified `claude`, `codex` and `agy` you installed and signed in to. It does not read, copy or store a login.

Why: it is the only route that works with a subscription on all three. Taking a subscription token into your own client is forbidden by Anthropic and Google. It also means each vendor's tools, sandbox and updates come for free.

API keys such as `ANTHROPIC_API_KEY` are removed from every child process, because a stray one silently switches from your plan to paid billing.

**trio is a program people run on their own computer, not a service.** Each person installs the vendors' programs, signs in to them with their own accounts, and uses their own plans. The login menu only starts the vendor's own login command, and the sign-in finishes on the vendor's page. No request passes through anyone else's account or server.

If you want to build a product or a hosted service on trio, read the vendors' terms first. Anthropic does not let third-party developers offer Claude.ai login in their own applications, or route requests through plan credentials on behalf of their users.

## 2. Two-way protocols, not screen reading

| AI | Interface | Permission questions |
|---|---|---|
| Claude | `claude -p` with stream-json | control request on stdout, answer on stdin |
| GPT | `codex app-server` | JSON-RPC server request |
| Gemini | `agy acp` | Agent Client Protocol `session/request_permission` |

Prompts travel through stdin, never as arguments. Windows `.cmd` launchers break on quotes and line breaks.

## 3. One gate for all three

Every vendor is set to ask about everything. `core/gate.ts` answers, with one policy. Otherwise "auto" would mean three different things.

Look-only steps are locked twice: the vendor is started without writing tools (Claude), in a read-only sandbox (GPT) or in plan mode (Gemini), and the gate refuses as well. Planning also happens in a throwaway copy, and a reviewer's stray changes are undone.

The risk rules in `core/risk.ts` are a seat belt, not a sandbox. A determined script can hide what it does. Approved check commands run code the AIs wrote.

## 4. Fairness is built in, not requested

| Risk | What the code does |
|---|---|
| Copying the first answer | proposals are written in parallel and hidden |
| Preferring your own brand | names are hidden, order is shuffled, nobody scores itself |
| The manager favouring itself | the manager may not assign tasks; a formula does |
| Grading your own work | the reviewer is always another AI, and is not told who wrote it |
| Bragging | bids count for 50%, real results 35%, fair load 15% |
| Claiming it works | trio runs the checks itself and shows the reviewer the result |
| Reputation instead of evidence | everyone starts equal; scores come only from finished tasks |

Hidden names reduce bias. They do not remove it: a model may still recognise its own style.

## 5. Big work is split by rule

A plan is rejected by code if a task is size L, has no acceptance checks, depends on something missing, or waits in a circle. Tasks that touch the same files never run together. Each AI has one task at a time.

If work is not accepted after 3 rounds, another AI takes over. If that fails too, you decide. If an AI reaches its plan limit, its task moves with the half-finished code.

## 6. git worktrees for isolation

Each task gets its own branch and folder under `~/.trio/wt`. The user's folder is untouched until `/merge`. The path is short because Windows limits path length, and outside the project so linters and test runners do not find it.

Commits on trio's own branches skip your hooks. The final merge into your branch does not.

`/undo` takes the last merge back. If it is still the newest commit and was not pushed, the branch moves back with `git reset --keep`, which refuses rather than lose uncommitted work. Otherwise a new commit reverses the merge, so nobody's history changes.

## 7. Plain files, no database and no vector database

State is JSON and an append-only log under `~/.trio`. A run is saved after every step, so `/resume` works after a crash.

A vector index was rejected. The three programs already search the code live, and an index would be out of date after the first edit. A native database would add an install problem on Windows for data that fits in one file. Revisit if runs need searching across many projects.

## 8. Saved chats are the shared memory

Each chat is one append-only text file per session under `~/.trio/projects/<project>/chats`. It holds what you and the AIs said, the phases and the notices. Tool noise and your own command output are left out.

Each vendor program also keeps its own conversation, and trio stores those ids so `trio -c` reopens them. But a vendor's conversation only knows its own side. So trio tracks how far each AI has read in the shared chat and, before its next turn, tells it what it missed. That is what makes a manager switch or an `@gpt` side question work without repeating yourself. If a vendor conversation cannot be reopened, that AI starts fresh from the saved chat.

Saved history is passed to an AI as information, marked as not being instructions.

## 9. No secrets in the repo, on disk or between AIs

- trio needs no key. Each AI's login stays inside that vendor's own program and folder.
- Key-shaped text is blanked before a chat is written, so a pasted key is neither stored nor passed to another AI.
- All trio data is outside the project, so `git add -A` in a project can never pick it up.
- `.gitignore` covers env files, key files and vendor login files. `test/repo.test.js` fails if key-shaped text appears in this repo.

The blanking is pattern-based. It catches the common key formats, not every possible secret, and not a plain password typed in a sentence.

## 10. Models are never hardcoded

`/manager`, `/advisor` and `/model` read the live list from each program, with the efforts each model supports. New models appear on the day your account gets them.

## Known limits

- The Gemini adapter is only partly proven with the real `agy`. Sign-in, starting a session and the model, thinking level and mode lists work with `agy` 1.6.4 on Windows. Real work, permission questions and the plan mode lock were tested only with Google's older Gemini CLI, which speaks the same protocol.
- The tests pass on Windows, macOS and Linux with stand-in model servers. A full team run on three real accounts has not been done yet.
- Your own allow rules in Codex (`~/.codex/rules`) and Antigravity (`permissions.allow`) still apply, so those actions never reach the gate. Claude's personal rules are ignored.
- Switching mode while GPT is in the middle of a yolo turn takes effect on its next turn.
