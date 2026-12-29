"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clearCustomerSession, currentCustomer, signInCustomer, signUpCustomer, updateCustomerProfile } from "./customer-auth";
import { readDeliveryAddress } from "./delivery";
import { requestPasswordReset, resetCustomerPassword } from "./customer-reset";
import { deskIsOpen, GO_LIVE_MESSAGE } from "./go-live";

export type AccountFormState = { error: string };

export type ResetRequestState = { error: string; sent: boolean; logged: boolean };

async function requestOrigin() {
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") || headerStore.get("host") || "";
  const local = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  const proto = headerStore.get("x-forwarded-proto") || (local ? "http" : "https");
  return host ? `${proto}://${host}` : "";
}

export async function signUpAction(_state: AccountFormState, formData: FormData): Promise<AccountFormState> {
  if (!deskIsOpen()) return { error: GO_LIVE_MESSAGE };
  const result = await signUpCustomer({
    name: String(formData.get("name") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    delivery: readDeliveryAddress({
      line1: formData.get("line1"),
      line2: formData.get("line2"),
      city: formData.get("city"),
      state: formData.get("state"),
      postalCode: formData.get("postalCode"),
    }),
    referralCode: String(formData.get("referralCode") ?? ""),
  });
  if (!result.ok) return { error: result.error };
  redirect("/account");
}

export async function signInAction(_state: AccountFormState, formData: FormData): Promise<AccountFormState> {
  if (!deskIsOpen()) return { error: GO_LIVE_MESSAGE };
  const result = await signInCustomer({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (!result.ok) return { error: result.error };
  redirect("/account");
}

export async function updateProfileAction(
  _state: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  if (!deskIsOpen()) return { error: GO_LIVE_MESSAGE };
  const account = await currentCustomer();
  if (!account || account.customerId <= 0) return { error: "Sign in to save your profile." };
  const result = updateCustomerProfile(account, {
    name: String(formData.get("name") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    email: String(formData.get("email") ?? ""),
    companyName: String(formData.get("companyName") ?? ""),
    delivery: readDeliveryAddress({
      line1: formData.get("line1"),
      line2: formData.get("line2"),
      city: formData.get("city"),
      state: formData.get("state"),
      postalCode: formData.get("postalCode"),
    }),
  });
  if (!result.ok) return { error: result.error };
  redirect("/account?saved=1");
}

export async function signOutAction() {
  await clearCustomerSession();
  redirect("/account/login");
}

export async function requestResetAction(_state: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  if (!deskIsOpen()) return { error: GO_LIVE_MESSAGE, sent: false, logged: false };
  const result = await requestPasswordReset({
    phone: String(formData.get("phone") ?? ""),
    linkUrl: `${await requestOrigin()}/account/reset`,
  });
  if (!result.ok) return { error: result.error, sent: false, logged: false };
  return { error: "", sent: true, logged: result.logged };
}

export async function confirmResetAction(_state: AccountFormState, formData: FormData): Promise<AccountFormState> {
  if (!deskIsOpen()) return { error: GO_LIVE_MESSAGE };
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) return { error: "Those passwords do not match." };
  const result = await resetCustomerPassword({
    token: String(formData.get("token") ?? ""),
    password,
  });
  if (!result.ok) return { error: result.error };
  redirect("/account");
}
