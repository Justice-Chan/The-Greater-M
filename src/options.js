// Options page: every control saves as soon as it changes.
(function (TBM) {
  const ext = globalThis.browser ?? chrome;
  const form = document.getElementById('settings-form');
  const status = document.getElementById('appearance-status');
  const restoreButton = document.getElementById('restore-dismissed');
  const clearCacheButton = document.getElementById('clear-cache');
  let statusTimer = 0;

  function say(text) {
    status.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { status.textContent = ''; }, 3000);
  }

  function readPrefsFromForm() {
    return {
      strip: form.elements.strip.checked ? 'all' : 'home',
      days: Number(form.elements.days.value),
      notify: form.elements.notify.checked,
      dept: form.elements.dept.value,
      keepAlive: form.elements.keepAlive.checked
    };
  }

  function showHidden({ dismissedDeadlines, ignoredAssignments }) {
    const none = Object.keys(TBM.pruneDismissed(dismissedDeadlines ?? {}, Date.now())).length === 0
      && Object.keys(ignoredAssignments ?? {}).length === 0;
    restoreButton.disabled = none;
  }

  async function save(event) {
    const control = event.target;
    try {
      if (control.name === 'dark') {
        await ext.storage.local.set({ themeSettings: { mode: control.checked ? 'dark' : 'light' } });
      } else if (control.name === 'brandToDashboard') {
        await ext.storage.local.set({ dashboardRedirToDash: control.checked });
      } else if (['strip', 'days', 'notify', 'dept', 'keepAlive'].includes(control.name)) {
        const prefs = TBM.readPrefs(readPrefsFromForm());
        await ext.storage.local.set({ prefs });
        form.elements.dept.value = prefs.dept; // show what was accepted
      } else {
        return;
      }
      say('已儲存');
    } catch (error) {
      say('儲存失敗：' + error.message);
    }
  }

  async function restoreDismissed() {
    await ext.storage.local.set({ dismissedDeadlines: {}, ignoredAssignments: {} });
    showHidden({});
    say('已全部找回');
  }

  async function clearCache() {
    await ext.storage.local.remove(['cache:courses', 'cache:courses2', 'cache:deadlines', 'cache:campus', 'cache:assignments']);
    say('下次開啟 Moodle 頁面時會重新抓取');
  }

  async function start() {
    const data = await ext.storage.local.get({
      themeSettings: null,
      dashboardRedirToDash: true,
      prefs: null,
      dismissedDeadlines: {},
      ignoredAssignments: {}
    });
    const prefs = TBM.readPrefs(data.prefs);
    form.elements.dark.checked = data.themeSettings?.mode === 'dark';
    form.elements.strip.checked = prefs.strip === 'all';
    form.elements.days.value = String(prefs.days);
    form.elements.notify.checked = prefs.notify;
    form.elements.dept.value = prefs.dept;
    form.elements.keepAlive.checked = prefs.keepAlive;
    form.elements.brandToDashboard.checked = data.dashboardRedirToDash;
    showHidden(data);

    document.addEventListener('change', save); // some of the form's controls sit on the 功能 tab
    form.addEventListener('submit', event => event.preventDefault());
    restoreButton.addEventListener('click', restoreDismissed);
    clearCacheButton.addEventListener('click', clearCache);
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !('dismissedDeadlines' in changes || 'ignoredAssignments' in changes)) return;
      ext.storage.local.get(['dismissedDeadlines', 'ignoredAssignments']).then(showHidden, console.warn);
    });
  }

  start().catch(error => {
    console.warn(error);
    say('載入設定失敗，請重新開啟設定頁');
  });
})(globalThis.TBM ??= {});
