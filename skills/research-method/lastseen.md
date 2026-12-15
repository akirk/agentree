# Last Seen

Last Seen: Finding Family After Slavery (informationwanted.org) holds about 5,000 "Information Wanted" ads placed in newspapers, many of them Black church papers, by people looking for family separated by slavery. Many have a volunteer transcription. A few obituaries of formerly enslaved people and letters too. `lastseen.mjs` searches it from the command line. No sign-in. It also works in unattended runs.

An ad often names the enslaver, the plantation or county, the children's names and the searcher's new home. Those are leads to plantation records, Freedmen's Bureau records and censuses.

Turn it on in `agentree.json`: `"archives": { "lastseen": { "enabled": true } }`.

## Commands

`node <plugin>/bin/lastseen.mjs`:

| Command | Does |
|---|---|
| `search [WORDS] [--place P] [--year YYYY] [--tag T] [--type ad\|obituary\|letter\|all] [--count N] [--page N]` | One line per ad: item id, date, title, newspaper, places searched. 20 at a time, up to 50. Ads only unless `--type` says otherwise |
| `show ID` | One item: date, newspaper, places searched, where the searcher lived, tags, summary, transcription, the page link and a citation. Takes the id `search` printed, or the item's link |

Search tips:
- `WORDS` searches every field, the transcription included: a surname, a first name, an enslaver's name, a word like `blacksmith`.
- Search the enslaver's surname too. People were often listed under it, and many took or dropped it after freedom.
- `--place` matches the places searched: a county (`Franklin County`) or a state abbreviation (`TN`). `--year` matches the issue year.
- `--tag` takes the site's tags, such as `sold south`, `changed name`, `forced migration`. The list is at informationwanted.org/items/tags.

## Rules

- An ad is a lead, not proof. The searcher wrote from memory, often decades later. Confirm names and places in other records before adding a fact.
- The transcription is by volunteers. Open the item page and read the ad image before quoting a word that matters. The adapter doesn't fetch images (the site asks robots not to); ask the user to save one if needed ("Images you download yourself" in `browser.md`).
- One request per command. On a 429 it stops and refuses the site for 30 minutes. Log every 429.
- Credit the newspaper and Last Seen when you quote an ad. `show` ends with the site's citation.

## Tips

- In the ledger, the source is the citation from `show`.
- Log each search in the coverage file: the words, place and year searched, and how many hits.
