export type AgentRole = 'scout' | 'fixer' | 'verifier' | 'handover';

export type StepStage =
  | 'scout_poll'
  | 'deduplicate'
  | 'fixer_sandbox'
  | 'unit_tests'
  | 'sonarqube_gate'
  | 'stage_pr'
  | 'morning_report';

export type IssueSeverity = 'blocker' | 'critical' | 'major' | 'minor';

export type IssueType = 'bug' | 'vulnerability' | 'code_smell' | 'security_hotspot' | 'docs_drift';

export type IssueStatus =
  | 'queued'
  | 'in_progress'
  | 'verified_staged'
  | 'approved'
  | 'skipped'
  | 'failed';

export type ShiftRunState =
  | 'idle'
  | 'running'
  | 'paused'
  | 'paused_for_drill'
  | 'crashed'
  | 'completed';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'CRASH' | 'GATE';

export interface DiffLine {
  kind: 'context' | 'remove' | 'add';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface QualityGateMetrics {
  bugs: number;
  vulnerabilities: number;
  codeSmellsDelta: number;
  coveragePct: number;
  duplicationPct: number;
  securityHotspotsReviewed: boolean;
  verdict: 'PASSED' | 'FAILED' | 'PENDING';
  reason?: string;
}

export interface TestSuiteResult {
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  command: string;
  summary: string;
  outputLines: string[];
}

export interface IssueCandidate {
  id: string;
  sonarKey: string;
  ruleId: string;
  title: string;
  type: IssueType;
  severity: IssueSeverity;
  filePath: string;
  line: number;
  effortMinutes: number;
  source: 'sonarqube_cloud' | 'local_workspace';
  status: IssueStatus;
  rationale: string;
  tirionPrompt: string;
  branchName: string;
  idempotencyKey: string;
  prNumber?: number;
  diff: DiffLine[];
  testResult?: TestSuiteResult;
  gateMetrics?: QualityGateMetrics;
  outcomeNote?: string;
  attempts: number;
  processedAt?: string;
  lastStepCompleted?: StepStage;
  safeToAutoFix: boolean;
  skipReason?: string;
  willFailGate?: boolean;
}

export interface CheckpointRecord {
  id: string;
  seq: number;
  timestamp: string;
  cycle: number;
  stage: StepStage;
  agent: AgentRole;
  issueId: string | null;
  issueTitle: string | null;
  idempotencyKey: string | null;
  status: 'committed' | 'recovered';
  note: string;
}

export interface CrashRecoveryEvent {
  id: string;
  crashedAt: string;
  signal: string;
  exitCode: number;
  interruptedStage: StepStage;
  lastCommittedCheckpointId: string | null;
  lastCommittedStage: StepStage | null;
  recoveredAt?: string;
  resumedAtStage?: StepStage;
  repeatedWorkCount: number;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  agent: AgentRole;
  cycle: number;
  event: string;
  stage?: StepStage;
  issueId?: string;
  message: string;
}

export interface ShiftConfig {
  repoSlug: string;
  sonarProjectKey: string;
  pollIntervalMinutes: number;
  pauseForDrill: boolean;
  mode: 'accelerated' | 'scheduled';
  maxAutoFixSeverity: IssueSeverity;
}

export interface EnvReadiness {
  hasSonarToken: boolean;
  hasGithubToken: boolean;
  envSonarProjectKey: string;
  envGithubRepo: string;
  envPauseForDrill: boolean;
  runsDirPath: string;
}

export interface ShiftStats {
  totalIssues: number;
  queued: number;
  inProgress: number;
  verifiedStaged: number;
  approved: number;
  skipped: number;
  failed: number;
  cyclesCompleted: number;
  duplicatePassesPrevented: number;
  checkpointsSaved: number;
  crashRecoveries: number;
  repeatedStepsAfterCrash: number;
  qualityGatePassRate: number;
  totalEffortMinutesSaved: number;
  shiftStartedAt: string | null;
  lastTickAt: string | null;
  elapsedMinutes: number;
}

export interface ShiftState {
  shiftId: string;
  runState: ShiftRunState;
  activeStage: StepStage | null;
  activeAgent: AgentRole | null;
  activeIssueId: string | null;
  nextStage: StepStage;
  nextIssueIndex: number;
  cycle: number;
  config: ShiftConfig;
  stats: ShiftStats;
  issues: IssueCandidate[];
  checkpoints: CheckpointRecord[];
  handledIssueIds: string[];
  stagedPrKeys: string[];
  crashHistory: CrashRecoveryEvent[];
  recentLogs: LogEntry[];
  env: EnvReadiness;
  lastError: string | null;
  morningReportUpdatedAt: string | null;
  demoModeNotice: boolean;
}

export interface MorningReportPayload {
  generatedAt: string;
  shiftId: string;
  repoSlug: string;
  sonarProjectKey: string;
  durationSummary: string;
  qualityGateOverall: 'PASSED' | 'ACTION_REQUIRED' | 'PENDING';
  verifiedItems: IssueCandidate[];
  skippedItems: IssueCandidate[];
  failedItems: IssueCandidate[];
  crashHistory: CrashRecoveryEvent[];
  stats: ShiftStats;
  markdown: string;
}
