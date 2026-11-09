import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
/** SQL and migration ownership stays here; services do not depend on SQLite row IDs or JSON SQL. */
export class Database {
  private db: DatabaseSync
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    if (path !== ':memory:') chmodSync(path, 0o600)
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;')
    this.db.exec('CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    if (!this.get('SELECT version FROM migrations WHERE version=1')) this.transaction(() => {
      this.db.exec(SCHEMA)
      this.run('INSERT INTO migrations VALUES (?, ?)', 1, new Date().toISOString())
    })
    if (!this.get('SELECT version FROM migrations WHERE version=2')) this.transaction(() => {
      this.db.exec("ALTER TABLE uploads ADD COLUMN session_key TEXT NOT NULL DEFAULT ''; UPDATE uploads SET session_key=external_id; CREATE INDEX uploads_session ON uploads(user_id, device_id, kind, session_key);")
      this.run('INSERT INTO migrations VALUES (?, ?)', 2, new Date().toISOString())
    })
    if (!this.get('SELECT version FROM migrations WHERE version=3')) this.transaction(() => {
      // Rename in place to preserve user IDs, credentials, sessions and all foreign keys.
      this.db.exec('ALTER TABLE users RENAME COLUMN email TO username')
      const users = this.all<{ id: string; username: string }>('SELECT id, username FROM users ORDER BY created_at, id')
      const used = new Set<string>()
      const names = users.map(user => {
        const local = user.username.split('@')[0]!.toLowerCase().replace(/[^a-z0-9._-]/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 32)
        const base = local.length >= 3 ? local : 'user'
        let username = base, suffix = 1
        while (used.has(username)) { const tail = '-' + ++suffix; username = base.slice(0, 32 - tail.length) + tail }
        used.add(username); return { id: user.id, username }
      })
      // Temporary values prevent collisions with an existing email's local part.
      for (const user of users) this.run('UPDATE users SET username=? WHERE id=?', '~migration-' + user.id, user.id)
      for (const user of names) this.run('UPDATE users SET username=? WHERE id=?', user.username, user.id)
      this.run('INSERT INTO migrations VALUES (?, ?)', 3, new Date().toISOString())
    })
  }
  all<T = Record<string, unknown>>(sql: string, ...args: SQLInputValue[]): T[] { return this.db.prepare(sql).all(...args) as T[] }
  get<T = Record<string, unknown>>(sql: string, ...args: SQLInputValue[]): T | undefined { return this.db.prepare(sql).get(...args) as T | undefined }
  run(sql: string, ...args: SQLInputValue[]) { return this.db.prepare(sql).run(...args) }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try { const result = fn(); this.db.exec('COMMIT'); return result }
    catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  backup(path: string) { this.db.prepare('VACUUM INTO ?').run(path); chmodSync(path, 0o600) }
  close() { this.db.close() }
}
const SCHEMA = String.raw`
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE users (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL,
 active INTEGER NOT NULL, password_hash TEXT NOT NULL, must_change_password INTEGER NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL);
CREATE TABLE memberships (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE, PRIMARY KEY(user_id, group_id)
);
CREATE TABLE sessions (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 csrf TEXT NOT NULL, kind TEXT NOT NULL, device TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE resources (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, enabled INTEGER NOT NULL,
 version INTEGER NOT NULL, config TEXT NOT NULL, grants TEXT NOT NULL, secret TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE artifacts (
 resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
 sha256 TEXT NOT NULL, bytes BLOB NOT NULL
);
CREATE TABLE policy_overrides (
 subject_type TEXT NOT NULL, subject_id TEXT NOT NULL, value TEXT NOT NULL,
 PRIMARY KEY(subject_type, subject_id)
);
CREATE TABLE audits (
 id TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, at TEXT NOT NULL, actor_id TEXT, actor_name TEXT NOT NULL,
 action TEXT NOT NULL, target TEXT NOT NULL, outcome TEXT NOT NULL, ip TEXT NOT NULL,
 detail TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE INDEX audits_at ON audits(at);
CREATE TABLE uploads (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), device_id TEXT NOT NULL,
 kind TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, payload TEXT NOT NULL,
 digest TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at TEXT NOT NULL,
 UNIQUE(user_id, device_id, kind, external_id)
);
CREATE INDEX uploads_expiry ON uploads(expires_at);
CREATE TABLE login_attempts (
 key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, reset_at INTEGER NOT NULL
);
CREATE TABLE mcp_sessions (
 id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
 resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE, upstream_id TEXT NOT NULL,
 expires_at TEXT NOT NULL
);
`
