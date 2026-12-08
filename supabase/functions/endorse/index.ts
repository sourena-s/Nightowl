// Called by the approve/decline page a corresponding author opens from the endorsement email, and by the app for its
// lookups before sign-up (papers by an address, a paper's contact authors). No sign-in.
import { endorse } from '../_shared/core.mjs';

Deno.serve((req: Request) => endorse(req, { fetch, env: Deno.env.toObject() }));
