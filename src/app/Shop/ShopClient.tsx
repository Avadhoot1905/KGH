"use client";
import React, { useState, useEffect, useRef } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import "./shop.css";
import Navbar from "../components1/Navbar";
import Footer from "../components1/Footer";
import Filters from "./Filters";
import Link from "next/link";
import QuickWishlistButton from "../components1/QuickWishlistButton";
import QuickAddToCartButton from "../components1/QuickAddToCartButton";
import ProductCardGallery from "../components1/ProductCardGallery";
import {
  getProducts,
  type ProductListItem,
} from "@/actions/products";
import { buildShopFiltersFromParams, matchCategoryOption } from "@/lib/shopFilters";

export type ShopInitialData = {
  brands: { id: string; name: string }[];
  types: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  products: ProductListItem[];
  totalPages: number;
  currentPage: number;
  dbError?: boolean;
};

type ShopClientProps = {
  initialData: ShopInitialData;
  initialQueryKey: string;
};

function formatINR(amount: number) {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `₹${Math.round(amount).toLocaleString("en-IN")}`;
  }
}

export default function ShopClient({ initialData, initialQueryKey }: ShopClientProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [filtersData, setFiltersData] = useState<{
    brands: { id: string; name: string }[];
    types: { id: string; name: string }[];
    categories: { id: string; name: string }[];
    products: ProductListItem[];
    fallbackProducts?: ProductListItem[];
    noProductsForCategoryName?: string;
    totalPages: number;
    currentPage: number;
  }>({
    brands: initialData.brands,
    types: initialData.types,
    categories: initialData.categories,
    products: initialData.products,
    totalPages: initialData.totalPages,
    currentPage: initialData.currentPage,
  });
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState(Boolean(initialData.dbError));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const skipInitialFetchRef = useRef(true);

  const searchParamsString = searchParams.toString();

  // Sync server-rendered products whenever ShopPage updates via App Router navigation
  useEffect(() => {
    if (searchParamsString === initialQueryKey) {
      setFiltersData((prev) => ({
        ...prev,
        brands: initialData.brands,
        types: initialData.types,
        categories: initialData.categories,
        products: initialData.products,
        totalPages: initialData.totalPages,
        currentPage: initialData.currentPage,
        fallbackProducts: undefined,
        noProductsForCategoryName: undefined,
      }));
      setDbError(Boolean(initialData.dbError));
      setLoading(false);
    }
  }, [initialData, initialQueryKey, searchParamsString]);

  // Fetch products on client only if searchParams differ from server-rendered props
  useEffect(() => {
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      if (searchParamsString === initialQueryKey) {
        return;
      }
    }

    if (searchParamsString === initialQueryKey) {
      return;
    }

    let cancelled = false;
    async function fetchProducts() {
      setLoading(true);
      try {
        const { filters, page } = buildShopFiltersFromParams(
          (key) => searchParams.get(key),
          filtersData.categories
        );

        const productsResult = await getProducts({ filters, page, pageSize: 24 });
        if (cancelled) return;

        setDbError(false);
        setFiltersData((prev) => ({
          ...prev,
          products: productsResult.items,
          totalPages: productsResult.totalPages,
          currentPage: productsResult.page,
          fallbackProducts: undefined,
          noProductsForCategoryName: undefined,
        }));
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to fetch products:", err);
          setDbError(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void fetchProducts();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParamsString]);

  // Prevent background scrolling when filter sidebar is open on mobile
  useEffect(() => {
    if (sidebarOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [sidebarOpen]);

  const categoryQuery = searchParams.get("category") || "";
  const matchedCategory = matchCategoryOption(categoryQuery, filtersData.categories);
  const selectedCategoryName = matchedCategory?.name;

  return (
    <div>
      <Navbar />

      <div className="shop-page">
        {/* ===== SIDEBAR ===== */}
        <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
          <Filters
            brands={filtersData.brands}
            types={filtersData.types}
            categories={filtersData.categories}
            onClose={() => setSidebarOpen(false)}
          />
        </aside>

        {/* Overlay (when sidebar open on mobile) */}
        {sidebarOpen && (
          <div
            className="overlay"
            onClick={() => setSidebarOpen(false)}
          ></div>
        )}

        {/* ===== MAIN CONTENT ===== */}
        <main className="content">
          {/* Title row: mobile/tablet (<768px) has a filter button to the right, md+ centers the title */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 md:justify-center">
            <h2 className="m-0 text-lg font-semibold">
              {selectedCategoryName
                ? `${selectedCategoryName.toUpperCase()} COLLECTION`
                : "FIREARMS COLLECTION"}
            </h2>
            {/* mobile-only filter button */}
            <div className="md:hidden">
              <button
                onClick={() => setSidebarOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1a1a1a] border border-white/20 text-xs font-medium text-white hover:bg-white/10 focus:outline-none cursor-pointer"
                aria-label="Open filters"
                title="Filters"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 4h18M7 12h10M10 20h4" />
                </svg>
                <span>Filters</span>
              </button>
            </div>
          </div>

          {/* Active Filters Bar */}
          {(() => {
            const activeBrands = (searchParams.get("brands") || "").split(",").filter(Boolean);
            const activeTypes = (searchParams.get("types") || "").split(",").filter(Boolean);
            const activeCategory = searchParams.get("category") || "";
            const minPrice = searchParams.get("min") || "";
            const maxPrice = searchParams.get("max") || "";

            const hasActiveFilters = activeBrands.length > 0 || activeTypes.length > 0 || activeCategory || minPrice || maxPrice;

            if (!hasActiveFilters) return null;

            const removeBrand = (id: string) => {
              const sp = new URLSearchParams(searchParams.toString());
              const updated = activeBrands.filter(b => b !== id);
              if (updated.length === 0) sp.delete("brands");
              else sp.set("brands", updated.join(","));
              router.push(`${pathname}?${sp.toString()}`);
            };

            const removeType = (id: string) => {
              const sp = new URLSearchParams(searchParams.toString());
              const updated = activeTypes.filter(t => t !== id);
              if (updated.length === 0) sp.delete("types");
              else sp.set("types", updated.join(","));
              router.push(`${pathname}?${sp.toString()}`);
            };

            const clearAll = () => {
              const sp = new URLSearchParams(searchParams.toString());
              sp.delete("brands");
              sp.delete("types");
              sp.delete("category");
              sp.delete("min");
              sp.delete("max");
              router.push(`${pathname}?${sp.toString()}`);
            };

            return (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginBottom: "1.5rem", padding: "8px 12px", background: "#151515", borderRadius: "8px", border: "1px solid #222" }}>
                <span style={{ fontSize: "0.85rem", color: "#888", fontWeight: "600", marginRight: "4px" }}>Active Filters:</span>
                
                {activeCategory && (() => {
                  const catObj = filtersData.categories.find(c => c.id === activeCategory || c.name.toLowerCase() === activeCategory.toLowerCase());
                  return (
                    <span key="cat" style={{ display: "inline-flex", alignItems: "center", background: "#ff3333", color: "#fff", padding: "4px 10px", borderRadius: "16px", fontSize: "0.8rem", fontWeight: "500" }}>
                      Category: {catObj?.name || activeCategory}
                      <button onClick={() => {
                        const sp = new URLSearchParams(searchParams.toString());
                        sp.delete("category");
                        router.push(`${pathname}?${sp.toString()}`);
                      }} style={{ background: "transparent", border: "none", color: "#fff", marginLeft: "6px", cursor: "pointer", fontWeight: "bold", padding: 0 }}>✕</button>
                    </span>
                  );
                })()}

                {activeBrands.map(bId => {
                  const bObj = filtersData.brands.find(b => b.id === bId);
                  return (
                    <span key={bId} style={{ display: "inline-flex", alignItems: "center", background: "#ff3333", color: "#fff", padding: "4px 10px", borderRadius: "16px", fontSize: "0.8rem", fontWeight: "500" }}>
                      Brand: {bObj?.name || bId}
                      <button onClick={() => removeBrand(bId)} style={{ background: "transparent", border: "none", color: "#fff", marginLeft: "6px", cursor: "pointer", fontWeight: "bold", padding: 0 }}>✕</button>
                    </span>
                  );
                })}

                {activeTypes.map(tId => {
                  const tObj = filtersData.types.find(t => t.id === tId);
                  return (
                    <span key={tId} style={{ display: "inline-flex", alignItems: "center", background: "#ff3333", color: "#fff", padding: "4px 10px", borderRadius: "16px", fontSize: "0.8rem", fontWeight: "500" }}>
                      Type: {tObj?.name || tId}
                      <button onClick={() => removeType(tId)} style={{ background: "transparent", border: "none", color: "#fff", marginLeft: "6px", cursor: "pointer", fontWeight: "bold", padding: 0 }}>✕</button>
                    </span>
                  );
                })}

                {(minPrice || maxPrice) && (
                  <span style={{ display: "inline-flex", alignItems: "center", background: "#ff3333", color: "#fff", padding: "4px 10px", borderRadius: "16px", fontSize: "0.8rem", fontWeight: "500" }}>
                    Price: {minPrice ? `₹${minPrice}` : "0"} - {maxPrice ? `₹${maxPrice}` : "Max"}
                    <button onClick={() => {
                      const sp = new URLSearchParams(searchParams.toString());
                      sp.delete("min");
                      sp.delete("max");
                      router.push(`${pathname}?${sp.toString()}`);
                    }} style={{ background: "transparent", border: "none", color: "#fff", marginLeft: "6px", cursor: "pointer", fontWeight: "bold", padding: 0 }}>✕</button>
                  </span>
                )}

                <button onClick={clearAll} style={{ marginLeft: "auto", background: "transparent", border: "none", color: "#ff3333", fontSize: "0.8rem", fontWeight: "600", cursor: "pointer", padding: "4px 8px" }}>
                  Clear All
                </button>
              </div>
            );
          })()}

          {loading ? (
            <p style={{ color: "#bbb", textAlign: "center" }}>
              Loading products...
            </p>
          ) : dbError ? (
            <div style={{ color: "#c0392b", textAlign: "center" }}>
              <h3>⚠️ Unable to connect to the database</h3>
              <p>Please try again later.</p>
            </div>
          ) : (
            <>
              {/* Product Grid */}
              <div className="product-grid">
                {filtersData.products.length > 0 ? (
                  filtersData.products.map((product: ProductListItem) => {
                    const subtitle = `${product.calibers.map(c => c.name).join(", ")}, ${product.types.map(t => t.name).join(", ")}`;

                    return (
                      <div
                        key={product.id}
                        className="product-card-wrapper"
                        style={{ position: "relative" }}
                      >
                        <QuickWishlistButton productId={product.id} />
                        <Link
                          href={`/ProductDetail/${product.id}`}
                          className="product-card"
                        >
                          {(() => {
                            const tags = product.tag ? product.tag.split(",").map((t) => t.trim()).filter(Boolean) : [];
                            const firstTag = tags[0];
                            if (!firstTag) return null;
                            const formattedTag = firstTag.replace(/_/g, " ");
                            return (
                              <span
                                className={`tag ${firstTag.toUpperCase() === "NEW" ? "new" : "top"}`}
                                style={{ display: 'inline-block' }}
                              >
                                {formattedTag}
                              </span>
                            );
                          })()}
                          <ProductCardGallery photos={product.photos} productName={product.name} height="200px" />
                          <h4>{product.name}</h4>
                          <p>{subtitle}</p>
                          <div className="product-card-bottom">
                            <h3>{formatINR(product.price)}</h3>
                            <QuickAddToCartButton productId={product.id} licenseRequired={product.licenseRequired} productQuantity={product.quantity} />
                          </div>
                        </Link>
                      </div>
                    );
                  })
                ) : (
                  <p style={{ color: "#bbb", textAlign: "center" }}>No products found.</p>
                )}
              </div>

              {/* Pagination */}
              {filtersData.totalPages > 1 && (
                <div className="pagination" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: "8px", marginTop: "28px" }}>
                  {/* Prev button */}
                  <button
                    onClick={() => {
                      if (filtersData.currentPage > 1) {
                        const sp = new URLSearchParams(searchParams.toString());
                        sp.set("page", (filtersData.currentPage - 1).toString());
                        router.push(`${pathname}?${sp.toString()}`);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                    }}
                    disabled={filtersData.currentPage <= 1}
                    style={{
                      padding: "0 12px",
                      height: "36px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: "4px",
                      border: "1px solid #333",
                      backgroundColor: "transparent",
                      color: filtersData.currentPage <= 1 ? "#555" : "#fff",
                      cursor: filtersData.currentPage <= 1 ? "not-allowed" : "pointer",
                      fontSize: "13px",
                    }}
                  >
                    Prev
                  </button>

                  {/* Smart page numbers with ellipsis */}
                  {(() => {
                    const total = filtersData.totalPages;
                    const current = filtersData.currentPage;
                    const pages: (number | string)[] = [];
                    if (total <= 5) {
                      for (let i = 1; i <= total; i++) pages.push(i);
                    } else {
                      pages.push(1);
                      if (current > 3) pages.push("ellipsis-1");
                      const start = Math.max(2, current - 1);
                      const end = Math.min(total - 1, current + 1);
                      for (let i = start; i <= end; i++) {
                        if (!pages.includes(i)) pages.push(i);
                      }
                      if (current < total - 2) pages.push("ellipsis-2");
                      if (!pages.includes(total)) pages.push(total);
                    }

                    return pages.map((p, idx) => {
                      if (typeof p === "string") {
                        return <span key={`dots-${idx}`} className="pagination-ellipsis" style={{ color: "#777", padding: "0 4px", backgroundColor: "transparent", cursor: "default" }}>...</span>;
                      }
                      const isCurrent = p === current;
                      return (
                        <button
                          key={p}
                          onClick={() => {
                            const sp = new URLSearchParams(searchParams.toString());
                            sp.set("page", p.toString());
                            router.push(`${pathname}?${sp.toString()}`);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className={isCurrent ? "active" : ""}
                          style={{
                            minWidth: "36px",
                            height: "36px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            borderRadius: "4px",
                            border: isCurrent ? "none" : "1px solid #333",
                            backgroundColor: isCurrent ? "#dc2626" : "transparent",
                            color: "#fff",
                            cursor: "pointer",
                            fontWeight: isCurrent ? "bold" : "normal",
                            fontSize: "14px",
                          }}
                        >
                          {p}
                        </button>
                      );
                    });
                  })()}

                  {/* Next button */}
                  <button
                    onClick={() => {
                      if (filtersData.currentPage < filtersData.totalPages) {
                        const sp = new URLSearchParams(searchParams.toString());
                        sp.set("page", (filtersData.currentPage + 1).toString());
                        router.push(`${pathname}?${sp.toString()}`);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                    }}
                    disabled={filtersData.currentPage >= filtersData.totalPages}
                    style={{
                      padding: "0 12px",
                      height: "36px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: "4px",
                      border: "1px solid #333",
                      backgroundColor: "transparent",
                      color: filtersData.currentPage >= filtersData.totalPages ? "#555" : "#fff",
                      cursor: filtersData.currentPage >= filtersData.totalPages ? "not-allowed" : "pointer",
                      fontSize: "13px",
                    }}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <Footer />
    </div>
  );
}
