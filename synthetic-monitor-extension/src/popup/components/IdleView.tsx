import React, { useEffect, useState } from 'react';
import type { ChromeMessage } from '../../types';

interface Client {
  id: string;
  name: string;
}

interface IdleViewProps {
  onStart: (flowName: string, clientName?: string | null, projectName?: string | null) => void;
}

export default function IdleView({ onStart }: IdleViewProps): React.ReactElement {
  const [flowName, setFlowName]         = useState('');
  const [clientName, setClientName]     = useState('');
  const [projectName, setProjectName]   = useState('');
  const [backendUrl, setBackendUrl]     = useState('http://localhost:5000');
  const [backendStatus, setBackendStatus] = useState<'checking' | 'ok' | 'error'>('checking');
  const [isStarting, setIsStarting]     = useState(false);
  const [error, setError]               = useState<string | null>(null);

  // FIX: clients is an array of objects {id, name}, NOT strings
  const [clients, setClients]     = useState<Client[]>([]);
  const [projects, setProjects]   = useState<string[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);

  // ── Load settings + ping backend ─────────────────────────────────────────
  useEffect(() => {
    chrome.storage.sync.get(['backendUrl']).then((result) => {
      const url = (result['backendUrl'] as string | undefined) ?? 'http://localhost:5000';
      setBackendUrl(url);
    });

    const pingMsg: ChromeMessage = { type: 'PING_BACKEND' };
    try {
      chrome.runtime.sendMessage(pingMsg)
        .then((response) => {
          setBackendStatus(response?.success && response.data?.ok ? 'ok' : 'error');
        })
        .catch(() => setBackendStatus('error'));
    } catch {
      // SW not yet started (Edge "No SW") — show backend as unreachable
      setBackendStatus('error');
    }
  }, []);

  // ── Fetch clients once backend is confirmed reachable ────────────────────
  useEffect(() => {
    if (backendStatus !== 'ok') return;
    setLoadingMeta(true);
    chrome.storage.sync.get(['apiKey']).then(async (result) => {
      const apiKey = result['apiKey'] as string | undefined;
      const headers: Record<string, string> = {};
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
      try {
        const res = await fetch(`${backendUrl}/api/clients`, { headers });
        if (res.ok) {
          const data = await res.json();
          // API returns [{id, name, logoUrl, createdAt}] — extract name properly
          if (Array.isArray(data)) {
            setClients(data.map((c: any) => ({ id: String(c.id ?? c._id ?? ''), name: String(c.name ?? '') })));
          }
        }
      } catch {
        // Non-fatal — user can type manually
      } finally {
        setLoadingMeta(false);
      }
    });
  }, [backendUrl, backendStatus]);

  // ── Fetch projects when client changes ───────────────────────────────────
  useEffect(() => {
    if (!backendUrl || !clientName) {
      setProjects([]);
      setProjectName('');
      return;
    }
    chrome.storage.sync.get(['apiKey']).then(async (result) => {
      const apiKey = result['apiKey'] as string | undefined;
      const headers: Record<string, string> = {};
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
      try {
        const res = await fetch(
          `${backendUrl}/api/projects?clientName=${encodeURIComponent(clientName)}`,
          { headers }
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            // Projects may come as strings or objects — handle both
            setProjects(data.map((p: any) => (typeof p === 'string' ? p : String(p.name ?? p))));
          }
        }
      } catch {
        setProjects([]);
      }
    });
  }, [backendUrl, clientName]);

  const handleStart = () => {
    const trimmed = flowName.trim();
    if (!trimmed) { setError('Flow name is required.'); return; }
    setIsStarting(true);
    setError(null);
    onStart(trimmed, clientName.trim() || null, projectName.trim() || null);
  };

  const statusDot =
    backendStatus === 'checking' ? 'bg-amber-400 animate-pulse' :
    backendStatus === 'ok'       ? 'bg-emerald-500' :
                                   'bg-red-500';
  const statusText =
    backendStatus === 'checking' ? 'Connecting…' :
    backendStatus === 'ok'       ? 'Connected' :
                                   'Unreachable';
  const statusColor =
    backendStatus === 'checking' ? 'text-amber-600' :
    backendStatus === 'ok'       ? 'text-emerald-600' :
                                   'text-red-500';

  return (
    <div className="flex flex-col bg-slate-50 min-h-full">

      {/* ── Header ────────────────────────────────────────────────────── */}
      <div className="bg-synthmon-navy px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-synthmon-red flex items-center justify-center flex-shrink-0">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6" stroke="white" strokeWidth="1.8"/>
              <circle cx="8" cy="8" r="2.5" fill="white"/>
            </svg>
          </div>
          <div>
            <p className="text-white font-bold text-sm leading-none tracking-wide">SynthMon</p>
            <p className="text-slate-400 text-[10px] leading-none mt-0.5 tracking-wider uppercase">Flow Recorder</p>
          </div>
        </div>
        <button
          onClick={() => { try { chrome.runtime.openOptionsPage(); } catch { /* SW not ready */ } }}
          className="text-slate-400 hover:text-white transition-colors p-1 rounded"
          title="Settings"
        >
          <svg width="15" height="15" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd"/>
          </svg>
        </button>
      </div>

      {/* ── Backend status strip ──────────────────────────────────────── */}
      <div className={`flex items-center gap-2 px-4 py-2 border-b border-slate-200 ${
        backendStatus === 'error' ? 'bg-red-50' : 'bg-white'
      }`}>
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDot}`} />
        <span className={`text-[11px] font-medium ${statusColor}`}>{statusText}</span>
        <span className="text-[11px] text-slate-400 truncate ml-1">{backendUrl}</span>
      </div>
      {backendStatus === 'error' && (
        <div className="mx-3 mt-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          <p className="text-[11px] text-red-600 font-medium">Cannot reach SynthMon backend</p>
          <p className="text-[10px] text-red-400 mt-0.5">Check the URL in Settings ⚙</p>
        </div>
      )}

      {/* ── Form ─────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 px-4 py-4">

        {/* Client */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Client
          </label>
          {clients.length > 0 ? (
            <select
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              disabled={loadingMeta}
            >
              <option value="">— Select client —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700 placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors"
              placeholder="e.g. Acme Corp"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
            />
          )}
        </div>

        {/* Project */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Project
          </label>
          {projects.length > 0 ? (
            <select
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
            >
              <option value="">— Select project —</option>
              {projects.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700 placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors"
              placeholder="e.g. Web App"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
            />
          )}
        </div>

        {/* Flow name */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Flow Name <span className="text-synthmon-red">*</span>
          </label>
          <input
            type="text"
            className={`w-full border rounded-lg px-3 py-2 text-sm bg-white text-slate-700 placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors ${
              error ? 'border-red-400' : 'border-slate-200'
            }`}
            placeholder="e.g. User Login Flow"
            value={flowName}
            onChange={(e) => { setFlowName(e.target.value); setError(null); }}
            onKeyDown={(e) => e.key === 'Enter' && handleStart()}
            autoFocus
          />
          {error && (
            <p className="text-[11px] text-red-500 flex items-center gap-1">
              <svg width="11" height="11" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd"/></svg>
              {error}
            </p>
          )}
        </div>

        {/* Start button */}
        <button
          className="mt-1 w-full flex items-center justify-center gap-2 bg-synthmon-red hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-2.5 px-4 rounded-lg transition-colors text-sm shadow-sm"
          onClick={handleStart}
          disabled={isStarting || backendStatus === 'error'}
        >
          {isStarting ? (
            <>
              <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
              </svg>
              Starting…
            </>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-white/80" />
              Start Recording
            </>
          )}
        </button>
      </div>
    </div>
  );
}
