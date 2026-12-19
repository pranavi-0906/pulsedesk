import { cp, copyFile } from 'node:fs/promises';

// Swap the transport only in the Vercel build. Local Node keeps WebSockets.
await cp('public', 'dist', { recursive: true });
await copyFile('hosting/transport.js', 'dist/transport.js');
