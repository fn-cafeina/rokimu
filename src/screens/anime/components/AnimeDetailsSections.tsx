import { ACCENT_COLOR } from '@/config/theme';
import { FlashList } from '@shopify/flash-list';
import Feather from '@expo/vector-icons/Feather';
import { ScrollView, Text, View } from 'react-native';
import type { AnimeDetail, AnimeRelations, Episode, RelatedAnime } from '@/types';
import { navigateToRelatedAnime } from '@/utils/navigation';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { ImageWithLoader } from '@/components/ui/ImageWithLoader';
import { SectionTitle } from '@/components/ui/SectionTitle';
import { COVER_ASPECT_RATIO } from '@/utils/layout';

const TYPE_LABEL = { prequel: 'Precuela', sequel: 'Secuela' };

// Matches inkuru: the button reads "Ver más" until the text is short enough to fit.
const SYNOPSIS_LONG_LENGTH = 280;

function isAiringStatus(status: string | undefined): boolean {
  if (status == null) return false;
  const lower = status.toLowerCase();
  return lower.includes('emisión') || lower.includes('emision');
}

export function CoverHeader({ anime }: { anime: AnimeDetail | null }) {
  const status = anime?.status ?? '';
  const isAiring = isAiringStatus(anime?.status);
  return (
    <View className='flex-row px-5'>
      <View
        className='overflow-hidden rounded-2xl bg-neutral-800'
        style={{ width: '34%', aspectRatio: COVER_ASPECT_RATIO }}
      >
        <ImageWithLoader
          uri={anime?.image ?? ''}
          style={{ width: '100%', height: '100%', borderRadius: 16 }}
        />
      </View>
      <View className='ml-4 flex-1'>
        <Text
          accessibilityRole='header'
          numberOfLines={4}
          className='text-2xl font-extrabold tracking-tight text-white'
        >
          {anime?.title}
        </Text>
        {/* Empty status means the parser found none; claiming a state would be wrong */}
        {status !== '' ? (
          <View
            className={`mt-2 self-start rounded-lg px-2.5 py-1 ${isAiring ? 'bg-accent/15' : 'bg-neutral-800'}`}
          >
            <Text
              className={`text-[11px] font-bold uppercase tracking-wider ${isAiring ? 'text-accent' : 'text-neutral-400'}`}
            >
              {status}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function GenreChips({ genres }: { genres: string[] }) {
  return (
    <View className='mt-4'>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName='gap-1.5 px-5'>
        {genres.map((genre) => (
          <View key={genre} className='rounded-md bg-white/10 px-2.5 py-1'>
            <Text className='text-[10px] font-bold uppercase tracking-wider text-white/80'>
              {genre}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export function ResumeCta({
  episode,
  mode,
  onResume,
}: {
  episode: Episode;
  mode: 'continue' | 'start' | 'rewatch';
  onResume: (episode: Episode) => void;
}) {
  const label =
    mode === 'continue'
      ? `Continuar Episodio ${episode.number}`
      : mode === 'rewatch'
        ? `Volver a ver Episodio ${episode.number}`
        : 'Ver primer episodio';
  return (
    <View className='mt-4 px-5'>
      <AnimatedPressable
        accessibilityRole='button'
        onPress={() => { onResume(episode); }}
        className='min-h-14 items-center justify-center rounded-xl'
        style={{ backgroundColor: ACCENT_COLOR }}
      >
        <Text className='text-sm font-semibold text-neutral-950'>{label}</Text>
      </AnimatedPressable>
    </View>
  );
}

export function WatchedProgress({
  watchedCount,
  totalEpisodes,
}: {
  watchedCount: number;
  totalEpisodes: number;
}) {
  const progressPct = Math.min(100, Math.round((watchedCount / totalEpisodes) * 100));
  return (
    <View className='mt-4 px-5'>
      <View className='h-1.5 overflow-hidden rounded-full bg-neutral-800'>
        <View
          className='h-full rounded-full'
          style={{ width: `${progressPct}%`, backgroundColor: ACCENT_COLOR }}
        />
      </View>
      <Text className='mt-1.5 text-xs text-neutral-400'>
        {`${watchedCount} de ${totalEpisodes} episodios vistos`}
      </Text>
    </View>
  );
}

interface SynopsisSectionProps {
  synopsis: string | null;
  isExpanded: boolean;
  setIsExpanded: (v: boolean) => void;
}

export function SynopsisSection({
  synopsis,
  isExpanded,
  setIsExpanded,
}: SynopsisSectionProps) {
  const hasSynopsis = synopsis != null && synopsis.length > 0;
  const longSynopsis = hasSynopsis && synopsis.length > SYNOPSIS_LONG_LENGTH;
  if (!hasSynopsis) {
    return (
      <View className='mt-6 px-5'>
        <SectionTitle>Sinopsis</SectionTitle>
        <Text className='mt-3 text-[10px] font-semibold tracking-wider leading-none text-neutral-400'>
          Sinopsis no disponible
        </Text>
      </View>
    );
  }
  return (
    <View className='mt-6 px-5'>
      <SectionTitle>Sinopsis</SectionTitle>
      <AnimatedPressable
        accessibilityRole='button'
        accessibilityState={{ expanded: isExpanded }}
        className='mt-3'
        onPress={() => { setIsExpanded(!isExpanded); }}
      >
        <Text
          className='text-sm font-medium leading-6 text-neutral-400'
          numberOfLines={!isExpanded && longSynopsis ? 6 : undefined}
        >
          {synopsis}
        </Text>
        {longSynopsis ? (
          <Text className='mt-2 text-sm font-bold leading-6 text-accent'>
            {isExpanded ? 'Ver menos' : 'Ver más'}
          </Text>
        ) : null}
      </AnimatedPressable>
    </View>
  );
}

type RelatedItem = { anime: RelatedAnime; type: 'prequel' | 'sequel' | 'related' };

export function buildRelatedItems(relations: AnimeRelations | null): RelatedItem[] | null {
  if (relations == null) return null;
  const items: RelatedItem[] = [
    ...relations.prequel.map((a) => ({ anime: a, type: 'prequel' as const })),
    ...relations.sequel.map((a) => ({ anime: a, type: 'sequel' as const })),
    ...relations.related.map((a) => ({ anime: a, type: 'related' as const })),
  ];
  return items.length > 0 ? items : null;
}

export function RelatedSection({ items }: { items: RelatedItem[] }) {
  return (
    <View className='pt-6 px-5'>
      <SectionTitle>Relacionados</SectionTitle>
      <View className='mt-3'>
        <FlashList
          horizontal
          data={items}
          keyExtractor={(item) => `${item.type}-${item.anime.id}`}
          showsHorizontalScrollIndicator={false}
          renderItem={({ item }) => (
            <AnimatedPressable
              className='w-[100px] mr-3'
              accessibilityLabel={`${item.type === 'related' ? 'Relacionado' : TYPE_LABEL[item.type]}: ${item.anime.name}`}
              onPress={() => navigateToRelatedAnime(item.anime.slug)}
            >
              <View className='relative'>
                <ImageWithLoader
                  uri={item.anime.poster}
                  style={{ width: 100, height: 140, borderRadius: 10 }}
                />
                {item.type !== 'related' ? (
                  <View className='absolute top-1.5 left-1.5 rounded-md bg-accent px-1.5 py-0.5'>
                    <Text className='text-[9px] font-bold text-neutral-950 uppercase'>
                      {TYPE_LABEL[item.type]}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text className='mt-1 text-xs font-medium text-neutral-300' numberOfLines={2}>
                {item.anime.name}
              </Text>
            </AnimatedPressable>
          )}
        />
      </View>
    </View>
  );
}

export function EpisodesHeader({
  totalEpisodes,
  isAscending,
  toggleSort,
}: {
  totalEpisodes: number;
  isAscending: boolean;
  toggleSort: () => void;
}) {
  return (
    <View className='flex-row items-center justify-between px-5 pt-6'>
      <SectionTitle>{`Episodios (${totalEpisodes})`}</SectionTitle>
      <AnimatedPressable
        onPress={toggleSort}
        accessibilityLabel={isAscending ? 'Ordenar episodios: más recientes primero' : 'Ordenar episodios: más antiguos primero'}
        hitSlop={4}
        className='min-h-12 flex-row items-center justify-end gap-1.5'
      >
        <Text className='text-xs font-semibold text-accent'>
          {isAscending ? 'Antiguos primero' : 'Recientes primero'}
        </Text>
        <Feather
          name={isAscending ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={ACCENT_COLOR}
        />
      </AnimatedPressable>
    </View>
  );
}
