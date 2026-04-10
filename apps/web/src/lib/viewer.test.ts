import { describe, expect, it } from 'vitest';

import { getNextPage, getPreviousPage, resolveSpreadPages, zoomModeToScale } from './viewer';

describe('viewer helpers', () => {
  it('creates the requested spread order', () => {
    expect(resolveSpreadPages(1, 10, true)).toEqual([1]);
    expect(resolveSpreadPages(2, 10, true)).toEqual([2, 3]);
    expect(resolveSpreadPages(3, 10, true)).toEqual([2, 3]);
    expect(resolveSpreadPages(9, 10, true)).toEqual([8, 9]);
    expect(resolveSpreadPages(10, 10, true)).toEqual([10]);
  });

  it('moves by spread when two-page mode is active', () => {
    expect(getPreviousPage(5, 20, true)).toBe(2);
    expect(getNextPage(5, 20, true)).toBe(6);
  });

  it('maps zoom presets to supported server scales', () => {
    expect(zoomModeToScale('100')).toBe(1);
    expect(zoomModeToScale('150')).toBe(1.5);
    expect(zoomModeToScale('fit-width')).toBe(1.5);
    expect(zoomModeToScale('200')).toBe(2);
  });
});

