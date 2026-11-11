/**
 * The screens behind a menu are not in the first page's download. Once the app has been up and quiet for a
 * while (see sw-register.tsx), they are fetched ahead, so the service worker keeps them and they still open
 * with no network, and open at once on the next tap.
 */
export function fetchScreensAhead(): void {
  const loaders = [
    () => import("./settings-drawer-body"),
    () => import("./read-fill/read-fill-screen"),
    () => import("./notes-editor"),
    () => import("./suggested-notes"),
    () => import("@/lib/profiles/transfer"),
  ];
  for (const load of loaders) void load().catch(() => {});
}
