"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "./auth.ts";
import { currentBusiness } from "./current-business.ts";
import { OrderError } from "./db.ts";
import { parseDollarsToCents } from "./format.ts";
import { setHolidayMenuLive } from "./holiday-live.ts";
import {
  clearHolidayPhoto,
  createHolidayItem,
  deleteHolidayItem,
  saveHolidayPhoto,
  updateHolidayItem,
} from "./holiday-menu.ts";

function field(formData: FormData, name: string) {
  return String(formData.get(name) ?? "");
}

function fail(message: string): never {
  redirect(`/terminal/holiday?error=${encodeURIComponent(message)}`);
}

function done(message: string): never {
  revalidatePath("/holiday");
  revalidatePath("/terminal/holiday");
  revalidatePath("/");
  revalidatePath("/b/tigeats");
  redirect(`/terminal/holiday?saved=${encodeURIComponent(message)}`);
}

export async function setHolidayMenuLiveAction(formData: FormData) {
  await requireSession();
  const business = await currentBusiness();
  const live = field(formData, "live") === "1";
  setHolidayMenuLive(business.id, live);
  done(live ? "Holiday menu is on for the public site." : "Holiday menu is off. Meals, photos, and past orders are still saved.");
}

function cleanSection(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 40);
}

function cleanLabel(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 80);
}

async function storePhoto(businessId: number, itemId: number, formData: FormData) {
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    try {
      const stored = saveHolidayPhoto(businessId, itemId, Buffer.from(await photo.arrayBuffer()));
      if (!stored) fail("That holiday item could not be found.");
    } catch (error) {
      if (error instanceof OrderError) fail(error.message);
      throw error;
    }
    return;
  }
  if (formData.get("removePhoto") === "on") clearHolidayPhoto(businessId, itemId);
}

export async function createHolidayItemAction(formData: FormData) {
  const business = await currentBusiness();
  const section = cleanSection(field(formData, "section"));
  const name = field(formData, "name").trim().slice(0, 120);
  const description = field(formData, "description").trim().slice(0, 500);
  const sizeLabel = cleanLabel(field(formData, "sizeLabel"));
  const priceCents = parseDollarsToCents(field(formData, "price"));
  if (section.length < 2) fail("Enter a section, such as Beef or Sweets.");
  if (name.length < 2) fail("Enter a name for the holiday item.");
  if (sizeLabel.length < 1) fail("Enter a size, such as Half pan or Each.");
  if (priceCents === null) fail("Enter a price in dollars, such as 30 or 55.00.");
  const itemId = createHolidayItem(business.id, {
    section,
    name,
    description,
    available: formData.get("available") === "on",
    sizeLabel,
    priceCents,
  });
  await storePhoto(business.id, itemId, formData);
  done("Holiday item added.");
}

export async function updateHolidayItemAction(formData: FormData) {
  const business = await currentBusiness();
  const itemId = Number(field(formData, "itemId"));
  const section = cleanSection(field(formData, "section"));
  const name = field(formData, "name").trim().slice(0, 120);
  const description = field(formData, "description").trim().slice(0, 500);
  if (!Number.isInteger(itemId) || itemId < 1) fail("That holiday item could not be found.");
  if (section.length < 2) fail("Enter a section, such as Beef or Sweets.");
  if (name.length < 2) fail("Enter a name for the holiday item.");
  const sizeIds = formData
    .getAll("sizeId")
    .map((value) => Number(value))
    .filter((id) => Number.isInteger(id) && id > 0);
  const sizes = sizeIds.map((id) => {
    const label = cleanLabel(field(formData, `label-${id}`));
    const priceCents = parseDollarsToCents(field(formData, `price-${id}`));
    return { id, label, priceCents };
  });
  if (sizes.some((size) => size.label.length < 1)) fail("Enter a size, such as Half pan or Each.");
  if (sizes.some((size) => size.priceCents === null)) {
    fail("Enter each price in dollars, such as 30 or 55.00.");
  }
  const removeSizeIds = sizeIds.filter((id) => formData.get(`removeSize-${id}`) === "on");
  const newLabel = cleanLabel(field(formData, "newSizeLabel"));
  const newPriceRaw = field(formData, "newSizePrice").trim();
  let newSize: { label: string; priceCents: number } | null = null;
  if (newLabel || newPriceRaw) {
    const priceCents = parseDollarsToCents(newPriceRaw);
    if (newLabel.length < 1 || priceCents === null) {
      fail("Enter both a size and a price to add another size.");
    }
    newSize = { label: newLabel, priceCents };
  }
  try {
    const saved = updateHolidayItem(business.id, {
      itemId,
      section,
      name,
      description,
      available: formData.get("available") === "on",
      sizes: sizes.map((size) => ({ id: size.id, label: size.label, priceCents: size.priceCents ?? 0 })),
      removeSizeIds,
      newSize,
    });
    if (!saved) fail("That holiday item could not be found.");
  } catch (error) {
    if (error instanceof OrderError) fail(error.message);
    throw error;
  }
  await storePhoto(business.id, itemId, formData);
  done("Holiday item saved.");
}

export async function deleteHolidayItemAction(formData: FormData) {
  const business = await currentBusiness();
  const itemId = Number(field(formData, "itemId"));
  if (!Number.isInteger(itemId) || itemId < 1) fail("That holiday item could not be found.");
  const removed = deleteHolidayItem(business.id, itemId);
  if (!removed) fail("That holiday item could not be found.");
  done("Holiday item removed.");
}
