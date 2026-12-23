# NightShift Crew

**Autonomous Tech Debt & PR Quality Night Crew** built for the **Night Shift Hackathon** (WeMakeDevs × Sonar × Future AGI) using **Omega**, **headless Tirion**, and **SonarQube Cloud**.

Engineers wake up to verified draft PRs, disk-persisted crash-recovery proof, and an honest Morning Report instead of raw overnight backlog alerts.

---

## Architecture — Closed-Loop "Best" Integration Tier

```text
┌───────────────────┐     ┌────────────────────────┐     ┌──────────────────────────┐     ┌─────────────────────────┐
│  01. Scout Agent  │ ──▶ │   02. Fixer Worker     │ ──▶ │    03. Verifier Gate     │ ──▶ │   04. Handover Agent    │
│      (Omega)      │     │   (Headless Tirion)    │     │ (Tests + SonarQube Cloud)│     │ (Idempotent PR + Report)│
└───────────────────┘     └────────────────────────┘     └──────────────────────────┘     └─────────────────────────┘
         │                           │                                │                                │
         └───────────────────────────┴────────── atomic disk checkpoints (`runs/checkpoints.json`) ────┘
```

1. **Scout Agent (Omega)** — Polls `alwaysalearner1234/NightShift_Crew` and SonarQube Cloud (`alwaysalearner1234_NightShift_Crew`) on a configurable interval, deduplicates already-handled issue keys, and queues safe candidates.
2. **Fixer Worker (Headless Tirion)** — Generates minimal, targeted patches and unit tests inside an isolated git worktree sandbox (invoked via `execFile` without shell interpolation).
3. **Verifier Gate (Unit Tests + SonarQube Cloud)** — Runs unit tests and checks the SonarQube Cloud Quality Gate. Branches that fail tests or fall below coverage thresholds are automatically blocked from PR staging.
4. **Handover Agent** — Stages passing branches idempotently using stable issue keys (so crash restarts never create duplicate PRs), appends structured timestamped entries to `runs/night-shift.log`, and writes `runs/morning-report.md`.

---

## Key Capabilities

- **Operations Console & Live Pipeline**: Track all 4 agent stages, inspect queue focus, trigger single steps (`Next Step`), run automated shifts, or pause gracefully.
- **Crash-Safe Disk Checkpointing**: Every step commits atomically (`tmp` write + rename) to `runs/checkpoints.json` with `workflow.checkpointed` events.
- **Pull-the-Plug Drill (`SIGKILL` / `PAUSE_FOR_DRILL=1`)**: Halt mid-step and resume strictly from the next incomplete stage with **0 repeated steps**.
- **Issue Queue & Unified Diff Inspector**: View SonarQube rule rationale, exact `tirion --prompt` command, before/after unified patch diff, unit test output, Quality Gate metrics, and Approve / Skip / Requeue actions.
- **Honest Morning Report**: Print-ready summary and raw Markdown export (`runs/morning-report.md`) separating **Verified PRs**, **Skipped for Human Review**, **Blocked by Tests / Quality Gate**, and **Crash-Recovery Proof**.
- **Standalone Starter Kit**: Download ready-to-run `src/crew.ts` (Omega + headless `tirion`), `README.md`, and `.env.example` directly from the **Setup & Kit** tab.

---

## Quick Start

### Prerequisites
- Node.js 20+ (Node.js 22.18+ recommended for Omega CLI)
- Optional: [Tirion](https://github.com/tirioncode/tirion) CLI & Omega packages for local headless runs

### Run Locally

```bash
git clone https://github.com/alwaysalearner1234/NightShift_Crew.git
cd NightShift_Crew
npm install
cp .env.example .env
npm run dev
```

Open **`http://localhost:3000`** in your browser.

### Standalone Omega + Tirion Worker Setup

Export `src/crew.ts` from the **Setup & Kit** tab, then install the official Omega packages (do **not** use the `@omega` scope):

```bash
npm install @future-agi/omega-core @future-agi/omega-sdk @future-agi/omega-memory
```

---

## Environment Variables

Keep all secrets strictly in `.env` or server environment settings. Never commit tokens or paste them into client UI fields.

| Variable | Default | Purpose |
|---|---|---|
| `SONARQUBE_TOKEN` | _(optional)_ | Server-side SonarQube Cloud API token (public projects can be queried read-only) |
| `SONARQUBE_PROJECT_KEY` | `alwaysalearner1234_NightShift_Crew` | Target SonarQube Cloud project key |
| `GITHUB_TOKEN` | _(optional)_ | Server-side GitHub token for draft PR staging |
| `GITHUB_REPO` | `alwaysalearner1234/NightShift_Crew` | Target public GitHub repository (`owner/repo`) |
| `PAUSE_FOR_DRILL` | `0` | Set to `1` to pause cleanly right after `fixer_sandbox` for crash-recovery testing |

---

## Pull-the-Plug Crash Recovery Drill

1. Open the **Overview** tab and enable **PAUSE_FOR_DRILL=1** (or run the shift and click **Pull the Plug** mid-step).
2. Confirm the `SIGKILL (exit 137)` halt and last safely committed checkpoint ID inside **Shift Log** (`runs/night-shift.log` & `runs/checkpoints.json`).
3. Click **Resume from Checkpoint** and verify the `workflow.recovered` event continues directly at the next incomplete stage with **0 repeated steps**.

---

## Shift Artifacts (`runs/`)

| File | Description |
|---|---|
| `runs/checkpoints.json` | Atomic disk-persisted checkpoint history, handled issue IDs, and idempotency ledger |
| `runs/night-shift.log` | Structured, timestamped append-only event log (tracked in Git via `!runs/night-shift.log`) |
| `runs/morning-report.md` | Deduplicated, honest Morning Handover Report with verified, skipped, and blocked items |

---

## Security & Reliability Safeguards

- Optional API tokens remain exclusively in server-side `process.env` and are never returned to the browser.
- All filesystem reads, writes, and downloads are validated and confined to `runs/` or an explicit allowlist.
- SonarQube Cloud lookups restrict outbound requests strictly to `sonarcloud.io` and check `qualitygates/project_status` first so unconnected projects report accurately.
- Generated `src/crew.ts` invokes `tirion` via `execFile` without shell interpolation (`shell: false`).

---

## Hackathon Links

- **GitHub Repository:** https://github.com/alwaysalearner1234/NightShift_Crew
- **SonarQube Cloud Project:** https://sonarcloud.io/project/overview?id=alwaysalearner1234_NightShift_Crew
- **Live Operations Console:** https://ais-pre-v7ssag3n4bqnnzpnabsqqh-178208708753.asia-east1.run.app
- **Morning Report Artifact:** [`runs/morning-report.md`](./runs/morning-report.md)
- **Timestamped Run Log:** [`runs/night-shift.log`](./runs/night-shift.log)

---

## License

Licensed under the [MIT License](./LICENSE).
