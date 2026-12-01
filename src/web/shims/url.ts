/** The bundle has no file path; everything the engine resolves starts at "/". */
export function fileURLToPath(_url: string | URL): string {
  return "/worker.js";
}
