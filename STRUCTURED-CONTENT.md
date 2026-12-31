# Structured Content on the Frescopa demo

One authored entry (an offer, a story, an event, a house) shows up on the website and in the app with no code change and no copy-paste. The website gets it as server-rendered HTML, so search engines and AI answers see the full content in the first response. The app reads the same JSON.

## Where things live

| What | Where |
|---|---|
| Schemas (edit in the Schema Editor) | `models/*.json` in git, `/.da/forms/schemas/*.json` in Experience Workspace |
| Entries | `/en/<type>/<slug>.json` (`houses`, `events`, `offers`, `stories`); the page is `/en/<type>/<slug>` |
| Collections (hand-picked, ordered lists) | `/en/data/collections/{offers,events,houses,stories}` |
| Singletons | `/en/data/membership`, `/en/data/support-faq`, `/en/data/whats-new` |
| App screens | `/en/data/app/{home,offers,events,houses,circle}` (schema `screen`) |
| Web templates | `json2html/{offer,event,story,house,membership,support,whats-new}.html` (Mustache) |
| Site data layer | `scripts/sc.js` |
| App | [scdemos/frescopa-sc-app](https://github.com/scdemos/frescopa-sc-app) (`npm start`, open http://localhost:4400/) |
| Replaced authored pages and sheets | `/archive/...` in Experience Workspace |

An entry and its page share a path: `/en/offers/member-week` is the page, `/en/offers/member-week.json` is the same entry as JSON for the app. Add `.json` to any detail page and you get its content. Entries reference each other by that path: an event's `house` is `/en/houses/new-york`, a collection's `items` are entry paths. Data that isn't a page (collections, app screens, the membership, FAQ and updates documents) stays under `/en/data/`. `scripts/sc.js` still accepts the older `/en/data/<type>/<slug>` form.

When the Workflow tool is opened from the Structured Content form editor, **Open preview** opens the entry's `.json` URL. Workflows opened from the page editor keep the regular page preview URL.

## Which pages are authored and which come from SC

The site keeps a few authored pages for what authors want to lay out freely, and every one of them pulls its lists from SC:

| Page | Authored | From SC |
|---|---|---|
| Home (`/en/`) | hero, stats, steps, quote, campaign | stories, offers and events collections |
| `/en/offers` | hero, fine print | offers collection |
| `/en/experiences`, `/en/events` | hero, tiles, video | events collection |
| `/en/locations` | hero, intro | houses collection |
| `/en/stories` | hero | stories collection |
| `/en/booking`, `/en/support/contact`, `/en/support/policies` | everything (forms, policies) | none |

Location listing cards display each entry's `data.image.src` with `data.image.alt`, using lazy-loaded, optimized photos. Cards without a photo keep their decorative artwork. Numbered badges still correspond to the map pins; no authoring changes are required.

These pages are rendered entirely from SC by JSON2HTML: every story, event, offer and house, plus `/en/membership` (`/en/data/membership`), `/en/support` (`/en/data/support-faq`) and `/en/whats-new` (`/en/data/whats-new`).

Archived to `/archive/` in Experience Workspace: products, cart and collections (the Edge Commerce story), Studio and its journeys, explore, guides, press, concierge and the membership sub-pages. Links to them were repointed. The commerce code (`scripts/products.js`, `scripts/cart.js`, the cart and product blocks, worker logic) is still in the repo but unused by any page; CloneIt and the CDN worker depend on parts of it.

## How a page gets rendered

```
Experience Workspace (SC editor)
  └─ /en/offers/member-week.json             ← preview / publish
        ├─ JSON2HTML overlay (content.overlay in the site config)
        │    /en/offers/member-week  ← json2html/offer.html → hero, offer-summary,
        │                               cards, table, faq blocks; the normal EDS page
        ├─ Listing blocks (catalog, events, locations) read a collection
        └─ App reads the JSON and the SC query index
```

JSON2HTML config (`POST https://json2html.adobeaem.workers.dev/config/scdemos/demo-sc/main`) maps
`/en/{stories,events,offers,houses}/` to `https://main--demo-sc--scdemos.aem.page/en/<type>/{{id}}.json` (the entry at the same path), and the exact paths `/en/membership`, `/en/support`, `/en/whats-new` to their documents under `/en/data/`.
Paths that don't match get a 404 from the worker, so authored pages are unaffected.

Rich text in the JSON (story body, event details, FAQ answers) is cleaned by the EDS pipeline when the page is previewed: scripts, iframes, forms, event handlers and `javascript:` links are dropped (checked with a test entry). The app runs its own allowlist sanitizer.

## Publishing an entry

1. Edit the entry in the SC editor, then preview and publish it.
2. Preview and publish its page path (`/en/offers/member-week`), so JSON2HTML renders the new HTML.
3. Reindex: `POST https://sc-api.aem.services/{preview|live}/scdemos/demo-sc/query.json` with `{"paths":["en/offers/member-week"]}`. `POST https://sc-api.aem.services/source/scdemos/demo-sc/<path>.json` does preview, publish and reindex in one call.

Listing pages and the app pick up changes on the next load: they read the JSON directly.

## Sidekick Edit routing

The Sidekick's `editUrlPattern` opens `tools/sidekick/edit.html` on the site's main preview origin. The router reads the public, non-sensitive `sc.setup.json` to resolve singleton page paths to their source documents, then checks the source JSON for `metadata.schemaName` and an object-valued `data` field.

- Structured documents open in `https://da.live/form#/<org>/<site>/<document-path>`.
- Regular pages and missing JSON sources open in `https://da.live/edit#/<org>/<site>/<page-path>` (Canvas for EW-enabled sites). A listing such as `/en/locations` is not treated as structured just because its children are.
- Network, authorization, configuration and invalid-JSON errors stop routing and display an error instead of opening the wrong editor.

Deploy the router, setup file and Sidekick configuration together to `main` before using Edit. The router derives the organization and site from its AEM hostname. To test uncommitted changes locally, open `http://localhost:3000/tools/sidekick/edit.html?org=scdemos&site=sc-clone-test#/en/locations/new-york` directly; test `/en/locations` for regular editing and `/en/support` for a mapped singleton when its source document exists. The router only reads content; it does not save, preview or publish it.

## Query index (app)

`https://sc-api.aem.services/preview/scdemos/demo-sc/query.json?q=schemaName:event house:new-york` returns the full nested JSON of every matching entry. GraphQL works too: `q={ results(q: "schemaName:offer") { data { path data } } }`. The app's house screen uses it for "what's on here".

## Demo script (10 minutes)

1. **The model.** Open the Schema Editor (Experience Workspace → Apps → Manage Schemas) and show `offer`: nested objects, arrays of objects, enums, patterns, image fields.
2. **One document, deep structure.** Open `/en/offers/member-week` in the SC editor. The outline shows the glance rows, four highlights with links, a tier comparison table and five FAQs, all one document.
3. **Same entry, web page.** Open https://main--demo-sc--scdemos.aem.page/en/offers/member-week and view source: the whole page is in the first HTML response, built from the entry by JSON2HTML and decorated by the site's own blocks.
4. **Same entry, app.** In a clone of scdemos/frescopa-sc-app run `npm start` and open http://localhost:4400/. The home screen is the `screen` document `/en/data/app/home`; reorder its sections in the SC editor and reload the app.
5. **Change once, see it twice.** Edit the Member Week headline, preview the entry and the page. The website and the app both show it.
6. **References.** Open `/en/events/open-house` ("Where" resolves the house entry), then `/en/houses/new-york` (lists only the events at that house). In the app, the house screen finds its events through the query index.
7. **Lists without copy-paste.** `/en/offers`, `/en/events`, `/en/locations` and the home page's events list read collections. Reorder `/en/data/collections/events` and reload.

## Known limits

- Location detail pages use the entry's optional `data.image` (`src` and `alt`) in the hero and image metadata. Without a source URL, the hero stays text-only. `data.gallery` is not rendered.
- Image fields are rendered with a path prefix in the Mustache templates, so images must be uploaded to Experience Workspace (relative `./media_…` values). Absolute asset URLs (for example from AEM Assets) would need template changes.
- JSON-LD is still built in the browser by `scripts/schema.js` from the rendered blocks. Mustache escapes values as HTML, so emitting JSON-LD from the templates needs a JSON-safe escaping approach first.
- The site is English only; the German pages were archived.
