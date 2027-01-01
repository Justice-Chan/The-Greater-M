// Moodle data access for the feature scripts: sesskey, AJAX web services, cache.
(function (TBM) {
  const ext = globalThis.browser ?? chrome;
  const ORIGIN = 'https://moodle.ncku.edu.tw';

  TBM.ext = ext;

  /**
   * False once the extension is reloaded or updated: this page's content scripts
   * are orphaned and every chrome.* call throws "Extension context invalidated".
   */
  TBM.alive = function () {
    try {
      return !!ext.runtime?.id;
    } catch {
      return false;
    }
  };

  /** A normal, top-level Moodle page (not an iframe, popup or embedded layout). */
  TBM.isMainPage = function () {
    if (location.origin !== ORIGIN || top !== self) return false;
    const body = document.body;
    return !!body && !body.matches('.pagelayout-embedded, .pagelayout-popup');
  };

  /** The site front page and the dashboard, where the course grid lives. */
  TBM.isHomePage = function () {
    return ['page-site-index', 'page-my-index'].includes(document.body?.id);
  };

  /** The course this page belongs to, from Moodle's body class; null on site pages (course-1). */
  TBM.currentCourseId = function () {
    const match = document.body?.className.match(/\bcourse-(\d+)\b/);
    return match && match[1] !== '1' ? Number(match[1]) : null;
  };

  /** The session key from the user menu's logout link; null when logged out. */
  TBM.getSesskey = function () {
    const link = document.querySelector('a[href*="logout.php?sesskey="]');
    return link ? new URL(link.href).searchParams.get('sesskey') : null;
  };

  /** Call one Moodle AJAX web service function and return its `data`. */
  TBM.call = async function (methodname, args) {
    const sesskey = TBM.getSesskey();
    if (!sesskey) throw new Error('Not logged in');
    const url = `${ORIGIN}/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=${methodname}`;
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ index: 0, methodname, args }])
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    // A bad session returns one error object instead of the per-call array.
    if (!Array.isArray(payload)) throw new Error(payload.errorcode ?? payload.error ?? 'Unexpected response');
    const [result] = payload;
    if (result.error) throw new Error(result.exception?.errorcode ?? result.exception?.message ?? 'Moodle error');
    return result.data;
  };

  /** Moodle returns names with HTML entities (e.g. &amp;). Decode without running markup. */
  TBM.decodeEntities = function (text) {
    if (!text || !text.includes('&')) return text ?? '';
    return new DOMParser().parseFromString(text, 'text/html').documentElement.textContent;
  };

  /**
   * Stale-while-revalidate cache in storage.local.
   * Calls render(value) with the cached value first (if any), then again with
   * fresh data when the cache is older than ttlMs or `force` is set.
   */
  TBM.load = async function ({ key, ttlMs, fetcher, render, force = false }) {
    if (!TBM.alive()) return;
    const storageKey = 'cache:' + key;
    try {
      const { [storageKey]: entry } = await ext.storage.local.get(storageKey);
      if (entry) render(entry.value);
      if (entry && !force && Date.now() - entry.time < ttlMs) return;
      const value = await fetcher();
      if (!TBM.alive()) return;
      await ext.storage.local.set({ [storageKey]: { time: Date.now(), value } });
      render(value);
    } catch (error) {
      // The Moodle session timed out while this tab stayed open: keep what is shown.
      if (error.message === 'servicerequireslogin') return;
      if (TBM.alive()) console.warn('[The Greater M] loading', key, 'failed:', error);
    }
  };

  /** Run `fn` once the DOM is ready. */
  TBM.onReady = function (fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  };
})(globalThis.TBM ??= {});
