/**
 * A field is what the candidate is searching for. It is more than a label: it
 * decides which titles are out of scope and what the scorer should optimise for.
 *
 * Adding a field means adding one entry here — the pipeline, the filter, the
 * prompt and the UI all read from this list.
 */
export interface Field {
  id: string;
  label: string;
  /** Titles that mean "not this field", whatever the track says. */
  excludeTitles: string[];
  /** One line handed to the scorer. */
  context: string;
}

export const FIELDS: Field[] = [
  {
    id: "it",
    label: "Hi-Tech & Software",
    excludeTitles: [
      "sales",
      "account executive",
      "business development",
      "recruiter",
      "talent acquisition",
      "marketing",
      "brand",
      "finance",
      "accountant",
      "bookkeeper",
      "controller",
      "legal",
      "procurement",
      "customer success",
      "technical support",
      "office manager",
      "graphic designer",
      "copywriter",
    ],
    context:
      "software and technology roles — engineering, platform, data, mobile, " +
      "devops, security, qa — including the managers who lead those teams",
  },
  {
    id: "product",
    label: "Product & Design",
    excludeTitles: [
      "software engineer",
      "backend engineer",
      "frontend engineer",
      "full stack",
      "devops",
      "site reliability",
      "data engineer",
      "data scientist",
      "qa engineer",
      "engineering manager",
      "solutions engineer",
      "account executive",
      "sales development",
      "recruiter",
      "talent acquisition",
      "marketing manager",
      "accountant",
      "financial analyst",
      "customer support",
    ],
    context:
      "product management, product design and user research — the people who " +
      "decide what to build and how it feels, not the engineers who build it",
  },
  {
    id: "sales",
    label: "Sales & Customer Success",
    excludeTitles: [
      "software engineer",
      "backend",
      "frontend",
      "devops",
      "data scientist",
      "qa engineer",
      "product manager",
      "product designer",
      "ux researcher",
      "accountant",
      "financial analyst",
      "controller",
      "recruiter",
      "marketing manager",
      "engineering manager",
    ],
    context:
      "quota-carrying and customer-facing revenue roles — account executives, " +
      "SDRs, customer success — not engineering, product or finance",
  },
  {
    id: "finance",
    label: "Finance & Accounting",
    excludeTitles: [
      "software engineer",
      "backend",
      "frontend",
      "devops",
      "data scientist",
      "qa engineer",
      "product manager",
      "product designer",
      "ux researcher",
      "account executive",
      "sales representative",
      "sales development",
      "customer success",
      "recruiter",
      "marketing manager",
      "engineering manager",
    ],
    context:
      "accounting, financial planning and analysis, and finance leadership — " +
      "the people who close the books, build the plan and own the numbers",
  },
];

export const DEFAULT_FIELD = FIELDS[0].id;

export function fieldById(id: string | undefined): Field | undefined {
  return FIELDS.find((field) => field.id === (id ?? DEFAULT_FIELD));
}
