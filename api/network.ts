import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

export type NetworkStatus = {
  isOnline: boolean;
  isConnected: boolean | null;
  isInternetReachable: boolean | null;
  checkedAt: number;
};

const listeners = new Set<(status: NetworkStatus) => void>();
let currentStatus: NetworkStatus = {
  // Before the first NetInfo event, allow requests to try. A failed request
  // will still produce an actionable network error and update the banner.
  isOnline: true,
  isConnected: null,
  isInternetReachable: null,
  checkedAt: 0,
};

function toNetworkStatus(state: NetInfoState): NetworkStatus {
  const isOnline = state.isConnected !== false && state.isInternetReachable !== false;
  return {
    isOnline,
    isConnected: state.isConnected,
    isInternetReachable: state.isInternetReachable,
    checkedAt: Date.now(),
  };
}

function publish(state: NetInfoState): NetworkStatus {
  currentStatus = toNetworkStatus(state);
  listeners.forEach((listener) => listener(currentStatus));
  return currentStatus;
}

export function getNetworkStatus(): NetworkStatus {
  return currentStatus;
}

export function isKnownOffline(): boolean {
  return !currentStatus.isOnline && currentStatus.checkedAt > 0;
}

export function subscribeNetworkStatus(listener: (status: NetworkStatus) => void): () => void {
  listeners.add(listener);
  listener(currentStatus);
  const unsubscribeNetInfo = NetInfo.addEventListener(publish);
  return () => {
    listeners.delete(listener);
    unsubscribeNetInfo();
  };
}

export async function refreshNetworkStatus(): Promise<NetworkStatus> {
  return publish(await NetInfo.fetch());
}
