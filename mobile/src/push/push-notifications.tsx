import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import { useRouter, useSegments } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type * as PushModule from 'expo-notifications';
import { requireApi } from '@/api/client';
import { useAuth } from '@/auth/auth-context';
import { notificationRoute } from '@/lib/notification-route';

type Module = typeof PushModule;

// Expo Go has no remote push, and merely loading the package there logs errors.
// iOS would hand back an Apple token, which Firebase cannot send to.
const supported = Platform.OS === 'android' && !isRunningInExpoGo();

/** Asks for permission and returns this phone's Firebase token, or null when push is off. */
async function getToken(push: Module): Promise<string | null> {
  // Android 13+ only shows the permission question once a channel exists.
  await push.setNotificationChannelAsync('default', {
    name: 'RupayAid updates',
    importance: push.AndroidImportance.HIGH,
  });
  let permission = await push.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) permission = await push.requestPermissionsAsync();
  if (!permission.granted) return null;
  return String((await push.getDevicePushTokenAsync()).data);
}

/** Registers the signed-in phone and opens the right screen when a notification is tapped. */
export function PushNotifications() {
  const { client, setPushToken } = useAuth();
  const cache = useQueryClient();
  const router = useRouter();
  const inApp = useSegments()[0] === '(app)';
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const push = require('expo-notifications') as Module;
    let active = true;
    push.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    const register = async (token: string) => {
      await requireApi(client.post('/notifications/devices', { token, platform: 'android' }));
      if (active) setPushToken(token);
    };
    getToken(push)
      .then((token) => (token && active ? register(token) : undefined))
      // Push is an extra: in-app notifications keep working without Firebase or a connection.
      .catch((error: unknown) => {
        if (__DEV__) console.log('[Push] not registered:', error);
      });
    const rotated = push.addPushTokenListener((token) => void register(String(token.data)).catch(() => undefined));
    const received = push.addNotificationReceivedListener(() => void cache.invalidateQueries());
    return () => {
      active = false;
      rotated.remove();
      received.remove();
    };
  }, [client, cache, setPushToken]);

  useEffect(() => {
    // Wait for the signed-in screens, so the first redirect cannot replace the opened page.
    if (!supported || !inApp) return;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const push = require('expo-notifications') as Module;
    const open = (response: PushModule.NotificationResponse | null) => {
      if (!response) return;
      const { identifier, content } = response.notification.request;
      push.clearLastNotificationResponse();
      if (handled.current === identifier) return;
      handled.current = identifier;
      const data = (content.data ?? {}) as { type?: unknown; referenceId?: unknown; notificationId?: unknown };
      void cache.invalidateQueries();
      if (typeof data.notificationId === 'string') {
        void client.patch(`/notifications/${data.notificationId}/read`).catch(() => undefined);
      }
      const route =
        typeof data.type === 'string'
          ? notificationRoute(data.type, typeof data.referenceId === 'string' ? data.referenceId : null)
          : null;
      router.push((route ?? '/(app)/notifications') as never);
    };
    // The tap that started a closed app is waiting here.
    open(push.getLastNotificationResponse());
    const tapped = push.addNotificationResponseReceivedListener(open);
    return () => tapped.remove();
  }, [inApp, client, cache, router]);

  return null;
}
