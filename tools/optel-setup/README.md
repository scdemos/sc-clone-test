# Optel panels for the demo

Adds the **Optel Page Insights** and **Optel Improve Impact** panels to this site in Experience Workspace. Both panels read the demo traffic sheet `/optel/fake-data`, so every page shows believable numbers. The panels label those numbers as synthetic.

```bash
node tools/optel-setup/install.mjs            # dry run: shows what would change
node tools/optel-setup/install.mjs --apply    # makes the changes
```

You need write access to `scdemos/sc-clone-test` in Experience Workspace. The script signs in with `da-auth-helper`, or uses `DA_TOKEN` if it's set.

| What it changes | Where |
|---|---|
| `/optel/fake-data` sheet, from `fake-data.json` | Experience Workspace content. It stays source only: not previewed or published, so it's not on the public site. |
| Library rows "Optel Page Insights" and "Optel Improve Impact" | Site config, `library` sheet. The other rows and sheets are left as they are. |

Running it again changes nothing: an existing sheet is kept unless you pass `--force`, and existing rows are skipped. To remove the panels, delete the two library rows.

**Demo traffic in the sheet:** about 7.6M visits and 2.76 pages per visit a month, matching the RFP traffic table. Many visitors land deep, on the city properties and offers. Visits come from search, direct, paid, AI assistants (growing), email and app deep links. Speed is at Edge Delivery levels. Authors can edit the tabs (`site`, `sources`, `pages`, `scenarios`…) in Experience Workspace.
