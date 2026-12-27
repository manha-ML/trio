# Architecture decisions

26 December 2026.

## 1. Drive the vendors' own programs, never their tokens

trio starts the unmodified `claude`, `codex` and `agy` you signed in to. It does not read, copy or store a login.

The first login gets the missing programs from their vendors (`src/agents/programs.ts`), without a question, because nobody can log in without them. They are not npm dependencies of trio, for three reasons: Google's program is not on npm; a copy inside trio would grow old and miss new models; and npm 12 and later skip the install step of a dependency, which leaves Claude without its program. If the folder for everyone's programs belongs to the administrator, they go to `~/.trio/programs`. `/update` fetches what came through npm with npm again, because Claude's own update command leaves an empty shell behind with npm 12; the others run their own update command. It never runs by itself: a program that is in use cannot be replaced on Windows, and a new version in the middle of a job could break it.

Why: it is the only route that works with a subscription on all three. Taking a subscription token into your own client is forbidden by Anthropic and Google. It also means each vendor's tools, sandbox and updates come for free.

API keys such as `ANTHROPIC_API_KEY` are removed from every child process, because a stray one silently switches from your plan to paid billing.

**trio is a program people run on their own computer, not a service.** trio gets the vendors' programs from the vendors onto each person's computer, and each person signs in to them with their own accounts and uses their own plans. The login menu only starts the vendor's own login command, and the sign-in finishes on the vendor's page. No request passes through anyone else's account or server.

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

Look-only steps: the vendor is started without writing tools (Claude), in a read-only sandbox (GPT) or in plan mode (Gemini), and the gate refuses as well. On Windows, a command the gate allows runs outside Codex's sandbox, so there the gate is the only lock. That is why `risk.ts` calls a command "only looking" only when none of its options can write or start something. Planning also happens in a throwaway copy, and a reviewer's stray changes are undone. In auto mode the reviewer of a task may run commands by the same rules as its engineer; its copy is put back to the reviewed commit afterwards.

`core/reach.ts` finds the paths a command names (`~`, `$HOME`, full paths, `..`), so a command cannot reach outside the project where a vendor's own read tool would have to ask. `secretFile` in `core/risk.ts` is the one list of secret files, for tools, commands and commits.

`core/risk.ts` recognises risks. `core/auto.ts` answers two questions about them. `stops`: does auto mode have to ask? Only before something is deleted, before keys and logins, and when a command cannot be read. A risk it does not know stops it, and one it knows goes on only when every part of the line that causes it is understood. `serious` is stricter and decides how long "don't ask again" may last in the other modes, which ask about every risk.

A task works in its own copy under `~/.trio/wt`. In auto mode, an AI there that changes your real folder or another copy is refused with a message, not a question, because the same files are in its own copy.

What a user types or pastes onto a question never picks an answer: it goes to the text field.

TRIO's own thinking (`think` in `engine/team.ts`, label `trio`) is one short read-only turn. Its label may not raise a question. When it fails or takes longer than 25 seconds, everything goes on as without it, and no AI counts as broken. What it says is only shown, or given to an engineer as a suggestion from trio. It never gets into `run.notes` or `run.goal`, because those are read as the user's own words, and a push may follow from them. For the same reason the manager may notice that a message is about the finished work, but that only brings up the question.

A message typed during a run is a note in `run.notes`. `told` on a task says how many its engineer was given, so a new one is always built in before the review, and one that comes later is built in during the final check. "Has your message" is shown only when a prompt with it really went out.

A picture is a name in the text, `[image name.png]`, and a file in `~/.trio/images`. Each adapter adds the pictures its prompt names. Only names from that folder count, so no text can make trio send another file.

"Don't ask again" has two kinds of rule. `cmd:npm test` covers that command with more options; every part of a line has to be covered or only look. `exact:` covers one whole line, word for word, and is the only kind for a risky command, for inline code such as `node -e` and for a line with several new commands. Rules for the project are in `~/.trio/projects/<id>/allowed.json`; serious ones last until trio closes, and secrets, administrator rights, hidden code and other folders are never remembered. A command that holds a key is not saved.

A long command is checked a few lines at a time, because the rules get slow on long lines. One that is still too long is not guessed about: it asks.

The risk rules in `core/risk.ts` are a seat belt, not a sandbox. A determined script can hide what it does. Approved check commands run code the AIs wrote.

### The project is not trusted

A downloaded project can carry settings that run commands. So Claude is started with no settings from the project (`--setting-sources=`) and with a settings file of trio's own that makes it ask about everything, also about reading. The project's `CLAUDE.md` is therefore not loaded by Claude itself: every prompt names the rule files instead, for all three AIs.

Windows looks for programs in the current folder first. `core/proc.ts` starts every program by its full path, ignores relative entries in PATH, and passes that rule on to `.cmd` launchers.

git starts programs named in `.git/config` and `.git/hooks`. `core/git.ts` switches hooks, the file monitor and outside diff programs off for trio's own calls. They stay on where your own branch changes, for a push and for `/undo`. Filters (Git LFS, git-crypt) also stay on: without them trio would commit wrong or unencrypted files.

## 4. Fairness is built in, not requested

| Risk | What the code does |
|---|---|
| Copying the first answer | proposals are written in parallel and hidden |
| Preferring your own brand | names are hidden, order is shuffled, nobody scores itself |
| The manager favouring itself | a formula that knows no names proposes who does what (a tie is a draw from the task's text, not the order of a list), and the advisor, which is another AI unless you set it otherwise, recommends first. The manager then decides with a reason for each task, which you see in the plan. Without a usable answer the formula counts |
| One model for everything | when the user left the model open, each AI names its best one per task from its account's live list, and the manager decides with the results per model in view |
| Grading your own work | the reviewer is always another AI, and is not told who wrote it |
| Bragging | in the formula, bids count for 50%, real results 35%, fair load 15% |
| A reviewer waving something through | serious findings hold work back whatever the verdict says, and an unknown severity counts as serious |
| Parts that only work alone | two AIs other than the manager review the joined result |
| Claiming it works | trio runs the checks itself and shows the reviewer the result |
| Reputation instead of evidence | everyone starts equal; scores come only from finished tasks |

Hidden names reduce bias. They do not remove it: a model may still recognise its own style.

## 5. Big work is split by rule

A plan is rejected by code if a task is size L, has no acceptance checks, depends on something missing, or waits in a circle. Tasks that touch the same files never run together. Each AI has one task at a time.

A task that only finds something out (`read_only`) has no change to review, so another AI checks its report instead, and the next tasks get to read it. A normal task that ends without a change goes the same way: the reviewer says whether that is right.

If work is not accepted after 3 rounds, another AI takes over. If that fails too, you decide. If an AI reaches its plan limit, its task moves with the half-finished code.

## 6. git worktrees for isolation

A run starts from `Git.snapshot`: a commit of your files as they are now, made on a list (index) of its own and kept under `refs/trio/<run>/start`. No branch, file or staged change of yours moves. Keys and logins are left out, and you are told.

Finished work goes into the user's files with `Git.put`: the difference between the start and the reviewed commit, as a patch file for `git apply`. That touches no commit, branch or staged change, fits around what the user changed elsewhere in the same files, and either works for every file or changes nothing. Files keep the line endings they have, whatever git is set to. New `.env` and key files are in no commit, so `Git.aside` puts them into each copy after it is cleaned, reviewers are told about them, and at the end they are copied over. When the same lines changed, the user picks a version, and a copy of a replaced file is kept in the folder of the run. `/undo` puts the same difference back the other way. `refs/trio/<run>/start` and `end` are kept for the last twenty runs, so it still works later.

A folder without git gets a git store of its own under `~/.trio/projects`, used with `GIT_DIR` and `GIT_WORK_TREE`. The folder itself never gets a `.git`. A folder that holds other git projects, is the home folder or is very big is not copied; there one AI works right in it.

Only when the user's own words ask for a commit, a push or a branch does the last step commit. Then `Git.adopt` brings that commit into your branch right before the team's commit; only the branch and git's list change, never a file. If the next step then fails, both are put back. `/undo` uses `Git.release` to open your changes again. If you committed or put away your changes in the meantime, the work goes on top of what is there.

Each task gets its own branch and folder under `~/.trio/wt`. The user's folder is untouched until the last step. The path is short because Windows limits path length, and outside the project so linters and test runners do not find it.

Commits on trio's own branches skip your hooks.

Committing is `engine/finish.ts`, and only trio's own code runs there. `look` collects what the question shows and changes nothing. `land` makes one commit from the reviewed files with `git commit-tree`, on top of the commit the work started from, so the steps in between never leave the computer. The branch only moves forward. A push names exact branches, is never forced, and with main in it goes out as a whole or not at all (`--atomic`). `pre-push` hooks run; `pre-commit` hooks do not, because they could change files after the review. The reviewed commit is saved with the run, and anything else is refused. The branch comes from the user's own words, then from the manager's work order, but a name only the manager wrote always needs a yes. `engine/wish.ts` reads those words, and when it is not sure, the question stays.

The code on screen comes from what each vendor's program reports after an edit worked (`onChange`), so it costs no extra turn and no extra git call. `core/change.ts` turns the three forms into one. Key-shaped text is removed, secret files show only their name, and none of it goes into the saved chat or the log.

What moves on screen is always shorter than the window, also for a single frame, or the terminal jumps: the typing box lays out the part above it together with itself. While a question is in front, `Store.hear` holds new lines back (they are saved at once) and the work area keeps its size, so the question stands still.

Work copies share one git store with the project, so a branch moved there moves in the project too. `reaching` in `core/risk.ts` finds the commands that go further than the copy: a push, a pull request, a tag, another branch. A commit or a new branch stays in the copy.

`saving` in `core/risk.ts` finds commands that stage, commit, push or open a pull request. Without a request for that in the user's own words (`allowsGit` in `engine/wish.ts`) the gate refuses them in every mode, also yolo, and tells the AI to go on. Nobody is asked. A request for a commit does not allow a push. In a chat it counts once, and a plain "yes" counts when the AI had just asked about it. In a folder outside the project, such as a throwaway repo of a test, git is free. In auto mode `against` in `engine/wish.ts` decides with your own words what still needs a yes: a push you ruled out, and your main branch when you did not name it. In the other modes each one asks. When the team pushed early, `look` finds that commit in the reviewed work and `land` puts the rest on top. All this reads commands, not scripts: a project script that pushes by itself is not recognised. Before a push or a pull request, `leaks` in `engine/finish.ts` lists every commit no server has yet, plus what the same command would commit, and the gate asks when a key or login is in it. No saved yes covers that.

`/undo` takes the last work back out. If it is still the newest commit and was not pushed, the branch moves back with `git reset --keep`, which refuses rather than lose uncommitted work. Otherwise a new commit reverses the merge, so nobody's history changes.

## 7. Plain files, no database and no vector database

State is JSON and an append-only log under `~/.trio`. A run is saved after every step, so `/resume` works after a crash. `core/lock.ts` gives a run to one trio window at a time.

A vector index was rejected. The three programs already search the code live, and an index would be out of date after the first edit. A native database would add an install problem on Windows for data that fits in one file. Revisit if runs need searching across many projects.

## 8. Saved chats are the shared memory

Each chat is one append-only text file per session under `~/.trio/projects/<project>/chats`. It holds what you and the AIs said, the phases and the notices. Tool noise and your own command output are left out.

Each vendor program also keeps its own conversation, and trio stores those ids so `trio -c` reopens them. But a vendor's conversation only knows its own side. So trio tracks how far each AI has read in the shared chat and, before its next turn, tells it what it missed. That is what makes a manager switch or an `@gpt` side question work without repeating yourself. If a vendor conversation cannot be reopened, that AI starts fresh from the saved chat.

Saved history is passed to an AI as information, marked as not being instructions.

## 9. No secrets in the repo, on disk or between AIs

- trio needs no key. Each AI's login stays inside that vendor's own program and folder.
- Key-shaped text is blanked in `core/redact.ts` before a chat, a run, a plan or the log is written, and in a task before it goes to the team.
- All trio data is outside the project, so `git add -A` in a project can never pick it up.
- `.gitignore` covers env files, key files and vendor login files. `test/repo.test.js` fails if key-shaped text appears in this repo.

The blanking is pattern-based. It catches the common key formats, not every possible secret, and not a plain password typed in a sentence.

## 10. Models are never hardcoded

`/manager`, `/advisor` and `/model` read the live list from each program, with the efforts each model supports. New models appear on the day your account gets them.

## 11. One file holds every colour

`ui/theme.ts` names each colour by its job, for dark, light and 256-colour terminals. `ui/depth.ts` decides once what the terminal can show, and `ui/load.ts` loads the screen libraries with that answer, so they cannot pick colours of their own. It also takes the fast build of React and then puts your own `NODE_ENV` back, so the programs trio starts never notice. `ui/ansi.ts` turns the colours of git, other tools and the AIs into trio's. `test/theme.test.js` checks the forbidden hues, the contrast on every background, and that nothing else reaches the screen. `node scripts/theme-sample.js` prints all of them.

## Known limits

- The Gemini adapter is only partly proven with the real `agy`. Sign-in, starting a session and the model, thinking level and mode lists work with `agy` 1.6.4 on Windows. Real work, permission questions and the plan mode lock were tested only with Google's older Gemini CLI, which speaks the same protocol.
- The tests pass on Windows, macOS and Linux with stand-in model servers. A full team run on three real accounts has not been done yet.
- Your own allow rules in Codex (`~/.codex/rules`) and Antigravity (`permissions.allow`) still apply, so those actions never reach the gate. Claude's personal and project rules are ignored.
- Google says Antigravity loads a project's own hooks only after you trusted that folder in Antigravity. None ran when trio opened a session in an untrusted folder, but a real Gemini turn was not tested. Whether Gemini asks before it reads a file inside the project is not proven either.
- Switching mode while GPT is in the middle of a yolo turn takes effect on its next turn.
