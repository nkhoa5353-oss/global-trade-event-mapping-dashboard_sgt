'use strict';

async function api(url, body) {
  const response = await fetch(url, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return readApiResponse(response);
}

async function readApiResponse(response) {
  const value = await response.json();
  if (!response.ok) {
    const error = new Error(value.error || 'Không tải được dữ liệu.');
    error.status = response.status;
    throw error;
  }
  return value;
}
