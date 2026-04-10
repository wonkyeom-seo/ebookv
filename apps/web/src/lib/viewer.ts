export type ZoomMode = 'fit-width' | 'fit-page' | '100' | '150' | '200';

export function canUseSpreadLayout(viewportWidth: number): boolean {
  return viewportWidth >= 1024;
}

export function resolveSpreadPages(page: number, totalPages: number, useSpread: boolean): number[] {
  if (!useSpread) {
    return [clampPage(page, totalPages)];
  }

  const safePage = clampPage(page, totalPages);
  if (safePage === 1) {
    return [1];
  }

  const start = safePage % 2 === 0 ? safePage : safePage - 1;
  const pages = [start];
  if (start + 1 <= totalPages) {
    pages.push(start + 1);
  }
  return pages;
}

export function getPreviousPage(page: number, totalPages: number, useSpread: boolean): number {
  if (!useSpread) {
    return Math.max(1, page - 1);
  }

  if (page <= 1) {
    return 1;
  }

  const spreadStart = page === 1 ? 1 : page % 2 === 0 ? page : page - 1;
  if (spreadStart <= 2) {
    return 1;
  }
  return clampPage(spreadStart - 2, totalPages);
}

export function getNextPage(page: number, totalPages: number, useSpread: boolean): number {
  if (!useSpread) {
    return Math.min(totalPages, page + 1);
  }

  if (page <= 1) {
    return Math.min(totalPages, 2);
  }

  const spreadStart = page % 2 === 0 ? page : page - 1;
  return clampPage(spreadStart + 2, totalPages);
}

export function zoomModeToScale(mode: ZoomMode): 1 | 1.5 | 2 {
  switch (mode) {
    case '100':
      return 1;
    case '200':
      return 2;
    case '150':
    case 'fit-page':
    case 'fit-width':
    default:
      return 1.5;
  }
}

export function adjacentScales(scale: 1 | 1.5 | 2): Array<1 | 1.5 | 2> {
  const all: Array<1 | 1.5 | 2> = [1, 1.5, 2];
  const index = all.indexOf(scale);
  return all.filter((_value, candidateIndex) => Math.abs(candidateIndex - index) <= 1 && candidateIndex !== index);
}

export function formatVisiblePageLabel(page: number, totalPages: number, useSpread: boolean): string {
  const pages = resolveSpreadPages(page, totalPages, useSpread);
  return pages.length === 1 ? `${pages[0]}` : `${pages[0]}-${pages[1]}`;
}

function clampPage(page: number, totalPages: number): number {
  if (!Number.isFinite(page) || page < 1) {
    return 1;
  }
  return Math.min(totalPages, Math.round(page));
}

