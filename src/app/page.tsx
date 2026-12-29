import { LaunchAnticipation } from "@/components/launch-anticipation";
import { PublicSite } from "@/components/public-site";
import { checkoutDetails, currentCustomer } from "@/lib/customer-auth";
import { rewardsForAccount } from "@/lib/rewards";
import { getHomepageBusiness, getMenuWeekNote } from "@/lib/businesses";
import { visitorSeesMenu } from "@/lib/go-live";
import { homepageHolidayMenuLive } from "@/lib/holiday-live";
import { getPublicMenu } from "@/lib/menu";
import { listReviews } from "@/lib/reviews";
import { deliveryChoices, extraDeliveryDates, skippedDeliveryDates } from "@/lib/delivery-dates";
import { stripePublishableKey } from "@/lib/stripe";
import { zelleAccount } from "@/lib/zelle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function generateMetadata() {
  if (!(await visitorSeesMenu())) {
    return { title: "TigEats", description: "The site will go live Tuesday at 11:00am Central." };
  }
  const business = getHomepageBusiness();
  return {
    title: business.name,
    description: business.about.slice(0, 160),
  };
}

export default async function HomePage() {
  if (!(await visitorSeesMenu())) return <LaunchAnticipation />;
  const business = getHomepageBusiness();
  const menu = getPublicMenu(business.id);
  const account = await currentCustomer();
  const rewards =
    account && account.customerId > 0 && account.businessId === business.id
      ? rewardsForAccount(account.id, business.id)
      : null;
  return (
    <PublicSite
      profile={{ name: business.name, about: business.about, weekNote: getMenuWeekNote(business.id) }}
      menu={menu}
      reviews={listReviews(business.id)}
      businessSlug={business.slug}
      accountName={account?.name ?? null}
      checkout={checkoutDetails(account, business.id)}
      pointsBalance={rewards?.points ?? 0}
      signedIn={Boolean(rewards)}
      stripePublishableKey={stripePublishableKey(business.id)}
      canPayWithZelle={Boolean(zelleAccount(business.id))}
      deliveryChoices={deliveryChoices(new Date(), skippedDeliveryDates(business.id), extraDeliveryDates(business.id))}
      holidayLive={homepageHolidayMenuLive()}
    />
  );
}
