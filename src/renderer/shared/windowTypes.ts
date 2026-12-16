import type { GenieIPCBridge } from '@shared/types';

declare global {
  interface Window {
    genieAPI: GenieIPCBridge;
  }
}

export {};
