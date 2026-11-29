import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Colors, Spacing, Type } from '@/constants/theme';
import { useT } from '@/i18n';

import { EmergencyCard } from './emergency-card';

export function NoNearbyVolunteers({ onBack }: { onBack: () => void }) {
  const t = useT('volunteer');
  const tc = useT('common');
  return (
    <View style={styles.page}>
      <Text style={styles.title} accessibilityRole="header">{t('selection.noNearbyTitle')}</Text>
      <Text style={styles.body}>{t('selection.noNearbyBody')}</Text>
      <EmergencyCard />
      <Button label={tc('actions.back')} variant="link" onPress={onBack} style={styles.back} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.lg, paddingTop: Spacing.lg },
  title: { ...Type.title, fontSize: 26, lineHeight: 32 },
  body: { ...Type.body, color: Colors.text },
  back: { alignSelf: 'center' },
});
