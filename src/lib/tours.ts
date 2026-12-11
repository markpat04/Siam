import { z } from 'zod';

export const localeSchema = z.enum(['th', 'en']);
export type TourLocale = z.infer<typeof localeSchema>;
export const tourSlug = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const tourFields: Record<keyof z.infer<typeof translation>, string> = {
  title: 'Tour name',
  destination: 'Destination',
  description: 'Summary',
  itinerary: 'Itinerary',
  pickup: 'Pickup and drop-off',
  inclusions: 'What is included',
  cancellation: 'Cancellation policy',
  seoTitle: 'SEO title',
  seoDescription: 'SEO description',
};

const text = z.string().trim().min(1);
const translation = z.object({
  title: text,
  destination: text,
  description: text,
  itinerary: text,
  pickup: text,
  inclusions: text,
  cancellation: text,
  seoTitle: text,
  seoDescription: text,
});

const publicImage = /^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?:[/?#][^\s,]*)?$/i;
export const imageUrl = z.url({ protocol: /^https$/ }).regex(publicImage, 'Use a public HTTPS image URL.');
const photo = z.object({
  url: imageUrl,
  smallUrl: imageUrl.optional(),
  alt: z.object({ th: text, en: text }),
});
export const tourContent = z.object({
  th: translation,
  en: translation,
  photos: z.array(photo).min(1).max(6),
});
export type TourContent = z.infer<typeof tourContent>;
export const releasedTours = z.array(
  z.object({
    id: z.uuid(),
    slug: tourSlug,
    published: tourContent,
    publishedAt: z.iso.datetime({ offset: true }).optional(),
  }),
);

export type ReleasedTour = z.infer<typeof releasedTours>[number];

/** srcset for a tour photo, when a small rendition exists. */
export function tourImageSet(photo: { url: string; smallUrl?: string }): string | undefined {
  return photo.smallUrl ? `${photo.smallUrl} 500w, ${photo.url} 1200w` : undefined;
}

export function tourPath(locale: TourLocale, slug: string): string {
  return locale === 'th' ? `/tour/${slug}/` : `/en/tours/${slug}/`;
}
