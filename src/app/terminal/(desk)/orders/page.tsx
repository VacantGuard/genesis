import { addDriverAction, markZelleReceivedAction, removeDriverAction, saveRouteStartAction } from "@/lib/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { currentBusiness } from "@/lib/current-business";
import {
  deliveryChoices,
  displayDeliveryDate,
  extraDeliveryDates,
  formatDeliveryDate,
  isWeeklyDeliveryDate,
  skippedDeliveryDates,
  staffDeliveryDates,
} from "@/lib/delivery-dates";
import { listDrivers, routeStartAddress } from "@/lib/driver-route";
import { formatMoney, formatWhen } from "@/lib/format";
import { listOrders } from "@/lib/orders";

function deliveryDayChoices(
  orders: { deliveryDate: string }[],
  selectedDay: string,
  skipped: ReadonlySet<string>,
  extra: ReadonlySet<string>,
  now: Date,
) {
  const dates = new Set<string>();
  if (selectedDay) dates.add(selectedDay);
  for (const order of orders) {
    if (isWeeklyDeliveryDate(order.deliveryDate, extra)) dates.add(order.deliveryDate);
  }
  for (const choice of deliveryChoices(now, skipped, extra)) dates.add(choice.date);
  const manageable = new Set(staffDeliveryDates(now, extra).map((choice) => choice.date));
  for (const date of skipped) {
    if (manageable.has(date)) dates.add(date);
  }
  return [...dates].sort((a, b) => b.localeCompare(a));
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ day?: string }>;
}) {
  const query = await searchParams;
  const business = await currentBusiness();
  const orders = listOrders(business.id);
  const extra = extraDeliveryDates(business.id);
  const selectedDay = query.day && isWeeklyDeliveryDate(query.day, extra) ? query.day : "";
  const dayOptions = deliveryDayChoices(orders, selectedDay, skippedDeliveryDates(business.id), extra, new Date());
  const visible = selectedDay ? orders.filter((order) => order.deliveryDate === selectedDay) : orders;
  const drivers = listDrivers(business.id);
  const start = routeStartAddress(business.id);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl tracking-tight">Orders</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Card and Apple Pay orders are paid through Stripe. A Zelle order stays unpaid until the transfer is marked received.
          </p>
        </div>
        <a href="/terminal/orders/export" className={buttonVariants({ variant: "outline" })}>
          Export CSV
        </a>
      </div>
      <section className="grid max-w-2xl gap-3 rounded-xl border bg-card p-4">
        <div>
          <h2 className="font-heading text-2xl tracking-tight">Drivers</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Ask the agent in Slack for a delivery date and it texts these numbers the stops. The order follows
            driving time from the map start, so the driver is not sent back across the city. Put the kitchen address
            in Map start. Card and Zelle orders for that date are included.
          </p>
        </div>
        <form action={saveRouteStartAction} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Map start</span>
            <Input
              name="start"
              defaultValue={start}
              placeholder="Kitchen address, optional"
              className="h-10 bg-background"
            />
          </label>
          <Button type="submit" variant="outline">
            Save start
          </Button>
        </form>
        {drivers.length > 0 ? (
          <ul className="grid gap-2 text-sm">
            {drivers.map((driver) => (
              <li key={driver.id} className="flex items-center justify-between gap-3">
                <span>
                  {driver.name} · {driver.phone}
                </span>
                <form action={removeDriverAction}>
                  <input type="hidden" name="id" value={driver.id} />
                  <Button type="submit" size="sm" variant="outline">
                    Remove
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No drivers yet.</p>
        )}
        <form action={addDriverAction} className="grid gap-2 sm:grid-cols-2">
          <Input name="name" placeholder="Driver name" required className="h-10 bg-background" />
          <Input name="phone" placeholder="Mobile number" required className="h-10 bg-background" />
          <div>
            <Button type="submit">Add driver</Button>
          </div>
        </form>
      </section>

      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Delivery day</span>
          <select
            name="day"
            defaultValue={selectedDay}
            className="h-10 rounded-lg border bg-background px-3 text-sm"
          >
            <option value="">All days</option>
            {dayOptions.map((date) => (
              <option key={date} value={date}>
                {formatDeliveryDate(date)}, {date.slice(0, 4)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="outline">
          Show
        </Button>
        <p className="text-sm text-muted-foreground">
          All days shows every order. A date shows orders stored for that Monday or Thursday.
        </p>
      </form>

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {selectedDay
            ? `No orders for ${formatDeliveryDate(selectedDay)}.`
            : "No orders yet. Place one from the public menu."}
        </p>
      ) : (
        <div className="grid gap-4">
          {visible.map((order) => (
            <article key={order.id} className="grid gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-heading text-2xl tracking-tight">{order.orderNumber}</h2>
                <p className="text-sm text-muted-foreground">{formatWhen(order.createdAt)}</p>
              </div>
              <p className="text-sm">
                {order.customerName}
                {order.companyName ? ` · ${order.companyName}` : ""} · {order.phone} · {order.email}
              </p>
              {order.deliveryDate ? (
                <p className="text-sm">Delivery {displayDeliveryDate(order.deliveryDate)}</p>
              ) : null}
              {order.deliveryAddress ? (
                <p className="text-sm">
                  Deliver to {order.deliveryAddress}
                  {order.deliveryLocateUrl ? (
                    <>
                      {" · "}
                      <a
                        href={order.deliveryLocateUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary underline-offset-2 hover:underline"
                      >
                        Locate
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {order.cardLast4 === "Zelle" && order.status === "zelle"
                  ? "Zelle — waiting for the transfer"
                  : order.cardLast4 === "Zelle"
                    ? "Zelle received"
                    : `Card ending ${order.cardLast4}`}
              </p>
              {order.cardLast4 === "Zelle" && order.status === "zelle" ? (
                <form action={markZelleReceivedAction}>
                  <input type="hidden" name="id" value={order.id} />
                  {selectedDay ? <input type="hidden" name="day" value={selectedDay} /> : null}
                  <Button type="submit" size="sm" variant="outline">
                    Mark Zelle received
                  </Button>
                </form>
              ) : null}
              {order.notes ? <p className="text-sm">Notes: {order.notes}</p> : null}
              <ul className="grid gap-2 text-sm">
                {order.items.map((item, index) => (
                  <li key={`${order.id}-${index}`} className="flex justify-between gap-3">
                    <span>
                      {item.quantity} × {item.name}
                      {item.note ? <span className="block text-muted-foreground">{item.note}</span> : null}
                    </span>
                    <span>{formatMoney(item.unitPriceCents * item.quantity)}</span>
                  </li>
                ))}
              </ul>
              <p className="font-medium">{formatMoney(order.totalCents)}</p>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
