import cors from 'cors';
import express, { type Express } from 'express';
import { serverConfig } from './config';
import { healthRouter } from './routes/health';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: [...serverConfig.corsOrigins],
      methods: ['GET', 'POST'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/health', healthRouter);
  app.use((_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });
  return app;
}
