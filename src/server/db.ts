// The single Prisma client. Server code only — pages and components never import this (they call services).
//   Deployed on Amplify (AMPLIFY_DATABASE_HOST set): short-lived signed credentials + TLS via @aws-amplifygen3/db-js;
//     the connector supplies a fresh password for every NEW connection, so token expiry needs no extra handling.
//   Local / tests: DATABASE_URL from .env (private PostgreSQL 18, scripts/db-local.mjs).
import 'server-only';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';

const POOL_MAX = 3; // Amplify Basic caps the database at 150 connections; keep each server instance small

async function createClient(): Promise<PrismaClient> {
  if (process.env.AMPLIFY_DATABASE_HOST) {
    const { createDatabaseConnector } = await import('@aws-amplifygen3/db-js');
    const config = await createDatabaseConnector().pgConfig();
    return new PrismaClient({ adapter: new PrismaPg({ ...config, max: POOL_MAX }) });
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (see .env.example)');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: POOL_MAX }) });
}

// Reuse one client per server process (and across dev hot reloads).
const g = globalThis as unknown as { __yaanaDb?: Promise<PrismaClient> };

export function getDb(): Promise<PrismaClient> {
  g.__yaanaDb ??= createClient().catch((e) => { g.__yaanaDb = undefined; throw e; });
  return g.__yaanaDb;
}

export type Db = PrismaClient;
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
