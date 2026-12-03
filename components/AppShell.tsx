'use client';

import { useEffect, useState } from 'react';
import { fetchHealth } from '../lib/api';
import { createDefaultJobDraft } from '../shared/defaults';
import type { JobDraft, OutputSettings, ResizeSettings } from '../shared/types';
import { assessJobDraft } from '../shared/validate-job';
import { DimensionsSection } from './DimensionsSection';
import { FolderSection } from './FolderSection';
import { FormatsSection } from './FormatsSection';
import { ProgressSection } from './ProgressSection';
import { ReportSection } from './ReportSection';
import { StructureSection } from './StructureSection';

type ApiState = { status: 'checking' } | { status: 'online'; version: string } | { status: 'offline' };

export function AppShell() {
  const [draft, setDraft] = useState<JobDraft>(() => createDefaultJobDraft());
  const [apiState, setApiState] = useState<ApiState>({ status: 'checking' });
  const [desktopAvailable, setDesktopAvailable] = useState<boolean | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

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
    };
  }, []);

  async function browse(target: 'input' | 'output'): Promise<void> {
    if (!window.desktop || browsing) return;
    setBrowsing(true);
    setFolderError(null);
    try {
      const selected = await window.desktop.selectDirectory();
      if (!selected) return;
      setDraft((current) =>
        target === 'input' ? { ...current, inputDir: selected } : { ...current, outputDir: selected },
      );
    } catch (error) {
      console.error(error);
      setFolderError('Could not open the folder dialog.');
    } finally {
      setBrowsing(false);
    }
  }

  function updateResize(resize: ResizeSettings): void {
    setDraft((current) => ({ ...current, resize }));
  }

  function updateFormats(formats: OutputSettings): void {
    setDraft((current) => ({ ...current, formats }));
  }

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
              folderError={folderError}
              onBrowseInput={() => {
                void browse('input');
              }}
              onBrowseOutput={() => {
                void browse('output');
              }}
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
            <ProgressSection checks={assessJobDraft(draft)} />
            <ReportSection outputDir={draft.outputDir} />
          </aside>
        </div>
      </div>
    </div>
  );
}
