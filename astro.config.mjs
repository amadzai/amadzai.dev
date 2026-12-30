// @ts-check
import { defineConfig, envField, fontProviders } from "astro/config";

import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

// Where the Chat reaches lulu. To use one on this computer, set LULU_URL in the shell, such as
// LULU_URL=http://localhost:8000 pnpm dev. The security policy below allows this address, so the two can't disagree.
const LULU_URL = new URL(process.env.LULU_URL || "https://lulu.amadzai.dev")
  .origin;

// Cloudflare's bot check, which the Chat loads when lulu asks for it.
const TURNSTILE_URL = "https://challenges.cloudflare.com";

// https://astro.build/config
export default defineConfig({
  site: "https://amadzai.dev",
  // Lists every page for search engines; robots.txt and the head point to it.
  integrations: [sitemap()],
  // A Content Security Policy: only this site's own files, the inline scripts and styles Astro hashes,
  // and Cloudflare's Web Analytics beacon (injected on the live site) may load. The Chat may connect to lulu
  // and show Cloudflare's bot check.
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        `connect-src 'self' https://cloudflareinsights.com ${LULU_URL}`,
        `frame-src ${TURNSTILE_URL}`,
        "base-uri 'none'",
        "form-action 'none'",
        "object-src 'none'",
      ],
      scriptDirective: {
        resources: [
          "'self'",
          "https://static.cloudflareinsights.com",
          TURNSTILE_URL,
        ],
      },
      styleDirective: {
        // Inline style attributes, such as each pill's colour. They can't run code.
        resources: [
          "'self'",
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
  fonts: [
    {
      name: "Jost",
      cssVariable: "--font-jost",
      provider: fontProviders.fontsource(),
      weights: [400, 500, 800],
      styles: ["normal"],
      subsets: ["latin"],
      fallbacks: ["sans-serif"],
    },
  ],
  vite: {
    plugins: [tailwindcss()],
    define: { LULU_URL: JSON.stringify(LULU_URL) },
  },
  env: {
    schema: {
      // Read-only, public-repo token for Recent commits. Build time only: a secret never reaches the client.
      GITHUB_TOKEN: envField.string({ context: "server", access: "secret" }),
    },
  },
});
