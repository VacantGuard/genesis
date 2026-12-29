"use client";

import { formatMoney } from "@/lib/format";

export function RedeemPoints({
  balance,
  maxPoints,
  value,
  onChange,
}: {
  balance: number;
  maxPoints: number;
  value: number;
  onChange: (points: number) => void;
}) {
  const steps = [];
  for (let points = 0; points <= maxPoints; points += 100) steps.push(points);

  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">Rewards</span>
      <span className="text-[#5d7568]">
        {balance} point{balance === 1 ? "" : "s"} on this account. 100 points is $10 off.
      </span>
      {maxPoints >= 100 ? (
        <select
          className="h-10 rounded-lg border border-[#a8c09c] bg-white px-3"
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
        >
          {steps.map((points) => (
            <option key={points} value={points}>
              {points === 0 ? "Do not redeem" : `${points} points · ${formatMoney((points / 100) * 1000)} off`}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-[#5d7568]">Redeem in steps of 100 points when the balance covers it.</span>
      )}
    </label>
  );
}
