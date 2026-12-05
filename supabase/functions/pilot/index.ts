// The pilot account signs in with a fixed code and no email. No sign-in needed to call it.
import { pilot } from '../_shared/core.mjs';

Deno.serve((req: Request) => pilot(req, { fetch, env: Deno.env.toObject() }));
