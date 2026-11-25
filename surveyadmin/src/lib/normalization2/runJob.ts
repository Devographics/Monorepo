import { randomUUID } from "crypto";
import {
  getNormResponsesCollection,
  getRawResponsesCollection,
} from "@devographics/mongo";
import { fetchSurveysMetadata } from "@devographics/fetch";
import { fetchEditionMetadataAdmin } from "~/lib/api/fetch";
import { getEditionSelector } from "~/lib/normalization/helpers/getSelectors";
import {
  getCustomNormalizations,
  normalizeInBulk,
} from "~/lib/normalization/normalize/normalizeInBulk";
import { fetchEntitiesNormalization } from "~/lib/normalization/normalize/getEntitiesNormalizationQuery";
import { generateEntityRules } from "~/lib/normalization/normalize/generateEntityRules";
import { runPostNormalizationOperations } from "~/lib/normalization/post-normalization";
import { NormalizeInBulkResult } from "~/lib/normalization/types";
import {
  CHUNK_SIZE,
  JobCursor,
  JobStats,
  JobStatus,
  NormalizationJob,
  emptyStats,
  isJobStale,
} from "./types";
import { getActiveJob, getJob, getJobsCollection, updateJob } from "./jobs";

const getSurveyAndEdition = async ({
  surveyId,
  editionId,
}: {
  surveyId: string;
  editionId: string;
}) => {
  const { data: surveys } = await fetchSurveysMetadata({
    addCredits: false,
  });
  const survey = surveys.find((s) => s.id === surveyId);
  if (!survey) {
    throw new Error(`Could not find survey for surveyId ${surveyId}`);
  }
  const { data: edition } = await fetchEditionMetadataAdmin({
    surveyId,
    editionId,
    shouldGetFromCache: true,
  });
  if (!edition) {
    throw new Error(`Could not find edition for editionId ${editionId}`);
  }
  return { survey, edition };
};

/**
 * Only select responses that come after the cursor.
 * Responses are sorted by createdAt, then _id to break ties.
 */
const getCursorSelector = (cursor: JobCursor | null) => {
  if (!cursor) {
    return {};
  }
  return {
    $or: [
      { createdAt: { $gt: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { $gt: cursor._id } },
    ],
  };
};

const addChunkStats = (stats: JobStats, result: NormalizeInBulkResult) => {
  return {
    normalizedCount: stats.normalizedCount + result.normalizedDocuments.length,
    unmatchedCount: stats.unmatchedCount + result.unmatchedDocuments.length,
    partiallyMatchedCount:
      stats.partiallyMatchedCount + result.partiallyMatchedDocuments.length,
    unnormalizableCount:
      stats.unnormalizableCount + result.unnormalizableDocuments.length,
    emptyCount: stats.emptyCount + result.emptyDocuments.length,
    discardedCount: stats.discardedCount + result.discardedCount,
    errorCount: stats.errorCount + result.errorCount,
    duration: stats.duration + (result.duration || 0),
  };
};

/**
 * Create a new job for an edition, delete its previous normalized responses,
 * and return the job (without running it).
 */
export const createEditionJob = async ({
  surveyId,
  editionId,
}: {
  surveyId: string;
  editionId: string;
}) => {
  const activeJob = await getActiveJob(editionId);
  if (activeJob) {
    throw new Error(
      `A normalization job (${activeJob._id}) is already running for edition ${editionId}`
    );
  }

  const { survey, edition } = await getSurveyAndEdition({
    surveyId,
    editionId,
  });

  const rawResponsesCollection = await getRawResponsesCollection(survey);
  const selector = await getEditionSelector({ survey, edition });
  const totalCount = await rawResponsesCollection.countDocuments(selector);

  // delete any previous normalized responses just to be safe and avoid
  // any inconsistencies
  console.log(`⛰️ [job] Deleting all previous normalized responses for ${editionId}…`);
  const normResponsesCollection = await getNormResponsesCollection(survey);
  await normResponsesCollection.deleteMany({ editionId });

  const now = new Date();
  const job: NormalizationJob = {
    _id: randomUUID(),
    surveyId,
    editionId,
    status: JobStatus.RUNNING,
    startedAt: now,
    heartbeatAt: now,
    cursor: null,
    totalCount,
    processedCount: 0,
    chunksCount: 0,
    stats: emptyStats,
  };
  const jobsCollection = await getJobsCollection();
  await jobsCollection.insertOne(job);
  return job;
};

/**
 * Mark a paused, failed, or stale job as running again so it can be
 * picked up by runJob() from its cursor.
 */
export const prepareJobForResume = async (jobId: string) => {
  const job = await getJob(jobId);
  if (!job) {
    throw new Error(`Could not find job ${jobId}`);
  }
  if (job.status === JobStatus.DONE) {
    throw new Error(`Job ${jobId} is already done`);
  }
  if (job.status === JobStatus.RUNNING && !isJobStale(job)) {
    throw new Error(`Job ${jobId} is already running`);
  }
  await updateJob(jobId, {
    status: JobStatus.RUNNING,
    heartbeatAt: new Date(),
    error: undefined,
  });
};

/**
 * Process a job chunk by chunk, starting from its cursor, until there are
 * no responses left or the job is paused.
 */
export const runJob = async (jobId: string) => {
  try {
    await runJobLoop(jobId);
  } catch (error) {
    console.error(`⛰️ [job] Job ${jobId} failed`);
    console.error(error);
    await updateJob(jobId, {
      status: JobStatus.FAILED,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

const runJobLoop = async (jobId: string) => {
  let job = await getJob(jobId);
  if (!job) {
    throw new Error(`Could not find job ${jobId}`);
  }

  const { survey, edition } = await getSurveyAndEdition({
    surveyId: job.surveyId,
    editionId: job.editionId,
  });
  const rawResponsesCollection = await getRawResponsesCollection(survey);
  const editionSelector = await getEditionSelector({ survey, edition });

  // load everything that's shared across chunks once for the whole job
  const { data: entities } = await fetchEntitiesNormalization();
  const entityRules = generateEntityRules(entities);
  const customNormalizations = await getCustomNormalizations({ edition });

  // claim the job so that any older runner still finishing a chunk stops
  const runId = randomUUID();
  await updateJob(jobId, { runId });
  job.runId = runId;

  while (job.status === JobStatus.RUNNING && job.runId === runId) {
    const selector = {
      ...editionSelector,
      ...getCursorSelector(job.cursor),
    };
    const responses = await rawResponsesCollection
      .find(selector, {
        sort: { createdAt: 1, _id: 1 },
        limit: CHUNK_SIZE,
      })
      .toArray();

    if (responses.length === 0) {
      console.log(`⛰️ [job] Job ${jobId}: running post-normalization operations…`);
      await runPostNormalizationOperations({ survey, edition });
      await updateJob(jobId, {
        status: JobStatus.DONE,
        finishedAt: new Date(),
        heartbeatAt: new Date(),
      });
      console.log(`⛰️ [job] Job ${jobId} done`);
      return;
    }

    const chunkIndex = job.chunksCount + 1;
    console.log(
      `⛰️ [job] Job ${jobId}: normalizing chunk ${chunkIndex} (${job.processedCount}/${job.totalCount} responses done)…`
    );

    const result = await normalizeInBulk({
      survey,
      edition,
      responses,
      limit: CHUNK_SIZE,
      isRenormalization: false,
      entities,
      entityRules,
      customNormalizations,
      // all normalized responses were deleted when the job was created
      replaceById: true,
    });

    const lastResponse = responses[responses.length - 1];
    await updateJob(jobId, {
      cursor: { createdAt: lastResponse.createdAt, _id: lastResponse._id },
      processedCount: job.processedCount + responses.length,
      chunksCount: chunkIndex,
      stats: addChunkStats(job.stats, result),
      heartbeatAt: new Date(),
    });

    // re-read the job so we pick up any status change (e.g. paused)
    job = await getJob(jobId);
    if (!job) {
      throw new Error(`Job ${jobId} was deleted while running`);
    }
  }

  console.log(
    `⛰️ [job] Job ${jobId} runner ${runId} stopped (status: ${job.status})`
  );
};

/**
 * Ask a running job to stop after its current chunk.
 */
export const pauseJob = async (jobId: string) => {
  const job = await getJob(jobId);
  if (!job) {
    throw new Error(`Could not find job ${jobId}`);
  }
  if (job.status !== JobStatus.RUNNING) {
    throw new Error(`Job ${jobId} is not running`);
  }
  await updateJob(jobId, { status: JobStatus.PAUSED });
};
