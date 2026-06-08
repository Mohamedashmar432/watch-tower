import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Trash2, AlertTriangle } from "lucide-react";

interface DeleteFlowDialogProps {
  open: boolean;
  flowName: string;
  onCancel: () => void;
  onConfirm: (deleteData: boolean) => void;
  isDeleting?: boolean;
}

export function DeleteFlowDialog({
  open,
  flowName,
  onCancel,
  onConfirm,
  isDeleting = false,
}: DeleteFlowDialogProps) {
  const [deleteData, setDeleteData] = useState(true);

  const handleConfirm = () => {
    onConfirm(deleteData);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onCancel(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            Delete flow?
          </DialogTitle>
          <DialogDescription className="pt-1">
            <span className="font-medium text-foreground">"{flowName}"</span> will be permanently
            removed. This action cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 my-2">
          <Checkbox
            id="delete-data"
            checked={deleteData}
            onCheckedChange={(checked) => setDeleteData(!!checked)}
            className="mt-0.5"
          />
          <div className="grid gap-1">
            <label
              htmlFor="delete-data"
              className="text-sm font-medium leading-none cursor-pointer select-none"
            >
              Delete all screenshots and execution history
            </label>
            <p className="text-xs text-muted-foreground">
              Removes all step screenshots (local and MinIO) and execution records associated with
              this flow.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={onCancel} disabled={isDeleting}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            disabled={isDeleting}
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {isDeleting ? "Deleting…" : "Delete Flow"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
