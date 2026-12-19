import { AnimeCard } from '@/components/AnimeCard';
import { AppRefreshControl } from '@/components/ui/AppRefreshControl';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { ACCENT_COLOR } from '@/config/theme';
import { TAB_BAR_OFFSET, calcCardWidth } from '@/utils/layout';
import type { Anime, AppError } from '@/types';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GridSkeleton } from './GridSkeleton';

interface SearchResultsProps {
  grid: Anime[];
  gridLoading: boolean;
  gridFailed: boolean;
  hasQuery: boolean;
  searchError: AppError | null;
  catalogError: AppError | null;
  refreshing: boolean;
  scrollResetKey: string;
  onRetrySearch: () => void;
  onRetryCatalog: () => void;
  onRefreshSearch: () => void;
  onRefreshCatalog: () => void;
  onEndReached: () => void;
}

export function SearchResults({
  grid,
  gridLoading,
  gridFailed,
  hasQuery,
  searchError,
  catalogError,
  refreshing,
  scrollResetKey,
  onRetrySearch,
  onRetryCatalog,
  onRefreshSearch,
  onRefreshCatalog,
  onEndReached,
}: SearchResultsProps) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = calcCardWidth(screenWidth);
  const listRef = useRef<FlashListRef<Anime>>(null);

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [scrollResetKey]);

  const renderCard = useCallback(({ item }: { item: Anime }) => (
    // FlashList does not measure root margins, so the row gap lives in padding
    <View style={{ paddingHorizontal: 6, paddingBottom: 12 }}>
      <AnimeCard anime={item} width={cardWidth} />
    </View>
  ), [cardWidth]);

  return (
    <View className='flex-1 bg-black px-5'>
      {gridLoading ? (
        // Same box as the FlashList, minus the tab bar strip: whole rows only
        <View className='flex-1' style={{ marginBottom: TAB_BAR_OFFSET + insets.bottom }}>
          <GridSkeleton />
        </View>
      ) : null}
      {!gridLoading && gridFailed ? (
        hasQuery ? (
          <ErrorState title='No se pudo buscar' error={searchError} onRetry={onRetrySearch} />
        ) : (
          <ErrorState title='No se pudo cargar el catálogo' error={catalogError} onRetry={onRetryCatalog} />
        )
      ) : null}
      {!gridLoading && !gridFailed ? (
        <FlashList
          ref={listRef}
          data={grid}
          keyExtractor={(item: Anime) => item.url}
          numColumns={3}
          renderItem={renderCard}
          // The px-5 wrapper owns the outer padding; cells add the gap
          contentContainerStyle={{ paddingTop: 4, paddingBottom: TAB_BAR_OFFSET + insets.bottom, flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps='handled'
          keyboardDismissMode='on-drag'
          onEndReached={onEndReached}
          onEndReachedThreshold={0.5}
          refreshControl={
            <AppRefreshControl
              refreshing={refreshing}
              onRefresh={hasQuery ? onRefreshSearch : onRefreshCatalog}
            />
          }
        />
      ) : null}
    </View>
  );
}

interface SearchOverlayProps {
  gridLoading: boolean;
  gridFailed: boolean;
  gridCount: number;
  hasQuery: boolean;
  searchTerm: string;
  isLoadingMore: boolean;
}

export function EmptyResultsOverlay({
  gridLoading,
  gridFailed,
  gridCount,
  hasQuery,
  searchTerm,
}: Omit<SearchOverlayProps, 'isLoadingMore'>) {
  const insets = useSafeAreaInsets();
  if (gridLoading || gridFailed || gridCount > 0) return null;
  // Overlay, not ListEmptyComponent: the search header sits outside the list,
  // so centering inside it would drop the empty state below library's center.
  // Absolute over the whole screen, at root level, with library's paddings
  // keeps both equal.
  return (
    <View
      pointerEvents='none'
      className='absolute inset-0 items-center justify-center'
      style={{ paddingTop: insets.top + 16, paddingBottom: TAB_BAR_OFFSET + insets.bottom }}
    >
      {hasQuery ? (
        <EmptyState
          icon='search'
          title={`Sin resultados para «${searchTerm.trim()}»`}
          subtitle='Probá con otro término.'
        />
      ) : (
        <EmptyState icon='book-open' title='Sin resultados' subtitle='Probá con otros filtros.' />
      )}
    </View>
  );
}

export function LoadingMorePill({ isLoadingMore }: { isLoadingMore: boolean }) {
  const insets = useSafeAreaInsets();
  if (!isLoadingMore) return null;
  // Overlay, not a list footer: the footer sits a screen below the trigger,
  // so the spinner only showed when the user kept scrolling past the end
  return (
    <View
      className='absolute left-0 right-0 items-center'
      style={{ bottom: TAB_BAR_OFFSET + insets.bottom + 8 }}
      pointerEvents='none'
    >
      <View className='bg-neutral-900 border border-neutral-800 rounded-full px-4 py-2'>
        <ActivityIndicator size='small' color={ACCENT_COLOR} />
      </View>
    </View>
  );
}
