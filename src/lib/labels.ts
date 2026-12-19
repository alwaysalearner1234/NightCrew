import type {
  AgentRole,
  IssueSeverity,
  IssueStatus,
  LogLevel,
  ShiftRunState,
  StepStage,
} from '../shared/types.js';

export const STAGE_LABEL: Record<StepStage, string> = {
  scout_poll: 'Poll Repository',
  deduplicate: 'Deduplicate Queue',
  fixer_sandbox: 'Tirion Fix Sandbox',
  unit_tests: 'Run Unit Tests',
  sonarqube_gate: 'SonarQube Gate',
  stage_pr: 'Stage Draft PR',
  morning_report: 'Morning Report',
};

export const AGENT_LABEL: Record<AgentRole, string> = {
  scout: 'Scout Agent',
  fixer: 'Fixer Worker',
  verifier: 'Verifier Agent',
  handover: 'Handover Agent',
};

export const RUN_STATE_LABEL: Record<ShiftRunState, string> = {
  idle: 'Ready',
  running: 'Running',
  paused: 'Paused',
  paused_for_drill: 'Paused for Drill',
  crashed: 'Stopped (SIGKILL)',
  completed: 'Completed',
};

export const RUN_STATE_COLOR: Record<ShiftRunState, string> = {
  idle: 'text-slate-300',
  running: 'text-emerald-400',
  paused: 'text-amber-400',
  paused_for_drill: 'text-amber-400',
  crashed: 'text-rose-400',
  completed: 'text-emerald-400',
};

export const ISSUE_STATUS_LABEL: Record<IssueStatus, string> = {
  queued: 'Queued',
  in_progress: 'In Progress',
  verified_staged: 'Verified PR',
  approved: 'Approved',
  skipped: 'Skipped',
  failed: 'Gate Blocked',
};

export const ISSUE_STATUS_COLOR: Record<IssueStatus, string> = {
  queued: 'text-slate-400',
  in_progress: 'text-amber-400',
  verified_staged: 'text-emerald-400',
  approved: 'text-emerald-300',
  skipped: 'text-amber-300',
  failed: 'text-rose-400',
};

export const SEVERITY_LABEL: Record<IssueSeverity, string> = {
  blocker: 'Blocker',
  critical: 'Critical',
  major: 'Major',
  minor: 'Minor',
};

export const SEVERITY_COLOR: Record<IssueSeverity, string> = {
  blocker: 'text-rose-400',
  critical: 'text-amber-400',
  major: 'text-slate-200',
  minor: 'text-slate-400',
};

export const LOG_LEVEL_COLOR: Record<LogLevel, string> = {
  INFO: 'text-slate-300',
  WARN: 'text-amber-400',
  ERROR: 'text-rose-400',
  CRASH: 'text-rose-400',
  GATE: 'text-emerald-400',
};

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

export function formatShortClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(11, 19);
}
