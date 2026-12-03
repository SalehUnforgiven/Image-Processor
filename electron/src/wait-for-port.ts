import net from 'node:net';

export function waitForPort(host: string, port: number, timeoutMs: number): Promise<void> {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    let settled = false;

    const attempt = (): void => {
      if (settled) return;

      const socket = new net.Socket();
      let handled = false;

      const fail = (): void => {
        if (handled || settled) return;
        handled = true;
        socket.destroy();
        if (Date.now() - startedAt >= timeoutMs) {
          settled = true;
          reject(new Error(`Timed out waiting for ${host}:${port}`));
          return;
        }
        setTimeout(attempt, 250);
      };

      socket.setTimeout(2000);
      socket.once('connect', () => {
        if (settled) return;
        handled = true;
        settled = true;
        socket.destroy();
        resolve();
      });
      socket.once('timeout', fail);
      socket.once('error', fail);
      socket.connect(port, host);
    };

    attempt();
  });
}
