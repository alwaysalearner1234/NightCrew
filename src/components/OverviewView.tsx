import {
  ArrowRight,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  StepForward,
  ZapOff,
} from 'lucide-react';
import type { ShiftState, StepStage } from '../shared/types.js';
import {
  AGENT_LABEL,
  ISSUE_STATUS_COLOR,
  ISSUE_STATUS_LABEL,
  LOG_LEVEL_COLOR,
  RUN_STATE_COLOR,
  RUN_STATE_LABEL,
  STAGE_LABEL,
  formatShortClock,
} from '../lib/labels.js';

interface OverviewViewProps {
  state: ShiftState;
  busy: boolean;
  onStart: (mode: 'accelerated' | 'scheduled') => void;
  onStep: () => void;
  onPause: () => void;
  onCrash: () => void;
  onResume: () => void;
  onReset: () => void;
  onToggleDrill: (nextValue: boolean) => void;
  onOpenIssue: (issueId: string) => void;
  onNavigate: (tab: 'issues' | 'logs' | 'report' | 'setup') => void;
}

const PIPELINE_STEPS: Array<{
  id: 'scout' | 'fixer' | 'verifier' | 'handover';
  title: string;
  runtime: string;
  description: string;
  stages: StepStage[];
}> = [
  {
    id: 'scout',
    title: '01. Scout Agent',
    runtime: 'Omega scheduled loop',
    description: 'Polls open SonarQube Cloud findings and skips already-handled issue keys.',
    stages: ['scout_poll', 'deduplicate'],
  },
  {
    id: 'fixer',
    title: '02. Fixer Worker',
    runtime: 'Headless Tirion sandbox',
    description: 'Generates minimal patches and unit tests inside an isolated git worktree.',
    stages: ['fixer_sandbox'],
  },
  {
    id: 'verifier',
    title: '03. Verifier Gate',
    runtime: 'Tests + SonarQube Cloud',
    description: 'Blocks staging whenever tests fail or the Quality Gate drops below threshold.',
    stages: ['unit_tests', 'sonarqube_gate'],
  },
  {
    id: 'handover',
    title: '04. Handover Agent',
    runtime: 'Idempotent PR + Report',
    description: 'Stages verified branches once and writes runs/morning-report.md.',
    stages: ['stage_pr', 'morning_report'],
  },
];

export function OverviewView({
  state,
  busy,
  onStart,
  onStep,
  onPause,
  onCrash,
  onResume,
  onReset,
  onToggleDrill,
  onOpenIssue,
  onNavigate,
}: OverviewViewProps) {
  const lastCheckpoint =
    state.checkpoints.length > 0 ? state.checkpoints[state.checkpoints.length - 1] : null;
  const activeIssue = state.activeIssueId
    ? state.issues.find((i) => i.id === state.activeIssueId) ?? null
    : state.issues[state.nextIssueIndex] ?? null;
  const canResume = state.runState === 'crashed' || state.runState === 'paused_for_drill' || state.runState === 'paused';
  const recentLogs = [...state.recentLogs].reverse().slice(0, 8);

  return (
    <div className="space-y-8">
      {/* Workspace Hero & Controls */}
      <section className="flex flex-col gap-6 border-b border-slate-800/80 pb-7">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-slate-400">
              {state.config.repoSlug}
              <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
              {state.demoModeNotice ? 'Local workspace catalog' : 'Live SonarQube Cloud'}
              <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
              <span className={RUN_STATE_COLOR[state.runState]}>
                {RUN_STATE_LABEL[state.runState]}
              </span>
            </p>
            <h1 className="text-3xl lg:text-4xl font-semibold tracking-tight text-slate-100 [text-wrap:balance]">
              Closed-loop overnight tech debt crew
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Omega schedules every pass and persists checkpoints to disk. Headless Tirion writes targeted patches in isolation. Nothing stages as a draft PR until unit tests and the SonarQube Quality Gate pass.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canResume ? (
              <button
                type="button"
                disabled={busy}
                onClick={onResume}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#E59A38] text-slate-950 hover:bg-[#efaa4c] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4" />
                Resume from Checkpoint
              </button>
            ) : state.runState === 'running' ? (
              <button
                type="button"
                disabled={busy}
                onClick={onPause}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Pause className="w-4 h-4" />
                Pause Shift
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => onStart('accelerated')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#E59A38] text-slate-950 hover:bg-[#efaa4c] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4" />
                Start Shift
              </button>
            )}

            <button
              type="button"
              disabled={busy || state.runState === 'running'}
              onClick={onStep}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800/80 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <StepForward className="w-4 h-4" />
              Next Step
            </button>

            <button
              type="button"
              disabled={busy || state.runState === 'crashed'}
              onClick={onCrash}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <ZapOff className="w-4 h-4" />
              Pull the Plug
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              title="Reset shift ledger and start fresh"
            >
              <RotateCcw className="w-4 h-4" />
              Reset
            </button>
          </div>
        </div>

        {/* Drill mode toggle row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-1 text-xs text-slate-400">
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={state.config.pauseForDrill}
              onChange={(e) => onToggleDrill(e.target.checked)}
              className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-[#E59A38]"
            />
            <span className="text-slate-300 font-medium">
              Enable PAUSE_FOR_DRILL=1
            </span>
            <span className="text-slate-500">
              Cleanly halts after the next Tirion fix step so you can prove zero-repeat resume.
            </span>
          </label>
          <span className="font-mono tabular-nums text-slate-400">
            Next stage: <span className="text-slate-200">{STAGE_LABEL[state.nextStage]}</span>
            <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
            Last checkpoint: <span className="text-slate-200">{lastCheckpoint?.id ?? 'none'}</span>
          </span>
        </div>
      </section>

      {/* Single-Row Tabular KPI Strip (no nested cards) */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border-b border-slate-800/80 pb-7 gap-y-6 gap-x-8">
        <div>
          <p className="text-xs text-slate-400">Verified & Staged PRs</p>
          <p className="mt-1.5 text-2xl font-semibold text-emerald-400 font-mono tabular-nums">
            {state.stats.verifiedStaged + state.stats.approved}
            <span className="text-sm font-normal text-slate-500"> / {state.stats.totalIssues}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {state.stats.totalEffortMinutesSaved}m debt cleared
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-400">Skipped / Gate Blocked</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
            {state.stats.skipped + state.stats.failed}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {state.stats.skipped} skipped · {state.stats.failed} blocked
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-400">Disk Checkpoints</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
            {state.stats.checkpointsSaved}
          </p>
          <p className="mt-1 text-xs text-slate-500">runs/checkpoints.json</p>
        </div>

        <div>
          <p className="text-xs text-slate-400">Crash Recoveries</p>
          <p className="mt-1.5 text-2xl font-semibold text-amber-400 font-mono tabular-nums">
            {state.stats.crashRecoveries}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {state.stats.repeatedStepsAfterCrash} repeated steps
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-400">Quality Gate Pass Rate</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-100 font-mono tabular-nums">
            {state.stats.qualityGatePassRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {state.stats.duplicatePassesPrevented} dupes skipped
          </p>
        </div>
      </section>

      {/* Crash / Drill recovery banner when halted */}
      {state.runState === 'crashed' && (
        <section className="rounded-lg border border-rose-500/35 bg-rose-500/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-rose-300">
              Process interrupted (SIGKILL exit 137)
            </h2>
            <p className="text-sm text-slate-300">
              Last committed disk checkpoint is{' '}
              <span className="font-mono text-slate-100">{lastCheckpoint?.id ?? 'none'}</span>
              {lastCheckpoint ? ` (${STAGE_LABEL[lastCheckpoint.stage]})` : ''}. Restarting now resumes directly at{' '}
              <span className="font-mono text-slate-100">{STAGE_LABEL[state.nextStage]}</span> with zero repeated steps.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onResume}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#E59A38] text-slate-950 hover:bg-[#efaa4c] whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            Resume Cleanly
          </button>
        </section>
      )}

      {state.runState === 'paused_for_drill' && (
        <section className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-amber-300">
              Paused for crash-recovery drill (PAUSE_FOR_DRILL=1)
            </h2>
            <p className="text-sm text-slate-300">
              Tirion patch step is saved in <span className="font-mono text-slate-100">{lastCheckpoint?.id}</span>. You can trigger a simulated Pull-the-Plug kill or resume right at <span className="font-mono text-slate-100">{STAGE_LABEL[state.nextStage]}</span>.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onResume}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#E59A38] text-slate-950 hover:bg-[#efaa4c] whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            Resume Next Step
          </button>
        </section>
      )}

      {/* Closed-loop 4-stage pipeline */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-100">
            Four-stage agent handoff pipeline
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('logs')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Inspect checkpoint ledger
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
          {PIPELINE_STEPS.map((step) => {
            const isActive =
              state.activeStage !== null && step.stages.includes(state.activeStage);
            const isNext =
              state.runState !== 'completed' && step.stages.includes(state.nextStage);
            const stageCheckpoints = state.checkpoints.filter((c) =>
              step.stages.includes(c.stage)
            ).length;

            return (
              <div
                key={step.id}
                className={`rounded-lg border p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isActive
                    ? 'border-[#E59A38] bg-[#161F30]'
                    : isNext
                      ? 'border-slate-700 bg-[#111827]'
                      : 'border-slate-800/90 bg-[#111827]/70'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">{step.title}</h3>
                    <span
                      className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'text-[#E59A38]'
                          : isNext
                            ? 'text-slate-300'
                            : 'text-slate-500'
                      }`}
                    >
                      {isActive ? 'Active' : isNext ? 'Next up' : 'Idle'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{step.runtime}</p>
                  <p className="text-xs text-slate-400 leading-relaxed pt-1">
                    {step.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
                  <span>{stageCheckpoints} checkpoints</span>
                  <span>
                    {step.id === 'verifier' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Gate enforced
                      </span>
                    ) : (
                      STAGE_LABEL[step.stages[0]]
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Split Lower Row: Active Work Item + Recent Shift Log */}
      <section className="grid grid-cols-1 xl:grid-cols-5 gap-6 items-start">
        <div className="xl:col-span-2 rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-100">Current queue focus</h2>
            <button
              type="button"
              onClick={() => onNavigate('issues')}
              className="text-xs font-medium text-slate-400 hover:text-slate-100 whitespace-nowrap shrink-0"
            >
              View all ({state.issues.length})
            </button>
          </div>

          {activeIssue ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <p className="text-xs text-slate-400 font-mono">
                  {activeIssue.ruleId}
                  <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                  <span className={ISSUE_STATUS_COLOR[activeIssue.status]}>
                    {ISSUE_STATUS_LABEL[activeIssue.status]}
                  </span>
                </p>
                <p className="text-sm font-medium text-slate-100 leading-snug">
                  {activeIssue.title}
                </p>
                <p className="text-xs text-slate-400 font-mono break-all">
                  {activeIssue.filePath}:{activeIssue.line}
                </p>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {activeIssue.rationale}
              </p>
              <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-500 font-mono truncate">
                  {activeIssue.branchName}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenIssue(activeIssue.id)}
                  className="text-[#E59A38] hover:text-[#efaa4c] font-medium whitespace-nowrap shrink-0"
                >
                  Inspect diff
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-400">
              All queued items for this cycle are handled. Open the Morning Report to review outcomes.
            </p>
          )}
        </div>

        <div className="xl:col-span-3 rounded-lg border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-100">Recent activity log</h2>
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-xs font-medium text-slate-400 hover:text-slate-100 whitespace-nowrap shrink-0"
            >
              Open full log
            </button>
          </div>
          <div className="divide-y divide-slate-800/70">
            {recentLogs.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-400">
                No log entries recorded yet. Start the shift or advance a step.
              </p>
            ) : (
              recentLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="px-5 py-2.5 flex items-baseline gap-3 text-xs hover:bg-slate-800/30 transition-colors"
                >
                  <span className="font-mono tabular-nums text-slate-500 shrink-0">
                    {formatShortClock(entry.timestamp)}
                  </span>
                  <span className={`font-mono font-medium w-12 shrink-0 ${LOG_LEVEL_COLOR[entry.level]}`}>
                    {entry.level}
                  </span>
                  <span className="text-slate-400 w-24 shrink-0 truncate">
                    {AGENT_LABEL[entry.agent]}
                  </span>
                  <span className="text-slate-300 font-mono truncate">{entry.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
