// Connects the student dashboard, QR scanner, and student API endpoints.
(() => {
  const sections = Array.from(document.querySelectorAll('.dashboard-section'));
  const pageMessage = document.getElementById('page-message');
  let scanner = null;
  let currentScannerType = '';
  let scannedFoodToken = '';

  function showMessage(element, text, isError = false) {
    element.textContent = text;
    element.dataset.kind = isError ? 'error' : 'success';
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function addProfileField(container, label, value) {
    const wrapper = element('div');
    wrapper.append(element('dt', '', label), element('dd', '', value == null ? '-' : value));
    container.append(wrapper);
  }

  function openSection(id) {
    for (const section of sections) section.hidden = section.id !== id;
    for (const button of document.querySelectorAll('[data-section]')) {
      if (button.dataset.section === id) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    document.getElementById(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function loadProfile() {
    const { profile, role } = await HostelApi.request('/api/me');
    const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || profile.name || 'Student';
    document.getElementById('welcome').textContent = `Welcome, ${name}`;
    const details = document.getElementById('profile-details');
    details.replaceChildren();
    if (role === 'student') {
      addProfileField(details, 'Name', name);
      addProfileField(details, 'Register number', profile.register_number);
      addProfileField(details, 'Department', profile.department);
      addProfileField(details, 'Year of study', profile.year_of_study);
      addProfileField(details, 'Phone', profile.phone);
      addProfileField(details, 'Parent contact', profile.parent_contact);
      addProfileField(details, 'Room', profile.room_number);
      addProfileField(details, 'Block', profile.block);
    }
  }

  async function stopScanner() {
    if (!scanner) return;
    const activeScanner = scanner;
    scanner = null;
    currentScannerType = '';
    try {
      await activeScanner.stop();
      activeScanner.clear();
    } catch (error) {
      console.error('Could not stop the QR scanner:', error.message);
    }
  }

  async function startScanner(type) {
    if (typeof Html5Qrcode === 'undefined') {
      showMessage(
        type === 'attendance'
          ? document.getElementById('attendance-message')
          : document.getElementById('food-scan-message'),
        'QR scanner library could not be loaded. Check your internet connection and reload.',
        true
      );
      return;
    }

    await stopScanner();
    const readerId = type === 'attendance' ? 'attendance-reader' : 'food-reader';
    const reader = document.getElementById(readerId);
    reader.hidden = false;
    const output = document.getElementById(
      type === 'attendance' ? 'attendance-message' : 'food-scan-message'
    );
    showMessage(output, 'Starting camera...');

    scanner = new Html5Qrcode(readerId);
    currentScannerType = type;
    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async (decodedText) => {
          if (!scanner || currentScannerType !== type) return;
          const token = decodedText;
          await stopScanner();
          reader.hidden = true;
          if (type === 'attendance') {
            await markAttendance(token);
          } else {
            showFoodReviewForm(token);
          }
        },
        () => {}
      );
      showMessage(output, 'Point your camera at the QR code.');
    } catch (error) {
      scanner = null;
      currentScannerType = '';
      reader.hidden = true;
      showMessage(output, `Could not start camera: ${error.message || 'Check camera permissions.'}`, true);
    }
  }

  function markAttendance(qrToken) {
    const output = document.getElementById('attendance-message');
    if (!navigator.geolocation) {
      showMessage(output, 'This browser does not support GPS location.', true);
      return;
    }

    showMessage(output, 'Getting your GPS location. Allow location access if prompted.');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const result = await HostelApi.request('/api/student/attendance', {
            method: 'POST',
            body: { qrToken, latitude: coords.latitude, longitude: coords.longitude }
          });
          showMessage(output, result.message);
        } catch (error) {
          showMessage(output, error.message, true);
        }
      },
      (error) => {
        const messages = {
          1: 'Location permission was denied. Allow location access and scan again.',
          2: 'Your location could not be determined. Check GPS and try again.',
          3: 'Location request timed out. Try again.'
        };
        showMessage(output, messages[error.code] || 'Unable to read your location.', true);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function showFoodReviewForm(token) {
    scannedFoodToken = token;
    document.getElementById('food-form').hidden = false;
    document.getElementById('food-form').reset();
    document.getElementById('food-meal').textContent =
      'QR scanned. The server will verify its meal and expiry when you submit.';
    showMessage(document.getElementById('food-scan-message'), 'QR scanned. Complete the review below.');
    document.getElementById('food-item').focus();
  }

  function addRecord(container, title, rows) {
    const card = element('article', 'record-card');
    card.append(element('h3', '', title));
    const list = element('dl', 'record-details');
    for (const [label, value] of rows) {
      const wrapper = element('div');
      wrapper.append(element('dt', '', label), element('dd', '', value == null || value === '' ? '-' : value));
      list.append(wrapper);
    }
    card.append(list);
    container.append(card);
    return card;
  }

  async function loadComplaints() {
    const container = document.getElementById('complaint-list');
    container.replaceChildren();
    const { complaints } = await HostelApi.request('/api/student/complaints');
    if (!complaints.length) {
      container.append(element('p', 'muted', 'No complaints submitted yet.'));
      return;
    }
    for (const complaint of complaints) {
      const card = addRecord(container, `${complaint.category} complaint`, [
        ['Status', complaint.status],
        ['Description', complaint.description],
        ['Rating', complaint.rating || 'Not rated'],
        ['Comments', complaint.rating_comments]
      ]);
      if (typeof complaint.image_path === 'string' && complaint.image_path.startsWith('/uploads/')) {
        const link = element('a', '', 'View attached image');
        link.href = complaint.image_path;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        card.append(link);
      }
      if (complaint.status === 'Resolved' && complaint.rating == null) {
        const ratingForm = element('form', 'rating-form');
        const label = element('label', '', 'Rate this resolved complaint');
        const select = document.createElement('select');
        select.name = 'rating';
        select.required = true;
        for (const [value, text] of [['', 'Choose rating'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']]) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = text;
          select.append(option);
        }
        const comments = document.createElement('textarea');
        comments.name = 'rating_comments';
        comments.maxLength = 2000;
        comments.rows = 2;
        comments.setAttribute('aria-label', 'Optional rating comments');
        const submit = element('button', 'primary-button', 'Submit rating');
        submit.type = 'submit';
        label.append(select);
        ratingForm.append(label, comments, submit);
        ratingForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          const formData = new FormData(ratingForm);
          try {
            const result = await HostelApi.request(
              `/api/student/complaints/${complaint.complaint_id}/rating`,
              {
                method: 'POST',
                body: {
                  rating: formData.get('rating'),
                  rating_comments: formData.get('rating_comments')
                }
              }
            );
            showMessage(pageMessage, result.message);
            await loadComplaints();
          } catch (error) {
            showMessage(pageMessage, error.message, true);
          }
        });
        card.append(ratingForm);
      }
    }
  }

  async function loadLeaves() {
    const container = document.getElementById('leave-list');
    container.replaceChildren();
    const { leaves } = await HostelApi.request('/api/student/leaves');
    if (!leaves.length) {
      container.append(element('p', 'muted', 'No leave requests submitted yet.'));
      return;
    }
    for (const leave of leaves) {
      addRecord(container, `Leave request - ${leave.status}`, [
        ['Reason', leave.reason],
        ['Destination', leave.destination],
        ['Departure', leave.departure_time],
        ['Expected return', leave.expected_return],
        ['Warden remarks', leave.remarks]
      ]);
    }
  }

  async function loadFoodReviews() {
    const container = document.getElementById('food-review-list');
    if (!container) return;
    container.replaceChildren();
    const { reviews } = await HostelApi.request('/api/student/food-reviews');
    if (!reviews.length) {
      container.append(element('p', 'muted', 'No food reviews submitted yet.'));
      return;
    }
    for (const review of reviews) {
      addRecord(container, `${review.meal_type} - ${review.food_item}`, [
        ['Date', review.review_date],
        ['Rating', review.rating],
        ['Comments', review.comments]
      ]);
    }
  }

  for (const button of document.querySelectorAll('[data-section]')) {
    button.addEventListener('click', () => openSection(button.dataset.section));
  }
  document.getElementById('logout').addEventListener('click', HostelApi.logout);
  document.getElementById('start-attendance-scan').addEventListener('click', () => startScanner('attendance'));
  document.getElementById('start-food-scan').addEventListener('click', () => startScanner('food'));
  document.getElementById('refresh-complaints').addEventListener('click', () => {
    loadComplaints().catch((error) => showMessage(pageMessage, error.message, true));
  });
  document.getElementById('refresh-leaves').addEventListener('click', () => {
    loadLeaves().catch((error) => showMessage(pageMessage, error.message, true));
  });

  document.getElementById('complaint-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    try {
      const result = await HostelApi.request('/api/student/complaints', {
        method: 'POST',
        body: formData
      });
      event.currentTarget.reset();
      showMessage(pageMessage, result.message);
      openSection('complaint-status-section');
      await loadComplaints();
    } catch (error) {
      showMessage(pageMessage, error.message, true);
    }
  });

  document.getElementById('food-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const result = await HostelApi.request('/api/student/food-reviews', {
        method: 'POST',
        body: { ...data, qrToken: scannedFoodToken }
      });
      event.currentTarget.reset();
      event.currentTarget.hidden = true;
      scannedFoodToken = '';
      showMessage(pageMessage, result.message);
      await loadFoodReviews();
    } catch (error) {
      showMessage(document.getElementById('food-scan-message'), error.message, true);
    }
  });

  document.getElementById('leave-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const result = await HostelApi.request('/api/student/leaves', { method: 'POST', body: data });
      event.currentTarget.reset();
      showMessage(pageMessage, result.message);
      openSection('leave-status-section');
      await loadLeaves();
    } catch (error) {
      showMessage(pageMessage, error.message, true);
    }
  });

  Promise.all([loadProfile(), loadComplaints(), loadLeaves(), loadFoodReviews()])
    .catch((error) => showMessage(pageMessage, error.message, true));

  window.addEventListener('beforeunload', () => {
    if (scanner && currentScannerType) scanner.stop();
  });
})();
