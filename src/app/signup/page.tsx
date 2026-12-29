import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountAuthForm } from "@/components/account-auth-form";
import { PublicFooter, PublicHeader, PublicPage } from "@/components/public-chrome";
import { currentCustomer } from "@/lib/customer-auth";
import { homepageHolidayMenuLive } from "@/lib/holiday-live";

export const metadata = { title: "Create account" };

export default async function PublicSignupPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  if (await currentCustomer()) redirect("/account");
  const referralCode = ((await searchParams).ref ?? "").trim();

  return (
    <PublicPage>
      <PublicHeader holidayLive={homepageHolidayMenuLive()} />
      <main className="mx-auto flex max-w-md flex-col px-6 py-14">
        <h1 className="font-serif text-4xl tracking-tight sm:text-5xl">Create account</h1>
        <p className="mt-3 text-sm leading-6 text-[#5d7568]">
          Save your name, phone, email, and delivery address. After this, checkout fills those in for you.
        </p>
        {referralCode ? (
          <p className="mt-3 text-sm leading-6 text-[#5d7568]">
            This signup uses a referral link. After your first order, you and the person who referred you each
            get 30 points.
          </p>
        ) : null}
        <AccountAuthForm mode="signup" referralCode={referralCode} />
        <Link href="/account/login" className="mt-6 text-sm underline">
          Already have an account
        </Link>
        <Link href="/" className="mt-3 text-sm text-[#5d7568]">
          Back to the menu
        </Link>
      </main>
      <PublicFooter />
    </PublicPage>
  );
}
