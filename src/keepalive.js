// Keep the Moodle session alive while a Moodle tab is open (off unless enabled in settings).
// The approach follows NCKU Moodle Keeper (github.com/BigBlueW/ncku-moodle-keeper, MIT):
// a small request made by one tab only. Changed here: Moodle's own "touch session" call instead of
// requesting the current page, and only after 45 minutes without a Moodle page load.
(function (TBM) {
  const ext = TBM.ext;
  const RENEW_MS = 45 * 60 * 1000; // the session ends after 2 idle hours
  const RETRY_MS = 5 * 60 * 1000;
  const CHECK_MS = 60 * 1000;
  let timer = 0;

  async function renew() {
    if (!TBM.alive()) return stop();
    try {
      // The shared timestamp lets several open tabs take turns instead of all pinging.
      const { keepAlivePing: last = 0 } = await ext.storage.local.get('keepAlivePing');
      if (Date.now() - last < RENEW_MS) return;
      await ext.storage.local.set({ keepAlivePing: Date.now() });
      try {
        await TBM.call('core_session_touch', {});
      } catch (error) {
        const unreachable = error instanceof TypeError || /^HTTP /.test(error.message);
        // Moodle refused (logged out, or this tab's session key is old): asking again cannot help.
        // Another tab may still have a valid key, so leave the turn to it.
        if (!unreachable) stop();
        await ext.storage.local.set({ keepAlivePing: unreachable ? Date.now() - RENEW_MS + RETRY_MS : last });
      }
    } catch {
      /* the extension was reloaded: the next check stops the timer */
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(renew, CHECK_MS);
    renew();
  }

  function stop() {
    clearInterval(timer);
    timer = 0;
  }

  TBM.onReady(async () => {
    if (!TBM.isMainPage() || !TBM.getSesskey() || !TBM.alive()) return;
    // Loading this page has just renewed the session.
    await ext.storage.local.set({ keepAlivePing: Date.now() });
    const { prefs } = await ext.storage.local.get({ prefs: null });
    if (TBM.readPrefs(prefs).keepAlive) start();
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !('prefs' in changes)) return;
      if (TBM.readPrefs(changes.prefs.newValue).keepAlive) start();
      else stop();
    });
  });
})(globalThis.TBM ??= {});
