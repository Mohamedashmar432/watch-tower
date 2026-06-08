import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import {
    LayoutDashboard,
  Workflow,
  BarChart3,
  Plus,
  Activity,
  Lock,
  Timer,
  Monitor,
  Chrome,
  Database,
  ChevronDown,
  ChevronRight,
  Settings,
  Globe,
  Cpu,
} from "lucide-react";

interface NavSection {
  title: string;
  icon: React.ElementType;
  items: { title: string; url: string; icon: React.ElementType }[];
}

const navSections: NavSection[] = [
  {
    title: "Dashboard",
    icon: LayoutDashboard,
    items: [
      { title: "Overview", url: "/", icon: LayoutDashboard },
      { title: "Analytics", url: "/analytics", icon: BarChart3 },
    ],
  },
  {
    title: "Monitoring",
    icon: Activity,
    items: [
      { title: "Synthetic Monitors", url: "/flows", icon: Workflow },
      { title: "API Monitors", url: "/api-monitors", icon: Globe },
      { title: "Batch Monitors", url: "/batch-monitors", icon: Timer },
      { title: "SQL Job Monitors", url: "/sql-jobs", icon: Database },
      { title: "Watcher Devices", url: "/watcher/devices", icon: Monitor },
    ],
  },
  {
    title: "Settings",
    icon: Settings,
    items: [
            { title: "Platform Settings", url: "/settings", icon: Settings },
      { title: "Worker Management", url: "/workers", icon: Cpu },
      { title: "Credentials", url: "/credentials", icon: Lock },
      { title: "Extension", url: "/extension", icon: Chrome },
    ],
  },
];

export function AppSidebar() {
  const [location] = useLocation();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  function toggleSection(title: string) {
    setCollapsed((prev) => ({ ...prev, [title]: !prev[title] }));
  }

  function isActive(url: string) {
    if (url === "/") return location === "/";
    return location.startsWith(url);
  }

  function sectionHasActive(section: NavSection) {
    return section.items.some((item) => isActive(item.url));
  }

  return (
    <Sidebar>
      <SidebarHeader className="p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Activity className="h-5 w-5" />
          </div>
          <div className="flex flex-col">
            <span className="text-base font-semibold" data-testid="text-app-name">
              Watch Tower
            </span>
            <span className="text-xs text-muted-foreground">
              Synthetic Monitoring
            </span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarSeparator />

      <SidebarContent>
        {navSections.map((section) => {
          const isOpen = !collapsed[section.title];
          const hasActive = sectionHasActive(section);

          return (
            <SidebarGroup key={section.title}>
              <button
                onClick={() => toggleSection(section.title)}
                className={`flex items-center justify-between w-full px-2 py-1.5 text-xs font-semibold uppercase tracking-wider rounded-md transition-colors ${
                  hasActive
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <div className="flex items-center gap-2">
                  <section.icon className="h-3.5 w-3.5" />
                  <span>{section.title}</span>
                </div>
                {isOpen ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>

              {isOpen && (
                <SidebarGroupContent>
                  <SidebarMenu>
                    {section.items.map((item) => {
                      const active = isActive(item.url);
                      return (
                        <SidebarMenuItem key={item.title}>
                          <SidebarMenuButton asChild isActive={active}>
                            <Link
                              href={item.url}
                              data-testid={`link-nav-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
                            >
                              <item.icon className="h-4 w-4" />
                              <span>{item.title}</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              )}
            </SidebarGroup>
          );
        })}

        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupLabel>Quick Actions</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild>
                  <Link href="/flows/new" data-testid="link-new-flow">
                    <Plus className="h-4 w-4" />
                    <span>New Synthetic Monitor</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild>
                  <Link href="/batch-monitors/new" data-testid="link-new-batch">
                    <Timer className="h-4 w-4" />
                    <span>New Batch Monitor</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="p-4">
        <div className="text-xs text-muted-foreground">
          Watch Tower v2.0
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
