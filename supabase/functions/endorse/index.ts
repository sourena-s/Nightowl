// Called by the approve/decline page a corresponding author opens from the endorsement email. No sign-in.
import { endorse } from '../_shared/core.mjs';

Deno.serve((req: Request) => endorse(req, { fetch, env: Deno.env.toObject() }));
