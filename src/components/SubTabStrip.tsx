import React from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { COLORS } from '../theme/colors';

export interface SubTabItem {
  id: string;
  label: string;
  count?: number;
  Icon?: any;
}

interface SubTabStripProps {
  tabs: SubTabItem[];
  activeId: string;
  onSelect: (id: string) => void;
}

export const SubTabStrip: React.FC<SubTabStripProps> = ({ tabs, activeId, onSelect }) => {
  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeId;
          const IconComp = tab.Icon;
          return (
            <TouchableOpacity
              key={tab.id}
              activeOpacity={0.8}
              onPress={() => onSelect(tab.id)}
              style={[styles.pill, isActive && styles.pillActive]}
            >
              {IconComp ? (
                <IconComp
                  size={14}
                  color={isActive ? COLORS.goldDark : COLORS.textSecondary}
                  strokeWidth={1.85}
                />
              ) : null}
              <Text style={[styles.pillText, isActive && styles.pillTextActive]} numberOfLines={1}>
                {tab.label}
              </Text>
              {typeof tab.count === 'number' && (
                <View style={[styles.countChip, isActive && styles.countChipActive]}>
                  <Text style={[styles.countText, isActive && styles.countTextActive]}>
                    {tab.count}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    gap: 7,
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexShrink: 0,
  },
  pillActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.gold,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  pillTextActive: {
    color: COLORS.goldDark,
    fontWeight: '600',
  },
  countChip: {
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 10,
    backgroundColor: COLORS.neutralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countChipActive: {
    backgroundColor: '#FFFFFF',
  },
  countText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  countTextActive: {
    color: COLORS.goldDark,
  },
});
