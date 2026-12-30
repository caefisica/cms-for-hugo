# Contributing

## Set up

```sh
mise install
bun install
```

## Check a change

```sh
bun run check
```

The check runs TypeScript, the unit tests, the admin build and the end-to-end
Hugo publication verification. Run it before sending a pull request.

The GitHub target verification pushes to a real branch. Run it only when the
publishing target changed:

```sh
GITHUB_TOKEN="$(gh auth token)" bun run verify:github
```

## Submit

Keep a change focused. Include the verification output in the pull request when
a check cannot run in continuous integration.
