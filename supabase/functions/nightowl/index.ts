// The server function under its name from before the rename: the same as tesseract/index.ts, kept deployed so
// copies of the app that still call functions/v1/nightowl keep working. Remove once no such copies are in use.
import { app } from '../_shared/core.mjs';

Deno.serve((req: Request) => app(req, { fetch, env: Deno.env.toObject() }));
