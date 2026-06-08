import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Building2, ChevronDown, X } from "lucide-react";
import { useClientContext } from "@/contexts/ClientContext";

interface ClientRecord {
  id: string;
  name: string;
  logoUrl?: string;
}

function ClientAvatar({ name, logoUrl }: { name: string; logoUrl?: string }) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={name}
        className="h-4 w-4 rounded-full object-cover border border-border shrink-0"
        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
      />
    );
  }
  return (
    <div className="h-4 w-4 rounded-full bg-primary/15 text-primary text-[9px] font-bold flex items-center justify-center shrink-0 select-none">
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function ClientSelector() {
  const { selectedClients, setSelectedClients, isAllClients } = useClientContext();
  const [open, setOpen] = useState(false);

  const { data: clients = [] } = useQuery<ClientRecord[]>({
    queryKey: ["/api/clients"],
    staleTime: 30_000,
  });

  if (clients.length === 0) return null;

  function toggleClient(name: string) {
    if (selectedClients.includes(name)) {
      setSelectedClients(selectedClients.filter((c) => c !== name));
    } else {
      setSelectedClients([...selectedClients, name]);
    }
  }

  // ── Trigger label ─────────────────────────────────────────────────────────
  let triggerContent: React.ReactNode;
  if (isAllClients) {
    triggerContent = <span className="text-muted-foreground text-xs">All Clients</span>;
  } else if (selectedClients.length === 1) {
    const c = clients.find((c) => c.name === selectedClients[0]);
    triggerContent = (
      <span className="flex items-center gap-1.5 min-w-0">
        {c && <ClientAvatar name={c.name} logoUrl={c.logoUrl} />}
        <span className="truncate text-xs">{selectedClients[0]}</span>
      </span>
    );
  } else {
    triggerContent = (
      <span className="flex items-center gap-1.5 text-xs">
        <span className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-primary text-primary-foreground text-[9px] font-bold shrink-0">
          {selectedClients.length}
        </span>
        <span>Clients selected</span>
      </span>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 border-dashed gap-1.5 min-w-[148px] max-w-[220px] justify-between px-3"
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="min-w-0 flex-1">{triggerContent}</span>
          </div>
          <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0 opacity-70" />
        </Button>
      </PopoverTrigger>

      <PopoverContent className="w-52 p-0 shadow-lg" align="end" sideOffset={6}>
        <div className="p-2 space-y-0.5">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-2 py-1">
            Filter by Client
          </p>

          {/* All Clients */}
          <button
            className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-xs transition-colors ${
              isAllClients ? "bg-primary/8 text-foreground" : "hover:bg-muted/60 text-muted-foreground"
            }`}
            onClick={() => setSelectedClients([])}
          >
            <div className={`h-3.5 w-3.5 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${
              isAllClients ? "border-primary bg-primary" : "border-muted-foreground/30"
            }`}>
              {isAllClients && (
                <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                  <path d="M1.5 4l2 2 3-3" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </div>
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium">All Clients</span>
          </button>

          {clients.length > 0 && <Separator className="my-1" />}

          {/* Client list */}
          <div className="max-h-52 overflow-y-auto space-y-0.5 pr-0.5">
            {clients.map((c) => {
              const checked = selectedClients.includes(c.name);
              return (
                <button
                  key={c.id}
                  className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-xs transition-colors text-left ${
                    checked ? "bg-primary/8 text-foreground" : "hover:bg-muted/60"
                  }`}
                  onClick={() => toggleClient(c.name)}
                >
                  <Checkbox
                    checked={checked}
                    className="h-3.5 w-3.5 shrink-0 pointer-events-none"
                    tabIndex={-1}
                  />
                  <ClientAvatar name={c.name} logoUrl={c.logoUrl} />
                  <span className="truncate flex-1">{c.name}</span>
                </button>
              );
            })}
          </div>

          {/* Clear selection */}
          {!isAllClients && (
            <>
              <Separator className="my-1" />
              <button
                className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                onClick={() => setSelectedClients([])}
              >
                <X className="h-3 w-3 shrink-0" />
                Clear selection
              </button>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
