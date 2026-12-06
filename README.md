# Smart Hostel Management System

A college-project hostel portal for Admin, Warden, and Student roles. The backend uses Express and MySQL; the frontend is plain HTML, CSS, and JavaScript.

## Requirements and setup

1. Install Node.js LTS and MySQL Server.
2. From the project folder, copy `.env.example` to `.env`.
3. Set `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `JWT_SECRET` in `.env`. Use a long random JWT secret and keep `.env` private. Set `APP_BASE_URL` to an address students' phones can open before downloading printable QR codes; leave it blank to use the address used to open the warden dashboard.
4. Install dependencies with `npm install`.
5. If starting with an empty database, create the schema with `npm run db:schema`.
6. If starting with an empty database, load demo records with `npm run db:seed`.
7. Start the server with `npm start`; for development with Node's watch mode, use `npm run dev`.
8. Open `http://localhost:3000`. Check `http://localhost:3000/api/health` for server/database status.

The current local configuration targets `emp_test`. The schema and seed scripts are intended for an empty database; do not run them against data you want to preserve. The seed script creates an admin with demo credentials `admin@hostel.edu` / `Admin@123`, two unregistered wardens, four rooms, five unregistered students, and sample activity. Change demo credentials before any non-local use.

## Roles and registration

- **Admin:** Signs in with email and password. Admin registration is disabled.
- **Warden:** The admin must first add a warden record. The warden registers with the listed email and phone.
- **Student:** The admin must first add a student record and assign a room. The student registers with the listed register number and phone.

Passwords are hashed with bcrypt. Successful login returns a two-hour bearer JWT. Protected routes use role checks; logout clears the client-side token.

## Features

### Admin

- Add, edit, and delete wardens. A warden's password remains unset until registration; a warden with room assignments or verification history cannot be deleted.
- Add, edit, and delete students. Student creation requires an available room. Deleting a student also deletes that student's attendance, complaints, food reviews, and leave requests.
- Read-only attendance, complaint, food-review, and leave monitoring, with filters where applicable.
- View admin profile.

### Warden

- Create, edit, and delete rooms; view current occupancy.
- Edit any student's details and move students between rooms. Full and Maintenance rooms cannot accept students. Occupancy and room status are recalculated on a move.
- Review student activity summaries.
- Download permanent attendance and food-review QR codes for printing and posting at the hostel entrance and canteen.
- Review and verify attendance and food reviews, update complaints, view complaint ratings, and approve or reject pending leave requests.

### Student

- Scan the permanent entrance QR, mark attendance, and share GPS location. Attendance is limited to once per day.
- Submit complaints with an optional image, view complaint status, and rate a complaint once after it is resolved.
- Scan the permanent canteen QR and review each unlocked meal once per day. Breakfast unlocks at 7:30 AM, lunch at 12:30 PM, and dinner at 7:30 PM; earlier meals stay available until the day resets. Times use the MySQL server clock.
- Submit leave requests and view complaint/leave statuses.

### Alerts

Warden and student dashboards poll their alert endpoint every 20 seconds. Browser notifications are requested once per browser profile; an in-page banner is used when browser notifications are unavailable or denied. Alert state is compared client-side; there is no notification table or WebSocket service.

## Database and campus configuration

The SQL uses parameterized values for queries. The application is configured through `.env`; uploads are stored under `uploads/`, which is git-ignored.

Update the sample coordinates and block names in `config/blocks.js` to match the real campus before using attendance location verification. The GPS check allows the configured radius (100 m by default). Location access requires HTTPS on phones; `localhost` is allowed for local demos. Do not print QR codes pointing to `localhost` for phones, because that address refers to each phone itself. Use a phone-reachable HTTPS domain for a real deployment.

## Final manual testing checklist

1. Start MySQL and the Express server; confirm `/api/health` reports `status: ok`.
2. Log in as the seeded admin. Confirm that admin registration is rejected.
3. Add a warden and student, then register each with the matching email/register number and phone.
4. Try registering an identifier/phone not on the hostel list; confirm it is rejected.
5. Move a student into a room with space; confirm occupancy updates. Confirm a Full or Maintenance room rejects the move.
6. Log in as a warden and download the permanent entrance and canteen QR images. Confirm their links use the configured `APP_BASE_URL`.
7. On a phone using HTTPS, scan the entrance QR from inside the configured block; allow GPS access. Confirm an outside-block attempt and a second attendance on the same day are rejected.
8. Test food review availability before and at each unlock time (7:30 AM, 12:30 PM, and 7:30 PM). Confirm earlier meals remain available, duplicate reviews are rejected, and options reset on the next date.
9. Submit a complaint with and without an image; verify non-image files and images over 2 MB are rejected. Resolve a complaint as a warden, rate it as the student, and confirm a second rating is rejected.
10. Submit a food review; verify another review for the same meal that day is rejected. Verify the review as a warden.
11. Submit a leave request with return after departure. Approve or reject it as a warden; confirm a decided request cannot be changed.
12. Confirm an admin can filter monitoring lists but cannot use warden-only actions. Confirm a student receives `403` on warden/admin APIs.
13. Allow notifications, then test in-page alert fallback with browser notifications denied. Confirm student status changes and increases in warden alert counts are noticed on the next poll.
14. Log out and confirm the token is cleared and protected pages redirect after a `401`.

## Screenshots to take for a project review

- Role chooser and Student/Warden/Admin login/register forms.
- Admin warden management and student management forms.
- Admin monitoring filters and results.
- Warden room list with occupancy, student activity, and attendance list.
- Warden's permanent printable entrance and canteen QR codes.
- Student complaint and status list, including resolved complaint rating.
- Student attendance and scheduled food review screens opened from the printed QR codes.
- Student leave status and the in-page/browser notification alert.
