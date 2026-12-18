(() => {
  const channel = 'timsys-tpt-v1';
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href*="/shared/school-planning/1.0.0/files/"]');
    if (!link) return;
    event.preventDefault();
    parent.postMessage({ channel, action: 'file', id: crypto.randomUUID(), fileId: new URL(link.href).pathname.split('/').pop() }, '*');
  });
  if (window.google?.script?.run) return;
  const pending = new Map();
  const request = (operation, args, handlers) => {
    const id = crypto.randomUUID();
    const timeout = setTimeout(() => {
      pending.delete(id);
      handlers.failure?.(Error('The shared service request timed out. Your saved records are retained.'));
    }, 310000);
    pending.set(id, { ...handlers, timeout });
    parent.postMessage({ channel, id, operation, args }, location.origin);
  };
  const runner = (handlers = {}) => new Proxy({}, {
    get(_, name) {
      if (name === 'withSuccessHandler') return success => runner({ ...handlers, success });
      if (name === 'withFailureHandler') return failure => runner({ ...handlers, failure });
      if (name === 'withUserObject') return user => runner({ ...handlers, user });
      return (...args) => request(name, args, handlers);
    },
  });
  window.google = { script: {
    run: runner(),
    url: { getLocation(callback) { callback({ parameter: Object.fromEntries(new URLSearchParams(location.search)), hash: location.hash.slice(1) }); } },
    host: { close() { parent.postMessage({ channel, action: 'launcher' }, location.origin); }, setHeight() {}, setWidth() {} },
  } };
  window.addEventListener('message', event => {
    if (event.data?.channel === channel && event.data.action === 'file' && [...document.querySelectorAll('iframe')].some(frame => frame.contentWindow === event.source)) {
      parent.postMessage(event.data, location.origin);
      return;
    }
    if (event.source !== parent || event.origin !== location.origin || event.data?.channel !== channel) return;
    const data = event.data;
    if (data.action === 'back') {
      if (typeof siteGo === 'function') siteGo('home');
      return;
    }
    const call = pending.get(data.id);
    if (!call) return;
    clearTimeout(call.timeout);
    pending.delete(data.id);
    if (data.error) call.failure?.(Error(data.error), call.user);
    else call.success?.(data.result, call.user);
  });
})();
