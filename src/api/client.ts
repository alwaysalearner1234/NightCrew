import type {
  LogEntry,
  MorningReportPayload,
  ShiftConfig,
  ShiftState,
} from '../shared/types.js';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      if (body.error || body.message) message = body.error || body.message || message;
    } catch {
      // Keep fallback message
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const api = {
  getStatus: () => requestJson<ShiftState>('/api/status'),
  startShift: (mode: 'accelerated' | 'scheduled', pauseForDrill: boolean) =>
    requestJson<ShiftState>('/api/shift/start', {
      method: 'POST',
      body: JSON.stringify({ mode, pauseForDrill }),
    }),
  stepOnce: () => requestJson<ShiftState>('/api/shift/step', { method: 'POST' }),
  pauseShift: () => requestJson<ShiftState>('/api/shift/pause', { method: 'POST' }),
  triggerCrash: () => requestJson<ShiftState>('/api/shift/crash', { method: 'POST' }),
  resumeShift: () => requestJson<ShiftState>('/api/shift/resume', { method: 'POST' }),
  resetShift: () => requestJson<ShiftState>('/api/shift/reset', { method: 'POST' }),
  updateConfig: (patch: Partial<ShiftConfig>) =>
    requestJson<ShiftState>('/api/config', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  scanSonar: () =>
    requestJson<{ mode: 'live' | 'local'; importedCount: number; message: string; state: ShiftState }>(
      '/api/sonar/scan',
      { method: 'POST' }
    ),
  decideIssue: (id: string, decision: 'approve' | 'skip' | 'requeue', reason?: string) =>
    requestJson<ShiftState>(`/api/issues/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }),
  getLogs: (level: string, agent: string, search: string) => {
    const params = new URLSearchParams({ level, agent, search });
    return requestJson<{ entries: LogEntry[] }>(`/api/logs?${params.toString()}`);
  },
  getReport: () => requestJson<MorningReportPayload>('/api/report'),
  getTemplates: () =>
    requestJson<{ readme: string; crew: string; envExample: string }>('/api/templates'),
};
