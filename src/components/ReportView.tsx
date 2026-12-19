import { useEffect, useState } from 'react';
import { Check, Copy, Download, Printer } from 'lucide-react';
import type { MorningReportPayload } from '../shared/types.js';
import { api } from '../api/client.js';
import { STAGE_LABEL, formatTime } from '../lib/labels.js';

interface ReportViewProps {
  refreshToken: number;
}

export function ReportView({ refreshToken }: ReportViewProps) {
  const [report, setReport] = useState<MorningReportPayload | null>(null);
  const [viewMode, setViewMode] = useState<'rendered' | 'markdown'>('rendered');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getReport()
      .then((data) => {
        if (!cancelled) {
          setReport(data);
          setError(null);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshToken]);

  async function handleCopy(): Promise<void> {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-500/35 bg-rose-500/5 p-6 text-sm text-rose-300">
        Unable to load morning report: {error}
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-sm text-slate-400">
        Loading morning handover report...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="no-print flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-slate-100">Morning handover report</h1>
          <p className="text-sm text-slate-400">
            Generated honestly from <span className="font-mono text-slate-300">runs/morning-report.md</span>. Deduplicates repeated passes and explicitly lists skipped or blocked items.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center p-1 bg-[#111827] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('rendered')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'rendered' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Summary
            </button>
            <button
              type="button"
              onClick={() => setViewMode('markdown')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'markdown' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Raw Markdown
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>

          <a
            href="/api/download/morning-report.md"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download .md
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </header>

      {viewMode === 'markdown' ? (
        <pre className="rounded-lg border border-slate-800 bg-[#0B0F17] p-6 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
          {report.markdown}
        </pre>
      ) : (
        <article className="rounded-lg border border-slate-800 bg-[#111827] p-6 md:p-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800 pb-6">
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-slate-400">
                {report.shiftId}
                <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
                Updated {formatTime(report.generatedAt)} UTC
              </p>
              <h2 className="text-2xl font-semibold text-slate-100">
                Overnight Shift — {report.repoSlug}
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                SonarQube project: {report.sonarProjectKey}
                <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
                {report.durationSummary}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs text-slate-400">Overall outcome</p>
              <p
                className={`text-sm font-semibold mt-0.5 ${
                  report.qualityGateOverall === 'PASSED'
                    ? 'text-emerald-400'
                    : report.qualityGateOverall === 'ACTION_REQUIRED'
                      ? 'text-amber-400'
                      : 'text-slate-300'
                }`}
              >
                {report.qualityGateOverall === 'PASSED'
                  ? 'All staged PRs passed gate'
                  : report.qualityGateOverall === 'ACTION_REQUIRED'
                    ? 'Action required (blocked items)'
                    : 'Waiting for first completed pass'}
              </p>
            </div>
          </div>

          {/* Summary Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 border-b border-slate-800 pb-6 font-mono tabular-nums">
            <div>
              <p className="text-xs font-sans text-slate-400">Verified Changes</p>
              <p className="text-xl font-semibold text-emerald-400 mt-1">
                {report.verifiedItems.length}
              </p>
            </div>
            <div>
              <p className="text-xs font-sans text-slate-400">Skipped for Review</p>
              <p className="text-xl font-semibold text-amber-300 mt-1">
                {report.skippedItems.length}
              </p>
            </div>
            <div>
              <p className="text-xs font-sans text-slate-400">Blocked by Gate</p>
              <p className="text-xl font-semibold text-rose-400 mt-1">
                {report.failedItems.length}
              </p>
            </div>
            <div>
              <p className="text-xs font-sans text-slate-400">Repeated After Crash</p>
              <p className="text-xl font-semibold text-slate-100 mt-1">
                {report.stats.repeatedStepsAfterCrash}
              </p>
            </div>
          </div>

          {/* Verified Changes */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-slate-100">
              Verified changes ready for merge review
            </h3>
            {report.verifiedItems.length === 0 ? (
              <p className="text-sm text-slate-400">
                No verified draft PRs staged yet. Run the shift on the Overview tab to populate this table.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-800 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B0F17] border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Finding</th>
                      <th className="px-4 py-2.5 font-medium">Rule</th>
                      <th className="px-4 py-2.5 font-medium">Branch</th>
                      <th className="px-4 py-2.5 font-medium text-right">Tests</th>
                      <th className="px-4 py-2.5 font-medium text-right">Coverage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {report.verifiedItems.map((item) => (
                      <tr key={item.id}>
                        <td className="px-4 py-2.5 text-slate-100 font-medium">{item.title}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-400">{item.ruleId}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-300">{item.branchName}</td>
                        <td className="px-4 py-2.5 font-mono text-right text-emerald-400 tabular-nums">
                          {item.testResult?.passed ?? 0} passed
                        </td>
                        <td className="px-4 py-2.5 font-mono text-right text-slate-200 tabular-nums">
                          {item.gateMetrics?.coveragePct.toFixed(1) ?? '—'}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Honest Skipped & Failed Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="space-y-2.5">
              <h3 className="text-base font-semibold text-slate-100">
                Skipped for human review
              </h3>
              {report.skippedItems.length === 0 ? (
                <p className="text-sm text-slate-400">No items skipped.</p>
              ) : (
                <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg">
                  {report.skippedItems.map((item) => (
                    <li key={item.id} className="p-4 space-y-1">
                      <p className="text-sm font-medium text-amber-200">{item.title}</p>
                      <p className="text-xs font-mono text-slate-500">{item.filePath}</p>
                      <p className="text-xs text-slate-400">{item.outcomeNote ?? item.skipReason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-2.5">
              <h3 className="text-base font-semibold text-slate-100">
                Blocked by tests or Quality Gate
              </h3>
              {report.failedItems.length === 0 ? (
                <p className="text-sm text-slate-400">No items blocked.</p>
              ) : (
                <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg">
                  {report.failedItems.map((item) => (
                    <li key={item.id} className="p-4 space-y-1">
                      <p className="text-sm font-medium text-rose-300">{item.title}</p>
                      <p className="text-xs font-mono text-slate-500">{item.ruleId}</p>
                      <p className="text-xs text-slate-400">{item.outcomeNote}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Crash recovery summary */}
          <section className="space-y-2.5 pt-2 border-t border-slate-800">
            <h3 className="text-base font-semibold text-slate-100">
              Crash-recovery verification
            </h3>
            {report.crashHistory.length === 0 ? (
              <p className="text-sm text-slate-400">
                No pull-the-plug drill has been run during this shift yet. Trigger Pull the Plug on the Overview tab to verify disk-checkpoint recovery.
              </p>
            ) : (
              <ul className="space-y-2 text-xs font-mono text-slate-300">
                {report.crashHistory.map((ev) => (
                  <li key={ev.id} className="py-2 border-b border-slate-800/60 last:border-b-0">
                    <span className="text-rose-300">{ev.signal}</span> at {formatTime(ev.crashedAt)} during{' '}
                    <span className="text-slate-100">{STAGE_LABEL[ev.interruptedStage]}</span> → last safe checkpoint{' '}
                    <span className="text-slate-100">{ev.lastCommittedCheckpointId ?? 'none'}</span> → resumed at{' '}
                    <span className="text-emerald-400">
                      {ev.resumedAtStage ? STAGE_LABEL[ev.resumedAtStage] : 'pending'}
                    </span>{' '}
                    ({ev.repeatedWorkCount} repeated steps).
                  </li>
                ))}
              </ul>
            )}
          </section>
        </article>
      )}
    </div>
  );
}
