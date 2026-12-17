/** Read a request body without allowing declared or chunked payloads to exceed the byte limit. */
export async function readBoundedRequestBytes(
  request: Request,
  limit: number,
): Promise<Uint8Array | null> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > limit) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(chunk.value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

export async function readBoundedRequestBody(
  request: Request,
  limit: number,
): Promise<string | null> {
  const bytes = await readBoundedRequestBytes(request, limit);
  return bytes === null ? null : new TextDecoder().decode(bytes);
}
