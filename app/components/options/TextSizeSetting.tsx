'use client';

import { useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { SelectField } from '@/app/components/ui';
import { useLanguage } from '@/app/components/LanguageProvider';
import { useIsDesktopApp } from '@/app/hooks/useIsDesktopApp';
import { useIsMac } from '@/app/components/keyboard/useKeyboardPrefs';
import { DEFAULT_ZOOM, ZOOM_LEVELS, readZoom, setZoom, subscribeZoom } from '@/lib/desktop-zoom';

/**
 * Options › Appearance › Text size, in the desktop app only: the webview zoom,
 * the same saved level the Ctrl/⌘ + = − 0 shortcuts change.
 */
export default function TextSizeSetting() {
    const t = useTranslations('options');
    const { language } = useLanguage();
    const desktop = useIsDesktopApp();
    const mac = useIsMac();
    const level = useSyncExternalStore(subscribeZoom, readZoom, () => DEFAULT_ZOOM);
    if (!desktop) return null;

    const percent = new Intl.NumberFormat(language, { style: 'percent' });
    const mod = mac ? '⌘' : 'Ctrl';
    return (
        <div className="border-t border-border pt-4 mt-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <label htmlFor="text-size-select" className="text-sm font-medium text-text-secondary shrink-0">
                    {t('text_size_label')}
                </label>
                <SelectField
                    id="text-size-select"
                    value={String(level)}
                    onChange={(v) => { setZoom(Number(v)).catch(() => {}); }}
                    size="sm"
                    width="w-full sm:w-auto"
                    options={ZOOM_LEVELS.map((z) => ({
                        value: String(z),
                        label: z === DEFAULT_ZOOM ? t('text_size_default', { percent: percent.format(z) }) : percent.format(z),
                    }))}
                />
            </div>
            <p className="mt-2 text-xs text-text-muted">{t('text_size_note', { mod })}</p>
        </div>
    );
}
