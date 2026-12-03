import { ScanBusyError } from './scan-errors';

export type ActivityKind = 'scan' | 'job';

const BUSY_MESSAGE: Record<ActivityKind, string> = {
  scan: 'A scan is already running.',
  job: 'A processing job is already running.',
};

export class ActivityLock {
  private owner: ActivityKind | null = null;

  claim(next: ActivityKind): void {
    if (this.owner !== null) throw new ScanBusyError(BUSY_MESSAGE[this.owner]);
    this.owner = next;
  }

  release(owner: ActivityKind): void {
    if (this.owner === owner) this.owner = null;
  }
}
