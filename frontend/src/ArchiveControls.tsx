import { useArchive } from "./useArchive";
import { lazy, Suspense, useState } from "react";
import type { DropdownProps, Modifiers } from "react-day-picker";
import Dropdown from "./Dropdown";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  History as ArchiveIcon,
} from "lucide-react";
import { firstTargetDate, lastTargetDate, type County } from "./archive";
import { addDays, formatDate, localDate, toISODate } from "./dates";

const horizons = Array.from({ length: 30 }, (_, i) => ({
  value: i + 1,
  label: i === 0 ? "Next day" : `${i + 1} days`,
}));

// The default label says "June 1st" while the button shows "1".
const dayLabels = {
  labelDayButton: (date: Date, { today, selected }: Modifiers) =>
    (today ? "Today, " : "") +
    date.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }) +
    (selected ? ", selected" : ""),
};

const DayPicker = lazy(async () => {
  const { DayPicker, useDayPicker } = await import("react-day-picker");

  function CalendarField({
    options,
    value,
    unit,
  }: DropdownProps & { unit: "Month" | "Year" }) {
    const { months, goToMonth } = useDayPicker();
    const date = months[0].date;
    return (
      <Dropdown
        label={unit}
        value={Number(value)}
        options={options ?? []}
        onChange={(next) =>
          goToMonth(
            new Date(
              unit === "Year" ? next : date.getFullYear(),
              unit === "Month" ? next : date.getMonth(),
              1,
              12,
            ),
          )
        }
      />
    );
  }

  const components = {
    MonthsDropdown: (props: DropdownProps) => (
      <CalendarField {...props} unit="Month" />
    ),
    YearsDropdown: (props: DropdownProps) => (
      <CalendarField {...props} unit="Year" />
    ),
  };
  return {
    default: (props: React.ComponentProps<typeof DayPicker>) => (
      <DayPicker {...props} components={components} />
    ),
  };
});

export function ArchiveControls({
  county,
  horizon,
  onHorizonChange,
  targetDate,
  onTargetChange,
  onOpenCountySearch,
  onOpenCalendar,
}: {
  county: County;
  horizon: number;
  onHorizonChange: (value: number) => void;
  targetDate: string;
  onTargetChange: (targetDate: string) => void;
  onOpenCountySearch: () => void;
  onOpenCalendar: () => void;
}) {
  return (
    <div className="toolbar flex flex-col items-start">
      <p className="flex items-center gap-2 font-bold">
        <ArchiveIcon size={18} /> Historical archive
      </p>
      <h1>
        <button onClick={onOpenCountySearch} aria-haspopup="dialog">
          {county.name}, {county.state}
          <ChevronDown size={22} />
        </button>
      </h1>
      <div className="dateRow">
        <div className="dates">
          <button onClick={onOpenCalendar} aria-haspopup="dialog">
            <CalendarDays size={20} />
            <span>Target date</span>
            {formatDate(targetDate)}
          </button>
          <button
            aria-label="Previous target date"
            disabled={targetDate === firstTargetDate}
            onClick={() => onTargetChange(addDays(targetDate, -1))}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            aria-label="Next target date"
            disabled={targetDate === lastTargetDate}
            onClick={() => onTargetChange(addDays(targetDate, 1))}
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <Dropdown
          className="horizon"
          label="Forecast horizon"
          value={horizon}
          options={horizons}
          onChange={onHorizonChange}
        />
      </div>
      <div className="issuance">
        Issued {formatDate(addDays(targetDate, -horizon))} ·{" "}
        {horizon === 1 ? "Next-day model" : "Research model"}
      </div>
    </div>
  );
}

export function TargetDatePicker({
  geoid,
  horizon,
  targetDate,
  onSelect,
}: {
  targetDate: string;
  geoid: string;
  horizon: number;
  onSelect: (targetDate: string) => void;
}) {
  const selectedDay = localDate(targetDate);
  const [month, setMonth] = useState(selectedDay);
  const { data, error } = useArchive<{
    observed: string[];
    predictable: string[];
  }>(
    `/api/availability?geoid=${geoid}&year=${month.getFullYear()}&horizon=${horizon}`,
  );
  const lastDay = localDate(lastTargetDate);

  return (
    <>
      <p>
        Choose the date to compare.{" "}
        {error ??
          (data
            ? "Underlined days have both an issue reading and a recorded result. Other days may have gaps."
            : "Checking coverage…")}
      </p>
      <Suspense fallback={<p role="status">Loading calendar…</p>}>
        <DayPicker
          mode="single"
          captionLayout="dropdown"
          labels={dayLabels}
          navLayout="around"
          month={month}
          onMonthChange={setMonth}
          modifiers={{
            paired: (day) =>
              !!data?.predictable.includes(toISODate(day)) &&
              data.observed.includes(toISODate(day)),
          }}
          modifiersClassNames={{ paired: "paired" }}
          selected={selectedDay}
          startMonth={localDate(firstTargetDate)}
          endMonth={lastDay}
          disabled={{ after: lastDay }}
          onSelect={(day) => onSelect(day ? toISODate(day) : targetDate)}
        />
      </Suspense>
    </>
  );
}
