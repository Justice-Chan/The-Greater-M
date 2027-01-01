// Options page: connect a Moodle account for background updates.
(function (TBM) {
  const ext = globalThis.browser ?? chrome;
  const form = document.getElementById('connect-form');
  const byId = id => document.getElementById(id);
  const CACHES = ['cache:news', 'cache:campus', 'cache:assignments', 'cache:newsForums']; // the last one is from 2.0
  const ERRORS = {
    invalidlogin: '帳號或密碼不正確。',
    sitemaintenance: 'Moodle 正在維護，請稍後再試。',
    passwordisexpired: '密碼已過期，請先到成功入口更新。',
    servicenotavailable: 'Moodle 目前沒有開放 App 連線。'
  };

  function statusText(status) {
    if (!status) return '正在進行第一次更新…';
    const when = time => new Date(time).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' });
    if (!status.error) return '上次更新：' + when(status.okTime);
    return `${when(status.time)} 更新失敗（${ERRORS[status.error] ?? status.error}），會自動再試。`;
  }

  async function show() {
    const { backgroundAccount: account, backgroundStatus: status } =
      await ext.storage.local.get({ backgroundAccount: null, backgroundStatus: null });
    byId('connected').hidden = !account;
    byId('disconnected').hidden = !!account;
    byId('expired').hidden = status?.error !== 'invalidtoken';
    if (account) {
      byId('account-name').textContent = `已連結：${account.fullname}`;
      byId('account-status').textContent = statusText(status);
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const { username, password } = form.elements;
    byId('connect').disabled = true;
    byId('connect-error').textContent = '';
    try {
      const account = await TBM.connectAccount(username.value.trim(), password.value);
      // A fresh start: announcements cached for another account must not carry over.
      await ext.storage.local.remove(['backgroundStatus', ...CACHES]);
      await TBM.saveAccount(account); // the service worker starts updating
      byId('revoke').hidden = true;
      form.reset();
    } catch (error) {
      byId('connect-error').textContent = ERRORS[error.code] ?? `連結失敗：${error.message}`;
    } finally {
      password.value = '';
      byId('connect').disabled = false;
    }
  });

  byId('disconnect').addEventListener('click', async () => {
    const { backgroundAccount: account } = await ext.storage.local.get({ backgroundAccount: null });
    if (account) await TBM.forgetAccount(account.id ?? '');
    await ext.storage.local.remove(['backgroundStatus', ...CACHES]);
    byId('revoke').hidden = false; // Moodle still accepts the token until it is reset there
  });

  ext.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('backgroundAccount' in changes || 'backgroundStatus' in changes)) show().catch(console.warn);
  });
  show().catch(console.warn);
})(globalThis.TBM ??= {});
