import React, { useEffect, useState, useCallback } from 'react';
import type { ChromeMessage, CredentialMapping, PendingCredential, RecordedStep, RecordingSession } from '../types';
import IdleView from './components/IdleView';
import RecordingView from './components/RecordingView';
import CredentialDialog from './components/CredentialDialog';

type AppView = 'idle' | 'recording' | 'credential_dialog' | 'saving' | 'saved' | 'error';

export default function App(): React.ReactElement {
  const [view, setView] = useState<AppView>('idle');
  const [session, setSession] = useState<RecordingSession | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedFlowId, setSavedFlowId] = useState<string | null>(null);
  // ISSUE-4: Value overrides captured in RecordingView's Form Inputs Panel.
  // Lifted here so they survive the transition to credential_dialog view.
  const [pendingValueOverrides, setPendingValueOverrides] = useState<Record<string, string>>({});

  // ─── Load current state from background on mount ─────────────────────────
  useEffect(() => {
    const msg: ChromeMessage = { type: 'GET_STATE' };
    // Synchronous try/catch handles Edge's "No SW" error that fires before
    // the Promise is even created.
    try {
      chrome.runtime.sendMessage(msg).then((response) => {
        if (response?.success && response.data) {
          const s = response.data as RecordingSession;
          setSession(s);
          if (s.status === 'recording' || s.status === 'stopped') {
            // ISSUE-3 FIX: 'stopped' means overlay Stop was clicked — show recording
            // view so user can save (or discard) via the popup.
            // If credentials were detected while the popup was closed, go straight to
            // the credential dialog so they are not silently lost on save.
            if (s.pendingCredentials && s.pendingCredentials.length > 0) {
              setView('credential_dialog');
            } else {
              setView('recording');
            }
          } else if (s.status === 'error') {
            setView('error');
            setErrorMessage('Recording was interrupted. Please start a new recording.');
          } else {
            setView('idle');
          }
        }
      }).catch(() => {
        setView('idle');
      });
    } catch {
      // SW not yet started — show idle
      setView('idle');
    }
  }, []);

  // ─── Listen for background messages (e.g. OPEN_CREDENTIAL_DIALOG) ────────
  useEffect(() => {
    const listener = (message: ChromeMessage) => {
      if (message.type === 'OPEN_CREDENTIAL_DIALOG') {
        setView('credential_dialog');
        // Refresh session to get latest pending credentials
        const msg: ChromeMessage = { type: 'GET_STATE' };
        try {
          chrome.runtime.sendMessage(msg).then((response) => {
            if (response?.success) setSession(response.data as RecordingSession);
          }).catch(() => {});
        } catch { /* SW not ready */ }
      }
      // ISSUE-3 FIX: Overlay Stop button was clicked — refresh session and show
      // recording view so the user can save the captured steps.
      if (message.type === 'RECORDING_STOPPED_OVERLAY') {
        const msg: ChromeMessage = { type: 'GET_STATE' };
        try {
          chrome.runtime.sendMessage(msg).then((response) => {
            if (response?.success && response.data) {
              setSession(response.data as RecordingSession);
              setView('recording');
            }
          }).catch(() => {});
        } catch { /* SW not ready */ }
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  // ─── Poll session state while recording ──────────────────────────────────
  useEffect(() => {
    if (view !== 'recording') return;
    const interval = setInterval(() => {
      const msg: ChromeMessage = { type: 'GET_STATE' };
      try {
        chrome.runtime.sendMessage(msg).then((response) => {
          if (response?.success && response.data) {
            setSession(response.data as RecordingSession);
          }
        }).catch(() => {});
      } catch { /* SW not ready */ }
    }, 1000);
    return () => clearInterval(interval);
  }, [view]);

  // ─── Handlers ─────────────────────────────────────────────────────────────

  const handleStart = useCallback(async (
    flowName: string,
    clientName?: string | null,
    projectName?: string | null
  ) => {
    try {
      const msg: ChromeMessage = {
        type: 'START_RECORDING',
        payload: { flowName, clientName, projectName },
      };
      const response = await chrome.runtime.sendMessage(msg);
      if (response?.success) {
        const stateMsg: ChromeMessage = { type: 'GET_STATE' };
        const stateRes = await chrome.runtime.sendMessage(stateMsg);
        if (stateRes?.success) setSession(stateRes.data as RecordingSession);
        setView('recording');
      } else {
        setErrorMessage(response?.error ?? 'Failed to start recording.');
        setView('error');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Cannot reach SynthMon backend. Check your URL in Settings.'
      );
      setView('error');
    }
  }, []);

  /**
   * Core save action — sends the flow to the backend with credential mappings and any
   * value overrides the user edited in the Form Inputs Panel.
   * This is the single place where SAVE_RECORDING is dispatched.
   */
  const doSave = useCallback(async (credentialMappings: CredentialMapping[], valueOverrides: Record<string, string> = {}) => {
    setView('saving');
    try {
      const msg: ChromeMessage = {
        type: 'SAVE_RECORDING',
        payload: { flowName: session?.flowName ?? '', credentialMappings, stepValueOverrides: valueOverrides },
      };
      const response = await chrome.runtime.sendMessage(msg);
      if (response?.success) {
        setSavedFlowId((response.data as { flowId: string })?.flowId ?? null);
        setView('saved');
        setTimeout(() => {
          setSession(null);
          setView('idle');
        }, 2000);
      } else {
        setErrorMessage(response?.error ?? 'Failed to save recording.');
        setView('error');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
      setView('error');
    }
  }, [session]);

  /**
   * Called by the "Save Flow" button in RecordingView.
   * Accepts value overrides from the Form Inputs Panel (Issue 4).
   * If credentials were detected but not yet handled, show the credential dialog first.
   */
  const handleSave = useCallback((valueOverrides: Record<string, string> = {}) => {
    if (session?.pendingCredentials && session.pendingCredentials.length > 0) {
      // Preserve overrides so they survive the credential_dialog transition
      setPendingValueOverrides(valueOverrides);
      setView('credential_dialog');
      return;
    }
    doSave([], valueOverrides);
  }, [session, doSave]);

  const handleCancel = useCallback(async () => {
    try {
      const msg: ChromeMessage = { type: 'CANCEL_RECORDING' };
      await chrome.runtime.sendMessage(msg);
    } catch {
      // Best effort
    }
    setSession(null);
    setView('idle');
  }, []);

  /** Called by CredentialDialog "Save & Encrypt" — saves with credential mappings + any value overrides. */
  const handleCredentialSave = useCallback(
    async (mappings: CredentialMapping[]) => {
      await doSave(mappings, pendingValueOverrides);
    },
    [doSave, pendingValueOverrides]
  );

  /** Called by CredentialDialog "Skip" — saves immediately without credential mappings. */
  const handleCredentialSkip = useCallback(() => {
    doSave([], pendingValueOverrides);
  }, [doSave, pendingValueOverrides]);

  // ─── Render ───────────────────────────────────────────────────────────────

  if (view === 'idle') {
    return <IdleView onStart={(flowName, clientName, projectName) => handleStart(flowName, clientName, projectName)} />;
  }

  if (view === 'recording' && session) {
    // Exclude metadata-only steps (page_load_observed, user_wait_observed) so the
    // displayed step count matches what will actually be saved as Playwright actions.
    const METADATA_ACTIONS = new Set<string>(['page_load_observed', 'user_wait_observed']);
    const executableSteps = (session.steps as RecordedStep[]).filter(
      (s) => !METADATA_ACTIONS.has(s.action)
    );
    const isStopped = session.status === 'stopped';
    return (
      <RecordingView
        flowName={session.flowName}
        steps={executableSteps}
        startedAt={session.startedAt}
        isStopped={isStopped}
        onSave={handleSave}
        onCancel={handleCancel}
      />
    );
  }

  if (view === 'credential_dialog' && session) {
    return (
      <CredentialDialog
        pendingCredentials={session.pendingCredentials as PendingCredential[]}
        onSave={handleCredentialSave}
        onSkip={handleCredentialSkip}
      />
    );
  }

  if (view === 'saving') {
    return (
      <div className="flex flex-col bg-slate-50 min-h-full">
        <div className="bg-synthmon-navy px-4 py-3">
          <p className="text-white font-bold text-sm">SynthMon</p>
        </div>
        <div className="flex flex-col items-center justify-center py-12 px-6 gap-4">
          <div className="w-10 h-10 border-4 border-synthmon-navy/20 border-t-synthmon-navy rounded-full animate-spin" />
          <div className="text-center">
            <p className="text-sm font-semibold text-slate-700">Saving flow…</p>
            <p className="text-xs text-slate-400 mt-1">Uploading to SynthMon backend</p>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'saved') {
    return (
      <div className="flex flex-col bg-slate-50 min-h-full">
        <div className="bg-synthmon-navy px-4 py-3">
          <p className="text-white font-bold text-sm">SynthMon</p>
        </div>
        <div className="flex flex-col items-center justify-center py-12 px-6 gap-4">
          <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center">
            <svg width="24" height="24" viewBox="0 0 20 20" fill="none">
              <path d="M7 10l2 2 4-4" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              <circle cx="10" cy="10" r="8" stroke="#059669" strokeWidth="1.5"/>
            </svg>
          </div>
          <div className="text-center">
            <p className="text-sm font-bold text-slate-800">Flow Saved!</p>
            {savedFlowId && (
              <p className="text-[11px] text-slate-400 mt-1 font-mono">{savedFlowId}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (view === 'error') {
    return (
      <div className="flex flex-col bg-slate-50 min-h-full">
        <div className="bg-synthmon-navy px-4 py-3">
          <p className="text-white font-bold text-sm">SynthMon</p>
        </div>
        <div className="flex flex-col px-4 py-4 gap-3">
          <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-lg p-3">
            <svg width="16" height="16" className="text-red-500 flex-shrink-0 mt-0.5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd"/>
            </svg>
            <div>
              <p className="text-xs font-semibold text-red-700">Something went wrong</p>
              <p className="text-xs text-red-600 mt-0.5">{errorMessage ?? 'An unexpected error occurred.'}</p>
            </div>
          </div>
          <button
            className="w-full bg-synthmon-navy hover:bg-synthmon-accent text-white py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors"
            onClick={() => { setErrorMessage(null); setView('idle'); }}
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  // Fallback
  return <IdleView onStart={handleStart} />;
}
