'use client';

import { useEffect } from 'react';
import { isDesktopApp } from '@/lib/desktop';
import { driveAvailable } from '@/lib/data/drive/config';

/**
 * Desktop app only. At launch, renews the Google Drive sign-in an earlier run
 * kept in the password store (#412), so a sign-in Google has since ended shows
 * as disconnected straight away. Never opens the browser.
 */
export default function DesktopDriveSignIn() {
  useEffect(() => {
    if (!isDesktopApp() || !driveAvailable(true)) return;
    void import('@/lib/data/drive/auth').then((m) => m.checkDesktopDriveSignIn());
  }, []);
  return null;
}
