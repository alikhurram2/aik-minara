'use strict';
const $ = id => document.getElementById(id);
const headers = { 'X-Masjid-Request': '1' };
const announcementForm = $('announcementForm');
const uploadForm = $('uploadForm');
let loaded = false;
let uploadMode = null;

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers }, cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'Request failed.'), { status: response.status });
  return result;
}
function post(url, body) {
  return api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
function feedback(id, text = '', type = '') {
  $(id).textContent = text;
  $(id).className = `feedback ${type}`;
}
function showLogin() {
  $('initial').hidden = true;
  $('dashboard').hidden = true;
  $('logout').hidden = true;
  $('login').hidden = false;
  $('password').focus();
  loaded = false;
}
function showDashboard() {
  $('initial').hidden = true;
  $('login').hidden = true;
  $('dashboard').hidden = false;
  $('logout').hidden = false;
}
function formatDate(value) {
  if (!value) return '';
  return new Date(value + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
}
function formatTime(value) {
  if (!value) return '—';
  const [h, m] = value.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function preview() {
  const form = Object.fromEntries(new FormData(announcementForm));
  $('previewDate').textContent = formatDate(form.date);
  $('previewUrdu').textContent = form.speakerUrdu;
  $('previewSpeaker').textContent = form.speaker;
  $('previewTimes').textContent = `Khutbah ${formatTime(form.khutbahTime)} · Jama'at ${formatTime(form.jamaatTime)}`;
}
function renderStats(stats) {
  ['today', 'week', 'total', 'views'].forEach(key => $(key).textContent = stats[key].toLocaleString('en-GB'));
  const max = Math.max(1, ...stats.daily.map(day => day.visitors));
  $('chart').replaceChildren(...stats.daily.map(day => {
    const column = document.createElement('div');
    column.className = 'bar-column';
    const count = document.createElement('span'); count.className = 'bar-count'; count.textContent = day.visitors;
    const track = document.createElement('div'); track.className = 'bar-track';
    const bar = document.createElement('div'); bar.className = 'bar'; bar.style.height = `${day.visitors / max * 100}%`;
    const label = document.createElement('span'); label.textContent = new Date(day.day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
    track.append(bar); column.append(count, track, label);
    return column;
  }));
}
function renderArchive(recordings) {
  const list = [...recordings, ...KHUTBAH_LIST].sort((a, b) => b.date.localeCompare(a.date));
  $('recordCount').textContent = `${list.length} recordings`;
  $('archive').replaceChildren(...list.map(item => {
    const row = document.createElement('article'); row.className = 'record';
    const detail = document.createElement('div');
    const name = document.createElement('strong'); name.textContent = item.speaker;
    const meta = document.createElement('small'); meta.textContent = [formatDate(item.date), item.title, item.duration].filter(Boolean).join(' · ');
    const link = document.createElement('a'); link.href = item.file.startsWith('/') ? item.file : `/${item.file}`; link.textContent = 'Download'; link.download = '';
    detail.append(name, meta); row.append(detail, link); return row;
  }));
}
async function loadDashboard() {
  const data = await api('/api/admin/dashboard');
  if (!loaded) {
    for (const [key, value] of Object.entries(data.announcement)) announcementForm.elements.namedItem(key).value = value;
    // A recording belongs to the last completed Friday.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const friday = new Date(today + 'T12:00:00Z');
    friday.setUTCDate(friday.getUTCDate() - ((friday.getUTCDay() + 2) % 7 || 7));
    $('recordDate').value = friday.toISOString().slice(0, 10);
    $('recordSpeaker').value = data.announcement.date === $('recordDate').value ? data.announcement.speaker : '';
    preview();
  }
  uploadMode = data.uploadMode;
  renderStats(data.stats);
  renderArchive(data.recordings);
  loaded = true;
  showDashboard();
}
async function refresh() {
  try { await loadDashboard(); }
  catch (error) {
    if (error.status === 401) showLogin();
    else if (!loaded) $('initial').textContent = error.message || 'Could not load the dashboard. Please reload to try again.';
    else feedback('announcementFeedback', error.message, 'error');
  }
}
$('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button'); button.disabled = true;
  feedback('loginFeedback');
  try { await post('/api/login', { password: $('password').value }); $('password').value = ''; await loadDashboard(); }
  catch (error) { feedback('loginFeedback', error.message, 'error'); }
  finally { button.disabled = false; }
});
$('logout').addEventListener('click', async () => {
  try { await post('/api/logout', {}); showLogin(); }
  catch (error) { feedback('announcementFeedback', error.message, 'error'); }
});
$('refresh').addEventListener('click', refresh);
announcementForm.addEventListener('input', preview);
announcementForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button'); button.disabled = true;
  feedback('announcementFeedback');
  try {
    await post('/api/admin/announcement', Object.fromEntries(new FormData(announcementForm)));
    feedback('announcementFeedback', 'Announcement published successfully.', 'success');
  } catch (error) {
    if (error.status === 401) showLogin();
    else feedback('announcementFeedback', error.message, 'error');
  } finally { button.disabled = false; }
});
$('audio').addEventListener('change', () => {
  const file = $('audio').files[0];
  $('recordDuration').value = '';
  if (!file) return;
  const audio = new Audio(); const objectUrl = URL.createObjectURL(file);
  audio.preload = 'metadata';
  audio.onloadedmetadata = () => {
    if ($('audio').files[0] === file && Number.isFinite(audio.duration)) {
      const seconds = Math.round(audio.duration);
      $('recordDuration').value = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }
    URL.revokeObjectURL(objectUrl);
  };
  audio.onerror = () => URL.revokeObjectURL(objectUrl);
  audio.src = objectUrl;
});
async function upload(file, form) {
  if (uploadMode === 'blob') {
    const { id, url } = await post('/api/admin/upload-url', form);
    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Type', 'audio/mpeg');
      xhr.upload.onprogress = event => {
        if (event.lengthComputable) $('uploadProgress').value = event.loaded / event.total * 100;
      };
      xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('Audio upload failed. Please try again.'));
      xhr.onerror = () => reject(new Error('Connection interrupted. Please try again.'));
      xhr.send(file);
    });
    return post('/api/admin/recordings', { ...form, id });
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/admin/recordings?' + new URLSearchParams(form));
    xhr.setRequestHeader('X-Masjid-Request', '1');
    xhr.setRequestHeader('Content-Type', 'audio/mpeg');
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) $('uploadProgress').value = event.loaded / event.total * 100;
    };
    xhr.onload = () => {
      const result = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) resolve(result);
      else reject(Object.assign(new Error(result?.error || 'Upload failed. Please try again.'), { status: xhr.status }));
    };
    xhr.onerror = () => reject(new Error('Connection interrupted. Please try again.'));
    xhr.responseType = 'json'; xhr.send(file);
  });
}
uploadForm.addEventListener('submit', async event => {
  event.preventDefault();
  const file = $('audio').files[0];
  if (!file || !file.name.toLowerCase().endsWith('.mp3') || file.size > 100 * 1024 * 1024) {
    return feedback('uploadFeedback', 'Select an MP3 file up to 100 MB.', 'error');
  }
  const button = event.currentTarget.querySelector('button'); button.disabled = true;
  $('uploadProgress').hidden = false; $('uploadProgress').value = 0;
  feedback('uploadFeedback', 'Uploading recording…');
  try {
    await upload(file, Object.fromEntries(new FormData(uploadForm)));
    $('audio').value = ''; $('recordDuration').value = '';
    feedback('uploadFeedback', 'Recording published successfully.', 'success');
    await refresh();
  } catch (error) {
    if (error.status === 401) showLogin();
    else feedback('uploadFeedback', error.message, 'error');
  } finally { button.disabled = false; $('uploadProgress').hidden = true; }
});
refresh();
