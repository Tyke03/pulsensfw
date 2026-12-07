/**
 * Where a reader returns after an interstitial (currently the age gate):
 * the path *and* its query string, so a topic filter or a search survives.
 *
 * The result is fed straight into `safePath`, which keeps it same-origin and
 * relative; this helper only makes sure the query is not dropped first.
 */
export function returnPath(url: URL): string {
  return `${url.pathname}${url.search}`;
}
