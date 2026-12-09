import { open, rowToJob } from "./src/storage/db.ts";
import { hardFilter } from "./src/engine/filter/rules.ts";
import { loadMarket, loadProfile } from "./src/engine/config.ts";
import type { Track } from "./src/engine/config.ts";
import type { Field } from "./src/engine/fields.ts";

const db = open();
const market = loadMarket();
const profile = loadProfile();

const tracks: Track[] = [
  {
    key: "mobile",
    label: "Mobile Engineering Leadership",
    enabled: true,
    weight: 1,
    order: 1,
    brief: "mobile leadership",
    title_include: [
      "mobile engineering manager",
      "mobile team lead",
      "head of mobile",
      "director of mobile engineering",
      "engineering manager",
      "team lead",
      "head of engineering",
      "director of engineering",
      "r&d manager",
    ],
    title_exclude: [],
    level_tokens: ["manager", "lead", "head", "director", "vp", "מנהל", "ראש"],
    domain_tokens: ["mobile", "android", "ios", "מובייל", "client-side"],
    function_tokens: ["engineering", "development", "software", "technology", "r&d", "פיתוח", "הנדסה"],
  },
  {
    key: "generic",
    label: "Engineering Leadership",
    enabled: true,
    weight: 1,
    order: 2,
    brief: "engineering leadership",
    title_include: ["engineering manager", "team lead", "head of engineering", "director of engineering", "vp engineering"],
    title_exclude: [],
    level_tokens: ["manager", "lead", "head", "director", "vp", "מנהל", "ראש"],
    domain_tokens: [],
    function_tokens: ["engineering", "development", "software", "technology", "r&d", "פיתוח", "הנדסה"],
  },
];

const field = {
  id: "it",
  label: "Hi-Tech & Software",
  context: "engineering leadership",
  excludeTitles: [
    "it manager",
    "mis manager",
    "information systems manager",
    "help desk manager",
    "technical support manager",
    "security administrator",
    "information security manager",
    "sales",
    "marketing",
    "recruiter",
    "account manager",
    "product manager",
  ],
} as unknown as Field;

const jobs = (db.prepare('SELECT * FROM jobs').all() as never[]).map((row) => rowToJob(row as never));
const reasons: Record<string, number> = {};
let ok = 0;
for (const job of jobs) {
  let eligible = false;
  for (const track of tracks) {
    const v = hardFilter(job, track, profile, market, field);
    if (v.ok) { eligible = true; break; }
    const key = String(v.reason).split(":")[0];
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  if (eligible) ok++;
}


const levelRe = /(manager|lead|head|director|vp|מנהל|ראש)/i;
const israel = /(israel|tel aviv|herzliya|haifa|netanya|jerusalem|yokneam|petah|rehovot|modiin)/i;

const why: Record<string, number> = {};
const samples: Record<string, string[]> = {};
for (const job of jobs) {
  if (!israel.test(job.locations.join(" ")) && !job.remote) continue;
  if (!levelRe.test(job.title)) continue;
  let eligible = false;
  let firstReason = "";
  for (const track of tracks) {
    const v = hardFilter(job, track, profile, market, field);
    if (v.ok) { eligible = true; break; }
    if (!firstReason) firstReason = String(v.reason).split(":")[0];
  }
  if (eligible) continue;
  why[firstReason] = (why[firstReason] ?? 0) + 1;
  (samples[firstReason] ??= []).push(job.title);
}
console.log(Object.entries(why).sort((a,b)=>b[1]-a[1]));
const tech = /(engineer|software|platform|backend|frontend|mobile|infra|qa|devops|development|r&d|data|architect|cloud)/i;
const missed = samples["title_not_in_track"].filter((t) => tech.test(t));
console.log("engineering-sounding titles rejected:", missed.length);
for (const t of missed.slice(0, 40)) console.log("   ", t);
