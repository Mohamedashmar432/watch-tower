import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import { Switch } from "@/components/ui/switch";
import { Plus, Trash2, Eye, EyeOff } from "lucide-react";
import type { 
  ApiFlowConfig, 
  ApiMethod, 
  ApiAuthType, 
  ApiAssertion, 
  ApiAssertionType, 
  ApiAssertionOperator,
  ApiAuthConfig
} from "@shared/schema";
import { cn } from "@/lib/utils";

interface ApiFlowEditorProps {
  config: ApiFlowConfig | undefined;
  onChange: (config: ApiFlowConfig) => void;
}

function generateAssertionId(): string {
  return `assertion_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

const defaultConfig: ApiFlowConfig = {
  method: "GET",
  url: "",
  timeout: 30000,
  retries: 0,
  followRedirects: true,
  validateSsl: true,
  assertions: [],
};

const assertionTypeConfig: Record<ApiAssertionType, {
  label: string;
  description: string;
  operators: ApiAssertionOperator[];
  requiresPath?: boolean;
  requiresValue?: boolean;
}> = {
  status_code: {
    label: "Status Code",
    description: "Check HTTP response status code",
    operators: ["equals", "not_equals", "less_than", "greater_than"],
    requiresValue: true,
  },
  response_time: {
    label: "Response Time",
    description: "Check response time in milliseconds",
    operators: ["less_than", "greater_than"],
    requiresValue: true,
  },
  json_path: {
    label: "JSON Path",
    description: "Extract and validate JSON response data",
    operators: ["equals", "not_equals", "contains", "not_contains", "exists", "not_exists"],
    requiresPath: true,
    requiresValue: true,
  },
  text_contains: {
    label: "Text Contains",
    description: "Check if response body contains text",
    operators: ["contains", "not_contains"],
    requiresValue: true,
  },
  header_exists: {
    label: "Header Exists",
    description: "Check if response header exists",
    operators: ["exists", "not_exists"],
    requiresPath: true,
  },
  header_value: {
    label: "Header Value",
    description: "Check response header value",
    operators: ["equals", "not_equals", "contains", "not_contains"],
    requiresPath: true,
    requiresValue: true,
  },
};

export function ApiFlowEditor({ config, onChange }: ApiFlowEditorProps) {
  const [showAuthDetails, setShowAuthDetails] = useState(false);
  const currentConfig = config || defaultConfig;

  const updateConfig = (updates: Partial<ApiFlowConfig>) => {
    onChange({ ...currentConfig, ...updates });
  };

  const updateAuth = (updates: Partial<ApiAuthConfig>) => {
    updateConfig({
      auth: { 
        type: "none", // Default type
        ...currentConfig.auth, 
        ...updates 
      }
    });
  };

  const addHeader = () => {
    const headers = currentConfig.headers || {};
    headers[`Header-${Object.keys(headers).length + 1}`] = "";
    updateConfig({ headers });
  };

  const updateHeader = (oldKey: string, newKey: string, value: string) => {
    const headers = { ...currentConfig.headers };
    if (oldKey !== newKey) {
      delete headers[oldKey];
    }
    headers[newKey] = value;
    updateConfig({ headers });
  };

  const removeHeader = (key: string) => {
    const headers = { ...currentConfig.headers };
    delete headers[key];
    updateConfig({ headers });
  };

  const addQueryParam = () => {
    const queryParams = currentConfig.queryParams || {};
    queryParams[`param${Object.keys(queryParams).length + 1}`] = "";
    updateConfig({ queryParams });
  };

  const updateQueryParam = (oldKey: string, newKey: string, value: string) => {
    const queryParams = { ...currentConfig.queryParams };
    if (oldKey !== newKey) {
      delete queryParams[oldKey];
    }
    queryParams[newKey] = value;
    updateConfig({ queryParams });
  };

  const removeQueryParam = (key: string) => {
    const queryParams = { ...currentConfig.queryParams };
    delete queryParams[key];
    updateConfig({ queryParams });
  };

  const addAssertion = () => {
    const newAssertion: ApiAssertion = {
      id: generateAssertionId(),
      type: "status_code",
      operator: "equals",
      value: 200,
    };
    updateConfig({
      assertions: [...currentConfig.assertions, newAssertion]
    });
  };

  const updateAssertion = (index: number, updates: Partial<ApiAssertion>) => {
    const assertions = [...currentConfig.assertions];
    assertions[index] = { ...assertions[index], ...updates };
    updateConfig({ assertions });
  };

  const removeAssertion = (index: number) => {
    const assertions = currentConfig.assertions.filter((_, i) => i !== index);
    updateConfig({ assertions });
  };

  return (
    <div className="space-y-6">
      {/* Basic Configuration */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Request Configuration</CardTitle>
          <CardDescription>
            Configure the HTTP request details
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="method">HTTP Method</Label>
              <Select
                value={currentConfig.method}
                onValueChange={(value: ApiMethod) => updateConfig({ method: value })}
              >
                <SelectTrigger id="method" data-testid="select-method">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="GET">GET</SelectItem>
                  <SelectItem value="POST">POST</SelectItem>
                  <SelectItem value="PUT">PUT</SelectItem>
                  <SelectItem value="PATCH">PATCH</SelectItem>
                  <SelectItem value="DELETE">DELETE</SelectItem>
                  <SelectItem value="HEAD">HEAD</SelectItem>
                  <SelectItem value="OPTIONS">OPTIONS</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="url">Request URL *</Label>
              <Input
                id="url"
                type="url"
                placeholder="https://api.example.com/endpoint"
                value={currentConfig.url}
                onChange={(e) => updateConfig({ url: e.target.value })}
                className="font-mono text-sm"
                data-testid="input-url"
                required
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="timeout">Timeout (ms)</Label>
              <Input
                id="timeout"
                type="number"
                min={1000}
                max={300000}
                value={currentConfig.timeout}
                onChange={(e) => updateConfig({ timeout: parseInt(e.target.value) || 30000 })}
                className="font-mono"
                data-testid="input-timeout"
              />
            </div>
            <div>
              <Label htmlFor="retries">Retry Count</Label>
              <Input
                id="retries"
                type="number"
                min={0}
                max={5}
                value={currentConfig.retries}
                onChange={(e) => updateConfig({ retries: parseInt(e.target.value) || 0 })}
                className="font-mono"
                data-testid="input-retries"
              />
            </div>
            <div className="flex flex-col gap-3 pt-6">
              <div className="flex items-center gap-2">
                <Switch
                  id="followRedirects"
                  checked={currentConfig.followRedirects}
                  onCheckedChange={(checked) => updateConfig({ followRedirects: checked })}
                  data-testid="switch-follow-redirects"
                />
                <Label htmlFor="followRedirects" className="text-sm">Follow redirects</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="validateSsl"
                  checked={currentConfig.validateSsl}
                  onCheckedChange={(checked) => updateConfig({ validateSsl: checked })}
                  data-testid="switch-validate-ssl"
                />
                <Label htmlFor="validateSsl" className="text-sm">Validate SSL</Label>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Headers */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Headers</CardTitle>
          <CardDescription>
            Add custom HTTP headers to the request
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {Object.entries(currentConfig.headers || {}).map(([key, value]) => (
            <div key={key} className="flex gap-2">
              <Input
                placeholder="Header name"
                value={key}
                onChange={(e) => updateHeader(key, e.target.value, value)}
                className="flex-1"
              />
              <Input
                placeholder="Header value"
                value={value}
                onChange={(e) => updateHeader(key, key, e.target.value)}
                className="flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeHeader(key)}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={addHeader}
            className="w-full"
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Header
          </Button>
        </CardContent>
      </Card>

      {/* Query Parameters */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Query Parameters</CardTitle>
          <CardDescription>
            Add query parameters to the request URL
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {Object.entries(currentConfig.queryParams || {}).map(([key, value]) => (
            <div key={key} className="flex gap-2">
              <Input
                placeholder="Parameter name"
                value={key}
                onChange={(e) => updateQueryParam(key, e.target.value, value)}
                className="flex-1"
              />
              <Input
                placeholder="Parameter value"
                value={value}
                onChange={(e) => updateQueryParam(key, key, e.target.value)}
                className="flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeQueryParam(key)}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={addQueryParam}
            className="w-full"
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Query Parameter
          </Button>
        </CardContent>
      </Card>

      {/* Request Body */}
      {!["GET", "HEAD"].includes(currentConfig.method) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Request Body</CardTitle>
            <CardDescription>
              Configure the request body for {currentConfig.method} requests
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Textarea
              placeholder='{"key": "value"}'
              value={currentConfig.body || ""}
              onChange={(e) => updateConfig({ body: e.target.value })}
              className="font-mono text-sm min-h-32"
              data-testid="textarea-body"
            />
            <p className="text-xs text-muted-foreground mt-2">
              Enter JSON, XML, or plain text. Content-Type header will be set automatically if not specified.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Authentication */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            Authentication
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setShowAuthDetails(!showAuthDetails)}
              className="h-6 w-6"
            >
              {showAuthDetails ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </CardTitle>
          <CardDescription>
            Configure authentication for the API request
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="authType">Authentication Type</Label>
            <Select
              value={currentConfig.auth?.type || "none"}
              onValueChange={(value: ApiAuthType) => updateAuth({ type: value })}
            >
              <SelectTrigger id="authType" data-testid="select-auth-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No Authentication</SelectItem>
                <SelectItem value="api_key">API Key</SelectItem>
                <SelectItem value="bearer">Bearer Token</SelectItem>
                <SelectItem value="basic">Basic Auth</SelectItem>
                <SelectItem value="oauth2">OAuth 2.0</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {currentConfig.auth?.type === "api_key" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="apiKeyLocation">Location</Label>
                <Select
                  value={currentConfig.auth.apiKeyLocation || "header"}
                  onValueChange={(value: "header" | "query") => updateAuth({ apiKeyLocation: value })}
                >
                  <SelectTrigger id="apiKeyLocation">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="header">Header</SelectItem>
                    <SelectItem value="query">Query Parameter</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="apiKeyName">Key Name</Label>
                <Input
                  id="apiKeyName"
                  placeholder="X-API-Key"
                  value={currentConfig.auth.apiKeyName || ""}
                  onChange={(e) => updateAuth({ apiKeyName: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="apiKey">API Key Value</Label>
                <Input
                  id="apiKey"
                  type={showAuthDetails ? "text" : "password"}
                  placeholder="Enter API key"
                  value={currentConfig.auth.apiKey || ""}
                  onChange={(e) => updateAuth({ apiKey: e.target.value })}
                />
              </div>
            </div>
          )}

          {currentConfig.auth?.type === "bearer" && (
            <div>
              <Label htmlFor="bearerToken">Bearer Token</Label>
              <Input
                id="bearerToken"
                type={showAuthDetails ? "text" : "password"}
                placeholder="Enter bearer token"
                value={currentConfig.auth.bearerToken || ""}
                onChange={(e) => updateAuth({ bearerToken: e.target.value })}
              />
            </div>
          )}

          {currentConfig.auth?.type === "basic" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  placeholder="Username"
                  value={currentConfig.auth.username || ""}
                  onChange={(e) => updateAuth({ username: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type={showAuthDetails ? "text" : "password"}
                  placeholder="Password"
                  value={currentConfig.auth.password || ""}
                  onChange={(e) => updateAuth({ password: e.target.value })}
                />
              </div>
            </div>
          )}

          {currentConfig.auth?.type === "oauth2" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="clientId">Client ID</Label>
                <Input
                  id="clientId"
                  placeholder="OAuth2 Client ID"
                  value={currentConfig.auth.clientId || ""}
                  onChange={(e) => updateAuth({ clientId: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="clientSecret">Client Secret</Label>
                <Input
                  id="clientSecret"
                  type={showAuthDetails ? "text" : "password"}
                  placeholder="OAuth2 Client Secret"
                  value={currentConfig.auth.clientSecret || ""}
                  onChange={(e) => updateAuth({ clientSecret: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="tokenUrl">Token URL</Label>
                <Input
                  id="tokenUrl"
                  type="url"
                  placeholder="https://auth.example.com/oauth/token"
                  value={currentConfig.auth.tokenUrl || ""}
                  onChange={(e) => updateAuth({ tokenUrl: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="scope">Scope (optional)</Label>
                <Input
                  id="scope"
                  placeholder="read write"
                  value={currentConfig.auth.scope || ""}
                  onChange={(e) => updateAuth({ scope: e.target.value })}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Assertions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Assertions</CardTitle>
          <CardDescription>
            Define validation rules for the API response
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {currentConfig.assertions.map((assertion, index) => {
            const config = assertionTypeConfig[assertion.type];
            return (
              <Card key={assertion.id} className="p-4">
                <div className="flex items-center justify-between mb-4">
                  <h4 className="font-medium">Assertion {index + 1}</h4>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeAssertion(index)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label>Assertion Type</Label>
                    <Select
                      value={assertion.type}
                      onValueChange={(value: ApiAssertionType) => {
                        const newConfig = assertionTypeConfig[value];
                        updateAssertion(index, {
                          type: value,
                          operator: newConfig.operators[0],
                          path: newConfig.requiresPath ? "" : undefined,
                          value: newConfig.requiresValue ? "" : undefined,
                        });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(assertionTypeConfig).map(([key, config]) => (
                          <SelectItem key={key} value={key}>
                            {config.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">
                      {config.description}
                    </p>
                  </div>

                  <div>
                    <Label>Operator</Label>
                    <Select
                      value={assertion.operator}
                      onValueChange={(value: ApiAssertionOperator) => updateAssertion(index, { operator: value })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {config.operators.map((op) => (
                          <SelectItem key={op} value={op}>
                            {op.replace(/_/g, " ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {config.requiresPath && (
                    <div>
                      <Label>Path</Label>
                      <Input
                        placeholder={assertion.type === "json_path" ? "$.data.status" : "Content-Type"}
                        value={assertion.path || ""}
                        onChange={(e) => updateAssertion(index, { path: e.target.value })}
                        className="font-mono text-sm"
                      />
                    </div>
                  )}

                  {config.requiresValue && !["exists", "not_exists"].includes(assertion.operator) && (
                    <div>
                      <Label>Expected Value</Label>
                      <Input
                        placeholder="Expected value"
                        value={assertion.value?.toString() || ""}
                        onChange={(e) => {
                          let value: string | number | boolean = e.target.value;
                          // Try to parse as number for numeric assertions
                          if (assertion.type === "status_code" || assertion.type === "response_time") {
                            const num = parseInt(e.target.value);
                            if (!isNaN(num)) value = num;
                          }
                          updateAssertion(index, { value });
                        }}
                        className="font-mono text-sm"
                      />
                    </div>
                  )}
                </div>
              </Card>
            );
          })}

          <Button
            type="button"
            variant="outline"
            onClick={addAssertion}
            className="w-full"
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Assertion
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}