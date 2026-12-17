const main = document.querySelector('main');
const queryInput = document.querySelector('#query');
const storageKey = 'vuuf-repo-reading:v1';
const number = new Intl.NumberFormat('vi');
const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
let catalog;
let activeReader = null;
let readerMode = null;
let routeVersion = 0;
let observer;
let storageNoticeShown = false;
const manifestCache = new Map();

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null) node.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child !== null && child !== undefined) node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

function notice(text) {
  const node = document.querySelector('#notice');
  node.textContent = text;
  node.hidden = false;
}

function readHistory() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([id, entry]) => {
      const series = catalog?.series.find((s) => s.id === id);
      const chapter = series?.chapters.find((c) => c.id === entry?.chapter);
      return chapter && Number.isInteger(entry.page) && entry.page >= 0 && entry.page < chapter.pageCount;
    }));
  } catch { return {}; }
}

function writeHistory(value) {
  try { localStorage.setItem(storageKey, JSON.stringify(value)); }
  catch {
    if (!storageNoticeShown) { notice('Trình duyệt không cho lưu tiến độ. Bạn vẫn có thể đọc và sao chép liên kết trang hiện tại.'); storageNoticeShown = true; }
  }
}

function remember(series, chapter, page) {
  const history = readHistory();
  history[series.id] = { chapter: chapter.id, page, updatedAt: Date.now() };
  writeHistory(history);
}

const seriesLink = (series) => `#/truyen/${encodeURIComponent(series.id)}`;
const readerLink = (series, chapter, page = 0) => `#/doc/${encodeURIComponent(series.id)}/${encodeURIComponent(chapter.id)}?trang=${page + 1}`;
const safeSource = (value) => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; } };

function picture(src, alt, attrs = {}) {
  const image = el('img', { src, alt, decoding: 'async', ...attrs });
  image.addEventListener('error', () => {
    if (image.nextElementSibling?.classList.contains('image-error')) return;
    const retry = el('button', { type: 'button', onclick: () => { box.remove(); image.src = src; } }, 'Thử tải lại ảnh');
    const box = el('div', { class: 'image-error' }, el('p', {}, `Chưa tải được ảnh: ${alt}.`), retry);
    image.after(box);
  });
  return image;
}

function showError(message) {
  main.replaceChildren(el('section', { class: 'empty' }, el('h1', {}, 'Chưa mở được nội dung'), el('p', {}, message), el('a', { href: '#/', class: 'button primary' }, 'Về kho truyện'), el('button', { type: 'button', onclick: () => location.reload() }, 'Tải lại')));
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Không tải được dữ liệu (${response.status}). Hãy thử tải lại trang.`);
  return response.json();
}

async function getManifest(chapter) {
  if (!manifestCache.has(chapter.manifest)) {
    const manifest = await getJson(chapter.manifest);
    // Chỉ giữ một chương, tránh tích lũy bộ nhớ sau nhiều lượt đọc.
    manifestCache.clear();
    manifestCache.set(chapter.manifest, manifest);
  }
  return manifestCache.get(chapter.manifest);
}

function resumeLink(series, label = 'Đọc từ đầu') {
  const saved = readHistory()[series.id];
  const chapter = series.chapters.find((c) => c.id === saved?.chapter) || series.chapters[0];
  return el('a', { class: 'button primary', href: readerLink(series, chapter, saved?.page || 0) }, saved ? 'Đọc tiếp' : label);
}

function card(series) {
  return el('article', { class: 'series-card' },
    el('a', { href: seriesLink(series), class: 'card-cover', tabindex: '-1', 'aria-hidden': 'true' }, picture(series.cover, '', { loading: 'lazy' }), el('span', { class: 'cover-label' }, `${number.format(series.chapters.length)} tập`)),
    el('div', { class: 'card-copy' }, el('p', { class: 'eyebrow' }, series.genres.slice(0, 2).join(' · ')),
      el('h3', {}, el('a', { href: seriesLink(series) }, series.title)), el('p', { class: 'muted' }, series.author),
      el('div', { class: 'card-actions' }, el('a', { href: seriesLink(series), class: 'text-link' }, 'Xem các tập'), resumeLink(series, 'Đọc ngay'))));
}

function showCatalog(term = '', home = false) {
  const filtered = catalog.series.filter((s) => normalize(`${s.title} ${s.author}`).includes(normalize(term)));
  const totalChapters = catalog.series.reduce((sum, s) => sum + s.chapters.length, 0);
  main.replaceChildren(el('div', { class: 'greeting' }, el('div', {}, el('p', { class: 'eyebrow' }, 'GÓC ĐỌC TRUYỆN CỦA BẠN'), el('h1', {}, term ? `Tìm truyện: ${term}` : 'Một chuyến phiêu lưu mới?')), el('span', { class: 'greeting-mark', 'aria-hidden': 'true' }, 'v!')));
  if (home && !term) {
    const featured = catalog.series.find((s) => s.id === 'dung-si-hesman') || catalog.series[0];
    main.append(el('section', { class: 'hero', 'aria-label': 'Truyện nổi bật trong kho' },
      el('div', { class: 'hero-copy' }, el('span', { class: 'sticker' }, 'MỞ TRANG · MỞ THẾ GIỚI'), el('h2', {}, featured.title), el('p', {}, `Cùng ${featured.author || 'những nhân vật yêu thích'} bước vào cuộc phiêu lưu qua từng trang truyện.`), resumeLink(featured, 'Bắt đầu đọc'), el('p', { class: 'hero-meta' }, `${number.format(featured.chapters.length)} tập có trong kho`)),
      el('a', { href: seriesLink(featured), class: 'hero-art', 'aria-label': `Xem ${featured.title}` }, picture(featured.cover, `Bìa ${featured.title}`, { fetchpriority: 'high' }))));
    main.append(el('div', { class: 'shelf-note' }, el('strong', {}, `${number.format(catalog.series.length)} bộ truyện · ${number.format(totalChapters)} tập`), el('span', {}, 'Chọn truyện. Mở trang. Bắt đầu chuyến đi.')));
  }
  main.append(el('div', { class: 'section-heading' }, el('h2', {}, term ? 'Kết quả tìm kiếm' : 'Có gì trong kho?'), el('span', {}, `${filtered.length} bộ truyện`)));
  if (!filtered.length) main.append(el('p', { class: 'empty' }, 'Chưa tìm thấy truyện. Hãy thử tên không dấu hoặc tên tác giả.'));
  else main.append(el('div', { class: 'series-grid' }, filtered.map(card)));
}

function showSeries(series) {
  const chapters = el('div', { class: 'chapter-grid' });
  const chapterCount = el('span', { class: 'muted', role: 'status' });
  const saved = readHistory()[series.id];
  function drawChapters(term = '') {
    const matches = series.chapters.filter((c) => normalize(`${c.title} ${c.number}`).includes(normalize(term)));
    chapterCount.textContent = `${matches.length} tập`;
    chapters.replaceChildren(...matches.map((chapter) => el('a', { class: `chapter${saved?.chapter === chapter.id ? ' current' : ''}`, href: readerLink(series, chapter) }, el('strong', {}, chapter.title), el('span', {}, `${chapter.pageCount} trang${saved?.chapter === chapter.id ? ' · Đang đọc' : ''}`))));
    if (!matches.length) chapters.append(el('p', {}, 'Không có tập phù hợp.'));
  }
  drawChapters();
  const search = el('input', { type: 'search', placeholder: 'Tên hoặc số tập…', 'aria-label': 'Tìm tập', oninput: (event) => drawChapters(event.target.value) });
  const source = safeSource(series.sourceUrl);
  main.replaceChildren(el('a', { href: '#/kho-truyen', class: 'text-link' }, 'Về kho truyện'),
    el('section', { class: 'series-heading' }, el('div', { class: 'detail-cover' }, picture(series.cover, `Bìa ${series.title}`)),
      el('div', {}, el('p', { class: 'eyebrow' }, series.genres.join(' · ')), el('h1', {}, series.title), el('p', { class: 'author' }, series.author), el('p', { class: 'muted' }, series.description),
        el('p', {}, `${number.format(series.chapters.length)} tập · ${number.format(series.pageCount)} trang trong kho`), resumeLink(series),
        el('p', { class: 'attribution' }, series.attribution, source ? [' · ', el('a', { href: source, target: '_blank', rel: 'noopener noreferrer' }, 'Nguồn nội dung')] : null))),
    el('section', { class: 'chapter-section' }, el('div', { class: 'section-heading' }, el('h2', {}, 'Chọn một tập'), chapterCount), search, chapters));
}

function showLibrary() {
  const history = readHistory();
  const entries = Object.entries(history).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  main.replaceChildren(el('p', { class: 'eyebrow' }, 'TIẾP TỤC CHUYẾN ĐI'), el('h1', {}, 'Trang sách đang chờ bạn'), el('p', { class: 'muted' }, 'Vị trí đọc được lưu trên trình duyệt này.'));
  if (!entries.length) { main.append(el('div', { class: 'empty' }, el('h2', {}, 'Câu chuyện bắt đầu từ trang đầu'), el('p', {}, 'Mở một tập truyện, rồi quay lại đây để đọc tiếp.'), el('a', { class: 'button primary', href: '#/kho-truyen' }, 'Chọn truyện'))); return; }
  for (const [id, saved] of entries) {
    const series = catalog.series.find((s) => s.id === id);
    const chapter = series.chapters.find((c) => c.id === saved.chapter);
    main.append(el('article', { class: 'reading-entry' }, picture(series.cover, '', { loading: 'lazy' }), el('div', {}, el('h2', {}, series.title), el('p', {}, `${chapter.title} · Trang ${saved.page + 1}/${chapter.pageCount}`), resumeLink(series)), el('button', { type: 'button', 'aria-label': `Xóa tiến độ ${series.title}`, onclick: () => { const next = readHistory(); delete next[id]; writeHistory(next); if (readHistory()[id]) return; showLibrary(); } }, 'Xóa tiến độ')));
  }
}

function showReader(series, chapter, manifest, requestedPage) {
  const page = Math.max(0, Math.min(manifest.pages.length - 1, requestedPage));
  const mode = readerMode || (series.layout === 'vertical' ? 'vertical' : 'paged');
  const chapterIndex = series.chapters.indexOf(chapter);
  const previousChapter = series.chapters[chapterIndex - 1];
  const nextChapter = series.chapters[chapterIndex + 1];
  activeReader = { series, chapter, manifest, page, mode };
  remember(series, chapter, page);
  document.title = `${chapter.title} · ${series.title} · Comic Vuuf`;
  const pageSelect = el('select', { 'aria-label': 'Chọn trang', onchange: (event) => { location.hash = readerLink(series, chapter, Number(event.target.value)); } }, manifest.pages.map((_, i) => el('option', { value: i }, `Trang ${i + 1} / ${manifest.pages.length}`)));
  pageSelect.value = String(page);
  const chapterSelect = el('select', { 'aria-label': 'Chọn tập', onchange: (event) => { location.hash = readerLink(series, series.chapters.find((c) => c.id === event.target.value)); } }, series.chapters.map((c) => el('option', { value: c.id }, c.title)));
  chapterSelect.value = chapter.id;
  const modeSelect = el('select', { 'aria-label': 'Cách đọc', onchange: (event) => {
    readerMode = event.target.value;
    observer?.disconnect();
    showReader(series, chapter, manifest, activeReader.page);
  } }, el('option', { value: 'paged' }, 'Từng trang'), el('option', { value: 'vertical' }, 'Cuộn dọc'));
  modeSelect.value = mode;
  const next = el('button', { type: 'button', onclick: () => turnPage(1) }, 'Trang sau');
  const previous = el('button', { type: 'button', onclick: () => turnPage(-1) }, 'Trang trước');
  const counter = el('p', { class: 'reader-counter', role: 'status', 'aria-live': 'polite' });
  function updateControls(index) {
    pageSelect.value = String(index);
    previous.disabled = index === 0;
    next.disabled = index === manifest.pages.length - 1;
    counter.textContent = `Trang ${index + 1} / ${manifest.pages.length}`;
  }
  updateControls(page);
  const stage = el('div', { class: `reader-stage ${mode}` });
  main.replaceChildren(el('a', { class: 'text-link', href: seriesLink(series) }, `Mục lục · ${series.title}`), el('h1', { class: 'reader-title' }, chapter.title),
    el('div', { class: 'reader-toolbar' }, el('label', {}, 'Tập', chapterSelect), el('label', {}, 'Trang', pageSelect), el('label', {}, 'Cách đọc', modeSelect)),
    el('div', { class: 'page-navigation' }, previous, counter, next), stage);
  const chapterNav = el('nav', { class: 'chapter-navigation', 'aria-label': 'Chuyển tập' },
    previousChapter ? el('a', { class: 'button', href: readerLink(series, previousChapter) }, 'Tập trước') : el('span', { class: 'muted' }, 'Đây là tập đầu trong kho'),
    el('a', { class: 'button', href: seriesLink(series) }, 'Mục lục'),
    nextChapter ? el('a', { class: 'button primary', href: readerLink(series, nextChapter) }, 'Tập tiếp theo') : el('span', { class: 'muted' }, 'Bạn đã đến tập cuối trong kho'));
  main.append(chapterNav, el('p', { class: 'reader-hint' }, `Dùng phím trái / phải để đổi trang${series.readingDirection === 'rtl' ? ' theo chiều đọc manga (phải sang trái)' : ''}. Có thể phóng to bằng cử chỉ hoặc chức năng zoom của trình duyệt.`));
  if (mode === 'paged') {
    stage.append(picture(manifest.pages[page].src, `${chapter.title}, trang ${page + 1}`, { fetchpriority: 'high' }));
  } else {
    let loaded = page;
    const more = el('button', { type: 'button', class: 'load-more', onclick: () => appendPages() }, 'Tải thêm trang');
    observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.target.getBoundingClientRect().top - b.target.getBoundingClientRect().top)[0];
      if (!visible || !activeReader || activeReader.chapter !== chapter) return;
      const index = Number(visible.target.dataset.page);
      activeReader.page = index;
      remember(series, chapter, index);
      updateControls(index);
      history.replaceState(null, '', readerLink(series, chapter, index));
    }, { rootMargin: '-15% 0px -40% 0px', threshold: 0 });
    function appendPages() {
      const end = Math.min(loaded + 12, manifest.pages.length);
      for (; loaded < end; loaded++) {
        const figure = el('figure', { 'data-page': loaded }, picture(manifest.pages[loaded].src, `${chapter.title}, trang ${loaded + 1}`, { loading: loaded === page ? 'eager' : 'lazy' }), el('figcaption', {}, `${loaded + 1} / ${manifest.pages.length}`));
        stage.insertBefore(figure, more.parentNode ? more : null);
        observer.observe(figure);
      }
      if (loaded < manifest.pages.length) { more.textContent = `Tải thêm trang (${loaded}/${manifest.pages.length})`; stage.append(more); }
      else more.remove();
    }
    appendPages();
  }
}

function turnPage(delta) {
  if (!activeReader) return;
  const { series, chapter, manifest, page } = activeReader;
  const target = page + delta;
  if (target >= 0 && target < manifest.pages.length) location.hash = readerLink(series, chapter, target);
}

async function route() {
  const version = ++routeVersion;
  observer?.disconnect();
  activeReader = null;
  document.title = 'Comic Vuuf · Mỗi trang, một thế giới mới';
  main.setAttribute('aria-busy', 'true');
  try {
    if (!catalog) catalog = await getJson('./catalog.json');
    if (version !== routeVersion) return;
    const [pathname, search = ''] = location.hash.slice(1).split('?');
    const parts = (pathname || '/').split('/').filter(Boolean).map(decodeURIComponent);
    const params = new URLSearchParams(search);
    const term = params.get('q') || '';
    queryInput.value = term;
    const nav = parts[0] === 'thu-vien' ? 'library' : parts.length ? 'catalog' : 'home';
    document.querySelectorAll('[data-nav]').forEach((a) => { if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (!parts.length || parts[0] === 'kho-truyen') showCatalog(term, !parts.length);
    else if (parts[0] === 'thu-vien') showLibrary();
    else {
      const series = catalog.series.find((s) => s.id === parts[1]);
      if (!series) throw new Error('Bộ truyện này không có trong kho.');
      if (parts[0] === 'truyen') showSeries(series);
      else if (parts[0] === 'doc') {
        const chapter = series.chapters.find((c) => c.id === parts[2]);
        if (!chapter) throw new Error('Tập truyện này chưa có trong kho.');
        main.replaceChildren(el('p', { class: 'empty' }, 'Đang mở tập truyện…'));
        const manifest = await getManifest(chapter);
        if (version !== routeVersion) return;
        const value = params.get('trang');
        const requested = /^[1-9]\d*$/.test(value || '') && Number.isSafeInteger(Number(value)) ? Number(value) - 1 : 0;
        showReader(series, chapter, manifest, requested);
        history.replaceState(null, '', readerLink(series, chapter, activeReader.page));
      } else throw new Error('Đường dẫn không hợp lệ.');
    }
    if (version !== routeVersion) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    main.focus({ preventScroll: true });
  } catch (error) { if (version === routeVersion) showError(error.message); }
  finally { if (version === routeVersion) main.setAttribute('aria-busy', 'false'); }
}

document.querySelector('#search').addEventListener('submit', (event) => {
  event.preventDefault();
  const term = queryInput.value.trim();
  location.hash = term ? `#/kho-truyen?q=${encodeURIComponent(term)}` : '#/kho-truyen';
});
document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
  main.scrollIntoView();
});
document.addEventListener('keydown', (event) => {
  if (!activeReader || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target.closest('input, select, textarea, button, [contenteditable]')) return;
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const direction = activeReader.series.readingDirection === 'rtl' ? -1 : 1;
  turnPage(event.key === 'ArrowRight' ? direction : -direction);
});
window.addEventListener('hashchange', route);
route();
