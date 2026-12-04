// Implements registration, login, password reset and authenticated profiles.
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();
const roles = ['student', 'warden', 'admin'];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\d{10}$/;
const passwordIsValid = (password) => typeof password === 'string' && password.length >= 6;

const accountTables = {
  admin: { table: 'ADMIN', id: 'admin_id', identifier: 'email' },
  warden: { table: 'WARDEN', id: 'warden_id', identifier: 'email' },
  student: { table: 'STUDENT', id: 'student_id', identifier: 'register_number' }
};

function sendError(res, status, message) {
  return res.status(status).json({ error: message });
}

function validateAccount(role, identifier, phone, password) {
  if (!roles.includes(role)) return 'Choose a valid account role.';
  if (typeof identifier !== 'string' || !identifier.trim()) return 'Enter your login identifier.';
  if (role !== 'student' && !emailPattern.test(identifier.trim())) return 'Enter a valid email address.';
  if (phone !== undefined && !phonePattern.test(phone)) return 'Phone number must contain exactly 10 digits.';
  if (password !== undefined && !passwordIsValid(password)) return 'Password must be at least 6 characters.';
  return null;
}

router.post('/auth/register', async (req, res, next) => {
  const { role, password, confirmPassword } = req.body;

  if (role === 'admin') {
    return sendError(res, 403, 'Admin registration is not allowed.');
  }
  if (!['student', 'warden'].includes(role)) {
    return sendError(res, 400, 'Choose Student or Warden to register.');
  }
  if (!passwordIsValid(password)) {
    return sendError(res, 400, 'Password must be at least 6 characters.');
  }
  if (password !== confirmPassword) {
    return sendError(res, 400, 'Passwords do not match.');
  }
  const normalizedPhone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
  if (!phonePattern.test(normalizedPhone)) {
    return sendError(res, 400, 'Phone number must contain exactly 10 digits.');
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (role === 'student') {
      const {
        register_number: registerNumber,
        first_name: firstName,
        last_name: lastName,
        department,
        year_of_study: yearOfStudy,
        parent_contact: parentContact
      } = req.body;

      if (![registerNumber, firstName, lastName, department, parentContact].every(
        (value) => typeof value === 'string' && value.trim()
      )) {
        await connection.rollback();
        return sendError(res, 400, 'Complete all required student details.');
      }
      if (registerNumber.trim().length > 20) {
        await connection.rollback();
        return sendError(res, 400, 'Register number must be 20 characters or fewer.');
      }
      if (firstName.trim().length > 50 || lastName.trim().length > 50) {
        await connection.rollback();
        return sendError(res, 400, 'First and last names must be 50 characters or fewer.');
      }
      if (department.trim().length > 60) {
        await connection.rollback();
        return sendError(res, 400, 'Department must be 60 characters or fewer.');
      }
      if (!phonePattern.test(parentContact)) {
        await connection.rollback();
        return sendError(res, 400, 'Parent contact must contain exactly 10 digits.');
      }
      if (!/^[1-4]$/.test(String(yearOfStudy))) {
        await connection.rollback();
        return sendError(res, 400, 'Year of study must be from 1 to 4.');
      }

      const [students] = await connection.execute(
        `SELECT student_id FROM STUDENT
         WHERE register_number = ? AND phone = ? AND password_hash IS NULL
         FOR UPDATE`,
        [registerNumber.trim(), normalizedPhone]
      );
      if (students.length !== 1) {
        await connection.rollback();
        return sendError(res, 400, 'Your register number is not on the hostel list. Contact the admin.');
      }

      const hash = await bcrypt.hash(password, 12);
      await connection.execute(
        `UPDATE STUDENT
         SET first_name = ?, last_name = ?, department = ?, year_of_study = ?,
             parent_contact = ?, password_hash = ?
         WHERE student_id = ? AND password_hash IS NULL`,
        [
          firstName.trim(),
          lastName.trim(),
          department.trim(),
          Number(yearOfStudy),
          parentContact,
          hash,
          students[0].student_id
        ]
      );
    } else {
      const { name, email } = req.body;
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (typeof name !== 'string' || !name.trim()) {
        await connection.rollback();
        return sendError(res, 400, 'Enter your name.');
      }
      if (!emailPattern.test(normalizedEmail)) {
        await connection.rollback();
        return sendError(res, 400, 'Enter a valid email address.');
      }

      const [wardens] = await connection.execute(
        `SELECT warden_id FROM WARDEN
         WHERE LOWER(TRIM(email)) = ? AND TRIM(phone) = ? AND password_hash IS NULL
         FOR UPDATE`,
        [normalizedEmail, normalizedPhone]
      );
      if (wardens.length !== 1) {
        await connection.rollback();
        return sendError(res, 400, 'Your email is not on the warden list. Contact the admin.');
      }

      const hash = await bcrypt.hash(password, 12);
      const [result] = await connection.execute(
        `UPDATE WARDEN SET name = ?, password_hash = ?
         WHERE warden_id = ? AND password_hash IS NULL`,
        [name.trim(), hash, wardens[0].warden_id]
      );
      if (result.affectedRows !== 1) {
        await connection.rollback();
        return sendError(res, 409, 'This warden account has already been registered. Please log in.');
      }
    }

    await connection.commit();
    return res.status(201).json({ message: 'Registration successful. You can now log in.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      return sendError(res, 409, 'An account with those details already exists.');
    }
    return next(error);
  } finally {
    connection.release();
  }
});

router.post('/auth/login', async (req, res, next) => {
  const { role, identifier, password } = req.body;
  const validationError = validateAccount(role, identifier);
  if (validationError) return sendError(res, 400, validationError);
  if (typeof password !== 'string' || !password) return sendError(res, 400, 'Enter your password.');

  const account = accountTables[role];
  const normalizedIdentifier = role === 'student'
    ? identifier.trim()
    : identifier.trim().toLowerCase();

  try {
    const lookup = role === 'warden'
      ? 'LOWER(TRIM(email)) = ?'
      : `${account.identifier} = ?`;
    const [rows] = await pool.execute(
      `SELECT ${account.id} AS id, password_hash
       FROM ${account.table} WHERE ${lookup} LIMIT 1`,
      [normalizedIdentifier]
    );
    if (rows.length !== 1 || !rows[0].password_hash) {
      return sendError(res, 401, 'Invalid login details.');
    }

    const isMatch = await bcrypt.compare(password, rows[0].password_hash);
    if (!isMatch) return sendError(res, 401, 'Invalid login details.');

    const token = jwt.sign(
      { id: rows[0].id, role },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '2h' }
    );
    return res.json({ token, role });
  } catch (error) {
    return next(error);
  }
});

router.post('/auth/forgot', async (req, res, next) => {
  const { role, identifier, phone, newPassword } = req.body;
  const validationError = validateAccount(role, identifier, phone, newPassword);
  if (validationError) return sendError(res, 400, validationError);

  const account = accountTables[role];
  const normalizedIdentifier = role === 'student'
    ? identifier.trim()
    : identifier.trim().toLowerCase();

  try {
    const hash = await bcrypt.hash(newPassword, 12);
    const [result] = await pool.execute(
      `UPDATE ${account.table} SET password_hash = ?
       WHERE ${account.identifier} = ? AND phone = ?`,
      [hash, normalizedIdentifier, phone]
    );
    if (result.affectedRows !== 1) {
      return sendError(res, 400, 'The account identifier and phone number do not match.');
    }
    return res.json({ message: 'Password reset successful. You can now log in.' });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', verifyToken, async (req, res, next) => {
  const account = accountTables[req.user.role];
  if (!account) return sendError(res, 401, 'Invalid account role.');

  try {
    const query = req.user.role === 'student'
      ? `SELECT s.*, r.room_number, r.block
         FROM STUDENT s LEFT JOIN ROOM r ON r.room_id = s.room_id
         WHERE s.student_id = ? LIMIT 1`
      : `SELECT * FROM ${account.table} WHERE ${account.id} = ? LIMIT 1`;
    const [rows] = await pool.execute(
      query,
      [req.user.id]
    );
    if (rows.length !== 1) return sendError(res, 404, 'Account not found.');

    const profile = { ...rows[0] };
    delete profile.password_hash;
    return res.json({ profile, role: req.user.role });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
