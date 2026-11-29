import type { APIRoute } from "astro";
import mark from "../assets/mark.svg?raw";

// The favicon is the logo's drawing with rounded corners, like an app icon, so it fills the round badge
// search results put it in. The logo in the top bar and footer stays square.
const rounded = mark
  .replace(
    /^<svg([^>]*)>/,
    '<svg$1><clipPath id="round"><rect width="16" height="16" rx="3.5"/></clipPath><g clip-path="url(#round)">',
  )
  .replace(/<\/svg>\s*$/, "</g></svg>");

export const GET = (() =>
  new Response(rounded, {
    headers: { "Content-Type": "image/svg+xml" },
  })) satisfies APIRoute;
