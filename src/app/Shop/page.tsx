import { Suspense } from "react";
import Navbar from "../components1/Navbar";
import Footer from "../components1/Footer";
import ShopClient, { type ShopInitialData } from "./ShopClient";
import { getFilterOptions, getProducts } from "@/actions/products";
import { buildShopFiltersFromParams } from "@/lib/shopFilters";

export const dynamic = "force-dynamic";

type ShopPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ShopPage({ searchParams }: ShopPageProps) {
  const resolvedParams = await searchParams;
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(resolvedParams)) {
    if (Array.isArray(val)) {
      if (val[0] !== undefined) sp.set(key, val[0]);
    } else if (typeof val === "string") {
      sp.set(key, val);
    }
  }

  let initialData: ShopInitialData = {
    brands: [],
    types: [],
    categories: [],
    products: [],
    totalPages: 1,
    currentPage: 1,
    dbError: false,
  };

  try {
    const filterOptions = await getFilterOptions();
    const { filters, page } = buildShopFiltersFromParams(
      (key) => sp.get(key),
      filterOptions.categories
    );
    const productsResult = await getProducts({ filters, page, pageSize: 24 });

    initialData = {
      brands: filterOptions.brands,
      types: filterOptions.types,
      categories: filterOptions.categories,
      products: productsResult.items,
      totalPages: productsResult.totalPages,
      currentPage: productsResult.page,
      dbError: false,
    };
  } catch (err) {
    console.error("Failed to preload shop data on server:", err);
    initialData.dbError = true;
  }

  return (
    <Suspense
      fallback={
        <div>
          <Navbar />
          <div style={{ textAlign: "center", padding: "50px", color: "#bbb" }}>
            Loading shop...
          </div>
          <Footer />
        </div>
      }
    >
      <ShopClient initialData={initialData} initialQueryKey={sp.toString()} />
    </Suspense>
  );
}
