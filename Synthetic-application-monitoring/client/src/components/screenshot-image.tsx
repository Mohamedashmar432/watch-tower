import { useState, useEffect } from "react";
import type { StepResult } from "@shared/schema";

interface ScreenshotImageProps {
  stepResult: StepResult;
  alt: string;
  className?: string;
  "data-testid"?: string;
}

interface SignedUrlResponse {
  signedUrl: string;
  metadata: {
    provider: "minio";
    bucket: string;
    key: string;
    contentType: string;
    size: number;
    createdAt: string;
  };
  expiresIn: number;
}

export function ScreenshotImage({ stepResult, alt, className, "data-testid": testId }: ScreenshotImageProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
        async function loadScreenshot() {
          // If we have a local screenshot path (main runner, local fallback), use it directly
          if (stepResult.screenshotPath) {
        setImageUrl(`/api/screenshots/${encodeURIComponent(stepResult.screenshotPath)}`);
        return;
      }

      // If we have MinIO metadata, get signed URL
      if (stepResult.screenshotMetadata) {
        setLoading(true);
        setError(null);
        
        try {
          const response = await fetch(
            `/api/screenshots/signed/${stepResult.executionId}/${stepResult.stepIndex}`
          );
          
          if (!response.ok) {
            throw new Error(`Failed to get signed URL: ${response.status}`);
          }
          
          const data: SignedUrlResponse = await response.json();
          setImageUrl(data.signedUrl);
        } catch (err) {
          console.error("Failed to load MinIO screenshot:", err);
          setError(err instanceof Error ? err.message : "Failed to load screenshot");
        } finally {
          setLoading(false);
        }
      }
    }

    loadScreenshot();
  }, [stepResult.screenshotPath, stepResult.screenshotMetadata, stepResult.executionId, stepResult.stepIndex]);

  // No screenshot available
  if (!stepResult.screenshotPath && !stepResult.screenshotMetadata) {
    return (
      <div className={`flex items-center justify-center text-muted-foreground ${className || ""}`}>
        No screenshot available
      </div>
    );
  }

  // Loading state for MinIO screenshots
  if (loading) {
    return (
      <div className={`flex items-center justify-center text-muted-foreground ${className || ""}`}>
        Loading screenshot...
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className={`flex items-center justify-center text-muted-foreground ${className || ""}`}>
        <div className="text-center">
          <div className="text-sm">Failed to load screenshot</div>
          <div className="text-xs text-muted-foreground/70">{error}</div>
        </div>
      </div>
    );
  }

  // Show image if we have a URL
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={alt}
        className={className}
        data-testid={testId}
        onError={() => {
          setError("Failed to load image");
          setImageUrl(null);
        }}
      />
    );
  }

  // Fallback
  return (
    <div className={`flex items-center justify-center text-muted-foreground ${className || ""}`}>
      No screenshot available
    </div>
  );
}