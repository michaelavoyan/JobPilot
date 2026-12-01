/** Desktop notifications and launchd do not exist in a page. */
export function execFileSync(): never {
  throw new Error("child_process is not available in the browser");
}
