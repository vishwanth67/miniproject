// Applies schema.sql. The configured emp_test database is selected in SQL.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config();

async function applySchema() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true
  });

  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await connection.query(sql);
  await connection.end();
  console.log('Database and tables created successfully.');
}

applySchema().catch((error) => {
  console.error('Schema setup failed:', error.message);
  process.exit(1);
});
