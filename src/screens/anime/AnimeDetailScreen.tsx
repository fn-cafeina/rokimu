import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { AnimeDetailsHeader } from '@/screens/anime/components/AnimeDetailsHeader';
import { EpisodeSheetModal } from '@/screens/anime/components/AnimeEpisodeModal';
import { EpisodeRangeSelector } from '@/screens/anime/components/EpisodeRangeSelector';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { AppRefreshControl } from '@/components/ui/AppRefreshControl';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { DetailTopBar } from '@/screens/anime/components/DetailTopBar';
import { DetailTabs, DETAIL_TABS_HEIGHT, type DetailTab } from '@/screens/anime/components/DetailTabs';
import { DetailSkeleton } from '@/screens/anime/components/DetailSkeleton';
import { useAnimeDetailScreen } from '@/hooks/useAnimeDetailScreen';
import { navigateBack } from '@/utils/navigation';
import { useHistoryStore } from '@/stores/historyStore';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { EpisodeDownloadButton } from '@/screens/anime/components/EpisodeDownloadButton';
import { WATCHED_THRESHOLD, calcProgress, collectEpisodeProgress, pickCtaEpisode } from '@/hooks/episodeProgress';
import { TAB_BAR_OFFSET } from '@/utils/layout';
import { orderEpisodes } from '@/hooks/episodePagination';

import { useLocalSearchParams } from 'expo-router';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import Feather from '@expo/vector-icons/Feather';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';
import { ACCENT_COLOR } from '@/config/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCrossfade } from '@/hooks/useCrossfade';
import type { Episode, HistoryItem } from '@/types';

const DETAIL_TOP_BAR_HEIGHT = 56;
const scrollOffsets = new Map<string, number>();

interface EpisodeRowProps {
  slug: string;
  episode: Episode;
  entry: HistoryItem | undefined;
  onPress: (episode: Episode) => void;
  onDownload: (episode: Episode) => void;
}

const EpisodeRow = memo(function EpisodeRow({ slug, episode, entry, onPress, onDownload }: EpisodeRowProps) {
  const progress = entry?.progress ?? 0;
  const duration = entry?.duration ?? 0;
  const hasProgress = progress > 0 && duration > 0;
  const pct = hasProgress ? calcProgress(progress, duration) : 0;
  const isWatched = pct >= WATCHED_THRESHOLD;
  // A finished episode fills the bar; the row itself stays plain,
  // so the bar is the only thing that reports the progress
  const barProgress = isWatched ? duration : progress;

  const stateLabel = isWatched ? ', visto' : hasProgress ? `, ${Math.round(pct)}% visto` : '';

  return (
    <AnimatedPressable
      onPress={() => onPress(episode)}
      accessibilityLabel={`Episodio ${episode.number}${stateLabel}`}
    >
      <View className='rounded-xl bg-neutral-900 overflow-hidden'>
        <View className='flex-row items-center justify-between p-4'>
          <View className='flex-row items-center gap-2'>
            <Text className='text-base font-semibold text-white'>Episodio {episode.number}</Text>
            {isWatched ? (
              <Feather name='check-circle' size={16} color={ACCENT_COLOR} />
            ) : null}
          </View>
          <View className='flex-row items-center gap-4'>
            <EpisodeDownloadButton
              slug={slug}
              number={episode.number}
              onRequestDownload={() => onDownload(episode)}
            />
          </View>
        </View>
        {hasProgress ? (
          <ProgressBar progress={barProgress} duration={duration} />
        ) : null}
      </View>
    </AnimatedPressable>
  );
});

const RowSeparator = () => <View style={{ height: 12 }} />;

const AnimeDetailsContent = memo(function AnimeDetailsContent() {
  const { slug } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const {
    anime, view, isRefreshing, error, playServer, playSaved, servers, serverLoading, serverError, serverOffline, retryServers, toggleEpisodeOrder,
    isExpanded, setIsExpanded, selectedEpisode, closeModal,
    activeRangeIdx, setActiveRangeIdx, isRestoring,
    ranges, visibleEpisodes, isAscending, handleEpisodePress, handleDownloadPress, refresh,
  } = useAnimeDetailScreen(slug as string);

  // Subscribed so returning from the player repaints the episode progress bars
  const lastViewed = useHistoryStore((s) => s.lastViewed);

  // One lookup per episode instead of a history scan per row per render
  const progressByNumber = useMemo(() => {
    const map = new Map<string, HistoryItem>();
    for (const item of lastViewed) {
      if (item.url === slug) map.set(item.number, item);
    }
    return map;
  }, [lastViewed, slug]);

  const { ctaEpisode, ctaMode, watchedCount } = useMemo(() => {
    const ordered = orderEpisodes(anime?.episodes ?? []);
    const progress = collectEpisodeProgress(ordered, lastViewed, slug as string);
    const cta = pickCtaEpisode(ordered, progress);
    const first = ordered[0] ?? null;
    // Nothing played starts at episode one; everything watched offers a
    // rewatch of episode one instead of dropping the CTA and shifting layout
    const mode: 'continue' | 'start' | 'rewatch' =
      cta != null ? 'continue' : progress.length === 0 ? 'start' : 'rewatch';
    return {
      ctaEpisode: cta?.episode ?? first,
      ctaMode: mode,
      watchedCount: progress.filter((item) => item.ratio >= WATCHED_THRESHOLD).length,
    };
  }, [anime?.episodes, lastViewed, slug]);

  const renderEpisode = useCallback(({ item }: { item: Episode }) => (
    <View className='px-5'>
      <EpisodeRow
        slug={slug as string}
        episode={item}
        entry={progressByNumber.get(item.number)}
        onPress={handleEpisodePress}
        onDownload={handleDownloadPress}
      />
    </View>
  ), [slug, progressByNumber, handleEpisodePress, handleDownloadPress]);

  const showContent = view === 'content';
  const { keepSkeleton, skeletonStyle, contentStyle } = useCrossfade(showContent);
  const scrollY = useSharedValue(0);
  const listRef = useRef<FlashListRef<Episode>>(null);
  const anchorYRef = useRef<Record<DetailTab, number>>({ resumen: 0, episodios: 0, relacionados: 0 });
  const [activeTab, setActiveTab] = useState<DetailTab>('resumen');
  const slugKey = slug as string;
  const hasRelations = anime?.relations != null && (
    anime.relations.prequel.length + anime.relations.sequel.length + anime.relations.related.length
  ) > 0;
  const barsHeight = insets.top + DETAIL_TOP_BAR_HEIGHT + DETAIL_TABS_HEIGHT;

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared values are mutable boxes by design; the compiler cannot model them
    scrollY.value = y;
    scrollOffsets.set(slugKey, y);
    const anchors = anchorYRef.current;
    const next: DetailTab =
      hasRelations && y >= anchors.relacionados - 8 ? 'relacionados'
        : y >= anchors.episodios - 8 ? 'episodios'
          : 'resumen';
    setActiveTab((prev) => (prev === next ? prev : next));
  }, [scrollY, slugKey, hasRelations]);

  const handleAnchorLayout = useCallback((tab: 'episodios' | 'relacionados', y: number) => {
    anchorYRef.current[tab] = y;
  }, []);

  const handleSelectTab = useCallback((tab: DetailTab) => {
    setActiveTab(tab);
    const offset = tab === 'resumen' ? 0 : anchorYRef.current[tab];
    listRef.current?.scrollToOffset({ offset, animated: true });
  }, []);

  const handleListLoad = useCallback(() => {
    const saved = scrollOffsets.get(slugKey);
    if (saved != null && saved > 0) {
      listRef.current?.scrollToOffset({ offset: saved, animated: false });
    }
  }, [slugKey]);

  if (view === 'error') {
    return (
      <View className='flex-1 bg-black'>
        <DetailTopBar anime={anime} onBack={navigateBack} />
        <ErrorState error={error} onRetry={refresh} />
      </View>
    );
  }

  return (
    <View className='flex-1 bg-black'>
      {showContent ? (
        <Animated.View style={[{ flex: 1 }, contentStyle]}>
          <View className='flex-1 bg-black'>
              <FlashList
                ref={listRef}
                data={visibleEpisodes}
                keyExtractor={(item: Episode) => item.id}
                renderItem={renderEpisode}
                ItemSeparatorComponent={RowSeparator}
                contentContainerStyle={{ paddingTop: barsHeight, paddingBottom: TAB_BAR_OFFSET + insets.bottom, flexGrow: 1 }}
                showsVerticalScrollIndicator={false}
                onScroll={handleScroll}
                onLoad={handleListLoad}
                scrollEventThrottle={16}
                refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={refresh} />}
                ListHeaderComponent={
                  <>
                    <AnimeDetailsHeader
                      anime={anime}
                      relations={anime?.relations ?? null}
                      isExpanded={isExpanded}
                      setIsExpanded={setIsExpanded}
                      isAscending={isAscending}
                      toggleSort={toggleEpisodeOrder}
                      ctaEpisode={ctaEpisode}
                      ctaMode={ctaMode}
                      onResume={handleEpisodePress}
                      watchedCount={watchedCount}
                      onAnchorLayout={handleAnchorLayout}
                    />
                    {ranges.length > 0 && (
                      <EpisodeRangeSelector ranges={ranges} activeRangeIdx={activeRangeIdx} setActiveRangeIdx={setActiveRangeIdx} isRestoring={isRestoring} />
                    )}
                    <View style={{ height: 12 }} />
                  </>
                }
                ListEmptyComponent={
                  <EmptyState
                    title='Sin episodios'
                    subtitle='Este anime aún no tiene episodios disponibles. Vuelve más tarde para comprobarlo.'
                  />
                }
              />

              <View className='absolute left-0 right-0 top-0' style={{ zIndex: 10, elevation: 10 }}>
                <DetailTopBar anime={anime} onBack={navigateBack} scrollY={scrollY} />
              </View>
              <View
                className='absolute left-0 right-0'
                style={{ top: insets.top + DETAIL_TOP_BAR_HEIGHT, zIndex: 9, elevation: 9 }}
              >
                <DetailTabs
                  active={activeTab}
                  onSelect={handleSelectTab}
                  showRelated={hasRelations}
                  scrollY={scrollY}
                />
              </View>

              <EpisodeSheetModal
                slug={slug as string}
                episode={selectedEpisode}
                animeTitle={anime?.title ?? ''}
                animeImage={anime?.image ?? ''}
                servers={servers}
                isLoading={serverLoading}
                error={serverError}
                isOffline={serverOffline}
                onRetry={retryServers}
                onPlayServer={playServer}
                onPlaySaved={playSaved}
                onClose={closeModal}
              />
            </View>
        </Animated.View>
      ) : null}
      {keepSkeleton || !showContent ? (
        <Animated.View style={[StyleSheet.absoluteFill, skeletonStyle]}>
          <DetailSkeleton topBar={<DetailTopBar anime={anime} onBack={navigateBack} />} />
        </Animated.View>
      ) : null}
    </View>
  );
});

export default function AnimeDetails() {
  return (
    <ErrorBoundary>
      <AnimeDetailsContent />
    </ErrorBoundary>
  );
}
