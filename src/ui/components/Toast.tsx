import { useEffect, useState } from "react";
import { useToastStore, type ToastMessage } from "../state/toast.ts";

/** The page's only toast. It renders what the store holds, then dismisses itself. */
export function Toast() {
  const toast = useToastStore((state) => state.toast);
  const dismiss = useToastStore((state) => state.dismiss);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismiss, toast.ttl);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);

  if (!toast) return null;
  // Keyed by id so a replacement starts with an empty note field.
  return <ToastBody key={toast.id} toast={toast} dismiss={dismiss} />;
}

function ToastBody({ toast, dismiss }: { toast: ToastMessage; dismiss: () => void }) {
  const [note, setNote] = useState("");

  const undo = () => {
    dismiss();
    toast.undo?.();
  };

  const saveNote = () => {
    const text = note.trim();
    dismiss();
    if (text) void toast.note?.onSave(text);
  };

  return (
    <div className={"toast" + (toast.undo || toast.note ? "" : " notice-only")} role="status">
      <span>{toast.message}</span>
      {toast.undo && (
        <button type="button" onClick={undo}>
          Undo
        </button>
      )}
      {toast.note && (
        <>
          <input
            className="toast-note"
            type="text"
            placeholder={toast.note.placeholder}
            aria-label={toast.note.ariaLabel}
            value={note}
            autoFocus
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") saveNote();
            }}
          />
          <button type="button" onClick={saveNote}>
            {toast.note.label}
          </button>
        </>
      )}
    </div>
  );
}
