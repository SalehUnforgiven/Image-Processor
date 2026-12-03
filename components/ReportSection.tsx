import { formatBytes, formatDuration } from '../lib/format';
import type { ScanSummary } from '../shared/scan';
import { Section } from './Section';

interface ReportSectionProps {
  outputDir: string | null;
  summary: ScanSummary | null;
  note: string | null;
}

export function ReportSection({ outputDir, summary, note }: ReportSectionProps) {
  const rows: Array<[string, string]> = [
    ['Discovered', summary ? String(summary.discovered) : '—'],
    ['Inspected', summary ? String(summary.inspected) : '—'],
    ['Failed', summary ? String(summary.failed) : '—'],
    ['Unsupported', summary ? String(summary.unsupported) : '—'],
    ['Source size', summary ? formatBytes(summary.totalBytes) : '—'],
    ['Duration', summary ? formatDuration(summary.durationMs) : '—'],
  ];

  return (
    <Section step="06" title="Report" description="Totals from the latest scan. Processing results will be added later.">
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
      {note ? <p className="note">{note}</p> : null}
    </Section>
  );
}
