import type { 
  Flow, 
  ApiFlowConfig, 
  ApiAssertion, 
  ApiAuthConfig, 
  ApiExecutionResult,
  StepResult,
  InsertStepResult 
} from "@shared/schema";
import { storage } from "./storage";
import { vault } from "./vault";

/**
 * API Synthetic Monitoring Execution Engine
 * 
 * Executes API flows using HTTP client instead of browser automation.
 * Supports authentication, assertions, and metrics collection.
 */
export class ApiRunner {
  
  /**
   * Execute an API flow
   */
  static async executeApiFlow(flow: Flow, executionId: string): Promise<StepResult> {
    if (flow.type !== "api" || !flow.apiConfig) {
      throw new Error("Flow is not an API flow or missing API configuration");
    }

    const startTime = Date.now();
    console.log(`[ApiRunner] Starting API flow execution: ${flow.name}`);

    try {
      const result = await this.executeApiRequest(flow.apiConfig, executionId);
      
      const stepResult: InsertStepResult = {
        executionId,
        stepId: "api_request",
        stepIndex: 0,
        action: "api_request",
        url: flow.apiConfig.url,
        requestMethod: flow.apiConfig.method,
        requestHeaders: flow.apiConfig.headers || {},
        requestBody: flow.apiConfig.body || null,
        responseHeaders: result.responseHeaders,
        responseBody: result.responseBody,
        responseSize: result.responseSize,
        status: result.status,
        responseTime: result.responseTime,
        httpStatus: result.httpStatus,
        error: result.error || null,
        assertionResults: result.assertionResults as any,
        completedAt: new Date(),
      };

      const savedResult = await storage.createStepResult(stepResult);
      console.log(`[ApiRunner] API flow completed: ${result.status} in ${result.responseTime}ms`);
      
      return savedResult;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`[ApiRunner] API flow failed:`, errorMessage);
      
      const stepResult: InsertStepResult = {
        executionId,
        stepId: "api_request",
        stepIndex: 0,
        action: "api_request",
        url: flow.apiConfig.url,
        requestMethod: flow.apiConfig.method,
        status: "failed",
        responseTime: Date.now() - startTime,
        error: errorMessage,
        completedAt: new Date(),
        assertionResults: [],
      };

      return await storage.createStepResult(stepResult);
    }
  }

  /**
   * Execute a single API request with authentication and assertions
   */
  private static async executeApiRequest(
    config: ApiFlowConfig, 
    executionId: string
  ): Promise<ApiExecutionResult> {
    const startTime = Date.now();
    
    // Prepare request headers
    const headers: Record<string, string> = {
      'User-Agent': 'SynthMon-API-Monitor/1.0',
      ...config.headers,
    };

    // Apply authentication
    if (config.auth) {
      await this.applyAuthentication(headers, config.auth);
    }

    // Prepare request options — default to 30s if timeout is 0 or missing
    const timeoutMs = config.timeout && config.timeout > 0 ? config.timeout : 30_000;
    const requestOptions: RequestInit = {
      method: config.method,
      headers,
      redirect: config.followRedirects ? 'follow' : 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    };

    // Add request body for non-GET requests
    if (config.body && !['GET', 'HEAD'].includes(config.method)) {
      requestOptions.body = config.body;
      
      // Set content-type if not already set
      if (!headers['Content-Type'] && !headers['content-type']) {
        try {
          JSON.parse(config.body);
          headers['Content-Type'] = 'application/json';
        } catch {
          headers['Content-Type'] = 'text/plain';
        }
      }
    }

    // Build URL with query parameters
    const url = new URL(config.url);
    if (config.queryParams) {
      Object.entries(config.queryParams).forEach(([key, value]) => {
        url.searchParams.set(key, value);
      });
    }

    let response: Response;
    let responseBody: string | undefined;
    let responseBodyTruncated = false;
    let responseSize = 0;

    // Transient error retry (network errors only — not 4xx/5xx)
    const MAX_RETRIES = 2;
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        response = await fetch(url.toString(), requestOptions);
        lastError = null;
        break; // success — exit retry loop
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        const isTransient =
          lastError.name === "TypeError" || // network failure
          lastError.message.includes("ECONNRESET") ||
          lastError.message.includes("ECONNREFUSED") ||
          lastError.message.includes("ETIMEDOUT") ||
          lastError.message.includes("fetch failed");
        if (!isTransient || attempt === MAX_RETRIES) break;
        console.warn(`[ApiRunner] Transient error on attempt ${attempt + 1}, retrying: ${lastError.message}`);
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt))); // exponential backoff
      }
    }

    if (lastError) {
      return {
        status: "failed",
        responseTime: Date.now() - startTime,
        httpStatus: 0,
        responseHeaders: {},
        responseSize: 0,
        assertionResults: [],
        error: `Request failed: ${lastError.message}`,
      };
    }

    try {
      // Read response body (limit size to prevent memory issues)
      const MAX_RESPONSE_SIZE = 1024 * 1024; // 1MB limit
      const responseText = await response!.text();
      responseSize = new Blob([responseText]).size;

      if (responseSize <= MAX_RESPONSE_SIZE) {
        responseBody = responseText;
      } else {
        responseBody = responseText.substring(0, MAX_RESPONSE_SIZE) + '\n\n[Response truncated — exceeded 1 MB limit]';
        responseBodyTruncated = true;
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return {
        status: "failed",
        responseTime: Date.now() - startTime,
        httpStatus: response!.status,
        responseHeaders: {},
        responseSize: 0,
        assertionResults: [],
        error: `Failed to read response body: ${errorMessage}`,
      };
    }

    const responseTime = Date.now() - startTime;

    // Convert Headers to plain object
    const responseHeaders: Record<string, string> = {};
    response!.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    // Evaluate assertions
    const assertionResults = await this.evaluateAssertions(
      config.assertions,
      response!,
      responseBody,
      responseTime
    );

    // Determine overall status
    const allAssertionsPassed = assertionResults.every(result => result.passed);
    const status = allAssertionsPassed ? "success" : "failed";

    return {
      status,
      responseTime,
      httpStatus: response!.status,
      responseHeaders,
            responseBody,
      responseSize,
            assertionResults: assertionResults as any,
      error: status === "failed" ? "One or more assertions failed" : undefined,
    };
  }

  /**
   * Apply authentication to request headers
   */
  private static async applyAuthentication(
    headers: Record<string, string>, 
    auth: ApiAuthConfig
  ): Promise<void> {
    switch (auth.type) {
      case "none":
        break;

      case "api_key":
        if (auth.credentialId) {
          const apiKey = await vault.getCredentialValue(auth.credentialId);
          if (!apiKey) {
            throw new Error(`API key credential ${auth.credentialId} not found`);
          }
          
          if (auth.apiKeyLocation === "header") {
            headers[auth.apiKeyName || "X-API-Key"] = apiKey;
          }
          // Query param API keys are handled in the URL building phase
        } else if (auth.apiKey) {
          if (auth.apiKeyLocation === "header") {
            headers[auth.apiKeyName || "X-API-Key"] = auth.apiKey;
          }
        }
        break;

      case "bearer":
        if (auth.credentialId) {
          const token = await vault.getCredentialValue(auth.credentialId);
          if (!token) {
            throw new Error(`Bearer token credential ${auth.credentialId} not found`);
          }
          headers["Authorization"] = `Bearer ${token}`;
        } else if (auth.bearerToken) {
          headers["Authorization"] = `Bearer ${auth.bearerToken}`;
        }
        break;

      case "basic":
        if (auth.credentialId) {
          const credentials = await vault.getCredentialValue(auth.credentialId);
          if (!credentials) {
            throw new Error(`Basic auth credential ${auth.credentialId} not found`);
          }
          // Assume credentials are stored as "username:password"
          const encoded = Buffer.from(credentials).toString('base64');
          headers["Authorization"] = `Basic ${encoded}`;
        } else if (auth.username && auth.password) {
          const credentials = `${auth.username}:${auth.password}`;
          const encoded = Buffer.from(credentials).toString('base64');
          headers["Authorization"] = `Basic ${encoded}`;
        }
        break;

      case "oauth2":
        // OAuth2 Client Credentials flow
        if (auth.clientId && auth.clientSecret && auth.tokenUrl) {
          const token = await this.getOAuth2Token(auth);
          headers["Authorization"] = `Bearer ${token}`;
        }
        break;

      default:
        throw new Error(`Unsupported authentication type: ${auth.type}`);
    }
  }

  /**
   * Get OAuth2 access token using client credentials flow
   */
  private static async getOAuth2Token(auth: ApiAuthConfig): Promise<string> {
    if (!auth.clientId || !auth.clientSecret || !auth.tokenUrl) {
      throw new Error("OAuth2 requires clientId, clientSecret, and tokenUrl");
    }

    const tokenRequest = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: auth.clientId,
      client_secret: auth.clientSecret,
    });

    if (auth.scope) {
      tokenRequest.set('scope', auth.scope);
    }

    const response = await fetch(auth.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: tokenRequest.toString(),
    });

    if (!response.ok) {
      throw new Error(`OAuth2 token request failed: ${response.status} ${response.statusText}`);
    }

    const tokenData = await response.json();
    
    if (!tokenData.access_token) {
      throw new Error("OAuth2 response missing access_token");
    }

    return tokenData.access_token;
  }

  /**
   * Evaluate API assertions against response
   */
  private static async evaluateAssertions(
    assertions: ApiAssertion[],
    response: Response,
    responseBody: string | undefined,
    responseTime: number
  ): Promise<{
    assertionId: string;
    type: string;
    passed: boolean;
    expected: any;
    actual: any;
    error?: string;
  }[]> {
    const results = [];

    for (const assertion of assertions) {
      try {
        const result = await this.evaluateAssertion(assertion, response, responseBody, responseTime);
        results.push(result);
      } catch (error) {
        results.push({
          assertionId: assertion.id,
          type: assertion.type,
          passed: false,
          expected: assertion.value,
          actual: null,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return results;
  }

  /**
   * Evaluate a single assertion
   */
  private static async evaluateAssertion(
    assertion: ApiAssertion,
    response: Response,
    responseBody: string | undefined,
    responseTime: number
  ): Promise<{
    assertionId: string;
    type: string;
    passed: boolean;
    expected: any;
    actual: any;
    error?: string;
  }> {
    let actual: any;
    let passed = false;

    switch (assertion.type) {
      case "status_code":
        actual = response.status;
        passed = this.compareValues(actual, assertion.operator, assertion.value);
        break;

      case "response_time":
        actual = responseTime;
        passed = this.compareValues(actual, assertion.operator, assertion.value);
        break;

      case "json_path":
        if (!responseBody) {
          throw new Error("No response body to evaluate JSON path");
        }
        if (!assertion.path) {
          throw new Error("JSON path assertion requires path");
        }
        
        try {
          const jsonData = JSON.parse(responseBody);
          actual = this.getJsonPathValue(jsonData, assertion.path);
          passed = this.compareValues(actual, assertion.operator, assertion.value);
        } catch (error) {
          throw new Error(`JSON parsing failed: ${error}`);
        }
        break;

      case "text_contains":
        actual = responseBody || "";
        passed = this.compareValues(actual, assertion.operator, assertion.value);
        break;

      case "header_exists":
        if (!assertion.path) {
          throw new Error("Header assertion requires path (header name)");
        }
        actual = response.headers.has(assertion.path);
        passed = this.compareValues(actual, assertion.operator, true);
        break;

      case "header_value":
        if (!assertion.path) {
          throw new Error("Header value assertion requires path (header name)");
        }
        actual = response.headers.get(assertion.path);
        passed = this.compareValues(actual, assertion.operator, assertion.value);
        break;

      default:
        throw new Error(`Unsupported assertion type: ${assertion.type}`);
    }

    return {
      assertionId: assertion.id,
      type: assertion.type,
      passed,
      expected: assertion.value,
      actual,
    };
  }

  /**
   * Compare values using assertion operators
   */
  private static compareValues(actual: any, operator: string, expected: any): boolean {
    switch (operator) {
      case "equals":
        return actual === expected;
      case "not_equals":
        return actual !== expected;
      case "less_than":
        return Number(actual) < Number(expected);
      case "greater_than":
        return Number(actual) > Number(expected);
      case "contains":
        return String(actual).includes(String(expected));
      case "not_contains":
        return !String(actual).includes(String(expected));
      case "exists":
        return actual !== null && actual !== undefined;
      case "not_exists":
        return actual === null || actual === undefined;
      default:
        throw new Error(`Unsupported operator: ${operator}`);
    }
  }

  /**
   * Extract value from JSON using simple path notation (e.g., "$.data.status")
   */
  private static getJsonPathValue(obj: any, path: string): any {
    // Simple JSON path implementation - supports basic dot notation
    // Remove leading $ if present
    const cleanPath = path.startsWith('$.') ? path.substring(2) : path.startsWith('$') ? path.substring(1) : path;
    
    if (!cleanPath) {
      return obj;
    }

    const parts = cleanPath.split('.');
    let current = obj;

    for (const part of parts) {
      if (current === null || current === undefined) {
        return undefined;
      }
      
      // Handle array indices [0], [1], etc.
      if (part.includes('[') && part.includes(']')) {
        const [key, indexStr] = part.split('[');
        const index = parseInt(indexStr.replace(']', ''), 10);
        
        if (key) {
          current = current[key];
        }
        
        if (Array.isArray(current) && !isNaN(index)) {
          current = current[index];
        }
      } else {
        current = current[part];
      }
    }

    return current;
  }
}