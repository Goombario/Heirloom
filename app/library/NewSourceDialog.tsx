'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { getDataClient } from '@/lib/data';
import { SourceFields, type SourceFormState, emptySourceForm } from '@/app/components/SourceFields';
import { Button, FormDialog } from '@/app/components/ui';
import { errorToastKey } from '@/lib/utils/data-error';
import { useErrorToast } from '@/app/components/useErrorToast';

/**
 * New source on desktop: a quick-add dialog over the Library, like Add person and
 * New family (#52). Saving opens the new source, where "Cite on…" is (#799). A
 * repository's "Add a source here" opens it with that repository picked (#1154).
 */
export function NewSourceDialog({ open, repository, treeId, onClose, onCreated }: {
    open: boolean;
    repository?: string;
    treeId: number | null;
    onClose: () => void;
    onCreated: (sourceId: number) => void;
}) {
    // A fresh form each time it opens.
    const [opened, setOpened] = useState(0);
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) setOpened((n) => n + 1);
    }
    if (!open) return null;
    return <Form key={opened} repository={repository} treeId={treeId} onClose={onClose} onCreated={onCreated} />;
}

function Form({ repository, treeId, onClose, onCreated }: {
    repository?: string;
    treeId: number | null;
    onClose: () => void;
    onCreated: (sourceId: number) => void;
}) {
    const t = useTranslations('library');
    const tc = useTranslations('common');
    const { redirectIfUnauthorized } = useErrorToast();
    const [initialForm] = useState<SourceFormState>(() => ({ ...emptySourceForm, RepositoryName: repository?.trim() ?? '' }));
    const [form, setForm] = useState<SourceFormState>(initialForm);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);

    async function save(e?: React.FormEvent) {
        e?.preventDefault();
        if (saving) return;
        if (!form.Title.trim()) {
            setError(t('title_required'));
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const client = await getDataClient();
            const created = await client.sources.create({
                Title: form.Title.trim(),
                Type: form.Type,
                Author: form.Author || null,
                RepositoryName: form.RepositoryName || null,
                CallNumber: form.CallNumber || null,
                Text: form.Text || null,
                PublicationInfo: form.PublicationInfo || null,
                Contents: form.Contents || null,
            }, treeId);
            onCreated(created.Id);
        } catch (err) {
            setSaving(false);
            if (redirectIfUnauthorized(err)) return;
            setError(tc(errorToastKey(err)));
        }
    }

    return (
        <FormDialog
            open
            onClose={onClose}
            title={t('add_source_title')}
            subtitle={t('add_source_desc')}
            dirty={dirty}
            busy={saving}
            footer={(requestClose) => <>
                <Button variant="ghost" onClick={requestClose} disabled={saving}>{t('cancel')}</Button>
                <Button type="submit" form="new-source-form" variant="primary" disabled={saving}>
                    {saving ? t('saving_source') : t('save_source')}
                </Button>
            </>}
        >
            {error && (
                <div role="alert" className="mb-3.5 rounded-card border border-error bg-error-bg px-3.5 py-3 text-sm text-error">
                    {error}
                </div>
            )}
            <form
                id="new-source-form"
                onSubmit={save}
                autoComplete="off"
                // Ctrl/⌘+S saves, as the old full-page form did.
                onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } }}
            >
                <SourceFields
                    value={form}
                    onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
                    disabled={saving}
                    treeId={treeId}
                />
                <div className="mt-2 text-meta text-text-muted">{t('post_save_note')}</div>
            </form>
        </FormDialog>
    );
}
