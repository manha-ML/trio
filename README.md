# trio

Claude, GPT and Gemini as one coding team in one terminal, on your own subscriptions. Works on macOS and Windows.

## Install

The steps are the same on Windows and macOS.

1. Install [Node.js](https://nodejs.org) 22 or newer and [git](https://git-scm.com/downloads). Then open a new terminal.
2. On this repo's page, press the **Code** button and copy the HTTPS address.
3. Run these one by one, with that address in the first line:

```
git clone <address> trio
cd trio
npm ci
npm run build
npm link
trio login
```

4. Open any project folder and start trio:

```
cd path/to/your-project
trio
```

trio works in any git repo. Keep the `trio` folder you cloned, because the `trio` command runs from it. To update, run `git pull`, `npm ci` and `npm run build` there.

`trio login` asks which account to log in to first:

```
Which account do you want to log in to first?
  1  Claude (Claude Pro or Max)
  2  GPT (ChatGPT Plus or Pro)
  3  Gemini (Google AI Pro or Ultra)
  4  Skip, log in later
```

Type a number and your browser opens on the official page. Then it asks about the accounts that are left. You can skip any of them and type `/login` in trio later. If an AI's official program is missing, trio shows the official install command and asks before running it.

Everyone signs in with their own three subscriptions:

| AI | Subscription | Program trio drives |
|---|---|---|
| Claude | Pro or Max | Claude Code (`claude`) |
| GPT | ChatGPT Plus or Pro | Codex (`codex`) |
| Gemini | Google AI Pro or Ultra | Antigravity CLI (`agy`) |

Google stopped serving Gemini CLI on personal subscriptions on 18 June 2026. Antigravity CLI is its replacement.

The first start of a newly installed AI can take up to a minute. After that it takes seconds.

Your chats and settings stay on your own computer, in the `.trio` folder in your home folder. trio has no server and no account of its own. What you type goes only to the AIs you signed in to.

trio is an independent project. It is not made or endorsed by Anthropic, OpenAI or Google. Their terms and plan limits apply to your accounts as usual.

## Use

Type what you want. The manager answers, gives it to one AI, or calls the whole team.

| You type | What happens |
|---|---|
| `add UPI checkout` | the manager decides who is needed |
| `/team <task>` | whole team: ideas, review, plan, build |
| `/solo <task>` | one builds, another reviews |
| `/ask <question>` | three separate opinions |
| `@gpt <message>` | talk to one AI directly, in your real folder |
| `/manager`, `/advisor` | choose AI, model and effort from your account's live list |
| `/model gemini` | model and effort an AI uses when it builds or reviews |
| `/history` | saved chats: list, `/history 2` to reopen, `/history upi` to search |
| `/login` | log in to an account you skipped, or `/login gpt` to change one |
| `/undo` | take the team's last merge back out of your branch |
| `/status` | sign-in, plan limits, settings |
| `/scores` | how each AI really did on past work |
| `/version` | versions of trio and the three AI programs (also `trio version`) |
| `/help` | everything else |

Type `/` for the command menu, `@` to pick one AI, and `?` for all keys. Shift+Tab switches the mode. Esc twice stops everyone. Anything you type while the team works is passed on to them.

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
| auto | free | free | ask |
| yolo (`trio --yolo`) | free | free | free |

Risky means deleting, pushing, publishing, deploying, changing GitHub or a database, touching secrets, sending data out, working outside the project folder, or changing your machine. Commands that only look at your project, such as `git status`, never ask. Reading a secret file such as `.env`, or your own files outside the project, asks first.

"Always" is for that one command. Saying it to `npm test` does not allow `npm test && something-else`.

## Safety

What trio does for you:

- Every AI has to ask trio, and trio uses the same rules for all three.
- trio itself starts no program that lies in a downloaded project, and no git hooks when it looks around or builds. The one exception are git filters (Git LFS, git-crypt), see the zip file note below. Claude is started without the project's own settings, hooks and servers. Codex ignored them in our tests.
- Keys and passwords are removed before anything is saved, and from a task before it goes to the team.
- New key files, such as `.env.staging` or `server.pem`, are left out of commits, and you are told.

What it cannot do:

- The rules recognise commands by how they are written. A script can hide what it does, so **auto mode is a seat belt, not a wall**. Use `ask` or `edits` in a project you do not trust.
- Your project's test and build commands run code the AIs wrote. trio shows them and asks once before it uses them.
- Key removal knows the usual formats. It cannot recognise every password.
- If you told Codex or Antigravity themselves to trust a folder or always allow something, that still applies.
- **A project you got as a zip file** can hide a `.git` folder with commands in it. git runs those, and the AIs' own programs use git too. If you do not trust the sender, delete that folder and run `git init`. A project you got with `git clone` does not have this problem.
- Whether Gemini's program starts a project's own hooks has not been proven either way with a real account. Google says only after you trust the folder.
- Gemini's program asks trio before it changes files or runs commands. Whether it also asks before it only reads a file inside the project has not been proven yet, so do not rely on it for a `.env`.

Found a security problem? Please use "Report a vulnerability" in the Security tab on GitHub, not a public issue.

## How a team run works

1. **Ideas.** Each AI studies the project alone and proposes. Nobody sees the others.
2. **Honest review.** Each scores the other two with names hidden, never its own.
3. **One plan.** The manager picks the best parts and must answer every serious objection.
4. **Advisor check.** A second opinion before anything is built.
5. **Agree and share.** Everyone says yes or no and bids on tasks. A formula assigns them. You approve, change or cancel.
6. **Building.** Each task gets its own copy of the project. Your checks run, then a different AI reviews.
7. **Final check.** Everything is joined, your checks run again, and two AIs other than the manager review the whole. Serious problems are fixed, or shown to you. You decide whether to merge, and `/undo` takes a merge back out. trio itself never pushes. If an AI wants to push, you are asked first, except in yolo mode.

A run uses about 11 turns for planning, 2 or more per task, and 2 for the final review. `/council light` saves 4. For small things use `/solo` or `@name`.

## If something is wrong

- An AI is not ready: `/status`, then `/login`.
- You do not use one of the three: `/use gemini off`. trio works with the others.
- Just installed and not found: close the terminal and open a new one.
- PowerShell says running scripts is disabled: use Command Prompt, or type `npm.cmd` and `trio.cmd` instead of `npm` and `trio`.
- `npm link` says `EACCES` on macOS: do not use `sudo`. Install Node.js with Homebrew or nvm, then run `npm link` again.
- The browser does not open for sign-in: the address is printed in the terminal, open it yourself.
- Stopped, crashed or out of quota: `/resume`. Finished tasks are kept.
- Wrong test commands: `/checks npm run lint; npm test`.
- Two trio windows in one project: fine. Only one of them can work on the same team run.
- Everything trio stores is in the `.trio` folder in your home folder: chats under `projects/<name>/chats`, and `log.jsonl` with every decision and approval. Delete a file there to delete that chat.

## Develop

```
npm ci
npm test
npm link        makes the `trio` command use this folder
```

`AGENTS.md` has the rules for working on trio itself. No keys or logins belong in this repo, and `npm test` fails if one appears.

`test/real-binaries.test.js` runs the vendors' real programs against stand-in model servers. Install them globally or set `TRIO_BIN`. Pushing to GitHub runs all tests on macOS, Windows and Linux.
