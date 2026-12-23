# ADR-002: SQLite WAL Mode Control Plane

## Context
Concurrent processes across Node.js and Python require shared transactional access to state tables without requiring a server daemon.

## Decision
Use SQLite in Write-Ahead Logging (WAL) mode (`PRAGMA journal_mode = WAL`) with per-connection pragmas (`synchronous = NORMAL`, `busy_timeout = 5000`, `foreign_keys = ON`). Enforce `BEGIN IMMEDIATE` transactions for all state mutations.
