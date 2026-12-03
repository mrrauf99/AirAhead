import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export default function Dialog({
  title,
  onClose,
  children,
  open = true,
  id,
  className,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  open?: boolean;
  id?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Close before React removes the dialog so the browser can restore focus.
  useLayoutEffect(() => {
    if (!open) return;
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      id={id}
      className={className}
      aria-labelledby={titleId}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="inside">
        <div className="dialogTitle">
          <h2 id={titleId}>{title}</h2>
          <button aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
