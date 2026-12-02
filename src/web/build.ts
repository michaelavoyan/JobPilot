declare const __SETTINGS_ON__: boolean;

/** Build-time switch: true keeps per-user keys, false uses the Worker proxy. */
export const SETTINGS_ON = typeof __SETTINGS_ON__ === "boolean" ? __SETTINGS_ON__ : true;
