/** Setup: vidi `web-storage-guard.ts` (Node 25+ ugradeni Web Storage zasjenjuje happy-dom). */
import { ensureUsableWebStorage } from './web-storage-guard';

ensureUsableWebStorage(globalThis);
