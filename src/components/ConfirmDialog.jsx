import React, { useEffect } from 'react';
import { X } from '@phosphor-icons/react';

export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'primary',
  confirmDisabled = false,
  busy = false,
  onConfirm,
  onClose,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const confirmStyles =
    confirmVariant === 'danger'
      ? 'bg-rose-600 text-white hover:bg-rose-500'
      : 'bg-[#6dd901] text-[#09090b] hover:bg-[#7ef00f]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gfd-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div className="rise-in w-full max-w-md rounded-t-[16px] border border-[#2f2f3b] bg-[#141419] p-5 shadow-2xl sm:rounded-[16px] sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="gfd-dialog-title" className="font-display text-2xl font-extrabold uppercase tracking-tight text-[#f5f5f0] sm:text-3xl">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[#2a2a33] text-[#a6a6b2] hover:border-[#424250] hover:text-[#f5f5f0]"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        {description && <p className="mt-2 text-sm leading-relaxed text-[#b4b4c0]">{description}</p>}
        {children && <div className="mt-4">{children}</div>}

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-[10px] border border-[#2f2f3b] bg-[#1a1a21] px-4 py-2.5 text-sm font-semibold text-[#f5f5f0] hover:border-[#464655] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={confirmDisabled || busy}
            className={`cursor-pointer rounded-[10px] px-5 py-2.5 text-sm font-bold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${confirmStyles}`}
          >
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
