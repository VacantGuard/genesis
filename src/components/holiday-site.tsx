"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { RedeemPoints } from "@/components/redeem-points";
import { maxRedeemPoints, redeemDiscountCents } from "@/lib/checkout-price";
import type { CheckoutDetails } from "@/lib/customer-auth";
import { formatMoney } from "@/lib/format";
import type { HolidayItem } from "@/lib/holiday-menu";

type StripeElements = {
  submit: () => Promise<{ error?: { message?: string } }>;
  create: (type: "payment", options: Record<string, unknown>) => {
    mount: (el: HTMLElement) => void;
    destroy: () => void;
    on: (event: "ready", handler: () => void) => void;
  };
};

type StripeInstance = {
  elements: (options: { clientSecret: string; appearance: Record<string, unknown> }) => StripeElements;
  confirmPayment: (options: Record<string, unknown>) => Promise<{
    error?: { message?: string };
    paymentIntent?: { id: string; status: string };
  }>;
};

const flakes = [
  { left: "6%", delay: "0s", size: "1.1rem", duration: "26s" },
  { left: "18%", delay: "4s", size: "0.7rem", duration: "32s" },
  { left: "31%", delay: "9s", size: "1.3rem", duration: "24s" },
  { left: "47%", delay: "2s", size: "0.8rem", duration: "30s" },
  { left: "62%", delay: "7s", size: "1rem", duration: "28s" },
  { left: "74%", delay: "12s", size: "0.65rem", duration: "34s" },
  { left: "86%", delay: "5s", size: "1.2rem", duration: "27s" },
  { left: "93%", delay: "15s", size: "0.75rem", duration: "31s" },
];

function Pine({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 80 120" className={className} aria-hidden="true">
      <polygon points="40,4 70,46 54,46 78,86 8,86 28,46 10,46" fill="#1f4d3a" />
      <rect x="34" y="86" width="12" height="22" fill="#5c3b22" />
    </svg>
  );
}

function Holly({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
      <ellipse cx="16" cy="20" rx="14" ry="8" fill="#1f4d3a" transform="rotate(-30 16 20)" />
      <ellipse cx="48" cy="20" rx="14" ry="8" fill="#245c45" transform="rotate(30 48 20)" />
      <circle cx="28" cy="22" r="4" fill="#b4332a" />
      <circle cx="36" cy="18" r="4" fill="#9d2b24" />
      <circle cx="34" cy="26" r="3.5" fill="#c4453a" />
    </svg>
  );
}

export function HolidaySite({
  businessSlug,
  items,
  sections,
  notes,
  checkout,
  stripePublishableKey,
  canPayWithZelle,
  pointsBalance = 0,
  signedIn = false,
}: {
  businessSlug: string;
  items: HolidayItem[];
  sections: string[];
  notes: string[];
  checkout: CheckoutDetails | null;
  stripePublishableKey: string | null;
  canPayWithZelle: boolean;
  pointsBalance?: number;
  signedIn?: boolean;
}) {
  const [section, setSection] = useState(sections[0] ?? "Beef");
  const [cart, setCart] = useState<Record<number, number>>({});
  const [notesBySize, setNotesBySize] = useState<Record<number, string>>({});
  const [method, setMethod] = useState<"card" | "zelle">(stripePublishableKey ? "card" : "zelle");
  const [customerName, setCustomerName] = useState(checkout?.name ?? "");
  const [phone, setPhone] = useState(checkout?.phone ?? "");
  const [email, setEmail] = useState(checkout?.email ?? "");
  const [companyName, setCompanyName] = useState(checkout?.companyName ?? "");
  const [deliveryLine1, setDeliveryLine1] = useState(checkout?.line1 ?? "");
  const [deliveryLine2, setDeliveryLine2] = useState(checkout?.line2 ?? "");
  const [deliveryCity, setDeliveryCity] = useState(checkout?.city ?? "");
  const [deliveryState, setDeliveryState] = useState(checkout?.state ?? "");
  const [deliveryPostalCode, setDeliveryPostalCode] = useState(checkout?.postalCode ?? "");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [orderNotes, setOrderNotes] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [paymentReady, setPaymentReady] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    orderNumber: string;
    totalCents: number;
    deliveryDate: string;
  } | null>(null);
  const stripeRef = useRef<StripeInstance | null>(null);
  const elementsRef = useRef<StripeElements | null>(null);
  const paymentRef = useRef<{ destroy: () => void } | null>(null);
  const intentRef = useRef("");
  const [stripeReady, setStripeReady] = useState(false);
  const [redeemPoints, setRedeemPoints] = useState(0);

  const sizes = useMemo(
    () =>
      items.flatMap((item) =>
        item.sizes.map((size) => ({
          ...size,
          itemName: item.name,
          hint: item.description,
        })),
      ),
    [items],
  );
  const lines = sizes
    .filter((size) => (cart[size.id] ?? 0) > 0)
    .map((size) => ({ ...size, quantity: cart[size.id] ?? 0 }));
  const subtotal = lines.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  const redeemCap = signedIn ? maxRedeemPoints(pointsBalance, subtotal) : 0;
  const appliedRedeem = redeemPoints <= redeemCap ? redeemPoints : 0;
  const total = subtotal - redeemDiscountCents(appliedRedeem);
  const visible = items.filter((item) => item.section === section);

  function setQty(sizeId: number, quantity: number) {
    setCart((current) => {
      const next = { ...current };
      if (quantity < 1) delete next[sizeId];
      else next[sizeId] = Math.min(25, quantity);
      return next;
    });
  }

  function orderPayload(extra: Record<string, unknown> = {}) {
    return {
      businessSlug,
      customerName,
      phone,
      email,
      companyName,
      notes: orderNotes,
      smsOptIn,
      deliveryDate,
      delivery: {
        line1: deliveryLine1,
        line2: deliveryLine2,
        city: deliveryCity,
        state: deliveryState,
        postalCode: deliveryPostalCode,
      },
      redeemPoints: appliedRedeem,
      lines: lines.map((line) => ({
        holidaySizeId: line.id,
        quantity: line.quantity,
        note: notesBySize[line.id] ?? "",
      })),
      ...extra,
    };
  }

  useEffect(() => {
    if (!stripePublishableKey) return;
    let cancelled = false;
    const ready = () => {
      if (cancelled) return;
      const factory = (window as Window & { Stripe?: (key: string) => StripeInstance }).Stripe;
      if (!factory) return;
      stripeRef.current = factory(stripePublishableKey);
      setStripeReady(true);
    };
    if ((window as Window & { Stripe?: unknown }).Stripe) ready();
    else {
      const existing = document.querySelector<HTMLScriptElement>('script[src="https://js.stripe.com/v3/"]');
      const script = existing ?? document.createElement("script");
      script.src = "https://js.stripe.com/v3/";
      script.async = true;
      script.addEventListener("load", ready, { once: true });
      if (!existing) document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
    };
  }, [stripePublishableKey]);

  const cartKey = lines.map((line) => `${line.id}:${line.quantity}`).join(",");
  const linesRef = useRef(lines);
  linesRef.current = lines;

  useEffect(() => {
    if (!stripePublishableKey || !stripeReady || method !== "card" || total < 50) {
      paymentRef.current?.destroy();
      paymentRef.current = null;
      elementsRef.current = null;
      intentRef.current = "";
      setPaymentReady(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const response = await fetch("/api/checkout", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            businessSlug,
            paymentIntentId: intentRef.current || undefined,
            redeemPoints: appliedRedeem,
            lines: linesRef.current.map((line) => ({ holidaySizeId: line.id, quantity: line.quantity })),
          }),
        });
        const data = (await response.json()) as { error?: string; clientSecret?: string; paymentIntentId?: string };
        if (cancelled) return;
        if (!response.ok || !data.clientSecret || !data.paymentIntentId) {
          setError(data.error || "Payment options could not load.");
          return;
        }
        const stripe = stripeRef.current;
        const mount = document.getElementById("holiday-payment");
        if (!stripe || !mount) return;
        paymentRef.current?.destroy();
        const elements = stripe.elements({
          clientSecret: data.clientSecret,
          appearance: { theme: "stripe", variables: { colorPrimary: "#1b3a6b", colorText: "#1b2a4a", borderRadius: "8px" } },
        });
        const payment = elements.create("payment", { layout: "tabs", wallets: { applePay: "never", googlePay: "never" } });
        payment.on("ready", () => {
          if (!cancelled) setPaymentReady(true);
        });
        payment.mount(mount);
        elementsRef.current = elements;
        paymentRef.current = payment;
        intentRef.current = data.paymentIntentId;
      })();
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [appliedRedeem, businessSlug, cartKey, method, stripePublishableKey, stripeReady, total]);

  async function postOrder(extra: Record<string, unknown>) {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(orderPayload(extra)),
    });
    const data = (await response.json()) as {
      error?: string;
      orderNumber?: string;
      totalCents?: number;
      deliveryDateLabel?: string;
    };
    return { response, data };
  }

  async function pay(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (lines.length === 0) {
      setError("Add a holiday item first.");
      return;
    }
    if (!deliveryDate.trim()) {
      setError("Type a delivery date.");
      return;
    }
    if (method === "zelle") {
      setPending(true);
      try {
        const done = await postOrder({ payment: "zelle" });
        if (!done.response.ok || !done.data.orderNumber) {
          setError(done.data.error || "The Zelle order was not recorded.");
          return;
        }
        setConfirmation({
          orderNumber: done.data.orderNumber,
          totalCents: done.data.totalCents ?? 0,
          deliveryDate: done.data.deliveryDateLabel || deliveryDate.trim(),
        });
        setCart({});
      } catch {
        setError("The Zelle order was not recorded. Try again.");
      } finally {
        setPending(false);
      }
      return;
    }
    const stripe = stripeRef.current;
    const elements = elementsRef.current;
    if (!stripe || !elements || !intentRef.current) {
      setError("Payment options are still loading.");
      return;
    }
    setPending(true);
    try {
      const submitted = await elements.submit();
      if (submitted.error) {
        setError(submitted.error.message || "The payment was not completed.");
        return;
      }
      const prepared = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(orderPayload({ paymentIntentId: intentRef.current })),
      });
      const preparedData = (await prepared.json()) as { error?: string; paymentIntentId?: string };
      if (!prepared.ok || !preparedData.paymentIntentId) {
        setError(preparedData.error || "The payment was not completed.");
        return;
      }
      intentRef.current = preparedData.paymentIntentId;
      const confirmed = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: {
          return_url: `${window.location.origin}/holiday`,
          receipt_email: email,
          payment_method_data: {
            billing_details: {
              name: customerName,
              email,
              phone,
              address: {
                line1: deliveryLine1,
                line2: deliveryLine2,
                city: deliveryCity,
                state: deliveryState,
                postal_code: deliveryPostalCode,
                country: "US",
              },
            },
          },
        },
      });
      if (confirmed.error || confirmed.paymentIntent?.status !== "succeeded") {
        setError(confirmed.error?.message || "The payment was not completed.");
        return;
      }
      const done = await postOrder({ paymentIntentId: confirmed.paymentIntent.id });
      if (!done.response.ok || !done.data.orderNumber) {
        setError(done.data.error || "The payment went through, but the order was not recorded. Contact the kitchen.");
        return;
      }
      setConfirmation({
        orderNumber: done.data.orderNumber,
        totalCents: done.data.totalCents ?? 0,
        deliveryDate: done.data.deliveryDateLabel || deliveryDate.trim(),
      });
      setCart({});
    } catch {
      setError("The payment was not completed. Try again.");
    } finally {
      setPending(false);
    }
  }

  const field = "w-full rounded-md border border-[#1b3a6b]/30 bg-white/80 px-3 py-2 text-[#1b2a4a]";

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#d7ebf7] text-[#1b2a4a]">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {flakes.map((flake) => (
          <span
            key={flake.left}
            className="holiday-snowflake absolute top-0 text-white/90"
            style={{
              left: flake.left,
              fontSize: flake.size,
              animationDelay: flake.delay,
              animationDuration: flake.duration,
            }}
          >
            ❄
          </span>
        ))}
      </div>
      <Pine className="holiday-sway pointer-events-none absolute bottom-0 left-0 h-40 w-28 opacity-90" />
      <Pine className="holiday-sway pointer-events-none absolute right-0 bottom-0 h-48 w-32 opacity-90" />
      <Holly className="pointer-events-none absolute top-24 right-6 hidden h-12 w-20 sm:block" />
      <header className="relative z-10 mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <Link href="/" className="text-sm font-medium text-[#1b3a6b] underline-offset-4 hover:underline">
          Weekly menu
        </Link>
        <a href="#holiday-order" className="text-sm font-medium text-[#1b3a6b] underline-offset-4 hover:underline">
          Order
        </a>
      </header>
      <main className="relative z-10 mx-auto flex max-w-5xl flex-col gap-8 px-5 pb-24">
        <div className="text-center">
          <p className="text-xs font-semibold tracking-[0.28em] text-[#1b3a6b]">A TIGEATS SPECIAL</p>
          <h1 className="mt-2 font-serif text-5xl font-semibold tracking-wide text-[#1b2a4a] sm:text-6xl">HOLIDAY MENU</h1>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Holiday menu sections">
          {sections.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={section === name}
              onClick={() => setSection(name)}
              className={
                section === name
                  ? "shrink-0 rounded-full bg-[#1b3a6b] px-4 py-2 text-sm font-medium text-white"
                  : "shrink-0 rounded-full border border-[#1b3a6b]/30 bg-white/70 px-4 py-2 text-sm font-medium text-[#1b3a6b]"
              }
            >
              {name}
            </button>
          ))}
        </div>
        {section === "Notes" ? (
          <ul className="flex flex-col gap-3 rounded-2xl bg-white/75 p-5 text-sm leading-6">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        <ul className="flex flex-col gap-4">
          {visible.map((item) => (
            <li key={item.id} className="rounded-2xl bg-white/80 p-4 shadow-sm">
              <div className="flex gap-4">
                {item.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.photoUrl} alt="" className="size-24 rounded-xl object-cover" />
                ) : null}
                <div className="min-w-0 flex-1">
                  <h2 className="font-serif text-2xl">{item.name}</h2>
                  {item.description ? <p className="mt-1 text-sm leading-6 text-[#1b3a6b]">{item.description}</p> : null}
                </div>
              </div>
              <div className="mt-3 flex flex-col gap-2">
                {item.sizes.map((size) => (
                  <div key={size.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">
                      {size.label} · {formatMoney(size.priceCents)}
                    </span>
                    {(cart[size.id] ?? 0) > 0 ? (
                      <span className="flex items-center gap-2">
                        <button type="button" className="size-8 rounded-full border border-[#1b3a6b]" onClick={() => setQty(size.id, (cart[size.id] ?? 0) - 1)}>
                          −
                        </button>
                        <span>{cart[size.id]}</span>
                        <button type="button" className="size-8 rounded-full border border-[#1b3a6b]" onClick={() => setQty(size.id, (cart[size.id] ?? 0) + 1)}>
                          +
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="rounded-full bg-[#1f4d3a] px-3 py-1.5 text-sm text-white"
                        onClick={() => setQty(size.id, 1)}
                      >
                        Add
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <form id="holiday-order" onSubmit={pay} className="flex flex-col gap-3 rounded-2xl bg-white/85 p-5">
          <h2 className="font-serif text-3xl">Order</h2>
          {confirmation ? (
            <p className="rounded-lg bg-[#e7f3ea] px-3 py-2 text-sm">
              Order {confirmation.orderNumber} is in for {confirmation.deliveryDate}. Total{" "}
              {formatMoney(confirmation.totalCents)}.
            </p>
          ) : null}
          {lines.length === 0 ? <p className="text-sm">Add a size from the tabs above. Each size is its own line.</p> : null}
          {lines.map((line) => (
            <label key={line.id} className="flex flex-col gap-1 text-sm">
              {line.quantity} × {line.itemName} ({line.label}) · {formatMoney(line.priceCents * line.quantity)}
              {line.hint ? (
                <input
                  className={field}
                  placeholder="Glaze or marinade"
                  value={notesBySize[line.id] ?? ""}
                  onChange={(event) => setNotesBySize((current) => ({ ...current, [line.id]: event.target.value }))}
                />
              ) : null}
            </label>
          ))}
          {signedIn ? (
            <RedeemPoints
              balance={pointsBalance}
              maxPoints={redeemCap}
              value={appliedRedeem}
              onChange={setRedeemPoints}
            />
          ) : null}
          <p className="font-semibold">Total {formatMoney(total)}</p>
          <input className={field} placeholder="Name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} required />
          <input className={field} placeholder="Phone" value={phone} onChange={(event) => setPhone(event.target.value)} required />
          <input className={field} placeholder="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <input className={field} placeholder="Company (optional)" value={companyName} onChange={(event) => setCompanyName(event.target.value)} />
          <input className={field} placeholder="Street" value={deliveryLine1} onChange={(event) => setDeliveryLine1(event.target.value)} required />
          <input className={field} placeholder="Apt (optional)" value={deliveryLine2} onChange={(event) => setDeliveryLine2(event.target.value)} />
          <div className="grid gap-3 sm:grid-cols-3">
            <input className={field} placeholder="City" value={deliveryCity} onChange={(event) => setDeliveryCity(event.target.value)} required />
            <input className={field} placeholder="State" value={deliveryState} onChange={(event) => setDeliveryState(event.target.value)} required />
            <input className={field} placeholder="ZIP" value={deliveryPostalCode} onChange={(event) => setDeliveryPostalCode(event.target.value)} required />
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Delivery date
            <input
              className={field}
              name="holiday-date"
              placeholder="Type the delivery date"
              value={deliveryDate}
              onChange={(event) => setDeliveryDate(event.target.value)}
              maxLength={40}
              required
            />
          </label>
          <textarea className={field} rows={2} placeholder="Order note" value={orderNotes} onChange={(event) => setOrderNotes(event.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={smsOptIn} onChange={(event) => setSmsOptIn(event.target.checked)} />
            Text me about this order
          </label>
          {canPayWithZelle ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={method === "zelle"} onChange={() => setMethod("zelle")} />
              Zelle
            </label>
          ) : null}
          {stripePublishableKey ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={method === "card"} onChange={() => setMethod("card")} />
              Card
            </label>
          ) : null}
          {method === "card" && stripePublishableKey ? <div id="holiday-payment" className="min-h-12" /> : null}
          {error ? <p className="text-sm text-[#9d2b24]">{error}</p> : null}
          <button
            type="submit"
            disabled={pending || (method === "card" && stripePublishableKey !== null && !paymentReady && total >= 50)}
            className="w-fit rounded-full bg-[#1b3a6b] px-5 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {pending ? "Sending…" : `Place holiday order · ${formatMoney(total)}`}
          </button>
        </form>
      </main>
    </div>
  );
}
