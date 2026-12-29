/** An error whose message is written for the person using the tool. */
export class FilmLabError extends Error {
  override name = 'FilmLabError'
}

export function describeError(error: unknown): string {
  if (error instanceof FilmLabError) return error.message
  if (error instanceof DOMException && error.name === 'NotReadableError') {
    return 'The file can no longer be read. It may have been moved, changed or deleted; import it again.'
  }
  return error instanceof Error ? error.message : String(error)
}
