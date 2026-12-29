import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { MealPhotoField } from "@/components/terminal/meal-photo-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { currentBusiness } from "@/lib/current-business";
import { formatMoney } from "@/lib/format";
import { HOLIDAY_SECTIONS, holidayEditorSections } from "@/lib/holiday-catalog";
import {
  createHolidayItemAction,
  deleteHolidayItemAction,
  setHolidayMenuLiveAction,
  updateHolidayItemAction,
} from "@/lib/holiday-actions";
import { holidayMenuIsLive } from "@/lib/holiday-live";
import { listHolidayItems } from "@/lib/holiday-menu";

export default async function HolidayDeskPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const query = await searchParams;
  const business = await currentBusiness();
  const items = listHolidayItems(business.id);
  const sections = holidayEditorSections(items.map((item) => item.section));
  const live = holidayMenuIsLive(business.id);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <div>
        <h1 className="font-heading text-3xl font-semibold tracking-tight">Holiday menu</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          These meals stay off the weekly menu. Each size keeps the price you save here.
        </p>
      </div>
      <Flash error={query.error} saved={query.saved} />
      <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <div>
          <h2 className="font-heading text-xl font-semibold">Public holiday menu</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {live
              ? "Customers can see the holiday menu and order from it."
              : "Customers cannot see the holiday menu or order from it. You can still edit meals here."}
          </p>
        </div>
        <form action={setHolidayMenuLiveAction}>
          <input type="hidden" name="live" value={live ? "0" : "1"} />
          <Button type="submit" variant={live ? "outline" : "default"}>
            {live ? "Turn holiday menu off" : "Turn holiday menu on"}
          </Button>
        </form>
      </section>
      <datalist id="holiday-sections">
        {HOLIDAY_SECTIONS.map((section) => (
          <option key={section} value={section} />
        ))}
      </datalist>
      <form action={createHolidayItemAction} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <h2 className="font-heading text-xl font-semibold">Add a holiday meal</h2>
        <label className="flex flex-col gap-1 text-sm">
          Section
          <Input name="section" list="holiday-sections" placeholder="Beef" required />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Name
          <Input name="name" required />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Description
          <Textarea name="description" rows={3} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            Size
            <Input name="sizeLabel" placeholder="Half pan" required />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Price
            <Input name="price" placeholder="55.00" inputMode="decimal" required />
          </label>
        </div>
        <MealPhotoField />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="available" defaultChecked />
          Show on the public holiday menu
        </label>
        <Button type="submit" className="w-fit">
          Add holiday meal
        </Button>
      </form>
      {sections.map((section) => (
        <section key={section} className="flex flex-col gap-4">
          <h2 className="font-heading text-xl font-semibold">{section}</h2>
          {items
            .filter((item) => item.section === section)
            .map((item) => (
              <div key={item.id} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <form action={updateHolidayItemAction} className="flex flex-col gap-3">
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
                  Section
                  <Input name="section" list="holiday-sections" defaultValue={item.section} required />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Name
                  <Input name="name" defaultValue={item.name} required />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Description
                  <Textarea name="description" defaultValue={item.description} rows={3} />
                </label>
                <div className="grid gap-3">
                  {item.sizes.map((size) => (
                    <div key={size.id} className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
                      <input type="hidden" name="sizeId" value={size.id} />
                      <label className="flex flex-col gap-1 text-sm">
                        Size
                        <Input name={`label-${size.id}`} defaultValue={size.label} required />
                      </label>
                      <label className="flex flex-col gap-1 text-sm">
                        Price
                        <span className="text-xs text-muted-foreground">Now {formatMoney(size.priceCents)}</span>
                        <Input
                          name={`price-${size.id}`}
                          defaultValue={(size.priceCents / 100).toFixed(2)}
                          inputMode="decimal"
                          required
                        />
                      </label>
                      {item.sizes.length > 1 ? (
                        <label className="flex items-center gap-2 text-sm sm:col-span-2">
                          <input type="checkbox" name={`removeSize-${size.id}`} />
                          Remove this size
                        </label>
                      ) : null}
                    </div>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm">
                    Add a size
                    <Input name="newSizeLabel" placeholder="8x8 pan" />
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    Price for the new size
                    <Input name="newSizePrice" placeholder="30.00" inputMode="decimal" />
                  </label>
                </div>
                <MealPhotoField currentUrl={item.photoUrl} />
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
              <form action={deleteHolidayItemAction}>
                <input type="hidden" name="itemId" value={item.id} />
                <ConfirmButton message={`Remove ${item.name} from the holiday menu?`}>Delete</ConfirmButton>
              </form>
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}
