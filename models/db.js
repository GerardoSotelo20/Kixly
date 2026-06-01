const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

let _db;

function getDb() {
  if (!_db) {
    const dbPath = process.env.DB_PATH || './data/sneakervault.db';
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    _db = new sqlite3.Database(dbPath);
    _db.serialize(() => {
      _db.run('PRAGMA journal_mode = WAL');
      _db.run('PRAGMA foreign_keys = ON');
    });
  }
  return _db;
}

// Promisified helpers so routes can use async/await
function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    getDb().all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
}

module.exports = { getDb, run, get, all };
