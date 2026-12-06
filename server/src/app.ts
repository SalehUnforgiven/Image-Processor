import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { serverConfig } from './config';
import { createFolderRouter } from './routes/folders';
import { createJobRouter } from './routes/jobs';
import { healthRouter } from './routes/health';
import { createPreviewRouter } from './routes/preview';
import { createScanRouter } from './routes/scans';
import { ActivityLock } from './activity-lock';
import { JobRegistry } from './services/job-registry';
import { ScanRegistry } from './services/scan-registry';

export function createApp(options: { token: string }): Express {
  const app = express();
  const activity = new ActivityLock();
  const registry = new ScanRegistry(activity);
  const jobs = new JobRegistry(activity);
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: [...serverConfig.corsOrigins],
      methods: ['GET', 'POST'],
      allowedHeaders: ['Authorization', 'Content-Type'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/health', healthRouter);
  app.use('/api/folders', createFolderRouter(options.token));
  app.use('/api/scans', createScanRouter(options.token, registry));
  app.use('/api/jobs', createJobRouter(options.token, jobs));
  app.use('/api/previews', createPreviewRouter(options.token));
  app.use((_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });
  app.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    if (error instanceof SyntaxError) {
      response.status(400).json({ error: 'The request body is not valid JSON.' });
      return;
    }
    next(error);
  });
  return app;
}
