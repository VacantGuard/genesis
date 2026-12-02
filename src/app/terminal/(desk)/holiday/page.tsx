import { Flash } from "@/components/flash";
import { MealPhotoField } from "@/components/terminal/meal-photo-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { currentBusiness } from "@/lib/current-business";
import { formatMoney } from "@/lib/format";
import { HOLIDAY_SECTIONS } from "@/lib/holiday-catalog";
import { listHolidayItems } from "@/lib/holiday-menu";
import { updateHolidayItemAction } from "@/lib/holiday-actions";

export default async function HolidayDeskPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const query = await searchParams;
  const business = await currentBusiness();
  const items = listHolidayItems(business.id);
  const sections = HOLIDAY_SECTIONS.filter((section) => items.some((item) => item.section === section));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <div>
        <h1 className="font-heading text-3xl font-semibold tracking-tight">Holiday menu</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          These meals stay off the weekly menu. Each size keeps the price you save here.
        </p>
      </div>
      <Flash error={query.error} saved={query.saved} />
      {sections.map((section) => (
        <section key={section} className="flex flex-col gap-4">
          <h2 className="font-heading text-xl font-semibold">{section}</h2>
          {items
            .filter((item) => item.section === section)
            .map((item) => (
              <form key={item.id} action={updateHolidayItemAction} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                <input type="hidden" name="itemId" value={item.id} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant={item.available ? "default" : "secondary"}>
                    {item.available ? "On the holiday menu" : "Hidden"}
                  </Badge>
                  {item.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.photoUrl} alt="" className="size-16 rounded-md object-cover" />
                  ) : null}
                </div>
                <label className="flex flex-col gap-1 text-sm">
                  Name
                  <Input name="name" defaultValue={item.name} required />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Note for the customer
                  <Textarea name="description" defaultValue={item.description} rows={3} />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  {item.sizes.map((size) => (
                    <label key={size.id} className="flex flex-col gap-1 text-sm">
                      {size.label}
                      <span className="text-xs text-muted-foreground">Now {formatMoney(size.priceCents)}</span>
                      <input type="hidden" name="sizeId" value={size.id} />
                      <Input name={`price-${size.id}`} defaultValue={(size.priceCents / 100).toFixed(2)} inputMode="decimal" required />
                    </label>
                  ))}
                </div>
                <MealPhotoField />
                {item.photoUrl ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="removePhoto" />
                    Remove the current photo
                  </label>
                ) : null}
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="available" defaultChecked={item.available} />
                  Show on the public holiday menu
                </label>
                <Button type="submit" className="w-fit">
                  Save holiday item
                </Button>
              </form>
            ))}
        </section>
      ))}
    </div>
  );
}
