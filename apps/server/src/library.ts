import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import sharp from 'sharp';

import { extractTextLayerPage, readPdfInfo, renderPdfPageToPng } from './pdf-tools.js';
import { TaskQueue } from './task-queue.js';
import type { AppConfig, BookRecord, ScaleOption, SearchHit, TextLayerPage } from './types.js';
import {
  buildBookId,
  countMatches,
  createSnippet,
  ensureDir,
  listPdfFiles,
  normalizeSearchText,
  scaleToToken
} from './utils.js';

interface LibrarySnapshot {
  books: BookRecord[];
  booksById: Map<string, BookRecord>;
  subjects: Array<{ name: string; books: BookRecord[] }>;
  scannedAt: string;
}

export class LibraryService {
  private readonly config: AppConfig;
  private readonly renderQueue: TaskQueue;
  private readonly textQueue: TaskQueue;
  private readonly searchIndexPromises = new Map<string, Promise<TextLayerPage[]>>();
  private snapshot: LibrarySnapshot = {
    books: [],
    booksById: new Map<string, BookRecord>(),
    subjects: [],
    scannedAt: new Date(0).toISOString()
  };

  public constructor(config: AppConfig) {
    this.config = config;
    this.renderQueue = new TaskQueue(config.renderConcurrency);
    this.textQueue = new TaskQueue(Math.max(1, Math.min(config.renderConcurrency, 2)));
  }

  public async initialize(): Promise<void> {
    await ensureDir(this.config.renderCacheDir);
    await ensureDir(this.config.textCacheDir);

    const pdfFiles = await listPdfFiles(this.config.pdfDir);
    const books = await Promise.all(
      pdfFiles.map(async (absolutePath) => {
        const relativePath = path.relative(this.config.pdfDir, absolutePath).split(path.sep).join('/');
        const info = await readPdfInfo(absolutePath);
        const stats = await fs.stat(absolutePath);
        const segments = relativePath.split('/');
        const subject = segments[0] ?? '기타';
        const fileName = segments.at(-1) ?? path.basename(absolutePath);

        return {
          bookId: buildBookId(relativePath),
          subject,
          title: path.basename(fileName, '.pdf'),
          relativePath,
          absolutePath,
          pageCount: info.pageCount,
          pageWidthPts: info.pageWidthPts,
          pageHeightPts: info.pageHeightPts,
          lastModifiedMs: stats.mtimeMs
        } satisfies BookRecord;
      })
    );

    const booksById = new Map(books.map((book) => [book.bookId, book]));
    const subjects = groupBySubject(books);
    this.snapshot = {
      books,
      booksById,
      subjects,
      scannedAt: new Date().toISOString()
    };
  }

  public listLibrary() {
    return {
      scannedAt: this.snapshot.scannedAt,
      totalBooks: this.snapshot.books.length,
      subjects: this.snapshot.subjects.map((subject) => ({
        name: subject.name,
        books: subject.books.map((book) => ({
          bookId: book.bookId,
          subject: book.subject,
          title: book.title,
          pageCount: book.pageCount
        }))
      }))
    };
  }

  public getBook(bookId: string): BookRecord {
    const book = this.snapshot.booksById.get(bookId);
    if (!book) {
      throw new Error('BOOK_NOT_FOUND');
    }
    return book;
  }

  public getManifest(bookId: string) {
    const book = this.getBook(bookId);
    void this.warmTextCache(bookId).catch(() => undefined);

    return {
      bookId: book.bookId,
      subject: book.subject,
      title: book.title,
      pageCount: book.pageCount,
      pageWidthPts: book.pageWidthPts,
      pageHeightPts: book.pageHeightPts,
      supportedScales: [1, 1.5, 2],
      textLayerAvailable: true
    };
  }

  public async streamPageImage(bookId: string, page: number, scale: ScaleOption) {
    const book = this.getBook(bookId);
    validatePageNumber(page, book.pageCount);

    const cachePath = path.join(this.config.renderCacheDir, bookId, String(page), `${scaleToToken(scale)}.webp`);
    await ensureDir(path.dirname(cachePath));

    await this.renderQueue.run(`render:${cachePath}`, async () => {
      try {
        await fs.access(cachePath);
        return;
      } catch {
        // cache miss
      }

      const tempPrefix = path.join(path.dirname(cachePath), `${scaleToToken(scale)}-tmp-${Date.now()}`);
      const tempPngPath = `${tempPrefix}.png`;
      const dpi = Math.round(144 * scale);

      try {
        await renderPdfPageToPng(book.absolutePath, page, dpi, tempPrefix);
        await sharp(tempPngPath).webp({ quality: 92 }).toFile(cachePath);
      } finally {
        await fs.rm(tempPngPath, { force: true });
      }
    });

    return createReadStream(cachePath);
  }

  public async getTextLayer(bookId: string, page: number): Promise<TextLayerPage> {
    const book = this.getBook(bookId);
    validatePageNumber(page, book.pageCount);

    const textCachePath = this.getTextCachePath(bookId, page);

    await this.textQueue.run(`text:${textCachePath}`, async () => {
      try {
        await fs.access(textCachePath);
        return;
      } catch {
        // cache miss
      }

      await ensureDir(path.dirname(textCachePath));
      const layer = await extractTextLayerPage(book.absolutePath, page);
      await fs.writeFile(textCachePath, JSON.stringify(layer));
    });

    const content = await fs.readFile(textCachePath, 'utf8');
    return JSON.parse(content) as TextLayerPage;
  }

  public async search(bookId: string, rawQuery: string) {
    const book = this.getBook(bookId);
    const query = normalizeSearchText(rawQuery);
    if (query.length < 2) {
      throw new Error('QUERY_TOO_SHORT');
    }

    const pages = await this.warmTextCache(book.bookId);
    const results = pages
      .map((page) => {
        const matches = countMatches(page.plainText, query);
        if (!matches) {
          return null;
        }

        return {
          page: page.page,
          matches,
          snippet: createSnippet(page.plainText.replace(/\s+/g, ' '), query)
        } satisfies SearchHit;
      })
      .filter((value): value is SearchHit => value !== null);

    return {
      bookId: book.bookId,
      query,
      total: results.length,
      results
    };
  }

  public async warmTextCache(bookId: string): Promise<TextLayerPage[]> {
    const existing = this.searchIndexPromises.get(bookId);
    if (existing) {
      return existing;
    }

    const promise = (async () => {
      const book = this.getBook(bookId);
      const pages: TextLayerPage[] = [];

      for (let page = 1; page <= book.pageCount; page += 1) {
        pages.push(await this.getTextLayer(bookId, page));
      }

      return pages;
    })();

    this.searchIndexPromises.set(bookId, promise);
    try {
      return await promise;
    } finally {
      this.searchIndexPromises.delete(bookId);
    }
  }

  private getTextCachePath(bookId: string, page: number) {
    return path.join(this.config.textCacheDir, bookId, `page-${page}.json`);
  }
}

function groupBySubject(books: BookRecord[]) {
  const grouped = new Map<string, BookRecord[]>();
  for (const book of books) {
    const existing = grouped.get(book.subject) ?? [];
    existing.push(book);
    grouped.set(book.subject, existing);
  }

  return [...grouped.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'ko'))
    .map(([name, subjectBooks]) => ({
      name,
      books: [...subjectBooks].sort((left, right) => left.title.localeCompare(right.title, 'ko'))
    }));
}

function validatePageNumber(page: number, totalPages: number) {
  if (!Number.isInteger(page) || page < 1 || page > totalPages) {
    throw new Error('INVALID_PAGE');
  }
}
