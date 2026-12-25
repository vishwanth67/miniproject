// Connects the student dashboard, QR scanner, and student API endpoints.
(() => {
  const sections = Array.from(document.querySelectorAll('.dashboard-section'));
  const pageMessage = document.getElementById('page-message');
  const qrCanvas = document.createElement('canvas');
  const qrCanvasContext = qrCanvas.getContext('2d', { willReadFrequently: true });
  let complaintsLoadId = 0;
  let attendanceLocationWatchId = null;
  const qrState = {
    attendance: { scanned: false, token: '' },
    food: { scanned: false, token: '', mealType: '' },
    activeScanner: null
  };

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
    stopQrScanner();
    for (const section of sections) section.hidden = section.id !== id;
    for (const button of document.querySelectorAll('[data-section]')) {
      if (button.dataset.section === id) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    pageMessage.textContent = '';
    delete pageMessage.dataset.kind;
    document.getElementById(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function stopQrScanner(feature) {
    const scanner = qrState.activeScanner;
    if (scanner && (!feature || scanner.feature === feature)) {
      window.clearTimeout(scanner.timer);
      for (const track of scanner.stream.getTracks()) track.stop();
      scanner.video.pause();
      scanner.video.srcObject = null;
      document.getElementById(`${scanner.feature}-scanner`).hidden = true;
      qrState.activeScanner = null;
    }
    if (feature) document.getElementById(`${feature}-scanner`).hidden = true;
  }

  function decodeQrValue(value, feature) {
    let url;
    try {
      url = new URL(value);
    } catch (error) {
      url = null;
    }

    if (url) {
      if (
        url.origin !== window.location.origin
        || url.pathname !== '/student/dashboard.html'
        || url.searchParams.get('feature') !== feature
      ) {
        throw new Error(`This QR code is not for ${feature === 'food' ? 'food reviews' : 'attendance'}.`);
      }
      return { token: '', mealType: '' };
    }

    const parts = value.split('.');
    if (parts.length !== 3 || !parts[1]) {
      throw new Error('This QR code is not recognized. Scan the QR displayed for this hostel feature.');
    }

    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(window.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
      const expectedType = feature === 'food' ? 'food' : 'attendance';
      if (payload.type !== expectedType) {
        throw new Error(`This QR code is not for ${feature === 'food' ? 'food reviews' : 'attendance'}.`);
      }
      if (feature === 'food' && !['Breakfast', 'Lunch', 'Dinner'].includes(payload.meal_type)) {
        throw new Error('This food QR code does not contain a valid meal.');
      }
      return { token: value, mealType: feature === 'food' ? payload.meal_type : '' };
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error('This QR code could not be read. Try scanning it again.');
      }
      throw error;
    }
  }

  function readQrCode(image, width, height) {
    if (typeof window.jsQR !== 'function') {
      throw new Error('The QR scanner could not load. Refresh the page and try again.');
    }
    if (!qrCanvasContext) {
      throw new Error('This browser could not initialize the QR scanner.');
    }
    if (!width || !height) return null;

    const scale = Math.min(1, 960 / width);
    const scaledWidth = Math.max(1, Math.floor(width * scale));
    const scaledHeight = Math.max(1, Math.floor(height * scale));
    qrCanvas.width = scaledWidth;
    qrCanvas.height = scaledHeight;
    qrCanvasContext.drawImage(image, 0, 0, scaledWidth, scaledHeight);
    const pixels = qrCanvasContext.getImageData(0, 0, scaledWidth, scaledHeight);
    return window.jsQR(pixels.data, scaledWidth, scaledHeight, { inversionAttempts: 'attemptBoth' });
  }

  async function acceptQrCode(feature, value) {
    const decoded = decodeQrValue(value.trim(), feature);
    stopQrScanner();

    if (feature === 'attendance') {
      qrState.attendance.scanned = true;
      qrState.attendance.token = decoded.token;
      document.getElementById('mark-attendance').disabled = false;
      showMessage(document.getElementById('attendance-scan-status'), 'Attendance QR scanned. Confirm below to share your location and check in.');
      return;
    }

    qrState.food.scanned = true;
    qrState.food.token = decoded.token;
    qrState.food.mealType = decoded.mealType;
    showMessage(
      document.getElementById('food-scan-status'),
      decoded.mealType ? `${decoded.mealType} QR scanned. Choose that meal to continue.` : 'Canteen QR scanned. Choose a meal to continue.'
    );
    await loadFoodReviewOptions();
  }

  async function startQrScanner(feature) {
    stopQrScanner();
    const scanner = document.getElementById(`${feature}-scanner`);
    const status = document.getElementById(`${feature}-scan-status`);
    const video = document.getElementById(`${feature}-video`);
    scanner.hidden = false;
    status.textContent = '';
    delete status.dataset.kind;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showMessage(status, 'Live camera scanning is unavailable here. Use the image picker below, or open this page over HTTPS to scan with your camera.', true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' } }
      });
      const active = { feature, stream, timer: 0, video };
      qrState.activeScanner = active;
      video.srcObject = stream;
      await video.play();

      showMessage(status, 'Point your camera at the hostel QR code.');

      const scanFrame = async () => {
        if (qrState.activeScanner !== active) return;
        try {
          const result = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
            ? readQrCode(video, video.videoWidth, video.videoHeight)
            : null;
          if (result) {
            try {
              await acceptQrCode(feature, result.data);
            } catch (error) {
              stopQrScanner();
              showMessage(status, error.message, true);
            }
            return;
          }
        } catch (error) {
          stopQrScanner();
          showMessage(status, `Could not read the camera image: ${error.message}`, true);
          return;
        }
        active.timer = window.setTimeout(scanFrame, 180);
      };
      scanFrame();
    } catch (error) {
      stopQrScanner();
      showMessage(status, `Could not start the camera: ${error.message}`, true);
    }
  }

  async function scanQrImage(feature, file) {
    if (!file) return;
    const status = document.getElementById(`${feature}-scan-status`);
    const imageUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('The selected image could not be opened.'));
        image.src = imageUrl;
      });
      const result = readQrCode(image, image.naturalWidth, image.naturalHeight);
      if (!result) {
        showMessage(status, 'No QR code was found in that image. Choose a clearer photo and try again.', true);
        return;
      }
      await acceptQrCode(feature, result.data);
    } catch (error) {
      showMessage(status, error.message || 'Could not scan that image.', true);
    } finally {
      URL.revokeObjectURL(imageUrl);
    }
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

  function markAttendance() {
    const output = document.getElementById('attendance-message');
    const button = document.getElementById('mark-attendance');
    if (!qrState.attendance.scanned) {
      showMessage(output, 'Scan the attendance QR code first.', true);
      return;
    }
    if (!navigator.geolocation) {
      showMessage(output, 'This browser does not support GPS location.', true);
      return;
    }

    button.disabled = true;
    showMessage(output, 'Getting your GPS location. Allow location access if prompted.');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const result = await HostelApi.request('/api/student/attendance', {
            method: 'POST',
            body: {
              latitude: coords.latitude,
              longitude: coords.longitude,
              qrToken: qrState.attendance.token || undefined
            }
          });
          showMessage(output, result.message);
          startAttendanceLocationTracking(output);
        } catch (error) {
          showMessage(output, error.message, true);
        } finally {
          button.disabled = false;
        }
      },
      (error) => {
        const messages = {
          1: 'Location permission was denied. Allow location access and scan again.',
          2: 'Your location could not be determined. Check GPS and try again.',
          3: 'Location request timed out. Try again.'
        };
        showMessage(output, messages[error.code] || 'Unable to read your location.', true);
        button.disabled = false;
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function startAttendanceLocationTracking(output) {
    if (!navigator.geolocation || attendanceLocationWatchId !== null) return;
    attendanceLocationWatchId = navigator.geolocation.watchPosition(
      async ({ coords }) => {
        try {
          const result = await HostelApi.request('/api/student/attendance/location', {
            method: 'POST',
            body: { latitude: coords.latitude, longitude: coords.longitude }
          });
          showMessage(output, result.lockedAfterCollegeHours
            ? `${result.status} - college ended at 4:15 PM (${result.distanceMeters} m from the MCA block center).`
            : result.status === 'Present'
              ? `Present - you are inside the MCA block range (${result.distanceMeters} m from center).`
              : `Absent - you are ${result.distanceMeters} m from the MCA block center.`);
        } catch (error) {
          showMessage(output, error.message, true);
        }
      },
      (error) => {
        showMessage(output, 'Location tracking stopped: ' + (error.message || 'unable to read GPS.'), true);
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 }
    );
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
    const loadId = ++complaintsLoadId;
    const { complaints } = await HostelApi.request('/api/student/complaints');
    if (loadId !== complaintsLoadId) return;
    container.replaceChildren();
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

  async function loadFoodReviewOptions() {
    const container = document.getElementById('food-meal-options');
    const dateLabel = document.getElementById('food-review-date');
    const options = await HostelApi.request('/api/student/food-review-options');
    const reviewedMeals = new Set(options.reviewedMeals);
    dateLabel.textContent = `Today's reviews - ${options.reviewDate} (hostel time: ${options.currentTime})`;
    container.replaceChildren();

    if (!qrState.food.scanned) {
      container.append(element('p', 'muted', "Scan the canteen QR above to see today's available meals."));
      return;
    }

    const availableMeals = qrState.food.mealType
      ? [qrState.food.mealType]
      : options.availableMeals;
    if (!availableMeals.length) {
      container.append(element('p', 'muted', 'Food reviews open with Breakfast at 7:30 AM.'));
      return;
    }

    for (const mealType of availableMeals) {
      const card = element('article', 'record-card');
      card.append(element('h3', '', mealType));
      const button = element(
        'button',
        reviewedMeals.has(mealType) ? 'secondary-button' : 'primary-button',
        reviewedMeals.has(mealType) ? 'Already reviewed today' : `Review ${mealType}`
      );
      button.type = 'button';
      button.disabled = reviewedMeals.has(mealType);
      button.addEventListener('click', () => {
        const form = document.getElementById('food-form');
        form.reset();
        document.getElementById('food-meal-type').value = mealType;
        document.getElementById('food-qr-token').value = qrState.food.token;
        document.getElementById('food-meal').textContent =
          `${mealType} review for ${options.reviewDate}. You can submit one review for this meal today.`;
        form.hidden = false;
        document.getElementById('food-item').focus();
      });
      card.append(button);
      container.append(card);
    }
  }

  for (const button of document.querySelectorAll('[data-section]')) {
    button.addEventListener('click', () => openSection(button.dataset.section));
  }
  document.getElementById('logout').addEventListener('click', HostelApi.logout);
  document.getElementById('attendance-scan-button').addEventListener('click', () => startQrScanner('attendance'));
  document.getElementById('food-scan-button').addEventListener('click', () => startQrScanner('food'));
  document.getElementById('attendance-scan-stop').addEventListener('click', () => stopQrScanner('attendance'));
  document.getElementById('food-scan-stop').addEventListener('click', () => stopQrScanner('food'));
  document.getElementById('attendance-qr-image').addEventListener('change', (event) => {
    scanQrImage('attendance', event.currentTarget.files[0]);
    event.currentTarget.value = '';
  });
  document.getElementById('food-qr-image').addEventListener('change', (event) => {
    scanQrImage('food', event.currentTarget.files[0]);
    event.currentTarget.value = '';
  });
  document.getElementById('mark-attendance').addEventListener('click', markAttendance);
  document.getElementById('cancel-food-review').addEventListener('click', () => {
    document.getElementById('food-form').reset();
    document.getElementById('food-form').hidden = true;
  });
  document.getElementById('refresh-complaints').addEventListener('click', () => {
    loadComplaints().catch((error) => showMessage(pageMessage, error.message, true));
  });
  document.getElementById('refresh-leaves').addEventListener('click', () => {
    loadLeaves().catch((error) => showMessage(pageMessage, error.message, true));
  });

  document.getElementById('complaint-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton.disabled) return;
    const formData = new FormData(form);
    submitButton.disabled = true;
    try {
      const result = await HostelApi.request('/api/student/complaints', {
        method: 'POST',
        body: formData
      });
      form.reset();
      openSection('complaint-status-section');
      showMessage(pageMessage, result.message);
      await loadComplaints();
    } catch (error) {
      showMessage(pageMessage, error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('food-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton.disabled) return;
    const data = Object.fromEntries(new FormData(form).entries());
    submitButton.disabled = true;
    try {
      const result = await HostelApi.request('/api/student/food-reviews', {
        method: 'POST',
        body: data
      });
      form.reset();
      form.hidden = true;
      showMessage(pageMessage, result.message);
      await Promise.all([loadFoodReviewOptions(), loadFoodReviews()]);
    } catch (error) {
      showMessage(pageMessage, error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('leave-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton.disabled) return;
    const data = Object.fromEntries(new FormData(form).entries());
    submitButton.disabled = true;
    try {
      const result = await HostelApi.request('/api/student/leaves', { method: 'POST', body: data });
      form.reset();
      openSection('leave-status-section');
      showMessage(pageMessage, result.message);
      await loadLeaves();
    } catch (error) {
      showMessage(pageMessage, error.message, true);
    } finally {
      submitButton.disabled = false;
    }
  });

  const requestedFeature = new URLSearchParams(window.location.search).get('feature');
  if (requestedFeature === 'attendance') {
    qrState.attendance.scanned = true;
    document.getElementById('mark-attendance').disabled = false;
    showMessage(document.getElementById('attendance-scan-status'), 'Attendance QR opened. Confirm below to share your location and check in.');
    openSection('attendance-section');
  }
  if (requestedFeature === 'food') {
    qrState.food.scanned = true;
    showMessage(document.getElementById('food-scan-status'), 'Canteen QR opened. Choose an available meal below.');
    openSection('food-section');
  }

  Promise.all([loadProfile(), loadComplaints(), loadLeaves(), loadFoodReviews(), loadFoodReviewOptions()])
    .catch((error) => showMessage(pageMessage, error.message, true));

  window.setInterval(() => {
    loadFoodReviewOptions().catch((error) => showMessage(pageMessage, error.message, true));
  }, 60000);
})();
