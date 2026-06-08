import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, GripVertical, Globe, MousePointer, Type, Eye, Keyboard, Hand, Paperclip, Camera, ArrowRight, CheckSquare, Key } from "lucide-react";
import type { FlowStepDefinition, FlowStepAction } from "@shared/schema";
import { cn } from "@/lib/utils";

interface StepBuilderProps {
  steps: FlowStepDefinition[];
  onChange: (steps: FlowStepDefinition[]) => void;
}

const actionConfig: Record<FlowStepAction, { 
  label: string; 
  icon: typeof Globe;
  description: string;
  fields: ("url" | "selector" | "value" | "timeout")[];
}> = {
  goto: {
    label: "Navigate",
    icon: Globe,
    description: "Navigate to a URL",
    fields: ["url", "timeout"],
  },
  fill: {
    label: "Fill Input",
    icon: Type,
    description: "Fill text into an input field",
    fields: ["selector", "value", "timeout"],
  },
  click: {
    label: "Click",
    icon: MousePointer,
    description: "Click on an element",
    fields: ["selector", "timeout"],
  },
  type: {
    label: "Type Text",
    icon: Keyboard,
    description: "Type text into focused element",
    fields: ["value", "timeout"],
  },
  waitForSelector: {
    label: "Wait For",
    icon: Eye,
    description: "Wait for an element to appear",
    fields: ["selector", "timeout"],
  },
  hover: {
    label: "Hover",
    icon: Hand,
    description: "Hover over an element",
    fields: ["selector", "timeout"],
  },
  select: {
    label: "Select",
    icon: CheckSquare,
    description: "Select option from dropdown",
    fields: ["selector", "value", "timeout"],
  },
  press: {
    label: "Press Key",
    icon: Keyboard,
    description: "Press a keyboard key",
    fields: ["value", "timeout"],
  },
  uploadFile: {
    label: "Upload File",
    icon: Paperclip,
    description: "Upload file to input",
    fields: ["selector", "value", "timeout"],
  },
  screenshot: {
    label: "Screenshot",
    icon: Camera,
    description: "Take a screenshot",
    fields: ["timeout"],
  },
  waitForNavigation: {
    label: "Wait Navigation",
    icon: ArrowRight,
    description: "Wait for navigation to complete",
    fields: ["timeout"],
  },
  use_credentials: {
    label: "Use Credentials",
    icon: Key,
    description: "Fill login form with stored credentials",
    fields: ["timeout"],
  },
};

function generateStepId(): string {
  return `step_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

export function StepBuilder({ steps, onChange }: StepBuilderProps) {
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const addStep = () => {
    const newStep: FlowStepDefinition = {
      id: generateStepId(),
      action: "goto",
      url: "",
      timeout: 30000,
    };
    onChange([...steps, newStep]);
  };

  const removeStep = (index: number) => {
    onChange(steps.filter((_, i) => i !== index));
  };

  const updateStep = (index: number, updates: Partial<FlowStepDefinition>) => {
    const newSteps = [...steps];
    newSteps[index] = { ...newSteps[index], ...updates };
    onChange(newSteps);
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const newSteps = [...steps];
    const [draggedStep] = newSteps.splice(draggedIndex, 1);
    newSteps.splice(index, 0, draggedStep);
    onChange(newSteps);
    setDraggedIndex(index);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  return (
    <div className="space-y-4">
      {steps.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <div className="flex flex-col items-center justify-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-4">
                <Plus className="h-6 w-6 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-medium mb-2">No steps yet</h3>
              <p className="text-sm text-muted-foreground mb-4 max-w-sm">
                Add steps to define the user flow. Steps will be executed in order.
              </p>
              <Button onClick={addStep} data-testid="button-add-first-step">
                Add First Step
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {steps.map((step, index) => {
            const config = actionConfig[step.action];
            const Icon = config.icon;

            return (
              <Card
                key={step.id}
                draggable
                onDragStart={() => handleDragStart(index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDragEnd={handleDragEnd}
                className={cn(
                  "transition-opacity",
                  draggedIndex === index && "opacity-50"
                )}
                data-testid={`card-step-${index}`}
              >
                <CardHeader className="py-3 px-4 flex flex-row items-center gap-3">
                  <button
                    type="button"
                    className="cursor-grab active:cursor-grabbing text-muted-foreground"
                    aria-label="Drag to reorder"
                  >
                    <GripVertical className="h-4 w-4" />
                  </button>
                  <div className="flex h-7 w-7 items-center justify-center rounded bg-primary/10 text-primary shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <CardTitle className="text-sm font-medium">
                      Step {index + 1}: {config.label}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">{config.description}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeStep(index)}
                    className="text-muted-foreground hover:text-destructive"
                    data-testid={`button-remove-step-${index}`}
                    aria-label={`Remove step ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </CardHeader>
                <CardContent className="px-4 pb-4 pt-0">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label htmlFor={`action-${index}`} className="text-xs">
                        Action Type
                      </Label>
                      <Select
                        value={step.action}
                        onValueChange={(value: FlowStepAction) => {
                          const newConfig = actionConfig[value];
                          const updates: Partial<FlowStepDefinition> = { 
                            action: value,
                            selector: undefined,
                            value: undefined,
                            url: undefined,
                          };
                          if (newConfig.fields.includes("url")) {
                            updates.url = "";
                          }
                          if (newConfig.fields.includes("selector")) {
                            updates.selector = "";
                          }
                          updateStep(index, updates);
                        }}
                      >
                        <SelectTrigger 
                          id={`action-${index}`}
                          data-testid={`select-action-${index}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(actionConfig) as FlowStepAction[]).map((action) => (
                            <SelectItem key={action} value={action}>
                              {actionConfig[action].label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {config.fields.includes("url") && (
                      <div className="sm:col-span-2">
                        <Label htmlFor={`url-${index}`} className="text-xs">
                          URL
                        </Label>
                        <Input
                          id={`url-${index}`}
                          type="url"
                          placeholder="https://example.com"
                          value={step.url || ""}
                          onChange={(e) => updateStep(index, { url: e.target.value })}
                          className="font-mono text-sm"
                          data-testid={`input-url-${index}`}
                        />
                      </div>
                    )}

                    {config.fields.includes("selector") && (
                      <div className={config.fields.includes("value") ? "" : "sm:col-span-2"}>
                        <Label htmlFor={`selector-${index}`} className="text-xs">
                          CSS Selector
                        </Label>
                        <Input
                          id={`selector-${index}`}
                          placeholder='#login-button, .form-input, [data-testid="submit"]'
                          value={step.selector || ""}
                          onChange={(e) => updateStep(index, { selector: e.target.value })}
                          className="font-mono text-sm"
                          data-testid={`input-selector-${index}`}
                        />
                      </div>
                    )}

                    {config.fields.includes("value") && (
                      <div>
                        <Label htmlFor={`value-${index}`} className="text-xs">
                          Value {step.credentialId && <span className="text-muted-foreground">(from vault)</span>}
                        </Label>
                        <Input
                          id={`value-${index}`}
                          type={step.credentialId ? "password" : "text"}
                          placeholder={step.credentialId ? "••••••••" : "Text to enter"}
                          value={step.credentialId ? "••••••••" : (step.value || "")}
                          onChange={(e) => {
                            if (!step.credentialId) {
                              updateStep(index, { value: e.target.value });
                            }
                          }}
                          disabled={!!step.credentialId}
                          data-testid={`input-value-${index}`}
                        />
                        {step.credentialId && (
                          <p className="text-xs text-muted-foreground mt-1">
                            This value is stored securely in the credentials vault
                          </p>
                        )}
                      </div>
                    )}

                    {/* Special fields for use_credentials action */}
                    {step.action === "use_credentials" && (
                      <>
                        <div className="sm:col-span-2">
                          <Label htmlFor={`credential-name-${index}`} className="text-xs">
                            Credential Name
                          </Label>
                          <Input
                            id={`credential-name-${index}`}
                            placeholder="Login credentials for this site"
                            value={step.credentialName || ""}
                            onChange={(e) => updateStep(index, { credentialName: e.target.value })}
                            data-testid={`input-credential-name-${index}`}
                            disabled
                          />
                          <p className="text-xs text-muted-foreground mt-1">
                            This step uses stored login credentials from the vault
                          </p>
                        </div>
                        <div>
                          <Label htmlFor={`username-selector-${index}`} className="text-xs">
                            Username Field Selector
                          </Label>
                          <Input
                            id={`username-selector-${index}`}
                            placeholder='input[name="username"], #email'
                            value={step.usernameSelector || ""}
                            onChange={(e) => updateStep(index, { usernameSelector: e.target.value })}
                            className="font-mono text-sm"
                            data-testid={`input-username-selector-${index}`}
                          />
                        </div>
                        <div>
                          <Label htmlFor={`password-selector-${index}`} className="text-xs">
                            Password Field Selector
                          </Label>
                          <Input
                            id={`password-selector-${index}`}
                            placeholder='input[type="password"], #password'
                            value={step.passwordSelector || ""}
                            onChange={(e) => updateStep(index, { passwordSelector: e.target.value })}
                            className="font-mono text-sm"
                            data-testid={`input-password-selector-${index}`}
                          />
                        </div>
                      </>
                    )}

                    {config.fields.includes("timeout") && (
                      <div>
                        <Label htmlFor={`timeout-${index}`} className="text-xs">
                          Timeout (ms)
                        </Label>
                        <Input
                          id={`timeout-${index}`}
                          type="number"
                          placeholder="30000"
                          value={step.timeout || ""}
                          onChange={(e) => updateStep(index, { timeout: parseInt(e.target.value) || undefined })}
                          className="font-mono"
                          data-testid={`input-timeout-${index}`}
                        />
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {steps.length > 0 && (
        <Button
          type="button"
          variant="outline"
          onClick={addStep}
          className="w-full"
          data-testid="button-add-step"
        >
          <Plus className="h-4 w-4 mr-2" />
          Add Step
        </Button>
      )}
    </div>
  );
}
