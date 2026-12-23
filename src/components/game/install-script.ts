/** Runs before React does, because the browser offers the install prompt once and may be early. */
export const installScript = `addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__installPrompt=e;dispatchEvent(new Event('installready'))})`
