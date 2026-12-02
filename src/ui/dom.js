// Small DOM helpers shared by the panels.

export const $ = (id) => document.getElementById(id);

/** Show ▶ / ❚❚ on a play button with a matching accessible name. */
export function setPlayButton(button, playing, playLabel = 'Play') {
  button.textContent = playing ? '❚❚' : '▶';
  button.setAttribute('aria-label', playing ? 'Pause' : playLabel);
}

/** Mark one button in a tab list as selected (aria-selected). */
export function selectTab(buttons, isSelected) {
  for (const b of buttons) b.setAttribute('aria-selected', String(isSelected(b)));
}

/** Escape text for safe interpolation into HTML. */
export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
