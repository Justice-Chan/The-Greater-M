// Home pages: recent course announcements, beside the courses.
// The service worker fetches them, which needs a connected account (options page); without
// one, a line says so until the user dismisses it.
(function (TBM) {
  const ext = TBM.ext;
  const el = TBM.el;
  const MAX_ITEMS = 3;
  const KEYS = { 'cache:news': null, backgroundAccount: null, backgroundStatus: null, newsHintHidden: false };

  let state = {}; // what storage holds for KEYS
  let view = null;
  let ready = false;
  let expanded = false;

  async function markRead(ids) {
    if (!TBM.alive()) return;
    const { 'cache:news': entry } = await ext.storage.local.get({ 'cache:news': null });
    const value = TBM.markNewsRead(entry?.value, ids);
    if (value) await ext.storage.local.set({ 'cache:news': { ...entry, value } });
  }

  function row(item, now) {
    const read = () => { if (item.unread) markRead([item.id]).catch(console.warn); };
    return el('li', { class: item.unread ? 'unread' : null },
      el('a', {
        href: item.url, 'data-key': 'news:' + item.id, onclick: read, onauxclick: read,
        title: [item.title, [item.course, item.author].filter(Boolean).join(' · '), item.excerpt].filter(Boolean).join('\n')
      },
        el('span', { class: 'name' }, item.title),
        el('span', { class: 'course' },
          [item.unread && '新', item.exam && '考試', item.course, TBM.formatPosted(item.time, now)].filter(Boolean).join(' · '))));
  }

  /** Shown in place of the list when there is nothing to list. */
  function emptyNote() {
    const { backgroundAccount: account, backgroundStatus: status, 'cache:news': entry } = state;
    if (account) {
      return el('p', { class: 'hint' }, entry ? `最近 ${TBM.NEWS_DAYS} 天沒有公告。`
        : status?.error ? '公告更新失敗，會自動再試。' : '正在抓取公告…');
    }
    return [
      el('p', { class: 'hint' }, status?.error === 'invalidtoken'
        ? '帳號連結已失效，重新連結後才會更新公告。' : '連結 Moodle 帳號後，這裡會顯示各課程的最新公告。'),
      el('p', { class: 'actions' },
        el('button', {
          type: 'button', class: 'quiet', 'data-key': 'settings',
          onclick: () => { if (TBM.alive()) ext.runtime.sendMessage({ type: 'tbm:settings' }).catch(console.warn); }
        }, '前往設定'),
        el('button', {
          type: 'button', class: 'quiet', 'data-key': 'hide',
          onclick: () => { if (TBM.alive()) ext.storage.local.set({ newsHintHidden: true }).catch(console.warn); }
        }, '不顯示這塊'))
    ];
  }

  function render() {
    if (!view) return;
    const now = Date.now();
    const items = TBM.recentNews(state['cache:news']?.value.items ?? [], now);
    const unread = items.filter(item => item.unread);
    const shown = expanded ? items : items.slice(0, MAX_ITEMS);
    TBM.redraw(view, el('section', { class: 'news', 'aria-label': '課程公告' },
      el('h3', {}, unread.length > 0 ? '新公告' : '公告'),
      items.length === 0 ? emptyNote() : [el('ul', {}, shown.map(item => row(item, now))), el('p', { class: 'actions' },
        items.length > MAX_ITEMS && el('button', {
          type: 'button', class: 'quiet', 'data-key': 'all', 'aria-expanded': String(expanded),
          onclick: () => { expanded = !expanded; render(); }
        }, expanded ? '收合' : `看全部 ${items.length} 則`),
        unread.length > 0 && el('button', {
          type: 'button', class: 'quiet', 'data-key': 'read', onclick: () => markRead(unread.map(item => item.id)).catch(console.warn)
        }, '全部標為已讀'))]));
    view.host.hidden = !ready || (items.length === 0 && !state.backgroundAccount && state.newsHintHidden);
  }

  TBM.onReady(async () => {
    if (!TBM.isMainPage() || !TBM.getSesskey()) return;
    // Opening an announcement any other way (mail, the forum itself) also counts as reading it.
    if (location.pathname === '/mod/forum/discuss.php') {
      await markRead([Number(new URLSearchParams(location.search).get('d'))]);
      return;
    }
    view = TBM.homeView('news');
    if (!view) return;
    const load = async () => { state = await ext.storage.local.get(KEYS); render(); };
    ext.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && Object.keys(KEYS).some(key => key in changes)) load().catch(console.warn);
    });
    await Promise.all([load(), view.ready]);
    ready = true;
    render();
  });
})(globalThis.TBM ??= {});
