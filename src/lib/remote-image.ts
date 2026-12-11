import { getImage } from 'astro:assets';

// iTravels serves 1–1.5 MB originals. Resize each one once at build time into a static WebP
// (served from our own origin with immutable caching) and keep the original URL if that fails.
const cache = new Map<string, Promise<string>>();

export function remoteImage(src: string | null | undefined, width = 640): Promise<string | null> {
  if (!src || !/^https:\/\//.test(src)) return Promise.resolve(src ?? null);
  const key = `${width}:${src}`;
  let pending = cache.get(key);
  if (!pending) {
    pending = getImage({ src, inferSize: true, width, format: 'webp', quality: 60 })
      .then(image => {
        // Astro returns the source untouched when the host is not in image.remotePatterns.
        if (image.src === src) console.warn(`[remote-image] not optimised (host not allowed?): ${src}`);
        return image.src;
      })
      .catch(error => {
        console.warn(`[remote-image] kept original ${src}: ${error?.message ?? error}`);
        return src;
      });
    cache.set(key, pending);
  }
  return pending;
}
