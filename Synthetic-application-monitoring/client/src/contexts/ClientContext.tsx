import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

const STORAGE_KEY = "synthmon_selected_clients_v2";

interface ClientContextValue {
  /** Array of selected client names. Empty array = "All Clients". */
  selectedClients: string[];
  setSelectedClients: (clients: string[]) => void;
  /** Returns true if the given clientName passes the current filter. */
  matchesClientFilter: (clientName: string | undefined) => boolean;
  /** True when no specific clients are selected (show all). */
  isAllClients: boolean;
  /** Legacy: "all" or the single selected name (for API query compat). */
  selectedClient: string;
}

const ClientContext = createContext<ClientContextValue>({
  selectedClients: [],
  setSelectedClients: () => {},
  matchesClientFilter: () => true,
  isAllClients: true,
  selectedClient: "all",
});

export function ClientProvider({ children }: { children: ReactNode }) {
  const [selectedClients, setSelectedClientsState] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) return JSON.parse(stored) as string[];
      // Migrate from old single-value storage
      const legacy = localStorage.getItem("synthmon_selected_client");
      if (legacy && legacy !== "all") return [legacy];
    } catch {}
    return [];
  });

  const setSelectedClients = useCallback((clients: string[]) => {
    setSelectedClientsState(clients);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clients));
    } catch {}
  }, []);

  const isAllClients = selectedClients.length === 0;

  const matchesClientFilter = useCallback(
    (clientName: string | undefined): boolean => {
      if (isAllClients) return true;
      return selectedClients.includes(clientName || "Default Client");
    },
    [isAllClients, selectedClients]
  );

  // Legacy compat: "all" when 0 or multiple clients, single name when exactly 1
  const selectedClient =
    selectedClients.length === 1 ? selectedClients[0] : "all";

  return (
    <ClientContext.Provider
      value={{ selectedClients, setSelectedClients, matchesClientFilter, isAllClients, selectedClient }}
    >
      {children}
    </ClientContext.Provider>
  );
}

export function useClientContext() {
  return useContext(ClientContext);
}
