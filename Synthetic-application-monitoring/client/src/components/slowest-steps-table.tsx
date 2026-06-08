import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

interface SlowestStep {
  stepId: string;
  action: string;
  selector?: string;
  averageResponseTime: number;
  executionCount: number;
  failureRate: number;
}

interface SlowestStepsTableProps {
  steps: SlowestStep[];
  isLoading?: boolean;
}

export function SlowestStepsTable({ steps, isLoading }: SlowestStepsTableProps) {
  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-lg font-semibold">Performance Bottlenecks</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-5 w-32 flex-1" />
                <Skeleton className="h-5 w-20" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (steps.length === 0) {
    return (
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-lg font-semibold">Performance Bottlenecks</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <p className="text-sm text-muted-foreground">
              No step data available yet. Run some flows to see performance metrics.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="text-lg font-semibold flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-500" />
          Performance Bottlenecks
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs font-semibold uppercase tracking-wider">
                Action
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider">
                Selector
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-right">
                Avg Time
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-right">
                Runs
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wider text-right">
                Failure Rate
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {steps.map((step, index) => (
              <TableRow 
                key={step.stepId}
                className={cn(index % 2 === 1 && "bg-muted/30")}
                data-testid={`row-slowest-step-${index}`}
              >
                <TableCell>
                  <Badge variant="outline" className="font-mono text-xs">
                    {step.action}
                  </Badge>
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground max-w-xs truncate">
                  {step.selector || "-"}
                </TableCell>
                <TableCell className="text-right">
                  <span 
                    className={cn(
                      "font-mono text-sm font-medium",
                      step.averageResponseTime > 2000 
                        ? "text-red-600 dark:text-red-400"
                        : step.averageResponseTime > 1000
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-emerald-600 dark:text-emerald-400"
                    )}
                  >
                    {step.averageResponseTime.toFixed(0)}ms
                  </span>
                </TableCell>
                <TableCell className="text-right font-mono text-sm">
                  {step.executionCount}
                </TableCell>
                <TableCell className="text-right">
                  <span 
                    className={cn(
                      "font-mono text-sm",
                      step.failureRate > 20 
                        ? "text-red-600 dark:text-red-400"
                        : step.failureRate > 5
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-muted-foreground"
                    )}
                  >
                    {step.failureRate.toFixed(1)}%
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
