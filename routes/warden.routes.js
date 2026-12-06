// Provides role-protected room, student, verification, and QR tools for wardens.
const express = require('express');
const jwt = require('jsonwebtoken');
const QRCode = require('qrcode');
const pool = require('../config/db');
const { verifyToken, requireRole } = require('../middleware/auth');
const { createQrToken } = require('../utils/qr');

const router = express.Router();
const requireWarden = [verifyToken, requireRole('warden')];
const requireWardenOrAdmin = [verifyToken, requireRole('warden', 'admin')];
const allowedRoomStatuses = new Set(['Available', 'Maintenance']);
const allowedComplaintStatuses = new Set(['In Progress', 'Resolved']);
const allowedMeals = new Set(['Breakfast', 'Lunch', 'Dinner']);

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}

function parseId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function parseCapacity(value) {
  const capacity = Number(value);
  return Number.isInteger(capacity) && capacity >= 1 && capacity <= 255 ? capacity : null;
}

function parsePhone(value) {
  return typeof value === 'string' && /^\d{10}$/.test(value);
}

function parseYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1 && year <= 4 ? year : null;
}

router.get('/rooms', requireWardenOrAdmin, async (req, res, next) => {
  try {
    const [rooms] = await pool.execute(
      `SELECT r.room_id, r.room_number, r.block, r.capacity, r.current_occupancy,
              r.status, r.warden_id, COUNT(s.student_id) AS actual_occupancy
       FROM ROOM r LEFT JOIN STUDENT s ON s.room_id = r.room_id
       GROUP BY r.room_id
       ORDER BY r.block, r.room_number`
    );
    return res.json({ rooms });
  } catch (error) {
    return next(error);
  }
});

router.post('/rooms', requireWarden, async (req, res, next) => {
  const { room_number: roomNumber, block, status = 'Available' } = req.body;
  const capacity = parseCapacity(req.body.capacity);
  if (!isText(roomNumber, 10)) return fail(res, 400, 'Room number must be 1 to 10 characters.');
  if (!isText(block, 30)) return fail(res, 400, 'Block name must be 1 to 30 characters.');
  if (!capacity) return fail(res, 400, 'Capacity must be a whole number from 1 to 255.');
  if (!allowedRoomStatuses.has(status)) return fail(res, 400, 'A new room must be Available or in Maintenance.');

  try {
    const [result] = await pool.execute(
      `INSERT INTO ROOM (room_number, block, capacity, current_occupancy, status, warden_id)
       VALUES (?, ?, ?, 0, ?, ?)`,
      [roomNumber.trim(), block.trim(), capacity, status, req.user.id]
    );
    return res.status(201).json({ message: 'Room added.', room_id: result.insertId });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'A room with that number already exists.');
    return next(error);
  }
});

router.put('/rooms/:id', requireWarden, async (req, res, next) => {
  const roomId = parseId(req.params.id);
  const { room_number: roomNumber, block, status } = req.body;
  const capacity = parseCapacity(req.body.capacity);
  if (!roomId) return fail(res, 400, 'Invalid room ID.');
  if (!isText(roomNumber, 10)) return fail(res, 400, 'Room number must be 1 to 10 characters.');
  if (!isText(block, 30)) return fail(res, 400, 'Block name must be 1 to 30 characters.');
  if (!capacity) return fail(res, 400, 'Capacity must be a whole number from 1 to 255.');
  if (!allowedRoomStatuses.has(status) && status !== 'Full') {
    return fail(res, 400, 'Choose Available, Full, or Maintenance.');
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rooms] = await connection.execute(
      `SELECT room_id, capacity, status
       FROM ROOM WHERE room_id = ? FOR UPDATE`,
      [roomId]
    );
    if (!rooms.length) {
      await connection.rollback();
      return fail(res, 404, 'Room not found.');
    }

    const [[occupancy]] = await connection.execute(
      `SELECT COUNT(*) AS actual_occupancy FROM STUDENT WHERE room_id = ?`,
      [roomId]
    );
    const actualOccupancy = Number(occupancy.actual_occupancy);
    if (capacity < actualOccupancy) {
      await connection.rollback();
      return fail(res, 409, 'Capacity cannot be lower than the number of assigned students.');
    }
    if (status === 'Full' && actualOccupancy < capacity) {
      await connection.rollback();
      return fail(res, 400, 'A room can be Full only when it has reached capacity.');
    }

    const nextStatus = status === 'Maintenance'
      ? 'Maintenance'
      : (actualOccupancy === capacity ? 'Full' : 'Available');
    await connection.execute(
      `UPDATE ROOM
       SET room_number = ?, block = ?, capacity = ?, current_occupancy = ?, status = ?
       WHERE room_id = ?`,
      [roomNumber.trim(), block.trim(), capacity, actualOccupancy, nextStatus, roomId]
    );
    await connection.commit();
    return res.json({ message: 'Room updated.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'A room with that number already exists.');
    return next(error);
  } finally {
    connection.release();
  }
});

router.delete('/rooms/:id', requireWarden, async (req, res, next) => {
  const roomId = parseId(req.params.id);
  if (!roomId) return fail(res, 400, 'Invalid room ID.');

  try {
    const [[room]] = await pool.execute(`SELECT room_id FROM ROOM WHERE room_id = ?`, [roomId]);
    if (!room) return fail(res, 404, 'Room not found.');
    const [[occupancy]] = await pool.execute(
      `SELECT COUNT(*) AS actual_occupancy FROM STUDENT WHERE room_id = ?`,
      [roomId]
    );
    if (Number(occupancy.actual_occupancy) > 0) {
      return fail(res, 409, 'Move all students out of this room before deleting it.');
    }
    await pool.execute(`DELETE FROM ROOM WHERE room_id = ?`, [roomId]);
    return res.json({ message: 'Room deleted.' });
  } catch (error) {
    return next(error);
  }
});

router.get('/students', requireWarden, async (req, res, next) => {
  try {
    const [students] = await pool.execute(
      `SELECT s.student_id, s.register_number, s.first_name, s.last_name,
              s.department, s.year_of_study, s.phone, s.parent_contact,
              s.room_id, r.room_number, r.block
       FROM STUDENT s JOIN ROOM r ON r.room_id = s.room_id
       ORDER BY s.register_number`
    );
    return res.json({ students });
  } catch (error) {
    return next(error);
  }
});

router.get('/students/:id', requireWarden, async (req, res, next) => {
  const studentId = parseId(req.params.id);
  if (!studentId) return fail(res, 400, 'Invalid student ID.');

  try {
    const [students] = await pool.execute(
      `SELECT s.student_id, s.register_number, s.first_name, s.last_name,
              s.department, s.year_of_study, s.phone, s.parent_contact,
              s.room_id, r.room_number, r.block
       FROM STUDENT s JOIN ROOM r ON r.room_id = s.room_id
       WHERE s.student_id = ?`,
      [studentId]
    );
    if (!students.length) return fail(res, 404, 'Student not found.');
    return res.json({ student: students[0] });
  } catch (error) {
    return next(error);
  }
});

router.put('/students/:id', requireWarden, async (req, res, next) => {
  const studentId = parseId(req.params.id);
  if (!studentId) return fail(res, 400, 'Invalid student ID.');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [studentRows] = await connection.execute(
      `SELECT student_id, first_name, last_name, department, year_of_study,
              phone, parent_contact, room_id
       FROM STUDENT WHERE student_id = ? FOR UPDATE`,
      [studentId]
    );
    if (!studentRows.length) {
      await connection.rollback();
      return fail(res, 404, 'Student not found.');
    }

    const student = studentRows[0];
    const firstName = req.body.first_name === undefined ? student.first_name : req.body.first_name;
    const lastName = req.body.last_name === undefined ? student.last_name : req.body.last_name;
    const department = req.body.department === undefined ? student.department : req.body.department;
    const year = req.body.year_of_study === undefined ? Number(student.year_of_study) : parseYear(req.body.year_of_study);
    const phone = req.body.phone === undefined ? student.phone : req.body.phone;
    const parentContact = req.body.parent_contact === undefined ? student.parent_contact : req.body.parent_contact;
    const destinationRoomId = req.body.room_id === undefined ? Number(student.room_id) : parseId(req.body.room_id);

    if (!isText(firstName, 50) || !isText(lastName, 50) || !isText(department, 60)) {
      await connection.rollback();
      return fail(res, 400, 'First and last names must be at most 50 characters and department at most 60 characters.');
    }
    if (!year) {
      await connection.rollback();
      return fail(res, 400, 'Year of study must be a whole number from 1 to 4.');
    }
    if (!parsePhone(phone) || !parsePhone(parentContact)) {
      await connection.rollback();
      return fail(res, 400, 'Student and parent phone numbers must contain exactly 10 digits.');
    }
    if (!destinationRoomId) {
      await connection.rollback();
      return fail(res, 400, 'Choose a valid room.');
    }

    const sourceRoomId = Number(student.room_id);
    let destinationOccupancy = null;
    if (destinationRoomId !== sourceRoomId) {
      const [rooms] = await connection.execute(
        `SELECT room_id, capacity, status
         FROM ROOM WHERE room_id IN (?, ?) ORDER BY room_id FOR UPDATE`,
        [sourceRoomId, destinationRoomId]
      );
      if (rooms.length !== 2) {
        await connection.rollback();
        return fail(res, 404, 'The current or selected room was not found.');
      }
      const destination = rooms.find((room) => Number(room.room_id) === destinationRoomId);
      if (destination.status === 'Maintenance') {
        await connection.rollback();
        return fail(res, 409, 'A student cannot be assigned to a room in Maintenance.');
      }
      if (destination.status === 'Full') {
        await connection.rollback();
        return fail(res, 409, 'A student cannot be assigned to a Full room.');
      }

      const [[sourceCount]] = await connection.execute(
        `SELECT COUNT(*) AS occupancy FROM STUDENT WHERE room_id = ?`,
        [sourceRoomId]
      );
      const [[destinationCount]] = await connection.execute(
        `SELECT COUNT(*) AS occupancy FROM STUDENT WHERE room_id = ?`,
        [destinationRoomId]
      );
      if (Number(destinationCount.occupancy) >= Number(destination.capacity)) {
        await connection.rollback();
        return fail(res, 409, 'The selected room has no available capacity.');
      }
      destinationOccupancy = Number(destinationCount.occupancy) + 1;

      await connection.execute(
        `UPDATE ROOM
         SET current_occupancy = ?, status = CASE
           WHEN status = 'Maintenance' THEN 'Maintenance'
           WHEN ? >= capacity THEN 'Full' ELSE 'Available' END
         WHERE room_id = ?`,
        [Number(sourceCount.occupancy) - 1, Number(sourceCount.occupancy) - 1, sourceRoomId]
      );
    }

    await connection.execute(
      `UPDATE STUDENT
       SET first_name = ?, last_name = ?, department = ?, year_of_study = ?,
           phone = ?, parent_contact = ?, room_id = ?
       WHERE student_id = ?`,
      [
        firstName.trim(),
        lastName.trim(),
        department.trim(),
        year,
        phone,
        parentContact,
        destinationRoomId,
        studentId
      ]
    );

    if (destinationRoomId !== sourceRoomId) {
      await connection.execute(
        `UPDATE ROOM SET current_occupancy = ?,
         status = CASE WHEN ? >= capacity THEN 'Full' ELSE 'Available' END
         WHERE room_id = ?`,
        [destinationOccupancy, destinationOccupancy, destinationRoomId]
      );
    }

    await connection.commit();
    return res.json({ message: 'Student details updated.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return fail(res, 409, 'A student with those details already exists.');
    return next(error);
  } finally {
    connection.release();
  }
});

router.get('/students/:id/activity', requireWarden, async (req, res, next) => {
  const studentId = parseId(req.params.id);
  if (!studentId) return fail(res, 400, 'Invalid student ID.');

  try {
    const [studentRows] = await pool.execute(
      `SELECT student_id, register_number, first_name, last_name
       FROM STUDENT WHERE student_id = ?`,
      [studentId]
    );
    if (!studentRows.length) return fail(res, 404, 'Student not found.');
    const [[attendance]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM ATTENDANCE WHERE student_id = ?`,
      [studentId]
    );
    const [complaints] = await pool.execute(
      `SELECT status, COUNT(*) AS total
       FROM COMPLAINT WHERE student_id = ? GROUP BY status`,
      [studentId]
    );
    const [leaves] = await pool.execute(
      `SELECT status, COUNT(*) AS total
       FROM LEAVE_REQUEST WHERE student_id = ? GROUP BY status`,
      [studentId]
    );
    return res.json({
      student: studentRows[0],
      attendanceCount: Number(attendance.total),
      complaints,
      leaves
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/attendance', requireWarden, async (req, res, next) => {
  const date = req.query.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return fail(res, 400, 'Enter a date in YYYY-MM-DD format.');
  }
  const parsedDate = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    return fail(res, 400, 'Enter a valid calendar date.');
  }

  try {
    const [attendance] = await pool.execute(
      `SELECT a.attendance_id, a.student_id, a.warden_id, a.attendance_date,
              a.attendance_time, a.location_status, a.latitude, a.longitude,
              s.register_number, s.first_name, s.last_name, r.room_number, r.block
       FROM ATTENDANCE a
       JOIN STUDENT s ON s.student_id = a.student_id
       JOIN ROOM r ON r.room_id = s.room_id
       WHERE a.attendance_date = ?
       ORDER BY a.attendance_time DESC`,
      [date]
    );
    return res.json({ attendance });
  } catch (error) {
    return next(error);
  }
});

router.put('/attendance/:id/verify', requireWarden, async (req, res, next) => {
  const attendanceId = parseId(req.params.id);
  if (!attendanceId) return fail(res, 400, 'Invalid attendance ID.');

  try {
    const [result] = await pool.execute(
      `UPDATE ATTENDANCE SET warden_id = ?
       WHERE attendance_id = ? AND warden_id IS NULL`,
      [req.user.id, attendanceId]
    );
    if (result.affectedRows === 1) return res.json({ message: 'Attendance verified.' });

    const [rows] = await pool.execute(
      `SELECT warden_id FROM ATTENDANCE WHERE attendance_id = ?`,
      [attendanceId]
    );
    if (!rows.length) return fail(res, 404, 'Attendance record not found.');
    if (Number(rows[0].warden_id) === Number(req.user.id)) {
      return res.json({ message: 'Attendance was already verified by you.' });
    }
    return fail(res, 409, 'Attendance was already verified by another warden.');
  } catch (error) {
    return next(error);
  }
});

router.get('/complaints', requireWarden, async (req, res, next) => {
  try {
    const [complaints] = await pool.execute(
      `SELECT c.complaint_id, c.student_id, c.warden_id, c.category, c.description,
              c.image_path, c.status, c.rating, c.rating_comments,
              s.register_number, s.first_name, s.last_name
       FROM COMPLAINT c JOIN STUDENT s ON s.student_id = c.student_id
       ORDER BY FIELD(c.status, 'Pending', 'In Progress', 'Resolved'), c.complaint_id DESC`
    );
    return res.json({ complaints });
  } catch (error) {
    return next(error);
  }
});

router.put('/complaints/:id', requireWarden, async (req, res, next) => {
  const complaintId = parseId(req.params.id);
  const { status } = req.body;
  if (!complaintId) return fail(res, 400, 'Invalid complaint ID.');
  if (!allowedComplaintStatuses.has(status)) {
    return fail(res, 400, 'Complaint status must be In Progress or Resolved.');
  }

  try {
    const [result] = await pool.execute(
      `UPDATE COMPLAINT SET status = ?, warden_id = ?
       WHERE complaint_id = ? AND status <> 'Resolved'`,
      [status, req.user.id, complaintId]
    );
    if (result.affectedRows === 1) return res.json({ message: 'Complaint status updated.' });

    const [rows] = await pool.execute(
      `SELECT status, warden_id FROM COMPLAINT WHERE complaint_id = ?`,
      [complaintId]
    );
    if (!rows.length) return fail(res, 404, 'Complaint not found.');
    if (rows[0].status === status && Number(rows[0].warden_id) === Number(req.user.id)) {
      return res.json({ message: 'Complaint status is already up to date.' });
    }
    return fail(res, 409, 'A resolved complaint cannot be changed.');
  } catch (error) {
    return next(error);
  }
});

router.get('/complaints/ratings', requireWarden, async (req, res, next) => {
  try {
    const [ratings] = await pool.execute(
      `SELECT c.complaint_id, c.category, c.rating, c.rating_comments,
              s.register_number, s.first_name, s.last_name
       FROM COMPLAINT c JOIN STUDENT s ON s.student_id = c.student_id
       WHERE c.rating IS NOT NULL
       ORDER BY c.complaint_id DESC`
    );
    return res.json({ ratings });
  } catch (error) {
    return next(error);
  }
});

router.get('/food-reviews', requireWarden, async (req, res, next) => {
  try {
    const [reviews] = await pool.execute(
      `SELECT f.review_id, f.student_id, f.warden_id, f.meal_type, f.food_item,
              f.rating, f.comments, f.review_date,
              s.register_number, s.first_name, s.last_name
       FROM FOOD_REVIEW f JOIN STUDENT s ON s.student_id = f.student_id
       ORDER BY f.review_date DESC, f.review_id DESC`
    );
    return res.json({ reviews });
  } catch (error) {
    return next(error);
  }
});

router.put('/food-reviews/:id/verify', requireWarden, async (req, res, next) => {
  const reviewId = parseId(req.params.id);
  if (!reviewId) return fail(res, 400, 'Invalid food review ID.');

  try {
    const [result] = await pool.execute(
      `UPDATE FOOD_REVIEW SET warden_id = ?
       WHERE review_id = ? AND warden_id IS NULL`,
      [req.user.id, reviewId]
    );
    if (result.affectedRows === 1) return res.json({ message: 'Food review verified.' });

    const [rows] = await pool.execute(
      `SELECT warden_id FROM FOOD_REVIEW WHERE review_id = ?`,
      [reviewId]
    );
    if (!rows.length) return fail(res, 404, 'Food review not found.');
    if (Number(rows[0].warden_id) === Number(req.user.id)) {
      return res.json({ message: 'Food review was already verified by you.' });
    }
    return fail(res, 409, 'Food review was already verified by another warden.');
  } catch (error) {
    return next(error);
  }
});

router.get('/leaves', requireWarden, async (req, res, next) => {
  try {
    const [leaves] = await pool.execute(
      `SELECT l.leave_id, l.student_id, l.warden_id, l.reason, l.destination,
              l.departure_time, l.expected_return, l.status, l.remarks,
              s.register_number, s.first_name, s.last_name
       FROM LEAVE_REQUEST l JOIN STUDENT s ON s.student_id = l.student_id
       ORDER BY FIELD(l.status, 'Pending', 'Approved', 'Rejected'), l.leave_id DESC`
    );
    return res.json({ leaves });
  } catch (error) {
    return next(error);
  }
});

router.put('/leaves/:id', requireWarden, async (req, res, next) => {
  const leaveId = parseId(req.params.id);
  const { status } = req.body;
  const remarks = req.body.remarks == null ? null : req.body.remarks;
  if (!leaveId) return fail(res, 400, 'Invalid leave request ID.');
  if (!['Approved', 'Rejected'].includes(status)) {
    return fail(res, 400, 'Leave status must be Approved or Rejected.');
  }
  if (remarks !== null && (typeof remarks !== 'string' || remarks.trim().length > 2000)) {
    return fail(res, 400, 'Remarks must be text of 2000 characters or fewer.');
  }

  try {
    const [result] = await pool.execute(
      `UPDATE LEAVE_REQUEST SET status = ?, warden_id = ?, remarks = ?
       WHERE leave_id = ? AND status = 'Pending'`,
      [status, req.user.id, remarks == null ? null : remarks.trim(), leaveId]
    );
    if (result.affectedRows === 1) return res.json({ message: `Leave request ${status.toLowerCase()}.` });

    const [rows] = await pool.execute(
      `SELECT status FROM LEAVE_REQUEST WHERE leave_id = ?`,
      [leaveId]
    );
    if (!rows.length) return fail(res, 404, 'Leave request not found.');
    return fail(res, 409, 'This leave request has already been decided.');
  } catch (error) {
    return next(error);
  }
});

async function generateQr(res, type, data = {}) {
  const token = createQrToken(type, data);
  const image = await QRCode.toDataURL(token, { errorCorrectionLevel: 'M', margin: 2 });
  const payload = jwt.decode(token);
  return res.json({
    token,
    qrCode: image,
    expiresAt: new Date(payload.exp * 1000).toISOString()
  });
}

router.get('/qr/permanent', requireWardenOrAdmin, async (req, res, next) => {
  try {
    const configuredBaseUrl = process.env.APP_BASE_URL || `${req.protocol}://${req.get('host')}`;
    const baseUrl = new URL(configuredBaseUrl);
    if (!['http:', 'https:'].includes(baseUrl.protocol)) {
      return fail(res, 500, 'APP_BASE_URL must use HTTP or HTTPS.');
    }

    const attendanceUrl = new URL('/student/dashboard.html?feature=attendance', baseUrl.origin).toString();
    const foodUrl = new URL('/student/dashboard.html?feature=food', baseUrl.origin).toString();
    const [attendanceQr, foodQr] = await Promise.all([
      QRCode.toDataURL(attendanceUrl, { errorCorrectionLevel: 'M', margin: 2 }),
      QRCode.toDataURL(foodUrl, { errorCorrectionLevel: 'M', margin: 2 })
    ]);

    return res.json({
      baseUrl: baseUrl.origin,
      attendance: { url: attendanceUrl, qrCode: attendanceQr },
      food: { url: foodUrl, qrCode: foodQr }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/qr/attendance', requireWardenOrAdmin, async (req, res, next) => {
  try {
    return await generateQr(res, 'attendance');
  } catch (error) {
    return next(error);
  }
});

router.post('/qr/food', requireWardenOrAdmin, async (req, res, next) => {
  const mealType = req.body.meal_type;
  if (!allowedMeals.has(mealType)) return fail(res, 400, 'Choose Breakfast, Lunch, or Dinner.');

  try {
    return await generateQr(res, 'food', { meal_type: mealType });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
