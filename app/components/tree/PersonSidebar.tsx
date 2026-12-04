'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { X } from '@/lib/icons';
import { InlineDataError } from '@/app/components/ui';
import ConfirmDialog from '@/app/components/ConfirmDialog';
import { useFocusTrap } from '@/app/hooks/useFocusTrap';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { useTreePersonEditor } from './person-sidebar/useTreePersonEditor';
import { SidebarContent } from './person-sidebar/SidebarContent';

interface PersonSidebarProps {
  personId: number;
  onClose: () => void;
  onFocusPerson: (id: number) => void;
  onDataChanged?: () => void;
  /** "How is … related to…" (#256): desktop panel only. */
  onRelate?: (id: number) => void;
  /** Bumped by the tree's Quick edit (#257) to put focus in the first name. */
  focusNameKey?: number;
  /** The second button's words when it doesn't mean Focus here (the fan chart's "Centre the fan here", #376). */
  focusLabel?: string;
  /** A line about the person for the fan's current view (#394), above the panel's content. */
  note?: React.ReactNode;
}

export default function PersonSidebar({ personId, onClose, onFocusPerson, onDataChanged, onRelate, focusNameKey, focusLabel, note }: PersonSidebarProps) {
  const t = useTranslations('treeSidebar');
  const tCommon = useTranslations('common');
  const editor = useTreePersonEditor({ personId, onClose, onDataChanged });
  const {
    person,
    loading,
    loadError,
    retryLoad,
    mediaError,
    retryMedia,
    visible,
    isMobile,
    showLoadingOverlay,
    handleClose,
    displayName,
    closePrompt,
    saving,
  } = editor;
  // Only the mobile bottom sheet is truly modal (it has a backdrop). The desktop
  // panel is a non-modal side editor — the tree behind it stays interactive — so
  // it gets dialog semantics + Escape but no focus trap / aria-modal.
  const trapRef = useFocusTrap<HTMLDivElement>(isMobile);
  // lg and up: the v1.1 person panel (#71), with its close button in the navy head.
  const panel = !useIsMobile('lg') && !isMobile;

  // Escape closes the sidebar, asking first when there are edits (#255). An Escape
  // that closes something open first (a dropdown, the pin popover, a menu, or a
  // dialog over the tree) closes only that; the next one closes the sidebar. The
  // check runs in the capture phase, before those widgets have closed themselves.
  const escapeTaken = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onKeyCapture(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      const target = e.target instanceof Element ? e.target : null;
      // A modal over the tree traps focus, so the key comes from inside it.
      const modal = target?.closest('[aria-modal="true"], [role="alertdialog"]');
      const modalOver = modal != null && modal !== trapRef.current;
      escapeTaken.current = modalOver
        || target?.closest('[aria-expanded="true"]') != null
        || (trapRef.current ?? panelRef.current)?.querySelector('[aria-expanded="true"]') != null;
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || escapeTaken.current) return;
      handleClose();
    }
    window.addEventListener('keydown', onKeyCapture, true);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKeyCapture, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [handleClose, trapRef]);

  const prompt = (
    <ConfirmDialog
      open={closePrompt}
      variant="calm"
      elevated
      title={t('close_prompt_title')}
      body={t('close_prompt_body', { name: displayName })}
      cancelLabel={tCommon('keep_editing')}
      secondaryLabel={t('discard')}
      onSecondary={editor.handlePromptDiscard}
      confirmLabel={tCommon('save')}
      busy={saving}
      onConfirm={editor.handlePromptSave}
      onCancel={editor.handlePromptKeepEditing}
    />
  );

  // A failed person read can leave the previously loaded form mounted while the
  // sidebar reports the current error. Do not let the delayed loading veil cover
  // the retry action (the hook intentionally keeps the stale form non-editable).
  const loadingOverlay = showLoadingOverlay && !loadError && (
    <div className="backdrop-blur-xs" style={{ position: 'absolute', inset: 0, zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, var(--color-card) 70%, transparent)' }}>
      <span className="muted text-sm">{tCommon('loading')}</span>
    </div>
  );

  const notFoundMsg = (
    <div className="p-6 text-center text-text-secondary">{t('person_not_found')}</div>
  );

  const body = !person && loading ? null : !person && !loading && loadError ? (
    <div className="p-5">
      <InlineDataError message={loadError} retryLabel={tCommon('retry')} onRetry={retryLoad} />
    </div>
  ) : !person && !loading ? notFoundMsg : (
    <>
      {loadError && (
        <div className="p-5 pb-0">
          <InlineDataError message={loadError} retryLabel={tCommon('retry')} onRetry={retryLoad} />
        </div>
      )}
      {mediaError && (
        <div className="p-5 pb-0">
          <InlineDataError message={mediaError} retryLabel={tCommon('retry')} onRetry={retryMedia} />
        </div>
      )}
      <SidebarContent note={note} editor={editor} personId={personId} onFocusPerson={onFocusPerson} onRelate={panel ? onRelate : undefined} panel={panel} onClose={panel ? handleClose : undefined} focusNameKey={focusNameKey} focusLabel={focusLabel} />
    </>
  );

  if (isMobile) {
    return (
      <>
        {/* Backdrop */}
        <div
          className={`fixed inset-0 bg-black/40 z-40 transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'}`}
          onClick={handleClose}
        />
        {/* Bottom sheet */}
        <div
          ref={trapRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={displayName}
          className={`fixed bottom-0 left-0 right-0 z-50 bg-card shadow-2xl rounded-t-2xl overflow-hidden outline-none transition-transform duration-300 ease-in-out ${
            visible ? 'translate-y-0' : 'translate-y-full'
          }`}
          style={{ maxHeight: '82vh' }}
        >
          {/* Drag handle */}
          <div className="flex justify-center pt-3 pb-1">
            <div className="w-10 h-1 rounded-full bg-border" />
          </div>
          {/* Close button */}
          <button onClick={handleClose} className="absolute top-3 right-3 btn-close z-30" aria-label={tCommon('close')} title={tCommon('close')}>
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="relative overflow-y-auto" style={{ maxHeight: 'calc(82vh - 36px)' }}>
            {loadingOverlay}
            {body}
          </div>
        </div>
        {prompt}
      </>
    );
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={displayName}
      className={`absolute top-0 right-0 h-full z-40 bg-card shadow-xl border-l border-border overflow-y-auto transition-transform duration-300 ease-in-out ${
        visible ? 'translate-x-0' : 'translate-x-full'
      }`}
      // Shared with the canvas panel offset (.tree-canvas in globals.css) so the
      // two cannot drift — the panels slide clear by exactly this width.
      style={{ width: 'var(--tree-sidebar-w)' }}
    >
      {/* Close button (the v1.1 panel draws its own, in the navy head) */}
      {!(panel && person) && (
        <button onClick={handleClose} className="absolute top-3 left-3 btn-close z-30" aria-label={tCommon('close')} title={tCommon('close')}>
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      )}
      {loadingOverlay}
      {body}
      {prompt}
    </div>
  );
}
