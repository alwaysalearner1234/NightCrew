import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { ShiftState } from '../shared/types.js';
import {
  AGENT_LABEL,
  LOG_LEVEL_COLOR,
  STAGE_LABEL,
  formatTime,
} from '../lib/labels.js';

interface LogsViewProps {
  state: ShiftState;
}

const LEVELS = ['ALL', 'INFO', 'WARN', 'GATE', 'CRASH', 'ERROR'] as const;
const AGENTS = ['ALL', 'scout', 'fixer', 'verifier', 'handover'] as const;

export function LogsView({ state }: LogsViewProps) {
  const [level, setLevel] = useState<string>('ALL');
  const [agent, setAgent] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...state.recentLogs]
      .reverse()
      .filter((entry) => {
        if (level !== 'ALL' && entry.level !== level) return false;
        if (agent !== 'ALL' && entry.agent !== agent) return false;
        if (q) {
          const hay = `${entry.event} ${entry.message} ${entry.stage ?? ''} ${entry.issueId ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [state.recentLogs, level, agent, search]);

  const checkpoints = useMemo(() => [...state.checkpoints].reverse(), [state.checkpoints]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-slate-100">Shift log and checkpoints</h1>
          <p className="text-sm text-slate-400">
            Live disk-backed trail from <span className="font-mono text-slate-300">runs/night-shift.log</span> and atomic recovery state from <span className="font-mono text-slate-300">runs/checkpoints.json</span>.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <a
            href="/api/download/night-shift.log"
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download .log
          </a>
          <a
            href="/api/download/checkpoints.json"
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            checkpoints.json
          </a>
        </div>
      </header>

      {/* Crash-Recovery Proof Table */}
      {state.crashHistory.length > 0 && (
        <section className="rounded-lg border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Pull-the-plug crash recovery proof
            </h2>
            <span className="text-xs font-mono text-emerald-400 tabular-nums">
              {state.stats.repeatedStepsAfterCrash} repeated steps
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="px-5 py-2.5 font-medium">Signal</th>
                  <th className="px-5 py-2.5 font-medium">Interrupted Stage</th>
                  <th className="px-5 py-2.5 font-medium">Last Safe Checkpoint</th>
                  <th className="px-5 py-2.5 font-medium">Resumed At</th>
                  <th className="px-5 py-2.5 font-medium text-right">Repeated Work</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                {state.crashHistory.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-800/30">
                    <td className="px-5 py-2.5 text-rose-300">
                      {ev.signal} (exit {ev.exitCode})
                    </td>
                    <td className="px-5 py-2.5 text-slate-200">{STAGE_LABEL[ev.interruptedStage]}</td>
                    <td className="px-5 py-2.5 text-slate-300">
                      {ev.lastCommittedCheckpointId ?? 'none'}
                      {ev.lastCommittedStage ? ` · ${STAGE_LABEL[ev.lastCommittedStage]}` : ''}
                    </td>
                    <td className="px-5 py-2.5 text-emerald-400">
                      {ev.resumedAtStage ? STAGE_LABEL[ev.resumedAtStage] : 'Pending restart'}
                    </td>
                    <td className="px-5 py-2.5 text-right text-slate-100">
                      {ev.repeatedWorkCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Main Split: Log Stream & Checkpoint Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 rounded-lg border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 overflow-x-auto">
                {LEVELS.map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setLevel(lv)}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                      level === lv
                        ? 'bg-slate-800 text-slate-100 border border-slate-700'
                        : 'text-slate-400 border border-transparent hover:text-slate-200'
                    }`}
                  >
                    {lv}
                  </button>
                ))}
              </div>
              <select
                value={agent}
                onChange={(e) => setAgent(e.target.value)}
                aria-label="Filter by agent"
                className="px-2.5 py-1 text-xs rounded-md bg-[#0B0F17] border border-slate-700 text-slate-200 focus:outline-none focus:border-[#E59A38]"
              >
                {AGENTS.map((a) => (
                  <option key={a} value={a}>
                    {a === 'ALL' ? 'All agents' : AGENT_LABEL[a]}
                  </option>
                ))}
              </select>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search event, checkpoint ID, or issue"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-[#0B0F17] border border-slate-800 text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#E59A38]"
              />
            </div>
          </div>

          <div className="max-h-[540px] overflow-y-auto bg-[#0B0F17] divide-y divide-slate-800/60 font-mono text-[11px]">
            {filteredLogs.length === 0 ? (
              <p className="px-4 py-8 text-center text-slate-500">
                No log lines match the active filter.
              </p>
            ) : (
              filteredLogs.map((entry) => (
                <div key={entry.id} className="px-4 py-2.5 space-y-1 hover:bg-slate-900/70">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-500 tabular-nums">
                    <span>{formatTime(entry.timestamp)}</span>
                    <span className={`font-semibold ${LOG_LEVEL_COLOR[entry.level]}`}>
                      {entry.level}
                    </span>
                    <span className="text-slate-400">{entry.agent}</span>
                    <span className="text-slate-500">c{entry.cycle}</span>
                    <span className="text-[#E59A38]">{entry.event}</span>
                  </div>
                  <p className="text-slate-300 leading-relaxed break-words">{entry.message}</p>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="xl:col-span-5 rounded-lg border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Checkpoint ledger</h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {state.checkpoints.length} committed
            </span>
          </div>

          <div className="max-h-[580px] overflow-y-auto divide-y divide-slate-800/70">
            {checkpoints.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-400">
                No checkpoints written yet. Start the shift or run Next Step.
              </p>
            ) : (
              checkpoints.map((cp) => (
                <div key={cp.id} className="px-5 py-3 space-y-1 hover:bg-slate-800/30">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="text-slate-100 font-medium">
                      {cp.id}
                      <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                      <span className={cp.status === 'recovered' ? 'text-amber-400' : 'text-emerald-400'}>
                        {cp.status === 'recovered' ? 'recovered' : 'committed'}
                      </span>
                    </span>
                    <span className="text-slate-500">{formatTime(cp.timestamp).slice(11)}</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    {STAGE_LABEL[cp.stage]}
                    {cp.issueId ? (
                      <span className="text-slate-500 font-mono"> · {cp.issueId}</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed">{cp.note}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
