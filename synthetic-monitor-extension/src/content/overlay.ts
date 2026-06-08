/**
 * Recording overlay bar injected at the bottom of the target page.
 * Uses Shadow DOM to isolate styles and prevent layout interference.
 * Pure DOM manipulation — no React, no external libs.
 */

let overlayHost: HTMLDivElement | null = null;
let stepCountEl: HTMLSpanElement | null = null;
let elapsedEl: HTMLSpanElement | null = null;
let elapsedTimer: ReturnType<typeof setInterval> | null = null;

const OVERLAY_STYLES = `
  :host { all: initial; }
  * { box-sizing: border-box; }

  .bar {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    height: 52px;
    background: linear-gradient(90deg, #0d0d1a 0%, #1a1a2e 50%, #12122a 100%);
    z-index: 2147483647;
    display: flex;
    align-items: center;
    padding: 0 20px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', ui-sans-serif, sans-serif;
    color: #ffffff;
    gap: 14px;
    box-shadow: 0 -1px 0 rgba(233,69,96,0.4), 0 -8px 32px rgba(0,0,0,0.6);
    border-top: 1px solid rgba(233,69,96,0.2);
  }

  /* Recording indicator dot */
  .dot-ring {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: rgba(233,69,96,0.12);
    flex-shrink: 0;
    animation: ring-pulse 2s ease-in-out infinite;
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #e94560;
    flex-shrink: 0;
  }
  @keyframes ring-pulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(233,69,96,0.4); }
    50%       { box-shadow: 0 0 0 5px rgba(233,69,96,0); }
  }

  /* Brand label */
  .label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #e94560;
    flex-shrink: 0;
  }

  /* Vertical separator */
  .sep {
    width: 1px;
    height: 18px;
    background: rgba(255,255,255,0.1);
    flex-shrink: 0;
  }

  /* Elapsed time */
  .elapsed {
    font-size: 14px;
    font-weight: 600;
    color: rgba(255,255,255,0.55);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.03em;
    flex-shrink: 0;
    min-width: 42px;
  }

  /* Step count badge */
  .badge {
    display: flex;
    align-items: center;
    gap: 6px;
    background: rgba(255,255,255,0.07);
    border: 1px solid rgba(255,255,255,0.1);
    color: rgba(255,255,255,0.85);
    border-radius: 100px;
    padding: 4px 12px;
    font-size: 12px;
    font-weight: 600;
    flex-shrink: 0;
  }
  .badge-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #22c55e;
    animation: badge-blink 2s ease-in-out infinite;
  }
  @keyframes badge-blink {
    0%, 80%, 100% { opacity: 1; }
    40% { opacity: 0.3; }
  }

  .spacer { flex: 1; }

  /* Keyboard hint */
  .hint {
    font-size: 11px;
    color: rgba(255,255,255,0.22);
    flex-shrink: 0;
    letter-spacing: 0.02em;
  }
  .hint kbd {
    display: inline-block;
    padding: 1px 5px;
    border: 1px solid rgba(255,255,255,0.18);
    border-radius: 4px;
    font-size: 10px;
    font-family: inherit;
  }

  /* Stop button */
  .stop-btn {
    display: flex;
    align-items: center;
    gap: 7px;
    background: #e94560;
    color: #ffffff;
    border: none;
    border-radius: 8px;
    padding: 8px 18px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    cursor: pointer;
    outline: none;
    transition: background 0.15s, box-shadow 0.15s, transform 0.1s;
    flex-shrink: 0;
    box-shadow: 0 2px 12px rgba(233,69,96,0.35);
  }
  .stop-btn:hover {
    background: #c73652;
    box-shadow: 0 4px 20px rgba(233,69,96,0.5);
    transform: translateY(-1px);
  }
  .stop-btn:active { transform: translateY(0); box-shadow: none; }
  .stop-btn:focus-visible { box-shadow: 0 0 0 2px #ffffff; }
  .stop-icon {
    width: 9px;
    height: 9px;
    background: white;
    border-radius: 2px;
    flex-shrink: 0;
  }

  /* Cancel button — ghost/outline style so it's less prominent than Stop */
  .cancel-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    background: transparent;
    color: rgba(255,255,255,0.55);
    border: 1px solid rgba(255,255,255,0.18);
    border-radius: 8px;
    padding: 7px 14px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    cursor: pointer;
    outline: none;
    transition: color 0.15s, border-color 0.15s, background 0.15s;
    flex-shrink: 0;
  }
  .cancel-btn:hover {
    color: #ffffff;
    border-color: rgba(255,255,255,0.45);
    background: rgba(255,255,255,0.06);
  }
  .cancel-btn:active { opacity: 0.75; }
  .cancel-btn:focus-visible { box-shadow: 0 0 0 2px #ffffff; }
`;

function formatElapsed(startedAt: number): string {
  const totalSec = Math.floor((Date.now() - startedAt) / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function injectOverlay(onStop: () => void, onCancel: () => void, startedAt?: number): void {
  if (overlayHost) return; // already injected

  const effectiveStart = startedAt ?? Date.now();

  overlayHost = document.createElement('div');
  overlayHost.setAttribute('data-synthmon-overlay', 'true');
  const shadow = overlayHost.attachShadow({ mode: 'open' });

  // ── Styles ──
  const style = document.createElement('style');
  style.textContent = OVERLAY_STYLES;

  // ── Bar ──
  const bar = document.createElement('div');
  bar.className = 'bar';

  // Recording dot
  const dotRing = document.createElement('span');
  dotRing.className = 'dot-ring';
  const dot = document.createElement('span');
  dot.className = 'dot';
  dotRing.appendChild(dot);

  // Brand label
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = 'SynthMon';

  // Separator
  const sep1 = document.createElement('span');
  sep1.className = 'sep';

  // Elapsed time
  elapsedEl = document.createElement('span');
  elapsedEl.className = 'elapsed';
  elapsedEl.textContent = formatElapsed(effectiveStart);

  // Separator
  const sep2 = document.createElement('span');
  sep2.className = 'sep';

  // Step count badge
  const badge = document.createElement('span');
  badge.className = 'badge';
  const badgeDot = document.createElement('span');
  badgeDot.className = 'badge-dot';
  stepCountEl = document.createElement('span');
  stepCountEl.textContent = '0 steps';
  badge.appendChild(badgeDot);
  badge.appendChild(stepCountEl);

  // Spacer
  const spacer = document.createElement('span');
  spacer.className = 'spacer';

  // Keyboard hint
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.innerHTML = 'Click <kbd>Stop</kbd> to finish';

  // Cancel button (discard without saving)
  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'cancel-btn';
  cancelBtn.setAttribute('type', 'button');
  cancelBtn.setAttribute('title', 'Discard this recording without saving');
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    // Brief visual feedback before discarding
    cancelBtn.textContent = 'Cancelling…';
    cancelBtn.style.pointerEvents = 'none';
    onCancel();
  });

  // Stop button (pause → opens popup to save)
  const stopBtn = document.createElement('button');
  stopBtn.className = 'stop-btn';
  stopBtn.setAttribute('type', 'button');
  const stopIcon = document.createElement('span');
  stopIcon.className = 'stop-icon';
  stopBtn.appendChild(stopIcon);
  stopBtn.appendChild(document.createTextNode('Stop Recording'));
  stopBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onStop();
  });

  bar.appendChild(dotRing);
  bar.appendChild(label);
  bar.appendChild(sep1);
  bar.appendChild(elapsedEl);
  bar.appendChild(sep2);
  bar.appendChild(badge);
  bar.appendChild(spacer);
  bar.appendChild(hint);
  bar.appendChild(cancelBtn);
  bar.appendChild(stopBtn);

  shadow.appendChild(style);
  shadow.appendChild(bar);
  document.body.appendChild(overlayHost);

  // Start elapsed timer
  elapsedTimer = setInterval(() => {
    if (elapsedEl) elapsedEl.textContent = formatElapsed(effectiveStart);
  }, 1000);
}

export function updateOverlay(stepCount: number): void {
  if (stepCountEl) {
    stepCountEl.textContent = `${stepCount} step${stepCount !== 1 ? 's' : ''}`;
  }
}

export function removeOverlay(): void {
  if (elapsedTimer !== null) {
    clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
  if (overlayHost) {
    overlayHost.remove();
    overlayHost = null;
    stepCountEl = null;
    elapsedEl = null;
  }
}
