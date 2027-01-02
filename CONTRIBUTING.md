# Contributing

1. Pick an issue labelled `ready` and comment on it, so two people do not do the same work. Take one area at a time: if someone is already working in that area, pick another.
2. Fork the repository, unless you are a maintainer, then branch from `main` as `area/short-name`, for example `ride/rear-brake`.
3. Keep the pull request to one area from the table in `CLAUDE.md`.
4. Run that area's checks, then open the pull request with the problem first and the solution second.
5. A maintainer reviews and merges. A merge goes live within minutes, so say in the pull request if something needs a closer look.

## Screenshots

A pull request takes a core set of scenes, plus the scenes of the routes, bikes and features it changes. A file that could show anywhere, or that `client/scripts/pick-scenes.mjs` does not know, takes every scene. The job log lists the scenes and why. Add the `full screenshots` label to take every scene; `main` takes them all every night.

To take the same pick locally, run `SINCE=origin/main npm run screenshots` in `client`. Without `SINCE` it takes every scene.

If you use a coding agent, it should read `CLAUDE.md` first. The skills in `.claude/skills` cover models, ride feel, multiplayer, graphics, screens and the logo.

By contributing you agree that your work is released under the MIT licence. Only submit work that you made or have the right to share, and list outside assets in `CREDITS.md`.
