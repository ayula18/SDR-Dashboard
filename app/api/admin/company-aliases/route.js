import { after } from 'next/server';
import { handle } from '@/lib/api';
import { clearCompanyAlias, setCompanyAlias } from '@/lib/admin';
import { logActivity } from '@/lib/hub-usage';

/**
 * Admins: say which domain a LinkedIn company name belongs to, for everyone at
 * that company. Body: { name, domain } or { name, notACompany: true }.
 */
export async function POST(request) {
  return handle(async user => {
    const saved = await setCompanyAlias(await request.json().catch(() => ({})), user);
    after(() => logActivity(user.email, 'map_company', {
      account: saved.domain,
      detail: saved.notACompany ? { notACompany: true } : null,
    }));
    return saved;
  }, { admin: true });
}

/** Admins: undo a mapping. Query param: key (from GET /api/health). */
export async function DELETE(request) {
  return handle(async user => {
    const cleared = await clearCompanyAlias(request.nextUrl.searchParams.get('key'));
    after(() => logActivity(user.email, 'clear_company_alias'));
    return cleared;
  }, { admin: true });
}
