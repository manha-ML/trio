# trio

Claude, GPT and Gemini as one coding team in one terminal, on your own subscriptions. Works on macOS and Windows.

## Install

The steps are the same on Windows, macOS and Linux.

1. Install [Node.js](https://nodejs.org) 22 or newer and [git](https://git-scm.com/downloads). Then open a new terminal.
2. Install trio and log in:

```
npm install -g trio-cli
trio login
```

3. Open any project folder and start trio:

```
cd path/to/your-project
trio
```

trio works in any project folder, with or without git in it. To update trio and the three AI programs, type `/update` in trio or run `trio update`. To remove trio, run `npm uninstall -g trio-cli`.

The first `trio login` (or the first start of `trio`) gets the three official programs by itself: Claude Code and Codex with npm, Antigravity CLI with Google's own installer. Programs you already have stay as they are. Together they need about 1.2 GB, once. Then trio asks which account to log in to first:

```
Which account do you want to log in to first?
  1  Claude (Claude Pro or Max)
  2  GPT (ChatGPT Plus or Pro)
  3  Gemini (Google AI Pro or Ultra)
trio needs at least one of these to work. You can add the others later.
```

Type a number and your browser opens on the official page. The first account cannot be skipped, because trio can do nothing without one. Then it asks about the accounts that are left. You can skip those and type `/login` in trio later. If one of the programs could not be installed, trio says why, and picking its number tries again.

Everyone signs in with their own three subscriptions:

| AI | Subscription | Program trio drives |
|---|---|---|
| Claude | Pro or Max | Claude Code (`claude`) |
| GPT | ChatGPT Plus or Pro | Codex (`codex`) |
| Gemini | Google AI Pro or Ultra | Antigravity CLI (`agy`) |

Google stopped serving Gemini CLI on personal subscriptions on 18 June 2026. Antigravity CLI is its replacement.

The first start of a newly installed AI can take up to a minute. After that it takes seconds.

Your chats and settings stay on your own computer, in the `.trio` folder in your home folder. trio has no server and no account of its own. What you type goes only to the AIs you signed in to. Once a day trio asks npm for the newest version numbers of trio, Claude Code and Codex; only those names are sent.

**New models:** trio reads the model lists live from the three programs, and a program knows a new model only when it is new itself. So when a newer version is out, trio tells you once in one line, and `/update` gets it. The new models are in `/model` right after that.

trio is an independent project. It is not made or endorsed by Anthropic, OpenAI or Google. Their terms and plan limits apply to your accounts as usual.

## Use

Type what you want. The manager answers, gives it to one AI, or calls the whole team.

| You type | What happens |
|---|---|
| `add UPI checkout` | the manager decides who is needed |
| `/team <task>` | whole team: ideas, review, plan, build |
| `/solo <task>` | one builds, another reviews |
| `/ask <question>` | three separate opinions |
| `@claude`, `@gpt`, `@gemini <message>` | talk to one AI directly, in your real folder |
| `@trio <question>` | ask TRIO itself, also while the team works: what is going on, what an error means, how something is done. TRIO only reads and suggests |
| `/btw <question>` | the same on the side: it stays out of the chat |
| `/manager`, `/advisor` | choose AI, model and effort from your account's live list |
| `/model gemini` | model and effort an AI uses when it builds or reviews; it stays set until you change it. Every menu starts on what is in use, marks what trio recommends, and Esc closes it without changing anything |
| `/history` | saved chats: list, `/history 2` to reopen, `/history upi` to search |
| `/login` | log in to an account you skipped, or `/login gpt` to change one |
| `/diff` | what the team changed |
| `/finish` | what to do with finished work that still waits, also from an earlier run (`/finish 1226-ab12` picks one) |
| `/undo` | take the team's last work back out. Your own changes stay |
| `/logout` | sign out of one account or all of them: `/logout gpt`, `/logout all` (also `trio logout`). It uses each company's own logout, so that program is signed out on this computer too |
| `/update` | newest Claude, GPT and Gemini programs with their new models, and newest trio (also `trio update`). `/update gpt` does one |
| `/usage` | for each account: how much of its plan is used and left, when it resets, and how many tokens it wrote in trio today and in the last 7 days (also `trio usage`) |
| `/status` | sign-in, models, settings |
| `/scores` | how each AI really did on past work |
| `/theme` | colours for a dark or a light terminal, or `auto` |
| `/version` | versions of trio and the three AI programs (also `trio version`) |
| `/help` | everything else |

Type `/` for the command menu, `@` to pick one AI, and `?` for all keys. Shift+Tab switches the mode. Esc twice stops everyone.

**Write at any time.** While the team works, your message goes to whoever builds, before their work is accepted. You see where it is: on its way, or "Claude has your message". A question gets an answer from TRIO at once. While an AI only answers you, the next message waits and starts by itself. Until somebody has it, the up arrow brings a message back so you can change it, and Ctrl+S sends it now, which interrupts the current step.

**Pictures.** Drag a picture into the window, or press Alt+V (Ctrl+V on a Mac) to paste one from the clipboard. It shows as `[image name.png]` in your text, and every AI that gets the text sees the picture. PNG, JPG, GIF and WebP work. trio keeps a copy under `~/.trio/images`, not in your project. A picture that is already part of your project keeps its path in the text too, so "make public/logo.png smaller" means that file. On Linux, drag the file in or type its full path.

**TRIO thinks along.** It explains errors in plain words, gives a tip when the team does not agree, and has an idea when a task is not accepted. In auto mode the engineer tries that idea once before you are asked. TRIO only suggests: it never changes a file, commits or pushes. It uses a little of your plans; `/usage` shows how much, and `/use trio off` stops it.

When the team asks you something, trio marks the answer it recommends. You can always write or paste an answer of your own instead, or press Esc to talk about the question first; it waits until you come back to it with Enter on an empty line.

trio asks your terminal whether its background is dark or light. If the text is hard to read, type `/theme light` or `/theme dark`. With `NO_COLOR` set there are no colours at all; the signs (✓ ! ▲ ✗) stay.

Each AI has its own colour. While the team works you see the step it is in, how many tasks are done, and what everyone is doing right now. Set `NO_COLOR=1` to switch all colours off.

## Saved chats

Every chat is saved on your computer, per project. Nothing is saved inside the project, so it can never be committed.

- `trio -c` continues the last chat. `/history` lists them, `/history 2` reopens one, `/history words` searches.
- `trio history` does the same without opening the screen, and `trio history 2` prints a whole chat.
- The saved chat is also the team's shared memory. If you change the manager, or talk to `@gpt` after talking to Claude, the new AI is first told what it missed.
- Keys, tokens and passwords in the usual formats are replaced with `[key removed]` before anything is written.
- `/clear` starts a new chat. The old one stays saved.

## Modes

| Mode | File edits | Commands | Risky commands |
|---|---|---|---|
| plan | no | only looking | no |
| ask | ask | ask | ask |
| edits | free | ask | ask |
| auto | free | free | only deleting asks, see below |
| yolo (`trio --yolo`) | free | free | free, deleting too |

Risky means deleting, pushing, publishing, deploying, changing GitHub or a database, touching secrets, sending data out, working outside the project folder, or changing your machine. Commands that only look at your project, such as `git status`, never ask. Reading a secret file such as `.env`, or your own files outside the project, asks first.

**Auto** runs everything on its own: edits, commands, installs, tests, deploys, work in other folders. It also starts a plan nobody objects to. It commits, pushes or opens a pull request only when you asked for that (`/undo` takes it back). It stops and asks only before:

- **data is deleted**: dropping, emptying or overwriting a database, deleting its file or its Docker volume, going back a migration, or anything on a database that is not clearly reading or adding
- **a GitHub project loses something**: deleting or hiding a repo, a release or a branch, a force push, `.git`, uncommitted work
- **files are wiped**: whole folders, wildcards that fit everything, anything outside the project
- **cloud resources are deleted**
- your private keys, logins and the settings of the AIs are touched, the computer could be damaged, or a command hides what it does, because then nobody can see if it deletes

It also asks when the team is stuck, disagrees about the plan, or a result still has open problems. Each task works in its own copy; an AI that reaches for your real folder from there is sent back without asking you.

**Don't ask again**: a question about a command has this as a second answer. It says what it covers and for how long.

| Command | Covers | Until |
|---|---|---|
| normal, `npm test` | that command, also with more options, never `npm test && something-else` | always in this project |
| risky but harmless here, or several in one line | exactly these words | always in this project |
| serious, `git push origin main` | exactly these words | you close trio |
| secrets, administrator rights, hidden code, other folders | not offered | |

`/allow` lists them and takes one back. They are saved in `~/.trio`, never in your project.

## Safety

What trio does for you:

- **Nothing is committed or pushed unless you ask for it.** An AI that tries it on its own is told no, in every mode, and goes on with its task. You are not bothered with it. "Commit it" does not allow a push, and it counts once.
- Every AI has to ask trio, and trio uses the same rules for all three.
- trio itself starts no program that lies in a downloaded project, and no git hooks when it looks around or builds. The one exception are git filters (Git LFS, git-crypt), see the zip file note below. Claude is started without the project's own settings, hooks and servers. Codex ignored them in our tests.
- Keys and passwords are removed before anything is saved, and from a task before it goes to the team.
- New key files, such as `.env.staging` or `server.pem`, are left out of commits, and you are told. When the team makes a new `.env` file, it comes into your folder with the work, and never replaces one you have.

What it cannot do:

- The rules recognise commands by how they are written. A script can hide what it does, so **auto mode is a seat belt, not a wall**. It also pushes, deploys, sends data and reads the project's `.env` without asking. Use `ask` or `edits` in a project you do not trust, or where a push goes live.
- Your project's test and build commands run code the AIs wrote. trio shows them before it uses them, and asks once in every mode but auto.
- Key removal knows the usual formats. It cannot recognise every password.
- If you told Codex or Antigravity themselves to trust a folder or always allow something, that still applies.
- **A project you got as a zip file** can hide a `.git` folder with commands in it. git runs those, and the AIs' own programs use git too. If you do not trust the sender, delete that folder and run `git init`. A project you got with `git clone` does not have this problem.
- Whether Gemini's program starts a project's own hooks has not been proven either way with a real account. Google says only after you trust the folder.
- Gemini's program asks trio before it changes files or runs commands. Whether it also asks before it only reads a file inside the project has not been proven yet, so do not rely on it for a `.env`.

Found a security problem? Please use "Report a vulnerability" in the Security tab on GitHub, not a public issue.

## How a team run works

The team starts from your files exactly as they are, also when nothing was ever committed. trio makes no commit for that: it works in copies outside your project, and your files stay as they are until the work is reviewed. A folder without git works the same way, and git is never put into it. Only a folder that holds several projects, or your whole home folder, is not copied: there one AI works right in it.

1. **Ideas.** Each AI studies the project alone and proposes. Nobody sees the others.
2. **Honest review.** Each scores the other two with names hidden, never its own.
3. **One plan.** The manager picks the best parts and must answer every serious objection.
4. **Advisor check.** A second opinion before anything is built.
5. **Agree.** Everyone says yes or no, says how sure it is about each task, and names its own best model for it.
6. **Who builds what.** Right before building, the manager decides which AI does each task, with which model and effort. It hears the advisor first, and sees everyone's bids, real results in this project and a proposal by a formula that knows no favourites. It gives a reason for each task. A model you set with `/model` stays. You approve, change or cancel.
7. **Building.** Each task gets its own copy of the project. Your checks run, then a different AI reviews. In auto mode the reviewer may run things too, in that copy, which is put back afterwards. A task that only finds something out changes no file and is accepted on its report. You see the code while it is written: who changes which file, and the first 12 lines of each change. Above it stands how long the work and each AI took, and how many tokens they wrote, such as `(1h 6m 20s · ↓ 81.4k tokens)`. The numbers come from the vendors' own programs.
8. **Final check.** Everything is joined, your checks run again, and two AIs other than the manager review the whole. Serious problems are fixed, or shown to you.

**Then the work is in your folder.** The files are simply there, like after an AI you work with directly: not committed, not staged, and without a question. What you changed yourself in the meantime stays. If you and the team changed the same lines, you choose which version to keep. `/diff` shows the work and `/undo` takes it back out.

### When you want a commit

Committing is up to you. Do it yourself, or tell trio:

- Later: type `commit it`, or `commit and push`. It is done at once with the files in your folder.
- In the task: "add a cart, commit and push". After the review trio makes the commit itself. In auto mode it just does it. In the other modes, and when something looks wrong, you first see the repo, the branch, the commit message, the files and the test result, and choose:

| Key | What happens |
|---|---|
| `p` | one clean commit with exactly the reviewed files, pushed to the branch |
| `m` | the same, and main moves forward to it. Only when that is a plain fast-forward |
| `f` | no commit, only the files in your folder |
| `n` | nothing. The work is kept, and `/finish` asks again, also tomorrow |

- The branch is the one your request names ("on a new branch `feat/cart`"), otherwise the one you are on. "On a new branch" without a name gets one from the commit message. A branch you rule out ("but not to main") is never used, by the last step or by the team, without asking you. When your words speak of another branch and it is not clear which, trio asks too.
- Changes you had not committed at the start go in first, as a commit of their own, so they are never mixed with the team's. trio tells you at the start and at the end. Until it is pushed, `/undo` opens them again.
- trio's own program does this last step, so what goes out is exactly what was reviewed.
- When your request needs git before that, the team may use it too. In auto mode it then commits, makes branches and pushes by itself. It asks you only before unreviewed work goes to your main branch, unless you named that branch, or when you said not to push. In the other modes it asks each time.
- Before any push by the team, trio looks through what would leave this computer. When a key, `.env`, token or `google-services.json` file is in it, trio asks you and names the file, also in auto mode. Only yolo mode skips this.
- The last step never forces a push. When a key, `.env`, token or `google-services.json` file is in the work, it warns you, recommends no, and does it only after your yes to exactly that, also in auto mode.
- When something does not fit, trio says so and offers a way: a new branch, a merge, another review. It suggests; you decide.
- "Commit it" or "merge to main" without a word about pushing stays on your computer.
- In a folder without git there is nothing to commit to. If you want it, type `set up git here and commit it`.
- If a task was still open, its half-written code is kept, and trio says where.

A run uses about 13 turns for planning, 2 or more per task, and 2 for the final review. `/council light` saves 4. For small things use `/solo` or `@name`. Git work on your own files, such as "commit this and push it" or "put it on a new branch", is done at once, without a plan or a review.

## If something is wrong

- An AI is not ready: `/status`, then `/login`.
- You do not use one of the three: `/use gemini off`. trio works with the others.
- Just installed and not found: close the terminal and open a new one.
- Claude says `native binary not installed`: npm 12 skipped a part of it. `trio login claude` repairs it.
- A new model is missing: `/update`.
- PowerShell says running scripts is disabled: use Command Prompt, or type `npm.cmd` and `trio.cmd` instead of `npm` and `trio`.
- `npm install -g` says `EACCES` on macOS or Linux: do not use `sudo`. Install Node.js with Homebrew or nvm, then run it again.
- The browser does not open for sign-in: the address is printed in the terminal, open it yourself.
- Stopped, crashed or out of quota: `/resume`. Finished tasks are kept.
- Wrong test commands: `/checks npm run lint; npm test`.
- Two trio windows in one project: fine. Only one of them can work on the same team run.
- Everything trio stores is in the `.trio` folder in your home folder: chats under `projects/<name>/chats`, and `log.jsonl` with every decision and approval. Delete a file there to delete that chat.

## Develop

```
git clone https://github.com/manha-ML/trio-cli.git
cd trio-cli
npm ci
npm test
npm link        makes the `trio` command use this folder
```

`AGENTS.md` has the rules for working on trio itself. No keys or logins belong in this repo, and `npm test` fails if one appears.

`test/real-binaries.test.js` runs the vendors' real programs against stand-in model servers. Install them globally or set `TRIO_BIN`. Pushing to GitHub runs all tests on macOS, Windows and Linux.
