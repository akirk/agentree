# Demo tree: the Roosevelts

The family of Franklin, Eleanor and Theodore Roosevelt, built from Wikidata: 143 people, with all their ancestors five generations up, the Roosevelt line back to Claes van Rosenvelt (in New Amsterdam by 1650), and their children. Everyone in it has died. Each person's one record is their Wikidata page. The data is Wikidata's, not checked against records, so treat it as a demo, not research.

Open it online at <https://pmaiorana.github.io/agentree/examples/demo-tree/tree.html>, or open `tree.html` in a browser. It starts from Anna, Franklin and Eleanor's daughter. Things to try:

- Click a person for their details, then "Center the tree on" them.
- Click the relationship under a name ("Anna’s mother  How?") to see how they're related, or pick any two people.
- Switch to Fan: Anna's Roosevelt lines on both sides meet at Nicholas Roosevelt.

Links that open straight to a view:

- `tree.html#related/franklin-delano-roosevelt-1882/eleanor-roosevelt-1884`: Franklin and Eleanor, fifth cousins once removed
- `tree.html#related/franklin-delano-roosevelt-1882/theodore-roosevelt-1858`: Franklin and Theodore, fifth cousins
- `tree.html#centered/theodore-roosevelt-1858`: the tree centered on Theodore
- `tree.html#fan/anna-roosevelt-halsted-1906`: the fan chart

To rebuild, from the repo root:

```
node examples/demo-tree/from-wikidata.mjs examples/demo-tree/tree.json
node bin/tree.mjs view examples/demo-tree/tree.html --file examples/demo-tree/tree.json --from anna-roosevelt-halsted-1906
```

After a change to the viewer, run only the second line. A test fails while `tree.html` is out of date.
