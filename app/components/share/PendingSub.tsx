'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/app/components/ui/Button';
import { Check, Clock, Copy } from '@/lib/icons';
import { copySignInLink } from '@/app/members/CopySignInLink';
import type { PendingMemberStatus } from '@/lib/services/sharing';

/**
 * A waiting share's line under the address (#494). On a members-only site it says
 * whether an admin was asked or has added them; once added, the sharer can send the
 * sign-in link themselves. Elsewhere it is the plain "waiting for their first sign-in".
 */
export function PendingSub({ status, phone = false }: { status: PendingMemberStatus; phone?: boolean }) {
  const t = useTranslations('shareTree');
  if (status === 'waiting') {
    return (
      <span className="flex items-start gap-1 text-sm text-text-secondary">
        <Clock className="w-3.5 h-3.5 mt-[3px] shrink-0" aria-hidden="true" />{t('pending_waiting')}
      </span>
    );
  }
  if (status === 'added') {
    return (
      <span className="flex items-start gap-1 text-sm text-text-secondary">
        <Check className="w-3.5 h-3.5 mt-[3px] shrink-0" aria-hidden="true" />{t('pending_added')}
      </span>
    );
  }
  return <span className={phone ? undefined : 'block text-sm text-text-secondary truncate'}>{t('pending_sub')}</span>;
}

/** "Copy link" for an address an admin has added: the same sign-in link as any invite. */
export function CopyLinkButton({ block = false }: { block?: boolean }) {
  const t = useTranslations('shareTree');
  const tm = useTranslations('members');
  return (
    <Button
      variant="outline"
      size={block ? 'lg' : 'sm'}
      block={block}
      icon={<Copy className="w-4 h-4" aria-hidden="true" />}
      onClick={() => void copySignInLink({ copied: tm('copied'), failed: tm('copy_failed') })}
    >
      {block ? tm('copy_link') : t('copy_link')}
    </Button>
  );
}
