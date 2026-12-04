// Seeds demo users and sample records using parameterized SQL.
const bcrypt = require('bcrypt');
const pool = require('../config/db');

async function seed() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const adminHash = await bcrypt.hash('Admin@123', 10);
    await connection.query(
      `INSERT INTO ADMIN (name, email, phone, password_hash)
       VALUES (?, ?, ?, ?)`,
      ['Principal Admin', 'admin@hostel.edu', '9000000001', adminHash]
    );

    const wardenHash = await bcrypt.hash('Warden@123', 10);
    await connection.query(
      `INSERT INTO WARDEN (name, email, phone, password_hash) VALUES
       (?, ?, ?, NULL), (?, ?, ?, NULL)`,
      ['Anita Sharma', 'warden1@hostel.edu', '9000000011',
       'Ravi Kumar', 'warden2@hostel.edu', '9000000012']
    );

    const [[wardenA]] = await connection.query(
      `SELECT warden_id FROM WARDEN WHERE email = ?`,
      ['warden1@hostel.edu']
    );

    await connection.query(
      `INSERT INTO ROOM (room_number, block, capacity, current_occupancy, status, warden_id)
       VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)`,
      ['A101', 'Block A', 2, 2, 'Full', wardenA.warden_id,
       'A102', 'Block A', 3, 1, 'Available', wardenA.warden_id,
       'B201', 'Block B', 2, 1, 'Available', wardenA.warden_id,
       'B202', 'Block B', 2, 1, 'Available', wardenA.warden_id]
    );

    const [[roomA101]] = await connection.query(`SELECT room_id FROM ROOM WHERE room_number = ?`, ['A101']);
    const [[roomA102]] = await connection.query(`SELECT room_id FROM ROOM WHERE room_number = ?`, ['A102']);
    const [[roomB201]] = await connection.query(`SELECT room_id FROM ROOM WHERE room_number = ?`, ['B201']);
    const [[roomB202]] = await connection.query(`SELECT room_id FROM ROOM WHERE room_number = ?`, ['B202']);

    await connection.query(
      `INSERT INTO STUDENT
       (register_number, first_name, last_name, department, year_of_study, phone, parent_contact, password_hash, room_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?),
              (?, ?, ?, ?, ?, ?, ?, NULL, ?),
              (?, ?, ?, ?, ?, ?, ?, NULL, ?),
              (?, ?, ?, ?, ?, ?, ?, NULL, ?),
              (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      ['REG001', 'Aarav', 'Shah', 'CSE', 2, '9100000001', '9200000001', roomA101.room_id,
       'REG002', 'Diya', 'Patel', 'ECE', 3, '9100000002', '9200000002', roomA101.room_id,
       'REG003', 'Kabir', 'Singh', 'ME', 1, '9100000003', '9200000003', roomA102.room_id,
       'REG004', 'Meera', 'Nair', 'CSE', 4, '9100000004', '9200000004', roomB201.room_id,
       'REG005', 'Arjun', 'Rao', 'EEE', 2, '9100000005', '9200000005', roomB202.room_id]
    );

    const [[studentA]] = await connection.query(`SELECT student_id FROM STUDENT WHERE register_number = ?`, ['REG001']);
    const [[studentB]] = await connection.query(`SELECT student_id FROM STUDENT WHERE register_number = ?`, ['REG002']);
    const [[studentC]] = await connection.query(`SELECT student_id FROM STUDENT WHERE register_number = ?`, ['REG003']);

    await connection.query(
      `INSERT INTO COMPLAINT (student_id, warden_id, category, description, image_path, status, rating, rating_comments)
       VALUES (?, NULL, 'Water', 'Low water pressure in the bathroom', NULL, 'Pending', NULL, NULL),
              (?, ?, 'Room', 'Fan is making a loud noise', NULL, 'Resolved', 4, 'Repaired quickly')`,
      [studentA.student_id, studentB.student_id, wardenA.warden_id]
    );

    await connection.query(
      `INSERT INTO LEAVE_REQUEST
       (student_id, warden_id, reason, destination, departure_time, expected_return, status, remarks)
       VALUES (?, NULL, 'Family function', 'Chennai', '2026-12-01 18:00:00', '2026-12-03 20:00:00', 'Pending', NULL),
              (?, ?, 'Medical checkup', 'Coimbatore', '2026-11-25 09:00:00', '2026-11-25 18:00:00', 'Approved', 'Carry the required approval slip')`,
      [studentA.student_id, studentC.student_id, wardenA.warden_id]
    );

    await connection.query(
      `INSERT INTO FOOD_REVIEW
       (student_id, warden_id, meal_type, qr_code_reference, food_item, rating, comments, review_date)
       VALUES (?, ?, 'Lunch', 'seed-demo-lunch', 'Meals', 5, 'Good portion and taste', '2026-11-22')`,
      [studentC.student_id, wardenA.warden_id]
    );

    await connection.commit();
    console.log('Demo data seeded successfully.');
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

seed()
  .catch((error) => {
    console.error('Seed failed:', error.message);
    process.exit(1);
  })
  .finally(() => pool.end());
