import React, { useEffect, useState } from 'react';
import { Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { platformApi, type PromoBanner } from '../api/platformApi';
import type { AdminSession } from '../types/pms';
import { COLORS } from '../theme/colors';

/** Promotional banners from DirectStay (set by SuperAdmin), swipeable, shown on the Home screen. */
export function PromoBannerCarousel({ session }: { session: AdminSession | null }) {
  const [banners, setBanners] = useState<PromoBanner[]>([]);
  const [index, setIndex] = useState(0);
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width - 32, 560);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    platformApi
      .banners(session)
      .then((r) => alive && setBanners(r.banners || []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session]);

  if (banners.length === 0) return null;

  const open = (b: PromoBanner) => {
    if (b.linkUrl) Linking.openURL(b.linkUrl).catch(() => {});
  };

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        pagingEnabled
        snapToInterval={cardWidth + 10}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / (cardWidth + 10)))}
      >
        {banners.map((b) => (
          <TouchableOpacity
            key={b.id}
            activeOpacity={b.linkUrl ? 0.9 : 1}
            onPress={() => open(b)}
            style={[styles.card, { width: cardWidth, backgroundColor: b.backgroundColor || COLORS.espresso }]}
          >
            {b.imageUrl ? <Image source={{ uri: b.imageUrl }} style={StyleSheet.absoluteFillObject} resizeMode="cover" /> : null}
            {b.imageUrl ? <View style={styles.shade} /> : null}
            <View style={styles.textBox}>
              {b.title ? (
                <Text style={styles.title} numberOfLines={2}>
                  {b.title}
                </Text>
              ) : null}
              {b.subtitle ? (
                <Text style={styles.subtitle} numberOfLines={2}>
                  {b.subtitle}
                </Text>
              ) : null}
              {b.ctaLabel ? (
                <View style={styles.cta}>
                  <Text style={styles.ctaText}>{b.ctaLabel}</Text>
                </View>
              ) : null}
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
      {banners.length > 1 ? (
        <View style={styles.dots}>
          {banners.map((b, i) => (
            <View key={b.id} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 4, marginBottom: 12 },
  card: { height: 132, borderRadius: 20, overflow: 'hidden', justifyContent: 'flex-end' },
  shade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.32)' },
  textBox: { padding: 16 },
  title: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  subtitle: { color: 'rgba(255,255,255,0.9)', fontSize: 12.5, marginTop: 2 },
  cta: { alignSelf: 'flex-start', marginTop: 8, backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  ctaText: { color: '#24201B', fontSize: 12, fontWeight: '700' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 5, marginTop: 8 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.border },
  dotActive: { width: 16, backgroundColor: COLORS.gold },
});
