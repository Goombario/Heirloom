'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, FormDialog, fieldClass } from '@/app/components/ui';

/**
 * Settle a lead: asks what was concluded before it locks. The note is optional;
 * when given it goes in the journal under the lead, after the "Settled lead" line.
 */
export function SettleLeadDialog({ question, onSettle, onClose }: {
    question: string;
    onSettle: (note: string | null) => Promise<boolean>;
    onClose: () => void;
}) {
    const t = useTranslations('caseResearch');
    const tc = useTranslations('common');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);

    const save = async () => {
        setBusy(true);
        const ok = await onSettle(note.trim() || null);
        setBusy(false);
        if (ok) onClose();
    };

    return (
        <FormDialog
            open
            onClose={onClose}
            title={t('settle_lead_title')}
            subtitle={question}
            dirty={note.trim() !== ''}
            busy={busy}
            footer={(requestClose) => (
                <>
                    <Button variant="outline" onClick={requestClose} disabled={busy}>{tc('cancel')}</Button>
                    <Button onClick={() => { void save(); }} disabled={busy}>{t('settle_lead')}</Button>
                </>
            )}
        >
            <div className="grid gap-2">
                <label className="grid gap-1.5 text-sm text-text-secondary">
                    {t('settle_note')}
                    <textarea rows={3} value={note} maxLength={10000} onChange={(e) => setNote(e.target.value)}
                        placeholder={t('settle_note_placeholder')}
                        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } }}
                        className={`${fieldClass()} resize-y`} />
                </label>
                <p className="m-0 text-meta text-text-muted">{t('settle_note_hint')}</p>
            </div>
        </FormDialog>
    );
}
