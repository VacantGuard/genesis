import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { holidayItemBusinessId, holidayMenuIsLive } from "@/lib/holiday-live";
import { readHolidayPhoto } from "@/lib/holiday-menu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId < 1) {
    return NextResponse.json({ error: "That photo could not be found." }, { status: 404 });
  }
  const businessId = holidayItemBusinessId(itemId);
  if (!businessId) return NextResponse.json({ error: "That photo could not be found." }, { status: 404 });
  if (!holidayMenuIsLive(businessId) && !(await getSession())) {
    return NextResponse.json({ error: "That photo could not be found." }, { status: 404 });
  }
  const photo = readHolidayPhoto(itemId);
  if (!photo) return NextResponse.json({ error: "That photo could not be found." }, { status: 404 });
  return new NextResponse(new Uint8Array(photo.bytes), {
    headers: {
      "content-type": photo.contentType,
      "content-length": String(photo.bytes.length),
      "cache-control": "public, max-age=300",
    },
  });
}
