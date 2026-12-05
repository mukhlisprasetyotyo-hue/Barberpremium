import type { BaseRole } from '@barbersuite/shared';
import { SignJWT, jwtVerify } from 'jose';
import { getEnv } from '../env.js';

export interface AccessTokenPayload {
  tokenType: 'access';
  sub: string; // userId
  tenantId: string;
  baseRole: BaseRole;
  isImpersonating?: boolean;
  impersonatedByAdminId?: string;
}

export interface SuperAdminTokenPayload {
  tokenType: 'superadmin';
  sub: string; // adminId
  email: string;
}

const ACCESS_TOKEN_TTL = '15m';
const SUPERADMIN_TOKEN_TTL = '8h';

function getSecretBytes(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  payload: Omit<AccessTokenPayload, 'tokenType'>,
): Promise<string> {
  const env = getEnv();
  return new SignJWT({ ...payload, tokenType: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_TTL)
    .sign(getSecretBytes(env.JWT_SECRET));
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const env = getEnv();
  const { payload } = await jwtVerify(token, getSecretBytes(env.JWT_SECRET));

  if (
    payload.tokenType !== 'access' ||
    typeof payload.sub !== 'string' ||
    typeof payload.tenantId !== 'string' ||
    typeof payload.baseRole !== 'string'
  ) {
    throw new Error('Invalid access token claims');
  }

  return {
    tokenType: 'access',
    sub: payload.sub,
    tenantId: payload.tenantId,
    baseRole: payload.baseRole as BaseRole,
    isImpersonating: Boolean(payload.isImpersonating),
    impersonatedByAdminId:
      typeof payload.impersonatedByAdminId === 'string'
        ? payload.impersonatedByAdminId
        : undefined,
  };
}

export async function signSuperAdminToken(
  payload: Omit<SuperAdminTokenPayload, 'tokenType'>,
): Promise<string> {
  const env = getEnv();
  return new SignJWT({ ...payload, tokenType: 'superadmin' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(SUPERADMIN_TOKEN_TTL)
    .sign(getSecretBytes(env.JWT_SECRET));
}

export async function verifySuperAdminToken(token: string): Promise<SuperAdminTokenPayload> {
  const env = getEnv();
  const { payload } = await jwtVerify(token, getSecretBytes(env.JWT_SECRET));

  if (
    payload.tokenType !== 'superadmin' ||
    typeof payload.sub !== 'string' ||
    typeof payload.email !== 'string'
  ) {
    throw new Error('Invalid superadmin token claims');
  }

  return {
    tokenType: 'superadmin',
    sub: payload.sub,
    email: payload.email,
  };
}
