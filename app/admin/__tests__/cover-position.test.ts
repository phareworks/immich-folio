import { describe, it, expect } from 'vitest';
import {
  formatCoverPosition,
  isValidCoverPosition,
  parseCoverPositionPercent,
} from '../components/page-builder/coverPosition';

describe('coverPosition helpers', () => {
  it('validates CSS keywords and integer percentage pairs', () => {
    expect(isValidCoverPosition('50% 25%')).toBe(true);
    expect(isValidCoverPosition('top')).toBe(true);
    expect(isValidCoverPosition('left bottom')).toBe(true);
    expect(isValidCoverPosition('50.5% 25%')).toBe(false);
    expect(isValidCoverPosition('120% 50%')).toBe(false);
    expect(isValidCoverPosition('javascript:alert(1)')).toBe(false);
    expect(isValidCoverPosition('')).toBe(false);
  });

  it('parses keywords and percentages into 0..100 coordinates', () => {
    expect(parseCoverPositionPercent(undefined)).toEqual({ x: 50, y: 50 });
    expect(parseCoverPositionPercent('top')).toEqual({ x: 50, y: 0 });
    expect(parseCoverPositionPercent('left bottom')).toEqual({ x: 0, y: 100 });
    expect(parseCoverPositionPercent('18% 72%')).toEqual({ x: 18, y: 72 });
  });

  it('formats clamped integer percentages', () => {
    expect(formatCoverPosition(-10, 105.4)).toBe('0% 100%');
    expect(formatCoverPosition(33.7, 66.2)).toBe('34% 66%');
  });
});
