import Link from "next/link";
import { HolidaySite } from "@/components/holiday-site";
import { LaunchAnticipation } from "@/components/launch-anticipation";
import { PublicFooter, PublicHeader, PublicPage } from "@/components/public-chrome";
import { getHomepageBusiness } from "@/lib/businesses";
import { checkoutDetails, currentCustomer } from "@/lib/customer-auth";
import { rewardsForAccount } from "@/lib/rewards";
import { visitorSeesMenu } from "@/lib/go-live";
import { HOLIDAY_NOTES, holidayPublicSections } from "@/lib/holiday-catalog";
import { holidayMenuIsLive } from "@/lib/holiday-live";
import { listPublicHolidayItems } from "@/lib/holiday-menu";
import { stripePublishableKey } from "@/lib/stripe";
import { zelleAccount } from "@/lib/zelle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = {
  title: "Holiday menu · TigEats",
  description: "A TigEats holiday menu, separate from the weekly meals.",
};

export default async function HolidayPage() {
  if (!(await visitorSeesMenu())) return <LaunchAnticipation />;
  const business = getHomepageBusiness();
  const live = holidayMenuIsLive(business.id);
  if (!live) {
    return (
      <PublicPage>
        <PublicHeader holidayLive={false} />
        <main className="mx-auto flex max-w-xl flex-col gap-4 px-6 py-16">
          <h1 className="font-serif text-4xl tracking-tight">Holiday menu</h1>
          <p className="text-sm leading-6 text-[#5d7568]">
            The holiday menu is off. The weekly menu is still open.
          </p>
          <Link href="/" className="text-sm font-medium text-[#fc968a] underline-offset-4 hover:underline">
            Weekly menu
          </Link>
        </main>
        <PublicFooter />
      </PublicPage>
    );
  }
  const account = await currentCustomer();
  const rewards =
    account && account.customerId > 0 && account.businessId === business.id
      ? rewardsForAccount(account.id, business.id)
      : null;
  const items = listPublicHolidayItems(business.id);
  const sections = holidayPublicSections(items.map((item) => item.section));
  return (
    <HolidaySite
      businessSlug={business.slug}
      items={items}
      sections={sections}
      notes={HOLIDAY_NOTES}
      checkout={checkoutDetails(account, business.id)}
      stripePublishableKey={stripePublishableKey(business.id)}
      canPayWithZelle={Boolean(zelleAccount(business.id))}
      pointsBalance={rewards?.points ?? 0}
      signedIn={Boolean(rewards)}
    />
  );
}
