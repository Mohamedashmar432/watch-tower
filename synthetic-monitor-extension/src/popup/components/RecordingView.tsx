import React, { useEffect, useState } from 'react';
import type { RecordedStep } from '../../types';

interface RecordingViewProps {
  flowName: string;
  steps: RecordedStep[];
  startedAt: number | null;
  /** True when the overlay Stop button was clicked — recording is frozen, ready to save. */
  isStopped?: boolean;
  /** Called with any value overrides the user edited in the Form Inputs Panel. */
  onSave: (valueOverrides: Record<string, string>) => void;
  onCancel: () => void;
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const ACTION_COLORS: Record<string, string> = {
  click:   'bg-blue-100 text-blue-700',
  fill:    'bg-violet-100 text-violet-700',
  goto:    'bg-emerald-100 text-emerald-700',
  select:  'bg-amber-100 text-amber-700',
  check:   'bg-teal-100 text-teal-700',
  uncheck: 'bg-teal-100 text-teal-700',
  hover:   'bg-pink-100 text-pink-700',
};

function truncate(str: string, max = 38): string {
  return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

/** Derive a short human-readable label from a selector or field name. */
function inputLabel(step: RecordedStep): string {
  if (step.fieldName) return step.fieldName;
  const sel = step.selector;
  // e.g. #email → "email", input[name="q"] → "q", .search-input → "search-input"
  const match = sel.match(/[#\[](?:id="|name="|placeholder=")?([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  return truncate(sel, 22);
}

export default function RecordingView({
  flowName,
  steps,
  startedAt,
  isStopped = false,
  onSave,
  onCancel,
}: RecordingViewProps): React.ReactElement {
  const [elapsed, setElapsed] = useState(0);
  // ISSUE-4: Track user-edited values for non-credential fill steps.
  const [valueOverrides, setValueOverrides] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isStopped) return; // don't tick when recording is frozen
    const timer = setInterval(() => {
      setElapsed(Date.now() - (startedAt ?? Date.now()));
    }, 1000);
    return () => clearInterval(timer);
  }, [startedAt, isStopped]);

  const recentSteps = [...steps].reverse().slice(0, 4);

  // Non-credential fill steps that can be reviewed / edited before saving
  const formInputSteps = steps.filter(
    (s) => s.action === 'fill' && !s.isCredential && s.value !== null
  );

  return (
    <div className="flex flex-col bg-slate-50 min-h-full">

      {/* ── Header ────────────────────────────────────────────────────── */}
      <div className="bg-synthmon-navy px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-synthmon-red flex items-center justify-center flex-shrink-0 relative">
            {!isStopped && (
              <span className="absolute inset-0 rounded-lg bg-red-500 animate-ping opacity-40" />
            )}
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              {isStopped
                ? <rect x="4" y="4" width="8" height="8" rx="1" fill="white"/>
                : <circle cx="8" cy="8" r="5" fill="white"/>}
            </svg>
          </div>
          <div>
            <p className="text-white font-bold text-sm leading-none tracking-wide">
              {isStopped ? 'Ready to Save' : 'Recording'}
            </p>
            <p className="text-slate-400 text-[10px] leading-none mt-0.5 truncate max-w-[160px]">{flowName}</p>
          </div>
        </div>
        <span className="text-white font-mono text-sm bg-white/10 px-2.5 py-1 rounded-lg">
          {formatDuration(elapsed)}
        </span>
      </div>

      {/* ── Stopped banner ────────────────────────────────────────────── */}
      {isStopped && (
        <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border-b border-amber-200">
          <svg width="13" height="13" viewBox="0 0 20 20" fill="currentColor" className="text-amber-500 flex-shrink-0">
            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd"/>
          </svg>
          <p className="text-[11px] text-amber-700">Recording stopped. Review inputs below and save.</p>
        </div>
      )}

      {/* ── Step count ────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 px-4 py-3 bg-white border-b border-slate-100">
        <div className="flex-1">
          <p className="text-xs text-slate-500">Steps captured</p>
          <p className="text-2xl font-bold text-synthmon-navy leading-none mt-0.5">{steps.length}</p>
        </div>
        <div className="w-px h-10 bg-slate-100" />
        <div className="flex-1">
          <p className="text-xs text-slate-500">Duration</p>
          <p className="text-2xl font-bold text-synthmon-navy leading-none mt-0.5 font-mono">{formatDuration(elapsed)}</p>
        </div>
      </div>

      {/* ── ISSUE-4: Form Inputs Panel ────────────────────────────────── */}
      {formInputSteps.length > 0 && (
        <div className="px-4 py-3 flex flex-col gap-1.5 border-b border-slate-100">
          <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Captured Inputs
            <span className="ml-1.5 normal-case font-normal text-slate-400">(review &amp; edit before saving)</span>
          </p>
          {formInputSteps.map((step) => (
            <div key={step.selector} className="flex flex-col gap-0.5 bg-white border border-slate-100 rounded-lg px-3 py-2">
              <label className="text-[10px] text-slate-400 font-mono truncate">
                {inputLabel(step)}
              </label>
              <input
                type="text"
                className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-2 py-1 w-full focus:outline-none focus:ring-1 focus:ring-synthmon-navy/40 focus:border-synthmon-navy transition-colors"
                defaultValue={valueOverrides[step.selector] ?? step.value ?? ''}
                onChange={(e) =>
                  setValueOverrides((prev) => ({ ...prev, [step.selector]: e.target.value }))
                }
              />
            </div>
          ))}
        </div>
      )}

      {/* ── Recent steps ──────────────────────────────────────────────── */}
      <div className="px-4 py-3 flex flex-col gap-1.5">
        <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Recent Actions</p>
        {recentSteps.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-200 rounded-lg px-3 py-4 text-center">
            <p className="text-xs text-slate-400">Interact with the page to capture steps</p>
          </div>
        ) : (
          recentSteps.map((step, i) => (
            <div key={i} className="flex items-center gap-2.5 bg-white border border-slate-100 rounded-lg px-3 py-2 shadow-sm">
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wide flex-shrink-0 ${ACTION_COLORS[step.action] ?? 'bg-slate-100 text-slate-600'}`}>
                {step.action}
              </span>
              <span className="text-xs text-slate-600 truncate font-mono">
                {truncate(step.selector || step.url || step.value || '—')}
              </span>
            </div>
          ))
        )}
        {steps.length > 4 && (
          <p className="text-[10px] text-slate-400 text-center mt-0.5">+{steps.length - 4} more steps</p>
        )}
      </div>

      {/* ── Actions ───────────────────────────────────────────────────── */}
      <div className="px-4 pb-4 mt-auto flex flex-col gap-2">
        <button
          className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 rounded-lg transition-colors text-sm shadow-sm"
          onClick={() => onSave(valueOverrides)}
        >
          <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd"/>
          </svg>
          Save Flow
        </button>
        <button
          className="w-full text-slate-500 hover:text-red-600 text-sm py-2 transition-colors font-medium"
          onClick={onCancel}
        >
          Discard Recording
        </button>
      </div>
    </div>
  );
}
