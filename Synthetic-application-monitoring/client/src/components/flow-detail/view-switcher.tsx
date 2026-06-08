/**
 * ViewSwitcher — "Global | Region1 | Region2 …" tab bar
 * Used at the top of the Flow Detail page when multiRegionEnabled = true.
 */
import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";

export type ActiveView = "global" | string; // string = region slug

interface ViewSwitcherProps {
  regions: string[];
  activeView: ActiveView;
  onChange: (view: ActiveView) => void;
  regionLabels?: Record<string, { label: string; flag: string }>;
}

const DEFAULT_REGION_LABELS: Record<string, { label: string; flag: string }> = {
  "ap-south-1":     { label: "India",      flag: "🇮🇳" },
  "ap-southeast-1": { label: "Singapore",  flag: "🇸🇬" },
  "ap-southeast-2": { label: "Australia",  flag: "🇦🇺" },
  "ap-northeast-1": { label: "Japan",      flag: "🇯🇵" },
  "ap-northeast-2": { label: "S. Korea",   flag: "🇰🇷" },
  "us-east-1":      { label: "US East",    flag: "🇺🇸" },
  "us-east-2":      { label: "US East 2",  flag: "🇺🇸" },
  "us-east":        { label: "US East",    flag: "🇺🇸" },
  "us-west-1":      { label: "US West",    flag: "🇺🇸" },
  "us-west-2":      { label: "US West 2",  flag: "🇺🇸" },
  "us-west":        { label: "US West",    flag: "🇺🇸" },
  "ca-central-1":   { label: "Canada",     flag: "🇨🇦" },
  "sa-east-1":      { label: "Brazil",     flag: "🇧🇷" },
  "eu-west-1":      { label: "Ireland",    flag: "🇮🇪" },
  "eu-west-2":      { label: "UK",         flag: "🇬🇧" },
  "eu-west-3":      { label: "France",     flag: "🇫🇷" },
  "eu-west":        { label: "EU West",    flag: "🇪🇺" },
  "eu-central-1":   { label: "Frankfurt",  flag: "🇩🇪" },
  "eu-central":     { label: "EU Central", flag: "🇪🇺" },
  "eu-north-1":     { label: "Stockholm",  flag: "🇸🇪" },
  "me-south-1":     { label: "Bahrain",    flag: "🇧🇭" },
  "af-south-1":     { label: "Cape Town",  flag: "🇿🇦" },
};

export function getRegionLabel(region: string): { label: string; flag: string } {
  return DEFAULT_REGION_LABELS[region.toLowerCase()] ?? { label: region, flag: "🌐" };
}

export function ViewSwitcher({ regions, activeView, onChange }: ViewSwitcherProps) {
  const tabs = [
    { id: "global" as const, label: "Global", flag: null },
    ...regions.map((r) => {
      const meta = getRegionLabel(r);
      return { id: r, label: meta.label, flag: meta.flag };
    }),
  ];

  return (
    <div className="flex items-center gap-1 bg-muted/40 rounded-lg p-1 border border-border/50 w-fit">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-150 whitespace-nowrap",
            activeView === tab.id
              ? "bg-card text-foreground shadow-sm border border-border/60"
              : "text-muted-foreground hover:text-foreground hover:bg-card/50"
          )}
        >
          {tab.flag ? (
            <span className="text-sm leading-none">{tab.flag}</span>
          ) : (
            <Globe className="h-3.5 w-3.5" />
          )}
          {tab.label}
        </button>
      ))}
    </div>
  );
}
