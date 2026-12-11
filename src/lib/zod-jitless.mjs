// Zod probes for eval support with Function('') and compiles parsers with it. The site's CSP has no
// 'unsafe-eval', so the probe would be blocked and reported as a violation; parse without code generation instead.
// Import this before any module that builds zod schemas.
import { config } from 'zod';

config({ jitless: true });
