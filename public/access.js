(function () {
  'use strict';
  const el = (id) => document.getElementById(id);
  const form = el('access');
  const params = new URLSearchParams(location.search);
  const signup = params.get('mode') === 'signup';
  const invite = params.get('invite') || '';
  const inviteRole = /^(buyer|accountant)\./.exec(invite)?.[1];
  const review = !invite && params.get('next') === 'review';
  const id = review && params.get('id');
  const descriptions = {
    exporter: 'Review incoming payments and invite others to a case.',
    accountant: 'Check deductions and help exporters review their records.',
    buyer: 'Respond to payment questions on cases shared with you.',
  };
  const preferred = inviteRole || params.get('role');
  const role = Object.hasOwn(descriptions, preferred) ? preferred : 'exporter';
  const invitedAs = invite && role !== 'exporter' ? role : '';
  const submitText = signup ? 'Create account' : 'Sign in';

  // Only allow known destinations, including when an invitation is present.
  function destination(user) {
    if (invite) return '/workspace.html?' + new URLSearchParams({ invite });
    if (review && user.role !== 'buyer') {
      return '/review.html?' + new URLSearchParams(id ? { id } : { resume: '1' });
    }
    return '/workspace.html';
  }
  function updateRole() {
    const selected = form.elements.role.value;
    el('roleHelp').textContent = descriptions[selected];
    const query = new URLSearchParams({ mode: signup ? 'login' : 'signup' });
    if (preferred || signup) query.set('role', invitedAs || selected);
    if (invite) query.set('invite', invite);
    if (review) query.set('next', 'review');
    if (id) query.set('id', id);
    el('switchLink').href = '/access.html?' + query;
  }
  function message(value) {
    el('error').textContent = value;
    el('error').hidden = !value;
  }
  function togglePassword(visible) {
    const input = el('password');
    input.type = visible ? 'text' : 'password';
    const text = visible ? 'Hide password' : 'Show password';
    el('reveal').title = text;
    el('reveal').setAttribute('aria-label', text);
    el('slash').toggleAttribute('hidden', !visible);
  }
  function display(user) {
    el('loading').hidden = true;
    el('signedIn').hidden = !user;
    form.hidden = Boolean(user);
    document.body.classList.toggle('signup', signup && !user);
    el('context').hidden = !(invite || review);
    if (invite) {
      el('context').textContent = invitedAs
        ? 'You’ve been invited to review a case as ' + (invitedAs === 'buyer' ? 'a buyer.' : 'an accountant.')
        : 'Continue to open your case invitation.';
    } else if (review) {
      el('context').textContent =
        'Continue to your payment review. Buyer accounts open the shared workspace.';
    }
    if (user) {
      document.title = 'Your account · Shortfall';
      el('heading').textContent = 'You’re signed in';
      el('intro').textContent = user.name + ' · @' + user.username + ' · ' + user.role;
      el('continue').href = destination(user);
      el('continue').textContent = invite
        ? 'Open invitation'
        : review && user.role !== 'buyer'
          ? 'Continue review'
          : 'Open workspace';
      return;
    }
    document.title = submitText + ' · Shortfall';
    el('heading').textContent = signup ? 'Create your account' : 'Welcome back';
    el('intro').textContent = signup
      ? 'Set up your Shortfall workspace.'
      : 'Sign in to your Shortfall workspace.';
    el('roleSelect').hidden = el('roleSelect').disabled = !signup;
    el('nameField').hidden = el('fullName').disabled = !signup;
    el('userHelp').hidden = el('passHelp').hidden = !signup;
    el('password').autocomplete = signup ? 'new-password' : 'current-password';
    el('submit').textContent = submitText;
    el('switchText').textContent = signup ? 'Already have an account?' : 'New to Shortfall?';
    el('switchLink').textContent = signup ? 'Sign in' : 'Create an account';
    form.elements.role.value = role;
    updateRole();
  }

  async function service(payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), payload.action === 'session' ? 8500 : 30000);
    let response, data;
    try {
      response = await fetch('/api/service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      data = await response.json();
    } catch {
      throw new Error('Shortfall couldn’t connect. Check your connection and try again.');
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok || data.error) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data.user;
  }

  el('roleSelect').addEventListener('change', updateRole);
  el('reveal').addEventListener('click', () => togglePassword(el('password').type === 'password'));
  form.addEventListener('input', () => message(''));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (el('submit').disabled) return;
    const username = el('username').value.trim();
    const password = el('password').value;
    const name = el('fullName').value.trim();
    if (signup && !name) {
      message('Enter a display name.');
      el('fullName').focus();
      return;
    }
    if (!/^[a-z0-9_-]{3,32}$/i.test(username)) {
      message('Use 3–32 letters A–Z, numbers, hyphens or underscores for your username.');
      el('username').focus();
      return;
    }
    if (signup && invitedAs && invitedAs !== form.elements.role.value) {
      message('Choose the ' + invitedAs + ' role to use this invitation.');
      form.querySelector('input[name="role"]:checked').focus();
      return;
    }
    message('');
    el('submit').disabled = true;
    el('submit').textContent = signup ? 'Creating account…' : 'Signing in…';
    togglePassword(false);
    try {
      const user = await service(
        signup
          ? { action: 'register', name, username, password, role: form.elements.role.value }
          : { action: 'login', username, password },
      );
      if (!user) throw new Error('Couldn’t confirm your account. Try signing in again.');
      form.reset();
      location.replace(destination(user));
    } catch (error) {
      message(error.message);
      el('submit').disabled = false;
      el('submit').textContent = submitText;
    }
  });
  el('logout').addEventListener('click', async () => {
    message('');
    el('logout').disabled = true;
    try {
      await service({ action: 'logout' });
      sessionStorage.clear();
      form.reset();
      togglePassword(false);
      display(null);
    } catch (error) {
      message(error.message);
    } finally {
      el('logout').disabled = false;
    }
  });
  async function checkSession() {
    try {
      display(await service({ action: 'session' }));
    } catch {
      display(null);
    }
  }
  el('heading').textContent = signup ? 'Create your account' : 'Welcome back';
  el('loading').hidden = false;
  checkSession();
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) checkSession();
  });

  // One continuous fan of fine lines behind the case, separate from the form.
  for (let i = 0; i < 48; i++) {
    const n = i / 47;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M -110 ' +
        (445 + 500 * n) +
        ' C 118 ' +
        (328 + 780 * n) +
        ' 103 ' +
        (974 - 107 * n) +
        ' 385 ' +
        (684 + 91 * n) +
        ' S ' +
        (563 + 87 * n) +
        ' ' +
        (292 - 164 * n) +
        ' 821 ' +
        (248 - 259 * n),
    );
    path.setAttribute('stroke-opacity', (0.22 + 0.33 * Math.sin(n * Math.PI)).toFixed(3));
    el('threads').append(path);
  }
  if (matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches) {
    const pane = document.querySelector('aside');
    const card = document.querySelector('.case');
    pane.addEventListener('pointermove', (event) => {
      const rect = pane.getBoundingClientRect();
      card.style.setProperty('--tilt-Y', 7 * ((event.clientX - rect.left) / rect.width - 0.5) + 'deg');
      card.style.setProperty('--tilt-X', -7 * ((event.clientY - rect.top) / rect.height - 0.5) + 'deg');
    });
    pane.addEventListener('pointerleave', () => {
      card.style.removeProperty('--tilt-X');
      card.style.removeProperty('--tilt-Y');
    });
  }
})();
