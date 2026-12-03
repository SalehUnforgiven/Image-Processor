import { Section } from './Section';

interface ReportSectionProps {
  outputDir: string | null;
}

const COUNTS = [
  ['Discovered', '—'],
  ['Processed', '—'],
  ['Failed', '—'],
  ['Skipped', '—'],
  ['Duration', '—'],
] as const;

export function ReportSection({ outputDir }: ReportSectionProps) {
  return (
    <Section
      step="06"
      title="Report"
      description="Totals, failures, and the output location will be filled in when a batch finishes."
    >
      <dl className="stats">
        {COUNTS.map(([label, value]) => (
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
    </Section>
  );
}
