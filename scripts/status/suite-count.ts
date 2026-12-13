import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

type VitestReport = {
  readonly testResults: ReadonlyArray<{
    readonly name: string
    readonly assertionResults: ReadonlyArray<{ readonly status: string }>
  }>
}
type CountCheck = {
  readonly id: string
  readonly title: string
  readonly group: 'ci'
  readonly owner: string
  readonly verdict: 'pass'
  readonly value: number
  readonly unit: 'tests' | 'files'
  readonly evidence: ReadonlyArray<never>
  readonly testRef: { readonly file: 'test' }
  readonly measuredAt: string
}

export const checksFromReport = (report: VitestReport, repo: string, measuredAt: string): ReadonlyArray<CountCheck> => {
  const unitFiles = report.testResults.filter((file) => {
    const segments = file.name.replaceAll('\\', '/').split('/')
    return !segments.some((segment, index) => segment === 'test' && segments[index + 1] === 'e2e')
  })
  if (unitFiles.length === 0 || unitFiles.some((file) => file.assertionResults.length === 0)) {
    return []
  }

  const passed = unitFiles.flatMap((file) => file.assertionResults).filter((test) => test.status === 'passed').length
  if (passed === 0) {
    return []
  }

  const base = {
    group: 'ci',
    owner: repo,
    verdict: 'pass',
    evidence: [],
    testRef: { file: 'test' },
    measuredAt,
  } as const
  return [
    { ...base, id: `ci/count/tests/${repo}`, title: 'Unit tests passed', value: passed, unit: 'tests' },
    { ...base, id: `ci/count/files/${repo}`, title: 'Unit test files', value: unitFiles.length, unit: 'files' },
  ]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [repo, reportPath] = process.argv.slice(2)
  if (repo === undefined || reportPath === undefined) {
    throw new Error('Usage: suite-count.ts <repo> <vitest-report.json>')
  }
  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as VitestReport
  const checks = checksFromReport(report, repo, new Date().toISOString())
  process.stdout.write(`status_checks=${JSON.stringify(checks)}\n`)
}
