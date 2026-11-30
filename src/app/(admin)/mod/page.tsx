import { getAdminProducts, getAdminCatalogOverview } from "@/actions/products";
import AdminProductsClient from "./AdminProductsClient";

export const dynamic = "force-dynamic";

export default async function AdminProductsPage() {
  const [products, catalogOverview] = await Promise.all([
    getAdminProducts(),
    getAdminCatalogOverview().catch(() => undefined),
  ]);

  return <AdminProductsClient products={products} initialCatalogOverview={catalogOverview} />;
}
