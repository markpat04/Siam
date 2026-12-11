import { getImage } from 'astro:assets';

const localImages = import.meta.glob<{ default: ImageMetadata }>('../../siamburi-v5/assets/img/*.{jpg,png}', {
  eager: true,
});

/** Source image metadata for a file in siamburi-v5/assets/img. */
export function v5Source(file: string): ImageMetadata {
  const image = localImages[`../../siamburi-v5/assets/img/${file}`]?.default;
  if (!image) throw new Error(`Missing Siamburi V5 image ${file}`);
  return image;
}

/**
 * URL of a template image: photos are served as resized AVIF from /_astro; SVGs are copied as-is to /assets/img
 * (astro.config.mjs).
 */
export async function v5Image(file: string, maxWidth = 960): Promise<string> {
  if (file.endsWith('.svg')) return `assets/img/${file}`;
  const image = v5Source(file);
  return (await getImage({ src: image, width: Math.min(image.width, maxWidth), format: 'avif', quality: 55 })).src;
}

/** Responsive srcset for a template photo: a 640 px phone size plus the v5Image size. */
export async function v5Srcset(file: string, maxWidth = 960): Promise<string> {
  const image = v5Source(file);
  const phoneWidth = Math.min(image.width, 640);
  const phone = await getImage({ src: image, width: phoneWidth, format: 'avif', quality: 55 });
  return `${phone.src} ${phoneWidth}w, ${await v5Image(file, maxWidth)} ${Math.min(image.width, maxWidth)}w`;
}
