/**
 * test/brittle/media/helpers-renderer.js
 *
 * rendererTest(name, fn): brittle's test(), except that any error thrown
 * inside the test becomes a failing assertion.
 *
 * Why this exists: while OpenTUI's test renderer (createTestRenderer) is
 * active, an error thrown out of a test is swallowed. brittle then reports
 * "0/0 pass" and exits 0 — so a broken test looks green, including inside
 * `npm test`. Confirmed with isolation probes:
 *
 *   test renderer + thrown error      ->  "# tests = 0/0 pass", exit 0   (false green)
 *   shell + thrown error              ->  "# tests = 0/0 pass", exit 0   (false green)
 *   shell + failing t.fail() assertion ->  "not ok", exit 1              (correct)
 *
 * Catching inside the test turns every thrown error into the correctly
 * reported kind. Use this for every test that creates a test renderer.
 */

import test from 'brittle'

/**
 * @param {string} name
 * @param {(t: import('brittle').Test) => Promise<void> | void} fn
 */
export function rendererTest (name, fn) {
  return test(name, async (t) => {
    try {
      await fn(t)
    } catch (error) {
      t.fail(`test threw instead of asserting: ${error && error.stack ? error.stack : String(error)}`)
    }
  })
}
