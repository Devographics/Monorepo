/*

A normalization job stores the state of one normalization run, so that the
server can run it in the background, the client can poll its progress, and
it can be resumed from its cursor if it gets interrupted.

This file has no server-only imports so it can be used by client components.

*/

export const JOBS_COLLECTION_NAME = "normalization_jobs";

// size of each chunk of responses passed to normalizeInBulk()
export const CHUNK_SIZE = 1000;

// a "running" job whose heartbeat is older than this is considered dead
export const STALE_JOB_DELAY_MS = 5 * 60 * 1000;

export enum JobStatus {
  RUNNING = "running",
  PAUSED = "paused",
  DONE = "done",
  FAILED = "failed",
}

export interface JobCursor {
  createdAt: Date;
  _id: string;
}

export interface JobStats {
  normalizedCount: number;
  unmatchedCount: number;
  partiallyMatchedCount: number;
  unnormalizableCount: number;
  emptyCount: number;
  discardedCount: number;
  errorCount: number;
  // total time spent normalizing, in seconds
  duration: number;
}

export interface NormalizationJob {
  _id: string;
  surveyId: string;
  editionId: string;
  status: JobStatus;
  // id of the runJob() call currently processing this job; a runner
  // stops as soon as it sees another runner has taken over
  runId?: string;
  startedAt: Date;
  heartbeatAt: Date;
  finishedAt?: Date;
  // last response processed; null means we haven't processed any yet
  cursor: JobCursor | null;
  totalCount: number;
  processedCount: number;
  chunksCount: number;
  stats: JobStats;
  error?: string;
}

export const emptyStats: JobStats = {
  normalizedCount: 0,
  unmatchedCount: 0,
  partiallyMatchedCount: 0,
  unnormalizableCount: 0,
  emptyCount: 0,
  discardedCount: 0,
  errorCount: 0,
  duration: 0,
};

export const isJobStale = (job: NormalizationJob) => {
  if (job.status !== JobStatus.RUNNING) {
    return false;
  }
  const elapsed = Date.now() - new Date(job.heartbeatAt).getTime();
  return elapsed > STALE_JOB_DELAY_MS;
};
