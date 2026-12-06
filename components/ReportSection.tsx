import { formatBytes, formatDuration } from '../lib/format';
import type { JobFailure, JobSummary } from '../shared/job';
import type { ScanSummary } from '../shared/scan';
import { Section } from './Section';

interface ReportSectionProps {
  outputDir: string | null;
  summary: ScanSummary | null;
  note: string | null;
  failures: JobFailure[];
  job: JobSummary | null;
  jobPhase: 'idle' | 'running' | 'completed' | 'cancelled' | 'error';
  jobError: string | null;
}

export function ReportSection({ outputDir, summary, note, failures, job, jobPhase, jobError }: ReportSectionProps) {
  const rows: Array<[string, string]> = job
    ? [
        ['Processed', String(job.total)],
        ['Succeeded', String(job.succeeded)],
        ['Failed', String(job.failed)],
        ['Output files', String(job.outputFiles)],
        ['Duration', formatDuration(job.durationMs)],
      ]
    : [
        ['Discovered', summary ? String(summary.discovered) : '—'],
        ['Inspected', summary ? String(summary.inspected) : '—'],
        ['Failed', summary ? String(summary.failed) : '—'],
        ['Unsupported', summary ? String(summary.unsupported) : '—'],
        ['Source size', summary ? formatBytes(summary.totalBytes) : '—'],
        ['Duration', summary ? formatDuration(summary.durationMs) : '—'],
      ];

  return (
    <Section
      step="06"
      title="Report"
      description={
        jobPhase === 'cancelled'
          ? 'Processing was cancelled. Images that had already finished were kept.'
          : jobPhase === 'error'
            ? 'Processing failed before it could finish.'
            : job
              ? 'Results from the latest processing job.'
              : 'Totals from the latest scan. Start processing to write resized images.'
      }
    >
      <dl className="stats">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div>
          <dt>Output</dt>
          <dd title={outputDir ?? undefined}>{outputDir ?? 'Not selected'}</dd>
        </div>
      </dl>
      {jobError ? <p className="error" role="alert">{jobError}</p> : null}
      {note ? <p className="note">{note}</p> : null}
      {failures.length > 0 ? (
        <ul className="warnings">
          {failures.map((failure) => (
            <li key={`${failure.relativePath}:${failure.error}`}>
              {failure.relativePath}: {failure.error}
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}
