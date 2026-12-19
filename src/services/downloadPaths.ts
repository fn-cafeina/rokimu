import { Directory, File, Paths } from 'expo-file-system';
import type { SkipInterval, SkipTimes } from '@/types';
import { logger } from '@/utils/logger';
import type { DownloadedFolder, FolderRecord } from '@/utils/downloadQueue';

export const DOWNLOADS_DIR = 'downloads';
export const PLAYLIST_FILE = 'index.m3u8';
// The folder's own record of what it holds: without it, a lost index entry left
// the bytes on disk with no way back into the app
export const META_FILE = 'meta.json';
// Marks a folder as written in the current format: segments stay encrypted and
// the local playlist carries their key. Older folders were decrypted in place.
export const FORMAT_MARKER = 'format';

/**
 * Every name that lands on disk goes through this: the slug and the number come
 * from the page, and a path separator in either one escapes the downloads folder.
 */
function safeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

/** One folder per language: an episode can keep Latino and Subtitulado at once. */
function languageDir(language: string | null): string {
  return safeName(language ?? '') || 'default';
}

function episodeDirectory(slug: string, number: string, language: string | null): Directory {
  const anime = safeName(slug) || 'anime';
  const episode = safeName(number) || 'unknown';
  return new Directory(Paths.document, DOWNLOADS_DIR, anime, `ep-${episode}-${languageDir(language)}`);
}

function episodePlaylist(slug: string, number: string, language: string | null): File {
  return new File(episodeDirectory(slug, number, language), PLAYLIST_FILE);
}

export function isEpisodeDownloaded(slug: string, number: string, language: string | null): boolean {
  return episodePlaylist(slug, number, language).exists;
}

export function deleteEpisodeDownload(slug: string, number: string, language: string | null): void {
  const dir = episodeDirectory(slug, number, language);
  if (dir.exists) dir.delete();
}

/** Deletes a folder the index never knew, addressed by the URI the scan returned. */
export function deleteDownloadFolder(dirUri: string): void {
  try {
    const dir = new Directory(dirUri);
    if (dir.exists) dir.delete();
  } catch (error) {
    logger.warn('download', `Failed to delete ${dirUri}`, error);
  }
}

function readRecord(dir: Directory): FolderRecord | null {
  const file = new File(dir, META_FILE);
  if (!file.exists) return null;
  try {
    const parsed = JSON.parse(file.textSync()) as Partial<FolderRecord>;
    if (typeof parsed.slug !== 'string' || typeof parsed.number !== 'string') return null;
    const record: FolderRecord = {
      slug: parsed.slug,
      number: parsed.number,
      title: typeof parsed.title === 'string' ? parsed.title : '',
      image: typeof parsed.image === 'string' ? parsed.image : '',
      language: typeof parsed.language === 'string' ? parsed.language : null,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0,
    };
    const skip = readSkipTimes(parsed.skip);
    if (skip != null) record.skip = skip;
    return record;
  } catch (error) {
    logger.warn('download', `Unreadable record in ${dir.uri}`, error);
    return null;
  }
}

/** A malformed skip field is dropped, never trusted by the player. */
function readSkipTimes(raw: unknown): SkipTimes | null {
  if (raw == null || typeof raw !== 'object') return null;
  const { op, ed } = raw as Record<string, unknown>;
  const interval = (value: unknown): SkipInterval | null =>
    typeof value === 'object' && value != null
      && typeof (value as SkipInterval).start === 'number'
      && typeof (value as SkipInterval).end === 'number'
      ? (value as SkipInterval)
      : null;
  const opInterval = interval(op);
  const edInterval = interval(ed);
  if (opInterval == null && edInterval == null) return null;
  return { op: opInterval, ed: edInterval };
}

/** Skip times of an episode already on disk, for the player's offline branch. */
export function readEpisodeRecord(slug: string, number: string, language: string | null): FolderRecord | null {
  return readRecord(episodeDirectory(slug, number, language));
}

export function episodeDir(slug: string, number: string, language: string | null): Directory {
  return episodeDirectory(slug, number, language);
}

/**
 * Every episode folder on disk, one level per anime. Boot uses it to reconcile
 * the index: a record and a playlist are all a folder needs to be adopted.
 */
export async function scanDownloadFolders(): Promise<DownloadedFolder[]> {
  const root = new Directory(Paths.document, DOWNLOADS_DIR);
  if (!root.exists) return [];
  const folders: DownloadedFolder[] = [];
  for (const animeEntry of root.list()) {
    if (!(animeEntry instanceof Directory)) continue;
    for (const episodeEntry of animeEntry.list()) {
      if (!(episodeEntry instanceof Directory)) continue;
      const playlist = new File(episodeEntry, PLAYLIST_FILE);
      folders.push({
        dirUri: episodeEntry.uri,
        playlistUri: playlist.exists ? playlist.uri : null,
        hasPlaylist: playlist.exists,
        record: readRecord(episodeEntry),
      });
    }
  }
  return folders;
}

export function extensionOf(uri: string, fallback: string): string {
  try {
    const name = new URL(uri).pathname.split('/').pop() ?? '';
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot) : fallback;
  } catch {
    return fallback;
  }
}

export function segmentFileName(index: number, uri: string): string {
  return `seg_${String(index).padStart(5, '0')}${extensionOf(uri, '.ts')}`;
}

export function rangeHeaders(range: { length: number; offset: number } | null): Record<string, string> {
  if (range == null) return {};
  return { Range: `bytes=${range.offset}-${range.offset + range.length - 1}` };
}
