import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const Database = require('../backend/node_modules/better-sqlite3');

const DB_PATH = path.resolve('database/nexsys.db');
const MIGRATIONS_DIR = path.resolve('database/migrations');

test('Phase 1 Verification: Database Initializer and Migrations', (t) => {
  assert.ok(fs.existsSync(MIGRATIONS_DIR), 'Migrations directory must exist');
  const migrationFiles = fs.readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql'));
  assert.ok(migrationFiles.length >= 1, 'At least 001_initial_schema.sql must exist');

  // Verify that database file exists or can be queried
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');

  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  
  const expectedTables = [
    'workloads',
    'execution_runs',
    'processes',
    'threads',
    'scheduling_results',
    'sync_events',
    'file_operations',
    'execution_logs',
    'system_metrics',
    'schema_migrations'
  ];

  for (const expected of expectedTables) {
    assert.ok(tables.includes(expected), `Table ${expected} must exist in SQLite database`);
  }

  db.close();
});

test('Phase 1 Verification: C++ Protocol Header & nlohmann JSON', (t) => {
  const protocolHeader = path.resolve('execution-engine/include/engine_protocol.hpp');
  const jsonHeader = path.resolve('execution-engine/include/json.hpp');
  const cmakeFile = path.resolve('execution-engine/CMakeLists.txt');
  const mainCpp = path.resolve('execution-engine/src/main.cpp');

  assert.ok(fs.existsSync(protocolHeader), 'engine_protocol.hpp must exist');
  assert.ok(fs.existsSync(jsonHeader), 'nlohmann/json.hpp must exist');
  assert.ok(fs.existsSync(cmakeFile), 'CMakeLists.txt must exist');
  assert.ok(fs.existsSync(mainCpp), 'main.cpp must exist');

  const content = fs.readFileSync(protocolHeader, 'utf8');
  assert.ok(content.includes('EngineMessage'), 'EngineMessage struct must be defined');
  assert.ok(content.includes('emit_event'), 'emit_event must be defined');
  assert.ok(content.includes('emit_response'), 'emit_response must be defined');
});

test('Phase 1 Verification: Monorepo Core Directories', (t) => {
  const requiredDirs = [
    'frontend',
    'backend',
    'execution-engine',
    'database',
    'scripts',
    'tests',
    'docs',
    'sandbox'
  ];

  for (const dir of requiredDirs) {
    assert.ok(fs.existsSync(dir), `Directory ${dir} must exist`);
  }
});
