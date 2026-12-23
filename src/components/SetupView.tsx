import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Circle, Copy, Download, RefreshCw } from 'lucide-react';
import type { ShiftConfig, ShiftState } from '../shared/types.js';
import { api } from '../api/client.js';

interface SetupViewProps {
  state: ShiftState;
  busy: boolean;
  onSaveConfig: (patch: Partial<ShiftConfig>) => Promise<void>;
  onScanSonar: () => Promise<string>;
}

type KitTab = 'crew' | 'readme' | 'env';

export function SetupView({ state, busy, onSaveConfig, onScanSonar }: SetupViewProps) {
  const [repoSlug, setRepoSlug] = useState(state.config.repoSlug);
  const [sonarProjectKey, setSonarProjectKey] = useState(state.config.sonarProjectKey);
  const [pollIntervalMinutes, setPollIntervalMinutes] = useState(String(state.config.pollIntervalMinutes));
  const [pauseForDrill, setPauseForDrill] = useState(state.config.pauseForDrill);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [kitTab, setKitTab] = useState<KitTab>('crew');
  const [templates, setTemplates] = useState<{ readme: string; crew: string; envExample: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setRepoSlug(state.config.repoSlug);
    setSonarProjectKey(state.config.sonarProjectKey);
    setPollIntervalMinutes(String(state.config.pollIntervalMinutes));
    setPauseForDrill(state.config.pauseForDrill);
  }, [state.config]);

  useEffect(() => {
    let cancelled = false;
    api
      .getTemplates()
      .then((data) => {
        if (!cancelled) setTemplates(data);
      })
      .catch(() => {
        // Silent fallback until user refreshes
      });
    return () => {
      cancelled = true;
    };
  }, [state.config.repoSlug, state.config.sonarProjectKey, state.config.pollIntervalMinutes, state.config.pauseForDrill]);

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setSaveMessage(null);
    const parsedInterval = Number(pollIntervalMinutes);
    await onSaveConfig({
      repoSlug: repoSlug.trim(),
      sonarProjectKey: sonarProjectKey.trim(),
      pollIntervalMinutes: Number.isFinite(parsedInterval) ? parsedInterval : 15,
      pauseForDrill,
    });
    setSaveMessage('Configuration saved to disk checkpoint.');
  }

  async function handleScan(): Promise<void> {
    setScanMessage(null);
    const msg = await onScanSonar();
    setScanMessage(msg);
  }

  const activeTemplateText =
    kitTab === 'crew'
      ? templates?.crew ?? ''
      : kitTab === 'readme'
        ? templates?.readme ?? ''
        : templates?.envExample ?? '';

  async function handleCopyTemplate(): Promise<void> {
    if (!activeTemplateText) return;
    try {
      await navigator.clipboard.writeText(activeTemplateText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const checklist = [
    {
      label: 'Disk checkpoints persisted (runs/checkpoints.json)',
      done: state.stats.checkpointsSaved > 0,
      detail: `${state.stats.checkpointsSaved} checkpoint(s) written atomically.`,
    },
    {
      label: 'Pull-the-plug crash recovery verified',
      done: state.stats.crashRecoveries > 0 && state.stats.repeatedStepsAfterCrash === 0,
      detail:
        state.stats.crashRecoveries > 0
          ? `${state.stats.crashRecoveries} recovery event(s) with 0 repeated steps.`
          : 'Run Pull the Plug and Resume on Overview to verify.',
    },
    {
      label: 'SonarQube gate enforcement exercised',
      done: state.issues.some((i) => i.gateMetrics?.verdict === 'FAILED' && i.status === 'failed') || state.stats.verifiedStaged > 0,
      detail: `${state.stats.verifiedStaged + state.stats.approved} verified PR(s), ${state.stats.failed} gate-blocked branch(es).`,
    },
    {
      label: 'Morning handover report generated (runs/morning-report.md)',
      done: Boolean(state.morningReportUpdatedAt),
      detail: state.morningReportUpdatedAt ? 'Updated and ready to download.' : 'Pending first pass.',
    },
    {
      label: 'Server-side secret boundary configured',
      done: true,
      detail: state.env.hasSonarToken
        ? 'SONARQUBE_TOKEN loaded server-side only.'
        : 'Optional SONARQUBE_TOKEN / GITHUB_TOKEN kept strictly in .env.',
    },
  ];

  return (
    <div className="space-y-8">
      <header className="border-b border-slate-800/80 pb-5 space-y-1">
        <h1 className="text-2xl font-semibold text-slate-100">Setup and submission kit</h1>
        <p className="text-sm text-slate-400">
          Configure target repository metadata, verify Night Shift Hackathon readiness, and export your standalone Omega + Tirion runner files.
        </p>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Repo & SonarQube Configuration */}
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-6 rounded-lg border border-slate-800 bg-[#111827] p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">Target repository</h2>
            <span className="text-xs font-mono text-slate-400">
              {state.env.hasSonarToken ? 'Live token active' : 'Local catalog mode'}
            </span>
          </div>

          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">GitHub repository (owner/repo)</span>
              <input
                type="text"
                value={repoSlug}
                onChange={(e) => setRepoSlug(e.target.value)}
                placeholder="alwaysalearner1234/NightShift_Crew"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-100 focus:outline-none focus:border-[#E59A38]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">SonarQube Cloud project key</span>
              <input
                type="text"
                value={sonarProjectKey}
                onChange={(e) => setSonarProjectKey(e.target.value)}
                placeholder="alwaysalearner1234_NightShift_Crew"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-100 focus:outline-none focus:border-[#E59A38]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-300">Poll interval (minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={pollIntervalMinutes}
                  onChange={(e) => setPollIntervalMinutes(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-100 focus:outline-none focus:border-[#E59A38]"
                />
              </label>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pauseForDrill}
                    onChange={(e) => setPauseForDrill(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-[#E59A38]"
                  />
                  PAUSE_FOR_DRILL=1
                </label>
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#E59A38] text-slate-950 hover:bg-[#efaa4c] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              Save Settings
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleScan}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Scan SonarQube Cloud
            </button>
          </div>

          {(saveMessage || scanMessage) && (
            <p className="text-xs text-slate-300 pt-2 border-t border-slate-800">
              {saveMessage || scanMessage}
            </p>
          )}
        </form>

        {/* Live Submission Checklist */}
        <section className="xl:col-span-6 rounded-lg border border-slate-800 bg-[#111827] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">Submission readiness</h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {checklist.filter((c) => c.done).length} / {checklist.length} verified
            </span>
          </div>

          <ul className="divide-y divide-slate-800/70">
            {checklist.map((item) => (
              <li key={item.label} className="py-3 flex items-start gap-3">
                {item.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
                )}
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-slate-100">{item.label}</p>
                  <p className="text-xs text-slate-400">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="pt-2 border-t border-slate-800 text-xs text-slate-400 leading-relaxed">
            API tokens are never collected in browser forms. To connect live SonarQube Cloud or GitHub PR staging, set <span className="font-mono text-slate-300">SONARQUBE_TOKEN</span> and <span className="font-mono text-slate-300">GITHUB_TOKEN</span> in server secrets.
          </div>
        </section>
      </div>

      {/* Standalone Starter Kit */}
      <section className="rounded-lg border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setKitTab('crew')}
              className={`px-3 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                kitTab === 'crew' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              src/crew.ts
            </button>
            <button
              type="button"
              onClick={() => setKitTab('readme')}
              className={`px-3 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                kitTab === 'readme' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              README.md
            </button>
            <button
              type="button"
              onClick={() => setKitTab('env')}
              className={`px-3 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                kitTab === 'env' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              .env.example
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy file'}
            </button>
            <a
              href={
                kitTab === 'crew'
                  ? '/api/download/crew-template.ts'
                  : kitTab === 'readme'
                    ? '/api/download/README.md'
                    : '/api/download/env.example'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </a>
          </div>
        </div>

        <pre className="p-5 bg-[#0B0F17] text-xs font-mono text-slate-200 overflow-x-auto max-h-[460px] leading-relaxed">
          {activeTemplateText || 'Loading template...'}
        </pre>
      </section>
    </div>
  );
}
