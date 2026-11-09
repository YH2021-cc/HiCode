import type { MgApi } from '../../shared/types';

declare global {
  interface Window {
    mgcode: MgApi;
  }
}

export {};
