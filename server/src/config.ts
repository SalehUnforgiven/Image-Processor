import { API_HOST, API_PORT, WEB_HOST, WEB_PORT } from '../../shared/constants';

export const serverConfig: {
  host: string;
  port: number;
  corsOrigins: readonly string[];
} = {
  host: API_HOST,
  port: API_PORT,
  corsOrigins: [`http://${WEB_HOST}:${WEB_PORT}`, `http://localhost:${WEB_PORT}`],
};
