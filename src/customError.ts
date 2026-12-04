export class CustomError extends Error {
  httpStatusCode: number;
  displayError: string;
  logError: string;

  constructor(httpStatusCode: number, displayError: string, logError = displayError) {
    super(displayError);
    this.name = 'CustomError';
    this.httpStatusCode = httpStatusCode;
    this.displayError = displayError;
    this.logError = logError;
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[CustomError ${httpStatusCode}] ${logError}\n${this.stack}`);
    }
  }
}
