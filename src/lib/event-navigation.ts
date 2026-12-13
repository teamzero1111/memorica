// Retain the existing planning domains while the invitation journey is simplified.
export const HOST_NAVIGATION_TABS = ["feed", "setup", "guests", "share", "team", "overview", "analytics"] as const;
export function isVisibleHostTab(tab: string): boolean {
  return (HOST_NAVIGATION_TABS as readonly string[]).includes(tab);
}
export const DEFERRED_EVENT_FEATURES_ENABLED = false;
