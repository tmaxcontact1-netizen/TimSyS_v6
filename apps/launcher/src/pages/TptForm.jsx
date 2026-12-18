import React, { useEffect, useState } from 'react';
const base = '/api/timsys/v1/apps/tpt/shared/school-planning/1.0.0/rpc';
async function invoke(operation, args) {
  const response = await fetch(base, { method: 'POST', headers: { Authorization: 'Bearer ' + localStorage.getItem('jwt_token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ operation, args, commandId: crypto.randomUUID() }) });
  const body = await response.json();
  if (!response.ok || !body.success) throw Error(body.error?.message || 'School form request failed');
  return body.data;
}
export default function TptForm({ id }) {
  const [form, setForm] = useState(null), [answers, setAnswers] = useState({}), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [complete, setComplete] = useState(false);
  useEffect(() => { invoke('getTimSysForm', [id]).then(setForm).catch(error => setMessage(error.message)); }, [id]);
  const change = (field, value) => setAnswers(previous => ({ ...previous, [field.id]: value }));
  const submit = async event => {
    event.preventDefault(); setBusy(true); setMessage('');
    try { const result = await invoke('submitTimSysForm', [id, answers]); setMessage(result.message); setComplete(true); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };
  return <main style={{ maxWidth: 680, margin: '32px auto', padding: 24, background: '#f5f0ff', color: '#30204d', borderRadius: 16 }}>
    <h1>{form?.title || 'School form'}</h1><p>{form?.description}</p>
    {message && <p role="status">{message}</p>}
    {form && !complete && <form onSubmit={submit}>{form.items.map(field => <fieldset key={field.id} style={{ margin: '20px 0' }}><legend>{field.title}{field.required ? ' *' : ''}</legend>
      {field.type === 'Date' ? <input type="date" required={field.required} value={answers[field.id] || ''} onChange={event => change(field, event.target.value)} />
        : field.type === 'Checkbox' ? field.choices.map(choice => <label key={choice} style={{ display: 'block' }}><input type="checkbox" checked={(answers[field.id] || []).includes(choice)} onChange={event => change(field, event.target.checked ? [...(answers[field.id] || []), choice] : (answers[field.id] || []).filter(value => value !== choice))} /> {choice}</label>)
          : <select required={field.required} value={answers[field.id] || ''} onChange={event => change(field, event.target.value)}><option value="">Choose…</option>{field.choices.map(choice => <option key={choice}>{choice}</option>)}</select>}
    </fieldset>)}<button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit request'}</button></form>}
  </main>;
}
