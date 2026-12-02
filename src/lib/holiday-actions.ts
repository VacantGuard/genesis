"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentBusiness } from "./current-business.ts";
import { OrderError } from "./db.ts";
import { parseDollarsToCents } from "./format.ts";
import { clearHolidayPhoto, saveHolidayPhoto, updateHolidayItem } from "./holiday-menu.ts";

function field(formData: FormData, name: string) {
  return String(formData.get(name) ?? "");
}

function fail(message: string): never {
  redirect(`/terminal/holiday?error=${encodeURIComponent(message)}`);
}

function done(message: string): never {
  revalidatePath("/holiday");
  revalidatePath("/terminal/holiday");
  redirect(`/terminal/holiday?saved=${encodeURIComponent(message)}`);
}

export async function updateHolidayItemAction(formData: FormData) {
  const business = await currentBusiness();
  const itemId = Number(field(formData, "itemId"));
  const name = field(formData, "name").trim().slice(0, 120);
  const description = field(formData, "description").trim().slice(0, 500);
  if (!Number.isInteger(itemId) || itemId < 1) fail("That holiday item could not be found.");
  if (name.length < 2) fail("Enter a name for the holiday item.");
  const sizeIds = formData
    .getAll("sizeId")
    .map((value) => Number(value))
    .filter((id) => Number.isInteger(id) && id > 0);
  const sizes = sizeIds.map((id) => {
    const priceCents = parseDollarsToCents(field(formData, `price-${id}`));
    return { id, priceCents };
  });
  if (sizes.some((size) => size.priceCents === null)) {
    fail("Enter each price in dollars, such as 30 or 55.00.");
  }
  const saved = updateHolidayItem(business.id, {
    itemId,
    name,
    description,
    available: formData.get("available") === "on",
    sizes: sizes.map((size) => ({ id: size.id, priceCents: size.priceCents ?? 0 })),
  });
  if (!saved) fail("That holiday item could not be found.");
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    try {
      const stored = saveHolidayPhoto(business.id, itemId, Buffer.from(await photo.arrayBuffer()));
      if (!stored) fail("That holiday item could not be found.");
    } catch (error) {
      if (error instanceof OrderError) fail(error.message);
      throw error;
    }
  } else if (formData.get("removePhoto") === "on") {
    clearHolidayPhoto(business.id, itemId);
  }
  done("Holiday item saved.");
}
