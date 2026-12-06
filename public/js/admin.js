// Renders admin tools and submits staff/student management and monitoring requests.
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

  function showMessage(text, isError = false) {
    pageMessage.textContent = text;
    pageMessage.dataset.kind = isError ? 'error' : 'success';
  }

  async function request(url, options) {
    try {
      return await HostelApi.request(url, options);
    } catch (error) {
      showMessage(error.message, true);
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

  function appendRows(card, rows) {
    const list = node('dl', 'record-details');
    for (const [label, value] of rows) {
      const wrapper = node('div');
      wrapper.append(node('dt', '', label), node('dd', '', value == null || value === '' ? '-' : value));
      list.append(wrapper);
    }
    card.append(list);
  }

  function labeledControl(form, labelText, name, value, options = {}) {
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
      if (options.maxLength) control.maxLength = options.maxLength;
      if (options.pattern) control.pattern = options.pattern;
    }
    control.id = id;
    control.name = name;
    control.value = value == null ? '' : String(value);
    control.required = options.required !== false;
    wrapper.append(label, control);
    form.append(wrapper);
    return control;
  }

  function empty(container, text) {
    container.replaceChildren(node('p', 'muted', text));
  }

  async function loadProfile() {
    const { profile } = await request('/api/me');
    document.getElementById('welcome').textContent = `Welcome, ${profile.name || 'Admin'}`;
    const details = document.getElementById('profile-details');
    details.replaceChildren();
    appendRows(details, [['Name', profile.name], ['Email', profile.email], ['Phone', profile.phone]]);
  }

  async function loadRooms() {
    const { rooms: roomRows } = await request('/api/warden/rooms');
    rooms = roomRows;
    const roomSelect = document.getElementById('student-room');
    roomSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose an available room';
    roomSelect.append(placeholder);
    for (const room of rooms) {
      if (room.status !== 'Available' || Number(room.actual_occupancy) >= Number(room.capacity)) continue;
      const option = document.createElement('option');
      option.value = room.room_id;
      option.textContent = `${room.block} - ${room.room_number} (${room.actual_occupancy}/${room.capacity})`;
      roomSelect.append(option);
    }
  }

  async function loadWardens() {
    const container = document.getElementById('warden-list');
    container.replaceChildren();
    const { wardens } = await request('/api/admin/wardens');
    if (!wardens.length) return empty(container, 'No wardens listed.');

    for (const warden of wardens) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', warden.name));
      const form = node('form', 'edit-form');
      form.id = `edit-warden-${warden.warden_id}`;
      labeledControl(form, 'Name', 'name', warden.name, { maxLength: 100 });
      labeledControl(form, 'Email', 'email', warden.email, { type: 'email', maxLength: 120 });
      labeledControl(form, 'Phone', 'phone', warden.phone, { type: 'tel', maxLength: 10, pattern: '[0-9]{10}' });
      const save = node('button', 'primary-button', 'Save warden');
      save.type = 'submit';
      form.append(save);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form).entries());
        try {
          const result = await request(`/api/admin/wardens/${warden.warden_id}`, { method: 'PUT', body: values });
          showMessage(result.message);
          await loadWardens();
        } catch (error) { showMessage(error.message, true); }
      });
      const remove = node('button', 'danger-button', 'Delete warden');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        try {
          const result = await request(`/api/admin/wardens/${warden.warden_id}`, { method: 'DELETE' });
          showMessage(result.message);
          await loadWardens();
        } catch (error) { showMessage(error.message, true); }
      });
      appendRows(card, [['Email', warden.email], ['Phone', warden.phone], ['Registered', warden.registered ? 'Yes' : 'No']]);
      card.append(form, remove);
      container.append(card);
    }
  }

  async function loadStudents() {
    const container = document.getElementById('student-list');
    container.replaceChildren();
    const { students } = await request('/api/admin/students');
    if (!students.length) return empty(container, 'No students listed.');

    for (const student of students) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${student.first_name} ${student.last_name} (${student.register_number})`));
      appendRows(card, [
        ['Department / year', `${student.department} / ${student.year_of_study}`],
        ['Phone', student.phone],
        ['Room / block', `${student.room_number} / ${student.block}`],
        ['Registered', student.registered ? 'Yes' : 'No']
      ]);
      const form = node('form', 'edit-form');
      form.id = `edit-admin-student-${student.student_id}`;
      labeledControl(form, 'Register number', 'register_number', student.register_number, { maxLength: 20 });
      labeledControl(form, 'First name', 'first_name', student.first_name, { maxLength: 50 });
      labeledControl(form, 'Last name', 'last_name', student.last_name, { maxLength: 50 });
      labeledControl(form, 'Department', 'department', student.department, { maxLength: 60 });
      labeledControl(form, 'Year', 'year_of_study', student.year_of_study, {
        choices: [1, 2, 3, 4].map((year) => ({ value: year, label: String(year) }))
      });
      labeledControl(form, 'Phone', 'phone', student.phone, { type: 'tel', maxLength: 10, pattern: '[0-9]{10}' });
      labeledControl(form, 'Parent contact', 'parent_contact', student.parent_contact, { type: 'tel', maxLength: 10, pattern: '[0-9]{10}' });
      labeledControl(form, 'Room', 'room_id', student.room_id, {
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
          const result = await request(`/api/admin/students/${student.student_id}`, { method: 'PUT', body: values });
          showMessage(result.message);
          await Promise.all([loadRooms(), loadStudents()]);
        } catch (error) { showMessage(error.message, true); }
      });
      const remove = node('button', 'danger-button', 'Delete student and records');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (!window.confirm('Delete this student and their attendance, complaints, food reviews, and leave requests? This cannot be undone.')) return;
        try {
          const result = await request(`/api/admin/students/${student.student_id}`, { method: 'DELETE' });
          showMessage(result.message);
          await Promise.all([loadRooms(), loadStudents()]);
        } catch (error) { showMessage(error.message, true); }
      });
      card.append(form, remove);
      container.append(card);
    }
  }

  async function loadAttendance(date) {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    const container = document.getElementById('attendance-list');
    container.replaceChildren();
    const { attendance } = await request(`/api/admin/attendance${query}`);
    if (!attendance.length) return empty(container, 'No attendance records found.');
    for (const record of attendance) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${record.first_name} ${record.last_name} (${record.register_number})`));
      appendRows(card, [
        ['Date / time', `${record.attendance_date} ${record.attendance_time}`],
        ['Room / block', `${record.room_number} / ${record.block}`],
        ['Location status', record.location_status],
        ['Verified', record.warden_id ? 'Yes' : 'No']
      ]);
      container.append(card);
    }
  }

  async function loadComplaints(filters = {}) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.category) params.set('category', filters.category);
    const container = document.getElementById('admin-complaint-list');
    container.replaceChildren();
    const query = params.toString();
    const { complaints } = await request(`/api/admin/complaints${query ? `?${query}` : ''}`);
    const resultCount = document.getElementById('complaint-result-count');
    resultCount.textContent = `${complaints.length} complaint${complaints.length === 1 ? '' : 's'} found${query ? ' for the selected filters' : ''}.`;
    if (!complaints.length) return empty(container, 'No complaints found.');
    for (const complaint of complaints) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${complaint.category} - ${complaint.first_name} ${complaint.last_name} (${complaint.register_number})`));
      appendRows(card, [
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
      container.append(card);
    }
  }

  async function loadFoodReviews(filters = {}) {
    const params = new URLSearchParams();
    if (filters.meal_type) params.set('meal_type', filters.meal_type);
    if (filters.date) params.set('date', filters.date);
    const container = document.getElementById('admin-food-list');
    container.replaceChildren();
    const query = params.toString();
    const { reviews } = await request(`/api/admin/food-reviews${query ? `?${query}` : ''}`);
    if (!reviews.length) return empty(container, 'No food reviews found.');
    for (const review of reviews) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `${review.meal_type} - ${review.food_item}`));
      appendRows(card, [
        ['Student', `${review.first_name} ${review.last_name} (${review.register_number})`],
        ['Date', review.review_date],
        ['Rating', `${review.rating}/5`],
        ['Comments', review.comments],
        ['Verified', review.warden_id ? 'Yes' : 'No']
      ]);
      container.append(card);
    }
  }

  async function loadLeaves(status = '') {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const container = document.getElementById('admin-leave-list');
    container.replaceChildren();
    const { leaves } = await request(`/api/admin/leaves${query}`);
    const resultCount = document.getElementById('leave-result-count');
    resultCount.textContent = `${leaves.length} leave request${leaves.length === 1 ? '' : 's'} found${status ? ` with status ${status}` : ''}.`;
    if (!leaves.length) return empty(container, 'No leave requests found.');
    for (const leave of leaves) {
      const card = node('article', 'record-card');
      card.append(node('h3', '', `Leave request - ${leave.status}`));
      appendRows(card, [
        ['Student', `${leave.first_name} ${leave.last_name} (${leave.register_number})`],
        ['Reason', leave.reason],
        ['Destination', leave.destination],
        ['Departure', leave.departure_time],
        ['Expected return', leave.expected_return],
        ['Remarks', leave.remarks]
      ]);
      container.append(card);
    }
  }

  for (const button of document.querySelectorAll('[data-section]')) {
    button.addEventListener('click', () => openSection(button.dataset.section));
  }
  document.getElementById('logout').addEventListener('click', HostelApi.logout);

  document.getElementById('add-warden-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton.disabled) return;
    const values = Object.fromEntries(new FormData(form).entries());
    submitButton.disabled = true;
    try {
      const result = await request('/api/admin/wardens', { method: 'POST', body: values });
      form.reset();
      showMessage(result.message);
      await loadWardens();
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('add-student-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton.disabled) return;
    const values = Object.fromEntries(new FormData(form).entries());
    values.year_of_study = Number(values.year_of_study);
    values.room_id = Number(values.room_id);
    submitButton.disabled = true;
    try {
      const result = await request('/api/admin/students', { method: 'POST', body: values });
      form.reset();
      showMessage(result.message);
      await Promise.all([loadRooms(), loadStudents()]);
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('attendance-filter').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await loadAttendance(new FormData(event.currentTarget).get('date'));
    } catch (error) { showMessage(error.message, true); }
  });
  document.getElementById('all-attendance').addEventListener('click', () => {
    document.getElementById('attendance-date').value = '';
    loadAttendance().catch((error) => showMessage(error.message, true));
  });
  document.getElementById('complaint-filter').addEventListener('submit', (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    loadComplaints(values).catch((error) => showMessage(error.message, true));
  });
  document.getElementById('complaint-filter').addEventListener('change', (event) => {
    if (event.target.matches('select')) {
      const values = Object.fromEntries(new FormData(event.currentTarget).entries());
      loadComplaints(values).catch((error) => showMessage(error.message, true));
    }
  });
  document.getElementById('food-filter').addEventListener('submit', (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    loadFoodReviews(values).catch((error) => showMessage(error.message, true));
  });
  document.getElementById('leave-filter').addEventListener('submit', (event) => {
    event.preventDefault();
    loadLeaves(new FormData(event.currentTarget).get('status')).catch((error) => showMessage(error.message, true));
  });
  document.getElementById('leave-status-filter').addEventListener('change', (event) => {
    loadLeaves(event.currentTarget.value).catch((error) => showMessage(error.message, true));
  });

  Promise.all([
    loadProfile(),
    loadRooms().then(loadStudents),
    loadWardens(),
    loadAttendance(),
    loadComplaints(),
    loadFoodReviews(),
    loadLeaves()
  ]).catch((error) => showMessage(error.message, true));
})();
