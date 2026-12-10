/* Review-only location markers and plugin installation. No model state replay. */
(function (global) {
  'use strict';
  // The live guide loads independent tutorial frames from this same URL.
  if (new URLSearchParams(location.search).has('dashboardTutorial')) return;
  const configuration = JSON.parse(document.getElementById('dashboard-review-installation').textContent);
  const owned = new Map();
  const events = new AbortController();
  let queued = null;
  function mark(node, id) {
    if (!node) return;
    if (!owned.has(node)) owned.set(node, node.getAttribute('data-review-view'));
    if (node.dataset.reviewView !== id) node.dataset.reviewView = id;
  }

  function syncLocations() {
    for (const [node, original] of owned) {
      if (!node.isConnected) {
        if (original === null) node.removeAttribute('data-review-view');
        else node.setAttribute('data-review-view', original);
        owned.delete(node);
      }
    }
    for (const panel of document.querySelectorAll('.dashboard-panel[data-screen-id]')) {
      const id = panel.dataset.screenId;
      if (/^S[1-7]$/.test(id)) {
        for (const role of ['explore', 'why', 'science']) {
          mark(panel.querySelector('#lesson-' + id + '-view-' + role),
            'topic/' + id + '/' + (role === 'science' ? 'model' : role));
        }
      }
    }
    // Utility pages have stable IDs, but do not carry the lesson-only screen attribute.
    mark(document.getElementById('dashboard-panel-home'), 'home');
    mark(document.getElementById('dashboard-panel-science-sources'), 'sources');
    const guideView = global.HowToUsePreview?.getState().view || 'overview';
    mark(document.getElementById('dashboard-panel-how-to-use'), 'how-to-use/' + guideView);
  }

  function scheduleLocations() {
    if (queued !== null) return;
    queued = requestAnimationFrame(() => { queued = null; syncLocations(); });
  }

  // The observer also covers an explicitly recreated lesson root.
  const observer = new MutationObserver(scheduleLocations);
  observer.observe(document.getElementById('dashboard-main-content'), { childList: true, subtree: true });
  global.addEventListener('wap-shell-state', syncLocations, { signal: events.signal });
  document.addEventListener('click', event => {
    if (event.target.closest('[data-guide-view]')) syncLocations();
  }, { signal: events.signal });
  syncLocations();

  global.ReviewPlugin.mount({
    dashboardId: configuration.dashboardId,
    name: configuration.name,
    version: configuration.version,
    fingerprint: configuration.fingerprint,
    captureSettings: global.DashboardReviewSettings.capture,
  });

  global.DashboardPartnerReview = Object.freeze({
    async unmount() {
      await global.ReviewPlugin.destroy();
      events.abort();
      observer.disconnect();
      if (queued !== null) cancelAnimationFrame(queued);
      queued = null;
      for (const [node, original] of owned) {
        if (original === null) node.removeAttribute('data-review-view');
        else node.setAttribute('data-review-view', original);
      }
      owned.clear();
    },
  });
})(window);
