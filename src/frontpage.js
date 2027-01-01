// Front page and dashboard: everything Moodle puts there besides our own panels moves into
// collapsed sections under 更多 (TBM.homeFold).
(function (TBM) {
  const el = TBM.el;

  function fold(key, title, nodes) {
    nodes = nodes.filter(Boolean);
    return nodes.length > 0 && TBM.homeFold(key, title, ...nodes);
  }

  /** "5篇未閱讀的貼文" markers in the site forums, summed. */
  function unreadCount(root) {
    let total = 0;
    for (const marker of root.querySelectorAll('.unread')) {
      total += Number(marker.textContent.match(/\d+/)?.[0] ?? 0);
    }
    return total;
  }

  function tidyFrontPage() {
    const main = document.querySelector('#region-main [role="main"]');
    if (!main) return;
    const topic = main.querySelector('.sitetopic');
    const unread = topic ? unreadCount(topic) : 0;
    fold('news', ['網站公告與討論區', unread > 0 && el('span', { class: 'tbm-fold-count' }, `${unread} 篇未讀`)], [topic]);
    fold('site-courses', '課程類別與搜尋', [
      document.getElementById('frontpage-category-names'),
      document.getElementById('coursesearch')?.closest('.box')
    ]);
    // The right column: every block except "我的課程", which our course list replaces.
    if (fold('info', '校務資訊', [...document.querySelectorAll('#block-region-side-pre > .block:not(.block_course_list)')])) {
      document.body.classList.add('tbm-side-folded');
    }
  }

  function tidyDashboard() {
    fold('overview', '課程總覽（Moodle 原本的）', [...document.querySelectorAll('#block-region-content > .block')]);
    if (fold('calendar', '行事曆與時間軸', [...document.querySelectorAll('#block-region-side-pre > .block')])) {
      document.body.classList.add('tbm-side-folded');
    }
  }

  TBM.onReady(() => {
    if (!TBM.isMainPage() || !TBM.getSesskey() || !TBM.isHomePage()) return;
    fold('shortcuts', '學校連結', [document.querySelector('#region-main .fpwonderbox')]);
    if (document.body.id === 'page-site-index') tidyFrontPage();
    else tidyDashboard();
  });
})(globalThis.TBM ??= {});
