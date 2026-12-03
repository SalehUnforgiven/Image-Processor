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
  jobPhase: 'idle' | 'running' | 'completed' | 'cancelled' | 'error';
  cancelling: boolean;
  onStart: () => void;
  onCancel: () => void;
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
  jobPhase,
  cancelling,
  onStart,
  onCancel,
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
    ? cancelling
      ? 'Cancelling…'
      : jobProgress
        ? `Processing ${processed} of ${jobProgress.total}${jobProgress.currentFile ? `: ${jobProgress.currentFile}` : '.'}`
        : 'Processing…'
    : jobPhase === 'cancelled'
      ? 'Processing was cancelled.'
      : jobError
        ? jobError
        : jobSummary
          ? `Finished. ${jobSummary.succeeded} succeeded, ${jobSummary.failed} failed, ${jobSummary.outputFiles} files written.`
          : scanText;
  const stageLabel = processing ? 'Processing' : jobPhase === 'cancelled' ? 'Cancelled' : scanning ? 'Scanning' : jobSummary ? 'Finished' : 'Idle';

  return (
    <Section
      step="05"
      title="Progress"
      description="Start processing stays off until the folders, settings, and a completed scan are ready."
    >
      <ul className="checks">
        {checks.map((check) => (
          <li className={check.ok ? 'check ok' : 'check'} key={check.id}>
            <span className="mark" aria-hidden="true">
              {check.ok ? (
                <svg viewBox="0 0 16 16" width="14" height="14">
                  <path
                    d="M3.2 8.3 6.3 11.2 12.8 4.6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" width="14" height="14">
                  <circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.2" />
                </svg>
              )}
            </span>
            <span>{check.label}</span>
            <span className="sr">{check.ok ? 'Ready' : 'Needed'}</span>
          </li>
        ))}
      </ul>

      <div className="progress-block">
        <div className="progress-head">
          <span>{stageLabel}</span>
          <span>{jobPercent !== null ? `${jobPercent}%` : scanning && progress?.stage === 'reading' && progress.discovered > 0 ? `${Math.round((done / progress.discovered) * 100)}%` : scanning ? '…' : '0%'}</span>
        </div>
        {processing ? <progress max={100} value={jobPercent ?? 0} aria-label="Processing progress" /> : null}
        <p className="hint" role="status">
          {statusText}
        </p>
      </div>

      {processing ? (
        <button type="button" className="button wide" onClick={onCancel} disabled={cancelling}>
          {cancelling ? 'Cancelling…' : 'Cancel processing'}
        </button>
      ) : (
        <button type="button" className="button primary wide" disabled={!canStart} aria-describedby="processing-note" onClick={onStart}>
          Start processing
        </button>
      )}
      <p className="hint" id="processing-note">
        {processing ? 'Cancel stops after the current image. Finished files are kept.' : jobPhase === 'cancelled' ? 'Processing was cancelled.' : jobError ?? startBlocker ?? 'Valid images are ready.'}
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
