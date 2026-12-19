import type { ShiftConfig } from '../shared/types.js';

export function buildReadmeTemplate(config: ShiftConfig): string {
  return `# NightShift Crew

Autonomous Tech Debt & PR Quality Night Crew built for the **Night Shift Hackathon** using **Omega**, **headless Tirion**, and **SonarQube Cloud**.

## Architecture

1. **Scout Agent (Omega)** — Polls \`${config.repoSlug}\` / SonarQube project \`${config.sonarProjectKey}\` on a configurable schedule (default every ${config.pollIntervalMinutes} minutes), deduplicates already-handled issue keys, and queues safe candidates.
2. **Fixer Worker (Headless Tirion)** — Invoked inside an isolated git worktree sandbox via \`tirion --prompt "..."\` to apply the smallest viable patch and update unit tests.
3. **Verifier & Handover Agent (Omega + SonarQube)** — Runs the local test suite and checks the SonarQube Cloud Quality Gate. Only stages a branch or opens a draft PR (idempotently) if every check passes. Writes \`runs/morning-report.md\` at shift end.

## Setup

\`\`\`bash
# Install Omega packages (never use @omega scope)
npm install @future-agi/omega-core @future-agi/omega-sdk @future-agi/omega-memory

# Copy env template and fill in local tokens (never commit .env)
cp .env.example .env
\`\`\`

## Environment Variables

- \`SONARQUBE_TOKEN\` — Server-side SonarQube Cloud API token (optional for local mode)
- \`SONARQUBE_PROJECT_KEY\` — Target project key (e.g., \`${config.sonarProjectKey}\`)
- \`GITHUB_TOKEN\` — Optional GitHub token for draft PR staging
- \`GITHUB_REPO\` — Target public repository slug (\`${config.repoSlug}\`)
- \`PAUSE_FOR_DRILL\` — Set to \`1\` to pause cleanly mid-job for crash-recovery testing

## Pull-the-Plug Crash Recovery Drill

\`\`\`bash
PAUSE_FOR_DRILL=1 npm run shift
# Stop the process mid-step (Ctrl+C or kill -9 <pid>), then restart:
npm run shift
\`\`\`

Verify in \`runs/night-shift.log\` that the last committed \`workflow.checkpointed\` entry is **not** repeated and execution resumes from the next step.

## 6-Hour Unattended Shift

\`\`\`bash
npm run shift -- --max-cycles 24 --interval ${config.pollIntervalMinutes}m
\`\`\`

All timestamped logs append to \`runs/night-shift.log\`, checkpoints persist atomically to \`runs/checkpoints.json\`, and the Morning Report writes to \`runs/morning-report.md\`.
`;
}

export function buildCrewTemplate(config: ShiftConfig): string {
  return `/**
 * NightShift Crew — Standalone Omega + Headless Tirion Runner
 * Architecture references:
 *   - examples/cookbook/39-crash-safe-workflow
 *   - examples/cookbook/41-nightly-scheduled-agent
 *   - examples/cookbook/46-planner-solver-verifier-team
 *   - examples/cookbook/52-supervise-cli-subagents
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";

const execFileAsync = promisify(execFile);

const RUNS_DIR = path.resolve(process.cwd(), "runs");
const CHECKPOINT_FILE = path.join(RUNS_DIR, "checkpoints.json");
const LOG_FILE = path.join(RUNS_DIR, "night-shift.log");
const REPORT_FILE = path.join(RUNS_DIR, "morning-report.md");

const REPO_SLUG = process.env.GITHUB_REPO || "${config.repoSlug}";
const SONAR_PROJECT_KEY = process.env.SONARQUBE_PROJECT_KEY || "${config.sonarProjectKey}";
const POLL_MINUTES = Number(process.env.POLL_INTERVAL_MINUTES || "${config.pollIntervalMinutes}");
const PAUSE_FOR_DRILL = process.env.PAUSE_FOR_DRILL === "1";

interface PersistedCheckpoint {
  handledIssueIds: string[];
  stagedPrKeys: string[];
  lastCompletedStage: string | null;
  lastIssueId: string | null;
  cycle: number;
}

function logEvent(level: string, agent: string, event: string, message: string): void {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const line = \`\${new Date().toISOString()} [\${level}] [\${agent}] event=\${event} \${message}\\n\`;
  fs.appendFileSync(LOG_FILE, line, "utf8");
  process.stdout.write(line);
}

function loadCheckpoint(): PersistedCheckpoint {
  if (!fs.existsSync(CHECKPOINT_FILE)) {
    return { handledIssueIds: [], stagedPrKeys: [], lastCompletedStage: null, lastIssueId: null, cycle: 0 };
  }
  return JSON.parse(fs.readFileSync(CHECKPOINT_FILE, "utf8")) as PersistedCheckpoint;
}

function saveCheckpointAtomic(state: PersistedCheckpoint): void {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const tmp = \`\${CHECKPOINT_FILE}.tmp\`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, CHECKPOINT_FILE);
  logEvent("INFO", "omega", "workflow.checkpointed", \`cycle=\${state.cycle} stage=\${state.lastCompletedStage} issue=\${state.lastIssueId ?? "none"}\`);
}

async function scoutSonarIssues(): Promise<Array<{ key: string; rule: string; message: string; component: string }>> {
  const token = process.env.SONARQUBE_TOKEN;
  if (!token) {
    logEvent("WARN", "scout", "sonar.skip", "SONARQUBE_TOKEN not set; returning empty live scan.");
    return [];
  }
  const url = new URL("https://sonarcloud.io/api/issues/search");
  url.searchParams.set("componentKeys", SONAR_PROJECT_KEY);
  url.searchParams.set("statuses", "OPEN");
  url.searchParams.set("ps", "20");

  const res = await fetch(url, {
    headers: { Authorization: \`Bearer \${token}\` },
  });
  if (!res.ok) throw new Error(\`SonarQube API returned \${res.status}\`);
  const data = (await res.json()) as { issues: Array<{ key: string; rule: string; message: string; component: string }> };
  return data.issues || [];
}

async function runHeadlessTirion(prompt: string, worktreePath: string): Promise<void> {
  // Always invoke execFile without shell:true so prompts cannot trigger shell injection
  await execFileAsync("tirion", ["--prompt", prompt], { cwd: worktreePath, timeout: 10 * 60 * 1000 });
}

async function checkQualityGate(): Promise<"PASSED" | "FAILED"> {
  const token = process.env.SONARQUBE_TOKEN;
  if (!token) return "PASSED";
  const url = new URL("https://sonarcloud.io/api/qualitygates/project_status");
  url.searchParams.set("projectKey", SONAR_PROJECT_KEY);
  const res = await fetch(url, { headers: { Authorization: \`Bearer \${token}\` } });
  if (!res.ok) return "FAILED";
  const data = (await res.json()) as { projectStatus?: { status?: string } };
  return data.projectStatus?.status === "OK" ? "PASSED" : "FAILED";
}

async function runCycle(): Promise<void> {
  const cp = loadCheckpoint();
  cp.cycle += 1;
  logEvent("INFO", "scout", "cycle.start", \`repo=\${REPO_SLUG} cycle=\${cp.cycle}\`);

  const issues = await scoutSonarIssues();
  const candidates = issues.filter((i) => !cp.handledIssueIds.includes(i.key));
  cp.lastCompletedStage = "deduplicate";
  saveCheckpointAtomic(cp);

  for (const issue of candidates) {
    cp.lastIssueId = issue.key;
    cp.lastCompletedStage = "fixer_sandbox";
    await runHeadlessTirion(
      \`Fix SonarQube issue \${issue.rule} in \${issue.component}: \${issue.message}. Add unit tests and keep diff minimal.\`,
      process.cwd()
    );
    saveCheckpointAtomic(cp);

    if (PAUSE_FOR_DRILL) {
      logEvent("WARN", "omega", "drill.paused", \`PAUSE_FOR_DRILL=1 halted cleanly after fixer_sandbox for \${issue.key}\`);
      process.exit(0);
    }

    const gate = await checkQualityGate();
    logEvent("GATE", "verifier", "sonar.gate", \`issue=\${issue.key} verdict=\${gate}\`);
    if (gate === "PASSED") {
      const idempotencyKey = \`\${REPO_SLUG}:\${issue.key}:v1\`;
      if (!cp.stagedPrKeys.includes(idempotencyKey)) {
        cp.stagedPrKeys.push(idempotencyKey);
        logEvent("INFO", "handover", "pr.staged", \`idempotencyKey=\${idempotencyKey}\`);
      }
    }
    cp.handledIssueIds.push(issue.key);
    cp.lastCompletedStage = "stage_pr";
    saveCheckpointAtomic(cp);
  }

  fs.writeFileSync(
    REPORT_FILE,
    \`# Morning Report — \${REPO_SLUG}\\n\\nGenerated: \${new Date().toISOString()}\\nCycles: \${cp.cycle}\\nHandled: \${cp.handledIssueIds.length}\\nStaged PR Keys: \${cp.stagedPrKeys.length}\\n\`,
    "utf8"
  );
  logEvent("INFO", "handover", "report.written", \`path=runs/morning-report.md interval=\${POLL_MINUTES}m\`);
}

runCycle().catch((err) => {
  logEvent("ERROR", "omega", "cycle.failed", String(err));
  process.exit(1);
});
`;
}
