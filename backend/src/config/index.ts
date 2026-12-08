import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolves reliably from both backend/src/config and backend/dist/config to monorepo root
export const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

export const CONFIG = {
  PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 5000,
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  DB_PATH: process.env.DB_PATH || path.resolve(PROJECT_ROOT, 'database', 'nexsys.db'),
  MIGRATIONS_DIR: process.env.MIGRATIONS_DIR || path.resolve(PROJECT_ROOT, 'database', 'migrations'),
  SANDBOX_DIR: process.env.SANDBOX_DIR || path.resolve(PROJECT_ROOT, 'sandbox'),
  ENGINE_PATH: process.env.ENGINE_PATH || path.resolve(PROJECT_ROOT, 'execution-engine', 'bin', 'nexsys_engine'),
  EXECUTION_TIMEOUT_MS: 30000, // 30 seconds default ceiling
};
