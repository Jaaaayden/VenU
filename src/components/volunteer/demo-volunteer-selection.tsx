import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { FigmaIcon } from '@/components/icons/figma-icon';
import { Colors, Fonts, Radius, Spacing, Type } from '@/constants/theme';
import { formatDistance } from '@/features/volunteer/format';
import type { DemoVolunteerCandidate } from '@/features/volunteer/types';
import { languageOf, useT } from '@/i18n';

import { useStartAligned } from './start-aligned';

interface Props {
  candidates: DemoVolunteerCandidate[];
  onBack: () => void;
  onSubmit: (selected: DemoVolunteerCandidate[]) => void;
}

const MAX_SELECTED = 3;

export function DemoVolunteerSelection({ candidates, onBack, onSubmit }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const t = useT('volunteer');
  const tc = useT('common');
  const startAligned = useStartAligned();

  function toggle(id: string) {
    setSelectedIds(current => {
      if (current.includes(id)) return current.filter(selected => selected !== id);
      if (current.length >= MAX_SELECTED) return current;
      return [...current, id];
    });
  }

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">{t('selection.title')}</Text>
        <Text style={styles.subtitle}>{t('selection.subtitle')}</Text>
        <Text style={styles.count} accessibilityLiveRegion="polite">
          {t('selection.selectedCount', { count: selectedIds.length })}
        </Text>
      </View>

      <View style={styles.list}>
        {candidates.slice(0, 10).map(candidate => {
          const selected = selectedIds.includes(candidate.id);
          const distance = formatDistance(candidate.distanceMeters * 3.28084, languageOf(t));
          return (
            <Pressable
              key={candidate.id}
              onPress={() => toggle(candidate.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              aria-checked={selected}
              style={({ pressed }) => [styles.card, selected && styles.cardSelected, pressed && styles.pressed]}>
              <View style={[styles.check, selected && styles.checkSelected]}>
                {selected ? <FigmaIcon name="check-circle" size={16} color={Colors.onPrimary} /> : null}
              </View>
              <View style={styles.details}>
                <Text style={[styles.name, startAligned]}>{candidate.name}</Text>
                <Text style={styles.distance}>{t('match.awayLabel', { distance })}</Text>
                <View style={styles.tags}>
                  {candidate.tags.map((tag, index) => (
                    <View key={`${tag.label}-${index}`} style={[styles.tag, tag.tone === 'success' ? styles.skillTag : styles.languageTag]}>
                      <Text style={[styles.tagText, tag.tone === 'success' && styles.skillText]}>
                        {tag.skill ? t(`skills.${tag.skill}`) : tag.label}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.actions}>
        <Button
          label={t('form.send')}
          size="lg"
          disabled={selectedIds.length === 0}
          onPress={() => onSubmit(candidates.filter(candidate => selectedIds.includes(candidate.id)))}
        />
        <Button label={tc('actions.back')} variant="link" onPress={onBack} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.lg },
  header: { gap: Spacing.sm },
  title: { ...Type.title, fontSize: 26, lineHeight: 32 },
  subtitle: { fontFamily: Fonts.text, fontSize: 14, lineHeight: 20, color: Colors.text },
  count: { ...Type.label, color: Colors.primary },
  list: { gap: Spacing.sm },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.controlBorder,
    backgroundColor: Colors.surface,
  },
  cardSelected: { borderWidth: 2, borderColor: Colors.primary, backgroundColor: Colors.primarySoft },
  pressed: { opacity: 0.8 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: Colors.textFaint, alignItems: 'center', justifyContent: 'center' },
  checkSelected: { borderColor: Colors.primary, backgroundColor: Colors.primary },
  details: { flex: 1, gap: Spacing.xs },
  name: { ...Type.bodyStrong },
  distance: { ...Type.caption, color: Colors.textMuted },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  tag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: Radius.sm },
  skillTag: { backgroundColor: Colors.success },
  languageTag: { backgroundColor: Colors.warning },
  tagText: { fontFamily: Fonts.text, fontSize: 12, lineHeight: 16, color: Colors.ink },
  skillText: { color: Colors.onPrimary },
  actions: { gap: Spacing.sm, marginTop: Spacing.sm },
});
