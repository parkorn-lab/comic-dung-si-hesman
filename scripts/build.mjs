import { readdir, readFile, mkdir, writeFile, copyFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const imagePattern = /\.(?:jpe?g|png|webp|avif|gif)$/i;
const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
const sort = (items) => items.sort((a, b) => collator.compare(a.name, b.name));
const urlPath = (...parts) => parts.map(encodeURIComponent).join('/');

async function json(file) {
  // Một số công cụ Windows ghi UTF-8 BOM.
  return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
}

async function optionalJson(file) {
  try { return await json(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export function mediaBaseFromEnv(env = process.env) {
  if (env.MEDIA_BASE_URL) {
    const url = new URL(env.MEDIA_BASE_URL);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error('MEDIA_BASE_URL phải là URL HTTPS công khai, không query/hash hoặc thông tin đăng nhập.');
    }
    return `${url.href.replace(/\/$/, '')}/`;
  }
  if (env.GITHUB_ACTIONS === 'true') {
    if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? '') || !/^[a-f0-9]{40}$/i.test(env.GITHUB_SHA ?? '')) {
      throw new Error('Thiếu GITHUB_REPOSITORY hoặc GITHUB_SHA hợp lệ.');
    }
    return `https://raw.githubusercontent.com/${env.GITHUB_REPOSITORY}/${env.GITHUB_SHA}/`;
  }
  return './_media/';
}

export async function buildSite({ contentRoot = projectRoot, output = path.join(projectRoot, 'dist'), mediaBase = mediaBaseFromEnv() } = {}) {
  const outputPath = path.resolve(output);
  const contentPath = path.resolve(contentRoot);
  // Chỉ dọn thư mục đầu ra chuyên dụng của project, không chạm nội dung truyện.
  if (outputPath !== path.join(projectRoot, 'dist')) throw new Error('Đầu ra phải là dist/ của project.');
  const seriesList = [];
  const manifests = [];
  const warnings = [];
  let imageBytes = 0;
  for (const seriesDir of sort((await readdir(contentPath, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')))) {
    const base = path.join(contentPath, seriesDir.name);
    if (path.resolve(base) === outputPath) continue;
    const catalog = await optionalJson(path.join(base, 'catalog.json'));
    const series = await optionalJson(path.join(base, 'series.json'));
    if (!catalog && !series) continue;
    const metadata = { ...catalog, ...series };
    const chapterMetadata = new Map((metadata.chapters || []).map((chapter) => [chapter.slug || chapter.id, chapter]));
    const chapters = [];
    for (const chapterDir of sort((await readdir(base, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')))) {
      const directory = path.join(base, chapterDir.name);
      const files = sort((await readdir(directory, { withFileTypes: true })).filter((e) => e.isFile() && imagePattern.test(e.name)));
      if (!files.length) { warnings.push(`${seriesDir.name}/${chapterDir.name}: chưa có ảnh, không hiển thị.`); continue; }
      const info = { ...chapterMetadata.get(chapterDir.name), ...await optionalJson(path.join(directory, 'chapter.json')) };
      const pages = [];
      for (const file of files) {
        const { size } = await stat(path.join(directory, file.name));
        if (size === 0) throw new Error(`Ảnh rỗng: ${seriesDir.name}/${chapterDir.name}/${file.name}`);
        imageBytes += size;
        pages.push({ src: `${mediaBase}${urlPath(seriesDir.name, chapterDir.name, file.name)}`, name: file.name });
      }
      const chapter = {
        id: chapterDir.name,
        title: String(info.title || chapterDir.name),
        number: Number.isFinite(info.number) ? info.number : Number(chapterDir.name.match(/\d+/)?.[0] ?? chapters.length + 1),
        sortKey: Number.isFinite(info.sortKey) ? info.sortKey : Number.isFinite(info.number) ? info.number : Number(chapterDir.name.match(/\d+/)?.[0] ?? chapters.length + 1),
        pageCount: pages.length,
        manifest: `data/${urlPath(seriesDir.name, chapterDir.name)}.json`,
      };
      chapters.push(chapter);
      manifests.push({ file: path.join('data', seriesDir.name, `${chapterDir.name}.json`), url: chapter.manifest, data: { ...chapter, pages } });
    }
    if (!chapters.length) continue;
    chapters.sort((a, b) => a.sortKey - b.sortKey || collator.compare(a.id, b.id));
    const cover = sort((await readdir(base, { withFileTypes: true })).filter((e) => e.isFile() && /^cover\.(?:jpe?g|png|webp|avif)$/i.test(e.name)))[0];
    seriesList.push({
      id: seriesDir.name, title: String(metadata.title || seriesDir.name),
      author: String(metadata.author || ''), description: String(metadata.description || ''),
      attribution: String(metadata.attribution || ''), sourceUrl: String(metadata.sourceUrl || metadata.url || ''),
      genres: Array.isArray(metadata.genres) ? metadata.genres.map((genre) => typeof genre === 'string' ? genre : String(genre?.name || genre?.label || '')).filter(Boolean) : [],
      readingDirection: metadata.readingDirection === 'rtl' ? 'rtl' : 'ltr',
      layout: metadata.layout === 'vertical' ? 'vertical' : 'paged',
      cover: cover ? `${mediaBase}${urlPath(seriesDir.name, cover.name)}` : manifests.find((m) => m.url === chapters[0].manifest).data.pages[0].src,
      pageCount: chapters.reduce((sum, c) => sum + c.pageCount, 0), chapters,
    });
  }
  if (!seriesList.length) throw new Error('Không có bộ truyện nào có series.json hoặc catalog.json và ảnh trong thư mục tập.');
  for (const name of ['index.html', 'app.js', 'styles.css', 'favicon.svg']) {
    if (!(await stat(path.join(projectRoot, 'site', name))).isFile()) throw new Error(`Thiếu tệp giao diện: site/${name}`);
  }
  // Quét/kiểm tra xong mới thay thế bản build trước.
  await rm(outputPath, { recursive: true, force: true });
  await mkdir(outputPath, { recursive: true });
  for (const name of ['index.html', 'app.js', 'styles.css', 'favicon.svg']) {
    await copyFile(path.join(projectRoot, 'site', name), path.join(outputPath, name));
  }
  await writeFile(path.join(outputPath, '.nojekyll'), '');
  const catalog = { version: 1, series: seriesList };
  await writeFile(path.join(outputPath, 'catalog.json'), JSON.stringify(catalog));
  let manifestBytes = 0;
  for (const manifest of manifests) {
    const destination = path.join(outputPath, manifest.file);
    await mkdir(path.dirname(destination), { recursive: true });
    const serialized = JSON.stringify(manifest.data);
    manifestBytes += Buffer.byteLength(serialized);
    await writeFile(destination, serialized);
  }
  const report = {
    series: seriesList.length, chapters: manifests.length,
    pages: seriesList.reduce((n, s) => n + s.pageCount, 0),
    imageMiB: Math.round(imageBytes / 1024 / 1024),
    manifestKiB: Math.round(manifestBytes / 1024), mediaBase, warnings,
  };
  await writeFile(path.join(outputPath, 'build-report.json'), JSON.stringify(report, null, 2));
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--content')) throw new Error('Dùng: node scripts/build.mjs [--content đường-dẫn]');
  console.log(JSON.stringify(await buildSite({ contentRoot: args[1] ? path.resolve(args[1]) : projectRoot }), null, 2));
}
