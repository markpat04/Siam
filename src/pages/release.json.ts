import { release, publishedTours } from '../lib/publication.mjs';

export function GET() {
  return Response.json({ release, tours: publishedTours.map(({ slug }) => slug) });
}
