import { HolidaySite } from "@/components/holiday-site";
import { LaunchAnticipation } from "@/components/launch-anticipation";
import { getHomepageBusiness } from "@/lib/businesses";
import { checkoutDetails, currentCustomer } from "@/lib/customer-auth";
import { deliveryChoices, skippedDeliveryDates } from "@/lib/delivery-dates";
import { visitorSeesMenu } from "@/lib/go-live";
import { HOLIDAY_NOTES, HOLIDAY_SECTIONS } from "@/lib/holiday-catalog";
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
  const account = await currentCustomer();
  const items = listPublicHolidayItems(business.id);
  const sections = HOLIDAY_SECTIONS.filter((section) => section === "Notes" || items.some((item) => item.section === section));
  return (
    <HolidaySite
      businessSlug={business.slug}
      items={items}
      sections={sections}
      notes={HOLIDAY_NOTES}
      checkout={checkoutDetails(account, business.id)}
      stripePublishableKey={stripePublishableKey(business.id)}
      canPayWithZelle={Boolean(zelleAccount(business.id))}
      deliveryChoices={deliveryChoices(new Date(), skippedDeliveryDates(business.id))}
    />
  );
}
