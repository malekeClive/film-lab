export interface ExifInfo {
  /** 1..8 as defined by TIFF/EXIF; 1 when absent or invalid. */
  orientation: number
  /** EXIF ColorSpace is "uncalibrated", often Adobe RGB. */
  uncalibratedColor: boolean
}

/** Reads the two tags Film Lab needs from a TIFF block (without "Exif\0\0"). */
export function parseExif(tiff: Uint8Array): ExifInfo {
  const info: ExifInfo = { orientation: 1, uncalibratedColor: false }
  try {
    const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
    const order = view.getUint16(0)
    if (order !== 0x4949 && order !== 0x4d4d) return info
    const little = order === 0x4949
    if (view.getUint16(2, little) !== 42) return info

    const readIfd = (offset: number, visit: (tag: number, valueOffset: number) => void) => {
      const count = view.getUint16(offset, little)
      for (let i = 0; i < count; i++) {
        const entry = offset + 2 + i * 12
        visit(view.getUint16(entry, little), entry + 8)
      }
    }

    let exifIfd = 0
    readIfd(view.getUint32(4, little), (tag, at) => {
      if (tag === 0x0112) {
        const value = view.getUint16(at, little)
        if (value >= 1 && value <= 8) info.orientation = value
      }
      if (tag === 0x8769) exifIfd = view.getUint32(at, little)
    })
    if (exifIfd > 0) {
      readIfd(exifIfd, (tag, at) => {
        if (tag === 0xa001) info.uncalibratedColor = view.getUint16(at, little) === 0xffff
      })
    }
  } catch {
    // Truncated EXIF: keep whatever was read before the bad offset.
  }
  return info
}
