import { createApp } from './app';
import { serverConfig } from './config';

const token = process.env.IMAGE_PROCESSOR_TOKEN ?? '';
if (token.length === 0) {
  console.error('[image-processor] IMAGE_PROCESSOR_TOKEN is missing. Folder scans are disabled.');
}

const app = createApp({ token });

const server = app.listen(serverConfig.port, serverConfig.host, () => {
  console.log(`[image-processor] API ready at http://${serverConfig.host}:${serverConfig.port}`);
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `[image-processor] Port ${serverConfig.port} is already in use on ${serverConfig.host}.`,
    );
  } else {
    console.error('[image-processor] API failed to start.');
    console.error(error);
  }
  process.exit(1);
});

function shutdown(): void {
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
