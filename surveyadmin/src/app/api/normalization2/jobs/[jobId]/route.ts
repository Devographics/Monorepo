import { NextRequest, NextResponse } from "next/server";
import { getJob } from "~/lib/normalization2/jobs";

/**
 * Get the current state of a normalization job (used for polling progress).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await params;
  const job = await getJob(jobId);
  if (!job) {
    return NextResponse.json(
      { error: { id: "job_not_found", status: 404, message: `Could not find job ${jobId}` } },
      { status: 404 }
    );
  }
  return NextResponse.json({ data: job });
}
