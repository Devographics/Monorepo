import { NextRequest, NextResponse, after } from "next/server";
import { createEditionJob, runJob } from "~/lib/normalization2/runJob";

/**
 * Start a new normalization job for an edition.
 * Returns the job right away; normalization keeps running in the background.
 */
export async function POST(req: NextRequest) {
  try {
    const { surveyId, editionId } = await req.json();
    const job = await createEditionJob({ surveyId, editionId });
    after(() => runJob(job._id));
    return NextResponse.json({ data: job });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: { id: "start_job_error", status: 500, message: error.message } },
      { status: 500 }
    );
  }
}
