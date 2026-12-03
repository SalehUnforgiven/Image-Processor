import type { JobFailure, JobProgress, JobSummary } from '../shared/job';
import type { ScanProgress } from '../shared/scan';
import type { JobCheck } from '../shared/validate-job';
import { Section } from './Section';

interface ProgressSectionProps {
  checks: JobCheck[];
  scanning: boolean;
  progress: ScanProgress | null;
  canStart: boolean;
  startBlocker: string | null;
  processing: boolean;
  jobProgress: JobProgress | null;
  jobSummary: JobSummary | null;
  jobError: string | null;
  jobFailures: JobFailure[];
  onStart: () => void;
}

export function ProgressSection({
  checks,
  scanning,
  progress,
  canStart,
  startBlocker,
  processing,
  jobProgress,
  jobSummary,
  jobError,
  jobFailures,
  onStart,
}: ProgressSectionProps) {
  const done = progress ? progress.inspected + progress.failed : 0;
  const scanText = !scanning || !progress
    ? 'No scan is running.'
    : progress.stage === 'walking'
      ? `Searching folders. ${progress.discovered} images found.`
      : `Reading metadata ${done} of ${progress.discovered}.`;
  const processed = jobProgress ? jobProgress.succeeded + jobProgress.failed : 0;
  const jobPercent = jobProgress && jobProgress.total > 0 ? Math.round((processed / jobProgress.total) * 100) : processing ? 0 : null;
  const statusText = processing
    ? jobProgress
      ? `Processing ${processed} of ${jobProgress.total}${jobProgress.currentFile ? `: ${jobProgress.currentFile}` : '.'}`
      : 'Processing…'
    : jobError
      ? jobError
      : jobSummary
        ? `Finished. ${jobSummary.succeeded} succeeded, ${jobSummary.failed} failed, ${jobSummary.outputFiles} files written.`
        : scanText;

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
          <span>{processing ? 'Processing' : scanning ? 'Scanning' : jobSummary ? 'Finished' : 'Idle'}</span>
          <span>{jobPercent !== null ? `${jobPercent}%` : scanning && progress?.stage === 'reading' && progress.discovered > 0 ? `${Math.round((done / progress.discovered) * 100)}%` : scanning ? '…' : '0%'}</span>
        </div>
        {processing ? <progress max={100} value={jobPercent ?? 0} aria-label="Processing progress" /> : null}
        <p className="hint" role="status">
          {statusText}
        </p>
      </div>

      <button type="button" className="button primary wide" disabled={!canStart} aria-describedby="processing-note" onClick={onStart}>
        {processing ? 'Processing…' : 'Start processing'}
      </button>
      <p className="hint" id="processing-note">
        {processing ? 'A processing job is already running.' : jobError ?? startBlocker ?? 'Valid images are ready.'}
      </p>
      {jobFailures.length > 0 ? (
        <ul className="warnings">
          {jobFailures.map((failure) => (
            <li key={`${failure.relativePath}:${failure.error}`}>
              {failure.relativePath}: {failure.error}
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}
