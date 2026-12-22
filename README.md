# zachshames.com

My personal site. The portrait is drawn from exactly 20,000 strokes, and the same strokes rearrange
themselves as you scroll. Built with Astro, TypeScript and plain WebGL2.

## Run it

```sh
npm install
npm run dev
```

| Command           | What it does                                              |
| ----------------- | --------------------------------------------------------- |
| `npm run build`   | Type-check, then build to `dist/`                         |
| `npm test`        | Test the stroke formations and scroll timeline            |
| `npm run lint`    | Check with Biome (`npm run format` fixes)                 |
| `npm run engrave` | Redraw the portrait from `assets-src/portrait-cutout.png` |

## Where things are

- `src/data/` holds the site's résumé content. Start here to update text.
- `src/strokes/` is the drawing: formations, shaders, renderer, and the scroll timeline.
- `scripts/engrave.mjs` turns a photo cutout into strokes, the no-WebGL fallback and the share image.

## Contact email

Set `PUBLIC_CONTACT_EMAIL` to add an email link to the contact section. Locally, put it in `.env`
(see `.env.example`). For the live site, add it as a repository variable of the same name.

## Deploying

Pushing to `master` runs `.github/workflows/deploy.yml`. This needs **Settings → Pages → Source** set
to **GitHub Actions**, and the custom domain set on that same page.
