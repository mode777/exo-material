import type { ValidationIssue } from '../graph/validate'

export function ValidationPanel({ issues }: { issues: ValidationIssue[] }) {
  return (
    <section className="validation-panel" aria-label="Graph validation">
      <h2>Validation</h2>
      {issues.length === 0 ? (
        <p className="probe-ok">No graph issues.</p>
      ) : (
        <ul className="validation-list" aria-label="Validation issues">
          {issues.map((issue, index) => (
            <li
              key={`${issue.code}-${issue.nodeId ?? ''}-${issue.connectionId ?? ''}-${index}`}
              className={`validation-issue ${issue.severity}`}
              data-code={issue.code}
            >
              {issue.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
