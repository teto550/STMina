// Join requests: servants who registered and wait for approval (`users` with status 'pending').
import { collection, deleteField, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { db } from '@/core/firebase';
import { findApprovalPatch } from '@/core/access-link';
import { logActivity } from '@/core/presence';
import type { Section } from '@/types/access';
import type { UserDoc } from '@/types/account';

export interface JoinRequest extends UserDoc {
  id: string;
  createdAt?: { seconds: number };
}

export interface JoinRequestScope {
  section: Section;
  /** the classes the reader may decide on; empty = all of them */
  grades: string[];
  /**
   * The reader manages the servants of this section through a role (not an admin or an old-style lead): the Firestore rules only let
   * them read the pending requests of that section, so the query itself must be limited to it.
   */
  onlySection?: boolean;
  /** also list requests that chose "no class" (an admin, or someone who manages servants): for admins and servants managers */
  includeClassless?: boolean;
}

/** The pending requests of one section, narrowed to the classes the reader manages. Rejects when Firestore cannot be read. */
export async function fetchJoinRequests({ section, grades, onlySection = false, includeClassless = false }: JoinRequestScope): Promise<JoinRequest[]> {
  const pending = where('status', '==', 'pending');
  const snap = await getDocs(onlySection ? query(collection(db, 'users'), pending, where('section', '==', section)) : query(collection(db, 'users'), pending));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as UserDoc) }) as JoinRequest)
    .filter((u) => (u.section || 'boys') === section)
    .filter((u) => (u.grade ? grades.length === 0 || grades.includes(u.grade) : includeClassless));
}

/** What approving a request will give, shown on its card before the admin decides. */
export interface ApprovalPreview {
  admin: boolean;
  /** how many classes the person's roles cover */
  classes: number;
  /** manages the servants of a section */
  servants: boolean;
  /** the request carries access its owner wrote (not possible with the rules of 2026-12-24); approving removes it */
  tampered: boolean;
}

export async function previewApproval(request: JoinRequest): Promise<ApprovalPreview> {
  const access = (await findApprovalPatch(request)).access as UserDoc['access'];
  return {
    admin: access?.admin === true,
    classes: access?.cells?.length ?? 0,
    servants: (access?.servants?.length ?? 0) > 0,
    tampered: !!request.access || !!request.deaconId,
  };
}

/**
 * Approves a request. The account is linked to its person of the servants list and gets that person's access; only an admin may write
 * the access snapshot and the admin flag (a class lead just records the link). Linking never blocks the approval.
 */
export async function approveJoinRequest(uid: string, isAdmin: boolean): Promise<void> {
  let link: Record<string, unknown> = {};
  let clear: Record<string, unknown> = {};
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const data = snap.data();
      // access or a person link that was already on the request did not come from an admin: drop it, whatever the linking below finds
      if (isAdmin) {
        clear = { ...('access' in data ? { access: deleteField() } : {}), ...('deaconId' in data ? { deaconId: deleteField() } : {}) };
      }
      link = await findApprovalPatch(data);
    }
    if (!isAdmin) {
      link = link.deaconId ? { deaconId: link.deaconId } : {};
    }
  } catch (e) {
    console.warn('could not link the account to its person:', e);
  }
  await updateDoc(doc(db, 'users', uid), { status: 'approved', ...clear, ...link });
  logActivity('وافق على طلب خادم', uid);
}

export async function rejectJoinRequest(uid: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { status: 'rejected' });
  logActivity('رفض طلب خادم', uid);
}
