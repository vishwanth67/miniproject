// Renders role-specific forms and connects them to the authentication API.
(() => {
  const panel = document.getElementById('auth-panel');
  const form = document.getElementById('auth-form');
  const fieldsContainer = document.getElementById('fields');
  const message = document.getElementById('message');
  const heading = document.getElementById('form-heading');
  const help = document.getElementById('auth-help');
  const submitButton = document.getElementById('submit-button');
  const modeControls = document.getElementById('mode-controls');
  const forgotButton = document.getElementById('forgot-button');
  const roleSelection = document.getElementById('role-selection');
  const roleButtons = Array.from(document.querySelectorAll('[data-role]'));
  const redirectKey = 'hostelRedirectAfterLogin';

  let selectedRole = '';
  let mode = 'login';

  function getStudentRedirectPath() {
    const savedPath = localStorage.getItem(redirectKey);
    if (!savedPath) return '';

    try {
      const target = new URL(savedPath, window.location.origin);
      const feature = target.searchParams.get('feature');
      if (
        target.origin === window.location.origin
        && target.pathname === '/student/dashboard.html'
        && ['attendance', 'food'].includes(feature)
      ) {
        return `${target.pathname}${target.search}${target.hash}`;
      }
    } catch (error) {
      localStorage.removeItem(redirectKey);
      return '';
    }

    localStorage.removeItem(redirectKey);
    return '';
  }

  const input = (name, label, type = 'text', options = {}) => ({
    name, label, type, ...options
  });

  function getFields() {
    const identifier = selectedRole === 'student'
      ? input('identifier', 'Register number')
      : input('identifier', 'Email address', 'email', { autocomplete: 'username' });

    if (mode === 'forgot') {
      return [
        identifier,
        input('phone', 'Registered phone number', 'tel', {
          autocomplete: 'tel', inputmode: 'numeric', maxlength: 10
        }),
        input('newPassword', 'New password', 'password', { autocomplete: 'new-password' }),
        input('confirmPassword', 'Confirm new password', 'password', { autocomplete: 'new-password' })
      ];
    }

    if (mode === 'login') {
      return [
        identifier,
        input('password', 'Password', 'password', { autocomplete: 'current-password' })
      ];
    }

    if (selectedRole === 'student') {
      return [
        input('first_name', 'First name'),
        input('last_name', 'Last name'),
        input('register_number', 'Register number'),
        input('department', 'Department'),
        input('year_of_study', 'Year of study', 'select', {
          choices: [['', 'Choose year'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']]
        }),
        input('phone', 'Phone number', 'tel', { inputmode: 'numeric', maxlength: 10 }),
        input('parent_contact', 'Parent contact', 'tel', { inputmode: 'numeric', maxlength: 10 }),
        input('password', 'Password', 'password', { autocomplete: 'new-password' }),
        input('confirmPassword', 'Confirm password', 'password', { autocomplete: 'new-password' })
      ];
    }

    return [
      input('name', 'Full name'),
      input('email', 'Email address', 'email', { autocomplete: 'email' }),
      input('phone', 'Phone number', 'tel', { inputmode: 'numeric', maxlength: 10 }),
      input('password', 'Password', 'password', { autocomplete: 'new-password' }),
      input('confirmPassword', 'Confirm password', 'password', { autocomplete: 'new-password' })
    ];
  }

  function renderFields() {
    fieldsContainer.replaceChildren();
    for (const field of getFields()) {
      const wrapper = document.createElement('div');
      wrapper.className = 'field';

      const label = document.createElement('label');
      label.htmlFor = `field-${field.name}`;
      label.textContent = field.label;

      let control;
      if (field.type === 'select') {
        control = document.createElement('select');
        for (const [value, text] of field.choices) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = text;
          control.append(option);
        }
      } else {
        control = document.createElement('input');
        control.type = field.type;
        if (field.type === 'password') control.minLength = 6;
        if (field.type === 'email') control.autocomplete = field.autocomplete;
        if (field.type !== 'email' && field.autocomplete) control.autocomplete = field.autocomplete;
        if (field.inputmode) control.inputMode = field.inputmode;
        if (field.maxlength) control.maxLength = field.maxlength;
      }
      control.id = `field-${field.name}`;
      control.name = field.name;
      control.required = true;

      const error = document.createElement('span');
      error.className = 'error-text';
      error.id = `error-${field.name}`;
      error.setAttribute('aria-live', 'polite');
      control.setAttribute('aria-describedby', error.id);

      wrapper.append(label, control, error);
      fieldsContainer.append(wrapper);
    }
  }

  function showMessage(text, kind = '') {
    message.textContent = text;
    message.dataset.kind = kind;
  }

  function validateForm() {
    let firstInvalid = null;
    const controls = Array.from(form.querySelectorAll('input, select'));
    for (const control of controls) {
      const error = document.getElementById(`error-${control.name}`);
      let text = '';
      if (!control.value.trim()) {
        text = 'This field is required.';
      } else if (control.type === 'email' && !control.validity.valid) {
        text = 'Enter a valid email address.';
      } else if (control.type === 'password' && control.value.length < 6) {
        text = 'Password must be at least 6 characters.';
      } else if (control.type === 'tel' && !/^\d{10}$/.test(control.value)) {
        text = 'Enter exactly 10 digits.';
      }

      error.textContent = text;
      control.setAttribute('aria-invalid', String(Boolean(text)));
      if (text && !firstInvalid) firstInvalid = control;
    }

    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;
  }

  function setMode(nextMode) {
    mode = nextMode;
    modeControls.hidden = selectedRole === 'admin' || mode === 'forgot';
    forgotButton.hidden = mode === 'register';
    forgotButton.textContent = mode === 'forgot' ? 'Back to log in' : 'Forgot password?';
    heading.textContent = mode === 'forgot'
      ? 'Reset your password'
      : `${selectedRole[0].toUpperCase()}${selectedRole.slice(1)} ${mode === 'login' ? 'log in' : 'registration'}`;
    help.textContent = mode === 'forgot'
      ? 'Enter the account details used at registration to set a new password.'
      : mode === 'register' && selectedRole === 'student'
        ? 'Register using the details already added by your hostel admin. After registration, sign in with your register number and password.'
        : mode === 'register'
          ? 'Your warden record must be added by an admin first. Register with the same name, email, and phone, then sign in with your email and password.'
          : selectedRole === 'admin'
            ? 'Use the administrator email and password provided for this hostel.'
            : selectedRole === 'student'
              ? 'Use your register number and password. If this is your first visit, choose Register and use the details on your hostel record.'
              : 'Use the email and password you created during warden registration.';
    submitButton.textContent = mode === 'login' ? 'Log in' : mode === 'register' ? 'Register' : 'Reset password';
    renderFields();
    showMessage('');

    document.getElementById('login-mode').setAttribute('aria-pressed', String(mode === 'login'));
    document.getElementById('register-mode').setAttribute('aria-pressed', String(mode === 'register'));
  }

  function selectRole(role) {
    selectedRole = role;
    document.body.dataset.authRole = role;
    for (const button of roleButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.role === role));
    }
    roleSelection.hidden = true;
    panel.hidden = false;
    panel.classList.add('auth-role-enter');
    form.hidden = false;
    modeControls.hidden = false;
    document.getElementById('register-mode').hidden = role === 'admin';
    setMode('login');
    document.getElementById('field-identifier').focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 52rem)').matches) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  for (const button of roleButtons) {
    button.addEventListener('click', () => selectRole(button.dataset.role));
  }

  document.getElementById('login-mode').addEventListener('click', () => setMode('login'));
  document.getElementById('register-mode').addEventListener('click', () => {
    if (selectedRole !== 'admin') setMode('register');
  });
  document.getElementById('back-button').addEventListener('click', () => {
    panel.hidden = true;
    panel.classList.remove('auth-role-enter');
    roleSelection.hidden = false;
    const previousRole = selectedRole;
    selectedRole = '';
    delete document.body.dataset.authRole;
    localStorage.removeItem(redirectKey);
    for (const button of roleButtons) button.setAttribute('aria-pressed', 'false');
    showMessage('');
    roleButtons.find((button) => button.dataset.role === previousRole).focus();
  });
  forgotButton.addEventListener('click', () => {
    setMode(mode === 'forgot' ? 'login' : 'forgot');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showMessage('');
    for (const error of fieldsContainer.querySelectorAll('.error-text')) error.textContent = '';
    if (!validateForm()) return;

    const data = Object.fromEntries(new FormData(form).entries());
    const passwords = mode === 'register' || mode === 'forgot';
    if (passwords && data.password !== data.confirmPassword && mode === 'register') {
      document.getElementById('error-confirmPassword').textContent = 'Passwords do not match.';
      document.getElementById('field-confirmPassword').focus();
      return;
    }
    if (mode === 'forgot' && data.newPassword !== data.confirmPassword) {
      document.getElementById('error-confirmPassword').textContent = 'Passwords do not match.';
      document.getElementById('field-confirmPassword').focus();
      return;
    }

    let url;
    let body;
    if (mode === 'register') {
      url = '/api/auth/register';
      body = { ...data, role: selectedRole };
    } else if (mode === 'forgot') {
      url = '/api/auth/forgot';
      body = {
        role: selectedRole,
        identifier: data.identifier,
        phone: data.phone,
        newPassword: data.newPassword
      };
    } else {
      url = '/api/auth/login';
      body = { role: selectedRole, identifier: data.identifier, password: data.password };
    }

    submitButton.disabled = true;
    try {
      const result = await HostelApi.request(url, { method: 'POST', body });
      if (mode === 'login') {
        HostelApi.saveToken(result.token);
        const returnPath = selectedRole === 'student' ? getStudentRedirectPath() : '';
        localStorage.removeItem(redirectKey);
        window.location.assign(returnPath || `/${selectedRole}/dashboard.html`);
        return;
      }
      setMode('login');
      const registeredIdentifier = selectedRole === 'student'
        ? data.register_number
        : data.email;
      if (registeredIdentifier) {
        document.getElementById('field-identifier').value = registeredIdentifier.trim();
        document.getElementById('field-password').focus();
      }
      showMessage(result.message, 'success');
    } catch (error) {
      showMessage(error.message, 'error');
    } finally {
      submitButton.disabled = false;
    }
  });

  if (getStudentRedirectPath()) {
    selectRole('student');
    setMode('login');
  }
})();
