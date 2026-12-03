// Membership checks for the Nightowl app: author verification, endorsement requests, account deletion.
import { app } from '../_shared/core.mjs';

Deno.serve((req: Request) => app(req, { fetch, env: Deno.env.toObject() }));
