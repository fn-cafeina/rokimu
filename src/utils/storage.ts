import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from './logger';

/** An unreadable blob is parked here so the next write cannot erase it. */
const UNREADABLE_PREFIX = 'backup_unreadable_';

class Storage {
  async get<T>(key: string): Promise<T | null> {
    let data: string | null;
    try {
      data = await AsyncStorage.getItem(key);
    } catch (error) {
      logger.error('storage', `Failed to get key: ${key}`, error);
      return null;
    }
    if (data == null) return null;
    try {
      return JSON.parse(data) as T;
    } catch (error) {
      logger.error('storage', `Unreadable value for key: ${key}`, error);
      // Without the copy the caller would start empty and overwrite the only
      // remaining bytes of a library or a download index on its next save
      await this.park(key, data);
      return null;
    }
  }

  /** Several keys in one native call; unreadable values park like get() but read as missing. */
  async getMany(keys: readonly string[]): Promise<Record<string, unknown>> {
    let pairs: readonly (readonly [string, string | null])[];
    try {
      pairs = await AsyncStorage.multiGet(keys);
    } catch (error) {
      logger.error('storage', `Failed to get ${keys.length} keys`, error);
      return {};
    }
    const out: Record<string, unknown> = {};
    await Promise.all(
      pairs.map(async ([key, data]) => {
        if (data == null) return;
        try {
          out[key] = JSON.parse(data);
        } catch (error) {
          logger.error('storage', `Unreadable value for key: ${key}`, error);
          await this.park(key, data);
        }
      }),
    );
    return out;
  }

  private async park(key: string, raw: string): Promise<void> {
    try {
      await AsyncStorage.setItem(`${UNREADABLE_PREFIX}${key}`, raw);
    } catch (error) {
      logger.error('storage', `Failed to park unreadable key: ${key}`, error);
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      logger.error('storage', `Failed to set key: ${key}`, error);
      throw error;
    }
  }

  /** For callers that already hold the serialized form and must not pay it twice */
  async setRaw(key: string, raw: string): Promise<void> {
    try {
      await AsyncStorage.setItem(key, raw);
    } catch (error) {
      logger.error('storage', `Failed to set key: ${key}`, error);
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(key);
    } catch (error) {
      logger.error('storage', `Failed to remove key: ${key}`, error);
    }
  }

  async getAllKeys(): Promise<string[]> {
    try {
      return [...(await AsyncStorage.getAllKeys())];
    } catch (error) {
      logger.error('storage', 'Failed to get all keys', error);
      return [];
    }
  }

  /** Boot sweep: drops every key under `prefix` whose suffix `keep` rejects. */
  async prunePrefix(prefix: string, keep: (suffix: string) => boolean): Promise<void> {
    const stale = (await this.getAllKeys())
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
      .filter((suffix) => !keep(suffix));
    await Promise.all(stale.map((suffix) => this.remove(`${prefix}${suffix}`)));
  }
}

export const storage = new Storage();
