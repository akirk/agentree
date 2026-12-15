# Local record archive

Every record image you download goes into the archive (`paths.archive`, default `research/archive`) and stays there. Never delete it: better readers can re-read it later, and you won't have to fetch it again.

## Where it lives

- Keep it **out of git** (images are large). Add the folder to `.gitignore`.
- If you work in git worktrees, point `paths.archive` at one shared folder with an absolute path or `~`, e.g. `"archive": "~/Research/archive"`. A relative path would give each worktree its own archive.

## Layout

```
<archive>/
  <site>/                     e.g. familysearch, antenati
    <volume>/                 film number or register id (as in the register maps)
      <prefix>-<n>.jpg        image n of the volume, 1-based; prefix defaults to the volume name
      images.txt              optional: line n = the archive's id for image n (e.g. a FamilySearch ARK)
    by-id/
      <online id>.jpg         single images fetched by id, outside any volume
  exports/                    other downloads, e.g. tree exports: <YYYY-MM-DD>-<n>.<ext>
```

Image numbers match the archive's own viewer, so `1234567-2256.jpg` is image 2256 of film 1234567 and a ledger `image` field can name it directly. Readers read straight from the volume folder.

## Commands

`node <plugin>/bin/archive.mjs`, with the archive from the nearest `agentree.json` (or `--root PATH`):

| Command | Does |
|---|---|
| `list` | Every `site/volume` with its image count |
| `have SITE/VOLUME [PREFIX]` | Archived image numbers as ranges, e.g. `95-135, 170-215` |
| `missing SITE/VOLUME FROM TO [PREFIX]` | Numbers in that span not yet archived; fetch only these |
| `path SITE/VOLUME N [PREFIX]` | Where image N goes |

Use `have` for the "archived" part of a coverage row, and `missing` before a download so nothing is fetched twice.
