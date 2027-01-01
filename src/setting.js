// Applies the light/dark mode on Moodle pages and the options page.
// The options page's controls live in options.js.
// The page stays hidden until `appearance-ready`, so this is also where the first paint is
// prepared: what the feature scripts are about to replace starts out hidden, not flashing.
(function () {
  const extension = globalThis.browser ?? chrome;

  const DEFAULT_MODE = 'light';
  const REVEAL_AFTER_MS = 1500;
  const html = document.documentElement;

  function applyMode(settings) {
    html.dataset.bgtheme = settings?.mode === 'dark' ? 'dark' : DEFAULT_MODE;
  }

  /** `tbm-pending`: the home pages wait until they are rearranged; dropped after a while if they never come. */
  function prepareFirstPaint() {
    const loggedIn = !!document.querySelector('a[href*="logout.php?sesskey="]');
    if (!loggedIn || location.hostname !== 'moodle.ncku.edu.tw') return;
    if (!['page-site-index', 'page-my-index'].includes(document.body.id)) return;
    if (html.classList.contains('tbm-home-ready')) return; // the front page is often done before this
    html.classList.add('tbm-pending');
    setTimeout(() => html.classList.remove('tbm-pending'), 3000);
  }

  /**
   * Pages that share styles. The stylesheets used to repeat these id lists in every selector;
   * now the body gets one class per group. In the CSS, `:is(.tbm-p-read, #_)` keeps the weight
   * of an id selector (nothing has the id "_"), so which rule wins is unchanged.
   */
  const PAGE_GROUPS = {
    'tbm-p-read': `site-index my-index message-index my-courses course-index course-index-category
      course-search calendar-view mod-forum-index mod-forum-view mod-forum-discuss mod-assign-view
      grade-report-user-index grade-report-overview-index user-profile user-view mod-page-view
      mod-book-view mod-resource-view mod-folder-view mod-url-view course-view-topics
      course-view-weeks search-index mod-forum-search user-index course-view-participants
      course-info course-recent mod-assign-index mod-book-index mod-page-index mod-resource-index
      mod-folder-index mod-url-index mod-glossary-index mod-data-index mod-wiki-index
      mod-glossary-view mod-glossary-showentry mod-data-view mod-wiki-view`,
    'tbm-p-user': `user-profile user-view user-index user-preferences user-edit user-editadvanced user-forum
      user-editor user-language user-calendar`,
    'tbm-p-tools': `mod-questionnaire-view mod-questionnaire-index mod-attendance-view mod-attendance-index
      mod-choice-view mod-choice-index mod-quiz-view mod-quiz-index mod-lightboxgallery-view
      mod-forum-user mod-forum-post`,
    'tbm-p-account': `user-course user-portfolio user-portfoliologs user-calendar user-editor user-index
      user-profile user-edit user-preferences user-forum user-language user-view course-user
      course-resources`
  };

  /** The classes our theme needs on <body>; also used for the framed dashboard (frontpage.js). */
  function markBody(body = document.body) {
    const { classList, id } = body;
    classList.add('moodle-ncku-edu-tw');
    for (const [name, pages] of Object.entries(PAGE_GROUPS)) {
      if (pages.split(/\s+/).some(page => id === 'page-' + page)) classList.add(name);
    }
    if (id.startsWith('page-course-view-')) classList.add('tbm-p-read'); // one per course format
  }

  /** Run `fn` as soon as <body> exists, without waiting for the rest of the page. */
  function whenBody(fn) {
    if (document.body) return fn();
    const observer = new MutationObserver(() => {
      if (!document.body) return;
      observer.disconnect();
      fn();
    });
    observer.observe(html, { childList: true });
  }

  function reveal() {
    if (!html.dataset.bgtheme) applyMode(null);
    html.classList.add('appearance-ready');
  }

  async function start() {
    // Left in storage by older versions.
    extension.storage.local.remove(['customBackground', 'customHeader', 'drawerTab', 'drawerPastOpen', 'toastShownFor']).catch(console.warn);
    await settings;
    // Shown already (a slow page): hiding parts of it again would only flicker.
    if (!html.classList.contains('appearance-ready')) prepareFirstPaint();
    reveal();
  }

  // Read the settings while the page is still loading; they are ready before it is.
  const settings = extension.storage.local.get('themeSettings').catch(error => {
    console.warn(error);
    return {};
  });
  settings.then(({ themeSettings }) => applyMode(themeSettings));
  extension.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'themeSettings' in changes) applyMode(changes.themeSettings.newValue);
  });
  (globalThis.TBM ??= {}).markBody = markBody;
  whenBody(markBody);
  // Whatever happens above, never keep the page hidden for longer than this.
  setTimeout(reveal, REVEAL_AFTER_MS);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
