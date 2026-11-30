"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCartWishlist } from "@/app/context/CartWishlistContext";

type AddToCartButtonProps = {
  productId: string;
  disabled?: boolean;
  className?: string;
  licenseRequired?: boolean;
  productQuantity?: number;
};

// Reusable animated target/crosshair spinner matching the shooting theme
function TargetLoader({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className} text-current`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <circle cx="12" cy="12" r="9" className="opacity-25" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
    </svg>
  );
}

function AddToCartButtonInner({ productId, disabled, className = "red", licenseRequired, productQuantity }: AddToCartButtonProps) {
  const { getCartQuantity, updateCartQuantity, loading } = useCartWishlist();
  const { status } = useSession();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const quantity = getCartQuantity(productId);

  const handleQuantityChange = async (delta: number) => {
    if (disabled) return;

    if (status !== "authenticated") {
      const current = pathname + (searchParams?.toString() ? `?${searchParams.toString()}` : "");
      const url = new URL(window.location.href);
      url.searchParams.set("authRequired", "1");
      url.searchParams.set("redirect", current);
      router.replace(url.pathname + "?" + url.searchParams.toString());
      return;
    }

    // Prevent increasing beyond available stock
    if (typeof productQuantity === "number" && delta > 0 && quantity >= productQuantity) {
      return;
    }

    try {
      await updateCartQuantity(productId, delta);
    } catch {
      // Quiet fail without crashing or throwing unhandled server errors
    }
  };

  if (typeof productQuantity === "number" && productQuantity <= 0) {
    return (
      <button className={`${className} opacity-50 cursor-not-allowed`} disabled style={{ padding: "8px 16px", borderRadius: "4px" }}>
        Out of Stock
      </button>
    );
  }

  if (licenseRequired) {
    return (
      <span className="text-xs uppercase tracking-wider font-semibold text-red-500 bg-red-950/30 px-2.5 py-1 rounded border border-red-900/50">
        License Required
      </span>
    );
  }

  if (loading) {
    return (
      <button className={`${className} flex items-center justify-center gap-1.5`} disabled style={{ padding: "8px 16px", borderRadius: "4px", opacity: 0.7 }}>
        <TargetLoader />
        <span>Loading...</span>
      </button>
    );
  }

  if (quantity === 0) {
    return (
      <button
        type="button"
        onClick={() => handleQuantityChange(1)}
        disabled={disabled}
        className={`${className} flex items-center justify-center gap-1.5`}
        style={{ padding: "8px 16px", borderRadius: "4px", fontWeight: "bold" }}
      >
        Add to Cart
      </button>
    );
  }

  return (
    <div className="qty-stepper" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      <button
        type="button"
        onClick={() => handleQuantityChange(-1)}
        disabled={disabled || quantity <= 0}
        className={className}
        style={{ minWidth: 38, padding: "8px 10px", display: "flex", alignItems: "center", justifyContent: "center" }}
      >
        −
      </button>
      <span style={{ minWidth: 24, textAlign: "center", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {quantity}
      </span>
      <button
        type="button"
        onClick={() => handleQuantityChange(1)}
        disabled={disabled || (typeof productQuantity === "number" && quantity >= productQuantity)}
        className={`${className} ${typeof productQuantity === "number" && quantity >= productQuantity ? "opacity-40 cursor-not-allowed" : ""}`}
        title={typeof productQuantity === "number" && quantity >= productQuantity ? `Maximum available stock reached (${productQuantity})` : "Increase quantity"}
        style={{ minWidth: 38, padding: "8px 10px", display: "flex", alignItems: "center", justifyContent: "center" }}
      >
        +
      </button>
    </div>
  );
}

export default function AddToCartButton(props: AddToCartButtonProps) {
  return (
    <Suspense fallback={
      <button className={`${props.className} flex items-center justify-center gap-1.5`} disabled style={{ padding: "8px 16px", borderRadius: "4px", opacity: 0.7 }}>
        <TargetLoader />
        <span>Loading...</span>
      </button>
    }>
      <AddToCartButtonInner {...props} />
    </Suspense>
  );
}
