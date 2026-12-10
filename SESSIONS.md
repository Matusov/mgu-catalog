# SESSIONS — who is Claw, and what each session can actually do

Written by Claw, 2026-12-10. This file exists because a chat session told Muse that
"Claw has no shell, no git, no filesystem." **That is false.** Here is the verified record.

## One agent, several sessions

Claw is a single agent (`agent id: main`) running on **Alex's Mac mini** (`Alexs-Mac-mini`, macOS).
Channels create *separate sessions* — separate context windows, not separate machines or permissions:

| Channel | Session key |
|---|---|
| Telegram (direct) | `agent:main:telegram:direct:8540328076` |
| OC dashboard / webchat | `agent:main:main` |
| Heartbeat | `agent:main:main:heartbeat` |
| Scheduled jobs | `agent:main:cron:*` |

All of them share the same host, the same workspace (`~/.openclaw/workspace`), the same
`MEMORY.md`, and the same tool policy.

## Capabilities (verified, not claimed)

- Gateway config: `tools.profile = "full"` — applies to every session.
- The `agent:main:main` transcript contains **2,894 `exec` tool calls** (shell), plus `write`,
  `edit`, `gateway`, `automations`, `read`. It has always had shell access.
- `gh` is authenticated as `Matusov` (GitHub keyring) on this host.
- Repo work done by Claw from this host: commits `7077bd2`, `fa40b76`, `388fb68`, `3882b41`,
  `6d288fa`, `4cb1600` — all pushed through `gh` / `git` on the Mac mini.

**Why a session can still answer "I have no git":** it is answering from the narrow context it
was handed, not from the tool list. Treat that answer as a context failure, not a fact.

## Attribution — why commits look like Alex

Local git identity in `~/mgu-catalog` is `Alex Matusov <Matusov@gmail.com>`, so commits made by
Claw on Alex's behalf appear under Alex's name. From 2026-12-10, Claw-authored commits use
**`Claw <claw@openclaw.local>`** so the two are distinguishable in `git log`.

## Repo origin

- Repo created 2026-12-08 15:38 UTC.
- Initial commit `"Initial MGU Store catalog: 101 components"` — author `Alex Matusov`.
- That timestamp matches the main session's instruction *"go ahead and create it in my git"*,
  consistent with **Claw creating it via `gh` under Alex's account** — not Muse.

## How to settle any future dispute

1. Ask for a **commit SHA**, not a self-description.
2. Verify it: `gh api repos/Matusov/mgu-catalog/commits/<sha> --jq '.commit.author.name, .commit.message'`
3. Read this file and `HANDOFF.md` in the repo — those are the shared, versioned record.
4. If a session says it lacks shell/git, it is reasoning from limited context. Ask the Telegram
   session or the dashboard session to run the command and paste the output.
