import { NormalizationJob } from "./types";

/*

Client-side calls to the normalization2 job routes

*/

export interface JobPayload {
  data?: NormalizationJob;
  error?: { id: string; status: number; message: string };
}

const jobsUrl = "/api/normalization2/jobs";

const postJson = async (url: string, body?: any) => {
  const fetchRes = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const result: JobPayload = await fetchRes.json();
  return result;
};

export const startEditionJob = async ({
  surveyId,
  editionId,
}: {
  surveyId: string;
  editionId: string;
}) => {
  return await postJson(jobsUrl, { surveyId, editionId });
};

export const fetchJob = async (jobId: string) => {
  const fetchRes = await fetch(`${jobsUrl}/${jobId}`, { cache: "no-store" });
  const result: JobPayload = await fetchRes.json();
  return result;
};

export const pauseJob = async (jobId: string) => {
  return await postJson(`${jobsUrl}/${jobId}/pause`);
};

export const resumeJob = async (jobId: string) => {
  return await postJson(`${jobsUrl}/${jobId}/resume`);
};
