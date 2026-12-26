# Rules for any AI or person working on trio

trio runs Claude, GPT and Gemini as one coding team in one terminal, on the user's own subscriptions. Read `docs/ARCHITECTURE.md` before changing how it works.

## Commands

```
npm ci          install
npm run build   compile to dist/
npm test        build, then run every test
```

Every change must leave `npm test` green. `test/real-binaries.test.js` needs the three vendor programs installed, or it is skipped.

## Never

- Never commit a key, token, password or login file. `test/repo.test.js` fails if anything key-shaped is in the repo.
- Never read, copy or store a vendor's login. trio only starts the vendors' own unmodified programs.
- Never pass a prompt or a secret as a command-line argument. Use stdin or the environment.
- Never let an action skip `src/core/gate.ts`. All three AIs get the same permission policy from that one file.
- Never hardcode a model name. Model lists are read live from each program.
- Never store trio's data inside the user's project. It lives under `~/.trio`.

## Always

- Keep it working on macOS and Windows: no shell-only tricks in `src/`, paths through `node:path`, processes through `src/core/proc.ts`.
- Keep the four runtime dependencies (ink, react, cross-spawn, zod) unless there is a strong reason to add one.
- Text the user sees is short, plain English.
- A new behaviour gets a test that would fail without it.

## Where things are

| Folder | What |
|---|---|
| `src/core` | processes, permission gate, risk rules, git, config, saved chats, scores |
| `src/agents` | one adapter per AI, plus sign-in |
| `src/engine` | the team process: ideas, review, plan, tasks, build, merge |
| `src/ui` | the terminal screen and slash commands |
| `test` | unit tests, full team runs with scripted AIs, and runs with the real programs |
