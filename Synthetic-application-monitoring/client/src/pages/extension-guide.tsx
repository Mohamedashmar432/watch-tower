import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  CheckCircle2,
  Circle,
  Download,
  MousePointer2,
  Puzzle,
  Play,
  Square,
  Save,
  ChevronRight,
  ExternalLink,
  AlertTriangle,
  Zap,
  Shield,
  Eye,
  Chrome,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";

// ─── Extension detection ──────────────────────────────────────────────────────

function useExtensionDetected() {
  const [detected, setDetected] = useState(false);
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    // Immediate check — content script sets this attribute synchronously
    const attr = document.documentElement.getAttribute("data-synthmon-extension");
    if (attr) {
      setDetected(true);
      setVersion(attr);
      return;
    }

    // Listen for the custom event fired by the content script on load
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { version?: string } | undefined;
      setDetected(true);
      setVersion(detail?.version ?? null);
    };
    window.addEventListener("synthmon-extension-ready", handler);

    // Stop listening after 3s — extension is not installed / not active here
    const timer = setTimeout(
      () => window.removeEventListener("synthmon-extension-ready", handler),
      3000
    );
    return () => {
      clearTimeout(timer);
      window.removeEventListener("synthmon-extension-ready", handler);
    };
  }, []);

  return { detected, version };
}

// ─── Step list item ───────────────────────────────────────────────────────────

function Step({
  number,
  title,
  description,
  children,
}: {
  number: number;
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex gap-4">
      <div className="flex flex-col items-center gap-1 flex-shrink-0">
        <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">
          {number}
        </div>
        <div className="flex-1 w-px bg-border" />
      </div>
      <div className="pb-8 flex-1 min-w-0">
        <h3 className="font-semibold text-foreground mb-1">{title}</h3>
        {description && <p className="text-sm text-muted-foreground mb-3">{description}</p>}
        {children}
      </div>
    </div>
  );
}

// ─── Code snippet ─────────────────────────────────────────────────────────────

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="bg-muted rounded-lg px-4 py-3 text-xs font-mono overflow-x-auto border">
      <code>{children}</code>
    </pre>
  );
}

// ─── Feature card ─────────────────────────────────────────────────────────────

function FeatureCard({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
}) {
  return (
    <Card className="border border-border/60">
      <CardContent className="pt-5 pb-4 px-5">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Icon className="h-4 w-4 text-primary" />
          </div>
          <div>
            <div className="font-semibold text-sm text-foreground">{title}</div>
            <div className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{description}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function ExtensionGuidePage() {
  const { detected, version } = useExtensionDetected();

  return (
    <div className="container mx-auto max-w-4xl px-6 py-8 space-y-10">

      {/* ── Header ── */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Chrome className="h-5 w-5 text-primary" />
            <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Browser Extension
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">SynthMon Recorder</h1>
          <p className="text-muted-foreground mt-2 max-w-xl">
            Record real user interactions in Chrome and replay them automatically as synthetic
            monitoring flows — no coding required.
          </p>
        </div>
        <Button asChild className="flex-shrink-0">
          <Link href="/flows/new">
            <Play className="h-4 w-4 mr-2" />
            New Flow
          </Link>
        </Button>
      </div>

      {/* ── Extension status banner ── */}
      {detected ? (
        <Alert className="border-green-500/40 bg-green-500/5">
          <CheckCircle2 className="h-4 w-4 text-green-500" />
          <AlertTitle className="text-green-600 dark:text-green-400">
            Extension detected{version ? ` — v${version}` : ""}
          </AlertTitle>
          <AlertDescription className="text-sm">
            SynthMon Recorder is active on this page. You can start recording immediately from the
            <Link href="/flows/new" className="font-semibold underline underline-offset-4 ml-1 text-primary">
              New Flow
            </Link>{" "}
            page.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert className="border-amber-500/40 bg-amber-500/5">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          <AlertTitle className="text-amber-600 dark:text-amber-400">
            Extension not detected
          </AlertTitle>
          <AlertDescription className="text-sm">
            The SynthMon Recorder extension is not active on this page. Follow the installation
            steps below to get started.
          </AlertDescription>
        </Alert>
      )}

      {/* ── Feature highlights ── */}
      <div>
        <h2 className="text-lg font-semibold mb-4">What you can record</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FeatureCard
            icon={MousePointer2}
            title="Clicks & navigation"
            description="Every click, link, and page navigation is captured with a smart CSS selector."
          />
          <FeatureCard
            icon={Eye}
            title="Form interactions"
            description="Text inputs, dropdowns, checkboxes — all recorded with debouncing so you get clean steps."
          />
          <FeatureCard
            icon={Shield}
            title="Credential-safe recording"
            description="Password fields are never stored. The extension replaces them with encrypted credential references."
          />
          <FeatureCard
            icon={Zap}
            title="Smart page metrics"
            description="Load time, resource count, and idle waits are captured automatically to make replays reliable."
          />
        </div>
      </div>

      <Separator />

      {/* ── Installation guide ── */}
      <div>
        <h2 className="text-lg font-semibold mb-6">Installation</h2>

        <div>
          <Step
            number={1}
            title="Download the extension"
            description="The SynthMon Recorder is distributed as an unpacked extension. Build it from source or download the pre-built ZIP."
          >
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="gap-2">
                <Download className="h-4 w-4" />
                Download synthmon-extension.zip
              </Button>
              <Button variant="ghost" size="sm" className="gap-2 text-muted-foreground">
                <ExternalLink className="h-4 w-4" />
                View source on GitHub
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Or build from source: <code className="bg-muted px-1.5 py-0.5 rounded text-xs">cd synthmon-extension && yarn build</code>
            </p>
          </Step>

          <Step
            number={2}
            title="Open Chrome Extensions"
            description="Navigate to the Chrome extensions management page."
          >
            <CodeBlock>chrome://extensions</CodeBlock>
            <p className="text-xs text-muted-foreground mt-2">
              Paste the URL above into your Chrome address bar and press Enter.
            </p>
          </Step>

          <Step
            number={3}
            title="Enable Developer Mode"
            description='Toggle the "Developer mode" switch in the top-right corner of the extensions page.'
          >
            <div className="flex items-center gap-2 bg-muted rounded-lg px-4 py-3 text-sm border">
              <div className="w-10 h-5 rounded-full bg-primary flex items-center justify-end px-0.5">
                <div className="w-4 h-4 rounded-full bg-white shadow" />
              </div>
              <span className="font-medium">Developer mode</span>
              <Badge variant="secondary" className="ml-auto text-xs">Required</Badge>
            </div>
          </Step>

          <Step
            number={4}
            title='Click "Load unpacked"'
            description="Select the dist/ folder of the extension (or the unzipped folder)."
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                Click <span className="font-semibold text-foreground mx-1">Load unpacked</span> button
              </div>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                Browse to and select the <code className="bg-muted px-1.5 py-0.5 rounded text-xs">dist/</code> folder
              </div>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                The SynthMon icon appears in your Chrome toolbar
              </div>
            </div>
          </Step>

          <Step
            number={5}
            title="Configure the backend URL"
            description="The extension needs to know where your SynthMon backend is running."
          >
            <div className="space-y-2 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                Right-click the SynthMon icon → <span className="font-semibold text-foreground">Options</span>
              </div>
              <div className="flex items-center gap-2">
                <ChevronRight className="h-4 w-4 text-primary flex-shrink-0" />
                Set <span className="font-semibold text-foreground">Backend URL</span> to your server address
              </div>
            </div>
            <CodeBlock>http://localhost:5000</CodeBlock>
          </Step>

          <Step
            number={6}
            title="Verify the connection"
            description="Click the extension icon and confirm it shows 'Connected' status."
          >
            <div className="flex items-center gap-2 p-3 border rounded-lg bg-muted/40 text-sm">
              <div className="w-2 h-2 rounded-full bg-green-500" />
              <span>Backend connected — ready to record</span>
            </div>
          </Step>
        </div>
      </div>

      <Separator />

      {/* ── How to record ── */}
      <div>
        <h2 className="text-lg font-semibold mb-2">How to record a flow</h2>
        <p className="text-sm text-muted-foreground mb-6">
          Once the extension is installed, recording takes under a minute.
        </p>

        <div className="grid grid-cols-1 gap-4">
          {[
            {
              icon: Puzzle,
              color: "bg-blue-500/10 text-blue-500",
              step: "Open the New Flow page",
              detail:
                'Go to Flows → New Flow and select the "Record in Browser" tab. Give your flow a name and click Start Recording.',
            },
            {
              icon: MousePointer2,
              color: "bg-purple-500/10 text-purple-500",
              step: "Interact with your app",
              detail:
                "Navigate to your application in the same browser. Every click, form fill, and navigation is captured. A recording bar appears at the bottom of the page showing elapsed time and step count.",
            },
            {
              icon: Square,
              color: "bg-red-500/10 text-red-500",
              step: "Stop recording",
              detail:
                'Click "Stop Recording" in the overlay bar at the bottom of the page, or use the Stop button in the extension popup.',
            },
            {
              icon: Shield,
              color: "bg-amber-500/10 text-amber-500",
              step: "Map credentials (if prompted)",
              detail:
                "If you filled any login form, the extension will ask you to map the fields to a saved credential from your vault — passwords are never stored in plain text.",
            },
            {
              icon: Save,
              color: "bg-green-500/10 text-green-500",
              step: "Save and schedule",
              detail:
                "Click Save Flow. The recorded steps are imported into your dashboard and are ready to run on a schedule or on-demand.",
            },
          ].map(({ icon: Icon, color, step, detail }, i) => (
            <Card key={i} className="border border-border/60">
              <CardContent className="flex gap-4 pt-5 pb-4 px-5">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${color}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-bold text-muted-foreground">STEP {i + 1}</span>
                  </div>
                  <div className="font-semibold text-sm text-foreground">{step}</div>
                  <div className="text-xs text-muted-foreground mt-1 leading-relaxed">{detail}</div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <Separator />

      {/* ── Recording overlay reference ── */}
      <div>
        <h2 className="text-lg font-semibold mb-4">The recording bar</h2>
        <p className="text-sm text-muted-foreground mb-4">
          During recording, a fixed bar appears at the bottom of every page you visit.
        </p>

        {/* Visual mock of the overlay */}
        <div className="rounded-xl overflow-hidden border shadow-lg">
          <div className="bg-[#0d0d1a] flex items-center gap-3 px-5 py-3.5">
            <div className="flex items-center justify-center w-5 h-5 rounded-full bg-red-500/20">
              <div className="w-2 h-2 rounded-full bg-red-500" />
            </div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-red-500">SynthMon</span>
            <div className="w-px h-4 bg-white/10" />
            <span className="text-[13px] font-semibold text-white/55 font-mono">01:24</span>
            <div className="w-px h-4 bg-white/10" />
            <span className="flex items-center gap-1.5 text-[12px] font-semibold text-white/85 bg-white/8 border border-white/10 rounded-full px-3 py-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" />
              8 steps
            </span>
            <div className="flex-1" />
            <span className="text-[11px] text-white/25">Click <span className="border border-white/20 rounded px-1 text-[10px]">Stop</span> to finish</span>
            <button className="flex items-center gap-1.5 bg-red-500 text-white text-[11px] font-bold uppercase tracking-wide rounded-lg px-3.5 py-2 ml-2">
              <span className="w-2 h-2 bg-white rounded-sm inline-block" />
              Stop Recording
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
          {[
            { label: "Elapsed time", detail: "Live MM:SS counter shows how long the session has been running." },
            { label: "Step count", detail: "Shows only executable steps — metadata like page load timings are excluded." },
            { label: "Stop button", detail: "Ends the recording. You can also stop from the extension popup." },
          ].map(({ label, detail }) => (
            <div key={label} className="border rounded-lg px-4 py-3 text-sm">
              <div className="font-semibold text-foreground mb-1">{label}</div>
              <div className="text-xs text-muted-foreground leading-relaxed">{detail}</div>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      {/* ── Troubleshooting ── */}
      <div>
        <h2 className="text-lg font-semibold mb-4">Troubleshooting</h2>
        <div className="space-y-3">
          {[
            {
              q: "The extension popup shows 'Cannot reach backend'",
              a: "Check that the SynthMon server is running and the Backend URL in extension Options matches exactly (including port). Default is http://localhost:5000.",
            },
            {
              q: "Steps aren't being captured",
              a: "Ensure you clicked 'Start Recording' in the New Flow page first. The recording bar must be visible at the bottom of the target page.",
            },
            {
              q: "The recording bar disappeared but I didn't stop recording",
              a: "This can happen after a full-page navigation (e.g. after login). The bar re-injects automatically — if it's missing, refresh the page and recording resumes.",
            },
            {
              q: "Password fields show a credential dialog",
              a: "This is by design. The extension never stores plaintext passwords. Map the field to an existing credential in your vault, or create a new one.",
            },
            {
              q: "The step count in the bar is lower than I expected",
              a: "Metadata steps (page load timings, idle waits) are captured internally for replay accuracy but not shown in the counter.",
            },
          ].map(({ q, a }) => (
            <details key={q} className="group border rounded-lg px-4 py-3">
              <summary className="cursor-pointer text-sm font-medium list-none flex items-center justify-between gap-2">
                <span>{q}</span>
                <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-90 flex-shrink-0" />
              </summary>
              <p className="text-sm text-muted-foreground mt-2 pt-2 border-t leading-relaxed">{a}</p>
            </details>
          ))}
        </div>
      </div>

      {/* ── CTA ── */}
      <Card className="border-primary/30 bg-primary/5">
        <CardHeader>
          <CardTitle className="text-lg">Ready to record your first flow?</CardTitle>
          <CardDescription>
            {detected
              ? "Your extension is active. Head to New Flow and start recording."
              : "Install the extension above, then come back here to start recording."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex gap-3 flex-wrap">
          <Button asChild>
            <Link href="/flows/new">
              <Play className="h-4 w-4 mr-2" />
              Start Recording
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/flows">
              View All Flows
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
