#!/usr/bin/env node
// Brings npm packages in line with the shared templates, or with --check reports where they differ.
//
//   node sync.js ../hownow ../segreg          write the templates into each package
//   node sync.js --check ../hownow ../segreg  report only; exits 1 if anything differs
//
// Each template file has a rule:
//   exact  the package's file must match the template, and is overwritten
//   lines  the package's file must contain every line of the template, and missing lines are appended
//   seed   written only if the package has no such file; after that it's the package's own
//
// package.json is never changed, only checked for the standard scripts and fields. Nothing is ever deleted:
// config files the templates replace (.prettierrc, .eslintrc, jest.config.js, .npmignore) are reported.
//
// A package can leave out template files it can't use, such as vitest.config.ts in a package whose framework has its
// own test runner: list them, one per line, in a .syncignore file (# starts a comment). Their replaced-file reports
// are left out too.

import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), 'templates');

const RULES = {
    '.gitattributes': 'exact',
    '.npmrc': 'exact',
    '.nvmrc': 'exact',
    'prettier.config.js': 'exact',
    '.husky/pre-commit': 'exact',
    '.husky/pre-push': 'exact',
    '.github/workflows/ci.yml': 'exact',
    '.github/workflows/publish.yml': 'exact',
    '.github/scripts/check-release.sh': 'exact',
    '.gitignore': 'lines',
    '.prettierignore': 'lines',
    'eslint.config.js': 'seed',
    'tsconfig.json': 'seed',
    'tsconfig.build.json': 'seed',
    'vitest.config.ts': 'seed',
    '.github/dependabot.yml': 'exact',
};

// The scripts the shared workflows and the release flow rely on: a string is the exact value, a RegExp must match
const SCRIPTS = {
    lint: null,
    typecheck: null,
    test: null,
    'test:coverage': null,
    build: null,
    'check:package': null,
    preversion: /^sh \.github\/scripts\/check-release\.sh && /,
    postversion: 'git push --follow-tags',
    'release:patch': 'npm version patch',
    'release:minor': 'npm version minor',
    'release:major': 'npm version major',
};
const FIELDS = ['exports', 'files', 'engines', 'repository', 'homepage'];

// Files the templates replace. Prettier and ESLint would read these instead of the templates', so they're reported.
const REPLACED = [
    ['.prettierrc', 'prettier.config.js'],
    ['.prettierrc.json', 'prettier.config.js'],
    ['.prettierrc.js', 'prettier.config.js'],
    ['.eslintrc', 'eslint.config.js'],
    ['.eslintrc.json', 'eslint.config.js'],
    ['.eslintrc.js', 'eslint.config.js'],
    ['.eslintrc.cjs', 'eslint.config.js'],
    ['jest.config.js', 'vitest.config.ts'],
    ['jest.config.ts', 'vitest.config.ts'],
    ['.npmignore', 'the "files" field in package.json'],
];

const args = process.argv.slice(2);
const check = args.includes('--check');
const packages = args.filter((a) => a !== '--check');
if (packages.length === 0) {
    console.error('Usage: node sync.js [--check] <package-dir>...');
    process.exit(2);
}

const lines = (text) => text.split('\n').filter((l) => l.trim() !== '');

let differences = 0;
for (const dir of packages.map((p) => resolve(p))) {
    const report = [];
    const note = (message) => {
        report.push(message);
        differences++;
    };

    const ignorePath = join(dir, '.syncignore');
    const ignored = new Set(
        existsSync(ignorePath)
            ? lines(readFileSync(ignorePath, 'utf8'))
                  .map((l) => l.trim())
                  .filter((l) => !l.startsWith('#'))
            : [],
    );

    for (const [file, rule] of Object.entries(RULES)) {
        if (ignored.has(file)) continue;
        const template = readFileSync(join(TEMPLATES, file), 'utf8');
        const target = join(dir, file);
        const current = existsSync(target) ? readFileSync(target, 'utf8') : null;
        let next = null;

        if (current === null) {
            note(`${file}: missing`);
            next = template;
        } else if (rule === 'exact' && current !== template) {
            note(`${file}: differs from the template`);
            next = template;
        } else if (rule === 'lines') {
            const have = new Set(lines(current).map((l) => l.trim()));
            const missing = lines(template).filter((l) => !have.has(l.trim()));
            if (missing.length > 0) {
                note(`${file}: missing ${missing.join(', ')}`);
                next = current.replace(/\n*$/, '\n') + missing.join('\n') + '\n';
            }
        }

        if (next !== null && !check) {
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, next);
            chmodSync(target, statSync(join(TEMPLATES, file)).mode);
        }
    }

    for (const [old, replacement] of REPLACED) {
        if (ignored.has(replacement)) continue;
        if (existsSync(join(dir, old))) note(`${old}: remove it, ${replacement} replaces it`);
    }

    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
        for (const [name, value] of Object.entries(SCRIPTS)) {
            const actual = pkg.scripts?.[name];
            if (actual === undefined) note(`package.json: no "${name}" script`);
            else if (value instanceof RegExp && !value.test(actual))
                note(`package.json: "${name}" should start with "sh .github/scripts/check-release.sh && "`);
            else if (typeof value === 'string' && actual !== value) note(`package.json: "${name}" should be "${value}"`);
        }
        for (const field of FIELDS) if (pkg[field] === undefined) note(`package.json: no "${field}"`);
    } else {
        note('package.json: missing');
    }

    const verb = check ? 'differs' : 'updated (package.json and files to remove are only reported)';
    console.log(report.length === 0 ? `✓ ${basename(dir)}` : `✗ ${basename(dir)} ${verb}:`);
    for (const line of report) console.log(`    ${line}`);
}

process.exit(check && differences > 0 ? 1 : 0);
