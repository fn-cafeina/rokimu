import React, { memo, useMemo } from "react";
import type { AnimeDetail, AnimeRelations, Episode } from "@/types";
import {
  CoverHeader,
  EpisodesHeader,
  GenreChips,
  RelatedSection,
  ResumeCta,
  SynopsisSection,
  WatchedProgress,
  buildRelatedItems,
} from "./AnimeDetailsSections";

interface AnimeDetailsHeaderProps {
  anime: AnimeDetail | null;
  relations: AnimeRelations | null;
  isExpanded: boolean;
  setIsExpanded: (v: boolean) => void;
  isAscending: boolean;
  toggleSort: () => void;
  /** Episode the detail CTA opens; null hides the button. */
  ctaEpisode: Episode | null;
  /** What the CTA does: resume in progress, start, or rewatch from scratch. */
  ctaMode: "continue" | "start" | "rewatch";
  onResume: (episode: Episode) => void;
  watchedCount: number;
}

export const AnimeDetailsHeader = memo(
  ({
    anime,
    relations,
    isExpanded,
    setIsExpanded,
    isAscending,
    toggleSort,
    ctaEpisode,
    ctaMode,
    onResume,
    watchedCount,
  }: AnimeDetailsHeaderProps) => {
    const totalEpisodes = anime?.episodes.length ?? 0;
    const relatedItems = useMemo(() => buildRelatedItems(relations), [relations]);
    const genres = anime?.genres ?? [];

    return (
      <>
        <CoverHeader anime={anime} />

        {genres.length > 0 ? <GenreChips genres={genres} /> : null}

        {ctaEpisode != null ? (
          <ResumeCta episode={ctaEpisode} mode={ctaMode} onResume={onResume} />
        ) : null}

        {watchedCount > 0 && totalEpisodes > 0 ? (
          <WatchedProgress watchedCount={watchedCount} totalEpisodes={totalEpisodes} />
        ) : null}

        <SynopsisSection
          synopsis={anime?.synopsis ?? null}
          isExpanded={isExpanded}
          setIsExpanded={setIsExpanded}
        />

        {relatedItems != null ? <RelatedSection items={relatedItems} /> : null}

        <EpisodesHeader
          totalEpisodes={totalEpisodes}
          isAscending={isAscending}
          toggleSort={toggleSort}
        />
      </>
    );
  },
);

AnimeDetailsHeader.displayName = "AnimeDetailsHeader";
