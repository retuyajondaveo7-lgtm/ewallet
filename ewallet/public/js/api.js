export async function api(path, body) {
  let res, data;
  try {
    res = await fetch(`/api/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    data = await res.json();
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}
