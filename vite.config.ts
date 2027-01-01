// Copyright (c) 2025 Cloudflare, Inc.
// Licensed under the MIT license found in the LICENSE.txt file or at:
//     https://opensource.org/license/mit

import cloudflare from '@cloudflare/oxlint-config/vite-plus'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig, lazyPlugins } from 'vite-plus'
import type { UserConfig as PackConfig } from 'vite-plus/pack'

const common: PackConfig = {
  format: ['esm', 'cjs'],
  // Bun is type-only in source, but emitted declarations import it.
  deps: { neverBundle: ['cloudflare:workers', 'bun'] },
  dts: true,
  sourcemap: true,
  clean: true,

  // ES2023 includes Explicit Resource Management. Note that the library does not actually use
  // the `using` keyword, but does use `Symbol.dispose`, and automatically polyfills it if it is
  // missing.
  target: 'es2023',

  // Works in browsers, Node, and Cloudflare Workers
  platform: 'neutral',

  treeshake: true,
  minify: false, // Keep readable for debugging
}

export default defineConfig({
  // Build each entry independently so the published runtime entry points stay self-contained.
  // In particular, workerd loads dist/index-workers.js directly and cannot resolve generated
  // shared chunks that are emitted when multiple entries are bundled together.
  pack: [
    {
      ...common,
      entry: ['src/index.ts'],
    },
    {
      ...common,
      entry: ['src/index-workers.ts'],
    },
    {
      ...common,
      entry: ['src/index-bun.ts'],
    },
  ],

  run: {
    tasks: {
      // `pnpm run build` runs this, then the same task in packages/capnweb-validate.
      pack: { command: ['vp pack', 'node scripts/check-dist-ascii.mjs'] },
    },
  },

  oxc: {
    target: 'es2022', // Transpile using syntax for browser compatibility
  },
  test: {
    globalSetup: ['__tests__/test-server.ts'],
    projects: [
      // Node.js
      {
        test: {
          name: 'node',
          // We throw flow-control test under Node only because it's testing straightforward
          // JavaScript -- no need to run it on every runtime. The limits tests are likewise
          // plain JavaScript receive-side guards, so Node coverage is sufficient.
          include: ['__tests__/index.test.ts', '__tests__/flow-control.test.ts',
                    '__tests__/limits.test.ts',
                    'packages/capnweb-validate/__tests__/**/*.test.ts'],
          environment: 'node',
        },
      },

      // Cloudflare Workers
      {
        plugins: lazyPlugins(() => [
          cloudflareTest({
            miniflare: {
              compatibilityDate: '2026-02-05',

              // Report a rejection as unhandled only if it still is once the microtask queue drains.
              // Without this, workerd reports every promise that rejects before its handler is
              // attached, and vitest fails the run.
              compatibilityFlags: ['unhandled_rejection_after_microtask_checkpoint'],

              // Define a backend worker to test server-side functionality. The tests will
              // talk to it over a service binding. (Only the workerd client tests will talk
              // to this, not Node nor browsers.)
              serviceBindings: {
                testServer: "test-server-workerd",
              },
              workers: [
                {
                  name: "test-server-workerd",
                  compatibilityDate: '2026-02-05',
                  modules: [
                    {
                      type: "ESModule",
                      path: "./__tests__/test-server-workerd.js",
                    },
                    {
                      type: "ESModule",
                      path: "./dist/index-workers.js",
                    },
                  ],
                  durableObjects: {
                    TEST_DO: "TestDo"
                  }
                }
              ]
            },
          }),
        ]),
        test: {
          name: 'workerd',
          // The Workers test plugin loses the source maps of files from Vitest's module cache, so failures
          // would point at the wrong line.
          fsModuleCache: false,
          include: ['__tests__/index.test.ts', '__tests__/workerd.test.ts'],
        },
      },

      // Browsers which natively support the `using` keyword (Explicit Resource Management).
      {
        oxc: {
          // Projects inherit the root config, whose target would transpile `using`.
          target: 'esnext',
        },
        test: {
          name: 'browsers-with-using',
          include: ['__tests__/index.test.ts'],
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [
              // Currently only Chromium supports this.
              { browser: 'chromium' },
            ],
            headless: true,
            screenshotFailures: false,  // there's nothing to screenshot
          },
        },
      },

      // Browsers with the `using` keyword transpiled to try/catch.
      {
        oxc: {
          target: 'es2022',
        },
        test: {
          name: 'browsers-without-using',
          include: ['__tests__/index.test.ts'],
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [
              // We re-test Chromium in this mode since it's likely users will want to serve the
              // same JavaScript to all browsers, so will have to use this mode until `using`
              // becomes widely available.
              { browser: 'chromium' },
              { browser: 'firefox' },
              { browser: 'webkit' },
            ],
            headless: true,
            screenshotFailures: false,  // there's nothing to screenshot
          },
        },
      },
    ],
  },

  check: {
    fmt: false, // The repo has no auto-formatter by choice.
  },

  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    // The docs site is an Astro project with generated types; `astro check` covers it.
    ignorePatterns: [...cloudflare.ignorePatterns, 'packages/docs/**'],
    // `test:types` type-checks the library and its public API. The runtime tests have never been
    // type-checked.
    options: { typeCheck: false },
    rules: {
      // Style only. Enabling these rewrites thousands of lines and conflicts with open pull requests.
      'eslint/curly': 'off',
      'eslint/eqeqeq': 'off',
      'eslint/no-useless-rename': 'off',
      'eslint/prefer-arrow-callback': 'off',
      'eslint/prefer-const': 'off',
      'eslint/prefer-object-has-own': 'off',
      'import/consistent-type-specifier-style': 'off',
      'import/no-duplicates': 'off',
      'import/no-namespace': 'off',
      'typescript/array-type': 'off',
      'typescript/consistent-type-imports': 'off',
      'typescript/no-duplicate-type-constituents': 'off',
      'typescript/no-unnecessary-type-assertion': 'off',
      'unicorn/catch-error-name': 'off',
      'unicorn/consistent-function-scoping': 'off',
      'unicorn/no-hex-escape': 'off',
      'unicorn/numeric-separators-style': 'off',
      'unicorn/prefer-at': 'off',
      'unicorn/prefer-import-meta-properties': 'off',
      'unicorn/prefer-number-properties': 'off',
      'unicorn/prefer-optional-catch-binding': 'off',
      'unicorn/prefer-single-call': 'off',
      'unicorn/prefer-string-replace-all': 'off',
      'unicorn/text-encoding-identifier-case': 'off',

      // An RPC system handles values of unknown type, and tells them apart with `any`, assertions
      // and `instanceof`.
      '@nkzw/no-instanceof': 'off',
      'quality/no-chained-type-assertions': 'off',
      'quality/no-reflect-apply': 'off',
      'quality/no-reflect-get': 'off',
      'quality/no-unknown-returns': 'off',
      'quality/no-unsafe-dictionary-type': 'off',
      'typescript/no-empty-object-type': 'off',
      'typescript/no-explicit-any': 'off',
      'typescript/no-non-null-assertion': 'off',
      'typescript/no-unsafe-argument': 'off',
      'typescript/no-unsafe-assignment': 'off',
      'typescript/no-unsafe-call': 'off',
      'typescript/no-unsafe-function-type': 'off',
      'typescript/no-unsafe-member-access': 'off',
      'typescript/no-unsafe-return': 'off',
      'typescript/no-unsafe-type-assertion': 'off',
      'typescript/use-unknown-in-catch-callback-variable': 'off',

      // The import, export and callback tables are sparse arrays with negative indexes.
      'typescript/no-array-delete': 'off',
      'typescript/no-for-in-array': 'off',

      // Existing patterns.
      'eslint/no-control-regex': 'off',
      'eslint/no-empty': ['error', { allowEmptyCatch: true }],
      'eslint/no-fallthrough': 'off', // Doesn't see that `satisfies never` ends the switch.
      'eslint/no-promise-executor-return': 'off',
      'eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      'quality/no-conditional-empty-object-spread': 'off',
      'typescript/no-unsafe-declaration-merging': 'off',
      'typescript/switch-exhaustiveness-check': 'off',
      'unicorn/no-invalid-fetch-options': 'off', // Misses that the method comes from the copied request.
    },
    overrides: [
      {
        // The preset enables this for TypeScript files, so it has to be turned off here.
        files: ['**/*.ts'],
        rules: { 'eslint/prefer-rest-params': 'off' },
      },
      {
        // Errors thrown by application callbacks are meant to become unhandled rejections here.
        files: ['src/core.ts', 'src/rpc.ts'],
        rules: { 'typescript/no-floating-promises': 'off' },
      },
      {
        // These have a few unused imports. Removing them conflicts with open pull requests.
        files: ['src/*.ts'],
        rules: { 'eslint/no-unused-vars': 'off' },
      },
      {
        // These pass around functions that don't use `this`.
        files: ['src/streams.ts', 'packages/capnweb-validate/src/**'],
        rules: { 'typescript/unbound-method': 'off' },
      },
      {
        files: ['**/__tests__/**'],
        rules: {
          'eslint/no-unsafe-optional-chaining': 'off',
          'eslint/no-unused-private-class-members': 'off',
          'eslint/no-unused-vars': 'off', // Unused sessions and stubs are kept for their side effects.
          'typescript/await-thenable': 'off', // Bun types `expect().rejects` as returning void.
          'unicorn/prefer-node-protocol': 'off',
          'unicorn/prefer-string-raw': 'off',
          'unicorn/prefer-structured-clone': 'off',
        },
      },
      {
        // Compiled, never run.
        files: ['__type-tests__/**'],
        rules: {
          'eslint/no-unused-expressions': 'off',
          'eslint/no-unused-vars': 'off',
          'typescript/no-floating-promises': 'off',
          'typescript/no-misused-promises': 'off',
        },
      },
      {
        // Demos, kept short.
        files: ['examples/**'],
        rules: {
          'eslint/no-unused-private-class-members': 'off',
          'react/button-has-type': 'off',
          'react/no-unescaped-entities': 'off',
          'react/use-memo': 'off',
          'typescript/no-floating-promises': 'off',
          'typescript/no-misused-promises': 'off',
        },
      },
    ],
  },
})
