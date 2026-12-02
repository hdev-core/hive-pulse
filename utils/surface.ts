/**
 * True when this page is the toolbar popup. The Chrome side panel, the Firefox sidebar and a
 * tab render the same index.html, but there the browser sets the size and the "open in side
 * panel" button has nothing left to do.
 *
 * Computed once: a page never moves between surfaces. Without the extension API (dev server,
 * tests) it answers true, so the page keeps the popup's fixed box.
 */
export const IS_TOOLBAR_POPUP: boolean = (() => {
  try {
    const ext = (globalThis as any).chrome?.extension ?? (globalThis as any).browser?.extension;
    if (!ext?.getViews) return true;
    return ext.getViews({ type: 'popup' }).includes(window);
  } catch {
    return true;
  }
})();
