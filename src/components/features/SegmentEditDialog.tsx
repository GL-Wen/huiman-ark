import React from 'react';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';

export type SegmentEditDraft = { title: string; raw: string };

type SegmentEditDialogProps = {
  cut: string;
  initialTitle: string;
  initialRaw: string;
  onSave: (draft: SegmentEditDraft) => void;
  onClose: () => void;
};

export const SegmentEditDialog: React.FC<SegmentEditDialogProps> = ({ cut, initialTitle, initialRaw, onSave, onClose }) => {
  const t = useTranslations('StoryBoard');
  const [title, setTitle] = React.useState(initialTitle);
  const [raw, setRaw] = React.useState(initialRaw);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const isDirty = title !== initialTitle || raw !== initialRaw;
  const canSave = Boolean(raw.trim());

  // Closing with unsaved changes asks first, so a stray Esc or backdrop click never loses an edit.
  const requestClose = React.useCallback(() => {
    if (isDirty && !window.confirm(t('discardEditConfirm'))) return;
    onClose();
  }, [isDirty, onClose, t]);

  const save = React.useCallback(() => {
    if (!canSave) return;
    onSave({ title, raw });
  }, [canSave, onSave, raw, title]);

  React.useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      requestClose();
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input, textarea'));
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="segment-edit-title"
        onKeyDown={handleKeyDown}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <h3 id="segment-edit-title" className="text-base font-bold text-gray-800">
            {t('editDialogTitle')}
            <span className="ml-2 font-mono text-xs font-normal text-gray-400">{cut}</span>
          </h3>
          <button type="button" onClick={requestClose} className="p-1 text-gray-400 hover:text-gray-600" aria-label={t('cancel')}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          <div>
            <label htmlFor="segment-edit-title-input" className="mb-1.5 block text-sm font-medium text-gray-700">{t('editTitleLabel')}</label>
            <input
              id="segment-edit-title-input"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('editTitlePlaceholder')}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-400"
            />
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <label htmlFor="segment-edit-content" className="text-sm font-medium text-gray-700">{t('editContentLabel')}</label>
              <span className="text-xs text-gray-400">{t('editCharCount', { count: raw.length })}</span>
            </div>
            <textarea
              id="segment-edit-content"
              ref={textareaRef}
              value={raw}
              onChange={(event) => setRaw(event.target.value)}
              placeholder={t('editContentPlaceholder')}
              className="min-h-[45vh] w-full flex-1 resize-y rounded-lg border border-gray-300 p-3 font-mono text-[13px] leading-6 text-gray-800 focus:outline-none focus:ring-1 focus:ring-indigo-400"
            />
            <p className="mt-1.5 text-xs leading-5 text-gray-500">{t('editContentHint')}</p>
            {!canSave && <p className="mt-1 text-xs text-red-500" role="alert">{t('editContentRequired')}</p>}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-3">
          <span className="hidden text-xs text-gray-400 sm:inline">{t('editShortcutHint')}</span>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={requestClose} className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50">
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!canSave}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
