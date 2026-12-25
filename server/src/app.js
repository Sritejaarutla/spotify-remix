import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, HttpError } from './lib/http.js';
import { loadUser } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { playlistRoutes } from './routes/playlists.js';
import { trackRoutes } from './routes/tracks.js';

const client = fileURLToPath(new URL('../../client/dist', import.meta.url));
const audio = fileURLToPath(new URL('../media/audio', import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(
    helmet({
      strictTransportSecurity: config.cookieSecure,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", 'data:', 'https://i.scdn.co'], // Spotify covers
          frameSrc: ['https://open.spotify.com'], // Spotify's own player
          ...(config.cookieSecure ? {} : { upgradeInsecureRequests: null }),
        },
      },
    }),
  );
  // Answers Range requests, which is what makes seeking work.
  app.use('/media/audio', express.static(audio, { maxAge: '7d', fallthrough: false, index: false }));

  const api = express.Router();
  api.use(express.json({ limit: '50kb' }), loadUser);
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.get('/config', (_req, res) => res.json({ demo: config.demo, spotify: !!config.spotify }));
  api.use('/auth', authRoutes());
  api.use('/playlists', playlistRoutes());
  api.use(trackRoutes());
  api.use(() => {
    throw new HttpError(404, 'Not found');
  });
  app.use('/api', api);

  if (existsSync(client)) {
    app.use('/assets', express.static(`${client}/assets`, { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(client));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: client }));
  }
  app.use(errorHandler);
  return app;
}
