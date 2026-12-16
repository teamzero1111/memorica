/** Canonical post permalink. It stays stable across Google sign-in. */
export function postPath(slug: string, postId: string): string {
  return `/events/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}`;
}
