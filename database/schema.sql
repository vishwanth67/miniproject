CREATE DATABASE IF NOT EXISTS `emp_test`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE `emp_test`;

CREATE TABLE IF NOT EXISTS ADMIN (
  admin_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  phone VARCHAR(10) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  PRIMARY KEY (admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS WARDEN (
  warden_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  phone VARCHAR(10) NOT NULL,
  password_hash VARCHAR(255) NULL,
  PRIMARY KEY (warden_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ROOM (
  room_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_number VARCHAR(20) NOT NULL UNIQUE,
  block VARCHAR(50) NOT NULL,
  capacity INT UNSIGNED NOT NULL,
  current_occupancy INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('Available','Full','Maintenance') NOT NULL DEFAULT 'Available',
  warden_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (room_id),
  CONSTRAINT fk_room_warden FOREIGN KEY (warden_id)
    REFERENCES WARDEN (warden_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS STUDENT (
  student_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  register_number VARCHAR(30) NOT NULL UNIQUE,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  department VARCHAR(100) NOT NULL,
  year_of_study TINYINT NOT NULL,
  phone VARCHAR(10) NOT NULL,
  parent_contact VARCHAR(10) NOT NULL,
  password_hash VARCHAR(255) NULL,
  room_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (student_id),
  CONSTRAINT chk_student_year CHECK (year_of_study BETWEEN 1 AND 4),
  CONSTRAINT fk_student_room FOREIGN KEY (room_id)
    REFERENCES ROOM (room_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ATTENDANCE (
  attendance_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  warden_id INT UNSIGNED NULL,
  attendance_date DATE NOT NULL,
  attendance_time TIME NOT NULL,
  qr_code_reference VARCHAR(100) NOT NULL,
  location_status ENUM('Inside block', 'Outside block', 'Present', 'Absent') NOT NULL,
  latitude DECIMAL(9,6) NOT NULL,
  longitude DECIMAL(9,6) NOT NULL,
  PRIMARY KEY (attendance_id),
  UNIQUE KEY uq_student_attendance_day (student_id, attendance_date),
  CONSTRAINT fk_attendance_student FOREIGN KEY (student_id)
    REFERENCES STUDENT (student_id),
  CONSTRAINT fk_attendance_warden FOREIGN KEY (warden_id)
    REFERENCES WARDEN (warden_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE ATTENDANCE
  MODIFY location_status ENUM('Inside block', 'Outside block', 'Present', 'Absent') NOT NULL;

UPDATE ATTENDANCE
SET location_status = CASE
  WHEN location_status = 'Inside block' THEN 'Present'
  ELSE 'Absent'
END;

ALTER TABLE ATTENDANCE
  MODIFY location_status ENUM('Present', 'Absent') NOT NULL;

CREATE TABLE IF NOT EXISTS COMPLAINT (
  complaint_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  warden_id INT UNSIGNED NULL,
  category ENUM('Room','Water','Electricity','Cleanliness','Food','Other') NOT NULL,
  description TEXT NOT NULL,
  image_path VARCHAR(255) NULL,
  status ENUM('Pending','In Progress','Resolved') NOT NULL DEFAULT 'Pending',
  rating TINYINT NULL,
  rating_comments TEXT NULL,
  PRIMARY KEY (complaint_id),
  CONSTRAINT chk_complaint_rating CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  CONSTRAINT fk_complaint_student FOREIGN KEY (student_id)
    REFERENCES STUDENT (student_id),
  CONSTRAINT fk_complaint_warden FOREIGN KEY (warden_id)
    REFERENCES WARDEN (warden_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS FOOD_REVIEW (
  review_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  warden_id INT UNSIGNED NULL,
  meal_type ENUM('Breakfast','Lunch','Dinner') NOT NULL,
  qr_code_reference VARCHAR(100) NOT NULL,
  food_item VARCHAR(100) NOT NULL,
  rating TINYINT NOT NULL,
  comments TEXT NULL,
  review_date DATE NOT NULL,
  PRIMARY KEY (review_id),
  CONSTRAINT chk_food_rating CHECK (rating BETWEEN 1 AND 5),
  UNIQUE KEY uq_student_meal_day (student_id, meal_type, review_date),
  CONSTRAINT fk_food_student FOREIGN KEY (student_id)
    REFERENCES STUDENT (student_id),
  CONSTRAINT fk_food_warden FOREIGN KEY (warden_id)
    REFERENCES WARDEN (warden_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS LEAVE_REQUEST (
  leave_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  warden_id INT UNSIGNED NULL,
  reason TEXT NOT NULL,
  destination VARCHAR(255) NOT NULL,
  departure_time DATETIME NOT NULL,
  expected_return DATETIME NOT NULL,
  status ENUM('Pending','Approved','Rejected') NOT NULL DEFAULT 'Pending',
  remarks TEXT NULL,
  PRIMARY KEY (leave_id),
  CONSTRAINT fk_leave_student FOREIGN KEY (student_id)
    REFERENCES STUDENT (student_id),
  CONSTRAINT fk_leave_warden FOREIGN KEY (warden_id)
    REFERENCES WARDEN (warden_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
