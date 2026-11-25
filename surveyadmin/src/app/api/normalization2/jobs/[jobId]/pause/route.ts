import { NextRequest, NextResponse } from "next/server";
import { getJob } from "~/lib/normalization2/jobs";
import { pauseJob } from "~/lib/normalization2/runJob";

/**
 * Pause a running job. It stops after the chunk it is currently processing.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await params;
    await pauseJob(jobId);
    const job = await getJob(jobId);
    return NextResponse.json({ data: job });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: { id: "pause_job_error", status: 500, message: error.message } },
      { status: 500 }
    );
  }
}
