// Loads warden records and submits room, student, verification, and leave actions.
(() => {
  const sections = Array.from(document.querySelectorAll('.dashboard-section'));
  const pageMessage = document.getElementById('page-message');
  let rooms = [];

  function node(tag, className, text) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (text !== undefined) result.textContent = String(text);
    return result;
  }

  function message(text, isError = false) {
    pageMessage.textContent = text;
    pageMessage.dataset.kind = isError ? 'error' : 'success';
  }

  async function request(url, options) {
    try {
      return await HostelApi.request(url, options);
    } catch (error) {
      message(error.message, true);
      throw error;
    }
  }

  function openSection(id) {
    for (const section of sections) section.hidden = section.id !== id;
    for (const button of document.querySelectorAll('[data-section]')) {
      if (button.dataset.section === id) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    pageMessage.textContent = '';
    delete pageMessage.dataset.kind;
    document.getElementById(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function appendDefinitionList(card, rows) {
    const list = node('dl', 'record-details');
    for (const [label, value] of rows) {
      const wrapper = node('div');
      wrapper.append(node('dt', '', label), node('dd', '', value == null || value === '' ? '-' : value));
      list.append(wrapper);
    }
    card.append(list);
  }

  function addLabeledControl(form, labelText, name, value, options = {}) {
    const wrapper = node('div', 'field');
    const id = `${form.id}-${name}`;
    const label = node('label', '', labelText);
    label.htmlFor = id;
    let control;
    if (options.choices) {
      control = document.createElement('select');
      for (const choice of options.choices) {
        const option = document.createElement('option');
        option.value = choice.value;
        option.textContent = choice.label;
        control.append(option);
      }
    } else {
      control = document.createElement('input');
      control.type = options.type || 'text';
      if (options.max) control.maxLength = options.max;
      if (options.min !== undefined) control.min = String(options.min);
      if (options.maxNumber !== undefined) control.max = String(options.maxNumber);
    }
    control.id = id;
    control.name = name;
    control.value = value == null ? '' : String(value);
    control.required = options.required !== false;
    wrapper.append(label, control);
    form.append(wrapper);
    return control;
  }

  function showEmpty(container, text) {
    container.replaceChildren(node('p', 'muted', text));
  }

  function localDateString(date = new Date()) {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }

  async function loadProfile() {
    const { profile } = await request('/api/me');
    const name = profile.name || 'Warden';
    document.getElementById('welcome').textContent = `Welcome, ${name}`;
    const details = document.getElementById('profile-details');
    details.replaceChildren();
    appendDefinitionList(details, [
      ['Name', profile.name],
      ['Email', profile.email],
      ['Phone', profile.phone]
    ]);
  }

  async function loadRooms() {
    const { rooms: roomRows } = await request('/api/warden/rooms');
    rooms = roomRows;
    const container = document.getElementById('room-list');
    container.replaceChildren();
    if (!rooms.length) return showEmpty(container, 'No rooms found.');

    for (const room of rooms) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${room.block} - Room ${room.room_number}`));
      appendDefinitionList(card, [
        ['Occupancy', `${room.actual_occupancy}/${room.capacity}`],
        ['Status', room.status]
      ]);

      const form = node('form', 'edit-form');
      form.id = `edit-room-${room.room_id}`;
      addLabeledControl(form, 'Room number', 'room_number', room.room_number, { max: 10 });
      addLabeledControl(form, 'Block', 'block', room.block, { max: 30 });
      addLabeledControl(form, 'Capacity', 'capacity', room.capacity, { type: 'number', min: 1, maxNumber: 255 });
      addLabeledControl(form, 'Status', 'status', room.status, {
        choices: [
          { value: 'Available', label: 'Available' },
          { value: 'Maintenance', label: 'Maintenance' },
          { value: 'Full', label: 'Full' }
        ]
      });
      const save = node('button', 'primary-button', 'Save room');
      save.type = 'submit';
      form.append(save);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form).entries());
        values.capacity = Number(values.capacity);
        try {
          const result = await request(`/api/warden/rooms/${room.room_id}`, { method: 'PUT', body: values });
          message(result.message);
          await Promise.all([loadRooms(), loadStudents()]);
        } catch (error) { message(error.message, true); }
      });
      const remove = node('button', 'danger-button', 'Delete room');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        try {
          const result = await request(`/api/warden/rooms/${room.room_id}`, { method: 'DELETE' });
          message(result.message);
          await loadRooms();
        } catch (error) { message(error.message, true); }
      });
      card.append(form, remove);
      container.append(card);
    }
  }

  async function loadStudents() {
    const { students } = await request('/api/warden/students');
    const container = document.getElementById('student-list');
    container.replaceChildren();
    if (!students.length) return showEmpty(container, 'No students found.');

    for (const student of students) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${student.first_name} ${student.last_name} (${student.register_number})`));
      const form = node('form', 'edit-form');
      form.id = `edit-student-${student.student_id}`;
      addLabeledControl(form, 'First name', 'first_name', student.first_name, { max: 50 });
      addLabeledControl(form, 'Last name', 'last_name', student.last_name, { max: 50 });
      addLabeledControl(form, 'Department', 'department', student.department, { max: 60 });
      addLabeledControl(form, 'Year of study', 'year_of_study', student.year_of_study, {
        choices: [1, 2, 3, 4].map((year) => ({ value: year, label: String(year) }))
      });
      addLabeledControl(form, 'Phone', 'phone', student.phone, { type: 'tel', max: 10 });
      addLabeledControl(form, 'Parent contact', 'parent_contact', student.parent_contact, { type: 'tel', max: 10 });
      addLabeledControl(form, 'Room', 'room_id', student.room_id, {
        choices: rooms.map((room) => ({
          value: room.room_id,
          label: `${room.block} - ${room.room_number} (${room.status}, ${room.actual_occupancy}/${room.capacity})`
        }))
      });
      const save = node('button', 'primary-button', 'Save student');
      save.type = 'submit';
      form.append(save);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form).entries());
        values.year_of_study = Number(values.year_of_study);
        values.room_id = Number(values.room_id);
        try {
          const result = await request(`/api/warden/students/${student.student_id}`, { method: 'PUT', body: values });
          message(result.message);
          await Promise.all([loadRooms(), loadStudents()]);
        } catch (error) { message(error.message, true); }
      });

      const activityButton = node('button', 'secondary-button', 'View activity summary');
      activityButton.type = 'button';
      activityButton.addEventListener('click', async () => {
        const existing = card.querySelector('.activity-summary');
        if (existing) existing.remove();
        try {
          const activity = await request(`/api/warden/students/${student.student_id}/activity`);
          const summary = node('div', 'activity-summary');
          appendDefinitionList(summary, [
            ['Attendance records', activity.attendanceCount],
            ['Complaint statuses', activity.complaints.map((row) => `${row.status}: ${row.total}`).join(', ') || 'None'],
            ['Leave statuses', activity.leaves.map((row) => `${row.status}: ${row.total}`).join(', ') || 'None']
          ]);
          card.append(summary);
        } catch (error) { message(error.message, true); }
      });

      card.append(form, activityButton);
      container.append(card);
    }
  }

  async function loadAttendance(date) {
    const container = document.getElementById('attendance-list');
    container.replaceChildren();
    const { attendance } = await request(`/api/warden/attendance?date=${encodeURIComponent(date)}`);
    if (!attendance.length) return showEmpty(container, 'No attendance records for this date.');

    for (const record of attendance) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${record.first_name} ${record.last_name} (${record.register_number})`));
      appendDefinitionList(card, [
        ['Room / block', `${record.room_number} / ${record.block}`],
        ['Time', record.attendance_time],
        ['Location', record.location_status],
        ['Verified', record.warden_id ? 'Yes' : 'No']
      ]);
      if (!record.warden_id) {
        const button = node('button', 'primary-button', 'Verify attendance');
        button.type = 'button';
        button.addEventListener('click', async () => {
          try {
            const result = await request(`/api/warden/attendance/${record.attendance_id}/verify`, { method: 'PUT', body: {} });
            message(result.message);
            await loadAttendance(date);
          } catch (error) { message(error.message, true); }
        });
        card.append(button);
      }
      container.append(card);
    }
  }

  async function loadComplaints() {
    const container = document.getElementById('warden-complaint-list');
    container.replaceChildren();
    const { complaints } = await request('/api/warden/complaints');
    if (!complaints.length) return showEmpty(container, 'No complaints submitted.');

    for (const complaint of complaints) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${complaint.category} - ${complaint.first_name} ${complaint.last_name} (${complaint.register_number})`));
      appendDefinitionList(card, [
        ['Status', complaint.status],
        ['Description', complaint.description],
        ['Rating', complaint.rating || 'Not rated'],
        ['Rating comments', complaint.rating_comments]
      ]);
      if (typeof complaint.image_path === 'string' && complaint.image_path.startsWith('/uploads/')) {
        const link = node('a', '', 'View image');
        link.href = complaint.image_path;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        card.append(link);
      }
      if (complaint.status !== 'Resolved') {
        const form = node('form', 'inline-form');
        const choices = [
          { value: 'In Progress', label: 'In Progress' },
          { value: 'Resolved', label: 'Resolved' }
        ];
        addLabeledControl(form, 'Update status', 'status', complaint.status === 'Pending' ? 'In Progress' : complaint.status, { choices });
        const button = node('button', 'primary-button', 'Update complaint');
        button.type = 'submit';
        form.append(button);
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const status = new FormData(form).get('status');
          try {
            const result = await request(`/api/warden/complaints/${complaint.complaint_id}`, { method: 'PUT', body: { status } });
            message(result.message);
            await loadComplaints();
          } catch (error) { message(error.message, true); }
        });
        card.append(form);
      }
      container.append(card);
    }
  }

  async function loadRatings() {
    const container = document.getElementById('rating-list');
    container.replaceChildren();
    const { ratings } = await request('/api/warden/complaints/ratings');
    if (!ratings.length) return showEmpty(container, 'No complaint ratings yet.');
    for (const rating of ratings) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${rating.category} - ${rating.rating}/5`));
      appendDefinitionList(card, [
        ['Student', `${rating.first_name} ${rating.last_name} (${rating.register_number})`],
        ['Comments', rating.rating_comments]
      ]);
      container.append(card);
    }
  }

  async function loadFoodReviews() {
    const container = document.getElementById('warden-food-list');
    container.replaceChildren();
    const { reviews } = await request('/api/warden/food-reviews');
    if (!reviews.length) return showEmpty(container, 'No food reviews submitted.');
    for (const review of reviews) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${review.meal_type} - ${review.food_item}`));
      appendDefinitionList(card, [
        ['Student', `${review.first_name} ${review.last_name} (${review.register_number})`],
        ['Date', review.review_date],
        ['Rating', `${review.rating}/5`],
        ['Comments', review.comments],
        ['Verified', review.warden_id ? 'Yes' : 'No']
      ]);
      if (!review.warden_id) {
        const button = node('button', 'primary-button', 'Verify food review');
        button.type = 'button';
        button.addEventListener('click', async () => {
          try {
            const result = await request(`/api/warden/food-reviews/${review.review_id}/verify`, { method: 'PUT', body: {} });
            message(result.message);
            await loadFoodReviews();
          } catch (error) { message(error.message, true); }
        });
        card.append(button);
      }
      container.append(card);
    }
  }

  async function loadLeaves() {
    const container = document.getElementById('warden-leave-list');
    container.replaceChildren();
    const { leaves } = await request('/api/warden/leaves');
    if (!leaves.length) return showEmpty(container, 'No leave requests submitted.');
    for (const leave of leaves) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `Leave request - ${leave.status}`));
      appendDefinitionList(card, [
        ['Student', `${leave.first_name} ${leave.last_name} (${leave.register_number})`],
        ['Reason', leave.reason],
        ['Destination', leave.destination],
        ['Departure', leave.departure_time],
        ['Expected return', leave.expected_return],
        ['Remarks', leave.remarks]
      ]);
      if (leave.status === 'Pending') {
        const form = node('form', 'decision-form');
        const remarks = document.createElement('textarea');
        remarks.name = 'remarks';
        remarks.maxLength = 2000;
        remarks.rows = 2;
        remarks.setAttribute('aria-label', 'Optional remarks');
        const label = node('label', '', 'Remarks (optional)');
        label.append(remarks);
        const buttons = node('div', 'decision-buttons');
        for (const status of ['Approved', 'Rejected']) {
          const button = node('button', status === 'Rejected' ? 'danger-button' : 'primary-button', status);
          button.type = 'button';
          button.addEventListener('click', async () => {
            try {
              const result = await request(`/api/warden/leaves/${leave.leave_id}`, {
                method: 'PUT',
                body: { status, remarks: remarks.value }
              });
              message(result.message);
              await loadLeaves();
            } catch (error) { message(error.message, true); }
          });
          buttons.append(button);
        }
        form.append(label, buttons);
        card.append(form);
      }
      container.append(card);
    }
  }

  function appendPermanentQr(container, title, code, filename) {
    const card = node('article', 'record-card');
    card.append(node('h3', '', title));
    const image = document.createElement('img');
    image.src = code.qrCode;
    image.alt = `${title} QR code`;
    card.append(image);

    const download = node('a', 'primary-button', 'Download QR image');
    download.href = code.qrCode;
    download.download = filename;
    card.append(download);
    container.append(card);
  }

  async function loadPermanentQrs() {
    const container = document.getElementById('qr-result');
    const { baseUrl, attendance, food } = await request('/api/warden/qr/permanent');
    document.getElementById('qr-base-url').textContent = `QR codes point to: ${baseUrl}`;
    container.replaceChildren();
    appendPermanentQr(container, 'Hostel entrance - Attendance', attendance, 'hostel-attendance-qr.png');
    appendPermanentQr(container, 'Canteen - Food review', food, 'canteen-food-review-qr.png');
  }

  for (const button of document.querySelectorAll('[data-section]')) {
    button.addEventListener('click', () => openSection(button.dataset.section));
  }
  document.getElementById('logout').addEventListener('click', HostelApi.logout);

  document.getElementById('room-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton.disabled) return;
    const values = Object.fromEntries(new FormData(form).entries());
    values.capacity = Number(values.capacity);
    submitButton.disabled = true;
    try {
      const result = await request('/api/warden/rooms', { method: 'POST', body: values });
      form.reset();
      message(result.message);
      await loadRooms();
    } catch (error) {
      message(error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('attendance-date').value = localDateString();
  document.getElementById('attendance-filter').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await loadAttendance(new FormData(event.currentTarget).get('date'));
    } catch (error) { message(error.message, true); }
  });
  document.getElementById('refresh-complaints').addEventListener('click', () => {
    loadComplaints().catch((error) => message(error.message, true));
  });
  Promise.all([
    loadProfile(),
    loadPermanentQrs(),
    loadRooms().then(loadStudents),
    loadComplaints(),
    loadRatings(),
    loadFoodReviews(),
    loadLeaves(),
    loadAttendance(localDateString())
  ]).catch((error) => message(error.message, true));
})();
