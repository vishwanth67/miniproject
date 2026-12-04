// Loads the current profile on the temporary role dashboard and handles logout.
(() => {
  const profileName = document.getElementById('profile-name');
  const profileRole = document.getElementById('profile-role');

  HostelApi.request('/api/me')
    .then(({ profile, role }) => {
      const name = profile.first_name
        ? `${profile.first_name} ${profile.last_name}`
        : profile.name;
      profileName.textContent = name || 'Signed-in user';
      profileRole.textContent = `Role: ${role}`;
    })
    .catch((error) => {
      profileName.textContent = error.message;
    });

  document.getElementById('logout').addEventListener('click', HostelApi.logout);
})();
