import { Suspense } from 'react';
import ReportPageClient from './ReportPageClient';

// Static query-param route (/reports?kind=family&id=): useSearchParams() needs a
// Suspense boundary during prerender under output:'export'.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <ReportPageClient />
    </Suspense>
  );
}
