/**
 * Remembers on THIS device that someone already signed in to the barber or owner space,
 * so the home screen can show them a way back in (even after logging out). Regular
 * customers never see those buttons. Access itself stays protected by PIN / password.
 */
const KEY = 'alami-staff-device';

export type StaffRole = 'barber' | 'owner';

export function markStaffDevice(role: StaffRole) {
  try {
    const cur = staffDeviceRoles();
    if (!cur.includes(role)) localStorage.setItem(KEY, JSON.stringify([...cur, role]));
  } catch {}
}

export function staffDeviceRoles(): StaffRole[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((x): x is StaffRole => x === 'barber' || x === 'owner') : [];
  } catch {
    return [];
  }
}
