/** Shrinks a picked image in the browser (longest side at most `maxSide`), so it uploads quickly. */
export async function shrinkImage(file: File, maxSide: number, square = false): Promise<File> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const sx = square ? (bitmap.width - side) / 2 : 0
  const sy = square ? (bitmap.height - side) / 2 : 0
  const sw = square ? side : bitmap.width
  const sh = square ? side : bitmap.height
  const scale = Math.min(1, maxSide / Math.max(sw, sh))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(sw * scale)
  canvas.height = Math.round(sh * scale)
  canvas.getContext("2d")!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9))
  if (!blob) throw new Error("Could not read that image.")
  // Safari can't write WebP and hands back a PNG instead.
  return new File([blob], blob.type === "image/webp" ? "image.webp" : "image.png", { type: blob.type })
}
