// Everything Moodle puts on the home pages: on the front page it moves into collapsible sections
// (TBM.homeFold), which are all that page shows. The dashboard's blocks are listed there too, and
// are not shown on the dashboard itself.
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
    // The right column: every block except "我的課程", which the dashboard's course list replaces.
    if (fold('info', '校務資訊', [...document.querySelectorAll('#block-region-side-pre > .block:not(.block_course_list)')])) {
      document.body.classList.add('tbm-side-folded');
    }
  }

  function tidyDashboard() {
    if (document.body.classList.contains('editing')) return; // 自訂本頁 needs the blocks
    for (const node of document.querySelectorAll(`#region-main .fpwonderbox, ${OVERVIEW}, ${SIDE}`)) node.classList.add('tbm-moved');
    document.body.classList.add('tbm-side-folded');
  }

  // ----- the dashboard's blocks on the front page -----

  const OVERVIEW = '#block-region-content > .block';
  const SIDE = '#block-region-side-pre > .block';

  /**
   * Moodle puts these blocks on the dashboard only, and its scripts fill them in. So the section
   * shows the dashboard itself in a frame, cut down to the blocks that match `selector`. It loads
   * when the section is first opened; until then it costs no request.
   */
  function dashboardFold(key, title, selector) {
    const details = TBM.homeFold(key, title);
    details?.addEventListener('toggle', () => {
      if (!details.open || details.querySelector('iframe')) return;
      const note = el('p', { class: 'tbm-frame-note' }, '載入中…');
      const frame = el('iframe', { class: 'tbm-frame', title, src: '/my/' });
      frame.addEventListener('load', () => {
        if (showBlocks(frame, selector)) return note.remove();
        frame.remove(); // the next opening tries again
        note.replaceChildren('讀不到這個區塊，請到', el('a', { href: '/my/' }, '個人化首頁'), '看看是否還在登入狀態。');
      });
      details.querySelector('.tbm-frame-note')?.remove();
      details.append(note, frame);
    });
  }

  /** Leave only the matching blocks of the framed dashboard, in our style. False if there are none. */
  function showBlocks(frame, selector) {
    const doc = frame.contentDocument;
    const blocks = doc?.body?.id === 'page-my-index' ? [...doc.querySelectorAll(selector)] : [];
    if (blocks.length === 0) return false;

    // Content scripts and their styles do not run in frames.
    const html = doc.documentElement;
    const copyMode = () => { html.dataset.bgtheme = document.documentElement.dataset.bgtheme ?? 'light'; };
    copyMode();
    new MutationObserver(copyMode).observe(document.documentElement, { attributeFilter: ['data-bgtheme'] });
    const styles = [...TBM.ext.runtime.getManifest().content_scripts[0].css, 'styles/dark.css'].map(path => {
      const link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.href = TBM.ext.runtime.getURL(path);
      return link;
    });
    const base = doc.createElement('base');
    base.target = '_top'; // links open in the page, not in the frame
    doc.head.append(base, ...styles);

    TBM.markBody(doc.body);

    // Keep the blocks and what contains them. Moodle adds its dialogs to <body> later, so those show.
    const path = new Set();
    for (const block of blocks) {
      for (let node = block.parentElement; node && node !== html; node = node.parentElement) path.add(node);
    }
    for (const node of path) {
      node.classList.add('tbm-frame-path');
      for (const child of node.children) if (!path.has(child) && !blocks.includes(child)) child.classList.add('tbm-moved');
    }
    for (const block of blocks) block.classList.add('tbm-framed-block');
    if (blocks.length === 1) blocks[0].querySelector('.card-title')?.classList.add('tbm-moved'); // the section's own title says it
    html.classList.add('tbm-framed', 'appearance-ready');

    const fit = () => {
      const dialog = doc.body.classList.contains('modal-open') ? 520 : 0;
      frame.style.height = Math.max(Math.ceil(doc.body.getBoundingClientRect().height), dialog) + 'px';
    };
    new ResizeObserver(fit).observe(doc.body);
    new MutationObserver(fit).observe(doc.body, { attributeFilter: ['class'] });
    Promise.all(styles.map(link => new Promise(done => { link.onload = link.onerror = done; })))
      .then(() => { frame.classList.add('tbm-frame-ready'); fit(); });
    return true;
  }

  TBM.onReady(() => {
    if (!TBM.isMainPage() || !TBM.getSesskey()) return;
    if (TBM.isDashboard()) return tidyDashboard();
    if (document.body.id !== 'page-site-index') return;
    fold('shortcuts', '學校連結', [document.querySelector('#region-main .fpwonderbox')]);
    dashboardFold('calendar', '行事曆與時間軸', SIDE);
    dashboardFold('overview', '課程總覽（Moodle 原本的）', OVERVIEW);
    tidyFrontPage();
    document.documentElement.classList.add('tbm-home-ready');
    document.documentElement.classList.remove('tbm-pending'); // see setting.js
  });
})(globalThis.TBM ??= {});
