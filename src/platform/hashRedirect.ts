// Path URLs into hash routes.
//
// Routing is hash-based because a static host cannot rewrite unknown
// paths to index.html, so `…/manage/settings` is a file that does not
// exist. Somebody still types one, or follows a link written before the
// routes moved, and the bare host 404 tells them nothing.
//
// Both places that can catch such a request use this: the generated
// 404.html for a cold visit, and the service worker once it controls the
// page. They have to agree, or the same link would land somewhere else
// depending on whether the worker happened to be installed.

/** The hash URL a path request should end up at, or null when the
 * request is already for the app itself and should be served as-is. */
export function hashRedirectTarget(
  pathname: string,
  search: string,
  hash: string,
  base: string,
): string | null {
  if (!pathname.startsWith(base)) return null

  const rest = pathname.slice(base.length).replace(/^index\.html$/, '')
  // Already at the app: either the bare base or the index itself.
  if (!rest) return null
  // A hash the caller wrote wins over the path, which is what a link
  // like `…/manage#/manage/settings` means.
  if (hash && hash !== '#') return null

  return `${base}#/${rest}${search}`
}
