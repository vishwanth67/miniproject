// Starts the Express server and exposes its first health endpoint.
const path = require('path');
const express = require('express');
const cors = require('cors');
require('dotenv').config();
const pool = require('./config/db');

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/jsqr', express.static(path.join(__dirname, 'node_modules', 'jsqr', 'dist')));

app.use('/api', require('./routes/auth.routes'));
app.use('/api/student', require('./routes/student.routes'));
app.use('/api/warden', require('./routes/warden.routes'));
app.use('/api/admin', require('./routes/admin.routes'));
app.use('/api/alerts', require('./routes/alerts.routes'));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', stage: 6, database: process.env.DB_NAME || 'emp_test' });
  } catch (error) {
    res.status(503).json({
      error: 'Database unavailable',
      stage: 6,
      database: process.env.DB_NAME || 'emp_test'
    });
  }
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

app.use((error, req, res, next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  console.error('Request failed:', error.message);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

app.listen(port, () => {
  console.log(`Smart Hostel server listening on http://localhost:${port}`);
});
