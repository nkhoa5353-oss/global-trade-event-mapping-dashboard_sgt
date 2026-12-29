'use strict';

const form = document.getElementById('login-form');
const submit = form.querySelector('[type="submit"]');
const feedback = document.getElementById('login-error');

function showError(message) {
  feedback.textContent = message;
  feedback.hidden = !message;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  showError('');
  try {
    await api('/api/login', Object.fromEntries(new FormData(form)));
    form.elements.password.value = '';
    location.replace('/');
  } catch (error) {
    form.elements.password.value = '';
    showError(error.message);
    submit.disabled = false;
  }
});

(async () => {
  try {
    const { databaseConfigured } = await api('/api/config');
    document.getElementById('database-label').hidden = databaseConfigured;
    form.elements.database.disabled = databaseConfigured;
  } catch (error) {
    showError(error.message);
  } finally {
    submit.disabled = false;
  }
})();
