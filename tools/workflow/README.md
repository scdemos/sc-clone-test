# Workflow

The plugin stores workflow definitions, per-page runs, and notifications under
`/.da/workflows`. It uses the site's AEM admin ping response to select the content
store, sharing detection with Frescopa Studio:

- Helix 6: `https://api.aem.live/{org}/sites/{site}/source/...`, with JSON request
  bodies and folder listings ending in `/`.
- Legacy DA: `https://admin.da.live/source/{org}/{site}/...`, with multipart
  writes and the DA `/list` endpoint.

All requests use the Experience Workspace SDK's authenticated `daFetch`.
Preview and Publish steps use the corresponding API for the detected site. On
Helix 6, a page whose source exists as `<path>.json` (structured content) is
previewed and published as `<path>.json`; other pages use the path without an
extension.
Storage errors are displayed instead of being treated as an empty workflow list
or a missing run.

Stop deletes the current page's run record from the detected store. A missing
record (404) is already stopped; other failures keep the workflow visible.
On Helix 6, the legacy DA DELETE endpoint can return 410: this is not a successful
stop and must not be ignored.
