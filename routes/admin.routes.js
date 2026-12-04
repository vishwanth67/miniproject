// Implements administrator management and monitoring endpoints.
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const pool = require('../config/db');
const { verifyToken, requireRole } = require('../middleware/auth');

const router = express.Router();
const requireAdmin = [verifyToken, requireRole('admin')];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\d{10}$/;
const complaintCategories = new Set(['Room', 'Water', 'Electricity', 'Cleanliness', 'Food', 'Other']);
const complaintStatuses = new Set(['Pending', 'In Progress', 'Resolved']);
const leaveStatuses = new Set(['Pending', 'Approved', 'Rejected']);
const mealTypes = new Set(['Breakfast', 'Lunch', 'Dinner']);
const uploadDirectory = path.join(__dirname, '..', 'uploads');

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}

function parseId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addFilter(filters, values, column, value, allowedValues) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !allowedValues.has(value)) return `${column} filter is invalid.`;
  filters.push(`${column} = ?`);
  values.push(value);
  return null;
}

async function updateRoomOccupancy(connection, roomId) {
  const [[room]] = await connection.execute(
    `SELECT room_id, capacity, status FROM ROOM WHERE room_id = ? FOR UPDATE`,
    [roomId]
  );
  if (!room) return { error: 'The selected room was not found.', status: 404 };
  if (room.status === 'Maintenance') return { error: 'A student cannot be assigned to a room in Maintenance.', status: 409 };

  const [[count]] = await connection.execute(
    `SELECT COUNT(*) AS occupancy FROM STUDENT WHERE room_id = ?`,
    [roomId]
  );
  const occupancy = Number(count.occupancy);
  if (occupancy >= Number(room.capacity)) return { error: 'The selected room has no available capacity.', status: 409 };
  return { occupancy, capacity: Number(room.capacity) };
}

async function setOccupancy(connection, roomId, occupancy, capacity) {
  await connection.execute(
    `UPDATE ROOM SET current_occupancy = ?, status = CASE
       WHEN status = 'Maintenance' THEN 'Maintenance'
       WHEN ? >= ? THEN 'Full' ELSE 'Available' END
     WHERE room_id = ?`,
    [occupancy, occupancy, capacity, roomId]
  );
}

router.get('/wardens', requireAdmin, async (req, res, next) => {
  try {
    const [wardens] = await pool.execute(
      `SELECT warden_id, name, email, phone,
              (password_hash IS NOT NULL) AS registered
       FROM WARDEN ORDER BY warden_id`
    );
    return res.json({ wardens });
  } catch (error) {
    return next(error);
  }
});

router.post('/wardens', requireAdmin, async (req, res, next) => {
  const { name, email, phone } = req.body;
  if (!validText(name, 100)) return fail(res, 400, 'Name must be 1 to 100 characters.');
  if (typeof email !== 'string' || !emailPattern.test(email.trim()) || email.trim().length > 120) {
    return fail(res, 400, 'Enter a valid email address (maximum 120 characters).');
  }
  if (!phonePattern.test(phone || '')) return fail(res, 400, 'Phone number must contain exactly 10 digits.');

  try {
    const [result] = await pool.execute(
      `INSERT INTO WARDEN (name, email, phone, password_hash) VALUES (?, ?, ?, NULL)`,
      [name.trim(), email.trim().toLowerCase(), phone]
    );
    return res.status(201).json({ message: 'Warden added; they can now register.', warden_id: result.insertId });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'A warden with that email already exists.');
    return next(error);
  }
});

router.put('/wardens/:id', requireAdmin, async (req, res, next) => {
  const wardenId = parseId(req.params.id);
  const { name, email, phone } = req.body;
  if (!wardenId) return fail(res, 400, 'Invalid warden ID.');
  if (!validText(name, 100)) return fail(res, 400, 'Name must be 1 to 100 characters.');
  if (typeof email !== 'string' || !emailPattern.test(email.trim()) || email.trim().length > 120) {
    return fail(res, 400, 'Enter a valid email address (maximum 120 characters).');
  }
  if (!phonePattern.test(phone || '')) return fail(res, 400, 'Phone number must contain exactly 10 digits.');

  try {
    const [result] = await pool.execute(
      `UPDATE WARDEN SET name = ?, email = ?, phone = ? WHERE warden_id = ?`,
      [name.trim(), email.trim().toLowerCase(), phone, wardenId]
    );
    if (!result.affectedRows) {
      const [[exists]] = await pool.execute(`SELECT warden_id FROM WARDEN WHERE warden_id = ?`, [wardenId]);
      if (!exists) return fail(res, 404, 'Warden not found.');
    }
    return res.json({ message: 'Warden details updated. Existing password status was unchanged.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'A warden with that email already exists.');
    return next(error);
  }
});

router.delete('/wardens/:id', requireAdmin, async (req, res, next) => {
  const wardenId = parseId(req.params.id);
  if (!wardenId) return fail(res, 400, 'Invalid warden ID.');

  try {
    const [rows] = await pool.execute(
      `SELECT
         (SELECT COUNT(*) FROM ROOM WHERE warden_id = ?) AS rooms,
         (SELECT COUNT(*) FROM ATTENDANCE WHERE warden_id = ?) AS attendance,
         (SELECT COUNT(*) FROM COMPLAINT WHERE warden_id = ?) AS complaints,
         (SELECT COUNT(*) FROM FOOD_REVIEW WHERE warden_id = ?) AS reviews,
         (SELECT COUNT(*) FROM LEAVE_REQUEST WHERE warden_id = ?) AS leaves,
         (SELECT COUNT(*) FROM WARDEN WHERE warden_id = ?) AS wardens`,
      [wardenId, wardenId, wardenId, wardenId, wardenId, wardenId]
    );
    if (!Number(rows[0].wardens)) return fail(res, 404, 'Warden not found.');
    const references = ['rooms', 'attendance', 'complaints', 'reviews', 'leaves']
      .filter((name) => Number(rows[0][name]) > 0);
    if (references.length) {
      return fail(res, 409, `Cannot delete this warden while they are assigned to or have verified ${references.join(', ')}.`);
    }
    await pool.execute(`DELETE FROM WARDEN WHERE warden_id = ?`, [wardenId]);
    return res.json({ message: 'Warden deleted.' });
  } catch (error) {
    return next(error);
  }
});

router.get('/students', requireAdmin, async (req, res, next) => {
  try {
    const [students] = await pool.execute(
      `SELECT s.student_id, s.register_number, s.first_name, s.last_name,
              s.department, s.year_of_study, s.phone, s.parent_contact,
              s.room_id, r.room_number, r.block,
              (s.password_hash IS NOT NULL) AS registered
       FROM STUDENT s JOIN ROOM r ON r.room_id = s.room_id
       ORDER BY s.register_number`
    );
    return res.json({ students });
  } catch (error) {
    return next(error);
  }
});

router.post('/students', requireAdmin, async (req, res, next) => {
  const {
    register_number: registerNumber,
    first_name: firstName,
    last_name: lastName,
    department,
    year_of_study: yearOfStudy,
    phone,
    parent_contact: parentContact,
    room_id: roomIdValue
  } = req.body;
  const roomId = parseId(roomIdValue);
  const year = Number(yearOfStudy);

  if (!validText(registerNumber, 20)) return fail(res, 400, 'Register number must be 1 to 20 characters.');
  if (!validText(firstName, 50) || !validText(lastName, 50)) return fail(res, 400, 'First and last names must be 1 to 50 characters.');
  if (!validText(department, 60)) return fail(res, 400, 'Department must be 1 to 60 characters.');
  if (!Number.isInteger(year) || year < 1 || year > 4) return fail(res, 400, 'Year of study must be from 1 to 4.');
  if (!/^\d{10}$/.test(phone || '') || !/^\d{10}$/.test(parentContact || '')) {
    return fail(res, 400, 'Phone and parent contact must each contain exactly 10 digits.');
  }
  if (!roomId) return fail(res, 400, 'Choose a valid room.');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const room = await updateRoomOccupancy(connection, roomId);
    if (room.error) {
      await connection.rollback();
      return fail(res, room.status, room.error);
    }
    const [result] = await connection.execute(
      `INSERT INTO STUDENT
       (register_number, first_name, last_name, department, year_of_study,
        phone, parent_contact, password_hash, room_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        registerNumber.trim(), firstName.trim(), lastName.trim(), department.trim(),
        year, phone, parentContact, roomId
      ]
    );
    await setOccupancy(connection, roomId, room.occupancy + 1, room.capacity);
    await connection.commit();
    return res.status(201).json({ message: 'Student added to the hostel list.', student_id: result.insertId });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'That register number already exists.');
    return next(error);
  } finally {
    connection.release();
  }
});

router.put('/students/:id', requireAdmin, async (req, res, next) => {
  const studentId = parseId(req.params.id);
  if (!studentId) return fail(res, 400, 'Invalid student ID.');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT register_number, first_name, last_name, department, year_of_study,
              phone, parent_contact, room_id
       FROM STUDENT WHERE student_id = ? FOR UPDATE`,
      [studentId]
    );
    if (!rows.length) {
      await connection.rollback();
      return fail(res, 404, 'Student not found.');
    }
    const student = rows[0];
    const registerNumber = req.body.register_number === undefined ? student.register_number : req.body.register_number;
    const firstName = req.body.first_name === undefined ? student.first_name : req.body.first_name;
    const lastName = req.body.last_name === undefined ? student.last_name : req.body.last_name;
    const department = req.body.department === undefined ? student.department : req.body.department;
    const year = req.body.year_of_study === undefined ? Number(student.year_of_study) : Number(req.body.year_of_study);
    const phone = req.body.phone === undefined ? student.phone : req.body.phone;
    const parentContact = req.body.parent_contact === undefined ? student.parent_contact : req.body.parent_contact;
    const roomId = req.body.room_id === undefined ? Number(student.room_id) : parseId(req.body.room_id);

    if (!validText(registerNumber, 20)) {
      await connection.rollback();
      return fail(res, 400, 'Register number must be 1 to 20 characters.');
    }
    if (!validText(firstName, 50) || !validText(lastName, 50)) {
      await connection.rollback();
      return fail(res, 400, 'First and last names must be 1 to 50 characters.');
    }
    if (!validText(department, 60)) {
      await connection.rollback();
      return fail(res, 400, 'Department must be 1 to 60 characters.');
    }
    if (!Number.isInteger(year) || year < 1 || year > 4) {
      await connection.rollback();
      return fail(res, 400, 'Year of study must be from 1 to 4.');
    }
    if (!/^\d{10}$/.test(phone || '') || !/^\d{10}$/.test(parentContact || '')) {
      await connection.rollback();
      return fail(res, 400, 'Phone and parent contact must each contain exactly 10 digits.');
    }
    if (!roomId) {
      await connection.rollback();
      return fail(res, 400, 'Choose a valid room.');
    }

    const oldRoomId = Number(student.room_id);
    let destinationRoom = null;
    let oldRoomOccupancy = null;
    if (roomId !== oldRoomId) {
      const [lockedRooms] = await connection.execute(
        `SELECT room_id, capacity, status FROM ROOM
         WHERE room_id IN (?, ?) ORDER BY room_id FOR UPDATE`,
        [oldRoomId, roomId]
      );
      if (lockedRooms.length !== 2) {
        await connection.rollback();
        return fail(res, 404, 'The current or selected room was not found.');
      }
      const [[oldCount]] = await connection.execute(
        `SELECT COUNT(*) AS occupancy FROM STUDENT WHERE room_id = ?`,
        [oldRoomId]
      );
      oldRoomOccupancy = Number(oldCount.occupancy) - 1;
      const target = await updateRoomOccupancy(connection, roomId);
      if (target.error) {
        await connection.rollback();
        return fail(res, target.status, target.error);
      }
      destinationRoom = { ...target, occupancy: target.occupancy + 1 };
    }

    await connection.execute(
      `UPDATE STUDENT SET register_number = ?, first_name = ?, last_name = ?,
       department = ?, year_of_study = ?, phone = ?, parent_contact = ?, room_id = ?
       WHERE student_id = ?`,
      [
        registerNumber.trim(), firstName.trim(), lastName.trim(), department.trim(),
        year, phone, parentContact, roomId, studentId
      ]
    );
    if (destinationRoom) {
      const [[oldRoom]] = await connection.execute(
        `SELECT capacity FROM ROOM WHERE room_id = ?`,
        [oldRoomId]
      );
      await setOccupancy(connection, oldRoomId, oldRoomOccupancy, Number(oldRoom.capacity));
      await setOccupancy(connection, roomId, destinationRoom.occupancy, destinationRoom.capacity);
    }
    await connection.commit();
    return res.json({ message: 'Student details updated.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'That register number already exists.');
    return next(error);
  } finally {
    connection.release();
  }
});

router.delete('/students/:id', requireAdmin, async (req, res, next) => {
  const studentId = parseId(req.params.id);
  if (!studentId) return fail(res, 400, 'Invalid student ID.');

  const connection = await pool.getConnection();
  let imagePaths = [];
  try {
    await connection.beginTransaction();
    const [students] = await connection.execute(
      `SELECT room_id FROM STUDENT WHERE student_id = ? FOR UPDATE`,
      [studentId]
    );
    if (!students.length) {
      await connection.rollback();
      return fail(res, 404, 'Student not found.');
    }
    const roomId = Number(students[0].room_id);
    await connection.execute(`SELECT room_id FROM ROOM WHERE room_id = ? FOR UPDATE`, [roomId]);
    const [complaints] = await connection.execute(
      `SELECT image_path FROM COMPLAINT WHERE student_id = ? AND image_path IS NOT NULL`,
      [studentId]
    );
    imagePaths = complaints.map((row) => row.image_path);
    await connection.execute(`DELETE FROM ATTENDANCE WHERE student_id = ?`, [studentId]);
    await connection.execute(`DELETE FROM COMPLAINT WHERE student_id = ?`, [studentId]);
    await connection.execute(`DELETE FROM FOOD_REVIEW WHERE student_id = ?`, [studentId]);
    await connection.execute(`DELETE FROM LEAVE_REQUEST WHERE student_id = ?`, [studentId]);
    await connection.execute(`DELETE FROM STUDENT WHERE student_id = ?`, [studentId]);
    const [[count]] = await connection.execute(
      `SELECT COUNT(*) AS occupancy FROM STUDENT WHERE room_id = ?`,
      [roomId]
    );
    const [[room]] = await connection.execute(
      `SELECT capacity FROM ROOM WHERE room_id = ?`,
      [roomId]
    );
    await setOccupancy(connection, roomId, Number(count.occupancy), Number(room.capacity));
    await connection.commit();

    for (const imagePath of imagePaths) {
      if (typeof imagePath !== 'string' || !imagePath.startsWith('/uploads/')) continue;
      const filename = path.basename(imagePath);
      try {
        await fs.unlink(path.join(uploadDirectory, filename));
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('Could not remove deleted student complaint image:', error.message);
      }
    }
    return res.json({ message: 'Student and their related records deleted.' });
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally {
    connection.release();
  }
});

router.get('/attendance', requireAdmin, async (req, res, next) => {
  const filters = [];
  const values = [];
  if (req.query.date !== undefined) {
    if (!validDate(req.query.date)) return fail(res, 400, 'Date must be a valid YYYY-MM-DD date.');
    filters.push('a.attendance_date = ?');
    values.push(req.query.date);
  }
  try {
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [attendance] = await pool.execute(
      `SELECT a.attendance_id, a.attendance_date, a.attendance_time, a.location_status,
              a.latitude, a.longitude, a.warden_id,
              s.register_number, s.first_name, s.last_name, r.room_number, r.block
       FROM ATTENDANCE a JOIN STUDENT s ON s.student_id = a.student_id
       JOIN ROOM r ON r.room_id = s.room_id ${where}
       ORDER BY a.attendance_date DESC, a.attendance_time DESC LIMIT 1000`,
      values
    );
    return res.json({ attendance });
  } catch (error) {
    return next(error);
  }
});

router.get('/complaints', requireAdmin, async (req, res, next) => {
  const filters = [];
  const values = [];
  const statusError = addFilter(filters, values, 'c.status', req.query.status, complaintStatuses);
  if (statusError) return fail(res, 400, statusError);
  const categoryError = addFilter(filters, values, 'c.category', req.query.category, complaintCategories);
  if (categoryError) return fail(res, 400, categoryError);

  try {
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [complaints] = await pool.execute(
      `SELECT c.complaint_id, c.category, c.description, c.image_path, c.status,
              c.rating, c.rating_comments, c.warden_id,
              s.register_number, s.first_name, s.last_name
       FROM COMPLAINT c JOIN STUDENT s ON s.student_id = c.student_id ${where}
       ORDER BY c.complaint_id DESC LIMIT 1000`,
      values
    );
    return res.json({ complaints });
  } catch (error) {
    return next(error);
  }
});

router.get('/food-reviews', requireAdmin, async (req, res, next) => {
  const filters = [];
  const values = [];
  const mealError = addFilter(filters, values, 'f.meal_type', req.query.meal_type, mealTypes);
  if (mealError) return fail(res, 400, mealError);
  if (req.query.date !== undefined) {
    if (!validDate(req.query.date)) return fail(res, 400, 'Date must be a valid YYYY-MM-DD date.');
    filters.push('f.review_date = ?');
    values.push(req.query.date);
  }

  try {
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [reviews] = await pool.execute(
      `SELECT f.review_id, f.meal_type, f.food_item, f.rating, f.comments,
              f.review_date, f.warden_id,
              s.register_number, s.first_name, s.last_name
       FROM FOOD_REVIEW f JOIN STUDENT s ON s.student_id = f.student_id ${where}
       ORDER BY f.review_date DESC, f.review_id DESC LIMIT 1000`,
      values
    );
    return res.json({ reviews });
  } catch (error) {
    return next(error);
  }
});

router.get('/leaves', requireAdmin, async (req, res, next) => {
  const filters = [];
  const values = [];
  const statusError = addFilter(filters, values, 'l.status', req.query.status, leaveStatuses);
  if (statusError) return fail(res, 400, statusError);
  try {
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [leaves] = await pool.execute(
      `SELECT l.leave_id, l.reason, l.destination, l.departure_time, l.expected_return,
              l.status, l.remarks, l.warden_id,
              s.register_number, s.first_name, s.last_name
       FROM LEAVE_REQUEST l JOIN STUDENT s ON s.student_id = l.student_id ${where}
       ORDER BY l.leave_id DESC LIMIT 1000`,
      values
    );
    return res.json({ leaves });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
