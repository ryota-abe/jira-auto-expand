'use strict';

// content.js の DEFAULT_SETTINGS と同じ内容にしておく
const DEFAULT_SETTINGS = {
  enabled: true,
  expandDescription: true,
  expandChildIssues: true,
  expandIssueLinks: true,
  hideCollapseButtons: true,
};

const details = document.getElementById('details');

function render(settings) {
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    document.getElementById(key).checked = Boolean(settings[key]);
  }
  details.disabled = !settings.enabled;
}

chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
  render({ ...DEFAULT_SETTINGS, ...stored });
});

for (const key of Object.keys(DEFAULT_SETTINGS)) {
  document.getElementById(key).addEventListener('change', (event) => {
    const checked = event.target.checked;
    if (key === 'enabled') details.disabled = !checked;
    chrome.storage.sync.set({ [key]: checked });
  });
}
