"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { EditionMetadata, SurveyMetadata } from "@devographics/types";
import {
  JobStatus,
  NormalizationJob,
  isJobStale,
} from "~/lib/normalization2/types";
import {
  JobPayload,
  fetchJob,
  pauseJob,
  resumeJob,
  startEditionJob,
} from "~/lib/normalization2/services";

const POLL_INTERVAL_MS = 2000;

const errorColor = "#cf2710";

/**
 * Start a server-side normalization job for the whole edition and poll its
 * progress. The job keeps running if this page is closed; reopening the page
 * shows the latest job for the edition again.
 */
export const NormalizeEditionJob = ({
  survey,
  edition,
  responsesCount,
  initialJob,
}: {
  survey: SurveyMetadata;
  edition: EditionMetadata;
  responsesCount: number;
  initialJob: NormalizationJob | null;
}) => {
  const router = useRouter();
  const [job, setJob] = useState<NormalizationJob | null>(initialJob);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const isRunning = job?.status === JobStatus.RUNNING && !isJobStale(job);

  // poll the job while it's running
  useEffect(() => {
    if (!job || !isRunning) {
      return;
    }
    const interval = setInterval(async () => {
      const result = await fetchJob(job._id);
      if (result.data) {
        setJob(result.data);
        if (result.data.status === JobStatus.DONE) {
          // refresh server-rendered counts on the page
          router.refresh();
        }
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [job?._id, isRunning]);

  const handleResult = (result: JobPayload) => {
    if (result.error) {
      setError(result.error.message);
    } else if (result.data) {
      setError(null);
      setJob(result.data);
    }
  };

  const runAction = async (action: () => Promise<JobPayload>) => {
    setIsLoading(true);
    try {
      handleResult(await action());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setIsLoading(false);
  };

  const handleStart = () => {
    const confirmed = confirm(
      `This will delete all normalized responses for ${edition.id} and normalize ${responsesCount} responses again. Continue?`
    );
    if (confirmed) {
      runAction(() =>
        startEditionJob({ surveyId: survey.id, editionId: edition.id })
      );
    }
  };

  const canStart = !isRunning;
  const canPause = isRunning;
  const canResume =
    !!job &&
    (job.status === JobStatus.PAUSED ||
      job.status === JobStatus.FAILED ||
      isJobStale(job));

  return (
    <div className="admin-normalization admin-content">
      <h4>Normalize Edition (background job)</h4>

      <div role="group" style={{ width: "auto" }}>
        <button onClick={handleStart} disabled={!canStart || isLoading}>
          Normalize {edition.id} ({responsesCount} responses)
        </button>
        {canPause && (
          <button
            className="secondary"
            onClick={() => runAction(() => pauseJob(job._id))}
            disabled={isLoading}
          >
            Pause
          </button>
        )}
        {canResume && (
          <button
            className="secondary"
            onClick={() => runAction(() => resumeJob(job._id))}
            disabled={isLoading}
          >
            Resume
          </button>
        )}
      </div>

      {error && <p style={{ color: errorColor }}>{error}</p>}

      {job && <JobProgress job={job} />}
    </div>
  );
};

const JobProgress = ({ job }: { job: NormalizationJob }) => {
  const {
    status,
    startedAt,
    finishedAt,
    totalCount,
    processedCount,
    chunksCount,
    stats,
  } = job;
  const isStale = isJobStale(job);
  const isRunning = status === JobStatus.RUNNING && !isStale;
  const percentage =
    totalCount > 0 ? Math.round((processedCount * 100) / totalCount) : 0;

  return (
    <article>
      <p>
        <strong>Job status:</strong>{" "}
        {isStale ? (
          <span style={{ color: errorColor }}>
            interrupted (no progress since{" "}
            {new Date(job.heartbeatAt).toLocaleTimeString()})
          </span>
        ) : (
          <span>{status}</span>
        )}{" "}
        {isRunning && <span aria-busy={true} />}
      </p>
      <p>
        Started {new Date(startedAt).toLocaleString()}
        {finishedAt && <>, finished {new Date(finishedAt).toLocaleString()}</>}
      </p>
      <progress value={processedCount} max={totalCount} />
      <p>
        <strong>{processedCount}</strong> / <strong>{totalCount}</strong>{" "}
        responses processed ({percentage}%, {chunksCount} chunks)
      </p>
      {job.error && (
        <p style={{ color: errorColor }}>
          <strong>Error:</strong> {job.error}
        </p>
      )}
      <JobStatsTable stats={stats} />
    </article>
  );
};

const JobStatsTable = ({ stats }: { stats: NormalizationJob["stats"] }) => {
  return (
    <table style={{ border: "1px solid #ccc" }}>
      <thead>
        <tr>
          <th>Normalized</th>
          <th>Partially matched</th>
          <th>Unmatched</th>
          <th>No freeform fields</th>
          <th>Empty</th>
          <th>Discarded</th>
          <th>Errors</th>
          <th>Normalization time</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>{stats.normalizedCount}</td>
          <td>{stats.partiallyMatchedCount}</td>
          <td>{stats.unmatchedCount}</td>
          <td>{stats.unnormalizableCount}</td>
          <td>{stats.emptyCount}</td>
          <td>{stats.discardedCount}</td>
          <td style={stats.errorCount > 0 ? { color: errorColor } : {}}>
            {stats.errorCount}
          </td>
          <td>{Math.round(stats.duration)}s</td>
        </tr>
      </tbody>
    </table>
  );
};

export default NormalizeEditionJob;
