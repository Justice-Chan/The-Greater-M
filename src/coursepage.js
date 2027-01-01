// Inside a course: a readable page title instead of "1151_資訊安全 INFORMATION SECURITY".
(function (TBM) {
  const el = TBM.el;

  /** "1151_資訊安全 INFORMATION SECURITY" → 資訊安全, with the English name as a subtitle. */
  function tidyTitle() {
    const heading = document.querySelector('#page-header .page-header-headings h1');
    if (!heading) return;
    const fullname = heading.textContent.trim();
    const parsed = TBM.parseCourseName(fullname);
    if (!parsed.semester || !parsed.zh) return; // not an NCKU course name: leave it alone
    heading.title = fullname;
    heading.replaceChildren(
      el('span', { class: 'tbm-course-title' }, parsed.zh),
      el('span', { class: 'tbm-course-subtitle' },
        [parsed.en, TBM.formatSemester(parsed.semester)].filter(Boolean).join(' · ')));
    // The breadcrumb names the course by its code (1151_F731200).
    const crumb = document.querySelector(`#page-navbar .breadcrumb a[title="${CSS.escape(fullname)}"]`);
    if (crumb) crumb.textContent = parsed.zh;
  }

  // ----- section contents: a sticky row of chips above the course's topics -----

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /**
   * Sections worth jumping to: not section 0 (the unnamed general section at the top),
   * not empty placeholders. (The theme marks every .sectionname hidden, so that says nothing.)
   */
  function namedSections() {
    return [...document.querySelectorAll('.course-content li.section.main[id^="section-"]')]
      .filter(section => {
        if (section.id === 'section-0' || !section.querySelector('.sectionname')?.textContent.trim()) return false;
        return section.querySelector('.activity') || section.querySelector('.summary')?.textContent.trim();
      })
      .map(section => ({ id: section.id, title: section.querySelector('.sectionname').textContent.trim(), node: section }));
  }

  function mountContents() {
    if (!document.body.id.startsWith('page-course-view') || document.body.classList.contains('editing')) return;
    const sections = namedSections();
    const main = document.getElementById('region-main');
    if (sections.length < 3 || !main) return;

    const toc = TBM.createShadowHost('toc');
    let active = null;
    const links = sections.map(section => el('a', {
      href: '#' + section.id,
      onclick: event => {
        event.preventDefault();
        section.node.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
        history.replaceState(null, '', '#' + section.id);
        setActive(section.id);
      }
    }, section.title));
    const scroller = el('ol', {}, links.map(link => el('li', {}, link)));
    toc.content.append(el('nav', { class: 'toc', 'aria-label': '章節' }, scroller));

    function setActive(id) {
      if (id === active) return;
      active = id;
      for (const link of links) {
        const current = link.getAttribute('href') === '#' + id;
        if (current) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
        // Keep the current chip in view without scrolling the page itself.
        if (current) {
          const left = link.offsetLeft - scroller.clientWidth / 2 + link.offsetWidth / 2;
          scroller.scrollTo({ left, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        }
      }
    }

    // The section under the bar is the current one.
    let queued = false;
    function track() {
      queued = false;
      // A little past the scroll-margin-top gap, so a section jumped to counts as current.
      const line = toc.host.getBoundingClientRect().bottom + 48;
      let current = sections[0];
      for (const section of sections) {
        if (section.node.getBoundingClientRect().top <= line) current = section;
      }
      setActive(current.id);
    }
    addEventListener('scroll', () => {
      if (!queued) { queued = true; requestAnimationFrame(track); }
    }, { passive: true });

    main.prepend(toc.host);
    document.body.classList.add('tbm-toc');
    toc.ready.then(() => { toc.host.hidden = false; track(); });
  }

  TBM.onReady(() => {
    if (!TBM.isMainPage() || !TBM.currentCourseId()) return;
    tidyTitle();
    mountContents();
  });
})(globalThis.TBM ??= {});
