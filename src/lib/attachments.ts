/**
 * Client-side mirror of the server's AttachmentPolicy (ZipStation.Business/Helpers).
 *
 * Only the size caps are mirrored, so oversized files fail before the upload round-trip.
 * The content-type allow-list deliberately lives on the server alone — it permits
 * application/octet-stream, so any `accept` filter here would reject more than the API does.
 *
 * Keep these numbers in sync with AttachmentPolicy.MaxFileSize / MaxVideoSize.
 */
export const MAX_VIDEO_SIZE = 100 * 1024 * 1024
export const MAX_FILE_SIZE = 20 * 1024 * 1024

export const isVideo = (contentType: string) => contentType.startsWith('video/')
export const isImage = (contentType: string) => contentType.startsWith('image/')

/** Size cap for a given file, matching AttachmentPolicy.MaxSizeFor. */
export function maxSizeFor(file: File): number {
  return isVideo(file.type) ? MAX_VIDEO_SIZE : MAX_FILE_SIZE
}

const asMb = (bytes: number) => bytes / (1024 * 1024)

/** e.g. "20MB, or 100MB for videos" — for limit copy that must not drift from the caps. */
export const SIZE_LIMIT_SUMMARY = `${asMb(MAX_FILE_SIZE)}MB, or ${asMb(MAX_VIDEO_SIZE)}MB for videos`

/** Rejection message for a single oversized file. */
export function sizeLimitMessage(file: File): string {
  return `${file.name} exceeds the ${asMb(maxSizeFor(file))}MB limit.`
}
