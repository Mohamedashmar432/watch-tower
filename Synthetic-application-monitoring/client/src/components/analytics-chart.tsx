import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import {
  AreaChart, Area,
  BarChart, Bar,
  LineChart, Line,
  XAxis, YAxis,
  CartesianGrid,
  ResponsiveContainer,
  ReferenceLine,
  Legend,
  Cell,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";

interface ChartDataPoint {
  date: string;
  value: number;
  [key: string]: string | number;
}

interface AnalyticsChartProps {
  title: string;
  subtitle?: string;
  data: ChartDataPoint[];
  dataKey: string;
  type?: "area" | "bar" | "line";
  color?: string;
  isLoading?: boolean;
  className?: string;
  height?: number;
  formatValue?: (value: number) => string;
  /** Show a horizontal reference line at the average */
  showAvgLine?: boolean;
  /** Color bars red/green based on threshold */
  coloredBars?: boolean;
  coloredBarsThreshold?: number;
  /** Rotate x-axis labels (e.g. -35 for angled). Also increases bottom margin automatically. */
  xAxisAngle?: number;
  /** Override the default date formatter on the x-axis tick */
  xTickFormatter?: (v: string) => string;
}

const chartConfig = {
  value:       { label: "Value",       color: "hsl(var(--chart-1))" },
  duration:    { label: "Duration",    color: "hsl(var(--chart-1))" },
  successRate: { label: "Success Rate",color: "hsl(var(--chart-2))" },
  executions:  { label: "Executions", color: "hsl(var(--chart-3))" },
};

function statOf(data: ChartDataPoint[], key: string) {
  const vals = data.map((d) => Number(d[key])).filter(isFinite);
  if (!vals.length) return { avg: 0, min: 0, max: 0, last: 0, first: 0 };
  return {
    avg:   vals.reduce((a, b) => a + b, 0) / vals.length,
    min:   Math.min(...vals),
    max:   Math.max(...vals),
    first: vals[0],
    last:  vals[vals.length - 1],
  };
}

function TrendBadge({ pct }: { pct: number }) {
  if (Math.abs(pct) < 1) return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
      <Minus className="h-3 w-3" /> Stable
    </span>
  );
  const up = pct > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-medium px-1.5 py-0.5 rounded ${up ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400" : "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400"}`}>
      {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

function fmtTooltipLabel(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function CustomTooltip({ active, payload, label, formatValue }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-background border border-border rounded-lg shadow-lg px-3 py-2.5 text-xs min-w-[120px]">
      <p className="font-semibold text-foreground mb-1.5 border-b border-border pb-1">{fmtTooltipLabel(label)}</p>
      {payload.map((entry: any, i: number) => (
        <div key={i} className="flex items-center justify-between gap-3 mt-1">
          <span className="flex items-center gap-1.5 text-muted-foreground capitalize">
            <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: entry.color }} />
            {entry.name}
          </span>
          <span className="font-mono font-semibold text-foreground">
            {formatValue ? formatValue(entry.value) : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function AnalyticsChart({
  title,
  subtitle,
  data,
  dataKey,
  type = "area",
  color = "hsl(var(--chart-1))",
  isLoading,
  className,
  height = 260,
  formatValue,
  showAvgLine = true,
  coloredBars = false,
  coloredBarsThreshold,
  xAxisAngle,
  xTickFormatter,
}: AnalyticsChartProps) {
  if (isLoading) {
    return (
      <Card className={className}>
        <CardHeader className="pb-2">
          <Skeleton className="h-5 w-40 mb-1" />
          <div className="flex gap-4 mt-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-20" />
          </div>
        </CardHeader>
        <CardContent>
          <Skeleton className="w-full rounded-lg" style={{ height }} />
        </CardContent>
      </Card>
    );
  }

  if (data.length === 0) {
    return (
      <Card className={className}>
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold">{title}</CardTitle>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center text-muted-foreground gap-2" style={{ height }}>
            <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
              <Minus className="h-5 w-5" />
            </div>
            <p className="text-sm">No data available</p>
            <p className="text-xs">Data will appear once executions are recorded</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const stats = statOf(data, dataKey);
  const fmt = formatValue ?? ((v: number) => String(Math.round(v)));
  const trendPct = stats.first !== 0 ? ((stats.last - stats.first) / stats.first) * 100 : 0;

  const commonProps = {
    data,
    margin: { top: 12, right: 16, left: 4, bottom: xAxisAngle ? 68 : 0 },
  };

  // Format any date string → "Jan 15" style; fall back to raw string if unparseable
  const fmtAxisDate = (raw: string): string => {
    const d = new Date(raw);
    if (isNaN(d.getTime())) return raw;
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const xAxisProps = {
    dataKey: "date",
    tickLine: false,
    axisLine: false,
    tickMargin: xAxisAngle ? 4 : 8,
    fontSize: 11,
    tick: xAxisAngle
      ? { fill: "hsl(var(--muted-foreground))", angle: xAxisAngle, textAnchor: "end" as const }
      : { fill: "hsl(var(--muted-foreground))" },
    interval: 0 as const,
    minTickGap: xAxisAngle ? 4 : 58,
    tickFormatter: xTickFormatter ?? fmtAxisDate,
    height: xAxisAngle ? 70 : undefined,
  };

  const yAxisProps = {
    tickLine: false,
    axisLine: false,
    tickMargin: 8,
    fontSize: 11,
    tick: { fill: "hsl(var(--muted-foreground))" },
    tickFormatter: fmt,
    width: 56,
  };

  const gridProps = {
    strokeDasharray: "3 3",
    stroke: "hsl(var(--border))",
    vertical: false,
    strokeOpacity: 0.6,
  };

  const avgRefLine = showAvgLine ? (
    <ReferenceLine
      y={stats.avg}
      stroke="hsl(var(--muted-foreground))"
      strokeDasharray="4 4"
      strokeOpacity={0.5}
      label={{
        value: `Avg: ${fmt(stats.avg)}`,
        position: "insideTopRight",
        fontSize: 10,
        fill: "hsl(var(--muted-foreground))",
        dy: -4,
      }}
    />
  ) : null;

  const renderChart = () => {
    if (type === "bar") {
      return (
        <BarChart {...commonProps}>
          <CartesianGrid {...gridProps} />
          <XAxis {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <ChartTooltip content={<CustomTooltip formatValue={fmt} />} />
          {avgRefLine}
          <Bar dataKey={dataKey} radius={[3, 3, 0, 0]} maxBarSize={40} name={title}>
            {coloredBars
              ? data.map((d, i) => {
                  const val = Number(d[dataKey]);
                  const threshold = coloredBarsThreshold ?? stats.avg;
                  return (
                    <Cell
                      key={i}
                      fill={val >= threshold ? "hsl(142 71% 45%)" : "hsl(0 84% 60%)"}
                      fillOpacity={0.85}
                    />
                  );
                })
              : <Cell fill={color} fillOpacity={0.85} />}
          </Bar>
        </BarChart>
      );
    }

    if (type === "line") {
      return (
        <LineChart {...commonProps}>
          <CartesianGrid {...gridProps} />
          <XAxis {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <ChartTooltip content={<CustomTooltip formatValue={fmt} />} />
          {avgRefLine}
          <Line
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 5, fill: color, strokeWidth: 2, stroke: "#fff" }}
            name={title}
          />
        </LineChart>
      );
    }

    // area (default)
    const gradId = `grad-${dataKey}-${title.replace(/\s/g, "")}`;
    return (
      <AreaChart {...commonProps}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor={color} stopOpacity={0.25} />
            <stop offset="60%"  stopColor={color} stopOpacity={0.08} />
            <stop offset="100%" stopColor={color} stopOpacity={0}    />
          </linearGradient>
        </defs>
        <CartesianGrid {...gridProps} />
        <XAxis {...xAxisProps} />
        <YAxis {...yAxisProps} />
        <ChartTooltip content={<CustomTooltip formatValue={fmt} />} />
        {avgRefLine}
        <Area
          type="monotone"
          dataKey={dataKey}
          stroke={color}
          strokeWidth={2.5}
          fill={`url(#${gradId})`}
          activeDot={{ r: 5, fill: color, strokeWidth: 2, stroke: "#fff" }}
          name={title}
        />
      </AreaChart>
    );
  };

  return (
    <Card className={className}>
      <CardHeader className="pb-2 pt-5">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-base font-semibold leading-tight">{title}</CardTitle>
            {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
          </div>
          <TrendBadge pct={trendPct} />
        </div>
        {/* Stats row */}
        <div className="flex gap-5 mt-3 pt-3 border-t border-border/50">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Avg</p>
            <p className="text-sm font-bold tabular-nums mt-0.5">{fmt(stats.avg)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Min</p>
            <p className="text-sm font-bold tabular-nums mt-0.5 text-emerald-600">{fmt(stats.min)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Max</p>
            <p className="text-sm font-bold tabular-nums mt-0.5 text-red-600">{fmt(stats.max)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Latest</p>
            <p className="text-sm font-bold tabular-nums mt-0.5">{fmt(stats.last)}</p>
          </div>
          <div className="ml-auto text-right">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Points</p>
            <p className="text-sm font-bold tabular-nums mt-0.5">{data.length}</p>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-1 pb-4">
        <ChartContainer config={chartConfig} className="w-full" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            {renderChart()}
          </ResponsiveContainer>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
