import { Helmet } from 'react-helmet-async';
import { Check, Minus, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { RBAC_PERMISSIONS } from '@/constants/rbac';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';

export function AdminRolesPage() {
  const { isBangla } = useTranslation();
  const rolesMatrix = useAdminStore((s) => s.rolesMatrix);

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'রোল ও পারমিশন — অ্যাডমিন' : 'Roles & Permissions — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'রোল ও পারমিশন ম্যাট্রিক্স (RBAC)' : 'Roles & Permissions Matrix'}
          </h1>
          <p className="text-sm text-ink-muted">
            {isBangla
              ? '৬টি রোলের অনুমতি ব্যাকএন্ডে কার্যকর হয়। এই ম্যাট্রিক্স শুধু দেখার জন্য — সম্পাদনার কোনো API নেই।'
              : 'The 6-role permission matrix is enforced server-side. This view is read-only; there is no API to edit it.'}
          </p>
        </div>

        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-muted/70 text-xs font-semibold text-ink-muted">
                <tr>
                  <th className="px-4 py-3">{isBangla ? 'পারমিশন' : 'Permission'}</th>
                  {rolesMatrix.map((role) => (
                    <th key={role.role} className="px-3 py-3 text-center whitespace-nowrap">
                      {isBangla ? role.labelBn : role.labelEn}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {RBAC_PERMISSIONS.map((perm) => (
                  <tr key={perm.key} className="hover:bg-bg/60">
                    <td className="px-4 py-3 font-medium text-ink whitespace-nowrap">
                      {isBangla ? perm.bn : perm.en}
                    </td>
                    {rolesMatrix.map((role) => {
                      const checked = role.permissions.includes(perm.key);
                      return (
                        <td key={role.role} className="px-3 py-3 text-center">
                          {checked ? (
                            <Check
                              className="h-4 w-4 mx-auto text-success"
                              aria-label={`${role.labelEn}: ${perm.en} allowed`}
                            />
                          ) : (
                            <Minus
                              className="h-4 w-4 mx-auto text-ink-muted/50"
                              aria-label={`${role.labelEn}: ${perm.en} not allowed`}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3 text-xs text-ink-muted bg-secondary/5 border-secondary/25">
          <ShieldCheck className="h-5 w-5 text-secondary shrink-0" />
          <p>
            {isBangla
              ? 'নিরাপত্তা নীতি: কোনো Moderator স্বয়ংক্রিয়ভাবে Super Admin বা প্রাইভেট মেসেজ অ্যাক্সেস পাবেন না।'
              : 'Security invariant: Moderators never inherit Super Admin privileges or automatic access to private messages.'}
          </p>
          <Badge tone="primary" className="ml-auto shrink-0">Server-side RBAC</Badge>
        </Card>
      </div>
    </>
  );
}
