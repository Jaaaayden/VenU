import { useSyncExternalStore } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { StepHeader } from '@/components/form-section';
import { BackLink } from '@/components/top-bar';
import { Colors, Face, Radius, Spacing, Type } from '@/constants/theme';
import { SPEECH_RATES, type SpeechRate } from '@/features/settings/read-aloud';
import { useReadAloud } from '@/features/settings/read-aloud-context';
import { useLayoutRtl, useT } from '@/i18n';

const HOVER_QUERY = '(hover: hover) and (pointer: fine)';
const hoverQuery = () =>
  Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(HOVER_QUERY) : null;
/** Whether this device has a mouse or trackpad (read-aloud on hover needs one); false while rendering on the server. */
const hasHoverPointer = () => hoverQuery()?.matches ?? false;
function subscribeHover(onChange: () => void) {
  const query = hoverQuery();
  query?.addEventListener?.('change', onChange);
  return () => query?.removeEventListener?.('change', onChange);
}

/** Profile → Accessibility: free browser speech for translated controls and labels. */
export default function AccessibilityScreen() {
  const { settings, available, updateSettings, speak, stop } = useReadAloud();
  const t = useT('profile');
  const webRtl = useLayoutRtl() && Platform.OS === 'web';
  const hoverAvailable = useSyncExternalStore(subscribeHover, hasHoverPointer, () => false);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <BackLink label={t('tab.title')} fallback="/profile" />
      <ScrollView contentContainerStyle={styles.content}>
        <StepHeader title={t('accessibility.title')} subtitle={t('accessibility.subtitle')} />

        <View style={styles.card}>
          <SettingRow
            label={t('accessibility.readAloud')}
            hint={t('accessibility.readAloudHint')}
            value={settings.enabled}
            stateOn={t('accessibility.on')}
            stateOff={t('accessibility.off')}
            rtl={webRtl}
            disabled={!available}
            onPress={() => updateSettings({ enabled: !settings.enabled })}
          />
          {hoverAvailable && (
            <>
              <View style={styles.divider} />
              <SettingRow
                label={t('accessibility.readOnHover')}
                hint={t('accessibility.readOnHoverHint')}
                value={settings.hoverEnabled}
                stateOn={t('accessibility.on')}
                stateOff={t('accessibility.off')}
                rtl={webRtl}
                disabled={!available || !settings.enabled}
                onPress={() => updateSettings({ hoverEnabled: !settings.hoverEnabled })}
              />
            </>
          )}
        </View>

        <View style={styles.speedCard}>
          <Text style={styles.label}>{t('accessibility.speed')}</Text>
          <Text style={styles.hint}>{t('accessibility.speedHint')}</Text>
          <View style={styles.speedOptions}>
            {SPEECH_RATES.map((rate: SpeechRate) => {
              const selected = rate === settings.rate;
              return (
                <Pressable
                  key={rate}
                  onPress={() => updateSettings({ rate })}
                  disabled={!available}
                  accessibilityRole="radio"
                  accessibilityLabel={t('accessibility.speedOption', { rate: rate.toFixed(1) })}
                  accessibilityState={{ checked: selected, disabled: !available }}
                  aria-checked={selected}
                  style={({ pressed }) => [styles.speedOption, selected && styles.speedOptionSelected, pressed && styles.pressed, !available && styles.disabled]}>
                  <Text style={[styles.speedText, selected && styles.speedTextSelected]}>{rate.toFixed(1)}×</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {!available ? (
          <View style={styles.note}>
            <Text style={styles.noteText}>{t('accessibility.unavailable')}</Text>
          </View>
        ) : (
          <View style={styles.note}>
            <Text style={styles.noteText}>{t('accessibility.note')}</Text>
          </View>
        )}

        <View style={styles.actions}>
          <Button
            label={t('accessibility.sample')}
            onPress={() => speak(t('accessibility.sampleText'))}
            disabled={!available || !settings.enabled}
            style={styles.actionButton}
          />
          <View style={styles.actionButton} {...({ 'data-read-aloud-ignore': 'true' } as object)}>
            <Button label={t('accessibility.stop')} onPress={stop} variant="secondary" disabled={!available} style={styles.stopButton} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SettingRow({
  label,
  hint,
  value,
  stateOn,
  stateOff,
  rtl,
  disabled,
  onPress,
}: {
  label: string;
  hint: string;
  value: boolean;
  stateOn: string;
  stateOff: string;
  rtl: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled }}
      aria-checked={value}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}>
      <View style={styles.rowText}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Text style={[styles.state, value ? styles.stateOn : styles.stateOff]}>{value ? stateOn : stateOff}</Text>
      <View pointerEvents="none" aria-hidden style={rtl && styles.mirror} {...(rtl ? ({ dir: 'ltr' } as object) : {})}>
        <Switch
          value={value}
          disabled={Platform.OS === 'web'}
          trackColor={{ false: Colors.controlBorder, true: Colors.primary }}
          thumbColor={Colors.surface}
          {...({ activeThumbColor: Colors.surface } as object)}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.gutter, paddingTop: Spacing.lg, paddingBottom: 48 },
  card: { borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.controlBorder, backgroundColor: Colors.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 68, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, gap: Spacing.md },
  rowText: { flex: 1, gap: 3 },
  label: { ...Face.displayMedium, fontSize: 15, lineHeight: 20, color: Colors.text },
  hint: { ...Type.caption },
  state: { ...Face.textSemiBold, fontSize: 12, lineHeight: 16, textTransform: 'uppercase' },
  stateOn: { color: Colors.primary },
  stateOff: { color: Colors.textMuted },
  divider: { height: 1, backgroundColor: Colors.divider, marginStart: Spacing.lg },
  speedCard: { marginTop: Spacing.lg, padding: Spacing.lg, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.controlBorder, backgroundColor: Colors.surface, gap: Spacing.xs },
  speedOptions: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
  speedOption: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.sm, borderWidth: 1, borderColor: Colors.controlBorder, backgroundColor: Colors.surface },
  speedOptionSelected: { borderColor: Colors.primary, backgroundColor: Colors.primarySoft },
  speedText: { ...Face.textSemiBold, fontSize: 14, color: Colors.text },
  speedTextSelected: { color: Colors.primary },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  note: { marginTop: Spacing.lg, padding: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.surfaceAlt },
  noteText: { ...Type.caption },
  actions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.lg },
  actionButton: { flex: 1 },
  stopButton: { width: '100%', paddingHorizontal: Spacing.sm },
  mirror: { transform: [{ scaleX: -1 }] },
});