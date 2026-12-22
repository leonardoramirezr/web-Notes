import { createLoginHandler } from './loginHandler.ts';

/** The Neon Function. Both variables are set by the deploy workflow. */
const handler = {
  fetch: createLoginHandler({
    allowedEmails: process.env.ALLOWED_EMAILS,
    allowedOrigins: process.env.ALLOWED_ORIGIN,
  }),
};

export default handler;
