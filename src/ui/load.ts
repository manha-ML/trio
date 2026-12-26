// Loads the libraries under the screen, and must be imported before anything that uses them. Two of them read the environment
// only while they load: the colour library, which does not know NO_COLOR and has to use the same answer as trio, and React.
// Commands that need no screen, such as "trio version", never load this, so they start much faster.
import { DEPTH } from './depth.js';

const before = { FORCE_COLOR: process.env.FORCE_COLOR, NODE_ENV: process.env.NODE_ENV };
process.env.FORCE_COLOR = { 0: '0', 4: '1', 8: '2', 24: '3' }[DEPTH];
// React has a slow build for developers and a fast one, and also decides that while it loads. The slow one made typing lag.
process.env.NODE_ENV = 'production';
await import('react/jsx-runtime');
await import('ink');
// Put back what was there, so the programs trio starts see your own settings: with "production", npm would leave out tools your project needs.
for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
