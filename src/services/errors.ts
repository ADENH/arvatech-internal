/** Domain-level failure from a service (validation, conflicts, missing rows). Auth failures use AuthError. */
export class DomainError extends Error {
  constructor(
    public code: string,
    public fields?: Record<string, string>,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "DomainError";
  }
}
