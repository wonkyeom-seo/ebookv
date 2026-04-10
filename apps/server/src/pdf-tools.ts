import { spawn } from 'node:child_process';

import { XMLParser } from 'fast-xml-parser';

import type { TextBlock, TextLayerPage } from './types.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: false,
  processEntities: true,
  parseTagValue: false
});

export interface PdfInfoResult {
  pageCount: number;
  pageWidthPts: number;
  pageHeightPts: number;
}

export async function ensurePdfTooling(): Promise<void> {
  await Promise.all([
    runCommand('pdfinfo', ['-v']).catch(() => runCommand('pdfinfo', ['-h'])),
    runCommand('pdftocairo', ['-v']).catch(() => runCommand('pdftocairo', ['-h'])),
    runCommand('pdftotext', ['-v']).catch(() => runCommand('pdftotext', ['-h']))
  ]);
}

export async function readPdfInfo(pdfPath: string): Promise<PdfInfoResult> {
  const output = await runCommand('pdfinfo', [pdfPath]);
  return parsePdfInfoOutput(output);
}

export function parsePdfInfoOutput(output: string): PdfInfoResult {
  const pagesMatch = output.match(/^Pages:\s+(\d+)/m);
  const pageSizeMatch = output.match(/^Page size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts/m);

  if (!pagesMatch || !pageSizeMatch) {
    throw new Error('Unable to parse pdfinfo output.');
  }

  return {
    pageCount: Number(pagesMatch[1]),
    pageWidthPts: Number(pageSizeMatch[1]),
    pageHeightPts: Number(pageSizeMatch[2])
  };
}

export async function renderPdfPageToPng(pdfPath: string, page: number, dpi: number, outputPrefix: string): Promise<void> {
  await runCommand('pdftocairo', [
    '-png',
    '-singlefile',
    '-f',
    String(page),
    '-l',
    String(page),
    '-r',
    String(dpi),
    pdfPath,
    outputPrefix
  ]);
}

export async function extractTextLayerPage(pdfPath: string, page: number): Promise<TextLayerPage> {
  const output = await runCommand('pdftotext', [
    '-bbox-layout',
    '-f',
    String(page),
    '-l',
    String(page),
    pdfPath,
    '-'
  ]);

  return parseBboxPageOutput(output, page);
}

export function parseBboxPageOutput(xml: string, page: number): TextLayerPage {
  const parsed = parser.parse(xml);
  const doc = parsed.html?.body?.doc ?? parsed.doc;
  const pageNode = Array.isArray(doc?.page) ? doc.page[0] : doc?.page;

  if (!pageNode) {
    throw new Error(`Unable to parse text layer for page ${page}.`);
  }

  const widthPts = Number(pageNode.width ?? 0);
  const heightPts = Number(pageNode.height ?? 0);
  const blocks = collectLineBlocks(pageNode, widthPts, heightPts);
  const plainText = blocks.map((block) => block.text).join('\n').replace(/\n{3,}/g, '\n\n').trim();

  return {
    page,
    widthPts,
    heightPts,
    plainText,
    blocks
  };
}

function collectLineBlocks(node: unknown, pageWidthPts: number, pageHeightPts: number): TextBlock[] {
  if (!node || typeof node !== 'object') {
    return [];
  }

  const source = node as Record<string, unknown>;
  const lines = toArray(source.line);
  if (lines.length > 0) {
    return lines
      .map((line) => makeLineBlock(line, pageWidthPts, pageHeightPts))
      .filter((block): block is TextBlock => block !== null);
  }

  return Object.values(source).flatMap((value) => {
    if (Array.isArray(value)) {
      return value.flatMap((entry) => collectLineBlocks(entry, pageWidthPts, pageHeightPts));
    }
    return collectLineBlocks(value, pageWidthPts, pageHeightPts);
  });
}

function makeLineBlock(lineNode: unknown, pageWidthPts: number, pageHeightPts: number): TextBlock | null {
  if (!lineNode || typeof lineNode !== 'object') {
    return null;
  }

  const line = lineNode as Record<string, unknown>;
  const text = toArray(line.word)
    .map((word) => extractWordText(word))
    .filter((word): word is string => !!word)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) {
    return null;
  }

  const xMin = Number(line.xMin ?? 0);
  const xMax = Number(line.xMax ?? 0);
  const yMin = Number(line.yMin ?? 0);
  const yMax = Number(line.yMax ?? 0);

  return {
    text,
    leftPct: clamp(xMin / pageWidthPts),
    topPct: clamp(yMin / pageHeightPts),
    widthPct: clamp((xMax - xMin) / pageWidthPts),
    heightPct: clamp((yMax - yMin) / pageHeightPts)
  };
}

function extractWordText(wordNode: unknown): string | null {
  if (typeof wordNode === 'string') {
    return wordNode;
  }

  if (!wordNode || typeof wordNode !== 'object') {
    return null;
  }

  const word = wordNode as Record<string, unknown>;
  return typeof word['#text'] === 'string' ? word['#text'] : null;
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (Array.isArray(value)) {
    return value;
  }
  return value === undefined ? [] : [value];
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (value < 0) {
    return 0;
  }
  if (value > 1) {
    return 1;
  }
  return Number(value.toFixed(6));
}

async function runCommand(command: string, args: string[]): Promise<string> {
  const child = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';

  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const exitCode = await new Promise<number>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });

  if (exitCode !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(' ')}\n${stderr || stdout}`);
  }

  return stdout || stderr;
}

