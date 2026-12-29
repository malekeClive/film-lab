import { expect, test } from 'vitest'
import { decodeImage, importImage } from '@/lib/image/decode'
import { asciiEntry, encodeImage, rafFile, rawFile } from '@/lib/testing/fixtures'

/** 800 × 600 with a red block in the top left corner. */
async function photo() {
  const image = new ImageData(800, 600)
  for (let i = 0; i < image.data.length; i += 4) {
    const red = (i / 4) % 800 < 200 && i / 4 / 800 < 150
    image.data.set(red ? [220, 30, 30, 255] : [30, 90, 200, 255], i)
  }
  return new Uint8Array(await (await encodeImage(image, 'image/jpeg')).arrayBuffer())
}

const isRed = (bitmap: ImageBitmap, x: number, y: number) => {
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  const [r, , b] = context.getImageData(x, y, 1, 1).data
  return r > b
}

test('a RAW file becomes its embedded JPEG, turned the way the RAW file says', async () => {
  const jpeg = await photo()
  const nef = rawFile([{
    entries: [asciiEntry(0x010f, 'NIKON'), [0x0112, 3, [6]]],
    children: [{ jpeg: { data: jpeg, as: 'pointer' } }],
  }])
  const { bitmap, info, file } = await importImage(new Blob([nef]))
  expect(info).toMatchObject({ embeddedIn: 'NEF', format: 'jpeg', width: 600, height: 800 })
  expect(info.warnings).toEqual([expect.stringContaining('only 600 × 800')])
  expect([isRed(bitmap, 590, 10), isRed(bitmap, 10, 10)]).toEqual([true, false])
  bitmap.close()

  // Previews and exports decode the stored file again.
  const again = await decodeImage(file)
  expect([again.bitmap.width, again.bitmap.height]).toEqual([600, 800])
  again.bitmap.close()
})

test('RAF works, and a normal photo is kept as it is', async () => {
  const jpeg = await photo()
  const raf = await importImage(new Blob([rafFile(jpeg)]))
  expect(raf.info.embeddedIn).toBe('RAF')
  raf.bitmap.close()

  const chosen = new Blob([jpeg])
  const normal = await importImage(chosen)
  expect(normal.file).toBe(chosen)
  expect(normal.info.embeddedIn).toBeUndefined()
  normal.bitmap.close()
})
