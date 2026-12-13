import { describe, expect, it } from 'vitest'
import { checksFromReport } from '../../scripts/status/suite-count'

describe('checksFromReport', () => {
  it('counts passing unit tests and files while excluding test/e2e results', () => {
    const checks = checksFromReport({
      testResults: [
        { name: '/repo/test/first.test.ts', assertionResults: [{ status: 'passed' }, { status: 'failed' }] },
        { name: 'C:\\repo\\test\\second.test.ts', assertionResults: [{ status: 'passed' }] },
        { name: '/repo/test/e2e/smoke.test.ts', assertionResults: [{ status: 'passed' }] },
        { name: 'C:\\repo\\test\\e2e\\browser.test.ts', assertionResults: [{ status: 'passed' }] },
      ],
    }, 'mx-redstone', '2026-12-13T00:00:00.000Z')

    expect(checks).toMatchObject([
      { id: 'ci/count/tests/mx-redstone', title: 'Unit tests passed', group: 'ci', owner: 'mx-redstone', verdict: 'pass', value: 2, unit: 'tests' },
      { id: 'ci/count/files/mx-redstone', title: 'Unit test files', group: 'ci', owner: 'mx-redstone', verdict: 'pass', value: 2, unit: 'files' },
    ])
  })

  it('returns no checks when there are no unit files, a file has no tests, or no test passes', () => {
    expect(checksFromReport({ testResults: [] }, 'mx-redstone', '2026-12-13T00:00:00.000Z')).toEqual([])
    expect(checksFromReport({ testResults: [{ name: '/repo/test/empty.test.ts', assertionResults: [] }] }, 'mx-redstone', '2026-12-13T00:00:00.000Z')).toEqual([])
    expect(checksFromReport({ testResults: [
      { name: '/repo/test/passing.test.ts', assertionResults: [{ status: 'passed' }] },
      { name: '/repo/test/empty.test.ts', assertionResults: [] },
    ] }, 'mx-redstone', '2026-12-13T00:00:00.000Z')).toEqual([])
    expect(checksFromReport({ testResults: [{ name: '/repo/test/failing.test.ts', assertionResults: [{ status: 'failed' }] }] }, 'mx-redstone', '2026-12-13T00:00:00.000Z')).toEqual([])
    expect(checksFromReport({ testResults: [{ name: '/repo/test/e2e/smoke.test.ts', assertionResults: [{ status: 'passed' }] }] }, 'mx-redstone', '2026-12-13T00:00:00.000Z')).toEqual([])
  })
})
