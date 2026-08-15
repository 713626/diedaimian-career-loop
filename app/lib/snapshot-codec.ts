function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunkSize = 32_768;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function encodeSnapshot(value: unknown) {
  const json = JSON.stringify(value);
  const compressed = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
  return `gzip:${bytesToBase64(bytes)}`;
}

export async function decodeSnapshot<T>(value: string): Promise<T> {
  if (!value.startsWith("gzip:")) return JSON.parse(value) as T;
  const bytes = base64ToBytes(value.slice(5));
  const decompressed = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(decompressed).json() as T;
}
