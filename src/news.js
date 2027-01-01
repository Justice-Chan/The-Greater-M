// Home pages: recent course announcements, beside the courses.
// The service worker fetches them (background updates, options page); without that
// there is no data and nothing is shown.
(function (TBM) {
  const ext = TBM.ext;
  const el = TBM.el;
  const MAX_ITEMS = 3;

  let news = [];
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

  function render() {
    if (!view) return;
    const now = Date.now();
    const items = TBM.recentNews(news, now);
    const unread = items.filter(item => item.unread);
    const shown = expanded ? items : items.slice(0, MAX_ITEMS);
    TBM.redraw(view, el('section', { class: 'news', 'aria-label': '課程公告' },
      el('h3', {}, unread.length > 0 ? '新公告' : '公告'),
      el('ul', {}, shown.map(item => row(item, now))),
      el('p', { class: 'actions' },
        items.length > MAX_ITEMS && el('button', {
          type: 'button', class: 'quiet', 'data-key': 'all', 'aria-expanded': String(expanded),
          onclick: () => { expanded = !expanded; render(); }
        }, expanded ? '收合' : `看全部 ${items.length} 則`),
        unread.length > 0 && el('button', {
          type: 'button', class: 'quiet', 'data-key': 'read', onclick: () => markRead(unread.map(item => item.id)).catch(console.warn)
        }, '全部標為已讀'))));
    view.host.hidden = !ready || items.length === 0;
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
    view.ready.then(() => { ready = true; render(); });

    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !('cache:news' in changes)) return;
      news = changes['cache:news'].newValue?.value.items ?? [];
      render();
    });
    const { 'cache:news': entry } = await ext.storage.local.get({ 'cache:news': null });
    news = entry?.value.items ?? [];
    render();
  });
})(globalThis.TBM ??= {});
