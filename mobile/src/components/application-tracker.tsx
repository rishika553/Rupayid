import { StyleSheet, Text, View } from 'react-native';
import { applicationStages, type StageState } from '@/lib/application-stages';
import { colors, font } from '@/ui/theme';

const MARK: Record<StageState, { symbol: string; color: string; spoken: string }> = {
  done: { symbol: '✓', color: colors.success, spoken: 'completed' },
  current: { symbol: '●', color: colors.primary, spoken: 'current stage' },
  failed: { symbol: '✕', color: colors.danger, spoken: 'stopped here' },
  upcoming: { symbol: '', color: colors.border, spoken: 'not reached yet' },
};

export function ApplicationTracker({ status }: { status: string }) {
  return (
    <View style={{ gap: 10 }}>
      {applicationStages(status).map(({ label, state }) => (
        <View key={label} style={s.row} accessible accessibilityLabel={`${label}, ${MARK[state].spoken}`}>
          <View style={[s.dot, { backgroundColor: MARK[state].color }]}>
            <Text style={s.symbol}>{MARK[state].symbol}</Text>
          </View>
          <Text
            style={[
              s.label,
              state === 'upcoming' && { color: colors.textMuted },
              (state === 'current' || state === 'failed') && font.bold,
            ]}
          >
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  symbol: { color: 'white', fontSize: 11, ...font.bold },
  label: { fontSize: 13, color: colors.textPrimary, flex: 1 },
});
