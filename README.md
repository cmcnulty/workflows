# workflows

Shared GitHub Actions workflows and config for my npm packages, so that each one is built, tested, released and
documented the same way. A change made here reaches every package.

| What                                | Where                              |
| ----------------------------------- | ---------------------------------- |
| CI: checks, then the Pages site     | `.github/workflows/npm-ci.yml`     |
| Releases: staged npm publish        | `.github/workflows/npm-publish.yml`|
| Config files every package shares   | `templates/`                       |
| Copy the templates, or check drift  | `sync.js`                          |

## What a package gets

- **CI** on every push to `main` and every pull request: `lint`, `typecheck`, `test:coverage`, `build` and
  `check:package` on Node 22 and 24
- **A GitHub Pages site** on every push to `main`: the package's demo (`npm run demo:build`, written to `site/`),
  with the coverage report and badges at `/coverage/`. A package with no demo gets a page that links to the report
- **One-command releases**: `npm run release:patch` (or `minor`, `major`) checks it's on an up-to-date `main`,
  checks lint, types and tests, bumps the version and pushes the tag. The tag stages the release on npm through trusted publishing, with provenance, and
  creates the GitHub Release. You put it live by approving it with 2FA on npmjs.com
- **The same tooling**: Vitest, ESLint and Prettier, TypeScript, husky hooks, Dependabot

## Adding a package

1. `node sync.js ../the-package` copies in the templates and lists what's left: missing npm scripts and
   `package.json` fields, and old config files to remove (`.prettierrc`, `.eslintrc`, `jest.config.js`,
   `.npmignore`). Fill those in, then `node sync.js --check ../the-package` should pass
2. Turn on GitHub Pages, deployed by GitHub Actions:
   `gh api -X POST repos/cmcnulty/<repo>/pages -f build_type=workflow`
3. On npmjs.com, open the package's settings and add a trusted publisher: GitHub Actions, user `cmcnulty`, the
   repository, workflow `publish.yml`, no environment. Leave "npm publish" and "npm dist-tag" **unchecked**, so
   CI can only stage releases
4. Add the badges to the README:

   ```md
   [![CI](https://github.com/cmcnulty/<repo>/actions/workflows/ci.yml/badge.svg)](https://github.com/cmcnulty/<repo>/actions/workflows/ci.yml)
   [![Coverage](https://cmcnulty.github.io/<repo>/coverage/badges/lines.svg)](https://cmcnulty.github.io/<repo>/coverage/)
   [![npm](https://img.shields.io/npm/v/<package>)](https://www.npmjs.com/package/<package>)
   ```

5. After the first release goes through CI, set the package on npmjs.com to require 2FA and disallow tokens

## The npm scripts the workflows use

| Script          | Needed  | Notes                                                         |
| --------------- | ------- | ------------------------------------------------------------- |
| `lint`          | yes     | `eslint . && prettier --check .`                              |
| `test:coverage` | yes     | Writes `coverage/`, with the badges in `coverage/badges/`     |
| `build`         | yes     |                                                               |
| `test`          | yes     | Run before a release                                          |
| `preversion`    | yes     | Starts with `sh .github/scripts/check-release.sh && `, then lint, types and tests |
| `typecheck`     | if any  |                                                               |
| `check:package` | if any  | `publint --strict && attw --pack` with the right profile      |
| `demo:build`    | if any  | Must write the site to `site/`                                |

Coverage is reported, not enforced: there's no threshold that fails CI.

## How the templates are kept in step

`node sync.js [--check] <package-dir>...` applies one rule per file:

- **exact**: must match the template, and is overwritten. `.gitattributes`, `.npmrc`, `.nvmrc`,
  `prettier.config.js`, the husky hooks, the `publish.yml` caller and `.github/scripts/check-release.sh`
- **lines**: must contain every line of the template. `.gitignore`, `.prettierignore`
- **seed**: written if missing, then it's the package's own. `eslint.config.js`, `tsconfig.json`,
  `tsconfig.build.json`, `vitest.config.ts`, the `ci.yml` caller (which can pass inputs) and `dependabot.yml`

It never changes `package.json` or deletes anything; it reports them.

## Changing the workflows

Packages call `npm-ci.yml@v1` and `npm-publish.yml@v1`, so a change here reaches them only when the `v1` tag moves.
Try a change on a branch first by pointing one package's caller at it (`@my-branch`), then move the tag:

```bash
git tag -f v1 && git push -f origin v1
```

A change that needs packages to change too (a new required script, say) is `v2`.

Releases come from `main` only. `check-release.sh` stops `npm run release:*` on any other branch, or when `main`
isn't in step with GitHub. As a backstop, `npm-publish.yml` fails before publishing if the tagged commit isn't
on `main`.

npm's trusted publishing checks the **calling** workflow, so each package's trusted publisher names its own
`publish.yml`, never `npm-publish.yml`.
