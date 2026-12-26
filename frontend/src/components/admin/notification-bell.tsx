'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { StaffNotification } from '@/lib/admin-api-client';
import { formatDateTime } from '@/lib/format';

const KEY = ['admin', 'notifications'];

export function AdminNotificationBell() {
  const router = useRouter();
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => requireAdminApi(adminApiClient.staffNotifications()),
    // New activity shows up without a page refresh.
    refetchInterval: 30_000,
  });
  const markRead = useMutation({
    mutationFn: (id: string) => requireAdminApi(adminApiClient.staffNotificationRead(id)),
    onSuccess: () => void cache.invalidateQueries({ queryKey: KEY }),
  });
  const markAll = useMutation({
    mutationFn: () => requireAdminApi(adminApiClient.staffNotificationsReadAll()),
    onSuccess: () => void cache.invalidateQueries({ queryKey: KEY }),
  });

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (panel.current && !panel.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const unread = query.data?.unreadCount ?? 0;
  const rows = query.data?.data ?? [];

  function openItem(item: StaffNotification) {
    if (!item.isRead) markRead.mutate(item.id);
    setOpen(false);
    if (item.link) router.push(item.link);
  }

  return (
    <div className="relative" ref={panel}>
      <button
        type="button"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative rounded-lg p-2 text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell className="size-5" aria-hidden />
        {unread ? (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-40 mt-2 w-[min(92vw,380px)] rounded-xl border bg-card shadow-lg">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread ? (
              <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => markAll.mutate()}>
                Mark all as read
              </button>
            ) : null}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {query.isError ? (
              <li className="px-4 py-6 text-sm text-muted-foreground">Could not load notifications.</li>
            ) : rows.length === 0 ? (
              <li className="px-4 py-6 text-sm text-muted-foreground">No notifications yet.</li>
            ) : (
              rows.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => openItem(item)}
                    className={`flex w-full gap-3 px-4 py-3 text-left text-sm hover:bg-secondary ${item.isRead ? '' : 'bg-primary/5'}`}
                  >
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${item.isRead ? 'bg-transparent' : 'bg-primary'}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{item.title}</span>
                      {item.body ? <span className="block text-muted-foreground">{item.body}</span> : null}
                      <span className="mt-1 block text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
