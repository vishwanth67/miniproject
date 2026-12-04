// Returns live role-specific alert data without storing notification records.
const express = require('express');
const pool = require('../config/db');
const { verifyToken, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/warden', verifyToken, requireRole('warden'), async (req, res, next) => {
  try {
    const [[pendingComplaints]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM COMPLAINT WHERE status = 'Pending'`
    );
    const [[pendingLeaves]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM LEAVE_REQUEST WHERE status = 'Pending'`
    );
    const [[newFoodReviews]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM FOOD_REVIEW WHERE warden_id IS NULL`
    );
    return res.json({
      pendingComplaints: Number(pendingComplaints.total),
      pendingLeaves: Number(pendingLeaves.total),
      newFoodReviews: Number(newFoodReviews.total)
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/student', verifyToken, requireRole('student'), async (req, res, next) => {
  try {
    const [complaints] = await pool.execute(
      `SELECT complaint_id, status FROM COMPLAINT WHERE student_id = ? ORDER BY complaint_id`,
      [req.user.id]
    );
    const [leaves] = await pool.execute(
      `SELECT leave_id, status FROM LEAVE_REQUEST WHERE student_id = ? ORDER BY leave_id`,
      [req.user.id]
    );
    return res.json({ complaints, leaves });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
