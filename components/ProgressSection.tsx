import type { ScanProgress } from '../shared/scan';
import type { JobCheck } from '../shared/validate-job';
import { Section } from './Section';

interface ProgressSectionProps {
  checks: JobCheck[];
  scanning: boolean;
  progress: ScanProgress | null;
  canStart: boolean;
  startBlocker: string | null;
}

export function ProgressSection({ checks, scanning, progress, canStart, startBlocker }: ProgressSectionProps) {
  const done = progress ? progress.inspected + progress.failed : 0;
  const scanText = !scanning || !progress
    ? 'No scan is running.'
    : progress.stage === 'walking'
      ? `Searching folders. ${progress.discovered} images found.`
      : `Reading metadata ${done} of ${progress.discovered}.`;

  return (
    <Section
      step="05"
      title="Progress"
      description="Start processing stays off until the folders, settings, and a completed scan are ready."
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
          <span>{scanning ? 'Scanning' : 'Idle'}</span>
          <span>{scanning && progress?.stage === 'reading' && progress.discovered > 0 ? `${Math.round((done / progress.discovered) * 100)}%` : scanning ? '…' : '0%'}</span>
        </div>
        <p className="hint" role="status">
          {scanText}
        </p>
      </div>

      <button type="button" className="button primary wide" disabled={!canStart} aria-describedby="processing-note">
        Start processing
      </button>
      <p className="hint" id="processing-note">
        {startBlocker ?? 'Valid images are ready.'}
      </p>
    </Section>
  );
}
