import { Badge } from "@/components/ui/badge";
import { CheckCircle, XCircle, AlertTriangle, Loader2, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

type Status = "success" | "failed" | "running" | "pending" | "degraded" | "healthy" | "not-started";

interface StatusBadgeProps {
  status: Status;
  className?: string;
  showIcon?: boolean;
}

const statusConfig: Record<Status, { 
  label: string; 
  icon: typeof CheckCircle; 
  className: string;
}> = {
  success: {
    label: "Success",
    icon: CheckCircle,
    className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  },
  healthy: {
    label: "Healthy",
    icon: CheckCircle,
    className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  },
  failed: {
    label: "Failed",
    icon: XCircle,
    className: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  },
  degraded: {
    label: "Degraded",
    icon: AlertTriangle,
    className: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  },
  running: {
    label: "Running",
    icon: Loader2,
    className: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
  },
  pending: {
    label: "Pending",
    icon: Clock,
    className: "bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20",
  },
  "not-started": {
    label: "Not Started",
    icon: Clock,
    className: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20",
  },
};

export function StatusBadge({ status, className, showIcon = true }: StatusBadgeProps) {
  const config = statusConfig[status] || statusConfig.pending;
  const Icon = config.icon;

  return (
    <Badge
      variant="outline"
      className={cn(
        "inline-flex items-center gap-1.5 font-medium no-default-hover-elevate",
        config.className,
        className
      )}
      data-testid={`badge-status-${status}`}
    >
      {showIcon && (
        <Icon 
          className={cn(
            "h-3 w-3",
            status === "running" && "animate-spin"
          )} 
        />
      )}
      {config.label}
    </Badge>
  );
}
