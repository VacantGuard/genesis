import { redirect } from "next/navigation";

export default async function CustomerSignupRedirect({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const referralCode = ((await searchParams).ref ?? "").trim();
  redirect(referralCode ? `/signup?ref=${encodeURIComponent(referralCode)}` : "/signup");
}
