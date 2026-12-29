"use client";

import { useState } from "react";
import { publicButton } from "@/components/public-chrome";

export function ReferralCopy({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-4 grid gap-3 rounded-2xl bg-white p-4">
      <p className="break-all text-sm leading-6">{link}</p>
      <button type="button" onClick={() => void copy()} className={`w-fit ${publicButton}`}>
        {copied ? "Copied" : "Copy referral link"}
      </button>
    </div>
  );
}
