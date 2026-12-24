"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import {
  ADMIN_USERNAME,
  clearSessionCookie,
  credentialsMatch,
  requireSession,
  setSessionCookie,
} from "@/lib/auth";
import { deskIsOpen, GO_LIVE_MESSAGE } from "@/lib/go-live";
import { publishMenuUpdate } from "@/lib/agent";
import { menuLink, setMenuWeekNote, updateBusinessProfile, type BusinessRecord } from "@/lib/businesses";
import { currentBusiness } from "@/lib/current-business";
import {
  addCustomDeliveryDate,
  extraDeliveryDates,
  formatDeliveryDate,
  setDeliveryDateSkipped,
  staffDeliveryDates,
} from "@/lib/delivery-dates";
import {
  deleteCompany,
  deleteCustomer,
  saveCompany,
  saveCustomer,
} from "@/lib/directory";
import { OrderError } from "@/lib/db";
import { textSettings, textStatusCallbackUrl } from "@/lib/messaging";
import { parseDollarsToCents } from "@/lib/format";
import { saveMealPhoto, clearMealPhoto } from "@/lib/meal-photo";
import {
  createMenuItem,
  deleteMenuItem,
  setMenuItemAvailability,
  updateMenuItem,
} from "@/lib/menu";
import { addDriver, removeDriver, saveRouteStart } from "@/lib/driver-route";
import { markZelleReceived } from "@/lib/orders";
import { findTextPhoto, sniffPhoto, TEXT_PHOTO_MAX_BYTES, textPhotoPublicUrl } from "@/lib/text-media";
import { sendCampaign } from "@/lib/texts";

export type LoginState = { error: string };

function field(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function checked(formData: FormData, key: string) {
  return formData.getAll(key).includes("1");
}

function redirectWithNote(path: string, key: string, message: string): never {
  const join = path.includes("?") ? "&" : "?";
  redirect(`${path}${join}${key}=${encodeURIComponent(message)}`);
}

function bounce(path: string, message: string): never {
  redirectWithNote(path, "error", message);
}

async function deskBusiness() {
  await requireSession();
  return currentBusiness();
}
async function tellAgent(business: BusinessRecord, summary: string, staffMessage: string) {
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") || headerStore.get("host") || "127.0.0.1:43123";
  const proto = headerStore.get("x-forwarded-proto") || "http";
  const result = await publishMenuUpdate({ business, summary, origin: `${proto}://${host}` });
  const note = result.delivery === "sent"
    ? ` Slack can send ${result.menuUrl} to ${result.clientCount} clients.`
    : " Add the n8n webhook on the Agent page so Slack can send clients the link.";
  const posted = result.slack.configured
    ? result.slack.ok
      ? " The menu update was posted in the menu Slack channel."
      : ` ${result.slack.detail}`
    : "";
  await saved("/terminal/menu", `${staffMessage}${note}${posted}`);
}

async function saved(path: string, message: string): Promise<never> {
  const business = await currentBusiness();
  revalidatePath("/");
  revalidatePath(`/b/${business.slug}`);
  revalidatePath(path.split("?")[0] || path);
  redirectWithNote(path, "saved", message);
}

function optionalId(raw: string) {
  if (!raw) return undefined;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) return undefined;
  return id;
}

export async function loginAction(_state: LoginState, formData: FormData): Promise<LoginState> {
  const username = field(formData, "username");
  const password = field(formData, "password");
  if (!deskIsOpen() && username !== ADMIN_USERNAME) {
    return { error: GO_LIVE_MESSAGE };
  }
  if (!credentialsMatch(username, password)) {
    return { error: "Those credentials do not match the staff login." };
  }
  await setSessionCookie(username);
  redirect("/terminal");
}

export async function logoutAction() {
  await clearSessionCookie();
  redirect("/terminal/login");
}

export async function saveProfileAction(formData: FormData) {
  const business = await deskBusiness();
  const name = field(formData, "name");
  const about = field(formData, "about");
  if (name.length < 2 || name.length > 80) {
    bounce("/terminal/profile", "The business name needs 2 to 80 characters.");
  }
  if (about.length < 10 || about.length > 4000) {
    bounce("/terminal/profile", "About copy needs between 10 and 4000 characters.");
  }
  updateBusinessProfile(business.id, name, about);
  await saved("/terminal/profile", "Business profile saved. The public page will show it on the next load.");
}

function wholeNumber(formData: FormData, key: string, label: string, max: number) {
  const raw = field(formData, key);
  if (!raw) return null;
  if (!/^\d+$/.test(raw) || Number(raw) > max) {
    bounce("/terminal/menu", `${label} needs a whole number up to ${max}.`);
  }
  return Number(raw);
}

function readItem(formData: FormData) {
  const categoryId = optionalId(field(formData, "categoryId"));
  const name = field(formData, "name");
  const description = field(formData, "description");
  const priceCents = parseDollarsToCents(field(formData, "price"));
  const available = checked(formData, "available");
  const calories = wholeNumber(formData, "calories", "Calories", 9999);
  const protein = wholeNumber(formData, "protein", "Protein", 999);
  if (name.length < 2 || name.length > 80) {
    bounce("/terminal/menu", "Meal names need 2 to 80 characters.");
  }
  if (description.length > 400) {
    bounce("/terminal/menu", "Keep the description under 400 characters.");
  }
  if (priceCents === null) {
    bounce("/terminal/menu", "Enter a price in dollars, such as 14 or 14.50.");
  }
  return { categoryId, name, description, priceCents, available, calories, protein };
}

export async function saveMenuWeekAction(formData: FormData) {
  const business = await deskBusiness();
  const weekOf = field(formData, "weekOf");
  if (weekOf.length > 80) {
    bounce("/terminal/menu", "Keep the week line under 80 characters.");
  }
  setMenuWeekNote(business.id, weekOf);
  await saved(
    "/terminal/menu",
    weekOf ? "Week line saved on the public menu." : "Week line cleared on the public menu.",
  );
}

export async function skipDeliveryDateAction(formData: FormData) {
  const business = await deskBusiness();
  const date = field(formData, "date");
  const restore = field(formData, "restore") === "1";
  if (!staffDeliveryDates(new Date(), extraDeliveryDates(business.id)).some((choice) => choice.date === date)) {
    bounce("/terminal/menu", "That delivery day can no longer be changed.");
  }
  setDeliveryDateSkipped(business.id, date, !restore);
  const label = formatDeliveryDate(date);
  await saved(
    "/terminal/menu",
    restore ? `${label} is back on checkout.` : `${label} is skipped. Customers cannot choose it.`,
  );
}

export async function addCustomDeliveryDateAction(formData: FormData) {
  const business = await deskBusiness();
  const date = field(formData, "date");
  const error = addCustomDeliveryDate(business.id, date);
  if (error) bounce("/terminal/menu", error);
  await saved("/terminal/menu", `${formatDeliveryDate(date)} is a delivery day.`);
}

async function mealPhoto(formData: FormData) {
  const file = formData.get("photo");
  const remove = field(formData, "removePhoto") === "1";
  if (!(file instanceof File) || file.size === 0) return { bytes: null as Buffer | null, remove };
  if (file.size > TEXT_PHOTO_MAX_BYTES) {
    bounce("/terminal/menu", "That photo is over 4 MB. Use a smaller jpg or png.");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!sniffPhoto(bytes)) bounce("/terminal/menu", "Attach a jpg or png.");
  return { bytes, remove: false };
}

function storeMealPhoto(businessId: number, menuItemId: number, photo: { bytes: Buffer | null; remove: boolean }) {
  try {
    if (photo.bytes) {
      if (!saveMealPhoto(businessId, menuItemId, photo.bytes)) {
        bounce("/terminal/menu", "That meal could not be found.");
      }
      return;
    }
    if (photo.remove) clearMealPhoto(businessId, menuItemId);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof OrderError) bounce("/terminal/menu", error.message);
    console.error("Meal photo save failed", error);
    bounce("/terminal/menu", "That photo could not be saved. Use a smaller jpg or png.");
  }
}

export async function createMenuItemAction(formData: FormData) {
  const business = await deskBusiness();
  const item = readItem(formData);
  const photo = await mealPhoto(formData);
  const mealId = createMenuItem({ businessId: business.id, ...item });
  if (!mealId) bounce("/terminal/menu", "That meal could not be added.");
  storeMealPhoto(business.id, mealId, photo);
  await tellAgent(business, `${item.name} is on the weekly menu.`, `${item.name} is on the weekly menu.`);
}

export async function updateMenuItemAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  if (!id) bounce("/terminal/menu", "That meal could not be found.");
  const item = readItem(formData);
  const photo = await mealPhoto(formData);
  const updated = updateMenuItem({ businessId: business.id, id, ...item });
  if (!updated) bounce("/terminal/menu", "That meal is not on this business.");
  storeMealPhoto(business.id, id, photo);
  await tellAgent(business, `${item.name} was updated on the weekly menu.`, `${item.name} was updated on the public menu.`);
}

export async function addDriverAction(formData: FormData) {
  const business = await deskBusiness();
  try {
    addDriver(business.id, { name: field(formData, "name"), phone: field(formData, "phone") });
  } catch (error) {
    unstable_rethrow(error);
    bounce("/terminal/orders", error instanceof Error ? error.message : "That driver could not be saved.");
  }
  await saved("/terminal/orders", "Driver saved. The agent can text this number a delivery route.");
}

export async function removeDriverAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  if (!id || !removeDriver(business.id, id)) bounce("/terminal/orders", "That driver could not be removed.");
  await saved("/terminal/orders", "Driver removed.");
}

export async function saveRouteStartAction(formData: FormData) {
  const business = await deskBusiness();
  const start = saveRouteStart(business.id, field(formData, "start"));
  await saved(
    "/terminal/orders",
    start ? "Route start saved. Driver maps begin there." : "Route start cleared. Driver maps begin at the driver's location.",
  );
}

function ordersListPath(formData: FormData) {
  const day = field(formData, "day");
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `/terminal/orders?day=${day}` : "/terminal/orders";
}

export async function markZelleReceivedAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  const path = ordersListPath(formData);
  if (!id || !markZelleReceived(business.id, id)) {
    bounce(path, "That Zelle order could not be marked received.");
  }
  await saved(path, "Zelle transfer marked received.");
}

export async function setAvailabilityAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  if (!id) bounce("/terminal/menu", "That meal could not be found.");
  const available = field(formData, "available") === "1";
  const updated = setMenuItemAvailability(business.id, id, available);
  if (!updated) bounce("/terminal/menu", "That meal is not on this business.");
  await tellAgent(
    business,
    available ? "A meal is available again." : "A meal is sold out.",
    available ? "Meal is available on the public menu." : "Meal is marked sold out.",
  );
}

export async function deleteMenuItemAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  if (!id) bounce("/terminal/menu", "That meal could not be found.");
  const removed = deleteMenuItem(business.id, id);
  if (!removed) bounce("/terminal/menu", "That meal is not on this business.");
  await tellAgent(business, "A meal was removed from the weekly menu.", "Meal removed from the menu.");
}

function readCompany(formData: FormData) {
  const name = field(formData, "name");
  const contactName = field(formData, "contactName");
  const phone = field(formData, "phone");
  const email = field(formData, "email");
  const notes = field(formData, "notes");
  if (name.length < 2 || name.length > 80) {
    bounce("/terminal/companies", "Company names need 2 to 80 characters.");
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    bounce("/terminal/companies", "That email does not look right.");
  }
  return { name, contactName, phone, email, notes };
}

export async function saveCompanyAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  const company = readCompany(formData);
  saveCompany({ businessId: business.id, id, ...company });
  await saved("/terminal/companies", id ? "Company updated." : "Company added.");
}

export async function deleteCompanyAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  if (!id) bounce("/terminal/companies", "That company could not be found.");
  deleteCompany(business.id, id);
  await saved("/terminal/companies", "Company removed. Linked customers are now unassigned.");
}

function readCustomer(formData: FormData) {
  const name = field(formData, "name");
  const phone = field(formData, "phone");
  const email = field(formData, "email");
  const notes = field(formData, "notes");
  const companyRaw = field(formData, "companyId");
  const companyId = companyRaw ? optionalId(companyRaw) ?? null : null;
  const delivery = {
    line1: field(formData, "deliveryLine1"),
    line2: field(formData, "deliveryLine2"),
    city: field(formData, "deliveryCity"),
    state: field(formData, "deliveryState").toUpperCase(),
    postalCode: field(formData, "deliveryPostalCode"),
  };
  if (companyRaw && !companyId) {
    bounce("/terminal/customers", "Choose a valid company.");
  }
  if (name.length < 2 || name.length > 80) {
    bounce("/terminal/customers", "Customer names need 2 to 80 characters.");
  }
  if (!phone && !email) {
    bounce("/terminal/customers", "Add a phone number or an email.");
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    bounce("/terminal/customers", "That email does not look right.");
  }
  if (!delivery.line1 || delivery.line1.length < 3) {
    bounce("/terminal/customers", "Enter a delivery street address.");
  }
  if (!delivery.city || delivery.city.length < 2) {
    bounce("/terminal/customers", "Enter the delivery city.");
  }
  if (!delivery.state || delivery.state.length < 2) {
    bounce("/terminal/customers", "Enter the delivery state.");
  }
  if (!delivery.postalCode || delivery.postalCode.length < 3) {
    bounce("/terminal/customers", "Enter the delivery ZIP or postal code.");
  }
  return { name, phone, email, companyId, notes, delivery };
}

export async function saveCustomerAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  const customer = readCustomer(formData);
  const savedCustomer = saveCustomer({ businessId: business.id, id, ...customer });
  if (!savedCustomer) bounce("/terminal/customers", "That company is not on this business.");
  await saved("/terminal/customers", id ? "Customer updated." : "Customer added.");
}

export async function deleteCustomerAction(formData: FormData) {
  const business = await deskBusiness();
  const id = optionalId(field(formData, "id"));
  if (!id) bounce("/terminal/customers", "That customer could not be found.");
  deleteCustomer(business.id, id);
  await saved("/terminal/customers", "Customer removed. Past orders stay on the list.");
}

export async function sendCampaignAction(input: {
  message: string;
  includeCustomers: boolean;
  includeCompanyContacts: boolean;
  mediaToken?: string;
}): Promise<
  | { ok: true; recipientCount: number; sentCount: number; failedCount: number; linkUrl: string; mode: "sent" | "logged" }
  | { ok: false; error: string }
> {
  const business = await deskBusiness();
  const message = input.message.trim();
  if (message.length < 2 || message.length > 480) {
    return { ok: false, error: "Write a message between 2 and 480 characters." };
  }
  if (!input.includeCustomers && !input.includeCompanyContacts) {
    return { ok: false, error: "Choose customers, company contacts, or both." };
  }

  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") || headerStore.get("host") || "127.0.0.1:43123";
  const proto = headerStore.get("x-forwarded-proto") || "http";
  const origin = `${proto}://${host}`;
  const linkUrl = menuLink(business.slug, origin);
  const mediaToken = input.mediaToken?.trim() || "";
  let mediaUrl = "";
  let mediaName = "";
  if (mediaToken) {
    const photo = findTextPhoto(business.id, mediaToken);
    if (!photo) return { ok: false, error: "That photo is no longer on this desk. Attach it again." };
    const settings = textSettings(business.id);
    if (settings.platform !== "twilio" || !settings.ready) {
      return {
        ok: false,
        error: "Connect Twilio on this page before sending a photo. A text without a photo stays a normal text.",
      };
    }
    mediaUrl = textPhotoPublicUrl(origin, photo);
    if (!mediaUrl) return { ok: false, error: "This desk has no public address Twilio can use for the photo." };
    mediaName = photo.filename;
  }

  try {
    const result = await sendCampaign({
      businessId: business.id,
      message,
      linkUrl,
      includeCustomers: input.includeCustomers,
      includeCompanyContacts: input.includeCompanyContacts,
      statusCallbackUrl: textStatusCallbackUrl(origin),
      mediaUrl,
      mediaName,
    });
    revalidatePath("/terminal/campaigns");
    return {
      ok: true,
      recipientCount: result.recipientCount,
      sentCount: result.sentCount,
      failedCount: result.failedCount,
      linkUrl: result.linkUrl,
      mode: result.mode,
    };
  } catch (error) {
    if (error instanceof OrderError) return { ok: false, error: error.message };
    throw error;
  }
}
