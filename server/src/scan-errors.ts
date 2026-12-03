export class ScanPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScanPathError';
  }
}

export class ScanBusyError extends Error {
  constructor(message = 'A scan is already running.') {
    super(message);
    this.name = 'ScanBusyError';
  }
}
