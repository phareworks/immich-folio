import { NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { clearProofUploadLog } from '@/lib/proofUploadLog';

export const DELETE = withAdmin(async () => {
  clearProofUploadLog();
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
});
