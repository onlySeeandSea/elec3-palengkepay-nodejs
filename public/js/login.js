import { api, session, showFieldErrors, formData } from './api.js';

const message = document.getElementById('message');
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');
const tabs = { login: document.getElementById('tab-login'), register: document.getElementById('tab-register') };

if (session.token()) window.location.replace('/app.html');
if (new URLSearchParams(window.location.search).has('expired')) {
  message.className = 'alert error';
  message.textContent = 'Your session ended. Log in again to continue.';
}

const showTab = (name) => {
  tabs.login.setAttribute('aria-selected', String(name === 'login'));
  tabs.register.setAttribute('aria-selected', String(name === 'register'));
  loginForm.hidden = name !== 'login';
  registerForm.hidden = name !== 'register';
  message.textContent = '';
};
tabs.login.addEventListener('click', () => showTab('login'));
tabs.register.addEventListener('click', () => showTab('register'));

const submit = (form, path) => async (event) => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  message.textContent = '';
  try {
    const result = await api('POST', path, formData(form));
    session.save(result);
    window.location.assign('/app.html');
  } catch (err) {
    showFieldErrors(form, err);
    message.className = 'alert error';
    message.textContent = err.message;
  } finally {
    button.disabled = false;
  }
};

loginForm.addEventListener('submit', submit(loginForm, '/api/auth/login'));
registerForm.addEventListener('submit', submit(registerForm, '/api/auth/register'));

document.querySelectorAll('[data-demo]').forEach((button) => {
  button.addEventListener('click', () => {
    showTab('login');
    loginForm.elements.email.value = button.dataset.demo;
    loginForm.elements.password.value = 'Palengke@2026';
    loginForm.requestSubmit();
  });
});
