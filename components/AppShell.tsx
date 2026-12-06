'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, fetchHealth } from '../lib/api';
import { cancelJob, createJob, readJobEvents } from '../lib/jobs';
import { cancelScan, checkFolder, createScan, readScanEvents } from '../lib/scans';
import { createDefaultJobDraft } from '../shared/defaults';
import type { FolderPurpose } from '../shared/desktop';
import type { CropSettings, JobDraft, OutputSettings, ProcessingMode, ResizeSettings } from '../shared/types';
import type { JobFailure, JobProgress, JobSummary } from '../shared/job';
import type { ScanCompletePayload, ScanImageRecord, ScanProgress, ScanSummary } from '../shared/scan';
import { resolveTheme, THEME_STORAGE_KEY, type ThemeName } from '../shared/theme';
import { coerceJobDraft, serializeUserSettings } from '../shared/user-settings';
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

const SETTINGS_SAVE_DELAY_MS = 400;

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
  const [settingsReady, setSettingsReady] = useState(false);
  const [theme, setTheme] = useState<ThemeName>('light');
  const scanIdRef = useRef<string | null>(null);
  const jobIdRef = useRef<string | null>(null);
  const cancelJobRequestedRef = useRef(false);
  const jobLockRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const folderCheckRef = useRef({ input: 0, output: 0 });
  const draftRef = useRef(draft);
  const dirtyRef = useRef(false);
  const settingsReadyRef = useRef(false);
  const savedSnapshotRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  draftRef.current = draft;

  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    function apply(): void {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      const next = resolveTheme(stored, media.matches);
      document.documentElement.dataset.theme = next;
      setTheme(next);
    }
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setDesktopAvailable(typeof window.desktop !== 'undefined');

    async function restore(): Promise<void> {
      if (typeof window.desktop?.loadSettings !== 'function') {
        savedSnapshotRef.current = serializeUserSettings(draftRef.current);
        return;
      }
      try {
        const loaded = coerceJobDraft(await window.desktop.loadSettings());
        if (cancelled || dirtyRef.current) return;
        savedSnapshotRef.current = serializeUserSettings(loaded);
        draftRef.current = loaded;
        setDraft(loaded);
        if (loaded.outputDir !== null) setOutputReady(false);
        void verifyRestoredFolders(loaded, () => !cancelled, {
          currentPath: (role) => (role === 'input' ? draftRef.current.inputDir : draftRef.current.outputDir),
          acceptInput: (error) => {
            setInputError(error);
            setInputReady(error === null);
          },
          acceptOutput: (exists, error) => {
            setOutputError(error);
            setOutputExists(exists);
            setOutputReady(error === null);
          },
        });
      } catch {
        console.error('[settings] Could not load settings.');
        savedSnapshotRef.current = serializeUserSettings(draftRef.current);
      }
    }

    void restore().finally(() => {
      if (cancelled) return;
      settingsReadyRef.current = true;
      setSettingsReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!settingsReady || typeof window.desktop?.saveSettings !== 'function') return;
    const serialized = serializeUserSettings(draft);
    if (serialized === null || serialized === savedSnapshotRef.current) return;
    const timer = window.setTimeout(() => {
      if (saveTimerRef.current === timer) saveTimerRef.current = null;
      void persistSettings(draft, serialized);
    }, SETTINGS_SAVE_DELAY_MS);
    saveTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (saveTimerRef.current === timer) saveTimerRef.current = null;
    };
  }, [draft, settingsReady]);

  useEffect(() => {
    function flush(): void {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (!settingsReadyRef.current || typeof window.desktop?.flushSettings !== 'function') return;
      const current = draftRef.current;
      const serialized = serializeUserSettings(current);
      if (serialized === null || serialized === savedSnapshotRef.current) return;
      try {
        if (window.desktop.flushSettings(current)) savedSnapshotRef.current = serialized;
      } catch {
        console.error('[settings] Could not save settings.');
      }
    }

    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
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

  async function applySelectedFolder(target: FolderPurpose, selected: string): Promise<void> {
    const generation = ++folderCheckRef.current[target];
    editDraft((current) =>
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
      if (folderCheckRef.current[target] !== generation) return;
      const currentPath = target === 'input' ? draftRef.current.inputDir : draftRef.current.outputDir;
      if (currentPath !== selected) return;
      if (target === 'input') setInputReady(true);
      else {
        setOutputExists(result.exists);
        setOutputReady(true);
      }
    } catch (error) {
      if (folderCheckRef.current[target] !== generation) return;
      const currentPath = target === 'input' ? draftRef.current.inputDir : draftRef.current.outputDir;
      if (currentPath !== selected) return;
      const message = error instanceof Error ? error.message : 'The folder could not be checked.';
      if (target === 'input') setInputError(message);
      else setOutputError(message);
    }
  }

  async function browse(target: FolderPurpose): Promise<void> {
    if (!window.desktop || browsing || scan.phase === 'scanning') return;
    setBrowsing(true);
    setDialogError(null);
    try {
      const selected = await window.desktop.selectDirectory(target);
      if (!selected) return;
      await applySelectedFolder(target, selected);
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

  function chooseTheme(next: ThemeName): void {
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    setTheme(next);
  }

  function resetSettings(): void {
    if (browsing || starting || scan.phase === 'scanning' || job.phase === 'running') return;
    editDraft(() => createDefaultJobDraft());
    setDialogError(null);
    setInputError(null);
    setOutputError(null);
    setInputReady(false);
    setOutputReady(true);
    setOutputExists(null);
    setScan(IDLE_SCAN);
    setJob(IDLE_JOB);
  }

  function editDraft(update: (current: JobDraft) => JobDraft): void {
    dirtyRef.current = true;
    const next = update(draftRef.current);
    draftRef.current = next;
    setDraft(next);
  }

  function updateResize(resize: ResizeSettings): void {
    editDraft((current) => ({ ...current, resize }));
  }

  function updateProcessingMode(processingMode: ProcessingMode): void {
    editDraft((current) => ({ ...current, processingMode }));
  }

  function updateCrop(crop: CropSettings): void {
    editDraft((current) => ({ ...current, crop }));
  }

  function updateFormats(formats: OutputSettings): void {
    editDraft((current) => ({ ...current, formats }));
  }

  async function persistSettings(current: JobDraft, serialized: string): Promise<void> {
    if (typeof window.desktop?.saveSettings !== 'function') return;
    try {
      const saved = await window.desktop.saveSettings(current);
      if (saved) savedSnapshotRef.current = serialized;
    } catch {
      console.error('[settings] Could not save settings.');
    }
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
              <p>Resize, crop, and convert folders of images on this computer, leaving every original file untouched.</p>
            </div>
          </div>
          <div className="header-tools">
            <button
              type="button"
              className="button ghost"
              onClick={resetSettings}
              disabled={browsing || starting || scanning || processing}
            >
              Reset settings
            </button>
            <div className="theme-switch" role="group" aria-label="Color theme">
              <button
                type="button"
                className={theme === 'light' ? 'active' : undefined}
                aria-pressed={theme === 'light'}
                onClick={() => chooseTheme('light')}
              >
                Light
              </button>
              <button
                type="button"
                className={theme === 'dark' ? 'active' : undefined}
                aria-pressed={theme === 'dark'}
                onClick={() => chooseTheme('dark')}
              >
                Dark
              </button>
            </div>
            <p className={statusClass} role="status">
              <span className="dot" aria-hidden="true" />
              {statusLabel}
            </p>
          </div>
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
              processingMode={draft.processingMode}
              crop={draft.crop}
              resize={draft.resize}
              note={scan.note}
              warnings={scan.warnings}
              onBrowseInput={() => {
                void browse('input');
              }}
              onBrowseOutput={() => {
                void browse('output');
              }}
              onDropFolder={(target, folderPath) => {
                if (browsing || scanning || starting || processing) return;
                setDialogError(null);
                void applySelectedFolder(target, folderPath);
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
                editDraft((current) => ({ ...current, preserveFolderStructure: value }))
              }
              onIncludeParentFolderNameChange={(value) =>
                editDraft((current) => ({ ...current, includeParentFolderName: value }))
              }
            />
            <DimensionsSection
              resize={draft.resize}
              processingMode={draft.processingMode}
              crop={draft.crop}
              images={scan.images}
              inputDir={draft.inputDir}
              onResize={updateResize}
              onProcessingMode={updateProcessingMode}
              onCrop={updateCrop}
            />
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
              failures={job.failures}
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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

interface RestoredFolderChecks {
  currentPath: (role: FolderPurpose) => string | null;
  acceptInput: (error: string | null) => void;
  acceptOutput: (exists: boolean | null, error: string | null) => void;
}

async function verifyRestoredFolders(
  saved: JobDraft,
  isActive: () => boolean,
  checks: RestoredFolderChecks,
): Promise<void> {
  await Promise.all([
    saved.inputDir === null
      ? Promise.resolve()
      : verifyRestoredFolder('input', saved.inputDir, isActive, checks),
    saved.outputDir === null
      ? Promise.resolve()
      : verifyRestoredFolder('output', saved.outputDir, isActive, checks),
  ]);
}

async function verifyRestoredFolder(
  role: FolderPurpose,
  folderPath: string,
  isActive: () => boolean,
  checks: RestoredFolderChecks,
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const result = await checkFolder({ role, path: folderPath });
      if (!isActive() || checks.currentPath(role) !== folderPath) return;
      if (role === 'input') checks.acceptInput(null);
      else checks.acceptOutput(result.exists, null);
      return;
    } catch (error) {
      const unavailable = error instanceof ApiError && error.status === 0;
      if (unavailable && attempt < 3) {
        await wait(400);
        continue;
      }
      if (!isActive() || checks.currentPath(role) !== folderPath) return;
      const message = error instanceof Error ? error.message : 'The folder could not be checked.';
      if (role === 'input') checks.acceptInput(message);
      else checks.acceptOutput(null, message);
      return;
    }
  }
}
