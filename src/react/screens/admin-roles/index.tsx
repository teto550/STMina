import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/react/components/ui/alert';
import { Button } from '@/react/components/ui/button';
import { loadAdminData } from './data';
import { PeopleTab } from './PeopleTab';
import { RoleEditor } from './RoleEditor';
import { RoleCards, RoleMatrix } from './RolesTab';
import type { AdminData, AdminRole } from './types';
import { filterRoles, sortRoles } from './logic';
import { Segmented } from '@/react/components/ui/segmented';
import { inputClass } from '@/react/components/ui/input';
import type { ScreenProps } from '../registry';
import { useBackLayer } from '@/react/hooks/useBackLayer';

type Tab = 'roles' | 'people';

function useIsWide(): boolean {
  const query = '(min-width: 768px)';
  const [wide, setWide] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/** "المستخدمين والأدوار": the admin screen for roles and who holds them. Same in the boys' and the girls' section. */
export default function AdminRoles({ close }: ScreenProps) {
  const wide = useIsWide();
  const [data, setData] = useState<AdminData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>('roles');
  const [editing, setEditing] = useState<{ role: AdminRole | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [roleQuery, setRoleQuery] = useState('');
  useBackLayer(editing !== null, () => setEditing(null)); // the phone's back button closes the role editor first

  const reload = useCallback(async () => {
    setFailed(false);
    try { setData(await loadAdminData()); } catch (e) { console.warn(e); setFailed(true); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const changed = async (message: string) => { setEditing(null); setNote(message); await reload(); window.showToast?.(message, 'success'); };

  return (
    <div className="tw:min-h-dvh tw:bg-bg">
      <header className="tw:sticky tw:top-0 tw:z-20 tw:flex tw:items-center tw:gap-2 tw:border-b tw:border-line tw:bg-surface tw:px-3 tw:py-2">
        {close && <Button variant="ghost" size="icon" aria-label="رجوع" onClick={close}>→</Button>}
        <h1 className="tw:text-base tw:font-bold">المستخدمين والأدوار</h1>
      </header>
      {editing && data ? (
        <RoleEditor role={editing.role} data={data} onDone={changed} onCancel={() => setEditing(null)} />
      ) : (
        <div className="tw:mx-auto tw:max-w-6xl">
          <div className="tw:mx-auto tw:max-w-md tw:p-3"><Segmented<Tab> label="القسم" value={tab} onChange={setTab} options={[{ value: 'roles', label: 'الأدوار' }, { value: 'people', label: 'الأشخاص' }]} /></div>
          {note && <div className="tw:px-4"><Alert key={note} tone="success" autoDismissMs={6000} onDismiss={() => setNote(null)}>{note}</Alert></div>}
          {failed && <div className="tw:p-6 tw:text-center"><p className="tw:mb-3 tw:text-bad">مقدرناش نحمّل البيانات</p><Button onClick={() => void reload()}>حاول تاني</Button></div>}
          {!data && !failed && <p className="tw:p-6 tw:text-center tw:text-dim">جاري التحميل…</p>}
          {data && tab === 'roles' && (
            <>
              <div className="tw:mx-auto tw:max-w-2xl tw:px-4 tw:pb-1">
                <input className={inputClass} type="text" placeholder="ابحث في الأدوار" aria-label="بحث في الأدوار" value={roleQuery} onChange={(e) => setRoleQuery(e.target.value)} />
              </div>
              {(() => {
                const roles = filterRoles(sortRoles(data.roles), roleQuery);
                return wide
                  ? <RoleMatrix data={data} roles={roles} onOpen={(role) => setEditing({ role })} onNew={() => setEditing({ role: null })} />
                  : <RoleCards data={data} roles={roles} onOpen={(role) => setEditing({ role })} onNew={() => setEditing({ role: null })} />;
              })()}
            </>
          )}
          {data && tab === 'people' && <div className="tw:mx-auto tw:max-w-2xl"><PeopleTab data={data} onChanged={(m) => void changed(m)} /></div>}
        </div>
      )}
    </div>
  );
}
