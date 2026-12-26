import { Stack, useRouter } from 'expo-router';
import { AppHeader } from '@/ui/premium';
import { colors } from '@/ui/theme';
export default function Layout() {
  const router = useRouter();
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.bg },
        header: ({ options, back }) => (
          <AppHeader
            title={options.title}
            onBack={back ? () => router.back() : undefined}
            onProfile={() => router.push('/(app)/profile')}
          />
        ),
      }}
    >
      <Stack.Screen name="index" options={{ title: 'My Funds' }} />
      <Stack.Screen name="[id]" options={{ title: 'Funds details' }} />
      <Stack.Screen name="submitted/[id]" options={{ title: 'Application status' }} />
      <Stack.Screen name="apply/index" options={{ title: 'Request for Funds' }} />
    </Stack>
  );
}
