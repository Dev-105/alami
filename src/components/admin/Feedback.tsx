'use client';
import { useEffect, useState } from 'react';
import { apiPost } from '@/lib/api';
import { ComplaintsPanel } from './Complaints';
import { ReviewsPanel } from './Reviews';
import type { AdminData } from './shared';

/**
 * "Seen" marker for reviews & complaints: the last time the owner opened the section.
 * Kept on the server (app_settings.feedback_seen_at → same on every owner device) and on
 * this device (so leaving and coming back works even before the data is reloaded).
 */
const LOCAL_KEY = 'alami-feedback-seen-at';

export function feedbackSeenAt(data: AdminData): number {
  let local = 0;
  try {
    local = Number(localStorage.getItem(LOCAL_KEY)) || 0;
  } catch {}
  return Math.max(Number(data.settings?.feedback_seen_at) || 0, local);
}

const ts = (s: string | null | undefined) => (s ? new Date(s).getTime() : 0);

/** How many reviews + complaints arrived since the owner last opened the section. */
export function unseenFeedback(data: AdminData): number {
  const at = feedbackSeenAt(data);
  return (data.complaints ?? []).filter((c) => ts(c.created_at) > at).length + (data.reviews ?? []).filter((r) => ts(r.finished_at) > at).length;
}

/**
 * Reviews & complaints section. Entering it marks everything as seen right away (no button,
 * no reply): the items that are new on THIS visit keep their strong color until the owner
 * leaves; next time they look normal and only newer ones stand out.
 */
export function FeedbackSection({ data }: { data: AdminData }) {
  const [seenBefore] = useState(() => feedbackSeenAt(data));
  useEffect(() => {
    const now = Date.now();
    try {
      localStorage.setItem(LOCAL_KEY, String(now));
    } catch {}
    // silent: no toast, no reload
    apiPost('/api/admin/action', { type: 'set_setting', key: 'feedback_seen_at', value: now }).catch(() => null);
  }, []);
  return (
    <div className="space-y-3">
      <ComplaintsPanel data={data} seenBefore={seenBefore} />
      <ReviewsPanel data={data} seenBefore={seenBefore} />
    </div>
  );
}
