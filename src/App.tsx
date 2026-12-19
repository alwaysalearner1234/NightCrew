import { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  GitPullRequest,
  LayoutDashboard,
  ScrollText,
  Settings2,
} from 'lucide-react';
import type { ShiftConfig, ShiftState } from './shared/types.js';
import { api } from './api/client.js';
import { RUN_STATE_COLOR, RUN_STATE_LABEL } from './lib/labels.js';
import { OverviewView } from './components/OverviewView.js';
import { IssuesView } from './components/IssuesView.js';
import { LogsView } from './components/LogsView.js';
import { ReportView } from './components/ReportView.js';
import { SetupView } from './components/SetupView.js';

type TabKey = 'overview' | 'issues' | 'logs' | 'report' | 'setup';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'issues', label: 'Issue Queue', icon: GitPullRequest },
  { key: 'logs', label: 'Shift Log', icon: ScrollText },
  { key: 'report', label: 'Morning Report', icon: FileText },
  { key: 'setup', label: 'Setup & Kit', icon: Settings2 },
];

export default function App() {
  const [tab, setTab] = useState<TabKey>('overview');
  const [state, setState] = useState<ShiftState | null>(null);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [reportRefreshToken, setReportRefreshToken] = useState(0);

  const loadStatus = useCallback(async () => {
    try {
      const next = await api.getStatus();
      setState(next);
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach NightShift server.');
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const intervalMs = state?.runState === 'running' ? 1000 : 4000;
    const timer = window.setInterval(() => {
      void loadStatus();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [loadStatus, state?.runState]);

  async function runAction(action: () => Promise<ShiftState>): Promise<void> {
    setBusy(true);
    setErrorBanner(null);
    try {
      const next = await action();
      setState(next);
      setReportRefreshToken((v) => v + 1);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveConfig(patch: Partial<ShiftConfig>): Promise<void> {
    await runAction(() => api.updateConfig(patch));
  }

  async function handleScanSonar(): Promise<string> {
    setBusy(true);
    setErrorBanner(null);
    try {
      const res = await api.scanSonar();
      setState(res.state);
      setReportRefreshToken((v) => v + 1);
      return res.message;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SonarQube scan failed.';
      setErrorBanner(msg);
      return msg;
    } finally {
      setBusy(false);
    }
  }

  function handleOpenIssue(issueId: string): void {
    setSelectedIssueId(issueId);
    setTab('issues');
  }

  const activeNav = NAV_ITEMS.find((n) => n.key === tab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="no-print lg:w-60 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0D121D] flex flex-col">
        <div className="px-5 h-16 flex items-center justify-between lg:justify-start border-b border-slate-800">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
          >
            NightShift Crew
          </button>
        </div>

        <nav className="flex lg:flex-col gap-1 p-3 overflow-x-auto" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-800/90 text-slate-100'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#E59A38]' : 'text-slate-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {state && (
          <div className="hidden lg:block mt-auto p-5 border-t border-slate-800 space-y-2 text-xs text-slate-400">
            <div className="flex items-center justify-between gap-2">
              <span>Shift state</span>
              <span className={`font-medium ${RUN_STATE_COLOR[state.runState]}`}>
                {RUN_STATE_LABEL[state.runState]}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
              <span>Cycle</span>
              <span className="text-slate-200">{state.cycle}</span>
            </div>
            <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
              <span>Checkpoints</span>
              <span className="text-slate-200">{state.stats.checkpointsSaved}</span>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print h-16 px-6 lg:px-8 border-b border-slate-800 bg-[#0B0F17] flex items-center justify-between gap-8">
          <div className="text-sm text-slate-400 truncate">
            <span>Workspace</span>
            <span className="mx-2 text-slate-600" aria-hidden="true">/</span>
            <span className="text-slate-100 font-medium">{activeNav.label}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTab('report')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Morning Report
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-[1380px] w-full mx-auto">
          {errorBanner && (
            <div className="mb-6 rounded-lg border border-rose-500/35 bg-rose-500/5 px-4 py-3 text-sm text-rose-300">
              {errorBanner}
            </div>
          )}

          {!state ? (
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-8 text-sm text-slate-400">
              Loading NightShift Crew state from disk...
            </div>
          ) : tab === 'overview' ? (
            <OverviewView
              state={state}
              busy={busy}
              onStart={(mode) => void runAction(() => api.startShift(mode, state.config.pauseForDrill))}
              onStep={() => void runAction(() => api.stepOnce())}
              onPause={() => void runAction(() => api.pauseShift())}
              onCrash={() => void runAction(() => api.triggerCrash())}
              onResume={() => void runAction(() => api.resumeShift())}
              onReset={() => void runAction(() => api.resetShift())}
              onToggleDrill={(val) => void handleSaveConfig({ pauseForDrill: val })}
              onOpenIssue={handleOpenIssue}
              onNavigate={(target) => setTab(target)}
            />
          ) : tab === 'issues' ? (
            <IssuesView
              state={state}
              selectedIssueId={selectedIssueId}
              busy={busy}
              onSelectIssue={setSelectedIssueId}
              onDecide={(id, decision, reason) =>
                void runAction(() => api.decideIssue(id, decision, reason))
              }
            />
          ) : tab === 'logs' ? (
            <LogsView state={state} />
          ) : tab === 'report' ? (
            <ReportView refreshToken={reportRefreshToken} />
          ) : (
            <SetupView
              state={state}
              busy={busy}
              onSaveConfig={handleSaveConfig}
              onScanSonar={handleScanSonar}
            />
          )}
        </main>
      </div>
    </div>
  );
}
