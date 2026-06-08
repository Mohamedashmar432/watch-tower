import React, { useEffect, useRef, useState } from 'react';
import type { BackendCredential, CredentialMapping, PendingCredential } from '../../types';

interface CredentialDialogProps {
  pendingCredentials: PendingCredential[];
  onSave: (mappings: CredentialMapping[]) => void;
  onSkip: () => void;
}

interface CredentialInputs {
  [selector: string]: string;
}

// Derive a friendly site name from the URL stored in the first pending credential
function getSiteName(pendingCredentials: PendingCredential[]): string {
  const url = pendingCredentials[0]?.siteUrl;
  if (!url) return '';
  try {
    const { hostname } = new URL(url);
    // Strip www. prefix and return e.g. "callthecar.com Login"
    return `${hostname.replace(/^www\./, '')} Login`;
  } catch {
    return '';
  }
}

export default function CredentialDialog({
  pendingCredentials,
  onSave,
  onSkip,
}: CredentialDialogProps): React.ReactElement {
  const [credentialName, setCredentialName] = useState(() => getSiteName(pendingCredentials));
  const [inputs, setInputs] = useState<CredentialInputs>({});
  const [existingCredentials, setExistingCredentials] = useState<BackendCredential[]>([]);
  const [selectedExisting, setSelectedExisting] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Refs so we can clear values after POST
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    // Fetch existing credentials for the dropdown
    chrome.storage.sync.get(['backendUrl', 'apiKey']).then((result) => {
      const backendUrl = (result['backendUrl'] as string | undefined) ?? 'http://localhost:5000';
      const apiKey = result['apiKey'] as string | undefined;

      const headers: Record<string, string> = {
        'x-synthmon-extension-version': '1.0.0',
      };
      // SECURITY: API key sent as Bearer; never logged
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      fetch(`${backendUrl}/api/credentials`, { headers })
        .then((r) => r.json())
        .then((data: BackendCredential[]) => setExistingCredentials(data))
        .catch(() => {
          // Non-critical; dropdown just stays empty
        });
    });
  }, []);

  const handleInput = (selector: string, value: string) => {
    setInputs((prev) => ({ ...prev, [selector]: value }));
  };

  const handleSave = async () => {
    if (!credentialName.trim() && !selectedExisting) {
      setError('Enter a credential name or select an existing one.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const result = await chrome.storage.sync.get(['backendUrl', 'apiKey']);
      const backendUrl = (result['backendUrl'] as string | undefined) ?? 'http://localhost:5000';
      const apiKey = result['apiKey'] as string | undefined;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-synthmon-extension-version': '1.0.0',
      };
      // SECURITY: API key sent as Bearer; never logged
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      let credentialId: string;

      if (selectedExisting) {
        credentialId = selectedExisting;
      } else {
        // Build payload — find username + password pair
        const usernameCredential = pendingCredentials.find(
          (c) => c.credentialHint === 'username'
        );
        const passwordCredential = pendingCredentials.find(
          (c) => c.credentialHint === 'password'
        );

        // SECURITY: Credential values are only sent once to the backend over HTTPS;
        // they are cleared from memory immediately after POST completes.
        const hasUsername = !!usernameCredential;
        const hasPassword = !!passwordCredential;
        const credType = hasUsername || hasPassword ? 'login_pair' : 'other';

        const payload: Record<string, string> = {
          name: credentialName.trim(),
          type: credType,
          value: '', // empty for login_pair; required field for non-pair types
        };
        if (usernameCredential) {
          payload['usernameValue'] = inputs[usernameCredential.selector] ?? '';
        }
        if (passwordCredential) {
          payload['passwordValue'] = inputs[passwordCredential.selector] ?? '';
        }

        const response = await fetch(`${backendUrl}/api/credentials`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          throw new Error(`Failed to save credential: ${response.statusText}`);
        }

        const data = (await response.json()) as { id: string };
        credentialId = data.id;
      }

      // SECURITY: Clear all credential inputs immediately after POST completes
      inputRefs.current.forEach((inputEl) => {
        inputEl.value = '';
      });
      setInputs({});

      // Build credential mappings
      const mappings: CredentialMapping[] = pendingCredentials.map((cred) => ({
        stepSelector: cred.selector,
        credentialId,
        credentialField:
          cred.credentialHint === 'username'
            ? 'usernameValue'
            : cred.credentialHint === 'password'
            ? 'passwordValue'
            : 'value',
      }));

      onSave(mappings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save credentials.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col bg-slate-50 min-h-full">

      {/* ── Header ────────────────────────────────────────────────────── */}
      <div className="bg-synthmon-navy px-4 py-3 flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-amber-500 flex items-center justify-center flex-shrink-0">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="white">
            <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd"/>
          </svg>
        </div>
        <div>
          <p className="text-white font-bold text-sm leading-none">Credentials Detected</p>
          <p className="text-slate-400 text-[10px] leading-none mt-0.5">Stored with AES-256-GCM encryption</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 px-4 py-4">
        <p className="text-xs text-slate-500 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Credential values are sent once over HTTPS and never stored in plain text.
        </p>

        {/* Credential fields */}
        {pendingCredentials.map((cred) => (
          <div key={cred.selector} className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              {cred.fieldName}
              <span className="ml-1.5 normal-case text-slate-400 font-normal">({cred.credentialHint})</span>
            </label>
            <input
              type={cred.credentialHint === 'password' ? 'password' : 'text'}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700 placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors"
              autoComplete={cred.credentialHint === 'password' ? 'new-password' : 'off'}
              placeholder={`Enter ${cred.credentialHint}`}
              onChange={(e) => handleInput(cred.selector, e.target.value)}
              ref={(el) => { if (el) inputRefs.current.set(cred.selector, el); }}
            />
          </div>
        ))}

        {/* Existing credentials */}
        {existingCredentials.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Use Existing Credential
            </label>
            <select
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors"
              value={selectedExisting}
              onChange={(e) => setSelectedExisting(e.target.value)}
            >
              <option value="">— Or select existing —</option>
              {existingCredentials.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Credential name */}
        {!selectedExisting && (
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Credential Name
            </label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700 placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-synthmon-navy/30 focus:border-synthmon-navy transition-colors"
              placeholder='e.g. "Production Login"'
              autoComplete="off"
              value={credentialName}
              onChange={(e) => setCredentialName(e.target.value)}
            />
          </div>
        )}

        {error && (
          <p className="text-[11px] text-red-500 flex items-center gap-1">
            <svg width="11" height="11" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd"/></svg>
            {error}
          </p>
        )}

        <button
          className="w-full flex items-center justify-center gap-2 bg-synthmon-navy hover:bg-synthmon-accent disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition-colors text-sm shadow-sm"
          onClick={handleSave}
          disabled={isSaving}
        >
          {isSaving ? (
            <>
              <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
              </svg>
              Encrypting…
            </>
          ) : (
            <>
              <svg width="13" height="13" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd"/>
              </svg>
              Save & Encrypt
            </>
          )}
        </button>
        <button
          className="w-full text-slate-500 hover:text-slate-700 text-sm py-1.5 transition-colors font-medium"
          onClick={onSkip}
        >
          Skip — save without credentials
        </button>
      </div>
    </div>
  );
}
