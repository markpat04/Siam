let scriptPromise;
function loadScript() {
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      scriptPromise = undefined;
      reject(new Error('Turnstile unavailable'));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

// Resolves to a one-time token, or undefined when the site has no Turnstile key.
export async function turnstileToken(siteKey, container) {
  if (!siteKey) return undefined;
  const turnstile = await loadScript();
  return new Promise((resolve, reject) => {
    container.replaceChildren();
    turnstile.render(container, {
      sitekey: siteKey,
      action: 'checkout',
      callback: resolve,
      'error-callback': () => reject(new Error('Turnstile failed')),
      'expired-callback': () => reject(new Error('Turnstile expired')),
    });
  });
}
