import sitemap from "@astrojs/sitemap";
import { defineConfig, envField } from "astro/config";

export default defineConfig({
  site: "https://zachshames.com",
  integrations: [sitemap()],
  devToolbar: { enabled: false },
  env: {
    schema: {
      PUBLIC_CONTACT_EMAIL: envField.string({
        context: "client",
        access: "public",
        optional: true,
      }),
    },
  },
});
