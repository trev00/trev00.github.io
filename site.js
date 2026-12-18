const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

// The public pages. A page is on trevortuck.com if and only if it's listed here:
// scripts/publish.py publishes exactly these folders. Private pages go in drafts.js.
const PAGES = [
  // Home is '/' — the page itself lives in index.html, which the server serves there.
  // Every other page is a folder's index.html, served at '/folder/'.
  { href: '/',                          title: 'Home',                     model: '/shared/models/head-tube-lug.glb' },
  { href: '/lattice-structures/',       title: 'Lattice Structures',       model: '/lattice-structures/models/bcc-lattice.glb' },
  { href: '/fishing/',                  title: 'Fishing',                  model: '/fishing/models/taiyaki-bowl.glb' },
  { href: '/longshore-casual/',         title: 'Longshore Casual',         model: '/longshore-casual/models/shipping-container.glb' },
];

// drafts.js is never published, so the live site never asks for it. The catch
// covers previewing the published copy on localhost, where it doesn't exist.
const DRAFTS = LOCAL ? await import('/drafts.js').then((m) => m.default, (err) => {
  console.warn('drafts.js did not load; showing public pages only.', err);
  return [];
}) : [];
const ALL = [...PAGES, ...DRAFTS];

// A folder's '/index.html' and its '/' are the same page ('/fishing/index.html'
// is '/fishing/'), so normalize to '/' and the page stays highlighted whichever
// one you arrived by.
const path = location.pathname.replace(/\/index\.html$/, '/');
// Decode both sides so a folder name with a space still matches location.pathname,
// which comes back percent-encoded.
const decoded = decodeURIComponent(path);
const current = ALL.find((p) => decodeURIComponent(p.href) === decoded);

// A page may name a group. The sidebar shows one entry per group, under the
// group's name and linking to its first page, and every page in the group gets
// a row of links to the group's pages above its content. A page with no group
// is an entry of its own.
const ENTRIES = [];
for (const p of ALL) {
  const entry = p.group && ENTRIES.find((e) => e.group === p.group);
  if (entry) entry.pages.push(p);
  else ENTRIES.push({ group: p.group, href: p.href, title: p.group || p.title, pages: [p] });
}
const group = ENTRIES.find((e) => e.pages.length > 1 && e.pages.includes(current));

const sidebar = document.getElementById('sidebar');
if (sidebar) {
  sidebar.className = 'sidebar';
  sidebar.innerHTML = `
    <a class="fullname" href="/">Trevor Tuck</a>
    <div class="contact">
      <p>Mechanical Engineer</p>
      <p><a href="https://www.linkedin.com/in/trevor-tuck-00-/" target="_blank" rel="noopener">linkedin</a></p>
      <p><a href="https://github.com/trev00" target="_blank" rel="noopener">github</a></p>
    </div>
    ${current?.model ? `<div class="highlight" data-model="${current.model}" data-lock></div>` : ''}
    <nav><ul>${ENTRIES.map((e) => `
      <li><a href="${e.href}"${e.pages.includes(current) ? ' aria-current="page"' : ''}>${e.title}${
        e.pages.every((p) => DRAFTS.includes(p)) ? ' <span class="private-tag">private</span>' : ''}</a></li>`
    ).join('')}
    </ul></nav>`;
}

// The group's link row, first thing in the article. Each link is a page of its
// own; nothing is switched in place.
const article = document.querySelector('article');
if (group && article) {
  article.insertAdjacentHTML('afterbegin', `
    <nav class="group-links" aria-label="${group.title} pages">${group.pages.map((p) =>
      `<a href="${p.href}"${p === current ? ' aria-current="page"' : ''}>${p.title}</a>`
    ).join('')}</nav>`);
}

const io = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    io.unobserve(target);
    // Imported here, not at the top, so loading three.js doesn't hold up the
    // page's other modules (the fishing map waits on this one otherwise).
    import('/shared/viewer.js').then(({ createViewer }) => {
      // data-lock => rotate only, so the sidebar model holds a constant size.
      // data-zoom="1.4" => start that much closer than the fit-everything view.
      createViewer(target, target.dataset.model, {
        lock: 'lock' in target.dataset,
        zoom: Number(target.dataset.zoom) || 1,
      });
    });
  }
}, { rootMargin: '200px' });

document.querySelectorAll('[data-model]').forEach((el) => io.observe(el));
