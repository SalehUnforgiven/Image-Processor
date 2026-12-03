export class ScanPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScanPathError';
  }
}

export class ScanBusyError extends Error {
  constructor() {
    super('A scan is already running.');
    this.name = 'ScanBusyError';
  }
}
