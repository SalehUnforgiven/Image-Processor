import type { JobCheck } from '../shared/validate-job';
import { Section } from './Section';

interface ProgressSectionProps {
  checks: JobCheck[];
}

export function ProgressSection({ checks }: ProgressSectionProps) {
  return (
    <Section
      step="05"
      title="Progress"
      description="One failed image will not stop the rest of the batch. Progress will update here while a run is active."
    >
      <ul className="checks">
        {checks.map((check) => (
          <li className={check.ok ? 'check ok' : 'check'} key={check.id}>
            <span className="mark" aria-hidden="true" />
            <span>{check.label}</span>
            <span className="sr">{check.ok ? 'Ready' : 'Needed'}</span>
          </li>
        ))}
      </ul>

      <div className="progress-block">
        <div className="progress-head">
          <span>Idle</span>
          <span>0%</span>
        </div>
        <progress max={100} value={0} aria-label="Processing progress" />
        <p className="hint">No batch is running.</p>
      </div>

      <button
        type="button"
        className="button primary wide"
        disabled
        aria-describedby="processing-note"
        title="Available after scanning and processing are connected"
      >
        Start processing
      </button>
      <p className="hint" id="processing-note">
        Scanning and processing are not connected yet.
      </p>
    </Section>
  );
}
