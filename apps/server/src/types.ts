export type ScaleOption = 1 | 1.5 | 2;

export interface AppConfig {
  host: string;
  port: number;
  projectRoot: string;
  pdfDir: string;
  cacheDir: string;
  renderCacheDir: string;
  textCacheDir: string;
  webDistDir: string;
  renderConcurrency: number;
  sessionCookieName: string;
  sessionSecret: string;
  isProduction: boolean;
}

export interface BookRecord {
  bookId: string;
  subject: string;
  title: string;
  relativePath: string;
  absolutePath: string;
  pageCount: number;
  pageWidthPts: number;
  pageHeightPts: number;
  lastModifiedMs: number;
}

export interface PublicBookRecord {
  bookId: string;
  subject: string;
  title: string;
  pageCount: number;
}

export interface TextBlock {
  text: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface TextLayerPage {
  page: number;
  widthPts: number;
  heightPts: number;
  plainText: string;
  blocks: TextBlock[];
}

export interface SearchHit {
  page: number;
  matches: number;
  snippet: string;
}

