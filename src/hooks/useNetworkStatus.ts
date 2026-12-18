import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { useSyncExternalStore } from "react";
import { logger } from "@/utils/logger";

interface NetworkStatus {
  /** null until the platform answers for the first time */
  isInternetReachable: boolean | null;
}

// One NetInfo listener for the whole app: screens subscribe to this module
// instead of each opening their own native subscription
let isInternetReachable: boolean | null = null;
let started = false;
const listeners = new Set<() => void>();

function notify(next: boolean): void {
  if (isInternetReachable === next) return;
  isInternetReachable = next;
  for (const listener of listeners) listener();
}

function applyNetworkState(state: NetInfoState): void {
  notify(state.isInternetReachable ?? false);
}

function ensureStarted(): void {
  if (started) return;
  started = true;
  NetInfo.addEventListener(applyNetworkState);
  NetInfo.fetch()
    .then(applyNetworkState)
    .catch((error) => {
      logger.error("network", "Failed to fetch network status", error);
      notify(false);
    });
}

function subscribe(listener: () => void): () => void {
  ensureStarted();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean | null {
  return isInternetReachable;
}

export function useNetworkStatus(): NetworkStatus {
  return { isInternetReachable: useSyncExternalStore(subscribe, getSnapshot, getSnapshot) };
}
