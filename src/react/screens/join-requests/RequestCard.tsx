import { useState, type FC } from 'react';
import { Button } from '@/react/components/ui/button';
import { Chip } from '@/react/components/ui/chip';
import { useApprovalPreview } from '@/react/hooks/useJoinRequests';
import type { ApprovalPreview, JoinRequest } from '@/api/join-requests';

type RequestCardProps = {
  request: JoinRequest;
  isAdmin: boolean;
  /** true while a decision about THIS request is being saved */
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
};

const Row: FC<{ label: string; value?: string }> = ({ label, value }) => {
  if (!value) {
    return null;
  }
  return (
    <div className="tw:flex tw:gap-2 tw:text-sm">
      <dt className="tw:shrink-0 tw:text-dim">{label}</dt>
      <dd className="tw:min-w-0 tw:break-words">{value}</dd>
    </div>
  );
};

const grantText = (p: ApprovalPreview): string => {
  if (p.admin) {
    return '⚠️ لو قبلته هيبقى أدمن كامل. اتأكد إنه الشخص نفسه قبل ما تقبل.';
  }
  const parts = [p.classes ? `صلاحية على ${p.classes} فصل` : '', p.servants ? 'مسؤول عن الخدام' : ''].filter(Boolean).join(' و');
  return parts ? `لو قبلته هياخد: ${parts}` : '';
};

/** One request with its details and the approve / reject buttons (rejecting asks for a second tap, instead of a browser confirm). */
export const RequestCard: FC<RequestCardProps> = ({ request: r, isAdmin, busy, onApprove, onReject }) => {
  const [confirmingReject, setConfirmingReject] = useState(false);
  const preview = useApprovalPreview(r, isAdmin);
  const grant = preview.data ? grantText(preview.data) : '';
  const phones = (r.phones && r.phones.length ? r.phones : r.phone ? [r.phone] : []).join(' - ');
  const study = r.graduated ? 'متخرج' : [r.college, r.university].filter(Boolean).join(' - ');
  const sent = r.createdAt ? new Date(r.createdAt.seconds * 1000).toLocaleDateString('ar-EG') : '';
  return (
    <li className="tw:flex tw:flex-col tw:gap-3 tw:rounded-card tw:border tw:border-warn tw:bg-surface-2 tw:p-3">
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <h3 className="tw:text-base tw:font-bold">{r.name || 'بدون اسم'}</h3>
        {r.grade ? <Chip tone="girls">{r.grade}</Chip> : <Chip tone="admin">إدارة — من غير فصل</Chip>}
      </div>
      <dl className="tw:flex tw:flex-col tw:gap-1">
        <Row label="الإيميل" value={r.email} />
        <Row label="التليفون" value={phones} />
        <Row label="العنوان" value={r.address} />
        <Row label="تاريخ الميلاد" value={r.dob} />
        <Row label="الدراسة" value={study} />
        <Row label="تاريخ الطلب" value={sent} />
      </dl>
      {grant && <p className="tw:text-sm tw:font-bold tw:text-warn">{grant}</p>}
      {preview.isError && <p className="tw:text-sm tw:text-warn">معرفناش نتأكد من الصلاحية اللي هياخدها.</p>}
      {preview.data?.tampered && (
        <p role="alert" className="tw:text-sm tw:font-bold tw:text-danger">⚠️ صاحب الطلب كاتب لنفسه صلاحيات من بره البرنامج. الأحسن ترفضه.</p>
      )}
      <div className="tw:flex tw:gap-2">
        <Button size="sm" className="tw:flex-1" disabled={busy} onClick={onApprove}>✓ قبول</Button>
        {confirmingReject ? (
          <Button size="sm" variant="destructive" className="tw:flex-1" disabled={busy} onClick={onReject}>أكيد؟ اضغط للرفض</Button>
        ) : (
          <Button size="sm" variant="outline" className="tw:flex-1" disabled={busy} onClick={() => setConfirmingReject(true)}>✕ رفض</Button>
        )}
      </div>
    </li>
  );
};
