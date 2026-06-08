import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import FlowsPage from "@/pages/flows";
import FlowDetailPage from "@/pages/flow-detail";
import FlowFormPage from "@/pages/flow-form";
import AnalyticsPage from "@/pages/analytics";
import CredentialsPage from "@/pages/credentials";
import BatchMonitorsPage from "@/pages/batch-monitors";
import BatchMonitorFormPage from "@/pages/batch-monitor-form";
import BatchMonitorDetailPage from "@/pages/batch-monitor-detail";
import WatcherDevicesPage from "@/pages/watcher-devices";
import WatcherDeviceDetailPage from "@/pages/watcher-device-detail";
import WatcherCliDocsPage from "@/pages/watcher-cli-docs";
import ExtensionGuidePage from "@/pages/extension-guide";
import SqlJobMonitorsPage from "@/pages/sql-job-monitors";
import ApiMonitorsPage from "@/pages/api-monitors";
import SqlJobMonitorFormPage from "@/pages/sql-job-monitor-form";
import SqlJobMonitorDetailPage from "@/pages/sql-job-monitor-detail";
import SettingsPage from "@/pages/settings";
import WorkerManagementPage from "@/pages/worker-management";
import { ErrorBoundary } from "@/components/error-boundary";
import { ClientProvider } from "@/contexts/ClientContext";
import { ClientSelector } from "@/components/client-selector";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/flows" component={FlowsPage} />
      <Route path="/api-monitors" component={ApiMonitorsPage} />
      <Route path="/flows/new" component={FlowFormPage} />
      <Route path="/flows/:id" component={FlowDetailPage} />
      <Route path="/flows/:id/edit" component={FlowFormPage} />
      <Route path="/analytics" component={AnalyticsPage} />
      <Route path="/credentials" component={CredentialsPage} />
      {/* Batch monitors — /new and /:id/edit BEFORE /:id */}
      <Route path="/batch-monitors" component={BatchMonitorsPage} />
      <Route path="/batch-monitors/new" component={BatchMonitorFormPage} />
      <Route path="/batch-monitors/:id/edit" component={BatchMonitorFormPage} />
      <Route path="/batch-monitors/:id" component={BatchMonitorDetailPage} />
      {/* SQL Job Monitors — /new and /:id/edit BEFORE /:id */}
      <Route path="/sql-jobs" component={SqlJobMonitorsPage} />
      <Route path="/sql-jobs/new" component={SqlJobMonitorFormPage} />
      <Route path="/sql-jobs/:id/edit" component={SqlJobMonitorFormPage} />
      <Route path="/sql-jobs/:id" component={SqlJobMonitorDetailPage} />
      {/* Watcher — /docs before /:deviceId to avoid conflict */}
      <Route path="/watcher/devices" component={WatcherDevicesPage} />
      <Route path="/watcher/docs" component={WatcherCliDocsPage} />
      <Route path="/watcher/devices/:deviceId" component={WatcherDeviceDetailPage} />
      <Route path="/extension" component={ExtensionGuidePage} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/workers" component={WorkerManagementPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  const sidebarStyle = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <QueryClientProvider client={queryClient}>
      <ClientProvider>
        <TooltipProvider>
          <SidebarProvider style={sidebarStyle as React.CSSProperties}>
            <div className="flex h-screen w-full">
              <AppSidebar />
              <SidebarInset>
                <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b px-4">
                  <SidebarTrigger data-testid="button-sidebar-toggle" />
                  <div className="flex items-center gap-3">
                    <ClientSelector />
                    <ThemeToggle />
                  </div>
                </header>
                <main className="flex-1 overflow-auto">
                  <ErrorBoundary>
                    <Router />
                  </ErrorBoundary>
                </main>
              </SidebarInset>
            </div>
          </SidebarProvider>
          <Toaster />
        </TooltipProvider>
      </ClientProvider>
    </QueryClientProvider>
  );
}

export default App;
