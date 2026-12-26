import { serve } from './adapter.mjs';
import { screen } from './d2.mjs';
globalThis.fetch=()=>{throw Error('offline')};
await serve(screen);
