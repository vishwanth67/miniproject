// Student-only endpoints for QR attendance, complaints, food reviews, and leave.
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const pool = require('../config/db');
const blocks = require('../config/blocks');
const { verifyToken, requireRole } = require('../middleware/auth');
const { complaintImageUpload, identifyImage } = require('../middleware/upload');
const { haversineDistanceMeters } = require('../utils/distance');
const { verifyQrToken } = require('../utils/qr');
const { mealsUnlockedAt, unlockTimeFor } = require('../utils/meal-schedule');

const router = express.Router();
const categories = new Set(['Room', 'Water', 'Electricity', 'Cleanliness', 'Other']);
const meals = new Set(['Breakfast', 'Lunch', 'Dinner']);
const requireStudent = [verifyToken, requireRole('student')];
const uploadsDirectory = path.join(__dirname, '..', 'uploads');

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}

function parseRating(value) {
  const rating = Number(value);
  return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null;
}

function validCoordinate(value, minimum, maximum) {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= minimum
    && value <= maximum;
}

async function getReviewClock() {
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS review_date,
            TIME_FORMAT(CURTIME(), '%H:%i:%s') AS currentTime`
  );
  if (!rows.length) throw new Error('Could not read the current database date and time.');
  return rows[0];
}

function formatDateTime(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;

  const [, year, month, day, hour, minute, second = '00'] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second)
  );
  if (
    date.getFullYear() !== Number(year)
    || date.getMonth() + 1 !== Number(month)
    || date.getDate() !== Number(day)
    || date.getHours() !== Number(hour)
    || date.getMinutes() !== Number(minute)
    || date.getSeconds() !== Number(second)
  ) {
    return null;
  }

  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

function attendanceLocationStatus(latitude, longitude, blockLocation) {
  const distance = haversineDistanceMeters(
    Number(latitude),
    Number(longitude),
    blockLocation.lat,
    blockLocation.lng
  );
  return {
    status: distance <= blockLocation.radiusMeters ? 'Present' : 'Absent',
    distanceMeters: Math.round(distance)
  };
}

function collegeDayEnded() {
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  const minutes = (hour * 60) + minute;
  return minutes >= (16 * 60) + 15;
}

router.post('/attendance/location', requireStudent, async (req, res, next) => {
  const { latitude, longitude } = req.body;
  if (!validCoordinate(latitude, -90, 90) || !validCoordinate(longitude, -180, 180)) {
    return fail(res, 400, 'A valid GPS location is required to update attendance.');
  }

  try {
    const [students] = await pool.execute(
      `SELECT r.block
       FROM STUDENT s
       JOIN ROOM r ON r.room_id = s.room_id
       WHERE s.student_id = ?`,
      [req.user.id]
    );
    if (students.length !== 1) return fail(res, 404, 'Student room assignment was not found.');

    const blockLocation = blocks.MCA || blocks[students[0].block];
    if (!blockLocation) return fail(res, 500, 'GPS coordinates are not configured for your block.');

    const locationResult = attendanceLocationStatus(latitude, longitude, blockLocation);
    const ended = collegeDayEnded();
    let status = locationResult.status;

    if (ended) {
      const [records] = await pool.execute(
        `SELECT location_status FROM ATTENDANCE
         WHERE student_id = ? AND attendance_date = CURDATE()`,
        [req.user.id]
      );
      if (!records.length) return fail(res, 404, 'No attendance record exists for today.');
      status = records[0].location_status;
      await pool.execute(
        `UPDATE ATTENDANCE
         SET latitude = ?, longitude = ?
         WHERE student_id = ? AND attendance_date = CURDATE()`,
        [Number(latitude), Number(longitude), req.user.id]
      );
    } else {
      status = locationResult.status;
      const [result] = await pool.execute(
        `UPDATE ATTENDANCE
         SET location_status = ?, latitude = ?, longitude = ?
         WHERE student_id = ? AND attendance_date = CURDATE()`,
        [status, Number(latitude), Number(longitude), req.user.id]
      );
      if (result.affectedRows !== 1) return fail(res, 404, 'No attendance record exists for today.');
    }

    return res.json({
      status,
      distanceMeters: locationResult.distanceMeters,
      lockedAfterCollegeHours: ended,
      message: ended
        ? 'College day ended at 4:15 PM. Leaving the block is no longer treated as absence.'
        : status === 'Present'
          ? `Student is present in the block (${locationResult.distanceMeters} m from the configured center).`
          : `Student is outside the block and marked absent (${locationResult.distanceMeters} m from the configured center).`
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/attendance', requireStudent, async (req, res, next) => {
  const { qrToken, latitude, longitude } = req.body;
  if (!validCoordinate(latitude, -90, 90) || !validCoordinate(longitude, -180, 180)) {
    return fail(res, 400, 'A valid GPS location is required to mark attendance.');
  }

  let qrReference = 'HOSTEL_ENTRANCE_FIXED_QR';
  if (qrToken) {
    try {
      qrReference = verifyQrToken(qrToken, 'attendance').jti;
    } catch (error) {
      return fail(res, 400, error.message === 'jwt expired' ? 'This attendance QR code has expired.' : error.message);
    }
  }

  try {
    const [students] = await pool.execute(
      `SELECT r.block
       FROM STUDENT s
       JOIN ROOM r ON r.room_id = s.room_id
       WHERE s.student_id = ?`,
      [req.user.id]
    );
    if (students.length !== 1) return fail(res, 404, 'Student room assignment was not found.');

    const blockLocation = blocks.MCA || blocks[students[0].block];
    if (!blockLocation) return fail(res, 500, 'GPS coordinates are not configured for your block.');

    const locationResult = attendanceLocationStatus(latitude, longitude, blockLocation);
    const status = collegeDayEnded() ? 'Present' : locationResult.status;
    const [existing] = await pool.execute(
      `SELECT attendance_id FROM ATTENDANCE
       WHERE student_id = ? AND attendance_date = CURDATE()`,
      [req.user.id]
    );
    if (existing.length) {
      await pool.execute(
        `UPDATE ATTENDANCE
         SET location_status = ?, latitude = ?, longitude = ?, qr_code_reference = ?
         WHERE attendance_id = ?`,
        [status, Number(latitude), Number(longitude), qrReference, existing[0].attendance_id]
      );
    } else {
      await pool.execute(
        `INSERT INTO ATTENDANCE
         (student_id, warden_id, attendance_date, attendance_time, qr_code_reference,
          location_status, latitude, longitude)
         VALUES (?, NULL, CURDATE(), CURTIME(), ?, ?, ?, ?)`,
        [req.user.id, qrReference, status, Number(latitude), Number(longitude)]
      );
    }
    return res.status(existing.length ? 200 : 201).json({
      status,
      distanceMeters: locationResult.distanceMeters,
      message: status === 'Present'
        ? `Student is present inside the configured MCA block range (${locationResult.distanceMeters} m from center).`
        : `Attendance recorded as absent; distance is ${locationResult.distanceMeters} m from the configured MCA block center.`
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/complaints', requireStudent, (req, res, next) => {
  complaintImageUpload.single('image')(req, res, (uploadError) => {
    if (uploadError) {
      const status = uploadError.code === 'LIMIT_FILE_SIZE' ? 413 : (uploadError.status || 400);
      return fail(res, status, status === 413 ? 'Image must be 2 MB or smaller.' : uploadError.message);
    }
    return next();
  });
}, async (req, res, next) => {
  const category = typeof req.body.category === 'string' ? req.body.category.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  if (!categories.has(category)) return fail(res, 400, 'Choose a valid complaint category.');
  if (!description || description.length > 5000) {
    return fail(res, 400, 'Enter a complaint description of 1 to 5000 characters.');
  }

  let filename = null;
  try {
    if (req.file) {
      const image = identifyImage(req.file.buffer);
      if (!image || image.mimeType !== req.file.mimetype) {
        return fail(res, 400, 'The uploaded file is not a supported image.');
      }
      const newFilename = `${crypto.randomUUID()}.${image.extension}`;
      await fs.mkdir(uploadsDirectory, { recursive: true });
      await fs.writeFile(path.join(uploadsDirectory, newFilename), req.file.buffer, { flag: 'wx' });
      filename = newFilename;
    }

    const imagePath = filename ? `/uploads/${filename}` : null;
    await pool.execute(
      `INSERT INTO COMPLAINT (student_id, warden_id, category, description, image_path, status)
       VALUES (?, NULL, ?, ?, ?, 'Pending')`,
      [req.user.id, category, description, imagePath]
    );
    return res.status(201).json({ message: 'Complaint submitted successfully.' });
  } catch (error) {
    if (filename) {
      try {
        await fs.unlink(path.join(uploadsDirectory, filename));
      } catch (cleanupError) {
        console.error('Could not remove failed complaint upload:', cleanupError.message);
      }
    }
    return next(error);
  }
});

router.get('/complaints', requireStudent, async (req, res, next) => {
  try {
    const [complaints] = await pool.execute(
      `SELECT complaint_id, category, description, image_path, status, rating, rating_comments
       FROM COMPLAINT WHERE student_id = ? ORDER BY complaint_id DESC`,
      [req.user.id]
    );
    return res.json({ complaints });
  } catch (error) {
    return next(error);
  }
});

router.post('/complaints/:id/rating', requireStudent, async (req, res, next) => {
  const complaintId = Number(req.params.id);
  const rating = parseRating(req.body.rating);
  if (req.body.rating_comments != null && typeof req.body.rating_comments !== 'string') {
    return fail(res, 400, 'Rating comments must be text.');
  }
  const comments = req.body.rating_comments == null ? null : req.body.rating_comments.trim();
  if (!Number.isSafeInteger(complaintId) || complaintId < 1) return fail(res, 400, 'Invalid complaint ID.');
  if (!rating) return fail(res, 400, 'Rating must be a whole number from 1 to 5.');
  if (comments && comments.length > 2000) return fail(res, 400, 'Rating comments must be 2000 characters or fewer.');

  try {
    const [result] = await pool.execute(
      `UPDATE COMPLAINT SET rating = ?, rating_comments = ?
       WHERE complaint_id = ? AND student_id = ? AND status = 'Resolved' AND rating IS NULL`,
      [rating, comments, complaintId, req.user.id]
    );
    if (result.affectedRows !== 1) {
      const [rows] = await pool.execute(
        `SELECT status, rating FROM COMPLAINT WHERE complaint_id = ? AND student_id = ?`,
        [complaintId, req.user.id]
      );
      if (!rows.length) return fail(res, 404, 'Complaint not found.');
      if (rows[0].status !== 'Resolved') return fail(res, 409, 'You can rate a complaint after it is resolved.');
      return fail(res, 409, 'This complaint has already been rated.');
    }
    return res.json({ message: 'Complaint rating submitted.' });
  } catch (error) {
    return next(error);
  }
});

router.get('/food-review-options', requireStudent, async (req, res, next) => {
  try {
    const clock = await getReviewClock();
    const [reviews] = await pool.execute(
      `SELECT meal_type FROM FOOD_REVIEW
       WHERE student_id = ? AND review_date = ?`,
      [req.user.id, clock.review_date]
    );
    return res.json({
      reviewDate: clock.review_date,
      currentTime: clock.currentTime,
      availableMeals: mealsUnlockedAt(clock.currentTime).map(({ mealType }) => mealType),
      reviewedMeals: reviews.map(({ meal_type }) => meal_type)
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/food-reviews', requireStudent, async (req, res, next) => {
  const { qrToken } = req.body;
  const foodItem = typeof req.body.food_item === 'string' ? req.body.food_item.trim() : '';
  if (req.body.comments != null && typeof req.body.comments !== 'string') {
    return fail(res, 400, 'Food review comments must be text.');
  }
  const comments = req.body.comments == null ? null : req.body.comments.trim();
  const rating = parseRating(req.body.rating);
  if (!foodItem || foodItem.length > 100) return fail(res, 400, 'Food item must be 1 to 100 characters.');
  if (!rating) return fail(res, 400, 'Rating must be a whole number from 1 to 5.');
  if (comments && comments.length > 2000) return fail(res, 400, 'Comments must be 2000 characters or fewer.');

  let mealType;
  let qrReference;
  if (qrToken) {
    try {
      const qr = verifyQrToken(qrToken, 'food');
      mealType = qr.meal_type;
      qrReference = qr.jti;
    } catch (error) {
      return fail(res, 400, error.message === 'jwt expired' ? 'This food QR code has expired.' : error.message);
    }
  } else {
    mealType = req.body.meal_type;
    if (!meals.has(mealType)) return fail(res, 400, 'Choose a valid meal.');
    try {
      const clock = await getReviewClock();
      const unlockedMeals = mealsUnlockedAt(clock.currentTime);
      if (!unlockedMeals.some((meal) => meal.mealType === mealType)) {
        const scheduledMeal = unlockTimeFor(mealType);
        return fail(res, 403, `${mealType} reviews open at ${scheduledMeal.unlockLabel}.`);
      }
      qrReference = 'CANTEEN_FIXED_QR';
    } catch (error) {
      return next(error);
    }
  }
  if (!meals.has(mealType)) return fail(res, 400, 'This food QR code has an invalid meal type.');

  try {
    await pool.execute(
      `INSERT INTO FOOD_REVIEW
       (student_id, warden_id, meal_type, qr_code_reference, food_item, rating, comments, review_date)
       VALUES (?, NULL, ?, ?, ?, ?, ?, CURDATE())`,
      [req.user.id, mealType, qrReference, foodItem, rating, comments]
    );
    return res.status(201).json({ message: 'Food review submitted successfully.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, `You have already reviewed ${mealType.toLowerCase()} today.`);
    }
    return next(error);
  }
});

router.get('/food-reviews', requireStudent, async (req, res, next) => {
  try {
    const [reviews] = await pool.execute(
      `SELECT review_id, meal_type, food_item, rating, comments, review_date
       FROM FOOD_REVIEW WHERE student_id = ? ORDER BY review_date DESC, review_id DESC`,
      [req.user.id]
    );
    return res.json({ reviews });
  } catch (error) {
    return next(error);
  }
});

router.post('/leaves', requireStudent, async (req, res, next) => {
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  const destination = typeof req.body.destination === 'string' ? req.body.destination.trim() : '';
  const departureTime = formatDateTime(req.body.departure_time);
  const expectedReturn = formatDateTime(req.body.expected_return);
  if (!reason || reason.length > 255) return fail(res, 400, 'Reason must be 1 to 255 characters.');
  if (!destination || destination.length > 120) return fail(res, 400, 'Destination must be 1 to 120 characters.');
  if (!departureTime || !expectedReturn) return fail(res, 400, 'Enter valid departure and return dates and times.');
  if (new Date(expectedReturn.replace(' ', 'T')) <= new Date(departureTime.replace(' ', 'T'))) {
    return fail(res, 400, 'Expected return must be after departure.');
  }

  try {
    await pool.execute(
      `INSERT INTO LEAVE_REQUEST
       (student_id, warden_id, reason, destination, departure_time, expected_return, status)
       VALUES (?, NULL, ?, ?, ?, ?, 'Pending')`,
      [req.user.id, reason, destination, departureTime, expectedReturn]
    );
    return res.status(201).json({ message: 'Leave request submitted.' });
  } catch (error) {
    return next(error);
  }
});

router.get('/leaves', requireStudent, async (req, res, next) => {
  try {
    const [leaves] = await pool.execute(
      `SELECT leave_id, reason, destination, departure_time, expected_return, status, remarks
       FROM LEAVE_REQUEST WHERE student_id = ? ORDER BY leave_id DESC`,
      [req.user.id]
    );
    return res.json({ leaves });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
