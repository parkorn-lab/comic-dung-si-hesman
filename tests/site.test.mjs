import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildSite, mediaBaseFromEnv, projectRoot } from '../scripts/build.mjs';

test('URL ảnh dùng đúng repo và commit, không phụ thuộc tên repo Pages', () => {
  assert.equal(mediaBaseFromEnv({}), './_media/');
  assert.equal(mediaBaseFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'owner/comic-library', GITHUB_SHA: 'a'.repeat(40) }), `https://raw.githubusercontent.com/owner/comic-library/${'a'.repeat(40)}/`);
  assert.equal(mediaBaseFromEnv({ MEDIA_BASE_URL: 'https://cdn.example.org/comics' }), 'https://cdn.example.org/comics/');
  for (const MEDIA_BASE_URL of ['http://example.org/', 'https://user:password@example.org', 'https://example.org/?token=hidden', 'https://example.org/#images']) assert.throws(() => mediaBaseFromEnv({ MEDIA_BASE_URL }));
  assert.throws(() => mediaBaseFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: '../private' }));
});

test('Build từ ảnh thực có: thứ tự số, UTF-8 BOM, tên Unicode, tập rỗng và tệp ngoài nội dung', async (t) => {
  const contentRoot = await mkdtemp(path.join(tmpdir(), 'vuuf-pages-'));
  t.after(() => rm(contentRoot, { recursive: true, force: true }));
  const seriesRoot = path.join(contentRoot, 'Truyện Việt');
  await mkdir(path.join(seriesRoot, 'tap-10'), { recursive: true });
  await mkdir(path.join(seriesRoot, 'tap-2'), { recursive: true });
  await mkdir(path.join(seriesRoot, 'tap-3'), { recursive: true });
  await writeFile(path.join(seriesRoot, 'series.json'), '\uFEFF' + JSON.stringify({ title: 'Truyện Việt', author: 'Tác giả', readingDirection: 'rtl' }));
  // Dữ liệu giả chỉ kiểm tra inventory; không dùng làm bằng chứng ảnh trình duyệt.
  for (const name of ['10.jpg', '2.jpg', '1.jpg']) await writeFile(path.join(seriesRoot, 'tap-2', name), 'fixture');
  await writeFile(path.join(seriesRoot, 'tap-2', 'private.txt'), 'không xuất bản');
  await writeFile(path.join(seriesRoot, 'tap-10', '1.jpg'), 'fixture');
  await writeFile(path.join(seriesRoot, 'tap-10', 'chapter.json'), JSON.stringify({ title: 'Tập mười', number: 10 }));
  await writeFile(path.join(seriesRoot, 'original.pdf'), 'không xuất bản');
  await t.test('Mục lục và manifest chỉ chứa tập có ảnh, số trang đúng thứ tự', async () => {
    const result = await buildSite({ contentRoot, mediaBase: './_media/' });
    assert.equal(result.series, 1);
    assert.equal(result.chapters, 2);
    assert.equal(result.pages, 4);
    assert.equal(result.warnings.length, 1);
    const output = path.join(projectRoot, 'dist');
    const { series: [series] } = JSON.parse(await readFile(path.join(output, 'catalog.json'), 'utf8'));
    assert.deepEqual(series.chapters.map((c) => c.id), ['tap-2', 'tap-10']);
    assert.equal(series.readingDirection, 'rtl');
    const manifest = JSON.parse(await readFile(path.join(output, decodeURIComponent(series.chapters[0].manifest)), 'utf8'));
    assert.deepEqual(manifest.pages.map((p) => p.name), ['1.jpg', '2.jpg', '10.jpg']);
    assert.equal(manifest.pages[0].src, './_media/Truy%E1%BB%87n%20Vi%E1%BB%87t/tap-2/1.jpg');
    assert.equal(series.cover, manifest.pages[0].src);
    assert.equal((await readdir(output)).includes('original.pdf'), false);
    assert.equal((await readdir(output)).includes('private.txt'), false);
  });
  await t.test('JSON hỏng và ảnh 0 byte dừng build mà giữ bản trước', async () => {
    const catalogPath = path.join(projectRoot, 'dist/catalog.json');
    const previous = await readFile(catalogPath, 'utf8');
    await writeFile(path.join(seriesRoot, 'tap-2', 'chapter.json'), '{bad json');
    await assert.rejects(buildSite({ contentRoot, mediaBase: './_media/' }), SyntaxError);
    assert.equal(await readFile(catalogPath, 'utf8'), previous);
    await rm(path.join(seriesRoot, 'tap-2', 'chapter.json'));
    await writeFile(path.join(seriesRoot, 'tap-2', 'empty.jpg'), '');
    await assert.rejects(buildSite({ contentRoot, mediaBase: './_media/' }), /Ảnh rỗng/);
    assert.equal(await readFile(catalogPath, 'utf8'), previous);
  });
  await t.test('Build phát hành chỉ trỏ ảnh về cùng repo tại commit cố định', async () => {
    await rm(path.join(seriesRoot, 'tap-2', 'empty.jpg'));
    const mediaBase = mediaBaseFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'owner/comic-library', GITHUB_SHA: 'b'.repeat(40) });
    await buildSite({ contentRoot, mediaBase });
    const { series: [series] } = JSON.parse(await readFile(path.join(projectRoot, 'dist/catalog.json'), 'utf8'));
    const manifest = JSON.parse(await readFile(path.join(projectRoot, 'dist', decodeURIComponent(series.chapters[0].manifest)), 'utf8'));
    assert.ok(series.cover.startsWith(mediaBase));
    assert.ok(manifest.pages.every((page) => page.src.startsWith(mediaBase)));
    assert.ok(manifest.pages.every((page) => !page.src.includes('D:')));
  });
  await t.test('Không cho dùng nội dung hoặc đường dẫn bất kỳ làm thư mục đầu ra', async () => {
    await assert.rejects(buildSite({ contentRoot, output: contentRoot }), /Đầu ra phải là dist/);
  });
});


test('Catalog Jindo: ghép slug/id, giữ metadata, thứ tự sortKey và ưu tiên override', async (t) => {
  const contentRoot = await mkdtemp(path.join(tmpdir(), 'vuuf-catalog-'));
  t.after(() => rm(contentRoot, { recursive: true, force: true }));
  const base = path.join(contentRoot, 'duong-dan-den-khung-thanh');
  for (const chapter of ['tap-1', 'tap-2', 'ngoai-truyen']) {
    await mkdir(path.join(base, chapter), { recursive: true });
    await writeFile(path.join(base, chapter, '001.webp'), 'fixture');
  }
  const metadata = {
    title: 'Đường Dẫn Đến Khung Thành', author: 'Motoki Monma',
    description: 'Mô tả từ catalog', url: 'https://example.org/jindo/',
    genres: ['Thể thao', { name: 'Hài hước' }],
    chapters: [
      { slug: 'tap-2', title: 'Tập hai', number: 2, sortKey: 2 },
      { slug: 'ngoai-truyen', title: 'Ngoại truyện', number: 1.5, sortKey: 1.5 },
      { id: 'tap-1', title: 'Tập một', number: 1, sortKey: 1 },
    ],
  };
  const catalogFile = path.join(base, 'catalog.json');
  await writeFile(catalogFile, JSON.stringify(metadata));
  const mediaBase = mediaBaseFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'owner/library', GITHUB_SHA: 'c'.repeat(40) });
  const output = path.join(projectRoot, 'dist');
  await buildSite({ contentRoot, mediaBase });
  let series = JSON.parse(await readFile(path.join(output, 'catalog.json'), 'utf8')).series[0];
  assert.equal(series.title, metadata.title);
  assert.equal(series.author, metadata.author);
  assert.equal(series.description, metadata.description);
  assert.equal(series.sourceUrl, metadata.url);
  assert.deepEqual(series.genres, ['Thể thao', 'Hài hước']);
  assert.deepEqual(series.chapters.map(c => [c.id, c.title, c.number]), [
    ['tap-1', 'Tập một', 1], ['ngoai-truyen', 'Ngoại truyện', 1.5], ['tap-2', 'Tập hai', 2],
  ]);
  await writeFile(path.join(base, 'series.json'), JSON.stringify({ readingDirection: 'rtl', layout: 'paged', author: 'Tác giả override' }));
  await writeFile(path.join(base, 'tap-2', 'chapter.json'), JSON.stringify({ title: 'Tập hai override', sortKey: 0 }));
  const result = await buildSite({ contentRoot, mediaBase });
  assert.equal(result.pages, 3);
  series = JSON.parse(await readFile(path.join(output, 'catalog.json'), 'utf8')).series[0];
  assert.equal(series.title, metadata.title);
  assert.equal(series.author, 'Tác giả override');
  assert.equal(series.readingDirection, 'rtl');
  assert.equal(series.layout, 'paged');
  assert.deepEqual(series.chapters.map(c => c.id), ['tap-2', 'tap-1', 'ngoai-truyen']);
  assert.equal(series.chapters[0].title, 'Tập hai override');
  const manifest = JSON.parse(await readFile(path.join(output, 'data/duong-dan-den-khung-thanh/tap-2.json'), 'utf8'));
  assert.equal(manifest.pages[0].src, mediaBase + 'duong-dan-den-khung-thanh/tap-2/001.webp');
  assert.equal(await readFile(catalogFile, 'utf8'), JSON.stringify(metadata));
  const previous = await readFile(path.join(output, 'catalog.json'), 'utf8');
  await writeFile(catalogFile, '{bad json');
  await assert.rejects(buildSite({ contentRoot }), SyntaxError);
  assert.equal(await readFile(path.join(output, 'catalog.json'), 'utf8'), previous);
});
