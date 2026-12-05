'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import ConfirmDialog from '@/app/components/ConfirmDialog';

/**
 * Asks before an inline editor throws away its edits (#428 F10), with the app's
 * own dialog and the same words as a phone sheet's discard prompt. `ask(discard)`
 * opens it; render `prompt` OUTSIDE the element that listens for Escape, so the
 * dialog's own Escape doesn't reach the editor and ask again. Leaving the page
 * keeps the browser's confirm (`UnsavedChangesProvider`): Next can't replay a
 * navigation after an async dialog.
 */
export function useDiscardPrompt() {
  const tc = useTranslations('common');
  const [pending, setPending] = useState<(() => void) | null>(null);
  const ask = useCallback((discard: () => void) => setPending(() => discard), []);
  const prompt = (
    <ConfirmDialog
      open={pending != null}
      variant="calm"
      tone="danger"
      title={tc('discard_changes_title')}
      body={tc('discard_changes_body')}
      confirmLabel={tc('discard_changes')}
      cancelLabel={tc('keep_editing')}
      onConfirm={() => { const discard = pending; setPending(null); discard?.(); }}
      onCancel={() => setPending(null)}
    />
  );
  return { ask, prompt };
}
