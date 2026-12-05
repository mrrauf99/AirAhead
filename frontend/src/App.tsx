import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router";

import { ArchiveControls, TargetDatePicker } from "./ArchiveControls";
import CountySearch from "./CountySearch";
import Dialog from "./Dialog";
import Experimental from "./Experimental";

import { Forecast, Guidance } from "./Forecast";
import History from "./History";
import { Footer, Header, MenuLinks, ReadingPage, usePage } from "./Site";
import type { County, Report } from "./archive";
import { useArchive } from "./useArchive";

const CityPage = lazy(() => import("./city/CityPage"));

type Modal = "Choose county" | "Target date";

export default function App() {
  const page = usePage();
  const [modal, setModal] = useState<Modal | null>(null);
  const [county, setCounty] = useState<County>({
    geoid: "06037",
    name: "Los Angeles County",
    state: "CA",
  });
  const [targetDate, setTargetDate] = useState("2023-06-21");
  const [horizon, setHorizon] = useState(1);
  const { key, pathname, search } = useLocation();
  const view = new URLSearchParams(search).get("view");
  const mode = view === "historical" || view === "future" ? view : "forecast";
  const [menuLocation, setMenuLocation] = useState<string | null>(null);
  const menuOpen = menuLocation === key;
  useEffect(() => {
    if (menuLocation === null) return;
    if (!menuOpen) {
      setMenuLocation(null);
      return;
    }
    const mobile = matchMedia("(max-width: 960px)");
    const closeOnDesktop = () => {
      if (!mobile.matches) setMenuLocation(null);
    };
    mobile.addEventListener("change", closeOnDesktop);
    return () => mobile.removeEventListener("change", closeOnDesktop);
  }, [menuLocation, menuOpen]);
  const [dark, setDark] = useState(() => {
    try {
      const theme = localStorage.getItem("air-theme");
      if (theme) return theme === "dark";
    } catch {
      /* Private storage */
    }
    return matchMedia("(prefers-color-scheme: dark)").matches;
  });
  function toggleTheme() {
    try {
      localStorage.setItem("air-theme", dark ? "light" : "dark");
    } catch {
      /* Private storage */
    }
    setDark(!dark);
  }
  const [liveCounty, setLiveCounty] = useState<County>();
  const [historyDays, setHistoryDays] = useState(14);
  const {
    data: report,
    error,
    retry,
  } = useArchive<Report>(
    page || mode !== "historical"
      ? ""
      : `/api/forecast?geoid=${county.geoid}&horizon=${horizon}&target=${targetDate}`,
  );

  function closeModal() {
    setModal(null);
  }

  // The Data sources page is now a section of Methodology.
  if (/^\/data-sources\/?$/.test(pathname))
    return <Navigate to="/methodology#data-sources" replace />;

  return (
    <div className="air-app" data-theme={dark ? "dark" : "light"}>
      <Header
        mode={page ? null : mode}
        dark={dark}
        menuOpen={menuOpen}
        onToggle={toggleTheme}
        onOpenMenu={() => setMenuLocation(key)}
      />
      <main id="main" tabIndex={-1} className={page ? "wrap" : undefined}>
        {page ? (
          <ReadingPage id={page} />
        ) : (
          <>
            {mode === "forecast" ? (
              <Suspense
                fallback={
                  <p className="wrap" role="status">
                    Loading forecast…
                  </p>
                }
              >
                <CityPage dark={dark} />
              </Suspense>
            ) : mode === "future" ? (
              <Experimental county={liveCounty} onSelect={setLiveCounty} />
            ) : (
              <>
                <div className="panorama relative isolate overflow-hidden bg-sky">
                  <div className="wrap relative">
                    <ArchiveControls
                      horizon={horizon}
                      onHorizonChange={setHorizon}
                      county={report?.county ?? county}
                      targetDate={targetDate}
                      onTargetChange={setTargetDate}
                      onOpenCountySearch={() => setModal("Choose county")}
                      onOpenCalendar={() => setModal("Target date")}
                    />
                    <Forecast
                      report={report}
                      targetDate={targetDate}
                      error={error}
                      onRetry={retry}
                    />
                  </div>
                </div>
                <div className="wrap relative">
                  <div className="details grid gap-6">
                    {report ? (
                      <>
                        <History
                          days={historyDays}
                          onDaysChange={setHistoryDays}
                          report={report}
                        />
                        <Guidance category={report.category} />
                      </>
                    ) : (
                      !error && <div className="pending" />
                    )}
                  </div>
                  {report && (
                    <div className="uncertainty">
                      <h2>About this estimate</h2>
                      {report.test_errors && (
                        <p>
                          In historical testing at this lead, half the estimates
                          were within {report.test_errors.p50.toFixed(1)} AQI
                          points and 90% within{" "}
                          {report.test_errors.p90.toFixed(1)}. Individual errors
                          can be larger.
                        </p>
                      )}
                      <p>
                        Retrospective estimate using archived readings.
                        Publication times are unverified. The model often misses
                        high AQI days.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </main>
      <Footer />
      <Dialog
        id="mobileNavigation"
        className="menuDrawer"
        title="Menu"
        open={menuOpen}
        onClose={() => setMenuLocation(null)}
      >
        <MenuLinks
          mode={page ? null : mode}
          onClose={() => setMenuLocation(null)}
        />
      </Dialog>
      {modal && (
        <Dialog key={modal} title={modal} onClose={closeModal}>
          {modal === "Choose county" && (
            <CountySearch
              targetDate={targetDate}
              selectedGeoid={county.geoid}
              onSelect={(selectedCounty) => {
                setCounty(selectedCounty);
                closeModal();
              }}
            />
          )}
          {modal === "Target date" && (
            <TargetDatePicker
              horizon={horizon}
              geoid={county.geoid}
              targetDate={targetDate}
              onSelect={(selectedDate) => {
                setTargetDate(selectedDate);
                closeModal();
              }}
            />
          )}
        </Dialog>
      )}
    </div>
  );
}
