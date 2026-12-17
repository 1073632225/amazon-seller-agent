CREATE TABLE IF NOT EXISTS licenses (
 id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT NOT NULL,key_hash TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','revoked')),
 max_devices INTEGER NOT NULL DEFAULT 2 CHECK(max_devices BETWEEN 1 AND 20),
 note TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS license_devices (
 id INTEGER PRIMARY KEY AUTOINCREMENT,license_id INTEGER NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
 device_id TEXT NOT NULL,device_name TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL,UNIQUE(license_id,device_id)
);
CREATE INDEX IF NOT EXISTS license_devices_active_idx ON license_devices(license_id,active);
CREATE TABLE IF NOT EXISTS license_email_codes (
 email TEXT NOT NULL,key_hash TEXT NOT NULL,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,PRIMARY KEY(email,key_hash)
);
CREATE TABLE IF NOT EXISTS api_rate_limits(rate_key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,hit_count INTEGER NOT NULL);
