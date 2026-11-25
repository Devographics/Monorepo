import { NextRequest, NextResponse, after } from "next/server";
import { getJob } from "~/lib/normalization2/jobs";
import { prepareJobForResume, runJob } from "~/lib/normalization2/runJob";

/**
 * Resume a paused, failed, or stale job from its cursor.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await params;
    await prepareJobForResume(jobId);
    after(() => runJob(jobId));
    const job = await getJob(jobId);
    return NextResponse.json({ data: job });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: { id: "resume_job_error", status: 500, message: error.message } },
      { status: 500 }
    );
  }
}
