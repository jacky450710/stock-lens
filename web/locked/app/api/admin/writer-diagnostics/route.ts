import {withLockedApi} from '@/lib/locked-request-access';
import {adminWriterDiagnostics} from '@/lib/premium-admin-writer-diagnostics';
export const dynamic='force-dynamic';



export const GET=withLockedApi(adminWriterDiagnostics);
export const POST=withLockedApi(adminWriterDiagnostics);
