import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function bearerToken(header: string | undefined): string | null {
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function tokensMatch(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

export function requireToken(token: string) {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (token.length === 0) {
      response.status(503).json({ error: 'The API token is not configured.' });
      return;
    }
    const provided = bearerToken(request.get('authorization'));
    if (!provided || !tokensMatch(provided, token)) {
      response.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    next();
  };
}
