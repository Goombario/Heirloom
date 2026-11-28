'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FamilyType } from '@/lib/db/schema';
import { Button, FieldLabel, FormDialog, SegmentedControl } from '@/app/components/ui';

const TYPES: FamilyType[] = ['Marriage', 'Civil union', 'Common-law', 'Other', 'Unknown'];

/**
 * ⋯ › Edit family (#119, G6): the family's type, and only that. When and where it
 * started is edited on the Marriage row, the partners in the rail, and how it ended
 * on the timeline. A dialog, as Edit person is (#49): the old in-place hero editor
 * opened below the portrait with its actions at the far edge of the page (#311).
 */
export function FamilyTypeDialog({ open, type, onSave, onClose }: {
  open: boolean;
  type: FamilyType;
  onSave: (type: FamilyType) => Promise<boolean>;
  onClose: () => void;
}) {
  // A fresh draft each time it opens.
  const [opened, setOpened] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open) setOpened((n) => n + 1); }
  return <Body key={opened} open={open} type={type} onSave={onSave} onClose={onClose} />;
}

function Body({ open, type, onSave, onClose }: Parameters<typeof FamilyTypeDialog>[0]) {
  const t = useTranslations('editFamily');
  const tk = useTranslations('familyPhone');
  const tc = useTranslations('common');
  const [value, setValue] = useState<FamilyType>(type);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (value === type) { onClose(); return; }
    setSaving(true);
    const ok = await onSave(value);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={tk('edit_family')}
      dirty={value !== type}
      busy={saving}
      footer={(requestClose) => (
        <>
          <Button variant="outline" onClick={requestClose} disabled={saving}>{tc('cancel')}</Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving}>{saving ? tc('saving') : tc('save')}</Button>
        </>
      )}
    >
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <FieldLabel label={t('type_label')} hint={tk('type_hint')}>
          <SegmentedControl
            value={value}
            onChange={(v) => setValue(v as FamilyType)}
            aria-label={t('type_label')}
            className="self-start"
            options={TYPES.map((v) => ({
              v,
              l: v === 'Unknown' ? tc('unknown') : t(`type_${v === 'Civil union' ? 'civil_union' : v === 'Common-law' ? 'common_law' : v.toLowerCase()}` as 'type_marriage'),
            }))}
          />
        </FieldLabel>
      </form>
    </FormDialog>
  );
}
