// Polls the role-specific alert API and notifies without storing server-side alerts.
(() => {
  const alertArea = document.createElement('div');
  alertArea.id = 'alert-banner';
  alertArea.className = 'alert-banner';
  alertArea.hidden = true;
  alertArea.setAttribute('role', 'status');
  alertArea.setAttribute('aria-live', 'polite');
  document.querySelector('.dashboard')?.prepend(alertArea);

  const role = document.body.dataset.alertRole;
  const endpoint = role === 'warden' ? '/api/alerts/warden' : '/api/alerts/student';
  const snapshotKey = `hostel-alert-snapshot-${role}`;
  let previousSnapshot = null;
  let permissionPromise = null;

  try {
    const saved = localStorage.getItem(snapshotKey);
    if (saved) previousSnapshot = JSON.parse(saved);
  } catch (error) {
    localStorage.removeItem(snapshotKey);
  }

  function showBanner(text, isError = false) {
    alertArea.textContent = text;
    alertArea.dataset.kind = isError ? 'error' : 'notice';
    alertArea.hidden = false;
  }

  async function askForPermissionOnce() {
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    if (localStorage.getItem('hostelNotificationPermissionAsked') === 'true') return;
    localStorage.setItem('hostelNotificationPermissionAsked', 'true');
    permissionPromise = Notification.requestPermission();
    try {
      await permissionPromise;
    } catch (error) {
      showBanner('Browser notifications are unavailable; updates will appear here.', true);
    }
  }

  async function notify(title, body) {
    let permission = 'denied';
    if ('Notification' in window) {
      try {
        if (permissionPromise) await permissionPromise;
        permission = Notification.permission;
      } catch (error) {
        permission = 'denied';
      }
    }
    if (permission === 'granted') {
      try {
        new Notification(title, { body });
        return;
      } catch (error) {
        showBanner(body, true);
        return;
      }
    }
    showBanner(`${title}: ${body}`, true);
  }

  function wardenChanges(snapshot) {
    if (!previousSnapshot) return [];
    const labels = {
      pendingComplaints: 'pending complaints',
      pendingLeaves: 'pending leave requests',
      newFoodReviews: 'unverified food reviews'
    };
    return Object.keys(labels)
      .filter((key) => snapshot[key] > previousSnapshot[key])
      .map((key) => `${snapshot[key] - previousSnapshot[key]} new ${labels[key]}`);
  }

  function studentChanges(snapshot) {
    if (!previousSnapshot) return [];
    const notifications = [];
    for (const [type, records] of [['complaint', snapshot.complaints], ['leave request', snapshot.leaves]]) {
      const oldRecords = new Map((previousSnapshot[type === 'complaint' ? 'complaints' : 'leaves'] || [])
        .map((record) => [String(record.id), record.status]));
      for (const record of records) {
        const oldStatus = oldRecords.get(String(record.id));
        if (
          oldStatus !== undefined
          && oldStatus !== record.status
          && ['Resolved', 'Approved', 'Rejected'].includes(record.status)
        ) {
          notifications.push(`Your ${type} #${record.id} is now ${record.status}.`);
        }
      }
    }
    return notifications;
  }

  async function poll() {
    try {
      const response = await HostelApi.request(endpoint);
      const snapshot = role === 'warden'
        ? {
          pendingComplaints: Number(response.pendingComplaints),
          pendingLeaves: Number(response.pendingLeaves),
          newFoodReviews: Number(response.newFoodReviews)
        }
        : {
          complaints: response.complaints.map((item) => ({ id: item.complaint_id, status: item.status })),
          leaves: response.leaves.map((item) => ({ id: item.leave_id, status: item.status }))
        };
      const changes = role === 'warden' ? wardenChanges(snapshot) : studentChanges(snapshot);
      previousSnapshot = snapshot;
      localStorage.setItem(snapshotKey, JSON.stringify(snapshot));
      // A transient polling failure should not remain visible after the API recovers.
      if (alertArea.dataset.kind === 'error') {
        alertArea.textContent = '';
        delete alertArea.dataset.kind;
        alertArea.hidden = true;
      }
      for (const change of changes) await notify('Hostel update', change);
    } catch (error) {
      showBanner(`Could not check for updates: ${error.message}`, true);
    }
  }

  if (role !== 'warden' && role !== 'student') return;
  askForPermissionOnce();
  poll();
  window.setInterval(poll, 20000);
})();
