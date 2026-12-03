export type County = { geoid: string; name: string; state: string };
export type Reading = { date: string; aqi: number | null };
export type Report = {
  historical: true;
  method: "lightgbm";
  model_version: string;
  horizon: number;
  retrospective: true;
  split:
    | "training"
    | "training_refit"
    | "early_stopping"
    | "validation"
    | "test"
    | "outside_test";
  observed_category: number | null;
  absolute_error: number | null;
  test_errors: { mae: number; p50: number; p90: number } | null;
  unavailable: "boundary" | "missing_model" | "missing_issue" | null;
  county: County;
  issue: string;
  target: string;
  predicted: number | null;
  observed: number | null;
  category: number | null;
  history: Reading[];
  predicted_history?: Reading[];
};

export const firstTargetDate = "2000-01-01";
export const lastTargetDate = "2025-12-31";

export const bands = [0, 50, 100, 150, 200, 300, 500];
export const categories = [
  [
    "Good",
    "Air pollution poses little risk. Usual outdoor activities are fine.",
    "No special precautions are generally needed.",
  ],
  [
    "Moderate",
    "Air quality is acceptable for most outdoor activities.",
    "If you’re unusually sensitive, consider shorter or less intense outdoor activity.",
  ],
  [
    "Unhealthy for Sensitive Groups",
    "Most people can continue their usual activities.",
    "Reduce long or strenuous activity outdoors. Take more breaks.",
  ],
  [
    "Unhealthy",
    "Consider shorter, less intense outdoor activities.",
    "Avoid prolonged or strenuous outdoor activity.",
  ],
  [
    "Very Unhealthy",
    "Avoid prolonged or strenuous outdoor activity.",
    "Move outdoor activities indoors or reschedule them.",
  ],
  [
    "Hazardous",
    "Avoid outdoor exertion and follow local health alerts.",
    "Stay indoors with cleaner air and limit physical exertion.",
  ],
];
export const basics = "https://www.airnow.gov/aqi/aqi-basics/";
export const airData = "https://aqs.epa.gov/aqsweb/airdata/download_files.html";
export const census =
  "https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html";
export const guides =
  "https://www.airnow.gov/publications/activity-guides-publications/";
export const states: Record<string, string> = Object.fromEntries(
  "AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming"
    .split("|")
    .map((s) => [s.slice(0, 2), s.slice(3)]),
);
