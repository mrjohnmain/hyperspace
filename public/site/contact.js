// The contact form: validates as the server does, posts JSON to /api/contact, and says how it went.
// The server's rules (server/api.ts): name 1–100 characters on one line, an email address of at most
// 254 characters, a message of 10–5000 characters, all trimmed; `website` is a honeypot left empty.
(function () {
  'use strict';

  var form = document.getElementById('contact-form');
  if (!form || !window.fetch) return;

  var fields = {
    name: form.elements.namedItem('name'),
    email: form.elements.namedItem('email'),
    message: form.elements.namedItem('message')
  };
  var honeypot = form.elements.namedItem('website');
  var submit = form.querySelector('button[type="submit"]');
  var submitLabel = submit.querySelector('.label');
  var status = document.getElementById('form-status');
  var counter = document.getElementById('message-count');
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var MESSAGE_MAX = 5000;

  // The browser's own bubbles are replaced by inline messages.
  form.setAttribute('novalidate', '');

  function check(name) {
    var value = fields[name].value.trim();
    if (name === 'name') {
      if (!value) return 'Please give your name.';
      if (/[\u0000-\u001f\u007f]/.test(value)) return 'Your name should be on one line, without special characters.';
      if (value.length > 100) return 'Your name should be at most 100 characters.';
    }
    if (name === 'email') {
      if (!value) return 'Please give your email address, so we can reply.';
      if (value.length > 254) return 'Your email address should be at most 254 characters.';
      if (!EMAIL.test(value)) return 'That doesn’t look like an email address, such as name@example.com.';
    }
    if (name === 'message') {
      if (value.length < 10) return 'Your message should be at least 10 characters.';
      if (value.length > MESSAGE_MAX) return 'Your message should be at most 5000 characters.';
    }
    return '';
  }

  function showError(name, text) {
    var input = fields[name];
    var error = document.getElementById(name + '-error');
    error.textContent = text;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function setStatus(kind, text) {
    status.className = 'form-status' + (kind ? ' ' + kind : '');
    status.textContent = text;
  }

  function setSending(sending) {
    submit.disabled = sending;
    submit.setAttribute('aria-busy', String(sending));
    form.setAttribute('aria-busy', String(sending));
    submitLabel.textContent = sending ? 'Sending…' : 'Send message';
  }

  function updateCounter() {
    if (!counter) return;
    var length = fields.message.value.trim().length;
    counter.textContent = length + ' / ' + MESSAGE_MAX;
    counter.classList.toggle('over', length > MESSAGE_MAX);
  }

  // Errors are re-checked as they're corrected, but not shown while someone is still typing a first time.
  Object.keys(fields).forEach(function (name) {
    fields[name].addEventListener('blur', function () {
      if (fields[name].value.trim() || fields[name].hasAttribute('aria-invalid')) showError(name, check(name));
    });
    fields[name].addEventListener('input', function () {
      if (fields[name].hasAttribute('aria-invalid')) showError(name, check(name));
      if (name === 'message') updateCounter();
    });
  });
  updateCounter();

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (submit.disabled) return;
    setStatus('', '');

    var firstInvalid = null;
    Object.keys(fields).forEach(function (name) {
      var text = check(name);
      showError(name, text);
      if (text && !firstInvalid) firstInvalid = fields[name];
    });
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    var payload = {
      name: fields.name.value.trim(),
      email: fields.email.value.trim(),
      message: fields.message.value.trim(),
      website: honeypot ? honeypot.value : ''
    };

    setSending(true);
    fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (response) {
        return response.json().then(
          function (body) { return { response: response, body: body || {} }; },
          function () { return { response: response, body: {} }; }
        );
      })
      .then(function (result) {
        var response = result.response;
        var body = result.body;
        if (response.ok) {
          form.reset();
          Object.keys(fields).forEach(function (name) { showError(name, ''); });
          updateCounter();
          setStatus('ok', 'Thank you — your message has been sent. We’ll reply to you by email.');
          status.focus();
          return;
        }
        var message = typeof body.error === 'string' && body.error ? body.error : '';
        if (response.status === 429) {
          setStatus('error', message || 'Too many messages — please try again later.');
        } else if (body.field && fields[body.field] && message) {
          // The server pinned the problem to a field: show it there.
          showError(body.field, message);
          setStatus('error', 'Please check the form: ' + message.replace(/\.?$/, '.'));
          fields[body.field].focus();
          return;
        } else {
          setStatus('error', message || 'Sorry, your message couldn’t be sent (error ' + response.status + '). Please try again later.');
        }
        status.focus();
      })
      .catch(function () {
        setStatus('error', 'Your message couldn’t be sent — check your connection and try again.');
        status.focus();
      })
      .then(function () {
        setSending(false);
      });
  });
})();
