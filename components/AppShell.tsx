'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, fetchHealth } from '../lib/api';
import { cancelJob, createJob, readJobEvents } from '../lib/jobs';
import { cancelScan, checkFolder, createScan, readScanEvents } from '../lib/scans';
import { createDefaultJobDraft } from '../shared/defaults';
import type { FolderPurpose } from '../shared/desktop';
import type { JobDraft, OutputSettings, ResizeSettings } from '../shared/types';
import type { JobFailure, JobProgress, JobSummary } from '../shared/job';
import type { ScanCompletePayload, ScanImageRecord, ScanProgress, ScanSummary } from '../shared/scan';
import { assessJobDraft, canStartProcessing, startProcessingBlocker, type ProcessingReadiness } from '../shared/validate-job';
import { DimensionsSection } from './DimensionsSection';
import { FolderSection } from './FolderSection';
import { FormatsSection } from './FormatsSection';
import { ProgressSection } from './ProgressSection';
import { ReportSection } from './ReportSection';
import { StructureSection } from './StructureSection';

type ApiState = { status: 'checking' } | { status: 'online'; version: string } | { status: 'offline' };

interface ScanState {
  phase: 'idle' | 'scanning' | 'completed' | 'cancelled' | 'error';
  progress: ScanProgress | null;
  summary: ScanSummary | null;
  images: ScanImageRecord[];
  note: string | null;
  warnings: string[];
  error: string | null;
}

interface JobState {
  phase: 'idle' | 'running' | 'completed' | 'cancelled' | 'error';
  progress: JobProgress | null;
  summary: JobSummary | null;
  note: string | null;
  error: string | null;
  failures: JobFailure[];
}

const IDLE_JOB: JobState = {
  phase: 'idle',
  progress: null,
  summary: null,
  note: null,
  error: null,
  failures: [],
};

const IDLE_SCAN: ScanState = {
  phase: 'idle',
  progress: null,
  summary: null,
  images: [],
  note: null,
  warnings: [],
  error: null,
};

export function AppShell() {
  const [draft, setDraft] = useState<JobDraft>(() => createDefaultJobDraft());
  const [apiState, setApiState] = useState<ApiState>({ status: 'checking' });
  const [desktopAvailable, setDesktopAvailable] = useState<boolean | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [outputError, setOutputError] = useState<string | null>(null);
  const [inputReady, setInputReady] = useState(false);
  const [outputReady, setOutputReady] = useState(true);
  const [outputExists, setOutputExists] = useState<boolean | null>(null);
  const [scan, setScan] = useState<ScanState>(IDLE_SCAN);
  const [job, setJob] = useState<JobState>(IDLE_JOB);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancellingJob, setCancellingJob] = useState(false);
  const scanIdRef = useRef<string | null>(null);
  const jobIdRef = useRef<string | null>(null);
  const cancelJobRequestedRef = useRef(false);
  const jobLockRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    setDesktopAvailable(typeof window.desktop !== 'undefined');
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function check(): Promise<void> {
      const timeout = new AbortController();
      const timer = window.setTimeout(() => timeout.abort(), 4000);
      try {
        const health = await fetchHealth(timeout.signal);
        if (!cancelled) setApiState({ status: 'online', version: health.version });
      } catch {
        if (!cancelled) setApiState({ status: 'offline' });
      } finally {
        window.clearTimeout(timer);
      }
    }

    void check();
    const interval = window.setInterval(() => {
      void check();
    }, 4000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      abortRef.current?.abort();
      const scanId = scanIdRef.current;
      if (scanId) void cancelScan(scanId).catch(() => undefined);
    };
  }, []);

  async function browse(target: FolderPurpose): Promise<void> {
    if (!window.desktop || browsing || scan.phase === 'scanning') return;
    setBrowsing(true);
    setDialogError(null);
    try {
      const selected = await window.desktop.selectDirectory(target);
      if (!selected) return;
      setDraft((current) =>
        target === 'input' ? { ...current, inputDir: selected } : { ...current, outputDir: selected },
      );
      if (target === 'input') {
        setInputError(null);
        setInputReady(false);
        setScan(IDLE_SCAN);
        setJob(IDLE_JOB);
      } else {
        setOutputError(null);
        setOutputExists(null);
        setOutputReady(false);
        setScan((previous) => ({ ...previous, error: null }));
        setJob(IDLE_JOB);
      }
      try {
        const result = await checkFolder({ role: target, path: selected });
        if (target === 'input') setInputReady(true);
        else {
          setOutputExists(result.exists);
          setOutputReady(true);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The folder could not be checked.';
        if (target === 'input') setInputError(message);
        else setOutputError(message);
      }
    } catch (error) {
      console.error(error);
      setDialogError('Could not open the folder dialog.');
    } finally {
      setBrowsing(false);
    }
  }

  async function startScan(): Promise<void> {
    const current = draftRef.current;
    if (!current.inputDir || starting || scan.phase === 'scanning') return;
    setStarting(true);
    setCancelling(false);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const created = await createScan(
        { inputDir: current.inputDir, outputDir: current.outputDir },
        controller.signal,
      );
      scanIdRef.current = created.scanId;
      setScan({ ...IDLE_SCAN, phase: 'scanning' });
      setStarting(false);
      await readScanEvents(created.scanId, controller.signal, {
        onProgress: (progress) => {
          setScan((previous) => ({ ...previous, phase: 'scanning', progress }));
        },
        onComplete: (payload) => {
          setScan(scanFromPayload(payload));
        },
        onError: (message) => {
          setScan({ ...IDLE_SCAN, phase: 'error', error: message });
        },
      });
    } catch (error) {
      if (isAbort(error)) return;
      const message = error instanceof Error ? error.message : 'The scan could not be started.';
      setScan((previous) => ({ ...previous, phase: 'error', error: message }));
    } finally {
      scanIdRef.current = null;
      abortRef.current = null;
      setStarting(false);
      setCancelling(false);
    }
  }

  function cancelCurrentScan(): void {
    const scanId = scanIdRef.current;
    if (!scanId) return;
    setCancelling(true);
    void cancelScan(scanId).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) return;
      const message = error instanceof ApiError ? error.message : 'Could not cancel the scan.';
      setScan((previous) => ({ ...previous, error: message }));
      setCancelling(false);
    });
  }

  async function startJob(): Promise<void> {
    console.info('[START:CLICK]');
    if (jobLockRef.current || job.phase === 'running' || !canStart) {
      console.info('[START:VALIDATION]', { accepted: false });
      return;
    }
    const current = draftRef.current;
    if (!current.inputDir || !current.outputDir) {
      console.info('[START:VALIDATION]', { accepted: false });
      return;
    }
    jobLockRef.current = true;
    console.info('[START:VALIDATION]', { accepted: true, inspected: scan.summary?.inspected ?? 0 });
    cancelJobRequestedRef.current = false;
    jobIdRef.current = null;
    setCancellingJob(false);
    setJob({
      phase: 'running',
      progress: {
        total: scan.summary?.inspected ?? 0,
        succeeded: 0,
        failed: 0,
        currentFile: '',
      },
      summary: null,
      note: null,
      error: null,
      failures: [],
    });
    try {
      const created = await createJob(current);
      jobIdRef.current = created.jobId;
      console.info('[START:API]', { status: 202, jobId: created.jobId });
      if (cancelJobRequestedRef.current) void requestJobCancel(created.jobId);
      await readJobEvents(created.jobId, new AbortController().signal, {
        onProgress: (progress) => {
          setJob((previous) => ({ ...previous, phase: 'running', progress }));
        },
        onComplete: (payload) => {
          setJob({
            phase: payload.status === 'cancelled' ? 'cancelled' : 'completed',
            progress: null,
            summary: payload.summary,
            note: payload.note,
            error: null,
            failures: payload.failures,
          });
        },
        onError: (message) => {
          console.error('[START:ERROR]', message);
          setJob((previous) => ({ ...previous, phase: 'error', error: message }));
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Processing could not be started.';
      console.error('[START:ERROR]', message);
      setJob((previous) => ({ ...previous, phase: 'error', error: message }));
    } finally {
      jobLockRef.current = false;
      jobIdRef.current = null;
      cancelJobRequestedRef.current = false;
      setCancellingJob(false);
    }
  }

  function cancelCurrentJob(): void {
    cancelJobRequestedRef.current = true;
    setCancellingJob(true);
    const jobId = jobIdRef.current;
    if (!jobId) return;
    void requestJobCancel(jobId);
  }

  function requestJobCancel(jobId: string): void {
    void cancelJob(jobId).catch((error: unknown) => {
      if (error instanceof ApiError && (error.status === 404 || error.status === 409)) return;
      const message = error instanceof ApiError ? error.message : 'Could not cancel processing.';
      setJob((previous) => ({ ...previous, error: message }));
      setCancellingJob(false);
    });
  }

  function updateResize(resize: ResizeSettings): void {
    setDraft((current) => ({ ...current, resize }));
  }

  function updateFormats(formats: OutputSettings): void {
    setDraft((current) => ({ ...current, formats }));
  }

  const scanning = scan.phase === 'scanning';
  const apiOnline = apiState.status === 'online';
  const readiness: ProcessingReadiness = {
    draft,
    inputReady,
    outputReady,
    inputError,
    outputError,
    scanPhase: scan.phase,
    inspectedCount: scan.summary?.inspected ?? 0,
    scanInProgress: scanning || starting,
    processing: job.phase === 'running',
  };
  const canStart = canStartProcessing(readiness);
  const processing = job.phase === 'running';
  const scanDisabled =
    !apiOnline ||
    browsing ||
    starting ||
    scanning ||
    processing ||
    !draft.inputDir ||
    !inputReady ||
    !outputReady ||
    inputError !== null ||
    outputError !== null;
  const statusClass =
    apiState.status === 'online' ? 'status online' : apiState.status === 'offline' ? 'status offline' : 'status checking';
  const statusLabel =
    apiState.status === 'online'
      ? `API connected · v${apiState.version}`
      : apiState.status === 'offline'
        ? 'API offline'
        : 'Checking API…';

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <span className="logo" aria-hidden="true">
              IP
            </span>
            <div>
              <h1>Image Processor</h1>
              <p>Local batch resize and conversion. Original files stay untouched.</p>
            </div>
          </div>
          <p className={statusClass} role="status">
            <span className="dot" aria-hidden="true" />
            {statusLabel}
          </p>
        </div>
      </header>

      <div className="page">
        <div className="layout">
          <div className="settings">
            <FolderSection
              inputDir={draft.inputDir}
              outputDir={draft.outputDir}
              desktopAvailable={desktopAvailable}
              browsing={browsing}
              scanning={scanning}
              starting={starting}
              processing={processing}
              cancelling={cancelling}
              scanDisabled={scanDisabled}
              dialogError={dialogError}
              inputError={inputError}
              outputError={outputError}
              outputExists={outputExists}
              scanError={scan.error}
              progress={scan.progress}
              summary={scan.summary}
              images={scan.images}
              resize={draft.resize}
              note={scan.note}
              warnings={scan.warnings}
              onBrowseInput={() => {
                void browse('input');
              }}
              onBrowseOutput={() => {
                void browse('output');
              }}
              onScan={() => {
                void startScan();
              }}
              onCancel={cancelCurrentScan}
            />
            <StructureSection
              preserveFolderStructure={draft.preserveFolderStructure}
              includeParentFolderName={draft.includeParentFolderName}
              onPreserveFolderStructureChange={(value) =>
                setDraft((current) => ({ ...current, preserveFolderStructure: value }))
              }
              onIncludeParentFolderNameChange={(value) =>
                setDraft((current) => ({ ...current, includeParentFolderName: value }))
              }
            />
            <DimensionsSection resize={draft.resize} onChange={updateResize} />
            <FormatsSection formats={draft.formats} onChange={updateFormats} />
          </div>
          <aside className="summary">
            <ProgressSection
              checks={assessJobDraft(draft)}
              scanning={scanning}
              progress={scan.progress}
              canStart={canStart}
              startBlocker={startProcessingBlocker(readiness)}
              processing={processing}
              jobProgress={job.progress}
              jobSummary={job.summary}
              jobError={job.error}
              jobFailures={job.failures}
              jobPhase={job.phase}
              cancelling={cancellingJob}
              onStart={() => {
                void startJob();
              }}
              onCancel={cancelCurrentJob}
            />
            <ReportSection
              outputDir={draft.outputDir}
              summary={scan.summary}
              note={job.note ?? (job.summary ? null : scan.note)}
              job={job.summary}
              jobPhase={job.phase}
              jobError={job.error}
            />
          </aside>
        </div>
      </div>
    </div>
  );
}

function scanFromPayload(payload: ScanCompletePayload): ScanState {
  return {
    phase: payload.status === 'cancelled' ? 'cancelled' : 'completed',
    progress: null,
    summary: payload.summary,
    images: payload.images,
    note: payload.note,
    warnings: payload.warnings,
    error: null,
  };
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
