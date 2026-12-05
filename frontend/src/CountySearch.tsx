import { useRef, useState, type KeyboardEvent } from "react";
import { Check, Search } from "lucide-react";
import { states, type County } from "./archive";
import { useArchive } from "./useArchive";
import Dropdown from "./Dropdown";

const stateOptions = [
  { value: "", label: "All states and DC" },
  ...Object.entries(states).map(([value, label]) => ({ value, label })),
];

function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f.]/g, "")
    .toLowerCase()
    .replace(/[, ]+/g, " ")
    .trim();
}

export default function CountySearch({
  targetDate,
  selectedGeoid,
  onSelect,
}: {
  targetDate?: string;
  selectedGeoid: string;
  onSelect: (county: County) => void;
}) {
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const firstResult = useRef<HTMLButtonElement>(null);
  const {
    data: counties,
    error,
    retry,
  } = useArchive<County[]>(
    targetDate ? `/api/counties?target=${targetDate}` : "/api/live/counties",
  );
  const words = normalize(query).split(" ");
  const results = counties?.filter(({ name, state, geoid }) => {
    if (filter && state !== filter) return false;
    const label = [name, state, states[state], geoid].join(" ");
    const tokens = normalize(label).split(" ");
    return words.every((word) =>
      tokens.some((token) => token.startsWith(word)),
    );
  });

  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && results?.length) {
      event.preventDefault();
      onSelect(results[0]);
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      firstResult.current?.focus();
    }
  }

  function handleResultKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const button = event.currentTarget;
    const next =
      event.key === "ArrowDown"
        ? button.nextElementSibling
        : (button.previousElementSibling ?? input.current);
    if (next instanceof HTMLElement) next.focus();
  }

  return (
    <>
      <Dropdown
        className="field"
        value={filter}
        label="State"
        options={stateOptions}
        onChange={setFilter}
      />
      <div className="search">
        <Search size={19} />
        <input
          ref={input}
          aria-label="County or state"
          placeholder="Search by county or state"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleSearchKey}
        />
      </div>
      <p role="status">
        {error ? (
          <button onClick={retry}>{error} Try again</button>
        ) : !results ? (
          "Loading counties…"
        ) : results.length ? (
          targetDate
            ? `${results.length} monitored counties and equivalents in ${targetDate.slice(0, 4)}`
            : `${results.length} matches. Forecasts load when you select a county.`
        ) : (
          targetDate
            ? "No matching county with data that year. Try a different county or state."
            : "No matching county. Try another county or state."
        )}
      </p>
      <div className="results" key={filter + query}>
        {results?.map((county, index) => (
          <button
            key={county.geoid}
            ref={index === 0 ? firstResult : undefined}
            aria-current={selectedGeoid === county.geoid ? "true" : undefined}
            onKeyDown={handleResultKey}
            onClick={() => onSelect(county)}
          >
            {county.name}, {county.state}
            {selectedGeoid === county.geoid && <Check size={17} />}
          </button>
        ))}
      </div>
    </>
  );
}
