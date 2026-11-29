export async function withBrowser(createBrowser, scan) {
  const browser = await createBrowser();
  try {
    return await scan(browser);
  } finally {
    await browser.close();
  }
}

export async function runConcurrently(tasks) {
  const outcomes = await Promise.allSettled(tasks.map((task) => task()));
  const rejected = outcomes.find((outcome) => outcome.status === 'rejected');
  if (rejected) throw rejected.reason;
  return outcomes.flatMap((outcome) => outcome.value);
}

/**
 * A browser context for the static-build scans, with the app's service worker
 * blocked. The static build registers a Serwist worker (app/sw.ts) that, on a
 * context's first page, precaches about 200 files (~15 MB) in the background,
 * then claims the page and serves every later document, chunk and RSC request
 * through its cache handlers. The scans test layout, contrast and focus, not
 * offline caching, and that background install and request layer was the one
 * moving part behind the scans' one-off "never rendered" failures in CI: a
 * route whose app chunks never loaded (one run logged a ChunkLoadError for the
 * root layout chunk) never hydrates.
 */
export function newScanContext(browser, options = {}) {
  return browser.newContext({ ...options, serviceWorkers: 'block' });
}
