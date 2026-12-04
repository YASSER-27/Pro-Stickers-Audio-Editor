// Bridge between the toolbar icon and the main script (which runs inside the page itself)
chrome.runtime.onMessage.addListener((m) => {
  if (m && m.cmd === 'toggle') window.postMessage({ __waDl: 'toggle' }, '*');
});
