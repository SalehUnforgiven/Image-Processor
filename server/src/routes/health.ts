import { Router } from 'express';
import { APP_NAME, APP_VERSION } from '../../../shared/constants';
import type { HealthResponse } from '../../../shared/types';

export const healthRouter = Router();

healthRouter.get('/', (_request, response) => {
  const body: HealthResponse = {
    ok: true,
    service: APP_NAME,
    version: APP_VERSION,
  };
  response.json(body);
});
