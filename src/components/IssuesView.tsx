import { useMemo, useState } from 'react';
import { Check, RotateCcw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { IssueStatus, ShiftState } from '../shared/types.js';
import {
  ISSUE_STATUS_COLOR,
  ISSUE_STATUS_LABEL,
  SEVERITY_COLOR,
  SEVERITY_LABEL,
} from '../lib/labels.js';

interface IssuesViewProps {
  state: ShiftState;
  selectedIssueId: string | null;
  busy: boolean;
  onSelectIssue: (id: string) => void;
  onDecide: (id: string, decision: 'approve' | 'skip' | 'requeue', reason?: string) => void;
}

type FilterKey = 'all' | IssueStatus;

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'queued', label: 'Queued' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'verified_staged', label: 'Verified PR' },
  { key: 'approved', label: 'Approved' },
  { key: 'skipped', label: 'Skipped' },
  { key: 'failed', label: 'Blocked' },
];

export function IssuesView({
  state,
  selectedIssueId,
  busy,
  onSelectIssue,
  onDecide,
}: IssuesViewProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.issues.filter((item) => {
      if (filter !== 'all' && item.status !== filter) return false;
      if (q) {
        const hay = `${item.title} ${item.ruleId} ${item.filePath} ${item.branchName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.issues, filter, search]);

  const activeIssue = useMemo(() => {
    if (selectedIssueId) {
      const found = filteredIssues.find((i) => i.id === selectedIssueId);
      if (found) return found;
      const globalFound = state.issues.find((i) => i.id === selectedIssueId);
      if (globalFound) return globalFound;
    }
    return filteredIssues[0] ?? state.issues[0] ?? null;
  }, [filteredIssues, selectedIssueId, state.issues]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-slate-100">Issue queue and diffs</h1>
          <p className="text-sm text-slate-400">
            Review every SonarQube finding, headless Tirion patch diff, unit test log, and Quality Gate verdict.
          </p>
        </div>

        <div className="relative w-full md:w-72 shrink-0">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter rule, file, or branch"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-[#111827] border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#E59A38]"
          />
        </div>
      </header>

      {/* Segmented filter tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((item) => {
          const count =
            item.key === 'all'
              ? state.issues.length
              : state.issues.filter((i) => i.status === item.key).length;
          const active = filter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                active
                  ? 'bg-slate-800 text-slate-100 border border-slate-700'
                  : 'text-slate-400 border border-transparent hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              {item.label} <span className="text-slate-500 ml-1">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Split queue + inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5 rounded-lg border border-slate-800 bg-[#111827] overflow-hidden">
          {filteredIssues.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-300">No findings match this filter.</p>
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setSearch('');
                }}
                className="text-xs font-medium text-[#E59A38] hover:text-[#efaa4c]"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {filteredIssues.map((item) => {
                const isSelected = activeIssue?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectIssue(item.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors space-y-1.5 ${
                      isSelected ? 'bg-[#161F30]' : 'hover:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-400 truncate">
                        {item.ruleId}
                        <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                        <span className={SEVERITY_COLOR[item.severity]}>
                          {SEVERITY_LABEL[item.severity]}
                        </span>
                      </span>
                      <span className={`font-medium shrink-0 ${ISSUE_STATUS_COLOR[item.status]}`}>
                        {ISSUE_STATUS_LABEL[item.status]}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-100 leading-snug">
                      {item.title}
                    </p>
                    <p className="text-xs font-mono text-slate-500 truncate">
                      {item.filePath}:{item.line}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="xl:col-span-7 space-y-5">
          {!activeIssue ? (
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-sm text-slate-400">
              Select a finding to inspect its code diff, Tirion prompt, and verification status.
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-slate-800 bg-[#111827] p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="space-y-1.5">
                    <p className="text-xs text-slate-400 font-mono">
                      {activeIssue.id}
                      <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                      {activeIssue.ruleId}
                      <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                      <span className={ISSUE_STATUS_COLOR[activeIssue.status]}>
                        {ISSUE_STATUS_LABEL[activeIssue.status]}
                      </span>
                    </p>
                    <h2 className="text-lg font-semibold text-slate-100 leading-snug">
                      {activeIssue.title}
                    </h2>
                    <p className="text-xs font-mono text-slate-400">
                      {activeIssue.filePath}:{activeIssue.line}
                      <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
                      {activeIssue.branchName}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {(activeIssue.status === 'verified_staged' || activeIssue.status === 'queued') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDecide(activeIssue.id, 'approve')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve PR
                      </button>
                    )}
                    {activeIssue.status !== 'skipped' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDecide(activeIssue.id, 'skip', 'Deferred from issue inspector.')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                        Skip
                      </button>
                    )}
                    {(activeIssue.status === 'skipped' || activeIssue.status === 'failed' || activeIssue.status === 'approved') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDecide(activeIssue.id, 'requeue')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Requeue
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3 text-sm">
                  <div>
                    <p className="text-xs font-medium text-slate-400 mb-1">Finding rationale</p>
                    <p className="text-slate-300 leading-relaxed">{activeIssue.rationale}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-400 mb-1">Headless Tirion prompt</p>
                    <p className="font-mono text-xs text-slate-200 bg-[#0B0F17] border border-slate-800 rounded-md p-3 leading-relaxed">
                      tirion --prompt &quot;{activeIssue.tirionPrompt}&quot;
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400 font-mono">
                    <span>Idempotency key: <span className="text-slate-200">{activeIssue.idempotencyKey}</span></span>
                    {activeIssue.prNumber ? (
                      <span>Draft PR: <span className="text-emerald-400">#{activeIssue.prNumber}</span></span>
                    ) : null}
                    <span>Effort est.: <span className="text-slate-200 tabular-nums">{activeIssue.effortMinutes}m</span></span>
                  </div>
                  {activeIssue.outcomeNote && (
                    <p className="text-xs text-slate-300 border-t border-slate-800 pt-3">
                      Outcome: {activeIssue.outcomeNote}
                    </p>
                  )}
                </div>
              </div>

              {/* Unified Patch Diff */}
              <div className="rounded-lg border border-slate-800 bg-[#111827] overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">Minimal patch diff</h3>
                  <span className="text-xs font-mono text-slate-500 truncate">
                    {activeIssue.filePath}
                  </span>
                </div>
                {activeIssue.diff.length === 0 ? (
                  <p className="px-5 py-6 text-xs text-slate-400">
                    No patch diff generated yet for this imported SonarQube finding.
                  </p>
                ) : (
                  <div className="overflow-x-auto bg-[#0B0F17] text-xs font-mono">
                    {activeIssue.diff.map((line, idx) => {
                      const bg =
                        line.kind === 'add'
                          ? 'bg-emerald-500/10 text-emerald-200'
                          : line.kind === 'remove'
                            ? 'bg-rose-500/10 text-rose-200'
                            : 'text-slate-400';
                      const sign = line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' ';
                      return (
                        <div key={idx} className={`flex whitespace-pre px-3 py-0.5 ${bg}`}>
                          <span className="w-10 text-right pr-3 text-slate-600 select-none tabular-nums shrink-0">
                            {line.oldLine ?? ''}
                          </span>
                          <span className="w-10 text-right pr-3 text-slate-600 select-none tabular-nums shrink-0">
                            {line.newLine ?? ''}
                          </span>
                          <span className="w-4 select-none shrink-0">{sign}</span>
                          <span>{line.text}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Verification Results: Unit Tests & SonarQube Quality Gate */}
              {(activeIssue.testResult || activeIssue.gateMetrics) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {activeIssue.testResult && (
                    <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">Unit test suite</h3>
                        <span
                          className={`text-xs font-mono font-medium ${
                            activeIssue.testResult.failed > 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {activeIssue.testResult.passed} passed · {activeIssue.testResult.failed} failed
                        </span>
                      </div>
                      <pre className="text-[11px] font-mono text-slate-300 bg-[#0B0F17] border border-slate-800 rounded-md p-3 overflow-x-auto leading-relaxed">
                        {activeIssue.testResult.outputLines.join('\n')}
                      </pre>
                    </div>
                  )}

                  {activeIssue.gateMetrics && (
                    <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">SonarQube Quality Gate</h3>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium ${
                            activeIssue.gateMetrics.verdict === 'PASSED'
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {activeIssue.gateMetrics.verdict === 'PASSED' ? (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          ) : (
                            <ShieldAlert className="w-3.5 h-3.5" />
                          )}
                          {activeIssue.gateMetrics.verdict}
                        </span>
                      </div>
                      <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs font-mono tabular-nums pt-1">
                        <div>
                          <dt className="text-slate-500">New Bugs</dt>
                          <dd className="text-slate-100 mt-0.5">{activeIssue.gateMetrics.bugs}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Vulnerabilities</dt>
                          <dd className="text-slate-100 mt-0.5">{activeIssue.gateMetrics.vulnerabilities}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Coverage</dt>
                          <dd
                            className={`mt-0.5 ${
                              activeIssue.gateMetrics.coveragePct >= 80
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {activeIssue.gateMetrics.coveragePct.toFixed(1)}%
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Duplications</dt>
                          <dd className="text-slate-100 mt-0.5">
                            {activeIssue.gateMetrics.duplicationPct.toFixed(1)}%
                          </dd>
                        </div>
                      </dl>
                      {activeIssue.gateMetrics.reason && (
                        <p className="text-xs text-rose-300 pt-2 border-t border-slate-800">
                          {activeIssue.gateMetrics.reason}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
