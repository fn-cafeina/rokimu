import Feather from '@expo/vector-icons/Feather';
import React, { useMemo } from 'react';
import { Alert, Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppError, Episode, EpisodeSheetRow, VideoServer } from '@/types';
import {
  downloadKey,
  useDownloadsStore,
  type DownloadEntry,
} from '@/stores/downloadsStore';
import { entriesForEpisode } from '@/utils/downloadQueue';
import { useSettingsStore } from '@/stores/settingsStore';
import { orderServers } from '@/utils/serverOrder';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { Skeleton } from '@/components/ui/Skeleton';
import { ACCENT_COLOR } from '@/config/theme';

interface AnimeEpisodeModalProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  rows: EpisodeSheetRow[];
  /** Server rows are still loading; true even when download rows already render */
  showSkeletons: boolean;
  /** Real fetch failure for this episode; never conflated with "no servers" */
  error?: AppError | null;
  /** No network: the sheet could not even ask for servers */
  isOffline?: boolean;
  onRetry?: () => void;
}

const ACTION_LABEL: Record<EpisodeSheetRow['icon'], (language: string) => string> = {
  download: (language) => `Descargar en ${language}`,
  trash: (language) => `Eliminar descarga en ${language}`,
  stop: (language) => `Detener descarga en ${language}`,
};

const ACTION_ICON: Record<EpisodeSheetRow['icon'], React.ComponentProps<typeof Feather>['name']> = {
  download: 'download',
  trash: 'trash-2',
  stop: 'square',
};

export const AnimeEpisodeModal = ({
  visible, onClose, title, rows, showSkeletons, error, isOffline, onRetry
}: AnimeEpisodeModalProps) => {
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  return (
    <Modal visible transparent animationType='fade' statusBarTranslucent onRequestClose={onClose}>
      <View className='flex-1 bg-black/80 justify-end'>
        <Pressable className='absolute inset-0' onPress={onClose} accessibilityLabel='Cerrar' />

        <Animated.View
          entering={SlideInDown.duration(220)}
          className='bg-neutral-900 rounded-t-2xl px-5 pt-3'
          style={{ paddingBottom: insets.bottom + 16 }}
        >
          <View className='self-center mb-4 h-1 w-10 rounded-full bg-neutral-600' />

          <View className='flex-row justify-between items-center mb-2'>
            <Text className='flex-1 text-white text-xl font-bold' numberOfLines={1}>{title}</Text>
            <AnimatedPressable
              onPress={onClose}
              accessibilityLabel='Cerrar'
              hitSlop={8}
              className='min-h-12 min-w-12 items-center justify-center'
            >
              <Feather name='x' size={20} color='#a3a3a3' />
            </AnimatedPressable>
          </View>

          <Text className='text-neutral-400 text-xs mb-2'>
            Selecciona un idioma
          </Text>

        <View className='gap-2'>
          {rows.map((row, index) => (
            <Animated.View key={row.key} entering={FadeIn.delay(index * 50).duration(200)}>
              <AnimatedPressable
                accessibilityLabel={`Reproducir en ${row.language}`}
                className='flex-row items-center bg-neutral-950 p-4 rounded-xl'
                onPress={row.onSelect}
              >
                <Text className='text-white font-bold flex-1'>{row.language}</Text>
                <Text className='text-[10px] font-semibold uppercase tracking-wider text-neutral-500'>
                  {row.hint}
                </Text>
                <AnimatedPressable
                  accessibilityLabel={ACTION_LABEL[row.icon](row.language)}
                  className='ml-3 h-8 w-8 items-center justify-center rounded-full bg-white/5'
                  hitSlop={8}
                  onPress={row.onAction}
                >
                  <Feather name={ACTION_ICON[row.icon]} size={14} color='#a3a3a3' />
                </AnimatedPressable>
              </AnimatedPressable>
            </Animated.View>
          ))}
          {/* Skeletons under the rows too: with a download running the rows
              never empty out, and the pending server rows would just be
              missing with no signal that they are on their way */}
          {showSkeletons ? (
            <View className='gap-2'>
              {Array.from({ length: 2 }).map((_, i) => (
                <View key={`skel-${i}`} className='flex-row items-center bg-neutral-950 p-4 rounded-xl'>
                  {/* h-8 matches the real row's action button box so the sheet
                      keeps its height when the languages arrive */}
                  <View className='h-8 justify-center'>
                    <Skeleton width={120} height={16} borderRadius={4} />
                  </View>
                </View>
              ))}
            </View>
          ) : error != null ? (
            <View className='h-48 justify-center items-center gap-3'>
              <Feather name='alert-circle' size={32} color='#404040' />
              <Text className='text-neutral-400 text-xs text-center px-6'>
                No se pudieron cargar los servidores
              </Text>
              {onRetry != null && (
                <AnimatedPressable
                  className='flex-row items-center px-5 py-2.5 rounded-xl bg-accent/15'
                  onPress={onRetry}
                >
                  <Feather name='refresh-cw' size={14} color={ACCENT_COLOR} />
                  <Text className='ml-2 text-xs font-semibold tracking-wide text-accent'>Reintentar</Text>
                </AnimatedPressable>
              )}
            </View>
          ) : rows.length === 0 ? (
            <View className='h-48 justify-center items-center px-6'>
              <Text className='text-neutral-400 text-xs text-center'>
                {isOffline
                  ? 'Sin conexión. Conectate para ver los servidores.'
                  : 'No hay servidor disponible'}
              </Text>
            </View>
          ) : null}
        </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

AnimeEpisodeModal.displayName = 'AnimeEpisodeModal';

interface EpisodeSheetModalProps {
  slug: string;
  episode: Episode | null;
  animeTitle: string;
  animeImage: string;
  servers: VideoServer[];
  isLoading: boolean;
  error?: AppError | null;
  isOffline?: boolean;
  onRetry?: () => void;
  onPlayServer: (server: VideoServer, episode: Episode) => void;
  onPlaySaved: (episode: Episode, entry: DownloadEntry) => void;
  onClose: () => void;
}

/**
 * Subscribes to the download entries itself: a segment tick repaints this sheet
 * and its rows, never the detail screen behind it.
 */
interface RowContext {
  slug: string;
  episode: Episode;
  animeTitle: string;
  animeImage: string;
  enqueue: (input: { slug: string; number: string; title: string; image: string; language: string | null }) => void;
  cancel: (key: string) => void;
  remove: (key: string) => Promise<void>;
  onPlayServer: (server: VideoServer, episode: Episode) => void;
  onPlaySaved: (episode: Episode, entry: DownloadEntry) => void;
  onClose: () => void;
}

function downloadInputFor(ctx: RowContext, language: string | null) {
  return {
    slug: ctx.slug,
    number: ctx.episode.number,
    title: ctx.animeTitle,
    image: ctx.animeImage,
    language,
  };
}

function entryToRow(entry: DownloadEntry, ctx: RowContext): EpisodeSheetRow | null {
  const { episode, slug } = ctx;
  const language = entry.language ?? 'Descargado';
  if (entry.status === 'done' && entry.playlistUri != null) {
    return {
      key: `saved-${language}`,
      language,
      hint: 'Descargado',
      icon: 'trash',
      onSelect: () => {
        ctx.onPlaySaved(episode, entry);
        ctx.onClose();
      },
      onAction: () =>
        Alert.alert(
          `Eliminar ${language}`,
          `Se borrará la descarga del episodio ${episode.number}.`,
          [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Eliminar',
              style: 'destructive',
              onPress: () => void ctx.remove(downloadKey(slug, episode.number, entry.language)),
            },
          ],
        ),
    };
  }
  if (entry.status === 'downloading' || entry.status === 'queued') {
    const percent =
      entry.segmentsTotal > 0
        ? `${Math.round((entry.segmentsDone / entry.segmentsTotal) * 100)}%`
        : '0%';
    return {
      key: `pending-${language}`,
      language,
      hint: entry.status === 'queued' ? 'En cola' : percent,
      icon: 'stop',
      onSelect: () => undefined,
      onAction: () => ctx.cancel(downloadKey(slug, episode.number, entry.language)),
    };
  }
  if (entry.status === 'error') {
    return {
      key: `error-${language}`,
      language,
      hint: 'Error',
      icon: 'download',
      onSelect: () => undefined,
      onAction: () => ctx.enqueue(downloadInputFor(ctx, entry.language)),
    };
  }
  return null;
}

function serverRows(
  servers: VideoServer[],
  preferredServer: string | null,
  claimed: Set<string>,
  ctx: RowContext,
): EpisodeSheetRow[] {
  // The sheet lists one server per language, in play order: the user's
  // preferred server first, site order after. A second server of the same
  // language would just duplicate the row.
  const out: EpisodeSheetRow[] = [];
  const listed = new Set<string>();
  for (const server of orderServers(servers, preferredServer)) {
    const language = server.language ?? 'Desconocido';
    if (claimed.has(language) || listed.has(language)) continue;
    listed.add(language);
    out.push({
      key: `server-${server.id}`,
      language,
      hint: 'Sin descargar',
      icon: 'download',
      onSelect: () => {
        ctx.onPlayServer(server, ctx.episode);
        ctx.onClose();
      },
      onAction: () => ctx.enqueue(downloadInputFor(ctx, server.language)),
    });
  }
  return out;
}

export const EpisodeSheetModal = ({
  slug, episode, animeTitle, animeImage, servers, isLoading, error, isOffline, onRetry, onPlayServer, onPlaySaved, onClose,
}: EpisodeSheetModalProps) => {
  const entries = useDownloadsStore((s) => s.entries);
  const enqueue = useDownloadsStore((s) => s.enqueue);
  const cancel = useDownloadsStore((s) => s.cancel);
  const remove = useDownloadsStore((s) => s.remove);
  const preferredServer = useSettingsStore((s) => s.preferredServer);

  // One row per language: saved copies, work in flight, then the network
  const rows = useMemo<EpisodeSheetRow[]>(() => {
    if (episode == null) return [];
    const ctx: RowContext = {
      slug,
      episode,
      animeTitle,
      animeImage,
      enqueue,
      cancel,
      remove,
      onPlayServer,
      onPlaySaved,
      onClose,
    };

    const claimed = new Set<string>();
    const out: EpisodeSheetRow[] = [];
    for (const entry of entriesForEpisode(entries, slug, episode.number)) {
      if (entry.language != null) claimed.add(entry.language);
      const row = entryToRow(entry, ctx);
      if (row != null) out.push(row);
    }
    out.push(...serverRows(servers, preferredServer, claimed, ctx));
    return out;
  }, [entries, servers, episode, preferredServer, slug, animeTitle, animeImage, onPlayServer, onPlaySaved, onClose, enqueue, cancel, remove]);

  return (
    <AnimeEpisodeModal
      visible={episode != null}
      onClose={onClose}
      title={`Episodio ${episode?.number ?? ''}`}
      rows={rows}
      showSkeletons={isLoading ? servers.length === 0 : false}
      error={error}
      isOffline={isOffline}
      onRetry={onRetry}
    />
  );
};

EpisodeSheetModal.displayName = 'EpisodeSheetModal';
