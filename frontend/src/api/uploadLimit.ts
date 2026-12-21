import { ApiError } from './errors'
import { tr } from '../i18n'

/** The server's per-file upload limit (StorageService.MaxUploadBytes): 25 MB. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

/** Fails fast in the browser instead of sending a file the server will refuse. */
export function assertUploadSize(file: File) {
  if (file.size > MAX_UPLOAD_BYTES)
    throw new ApiError(400, tr('“{{name}}” is larger than 25 MB, so it can’t be uploaded.', { name: file.name }))
}
