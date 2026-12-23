/**
 * Leave for the home page with a full page load, so the root layout re-reads
 * the club's settings (name, setup status) instead of keeping a stale copy.
 * Its own module so tests can stand in for the navigation.
 */
export function goHome() {
  // A client-side router.push('/') keeps the root layout, and with it the old
  // settings, so a full page load here is deliberate.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/')
}
