import { NextRequest, NextResponse } from "next/server";
import { isValidSecretKey } from "~/lib/server/isValidSecretKey";
import { getCacheStats } from "@devographics/fetch";

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key");
  if (!isValidSecretKey(key)) {
    return NextResponse.json({ error: "invalid_key" });
  } else {
    const data = getCacheStats();
    return NextResponse.json({ data });
  }
}
