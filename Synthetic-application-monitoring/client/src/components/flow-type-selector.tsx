import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Monitor, Globe, ArrowRight } from "lucide-react";
import type { FlowType } from "@shared/schema";
import { cn } from "@/lib/utils";

interface FlowTypeSelectorProps {
  selectedType: FlowType | null;
  onSelect: (type: FlowType) => void;
  onContinue: () => void;
}

export function FlowTypeSelector({ selectedType, onSelect, onContinue }: FlowTypeSelectorProps) {
  return (
    <div className="space-y-6">
      <div className="text-center">
        <h2 className="text-2xl font-semibold mb-2">Choose Flow Type</h2>
        <p className="text-muted-foreground">
          Select the type of synthetic monitoring flow you want to create
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 max-w-4xl mx-auto">
        <Card 
          className={cn(
            "cursor-pointer transition-all hover:shadow-md",
            selectedType === "application" && "ring-2 ring-primary"
          )}
          onClick={() => onSelect("application")}
        >
          <CardHeader className="text-center pb-4">
            <div className="flex justify-center mb-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600">
                <Monitor className="h-8 w-8" />
              </div>
            </div>
            <CardTitle className="text-xl">Application Flow</CardTitle>
            <CardDescription className="text-base">
              Browser-based end-to-end testing
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
                Real browser automation (Playwright)
              </li>
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
                User interactions (clicks, forms, navigation)
              </li>
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
                Screenshots and visual validation
              </li>
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
                Multi-step user journeys
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card 
          className={cn(
            "cursor-pointer transition-all hover:shadow-md",
            selectedType === "api" && "ring-2 ring-primary"
          )}
          onClick={() => onSelect("api")}
        >
          <CardHeader className="text-center pb-4">
            <div className="flex justify-center mb-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-100 text-blue-600">
                <Globe className="h-8 w-8" />
              </div>
            </div>
            <CardTitle className="text-xl">API Flow</CardTitle>
            <CardDescription className="text-base">
              HTTP API endpoint monitoring
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                HTTP requests (GET, POST, PUT, etc.)
              </li>
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                Response validation and assertions
              </li>
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                Authentication support
              </li>
              <li className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                Fast, lightweight monitoring
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      {selectedType && (
        <div className="flex justify-center">
          <Button onClick={onContinue} size="lg" className="min-w-32">
            Continue
            <ArrowRight className="h-4 w-4 ml-2" />
          </Button>
        </div>
      )}
    </div>
  );
}