# SlaveVoyages adapter

SlaveVoyages (www.slavevoyages.org) holds named enslaved people, enslavers and slave-ship voyages. Two sets of people:

- **US coastwise manifests** (`us`, about 94,000 people): people shipped between US ports, mostly to New Orleans, 1807–1860. A manifest lists each person's name, sex, age, height and color, the ship and the captain. The manifest image may also name the shipper (the enslaver sending them). Strong for people sold from Virginia, Maryland and the Carolinas to the Deep South.
- **African Origins** (`african`, about 75,000 people): Africans taken off slave ships by anti-slave-trade courts, with the African name they gave.

The site has no documented API. The adapter runs in a browser tab on the site and calls the site's own API with the token the site gives every visitor (`browser.md`). If the site changes, the adapter may break; say so to the user instead of working around it. No account is needed.

Terms: the site says some content is under CC BY-NC 3.0 (no commercial use). Credit SlaveVoyages and the original manifest.

Turn it on in `agentree.json`: `"archives": { "slavevoyages": { "enabled": true } }`.

## Steps

1. Open a tab on www.slavevoyages.org (any page). On a Mac: `safari.mjs open https://www.slavevoyages.org/`.
2. Paste `browser/page.js`, then `browser/slavevoyages.js`, each as one evaluate call. Re-paste after the tab navigates or reloads. On a Mac, `safari.mjs run slavevoyages 'CODE'` loads them itself (`browser.md`).
3. Search, then open what matters. Each call is one request; pause about a second between calls.

| Helper | Does |
|---|---|
| `people(name, opts)` | Named enslaved people whose recorded name contains `name`: `{ total, page, people }`. Each has id, name, sex, age, height, voyage (ship, from, to, year), enslavers, source titles. `opts`: `dataset` (`'us'` or `'african'`), `gender` (`'male'` or `'female'`), `years` (`[1830, 1840]`, year of arrival), `page`, `size` (up to 50, default 20) |
| `person(id)` | One person in full, with the sources' full references |
| `enslavers(name, opts)` | Enslavers (captains, shippers, owners) whose name contains `name`, with their voyages and the first 5 people. `opts`: `page`, `size` |
| `enslaver(id, opts)` | One enslaver: every voyage, the sources, and named people 100 at a time (`opts`: `{ from: 101 }` for the next 100) |
| `voyage(id)` | One voyage: ship, departure and landing dates, places, enslavers, every named person on board, sources, and the voyage's page link |

Example: `return await agentree.sv.people('Rossi', { dataset: 'us', years: [1830, 1840] })`.

## Search tips

- Names are as the clerk wrote them, usually "Surname, Given". Search the given name alone too: many people have no surname, or the enslaver's.
- A whole family often travels on one manifest. Open the voyage to see who was shipped with someone, in manifest order.
- An enslaver named on a manifest is a lead to their own records: deeds, probate, plantation records.
- The same enslaver can have more than one record (a captain listed under two ids). Search the name, not only the id.

## Rules

- A row here is a lead, not proof. It is a transcription of a manifest. The manifest itself is at the US National Archives (Record Group 36, microfilm M1895 for New Orleans inward); find the image before adding a fact.
- `status` and `fate` can be generic or wrong on US manifests (some say "Sent out of Sierra Leone"). Trust the manifest, not those fields.
- One request per call, a second apart. A 429 comes back as `HTTP 429 ...`: stop and wait 30 minutes. Log every 429.
- Credit SlaveVoyages and the manifest when you quote a record. People and enslavers have no page of their own; cite the voyage link and the manifest.

## Tips

- In the ledger, the source is the manifest (from the `sources` bib). Put the voyage link in the notes as where you found it.
- Log each search in the coverage file: the name, filters and how many hits.
