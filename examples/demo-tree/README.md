# Demo tree

A made-up family (Corvino, from the made-up towns of Valdoro and Montecerro, later in Hartford) for trying the tree viewer. Every person, date and record here is invented. 66 people over nine generations, with second cousins who married, a second marriage, an unmarried couple and parents not yet found.

Open it online at <https://pmaiorana.github.io/agentree/examples/demo-tree/tree.html>, or open `tree.html` in a browser. Things to try:

- Click a person for their details, then "Center the tree on" them.
- Click the relationship under a name ("Nora’s great-grandmother  How?") to see how they're related, or pick any two people.
- Switch to Fan to see Nora's ancestors in rings.

Links that open straight to a view:

- `tree.html#related/walter-brandt-1930/carlo-ferrante-1905`: two people related by marriage
- `tree.html#related/joseph-corvino-1925/rose-lanza-1928`: second cousins who married
- `tree.html#centered/antonio-corvino-1890`: the tree centered on Antonio
- `tree.html#fan/nora-corvino-1992`: the fan chart

`tree.html` is built from `tree.json`. After a change to either, or to the viewer, rebuild it from the repo root:

```
node bin/tree.mjs view examples/demo-tree/tree.html --file examples/demo-tree/tree.json --from nora-corvino-1992
```
