/**
 * Order-independent fingerprint of a proofing album's asset set.
 *
 * The proofing page renders with one signature; `/api/proof/:token/assets-version`
 * recomputes it from the same cached album so a returning visitor can be told
 * "new photos available" without downloading the full asset list (#collect-ux).
 */

import { createHash } from 'node:crypto';

export function proofAssetSignature(assetIds: readonly string[]): string {
  return createHash('sha256')
    .update([...assetIds].sort().join('\n'))
    .digest('hex')
    .slice(0, 16);
}
