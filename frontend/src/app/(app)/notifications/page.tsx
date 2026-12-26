'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { notificationHref } from '@/lib/notification-links';
import { Button } from '@rupayaid/ui';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { useMarkAllNotificationsRead, useMarkNotificationRead, useMyNotifications } from '@/hooks/use-customer-data';
import { formatDateTime, statusLabel } from '@/lib/format';
import { useToast } from '@/components/ui/toaster';
import { cn } from '@rupayaid/ui';

type Filter = 'all' | 'unread' | 'read';

export default function NotificationsPage() {
  const { toast } = useToast();
  const query = useMyNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const [filter, setFilter] = useState<Filter>('all');

  const allItems = useMemo(
    () => (Array.isArray(query.data?.data) ? query.data.data : []),
    [query.data],
  );
  const filtered = useMemo(() => {
    if (filter === 'unread') return allItems.filter((item) => !item.isRead);
    if (filter === 'read') return allItems.filter((item) => item.isRead);
    return allItems;
  }, [allItems, filter]);

  if (query.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    );
  }
  if (query.error) {
    return <ErrorState message="Unable to load notifications." onRetry={() => void query.refetch()} />;
  }

  const unreadCount = allItems.filter((item) => !item.isRead).length;

  return (
    <div>
      <PageHeader
        title="Notifications"
        description="Account, KYC, loan, and repayment updates."
        action={
          unreadCount > 0 ? (
            <Button
              variant="outline"
              size="sm"
              disabled={markAll.isPending}
              onClick={() => {
                void markAll.mutateAsync().then(
                  () => toast({ title: 'All notifications marked as read' }),
                  (error: unknown) =>
                    toast({
                      title: 'Could not update notifications',
                      description: error instanceof Error ? error.message : 'Try again',
                      variant: 'destructive',
                    }),
                );
              }}
            >
              Mark all read
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {([
          { key: 'all', label: `All (${allItems.length})` },
          { key: 'unread', label: `Unread (${unreadCount})` },
          { key: 'read', label: `Read (${allItems.length - unreadCount})` },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-xs font-medium transition',
              filter === tab.key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-input bg-background text-foreground hover:bg-muted',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={
            filter === 'unread'
              ? 'No unread notifications'
              : filter === 'read'
                ? 'No read notifications yet'
                : 'No notifications yet'
          }
          description={
            filter === 'all'
              ? 'Updates about your KYC, funds, referrals and EMIs will appear here.'
              : 'Switch filters to see other notifications.'
          }
          actionHref={filter === 'all' ? '/dashboard' : undefined}
          actionLabel="Go to home"
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((item) => (
            <li
              key={item.id}
              className={cn(
                'rounded-lg border p-4',
                item.isRead ? 'bg-card' : 'border-primary/30 bg-primary/5',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{item.title || 'Update'}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{item.body}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="info">{statusLabel(item.type)}</Badge>
                  {!item.isRead ? <Badge tone="warning">Unread</Badge> : <Badge>Read</Badge>}
                </div>
              </div>
              {!item.isRead ? (
                <Button
                  className="mt-3"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void markRead.mutateAsync(item.id).then(
                      () => toast({ title: 'Marked as read' }),
                      (error: unknown) =>
                        toast({
                          title: 'Could not mark notification as read',
                          description: error instanceof Error ? error.message : 'Try again',
                          variant: 'destructive',
                        }),
                    );
                  }}
                >
                  Mark read
                </Button>
              ) : null}
              {notificationHref(item.type, item.referenceId) ? (
                <Button asChild className="ml-2 mt-3" size="sm" variant="ghost">
                  <Link
                    href={notificationHref(item.type, item.referenceId)!}
                    onClick={() => {
                      if (!item.isRead) void markRead.mutateAsync(item.id).catch(() => undefined);
                    }}
                  >
                    Open
                  </Link>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
