import { EmailStatus } from "@prisma/client";
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Specify your server-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars.
   */
  server: {
    DATABASE_URL: z
      .string()
      .url()
      .refine(
        (str) => !str.includes("YOUR_MYSQL_URL_HERE"),
        "You forgot to change the default URL",
      ),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    NEXTAUTH_SECRET:
      process.env.NODE_ENV === "production"
        ? z.string()
        : z.string().optional(),
    NEXTAUTH_URL: z.preprocess(
      // This makes Vercel deployments not fail if you don't set NEXTAUTH_URL
      // Since NextAuth.js automatically uses the VERCEL_URL if present.
      (str) => process.env.VERCEL_URL ?? str,
      // VERCEL_URL doesn't include `https` so it cant be validated as a URL
      process.env.VERCEL ? z.string() : z.string().url(),
    ),
    GITHUB_ID: z.string().optional(),
    GITHUB_SECRET: z.string().optional(),
    AWS_ACCESS_KEY_ID: z.string().optional(),
    AWS_SECRET_ACCESS_KEY: z.string().optional(),
    USESEND_API_KEY: z.string().optional(),
    UNSEND_API_KEY: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    // TPC Auth (the-portland-company's own IdP). This is the *only* sign-in
    // method for the company's hosted deployment (NEXT_PUBLIC_IS_CLOUD) --
    // getTpcProviders() in server/auth.ts throws at startup if these are
    // missing while cloud is set. They stay optional here so self-hosted
    // installs, which have no access to this closed IdP, build and run fine
    // with GitHub/Google/email sign-in instead.
    AUTH_TPC_ISSUER: z.string().url().optional(),
    AUTH_TPC_ID: z.string().optional(),
    AUTH_TPC_SECRET: z.string().optional(),
    // The audience (resource) this app's TPC access tokens must be bound to.
    AUTH_TPC_RESOURCE: z
      .string()
      .url()
      .default("https://emailmarketing.theportlandcompany.com"),
    // Credential used to call TPC Auth's lockdown/revocation endpoints
    // (isLockedDown, startRevocationPoll). Separate from the OIDC sign-in
    // credentials above. Optional so self-hosted/dev builds run without it
    // (lockdown checks fail open, revocation poll simply doesn't start).
    TPC_LOCKDOWN_CREDENTIAL: z.string().optional(),
    // Bearer token for the internal POST /api/provision/team endpoint. Unset
    // (default) keeps the endpoint off: it answers 503.
    USESEND_PROVISION_TOKEN: z.string().optional(),
    // Hard per-team email send caps, enforced regardless of NEXT_PUBLIC_IS_CLOUD
    // (self-hosted installs included). Set to -1 to disable a cap. A team's own
    // dailyEmailLimit still applies when it is lower than the daily cap.
    USESEND_TEAM_DAILY_SEND_LIMIT: z.coerce.number().int().default(2000),
    USESEND_TEAM_PER_MINUTE_SEND_LIMIT: z.coerce.number().int().default(60),
    AWS_SES_ENDPOINT: z.string().optional(),
    AWS_SNS_ENDPOINT: z.string().optional(),
    AWS_DEFAULT_REGION: z
      .string()
      .trim()
      .min(1, "Region is required")
      .default("us-east-1"),
    API_RATE_LIMIT: z
      .string()
      .default("1")
      .transform((str) => parseInt(str, 10)),
    AUTH_EMAIL_RATE_LIMIT: z
      .string()
      .default("0")
      .transform((str) => parseInt(str, 10)),
    FROM_EMAIL: z.string().optional(),
    FOUNDER_EMAIL: z.string().optional(),
    DISCORD_WEBHOOK_URL: z.string().optional(),
    REDIS_URL: z.string(),
    REDIS_KEY_PREFIX: z.string().default(""),
    S3_COMPATIBLE_ACCESS_KEY: z.string().optional(),
    S3_COMPATIBLE_SECRET_KEY: z.string().optional(),
    S3_COMPATIBLE_API_URL: z.string().optional(),
    S3_COMPATIBLE_PUBLIC_URL: z.string().optional(),
    S3_COMPATIBLE_BUCKET: z.string().optional(),
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_BASIC_PRICE_ID: z.string().optional(),
    STRIPE_BASIC_USAGE_PRICE_ID: z.string().optional(),
    STRIPE_LEGACY_BASIC_PRICE_ID: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    SMTP_HOST: z.string().default("smtp.usesend.com"),
    SMTP_USER: z.string().default("usesend"),
    CONTACT_BOOK_ID: z.string().optional(),
    EMAIL_CLEANUP_DAYS: z
        .string()
        .optional()
        .transform((str) => (str ? parseInt(str, 10) : undefined)),
  },

  /**
   * Specify your client-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars. To expose them to the client, prefix them with
   * `NEXT_PUBLIC_`.
   */
  client: {
    // NEXT_PUBLIC_CLIENTVAR: z.string(),
    NEXT_PUBLIC_IS_CLOUD: z
      .string()
      .default("false")
      .transform((str) => str === "true"),
    NEXT_PUBLIC_APP_VERSION: z.string().optional(),
    NEXT_PUBLIC_GIT_SHA: z.string().optional(),
    // External Email Warmup service URL. When set, a "Email Warmup" nav item
    // links out to it. Unset (default) hides the item entirely.
    NEXT_PUBLIC_WARMUP_URL: z.string().url().optional(),
  },

  /**
   * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
   * middlewares) or client-side so we need to destruct manually.
   */
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: process.env.NODE_ENV,
    NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    GITHUB_ID: process.env.GITHUB_ID,
    GITHUB_SECRET: process.env.GITHUB_SECRET,
    AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY,
    AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY,
    USESEND_API_KEY: process.env.USESEND_API_KEY,
    UNSEND_API_KEY: process.env.UNSEND_API_KEY,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    AUTH_TPC_ISSUER: process.env.AUTH_TPC_ISSUER,
    AUTH_TPC_ID: process.env.AUTH_TPC_ID,
    AUTH_TPC_SECRET: process.env.AUTH_TPC_SECRET,
    AUTH_TPC_RESOURCE: process.env.AUTH_TPC_RESOURCE,
    TPC_LOCKDOWN_CREDENTIAL: process.env.TPC_LOCKDOWN_CREDENTIAL,
    USESEND_PROVISION_TOKEN: process.env.USESEND_PROVISION_TOKEN,
    USESEND_TEAM_DAILY_SEND_LIMIT: process.env.USESEND_TEAM_DAILY_SEND_LIMIT,
    USESEND_TEAM_PER_MINUTE_SEND_LIMIT:
      process.env.USESEND_TEAM_PER_MINUTE_SEND_LIMIT,
    AWS_DEFAULT_REGION: process.env.AWS_DEFAULT_REGION,
    AWS_SES_ENDPOINT: process.env.AWS_SES_ENDPOINT,
    AWS_SNS_ENDPOINT: process.env.AWS_SNS_ENDPOINT,
    API_RATE_LIMIT: process.env.API_RATE_LIMIT,
    AUTH_EMAIL_RATE_LIMIT: process.env.AUTH_EMAIL_RATE_LIMIT,
    NEXT_PUBLIC_IS_CLOUD: process.env.NEXT_PUBLIC_IS_CLOUD,
    NEXT_PUBLIC_APP_VERSION: process.env.NEXT_PUBLIC_APP_VERSION,
    NEXT_PUBLIC_GIT_SHA: process.env.NEXT_PUBLIC_GIT_SHA,
    NEXT_PUBLIC_WARMUP_URL: process.env.NEXT_PUBLIC_WARMUP_URL,
    FOUNDER_EMAIL: process.env.FOUNDER_EMAIL,
    DISCORD_WEBHOOK_URL: process.env.DISCORD_WEBHOOK_URL,
    REDIS_URL: process.env.REDIS_URL,
    REDIS_KEY_PREFIX: process.env.REDIS_KEY_PREFIX,
    FROM_EMAIL: process.env.FROM_EMAIL,
    S3_COMPATIBLE_ACCESS_KEY: process.env.S3_COMPATIBLE_ACCESS_KEY,
    S3_COMPATIBLE_SECRET_KEY: process.env.S3_COMPATIBLE_SECRET_KEY,
    S3_COMPATIBLE_API_URL: process.env.S3_COMPATIBLE_API_URL,
    S3_COMPATIBLE_PUBLIC_URL: process.env.S3_COMPATIBLE_PUBLIC_URL,
    S3_COMPATIBLE_BUCKET: process.env.S3_COMPATIBLE_BUCKET,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_BASIC_PRICE_ID: process.env.STRIPE_BASIC_PRICE_ID,
    STRIPE_BASIC_USAGE_PRICE_ID: process.env.STRIPE_BASIC_USAGE_PRICE_ID,
    STRIPE_LEGACY_BASIC_PRICE_ID: process.env.STRIPE_LEGACY_BASIC_PRICE_ID,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_USER: process.env.SMTP_USER,
    CONTACT_BOOK_ID: process.env.CONTACT_BOOK_ID,
    EMAIL_CLEANUP_DAYS: process.env.EMAIL_CLEANUP_DAYS,
  },
  /**
   * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
   * useful for Docker builds.
   */
  skipValidation: process.env.SKIP_ENV_VALIDATION === "true",
  /**
   * Makes it so that empty strings are treated as undefined. `SOME_VAR: z.string()` and
   * `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,
});
