import { getCollectionByName } from "@devographics/mongo";
import { JOBS_COLLECTION_NAME, JobStatus, NormalizationJob, isJobStale } from "./types";

export const getJobsCollection = async () => {
  return await getCollectionByName<NormalizationJob>(JOBS_COLLECTION_NAME);
};

export const getJob = async (jobId: string) => {
  const jobsCollection = await getJobsCollection();
  return await jobsCollection.findOne({ _id: jobId });
};

export const updateJob = async (
  jobId: string,
  fields: Partial<NormalizationJob>
) => {
  const jobsCollection = await getJobsCollection();
  await jobsCollection.updateOne({ _id: jobId }, { $set: fields });
};

/**
 * Get the most recently started job for an edition
 */
export const getLatestJob = async (editionId: string) => {
  const jobsCollection = await getJobsCollection();
  return await jobsCollection.findOne(
    { editionId },
    { sort: { startedAt: -1 } }
  );
};

/**
 * Find a job that is currently running (and not stale) for an edition
 */
export const getActiveJob = async (editionId: string) => {
  const jobsCollection = await getJobsCollection();
  const runningJobs = await jobsCollection
    .find({ editionId, status: JobStatus.RUNNING })
    .toArray();
  for (const job of runningJobs) {
    if (!isJobStale(job)) {
      return job;
    }
  }
  return null;
};
