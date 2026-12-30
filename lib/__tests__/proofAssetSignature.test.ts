import { describe, expect, it } from 'vitest';
import { proofAssetSignature } from '../proofAssetSignature';

describe('proofAssetSignature', () => {
  it('is stable for the same asset set regardless of order', () => {
    expect(proofAssetSignature(['a', 'b', 'c'])).toBe(proofAssetSignature(['c', 'a', 'b']));
    expect(proofAssetSignature(['a', 'b'])).toMatch(/^[0-9a-f]{16}$/);
  });

  it('changes when an asset is added or removed', () => {
    const base = proofAssetSignature(['a', 'b']);
    expect(proofAssetSignature(['a', 'b', 'c'])).not.toBe(base);
    expect(proofAssetSignature(['a'])).not.toBe(base);
  });
});
