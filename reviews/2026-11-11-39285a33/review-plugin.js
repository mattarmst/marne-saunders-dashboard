/* Review mode loader. Adds one switch; loads feedback tools only after activation. */
(function () {
  'use strict';
  if (window.ReviewPlugin) return;
  const VERSION = '0.22.1',
    LOAD_TIMEOUT_MS = 10000;
  const script = document.currentScript,
    assetBase = new URL('.', script?.src || location.href),
    nonce = script?.nonce || '';
  let config = null,
    button = null,
    notice = null,
    home = null,
    launcherStyle = null,
    rowLayout = null,
    controller = null,
    loading = null,
    active = false,
    busy = false,
    autoMount = null;
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  function state() {
    return {
      version: VERSION,
      mounted: !!button,
      enabled: active,
      loading: busy,
      loaded: !!controller,
      storage: controller?.storage?.() || null,
    };
  }
  function paint() {
    if (!button) return;
    home.hidden = active;
    rowLayout?.update();
    button.setAttribute('aria-checked', String(active));
    button.disabled = busy;
    button.setAttribute('aria-busy', String(busy));
    button.title = active ? 'Turn Review mode off' : 'Turn Review mode on';
  }
  function message(text) {
    if (!notice) return;
    notice.textContent = text || '';
    notice.hidden = !text;
  }
  function compatibleRuntime() {
    const runtime = window.ReviewEmbeddedPlugin;
    return runtime?.VERSION === VERSION && typeof runtime.create === 'function';
  }
  function load() {
    if (compatibleRuntime()) return Promise.resolve();
    if (loading) return loading;
    const attempt = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        s.onload = null;
        s.onerror = null;
        s.remove();
        error ? reject(error) : resolve();
      };
      const timer = setTimeout(
        () =>
          finish(
            Error(
              'Review tools took too long to load. You can still use the dashboard. Try again.',
            ),
          ),
        LOAD_TIMEOUT_MS,
      );
      s.src = new URL('review-plugin-runtime.js', assetBase).href;
      s.charset = 'utf-8';
      s.dataset.rsInternal = 'true';
      if (nonce) s.nonce = nonce;
      s.onload = () =>
        finish(
          compatibleRuntime()
            ? null
            : Error(
                'The review tools did not load a compatible release. Install the matching plugin files and try again.',
              ),
        );
      s.onerror = () =>
        finish(Error('Review tools could not load. You can still use the dashboard. Try again.'));
      try {
        document.head.append(s);
      } catch (error) {
        finish(error);
      }
    });
    loading = attempt.finally(() => {
      loading = null;
    });
    return loading;
  }
  async function enable(trusted = false) {
    if (active || busy) return;
    if (!button) throw Error('Mount Review mode first.');
    if (!trusted && navigator.userActivation?.isActive !== true)
      throw Error('Enable Review mode with its switch.');
    busy = true;
    paint();
    message('');
    try {
      await load();
      if (!controller)
        controller = await window.ReviewEmbeddedPlugin.create(config, {
          launcher: button,
          beforeDock: () => rowLayout?.release(),
          onClosed: () => {
            active = false;
            home.prepend(button);
            paint();
            button.focus({ preventScroll: true });
          },
          onNotice: (text) => {
            if (!active && !busy) message(text);
          },
        });
      else await controller.resume();
      active = true;
      message('');
    } catch (e) {
      try {
        await controller?.suspend?.();
      } catch (_) {}
      active = false;
      message(e.message || 'Review tools could not start.');
      throw e;
    } finally {
      busy = false;
      paint();
    }
  }
  async function disable() {
    if (!active || busy) return;
    busy = true;
    paint();
    try {
      await controller.suspend();
      active = false;
      message('');
    } catch (e) {
      message(e.message);
      throw e;
    } finally {
      busy = false;
      paint();
    }
  }
  // Functions and profile objects retain identity. Declarative plan data is
  // snapshotted so mutating an integrator's object cannot rewrite a mounted pack.
  const planSignature = (value) =>
    JSON.stringify(value, (_key, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, item[key]]),
          )
        : item,
    );
  function sameConfiguration(a, b) {
    return (
      Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every((key) =>
        key === 'plan' ? planSignature(a[key]) === planSignature(b[key]) : a[key] === b[key],
      )
    );
  }
  function normalize(options) {
    const id = options.dashboardId || options.id,
      version = options.version || options.build;
    if (
      typeof id !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,179}$/.test(id) ||
      typeof version !== 'string' ||
      !version.trim() ||
      version.length > 120
    )
      throw Error('Review mode needs a stable dashboardId and version.');
    const position = options.position || 'top-left';
    if (!['bottom-right', 'bottom-left', 'top-right', 'top-left'].includes(position))
      throw Error('Unknown Review mode corner.');
    const result = {
      ...options,
      dashboardId: id,
      version,
      position,
      surveyBaseURL: assetBase.href,
      nonce,
      ...(options.planUrl ? { planUrl: new URL(options.planUrl, assetBase).href } : {}),
    };
    delete result.id;
    delete result.build;
    for (const key of Object.keys(result)) if (result[key] === undefined) delete result[key];
    if (result.plan !== undefined) result.plan = JSON.parse(JSON.stringify(result.plan));
    return result;
  }
  function fitLauncherRow(row) {
    const reserve = document.createElement('style');
    if (nonce) reserve.nonce = nonce;
    reserve.dataset.rsInternal = 'true';
    document.head.append(reserve);
    const pinnedAttribute = 'data-rs-launcher-pinned';
    const pinnedHeaders = new Set();
    let nativePadding = 0;
    let nativeScrollPadding = '0px';
    let attached = false;
    let frame = null;

    function hasOwnScroller(el) {
      for (
        let parent = el.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
      ) {
        if (
          ['auto', 'scroll', 'hidden', 'overlay'].includes(
            window.getComputedStyle(parent).overflowY,
          )
        )
          return true;
      }
      return false;
    }
    function topEdgeElements(seam) {
      const elements = new Set();
      for (const x of [8, window.innerWidth / 2, window.innerWidth - 8]) {
        for (const y of [1, seam]) {
          for (const hit of document.elementsFromPoint(x, y)) {
            if (hit.closest('[data-rs-internal]')) continue;
            for (
              let el = hit;
              el && el !== document.body && !elements.has(el);
              el = el.parentElement
            )
              elements.add(el);
          }
        }
      }
      return elements;
    }
    function position() {
      if (!attached) return;
      const height = row.offsetHeight;
      const seam = Math.min(window.innerHeight - 1, height + 1);
      const visibleHeaders = new Set();
      let headerHeight = 0;
      // A native viewport header sticks beneath the off bar, just as it does
      // beneath the full toolbar. Nested scrolling panes retain their own inset.
      for (const el of topEdgeElements(seam)) {
        const style = window.getComputedStyle(el);
        if (style.position !== 'fixed' && style.position !== 'sticky') continue;
        if (!pinnedHeaders.has(el) && parseFloat(style.top) !== 0) continue;
        if (style.position === 'sticky' && !pinnedHeaders.has(el) && hasOwnScroller(el)) continue;
        const box = el.getBoundingClientRect();
        if (box.height < window.innerHeight / 2 && box.top <= seam) {
          visibleHeaders.add(el);
          headerHeight = Math.max(headerHeight, box.height);
        }
      }
      for (const el of pinnedHeaders) {
        if (!visibleHeaders.has(el)) {
          el.removeAttribute(pinnedAttribute);
          observer.unobserve(el);
          pinnedHeaders.delete(el);
        }
      }
      for (const el of visibleHeaders) {
        if (!pinnedHeaders.has(el)) {
          el.setAttribute(pinnedAttribute, '');
          observer.observe(el);
          pinnedHeaders.add(el);
        }
      }
      const css = `:root { padding-top: ${nativePadding + height}px !important;
          scroll-padding-top: calc(${height}px + max(${nativeScrollPadding}, ${headerHeight}px)) !important; }
        [${pinnedAttribute}] { top: ${height}px !important; }`;
      if (reserve.textContent !== css) reserve.textContent = css;
    }
    function schedule() {
      if (attached && frame === null) {
        frame = window.requestAnimationFrame(() => {
          frame = null;
          position();
        });
      }
    }
    function release() {
      if (!attached) return;
      attached = false;
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', measure);
      for (const el of pinnedHeaders) el.removeAttribute(pinnedAttribute);
      pinnedHeaders.clear();
      reserve.textContent = '';
    }
    function measure() {
      // Read the dashboard's own responsive spacing without our stylesheet.
      if (!reserve.sheet) return;
      reserve.sheet.disabled = true;
      const rootStyle = window.getComputedStyle(document.documentElement);
      nativePadding = parseFloat(rootStyle.paddingTop) || 0;
      nativeScrollPadding =
        rootStyle.scrollPaddingTop === 'auto' ? '0px' : rootStyle.scrollPaddingTop;
      reserve.sheet.disabled = false;
      position();
    }
    const observer = new ResizeObserver(schedule);
    return {
      update() {
        if (row.hidden || !row.contains(button)) return release();
        if (attached) return;
        // Closing the active toolbar first restores the host's original layout.
        if (document.querySelector('#rr-toolbar:not([hidden])')) return;
        attached = true;
        observer.observe(row);
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', measure);
        measure();
      },
      release,
      dispose() {
        release();
        reserve.remove();
      },
    };
  }
  function mount(options = {}) {
    const candidate = normalize(options);
    if (button) {
      if (!sameConfiguration(config, candidate))
        throw Error(
          'Review mode is already mounted with another configuration. Await ReviewPlugin.destroy() before mounting a new dashboard or review pack.',
        );
      return api;
    }
    if (busy) throw Error('Wait for Review mode to finish its current action.');
    config = candidate;
    const holder = document.createElement('div');
    holder.id = 'review-plugin-launcher';
    holder.dataset.rsInternal = 'true';
    holder.dataset.corner = config.position;
    const style = document.createElement('style');
    style.dataset.rsInternal = 'true';
    style.textContent = `#review-plugin-launcher{position:fixed;z-index:2147483630;font:13px/1.45 Arial,sans-serif;color:#202832;max-width:calc(100vw - 24px)}#review-plugin-launcher[data-corner^="bottom"]{bottom:14px}#review-plugin-launcher[data-corner^="top"]{top:14px}#review-plugin-launcher[data-corner$="right"]{right:14px}#review-plugin-launcher[data-corner$="left"]{left:14px}
#review-plugin-toggle{all:initial;box-sizing:border-box;display:flex;align-items:center;gap:9px;padding:10px 13px;border:1px solid #bcc4ce;border-radius:2px;background:#f4f6f8;color:#202832;font:600 13px/1.4 Arial,sans-serif;box-shadow:0 2px 12px #193e4222;cursor:pointer}#review-plugin-toggle:focus-visible{outline:3px solid #234f8b;outline-offset:3px}#review-plugin-toggle:disabled{cursor:wait;opacity:.8}#review-plugin-toggle [data-plugin-switch]{display:block;width:25px;height:14px;border:1px solid #bcc4ce;border-radius:20px;background:#edf0f4;padding:2px;box-sizing:content-box}#review-plugin-toggle [data-plugin-switch]:after{content:'';display:block;width:14px;height:14px;border-radius:50%;background:#536175;transition:transform .12s}#review-plugin-toggle[aria-checked=true]{background:#234f8b;color:#fff}#review-plugin-toggle[aria-checked=true] [data-plugin-switch]{background:#edf3fc}#review-plugin-toggle[aria-checked=true] [data-plugin-switch]:after{transform:translateX(11px);background:#234f8b}#review-plugin-tip{display:none;position:absolute;right:0;width:235px;max-width:calc(100vw - 32px);padding:10px 12px;background:#202832;color:white;border-radius:2px;font-weight:400;box-shadow:0 3px 16px #20283225;pointer-events:none}#review-plugin-launcher[data-corner^="bottom"] #review-plugin-tip{bottom:calc(100% + 8px)}#review-plugin-launcher[data-corner^="top"] #review-plugin-tip{top:calc(100% + 8px)}#review-plugin-launcher[data-corner$="left"] #review-plugin-tip{left:0;right:auto}#review-plugin-toggle:is(:hover,:focus-visible) + #review-plugin-tip{display:block}#review-plugin-notice{max-width:270px;padding:10px 12px;background:#fff7df;color:#563e0d;border:1px solid #c9b982;border-radius:2px;margin-top:8px}#review-plugin-notice[hidden]{display:none}@media(prefers-reduced-motion:reduce){#review-plugin-toggle [data-plugin-switch]:after{transition:none}}`;
    // Use an in-flow fallback until the viewport reservation is available.
    style.textContent += `
#review-plugin-launcher[data-corner="top-left"] {
  --review-launcher-inline: 16px;
  --review-launcher-block: 12px;
  position: relative; inset: auto; z-index: auto;
  display: flex; flex: none; flex-wrap: wrap; align-items: flex-start;
  grid-column: 1 / -1; box-sizing: border-box; width: 100%; max-width: none;
  background: #f4f6f8; box-shadow: inset 0 -1px #d9dee5;
}
#review-plugin-launcher[hidden] { display: none; }
#review-plugin-launcher[data-viewport-dock] { position: fixed; inset: 0 0 auto; z-index: 2147483630; }
#review-plugin-launcher[data-corner="top-left"] > #review-plugin-toggle {
  margin: var(--review-launcher-block) var(--review-launcher-inline); box-shadow: none;
}
#review-plugin-launcher[data-corner="top-left"] > #review-plugin-tip {
  position: static; align-self: center; box-sizing: border-box; flex: 1 1 10em;
  width: auto; max-width: 30em; margin: 0 var(--review-launcher-inline);
  padding: 4px 0; color: #465468; background: transparent; box-shadow: none;
}
#review-plugin-launcher[data-corner="top-left"] > #review-plugin-notice:not([hidden]) {
  align-self: center; margin: 4px var(--review-launcher-inline);
}
@media(max-width:1200px) { #review-plugin-launcher[data-corner="top-left"] { --review-launcher-inline: 10px; } }
@media(max-width:700px) { #review-plugin-launcher[data-corner="top-left"] { --review-launcher-block: 7px; --review-launcher-inline: 8px; } }`;
    holder.innerHTML =
      '<button type="button" id="review-plugin-toggle" role="switch" aria-checked="false" aria-describedby="review-plugin-tip"><span data-plugin-switch aria-hidden="true"></span><span data-plugin-label>Review mode</span></button><span id="review-plugin-tip" role="tooltip">Leave feedback on this dashboard. Comments stay in this browser until you download and share them.</span><div id="review-plugin-notice" role="status" hidden></div>';
    if (nonce) style.nonce = nonce;
    document.head.append(style);
    if (config.position === 'top-left') document.body.prepend(holder);
    else document.body.append(holder);
    launcherStyle = style;
    home = holder;
    button = holder.querySelector('button');
    notice = holder.querySelector('#review-plugin-notice');
    if (config.position === 'top-left' && window.ResizeObserver) {
      holder.dataset.viewportDock = '';
      rowLayout = fitLauncherRow(holder);
    }
    button.onclick = (e) => {
      (active ? disable() : enable(e.isTrusted)).catch(() => {});
    };
    paint();
    return api;
  }
  async function destroy() {
    if (busy) throw Error('Wait for Review mode to finish its current action before removing it.');
    if (autoMount) {
      document.removeEventListener('DOMContentLoaded', autoMount);
      autoMount = null;
    }
    if (!button) return { warnings: [] };
    busy = true;
    paint();
    try {
      const result = (await controller?.destroy()) || { warnings: [] };
      active = false;
      controller = null;
      rowLayout?.dispose();
      rowLayout = null;
      button.onclick = null;
      button.remove();
      home.remove();
      launcherStyle.remove();
      config = null;
      button = null;
      notice = null;
      home = null;
      launcherStyle = null;
      return result;
    } catch (error) {
      message(error.message);
      throw error;
    } finally {
      busy = false;
      paint();
    }
  }
  const api = (window.ReviewPlugin = {
    VERSION,
    mount,
    enable: () => enable(false),
    disable,
    destroy,
    unmount: destroy,
    status: state,
    getProject: () => controller?.getProject?.() || null,
  });
  if (script?.dataset.dashboardId) {
    autoMount = () => {
      autoMount = null;
      try {
        mount({
          dashboardId: script.dataset.dashboardId,
          version: script.dataset.build,
          name: script.dataset.dashboardName,
          position: script.dataset.position,
          fingerprint: script.dataset.sourceFingerprint,
          planUrl: script.dataset.reviewPlan,
        });
      } catch (e) {
        console.error('Review mode: ' + esc(e.message));
      }
    };
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', autoMount, { once: true });
    else autoMount();
  }
})();
