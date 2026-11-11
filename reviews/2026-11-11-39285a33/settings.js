/* Read-only projections of the active lesson's displayed model settings. */
(function (global) {
  'use strict';
  const readers = new Map();

  function register(id, read) {
    if (!/^S[1-7]$/.test(id) || typeof read !== 'function' || readers.has(id)) {
      throw new Error('Register one settings reader per dashboard lesson.');
    }
    readers.set(id, read);
  }

  function capture(viewId) {
    const match = /^topic\/(S[1-7])\/(explore|why|model)$/.exec(viewId);
    if (!match) return null;
    const [, id, view] = match;
    const shell = global.DashboardShell;
    if (shell?.getActive() !== id) return null;
    const localView = shell.getLocalState(id).primary;
    if ((localView === 'science' ? 'model' : localView) !== view) return null;
    const panel = document.getElementById('lesson-' + id + '-view-' + localView);
    if (!panel?.getClientRects().length || panel.closest(
      '[hidden],[aria-hidden="true"],[data-review-sensitive="true"],[data-review-private="true"]',
    )) return null;
    try {
      const settings = readers.get(id)?.(view);
      // Copy only the projection; readers never expose the complete controller state.
      return settings ? JSON.parse(JSON.stringify(settings)) : null;
    } catch {
      // A missing result must not prevent someone commenting on the screen.
      return null;
    }
  }

  global.DashboardReviewSettings = Object.freeze({ register, capture });
})(window);
