const KEY = "jobpilot.onboarded.v1";

export function alreadyOnboarded(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function markOnboarded(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* private mode may forbid storage; the wizard simply shows again */
  }
}
