import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export const ALLOWED_SCALES = [1, 1.5, 2] as const;

export function buildBookId(relativePath: string): string {
  return createHash('sha256').update(relativePath).digest('hex').slice(0, 16);
}

export function scaleToToken(scale: number): string {
  return scale.toString().replace('.', '_');
}

export function isAllowedScale(value: string | number): value is 1 | 1.5 | 2 {
  const numeric = typeof value === 'number' ? value : Number(value);
  return ALLOWED_SCALES.includes(numeric as (typeof ALLOWED_SCALES)[number]);
}

export function normalizeSearchText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function createSnippet(text: string, query: string, radius = 48): string {
  const lower = text.toLowerCase();
  const index = lower.indexOf(query.toLowerCase());
  if (index === -1) {
    return text.slice(0, radius * 2).trim();
  }

  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + query.length + radius);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';

  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

export function countMatches(text: string, query: string): number {
  const normalizedText = text.toLowerCase();
  const normalizedQuery = query.toLowerCase();
  if (!normalizedQuery) {
    return 0;
  }

  let matches = 0;
  let cursor = 0;

  while (cursor < normalizedText.length) {
    const hit = normalizedText.indexOf(normalizedQuery, cursor);
    if (hit === -1) {
      break;
    }
    matches += 1;
    cursor = hit + normalizedQuery.length;
  }

  return matches;
}

export function getProjectRoot(startDir: string): string {
  let currentDir = path.resolve(startDir);

  while (true) {
    const pdfDir = path.join(currentDir, 'pdf');
    const packagePath = path.join(currentDir, 'package.json');
    if (existsSync(pdfDir) && existsSync(packagePath)) {
      return currentDir;
    }

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      return startDir;
    }
    currentDir = parentDir;
  }
}

export async function listPdfFiles(pdfDir: string): Promise<string[]> {
  const files: string[] = [];
  const subjectDirs = await fs.readdir(pdfDir, { withFileTypes: true });

  for (const entry of subjectDirs) {
    if (!entry.isDirectory()) {
      continue;
    }

    const subjectPath = path.join(pdfDir, entry.name);
    const bookEntries = await fs.readdir(subjectPath, { withFileTypes: true });
    for (const bookEntry of bookEntries) {
      if (bookEntry.isFile() && path.extname(bookEntry.name).toLowerCase() === '.pdf') {
        files.push(path.join(subjectPath, bookEntry.name));
      }
    }
  }

  return files.sort((left, right) => left.localeCompare(right, 'ko'));
}

export async function ensureDir(targetPath: string): Promise<void> {
  await fs.mkdir(targetPath, { recursive: true });
}

export function randomId(size = 16): string {
  return randomBytes(size).toString('hex');
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
