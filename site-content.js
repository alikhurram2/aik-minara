(function () {
  'use strict';

  function formatDate(value) {
    return new Date(value + 'T12:00:00').toLocaleDateString('en-GB', {
      weekday: 'long', day: 'numeric', month: 'short', year: 'numeric'
    });
  }
  function updateTime(prefix, value) {
    const [hour, minute] = value.split(':').map(Number);
    document.getElementById(prefix + 'Time').textContent = `${hour % 12 || 12}:${String(minute).padStart(2, '0')}`;
    document.getElementById(prefix + 'Period').textContent = hour < 12 ? 'AM' : 'PM';
  }
  function renderAnnouncement(announcement) {
    document.getElementById('announcementDate').textContent = formatDate(announcement.date);
    document.getElementById('announcementSpeaker').textContent = announcement.speaker;
    document.getElementById('announcementSpeakerUrdu').textContent = announcement.speakerUrdu;
    updateTime('announcementKhutbah', announcement.khutbahTime);
    updateTime('announcementJamaat', announcement.jamaatTime);
  }
  fetch('/api/content', { cache: 'no-store' }).then(response => {
    if (!response.ok) throw new Error('Content unavailable');
    return response.json();
  }).then(({ announcement, recordings }) => {
    renderAnnouncement(announcement);
    if (recordings.length) window.renderKhutbahs([...recordings, ...KHUTBAH_LIST].sort((a, b) => b.date.localeCompare(a.date)));
    return fetch('/api/visit', { method: 'POST', headers: { 'X-Masjid-Request': '1' }, keepalive: true });
  }).catch(() => {});
})();
