import { formatDateRange } from "./dates";
import { useArchive } from "./useArchive";

type Evaluation = {
  retrospective: true;
  verified_issue_time_availability: false;
  first_target: string;
  last_target: string;
  counties: number;
  jurisdictions: number;
  comparisons: number;
  common_comparisons: number;
  lightgbm_mae: number;
  persistence_mae: number;
  climatology_mae: number;
  high_aqi_comparisons: number;
  high_aqi_missed: number;
};

const count = new Intl.NumberFormat("en-US");

export default function CountyEvaluation() {
  const { data, error, retry } = useArchive<Evaluation>("/api/live/evaluation");
  const study =
    data?.retrospective && data.verified_issue_time_availability === false
      ? data
      : null;
  return (
    <div className="county-evaluation">
      <h4>2026 retrospective evaluation</h4>
      {study ? (
        <>
          <p>
            {count.format(study.comparisons)} forecast comparisons across{" "}
            {count.format(study.counties)} counties and equivalents in{" "}
            {study.jurisdictions} jurisdictions. Targets covered{" "}
            {formatDateRange(study.first_target, study.last_target)}.
            Issue-time data availability remains unverified.
          </p>
          <table aria-label="County forecast errors on matching targets">
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col">Mean absolute error</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">AirAhead LightGBM</th>
                <td>{study.lightgbm_mae.toFixed(2)} AQI</td>
              </tr>
              <tr>
                <th scope="row">Persistence</th>
                <td>{study.persistence_mae.toFixed(2)} AQI</td>
              </tr>
              <tr>
                <th scope="row">County-month climatology</th>
                <td>{study.climatology_mae.toFixed(2)} AQI</td>
              </tr>
            </tbody>
          </table>
          <p>
            Error scores compare {count.format(study.common_comparisons)} matching forecasts.
            LightGBM missed {count.format(study.high_aqi_missed)} of{" "}
            {count.format(study.high_aqi_comparisons)} comparisons above AQI 100.
          </p>
        </>
      ) : error || data ? (
        <p role="status">
          The evaluation summary is unavailable.{" "}
          <button className="areaButton" onClick={retry}>Retry</button>
        </p>
      ) : (
        <p role="status">Loading the evaluation summary…</p>
      )}
    </div>
  );
}
