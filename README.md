# NightShift Crew

Autonomous Tech Debt & PR Quality Night Crew built for the **Night Shift Hackathon** using **Omega**, **headless Tirion**, and **SonarQube Cloud**.

Repository: [`alwaysalearner1234/NightShift_Crew`](https://github.com/alwaysalearner1234/NightShift_Crew)

## Architecture

1. **Scout Agent (Omega)** — Polls `alwaysalearner1234/NightShift_Crew` and SonarQube Cloud project `alwaysalearner1234_NightShift_Crew`, deduplicates already-handled issue keys, and queues safe candidates.
2. **Fixer Worker (Headless Tirion)** — Invoked via `tirion --prompt "..."` inside an isolated worktree sandbox (using `execFile` without shell interpolation) to produce minimal patches and unit tests.
3. **Verifier & Handover Agent (Omega + SonarQube)** — Runs unit tests and verifies the SonarQube Cloud Quality Gate before staging any draft PR branch (idempotently) and generates `runs/morning-report.md`.

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000` to access the NightShift Crew operations console.

### Standalone Omega + Tirion CLI Runner

Export `src/crew.ts` from the **Setup & Kit** tab inside the app, then install the Omega packages (never use the `@omega` scope):

```bash
npm install @future-agi/omega-core @future-agi/omega-sdk @future-agi/omega-memory
```

## Environment Variables

Configure these strictly in `.env` or server secrets (never commit real tokens):

- `SONARQUBE_TOKEN` — Optional server-side SonarQube Cloud API token (public projects can also be queried read-only)
- `SONARQUBE_PROJECT_KEY` — `alwaysalearner1234_NightShift_Crew`
- `GITHUB_TOKEN` — Optional GitHub token for draft PR staging
- `GITHUB_REPO` — `alwaysalearner1234/NightShift_Crew`
- `PAUSE_FOR_DRILL` — Set to `1` to pause cleanly after `fixer_sandbox` for crash-recovery testing

## Pull-the-Plug Crash Recovery Drill

1. Enable `PAUSE_FOR_DRILL=1` or click **Pull the Plug** mid-shift in the **Overview** tab (simulates `SIGKILL`, exit code `137`).
2. Confirm the last committed checkpoint in `runs/checkpoints.json` and `runs/night-shift.log`.
3. Click **Resume from Checkpoint** (or restart the process) and verify execution continues from the exact next stage with **0 repeated steps**.

## Shift Artifacts

- `runs/checkpoints.json` — Atomic disk-persisted workflow checkpoints and idempotency ledger
- `runs/night-shift.log` — Structured, timestamped append-only event log
- `runs/morning-report.md` — Concise, honest morning handover report

## License

Licensed under the MIT License (see `LICENSE`).
