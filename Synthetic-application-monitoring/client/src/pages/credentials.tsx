import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Plus, Trash2, Edit, Lock, Filter } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

interface Credential {
  id: string;
  name: string;
  value: string; // Always "***" from API
  type: "password" | "username" | "api_key" | "other" | "login_pair";
  description?: string;
  clientName?: string;
  projectName?: string;
  createdAt: string;
  updatedAt: string;
}

const ALL = "__all__";

export default function CredentialsPage() {
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCredential, setEditingCredential] = useState<Credential | null>(null);

  // Filter state
  const [filterClient, setFilterClient] = useState(ALL);
  const [filterProject, setFilterProject] = useState(ALL);

  // Form state
  const [formName, setFormName] = useState("");
  const [formValue, setFormValue] = useState("");
  const [formType, setFormType] = useState<"password" | "username" | "api_key" | "other">("password");
  const [formDescription, setFormDescription] = useState("");
  const [formClientName, setFormClientName] = useState("");
  const [formProjectName, setFormProjectName] = useState("");

  const { data: credentials = [], isLoading } = useQuery<Credential[]>({
    queryKey: ["/api/credentials"],
  });

  // Derive unique clients and projects from the full list
  const clientOptions = useMemo(() => {
    const set = new Set<string>();
    credentials.forEach((c) => { if (c.clientName) set.add(c.clientName); });
    return Array.from(set).sort();
  }, [credentials]);

  const projectOptions = useMemo(() => {
    const set = new Set<string>();
    credentials
      .filter((c) => filterClient === ALL || c.clientName === filterClient)
      .forEach((c) => { if (c.projectName) set.add(c.projectName); });
    return Array.from(set).sort();
  }, [credentials, filterClient]);

  // Apply client-side filters
  const filtered = useMemo(() => {
    return credentials.filter((c) => {
      if (filterClient !== ALL && c.clientName !== filterClient) return false;
      if (filterProject !== ALL && c.projectName !== filterProject) return false;
      return true;
    });
  }, [credentials, filterClient, filterProject]);

  const createCredentialMutation = useMutation({
    mutationFn: async (data: {
      name: string;
      value: string;
      type: string;
      description?: string;
      clientName?: string;
      projectName?: string;
    }) => {
      const response = await apiRequest("POST", "/api/credentials", data);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Credential created",
        description: "Credential has been securely stored in the vault.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/credentials"] });
      resetForm();
      setIsDialogOpen(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to create credential",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const updateCredentialMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<Credential> }) => {
      const response = await apiRequest("PATCH", `/api/credentials/${id}`, data);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Credential updated",
        description: "Credential has been updated.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/credentials"] });
      resetForm();
      setIsDialogOpen(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update credential",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const deleteCredentialMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/credentials/${id}`);
    },
    onSuccess: () => {
      toast({
        title: "Credential deleted",
        description: "Credential has been removed from the vault.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/credentials"] });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to delete credential",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const resetForm = () => {
    setFormName("");
    setFormValue("");
    setFormType("password");
    setFormDescription("");
    setFormClientName("");
    setFormProjectName("");
    setEditingCredential(null);
  };

  const handleOpenDialog = (credential?: Credential) => {
    if (credential) {
      setEditingCredential(credential);
      setFormName(credential.name);
      setFormValue(""); // Don't pre-fill password
      setFormType(credential.type === "login_pair" ? "password" : credential.type);
      setFormDescription(credential.description || "");
      setFormClientName(credential.clientName || "");
      setFormProjectName(credential.projectName || "");
    } else {
      resetForm();
    }
    setIsDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!formName.trim()) {
      toast({
        title: "Validation error",
        description: "Name is required.",
        variant: "destructive",
      });
      return;
    }

    if (!editingCredential && !formValue.trim()) {
      toast({
        title: "Validation error",
        description: "Value is required.",
        variant: "destructive",
      });
      return;
    }

    const clientName = formClientName.trim() || undefined;
    const projectName = formProjectName.trim() || undefined;

    if (editingCredential) {
      updateCredentialMutation.mutate({
        id: editingCredential.id,
        data: {
          name: formName.trim(),
          ...(formValue ? { value: formValue } : {}),
          type: formType,
          description: formDescription.trim() || undefined,
          clientName,
          projectName,
        },
      });
    } else {
      createCredentialMutation.mutate({
        name: formName.trim(),
        value: formValue,
        type: formType,
        description: formDescription.trim() || undefined,
        clientName,
        projectName,
      });
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case "password":
        return "bg-red-500/10 text-red-600 dark:text-red-400";
      case "username":
        return "bg-blue-500/10 text-blue-600 dark:text-blue-400";
      case "api_key":
        return "bg-purple-500/10 text-purple-600 dark:text-purple-400";
      case "login_pair":
        return "bg-orange-500/10 text-orange-600 dark:text-orange-400";
      default:
        return "bg-gray-500/10 text-gray-600 dark:text-gray-400";
    }
  };

  const hasActiveFilter = filterClient !== ALL || filterProject !== ALL;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2" data-testid="text-page-title">
            <Lock className="h-6 w-6" />
            Credentials Vault
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Securely store and manage passwords, API keys, and other sensitive credentials
          </p>
        </div>
        <Button onClick={() => handleOpenDialog()} data-testid="button-create-credential">
          <Plus className="h-4 w-4 mr-2" />
          Add Credential
        </Button>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <Filter className="h-4 w-4 text-muted-foreground shrink-0" />
        <Select
          value={filterClient}
          onValueChange={(v) => {
            setFilterClient(v);
            setFilterProject(ALL); // reset project when client changes
          }}
        >
          <SelectTrigger className="w-48" data-testid="select-filter-client">
            <SelectValue placeholder="All Clients" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All Clients</SelectItem>
            {clientOptions.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filterProject}
          onValueChange={setFilterProject}
          disabled={filterClient === ALL && projectOptions.length === 0}
        >
          <SelectTrigger className="w-48" data-testid="select-filter-project">
            <SelectValue placeholder="All Projects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All Projects</SelectItem>
            {projectOptions.map((p) => (
              <SelectItem key={p} value={p}>{p}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasActiveFilter && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { setFilterClient(ALL); setFilterProject(ALL); }}
          >
            Clear filters
          </Button>
        )}
        {hasActiveFilter && (
          <span className="text-sm text-muted-foreground">
            {filtered.length} of {credentials.length}
          </span>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Stored Credentials</CardTitle>
          <CardDescription>
            All credentials are encrypted and stored securely. Values are never exposed in the UI.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-4">
                <Lock className="h-6 w-6 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-medium mb-2">
                {hasActiveFilter ? "No credentials match your filters" : "No credentials yet"}
              </h3>
              <p className="text-sm text-muted-foreground mb-4 max-w-sm">
                {hasActiveFilter
                  ? "Try adjusting your client or project filter."
                  : "Store passwords and API keys securely. They will be encrypted and can be used in flow steps."}
              </p>
              {!hasActiveFilter && (
                <Button onClick={() => handleOpenDialog()} data-testid="button-create-first-credential">
                  Add Your First Credential
                </Button>
              )}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Project</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Value</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((cred) => (
                  <TableRow key={cred.id} data-testid={`row-credential-${cred.id}`}>
                    <TableCell className="font-medium">{cred.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {cred.clientName || <span className="text-muted-foreground/50">—</span>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {cred.projectName || <span className="text-muted-foreground/50">—</span>}
                    </TableCell>
                    <TableCell>
                      <Badge className={getTypeColor(cred.type)}>{cred.type}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-sm">
                      <span className="text-muted-foreground">••••••••</span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {cred.description || "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleOpenDialog(cred)}
                          data-testid={`button-edit-credential-${cred.id}`}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => deleteCredentialMutation.mutate(cred.id)}
                          data-testid={`button-delete-credential-${cred.id}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingCredential ? "Edit Credential" : "Add New Credential"}
            </DialogTitle>
            <DialogDescription>
              {editingCredential
                ? "Update the credential details. Leave value empty to keep current value."
                : "Store a new credential securely. The value will be encrypted."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="cred-client">Client</Label>
                <Input
                  id="cred-client"
                  value={formClientName}
                  onChange={(e) => setFormClientName(e.target.value)}
                  placeholder="e.g., Acme Corp"
                  data-testid="input-cred-client"
                />
              </div>
              <div>
                <Label htmlFor="cred-project">Project</Label>
                <Input
                  id="cred-project"
                  value={formProjectName}
                  onChange={(e) => setFormProjectName(e.target.value)}
                  placeholder="e.g., Web App"
                  data-testid="input-cred-project"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="cred-name">Name *</Label>
              <Input
                id="cred-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g., Production API Key"
                required
                data-testid="input-cred-name"
              />
            </div>
            <div>
              <Label htmlFor="cred-type">Type *</Label>
              <Select value={formType} onValueChange={(v: any) => setFormType(v)}>
                <SelectTrigger id="cred-type" data-testid="select-cred-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="password">Password</SelectItem>
                  <SelectItem value="username">Username</SelectItem>
                  <SelectItem value="api_key">API Key</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="cred-value">
                Value * {editingCredential && "(leave empty to keep current)"}
              </Label>
              <Input
                id="cred-value"
                type={formType === "password" ? "password" : "text"}
                value={formValue}
                onChange={(e) => setFormValue(e.target.value)}
                placeholder={formType === "password" ? "Enter password" : "Enter value"}
                required={!editingCredential}
                data-testid="input-cred-value"
              />
            </div>
            <div>
              <Label htmlFor="cred-description">Description</Label>
              <Textarea
                id="cred-description"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Optional description"
                rows={2}
                data-testid="textarea-cred-description"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsDialogOpen(false);
                  resetForm();
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createCredentialMutation.isPending || updateCredentialMutation.isPending}
                data-testid="button-save-credential"
              >
                {editingCredential ? "Update" : "Create"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
