import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CheckCircle, XCircle, Clock, Globe, Eye, EyeOff } from "lucide-react";
import type { StepResult } from "@shared/schema";
import { useState } from "react";
import { cn } from "@/lib/utils";

interface ApiResponseViewerProps {
  stepResult: StepResult;
}

export function ApiResponseViewer({ stepResult }: ApiResponseViewerProps) {
  const [showResponseBody, setShowResponseBody] = useState(false);

  if (!stepResult.requestMethod) {
    return null; // Not an API step result
  }

  const getStatusBadgeVariant = (status: number) => {
    if (status >= 200 && status < 300) return "default";
    if (status >= 300 && status < 400) return "secondary";
    return "destructive";
  };

  const formatResponseTime = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatJson = (jsonString: string) => {
    try {
      return JSON.stringify(JSON.parse(jsonString), null, 2);
    } catch {
      return jsonString;
    }
  };

  return (
    <div className="space-y-4">
      {/* Request Summary */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <Globe className="h-5 w-5 text-blue-500" />
            API Request Summary
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-sm text-muted-foreground">Method</p>
              <Badge variant="outline" className="font-mono">
                {stepResult.requestMethod}
              </Badge>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Status</p>
              <Badge 
                variant={getStatusBadgeVariant(stepResult.httpStatus || 0)}
                className="font-mono"
              >
                {stepResult.httpStatus || 'N/A'}
              </Badge>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Response Time</p>
              <div className="flex items-center gap-1">
                <Clock className="h-4 w-4 text-muted-foreground" />
                <span className="font-mono text-sm">
                  {stepResult.responseTime ? formatResponseTime(stepResult.responseTime) : 'N/A'}
                </span>
              </div>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Response Size</p>
              <span className="font-mono text-sm">
                {stepResult.responseSize ? formatBytes(stepResult.responseSize) : 'N/A'}
              </span>
            </div>
          </div>

          <div>
            <p className="text-sm text-muted-foreground mb-2">URL</p>
            <code className="text-sm bg-muted px-2 py-1 rounded break-all">
              {stepResult.url}
            </code>
          </div>

          {stepResult.error && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
              <p className="text-sm font-medium text-destructive mb-1">Error</p>
              <p className="text-sm text-destructive">{stepResult.error}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Assertions */}
      {stepResult.assertionResults && stepResult.assertionResults.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Assertions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {stepResult.assertionResults.map((assertion, index) => (
                <div
                  key={index}
                  className={cn(
                    "flex items-center justify-between p-3 rounded-md border",
                    assertion.passed 
                      ? "bg-green-50 border-green-200" 
                      : "bg-red-50 border-red-200"
                  )}
                >
                  <div className="flex items-center gap-3">
                    {assertion.passed ? (
                      <CheckCircle className="h-5 w-5 text-green-600" />
                    ) : (
                      <XCircle className="h-5 w-5 text-red-600" />
                    )}
                    <div>
                      <p className="font-medium text-sm">
                        {assertion.type.replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Expected: {String(assertion.expected)} | 
                        Actual: {String(assertion.actual)}
                      </p>
                      {assertion.error && (
                        <p className="text-xs text-red-600 mt-1">{assertion.error}</p>
                      )}
                    </div>
                  </div>
                  <Badge variant={assertion.passed ? "default" : "destructive"}>
                    {assertion.passed ? "PASS" : "FAIL"}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Request/Response Details */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Request & Response Details</CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="headers" className="w-full">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="headers">Headers</TabsTrigger>
              <TabsTrigger value="request">Request</TabsTrigger>
              <TabsTrigger value="response">Response</TabsTrigger>
            </TabsList>

            <TabsContent value="headers" className="space-y-4">
              {stepResult.requestHeaders && Object.keys(stepResult.requestHeaders).length > 0 && (
                <div>
                  <h4 className="font-medium mb-2">Request Headers</h4>
                  <div className="space-y-1">
                    {Object.entries(stepResult.requestHeaders).map(([key, value]) => (
                      <div key={key} className="grid grid-cols-3 gap-2 text-sm">
                        <code className="text-muted-foreground">{key}:</code>
                        <code className="col-span-2 break-all">{value}</code>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {stepResult.responseHeaders && Object.keys(stepResult.responseHeaders).length > 0 && (
                <div>
                  <h4 className="font-medium mb-2">Response Headers</h4>
                  <div className="space-y-1">
                    {Object.entries(stepResult.responseHeaders).map(([key, value]) => (
                      <div key={key} className="grid grid-cols-3 gap-2 text-sm">
                        <code className="text-muted-foreground">{key}:</code>
                        <code className="col-span-2 break-all">{value}</code>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="request">
              {stepResult.requestBody ? (
                <div>
                  <h4 className="font-medium mb-2">Request Body</h4>
                  <pre className="text-sm bg-muted p-3 rounded-md overflow-auto max-h-96">
                    <code>{formatJson(stepResult.requestBody)}</code>
                  </pre>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No request body</p>
              )}
            </TabsContent>

            <TabsContent value="response">
              {stepResult.responseBody ? (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-medium">Response Body</h4>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowResponseBody(!showResponseBody)}
                    >
                      {showResponseBody ? (
                        <>
                          <EyeOff className="h-4 w-4 mr-1" />
                          Hide
                        </>
                      ) : (
                        <>
                          <Eye className="h-4 w-4 mr-1" />
                          Show
                        </>
                      )}
                    </Button>
                  </div>
                  {showResponseBody && (
                    <pre className="text-sm bg-muted p-3 rounded-md overflow-auto max-h-96">
                      <code>{formatJson(stepResult.responseBody)}</code>
                    </pre>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No response body</p>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}