declare const __SETTINGS_ON__: boolean;
declare const __APP_VERSION__: string;

/** Build-time switch: true keeps per-user keys, false uses the Worker proxy. */
export const SETTINGS_ON = typeof __SETTINGS_ON__ === "boolean" ? __SETTINGS_ON__ : true;

/** The package version, shown in the footer. */
export const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
