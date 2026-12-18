import React, { useEffect, useRef, useState } from 'react';
import { WorkspaceBar } from '../../../shared-ui/react/index.js';
import TptForm from './TptForm.jsx';

const channel = 'timsys-tpt-v1';
const basePath = '/api/timsys/v1/apps/tpt/shared/school-planning/1.0.0';

export default function TptPage() {
  const frame = useRef(null);
  const [error, setError] = useState('');
  const query = new URLSearchParams(location.search);
  const formId = query.get('form');
  const studio = query.has('visit') || query.has('shared') || query.get('view') === 'studio';
  const returnToLauncher = async () => {
    if (window.electronAPI?.returnToLauncher) await window.electronAPI.returnToLauncher();
    else window.open('/', '_blank', 'noopener');
  };
  useEffect(() => {
    const listener = async event => {
      if (event.source !== frame.current?.contentWindow || event.origin !== location.origin || event.data?.channel !== channel) return;
      const data = event.data;
      const reply = result => event.source.postMessage({ channel, id: data.id, ...result }, location.origin);
      try {
        if (data.action === 'launcher') { await returnToLauncher(); return; }
        const token = localStorage.getItem('jwt_token');
        if (!token) throw Error('Sign in to TimSyS to use TPT.');
        const file = data.action === 'file';
        if (file && !/^[a-zA-Z0-9_-]{16,100}$/.test(data.fileId)) throw Error('Invalid attachment');
        const response = await fetch(basePath + (file ? '/files/' + data.fileId : '/rpc'), {
          method: file ? 'GET' : 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          ...(file ? {} : { body: JSON.stringify({ operation: data.operation, args: data.args, commandId: data.id }) }),
        });
        const body = await response.json();
        if (!response.ok || body.success === false) throw Error(body.error?.message || 'TPT service request failed');
        if (file) {
          const value = body.data;
          const bytes = Uint8Array.from(atob(value.content), character => character.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bytes], { type: value.mimeType }));
          const link = document.createElement('a'); link.href = url; link.download = value.name; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        } else reply({ result: body.data });
      } catch (cause) { setError(cause.message); reply({ error: cause.message }); }
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, []);
  return <div className="tpt-workspace" style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
    <WorkspaceBar brand="TPT" onBack={() => formId || studio ? location.assign('/app/tpt') : frame.current?.contentWindow.postMessage({ channel, action: 'back' }, location.origin)} onLauncher={returnToLauncher} />
    {error && <p role="alert">{error}</p>}
    {formId ? <TptForm id={formId} /> : <iframe ref={frame} title="TPT school workspace" src={'/tpt/' + (studio ? 'studio.html' : 'index.html') + location.search} style={{ flex: 1, width: '100%', border: 0 }} />}
  </div>;
}
