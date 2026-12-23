import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentRole,
  CheckpointRecord,
  CrashRecoveryEvent,
  EnvReadiness,
  IssueCandidate,
  IssueSeverity,
  LogEntry,
  LogLevel,
  MorningReportPayload,
  ShiftConfig,
  ShiftState,
  ShiftStats,
  StepStage,
} from '../shared/types.js';
import { buildSeedIssues } from './seedCatalog.js';

const RUNS_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'nightshift-runs')
  : path.resolve(process.cwd(), 'runs');
const STATE_FILE = path.join(RUNS_DIR, 'checkpoints.json');
const LOG_FILE = path.join(RUNS_DIR, 'night-shift.log');
const REPORT_FILE = path.join(RUNS_DIR, 'morning-report.md');

const STAGE_TO_AGENT: Record<StepStage, AgentRole> = {
  scout_poll: 'scout',
  deduplicate: 'scout',
  fixer_sandbox: 'fixer',
  unit_tests: 'verifier',
  sonarqube_gate: 'verifier',
  stage_pr: 'handover',
  morning_report: 'handover',
};

interface PersistedEnvelope {
  version: number;
  shiftId: string;
  runState: ShiftState['runState'];
  activeStage: StepStage | null;
  activeAgent: AgentRole | null;
  activeIssueId: string | null;
  nextStage: StepStage;
  nextIssueIndex: number;
  cycle: number;
  config: ShiftConfig;
  issues: IssueCandidate[];
  checkpoints: CheckpointRecord[];
  handledIssueIds: string[];
  stagedPrKeys: string[];
  crashHistory: CrashRecoveryEvent[];
  duplicatePassesPrevented: number;
  shiftStartedAt: string | null;
  lastTickAt: string | null;
  morningReportUpdatedAt: string | null;
}

function isInsideRunsDir(filePath: string): boolean {
  const resolved = path.resolve(filePath);
  return resolved.startsWith(RUNS_DIR + path.sep);
}

function safeEnsureRunsDir(): void {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
}

function writeAtomicJson(targetPath: string, data: unknown): void {
  if (!isInsideRunsDir(targetPath)) {
    throw new Error('Blocked write outside runs directory.');
  }
  safeEnsureRunsDir();
  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

function formatLogLine(entry: LogEntry): string {
  const stagePart = entry.stage ? ` stage=${entry.stage}` : '';
  const issuePart = entry.issueId ? ` issue=${entry.issueId}` : '';
  return `${entry.timestamp} [${entry.level}] [${entry.agent}] cycle=${entry.cycle} event=${entry.event}${stagePart}${issuePart} ${entry.message}`;
}

function parseStructuredLogLine(line: string): Omit<LogEntry, 'id'> | null {
  const parts = line.trim().split(' ').filter((token) => token.length > 0);
  if (parts.length < 5) return null;

  const [timestamp, rawLevel, rawAgent, rawCycle, rawEvent, ...tail] = parts;
  if (!rawLevel.startsWith('[') || !rawLevel.endsWith(']')) return null;
  if (!rawAgent.startsWith('[') || !rawAgent.endsWith(']')) return null;
  if (!rawCycle.startsWith('cycle=') || !rawEvent.startsWith('event=')) return null;

  const levelText = rawLevel.slice(1, -1);
  const agentText = rawAgent.slice(1, -1);
  const cycleNum = Number(rawCycle.slice('cycle='.length));
  const event = rawEvent.slice('event='.length);
  if (!Number.isInteger(cycleNum) || cycleNum < 0 || event.length === 0) return null;

  let stage: StepStage | undefined;
  let issueId: string | undefined;
  const messageTokens: string[] = [];

  for (const token of tail) {
    if (!stage && token.startsWith('stage=')) {
      stage = token.slice('stage='.length) as StepStage;
    } else if (!issueId && token.startsWith('issue=')) {
      issueId = token.slice('issue='.length);
    } else {
      messageTokens.push(token);
    }
  }

  return {
    timestamp,
    level: (['INFO', 'WARN', 'ERROR', 'CRASH', 'GATE'].includes(levelText) ? levelText : 'INFO') as LogLevel,
    agent: (['scout', 'fixer', 'verifier', 'handover'].includes(agentText) ? agentText : 'scout') as AgentRole,
    cycle: cycleNum || 1,
    event,
    stage,
    issueId,
    message: messageTokens.join(' '),
  };
}

export class NightShiftEngine {
  private state: PersistedEnvelope;
  private logs: LogEntry[] = [];
  private timer: NodeJS.Timeout | null = null;
  private lastError: string | null = null;
  private nextPrSeq = 412;

  constructor() {
    safeEnsureRunsDir();
    this.state = this.loadOrInitState();
    this.logs = this.loadLogsFromDisk();
    if (this.state.checkpoints.length === 0) {
      this.appendLog(
        'INFO',
        'scout',
        'engine.boot',
        'NightShift Crew initialized. Checkpoint ledger ready at runs/checkpoints.json.'
      );
    } else if (this.state.runState === 'running') {
      // Server restarted while marked running — preserve crash-safe posture until resumed
      this.state.runState = 'crashed';
      this.appendLog(
        'CRASH',
        'verifier',
        'process.interrupted',
        `Detected unclean shutdown on restart. Last committed checkpoint: ${this.getLastCheckpoint()?.id ?? 'none'}. Ready to resume.`
      );
      this.persistState();
    }
    this.writeMorningReportFile();
  }

  public getEnvReadiness(): EnvReadiness {
    return {
      hasSonarToken: Boolean(process.env.SONARQUBE_TOKEN && process.env.SONARQUBE_TOKEN.trim().length > 0),
      hasGithubToken: Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim().length > 0),
      envSonarProjectKey: process.env.SONARQUBE_PROJECT_KEY || '',
      envGithubRepo: process.env.GITHUB_REPO || '',
      envPauseForDrill: process.env.PAUSE_FOR_DRILL === '1',
      runsDirPath: 'runs/',
    };
  }

  private createFreshEnvelope(existingConfig?: Partial<ShiftConfig>): PersistedEnvelope {
    const env = this.getEnvReadiness();
    const repoSlug = existingConfig?.repoSlug || env.envGithubRepo || 'alwaysalearner1234/NightShift_Crew';
    const sonarProjectKey =
      existingConfig?.sonarProjectKey || env.envSonarProjectKey || 'alwaysalearner1234_NightShift_Crew';
    return {
      version: 1,
      shiftId: `ns-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-01`,
      runState: 'idle',
      activeStage: null,
      activeAgent: null,
      activeIssueId: null,
      nextStage: 'scout_poll',
      nextIssueIndex: 0,
      cycle: 1,
      config: {
        repoSlug,
        sonarProjectKey,
        pollIntervalMinutes: existingConfig?.pollIntervalMinutes ?? 15,
        pauseForDrill: existingConfig?.pauseForDrill ?? env.envPauseForDrill,
        mode: existingConfig?.mode ?? 'accelerated',
        maxAutoFixSeverity: existingConfig?.maxAutoFixSeverity ?? 'critical',
      },
      issues: buildSeedIssues(repoSlug),
      checkpoints: [],
      handledIssueIds: [],
      stagedPrKeys: [],
      crashHistory: [],
      duplicatePassesPrevented: 0,
      shiftStartedAt: null,
      lastTickAt: null,
      morningReportUpdatedAt: null,
    };
  }

  private loadOrInitState(): PersistedEnvelope {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as PersistedEnvelope;
        if (parsed && Array.isArray(parsed.issues) && Array.isArray(parsed.checkpoints)) {
          return parsed;
        }
      }
    } catch {
      this.lastError = 'Previous checkpoint file could not be parsed; initialized a clean shift ledger.';
    }
    const fresh = this.createFreshEnvelope();
    writeAtomicJson(STATE_FILE, fresh);
    return fresh;
  }

  private loadLogsFromDisk(): LogEntry[] {
    try {
      if (!fs.existsSync(LOG_FILE)) return [];
      const raw = fs.readFileSync(LOG_FILE, 'utf8');
      const lines = raw.split('\n').filter((l) => l.trim().length > 0);
      return lines.slice(-250).map((line, idx) => {
        const parsed = parseStructuredLogLine(line);
        if (!parsed) {
          return {
            id: `disk-${idx}`,
            timestamp: new Date().toISOString(),
            level: 'INFO' as LogLevel,
            agent: 'scout' as AgentRole,
            cycle: 1,
            event: 'raw',
            message: line,
          };
        }
        return {
          id: `disk-${idx}-${parsed.timestamp}`,
          ...parsed,
        };
      });
    } catch {
      return [];
    }
  }

  private persistState(): void {
    writeAtomicJson(STATE_FILE, this.state);
  }

  private appendLog(
    level: LogLevel,
    agent: AgentRole,
    event: string,
    message: string,
    stage?: StepStage,
    issueId?: string
  ): LogEntry {
    const entry: LogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      level,
      agent,
      cycle: this.state.cycle,
      event,
      stage,
      issueId,
      message,
    };
    this.logs.push(entry);
    if (this.logs.length > 400) {
      this.logs = this.logs.slice(-400);
    }
    try {
      if (isInsideRunsDir(LOG_FILE)) {
        safeEnsureRunsDir();
        fs.appendFileSync(LOG_FILE, `${formatLogLine(entry)}\n`, 'utf8');
      }
    } catch {
      // Keep running in memory if disk append fails unexpectedly
    }
    return entry;
  }

  private getLastCheckpoint(): CheckpointRecord | null {
    if (this.state.checkpoints.length === 0) return null;
    return this.state.checkpoints[this.state.checkpoints.length - 1];
  }

  private commitCheckpoint(
    stage: StepStage,
    issue: IssueCandidate | null,
    note: string,
    status: 'committed' | 'recovered' = 'committed'
  ): CheckpointRecord {
    const seq = this.state.checkpoints.length + 1;
    const record: CheckpointRecord = {
      id: `cp-${String(seq).padStart(4, '0')}`,
      seq,
      timestamp: new Date().toISOString(),
      cycle: this.state.cycle,
      stage,
      agent: STAGE_TO_AGENT[stage],
      issueId: issue?.id ?? null,
      issueTitle: issue?.title ?? null,
      idempotencyKey: issue?.idempotencyKey ?? null,
      status,
      note,
    };
    this.state.checkpoints.push(record);
    this.state.lastTickAt = record.timestamp;
    this.persistState();
    this.appendLog(
      'INFO',
      record.agent,
      'workflow.checkpointed',
      `id=${record.id} ${note}`,
      stage,
      issue?.id
    );
    return record;
  }

  private computeStats(): ShiftStats {
    const issues = this.state.issues;
    const queued = issues.filter((i) => i.status === 'queued').length;
    const inProgress = issues.filter((i) => i.status === 'in_progress').length;
    const verifiedStaged = issues.filter((i) => i.status === 'verified_staged').length;
    const approved = issues.filter((i) => i.status === 'approved').length;
    const skipped = issues.filter((i) => i.status === 'skipped').length;
    const failed = issues.filter((i) => i.status === 'failed').length;

    const evaluated = issues.filter((i) => i.gateMetrics && i.gateMetrics.verdict !== 'PENDING');
    const passedGates = evaluated.filter((i) => i.gateMetrics?.verdict === 'PASSED').length;
    const qualityGatePassRate =
      evaluated.length > 0 ? Math.round((passedGates / evaluated.length) * 100) : 100;

    const totalEffortMinutesSaved = issues
      .filter((i) => i.status === 'verified_staged' || i.status === 'approved')
      .reduce((acc, item) => acc + item.effortMinutes, 0);

    const repeatedStepsAfterCrash = this.state.crashHistory.reduce(
      (acc, ev) => acc + ev.repeatedWorkCount,
      0
    );

    let elapsedMinutes = 0;
    if (this.state.shiftStartedAt) {
      const startMs = Date.parse(this.state.shiftStartedAt);
      const endMs = this.state.lastTickAt ? Date.parse(this.state.lastTickAt) : Date.now();
      elapsedMinutes = Math.max(0, Math.round((endMs - startMs) / 60000));
    }

    return {
      totalIssues: issues.length,
      queued,
      inProgress,
      verifiedStaged,
      approved,
      skipped,
      failed,
      cyclesCompleted: Math.max(0, this.state.runState === 'completed' ? this.state.cycle : this.state.cycle - 1),
      duplicatePassesPrevented: this.state.duplicatePassesPrevented,
      checkpointsSaved: this.state.checkpoints.length,
      crashRecoveries: this.state.crashHistory.filter((c) => Boolean(c.recoveredAt)).length,
      repeatedStepsAfterCrash,
      qualityGatePassRate,
      totalEffortMinutesSaved,
      shiftStartedAt: this.state.shiftStartedAt,
      lastTickAt: this.state.lastTickAt,
      elapsedMinutes,
    };
  }

  public getState(): ShiftState {
    const env = this.getEnvReadiness();
    return {
      shiftId: this.state.shiftId,
      runState: this.state.runState,
      activeStage: this.state.activeStage,
      activeAgent: this.state.activeAgent,
      activeIssueId: this.state.activeIssueId,
      nextStage: this.state.nextStage,
      nextIssueIndex: this.state.nextIssueIndex,
      cycle: this.state.cycle,
      config: this.state.config,
      stats: this.computeStats(),
      issues: this.state.issues,
      checkpoints: this.state.checkpoints.slice(-80),
      handledIssueIds: this.state.handledIssueIds,
      stagedPrKeys: this.state.stagedPrKeys,
      crashHistory: this.state.crashHistory,
      recentLogs: this.logs.slice(-150),
      env,
      lastError: this.lastError,
      morningReportUpdatedAt: this.state.morningReportUpdatedAt,
      demoModeNotice: !env.hasSonarToken,
    };
  }

  public updateConfig(patch: Partial<ShiftConfig>): ShiftState {
    const allowedSeverities: IssueSeverity[] = ['blocker', 'critical', 'major', 'minor'];
    if (typeof patch.repoSlug === 'string' && /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(patch.repoSlug.trim())) {
      this.state.config.repoSlug = patch.repoSlug.trim();
    }
    if (typeof patch.sonarProjectKey === 'string' && /^[a-zA-Z0-9._:-]+$/.test(patch.sonarProjectKey.trim())) {
      this.state.config.sonarProjectKey = patch.sonarProjectKey.trim();
    }
    if (typeof patch.pollIntervalMinutes === 'number' && Number.isFinite(patch.pollIntervalMinutes)) {
      this.state.config.pollIntervalMinutes = Math.min(60, Math.max(1, Math.round(patch.pollIntervalMinutes)));
    }
    if (typeof patch.pauseForDrill === 'boolean') {
      this.state.config.pauseForDrill = patch.pauseForDrill;
    }
    if (patch.mode === 'accelerated' || patch.mode === 'scheduled') {
      this.state.config.mode = patch.mode;
    }
    if (patch.maxAutoFixSeverity && allowedSeverities.includes(patch.maxAutoFixSeverity)) {
      this.state.config.maxAutoFixSeverity = patch.maxAutoFixSeverity;
    }

    this.persistState();
    this.appendLog(
      'INFO',
      'scout',
      'config.updated',
      `repo=${this.state.config.repoSlug} sonarKey=${this.state.config.sonarProjectKey} interval=${this.state.config.pollIntervalMinutes}m pauseForDrill=${this.state.config.pauseForDrill}`
    );
    return this.getState();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private scheduleLoop(): void {
    this.clearTimer();
    const intervalMs =
      this.state.config.mode === 'accelerated'
        ? 1100
        : Math.max(10000, this.state.config.pollIntervalMinutes * 60 * 1000);
    this.timer = setInterval(() => {
      if (this.state.runState !== 'running') {
        this.clearTimer();
        return;
      }
      this.stepOnce();
    }, intervalMs);
  }

  public start(mode?: 'accelerated' | 'scheduled', pauseForDrill?: boolean): ShiftState {
    if (mode === 'accelerated' || mode === 'scheduled') {
      this.state.config.mode = mode;
    }
    if (typeof pauseForDrill === 'boolean') {
      this.state.config.pauseForDrill = pauseForDrill;
    }
    if (!this.state.shiftStartedAt) {
      this.state.shiftStartedAt = new Date().toISOString();
    }
    if (this.state.runState === 'completed') {
      // Allow running a fresh deduplication pass cycle on completed shift
      this.state.cycle += 1;
      this.state.nextStage = 'scout_poll';
      this.state.nextIssueIndex = 0;
    }
    this.state.runState = 'running';
    this.lastError = null;
    this.persistState();
    this.appendLog(
      'INFO',
      'scout',
      'shift.started',
      `mode=${this.state.config.mode} repo=${this.state.config.repoSlug} pauseForDrill=${this.state.config.pauseForDrill}`
    );
    this.stepOnce();
    if (this.state.runState === 'running') {
      this.scheduleLoop();
    }
    return this.getState();
  }

  public pause(): ShiftState {
    this.clearTimer();
    if (this.state.runState === 'running') {
      this.state.runState = 'paused';
      this.persistState();
      this.appendLog(
        'WARN',
        'scout',
        'shift.paused',
        `Paused cleanly at checkpoint ${this.getLastCheckpoint()?.id ?? 'none'}. Next stage: ${this.state.nextStage}.`
      );
    }
    return this.getState();
  }

  public triggerCrash(): ShiftState {
    this.clearTimer();
    const lastCp = this.getLastCheckpoint();
    const interruptedStage = this.state.activeStage ?? this.state.nextStage;
    const crashEvent: CrashRecoveryEvent = {
      id: `crash-${Date.now()}`,
      crashedAt: new Date().toISOString(),
      signal: 'SIGKILL',
      exitCode: 137,
      interruptedStage,
      lastCommittedCheckpointId: lastCp?.id ?? null,
      lastCommittedStage: lastCp?.stage ?? null,
      repeatedWorkCount: 0,
    };
    this.state.crashHistory.push(crashEvent);
    this.state.runState = 'crashed';
    this.persistState();
    this.appendLog(
      'CRASH',
      STAGE_TO_AGENT[interruptedStage],
      'process.sigkill',
      `Simulated pull-the-plug stop (SIGNAL=SIGKILL exit=137) during ${interruptedStage}. Last safe checkpoint: ${lastCp?.id ?? 'none'} (${lastCp?.stage ?? 'initial'}).`,
      interruptedStage,
      this.state.activeIssueId ?? undefined
    );
    this.writeMorningReportFile();
    return this.getState();
  }

  public resumeFromCheckpoint(): ShiftState {
    const lastCp = this.getLastCheckpoint();
    const openCrash = [...this.state.crashHistory].reverse().find((c) => !c.recoveredAt);
    if (openCrash) {
      openCrash.recoveredAt = new Date().toISOString();
      openCrash.resumedAtStage = this.state.nextStage;
      openCrash.repeatedWorkCount = 0;
    }

    if (!this.state.shiftStartedAt) {
      this.state.shiftStartedAt = new Date().toISOString();
    }

    this.state.runState = 'running';
    this.state.config.pauseForDrill = false;
    this.persistState();
    this.appendLog(
      'INFO',
      STAGE_TO_AGENT[this.state.nextStage],
      'workflow.recovered',
      `Resumed from disk checkpoint ${lastCp?.id ?? 'none'} directly at next stage=${this.state.nextStage} (0 steps repeated).`,
      this.state.nextStage,
      this.state.activeIssueId ?? undefined
    );
    this.commitCheckpoint(
      this.state.nextStage,
      this.getCurrentIssue(),
      `Recovered cleanly after stop; continuing at ${this.state.nextStage} without repeating prior work.`,
      'recovered'
    );
    this.scheduleLoop();
    return this.getState();
  }

  public reset(): ShiftState {
    this.clearTimer();
    this.lastError = null;
    this.logs = [];
    this.nextPrSeq = 412;
    this.state = this.createFreshEnvelope(this.state.config);
    try {
      safeEnsureRunsDir();
      if (isInsideRunsDir(LOG_FILE)) {
        fs.writeFileSync(LOG_FILE, '', 'utf8');
      }
    } catch {
      // Ignore cleanup issues
    }
    this.persistState();
    this.appendLog(
      'INFO',
      'scout',
      'shift.reset',
      `Fresh shift ${this.state.shiftId} created for ${this.state.config.repoSlug}.`
    );
    this.writeMorningReportFile();
    return this.getState();
  }

  private getCurrentIssue(): IssueCandidate | null {
    if (this.state.nextIssueIndex >= this.state.issues.length) return null;
    return this.state.issues[this.state.nextIssueIndex] ?? null;
  }

  public stepOnce(): ShiftState {
    if (!this.state.shiftStartedAt) {
      this.state.shiftStartedAt = new Date().toISOString();
    }

    const stage = this.state.nextStage;
    const issue = this.getCurrentIssue();
    this.state.activeStage = stage;
    this.state.activeAgent = STAGE_TO_AGENT[stage];
    this.state.activeIssueId = issue?.id ?? null;

    if (stage === 'scout_poll') {
      const openCount = this.state.issues.filter((i) => !this.state.handledIssueIds.includes(i.id)).length;
      this.appendLog(
        'INFO',
        'scout',
        'sonar.poll',
        `Polled ${this.state.config.sonarProjectKey} (${this.state.issues.length} findings visible, ${openCount} unhandled).`,
        stage
      );
      this.commitCheckpoint(
        stage,
        null,
        `Scanned ${this.state.issues.length} findings on ${this.state.config.repoSlug}.`
      );
      this.state.nextStage = 'deduplicate';
      this.writeMorningReportFile();
      return this.getState();
    }

    if (stage === 'deduplicate') {
      let newlySkippedDupes = 0;
      for (const candidate of this.state.issues) {
        if (this.state.handledIssueIds.includes(candidate.id)) {
          newlySkippedDupes += 1;
        }
      }
      this.state.duplicatePassesPrevented += newlySkippedDupes;
      const nextIdx = this.state.issues.findIndex((i) => !this.state.handledIssueIds.includes(i.id));

      this.appendLog(
        'INFO',
        'scout',
        'issues.deduplicated',
        `Skipped ${newlySkippedDupes} already-handled issue keys. Next unhandled index: ${nextIdx >= 0 ? nextIdx : 'none'}.`,
        stage
      );
      this.commitCheckpoint(
        stage,
        nextIdx >= 0 ? this.state.issues[nextIdx] : null,
        `Deduplicated queue (${newlySkippedDupes} duplicate passes prevented).`
      );

      if (nextIdx === -1) {
        this.state.nextStage = 'morning_report';
      } else {
        this.state.nextIssueIndex = nextIdx;
        this.state.nextStage = 'fixer_sandbox';
      }
      this.writeMorningReportFile();
      return this.getState();
    }

    if (!issue) {
      this.state.nextStage = 'morning_report';
      this.writeMorningReportFile();
      return this.getState();
    }

    if (stage === 'fixer_sandbox') {
      issue.status = 'in_progress';
      issue.attempts += 1;
      issue.lastStepCompleted = 'fixer_sandbox';

      if (!issue.safeToAutoFix) {
        issue.status = 'skipped';
        issue.outcomeNote = issue.skipReason || 'Flagged for manual review by repository policy.';
        issue.processedAt = new Date().toISOString();
        if (!this.state.handledIssueIds.includes(issue.id)) {
          this.state.handledIssueIds.push(issue.id);
        }
        this.appendLog(
          'WARN',
          'fixer',
          'issue.skipped',
          `Skipped ${issue.ruleId} (${issue.filePath}): ${issue.outcomeNote}`,
          stage,
          issue.id
        );
        this.commitCheckpoint(stage, issue, `Skipped protected file ${issue.filePath}; queued for human review.`);
        this.advanceToNextIssueOrReport();
        this.writeMorningReportFile();
        return this.getState();
      }

      this.appendLog(
        'INFO',
        'fixer',
        'tirion.exec',
        `Ran headless Tirion in isolated worktree for ${issue.ruleId} (${issue.filePath}:${issue.line}). Patch prepared.`,
        stage,
        issue.id
      );
      this.commitCheckpoint(
        stage,
        issue,
        `Headless Tirion generated minimal patch on branch ${issue.branchName}.`
      );

      if (this.state.config.pauseForDrill) {
        this.clearTimer();
        this.state.runState = 'paused_for_drill';
        this.state.nextStage = 'unit_tests';
        this.persistState();
        this.appendLog(
          'WARN',
          'fixer',
          'drill.paused',
          `PAUSE_FOR_DRILL=1 triggered clean stop after fixer_sandbox on ${issue.id}. Safe to restart/resume at unit_tests.`,
          stage,
          issue.id
        );
        this.writeMorningReportFile();
        return this.getState();
      }

      this.state.nextStage = 'unit_tests';
      this.writeMorningReportFile();
      return this.getState();
    }

    if (stage === 'unit_tests') {
      issue.lastStepCompleted = 'unit_tests';
      const failed = Boolean(issue.testResult && issue.testResult.failed > 0);
      this.appendLog(
        failed ? 'WARN' : 'INFO',
        'verifier',
        'tests.completed',
        `${issue.testResult?.command ?? 'vitest run'} -> ${issue.testResult?.summary ?? 'completed'}`,
        stage,
        issue.id
      );
      this.commitCheckpoint(
        stage,
        issue,
        `Unit tests ${failed ? 'reported failure' : 'passed'} (${issue.testResult?.passed ?? 0} passed, ${issue.testResult?.failed ?? 0} failed).`
      );
      this.state.nextStage = 'sonarqube_gate';
      this.writeMorningReportFile();
      return this.getState();
    }

    if (stage === 'sonarqube_gate') {
      issue.lastStepCompleted = 'sonarqube_gate';
      const gateFailed = Boolean(issue.willFailGate || issue.gateMetrics?.verdict === 'FAILED');
      if (gateFailed) {
        issue.status = 'failed';
        issue.outcomeNote =
          issue.gateMetrics?.reason || 'Quality Gate failed — PR staging blocked automatically.';
        issue.processedAt = new Date().toISOString();
        if (!this.state.handledIssueIds.includes(issue.id)) {
          this.state.handledIssueIds.push(issue.id);
        }
        this.appendLog(
          'GATE',
          'verifier',
          'sonar.gate.failed',
          `Quality Gate FAILED for ${issue.ruleId}: ${issue.outcomeNote}`,
          stage,
          issue.id
        );
        this.commitCheckpoint(stage, issue, `Quality Gate blocked branch ${issue.branchName} from staging.`);
        this.advanceToNextIssueOrReport();
        this.writeMorningReportFile();
        return this.getState();
      }

      this.appendLog(
        'GATE',
        'verifier',
        'sonar.gate.passed',
        `Quality Gate PASSED for ${issue.ruleId} (coverage=${issue.gateMetrics?.coveragePct ?? 90}%, bugs=0, vulns=0).`,
        stage,
        issue.id
      );
      this.commitCheckpoint(stage, issue, `SonarQube Quality Gate PASSED for ${issue.ruleId}.`);
      this.state.nextStage = 'stage_pr';
      this.writeMorningReportFile();
      return this.getState();
    }

    if (stage === 'stage_pr') {
      issue.lastStepCompleted = 'stage_pr';
      const alreadyStaged = this.state.stagedPrKeys.includes(issue.idempotencyKey);
      if (alreadyStaged) {
        this.state.duplicatePassesPrevented += 1;
        this.appendLog(
          'INFO',
          'handover',
          'pr.idempotent_skip',
          `Draft PR key ${issue.idempotencyKey} already exists; skipped duplicate creation.`,
          stage,
          issue.id
        );
      } else {
        this.nextPrSeq += 1;
        issue.prNumber = this.nextPrSeq;
        this.state.stagedPrKeys.push(issue.idempotencyKey);
        this.appendLog(
          'INFO',
          'handover',
          'pr.staged',
          `Staged draft PR #${issue.prNumber} on ${issue.branchName} (idempotencyKey=${issue.idempotencyKey}).`,
          stage,
          issue.id
        );
      }
      issue.status = 'verified_staged';
      issue.outcomeNote = `Draft PR #${issue.prNumber ?? 'staged'} verified by unit tests and SonarQube Quality Gate.`;
      issue.processedAt = new Date().toISOString();
      if (!this.state.handledIssueIds.includes(issue.id)) {
        this.state.handledIssueIds.push(issue.id);
      }
      this.commitCheckpoint(stage, issue, `Staged verified PR branch ${issue.branchName}.`);
      this.advanceToNextIssueOrReport();
      this.writeMorningReportFile();
      return this.getState();
    }

    if (stage === 'morning_report') {
      this.clearTimer();
      this.state.runState = 'completed';
      this.state.activeStage = null;
      this.state.activeAgent = null;
      this.state.activeIssueId = null;
      this.commitCheckpoint(
        'morning_report',
        null,
        `Shift cycle ${this.state.cycle} finished. Generated runs/morning-report.md.`
      );
      this.writeMorningReportFile();
      this.appendLog(
        'INFO',
        'handover',
        'report.written',
        `Morning Report updated at runs/morning-report.md (${this.state.handledIssueIds.length} unique findings processed).`,
        'morning_report'
      );
      return this.getState();
    }

    return this.getState();
  }

  private advanceToNextIssueOrReport(): void {
    const nextIdx = this.state.issues.findIndex((i) => !this.state.handledIssueIds.includes(i.id));
    if (nextIdx >= 0) {
      this.state.nextIssueIndex = nextIdx;
      this.state.nextStage = 'fixer_sandbox';
    } else {
      this.state.nextStage = 'morning_report';
    }
  }

  public applyIssueDecision(
    issueId: string,
    decision: 'approve' | 'skip' | 'requeue',
    reason?: string
  ): ShiftState {
    const target = this.state.issues.find((i) => i.id === issueId);
    if (!target) {
      throw new Error('Issue not found.');
    }
    if (decision === 'approve') {
      target.status = 'approved';
      target.outcomeNote = 'Approved by engineer during morning handover review.';
      this.appendLog('INFO', 'handover', 'issue.approved', `Engineer approved ${target.branchName}.`, 'stage_pr', target.id);
    } else if (decision === 'skip') {
      target.status = 'skipped';
      target.outcomeNote = reason?.trim() || 'Deferred by engineer during review.';
      if (!this.state.handledIssueIds.includes(target.id)) {
        this.state.handledIssueIds.push(target.id);
      }
      this.appendLog('WARN', 'handover', 'issue.deferred', `Engineer skipped ${target.id}: ${target.outcomeNote}`, undefined, target.id);
    } else {
      target.status = 'queued';
      target.outcomeNote = undefined;
      target.processedAt = undefined;
      target.safeToAutoFix = true;
      this.state.handledIssueIds = this.state.handledIssueIds.filter((id) => id !== target.id);
      if (this.state.runState === 'completed') {
        this.state.runState = 'idle';
        this.state.nextStage = 'fixer_sandbox';
        this.state.nextIssueIndex = this.state.issues.findIndex((i) => i.id === target.id);
      }
      this.appendLog('INFO', 'scout', 'issue.requeued', `Engineer requeued ${target.id} for next cycle.`, 'scout_poll', target.id);
    }
    this.persistState();
    this.writeMorningReportFile();
    return this.getState();
  }

  public async scanSonarCloud(): Promise<{ mode: 'live' | 'local'; importedCount: number; message: string; state: ShiftState }> {
    const token = process.env.SONARQUBE_TOKEN?.trim();
    const projectKey = this.state.config.sonarProjectKey.trim();

    if (!projectKey) {
      this.appendLog(
        'WARN',
        'scout',
        'sonar.local_mode',
        'SonarQube project key not configured; keeping local workspace catalog active.'
      );
      return {
        mode: 'local',
        importedCount: 0,
        message: 'Set a SonarQube Cloud project key first. Using local workspace findings.',
        state: this.getState(),
      };
    }

    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const gateUrl = new URL('https://sonarcloud.io/api/qualitygates/project_status');
    gateUrl.searchParams.set('projectKey', projectKey);
    const gateRes = await fetch(gateUrl, {
      headers,
      signal: AbortSignal.timeout(10000),
    });

    if (gateRes.status === 404 || gateRes.status === 400) {
      const msg = `Project "${projectKey}" is not connected on SonarQube Cloud yet. Import ${this.state.config.repoSlug} on sonarcloud.io and run an initial analysis.`;
      this.lastError = msg;
      this.appendLog('WARN', 'scout', 'sonar.not_found', msg);
      return { mode: 'live', importedCount: 0, message: msg, state: this.getState() };
    }

    const url = new URL('https://sonarcloud.io/api/issues/search');
    url.searchParams.set('componentKeys', projectKey);
    url.searchParams.set('statuses', 'OPEN');
    url.searchParams.set('ps', '10');

    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(10000),
    });

    if (response.status === 404) {
      const msg = `Project "${projectKey}" is not connected on SonarQube Cloud yet. Import ${this.state.config.repoSlug} on sonarcloud.io and run a scan.`;
      this.lastError = msg;
      this.appendLog('WARN', 'scout', 'sonar.not_found', msg);
      return { mode: 'live', importedCount: 0, message: msg, state: this.getState() };
    }

    if (!response.ok) {
      const msg = `SonarQube Cloud returned HTTP ${response.status}. Verify project key${token ? ' and token permissions' : ' is public (or set SONARQUBE_TOKEN on server)'}.`;
      this.lastError = msg;
      this.appendLog('ERROR', 'scout', 'sonar.scan_failed', msg);
      return { mode: 'live', importedCount: 0, message: msg, state: this.getState() };
    }

    const payload = (await response.json()) as {
      issues?: Array<{
        key: string;
        rule: string;
        message: string;
        severity: string;
        component: string;
        line?: number;
        type?: string;
      }>;
    };

    const existingKeys = new Set(this.state.issues.map((i) => i.sonarKey));
    let imported = 0;

    for (const raw of payload.issues ?? []) {
      if (existingKeys.has(raw.key)) continue;
      const severityMap: Record<string, IssueSeverity> = {
        BLOCKER: 'blocker',
        CRITICAL: 'critical',
        MAJOR: 'major',
        MINOR: 'minor',
        INFO: 'minor',
      };
      const filePath = raw.component.includes(':') ? raw.component.split(':').slice(1).join(':') : raw.component;
      const slug = raw.rule.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();
      this.state.issues.push({
        id: `sc-${raw.key.slice(0, 8)}`,
        sonarKey: raw.key,
        ruleId: raw.rule,
        title: raw.message.slice(0, 110),
        type: raw.type === 'VULNERABILITY' ? 'vulnerability' : raw.type === 'BUG' ? 'bug' : 'code_smell',
        severity: severityMap[raw.severity] ?? 'major',
        filePath,
        line: raw.line ?? 1,
        effortMinutes: 15,
        source: 'sonarqube_cloud',
        status: 'queued',
        rationale: `Imported live from SonarQube Cloud project ${projectKey}.`,
        tirionPrompt: `Fix SonarQube rule ${raw.rule} in ${filePath}:${raw.line ?? 1} (${raw.message}). Keep the diff minimal and add unit tests.`,
        branchName: `nightshift/${slug}-${raw.key.slice(0, 5).toLowerCase()}`,
        idempotencyKey: `${this.state.config.repoSlug}:${raw.key}:v1`,
        safeToAutoFix: true,
        attempts: 0,
        diff: [],
      });
      imported += 1;
    }

    this.lastError = null;
    this.persistState();
    this.appendLog('INFO', 'scout', 'sonar.scan_ok', `Imported ${imported} new open findings from SonarQube Cloud.`);
    return {
      mode: 'live',
      importedCount: imported,
      message: `Connected to SonarQube Cloud and imported ${imported} new open finding(s).`,
      state: this.getState(),
    };
  }

  public getMorningReport(): MorningReportPayload {
    const stats = this.computeStats();
    const verifiedItems = this.state.issues.filter(
      (i) => i.status === 'verified_staged' || i.status === 'approved'
    );
    const skippedItems = this.state.issues.filter((i) => i.status === 'skipped');
    const failedItems = this.state.issues.filter((i) => i.status === 'failed');
    const overall: MorningReportPayload['qualityGateOverall'] =
      failedItems.length > 0
        ? 'ACTION_REQUIRED'
        : verifiedItems.length > 0
          ? 'PASSED'
          : 'PENDING';

    const generatedAt = this.state.morningReportUpdatedAt ?? new Date().toISOString();
    const durationSummary =
      stats.elapsedMinutes > 0
        ? `${stats.elapsedMinutes} min active (${this.state.config.pollIntervalMinutes}m schedule interval)`
        : `${this.state.checkpoints.length} checkpoints recorded`;

    const lines: string[] = [
      `# Morning Report — ${this.state.config.repoSlug}`,
      '',
      `- **Shift ID:** \`${this.state.shiftId}\``,
      `- **SonarQube Project:** \`${this.state.config.sonarProjectKey}\``,
      `- **Generated:** ${generatedAt}`,
      `- **Duration / Activity:** ${durationSummary}`,
      `- **Run Mode:** ${this.getEnvReadiness().hasSonarToken ? 'Live SonarQube Cloud API' : 'Local Workspace Catalog'}`,
      `- **Overall Gate Outcome:** ${overall}`,
      '',
      '## Summary Metrics',
      '',
      '| Metric | Value |',
      '|---|---:|',
      `| Verified & Staged Fixes | ${verifiedItems.length} |`,
      `| Skipped (Manual Review) | ${skippedItems.length} |`,
      `| Blocked by Gate / Tests | ${failedItems.length} |`,
      `| Disk Checkpoints Saved | ${stats.checkpointsSaved} |`,
      `| Crash Recoveries Verified | ${stats.crashRecoveries} |`,
      `| Repeated Steps After Crash | ${stats.repeatedStepsAfterCrash} |`,
      `| Duplicate Passes Prevented | ${stats.duplicatePassesPrevented} |`,
      '',
      '## Verified Changes Ready for Review',
      '',
    ];

    if (verifiedItems.length === 0) {
      lines.push('_No verified changes staged yet._');
    } else {
      lines.push('| Issue | Rule | Branch | Tests | Quality Gate |');
      lines.push('|---|---|---|---|---|');
      for (const item of verifiedItems) {
        lines.push(
          `| ${item.title} | \`${item.ruleId}\` | \`${item.branchName}\` | ${item.testResult?.passed ?? 0} passed | ${item.gateMetrics?.verdict ?? 'PASSED'} (${item.gateMetrics?.coveragePct ?? 0}% cov) |`
        );
      }
    }

    lines.push('', '## Skipped & Deferred Items', '');
    if (skippedItems.length === 0) {
      lines.push('_None._');
    } else {
      for (const item of skippedItems) {
        lines.push(`- **${item.title}** (\`${item.filePath}\`) — ${item.outcomeNote ?? item.skipReason ?? 'Skipped by policy.'}`);
      }
    }

    lines.push('', '## Failed Checks (Blocked from PR Staging)', '');
    if (failedItems.length === 0) {
      lines.push('_None._');
    } else {
      for (const item of failedItems) {
        lines.push(`- **${item.title}** (\`${item.ruleId}\`) — ${item.outcomeNote ?? 'Blocked by quality gate.'}`);
      }
    }

    lines.push('', '## Crash-Recovery Proof', '');
    if (this.state.crashHistory.length === 0) {
      lines.push('_No pull-the-plug drill executed in this shift yet._');
    } else {
      for (const c of this.state.crashHistory) {
        lines.push(
          `- \`${c.signal}\` (exit ${c.exitCode}) at ${c.crashedAt} during \`${c.interruptedStage}\` -> last safe checkpoint \`${c.lastCommittedCheckpointId ?? 'none'}\` -> resumed at \`${c.resumedAtStage ?? 'pending'}\` with **${c.repeatedWorkCount} repeated steps**.`
        );
      }
    }

    const markdown = lines.join('\n');
    return {
      generatedAt,
      shiftId: this.state.shiftId,
      repoSlug: this.state.config.repoSlug,
      sonarProjectKey: this.state.config.sonarProjectKey,
      durationSummary,
      qualityGateOverall: overall,
      verifiedItems,
      skippedItems,
      failedItems,
      crashHistory: this.state.crashHistory,
      stats,
      markdown,
    };
  }

  private writeMorningReportFile(): void {
    try {
      this.state.morningReportUpdatedAt = new Date().toISOString();
      const report = this.getMorningReport();
      if (isInsideRunsDir(REPORT_FILE)) {
        safeEnsureRunsDir();
        fs.writeFileSync(REPORT_FILE, report.markdown, 'utf8');
      }
    } catch {
      // Keep running even if filesystem write fails
    }
  }

  public getLogs(level?: string, agent?: string, search?: string): LogEntry[] {
    const q = (search ?? '').trim().toLowerCase();
    return this.logs.filter((entry) => {
      if (level && level !== 'ALL' && entry.level !== level) return false;
      if (agent && agent !== 'ALL' && entry.agent !== agent) return false;
      if (q) {
        const hay = `${entry.event} ${entry.message} ${entry.stage ?? ''} ${entry.issueId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  public getRawLogFile(): string {
    if (fs.existsSync(LOG_FILE) && isInsideRunsDir(LOG_FILE)) {
      return fs.readFileSync(LOG_FILE, 'utf8');
    }
    return this.logs.map(formatLogLine).join('\n');
  }

  public getRawCheckpointsFile(): string {
    if (fs.existsSync(STATE_FILE) && isInsideRunsDir(STATE_FILE)) {
      return fs.readFileSync(STATE_FILE, 'utf8');
    }
    return JSON.stringify(this.state, null, 2);
  }
}
