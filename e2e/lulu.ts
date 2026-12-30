import type { Page } from "@playwright/test";

export const LULU = "https://lulu.amadzai.dev";

const settings = {
  assistant_name: "Lulu",
  owner_name: "Amad",
  suggested_questions: [
    "What is Amad working on now?",
    "What does Amad do outside work?",
  ],
  contact: { label: "Book a call", url: "https://cal.com/amadzai" },
  limits: { message_chars: 120, turns: 6 },
};

// Answers lulu's settings request at the network edge, so the tests never reach the real one.
export async function fakeSettings(page: Page): Promise<void> {
  await page.route(`${LULU}/config`, (route) =>
    route.fulfill({
      json: settings,
      headers: { "access-control-allow-origin": "*" },
    }),
  );
}
