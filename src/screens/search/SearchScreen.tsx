import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { useSearchScreen } from "@/hooks/useSearchScreen";
import { useCatalogStore } from "@/stores/catalogStore";
import { EMPTY_FILTER, filterSummary } from "@/config/browse";
import { deriveView } from "@/utils/resource";
import { useCallback, useEffect } from "react";
import { View } from "react-native";
import { SearchTopBar } from "./components/SearchTopBar";
import { EmptyResultsOverlay, LoadingMorePill, SearchResults } from "./components/SearchResults";

function SearchScreenContent() {
  const { searchTerm, searchAnimes, isLoading, isPending, error, hasQuery, handleTextChange, resetSearch, retrySearch } = useSearchScreen();

  // The catalog is the discover feed when nothing is typed: /directorio, no query
  const fetchCatalog = useCatalogStore((s) => s.fetchCatalog);
  const loadMore = useCatalogStore((s) => s.loadMore);
  const openSheet = useCatalogStore((s) => s.openSheet);
  const setFilter = useCatalogStore((s) => s.setFilter);
  const filter = useCatalogStore((s) => s.filter);
  const catalogQuery = useCatalogStore((s) => s.query);
  const catalog = useCatalogStore((s) => s.items);
  const isLoadingMore = useCatalogStore((s) => s.isLoadingMore);
  const homeResource = useCatalogStore((s) => s.resource);
  const catalogView = deriveView(homeResource, catalogQuery);
  const catalogError = homeResource.status === "error" ? homeResource.error : null;

  const summary = filterSummary(filter);

  // Cache-first, so ending a search costs nothing unless the listing is stale.
  // It also guarantees the grid on screen belongs to the filter it shows.
  useEffect(() => {
    if (hasQuery) return;
    void fetchCatalog();
  }, [hasQuery, fetchCatalog]);

  const handleEndReached = useCallback(() => {
    if (hasQuery) return;
    void loadMore();
  }, [hasQuery, loadMore]);

  const grid = hasQuery ? searchAnimes : catalog;
  const gridLoading = hasQuery ? isPending && grid.length === 0 : catalogView === "skeleton";
  const gridFailed = hasQuery ? error != null && grid.length === 0 : catalogView === "error";
  const refreshing = hasQuery ? isLoading : homeResource.status === "loading";

  return (
    <View className="flex-1 bg-black">
      <SearchTopBar
        searchTerm={searchTerm}
        onChangeText={handleTextChange}
        onReset={resetSearch}
        hasQuery={hasQuery}
        summary={summary}
        onOpenFilters={openSheet}
        onClearFilters={() => setFilter(EMPTY_FILTER)}
      />
      <SearchResults
        grid={grid}
        gridLoading={gridLoading}
        gridFailed={gridFailed}
        hasQuery={hasQuery}
        searchError={error}
        catalogError={catalogError}
        refreshing={refreshing}
        scrollResetKey={`${hasQuery}-${catalogQuery}`}
        onRetrySearch={retrySearch}
        onRetryCatalog={() => void fetchCatalog(true)}
        onRefreshSearch={retrySearch}
        onRefreshCatalog={() => void fetchCatalog(true)}
        onEndReached={handleEndReached}
      />
      <EmptyResultsOverlay
        gridLoading={gridLoading}
        gridFailed={gridFailed}
        gridCount={grid.length}
        hasQuery={hasQuery}
        searchTerm={searchTerm}
      />
      <LoadingMorePill isLoadingMore={isLoadingMore} />
    </View>
  );
}

export default function SearchScreen() {
  return (
    <ErrorBoundary>
      <SearchScreenContent />
    </ErrorBoundary>
  );
}
