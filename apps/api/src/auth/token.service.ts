import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto';

/**
 * Minimal HS256 JWT implementation on node:crypto (design §3: short-lived
 * access token + refresh token in an httpOnly cookie). Refresh tokens are
 * opaque random strings; only their SHA-256 hash is stored in the database
 * (see refresh_tokens), so a database leak does not leak usable tokens.
 */
export interface AccessTokenPayload {
  sub: string; // user id
  username: string;
  type: 'access';
  iat: number;
  exp: number;
}

function parseDurationSeconds(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const match = /^(\d+)([smhd])?$/.exec(value.trim());
  if (!match) return fallback;
  const amount = Number(match[1]);
  const unit = match[2] ?? 's';
  const factor = { s: 1, m: 60, h: 3600, d: 86400 }[unit] ?? 1;
  return amount * factor;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

@Injectable()
export class TokenService {
  private readonly secret: string;
  readonly accessTtlSeconds: number;
  readonly refreshTtlSeconds: number;

  constructor() {
    this.secret = process.env.JWT_ACCESS_SECRET ?? '';
    if (!this.secret) {
      throw new Error('JWT_ACCESS_SECRET is not set');
    }
    this.accessTtlSeconds = parseDurationSeconds(process.env.JWT_ACCESS_TTL, 15 * 60);
    this.refreshTtlSeconds = parseDurationSeconds(process.env.JWT_REFRESH_TTL, 7 * 24 * 3600);
  }

  signAccessToken(user: { id: string; username: string }): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: AccessTokenPayload = {
      sub: user.id,
      username: user.username,
      type: 'access',
      iat: now,
      exp: now + this.accessTtlSeconds,
    };
    const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = base64url(JSON.stringify(payload));
    const signature = this.sign(`${header}.${body}`);
    return `${header}.${body}.${signature}`;
  }

  verifyAccessToken(token: string): AccessTokenPayload {
    const parts = token.split('.');
    if (parts.length !== 3) throw new UnauthorizedException('invalid token');
    const [header, body, signature] = parts as [string, string, string];
    const expected = this.sign(`${header}.${body}`);
    const givenBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expected);
    if (givenBuf.length !== expectedBuf.length || !timingSafeEqual(givenBuf, expectedBuf)) {
      throw new UnauthorizedException('invalid token signature');
    }
    let payload: AccessTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AccessTokenPayload;
    } catch {
      throw new UnauthorizedException('invalid token payload');
    }
    if (payload.type !== 'access') throw new UnauthorizedException('wrong token type');
    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('token expired');
    }
    return payload;
  }

  /** Opaque refresh token; returns the plaintext (for the cookie) and its hash (for the DB). */
  createRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('hex');
    return { token, hash: this.hashToken(token) };
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private sign(data: string): string {
    return createHmac('sha256', this.secret).update(data).digest('base64url');
  }
}
